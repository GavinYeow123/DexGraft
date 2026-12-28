import {test} from 'node:test';
import {equal,deepEqual,rejects,throws} from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {copyFile,mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {assemble,betaListingBudget,channelFor,publishDraft,releaseLimits,splitKeke,UncertainWrite,verifyAssets,verifySourceZip} from '../scripts/publish.mjs';
import {buildBundleRelease,buildRelease} from '../scripts/sign-release.mjs';
import {copyDocuments} from '../scripts/distribution-docs.mjs';
import {createSourceArchive} from './source-archive.mjs';
import {PRODUCT_VERSION,VERSION,NATIVE_BASE} from '../src/settings.mjs';
import {signedProduct} from '../src/product-release.mjs';
import {digest,manifestName,signatureName,packageName,verifyManifest} from '../src/update-package.mjs';
import {bundleLimits,bundleName,parseIndex,unpackAdapter} from '../src/adapter-bundles.mjs';
import {coreName,deliveryPlates,originalPlates,plateFile,readImageModule} from '../src/keke-assets.mjs';
import {features} from '../src/render-assets.mjs';

const tag='v'+PRODUCT_VERSION,prefix='DexGraft-'+PRODUCT_VERSION,sha='a'.repeat(40);
const expected={version:PRODUCT_VERSION,adapter:VERSION,native:NATIVE_BASE};
function recalculateChecksums(assets) {
  assets.set('SHA256SUMS.txt',Buffer.from([...assets.keys()].filter(k=>k!=='SHA256SUMS.txt')
    .sort().map(name=>digest(assets.get(name))+'  '+name+'\n').join('')));
}
test('only supported product tags can select Stable or Beta',()=>{
  equal(channelFor('v1.0.0'),'stable');
  equal(channelFor('v1.3.7'),'stable');
  for(const valid of ['v1.0.0-beta.1','v2.0.0-rc.2','v1.0.0-beta'])equal(channelFor(valid),'beta');
  for(const bad of ['v1.0.0-beta.01','1.0.0','v1.0.0+test','v1.0.0/other','main'])throws(()=>channelFor(bad));
});

test('release signing without the environment secret stops before reading any build inputs',()=>{
  const script=fileURLToPath(new URL('../scripts/publish.mjs',import.meta.url));
  const result=spawnSync(process.execPath,[script,'sign','missing','missing','missing',tag],{
    windowsHide:true,encoding:'utf8',env:{SystemRoot:process.env.SystemRoot}
  });
  equal(result.status,1);
  equal(result.stderr.trim(),'PUBLISH_NO_KEY');
});

test('the five-plate V1 fixture stays compact and an old native declaration cannot sign V2',async t=>{
  const root=await mkdtemp(join(tmpdir(),'dg-five-'));
  t.after(()=>rm(root,{recursive:true,maxRetries:5}));
  const src=join(root,'src'),settings=join(src,'settings.mjs');
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  await copyDocuments(root);
  await mkdir(src);
  for(const id of ['art','skin',...originalPlates]){
    const file=plateFile(id);
    await copyFile(new URL('../src/'+file,import.meta.url),join(src,file));
  }
  await writeFile(join(src,'runner.mjs'),'export default 1;');
  const declare=native=>writeFile(settings,"export const VERSION = '"+VERSION+"';\n"+
    "export const NATIVE_BASE = '"+native+"';\nexport const PRODUCT_VERSION = '"+PRODUCT_VERSION+"';\n");
  await declare(NATIVE_BASE);
  const {assets}=await buildRelease({root,version:VERSION,privateKey});
  const legacy=assets.get(packageName(VERSION));
  const manifest=verifyManifest(assets.get(manifestName),assets.get(signatureName),publicKey,VERSION,NATIVE_BASE);
  equal(manifest.format,undefined);
  equal(digest(legacy),manifest.sha256);
  const split=await splitKeke(legacy);
  equal(split.get(coreName(PRODUCT_VERSION)).length<legacy.length*.65,true);
  await declare('0.15.0.28');
  await rejects(buildBundleRelease({root,version:VERSION,privateKey,features:[]}),/UPDATE_NATIVE_REQUIRED/);
});

test('Source.zip covers every reviewed file exactly once, including dotfiles and raw bytes',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dg-zip-'));
  t.after(()=>rm(dir,{recursive:true,maxRetries:5}));
  const path=join(dir,'Source.zip'),count=await createSourceArchive(path);
  const zip=await readFile(path);
  equal(await verifySourceZip(zip),count);
  const end=zip.length-22,central=zip.readUInt32LE(end+16);
  equal(zip.subarray(30,44).toString(),'.gitattributes');
  const invalid=async edit=>{
    const bytes=Buffer.from(zip);
    edit(bytes);
    await rejects(verifySourceZip(bytes),/PUBLISH_SOURCE_ZIP/);
  };
  for(const bad of [Buffer.alloc(1),zip.subarray(0,-1),Buffer.concat([zip,Buffer.alloc(1)])])
    await rejects(verifySourceZip(bad),/PUBLISH_SOURCE_ZIP/);
  for(const delta of [-1,1])await invalid(b=>{
    b.writeUInt16LE(count+delta,end+8);b.writeUInt16LE(count+delta,end+10);
  });
  await invalid(b=>{b[30]^=1;}); // Local name only
  await invalid(b=>{b[central+46]^=1;}); // Central name only
  for(const name of ['../outside.txt','.GitAttributes','src/bridge.mjs'])await invalid(b=>{
    equal(name.length,14);
    b.write(name,30);b.write(name,central+46);
  });
  await invalid(b=>{b[central+42]^=1;}); // Central offset
  await invalid(b=>{b[central+41]^=1;}); // File attributes
  await invalid(b=>{b[14]^=1;b[central+16]^=1;}); // CRC
  await invalid(b=>{b.writeUInt32LE(0xffffffff,22);b.writeUInt32LE(0xffffffff,central+24);});
  await invalid(b=>{b[44]^=1;}); // Deflate stream with unchanged headers
});

test('both full packages and the adapter are bound to one product manifest and pinned public key',async t=>{
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const build=await mkdtemp(join(tmpdir(),'dg-publish-'));
  t.after(()=>rm(build,{recursive:true,maxRetries:5}));
  const p=join(build,'portable'),sourceZip=join(build,prefix+'-Source.zip');
  await mkdir(join(p,'runtime'),{recursive:true});
  await mkdir(join(p,'versions'));
  const base={'Launcher.exe':'shell','Maintenance.exe':'shell','runtime/node.exe':'node','LICENSE':'license'};
  for (const [name,text] of Object.entries({...base,'powertools.json':JSON.stringify({base:VERSION,native:NATIVE_BASE}),
    'current.json':'state','versions/adapter':'adapter'}))await writeFile(join(p,name),text);
  const {crc32}=await import('node:zlib');
  const header=Buffer.alloc(30),node=Buffer.from('node'),name=Buffer.from('runtime/node.exe');
  header.writeUInt32LE(0x04034b50);header.writeUInt32LE(crc32(node),14);
  header.writeUInt32LE(node.length,18);header.writeUInt32LE(node.length,22);
  header.writeUInt16LE(name.length,26);
  const zip=Buffer.concat([header,name,node,Buffer.from([80,75,1,2])]);
  await writeFile(sourceZip,'source');
  await writeFile(join(build,prefix+'-Portable-x64.zip'),zip);
  const exe=join(build,prefix+'-Setup-x64.exe');
  await writeFile(exe,Buffer.concat([Buffer.from('MZ'),zip]));
  const params={build,sourceZip,privateKey,tag};
  await rejects(assemble(params),/KEY_MISMATCH/);
  await rejects(assemble({...params,tag:'v0.0.1'},publicKey),/VERSION/);
  await rejects(assemble(params,publicKey),/PUBLISH_SOURCE_ZIP/);
  await rm(sourceZip);
  await createSourceArchive(sourceZip);
  const assets=await assemble(params,publicKey);
  const index=assets.get(packageName(VERSION));
  const {groups,schema}=parseIndex(index,expected);
  equal(schema,2);
  equal(index.length<=256*1024,true);
  equal(groups.length>0&&groups.length<=bundleLimits.groups,true);
  equal(assets.size,12+groups.length);
  deepEqual([...releaseLimits(assets,publicKey).keys()].sort(),[...assets.keys()].sort());
  equal(assets.get('SHA256SUMS.txt').length<=4096,true);
  equal(assets.has(prefix+'-Code.ptgz'),false);
  const packs=new Map();
  for(const [i,group] of groups.entries()) {
    equal(group.name,bundleName(PRODUCT_VERSION,i));
    const packed=assets.get(group.name);
    equal(packed.length,group.bytes);
    equal(digest(packed),group.sha256);
    packs.set(group.name,packed);
  }
  const files=unpackAdapter(index,packs,expected);
  const images=['art','skin',...deliveryPlates].map(plateFile);
  deepEqual(groups.filter(g=>g.kind==='art').flatMap(g=>g.files.map(f=>f.name)).sort(),
    images.map(name=>'src/'+name).sort());
  for(const id of ['art','skin',...deliveryPlates]) {
    const image=readImageModule(id,files.get('src/'+plateFile(id)));
    equal(image.toString('ascii',8,16),'WEBPVP8L');
    const original=await readFile(new URL('../src/'+plateFile(id),import.meta.url));
    equal(digest(image),digest(readImageModule(id,original)));
  }
  for(const {script,style} of features) {
    const group=groups.find(g=>g.files.some(f=>f.name==='src/'+script));
    equal(group.kind,'feature');
    if(style)equal(group.files.some(f=>f.name==='src/'+style),true);
  }
  // Every asset is authenticated independently of the unsigned checksum list.
  const delta=verifyManifest(assets.get(manifestName),assets.get(signatureName),publicKey,VERSION,NATIVE_BASE);
  equal(delta.format,2);
  equal(delta.sha256,digest(index));
  equal(delta.bytes,index.length);
  equal(assets.get(prefix+'-Runtime.bin').equals(node),true);
  equal(assets.get(prefix+'-Native.bin').includes(Buffer.from('nodePK')),false);
  const m=signedProduct(assets.get('dexgraft-release.json'),assets.get('dexgraft-release.sig'),publicKey,PRODUCT_VERSION);
  equal(Object.hasOwn(m,'keke'),false);
  equal(m.incremental.format,2);
  equal(m.incremental.sha256,digest(index));
  equal(m.incremental.bytes,index.length);
  equal(m.native,NATIVE_BASE);
  equal(m.handoff,1);
  equal(m.components.nodeHash,digest(node));
  equal(m.components.imageHash,digest(zip));
  equal(m.adapter,VERSION);
  equal(m.incremental.name,packageName(VERSION));
  equal(m.baseHash,digest(Object.keys(base).sort().map(k=>k+' '+digest(base[k])+'\n').join('')));
  for(const name of assets.keys()){
    const copy=new Map(assets),changed=Buffer.from(assets.get(name));
    changed[0]^=1;
    copy.set(name,changed);
    if(name!=='SHA256SUMS.txt')recalculateChecksums(copy);
    await rejects(verifyAssets(copy,tag,publicKey),name);
  }
  for(const name of [groups[0].name,prefix+'-Native.bin',prefix+'-Runtime.bin']){
    const missing=new Map(assets);
    missing.delete(name);
    await rejects(verifyAssets(missing,tag,publicKey),/PUBLISH_ASSETS/);
    missing.set('../unknown',assets.get(name));
    await rejects(verifyAssets(missing,tag,publicKey),/PUBLISH_ASSETS/);
  }
  // Re-signing a confused V1/V2 descriptor does not make it publishable.
  for(const [file,sig,edit] of [
    ['dexgraft-release.json','dexgraft-release.sig',doc=>delete doc.incremental.format],
    ['dexgraft-release.json','dexgraft-release.sig',doc=>doc.keke={}],
    [manifestName,signatureName,doc=>delete doc.format]
  ]){
    const altered=new Map(assets),doc=JSON.parse(altered.get(file));
    edit(doc);
    const bytes=Buffer.from(JSON.stringify(doc));
    altered.set(file,bytes);altered.set(sig,sign(null,bytes,privateKey));
    recalculateChecksums(altered);
    await rejects(verifyAssets(altered,tag,publicKey));
  }
  // Source.zip is outside the product signature. Recomputing the unsigned
  // checksum list must not permit a replacement source archive.
  const swapped=new Map(assets);
  swapped.set(prefix+'-Source.zip',Buffer.from('other sources'));
  recalculateChecksums(swapped);
  await rejects(verifyAssets(swapped,tag,publicKey),/PUBLISH_SOURCE_ZIP/);
  await writeFile(exe,'wrong installer');
  await rejects(assemble(params,publicKey),/BUNDLE/);

  // V1 readers may use components up to exactly 24 MiB. Larger record
  // streams must omit both descriptors and both files. Keep the full ZIP.
  const limit=24*1024*1024,portable=join(build,prefix+'-Portable-x64.zip');
  for(const size of [limit,limit+1]){
    const record=Buffer.alloc(size-(zip.length-node.length));
    record.writeUInt32LE(0x04034b50);
    record.writeUInt32LE(record.length-31,18);
    record.writeUInt32LE(record.length-31,22);
    record.writeUInt16LE(1,26);
    record.write('x',30);
    const large=Buffer.concat([record,zip]);
    await writeFile(portable,large);
    await writeFile(exe,Buffer.concat([Buffer.from('MZ'),large]));
    const variant=await assemble(params,publicKey);
    const product=signedProduct(variant.get('dexgraft-release.json'),variant.get('dexgraft-release.sig'),publicKey,PRODUCT_VERSION);
    equal(Object.hasOwn(product,'components'),size===limit);
    equal(variant.has(prefix+'-Native.bin'),size===limit);
    equal(variant.has(prefix+'-Runtime.bin'),size===limit);
    equal(product.portable.sha256,digest(large));
    if(size===limit)equal(product.components.core.bytes,limit);
    else {
      variant.set(prefix+'-Runtime.bin',node);
      await rejects(verifyAssets(variant,tag,publicKey),/PUBLISH_ASSETS/);
      large[record.length+14]^=1;
      await writeFile(portable,large);
      await rejects(assemble(params,publicKey),/PUBLISH_NODE/);
    }
  }
});

function assertNotes(text){
  for(const name of ['Setup-x64.exe','Portable-x64.zip','Source.zip','SHA256SUMS.txt'])
    equal(text.includes('https://github.com/GavinYeow123/DexGraft/releases/download/'+tag+'/'+
      (name==='SHA256SUMS.txt'?'':prefix+'-')+name),true,'Missing versioned link to '+name);
  equal(text.includes('[!WARNING]'),false);
  equal(text.length<=4096,true);
}

function fakeGitHub(fault,history=[]) {
  const assets=new Map([['demo.zip',Buffer.from('demo')],['demo.sig',Buffer.from('sig')]]);
  const calls=[];
  let release,reads=0;
  const request=async(method,path,body)=>{
    calls.push(method+' '+path);
    if(path==='/commits/refs/tags/'+tag)return {sha:fault==='moved'&&++reads===2?'0'.repeat(40):sha};
    if(path.startsWith('/releases?per_page=100&page=')){
      const start=(Number(path.split('=').at(-1))-1)*100;
      return fault==='exists'?[{tag_name:tag}]:history.slice(start,start+100);
    }
    if(path==='/releases'&&method==='POST'){
      equal(body.draft,true);
      assertNotes(body.body);
      equal(body.generate_release_notes,undefined);
      equal(body.prerelease,channelFor(tag)==='beta');
      return release={...body,id:42,assets:[]};
    }
    if(path.startsWith('/releases/42/assets?name=')&&method==='POST') {
      const name=path.split('=')[1];
      release.assets.push({name,state:'uploaded',size:body.length,digest:'sha256:'+(fault==='changed'?'bad':digest(body)),
        uploader:{login:'fixture',metadata:fault==='huge'?'x'.repeat(2*1024*1024):''}});
      return;
    }
    if(path==='/releases/42'&&method==='GET')return release;
    if(path==='/releases/42'&&method==='PATCH') {
      equal(body.make_latest,channelFor(tag)==='beta'?'false':'true');
      Object.assign(release,body);
      return release;
    }
    throw Error('Unexpected request');
  };
  const warnings=[],reports=[];
  const log={log:(...args)=>reports.push(args),warn:text=>warnings.push(text)};
  return {params:{tag,sha,assets,request,log},calls,warnings,reports};
}

test('only a verified new draft can be published and the public release is read back',async()=>{
  const {params,calls}=fakeGitHub();
  await publishDraft(params);
  equal(calls.filter(call=>call.includes('/releases?per_page=')).length,1);
  deepEqual(calls.slice(-4),['GET /releases/42','GET /commits/refs/tags/'+tag,'PATCH /releases/42','GET /releases/42']);
});
test('legacy Beta list uses UTF-8 for this release and at most 99 older public rows',()=>{
  const current=Array.from({length:100},(_,i)=>({tag_name:'v0.0.'+i,draft:false,prerelease:i%2===1,
    body:i===99?'x'.repeat(4*1024*1024):'已发布',assets:[]}));
  const draft={draft:true,published_at:null,body:'说明',assets:[{name:'分片',size:123,digest:sha}]};
  const ready={...draft,draft:false,published_at:'2026-01-01T00:00:00Z'};
  const before=structuredClone(current);
  const measured=betaListingBudget([{draft:true,body:'DRAFT'},...current],draft);
  equal(measured.currentBytes,Buffer.byteLength(JSON.stringify(current)));
  equal(measured.count,100);
  equal(measured.bytes,Buffer.byteLength(JSON.stringify([ready,...current.slice(0,99)])));
  equal(measured.warning,false,'the evicted 100th row is no longer in the projected response');
  deepEqual(current,before);
  equal(draft.draft,true);
  const limit=4*1024*1024;
  const fit=limit-betaListingBudget([],draft).bytes;
  for(const n of [-1,0,1]){
    const result=betaListingBudget([],{...draft,body:draft.body+'x'.repeat(fit+n)});
    equal(result.limit,limit);
    equal(result.remaining,-n||0);
    equal(result.warning,true);
  }
});
test('the upload gate admits exactly 4 MiB and leaves an oversized release in draft',async()=>{
  const near=[{tag_name:'v0.0.1-beta',prerelease:true,draft:false,body:'旧版',assets:[]}];
  // Use the very same verified draft fields including full upload metadata.
  const {params}=fakeGitHub();
  let budget;
  await publishDraft({...params,request:async (...args)=>{
    const response=await params.request(...args);
    if(args[0]==='GET'&&args[1]==='/releases/42'&&response.draft)budget=betaListingBudget(near,response);
    return response;
  }});
  near[0].body+='x'.repeat(budget.remaining);
  const exact=fakeGitHub(null,near);
  await publishDraft(exact.params);
  equal(exact.calls.includes('PATCH /releases/42'),true);
  equal(exact.warnings.length,1);
  equal(exact.reports[0][1],31,'published readers through v1.12.1');
  near[0].body+='x';
  for(const {params,calls} of [fakeGitHub(null,near),fakeGitHub('huge')]){
    await rejects(publishDraft(params),/PUBLISH_BETA_LIST_SIZE/);
    equal(calls.includes('GET /releases/42'),true);
    equal(calls.includes('PATCH /releases/42'),false);
  }
});
test('duplicate releases, moved tags and mismatched GitHub digests stop publication',async()=>{
  for(const [fault,expected] of [['exists',/EXISTS/],['moved',/TAG_MOVED/],['changed',/REMOTE_ASSET/]]){
    const {params,calls}=fakeGitHub(fault);
    await rejects(publishDraft(params),expected);
    equal(calls.includes('PATCH /releases/42'),false);
    if(fault==='exists')equal(calls.some(c=>c.startsWith('POST')),false);
  }
});

test('lost upload and publish responses require independent readback, never a second write',async()=>{
  const {params,calls}=fakeGitHub(),events=[];
  params.log.info=(...args)=>events.push(args.join(' '));
  const request=async(method,path,body)=>{
    const result=await params.request(method,path,body);
    if(method==='PATCH'||method==='POST'&&path.includes('/assets?'))throw new UncertainWrite('PRIVATE');
    return result;
  };
  await publishDraft({...params,request});
  equal(calls.filter(s=>s.startsWith('POST ')).length,3);
  equal(calls.filter(s=>s.startsWith('PATCH ')).length,1);
  equal(calls.filter(s=>s==='GET /releases/42').length,5);
  equal(events.filter(s=>s.includes('release asset demo.')).length,2);
  equal(events.filter(s=>s.includes('release confirm upload')).length,2);
  equal(events.some(s=>/PRIVATE|https:|\/releases\//.test(s)),false);
});

test('unconfirmed, changed, mismatched or duplicate upload inventory cannot advance a draft',async()=>{
  for(const change of [
    r=>r.assets.pop(),r=>r.assets.push({...r.assets[0]}),r=>r.assets[0].size++,r=>r.assets[0].digest='changed',
    r=>r.assets[0].state='starter',r=>r.id++,r=>r.draft=false,r=>r.prerelease=!r.prerelease,r=>r.tag_name='v1.0.0'
  ]){
    const {params,calls}=fakeGitHub();
    const request=async(method,path,body)=>{
      const result=await params.request(method,path,body);
      if(method==='POST'&&path.endsWith('demo.sig'))throw new UncertainWrite();
      if(method==='GET'&&path==='/releases/42')change(result);
      return result;
    };
    await rejects(publishDraft({...params,request}),/PUBLISH_REMOTE/,String(change));
    equal(calls.some(s=>s.startsWith('PATCH ')),false);
    equal(calls.filter(s=>s.endsWith('demo.sig')).length,1);
  }
  for(const kind of ['conflict','tag-moved','readback']){
    const {params,calls}=fakeGitHub(kind==='tag-moved'?'moved':null);
    const request=async(method,path,body)=>{
      const result=await params.request(method,path,body);
      if(method==='POST'&&path.includes('/assets?'))throw kind==='conflict'?Error('HTTP_422'):new UncertainWrite();
      if(kind==='readback'&&path==='/releases/42')throw Error('READ_FAILED');
      return result;
    };
    await rejects(publishDraft({...params,request}),/HTTP_422|TAG_MOVED|READ_FAILED/);
    equal(calls.some(s=>s.startsWith('PATCH ')),false);
    equal(calls.filter(s=>s.includes('assets?')).length,1);
  }
});
