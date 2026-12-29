// Exercise the real release files with ephemeral signing keys. No host or network access.
import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdtemp,readFile,writeFile,cp,rm,mkdir,unlink,open,readdir,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {realpath} from 'node:fs/promises';
import {join,resolve,relative,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {createSourceArchive} from './source-archive.mjs';
import {assemble} from '../scripts/publish.mjs';
import {legacyMoneyFixture} from '../scripts/audit-release.mjs';
import {releaseDocuments} from '../scripts/distribution-docs.mjs';
import {spawnSync} from 'node:child_process';
import {applyFull,extractProgram,recoverInterrupted} from '../src/full-update.mjs';
import {perform as currentAction} from '../src/lifecycle.mjs';
import {initialize,readState,writeState,treeHash,selectBoot,finishBoot,locked,fileDigest} from '../src/version-store.mjs';

import {VERSION,PRODUCT_VERSION,NATIVE_BASE} from '../src/settings.mjs';
import {digest,packageName as deltaName,compareVersions} from '../src/update-package.mjs';
import {payloadPath} from '../src/product-release.mjs';
import {deliveryPlates,originalPlates,plateFile,plateName} from '../src/keke-assets.mjs';
import {parseIndex} from '../src/adapter-bundles.mjs';
import {onlineDigest,reuseOnline} from '../scripts/ci-evidence.mjs';
import {queue,sequential} from '../scripts/review-schedule.mjs';
import {historyPlan} from '../scripts/review-policy.mjs';
import {appendFile} from 'node:fs/promises';

const build=resolve(process.argv[2]);
// Explicit CI modes never apply to pinned local review inputs.
const flag=process.argv.length===4?process.argv[3]:'';
const record=flag==='--ci-matrix',tagCheck=flag.startsWith('--tag-proof=');
const forms=fn=>queue(['setup','portable'],fn,sequential()?1:2);
const {execute}=await import(pathToFileURL(join(build,'portable','bootstrap','controller.mjs')));
const dir=await mkdtemp(join(await realpath(tmpdir()),'dg-bundle-'));
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const tag='v'+PRODUCT_VERSION;
const prefix='DexGraft-'+PRODUCT_VERSION;
const old='0.0.1';

// Optional pinned ZIPs in the independently asserted predecessor order below.
// A dash requests a synthetic predecessor for just the omitted ZIP.
const history=JSON.parse(await readFile(new URL('../scripts/review-history.json',import.meta.url),'utf8'));
const matrix=historyPlan(history);
const pinned=process.argv[3]==='--pinned-plan';
if(pinned){
  assert.equal(process.argv.length,4+matrix.online.length,'Wrong pinned predecessor count');
  assert(process.argv.slice(4).every(path=>path&&path!=='-'),'Real historical archives required');
}
const predecessors=history.filter(row=>row.online).map(row=>({
 id:row.id,version:row.version.slice(1),native:row.native,adapter:row.adapter,
 archive:row.archiveSha256,baseHash:row.baseHash
}));
assert.deepEqual(predecessors.map(p=>[p.version,p.native,p.adapter]),[
 ['1.0.0-beta.3','0.15.0.9','0.15.0'],
 ['1.0.0-beta.5','0.15.0.11','0.15.0'],
 ['1.0.0','0.15.0.12','0.15.0'],
 ['1.1.0','0.15.0.13','0.16.0'],
 ['1.2.0','0.15.0.14','0.17.0'],
 ['1.3.0','0.15.0.15','0.18.0'],
 ['1.3.1','0.15.0.16','0.18.1'],
 ['1.4.0','0.15.0.17','0.19.0'],
 ['1.4.1','0.15.0.18','0.19.1'],
 ['1.5.0','0.15.0.19','0.20.0'],
 ['1.5.1','0.15.0.20','0.20.1'],
 ['1.5.2','0.15.0.21','0.20.2'],
 ['1.5.3','0.15.0.22','0.20.3'],
 ['1.5.4','0.15.0.22','0.20.4'],
 ['1.5.5','0.15.0.22','0.20.5'],
 ['1.6.0','0.15.0.23','0.21.0'],
 ['1.6.1','0.15.0.23','0.21.1'],
 ['1.6.2','0.15.0.24','0.21.2'],
 ['1.7.0','0.15.0.24','0.22.0'],
 ['1.7.1','0.15.0.24','0.22.1'],
 ['1.7.2','0.15.0.24','0.22.2'],
 ['1.7.3','0.15.0.24','0.22.3'],
 ['1.7.4','0.15.0.24','0.22.4'],
 ['1.7.5','0.15.0.24','0.22.5'],
 ['1.8.0','0.15.0.25','0.23.0'],
 ['1.8.1','0.15.0.26','0.23.1'],
 ['1.9.0','0.15.0.27','0.24.0'],
 ['1.10.0','0.15.0.28','0.25.0'],
 ['1.11.0','0.15.0.28','0.26.0'],
 ['1.12.0','0.15.0.28','0.27.0'],
 ['1.12.1','0.15.0.28','0.27.1'],
 ['1.13.0','0.15.0.29','0.28.0'],
 ['1.14.0','0.15.0.29','0.29.0'],
 ['1.15.0','0.15.0.29','0.30.0'],
 ['1.15.1','0.15.0.29','0.30.1']
]);
// Keep the actual v1.10.0 shell, bootstrap, base marker and old adapter. Only
// the active adapter and the signed update's generated notice come from v1.12.1.
async function activateHistoricalAdapter(home,base,prior,zip){
 const store=await import(pathToFileURL(join(home,'bootstrap','version-store.mjs')));
 const donor=await mkdtemp(join(dir,'adapter-'));
 await extractProgram(donor,{zip,m:prior});
 const staging=join(home,'staging');
 await mkdir(staging);
 const stage=await mkdtemp(join(staging,'update-'));
 await cp(join(donor,'versions',prior.adapter,'src'),join(stage,'src'),{recursive:true});
 const {comments}=await releaseDocuments(donor);
 await writeFile(join(stage,'src','distribution-notices.mjs'),comments,{flag:'wx'});
 // Independently pinned from the signed v1.12.1 Code archive + ten WebPs.
 const signedTree='af98f215887b1af7c7a7863d9723cb5d16fbe4bf8ab3d41ee150c4699a10f6b7';
 assert.equal(await store.treeHash(stage,prior.adapter),signedTree);
 await store.locked(home,async()=>{
   const s=await store.readState(home);
   assert.equal(s.active,base.adapter);
   await store.importStage(home,s,stage,prior.adapter);
   await store.queueVersion(home,s,'install');
   const trial=await store.selectBoot(home,s);
   assert.equal(trial.trial,prior.adapter);
   assert.equal(trial.previous,base.adapter);
 });
 await store.finishBoot(home,prior.adapter);
 const original=await store.readState(home);
 const mutable=new Set(['current.json','.runtime','staging','updates.json','online']);
 async function files(){
   const hashes=new Map();
   for(const item of await readdir(home,{recursive:true,withFileTypes:true})){
     const path=join(item.parentPath,item.name),name=relative(home,path);
     if(mutable.has(name.split(sep)[0])||item.isDirectory())continue;
     assert(item.isFile(),name);
     hashes.set(name,await fileDigest(path));
   }
   return hashes;
 }
 const before=await files();
 async function verify(){
   const s=await store.readState(home);
   assert.equal(s.active,prior.adapter);
   assert.equal(s.previous,base.adapter);
   assert.equal(s.last,'BOOT_OK');
   assert.equal(s.trial,'');
   assert.deepEqual(s.hashes,original.hashes);
   assert.equal(s.hashes[prior.adapter],signedTree);
   assert.equal(JSON.parse(await readFile(join(home,'powertools.json'))).base,base.adapter);
   for(const v of [s.active,s.previous])await store.verified(home,s,v);
   assert.deepEqual(await files(),before,'native image and both adapter trees must survive offline rollback');
 }
 await verify();
 return verify;
}
async function checkUpgrade(form,release,assets,prior,zip,suffix='',shell){
 const home=join(dir,prior.version+'-'+form+suffix),runtime=join(home,'.runtime');
 const manifest=JSON.parse(assets.get('dexgraft-release.json'));
 const delta=prior.native===NATIVE_BASE && compareVersions(VERSION,prior.adapter)>0;
 const bundled=delta&&manifest.incremental.format===2;
 const index=bundled?parseIndex(assets.get(deltaName(VERSION)),{version:PRODUCT_VERSION,adapter:VERSION,native:NATIVE_BASE}):null;
 const changedFeature=prior.changeFeature&&index.groups.find(group=>group.kind==='feature');
 const version=join(home,'versions',prior.adapter),src=join(version,'src');
 const marker=join(home,'powertools.json');
 if(zip){
   await mkdir(home);
   await extractProgram(home,shell??{zip,m:prior});
 }else{
   // CI has no historical binaries. Model the old adapter directory and its
   // markers as well as the product so a version-folder change is exercised.
   const root=join(build,'portable');
   await cp(root,home,{recursive:true,filter:path=>path!==join(root,'current.json')&&path!==join(root,'powertools.json')});
   if(prior.adapter!==VERSION)await rename(join(home,'versions',VERSION),version);
   for(const file of ['settings.mjs','update-package.mjs']){
     const path=join(src,file);
     const text=(await readFile(path,'utf8')).replace(NATIVE_BASE,prior.native);
     await writeFile(path,file==='settings.mjs'?text.replace(PRODUCT_VERSION,prior.version)
       .replace("'"+VERSION+"'","'"+prior.adapter+"'"):text);
   }
   if(prior.changeFeature){
     assert.ok(changedFeature,'fixture requires a real feature group');
     const file=join(version,changedFeature.files[0].name);
     await writeFile(file,'\n',{flag:'a'});
   }
   await initialize(home,prior.adapter,prior.native);
 }
 await mkdir(runtime);
 const preserved=join(runtime,'privacy.json');
 const privacy=adapter=>import(pathToFileURL(join(home,'versions',adapter,'src','privacy.mjs')));
 const optOut={reviewed:true,language:'en',history:false,content:false,pricing:false,retention:'memory'};
 if(shell){
   const original=await privacy(shell.m.adapter);
   await original.savePrivacy(runtime,optOut,original.undecided);
   await writeFile(join(runtime,'privacy.initialized'),'',{flag:'wx'});
 }else await writeFile(preserved,'synthetic policy');
 const policyBytes=await readFile(preserved);
 async function checkPrivacy(adapter){
   assert.deepEqual(await readFile(preserved),policyBytes);
   if(shell){
     assert.deepEqual(await (await privacy(adapter)).readPrivacy(runtime),optOut);
     assert.equal((await readFile(join(runtime,'privacy.initialized'))).length,0);
   }
 }
 if(form==='setup')await writeFile(join(home,'installed.flag'),'0.15.0');
 const verifyMixed=shell&&await activateHistoricalAdapter(home,shell.m,prior,zip);
 if(shell)await checkPrivacy(prior.adapter);
 const previousHash=await treeHash(version,prior.adapter);
 assert.equal((await readState(home)).hashes[prior.adapter],previousHash);
 assert.equal(JSON.parse(await readFile(marker,'utf8')).native,prior.native);
 // Exercise the old reader and installer with a local transport. No archived
 // executable, launcher, host probe, or shortcut handler runs in this test.
 const {perform}=await import(pathToFileURL(join(src,'lifecycle.mjs')));
 const {applyFull:upgrade}=await import(pathToFileURL(join(src,'full-update.mjs')));
 const reader=await import(pathToFileURL(join(src,'product-release.mjs')));
 const hasParts=reader.componentProtocol===1;
 const prefs=zip?await legacyMoneyFixture(home,form,prior.version):null;
 // Keep the original EXE/ZIP fixtures and exercise both modern package paths.
 if(!zip&&!prior.components)release={...release,assets:release.assets.filter(a=>
   ![prefix+'-Native.bin',prefix+'-Runtime.bin'].includes(a.name))};
 const requests=[],invalid=Buffer.from(assets.get('dexgraft-release.sig'));
 invalid[0]^=1;
 let corrupt=true;
 const prerelease=prior.version.includes('-');
 const source={repo:'fixture/only',publicKey,product:true,fetcher:async url=>{
   requests.push(url);
   if(url.endsWith('/latest'))return release.prerelease?new Response(null,{status:404}):Response.json(release);
   if(url.endsWith('/releases?per_page=100'))return Response.json([
     {tag_name:'v'+prior.version,draft:false,prerelease},release]);
   const name=url.split('/').pop();
   assert.ok(assets.has(name));
   return new Response(corrupt&&name==='dexgraft-release.sig'?invalid:assets.get(name));
 }};
 const act=(action,value)=>perform({runtime,source,action,value});
 const preferred=prerelease||release.prerelease?'beta':'stable';
 assert.equal((await act('status')).channel,prerelease?'beta':'stable');
 if(!prerelease&&release.prerelease)await act('channel','beta');
 assert.equal((await act('check')).error,'UPDATE_SIGNATURE');
 assert.equal((await readState(home)).bundle,undefined);
 assert.equal(requests.length,3);
 corrupt=false;
 const components=!!(hasParts&&!delta&&prior.native!==NATIVE_BASE&&manifest.components&&
   [manifest.components.core,manifest.components.runtime].every(a=>release.assets.some(item=>item.name===a.name)));
 const split=delta&&!bundled&&reader.kekeProtocol===1&&manifest.keke!==undefined;
 const packs=[];
 if(bundled){
   assert.equal(reader.bundleProtocol,2,'a V1 reader must never interpret an index as an adapter archive');
   for(const group of index.groups){
     for(const file of group.files){
       const data=await readFile(join(version,file.name)).catch(e=>{if(e.code!=='ENOENT')throw e});
       if(!data||data.length!==file.bytes||digest(data)!==file.sha256){
         packs.push(group.name);
         break;
       }
     }
   }
   if(!zip){
     assert(index.groups.some(g=>g.kind==='art'&&!packs.includes(g.name)),'reuse unchanged artwork');
     assert(index.groups.some(g=>g.kind==='core'&&packs.includes(g.name)),'fetch updated core');
     if(changedFeature)assert(packs.includes(changedFeature.name),'fetch the changed feature');
     else assert(index.groups.some(g=>g.kind==='feature'&&!packs.includes(g.name)),'reuse unchanged features');
   }
 }
 const missingArt=[];
 if(split)for(const id of deliveryPlates){
   const local=await readFile(join(src,plateFile(id))).catch(e=>{if(e.code!=='ENOENT')throw e});
   if(!local?.equals(await readFile(join(build,'portable','versions',VERSION,'src',plateFile(id)))))
     missingArt.push(plateName(PRODUCT_VERSION,id));
 }
 const packageName=delta?(split?prefix+'-Code.ptgz':deltaName(VERSION)):components?prefix+'-Native.bin':prefix+(form==='setup'?'-Setup-x64.exe':'-Portable-x64.zip');
 const binaries=['Launcher.exe','Maintenance.exe','runtime/node.exe','bootstrap/controller.mjs','powertools.json'];
 const nativeFiles=()=>Promise.all(binaries.map(name=>fileDigest(join(home,name))));
 const original=delta?await nativeFiles():null;
 for(const channel of preferred==='beta'?['stable','beta']:['beta','stable']){
   assert.equal((await act('channel',channel)).channel,channel);
   requests.length=0;
   const checked=await act('check');
   assert.equal(requests[0],'https://api.github.com/repos/fixture/only/releases'+
     (channel==='stable'?'/latest':'?per_page=100'));
   assert.equal(checked.current,prior.version);
   assert.equal(checked.distribution,form);
   if(channel==='stable'&&release.prerelease){
     assert.equal(checked.status,'no-release');
     continue;
   }
   assert.equal(checked.available,true);
   assert.equal(checked.latest,PRODUCT_VERSION);
   assert.equal(checked.kind,delta?'adapter':'full');
   assert.equal(checked.adapterLatest,VERSION);
   assert(!requests.some(url=>/\.(ptgz|bin|webp|exe|zip)$/.test(url)),'check must not fetch update payloads');
   const downloaded=await act('download',PRODUCT_VERSION);
   assert.equal(downloaded.downloaded,PRODUCT_VERSION,downloaded.error);
   const baseURL='https://github.com/fixture/only/releases/download/'+tag+'/';
   const payloads=requests.filter(url=>/\.(ptgz|bin|webp|exe|zip)$/.test(url));
   assert.deepEqual(payloads,[packageName,...packs,...missingArt].map(name=>baseURL+name),
     'fetch exactly the signed payloads required by this reader and local version');
   if(components){
     assert.ok(!requests.some(url=>/\.(exe|zip|ptgz)$/.test(url)));
     assert.ok(!requests.some(url=>url.endsWith('-Runtime.bin')));
   }
   if(split){
     assert(!requests.some(url=>url.endsWith('/'+deltaName(VERSION))),'no compatibility payload on a split update');
     assert.deepEqual(requests.filter(url=>/\.(ptgz|webp)$/.test(url)),
       [packageName,...missingArt].map(name=>baseURL+name),'fetch the code and exactly the missing or changed artwork');
     if(!missingArt.length)assert(!requests.some(url=>url.endsWith('.webp')),'identical local art must be reused');
   }
   if(delta)assert.ok(!requests.some(url=>/\.(exe|zip)$/.test(url)));
   else assert.ok(!requests.some(url=>url.endsWith('.ptgz')));
 }
 const queue=await perform({runtime,source,action:'install',expected:PRODUCT_VERSION});
 assert.equal(queue.pending,PRODUCT_VERSION);
 await prefs?.queued(queue,components);
 if(delta){
   assert.equal(queue.hotCandidate,prior.version.split('.')[0]===PRODUCT_VERSION.split('.')[0]);
   assert.equal((await readState(home)).bundle,undefined);
   assert.deepEqual(await nativeFiles(),original);
 }else assert.equal(await locked(home,async()=>upgrade(home,await readState(home),async()=>{},publicKey)),PRODUCT_VERSION);
 assert.equal(JSON.parse(await readFile(marker,'utf8')).native,NATIVE_BASE);
 const trial=await selectBoot(home,await readState(home));
 assert.equal(trial.active,VERSION);
 if(bundled){
   assert.equal(await treeHash(join(home,'versions',VERSION),VERSION),index.tree,'reconstructed signed tree');
   for(const group of index.groups)for(const file of group.files){
     assert.equal(await fileDigest(join(home,'versions',VERSION,file.name)),file.sha256,file.name);
   }
 }
 for(const key of bundled||split||!delta?deliveryPlates:originalPlates){
   const file='keke-'+key+'.mjs';
   assert.equal(await fileDigest(join(home,'versions',VERSION,'src',file),2400000),
     await fileDigest(join(build,'portable','versions',VERSION,'src',file),2400000));
 }
 if(delta){
   assert.equal(trial.trial,VERSION);
   assert.equal(trial.previous,prior.adapter);
 }else{
   assert.equal(trial.testing,'started');
   assert.equal(trial.restore.version,prior.version);
 }
 await finishBoot(home,VERSION);
 const confirmed=await currentAction({runtime,source,action:'status'});
 assert.equal(confirmed.current,PRODUCT_VERSION);
 assert.equal(confirmed.channel,preferred);
 assert.equal(confirmed.distribution,form);
 assert.equal(confirmed.last,'BOOT_OK');
 await checkPrivacy(VERSION);

 await prefs?.upgraded();
 const beforeRollback=requests.length;
 const revert=await currentAction({runtime,source,action:'rollback',expected:prior.version});
 assert.equal(revert.pending,prior.version);
 if(delta)assert.equal(revert.hotCandidate,false);
 else assert.equal(await locked(home,async()=>applyFull(home,await readState(home),async()=>{},publicKey)),prior.version);
 const restored=await selectBoot(home,await readState(home));
 assert.equal(restored.active,prior.adapter);
 if(delta){
   assert.equal(restored.trial,prior.adapter);
   assert.equal(restored.previous,VERSION);
   assert.deepEqual(await nativeFiles(),original);
 }else{
   assert.equal(restored.testing,'started');
   assert.equal(restored.restore.version,PRODUCT_VERSION);
 }
 assert.equal(await treeHash(version,prior.adapter),previousHash);
 assert.equal(JSON.parse(await readFile(marker,'utf8')).native,prior.native);
 await finishBoot(home,prior.adapter);
 const status=await act('status');
 assert.equal(status.current,prior.version);
 assert.equal(status.last,'BOOT_OK');
 assert.equal(status.distribution,form);
 assert.equal(status.channel,preferred);
 assert.equal(status.notify,false,'restored version must not schedule its own replacement again');
 assert.equal(status.ignored===PRODUCT_VERSION||status.held===PRODUCT_VERSION,true);
 if(compareVersions(prior.version,'1.4.1')>=0){
   assert.equal(status.held,PRODUCT_VERSION,'v'+prior.version+' reads the rollback hold from current.json');
   assert.equal(status.ignored,'','a rollback hold must leave the ignore preference unchanged');
 }
 await checkPrivacy(prior.adapter);
 await prefs?.restored();
 assert.equal(requests.length,beforeRollback,'offline rollback must not fetch any update assets');
 await verifyMixed?.();
 console.log('PASS',form,shell?'mixed '+shell.m.version+' shell with':zip?'pinned':'synthetic',prior.version,'to',PRODUCT_VERSION,
   'channel selection, invalid signature rejection,',bundled?'signed index and '+packs.length+' packs, unchanged native files':
     delta?'signed adapter, unchanged native files':components?'signed components, reused runtime':'full package, cold switch','and verified rollback');
}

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
 using System.Threading; using System.Security.Cryptography; using System.Collections.Generic; using System.Web.Script.Serialization;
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
 const signed=JSON.parse(assets.get('dexgraft-release.json'));
 assert.equal(signed.incremental.format,2);
 assert.equal(signed.keke,undefined);
 const makeRelease=files=>({tag_name:tag,draft:false,prerelease:tag.includes('-'),body:'fixture',
   assets:[...files].map(([name,b])=>({name,size:b.length,state:'uploaded'}))});
 const release=makeRelease(assets);
 // Always exercise a compatible predecessor, even on a native release.
 // Each edition has its own home, update locks and recovery ledger. Drain
 // both before starting the next protocol or removing their parent.
 await forms(form=>checkUpgrade(form,release,assets,{
   version:PRODUCT_VERSION.split('.')[0]+'.0.0-alpha.0',adapter:'0.0.1',native:NATIVE_BASE
 },null));
 await forms(form=>checkUpgrade(form,release,assets,{
   version:PRODUCT_VERSION.split('.')[0]+'.0.0-alpha.1',adapter:'0.0.2',native:'0.0.0.1',components:true
 },null));
 await forms(form=>checkUpgrade(form,release,assets,{
   version:PRODUCT_VERSION.split('.')[0]+'.0.0-alpha.2',adapter:'0.0.3',native:NATIVE_BASE,changeFeature:true
 },null));
 // Always run the six protocol probes above and both recovery scenarios below
 // on the actual release build. Only the simulated predecessors can be reused.
 const covered=tagCheck&&reuseOnline(assets,flag.slice('--tag-proof='.length),matrix.synthetic);
 if(covered)console.log('PASS exact CI payloads, reusing synthetic predecessor checks');
 let shell;
 const selected=pinned?matrix.online:record||tagCheck||process.argv.length===3?matrix.synthetic:null;
 const run=selected?predecessors.filter(p=>selected.includes(p.id)):predecessors;
 if(selected)assert.deepEqual(run.map(p=>p.id),selected);
 if(!covered)for(const [index,prior] of run.entries()){
   const path=record||tagCheck?null:process.argv[index+(pinned?4:3)];
   const zip=path&&path!=='-'?await readFile(resolve(path)):null;
   if(zip)assert.equal(digest(zip),prior.archive);
   if(zip&&prior.version==='1.10.0')shell={zip,m:prior};
   await forms(form=>checkUpgrade(form,release,assets,prior,zip));
   if(zip&&shell&&prior.version==='1.12.1'){
     await forms(form=>checkUpgrade(form,release,assets,prior,zip,'-mixed',shell));
   }
   if(zip&&prior.version==='1.12.1'&&prior.native!==NATIVE_BASE&&signed.components){
     // A release that no longer fits Native.bin must work on a real pre-V2
     // reader via both complete images, without consuming the V2 index.
     const fallback=new Map(assets),descriptor={...signed};
     for(const part of [signed.components.core,signed.components.runtime])fallback.delete(part.name);
     delete descriptor.components;
     const raw=Buffer.from(JSON.stringify(descriptor));
     fallback.set('dexgraft-release.json',raw);
     fallback.set('dexgraft-release.sig',sign(null,raw,privateKey));
     await forms(form=>checkUpgrade(form,makeRelease(fallback),fallback,prior,zip,'-full'));
   }
 }
 await forms(async form=>{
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
   assert.equal((await readState(home)).held,PRODUCT_VERSION,'both manual rollback and failed first boot pause the exact release');
   assert.equal(JSON.parse(await readFile(join(home,'updates.json'),'utf8')).ignored,PRODUCT_VERSION,'legacy automatic update suppression');
   assert.equal(await treeHash(version,VERSION),before.hashes[VERSION]);
   for(const file of ['settings.json','privacy.json','overview-cache.json'])
     assert.equal(await readFile(join(runtime,file),'utf8'),'fixture only');
   console.log('PASS',form,'cold full upgrade, data preservation,',form==='setup'?'tamper, interrupted exchange and manual rollback':'unconfirmed boot auto-revert');
 });
 if(record)await appendFile(process.env.GITHUB_OUTPUT,'digest='+onlineDigest(assets,matrix.synthetic)+'\n');
}finally{await rm(dir,{recursive:true,force:true,maxRetries:4})}
