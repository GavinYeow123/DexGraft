// This API takes *already matched* response measurements. Never pass a turn
// envelope or infer a duration from report times, elapsed TTFT, or item events.
const positive=n=>Number.isFinite(n) && n>0;
const outputOK=n=>Number.isSafeInteger(n) && n>0;
const validMs=n=>positive(n) && n<=Number.MAX_SAFE_INTEGER;
const unavailable=reason=>({basis:null,rate:null,durationMs:null,wholeMs:null,
  wholeRate:null,streamingMs:null,firstTokenMs:null,reason});

export function measure({output,streamingMs=null,durationMs=null,firstTokenMs=null,
    matched=true,failed=false,aborted=false,conflict=false,clockConflict=false}={}) {
  if (!matched || conflict) return unavailable('响应归属不明或记录冲突');
  if (failed || aborted) return unavailable('请求失败或中止');
  if (!outputOK(output)) return unavailable(output===0?'输出为零':'缺少有效输出量');
  if (clockConflict || streamingMs!=null && !validMs(streamingMs) ||
      durationMs!=null && !validMs(durationMs) ||
      firstTokenMs!=null && !(firstTokenMs===0 || validMs(firstTokenMs)) ||
      durationMs!=null && (firstTokenMs??0)+(streamingMs??0)>durationMs) {
    return unavailable('同响应计时无效或冲突');
  }
  const wholeRate=durationMs==null?null:output*1000/durationMs;
  if (wholeRate!=null && !positive(wholeRate)) return unavailable('请求全程计时无效');
  let reason=null;
  if (streamingMs==null) reason=durationMs==null?'缺少同响应计时':'缺少同响应流式计时';
  else if (output>=500 && streamingMs<1500 && durationMs!=null && streamingMs/durationMs<0.06) {
    reason='疑似集中释放';
  } else if (streamingMs<500 || output<20) reason='流式不足 500 ms 或输出不足 20 Token';
  const basis=reason==null?'stream':wholeRate!=null?'whole':null;
  return {basis,rate:basis==='stream'?output*1000/streamingMs:wholeRate,
    durationMs:basis==='stream'?streamingMs:durationMs,wholeMs:durationMs,wholeRate,streamingMs,firstTokenMs,
    reason:basis==='whole'?reason+'，采用请求全程':reason};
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

// The caller supplies unique ordinary events in stable event-time order.
// A null basis is a request gap. A turn gap keeps basis='turn' and rate=null.
// Exclusions and breaks only refer to the selected family (requests or turns).
export function history(rows,model) {
  const known=typeof model==='string' && !!model && model!=='多模型';
  const same=known?rows.filter(r=>r?.model===model):[];
  const requests=same.filter(request);
  const streams=requests.filter(r=>r.basis==='stream' && valid(r));
  const long=streams.filter(sustained);
  const stream=long.length?long:streams;
  const timed=stream.length?stream:requests.filter(r=>r.basis==='whole' && valid(r));
  const turns=timed.length?[]:same.filter(r=>r.basis==='turn');
  const timeline=turns.length?turns:requests;
  const pool=timed.length?timed:turns.filter(valid);
  const basis=pool[0]?.basis??null;
  const fence=timed.length>=5?upperFence(timed):Infinity;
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
    peak=Math.max(peak,r.rate);
  }
  // Recheck at most 24 points without retaining another set of every sample.
  const points=timeline.slice(-24).map(r=>{
    const accepted=basis && r.basis===basis && valid(r) && (!long.length || sustained(r)) && !outlier(r);
    return {at:r.at,rate:accepted?r.rate:null};
  });
  return {model:known?model:null,basis,count,excluded:timeline.length-count,
    short:streams.length-stream.length,outliers:pool.length-count,
    output,durationMs,rate:count?output*1000/durationMs:null,peak,from,to,points};
}
