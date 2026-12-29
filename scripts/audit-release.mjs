// Public, read-only postflight. Run from a trusted checkout of the released tag.
// Only pinned historical JS runs in disposable directories. No program is launched.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,open,readFile,readdir,lstat,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {releaseLimits,verifyDelivery,verifyAssets} from './publish.mjs';
import {digest,compareVersions,packageName} from '../src/update-package.mjs';
import {bundleLimits} from '../src/adapter-bundles.mjs';
import {VERSION,NATIVE_BASE,HANDOFF_PROTOCOL,PRODUCT_VERSION as product} from '../src/settings.mjs';
import {RELEASE} from '../src/release-source.mjs';
import {downloadBytes} from '../src/update-network.mjs';
import {applyFull,extractProgram} from '../src/full-update.mjs';
import {payloadPath} from '../src/product-release.mjs';
import {locked,readState,selectBoot,finishBoot,treeHash} from '../src/version-store.mjs';
import {perform} from '../src/lifecycle.mjs';
import {queue,sequential} from './review-schedule.mjs';
import {historyPlan} from './review-policy.mjs';

const tag='v'+product, prefix='DexGraft-'+product;
const base='https://github.com/'+RELEASE.repo+'/releases/download/'+tag+'/';
// Fetch only these three known names until the product signature and signed
// index bind the complete set of packs. No API-supplied filename reaches disk.
const initial=new Map([['dexgraft-release.json',4096],['dexgraft-release.sig',64],
  [packageName(VERSION),bundleLimits.indexBytes]]);
function metadataRows(meta,notes){
  assert.equal(meta.tag_name,tag);
  assert.equal(meta.draft,false);
  assert.equal(meta.prerelease,tag.includes('-'));
  if(notes)assert.equal(meta.body.replaceAll('\r\n','\n').trim(),notes.replaceAll('\r\n','\n').trim());
  assert.ok(Array.isArray(meta.assets)&&meta.assets.length<=256);
  const rows=new Map();
  for(const a of meta.assets){
    assert.ok(typeof a.name==='string'&&!rows.has(a.name));
    assert.equal(a.browser_download_url,base+a.name);
    assert.equal(a.state,'uploaded');
    assert.match(a.digest,/^sha256:[a-f0-9]{64}$/);
    assert.ok(Number.isSafeInteger(a.size)&&a.size>0&&a.size<=180*1024*1024);
    rows.set(a.name,a);
  }
  for(const [name,limit] of initial)assert.ok(rows.get(name)?.size<=limit,name);
  return rows;
}
export function validateRemote(meta,notes,limits){
  const rows=metadataRows(meta,notes);
  assert.deepEqual([...rows.keys()].sort(),[...limits.keys()].sort());
  for(const [name,limit] of limits)assert.ok(rows.get(name).size<=limit,name);
}

// Exercise the last single-currency release and subsequent split-currency releases,
// including the adapter-only path. Use freshly extracted, pinned archives.
export async function legacyMoneyFixture(home,form,version='1.8.1'){
  const adapter=new Map([['1.8.1','0.23.1'],['1.9.0','0.24.0'],['1.10.0','0.25.0'],['1.11.0','0.26.0'],
    ['1.12.0','0.27.0'],['1.12.1','0.27.1'],['1.13.0','0.28.0'],['1.14.0','0.29.0'],['1.15.0','0.30.0'],
    ['1.15.1','0.30.1']]).get(version);
  if(!adapter)return null;
  const runtime=join(home,'.runtime');
  const load=adapter=>import(pathToFileURL(join(home,'versions',adapter,'src','settings.mjs')));
  const split=version!=='1.8.1';
  const legacy=await load(adapter);
  assert.equal(legacy.PRODUCT_VERSION,version);
  const other=legacy.defaults.currency,unit=other==='CNY'?'USD':'CNY';
  const old={...legacy.defaults,currency:unit,budgetAmount:'120.50',budgetEnabled:true,subFee:'20',
    ...(split?{budgetCurrency:other,subFeeCurrency:unit}:{}),
    speedMode:'history',agentLive:false,includeAgents:false,keke:false,priceUpdates:false,quotaHistory:false};
  let expectedOnReturn=old;
  const read=async(reader,expected)=>{
    const result=await reader.readSettings(runtime);
    assert.ok(!result.blocked);
    for(const [key,value] of Object.entries(expected))assert.equal(result.settings[key],value,key);
    return result.settings;
  };
  await legacy.saveSettings(runtime,old);
  await read(legacy,old);
  return {
    async queued(queue,components){
      if(legacy.NATIVE_BASE===NATIVE_BASE)return;
      const {bundle}=await readState(home);
      assert.equal(queue.nativeCandidate,HANDOFF_PROTOCOL===1&&product.startsWith('1.'));
      assert.equal(bundle.form,form);
      // Both writers mark a reassembled component payload with bit 16.
      const file=await open(payloadPath(home,bundle.id),'r');
      try{
        const {bytesRead,buffer}=await file.read(Buffer.alloc(4),0,4,0);
        assert.equal(bytesRead,4);
        assert.equal(buffer.readUInt32LE()>>>16,components?1:0);
      }finally{await file.close()}
      console.log('PASS',version,form,components?'native component queue':'full queue','handoff eligible',queue.nativeCandidate);
    },
    async upgraded(){
      const current=await load(VERSION);
      assert.equal(current.PRODUCT_VERSION,product);
      const original=split?old:{...old,budgetCurrency:unit,subFeeCurrency:unit};
      const incoming=await read(current,original);
      await current.saveSettings(runtime,{...incoming,currency:other});
      const report=await read(current,{...original,currency:other});
      if(split){
        // Keep the edited units distinct through rollback and another save.
        expectedOnReturn={...report,budgetCurrency:unit,subFeeCurrency:other,subFee:'24.50'};
        await current.saveSettings(runtime,expectedOnReturn);
        await read(current,expectedOnReturn);
        await read(legacy,expectedOnReturn);
        return;
      }
      await current.saveSettings(runtime,{...report,subFeeCurrency:other});
      await read(current,{...original,currency:other,subFeeCurrency:other});
      assert.equal((await legacy.readSettings(runtime)).blocked,true,'no legacy relabeling of mixed amounts');
      await current.saveSettings(runtime,incoming);
      await read(current,original);
      await read(legacy,old);
    },
    async restored(){
      const restored=await read(legacy,expectedOnReturn);
      await legacy.saveSettings(runtime,restored);
      await read(legacy,expectedOnReturn);
      console.log('PASS',version,form,split?'separate currencies and edits':'original currencies and mixed-unit protection',
        'opt-outs and legacy re-save');
    }
  };
}

async function exercise(dir,form,prior,zip,source,components){
  const home=await mkdtemp(join(dir,'upgrade-')), runtime=join(home,'.runtime');
  const old=prior.version.slice(1);
  assert.equal(digest(zip),prior.archiveSha256);
  await extractProgram(home,{zip,m:{...prior,version:old}});
  await mkdir(runtime);
  if(form==='setup')await writeFile(join(home,'installed.flag'),'0.15.0');
  const policy=join(runtime,'privacy.json');
  await writeFile(policy,'fixture only');
  const tree=join(home,'versions',prior.adapter);
  const before=await treeHash(tree,prior.adapter);
  const load=name=>import(pathToFileURL(join(tree,'src',name+'.mjs')));
  const {perform:previous}=await load('lifecycle');
  const {applyFull:upgrade}=await load('full-update');
  const prefs=await legacyMoneyFixture(home,form,old);
  const channel=form==='portable'||tag.includes('-')?'beta':'stable';
  const act=(action,value)=>previous({action,runtime,source,value});
  assert.equal((await act('channel',channel)).channel,channel);
  const check=await act('check');
  assert.equal(check.latest,product,check.error);
  assert.equal(check.current,old);
  assert.equal(check.distribution,form);
  const delta=prior.native===NATIVE_BASE && compareVersions(VERSION,prior.adapter)>0;
  assert.equal(check.kind,delta?'adapter':'full');
  assert.equal((await act('download',product)).downloaded,product);
  const queued=await previous({action:'install',source,runtime,expected:product});
  assert.equal(queued.pending,product);
  await prefs?.queued(queued,components);
  if(delta)assert.equal(queued.hotCandidate,old.split('.')[0]===product.split('.')[0]);
  async function swap(install,version,adapter){
    if(!delta)assert.equal(await locked(home,async()=>install(home,await readState(home),async()=>{},RELEASE.publicKey)),version);
    const first=await selectBoot(home,await readState(home));
    assert.equal(first.active,adapter);
    if(delta){
      assert.equal(first.trial,adapter);
      assert.equal(first.bundle,undefined);
    }else assert.equal(first.testing,'started');
    await finishBoot(home,adapter);
    assert.equal(await readFile(policy,'utf8'),'fixture only');
  }
  await swap(upgrade,product,VERSION);
  assert.equal((await perform({action:'status',source,runtime})).last,'BOOT_OK');
  await prefs?.upgraded();
  assert.equal((await perform({action:'rollback',source,runtime,expected:old})).pending,old);
  await swap(applyFull,old,prior.adapter);
  const restored=await act('status');
  assert.equal(restored.current,old);
  if(prefs)assert.equal(restored.last,'BOOT_OK');
  await prefs?.restored();
  assert.equal(await treeHash(tree,prior.adapter),before);
  console.log('PASS',old,form,channel,source===RELEASE?'live':'verified assets',check.kind,'upgrade + rollback');
  await rm(home,{recursive:true,maxRetries:5});
}
export async function audit(dir,historyDirectory){
  const metadata=async suffix=>JSON.parse(await downloadBytes('https://api.github.com/repos/'+RELEASE.repo+
    '/releases/'+suffix,{source:RELEASE,limit:1024*1024}));
  const meta=await metadata('tags/'+tag);
  const notes=await readFile(new URL('../docs/release-'+tag+'.md',import.meta.url),'utf8').catch(e=>{
    if(e.code!=='ENOENT')throw e;
  });
  const rows=metadataRows(meta,notes);
  if(!meta.prerelease)assert.equal((await metadata('latest')).id,meta.id);
  const dest=join(dir,'public');
  await mkdir(dest);
  const assets=new Map();
  async function fetchAsset(name){
    const a=rows.get(name);
    const data=await downloadBytes(base+name,{source:RELEASE,asset:true,total:a.size,limit:a.size});
    assert.equal(data.length,a.size);
    assert.equal('sha256:'+digest(data),a.digest);
    assets.set(name,data);
  }
  const width=sequential()?1:2;
  await queue([...initial.keys()],fetchAsset,width);
  const limits=releaseLimits(assets);
  validateRemote(meta,notes,limits);
  await queue([...limits.keys()],async name=>{
    if(!assets.has(name))await fetchAsset(name);
    await writeFile(join(dest,name),assets.get(name),{flag:'wx'});
  },width);
  await verifyAssets(assets,tag);
  await verifyDelivery(assets);
  console.log('PASS public release metadata, all assets, source, payloads and both signatures');
  const history=JSON.parse(await readFile(new URL('review-history.json',import.meta.url)));
  const plan=historyPlan(history);
  const prior=history.filter(x=>plan.online.includes(x.id));
  const stable=prior.find(x=>x.id===plan.recent[0]);
  assert(prior.every(row=>row.online&&row.baseHash));
  assert.ok(stable&&prior.some(x=>x.version.includes('-')));
  const files=new Map();
  for(const name of await readdir(historyDirectory)){
    if(!/\.zip$/i.test(name))continue;
    const path=join(historyDirectory,name);
    const info=await lstat(path);
    if(info.isFile()&&info.size<=180*1024*1024)files.set(digest(await readFile(path)),path);
  }
  const local={...RELEASE,fetcher:async url=>{
    if(url.endsWith('/latest'))return meta.prerelease?new Response(null,{status:404}):Response.json(meta);
    if(url.endsWith('/releases?per_page=100'))return Response.json([meta]);
    assert.ok(url.startsWith(base)&&assets.has(url.slice(base.length)));
    return new Response(assets.get(url.slice(base.length)));
  }};
  async function verifyPredecessor(p){
    const path=files.get(p.archiveSha256);
    assert.ok(path,'Missing history '+p.version);
    const zip=await readFile(path);
    assert.equal(digest(zip),p.archiveSha256,'Archive changed since lookup');
    for(const form of ['setup','portable'])await exercise(dir,form,p,zip,p===stable?RELEASE:local,assets.has(prefix+'-Native.bin'));
  }
  // Keep the two real network upgrades first. Only cached, isolated predecessors overlap.
  await verifyPredecessor(stable);
  await queue(prior.filter(x=>x!==stable),verifyPredecessor,width);
}
