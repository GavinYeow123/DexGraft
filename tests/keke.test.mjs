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
  for(const [type,mode] of [['FileChange','type'],['WebSearch','read'],['McpToolCall','wait']]){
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
  assert.equal(createHash('sha256').update(player).digest('hex'),'354d1021022708cf62c6be4225227746bbf75adacaef9ac08c5cc59a6cb1f05e');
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
  assert(await w.companion(p,{turn:'PRIVATE',mode:'PRIVATE'}));
  assert(!expression.includes('PRIVATE'));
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
