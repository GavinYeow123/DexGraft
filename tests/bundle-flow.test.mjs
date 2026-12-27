// Real Ed25519 signatures, actual staged version directories and the installed
// reader at every hop. Only the transport and the native file contents are fake.
import assert from 'node:assert/strict';
import test from 'node:test';
import {appendFile,copyFile,lstat,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {bundleProtocol} from '../src/product-release.mjs';
import {parseIndex} from '../src/adapter-bundles.mjs';
import {digest,packageName} from '../src/update-package.mjs';
import {locked,readState,selectBoot,verified} from '../src/version-store.mjs';
import {NATIVE_BASE,VERSION,defaults,readSettings,saveSettings} from '../src/settings.mjs';
import {readPrivacy,savePrivacy} from '../src/privacy.mjs';
import {grantFixture,optedIn} from './privacy-fixture.mjs';
import {bundleFixture,target,adapter} from './signed-product.mjs';

const productFile='dexgraft-release.json',signature='dexgraft-release.sig';
const chart=number=>src=>appendFile(join(src,'quota-chart.css'),'\n.pt-qd-chart { --revision: '+number+'; }\n');
const payloads=calls=>calls.filter(url=>url.includes('/releases/download/')).map(url=>url.split('/').pop());
const cold=home=>locked(home,async()=>selectBoot(home,await readState(home)));
function indexFor({assets}){
  const {version,adapter,native,incremental,keke}=JSON.parse(assets.get(productFile));
  assert.equal(bundleProtocol,2);
  assert.equal(incremental.format,bundleProtocol);
  assert.equal(incremental.name,packageName(adapter));
  assert.equal(keke,undefined);
  assert.equal(native,NATIVE_BASE);
  const index=parseIndex(assets.get(incremental.name),{version,adapter,native});
  assert.equal(index.schema,2);
  return index;
}
async function reader(home){
  const state=await readState(home);
  const active=await verified(home,state,state.active);
  return import(pathToFileURL(join(active,'src','lifecycle.mjs')));
}

for(const form of ['setup','portable'])test('V2 '+form+' only downloads the changed feature and release metadata, reuses art and rolls back offline',async t=>{
  const f=await bundleFixture(t,{edit:chart(1)});
  const {home,runtime}=f;
  const native=new Map([['Launcher.exe','fixture launcher'],['Maintenance.exe','fixture maintenance'],
    ['runtime/node.exe','fixture runtime']]);
  if(form==='setup')native.set('installed.flag','test');
  await mkdir(join(home,'runtime'));
  for(const [file,body] of native)await writeFile(join(home,file),body,{flag:'wx'});
  const marker=await readFile(join(home,'powertools.json'));
  const original=await readState(home);
  const settings={...defaults,accentTheme:'violet',budgetAmount:'15',keke:false,quotaHistory:false};
  await saveSettings(runtime,settings);
  let privacy=await grantFixture(runtime);
  async function preserved(){
    assert.deepEqual((await readSettings(runtime)).settings,settings);
    assert.deepEqual(await readPrivacy(runtime),privacy);
    assert.deepEqual(await readFile(join(home,'powertools.json')),marker);
    for(const [file,body] of native)assert.equal(await readFile(join(home,file),'utf8'),body);
    assert.deepEqual(await readdir(join(home,'staging')),[]);
  }
  async function upgrade(offer,changed) {
    const {source,calls}=offer,index=indexFor(offer);
    const {version,adapter,groups}=index, prior=await readState(home);
    const {perform}=await reader(home);
    const act=(action,value,expected,onProgress)=>perform({runtime,source,action,value,expected,onProgress});
    const info=await act('check');
    assert.equal(info.kind,'adapter',info.error);
    assert.equal(info.latest,version);
    assert.equal(info.distribution,form);
    assert.deepEqual(payloads(calls),[productFile,signature]);
    calls.length=0;
    const progress=[];
    const downloaded=await act('download',version,undefined,p=>progress.push(p));
    assert.equal(downloaded.downloaded,version,downloaded.error);
    assert.equal(downloaded.pending,'');
    assert.equal(downloaded.hotCandidate,false);
    const expected=groups.filter(group=>group.files.some(file=>
      file.name==='src/settings.mjs'||file.name===changed||
      prior.active===VERSION && file.name==='src/distribution-notices.mjs'));
    const features=expected.filter(g=>g.kind==='feature');
    assert.equal(features.length,1);
    assert.deepEqual(features[0].files.map(file=>file.name).sort(),[changed,changed.replace('.css','.js')].sort());
    assert(groups.some(g=>g.kind==='feature'&&!expected.includes(g)) && groups.some(g=>g.kind==='art'));
    assert(!expected.some(g=>g.kind==='art'));
    assert.deepEqual(payloads(calls),[productFile,signature,packageName(adapter),...expected.map(g=>g.name)]);
    assert(progress.length>=2 && progress.every(({received,total},i)=>received>=0&&received<=total&&
      (!i||progress[i-1].received<=received)));
    const bytesOnWire=expected.reduce((sum,g)=>sum+g.bytes,offer.assets.get(packageName(adapter)).length);
    assert.deepEqual(progress.at(-1),{received:bytesOnWire,total:bytesOnWire});
    t.diagnostic(form+' '+prior.active+' -> '+adapter+' '+changed+' '+bytesOnWire+' bytes including signed index');
    const state=await readState(home),dir=await verified(home,state,adapter);
    assert.equal(state.active,prior.active);
    assert.equal(state.downloaded,adapter);
    assert.equal(state.hashes[adapter],index.tree);
    assert.equal(state.bundle,undefined);
    const files=groups.flatMap(g=>g.files);
    assert.deepEqual((await readdir(join(dir,'src'))).sort(),files.map(x=>x.name.slice(4)).sort());
    for(const {name,bytes,sha256} of files){
      const path=join(dir,name);
      const data=await readFile(path);
      assert.equal(data.length,bytes,name);
      assert.equal(digest(data),sha256,name);
      assert.equal((await lstat(path)).nlink,1,name+' must not alias an older release');
    }
    const requests=calls.length;
    const install=await act('install',undefined,version);
    assert.equal(install.pending,version);
    assert.equal(install.hotCandidate,true);
    const boot=await cold(home);
    assert.equal(boot.trial,adapter);
    assert.equal(boot.previous,prior.active);
    await (await reader(home)).confirmBoot(runtime,adapter);
    const done=await readState(home);
    assert.equal(done.last,'BOOT_OK');
    assert.equal(done.active,adapter);
    assert.equal(done.previous,prior.active);
    assert.equal(done.trial,'');
    assert.equal(calls.length,requests);
    await preserved();
    return done;
  }
  const one=await upgrade(f,'src/quota-chart.css');
  assert.equal(one.previous,VERSION);
  // Revoke access before updating again. Never restore privileges from an
  // earlier release or mix the old settings into an on-disk rollback.
  privacy=await savePrivacy(runtime,{...optedIn,history:false,pricing:false,retention:'memory'},privacy);
  const second=target.slice(0,-1)+'1',next='0.99.1';
  const secondOffer=await f.offer({bundled:true,product:second,version:next,edit:chart(2)});
  const two=await upgrade(secondOffer,'src/quota-chart.css');
  const before=secondOffer.calls.length;
  const {perform}=await reader(home);
  const undo=await perform({runtime,source:secondOffer.source,action:'rollback',expected:target});
  assert.equal(undo.pending,target);
  assert.equal(undo.hotCandidate,false);
  assert.equal((await cold(home)).active,adapter);
  await (await reader(home)).confirmBoot(runtime,adapter);
  const back=await readState(home);
  assert.equal(back.hashes[adapter],one.hashes[adapter]);
  assert.equal(back.previous,next);
  assert.equal(secondOffer.calls.length,before);
  await preserved();

  // The held release can only be retried manually. Revalidate the identical
  // existing tree, then change a different feature in the following update.
  secondOffer.calls.length=0;
  const reinstalled=await upgrade(secondOffer,'src/quota-chart.css');
  assert.equal(reinstalled.hashes[next],two.hashes[next]);
  const third=await f.offer({bundled:true,product:target.slice(0,-1)+'2',version:'0.99.2',edit:async src=>{
    await chart(2)(src);
    await appendFile(join(src,'request-history.css'),'\n.rq-row { --revision: 3; }\n');
  }});
  const done=await upgrade(third,'src/request-history.css');
  assert.equal(done.hashes[VERSION],original.hashes[VERSION]);
  assert.equal(done.previous,next);
  assert.equal(done.hashes[adapter],undefined);
  assert.deepEqual((await readdir(join(home,'versions'))).sort(),[VERSION,next,done.active].sort());
  for(const version of [VERSION,next,done.active])await verified(home,done,version);
});

test('V2 rejects corrupt signatures, index and changed packs, missing assets and cancellation without publishing a partial tree',async t=>{
  const f=await bundleFixture(t,{edit:chart(1)});
  const {home,assets,calls,act,r,source}=f;
  const before=await readState(home),index=indexFor(f);
  const staging=join(home,'staging');
  await mkdir(staging);
  await writeFile(join(staging,'unrelated'),'untouched');
  const kept=async()=>{
    assert.deepEqual(await readState(home),before);
    assert.deepEqual(await readdir(join(home,'versions')),[VERSION]);
    assert.deepEqual(await readdir(staging),['unrelated']);
    assert.equal(await readFile(join(staging,'unrelated'),'utf8'),'untouched');
    assert(!calls.some(url=>/\.(zip|exe|webp)$/.test(url)));
    await verified(home,before,VERSION);
  };
  const changed=index.groups.find(g=>g.files.some(file=>file.name==='src/quota-chart.css'));
  const core=index.groups.find(g=>g.files.some(file=>file.name==='src/settings.mjs'));
  for(const key of [signature,packageName(adapter),core.name,changed.name]){
    calls.length=0;
    const bytes=assets.get(key),bad=Buffer.from(bytes);
    bad[bad.length-1]^=1;
    assets.set(key,bad);
    assert.equal((await act('download',target)).error,key===signature?'UPDATE_SIGNATURE':'UPDATE_DIGEST',key);
    assert.equal(payloads(calls).at(-1),key);
    assets.set(key,bytes);
    await kept();
  }
  const row=r.assets.find(x=>x.name===changed.name);
  r.assets.push(row);
  assert.equal((await act('download',target)).error,'UPDATE_ASSET');
  r.assets=r.assets.filter(x=>x!==row);
  assert.equal((await act('download',target)).error,'UPDATE_ASSET');
  r.assets.push(row);
  await kept();
  const stop=new AbortController(),fetch=source.fetcher;
  source.fetcher=async(url,options)=>{
    if(url.endsWith('/'+changed.name))stop.abort();
    return fetch(url,options);
  };
  source.signal=stop.signal;
  assert.equal((await act('download',target)).error,'UPDATE_CANCELLED');
  delete source.signal;
  source.fetcher=fetch;
  await kept();
  assert.equal((await act('download',target)).downloaded,target);
  assert.equal((await act('install',undefined,target)).pending,target);
  // A post-import mutation must still be stopped at activation, even for a
  // reused module which did not require a network request.
  await appendFile(join(home,'versions',adapter,'src','request-history.js'),'// changed');
  const rejected=await cold(home);
  assert.equal(rejected.last,'UPDATE_CORRUPT');
  assert.equal(rejected.active,VERSION);
  await verified(home,rejected,VERSION);
});

test('V2 stable refuses prereleases, beta receives only signed deltas and a channel change detaches the staged adapter',async t=>{
  const beta=target+'-beta.1';
  const {act,home,calls}=await bundleFixture(t,{product:beta,version:adapter+'-beta.1'});
  await act('channel','stable');
  assert.equal((await act('download',beta)).error,'UPDATE_RESPONSE');
  assert.deepEqual(payloads(calls),[]);
  assert.equal((await act('channel','beta')).channel,'beta');
  const result=await act('download',beta);
  assert.equal(result.downloaded,beta,result.error);
  assert(calls.some(url=>url.endsWith('/releases?per_page=100')));
  assert.equal(result.kind,'adapter');
  assert.equal((await act('channel','stable')).downloaded,'');
  await assert.rejects(act('install',undefined,beta),/STATE_CHANGED/);
  const state=await readState(home);
  assert.equal(state.active,VERSION);
  assert(!state.pending && !state.downloaded);
});

test('V2 a changed lossless pose fetches its own signed group and keeps the base image for rollback',async t=>{
  const f=await bundleFixture(t,{edit:src=>copyFile(join(src,'keke-failure.mjs'),join(src,'keke-success.mjs'))});
  const {home,act,calls}=f,index=indexFor(f);
  const changed=index.groups.find(g=>g.files.some(file=>file.name==='src/keke-success.mjs'));
  assert.equal(changed.kind,'art');
  const info=await act('download',target);
  assert.equal(info.downloaded,target,info.error);
  const transfers=payloads(calls);
  assert.deepEqual(index.groups.filter(g=>transfers.includes(g.name)&&g.kind!=='core').map(g=>g.name),[changed.name]);
  const state=await readState(home);
  const old=await verified(home,state,VERSION),updated=await verified(home,state,adapter);
  const pose=(root,id)=>readFile(join(root,'src','keke-'+id+'.mjs'));
  assert.deepEqual(await pose(updated,'success'),await pose(old,'failure'));
  assert.notDeepEqual(await pose(updated,'success'),await pose(old,'success'));
});
