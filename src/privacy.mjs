// Deliberately separate from the portable preference format and its legacy defaults.
// The adapter, never an imported setting or an overview request, owns these grants.
import {randomUUID} from 'node:crypto';
import {lstat,open,realpath,rename,unlink} from 'node:fs/promises';
import {isAbsolute,join,resolve} from 'node:path';

export const undecided=Object.freeze({
  reviewed:false,language:'zh-CN',history:false,content:false,pricing:false,retention:'memory'
});
const valid=(v,keys)=>v && typeof v==='object' && !Array.isArray(v) &&
  Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
const check=ok=>{if(!ok) throw Error('PRIVACY_INVALID');};
const fields=['language','history','content','pricing','retention'];
function choices(value) {
  check(valid(value,fields));
  const {language,history,content,pricing,retention}=value;
  check(['zh-CN','en'].includes(language) && [history,content,pricing].every(b=>typeof b==='boolean'));
  check(['memory','1','7','30'].includes(retention) && (history || retention==='memory'));
  return {language,history,content,pricing,retention};
}
export function checkedPrivacy(value) {
  if (value?.reviewed!==true) return value?.blocked?{...undecided,blocked:true}:undecided;
  const {reviewed,...policy}=value;
  return Object.freeze({reviewed,...choices(policy)});
}
export function effectiveSettings(settings,policy) {
  return {...settings,enabled:policy.reviewed && settings.enabled,
    includeAgents:policy.history && settings.includeAgents,
    sidebar:policy.history && settings.sidebar,quotaHistory:policy.history && settings.quotaHistory,
    priceUpdates:policy.pricing && settings.priceUpdates};
}
export function privacyRequest(req) {
  const save=req?.action==='save';
  check(valid(req,save?['ticket','action','value']:['ticket','action']) &&
    (save || req.action==='clear') && Number.isSafeInteger(req.ticket) && req.ticket>0);
  return save?{reviewed:true,...choices(req.value)}:null;
}
// Compare full-width device, file and change identifiers. Replacing the path
// while an old handle is open must not keep a revoked choice active.
const identity=s=>[s.dev,s.ino,s.birthtimeNs,s.ctimeNs,s.mtimeNs,s.size,s.nlink].join('/');
async function inspect(dir,pulse) {
  check(isAbsolute(dir) && !/^[\\/]{2}/.test(dir));
  const [folder,canonical]=await Promise.all([lstat(dir),realpath(dir)]);
  check(folder.isDirectory() && !folder.isSymbolicLink() && canonical===resolve(dir));
  const file=join(dir,'privacy.json');
  const st=await lstat(file,{bigint:true}).catch(e=>{if(e.code!=='ENOENT')throw e;});
  if (!st) return null;
  check(st.isFile() && !st.isSymbolicLink() && st.nlink===1n && st.size>0n && st.size<=1024n);
  const h=pulse?.handle??await open(file,'r');
  if(pulse) pulse.handle=h;
  try {
    const id=identity(st);
    check(identity(await h.stat({bigint:true}))===id);
    // Bound this read even if a concurrent writer extends the file after stat.
    const raw=Buffer.alloc(Number(st.size));
    const {bytesRead}=await h.read(raw,0,raw.length,0);
    check(bytesRead===raw.length && identity(await lstat(file,{bigint:true}))===id);
    // Only our canonical encoding is accepted. Duplicate JSON fields, unknown
    // grants and partial files never grant permission, even on a later restart.
    const {version,...input}=JSON.parse(raw.toString('utf8'));
    const v=choices(input);
    check(version===1 && raw.equals(encode(v)));
    return {value:{reviewed:true,...v},raw,id};
  } finally {if(!pulse)await h.close();}
}
const encode=v=>Buffer.from(JSON.stringify({version:1,...v})+'\n');
async function read(dir,pulse) {
  try {return (await inspect(dir,pulse))?.value??undecided;}
  catch {return {...undecided,blocked:true};}
}
export const readPrivacy=dir=>read(dir);

// The foreground loop may look up, read and present a chat within one
// heartbeat. Reuse only its open descriptor, never an earlier permission.
// Every check still validates the directory, current path and handle, reads
// the exact bytes at offset zero, and checks for replacement after the read.
// Background work and saves always open independently.
export function privacyPulse(dir) {
  const pulse={};
  return {
    read:()=>read(dir,pulse),
    async close() {
      const h=pulse.handle;
      pulse.handle=null;
      if(h) await h.close();
    }
  };
}
export const samePrivacy=(a,b)=>a.reviewed===true && b.reviewed===true && fields.every(k=>a[k]===b[k]);
export async function savePrivacy(dir,policy,prior) {
  const {reviewed,...v}=checkedPrivacy(policy);
  check(reviewed && !prior?.blocked);
  const old=await inspect(dir);
  check(JSON.stringify(old?.value??undecided)===JSON.stringify(checkedPrivacy(prior)));
  const name=join(dir,'privacy.json'), temp=name+'.'+randomUUID()+'.tmp';
  const h=await open(temp,'wx',0o600);
  let done=false;
  try {
    try {await h.writeFile(encode(v));await h.sync();} finally {await h.close();}
    const curr=await inspect(dir);
    check(!old?!curr:curr?.id===old.id && curr.raw.equals(old.raw));
    await rename(temp,name);
    done=true;
    return {reviewed,...v};
  } finally {
    if(!done)await unlink(temp).catch(()=>{});
  }
}
