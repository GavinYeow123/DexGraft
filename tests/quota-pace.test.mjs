import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {readFile} from 'node:fs/promises';
import {Ledger,quotaPlan} from '../src/telemetry.mjs';

const source=await readFile(new URL('../src/quota-ui.js',import.meta.url),'utf8');
const calc=runInNewContext(source+'\nquotaPace');
const now=Date.parse('2026-12-13T06:30:00Z'),day=86400000;
const iso=n=>new Date(n).toISOString();
const row=(pct,days=3.5)=>({remainingPct:pct,minutes:10080,resetsAt:iso(now+day*days)});
test('weekly pace estimates a time budget using percentage points at the observation',()=>{
  const p=calc(row(62),iso(now),now);
  assert.equal(p.expected,50);assert.equal(p.delta,12);
  assert.equal(p.budget.toFixed(1),'17.7');assert.equal(p.rate.toFixed(1),'10.9');
  assert(!p.fast && p.forecast>3.5);
  const fast=calc(row(32),iso(now),now);
  assert(fast.fast);assert.equal(fast.forecast.toFixed(1),'1.6');
  assert(!calc(row(50),iso(now),now).fast);
});
test('time alone never improves a budget or projection and stale samples stop predicting',()=>{
  const w=row(32);
  const fresh=calc(w,iso(now),now);
  assert.deepEqual(calc(w,iso(now),now+1200000),fresh);
  const stale=calc(w,iso(now),now+1800001);
  assert(stale.stale&&!stale.fast);
  assert.equal(stale.budget,null);assert.equal(stale.forecast,null);assert.equal(stale.expected,50);
});
test('no projections without a suitable weekly boundary, in the first six hours, final day or below 2% used',()=>{
  for(const w of [row(100),row(99),row(1,6.9),row(33,.99),row(0)])
    assert.equal(calc(w,iso(now),now).forecast,null);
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

test('the weekly usage link accepts a one-second spread but never chains unrelated cycles',()=>{
  const same=runInNewContext(source+'\nsameQuotaCycle');
  assert(same([now,now+1000]));
  assert(!same([now,now+1000,now+2000]));
  assert(!same([]));
});
