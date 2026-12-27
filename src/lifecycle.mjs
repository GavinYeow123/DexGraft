import {join,dirname} from 'node:path';
import {existsSync} from 'node:fs';
import {VERSION,PRODUCT_VERSION} from './settings.mjs';
import {updateAction,compareVersions,claimUpdateLease} from './updates.mjs';
import {discardStage} from './update-package.mjs';
import {RELEASE} from './release-source.mjs';
import {declaredProduct,distribution,discardBundle} from './product-release.mjs';
import {readState,writeState,owner,locked,checkLease,createLease,releaseLease,importStage,queueVersion,finishBoot,reason,fail,folder,bytes,verified,validVersion} from './version-store.mjs';
const managed=home=>existsSync(join(home,'powertools.json'));
export async function confirmBoot(runtime,version,reader){
 const home=dirname(runtime);
 if(managed(home))return finishBoot(home,version,reader);
}
const actions=new Set(['auto','check','status','download','install','rollback','cancelInstall','ignore','later','autoCheck','autoDownload','autoInstall','autoUpdate','channel','policy']);
async function labels(home,s,product){
 if(!product)return {current:s.active,installed:s.pending||s.active,downloaded:s.downloaded,pending:s.pending,previous:s.previous};
 const label=async v=>{
   if(!v)return '';
   if(v===VERSION)return PRODUCT_VERSION;
   const path=join(await verified(home,s,v),'src','settings.mjs');
   return declaredProduct((await bytes(path)).toString());
 };
 const current=await label(s.active);
 const previous=s.previous?await label(s.previous):s.restore?.version||'';
 const pending=s.revert?previous:s.bundle?.queued?s.bundle.version:await label(s.pending);
 const downloaded=s.bundle?.version||await label(s.downloaded);
 if([current,previous,pending,downloaded].some(v=>v&&!validVersion(v)))fail('INVALID_STATE');
 return {current,installed:pending||current,downloaded,pending,previous,distribution:await distribution(home),
   adapterCurrent:s.active,adapterInstalled:s.pending||s.active};
}
// Rollback clears downloaded. Only a queued installation with its own
// matching payload is cancellable, never a trial, rollback or recovery.
function canCancel(s) {
 return !s.revert&&!s.testing&&!s.trial&&!!(s.bundle?.queued||s.pending&&s.pending===s.downloaded);
}
// Eligibility uses the public product label, never just the adapter directory.
const onChannel=(channel,version)=>channel==='beta'||channel==='stable'&&!version.includes('-');
async function changeChannel(args,before,downloaded){
 const {home}=args;
 return locked(home,async lifecycle=>{
   const s=await readState(home);
   if(JSON.stringify(s)!==JSON.stringify(before))fail('STATE_CHANGED');
   if(existsSync(join(home,'uninstall.pending')))fail('UNINSTALL_PENDING');
   return updateAction(args,{lifecycle,async prepare(prior,next,update){
     // Under both leases, detach the old target *before* publishing the
     // new policy. A crash between files leaves the old channel with no
     // installable target. A same-channel retry also heals legacy splits.
     const drop=downloaded&&(prior!==next||!onChannel(next,downloaded));
     const clear=s.last==='INSTALL_CANCELLED'&&(drop||!downloaded);
     if(!drop&&!clear)return;
     checkLease(lifecycle.file,lifecycle);
     checkLease(update.file,update,'update');
     const old=s.bundle;
     if(drop){s.downloaded='';delete s.bundle;}
     if(clear)s.last='';
     await writeState(home,s);
     if(drop&&old)await discardBundle(home,old).catch(()=>{});
   }});
 });
}
// A network request releases its update lease before local publication.
// Automatic writes need both locks until current.json is published. Pass
// the existing lifecycle lease for stale-update recovery, never reacquire it.
async function commitUpdate(home,automatic,commit){
 return locked(home,async lifecycle=>{
   const update=automatic?await claimUpdateLease(home,lifecycle):null;
   try{return await commit(lifecycle,update);}
   finally{if(update)await releaseLease(update);}
 });
}
async function cancelInstall(home,before,target) {
 await locked(home,async lifecycle=>{
   const update=await createLease(join(home,'updates.lock'),'update').catch(e=>{
     if(e.code==='EEXIST')fail('MANAGER_BUSY');
     throw e;
   });
   try {
     const s=await readState(home);
     if(!canCancel(s)||JSON.stringify(s)!==JSON.stringify(before))fail('STATE_CHANGED');
     if(['boot.pid','uninstall.pending','online/switch.json','updates.lock.reclaim','backups/links/commit.lock']
       .some(path=>existsSync(join(home,path))))fail('MANAGER_BUSY');
     checkLease(lifecycle.file,lifecycle);
     checkLease(update.file,update,'update');
     if(s.bundle)s.bundle.queued=false;
     else s.pending='';
     s.held=target;
     s.last='INSTALL_CANCELLED';
     await writeState(home,s);
   } finally {await releaseLease(update);}
 });
}
// source is a test seam only. No URL, package path or command is accepted from the page.
export async function perform({runtime,action,value,onProgress,signal,source=RELEASE,expected,autoOnCheck=false,refreshOnOpen=false}){
 const home=dirname(runtime);
 if(!actions.has(action))fail('BAD_ACTION');
 if(!managed(home))return {status:'unconfigured',current:PRODUCT_VERSION,installed:PRODUCT_VERSION,latest:'',channel:'stable',
    checkedAt:'',notes:'',ignored:'',pending:'',previous:'',downloaded:'',autoCheck:true,autoDownload:false,autoInstall:false,autoUpdate:false,available:false,notify:false,error:'UNMANAGED'};
 const before=await readState(home);
 if(existsSync(join(home,'uninstall.pending')))fail('UNINSTALL_PENDING');
 await folder(runtime,true);
 const initial=await labels(home,before,source.product);
 if(action==='cancelInstall'){
   if(!canCancel(before)||!expected||expected!==initial.pending)fail('STATE_CHANGED');
   await cancelInstall(home,before,expected);
   return perform({runtime,action:'status',source});
 }
 const running=await owner(join(runtime,'active.lock'))>0?initial.current:'';
 const installed=initial.installed;
 const intent=action==='install'||action==='rollback';
 if(intent&&expected!==undefined&&expected!==(action==='rollback'?initial.previous:initial.downloaded))fail('STATE_CHANGED');
 const deferred=Boolean(initial.pending||before.trial||before.testing);
 if(deferred&&(intent||action==='download'||action==='channel'))fail('RESTART_REQUIRED');
 const args={home,installed,running,action:intent?'status':action,value,expected,onProgress,
   source:signal?{...source,signal}:source,
   held:before.held,skipDownloaded:initial.downloaded,refreshOnOpen,autoOnCheck,avoidDownload:deferred||action==='check'&&!autoOnCheck};
 const result=action==='channel'?await changeChannel(args,before,initial.downloaded):await updateAction(args);
 const {stage,bundle,adapter,reuse,expectedTree,...info}=result;
 const sameMajor=v=>v.split('.')[0]===initial.current.split('.')[0];
 const automatic=action==='auto'||action==='check';
 const queue=automatic&&info.autoUpdate&&info.notify&&!deferred&&sameMajor(info.latest);
 const queueExisting=queue&&reuse&&initial.downloaded===info.latest;
 let queuedAdapter='';
 if(!info.error&&(stage||bundle||queueExisting||intent)){
   let committed=false;
   try{await commitUpdate(home,automatic,async(lifecycle,update)=>{
     const s=await readState(home);
     if(JSON.stringify(s)!==JSON.stringify(before))fail('STATE_CHANGED');
     if(existsSync(join(home,'uninstall.pending')))fail('UNINSTALL_PENDING');
     // A channel change can win the race after the network lease was
     // released, even with no old download to change current.json.
     if(action!=='rollback'){
       const policy=await updateAction({home,installed,running,action:'status',source,held:before.held});
       if(policy.error||policy.channel!==info.channel||
           !onChannel(policy.channel,stage||bundle?info.latest:initial.downloaded))fail('STATE_CHANGED');
       // Snoozes, skips and policy changes made during the lock handoff
       // apply to a reused download as well as a freshly fetched one.
       if(automatic&&(!policy.notify||['latest','kind','adapterLatest','autoCheck','autoDownload','autoInstall']
          .some(k=>policy[k]!==info[k])))fail('STATE_CHANGED');
     }
     checkLease(lifecycle.file,lifecycle);
     if(update)checkLease(update.file,update,'update');
     // Cancellation can still discard staged files under both leases. Once
     // publication starts, finish the atomic write and report its real result.
     if((stage||bundle)&&signal?.aborted)fail('UPDATE_CANCELLED');
     const old=s.bundle;
     // Store the exact public version alongside the queue in current.json.
     // A healthy install already runs this version. If a cold or live trial
     // reverts, the previous adapter still knows which release to skip.
     if(action==='rollback'){
       if(initial.previous&&compareVersions(initial.current,initial.previous)>0)s.held=initial.current;
     }else if(queue||action==='install')s.held=queue?info.latest:initial.downloaded;
     // A rechecked release can reuse only the matching local package.
     if(queueExisting&&source.product&&(old?info.kind!=='full':
        info.kind!=='adapter'||info.adapterLatest!==s.downloaded))fail('STATE_CHANGED');
     if(stage){
       delete s.bundle;
       await importStage(home,s,stage,adapter||info.latest,queue,expectedTree);
     }else if(bundle){
       s.downloaded='';s.bundle={...bundle,queued:queue};s.last='';await writeState(home,s);
     }else if((action==='install'||queueExisting)&&s.bundle){
       s.bundle.queued=true;s.last='';await writeState(home,s);
     }else if(action==='rollback'&&!s.previous&&s.restore){
       s.revert=true;delete s.bundle;s.downloaded='';s.last='';await writeState(home,s);
     }else{
       if(action==='rollback'){delete s.bundle;s.downloaded=''}
       await queueVersion(home,s,queueExisting?'install':action);
     }
     // Only a transition made here may initiate a live handover. A poll
     // observing someone else's pending version or a rollback never can.
     if(action!=='rollback'&&!before.pending&&s.pending===s.downloaded)queuedAdapter=s.pending;
     committed=true;
     if(old&&old.id!==s.bundle?.id)await discardBundle(home,old).catch(()=>{});
   })}finally{
     if(!committed&&stage)await discardStage(home,stage).catch(()=>{});
     if(!committed&&bundle)await discardBundle(home,bundle).catch(()=>{});
   }
 }
 const s=await readState(home),view=await labels(home,s,source.product);
 if(!view.pending&&!onChannel(info.channel,view.downloaded))view.downloaded='';
 const last=s.last==='INSTALL_CANCELLED'&&(view.pending||!view.downloaded||view.downloaded!==s.held)?'':s.last;
 const nativePending=!!(s.bundle?.live && !s.revert && !s.testing && sameMajor(s.bundle.version));
 const nativeCandidate=nativePending && !before.bundle?.queued && s.bundle.queued &&
   ['auto','check','install'].includes(action) && info.kind==='full' && info.latest===s.bundle.version && !info.error;
 const hotCandidate=!!queuedAdapter&&s.pending===queuedAdapter&&s.downloaded===queuedAdapter&&
   !s.bundle&&!s.revert&&sameMajor(view.pending)&&(!source.product||
   info.kind==='adapter'&&info.adapterLatest===queuedAdapter&&info.latest===view.pending);
 return {...info,...view,last,cancellable:canCancel(s),confirming:!!(s.trial||s.testing),held:s.held===view.current?'':s.held||'',
   notify:!!info.notify&&!view.pending,hotCandidate,nativePending,nativeCandidate};
}
export async function desktopAction({runtime,action,value,onProgress,signal,expected,autoOnCheck,refreshOnOpen}){
 let result;
 try{result=await perform({runtime,action,value,onProgress,signal,expected,autoOnCheck,refreshOnOpen})}
 catch(e){result={status:'error',error:reason(e),current:PRODUCT_VERSION,installed:PRODUCT_VERSION}}
 // A rejected transaction may have failed before reading preferences or the
 // pending version. Recover only from a fresh local read, never replay a write.
 if(action!=='status' && result.error && (action==='policy' || !result.channel || ['UPDATE_BUSY','UPDATE_STORAGE'].includes(result.error))){
   const status=await perform({runtime,action:'status'}).catch(()=>null);
   if(status&&!status.error)return {...status,status:'error',error:result.error,notify:false};
 }
 return result;
}
