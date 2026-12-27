import test from 'node:test';
import assert from 'node:assert/strict';
import {appendFile,mkdir,mkdtemp,rmdir,unlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ChildReader,liveIdleMs} from '../src/children.mjs';
import {Ledger,Tail} from '../src/telemetry.mjs';
import {IsolatedWidget} from '../src/bridge.mjs';
import {defaults} from '../src/settings.mjs';

const id=n=>'abababab-1234-4123-8899-'+String(n).padStart(12,'0');
const ref=n=>({id:id(n),name:'worker_'+n,model:'assigned',effort:'xhigh',state:'started'});
const line=(type,payload,ms=0)=>JSON.stringify({timestamp:new Date(1797000000000+ms).toISOString(),type,payload})+'\n';
const event=(type,data,ms)=>line('event_msg',{type,turn_id:'active',...data},ms);
const header=(n,extra={})=>line('session_meta',{id:id(n),source:{subagent:{thread_spawn:{parent_thread_id:id(1)}}},
  forked_from_id:id(1),parent_thread_id:id(1),cwd:'PRIVATE',base_instructions:'PRIVATE',...extra});
const usage=n=>({input_tokens:n*8,cached_input_tokens:n*3,output_tokens:n*2,total_tokens:n*10});
const rec=(n,k=1,extra={})=>line('token_usage_record',{thread_id:id(n),turn_id:'active',response_id:'secret-'+k,
  model:'actual',usage:usage(k),turn_token_usage:usage(k),thread_token_usage:usage(k+100),...extra},k);
const count=k=>event('token_count',{info:{last_token_usage:usage(k),total_token_usage:usage(100+k),
  last_usage_includes_reasoning:true,model_context_window:100}},k);

async function setup(t,options={}) {
  const directory=await mkdtemp(join(tmpdir(),'pt-children-'));
  const folder=join(directory,'2026','12','12');
  await mkdir(folder,{recursive:true});
  const files=new Set();
  const path=n=>join(folder,'rollout-sample-'+id(n)+'.jsonl');
  const write=async (n,text)=>{
    await writeFile(path(n),text);
    files.add(path(n));
  };
  const reader=new ChildReader({parentId:id(1),directory,...options});
  t.after(async()=>{
    for (const file of files) await unlink(file);
    for (const sub of [folder,join(directory,'2026','12'),join(directory,'2026'),directory]) await rmdir(sub);
  });
  return {write,path,reader};
}

test('child window and own totals span rotations while broken history is explicitly partial',async t=>{
  const {reader,write,path}=await setup(t);
  const part=path(2).replace('rollout-sample-'+id(2),'rollout-2026-12-12T00-00-02-'+id(2)+'_'+id(5));
  await write(2,header(2)+rec(2)+count(1));
  try {
    const next=rec(2,2,{turn_token_usage:usage(3),thread_token_usage:usage(103)});
    await writeFile(part,header(2)+next+event('token_count',{info:{last_token_usage:usage(2),total_token_usage:usage(103),
      last_usage_includes_reasoning:true,model_context_window:100}},3));
    const row=(await reader.refresh([ref(2)])).rows[0];
    assert.deepEqual([row.total,row.tokens,row.responses,row.partial],[30,20,2,false]);
    await reader.refresh([]);
    await appendFile(path(2),'{');
    const gap=(await reader.refresh([ref(2)])).rows[0];
    assert.deepEqual([gap.total,gap.tokens,gap.responses,gap.partial],[20,20,undefined,true]);
  } finally {await unlink(part);}
});

test('a rotated fork replay with its declared parent restarts at the verified child without inheriting spend',async t=>{
  const {reader,write,path}=await setup(t);
  const part=path(2).replace('rollout-sample-'+id(2),'rollout-2026-12-12T00-00-02-'+id(2)+'_'+id(5));
  const parent=line('session_meta',{id:id(1)})+rec(1,8)+count(8);
  const old=header(2)+parent+rec(2)+count(1);
  await write(2,old);
  try {
    const next=rec(2,2,{turn_token_usage:usage(3),thread_token_usage:usage(103)})+event('token_count',{info:{
      last_token_usage:usage(2),total_token_usage:usage(103),last_usage_includes_reasoning:true,model_context_window:100}},3);
    await writeFile(part,old+next);
    const {rows,omitted}=await reader.refresh([ref(2)]);
    assert.equal(omitted,0);
    assert.deepEqual([rows[0].total,rows[0].tokens,rows[0].partial],[30,20,true]);
    const tail=await Tail.open(id(2),{},reader.directory);
    let permits=0;
    await assert.rejects(tail.refresh(65536,null,null,async()=>++permits<3),/PRIVACY_REQUIRED/);
    assert.deepEqual([permits,tail.offset,!!tail.ledger.bound],[3,0,false],'re-open only after rechecking permission');
    for (const invalid of [header(2)+line('session_meta',{id:id(3)}),header(2)+rec(2)+parent]) {
      await reader.refresh([]);
      await writeFile(part,invalid+next);
      assert.deepEqual(await reader.refresh([ref(2)]),{rows:[],omitted:1});
    }
  } finally {await unlink(part);}
});

test('child usage keeps its own verified window and deduplicated response sum, with no inherited spend or IDs',async t=>{
  const {reader,write,path}=await setup(t);
  const parent=line('session_meta',{id:id(1)})+rec(1,8)+count(8)+event('task_complete',{duration_ms:200},9);
  await write(2,header(2)+parent+rec(2)+count(1)+rec(2)+rec(3,3)+rec(2,2,{turn_token_usage:usage(3)})+
    count(2)+event('task_complete',{duration_ms:500},7));
  const refs=[ref(2),{id:id(2).toUpperCase(),state:'completed'}];
  const result=await reader.refresh(refs);
  assert(Number.isSafeInteger(result.rows[0].slot) && result.rows[0].slot>0);
  assert.deepEqual(result,{rows:[{name:'worker_2',model:'actual',effort:null,state:'completed',tokens:20,capacity:100,
    total:30,cached:9,input:24,rate:12,slot:result.rows[0].slot,partial:false,responses:2,toolCalls:null}],omitted:0});
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|abababab|secret|active|assigned/);
  await appendFile(path(2),line('compacted',{compaction_response_id:'secret-2'},9));
  const after=(await reader.refresh(refs)).rows[0];
  assert.deepEqual([after.tokens,after.capacity,after.total],[null,null,10]);
  await appendFile(path(2),rec(2,1,{model:'conflicting'}));
  assert.equal((await reader.refresh(refs)).rows[0].total,null);
});

test('rejects unrelated, mismatched, missing, self and conflicting child references, also on file replacement',async t=>{
  const {reader,write}=await setup(t);
  await write(2,header(2,{source:'vscode'})+rec(2));
  await write(3,header(3,{parent_thread_id:id(4)})+rec(3));
  await write(4,header(4,{source:{subagent:{thread_spawn:{parent_thread_id:id(2)}}}})+rec(4));
  await write(5,header(5,{forked_from_id:id(3)})+rec(5));
  await write(6,header(2)+rec(6));
  await write(7,header(7)+rec(7));
  const result=await reader.refresh([ref(1),null,{id:'../private'},...[2,3,4,5,6,7,8].map(ref)]);
  assert.deepEqual([result.rows.length,result.rows[0]?.name,result.omitted],[1,'worker_7',6]);
  await write(7,header(7,{source:'vscode'}));
  assert.deepEqual(await reader.refresh([ref(7)]),{rows:[],omitted:1});
});

test('child without a report never borrows parent context or parent effort on model switch, speed can be disabled',async t=>{
  const {reader,write,path}=await setup(t,{speed:false,now:()=>epoch+100});
  await write(2,header(2)+count(7));
  const run=async()=>(await reader.refresh([{...ref(2),stateAt:epoch}])).rows[0];
  assert.equal((await reader.refresh([ref(2)])).rows[0].state,null,'no reliable clock for a bare start');
  assert.deepEqual(await run(),{name:'worker_2',model:'assigned',assigned:true,effort:'xhigh',state:'started',tokens:null,
    capacity:null,total:null,cached:null,input:null,rate:null});
  await appendFile(path(2),rec(2,1,{usage:{...usage(1),cached_input_tokens:undefined}})+
    event('task_complete',{duration_ms:500},2));
  const data=await run();
  assert.deepEqual(data,{name:'worker_2',model:'actual',effort:null,state:'completed',tokens:null,
    capacity:null,total:10,cached:null,input:8,rate:null,slot:data.slot,partial:false,responses:1,toolCalls:null});
  assert.deepEqual(await reader.refresh([{...ref(2),name:'../PRIVATE'}]).then(r=>r.rows[0].name),null);
});

test('only the last twelve unique children are read with a shared byte cap, and large logs catch up incrementally',async t=>{
  const {reader,write}=await setup(t);
  const refs=Array.from({length:14},(_,i)=>ref(i+2));
  for (const [index,r] of refs.entries()) {
    const n=index+2, padding=r===refs.at(-1)?line('response_item',{type:'message',text:'x'.repeat(420000)}):'';
    await write(n,header(n)+rec(n,1)+padding+rec(n,2)+count(2));
  }
  const refresh=Tail.prototype.refresh, calls=[];
  t.mock.method(Tail.prototype,'refresh',async function(budget,...args) {
    calls.push({offset:this.offset,budget});
    return refresh.call(this,budget,...args);
  });
  const first=await reader.refresh(refs);
  assert.deepEqual([first.rows.length,first.omitted,first.rows[0].name,first.rows.at(-1).total],[12,2,'worker_4',null]);
  assert.equal(calls.length,12);
  assert(calls.reduce((sum,r)=>sum+r.budget,0)<=4*1024*1024);
  const next=await reader.refresh(refs);
  assert.equal(next.rows.at(-1).total,30);
  assert.equal(calls.at(-1).offset,calls[11].budget);
  assert.deepEqual(await reader.refresh([]),{rows:[],omitted:0});
  await reader.refresh(refs);
  assert.equal(calls.at(-1).offset,0);
});

test('aborting an open child reader cancels the entire response and future reads',async t=>{
  const stop=new AbortController();
  const {reader,write}=await setup(t,{signal:stop.signal});
  await write(2,header(2)+rec(2));
  const refresh=Tail.prototype.refresh;
  t.mock.method(Tail.prototype,'refresh',async function(...args) {
    const result=await refresh.apply(this,args);
    stop.abort();
    return result;
  });
  await assert.rejects(reader.refresh([ref(2)]),{name:'AbortError'});
  await assert.rejects(reader.refresh([]),{name:'AbortError'});
  assert.throws(()=>new ChildReader({parentId:'bad'}),/INVALID_THREAD/);
});

test('only parent-owned activity reaches a direct child, even when a grandchild reference appears in both logs',async t=>{
  const {reader,write}=await setup(t,{speed:false});
  const activity=(owner,child,kind)=>event('item_completed',{thread_id:id(owner),item:{
    type:'SubAgentActivity',kind,agent_thread_id:id(child),agent_path:'/root/worker_'+child,
    ...(kind==='started'?{model:'actual',reasoning_effort:'xhigh'}:{})}});
  const parent=new Ledger(id(1),{speed:false,modelCache:false,details:true});
  const log=line('session_meta',{id:id(1)})+activity(1,2,'started')+activity(3,4,'started')+
    activity(1,3,'started')+activity(1,2,'completed');
  for (const row of log.trim().split('\n')) parent.ingest(row);
  assert.equal(parent.childRefs.size,2);
  await write(2,header(2)+rec(2)+count(1)+activity(2,3,'started'));
  await write(3,header(3,{parent_thread_id:id(2),forked_from_id:id(2),
    source:{subagent:{thread_spawn:{parent_thread_id:id(2)}}}})+rec(3));
  const result=await reader.refresh([...parent.childRefs.values()]);
  assert.deepEqual(result,{rows:[{name:'worker_2',model:'actual',effort:'xhigh',state:'completed',
    tokens:10,capacity:100,total:10,input:8,cached:3,rate:null,partial:false,responses:1,toolCalls:null,
    slot:result.rows[0].slot}],omitted:0});
  assert.deepEqual(reader.directRefs([...parent.childRefs.values()]).map(r=>r.id),[id(2)]);
});

test('an indirect spawn leaves the direct slot free, with no backoff reads until resubscription',async t=>{
  const {reader,write}=await setup(t,{liveOnly:true});
  const refs=Array.from({length:13},(_,i)=>ref(i+2));
  for (let n=2;n<=13;n++) await write(n,header(n));
  await write(14,header(14,{parent_thread_id:id(13),forked_from_id:id(13),
    source:{subagent:{thread_spawn:{parent_thread_id:id(13)}}}}));
  const read=Tail.prototype.refresh;
  let attempts=0;
  t.mock.method(Tail.prototype,'refresh',function(...args){
    if (this.id===id(14)) attempts++;
    return read.apply(this,args);
  });
  const first=await reader.refresh(refs);
  assert.deepEqual([first.liveRows.length,first.omitted,first.capped],[11,1,1]);
  const complete=await reader.refresh(refs);
  assert.deepEqual([complete.liveRows.length,complete.omitted,complete.capped,attempts],[12,0,undefined,1]);
  // A fresh subscription must independently reverify the header.
  await reader.refresh([]);
  await write(14,header(14));
  assert.equal((await reader.refresh([ref(14)])).liveRows.length,1);
  assert.equal(attempts,2);
});

test('verified child counters follow each row, never inherit a sibling or promote an incomplete count',async t=>{
  const {reader,write,path}=await setup(t);
  const fresh=n=>header(n,{forked_from_id:undefined});
  const start=event('task_started',{},0);
  const call=(k,ms=2)=>line('response_item',{turn_id:'active',type:'function_call',call_id:'private-call-'+k,
    name:'PRIVATE',arguments:'PRIVATE'},ms);
  const complete=event('task_complete',{duration_ms:8},8);
  await write(2,fresh(2)+start+rec(2)+rec(2)+call(1)+call(1)+call(2,3)+complete);
  await write(3,fresh(3)+start+rec(3)+complete);
  await write(4,header(4)+rec(1)+call(1)+rec(4)+call(2)+call(2)+complete);
  await write(5,fresh(5)+line('turn_context',{turn_id:'active'},0)+call(4,0)+rec(5)+call(5)+complete);
  await write(6,header(6)+rec(6)+rec(6,2)); // inconsistent cumulative total
  const refs=[2,3,4,5,6].map(n=>({...ref(n),name:'same'}));
  const {rows}=await reader.refresh(refs);
  const tally=r=>[r.responses,r.toolCalls,r.observedToolCalls];
  assert.deepEqual(rows.map(tally),[[1,2,undefined],[1,0,undefined],[1,null,1],[1,null,1],
    [undefined,undefined,undefined]]);
  assert.doesNotMatch(JSON.stringify(rows),/PRIVATE|private-call|abababab|secret/);
  assert.equal(new Set(rows.slice(0,4).map(x=>x.slot)).size,4);
  const reversed=(await reader.refresh(refs.toReversed())).rows;
  assert.deepEqual(reversed,rows.toReversed());
  await appendFile(path(2),'{"type":');
  assert.equal((await reader.refresh(refs)).rows[0].responses,undefined);
});

test('context counters and cache comparisons are projected without IDs, invalid counts or disabled data',async()=>{
  const widget=new IsolatedWidget(null,{privacy:{reviewed:true,history:true}});
  let projected;
  widget.evaluate=s=>{projected=JSON.parse('['+s.match(/\?\.update\((.*)\)$/s)[1]+']')[1];return true;};
  const known={partial:false,responses:3,total:100,toolCalls:null,observedToolCalls:2,slot:7,id:id(3),secret:'PRIVATE'};
  const cacheGrowth={at:'2026-12-12T12:34:56Z',intervalMs:30000,prevHitPct:90,hitPct:36,
    prevCached:9000,cached:9000,nonCached:16000,secret:'PRIVATE'};
  const snapshot={cacheDrop:null,cacheGrowth,children:{rows:[known,{...known,partial:true},
    {...known,toolCalls:0},{...known,toolCalls:-1,slot:id(7)},{...known,responses:1.2}]}};
  await widget.update(id(1),snapshot);
  const [row,partial,zero,bad,broken]=projected.children.rows;
  assert.deepEqual([row.slot,row.responses,row.observedToolCalls,row.toolCalls],[7,3,2,null]);
  assert(!('responses' in partial) && !('responses' in broken));
  assert.equal(zero.toolCalls,0);
  assert(!('observedToolCalls' in zero));
  assert.equal(bad.slot,null);
  assert.equal(bad.toolCalls,null);
  assert.equal(projected.cacheDrop,null);
  assert.equal(projected.cacheGrowth.prevCached,9000);
  assert.doesNotMatch(JSON.stringify(projected),/PRIVATE|abababab/);
  await widget.update(id(1),{...snapshot,cacheDrop:{...cacheGrowth,cached:0}}, {...defaults,speed:false});
  assert.equal(projected.cacheDrop.cached,0);
  assert.equal(projected.children.rows[0].responses,3);
  assert.doesNotMatch(JSON.stringify(projected),/toolCalls|observedToolCalls/);
  await widget.update(id(1),snapshot,{...defaults,usage:false});
  assert(!projected.children && !projected.cacheDrop && !projected.cacheGrowth);
});

test('old running activities survive the cap, three workers preserve order and reuse every idle tail',async t=>{
  const {reader,write,path}=await setup(t);
  const refs=Array.from({length:16},(_,i)=>({...ref(i+2),state:i<2?'started':'completed'}));
  for (let n=2;n<18;n++) await write(n,header(n)+rec(n));
  const refresh=Tail.prototype.refresh,opened=[];
  let inFlight=0,max=0;
  t.mock.method(Tail.prototype,'refresh',async function(...args) {
    opened.push(this.id);
    max=Math.max(max,++inFlight);
    try {
      await new Promise(resolve=>setTimeout(resolve,10));
      return await refresh.apply(this,args);
    } finally { inFlight--; }
  });
  const {rows,omitted}=await reader.refresh(refs);
  assert.equal(omitted,4);
  assert.equal(max,3);
  assert.deepEqual(rows.map(r=>r.name),[2,3,8,9,10,11,12,13,14,15,16,17].map(n=>ref(n).name));
  assert.equal(opened.length,12);
  refs.at(-1).state='failed';
  const next=await reader.refresh(refs);
  assert.equal(next.rows.at(-1).state,'failed');
  assert.equal(opened.length,12);
  for(let i=0;i<11;i++) assert.equal(next.rows[i],rows[i]);
  await appendFile(path(2),rec(2,2));
  const last=await reader.refresh(refs);
  assert.equal(last.rows[0].total,30);
  assert.deepEqual(opened.slice(12),[id(2)]);
  await reader.refresh(refs,{threshold:10000,rates:{}});
  assert.equal(opened.length,13);
});

test('activity paths share a strict display whitelist, and a missing grant fails closed at the bridge',async t=>{
  const {reader,write}=await setup(t);
  const parent=new Ledger(id(1),{childRefs:true,details:false});
  parent.ingest(line('session_meta',{id:id(1)}));
  const names=['code-reviewer','qa-1.2','7-qa.test','../secret','./name','sk-abc','user.1','org-a',
    'acct-3','12345678','00000000abcdef12',id(2)];
  for(const [i,name] of names.entries()) {
    parent.ingest(event('item_completed',{thread_id:id(1),item:{type:'SubAgentActivity',kind:'started',
      agent_thread_id:id(i+2),agent_path:'/root/'+name}}));
    await write(i+2,header(i+2)+rec(i+2));
  }
  const refs=[...parent.childRefs.values()], expected=names.map((n,i)=>i<3?n:null);
  assert.deepEqual(refs.map(r=>r.name),expected);
  const children=await reader.refresh(refs);
  assert.deepEqual(children.rows.map(r=>r.name),expected);
  for (const privacy of [undefined,{reviewed:false,history:true},{reviewed:true,history:false},{reviewed:true,history:true}]) {
    const w=new IsolatedWidget(null,{privacy});
    let data;
    w.evaluate=s=>{data=JSON.parse('['+s.match(/\?\.update\((.*)\)$/s)[1]+']')[1];return true;};
    const snapshot={childTicket:1,childCount:names.length,children:{rows:names.map(name=>({name}))}};
    await w.update(id(1),snapshot);
    if (privacy?.reviewed && privacy.history) assert.deepEqual(data.children.rows.map(r=>r.name),expected);
    else assert(!data.children && !data.childCount);
    await w.update(id(1),snapshot,{...defaults,includeAgents:false});
    assert(!data.children && !data.childCount);
  }
});

test('while a request is pending only a verified same-turn snapshot survives, and repricing never adds inherited tokens',async t=>{
  const {reader,write,path}=await setup(t);
  const book={threshold:10000,rates:{actual:{short:{input:2,cached:1,output:4}}}};
  const read=async()=>(await reader.refresh([ref(2)],book)).rows[0];
  await write(2,header(2)+rec(2)+count(1)+rec(2,2));
  const r=await read();
  assert.deepEqual([r.tokens,r.prior,r.total],[10,true,30]);
  assert(Math.abs(r.usd-63/1e6)<1e-10);
  assert.equal((await reader.refresh([ref(2)],{rates:{},threshold:10000})).rows[0].usd,undefined);
  await appendFile(path(2),count(2));
  const updated=await read();
  assert.equal(updated.tokens,20);
  assert(!updated.prior);
  await appendFile(path(2),event('task_started',{turn_id:'next'},3));
  assert.equal((await read()).tokens,null);
});

const epoch=1797000000000;
function notices() {
  const parent=new Ledger(id(1),{childRefs:true,details:false,speed:false});
  parent.ingest(line('session_meta',{id:id(1)}));
  return (kind,ms,n=2)=>{
    if (kind) parent.ingest(event('item_completed',{thread_id:id(1),item:{
      type:'SubAgentActivity',kind,agent_thread_id:id(n),agent_path:'/root/same',message:'PRIVATE'}},ms));
    return [...parent.childRefs.values()];
  };
}

test('live groups distinguish capped tasks from unverified children and only idle exact completed groups',async t=>{
  const {reader,write}=await setup(t,{liveOnly:true,now:()=>epoch+400});
  const refs=Array.from({length:14},(_,i)=>({...ref(i+2),stateAt:epoch+100,startedAt:epoch+100}));
  for(let n=2;n<=15;n++){
    const own={thread_id:id(n)};
    await write(n,header(n)+event('task_started',own,100)+event('task_complete',own,200));
  }
  const active=await reader.refresh(refs);
  assert.deepEqual([active.liveRows.length,active.capped,active.omitted],[12,2,2]);
  assert.equal(liveIdleMs(refs,active),0,'parent notifications are still active');
  const finished=refs.map(r=>({...r,state:'completed',stateAt:epoch+250}));
  const done=await reader.refresh(finished);
  assert.equal(liveIdleMs(finished,done),15000);
  assert.equal(liveIdleMs(finished.slice(-12),await reader.refresh(finished.slice(-12))),Infinity);
  const followup={...refs[0],stateAt:epoch+300,startedAt:epoch+300};
  const restarted=[followup,...finished.slice(1)];
  const next=await reader.refresh(restarted);
  assert.equal(next.liveRows[0].state,'started');
  assert.equal(liveIdleMs(restarted,next),0);
  const incomplete=[...finished,{...ref(16),state:'completed',stateAt:epoch+200}];
  const gap=await reader.refresh(incomplete);
  assert.deepEqual([gap.liveRows.length,gap.capped,gap.omitted],[11,3,4]);
  assert.equal(liveIdleMs(incomplete,gap),0);
});

test('the shared twelve slots favor active work, then known failures and interruptions, then recent history',async t=>{
  const {reader,write}=await setup(t,{live:true,now:()=>epoch+400});
  const refs=Array.from({length:17},(_,i)=>({...ref(i+2),state:'completed',stateAt:epoch+100+i}));
  for (let n=2;n<=18;n++) await write(n,header(n)+(n===6?event('task_error',{thread_id:id(n)},50):''));
  refs[0].state='failed';
  refs[1].state='aborted';
  refs[2].state='waiting';
  refs[3].state='started';
  refs.at(-1).state=null;
  // A child can report a failure even if the parent later acknowledges delivery.
  assert.equal((await reader.refresh([refs[4]])).liveRows[0].state,'failed');
  const {rows,liveRows,capped,omitted}=await reader.refresh(refs);
  assert.deepEqual([capped,omitted],[5,5]);
  for (const list of [rows,liveRows]) {
    assert.deepEqual(list.map(r=>r.name),[4,5,2,3,6,12,13,14,15,16,17,18].map(n=>ref(n).name));
    assert.deepEqual(list.slice(0,5).map(r=>r.state),['waiting','started','failed','aborted','failed']);
    assert.equal(list.at(-1).state,null);
  }
  const recent=refs.slice(5).map(r=>({...r,state:'completed'}));
  for (const options of [{liveOnly:true},{speed:false}]) {
    const mode=new ChildReader({parentId:id(1),directory:reader.directory,now:()=>epoch+400,...options});
    const result=await mode.refresh([refs[0],...recent]);
    const list=result.liveRows??result.rows;
    assert.deepEqual([result.omitted,list.length,list[0].state,list[1].name],[1,12,'failed','worker_8']);
    const busy=recent.map(r=>({...r,state:'started'}));
    const full=await mode.refresh([refs[0],refs[1],...busy]);
    assert.deepEqual((full.liveRows??full.rows).map(r=>r.name),busy.map(r=>r.name));
  }
});

test('live-only reader verifies direct children and times parent notices even with no usage or child events',async t=>{
  let granted=true;
  const {reader,write}=await setup(t,{liveOnly:true,permit:()=>granted,now:()=>epoch+400});
  await write(2,header(2)+event('task_started',{},0)+event('task_complete',{},10)); // inherited
  await write(3,header(3,{parent_thread_id:id(2)}));
  const notify=notices();
  notify('started',100,3);
  notify('started',100,4); // missing
  const read=async(kind,ms)=>(await reader.refresh(notify(kind,ms))).liveRows[0];
  const refresh=Tail.prototype.refresh,loaded=[];
  t.mock.method(Tail.prototype,'refresh',async function(...args){
    const result=await refresh.apply(this,args);
    loaded.push(this.ledger);
    return result;
  });
  const {rows,liveRows,omitted}=await reader.refresh(notify('started',100));
  assert.deepEqual(rows,[]);
  assert.equal(omitted,2);
  const {slot}=liveRows[0];
  assert(Number.isSafeInteger(slot) && slot>0);
  const first={name:'same',slot,avatar:13,state:'started',startedAt:epoch+100,endedAt:null,approximate:true,activity:null};
  assert.deepEqual(liveRows,[first]);
  assert(loaded.length && loaded.every(l=>l.metadataOnly && !l.facts && !l.composition && !l.timing && !l.project));
  const calls=loaded.length;
  assert.deepEqual(await read('waiting',150),{...first,state:'waiting'});
  assert.deepEqual(await read('started',170),first);
  const done={...first,state:'completed',endedAt:epoch+230};
  assert.deepEqual(await read('completed',230),done);
  assert.deepEqual(await read('started',140),done);
  assert.deepEqual(await read('started',250),{...first,startedAt:epoch+250});
  assert.deepEqual(await read('interrupted',380),{...first,state:'aborted',startedAt:epoch+250,endedAt:epoch+380});
  assert.equal(loaded.length,calls);
  granted=false;
  await assert.rejects(read('started',390),/PRIVACY_REQUIRED/);
  assert.deepEqual(await reader.refresh([]),{rows:[],liveRows:[],omitted:0});
});

test('per-turn child clock and concurrent scoped activities survive forks, replays and later parent delivery',async t=>{
  const {reader,write,path}=await setup(t,{liveOnly:true,now:()=>epoch+400});
  const notify=notices(), thread_id=id(2);
  const task=(type,ms,extra={})=>event(type,{thread_id,...extra},ms);
  const item=(phase,ms,type,key,owner=thread_id)=>task('item_'+phase,ms,{thread_id:owner,
    item:{type,id:key,text:'PRIVATE',arguments:'PRIVATE',path:'PRIVATE',command:'PRIVATE'}});
  const read=async(kind,ms)=>(await reader.refresh(notify(kind,ms))).liveRows[0];
  await write(2,header(2)+task('task_started',105)+item('started',110,'CommandExecution','secret-a')+
    item('started',114,'webSearch','secret-b')+item('started',120,'McpToolCall','foreign',id(3))+
    item('started',125,'AgentMessage','PRIVATE')+line('response_item',{type:'message',text:'PRIVATE'}));
  const first=await read('started',100);
  const {slot}=first;
  const live={slot,name:'same',avatar:13,state:'started',startedAt:epoch+105,endedAt:null,activity:'search',approximate:false};
  assert.deepEqual(first,live);
  await appendFile(path(2),item('completed',130,'webSearch','secret-b')+item('started',132,'webSearch','secret-b'));
  assert.deepEqual(await read(),{...live,activity:'command'});
  await appendFile(path(2),item('started',140,'FileChange','secret-c'));
  assert.equal((await read()).activity,'edit');
  await appendFile(path(2),item('started',145,'mcpToolCall','secret-d'));
  assert.equal((await read()).activity,'tool');
  await appendFile(path(2),task('task_complete',200,{duration_ms:95}));
  const completed={...live,state:'completed',endedAt:epoch+200,activity:null};
  assert.deepEqual(await read('completed',215),completed);
  assert.deepEqual(await read('started',250),{...live,startedAt:epoch+250,approximate:true,activity:null});
  await appendFile(path(2),task('turn_started',260,{turn_id:'next'})+
    task('turn_complete',270)+task('turn_started',285)+task('turn_complete',240,{turn_id:'next'})+
    task('turn_complete',300,{turn_id:'next',status:'interrupted'})+task('turn_started',350,{turn_id:'next'}));
  assert.deepEqual(await read('interrupted',325),{...live,state:'aborted',activity:null,startedAt:epoch+260,endedAt:epoch+300});
});

test('only a newer scoped tool start lifts waiting, including tools that finish between polls',async t=>{
  let now=epoch+400;
  const {reader,write,path}=await setup(t,{live:true,now:()=>now});
  const single=new ChildReader({parentId:id(1),directory:reader.directory,liveOnly:true,now:()=>now});
  const notify=notices(), thread_id=id(2);
  const tool=(phase,ms,key,fields={},outer={})=>JSON.stringify({
    ...JSON.parse(event('item_'+phase,{thread_id,item:{type:'CommandExecution',id:key},...fields},ms)),...outer
  })+'\n';
  const check=async(state,activity,kind,ms)=>{
    const refs=notify(kind,ms);
    const {liveRows,rows}=await reader.refresh(refs);
    const [row]=liveRows;
    assert.deepEqual([row.state,row.activity,rows[0].state],[state,activity,state]);
    const [other]=(await single.refresh(refs)).liveRows;
    assert.deepEqual({...other,slot:row.slot},row);
    return row;
  };
  notify('started',10);
  await write(2,header(2)+event('task_started',{thread_id},20)+tool('started',30,'early'));
  await check('waiting',null,'waiting',50);
  await appendFile(path(2),tool('started',50,'equal')+tool('completed',55,'equal')+
    tool('completed',60,'early')+tool('started',63,'early')+tool('started',65,'other',{thread_id:id(3)})+
    tool('started',67,'turn',{turn_id:'elsewhere'})+tool('started',70,'conflict',{},{turn_id:'elsewhere'})+
    tool('started',72,'foreign',{},{thread_id:id(3)})+rec(2,75));
  await check('waiting',null);
  await appendFile(path(2),tool('started',90,'run'));
  assert.equal((await check('started','command')).startedAt,epoch+20);
  await check('waiting',null,'waiting',100);
  await appendFile(path(2),tool('started',101,'run')+tool('completed',102,'run'));
  await check('waiting',null);
  await appendFile(path(2),tool('started',110,'short')+tool('completed',115,'short'));
  await check('started',null);
  now+=16*60000;
  await check(null,null);
  await appendFile(path(2),event('turn_aborted',{thread_id},120)+tool('started',130,'late'));
  await check('aborted',null,'completed',140);
});

test('a late tool close without a child turn start cannot undo a wait or a terminal notice',async t=>{
  const {reader,write}=await setup(t,{live:true,now:()=>epoch+400});
  const states=['waiting','failed','aborted','completed'], notify=notices();
  for (const [index,state] of states.entries()) {
    const n=index+2, thread_id=id(n), item={type:'WebSearch',id:'search'};
    notify('started',10,n);
    notify(state,50,n);
    await write(n,header(n)+event('item_started',{thread_id,item},20)+event('item_completed',{thread_id,item},70));
  }
  const {rows,liveRows}=await reader.refresh(notify());
  for (const list of [rows,liveRows]) assert.deepEqual(list.map(r=>r.state),states);
  assert(liveRows.every(r=>r.activity==null && r.startedAt===epoch+10 && r.approximate));
});

test('live rows keep separate anonymous slots for duplicate names and never invent a start or expose internals',async t=>{
  const {reader,write}=await setup(t,{live:true,speed:false,now:()=>epoch+400});
  await write(2,header(2)+rec(2)+event('task_complete',{success:false},126));
  await write(3,header(3)+event('turn_complete',{thread_id:id(3),duration_ms:24},300));
  await write(4,header(4)+event('task_started',{thread_id:id(4),started_at:-1},200));
  const refs=[2,3,4].map(n=>({id:id(n),name:n===4?'../PRIVATE':'same'}));
  const {rows,liveRows}=await reader.refresh(refs);
  assert.equal(rows[0].responses,1);
  assert.equal(rows[0].slot,liveRows[0].slot);
  assert.equal(new Set(liveRows.map(r=>r.slot)).size,3);
  assert.deepEqual(liveRows.map(r=>[r.name,r.state,r.startedAt,r.endedAt,r.activity]),[
    ['same','failed',null,epoch+126,null],['same','completed',epoch+276,epoch+300,null],
    [null,'started',null,null,null]
  ]);
  assert.doesNotMatch(JSON.stringify(liveRows),/PRIVATE|secret|abababab|responses|model|active|cached|tokens/);
  assert.deepEqual((await reader.refresh(refs.toReversed())).liveRows,liveRows.toReversed());
});

test('native avatar indices stay separate from slot identity and usage rows across collisions',async t=>{
  const {reader,write}=await setup(t,{live:true,now:()=>epoch+200});
  const ids=[3,10,37,38];
  for (const n of ids) await write(n,header(n)+rec(n));
  const refs=ids.map(n=>({id:id(n),name:'same',avatar:1}));
  refs[0].id=refs[0].id.toUpperCase();
  const {liveRows,rows}=await reader.refresh(refs);
  assert.deepEqual(liveRows.map(r=>r.avatar),[14,14,27,0]);
  assert.equal(new Set(liveRows.map(r=>r.slot)).size,ids.length);
  assert(rows.every(r=>!('avatar' in r)));
  assert.doesNotMatch(JSON.stringify(liveRows),/abababab|20516230|20516258|20516327|20516328/);
  assert.deepEqual((await reader.refresh(refs.toReversed())).liveRows,liveRows.toReversed());
});

test('only one active direct slot can receive bounded subagent preview fields',async()=>{
  const w=new IsolatedWidget(null,{privacy:{reviewed:true,history:true}});
  let data;
  w.evaluate=s=>{data=JSON.parse('['+s.match(/\?\.update\((.*)\)$/s)[1]+']')[1];return true;};
  const safe={slot:5,visit:7,model:'gpt-mini',effort:'high',tokens:0,capacity:400,total:0,
    lastAt:epoch,prior:false,assigned:true,partial:true};
  const snapshot={liveTicket:4,liveRows:[{slot:5,name:'app'}],liveDetail:{...safe,id:id(5),command:'PRIVATE'}};
  const send=async(payload={},settings={})=>{
    await w.update(id(1),{...snapshot,...payload},{...defaults,...settings});
    return data?.liveDetail;
  };
  assert.deepEqual(await send(),safe);
  assert.doesNotMatch(JSON.stringify(data),/PRIVATE|abababab/);
  const {tokens,capacity,prior,...bare}=safe;
  assert.deepEqual(await send({},{context:false}),bare);
  assert.equal(await send({liveRows:[{slot:5},{slot:5}]}),undefined);
  assert.equal(await send({liveRows:[{slot:6}]}),undefined);
  assert.equal(await send({liveRows:[...Array(12).fill({slot:6}),{slot:5}]}),undefined);
  for(const key of ['slot','visit'])assert.equal(await send({liveDetail:{...safe,[key]:0}}),undefined);
  assert.deepEqual(await send({liveDetail:{...safe,lastAt:Date.now()+60000,model:'sk_private',capacity:-1,total:1.5}}),
    {...bare,assigned:false,model:null,effort:null,lastAt:null,total:null});
  for(const key of ['agentLive','includeAgents','usage','enabled'])assert.equal(await send({},{[key]:false}),undefined);
  w.config.blocked=true;
  assert.equal(await send(),undefined);
  w.config.blocked=false;
  w.config.privacy.history=false;
  assert.equal(await send(),undefined);
});

test('the bridge only passes bounded native avatar indices for an authorized live view',async()=>{
  const widget=new IsolatedWidget(null,{privacy:{reviewed:true,history:true}});
  let data;
  widget.evaluate=s=>{data=JSON.parse('['+s.match(/\?\.update\((.*)\)$/s)[1]+']')[1];return true;};
  const inputs=[0,27,-1,28,'2',1.5,20516230,id(3),null,undefined,{},NaN];
  const liveRows=inputs.map(avatar=>({name:'same',avatar,id:id(3),seed:id(3),hash:20516230}));
  const snapshot={liveTicket:2,liveRows,liveCapped:2,liveMissing:1};
  await widget.update(id(1),{...snapshot,liveCapped:id(2),liveMissing:-1});
  assert(!('liveCapped' in data) && !('liveMissing' in data));
  await widget.update(id(1),snapshot);
  assert.deepEqual(data.liveRows.slice(0,2).map(r=>r.avatar),[0,27]);
  assert.equal(data.liveRows.length,inputs.length);
  assert.deepEqual([data.liveCapped,data.liveMissing],[2,1]);
  assert(data.liveRows.slice(2).every(r=>!('avatar' in r)));
  assert.doesNotMatch(JSON.stringify(data),/abababab|20516230|seed|hash/);
  for (const key of ['agentLive','includeAgents','usage']) {
    await widget.update(id(1),snapshot,{...defaults,[key]:false});
    assert(!data.liveRows && !data.liveTicket && !data.liveCapped && !data.liveMissing);
  }
  widget.config.privacy.history=false;
  await widget.update(id(1),snapshot);
  assert(!data.liveRows && !data.liveTicket && !data.liveCapped && !data.liveMissing);
});

test('a stale start expires on unchanged tails, but activity extends a long run and a real terminal stays frozen',async t=>{
  let now=epoch;
  const {reader,write,path}=await setup(t,{liveOnly:true,now:()=>now});
  const notify=notices();
  const read=async(kind,ms)=>(await reader.refresh(notify(kind,ms))).liveRows[0];
  const minute=60000, thread_id=id(2);
  await write(2,header(2)+event('task_started',{thread_id},0));
  const first=await read('started',0);
  assert.equal(first.state,'started');
  now+=14*minute;
  await appendFile(path(2),rec(2,14*minute));
  now+=14*minute;
  assert.deepEqual(await read(),first);
  await appendFile(path(2),event('item_started',{thread_id,item:{type:'CommandExecution',id:'call'}},28*minute));
  now+=14*minute;
  const active={...first,activity:'command'};
  assert.deepEqual(await read(),active);
  now+=2*minute;
  assert.deepEqual(await read(),{...first,state:null,activity:null,startedAt:null});
  await appendFile(path(2),event('item_completed',{thread_id,item:{type:'CommandExecution',id:'call'}},44*minute));
  assert.deepEqual(await read(),first);
  const done=await read('completed',45*minute);
  assert.equal(done.state,'completed');
  now+=30*minute;
  assert.deepEqual(await read(),done);
  await appendFile(path(2),event('item_completed',{thread_id,item:{type:'CommandExecution',id:'call'}},75*minute));
  assert.deepEqual(await read(),done);
});

test('live status never decodes unselected message, tool, project or usage fields',()=>{
  const log=new Ledger(id(2),{liveOnly:true});
  const original=JSON.parse;
  try {
    JSON.parse=(s,...args)=>{
      if (s.includes('PRIVATE')) throw Error('unexpected sensitive field');
      return original(s,...args);
    };
    log.ingest(header(2));
    log.ingest(line('response_item',{type:'message',text:'PRIVATE'}));
    log.ingest(rec(2,1,{model:'PRIVATE',usage:'PRIVATE'}));
    log.ingest(event('item_started',{thread_id:id(2),item:{type:'DynamicToolCall',id:'call',
      name:'PRIVATE',command:'PRIVATE',arguments:'PRIVATE',output:'PRIVATE'}},2));
    assert.equal(log.audit.ignoredLines,0);
    assert.equal(log.live.activity,'tool');
    assert.equal(log.live.lastReport,epoch+1);
    assert.doesNotMatch(JSON.stringify(log),/PRIVATE/);
  } finally { JSON.parse=original; }
});

test('parent delivery cannot promote failure or interruption to success, but a new run supersedes it',async t=>{
  const {reader,write}=await setup(t,{liveOnly:true,now:()=>epoch+600});
  const notify=notices();
  const cases=['task_error','error','turn_aborted','turn_complete'];
  for (const [i,type] of cases.entries()) {
    const n=2+i, thread_id=id(n);
    await write(n,header(n)+event('task_started',{thread_id},20)+
      event(type,{thread_id,...(type==='turn_complete'?{status:'interrupted'}:{})},200));
    notify('started',10,n);
    notify('completed',250,n);
  }
  const {liveRows}=await reader.refresh(notify());
  assert.deepEqual(liveRows.map(r=>r.state),['failed','failed','aborted','aborted']);
  assert(liveRows.every(r=>r.startedAt===epoch+20 && r.endedAt===epoch+200 && !r.approximate));
  notify('started',350);
  const next=await reader.refresh(notify('completed',450));
  assert.deepEqual(next.liveRows.at(-1),{...liveRows[0],state:'completed',startedAt:epoch+350,
    endedAt:epoch+450,approximate:true});
});

test('child state agrees in the context and live DTOs, with either surface closed or both open',async t=>{
  let now=epoch+600;
  const {reader,write,path}=await setup(t,{live:true,now:()=>now});
  const notify=notices();
  const events=['task_error','error','turn_aborted','turn_complete','task_complete','waiting','started','unknown'];
  for (const [i,type] of events.entries()) {
    const n=i+2, thread_id=id(n);
    let sample=header(n);
    if (type!=='unknown') {
      sample+=event('task_started',{thread_id},20);
      notify('started',10,n);
    }
    if (i<5) {
      sample+=event(type,{thread_id,...(type==='turn_complete'?{status:'interrupted'}:{})},200);
      notify('completed',250,n);
    } else notify(type,250,n);
    await write(n,sample);
  }
  const refs=notify();
  const expected=['waiting','started','failed','failed','aborted','aborted','completed',null];
  const states=rows=>rows.map(r=>r.state);
  const check=async refs=>{
    const {rows,liveRows}=await reader.refresh(refs);
    assert.deepEqual(states(rows),states(liveRows));
    const widget=new IsolatedWidget(null,{privacy:{reviewed:true,history:true}});
    let projected;
    widget.evaluate=s=>{projected=JSON.parse('['+s.match(/\?\.update\((.*)\)$/s)[1]+']')[1];return true;};
    await widget.update(id(1),{liveTicket:1,childTicket:1,liveRows,children:{rows}});
    assert.deepEqual(states(projected.liveRows),states(liveRows));
    assert.deepEqual(states(projected.children.rows),states(rows));
    assert.doesNotMatch(JSON.stringify(projected),/PRIVATE|abababab|secret|active|thread_id/);
    assert(projected.children.rows.every(r=>!('avatar' in r) && !('activity' in r)));
    return states(rows);
  };
  assert.deepEqual(await check(refs),expected);
  for (const options of [{speed:false},{liveOnly:true}]) {
    const single=new ChildReader({parentId:id(1),directory:reader.directory,now:()=>now,...options});
    const data=await single.refresh(refs);
    assert.deepEqual(states(options.liveOnly?data.liveRows:data.rows),expected);
    if (!options.liveOnly) assert(!('liveRows' in data));
  }
  now+=16*60000;
  assert.deepEqual(await check(refs),['waiting',null,...expected.slice(2)],'silence is not completion');
  now=epoch+16*60000+900;
  const next=16*60000+700;
  await appendFile(path(2),event('task_started',{thread_id:id(2),turn_id:'next'},next)+
    event('task_complete',{thread_id:id(2)},next+5));
  assert.equal((await check(refs))[2],'started','a late old turn cannot complete the follow-up');
  assert.equal((await check(notify('completed',next+6,2))).at(-1),'started','late notice from the first start');
  assert.equal((await check(notify('started',next,3)))[2],'started','a parent start resets the failed run');
  assert.equal((await check(notify('completed',next+10,3))).at(-1),'completed');
});

test('late waiting and completion cannot erase child or parent failures without a new start',async t=>{
  const {reader,write}=await setup(t,{live:true,now:()=>epoch+400});
  const notify=notices();
  await write(2,header(2)+event('task_error',{thread_id:id(2)},100));
  await write(3,header(3));
  notify('started',10,2);
  notify('failed',100,3);
  for (const kind of ['waiting','completed']) {
    notify(kind,kind==='waiting'?150:200,2);
    const {rows,liveRows}=await reader.refresh(notify(kind,kind==='waiting'?150:200,3));
    for (const list of [rows,liveRows]) assert.deepEqual(list.map(x=>x.state),['failed','failed']);
  }
});

test('a follow-up start survives a batched parent completion even without an earlier parent end',async t=>{
  const {reader,write}=await setup(t,{live:true,now:()=>epoch+400});
  const notify=notices();
  await write(2,header(2)+event('turn_aborted',{thread_id:id(2)},100));
  notify('started',10);
  notify('started',200);
  const {rows,liveRows}=await reader.refresh(notify('completed',300));
  assert.equal(rows[0].state,'completed');
  assert.deepEqual([liveRows[0].state,liveRows[0].startedAt,liveRows[0].endedAt,liveRows[0].approximate],
    ['completed',epoch+200,epoch+300,true]);
});

test('neither follow-up surface revives an old rate or clock on a new parent-only turn',async t=>{
  const {reader,write}=await setup(t,{live:true,now:()=>epoch+500});
  const notify=notices();
  await write(2,header(2)+rec(2)+event('task_complete',{duration_ms:100},100));
  notify('started',1);
  const first=await reader.refresh(notify('completed',120));
  assert.equal(first.rows[0].rate,20);
  for (const [state,at] of [['started',200],['waiting',220],['completed',350]]) {
    const {rows,liveRows}=await reader.refresh(notify(state,at));
    assert.deepEqual([rows[0].state,liveRows[0].state,rows[0].rate,liveRows[0].startedAt],
      [state,state,null,epoch+200]);
  }
});

test('detail reads just the requested published slot, reuses verified results and never enriches live rows',async t=>{
  const {reader,write}=await setup(t,{liveOnly:true,now:()=>epoch+50});
  const start=event('task_started',{thread_id:id(2)},0);
  const tool=event('item_started',{thread_id:id(2),item:{type:'CommandExecution',id:'secret',command:'PRIVATE'}},5);
  await write(2,header(2)+start+rec(2)+rec(2)+count(1)+tool);
  await write(3,header(3)+rec(3,2));
  const refs=[2,3].map(n=>({...ref(n),name:'same'}));
  const refresh=Tail.prototype.refresh, reads=[];
  t.mock.method(Tail.prototype,'refresh',async function(...args){
    const result=await refresh.apply(this,args);
    reads.push([this.id,!!this.ledger.facts]);
    return result;
  });
  const {liveRows}=await reader.refresh(refs);
  const {slot}=liveRows[0];
  assert.deepEqual(reads.map(x=>x[1]),[false,false]);
  for (const bad of [0,-1,slot+.1,String(slot),'same',id(2),null,{},Number.MAX_SAFE_INTEGER])
    assert.equal(await reader.detail(bad),null);
  const expected={slot,model:'actual',effort:null,assigned:false,prior:false,partial:false,
    tokens:10,capacity:100,total:10,lastAt:epoch+5};
  const result=await reader.detail(slot);
  assert.deepEqual(result,expected);
  result.total=-1;
  const next=await reader.refresh(refs.toReversed());
  assert.deepEqual(next.liveRows,liveRows.toReversed());
  assert.doesNotMatch(JSON.stringify(next),/model|effort|tokens|capacity|lastAt|total|secret|PRIVATE|abababab/);
  assert.deepEqual(await reader.detail(slot),expected);
  assert.deepEqual(reads.slice(2),[[id(2),true]]);
  await reader.refresh([refs[1]]);
  assert.equal(await reader.detail(slot),null);
  assert.equal((await reader.detail(liveRows[1].slot)).total,20);
  assert.deepEqual(reads.slice(2),[[id(2),true],[id(3),true]]);
});

test('live detail reuses both context and summary ledgers and separates prior windows from a new assignment',async t=>{
  const {reader,write,path}=await setup(t);
  await write(2,header(2)+rec(2)+count(1)+rec(2,2,{turn_token_usage:usage(3),thread_token_usage:usage(103)}));
  const refresh=Tail.prototype.refresh;
  let reads=0;
  t.mock.method(Tail.prototype,'refresh',function(...args){reads++;return refresh.apply(this,args);});
  const [context]=(await reader.refresh([ref(2)])).rows;
  assert.equal(await reader.detail(context.slot),null,'context-only slots are never live tickets');
  for (const summary of [false,true]) {
    const live=new ChildReader({parentId:id(1),directory:reader.directory,live:true,summary,now:()=>epoch+100});
    const {slot}=(await live.refresh([ref(2)])).liveRows[0], before=reads;
    assert.deepEqual(await live.detail(slot),{slot,model:'actual',effort:null,assigned:false,prior:true,
      partial:false,tokens:10,capacity:100,total:30,lastAt:epoch+2});
    const follow={...ref(2),startedAt:epoch+20,stateAt:epoch+20,lastStartAt:epoch+20};
    assert.equal((await live.refresh([follow])).liveRows[0].slot,slot);
    assert.deepEqual(await live.detail(slot),{slot,model:'assigned',effort:'xhigh',assigned:true,prior:false,
      partial:false,tokens:null,capacity:null,total:30,lastAt:epoch+20});
    assert.equal(reads,before);
  }
  await appendFile(path(2),event('task_started',{thread_id:id(2),turn_id:'next'},25));
  const live=new ChildReader({parentId:id(1),directory:reader.directory,liveOnly:true,now:()=>epoch+100});
  const {slot}=(await live.refresh([{...ref(2),model:'sk_private'}])).liveRows[0];
  assert.deepEqual(await live.detail(slot),{slot,model:null,effort:null,assigned:false,prior:false,
    partial:false,tokens:null,capacity:null,total:30,lastAt:epoch+25});
});

test('detail checks prior segments, retracts incomplete totals and never uses file time as activity',async t=>{
  const {reader,write,path}=await setup(t,{liveOnly:true,now:()=>epoch+200});
  await write(2,header(2)+rec(2)+count(1));
  await write(3,header(3));
  const part=path(2).replace('rollout-sample-'+id(2),'rollout-2026-12-12T00-00-02-'+id(2)+'_'+id(5));
  try {
    await writeFile(part,header(2)+rec(2,2,{turn_token_usage:usage(3),thread_token_usage:usage(103)})+count(2));
    const [one,two]=(await reader.refresh([ref(2),ref(3)])).liveRows;
    const assigned=await reader.detail(two.slot);
    assert.deepEqual([assigned.lastAt,assigned.total,assigned.assigned],[null,null,true]);
    const full=await reader.detail(one.slot);
    assert.deepEqual([full.total,full.partial,full.lastAt],[30,false,epoch+2]);
    await appendFile(path(2),'{');
    const gap=await reader.detail(one.slot);
    assert.deepEqual([gap.total,gap.partial,gap.lastAt],[20,true,epoch+2]);
  } finally {await unlink(part);}
});

test('large hover reads recheck grants between bounded slices and cannot outlive the twelve visible slots',async t=>{
  let grant=true;
  const {reader,write}=await setup(t,{liveOnly:true,permit:()=>grant,now:()=>epoch+100});
  const padding=line('response_item',{type:'message',text:'PRIVATE'.repeat(45000)});
  await write(2,header(2)+rec(2)+padding.repeat(7)+count(1));
  const {slot}=(await reader.refresh([ref(2)])).liveRows[0];
  assert.equal(await reader.detail(slot),null,'the published ledger is still catching up');
  assert.equal((await reader.refresh([ref(2)])).liveRows[0].slot,slot);
  const refresh=Tail.prototype.refresh, budget=[];
  t.mock.method(Tail.prototype,'refresh',async function(bytes,...args){
    const result=await refresh.call(this,bytes,...args);
    if (!this.options.liveOnly) {
      budget.push(bytes);
      if (budget.length===1) grant=false;
    }
    return result;
  });
  assert.equal(await reader.detail(slot),null);
  assert.equal(budget.length,1);
  grant=true;
  assert.equal((await reader.detail(slot)).total,10);
  assert.deepEqual(budget,[2,2,2].map(n=>n*1024*1024));
  const {capped}=await reader.refresh(Array.from({length:13},(_,i)=>ref(i+2)));
  assert.equal(capped,1);
  assert.equal(await reader.detail(slot),null);
  assert.equal(budget.length,3);
});

test('detail fails closed on cancellation, grant loss, file replacement and a superseded publication',async t=>{
  let permit=()=>true;
  const owner=new AbortController(), hover=new AbortController();
  const {reader,write}=await setup(t,{liveOnly:true,permit:()=>permit(),signal:owner.signal,now:()=>epoch+100});
  await write(2,header(2)+rec(2));
  const {slot}=(await reader.refresh([ref(2)])).liveRows[0];
  assert.equal((await reader.detail(slot)).total,10);
  permit=()=>false;
  assert.equal(await reader.detail(slot),null);
  permit=()=>{hover.abort();return true;};
  assert.equal(await reader.detail(slot,hover.signal),null);
  const pending=Promise.withResolvers();
  permit=()=>pending.promise;
  const old=reader.detail(slot);
  await reader.refresh([]);
  pending.resolve(true);
  assert.equal(await old,null);
  permit=()=>true;
  const next=(await reader.refresh([ref(2)])).liveRows[0];
  assert.notEqual(next.slot,slot);
  assert.equal(await reader.detail(slot),null);
  assert.equal((await reader.detail(next.slot)).total,10);
  await write(2,header(2,{parent_thread_id:id(5)})+rec(2,4));
  assert.equal(await reader.detail(next.slot),null);
  await write(2,header(2)+rec(2,3));
  const last=(await reader.refresh([ref(2)])).liveRows[0];
  owner.abort();
  assert.equal(await reader.detail(last.slot),null);
});

test('child activities use the same snake, camel and Pascal spellings on open and close',()=>{
  const thread_id=id(2);
  const kinds={command_execution:'command',web_search:'search',mcp_tool_call:'tool',
    dynamic_tool_call:'tool',file_change:'edit'};
  for (const liveOnly of [false,true]) {
    const ledger=new Ledger(thread_id,{live:true,liveOnly});
    ledger.ingest(header(2));
    ledger.ingest(event('task_started',{thread_id},1));
    let tick=2;
    const item=(phase,type,id)=>ledger.ingest(event('item_'+phase,{thread_id,
      item:{type,id,command:'PRIVATE',arguments:'PRIVATE'}},tick++));
    for (const [snake,activity] of Object.entries(kinds)) {
      const camel=snake.replace(/_([a-z])/g,(_,c)=>c.toUpperCase());
      const names=[snake,camel,camel[0].toUpperCase()+camel.slice(1)];
      for(const [i,type] of names.entries()){
        const key='secret-'+tick;
        item('started',type,key);
        assert.equal(ledger.live.activity,activity,type);
        item('completed',names[(i+1)%names.length],key);
        assert.equal(ledger.live.activity,null,type);
      }
    }
    for (const type of ['unknown_action','command_executions','file_changes',null,42]) {
      item('started',type,'unknown-'+tick);
      assert.equal(ledger.live.activity,null);
    }
    assert.doesNotMatch(JSON.stringify(ledger.live),/PRIVATE|secret/);
  }
});
