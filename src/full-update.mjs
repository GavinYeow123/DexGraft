// Only reached at a cold enhanced start. No host termination, shell commands,
// registry or shortcut changes. The immutable program and user data are disjoint.
import {randomUUID} from 'node:crypto';
import {inflateRawSync} from 'node:zlib';
import {join,dirname} from 'node:path';
import {mkdir,readdir,lstat,writeFile,rename,unlink,rmdir,copyFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {bytes,folder,readState,writeState,json,verified,validVersion,skipMissing,fail,atomic} from './version-store.mjs';
import {digest,requireUpdate,compareVersions,validName} from './update-package.mjs';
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

// Recognise only the deliberately narrow deterministic ZIP format emitted by
// New-DexGraftArchive. Do not materialise link metadata or arbitrary paths.
export async function extractProgram(dir,{zip,m}){
 let pos=0,total=0;
 const hashes=new Map(),seen=new Set();
 while(pos+30<=zip.length&&zip.readUInt32LE(pos)===0x04034b50){
   const flags=zip.readUInt16LE(pos+6),method=zip.readUInt16LE(pos+8);
   const compressed=zip.readUInt32LE(pos+18),size=zip.readUInt32LE(pos+22);
   const length=zip.readUInt16LE(pos+26),extra=zip.readUInt16LE(pos+28);
   const name=zip.toString('latin1',pos+30,pos+30+length);
   pos+=30+length+extra;total+=size;
   requireUpdate(!flags&&[0,8].includes(method)&&size>0&&total<=180*1024*1024&&
     pos+compressed<=zip.length&&seen.size<320&&!seen.has(name.toLowerCase())&&allowed(name,m.adapter),'ARCHIVE');
   seen.add(name.toLowerCase());
   const input=zip.subarray(pos,pos+compressed);
   const data=method===0?input:inflateRawSync(input,{maxOutputLength:size});
   requireUpdate(data.length===size,'ARCHIVE');
   pos+=compressed;
   const path=join(dir,name);
   let parent=dir;
   for(const part of name.split('/').slice(0,-1))parent=await folder(join(parent,part),true);
   await writeFile(path,data,{flag:'wx'});
   if(base.includes(name))hashes.set(name,digest(data));
 }
 requireUpdate(zip.readUInt32LE(pos)===0x02014b50&&entries.every(n=>seen.has(n.toLowerCase()))&&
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
async function inventory(dir,strict=true,locations=null){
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
     files.set(name,digest(await bytes(path,name==='runtime/node.exe'?150*1024*1024:8*1024*1024)));
   }
 }
 for(const name of roots)await scan(name);
 requireUpdate(entries.every(n=>files.has(n))&&files.get('Launcher.exe')===files.get('Maintenance.exe'),'INTEGRITY');
 return files;
}
async function prune(home,restore){
 return removeVerified(previousPath(home,restore.id),restore.hash);
}
async function removeVerified(dir,expected){
 const files=await inventory(dir);
 requireUpdate(fingerprint(files)===expected,'DIGEST');
 const dirs=new Set();
 for(const [name,hash] of files){
   const path=join(dir,name);
   requireUpdate(digest(await bytes(path,150*1024*1024))===hash,'DIGEST');
   await unlink(path);
   for(let p=dirname(path);p!==dir;p=dirname(p))dirs.add(p);
 }
 for(const p of [...dirs].sort((a,b)=>b.length-a.length))await rmdir(p);
 await rmdir(dir);
}
async function copyBackup(home,restore,stage){
 const dir=previousPath(home,restore.id),files=await inventory(dir);
 requireUpdate(fingerprint(files)===restore.hash,'DIGEST');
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
export function needsSwitch(s){
 return !!(s.bundle?.queued||s.revert||s.testing==='started');
}
// Caller holds the lifecycle and update leases. check() repeats the host,
// active/boot ticket and uninstall probes immediately before the first rename.
export async function applyFull(home,s,check,key=RELEASE.publicKey,hook=()=>{}){
 const revert=s.revert||s.testing==='started';
 if(!needsSwitch(s))fail('NO_TARGET');
 await check();
 const store=await folder(join(home,'online')),id=randomUUID();
 const stage=join(store,'next-'+id),backup=previousPath(home,id),journal=join(store,'switch.json');
 requireUpdate(!await lstat(journal).catch(skipMissing),'RECOVERY');
 const current=await productAt(home,s);
 let next,target;
 if(revert){
   requireUpdate(s.restore,'STATE');
   await mkdir(stage);
   next=await copyBackup(home,s.restore,stage);
   target=s.restore.version;
 }else{
   const data=await readPayload(home,s.bundle,key);
   target=data.m.version;
   requireUpdate(compareVersions(target,current)>0,'VERSION');
   await mkdir(stage);
   next=await extractProgram(stage,data);
 }
 const old=await inventory(home,false);
 const restore={id,version:current,hash:fingerprint(old)};
 for(const name of ['bundle','revert','testing','restore'])delete next[name];
 next.pending=next.downloaded=next.trial='';
 if(s.testing==='started'){
   next.last='BOOT_REVERTED';
 }else{
   next.restore=restore;
   next.testing='ready';
   next.last='VERIFYING_BOOT';
 }
 await writeState(stage,next);
 const after=fingerprint(await inventory(stage));
 try{
   requireUpdate(fingerprint(await inventory(home,false))===restore.hash,'CHANGED');
   await check();
   await mkdir(backup);
 }catch(e){
   await removeVerified(stage,after).catch(()=>{});
   throw e;
 }
 const moves=[];
 async function move(from,to){
   requireUpdate(!await lstat(to).catch(skipMissing),'PATH');
   await rename(from,to);moves.push([from,to]);
 }
 await atomic(journal,{id,from:current,to:target,before:restore.hash,after,roots});
 try{
   for(const name of roots){
     await move(join(home,name),join(backup,name));
     hook(name);
     await move(join(stage,name),join(home,name));
   }
   requireUpdate(fingerprint(await inventory(home,false))===after&&fingerprint(await inventory(backup))===restore.hash,'DIGEST');
   await unlink(journal);
 }catch(e){
   for(const [from,to] of moves.reverse()){
     requireUpdate(!await lstat(from).catch(skipMissing),'RECOVERY');
     await rename(to,from);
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

// Recovery from power loss is intentionally separate from ordinary start.
// Reconstruct both file sets without executing either incomplete installation.
// Each step, including a reverse step, has exactly two extant copies per root.
export async function recoverInterrupted(home,check){
 const store=await folder(join(home,'online')),journal=join(store,'switch.json');
 const transaction=await json(journal);
 const {id,before,after}=transaction;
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
