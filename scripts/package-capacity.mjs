// Offline only. Verify the signed index and decode the actual distributed bytes.
// Legacy projections describe the fixed ceilings of installed V1 readers. They
// do not determine whether a V2 adapter can be built or unpacked.
import {generateKeyPairSync} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';
import {VERSION,PRODUCT_VERSION,NATIVE_BASE} from '../src/settings.mjs';
import {deliveryPlates,originalPlates,extraPlate,plateFile,readPlateModule} from '../src/keke-assets.mjs';
import {packageName,manifestName,signatureName,unpackEntries,verifyManifest,digest} from '../src/update-package.mjs';
import {bundleLimits,parseIndex,unpackAdapter} from '../src/adapter-bundles.mjs';
import {buildBundleRelease} from './sign-release.mjs';
import {assemble,verifyDelivery} from './publish.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)), MiB=1024*1024;
const expected={version:PRODUCT_VERSION,adapter:VERSION,native:NATIVE_BASE};
const sum=items=>items.reduce((n,value)=>n+value,0);
function measure(used,limit) {
  return {used,limit,remaining:limit-used};
}
function budget(name,used,limit) {
  if (!Number.isSafeInteger(used)||used<=0||used>limit) throw Error(name+' used '+used+' / '+limit);
  return measure(used,limit);
}

// Keep the exact V1 sort order, generated notices last and the two historical
// artwork projections. Measure even when one or more V1 bounds are exceeded.
export function legacyProjection(files,omit,version=VERSION) {
  const notice='src/distribution-notices.mjs';
  const names=[...files.keys()].filter(name=>name!==notice && !omit.has(name)).sort();
  names.push(notice);
  const rows=names.map(name=>[name,files.get(name).toString('base64')]);
  const bytes=names.map(name=>files.get(name).length);
  const largest=Math.max(...bytes),name=names[bytes.indexOf(largest)];
  const json=Buffer.from(JSON.stringify(rows));
  const body=gzipSync(json,{level:9});
  const limits={
    gzipBytes:measure(body.length,8*MiB),
    jsonBytes:measure(json.length,16*MiB),
    decodedBytes:measure(sum(bytes),10*MiB),
    files:measure(rows.length,256),
    largestBase64:{name,...measure(4*Math.ceil(largest/3),3*MiB)},
    largestFileBytes:measure(largest,3*MiB/4*3)
  };
  const violations=Object.keys(limits).filter(key=>limits[key].remaining<0);
  if (!violations.length) unpackEntries(rows,version);
  return {projection:true,fits:!violations.length,violations,sha256:digest(body),...limits,noticeBytes:files.get(notice).length};
}

export function legacyArtwork(files,registered=deliveryPlates) {
  const ids=new Set(registered);
  for(const name of files.keys()) {
    const id=/^src\/keke-(extra-[a-z0-9]+)\.mjs$/.exec(name)?.[1];
    if(extraPlate(id))ids.add(id);
  }
  const byId=Object.fromEntries([...ids].map(id=>{
    const name='src/'+plateFile(id);
    return [id,budget(name,readPlateModule(id,files.get(name)).length,1799985)];
  }));
  const limits={files:measure(ids.size,12),totalBytes:measure(sum(Object.values(byId).map(a=>a.used)),12*MiB)};
  const violations=Object.keys(limits).filter(key=>limits[key].remaining<0);
  return {projection:true,fits:!violations.length,violations,...limits,byId};
}

export function bundleCapacity(index,parsed,previous) {
  const limits=bundleLimits;
  const groups=parsed.groups.map(({name,kind,bytes,sha256,files})=>({
    name,kind,sha256,packedBytes:budget(name,bytes,limits.packBytes),
    decodedBytes:budget(name,sum(files.map(file=>file.bytes)),limits.groupBytes),
    files
  }));
  const files=groups.flatMap(group=>group.files);
  const packedBytes=sum(groups.map(group=>group.packedBytes.used));
  const byKind={};
  for(const {kind,files,packedBytes,decodedBytes} of groups) {
    const totals=byKind[kind]??={packs:0,files:0,packedBytes:0,decodedBytes:0};
    totals.packs++;
    totals.files+=files.length;
    totals.packedBytes+=packedBytes.used;
    totals.decodedBytes+=decodedBytes.used;
  }
  const limitsUsed={
    indexBytes:budget('bundle index',index.length,limits.indexBytes),
    expandedIndexBytes:budget('expanded bundle index',Buffer.byteLength(JSON.stringify(parsed)),limits.indexBytes),
    compressedBytes:budget('compressed groups',packedBytes,limits.maxWire),
    packCount:budget('bundle count',groups.length,limits.groups),
    files:budget('version files',files.length,limits.files),
    largestFileBytes:budget('version item',Math.max(...files.map(file=>file.bytes)),limits.fileBytes),
    decodedBytes:budget('version tree',sum(files.map(file=>file.bytes)),limits.totalBytes)
  };
  const warnings=[];
  function warn(key,{remaining,limit}) {
    if (remaining<limit/8) warnings.push(key+' near limit');
  }
  for (const [key,bound] of Object.entries(limitsUsed)) warn(key,bound);
  for (const group of groups) {
    warn(group.name+' compressed',group.packedBytes);
    warn(group.name+' expanded',group.decodedBytes);
  }
  // Model the reader's file-by-file reuse decision even when pack names or
  // grouping change. Actual cache hits still require checking the local disk.
  const priorFiles=new Map(previous?.groups.flatMap(group=>group.files.map(file=>[file.name,file.sha256])));
  const reusable=group=>group.files.every(file=>priorFiles.get(file.name)===file.sha256);
  const changed=groups.filter(group=>!reusable(group));
  const delta=previous?{
    indexBytes:index.length-previous.indexBytes.used,
    packedBytes:packedBytes-previous.packedBytes,
    decodedBytes:limitsUsed.decodedBytes.used-previous.decodedBytes.used,
    files:files.length-previous.files.used,
    unchanged:groups.filter(reusable).map(g=>g.name),
    changed:changed.map(g=>g.name),
    estimatedTransferBytes:index.length+sum(changed.map(g=>g.packedBytes.used))
  }:null;
  return {schema:parsed.schema,tree:parsed.tree,...limitsUsed,packedBytes,transferBytes:packedBytes+index.length,
    groups,byKind,delta,warnings};
}

// Only called after assemble and verifyDelivery have verified the embedded
// ZIP and extracted these exact local records with the production reader.
function bundles(assets) {
  const manifest=assets.get('dexgraft-release.json');
  const {setup,portable,components}=JSON.parse(manifest);
  const zip=assets.get(portable.name);
  let count=0,total=0,largest=0,node=0;
  for(let pos=0;zip.readUInt32LE(pos)===0x04034b50;count++) {
    const size=zip.readUInt32LE(pos+22),length=zip.readUInt16LE(pos+26);
    const name=zip.toString('latin1',pos+30,pos+30+length);
    total+=size;
    if(name==='runtime/node.exe')node=size;
    else largest=Math.max(largest,size);
    pos+=30+length+zip.readUInt16LE(pos+28)+zip.readUInt32LE(pos+18);
  }
  return {
    setupBytes:budget('Setup',setup.bytes,180*MiB),portableBytes:budget('Portable',portable.bytes,180*MiB),
    expandedBytes:budget('full ZIP expanded',total,180*MiB),files:budget('full ZIP entries',count,320),
    largestNonNodeBytes:budget('full ZIP item',largest,8*MiB),
    nativeBytes:components?budget('Native.bin',components.core.bytes,24*MiB):null,
    runtimeBytes:components?budget('Runtime.bin',components.runtime.bytes,180*MiB):null,
    nodeBytes:budget('Node',node,150*MiB),
    imageBytes:components?budget('reconstructed image',components.core.bytes+components.nodeBytes,180*MiB):null,
    productManifestBytes:budget('release manifest',manifest.length,4096),
    checksumBytes:budget('SHA256SUMS.txt',assets.get('SHA256SUMS.txt').length,4096),
    sourceBytes:budget('Source ZIP',assets.get('DexGraft-'+PRODUCT_VERSION+'-Source.zip').length,180*MiB),
    assets:budget('release assets',assets.size,256)
  };
}

export async function packageCapacity(options,previous) {
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  let assets;
  if(options) {
    const {build,sourceZip}=options;
    assets=await assemble({build,sourceZip,privateKey,tag:'v'+PRODUCT_VERSION},publicKey);
    await verifyDelivery(assets);
  } else {
    ({assets}=await buildBundleRelease({root,version:VERSION,privateKey}));
  }
  const manifest=assets.get(manifestName);
  const signed=verifyManifest(manifest,assets.get(signatureName),publicKey,VERSION,NATIVE_BASE);
  const index=assets.get(packageName(VERSION));
  if(signed.format!==2 || signed.bytes!==index.length || signed.sha256!==digest(index))throw Error('ADAPTER_DIGEST');
  const parsed=parseIndex(index,expected);
  const packs=new Map(parsed.groups.map(({name})=>[name,assets.get(name)]));
  const files=unpackAdapter(index,packs,expected);
  const bundle=bundleCapacity(index,parsed,previous?.bundle);
  const plates=legacyArtwork(files),ids=Object.keys(plates.byId);
  const without=items=>legacyProjection(files,new Set(items.map(id=>'src/'+plateFile(id))));
  return {bundle,plates,
    legacy:without(ids.filter(id=>!originalPlates.includes(id))),code:without(ids),
    adapterManifestBytes:budget(manifestName,manifest.length,4096),
    installedFiles:bundle.files,largestInstalledBytes:bundle.largestFileBytes,
    full:options?bundles(assets):null};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url) {
  const args=process.argv.slice(2);
  if(![0,2].includes(args.length))throw Error('Usage: node scripts/package-capacity.mjs [build sourceZip]');
  console.log(JSON.stringify(await packageCapacity(args.length?{build:args[0],sourceZip:args[1]}:undefined),null,2));
}
