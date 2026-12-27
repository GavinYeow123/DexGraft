import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdir,writeFile,appendFile,readFile,link,unlink,readdir} from 'node:fs/promises';
import {buildBundleRelease} from '../scripts/sign-release.mjs';
import {VERSION,PRODUCT_VERSION,NATIVE_BASE} from '../src/settings.mjs';
import {bundleLimits,parseIndex,unpackAdapter,packAdapter,stageAdapter} from '../src/adapter-bundles.mjs';
import {packageName,digest,discardStage} from '../src/update-package.mjs';
import {signedProduct} from '../src/product-release.mjs';
import {readState,importStage,selectBoot,verified,createLease} from '../src/version-store.mjs';
import {applyLive} from '../src/live-update.mjs';
import {bundleFixture,publicKey,privateKey,target,adapter} from './signed-product.mjs';

const expected={version:PRODUCT_VERSION,adapter:VERSION,native:NATIVE_BASE};
const root=fileURLToPath(new URL('../',import.meta.url));
const {assets}=await buildBundleRelease({version:VERSION,root,privateKey:generateKeyPairSync('ed25519').privateKey});
const index=assets.get(packageName(VERSION));
const meta=parseIndex(index,expected);
const packs=new Map(meta.groups.map(g=>[g.name,assets.get(g.name)]));
const encode=m=>gzipSync(JSON.stringify(m));
const clone=edit=>{
  const next=structuredClone(meta);
  edit(next);
  return encode(next);
};

test('V2 index rejects ambiguous JSON, unbounded decompression, duplicates, paths and cross-release data',()=>{
  const json=JSON.stringify(meta);
  for(const bytes of [Buffer.alloc(0),Buffer.from('truncated'),Buffer.concat([index,Buffer.alloc(2)]),
    gzipSync(Buffer.alloc(bundleLimits.indexBytes+1)),gzipSync(Buffer.from([0xff])),
    gzipSync('{"schema":2,'+json.slice(1)),gzipSync('null'),gzipSync('{}')])
    assert.throws(()=>parseIndex(bytes,expected),/UPDATE_/);
  for(const mutate of [
    m=>m.schema=3,m=>m.adapter='0.0.7',m=>m.native='0.15.0.28',m=>m.version='0.0.1',
    m=>m.url='https://example.invalid/',m=>m.tree='x',m=>m.groups=[],
    m=>m.groups[0].bytes=bundleLimits.packBytes+1,m=>m.groups[0].name='../pack.bin',
    m=>m.groups[0].sha256='q'.repeat(64),m=>m.groups[0].kind='unknown',
    m=>m.groups.push(m.groups[0]),m=>m.groups[0].files.push(m.groups[0].files[0]),
    m=>m.groups[0].files.push({...m.groups[0].files[0],name:m.groups[0].files[0].name.toUpperCase().replace('SRC/','src/')}),
    m=>m.groups[0].files[0].bytes=0,m=>m.groups[0].files[0].bytes=1.5,
    m=>m.groups.find(g=>g.kind==='art').kind='core',
    m=>m.groups.forEach(g=>g.files=g.files.filter(f=>f.name!=='src/settings.mjs'))
  ])assert.throws(()=>parseIndex(clone(mutate),expected),/UPDATE_/);
  for(const name of ['../src/runner.mjs','src/../app.js','src/con.js','src/NUL.css','x.js',
    'src/app.js:stream','src/keke-extra-.mjs','src/a/b.js','src/data.svg','src\\b.js']){
    assert.throws(()=>parseIndex(clone(m=>m.groups[0].files[0].name=name),expected),/UPDATE_/);
  }
});

test('V2 verifies group, file, image, version and complete tree independently',()=>{
  const group=meta.groups.find(g=>g.kind==='feature');
  const first=packs.get(group.name);
  for(const replacement of [Buffer.from('wrong'),Buffer.from(first).fill(1),Buffer.concat([first,Buffer.from('x')])]){
    const swapped=new Map(packs).set(group.name,replacement);
    assert.throws(()=>unpackAdapter(index,swapped,expected),/UPDATE_DIGEST/);
  }
  const invalid=Buffer.from('bad archive');
  const bad=clone(m=>Object.assign(m.groups.find(g=>g.name===group.name),{bytes:invalid.length,sha256:digest(invalid)}));
  assert.throws(()=>unpackAdapter(bad,new Map(packs).set(group.name,invalid),expected),/UPDATE_ARCHIVE/);
  assert.throws(()=>unpackAdapter(clone(m=>m.tree='f'.repeat(64)),packs,expected),/UPDATE_DIGEST/);
  assert.throws(()=>unpackAdapter(clone(m=>m.groups[0].files[0].sha256='1'.repeat(64)),packs,expected),/UPDATE_DIGEST/);
  assert.throws(()=>unpackAdapter(clone(m=>m.groups[0].files[0].bytes--),packs,expected),/UPDATE_ARCHIVE/);
  const files=unpackAdapter(index,packs,expected);
  for(const image of ['art','skin','success','extra-read']){
    const name='src/keke-'+image+'.mjs';
    const replaced=new Map(files).set(name,Buffer.concat([files.get(name),Buffer.from('extra')]));
    assert.throws(()=>packAdapter(replaced,expected),/UPDATE_ARCHIVE/);
  }
  for(const [key,value] of Object.entries(expected)){
    const settings=files.get('src/settings.mjs').toString().replace(value,'0.0.1');
    assert.throws(()=>packAdapter(new Map(files).set('src/settings.mjs',Buffer.from(settings)),expected),/UPDATE_VERSION/,key);
  }
  assert.equal(gunzipSync(first).length,group.files.reduce((sum,f)=>sum+f.bytes,0));
});

test('cached files cannot hide missing, ambiguous or size-mismatched release assets',async t=>{
  const f=await bundleFixture(t);
  const meta=parseIndex(f.assets.get(packageName(adapter)),{version:target,adapter,native:NATIVE_BASE});
  const cached=meta.groups.find(g=>g.kind==='art');
  const before=await readState(f.home);
  const all=f.r.assets,other=all.filter(a=>a.name!==cached.name),entry=all.find(a=>a.name===cached.name);
  for(const list of [other,[...all,entry],[...other,{...entry,size:entry.size+1}],[...other,{...entry,state:'incomplete'}]]){
    f.calls.length=0;
    f.r.assets=list;
    assert.equal((await f.act('download',target)).error,'UPDATE_ASSET');
    assert(!f.calls.some(url=>url.endsWith('.bin')));
    assert.deepEqual(await readState(f.home),before);
  }
  const signed=JSON.parse(f.assets.get('dexgraft-release.json'));
  for(const change of [m=>m.incremental.format=3,m=>m.keke={},m=>m.incremental.bytes=bundleLimits.indexBytes+1]){
    const bad=structuredClone(signed);
    change(bad);
    const bytes=Buffer.from(JSON.stringify(bad));
    assert.throws(()=>signedProduct(bytes,sign(null,bytes,privateKey),publicKey,target),/UPDATE_MANIFEST/);
  }
});

test('recheck reused bytes after planning, reject changed stage during locked import and preserve rollback',async t=>{
  const f=await bundleFixture(t),{home}=f,base=await readState(home);
  const index=f.assets.get(packageName(adapter)),identity={version:target,adapter,native:NATIVE_BASE};
  const meta=parseIndex(index,identity),asset=g=>f.assets.get(g.name);
  const src=join(home,'versions',VERSION,'src'),file=join(src,'request-history.js');
  const original=await readFile(file);
  const staging=join(home,'staging');
  await mkdir(staging);
  // A second hard link is never a trusted cache hit. Only its group is refreshed.
  const alias=join(home,'other');
  await link(file,alias);
  const fetched=[];
  const stage=await stageAdapter(home,index,identity,g=>{fetched.push(g.name);return asset(g);});
  assert(fetched.includes(meta.groups.find(g=>g.files.some(f=>f.name==='src/request-history.js')).name));
  await unlink(alias);
  await appendFile(join(stage,'src','request-history.js'),'// unexpected');
  await assert.rejects(importStage(home,base,stage,adapter,true,meta.tree),/INTEGRITY/);
  assert.deepEqual(await readState(home),base);
  await discardStage(home,stage);
  let changed;
  await assert.rejects(stageAdapter(home,index,identity,asset,()=>{
    if(!changed)changed=true;
  },AbortSignal.abort()),/UPDATE_CANCELLED/);
  assert(!changed);
  // Mutate during the cache hit / copy interval in the isolated test tree.
  const {writeFileSync}=await import('node:fs');
  await assert.rejects(stageAdapter(home,index,identity,asset,()=>{
    if(!changed){changed=true;writeFileSync(file,Buffer.alloc(original.length));}
  }),/UPDATE_DIGEST/);
  assert(changed);
  await writeFile(file,original);
  assert.deepEqual(await readdir(staging),[]);
  assert.deepEqual(await readState(home),base);
  await verified(home,base,VERSION);
});

test('a damaged active tree cannot become a new trial rollback point, hot or cold',async t=>{
  const f=await bundleFixture(t);
  assert.equal((await f.act('download',target)).downloaded,target);
  assert.equal((await f.act('install',undefined,target)).pending,target);
  const state=await readState(f.home);
  const mine=await createLease(join(f.runtime,'active.lock'));
  const {liveAdapter}=await import('../src/runner.mjs');
  await appendFile(join(f.home,'versions',VERSION,'src','runner.mjs'),'// changed');
  let probes=0;
  const result=await applyLive({adapter:{...liveAdapter,runtime:f.runtime},widget:{cdp:{open:true}},
    candidate:{version:adapter,product:target},mine,stopped:()=>false,verify(){probes++;}});
  assert.equal(result,null);
  assert.equal(probes,0);
  assert.deepEqual(await readState(f.home),state);
  const boot=await selectBoot(f.home,state);
  assert.equal(boot.active,VERSION);
  assert.equal(boot.last,'UPDATE_CORRUPT');
  assert(!boot.trial&&!boot.pending);
});
