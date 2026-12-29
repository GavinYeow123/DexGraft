import assert from 'node:assert/strict';
import test from 'node:test';
import {markRequestSignals} from '../src/request-signals.mjs';

const start=Date.UTC(2026,0,1);
const row=(i,extra={})=>{
  const r={owner:1,turn:i+1,at:new Date(start+i*1000).toISOString(),model:'demo',effort:'high',usageEffort:'high',
    input:10000,cached:9000,total:11000,usd:.125,flags:0,...extra};
  r.uncached=r.cached==null?null:r.input-r.cached;
  return r;
};
const reference=(n=5)=>Array.from({length:n},(_,i)=>row(i));

test('changes compare adjacent responses of the same owner in time order and keep snapshot order',async()=>{
  const a=row(1),b=row(2,{model:'other',usageEffort:'low',cached:0,compressedAt:start+1200});
  const c=row(1.5,{owner:2,turn:1,cached:0,compressedAt:start+1400});
  const rows=[b,c,a];
  await markRequestSignals(rows);
  assert.deepEqual(rows.map(r=>r.flags),[1|2|16|32|64,0,0]);
  assert.equal(rows[0],b);
  assert.deepEqual([b.previousRate,b.previousUncached],[.9,1000]);
  assert.deepEqual(Object.keys(b).filter(k=>!Object.hasOwn(a,k)).sort(),['compressedAt','previousRate','previousUncached']);
});

test('missing usage, tiny inputs, gaps, ties, stale markers and long intervals do not manufacture cache changes',async()=>{
  for (const [a,b] of [
    [row(1,{cached:null}),row(2,{cached:0})],
    [row(1),row(2,{cached:null})],
    [row(1),row(2,{input:1000,cached:0})],
    [row(1,{input:0,cached:0}),row(2,{cached:0})],
    [row(1),row(2,{gap:true,cached:0,model:'other',compressedAt:start+1500})],
    [row(1),row(1,{cached:0,usageEffort:'low'})],
    [row(1),row(2,{compressedAt:start+1000})],
    [row(1),row(2,{compressedAt:start+2100})],
    [row(1),row(902,{cached:0,model:'other'})],
    [row(1),row(2,{usageEffort:null,effort:'low'})],
    [row(1,{owner:0}),row(2,{owner:0,cached:0})]
  ]) {
    await markRequestSignals([a,b]);
    assert.equal(b.flags,0);
    assert.equal(b.previousRate,undefined);
  }
});

test('drop, surge and nearby events are independent and include exact boundaries',async()=>{
  const rows=[row(0),row(900,{cached:6000}),row(901,{input:30000,cached:17808}),
    row(902,{input:30000,cached:17808,model:'other',compressedAt:start+901500})];
  await markRequestSignals(rows);
  assert.deepEqual(rows.map(r=>r.flags),[0,1,2,16|32]);
  assert.equal(rows[2].previousUncached,4000);
  assert.equal(rows[3].previousRate,undefined);
});

test('high consumption compares whole native turns, repeat count and pricing independently',async()=>{
  const expensive=Array.from({length:6},(_,i)=>row(5+i,{turn:6}));
  const rows=[...reference(),...expensive,row(12,{total:33000,usd:null}),row(13,{usd:.375})];
  await markRequestSignals(rows);
  assert(rows.slice(0,5).every(r=>r.flags===0));
  for (const r of expensive) {
    assert.equal(r.flags,4|8);
    assert.deepEqual([r.totalRatio,r.costRatio,r.countRatio],[6,6,6]);
  }
  assert.deepEqual([rows.at(-2).flags,rows.at(-2).totalRatio,rows.at(-2).costRatio],[4,3,undefined]);
  assert.deepEqual([rows.at(-1).flags,rows.at(-1).totalRatio,rows.at(-1).costRatio],[4,undefined,3]);
});

test('unassigned, mixed or incomplete turns and unknown prices cannot supply a comparable sample',async()=>{
  for(const bad of [{unknown:true},{usageEffort:null},{model:null},{model:'other'},{owner:2},{usageEffort:'other'},{gap:true}]) {
    const rows=[...reference(4),row(4,bad),row(5,{total:90000,usd:5})];
    await markRequestSignals(rows);
    assert.equal(rows.at(-1).flags & 12,0);
  }
  const rows=[...reference(4),row(4),row(5,{turn:5,model:'other'}),row(6,{total:90000,usd:5})];
  await markRequestSignals(rows);
  assert.equal(rows.at(-1).flags & 12,0);
  const missing=[...reference(4),row(4,{usd:null}),row(5,{usd:5})];
  await markRequestSignals(missing);
  assert.equal(missing.at(-1).flags,0);
  const partial=[...reference(),row(5,{usd:5}),row(6,{turn:6,usd:null})];
  await markRequestSignals(partial);
  assert.equal(partial.at(-1).flags,0);
});

test('overlapping, interrupted and concurrent turns do not contribute to earlier baselines',async()=>{
  const rows=[...reference(4),row(4),row(5,{total:90000}),row(6,{turn:5}),row(7,{turn:6})];
  await markRequestSignals(rows);
  assert.equal(rows.at(-1).flags,0);
  const tied=[...reference(),row(4,{turn:6,total:90000})];
  await markRequestSignals(tied);
  assert.equal(tied.at(-1).flags,0);
  for (const prior of [{ended:start+8000,outcome:'task_complete'},{outcome:'turn_aborted'},{outcome:'error'}]) {
    const concurrent=[...reference(4),row(4,prior),row(6,{started:start+5000,total:90000})];
    await markRequestSignals(concurrent);
    assert.equal(concurrent.at(-1).flags,0);
  }
  const gap=[...reference(),row(5,{total:90000}),row(6,{turn:6,gap:true}),row(7,{total:90000})];
  await markRequestSignals(gap);
  assert(gap.every(r=>r.flags===0));
});

test('the median is bounded to recent turns, robust to one outlier and conservative near zero',async()=>{
  const recent=reference(41);
  for(const r of recent.slice(0,21))r.total=1e6;
  recent.push(row(42,{total:34000}));
  await markRequestSignals(recent);
  assert.equal(recent.at(-1).totalRatio,34000/11000);
  const tiny=reference().map(r=>({...r,usd:0,total:50}));
  tiny.push(row(5,{usd:1,total:1000}));
  await markRequestSignals(tiny);
  assert.equal(tiny.at(-1).flags,0);
});

test('revocation cancels both before entry and between chunks in a large owner',async()=>{
  const stop=new AbortController();
  stop.abort();
  await assert.rejects(markRequestSignals([],stop.signal),{name:'AbortError'});
  const next=new AbortController(),rows=reference(10000);
  setImmediate(()=>next.abort());
  await assert.rejects(markRequestSignals(rows,next.signal),{name:'AbortError'});
});
