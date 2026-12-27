// Offline only. Use the real release writer, generated notices and projection.
// These limits are pinned to installed readers. A future writer accepting a
// larger body is not evidence that already deployed adapters can unpack it.
import {generateKeyPairSync} from 'node:crypto';
import {lstat} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {VERSION,PRODUCT_VERSION,NATIVE_BASE} from '../src/settings.mjs';
import {plateFile} from '../src/keke-assets.mjs';
import {packageName,manifestName,signatureName,unpackEntries,verifyManifest,digest} from '../src/update-package.mjs';
import {buildRelease} from './sign-release.mjs';
import {assemble,verifyDelivery,splitKeke,artDescriptor} from './publish.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)), MiB=1024*1024;
function budget(name,used,limit) {
  if (!Number.isSafeInteger(used)||used<=0||used>limit) throw Error(name+' used '+used+' / '+limit);
  return {used,limit,remaining:limit-used};
}
function archive(body) {
  const gzipBytes=budget('ptgz',body.length,8*MiB);
  const json=gunzipSync(body,{maxOutputLength:16*MiB});
  const rows=JSON.parse(json);
  const files=unpackEntries(rows,VERSION);
  const [name,largest]=[...files].reduce((a,b)=>a[1].length>b[1].length?a:b);
  return {gzipBytes,jsonBytes:budget('ptgz JSON',json.length,16*MiB),
    decodedBytes:budget('ptgz files',[...files.values()].reduce((n,b)=>n+b.length,0),10*MiB),
    files:budget('ptgz entries',files.size,256),
    largestBase64:{name,...budget(name,4*Math.ceil(largest.length/3),3*MiB)},
    largestFileBytes:budget(name,largest.length,3*MiB/4*3),
    noticeBytes:files.get('src/distribution-notices.mjs').length};
}

// Only called after assemble and verifyDelivery have verified the embedded
// ZIP and extracted these exact local records with the production reader.
function bundles(assets) {
  const manifest=assets.get('dexgraft-release.json');
  const {setup,portable,components}=JSON.parse(manifest);
  const zip=assets.get(portable.name);
  let count=0,total=0,largest=0;
  for(let pos=0;zip.readUInt32LE(pos)===0x04034b50;count++) {
    const size=zip.readUInt32LE(pos+22),length=zip.readUInt16LE(pos+26);
    const name=zip.toString('latin1',pos+30,pos+30+length);
    total+=size;
    if(name!=='runtime/node.exe')largest=Math.max(largest,size);
    pos+=30+length+zip.readUInt16LE(pos+28)+zip.readUInt32LE(pos+18);
  }
  return {
    setupBytes:budget('Setup',setup.bytes,180*MiB),portableBytes:budget('Portable',portable.bytes,180*MiB),
    expandedBytes:budget('full ZIP expanded',total,180*MiB),files:budget('full ZIP entries',count,320),
    largestNonNodeBytes:budget('full ZIP item',largest,8*MiB),
    nativeBytes:budget('Native.bin',components.core.bytes,24*MiB),
    runtimeBytes:budget('Runtime.bin',components.runtime.bytes,180*MiB),
    nodeBytes:budget('Node',components.nodeBytes,150*MiB),
    imageBytes:budget('reconstructed image',components.core.bytes+components.nodeBytes,180*MiB),
    productManifestBytes:budget('release manifest',manifest.length,4096),
    assets:budget('release assets',assets.size,256)
  };
}

export async function packageCapacity(options) {
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const name=packageName(VERSION);
  let assets;
  if(options) {
    const {build,sourceZip}=options;
    assets=await assemble({build,sourceZip,privateKey,tag:'v'+PRODUCT_VERSION},publicKey);
    await verifyDelivery(assets);
  } else {
    ({assets}=await buildRelease({root,version:VERSION,privateKey}));
    for(const [key,bytes] of await splitKeke(assets.get(name))) assets.set(key,bytes);
  }
  const manifest=assets.get(manifestName);
  const signed=verifyManifest(manifest,assets.get(signatureName),publicKey,VERSION,NATIVE_BASE);
  const delta=assets.get(name);
  if(signed.bytes!==delta.length||signed.sha256!==digest(delta))throw Error('ADAPTER_DIGEST');
  const {core,plates}=artDescriptor(assets);
  const legacy=archive(delta),code=archive(assets.get(core.name));
  const modules=await Promise.all(plates.map(async a=>
    (await lstat(new URL('../src/'+plateFile(a.id),import.meta.url))).size));
  return {legacy,code,adapterManifestBytes:budget(manifestName,manifest.length,4096),
    plates:{files:budget('plate count',plates.length,12),
      totalBytes:budget('plates',plates.reduce((n,a)=>n+a.bytes,0),12*MiB),
      byId:Object.fromEntries(plates.map(a=>[a.id,budget(a.name,a.bytes,1799985)]))},
    // The split update adds back each canonical data module before treeHash,
    // including the extra plates intentionally absent from the legacy archive.
    installedFiles:budget('version tree',code.files.used+plates.length,300),
    largestInstalledBytes:budget('version file',Math.max(code.largestFileBytes.used,...modules),4*MiB),
    full:options?bundles(assets):null};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url) {
  const args=process.argv.slice(2);
  if(![0,2].includes(args.length))throw Error('Usage: node scripts/package-capacity.mjs [build sourceZip]');
  console.log(JSON.stringify(await packageCapacity(args.length?{build:args[0],sourceZip:args[1]}:undefined),null,2));
}
