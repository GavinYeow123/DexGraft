// Offline Windows worker exercise. Run with Node 24.19 from tests/ in a disposable checkout.
// Never copies a product launcher, runner, OS probe, shortcut handler or user data.
import assert from 'node:assert/strict';
import {join,dirname,basename,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile,writeFile,copyFile,rm,mkdir,mkdtemp,readdir,lstat,realpath} from 'node:fs/promises';
import {createHash,generateKeyPairSync,sign,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import {initialize,readState,writeState,selectBoot,verified} from '../src/version-store.mjs';
const repo=dirname(dirname(fileURLToPath(import.meta.url))),work=dirname(repo);
assert.equal(basename(work),'work');
assert.equal(await realpath(work),work);
assert.equal(process.platform,'win32');
const sha=b=>createHash('sha256').update(b).digest('hex');
const hash=async path=>sha(await readFile(path));
const pinned='3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237';
assert.equal(await hash(process.execPath),pinned);
const dir=await mkdtemp(join(work,'handoff-'));
console.log('Lab',dir);
const env={...process.env,LAB_REPO:repo,CODEX_HOME:dir,CODEX_THREAD_ID:'',NODE_OPTIONS:'',NODE_PATH:'',TEMP:dir,TMP:dir,NODE_USE_ENV_PROXY:'0'};
for(const k of Object.keys(env))if(/TOKEN|SECRET|KEY|PASSWORD/i.test(k))delete env[k];
const run=(file,args,cwd=dir)=>execFileSync(file,args,{cwd,env,encoding:'utf8',windowsHide:true,timeout:60000});
const compiler=join(env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const pub=publicKey.export({type:'spki',format:'pem'});
import {PRODUCT_VERSION as target,VERSION as adapter,NATIVE_BASE as native} from '../src/settings.mjs';
const prod='1.0.0-beta.3';
const files=['runtime/node.exe','bootstrap/controller.mjs','bootstrap/version-store.mjs',
 'licenses/Node-LICENSE.txt','licenses/Node-extra.txt','licenses/agy-powertools-LICENSE.txt',
 'LICENSE','THIRD_PARTY_NOTICES.md','PRIVACY.md','START-HERE.txt','Maintenance.exe','Launcher.exe'];
const prepare=async(root,version,nativeVersion)=>{
  const src=join(root,'versions',adapter,'src');
  for(const folder of ['bootstrap','runtime','licenses',src])await mkdir(folder===src?src:join(root,folder),{recursive:true});
  await copyFile(process.execPath,join(root,'runtime','node.exe'));
  await copyFile(join(repo,'bootstrap','controller.mjs'),join(root,'bootstrap','controller.mjs'));
  await copyFile(join(repo,'src','version-store.mjs'),join(root,'bootstrap','version-store.mjs'));
  for(const f of ['version-store','product-release','full-update','updates','update-package','update-network','network-env'])
    await copyFile(join(repo,'src',f+'.mjs'),join(src,f+'.mjs'));
  for(const f of ['runner.mjs','bridge.mjs','lifecycle.mjs'])await writeFile(join(src,f),"throw Error('NO_REAL_SERVICE');\n");
  await writeFile(join(src,'shortcuts.ps1'),"throw 'NO_SHORTCUTS'\n");
  await writeFile(join(src,'windows.ps1'),[
    'param([string]$Mode)',
    'if($Mode -ne "host"){ throw "NO_REAL_PROBES" }',
    '[IO.File]::AppendAllText((Join-Path (Get-Location) "probes.log"), "host" + [Environment]::NewLine)',
    'Write-Output \'{"ok":true,"trusted":true,"capable":true,"running":false}\''
  ].join('\n'));
  await writeFile(join(src,'settings.mjs'),"export const VERSION = '"+adapter+"';\nexport const PRODUCT_VERSION = '"+version+"';\nexport const NATIVE_BASE = '"+nativeVersion+"';\n");
  await writeFile(join(src,'release-source.mjs'),'export const RELEASE={publicKey:'+JSON.stringify(pub)+'};\n');
  for(const f of files.slice(3,-2))await writeFile(join(root,f),'FIXTURE '+version+' '+f);
  const source=join(dir,version+'.cs');
  await writeFile(source,[
   'using System;using System.IO;using System.Diagnostics;class Lab {',
   'public static int Main(string[] args){',
   'if(!File.Exists("test-only.flag"))return 89;',
   'if(args.Length==0){File.AppendAllText("simulated-start.log","'+version+' "+Process.GetCurrentProcess().Id+"\\n");return 0;}',
   'if(args.Length!=1||args[0]!="--lab-start")return 91;',
   'var cfg=new ProcessStartInfo(Path.GetFullPath("runtime/node.exe"),"bootstrap/controller.mjs start"){CreateNoWindow=true,UseShellExecute=false,RedirectStandardOutput=true};',
   'using(var p=Process.Start(cfg)){var msg=p.StandardOutput.ReadToEnd();p.WaitForExit();Console.WriteLine(msg);return p.ExitCode;}',
   '}}'
  ].join('\n'));
  run(compiler,['/nologo','/target:exe','/platform:x64','/out:'+join(root,'Launcher.exe'),source]);
  await copyFile(join(root,'Launcher.exe'),join(root,'Maintenance.exe'));
  await initialize(root,adapter,nativeVersion);
  return hash(join(root,'Launcher.exe'));
};
const destination=join(dir,'target');
const newHash=await prepare(destination,target,native);
const zipPath=join(dir,'fixture.zip'),exePath=join(dir,'fixture-setup.exe');
await writeFile(join(dir,'zip.ps1'),[
 '$ErrorActionPreference="Stop"',
 '. (Join-Path $env:LAB_REPO "scripts/native-build.ps1")',
 'New-DexGraftArchive -Directory "$PSScriptRoot\\target" -Destination "$PSScriptRoot\\fixture.zip"'
].join('\n'));
run('pwsh.exe',['-NoProfile','-File',join(dir,'zip.ps1')]);
run(compiler,['/nologo','/target:exe','/platform:x64','/resource:'+zipPath+',bundle','/out:'+exePath,join(dir,target+'.cs')]);
const zip=await readFile(zipPath),setup=await readFile(exePath);
const asset=(name,b)=>({name,bytes:b.length,sha256:sha(b)});
const baseHash=sha((await Promise.all([...files].sort().map(async f=>f+' '+await hash(join(destination,f))+'\n'))).join(''));
const raw=Buffer.from(JSON.stringify({schema:1,product:'DexGraft/windows-x64',version:target,adapter,native,baseHash,
 setup:asset('DexGraft-'+target+'-Setup-x64.exe',setup),portable:asset('DexGraft-'+target+'-Portable-x64.zip',zip),
 incremental:asset('powertools-'+adapter+'-win-x64.ptgz',Buffer.from('not used'))}));
const size=Buffer.alloc(4);size.writeUInt32LE(raw.length);
const sig=sign(null,raw,privateKey);
const text=async path=>(await readFile(path,'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e}));
for(const form of ['portable','setup']){
 const home=join(dir,form),store=join(home,'online'),id=randomUUID();
 const oldHash=await prepare(home,prod,'0.15.0.9');
 assert.notEqual(oldHash,newHash);
 await mkdir(store);
 await mkdir(join(home,'.runtime'));
 await writeFile(join(home,'.runtime','privacy.json'),'FIXTURE '+id);
 await writeFile(join(home,'test-only.flag'),id);
 if(form==='setup')await writeFile(join(home,'installed.flag'),adapter);
 await writeFile(join(store,id+'.pkg'),Buffer.concat([size,raw,sig,form==='setup'?setup:zip]));
 const current=await readState(home);
 current.bundle={form,version:target,id,queued:true};
 await writeState(home,current);
 async function runCold(before,after,expected,n){
   const launcher=join(home,'Launcher.exe');
   assert.equal(await hash(launcher),before);
   assert.equal(await hash(join(home,'Maintenance.exe')),before);
   assert.equal(await hash(join(home,'runtime','node.exe')),pinned);
   assert.deepEqual(JSON.parse(run(launcher,['--lab-start'],home)),{ok:true,handedOff:true});
   let records;
   for(let i=0;i<1400;i++){
     records=(await text(join(home,'simulated-start.log'))).trim().split('\n').filter(Boolean);
     if(records.length>=n)break;
     await wait(100);
   }
   const state=await readState(home);
   console.log(form,'detached worker',n,'state',state.last,'launches',records,'store',await readdir(store));
   assert.equal(records.length,n);
   assert.equal(records.at(-1).split(' ')[0],expected);
   assert.equal(await hash(launcher),after);
   assert.equal(await hash(join(home,'Maintenance.exe')),after);
   assert.equal(await text(join(home,'.runtime','privacy.json')),'FIXTURE '+id);
   assert.equal(await text(join(home,'installed.flag')),form==='setup'?adapter:'');
   assert.equal((await text(join(home,'probes.log'))).trim().split(/\r?\n/).length>=n*3,true);
   assert.equal(await hash(join(store,'worker-'+pinned+'.exe')),pinned);
   for(const path of ['online/switch.json','boot.pid','updates.lock','lifecycle.lock']){
     assert.equal(await lstat(join(home,path)).catch(e=>e.code),'ENOENT');
   }
   await verified(home,state,state.active);
   return state;
 }
 const trial=await runCold(oldHash,newHash,target,1);
 assert.equal(trial.restore.version,prod);
 assert.equal(trial.testing,'ready');
 const unconfirmed=await selectBoot(home,trial);
 assert.equal(unconfirmed.testing,'started');
 const reverted=await runCold(newHash,oldHash,prod,2);
 assert.equal(reverted.last,'BOOT_REVERTED');
 assert.equal(reverted.held,target,'the reverted version is held after the detached cold switch');
 assert(!reverted.restore&&!reverted.testing&&!reverted.revert&&!reverted.bundle);
}
console.log('PASS independent cold-start worker, signed portable + embedded setup, simulated relaunch, failed-boot rollback, privacy + flags + leases');

await rm(dir,{recursive:true,maxRetries:5});
