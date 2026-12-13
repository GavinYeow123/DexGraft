import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdtemp,mkdir,cp,writeFile,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {VERSION,PRODUCT_VERSION,NATIVE_BASE} from '../src/settings.mjs';
import {initialize,readState,selectBoot,verified} from '../src/version-store.mjs';
import {perform,confirmBoot} from '../src/lifecycle.mjs';
import {digest,packageName} from '../src/update-package.mjs';
import {copyDocuments} from '../scripts/distribution-docs.mjs';
import {buildRelease} from '../scripts/sign-release.mjs';

const target='1.1.0',adapter='0.99.0';
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'dg-signed-')),home=join(root,'user'),runtime=join(home,'.runtime');
 t.after(()=>rm(root,{recursive:true,maxRetries:3}));
 await mkdir(runtime,{recursive:true});
 const src=join(home,'versions',VERSION,'src');
 await cp(new URL('../src/',import.meta.url),src,{recursive:true});
 await initialize(home,VERSION,NATIVE_BASE);
 await cp(src,join(root,'src'),{recursive:true});
 await copyDocuments(root);
 const settings=join(root,'src','settings.mjs');
 await writeFile(settings,(await readFile(settings,'utf8')).replace("'"+VERSION+"'","'"+adapter+"'").replace(PRODUCT_VERSION,target));
 const {assets}=await buildRelease({root,version:adapter,privateKey});
 const row=(name,b=Buffer.from('fixture'))=>({name,bytes:b.length,sha256:digest(b)});
 const manifest=Buffer.from(JSON.stringify({schema:1,product:'DexGraft/windows-x64',version:target,adapter,native:NATIVE_BASE,
  setup:row('DexGraft-'+target+'-Setup-x64.exe'),portable:row('DexGraft-'+target+'-Portable-x64.zip'),
  incremental:row(packageName(adapter),assets.get(packageName(adapter))),baseHash:'0'.repeat(64)}));
 assets.set('dexgraft-release.json',manifest);assets.set('dexgraft-release.sig',sign(null,manifest,privateKey));
 const r={tag_name:'v'+target,draft:false,prerelease:false,body:'New product',published_at:'2026-12-11T10:00:00Z',
   assets:[...assets].map(([name,data])=>({name,size:data.length,state:'uploaded'}))};
 const calls=[],source={publicKey,product:true,repo:'test/repo',fetcher:async url=>{
   calls.push(url);
   if(url.endsWith('/latest'))return Response.json(r);
   if(url.includes('/releases?'))return Response.json([r]);
   return new Response(assets.get(url.split('/').pop()));
 }};
 return {home,runtime,calls,r,assets,act:(action,value,expected)=>perform({runtime,source,action,value,expected})};
}
test('signed product selects delta, schedules compatible auto-update and rolls back by product label',async t=>{
 const {home,runtime,calls,act}=await fixture(t);
 assert.equal((await act('status')).channel,PRODUCT_VERSION.includes('-')?'beta':'stable');
 await act('autoDownload',true);await act('autoInstall',true);
 const info=await act('auto');
 assert.equal(info.kind,'adapter');
 assert.equal(info.latest,target);
 assert.equal(info.adapterLatest,adapter);
 assert.equal(info.current,PRODUCT_VERSION);
 assert.equal(info.pending,target);
 assert.equal(info.publishedAt,'2026-12-11T10:00:00.000Z');
 assert.ok(calls.at(-1).endsWith('.ptgz'));
 const state=await selectBoot(home,await readState(home));
 assert.equal(state.active,adapter);
 await verified(home,state,adapter);
 await confirmBoot(runtime,adapter);
 await assert.rejects(act('rollback',undefined,VERSION),/STATE_CHANGED/);
 const undo=await act('rollback',undefined,PRODUCT_VERSION);
 assert.equal(undo.current,target);assert.equal(undo.pending,PRODUCT_VERSION);
 assert.equal((await selectBoot(home,await readState(home))).active,VERSION);
});
test('no automatic install of a previous unsigned GitHub release or a forged manifest',async t=>{
 const {act,r,assets,calls}=await fixture(t);
 const list=r.assets;r.assets=[];
 await act('channel','stable');await act('autoDownload',true);
 const manual=await act('auto');
 assert.equal(manual.manualOnly,true);assert.equal(manual.notify,false);
 assert.equal((await act('download')).error,'UPDATE_SIGNATURE');
 assert.ok(calls.every(url=>url.endsWith('/latest')));
 r.assets=list;assets.get('dexgraft-release.sig')[0]^=1;
 assert.equal((await act('download')).error,'UPDATE_SIGNATURE');
 assert.ok(!calls.some(url=>url.endsWith('.ptgz')));
});
test('switching channels discards staged intent and preserves an explicit Stable choice',async t=>{
 const {act}=await fixture(t);
 await act('channel','beta');
 assert.equal((await act('download')).downloaded,target);
 const reset=await act('channel','stable');
 assert.equal(reset.downloaded,'');assert.equal(reset.latest,'');
 assert.equal((await act('status')).channel,'stable');
 await assert.rejects(act('install',undefined,target),/STATE_CHANGED/);
});
