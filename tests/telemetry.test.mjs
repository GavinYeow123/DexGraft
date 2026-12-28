import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MULTI_MODEL } from '../src/speed.mjs';
import { Ledger, findRollout } from '../src/telemetry.mjs';

const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const stamp=sec=>new Date(Date.UTC(2026,11,12,0,0,sec)).toISOString();
const row=(sec,type,payload)=>({timestamp:stamp(sec),type,payload});
const event=(sec,type,data={})=>row(sec,'event_msg',{type,...data});
const tokens=n=>({input_tokens:n*8,cached_input_tokens:n*3,output_tokens:n*2,total_tokens:n*10});
const record=(sec,n,turn='a')=>row(sec,'token_usage_record',{
  thread_id:id,turn_id:turn,response_id:`r${n}`,model:'test-model',
  usage:tokens(n),turn_token_usage:tokens(n),thread_token_usage:tokens(n)
});
const report=(sec,n)=>event(sec,'token_count',{info:{
  last_token_usage:tokens(n),total_token_usage:tokens(n),model_context_window:100,
  last_usage_includes_reasoning:true
}});
function ledger(...rows) {
  const result=new Ledger(id);
  for (const item of [row(0,'session_meta',{id}),...rows]) result.ingest(JSON.stringify(item));
  return result;
}

test('rollout discovery accepts the next UTC date and only falls back to a plain flat archive',async t=>{
  const {mkdtemp,mkdir,writeFile,rm,rmdir,link,symlink,unlink}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const root=await mkdtemp(join(tmpdir(),'pt-discovery-')),sessions=join(root,'sessions');
  t.after(()=>rm(root,{recursive:true,force:true}));
  const archive=join(root,'archived_sessions'),now=Date.parse('2024-02-28T23:10:00Z');
  const lookup=()=>findRollout(id,sessions,undefined,now);
  const name='rollout-test-'+id+'.jsonl',active=join(sessions,'2024','02','29');
  for(const path of [active,join(sessions,'2024','03','01'),join(sessions,'2023','02','29')]) {
    await mkdir(path,{recursive:true});
    await writeFile(join(path,name),'');
  }
  const archived=join(archive,name);
  await mkdir(archive);
  await writeFile(archived,'');
  assert.equal(await lookup(),join(active,name));
  await unlink(join(active,name));
  assert.equal(await lookup(),archived);
  const duplicate=join(archive,'rollout-second-'+id+'.jsonl');
  await writeFile(duplicate,'');
  await assert.rejects(lookup(),/AMBIGUOUS_LOG/);
  await unlink(duplicate);
  await link(archived,join(root,'other'));
  await assert.rejects(lookup(),/INVALID_LOG/);
  await unlink(archived);
  await rmdir(archive);
  await symlink(active,archive,'junction');
  await assert.rejects(lookup(),/INVALID_LOG/);
});

test('reordered top-level and nested types use the bounded projection without exposing message text',()=>{
  const log=new Ledger(id),privateText='PRIVATE'.repeat(150);
  const reorder=({payload,timestamp,type})=>JSON.stringify({payload,other:{type:'compacted',privateText},timestamp,type});
  for(const item of [row(0,'session_meta',{id}),record(1,2)])log.ingest(reorder(item));
  log.ingest(JSON.stringify({other:{payload:{type:'irrelevant'},privateText},...report(2,2)}));
  assert.equal(log.view().context.tokens,20);
  const completed=event(3,'item_completed',{thread_id:id,turn_id:'a',
    item:{body:privateText,id:'compaction',type:'ContextCompaction'}});
  log.ingest(JSON.stringify(completed));
  assert.equal(log.audit.completedItems,1);
  log.ingest(reorder(row(4,'unknown',report(4,5).payload)));
  assert.equal(log.view().context,null);
  assert.doesNotMatch(JSON.stringify(log.view()),/PRIVATE/);
});

test('response history is bounded, distinct and independent of cumulative reports',()=>{
  const log=ledger();
  for (let n=1;n<=15;n++) {
    log.apply(record(n,n));
    log.apply(report(n,n));
    log.apply(record(n,n));
  }
  const history=log.view().recentResponses;
  assert.equal(history.length,12);
  assert.deepEqual(history[0],{at:stamp(4),input:32,cached:12,total:40});
  assert.equal(history.at(-1).total,150);
  log.apply(record(16,16));
  assert.equal(history.at(-1).total,150);
});

test('a matched but regressing total cannot override the last response, including with analysis off',()=>{
  const u=(input,cached,output)=>({input_tokens:input,cached_input_tokens:cached,output_tokens:output,total_tokens:input+output});
  const first=u(900,600,200),last=u(900,600,100),bad=u(400,400,80);
  for(const options of [{},{speed:false,localStats:false,modelCache:false}]){
    const log=new Ledger(id,options);
    const emit=item=>log.ingest(JSON.stringify(item));
    emit(row(0,'session_meta',{id}));
    const push=(sec,usage,turn,thread)=>{
      const response=record(sec,sec);
      Object.assign(response.payload,{usage,turn_token_usage:turn,thread_token_usage:thread});
      emit(response);
      emit(event(sec+1,'token_count',{info:{last_token_usage:usage,total_token_usage:thread,
        model_context_window:10000,last_usage_includes_reasoning:true}}));
    };
    push(1,first,first,first);
    push(3,last,bad,bad);
    const v=log.view();
    assert.deepEqual([v.last.total,v.last.hitPct,v.context.tokens,v.paired],[1000,66.67,1000,true]);
    assert.deepEqual([v.turn,v.thread,v.invalidTurn,v.invalidThread],[null,null,true,true]);
    // A divergent subsequent count cannot supply a substitute total.
    emit(event(5,'token_count',{info:{last_token_usage:last,total_token_usage:first,
      model_context_window:10000,last_usage_includes_reasoning:true}}));
    assert.equal(log.view().thread,null);
    // A missed response can leave a larger gap without invalidating either range.
    const recovered=u(6000,4000,800);
    push(6,last,recovered,recovered);
    const next=log.view();
    assert.deepEqual([next.turn.total,next.thread.total],[6800,6800]);
    assert(!next.invalidTurn && !next.invalidThread);
  }
});

test('only a suspect scope is hidden, checking fields, previous valid samples and nested turns independently',()=>{
  const log=ledger(record(1,9));
  const push=(n,turn,thread,key='a')=>{
    const r=record(n,1,key);
    Object.assign(r.payload,{response_id:'item'+n,turn_token_usage:turn,thread_token_usage:thread});
    log.apply(r);
    return log.view();
  };
  // Non-cached input alone drops from 45 to 40, even though the total increases.
  const bad=push(2,{...tokens(10),cached_input_tokens:40},tokens(12));
  assert.deepEqual([bad.invalidTurn,bad.turn,bad.thread.total],[true,null,120]);
  assert(!bad.invalidThread);
  const still=push(3,tokens(8),tokens(11));
  assert(still.invalidTurn && still.invalidThread);
  log.apply(event(4,'task_started',{turn_id:'b'}));
  assert(!log.view().invalidTurn && log.view().invalidThread);
  const reset=push(5,tokens(1),tokens(15),'b');
  assert.deepEqual([reset.turn.total,reset.thread.total],[10,150]);
  const nested=push(6,tokens(20),tokens(18),'b');
  assert.deepEqual([nested.turn.total,nested.thread,nested.invalidThread],[200,null,true]);
  assert(!nested.invalidTurn);
  const missing=push(7,{...tokens(21),cached_input_tokens:undefined},tokens(30),'b');
  assert.equal(missing.turn.cached,null);
  assert(!missing.invalidTurn && !missing.invalidThread);
  const known=push(8,{...tokens(22),cached_input_tokens:59},tokens(31),'b');
  assert(known.invalidTurn && !known.invalidThread);
});

test('missing or malformed counters do not suppress a separately identified response or revive old totals',()=>{
  for (const field of ['turn_token_usage','thread_token_usage']) {
    const row=record(3,2);
    row.payload[field]=field==='turn_token_usage'?{...tokens(2),total_tokens:17}:null;
    const log=ledger(record(1,1),report(2,1),row,report(4,2));
    const view=log.view();
    assert.deepEqual([view.last.total,view.context.tokens,view.paired],[20,20,true]);
    if (field==='turn_token_usage') {
      assert.deepEqual([view.turn,view.invalidTurn,view.thread.total],[null,true,20]);
      assert(!view.invalidThread);
    } else {
      assert.deepEqual([view.thread,view.invalidThread,view.turn.total],[null,true,20]);
      assert(!view.invalidTurn);
      assert.equal(view.context.quality,'last-only');
    }
    log.apply(record(5,3));
    assert.equal(log.view().thread.total,30);
    assert.equal(log.view().turn.total,30);
  }
  for (const invalid of [{response_id:null},{turn_id:null},{thread_id:null},{usage:{...tokens(2),total_tokens:99}}]) {
    const bad=record(3,2);
    Object.assign(bad.payload,{turn_token_usage:null,...invalid});
    assert.equal(ledger(bad).view().last,null);
  }
});

test('withdrawing a conflicted response hides all scopes and allows a fresh cumulative baseline',()=>{
  const log=ledger(record(1,9),report(2,9));
  log.apply(newRecord(2,2,'r9'));
  const withdrawn=log.view();
  assert.deepEqual([withdrawn.last,withdrawn.turn,withdrawn.thread],[null,null,null]);
  log.apply(record(3,2));
  log.apply(report(4,2));
  const next=log.view();
  assert.deepEqual([next.last.total,next.turn.total,next.thread.total],[20,20,20]);
  assert(!next.invalidTurn && !next.invalidThread);
});

test('identical replays with no usable cumulative counters do not withdraw a valid single',()=>{
  const rec=record(1,1);
  rec.payload.turn_token_usage=rec.payload.thread_token_usage=null;
  const v=ledger(rec,report(2,1),rec).view();
  assert(v.paired && !v.contextConflict && v.invalidThread && v.invalidTurn);
  assert.equal(v.last.total,10);
});

test('report-only totals are checked without seeding the independent response series',()=>{
  const log=ledger(report(1,7),report(2,6));
  assert.equal(log.view().context.tokens,60);
  assert.equal(log.view().thread,null);
  assert.equal(log.view().invalidThread,true);
  log.apply(record(3,1));
  assert.equal(log.view().thread.total,10);
  assert(!log.view().invalidThread);
});

test('dynamic quota history follows only a known reset cycle, empty reports clear prior windows',()=>{
  const log=ledger();
  const quota=(n,reset,extra={})=>event(n,'token_count',{rate_limits:{
    limit_id:'sample',burst:{used_percent:n,window_minutes:30,resets_at:reset},primary:null,...extra
  }});
  const burst=()=>log.view().windows[0].windows[0];
  for (let n=1;n<=15;n++) log.apply(quota(n,1900000000));
  assert.deepEqual(burst().history,Array.from({length:12},(_,i)=>i+4));
  log.apply(quota(16,1900001800));
  assert.equal(burst().history,undefined);
  log.apply(quota(17,null));
  log.apply(quota(18,null));
  assert.equal(burst().history,undefined);
  log.apply(quota(20,null,{burst:null}));
  log.apply(quota(19,null));
  assert.deepEqual(log.view().windows,[]);
});

test('account-like labels and non-window fields do not enter the view',()=>{
  const data={used_percent:2};
  const log=ledger(event(1,'token_count',{rate_limits:{limit_id:id,primary:data}}),
    event(2,'token_count',{rate_limits:{limit_id:'sample',secondary:data,
      'acct-private':data,[id]:data,'<markup>':data,credits:{balance:2}}}));
  const view=log.view();
  assert.equal(view.windows.length,1);
  assert.deepEqual(view.windows[0].windows.map(w=>w.name),['secondary']);
  assert.doesNotMatch(JSON.stringify(view),/private|aaaaaaaa|markup|balance/);
});

test('quota trends reset on plan changes and ignore non-public plan labels',()=>{
  const quota=plan=>event(1,'token_count',{rate_limits:{limit_id:'sample',plan_type:plan,
    primary:{used_percent:20,window_minutes:300,resets_at:1900000000}}});
  const log=ledger(quota('plus'),quota('pro'));
  assert.equal(log.view().windows[0].plan,'pro');
  assert.equal(log.view().windows[0].windows[0].history,undefined);
  log.apply(quota('private-field'));
  assert.doesNotMatch(JSON.stringify(log.view()),/private-field/);
});

test('late counts cannot revive compacted or retired responses',()=>{
  const log=ledger(record(1,1),report(2,1),event(3,'context_compacted'),report(4,1));
  assert.equal(log.view().context,null);
  log.apply(record(5,2));
  log.apply(report(6,2));
  log.apply(report(2,1));
  assert.equal(log.view().context.tokens,20);
  log.apply(event(7,'task_started',{turn_id:'b'}));
  log.apply(report(8,2));
  log.apply(record(9,3,'a'));
  assert.equal(log.view().paired,false);
  assert.equal(log.view().turn,null);
  assert.equal(log.view().context.at,stamp(6));
  assert.equal(log.view().thread.total,20);
});

test('legacy reports and task timestamps remain distinct, including after compaction',()=>{
  const legacy=report(1,1);
  delete legacy.payload.info.last_usage_includes_reasoning;
  const log=ledger(legacy,event(2,'task_complete',{turn_id:'old'}));
  assert.equal(log.view().context.quality,'reported-only');
  assert.equal(log.view().last,null);
  assert.equal(log.view().asOf,stamp(1));
  assert.equal(log.view().stateAt,stamp(2));
  log.apply(row(3,'compacted',{}));
  log.apply(legacy);
  assert.equal(log.view().context,null);
  log.apply(report(4,2));
  assert.equal(log.view().context.tokens,20);
});

test('changed models do not inherit stale effort or regress on delayed events',()=>{
  const log=ledger(row(1,'turn_context',{turn_id:'a',model:'m1',effort:'high'}),
    event(4,'thread_settings_applied',{thread_settings:{model:'m2'}}),
    event(3,'thread_settings_applied',{thread_settings:{model:'m1',reasoning_effort:'low'}}),
    event(6,'task_complete',{turn_id:'a'}),event(5,'task_started',{turn_id:'a'}));
  const view=log.view();
  assert.deepEqual([view.model,view.effort,view.state,view.stateAt],['m2',null,'task_complete',stamp(6)]);
});

test('aborted sidebar lookup stops before touching its root',async()=>{
  await assert.rejects(findRollout(id,'synthetic-not-a-directory',AbortSignal.abort()),{name:'AbortError'});
});

test('sidebar metadata skips context, usage history, paths and quota snapshots',()=>{
  const log=new Ledger(id,{metadataOnly:true});
  log.apply(row(0,'session_meta',{id,cwd:'private-directory'}));
  log.apply(record(1,1));
  log.ingest(JSON.stringify(report(2,1)));
  log.apply(event(3,'token_count',{rate_limits:{primary:{used_percent:30}}}));
  assert.deepEqual(log.view(),{modelAt:stamp(1),model:'test-model',effort:null,state:null,stateAt:null});
  assert.equal(log.audit.counts,0);
  assert.equal(log.project,null);
  assert.equal(log.rates.size,0);
  assert.equal(log.recentResponses.length,0);
});

test('a new model waits for its own response before pairing a repeated count',()=>{
  const log=ledger(record(1,1),report(2,1),event(3,'thread_settings_applied',{thread_settings:{model:'m2'}}),
    report(4,1),event(5,'thread_settings_applied',{thread_settings:'malformed'}));
  assert.equal(log.view().paired,false);
  assert.equal(log.view().context.at,stamp(2));
  const next=record(6,2);
  next.payload.model='m2';
  log.apply(next);
  log.apply(report(7,2));
  assert.equal(log.view().paired,true);
});

const done=(sec,turn='a',duration=30000,extra={})=>
  event(sec,'task_complete',{turn_id:turn,duration_ms:duration,...extra});
function cumulative(sec,turn,response,output,model='model-a') {
  const item=record(sec,1,turn);
  Object.assign(item.payload,{response_id:response,model,turn_token_usage:tokens(output/2),
    thread_token_usage:tokens(output/2)});
  return item;
}
const unavailable={current:null,points:[],latest:null,samples:[],average:null,peak:null};

test('turn speed joins final cumulative output to whole-turn time and counts reasoning once',()=>{
  const a=cumulative(1,'a','first',300);
  const b=cumulative(2,'a','second',900);
  b.payload.turn_token_usage.reasoning_output_tokens=200;
  const end=done(30,'a',30000,{time_to_first_token_ms:5000});
  const log=ledger(a,a,b,report(3,1),a);
  assert.deepEqual(log.view().speed,unavailable);
  log.apply(end);
  log.apply(end);
  log.apply(b);
  const sample={at:stamp(30),model:'model-a',output:900,reasoning:200,
    durationMs:30000,firstTokenMs:5000,rate:30};
  assert.deepEqual(log.view().speed,{current:null,points:[],latest:{...sample,toolCalls:null},samples:[sample],average:30,peak:30});
  log.apply(event(31,'task_started',{turn_id:'b'}));
  assert.deepEqual(log.view().speed.latest,{...sample,toolCalls:null});
  log.apply(cumulative(32,'b','first',400,'model-b'));
  log.apply(done(40,'b',10000));
  const {latest,samples,average,peak}=log.view().speed;
  assert.deepEqual(samples.map(s=>s.model),['model-a','model-b']);
  assert.deepEqual([latest.rate,latest.reasoning,latest.firstTokenMs,average,peak],[40,null,null,32.5,40]);
});

test('late finishes and late usage fill their own turns without moving the active cursor back',()=>{
  const a=cumulative(2,'a','two',900);
  const b=cumulative(32,'b','one',600);
  const log=ledger(a,b,done(40,'b',10000),done(30),cumulative(1,'a','one',300));
  assert.deepEqual(log.view().speed.samples.map(s=>s.rate),[30,60]);
  assert.equal(log.view().speed.latest.at,stamp(40));
  assert.equal(log.view().turn.output,600);
  log.apply(done(41,'c',2000));
  assert.equal(log.view().speed.latest,null);
  log.apply(cumulative(42,'c','one',100));
  log.apply(cumulative(43,'c','two',160));
  assert.deepEqual(log.view().speed.samples.map(s=>s.rate),[30,60,80]);
  const inverse=ledger(done(30),b,done(40,'b',10000),a,a);
  assert.deepEqual(inverse.view().speed.samples.map(s=>s.rate),[30,60]);
  assert.equal(inverse.view().turn.output,600);
});

test('no rate can be inferred from timestamps, a different turn, missing keys, legacy totals or TTFT',()=>{
  const item=cumulative(1,'a','one',900);
  for (const events of [
    [item,event(30,'task_complete',{turn_id:'a',time_to_first_token_ms:100})],
    [item,done(30,'b')],[item,done(30,null)],[item,done(30,'')],
    [item,{...done(30),timestamp:'invalid'}],[{...item,timestamp:null},done(30)],
    [event(1,'task_started',{turn_id:'a'}),report(2,3),done(30)],
    [item,event(30,'turn_aborted',{turn_id:'a',duration_ms:5000})]
  ]) assert.deepEqual(ledger(...events).view().speed,unavailable);
  for (const key of ['thread_id','turn_id','response_id','turn_token_usage']) {
    const copy=structuredClone(item);
    delete copy.payload[key];
    assert.deepEqual(ledger(copy,done(30)).view().speed,unavailable);
  }
  const minimal=row(1,'token_usage_record',{thread_id:id,turn_id:'a',response_id:'one',
    turn_token_usage:{output_tokens:900}});
  assert.equal(ledger(minimal,done(30)).view().speed.latest.rate,30);
  const log=ledger(item,done(30),event(31,'task_started',{turn_id:'b'}),
    event(32,'task_complete',{duration_ms:1000}));
  assert.equal(log.view().speed.latest,null);
  assert.equal(log.view().speed.samples.length,1);
});

test('invalid timing, zero output, malformed or conflicting counters stay unavailable',()=>{
  const item=cumulative(1,'a','one',900);
  for (const invalid of [0,-1,1.25,Number.MAX_SAFE_INTEGER+1,'1000',null,NaN,Infinity]) {
    assert.deepEqual(ledger(item,done(30,'a',invalid)).view().speed,unavailable);
    const bad=structuredClone(item);
    bad.payload.turn_token_usage={output_tokens:invalid};
    assert.deepEqual(ledger(bad,done(30)).view().speed,unavailable);
  }
  for (const fields of [{reasoning_output_tokens:901},{reasoning_output_tokens:-1},
      {total_tokens:1},{input_tokens:-1},{cached_input_tokens:1e6}]) {
    const bad=structuredClone(item);
    Object.assign(bad.payload.turn_token_usage,fields);
    assert.deepEqual(ledger(bad,done(30)).view().speed,unavailable);
  }
  for (const bad of [cumulative(2,'a','one',1200),cumulative(2,'a','two',800),done(31,'a',31000)]) {
    assert.deepEqual(ledger(item,done(30),bad).view().speed,unavailable);
  }
  for (const ttft of [-1,30001,1.5,'5000']) {
    const value=ledger(item,done(30,'a',30000,{time_to_first_token_ms:ttft})).view().speed.latest;
    assert.deepEqual([value.rate,value.firstTokenMs],[30,null]);
  }
});

test('failure and interruption veto a sample before or after its completion event',()=>{
  const item=cumulative(1,'a','one',900);
  for (const failure of [event(3,'turn_aborted',{turn_id:'a',duration_ms:2000}),
    event(3,'turn_aborted'),event(3,'error',{turn_id:'a'}),event(3,'error'),
    done(3,'a',30000,{error:{message:'PRIVATE'}}),done(3,'a',30000,{status:'failed'}),
    done(3,'a',30000,{success:false})]) {
    assert.deepEqual(ledger(item,failure,done(30)).view().speed,unavailable);
    assert.deepEqual(ledger(item,done(30),failure).view().speed,unavailable);
  }
  const log=ledger(item,done(30),cumulative(31,'b','one',900),event(32,'turn_aborted'));
  assert.equal(log.view().speed.latest,null);
  assert.equal(log.view().speed.samples.length,1);
  const partial=row(31,'token_usage_record',{thread_id:id,turn_id:'b',response_id:'one',
    turn_token_usage:{output_tokens:60}});
  const failed=ledger(item,done(30),partial,event(32,'error'),done(33,'b',1000));
  assert.equal(failed.view().speed.latest,null);
  assert.deepEqual(failed.view().speed.samples.map(s=>s.output),[900]);
});

test('protocol aliases share the join and an embedded completion error is a failure',()=>{
  const log=ledger(event(1,'turn_started',{turn_id:'a'}),cumulative(2,'a','r',900));
  assert.equal(log.view().state,'started');
  log.ingest(JSON.stringify(event(30,'turn_complete',{
    turn_id:'a',error:null,duration_ms:30000,time_to_first_token_ms:0
  })));
  log.apply(done(31));
  assert.equal(log.view().state,'task_complete');
  assert.equal(log.view().speed.latest.rate,30);
  assert.equal(log.view().speed.latest.firstTokenMs,0);
  log.apply(done(32,'a',30000,{error:{message:'PRIVATE'}}));
  assert.equal(log.view().state,'error');
  assert.deepEqual(log.view().speed,unavailable);
  assert.doesNotMatch(JSON.stringify(log.view()),/PRIVATE/);
});

test('speed never pairs inherited or foreign records and does not expose private identifiers',()=>{
  const child='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const log=new Ledger(child);
  const foreign=cumulative(1,'private-turn','private-response',2000,'account-private');
  log.apply(row(0,'session_meta',{id:child,forked_from_id:id,source:{subagent:{}}}));
  log.apply(row(0,'session_meta',{id}));
  log.apply(foreign);
  log.apply(done(2,'private-turn',100));
  const own=cumulative(3,'private-turn','private-response',120,'account-private');
  own.payload.thread_id=child;
  log.apply(own);
  log.apply(done(4,'private-turn',500,{thread_id:id}));
  log.apply(foreign);
  assert.deepEqual(log.view().speed,unavailable);
  log.apply(done(5,'private-turn',2000,{thread_id:child}));
  const value=log.view().speed;
  assert.deepEqual([value.latest.rate,value.latest.model,value.samples.length],[60,null,1]);
  assert.doesNotMatch(JSON.stringify(value),/private|aaaaaaaa|bbbbbbbb/);
  const side=new Ledger(child,{metadataOnly:true});
  side.apply(row(0,'session_meta',{id:child}));
  side.apply(own);
  side.apply(done(5,'private-turn',2000));
  assert.equal(side.speeds,undefined);
  assert.equal(side.view().speed,undefined);
});

test('mixed models are marked and history is bounded, immutable across refreshes and replay-safe',()=>{
  const log=ledger(cumulative(1,'a','one',100),cumulative(2,'a','two',300,'model-b'),done(30));
  const first=log.view().speed;
  assert.equal(first.latest.model,MULTI_MODEL);
  for (let i=1;i<=60;i++) {
    log.apply(cumulative(31+2*i,'turn-'+i,'r',i*2));
    log.apply(done(32+2*i,'turn-'+i,1000));
  }
  log.apply(cumulative(200,'a','one',100));
  log.apply(done(201,'a',1000));
  assert.deepEqual(log.view().speed.samples.map(s=>s.rate),Array.from({length:12},(_,i)=>(49+i)*2));
  assert.deepEqual([first.latest.rate,first.samples.length,log.view().speed.average,log.view().speed.peak],
    [10,1,109,120]);
  assert.ok(log.speeds.turns.size<=24);
});

test('tied completion times use first sight of the turn, pending turns do not revive stale rates',()=>{
  const log=ledger(cumulative(1,'a','r',300),cumulative(1,'b','r',900),done(2,'b'),done(2,'a'));
  assert.deepEqual(log.view().speed.samples.map(s=>s.rate),[10,30]);
  log.apply(event(3,'task_complete',{duration_ms:2000}));
  for (let i=4;i<=40;i++) log.apply(cumulative(i,'pending-'+i,'r',10));
  assert.equal(log.view().speed.latest,null);
  assert.equal(log.view().speed.samples.length,2);
});

test('context deltas need consecutive exact responses, precise time and an unbroken pairing',()=>{
  const baseline=()=>ledger(record(1,1),report(2,1),record(3,2),report(4,2));
  const log=baseline();
  assert.equal(log.view().context.delta,10);
  log.apply(record(5,3));
  assert(!log.view().paired);
  assert.equal(log.view().context.delta,null,'an unpaired snapshot must not carry the last change');
  log.apply(record(6,4));
  log.apply(report(7,4));
  assert.equal(log.view().context.delta,null,'missing context between responses');
  const divergent=report(9,5);
  divergent.payload.info.total_token_usage=tokens(100);
  log.apply(record(8,5));
  log.apply(divergent);
  assert.equal(log.view().context.quality,'last-only');
  assert.equal(log.view().context.delta,null);
  log.apply(record(10,6));
  log.apply(report(11,6));
  assert.equal(log.view().context.delta,null);
  for(const item of [{...record(5,3),timestamp:null},{...report(6,3),timestamp:undefined}]){
    const q=baseline();
    q.apply(item.type==='token_usage_record'?item:record(5,3));
    q.apply(item.type==='event_msg'?item:report(6,3));
    assert.equal(q.view().context.delta,null);
  }
  const replay=baseline(),conflict=record(5,2);
  conflict.payload.usage=tokens(8);
  replay.apply(conflict);
  assert.equal(replay.view().context.delta,null);
  replay.apply(report(6,2));
  replay.apply(record(7,3));
  replay.apply(report(8,3));
  assert.equal(replay.view().context.delta,null,'an inconsistent duplicate must not reset the baseline');
  const late=baseline();
  late.apply(record(5,3));
  late.apply(conflict);
  late.apply(report(7,3));
  assert.equal(late.view().context.delta,null,'a replay can disqualify the previous reading while the new report is pending');
  const pending=baseline(),special=record(5,8);
  special.payload.kind='compaction';
  pending.apply(special);
  pending.apply(record(6,3));
  pending.apply(report(7,3));
  assert.equal(pending.view().context.delta,null,'compaction spending can arrive before its marker');
});

test('context-only reads preserve paired changes without inventing a compaction reference from capacity',()=>{
  const q=new Ledger(id,{speed:false,compaction:false,modelCache:false,localStats:false});
  const last=report(4,2);
  last.payload.info.auto_compact_token_limit=90;
  for(const r of [row(0,'session_meta',{id}),record(1,1),report(2,1),record(3,2),last])q.ingest(JSON.stringify(r));
  assert.equal(q.view().context.delta,10);
  assert.equal(q.view().autoCompactThreshold,null);
  assert.doesNotMatch(JSON.stringify(q.view().context),/limit|prefix|threshold/i);
});

test('context delta deduplicates reports, preserves zero and resets on discontinuities',()=>{
  const log=ledger(record(1,1),report(2,1));
  const delta=()=>log.view().context?.delta;
  assert.equal(delta(),null);
  log.apply(record(3,3));
  log.apply(report(4,3));
  log.apply(report(5,3));
  assert.equal(delta(),20);
  log.apply(record(6,2));
  log.apply(report(7,2));
  assert.equal(delta(),-10);
  log.apply(record(8,2,'b'));
  log.apply(report(9,2));
  assert.equal(delta(),0);
  const resized=report(10,2);
  resized.payload.info.model_context_window=200;
  log.apply(resized);
  assert.equal(delta(),null);
  log.apply(report(11,2));
  assert.equal(delta(),null);
  log.apply(event(12,'context_compacted'));
  log.apply(record(13,4,'b'));
  log.apply(report(14,4));
  assert.equal(delta(),null);
  log.apply(report(15,5)); // mismatched
  assert.equal(log.view().context,null);
  log.apply(record(16,5,'b'));
  log.apply(report(17,5));
  assert.equal(delta(),null);
  const changed=record(18,6,'b');
  changed.payload.model='new-model';
  log.apply(changed);
  log.apply(report(19,6));
  assert.equal(delta(),null);
  assert.equal(ledger(report(1,2),report(2,3)).view().context.delta,null);
});

const start=(sec,turn='a',data={})=>event(sec,'task_started',{turn_id:turn,...data});
const live=log=>log.view().speed;
const tool=(sec,key,type='function_call',extra={})=>row(sec,'response_item',{type,
  name:'PRIVATE-name',arguments:'PRIVATE-arguments',call_id:key,...extra});
const foreignId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

test('tool counts use start ownership, not the number of responses, repeated envelopes or outputs',()=>{
  const first=tool(1,'PRIVATE-id','function_call',{arguments:'PRIVATE'.repeat(1024)});
  const log=ledger(start(0),first,tool(2,'second','custom_tool_call',{turn_id:'a'}),
    tool(3,'third','web_search_call'),tool(4,null,'web_search_call'),tool(5,'fifth'),
    tool(6,'ignored','function_call_output'),tool(7,'ignored','message'),first,
    tool(7,'PRIVATE-id'),tool(7,'foreign','function_call',{thread_id:foreignId}),
    {...tool(7,'foreign-envelope'),thread_id:foreignId},tool(7,'other-turn','function_call',{turn_id:'other'}),
    cumulative(8,'a','usage',160));
  assert.equal(live(log).current.toolCalls,5);
  assert.ok(!Object.hasOwn(live(log).points[0],'toolCalls'));
  log.apply(done(9,'a',9000));
  log.apply(start(10,'b'));
  log.ingest(JSON.stringify(tool(11,'PRIVATE-id'))); // re-stamped replay across turns
  log.apply(cumulative(12,'b','usage',42));
  assert.deepEqual([live(log).latest.toolCalls,live(log).current.toolCalls],[5,0]);
  assert.ok(!Object.hasOwn(live(log).samples[0],'toolCalls'));
  assert.doesNotMatch(JSON.stringify(log.view()),/PRIVATE|foreign|other-turn|call_id/);
  assert.doesNotMatch(JSON.stringify([...log.speeds.toolIds]),/PRIVATE/);
});

test('unavailable tool totals do not masquerade as zero or invalidate valid speed samples',()=>{
  const own=cumulative(6,'a','usage',60);
  for (const rows of [
    [],[tool(1,'early'),start(0)],[start(0),tool(1,'s'),tool(2,'s','custom_tool_call')],
    [start(0),tool(2,'later'),tool(1,'earlier')],
    [start(0),tool(2,null),tool(2,null)],
    [start(0),tool(1,'key','function_call',{arguments:'x'.repeat(70000)})],
    [start(0),{...tool(2,'key'),timestamp:'invalid'}],
    [start(0),{...tool(2,'key','function_call',{turn_id:'a'}),turn_id:'b'}],
    [start(0),tool(1,'key','function_call',{turn_id:'invalid id'})],
    [start(0),tool(1,'key','function_call',{turn_id:'a'}),start(3,'b')]
  ]) {
    const log=ledger(...rows,own,done(7,'a',6000));
    assert.deepEqual([live(log).latest.rate,live(log).latest.toolCalls],[10,null]);
  }
  const late=ledger(start(0),own,done(7,'a',6000));
  assert.equal(live(late).latest.toolCalls,0);
  late.apply(tool(3,'new','function_call',{turn_id:'a'}));
  assert.equal(live(late).latest.toolCalls,null);
  const cut=ledger(start(0),own);
  cut.ingest(JSON.stringify(tool(7,'new')).slice(0,-1));
  assert.equal(live(cut).current.toolCalls,null);
});

test('tools skip parent history, disabled readers and metadata-only readers',()=>{
  const log=new Ledger(id);
  for (const item of [row(0,'session_meta',{id,forked_from_id:foreignId}),start(1),tool(2,'parent'),
      cumulative(3,'a','owned',120),done(4),start(5,'b'),tool(6,'owned'),cumulative(7,'b','r',80)]) {
    log.ingest(JSON.stringify(item));
  }
  assert.deepEqual([live(log).latest.toolCalls,live(log).current.toolCalls,log.audit.toolItems],[null,1,1]);
  for (const options of [{metadataOnly:true},{speed:false}]) {
    const side=new Ledger(id,options);
    for (const item of [row(0,'session_meta',{id}),start(1),tool(2,'x'),record(3,3)]) side.ingest(JSON.stringify(item));
    assert.equal(side.audit.toolItems,0);
    assert.equal(side.view().speed,undefined);
  }
});

test('tool projection selects only event identity, skipping argument, name and nested secrets',async()=>{
  const {projectLine}=await import('../src/rollout.mjs');
  const item=tool(1,'key','custom_tool_call',{input:{secret:'PRIVATE-content',call_id:'PRIVATE-embedded'},
    turn_id:'a',thread_id:id,output:'PRIVATE-output'});
  const projected=projectLine(JSON.stringify(item),'response_item');
  assert.deepEqual({...projected.payload},{type:'custom_tool_call',call_id:'key',thread_id:id,turn_id:'a'});
  assert.doesNotMatch(JSON.stringify(projected),/PRIVATE/);
  assert.equal(projectLine(JSON.stringify(item),'response_item',true),null);
  assert.throws(()=>projectLine('{"type":"response_item","payload":{"type":"function_call","call_id":"x","call_id":"x"}}','response_item'));
});

test('current uses each cumulative snapshot once, freezes on waits and settles separately',()=>{
  const first=cumulative(3,'a','x',120);
  first.payload.turn_token_usage.reasoning_output_tokens=24;
  const log=ledger(start(1),first,first,report(9,1));
  const point={at:stamp(3),model:'model-a',output:120,reasoning:24,durationMs:2000,rate:60,responses:1};
  assert.deepEqual(live(log),{...unavailable,current:{...point,toolCalls:0},points:[point]});
  log.apply(cumulative(11,'a','y',320,'model-b'));
  const next={at:stamp(11),model:MULTI_MODEL,output:320,reasoning:null,durationMs:10000,rate:32,responses:2};
  assert.deepEqual(live(log),{...unavailable,current:{...next,toolCalls:0},points:[point,next]});
  log.apply(done(12,'a',16000));
  assert.equal(live(log).latest.rate,20);
  log.apply(start(13));
  log.apply(cumulative(14,'a','z',400));
  assert.equal(live(log).current,null);
  assert.deepEqual(live(log).points,[]);
  assert.equal(live(log).latest.rate,25);
});

test('millisecond event and Unix second start agreement, exact millisecond starts and aliases',()=>{
  const base=Date.parse(stamp(1));
  for (const type of ['task_started','turn_started']) {
    const begin=event(1,type,{turn_id:'a',started_at:base/1000});
    begin.timestamp=new Date(base+750).toISOString();
    const usage=cumulative(2,'a','x',100);
    assert.equal(live(ledger(begin,begin,usage)).current.rate,400);
    begin.payload.started_at=base+500;
    assert.equal(live(ledger(begin,usage)).current.rate,200);
    for (const bad of [0,base/1000-2,base+800,1.2,'bad']) {
      begin.payload.started_at=bad;
      const log=ledger(begin,usage);
      assert.deepEqual(live(log),unavailable);
      log.apply(done(10,'a',5000));
      assert.equal(live(log).latest.rate,20);
    }
  }
});

test('missing, conflicting, ambiguous and nonpositive timings suppress provisional readings',()=>{
  const a=cumulative(2,'a','x',100);
  for (const rows of [[a],[start(1,'b'),a],[start(2),a],[start(3),a],[start(0),start(1),a],
    [start(1),a,cumulative(3,'a','x',120)],[start(1),a,cumulative(3,'a','y',80)],
    [start(1),cumulative(2,'a','x',0)],[start(1),report(2,1)]]) assert.deepEqual(live(ledger(...rows)),unavailable);
  for (const timestamp of [null,'1','2026-12-12','2026-02-30T00:00:00Z','bad']) {
    assert.deepEqual(live(ledger({...start(1),timestamp},a)),unavailable);
    assert.deepEqual(live(ledger(start(1),{...a,timestamp})),unavailable);
  }
});

test('late reports reorder points and response counts, tied times merge and history is bounded',()=>{
  const log=ledger(start(0));
  for (let i=30;i>=1;i--) log.apply(cumulative(i,'a',`r${i}`,10*i));
  const before=live(log);
  assert.deepEqual(before.points.map(p=>p.responses),Array.from({length:12},(_,i)=>19+i));
  assert.ok(before.points.every(p=>p.rate===10));
  log.apply(cumulative(30,'a','extra',330));
  assert.equal(live(log).points.length,12);
  assert.equal(live(log).current.responses,31);
  assert.equal(live(log).current.rate,11);
  assert.equal(before.current.rate,10);
  log.apply(cumulative(5,'a','late',14));
  assert.equal(live(log).current,null);
});

test('scope changes, failure and interruption close a provisional series permanently',()=>{
  for (const end of [event(4,'turn_aborted'),event(4,'error',{turn_id:'a'}),done(4,'a',3000,{success:false}),
    event(4,'task_complete'),row(4,'turn_context',{turn_id:'b'}),start(4,'b'),cumulative(4,'b','x',60)]) {
    const log=ledger(start(1),cumulative(3,'a','x',120));
    assert.equal(live(log).current.rate,60);
    log.apply(end);
    log.apply(cumulative(5,'a','z',180));
    assert.deepEqual(live(log),unavailable);
  }
  const log=ledger(start(0),cumulative(1,'a','x',100),start(2,'b'),cumulative(3,'b','x',40),done(4));
  assert.equal(live(log).current.rate,40);
  assert.equal(live(log).latest.output,100);
});

test('inherited starts, foreign data and metadata cannot supply provisional speed',()=>{
  const parent='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const own=cumulative(2,'a','secret-response',120,'user-private');
  const log=new Ledger(id);
  log.apply(row(0,'session_meta',{id,forked_from_id:parent}));
  log.apply(start(1));
  log.apply(own);
  assert.deepEqual(live(log),unavailable);
  log.apply(start(3,'b'));
  log.apply(cumulative(4,'b','secret-response',40,'user-private'));
  const other=cumulative(5,'b','other',100);
  other.payload.thread_id=parent;
  log.apply(other);
  log.apply(done(6,'b',6000,{thread_id:parent}));
  assert.equal(live(log).current.rate,40);
  assert.doesNotMatch(JSON.stringify(live(log)),/secret|private|aaaaaaaa|bbbbbbbb/);
  const side=new Ledger(id,{metadataOnly:true});
  for (const item of [row(0,'session_meta',{id}),start(1),own]) side.apply(item);
  assert.equal(side.speeds,undefined);
  assert.equal(side.view().speed,undefined);
});

test('replayed old starts and contexts with new times cannot displace the active series',()=>{
  const log=ledger(start(1),cumulative(2,'a','r',20),start(3,'b'),cumulative(4,'b','r',80));
  for (const delayed of [start(90),row(91,'turn_context',{turn_id:'a'}),done(92),start(93),
    row(94,'turn_context',{turn_id:'a'}),cumulative(95,'a','extra',40)]) {
    log.apply(delayed);
    assert.equal(live(log).current.rate,80);
  }
  log.apply(cumulative(96,'b','r',80)); // identical replay must not advance the cursor
  log.apply(start(5,'c'));
  log.apply(cumulative(6,'c','r',100));
  assert.equal(live(log).current.rate,100);
});

test('late history churn does not evict active turn or revive it after completion',()=>{
  const log=ledger(start(1),cumulative(2,'a','r',20));
  for (let i=0;i<40;i++) log.apply(done(0,`older${i}`));
  assert.ok(log.speeds.turns.size<=24);
  assert.equal(log.speeds.turns.get('a'),log.speeds.active);
  log.apply(cumulative(3,'a','extra',80));
  assert.equal(live(log).current.rate,40);
  log.apply(done(4));
  for (let i=0;i<40;i++) log.apply(done(5+i,`newer${i}`));
  log.apply(start(50));
  log.apply(cumulative(51,'a','late',100));
  assert.equal(live(log).current,null);
  assert.equal(log.speeds.active,null);
});

const checkpoint=(s,key,more={})=>row(s,'compacted',{compaction_response_id:key,...more});
function hit(sec,cached,denominator=10000,model='m',response='r'+sec) {
  const item=record(sec,1);
  Object.assign(item.payload,{response_id:response,model,
    usage:{input_tokens:denominator,cached_input_tokens:cached,output_tokens:1,total_tokens:denominator+1}});
  return item;
}
test('cache drop is a same-model, short-interval response pair and clears on recovery or boundaries',()=>{
  const hi=hit(1,9000), low=hit(31,1800);
  const drop={at:stamp(31),prevHitPct:90,hitPct:18,nonCached:8200,intervalMs:30000,
    prevCached:9000,cached:1800};
  const log=ledger(hi,low);
  assert.deepEqual(log.view().cacheDrop,drop);
  log.apply(hi); log.apply(low);
  assert.deepEqual(log.view().cacheDrop,drop);
  log.apply(hit(32,8500));
  assert.equal(log.view().cacheDrop,null);
  const conflict=structuredClone(hi);
  conflict.payload.thread_token_usage=tokens(20);
  for (const item of [checkpoint(32,'compact'),checkpoint(20,'delayed'),conflict,
      event(32,'thread_settings_applied',{thread_settings:{model:'other'}}),
      row(32,'turn_context',{turn_id:'b',model:'other'}),hit(31,2100),hit(1,7500),hit(40,null)]) {
    assert.equal(ledger(hi,low,item).view().cacheDrop,null);
  }
  const minimal=new Ledger(id,{speed:false,modelCache:false,compaction:false});
  for (const item of [row(0,'session_meta',{id}),hi,low]) minimal.ingest(JSON.stringify(item));
  assert.deepEqual(minimal.view().cacheDrop,drop);
});

test('cache drop excludes unknown evidence, gaps, different models and precise thresholds',()=>{
  assert.ok(ledger(hit(0,6500),hit(299,2800,8000)).view().cacheDrop);
  assert.ok(ledger(hit(0,9900),hit(2,0)).view().cacheDrop);
  for (const pair of [
    [hit(0,9000),hit(300,1800)], [hit(0,9000),hit(301,1800)], [hit(0,9000),hit(0,1800,10000,'m','second')],
    [hit(0,9000),hit(30,1800,10000,'other')], [hit(0,9000),hit(30,3000,6000)],
    [hit(0,64999,100000),hit(30,18000,100000)], [hit(0,65000,100000),hit(30,21001,60000)],
    [hit(0,null),hit(30,1800)], [hit(0,9000),hit(30,0,0)],
    [hit(0,9000),hit(30,null)], [hit(0,9000),hit(30,1800,10000,null)],
    [hit(0,9000),{...hit(30,1800),timestamp:'invalid'}]
  ]) assert.equal(ledger(...pair).view().cacheDrop,null);
  for (const item of [checkpoint(20,'x'),event(20,'context_compacted'),hit(20,null),
    row(20,'token_usage_record',{thread_id:id,turn_id:'a',response_id:'broken'}),
    event(20,'thread_settings_applied',{thread_settings:{model:'other'}})]) {
    assert.equal(ledger(hit(0,9000),item,hit(30,1800)).view().cacheDrop,null);
  }
  const log=ledger(hit(1,9000));
  log.ingest('{"type":"compacted","payload":');
  log.apply(hit(31,1800));
  assert.equal(log.view().cacheDrop,null);
});

test('cache dilution preserves the warning channel and withdraws either comparison at a boundary',()=>{
  const hi=hit(1,9000);
  for (const cached of [9000,10000]) {
    const next=hit(31,cached,25000);
    const log=ledger(hi,next);
    assert.equal(log.view().cacheDrop,null);
    assert.deepEqual(log.view().cacheGrowth,{prevCached:9000,cached,at:stamp(31),
      intervalMs:30000,prevHitPct:90,hitPct:cached/250,nonCached:25000-cached});
    for (const change of [checkpoint(20,'break'),hit(1,8900),hit(31,7000,25000),hit(32,9500),
      event(32,'thread_settings_applied',{thread_settings:{model:'other'}})]) {
      const after=ledger(hi,next,change).view();
      assert(!after.cacheDrop && !after.cacheGrowth);
    }
  }
});

test('cache warnings require comparable input and both a percentage and absolute loss',()=>{
  for (const [before,after] of [
    [hit(1,90,100),hit(31,0,100)],[hit(1,3999,4000),hit(31,0,4000)],
    [hit(1,4000,5000),hit(31,0,3999)],[hit(1,9000),hit(31,0,5999)],
    [hit(1,9000),hit(31,4501,12500)],[hit(1,9000),hit(31,8500)]
  ]) {
    const d=ledger(before,after).view();
    assert(!d.cacheGrowth && !d.cacheDrop);
  }
  for (const [before,after,left] of [
    [hit(1,4000,5000),hit(31,0,4000),0],[hit(1,9000),hit(31,4500,12500),4500],
    [hit(1,9000),hit(31,1000,6000),1000]
  ]) {
    const d=ledger(before,after).view();
    assert.equal(d.cacheDrop?.cached,left);
    assert(!d.cacheGrowth);
  }
});

const legacy=s=>event(s,'context_compacted');
const completeItem=(s,itemId='separate')=>event(s,'item_completed',{
  thread_id:id,turn_id:'a',item:{type:'ContextCompaction',id:itemId}
});
const analysis=log=>log.view().compaction;
const recent=log=>analysis(log).events.at(-1);
const newRecord=(s,n,response,model='test-model')=>{
  const r=record(s,n);
  Object.assign(r.payload,{response_id:response,model});
  return r;
};

function sampleLedger(full,...items) {
  const log=new Ledger(id,{modelCache:full,speed:full,details:true});
  for(const item of [row(0,'session_meta',{id}),...items]) log.ingest(JSON.stringify(item));
  return log;
}

function contextLog(...items) {
  const log=new Ledger(id,{contextHistory:true,speed:false,modelCache:false});
  for (const item of [row(0,'session_meta',{id}),...items]) log.ingest(JSON.stringify(item));
  return log;
}
function frame(s,n,total,capacity=100,basis=true,model='alpha') {
  const rec=newRecord(s,n,'private-'+s,model), rpt=report(s+1,n);
  rec.payload.turn_token_usage=rec.payload.thread_token_usage=tokens(total);
  Object.assign(rpt.payload.info,{total_token_usage:tokens(total),model_context_window:capacity,
    last_usage_includes_reasoning:basis});
  return [rec,rpt];
}

test('window history uses only verified snapshots and marks compaction, capacity, reasoning and model changes',()=>{
  const log=contextLog(...frame(1,8,8),checkpoint(3,'compact'),...frame(4,2,10),
    ...frame(6,3,13,200),...frame(8,4,17,200,false),...frame(10,5,22,200,false,'beta'),
    ...frame(12,6,28,200,false,'beta'));
  const view=log.view();
  assert.deepEqual(view.contextHistory.map(p=>[p.tokens,p.break]),[
    [80,undefined],[20,'compact'],[30,'capacity'],[40,'basis'],[50,'model'],[60,undefined]]);
  assert.deepEqual(view.contextHistory.at(-1),{at:stamp(13),tokens:60,capacity:200});
  assert.doesNotMatch(JSON.stringify(view.contextHistory),/private|alpha|beta|response|thread|turn|reasoning|usage/);
  assert.equal(view.contextModel,'beta');
  assert.equal(view.previousComposition,undefined);
  assert.equal(view.speed,undefined);
  assert.equal(view.contextRunning,false);
  log.apply(event(14,'thread_settings_applied',{thread_settings:{model:'gamma'}}));
  assert.equal(log.view().contextModel,'beta');
  assert.equal(log.view().model,'gamma');
  log.apply(event(15,'thread_settings_applied',{thread_settings:{model:'beta'}}));
  for(const item of frame(16,7,35,200,false,'beta')) log.apply(item);
  assert.equal(log.view().contextHistory.at(-1).break,'model');
  for (const opts of [{},{contextHistory:true,metadataOnly:true},{contextHistory:true,live:true}]) {
    const off=new Ledger(id,opts);
    for (const item of [row(0,'session_meta',{id}),...frame(1,8,8)]) off.ingest(JSON.stringify(item));
    assert.equal(off.view().contextHistory,undefined);
  }
});

test('active context status tracks the current turn without speed or model cache',()=>{
  for(const terminal of ['task_complete','turn_complete','turn_aborted','error','task_error']) {
    const log=contextLog(event(1,'task_started',{turn_id:'a'}),...frame(2,1,1));
    assert.equal(log.view().contextRunning,true);
    log.ingest(JSON.stringify(event(4,terminal,{turn_id:'foreign'})));
    assert.equal(log.view().contextRunning,true);
    log.ingest(JSON.stringify(event(5,terminal,{turn_id:'a'})));
    assert.equal(log.view().contextRunning,false);
  }
});

test('weak, missing, imprecise and invalid cumulative samples create gaps without inventing points',()=>{
  const weak=frame(3,3,5);
  weak[1].payload.info.total_token_usage=tokens(6);
  const badTime=frame(9,1,14);
  badTime[1].timestamp=null;
  const log=contextLog(...frame(1,2,2),...weak,...frame(5,4,9),frame(7,4,13)[0],
    ...badTime,...frame(11,2,16),...frame(13,3,1),...frame(15,5,21),...frame(17,4,25,null),...frame(19,2,27));
  assert.deepEqual(log.view().contextHistory.map(p=>[p.tokens,p.break]),[
    [20,undefined],[40,'gap'],[20,'gap'],[50,'gap'],[20,'gap']]);
  assert.deepEqual(contextLog(report(1,1)).view().contextHistory,[]);
});

test('window samples remain bounded across duplicate receipts and retract both conflicts and checkpoint spending',()=>{
  const log=contextLog();
  for(let i=1;i<=16;i++) {
    const data=frame(2*i,1,i);
    for(const item of [...data,...data]) log.apply(item);
  }
  const published=log.view().contextHistory;
  assert.equal(published.length,12);
  assert.equal(published[0].at,stamp(11));
  log.apply(newRecord(34,5,'private-22','alpha'));
  const after=log.view().contextHistory;
  assert.equal(after.length,11);
  assert(!after.some(p=>p.at===stamp(23)));
  assert.equal(after.find(p=>p.at===stamp(25)).break,'gap');
  assert(!published.some(p=>p.break),'do not mutate an already published trend');
  log.apply(checkpoint(35,'private-32'));
  assert.equal(log.view().contextHistory.at(-1).at,stamp(31));
  for (const item of frame(36,2,18)) log.apply(item);
  assert.equal(log.view().contextHistory.at(-1).break,'compact');
});

test('late compaction claims cannot re-enter the trend or keep an edge across an unverified window',()=>{
  const log=contextLog(...frame(1,4,4),...frame(4,5,9),...frame(7,6,15));
  log.apply(checkpoint(6,'late'));
  assert.equal(log.view().contextHistory.at(-1).break,'gap');
  log.apply(checkpoint(6,'private-7'));
  const receipt=frame(7,6,15)[1];
  log.apply({...receipt,timestamp:stamp(9)});
  assert.deepEqual(log.view().contextHistory.map(p=>p.tokens),[40,50]);
  for (const item of frame(10,7,22)) log.apply(item);
  assert.equal(log.view().contextHistory.at(-1).break,'gap');
});

test('a conflicting response revokes pairing, reminders and history until a new reliable response',()=>{
  for (const full of [false,true]) {
    const log=sampleLedger(full,record(1,9),report(2,9),record(3,9));
    assert.equal(analysis(log).percent,90,'an identical replay leaves the sample intact');
    log.apply(newRecord(4,2,'r9'));
    for (const item of [null,report(5,9),record(6,9)]) {
      if (item) log.apply(item);
      const v=log.view();
      assert.equal(v.paired,false);
      assert.equal(v.contextConflict,true);
      assert.equal(v.context.quality,'conflict');
      assert.equal(v.context.delta,null);
      assert.equal(v.compaction.percent,null);
      assert.equal(v.composition,undefined);
      assert.deepEqual(v.recentResponses,[]);
    }
    log.apply(checkpoint(7,'clean'));
    log.apply(record(8,3));
    log.apply(report(9,3));
    const v=log.view();
    assert(v.paired && !v.contextConflict);
    assert.equal(v.compaction.percent,30);
    assert.equal(recent(log).reason,'conflict');
    assert.equal(recent(log).before,null);
    assert.equal(recent(log).after.tokens,30);
    assert.equal(recent(log).delta,null);
  }
});

test('only affected compaction snapshots are withdrawn on late conflicts, including without model analysis',()=>{
  for (const full of [false,true]) {
    const log=sampleLedger(full,record(1,9),report(2,9),checkpoint(3,'c1'),record(4,3),report(5,3),
      checkpoint(6,'c2'),record(7,6),report(8,6),record(9,7),report(10,7));
    const history=()=>analysis(log).events.map(e=>[e.before?.tokens,e.after?.tokens,e.delta,e.reason]);
    const good=history();
    log.apply(record(11,3));
    assert.deepEqual(history(),good);
    log.apply(newRecord(12,4,'r3'));
    assert.deepEqual(history(),[[90,undefined,null,'conflict'],[undefined,60,null,'conflict']]);
    assert.equal(analysis(log).count,2);
    assert.equal(analysis(log).percent,70);
    assert.equal(log.view().context.delta,10);
    assert(!log.view().contextConflict);
  }
});

test('a reused weak receipt cannot fill a new window and a later full match upgrades the first post sample',()=>{
  for (const full of [false,true]) {
    const next=newRecord(4,8,'next');
    next.payload.turn_token_usage=next.payload.thread_token_usage=tokens(16);
    const log=sampleLedger(full,record(1,8),report(2,8),checkpoint(3,'c'),next,report(5,8));
    assert.equal(log.view().context,null);
    assert.equal(recent(log).after,null);
    const weak=report(6,8);
    weak.payload.info.total_token_usage=tokens(17);
    log.apply(weak);
    assert.equal(recent(log).after.quality,'last-only');
    const matched=report(7,8);
    matched.payload.info.total_token_usage=tokens(16);
    matched.payload.info.model_context_window=200;
    log.apply(matched);
    log.apply(report(8,8));
    assert.equal(log.view().context.percent,40);
    assert.equal(log.view().context.quality,'paired');
    assert.deepEqual(recent(log).after,{at:stamp(7),tokens:80,capacity:200,quality:'paired'});
    assert.equal(recent(log).delta,null);
    assert.equal(recent(log).reason,'capacity');
  }
});

test('receipt replay protection keeps recent evidence, permits new weak reports in long sessions and stays bounded',()=>{
  const log=sampleLedger(false);
  for (let i=1;i<=2200;i++) {
    const request=newRecord(2*i,1,'response-'+i), reply=report(2*i+1,1);
    request.payload.turn_token_usage=request.payload.thread_token_usage=tokens(i);
    reply.payload.info.total_token_usage=tokens(i+1);
    log.apply(request);
    log.apply(reply);
  }
  assert.equal(log.view().context?.at,stamp(4401));
  assert.equal(log.view().context?.quality,'last-only');
  assert(log.claimedReports.size<=256);
  const next=newRecord(4402,1,'next');
  next.payload.turn_token_usage=next.payload.thread_token_usage=tokens(2202);
  log.apply(next);
  const replay=report(4403,1);
  replay.payload.info.total_token_usage=tokens(2);
  log.apply(replay);
  assert(!log.view().paired);
  const fresh=report(4404,1);
  fresh.payload.info.total_token_usage=tokens(2202);
  log.apply(fresh);
  assert.equal(log.view().context.quality,'paired');
});

test('a delayed previously claimed report for another response cannot erase a newer paired window',()=>{
  const log=sampleLedger(false,record(1,8),report(2,8),record(3,9),report(4,9),report(5,8));
  assert.equal(log.view().context?.tokens,90);
  assert.equal(log.view().context?.delta,10);
  assert.equal(analysis(log).percent,90);
});

test('the ordinary response chart retracts spending claimed by a later compaction checkpoint',()=>{
  for(const full of [false,true]) {
    const log=sampleLedger(full,record(1,9),report(2,9),newRecord(3,4,'private-charge'),
      report(4,4),checkpoint(5,'private-charge'),record(6,3),report(7,3));
    const v=log.view();
    assert.deepEqual(v.recentResponses.map(s=>s.total),[90,30]);
    assert.equal(recent(log).delta,-60);
    assert.doesNotMatch(JSON.stringify([v.recentResponses,v.compaction]),/private-charge|response_id|thread_id/);
  }
});

test('reasoning basis changes suppress ordinary and compaction deltas, then resume on matching evidence',()=>{
  const without=(s,n)=>{const r=report(s,n);r.payload.info.last_usage_includes_reasoning=false;return r;};
  for(const full of [false,true]) {
    const start=[record(1,8),report(2,8)],end=[record(4,5),without(5,5)];
    const log=sampleLedger(full,...start,...end);
    assert.equal(log.view().context.delta,null);
    assert.equal(log.view().context.basisChanged,true);
    log.apply(without(5,5));
    assert.equal(log.view().context.basisChanged,true);
    log.apply(record(6,7));
    log.apply(without(7,7));
    assert.equal(log.view().context.delta,20);
    assert(!log.view().context.basisChanged);
    const e=recent(sampleLedger(full,...start,checkpoint(3,'c'),...end));
    assert.deepEqual([e.before.tokens,e.after.tokens,e.delta,e.reason],[80,50,null,'basis']);
  }
});

test('confirmed compactions classify triggers and count the first exact response at each warning line',()=>{
  for (const full of [true,false]) {
    const log=sampleLedger(full,record(1,9),report(2,9),checkpoint(3,'manual',{trigger:'manual'}),
      record(4,5),report(5,5),report(6,5),record(7,5),record(8,7),report(9,7));
    const first=recent(log);
    assert.deepEqual([first.warn50,first.warn60,first.warn70,first.warn80],[1,2,2,undefined]);
    log.apply(checkpoint(10,'manual',{trigger:'auto'}));
    log.apply(newRecord(11,8,'first-80'));
    log.apply(report(12,8));
    assert.equal(recent(log).warn80,3);
    log.apply(checkpoint(13,'auto',{trigger:'auto'}));
    log.apply(newRecord(14,8,'next-80'));
    log.apply(report(15,8));
    assert.equal(recent(log).warn70,1);
    for(let i=0;i<13;i++) log.apply(checkpoint(16+i,'unknown-'+i,{trigger:'undocumented'}));
    const c=analysis(log);
    assert.deepEqual([c.count,c.manual,c.auto,c.unknown,c.events.length],[15,1,1,13,12]);
    assert.doesNotMatch(JSON.stringify(c),/first-80|next-80|undocumented|unknown-1/);
  }
});

test('warning counts require unbroken matching reports and retract only affected thresholds',()=>{
  const start=[record(1,9),report(2,9),checkpoint(3,'x'),record(4,5),report(5,5)];
  const end=[record(8,8),report(9,8)];
  const changed=report(7,6);
  changed.payload.info.last_usage_includes_reasoning=false;
  const resized=report(7,6);
  resized.payload.info.model_context_window=90;
  const weak=report(7,6);
  weak.payload.info.total_token_usage=tokens(29);
  for (const broken of [[record(6,6)],[record(6,6),changed],[record(6,6),resized],[record(6,6),weak],
    [newRecord(6,6,'different','other')],[legacy(6)],[row(6,'token_usage_record',{thread_id:id})]]) {
    const e=recent(sampleLedger(false,...start,...broken,...end));
    assert.equal(e.warn50,1);
    assert.equal(e.warn70,undefined);
  }
  const baseline=[...start,record(6,6),report(7,6),...end];
  for (const full of [true,false]) {
    for(const late of [newRecord(10,7,'r6'),checkpoint(10,'r6'),checkpoint(6,'late'),newRecord(6,1,'late-response')]) {
      const log=sampleLedger(full,...baseline);
      assert.equal(recent(log).warn70,3);
      log.apply(late);
      const first=analysis(log).events[0];
      assert.deepEqual([first.warn50,first.warn60,first.warn70],[1,undefined,undefined]);
    }
    const upgraded=sampleLedger(full,...start,record(6,6),weak,report(7,6),...end);
    assert.deepEqual([recent(upgraded).warn60,recent(upgraded).warn70],[2,3]);
  }
});

test('post-compaction warning crossings use the raw ratio and bound retained withdrawal evidence',()=>{
  const below=report(5,7000);
  const before=report(2,9000);
  before.payload.info.model_context_window=below.payload.info.model_context_window=100001;
  const log=sampleLedger(false,record(1,9000),before,checkpoint(3,'x'),record(4,7000),below);
  assert.equal(recent(log).warn60,1);
  assert.equal(recent(log).warn70,undefined);
  for(let i=0;i<300;i++) {
    log.apply(newRecord(6+i,7000,'post-'+i));
    log.apply({...below,timestamp:stamp(6+i)});
  }
  assert(log.compactions.events[0].path.length<=128);
  assert.equal(recent(log).warn70,undefined);
});

test('context alerts retain paired raw counts without recording compactions or clamping overflows',()=>{
  for (const compaction of [false,true]) {
    const log=new Ledger(id,{compaction,modelCache:false,speed:false});
    log.apply(row(0,'session_meta',{id}));
    log.apply(record(1,8500));
    const below=report(2,8500);
    below.payload.info.model_context_window=100001;
    log.apply(below);
    const {context,paired}=log.view();
    assert(paired);
    assert.equal(context.percent,85);
    const ratio=context.tokens*100/context.capacity;
    assert(ratio<85);
    if (compaction) assert.equal(analysis(log).percent,ratio);
    log.apply(record(3,13));
    assert(!log.view().paired);
    if (compaction) assert.equal(analysis(log).percent,null);
    const overflow=report(4,13);
    overflow.payload.info.model_context_window=125;
    log.apply(overflow);
    assert(log.view().paired);
    assert.equal(log.view().context.percent,104);
    if (compaction) assert.equal(analysis(log).percent,104);
    log.apply(checkpoint(5,'installed'));
    log.apply(report(6,13));
    assert.equal(log.view().context,null);
    assert(!log.view().paired);
    if (!compaction) {
      assert.equal(analysis(log),undefined);
      assert.equal(log.compactions.events.length,0);
    }
  }
});

test('one installation is counted, an empty legacy completion and an independent item are not installation proof',()=>{
  const log=ledger(record(1,8),report(2,8),checkpoint(3,'c1'),legacy(4),completeItem(5),completeItem(6));
  assert.deepEqual([log.audit.checkpoints,log.audit.legacyCompactions,log.audit.completedItems],[1,1,2]);
  const {count,markers,uncertain,ignored}=analysis(log);
  assert.deepEqual([count,markers,uncertain,ignored],[1,4,2,1]);
  assert.equal(recent(log).at,stamp(3));
  assert.equal(recent(log).kind,'unknown');
  assert.equal(recent(log).reason,'waiting');
  assert.equal(recent(log).before.tokens,80);
  assert.equal(recent(log).after,null);
  assert.equal(log.view().context,null);
  assert.equal(analysis(log).percent,null);
  for (const mark of [legacy(2),completeItem(2),checkpoint(2,null,{window_number:3}),checkpoint(2,'??')]) {
    const c=analysis(ledger(mark));
    assert.deepEqual([c.count,c.markers,c.uncertain,c.events.length],[0,1,1,0]);
  }
});

test('known response and typed window keys deduplicate replays even after fresh samples and ignore numeric sequence numbers',()=>{
  for (const window_id of ['11111111-1111-7111-8111-111111111111',{salt:'window',ordinal:5,value:11}]) {
    const log=ledger(record(1,9),report(2,9),checkpoint(3,'cid',{window_id}),record(4,2),report(5,2),
      checkpoint(8,'cid'),event(9,'context_compacted',{window_id}),event(10,'context_compacted',{compaction_response_id:'cid'}));
    assert.equal(analysis(log).count,1);
    assert.equal(analysis(log).ignored,3);
    assert.equal(recent(log).delta,-70);
    assert.equal(log.view().context.tokens,20);
    log.apply(checkpoint(11,'conflict',{window_id}));
    assert.equal(analysis(log).count,1);
    assert.equal(analysis(log).uncertain,1);
  }
  const c=analysis(ledger(checkpoint(1,'one',{window_id:1}),checkpoint(1,'two',{window_id:1})));
  assert.equal(c.count,2);
  assert.equal(c.events[1].intervalMs,0);
});

test('distinct installations in one turn, no time heuristic, signed deltas, true zero and explicit triggers only',()=>{
  const log=ledger(record(1,8),report(2,8),checkpoint(3,'a',{trigger:'manual'}),record(4,2),report(4,2),
    checkpoint(4,'b',{trigger:'auto'}),newRecord(5,2,'equal'),report(5,2),
    checkpoint(5,'c',{reason:'automatic',message:'manual'}),record(6,4),report(7,4));
  const events=analysis(log).events;
  assert.deepEqual(events.map(e=>[e.kind,e.delta,e.intervalMs]),[['manual',-60,null],['auto',0,1000],['unknown',20,1000]]);
  assert.equal(analysis(log).percent,40);
  assert.equal(log.view().context.delta,null);
  log.apply(record(8,7));
  assert.equal(analysis(log).percent,null);
  log.apply(report(9,7));
  assert.equal(recent(log).after.tokens,40);
  assert.equal(log.view().context.delta,30);
});

test('no new response, old duplicates, invalid times, spikes and recomputed estimates never supply the post value',()=>{
  const estimate=report(4,0);
  estimate.payload.info.last_token_usage.total_tokens=50;
  const log=ledger(record(1,8),report(2,8),checkpoint(3,'cx'),estimate,record(5,8),report(6,8),
    newRecord(7,7,'cx'),report(8,7),{...record(8,2),timestamp:null},report(9,2));
  assert.equal(recent(log).reason,'waiting');
  assert.equal(log.view().context,null);
  log.apply(record(10,2));
  log.apply(report(11,8));
  assert.equal(recent(log).after,null);
  const good=report(12,2);
  good.payload.info.total_token_usage=tokens(55);
  log.apply(good);
  assert.deepEqual(recent(log).after,{at:stamp(12),tokens:20,quality:'last-only',capacity:100});
  assert.equal(recent(log).delta,-60);
  assert.equal(analysis(log).percent,20);
});

test('compaction spending can precede an install with or without a paired count and must never replace the baseline',()=>{
  for (const counts of [[],[report(4,6)]]) {
    const log=ledger(record(1,9),report(2,9),newRecord(3,6,'summary'),...counts,
      checkpoint(5,'summary'),record(6,2),report(7,2));
    assert.equal(recent(log).before.tokens,90);
    assert.equal(recent(log).delta,-70);
  }
  const c=analysis(ledger(record(1,9),report(2,9),checkpoint(3,'c1'),newRecord(4,6,'c2'),report(5,6),
    checkpoint(6,'c2'),record(7,2),report(8,2)));
  assert.deepEqual(c.events.map(e=>e.reason),['missing-after','missing-before']);
  assert.equal(c.events[0].after,null);
  assert.equal(c.events[1].before,null);
  assert(c.events.every(e=>e.delta===null));
});

test('legacy-only, interrupted pair, inconsistent breakdown and stale earlier response yield missing rather than zero',()=>{
  for (const prior of [[],[report(1,4)],[record(1,4),report(2,3)],[record(1,2),report(1,2),record(2,5)]]) {
    const log=ledger(...prior,checkpoint(3,'x'),record(4,1),report(5,1));
    assert.equal(recent(log).reason,'missing-before');
    assert.equal(recent(log).delta,null);
  }
  const log=ledger(record(1,5),report(1,5),checkpoint(2,'x'),checkpoint(3,'y'));
  assert.equal(analysis(log).events[0].reason,'missing-after');
  assert.equal(recent(log).reason,'waiting');
  assert.equal(recent(log).before,null);
});

test('model and capacity breaks keep observed samples separate and suppress misleading deltas',()=>{
  for (const [model,capacity,reason] of [['other',100,'model'],['test-model',null,'capacity'],['test-model',120,'capacity']]) {
    const after=report(5,1);
    after.payload.info.model_context_window=capacity;
    const log=ledger(record(1,9),report(2,9),checkpoint(3,'c'),newRecord(4,1,'next',model),after);
    assert.equal(recent(log).reason,reason);
    assert.equal(recent(log).delta,null);
    assert.equal(recent(log).before.tokens,90);
  }
  const setting=(s,model)=>event(s,'thread_settings_applied',{thread_settings:{model}});
  const log=ledger(record(1,8),report(2,8),checkpoint(3,'i'),setting(4,'other'),setting(5,'test-model'),record(6,2),report(7,2));
  assert.equal(recent(log).reason,'model');
});

test('late, malformed or skipped checkpoints break continuity without adding a second reliable event',()=>{
  for (const late of [checkpoint(4,'late'),{...checkpoint(4,'bad'),timestamp:'bad'}]) {
    const log=ledger(record(1,9),report(2,9),checkpoint(3,'x'),record(5,3),late,report(6,3));
    assert.equal(analysis(log).count,1);
    assert.equal(analysis(log).ignored,1);
    assert.equal(recent(log).reason,'order');
    assert.equal(recent(log).delta,null);
  }
  const seen=ledger(record(1,9),report(2,9),checkpoint(3,'x'),record(5,3),report(6,3),checkpoint(4,'late'));
  assert.equal(recent(seen).reason,'order');
  assert.equal(seen.view().context.tokens,30);
  seen.ingest('{"type":"compacted","payload":{"message":"incomplete"');
  assert.equal(seen.view().context,null);
  seen.apply(report(8,3));
  assert.equal(seen.view().context,null);
});

test('fork headers, retired turns, foreign completions, no metadata history and no disabled history',()=>{
  const other='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const rows=[row(0,'session_meta',{id,forked_from_id:other,source:{subagent:{}}}),
    row(0,'session_meta',{id:other}),checkpoint(1,'parent'),legacy(2),record(3,2),report(4,2),
    checkpoint(5,'foreign',{thread_id:other}),start(6,'b'),checkpoint(7,'retired',{turn_id:'a'}),checkpoint(8,'own')];
  const log=new Ledger(id);
  for (const x of rows) log.ingest(JSON.stringify(x));
  assert.equal(log.child,true);
  assert.deepEqual([analysis(log).count,analysis(log).markers,analysis(log).ignored],[1,2,1]);
  for (const opts of [{metadataOnly:true},{compaction:false}]) {
    const l=new Ledger(id,opts);
    for (const x of rows) l.ingest(JSON.stringify(x));
    assert.equal(l.view().compaction,undefined);
    assert.equal(l.compactions?.events.length??0,0);
    if (opts.metadataOnly) assert.equal(l.audit.compactionMarkers,0);
  }
});

test('bounded history retains lifetime counts, rejects evicted replays and does not export identities',()=>{
  const log=ledger();
  for (let i=1;i<=20;i++) log.apply(checkpoint(i,'private-'+i));
  log.apply(checkpoint(25,'private-1'));
  const c=analysis(log);
  assert.deepEqual([c.markers,c.count,c.events.length,c.ignored],[21,20,12,1]);
  assert.equal(c.events[0].at,stamp(9));
  assert.equal(c.events[0].intervalMs,1000);
  assert.doesNotMatch(JSON.stringify(c),/private|response_id|thread_id|window_id|aaaaaa/);
});

test('projection skips escaped summaries, nested lookalike keys, private bodies, unknown items and malformed JSON',async()=>{
  const {projectLine}=await import('../src/rollout.mjs');
  const item=checkpoint(1,'actual',{message:'PRIVATE " \\ \n ] }',replacement_history:[
    {type:'compacted',compaction_response_id:'PRIVATE',content:[{text:'PRIVATE'}]}],
    latest_token_usage_record:{response_id:'PRIVATE'},resume_metadata:{trigger:'manual'}});
  const projected=projectLine(JSON.stringify(item),'compacted');
  assert.doesNotMatch(JSON.stringify(projected),/PRIVATE|message|replacement|trigger/);
  assert.equal(projected.payload.compaction_response_id,'actual');
  assert.throws(()=>projectLine('{"type":"compacted","payload":{"window_id":1,"window_id":2}}','compacted'));
  assert.throws(()=>projectLine('{"type":"compacted","payload":{"message":"\\x"}}','compacted'));
  const item2=event(2,'item_completed',{thread_id:id,item:{type:'AgentMessage',text:'PRIVATE'}});
  const log=ledger(item,item2);
  assert.deepEqual([analysis(log).count,analysis(log).markers],[1,1]);
  assert.equal(recent(log).kind,'unknown');
});

test('tail defers partial rows, breaks on oversized checkpoints, resets on replacement and truncation',async t=>{
  const {mkdtemp,writeFile,appendFile,unlink,rename,rmdir}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const {Tail}=await import('../src/telemetry.mjs');
  const dir=await mkdtemp(join(tmpdir(),'pt-compaction-'));
  const file=join(dir,'synthetic.jsonl'), second=join(dir,'second.jsonl');
  t.after(async()=>{for(const path of [file,second]) await unlink(path).catch(()=>{});await rmdir(dir);});
  const lines=(...rows)=>rows.map(r=>JSON.stringify(r)+'\n').join('');
  const start=lines(row(0,'session_meta',{id}));
  await writeFile(file,start+lines(record(1,9),report(2,9))+JSON.stringify(checkpoint(3,'first')));
  const tail=new Tail(file,id);
  assert.equal((await tail.refresh()).compaction.count,0);
  await appendFile(file,'\n'+lines(checkpoint(5,'oversize',{message:'x'.repeat(4200000)}),record(6,3),report(7,3)));
  let view;
  do { view=await tail.refresh(64001); } while (!tail.caughtUp);
  assert.equal(view.compaction.count,1);
  assert.equal(view.compaction.events[0].reason,'gap');
  assert.equal(view.context.delta,null);
  assert.equal(tail.ledger.audit.ignoredLines,1);
  await appendFile(file,JSON.stringify({payload:{message:'x'.repeat(1100000),compaction_response_id:'reordered'},
    timestamp:stamp(8),type:'compacted'})+'\n');
  assert.equal((await tail.refresh()).compaction.count,2);
  await writeFile(second,start+lines(checkpoint(1,'replacement')));
  await rename(second,file);
  assert.equal((await tail.refresh()).compaction.events[0].at,stamp(1));
  await writeFile(file,start);
  assert.equal((await tail.refresh()).compaction.count,0);
});

test('a relabelled pre-boundary report cannot revive a retired legacy context or trigger an alert',()=>{
  const log=ledger(report(1,9),checkpoint(2,'a'),report(3,9));
  assert.equal(log.view().context,null);
  log.apply(report(4,1));
  assert.equal(log.view().context.quality,'reported-only');
  assert.equal(analysis(log).percent,null);
  assert.equal(recent(log).after,null);
});

test('history skips large response items only after binding, retaining real usage and live quota windows',async t=>{
  const {Tail}=await import('../src/telemetry.mjs');
  const head=row(0,'session_meta',{id}),large='合'.repeat(3000);
  const item=row(1,'response_item',{type:'function_call_output',output:large});
  const ordinal={timestamp:stamp(1),ordinal:4,...item};
  const usage=record(2,1);
  const reordered={other:{type:'response_item',text:large},payload:usage.payload,timestamp:usage.timestamp,type:usage.type};
  const reading=event(3,'token_count',{rate_limits:{limit_id:'codex',primary:{
    used_percent:13,window_minutes:300,resets_at:Math.floor(Date.parse(stamp(3))/1000)+120}}});
  const raw=Buffer.from([head,item,ordinal,reordered,reading].map(r=>JSON.stringify(r)+'\n').join(''));
  const read=tail=>{
    const cut=raw.indexOf(Buffer.from(large))+1;
    tail.consume(raw,cut);
    const rest=raw.subarray(cut);
    tail.consume(Buffer.concat([rest,Buffer.from(JSON.stringify(record(4,2))+'\n')]),rest.length);
    return tail.ledger.view();
  };
  const history=new Tail('memory',id,{speed:false,localStats:true,quotaWindows:false});
  const ingest=t.mock.method(history.ledger,'ingest');
  assert.deepEqual(read(history).windows,[]);
  assert.equal(ingest.mock.callCount(),3);
  assert.equal(history.ledger.analysis.responses.length,1);
  const live=new Tail('memory',id,{speed:false,details:true,localStats:true});
  const liveIngest=t.mock.method(live.ledger,'ingest');
  assert.equal(read(live).windows[0].windows[0].usedPct,13);
  assert.equal(liveIngest.mock.callCount(),5);
  assert.deepEqual(live.ledger.analysis.responses,history.ledger.analysis.responses);
});

test('an overlapping segment cannot charge the same pending keyed tool output twice',async()=>{
  const {Tail}=await import('../src/telemetry.mjs');
  const head=row(0,'session_meta',{id});
  const output=(at,call_id)=>row(at,'response_item',{type:'function_call_output',call_id,output:'x'.repeat(40)});
  const prefix=[head,record(1,10),report(2,10),output(3,'private-call')];
  const read=(tail,rows)=>{
    const bytes=Buffer.from(rows.map(r=>JSON.stringify(r)+'\n').join(''));
    tail.offset+=bytes.length;
    tail.consume(bytes,bytes.length);
    return tail.ledger.view();
  };
  const prior=new Tail('memory',id,{details:true});
  read(prior,prefix);
  const current=new Tail('memory',id,{previousLedger:prior.ledger});
  const view=read(current,[...prefix,output(4,'other-call'),output(5),output(6),record(7,20),report(8,20)]);
  assert.deepEqual(view.composition,{other:100,assistant:60,results:40});
  assert.equal(view.context.tokens,200);
  assert.doesNotMatch(JSON.stringify(view),/private-call|other-call/);
  const next=read(current,[output(9,'private-call'),record(10,30),report(11,30)]);
  assert.equal(next.composition.results,50,'the key expires on the next committed usage');
});

test('live and cold segment readers preserve verified history, deduplicate replays and fall back on missing evidence',async t=>{
  const {mkdir,mkdtemp,writeFile,appendFile,rm,unlink}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const {Tail}=await import('../src/telemetry.mjs');
  const root=await mkdtemp(join(tmpdir(),'dg-live-parts-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const day=n=>join(root,'2026','12',String(n));
  for (const n of [11,12]) await mkdir(day(n),{recursive:true});
  const old=join(day(11),'rollout-old-'+id+'.jsonl');
  const part=n=>join(day(12),'rollout-2026-12-12T00-00-0'+n+'-'+id+'_'+id.replace(/^a/,String(n))+'.jsonl');
  const now=Date.parse(stamp(0));
  const head=row(0,'session_meta',{id}), lines=(...rows)=>rows.map(r=>JSON.stringify(r)).join('\n')+'\n';
  const first=lines(head,record(1,9),report(2,9),checkpoint(3,'compress'));
  const next=(n,k,all)=>{
    const r=record(n,k), c=report(n+1,k);
    r.payload.turn_token_usage=r.payload.thread_token_usage=c.payload.info.total_token_usage=tokens(all);
    return [r,c];
  };
  const second=next(4,3,12), third=next(6,4,16);
  await writeFile(old,first);
  const tail=new Tail(old,id);
  await tail.follow(root,null,now);
  assert.equal((await tail.refresh()).compaction.count,1);
  const previous=tail.ledger;
  await writeFile(part(2),lines(head,...second));
  await tail.follow(root,null,now+6000);
  const v=await tail.refresh();
  assert.equal(tail.ledger,previous,'a clean rotation keeps the live ledger');
  assert.deepEqual([v.context.tokens,v.thread.total,v.compaction.count,v.compaction.events[0]?.delta],[30,120,1,-60]);
  assert.deepEqual(v.recentResponses.map(r=>r.total),[90,30]);
  await writeFile(part(3),lines(head,...second,...third));
  const open=async()=>{const t=new Tail(part(3),id,{contextHistory:true,details:true});await t.follow(root,null,now);return t;};
  const cold=await open();
  let s,tries=0;
  do { s=await cold.refresh(127);assert(++tries<100); } while(!cold.caughtUp);
  assert(tries>3);
  assert.deepEqual(s.recentResponses.map(r=>r.total),[90,30,40]);
  assert.deepEqual(s.contextHistory.map(r=>[r.tokens,r.break]),[[90,undefined],[30,'compact'],[40,'gap']]);
  assert.equal(s.previousComposition,undefined);
  assert.deepEqual([s.compaction.count,s.compaction.events[0].delta,s.context.tokens,s.thread.total],[1,-60,40,160]);
  assert(!s.historyPartial);
  const same=cold.ledger;
  await appendFile(part(3),lines(...next(8,5,21)));
  const appended=await cold.refresh();
  assert.equal(appended.context.tokens,50);
  assert.deepEqual(appended.previousComposition,s.composition);
  assert.equal(cold.ledger,same,'ordinary appends must remain incremental');
  const revoke=await open();
  let grants=0;
  await assert.rejects(revoke.refresh(65536,null,null,async()=>++grants===1),/PRIVACY_REQUIRED/);
  assert.deepEqual([grants,revoke.ledger.audit.records,revoke.caughtUp],[2,1,false]);
  const foreign='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  for(const invalid of [lines(row(0,'session_meta',{id:foreign}),record(1,9)),first+'{',
    lines(row(0,'session_meta',{id,parent_thread_id:foreign}),record(1,9),report(2,9))]){
    await writeFile(old,invalid);
    const current=await (await open()).refresh();
    assert(current.historyPartial);
    assert.deepEqual([current.context.tokens,current.compaction.count],[50,0]);
    assert(!current.recentResponses.some(r=>r.total===90));
  }
  await unlink(old);
  await cold.follow(root,null,now+12000);
  const changed=await cold.refresh();
  assert(changed.historyPartial);
  assert.equal(changed.compaction.count,0);
  const compressed=old+'.zst';
  await writeFile(compressed,first);
  const unsupported=await (await open()).refresh();
  assert.deepEqual([unsupported.historyPartial,unsupported.context.tokens,unsupported.compaction.count],[true,50,0]);
  await unlink(compressed);
  await writeFile(old,first);
  await writeFile(part(3),first+lines(...second,...third));
  const replay=await (await open()).refresh();
  assert.deepEqual([replay.compaction.count,replay.compaction.events[0].delta,replay.thread.total],[1,-60,160]);
  assert.deepEqual(replay.recentResponses.map(r=>r.total),[90,30,40]);
  await writeFile(part(3),lines(row(0,'session_meta',{id:foreign}),record(1,9)));
  await assert.rejects(cold.refresh(),/THREAD_MISMATCH/);
});

test('segmented rollouts follow the same thread across days, prefer a valid index and reject foreign paths',async t=>{
  const {mkdir,mkdtemp,writeFile,rm}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const {DatabaseSync}=await import('node:sqlite');
  const {Tail,rolloutId}=await import('../src/telemetry.mjs');
  const root=await mkdtemp(join(tmpdir(),'dg-parts-')), sessions=join(root,'sessions');
  const home=process.env.CODEX_HOME;
  process.env.CODEX_HOME=root;
  t.after(async()=>{
    if (home==null) delete process.env.CODEX_HOME; else process.env.CODEX_HOME=home;
    await rm(root,{recursive:true,force:true});
  });
  const day=n=>join(sessions,'2026','12',String(n));
  const part=n=>'rollout-2026-12-12T00-00-0'+n+'-'+id+'_'+id.replace(/^a/,String(n))+'.jsonl';
  const now=Date.parse(stamp(0));
  const data=n=>[row(0,'session_meta',{id}),record(n,n),report(n,n)].map((r,ordinal)=>JSON.stringify({
    timestamp:r.timestamp,ordinal,...r})).join('\n')+'\n';
  for (const n of [11,12]) await mkdir(day(n),{recursive:true});
  const old=join(day(11),'rollout-old-'+id+'.jsonl');
  await writeFile(old,data(1));
  const tail=new Tail(await findRollout(id,sessions,undefined,now),id);
  await tail.follow(sessions,null,now);
  await tail.refresh();
  assert.equal(tail.ledger.context.tokens,10);
  assert.equal(rolloutId(part(2)),id);
  assert.equal(rolloutId(part(2).replace(id,'bad')),null);
  const next=join(day(12),part(2));
  await writeFile(next,data(2));
  await writeFile(join(day(12),part(3)),data(3));
  await tail.follow(sessions,null,now+6000);
  await tail.refresh();
  assert.equal(tail.ledger.context.tokens,30);
  const db=new DatabaseSync(join(root,'state_5.sqlite'));
  try {
    db.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, rollout_path TEXT)');
    const set=path=>db.prepare('INSERT OR REPLACE INTO threads VALUES (?,?)').run(id,path);
    set('\\\\?\\'+next);
    await tail.follow(sessions,null,now+12000);
    await tail.refresh();
    assert.equal(tail.ledger.context.tokens,20);
    set(join(root,part(2)));
    assert.equal(await findRollout(id,sessions,null,now),join(day(12),part(3)));
  } finally {db.close();}
});
