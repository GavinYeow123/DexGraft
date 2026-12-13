import test from 'node:test';
import assert from 'node:assert/strict';
import {Ledger} from '../src/telemetry.mjs';
import {IsolatedWidget} from '../src/bridge.mjs';
import {defaults} from '../src/settings.mjs';
const id='11111111-1111-4111-8111-111111111111';
const time=n=>new Date(Date.UTC(2026,0,2,0,0,n)).toISOString();
const line=(n,type,payload)=>({timestamp:time(n),type,payload});
const event=(n,turn_id,type,more={})=>line(n,'event_msg',{type,turn_id,...more});
const end=(n,t,duration_ms=3000)=>event(n,t,'task_complete',{duration_ms});
const context=(n,turn_id,model='alpha')=>line(n,'turn_context',{turn_id,model,effort:'high',cwd:'PRIVATE'});
const usage=n=>({input_tokens:10,output_tokens:n,total_tokens:10+n});
const response=(n,turn_id,output=300,model='alpha',key='r',sum=output)=>line(n,'token_usage_record',{
  thread_id:id,turn_id,response_id:key,model,usage:usage(output),turn_token_usage:usage(sum),thread_token_usage:usage(sum)
});
function log(...events){
  const l=new Ledger(id,{modelCache:false,localStats:false,speed:true});
  for (const row of [line(0,'session_meta',{id}),...events]) l.ingest(JSON.stringify(row));
  return l;
}
test('P0 speed alone joins late usage by turn, never borrows timing or chosen model',()=>{
  const r=response(3,'one');
  Object.assign(r.payload,{streaming_ms:2000,duration_ms:2200,first_token_at_ms:10});
  const l=log(end(5,'one'),context(1,'one','beta'),r,r);
  const {request:q,history:h}=l.view().insights;
  assert.deepEqual([q.model,q.effort,q.output,q.at,q.rate,q.reason],['alpha',null,300,time(3),null,'缺少同响应计时']);
  assert.deepEqual([h.model,h.basis,h.count,h.rate],['alpha','turn',1,100]);
  assert(!l.view().modelCache);
  assert.strictEqual(l.view().insights,l.view().insights);
});
test('P0 complete session survives 12-turn eviction, mixed turns and missing coverage are gaps',()=>{
  const l=log();
  for(let i=0;i<40;i++){
    const t='t'+i;
    l.apply(response(i*10+1,t)); l.apply(end(i*10+2,t));
  }
  for(const r of [response(410,'mix'),response(411,'mix',30,'beta','q',330),end(412,'mix'),
    response(413,'lost',30,'alpha','s',50),end(414,'lost')])l.apply(r);
  const s=l.view();
  assert.equal(s.speed.samples.length,12);
  assert.equal(s.insights.history.count,40);
  assert.equal(s.insights.unassigned,2);
  l.apply(response(1,'t0',400));
  assert.equal(l.view().insights.history.count,39);
  l.apply(event(322,'t32','turn_aborted'));
  assert.equal(l.view().insights.history.count,38);
});
test('P0 late checkpoint retracts its response, duplicates and external records cannot enter the pool',()=>{
  const ordinary=response(2,'a'),extra=response(3,'b',500,'beta','aux');
  const foreign=response(5,'c');foreign.payload.thread_id='22222222-2222-4222-8222-222222222222';
  const l=log(context(1,'a'),ordinary,end(3,'a'),extra,end(4,'b'),foreign);
  assert.equal(l.view().insights.request.model,'beta');
  l.apply(line(3,'compacted',{compaction_response_id:'aux'}));
  const {request:q,history:h}=l.view().insights;
  assert.deepEqual([q.model,q.effort,q.output,h.rate,h.count],['alpha','high',300,100,1]);
  l.apply(response(2,'a',301));
  assert.equal(l.view().insights.request.rate,null);
  assert.match(l.view().insights.request.reason,/冲突/);
  assert.equal(l.view().insights.history.count,0);
});
test('P0 speed bridge stays independent and projects only public summary fields',async()=>{
  const l=log(context(0,'a'),event(1,'a','turn_started'),response(2,'a'));
  const w=new IsolatedWidget(null);let dto;
  w.evaluate=async expression=>{dto=expression;return true;};
  const s=l.view(); s.insights.request.response_id='PRIVATE';s.insights.history.raw='PRIVATE';
  await w.update(id,s,{...defaults,speedMode:'dynamic',modelCache:false},1);
  assert.match(dto,/"history"/); assert.match(dto,/"current"/);
  assert.doesNotMatch(dto,/PRIVATE|response_id|modelCache|"request"|缺少同响应计时/);
  const {speed}=JSON.parse('['+dto.split('?.update(')[1].slice(0,-1)+']')[1];
  for (const field of ['samples','average','peak']) assert(!Object.hasOwn(speed,field));
  assert.equal(speed.insights.history.model,'alpha');
  assert.equal(speed.insights.history.count,s.insights.history.count);
  assert.equal(speed.insights.history.excluded,s.insights.history.excluded);
  assert.equal(speed.insights.unassigned,s.insights.unassigned);
  await w.update(id,s,{...defaults,speed:false},1);
  assert.doesNotMatch(dto,/缺少同响应计时|insights|speed/);
});


test('P0 conflict with unchanged cumulative retracts live and completed speed',()=>{
  const l=log(event(0,'t','turn_started'),response(1,'t',300));
  assert(l.view().speed.current);
  l.apply(response(2,'t',200,'alpha','r',300));
  assert(!l.view().speed.current);
  l.apply(end(3,'t'));
  assert.equal(l.view().speed.latest,null);assert.equal(l.view().insights.history.count,0);
});
test('P0 inconsistent intermediate snapshots cannot recover by accident at completion',()=>{
  const l=log(response(1,'t',150,'alpha','a',50),response(2,'t',150,'alpha','b',300),end(4,'t'));
  assert.equal(l.view().insights.history.count,0);
  const b=log(response(1,'t',150),response(3,'t',100,'alpha','b',300),end(4,'t'));
  b.apply(response(2,'t',50,'alpha','c',100));
  assert.equal(b.view().speed.latest,null);
  assert.equal(b.view().insights.history.count,0);
});
test('P0 missing turn duration does not claim a request failed',()=>{
  const l=log(response(1,'t'),end(3,'t',null));
  assert.equal(l.view().insights.request.reason,'缺少同响应计时');
  assert.equal(l.view().insights.history.count,0);
});
test('P0 explicit auxiliary labels never enter ordinary response history or a current request',()=>{
  const ordinary=response(1,'a');
  for (const kind of ['compaction','checkpoint','guardian','auxiliary']) {
    for(const field of ['kind','role']){
      const other=response(3,'b',250,'beta');
      other.payload[field]=kind;
      const l=log(ordinary,end(2,'a'),other);
      assert.equal(l.view().insights.request.model,'alpha');
      assert.equal(l.view().insights.history.count,1);
    }
  }
});
test('P0 start and completion fields remain scoped even when the event discriminator follows turn_id',()=>{
  const l=log(line(1,'event_msg',{turn_id:'a',type:'task_started'}),response(2,'a'));
  assert.equal(l.view().speed.current.rate,300);
  l.ingest(JSON.stringify(line(5,'event_msg',{turn_id:'a',type:'task_complete',duration_ms:3000})));
  assert.equal(l.view().speed.latest.rate,100);
});
test('P0 minimal module switches omit disabled speed and history at their source',()=>{
  const l=new Ledger(id,{modelCache:false,speed:false,localStats:true,compaction:false});
  for (const r of [line(0,'session_meta',{id}),response(1,'a'),end(3,'a')]) l.apply(r);
  const d=l.view({});
  assert.equal(d.localStats.total.count,1);assert.equal(d.localStats.total.samples,null);
  assert(!d.speed && !d.modelCache && !d.insights && !l.facts.terminals.size);
});
