// Run only from a clean trusted checkout, never from one side of an interrupted swap.
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {fail,reason} from '../src/version-store.mjs';
import {recoverOnline} from '../src/full-update.mjs';

try{
 if(process.platform!=='win32'||process.argv.length!==3)fail('EXPECTED_INSTALL_DIRECTORY');
 const home=resolve(process.argv[2]);
 async function probe(name,args){
   const script=fileURLToPath(new URL('../src/'+name,import.meta.url));
   const {stdout}=await promisify(execFile)(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
     ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,...args],
     {cwd:dirname(script),windowsHide:true,timeout:45000,maxBuffer:65536});
   return JSON.parse(stdout);
 }
 await recoverOnline(home,mode=>probe('windows.ps1',['-Mode',mode]),
   mode=>probe('shortcuts.ps1',['-Mode',mode,'-HomeDir',home]));
 console.log('Previous program restored. No application launched.');
}catch(e){console.error('Recovery stopped:',reason(e));process.exitCode=1}
