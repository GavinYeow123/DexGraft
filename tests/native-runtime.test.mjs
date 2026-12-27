// Isolated Windows transfer with a real Node image, inert launchers, a local
// signed feed and an exact file:// fixture. No installed code or host probe.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs,{mkdtemp,realpath,cp,copyFile,mkdir,readFile,writeFile,rm,readdir} from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {generateKeyPairSync,sign,randomUUID} from 'node:crypto';
import {fork,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {withOfflineFixture} from './perf-mount.mjs';
import {optedIn,grantFixture} from './privacy-fixture.mjs';
import {copyV1Source} from './v1-fixture.mjs';
import {defaults,PRODUCT_VERSION,VERSION,NATIVE_BASE} from '../src/settings.mjs';
import {initialize,createLease,inspectLease,readState,releaseLease,fileDigest,checkLease,locked,writeState,finishBoot} from '../src/version-store.mjs';
import {connect,IsolatedWidget,delay} from '../src/bridge.mjs';
import {applyNative} from '../src/native-transfer.mjs';

import {baseHash,splitProgram} from '../scripts/publish.mjs';
import {digest,packageName} from '../src/update-package.mjs';
import {readPayload} from '../src/product-release.mjs';

const fixture=new URL('./fixture.html',import.meta.url).href;
const oldVersion='0.0.3',oldProduct=PRODUCT_VERSION.split('.')[0]+'.0.0-alpha.4',oldNative='0.0.0.2';
const active=home=>join(home,'.runtime','active.lock');
const guard='self===top && location.href==='+JSON.stringify(fixture);
const text=path=>readFile(path,'utf8');
const read=async file=>JSON.parse(await text(file));
const target={product:PRODUCT_VERSION,version:VERSION,native:true};

// Exercise the shipped watch and lock paths in a managed, empty installation.
// A verified document reload starts a fresh watch on the same widget.
async function trial(t) {
  const home=await mkdtemp(join(await realpath(tmpdir()),'dg-confirm-'));
  t.after(()=>rm(home,{recursive:true,maxRetries:4}));
  const runtime=join(home,'.runtime'),src=join(home,'versions',VERSION,'src'),sessions=join(home,'sessions');
  await mkdir(runtime);await mkdir(sessions);await grantFixture(runtime);
  await cp(new URL('../src/',import.meta.url),src,{recursive:true});
  const s=await initialize(home,VERSION,NATIVE_BASE);
  s.restore={version:oldProduct,id:randomUUID(),hash:'0'.repeat(64)};
  s.testing='started';s.last='VERIFYING_BOOT';
  await writeState(home,s);
  const mine=await createLease(active(home));
  const {watch}=await import(pathToFileURL(join(src,'runner.mjs')));
  const report={connected:true,ownerVerified:true,switches:0,reloads:0},feedback=[];
  const widget={config:{privacy:optedIn},cdp:{open:true},generation:1,liveTrial:true,
    async waitForOverview(){},async liveFeedback(ok){feedback.push(ok);}};
  let clock=0;
  t.mock.method(performance,'now',()=>clock);
  async function tick(at,mounted=true,expectedOwner=mine) {
    clock=at;
    let n=0;
    widget.pulse=async()=>({generation:widget.generation,epoch:1,transitions:0,mounted,
      active:false,settings:{...defaults,enabled:false},action:n++?'remove':null});
    await watch(widget,report,sessions,mine);
    checkLease(active(home),expectedOwner);
    widget.generation++;
    return read(join(runtime,'status.json'));
  }
  return {home,s,mine,feedback,tick,report};
}

if(process.argv[2]!=='fixture-owner'){
  // An open reader can temporarily deny replacement of current.json on
  // Windows. Inject exactly that syscall failure; no other writes are mocked.
  async function denyReplace(t,home,fail,run) {
    const file=join(home,'current.json'),original=fs.rename;
    let count=0;
    const fault=t.mock.method(fs,'rename',async(from,to)=>{
      if(to===file){
        const code=await fail(++count);
        if(code)throw Object.assign(Error('private fixture path'),{syscall:'rename',code,path:from,dest:to});
      }
      return original(from,to);
    });
    syncBuiltinESMExports();
    try{await run();}finally{fault.mock.restore();syncBuiltinESMExports();}
    assert(!(await readdir(home)).some(name=>name.endsWith('.tmp')));
    return count;
  }

  test('boot confirmation survives transient Windows replacement contention without a second heartbeat',async t=>{
    const {home,tick,feedback}=await trial(t);
    let status;
    const calls=await denyReplace(t,home,n=>['EPERM','EACCES','EBUSY'][n-1],async()=>{status=await tick(0);});
    assert.equal((await readState(home)).last,'BOOT_OK');
    assert.equal(calls,4);
    assert.equal(status.boot.retries,0);
    assert.equal(status.boot.attempts[0].replaceRetries,3);
    assert.equal(status.boot.attempts[0].replaceIssue,'EBUSY');
    assert.deepEqual(feedback,[true]);
    assert.equal(status.confirmError,undefined);
    assert(!JSON.stringify(status).includes('private fixture path'));
  });

  test('boot confirmation bounds persistent contention and defers to the next healthy retry',async t=>{
    const {home,tick,feedback}=await trial(t);
    let status;
    const calls=await denyReplace(t,home,()=>'EPERM',async()=>{status=await tick(0);});
    assert.equal(calls,6);
    assert.equal(status.boot.attempts[0].replaceRetries,5);
    assert.equal(status.boot.attempts[0].operation,'rename');
    assert.equal(status.confirmError,'EPERM');
    assert.deepEqual(feedback,[]);
    assert.equal((await readState(home)).testing,'started');
    assert.equal((await tick(14_999)).boot.attempts.length,1);
    assert.equal((await tick(15_000)).boot.state,'confirmed');
    assert.equal((await readState(home)).last,'BOOT_OK');
    assert.deepEqual(feedback,[true]);
  });

  test('boot confirmation never replaces a changed state after a busy rename',async t=>{
    const {home,tick,feedback,s}=await trial(t);
    const changed={...s,held:oldProduct};
    let status;
    const calls=await denyReplace(t,home,async n=>{
      if(n===1){
        await writeFile(join(home,'current.json'),JSON.stringify(changed));
        return 'EPERM';
      }
    },async()=>{status=await tick(0);});
    assert.equal(calls,1);
    assert.equal(status.confirmError,'STATE_CHANGED');
    assert.deepEqual(await readState(home),changed);
    assert.deepEqual(feedback,[]);
  });

  test('boot confirmation cannot publish after another reader replaces the lease, even with the same pid',async t=>{
    const {home,mine,s}=await trial(t);
    let next;
    const calls=await denyReplace(t,home,async n=>{
      if(n===1){
        await releaseLease(mine);
        next=await createLease(active(home));
        return 'EPERM';
      }
    },()=>assert.rejects(finishBoot(home,VERSION),/LOCK_CHANGED/));
    assert.equal(calls,1);
    checkLease(active(home),next);
    assert.deepEqual(await readState(home),s);
  });

  test('boot confirmation rejects replacement before the first heartbeat, even by the same pid',async t=>{
    const {home,mine,tick,s,feedback}=await trial(t);
    await releaseLease(mine);
    const other=await createLease(active(home));
    const status=await tick(0,true,other);
    assert.equal(status.confirmError,'LOCK_CHANGED');
    assert.deepEqual(await readState(home),s);
    assert.deepEqual(feedback,[]);
    assert(!JSON.stringify(status).includes(JSON.stringify(mine.file)));
    assert(!JSON.stringify(status).includes(mine.stamp));
  });

  test('boot confirmation retains the original owner across a lost lock and a same-pid retry',async t=>{
    const {home,mine,tick,s,feedback}=await trial(t);
    await writeState(home,{...s,testing:'ready'});
    assert.equal((await tick(0)).confirmError,'STATE_CHANGED');
    await writeState(home,s);
    await releaseLease(mine);
    assert.equal((await tick(15_000,true,null)).confirmError,'LOCK_CHANGED');
    assert.deepEqual(await readState(home),s);
    const other=await createLease(active(home));
    const status=await tick(30_000,true,other);
    assert.equal(status.confirmError,'LOCK_CHANGED');
    assert.equal(status.boot.state,'failed');
    assert.deepEqual(status.boot.attempts.map(row=>row.issue),['STATE_CHANGED','LOCK_CHANGED','LOCK_CHANGED']);
    assert.deepEqual(await readState(home),s);
    assert.deepEqual(feedback,[]);
  });

  test('boot confirmation rechecks the original lease after preparing the durable marker',async t=>{
    const {home,mine,s}=await trial(t);
    const open=fs.open;
    let next;
    const fault=t.mock.method(fs,'open',async(file,...args)=>{
      if(file.startsWith(join(home,'current.json.'))&&args[0]==='wx'){
        await releaseLease(mine);
        next=await createLease(active(home));
      }
      return open(file,...args);
    });
    syncBuiltinESMExports();
    try{await assert.rejects(finishBoot(home,VERSION,mine),/LOCK_CHANGED/);}
    finally{fault.mock.restore();syncBuiltinESMExports();}
    assert(next);
    checkLease(active(home),next);
    assert.deepEqual(await readState(home),s);
    assert(!(await readdir(home)).some(name=>name.endsWith('.tmp')));
  });

  test('boot confirmation respects the real manager lease and 15s retry across a document reload',async t=>{
    const {home,feedback,tick}=await trial(t);
    let busy;
    await locked(home,async holder=>{
      busy=await tick(0);
      checkLease(holder.file,holder);
      assert.equal(busy.confirmError,'MANAGER_BUSY');
      assert.equal((await readState(home)).testing,'started');
    });
    // The normal transfer's 10s observation window cannot see this retry.
    await tick(10_000);
    assert.equal((await readState(home)).last,'VERIFYING_BOOT');
    assert.deepEqual(feedback,[]);
    assert.equal(busy.boot.state,'retry');
    assert.equal(busy.boot.retryMs,15_000);
    assert.equal((await tick(14_999)).boot.attempts.length,1);
    const done=await tick(15_000);
    assert.equal((await readState(home)).last,'BOOT_OK');
    assert.equal((await readState(home)).testing,undefined);
    assert.equal(done.confirmError,undefined);
    assert.equal(done.boot.state,'confirmed');
    assert.equal(done.boot.retries,1);
    assert.deepEqual(done.boot.attempts,[{atMs:0,durationMs:0,issue:'MANAGER_BUSY'},{atMs:15_000,durationMs:0}]);
    assert.deepEqual((await tick(35_000)).boot,done.boot);
    assert.deepEqual(feedback,[true]);
    t.diagnostic('Controlled monotonic clock: '+JSON.stringify(done.boot));
  });

  test('boot confirmation observes a delayed healthy heartbeat and never acknowledges an unstarted trial',async t=>{
    const {home,s,feedback,tick,report}=await trial(t);
    await writeState(home,{...s,testing:'ready'});
    await tick(0,false);
    report.ownerVerified=false;
    await tick(2_000);
    report.ownerVerified=true;
    report.connected=false;
    await tick(5_000);
    report.connected=true;
    const rejected=await tick(9_000);
    assert.deepEqual(feedback,[]);
    assert.equal(rejected.confirmError,'STATE_CHANGED');
    assert.deepEqual(rejected.boot.attempts,[{atMs:9_000,durationMs:0,issue:'STATE_CHANGED'}]);
    assert.equal((await readState(home)).testing,'ready');
    await writeState(home,s);
    const recovered=await tick(24_000);
    assert.equal(recovered.boot.state,'confirmed');
    assert.equal((await readState(home)).last,'BOOT_OK');
    assert.deepEqual(feedback,[true]);
  });

  test('boot confirmation caps retries, keeps the trial recoverable and never logs arbitrary errors',async t=>{
    const {home,feedback,tick}=await trial(t);
    const original=fs.readFile;
    let failures=0;
    const fault=t.mock.method(fs,'readFile',async(path,...args)=>{
      if(path===join(home,'powertools.json')){failures++;throw Error('PRIVATE_THREAD_NAME');}
      return original(path,...args);
    });
    syncBuiltinESMExports();
    try{
      for(const at of [0,15_000,30_000,60_000]){
        const status=await tick(at);
        assert.equal(status.confirmError,'LOCAL_ERROR');
        assert(!JSON.stringify(status).includes('PRIVATE_THREAD_NAME'));
        if(at>=30_000){
          assert.equal(status.boot.state,'failed');
          assert.equal(status.boot.retries,2);
          assert.equal(status.boot.attempts.length,3);
          assert.equal(status.boot.retryMs,undefined);
        }
      }
    }finally{fault.mock.restore();syncBuiltinESMExports();}
    assert.equal(failures,3);
    assert.deepEqual(feedback,[]);
    assert.equal((await readState(home)).restore.version,oldProduct);
    assert.equal((await readState(home)).testing,'started');
    assert.equal((await readState(home)).last,'VERIFYING_BOOT');
  });
}

async function oldReader(){
  const [request]=await once(process,'message');
  const home=process.cwd(),runtime=join(home,'.runtime');
  const {endpoint,key,context,document}=request;
  const conn=await connect(endpoint);
  const config={settings:defaults,privacy:optedIn};
  const widget=Object.assign(new IsolatedWidget(conn,config),{context,guard,document});
  widget.mainDocument=async()=>{
    const {frameTree:{frame}}=await conn.send('Page.getFrameTree');
    assert.equal(frame.url,fixture);
    return {id:frame.id,loader:frame.loaderId};
  };
  const mine=await createLease(active(home));
  const adapter={runtime,version:oldVersion,native:oldNative,product:oldProduct,config:async()=>config};
  const session={owner:123,created:123456,port:Number(new URL(endpoint).port),version:'test'};
  const issues=[],failed=[];
  const run=()=>applyNative({adapter,widget,session,candidate:target,mine,key,diagnose:(s,timing)=>{
    issues.push(s);failed.push({issue:s,...timing});
  },
    stopped:()=>false,verify:async()=>assert.deepEqual(await widget.mainDocument(),document)});
  try{
    assert(await widget.mount());
    // A rejected owner check in the new process must restore the old files,
    // reader, lease and renderer without terminating the fixture.
    session.created++;
    assert.equal(await run(),false);
    checkLease(active(home),mine);
    assert.equal((await readState(home)).active,oldVersion);
    assert.equal((await widget.pulse()).generation,widget.generation);
    assert.equal((await readdir(join(home,'online'))).includes('switch.json'),false);
    assert.equal(issues.pop(),'PEER_OWNER');
    session.created--;
    // A panel reopened during staging must not cause a blind mount.
    const evaluate=widget.evaluate.bind(widget);
    let busy=true;
    widget.evaluate=async expr=>busy && expr.includes('canApply')?false:evaluate(expr);
    assert.equal(await run(),false);
    assert.equal(issues.pop(),'PAGE_BUSY');
    assert.equal((await readState(home)).active,oldVersion);
    checkLease(active(home),mine);
    busy=false;
    // Simulate a lost successor after it takes the lease, before commit.
    await writeFile(join(runtime,'fixture-crash'),'');
    assert.equal(await run(),false);
    checkLease(active(home),mine);
    assert.equal((await readState(home)).active,oldVersion);
    assert.equal((await widget.pulse()).generation,widget.generation);
    assert.equal(await text(join(runtime,'fixture-crash')),'owned');
    await rm(join(runtime,'fixture-crash'));
    assert.equal(issues.pop(),'CLAIM');
    let blocked=2;
    widget.evaluate=async expr=>expr.includes('canApply') && blocked-->0?false:evaluate(expr);
    assert(await run());
    assert(blocked<0);
    assert.deepEqual(issues,[]);
    const peer=await inspectLease(active(home));
    assert.notEqual(peer.pid,process.pid);
    process.send({pid:peer.pid,failed});
  }finally{
    conn.close();
    if((await inspectLease(active(home)))?.pid===process.pid)await releaseLease(mine);
    process.disconnect();
  }
}

if(process.argv[2]==='fixture-owner'&&process.send)await oldReader();
else test('native package reuses or downloads Node, transfers the writer and survives old process exit',
  {skip:process.platform!=='win32',timeout:120000},async t=>{
    const lab=await mkdtemp(join(await realpath(tmpdir()),'dg-native-'));
    const home=join(lab,'home'),runtime=join(home,'.runtime'),store=join(home,'online');
    const next=join(lab,'next'),sessions=join(lab,'empty','sessions'),profile=join(lab,'browser');
    t.after(()=>rm(lab,{recursive:true,maxRetries:6,retryDelay:300}));
    for(const dir of [sessions,profile,runtime,store])await mkdir(dir,{recursive:true});
    const {privateKey,publicKey}=generateKeyPairSync('ed25519');
    const key=publicKey.export({format:'pem',type:'spki'});
    const hash=await fileDigest(process.execPath);
    const image=join(store,'worker-'+hash+'.exe');
    await copyFile(process.execPath,image);
    assert.equal(await fileDigest(image),hash);
    for(const root of [next,home]){
      const current=root===next,version=current?VERSION:oldVersion;
      const src=join(root,'versions',version,'src');
      // Keep this component-specific path runnable after the release switches
      // to full images above 24 MiB. Use real readers, both pilot modules and
      // the five base plates. verify-online covers the entire shipping tree.
      await copyV1Source(src,{legacyArt:true});
      for(const path of ['bootstrap','licenses','runtime'])await mkdir(join(root,path));
      for(const file of ['Launcher.exe','Maintenance.exe','bootstrap/controller.mjs','bootstrap/version-store.mjs',
        'LICENSE','THIRD_PARTY_NOTICES.md','PRIVACY.md','START-HERE.txt','licenses/Node-LICENSE.txt',
        'licenses/Node-extra.txt','licenses/agy-powertools-LICENSE.txt'])await writeFile(join(root,file),'fixture '+version);
      await copyFile(process.execPath,join(root,'runtime','node.exe'));
      if(!current){
        const path=join(src,'settings.mjs');
        await writeFile(path,(await text(path)).replace("'"+VERSION+"'","'"+version+"'").replace(PRODUCT_VERSION,oldProduct).replace(NATIVE_BASE,oldNative));
      }
      // Home is a synthetic directory. The new reader may only see our
      // fixture URL, dummy identity, empty log root and offline preferences.
      const bridge=join(src,'bridge.mjs');
      await writeFile(bridge,(await text(bridge)).replace(/export function appURL\(value\) \{[\s\S]*?\n\}/,
        'export function appURL(value){return value==='+JSON.stringify(fixture)+';}'));
      await writeFile(join(src,'windows.ps1'),`param($Mode,$OwnerId,$Port)
        if($Mode -ne 'check' -or $OwnerId -ne 123){exit 2}
        '{"verified":true,"created":123456}'`);
      await writeFile(join(src,'release-source.mjs'),'export const RELEASE={};');
      const path=join(src,'native-transfer.mjs');
      await writeFile(path,(await text(path)).replace("process.send('owned');",
        "if(existsSync(join(runtime,'fixture-crash'))){(await import('node:fs')).writeFileSync(join(runtime,'fixture-crash'),'owned');process.exit(9);} process.send('owned');"));
      await initialize(root,version,current?NATIVE_BASE:oldNative);
    }
    await grantFixture(runtime);
    const script=fileURLToPath(new URL('../scripts/native-build.ps1',import.meta.url));
    execFileSync('pwsh',['-NoProfile','-NonInteractive','-Command',
      '. $env:LAB_SCRIPT; New-DexGraftArchive -Directory $env:LAB_TREE -Destination $env:LAB_ZIP'],
      {windowsHide:true,env:{...process.env,LAB_SCRIPT:script,LAB_TREE:next,LAB_ZIP:join(lab,'next.zip')}});
    const zip=await readFile(join(lab,'next.zip'));
    const {parts,runtime:node,components}=splitProgram(zip);
    assert.equal(components.core.bytes,parts.length);
    assert(parts.length>0 && parts.length<=24*1024*1024,'exercise the legacy component reader');
    t.diagnostic('Native component fixture bytes: '+parts.length);
    const row=(name,b)=>({name,bytes:b.length,sha256:digest(b)});
    const prefix='DexGraft-'+PRODUCT_VERSION;
    const m={schema:1,product:'DexGraft/windows-x64',version:PRODUCT_VERSION,adapter:VERSION,native:NATIVE_BASE,
      baseHash:await baseHash(next),handoff:1,components,
      portable:row(prefix+'-Portable-x64.zip',zip),setup:row(prefix+'-Setup-x64.exe',Buffer.from('fixture')),
      incremental:row(packageName(VERSION),Buffer.from('fixture'))};
    const raw=Buffer.from(JSON.stringify(m));
    const assets=new Map([['dexgraft-release.json',raw],['dexgraft-release.sig',sign(null,raw,privateKey)],
      [components.core.name,parts],[components.runtime.name,node]]);
    const calls=[];
    const source={repo:'fixture/only',product:true,publicKey,fetcher:async url=>{
      const name=url.split('/').pop();
      if(name==='latest'||url.includes('per_page=')){
        const release={tag_name:'v'+PRODUCT_VERSION,prerelease:false,draft:false,
          assets:[...assets].map(([name,b])=>({name,state:'uploaded',size:b.length}))};
        return Response.json(name==='latest'?release:[release]);
      }
      calls.push(name);
      assert(assets.has(name));
      return new Response(assets.get(name));
    }};
    const {perform}=await import(pathToFileURL(join(home,'versions',oldVersion,'src','lifecycle.mjs')));
    const act=(action,value,expected)=>perform({runtime,action,value,expected,source});
    await act('channel','stable');
    await act('autoCheck',false);
    const bin=join(home,'runtime','node.exe');
    await writeFile(bin,'different old image');
    node[0]^=1;
    assert.equal((await act('download',PRODUCT_VERSION)).error,'UPDATE_DIGEST');
    node[0]^=1;
    assert.equal((await act('download',PRODUCT_VERSION)).nativePending,true);
    assert.equal(calls.at(-1),components.runtime.name);
    await readPayload(home,(await readState(home)).bundle,key,async({m})=>assert.equal(m.components.nodeHash,hash));
    await copyFile(process.execPath,bin);
    calls.length=0;
    assert.equal((await act('download',PRODUCT_VERSION)).nativePending,true);
    assert.deepEqual(calls.filter(n=>n.endsWith('.bin')),[components.core.name]);
    const result=await act('install',undefined,PRODUCT_VERSION);
    assert(result.nativeCandidate&&!result.hotCandidate);
    assert(!(await act('status')).nativeCandidate);
    const pending=await readState(home);
    await readPayload(home,pending.bundle,key,async({m})=>assert.equal(m.components.nodeHash,hash));
    await withOfflineFixture(profile,async({conn,page,verifyTarget})=>{
      await verifyTarget();
      const {frameTree:{frame}}=await conn.send('Page.getFrameTree');
      const world=await conn.send('Page.createIsolatedWorld',{frameId:frame.id,worldName:'dg-real-transfer'});
      const draft='document.querySelector("[contenteditable]")';
      const before=await page('performance.timeOrigin');
      await page(draft+'.textContent="before";'+draft+'.focus();window.stream=0;setInterval(()=>document.querySelector("main p").textContent=String(++stream),20)');
      const child=fork(new URL(import.meta.url),['fixture-owner'],{cwd:home,execPath:image,execArgv:[],
        windowsHide:true,stdio:['ignore','ignore','inherit','ipc'],
        env:{...process.env,CODEX_HOME:dirname(sessions),NODE_OPTIONS:'',NODE_PATH:'',CODEX_THREAD_ID:''}});
      const exit=once(child,'exit');
      const answer=once(child,'message');
      child.send({key,context:world.executionContextId,endpoint:conn.endpoint,document:{id:frame.id,loader:frame.loaderId}});
      try{
        const [{pid,failed}]=await Promise.race([answer,exit]);
        assert.equal((await exit)[0],0);
        assert(pid);
        const count=await page('stream');
        const began=performance.now();
        const status=()=>read(join(runtime,'status.json')).catch(()=>({}));
        for(let i=0;i<100&&(await readState(home)).testing;i++)await delay(100);
        const final=await readState(home);
        const observedMs=Math.round(performance.now()-began);
        if(final.last!=='BOOT_OK'){
          const {handoff,boot,confirmError}=await status();
          t.diagnostic('Normal observation expired: '+JSON.stringify({observedMs,handoff,boot,confirmError}));
        }
        assert.equal(final.last,'BOOT_OK');
        assert.equal(final.active,VERSION);
        assert.equal(final.restore.version,oldProduct);
        assert.equal((await inspectLease(active(home))).pid,pid);
        await delay(250);
        assert(await page('stream')>count);
        assert.equal(await page('performance.timeOrigin'),before);
        assert.equal(await page(draft+'.textContent'),'before');
        assert.equal(await page('document.activeElement==='+draft),true);
        assert.equal(await page('document.querySelectorAll("[data-pt-stage-one]").length'),1);
        assert.equal((await read(join(runtime,'status.json'))).adapterPid,pid);
        await verifyTarget();
        const report=await read(join(runtime,'status.json'));
        const {boot,handoff}=report;
        assert.deepEqual(failed.map(row=>row.issue),['PEER_OWNER','PAGE_BUSY','CLAIM']);
        for(const row of failed){
          assert.deepEqual(Object.keys(row).sort(),['elapsedMs','issue','stage']);
          assert(Number.isSafeInteger(row.elapsedMs)&&row.elapsedMs>=0);
        }
        assert.deepEqual(failed.map(row=>row.stage),['PEER_START','PAGE_BUSY','CLAIM']);
        assert.deepEqual(Object.keys(handoff).sort(),['claimMs','commitMs','mountMs','ownerMs','pageMs','stateMs']);
        for(const ms of Object.values(handoff))assert(Number.isSafeInteger(ms)&&ms>=0);
        assert.equal(boot.state,'confirmed');
        assert.equal(boot.retries,0);
        assert.equal(boot.attempts.length,1);
        const [first]=boot.attempts;
        // A status poll can briefly keep current.json open on Windows.
        const fields=['atMs','durationMs'];
        if(first.replaceRetries!==undefined){
          fields.push('replaceIssue','replaceRetries');
          assert(Number.isInteger(first.replaceRetries)&&first.replaceRetries>=1&&first.replaceRetries<=5);
          assert(['EPERM','EACCES','EBUSY'].includes(first.replaceIssue));
        }
        assert.deepEqual(Object.keys(first).sort(),fields);
        assert(Number.isSafeInteger(first.atMs)&&first.atMs>=0);
        assert(Number.isSafeInteger(first.durationMs)&&first.durationMs>=0);
        assert.equal(report.confirmError,undefined);
        t.diagnostic('Native handoff: '+JSON.stringify({observedMs,failed,handoff,boot}));
      }finally{
        await writeFile(join(runtime,'SAFE'),'');
        for(let i=0;i<100&&await inspectLease(active(home));i++)await delay(100);
        assert.equal(await inspectLease(active(home)),null);
      }
    });
  });
