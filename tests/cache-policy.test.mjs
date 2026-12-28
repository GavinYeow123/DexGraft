import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {link,lstat,mkdir,mkdtemp,readFile,readdir,realpath,rm,symlink,unlink,utimes,writeFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {OverviewCache} from '../src/overview-cache.mjs';
import {scanOverview} from '../src/overview.mjs';

const key='a'.repeat(64), stamp='b'.repeat(64), day=86400000;
const row={at:'2026-01-01T00:00:00.000Z',model:'test-model',effort:null,invalidWrite:false,
  usage:{input:10,cached:0,write:null,output:5,reasoning:null,total:15}};
function entries(id=stamp) {
  return new Map([[key,{stamp:id,child:false,path:'PRIVATE',responses:[{...row,content:'PRIVATE',
    usage:{...row.usage,private:'PRIVATE'},toJSON(){throw Error('unprojected');}}]}]]);
}
async function fixture(t) {
  const dir=await mkdtemp(join(await realpath(tmpdir()),'dexgraft-policy-'));
  const file=join(dir,'overview-cache.json'), instances=[];
  const create=retention=>{
    const cache=new OverviewCache(dir,{retention});
    instances.push(cache);
    return cache;
  };
  t.after(async()=>{
    await Promise.all(instances.map(cache=>cache.close()));
    await rm(dir,{recursive:true,force:true,maxRetries:3});
  });
  return {dir,file,create};
}

test('memory does not read or alter old snapshots until explicit clear, and only retains projected data',async t=>{
  const {dir,file,create}=await fixture(t);
  const legacy=create();
  assert(await legacy.replace(entries()));
  const raw=await readFile(file);
  await legacy.close();
  for (const invalid of [null,'disk','0','365','',7,false,'__proto__'])
    assert.throws(()=>create(invalid),/OVERVIEW_CACHE/);
  const cache=create('memory');
  assert(await cache.expireIfNeeded());
  assert.equal(await cache.load(),false);
  assert.equal(cache.get(key,stamp),undefined);
  const unsafe=entries();
  unsafe.get(key).refs=[stamp];
  unsafe.get(key).refs[Symbol.iterator]=function*(){yield 'PRIVATE';};
  assert.equal(await cache.replace(unsafe),false);
  assert(await cache.replace(entries(key)));
  assert.deepEqual(cache.get(key,key),{child:false,responses:[row]});
  assert.deepEqual(await readFile(file),raw);
  const keep=join(dir,'settings.json');
  await writeFile(keep,'prefs');
  assert(await cache.clear());
  assert(await cache.clear());
  assert.equal(cache.get(key,key),undefined);
  assert(await cache.replace(entries()));
  assert.deepEqual(await readdir(dir),['settings.json']);
  assert.equal(await readFile(keep,'utf8'),'prefs');
});

test('1, 7 and 30-day policies use elapsed time from the original v2 snapshot, including while running',async t=>{
  const {file,create}=await fixture(t);
  const start=Date.now()-day;
  t.mock.timers.enable({apis:['Date','setTimeout'],now:start});
  for (const days of [1,7,30]) {
    const legacy=create();
    assert(await legacy.replace(entries()));
    await legacy.close();
    const anchor=Date.now();
    await utimes(file,new Date(anchor),new Date(anchor));
    const cache=create(String(days));
    assert(await cache.expireIfNeeded());
    assert.equal(cache.get(key,stamp),undefined);
    assert(await cache.load());
    t.mock.timers.tick(day/2);
    assert(await cache.replace(entries(key)));
    assert.equal(Number((await lstat(file,{bigint:true})).mtimeMs),anchor);
    assert.equal(JSON.parse(await readFile(file,'utf8')).v,2);
    assert.doesNotMatch(await readFile(file,'utf8'),/PRIVATE/);
    await cache.close();
    const reopened=create(String(days));
    assert(await reopened.load());
    t.mock.timers.tick(days*day-day/2-1);
    // Let the first chunk of the 30-day timer finish its asynchronous stat.
    assert(await reopened.expireIfNeeded());
    assert.deepEqual(reopened.get(key,key),{child:false,responses:[row]});
    t.mock.timers.tick(1);
    assert.equal(reopened.get(key,key),undefined);
    for (let i=0;i<100;i++) {
      if (!await lstat(file).catch(()=>null)) break;
      await wait(5);
    }
    await assert.rejects(lstat(file),{code:'ENOENT'});
    await reopened.close();
  }
});

test('startup metadata-only check removes expired snapshots even if unused; forever keeps legacy behavior',async t=>{
  const {file,create}=await fixture(t);
  const legacy=create('forever');
  assert(await legacy.replace(entries()));
  await utimes(file,100,100);
  assert(await legacy.expireIfNeeded());
  assert(await legacy.load());
  await legacy.close();
  const limited=create('30');
  assert(await limited.expireIfNeeded());
  await assert.rejects(lstat(file),{code:'ENOENT'});
  assert(await limited.replace(entries()));
  await utimes(file,100,100);
  assert.equal(await limited.load(),false);
  assert.equal(limited.get(key,stamp),undefined);
  await assert.rejects(lstat(file),{code:'ENOENT'});
});

test('clear cancels old scans before publication, drains writes and invalidates pending reads',async t=>{
  const {dir,file,create}=await fixture(t);
  const directory=join(dir,'sessions');
  await mkdir(directory);
  const cache=create('7');
  assert(await cache.replace(entries()));
  const epoch=cache.epoch;
  const scan=scanOverview({directory,cache});
  const race=[cache.load(),cache.replace(entries(key)),cache.replace(entries())];
  const cleared=cache.clear();
  assert.equal(cache.get(key,stamp),undefined);
  assert.equal(await cache.replace(entries()),false);
  assert(await cleared);
  assert.deepEqual(await Promise.all(race),[false,false,false]);
  await scan;
  assert.equal(await cache.replace(entries(),undefined,epoch),false);
  assert.deepEqual(await readdir(dir),['sessions']);
  assert(await cache.replace(entries()));
  const last=cache.replace(entries(key));
  await cache.close();
  assert.equal(await last,false);
  assert.equal(await cache.replace(entries()),false);
  assert.equal(cache.get(key,stamp),undefined);
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')).entries[0][1].stamp,stamp);
});

test('memory-only startup does not create a runtime directory; clearing an absent file is idempotent',async t=>{
  const {dir}=await fixture(t);
  const absent=join(dir,'missing');
  const cache=new OverviewCache(absent,{retention:'memory'});
  assert(await cache.replace(entries()));
  assert(await cache.clear());
  assert.equal(cache.get(key,stamp),undefined);
  await cache.close();
  const dated=new OverviewCache(absent,{retention:'1'});
  assert(await dated.expireIfNeeded());
  await dated.close();
  assert.deepEqual(await readdir(dir),[]);
});

test('explicit deletion and expiry refuse links and redirected storage and never remove siblings',async t=>{
  const {dir,file,create}=await fixture(t);
  const cache=create('1');
  assert(await cache.replace(entries()));
  const raw=await readFile(file);
  const sibling=join(dir,'overview-cache.json.unowned.tmp');
  await link(file,sibling);
  await utimes(file,100,100);
  assert.equal(await cache.expireIfNeeded(),false);
  assert.equal(await cache.clear(),false);
  assert.equal(cache.get(key,stamp),undefined);
  assert.deepEqual(await readFile(sibling),raw);
  await unlink(sibling);
  await writeFile(sibling,'keep');
  const redirect=join(dir,'redirect');
  await symlink(dir,redirect,'junction');
  const redirected=new OverviewCache(redirect,{retention:'1'});
  try {
    assert.equal(await redirected.clear(),false);
    assert.equal(await redirected.expireIfNeeded(),false);
    assert.deepEqual(await readFile(file),raw);
  } finally {
    await redirected.close();
    await unlink(redirect);
  }
  assert(await cache.clear());
  assert.equal(await readFile(sibling,'utf8'),'keep');
});

test('a cached snapshot cannot renew its original deadline after a touch or external removal',async t=>{
  const {create,file}=await fixture(t);
  const seed=create('forever');
  assert(await seed.replace(entries()));
  await seed.close();
  const start=Date.now()-day;
  await utimes(file,new Date(start),new Date(start));
  const live=create('7');
  assert(await live.load());
  for(const changed of ['touch','remove']){
    if(changed==='touch')await utimes(file,new Date(),new Date());
    else await unlink(file);
    assert(await live.replace(entries(changed==='touch'?key:stamp)));
    assert.equal(Number((await lstat(file,{bigint:true})).mtimeMs),start);
  }
});

test('an independent startup expires a dated snapshot even after touching mtime',async t=>{
  const {dir,file,create}=await fixture(t);
  const source=new URL('../src/overview-cache.mjs',import.meta.url).href;
  const {spawnSync}=await import('node:child_process');
  for(const days of [1,7,30]) {
    const live=create(String(days));
    assert(await live.replace(entries()));
    const before=Number((await lstat(file,{bigint:true})).mtimeMs);
    await live.close();
    const touch=new Date(before+day/2);
    await utimes(file,touch,touch);
    const code=[
      'import {OverviewCache} from '+JSON.stringify(source)+';',
      'Date.now=()=>'+(before+days*day+10)+';',
      'const cache=new OverviewCache(process.argv[1],{retention:process.argv[2]});',
      'if(!await cache.expireIfNeeded())process.exitCode=1;',
      'await cache.close();'
    ].join('\n');
    const child=spawnSync(process.execPath,['--input-type=module','-e',code,dir,String(days)],{
      windowsHide:true,timeout:10000,encoding:'utf8',env:{SystemRoot:process.env.SystemRoot,CODEX_HOME:dir,TMP:dir,TEMP:dir}
    });
    assert.ifError(child.error);
    assert.equal(child.status,0,child.stderr);
    await assert.rejects(lstat(file),{code:'ENOENT'});
  }
});

test('expiry reads only the verified header with a grant; unchanged snapshots are not rewritten',async t=>{
  const {dir,file,create}=await fixture(t);
  const {default:fs}=await import('node:fs/promises');
  const {syncBuiltinESMExports}=await import('node:module');
  let bytes=0;
  const original=fs.open;
  const hook=t.mock.method(fs,'open',async(path,...args)=>{
    const h=await original(path,...args);
    if(path===file && args[0]==='r') {
      const read=h.read.bind(h);
      h.read=async(...params)=>{
        const result=await read(...params);
        bytes+=result.bytesRead;
        return result;
      };
    }
    return h;
  });
  syncBuiltinESMExports();
  try {
    for(const mode of ['forever','7']) {
      const writer=create(mode);
      assert(await writer.replace(entries()));
      await writer.close();
      const raw=await readFile(file,'utf8');
      const before=await lstat(file,{bigint:true});
      const header=raw.indexOf('"entries":[')+'"entries":'.length;
      assert(header>0 && header<160);
      assert.equal(!!JSON.parse(raw).firstWrite,mode==='7');
      bytes=0;
      const denied=new OverviewCache(dir,{retention:'7'},async()=>false);
      assert.equal(await denied.expireIfNeeded(),false);
      await denied.close();
      assert.equal(bytes,0);
      const live=create('7');
      assert(await live.expireIfNeeded());
      assert.equal(bytes,header);
      assert.equal(live.get(key,stamp),undefined);
      assert(await live.load());
      assert(await live.replace(entries()));
      const after=await lstat(file,{bigint:true});
      assert.deepEqual([after.ino,after.ctimeNs],[before.ino,before.ctimeNs]);
      assert.equal(await readFile(file,'utf8'),raw);
      assert(await live.clear());
      await live.close();
    }
  } finally {hook.mock.restore();syncBuiltinESMExports();}
});

test('timestamp checksum and full snapshot checksum both protect the embedded deadline',async t=>{
  const {file,create}=await fixture(t);
  const writer=create('7');
  assert(await writer.replace(entries()));
  await writer.close();
  const original=JSON.parse(await readFile(file,'utf8'));
  assert.equal(new Date(original.firstWrite).toISOString(),original.firstWrite);
  assert.match(original.firstWriteHash,/^[0-9a-f]{64}$/);
  const changed={...original,firstWrite:new Date(Date.parse(original.firstWrite)-day).toISOString()};
  await writeFile(file,JSON.stringify(changed));
  const damaged=create('7');
  assert.equal(await damaged.expireIfNeeded(),false);
  assert.equal(await damaged.load(),false);
  assert.equal(damaged.get(key,stamp),undefined);
  await damaged.close();
  // Restore only the header checksum while leaving the full digest stale.
  await unlink(file);
  const {createHash}=await import('node:crypto');
  const prefix='{"v":2,"firstWrite":"';
  changed.firstWriteHash=createHash('sha256').update(prefix+changed.firstWrite).digest('hex');
  await writeFile(file,JSON.stringify(changed));
  const incomplete=create('7');
  assert(await incomplete.expireIfNeeded());
  assert.equal(await incomplete.load(),false);
  assert.equal(incomplete.get(key,stamp),undefined);
});

test('weekly evidence follows the same clear, retention, permissions and atomic publication as overview',async t=>{
  const {dir,file,create}=await fixture(t);
  const scope='9'.repeat(64),start=Date.now()-2*day;
  t.mock.timers.enable({apis:['Date','setTimeout'],now:start});
  const cache=create('1'),entry=entries().get(key);
  const sample={at:1000,reset:100000,plan:'pro',used:20,short:null,shortReset:null,title:'PRIVATE'};
  const memo=new Map([[key,{stamp,entry,cost:100,record:{scope,samples:[sample]},name:'PRIVATE'}]]);
  const epoch=cache.epoch;
  assert(await cache.replace(entries()));
  t.mock.timers.tick(day/2);
  assert.deepEqual(await Promise.all([cache.replaceReview(scope,memo,null,epoch),cache.replace(entries())]),[true,true]);
  const raw=await readFile(file,'utf8');
  assert.doesNotMatch(raw,/PRIVATE|title|content/);
  assert.equal(JSON.parse(raw).firstWrite,new Date(start).toISOString());
  assert.equal(cache.get(key,stamp).weekly,undefined);
  assert.equal(cache.reviewEntry(scope,key,stamp,2000,epoch).record.samples[0].used,20);
  const reopened=create('1');
  assert(await reopened.load());
  assert.equal(reopened.reviewEntry(scope,key,stamp,2000,reopened.epoch).record.samples[0].used,20);
  assert.equal(reopened.reviewEntry(scope,key,stamp,999,reopened.epoch),undefined);
  await reopened.close();
  const denied=new OverviewCache(dir,{retention:'1'},async()=>false);
  assert(!await denied.load());
  assert(!await denied.replaceReview(scope,memo,null,denied.epoch));
  await denied.close();
  assert(!await cache.replaceReview(scope,memo,AbortSignal.abort(),epoch));
  for(const patch of [{plan:'PRIVATE'},{short:11},{reset:1},{used:-1},{used:101}]) {
    memo.get(key).record.samples=[{...sample,...patch}];
    assert(!await cache.replaceReview(scope,memo,null,epoch));
  }
  assert.equal(await readFile(file,'utf8'),raw);
  memo.get(key).record.samples=[sample];
  // Advance Date only so the manual expiry check owns this epoch.
  t.mock.timers.setTime(start+day);
  assert.equal(cache.reviewEntry(scope,key,stamp,2000,epoch),undefined);
  assert(await cache.expireIfNeeded());
  await assert.rejects(readFile(file),{code:'ENOENT'});
  assert(!await cache.replaceReview(scope,memo,null,epoch));
  const pending=cache.replaceReview(scope,memo,null,cache.epoch);
  assert(await cache.clear());
  assert(!await pending);
  await assert.rejects(readFile(file),{code:'ENOENT'});
});
