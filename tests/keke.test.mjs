import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,rm,readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Script} from 'node:vm';
import {gzipSync} from 'node:zlib';
import {Ledger} from '../src/telemetry.mjs';
import {defaults,saveSettings,readSettings,checkedSettings} from '../src/settings.mjs';
import {companionSource,IsolatedWidget,readWidget} from '../src/bridge.mjs';
import {unpackEntries,maxPackage} from '../src/update-package.mjs';
import createCompanion from '../src/keke-host.mjs';
import {VERSION} from '../src/settings.mjs';

const id='11111111-1111-4111-8111-111111111111',foreign=id.replaceAll('1','2');
function fixture(header={},options={}) {
  const l=new Ledger(id,{companion:true,speed:false,...options});
  let t=0;
  function row(type,payload,n=++t) {
    l.ingest(JSON.stringify({timestamp:new Date(1770000000000+n*100).toISOString(),type,payload}));
    return l.companionView();
  }
  row('session_meta',{id,...header});
  const event=(type,extra={},at)=>row('event_msg',{type,turn_id:'a',...extra},at);
  return {l,row,event};
}
test('main tail only, no text or activity from permission settings, totals or child events',()=>{
  for(const header of [{parent_thread_id:foreign},{source:{subagent:'review'}},
    {source:{subagent:{thread_spawn:{parent_thread_id:foreign}}}},{forked_from_id:foreign}])
    assert.equal(fixture(header).event('task_started'),null);
  assert.equal(fixture({},{companion:false}).event('task_started'),null);
  const {event}=fixture();
  assert.deepEqual(event('task_complete',{turn_id:'past'}),{turn:0,mode:'daily'});
  assert.deepEqual(event('task_started'),{turn:1,mode:'think'});
  for(const [type,extra] of [['error',{error:'PRIVATE'}],['task_error',{}],['turn_complete',{thread_id:foreign}],
    ['task_complete',{turn_id:'foreign'}],['turn_complete',{turn_id:null}],
    ['item_started',{thread_id:id,item:{type:'SubAgentActivity',id:'x'}}],
    ['thread_settings_applied',{approval_policy:'never'}]])
    assert.deepEqual(event(type,extra),{turn:1,mode:'think'});
  for(const [type,mode] of [['FileChange','edit'],['CommandExecution','run'],['AgentMessage','type'],['WebSearch','read'],['McpToolCall','wait']]){
    const item={type,id:type,arguments:'PRIVATE',output:'PRIVATE'};
    assert.deepEqual(event('item_started',{thread_id:id,item}),{turn:1,mode});
    assert.deepEqual(event('item_completed',{thread_id:id,item:{...item,id:'other'}}),{turn:1,mode});
    assert.deepEqual(event('item_completed',{thread_id:id,item}),{turn:1,mode:'read'});
  }
  assert.deepEqual(event('task_complete',{},1),{turn:1,mode:'read'});
  assert.deepEqual(event('turn_started',{turn_id:'b'}),{turn:2,mode:'think'});
  assert.deepEqual(event('task_complete'),{turn:2,mode:'think'});
  assert.deepEqual(event('turn_complete',{turn_id:'b',status:'failed'}),{turn:2,mode:'failure'});
});
test('only explicit matching terminal events close once, interruptions and unknowns stay neutral',()=>{
  for(const [meta,mode] of [[{},'success'],[{success:false},'failure'],[{status:'completed'},'success'],
    [{status:'failed'},'failure'],[{status:'failed',success:true},'stop'],[{success:'false'},'stop'],
    [{status:'retrying'},'stop'],[{status:'aborted'},'stop'],[{error:'PRIVATE'},'stop'],
    [{status:'interrupted'},'stop'],[{status:'cancelled'},'stop'],[{status:'other'},'stop']]) {
    const {event}=fixture();
    event('turn_started');
    assert.equal(event('task_complete',meta).mode,mode);
    assert.equal(event('turn_complete',{status:'failed'}).mode,mode);
    assert.equal(event('task_started').mode,mode);
  }
  const {event}=fixture();
  event('task_started');
  assert.equal(event('turn_aborted').mode,'stop');
  assert.equal(event('task_complete').mode,'stop');
});
test('optional settings preserve defaults, explicit opt out and legacy renderer saves',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dg-keke-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  assert.equal(defaults.keke,true);
  assert.equal(defaults.kekeReduced,false);
  for(const key of ['keke','kekeReduced']) assert.throws(()=>checkedSettings({[key]:1}));
  await saveSettings(dir,{...defaults,keke:false,kekeReduced:true});
  const prior={...defaults,position:'left'};
  delete prior.keke;
  delete prior.kekeReduced;
  await saveSettings(dir,prior);
  assert.deepEqual((await readSettings(dir)).settings,{...prior,keke:false,kekeReduced:true});
  await saveSettings(dir,defaults);
  assert(!(await readdir(dir)).includes('ux-options.json'));
});
test('exact S05 player and lossless plates, outside startup and within update limits',async()=>{
  const src=await companionSource();
  new Script(src);
  const player=src.slice(src.indexOf('(function(root){'),src.indexOf('\nreturn globalThis.Keke5;'));
  assert.equal(createHash('sha256').update(player).digest('hex'),'4fe23bc10379375472a15eb0552a94c7ed37fd104615bb069c8df61eef692f33');
  assert.doesNotMatch(await readWidget(),/data:image\/webp;base64/);
  const base=new URL('../src/',import.meta.url), entries=[];
  for(const file of await readdir(base)) entries.push(['src/'+file,(await readFile(new URL(file,base))).toString('base64')]);
  assert.equal(unpackEntries(entries,VERSION).size,entries.length);
  assert(gzipSync(JSON.stringify(entries)).length<maxPackage);
});
test('bridge forwards enum and ordinal only, checks generation and policy',async()=>{
  const w=new IsolatedWidget({});
  w.generation=1;
  let expression;
  w.evaluate=async s=>(expression=s,true);
  const p={id,generation:1,epoch:2,settings:defaults,kind:'composer',composerMounted:true,keke:{ticket:3,seq:4}};
  const state={turn:2,mode:'read',text:'PRIVATE'};
  assert(!await w.companion(p,state));
  w.mountedPrivacy={reviewed:true};
  assert(!await w.companion({...p,generation:0},state));
  assert(await w.companion(p,state));
  assert(!expression.includes('PRIVATE'));
  assert(expression.includes('{"turn":2,"mode":"read"}'));
  assert(await w.companion(p,{turn:2,mode:'edit'}));
  assert(expression.includes('{"turn":2,"mode":"edit"}'));
  assert(await w.companion(p,{turn:2,mode:'run'}));
  assert(expression.includes('{"turn":2,"mode":"run"}'));
  assert(await w.companion(p,{turn:2,mode:'read',burst:true}));
  assert(expression.includes('{"turn":2,"mode":"read","burst":true}'));
  assert(await w.companion(p,{turn:2,mode:'read',burst:'edit'}));
  assert(expression.includes('{"turn":2,"mode":"read","burst":"edit"}'));
  assert(await w.companion(p,{turn:2,mode:'read',burst:'run'}));
  assert(expression.includes('{"turn":2,"mode":"read","burst":"run"}'));
  assert(await w.companion(p,{turn:2,mode:'read',burst:'PRIVATE'}));
  assert(!expression.includes('PRIVATE'));
  assert(expression.includes('{"turn":2,"mode":"read"}'));
  assert(await w.companion(p,{turn:'PRIVATE',mode:'PRIVATE'}));
  assert(!expression.includes('PRIVATE'));
  // Blank/new Codex main composer (id: null) admits idle daily only, rejecting active/burst states.
  const blank={...p,id:null};
  assert(await w.companion(blank,{turn:0,mode:'daily'}));
  assert(expression.includes(',null,{"turn":0,"mode":"daily"},'));
  assert(!await w.companion(blank,{turn:1,mode:'think'}));
  assert(!await w.companion(blank,{turn:0,mode:'daily',burst:true}));
  assert(!await w.companion(blank,{turn:0,mode:'daily',burst:'run'}));
  assert(!await w.companion({...p,id:'bad-id'},{turn:0,mode:'daily'}));
});

test('response_item tool pairs, event_msg tool lifecycles, concurrency and reasoning priority',()=>{
  const {l,row,event}=fixture({},{speed:false,details:false});
  assert.deepEqual(event('task_started'),{turn:1,mode:'think'});
  assert.equal(l.companionActive(),true);
  // Pure reasoning never triggers typing or read.
  assert.deepEqual(row('response_item',{type:'reasoning',encrypted_content:'PRIVATE'.repeat(12000)}),{turn:1,mode:'think'});
  assert.deepEqual(event('item_started',{thread_id:id,item:{type:'Reasoning',id:'r1'}}),{turn:1,mode:'think'});
  assert.deepEqual(event('item_completed',{thread_id:id,item:{type:'Reasoning',id:'r1'}}),{turn:1,mode:'think'});
  assert.deepEqual(l.companionDelivery(false),{turn:1,mode:'think'});

  // Paired response_item function_call & >64KB output (unscoped within bound main turn).
  assert.deepEqual(row('response_item',{type:'function_call',call_id:'call-1',arguments:'PRIVATE'}),{turn:1,mode:'run'});
  assert.deepEqual(row('response_item',{type:'reasoning',summary:'PRIVATE'}),{turn:1,mode:'run'});
  assert.deepEqual(event('agent_reasoning',{text:'PRIVATE'}),{turn:1,mode:'run'});
  assert.deepEqual(row('response_item',{type:'function_call_output',call_id:'call-1',output:'x'.repeat(70000)}),{turn:1,mode:'read'});
  // Replaying an already completed call_id cannot reopen typing.
  assert.deepEqual(row('response_item',{type:'function_call',call_id:'call-1',arguments:'PRIVATE'}),{turn:1,mode:'read'});
  // Reasoning returns to think once no work items remain open.
  assert.deepEqual(row('response_item',{type:'reasoning'}),{turn:1,mode:'think'});
  assert.deepEqual(l.companionDelivery(false),{turn:1,mode:'think',burst:'run'});
  assert.deepEqual(l.companionDelivery(true),{turn:1,mode:'think'});
  l.ackCompanion();
  assert.deepEqual(l.companionDelivery(false),{turn:1,mode:'think'});

  // custom_tool_call -> edit, local_shell_call -> run.
  assert.deepEqual(row('response_item',{type:'custom_tool_call',call_id:'patch-1',turn_id:'a',input:'PRIVATE'}),{turn:1,mode:'edit'});
  assert.deepEqual(row('response_item',{type:'custom_tool_call_output',call_id:'patch-1',turn_id:'a',output:'ok'}),{turn:1,mode:'read'});
  assert.deepEqual(l.companionDelivery(false),{turn:1,mode:'read',burst:'edit'});
  l.ackCompanion();
  assert.deepEqual(row('response_item',{type:'local_shell_call',call_id:'sh-1'}),{turn:1,mode:'run'});
  assert.deepEqual(row('response_item',{type:'local_shell_call_output',call_id:'sh-1'}),{turn:1,mode:'read'});

  // Foreign thread/turn and conflicting turn_id are rejected.
  assert.deepEqual(row('response_item',{type:'function_call',call_id:'bad-1',thread_id:foreign}),{turn:1,mode:'read'});
  assert.deepEqual(row('response_item',{type:'function_call',call_id:'bad-2',turn_id:'other'}),{turn:1,mode:'read'});
  l.ingest(JSON.stringify({timestamp:new Date(1770000010000).toISOString(),type:'response_item',
    thread_id:foreign,payload:{type:'function_call',call_id:'bad-3'}}));
  assert.deepEqual(l.companionView(),{turn:1,mode:'read'});
  l.ingest(JSON.stringify({timestamp:new Date(1770000011000).toISOString(),type:'response_item',
    turn_id:'other',payload:{type:'function_call',call_id:'bad-4',turn_id:'a'}}));
  assert.deepEqual(l.companionView(),{turn:1,mode:'read'});
  l.ackCompanion();

  // Direct event_msg lifecycle pairs and MCP/patch refinement of a generic function_call.
  assert.deepEqual(event('exec_command_begin',{call_id:'ex-1',command:'PRIVATE'}),{turn:1,mode:'run'});
  assert.deepEqual(event('exec_command_end',{call_id:'ex-1'}),{turn:1,mode:'read'});
  l.ackCompanion();
  assert.deepEqual(row('response_item',{type:'function_call',call_id:'mcp-1'}),{turn:1,mode:'run'});
  assert.deepEqual(event('mcp_tool_call_begin',{call_id:'mcp-1'}),{turn:1,mode:'wait'});
  assert.deepEqual(event('mcp_tool_call_end',{call_id:'mcp-1'}),{turn:1,mode:'read'});
  assert.deepEqual(l.companionDelivery(false),{turn:1,mode:'read'});
  assert.deepEqual(event('patch_apply_begin',{call_id:'pa-1'}),{turn:1,mode:'edit'});
  assert.deepEqual(event('patch_apply_end',{call_id:'pa-1'}),{turn:1,mode:'read'});
  assert.deepEqual(event('web_search_begin',{call_id:'ws-1'}),{turn:1,mode:'read'});
  assert.deepEqual(event('web_search_end',{call_id:'ws-1'}),{turn:1,mode:'read'});

  // Overlapping concurrent items: command + file edit + MCP tool, plus Reasoning non-clobbering.
  assert.deepEqual(event('item_started',{thread_id:id,item:{type:'command_execution',id:'cmd-a'}}),{turn:1,mode:'run'});
  assert.deepEqual(event('item_started',{thread_id:id,item:{type:'McpToolCall',id:'mcp-a'}}),{turn:1,mode:'run'});
  assert.deepEqual(event('item_started',{thread_id:id,item:{type:'FileChange',id:'fc-a'}}),{turn:1,mode:'edit'});
  assert.deepEqual(event('item_started',{thread_id:id,item:{type:'Reasoning',id:'r2'}}),{turn:1,mode:'edit'});
  assert.deepEqual(event('item_completed',{thread_id:id,item:{type:'FileChange',id:'fc-a'}}),{turn:1,mode:'run'});
  assert.deepEqual(event('item_completed',{thread_id:id,item:{type:'command_execution',id:'cmd-a'}}),{turn:1,mode:'wait'});
  assert.deepEqual(event('item_completed',{thread_id:id,item:{type:'McpToolCall',id:'mcp-a'}}),{turn:1,mode:'read'});

  // Unscoped item_started remains conservative (requires thread_id and turn_id).
  assert.deepEqual(event('agent_reasoning'),{turn:1,mode:'think'});
  assert.deepEqual(event('item_started',{item:{type:'CommandExecution',id:'unscoped-1'}}),{turn:1,mode:'think'});
  assert.deepEqual(row('event_msg',{type:'item_started',thread_id:id,item:{type:'CommandExecution',id:'unscoped-2'}}),{turn:1,mode:'think'});

  // Oversized (>1 MiB) unreadable function_call_output clears dangling open call cleanly.
  assert.deepEqual(row('response_item',{type:'function_call',call_id:'huge-1'}),{turn:1,mode:'run'});
  l.unreadable('{"timestamp":"2026-12-24T00:01:00.000Z","type":"response_item","payload":{"type":"function_call_output"', 'response_item');
  assert.deepEqual(l.companionView(),{turn:1,mode:'read'});

  // Terminal clears active state and never emits burst.
  assert.deepEqual(event('task_complete'),{turn:1,mode:'success'});
  assert.equal(l.companionActive(),false);
  assert.deepEqual(l.companionDelivery(false),{turn:1,mode:'success'});
});

test('host shows brief typing beat for short/same-batch commands and immediately yields to prompts and terminals',()=>{
  const events=[],timers=[],layer={isConnected:true,style:{},setAttribute(){},remove(){},attachShadow(){return {append(){}}}};
  const surface={isConnected:true,getBoundingClientRect:()=>({width:400,left:30,right:430,top:300}),contains:()=>true};
  const player={send:e=>events.push(e),ready:Promise.resolve(true),destroy(){},reduce(){},pause(){}};
  let request=null,now=10000,nextId=1;
  const scope={querySelectorAll:q=>q.startsWith('[data-turn') || !request?[]:
    [{closest:()=>null,matches:()=>false,hasAttribute:()=>request==='approval'}]};
  const env={surface,scope,editor:{closest:()=>surface},visible:()=>true};
  const setTimer=(fn,ms)=>{const id=nextId++;timers.push({id,at:now+ms,fn,live:true});return id;};
  const clearTimer=id=>{const t=timers.find(x=>x.id===id);if (t) t.live=false;};
  const advance=ms=>{
    now+=ms;
    for (const t of timers) if (t.live && t.at<=now) { t.live=false; t.fn(); }
  };
  const FakeDate=class extends Date { static now(){return now;} };
  const context={document:{createElement:()=>layer,body:{append(){}},hidden:false},innerWidth:640,innerHeight:480,
    setTimeout:setTimer,clearTimeout:clearTimer,Date:FakeDate};
  const host=new Script('('+createCompanion.toString()+')').runInNewContext(context)({mount:()=>player},env);

  // Reset delivery with burst never replays old typing.
  host.report({turn:1,mode:'read',burst:true},true);
  assert.deepEqual(events.map(e=>e.kind),['select','read']);

  // Live same-batch short command burst enters type and settles to read after hold.
  events.length=0;
  host.report({turn:2,mode:'think'},false);
  host.report({turn:2,mode:'read',burst:true},false);
  assert.deepEqual(events.map(e=>e.kind),['select','think','type']);
  advance(500);
  assert.deepEqual(events.map(e=>e.kind),['select','think','type']);
  advance(400);
  assert.deepEqual(events.map(e=>e.kind),['select','think','type','read']);

  // Brief live type followed 200ms later by read holds type until minimum visible window, then blends to read.
  events.length=0;
  host.report({turn:2,mode:'type'},false);
  advance(200);
  host.report({turn:2,mode:'read'},false);
  assert.deepEqual(events.map(e=>e.kind),['type']);
  advance(700);
  assert.deepEqual(events.map(e=>e.kind),['type','read']);

  // Approval immediately preempts an active typing hold.
  events.length=0;
  host.report({turn:2,mode:'think',burst:true},false);
  assert.deepEqual(events.map(e=>e.kind),['type']);
  request='approval';
  host.sync();
  assert.deepEqual(events.map(e=>e.kind),['type','approval']);
  request=null;
  host.sync();

  // Live edit/run bursts preserve their specific keyboard sub-mode during hold.
  events.length=0;
  host.report({turn:2,mode:'read',burst:'edit'},false);
  assert.deepEqual(events.map(e=>e.kind),['edit']);
  advance(900);
  assert.deepEqual(events.map(e=>e.kind),['edit','read']);
  events.length=0;
  host.report({turn:2,mode:'run'},false);
  advance(200);
  host.report({turn:2,mode:'read'},false);
  assert.deepEqual(events.map(e=>e.kind),['run']);
  advance(700);
  assert.deepEqual(events.map(e=>e.kind),['run','read']);

  // Terminal immediately preempts an active typing hold.
  events.length=0;
  host.report({turn:3,mode:'read',burst:'run'},false);
  host.report({turn:3,mode:'success'},false);
  assert.deepEqual(events.map(e=>e.kind),['select','run','success']);
  assert.equal(timers.filter(t=>t.live).length,0);
  host.destroy();
});

test('host syncs dark theme state to player for dark-only screen reflection',()=>{
  const themes=[],mounted=[];
  const rootEl={dataset:{theme:'light'},classList:{contains:()=>false},addEventListener(){},removeEventListener(){}};
  const doc={
    createElement:()=>({isConnected:true,style:{},setAttribute(){},remove(){},attachShadow(){return {append(){}}}}),
    body:{append(){},classList:{contains:()=>false}},hidden:false,documentElement:rootEl,
    addEventListener(){},removeEventListener(){}
  };
  const surface={isConnected:true,getBoundingClientRect:()=>({width:400,left:100,right:500,top:400}),contains:()=>true};
  const player={send(){},theme:v=>themes.push(v),ready:Promise.resolve(true),destroy(){},reduce(){},pause(){}};
  const context={document:doc,window:{addEventListener(){},removeEventListener(){}},innerWidth:800,innerHeight:600};
  const host=new Script('('+createCompanion.toString()+')').runInNewContext(context)(
    {mount:(_,opts)=>{mounted.push(opts.dark);return player;}},
    {surface,scope:{querySelectorAll:()=>[]},editor:{closest:()=>surface,addEventListener(){},removeEventListener(){}},visible:()=>true,reduced:false}
  );
  assert.deepEqual(mounted,[false]);
  assert.deepEqual(themes,[]);
  rootEl.dataset.theme='dark';
  host.sync(false);
  assert.deepEqual(themes,[true]);
  rootEl.dataset.theme='light';
  host.sync(false);
  assert.deepEqual(themes,[true,false]);
  host.destroy();
});

test('host wires passive gaze follow and idle wake without reading drafts or leaking listeners',()=>{
  const events=[],follows=[],timers=[];
  let wakes=0,now=20000,nextId=1;
  const makeBus=()=>{
    const map=new Map();
    return {
      map,
      addEventListener(type,fn){if(!map.has(type))map.set(type,new Set());map.get(type).add(fn);},
      removeEventListener(type,fn){map.get(type)?.delete(fn);},
      emit(type,e={}){for(const fn of [...(map.get(type)??[])])fn(e);},
      count(){return [...map.values()].reduce((n,s)=>n+s.size,0);}
    };
  };
  const docBus=makeBus(),rootBus=makeBus(),winBus=makeBus(),editorBus=makeBus();
  const layer={isConnected:true,style:{},setAttribute(){},remove(){},attachShadow(){return {append(){}}}};
  const surface={isConnected:true,getBoundingClientRect:()=>({width:400,left:100.3,right:500.3,top:400.4}),contains:()=>true};
  const editor={
    closest:()=>surface,
    addEventListener:editorBus.addEventListener,
    removeEventListener:editorBus.removeEventListener,
    get textContent(){throw Error('must not read draft text');},
    get innerText(){throw Error('must not read draft text');}
  };
  const player={
    send:e=>events.push(e),
    follow:(x,y)=>follows.push(x===null?null:[Number(x.toFixed(3)),Number(y.toFixed(3))]),
    wake:()=>{wakes++;return true;},
    ready:Promise.resolve(true),destroy(){},reduce(){},pause(){}
  };
  const setTimer=(fn,ms)=>{const id=nextId++;timers.push({id,at:now+ms,fn,live:true});return id;};
  const clearTimer=id=>{const t=timers.find(x=>x.id===id);if(t)t.live=false;};
  const advance=ms=>{now+=ms;for(const t of timers)if(t.live&&t.at<=now){t.live=false;t.fn();}};
  const FakeDate=class extends Date { static now(){return now;} };
  const doc={
    createElement:()=>layer,body:{append(){}},hidden:false,
    documentElement:rootBus,
    addEventListener:docBus.addEventListener,removeEventListener:docBus.removeEventListener
  };
  const context={document:doc,window:winBus,devicePixelRatio:1.25,innerWidth:800,innerHeight:600,
    setTimeout:setTimer,clearTimeout:clearTimer,Date:FakeDate};
  const scope={querySelectorAll:()=>[]};
  const host=new Script('('+createCompanion.toString()+')').runInNewContext(context)(
    {mount:()=>player},{surface,scope,editor,visible:()=>true,reduced:false}
  );
  // At DPR 1.25, left/top snap to exact physical device pixels (0.8px grid).
  assert.equal(layer.style.left,'100px');
  assert.equal(layer.style.top,'400.8px');
  assert.equal(docBus.count()+rootBus.count()+winBus.count()+editorBus.count(),5);

  // Near composer pointer move triggers bounded follow; idle releases after 2.2s.
  docBus.emit('pointermove',{clientX:320,clientY:420});
  assert.equal(follows.length,1);
  assert(Array.isArray(follows[0]) && follows[0][0]<0 && follows[0][1]>0);
  assert(Math.abs(follows[0][0])<=0.82 && Math.abs(follows[0][1])<=0.68);
  // Throttled within 32ms
  advance(10);
  docBus.emit('pointermove',{clientX:330,clientY:420});
  assert.equal(follows.length,1);
  // Auto-release after idle
  advance(2300);
  assert.equal(follows.at(-1),null);

  // Far away pointer does not activate follow.
  advance(50);
  docBus.emit('pointermove',{clientX:10,clientY:10});
  assert.equal(follows.at(-1),null);

  // Active typing suppresses gaze follow immediately; think allows follow again.
  advance(50);
  docBus.emit('pointermove',{clientX:360,clientY:410});
  assert(Array.isArray(follows.at(-1)));
  host.report({turn:1,mode:'type'},false);
  assert.equal(follows.at(-1),null);
  advance(50);
  docBus.emit('pointermove',{clientX:360,clientY:410});
  assert.equal(follows.at(-1),null);

  // Idle wake fires on focusin/input in daily or after turn closes, with cooldown, never during active turn.
  editorBus.emit('focusin');
  assert.equal(wakes,0);
  host.report({turn:1,mode:'stop'},false);
  editorBus.emit('focusin');
  assert.equal(wakes,1);
  editorBus.emit('input');
  assert.equal(wakes,1); // 1.5s cooldown
  advance(1600);
  editorBus.emit('input');
  assert.equal(wakes,2);

  // Reduced motion suppresses both gaze and wake.
  host.sync(true);
  advance(1600);
  docBus.emit('pointermove',{clientX:360,clientY:410});
  editorBus.emit('focusin');
  assert.equal(follows.at(-1),null);
  assert.equal(wakes,2);

  // Destroy cleans up every listener and pending timer.
  host.destroy();
  assert.equal(docBus.count()+rootBus.count()+winBus.count()+editorBus.count(),0);
  assert.equal(timers.filter(t=>t.live).length,0);
});

test('host detects gentle head-pat rubs in idle with cooldown and rejects pass-through or busy states',()=>{
  const docListeners=new Map();
  let now=50000,pets=0,petAccept=true,request=null;
  const doc={
    createElement:()=>({isConnected:true,style:{},setAttribute(){},remove(){},attachShadow(){return {append(){}}}}),
    body:{append(){}},hidden:false,
    documentElement:{addEventListener(){},removeEventListener(){}},
    addEventListener(type,fn){docListeners.set(type,fn);},
    removeEventListener(type){docListeners.delete(type);}
  };
  const surface={isConnected:true,getBoundingClientRect:()=>({width:400,left:100,right:500,top:400}),contains:()=>true};
  const editor={closest:()=>surface,addEventListener(){},removeEventListener(){}};
  const scope={querySelectorAll:q=>q.startsWith('[data-turn') || !request?[]:
    [{closest:()=>null,matches:()=>false,hasAttribute:()=>request==='approval'}]};
  const player={
    send(){},follow(){},
    pet:()=>{if (!petAccept) return false; pets++; return true;},
    ready:Promise.resolve(true),destroy(){},reduce(){},pause(){}
  };
  const FakeDate=class extends Date { static now(){return now;} };
  const context={document:doc,window:{addEventListener(){},removeEventListener(){}},devicePixelRatio:1,
    innerWidth:800,innerHeight:600,setTimeout:()=>1,clearTimeout(){},Date:FakeDate};
  const host=new Script('('+createCompanion.toString()+')').runInNewContext(context)(
    {mount:()=>player},{surface,scope,editor,visible:()=>true,reduced:false}
  );
  const move=(x,y,dt=60)=>{now+=dt;docListeners.get('pointermove')?.({clientX:x,clientY:y});};
  // side=96, cx=440, cy=359.68 -> head crown y around 330.
  const rub=(y=330,step=60)=>{
    move(420,y,step);move(446,y,step);move(420,y,step);move(446,y,step);move(420,y,step);
  };
  // Rubbing outside head zone never triggers pat.
  rub(420,60);
  assert.equal(pets,0);
  // Fast pass-through across head never triggers pat.
  move(404,330,60);move(478,330,35);move(404,330,35);move(478,330,35);
  assert.equal(pets,0);
  // Gentle back-and-forth rub triggers once in daily idle.
  now+=800;
  rub(330,60);
  assert.equal(pets,1);
  // Suppressed during 6s cooldown.
  now+=2000;
  rub(330,60);
  assert.equal(pets,1);
  // Allowed again after cooldown expires; rejected pet() (e.g. asleep) does not consume cooldown.
  now+=4200;
  petAccept=false;
  rub(330,60);
  assert.equal(pets,1);
  petAccept=true;
  now+=800;
  rub(330,60);
  assert.equal(pets,2);
  // Busy working, approval waiting, and reduced motion all suppress head-pat.
  now+=7000;
  host.report({turn:1,mode:'type'},false);
  rub(330,60);
  assert.equal(pets,2);
  request='approval';
  host.sync(false);
  now+=800;
  rub(330,60);
  assert.equal(pets,2);
  request=null;
  host.report({turn:1,mode:'stop'},false);
  host.sync(true);
  now+=800;
  rub(330,60);
  assert.equal(pets,2);
  host.destroy();
});

test('host never replays history or an interrupted outcome and keeps prompts ahead of work',t=>{
  const events=[],layer={isConnected:true,style:{},setAttribute(){},remove(){},attachShadow(){return {append(){}}}};
  const surface={isConnected:true,getBoundingClientRect:()=>({width:400,left:30,right:430,top:300}),contains:()=>true};
  const player={send:e=>events.push(e),ready:Promise.resolve(true),destroy(){},reduce(){}};
  let request;
  const scope={querySelectorAll:q=>q.startsWith('[data-turn') || !request?[]:
    [{closest:()=>null,matches:()=>false,hasAttribute:()=>request==='approval'}]};
  const env={surface,scope,editor:{closest:()=>surface},visible:()=>true};
  const context={document:{createElement:()=>layer,body:{append(){}}},innerWidth:640,innerHeight:480};
  const host=new Script('('+createCompanion.toString()+')').runInNewContext(context)({mount:()=>player},env);
  t.after(()=>host.destroy());
  const step=(turn,mode)=>host.report({turn,mode});
  step(1,'success');
  step(2,'type');
  request='approval';
  host.sync();
  step(2,'read');
  request='question';
  host.sync();
  step(2,'failure');
  request=null;
  host.sync();
  step(3,'think');
  step(2,'success');
  step(3,'failure');
  step(3,'failure');
  step(4,'type');
  host.freeze();
  step(4,'success');
  step(5,'wait');
  step(5,'success');
  assert.deepEqual(events.map(e=>e.kind),['select','stop','select','type','approval','question','stop',
    'select','think','failure','select','type','stop','select','wait','success']);
  assert.equal(events.filter(e=>e.terminal===true).length,2);
  assert(events.every((e,i)=>!i || e.epoch>events[i-1].epoch || e.seq>events[i-1].seq));
});
