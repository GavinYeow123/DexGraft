// Exercise the real release files with ephemeral signing keys. No host or network access.
import {generateKeyPairSync} from 'node:crypto';
import {mkdtemp,readFile,writeFile,cp,rm,mkdir,unlink,open,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {realpath} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {createSourceArchive} from './source-archive.mjs';
import {assemble} from '../scripts/publish.mjs';
import {spawnSync} from 'node:child_process';
import {applyFull,recoverInterrupted} from '../src/full-update.mjs';
import {readState,writeState,treeHash,selectBoot,finishBoot,locked,fileDigest} from '../src/version-store.mjs';

import {VERSION,PRODUCT_VERSION} from '../src/settings.mjs';
import {payloadPath} from '../src/product-release.mjs';

const build=resolve(process.argv[2]);
const {execute}=await import(pathToFileURL(join(build,'portable','bootstrap','controller.mjs')));
const dir=await mkdtemp(join(await realpath(tmpdir()),'dg-bundle-'));
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const tag='v'+PRODUCT_VERSION;
const prefix='DexGraft-'+PRODUCT_VERSION;
const old='0.0.1';

// Compile only the production pinning and process helpers. Never include
// a real desktop probe, installation handler, entry point or activation API.
async function nativeRecovery(home,form){
 const src=name=>readFile(new URL('../native/'+name+'.cs',import.meta.url),'utf8');
 const program=await src('Program'),install=await src('Install'),online=await src('Online');
 const worker=online.slice(online.indexOf(' static string Sha('),online.indexOf(' internal static Data RecoverOnline('));
 assert.match(worker,/RunOnlineWorker/);
 const method=(source,name)=>{
   const code=source.match(new RegExp('^ (?:public |internal )?static \\w+ '+name+'\\([^\\n]+\\{.*?^ \\}','ms'))?.[0];
   assert.ok(code,name);
   return code;
 };
 const tools=['Quote','Plain','ProcessInfo','ReadChild'].map(name=>method(program,name));
 tools.push(method(install,'OnlinePending'));
 const zip=join(build,prefix+'-Portable-x64.zip'),node=join(build,'portable','runtime','node.exe');
 const lab=join(dir,'native-'+form),test=join(lab,'Recovery.cs'),exe=join(lab,'Recovery.exe');
 await mkdir(lab);
 const harness=`using System; using System.IO; using System.Text; using System.Diagnostics; using System.IO.Compression;
 using System.Security.Cryptography; using System.Collections.Generic; using System.Web.Script.Serialization;
 using Data=System.Collections.Generic.Dictionary<string,object>;
 static class Build {
   public const string NodeHash="${await fileDigest(node)}",BundleHash="${await fileDigest(zip)}";
 }
 static class App {
   static string Get(this Data d,string key){object v;return d!=null&&d.TryGetValue(key,out v)?v.ToString():"";}
   static bool Yes(this Data d,string key){return Get(d,key)=="True";}
   static bool Match(string name,string pattern){return System.Text.RegularExpressions.Regex.IsMatch(name,"^"+pattern+"$");}
   static void Guard(string p){
     if(!Path.GetFullPath(p).StartsWith(Directory.GetCurrentDirectory()+"\\\\",StringComparison.OrdinalIgnoreCase))throw new Exception("LAB_SCOPE");
   }
   ${tools.join('\n')}
   ${worker}
   public static void Main(){
     var p=Path.Combine(Directory.GetCurrentDirectory(),"隔离 ${form}").ToLowerInvariant();
     if(!OnlinePending(p)||!RunOnlineWorker(p).Yes("recovered")||OnlinePending(p))throw new Exception("NOT_RECOVERED");
     Console.WriteLine("OK");
   }
 }`;
 assert.doesNotMatch(harness,/GetFolderPath|Registry|Application\.Run|Activation/);
 await writeFile(test,'\ufeff'+harness);
 const resources=[];
 if(form==='setup')resources.push('/define:SETUP','/resource:'+zip+',bundle');
 for(const name of ['recover-online.mjs','version-store.mjs','full-update.mjs','updates.mjs','update-package.mjs',
   'product-release.mjs','release-source.mjs','update-network.mjs','network-env.mjs','settings.mjs','windows.ps1','shortcuts.ps1']){
   const file=name.endsWith('.ps1')?join(lab,name):fileURLToPath(new URL(name==='recover-online.mjs'?
     '../bootstrap/controller.mjs':'../src/'+name,import.meta.url));
   if(name==='windows.ps1')await writeFile(file,`param($Mode)
     if($Mode -ne 'host'){exit 2}
     '{"trusted":true,"running":false}'`);
   if(name==='shortcuts.ps1')await writeFile(file,"throw 'NO_SHORTCUT_ACCESS'");
   resources.push('/resource:'+file+',recovery.'+name);
 }
 const run=(file,args)=>{
   const result=spawnSync(file,args,{cwd:dir,windowsHide:true,timeout:60000,encoding:'utf8',
     env:{...process.env,TEMP:lab,TMP:lab,USERPROFILE:lab,LOCALAPPDATA:lab,APPDATA:lab,CODEX_HOME:lab}});
   assert.ifError(result.error);
   assert.equal(result.status,0,result.stdout+result.stderr);
   return result.stdout.trim();
 };
 run(join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe'),
   ['/nologo','/target:exe','/platform:x64','/r:System.IO.Compression.dll','/r:System.Web.Extensions.dll',
    '/out:'+exe,...resources,test]);
 assert.equal(run(exe,[]),'OK');
 assert.ok(!(await readdir(lab)).some(name=>name.startsWith('dg-recover-')));
}
try{
 const sourceZip=join(dir,prefix+'-Source.zip');
 await createSourceArchive(sourceZip);
 const assets=await assemble({build,sourceZip,privateKey,tag},publicKey);
 const release={tag_name:tag,draft:false,prerelease:tag.includes('-'),body:'fixture',
   assets:[...assets].map(([name,b])=>({name,size:b.length,state:'uploaded'}))};
 for(const form of ['setup','portable']){
   const home=join(dir,'隔离 '+form),runtime=join(home,'.runtime');
   await cp(join(build,'portable'),home,{recursive:true});
   await mkdir(runtime);
   if(form==='setup')await writeFile(join(home,'installed.flag'),'0.15.0');
   for(const file of ['settings.json','privacy.json','overview-cache.json'])
     await writeFile(join(runtime,file),'fixture only');
   const version=join(home,'versions',VERSION),settings=join(version,'src','settings.mjs');
   await writeFile(settings,(await readFile(settings,'utf8')).replace(PRODUCT_VERSION,old));
   const before=await readState(home);
   before.hashes[VERSION]=await treeHash(version,VERSION);await writeState(home,before);
   const {perform}=await import(pathToFileURL(join(version,'src','lifecycle.mjs')));
   const fetched=[];
   const source={repo:'fixture/only',publicKey,product:true,fetcher:async url=>{
     fetched.push(url);
     if(url.includes('/releases?'))return Response.json([release]);
     if(url.endsWith('/latest'))return release.prerelease?new Response(null,{status:404}):Response.json(release);
     return new Response(assets.get(url.split('/').pop()));
   }};
   const act=(action,value)=>perform({runtime,source,action,value});
   await act('channel','beta');
   const view=await act('check');
   assert.equal(view.current,old);
   assert.equal(view.latest,PRODUCT_VERSION);
   assert.equal(view.kind,'full');
   assert.equal(view.distribution,form);
   const lock=join(runtime,'active.lock');
   await writeFile(lock,String(process.pid));
   const down=await act('download',PRODUCT_VERSION);
   assert.equal(down.downloaded,PRODUCT_VERSION,down.error);
   assert.ok(fetched.at(-1).endsWith(form==='setup'?'Setup-x64.exe':'Portable-x64.zip'));
   const queue=await perform({runtime,source,action:'install',expected:down.downloaded});
   assert.equal(queue.pending,PRODUCT_VERSION);
   const probes={host:async()=>({trusted:true,capable:true,running:true}),handoff:()=>{throw Error('LIVE_HANDOFF')}};
   await execute(home,'start',[],probes);
   assert.equal(await readFile(lock,'utf8'),String(process.pid));
   assert.equal((await readState(home)).active,VERSION);
   await unlink(lock);
   probes.host=async()=>({trusted:true,capable:true,running:false});
   probes.handoff=async()=>({simulated:true});
   assert.equal((await execute(home,'start',[],probes)).simulated,true);
   const apply=(hook)=>locked(home,async()=>applyFull(home,await readState(home),async()=>{},publicKey,hook));
   if(form==='setup'){
     const pkg=payloadPath(home,(await readState(home)).bundle.id);
     const original=await fileDigest(pkg,180*1024*1024+8260);
     async function toggle(){
       const handle=await open(pkg,'r+'),byte=Buffer.alloc(1);
       try{
         const pos=(await handle.stat()).size-1;
         assert.equal((await handle.read(byte,0,1,pos)).bytesRead,1);
         byte[0]^=1;
         assert.equal((await handle.write(byte,0,1,pos)).bytesWritten,1);
       }finally{await handle.close()}
     }
     await toggle();
     await assert.rejects(apply(),/UPDATE_DIGEST/);
     await toggle();
     await assert.rejects(apply(n=>{
       if(n==='versions')throw Object.assign(Error('Temporary file contention'),{code:'EBUSY'});
     }),{code:'EBUSY'});
     assert.equal((await readState(home)).bundle.queued,true);
     assert.equal(await fileDigest(pkg,180*1024*1024+8260),original);
     assert.equal(await treeHash(version,VERSION),before.hashes[VERSION]);
   }
   assert.equal(await apply(),PRODUCT_VERSION);
   const boot=await selectBoot(home,await readState(home));
   assert.equal(boot.testing,'started');
   if(form==='setup'){
     await finishBoot(home,VERSION);
     const current=await import(pathToFileURL(join(version,'src','lifecycle.mjs'))+'?current');
     const rollback=await current.perform({runtime,source,action:'rollback',expected:old});
     assert.equal(rollback.pending,old);
   }
   {
     // Simulate power loss during a rollback, including a missing versions tree.
     const module=new URL('../src/full-update.mjs',import.meta.url);
     const store=new URL('../src/version-store.mjs',import.meta.url);
     const interrupt=(boundary='versions')=>spawnSync(process.execPath,['--input-type=module','-e',
       'import {applyFull} from '+JSON.stringify(module.href)+';import {readState} from '+JSON.stringify(store.href)+
       ';const h=process.argv[1];await applyFull(h,await readState(h),async()=>{},undefined,n=>{if(n===process.argv[2])process.exit(77)})',home,boundary],
       {windowsHide:true,timeout:60000});
     const crash=interrupt();
     assert.equal(crash.status,77,crash.stderr?.toString());
     assert.equal((await execute(home,'diagnose')).onlineRecovery,true);
     await assert.rejects(recoverInterrupted(home,async()=>{throw Error('LIVE')}),/LIVE/);
     assert.equal(await recoverInterrupted(home,async()=>{}),PRODUCT_VERSION);
     if(form==='portable'){
       // The detached cold-start worker survives the missing runtime root.
       const bin=join(home,'runtime','node.exe');
       await cp(bin,join(home,'online','worker-'+await fileDigest(bin)+'.exe'));
     }
     assert.equal(interrupt('Launcher.exe').status,77);
     // Crash the recovery itself between two reverse moves, leaving both
     // leases and the transaction in place. Instrument only this child.
     const gap=form==='portable'?'runtime':'versions';
     const retry=spawnSync(process.execPath,['--input-type=module','-e',`
       import {promises as fs} from 'node:fs';
       import {join} from 'node:path';
       import {syncBuiltinESMExports} from 'node:module';
       const [home,gap]=process.argv.slice(1);
       const rename=fs.rename;
       fs.rename=async(from,to)=>{
         await rename(from,to);
         if(from===join(home,gap))process.exit(78);
       };
       syncBuiltinESMExports();
       const {recoverOnline}=await import(${JSON.stringify(module.href)});
       await recoverOnline(home,async()=>({trusted:true,running:false}),async()=>{throw Error('NO_LINKS')});
     `,home,gap],{windowsHide:true,timeout:60000});
     assert.equal(retry.status,78,retry.stderr?.toString());
     const pending=await readdir(home);
     assert.ok(!pending.includes(gap)&&pending.includes('lifecycle.lock')&&pending.includes('updates.lock'));
     assert.equal((await execute(home,'diagnose')).onlineRecovery,true);
     await nativeRecovery(home,form);
     assert.ok(!(await readdir(home)).some(n=>['lifecycle.lock','updates.lock'].includes(n)));
     assert.equal((await readState(home)).active,VERSION);
     console.log('PASS',form,'interrupted recovery resumed by native worker with missing',gap,'and stale leases');
   }
   await execute(home,'repair',[],{...probes,links:async()=>({ok:true,changed:0})});
   const repaired=await readState(home);
   assert.equal(repaired.last,'ROLLBACK_PENDING');
   assert.equal(form==='setup'?repaired.revert:repaired.testing,form==='setup'?true:'started');
   assert.equal(await apply(),old);
   assert.equal(await treeHash(version,VERSION),before.hashes[VERSION]);
   for(const file of ['settings.json','privacy.json','overview-cache.json'])
     assert.equal(await readFile(join(runtime,file),'utf8'),'fixture only');
   console.log('PASS',form,'cold full upgrade, data preservation,',form==='setup'?'tamper, interrupted exchange and manual rollback':'unconfirmed boot auto-revert');
 }
}finally{await rm(dir,{recursive:true,force:true,maxRetries:4})}
