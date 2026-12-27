import {measure,history,medianRate} from './speed.mjs';

// Use ordinary response counters only. A missing cached count is a gap,
// including when a later cumulative report happens to contain a number.
// A cached count is a subset of input, never added to the denominator.
export function addCoverage(s,r) {
  const u=r?.usage;
  if (!u || r.conflict || s.invalid) { s.invalid=true; return; }
  s.output=(s.output??0)+u.output;
  s.input=(s.input??0)+u.input;
  if (u.input && u.cached==null) s.missing=true;
  s.cached=(s.cached??0)+(u.cached??0);
}

export function verifiedInputs(s,turn) {
  if (s.invalid || !turn || turn.output!==s.output || turn.input!==s.input) return null;
  const known=!s.missing && (turn.cached==null || turn.cached===s.cached);
  return {input:s.input,cached:known?s.cached:null};
}

// Compare each completed time group so a later correction cannot conceal
// an earlier gap. Multiple records with the same time may be out of order.
function matchesInputs(t) {
  const u=t.turnUsage;
  return u && u.input===t.coverage.input && (u.cached==null || u.cached===t.coverage.cached);
}
function matchesWrites(t) {
  return t.turnUsage?.write==null || t.turnUsage.write===t.write;
}

// Inputs have already been joined in event time, scoped to one verified thread.
// Clock data may only be supplied by a separately verified, response-keyed source.
// The current 0.177.1 rollout has none. No envelope interval is a request clock.
export function analyze(facts,includeSpeed=true,speeds=null) {
  const {requests,directory}=facts.timeline;
  const groups=new Map(), responses=[], timed=[], turns=[];
  let request=null, unassigned=0, completed=0, ordinary=0;
  const metrics=new Map(), turnRates=includeSpeed && facts.modelCache?facts.comparisonRates():null;
  const latest=includeSpeed && requests.at(-1)?.record;
  const selected=latest && !latest.conflict?latest.model:null;
  let ordered=true, hasTurns=false, hasClock=false;
  for (const {record:r,effort,directory:folder} of requests) {
    const project=directory && folder?(directory===folder?'current':'other'):'unknown';
    const {at,model,output,reasoning,usage,cumulative,turn,conflict}=r;
    if (usage && !conflict) responses.push({at,model,effort,project,usage,...(r.invalidWrite?{invalidWrite:true}:{})});
    if (!includeSpeed) continue;
    const terminal=facts.terminals.get(turn);
    // No clock on ordinary rollout records. Measure the latest request for
    // diagnostics, plus actual matched clocks, never every historical gap.
    if (r===latest || r.clock && model===selected) {
      const speed=measure({...r.clock,output,conflict,failed:terminal?.failed});
      const sample={at,model:conflict?null:model,effort:conflict?null:effort,output:conflict?null:output,
        reasoning:conflict?null:reasoning,...speed};
      if (r===latest) request=sample;
      if (r.clock && !conflict && model===selected) hasClock=true;
      if (!conflict && model===selected) timed.push(sample);
    } else if (!conflict && model===selected) timed.push(r);
    if (!groups.has(turn)) groups.set(turn,{model,effort,project,sum:0,last:0,rows:[],coverage:{},write:0});
    const t=groups.get(turn);
    if (t.at && t.at!==at) {
      if (!matchesInputs(t)) t.inputGap=true;
      if (!matchesWrites(t)) t.writeGap=true;
    }
    if (usage && !conflict && !terminal?.failed) {
      ordinary++;
      t.rows.push(responses.at(-1));
      t.write+=usage.write??0;
    }
    addCoverage(t.coverage,r);
    // Tied milliseconds can contain out-of-order cumulative snapshots.
    if (t.at!==at || cumulative>t.last || cumulative===t.last && r.turnUsage?.input>=t.turnUsage?.input)
      t.turnUsage=r.turnUsage;
    if (t.model!==model || conflict) t.model=null;
    if (t.effort!==effort) t.effort=null;
    if (t.project!==project) t.project='unknown';
    if (t.at!==at && t.sum!==t.last) t.invalid=true;
    t.sum+=output;
    if (output==null || !usage || !r.turnUsage || cumulative<output || cumulative<t.last && at!==t.at) t.invalid=true;
    t.at=at;
    t.last=Math.max(t.last,cumulative);
  }
  const last=speeds?.ordered().findLast(t=>t.ended);
  let comparable;
  for (const [key,end] of facts.terminals) {
    const t=groups.get(key);
    if (end.at && !end.failed && t?.rows.length && !t.coverage.invalid) completed++;
    // The model and the complete numerator must be evidenced by this turn.
    // Never divide a mixed or partially observed completion across its requests.
    if (!t?.model || !end.at) { unassigned++; continue; }
    const incomplete=t.invalid || t.sum!==t.last;
    if (incomplete) unassigned++;
    const {model,project,effort}=t;
    const {durationMs,at}=end;
    const valid=!incomplete && !end.failed && durationMs>0 && t.last>0;
    const sample={at,model,project,effort,basis:'turn',output:t.last,durationMs:valid?durationMs:null,
      rate:valid?t.last*1000/durationMs:null};
    if (turns.at(-1)?.at>at) ordered=false;
    turns.push(sample);
    if (model===selected) hasTurns=true;
    if (valid) {
      const gap=facts.incompleteTurns?.has(key);
      if (!gap && turnRates?.has(key)) turnRates.set(key,sample.rate);
      if (model===selected) {
        metrics.set(sample,{t,end,gap,key});
        if (!gap && key===latest.turn && key===last?.id && last.sample?.model===model &&
            last.sample.at===at && last.sample.output===sample.output && last.sample.durationMs===durationMs)
          comparable=sample;
      }
    }
  }
  if (!ordered) turns.sort((a,b)=>a.at<b.at?-1:a.at>b.at?1:0);
  const model=request?.model??null;
  const h=history(!hasTurns?timed:hasClock?[...timed,...turns]:turns,model,request?.effort,request?.basis);
  // Exclude the evaluated turn and any tied or ambiguous completion. A
  // cross-effort fallback is informative history, never a comparison pool.
  if (h.basis==='turn' && h.effort && comparable?.effort===h.effort && comparable.at===h.to) {
    const past=turns.filter(r=>r.model===h.model && r.effort===h.effort && r.at<comparable.at &&
      metrics.has(r) && !metrics.get(r).gap);
    if (past.length>=3) {
      let output=0,ms=0;
      for (const turn of past) { output+=turn.output; ms+=turn.durationMs; }
      h.prior={count:past.length,rate:output*1000/ms,median:medianRate(past)};
    }
  }
  // Keep only references to the selected turns' anonymous rows, in Node.
  // A later price change can reprice each response without re-reading logs.
  const trendRows=new Map();
  // Select by the same model and completion order as history. Match by the
  // actual sample, never by an array index, timestamp or re-used response ID.
  const trend=h.model && h.basis==='turn'?turns.filter(r=>r.model===h.model && (!h.effort || r.effort===h.effort)).slice(-24).map(sample=>{
    const {at,rate,output,durationMs}=sample;
    const row=metrics.get(sample);
    if (!row) return {at,rate:null};
    const {t,end,gap,key}=row;
    const inputs=gap || t.inputGap?null:verifiedInputs(t.coverage,t.turnUsage);
    const point={at,rate,output,durationMs,...inputs,
      firstTokenMs:end.firstTokenMs,toolCalls:end.toolCalls,responses:gap?null:t.rows.length};
    const reply=!gap && speeds?.historicalReply(key,sample);
    if (reply) point.reply={output:reply.output,durationMs:reply.durationMs,rate:reply.rate};
    if (point.cached!=null && !t.writeGap && matchesWrites(t)) trendRows.set(point,t.rows);
    return point;
  }):[];
  const counts={turns:ordinary?completed:null,responses:ordinary||null};
  return {responses,turns,turnRates,trendRows,installs:facts.installs,
    excludedAt:facts.timeline.excludedAt?.slice(),insights:{request,history:h,unassigned,trend,counts,
    conflicts:facts.conflicts,unplaced:facts.unplaced,excluded:facts.excluded}};
}

