import test from 'node:test';
import assert from 'node:assert/strict';
import {Composition,partKeys} from '../src/composition.mjs';
import {Ledger} from '../src/telemetry.mjs';
import {IsolatedWidget} from '../src/bridge.mjs';
import {defaults} from '../src/settings.mjs';

const id='aaaaaaaa-1111-4111-8111-111111111111';
const foreign='bbbbbbbb-1111-4111-8111-111111111111';
const total=p=>Object.values(p).reduce((s,x)=>s+x,0);
const usage=(n,o=15,r=5)=>({input_tokens:n,cached_input_tokens:Math.floor(n/2),
  output_tokens:o,reasoning_output_tokens:r,total_tokens:n+o});
function fixture(options={}) {
  const ledger=new Ledger(id,{details:true,speed:false,localStats:false,modelCache:false,...options});
  let n=0;
  const emit=(type,payload)=>ledger.ingest(JSON.stringify({type,payload,timestamp:new Date(1700000000000+n++).toISOString()}));
  emit('session_meta',{id});
  const rec=(rid,u,t=u)=>emit('token_usage_record',{thread_id:id,turn_id:'turn',response_id:rid,model:'test',
    usage:u,turn_token_usage:t,thread_token_usage:t});
  const report=(u,t=u,capacity=1000)=>emit('event_msg',{type:'token_count',info:{last_token_usage:u,total_token_usage:t,
    model_context_window:capacity,last_usage_includes_reasoning:true}});
  return {ledger,emit,rec,report,view:()=>ledger.view()};
}
test('largest remainders preserve totals for tiny segments, shrinking inputs and omitted records',()=>{
  const a=new Composition();
  a.observe({user:3,tools:1,plugins:2,rules:1,invalid:5,agents:-12});
  a.commit({input:4,output:2,reasoning:1,total:6});
  assert.equal(total(a.view(6)),6);
  assert.equal(a.view(6).invalid,undefined);
  assert.equal(a.view(6).user,2);
  assert.equal(a.view(6).assistant,1);
  assert.equal(a.view(4),null);
  for (let i=1;i<=120;i++) {
    const input=i*23%139;
    a.observe({results:i,environment:17,skills:6,mcp:8});
    a.commit({input,output:11,reasoning:4,total:input+11});
    const parts=a.view(input+11);
    assert.equal(total(parts),input+11);
    assert(Object.values(parts).every(n=>Number.isSafeInteger(n) && n>0));
  }
  a.reset();
  a.commit({input:50,output:0,total:50});
  assert.deepEqual(a.view(50),{other:50});
});

test('previous compositions belong to consecutive verified samples and repeated receipts keep the original baseline',()=>{
  const {emit,rec,report,view}=fixture({contextHistory:true});
  const a=usage(100),b=usage(150),ab=usage(250,30,10),c=usage(180),abc=usage(430,45,15);
  emit('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'PRIVATE'}]});
  rec('a',a);report(a);
  const first=view().composition;
  assert.equal(view().previousComposition,undefined);
  emit('response_item',{type:'function_call_output',output:'x'.repeat(140)});
  rec('b',b,ab);
  assert.equal(view().previousComposition,undefined);
  report(b,ab);report(b,ab);
  const v=view();
  assert.deepEqual(v.previousComposition,first);
  assert.equal(total(v.previousComposition),v.context.tokens-v.context.delta);
  assert.equal(v.composition.results,35);
  assert.doesNotMatch(JSON.stringify(v.previousComposition),/PRIVATE|thread|response/);
  emit('session_meta',{id});
  report(b,ab);
  rec('c',c,abc);report(c,abc);
  assert.equal(view().previousComposition,undefined);
  assert.equal(view().contextHistory.at(-1).break,'gap');
});

test('context attribution is disabled for unsafe changes, cleanly resumes, and is opt-in',()=>{
  for (const opts of [{contextHistory:true},{contextHistory:true,details:false},{}]) {
    const {emit,rec,report,view}=fixture(opts);
    const commit=(key,u,t,cap=1000)=>{rec(key,u,t);report(u,t,cap);return view();};
    commit('a',usage(100,40,10),usage(100,40,10));
    emit('response_item',{type:'function_call_output',output:'x'.repeat(400)});
    const b=commit('b',usage(133),usage(233,55,15));
    assert(!b.previousComposition);
    const c=commit('c',usage(170),usage(403,70,20));
    assert(!c.previousComposition);
    const d=commit('d',usage(210),usage(613,85,25));
    if (opts.contextHistory && opts.details!==false) assert.deepEqual(d.previousComposition,c.composition);
    else assert(!d.previousComposition);
    assert(!commit('e',usage(250),usage(863,100,30),2000).previousComposition);
    emit('compacted',{compaction_response_id:'clear'});
    assert(!commit('f',usage(100),usage(963,115,35),2000).previousComposition);
  }
});

test('commits are aligned with paired windows, not cumulative usage, response arrivals or duplicate reports',()=>{
  const {emit,rec,report,view}=fixture();
  const msg=(role,text)=>emit('response_item',{type:'message',role,content:[{type:'input_text',text}]});
  const a=usage(100), b=usage(150);
  msg('developer','1234');msg('user','问题');
  emit('response_item',{type:'function_call_output',output:'x'.repeat(80),thread_id:foreign});
  emit('response_item',{type:'agent_message',content:[{type:'input_text',text:'abcd'}]});
  rec('a',a);report(a);
  const first={developer:1,user:2,agents:1,other:96,assistant:10,reasoning:5};
  assert.deepEqual(view().composition,first);
  emit('response_item',{type:'custom_tool_call_output',output:'x'.repeat(160)});
  rec('a',a);report(a);rec('b',b);
  assert.equal(view().paired,false);
  assert.deepEqual(view().composition,first);
  report(b);
  assert.equal(view().paired,true);
  assert.deepEqual(view().composition,{...first,results:35,assistant:20,reasoning:10});
  assert.equal(total(view().composition),view().context.tokens);
  report(usage(151));
  assert.equal(view().composition,undefined);
});

test('a smaller input can omit recent reasoning without losing classified history',()=>{
  const {emit,rec,report,view}=fixture();
  const commit=(rid,u)=>{
    rec(rid,u);report(u);
    const {composition,context}=view();
    assert.equal(total(composition),context.tokens);
    return composition;
  };
  const result=n=>emit('response_item',{type:'function_call_output',output:'x'.repeat(n*4)});
  result(100);
  assert.deepEqual(commit('a',usage(100,260,240)),{results:100,assistant:20,reasoning:240});
  // 225 of the previous 240 reasoning tokens no longer fit.
  assert.deepEqual(commit('b',usage(135,10,3)),{results:100,assistant:27,reasoning:18});
  // A drop exceeding the latest response's 3 cannot borrow from older reasoning.
  result(10);
  assert.deepEqual(commit('c',usage(141,10,0)),{results:10,other:131,assistant:10});
  assert.equal(view().compositionUncertain,true,'a lost baseline invalidates the change, not the new counts');
});

test('new tool content in a shrinking window does not masquerade as retained reasoning',()=>{
  const {emit,rec,report,view}=fixture();
  const a=usage(10000,5100,5000),b=usage(14100,50,0),c=usage(14250,50,0);
  const ab=usage(24100,5150,5000),abc=usage(38350,5200,5000);
  rec('a',a);report(a,a,100000);
  emit('response_item',{type:'function_call_output',output:'x'.repeat(16000)});
  rec('b',b,ab);
  assert.equal(view().compositionUncertain,undefined,'the preceding snapshot has not changed');
  report(b,ab,100000);
  const snapshot=view();
  assert.equal(snapshot.compositionUncertain,true);
  assert.deepEqual(snapshot.composition,{other:14000,assistant:150});
  assert.equal(total(snapshot.composition),snapshot.context.tokens);
  report(b,ab,100000);
  assert.deepEqual(view().composition,snapshot.composition);
  assert.equal(view().compositionUncertain,true);
  emit('response_item',{type:'function_call_output',output:'x'.repeat(400)});
  rec('c',c,abc);
  assert.equal(view().compositionUncertain,true,'quality travels with the displayed snapshot');
  report(c,abc,100000);
  assert.equal(view().compositionUncertain,undefined);
  assert.deepEqual(view().composition,{other:14000,assistant:200,results:100});
});

test('a flat input with observed additions retires only the latest ambiguous reasoning',()=>{
  const {emit,rec,report,view}=fixture();
  const a=usage(100,40,10),b=usage(160,20,15),c=usage(180,20,5);
  const ab=usage(260,60,25),abc=usage(440,80,30),abca=usage(540,120,40);
  rec('a',a);report(a);
  emit('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'a'.repeat(80)}]});
  rec('b',b,ab);report(b,ab);
  assert.equal(view().compositionUncertain,undefined);
  emit('response_item',{type:'custom_tool_call_output',output:'x'.repeat(60)});
  rec('c',c,abc);report(c,abc);
  assert.equal(view().compositionUncertain,true);
  assert.deepEqual(view().composition,{other:115,user:20,reasoning:15,assistant:50});
  emit('compacted',{compaction_response_id:'clear'});
  assert.equal(view().compositionUncertain,undefined);
  rec('d',a,abca);report(a,abca);
  assert.equal(view().compositionUncertain,undefined);
  assert.deepEqual(view().composition,{other:100,assistant:30,reasoning:10});
});

test('omitting exactly the last reasoning count leaves no zero category or stale allowance',()=>{
  const a=new Composition();
  a.observe({system:40,user:10});
  a.commit({input:50,output:105,reasoning:100,total:155});
  a.commit({input:55,output:5,reasoning:null,total:60});
  assert.deepEqual(a.view(60),{system:40,user:10,assistant:10});
  a.commit({input:59,output:1,reasoning:1,total:60});
  assert.deepEqual(a.view(60),{other:59,reasoning:1});
});

test('a confirmed checkpoint retires every old category, including pending items, and cannot replay',()=>{
  const {emit,rec,report,view}=fixture();
  const u=usage(500),v=usage(200);
  emit('response_item',{type:'function_call_output',output:'classify'.repeat(100)});
  rec('first',u);report(u);
  emit('response_item',{type:'function_call_output',output:'old'});
  emit('compacted',{compaction_response_id:'c',message:'secret'});
  assert(!view().composition && !view().context);
  report(u);assert(!view().context);
  rec('fresh',v);report(v);
  assert.deepEqual(view().composition,{other:200,assistant:10,reasoning:5});
  emit('compacted',{compaction_response_id:'c'});
  assert.equal(view().compaction.count,1);
  assert.equal(total(view().composition),215);
});
test('child activity and content histograms stay out of secondary and disabled ledgers',()=>{
  for (const options of [{details:false},{metadataOnly:true}]) {
    const {ledger,emit}=fixture(options);
    emit('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'secret'}]});
    emit('event_msg',{type:'item_completed',thread_id:id,turn_id:'t',item:{type:'SubAgentActivity',agent_thread_id:foreign}});
    assert(!ledger.childRefs && !ledger.composition);
    assert.doesNotMatch(JSON.stringify(ledger.view()),/secret|childRefs|composition/);
  }
});

test('trend and attribution project only comparable, enabled, bounded anonymous observations',async()=>{
  const w=new IsolatedWidget(null,{privacy:{reviewed:true,content:true,history:false}});
  let data;
  w.evaluate=async expr=>{data=JSON.parse('['+expr.match(/update\((.*)\)$/s)[1]+']')[1];return true;};
  const sample={context:{tokens:17,capacity:100,quality:'paired',delta:2},paired:true,contextRunning:true,contextModel:'alpha',
    composition:{user:17},previousComposition:{user:10,results:5,text:'PRIVATE'},contextHistory:Array.from({length:14},(_,i)=>({
      at:new Date(1700000000000+i).toISOString(),tokens:4+i,capacity:100,break:i===8?'compact':i===9?'PRIVATE':null,id:foreign})),
    compaction:{manual:1,auto:2,unknown:1,events:[{warn50:2,warn60:7,warn70:'PRIVATE',warn80:-1}]}};
  await w.update(id,sample);
  assert(data.contextRunning && data.contextModel==='alpha' && data.previousComposition.user===10);
  assert.equal(data.contextHistory.length,12);
  assert.equal(data.contextHistory[6].break,'compact');
  assert.equal(data.contextHistory[7].break,'gap');
  assert.equal(data.compaction.auto,2);
  assert.equal(data.compaction.events[0].warn60,7);
  assert(!data.compaction.events[0].warn80);
  assert.doesNotMatch(JSON.stringify(data),/PRIVATE|bbbbbbbb/);
  for (const patch of [{paired:false},{contextConflict:true},{historyPartial:true},{compositionUncertain:true},
    {invalidThread:true},{previousComposition:{user:10}},{context:{...sample.context,quality:'last-only'}}]){
    await w.update(id,{...sample,...patch});
    assert(!data.previousComposition);
  }
  await w.update(id,sample,{...defaults,compaction:false,usage:false});
  assert(!data.previousComposition && !data.compaction && data.contextHistory[6].break==='gap');
  await w.update(id,sample,{...defaults,context:false});
  assert(!data.contextHistory && !data.contextRunning && !data.contextModel && !data.previousComposition);
  w.mountedPrivacy={reviewed:true,content:false};
  await w.update(id,sample);
  assert(!data.composition && !data.previousComposition);
  await w.update(id,{...sample,contextHistory:[sample.contextHistory[1],{at:'PRIVATE',tokens:7,capacity:0}]});
  assert(!data.contextHistory);
});

test('context diagnostics are boolean, conditional and never cross a disabled module',async()=>{
  const w=new IsolatedWidget(null,{privacy:{reviewed:true,history:true,content:true}});
  let row;
  w.evaluate=async expr=>{row=JSON.parse('['+expr.match(/update\((.*)\)$/s)[1]+']')[1];return true;};
  const sample={context:{tokens:17,basisChanged:true},composition:{user:17},compositionUncertain:true,
    children:{rows:[{partial:true,total:20}]},contextConflict:true,invalidTurn:true,invalidThread:true,historyPartial:true};
  await w.update(id,sample);
  assert(row.contextConflict && row.context.basisChanged && row.compositionUncertain && row.historyPartial);
  assert(row.invalidTurn && row.invalidThread && row.children.rows[0].partial);
  await w.update(id,{...sample,composition:{user:18},invalidThread:'PRIVATE',contextConflict:1});
  assert(!row.compositionUncertain && !row.invalidThread && !row.contextConflict);
  await w.update(id,sample,{...defaults,context:false,usage:false,compaction:false});
  assert(!row.context && !row.contextConflict && !row.compositionUncertain && !row.historyPartial);
  assert(!row.invalidThread && !row.invalidTurn && !row.children);
});

test('bridge caps child rows, checks totals, strips non-display fields and gates child pricing and speed',async()=>{
  const w=new IsolatedWidget(null,{privacy:{reviewed:true,history:true,content:true}});
  let projected;
  w.evaluate=async expression=>{
    const args=expression.match(/update\((.*)\)$/s)[1];
    projected=JSON.parse('['+args+']')[1];
    return true;
  };
  const data={context:{tokens:17},paired:true,composition:{user:10,assistant:7,body:'PRIVATE'},
    children:{rows:Array.from({length:14},()=>({id:foreign,name:'worker',model:'m',rate:12,total:4,
      input:3,cached:2,secret:'PRIVATE',usd:1.2,path:'PRIVATE',state:'started'})),omitted:1}};
  await w.update(id,data);
  assert.equal(projected.children.rows.length,12);
  assert.equal(projected.children.omitted,3);
  assert.equal(projected.children.rows[0].usd,1.2);
  assert.deepEqual(Object.keys(projected.composition),partKeys);
  assert.doesNotMatch(JSON.stringify(projected),/bbbbbbbb|PRIVATE/);
  data.composition.user=12;
  await w.update(id,data,{...defaults,speed:false,localStats:false});
  assert(!projected.composition);
  assert.equal(projected.children.rows[0].usd,null);
  assert.equal(projected.children.rows[0].rate,null);
  for (const key of ['context','usage']) {
    await w.update(id,data,{...defaults,[key]:false});
    assert(!projected.children && !projected.composition);
  }
});
