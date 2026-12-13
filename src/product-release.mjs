import {verify,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {lstat,readFile,open,unlink} from 'node:fs/promises';
import {digest,installable,requireUpdate,publicKeyOf,packageName,maxPackage,compareVersions,plainDir,stagePackage,nativeProduct} from './update-package.mjs';
import {downloadBytes} from './update-network.mjs';
import {NATIVE_BASE,VERSION} from './settings.mjs';
import {bytes,skipMissing} from './version-store.mjs';

export const maxFull=180*1024*1024;
const manifest='dexgraft-release.json',signature='dexgraft-release.sig';
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const fileOK=(a,name,max)=>a?.name===name&&Number.isSafeInteger(a.bytes)&&a.bytes>0&&a.bytes<=max&&hash(a.sha256);
export function signedProduct(raw,sig,key,version){
  requireUpdate(raw.length<=8192&&sig.length===64&&verify(null,raw,publicKeyOf(key),sig),'SIGNATURE');
  let m;
  try{m=JSON.parse(raw)}catch{}
  const prefix='DexGraft-'+version;
  requireUpdate(m?.schema===1&&m.product==='DexGraft/windows-x64'&&installable(version)&&m.version===version&&
    installable(m.adapter)&&typeof m.native==='string'&&/^\d{1,8}(?:\.\d{1,8}){3}$/.test(m.native)&&hash(m.baseHash)&&
    fileOK(m.setup,prefix+'-Setup-x64.exe',maxFull)&&fileOK(m.portable,prefix+'-Portable-x64.zip',maxFull)&&
    fileOK(m.incremental,packageName(m.adapter),maxPackage),'MANIFEST');
  return m;
}
export async function distribution(home){
  const flag=await lstat(join(home,'installed.flag')).catch(skipMissing);
  if(!flag)return 'portable';
  requireUpdate(flag.isFile()&&!flag.isSymbolicLink()&&flag.nlink===1&&flag.size<=128,'STATE');
  return 'setup';
}
function getAsset(release,source,name,limit,onProgress,total=0){
  const matches=release.assets.filter(a=>a?.name===name);
  requireUpdate(matches.length===1&&matches[0].state==='uploaded'&&Number.isSafeInteger(matches[0].size)&&
    matches[0].size>0&&matches[0].size<=limit&&(!total||matches[0].size===total),'ASSET');
  const url='https://github.com/'+source.repo+'/releases/download/v'+release.version+'/'+name;
  return downloadBytes(url,{source,asset:true,limit,total,onProgress});
}
export async function describeProduct(release,source){
  const {assets,version}=release;
  requireUpdate(Array.isArray(assets)&&assets.length<=256,'ASSET');
  if(!assets.some(a=>a?.name===manifest||a?.name===signature))return {manualOnly:true};
  const raw=await getAsset(release,source,manifest,8192);
  const sig=await getAsset(release,source,signature,64);
  const m=signedProduct(raw,sig,source.publicKey,version);
  // The native ABI must change whenever a boot, host, runtime or installer change is required.
  const kind=m.native===NATIVE_BASE&&compareVersions(m.adapter,VERSION)>0?'adapter':'full';
  return {raw,sig,m,kind,adapterLatest:m.adapter};
}
export function declaredProduct(text){
  const version=/^export const PRODUCT_VERSION = '([^']+)';\r?$/m.exec(text)?.[1];
  requireUpdate(installable(version),'VERSION');
  return version;
}
export function payloadPath(home,id){
  requireUpdate(typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id),'PATH');
  return join(home,'online',id+'.pkg');
}
export async function downloadProduct(home,release,source,desc,onProgress){
  const {m,kind,raw,sig}=desc;
  requireUpdate(!desc.manualOnly&&m,'SIGNATURE');
  const form=await distribution(home);
  const a=kind==='adapter'?m.incremental:m[form];
  const data=await getAsset(release,source,a.name,a.bytes,onProgress,a.bytes);
  requireUpdate(data.length===a.bytes&&digest(data)===a.sha256,'DIGEST');
  if(kind==='adapter'){
    const stage=await stagePackage(home,{...a,version:m.adapter,product:nativeProduct},data);
    requireUpdate(declaredProduct(await readFile(join(stage,'src','settings.mjs'),'utf8'))===m.version,'VERSION');
    return {stage,adapter:m.adapter};
  }
  await plainDir(join(home,'online'),true);
  const id=randomUUID(),length=Buffer.alloc(4);
  length.writeUInt32LE(raw.length);
  const path=payloadPath(home,id);
  const handle=await open(path,'wx',0o600);
  try{
    for(const part of [length,raw,sig,data])await handle.writeFile(part);
    await handle.sync();
  }finally{await handle.close()}
  return {bundle:{id,version:m.version,form,queued:false}};
}
export async function readPayload(home,bundle,key){
  await plainDir(join(home,'online'));
  const data=await bytes(payloadPath(home,bundle.id),maxFull+8260);
  const len=data.readUInt32LE(0);
  const m=signedProduct(data.subarray(4,4+len),data.subarray(4+len,68+len),key,bundle.version);
  const payload=data.subarray(68+len),form=await distribution(home),asset=m[form];
  requireUpdate(form===bundle.form&&payload.length===asset.bytes&&digest(payload)===asset.sha256,'DIGEST');
  // The .NET setup embeds the exact, separately signed portable ZIP as its bundle resource.
  // Never execute an installer with command-line paths selected by the network.
  const offset=form==='setup'?payload.indexOf(Buffer.from([80,75,3,4])):0;
  const zip=payload.subarray(offset,offset+m.portable.bytes);
  requireUpdate(offset>=0&&zip.length===m.portable.bytes&&digest(zip)===m.portable.sha256,'DIGEST');
  return {m,zip};
}
export async function discardBundle(home,bundle){
  if(!bundle?.id)return;
  await plainDir(join(home,'online'));
  await unlink(payloadPath(home,bundle.id)).catch(skipMissing);
}
