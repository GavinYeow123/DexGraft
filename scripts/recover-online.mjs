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
 async function check(){
   const script=fileURLToPath(new URL('../src/windows.ps1',import.meta.url));
   const {stdout}=await promisify(execFile)(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
     ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-Mode','host'],
     {cwd:dirname(script),windowsHide:true,timeout:45000,maxBuffer:65536});
   const os=JSON.parse(stdout);
   if(!os.trusted||os.running!==false)fail('DESKTOP_RUNNING');
   for(const file of ['.runtime/active.lock','boot.pid','updates.lock.reclaim','backups/links/commit.lock','uninstall.pending'])
     if(await lstat(join(home,file)).catch(skipMissing))fail('MANAGER_BUSY');
 }
 await check();
 await locked(home,async()=>{
   await recoverUpdateLease(home);
   const lease=await createLease(join(home,'updates.lock'),'update');
   try{
     await recoverInterrupted(home,async()=>{await check();checkLease(lease.file,lease,'update')});
   }finally{await releaseLease(lease)}
 });
 console.log('Previous program restored. No application launched.');
}catch(e){console.error('Recovery stopped:',reason(e));process.exitCode=1}
