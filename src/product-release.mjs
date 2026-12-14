import {verify,randomUUID,createHash as payloadHash} from 'node:crypto';
import {join} from 'node:path';
import {lstat,readFile,open,rename,unlink} from 'node:fs/promises';
import {digest,installable,requireUpdate,publicKeyOf,packageName,maxPackage,compareVersions,plainDir,stagePackage,discardStage,nativeProduct} from './update-package.mjs';
import {downloadBytes} from './update-network.mjs';
import {NATIVE_BASE,VERSION} from './settings.mjs';
import {skipMissing} from './version-store.mjs';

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
function getAsset(release,source,name,limit,onProgress,total=0,destination){
  const matches=release.assets.filter(a=>a?.name===name);
  requireUpdate(matches.length===1&&matches[0].state==='uploaded'&&Number.isSafeInteger(matches[0].size)&&
    matches[0].size>0&&matches[0].size<=limit&&(!total||matches[0].size===total),'ASSET');
  const url='https://github.com/'+source.repo+'/releases/download/v'+release.version+'/'+name;
  return downloadBytes(url,{source,asset:true,limit,total,onProgress,destination});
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
  if(kind==='adapter'){
    const data=await getAsset(release,source,a.name,a.bytes,onProgress,a.bytes);
    requireUpdate(data.length===a.bytes&&digest(data)===a.sha256,'DIGEST');
    const stage=await stagePackage(home,{...a,version:m.adapter,product:nativeProduct},data);
    try{
      requireUpdate(declaredProduct(await readFile(join(stage,'src','settings.mjs'),'utf8'))===m.version,'VERSION');
      return {stage,adapter:m.adapter};
    }catch(e){await discardStage(home,stage).catch(()=>{});throw e}
  }
  await plainDir(join(home,'online'),true);
  const id=randomUUID(),length=Buffer.alloc(4);
  length.writeUInt32LE(raw.length);
  const path=payloadPath(home,id),tmp=path+'.tmp';
  const handle=await open(tmp,'wx',0o600);
  let identity;
  const owned=async()=>{
    const st=await lstat(tmp,{bigint:true});
    return st.isFile()&&!st.isSymbolicLink()&&st.nlink===1n&&identity&&
      ['dev','ino','birthtimeNs'].every(k=>identity[k]===st[k]);
  };
  try{
    try{
      identity=await handle.stat({bigint:true});
      const offset=length.length+raw.length+sig.length;
      for(const part of [length,raw,sig])await handle.writeFile(part);
      await getAsset(release,source,a.name,a.bytes,onProgress,a.bytes,{handle,offset,sha256:a.sha256});
      requireUpdate((await handle.stat()).size===offset+a.bytes,'DIGEST');
      await handle.sync();
    }finally{await handle.close()}
    requireUpdate(await owned(),'CHANGED');
    await rename(tmp,path);
  }catch(e){
    if(await owned().catch(()=>false))await unlink(tmp).catch(()=>{});
    throw e;
  }
  return {bundle:{id,version:m.version,form,queued:false}};
}
const chunkSize=128*1024;
async function readBlock(file,pos,length){
  requireUpdate(Number.isSafeInteger(length)&&length>0&&length<=chunkSize,'FORMAT');
  const data=Buffer.allocUnsafe(length);
  for(let n=0;n<length;){
    const {bytesRead}=await file.read(data,n,length-n,pos+n);
    requireUpdate(bytesRead>0,'FORMAT');
    n+=bytesRead;
  }
  return data;
}
// A setup resource may start across a block boundary. Keep the three
// preceding bytes until locating its ZIP header, never the installer itself.
async function checkAsset(file,start,asset,setup=false){
  const hash=payloadHash('sha256'),magic=Buffer.from([80,75,3,4]);
  let offset=setup?-1:0,tail=Buffer.alloc(0);
  for(let pos=0;pos<asset.bytes;pos+=chunkSize){
    const data=await readBlock(file,start+pos,Math.min(chunkSize,asset.bytes-pos));
    hash.update(data);
    if(offset<0){
      const span=Buffer.concat([tail,data]),index=span.indexOf(magic);
      if(index>=0)offset=pos-tail.length+index;
      tail=span.subarray(-3);
    }
  }
  requireUpdate(offset>=0&&hash.digest('hex')===asset.sha256,'DIGEST');
  return offset;
}
export async function readPayload(home,bundle,key,consume){
  await plainDir(join(home,'online'));
  const path=payloadPath(home,bundle.id),before=await lstat(path,{bigint:true});
  if(!before.isFile()||before.isSymbolicLink()||before.nlink!==1n||before.size>maxFull+8260)throw Error('UNSAFE_FILE');
  const file=await open(path,'r');
  const same=s=>s.isFile()&&s.nlink===1n&&['dev','ino','birthtimeNs','mtimeNs','ctimeNs','size'].every(k=>before[k]===s[k]);
  async function check(){
    requireUpdate(same(await file.stat({bigint:true}))&&same(await lstat(path,{bigint:true})),'CHANGED');
  }
  try{
    await check();
    const len=(await readBlock(file,0,4)).readUInt32LE(0),start=68+len;
    requireUpdate(len>0&&len<=8192&&start<before.size,'FORMAT');
    const header=await readBlock(file,4,len+64);
    const m=signedProduct(header.subarray(0,len),header.subarray(len),key,bundle.version);
    const form=await distribution(home),asset=m[form];
    requireUpdate(form===bundle.form&&Number(before.size)-start===asset.bytes,'DIGEST');
    const offset=await checkAsset(file,start,asset,form==='setup'),length=m.portable.bytes;
    requireUpdate(offset+length<=asset.bytes,'DIGEST');
    if(form==='setup')await checkAsset(file,start+offset,m.portable);
    await check();
    // Verify the exact bytes consumed, including the central directory.
    // A mutable path cannot substitute a second input between verification
    // and extraction. No program tree is published inside this callback.
    const hash=payloadHash('sha256');
    let pos=0;
    const zip={length,async read(n){
      requireUpdate(n<=length-pos,'ARCHIVE');
      const data=await readBlock(file,start+offset+pos,n);
      pos+=n;hash.update(data);
      return data;
    }};
    const result=await consume({m,zip});
    while(pos<length)await zip.read(Math.min(chunkSize,length-pos));
    await check();
    requireUpdate(hash.digest('hex')===m.portable.sha256,'DIGEST');
    return result;
  }catch(error){
    // A concurrent change can look like a short read or invalid deflate.
    // Only classify a stable input as corrupt. Preserve system I/O errors.
    if(!error.code&&error.message!=='UPDATE_CHANGED')await check();
    throw error;
  }finally{await file.close()}
}
export async function discardBundle(home,bundle){
  if(!bundle?.id)return;
  await plainDir(join(home,'online'));
  await unlink(payloadPath(home,bundle.id)).catch(skipMissing);
}
