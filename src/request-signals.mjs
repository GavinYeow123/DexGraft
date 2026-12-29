import {setImmediate as yieldTask} from 'node:timers/promises';

// The low four bits are observations worth inspecting. Higher bits describe
// nearby events only. They carry no assertion about what caused a change.
const drop=1, surge=2, high=4, frequent=8, compression=16, modelChange=32, effortChange=64;
const adjacentMs=15*60000, windowSize=20, minimumSamples=5;
const valid=n=>Number.isSafeInteger(n) && n>=0;
const level=r=>r.usageEffort===undefined?r.effort:r.usageEffort;
const comparable=r=>valid(r.input) && r.input>0 && valid(r.cached) && r.cached<=r.input &&
  r.uncached===r.input-r.cached;

function changes(before,r,start,end) {
  if (!before || !(end>start) || r.gap) return;
  if (Number.isSafeInteger(r.compressedAt) && r.compressedAt>start && r.compressedAt<=end)
    r.flags|=compression;
  if (end-start>adjacentMs) return;
  if (before.model && r.model && before.model!==r.model) r.flags|=modelChange;
  if (level(before) && level(r) && level(before)!==level(r)) r.flags|=effortChange;
  if (!comparable(before) || !comparable(r)) return;
  const rate=before.cached/before.input;
  if (Math.min(before.input,r.input)>=4096 && rate-r.cached/r.input>=0.30-Number.EPSILON)
    r.flags|=drop;
  if (r.uncached>=before.uncached*3 && r.uncached-before.uncached>=8192) r.flags|=surge;
  if (r.flags & (drop|surge)) {
    r.previousRate=rate;
    r.previousUncached=before.uncached;
  }
}

// A median needs enough earlier measurements of this particular metric.
// Unknown prices stay out of both the numerator and the reference sample.
function ratio(history,key,value,floor,start) {
  if (value==null || value<=floor) return;
  const limit=Math.min(value/3,value-floor);
  let lower=0,known=0;
  for (const sample of history) {
    if (sample.end>=start || sample[key]==null) continue;
    known++;
    if (sample[key]<=limit) lower++;
  }
  if (known<minimumSamples || lower*2<known) return;
  const sorted=[];
  for (const sample of history)
    if (sample.end<start && sample[key]!=null) sorted.push(sample[key]);
  sorted.sort((a,b)=>a-b);
  const median=(sorted[(known-1)>>1]+sorted[known>>1])/2;
  if (median>0 && median<=limit && Number.isFinite(value/median)) return value/median;
}

function compareTurn(t,history) {
  if (history.length<minimumSamples) return;
  t.totalRatio=ratio(history,'total',t.total,20000,t.start);
  t.costRatio=ratio(history,'usd',t.usd,0.25,t.start);
  t.countRatio=ratio(history,'count',t.count,5,t.start);
}

function accumulate(turns,r,epoch,at) {
  if (r.unknown || !valid(r.turn) || !r.turn) return;
  let t=turns.get(r.turn);
  const effort=level(r);
  if (!t) {
    const start=Number.isSafeInteger(r.started) && r.started<=at?r.started:at;
    t={first:r,last:r,start,end:at,epoch,model:r.model,effort,count:0,total:0,usd:0};
    turns.set(r.turn,t);
  }
  if (!Number.isFinite(at) || r.gap || t.epoch!==epoch || !effort || !r.model || t.model!==r.model || t.effort!==effort ||
      !valid(r.total) || !valid(t.total+r.total)) t.invalid=true;
  t.last=r;
  t.end=Number.isSafeInteger(r.ended) && r.ended>=at?r.ended:at;
  t.count++;
  t.total+=r.total;
  t.usd=t.usd!=null && Number.isFinite(r.usd) && r.usd>=0?t.usd+r.usd:null;
}

// Inputs are de-duplicated, normalized UTC projections. Never reorder the
// snapshot or compare across owner boundaries, including sibling agents.
// Yield regularly, even for a single large chat. Do this once per snapshot.
export async function markRequestSignals(rows,signal) {
  signal?.throwIfAborted();
  const byOwner=new Map();
  let step=0;
  for (const r of rows) {
    if (++step%4096===0) {await yieldTask();signal?.throwIfAborted();}
    r.flags=0;
    if (!valid(r.owner) || !r.owner) continue;
    let group=byOwner.get(r.owner);
    if (!group) byOwner.set(r.owner,group={rows:[],ordered:true});
    if (group.rows.at(-1)?.at>r.at) group.ordered=false;
    group.rows.push(r);
  }
  for (const group of byOwner.values()) {
    if (group.rows.length<2) continue;
    if (!group.ordered) group.rows.sort((a,b)=>a.at<b.at?-1:a.at>b.at?1:0);
    const turns=new Map(),profiles=new Map();
    let before,previous,epoch=0;
    for (const r of group.rows) {
      if (++step%4096===0) {await yieldTask();signal?.throwIfAborted();}
      if (r.gap) epoch++;
      const at=r.atMs??Date.parse(r.at);
      changes(before,r,previous,at);
      before=r;
      previous=at;
      accumulate(turns,r,epoch,at);
    }
    // Compare at the first response, admit the turn as a reference only at
    // its last response. Overlapping turns cannot see one another's future.
    for (const r of group.rows) {
      if (++step%4096===0) {await yieldTask();signal?.throwIfAborted();}
      if (r.gap) profiles.clear();
      const t=turns.get(r.turn);
      if (!t || t.invalid || r.unknown) continue;
      if (r===t.first || r===t.last) {
        const key=t.model+'/'+t.effort;
        let history=profiles.get(key);
        if (!history) profiles.set(key,history=[]);
        if (r===t.first) compareTurn(t,history);
        // Interrupted turns may themselves be expensive, but should not
        // make an ordinary completed turn look expensive by comparison.
        if (r===t.last && (!r.outcome || r.outcome==='task_complete')) {
          if (history.length===windowSize) history.shift();
          history.push(t);
        }
      }
      if (t.totalRatio || t.costRatio) r.flags|=high;
      if (t.countRatio) r.flags|=frequent;
      if (t.totalRatio) r.totalRatio=t.totalRatio;
      if (t.costRatio) r.costRatio=t.costRatio;
      if (t.countRatio) r.countRatio=t.countRatio;
    }
  }
}
