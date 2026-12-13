// A separate event-time view. Never mutate the ring/speed cursors to accept a
// delayed row. Raw keys and directory labels are local to one primary ledger.
const history=32;
const earlier=(a,b)=>a.at<b.at?-1:a.at>b.at?1:a.order-b.order;
const finite=n=>Number.isSafeInteger(n) && n>=0;
const ratio=(n,d)=>finite(n) && d>0?100*n/d:null;
// These are independent snapshots. Never add them. A field cannot be lower
// than its response, its last valid reading or a nested turn's reading.
const counters=['input','output','total','cached','nonCached','reasoning','write'];
function cumulative(t,u,prior,turn) {
  if (!t || counters.some(k=>finite(t[k]) && (t[k]<u[k] || t[k]<prior[k] || t[k]<turn?.[k]))) return null;
  for (const k of counters) if (finite(t[k])) prior[k]=t[k];
  return t;
}
function markerKey(p,checkpoint) {
  if (!checkpoint && p.item?.id) return 'item/'+p.item.id;
  const w=p.window_id;
  if (typeof w==='string' && /^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(w)) {
    return 'window/'+w.toLowerCase();
  }
  if (w?.salt==='window' && finite(w.ordinal) && finite(w.value)) return 'window/'+w.ordinal+'/'+w.value;
  return null;
}
function delta(a,b) {
  const out={};
  for (const k of ['input','cached','nonCached','output','total','reasoning','write']) {
    out[k]=finite(a?.[k]) && finite(b?.[k])?b[k]-a[k]:null;
  }
  const before=ratio(a?.cached,a?.input), after=ratio(b?.cached,b?.input);
  out.hitPct=before!=null && after!=null?Number((after-before).toFixed(6)):null;
  return out;
}
const change=(a,b)=>{
  const model=a?.model && b.model && a.model!==b.model;
  const effort=a?.effort && b.effort && a.effort!==b.effort;
  return model && effort?'both':model?'model':effort?'effort':null;
};

export class ModelCache {
  rows=[];
  terminals=new Map();
  installs=[];
  finish(p,at,id,success,toolCalls=null) {
    if (!id) return;
    const prior=this.terminals.get(id);
    const durationMs=finite(p.duration_ms) && p.duration_ms>0?p.duration_ms:null;
    const first=p.time_to_first_token_ms;
    const firstTokenMs=durationMs && finite(first) && first<=durationMs?first:null;
    const failed=!success;
    if (prior) {
      if (!failed && prior.durationMs===durationMs) {
        if (firstTokenMs==null || prior.firstTokenMs===firstTokenMs || prior.clockConflict) return;
        if (prior.firstTokenMs!=null) prior.clockConflict=true;
        prior.firstTokenMs=prior.clockConflict?null:firstTokenMs;
        this.cached=null;
        return;
      }
      if (failed) prior.failed=true;
      prior.durationMs=null;
    } else this.terminals.set(id,{at,durationMs,firstTokenMs,toolCalls,failed});
    this.cached=null;
  }
  toolGap(id) {
    const end=this.terminals.get(id);
    if (end?.toolCalls==null) return;
    end.toolCalls=null;
    this.cached=null;
  }
  byResponse=new Map();
  checkpoints=new Set();
  markers=new Set();
  directories=new Map();
  unplaced=0;
  conflicts=0;
  bad=0;
  constructor({label,safeKey,usage,same}) {
    Object.assign(this,{label,safeKey,usage,same});
  }
  directory(path) {
    if (typeof path!=='string' || !path || path.length>8192) return null;
    if (!this.directories.has(path)) this.directories.set(path,this.directories.size+1);
    return this.directories.get(path);
  }
  push(row) {
    this.cached=null;
    if (!row.at) {
      this.unplaced++;
      // Keep an undated break at its observed position, never date a sample
      // from file metadata or the next request.
      const previous=this.rows.at(-1);
      if (!previous) return;
      row={type:'gap',at:previous.at};
    }
    this.rows.push({...row,order:this.rows.length});
  }
  gap() { this.push({type:'gap'}); }
  unattributed(at) { this.bad++; this.push({type:'gap',at}); }
  setting(type,p,at) {
    const turn=this.safeKey(p.turn_id);
    const s=type==='thread'?p.thread_settings:p;
    const model=this.label(s.model), effort=this.label(s.reasoning_effort??s.effort);
    const directory=type==='turn'?this.directory(p.cwd):null;
    // No reliable event ID exists for settings. Only adjacent equal states
    // collapse in the timeline. A → B → A can all land in one millisecond.
    this.push({type,at,turn,model,effort,directory,scoped:type==='turn'?!!turn:!!p.thread_id});
  }
  response(p,at) {
    const turn=this.safeKey(p.turn_id), response=this.safeKey(p.response_id);
    if (!turn || !response) return this.unattributed(at);
    const key=turn+'/'+response;
    const usage=this.usage(p.usage), model=this.label(p.model);
    // Do not turn an invalid explicit write counter into a zero-cost cache
    // assumption. Keep the ordinary usage and speed projections unchanged.
    const invalidWrite=p.usage?.cache_write_input_tokens!=null && usage?.write==null;
    const turnUsage=this.usage(p.turn_token_usage), thread=this.usage(p.thread_token_usage);
    const prior=this.byResponse.get(key);
    const output=finite(p.usage?.output_tokens)?p.usage.output_tokens:null;
    const reasoning=finite(p.usage?.reasoning_output_tokens) && p.usage.reasoning_output_tokens<=output?
      p.usage.reasoning_output_tokens:null;
    const cumulative=finite(p.turn_token_usage?.output_tokens)?p.turn_token_usage.output_tokens:null;
    if (prior) {
      const equal=(a,b)=>a===b || this.same(a,b);
      if (!prior.conflict && (prior.invalidWrite!==invalidWrite || prior.model!==model || prior.output!==output || prior.cumulative!==cumulative || prior.reasoning!==reasoning || !equal(prior.usage,usage) ||
          !equal(prior.turnUsage,turnUsage) || !equal(prior.thread,thread))) {
        prior.conflict=true;
        this.conflicts++;
        this.cached=null;
      }
      return prior.conflict; // new envelope timestamps alone do not make a new request
    }
    const fact={type:'response',at,turn,response,model,usage,turnUsage,thread,output,reasoning,cumulative,invalidWrite};
    this.push(fact);
    this.byResponse.set(key,at?this.rows.at(-1):fact);
  }
  report(p,at) {
    if (!at || !p.info || typeof p.info.last_usage_includes_reasoning!=='boolean') return;
    const usage=this.usage(p.info.last_token_usage);
    if (!usage?.total || p.turn_id!=null && !this.safeKey(p.turn_id)) return;
    const cap=p.info.model_context_window;
    this.push({type:'report',at,turn:p.turn_id??null,usage,thread:this.usage(p.info.total_token_usage),
      includesReasoning:p.info.last_usage_includes_reasoning,capacity:finite(cap)&&cap>0?cap:null});
  }
  boundary(p,at,checkpoint,accepted,stale,confirmed) {
    const key=checkpoint && typeof p.compaction_response_id==='string' &&
      /^[\w.:-]{1,512}$/.test(p.compaction_response_id)?p.compaction_response_id:null;
    if (key) {
      if (this.checkpoints.has(key)) return;
      this.checkpoints.add(key);
      if (confirmed && at) this.installs.push(at); // even a late checkpoint can identify its own spending
      this.cached=null;
    }
    // The live cursor must reject late markers. The historical timeline can
    // still place them, but a known window/item replay must not split it again.
    const marker=markerKey(p,checkpoint);
    if (marker && !key && this.markers.has(marker)) return;
    if (marker) this.markers.add(marker);
    if (accepted || key || stale && at) this.push({type:'boundary',at});
  }
  view(branch,child) {
    if (this.cached) return this.cached;
    const timeline=this.rows.slice().sort(earlier);
    const turns=new Map(), stats=new Map(), settings=[], samples=[], requests=[];
    const threadTotals={}, claimed=new Set();
    let threadSetting=null, activeSetting=null, previous=null, directory=null, settingTurn=null;
    let compact=false, gap=false, excluded=this.bad;
    for (const r of timeline) {
      if (r.type==='boundary' || r.type==='gap') {
        if (r.type==='boundary') compact=true;
        else { gap=true; turns.clear(); threadSetting=activeSetting=settingTurn=directory=null; }
        previous=null;
        continue;
      }
      if (r.type==='thread' || r.type==='turn') {
        settingTurn=r.turn;
        if (r.type==='thread') threadSetting=r;
        else {
          if (r.turn) turns.set(r.turn,r);
          else turns.clear(); // cannot carry a stale effort across an unscoped turn
          directory=r.directory;
        }
        // Consecutive identical settings are reaffirmations. Retain the
        // time of the first observation, including settings never sampled.
        if (!activeSetting || r.model!==activeSetting.model || r.effort!==activeSetting.effort) {
          activeSetting={at:r.at,model:r.model,effort:r.effort,source:r.type,scoped:r.scoped,
            kind:change(activeSetting,r),observedAt:null};
          settings.push(activeSetting);
        }
        if (r.type==='turn' && r.turn && r.turn!==previous?.turn) previous=null;
        continue;
      }
      if (r.type==='report') {
        if (!previous || r.turn && r.turn!==previous.turn || !this.same(r.usage,previous.sample.usage)) continue;
        const s=previous.sample;
        const exact=this.same(r.thread,s.thread);
        // A replay can have a new envelope time. If an identical last/total
        // pair was already used, it cannot establish a new last-only match.
        const signature=JSON.stringify(counters.map(k=>[r.usage[k],r.thread?.[k]]));
        if (!exact && claimed.has(signature)) continue;
        // Prefer the first exact report. Replays cannot advance sample time.
        if (!s.context || exact && s.context.quality==='last-only') {
          claimed.add(signature);
          s.context={at:r.at,tokens:r.usage.total,capacity:r.capacity,includesReasoning:r.includesReasoning,
            quality:exact?'paired':'last-only'};
        }
        continue;
      }
      previous=null;
      if (this.checkpoints.has(r.response)) { excluded++; compact=true; continue; }
      const t=turns.get(r.turn);
      const later=threadSetting && (!t || earlier(t,threadSetting)<0);
      const incompatible=later && t && (t.model!==threadSetting.model || t.effort!==threadSetting.effort);
      const evidence=incompatible?threadSetting:t || threadSetting;
      const conflict=!!(r.model && evidence?.model && evidence.model!==r.model) || !!incompatible;
      const effort=!conflict && r.model && r.model===t?.model?t.effort:null;
      requests.push({record:r,effort,directory:t?.directory});
      if (r.conflict || !r.usage) { excluded++; gap=true; continue; }
      if (!stats.has(r.turn)) stats.set(r.turn,{models:new Set(),totals:{}});
      const state=stats.get(r.turn);
      const turn=cumulative(r.turnUsage,r.usage,state.totals);
      const thread=cumulative(r.thread,r.usage,threadTotals,turn);
      const sample={at:r.at,model:r.model,effort,settingAt:evidence?.at??null,settingModel:evidence?.model??null,
        settingEffort:evidence?.effort??null,source:evidence?.type??null,
        quality:conflict?'conflict':effort?'turn':evidence?'limited':'unknown',
        usage:r.usage,turn,thread,context:null,mixed:false};
      if (activeSetting?.model && activeSetting.model===r.model && !activeSetting.observedAt &&
          (!settingTurn || settingTurn===r.turn)) {
        activeSetting.observedAt=r.at;
      }
      if (r.model) state.models.add(r.model);
      previous={sample,turn:r.turn,compact,gap};
      samples.push(previous);
      compact=gap=false;
    }

    // Private full timeline, independent of all display limits and never part of a DTO.
    this.timeline={requests,directory};
    // Keep switch evidence independent of the filtered, demand-driven summary.
    const changes=[];
    let changeCount=0, before=null;
    for (const entry of samples) {
      const {sample:s,turn,compact,gap}=entry;
      s.mixed=stats.get(turn).models.size>1;
      const kind=change(before?.sample,s);
      if (kind && !gap) {
        const b=before.sample;
        const intervalMs=Date.parse(s.at)-Date.parse(b.at);
        const capacity=!!(b.context?.capacity && s.context?.capacity && b.context.capacity!==s.context.capacity);
        const basis=!!(s.context && b.context && s.context.includesReasoning!==b.context.includesReasoning);
        const contextDelta=!compact && !capacity && !basis && b.context?.capacity && s.context?.capacity?
          s.context.tokens-b.context.tokens:null;
        changes.push({kind,at:s.at,before:b,after:s,intervalMs,sameTurn:turn===before.turn,
          compact,gap,capacity,basis,contextDelta,delta:delta(b.usage,s.usage)});
        changeCount++;
        if (changes.length>history) changes.shift();
      }
      before=entry;
    }
    const settingCount=settings.filter(s=>s.kind).length;
    return this.cached={branch:!!branch,child:!!child,responses:samples.length,conflicts:this.conflicts,
      unplaced:this.unplaced,excluded,changeCount,changes,settingCount,settings:settings.slice(-history),
      latest:before?.sample??null};
  }
}
