// Cold switch or signed, coordinated live handoff. No host termination, shell commands,
// registry or shortcut changes. The immutable program and user data are disjoint.
import {randomUUID,createHash} from 'node:crypto';
import {createInflateRaw} from 'node:zlib';
import {pipeline} from 'node:stream/promises';
import {join,dirname,resolve,basename} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {mkdir,readdir,lstat,open,rename,unlink,rmdir,copyFile,realpath} from 'node:fs/promises';
import {constants} from 'node:fs';
import {bytes,fileDigest,folder,readState,writeState,json,verified,validVersion,skipMissing,fail,atomic,
 locked,createLease,releaseLease,checkLease,switchReserved} from './version-store.mjs';
import {digest,requireUpdate,compareVersions,validName,UpdateError} from './update-package.mjs';
import {declaredProduct,readPayload,discardBundle} from './product-release.mjs';
import {RELEASE} from './release-source.mjs';

const base=['runtime/node.exe','bootstrap/controller.mjs','bootstrap/version-store.mjs',
 'licenses/Node-LICENSE.txt','licenses/Node-extra.txt','licenses/agy-powertools-LICENSE.txt',
 'LICENSE','THIRD_PARTY_NOTICES.md','PRIVACY.md','START-HERE.txt','Maintenance.exe','Launcher.exe'];
const entries=[...base,'current.json','powertools.json'];
const roots=[...new Set(entries.map(name=>name.split('/')[0]).filter(name=>name!=='Launcher.exe')),'versions','Launcher.exe'];
const allowed=(name,v)=>entries.includes(name)||name.startsWith('versions/'+v+'/')&&validName(name.slice(('versions/'+v+'/').length));
const fingerprint=files=>digest([...files.keys()].sort().map(n=>n+' '+files.get(n)+'\n').join(''));
const previousPath=(home,id)=>{
 requireUpdate(typeof id==='string'&&/^[0-9a-f-]{36}$/.test(id),'PATH');
 return join(home,'online','backup-'+id);
};

const fileLimit=name=>name==='runtime/node.exe'?150*1024*1024:8*1024*1024;
async function extractEntry(path,read,compressed,size,method){
 const output=await open(path,'wx'),hash=createHash('sha256');
 const inflate=method===8?createInflateRaw({chunkSize:64*1024}):null;
 let written=0;
 async function* input(){
   for(let n=0;n<compressed;n+=128*1024)yield await read(Math.min(128*1024,compressed-n));
 }
 try{
   await pipeline(input(),...(inflate?[inflate]:[]),async chunks=>{
     for await(const part of chunks){
       written+=part.length;
       requireUpdate(written<=size,'ARCHIVE');
       hash.update(part);
       await output.writeFile(part);
     }
   });
   requireUpdate(written===size&&(!inflate||inflate.bytesWritten===compressed),'ARCHIVE');
   return hash.digest('hex');
 }catch(e){
   // Local storage failures must remain retryable, not corrupt the download.
   if(/^Z_/.test(e.code))throw new UpdateError('ARCHIVE');
   throw e;
 }finally{await output.close()}
}
// Recognise only the deliberately narrow deterministic ZIP format emitted by
// New-DexGraftArchive. Do not materialise link metadata or arbitrary paths.
export async function extractProgram(dir,{zip,m}){
 let pos=0,total=0;
 const hashes=new Map(),seen=new Set();
 async function read(n){
   requireUpdate(n>0&&pos+n<=zip.length,'ARCHIVE');
   const part=Buffer.isBuffer(zip)?zip.subarray(pos,pos+n):await zip.read(n);
   requireUpdate(part.length===n,'ARCHIVE');
   pos+=n;
   return part;
 }
 for(;;){
   const magic=(await read(4)).readUInt32LE(0);
   if(magic===0x02014b50)break;
   requireUpdate(magic===0x04034b50,'ARCHIVE');
   const header=await read(26);
   const flags=header.readUInt16LE(2),method=header.readUInt16LE(4);
   const compressed=header.readUInt32LE(14),size=header.readUInt32LE(18);
   const length=header.readUInt16LE(22),extra=header.readUInt16LE(24);
   const name=(await read(length)).toString('latin1');
   if(extra)await read(extra);
   total+=size;
   requireUpdate(!flags&&[0,8].includes(method)&&compressed>0&&(method!==0||compressed===size)&&
     size>0&&size<=fileLimit(name)&&total<=180*1024*1024&&
     pos+compressed<=zip.length&&seen.size<320&&!seen.has(name.toLowerCase())&&allowed(name,m.adapter),'ARCHIVE');
   seen.add(name.toLowerCase());
   const path=join(dir,name);
   let parent=dir;
   for(const part of name.split('/').slice(0,-1))parent=await folder(join(parent,part),true);
   const hash=await extractEntry(path,read,compressed,size,method);
   if(base.includes(name))hashes.set(name,hash);
 }
 requireUpdate(entries.every(n=>seen.has(n.toLowerCase()))&&
  fingerprint(hashes)===m.baseHash&&hashes.get('Launcher.exe')===hashes.get('Maintenance.exe'),'DIGEST');
 const s=await readState(dir),marker=await json(join(dir,'powertools.json'));
 requireUpdate(s.active===m.adapter&&marker.base===m.adapter&&marker.native===m.native&&!s.previous&&!s.trial&&
   !s.pending&&!s.downloaded&&Object.keys(s.hashes).length===1&&!s.restore&&!s.bundle&&!s.testing&&!s.revert,'VERSION');
 requireUpdate(await productAt(dir,s)===m.version,'VERSION');
 return s;
}
async function productAt(dir,s){
 const tree=await verified(dir,s,s.active);
 return declaredProduct((await bytes(join(tree,'src','settings.mjs'))).toString());
}
// A backup is never a copy of .runtime, account data, shortcuts or preferences.
// Verify the complete program set again before restoring or pruning it.
async function inventory(dir,strict=true,locations=null,partial=false){
 await folder(dir);
 const files=new Map();
 if(strict)requireUpdate((await readdir(dir)).every(name=>roots.includes(name)),'PATH');
 async function scan(name){
   const path=join(locations?.get(name.split('/')[0])||dir,name),st=await lstat(path);
   requireUpdate(!st.isSymbolicLink(),'PATH');
   const [top,v,,leaf]=name.split('/');
   if(st.isDirectory()){
     requireUpdate(['runtime','licenses','bootstrap','versions'].includes(name)||
       top==='versions'&&validVersion(v)&&(name==='versions/'+v||name==='versions/'+v+'/src'),'PATH');
     for(const child of await readdir(path))await scan(name+'/'+child);
   }else{
     requireUpdate(entries.includes(name)||top==='versions'&&validVersion(v)&&leaf&&allowed(name,v),'PATH');
     files.set(name,await fileDigest(path,fileLimit(name)));
   }
 }
 for(const name of partial?await readdir(dir):roots)await scan(name);
 if(!partial)requireUpdate(entries.every(n=>files.has(n))&&files.get('Launcher.exe')===files.get('Maintenance.exe'),'INTEGRITY');
 return files;
}
async function prune(home,restore){
 return removeVerified(previousPath(home,restore.id),restore.hash);
}
async function removeVerified(dir,expected){
 // Only an unpublished stage created in this call can have an incomplete tree.
 const files=await inventory(dir,true,null,expected===undefined);
 if(expected!==undefined)requireUpdate(fingerprint(files)===expected,'DIGEST');
 const dirs=new Set();
 for(const [name,hash] of files){
   const path=join(dir,name);
   requireUpdate(await fileDigest(path,fileLimit(name))===hash,'DIGEST');
   await unlink(path);
   for(let p=dirname(path);p!==dir;p=dirname(p))dirs.add(p);
 }
 for(const p of [...dirs].sort((a,b)=>b.length-a.length))await rmdir(p);
 await rmdir(dir);
}
async function backupFiles(home,restore){
 await folder(join(home,'online'));
 const dir=previousPath(home,restore.id),files=await inventory(dir);
 requireUpdate(fingerprint(files)===restore.hash,'DIGEST');
 return {dir,files};
}
// Repair cannot exchange executables running in Maintenance. Leave a valid
// rollback for the cold worker. Detach a demonstrably unusable backup only
// after checking the current adapter; keep the backup itself for inspection.
export async function repairFull(home,s){
 if(!s.testing&&!s.revert)return;
 await productAt(home,s);
 try{
   const {dir}=await backupFiles(home,s.restore);
   requireUpdate(await productAt(dir,await readState(dir))===s.restore.version,'VERSION');
 }catch(e){
   if(e.code!=='ENOENT'&&!['UPDATE_DIGEST','UPDATE_INTEGRITY','UPDATE_VERSION','UPDATE_PATH',
     'INTEGRITY','INVALID_STATE','MISSING_STATE','UNSAFE_FILE','UNSAFE_DIRECTORY','UNKNOWN_INSTALL'].includes(e.message))throw e;
   delete s.testing;delete s.revert;delete s.restore;
   s.last='UPDATE_RECOVERY';
   await writeState(home,s);
   return;
 }
 s.last=s.testing==='ready'?'VERIFYING_BOOT':'ROLLBACK_PENDING';
 await writeState(home,s);
}
async function copyBackup(home,restore,stage){
 const {dir,files}=await backupFiles(home,restore);
 for(const name of files.keys()){
   const to=join(stage,name);
   let parent=stage;
   for(const part of name.split('/').slice(0,-1))parent=await folder(join(parent,part),true);
   await copyFile(join(dir,name),to,constants.COPYFILE_EXCL);
 }
 requireUpdate(fingerprint(await inventory(stage))===restore.hash,'DIGEST');
 const s=await readState(stage);
 requireUpdate(await productAt(stage,s)===restore.version,'VERSION');
 return s;
}
// A just-exited controller can leave its image briefly busy on Windows.
// Retry only the runtime directory, never replace a destination that
// appeared during the wait and never retry after an identity change.
export async function moveRuntime(from,to,move=rename){
 const identity=async path=>{
   await folder(path);
   const s=await lstat(path,{bigint:true});
   requireUpdate(s.isDirectory()&&!s.isSymbolicLink(),'PATH');
   return [s.dev,s.ino,s.birthtimeNs].join('/');
 };
 const observe=async()=>[await identity(dirname(from)),await identity(dirname(to)),
   await identity(from),await fileDigest(join(from,'node.exe'))].join(':');
 const expected=await observe();
 const waits=[50,100,200,400,800,1000,1000];
 for(let i=0;;i++){
   if(i)requireUpdate(await observe()===expected,'CHANGED');
   requireUpdate(!await lstat(to).catch(skipMissing),'PATH');
   try{return await move(from,to);}
   catch(e){
     if(i>=waits.length||!['EPERM','EACCES','EBUSY'].includes(e.code))throw e;
     await delay(waits[i]);
   }
 }
}
export function needsSwitch(s){
 return !!(s.bundle?.queued||s.revert||s.testing==='started');
}
// Caller holds the lifecycle and update leases. check() repeats the host,
// active/boot ticket and uninstall probes immediately before the first rename.
export async function applyFull(home,s,check,key=RELEASE.publicKey,hook=()=>{},lease,live){
 const revert=s.revert||s.testing==='started';
 if(!needsSwitch(s)||live&&revert)fail('NO_TARGET');
 await check();
 const store=await folder(join(home,'online')),id=randomUUID();
 const stage=join(store,'next-'+id),backup=previousPath(home,id),journal=join(store,'switch.json');
 requireUpdate(!await lstat(journal).catch(skipMissing),'RECOVERY');
 const current=await productAt(home,s);
 let next,target,restore,after,manifest,createdBackup=false;
 await mkdir(stage);
 try{
   if(revert){
     requireUpdate(s.restore,'STATE');
     next=await copyBackup(home,s.restore,stage);
     target=s.restore.version;
   }else{
     try{
       next=await readPayload(home,s.bundle,key,async data=>{
         manifest=data.m;
         target=data.m.version;
         requireUpdate(compareVersions(target,current)>0,'VERSION');
         return extractProgram(stage,data);
       });
     }catch(e){
       // Only errors from the download itself may invalidate intent. Local
       // inventory, I/O and rollback errors must never discard the package.
       if(e instanceof UpdateError&&['UPDATE_FORMAT','UPDATE_DIGEST','UPDATE_MANIFEST','UPDATE_SIGNATURE','UPDATE_ARCHIVE','UPDATE_VERSION'].includes(e.message)||
         e.code==='ENOENT'||['INVALID_STATE','MISSING_STATE','INTEGRITY','UNKNOWN_INSTALL'].includes(e.message))
         e.invalidBundle=true;
       throw e;
     }
   }
   restore={id,version:current,hash:fingerprint(await inventory(home,false))};
   for(const name of ['bundle','revert','testing','restore'])delete next[name];
   next.pending=next.downloaded=next.trial='';
   if(revert&&compareVersions(current,target)>0)next.held=current;
   if(s.testing==='started'){
     next.last='BOOT_REVERTED';
   }else{
     next.restore=restore;
     next.testing=live?'started':'ready';
     next.last='VERIFYING_BOOT';
   }
   await writeState(stage,next);
   const stagedFiles=await inventory(stage);
   after=fingerprint(stagedFiles);
   if(live){
     requireUpdate(fingerprint(new Map(base.map(name=>[name,stagedFiles.get(name)])))===manifest.baseHash,'INTEGRITY');
     await live.prepare(stage,manifest,stagedFiles);
   }
   requireUpdate(fingerprint(await inventory(home,false))===restore.hash,'CHANGED');
   await check();
   if(revert&&compareVersions(current,target)>0&&compareVersions(target,'1.4.1')<0){
     const {holdForLegacy}=await import('./updates.mjs');
     await holdForLegacy(home,current,lease);
     await check();
   }
   await mkdir(backup);
   createdBackup=true;
   await atomic(journal,{id,from:current,to:target,before:restore.hash,after,roots});
 }catch(e){
   if(createdBackup)await rmdir(backup).catch(()=>{});
   await removeVerified(stage,after).catch(()=>{});
   throw e;
 }
 const moves=[];
 async function move(from,to){
   requireUpdate(!await lstat(to).catch(skipMissing),'PATH');
   if(basename(from)==='runtime')await moveRuntime(from,to);
   else await rename(from,to);
   moves.push([from,to]);
 }
 try{
   for(const name of roots){
     await move(join(home,name),join(backup,name));
     hook(name);
     await move(join(stage,name),join(home,name));
   }
   requireUpdate(fingerprint(await inventory(home,false))===after&&fingerprint(await inventory(backup))===restore.hash,'DIGEST');
   if(live)await live.transfer(next,manifest);
   await unlink(journal);
   if(live)live.committed=true;
 }catch(e){
   if(live)await live.abort();
   for(const [from,to] of moves.reverse()){
     requireUpdate(!await lstat(from).catch(skipMissing),'RECOVERY');
     if(basename(to)==='runtime')await moveRuntime(to,from);
     else await rename(to,from);
   }
   requireUpdate(fingerprint(await inventory(home,false))===restore.hash,'RECOVERY');
   await unlink(journal);
   await rmdir(backup).catch(()=>{});
   await removeVerified(stage,after).catch(()=>{});
   throw e;
 }
 await rmdir(stage).catch(()=>{});
 if(s.bundle)await discardBundle(home,s.bundle).catch(()=>{});
 if(s.restore)await prune(home,s.restore).catch(()=>{});
 if(!next.restore)await prune(home,restore).catch(()=>{});
 return target;
}

// Shared by the offline checkout tool and the native, pinned recovery worker.
// Neither path needs a readable active version or runs anything from home.
export async function recoverOnline(home,host,links,checkInactive){
 if(dirname(home)===home||resolve(home)!==home)fail('UNSAFE_DIRECTORY');
 const canonical=await realpath(home);
 if(canonical!==home&&(process.platform!=='win32'||canonical.toLowerCase()!==home.toLowerCase()))fail('UNSAFE_DIRECTORY');
 // Case-insensitive spelling is valid on Windows. Still reject any junction
 // or link, including a redirect that differs from the target only in case.
 for(let dir=home;dirname(dir)!==dir;dir=dirname(dir))await folder(dir);
 await folder(join(home,'online'));
 await folder(join(home,'.runtime'));
 if(await switchReserved(home))fail('SWITCH_RECOVERY');
 const journal=join(home,'online','switch.json'),commit='backups/links/commit.lock';
 if(!await lstat(journal).catch(skipMissing))fail('NO_JOURNAL');
 const initial=await fileDigest(journal,1024*1024);
 async function check(before=false){
   const os=await host('host');
   if(os?.trusted!==true||os.running!==false)fail('DESKTOP_RUNNING');
   for(const file of ['.runtime/active.lock','boot.pid','uninstall.pending',...(before?[]:[commit,'updates.lock.reclaim'])])
     if(await lstat(join(home,file)).catch(skipMissing))fail('MANAGER_BUSY');
   if(await fileDigest(journal,1024*1024)!==initial)fail('UPDATE_RECOVERY');
 }
 const seen=await checkInactive?.();
 await check(true);
 const {recoverUpdateLease}=await import('./updates.mjs');
 await locked(home,async lifecycle=>{
   seen?.verify();
   await recoverUpdateLease(home,seen?.update,seen?.guard);
   const lease=await createLease(join(home,'updates.lock'),'update');
   try{
     if(await lstat(join(home,commit)).catch(skipMissing)){
       const link=await links('unlock').catch(()=>null);
       if(link?.ok!==true)fail('LINK_BUSY');
     }
     await recoverInterrupted(home,async()=>{
       await check();
       checkLease(lifecycle.file,lifecycle);
       checkLease(lease.file,lease,'update');
     });
   }finally{await releaseLease(lease)}
 });
}

// Recovery from power loss is intentionally separate from ordinary start.
// Reconstruct both file sets without executing either incomplete installation.
// Each step, including a reverse step, has exactly two extant copies per root.
export async function recoverInterrupted(home,check){
 const store=await folder(join(home,'online')),journal=join(store,'switch.json');
 const transaction=await json(journal);
 const {id,before,after}=transaction;
 requireUpdate(typeof id==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)&&
   validVersion(transaction.from)&&validVersion(transaction.to)&&JSON.stringify(transaction.roots)===JSON.stringify(roots),'RECOVERY');
 const backup=await folder(previousPath(home,id)),stage=await folder(join(store,'next-'+id));
 const old=new Map(),next=new Map();
 for(const dir of [backup,stage])requireUpdate((await readdir(dir)).every(n=>roots.includes(n)),'RECOVERY');
 for(const n of roots){
   const [a,b,c]=await Promise.all([home,backup,stage].map(d=>lstat(join(d,n)).catch(skipMissing)));
   requireUpdate(Number(!!a)+Number(!!b)+Number(!!c)===2,'RECOVERY');
   old.set(n,b?backup:home);next.set(n,c?stage:home);
 }
 requireUpdate(fingerprint(await inventory(home,false,old))===before&&
   fingerprint(await inventory(home,false,next))===after,'RECOVERY');
 await check();
 requireUpdate(JSON.stringify(await json(journal))===JSON.stringify(transaction),'RECOVERY');
 for(const n of [...roots].reverse()){
   if(old.get(n)===home)continue;
   if(next.get(n)===home)await rename(join(home,n),join(stage,n));
   await rename(join(backup,n),join(home,n));
 }
 requireUpdate(fingerprint(await inventory(home,false))===before,'RECOVERY');
 await unlink(journal);
 await rmdir(backup).catch(()=>{});
 await removeVerified(stage,after).catch(()=>{});
 return transaction.from;
}
