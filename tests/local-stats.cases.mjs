import test from 'node:test';
import assert from 'node:assert/strict';
import {Ledger} from '../src/telemetry.mjs';
import {IsolatedWidget} from '../src/bridge.mjs';
import {defaults} from '../src/settings.mjs';
import {calendar,periodOf,summarize} from '../src/local-stats.mjs';
import {priceSnapshot} from '../src/cost.mjs';
const id='11111111-1111-4111-8111-111111111111';
const parent='22222222-2222-4222-8222-222222222222';
const ledger=(options={},fork=false)=>{
  const l=new Ledger(id,{modelCache:false,localStats:true,...options});
  l.apply({type:'session_meta',payload:{id,...(fork?{forked_from_id:parent}:{})}});
  return l;
};
const origin=new Date(2025,11,31,23,59,58);
function event(l,n,type,payload){
  l.ingest(JSON.stringify({timestamp:new Date(+origin+1000*n),type,payload}));
}
function row(l,n,key,model,input,cached,output,effort='high',cwd='PRIVATE',thread_id=id){
  const u={input_tokens:input,cached_input_tokens:cached,output_tokens:output,total_tokens:input+output};
  event(l,n-1,'turn_context',{model,turn_id:key,effort,cwd,thread_id});
  event(l,n,'token_usage_record',{thread_id,turn_id:key,response_id:'private',model,usage:u,
    turn_token_usage:u,thread_token_usage:u});
}
const finish=(l,n,turn_id,duration_ms)=>event(l,n,'event_msg',{type:'task_complete',turn_id,duration_ms});
const view=(l,q={})=>l.view(q).localStats;
test('L1 unique comparable input and component coverage stay independent of 512 model rows',()=>{
  const l=ledger();
  row(l,1,'one','alpha',1000,900,100);
  row(l,2,'two','alpha',9000,900,200);
  row(l,2,'two','alpha',9000,900,200);
  row(l,3,'three','beta',700,undefined,0,'low','elsewhere');
  const d=view(l),t=d.total;
  assert.deepEqual([t.count,t.input,t.cached,t.base,t.nonCached,t.hitPct,t.output,t.reasoning,t.comparable],
    [3,10700,1800,10000,8200,18,300,null,2]);
  assert.deepEqual(d.periods.map(p=>[p.period,p.count]),[['2025-12-31',1],['2026-01-01',2]]);
  assert.equal(view(l,{grain:'week'}).periods[0].period,'2025-12-29');
  assert.equal(view(l,{grain:'month'}).periods.length,2);
  assert.equal(view(l,{project:'other',model:'alpha',effort:'high'}).total.count,2);
  assert.equal(view(l,{project:'current',effort:'low'}).total.output,0);
  assert.equal(view(l,{model:'beta'}).total.cached,null);
  assert.equal(view(l,{from:'2026-01-01',to:'2026-01-01'}).total.count,2);
  assert.equal(view(l,{model:'missing'}).total.count,0);
  assert.strictEqual(view(l),view(l));
});
test('L2 zoned instants, DST boundaries, Monday and natural months use calendar dates',()=>{
  const local=calendar('America/New_York');
  assert.equal(local('2026-03-08T04:59:59Z'),'2026-03-07');
  assert.equal(local('2026-03-08T07:00:00Z'),'2026-03-08');
  assert.equal(local('2026-11-01T01:30:00-04:00'),local('2026-11-01T01:30:00-05:00'));
  assert.equal(periodOf('2026-03-08','week'),'2026-03-02');
  assert.equal(periodOf('2026-03-09','week'),'2026-03-09');
  assert.equal(periodOf('2024-02-29','month'),'2024-02-01');
});
test('L3 whole turns live on completion day, checkpoints on installation day, never split by model',()=>{
  const l=ledger();
  row(l,1,'one','alpha',10,0,300);finish(l,3,'one',3000);
  row(l,4,'two','alpha',20,0,1400);finish(l,5,'two',7000);
  for(const n of [6,7])event(l,n,'compacted',{compaction_response_id:'cp'});
  const d=view(l);
  assert.deepEqual(d.periods.map(p=>[p.count,p.samples,p.compactions]),[[1,0,0],[1,2,1]]);
  assert.equal(d.total.rate,170);assert.equal(d.total.peak,200);
  row(l,8,'three','beta',10,0,900);finish(l,10,'three',1000);
  assert.equal(view(l).total.rate,null);
  assert.equal(view(l).total.samples,3);
  assert.equal(view(l,{model:'alpha'}).total.rate,170);
  assert.equal(view(l,{model:'alpha'}).total.compactions,null);
  assert.equal(view(l,{effort:'high'}).total.compactions,null);
  assert.equal(view(l,{from:'2026-01-01'}).total.compactions,1);
});
test('L4 fork excludes inherited and foreign usage, delayed checkpoint withdraws, conflict rebuilds',()=>{
  const l=ledger({},true);
  row(l,1,'p','foreign',40,5,10,'high','PRIVATE',parent);
  row(l,2,'own','alpha',40,5,20);
  row(l,3,'next','beta',40,5,30);
  assert.equal(view(l).total.count,2);
  assert(view(l).branch);
  event(l,2,'compacted',{compaction_response_id:'private'});
  assert.equal(view(l).total.count,0);
  const b=ledger();
  row(b,1,'a','alpha',20,0,40);row(b,1,'a','alpha',20,0,41);
  assert.equal(view(b).conflicts,1);assert.equal(view(b).total.count,0);
});
test('L5 full totals and early filters survive bounded charts and group truncation',()=>{
  const l=ledger({modelCache:true});
  for(let n=0;n<900;n++)row(l,n*86400,'t'+n,'m'+n,1000,100,n+1);
  const d=view(l);
  assert.equal(d.total.count,900);assert.equal(d.total.output,405450);
  assert.equal(d.periods.length+d.omitted,900);
  assert(d.omitted>0 && d.groupsOmitted>0);
  assert.equal(view(l,{model:'m0'}).total.count,1);
  assert.equal(view(l,{to:'2025-12-31'}).total.output,1);
  assert(!Object.hasOwn(l.view().modelCache,'groups'));
});
test('L6 statistics-only has no speed, compaction, quota, foreign keys, or disabled-reader data',async()=>{
  const options={...defaults,speed:false,compaction:false,modelCache:false,context:false,usage:false,quota:false};
  const l=ledger(options);row(l,1,'foo','alpha',10,0,0);
  const s=l.view({});const d=s.localStats;
  assert.equal(d.total.samples,null);assert.equal(d.total.compactions,null);
  d.groups[0].private='PRIVATE';d.total.thread_id='PRIVATE';d.periods[0].other='PRIVATE';
  const w=new IsolatedWidget(null);let raw;
  w.evaluate=async js=>{raw=js;return true;};
  await w.update(id,s,options,1);
  assert.match(raw,/localStats/);assert.doesNotMatch(raw,/PRIVATE|thread_id|private|windows|response_id|"speed"|modelCache/);
  await w.update(id,s,{...options,localStats:false},1);assert.doesNotMatch(raw,/localStats|periods/);
  assert(!ledger({metadataOnly:true}).view({}).localStats);
  assert(!ledger({localStats:false}).view({}).localStats);
  assert(!l.view().localStats);
});
test('L7 invalid ranges, uncovered dates, gap markers and current partial period stay distinct from zero',()=>{
  const l=ledger();
  row(l,1,'a','alpha',0,0,0);row(l,172801,'b','alpha',30,20,2);
  const d=view(l);
  assert.equal(d.periods[0].output,0);assert.equal(d.periods[0].hitPct,null);
  assert.equal(d.periods[1].covered,false);assert.equal(d.periods[1].output,null);
  assert(view(l,{from:'2026-02-30'}).invalid);assert(view(l,{from:'2027-01-01',to:'2026-01-01'}).invalid);
  const b=ledger();row(b,(Date.now()-origin)/1000,'now','alpha',10,0,12);
  for(const grain of ['day','week','month'])assert(view(b,{grain}).periods.at(-1).partial);
});

test('L8 same-window ambiguous second checkpoint is not a second confirmed installation',()=>{
  const l=ledger();
  for(const [i,k] of ['first','other'].entries())
    event(l,i,'compacted',{window_id:{salt:'window',ordinal:5,value:11},compaction_response_id:k});
  assert.equal(l.view().compaction.count,1);
  assert.equal(view(l).total.compactions,1);
});
test('L9 model-only filter keeps the complete effective date span of the filtered records',()=>{
  const l=ledger();
  row(l,0,'a','alpha',10,5,30);row(l,86400*900,'b','beta',100,90,100);
  const d=view(l,{model:'alpha'});
  assert.equal(d.periods.length,1);assert.equal(d.periods[0].count,1);
  assert.equal(view(l,{from:'2040-01-01'}).to,null);
});
test('L10 filter by unknown evidence and directory with mismatched model, no stale setting attribution',()=>{
  const l=ledger();
  event(l,0,'turn_context',{turn_id:'one',model:'other',effort:'max'});
  const u={input_tokens:500,cached_input_tokens:400,output_tokens:100,total_tokens:600};
  event(l,2,'token_usage_record',{thread_id:id,turn_id:'one',response_id:'a',model:'alpha',
    usage:u,turn_token_usage:u,thread_token_usage:u});
  assert.equal(view(l,{effort:'max'}).total.count,0);
  assert.equal(view(l,{model:'alpha',effort:'?',project:'unknown'}).total.count,1);
});
test('L11 filtered totals include every response before display limits at 511, 512, 513 and 640 groups',()=>{
  const l=ledger({modelCache:true});
  for (let n=1;n<=640;n++) {
    row(l,n*86400,'t'+n,'alpha',100,70,10);
    if (![511,512,513,640].includes(n)) continue;
    const stats=view(l,{model:'alpha',project:'current',effort:'high'});
    assert.equal(stats.total.count,n);
    assert.equal(stats.total.output,n*10);
    assert.equal(stats.total.total,n*110);
    assert.equal(stats.total.hitPct,70);
    assert.equal(stats.total.write,null);
    assert.equal(stats.periods.length,Math.min(512,n));
    assert.equal(stats.omitted,Math.max(n-512,0));
    assert.equal(stats.groups[0].count,n);
    assert.equal(stats.total.compactions,null);
  }
});
test('L12 coverage and writes use the same filters as totals and are projected as scalar aggregates only',async()=>{
  const l=ledger({speed:false,compaction:false});
  const add=(n,model,effort,input,cached,write)=>{
    const u={input_tokens:input,cached_input_tokens:cached,output_tokens:10,
      total_tokens:input+10,cache_write_input_tokens:write};
    const turn_id='t'+n;
    if(model) event(l,n-1,'turn_context',{model,effort,turn_id});
    event(l,n,'token_usage_record',{thread_id:id,turn_id,response_id:turn_id,model,
      usage:u,turn_token_usage:u,thread_token_usage:u});
  };
  add(1,'alpha','high',100,70,50);
  add(3,'alpha','high',0,0,0);
  add(5,null,null,40,undefined,undefined);
  const all=view(l).total;
  assert.deepEqual([all.total,all.write,all.comparable,all.zero,all.missing,all.unknownModel,all.unknownEffort],
    [170,null,1,1,1,1,1]);
  const s=l.view({model:'alpha'}), t=s.localStats.total;
  assert.deepEqual([t.total,t.write,t.comparable,t.zero,t.missing,t.unknownModel,t.unknownEffort],
    [120,50,1,1,0,0,0]);
  assert.equal(view(l,{model:'alpha',from:'2028-01-01'}).total.total,null);
  assert.equal(view(l,{model:'?'}).total.write,null);
  const w=new IsolatedWidget(null);let raw;
  w.evaluate=async code=>{raw=code;return true;};
  await w.update(id,s,{...defaults,modelCache:false,usage:false,speed:false,compaction:false},1);
  assert.match(raw,/"write":50/);
  assert.match(raw,/"total":120/);
  assert.match(raw,/"zero":1/);
  assert.doesNotMatch(raw,/modelCache|thread_id|response_id/);
});

test('L13 nested response shares, filters and cache rates use the same set, primary clocks never enter a child-only view',()=>{
  const options={speed:true,compaction:true};
  const main={at:origin.toISOString(),model:'alpha',effort:'high',project:'current',
    usage:{input:200,cached:100,nonCached:100,output:20,reasoning:10,total:220,write:0}};
  const sub={...main,agent:'private-child',project:undefined,model:'beta',effort:'low',
    at:new Date(+origin+86400000).toISOString(),
    usage:{input:100,cached:100,nonCached:0,output:4,reasoning:3,total:104,write:0}};
  const nested={...sub,agent:'private-grandchild',effort:'high',
    usage:{input:0,cached:null,nonCached:null,output:2,reasoning:1,total:2,write:0}};
  const turn={at:main.at,model:'alpha',effort:'high',project:'current',rate:10,output:20,durationMs:2000};
  const source={agentStatus:'ready',responses:[main,sub,nested,{...sub,effort:'high'}],
    turns:[turn,{...turn,agent:nested.agent}],installs:[main.at],insights:{}};
  const stats=q=>summarize(source,options,q);
  const all=stats();
  assert.deepEqual([all.total.total,all.total.output,all.total.reasoning,all.total.hitPct,all.total.compactions,
    all.total.samples,all.total.rate],[430,30,17,75,1,1,10]);
  assert.deepEqual([all.primary.total,all.descendants.total,all.agentCount],[220,210,2]);
  assert.deepEqual(all.agents.map(x=>[x.count,x.total,x.hitPct]),[[2,208,100],[1,2,null]]);
  assert.deepEqual(all.periods.map(p=>[p.count,p.output,p.samples]),[[1,20,1],[3,10,0]]);
  assert.deepEqual(all.periods.map(p=>[p.usageModel,p.agentCount]),[['alpha',0],['beta',3]]);
  assert.deepEqual([all.total.usageModel,all.total.model],[null,'alpha']);
  assert.doesNotMatch(JSON.stringify(all),/private-|thread_id/);
  for(const [role,count,tokens] of [['main',1,220],['agent',3,210]]) {
    const d=stats({role});
    assert.equal(d.roles,3);
    assert.deepEqual([d.query.role,d.total.count,d.total.total],[role,count,tokens]);
    if (role==='main') {
      assert.deepEqual([d.total.rate,d.total.compactions,d.total.samples,d.total.model],[10,1,1,'alpha']);
    } else {
      assert.equal(d.from,d.to);
      assert.equal(d.from,all.periods[1].period);
      assert.equal(d.total.usageModel,'beta');
      assert.equal(d.periods.length,1);
      assert.equal(d.intraday.periods[0].agentCount,3);
      assert(d.groups.every(g=>g.model==='beta'));
      for (const r of [d.total,...d.groups,...d.periods,...d.intraday.periods])
        assert.deepEqual([r.samples,r.rate,r.peak,r.compactions,r.ms,r.speedOutput],Array(6).fill(null));
    }
    assert.equal(d.periods.reduce((a,x)=>a+(x.count||0),0),count);
    assert.equal(d.groups.reduce((a,x)=>a+x.count,0),count);
  }
  assert.equal(stats({role:'main',model:'beta'}).total.count,0);
  assert.equal(stats({role:'agent',project:'unknown'}).total.total,210);
  assert.equal(stats({role:'agent',project:'current'}).roles,1);
  assert.equal(stats({role:'agent',project:'current'}).periods.length,0);
  assert.equal(stats({project:'current'}).agentCount,0);
  assert.equal(stats({project:'unknown'}).descendants.total,210);
  const filtered=stats({model:'beta',effort:'high',from:'2026-01-01'});
  assert.equal(filtered.total.total,106);
  assert.deepEqual(filtered.agents.map(x=>x.total),[2,104]);
  assert.equal(filtered.primary.total,null);
  assert.equal(filtered.total.samples,0);
  for (const agentStatus of ['off','pending','partial','ready']) {
    source.agentStatus=agentStatus;
    const d=stats();
    assert.equal(d.agentStatus,agentStatus);
    assert.equal(d.total.total,['off','pending'].includes(agentStatus)?220:430);
  }
  assert.equal(summarize({...source,responses:[main]},options).total.total,220);
});

test('L14 bounded anonymous agent breakdown never limits the filtered total',()=>{
  const responses=Array.from({length:260},(_,i)=>({agent:'private-'+i,model:'alpha',effort:'max',
    at:origin.toISOString(),usage:{input:i,output:1,total:i+1,cached:null,reasoning:null}}));
  const d=summarize({responses,agentStatus:'partial',insights:{}},{});
  assert.equal(d.agentCount,260);
  assert.equal(d.agents.length,256);
  assert.equal(d.total.total,260*261/2);
  assert.equal(d.descendants.total,d.total.total);
  assert.equal(d.descendants.count,260);
  assert.equal(d.primary.total,null);
  assert.doesNotMatch(JSON.stringify(d),/private-/);
});

test('L15 filtered pricing stays aligned with anonymized rows and the live popover never inherits child usage',async()=>{
  const options={...defaults,scope:'thread',speed:false,compaction:false,modelCache:false};
  const l=ledger(options);
  row(l,1,'main','alpha',100,0,20);
  const s=l.view({}),main=l.analysis.responses[0];
  const child={...main,agent:'PRIVATE-A',model:'beta',project:'unknown'};
  const x={...l.analysis,agentStatus:'ready',responses:[main,{...child,effort:'low'},
    {...child,agent:'PRIVATE-B',model:'gamma'},child]};
  s.localStats=summarize(x,l.modules,{effort:'high'});
  const book={threshold:10000,rates:{alpha:{short:{input:1,output:5}},beta:{short:{input:5,output:10}}}};
  const priced=priceSnapshot(s,l,options,book,x),p=priced.pricing;
  assert.equal(p.cost.count,1);
  assert.equal(p.detail.count,3);
  assert.equal(p.detail.priced,2);
  assert.equal(p.detailPrimary.usd,p.cost.usd);
  assert.equal(p.detailDescendants.usd,.0007);
  assert.deepEqual(p.detailAgents.map(c=>c.usd),[null,.0007]);
  for(const [role,count,pricedCount] of [['agent',2,1],['main',1,1]]) {
    const slice={...s,localStats:summarize(x,l.modules,{effort:'high',role})};
    const filtered=priceSnapshot(slice,l,options,book,x).pricing;
    assert.deepEqual([filtered.detail.count,filtered.detail.priced,filtered.cost.count],[count,pricedCount,1]);
  }
  p.detailAgents[1].owner='PRIVATE-A';
  priced.localStats.agents[0].agent='PRIVATE-B';
  const w=new IsolatedWidget(null);let raw;
  w.evaluate=async code=>{raw=code;return true;};
  await w.update(id,priced,options,1);
  assert.match(raw,/"agentCount":2/);
  assert.match(raw,/"detailAgents":/);
  assert.doesNotMatch(raw,/PRIVATE|"owner"|"agent":/);
});

test('L16 day slots preserve the selected response set, zeroes, missing periods and real-time boundaries',()=>{
  const at=(h,m,s=0)=>new Date(2026,11,1,h,m,s).toISOString();
  const row=(time,input=500,cached=100,output=30)=>({at:time,model:'alpha',effort:'high',
    usage:{input,cached,output,nonCached:input-cached,total:input+output,reasoning:0}});
  const source={responses:[row(at(10,30),100,20,0),row(at(10,0),200,50),row(at(10,14,59),300,150)],
    turns:[{at:at(10,5),model:'alpha',effort:'high',rate:4,durationMs:5000,output:20}],
    installs:[at(10,11)],insights:{}};
  const view=q=>summarize(source,{speed:true,compaction:true},q,new Date(at(10,32)));
  const d=view(),slots=d.intraday.periods;
  assert.equal(d.intraday.grain,'quarter');
  assert.equal(d.intraday.day,'2026-12-01');
  assert.deepEqual(slots.map(x=>[x.period,x.count,x.agentCount,x.input,x.output,x.hitPct,x.covered,x.current]),
    [['10:00',2,0,500,60,40,true,false],['10:15',null,0,null,null,null,false,false],['10:30',1,0,100,0,20,true,true]]);
  assert.deepEqual(slots.map(p=>[p.compactions,p.samples,p.rate]),[[1,1,4],[null,null,null],[0,0,null]]);
  assert.equal(slots[0].start,Date.parse(at(10,0)));
  assert.equal(slots.at(-1).end,Date.parse(at(10,45)));
  assert.equal(slots[0].end,slots[1].start);
  const later=summarize(source,{speed:true,compaction:true},{},new Date(at(10,45)));
  assert(!later.intraday.periods.some(p=>p.current || p.partial));
  const hour=view({slot:'hour'});
  assert.equal(hour.intraday.grain,'hour');
  assert.equal(hour.intraday.periods.length,1);
  assert.equal(hour.intraday.periods[0].count,3);
  assert.deepEqual(hour.periods,d.periods);
  assert.deepEqual(view({slot:'invalid'}).intraday,d.intraday);
  assert.equal(view({grain:'week'}).intraday,undefined);
  assert.equal(view({grain:'month'}).intraday,undefined);
  assert.equal(view({model:'other'}).intraday,undefined);
  assert.equal(view({from:'2026-11-29'}).periods.length,3);
  const extended={...source,responses:[...source.responses,row(at(16,0))]};
  const auto=summarize(extended,{});
  assert.equal(auto.intraday.grain,'hour');
  assert.equal(auto.intraday.periods.length,7);
  assert.equal(summarize(extended,{},{slot:'quarter'}).intraday.periods.length,25);
  assert.equal(summarize({...source,responses:[row(at(10,0))]},{}).intraday.periods.length,1);
  assert.equal(summarize({...source,responses:[row(at(10,0)),row(at(25,0))]},{}).intraday,undefined);
});

test('L17 historical clipping does not mark a week current and drill windows stay inside both calendar bounds',()=>{
  const day=n=>+new Date(2026,11,n);
  const source={responses:[1,9].map(n=>({at:new Date(day(n)).toISOString(),usage:{input:1,output:1,total:2}})),insights:{}};
  const view=(grain,today=27)=>summarize(source,{}, {grain,from:'2026-12-01',to:'2026-12-09'},new Date(day(today)));
  assert.deepEqual(view('week').periods.map(x=>[x.period,x.partial,x.current,x.start,x.end]),
    [['2026-11-30',true,false,day(1),day(7)],['2026-12-07',true,false,day(7),day(10)]]);
  assert.equal(view('week',9).periods.at(-1).current,true);
  assert.deepEqual(view('month').periods.map(x=>[x.start,x.end,x.partial,x.current]),[[day(1),day(10),true,true]]);
  assert.deepEqual(view('day').periods.map(x=>x.end-x.start),Array.from({length:9},(_,i)=>day(i+2)-day(i+1)));
});

test('L18 missing and repeated local hours have distinct half-open UTC windows and no invented DST readings',()=>{
  const before=process.env.TZ;
  try {
    process.env.TZ='America/New_York';
    const slots=(a,b,slot)=>summarize({responses:[a,b].map(at=>({at,usage:{input:1,output:1,total:2}})),insights:{}},{},{slot});
    const spring=slots('2026-03-08T06:59:59Z','2026-03-08T07:00:00Z','quarter');
    assert.deepEqual(spring.intraday.periods.map(x=>x.period),['01:45','03:00']);
    assert.equal(spring.periods[0].end-spring.periods[0].start,23*3600000);
    const fall=slots('2026-11-01T05:30:00Z','2026-11-01T06:30:00Z','hour');
    assert.deepEqual(fall.intraday.periods.map(x=>[x.period,x.count]),[['01:00',1],['01:00',1]]);
    assert.equal(fall.periods[0].end-fall.periods[0].start,25*3600000);
    assert.equal(fall.intraday.periods[0].end,fall.intraday.periods[1].start);
    assert.equal(fall.intraday.periods[1].start,Date.parse('2026-11-01T06:00:00Z'));
  } finally {
    if (before==null) delete process.env.TZ;
    else process.env.TZ=before;
  }
});
