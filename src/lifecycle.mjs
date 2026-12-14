import {join,dirname} from 'node:path';
import {existsSync} from 'node:fs';
import {VERSION,PRODUCT_VERSION} from './settings.mjs';
import {updateAction} from './updates.mjs';
import {discardStage} from './update-package.mjs';
import {RELEASE} from './release-source.mjs';
import {declaredProduct,distribution,discardBundle} from './product-release.mjs';
import {readState,writeState,owner,locked,importStage,queueVersion,finishBoot,reason,fail,folder,bytes,verified,validVersion} from './version-store.mjs';
const managed=home=>existsSync(join(home,'powertools.json'));
export async function confirmBoot(runtime,version){
 const home=dirname(runtime);
 if(managed(home))return finishBoot(home,version);
}
const actions=new Set(['auto','check','status','download','install','rollback','ignore','later','autoCheck','autoDownload','autoInstall','channel']);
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
// source is a test seam only. No URL, package path or command is accepted from the page.
export async function perform({runtime,action,value,onProgress,source=RELEASE,expected}){
 const home=dirname(runtime);
 if(!actions.has(action))fail('BAD_ACTION');
 if(!managed(home))return {status:'unconfigured',current:PRODUCT_VERSION,installed:PRODUCT_VERSION,latest:'',channel:'stable',
    checkedAt:'',notes:'',ignored:'',pending:'',previous:'',downloaded:'',autoCheck:true,autoDownload:false,autoInstall:false,available:false,notify:false,error:'UNMANAGED'};
 const before=await readState(home);
 if(existsSync(join(home,'uninstall.pending')))fail('UNINSTALL_PENDING');
 await folder(runtime,true);
 const initial=await labels(home,before,source.product);
 const running=await owner(join(runtime,'active.lock'))>0?initial.current:'';
 const installed=initial.installed;
 const intent=action==='install'||action==='rollback';
 if(intent&&expected!==undefined&&expected!==(action==='rollback'?initial.previous:initial.downloaded))fail('STATE_CHANGED');
 const deferred=Boolean(initial.pending||before.trial||before.testing);
 if(deferred&&(intent||action==='download'||action==='channel'))fail('RESTART_REQUIRED');
 const channelBefore=action==='channel'?(await updateAction({home,installed,running,action:'status',source})).channel:null;
 const result=await updateAction({home,installed,running,action:intent?'status':action,value,onProgress,source,
   skipDownloaded:initial.downloaded,avoidDownload:deferred});
 const {stage,bundle,adapter,...info}=result;
 const reset=channelBefore&&channelBefore!==info.channel&&!info.error&&initial.downloaded;
 if(!info.error&&(stage||bundle||intent||reset)){
   let committed=false;
   try{await locked(home,async()=>{
     const s=await readState(home);
     if(JSON.stringify(s)!==JSON.stringify(before))fail('STATE_CHANGED');
     if(existsSync(join(home,'uninstall.pending')))fail('UNINSTALL_PENDING');
     const old=s.bundle;
     const queue=action==='auto'&&info.autoInstall===true&&info.latest.split('.')[0]===initial.current.split('.')[0];
     if(reset){s.downloaded='';delete s.bundle;await writeState(home,s)}
     else if(stage){
       delete s.bundle;
       await importStage(home,s,stage,adapter||info.latest,queue);
     }else if(bundle){
       s.downloaded='';s.bundle={...bundle,queued:queue};s.last='';await writeState(home,s);
     }else if(action==='install'&&s.bundle){
       s.bundle.queued=true;await writeState(home,s);
     }else if(action==='rollback'&&!s.previous&&s.restore){
       s.revert=true;delete s.bundle;s.downloaded='';await writeState(home,s);
     }else{
       if(action==='rollback'){delete s.bundle;s.downloaded=''}
       await queueVersion(home,s,action);
     }
     committed=true;
     if(old&&old.id!==s.bundle?.id)await discardBundle(home,old).catch(()=>{});
   })}finally{
     if(!committed&&stage)await discardStage(home,stage).catch(()=>{});
     if(!committed&&bundle)await discardBundle(home,bundle).catch(()=>{});
   }
 }
 const s=await readState(home),view=await labels(home,s,source.product);
 return {...info,...view,last:s.last,notify:!!info.notify&&!view.pending&&info.latest!==view.downloaded};
}
export async function desktopAction({runtime,action,value,onProgress,expected}){
 try{return await perform({runtime,action,value,onProgress,expected})}
 catch(e){return {status:'error',error:reason(e),current:PRODUCT_VERSION,installed:PRODUCT_VERSION}}
}
