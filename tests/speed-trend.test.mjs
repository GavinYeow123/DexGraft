import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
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

// Timing belongs to the primary ledger, independently of speed sampling.
const ms=n=>Date.parse(at(n));
const historical=(id,n,durationMs,status='completed')=>({id,startedAt:ms(n)/1000,
  completedAt:Math.floor((ms(n)+durationMs)/1000),durationMs,status,items:[]});

const answer=(fields={},item={},envelope={})=>JSON.stringify({timestamp:at(9),type:'event_msg',...envelope,
  payload:{type:'item_completed',thread_id:id,turn_id:'PRIVATE-turn',
    item:{type:'AgentMessage',id:'PRIVATE-item',content:['SECRET TEXT'],phase:'final_answer',...item},
    started_at_ms:ms(7),completed_at_ms:ms(9),content_token_count:100,...fields}});
const begin=start(0,'PRIVATE-turn'), report=record(9,'PRIVATE-turn','PRIVATE-report',u(100,0,250)),
  complete=finish(10,'PRIVATE-turn',10000);

test('the native final answer stays separate from whole-turn rates and does not decode message text',async()=>{
  const expected={output:100,durationMs:2000,rate:50,beforeMs:7000};
  for (const options of [{},{companion:true},{details:true},{childRefs:true,companion:true}]) {
    const log=new Ledger(id,options);
    for(const r of [row(0,'session_meta',{id}),begin,answer({}, {phase:'commentary'}),answer(),answer(),complete])
      log.ingest(r);
    assert.equal(log.view().speed.latest,null);
    log.ingest(report); // usage may arrive late
    const view=log.view(),s=await render(view);
    assert.deepEqual(s.latest.reply,expected);
    assert.deepEqual(s.trend[0].reply,{output:100,durationMs:2000,rate:50});
    assert.deepEqual([s.latest.rate,s.trend[0].rate,s.insights.history.rate,view.speed.average],[25,25,25,25]);
    assert(!('reply' in view.speed.samples[0]));
    assert.doesNotMatch(JSON.stringify(view),/SECRET|PRIVATE|content_token_count/);
    const bad={...view,speed:{latest:{...s.latest,reply:{...expected,body:'SECRET'}}}};
    assert.deepEqual((await render(bad)).latest.reply,expected);
    bad.speed.latest.reply.rate++;
    assert(!('reply' in (await render(bad)).latest));
    log.ingest(answer({content_token_count:120}));
    assert(!('reply' in log.view().speed.latest));
    assert(!('reply' in (await render(log.view())).trend[0]));
  }
  const original=JSON.parse;
  try {
    JSON.parse=(s,...args)=>{assert(!s.includes('SECRET'));return original(s,...args);};
    const raw=answer({content_token_count:'SECRET'},{phase:'SECRET'});
    assert.doesNotMatch(JSON.stringify(projectLine(raw,'event_msg')),/SECRET/);
    assert.equal(projectLine(answer(),'event_msg',true).payload.content_token_count,undefined);
  } finally { JSON.parse=original; }
});

test('verified reply points keep their turn through sparse histories, eviction and conflicting replays',async()=>{
  const log=make();
  const msg=(i,extra={})=>event(6*i+4,'PRIVATE-'+i,'item_completed',{thread_id:id,
    item:{type:'AgentMessage',id:'PRIVATE-msg',phase:'final_answer',text:'PRIVATE'},
    started_at_ms:ms(6*i+3),completed_at_ms:ms(6*i+4),content_token_count:20+i,...extra});
  for(let i=0;i<=78;i++){
    const t='PRIVATE-'+i,n=6*i,model=i%3?'beta':'alpha',usage=u(50,10,200);
    log.ingest(start(n,t));
    log.ingest(record(n+1,t,'PRIVATE-r',usage,usage,model));
    if (i!==30) log.ingest(msg(i));
    log.ingest(finish(n+5,t,5000));
  }
  const read=async()=>render(priceSnapshot(log.view(),log,defaults,bill));
  const s=await read();
  assert.equal(s.trend.length,24);
  assert.equal(s.insights.history.count,27);
  assert(log.speeds.turns.size<=24);
  assert(!log.speeds.turns.has('PRIVATE-9'));
  for(const [j,p] of s.trend.entries()){
    const i=j*3+9;
    assert.equal(p.rate,40);
    assert.deepEqual(p.reply,i===30?undefined:{output:20+i,durationMs:1000,rate:20+i});
    assert(p.usd>0);
  }
  assert.doesNotMatch(JSON.stringify(s),/PRIVATE|item_id|thread_id|turn_id|[a-f0-9]{64}/);
  log.ingest(msg(9));
  assert.deepEqual((await read()).trend,s.trend,'same retired message is idempotent');
  log.ingest(msg(9,{content_token_count:58}));
  log.ingest(event(550,'PRIVATE-12','task_error'));
  const revised=await read();
  assert.deepEqual(revised.trend.slice(0,3).map(p=>p.reply?.rate),[undefined,undefined,35]);
  assert.equal(revised.latest.reply.rate,98);
  log.ingest(row(551,'session_meta',{id,parent_thread_id:other}));
  const secondary=await read();
  assert(!secondary.latest.reply && secondary.trend.every(p=>!p.reply));
});

test('reply trends backfill late messages only for matching unambiguous turns, even at equal times',async()=>{
  const suffix='PRIVATE-turn',same=n=>answer({turn_id:n,content_token_count:n==='b'?60:100});
  const log=make(begin,start(1,'b'),report,record(9,'b','PRIVATE-report',u(100,0,250)),
    finish(10,'b',9000),complete);
  const rates=async()=>(await render(log.view(),{usage:false,localStats:false})).trend.map(p=>p.reply?.rate);
  assert.deepEqual(await rates(),[undefined,undefined]);
  log.ingest(answer({thread_id:other}));
  log.ingest(answer({turn_id:suffix},{},{turn_id:'b'}));
  assert.deepEqual(await rates(),[undefined,undefined]);
  log.ingest(same(suffix));log.ingest(same('b'));
  assert.deepEqual(await rates(),[30,50]);
  log.ingest(record(9,'b',null,u(200,0,200)));
  assert.deepEqual(await rates(),[undefined,50]);
  log.ingest(event(12,suffix,'task_error'));
  assert.deepEqual(await rates(),[undefined,undefined]);
});

test('bridge strips private reply fields, rejects invalid clocks and never synthesizes a historical reply',async()=>{
  const view=make(begin,report,answer(),complete).view(),p=view.insights.trend[0];
  const valid={output:100,durationMs:2000,rate:50};
  const projections=[{...valid,beforeMs:7000,body:'PRIVATE'},null,{...valid,rate:51},
    {output:19,durationMs:1000,rate:19},{output:250,durationMs:250,rate:1000},
    {output:300,durationMs:2000,rate:150},{output:100,durationMs:20000,rate:5}];
  view.insights.trend=projections.map(reply=>({...p,reply}));
  view.insights.trend.push({...p,rate:0},{...p,output:3000,durationMs:30000,rate:100,
    reply:{output:600,durationMs:1000,rate:600}});
  const dto=await render(view);
  assert.deepEqual(dto.trend[0].reply,valid);
  assert(dto.trend.slice(1).every(x=>!x.reply));
  assert.doesNotMatch(JSON.stringify(dto),/PRIVATE/);
});

test('comparison uses only earlier matching effort and model, excluding the judged turn and incomplete peers',async()=>{
  const log=make();
  function add(i,output,seconds,model='alpha',effort='high',gap=false){
    const n=i*20,turn_id='PRIVATE-'+i,usage=u(100,40,output);
    log.ingest(row(n,'turn_context',{turn_id,model,effort}));
    log.ingest(start(n,turn_id));
    log.ingest(record(n+1,turn_id,'r',usage,usage,model));
    if (gap) log.ingest(record(n+1,turn_id,null,usage,usage,model));
    log.ingest(finish(n+seconds,turn_id,seconds*1000));
  }
  add(0,40,2);
  add(1,1400,2,'beta');
  add(2,1200,2,'alpha','low');
  add(3,1800,2,'alpha','high',true);
  add(4,120,3);
  add(5,240,4);
  assert.equal(log.view().insights.history.prior,undefined);
  add(6,60,10);
  const view=log.view(),h=(await render(view)).insights.history;
  assert.deepEqual(h.prior,{count:3,rate:400/9,median:40});
  assert.equal(h.effort,'high');
  assert.equal(h.crossEffort,false);
  assert.doesNotMatch(JSON.stringify(h),/PRIVATE/);
  const copy=structuredClone(view);
  copy.insights.history.prior.extra='PRIVATE';
  assert.deepEqual((await render(copy)).insights.history,h);
  for (const patch of [{crossEffort:true},{effort:null},{count:3},{to:at(1)},
                       {prior:{...h.prior,count:2}},{prior:{...h.prior,rate:'PRIVATE'}}]){
    copy.insights.history={...h,...patch};
    assert.equal((await render(copy)).insights.history.prior,undefined);
  }
  log.ingest(start(140,'next'));
  assert.equal(log.view().insights.history.prior,undefined,'no comparison before a new turn reports');
  assert.equal((await render(log.view())).insights.history.prior,undefined);
  add(8,100,2,'alpha','low');
  assert.equal(log.view().insights.history.prior,undefined);
  add(9,100,2,'alpha',null);
  assert.equal(log.view().insights.history.prior,undefined);
  add(10,100,2,'alpha','high',true);
  assert.equal(log.view().insights.history.prior,undefined);
});

test('ties, an active model switch and a later conflicting report cannot move an evaluated turn into its baseline',()=>{
  const log=make();
  for (const [i,n,output] of [[0,0,20],[1,5,40],[2,10,60],[3,15,1000],[4,15,2000]]){
    const turn_id='PRIVATE-'+i;
    log.ingest(row(n,'turn_context',{turn_id,model:'alpha',effort:'high'}));
    log.ingest(record(n+1,turn_id,'r',u(50,25,output)));
    log.ingest(finish(n+2,turn_id,2000));
  }
  const view=log.view();
  assert.deepEqual(view.insights.history.prior,{count:3,rate:20,median:20});
  log.ingest(event(18,'PRIVATE-4','thread_settings_applied',{thread_settings:{model:'beta',effort:'low'}}));
  assert.equal(log.view().insights.history.prior,undefined);
  log.ingest(event(19,'PRIVATE-4','thread_settings_applied',{thread_settings:{model:'alpha',effort:'high'}}));
  assert.equal(log.view().insights.history.prior.count,3);
  log.ingest(record(6,'PRIVATE-1','r',u(50,25,45)));
  assert.equal(log.view().insights.history.prior,undefined);
});

test('reply start is relative to its own turn, never inferred from the leftover duration',async()=>{
  const sample=(start,end=ms(9))=>make(begin,report,answer({started_at_ms:start,completed_at_ms:end}),complete).view();
  const view=sample(ms(0));
  assert.equal((await render(view)).latest.reply.beforeMs,0);
  const shifted=make(start(3,'PRIVATE-turn'),report,answer(),finish(10,'PRIVATE-turn',7000));
  assert.equal((await render(shifted.view())).latest.reply.beforeMs,4000);
  // Timestamp tolerance for an otherwise usable native rate does not authorize a negative wait.
  const early=sample(ms(0)-20);
  assert.equal((await render(early)).latest.reply.rate,100000/9020);
  assert(!('beforeMs' in early.speed.latest.reply));
  const late=make(begin,report,answer({completed_at_ms:ms(10)}),finish(10,'PRIVATE-turn',9950));
  assert.equal(late.view().speed.latest.reply.rate,100/3);
  assert(!('beforeMs' in late.view().speed.latest.reply));
  for (const beforeMs of [-1,0.5,'SECRET',1001,undefined]) {
    view.speed.latest.reply.beforeMs=beforeMs;
    assert(!('beforeMs' in (await render(view)).latest.reply));
  }
});

test('foreign, conflicting, short or failed messages cannot supply a native reply sample',()=>{
  const noReply=(...rows)=>assert.equal(make(begin,report,...rows,complete).view().speed.latest?.reply,undefined);
  for (const fields of [{thread_id:other},{thread_id:null},{turn_id:'other'},{content_token_count:null},
      {content_token_count:'100'},{content_token_count:19},{content_token_count:251},{error:'SECRET'},
      {started_at_ms:ms(9)-499},{started_at_ms:ms(-2)},{completed_at_ms:ms(11)},{completed_at_ms:null}])
    noReply(answer(fields));
  for (const item of [{id:''},{type:'UserMessage'},{phase:null},{phase:'partial_answer'},{phase:'commentary'}])
    noReply(answer({},item));
  noReply(answer({}, {}, {thread_id:other}));
  noReply(answer({}, {}, {turn_id:'other'}));
  noReply(answer(),answer({}, {id:'second'}));
  noReply(answer(),event(10,'PRIVATE-turn','turn_aborted'));
  noReply(answer(),event(10,'PRIVATE-turn','error'));
  noReply(answer(),event(10,'PRIVATE-turn','task_error'));
  noReply(answer(),row(10,'session_meta',{id,source:{subagent:{}}}));
  const child=make(row(0,'session_meta',{id,parent_thread_id:other}),begin,answer(),report,complete);
  assert.equal(child.view().speed.latest.reply,undefined);
  const flushed=make(start(-30,'PRIVATE-turn'),record(9,'PRIVATE-turn','r',u(100,0,900)),
    answer({content_token_count:700,started_at_ms:ms(8)}),finish(10,'PRIVATE-turn',40000));
  assert.equal(flushed.view().speed.latest.reply,undefined);
  const edge=make(begin,report,answer({content_token_count:20,started_at_ms:ms(9)-500}),complete);
  assert.equal(edge.view().speed.latest.reply.rate,40);
  edge.ingest(start(11,'next'));
  edge.ingest(record(12,'next','next-id',u(100,0,40)));
  edge.ingest(finish(15,'next'));
  edge.ingest(answer());
  assert(!('reply' in edge.view().speed.latest));
});

test('only the active dynamic main composer receives its scoped hash, never a raw turn identifier',async()=>{
  const log=make(begin),view=log.view();
  const hash=createHash('sha256').update(id+'\nPRIVATE-turn').digest('hex');
  assert.doesNotMatch(JSON.stringify(view),/PRIVATE|binding|[0-9a-f]{64}/);
  const allowed={reviewed:true,content:true};
  async function sent(snapshot,opts={},privacy=allowed,thread=id){
    const widget=new IsolatedWidget(null,{privacy});
    let data;
    widget.evaluate=expr=>{
      assert.doesNotMatch(expr,/PRIVATE/);
      data=JSON.parse('['+expr.split('?.update(')[1].slice(0,-1)+']')[1];
      return true;
    };
    await widget.update(thread,snapshot,{...defaults,speedMode:'dynamic',...opts},1);
    return data.speed?.timing?.turnHash;
  }
  assert.equal(await sent(view),hash);
  assert.equal(await sent(view,{},allowed,other),undefined);
  for(const opts of [{speed:false},{speedMode:'history'},{speedMode:'last'}])assert.equal(await sent(view,opts),undefined);
  for(const p of [{content:true},{reviewed:true},{}])assert.equal(await sent(view,{},p),undefined);
  assert.equal(await sent(make(row(0,'session_meta',{id,source:{subagent:{}}}),begin).view()),undefined);
  log.ingest(report);
  assert.equal(await sent(log.view()),hash);
  log.ingest(complete);
  assert.equal(await sent(log.view()),undefined);
  log.ingest(start(12,'next'));
  assert.notEqual(await sent(log.view()),hash);
});

test('runtime starts before output; display ticks never change a sampled denominator',()=>{
  const log=make(start(10,'PRIVATE'));
  const initial=log.view();
  assert.equal(initial.speed.current,null);
  const clock=initial.timing;
  assert.equal(clock.status,'running');
  assert.equal(clock.startMs,ms(10));
  assert.equal(clock.turnMs,null);
  assert.equal(clock.totalMs,null);
  assert.equal(ms(72)-clock.startMs,62000);
  assert(clock.liveUntilMs>ms(72) && clock.liveUntilMs<ms(86410));
  log.ingest(record(13,'PRIVATE','r',u(10,0,300)));
  assert.equal(log.view().speed.current.rate,100);
  assert.equal(log.view().timing.startMs,clock.startMs);
  log.ingest(finish(14,'PRIVATE',3917,0));
  const end=log.view();
  assert.equal(end.speed.latest.rate,300000/3917);
  assert.equal(end.timing.startMs,clock.startMs);
  assert.deepEqual([end.timing.status,end.timing.turnMs,end.timing.totalMs,end.timing.firstTokenMs],
    ['completed',3917,3917,0]);
  assert.equal(clock.status,'running');
  assert.doesNotMatch(JSON.stringify(end.timing),/PRIVATE|modelMs/);
});

test('runtime joins all known intervals, including failures, without counting idle gaps, replays or child time',()=>{
  const log=make();
  for(let i=0;i<34;i++) {
    const n=i*86400,t='t'+i;
    log.ingest(start(n,t));log.ingest(finish(n+4,t,4000,i*10));
    log.ingest(start(n,t));log.ingest(finish(n+4,t,4000,i*10));
  }
  const n=34*86400;
  log.ingest(event(n,'bad','turn_started'));
  log.ingest(event(n+8,'bad','turn_aborted'));
  log.ingest(start(n+10,'err'));
  log.ingest(record(n+11,'err','r',u(100,0,30)));
  log.ingest(event(n+15,'err','error'));
  log.ingest(event(n+20,'foreign','task_complete',{duration_ms:5000,thread_id:other}));
  const result=log.view(), t=result.timing;
  assert.equal(result.speed.latest,null);
  assert.equal(result.insights.history.count,0);
  assert.deepEqual([t.status,t.turnMs,t.totalMs,t.valid,t.turns,t.interrupted,t.failed,t.partial],
    ['failed',5000,149000,36,36,1,1,false]);
  assert.deepEqual([t.firstTokenMs,t.averageFirstTokenMs,t.firstTokenCount],[null,165,34]);
  log.ingest(start(n+20,'new'));
  log.ingest(event(n+25,undefined,'turn_aborted'));
  assert.notEqual(log.view().timing.status,'running');
});

test('overlaps are merged and the running turn contributes only once',()=>{
  const log=make(start(0,'a'),start(5,'b'),finish(10,'a',10000));
  const active=log.view().timing;
  assert.deepEqual([active.status,active.startMs,active.totalMs,active.closedMs],['running',ms(5),5000,10000]);
  log.ingest(finish(15,'b',10000));
  assert.equal(log.view().timing.totalMs,15000);
  log.ingest(start(30,'c'));
  log.ingest(start(40,'d'));
  log.ingest(finish(41,'d',1000,1501));
  const partial=log.view().timing;
  assert.deepEqual([partial.turns,partial.valid,partial.totalMs,partial.partial,partial.firstTokenMs],
    [4,3,16000,true,null]);
  log.ingest(finish(41,'d',1000,501));
  log.ingest(finish(41,'d',1000,502));
  assert.equal(log.view().timing.firstTokenMs,null);
  log.ingest(finish(41,'d',8000,502));
  assert.equal(log.view().timing.totalMs,15000);
});

test('history stays scoped, accepts only timing metadata and cannot replace the live cursor',()=>{
  const log=make(start(10,'a'),finish(15,'a',5000),start(100,'live'));
  const rows=[historical('a',10,5000),historical('b',30,30000),historical('live',100,8000,'interrupted')];
  assert.equal(log.mergeTimingHistory(other,rows),false);
  assert.equal(log.mergeTimingHistory(id,[{...rows[0],items:[{text:'PRIVATE'}]}]),false);
  assert.equal(log.mergeTimingHistory(id,rows),true);
  assert.equal(log.mergeTimingHistory(id,rows),true);
  const t=log.view().timing;
  assert.deepEqual([t.status,t.startMs,t.totalMs,t.valid,t.turns,t.interrupted],['running',ms(100),35000,2,3,0]);
  log.ingest(finish(103,'live',3000));
  assert.equal(log.view().timing.totalMs,38000);
  log.mergeTimingHistory(id,[historical('a',10,20000),...rows.slice(1)]);
  const conflict=log.view().timing;
  assert.equal(conflict.partial,true);
  assert.equal(conflict.totalMs,33000);
  const incomplete=make(start(1,'one'),start(5,'two'));
  incomplete.mergeTimingHistory(id,[historical('one',1,3512)]);
  assert.equal(incomplete.view().timing.totalMs,3512);
  const empty=make();
  empty.mergeTimingHistory(id,[historical('a',0,800000),historical('b',1000,700000),historical('c',2000,600000),
    historical('d',3000,598000),historical('e',4000,24000,'interrupted')]);
  assert.deepEqual([empty.view().timing.totalMs,empty.view().timing.valid,empty.view().timing.turns,
    empty.view().timing.interrupted,empty.view().timing.partial],[2698000,4,5,0,true]);
});

test('unreliable local starts, truncated terminal events, forks and opt-out cannot leave a running timer',()=>{
  const log=make(start(0,'a'),event(70,'b','task_started',{started_at:1}));
  assert.notEqual(log.view().timing.status,'running');
  log.ingest(start(80,'c'));
  log.ingest('{"type":"event_msg","payload":{"type":"turn_complete","turn_id":"c"');
  assert.notEqual(log.view().timing.status,'running');
  assert.equal(log.view().timing.partial,true);
  for(const opts of [{speed:false},{metadataOnly:true}]) {
    const l=new Ledger(id,opts);
    l.ingest(row(0,'session_meta',{id}));l.ingest(start(0,'a'));
    assert(!l.view().timing);
    assert.equal(l.mergeTimingHistory(id,[historical('a',0,5000)]),false);
  }
  const fork=new Ledger(id);
  fork.ingest(row(0,'session_meta',{id,forked_from_id:other}));
  fork.ingest(start(1,'inherited'));
  assert(!fork.view().timing);
  assert.equal(fork.mergeTimingHistory(id,[historical('inherited',1,3000)]),false);
});

test('tool clocks require explicitly matched item timestamps, trim to turn and merge overlap',()=>{
  const item=(n,key,kind,begins,fields={})=>event(n,'t',begins?'item_started':'item_completed',{
    thread_id:id,item:{id:key,type:kind,arguments:'PRIVATE',output:'PRIVATE'},
    [begins?'started_at_ms':'completed_at_ms']:ms(n),...fields});
  const log=make(start(0,'t'));
  for(const [a,b,key,kind] of [[-1,10,'PRIVATE-a','CommandExecution'],[5,15,'PRIVATE-b','McpToolCall'],
      [17,24,'PRIVATE-c','DynamicToolCall']]) {
    log.ingest(item(a,key,kind,true));
    log.ingest(item(b,key,kind,false));
    log.ingest(item(b,key,kind,false));
  }
  log.ingest(item(1,'d','McpToolCall',true,{thread_id:other}));
  log.ingest(item(2,'d','McpToolCall',false,{thread_id:other}));
  log.ingest(finish(20,'t',20000));
  const measured=log.view().timing;
  assert.deepEqual([measured.toolMs,measured.timedTools,measured.toolCalls],[18000,3,3]);
  assert.doesNotMatch(JSON.stringify(measured),/PRIVATE|output|arguments/);
  log.ingest(item(8,'PRIVATE-b','McpToolCall',false));
  assert.equal(log.view().timing.toolMs,13000);
  assert.equal(log.view().timing.partialTools,true);
  const onlyCounts=make(start(0,'t'),tool(1,'t','PRIVATE'),finish(3,'t',3000));
  assert.equal(onlyCounts.view().timing.toolMs,null);
  assert.equal(onlyCounts.view().speed.latest,null);
});

const toolEvent=(n,key,starts=true,fields={},envelope={})=>JSON.stringify({timestamp:at(n),type:'event_msg',...envelope,
  payload:{type:starts?'item_started':'item_completed',thread_id:id,turn_id:'t',
    item:{id:key,type:'CommandExecution',arguments:'PRIVATE'},[starts?'started_at_ms':'completed_at_ms']:ms(n),...fields}});

test('the oldest open tool is scoped to one live turn before the first usage report',async t=>{
  t.mock.method(Date,'now',()=>ms(30));
  const log=make(start(1,'t'),tool(2,'t','PRIVATE-call'));
  const read=()=>log.view().timing;
  assert.equal(read().activeToolStartMs,undefined);
  const a=toolEvent(4,'PRIVATE-a'), b=toolEvent(5,'PRIVATE-b',true,{item:{type:'mcpToolCall',id:'PRIVATE-b'}});
  log.ingest(b);log.ingest(a);
  const view=log.view(),initial=view.timing;
  assert.equal(view.speed.current,null);
  assert.equal(initial.activeToolStartMs,ms(4));
  assert.equal(initial.turnToolMs,null);
  const sent=await render(view);
  assert.equal(sent.timing.activeToolStartMs,ms(4));
  assert.doesNotMatch(JSON.stringify(sent),/PRIVATE|arguments|turnHash/);
  log.ingest(b.replace(at(5),at(25)));
  assert.equal(read().liveUntilMs,initial.liveUntilMs);
  log.ingest(toolEvent(6,'PRIVATE-a',false));
  log.ingest(a);
  assert.equal(read().activeToolStartMs,ms(5));
  assert.equal(initial.activeToolStartMs,ms(4));
  log.ingest(toolEvent(7,'PRIVATE-b',false,{item:{type:'mcpToolCall',id:'PRIVATE-b'}}));
  assert.equal(read().activeToolStartMs,undefined);
  log.ingest(toolEvent(8,'c',true,{item:{type:'DynamicToolCall',id:'c'}}));
  assert.equal(read().activeToolStartMs,ms(8));
  log.ingest(start(9,'next'));
  assert.equal(read().activeToolStartMs,undefined);
  log.ingest(toolEvent(10,'late'));
  assert.equal(read().activeToolStartMs,undefined);
});

test('a tool clock disappears on conflicts, gaps and termination and rejects unscoped starts',async t=>{
  t.mock.method(Date,'now',()=>ms(30));
  const a=toolEvent(4,'a');
  for (const records of [
    [toolEvent(4,'a',true,{}, {thread_id:other})],[toolEvent(4,'a',true,{}, {turn_id:'other'})],
    [toolEvent(4,'a',true,{thread_id:other})],[toolEvent(4,'a',true,{thread_id:undefined})],
    [toolEvent(4,'a',true,{started_at_ms:ms(0)})],[toolEvent(4,'a',true,{started_at_ms:ms(6)})],
    [toolEvent(4,'a',true,{startedAtMs:ms(3)})],[a,toolEvent(4,'a',true,{success:false})],
    [toolEvent(4,'a',true,{status:'failed'})],[toolEvent(4,'a',true,{started_at_ms:null})],
    [toolEvent(4,'a',true,{item:{type:'AgentMessage',id:'a'}})],[toolEvent(4,' ')],
    [a,toolEvent(5,'a')],[a,toolEvent(6,'a',false,{completed_at_ms:null})],
    [a,toolEvent(6,'a',false,{item:{type:'DynamicToolCall',id:'a'}})],
    [toolEvent(5,'a',false),a],[a,toolEvent(5,'a',false).slice(0,-3)],
    [a,event(5,'t','task_error'),a],[a,event(5,'t','turn_aborted')],[a,event(5,'t','error')],[a,finish(5,'t')]
  ]) assert.equal(make(start(1,'t'),...records).view().timing.activeToolStartMs,undefined);
  const view=make(start(1,'t'),a).view();
  for (const changes of [{activeToolStartMs:ms(0)},{activeToolStartMs:ms(31)},{activeToolStartMs:'SECRET'},
      {liveUntilMs:ms(30)},{status:'failed'},{startMs:ms(2)}])
    assert.equal((await render({...view,timing:{...view.timing,...changes}})).timing.activeToolStartMs,undefined);
  for (const speedMode of ['history','last']) assert.equal((await render(view,{speedMode})).timing.activeToolStartMs,undefined);
  const child=make(row(0,'session_meta',{id,parent_thread_id:other}),start(1,'t'),a);
  assert.equal((await render(child.view())).timing.activeToolStartMs,undefined);
  const stalled=make(start(1,'t'),a);
  stalled.ingest(record(1000,'t','resume',u(10,0,5)));
  assert.equal(stalled.view().timing.activeToolStartMs,undefined);
  stalled.ingest(toolEvent(1001,'b'));
  assert.equal(stalled.view().timing.activeToolStartMs,ms(1001));
});

test('completed turn tool time is local, merged and withheld on gaps, failure or a new turn',async()=>{
  const item=(n,t,key,begins)=>event(n,t,begins?'item_started':'item_completed',{
    thread_id:id,item:{id:key,type:'CommandExecution'},[begins?'started_at_ms':'completed_at_ms']:ms(n)});
  const calls=(n,t,key)=>[tool(n,t,key),item(n,t,key,true),item(n+4,t,key,false)];
  const log=make(start(0,'a'),...calls(1,'a','one'),finish(6,'a',6000),
    start(7,'b'),...calls(8,'b','two'),...calls(9,'b','three'),finish(14,'b',7000));
  const read=()=>log.view().timing;
  assert.deepEqual([read().toolMs,read().turnToolMs,read().turnOverlap],[9000,5000,false]);
  assert.equal((await render(log.view())).timing.turnToolMs,5000);
  assert.equal(await render(log.view(),{speed:false}),undefined);
  log.ingest(item(3,'a','',true));
  assert.equal(read().turnToolMs,5000,'malformed item in an older turn');
  log.ingest(item(12,'b','three',false));
  assert.equal(read().turnToolMs,null,'conflicting endpoint');
  log.ingest(start(15,'c'));
  assert.equal(read().turnToolMs,null);
  for (const row of [...calls(16,'c','four'),finish(22,'c',7000,2000)]) log.ingest(row);
  assert.deepEqual([read().turnToolMs,read().turnOverlap,read().partialTools],[4000,true,true]);
  for (const rows of [
    [...calls(1,'t','ok'),item(6,'t','',true),finish(8,'t',8000)],
    [tool(1,'t','only'),item(1,'t','only',true),finish(8,'t',8000)],
    [...calls(1,'t','ok'),tool(6,'t','missing'),finish(8,'t',8000)],
    [...calls(1,'t','ok'),event(8,'t','turn_aborted')],
    [...calls(1,'t','ok'),event(8,'t','error')],
    [finish(8,'t',8000)]
  ]) assert.equal(make(start(0,'t'),...rows).view().timing.turnToolMs,null);
});

test('reply timing is local to one verified clock and detects overlap before adding durations',async()=>{
  const key='PRIVATE-turn';
  const timed=(from,to)=>make(begin,tool(from,key,'x'),
    event(from,key,'item_started',{thread_id:id,item:{id:'x',type:'CommandExecution'},started_at_ms:ms(from)}),
    event(to,key,'item_completed',{thread_id:id,item:{id:'x',type:'CommandExecution'},completed_at_ms:ms(to)}),
    report,answer(),complete);
  for(const [from,to,overlap] of [[1,7,false],[1,8,true],[7,8,true],[9,10,false]]){
    const view=timed(from,to).view(), data=await render(view);
    assert.equal(data.timing.turnToolMs,(to-from)*1000);
    assert.equal(data.timing.turnOverlap,false);
    assert.equal(data.timing.replyOverlap,overlap);
    assert.doesNotMatch(JSON.stringify([view,data]),/PRIVATE|replySpan|SECRET/);
  }
  for(const [first,overlap] of [[null,false],[7000,false],[7001,true]]){
    const view=make(begin,report,answer(),finish(10,key,10000,first)).view();
    assert.equal((await render(view)).timing.replyOverlap,overlap);
  }
  const log=make(begin,report,complete);
  assert.equal((await render(log.view())).timing.replyOverlap,undefined);
  log.ingest(answer());
  const before=log.view();
  assert.equal((await render(before)).timing.replyOverlap,false);
  assert.equal(log.mergeTimingHistory(id,[historical(key,0,10000)]),true);
  const fresh=log.speedView();
  assert.equal((await render({...before,timing:fresh.timing})).timing.replyOverlap,undefined);
  assert.equal((await render({...before,...fresh})).timing.replyOverlap,false);
  assert.equal(log.mergeTimingHistory(id,[historical('unrelated',0,10000)]),true);
  const different=await render(log.view());
  assert.equal(different.latest.reply.rate,50);
  assert.equal(different.timing.replyOverlap,undefined,'equal timestamps and durations do not prove turn identity');
  const skewed=make(begin,report,answer({started_at_ms:ms(0)-10}),complete);
  assert.equal((await render(skewed.view())).timing.replyOverlap,undefined);
  before.speed.latest.reply.beforeMs++;
  assert.equal((await render(before)).timing.replyOverlap,undefined);
});

test('history and trend use the same effort and weighted turn clock, identifying fallback when sparse',()=>{
  const log=make();
  for(const [n,effort,output,span] of [[0,'low',2000,1],[5,'high',100,2],[10,'high',200,3]]) {
    const t='turn-'+n;
    log.ingest(row(n,'turn_context',{turn_id:t,model:'alpha',effort}));
    log.ingest(record(n+1,t,'r',u(20,0,output)));log.ingest(finish(n+span,t,span*1000));
    const {history:h,trend}=log.view().insights;
    if (n===5) assert.deepEqual([h.count,h.crossEffort],[2,true]);
    if (n===10) {
      assert.deepEqual([h.basis,h.effort,h.count,h.rate,h.crossEffort],['turn','high',2,60,false]);
      assert.deepEqual(trend.map(p=>p.at),[at(7),at(13)]);
    }
  }
});

test('timing cache survives repeats and unverified CLI state never replaces active or historical local evidence',()=>{
  const log=make(start(0,'known'),finish(4,'known'),start(9,'live'));
  const before=log.view().timing;
  assert.equal(before,log.view().timing);
  assert.deepEqual([before.firstTokenMs,before.previousFirstTokenMs],[null,350]);
  const response=record(12,'live','r',u(20,0,30));
  log.ingest(response);
  const live=log.view().timing;
  assert.equal(live.liveUntilMs-before.liveUntilMs,3000);
  log.ingest(response);
  assert.equal(log.view().timing,live);
  log.ingest(response.replace(at(12),at(900)));
  assert.equal(log.view().timing,live); // replay cannot keep a lost turn alive
  const page=[{...historical('known',0,4000),durationMs:null},
    historical('live',9,3000,'completed')];
  assert.equal(log.mergeTimingHistory(id,page),true);
  const t=log.view().timing;
  assert.deepEqual([t.status,t.valid,t.totalMs,t.startMs,t.partial],['running',1,4000,ms(9),true]);
  for(const item of [{...page[0],threadId:other},{...page[0],itemsView:'loaded'}]) {
    assert.equal(log.mergeTimingHistory(id,[item]),false);
    assert.equal(log.view().timing,t);
  }
  log.ingest(finish(12,'live',3000));
  assert.deepEqual([log.view().timing.status,log.view().timing.totalMs,log.view().timing.partial],['completed',7000,false]);
});

test('a missing start is not a zero, terminal conflicts stay unknown, unchanged tool metadata cannot invent a duration',()=>{
  const log=make(event(2,'empty','task_complete'),start(3,'bad'),start(5,'bad'));
  assert.deepEqual([log.view().timing.totalMs,log.view().timing.valid,log.view().timing.status],[null,0,'unknown']);
  log.ingest(finish(9,'bad'));
  log.ingest(event(9,'bad','turn_aborted'));
  assert.deepEqual([log.view().timing.status,log.view().timing.totalMs,log.view().timing.partial],['unknown',null,true]);
  const otherLog=make(start(10,'t'),event(11,'t','item_started',{thread_id:id,
    item:{type:'McpToolCall',id:'PRIVATE'}}),event(14,'t','item_completed',{thread_id:id,
    item:{type:'McpToolCall',id:'PRIVATE',durationMs:2500}}),finish(16,'t',6000));
  assert.deepEqual([otherLog.view().timing.toolMs,otherLog.view().timing.timedTools],[null,0]);
});
