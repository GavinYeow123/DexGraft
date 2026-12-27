import {spawn,execFile} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {join,dirname,resolve,basename,win32} from 'node:path';
import {copyFile,mkdir,rm,readFile,writeFile,rename,unlink,lstat,mkdtemp,readdir} from 'node:fs/promises';
import {constants,existsSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {fileDigest,readState,writeState,verified,undoTrial,selectBoot,locked,owner,alive,switchReserved,inspectLease,createLease,checkLease,releaseLease,json,atomic,reason,fail,folder,skipMissing,validVersion} from './version-store.mjs';
const run=promisify(execFile);
const base=dirname(dirname(fileURLToPath(import.meta.url)));
const safeCode=v=>typeof v==='string'&&/^[A-Z][A-Z_0-9]{1,63}$/.test(v)?v:'';
const safeVersion=v=>validVersion(v)?v:'';
const runModule=(src,name)=>import(pathToFileURL(join(src,name)).href);
export const preferences=['settings','model-cache','insights','tasks','appearance','pricing-options','quota-options','overview-options','agent-options','thinking-options','ux-options'].map(name=>name+'.json');
// Only the installed, verified version supplies the reader and writer. Never
// import code from the selected folder, even when it looks like an installation.
async function preferenceSnapshot(source) {
 await folder(source);
 return Promise.all(preferences.map(async name=>{
   const stat=await lstat(join(source,name),{bigint:true}).catch(skipMissing);
   if(!stat)return null;
   if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1n||stat.size>8192n)fail('IMPORT_INVALID');
   return [stat.dev,stat.ino,stat.ctimeNs,stat.mtimeNs,stat.size].join('/');
 }));
}
export async function migrate(home,src,legacy){
 const source=await folder(join(resolve(legacy),'.runtime'));
 const dest=join(home,'.runtime');
 if(resolve(dest).toLowerCase()===source.toLowerCase())fail('SAME_DIRECTORY');
 const tmp=await mkdtemp(join(home,'import-'));
 try{
   if(await lstat(dest).catch(skipMissing)){
     await folder(dest);
     if((await readdir(dest)).length)fail('EXISTING_DATA');
   }
   // Migrate recognized preferences only. The three caches can be rebuilt
   // after the user chooses privacy settings. Never read or copy them here.
   const before=await preferenceSnapshot(source);
   const count=before.filter(Boolean).length;
   if(!count)fail('NO_SETTINGS');
   if(!before[0])fail('IMPORT_INVALID');
   const {readSettings,saveSettings,hasThinkingOptions,hasUxOptions}=await runModule(src,'settings.mjs');
   const input=await readSettings(source);
   const after=await preferenceSnapshot(source);
   if(input.blocked||before.some((v,i)=>v!==after[i]))fail('IMPORT_INVALID');
   // Rebuild the digest-linked set instead of copying slots, previous values
   // or arbitrary original JSON into the new installation.
   await saveSettings(tmp,input.settings);
   const rebuilt=await readSettings(tmp);
   const thinking=hasThinkingOptions?.(input.settings)??false;
   const ux=hasUxOptions?.(input.settings)??false;
   const names=await readdir(tmp);
   if(rebuilt.blocked||Object.keys(input.settings).some(k=>input.settings[k]!==rebuilt.settings[k])||
      names.includes('thinking-options.json')!==thinking||names.includes('ux-options.json')!==ux||
      names.some(name=>!preferences.includes(name)))fail('IMPORT_INVALID');
   if(await lstat(dest).catch(skipMissing)){
     const {rmdir}=await import('node:fs/promises');await rmdir(dest);
   }
   await rename(tmp,dest);
   return {imported:count,thinking,ux};
 }finally{await rm(tmp,{recursive:true,force:true})}
}
async function ps(src,name,args){
 const powershell=join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 const raw=await run(powershell,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',join(src,name),...args],
   {timeout:45000,windowsHide:true,encoding:'utf8',maxBuffer:65536}).catch(e=>({stdout:e.stdout}));
 let data;try{data=JSON.parse(raw.stdout)}catch{fail('WINDOWS_CHECK')}
 if(name==='shortcuts.ps1'&&args[1]==='scan'&&data.error)return data;
 if(data.error||data.ok===false)fail(safeCode(data.error)||'WINDOWS_CHECK');
 return data;
}
function scrub(report,live){
 const connected=live&&report.connected===true&&report.ownerVerified===true&&report.phase==='mounted';
 return {connected,adapter:live?safeVersion(report.adapter):'',phase:['mounted','looking','preflight','activating','attaching','waiting','stopped-with-error','stopped'].includes(report.phase)?report.phase:'unknown',
  composer:connected&&report.composerMounted===true,sidebar:connected&&report.sidebarMounted===true,
  failed:safeCode(report.error),debugMayRemain:report.debugMayRemain===true};
}
// The Store can reopen the desktop on its own, without a debugging port.
// This flag only changes the recovery UI. It never authorizes attachment.
function updateRestart(os){
 return os.trusted===true&&os.capable===true&&os.running===true&&os.mainCount===1&&os.updateRestart===true;
}
// Keep these snapshots across host and shortcut probes. Re-reading a bare
// PID after an await could authorize removing somebody else's new lock.
async function watchLocks(home,updates=false){
 const activeFile=join(home,'.runtime','active.lock'),ticket=join(home,'boot.pid'),updateFile=join(home,'updates.lock');
 const active=await inspectLease(activeFile),boot=await inspectLease(ticket);
 const update=updates?await inspectLease(updateFile,'update'):null;
 const guard=updates?await inspectLease(updateFile+'.reclaim','update'):null;
 const verify=()=>{
   checkLease(activeFile,active);checkLease(ticket,boot);
   if(updates)checkLease(updateFile+'.reclaim',guard,'update');
   if(updates)checkLease(updateFile,update,'update');
 };
 return {active,boot,update,guard,verify};
}
async function checkInactive(home,updates=false){
 const seen=await watchLocks(home,updates);
 if(seen.active&&alive(seen.active.pid))fail('ADAPTER_RUNNING');
 if(seen.boot&&alive(seen.boot.pid))fail('LAUNCH_BUSY');
 if([seen.update,seen.guard].some(lock=>lock&&alive(lock.pid)))fail('MANAGER_BUSY');
 return seen;
}
async function observe(home,runtime,s,os,links,error){
 const st=await json(join(runtime,'status.json'),{}).catch(()=>({}));
 let pid=0,stale=false,lockError='';
 try{
   const {active,boot,update,guard}=await watchLocks(home,true);
   if(active&&alive(active.pid))pid=active.pid;
   stale=!!(active&&!pid||boot&&!alive(boot.pid)||update&&!alive(update.pid)||guard&&!alive(guard.pid));
 }catch(e){lockError=reason(e)==='LOCK_CHANGED'?'LOCK_CHANGED':'INVALID_LOCK';}
 const report=scrub(st,pid>0&&st.adapterPid===pid&&os.running===true);
 const failure=await json(join(runtime,'switch-error.json'),{}).catch(()=>({}));
 const onlineRecovery=existsSync(join(home,'online','switch.json'));
 const last=onlineRecovery?'UPDATE_RECOVERY':
   failure?.code!=='UPDATE_RECOVERY'&&failure?.state===digest(JSON.stringify(s))&&safeCode(failure.code)||safeCode(s.last);
 const basic={active:s.active,previous:s.previous,pending:s.pending,downloaded:s.downloaded,trial:s.trial,last,node:process.versions.node,
   onlineRecovery,
   safe:existsSync(join(runtime,'SAFE')),stale,lockError,running:!!os.running,capable:!!os.capable,hostVersion:/^[0-9.]{1,30}$/.test(os.version)?os.version:'',
   hostError:safeCode(os.error),integrity:error||'OK',...report};
 const count=x=>Number.isSafeInteger(x)&&x>=0&&x<=10000?x:0;
 const fields={...basic,updateRestart:updateRestart(os)&&!pid&&!basic.safe&&!lockError&&!stale&&!error,
    linksError:safeCode(links.error),found:count(links.found),managed:count(links.managed),missing:count(links.missing),changed:count(links.changed),
    adapted:count(links.adapted),hasRecord:!!links.hasRecord,reuse:!!links.reuse,login:!!links.login,
    pinned:['official','enhanced','both'].includes(links.pinned)?links.pinned:'unknown'};
 return {...fields,diagnostics:JSON.stringify(fields,null,2)};
}
async function resolveCode(home,s){
 try{return {src:join(await verified(home,s,s.active),'src'),error:''}}catch(e){
   const {base}=await json(join(home,'powertools.json'));
   for(const v of [s.previous,base]) if(v && v!==s.active){
     try{return {src:join(await verified(home,s,v),'src'),fallback:v,error:reason(e)}}catch{}
   }
   throw e;
 }
}
async function startAdapter(home,s,runner,retry){
 // unref() only releases the event-loop reference. On Windows an ordinary
 // child also belongs to the launcher's kill-on-close job. The adapter owns
 // its session until the desktop closes, independently of this short-lived CLI.
 // Keep the mapped image outside the roots exchanged by applyFull.
 // Never launch a pre-existing worker without comparing it to the pinned host.
 let exe=process.execPath;
 if(process.platform==='win32'&&windowsPath(exe)===windowsPath(join(home,'runtime','node.exe'))){
   try {exe=await workerImage(home);}
   catch { /* Restricted storage: keep the pinned runtime and cold updates. */ }
 }
 const child=spawn(exe,[runner,'start','--silent',...(retry?['--retry']:[])],{
   cwd:home,stdio:'ignore',windowsHide:true,detached:process.platform==='win32'
 });
 const exited=new Promise(resolve=>{
   child.once('error',()=>resolve(3));child.once('exit',code=>resolve(code??3));
 });
 const rt=join(home,'.runtime');
 for(let n=0;n<500;n++){
   const done=await Promise.race([exited,wait(200).then(()=>null)]);
   if(done!==null) return {exit:done};
   if(await owner(join(rt,'active.lock')).catch(()=>0)!==child.pid) continue;
   const r=await json(join(rt,'status.json'),{}).catch(()=>({}));
   if(r.phase==='mounted'&&r.adapterPid===child.pid&&r.adapter===s.active&&r.connected&&r.ownerVerified){
     if((s.trial||s.testing) && ((await readState(home)).trial||(await readState(home)).testing)) continue;
     child.unref();return {ready:true};
   }
 }
 child.unref();return {timeout:true};
}
// The launcher and the bundled node.exe are locked while they run on Windows.
// Hand off to a byte-identical copy only after cold-start preflight. Its cwd and
// the lifecycle lease stay in the stable home, outside every exchanged path.
async function workerImage(home){
 const store=await folder(join(home,'online'),true);
 const hash=await fileDigest(process.execPath);
 const exe=join(store,'worker-'+hash+'.exe');
 try{await copyFile(process.execPath,exe,constants.COPYFILE_EXCL)}catch(e){if(e.code!=='EEXIST')throw e}
 if(await fileDigest(exe)!==hash)fail('INTEGRITY');
 return exe;
}
async function handoff(home,s){
 const exe=await workerImage(home);
 const child=spawn(exe,[fileURLToPath(import.meta.url),'switch-product',String(process.pid),String(process.ppid),digest(JSON.stringify(s))],
   {cwd:home,stdio:'ignore',windowsHide:true,detached:true});
 await new Promise((ok,bad)=>{child.once('error',bad);child.once('spawn',ok)});
 child.unref();
 return {handedOff:true};
}
const digest=data=>createHash('sha256').update(data).digest('hex');
const windowsPath=p=>win32.toNamespacedPath(p).toLowerCase();
const switchCode=e=>['EBUSY','EPERM','EACCES'].includes(e.code)?'MANAGER_BUSY':reason(e);
async function switchProduct(home,src,args,host,worker=process.execPath,relaunch){
 const [controller,launcher,stateHash]=args;
 if(!/^\d+$/.test(controller)||!/^\d+$/.test(launcher)||!/^[0-9a-f]{64}$/.test(stateHash)||!/^worker-[0-9a-f]{64}\.exe$/i.test(basename(worker))||
   windowsPath(dirname(worker))!==windowsPath(join(home,'online')))fail('BAD_ACTION');
 let diagnosticState=stateHash;
 try{
   diagnosticState=await switchUnderLease(home,src,controller,launcher,stateHash,host);
   if(relaunch)return await relaunch();
   const child=spawn(join(home,'Launcher.exe'),[],{cwd:home,stdio:'ignore',windowsHide:true,detached:true});
   await new Promise((ok,bad)=>{child.once('error',bad);child.once('spawn',ok)});
   child.unref();
   return {switched:true};
 }catch(e){
   // The detached worker has no console. Tie a bounded code to this state
   // without editing either program tree, even during journal recovery.
   const code=existsSync(join(home,'online','switch.json'))?'UPDATE_RECOVERY':switchCode(e);
   try{
     const rt=await folder(join(home,'.runtime'));
     await atomic(join(rt,'switch-error.json'),{state:diagnosticState,code});
   }catch{}
   fail(code);
 }
}
async function switchUnderLease(home,src,controller,launcher,stateHash,host){
 for(let i=0;alive(+controller)||alive(+launcher);i++){
   if(i>=150)fail('MANAGER_BUSY');
   await wait(100);
 }
 const {applyFull,needsSwitch}=await runModule(src,'full-update.mjs');
 return locked(home,async()=>{
   const s=await readState(home);
   if(stateHash!==digest(JSON.stringify(s))||!needsSwitch(s))fail('STATE_CHANGED');
   const rt=await folder(join(home,'.runtime'));
   const lease=await createLease(join(home,'updates.lock'),'update').catch(e=>{
     if(e.code==='EEXIST')fail('MANAGER_BUSY');
     throw e;
   });
   const check=async()=>{
     const os=await host('host');
     if(!os.trusted||!os.capable||os.running!==false)fail('DESKTOP_RUNNING');
     checkLease(lease.file,lease,'update');
     for(const path of ['boot.pid','.runtime/active.lock','.runtime/SAFE','uninstall.pending','backups/links/commit.lock','updates.lock.reclaim'])
       if(await lstat(join(home,path)).catch(skipMissing))fail('MANAGER_BUSY');
   };
   try{
     await applyFull(home,s,check,undefined,undefined,lease);
   }catch(e){
     if(existsSync(join(home,'online','switch.json'))||!s.bundle||!e.invalidBundle)throw e;
     // Cancel only a proven bad download, after verifying the original tree.
     if(digest(JSON.stringify(await readState(home)))!==stateHash)throw e;
     await verified(home,s,s.active);
     const {discardBundle}=await runModule(src,'product-release.mjs');
     const bundle=s.bundle;
     delete s.bundle;s.last='UPDATE_CORRUPT';await writeState(home,s);
     await discardBundle(home,bundle);
   }finally{await releaseLease(lease)}
   await unlink(join(await folder(rt),'switch-error.json')).catch(()=>{});
   return digest(JSON.stringify(await readState(home)));
 });
}

// The installed controller is never a recovery worker. Maintenance and Setup
// pin a separate copy of the controller, Node and its dependencies together.
const entry=fileURLToPath(import.meta.url),workerDir=dirname(entry);
const recoveryWorker=basename(entry)==='recover-online.mjs';
export async function execute(home,cmd,args=[],injected={}){
 if(recoveryWorker||cmd==='recover-online'){
   if(!recoveryWorker||cmd!=='recover-online'||args.length||
      windowsPath(workerDir).startsWith(windowsPath(home)+'\\'))fail('BAD_ACTION');
   const {recoverOnline}=await runModule(workerDir,'full-update.mjs');
   const host=injected.host||((mode)=>ps(workerDir,'windows.ps1',['-Mode',mode]));
   const links=injected.links||((mode)=>ps(workerDir,'shortcuts.ps1',['-Mode',mode,'-HomeDir',home]));
   await recoverOnline(home,host,links,()=>checkInactive(home,true));
   return {recovered:true};
 }
 // A power loss can leave current.json, versions or both unavailable.
 // Do not resolve or run code from either side just to report this state.
 if(await lstat(join(home,'online','switch.json')).catch(skipMissing)){
   if(cmd!=='diagnose')fail('UPDATE_RECOVERY');
   const fields={onlineRecovery:true,last:'UPDATE_RECOVERY',integrity:'UPDATE_RECOVERY'};
   return {...fields,diagnostics:JSON.stringify(fields,null,2)};
 }
 let s=await readState(home);
 if(existsSync(join(home,'uninstall.pending'))&&!['diagnose','repair','uninstall','status','scan','normal'].includes(cmd))fail('UNINSTALL_PENDING');
 const {src,error,fallback}=await resolveCode(home,s);
 const rt=join(home,'.runtime');
 const host=injected.host||((mode)=>ps(src,'windows.ps1',['-Mode',mode]));
 const links=injected.links||((mode)=>ps(src,'shortcuts.ps1',['-Mode',mode,'-HomeDir',home,
   ...(mode==='apply'&&args[0]==='1'?['-Reuse']:[]),...(mode==='apply'&&args[1]==='1'?['-Login']:[])]));
 if(cmd==='switch-product')return switchProduct(home,src,args,host,injected.worker,injected.relaunch);
 if(cmd==='probe')return host('host');
 if(cmd==='scan'||cmd==='legacy')return links(cmd);
 if(cmd!=='status'&&cmd!=='diagnose'&&await switchReserved(home))fail('SWITCH_RECOVERY');
 if(cmd==='normal')return host('normal');
 if(existsSync(join(home,'online','switch.json'))&&cmd!=='diagnose')fail('UPDATE_RECOVERY');
 if(cmd==='migrate')return locked(home,async()=>{
   await checkInactive(home);if(!args[0])fail('NO_SETTINGS');
   return migrate(home,src,args[0]);
 });
 await folder(rt,true);
 if(cmd==='diagnose'){
   const [os,lnk]=await Promise.all([host('host').catch(e=>({error:reason(e)})),links('scan').catch(e=>({error:reason(e)}))]);
   return observe(home,rt,s,os,lnk,error);
 }
 if(['check','download','install','rollback','cancelInstall','status'].includes(cmd)){
   const {desktopAction}=await runModule(src,'lifecycle.mjs');
   const view=await desktopAction({runtime:rt,action:cmd,value:cmd==='download'?safeVersion(args[0]):undefined,
      onProgress:cmd==='download'?injected.onProgress:undefined,
      signal:cmd==='download'?injected.signal:undefined,
      expected:['install','rollback','cancelInstall'].includes(cmd)?safeVersion(args[0]):undefined});
   if(view.status==='error')fail(safeCode(view.error)||'UPDATE_FAILED');
   return view;
 }
 if(['apply','restore','repair','uninstall','safe','enable'].includes(cmd))return locked(home,async()=>{
   if(cmd==='safe'){
     await writeFile(join(rt,'SAFE'),'',{flag:'a'});return {safe:true};
   }
   if(cmd==='apply'||cmd==='restore')return links(cmd);
   const seen=await checkInactive(home,cmd==='repair');
   if(cmd==='uninstall'){
     if(existsSync(join(home,'updates.lock')))fail('MANAGER_BUSY');
     const o=await host('host').catch(e=>({error:reason(e)}));
     if(o.error&&o.error!=='PACKAGE_COUNT')fail(o.error);
     if(o.running)fail('DESKTOP_RUNNING');
     const token=args[0]||'';
     if(!/^[0-9a-f]{32}$/.test(token))fail('INVALID_TOKEN');
     seen.verify();
     const result=await links('restore');
     if(!result.ok||result.changed>0) fail('LINK_CHANGED');
     seen.verify();
     if(seen.boot)await releaseLease(seen.boot,true);
     const pending=join(home,'uninstall.pending'),tmp=pending+'.'+process.pid;
     await writeFile(tmp,token,{flag:'wx'});await rename(tmp,pending);
     return result;
   }
   const info=await host('host');
   if(info.running!==false)fail('DESKTOP_RUNNING');
   seen.verify();
   const state=await readState(home);
   if(cmd==='repair'){
     const l=await links('scan').catch(e=>{if(reason(e)==='LINK_INTERRUPTED')return {error:'LINK_INTERRUPTED'};throw e});
     if(l.error&&l.error!=='LINK_INTERRUPTED')fail(safeCode(l.error)||'LINK_CHANGED');
     if(l.changed>0)fail('LINK_CHANGED');
     seen.verify();
     if(l.hasRecord||l.error==='LINK_INTERRUPTED'||existsSync(join(home,'backups','links','commit.lock')))
       await links('repair').catch(e=>{if(reason(e)!=='NO_LINK_RECORD')throw e});
     seen.verify();
     if(seen.update||seen.guard){
       const {recoverUpdateLease}=await runModule(src,'updates.mjs');
       seen.verify();
       await recoverUpdateLease(home,seen.update,seen.guard);
     }
     if(fallback){
       await verified(home,state,fallback);state.active=fallback;state.previous='';state.trial='';state.pending='';state.downloaded='';state.last='REPAIRED';await writeState(home,state);
     }
     if(state.trial)await undoTrial(home,state,'UNCONFIRMED_BOOT');
     if(state.testing||state.revert){
       const {repairFull}=await runModule(src,'full-update.mjs');
       await repairFull(home,state);
     }
     await unlink(join(home,'uninstall.pending')).catch(skipMissing);
   }
   if(seen.boot)await releaseLease(seen.boot,true);
   if(seen.active)await releaseLease(seen.active,true);
   await unlink(join(rt,'RELOAD')).catch(skipMissing);
   if(cmd==='enable')await unlink(join(rt,'SAFE')).catch(skipMissing);
   return {repaired:true};
 });
 const retry=cmd==='retry';
 if(cmd!=='start'&&!retry)fail('UNKNOWN_COMMAND');
 // Reserve launch across preflight, version selection and confirmation. Never stop the host.
 const ticket=join(home,'boot.pid');
 const plan=await locked(home,async()=>{
   if(existsSync(join(home,'uninstall.pending')))fail('UNINSTALL_PENDING');
   const seen=await watchLocks(home);
   if(seen.boot&&alive(seen.boot.pid)){
     if(retry)fail('LAUNCH_BUSY');
     return {already:true};
   }
   const os=await host('host');
   if(!os.trusted)fail('PACKAGE_UNTRUSTED');
   seen.verify();
   const a=seen.active&&alive(seen.active.pid)?seen.active.pid:0;
   const safe=existsSync(join(rt,'SAFE'));
   // A user may spend minutes in the dialog. Recheck everything under a
   // fresh lease. Never call normal on Retry, even during a shutdown race.
   if(retry){
     if(safe)fail('SAFE_MODE');
     if(!os.capable)fail('UNSUPPORTED_HOST');
     if(a>0)fail('ADAPTER_RUNNING');
     if(os.running===true)return {ordinaryRunning:true,updateRestart:updateRestart(os)};
   }else if(os.running||!os.capable||safe){
     const updated=!safe&&a<=0&&updateRestart(os);
     if(!updated)await host('normal');
     return {ordinary:!os.running||a<=0,already:os.running&&a>0,
       ordinaryRunning:os.running&&a<=0&&os.capable&&!safe,updateRestart:updated};
   }
   if(a>0)fail('ADAPTER_RUNNING');
   if(os.running!==false)fail('DESKTOP_RUNNING');
   if(seen.boot)await releaseLease(seen.boot,true);
   if(seen.active)await releaseLease(seen.active,true);
   s=await readState(home);
   if(fallback){
     await verified(home,s,fallback);s.active=fallback;s.previous='';s.trial='';s.pending='';s.downloaded='';s.last='REPAIRED';await writeState(home,s);
   }
   if(s.bundle?.queued||s.revert||s.testing==='started'){
     if(existsSync(join(home,'online','switch.json')))fail('UPDATE_RECOVERY');
     // Never send a worker into a known busy switch. The lifecycle lease
     // serializes this with repair and the independent updater's stale cleanup.
     const locks=await checkInactive(home,true);
     if(locks.update||locks.guard){
       const {recoverUpdateLease}=await runModule(src,'updates.mjs');
       locks.verify();
       await recoverUpdateLease(home,locks.update,locks.guard);
     }
     if(existsSync(join(home,'backups','links','commit.lock')))await links('unlock');
     return (injected.handoff||handoff)(home,s);
   }
   const mine=await createLease(ticket);
   try{
     s=await selectBoot(home,s);
     return {mine,runner:join(await verified(home,s,s.active),'src','runner.mjs')};
   }catch(e){await releaseLease(mine);throw e}
 });
 if(!plan.runner)return plan;
 try{
   let result;
   try{result=await (injected.startAdapter||startAdapter)(home,s,plan.runner,retry)}catch{result={exit:3}}
   if(result.ready)return {mounted:true};
   if(s.trial&&!result.timeout)await locked(home,async()=>{
     const actual=await readState(home);
     if(actual.trial===s.trial)await undoTrial(home,actual,'BOOT_FAILED');
   });
   fail(result.timeout?'MOUNT_TIMEOUT':s.trial?'BOOT_REVERTED':'MOUNT_FAILED');
 }finally{await releaseLease(plan.mine)}
}
// A single fixed command on the parent's pipe, accepted only during download.
// Keep stdout reserved for the final JSON and stderr free of URLs and content.
function downloadChannel(){
 const stop=new AbortController();
 let next=0,command='';
 const input=process.stdin;
 // .NET Framework can write a UTF-8 preamble when it opens StandardInput.
 const accepted=['CANCEL\n','\xef\xbb\xbfCANCEL\n'];
 function close(){
   input.off('data',receive).pause();
   input.unref?.();
 }
 function receive(chunk){
   if(command.length+chunk.length>10){close();return;}
   command+=chunk.toString('latin1');
   if(accepted.includes(command)){stop.abort();close();}
   else if(!accepted.some(s=>s.startsWith(command)))close();
 }
 if(!input.isTTY)input.on('data',receive);
 return {signal:stop.signal,close,onProgress({received,total}){
   if(stop.signal.aborted||!Number.isSafeInteger(received)||!Number.isSafeInteger(total)||
      received<=0||received>total||total>0x7fffffff)return;
   if(Date.now()<next&&received!==total)return;
   next=Date.now()+250;
   // Retain the original heartbeat for launchers that only extend an idle deadline.
   process.stderr.write('DG_PROGRESS\nDG_PROGRESS '+received+' '+total+'\n');
 }};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 let channel;
 try{
   if(recoveryWorker&&(process.platform!=='win32'||windowsPath(dirname(process.execPath))!==windowsPath(workerDir)))fail('BAD_ACTION');
   if(recoveryWorker&&!process.env.DG_RECOVERY_DIRECTORY)fail('BAD_ACTION');
   if(!recoveryWorker&&process.argv[2]==='download')channel=downloadChannel();
   const result=await execute(recoveryWorker?process.env.DG_RECOVERY_DIRECTORY:base,process.argv[2],process.argv.slice(3),channel);
   console.log(JSON.stringify({ok:true,...result}));
 }catch(e){console.log(JSON.stringify({ok:false,error:reason(e)}));process.exitCode=2}
 finally{channel?.close();}
}

