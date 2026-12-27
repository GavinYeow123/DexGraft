// Exercise the production writer, signed index, bounded reader and disk staging.
// All modules below are generated only in disposable synthetic source trees.
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {cp,mkdir,mkdtemp,readFile,readdir,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';
import {bundleCapacity,legacyArtwork,legacyProjection} from '../scripts/package-capacity.mjs';
import {buildBundleRelease} from '../scripts/sign-release.mjs';
import {copyDocuments,releaseDocuments} from '../scripts/distribution-docs.mjs';
import {features,renderLimits} from '../src/render-assets.mjs';
import {plateFile} from '../src/keke-assets.mjs';
import {VERSION,PRODUCT_VERSION,NATIVE_BASE} from '../src/settings.mjs';
import {initialize,treeHash,importStage,queueVersion,selectBoot,locked,readState,verified} from '../src/version-store.mjs';
import {confirmBoot} from '../src/lifecycle.mjs';
import {bundleLimits,packAdapter,parseIndex,unpackAdapter,stageAdapter} from '../src/adapter-bundles.mjs';
import {signatureName,manifestName,verifyManifest,packageName,digest,discardStage} from '../src/update-package.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const expected={version:PRODUCT_VERSION,adapter:VERSION,native:NATIVE_BASE};
const MiB=1024*1024;
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const historical=['success','failure','ext','extra-read','extra-notes','extra-sip','extra-list',
  'extra-yawn','extra-sleep','extra-peek'];
async function workspace(t,fixed=false) {
  const lab=await mkdtemp(join(await realpath(tmpdir()),'dg-capacity-'));
  t.after(()=>rm(lab,{recursive:true,maxRetries:5}));
  const source=join(lab,'source'),home=join(lab,'target');
  await mkdir(home);
  await mkdir(source);
  await copyDocuments(source);
  if(fixed){
    // Edge tests must not reserve slots in the real product. Pin only the
    // required source paths, the original art and a bounded historical deck.
    await mkdir(join(source,'src'));
    const required=['runner.mjs','settings.mjs','lifecycle.mjs','windows.ps1','bridge.mjs',
      'shortcuts.ps1','version-store.mjs','adapter-bundles.mjs'];
    for(const file of [...required,...['art','skin',...historical].map(plateFile)])
      await cp(join(root,'src',file),join(source,'src',file));
  } else await cp(join(root,'src'),join(source,'src'),{recursive:true});
  return {source,home};
}
async function signed(source,modules=features,prior) {
  const {assets}=await buildBundleRelease({root:source,version:VERSION,privateKey,features:modules});
  const index=assets.get(packageName(VERSION));
  const notice=verifyManifest(assets.get(manifestName),assets.get(signatureName),publicKey,VERSION,NATIVE_BASE);
  assert.equal(notice.format,2);
  assert.equal(notice.sha256,digest(index));
  assert.equal(notice.bytes,index.length);
  const parsed=parseIndex(index,expected);
  const packs=new Map(parsed.groups.map(({name})=>[name,assets.get(name)]));
  const files=unpackAdapter(index,packs,expected);
  const names=await readdir(join(source,'src'));
  assert.equal(files.size,names.length+1);
  for(const name of names)assert(files.get('src/'+name).equals(await readFile(join(source,'src',name))),name);
  assert(files.get('src/distribution-notices.mjs').equals((await releaseDocuments(source)).comments));
  const report=bundleCapacity(index,parsed,prior);
  assert.equal(report.packedBytes,[...packs.values()].reduce((n,bytes)=>n+bytes.length,0));
  return {index,packs,files,report};
}
async function stage(home,{index,packs,report},needed=report.groups) {
  let last;
  const fetched=[];
  const total=index.length+needed.reduce((n,g)=>n+g.packedBytes.used,0);
  const target=await stageAdapter(home,index,expected,(group,progress)=>{
    fetched.push(group.name);
    const data=packs.get(group.name);
    progress({received:data.length,total:group.bytes});
    return data;
  },p=>{
    assert.equal(p.total,total);
    assert(p.received>=(last?.received??0)&&p.received<=total);
    last=p;
  });
  assert.deepEqual(fetched,needed.map(g=>g.name));
  assert.deepEqual(last,{received:total,total});
  assert.equal(await treeHash(target,VERSION),report.tree);
  return target;
}

// A synthetic pre-release has the same native protocol. Stage with a cold
// cache first so every signed byte goes through the reader in every size tier.
async function roundTrip(home,staged,report) {
  const old=VERSION.split('-')[0]+'-beta.1',runtime=join(home,'.runtime');
  const src=join(home,'versions',old,'src');
  await mkdir(runtime);
  await cp(join(root,'src'),src,{recursive:true});
  const settings=join(src,'settings.mjs');
  const previous=(await readFile(settings,'utf8')).replace("export const VERSION = '"+VERSION+"';",
    "export const VERSION = '"+old+"';");
  await writeFile(settings,previous);
  const initial=await initialize(home,old,NATIVE_BASE);
  const oldTree=initial.hashes[old];
  await locked(home,async()=>importStage(home,await readState(home),staged,VERSION,false,report.tree));
  const imported=await readState(home);
  assert.equal(imported.downloaded,VERSION);
  assert.equal(imported.active,old);
  assert.equal(imported.hashes[VERSION],report.tree);
  for(const [mode,version,prior] of [['install',VERSION,old],['rollback',old,VERSION]]) {
    await locked(home,async()=>queueVersion(home,await readState(home),mode));
    assert.equal((await readState(home)).pending,version);
    const trial=await locked(home,async()=>selectBoot(home,await readState(home)));
    assert.equal(trial.active,version);
    assert.equal(trial.trial,version);
    await confirmBoot(runtime,version);
    const confirmed=await readState(home);
    assert.equal(confirmed.active,version);
    assert.equal(confirmed.previous,prior);
    assert.equal(confirmed.trial,'');
    assert.equal(confirmed.last,'BOOT_OK');
    await verified(home,confirmed,old);
    await verified(home,confirmed,VERSION);
    assert.equal(confirmed.hashes[old],oldTree);
  }
}

// Deterministic, poorly compressible data modules instead of repeated padding.
// Each module contains 2 MiB of data encoded as a valid JS string.
function dataModule(seed) {
  const raw=Buffer.allocUnsafe(2*MiB);
  let n=seed;
  for(let i=0;i<raw.length;i+=4) {
    n^=n<<13;
    n^=n>>>17;
    n^=n<<5;
    raw.writeUInt32LE(n>>>0,i);
  }
  return Buffer.from('export default "'+raw.toString('base64')+'";\n');
}

test('signed groups cross 9, 16 and 32 MiB, stage, import, confirm and roll back without the V1 ceiling',async t=>{
  let {home,source}=await workspace(t);
  let serial=0,modules=features,release=await signed(source);
  const additions=Math.max(0,Math.ceil((32*MiB+1-release.report.packedBytes)/(2*MiB)));
  if(release.report.files.remaining<additions || release.report.decodedBytes.remaining<additions*dataModule(1).length){
    // The complete product was verified above. Exercise further pressure on
    // the fixed tree when filling the product would hit a different limit.
    ({home,source}=await workspace(t,true));
    modules=[];
    release=await signed(source,modules);
  }
  for(const floor of [9,16,32]){
    const add=Math.max(0,Math.ceil((floor*MiB-release.report.packedBytes+1)/(2*MiB)));
    for(let i=0;i<add;i++) {
      ++serial;
      await writeFile(join(source,'src','capacity-pressure-'+serial+'.mjs'),dataModule(serial),{flag:'wx'});
    }
    if(add)release=await signed(source,modules);
    const report=release.report;
    const packed=report.packedBytes;
    assert(packed>floor*MiB);
    assert(report.groups.every(g=>g.packedBytes.used<=8*MiB && g.decodedBytes.used<=7*MiB));
    const installation=join(home,String(floor));
    await mkdir(installation);
    const target=await stage(installation,release);
    await roundTrip(installation,target,report);
    if(floor===16 && serial){
      const omit=new Set([...release.files.keys()].filter(name=>name.startsWith('src/keke-extra-')));
      const old=legacyProjection(release.files,omit);
      assert(old.violations.includes('largestBase64'));
    }
    console.log('V2 measured',JSON.stringify({floorMiB:floor,base:modules===features?'product':'fixed',packed,index:report.indexBytes.used,
      expanded:report.decodedBytes.used,groups:report.packCount.used,files:report.files.used,
      largest:Math.max(...report.groups.map(g=>g.packedBytes.used)),stagedTree:report.tree}));
  }
});

const item={name:'capacity-lookup',script:'capacity-lookup.js',requires:['quota']};
const factory=Buffer.from('(function createLookup(){const data="'+dataModule(18).toString('ascii',16,65472)+
  '";return i=>data[i];})');
async function prepareActive(home,base) {
  const initial=await stage(home,base);
  await mkdir(join(home,'versions'));
  await rename(initial,join(home,'versions',VERSION));
  await initialize(home,VERSION,NATIVE_BASE);
}
test('with spare slots a 64 KiB independent factory changes only its own group',async t=>{
  const {home,source}=await workspace(t,true);
  const base=await signed(source,[]);
  await prepareActive(home,base);
  assert(Math.abs(factory.length-64*1024)<128);
  await writeFile(join(source,'src',item.script),factory,{flag:'wx'});
  const next=await signed(source,[item],base.report);
  const {delta,groups}=next.report;
  assert.equal(delta.files,1);
  assert.equal(delta.decodedBytes,factory.length);
  assert.equal(delta.unchanged.length,base.report.groups.length);
  const changed=groups.filter(g=>delta.changed.includes(g.name));
  assert.equal(changed.length,1);
  assert.equal(changed[0].kind,'feature');
  assert.deepEqual(changed[0].files,[{name:'src/'+item.script,bytes:factory.length,sha256:digest(factory)}]);
  for(const [name,data] of base.files)assert(next.files.get(name).equals(data),name);
  // Transport-only exercise for one candidate. Never install the same version.
  const staged=await stage(home,next,changed);
  assert.equal(await treeHash(join(home,'versions',VERSION),VERSION),base.report.tree);
  assert((await readFile(join(staged,'src',item.script))).equals(factory));
  await discardStage(home,staged);
  console.log('V2 added factory',JSON.stringify({bytes:factory.length,index:next.index.length,
    changed:delta.packedBytes,unchanged:delta.unchanged.length,total:next.index.length+delta.packedBytes}));
  const large=new Map(base.files);
  for(let i=0;i<5;i++)large.set('src/test-'+i+'.mjs',dataModule(i+1));
  const old=legacyProjection(large,new Set());
  for(const key of ['gzipBytes','jsonBytes','decodedBytes','largestBase64'])assert(old.violations.includes(key));
});

test('actual 64 KiB registration preserves startup and reuses all unchanged groups after any coalescing',async t=>{
  const {home,source}=await workspace(t);
  const base=await signed(source);
  await prepareActive(home,base);
  const registry=join(source,'src','render-assets.mjs');
  const before=await (await import(pathToFileURL(registry))).readAssets();
  const original=await readFile(registry,'utf8');
  const marker=/export const features\s*=\s*\[/;
  assert.match(original,marker);
  const addition='\n  '+JSON.stringify(item)+',';
  await writeFile(join(source,'src',item.script),factory,{flag:'wx'});
  await writeFile(registry,original.replace(marker,'$&'+addition));
  const loaded=await import(pathToFileURL(registry).href+'?registered');
  if(before.inventory.reduce((n,row)=>n+row.crlf,factory.length)>renderLimits.total)
    return assert.rejects(loaded.readAssets(),/WIDGET_SIZE/);
  const after=await loaded.readAssets();
  for(const key of ['file','css','panelCss','centerCss'])assert.equal(before[key],after[key]);
  assert.equal(after.modules.get(item.name).factory,factory.toString());
  for(const [key,code] of before.modules)assert.deepEqual(after.modules.get(key),code);
  const growth=factory.length+Buffer.byteLength(addition);
  if(!base.report.files.remaining || growth>base.report.decodedBytes.remaining ||
      Buffer.byteLength(original+addition)>bundleLimits.fileBytes)
    return assert.rejects(signed(source,loaded.features,base.report),/UPDATE_LIMIT/);
  const registered=await signed(source,loaded.features,base.report);
  const changes=registered.report.delta;
  assert.equal(changes.files,1);
  assert.equal(changes.decodedBytes,growth);
  for(const [name,data] of base.files)if(name!=='src/render-assets.mjs')assert(registered.files.get(name).equals(data),name);
  const required=registered.report.groups.filter(g=>g.files.some(file=>
    file.name==='src/render-assets.mjs' || file.name==='src/'+item.script));
  assert.equal(required.length,2);
  assert.deepEqual(changes.changed,required.map(g=>g.name));
  const metadata=required.find(g=>g.kind==='core');
  assert(metadata.files.some(file=>file.name==='src/render-assets.mjs'));
  const added=required.find(g=>g.kind==='feature');
  assert(added.files.some(file=>file.name==='src/'+item.script && file.sha256===digest(factory)));
  assert.equal(changes.estimatedTransferBytes,metadata.packedBytes.used+added.packedBytes.used+registered.index.length);
  const fullStage=await stage(home,registered,required);
  assert.equal(await treeHash(join(home,'versions',VERSION),VERSION),base.report.tree);
  await discardStage(home,fullStage);
  console.log('V2 registered factory',JSON.stringify({bytes:factory.length,metadata:metadata.packedBytes.used,
    index:registered.index.length,featureGroup:added.packedBytes.used,unchanged:changes.unchanged.length,
    total:changes.estimatedTransferBytes}));
});

test('excess owners coalesce only within their kind and extended artwork outgrows both V1 ceilings',async t=>{
  const {source,home}=await workspace(t,true);
  const modules=[];
  for(let i=0;i<25;i++){
    const name='rare-'+i,script=name+'.js';
    await writeFile(join(source,'src',script),'(function createView(){return {value:'+i+'}})',{flag:'wx'});
    modules.push({name,script,requires:['usage']});
  }
  const plate=await readFile(join(source,'src',plateFile('extra-peek')));
  const art=new Set(['art','skin',...historical].map(id=>'src/'+plateFile(id)));
  for(let i=0;i<7;i++){
    const name='src/'+plateFile('extra-probe'+i);
    await writeFile(join(source,name),plate,{flag:'wx'});
    art.add(name);
  }
  const release=await signed(source,modules);
  const featuresOnly=new Set(modules.flatMap(m=>[m.script,m.style].filter(Boolean).map(key=>'src/'+key)));
  const {groups}=release.report;
  assert.equal(groups.length,24);
  assert(groups.some(g=>g.kind==='feature'&&g.files.length>2));
  for(const group of groups)for(const file of group.files){
    assert.equal(group.kind,art.has(file.name)?'art':featuresOnly.has(file.name)?'feature':'core');
  }
  const projected=legacyArtwork(release.files,historical);
  assert.equal(projected.files.used,historical.length+7);
  assert.deepEqual(projected.violations,['files','totalBytes']);
  const excessive=parseIndex(release.index,expected);
  excessive.groups.push(excessive.groups[0]);
  assert.throws(()=>parseIndex(gzipSync(JSON.stringify(excessive)),expected),/UPDATE_MANIFEST/);
  await discardStage(home,await stage(home,release));
  console.log('V2 coalesced',JSON.stringify({featureOwners:modules.length,artOwners:art.size,
    groups:groups.length,oldPlateCount:projected.files.used,oldPlateBytes:projected.totalBytes.used}));
});

test('V2 keeps independent file, tree, group, compressed transfer and index limits',async t=>{
  assert.deepEqual(bundleLimits,{indexBytes:256*1024,packBytes:8*MiB,groups:24,
    files:300,fileBytes:4*MiB,totalBytes:64*MiB,groupBytes:7*MiB,maxWire:65*MiB});
  const {source}=await workspace(t,true);
  const {files,index,packs}=await signed(source,[]);
  const pack=()=>packAdapter(files,expected);
  const modified=change=>{
    const meta=parseIndex(index,expected);
    change(meta);
    return gzipSync(JSON.stringify(meta));
  };
  const decoded=change=>parseIndex(modified(change),expected);
  assert.throws(()=>parseIndex(Buffer.alloc(bundleLimits.indexBytes+1),expected),/UPDATE_LIMIT/);
  assert.throws(()=>parseIndex(gzipSync(Buffer.alloc(bundleLimits.indexBytes+1)),expected),/UPDATE_ARCHIVE/);
  decoded(m=>{m.groups[0].bytes=8*MiB;});
  assert.throws(()=>decoded(m=>{m.groups[0].bytes=8*MiB+1;}),/UPDATE_MANIFEST/);
  const wire=(m,amount)=>{
    for(const g of m.groups){
      g.bytes=Math.min(8*MiB,amount-(m.groups.length-1-m.groups.indexOf(g)));
      amount-=g.bytes;
    }
    assert.equal(amount,0);
  };
  decoded(m=>wire(m,65*MiB));
  assert.throws(()=>decoded(m=>wire(m,65*MiB+1)),/UPDATE_LIMIT/);
  const invalid=modified(m=>{m.groups[0].files[0].sha256='0'.repeat(64);});
  assert.throws(()=>unpackAdapter(invalid,packs,expected),/UPDATE_DIGEST/);

  // Force both one-unit boundaries in a single actual pack. Two unused
  // optional files share a dedicated owner and span exactly seven MiB.
  const feature={name:'edge',script:'edge.js',style:'edge.css'};
  files.set('src/edge.js',Buffer.alloc(4*MiB,65));
  files.set('src/edge.css',Buffer.alloc(3*MiB,66));
  const edge=packAdapter(files,{...expected,features:[feature]});
  const meta=parseIndex(edge.index,expected);
  const group=meta.groups.find(g=>g.files.some(file=>file.name==='src/edge.js'));
  assert.equal(group.files.reduce((n,f)=>n+f.bytes,0),7*MiB);
  assert.equal(unpackAdapter(edge.index,edge.packs,expected).size,files.size);
  group.files.find(f=>f.name==='src/edge.css').bytes++;
  assert.throws(()=>parseIndex(gzipSync(JSON.stringify(meta)),expected),/UPDATE_LIMIT/);
  files.set('src/edge.js',Buffer.alloc(4*MiB+1));
  assert.throws(pack,/UPDATE_LIMIT/);
  files.delete('src/edge.js');
  files.delete('src/edge.css');
  const fill=Buffer.alloc(3*MiB,32);
  let remaining=64*MiB-[...files.values()].reduce((n,b)=>n+b.length,0);
  while(remaining>300){
    const length=Math.min(remaining-300,fill.length);
    files.set('src/full-'+files.size+'.mjs',fill.subarray(0,length));
    remaining-=length;
  }
  while(files.size<299){
    files.set('src/tiny-'+files.size+'.mjs',Buffer.from('1'));
    remaining--;
  }
  files.set('src/tail.mjs',Buffer.alloc(remaining,32));
  const max=pack(),summary=parseIndex(max.index,expected);
  assert.equal(unpackAdapter(max.index,max.packs,expected).size,300);
  assert.equal(summary.groups.flatMap(g=>g.files).reduce((n,row)=>n+row.bytes,0),64*MiB);
  files.set('src/tail.mjs',Buffer.alloc(remaining+1));
  assert.throws(pack,/UPDATE_LIMIT/);
  files.set('src/tail.mjs',Buffer.alloc(remaining-1));
  files.set('src/overflow.mjs',Buffer.from('1'));
  assert.throws(pack,/UPDATE_LIMIT/);
});
