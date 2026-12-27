// The adapter's resource index and each WebP digest travel inside the signed
// product manifest. The renderer never goes online. Both distribution forms
// keep a self-contained version tree so rollback cannot lose an old plate.
import {join} from 'node:path';
import {writeFile} from 'node:fs/promises';
import {bytes,readState} from './version-store.mjs';
import {digest,maxPackage,plainDir,requireUpdate} from './update-package.mjs';

export const originalPlates=Object.freeze(['success','failure','ext']);
// Register additional independent images as extra-<id>. Old clients can
// still stage any safe extra id without knowing its rendering semantics.
// Baked 627px layers, blink strips and (reading only) hand poses.
export const studyHeights=Object.freeze({'extra-read':1190,'extra-notes':980,'extra-sip':640,'extra-list':980});
export const dailyHeights=Object.freeze({'extra-yawn':1536,'extra-sleep':1536,'extra-peek':1536});
export const deliveryPlates=Object.freeze([...originalPlates,...Object.keys(studyHeights),...Object.keys(dailyHeights)]);
export const artLimit=1799985; // 2,400,000 ASCII characters including the data module wrapper
export const coreName=version=>'DexGraft-'+version+'-Code.ptgz';
export const plateName=(version,id)=>'DexGraft-'+version+'-Keke-'+id+'.webp';
export const plateFile=id=>'keke-'+id+'.mjs';
export const extraPlate=id=>typeof id==='string'&&/^extra-[a-z0-9]{1,24}$/.test(id);
const validId=id=>originalPlates.includes(id)||extraPlate(id);
const moduleBytes=image=>Buffer.from('export default "'+image.toString('base64')+'";\n');

// Admit only a bounded, single lossless VP8L frame. No animation, metadata,
// executable content or path supplied by a release is interpreted.
export function checkPlate(id,image){
  requireUpdate(validId(id),'ARCHIVE');
  return checkImage(id,image);
}
function checkImage(id,image){
  requireUpdate(Buffer.isBuffer(image)&&image.length>=26&&image.length<=artLimit&&
    image.toString('hex',0,4)==='52494646'&&image.readUInt32LE(4)===image.length-8&&
    image.toString('hex',8,16)==='574542505650384c'&&image[20]===47,'ARCHIVE');
  const size=image.readUInt32LE(16),header=image.readUInt32LE(21);
  const width=(header&16383)+1,height=((header>>>14)&16383)+1;
  requireUpdate(size>=6&&20+size+(size%2)===image.length&&header>>>29===0&&
    width<=2048&&height<=2048&&width*height<=2097152,'LIMIT');
  if(originalPlates.includes(id)||id==='art'||id==='skin')requireUpdate(width===1254&&height===(id==='ext'?620:1254),'ARCHIVE');
  if(Object.hasOwn(studyHeights,id))requireUpdate(width===1280&&height===studyHeights[id],'ARCHIVE');
  if(Object.hasOwn(dailyHeights,id))requireUpdate(width===1280&&height===dailyHeights[id],'ARCHIVE');
  return image;
}

export function readPlateModule(id,data){
  requireUpdate(validId(id),'ARCHIVE');
  return readImageModule(id,data);
}
// The base layers also travel in V2. Keep the V1 plate grammar closed.
export function readImageModule(id,data){
  requireUpdate(validId(id)||id==='art'||id==='skin','ARCHIVE');
  requireUpdate(Buffer.isBuffer(data)&&data.length<=2400000,'LIMIT');
  const image=Buffer.from(data.toString('latin1',16,data.length-3),'base64');
  requireUpdate(moduleBytes(image).equals(data),'ARCHIVE');
  return checkImage(id,image);
}

export function checkArtIndex(index,version){
  const asset=(a,name,max)=>a?.name===name&&Number.isSafeInteger(a.bytes)&&a.bytes>0&&
    a.bytes<=max&&typeof a.sha256==='string'&&/^[a-f0-9]{64}$/.test(a.sha256);
  requireUpdate(index?.schema===1&&asset(index.core,coreName(version),maxPackage)&&
    Array.isArray(index.plates)&&index.plates.length<=12,'MANIFEST');
  let total=0;
  const seen=new Set();
  for(const a of index.plates){
    requireUpdate(validId(a?.id)&&!seen.has(a.id)&&asset(a,plateName(version,a.id),artLimit),'MANIFEST');
    total+=a.bytes;seen.add(a.id);
  }
  requireUpdate(total<=12*1024*1024&&originalPlates.every(id=>seen.has(id)),'MANIFEST');
}

// Untrusted or missing local data is a cache miss. Never copy a module as
// code: reconstruct a canonical data literal from the exact verified bytes.
async function reusable(home,plates){
  const found=new Map();
  let dir;
  try{
    const {active}=await readState(home);
    const root=join(home,'versions',active);
    await plainDir(root);
    dir=join(root,'src');await plainDir(dir);
  }catch{return found}
  for(const plate of plates){
    try{
      const image=readPlateModule(plate.id,await bytes(join(dir,plateFile(plate.id)),2400000));
      if(image.length===plate.bytes&&digest(image)===plate.sha256)found.set(plate.id,image);
    }catch{ /* try the signed asset instead */ }
  }
  return found;
}

export async function collectArt(home,index,get,onProgress){
  const images=await reusable(home,index.plates);
  const missing=index.plates.filter(p=>!images.has(p.id));
  const total=index.core.bytes+missing.reduce((n,p)=>n+p.bytes,0);
  let offset=0;
  async function fetchOne(a){
    const body=await get(a,p=>onProgress?.({received:offset+p.received,total}));
    requireUpdate(body.length===a.bytes&&digest(body)===a.sha256,'DIGEST');
    offset+=a.bytes;
    return body;
  }
  const core=await fetchOne(index.core);
  for(const a of missing)images.set(a.id,checkPlate(a.id,await fetchOne(a)));
  return {core,images};
}

export async function attachArt(stage,images){
  const src=join(stage,'src');
  await plainDir(stage);await plainDir(src);
  for(const [id,image] of images){
    checkPlate(id,image);
    await writeFile(join(src,plateFile(id)),moduleBytes(image),{flag:'wx',mode:0o600});
  }
}
