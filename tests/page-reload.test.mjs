// Live reload of a disposable local fixture only. The product's app: guard
// must reject this exact fixture. No real client or profile is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,realpath,lstat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,basename,join} from 'node:path';
import {IsolatedWidget,delay} from '../src/bridge.mjs';
import {undecided} from '../src/privacy.mjs';
import {defaults} from '../src/settings.mjs';
import {verifyReload,reloadedPrivacy} from '../src/runner.mjs';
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
  });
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
  await assert.rejects(verifyReload(session,connection,probe,async()=>[original,other]),/AMBIGUOUS_PAGE/);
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
