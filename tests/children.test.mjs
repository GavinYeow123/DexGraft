import test from 'node:test';
import assert from 'node:assert/strict';
import {appendFile,mkdir,mkdtemp,rmdir,unlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ChildReader} from '../src/children.mjs';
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
  const {reader,write,path}=await setup(t,{speed:false});
  await write(2,header(2)+count(7));
  const run=async()=>(await reader.refresh([ref(2)])).rows[0];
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
    slot:result.rows[0].slot}],omitted:1});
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
