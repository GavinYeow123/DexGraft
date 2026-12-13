// Shared between the immutable bootstrap and each independently updatable adapter.
// The only executable paths are versions/<validated tag>/src/<known filename>.
import {join,dirname,resolve,basename} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile,rename,readdir,lstat,unlink,open,rmdir} from 'node:fs/promises';
import {lstatSync,openSync,fstatSync,readSync,closeSync,writeFileSync,unlinkSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';

export const validVersion=v=>typeof v==='string' && v.length<=64 &&
 /^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})(?:-(?:alpha|beta|rc)(?:\.(?:0|[1-9]\d{0,8}))?)?$/.test(v);
export const fail=code=>{throw Error(code)};
export const reason=e=>/^[A-Z][A-Z_0-9]{1,63}$/.test(e?.message)?e.message:'LOCAL_ERROR';
export const skipMissing=e=>{if(e.code!=='ENOENT')throw e;return null};
export async function folder(p,make=false){
 if(make) await mkdir(p).catch(e=>{if(e.code!=='EEXIST')throw e});
 const st=await lstat(p);
 if(!st.isDirectory()||st.isSymbolicLink()) fail('UNSAFE_DIRECTORY');
 return p;
}
export async function bytes(p,max=1024*1024){
 const st=await lstat(p);
 if(!st.isFile()||st.isSymbolicLink()||st.size>max||st.nlink!==1)fail('UNSAFE_FILE');
 return readFile(p);
}
export async function json(p,def){
 const body=await bytes(p).catch(skipMissing);
 if(!body){if(def!==undefined)return def;fail('MISSING_STATE')}
 try{return JSON.parse(body.toString('utf8').replace(/^\uFEFF/,''))}catch{fail('INVALID_STATE')}
}
export async function atomic(p,obj){
 const tmp=p+'.'+randomUUID()+'.tmp';
 const fd=await open(tmp,'wx');
 try{await fd.writeFile(JSON.stringify(obj,null,2)+'\n');await fd.sync()} finally {await fd.close()}
 try{await rename(tmp,p)}catch(e){await unlink(tmp).catch(()=>{});throw e}
}
export function alive(pid){
 if(!Number.isSafeInteger(pid)||pid<=0||pid>2147483647)fail('INVALID_PID');
 try{process.kill(pid,0);return true}catch(e){return e.code!=='ESRCH'}
}
export async function owner(file){
 const lease=await inspectLease(file);
 return !lease?0:alive(lease.pid)?lease.pid:-1;
}
// PID files have no per-acquisition secret. Remember the file and parent
// identities as well as the exact bytes. Read at most 65 bytes through one
// handle and recheck the path before a release (including our own ticket).
const guid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const identity=s=>[s.dev,s.ino,s.birthtimeNs].join('/');
const stamp=s=>[identity(s),s.size,s.nlink,s.ctimeNs,s.mtimeNs].join('/');
const stat=p=>lstatSync(p,{bigint:true,throwIfNoEntry:false});
function parentId(file){
 const dir=stat(dirname(file));
 if(!dir)return '';
 if(!dir.isDirectory()||dir.isSymbolicLink())fail('INVALID_LOCK');
 return identity(dir);
}
function snapshot(file,type){
 const parent=parentId(file);
 if(!parent)return null;
 const before=stat(file);
 if(!before)return null;
 if(!before.isFile()||before.isSymbolicLink()||before.nlink!==1n||before.size<1n||before.size>64n)fail('INVALID_LOCK');
 const fd=openSync(file,'r'),buf=Buffer.alloc(65);
 try{
   const key=stamp(before);
   if(stamp(fstatSync(fd,{bigint:true}))!==key)fail('LOCK_CHANGED');
   const n=readSync(fd,buf,0,buf.length,0),now=stat(file);
   if(n!==Number(before.size)||!now||stamp(now)!==key||parentId(file)!==parent)fail('LOCK_CHANGED');
   const token=buf.toString('latin1',0,n),parts=token.split(' ');
   if(!/^[1-9]\d{0,9}$/.test(parts[0])||Number(parts[0])>2147483647||
     (type==='update'?parts.length!==2||!guid.test(parts[1]):parts.length!==1))fail('INVALID_LOCK');
   return {file,parent,type,id:identity(before),stamp:key,token,pid:Number(parts[0])};
 }finally{closeSync(fd)}
}
export async function inspectLease(file,type='pid'){
 return snapshot(file,type);
}
export async function createLease(file,type='pid'){
 const parent=parentId(file);
 if(!parent)fail('INVALID_LOCK');
 const token=String(process.pid)+(type==='update'?' '+randomUUID():'');
 const fd=openSync(file,'wx',0o600);
 let key;
 try{writeFileSync(fd,token);key=identity(fstatSync(fd,{bigint:true}));}
 finally{closeSync(fd)}
 const own=snapshot(file,type);
 if(!own||own.parent!==parent||own.token!==token||own.id!==key)fail('LOCK_CHANGED');
 return own;
}
export function checkLease(file,expected,type='pid'){
 let now;
 try{now=snapshot(file,type);}catch{fail('LOCK_CHANGED')}
 if(!expected&&!now)return;
 if(!expected||!now||expected.file!==file||expected.parent!==now.parent||
    expected.stamp!==now.stamp||expected.token!==now.token||expected.pid!==now.pid)fail('LOCK_CHANGED');
}
export async function releaseLease(lease,stale=false){
 // No event-loop gap between the final recheck and unlink. OS-level path
 // operations still aren't a compare-and-delete against hostile writers.
 checkLease(lease.file,lease,lease.type);
 if(stale?alive(lease.pid):lease.pid!==process.pid)fail('LOCK_CHANGED');
 unlinkSync(lease.file);
}
// Update actions can run without taking the lifecycle lease. Preserve the
// installer's reservation even for those entry points. Read-only status
// and probes need no mutation privileges.
export async function switchReserved(home){
 const dir=join(home,'lifecycle.lock');
 if(!await folder(dir).catch(skipMissing))return false;
 const entries=await readdir(dir).catch(skipMissing);
 return !!entries?.some(name=>name.startsWith('switch-'));
}
// Remove only the observed child. Non-recursive rmdir can never remove a
// different published lease, even if several stale cleaners race.
async function removeEmpty(dir){
 await rmdir(dir).catch(e=>{
   if(!['ENOENT','ENOTEMPTY','EEXIST','EBUSY','EPERM'].includes(e.code))throw e;
 });
}
async function reclaimLease(dir){
 let entries;
 try{
   if(!await folder(dir).catch(skipMissing))return;
   entries=await readdir(dir).catch(skipMissing);
 }catch(e){
   // Windows can briefly mark a disappearing directory as delete-pending.
   if(e.code==='EPERM'||e.code==='EACCES')return delay(60);
   throw e;
 }
 if(!entries)return;
 if(!entries.length)return removeEmpty(dir);
 const [name]=entries;
 // Support the old development pid entry. An interrupted installer owns
 // its switch-* lease exclusively, even when its PID no longer exists.
 if(entries.length!==1||!(name==='pid'||name.startsWith('holder-')&&guid.test(name.slice(7))))fail('INVALID_LOCK');
 const file=join(dir,name);
 try{
   const prior=await inspectLease(file);
   if(!prior)return;
   if(alive(prior.pid))return delay(60);
   await releaseLease(prior,true);
   await removeEmpty(dir);
 }catch(e){
   // A competing cleaner may already have removed this unique child.
   if(!['ENOENT','LOCK_CHANGED','EPERM','EACCES','INVALID_LOCK'].includes(e.code||e.message))throw e;
   await delay(30);
   if(stat(file))throw e;
 }
}
export async function locked(home,fn){
 await folder(home);
 const p=join(home,'lifecycle.lock');
 const token=randomUUID(), temp=p+'.'+token, name='holder-'+token;
 await mkdir(temp);
 let mine,got=false;
 try {
   // Atomic directory rename publishes a populated lease in one operation.
   mine=await createLease(join(temp,name));
   for(let i=0;i<75;i++){
     try{await rename(temp,p);got=true;break}
     catch(e){if(!['EEXIST','ENOTEMPTY','EPERM','EACCES'].includes(e.code))throw e}
     await reclaimLease(p);
   }
   if(!got)fail('MANAGER_BUSY');
   mine.file=join(p,name);
   checkLease(mine.file,mine);
   return await fn();
 }finally{
   if(mine)await releaseLease(mine);
   await removeEmpty(got?p:temp);
 }
}
export async function readState(home){
 await folder(home);
 const mark=await json(join(home,'powertools.json'));
 if(mark.product!=='CodexPowertools'||mark.format!==1||!validVersion(mark.base))fail('UNKNOWN_INSTALL');
 await folder(join(home,'versions'));
 const s=await json(join(home,'current.json'));
 const {bundle,restore,testing,revert}=s;
 if(bundle!==undefined&&(!guid.test(bundle?.id)||!validVersion(bundle.version)||!['setup','portable'].includes(bundle.form)||
     typeof bundle.queued!=='boolean'||s.pending||s.trial||s.downloaded||testing||revert)||
   restore!==undefined&&(!guid.test(restore?.id)||!validVersion(restore.version)||!/^[0-9a-f]{64}$/.test(restore.hash))||
   testing!==undefined&&(!restore||!['ready','started'].includes(testing)||s.pending||s.trial||revert)||
   revert!==undefined&&(revert!==true||!restore||s.pending||s.trial))fail('INVALID_STATE');
 if(s.format!==1||!validVersion(s.active)||!s.hashes||typeof s.hashes!=='object'||
   ['previous','pending','downloaded','trial'].some(k=>s[k]!==''&&!validVersion(s[k]))||
   Object.keys(s.hashes).some(v=>!validVersion(v)||!/^[a-f0-9]{64}$/.test(s.hashes[v]))||
   s.trial && (s.trial!==s.active||!s.previous) ||
   !s.hashes[mark.base] || [s.active,s.previous,s.pending,s.downloaded].some(v=>v&&!s.hashes[v]))fail('INVALID_STATE');
 return s;
}
export const writeState=(home,s)=>atomic(join(home,'current.json'),s);
export async function treeHash(root,v){
 if(!validVersion(v))fail('INVALID_VERSION');
 await folder(root);
 const src=await folder(join(root,'src'));
 const files=(await readdir(src)).sort(), h=createHash('sha256');
 for(const f of ['runner.mjs','settings.mjs','lifecycle.mjs','windows.ps1','bridge.mjs','shortcuts.ps1','version-store.mjs']){
   if(!files.includes(f))fail('INCOMPLETE_VERSION');
 }
 if(files.length>300)fail('INCOMPLETE_VERSION');
 for(const f of files){
   if(!/^[a-zA-Z0-9_-]+\.(?:mjs|js|css|ps1|cmd)$/.test(f))fail('UNSAFE_FILENAME');
   const data=await bytes(join(src,f),4*1024*1024);
   if(f==='settings.mjs' && data.toString().match(/export\s+const\s+VERSION\s*=\s*['"]([^'"]+)['"]/)?.[1]!==v) fail('VERSION_MISMATCH');
   h.update(f+'\0'+data.length+'\0').update(data);
 }
 return h.digest('hex');
}
export async function verified(home,s,v){
 if(!validVersion(v)||!s.hashes[v])fail('UNKNOWN_VERSION');
 const root=join(home,'versions',v);
 if(await treeHash(root,v)!==s.hashes[v])fail('INTEGRITY');
 return root;
}
export async function initialize(home,base,native){
 await folder(home);await folder(join(home,'versions'));
 const hash=await treeHash(join(home,'versions',base),base);
 const state={format:1,active:base,previous:'',pending:'',downloaded:'',trial:'',hashes:{[base]:hash},last:''};
 for(const [file,obj] of [['powertools.json',{format:1,product:'CodexPowertools',base,native}],['current.json',state]])
   await writeFile(join(home,file),JSON.stringify(obj,null,2)+'\n',{flag:'wx'});
 return state;
}
// Called only after a signed release has been validated by the update engine.
export async function importStage(home,s,stage,v,queue=false){
 const top=await folder(join(home,'staging'));
 if(!validVersion(v)||v===s.active||s.trial||s.pending||
     resolve(stage)!==stage||dirname(stage)!==top||!/^update-[\w-]+$/.test(basename(stage)))fail('BAD_STAGE');
 const hash=await treeHash(stage,v);
 if((await readdir(stage)).length!==1)fail('BAD_STAGE');
 const to=join(await folder(join(home,'versions')),v);
 const exists=await lstat(to).catch(skipMissing);
 if(s.hashes[v]){
   if(hash!==s.hashes[v])fail('VERSION_COLLISION');
   await verified(home,s,v);
 }else if(exists){
   // A crash can happen between moving a verified tree and committing current.json.
   // Re-adopt only a complete, byte-identical copy of this newly validated release.
   // An unknown directory or a user-modified tree stays untouched.
   const exact=await treeHash(to,v).then(async h=>h===hash&&(await readdir(to)).length===1).catch(()=>false);
   if(!exact)fail('VERSION_COLLISION');
 }
 if(exists){
   const {rm}=await import('node:fs/promises');
   await rm(stage,{recursive:true});
 }else await rename(stage,to);
 const next={...s,hashes:{...s.hashes,[v]:hash},downloaded:v,pending:queue?v:'',last:''};
 await writeState(home,next);
 Object.assign(s,next);
}
export async function queueVersion(home,s,mode){
 if(s.trial)fail('BOOT_NOT_CONFIRMED');
 const v=mode==='rollback'?s.previous:s.downloaded;
 if(!v||v===s.active)fail('NO_TARGET');
 await verified(home,s,v);
 s.pending=v;s.last='';
 await writeState(home,s);
}
export async function undoTrial(home,s,why){
 if(!s.trial)return s;
 await verified(home,s,s.previous);
 s.active=s.previous;s.previous='';s.trial='';s.pending='';s.downloaded='';s.last=why;
 await writeState(home,s);return s;
}
// Only a clean cold start may switch versions. A prior unconfirmed trial is rolled back.
export async function selectBoot(home,s){
 if(s.testing==='ready'){
   s.testing='started';await writeState(home,s);return s;
 }
 if(s.trial)return undoTrial(home,s,'UNCONFIRMED_BOOT');
 if(s.pending){
   try{await verified(home,s,s.pending)}catch{
     s.pending='';s.downloaded='';s.last='UPDATE_CORRUPT';await writeState(home,s);return s;
   }
   s.previous=s.active;s.active=s.pending;s.trial=s.active;
   s.pending='';s.downloaded='';s.last='VERIFYING_BOOT';
   await writeState(home,s);
 }
 return s;
}
export async function finishBoot(home,version){
 return locked(home,async()=>{
   const s=await readState(home);
   if(s.testing==='started'&&s.active===version){
     delete s.testing;s.last='BOOT_OK';await writeState(home,s);
   }
   if(s.trial===version && s.active===version){
     s.trial='';s.last='BOOT_OK';await writeState(home,s);
   }
 });
}

