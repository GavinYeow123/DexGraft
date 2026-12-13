import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {link,lstat,mkdtemp,readFile,readdir,realpath,rmdir,symlink,truncate,unlink,utimes,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {OverviewCache} from '../src/overview-cache.mjs';

const key='a'.repeat(64),stamp='b'.repeat(64),other='c'.repeat(64);
const sample={at:'2026-12-12T00:00:00.000Z',model:'gpt-5.5',effort:'high',invalidWrite:false,
  usage:{input:200,cached:100,write:0,output:75,reasoning:35,total:275}};
const entries=(row=sample,s=stamp)=>new Map([[key,{stamp:s,child:false,responses:[row]}]]);
async function fixture(t) {
  const dir=await mkdtemp(join(await realpath(tmpdir()),'pt-overview-cache-'));
  const file=join(dir,'overview-cache.json');
  t.after(async()=>{
    for (const name of await readdir(dir)) await unlink(join(dir,name));
    await rmdir(dir);
  });
  return {dir,file,cache:new OverviewCache(dir)};
}

test('restart reuses only projected usage for exact file hashes, including missing counters and child exclusions',async t=>{
  const {dir,file,cache}=await fixture(t);
  assert.equal(await cache.load(),false);
  const unsafe={...sample,turn:'PRIVATE',thread_id:'PRIVATE',content:'PRIVATE',path:'PRIVATE',
    usage:{...sample.usage,secret:'PRIVATE'},toJSON(){throw Error('no raw object serialization');}};
  const rows=entries(unsafe);
  const missing={...sample,model:null,effort:null,invalidWrite:true,usage:{...sample.usage,cached:null,write:null}};
  rows.get(key).responses.push(missing);
  rows.set(other,{stamp,child:true,responses:[],path:'PRIVATE'});
  assert(await cache.replace(rows));
  assert.doesNotMatch(await readFile(file,'utf8'),/PRIVATE|turn|thread_id|content|secret|path/);
  const fresh=new OverviewCache(dir);
  assert(await fresh.load());
  assert.deepEqual(fresh.get(key,stamp),{child:false,responses:[sample,missing]});
  assert.deepEqual(fresh.get(other,stamp),{child:true,responses:[]});
  assert.equal(fresh.get(key,other),undefined);
  assert.equal(fresh.get(stamp,stamp),undefined);
  assert.throws(()=>{fresh.get(key,stamp).responses[0].usage.input=5;},TypeError);
  assert(await fresh.replace(entries()));
  assert(await cache.load());
  assert.equal(cache.get(other,stamp),undefined);
  assert(await cache.replace(new Map()));
  assert(await fresh.load());
  assert.equal(fresh.get(key,stamp),undefined);
});

test('unchanged order-independent snapshot leaves disk untouched, refresh order and cancellation are respected',async t=>{
  const {file,dir,cache}=await fixture(t);
  const original=entries();
  original.set(other,{stamp,child:true,responses:[]});
  assert(await cache.replace(original));
  await utimes(file,1000,1000);
  assert(await cache.load());
  assert(await cache.replace(new Map([...original].reverse())));
  assert.equal((await lstat(file)).mtimeMs,1000000);
  const latest=entries(sample,other);
  const pending=Promise.all([cache.replace(entries()),cache.replace(latest)]);
  latest.clear();
  assert.deepEqual(await pending,[true,true]);
  const ctrl=new AbortController();
  const stopped=cache.replace(entries(),ctrl.signal);
  ctrl.abort();
  assert.equal(await stopped,false);
  assert.equal(await cache.replace(entries(),ctrl.signal),false);
  assert.equal(cache.get(key,stamp),undefined);
  assert(await cache.load());
  assert.deepEqual(cache.get(key,other),{child:false,responses:[sample]});
  assert.deepEqual(await readdir(dir),['overview-cache.json']);
});

test('only hashed spawn edges, usage and explicit gap flags survive a cache restart',async t=>{
  const {dir,file,cache}=await fixture(t);
  const data=entries();
  data.get(key).refs=[other];
  data.set(other,{stamp,child:true,parent:key,partial:true,responses:[sample],activity:'PRIVATE'});
  assert(await cache.replace(data));
  assert.doesNotMatch(await readFile(file,'utf8'),/PRIVATE|activity/);
  const next=new OverviewCache(dir);
  assert(await next.load());
  assert.deepEqual(next.get(key,stamp),{child:false,refs:[other],responses:[sample]});
  assert.deepEqual(next.get(other,stamp),{child:true,parent:key,partial:true,responses:[sample]});
  assert.throws(()=>next.get(key,stamp).refs.push(key),TypeError);
  for (const invalid of [{parent:'PRIVATE'},{parent:key,child:false},{refs:['PRIVATE']},
    {refs:[key,key]},{partial:'PRIVATE'}]) {
    const bad=new Map([[other,{...data.get(other),...invalid}]]);
    assert.equal(await cache.replace(bad),false);
  }
});

test('invalid inputs cannot persist unsafe labels, identifiers, malformed counters or oversized snapshots',async t=>{
  const {file,cache}=await fixture(t);
  assert(await cache.replace(entries()));
  const raw=await readFile(file,'utf8');
  for (const bad of [
    {at:'2026-02-29T00:00:00.000Z'},{model:'user-secret'},{effort:'C:/PRIVATE'},
    {model:'abcdabcd-aaaa-4aaa-aaaa-aaaaaaaaaaaa'},{model:'sk-key'},{invalidWrite:'PRIVATE'},
    {usage:{...sample.usage,cached:201}},{usage:{...sample.usage,write:-1}},
    {usage:{...sample.usage,reasoning:76}},{usage:{...sample.usage,reasoning:-1}},
    {usage:{...sample.usage,input:'PRIVATE'}},{usage:{...sample.usage,total:NaN}}
  ]) assert.equal(await cache.replace(entries({...sample,...bad})),false);
  assert.equal(await cache.replace(entries(sample,'PRIVATE')),false);
  for (const bad of [
    new Map([['PRIVATE',entries().get(key)]]),
    new Map([[key,{stamp,child:true,responses:[sample]}]]),
    new Map([[key,{stamp,child:false,responses:Array(16385).fill(sample)}]])
  ]) assert.equal(await cache.replace(bad),false);
  assert.equal(await readFile(file,'utf8'),raw);
});

test('missing, corrupt, oversized, duplicate and incompatible caches fail closed and rebuild on the next scan',async t=>{
  const {file,cache}=await fixture(t);
  assert(await cache.replace(entries()));
  const raw=await readFile(file,'utf8');
  const {sha256,...body}=JSON.parse(raw);
  const sign=value=>JSON.stringify({...value,sha256:createHash('sha256').update(JSON.stringify(value)).digest('hex')});
  for (const broken of [
    raw.slice(1),raw.replace(sha256,key),raw.replace('"v":2','"v":2,"v":2'),sign({...body,v:1}),sign({...body,v:0}),
    sign({...body,private:'PRIVATE'}),sign({...body,entries:[...body.entries,...body.entries]}),
    sign({...body,entries:[...entries({...sample,effort:'user-PRIVATE'})]})
  ]) {
    await writeFile(file,broken);
    assert.equal(await cache.load(),false);
    assert.equal(cache.get(key,stamp),undefined);
  }
  await truncate(file,64*1024*1024+1);
  assert.equal(await cache.load(),false);
  assert(await cache.replace(entries()));
  assert(await cache.load());
});

test('linked destinations, redirected directories and unavailable storage never damage the prior file',async t=>{
  const {file,dir,cache}=await fixture(t);
  assert(await cache.replace(entries()));
  const raw=await readFile(file,'utf8');
  const hard=join(dir,'linked');
  await link(file,hard);
  assert.equal(await cache.load(),false);
  assert.equal(await cache.replace(entries(sample,other)),false);
  assert.deepEqual(cache.get(key,other),{child:false,responses:[sample]});
  assert.equal(await readFile(hard,'utf8'),raw);
  await unlink(hard);
  const redirect=join(dir,'redirect');
  await symlink(dir,redirect,'junction');
  try {
    for (const dest of [redirect,join(dir,'missing')]) {
      const cold=new OverviewCache(dest);
      assert.equal(await cold.load(),false);
      assert.equal(await cold.replace(entries(sample,other)),false);
      assert.equal(await readFile(file,'utf8'),raw);
    }
  } finally {await unlink(redirect);}
  assert.deepEqual(await readdir(dir),['overview-cache.json']);
});
