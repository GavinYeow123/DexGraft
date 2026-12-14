import test from 'node:test';
import assert from 'node:assert/strict';
import {Ledger} from '../src/telemetry.mjs';
import {IsolatedWidget} from '../src/bridge.mjs';
import {defaults} from '../src/settings.mjs';
import {projectLine} from '../src/rollout.mjs';
import {priceSnapshot} from '../src/cost.mjs';

const id='11111111-1111-4111-8111-111111111111';
const other='22222222-2222-4222-8222-222222222222';
const at=n=>new Date(Date.UTC(2026,0,1,0,0,n)).toISOString();
const row=(n,type,payload)=>JSON.stringify({timestamp:at(n),type,payload});
const event=(n,t,type,extra={})=>row(n,'event_msg',{type,turn_id:t,...extra});
const start=(n,t)=>event(n,t,'task_started');
const finish=(n,t,ms=4000,first=350)=>event(n,t,'task_complete',{duration_ms:ms,time_to_first_token_ms:first});
const tool=(n,t,k)=>row(n,'response_item',{type:'function_call',call_id:k,turn_id:t,arguments:'PRIVATE'});
const u=(input,cached,output)=>({input_tokens:input,cached_input_tokens:cached,output_tokens:output,total_tokens:input+output});
const record=(n,t,r,usage,turn=usage,model='alpha',extra={})=>row(n,'token_usage_record',{
  thread_id:id,turn_id:t,response_id:r,model,usage,turn_token_usage:turn,thread_token_usage:turn,...extra
});
function make(...rows) {
  const ledger=new Ledger(id,{modelCache:false,localStats:false,speed:true});
  for(const r of [row(0,'session_meta',{id}),...rows]) ledger.ingest(r);
  return ledger;
}
async function render(view,settings={}) {
  const widget=new IsolatedWidget(null);
  let data;
  widget.evaluate=expr=>{ data=JSON.parse('['+expr.split('?.update(')[1].slice(0,-1)+']')[1]; return true; };
  await widget.update(id,view,{...defaults,...settings},1);
  return data.speed;
}

test('twelve complete turns join their own responses, TTFT and calls before projection',async()=>{
  const log=make();
  for(let i=0;i<12;i++){
    const t='PRIVATE-'+i,n=i*20;
    log.ingest(start(n,t));
    for(let j=1;j<=6;j++){
      if (j===3) log.ingest(tool(n+2,t,'PRIVATE-call-'+i));
      const r=record(n+j,t,'PRIVATE-r'+j,u(100,i*8,20),u(j*100,j*i*8,j*20));
      log.ingest(r);log.ingest(r);
    }
    log.ingest(finish(n+12,t,i%2?12000:6000,100*i));
  }
  const view=log.view(), s=await render(view);
  assert.equal(view.recentResponses.length,12);
  assert.deepEqual(s.counts,{turns:12,responses:72});
  assert.equal(s.insights.history.rate,1440/108);
  assert.equal(s.insights.history.peak,20);
  assert.equal(s.trend.length,12);
  for (const [i,p] of s.trend.entries()) assert.deepEqual(p,{at:at(i*20+12),rate:i%2?10:20,
    durationMs:i%2?12000:6000,output:120,input:600,cached:i*48,firstTokenMs:100*i,toolCalls:1,responses:6});
  assert.doesNotMatch(JSON.stringify(s),/PRIVATE|turn_id|response_id|arguments/);
});

test('a late live record rebuilds cumulative input by response, without joining recentResponses by index',async()=>{
  const log=make(start(1,'a'),record(3,'a','b',u(300,90,15),u(400,190,40)));
  assert.equal((await render(log.view())).current.cached,null);
  log.ingest(record(2,'a','a',u(100,100,25)));
  const s=await render(log.view());
  assert.deepEqual(s.points.map(p=>[p.input,p.cached,p.output,p.responses]),[[100,100,25,1],[400,190,40,2]]);
  assert.equal(s.current.cached,190);
  assert.deepEqual(s.counts,{turns:0,responses:2});
  log.ingest(record(4,'a','c',u(10,undefined,10),u(410,195,50)));
  assert.equal((await render(log.view())).current.cached,null);
  log.ingest(finish(6,'a'));
  const [last]=(await render(log.view())).trend;
  assert.equal(last.cached,null);
  assert.equal(last.output,50);
  assert.equal(last.toolCalls,null); // out-of-order arrival makes tool ownership ambiguous
});

test('known zero is not a missing cache count or a missing tool count',async()=>{
  const log=make(start(0,'a'),record(1,'a','one',u(100,0,10)),finish(3,'a',3000,0));
  const [last]=(await render(log.view())).trend;
  assert.deepEqual([last.input,last.cached,last.firstTokenMs,last.toolCalls],[100,0,0,0]);
  assert.deepEqual((await render(make().view())).counts,{turns:null,responses:null});
});

const bill={threshold:100,fx:7,rates:{alpha:{
  short:{input:2,cached:1,write:3,output:5},long:{input:8,cached:4,write:12,output:20}
}}};
test('each historical point reprices its own responses across input tiers and same-time finishes',async()=>{
  const one=record(1,'PRIVATE-a','r',{...u(100,70,10),cache_write_input_tokens:10});
  const log=make(one,one,record(2,'PRIVATE-a','y',u(120,40,10),u(220,110,20)),
    record(3,'PRIVATE-b','r',u(50,0,20)),finish(5,'PRIVATE-b'),finish(5,'PRIVATE-a'));
  const before=log.view();
  const priced=priceSnapshot(before,log,defaults,bill);
  const s=await render(priced);
  assert.deepEqual(s.trend.map(p=>p.responses),[1,2]);
  assert.equal(s.trend[0].usd,200/1e6);
  const expected=(20*2+70+10*3+10*5+80*8+40*4+10*20)/1e6;
  assert(Math.abs(s.trend[1].usd-expected)<1e-12);
  assert.doesNotMatch(JSON.stringify(s),/PRIVATE|turn_id|response_id|trendRows/);
  assert(before.insights.trend.every(p=>!('usd' in p)));
  const next=priceSnapshot(log.view(),log,defaults,{...bill,threshold:1000});
  assert.notEqual(next.insights.trend[1].usd,s.trend[1].usd);
  for(const k of ['usage','localStats']){
    const settings={...defaults,[k]:false};
    assert(priceSnapshot(log.view(),log,settings,bill).insights.trend.every(p=>!('usd' in p)));
    assert((await render(priced,settings)).trend.every(p=>!('usd' in p)));
  }
  // Same values with different identity cannot be joined by time or index.
  const detached=priceSnapshot(structuredClone(before),log,defaults,bill);
  assert(detached.insights.trend.every(p=>!('usd' in p)));
});

test('incomplete pricing, unknown cache and inconsistent turn totals suppress a turn amount',async()=>{
  const log=make(record(1,'a','r',u(80,20,10)),record(2,'a','y',u(120,40,10),u(200,60,20)),finish(3,'a'),
    record(4,'b','z',u(80,undefined,10),u(80,30,10)),finish(5,'b'),
    record(6,'c','z',u(80,10,10),u(200,10,10)),finish(7,'c'),
    record(8,'d','z',u(80,10,10),u(80,60,10)),finish(9,'d'));
  const missing=structuredClone(bill);
  delete missing.rates.alpha.long.cached;
  const s=await render(priceSnapshot(log.view(),log,defaults,missing));
  assert.equal(s.trend.length,4);
  assert(s.trend.every(p=>!('usd' in p)));
  assert.deepEqual(s.trend.map(p=>p.cached),[60,null,null,null]);
  assert.equal(s.trend[0].responses,2);
});

test('a damaged last report cannot price the valid prefix as a whole turn or poison neighboring turns',async()=>{
  const bad=record(5,'b','y',u(120,40,10),u(200,60,20),'beta');
  const sample=(n,t)=>record(n,t,'r',u(80,20,10));
  const project=log=>render(priceSnapshot(log.view(),log,defaults,bill));
  for(const damaged of [
    bad.replace(at(5),'invalid'),
    bad.replace('"response_id":"y"','"response_id":null'),
    bad.replace('"turn_id":"b"','"turn_id":null'),
    bad.replace(id,'invalid'),
    row(5,'token_usage_record',null),
    '{"type":"token_usage_record","payload":'
  ]) {
    const log=make(sample(1,'a'),finish(2,'a'),start(3,'b'),sample(4,'b'),damaged,finish(6,'b'),
      sample(7,'c'),finish(8,'c'));
    const s=await project(log);
    assert.deepEqual(s.trend.map(p=>p.usd>0),[true,false,true],damaged);
    assert.equal(s.trend[1].responses,null);
    assert.equal(s.trend[1].cached,null);
  }
  const log=make(sample(1,'a'),finish(2,'a'),sample(4,'b'),finish(6,'b'),sample(7,'c'),
    record(8,'c',null,u(120,40,10),u(200,60,20),'beta',{role:'auxiliary'}),
    record(8,'c',null,u(120,40,10),u(200,60,20),'beta',{thread_id:other}),finish(9,'c'));
  assert((await project(log)).trend.every(p=>p.usd>0));
  log.ingest(bad.replace('"response_id":"y"','"response_id":null'));
  assert.deepEqual((await project(log)).trend.map(p=>p.usd>0),[true,false,true]);
});

test('intermediate input/cache conflicts and contradictory cumulative writes withhold turn estimates',async()=>{
  const log=make(record(1,'a','x',u(80,20,10),u(90,20,10)),
    record(2,'a','y',u(120,40,10),u(200,60,20)),finish(3,'a'),
    record(4,'b','x',u(80,20,10),u(80,10,10)),record(5,'b','y',u(120,40,10),u(200,60,20)),finish(6,'b'),
    record(7,'c','x',u(80,20,10),{...u(80,20,10),cache_write_input_tokens:8}),finish(8,'c'),
    record(9,'d','x',u(80,20,10),{...u(80,20,10),cache_write_input_tokens:8}),
    record(10,'d','y',u(120,40,10),u(200,60,20)),finish(11,'d'));
  const s=await render(priceSnapshot(log.view(),log,defaults,bill));
  assert.equal(s.trend.length,4);
  assert(s.trend.every(p=>!('usd' in p)));
  assert.deepEqual(s.trend.map(p=>p.cached),[null,null,20,60]);
});

test('same-millisecond responses and completions do not cross-wire turns or overwrite gaps',async()=>{
  const log=make(record(1,'a','b',u(40,10,30),u(110,80,90)),record(1,'a','a',u(70,70,60)),
    record(1,'b','a',u(90,50,30)),finish(5,'b',4000,6000),finish(5,'a',3000,10));
  const s=await render(log.view());
  assert.deepEqual(s.trend.map(p=>[p.input,p.cached,p.rate,p.firstTokenMs,p.toolCalls]),
    [[90,50,7.5,null,null],[110,80,30,10,null]]);
});

test('model changes never import another model; gaps, failures and mixed turns cannot raise the peak',async()=>{
  const u1=u(100,80,20);
  const log=make(record(1,'a','1',u1),finish(2,'a'),
    record(3,'b','2',u1),event(4,'b','turn_aborted'),
    record(5,'c','3',u1),record(6,'c','4',u1,u(200,160,40),'beta'),finish(7,'c'),
    record(8,'d','5',u1,u1,'beta'),finish(9,'d',20),
    record(10,'e','6',u1,u(120,90,25)),finish(11,'e'),
    record(12,'f','7',u1),finish(13,'f'));
  const s=await render(log.view());
  assert.deepEqual(s.trend.map(p=>p.rate),[5,null,null,5]);
  assert.deepEqual(s.trend.filter(p=>!p.rate).map(p=>p.cached),[null,null]);
  assert.equal(s.insights.history.peak,5);
  assert.equal(s.counts.responses,6);
  assert.equal(s.counts.turns,5);
});

test('compaction spend, duplicate conflicts, auxiliary, inherited and unrelated responses stay out',async()=>{
  const sample=u(100,90,20);
  const log=make(record(1,'a','good',sample),finish(2,'a'),
    record(3,'b','fee',sample),finish(4,'b'),
    record(5,'c','conflict',sample),record(6,'c','conflict',u(100,80,20)),finish(7,'c'),
    record(8,'d','bad',sample,sample,'alpha',{role:'auxiliary'}),
    record(9,'d','foreign',sample,sample,'alpha',{thread_id:other}),
    record(10,'e','more',sample),finish(11,'e'));
  log.ingest(row(12,'compacted',{compaction_response_id:'fee'}));
  const s=await render(log.view());
  assert.deepEqual(s.trend.map(p=>p.at),[at(2),at(11)]);
  assert.deepEqual(s.counts,{turns:2,responses:2});
  log.ingest(row(13,'compacted',{compaction_response_id:'more'}));
  assert.equal((await render(log.view())).latest,null);
  const branch=new Ledger(id);
  for (const r of [row(0,'session_meta',{id,forked_from_id:other}),
      record(1,'a','foreign',sample,sample,'alpha',{thread_id:other}),finish(2,'a'),
      record(3,'b','own',sample),finish(4,'b')]) branch.ingest(r);
  assert.deepEqual((await render(branch.view())).counts,{turns:1,responses:1});
});

test('late invalidation of tools or TTFT does not invalidate a verified speed',async()=>{
  const log=make(start(0,'t'),tool(1,'t','PRIVATE'),record(2,'t','r',u(100,30,10)),finish(4,'t'));
  assert.equal((await render(log.view())).trend[0].toolCalls,1);
  log.ingest(row(5,'response_item',{type:'custom_tool_call',call_id:'PRIVATE',turn_id:'t'}));
  assert.equal((await render(log.view())).trend[0].toolCalls,null);
  log.ingest(finish(4,'t',4000,600));
  const s=await render(log.view());
  assert.equal(s.latest.firstTokenMs,null);
  assert.equal(s.trend[0].firstTokenMs,null);
  assert.equal(s.trend[0].rate,2.5);
});

test('disabled modules omit their fields; untrusted additional metadata stays private',async()=>{
  const log=make(record(1,'a','r',u(100,99,20)),finish(2,'a'),start(3,'b'),record(4,'b','f',u(50,20,30)));
  const view=log.view();
  view.insights.trend[0].private='PRIVATE';
  view.insights.trend[0].toolCalls='PRIVATE';
  view.insights.counts.secret='PRIVATE';
  const s=await render(view,{usage:false});
  for(const value of [s.current,...s.points,...s.trend]){
    assert(!Object.hasOwn(value,'input') && !Object.hasOwn(value,'cached'));
  }
  assert.equal(s.trend[0].toolCalls,null);
  assert.doesNotMatch(JSON.stringify(s),/PRIVATE/);
  assert.equal(await render(view,{speed:false}),undefined);
  assert.equal((await render(view,{speedMode:'last'})).current,undefined);
});

test('sparse same-model samples keep TTFT and tools after bounded cursor eviction',async()=>{
  const log=make();
  for(let i=0;i<55;i++) {
    const t='a'+i,model=i%3?'beta':'alpha';
    log.ingest(start(4*i,t));
    log.ingest(tool(4*i+1,t,'tool'+i));
    log.ingest(record(4*i+2,t,'r',u(100,i,10),u(100,i,10),model));
    log.ingest(finish(4*i+3,t,3000,10*i));
  }
  const s=await render(log.view());
  assert.equal(s.trend.length,19);
  assert.deepEqual(s.trend.map(p=>p.cached),Array.from({length:19},(_,i)=>3*i));
  const recent=s.trend.slice(-12);
  assert.deepEqual(recent.map(p=>p.cached),Array.from({length:12},(_,i)=>21+3*i));
  assert.equal(recent[0].firstTokenMs,210);
  assert.equal(recent[0].toolCalls,1);
  assert.equal(s.trend[0].firstTokenMs,0);
  assert(s.trend.every(p=>p.toolCalls===1));
  assert.equal(s.insights.history.count,19);
  assert.equal(s.counts.turns,55);
});

test('speed child discovery does not request context, tool arguments or message weights',()=>{
  const thread_id='aabcdeff-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const log=new Ledger(thread_id,{childRefs:true,speed:true,details:false});
  log.ingest(row(0,'session_meta',{id:thread_id}));
  log.ingest(event(1,'a','item_completed',{thread_id,item:{type:'SubAgentActivity',
    agent_thread_id:thread_id.toUpperCase(),kind:'completed'}}));
  assert.equal(log.childRefs.size,0);
  log.ingest(event(1,'a','item_completed',{thread_id,item:{type:'SubAgentActivity',
    agent_thread_id:other,agent_path:'/root/review',kind:'completed',message:'PRIVATE'}}));
  assert.equal(log.childRefs.get(other).name,'review');
  assert.equal(log.composition,undefined);
  const r=row(2,'response_item',{type:'message',role:'user',content:[{type:'text',text:'PRIVATE'}]});
  assert.deepEqual({...projectLine(r,'response_item',false,false,true).payload},{type:'message'});
  assert.doesNotMatch(JSON.stringify(log.view()),/PRIVATE|22222222/);
});

test('long trends retain 24 verified positions, full-turn history and missing clocks independently',async()=>{
  const log=make();
  for (let i=0;i<40;i++) {
    const key='PRIVATE-'+i;
    log.ingest(start(i*4,key));
    log.ingest(record(i*4+1,key,'PRIVATE-r',u(100,i,20)));
    log.ingest(finish(i*4+2,key,i===35?null:1000));
  }
  const snapshot=log.view();
  const speed=await render(snapshot);
  assert.equal(speed.trend.length,24);
  assert.deepEqual(speed.trend.map(p=>p.cached),Array.from({length:24},(_,i)=>i===19?null:i+16));
  assert.equal(speed.insights.history.count,39);
  assert.equal(speed.insights.history.peak,20);
  const expanded=await render({...snapshot,insights:{...snapshot.insights,trend:[...snapshot.insights.trend,...snapshot.insights.trend]}});
  assert.deepEqual(expanded.trend,speed.trend);
  assert.doesNotMatch(JSON.stringify(speed),/PRIVATE|turn_id|response_id|reasonCode/);
});
