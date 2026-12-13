import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as sleep} from 'node:timers/promises';
import {mkdir,mkdtemp,readFile,readdir,rename,rm,rmdir,symlink,unlink,writeFile} from 'node:fs/promises';
import {locked,inspectLease,createLease,releaseLease,importStage,initialize,readState,verified} from '../src/version-store.mjs';

const storeUrl=new URL('../src/version-store.mjs',import.meta.url).href;
const here=fileURLToPath(new URL('.',import.meta.url));
const first='1.0.0',next='1.0.1';
async function lab(t){
  const root=await mkdtemp(join(here,'store-test-'));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
  return root;
}
// Both child and parent touch only the mkdtemp tree. An exclusive sentinel file
// inside the critical section detects overlapping owners across OS processes.
const childScript=`
  import {writeFile,unlink} from 'node:fs/promises';
  import {join} from 'node:path';
  import {setTimeout as delay} from 'node:timers/promises';
  const {locked}=await import(process.argv[1]);
  const home=process.argv[2];
  await locked(home,async()=>{
    if(process.argv[3]==='crash')process.exit(0);
    const sentinel=join(home,'access');
    await writeFile(sentinel,'in use',{flag:'wx'});
    await delay(45);
    await unlink(sentinel);
  });
`;
const run=promisify(execFile);
const child=(home,action='acquire')=>run(process.execPath,
  ['--input-type=module','--eval',childScript,storeUrl,home,action],{windowsHide:true,timeout:15000});

test('concurrent managers cannot both enter while reclaiming the same interrupted lease',async t=>{
  const home=await lab(t),lock=join(home,'lifecycle.lock');
  await child(home,'crash');
  const stale=await readdir(lock);
  assert.equal(stale.length,1);
  assert.match(stale[0],/^holder-/);
  const results=await Promise.allSettled(Array.from({length:7},()=>child(home)));
  for(const r of results)if(r.status==='rejected')throw r.reason;
  assert.deepEqual(await readdir(home),[]);
});
test('a live legacy lock is respected, abandoned empty locks recover and errors release their lease',async t=>{
  const home=await lab(t),lock=join(home,'lifecycle.lock'),pid=join(lock,'pid');
  await mkdir(lock);
  await writeFile(pid,String(process.pid));
  let entered=false;
  const contender=locked(home,async()=>{entered=true;});
  await sleep(120);
  assert.equal(entered,false);
  await unlink(pid);
  await contender;
  assert.equal(entered,true);
  await assert.rejects(locked(home,()=>{throw Error('CALLBACK_FAILED');}),/CALLBACK_FAILED/);
  assert.deepEqual(await readdir(home),[]);
  await mkdir(lock);
  await writeFile(join(lock,'user.txt'),'retain');
  await assert.rejects(locked(home,()=>assert.fail()),/INVALID_LOCK/);
  assert.equal(await readFile(join(lock,'user.txt'),'utf8'),'retain');
});
async function tree(root,v){
  const src=join(root,'src');
  await mkdir(src,{recursive:true});
  for (const file of ['runner.mjs','version-store.mjs','bridge.mjs','lifecycle.mjs','shortcuts.ps1','windows.ps1']) {
    await writeFile(join(src,file),'inert fixture '+file);
  }
  await writeFile(join(src,'settings.mjs'),"export const VERSION = '"+v+"';");
}
async function install(t){
  const home=await lab(t),versions=join(home,'versions'),target=join(versions,next);
  await tree(join(versions,first),first);
  const state=await initialize(home,first);
  const stage=join(home,'staging','update-safe');
  await tree(stage,next);
  return {home,stage,target,state};
}
test('state commit failure leaves current untouched and a verified retry can reclaim the exact orphan',async t=>{
  const {home,stage,target,state}=await install(t);
  const original=structuredClone(state),p=join(home,'current.json');
  // Block atomic replace after the program directory has moved.
  await rename(p,p+'.saved');
  await mkdir(p);
  await assert.rejects(importStage(home,state,stage,next,true),e=>!!e.code);
  assert.deepEqual(state,original);
  await rmdir(p);
  await rename(p+'.saved',p);
  assert.deepEqual(await readState(home),original);
  assert.deepEqual(await readdir(target),['src']);
  await tree(stage,next);
  await importStage(home,state,stage,next,true);
  assert.equal(state.active,first);
  assert.equal(state.pending,next);
  assert.deepEqual(await readdir(join(home,'staging')),[]);
  assert.equal(await verified(home,await readState(home),next),target);
});
test('orphan adoption refuses modified, incomplete and unrelated user directories without overwriting them',async t=>{
  const {home,stage,target,state}=await install(t);
  await tree(target,next);
  const runner=join(target,'src','runner.mjs'),extra=join(target,'user-note.txt');
  await writeFile(extra,'other');
  await assert.rejects(importStage(home,state,stage,next),/VERSION_COLLISION/);
  assert.equal(await readFile(extra,'utf8'),'other');
  await unlink(extra);
  await writeFile(runner,'changed');
  await assert.rejects(importStage(home,state,stage,next),/VERSION_COLLISION/);
  assert.equal(await readFile(runner,'utf8'),'changed');
  await unlink(runner);
  await assert.rejects(importStage(home,state,stage,next),/VERSION_COLLISION/);
  assert.deepEqual(await readState(home),state);
  assert.equal(await readFile(join(stage,'src','runner.mjs'),'utf8'),'inert fixture runner.mjs');
});

test('manager respects installer reservations and rejects malformed names while supporting a dead legacy pid',async t=>{
  const home=await lab(t),dir=join(home,'lifecycle.lock');
  await mkdir(dir);
  for(const name of ['switch-12345678-0000-0000-0000-0123456789ab','holder-'+'-'.repeat(36)]){
    const file=join(dir,name);
    await writeFile(file,'2147483647');
    await assert.rejects(locked(home,()=>assert.fail()),/INVALID_LOCK/);
    assert.equal(await readFile(file,'utf8'),'2147483647');
    await unlink(file);
  }
  await writeFile(join(dir,'pid'),'2147483647');
  assert.equal(await locked(home,()=>42),42);
  assert.deepEqual(await readdir(home),[]);
});
test('manager release refuses a byte-identical replacement of its own holder',async t=>{
  const home=await lab(t),dir=join(home,'lifecycle.lock');
  let file;
  await assert.rejects(locked(home,async()=>{
    file=join(dir,(await readdir(dir))[0]);
    await rename(file,join(home,'former'));
    await writeFile(file,String(process.pid));
  }),/LOCK_CHANGED/);
  assert.equal(await readFile(file,'utf8'),String(process.pid));
});
test('lease release requires the observed parent, owner, bytes and file identity',async t=>{
  const home=await lab(t),dir=join(home,'.runtime'),old=join(home,'prior'),file=join(dir,'active.lock');
  await mkdir(dir);
  const mine=await createLease(file);
  await assert.rejects(releaseLease(mine,true),/LOCK_CHANGED/);
  await releaseLease(mine);
  await writeFile(file,'2147483647');
  const prior=await inspectLease(file);
  await assert.rejects(releaseLease(prior),/LOCK_CHANGED/);
  await rename(dir,old);
  await symlink(old,dir,'junction');
  await assert.rejects(inspectLease(file),/INVALID_LOCK/);
  await assert.rejects(releaseLease(prior,true),/LOCK_CHANGED/);
  assert.equal(await readFile(join(old,'active.lock'),'utf8'),'2147483647');
});
