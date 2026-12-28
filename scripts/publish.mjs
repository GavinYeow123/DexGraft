// Only the upload subcommand talks to GitHub. Signing uses an environment
// secret and a compiled-in public key. CLI callers cannot override that key.
import {createHash,createPrivateKey,createPublicKey,sign} from 'node:crypto';
import {lstat,mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {realpath} from 'node:fs/promises';
import {crc32,gunzipSync,gzipSync,inflateRawSync} from 'node:zlib';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {inspectText,inventory} from './source-check.mjs';
import {queue,sequential} from './review-schedule.mjs';
import {buildBundleRelease} from './sign-release.mjs';
import {releaseDocuments} from './distribution-docs.mjs';
import {VERSION,PRODUCT_VERSION,NATIVE_BASE,HANDOFF_PROTOCOL} from '../src/settings.mjs';
import {RELEASE} from '../src/release-source.mjs';
import {maxFull,signedProduct} from '../src/product-release.mjs';
import {extractProgram} from '../src/full-update.mjs';
import {coreName,plateName,plateFile,deliveryPlates,originalPlates,readPlateModule,readImageModule,checkArtIndex} from '../src/keke-assets.mjs';
import {bundleLimits,parseIndex,unpackAdapter} from '../src/adapter-bundles.mjs';
import {compareVersions,digest,installable,manifestName,maxPackage,nativeProduct,packageName,parseVersion,
  plainDir,publicKeyOf,signatureName,unpackEntries,verifyManifest} from '../src/update-package.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const repo='GavinYeow123/DexGraft';
const product='DexGraft/windows-x64', version=PRODUCT_VERSION, adapter=VERSION, native=NATIVE_BASE;
const prefix='DexGraft-'+version;
const setup=prefix+'-Setup-x64.exe',portable=prefix+'-Portable-x64.zip',source=prefix+'-Source.zip';
const nativeAsset=prefix+'-Native.bin',runtimeAsset=prefix+'-Runtime.bin';
const increment=packageName(adapter),notice='DexGraft-'+adapter+'-Notices.txt';
const manifest='dexgraft-release.json',signature='dexgraft-release.sig',checksums='SHA256SUMS.txt';
const nativeLimit=24*1024*1024;
const limits=new Map([[setup,maxFull],[portable,maxFull],[source,maxFull],[manifest,4096],[signature,64],
  [increment,bundleLimits.indexBytes],[manifestName,4096],[signatureName,64],[notice,4*1024*1024],[checksums,4096]]);
const expected={version,adapter,native};
const requireBuild=(ok,code)=>{if(!ok)throw Error('PUBLISH_'+code);};
const row=(name,bytes)=>({name,bytes:bytes.length,sha256:digest(bytes)});
const sums=assets=>Buffer.from([...assets.keys()].filter(k=>k!==checksums).sort()
  .map(name=>digest(assets.get(name))+'  '+name+'\n').join(''));

async function file(path,max) {
  const st=await lstat(path);
  requireBuild(st.isFile()&&st.nlink===1&&st.size>0&&st.size<=max,'FILE');
  return readFile(path);
}

async function sourceCatalog() {
  const path='scripts/source-files.txt';
  const text=(await file(join(root,path),4*1024*1024)).toString('utf8').replaceAll('\r\n','\n');
  const catalog=text.trimEnd().split('\n');
  requireBuild(catalog.includes(path)&&text===catalog.toSorted().join('\n')+'\n'&&
    new Set(catalog.map(name=>name.toLowerCase())).size===catalog.length,'CATALOG');
  for(const name of catalog) {
    requireBuild(name.split('/').every(p=>/^[a-zA-Z0-9_.-]+$/.test(p)&&p!=='.'&&p!=='..'),'PATH');
  }
  return catalog;
}

async function sourceFile(name) {
  let dir=root;
  for (const part of name.split('/').slice(0,-1)) {dir=join(dir,part);await plainDir(dir);}
  const data=await file(join(root,name),4*1024*1024);
  inspectText(name,data);
  return data;
}

// No .git, test output, local keys or incidental files from the checkout.
export async function prepareSource(dest) {
  const catalog=await sourceCatalog();
  await mkdir(dirname(dest),{recursive:true});
  await mkdir(dest);
  await queue(catalog,async name=>{
    const data=await sourceFile(name);
    await mkdir(dirname(join(dest,name)),{recursive:true});
    await writeFile(join(dest,name),data,{flag:'wx'});
  },sequential()?1:4);
  return inventory(dest);
}

// Accept only New-DexGraftArchive's single-disk ZIP format. Walk both views
// together, allowing neither hidden local records nor alternate central names.
// Use the checkout's catalog, never a catalog supplied by the archive.
export async function verifySourceZip(zip) {
  const check=ok=>requireBuild(ok,'SOURCE_ZIP');
  check(Buffer.isBuffer(zip)&&zip.length>=22&&zip.length<=limits.get(source));
  const catalog=await sourceCatalog(),pending=new Set(catalog);
  const end=zip.length-22,start=zip.readUInt32LE(end+16);
  check(zip.readUInt32LE(end)===0x06054b50&&zip.readUInt32LE(end+4)===0&&
    zip.readUInt16LE(end+8)===pending.size&&zip.readUInt16LE(end+10)===pending.size&&
    start+zip.readUInt32LE(end+12)===end&&zip.readUInt16LE(end+20)===0);
  let local=0,central=start;
  while(pending.size) {
    check(local+30<=start&&central+46<=end&&zip.readUInt32LE(local)===0x04034b50&&
      zip.readUInt32LE(central)===0x02014b50&&zip.readUInt32LE(central+42)===local);
    // Version, flags, method, time, CRC, both sizes and name length must agree.
    // No encryption, descriptors, extra fields, comments, links or attributes.
    check(zip.subarray(local+4,local+28).equals(zip.subarray(central+6,central+30))&&
      zip.readUInt16LE(local+6)===0&&zip.readUInt16LE(local+28)===0&&
      zip.subarray(central+30,central+42).every(b=>b===0));
    const method=zip.readUInt16LE(local+8),compressed=zip.readUInt32LE(local+18);
    const size=zip.readUInt32LE(local+22),length=zip.readUInt16LE(local+26);
    const data=local+30+length;
    check((method===0||method===8)&&compressed>0&&data+compressed<=start&&central+46+length<=end);
    const nameBytes=zip.subarray(local+30,data),name=nameBytes.toString('latin1');
    check(nameBytes.equals(zip.subarray(central+46,central+46+length))&&pending.delete(name));
    const expected=await sourceFile(name);
    check(size===expected.length&&zip.readUInt32LE(local+14)===crc32(expected));
    const payload=zip.subarray(data,data+compressed);
    if(method===8) {
      let result;
      try {result=inflateRawSync(payload,{info:true,maxOutputLength:size});}
      catch {throw Error('PUBLISH_SOURCE_ZIP');}
      check(result.engine.bytesWritten===compressed&&result.buffer.equals(expected));
    } else check(payload.equals(expected));
    local=data+compressed;
    central+=46+length;
  }
  check(local===start&&central===end);
  return catalog.length;
}

export function channelFor(tag) {
  requireBuild(typeof tag==='string'&&tag.startsWith('v')&&installable(tag.slice(1)),'TAG');
  return parseVersion(tag.slice(1)).ids.length?'beta':'stable';
}
async function checkTag(tag) {
  const pkg=JSON.parse(await readFile(join(root,'package.json')));
  requireBuild(tag==='v'+version&&version===pkg.version&&installable(adapter)&&RELEASE.repo===repo,'VERSION');
  return channelFor(tag);
}

// Compute this over the exact portable tree used by both build outputs.
// Delivery tests independently extract both forms and compare their trees.
export async function baseHash(directory) {
  const hashes=new Map();
  async function visit(rel='') {
    await plainDir(join(directory,rel));
    for (const entry of await readdir(join(directory,rel),{withFileTypes:true})) {
      const name=rel+entry.name;
      if (['versions','current.json','powertools.json'].includes(name)) continue;
      requireBuild(/^[a-zA-Z0-9_.-]+$/.test(entry.name)&&!entry.isSymbolicLink(),'PATH');
      if (entry.isDirectory()) await visit(name+'/');
      else hashes.set(name,digest(await file(join(directory,name),maxFull)));
    }
  }
  await visit();
  requireBuild(hashes.has('Launcher.exe')&&hashes.get('Launcher.exe')===hashes.get('Maintenance.exe'),'NATIVE');
  return digest([...hashes.keys()].sort().map(name=>name+' '+hashes.get(name)+'\n').join(''));
}

// Split the original deterministic ZIP at the Node record. Native.bin is
// an internal record stream, never a user-extractable archive. Only the
// signed local records up to the central-directory marker are consumed.
export function splitProgram(zip){
  let pos=0,start,end,method,size,header;
  while(zip.readUInt32LE(pos)===0x04034b50){
    const length=zip.readUInt16LE(pos+26),body=pos+30+length+zip.readUInt16LE(pos+28);
    const next=body+zip.readUInt32LE(pos+18);
    requireBuild(next<=zip.length&&next>body,'RECORD');
    if(zip.toString('ascii',pos+30,pos+30+length)==='runtime/node.exe'){
      requireBuild(!start,'NODE');
      method=zip.readUInt16LE(pos+8);size=zip.readUInt32LE(pos+22);
      start=body;end=next;
      header=pos;
    }
    pos=next;
  }
  requireBuild(start&&zip.readUInt32LE(pos)===0x02014b50&&[0,8].includes(method)&&size>0&&size<=150*1024*1024,'NODE');
  const runtime=zip.subarray(start,end);
  const node=method?inflateRawSync(runtime,{maxOutputLength:size}):runtime;
  requireBuild(node.length===size&&crc32(node)===zip.readUInt32LE(header+14),'NODE');
  const parts=Buffer.concat([zip.subarray(0,start),zip.subarray(end,pos+4)]);
  parts.writeUInt16LE(0,header+8);
  parts.writeUInt32LE(size,header+18);
  const imageHash=createHash('sha256').update(parts.subarray(0,start)).update(node).update(parts.subarray(start)).digest('hex');
  return {runtime,parts,components:{core:row(nativeAsset,parts),runtime:row(runtimeAsset,runtime),
    offset:start,method,nodeBytes:size,nodeHash:digest(node),imageHash}};
}
// Historical V1 projection for regression tests. Neither signing nor release
// verification depends on the size or image count of this old format.
export async function splitKeke(incrementBytes){
  const entries=JSON.parse(gunzipSync(incrementBytes,{maxOutputLength:16*1024*1024}));
  const files=unpackEntries(entries,adapter),assets=new Map();
  for(const id of deliveryPlates){
    const name='src/'+plateFile(id);
    const data=await sourceFile(name);
    if(originalPlates.includes(id))requireBuild(files.get(name)?.equals(data),'KEKE_SOURCE');
    else requireBuild(!files.has(name),'KEKE_SOURCE');
    assets.set(plateName(version,id),readPlateModule(id,data));
    files.delete(name);
  }
  const code=gzipSync(JSON.stringify(entries.filter(([name])=>files.has(name))),{level:9});
  requireBuild(code.length<=maxPackage,'KEKE_CORE');
  assets.set(coreName(version),code);
  return assets;
}

export function artDescriptor(assets,ids=deliveryPlates){
  const index={schema:1,core:row(coreName(version),assets.get(coreName(version))),
    plates:ids.map(id=>({id,...row(plateName(version,id),assets.get(plateName(version,id)))}))};
  checkArtIndex(index,version);
  return index;
}

function descriptor(assets,hash,components) {
  return {schema:1,product,version,adapter,native,baseHash:hash,handoff:HANDOFF_PROTOCOL,components,
    setup:row(setup,assets.get(setup)),portable:row(portable,assets.get(portable)),
    incremental:{...row(increment,assets.get(increment)),format:2}};
}

function checkedAsset(assets,name,max) {
  const bytes=assets.get(name);
  requireBuild(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=max,'ASSETS');
  return bytes;
}

// These three names are fixed by the reviewed source. Verify them before
// using any pack name or length from the release, including in remote audits.
export function releaseLimits(assets,publicKey=RELEASE.publicKey) {
  const get=name=>checkedAsset(assets,name,limits.get(name));
  const m=signedProduct(get(manifest),get(signature),publicKey,version);
  const index=get(increment);
  requireBuild(m.adapter===adapter&&m.native===native&&m.incremental.format===2&&m.keke===undefined&&
    m.incremental.bytes===index.length&&m.incremental.sha256===digest(index),'MANIFEST');
  const result=new Map(limits);
  if(m.components){
    result.set(nativeAsset,nativeLimit);
    result.set(runtimeAsset,maxFull);
  }
  for(const pack of parseIndex(index,expected).groups)result.set(pack.name,pack.bytes);
  requireBuild(result.size<=256,'ASSETS');
  return result;
}

// Only a size overflow may remove the pair. Invalid ZIP records, a damaged
// runtime or an unexpected component set remain fatal.
function componentPair(zip) {
  const {runtime,parts,components}=splitProgram(zip);
  return {runtime,parts,components:parts.length<=nativeLimit?components:undefined,
    nodeHash:components.nodeHash};
}

export async function assemble({build,sourceZip,privateKey,tag},publicKey=RELEASE.publicKey) {
  await checkTag(tag);
  const key=privateKey?.type==='private'?privateKey:createPrivateKey(privateKey);
  requireBuild(createPublicKey(key).equals(publicKeyOf(publicKey)),'KEY_MISMATCH');
  const tree=join(build,'portable');
  await plainDir(build);await plainDir(tree);
  const meta=JSON.parse(await file(join(tree,'powertools.json'),4096));
  requireBuild(meta.base===adapter&&meta.native===native&&basename(sourceZip)===source,'BUILD');
  const archive=await file(sourceZip,limits.get(source));
  await verifySourceZip(archive);
  const {assets}=await buildBundleRelease({root,version:adapter,productVersion:version,privateKey:key,repo});
  for(const name of [setup,portable])assets.set(name,await file(join(build,name),limits.get(name)));
  assets.set(source,archive);
  const {parts,runtime,components,nodeHash}=componentPair(assets.get(portable));
  requireBuild(nodeHash===digest(await file(join(tree,'runtime','node.exe'),maxFull)),'NODE');
  if(components){
    assets.set(nativeAsset,parts);
    assets.set(runtimeAsset,runtime);
  }
  const bytes=Buffer.from(JSON.stringify(descriptor(assets,await baseHash(tree),components)));
  assets.set(manifest,bytes);
  assets.set(signature,sign(null,bytes,key));
  assets.set(checksums,sums(assets));
  await verifyAssets(assets,tag,publicKey);
  return assets;
}

export async function verifyAssets(assets,tag,publicKey=RELEASE.publicKey) {
  await checkTag(tag);
  const inventory=releaseLimits(assets,publicKey);
  requireBuild(assets.size===inventory.size,'ASSETS');
  for(const [name,max] of inventory)checkedAsset(assets,name,max);
  const data=assets.get(manifest),key=publicKeyOf(publicKey);
  const {baseHash:hash}=JSON.parse(data);
  const {parts,runtime,components}=componentPair(assets.get(portable));
  requireBuild(components?assets.has(nativeAsset)&&assets.has(runtimeAsset)&&
    parts.equals(assets.get(nativeAsset))&&runtime.equals(assets.get(runtimeAsset)):
    !assets.has(nativeAsset)&&!assets.has(runtimeAsset),'COMPONENT');
  requireBuild(data.equals(Buffer.from(JSON.stringify(descriptor(assets,hash,components)))),'MANIFEST');
  const exe=assets.get(setup),zip=assets.get(portable),offset=exe.indexOf(Buffer.from([80,75,3,4]));
  requireBuild(offset>0&&exe.subarray(offset,offset+zip.length).equals(zip),'BUNDLE');
  const delta=verifyManifest(assets.get(manifestName),assets.get(signatureName),key,adapter,native);
  const declaration={product:nativeProduct,version:adapter,...row(increment,assets.get(increment)),format:2};
  requireBuild(delta.format===2&&assets.get(manifestName).equals(Buffer.from(JSON.stringify(declaration))),'ADAPTER');
  requireBuild(assets.get(checksums).equals(sums(assets)),'CHECKSUMS');
  await verifiedAdapter(assets);
  await verifySourceZip(assets.get(source));
}

async function readAssets(dir,tag) {
  await plainDir(dir);
  const names=await readdir(dir);
  requireBuild(names.length>=limits.size&&names.length<=256,'ASSETS');
  const assets=new Map();
  for(const name of [manifest,signature,increment])assets.set(name,await file(join(dir,name),limits.get(name)));
  const inventory=releaseLimits(assets);
  requireBuild(names.length===inventory.size&&names.every(name=>inventory.has(name)),'ASSETS');
  for(const [name,max] of inventory)if(!assets.has(name))assets.set(name,await file(join(dir,name),max));
  await verifyAssets(assets,tag);
  await verifyDelivery(assets);
  return assets;
}

async function verifiedAdapter(assets) {
  const index=checkedAsset(assets,increment,bundleLimits.indexBytes);
  const packs=new Map(parseIndex(index,expected).groups.map(({name,bytes})=>[name,checkedAsset(assets,name,bytes)]));
  const files=unpackAdapter(index,packs,expected);
  const documents=await releaseDocuments(root),notices='src/distribution-notices.mjs';
  requireBuild(files.get(notices)?.equals(documents.comments)&&assets.get(notice)?.equals(documents.notice),'NOTICES');
  const names=(await sourceCatalog()).filter(name=>name.startsWith('src/'));
  requireBuild(files.size===names.length+1&&!names.includes(notices),'TREE');
  for(const name of names)requireBuild(files.get(name)?.equals(await sourceFile(name)),'TREE');
  // Artwork is now part of the verified tree. Keep the independent WebP
  // structural checks that used to run during the V1 image projection.
  for(const id of ['art','skin',...deliveryPlates])readImageModule(id,files.get('src/'+plateFile(id)));
  return files;
}

// Use the client's own extractor and compare all included adapter files.
// Never execute a launcher, installer or script from the supplied archive.
export async function verifyDelivery(assets) {
  const m=JSON.parse(assets.get(manifest));
  const files=await verifiedAdapter(assets);
  const stage=await mkdtemp(join(await realpath(tmpdir()),'dg-publish-check-'));
  try {
    await extractProgram(stage,{zip:assets.get(portable),m});
    const tree=join(stage,'versions',adapter);
    requireBuild((await readdir(join(tree,'src'))).length===files.size,'TREE');
    for(const [name,data] of files) {
      requireBuild(data.equals(await readFile(join(tree,name))),'TREE');
    }
  } finally {
    await rm(stage,{recursive:true,maxRetries:5});
  }
}

// The API response cannot redirect the token or select the upload host.
// Only a newly created draft id can be edited, never a pre-existing release.
export class UncertainWrite extends Error {}
function github(token) {
  requireBuild(token,'TOKEN');
  return async (method,path,data)=>{
    const binary=Buffer.isBuffer(data);
    const host=binary?'uploads.github.com':'api.github.com';
    let response;
    try{
      response=await fetch('https://'+host+'/repos/'+repo+path,{
        method,redirect:'error',signal:AbortSignal.timeout(180000),
        headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json',
          'Content-Type':binary?'application/octet-stream':'application/json','User-Agent':'DexGraft-Release'},
        body:binary?data:JSON.stringify(data)
      });
    }catch{
      if(binary||method==='PATCH')throw new UncertainWrite('PUBLISH_TRANSPORT');
      throw Error('PUBLISH_TRANSPORT');
    }
    if((binary||method==='PATCH')&&response.status>=500)throw new UncertainWrite('PUBLISH_SERVER');
    requireBuild(response.ok,'HTTP_'+response.status);
    try{return await response.json()}catch{
      if(binary||method==='PATCH')throw new UncertainWrite('PUBLISH_RESPONSE');
      throw Error('PUBLISH_RESPONSE');
    }
  };
}

// Through v1.12.1 the Beta updater reads the first 100 releases in one
// bounded response, including the attachment metadata on every release.
// Measure the real rows, never extrapolate today's asset count to future
// releases. GitHub may change counters, timestamps and JSON formatting.
export function betaListingBudget(releases,draft) {
  const limit=4*1024*1024;
  const current=releases.filter(row=>!row.draft).slice(0,100);
  const published={...draft,draft:false};
  if(published.published_at===null)published.published_at=new Date().toISOString().slice(0,19)+'Z';
  const next=[published,...current.slice(0,99)];
  const size=rows=>Buffer.byteLength(JSON.stringify(rows));
  const bytes=size(next),remaining=limit-bytes;
  return {currentBytes:size(current),count:next.length,bytes,limit,remaining,
    warning:remaining<limit/8};
}

export async function publishDraft({tag,sha,assets,request,log=console}) {
  const beta=(await checkTag(tag))==='beta';
  requireBuild(/^[a-f0-9]{40}$/.test(sha),'COMMIT');
  const verifyTag=async()=>requireBuild((await request('GET','/commits/refs/tags/'+tag)).sha===sha,'TAG_MOVED');
  await verifyTag();
  const listed=[];
  for(let page=1;;page++) {
    const releases=await request('GET','/releases?per_page=100&page='+page);
    requireBuild(Array.isArray(releases)&&page<=100,'LIST');
    for (const release of releases) {
      requireBuild(release.tag_name!==tag,'EXISTS');
      // The public list includes prereleases even for a Stable publication.
      if(!release.draft&&listed.length<100)listed.push(release);
      if (release.draft||(!beta&&release.prerelease)||!release.tag_name?.startsWith('v'))continue;
      const other=release.tag_name.slice(1);
      if(installable(other))requireBuild(compareVersions(version,other)>0,'OLDER');
    }
    if(releases.length<100)break;
  }
  // Show the same reviewed notes on GitHub and in the desktop updater.
  const notes=await readFile(join(root,'docs','release-'+tag+'.md'),'utf8').catch(e=>{
    if(e.code!=='ENOENT')throw e;
    return '';
  });
  requireBuild(notes.length<=4096,'NOTES');
  // Record only local operation names, not URLs, response bodies or tokens.
  async function timed(label,operation){
    const start=performance.now();
    let result='failed';
    try{
      const response=await operation();
      result='ok';
      return response;
    }finally{log.info?.('[timing] release',label,Math.round(performance.now()-start)+'ms',result)}
  }
  const draft=await timed('create draft',()=>request('POST','/releases',{tag_name:tag,target_commitish:sha,name:'DexGraft '+tag,
    ...(notes?{body:notes}:{generate_release_notes:true}),draft:true,prerelease:beta,make_latest:'false'}));
  requireBuild(Number.isSafeInteger(draft.id)&&draft.id>0&&draft.draft&&draft.tag_name===tag,'DRAFT');
  const draftId=draft.id,path='/releases/'+draftId;
  function verifyRemote(response,isDraft,items=assets) {
    requireBuild(response.id===draftId&&response.tag_name===tag&&response.draft===isDraft&&
      response.prerelease===beta&&Array.isArray(response.assets)&&response.assets.length===items.size,'REMOTE');
    for(const [name,item] of items) {
      const remote=response.assets.find(asset=>asset.name===name);
      requireBuild(remote?.state==='uploaded'&&remote.size===item.length&&remote.digest==='sha256:'+digest(item),'REMOTE_ASSET');
    }
  }
  // Exactly one write per name. A lost response is recoverable only if a
  // fresh read of this new draft proves the entire prefix, including this
  // asset. Refuse partial, duplicate, foreign and ambiguous inventories.
  const sent=new Map();
  for(const [name,data] of assets){
    sent.set(name,data);
    await timed('asset '+name+' '+data.length+' bytes',async()=>{
      try{await request('POST',path+'/assets?name='+encodeURIComponent(name),data)}
      catch(error){
        const state=await timed('confirm upload',()=>request('GET',path));
        verifyRemote(state,true,sent);
        await verifyTag();
        if(!(error instanceof UncertainWrite))throw error;
        log.info?.('Confirmed upload from the verified draft',name);
      }
    });
  }
  const uploaded=await timed('read draft',()=>request('GET',path));
  verifyRemote(uploaded,true);
  const budget=betaListingBudget(listed,uploaded);
  const history=JSON.parse(await readFile(join(root,'scripts','review-history.json'),'utf8'));
  const legacy=history.filter(row=>row.online&&compareVersions(row.version.slice(1),'1.12.1')<=0);
  log.log('Beta list for',legacy.length,'historical updater versions, UTF-8 JSON:',
    budget.currentBytes,'current,',budget.bytes,'projected for',budget.count,'releases,',budget.remaining,'bytes remaining');
  if(budget.warning)log.warn('::warning::The 4 MiB Beta list is near or over capacity. '+
    'Review pack grouping. Published timestamps, counters and GitHub formatting may differ.');
  requireBuild(budget.bytes<=budget.limit,'BETA_LIST_SIZE');
  await verifyTag();
  await timed('publish',async()=>{
    try{await request('PATCH',path,{draft:false,prerelease:beta,make_latest:beta?'false':'true'})}
    catch(error){
      if(!(error instanceof UncertainWrite))throw error;
      await verifyTag();
      verifyRemote(await timed('confirm publication',()=>request('GET',path)),false);
    }
  });
  verifyRemote(await timed('read published release',()=>request('GET',path)),false);
}

async function main([cmd,...args]) {
  const tag=args.at(-1);
  if (cmd==='source'&&args.length===1) {
    const result=await prepareSource(resolve(args[0]));
    console.log('Source',result.files,result.sha256);
  } else if (cmd==='verify-source'&&args.length===1) {
    const archive=await file(resolve(args[0]),limits.get(source));
    console.log('Verified source ZIP',await verifySourceZip(archive),'files',digest(archive));
  } else if (cmd==='sign'&&args.length===4) {
    const privateKey=process.env.DEXGRAFT_SIGNING_KEY;
    delete process.env.DEXGRAFT_SIGNING_KEY;
    requireBuild(privateKey,'NO_KEY');
    const [build,sourceZip,dir]=args.map(p=>resolve(p));
    const assets=await assemble({build,sourceZip,tag,privateKey});
    await verifyDelivery(assets);
    await mkdir(dir);
    for(const [name,data] of assets)await writeFile(join(dir,name),data,{flag:'wx'});
    await readAssets(dir,tag);
    console.log('Signed and verified',assets.size,'assets for',tag);
  } else if ((cmd==='verify'||cmd==='upload')&&args.length===2) {
    const assets=await readAssets(resolve(args[0]),tag);
    if(cmd==='upload') {
      const {GITHUB_ACTIONS,GITHUB_REPOSITORY,GITHUB_REF,GITHUB_SHA,GH_TOKEN}=process.env;
      requireBuild(GITHUB_ACTIONS==='true'&&GITHUB_REPOSITORY===repo&&GITHUB_REF==='refs/tags/'+tag,'REF');
      await publishDraft({tag,sha:GITHUB_SHA,assets,request:github(GH_TOKEN)});
    }
    console.log(cmd==='upload'?'Published and verified':'Verified',assets.size,'assets for',tag);
  } else throw Error('PUBLISH_ARGUMENTS');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {await main(process.argv.slice(2));}
  catch(e) {
    // Never print key input or a raw network failure.
    console.error(/^(PUBLISH|SOURCE|UPDATE)_[A-Z_0-9]+$/.test(e.message)?e.message:'Release preparation failed');
    process.exitCode=1;
  }
}
