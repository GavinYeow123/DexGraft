import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,appendFile,writeFile,rm,rename,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Ledger,Tail} from '../src/telemetry.mjs';
import {IsolatedWidget,readAssets} from '../src/bridge.mjs';
import {defaults} from '../src/settings.mjs';

const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', foreign='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const at=ms=>new Date(Date.UTC(2026,11,12,0,0,0,ms)).toISOString();
const event=(ms,type,payload)=>({timestamp:at(ms),type,payload});
const meta=event(0,'session_meta',{id,cwd:'PRIVATE_PATH'});
const settings=(ms,model,reasoning_effort)=>event(ms,'event_msg',{type:'thread_settings_applied',
  thread_id:id,thread_settings:{model,reasoning_effort,account:'PRIVATE_ACCOUNT'}});
const turn=(ms,turn_id,model,effort,cwd='PRIVATE_PATH')=>event(ms,'turn_context',{turn_id,model,effort,cwd});
const use=(input_tokens=1000,cached_input_tokens=900,output_tokens=200)=>({
  input_tokens,cached_input_tokens,output_tokens,total_tokens:input_tokens+output_tokens,
  reasoning_output_tokens:Math.min(50,output_tokens),cache_write_input_tokens:10});
const response=(ms,turn_id,model,usage=use(),extra={})=>event(ms,'token_usage_record',{
  thread_id:id,turn_id,response_id:'private-'+ms,model,usage,turn_token_usage:usage,thread_token_usage:usage,...extra});
const report=(ms,u,cap=50000,total=u)=>event(ms,'event_msg',{type:'token_count',info:{
  model_context_window:cap,last_usage_includes_reasoning:true,last_token_usage:u,total_token_usage:total
}});
const compact=(ms,key)=>event(ms,'compacted',{compaction_response_id:key,
  replacement_history:[{type:'token_usage_record',payload:{model:'PRIVATE_REPLACEMENT'}}],message:'PRIVATE_SUMMARY'});
const append=(l,...events)=>{for (const row of events) l.ingest(JSON.stringify(row));return l;};
const log=(...events)=>append(new Ledger(id,{localStats:true}),meta,...events);
const inspection=l=>{
  const {modelCache:changes,localStats:stats}=l.view({});
  return {...changes,stats};
};
const analysis=(...events)=>inspection(log(...events));
const a=turn(1,'a','alpha','high'), one=response(2,'a','alpha'), first=report(3,use());
const b=turn(10,'b','beta','max'), two=response(11,'b','beta',use(9000,900,300),{thread_token_usage:use(10000,1800,500)});
const second=report(12,two.payload.usage,50000,two.payload.thread_token_usage);

test('weighted 18%, 8200 uncached, -80 pp, output includes reasoning, repeated reports and records unchanged',()=>{
  const l=log(a,one,first,b,two,second);
  const d=inspection(l), [c]=d.changes;
  assert.equal(c.kind,'both');
  assert.deepEqual([c.before.usage.hitPct,c.after.usage.hitPct,c.delta.hitPct],[90,10,-80]);
  assert.deepEqual([d.stats.total.hitPct,d.stats.total.base,d.stats.total.nonCached,d.stats.total.total,d.stats.total.write,d.stats.total.reasoning],[18,10000,8200,10500,20,100]);
  assert.deepEqual([c.intervalMs,c.contextDelta,c.after.thread.total,c.after.turn.total],[9,8100,10500,9300]);
  append(l,two,second,{...two,timestamp:at(500)},report(501,two.payload.usage));
  assert.deepEqual(inspection(l),d);
});
test('request models and compatible same-turn effort yield independent model, effort and combined changes',()=>{
  const d=analysis(a,one,turn(5,'u','alpha','max'),response(6,'u','alpha'),
    b,two,turn(15,'c','alpha','high'),response(16,'c','alpha'));
  assert.deepEqual(d.changes.map(x=>x.kind),['effort','model','both']);
  assert.deepEqual(d.changes.map(x=>x.after.at),[at(6),at(11),at(16)]);
  assert.equal(d.settingCount,3);
  assert.equal(d.stats.groups.find(g=>g.model==='alpha' && g.effort==='high').count,2);
});
test('thread-only settings cannot supply effort, pending A B A changes never synthesize requests',()=>{
  const d=analysis(settings(1,'alpha','max'),one,settings(3,'beta','low'),settings(4,'alpha','high'));
  assert.equal(d.changeCount,0);
  assert.deepEqual(d.settings.map(s=>s.observedAt),[at(2),null,null]);
  assert.deepEqual([d.latest.source,d.latest.quality,d.latest.effort,d.latest.settingAt],['thread','limited',null,at(1)]);
});
test('future settings never backfill, unscoped turns and request / settings conflicts remain unknown',()=>{
  const d=analysis(one,turn(3,'a','alpha','max'),turn(4,null,'beta','max'),two,
    turn(14,'d','beta','max'),response(15,'d','alpha'));
  assert.equal(d.changes[0].before.settingAt,null);
  assert.equal(d.changes[0].after.effort,null);
  assert.equal(d.latest.quality,'conflict');
  assert.equal(d.latest.settingModel,'beta');
  assert.equal(d.latest.effort,null);
  assert.equal(d.stats.total.unknownEffort,3);
});
test('a changed thread setting during a turn limits attribution until a matching turn snapshot',()=>{
  const d=analysis(a,one,settings(4,'alpha','low'),response(6,'a','alpha'));
  assert.equal(d.changeCount,0);
  assert.deepEqual([d.latest.quality,d.latest.settingAt,d.latest.effort],['conflict',at(4),null]);
});
test('missing request model never inherits a cursor nor bridges a gap as a switch',()=>{
  const d=analysis(a,one,response(5,'a',null),b,two);
  assert.deepEqual([d.changeCount,d.stats.total.unknownModel,d.stats.total.unknownEffort],[0,1,1]);
  const unknown=d.stats.groups.find(g=>g.model===null);
  assert.equal(unknown.count,1);
  assert.equal(unknown.effort,null);
});
test('single-turn A B A, unique response vs turn snapshots, mixed model label, keys scoped to turn',()=>{
  const d=analysis(a,one,turn(3,'a','beta','high'),response(4,'a','beta',use(),{turn_token_usage:use(2000,1800,400)}),
    turn(5,'a','alpha','high'),response(6,'a','alpha',use(),{turn_token_usage:use(3000,2700,600)}),
    response(7,'c','alpha',use(),{response_id:one.payload.response_id}));
  assert.equal(d.responses,4);
  assert.equal(d.stats.total.input,4000);
  assert.equal(d.changes[0].after.turn.input,2000);
  assert.equal(d.changes[1].after.turn.input,3000);
  assert(d.changes.every(c=>c.sameTurn && c.before.mixed && c.after.mixed));
  assert.equal(d.latest.mixed,false);
  assert.equal(d.stats.groups.find(g=>g.model==='beta').input,1000);
});
test('late independent records, count and setting re-sort by event time without moving the main cursor',()=>{
  const forward=analysis(a,one,first,b,two,second);
  const l=log(b,two,second,first,one,a);
  assert.deepEqual(inspection(l),forward);
  assert.equal(l.view().asOf,at(11));
  assert.equal(l.view().context.at,at(12));
});
test('conflicting duplicate withdraws the fact and both edges, replay cannot resurrect it',()=>{
  const l=log(a,one,b,two,second,turn(20,'c','gamma','low'),response(21,'c','gamma'));
  assert.equal(l.view().modelCache.changeCount,2);
  append(l,{...two,payload:{...two.payload,model:'override'}},two);
  const d=inspection(l);
  assert.deepEqual([d.conflicts,d.responses,d.changeCount,d.stats.total.input,d.excluded],[1,2,0,2000,1]);
});
test('zero denominator, missing cache, true 0% and missing write stay distinct in a group',()=>{
  const missing=use(400,0);
  delete missing.cached_input_tokens;
  delete missing.cache_write_input_tokens;
  const l=log(a,response(2,'a','alpha',use(0,0,10)),response(3,'a','alpha',missing));
  const d=inspection(l);
  assert.deepEqual([d.stats.total.hitPct,d.stats.total.zero,d.stats.total.missing,d.stats.total.write,d.stats.total.comparable],[null,1,1,null,0]);
  append(l,response(4,'a','alpha',use(500,0)));
  const g=l.view({}).localStats.groups[0];
  assert.deepEqual([g.hitPct,g.cached,g.nonCached,g.base,g.input,g.comparable],[0,0,500,500,900,1]);
});
test('independent valid usage survives missing or impossible cumulative snapshots and synthetic fill is rejected',()=>{
  const bad={...use(),total_tokens:999999};
  const d=analysis(a,response(2,'a','alpha',bad),response(3,'a','alpha',use(),{turn_token_usage:use(100,0),thread_token_usage:null}));
  assert.deepEqual([d.responses,d.excluded,d.latest.turn,d.latest.thread,d.stats.total.total],[1,1,null,null,1200]);
});
test('wrong thread and inherited branch records are excluded, subagent never merges parent attribution',()=>{
  const l=append(new Ledger(id,{localStats:true}),event(0,'session_meta',{id,forked_from_id:foreign,source:{subagent:'PRIVATE_SUB'}}),
    event(0,'session_meta',{id:foreign}),a,settings(1,'parent','high'),{...one,payload:{...one.payload,thread_id:foreign}},
    one,{...settings(3,'parent','low'),payload:{...settings(3,'parent','low').payload,thread_id:foreign}},b,two);
  const d=inspection(l);
  assert(d.branch && d.child);
  assert.equal(d.responses,2);
  assert.equal(d.changes[0].before.effort,null);
  assert.equal(d.settings.length,1);
  assert.doesNotMatch(JSON.stringify(d),/parent|PRIVATE|aaaaaaa|bbbbbbb/);
});
test('compaction spending is retracted even if the checkpoint arrives late with the compaction tab disabled',()=>{
  for (const compaction of [false,true]) {
    const l=append(new Ledger(id,{compaction,localStats:true}),meta,a,one,first,response(4,'a','compact'),report(5,use()),b,two,second);
    assert.equal(l.view().modelCache.responses,3);
    append(l,compact(7,'private-4'),compact(30,'private-4'));
    const d=inspection(l);
    assert.deepEqual([d.responses,d.excluded,d.changeCount,d.stats.total.hitPct],[2,1,1,18]);
    assert(d.changes[0].compact);
    assert.equal(d.changes[0].contextDelta,null);
    assert.equal(!!l.view().compaction,compaction);
  }
});
test('paired and last-only context quality, capacity, interval, zero change and unpaired reports',()=>{
  const equal=analysis(a,one,first,b,response(11,'b','beta'),report(12,use(),50000,use(2000)));
  assert.equal(equal.changes[0].contextDelta,0);
  assert.equal(equal.latest.context.quality,'last-only');
  const d=analysis(a,one,first,b,response(3600002,'b','beta'),report(3600003,use(),25000));
  assert.equal(d.changes[0].intervalMs,3600000);
  assert.equal(d.changes[0].capacity,true);
  assert.equal(d.changes[0].contextDelta,null);
  assert.equal(analysis(a,one,report(5,use(2000))).latest.context,null);
  assert.equal(analysis(a,one,report(5,{...use(0,0,0),total_tokens:1200})).latest.context,null);
  assert.equal(analysis(first).responses,0);
});
test('invalid time, malformed checkpoint and unknown ownership cannot create a comparison',()=>{
  const l=log(a,one,{...two,timestamp:'2026-12-12'},b,two);
  assert.equal(l.view().modelCache.changeCount,0);
  assert(l.view().modelCache.unplaced>0);
  const x=log(a,one);
  x.ingest('{"type":"compacted","payload":');
  append(x,b,two);
  assert.equal(x.view().modelCache.changeCount,0);
  assert.equal(analysis({...one,payload:{...one.payload,thread_id:null}}).responses,0);
});
test('local dates and current vs other directories are anonymous; model labels cannot carry paths or secrets',()=>{
  const l=log(a,one,turn(86400001,'b','beta','max','PRIVATE_CHANGED'),response(86400002,'b','beta'),
    response(86400003,'c','sk-PRIVATE'));
  const d=inspection(l);
  assert.deepEqual(['other','current','unknown'].map(project=>l.view({project}).localStats.total.count),[1,1,1]);
  assert.equal(d.stats.periods.length,2);
  assert.doesNotMatch(JSON.stringify(d),/PRIVATE|private-|aaaaaaaa/);
  assert.equal(d.latest.model,null);
});
test('bounded last 32 changes retain complete totals; unsafe integer sums never become believable numbers',()=>{
  const l=log();
  for(let i=1;i<=50;i++) append(l,response(i,'turn',i%2?'alpha':'beta'));
  const d=inspection(l);
  assert.deepEqual([d.responses,d.changeCount,d.changes.length,d.stats.total.total],[50,49,32,60000]);
  assert.equal(d.changes[0].after.at,at(19));
  assert.strictEqual(l.view({}).localStats,d.stats);
  const huge=use(2**52,0,0);
  const h=analysis(response(1,'t','large',huge),response(2,'t','large',huge));
  assert.deepEqual([h.stats.total.input,h.stats.total.base,h.stats.total.hitPct],[null,null,null]);
});
test('disabled and metadata readers do not allocate any analysis or project model history',()=>{
  for(const opts of [{modelCache:false},{metadataOnly:true,modelCache:true}]) {
    const l=append(new Ledger(id,opts),meta,a,one,b,two,second);
    assert.equal(l.models,undefined);
    assert(!Object.hasOwn(l.view(),'modelCache'));
  }
});
test('bridge chooses individual scalar fields, filters hidden module and never exposes analysis to sidebar',async()=>{
  const s=log(a,one,first,b,two,second).view();
  const d=s.modelCache;
  for(const obj of [d,d.settings[0],d.changes[0],d.latest,d.latest.turn,d.latest.context]) {
    obj.privateId='PRIVATE';
  }
  d.changes[0].before.model={raw:'PRIVATE'};
  const w=new IsolatedWidget(null);
  let raw;
  w.evaluate=async v=>{raw=v;return true;};
  await w.update(id,s,defaults,1);
  assert.match(raw,/modelCache/);
  assert.doesNotMatch(raw,/PRIVATE|private-|thread_id|turn_id|response_id/);
  for(const p of [{enabled:false},{modelCache:false}]) {
    await w.update(id,s,{...defaults,...p},2);
    assert.doesNotMatch(raw,/modelCache|unknownEffort|settingAt/);
  }
  await w.updateSidebar([{...s,id}],defaults);
  assert.doesNotMatch(raw,/modelCache|unknownEffort|settingAt|usage|cached|turn_id|PRIVATE/);
});
test('model and compaction injection slots remain independent for legacy hosts',async()=>{
  const source=await readFile(new URL('../src/widget.js',import.meta.url),'utf8');
  for(const marker of ['COMPACTION_UI','MODEL_CACHE_UI']) {
    assert.equal(source.split('/* '+marker+' */').length,2);
  }
  const {file}=await readAssets();
  assert.match(file,/function createCompaction\(/);
  assert.doesNotMatch(file,/function createModelCache\(|function createStats\(|openModelCache|sessionRequests|sessionView\(/);
  assert.doesNotMatch(file,/\/\* (MODEL_CACHE|COMPACTION)_UI \*\//);
});
test('tail only publishes complete rows, rebinds after truncation and replacement and stops at mismatched metadata',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'pt-model-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'synthetic'), replacement=join(dir,'other');
  const lines=(...rows)=>rows.map(row=>JSON.stringify(row)+'\n').join('');
  await writeFile(file,lines(meta,a,one,b)+JSON.stringify(two));
  const tail=new Tail(file,id,{modelCache:true});
  assert.equal((await tail.refresh()).modelCache.responses,1);
  await appendFile(file,'\n');
  assert.equal((await tail.refresh()).modelCache.changeCount,1);
  await writeFile(file,lines(meta));
  assert.equal((await tail.refresh()).modelCache.responses,0);
  await writeFile(replacement,lines(meta,b,two));
  await rename(replacement,file);
  assert.equal((await tail.refresh()).modelCache.latest.model,'beta');
  await writeFile(file,lines(event(0,'session_meta',{id:foreign})));
  await assert.rejects(tail.refresh(),/THREAD_MISMATCH/);
});
test('same millisecond order preserves rapid A B A settings and request changes without a fabricated duration',()=>{
  const d=analysis(turn(10,'a','alpha','low'),response(10,'a','alpha'),
    turn(10,'a','beta','high'),response(10,'a','beta',use(),{response_id:'two'}),
    turn(10,'a','alpha','low'),response(10,'a','alpha',use(),{response_id:'three'}));
  assert.equal(d.settingCount,2);
  assert.deepEqual(d.changes.map(c=>[c.kind,c.intervalMs]),[['both',0],['both',0]]);
  assert.equal(d.latest.effort,'low');
  assert.deepEqual(d.settings.map(r=>r.model),['alpha','beta','alpha']);
});
test('context reasoning basis change keeps both reports and suppresses the delta',()=>{
  const after=structuredClone(second);
  after.payload.info.last_usage_includes_reasoning=false;
  const c=analysis(a,one,first,b,two,after).changes[0];
  assert(c.basis && c.after.context && c.before.context);
  assert.equal(c.contextDelta,null);
});
test('matching a label from another turn alone cannot stamp a settings record as used',()=>{
  const d=analysis(a,response(2,'elsewhere','alpha'));
  assert.equal(d.settings[0].observedAt,null);
  assert.equal(d.latest.effort,null);
});
test('no duplicate model summary, one bounded distribution and complete totals for 530 models',()=>{
  const l=log();
  for(let i=1;i<=530;i++) append(l,response(i,'t','model-'+i));
  const d=inspection(l);
  assert.deepEqual([d.stats.groups.length,d.stats.groupsOmitted,d.stats.total.count,d.stats.total.total],[256,274,530,636000]);
  for (const k of ['all','groups','omitted']) assert(!Object.hasOwn(l.view().modelCache,k));
  assert.equal(l.view({model:'model-529'}).localStats.total.total,1200);
});
test('late unconfirmed compaction markers split historical comparisons without moving live cursors',()=>{
  for (const compaction of [false,true]) for (const marker of [
    event(5,'compacted',{}),event(5,'event_msg',{type:'context_compacted'}),
    event(5,'event_msg',{type:'item_completed',thread_id:id,turn_id:'a',item:{type:'ContextCompaction',id:'m'}})
  ]) {
    const l=append(new Ledger(id,{compaction,localStats:true}),meta,a,one,first,b,two,second);
    const before=l.view();
    assert.equal(before.modelCache.changes[0].contextDelta,8100);
    append(l,marker);
    const after=l.view();
    assert.deepEqual(after.modelCache,log(a,one,first,marker,b,two,second).view().modelCache);
    assert(after.modelCache.changes[0].compact);
    assert.equal(after.modelCache.changes[0].contextDelta,null);
    assert.deepEqual(after.context,before.context);
    assert.equal(after.compaction?.count??0,0);
  }
});
test('late replays of an earlier known window or item cannot add a new historical boundary',()=>{
  for (const marker of [
    event(0,'compacted',{window_id:{salt:'window',ordinal:1,value:1}}),
    event(0,'event_msg',{type:'item_completed',thread_id:id,turn_id:'a',item:{type:'ContextCompaction',id:'m'}})
  ]) {
    const d=analysis(marker,a,one,first,b,two,second,{...marker,timestamp:at(5)});
    assert.equal(d.changes[0].contextDelta,8100);
    assert.equal(d.changes[0].compact,false);
  }
});
test('missing or invalid thread ownership breaks adjacency even when late, explicit foreign rows stay unrelated',()=>{
  for (const thread_id of [undefined,null,'unknown',foreign]) {
    const d=analysis(a,one,first,b,two,second,response(5,'x','other',use(),{thread_id}));
    assert.equal(d.responses,2);
    assert.equal(d.changeCount,thread_id===foreign?1:0);
    assert.equal(d.excluded,thread_id===foreign?0:1);
    assert.equal(d.stats.total.hitPct,18);
  }
});
test('impossible uncached breakdown and regressing turn or thread totals suppress only invalid snapshots',()=>{
  const impossible=use(1500,1200,500), valid=use(3000,1300,700);
  const crossed=analysis(a,one,response(5,'a','beta',use(1000,100,300),{
    turn_token_usage:impossible,thread_token_usage:valid}));
  assert.equal(crossed.latest.turn,null);
  assert.equal(crossed.latest.thread.total,3700);
  assert.equal(crossed.latest.usage.nonCached,900);
  const small=use(700,500,50), shrinking=use(800,600,80);
  const next=response(6,'a','beta',small,{turn_token_usage:shrinking,thread_token_usage:shrinking});
  const reversed=analysis(next,one,a);
  assert.deepEqual([reversed.latest.turn,reversed.latest.thread,reversed.stats.total.input],[null,null,1700]);
  const separate=analysis(one,response(6,'b','beta',small,{thread_token_usage:shrinking}));
  assert.equal(separate.latest.turn.input,700);
  assert.equal(separate.latest.thread,null);
  const nested=analysis(response(2,'x','alpha',small,{turn_token_usage:valid,thread_token_usage:shrinking}));
  assert.equal(nested.latest.thread,null);
  assert.equal(nested.latest.turn.input,3000);
});
test('a replayed count with identical single usage cannot pair to a later response by last-only',()=>{
  const cumulative=use(2000,1800,400);
  const l=log(a,one,first,b,response(11,'b','beta',use(),{thread_token_usage:cumulative}),
    {...first,timestamp:at(12)});
  let d=l.view().modelCache;
  assert.equal(d.latest.context,null);
  assert.equal(d.changes[0].contextDelta,null);
  append(l,report(13,use(),50000,cumulative));
  d=l.view().modelCache;
  assert.equal(d.latest.context.quality,'paired');
  assert.equal(d.latest.context.at,at(13));
  assert.equal(d.changes[0].contextDelta,0);
});

test('ordered reports update only pending context, preserving the timeline, analysis and cached filtered totals',()=>{
  const l=log(a,one,b,two);
  const initial=l.view({model:'alpha'}), f=l.facts;
  const {analysis:original}=l, {speedVersion,modelVersion,timeline,state}=f;
  assert(f.sorted);
  append(l,report(12,use(5000)));
  assert.strictEqual(l.view().modelCache,initial.modelCache);
  append(l,{...second,timestamp:at(13)});
  const next=l.view({model:'alpha'});
  assert.strictEqual(f.state,state);
  assert.strictEqual(f.timeline,timeline);
  assert.equal(f.speedVersion,speedVersion);
  assert(f.modelVersion>modelVersion);
  assert.strictEqual(l.analysis,original);
  assert.strictEqual(next.localStats,initial.localStats);
  assert.strictEqual(next.insights,initial.insights);
  assert.equal(initial.modelCache.latest.context,null);
  assert.equal(next.modelCache.latest.context.at,at(13));
  const size=f.rows.length;
  for (let i=14;i<=100;i++) {
    l.apply({...second,timestamp:at(i)});
    assert.strictEqual(l.view().modelCache,next.modelCache);
  }
  assert.equal(f.rows.length,size);
  assert.strictEqual(l.analysis,original);
  append(l,first);
  assert.equal(f.sorted,false);
  const corrected=l.view();
  assert(f.sorted);
  assert.strictEqual(l.analysis,original);
  assert.equal(corrected.modelCache.changes[0].contextDelta,8100);
  const repaired=f.state;
  append(l,turn(110,'c','gamma','high'),response(111,'c','gamma'));
  assert.equal(l.view().modelCache.changeCount,2);
  assert.strictEqual(f.state,repaired);
  assert.notStrictEqual(l.analysis,original);
});
test('a delayed response can still pair with a coalesced heartbeat in event time',()=>{
  const l=log(first,report(7,use()),report(8,use()),b,two);
  assert.equal(l.view().modelCache.responses,1);
  const late=response(5,'a','alpha');
  append(l,late,a);
  const d=inspection(l);
  assert.equal(d.changes[0].before.context.at,at(7));
  assert.deepEqual(d,analysis(a,first,late,report(7,use()),report(8,use()),b,two));
});
test('model off skips report history and switch preparation without changing anonymous attribution',()=>{
  const l=append(new Ledger(id,{modelCache:false,localStats:true}),meta,a,one,first,b,two,second);
  const s=l.view({});
  assert.equal(l.facts.rows.length,4);
  assert(!l.facts.state.claimed && !l.facts.state.changes && !l.facts.state.settings);
  assert.deepEqual(s.localStats,inspection(log(a,one,first,b,two,second)).stats);
  const {analysis}=l;
  append(l,report(15,use()));
  assert.strictEqual(l.view({}).localStats,s.localStats);
  assert.strictEqual(l.analysis,analysis);
  assert.equal(l.facts.rows.length,4);
});
test('published switch speed requires a complete, successful, single-model turn and enabled speed',async()=>{
  const done=(ms,turn_id,duration_ms)=>event(ms,'event_msg',{type:'task_complete',turn_id,duration_ms});
  const l=log(a,one,first,done(4,'a',5000),b,two,second);
  const prior=l.view().modelCache.changes[0];
  assert.deepEqual([prior.before.turnRate,prior.after.turnRate],[40,null]);
  append(l,done(14,'b',3000));
  const valid=l.view();
  assert.equal(valid.modelCache.changes[0].after.turnRate,100);
  assert.equal(prior.after.turnRate,null);
  assert.doesNotMatch(JSON.stringify(valid.modelCache),/private-|turn_id|response_id|PRIVATE/);
  const w=new IsolatedWidget(null);
  let raw;
  w.evaluate=async expression=>{raw=expression;return true;};
  await w.update(id,valid,defaults,1);
  assert.match(raw,/"turnRate":100/);
  await w.update(id,valid,{...defaults,speed:false},2);
  assert.doesNotMatch(raw,/turnRate/);
  append(l,done(15,'b',2000));
  assert.equal(l.view().modelCache.latest.turnRate,null);
  assert.equal(valid.modelCache.latest.turnRate,100);
  const disabled=append(new Ledger(id,{speed:false}),meta,a,one,done(4,'a',5000));
  assert.equal(disabled.view().modelCache.latest.turnRate,null);
  const mixed=log(a,one,response(5,'a','beta',use(),{turn_token_usage:use(2000,1800,400)}),done(8,'a',5000));
  const c=mixed.view().modelCache.changes[0];
  assert.deepEqual([c.before.turnRate,c.after.turnRate],[null,null]);
  const incomplete=log(a,one,done(4,'a',5000));
  incomplete.usageGap('a');
  assert.equal(incomplete.view().modelCache.latest.turnRate,null);
});
test('bounded hot log retains whole-session sums and corrects cold reports, conflicts and checkpoints',()=>{
  const l=log(a,one,first,b,two,second);
  const n=20500;
  for (let i=0;i<n;i++) l.apply(response(20+i,'many',i%2?'beta':'alpha'));
  const d=inspection(l);
  assert(l.facts.rows.length<=20000);
  assert.deepEqual([d.responses,d.changeCount,d.changes.length,d.stats.total.input],[n+2,n+1,32,n*1000+10000]);
  assert.equal(d.changes.at(-1).after.at,at(19+n));
  assert(l.analysis.turnRates.size<=65);
  const original=l.analysis;
  append(l,report(2,use(),12345));
  assert(l.facts.rows.length<=20000);
  assert.equal(l.view().modelCache.responses,n+2);
  assert.strictEqual(l.analysis,original);
  append(l,{...one,payload:{...one.payload,model:'override'}},compact(15,two.payload.response_id));
  const corrected=inspection(l);
  assert.deepEqual([corrected.responses,corrected.changeCount,corrected.excluded,corrected.stats.total.input],
    [n,n-1,2,n*1000]);
  assert.equal(corrected.conflicts,1);
  assert(l.facts.rows.length<=20000);
  assert(l.facts.sorted);
});
