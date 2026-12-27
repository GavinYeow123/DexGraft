import {isMultiModel,legacyReason} from './speed-labels.mjs';
export {MULTI_MODEL} from './speed-labels.mjs';

// This API takes *already matched* response measurements. Never pass a turn
// envelope or infer a duration from report times, elapsed TTFT, or item events.
const positive=n=>Number.isFinite(n) && n>0;
const outputOK=n=>Number.isSafeInteger(n) && n>0;
const validMs=n=>positive(n) && n<=Number.MAX_SAFE_INTEGER;
const unavailable=reasonCode=>({basis:null,rate:null,durationMs:null,wholeMs:null,
  wholeRate:null,streamingMs:null,firstTokenMs:null,reasonCode,reason:legacyReason(reasonCode)});

export function measure({output,streamingMs=null,durationMs=null,firstTokenMs=null,
    matched=true,failed=false,aborted=false,conflict=false,clockConflict=false}={}) {
  if (!matched || conflict) return unavailable('CONFLICT');
  if (failed || aborted) return unavailable('FAILED');
  if (!outputOK(output)) return unavailable(output===0?'ZERO_OUTPUT':'INVALID_OUTPUT');
  if (clockConflict || streamingMs!=null && !validMs(streamingMs) ||
      durationMs!=null && !validMs(durationMs) ||
      firstTokenMs!=null && !(firstTokenMs===0 || validMs(firstTokenMs)) ||
      durationMs!=null && (firstTokenMs??0)+(streamingMs??0)>durationMs) {
    return unavailable('INVALID_CLOCK');
  }
  const wholeRate=durationMs==null?null:output*1000/durationMs;
  if (wholeRate!=null && !positive(wholeRate)) return unavailable('INVALID_WHOLE');
  let reasonCode=null;
  if (streamingMs==null) reasonCode=durationMs==null?'NO_CLOCK':'NO_STREAM';
  else if (output>=500 && streamingMs<1500 && durationMs!=null && streamingMs/durationMs<0.06) {
    reasonCode='BUFFERED_TAIL';
  } else if (streamingMs<500 || output<20) reasonCode='TOO_SHORT';
  const basis=reasonCode==null?'stream':wholeRate!=null?'whole':null;
  return {basis,rate:basis==='stream'?output*1000/streamingMs:wholeRate,
    durationMs:basis==='stream'?streamingMs:durationMs,wholeMs:durationMs,wholeRate,streamingMs,firstTokenMs,
    reasonCode,reason:legacyReason(reasonCode,basis)};
}

// Only filtered request samples enter the fence. In particular, do not discard
// a fast completed turn, or trim the original usage counters on an outlier.
function upperFence(pool) {
  const sorted=pool.map(r=>r.rate).sort((a,b)=>a-b);
  function quartile(k) {
    const index=(sorted.length-1)*k/4, lo=Math.floor(index);
    return sorted[lo]+(index-lo)*(sorted[Math.ceil(index)]-sorted[lo]);
  }
  const q1=quartile(1), q3=quartile(3);
  return Math.max(q3+1.5*(q3-q1),q3*1.25);
}

const sustained=r=>r.durationMs>=3000 && r.output>=100;
const valid=r=>outputOK(r.output) && validMs(r.durationMs) && positive(r.rate) &&
  r.rate===r.output*1000/r.durationMs;
const request=r=>r.basis==null || r.basis==='stream' || r.basis==='whole';

// One vote per whole turn, independent of the duration-weighted mean.
// Sort a private list, never the timeline or the 24-point display window.
export function medianRate(rows) {
  if (!rows.length) return null;
  const rates=rows.map(r=>r.rate).sort((a,b)=>a-b);
  const mid=Math.floor(rates.length/2);
  return rates.length%2?rates[mid]:(rates[mid-1]+rates[mid])/2;
}

// The caller supplies unique ordinary events in stable event-time order.
// A null basis is a request gap. A turn gap keeps basis='turn' and rate=null.
// Exclusions and breaks only refer to the selected family (requests or turns).
export function history(rows,model,effort=null,basis=null) {
  // Prefer two comparable samples. With a single reading, broaden effort
  // only when this adds usable samples of the same timing family.
  const own=effort?poolHistory(rows,model,effort,basis):null;
  if (own?.count>=2) return {...own,effort,crossEffort:false};
  const all=poolHistory(rows,model,null,basis??own?.basis);
  if (own && all.count<=own.count) return {...own,effort,crossEffort:false};
  return {...all,effort:null,crossEffort:all.count>0};
}

function poolHistory(rows,model,effort,selectedBasis) {
  const known=typeof model==='string' && !!model && !isMultiModel(model);
  const requests=[], completed=[];
  if (known) for (const r of rows) {
    if (r?.model!==model || effort && r.effort!==effort || selectedBasis && r.basis && r.basis!==selectedBasis) continue;
    if (r.basis==='turn') completed.push(r);
    else if (request(r)) requests.push(r);
  }
  const streams=requests.filter(r=>r.basis==='stream' && valid(r));
  const long=streams.filter(sustained);
  const stream=long.length?long:streams;
  const timed=stream.length?stream:requests.filter(r=>r.basis==='whole' && valid(r));
  const turns=timed.length?[]:completed;
  const timeline=turns.length?turns:requests;
  const pool=timed.length?timed:turns.filter(valid);
  const basis=pool[0]?.basis??null;
  const fence=stream.length>=5?upperFence(stream):Infinity;
  // For a whole-request sample the rate is its own corroboration.
  const outlier=r=>r.basis==='stream' && r.rate>fence &&
    !(positive(r.wholeRate) && r.wholeRate>=0.5*r.rate);
  let count=0,output=0,durationMs=0,peak=null,from=null,to=null;
  for (const r of pool) {
    if (outlier(r)) continue;
    if (!count) from=r.at;
    count++;
    to=r.at;
    output+=r.output;
    durationMs+=r.durationMs;
    peak=peak==null?r.rate:Math.max(peak,r.rate);
  }
  // Recheck at most 24 points without retaining another set of every sample.
  const points=timeline.slice(-24).map(r=>{
    const accepted=basis && r.basis===basis && valid(r) && (!long.length || sustained(r)) && !outlier(r);
    return {at:r.at,rate:accepted?r.rate:null};
  });
  return {model:known?model:null,basis,count,excluded:timeline.length-count,
    ...(basis==='turn'?{median:medianRate(pool)}:{}),
    short:streams.length-stream.length,outliers:pool.length-count,
    output,durationMs,rate:count?output*1000/durationMs:null,peak,from,to,points};
}
