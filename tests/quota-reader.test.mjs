import test from 'node:test';
import assert from 'node:assert/strict';
import {QuotaReader} from '../src/quota-reader.mjs';

// All clocks, observations, requests and replies are synthetic. A deferred
// responder can deliberately ignore its aborted signal and finish much later.
const flush=()=>new Promise(done=>setImmediate(done));
const groups=(used=12,end='2026-12-17T00:00:00.000Z')=>[{
  id:'codex',plan:'plus',at:'2026-12-13T00:00:00.000Z',
  windows:[{name:'primary',minutes:10080,resetsAt:end,usedPct:used,remainingPct:100-used}]
}];
const local={files:1,series:[],limited:false};
function fixture({scan=async()=>local,read=async()=>groups(),deliver}={}) {
  const scans=[],reads=[],replies=[],controller=new AbortController();
  let clock=100000;
  const reader=new QuotaReader({
    directory:'synthetic/sessions',signal:controller.signal,now:()=>clock,
    scan:args=>{scans.push(args);return scan(args);},
    read:args=>{reads.push(args);return read(args);}
  });
  const widget={async quotaReport(ticket,report,epoch) {
    replies.push({ticket,report,epoch});
    return deliver?deliver():true;
  }};
  function step({ticket=1,manual=0,epoch=4,generation=1,windows=groups(),settings={},p={},local=true}={}) {
    const pulse={active:true,mounted:true,kind:'composer',overviewHidden:false,
      epoch,quotaRequest:{ticket,manual,local},...p};
    return reader.step(pulse,{enabled:true,quota:true,localStats:true,quotaHistory:true,...settings},
      generation+'/'+epoch,windows,widget);
  }
  return {step,scans,reads,replies,reader,controller,advance:ms=>{clock+=ms;}};
}

test('quota reader is inert without an enabled, mounted, valid quota page',async()=>{
  const f=fixture();
  for(const overrides of [
    {settings:{enabled:false}},{settings:{quota:false}},{p:{mounted:false}},{p:{active:false}},
    {p:{kind:'settings'}},{p:{quotaRequest:null}},{ticket:0},{ticket:-1},{ticket:'1'},
    {ticket:Number.MAX_SAFE_INTEGER+1},{epoch:1.5}
  ]) await f.step({manual:1,...overrides});
  assert.deepEqual([f.scans,f.reads,f.replies],[[],[],[]]);
});

test('local statistics, history and page opt-in are separate from explicit online refresh',async()=>{
  for(const overrides of [
    {settings:{localStats:false}},{settings:{quotaHistory:false}},{local:false},{local:'true'},
    {windows:[]},{windows:null}
  ]) {
    const f=fixture();
    await f.step(overrides);
    assert.equal(f.reads.length,0);
    await f.step({...overrides,manual:1});
    assert.equal(f.scans.length,0);
    assert.equal(f.reads.length,1);
    assert.deepEqual(Object.keys(f.reads[0]),['signal']);
    assert.deepEqual(f.replies,[{ticket:1,epoch:4,report:{kind:'online',manual:1,groups:groups()}}]);
  }
});

test('a local scan is shared in flight; repeated reports and normal heartbeat do not rescan',async()=>{
  const gate=Promise.withResolvers(),f=fixture({scan:()=>gate.promise});
  const first=f.step();
  const second=f.step({windows:groups(35)});
  await flush();
  assert.equal(f.scans.length,1);
  assert.equal(f.scans[0].directory,'synthetic/sessions');
  assert.deepEqual(f.scans[0].windows,groups());
  f.advance(90000);
  await flush();
  assert.equal(f.scans.length,1);
  gate.resolve(local);
  await Promise.all([first,second]);
  assert.deepEqual(f.replies,[{ticket:1,epoch:4,report:{kind:'local',data:local}}]);
  f.advance(59999);
  await f.step({windows:groups(39)});
  assert.equal(f.scans.length,1);
  f.advance(1);
  await f.step({p:{overviewHidden:true}});
  assert.equal(f.scans.length,1);
  await f.step();
  assert.equal(f.scans.length,2);
  assert.equal(f.reads.length,0);
});

test('manual button serial is consumed exactly once, including in-flight duplicates and the 5 s throttle',async()=>{
  const gate=Promise.withResolvers(),f=fixture({read:()=>gate.promise});
  const button=(manual,options={})=>f.step({local:false,manual,...options});
  for(const invalid of [0,-2,1.5,'1',Number.MAX_SAFE_INTEGER+1]) await button(invalid);
  assert.equal(f.reads.length,0);
  const first=button(1),duplicate=button(1);
  await flush();
  assert.equal(f.reads.length,1);
  gate.resolve(groups());
  await Promise.all([first,duplicate]);
  await button(1);
  assert.equal(f.replies.length,1);
  f.advance(4999);
  await button(2);
  assert.deepEqual(f.replies.at(-1).report,{kind:'online',manual:2,error:'QUOTA_BUSY'});
  f.advance(1);
  await button(2);
  assert.equal(f.reads.length,1);
  await button(3);
  assert.equal(f.reads.length,2);
  f.advance(60000);
  await button(3);
  assert.equal(f.replies.length,3);
  assert.equal(f.reads.length,2);
});

test('hidden tab never starts a scan or retries a rejected online request when visible',async()=>{
  const f=fixture();
  await f.step({manual:1,p:{overviewHidden:true}});
  assert.deepEqual([f.scans.length,f.reads.length],[0,0]);
  assert.equal(f.replies[0].report.error,'QUOTA_BUSY');
  await f.step({manual:1});
  assert.deepEqual([f.scans.length,f.reads.length],[1,0]);
  await f.step({manual:2});
  assert.equal(f.reads.length,1);
});

test('ticket, generation or epoch replacement aborts both jobs and drops late success or error',async()=>{
  for (const overrides of [{ticket:2},{epoch:7},{generation:2}]) {
    const scan=Promise.withResolvers(),read=Promise.withResolvers();
    let first=true;
    const f=fixture({scan:()=>first?scan.promise:local,read:()=>read.promise});
    const old=f.step({manual:1});
    await flush();
    first=false;
    await f.step(overrides);
    assert.equal(f.scans[0].signal.aborted,true);
    assert.equal(f.reads[0].signal.aborted,true);
    assert.equal(f.scans[1].signal.aborted,false);
    scan.resolve({files:999});
    read.reject(Error('PRIVATE'));
    await old;await flush();
    assert.deepEqual(f.replies,[{ticket:overrides.ticket??1,epoch:overrides.epoch??4,report:{kind:'local',data:local}}]);
    await f.step({...overrides,manual:2});
    assert.equal(f.reads.length,1);
    assert.equal(f.replies.at(-1).report.error,'QUOTA_BUSY');
  }
});

test('changed reset, period, slot, limit or plan invalidates local scan but not the manual button',async()=>{
  for(const change of [
    w=>{w.windows[0].resetsAt='2026-12-24T00:00:00.000Z';},
    w=>{w.windows[0].minutes=300;},w=>{w.windows[0].name='secondary';},
    w=>{w.id='codex-mini';},w=>{w.plan='pro';}
  ]) {
    const a=Promise.withResolvers(),b=Promise.withResolvers(),r=Promise.withResolvers();
    let n=0;
    const f=fixture({scan:()=>++n===1?a.promise:b.promise,read:()=>r.promise});
    const before=f.step({manual:1});
    await flush();
    const windows=groups();
    change(windows[0]);
    const after=f.step({manual:1,windows});
    await flush();
    assert(f.scans[0].signal.aborted);
    assert(!f.scans[1].signal.aborted);
    assert(!f.reads[0].signal.aborted);
    a.resolve({files:1000});
    await before;
    assert.equal(f.replies.length,0);
    const heartbeat=f.step({manual:1,windows});
    b.resolve(local);
    await Promise.all([after,heartbeat]);
    r.resolve(groups());
    await flush();
    assert.deepEqual(f.replies.map(r=>r.report.kind),['local','online']);
    assert.deepEqual([f.scans.length,f.reads.length],[2,1]);
  }
});

test('disabling local history or losing the window invalidates old data even when the original cycle returns',async()=>{
  for(const state of [{settings:{localStats:false}},{settings:{quotaHistory:false}},{windows:[]},{local:false}]) {
    const gate=Promise.withResolvers(),f=fixture({scan:()=>gate.promise});
    const old=f.step();
    await flush();
    await f.step(state);
    assert(f.scans[0].signal.aborted);
    gate.reject(Error('PRIVATE'));
    await old;
    assert.deepEqual(f.replies,[]);
    await f.step();
    assert.equal(f.scans.length,2);
    assert.deepEqual(f.replies[0].report,{kind:'local',error:'QUOTA_HISTORY'});
  }
});

test('view close, master switches, hot reload and runner cancellation suppress late completions',async()=>{
  for(const close of [
    f=>f.step({p:{quotaRequest:null}}),f=>f.step({settings:{quota:false}}),
    f=>f.step({settings:{enabled:false}}),f=>f.reader.clear(),f=>f.controller.abort()
  ]) {
    const scan=Promise.withResolvers(),read=Promise.withResolvers();
    const f=fixture({scan:()=>scan.promise,read:()=>read.promise});
    const job=f.step({manual:1});
    await flush();
    await close(f);
    assert(f.scans[0].signal.aborted && f.reads[0].signal.aborted);
    scan.reject(Error('PRIVATE'));read.resolve(groups());
    await job;await flush();
    assert.deepEqual(f.replies,[]);
    if(f.controller.signal.aborted) {
      await f.step({ticket:2,manual:2});
      assert.deepEqual([f.scans.length,f.reads.length],[1,1]);
    }
  }
});

test('local failure and widget rejection do not cause a retry loop or forward raw errors',async()=>{
  const f=fixture({scan:()=>{throw Error('PRIVATE');},deliver:async()=>{throw Error('renderer gone');}});
  await f.step();
  await f.step();
  assert.deepEqual(f.replies,[{ticket:1,epoch:4,report:{kind:'local',error:'QUOTA_HISTORY'}}]);
  assert.equal(f.scans.length,1);
  f.advance(60000);
  await f.step();
  assert.equal(f.scans.length,2);
});
test('online failure sends sanitized error codes only and does not replay the failed request',async()=>{
  for(const msg of ['QUOTA_CLI','QUOTA_TIMEOUT','QUOTA_CANCELLED','QUOTA_PROTOCOL','QUOTA_EMPTY',
    'QUOTA_BUSY','PRIVATE','SOME_OTHER_CODE']) {
    const f=fixture({read:async()=>{throw Error(msg);},deliver:async()=>false});
    const expected=msg.startsWith('QUOTA_')?msg:'QUOTA_UNAVAILABLE';
    await f.step({manual:1,local:false});
    f.advance(120000);
    await f.step({manual:1,local:false});
    assert.equal(f.reads.length,1);
    assert.deepEqual(f.replies,[{ticket:1,epoch:4,report:{kind:'online',manual:1,error:expected}}]);
  }
});

test('history check needs an identified local session, a gesture and a matching live binding',async()=>{
  const {HistoryCheck}=await import('../src/quota-reader.mjs');
  const ctl=new AbortController(),calls=[],commits=[];
  const reader=new HistoryCheck({signal:ctl.signal,permit:async()=>true,read:opts=>new Promise(resolve=>calls.push({opts,resolve}))});
  const id='aaaaaaaa-1111-2222-3333-000000000000';
  const p={id,epoch:1,generation:1,kind:'composer',mounted:true,active:true,sessionState:'identified',sessionSource:'composer'};
  const ledger={id,cliVersion:'0.177.4',mergeTimingHistory(id,rows){commits.push(rows);return true;}};
  const poll=(over={},target=ledger)=>reader.step({...p,...over},target);
  assert.equal(poll(),'available');
  assert.equal(poll({timingTicket:1,sessionSource:'sidebar'}),undefined);
  assert.equal(poll({timingTicket:1},{...ledger,cliVersion:'0.176.0'}),undefined);
  assert.equal(calls.length,0);
  assert.equal(poll({timingTicket:1}),'pending');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls[0].opts.threadId,id);
  assert.equal(poll({timingTicket:1}),'pending');
  poll({epoch:2,id:null});
  assert(calls[0].opts.signal.aborted);
  calls[0].resolve([1]);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(commits,[]);
  assert.equal(poll({epoch:3,timingTicket:2}),'pending');
  await new Promise(resolve=>setImmediate(resolve));
  calls[1].resolve([2]);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(poll({epoch:3,timingTicket:2}),'verified');
  assert.deepEqual(commits,[[2]]);
  assert.equal(calls.length,2);
});
