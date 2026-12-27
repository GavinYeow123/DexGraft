import {verify,randomUUID,createHash as payloadHash} from 'node:crypto';
import {join} from 'node:path';
import {lstat,readFile,open,rename,unlink} from 'node:fs/promises';
import {digest,installable,requireUpdate,publicKeyOf,packageName,maxPackage,compareVersions,plainDir,stagePackage,discardStage,nativeProduct} from './update-package.mjs';
import {downloadBytes} from './update-network.mjs';
import {NATIVE_BASE,VERSION} from './settings.mjs';
import {createInflateRaw} from 'node:zlib';
import {Readable} from 'node:stream';
import {fileDigest,skipMissing} from './version-store.mjs';

export const componentProtocol=1;
export const kekeProtocol=1;
export const bundleProtocol=2;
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
  // The outer schema and incremental descriptor remain readable by every
  // historical full updater. Never guess a protocol from failed validation.
  if(m.incremental.format!==undefined){
    requireUpdate(m.incremental.format===bundleProtocol&&m.keke===undefined&&
      m.incremental.bytes<=256*1024,'MANIFEST');
  }
  if(m.components!==undefined){
    const c=m.components;
    requireUpdate(fileOK(c?.core,prefix+'-Native.bin',24*1024*1024)&&
      fileOK(c.runtime,prefix+'-Runtime.bin',maxFull)&&[0,8].includes(c.method)&&
      Number.isSafeInteger(c.offset)&&c.offset>0&&c.offset<c.core.bytes&&
      Number.isSafeInteger(c.nodeBytes)&&c.nodeBytes>0&&c.nodeBytes<=150*1024*1024&&
      c.nodeBytes+c.core.bytes<=maxFull&&hash(c.nodeHash)&&hash(c.imageHash),'MANIFEST');
  }
  return m;
}
export async function distribution(home){
  const flag=await lstat(join(home,'installed.flag')).catch(skipMissing);
  if(!flag)return 'portable';
  requireUpdate(flag.isFile()&&!flag.isSymbolicLink()&&flag.nlink===1&&flag.size<=128,'STATE');
  return 'setup';
}
function checkAssetRow(release,name,limit,total){
  const matches=release.assets.filter(a=>a?.name===name);
  requireUpdate(matches.length===1&&matches[0].state==='uploaded'&&Number.isSafeInteger(matches[0].size)&&
    matches[0].size>0&&matches[0].size<=limit&&(!total||matches[0].size===total),'ASSET');
}
function getAsset(release,source,name,limit,onProgress,total=0,destination){
  checkAssetRow(release,name,limit,total);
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
  // Recovery workers use only the full-image path and keep their existing
  // embedded module set. Resolve the optional resource reader on adapters only.
  if(kind==='adapter'&&m.keke!==undefined)
    (await import('./keke-assets.mjs')).checkArtIndex(m.keke,version);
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
// The stored image is independently signed. Reuse only a plain local
// runtime with the exact expected hash, and hash again while copying it.
async function writeComponents(handle,home,c,release,source,onProgress){
  const local=join(home,'runtime','node.exe');
  await plainDir(join(home,'runtime'));
  const reuse=await fileDigest(local)===c.nodeHash;
  const total=c.core.bytes+(reuse?0:c.runtime.bytes);
  const get=async(a,prior)=>{
    const data=await getAsset(release,source,a.name,a.bytes,
      p=>onProgress?.({received:p.received+prior,total}),a.bytes);
    requireUpdate(data.length===a.bytes&&digest(data)===a.sha256,'DIGEST');
    return data;
  };
  const core=await get(c.core,0),head=core.subarray(0,c.offset),tail=core.subarray(c.offset);
  const image=payloadHash('sha256').update(head),node=payloadHash('sha256');
  await handle.writeFile(head);
  let size=0,fd;
  try{
    let stream;
    if(reuse){
      fd=await open(local,'r');
      const st=await fd.stat();
      requireUpdate(st.isFile()&&st.nlink===1&&st.size===c.nodeBytes,'CHANGED');
      stream=fd.createReadStream({autoClose:false});
    }else{
      const runtime=await get(c.runtime,c.core.bytes);
      stream=c.method?Readable.from([runtime]).pipe(createInflateRaw()):[runtime];
    }
    for await(const data of stream){
      size+=data.length;
      requireUpdate(size<=c.nodeBytes,'LIMIT');
      node.update(data);image.update(data);
      await handle.writeFile(data);
    }
  }finally{await fd?.close();}
  requireUpdate(size===c.nodeBytes&&node.digest('hex')===c.nodeHash&&
    image.update(tail).digest('hex')===c.imageHash,'DIGEST');
  await handle.writeFile(tail);
}
export async function downloadProduct(home,release,source,desc,onProgress){
  const {m,kind,raw,sig}=desc;
  requireUpdate(!desc.manualOnly&&m,'SIGNATURE');
  const form=await distribution(home);
  const a=kind==='adapter'?m.incremental:m[form];
  if(kind==='adapter'){
    if(a.format===bundleProtocol){
      // Recovery workers never load adapter code. Keep this import exclusive
      // to the existing download action, after authenticating the outer record.
      const signed=signedProduct(raw,sig,source.publicKey,release.version);
      requireUpdate(JSON.stringify(signed)===JSON.stringify(m)&&m.native===NATIVE_BASE&&
        compareVersions(m.adapter,VERSION)>0,'MANIFEST');
      const {stageAdapter,parseIndex}=await import('./adapter-bundles.mjs');
      const index=await getAsset(release,source,a.name,a.bytes,undefined,a.bytes);
      requireUpdate(index.length===a.bytes&&digest(index)===a.sha256,'DIGEST');
      const meta=parseIndex(index,m);
      // A usable cache cannot excuse an incomplete or ambiguous release.
      for(const group of meta.groups)checkAssetRow(release,group.name,group.bytes,group.bytes);
      const get=(group,progress)=>getAsset(release,source,group.name,group.bytes,progress,group.bytes);
      const stage=await stageAdapter(home,index,m,get,onProgress,source.signal);
      return {stage,adapter:m.adapter,expectedTree:meta.tree};
    }
    let art,images,data,code=a;
    if(m.keke!==undefined){
      art=await import('./keke-assets.mjs');
      art.checkArtIndex(m.keke,m.version);
      code=m.keke.core;
      const get=(item,progress)=>getAsset(release,source,item.name,item.bytes,progress,item.bytes);
      ({core:data,images}=await art.collectArt(home,m.keke,get,onProgress));
    }else{
      data=await getAsset(release,source,a.name,a.bytes,onProgress,a.bytes);
    }
    requireUpdate(data.length===code.bytes&&digest(data)===code.sha256,'DIGEST');
    const stage=await stagePackage(home,{...code,version:m.adapter,product:nativeProduct},data);
    try{
      if(art)await art.attachArt(stage,images);
      requireUpdate(declaredProduct(await readFile(join(stage,'src','settings.mjs'),'utf8'))===m.version,'VERSION');
      return {stage,adapter:m.adapter};
    }catch(e){await discardStage(home,stage).catch(()=>{});throw e}
  }
  await plainDir(join(home,'online'),true);
  const id=randomUUID(),length=Buffer.alloc(4);
  const parts=m.native!==NATIVE_BASE&&m.components&&
    [m.components.core,m.components.runtime].every(a=>release.assets.some(r=>r.name===a.name))?m.components:null;
  // Bit 16 identifies the internal record stream, never an ordinary ZIP.
  length.writeUInt32LE(raw.length+(parts?65536:0));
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
      if(parts)await writeComponents(handle,home,parts,release,source,onProgress);
      else await getAsset(release,source,a.name,a.bytes,onProgress,a.bytes,{handle,offset,sha256:a.sha256});
      requireUpdate((await handle.stat()).size===offset+(parts?parts.core.bytes+parts.nodeBytes:a.bytes),'DIGEST');
      await handle.sync();
    }finally{await handle.close()}
    requireUpdate(await owned(),'CHANGED');
    await rename(tmp,path);
  }catch(e){
    if(await owned().catch(()=>false))await unlink(tmp).catch(()=>{});
    throw e;
  }
  return {bundle:{id,version:m.version,form,queued:false,
    ...(m.handoff===1&&m.native!==NATIVE_BASE?{live:true}:{})}};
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
    const field=(await readBlock(file,0,4)).readUInt32LE(0),parts=field>=65536;
    const len=field-(parts?65536:0),start=68+len;
    requireUpdate(len>0&&len<=8192&&start<before.size,'FORMAT');
    const header=await readBlock(file,4,len+64);
    const m=signedProduct(header.subarray(0,len),header.subarray(len),key,bundle.version);
    requireUpdate(!parts||m.components,'MANIFEST');
    const form=await distribution(home),asset=parts?
      {bytes:m.components.nodeBytes+m.components.core.bytes,sha256:m.components.imageHash}:m[form];
    requireUpdate(form===bundle.form&&Number(before.size)-start===asset.bytes,'DIGEST');
    const offset=await checkAsset(file,start,asset,!parts&&form==='setup'),image=parts?asset:m.portable,length=image.bytes;
    requireUpdate(offset+length<=asset.bytes,'DIGEST');
    if(!parts&&form==='setup')await checkAsset(file,start+offset,m.portable);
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
    requireUpdate(hash.digest('hex')===image.sha256,'DIGEST');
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
