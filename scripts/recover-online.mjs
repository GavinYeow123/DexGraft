// Run only from a clean trusted checkout, never from one side of an interrupted swap.
import {resolve,join,dirname} from 'node:path';
import {lstat,realpath} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {locked,folder,createLease,releaseLease,checkLease,skipMissing,fail,reason} from '../src/version-store.mjs';
import {recoverInterrupted} from '../src/full-update.mjs';
import {recoverUpdateLease} from '../src/updates.mjs';

try{
 if(process.platform!=='win32'||process.argv.length!==3)fail('EXPECTED_INSTALL_DIRECTORY');
 const home=resolve(process.argv[2]);
 if(await realpath(home)!==home||dirname(home)===home)fail('UNSAFE_DIRECTORY');
 await folder(join(home,'online'));
 await folder(join(home,'.runtime'));
 if(!await lstat(join(home,'online','switch.json')).catch(skipMissing))fail('NO_JOURNAL');
 async function probe(name,args){
   const script=fileURLToPath(new URL('../src/'+name,import.meta.url));
   const {stdout}=await promisify(execFile)(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
     ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,...args],
     {cwd:dirname(script),windowsHide:true,timeout:45000,maxBuffer:65536});
   return JSON.parse(stdout);
 }
 const commit='backups/links/commit.lock';
 async function check(beforeRecovery=false){
   const os=await probe('windows.ps1',['-Mode','host']);
   if(!os.trusted||os.running!==false)fail('DESKTOP_RUNNING');
   for(const file of ['.runtime/active.lock','boot.pid','uninstall.pending',...(beforeRecovery?[]:[commit,'updates.lock.reclaim'])])
     if(await lstat(join(home,file)).catch(skipMissing))fail('MANAGER_BUSY');
 }
 await check(true);
 await locked(home,async()=>{
   await recoverUpdateLease(home);
   const lease=await createLease(join(home,'updates.lock'),'update');
   try{
     if(await lstat(join(home,commit)).catch(skipMissing)){
       const link=await probe('shortcuts.ps1',['-Mode','unlock','-HomeDir',home]).catch(()=>null);
       if(!link?.ok)fail('LINK_BUSY');
     }
     await recoverInterrupted(home,async()=>{await check();checkLease(lease.file,lease,'update')});
   }finally{await releaseLease(lease)}
 });
 console.log('Previous program restored. No application launched.');
}catch(e){console.error('Recovery stopped:',reason(e));process.exitCode=1}
