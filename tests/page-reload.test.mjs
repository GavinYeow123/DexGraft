// Live reload of a disposable local fixture only. The product's app: guard
// must reject this exact fixture. No real client or profile is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import {syncBuiltinESMExports} from 'node:module';
import {pathToFileURL} from 'node:url';
import {grantFixture,optedIn} from './privacy-fixture.mjs';
import fs,{cp,mkdir,mkdtemp,readFile,readdir,rm,realpath,lstat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,basename,join} from 'node:path';
import {IsolatedWidget,connect,delay,initialPage} from '../src/bridge.mjs';
import {undecided} from '../src/privacy.mjs';
import {defaults,readSettings} from '../src/settings.mjs';
import {verifyReload,reloadedPrivacy,timeoutHistory} from '../src/runner.mjs';
import {withOfflineFixture} from './perf-mount.mjs';

test('document reload rebuilds only the original verified fixture and retires old receipts',
  {skip:process.platform!=='win32',timeout:60000},async t=>{
  const temp=await realpath(tmpdir());
  const profile=await mkdtemp(join(temp,'dg-reload-'));
  t.after(async()=>{
    assert.equal(dirname(await realpath(profile)),temp);
    assert.match(basename(profile),/^dg-reload-\w{6}$/);
    assert(!(await lstat(profile)).isSymbolicLink());
    await rm(profile,{recursive:true,maxRetries:6,retryDelay:300});
  });
  await withOfflineFixture(profile,async({conn,page,fixture,verifyTarget})=>{
    const w=new IsolatedWidget(conn,{settings:defaults,privacy:{...undecided,reviewed:true}});
    await assert.rejects(w.attach(),/FRAME/);
    // Test-only isolated world, with a fixed local URL and no external routes.
    w.mainDocument=async()=>{
      const {frameTree:{frame}}=await conn.send('Page.getFrameTree');
      assert.equal(frame.url,fixture);
      assert(!frame.parentId && frame.id && frame.loaderId);
      return {id:frame.id,loader:frame.loaderId};
    };
    w.attach=async expected=>{
      const frame=await w.mainDocument();
      if(expected)assert.deepEqual(frame,expected);
      const world=await conn.send('Page.createIsolatedWorld',{frameId:frame.id,worldName:'dg-reload-test'});
      w.context=world.executionContextId;
      w.guard='self===top && location.href==='+JSON.stringify(fixture);
      assert.equal(await w.evaluate('true'),true);
      w.document=frame;
    };
    await w.attach();
    assert(await w.mount());
    // Model missed timer ticks in this isolated world alone. A fresh pulse
    // after waking must retain the original UI and its unsaved state.
    await w.evaluate('(()=>{const now=Date.now;Date.now=()=>now()+60000;return true})()');
    await delay(1250);
    assert.equal((await w.pulse()).generation,1);
    const slow=[];
    // Delay one live receipt beyond the transport deadline, with no change
    // to the browser, host URL guard, permissions or real desktop.
    const original=conn.send;
    let first=true;
    conn.send=async function(method,args,limit,onSlow){
      if (first && onSlow) {
        first=false;
        const pending=original.call(this,method,args,limit).then(value=>({value}));
        await delay(4200);
        return onSlow(pending);
      }
      return original.call(this,method,args,limit,onSlow);
    };
    try {
      await w.watchDocuments(async()=>{
        const pulse=await w.pulse();
        assert.equal(pulse.generation,1);
        assert.equal(pulse.mounted,true);
      },verifyTarget,()=>assert.fail(),()=>false,(...event)=>slow.push(event));
    } finally {conn.send=original;}
    assert.deepEqual(slow,[['pulse',1,'recovered']]);
    let runs=0,verified=0,reads=0;
    const count='document.querySelectorAll("[data-pt-stage-one]").length';
    await w.watchDocuments(async()=>{
      const state=await w.pulse();
      assert.equal(state.generation,++runs);
      assert(state.mounted);
      assert.equal(await page(count),1);
      assert.equal(state.hasData,false);
      if(runs>1){
        assert.equal(w.config.privacy.reviewed,false);
        assert.equal(await w.privacyReport(w.config.privacy,runs-1,1,'saved'),false);
        assert.equal(await w.releaseReport({},runs-1,1),false);
        assert.equal(await page('typeof globalThis.__codexPowertoolsStage1'),'undefined');
      }
      if(runs===3){assert(await w.remove());return;}
      const before=w.document;
      await conn.send('Page.reload');
      let ready=false;
      for(let n=0;n<80&&!ready;n++){
        await delay(25);
        ready=(await w.mainDocument()).loader!==before.loader &&
          await page('document.readyState==="complete"').catch(()=>false);
      }
      assert(ready);
      assert.equal(await page(count),0);
      await w.pulse();
      assert.fail('Old isolated world unexpectedly survived');
    },async()=>{await verifyTarget();verified++;},async()=>{reads++;return {settings:defaults,privacy:undecided};},()=>false);
    assert.deepEqual([runs,verified,reads],[3,2,2]);
    assert.equal(await page(count),0);
    // Without a fresh heartbeat, repeated gaps cannot keep an orphan alive.
    assert(await w.mount());
    for(const remaining of [1,0]){
      await w.evaluate('(()=>{const now=Date.now;Date.now=()=>now()+60000;return true})()');
      await delay(1300);
      assert.equal(await page(count),remaining);
    }
  });
});

test('multi-window launch selects a unique focused or visible page and disposes every isolated probe',async()=>{
  const port=32910;
  const page=id=>({id,type:'page',url:'app://-/index.html',webSocketDebuggerUrl:'ws://127.0.0.1:'+port+'/devtools/page/'+id});
  const a=page('1234567890abcdef'),b=page('1234567890abcdee');
  const quick={...a,url:a.url+'?initialRoute=quick-chat'};
  assert.equal(await initialPage([quick,b],port,()=>assert.fail()),b.webSocketDebuggerUrl);
  await assert.rejects(initialPage([a,a],port,()=>assert.fail()),/AMBIGUOUS_PAGE/);
  await assert.rejects(initialPage([a,{...b,webSocketDebuggerUrl:'ws://example.org/'}],port,()=>assert.fail()),/ENDPOINT/);
  await assert.rejects(initialPage([a,b],port,()=>assert.fail(),()=>{throw Error('OWNER_MISMATCH');}),/OWNER_MISMATCH/);
  for (const [first,second,target] of [[2,1,a],[1,2,b],[0,1,b],[0,0],[2,2],[1,1],[2,null],[null,1]]) {
    let closed=0;
    const open=endpoint=>({
      close(){ closed++; },
      send(method,args) {
        if(method==='Page.getFrameTree')return {frameTree:{frame:{url:a.url,id:'main',loaderId:'doc'}}};
        if(method==='Page.createIsolatedWorld')return {executionContextId:42};
        assert.equal(method,'Runtime.evaluate');
        assert.equal(args.contextId,42);
        assert.match(args.expression,/self === top/);
        if(args.expression.includes('document.hasFocus()')) {
          const value=endpoint===a.webSocketDebuggerUrl?first:second;
          if(value===null)throw Error('DISCONNECTED');
          return {result:{value}};
        }
        return {result:{value:true}};
      }
    });
    const choice=initialPage([quick,a,b],port,open);
    if (target) assert.equal(await choice,target.webSocketDebuggerUrl);
    else await assert.rejects(choice,/AMBIGUOUS_PAGE/);
    assert.equal(closed,2);
  }
});

test('reload checks the same listener twice, never follows a changed target or adopts more permissions',async()=>{
  const port=32123,session={port,owner:35};
  const page=id=>({id,type:'page',url:'app://-/index.html',webSocketDebuggerUrl:'ws://127.0.0.1:'+port+'/devtools/page/'+id});
  const original=page('1234567890abcdef'),other=page('1234567890abcdee');
  const connection={open:true,endpoint:original.webSocketDebuggerUrl};
  let checks=0;
  const probe=async args=>{assert.equal(args,session);checks++;};
  await verifyReload(session,connection,probe,async()=>[original]);
  assert.equal(checks,2);
  await assert.rejects(verifyReload(session,connection,probe,async()=>[other]),/TARGET_CHANGED/);
  await verifyReload(session,connection,probe,async()=>[other,original]);
  await assert.rejects(verifyReload(session,connection,probe,async()=>[original,original]),/AMBIGUOUS_PAGE/);
  await assert.rejects(verifyReload(session,connection,probe,async()=>[other,{...original,url:'file:///index.html'}]),/TARGET_CHANGED/);
  await assert.rejects(verifyReload(session,connection,probe,async()=>[{...original,url:'file:///index.html'}]),/NO_APP_PAGE/);
  let times=0;
  await assert.rejects(verifyReload(session,connection,async()=>{if(++times===2)throw Error('OWNER_MISMATCH');},async()=>[original]),/OWNER_MISMATCH/);
  const opted={...undecided,reviewed:true};
  assert.deepEqual(reloadedPrivacy(opted,opted),opted);
  assert.equal(reloadedPrivacy(undecided,opted).reviewed,false);
  assert.equal(reloadedPrivacy(opted,{...opted,history:true}).reviewed,false);
  assert.equal(reloadedPrivacy(opted,undecided).reviewed,false);
});

test('an ordinary missing widget, another frame, unchanged or ambiguous target and stop cannot remount',async()=>{
  const prior={id:'top',loader:'first'};
  const next={id:'top',loader:'second'};
  for(const bad of [prior,{id:'other',loader:'second'},next]){
    const w=new IsolatedWidget({open:true});w.document=prior;
    w.mainDocument=async()=>bad;
    w.mount=()=>assert.fail('no mount');
    const attempt=()=>w.watchDocuments(async()=>{throw Error('WIDGET_GONE')},
      async()=>{throw Error('AMBIGUOUS_PAGE')},()=>assert.fail(),()=>false);
    await assert.rejects(attempt,bad===next?/AMBIGUOUS_PAGE/:/WIDGET_GONE/);
  }
  const w=new IsolatedWidget({open:true});w.document=prior;
  w.mainDocument=async()=>next;
  let stop=false;
  await w.watchDocuments(async()=>{throw Error('CDP_COMMAND')},async()=>{stop=true;},()=>assert.fail(),()=>stop);
  for(const error of ['DISCONNECTED','COMMAND_TIMEOUT','NO_KNOWN_ANCHOR']){
    await assert.rejects(w.watchDocuments(async()=>{throw Error(error)},()=>assert.fail(),()=>assert.fail(),()=>false),{message:error});
  }
});

test('a disconnect while reloading config reaches desktop exit confirmation unless stopped',async()=>{
  for(const stopped of [false,true]){
    const w=new IsolatedWidget({open:true});
    w.document={id:'top',loader:'old'};
    w.mainDocument=async()=>({id:'top',loader:'new'});
    w.attach=async expected=>{w.document=expected;};
    w.mount=()=>assert.fail('never mount after losing the socket');
    let stop=false;
    const attempt=w.watchDocuments(async()=>{throw Error('WIDGET_GONE');},async()=>{},
      async()=>{w.cdp.open=false;stop=stopped;return {};},()=>stop);
    if(stopped)assert.equal(await attempt,undefined);
    else await assert.rejects(attempt,/DISCONNECTED/);
  }
});

test('document churn is bounded and a navigation during world creation cannot reuse a check',async()=>{
  const frame={id:'top',url:'app://-/index.html',loaderId:'one'};
  const calls=[];
  const w=new IsolatedWidget({open:true,send:async(method,args)=>{
    calls.push(method);
    if(method==='Page.getFrameTree')return {frameTree:{frame:{...frame}}};
    if(method==='Page.createIsolatedWorld')return {executionContextId:7};
    assert.equal(method,'Runtime.evaluate');assert.equal(args.contextId,7);
    assert.match(args.expression,/self === top/);
    return {result:{value:true}};
  }});
  await w.attach();
  frame.loaderId='two';
  await assert.rejects(w.attach({id:'top',loader:'one'}),/FRAME_CHANGED/);
  let attempts=0;
  await assert.rejects(w.watchDocuments(async()=>{
    frame.loaderId=String(++attempts);throw Error('CDP_COMMAND');
  },async()=>{},async()=>({settings:defaults,privacy:undecided}),()=>false),/CDP_COMMAND/);
  assert.equal(attempts,4);
  assert.equal(w.generation,3);
  frame.url='https://invalid.example/';
  await assert.rejects(w.mainDocument(),/FRAME/);
});

async function polling(t) {
  const root=await mkdtemp(join(await realpath(tmpdir()),'dg-pulse-'));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:4}));
  const src=join(root,'src'),rt=join(root,'.runtime'),sessions=join(root,'sessions');
  await cp(new URL('../src/',import.meta.url),src,{recursive:true});
  await mkdir(rt);await mkdir(sessions);await grantFixture(rt);
  const {watch}=await import(pathToFileURL(join(src,'runner.mjs')));
  const settings={...defaults,priceUpdates:false};
  const run=async(next,extra={},reader)=>{
    let i=0;
    const widget={generation:2,config:{privacy:optedIn},cdp:{open:true},
      async pulse(){
        assert(i<100,'unexpected extra heartbeat');
        return {settings,mounted:true,active:true,generation:2,epoch:1,transitions:0,kind:'composer',
          ...(await next(i++)??{action:'remove'})};
      },
      async waitForOverview(){await delay(5);},...extra};
    return watch(widget,{switches:0,reloads:0},sessions,reader);
  };
  return {run,rt,settings,sessions};
}

test('a verified mount can pause on ChatGPT beyond the anchor deadline, unknown and startup pages cannot',async t=>{
  const {run,rt}=await polling(t);
  let now=Date.now();
  t.mock.method(Date,'now',()=>now);
  const idle={kind:null,id:null,mounted:false,active:false,standby:true};
  const status=async()=>JSON.parse(await readFile(join(rt,'status.json'),'utf8'));
  await run(async i=>{
    if(!i)return {};
    now+=120000;
    if(i===1)return idle;
    if(i===2){
      const r=await status();
      assert.equal(r.phase,'standby');
      assert.equal(r.data,'paused');
      assert(!r.statsLoaded && !r.rolloutMatched);
      return {epoch:3};
    }
    assert.equal((await status()).phase,'mounted');
  });
  await assert.rejects(run(()=>{now+=120000;return idle;}),/NO_KNOWN_ANCHOR/);
  for(const bad of [{standby:false},{active:true},{kind:'composer'}]){
    await assert.rejects(run(i=>{if(!i)return {};now+=120000;return {...idle,...bad};}),/NO_KNOWN_ANCHOR/);
  }
});

test('a retired generation or invalid dirty counter cannot save or acknowledge preferences',async t=>{
  const {run,rt,settings}=await polling(t);
  const writes=[],file=join(rt,'settings.json');
  const bad=[{generation:1,dirty:3},{generation:'2',dirty:2},
    ...[false,0,-1,'5',1.2,Number.MAX_SAFE_INTEGER+1].map(dirty=>({dirty}))];
  await run(async i=>{
    await assert.rejects(lstat(file),{code:'ENOENT'});
    return bad[i]?{...bad[i],settings:{...settings,enabled:false}}:i===bad.length?{dirty:6,action:'remove'}:undefined;
  },{async settingsSaved(n,ok){writes.push([n,ok]);}});
  assert.deepEqual(writes,[[6,true]]);
  await lstat(file);
  assert.deepEqual((await readSettings(rt)).settings,settings);
});

test('status publication survives PID reuse, failed writes, flushes and renames without deleting other files',async t=>{
  const {run,rt}=await polling(t),file=join(rt,'status.json'),old=file+'.'+process.pid+'.new';
  await writeFile(file,'previous');await writeFile(old,'unrelated');
  const once=()=>run(i=>i?undefined:{});
  const original=fs.open;
  for(const step of ['writeFile','sync','rename']) {
    const fail=async()=>{throw Error('BUSY');};
    const hook=step==='rename'?t.mock.method(fs,'rename',fail):
      t.mock.method(fs,'open',async(path,...args)=>{
        const h=await original(path,...args);
        if(path.startsWith(file+'.')) h[step]=fail;
        return h;
      });
    syncBuiltinESMExports();
    try {await assert.rejects(once(),/BUSY/);}
    finally {hook.mock.restore();syncBuiltinESMExports();}
    assert.equal(await readFile(file,'utf8'),'previous');
    assert.deepEqual((await readdir(rt)).filter(n=>n.startsWith('status.json.')),[basename(old)]);
  }
  await once();
  assert.equal(JSON.parse(await readFile(file,'utf8')).phase,'mounted');
  assert.equal(await readFile(old,'utf8'),'unrelated');
});

test('a failed periodic overview keeps the last snapshot only until a successful rescan',async t=>{
  const {run,sessions}=await polling(t),day=join(sessions,'2025','01','01');
  await mkdir(day,{recursive:true});
  const id='11111111-1111-4111-8111-111111111111',path=join(day,'rollout-test-'+id+'.jsonl');
  const line=(type,payload)=>JSON.stringify({type,payload,timestamp:'2025-01-01T12:00:00Z'})+'\n';
  const usage={input_tokens:10,cached_input_tokens:5,output_tokens:2,total_tokens:12};
  await writeFile(path,line('session_meta',{id})+line('token_usage_record',{
    thread_id:id,turn_id:'turn',response_id:'reply',model:'gpt-5.4',usage,turn_token_usage:usage,thread_token_usage:usage}));
  let now=Date.now(),reads=0;
  t.mock.method(Date,'now',()=>now);
  const reports=[],original=fs.opendir;
  const hook=t.mock.method(fs,'opendir',async(file,...args)=>{
    if(file===sessions && ++reads===2)throw Object.assign(Error('busy'),{code:'EBUSY'});
    return original(file,...args);
  });
  syncBuiltinESMExports();
  try {
    await run(()=>reports.length<3?{overview:{scope:'device',ticket:1,scan:1,period:'all'}}:undefined,{
      async overview(n,data){
        reports.push(data);
        if(reports.length===2)await fs.unlink(path);
        now+=16000;
        return true;
      }
    });
  } finally {hook.mock.restore();syncBuiltinESMExports();}
  assert.equal(reads,3);
  assert.equal(reports[0].files,1);
  assert.equal(reports[0].rows[0].total,12);
  assert.deepEqual(reports[1],{...reports[0],stale:true});
  assert.equal(reports[2].files,0);
  assert(!reports[2].stale);
  const w=new IsolatedWidget({});
  let sent;
  w.evaluate=async expr=>{sent=JSON.parse('['+expr.split('?.overview?.(')[1].slice(0,-1)+']')[1];};
  await w.overview(1,{...reports[1],internal:'private'},1);
  assert.equal(sent.stale,true);
  assert(!Object.hasOwn(sent,'internal'));
});

test('status heartbeat retries only its own transient Windows rename and retains unsent state for the next pulse',
  {skip:process.platform!=='win32'},async t=>{
  const {run,rt}=await polling(t),file=join(rt,'status.json'),rename=fs.rename;
  const attempts=[];
  let busy=6,code='EPERM';
  const hook=t.mock.method(fs,'rename',async(tmp,dest)=>{
    if(dest===file){
      attempts.push(tmp);
      if(busy-->0)throw Object.assign(Error('busy'),{syscall:'rename',path:tmp,dest,code});
    }
    return rename(tmp,dest);
  });
  syncBuiltinESMExports();
  try {
    await writeFile(file,'original');
    await run(async i=>{
      if(i===1) {
        assert.equal(attempts.length,6);
        assert.equal(await readFile(file,'utf8'),'original');
      }
      if(i<2)return {};
    });
    assert.equal(attempts.length,7);
    assert.equal(new Set(attempts).size,7);
    assert.equal(JSON.parse(await readFile(file,'utf8')).phase,'mounted');
    for(code of ['EACCES','EBUSY','EIO']){
      busy=1;
      const once=()=>run(i=>i?undefined:{});
      if(code==='EIO')await assert.rejects(once(),/busy/);
      else await once();
    }
    const {createLease,releaseLease}=await import('../src/version-store.mjs');
    const path=join(rt,'active.lock'),lease=await createLease(path);
    await releaseLease(lease);
    const replacement=await createLease(path);
    code='EPERM';busy=1;
    const before=attempts.length;
    await assert.rejects(run(i=>i?undefined:{},{},lease),/LOCK_CHANGED/);
    assert.equal(attempts.length,before+1);
    await releaseLease(replacement);
    assert.deepEqual((await readdir(rt)).filter(n=>n.startsWith('status.json.')),[]);
  } finally {hook.mock.restore();syncBuiltinESMExports();}
});

test('mounted transport keeps delayed acknowledgements exactly once and resamples stale pulses',async t=>{
  const events=[];
  const native=globalThis.WebSocket;
  t.after(()=>{globalThis.WebSocket=native;});
  // Use real timers with both command kinds in flight on independent sockets.
  globalThis.WebSocket=class extends EventTarget {
    static OPEN=1;
    readyState=1;
    constructor(){super();queueMicrotask(()=>this.dispatchEvent(new Event('open')));}
    send(raw){
      const {id,method,params}=JSON.parse(raw);
      const pulse=params.expression?.includes('?.pulse()');
      events.push(method==='Page.getFrameTree'?'frame':pulse?'pulse':'write');
      const result=method==='Page.getFrameTree'?{frameTree:{frame:{id:'top',loaderId:'a',url:'app://-/index.html'}}}:
        {result:{value:pulse?{alive:true,generation:1,epoch:id}:true}};
      setTimeout(()=>this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({id,result})})),id===1?4200:5);
    }
    close(){this.readyState=3;this.dispatchEvent(new Event('close'));}
  };
  await Promise.all(['pulse','evaluate'].map(async kind=>{
    const conn=await connect('ws://127.0.0.1:12345/devtools/page/abc');
    const w=new IsolatedWidget(conn);
    Object.assign(w,{context:1,guard:'true',generation:1,document:{id:'top',loader:'a'}});
    const history=[];
    const result=await w.watchDocuments(()=>kind==='pulse'?w.pulse():w.settingsSaved(1,true),
      async()=>{await delay(250);},()=>assert.fail(),()=>false,(...entry)=>history.push(entry));
    if(kind==='pulse')assert.equal(result.epoch,3);
    else assert.equal(result,true);
    assert.deepEqual(history,[[kind,1,'recovered']]);
    conn.close();
  }));
  assert.deepEqual(events.sort(),['frame','frame','frame','pulse','pulse','write']);
});

test('timeout recovery rejects stale owners and frames, stops on demand, and bounds failed probes',async()=>{
  for(const mode of ['owner','frame','stop','disconnect','timeout','retry','old','remove','safe','changed']){
    let probes=0,checks=0,samples=0,stop=false;
    const history=[];
    const w=new IsolatedWidget({open:true,slowReceipts:mode!=='old',async send(method,params,bytes,slow){
      if(method==='Page.getFrameTree'){
        probes++;
        if(mode==='timeout'||mode==='retry'&&probes===1)throw Error('COMMAND_TIMEOUT');
        return {frameTree:{frame:{id:mode==='frame'?'other':'top',loaderId:'a',url:'app://-/index.html'}}};
      }
      samples++;
      if(mode==='old'&&samples===1)throw Error('COMMAND_TIMEOUT');
      if(slow)return slow(new Promise(()=>{}));
      return {result:{value:{alive:true,generation:1,action:mode}}};
    }});
    Object.assign(w,{context:1,guard:'true',generation:1,document:{id:'top',loader:'a'}});
    w.mount=()=>assert.fail('must not replace a live document');
    const task=w.watchDocuments(()=>w.pulse(),async()=>{
      checks++;
      if(mode==='owner')throw Error('OWNER_MISMATCH');
      if(mode==='stop')stop=true;
      if(mode==='disconnect')w.cdp.open=false;
      if(mode==='changed')w.generation++;
    },()=>assert.fail(),()=>stop,(...entry)=>history.push(entry));
    const failure={owner:'OWNER_MISMATCH',frame:'FRAME_CHANGED',disconnect:'DISCONNECTED',
      timeout:'COMMAND_TIMEOUT',changed:'FRAME_CHANGED'}[mode];
    if(failure)await assert.rejects(task,{message:failure});
    else if(mode==='stop')assert.equal(await task,undefined);
    else assert.equal((await task).action,mode);
    assert.equal(probes,mode==='timeout'?4:mode==='retry'?2:1);
    assert.equal(checks,['frame','timeout'].includes(mode)?0:1);
    assert.equal(samples,failure||stop?1:2);
    assert.deepEqual(history,[['pulse',probes,stop?'stopped':failure?'failed':'recovered']]);
  }
});

test('mount timeout history is capped, projected and excludes private fields',()=>{
  const row={at:'2026-01-01T00:00:00.000Z',adapter:'0.30.1',command:'pulse',attempts:2,outcome:'recovered'};
  const data=Array.from({length:40},(_,i)=>({...row,adapter:'0.30.'+i,session:'PRIVATE',endpoint:'PRIVATE'}));
  const recent=timeoutHistory(data);
  assert.equal(recent.length,24);
  assert.deepEqual(recent[0],{...row,adapter:'0.30.16'});
  assert(!JSON.stringify(recent).includes('PRIVATE'));
  for(const field of Object.keys(row))assert.deepEqual(timeoutHistory([{...row,[field]:'PRIVATE'}]),[]);
  assert.deepEqual(timeoutHistory([null,{},true,{...row,attempts:5}]),[]);
});

test('a missing action receipt has a hard deadline and a late result cannot restart the monitor',async t=>{
  const now=performance.now.bind(performance);
  let offset=0,ack,actions=0;
  t.mock.method(performance,'now',()=>now()+offset);
  const w=new IsolatedWidget({open:true,slowReceipts:true,send(method,params,bytes,slow){
    assert.equal(method,'Runtime.evaluate');
    actions++;
    return slow(new Promise(done=>{ack=done;}));
  }});
  Object.assign(w,{context:1,guard:'true',generation:1,document:{id:'top',loader:'a'}});
  w.mainDocument=async()=>w.document;
  const events=[];
  const task=w.watchDocuments(()=>w.settingsSaved(1,true),async()=>{
    setImmediate(()=>{offset=16000;});
  },()=>assert.fail(),()=>false,(...row)=>events.push(row));
  await assert.rejects(task,/COMMAND_TIMEOUT/);
  ack({value:{result:{value:true}}});
  await delay(10);
  assert.equal(actions,1);
  assert.deepEqual(events,[['evaluate',1,'failed']]);
});
