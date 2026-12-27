import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {readFile} from 'node:fs/promises';
import {Ledger,quotaPlan} from '../src/telemetry.mjs';

const source=await readFile(new URL('../src/quota-ui.js',import.meta.url),'utf8');
const calc=runInNewContext(source+'\nquotaPace');
const now=Date.parse('2026-12-13T06:30:00Z'),day=86400000;
const iso=n=>new Date(n).toISOString();
const row=(pct,days=3.5)=>({remainingPct:pct,minutes:10080,resetsAt:iso(now+day*days),
  observed:[iso(now-day/4),iso(now-day/8),iso(now)],history:[(100-pct)*13/14,(100-pct)*27/28,100-pct]});
test('weekly pace estimates a time budget using percentage points at the observation',()=>{
  const p=calc(row(62),iso(now),now);
  assert.equal(p.expected,50);assert.equal(p.delta,12);
  assert.equal(p.budget.toFixed(1),'17.7');assert.equal(p.rate.toFixed(1),'10.9');
  assert(!p.fast && p.forecast>3.5);
  const fast=calc(row(32),iso(now),now);
  assert(fast.fast);assert.equal(fast.forecast.toFixed(1),'1.6');
  assert(!calc(row(50),iso(now),now).fast);
});
test('recent spending and remaining balance use separate comparisons without relaxing the alert threshold',()=>{
  const highBalance={...row(62),history:[26,32,38]};
  const p=calc(highBalance,iso(now),now);
  assert.equal(p.delta,12);
  assert.equal(p.rate,48);
  assert.equal(p.allowance,62/14);
  assert.equal(p.allowance.toFixed(1),'4.4');
  assert(p.over&&!p.fast);
  assert.equal(p.forecast,null);
  const shorter=calc({...highBalance,observed:[iso(now-day/8),iso(now-day/16),iso(now)]},iso(now),now);
  assert.equal(shorter.allowance,p.allowance/2);
  assert.equal(shorter.budget,p.budget);
  const recovering=calc({...row(35),history:[63,64,65]},iso(now),now);
  assert.equal(recovering.delta,-15);
  assert.equal(recovering.allowance,2.5);
  assert(!recovering.over&&!recovering.fast);
  assert.equal(recovering.forecast,null);
  const exact=calc({...row(42),history:[55,56,58]},iso(now),now);
  assert.equal(exact.allowance,3);
  assert(!exact.over&&!exact.fast);
});
test('time alone never improves a budget or projection and stale samples stop predicting',()=>{
  const w=row(32);
  const fresh=calc(w,iso(now),now);
  assert.deepEqual(calc(w,iso(now),now+1200000),fresh);
  const stale=calc(w,iso(now),now+1800001);
  assert(stale.stale&&!stale.fast);
  assert(!stale.over);assert.equal(stale.allowance,null);
  assert.equal(stale.budget,null);assert.equal(stale.forecast,null);assert.equal(stale.expected,50);
});
test('no projections without a suitable weekly boundary, in the first six hours, final day or below 2% used',()=>{
  for(const w of [row(100),row(99),row(1,6.9),row(33,.99),row(0)]){
    const p=calc(w,iso(now),now);
    assert.equal(p.forecast,null);
    assert.equal(p.allowance,null);
    assert(!p.over);
  }
  for(const w of [row(55,0),row(50,8),{...row(25),minutes:300},{...row(50),resetsAt:null},row(-1),row(Infinity)])
    assert.equal(calc(w,iso(now),now),null);
  assert.equal(calc(row(6),null,now),null);
  assert.equal(calc(row(6),iso(now+120000),now),null);
  assert.equal(calc(row(20,.25),iso(now),now).budget,null);
});
test('public plan variants and adjacent reset seconds preserve ordered weekly samples only within both windows',()=>{
  const id='aaaaaaaa-1111-4222-8333-000000000001',log=new Ledger(id);
  log.apply({type:'session_meta',timestamp:iso(now),payload:{id}});
  const send=(sec,drift,plan='prolite')=>log.apply({type:'event_msg',timestamp:iso(now+sec*1000),
    payload:{type:'token_count',rate_limits:{limit_id:'codex',plan_type:plan,
      primary:{window_minutes:10080,used_percent:30+sec,resets_at:(now+3.5*day)/1000+drift}}}});
  const win=()=>log.view().windows[0].windows[0];
  for(const p of ['promax','prolite','ent26','edu_plus','self_serve_business_prolite'])assert.equal(quotaPlan(p),p);
  assert.equal(quotaPlan('private-123456'),null);
  send(0,0);send(1,1);send(2,0);
  assert.deepEqual(win().history,[30,31,32]);assert.deepEqual(win().observed,[iso(now),iso(now+1000),iso(now+2000)]);
  send(3,2);assert.equal(win().history,undefined);
  send(4,2,'promax');assert.equal(win().history,undefined);
  send(5,2+7*86400);assert.equal(win().history,undefined);
});
test('forecast needs same-cycle, ordered, sustained balance loss without gaps or conflicting evidence',()=>{
  const a=row(35);
  for(const invalid of [{observed:undefined},{observed:[iso(now-day*4),iso(now-day/8),iso(now)]},
    {history:[65,65,65]},{history:[58,70,65]},{history:[56,62,66]},
    {observed:[iso(now-day),iso(now-day/8),iso(now)]},{observed:[iso(now-10),iso(now-5),iso(now)]},
    {historyLimited:true},{history:[62,64]}]){
    const p=calc({...a,...invalid},iso(now),now);
    assert.equal(p.forecast,null,JSON.stringify(invalid));
    assert.equal(p.allowance,null);
    assert(!p.over);
    assert(!p.fast);
  }
  assert(calc(row(45),iso(now),now).fast,'five percentage points behind');
  assert(!calc(row(45.1),iso(now),now).fast,'unrounded gap');
});

test('an early drop survives twelve and then hundreds of unchanged current-session quota reports',()=>{
  const id='aaaaaaaa-1111-4222-8333-000000000001',log=new Ledger(id);
  log.apply({type:'session_meta',timestamp:iso(now-day),payload:{id}});
  for(let i=0;i<=500;i++)log.apply({type:'event_msg',timestamp:iso(now-(500-i)*60000),
    payload:{type:'token_count',rate_limits:{limit_id:'codex',plan_type:'plus',
      primary:{window_minutes:10080,used_percent:i<3?2:35,resets_at:(now+day)/1000}}}});
  const w=log.view().windows[0].windows[0];
  assert.equal(w.history.length,w.observed.length);
  assert(w.history.length<=320);
  assert.equal(w.history[0],2);
  assert.equal(w.observed[0],iso(now-500*60000));
  assert.equal(w.observed.at(-1),iso(now));
  assert.equal(w.observed[w.history.indexOf(35)],iso(now-497*60000));
});

test('the weekly usage link accepts a one-second spread but never chains unrelated cycles',()=>{
  const same=runInNewContext(source+'\nsameQuotaCycle');
  assert(same([now,now+1000]));
  assert(!same([now,now+1000,now+2000]));
  assert(!same([]));
});

const {matchesLocalCycle,mergeQuotaGroups}=runInNewContext(source+'\n;({matchesLocalCycle,mergeQuotaGroups})');
const bucket=(windows,overrides={})=>({id:'codex',plan:'plus',at:iso(now-1000),windows,...overrides});
const week={...row(50),name:'secondary',usedPct:50};
test('live alignment requires the same product, plan and active period with at most a minute of drift',()=>{
  const local=[bucket([week])],end=Date.parse(week.resetsAt);
  const matches=(change,group)=>matchesLocalCycle([bucket([{...week,...change}],group)],local,now);
  for(const ms of [-60000,0,60000])assert(matches({resetsAt:iso(end+ms)}));
  for(const ms of [-60001,60001])assert(!matches({resetsAt:iso(end+ms)}));
  for(const override of [{id:'other'},{id:null},{plan:null},{plan:'pro'}])assert(!matches({},override));
  assert(!matchesLocalCycle(local,[],now));
  assert(!matches({minutes:10079}));
  for(const change of [{minutes:0},{minutes:null},{resetsAt:null},{resetsAt:iso(now)},{resetsAt:iso(now+8*day)}]){
    const invalid=[bucket([{...week,...change}])];
    assert(!matchesLocalCycle(invalid,invalid,now));
  }
});
test('only aligned newer observations change a balance, retaining the session cycle and its history',()=>{
  const short={name:'primary',minutes:300,remainingPct:74,usedPct:26,resetsAt:iso(now+3600000)};
  const weekly={...week,history:[30,50],observed:[iso(now-5000),iso(now-1000)]};
  const local=[bucket([short,weekly])],before=JSON.stringify(local);
  const other={...short,resetsAt:iso(now+7200000),remainingPct:5,usedPct:95};
  const live={...week,name:'primary',remainingPct:12,usedPct:88,resetsAt:iso(Date.parse(week.resetsAt)+60000)};
  const groups=at=>[bucket([other,live],{at,blocked:true})];
  const query=groups(iso(now));
  assert(matchesLocalCycle(query,local,now));
  const [first,second]=mergeQuotaGroups(query,local,now)[0].windows;
  assert.deepEqual(first,short);
  assert.equal(second.liveAt,iso(now));
  assert.equal(second.liveBlocked,true);
  assert.equal(second.reportedPct,50);
  assert.equal(second.remainingPct,12);
  assert.equal(second.usedPct,88);
  for(const k of ['resetsAt','minutes','name','history','observed'])assert.deepEqual(second[k],weekly[k]);
  assert.equal(JSON.stringify(local),before);
  for(const at of [iso(now-1000),iso(now-2000)])
    assert.equal(JSON.stringify(mergeQuotaGroups(groups(at),local,now)),before);
});

test('overview separates natural alerts and rolling reference periods, distinguishes missing, partial and zero, converts USD once',async()=>{
  const center=await readFile(new URL('../src/center.js',import.meta.url),'utf8');
  const progress=runInNewContext(center+'\nbudgetProgress');
  const sample={usd:20,priced:2,count:2};
  const prefs={currency:'CNY',budgetEnabled:true,budgetAmount:'175',subFee:'70'};
  for(const [budgetPeriod,periods] of [['day',['today']],['week',['week','7']],['month',['month','30']]]){
    const get=(t,period,fx=7)=>progress(t,{fx},period,{...prefs,budgetPeriod});
    for(const period of periods){
      assert.equal(get(sample,period).progress,80);
      assert.equal(get(sample,period).rolling,['7','30'].includes(period));
      assert.equal(get(sample,period).multiple,budgetPeriod==='month'?2:null);
      assert.equal(get({...sample,priced:1},period).partial,true);
      assert.equal(get({...sample,usd:0},period).progress,0);
      assert.equal(get({...sample,usd:0},period).multiple,null);
      assert.equal(get({...sample,priced:0},period),undefined);
      assert.equal(get({...sample,usd:null},period),undefined);
      assert.equal(get(sample,period,null),undefined);
      assert.equal(get(sample,period,0),undefined);
    }
    assert.equal(get(sample,'custom').progress,null);
    assert.equal(get(sample,'yesterday').progress,null);
  }
  for(const extra of [{budgetEnabled:false},{budgetAmount:''},{budgetPeriod:'month'}])
    assert.equal(progress(sample,{},'today',{...prefs,currency:'USD',budgetPeriod:'day',...extra}).progress,null);
  assert.equal(progress(sample,{fx:7},'today',{...prefs,budgetPeriod:'day',budgetAmount:'20',currency:'USD'}).progress,100);
});

test('independent currencies need only the applicable FX rate and alerts follow the local calendar',async()=>{
  const center=await readFile(new URL('../src/center.js',import.meta.url),'utf8');
  const {budgetProgress,alertPeriod}=runInNewContext(center+'\n({budgetProgress,alertPeriod})');
  const t={priced:1,count:2,usd:10};
  const values={budgetEnabled:true,budgetPeriod:'month',budgetAmount:'70',subFee:'5',budgetCurrency:'CNY',subFeeCurrency:'USD'};
  for(const currency of ['USD','CNY']){
    const prefs={...values,currency};
    const data=budgetProgress(t,{fx:7},'month',prefs);
    assert.equal(data.progress,100);
    assert.equal(data.multiple,2);
    assert(data.partial);
    for(const fx of [0,undefined,null,NaN,-1,Infinity]){
      const partial=budgetProgress(t,{fx},'month',prefs);
      assert.equal(partial.progress,null);
      assert.equal(partial.multiple,2);
      const other=budgetProgress(t,{fx},'month',{...prefs,budgetCurrency:'USD',subFeeCurrency:'CNY'});
      assert.equal(other.progress,100*10/70);
      assert.equal(other.multiple,null);
    }
  }
  for(const [day,month,week] of [['2023-12-31','2023-12','2023-12-25'],['2024-01-01','2024-01','2024-01-01'],
    ['2024-12-31','2024-12','2024-12-30'],['2025-01-01','2025-01','2024-12-30'],['2025-01-06','2025-01','2025-01-06']]){
    const at=new Date(day+'T00:00:00');
    for(const [cycle,key] of [['day',day],['week',week],['month',month]]){
      assert.equal(alertPeriod({cycle},at),key);
      assert.equal(alertPeriod({cycle,rolling:true},at),null);
    }
  }
});
