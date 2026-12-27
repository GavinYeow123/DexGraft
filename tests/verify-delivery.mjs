// Verify the two shipped forms without starting or inspecting any official client.
// Run with the path of a newly built directory (scripts/build.ps1).
import {mkdtemp,mkdir,readFile,readdir,writeFile,rm} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {realpath} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {deepStrictEqual,equal,match,ok} from 'node:assert';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {VERSION,PRODUCT_VERSION,NATIVE_BASE,defaults,saveSettings,readSettings} from '../src/settings.mjs';
import {createHash} from 'node:crypto';
const run=promisify(execFile);
const build=resolve(process.argv[2]);
// Leave room for long rollback names and backup hashes in the .NET fixture.
const tmp=await mkdtemp(join(await realpath(tmpdir()),'dg-test-'));
const base='DexGraft-'+PRODUCT_VERSION;
const archive=join(build,base+'-Portable-x64.zip'),exe=join(build,base+'-Setup-x64.exe');
const testDir=join(tmp,'新 用户 & 便携版'),unzip=join(tmp,'portable');
// No developer PATH, Node settings, account profile, or proxy variables.
// The child must use the verified runtime bundled in the delivered ZIP.
const system=process.env.SystemRoot;
const opts={windowsHide:true,timeout:45000,cwd:tmp,encoding:'utf8',env:{
  SystemRoot:system,WINDIR:system,ComSpec:join(system,'System32','cmd.exe'),
  PATH:join(tmp,'empty-path'),TEMP:tmp,TMP:tmp,USERPROFILE:tmp,LOCALAPPDATA:tmp,APPDATA:tmp,
  CODEX_HOME:join(tmp,'synthetic-home')
}};
async function tree(root,dir='',files={}) {
  for(const e of await readdir(join(root,dir),{withFileTypes:true})){
    const p=join(dir,e.name);
    if(e.isDirectory()){await tree(root,p,files);continue;}
    equal(e.isFile(),true);
    files[p]=createHash('sha256').update(await readFile(join(root,p))).digest('hex');
  }
  return files;
}
try{
  await mkdir(opts.env.PATH);
  deepStrictEqual(await readdir(opts.env.PATH),[]);
  const ico=await readFile(join(build,'icon.ico'));
  const sizes=[16,20,24,32,40,48,64,128,256];
  equal(ico.readUInt16LE(4),sizes.length);
  for (const path of [exe,join(build,'portable','Launcher.exe'),join(build,'portable','Maintenance.exe')]) {
    const pe=await readFile(path);
    equal(pe.includes(Buffer.from(NATIVE_BASE,'utf16le')),true,'Wrong native file version');
    equal(pe.includes(Buffer.from(PRODUCT_VERSION+'+base.'+VERSION)),true,'Expected the product version');
    // Check the absence of the patch implementation in the PE metadata.
    // Never invoke a legacy patch command against a real installation.
    equal(pe.includes(Buffer.from('RepairR1\0')),false,'Distribution includes R1 patch code');
    for(const module of ['recover-online.mjs','version-store.mjs','full-update.mjs','updates.mjs','update-package.mjs',
      'product-release.mjs','release-source.mjs','update-network.mjs','network-env.mjs','settings.mjs','windows.ps1','shortcuts.ps1']){
      const path=module==='recover-online.mjs'?'../bootstrap/controller.mjs':'../src/'+module;
      ok(pe.includes(Buffer.from('recovery.'+module+'\0'))&&pe.includes(await readFile(new URL(path,import.meta.url))),
        'Missing recovery resource '+module);
    }
    for(const [i,n] of sizes.entries()) {
      const at=6+16*i, offset=ico.readUInt32LE(at+12), length=ico.readUInt32LE(at+8);
      equal(ico[at]||256,n);
      equal(length>0&&offset+length<=ico.length,true);
      equal(pe.includes(ico.subarray(offset,offset+length)),true,'Missing '+n+'px icon');
    }
  }
  console.log('PASS product metadata, R1 patch exclusion and nine icon frames in each executable');
  try{await run(exe,['--test-clean',testDir],opts)}catch(e){
    const log=await readFile(join(tmp,'native-test-error.log'),'utf8').catch(()=>'');
    if(log)console.error(log);
    throw e;
  }
  await run(join(process.env.SystemRoot,'System32','tar.exe'),['-tf',archive],opts);
  await mkdir(unzip);
  await run(join(process.env.SystemRoot,'System32','tar.exe'),['-xf',archive,'-C',unzip],opts);
  const expected=await tree(unzip);
  const {releaseDocuments}=await import('../scripts/distribution-docs.mjs');
  const {comments}=await releaseDocuments(unzip);
  equal(expected[join('versions',VERSION,'src','distribution-notices.mjs')],createHash('sha256').update(comments).digest('hex'));
  const source=await tree(fileURLToPath(new URL('../src/',import.meta.url)));
  for(const [file,hash] of Object.entries(source))equal(expected[join('versions',VERSION,'src',file)],hash);
  for(const path of ['LICENSE','PRIVACY.md','THIRD_PARTY_NOTICES.md','licenses/Node-LICENSE.txt','licenses/Node-extra.txt','licenses/agy-powertools-LICENSE.txt']) {
    const bytes=await readFile(new URL('../'+path,import.meta.url));
    equal(expected[join(...path.split('/'))],createHash('sha256').update(bytes).digest('hex'),path);
  }
  equal(JSON.parse(await readFile(join(testDir,'powertools.json'),'utf8')).native,NATIVE_BASE);
  const instructions=await readFile(join(testDir,'START-HERE.txt'),'utf8');
  equal(instructions,await readFile(new URL('../native/START-HERE.txt',import.meta.url),'utf8'));
  for(const word of ['安装与启动','Installation and startup','Ctrl+L','safe mode','核验并继续','Verify and resume','v'+PRODUCT_VERSION,NATIVE_BASE])ok(instructions.includes(word));
  deepStrictEqual(await tree(testDir),expected);
  console.log('PASS installer and portable ZIP include all six distribution documents, byte for byte');
  const app=join(testDir,'runtime','node.exe');
  const controller=join(testDir,'bootstrap','controller.mjs');
  equal(expected[join('runtime','node.exe')],'3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237');
  equal((await run(app,['--version'],opts)).stdout.trim(),'v24.19.0');
  console.log('PASS isolated setup and bundled Node v24.19.0, no system Node on child PATH');
  async function invoke(...params){
    const {stdout}=await run(app,[controller,...params],opts);
    return JSON.parse(stdout);
  }
  const legacy=join(tmp,'old 014'),old=join(legacy,'.runtime');
  await mkdir(old,{recursive:true});
  const prefs={...defaults,palette:'jade',includeAgents:false,overviewPeriod:'month',currency:'USD'};
  await saveSettings(old,prefs);
  const preferenceNames=(await readdir(old)).sort();
  await writeFile(join(old,'active.lock'),'1');
  await writeFile(join(old,'status.json'),'{}');
  for (const file of ['privacy.json','price-fx.json','price-book.json','overview-cache.json'])
    await writeFile(join(old,file),'{"notImported":true}');
  const before=await tree(legacy);
  equal((await invoke('migrate',legacy)).imported,preferenceNames.length);
  deepStrictEqual((await readdir(join(testDir,'.runtime'))).sort(),preferenceNames);
  deepStrictEqual(await tree(legacy),before);
  deepStrictEqual((await readSettings(join(testDir,'.runtime'))).settings,prefs);
  equal((await invoke('status')).status,'idle');
  const state=join(tmp,'state.json');
  await run(join(testDir,'Maintenance.exe'),['--self-test',state],opts);
  equal(JSON.parse(await readFile(state,'utf8')).adapterInstalled,VERSION);
  const src=join(testDir,'versions',VERSION,'src');
  const {runtimeFor}=await import(pathToFileURL(join(src,'runner.mjs')));
  equal(runtimeFor(dirname(src)),join(testDir,'.runtime'));
  const js=join(src,'runner.mjs');
  await writeFile(js,'throw Error("MUST NOT RUN")');
  const failure=await run(app,[controller,'status'],opts).then(()=>null,e=>e);
  match(failure.stdout,/INTEGRITY/);
  console.log('PASS archive parity ('+Object.keys(expected).length+' files), source comparison, runtime, legacy import, Unicode paths, configured offline status, native shell and integrity guard');
} finally {
  await rm(tmp,{recursive:true,force:true,maxRetries:4,retryDelay:250});
}
