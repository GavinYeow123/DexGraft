import {optedIn} from './privacy-fixture.mjs';
import {savePrivacy,undecided} from '../src/privacy.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,appendFile,copyFile,readdir,unlink,rmdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {Ledger} from '../src/telemetry.mjs';
import {IsolatedWidget} from '../src/bridge.mjs';
import {ChildReader} from '../src/children.mjs';
import {defaults} from '../src/settings.mjs';
import {priceSnapshot} from '../src/cost.mjs';
import {bundled} from '../src/price-feed.mjs';

const A='ffffffff-aaaa-4111-8888-000000000001',B='ffffffff-aaaa-4111-8888-000000000002';
const header=(id,parent,extra={})=>line('session_meta',{id,...(parent?{source:{subagent:{
  thread_spawn:{parent_thread_id:parent}}}}:{}),...extra});
const line=(type,payload,ms=0)=>JSON.stringify({timestamp:new Date(1797000000000+ms).toISOString(),type,payload})+'\n';
const usage=n=>({input_tokens:100*n,cached_input_tokens:80*n,output_tokens:20*n,total_tokens:120*n});
const record=(id,n,turn='one',model='gpt-6.3-astra',cumulative=n)=>line('token_usage_record',{
  thread_id:id,response_id:'private-response-'+n,turn_id:turn,model,usage:usage(1),
  turn_token_usage:usage(cumulative),thread_token_usage:usage(n)
},n*100);
const started=line('event_msg',{type:'task_started',turn_id:'one'},1);
const call=line('response_item',{type:'function_call',turn_id:'one',call_id:'private-call'},120);
const complete=line('event_msg',{type:'task_complete',turn_id:'one',duration_ms:400},401);
const body=started+record(B,1)+call+call+record(B,2)+record(B,2)+complete;
const activity=line('event_msg',{type:'item_completed',thread_id:A,turn_id:'one',
  item:{type:'SubAgentActivity',kind:'started',agent_thread_id:B,agent_path:'/root/worker'}},60);
const options={...defaults,priceUpdates:false,context:false,scope:'turn'};
async function project(data,settings=options) {
  const widget=new IsolatedWidget(null,{privacy:optedIn});
  let answer;
  widget.evaluate=expr=>{answer=JSON.parse('['+expr.match(/\?\.update\((.*)\)$/s)[1]+']')[1];return true;};
  await widget.update(A,data,settings,1);
  return answer;
}
async function setup(t) {
  const dir=await mkdtemp(join(tmpdir(),'pt-speed-'));
  const logs=join(dir,'sessions','2026','12','10');
  const file=id=>join(logs,'rollout-test-'+id+'.jsonl');
  const run=join(dir,'.runtime'),src=join(dir,'src');
  const files=new Set();
  for (const d of [logs,run,src]) await mkdir(d,{recursive:true});
  t.after(async()=>{
    for (const path of files) await unlink(path).catch(e=>{if(e.code!=='ENOENT')throw e;});
    for (const name of [logs,join(dir,'sessions','2026','12'),join(dir,'sessions','2026'),
      join(dir,'sessions'),run,src,dir]) await rmdir(name);
  });
  async function write(id,content) {files.add(file(id));await writeFile(file(id),content);}
  async function runner(policy=optedIn) {
    const from=new URL('../src/',import.meta.url);
    for (const f of await readdir(from)) if (f.endsWith('.mjs')) {
      files.add(join(src,f));await copyFile(new URL(f,from),join(src,f));
    }
    files.add(join(run,'status.json'));
    files.add(join(run,'privacy.json'));
    await savePrivacy(run,policy,undecided);
    return import(pathToFileURL(join(src,'runner.mjs')).href);
  }
  const reader=()=>new ChildReader({parentId:A,directory:join(dir,'sessions'),summary:true});
  return {dir,write,file,runner,reader};
}

test('speed quote always uses the full thread, independent of the context scope and disabled modules',async()=>{
  const log=new Ledger(A,{localStats:true,speed:true});
  for (const row of (header(A)+record(A,1)+record(A,2,'two','gpt-6.3-astra',1)).trim().split('\n')) log.ingest(row);
  const d=log.view();
  for (const scope of ['all','thread','turn','last']) {
    const x=priceSnapshot(d,log,{...options,scope},bundled);
    const p=(await project(x)).pricing;
    assert.equal(p.threadPartial,false);
    assert.equal(p.threadCost.count,2);
    assert.equal(p.cost.count,scope==='last'||scope==='turn'?1:2);
    if (p.scope==='thread') assert.equal(x.pricing.cost,x.pricing.threadCost);
    assert.equal((await project(x,{...options,speed:false})).pricing.threadCost,undefined);
    assert.equal((await project(x,{...options,usage:false})).pricing.threadCost,undefined);
    assert.equal((await project(x,{...options,localStats:false})).pricing,undefined);
  }
  const missing=priceSnapshot({...d,thread:{...d.thread,total:900}},log,options,bundled);
  assert.equal(missing.pricing.threadPartial,true);
  const noRates=priceSnapshot(d,log,options,{...bundled,rates:{}});
  assert.equal(noRates.pricing.threadPartial,true);
  assert.equal(noRates.pricing.threadCost.usd,null);
});
test('speed summary de-duplicates calls and responses and refuses incomplete or inherited readings',async t=>{
  const {write,reader,file}=await setup(t);
  const refs=[{id:B,name:'private'}, {id:B}];
  const read=async(r=reader())=>(await r.refresh(refs,bundled)).rows[0];
  await write(B,header(B,A)+body);
  const r=reader(), row=await read(r);
  assert.deepEqual([row.partial,row.responses,row.toolCalls,row.total,row.cached,row.input],[false,2,1,240,160,200]);
  assert(row.usd>0);
  assert.doesNotMatch(JSON.stringify(row),/private|ffffffff|gpt-6/);
  await appendFile(file(B),'{"type":');
  assert.equal((await read(r)).partial,true);
  await write(B,header(B,A)+started+record(B,2)+complete);
  const incomplete=await read();
  assert.deepEqual([incomplete.partial,incomplete.responses,incomplete.toolCalls],[true,null,null]);
  await write(B,header(B,A)+body+record(B,1,'one','conflict'));
  assert.equal((await read()).partial,true);
  await write(B,header(B,A,{forked_from_id:A})+header(A)+record(A,1)+call.replace('private-call','parent-call')+body);
  const inherited=await read();
  assert.deepEqual([inherited.partial,inherited.responses,inherited.total,inherited.toolCalls],[false,2,240,null]);
  assert.equal(inherited.observedToolCalls,1);
  const projected=await project({childCount:1,childTicket:3,speedChildren:true,children:{rows:[inherited],omitted:0}});
  assert.equal(projected.children.rows[0].observedToolCalls,1);
  assert.equal(projected.children.rows[0].toolCalls,null);
  await write(B,header(B,A)+started+record(B,1,'one','no-price')+complete);
  const noPrice=await read();
  assert.deepEqual([noPrice.partial,noPrice.responses,noPrice.toolCalls,noPrice.usd],[false,1,0,undefined]);
});
test('speed-only projection accepts counters without context, never forwards child identity or disabled prices',async()=>{
  const item={input:10,total:13,cached:8,usd:0.5,partial:false,responses:2,toolCalls:0,name:'private',
    model:'private',state:'started',tokens:30,capacity:50,rate:42,id:B};
  const snapshot={childCount:2,childTicket:7,speedChildren:true,children:{rows:[item],omitted:1},
    context:{tokens:13},composition:{user:13}};
  const d=await project(snapshot);
  assert.deepEqual([d.childCount,d.childTicket,d.children.omitted],[2,7,1]);
  assert.deepEqual(d.children.rows[0],{input:10,total:13,cached:8,usd:.5,partial:false,responses:2,toolCalls:0});
  assert(!d.context && !d.composition);
  assert.equal((await project(snapshot,{...options,localStats:false})).children.rows[0].usd,null);
  for (const k of ['usage','speed','includeAgents']) {
    const off=await project(snapshot,{...options,context:true,[k]:false});
    assert(!off.childCount && !off.children);
  }
});
test('watch reads child files only for a visible ticket, stops on close, and clears a stale result on reopen',async t=>{
  const {write,runner,dir}=await setup(t);
  await write(A,header(A)+activity+record(A,1));await write(B,header(B,A)+body);
  const {watch}=await runner();
  const {ChildReader:LocalReader}=await import(pathToFileURL(join(dir,'src','children.mjs')).href);
  const original=LocalReader.prototype.refresh;
  let polls=0,reads=0,closed=0,ready=0,ticket=0;
  t.mock.method(LocalReader.prototype,'refresh',function(...args) {
    assert(ticket>0);reads++;return original.apply(this,args);
  });
  const widget={cdp:{open:true},waitForOverview:()=>new Promise(done=>setTimeout(done,10)),
    pulse() {
      assert(++polls<150);
      if (polls===2) {assert.equal(reads,0);ticket=1;}
      if (ready===1 && !closed) {ticket=0;closed=reads;}
      else if (closed && !ticket) {assert.equal(reads,closed);ticket=2;}
      return {settings:options,transitions:0,epoch:1,generation:1,id:A,active:true,mounted:true,hasData:true,
        speedChildren:ticket>0,contextTicket:ticket,action:ready===2?'remove':null};
    },
    update(id,s) {
      assert.equal(id,A);assert.equal(s.childCount,1);assert(!s.composition);
      if (!ticket) assert(!s.children);
      else {
        assert.equal(s.childTicket,ticket);
        if (s.children.pending) assert.equal(s.children.rows.length,0);
        else {assert.equal(s.children.rows[0].toolCalls,1);ready=ticket;}
      }
      return true;
    }
  };
  widget.config={privacy:optedIn};
  await watch(widget,{switches:0,reloads:0},join(dir,'sessions'));
  assert.equal(ready,2);assert(reads>closed && closed>0);
});

test('watch reuses the reader on an activity change and retires both ticket modes on opt-out',async t=>{
  const {write,runner,file,dir}=await setup(t);
  await write(A,header(A)+activity.replace('worker','code-reviewer.1')+record(A,1));
  await write(B,header(B,A)+started+record(B,1));
  const {watch}=await runner();
  const {ChildReader:Reader}=await import(pathToFileURL(join(dir,'src','children.mjs')).href);
  const original=Reader.prototype.refresh, readers=new Set();
  let polls=0,phase=0,pending=0,slot;
  t.mock.method(Reader.prototype,'refresh',function(...args){
    assert(phase<2);
    // The popover now expires stale starts just like the live list.
    this.now=()=>Date.parse(JSON.parse(activity).timestamp)+1000;
    readers.add(this);
    return original.apply(this,args);
  });
  const w={cdp:{open:true},config:{privacy:optedIn},waitForOverview:()=>new Promise(done=>setTimeout(done,12)),
    pulse() {
      assert(++polls<120);
      const settings={...options,context:true,includeAgents:phase<2};
      return {settings,epoch:1,generation:1,transitions:0,id:A,active:true,mounted:true,hasData:phase<2,
        speedChildren:phase===3,contextTicket:1,action:phase===4?'remove':null};
    },
    async update(id,s) {
      if (phase>=2) {
        assert(!s.children && !s.childCount);
        phase++;
      } else if(s.children.pending) {
        assert.equal(phase,0);
        pending++;
      } else {
        const row=s.children.rows[0];
        assert.equal(row.name,'code-reviewer.1');
        if (!phase) {
          assert.equal(row.state,'started');
          slot=row.slot;
          const done=JSON.parse(activity);
          done.payload.item.kind='completed';
          done.payload.item.agent_path='/root/code-reviewer.1';
          await appendFile(file(A),line('event_msg',done.payload,260)+activity);
          phase++;
        } else if (row.state==='completed') {
          assert.equal(row.slot,slot);
          phase++;
        }
      }
      return true;
    }};
  await watch(w,{switches:0,reloads:0},join(dir,'sessions'));
  assert.equal(readers.size,1);
  assert.equal(pending,1);
  assert.equal(phase,4);
});

for (const history of [true,false]) test('context, no content analysis or speed: child access follows history='+history,async t=>{
  const {write,runner,dir}=await setup(t);
  const privacy={...optedIn,content:false,history,retention:'memory'};
  const settings={...options,context:true,speed:false,localStats:false,modelCache:false};
  await write(A,header(A)+activity+record(A,1)+line('event_msg',{type:'token_count',info:{
    last_token_usage:usage(1),total_token_usage:usage(1),model_context_window:500,last_usage_includes_reasoning:true}},200));
  await write(B,header(B,A)+body);
  const {watch}=await runner(privacy);
  const {ChildReader:LocalReader}=await import(pathToFileURL(join(dir,'src','children.mjs')).href);
  const refresh=t.mock.method(LocalReader.prototype,'refresh');
  let polls=0,done=false;
  const widget={cdp:{open:true},config:{privacy},waitForOverview:()=>new Promise(resolve=>setTimeout(resolve,10)),
    pulse() {
      assert(++polls<100);
      return {settings,transitions:0,epoch:1,generation:1,id:A,active:true,mounted:true,hasData:true,
        speedChildren:false,contextTicket:1,action:done?'remove':null};
    },
    update(id,snapshot) {
      assert.equal(id,A);
      assert.equal(snapshot.context.tokens,120);
      assert(!snapshot.composition);
      if (!history) {assert(!snapshot.children);done=true;}
      else if (!snapshot.children?.pending) {
        assert.equal(snapshot.children.rows[0].name,'worker');
        assert.equal(snapshot.children.rows[0].total,240);
        done=true;
      }
      return true;
    }
  };
  await watch(widget,{switches:0,reloads:0},join(dir,'sessions'));
  assert(done);
  assert.equal(refresh.mock.callCount()>0,history);
});

test('session timing is numeric, status-limited and only sent with speed enabled',async()=>{
  const data={speed:{},timing:{valid:2,turns:3,totalMs:4000,turnMs:-1,startMs:'secret',item:'secret',status:'secret'}};
  const t=(await project(data)).speed.timing;
  assert.equal(t.totalMs,4000);
  assert.equal(t.turnMs,null);
  assert.doesNotMatch(JSON.stringify(t),/secret/);
  assert.equal((await project(data,{...options,speed:false})).speed,undefined);
});
