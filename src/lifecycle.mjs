import {join,dirname} from 'node:path';
import {existsSync} from 'node:fs';
import {VERSION} from './settings.mjs';
import {updateAction} from './updates.mjs';
import {readState,writeState,owner,locked,importStage,queueVersion,finishBoot,reason,fail,folder} from './version-store.mjs';
const managed=home=>existsSync(join(home,'powertools.json'));
export async function confirmBoot(runtime,version){
 const home=dirname(runtime);
 if(managed(home))return finishBoot(home,version);
}
const actions=new Set(['auto','check','status','download','install','rollback','ignore','later','autoCheck','autoDownload','autoInstall','channel']);
// source is a test seam only. No URL, package path or command is accepted from the page.
export async function perform({runtime,action,value,onProgress,source,expected}){
 const home=dirname(runtime);
 if(!actions.has(action))fail('BAD_ACTION');
 if(!managed(home))return {status:'unconfigured',current:VERSION,installed:VERSION,latest:'',channel:'stable',
    checkedAt:'',notes:'',ignored:'',pending:'',previous:'',downloaded:'',autoCheck:true,autoDownload:false,autoInstall:false,available:false,notify:false,error:'UNMANAGED'};
 const before=await readState(home);
 if(existsSync(join(home,'uninstall.pending')))fail('UNINSTALL_PENDING');
 await folder(runtime,true);
 const running=await owner(join(runtime,'active.lock'))>0?before.active:'';
 const installed=before.pending||before.active;
 const intent=action==='install'||action==='rollback';
 if(intent&&expected!==undefined&&expected!==(action==='rollback'?before.previous:before.downloaded))fail('STATE_CHANGED');
 if(action==='download'&&(before.pending||before.trial))fail('RESTART_REQUIRED');
 const channelBefore=action==='channel'?(await updateAction({home,installed,running,action:'status',source})).channel:null;
 const result=await updateAction({home,installed,running,action:intent?'status':action,value,onProgress,source,
   skipDownloaded:before.downloaded,avoidDownload:Boolean(before.pending||before.trial)});
 const {stage,...info}=result;
 const reset=channelBefore&&channelBefore!==info.channel&&!info.error&&before.downloaded&&!before.pending;
 if(stage||intent||reset){
   await locked(home,async()=>{
     const s=await readState(home);
     if(s.active!==before.active||s.pending!==before.pending||s.downloaded!==before.downloaded)fail('STATE_CHANGED');
     if(existsSync(join(home,'uninstall.pending')))fail('UNINSTALL_PENDING');
     if(reset){s.downloaded=''; await writeState(home,s)}
     else if(stage){
       if(!['auto','download'].includes(action))fail('UNEXPECTED_STAGE');
       await importStage(home,s,stage,info.latest,action==='auto'&&info.autoInstall===true&&info.latest.split('.')[0]===s.active.split('.')[0]);
     }else await queueVersion(home,s,action);
   });
 }
 const s=await readState(home);
 return {...info,current:running||s.active,installed:s.pending||s.active,downloaded:s.downloaded,pending:s.pending,
    previous:s.previous,last:s.last,notify:!!info.notify&&!s.pending};
}
export async function desktopAction({runtime,action,value,onProgress,expected}){
 try{return await perform({runtime,action,value,onProgress,expected})}
 catch(e){return {status:'error',error:reason(e),current:VERSION,installed:VERSION}}
}
