// Exercise only disposable package trees, synthetic host/link probes and a stub
// adapter. The fixture omits real launch scripts and never runs system probes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import {join,parse} from 'node:path';
import {pathToFileURL} from 'node:url';
import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {copyFile,link,mkdir,mkdtemp,readFile,readdir,rename,rm,symlink,unlink,writeFile} from 'node:fs/promises';
import {VERSION,defaults,readSettings,saveSettings} from '../src/settings.mjs';

const next='9.1.7-beta.3';
const collect=file=>readFile(file,'utf8');
async function setup(t) {
  const parent=await mkdtemp(join(tmpdir(),'pt-controller-fixture-'));
  t.after(async()=>{await rm(parent,{recursive:true,force:true,maxRetries:4});});
  const home=join(parent,'全新 安装');
  const bootstrap=join(home,'bootstrap'), runtime=join(home,'.runtime');
  const legacy=join(parent,'旧版 用户'), oldRuntime=join(legacy,'.runtime');
  const versions=join(home,'versions'), first=join(versions,VERSION);
  for(const path of [bootstrap,versions,oldRuntime]) await mkdir(path,{recursive:true});
  for(const [file,source] of [['controller.mjs','bootstrap'],['version-store.mjs','src']]) {
    await copyFile(new URL('../'+source+'/'+file,import.meta.url),join(bootstrap,file));
  }
  const load=name=>import(pathToFileURL(join(bootstrap,name)).href);
  const api=await load('controller.mjs');
  const store=await load('version-store.mjs');
  const register=async(root,version)=>{
    const src=join(root,'src');
    await mkdir(src,{recursive:true});
    for(const name of ['runner.mjs','bridge.mjs','version-store.mjs']) {
      await writeFile(join(src,name),'throw Error("REAL_ENTRY_FORBIDDEN")');
    }
    for(const name of ['windows.ps1','shortcuts.ps1']) {
      await writeFile(join(src,name),"throw 'REAL_ENTRY_FORBIDDEN'");
    }
    const original=await collect(new URL('../src/settings.mjs',import.meta.url));
    await writeFile(join(src,'settings.mjs'),original.replace("'"+VERSION+"'","'"+version+"'"));
    await writeFile(join(src,'lifecycle.mjs'),[
      'export async function desktopAction({action,value,expected,onProgress,signal}) {',
      '  if(action==="download"&&signal){',
      '    onProgress({received:999,total:1});',
      '    onProgress({received:"private",total:8});',
      '    onProgress({received:1024,total:188743680});',
      '    if(value==="9.9.9"){',
      '      if(!signal.aborted)await new Promise(resolve=>signal.addEventListener("abort",resolve,{once:true}));',
      '      return {status:"error",error:"UPDATE_CANCELLED"};',
      '    }',
      '    onProgress({received:188743680,total:188743680});',
      '  }',
      '  if(action==="check") return {status:"error",error:"UPDATE_NETWORK"};',
      '  return {status:"current",action,value,expected};',
      '}'
    ].join('\n'));
  };
  await register(first,VERSION);
  await store.initialize(home,VERSION);
  const f={home,runtime,legacy,oldRuntime,store,first,versions,probes:[],attempts:[],operations:[],
    os:{running:false,trusted:true,capable:true,version:'26.01.01.0'},
    links:{ok:true,hasRecord:true,reuse:false,login:false,found:1,changed:0,managed:2,pinned:'official'}};
  const stubs={
    host:async mode=>{
      f.probes.push(mode);
      if(f.hostError) throw f.hostError;
      if(f.onHost)await f.onHost();
      return mode==='normal'?{ordinary:true}:f.os;
    },
    links:async mode=>{
      f.operations.push(mode);
      if(f.onLinks)await f.onLinks(mode);
      if(f.linkError) throw f.linkError;
      return f.links;
    },
    startAdapter:async(root,state,path,retry)=>{
      f.retry=retry;
      assert.equal(root,home);
      assert.equal(path,join(versions,state.active,'src','runner.mjs'));
      assert.equal(await collect(join(home,'boot.pid')),String(process.pid));
      f.attempts.push({...state});
      if(f.failure) throw f.failure;
      return f.onBoot?f.onBoot(state):{ready:true};
    }
  };
  f.stubs=stubs;
  f.read=()=>store.readState(home);
  f.execute=(cmd,...args)=>api.execute(home,cmd,args,stubs);
  f.stage=async()=>{
    const dir=join(home,'staging','update-changes');
    await register(dir,next);
    await store.importStage(home,await f.read(),dir,next,true);
  };
  f.lock=async(name='active.lock')=>{
    await mkdir(runtime,{recursive:true});
    const path=name==='active.lock'?join(runtime,name):join(home,name);
    await writeFile(path,String(process.pid));
    return ()=>unlink(path);
  };
  f.assertClean=async()=>{
    const residue=(await readdir(home)).filter(n=>/^(lifecycle\.lock|import-|boot\.pid)/.test(n));
    assert.deepEqual(residue,[]);
  };
  return f;
}

test('maintenance progress uses only validated byte counts and aborts via the private download pipe',async t=>{
  const {home}=await setup(t);
  for(const mode of ['complete','cancel','cancel-bom']){
    const cancel=mode!=='complete';
    const child=spawn(process.execPath,[join(home,'bootstrap','controller.mjs'),'download',cancel?'9.9.9':'9.9.8'],
      {cwd:home,windowsHide:true,stdio:'pipe',timeout:10000});
    let out='',err='',sent=false;
    child.stdout.on('data',b=>{out+=b;});
    child.stderr.on('data',b=>{
      err+=b;
      if(cancel&&!sent&&err.includes('DG_PROGRESS 1024 188743680')){
        sent=true;
        if(mode==='cancel-bom')child.stdin.write('\ufeff');
        child.stdin.write('CAN');child.stdin.write('CEL\n');
      }
    });
    const [code]=await once(child,'close');
    assert.equal(code,cancel?2:0,out);
    const result=JSON.parse(out);
    assert.equal(result.ok,!cancel);
    assert.equal(result.error,cancel?'UPDATE_CANCELLED':undefined);
    assert.equal(err,'DG_PROGRESS\nDG_PROGRESS 1024 188743680\n'+
      (cancel?'':'DG_PROGRESS\nDG_PROGRESS 188743680 188743680\n'));
  }
});

test('Store update restart is diagnosed without activation, Retry waits for a cold start and confirms once',async t=>{
  const f=await setup(t);
  Object.assign(f.os,{running:true,mainCount:1,updateRestart:true,version:'26.1209.5187.0',privateFlag:'PRIVATE'});
  const result=await f.execute('start');
  assert.equal(result.updateRestart,true);
  assert.equal(result.ordinaryRunning,true);
  const d=await f.execute('diagnose');
  assert.equal(d.updateRestart,true);
  assert.equal(d.connected,false);
  assert.doesNotMatch(d.diagnostics,/PRIVATE/);
  assert.deepEqual(await f.execute('retry'),{ordinaryRunning:true,updateRestart:true});
  f.os.updateRestart=false;
  assert.deepEqual(await f.execute('retry'),{ordinaryRunning:true,updateRestart:false});
  assert.equal(f.attempts.length,0);
  await f.assertClean();
  Object.assign(f.os,{running:false,mainCount:0});
  f.onBoot=async()=>{
    await assert.rejects(f.execute('retry'),/LAUNCH_BUSY/);
    return {ready:true};
  };
  assert.deepEqual(await f.execute('retry'),{mounted:true});
  assert.equal(f.attempts.length,1);
  assert.equal(f.retry,true);
  assert.deepEqual(f.probes,Array(5).fill('host'));
  await f.assertClean();
});
test('Retry revalidates trust, capability, SAFE, ownership and switch reservations before any launch',async t=>{
  const f=await setup(t);
  f.os.trusted=false;
  await assert.rejects(f.execute('retry'),/PACKAGE_UNTRUSTED/);
  f.os.trusted=true;f.os.capable=false;
  await assert.rejects(f.execute('retry'),/UNSUPPORTED_HOST/);
  f.os.capable=true;
  f.os.running=undefined;
  await assert.rejects(f.execute('retry'),/DESKTOP_RUNNING/);
  f.os.running=false;
  await f.execute('safe');
  await assert.rejects(f.execute('retry'),/SAFE_MODE/);
  await f.execute('enable');
  const release=await f.lock();
  await assert.rejects(f.execute('retry'),/ADAPTER_RUNNING/);
  await release();
  f.onHost=async()=>{f.release=await f.lock();};
  await assert.rejects(f.execute('retry'),/LOCK_CHANGED/);
  await f.release();
  await f.assertClean();
  const dir=join(f.home,'lifecycle.lock');
  await mkdir(dir);
  await writeFile(join(dir,'switch-test'),'');
  await assert.rejects(f.execute('retry'),/SWITCH_RECOVERY/);
  assert.ok(f.probes.every(mode=>mode==='host'));
  assert.equal(f.attempts.length,0);
});
test('ordinary launch and diagnostics retain their behavior outside a confirmed unenhanced update restart',async t=>{
  const f=await setup(t);
  Object.assign(f.os,{running:true,mainCount:1,updateRestart:false});
  assert.equal((await f.execute('start')).updateRestart,false);
  assert.deepEqual(f.probes,['host','normal']);
  f.os.updateRestart=true;
  const release=await f.lock();
  assert.equal((await f.execute('diagnose')).updateRestart,false);
  assert.equal((await f.execute('start')).already,true);
  await release();
  for(const mutation of [{mainCount:2},{trusted:false},{capable:false},{running:false},{updateRestart:'true'}]){
    const old=f.os;
    f.os={...old,...mutation};
    assert.equal((await f.execute('diagnose')).updateRestart,false);
    f.os=old;
  }
  await f.execute('safe');
  assert.equal((await f.execute('diagnose')).updateRestart,false);
  assert.equal((await f.execute('start')).ordinaryRunning,false);
  assert.equal(f.attempts.length,0);
  await f.assertClean();
});
test('controller only delegates explicit intents, drops untrusted version strings, and reports normalized errors',async t=>{
  const f=await setup(t);
  assert.deepEqual(await f.execute('probe'),f.os);
  assert.deepEqual(await f.execute('normal'),{ordinary:true});
  for(const key of ['scan','legacy','apply','restore']) assert.deepEqual(await f.execute(key),f.links);
  assert.deepEqual(f.operations,['scan','legacy','apply','restore']);
  assert.deepEqual(f.probes,['host','normal']);
  assert.equal((await f.execute('download',next)).value,next);
  assert.equal((await f.execute('download','../../tool')).value,'');
  assert.equal((await f.execute('install',next)).expected,next);
  assert.equal((await f.execute('rollback',VERSION)).expected,VERSION);
  assert.equal((await f.execute('cancelInstall',next)).expected,next);
  assert.equal((await f.execute('cancelInstall','../x')).expected,'');
  await assert.rejects(f.execute('check'),/UPDATE_NETWORK/);
  await assert.rejects(f.execute('run-script','malicious'),/UNKNOWN_COMMAND/);
  assert.deepEqual(f.attempts,[]);
});
test('only a capable, trusted cold start selects a queued release, confirmations clear the trial and duplicate launches are inert',async t=>{
  const f=await setup(t);
  await f.stage();
  f.os.trusted=false;
  await assert.rejects(f.execute('start'),/PACKAGE_UNTRUSTED/);
  f.os.trusted=true;f.os.capable=false;
  assert.equal((await f.execute('start')).ordinary,true);
  f.os.capable=true;
  assert.equal((await f.execute('safe')).safe,true);
  assert.equal((await f.execute('start')).ordinary,true);
  await f.execute('enable');
  f.os.running=true;
  assert.equal((await f.execute('start')).ordinary,true);
  const unlock=await f.lock();
  assert.equal((await f.execute('start')).already,true);
  f.os.running=false;
  await assert.rejects(f.execute('start'),/ADAPTER_RUNNING/);
  await unlock();
  assert.equal((await f.read()).pending,next);
  assert.equal(f.attempts.length,0);
  f.onBoot=async s=>{
    assert.equal(s.trial,next);
    assert.equal((await f.execute('start')).already,true);
    await f.store.finishBoot(f.home,s.active);
    return {ready:true};
  };
  assert.deepEqual(await f.execute('start'),{mounted:true});
  assert.equal(f.attempts.length,1);
  const state=await f.read();
  assert.equal(state.active,next);
  assert.equal(state.previous,VERSION);
  assert.equal(state.trial,'');
  await f.assertClean();
});
for (const mode of ['exit','throw','timeout']) test('controller reverts a failed trial without relaunching a live desktop: '+mode,async t=>{
  const f=await setup(t);
  await f.stage();
  if(mode==='throw') f.failure=Error('synthetic spawn failure');
  f.onBoot=async()=>mode==='timeout'?{timeout:true}:{exit:2};
  await assert.rejects(f.execute('start'),mode==='timeout'?/MOUNT_TIMEOUT/:/BOOT_REVERTED/);
  await f.assertClean();
  assert.equal(f.attempts.length,1);
  let state=await f.read();
  if(mode==='timeout') {
    assert.equal(state.active,next);
    assert.equal(state.trial,next);
    f.os.running=true;
    assert.equal((await f.execute('start')).ordinary,true);
    assert.equal((await f.read()).trial,next);
    f.os.running=false;
    f.onBoot=null;
    assert.equal((await f.execute('start')).mounted,true);
    state=await f.read();
    assert.equal(state.last,'UNCONFIRMED_BOOT');
  } else assert.equal(state.last,'BOOT_FAILED');
  assert.equal(state.active,VERSION);
  assert.equal(state.trial,'');
  assert.equal(state.pending,'');
  await f.assertClean();
});
test('diagnostics expose only verified live mount flags, version numbers and bounded shortcut metadata',async t=>{
  const f=await setup(t);
  const unlock=await f.lock();
  f.os.running=true;
  const status=join(f.runtime,'status.json');
  const report={adapter:VERSION,adapterPid:process.pid,phase:'mounted',connected:true,ownerVerified:true,
    sidebarMounted:true,composerMounted:true,debugMayRemain:true,extra:'PRIVATE',error:'C:/PRIVATE'};
  await writeFile(status,JSON.stringify(report));
  const good=await f.execute('diagnose');
  assert.equal(good.connected,true);assert.equal(good.adapter,VERSION);
  assert(good.sidebar && good.composer && good.hostVersion===f.os.version);
  assert.equal(good.pinned,'official');
  assert.doesNotMatch(good.diagnostics,/PRIVATE|adapterPid/);
  await writeFile(status,JSON.stringify({...report,adapterPid:process.pid+1}));
  assert.equal((await f.execute('diagnose')).connected,false);
  await writeFile(status,JSON.stringify(report));
  await unlock();
  const past=await f.execute('diagnose');
  assert(!past.connected&&!past.sidebar&&!past.composer&&!past.adapter);
  Object.assign(f.links,{pinned:'PRIVATE',found:'PRIVATE',changed:'PRIVATE',managed:-3,missing:{title:'PRIVATE'},adapted:'PRIVATE'});
  f.os.version='C:/PRIVATE';
  assert.doesNotMatch((await f.execute('diagnose')).diagnostics,/PRIVATE/);
  f.hostError=Error('private/PRIVATE');
  f.linkError=Error('LINK_COLLISION');
  const unavailable=await f.execute('diagnose');
  assert.equal(unavailable.linksError,'LINK_COLLISION');
  assert.equal(unavailable.hostError,'LOCAL_ERROR');
  assert.doesNotMatch(unavailable.diagnostics,/PRIVATE/);
});
test('migration rebuilds preferences without caches or consent and never modifies the source or merges destinations',async t=>{
  const f=await setup(t);
  const preferences={...defaults,density:'comfortable',currency:'USD',includeAgents:false,overviewPeriod:'month',quota:true,
    accentTheme:'violet',budgetAmount:'120.80',budgetCurrency:'CNY',subFee:'9.99',subFeeCurrency:'USD',playfulThinking:true,thinkingLanguage:'zh',thinkingInterval:'12',thinkingMode:'replace',thinkingCustom:'正在给银河拧瓶盖'};
  await saveSettings(f.oldRuntime,preferences);
  const accepted=(await readdir(f.oldRuntime)).sort();
  const agent=join(f.oldRuntime,'agent-options.json');
  const slot=JSON.parse(await collect(agent));
  slot.previous={baseSha256:'a'.repeat(64),includeAgents:true};
  await writeFile(agent,JSON.stringify(slot));
  await writeFile(join(f.oldRuntime,'overview-cache.json'),'{"sample":"PRIVATE"}');
  await writeFile(join(f.oldRuntime,'price-fx.json'),'malformed cache');
  await writeFile(join(f.oldRuntime,'price-book.json'),'{"sample":"PRIVATE"}');
  await writeFile(join(f.oldRuntime,'privacy.json'),'{"consent":true}');
  await mkdir(join(f.legacy,'src'));
  await writeFile(join(f.legacy,'src','settings.mjs'),'throw Error("DO_NOT_EXECUTE")');
  for (const file of ['active.lock','status.json','RELOAD','SAFE','extra.json']) await writeFile(join(f.oldRuntime,file),'DO_NOT_COPY');
  const snapshot=async dir=>Promise.all((await readdir(dir)).sort().map(async name=>[name,await collect(join(dir,name))]));
  const before=await snapshot(f.oldRuntime);
  const result=await f.execute('migrate',f.legacy);
  assert.equal(result.imported,accepted.length);
  assert.equal(result.ux,true);
  assert(accepted.includes('ux-options.json'));
  assert.doesNotMatch(JSON.stringify(result),/120\.80|violet/);
  assert.equal(result.thinking,true);
  assert(accepted.includes('thinking-options.json'));
  assert(!JSON.stringify(result).includes(preferences.thinkingCustom));
  assert.deepEqual((await readdir(f.runtime)).sort(),accepted);
  const migrated=await snapshot(f.runtime);
  assert.doesNotMatch(JSON.stringify(migrated),/PRIVATE|previous|DO_NOT_COPY/);
  assert.deepEqual((await readSettings(f.runtime)).settings,preferences);
  assert.deepEqual(await snapshot(f.oldRuntime),before);
  await writeFile(join(f.oldRuntime,'overview-cache.json'),'{}');
  await assert.rejects(f.execute('migrate',f.legacy),/EXISTING_DATA/);
  assert.deepEqual(await snapshot(f.runtime),migrated);
  await f.assertClean();
});
test('migration refuses a linked preference, treats a cache-only source as empty, and upgrades a single legacy file',async t=>{
  const f=await setup(t);
  await writeFile(join(f.oldRuntime,'price-book.json'),'{}');
  await assert.rejects(f.execute('migrate',f.legacy),/NO_SETTINGS/);
  const file=join(f.oldRuntime,'settings.json'),alias=join(f.legacy,'alias.json');
  await writeFile(file,JSON.stringify({version:1,settings:{enabled:false}}));
  await link(file,alias);
  await assert.rejects(f.execute('migrate',f.legacy),/IMPORT_INVALID/);
  await unlink(alias);
  const result=await f.execute('migrate',f.legacy);
  assert.equal(result.imported,1);
  assert.equal(result.ux,false);
  assert(!existsSync(join(f.runtime,'ux-options.json')));
  assert.equal(result.thinking,false);
  assert(!existsSync(join(f.runtime,'thinking-options.json')));
  const {settings,blocked}=await readSettings(f.runtime);
  assert(!blocked&&!settings.enabled);
  assert(!existsSync(join(f.runtime,'price-book.json')));
  await f.assertClean();
});
test('migration validates settings shape and damaged JSON before replacing an empty destination',async t=>{
  const f=await setup(t);
  await mkdir(f.runtime);
  await assert.rejects(f.execute('migrate',f.home),/SAME_DIRECTORY/);
  await assert.rejects(f.execute('migrate',f.legacy),/NO_SETTINGS/);
  for (const body of ['{','{"version":12345,"settings":{"enabled":"yes"}}',
    '{"version":1,"settings":{"enabled":true,"unexpected":"PRIVATE"}}',
    '{"version":1,"settings":{"enabled":true,"enabled":false}}']) {
    await writeFile(join(f.oldRuntime,'settings.json'),body);
    await assert.rejects(f.execute('migrate',f.legacy),/IMPORT_INVALID/);
    assert.deepEqual(await readdir(f.runtime),[]);
    await f.assertClean();
  }
});
test('modified active runner is never executed, verified fallback repairs the active pointer',async t=>{
  const f=await setup(t);
  await f.stage();
  f.onBoot=async s=>{await f.store.finishBoot(f.home,s.active);return {ready:true};};
  await f.execute('start');
  await writeFile(join(f.versions,next,'src','runner.mjs'),'changed');
  const diagnostic=await f.execute('diagnose');
  assert.equal(diagnostic.integrity,'INTEGRITY');
  assert.equal((await f.read()).active,next);
  await f.execute('start');
  assert.deepEqual(f.attempts.map(s=>s.active),[next,VERSION]);
  assert.equal((await f.read()).last,'REPAIRED');
  await writeFile(join(f.first,'src','runner.mjs'),'also changed');
  await assert.rejects(f.execute('start'),/INTEGRITY/);
  assert.equal(f.attempts.length,2);
});
test('launch locks, live host and changed shortcuts block uninstall; successful uninstall blocks relaunch until repair',async t=>{
  const f=await setup(t);
  const token='c'.repeat(32);
  const uninstall=()=>f.execute('uninstall',token);
  for (const [lock,code] of [['active.lock',/ADAPTER_RUNNING/],['boot.pid',/LAUNCH_BUSY/],['updates.lock',/MANAGER_BUSY/]]) {
    const unlock=await f.lock(lock);
    await assert.rejects(uninstall(),code);
    await unlock();
  }
  assert.deepEqual(f.operations,[]);
  f.os.running=true;
  await assert.rejects(uninstall(),/DESKTOP_RUNNING/);
  f.os.running=false;
  await assert.rejects(f.execute('uninstall','bad'),/INVALID_TOKEN/);
  assert.deepEqual(f.operations,[]);
  f.links.changed=1;
  await assert.rejects(uninstall(),/LINK_CHANGED/);
  const marker=join(f.home,'uninstall.pending');
  assert(!existsSync(marker));
  f.links.changed=0;
  await uninstall();
  assert.equal(await collect(marker),token);
  for (const cmd of ['safe','apply','enable','migrate','check']) await assert.rejects(f.execute(cmd),/UNINSTALL_PENDING/);
  await assert.rejects(f.execute('start'),/UNINSTALL_PENDING/);
  await f.execute('repair');
  assert.deepEqual(f.operations.slice(-2),['scan','repair']);
  assert(!existsSync(marker));
  await f.assertClean();
});
test('repair can recover an interrupted shortcut transaction but cannot suppress other ownership errors',async t=>{
  const f=await setup(t);
  f.links={error:'LINK_INTERRUPTED'};
  await f.execute('repair');
  assert.deepEqual(f.operations,['scan','repair']);
  f.links={error:'LINK_RECORD_INVALID'};
  await assert.rejects(f.execute('repair'),/LINK_RECORD_INVALID/);
  assert.deepEqual(f.operations,['scan','repair','scan']);
  await f.assertClean();
});

const gone='2147483647',uuid='12345678-0000-0000-0000-0123456789ab';
test('online recovery is diagnosed even mid-exchange without resolving code, links or host',async t=>{
  const f=await setup(t);
  assert.equal((await f.execute('diagnose')).onlineRecovery,false);
  f.probes.length=f.operations.length=0;
  const dir=join(f.home,'online'),marker=join(dir,'switch.json');
  await mkdir(dir);await writeFile(marker,'PRIVATE');
  await rename(f.versions,f.versions+'-fixture');
  await unlink(join(f.home,'current.json'));
  const d=await f.execute('diagnose');
  assert.equal(d.onlineRecovery,true);
  assert.equal(d.last,'UPDATE_RECOVERY');
  assert.doesNotMatch(d.diagnostics,/PRIVATE/);
  for(const cmd of ['start','retry','normal','repair','switch-product','uninstall','check','apply','safe','status']){
    await assert.rejects(f.execute(cmd),/UPDATE_RECOVERY/);
  }
  await assert.rejects(f.execute('recover-online'),/BAD_ACTION/);
  assert.equal(await collect(marker),'PRIVATE');
  assert.deepEqual([...f.probes,...f.operations,...f.attempts],[]);
});

test('detached recovery worker rejects unrelated commands, live hosts and replaced leases before changes',async t=>{
  const f=await withUpdater(t);
  const worker=join(f.legacy,'worker');
  await mkdir(worker);
  const entry=join(worker,'recover-online.mjs');
  await copyFile(new URL('../bootstrap/controller.mjs',import.meta.url),entry);
  for(const name of ['version-store','updates','release-source','product-release','full-update','update-package','update-network','network-env','settings']){
    await copyFile(new URL('../src/'+name+'.mjs',import.meta.url),join(worker,name+'.mjs'));
  }
  const {execute}=await import(pathToFileURL(entry).href);
  const run=(cmd='recover-online',...args)=>execute(f.home,cmd,args,f.stubs);
  await assert.rejects(run('start'),/BAD_ACTION/);
  await assert.rejects(run('recover-online','extra'),/BAD_ACTION/);
  const store=join(f.home,'online'),journal=join(store,'switch.json');
  await mkdir(store);
  await assert.rejects(run(),/NO_JOURNAL/);
  const {recoverOnline}=await import(pathToFileURL(join(worker,'full-update.mjs')).href);
  if(process.platform==='win32')await assert.rejects(recoverOnline(f.home.toLowerCase()),/NO_JOURNAL/);
  await assert.rejects(recoverOnline(parse(f.home).root),/UNSAFE_DIRECTORY/);
  await assert.rejects(recoverOnline('.'),/UNSAFE_DIRECTORY/);
  const redirect=join(f.legacy,'redirect');
  await symlink(f.home,redirect,'junction');
  await assert.rejects(recoverOnline(redirect),/UNSAFE_DIRECTORY/);
  await assert.rejects(recoverOnline(join(redirect,'online')),/UNSAFE_DIRECTORY/);
  await writeFile(journal,'{"id":"../unsafe"}');
  await writeFile(f.active,String(process.pid));
  await assert.rejects(run(),/ADAPTER_RUNNING/);
  await unlink(f.active);
  await writeFile(f.boot,gone);
  await assert.rejects(run(),/MANAGER_BUSY/);
  await unlink(f.boot);
  f.os.running=true;
  await assert.rejects(run(),/DESKTOP_RUNNING/);
  f.os.running=false;f.os.trusted=false;
  await assert.rejects(run(),/DESKTOP_RUNNING/);
  f.os.trusted=true;
  await writeFile(f.update,gone+' '+uuid);
  f.onHost=()=>writeFile(f.update,process.pid+' '+uuid);
  await assert.rejects(run(),/LOCK_CHANGED/);
  assert.equal(await collect(f.update),process.pid+' '+uuid);
  f.onHost=null;
  await writeFile(f.update,gone+' '+uuid);
  await assert.rejects(run(),/UPDATE_RECOVERY/);
  assert.equal(await collect(journal),'{"id":"../unsafe"}');
  assert.equal(existsSync(f.update),false);
  assert.equal(existsSync(join(f.home,'lifecycle.lock')),false);
  assert.ok(f.probes.every(mode=>mode==='host'));
  assert.deepEqual([...f.operations,...f.attempts],[]);
});
async function withLocks(t){
  const f=await setup(t);
  await mkdir(f.runtime);
  f.boot=join(f.home,'boot.pid');
  f.active=join(f.runtime,'active.lock');
  f.update=join(f.home,'updates.lock');
  return f;
}
async function withUpdater(t){
  const f=await withLocks(t);
  // Real updater lease helper, inert host, no download or installation.
  for(const name of ['version-store','updates','release-source','product-release','full-update','update-package','update-network','network-env']){
    await copyFile(new URL('../src/'+name+'.mjs',import.meta.url),join(f.first,'src',name+'.mjs'));
  }
  const state=await f.read();
  state.hashes[VERSION]=await f.store.treeHash(f.first,VERSION);
  await f.store.writeState(f.home,state);
  return f;
}
const sha=data=>createHash('sha256').update(data).digest('hex');
async function queuedProduct(t){
  const f=await withUpdater(t);
  f.online=join(f.home,'online');
  await mkdir(f.online);
  const s=await f.read();
  s.bundle={form:'portable',id:uuid,version:next,queued:true};
  f.pkg=join(f.online,uuid+'.pkg');
  await writeFile(f.pkg,Buffer.from([1,2,3]));
  await f.store.writeState(f.home,s);
  f.stubs.worker=join(f.online,'worker-'+'a'.repeat(64)+'.exe').toUpperCase();
  f.stubs.relaunch=async()=>({simulated:true});
  f.switch=async()=>f.execute('switch-product',gone,gone,sha(JSON.stringify(await f.read())));
  return f;
}
test('cold full handoff recovers abandoned guards first and refuses to dispatch over a live update',async t=>{
  const f=await queuedProduct(t);
  const guard=f.update+'.reclaim';
  f.stubs.handoff=async()=>({simulated:true});
  await writeFile(guard,gone+' '+uuid);
  await writeFile(f.update,process.pid+' '+uuid);
  await assert.rejects(f.execute('start'),/MANAGER_BUSY/);
  await assert.rejects(f.switch(),/MANAGER_BUSY/);
  assert.equal(await collect(f.update),process.pid+' '+uuid);
  await writeFile(f.update,gone+' '+uuid);
  assert.deepEqual(await f.execute('start'),{simulated:true});
  assert.ok(!existsSync(guard)&&!existsSync(f.update));
  await f.assertClean();
});
test('full worker accepts Windows path case changes only, drops a truncated bundle and diagnoses a failed relaunch',async t=>{
  const f=await queuedProduct(t);
  const worker=f.stubs.worker;
  f.stubs.worker=worker.replace('ONLINE','OTHER');
  await assert.rejects(f.switch(),/BAD_ACTION/);
  assert.equal((await f.read()).bundle.queued,true);
  f.stubs.worker=worker;
  f.stubs.relaunch=async()=>{throw Error('RELAUNCH_FAILED')};
  await assert.rejects(f.switch(),/RELAUNCH_FAILED/);
  const state=await f.read();
  assert.equal(state.last,'UPDATE_CORRUPT');
  assert.equal(state.bundle,undefined);
  assert.deepEqual(await readdir(f.online),[]);
  assert.equal((await f.execute('diagnose')).last,'RELAUNCH_FAILED');
  await f.assertClean();
});
test('transient full-worker errors keep the exact queued package, with no raw paths in diagnostics',async t=>{
  const f=await queuedProduct(t);
  const before=await f.read(),bytes=await readFile(f.pkg);
  for(const code of ['EPERM','EBUSY','EACCES']){
    f.hostError=Object.assign(Error('PRIVATE '+f.home),{code});
    await assert.rejects(f.switch(),/MANAGER_BUSY/);
    assert.deepEqual(await f.read(),before);
    assert.deepEqual(await readFile(f.pkg),bytes);
    const report=await f.execute('diagnose');
    assert.equal(report.last,'MANAGER_BUSY');
    assert.doesNotMatch(report.diagnostics,/PRIVATE/);
    assert.deepEqual(Object.keys(JSON.parse(await collect(join(f.runtime,'switch-error.json')))).sort(),['code','state']);
    await f.assertClean();
  }
  f.hostError=null;
  assert.deepEqual(await f.switch(),{simulated:true});
  assert.equal(existsSync(join(f.runtime,'switch-error.json')),false);
});
test('repair detaches missing or damaged rollback metadata only for a verified current program',async t=>{
  const f=await withUpdater(t);
  const backup=join(f.home,'online','backup-'+uuid);
  const restore={id:uuid,hash:'0'.repeat(64),version:next};
  for(const flags of [{testing:'started'},{revert:true},{testing:'ready'}]){
    const s={...await f.read(),...flags,restore};
    await f.store.writeState(f.home,s);
    await f.execute('repair');
    const repaired=await f.read();
    assert.equal(repaired.active,VERSION);
    assert.equal(repaired.last,'UPDATE_RECOVERY');
    assert.ok(!repaired.restore&&!repaired.revert&&!repaired.testing);
    await mkdir(backup,{recursive:true});
    await writeFile(join(backup,'keep.txt'),'preserve');
  }
  assert.equal(await collect(join(backup,'keep.txt')),'preserve');
  const blocked={...await f.read(),testing:'started',restore};
  await f.store.writeState(f.home,blocked);
  await writeFile(join(f.first,'src','runner.mjs'),'edited');
  await assert.rejects(f.execute('repair'),/INTEGRITY/);
  assert.deepEqual(await f.read(),blocked);
});
test('repair reclaims only confirmed dead tickets, preserves safe mode and update preferences, and can repeat',async t=>{
  const f=await withUpdater(t);
  const pref=join(f.home,'updates.json'),safe=join(f.runtime,'SAFE');
  await writeFile(pref,'DO_NOT_EDIT');
  await writeFile(safe,'');
  await writeFile(f.active,gone);
  await writeFile(f.boot,gone);
  await writeFile(f.update,gone+' '+uuid);
  await writeFile(f.update+'.reclaim',gone+' '+uuid);
  assert.equal((await f.execute('diagnose')).stale,true);
  for(let i=0;i<2;i++){
    assert.deepEqual(await f.execute('repair'),{repaired:true});
    for(const path of [f.active,f.boot,f.update,f.update+'.reclaim'])assert(!existsSync(path));
    assert.equal(await collect(pref),'DO_NOT_EDIT');
    assert.equal(await collect(safe),'');
    assert.equal((await f.execute('diagnose')).stale,false);
    await f.assertClean();
  }
});
test('repair checks lone shortcut and update guards without a receipt and never clears a live lock',async t=>{
  const f=await withUpdater(t),guard=f.update+'.reclaim';
  const dir=join(f.home,'backups','links'),lock=join(dir,'commit.lock');
  await mkdir(dir,{recursive:true});await writeFile(lock,'');
  f.links.hasRecord=false;
  await writeFile(guard,process.pid+' '+uuid);
  await assert.rejects(f.execute('repair'),/MANAGER_BUSY/);
  assert.deepEqual(f.operations,[]);
  await writeFile(guard,gone+' '+uuid);
  f.onLinks=async mode=>{if(mode==='repair')throw Error('LINK_BUSY')};
  await assert.rejects(f.execute('repair'),/LINK_BUSY/);
  assert.ok(existsSync(lock)&&existsSync(guard));
  f.onLinks=async mode=>{
    if(mode==='repair'){await unlink(lock);throw Error('NO_LINK_RECORD')}
  };
  await f.execute('repair');
  assert.deepEqual(f.operations,['scan','repair','scan','repair']);
  assert.ok(!existsSync(lock)&&!existsSync(guard));
});
test('repair keeps all PID files for a live host, invalid host response, running updater or modified shortcut',async t=>{
  const f=await withLocks(t);
  await writeFile(f.boot,gone);await writeFile(f.active,gone);
  for(const value of [true,undefined]) {
    f.os.running=value;
    await assert.rejects(f.execute('repair'),/DESKTOP_RUNNING/);
    assert.equal(await collect(f.boot),gone);
  }
  f.os.running=false;
  const live=process.pid+' '+uuid;
  await writeFile(f.update,live);
  await assert.rejects(f.execute('repair'),/MANAGER_BUSY/);
  assert.equal(await collect(f.update),live);
  await unlink(f.update);
  f.links.changed=1;
  await assert.rejects(f.execute('repair'),/LINK_CHANGED/);
  assert.deepEqual(f.operations,['scan']);
  assert.equal(await collect(f.boot),gone);
  assert.equal(await collect(f.active),gone);
});
test('diagnostic and repair reject malformed, hard-linked or ambiguous locks without reporting their contents',async t=>{
  const f=await withLocks(t);
  for(const [file,body] of [[f.active,''],[f.active,'PRIVATE'],[f.active,gone+'\n'],[f.boot,'0'],[f.boot,'0001'],
    [f.boot,'2147483648'],[f.boot,'1'.repeat(128)],[f.update,gone+' '+'-'.repeat(36)],[f.update+'.reclaim','PRIVATE']]){
    await writeFile(file,body);
    const d=await f.execute('diagnose');
    assert.equal(d.lockError,'INVALID_LOCK');
    assert.equal(d.stale,false);
    assert.doesNotMatch(d.diagnostics,/PRIVATE/);
    await assert.rejects(f.execute('repair'),/INVALID_LOCK/);
    assert.equal(await collect(file),body);
    await unlink(file);
  }
  await writeFile(f.active,gone);await link(f.active,f.boot);
  await assert.rejects(f.execute('repair'),/INVALID_LOCK/);
  assert.equal(await collect(f.active),gone);
  assert.equal(await collect(f.boot),gone);
});
test('repair rejects byte-identical replacements or a lock appearing during the host probe',async t=>{
  const f=await withLocks(t);
  for(const file of [f.active,f.boot,f.update,f.update+'.reclaim']){
    const token=file.startsWith(f.update)?gone+' '+uuid:gone;
    await writeFile(file,token);
    f.onHost=async()=>{await rename(file,file+'.old');await writeFile(file,token);};
    await assert.rejects(f.execute('repair'),/LOCK_CHANGED/);
    assert.equal(await collect(file),token);
    await unlink(file);
  }
  f.onHost=()=>writeFile(f.active,String(process.pid));
  await assert.rejects(f.execute('repair'),/LOCK_CHANGED/);
  assert.equal(await collect(f.active),String(process.pid));
  assert.deepEqual(f.operations,[]);
});
test('start preserves modified launch tickets and refuses stale replacements before activation',async t=>{
  const f=await withLocks(t);
  await writeFile(f.boot,gone);
  f.onHost=async()=>{await rename(f.boot,f.boot+'.old');await writeFile(f.boot,gone);};
  await assert.rejects(f.execute('start'),/LOCK_CHANGED/);
  assert.equal(await collect(f.boot),gone);
  assert.deepEqual(f.attempts,[]);
  f.onHost=null;
  f.onBoot=async()=>{
    await rename(f.boot,f.boot+'.prior');
    await writeFile(f.boot,String(process.pid));
    return {ready:true};
  };
  await assert.rejects(f.execute('start'),/LOCK_CHANGED/);
  assert.equal(await collect(f.boot),String(process.pid));
});

test('an installer lease blocks all controller mutations, including independent updates, but allows status probes',async t=>{
  const f=await withLocks(t),dir=join(f.home,'lifecycle.lock'),file=join(dir,'switch-'+uuid);
  await mkdir(dir);
  await writeFile(file,gone);
  for(const cmd of ['start','normal','repair','enable','safe','migrate','apply','restore','uninstall','check','download','install','rollback','cancelInstall']){
    await assert.rejects(f.execute(cmd),/SWITCH_RECOVERY/);
  }
  assert.deepEqual(f.probes,[]);
  assert.deepEqual(f.operations,[]);
  assert.equal((await f.execute('status')).status,'current');
  assert.equal((await f.execute('diagnose')).integrity,'OK');
  assert.deepEqual(await f.execute('probe'),f.os);
  assert.deepEqual(await f.execute('scan'),f.links);
  assert.equal(await collect(file),gone);
});
