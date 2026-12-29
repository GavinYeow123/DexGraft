import {serialize,deserialize} from 'node:v8';
import {deflateRawSync,inflateRawSync} from 'node:zlib';

// A separate event-time view. Never mutate the ring/speed cursors to accept a
// delayed row. Raw keys and directory labels are local to one primary ledger.
const history=32, capacity=20000, batch=2048;
// The fields here are validated integers or null. Keep null distinct from zero.
const signature=(u,t)=>[u.input,u.cached,u.output,u.reasoning,u.write,
  t?.input,t?.cached,t?.output,t?.reasoning,t?.write].join('/');
function retain(list,value) {
  list.push(value);
  return list.length<2*history?list:list.slice(-history);
}
const earlier=(a,b)=>a.at<b.at?-1:a.at>b.at?1:a.order-b.order;
const finite=n=>Number.isSafeInteger(n) && n>=0;
const ratio=(n,d)=>finite(n) && d>0?100*n/d:null;
// These are independent snapshots. Never add them. A field cannot be lower
// than its response, its last valid reading or a nested turn's reading.
const counters=['input','output','total','cached','nonCached','reasoning','write'];
export function cumulative(t,u,prior,turn) {
  if (!t || counters.some(k=>finite(t[k]) && (t[k]<u?.[k] || t[k]<prior[k] || t[k]<turn?.[k]))) return null;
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

// Replays may supply missing metadata. Once two reports disagree the field
// stays unknown, independently of the ordinary usage/conflict checks.
function evidence(r,p,label) {
  const merge=(key,value)=>{
    r[key]=r[key]===undefined || r[key]===value?value:null;
  };
  if (Object.hasOwn(p,'server_model')) merge('server',label(p.server_model));
  if (Object.hasOwn(p,'response_model')) merge('server',label(p.response_model));
  if (Object.hasOwn(p,'system_fingerprint')) {
    const fp=p.system_fingerprint;
    merge('fingerprint',typeof fp==='string' && /^fp_[a-f0-9]{6,16}$/i.test(fp)?fp:null);
  }
}

export class ModelCache {
  rows=[];
  blocks=[];
  sorted=true;
  lastAt='';
  sequence=0;
  speedVersion=0;
  modelVersion=0;
  invalidate() {
    this.speedVersion++;
    this.modelVersion++;
    this.cached=null;
  }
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
        this.invalidate();
        return;
      }
      if (failed) prior.failed=true;
      prior.durationMs=null;
    } else this.terminals.set(id,{at,durationMs,firstTokenMs,toolCalls,failed});
    this.invalidate();
  }
  // Only validated turn IDs and event clocks. Conflicting replays cannot
  // silently move a start or turn an interruption into a completion.
  requestClock(turn,at,kind) {
    if (!this.requestDetails || !at || !this.safeKey(turn)) return;
    const clocks=this.requestClocks??=new Map();
    if (!clocks.has(turn)) {
      if (clocks.size>=capacity) return;
      clocks.set(turn,{});
    }
    const entry=clocks.get(turn);
    if (kind==='start') {
      if (entry.start===undefined) entry.start=at;
      else if (entry.start!==at) entry.start=null;
    } else if (entry.end===undefined) {
      entry.end=at;
      entry.kind=kind;
    } else if (entry.end!==at || entry.kind!==kind) entry.end=null;
  }
  toolGap(id) {
    const end=this.terminals.get(id);
    if (end?.toolCalls==null) return;
    end.toolCalls=null;
    this.invalidate();
  }
  byResponse=new Map();
  checkpoints=new Set();
  markers=new Set();
  directories=new Map();
  unplaced=0;
  conflicts=0;
  bad=0;
  constructor({label,safeKey,usage,same,modelCache=true,requestDetails=false}) {
    Object.assign(this,{label,safeKey,usage,same,modelCache,requestDetails});
    this.resetProjection();
  }
  directory(path) {
    if (typeof path!=='string' || !path || path.length>8192) return null;
    if (!this.directories.has(path)) this.directories.set(path,this.directories.size+1);
    return this.directories.get(path);
  }
  // Keep only a bounded hot event log. Cold evidence is needed for corrections
  // at arbitrary event times. Pack only projected metadata in memory, referring
  // to the existing dedup index for requests so conflicts remain authoritative.
  store(row) {
    const last=this.rows.at(-1);
    if (row.type==='report' && last?.type==='report' && this.sorted &&
        row.turn===last.turn && row.capacity===last.capacity && row.includesReasoning===last.includesReasoning &&
        this.same(row.usage,last.usage) && (row.thread===last.thread || this.same(row.thread,last.thread))) {
      if (row.at===(last.replays?.at(-1)??last.at)) return false;
      // A late response can land between two equal reports. Keep the times
      // and original tie order, without retaining duplicate payloads.
      if ((last.replays?.length??0)<256) {
        (last.replays??=[]).push(row.order,row.at);
        return false;
      }
    }
    if (this.rows.length===capacity) {
      const block=this.rows.splice(0,batch).map(r=>r.type==='response'?r.turn+'/'+r.response:r);
      this.blocks.push(deflateRawSync(serialize(block),{level:1}));
    }
    this.rows.push(row);
    return true;
  }
  *events(blocks=this.blocks,rows=this.rows) {
    for (const block of blocks) {
      for (const r of deserialize(inflateRawSync(block))) yield typeof r==='string'?this.byResponse.get(r):r;
    }
    yield* rows;
  }
  *expanded(blocks,rows) {
    for (const r of this.events(blocks,rows)) {
      if (!r.replays) { yield r; continue; }
      const {replays,...first}=r;
      yield first;
      for (let i=0;i<replays.length;i+=2) yield {...first,order:replays[i],at:replays[i+1]};
    }
  }
  push(row) {
    if (!row.at) {
      this.unplaced++;
      // Keep an undated break at its observed position, even after a re-sort.
      if (!this.observedAt) return this.invalidate();
      row={type:'gap',at:this.observedAt};
    }
    this.observedAt=row.at;
    if (this.sorted && row.at<this.lastAt) {
      this.sorted=false;
      this.prefix=this.blocks.length;
    }
    this.lastAt=row.at;
    row.order=++this.sequence;
    if (!this.store(row)) return;
    if (!this.sorted) this.state=null;
    if (row.type==='report') {
      this.modelVersion++;
      // No speed or statistics invalidation. An in-order report can only
      // affect the pending match, never an earlier switch or completed turn.
      if (this.state && !this.pair(row)) return;
      this.cached=null;
    } else {
      this.invalidate();
      if (this.state) this.accept(row);
    }
  }
  gap() { this.push({type:'gap'}); }
  unattributed(at) { this.bad++; this.push({type:'gap',at,unattributed:true}); }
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
      if (this.requestDetails) evidence(prior,p,this.label);
      const equal=(a,b)=>a===b || this.same(a,b);
      if (!prior.conflict && (prior.invalidWrite!==invalidWrite || prior.model!==model || prior.output!==output || prior.cumulative!==cumulative || prior.reasoning!==reasoning || !equal(prior.usage,usage) ||
          !equal(prior.turnUsage,turnUsage) || !equal(prior.thread,thread))) {
        prior.conflict=true;
        this.conflicts++;
        this.state=null;
        this.invalidate();
      }
      return prior.conflict; // new envelope timestamps alone do not make a new request
    }
    const fact={type:'response',at,turn,response,model,usage,turnUsage,thread,output,reasoning,cumulative,invalidWrite};
    if (this.requestDetails) evidence(fact,p,this.label);
    this.push(fact);
    this.byResponse.set(key,fact);
  }
  report(p,at) {
    if (!this.modelCache || !at || !p.info || typeof p.info.last_usage_includes_reasoning!=='boolean') return;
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
      // An ordinary checkpoint only appends a boundary. Replay when it
      // actually retracts a response already admitted into the timeline.
      if (this.state?.requests.some(({record})=>record.response===key)) this.state=null;
    }
    // The live cursor must reject late markers. The historical timeline can
    // still place them, but a known window/item replay must not split it again.
    const marker=markerKey(p,checkpoint);
    if (marker && !key && this.markers.has(marker)) return;
    if (marker) this.markers.add(marker);
    if (accepted || key || stale && at) this.push({type:'boundary',at,
      ...(this.requestDetails && confirmed && key && at?{installed:true}:{})});
  }
  pair(r) {
    const {previous,claimed}=this.state;
    if (!previous || r.turn && r.turn!==previous.turn || !this.same(r.usage,previous.sample.usage)) return false;
    const s=previous.sample;
    if (s.context?.quality==='paired') return false;
    const exact=this.same(r.thread,s.thread);
    // An identical last/total pair already used for another response cannot
    // establish a last-only match. A first exact report can replace a weak one.
    const key=signature(r.usage,r.thread);
    if (!exact && (s.context || claimed.has(key))) return false;
    claimed.add(key);
    s.context={at:r.at,tokens:r.usage.total,capacity:r.capacity,includesReasoning:r.includesReasoning,
      quality:exact?'paired':'last-only'};
    return true;
  }
  accept(r) {
    const v=this.state;
    if (r.type==='report') return this.pair(r);
    if (r.type==='boundary' || r.type==='gap') {
      if (r.unattributed) v.excludedAt.push({at:r.at});
      if (r.type==='boundary') {
        v.compact=true;
        if (r.installed) (v.pendingInstalls??=[]).push(Date.parse(r.at));
      }
      else {
        v.gap=true;
        v.requestGap=true;
        v.turns.clear();
        v.threadSetting=v.activeSetting=v.settingTurn=v.directory=null;
      }
      v.previous=null;
      return;
    }
    if (r.type==='thread' || r.type==='turn') {
      if (r.type==='thread') v.threadSetting=r;
      else {
        if (r.turn) v.turns.set(r.turn,r);
        else v.turns.clear(); // never carry effort across an unscoped turn
        v.directory=r.directory;
      }
      if (!this.modelCache) return;
      v.settingTurn=r.turn;
      const prior=v.activeSetting;
      if (!prior || r.model!==prior.model || r.effort!==prior.effort) {
        v.activeSetting={at:r.at,model:r.model,effort:r.effort,source:r.type,scoped:r.scoped,
          kind:change(prior,r),observedAt:null};
        if (v.activeSetting.kind) v.settingCount++;
        v.settings=retain(v.settings,v.activeSetting);
      }
      if (r.type==='turn' && r.turn && r.turn!==v.previous?.turn) v.previous=null;
      return;
    }
    v.previous=null;
    if (this.checkpoints.has(r.response)) {
      v.excludedAt.push({at:r.at,conflict:!!r.conflict,checkpoint:true});
      v.excluded++; v.compact=true; return;
    }
    const t=v.turns.get(r.turn), threadSetting=v.threadSetting;
    const later=threadSetting && (!t || earlier(t,threadSetting)<0);
    const incompatible=later && t && (t.model!==threadSetting.model || t.effort!==threadSetting.effort);
    const evidence=incompatible?threadSetting:t || threadSetting;
    const conflict=!!(r.model && evidence?.model && evidence.model!==r.model) || !!incompatible;
    const effort=!conflict && r.model && r.model===t?.model?t.effort:null;
    const request={record:r,effort,directory:t?.directory};
    if (this.requestDetails) {
      // Only the matching turn context can describe this turn's selection.
      if (v.requestGap) request.gap=true;
      v.requestGap=r.conflict || !r.usage;
      if (!v.requestGap && v.pendingInstalls) {
        request.checkpoints=v.pendingInstalls;
        v.pendingInstalls=null;
      }
      request.configured=t?.model??null;
      request.configuredEffort=t?.effort??null;
    }
    v.requests.push(request);
    if (r.conflict || !r.usage) {
      v.excludedAt.push({at:r.at,conflict:!!r.conflict});
      v.excluded++; v.gap=true; return;
    }
    if (!this.modelCache) return;
    if (!v.stats.has(r.turn)) v.stats.set(r.turn,{totals:{},mixed:false});
    const state=v.stats.get(r.turn);
    const turn=cumulative(r.turnUsage,r.usage,state.totals);
    const thread=cumulative(r.thread,r.usage,v.threadTotals,turn);
    const sample={at:r.at,model:r.model,effort,settingAt:evidence?.at??null,settingModel:evidence?.model??null,
      settingEffort:evidence?.effort??null,source:evidence?.type??null,
      quality:conflict?'conflict':effort?'turn':evidence?'limited':'unknown',
      usage:r.usage,turn,thread,context:null};
    if (v.activeSetting?.model && v.activeSetting.model===r.model && !v.activeSetting.observedAt &&
        (!v.settingTurn || v.settingTurn===r.turn)) v.activeSetting.observedAt=r.at;
    if (r.model) {
      state.model??=r.model;
      if (state.model!==r.model) state.mixed=true;
    }
    const after={sample,turn:r.turn}, before=v.latest;
    const kind=change(before?.sample,sample);
    if (kind && !v.gap) {
      v.changes=retain(v.changes,{kind,before,after,compact:v.compact});
      v.changeCount++;
    }
    v.responses++;
    v.latest=v.previous=after;
    v.compact=v.gap=false;
  }
  resetProjection() {
    this.state={turns:new Map(),requests:[],directory:null,excluded:0,excludedAt:[],compact:false,gap:false,
      ...(this.modelCache?{settings:[],settingCount:0,changes:[],changeCount:0,responses:0,
        stats:new Map(),threadTotals:{},claimed:new Set()}:{})};
  }
  prepare() {
    if (!this.sorted) {
      // Cold blocks sealed before the first delayed event are already sorted.
      // Merge them as a stream instead of materializing a full history to sort.
      const prefix=this.blocks.splice(0,this.prefix);
      const tail=Array.from(this.expanded()).sort(earlier);
      this.rows.length=this.blocks.length=0;
      this.sorted=true;
      this.resetProjection();
      const append=r=>{ if (this.store(r)) this.accept(r); this.lastAt=r.at; };
      let i=0;
      for (const r of this.expanded(prefix,[])) {
        while (i<tail.length && earlier(tail[i],r)<0) append(tail[i++]);
        append(r);
      }
      while (i<tail.length) append(tail[i++]);
    }
    if (!this.state) {
      this.resetProjection();
      for (const row of this.events()) this.accept(row);
    }
    // Private full timeline, independent of all display limits and never part of a DTO.
    const {requests,directory,excluded,excludedAt}=this.state;
    this.excluded=this.bad+excluded;
    if (this.timeline?.requests!==requests || this.timeline.directory!==directory) this.timeline={requests,directory,excludedAt};
  }
  // Keep no second unbounded per-turn lookup. Reports alone cannot change
  // which turns are needed by the latest reading and the last 32 switches.
  comparisonRates() {
    const rates=new Map();
    if (this.state.latest) rates.set(this.state.latest.turn,null);
    for (const {before,after} of this.state.changes.slice(-history)) {
      rates.set(before.turn,null);
      rates.set(after.turn,null);
    }
    return rates;
  }
  view(branch,child,turnRates) {
    if (this.cached) return this.cached;
    this.prepare();
    const v=this.state;
    const project=({sample,turn})=>({...sample,mixed:v.stats.get(turn).mixed,turnRate:turnRates?.get(turn)??null});
    // Derive the bounded comparison only at publication, after reports and
    // final turn clocks have been joined. Private turn keys stay in this ledger.
    const changes=v.changes.slice(-history).map(({kind,before,after,compact})=>{
      const b=project(before), s=project(after);
      const intervalMs=Date.parse(s.at)-Date.parse(b.at);
      const capacity=!!(b.context?.capacity && s.context?.capacity && b.context.capacity!==s.context.capacity);
      const basis=!!(s.context && b.context && s.context.includesReasoning!==b.context.includesReasoning);
      const contextDelta=!compact && !capacity && !basis && b.context?.capacity && s.context?.capacity?
        s.context.tokens-b.context.tokens:null;
      return {kind,at:s.at,before:b,after:s,intervalMs,sameTurn:after.turn===before.turn,
        compact,gap:false,capacity,basis,contextDelta,delta:delta(b.usage,s.usage)};
    });
    return this.cached={branch:!!branch,child:!!child,responses:v.responses,conflicts:this.conflicts,
      unplaced:this.unplaced,excluded:this.excluded,changeCount:v.changeCount,changes,settingCount:v.settingCount,
      settings:v.settings.slice(-history).map(r=>({...r})),latest:v.latest?project(v.latest):null};
  }
}
