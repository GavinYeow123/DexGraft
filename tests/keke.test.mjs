import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,rm,readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Script} from 'node:vm';
import {gzipSync,gunzipSync} from 'node:zlib';
import {Ledger} from '../src/telemetry.mjs';
import {projectLine} from '../src/rollout.mjs';
import {defaults,saveSettings,readSettings,checkedSettings} from '../src/settings.mjs';
import {companionSource,companionPlate,IsolatedWidget,readWidget} from '../src/bridge.mjs';
import {unpackEntries,maxPackage} from '../src/update-package.mjs';
import createCompanion from '../src/keke-host.mjs';
import {VERSION,PRODUCT_VERSION} from '../src/settings.mjs';
import {originalPlates,extraPlate,deliveryPlates,plateFile,plateName,coreName,checkPlate,dailyHeights} from '../src/keke-assets.mjs';
import {splitKeke,artDescriptor} from '../scripts/publish.mjs';
import {releaseDocuments} from '../scripts/distribution-docs.mjs';
import {fileURLToPath} from 'node:url';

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
  for(const [type,mode] of [['FileChange','edit'],['CommandExecution','run'],['AgentMessage','type'],['WebSearch','search'],['McpToolCall','search']]){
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
  assert.equal(defaults.kekeSize,'standard');
  for(const key of ['keke','kekeReduced']) assert.throws(()=>checkedSettings({[key]:1}));
  for(const bad of [1,'huge','medium',null]) assert.throws(()=>checkedSettings({kekeSize:bad}));
  await saveSettings(dir,{...defaults,keke:false,kekeReduced:true,kekeSize:'large'});
  assert.equal(JSON.parse(await readFile(join(dir,'ux-options.json'),'utf8')).kekeSize,'large');
  const prior={...defaults,position:'left'};
  delete prior.keke;
  delete prior.kekeReduced;
  delete prior.kekeSize;
  await saveSettings(dir,prior);
  assert.deepEqual((await readSettings(dir)).settings,{...prior,keke:false,kekeReduced:true,kekeSize:'large'});
  await saveSettings(dir,{...defaults,kekeSize:'small'});
  assert.equal((await readSettings(dir)).settings.kekeSize,'small');
  await saveSettings(dir,defaults);
  assert(!(await readdir(dir)).includes('ux-options.json'));
});
test('exact S05 player and lossless plates, outside startup and within update limits',async()=>{
  const src=await companionSource();
  new Script(src);
  const player=src.slice(src.indexOf('(function(root){'),src.indexOf('\nreturn globalThis.Keke5;'));
  assert.equal(createHash('sha256').update(player).digest('hex'),'f928437289d1a80b36dbef5b76cc5a057e913466d84153c1d7cb227cf6b039bd');
  // Deferred bootstrap omits outcome & ext plates (~50% lighter first-frame payload) and hydrates them separately.
  const boot=await companionSource({deferPlates:true});
  new Script(boot);
  assert(boot.length<src.length*0.62);
  assert(!boot.includes('__KEKE_'));
  assert.deepEqual(deliveryPlates,['success','failure','ext','extra-read','extra-notes','extra-sip','extra-list',
    'extra-yawn','extra-sleep','extra-peek']);
  assert.deepEqual(dailyHeights,{'extra-yawn':1536,'extra-sleep':1536,'extra-peek':1536});
  for(const key of deliveryPlates.filter(extraPlate)){
    const encoded=await companionPlate(key);
    assert(!src.includes(encoded)&&!boot.includes(encoded),'no extra atlas on the initial or legacy path');
    const image=Buffer.from(encoded,'base64');
    assert.equal(createHash('sha256').update(image).digest('hex'),{
      'extra-list':'1b26df4386e934901734ff3b54d3fc75fd31049c10bc88eb39c02431a43746bb',
      'extra-notes':'629286eb7cf33a1a8234957f9dcb787a130ad74e60ccfb084146343a196f1965',
      'extra-read':'63770af0d88a5bc58e4a206ccb82e39575edb9d11af9294e5e6fd58a844918f0',
      'extra-sip':'d4e882183c4d108ce23dfdcb1916f0fad5844426ae6820e55fc726a9436a6e3c',
      'extra-yawn':'1037f0da7f2410ed813ec1149ca53f69f433d68f5fc7fd9f8e83ff898d901450',
      'extra-sleep':'5788a9f21fcbf6c6468dc6a07736422ba4820203da75d9bfbc67c06ecd719d55',
      'extra-peek':'f4fd3828e80c9a3f52785b5d507b25277ada874e3a308e8e4973bcdc0bafd8c5'
    }[key]);
    const header=image.readUInt32LE(21);
    assert.equal((header&16383)+1,1280);
    assert.equal(((header>>>14)&16383)+1,{'extra-read':1190,'extra-notes':980,'extra-sip':640,'extra-list':980,...dailyHeights}[key]);
  }
  const winPlate=await companionPlate('success');
  const failPlate=await companionPlate('failure');
  const extPlate=await companionPlate('ext');
  assert(winPlate.startsWith('UklGR') && failPlate.startsWith('UklGR') && extPlate.startsWith('UklGR'));
  assert(!boot.includes(winPlate) && !boot.includes(failPlate) && !boot.includes(extPlate));
  await assert.rejects(()=>companionPlate('art'),/KEKE_ASSETS/);
  await assert.rejects(()=>companionPlate('PRIVATE'),/KEKE_ASSETS/);
  assert.doesNotMatch(await readWidget(),/data:image\/webp;base64/);
  const base=new URL('../src/',import.meta.url), modules=new Map();
  for(const file of await readdir(base)){
    if(!file.startsWith('keke-')||!file.endsWith('.mjs')) continue;
    if(extraPlate(file.slice(5,-4))){
      assert(deliveryPlates.includes(file.slice(5,-4)));
      continue;
    }
    modules.set(file,await readFile(new URL(file,base)));
  }
  const used=(...keys)=>keys.reduce((n,k)=>n+modules.get('keke-'+k+'.mjs').toString().length,0);
  const code=used('player','host'),initial=used('art','skin'),all=initial+used('success','failure','ext');
  assert(code<=240*1024 && initial<=3400000 && all<=6400000);
  // Exercise the unchanged V1 reader and artwork split on a bounded fixture.
  // The complete V2 source tree is measured in package-capacity.test.mjs.
  const historical=['success','failure','ext','extra-read','extra-notes','extra-sip','extra-list',
    'extra-yawn','extra-sleep','extra-peek'];
  const entries=[['src/runner.mjs',Buffer.from('export default 1;').toString('base64')],
    ['src/settings.mjs',Buffer.from("export const VERSION = '"+VERSION+"';").toString('base64')],
    ...originalPlates.map(id=>['src/'+plateFile(id),modules.get(plateFile(id)).toString('base64')])];
  assert.equal(unpackEntries(entries,VERSION).size,entries.length);
  assert(gzipSync(JSON.stringify(entries)).length<maxPackage);
  const {comments}=await releaseDocuments(fileURLToPath(new URL('../',import.meta.url)));
  entries.sort(([a],[b])=>a<b?-1:a>b?1:0);
  entries.push(['src/distribution-notices.mjs',comments.toString('base64')]);
  const unpacked=unpackEntries(entries,VERSION);
  const raw=JSON.stringify(entries),zip=gzipSync(raw,{level:9});
  assert(Buffer.byteLength(raw)<=16*1024*1024 && zip.length<=maxPackage);
  const split=await splitKeke(zip),index=artDescriptor(split,historical);
  assert.deepEqual(index.plates.map(p=>p.id),historical);
  const core=split.get(coreName(PRODUCT_VERSION));
  const slim=unpackEntries(JSON.parse(gunzipSync(core)),VERSION);
  assert.equal(slim.size,unpacked.size-originalPlates.length);
  for(const key of deliveryPlates){
    assert(!slim.has('src/'+plateFile(key)));
    assert.equal(split.get(plateName(PRODUCT_VERSION,key)).toString('base64'),await companionPlate(key));
  }
  for(const [key,data] of slim)assert(data.equals(unpacked.get(key)));
  const factory=new Script(boot).runInNewContext({});
  assert.deepEqual([...factory.plates],deliveryPlates);
  assert.equal(factory.hydrate('extra-unknown','UklGR'),false);
  for(const key of deliveryPlates.filter(extraPlate))assert(!unpacked.has('src/'+plateFile(key)));
  assert(index.plates.length<=12 && index.plates.reduce((n,p)=>n+p.bytes,0)<=12*1024*1024);
  console.log('Keke headroom (UTF-16 units for scripts/plates, bytes for V1 fixture only)',
    {scripts:240*1024-code,initial:3400000-initial,plates:6400000-all,adapter:maxPackage-zip.length,
      legacyBytes:zip.length,coreBytes:core.length,imageBytes:index.plates.reduce((n,a)=>n+a.bytes,0)});
});
test('daily atlases reject either wrong dimension even within the generic WebP budget',async()=>{
  for(const id of ['extra-yawn','extra-sleep','extra-peek']){
    const image=Buffer.from(await companionPlate(id),'base64');
    const header=image.readUInt32LE(21);
    for(const delta of [1,1<<14]){
      const resized=Buffer.from(image);
      resized.writeUInt32LE(header-delta,21);
      assert.throws(()=>checkPlate(id,resized),/UPDATE_ARCHIVE/);
    }
    assert.throws(()=>checkPlate('extra-read',image),/UPDATE_ARCHIVE/);
  }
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
  for(const mode of ['notes','check']){
    assert(await w.companion(p,{turn:2,mode,text:'PRIVATE'}));
    assert(expression.includes(JSON.stringify({turn:2,mode}))&&!expression.includes('PRIVATE'));
    assert(await w.companion(p,{turn:2,mode:'read',burst:mode}));
    assert(expression.includes(JSON.stringify({turn:2,mode:'read',burst:mode})));
  }
  assert(await w.companion(p,{turn:2,mode:'search'}));
  assert(expression.includes('{"turn":2,"mode":"search"}'));
  assert(await w.companion(p,{turn:2,mode:'read',burst:true}));
  assert(expression.includes('{"turn":2,"mode":"read","burst":true}'));
  assert(await w.companion(p,{turn:2,mode:'read',burst:'edit'}));
  assert(expression.includes('{"turn":2,"mode":"read","burst":"edit"}'));
  assert(await w.companion(p,{turn:2,mode:'read',burst:'run'}));
  assert(expression.includes('{"turn":2,"mode":"read","burst":"run"}'));
  assert(await w.companion(p,{turn:2,mode:'read',burst:'PRIVATE'}));
  assert(!expression.includes('PRIVATE'));
  assert(expression.includes('{"turn":2,"mode":"read"}'));
  assert(await w.companion(p,{turn:2,mode:'success',heavy:true}));
  assert(expression.includes('{"turn":2,"mode":"success","heavy":true}'));
  assert(await w.companion(p,{turn:2,mode:'success',finish:4}));
  assert(expression.includes('{"turn":2,"mode":"success","finish":4}'));
  for(const x of [{mode:'success',finish:'PRIVATE'},{mode:'read',finish:4},{mode:'success',finish:99}]){
    assert(await w.companion(p,{turn:2,...x}));
    assert(!expression.includes('finish')&&!expression.includes('PRIVATE'));
  }
  assert(await w.companion(p,{turn:2,mode:'think',heavy:true}));
  assert(expression.includes('{"turn":2,"mode":"think"}'));
  assert(await w.companion(p,{turn:2,mode:'success',heavy:'PRIVATE'}));
  assert(!expression.includes('PRIVATE'));
  assert(expression.includes('{"turn":2,"mode":"success"}'));
  assert(await w.companion(p,{turn:2,mode:'run',compact:true}));
  assert(expression.includes('{"turn":2,"mode":"run","compact":true}'));
  assert(await w.companion(p,{turn:2,mode:'success',compact:true}));
  assert(expression.includes('{"turn":2,"mode":"success"}'));
  assert(await w.companion(p,{turn:2,mode:'think',compact:'PRIVATE'}));
  assert(!expression.includes('PRIVATE'));
  assert(expression.includes('{"turn":2,"mode":"think"}'));
  assert(await w.companion(p,{turn:2,mode:'read',pressure:'warn',agents:1}));
  assert(expression.includes('{"turn":2,"mode":"read","pressure":"warn","agents":1}'));
  assert(await w.companion(p,{turn:2,mode:'think',pressure:'critical',agents:2}));
  assert(expression.includes('{"turn":2,"mode":"think","pressure":"critical","agents":2}'));
  assert(await w.companion(p,{turn:2,mode:'read',pressure:'PRIVATE',agents:99}));
  assert(!expression.includes('PRIVATE'));
  assert(expression.includes('{"turn":2,"mode":"read"}'));
  assert(await w.companion(p,{turn:'PRIVATE',mode:'PRIVATE'}));
  assert(!expression.includes('PRIVATE'));
  // Blank/new Codex main composer (id: null) admits idle daily only, rejecting active/burst/heavy/compact/pressure/agents states.
  const blank={...p,id:null};
  assert(await w.companion(blank,{turn:0,mode:'daily'}));
  assert(expression.includes(',null,{"turn":0,"mode":"daily"},'));
  assert(!await w.companion(blank,{turn:1,mode:'think'}));
  assert(!await w.companion(blank,{turn:0,mode:'daily',burst:true}));
  assert(!await w.companion(blank,{turn:0,mode:'daily',burst:'run'}));
  assert(!await w.companion(blank,{turn:0,mode:'daily',heavy:true}));
  assert(!await w.companion(blank,{turn:0,mode:'daily',compact:true}));
  assert(!await w.companion(blank,{turn:0,mode:'daily',pressure:'critical'}));
  assert(!await w.companion(blank,{turn:0,mode:'daily',agents:1}));
  assert(!await w.companion({...p,id:'bad-id'},{turn:0,mode:'daily'}));
  // Deferred outcome plate hydration checks policy, generation and allowlisted names.
  assert(await w.companionPlate(p,'success'));
  assert(expression.includes('companionPlate?.(1,"success","UklGR'));
  assert(await w.companionPlate(p,'failure'));
  assert(expression.includes('companionPlate?.(1,"failure","UklGR'));
  assert(!await w.companionPlate({...p,generation:0},'success'));
  assert(!await w.companionPlate(p,'art'));
  assert(!await w.companionPlate(p,'PRIVATE'));
  assert(!expression.includes('PRIVATE'));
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
  assert.deepEqual(event('mcp_tool_call_begin',{call_id:'mcp-1'}),{turn:1,mode:'search'});
  assert.deepEqual(event('mcp_tool_call_end',{call_id:'mcp-1'}),{turn:1,mode:'read'});
  assert.deepEqual(l.companionDelivery(false),{turn:1,mode:'read'});
  assert.deepEqual(event('patch_apply_begin',{call_id:'pa-1'}),{turn:1,mode:'edit'});
  assert.deepEqual(event('patch_apply_end',{call_id:'pa-1'}),{turn:1,mode:'read'});
  assert.deepEqual(event('web_search_begin',{call_id:'ws-1'}),{turn:1,mode:'search'});
  assert.deepEqual(event('web_search_end',{call_id:'ws-1'}),{turn:1,mode:'read'});

  // Overlapping concurrent items: command + file edit + MCP tool, plus Reasoning non-clobbering.
  assert.deepEqual(event('item_started',{thread_id:id,item:{type:'command_execution',id:'cmd-a'}}),{turn:1,mode:'run'});
  assert.deepEqual(event('item_started',{thread_id:id,item:{type:'McpToolCall',id:'mcp-a'}}),{turn:1,mode:'run'});
  assert.deepEqual(event('item_started',{thread_id:id,item:{type:'FileChange',id:'fc-a'}}),{turn:1,mode:'edit'});
  assert.deepEqual(event('item_started',{thread_id:id,item:{type:'Reasoning',id:'r2'}}),{turn:1,mode:'edit'});
  assert.deepEqual(event('item_completed',{thread_id:id,item:{type:'FileChange',id:'fc-a'}}),{turn:1,mode:'run'});
  assert.deepEqual(event('item_completed',{thread_id:id,item:{type:'command_execution',id:'cmd-a'}}),{turn:1,mode:'search'});
  assert.deepEqual(event('item_completed',{thread_id:id,item:{type:'McpToolCall',id:'mcp-a'}}),{turn:1,mode:'read'});

  // Unscoped item_started remains conservative (requires thread_id and turn_id).
  assert.deepEqual(event('agent_reasoning'),{turn:1,mode:'think'});
  assert.deepEqual(event('item_started',{item:{type:'CommandExecution',id:'unscoped-1'}}),{turn:1,mode:'think'});
  assert.deepEqual(row('event_msg',{type:'item_started',thread_id:id,item:{type:'CommandExecution',id:'unscoped-2'}}),{turn:1,mode:'think'});

  // Oversized (>1 MiB) unreadable function_call_output clears dangling open call cleanly.
  assert.deepEqual(row('response_item',{type:'function_call',call_id:'huge-1'}),{turn:1,mode:'run'});
  l.unreadable('{"timestamp":"2026-12-24T00:01:00.000Z","type":"response_item","payload":{"type":"function_call_output"', 'response_item');
  assert.deepEqual(l.companionView(),{turn:1,mode:'read'});

  // Terminal clears active state and never emits burst; multi-step turn sets heavy:true.
  assert.deepEqual(event('task_complete'),{turn:1,mode:'success',heavy:true});
  assert.equal(l.companionActive(),false);
  assert.deepEqual(l.companionDelivery(false),{turn:1,mode:'success',heavy:true});
});

test('six soft gestures stay on the original rig, settle and never displace a limb',async()=>{
  const source=await readFile(new URL('../src/keke-player.mjs',import.meta.url),'utf8');
  const section=(from,to)=>{
    const a=source.indexOf(from),b=source.indexOf(to,a+1);
    assert(a>=0&&b>a);
    return source.slice(a,b);
  };
  const score=new Script([
    section('const {sin,cos,PI','const vec='),
    section('const bend=','function curve('),
    section('function wink(','function cue(p,side)'),
    section('const bell=(t,a,b,c,d)','function prepare('),
    'expressions'
  ].join('\n')).runInNewContext({});
  assert.doesNotMatch(source,/reachLayer|pointTo\(part|p\.(?:reach|spin|duck|slip|peekX)\b/);
  for(const motion of ['look','circle','tuft','shy','doze','glint']){
    let peak=0;
    for(let frame=0;frame<=240;frame++){
      const t=frame/60,search=motion==='glint';
      const p={roll:0,pitch:0,chinX:0,chinY:0,magY:0,smile:0,lids:[0,0]},g=[0,0];
      score(p,g,search?'search':'rest',{age:t,motion,elapsed:t,hello:-1,done:-1,light:-1,variant:0});
      assert.equal(p.chinX,0);
      assert.equal(p.magY,0);
      assert(Math.abs(p.roll)<=.024 && Math.abs(p.pitch)<=.013 && Math.abs(p.chinY)<=5);
      assert(g.every(v=>Math.abs(v)<=.6)&&p.lids.every(v=>v>=0&&v<=1));
      const effect={look:p.roll,circle:Math.abs(g[0]),tuft:Math.abs(p.comb),shy:-p.roll,doze:p.chinY,glint:p.glint}[motion];
      peak=Math.max(peak,effect);
      if(frame===0||frame===240)assert(Math.abs(effect)<.02);
    }
    assert(peak>=({look:.02,circle:.5,tuft:.5,shy:.02,doze:5,glint:1})[motion],motion);
  }
});

test('every keyboard variation survives negative-time spring warmup and enters a finite first frame',async()=>{
  const source=await readFile(new URL('../src/keke-player.mjs',import.meta.url),'utf8');
  // Exercise the real samplers up to model registration. No DOM or drawing context required.
  const start=source.indexOf('function create(canvas5)');
  const stop=source.indexOf('// Each eye has independent canthi',start);
  assert(start>0 && stop>start);
  const canvas={getContext:()=>null};
  const make=new Script('('+source.slice(start,stop)+'return createPlayer;})(canvas)').runInNewContext({
    canvas,Image:class {},document:{createElement:()=>({getContext:()=>null})}
  });
  // A brief live doze only animates the eyes. Deep sleep still sinks onto the sleeves.
  const idle=make('daily',743,true);
  idle.sleep(false,0);
  const {nod,nap}=idle.clip.rest(0);
  assert.equal(idle.clip.rest(nod+4).sink,0);
  assert.equal(idle.clip.rest(nap+6).sink,1);
  for(const key of ['run','edit','type'])for(const seed of [743,840,937]){
    const player=make(key,seed,true);
    for(const t of [-10.5,-5.21,-4,-.001,0,5.2]){
      const p=player.sample(t);
      assert([...p.fingers,...p.gaze,p.chinX,p.chinY].every(Number.isFinite));
    }
    assert(player.frame(0).hair.flat().every(Number.isFinite));
  }
});

test('finish tail is cancellable and keeps explicit grades until the reveal',async()=>{
  const source=await readFile(new URL('../src/keke-player.mjs',import.meta.url),'utf8');
  const start=source.indexOf('(function(root){',source.indexOf('// Offline only.'));
  const end=source.indexOf('const Offline=scope5.Offline;',start);
  assert(start>0 && end>start);
  const api=new Script('const scope5={};'+source.slice(start,end)+';scope5.Offline').runInNewContext();
  const cues=[],desk=api.createDesk((...a)=>cues.push(a));
  const send=(epoch,kind,t,more={})=>desk.send({session:'main',turn:String(epoch),epoch,kind,seq:Math.round(t*100),...more},t);
  for(const epoch of [1,3]){
    const t=epoch*2;
    assert(send(epoch,'select',t));
    assert(send(epoch,'edit',t+.1));
    assert(send(epoch,'success',t+.4,{terminal:true,heavy:true,comeback:true,settle:true,finish:4}));
    assert.equal(desk.tick(t+.6).mode,'edit');
    if(epoch===1){
      assert(send(2,'select',t+.61));
      assert(send(2,'approval',t+.62));
      assert.equal(desk.tick(t+1).mode,'approval');
    }
  }
  assert.equal(desk.tick(7).mode,'cheer_max');
  assert.equal(cues.filter(c=>c[0]==='cheer_max').length,1);
  assert.equal(cues.at(-1)[3].finish,4);
});

test('motion projection is bounded, opt-in and never returns the original identifier or arguments',()=>{
  const row=name=>JSON.stringify({type:'response_item',payload:{type:'function_call',name,arguments:'PRIVATE'}});
  const line=row('mcp__PRIVATE__read_file');
  assert.equal(projectLine(line,'response_item').payload.motion,undefined);
  for(const detailed of [false,true]){
    const project=line=>projectLine(line,'response_item',false,detailed,false,false,false,true);
    assert.equal(project(line).payload.motion,'read');
    assert(!JSON.stringify(project(line)).includes('PRIVATE'));
    assert.equal(project(row('read_'+'x'.repeat(200))).payload.motion,undefined);
  }
});

test('tool identifiers alone select motions, and only activity enums leave the ledger',()=>{
  const {l,row,event}=fixture();
  event('task_started');
  for(const [tool,mode] of [['read_file','read'],['get_page','read'],['search_code','search'],
    ['edit_page','edit'],['exec_command','run'],['wait_agent','wait'],['mystery','search'],
    ['update_plan','notes'],['take_notes','notes'],['test_build','check'],['review_code','check'],
    ['checklist_unknown','search'],['verify','check'],['mcp__private__validate_config','check']]){
    const call_id='c-'+tool;
    const invocation={tool,arguments:{name:'edit_PRIVATE'}};
    assert.deepEqual(event('mcp_tool_call_begin',{call_id,invocation}),{turn:1,mode});
    assert.deepEqual(event('mcp_tool_call_end',{call_id}),{turn:1,mode:'read'});
  }
  assert.deepEqual(row('response_item',{type:'function_call',name:'mcp__local__read_file',call_id:'file',arguments:'PRIVATE'}),{turn:1,mode:'read'});
  assert.deepEqual(event('item_started',{thread_id:id,item:{type:'McpToolCall',id:'item',tool:'append_page'}}),{turn:1,mode:'edit'});
  assert(!JSON.stringify(l.companionDelivery()).includes('PRIVATE'));
});

test('short plan and verification gestures use the live batch only',()=>{
  for(const [name,burst] of [['update_plan','notes'],['mcp__PRIVATE__run_tests','check']]){
    const {l,event,row}=fixture();
    event('task_started');
    row('response_item',{type:'function_call',name,call_id:'1',arguments:'PRIVATE'});
    assert.deepEqual(l.companionView(),{turn:1,mode:burst});
    row('response_item',{type:'function_call_output',call_id:'1',output:'PRIVATE'});
    assert.deepEqual(l.companionDelivery(),{turn:1,mode:'read',burst});
    assert.deepEqual(l.companionDelivery(true),{turn:1,mode:'read'});
    l.ackCompanion();
    assert.deepEqual(l.companionDelivery(),{turn:1,mode:'read'});
  }
});

test('success grade boundaries do not affect legacy heavy, failure or replay',()=>{
  for(const [elapsed,finish] of [[11900,1],[12000,undefined],[119900,undefined],[120000,3],[479900,3],[480000,4]]){
    const {l,event}=fixture();
    event('task_started',{},2);
    event('task_complete',{},2+elapsed/100);
    assert.equal(l.companionDelivery().finish,finish);
    assert.equal(l.companionDelivery(true).finish,undefined);
    assert.equal(!!l.companionView().heavy,elapsed>=30000);
  }
  const {l,event}=fixture();
  event('task_started');
  for(let i=0;i<16;i++)event('exec_command_begin',{call_id:'step'+i});
  event('task_complete');
  assert.equal(l.companionDelivery().finish,3);
});

test('turn weight marks multi-step or >=30s terminals as heavy and compaction emits non-blocking live beat',()=>{
  const l=new Ledger(id,{companion:true,speed:false});
  let ms=1770000000000;
  const ingest=(type,payload,delta=100)=>{
    ms+=delta;
    l.ingest(JSON.stringify({timestamp:new Date(ms).toISOString(),type,payload}));
    return l.companionDelivery(false);
  };
  ingest('session_meta',{id});
  // Turn 1: short Q&A (0 work steps, <30s) -> light success (no heavy flag).
  assert.deepEqual(ingest('event_msg',{type:'task_started',turn_id:'t1'}),{turn:1,mode:'think'});
  assert.deepEqual(ingest('event_msg',{type:'task_complete',turn_id:'t1'},2000),{turn:1,mode:'success',finish:1});
  assert.deepEqual(l.companionView(),{turn:1,mode:'success'});

  // Turn 2: long turn (>=30s) -> heavy success.
  assert.deepEqual(ingest('event_msg',{type:'task_started',turn_id:'t2'},500),{turn:2,mode:'think'});
  assert.deepEqual(ingest('event_msg',{type:'task_complete',turn_id:'t2'},31000),{turn:2,mode:'success',heavy:true});

  // Turn 3: long failed turn -> heavy failure.
  assert.deepEqual(ingest('event_msg',{type:'turn_started',turn_id:'t3'},500),{turn:3,mode:'think'});
  assert.deepEqual(ingest('event_msg',{type:'turn_complete',turn_id:'t3',status:'failed'},32000),{turn:3,mode:'failure',heavy:true});

  // Turn 4: interrupted long turn stays neutral stop (no heavy flag).
  assert.deepEqual(ingest('event_msg',{type:'turn_started',turn_id:'t4'},500),{turn:4,mode:'think'});
  assert.deepEqual(ingest('event_msg',{type:'turn_aborted',turn_id:'t4'},35000),{turn:4,mode:'stop'});

  // Turn 5: fast multi-step (>=3 distinct work steps) + non-blocking compaction beat.
  assert.deepEqual(ingest('event_msg',{type:'task_started',turn_id:'t5'},500),{turn:5,mode:'think'});
  assert.deepEqual(ingest('event_msg',{type:'exec_command_begin',turn_id:'t5',call_id:'c1'},200),{turn:5,mode:'run'});
  // Compaction during active command keeps mode:'run' and adds compact:true on live delivery only.
  assert.deepEqual(ingest('event_msg',{type:'item_completed',thread_id:id,turn_id:'t5',item:{type:'ContextCompaction',id:'cmp-1'}},300),
    {turn:5,mode:'run',compact:true});
  assert.deepEqual(l.companionDelivery(true),{turn:5,mode:'run'});
  l.ackCompanion();
  assert.deepEqual(l.companionDelivery(false),{turn:5,mode:'run'});
  // Back-to-back compacted checkpoint within 2.5s is deduplicated; foreign thread/turn ignored.
  assert.deepEqual(ingest('compacted',{turn_id:'t5',compaction_response_id:'r-1'},400),{turn:5,mode:'run'});
  assert.deepEqual(ingest('event_msg',{type:'item_completed',thread_id:foreign,turn_id:'t5',item:{type:'ContextCompaction',id:'cmp-f'}},3000),{turn:5,mode:'run'});
  // Subsequent real compacted checkpoint after cooldown triggers compact:true again.
  assert.deepEqual(ingest('compacted',{turn_id:'t5',compaction_response_id:'r-2'},3000),{turn:5,mode:'run',compact:true});
  l.ackCompanion();
  ingest('event_msg',{type:'exec_command_end',turn_id:'t5',call_id:'c1'},200);
  ingest('event_msg',{type:'patch_apply_begin',turn_id:'t5',call_id:'c2'},200);
  ingest('event_msg',{type:'patch_apply_end',turn_id:'t5',call_id:'c2'},200);
  ingest('event_msg',{type:'web_search_begin',turn_id:'t5',call_id:'c3'},200);
  ingest('event_msg',{type:'web_search_end',turn_id:'t5',call_id:'c3'},200);
  assert.deepEqual(ingest('event_msg',{type:'task_complete',turn_id:'t5'},200),{turn:5,mode:'success',heavy:true});
  // Compaction after turn closed never emits compact:true.
  assert.deepEqual(ingest('compacted',{turn_id:'t5',compaction_response_id:'r-3'},4000),{turn:5,mode:'success',heavy:true});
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

  // A plan/check may start and finish inside one poll. The corresponding
  // short gesture must yield immediately when the user is needed.
  for(const [burst,hold] of [['notes',2200],['check',2700]]){
    events.length=0;
    host.report({turn:2,mode:'read',burst},false);
    advance(hold-20);
    assert.deepEqual(events.map(e=>e.kind),[burst]);
    request='question';host.sync();
    assert.equal(events.at(-1).kind,'question');
    request=null;host.sync();advance(100);
    assert.equal(events.at(-1).kind,'resume');
  }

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

test('host forwards kekeSize tier changes and falls back safely to standard',()=>{
  const mounted=[],sizes=[];
  const doc={
    createElement:()=>({isConnected:true,style:{},setAttribute(){},remove(){},attachShadow(){return {append(){}}}}),
    body:{append(){},classList:{contains:()=>false}},hidden:false,
    documentElement:{dataset:{theme:'light'},classList:{contains:()=>false},addEventListener(){},removeEventListener(){}},
    addEventListener(){},removeEventListener(){}
  };
  const surface={isConnected:true,getBoundingClientRect:()=>({width:520,left:40,right:560,top:400}),contains:()=>true};
  const player={send(){},size:v=>sizes.push(v),ready:Promise.resolve(true),destroy(){},reduce(){},pause(){}};
  const context={document:doc,window:{addEventListener(){},removeEventListener(){}},innerWidth:800,innerHeight:600};
  const host=new Script('('+createCompanion.toString()+')').runInNewContext(context)(
    {mount:(_,opts)=>{mounted.push(opts.size);return player;}},
    {surface,scope:{querySelectorAll:()=>[]},editor:{closest:()=>surface,addEventListener(){},removeEventListener(){}},visible:()=>true,reduced:false,size:'large'}
  );
  assert.deepEqual(mounted,['large']);
  host.sync(false,'small');
  host.sync(false,'small');
  host.sync(false,'unknown');
  assert.deepEqual(sizes,['small','standard']);
  host.destroy();
});

test('host forwards heavy terminal gradient and non-blocking compaction micro-beat',()=>{
  const events=[];
  let compacts=0,request=null;
  const layer={isConnected:true,style:{},setAttribute(){},remove(){},attachShadow(){return {append(){}}}};
  const surface={isConnected:true,getBoundingClientRect:()=>({width:400,left:100,right:500,top:400}),contains:()=>true};
  const scope={querySelectorAll:q=>q.startsWith('[data-turn') || !request?[]:
    [{closest:()=>null,matches:()=>false,hasAttribute:()=>request==='approval'}]};
  const player={
    send:e=>events.push(e),
    compact:()=>{compacts++;return true;},
    ready:Promise.resolve(true),destroy(){},reduce(){},pause(){}
  };
  const doc={createElement:()=>layer,body:{append(){}},hidden:false,
    documentElement:{addEventListener(){},removeEventListener(){}},
    addEventListener(){},removeEventListener(){}};
  const context={document:doc,window:{addEventListener(){},removeEventListener(){}},innerWidth:800,innerHeight:600};
  const host=new Script('('+createCompanion.toString()+')').runInNewContext(context)(
    {mount:()=>player},{surface,scope,editor:{closest:()=>surface,addEventListener(){},removeEventListener(){}},visible:()=>true,reduced:false}
  );
  // Compaction during reset never fires; live compaction during active run fires without changing mode.
  host.report({turn:1,mode:'run',compact:true},true);
  assert.equal(compacts,0);
  host.report({turn:1,mode:'run',compact:true},false);
  assert.equal(compacts,1);
  assert.equal(events.at(-1).kind,'run');
  // Approval waiting suppresses compaction beat; reduced motion suppresses it too.
  request='approval';
  host.report({turn:1,mode:'run',compact:true},false);
  assert.equal(compacts,1);
  request=null;
  host.sync(true);
  host.report({turn:1,mode:'think',compact:true},false);
  assert.equal(compacts,1);
  host.sync(false);
  // Heavy success vs light failure pass boolean heavy flag on terminal event.
  host.report({turn:1,mode:'success',heavy:true},false);
  assert.equal(events.at(-1).kind,'success');
  assert.equal(events.at(-1).terminal,true);
  assert.equal(events.at(-1).heavy,true);
  host.report({turn:2,mode:'think'},false);
  host.report({turn:2,mode:'failure'},false);
  assert.equal(events.at(-1).kind,'failure');
  assert.equal(events.at(-1).terminal,true);
  assert.equal(events.at(-1).heavy,false);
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
  let blocked=false;
  const player={send:e=>events.push(e),blockRest:v=>{blocked=v;},neededPlate:()=>blocked?null:'extra-sleep',ready:Promise.resolve(true),destroy(){},reduce(){}};
  let request;
  const scope={querySelectorAll:q=>q.startsWith('[data-turn') || !request?[]:
    [{closest:()=>null,matches:()=>false,hasAttribute:()=>request==='approval'}]};
  const env={surface,scope,editor:{closest:()=>surface},visible:()=>true};
  const context={document:{createElement:()=>layer,body:{append(){}}},innerWidth:640,innerHeight:480};
  const host=new Script('('+createCompanion.toString()+')').runInNewContext(context)({mount:()=>player},env);
  t.after(()=>host.destroy());
  const step=(turn,mode)=>host.report({turn,mode});
  // A prompt may reach the DOM before a turn, or after a terminal.
  request='question';
  host.sync();
  assert.equal(blocked,true);
  assert.equal(host.neededPlate(),null);
  request=null;
  step(1,'success');
  assert.equal(host.neededPlate(),'extra-sleep');
  request='approval';
  host.sync();
  assert.equal(blocked,true);
  assert.equal(host.neededPlate(),null);
  request=null;
  host.sync();
  assert.equal(blocked,false);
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

test('host park and rebind reuse live player while resetting session state cleanly',()=>{
  const events=[],pauses=[],pressures=[],agents=[],moods=[];
  let resets=0,destroys=0,connected=false;
  const layer={
    get isConnected(){return connected;},
    style:{},setAttribute(){},
    remove(){connected=false;},
    attachShadow(){return {append(){}};}
  };
  const makeSurface=left=>({isConnected:true,getBoundingClientRect:()=>({width:400,left,right:left+400,top:300}),contains:()=>true});
  const makeEditor=surf=>({closest:()=>surf,addEventListener(){},removeEventListener(){}});
  const s1=makeSurface(40), s2=makeSurface(80);
  const player={
    send:e=>events.push(e),
    pause:v=>pauses.push(v),
    reset:()=>resets++,
    pressure:v=>pressures.push(v),
    agents:v=>agents.push(v),
    mood:(k,sec)=>moods.push([k,sec]),
    circadian(){},
    ready:Promise.resolve(true),
    destroy:()=>destroys++,
    reduce(){}
  };
  const doc={
    createElement:()=>layer,
    body:{append(){connected=true;},classList:{contains:()=>false}},
    documentElement:{dataset:{theme:'light'},classList:{contains:()=>false},addEventListener(){},removeEventListener(){}},
    hidden:false,addEventListener(){},removeEventListener(){}
  };
  const context={document:doc,window:{addEventListener(){},removeEventListener(){}},innerWidth:900,innerHeight:600};
  const host=new Script('('+createCompanion.toString()+')').runInNewContext(context)(
    {mount:()=>player},
    {surface:s1,scope:{querySelectorAll:()=>[]},editor:makeEditor(s1),visible:()=>true,reduced:false}
  );
  assert.equal(connected,true);
  host.report({turn:1,mode:'think',pressure:'critical',agents:2},false);
  assert.equal(pressures.at(-1),'critical');
  assert.equal(agents.at(-1),2);
  host.park();
  assert.equal(connected,false);
  assert.equal(destroys,0);
  assert.equal(resets,1);
  assert.equal(pauses.at(-1),true);
  assert(host.rebind({surface:s2,editor:makeEditor(s2),scope:{querySelectorAll:()=>[]},reduced:false,size:'standard'}));
  assert.equal(connected,true);
  assert.equal(destroys,0);
  assert.equal(pauses.at(-1),false);
  host.report({turn:1,mode:'read'},true);
  assert.equal(events.at(-1).kind,'read');
  host.destroy();
  assert.equal(destroys,1);
});

test('host forwards circadian sleepiness, heavy background catch-up, streaks, pressure, agents and consecutive pats',()=>{
  const events=[],circ=[],catchups=[],moods=[],pats=[],pressures=[],agents=[],spins=[];
  let now=new Date(2026,11,24,23,30,0).getTime();
  const docListeners=new Map();
  const layer={isConnected:true,style:{},setAttribute(){},remove(){},attachShadow(){return {append(){}}}};
  const surface={isConnected:true,getBoundingClientRect:()=>({width:400,left:100,right:500,top:400}),contains:()=>true};
  const player={
    send:e=>events.push(e),
    circadian:(n,s)=>circ.push([n,Math.round(s)]),
    catchup:k=>(catchups.push(k),true),
    mood:(k,sec)=>moods.push([k,sec]),
    pressure:v=>pressures.push(v),
    agents:v=>agents.push(v),
    pet:o=>(pats.push(o),true),
    follow(){},dizzy:d=>(spins.push(d),true),
    wake:()=>true,
    ready:Promise.resolve(true),destroy(){},reduce(){},pause(){}
  };
  const doc={
    createElement:()=>layer,
    body:{append(){},classList:{contains:()=>false}},
    documentElement:{dataset:{theme:'dark'},classList:{contains:()=>false},addEventListener(){},removeEventListener(){}},
    hidden:false,
    addEventListener(type,fn){docListeners.set(type,fn);},
    removeEventListener(type){docListeners.delete(type);}
  };
  const FakeDate=class extends Date {
    constructor(...args){super(...(args.length?args:[now]));}
    static now(){return now;}
  };
  const context={document:doc,window:{addEventListener(){},removeEventListener(){}},innerWidth:900,innerHeight:600,Date:FakeDate};
  const host=new Script('('+createCompanion.toString()+')').runInNewContext(context)(
    {mount:()=>player},
    {surface,scope:{querySelectorAll:()=>[]},editor:{closest:()=>surface,addEventListener(){},removeEventListener(){}},visible:()=>true,reduced:false}
  );
  // Late-night circadian detection (23:30) and idle growth.
  assert.equal(circ.at(-1)[0],true);
  now+=90000;
  host.sync(false);
  assert.equal(circ.at(-1)[0],true);
  assert.equal(circ.at(-1)[1],90);

  // Pressure & subagent swarm forwarding.
  host.report({turn:1,mode:'read',pressure:'critical',agents:2},false);
  assert.deepEqual(pressures,['critical']);
  assert.deepEqual(agents,[2]);

  // 2 consecutive failures -> focus mood; subsequent normal success upgraded to heavy:true!
  host.report({turn:1,mode:'failure'},false);
  host.report({turn:2,mode:'think'},false);
  host.report({turn:2,mode:'failure'},false);
  assert.deepEqual(moods.at(-1),['focus',0]);
  host.report({turn:3,mode:'edit'},false);
  host.report({turn:3,mode:'success'},false);
  assert.equal(events.at(-1).kind,'success');
  assert.equal(events.at(-1).heavy,true);
  assert.equal(events.at(-1).comeback,true);
  assert.equal(events.at(-1).finish,4);

  // 2nd consecutive normal success triggers cheer afterglow (14s) without comeback cheer_max.
  host.report({turn:4,mode:'run'},false);
  host.report({turn:4,mode:'success'},false);
  assert.equal(events.at(-1).comeback,undefined);
  assert.deepEqual(moods.at(-1),['cheer',14]);

  // Background heavy turn catch-up when returning to visible window within 120s.
  host.report({turn:5,mode:'think'},false);
  doc.hidden=true;
  host.freeze();
  now+=35000;
  doc.hidden=false;
  host.freeze();
  host.report({turn:5,mode:'success',heavy:true},false);
  assert.equal(events.at(-1).kind,'stop');
  assert.deepEqual(catchups,['success']);

  // Consecutive head-pat passes consecutive:true on second rub after cooldown.
  const move=docListeners.get('pointermove');
  const rub=()=>{
    for (const x of [418,458,418,458,418]) { now+=45; move({clientX:x,clientY:355}); }
  };
  rub();
  assert.equal(pats.length,1);
  assert.equal(pats[0].consecutive,false);
  now+=7000;
  rub();
  assert.equal(pats.length,2);
  assert.equal(pats[1].consecutive,true);
  now+=7000;rub();
  assert.equal(pats[2].hide,true);
  const circle=(count,buttons=0)=>{
    for(let i=0;i<=count*24;i++){
      const a=i*Math.PI/12;
      now+=52;move({clientX:440+70*Math.cos(a),clientY:359.68+70*Math.sin(a),buttons});
    }
  };
  circle(2,1);circle(1);
  assert.equal(spins.length,0);
  now+=700;circle(2);circle(2);
  assert.deepEqual(spins,[1]);
  now+=16000;
  host.report({turn:6,mode:'think'},false);
  assert.equal(events.at(-2).live,true);
  circle(2);
  assert.deepEqual(spins,[1]);
  host.report({turn:6,mode:'success',finish:3,heavy:true},false);
  assert.equal(events.at(-1).finish,3);
  host.report({turn:7,mode:'think'},false);
  host.report({turn:7,mode:'success',finish:4,heavy:true},false);
  assert.equal(events.at(-1).finish,2);
  assert.equal(events.at(-1).comeback,undefined);
  host.sync(true);circle(2);
  assert.deepEqual(spins,[1]);
  host.destroy();
});
