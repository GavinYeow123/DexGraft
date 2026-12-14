import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {execFile,spawn} from 'node:child_process';
import {once} from 'node:events';
import {createHash,randomUUID} from 'node:crypto';
import {promisify} from 'node:util';
import {setTimeout as sleep} from 'node:timers/promises';
import fs,{copyFile,link,mkdir,mkdtemp,readFile,readdir,rename,rm,rmdir,symlink,unlink,writeFile} from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {locked,inspectLease,createLease,releaseLease,importStage,initialize,readState,verified,finishBoot,treeHash,writeState,fileDigest} from '../src/version-store.mjs';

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

async function history(t){
  const home=await lab(t),versions=join(home,'versions'),online=join(home,'online');
  await mkdir(online);await mkdir(join(home,'.runtime'));
  await tree(join(versions,first),first);
  const s=await initialize(home,first);
  const add=async v=>{
    const path=join(versions,v);
    await tree(path,v);
    s.hashes[v]=await treeHash(path,v);
    return path;
  };
  for(const v of [next,'1.0.2','1.0.3'])await add(v);
  s.active=s.trial='1.0.3';s.previous='1.0.2';s.last='VERIFYING_BOOT';
  await writeState(home,s);
  return {home,versions,online,s,add,finish:()=>finishBoot(home,s.active)};
}
test('confirmed boot retains the installation base, rollback, pending and downloaded while removing only complete known history',async t=>{
  const {home,versions,online,s,add,finish}=await history(t);
  await add(s.pending='1.0.4');await add(s.downloaded='1.0.5');
  const extra=join(await add('1.0.6'),'note.txt');
  const changed=join(await add('1.0.7'),'src','bridge.mjs');
  const linked=join(await add('1.0.8'),'src','runner.mjs');
  await writeFile(extra,'keep');await writeFile(changed,'tampered');await link(linked,join(home,'alias'));
  await tree(join(versions,'1.0.9'),'1.0.9');
  const id=randomUUID(),backup=join(online,'backup-'+id);
  s.restore={id,version:'2.0.0',hash:'0'.repeat(64)};
  await mkdir(backup);await writeFile(join(backup,'saved'),'keep');
  await writeState(home,s);
  await finishBoot(home,first);
  assert.deepEqual(await readState(home),s);
  await finish();
  const current=await readState(home);
  assert.equal(current.last,'BOOT_OK');
  assert.equal(current.trial,'');
  assert.deepEqual(current.restore,s.restore);
  assert.equal(await readFile(join(backup,'saved'),'utf8'),'keep');
  for(const v of [first,s.previous,s.active,s.pending,s.downloaded])await verified(home,current,v);
  assert.equal(current.hashes[next],undefined);
  assert(!((await readdir(versions)).includes(next)));
  assert.deepEqual(await readdir(join(home,'staging')),[]);
  assert.equal(await readFile(extra,'utf8'),'keep');
  assert.equal(await readFile(changed,'utf8'),'tampered');
  assert.equal(await readFile(linked,'utf8'),'inert fixture runner.mjs');
  assert.deepEqual(await readdir(join(versions,'1.0.9')),['src']);
});
test('cleanup skips occupied updates, uninstall, active switches, unconfirmed products and foreign runtime owners',async t=>{
  const {home,online,s,finish}=await history(t);
  const lease=await createLease(join(home,'updates.lock'),'update');
  await finish();
  const confirmed=await readState(home);
  assert.equal(confirmed.last,'BOOT_OK');
  await verified(home,confirmed,next);
  await releaseLease(lease);
  for(const file of ['updates.lock.reclaim','online/switch.json','uninstall.pending','boot.pid','.runtime/active.lock']){
    await writeFile(join(home,file),'2147483647');
    await finish();
    await verified(home,await readState(home),next);
    assert.equal(await readFile(join(home,file),'utf8'),'2147483647');
    await unlink(join(home,file));
  }
  const id=randomUUID(),restore={id,version:'1.1.0',hash:'a'.repeat(64)};
  await writeFile(join(online,id+'.pkg'),'fixture');
  for(const extra of [{restore,revert:true},{restore,testing:'ready'},{bundle:{id,version:'1.2.0',form:'setup',queued:true}}]){
    await writeState(home,{...confirmed,...extra});
    await finish();
    await verified(home,await readState(home),next);
  }
  await writeState(home,{...confirmed,restore,testing:'started'});
  await finish();
  assert.equal((await readState(home)).testing,undefined);
  assert.equal((await readState(home)).hashes[next],undefined);
  assert.equal(await readFile(join(online,id+'.pkg'),'utf8'),'fixture');
  assert.equal((await readState(home)).active,s.active);
});
test('a failed prune commit restores history and cannot turn a confirmed boot into a failure',async t=>{
  const {home,finish}=await history(t);
  let writes=0;
  const original=fs.rename;
  const mock=t.mock.method(fs,'rename',async(from,to)=>{
    if(to===join(home,'current.json')&&++writes===2)throw Object.assign(Error('busy'),{code:'EBUSY'});
    return original(from,to);
  });
  syncBuiltinESMExports();
  try{await finish();}finally{mock.mock.restore();syncBuiltinESMExports();}
  assert.equal(writes,2);
  const s=await readState(home);
  assert.equal(s.last,'BOOT_OK');assert.equal(s.trial,'');
  await verified(home,s,next);await verified(home,s,s.active);await verified(home,s,s.previous);
  await finish();
  assert.equal((await readState(home)).hashes[next],undefined);
});
test('worker cleanup streams exact hashes, skips a running image and ignores unknown or linked files',{timeout:30000},async t=>{
  const {home,online,finish}=await history(t);
  const label=digest=>'worker-'+digest+'.exe';
  const hash=await fileDigest(process.execPath),exe=join(online,label(hash));
  await copyFile(process.execPath,exe);
  await assert.rejects(fileDigest(exe,1),/UNSAFE_FILE/);
  const data=Buffer.alloc(1024*1024+7,11),sha=createHash('sha256').update(data).digest('hex');
  const linked=join(online,label(sha)),alias=join(home,'link');
  await writeFile(linked,data);await link(linked,alias);
  await assert.rejects(fileDigest(linked),/UNSAFE_FILE/);
  const bad=join(online,label('1'.repeat(64))),other=join(online,'worker-old.exe');
  await writeFile(bad,'foreign');await writeFile(other,'foreign');
  const worker=spawn(exe,['-e',"process.stdout.write('ready');process.stdin.resume();setTimeout(()=>process.exit(1),20000).unref()"],
    {cwd:home,windowsHide:true,env:{SystemRoot:process.env.SystemRoot,TEMP:home,TMP:home}});
  const done=once(worker,'close');
  try{
    await once(worker.stdout,'data');
    await finish();
    assert.equal(worker.exitCode,null);
    assert.equal(await fileDigest(exe),hash);
    assert((await readFile(linked)).equals(data));
  }finally{worker.stdin.end();await done;}
  await unlink(alias);
  // A Windows child can emit close before its image is writable again.
  // Wait for the OS to release the fixture, then require one cleanup pass.
  if (process.platform==='win32') {
    for(let attempt=0;;attempt++) {
      let pin;
      try {pin=await fs.open(exe,'r+');}
      catch(error) {
        if(attempt>=100 || !['EBUSY','EPERM','EACCES'].includes(error.code))throw error;
        await sleep(25);
        continue;
      }
      await pin.close();
      break;
    }
  }
  await finish();
  assert.equal(await readFile(bad,'utf8'),'foreign');
  assert.equal(await readFile(other,'utf8'),'foreign');
  assert.deepEqual((await readdir(online)).sort(),[label('1'.repeat(64)),'worker-old.exe']);
});
