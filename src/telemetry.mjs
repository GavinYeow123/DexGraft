import { open, readdir, lstat, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { Compactions, usagePercent } from './compaction.mjs';
import { summarize } from './local-stats.mjs';
import { analyze, addCoverage, verifiedInputs } from './insights.mjs';
import { MULTI_MODEL } from './speed.mjs';
import { TurnTiming } from './timing.mjs';
import { ModelCache, cumulative } from './model-cache.mjs';
import { projectLine, envelopeType, prefixType } from './rollout.mjs';
import { Composition, ContextSamples, observeActivity } from './composition.mjs';

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The rollout version only enables an explicit request. A newer CLI still
// has to prove both metadata filters locally before it receives a thread ID.
export const verifiedMetadataVersion=v=>v==='0.177.4' || v==='0.179.0-alpha.5.1';
export function supportsThreadMetadata(v) {
  if (verifiedMetadataVersion(v)) return true;
  const m=typeof v==='string' && /^0\.([1-9]\d{2,5})\.(0|[1-9]\d{0,5})(?:-alpha(?:\.(?:0|[1-9]\d{0,5})){1,3})?$/.exec(v);
  return !!m && (+m[1]>177 || +m[1]===177 && +m[2]>4);
}
const safeKey = x => typeof x === 'string' && /^[\w.:-]{1,100}$/.test(x) ? x : null;
const count = x => Number.isSafeInteger(x) && x >= 0 ? x : null;
const time = x => typeof x === 'string' && Number.isFinite(Date.parse(x)) ? new Date(x).toISOString() : null;
const totals = ['input','cached','output','reasoning','total','write'];
const same = (a,b) => !!a && !!b && totals.every(k=>a[k]===b[k]);

export function usage(raw) {
  if (!raw) return null;
  const input=count(raw.input_tokens), cached=count(raw.cached_input_tokens);
  const output=count(raw.output_tokens), total=count(raw.total_tokens);
  const reasoning=count(raw.reasoning_output_tokens), write=count(raw.cache_write_input_tokens);
  if ([input,output,total].includes(null) || cached>input || reasoning>output ||
      total!==input+output) return null; // includes synthetic fill/estimate records
  return {input,cached,write,nonCached:cached==null?null:input-cached,output,reasoning,total,
          hitPct:usagePercent(cached,input,{rounded:true})};
}

const historySize=12;
const older=(at,previous)=>!!at && !!previous && at<previous;
const toolKinds=new Set(['function_call','custom_tool_call','web_search_call']);
// Older envelopes put an ordinal between the timestamp and outer type.
const legacyPrefix=head=>head.replace(/^(\s*\{\s*"timestamp":"[-+0-9:.TZ]+",)"ordinal":\d+,/,'$1');
// Only skip a record on the strength of its own payload, never a nested
// lookalike. Noncanonical layouts fall through to the field projection.
const payloadKind=head=>/^\s*\{\s*(?:(?:"timestamp"\s*:\s*"[-+0-9:.TZ]+"|"type"\s*:\s*"\w+")\s*,\s*){0,2}"payload"\s*:\s*\{\s*"type"\s*:\s*"(\w+)"/.exec(head)?.[1];
// Public PlanType values in the bundled 0.177.1 GetAccountRateLimitsResponse schema.
const planNames=new Set(['free','go','plus','pro','prolite','promax','team','self_serve_business_prolite',
  'self_serve_business_usage_based','business','ent26','hc_consumption','law','finserv',
  'enterprise_cbp_automation','enterprise_cbp_usage_based','enterprise','edu','edu_plus','edu_pro',
  'sci','sci_plus','unknown']);
export const quotaPlan=v=>planNames.has(v)?v:null;

// Display only short product/window slugs. Internal turn and response keys never reach the UI.
function label(value) {
  if (typeof value!=='string' || !/^[a-z][a-z0-9._-]{0,47}$/i.test(value)) return null;
  if (uuid.test(value) || /(?:^|[_.-])(?:acct|account|org|user|session|sk|key|token)(?:[_.-]|$)|[a-f0-9]{16}|[0-9]{8}/i.test(value)) return null;
  return value;
}

function limits(raw,previous,at) {
  const windows=[];
  for (const [name,row] of Object.entries(raw)) {
    if (!row || typeof row!=='object' || !Number.isFinite(row.used_percent) || row.used_percent<0) continue;
    const key=label(name);
    if (!key) continue;
    const seconds=count(row.resets_at);
    const window={name:key,usedPct:row.used_percent,
      remainingPct:Number(Math.max(0,100-row.used_percent).toFixed(6)), minutes:count(row.window_minutes),
      resetsAt:seconds!=null && seconds<8640000000000?new Date(seconds*1000).toISOString():null};
    const prior=previous?.windows.find(w=>w.name===key);
    // A changed or unknown reset time cannot establish a continuous cycle.
    // Some reports round a Unix reset to the adjacent second. Keep the first
    // boundary only while both observations belong to both reported windows.
    if (prior && window.minutes>=60 && prior.minutes===window.minutes &&
        Math.abs(Date.parse(prior.resetsAt)-Date.parse(window.resetsAt))===1000 &&
        Date.parse(at)<Math.min(Date.parse(prior.resetsAt),Date.parse(window.resetsAt)) &&
        Date.parse(previous.at)>=Math.max(Date.parse(prior.resetsAt),Date.parse(window.resetsAt))-window.minutes*60000)
      window.resetsAt=prior.resetsAt;
    if (prior && window.resetsAt && prior.resetsAt===window.resetsAt && prior.minutes===window.minutes) {
      // Preserve the current cycle even without permission to scan other
      // sessions. Coalesce flat runs within an hour, retaining both ends.
      const times=prior.observed??[previous.at],values=prior.history??[prior.usedPct];
      const end=Date.parse(window.resetsAt),seen=Date.parse(at);
      if(window.minutes && seen>=end-window.minutes*60000 && seen<end){
        const same=values.length>1 && values.at(-2)===prior.usedPct && prior.usedPct===window.usedPct;
        const merge=same && Math.floor(Date.parse(times.at(-2))/3600000)===Math.floor(seen/3600000) &&
          new Date(times.at(-2)).toDateString()===new Date(seen).toDateString();
        window.observed=[...(merge?times.slice(0,-1):times),at];
        window.history=[...(merge?values.slice(0,-1):values),window.usedPct];
        if(prior.historyLimited)window.historyLimited=true;
        if(window.history.length>320){
          let index=1,shortest=Infinity;
          for(let i=1;i<window.observed.length-1;i++){
            const gap=Date.parse(window.observed[i+1])-Date.parse(window.observed[i-1]);
            if(gap<shortest){shortest=gap;index=i;}
          }
          window.history.splice(index,1);
          window.observed.splice(index,1);
          window.historyLimited=true;
        }
      }else{
        window.observed=[...times,at].slice(-historySize);
        window.history=[...values,window.usedPct].slice(-historySize);
      }
    }
    windows.push(window);
  }
  return windows;
}

// Only the per-turn cumulative output enters this calculation. Some rollouts
// omit the other breakdowns entirely. If present, reject inconsistent counters.
function turnOutput(raw) {
  const output=count(raw?.output_tokens);
  if (output==null || count(raw.reasoning_output_tokens)>output) return null;
  for (const key of ['reasoning_output_tokens','cached_input_tokens','cache_write_input_tokens']) {
    if (raw[key]!=null && count(raw[key])==null) return null;
  }
  if ((raw.input_tokens!=null || raw.total_tokens!=null) && !usage(raw)) return null;
  return output;
}

// Date.parse alone accepts ambiguous inputs such as "1" or a date only.
function precise(raw,at) {
  if (!at || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(raw)) return null;
  const day=raw.slice(0,10);
  return new Date(day).toISOString().slice(0,10)===day ? Date.parse(at) : null;
}
function startMs(p,raw,at) {
  const event=precise(raw,at);
  if (event==null || p.started_at==null) return event;
  const n=count(p.started_at);
  if (!n) return null;
  // Unix seconds are truncated. Use envelope precision for those, preserving
  // explicit millisecond starts. Reject future starts or skew over one second.
  const seconds=n<1e11, delta=event-(seconds?n*1000:n);
  if (delta<0 || delta>1000) return null;
  return seconds?event:n;
}

function turnTerminal(p) {
  if (p.type==='task_complete' || p.type==='turn_complete') {
    const failed=p.error!=null || p.success===false ||
      p.status!=null && !['completed','success','succeeded'].includes(p.status);
    return failed?'error':'task_complete';
  }
  return p.type==='turn_aborted' || p.type==='error'?p.type:null;
}

const activities=new Map([
  ['CommandExecution','command'],['McpToolCall','tool'],['DynamicToolCall','tool'],
  ['WebSearch','search'],['FileChange','edit']
]);

// Independent of token reporting. A fork can report its own scoped start
// before its first token record, while replaying unscoped parent history.
class ChildRun {
  retired=new Set();
  observe(p,raw,at) {
    const id=safeKey(p.turn_id), ms=precise(raw,at);
    if (!id || !(ms>0) || ms<this.at || this.retired.has(id)) return;
    const starts=p.type==='task_started' || p.type==='turn_started';
    const end=p.type==='task_error'?'error':turnTerminal(p);
    const activity=(p.type==='item_started' || p.type==='item_completed') &&
      activities.get(normalizeItemType(p.item?.type));
    if (!starts && !end && !activity) return;
    if (id!==this.id) {
      // A delayed terminal for an unrelated turn must not stop a new run.
      if (p.type==='item_completed' || this.id && !starts && !this.endedAt) return;
      if (this.id) this.retired.add(this.id);
      this.previousAt=this.at;
      this.id=id;
      this.startedAt=this.endedAt=this.toolStartedAt=null;
      this.state='started';
      this.items=new Map();
      this.activity=null;
    } else if (this.endedAt) return;
    if (starts) {
      if (this.startedAt) return;
      this.startedAt=startMs(p,raw,at);
    } else if (end) {
      this.state=end==='turn_aborted' || p.status==='interrupted' || p.status==='aborted'?'aborted':
        end==='error'?'failed':'completed';
      this.endedAt=ms;
      this.items=null;
      this.activity=null;
      const duration=count(p.duration_ms);
      if (duration && duration<ms) {
        const start=ms-duration;
        this.startedAt=start<this.previousAt || this.startedAt && Math.abs(this.startedAt-start)>1000?null:start;
      }
    } else if (this.items) {
      // Remember closed IDs as tombstones against replays. On ambiguous,
      // excessively large streams hide the activity until the next turn.
      const key=p.item.id;
      if (typeof key!=='string' || !key || key.length>512 || this.items.size>=256) {
        this.items=null;
        this.activity=null;
        return;
      }
      const hash=createHash('sha256').update(key).digest('base64url');
      if (p.type==='item_completed') {
        if (this.items.get(hash)===null) return;
        this.items.set(hash,null);
      } else {
        if (this.items.has(hash)) return;
        this.items.set(hash,activity);
        // Keep the most recent accepted start even if that tool completes
        // before the reader's next poll. A completion cannot lift a wait.
        this.toolStartedAt=ms;
      }
      this.activity=[...this.items.values()].findLast(Boolean)??null;
    }
    this.at=ms;
  }
}

// Compare adjacent ordinary responses, never the rounded session average. Only
// two local references are needed even when all historical modules are off.
function cacheChange(prev,curr) {
  if (!prev || prev.model!==curr.model) return null;
  const intervalMs=Date.parse(curr.at)-Date.parse(prev.at);
  if (!(intervalMs>0 && intervalMs<300000)) return null;
  const a=prev.single, b=curr.single;
  if (b.hitPct>50 || a.hitPct<65 || a.cached<4000 || b.input<4000) return null;
  // Use exact integer ratios near the thresholds, including the 30-point tie.
  const n=BigInt(a.cached), d=BigInt(a.input), m=BigInt(b.cached), e=BigInt(b.input);
  if (n*100n<65n*d || m*2n>=e || (n*e-m*d)*10n<3n*d*e) return null;
  // A much smaller prompt is not a comparable workload. When the input
  // grows and the cached numerator holds steady or rises, show context
  // without raising a warning. Only a loss of at least half is highlighted.
  if (5n*e<3n*d || (m<n && m*2n>n)) return null;
  return {at:curr.at,prevHitPct:a.hitPct,hitPct:b.hitPct,nonCached:b.nonCached,intervalMs,
    prevCached:a.cached,cached:b.cached};
}

// Completion and usage may arrive in either order, even after a new turn
// starts. Keep this join independent of the current-turn/context cursor.
class TurnSpeeds {
  turns=new Map();
  retired=new Set();
  toolIds=new Map();
  sequence=0;
  watermark='';

  constructor(facts) { this.facts=facts; }

  closed(id) {
    const t=this.turns.get(id);
    return this.retired.has(id) || t?.ended || t?.closed;
  }
  focus(id,at) {
    if (id && this.closed(id) || older(at,this.watermark) || this.active?.id===id) return;
    if (this.active) {
      this.active.closed=true;
      this.active.points=null;
    }
    this.active=null;
    if (!id) return;
    const t=this.get(id,at);
    if (t && !t.ended && !t.closed) this.active=t;
  }
  start(p,raw,at) {
    const id=safeKey(p.turn_id);
    this.focus(id,at);
    const t=this.active;
    if (!t || id!==t.id) return;
    const ms=startMs(p,raw,at);
    if (t.start===undefined && (t.seen.size || ms!=null && ms<=this.unclaimedToolMs)) t.toolGap=true;
    t.start=t.start!==undefined && t.start!==ms?null:ms;
    t.points=null;
  }
  replyOwner(id) {
    return this.turns.get(id)??this.facts?.terminals.get(id)?.answer;
  }
  // A completed message carries both clocks and its own native token count.
  // Never divide a usage report by this interval, or retain the message/body.
  message(p,observed) {
    const turn=safeKey(p.turn_id);
    const t=this.replyOwner(turn);
    if (!t || !t.start || t.failed || t.replyConflict) return;
    const {id}=p.item, output=count(p.content_token_count);
    const start=count(p.started_at_ms),end=count(p.completed_at_ms);
    if (typeof id!=='string' || !id.trim() || id.length>512 || !observed || !output ||
        !start || !end || start<t.start-1000 || end>observed+1000 || end<=start ||
        p.error!=null || p.success===false || p.status!=null && p.status!=='completed') {
      t.replyConflict=true;
    } else {
      // One distinct final answer per turn. Identical replays have no effect.
      const key=itemDigest('reply',id), prior=t.reply;
      if (!prior) t.reply={key,output,start,end};
      else if (prior.key!==key || prior.output!==output || prior.start!==start || prior.end!==end)
        t.replyConflict=true;
      else return;
    }
    // Late delivery or a conflicting replay must refresh a cached graph,
    // even when neither usage nor the terminal itself changed.
    if (this.facts?.terminals.has(turn)) this.facts.speedVersion++;
  }
  historicalReply(id,sample) {
    const t=this.replyOwner(id);
    if (t?.reply && !t.failed && !t.missingModel && t.model===sample.model && t.at===sample.at &&
        t.output===sample.output && t.durationMs===sample.durationMs) return this.finalReply(t);
  }
  finalReply(t) {
    if (!t.reply || t.replyConflict || !t.start || this.facts?.incompleteTurns?.has(t.id)) return;
    const {output,start,end}=t.reply,durationMs=end-start;
    // Allow one second of envelope skew. Reject short or apparently
    // buffered bursts rather than turning an instant flush into a peak.
    if (output<20 || output>t.output || durationMs<500 || durationMs>t.durationMs ||
        Math.abs(Date.parse(t.at)-t.start-t.durationMs)>1000 ||
        end>t.start+t.durationMs+1000 || end>Date.parse(t.at)+1000 ||
        output>=500 && durationMs<1500 && durationMs/t.durationMs<0.06) return;
    // A small clock skew can preserve a valid rate while putting an
    // endpoint outside the turn. Never clamp it into a made-up wait.
    return {output,durationMs,rate:output*1000/durationMs,
      ...(start>=t.start && end<=t.start+t.durationMs?{beforeMs:start-t.start}:{})};
  }
  toolGap(t=this.active) {
    if (t) {
      t.toolGap=true;
      if (t.ended) this.facts?.toolGap(t.id);
    }
  }
  tool(p,raw,at) {
    const explicit=safeKey(p.turn_id);
    if (p.turn_id!=null && !explicit) return this.toolGap();
    const t=explicit?(this.turns.get(explicit)??null):this.active;
    const ms=precise(raw,at);
    const key=p.call_id??p.id;
    if (key!=null) {
      if (typeof key!=='string' || !key || key.length>512) return this.toolGap(t);
      const digest=createHash('sha256').update(key).digest('base64url');
      const prior=this.toolIds.get(digest);
      if (prior) {
        if (prior.type!==p.type) {
          prior.afterReport=false;
          this.toolGap(t);
          for (const turn of this.turns.values()) if (turn.seq===prior.seq) this.toolGap(turn);
        }
        return; // a replay may have a different envelope time or no turn ID
      }
      // If the replay set cannot be maintained, hide the count instead of
      // evicting identifiers that could legitimately be replayed later.
      if (this.toolIds.size>=65536) return this.toolGap(t);
      const entry={seq:t?.seq,type:p.type};
      // A child without a start can only prove calls observed after a
      // verified usage record. A turn_context alone doesn't establish that.
      if (t?.usageAt && t===this.active && t.start==null && ms!=null && !older(at,t.usageAt))
        entry.afterReport=true;
      this.toolIds.set(digest,entry);
    }
    if (!t) {
      // A later start cannot establish a complete count if a call was
      // already observed inside its time interval.
      if (ms!=null && !this.closed(explicit)) this.unclaimedToolMs=Math.max(this.unclaimedToolMs??ms,ms);
      return;
    }
    if (t!==this.active || t.start==null || ms==null || ms<t.start ||
        ms<t.lastToolMs || older(at,t.usageAt)) return this.toolGap(t);
    // Some web searches have no ID. A timestamp collision for two such
    // events is indistinguishable from replay. Do not guess a count.
    if (ms!==t.lastToolMs) t.unkeyed=null;
    if (key==null) {
      t.unkeyed??=new Set();
      if (t.unkeyed.has(p.type)) return this.toolGap(t);
      t.unkeyed.add(p.type);
    }
    t.lastToolMs=ms;
    t.calls=(t.calls??0)+1;
  }
  toolCalls(t) {
    return t?.start==null || t.toolGap?null:count(t.calls??0);
  }
  withTools(sample,t) {
    if (!sample) return null;
    return {...sample,toolCalls:this.toolCalls(t)};
  }
  points() {
    const t=this.active;
    if (!t || t.ended || t.failed || t.start==null) return [];
    if (t.points) return t.points;
    // Reuse the deduplication map and only rebuild after a new report.
    // Late arrivals change the response counts of later points too.
    const rows=[...t.seen.values()].sort((a,b)=>a.ms-b.ms || a.output-b.output ||
      (a.fact?.turnUsage?.input??0)-(b.fact?.turnUsage?.input??0));
    const points=[];
    const coverage={};
    let model=null, missing=false, responses=0, previous=0;
    for (const r of rows) {
      if (r.ms==null || r.ms<t.start || r.output<previous) return t.points=[];
      previous=r.output;
      responses++;
      addCoverage(coverage,r.fact);
      if (!r.model) missing=true;
      else if (!model) model=r.model;
      else if (model!==r.model) model=MULTI_MODEL;
      const durationMs=r.ms-t.start;
      if (!durationMs || !r.output) continue;
      if (points.at(-1)?.durationMs===durationMs) points.pop();
      points.push({at:new Date(r.ms).toISOString(),model:missing && model!==MULTI_MODEL?null:model,
        output:r.output,reasoning:r.reasoning,durationMs,rate:r.output*1000/durationMs,responses,
        ...verifiedInputs(coverage,r.fact?.turnUsage)});
      if (points.length>historySize) points.shift();
    }
    return t.points=points;
  }
  ordered() {
    return [...this.turns.values()].sort((a,b)=>a.order<b.order?-1:a.order>b.order?1:a.seq-b.seq);
  }
  get(id,at) {
    if (this.retired.has(id)) return null;
    if (at && at>this.watermark && !this.closed(id)) this.watermark=at;
    if (this.turns.has(id)) return this.turns.get(id);
    // Retain the last 12 valid samples plus room for delayed/incomplete turns.
    if (this.turns.size>=2*historySize) {
      const ordered=this.ordered();
      const keep=new Set(ordered.filter(t=>t.sample).slice(-historySize));
      if (this.active) keep.add(this.active);
      keep.add(ordered.findLast(t=>t.ended)); // keep a latest unavailable marker, too
      const drop=ordered.find(t=>!keep.has(t));
      // Sparse model histories can outlive the hot cursor. Keep just the
      // verified clocks, counters and replay digest on the matching terminal.
      const end=this.facts?.terminals.get(drop.id);
      if (end && drop.sample?.model && this.finalReply(drop)) {
        const {start,at,output,durationMs,model,reply}=drop;
        end.answer={start,at,output,durationMs,model,reply};
      }
      this.turns.delete(drop.id);
      if (drop.id) this.retired.add(drop.id);
    }
    const t={id,order:at||this.watermark,seq:++this.sequence,seen:new Map()};
    this.turns.set(id,t);
    return t;
  }
  record(p,at,raw,conflict=false) {
    const id=safeKey(p.turn_id);
    if (!id) return;
    const t=this.turns.get(id)??this.get(id,at);
    if (!t || t.failed) return;
    const response=safeKey(p.response_id);
    const output=turnOutput(p.turn_token_usage);
    const reasoning=count(p.turn_token_usage?.reasoning_output_tokens);
    const model=label(p.model);
    if (conflict || !response || !at || output==null) {
      t.failed=true;
    } else if (t.seen.has(response)) {
      const prior=t.seen.get(response);
      if (prior.output===output && prior.reasoning===reasoning && prior.model===model) return;
      t.failed=true; // conflicting duplicates cannot establish a final count
    } else {
      if (t.ended || older(at,t.usageAt) || t.lastToolMs>Date.parse(at)) this.toolGap(t);
      if (!t.ended && !t.closed) {
        this.focus(id,at);
        if (at>this.watermark) this.watermark=at;
      }
      t.points=null;
      const fact=this.facts?.byResponse.get(id+'/'+response);
      t.seen.set(response,{output,reasoning,model,ms:precise(raw,at),fact});
      if (!model) t.missingModel=true;
      else if (!t.model) t.model=model;
      else if (t.model!==model) t.model=MULTI_MODEL;
      // Late earlier snapshots cannot lower the final count. A genuine
      // decrease in chronological order makes this turn ambiguous.
      const earlier=older(at,t.usageAt);
      if (earlier && output>t.output || older(t.usageAt,at) && output<t.output) t.failed=true;
      if (!earlier && (at!==t.usageAt || output>=t.output)) {
        Object.assign(t,{output,reasoning,usageAt:at});
      }
    }
    this.sample(t);
  }
  checkpoint(response) {
    // A late checkpoint may identify a previously ordinary response. Until
    // the next turn, a cumulative point containing it is no longer reliable.
    if (!response) return;
    for (const t of this.turns.values()) {
      if (!t.seen.has(response)) continue;
      t.failed=true;
      t.sample=t.points=null;
    }
  }
  finish(p,at,current,started,complete) {
    // An unscoped failure can veto the active turn. An unscoped completion
    // must never supply a duration, even when there is one pending record.
    let id=safeKey(p.turn_id);
    if (!complete && p.turn_id==null && !older(at,started)) {
      // A turn-output-only record need not advance the full usage cursor.
      // Veto that turn too, without overwriting an earlier successful one.
      id=current??null;
      let since=started;
      for (const turn of this.turns.values()) {
        if (!turn.ended && turn.usageAt && !older(at,turn.usageAt) && !older(turn.usageAt,since)) {
          id=turn.id;
          since=turn.usageAt;
        }
      }
    }
    const unseen=!this.turns.has(id) && !this.retired.has(id);
    const wasActive=this.active?.id===id;
    if (this.active && (id===this.active.id || (!id || unseen) && !older(at,this.watermark))) {
      this.active.closed=true;
      this.active.points=null;
      this.active=null;
    }
    const t=this.get(id,at);
    if (!t) return id;
    if (!t.ended && (!wasActive || older(at,t.usageAt) || t.lastToolMs>Date.parse(at))) this.toolGap(t);
    if (!t.ended || !id && !older(at,t.at)) {
      t.ended=true;
      t.at=at;
      // Order tied timestamps by first observation of each turn. The
      // watermark only orders missing-data markers, never a duration.
      t.order=at||this.watermark;
      if (!id || !at) t.seq=++this.sequence;
    }
    const ms=count(p.duration_ms);
    if (!id || !at || !complete || !ms || t.durationMs!=null && t.durationMs!==ms) t.failed=true;
    t.durationMs=ms;
    const first=count(p.time_to_first_token_ms);
    if (first!=null && first<=ms && t.firstTokenMs!=null && t.firstTokenMs!==first) t.clockConflict=true;
    t.firstTokenMs=t.clockConflict?null:(t.firstTokenMs??(first!=null && first<=ms?first:null));
    this.sample(t);
    return id;
  }
  sample(t) {
    const {at,output,reasoning,durationMs,firstTokenMs}=t;
    if (t.ended && !t.failed && t.seen.size>1) {
      const ordered=[...t.seen.values()].sort((a,b)=>a.ms-b.ms || a.output-b.output);
      if (ordered.some((r,i)=>i && r.ms!=null && ordered[i-1].ms!=null && r.output<ordered[i-1].output)) t.failed=true;
    }
    const model=t.missingModel && t.model!==MULTI_MODEL?null:t.model;
    t.sample=!t.failed && output>0 && durationMs>0
      ? {at,model,output,reasoning,durationMs,firstTokenMs,rate:output*1000/durationMs}
      : null;
  }
  view(primary,clock) {
    const done=this.ordered().filter(t=>t.ended);
    const samples=done.filter(t=>t.sample).slice(-historySize).map(t=>t.sample);
    let total=0, ms=0, peak=null;
    for (const sample of samples) {
      total+=sample.output;
      ms+=sample.durationMs;
      peak=peak==null?sample.rate:Math.max(peak,sample.rate);
    }
    const points=this.points();
    const latest=done.at(-1);
    const completed=this.withTools(latest?.sample,latest);
    const reply=primary && completed && this.finalReply(latest);
    if (reply) {
      completed.reply=reply;
      const span=clock?.replySpan(latest,reply);
      if (span) Object.defineProperty(completed,'replySpan',{value:span});
    }
    return {current:this.withTools(points.at(-1),this.active),points,latest:completed,
      samples,average:ms?total*1000/ms:null,peak};
  }
}

// Totals are replacements. Never add a token_count to a token_usage_record.
// No conversation text, request arguments, account IDs or per-user paths in the UI DTO.
// A projection for the primary tail only. Child tracking, cumulative counts
// and speed/error summaries cannot establish current activity or an outcome.
const workItems=new Map([['CommandExecution','run'],['FileChange','edit'],['AgentMessage','type'],
  ['McpToolCall','search'],['DynamicToolCall','wait'],['WebSearch','search']]);
const beginEvents=new Map([['exec_command_begin','run'],['patch_apply_begin','edit'],
  ['mcp_tool_call_begin','search'],['web_search_begin','search']]);
const endEvents=new Set(['exec_command_end','patch_apply_end','mcp_tool_call_end','web_search_end']);
const responseOutputs=new Set(['function_call_output','custom_tool_call_output','local_shell_call_output']);
const isTypingMode=m=>m==='edit' || m==='run' || m==='type' || m==='notes' || m==='check';
function normalizeItemType(name) {
  if (typeof name!=='string' || !name) return '';
  const camel=name.replace(/_([a-z])/gi,(_,c)=>c.toUpperCase());
  return camel.charAt(0).toUpperCase()+camel.slice(1);
}
function itemDigest(prefix,key) {
  return prefix+':'+createHash('sha256').update(key).digest('base64url');
}
class CompanionTurn {
  serial=0;
  items=new Map();
  batchTypeMode=null;
  batchSpecificType=false;
  startedAt=0;
  workSteps=0;
  heavy=false;
  compactedInBatch=false;
  lastCompactedAt=0;
  start(p,ms) {
    if (!ms || !safeKey(p.turn_id) || p.turn_id===this.id || ms<this.at) return;
    this.id=p.turn_id;
    this.serial++;
    this.at=ms;
    this.startedAt=ms;
    this.workSteps=0;
    this.heavy=false;
    this.compactedInBatch=false;
    this.lastCompactedAt=0;
    this.mode='think';
    this.items.clear();
    this.batchTypeMode=null;
    this.batchSpecificType=false;
    this.closed=false;
  }
  activeMode() {
    let typing=null, best=null;
    for (const mode of this.items.values()) {
      if (isTypingMode(mode)) typing=mode;
      else if (mode==='search') best='search';
      else if (mode==='wait' && best!=='search') best='wait';
      else if (mode==='read' && !best) best='read';
    }
    return typing??best;
  }
  openWork(prefix,key,mode,ms,generic=false) {
    if (typeof key!=='string' || !key || key.length>512) return;
    const id=itemDigest(prefix,key);
    if (this.items.has(id)) {
      const prior=this.items.get(id);
      if (prior===null) return;
      if (generic) return;
      if (prior!==mode) {
        this.items.set(id,mode);
        if (isTypingMode(prior) && !isTypingMode(mode) && !this.batchSpecificType && !isTypingMode(this.activeMode()))
          this.batchTypeMode=null;
      }
    } else {
      if (this.items.size>=512) return;
      this.items.set(id,mode);
      this.workSteps++;
    }
    if (isTypingMode(mode)) {
      this.batchTypeMode=mode;
      if (!generic) this.batchSpecificType=true;
    }
    this.mode=this.activeMode()??mode;
    this.at=ms;
  }
  closeWork(prefix,key,ms) {
    if (typeof key!=='string' || !key || key.length>512) return;
    const id=itemDigest(prefix,key);
    const prior=this.items.get(id);
    if (prior===null) return;
    if (prior===undefined) {
      if (this.items.size<512) this.items.set(id,null);
      return;
    }
    this.items.set(id,null);
    this.mode=this.activeMode()??'read';
    this.at=ms;
  }
  observeReasoning(ms) {
    if (this.activeMode()) return;
    this.mode='think';
    this.at=ms;
  }
  clearCalls() {
    let hadOpen=false;
    for (const [k,v] of this.items) {
      if (v!==null && k.startsWith('call:')) {
        this.items.set(k,null);
        hadOpen=true;
      }
    }
    if (hadOpen) this.mode=this.activeMode()??'read';
  }
  observeCompaction(ms) {
    if (!this.id || this.closed || !ms || ms<this.at) return;
    if (this.lastCompactedAt && ms-this.lastCompactedAt<2500) return;
    this.lastCompactedAt=ms;
    this.compactedInBatch=true;
  }
  ackBatch() {
    this.batchTypeMode=null;
    this.batchSpecificType=false;
    this.compactedInBatch=false;
  }
  observe(p,ms,thread) {
    if (!this.id || this.closed || !ms || ms<this.at) return;
    if (p.type==='turn_aborted' && p.turn_id==null) return this.finish('stop',ms);
    if (p.type==='turn_aborted') {
      if (p.turn_id===this.id) return this.finish('stop',ms);
      return;
    }
    if (p.type==='task_complete' || p.type==='turn_complete') {
      if (p.turn_id!==this.id) return;
      const yes=['completed','succeeded','success'].includes(p.status);
      const no=p.status==='failed' || p.status==='failure';
      // A canonical completion is explicit. Reject contradictory metadata,
      // cancellation, unknown statuses and bare errors.
      if (p.success!=null && typeof p.success!=='boolean' || p.status!=null && !yes && !no)
        return this.finish('stop',ms);
      if (no || p.success===false) return this.finish(yes || p.success===true?'stop':'failure',ms);
      return this.finish(p.error!=null?'stop':'success',ms);
    }
    if (p.type==='error') {
      if (p.turn_id!==this.id) return;
      this.items.clear();
      this.batchTypeMode=null;
      this.batchSpecificType=false;
      this.mode='think';
      this.at=ms;
      return;
    }
    if (p.type==='agent_reasoning') {
      if (p.turn_id!=null && p.turn_id!==this.id) return;
      return this.observeReasoning(ms);
    }
    const beginMode=beginEvents.get(p.type);
    if (beginMode) {
      if (p.turn_id!=null && p.turn_id!==this.id) return;
      if (!safeKey(p.call_id)) return;
      const mode=p.type==='mcp_tool_call_begin'?(p.invocation?.motion??p.motion??beginMode):beginMode;
      return this.openWork('call',p.call_id,mode,ms);
    }
    if (endEvents.has(p.type)) {
      if (p.turn_id!=null && p.turn_id!==this.id) return;
      if (!safeKey(p.call_id)) return;
      return this.closeWork('call',p.call_id,ms);
    }
    if (p.turn_id!==this.id || p.thread_id!==thread || !safeKey(p.item?.id)) return;
    const norm=normalizeItemType(p.item.type);
    if (norm==='Reasoning') {
      if (p.type==='item_started') this.observeReasoning(ms);
      return;
    }
    const mode=norm==='McpToolCall'?(p.item.motion??'search'):workItems.get(norm);
    if (!mode) return;
    if (p.type==='item_started') this.openWork('item',p.item.id,mode,ms);
    else if (p.type==='item_completed') this.closeWork('item',p.item.id,ms);
  }
  observeResponse(p,turnId,ms) {
    if (!this.id || this.closed || !ms || ms<this.at) return;
    if (turnId!=null && turnId!==this.id) return;
    if (p.type==='reasoning') return this.observeReasoning(ms);
    if (p.type==='web_search_call') {
      if (!this.activeMode()) {
        this.mode='read';
        this.at=ms;
      }
      return;
    }
    const key=p.call_id??p.id;
    if (p.type==='custom_tool_call') return this.openWork('call',key,'edit',ms,false);
    if (p.type==='local_shell_call') return this.openWork('call',key,'run',ms,false);
    if (p.type==='function_call') return this.openWork('call',key,p.motion??'run',ms,true);
    if (responseOutputs.has(p.type)) return this.closeWork('call',key,ms);
  }
  finish(mode,ms) {
    this.closed=true;
    this.mode=mode;
    this.heavy=(mode==='success' || mode==='failure') &&
      (this.workSteps>=3 || (this.startedAt>0 && ms-this.startedAt>=30000));
    this.items.clear();
    this.batchTypeMode=null;
    this.batchSpecificType=false;
    this.compactedInBatch=false;
    this.at=ms;
  }
}

export class Ledger {
  constructor(id,{companion=false,metadataOnly=false,sidebarContext=false,captureProject,observeLegacy,compaction=true,modelCache=true,speed=true,localStats=false,requests=false,details=false,childRefs=details,live=false,liveOnly=false,contextHistory=false,quotaWindows=true}={}) {
    if (!uuid.test(id)) throw Error('INVALID_THREAD');
    this.id=id.toLowerCase();
    this.observeLegacy=observeLegacy;
    this.companion=companion && !metadataOnly && !live;
    this.liveOnly=liveOnly;
    if (live || liveOnly) this.live=new ChildRun();
    if (liveOnly) metadataOnly=true;
    this.metadataOnly=metadataOnly;
    this.sidebarContext=metadataOnly && !liveOnly && sidebarContext;
    if (!metadataOnly && captureProject) this.captureProject=captureProject;
    if (details && !metadataOnly) this.composition=new Composition();
    if (contextHistory && !metadataOnly && !live) this.contextSamples=new ContextSamples(historySize);
    if (childRefs && !metadataOnly) this.childRefs=new Map();
    if (!metadataOnly) this.compactions=new Compactions(compaction);
    if (!metadataOnly && (modelCache || speed || localStats)) this.facts=new ModelCache({label,safeKey,usage,same,modelCache,
      requestDetails:localStats===true && requests===true});
    if (!metadataOnly) this.speeds=new TurnSpeeds(speed?this.facts:null);
    this.modules={modelCache,speed,localStats,compaction};
    if (modelCache) this.models=this.facts;
    this.responses=new Set();
    this.rates=quotaWindows?new Map():null;
    this.recentResponses=[];
    this.pastTurns=new Set();
    this.audit={records:0,duplicates:0,counts:0,matched:0,sameLastOnly:0,unmatched:0,foreign:0,parentHeaders:0,
      turnChecks:0,turnDifferences:0,threadChecks:0,threadDifferences:0,ignoredLines:0,
      compactionMarkers:0,checkpoints:0,legacyCompactions:0,completedItems:0,toolItems:0};
  }
  cacheSample(rec=null) {
    const prior=this.cacheAnchor;
    this.cacheAnchor=rec?.model && rec.precise && rec.single.hitPct!=null?rec:null;
    const change=this.cacheAnchor?cacheChange(prior,rec):null;
    this.cacheBefore=change?prior:null;
    // Keep neutral growth separate so old renderers cannot mistake it for a warning.
    this.cacheGrowth=change && change.cached>=change.prevCached?change:null;
    this.cacheDrop=this.cacheGrowth?null:change;
  }
  // Counts have no response ID. A previously used last/total pair cannot
  // support an unrelated or weaker match even with a fresh envelope time.
  // Keep only recent signatures. For evicted receipts a later weak match
  // must advance past the cumulative range we can no longer disambiguate.
  replayedReport(single,thread,paired,exact) {
    const seen=this.claimedReports??=new Map();
    const key=totals.map(k=>single[k]).join('/')+':'+totals.map(k=>thread?.[k]).join('/');
    if (!exact && seen.has(key)) return true;
    if (!paired) return false;
    if (!exact && (this.pairedWith===this.record && this.context ||
        thread && this.retiredTotal!=null && thread.total<=this.retiredTotal)) return true;
    seen.set(key,thread?.total??0);
    if (seen.size>256) {
      const oldest=seen.keys().next().value;
      this.retiredTotal=Math.max(this.retiredTotal??0,seen.get(oldest));
      seen.delete(oldest);
    }
    return false;
  }
  // A damaged final usage record can leave an otherwise consistent prefix.
  // Restrict the uncertainty to the named turn or the currently open one.
  usageGap(turn) {
    if (!this.modules.speed || !this.facts) return;
    const key=safeKey(turn)??this.speeds.active?.id;
    if (!key) return;
    (this.facts.incompleteTurns??=new Set()).add(key);
    this.facts.invalidate();
  }
  apply(row) {
    const p=row?.payload, at=time(row?.timestamp);
    if (!p || typeof p!=='object') {
      if (row?.type==='token_usage_record' && !this.inherited) {
        this.compactions?.missing(at);
        this.usageGap();
        this.deltaBase=null;
      }
      return;
    }
    if (row.type==='session_meta') {
      if (this.bound && this.parent && p.id===this.parent && !this.record) {
        // Some forked rollouts include the parent's original header. Ignore inherited
        // unscoped events until an own, explicitly attributed record is seen.
        this.audit.parentHeaders++;
        this.inherited=true;
        return;
      }
      if (typeof p.id!=='string' || p.id.toLowerCase()!==this.id) throw Error('THREAD_MISMATCH');
      if (p.source?.subagent || p.parent_thread_id!=null) {
        if (!this.secondary && this.facts) this.facts.speedVersion++;
        this.secondary=true;
      }
      if (this.bound) {
        this.contextSamples?.interrupt();
        if (p.source?.subagent || p.parent_thread_id!=null) this.partner=null;
        return;
      }
      this.bound=true;
      this.parent=uuid.test(p.forked_from_id)?p.forked_from_id:null;
      this.parentThread=p.parent_thread_id??null;
      this.inherited=!!this.parent;
      this.project=!this.metadataOnly && typeof p.cwd==='string'?p.cwd:null;
      this.child=!!p.source?.subagent;
      if (this.companion && !this.child && p.parent_thread_id==null)
        this.partner=new CompanionTurn();
      if (!this.child) this.captureProject?.(this.project);
      const spawn=p.source?.subagent?.thread_spawn?.parent_thread_id;
      this.spawnDeclared=spawn!=null;
      this.spawnParent=typeof spawn==='string' && uuid.test(spawn) &&
        [p.parent_thread_id,p.forked_from_id].every(k=>k==null || k===spawn)?spawn.toLowerCase():null;
      this.cli=safeKey(p.cli_version);
      this.cliVersion=supportsThreadMetadata(this.cli) || /^\d+\.\d+\.\d+$/.test(this.cli)?this.cli:null;
      if (!this.metadataOnly && this.modules.speed) {
        this.timing=new TurnTiming(safeKey);
        if (this.parent) this.timing.gap();
      }
      return;
    }
    if (!this.bound) throw Error('MISSING_IDENTITY');
    const observed=this.facts && precise(row.timestamp,at)!=null?at:null;
    // An unidentified request interrupts adjacency. A valid foreign UUID is
    // explicitly out of scope and must not alter this thread's timeline.
    if (row.type==='token_usage_record' && !this.inherited && !uuid.test(p.thread_id)) {
      this.compactions?.missing(at);
      this.deltaBase=null;
      this.facts?.unattributed(observed);
      if (![p.kind,p.role].some(s=>['compaction','checkpoint','guardian','auxiliary'].includes(s)))
        this.usageGap(p.turn_id);
      this.cacheSample();
    }
    if (p.thread_id!=null && p.thread_id!==this.id) { this.audit.foreign++; return; }
    if (this.live && row.type==='event_msg' && this.child) {
      // A tool ID must be scoped to this thread. Turn events without an
      // explicit thread are usable only outside inherited history.
      if ((row.thread_id==null || row.thread_id===this.id) && (row.turn_id==null || row.turn_id===p.turn_id) &&
          (p.thread_id===this.id || !p.item && (!this.inherited || p.turn_id===this.live.id)))
        this.live.observe(p,row.timestamp,at);
      if (this.liveOnly) return;
    }
    if (this.inherited && row.type!=='token_usage_record') return;
    if (this.partner && row.type==='event_msg' && p.type!=='token_count')
      this.partner.observe(p,precise(row.timestamp,at),this.id);
    const scopedItem=this.timing && row.type==='event_msg' && p.thread_id===this.id &&
      (row.thread_id==null || row.thread_id===this.id) && (row.turn_id==null || row.turn_id===p.turn_id);
    if (scopedItem && (p.type==='item_started' || p.type==='item_completed'))
      this.timing.tool(p,precise(row.timestamp,at));
    if (this.timing && row.type==='event_msg' && p.type==='task_error') {
      const key=p.turn_id==null?this.speeds.active?.id:safeKey(p.turn_id);
      const t=key && this.speeds.replyOwner(key);
      if (t) {
        if (!t.replyConflict && this.facts.terminals.has(key)) this.facts.speedVersion++;
        t.replyConflict=true;
        this.timing.clearOpen(key);
      }
    }
    if (scopedItem && !this.secondary && !this.live && p.type==='item_completed' &&
        (p.item?.type==='AgentMessage' || p.item?.type==='agentMessage') && p.item.phase==='final_answer')
      this.speeds.message(p,precise(row.timestamp,at));
    if (this.childRefs && row.type==='event_msg' && p.type==='item_completed' && p.item?.type==='SubAgentActivity') {
      if (p.thread_id===this.id && safeKey(p.turn_id) && typeof p.item.agent_thread_id==='string' &&
          p.item.agent_thread_id.toLowerCase()!==this.id)
        observeActivity(this.childRefs,p.item,uuid,label,precise(row.timestamp,at)!=null?at:null);
      return;
    }
    if (row.type==='response_item') {
      if (row.thread_id!=null && row.thread_id!==this.id) { this.audit.foreign++; return; }
      if (this.composition && p.weights && (!p.turn_id || !row.turn_id || row.turn_id===p.turn_id) &&
          (!this.turnId || !(p.turn_id??row.turn_id) || (p.turn_id??row.turn_id)===this.turnId) &&
          !older(at,this.boundaryAt) && !older(at,this.record?.at)) {
        const key=p.call_id??p.id;
        const receipt=p.weights.results && typeof key==='string' && key && key.length<=512
          ?itemDigest(p.type,key):null;
        this.composition.observe(p.weights,receipt);
      }
      const conflict=row.turn_id!=null && p.turn_id!=null && row.turn_id!==p.turn_id;
      if (this.partner && !conflict && this.turnId===this.partner.id)
        this.partner.observeResponse(p,p.turn_id??row.turn_id,precise(row.timestamp,at));
      if (this.metadataOnly || !this.modules.speed || !toolKinds.has(p.type)) return;
      this.audit.toolItems++;
      if (conflict) return this.speeds.toolGap();
      this.speeds.tool({type:p.type,turn_id:p.turn_id??row.turn_id,call_id:p.call_id,id:p.id},row.timestamp,at);
      return;
    }
    if (row.type==='turn_context') {
      this.facts?.setting('turn',p,observed);
      if (this.speeds?.closed(p.turn_id) && p.turn_id!==this.turnId) return;
      if (!this.setTurn(p.turn_id,at)) return;
      if (safeKey(p.turn_id)) this.speeds?.focus(p.turn_id,at);
      this.settings(p,at);
      if (!this.metadataOnly && typeof p.cwd==='string') this.project=p.cwd;
      return;
    }
    if (row.type==='token_usage_record') {
      if ([p.kind,p.role].some(s=>['compaction','checkpoint','guardian','auxiliary'].includes(s))) {
        if (p.thread_id===this.id) {
          if([p.kind,p.role].some(s=>s==='compaction'||s==='checkpoint')){
            this.deltaBase=null;
            this.deltaConflict=true;
          }
          this.facts?.unattributed(observed);
          this.cacheSample();
        }
        return;
      }
      let conflict=false;
      if (p.thread_id===this.id) {
        if (!safeKey(p.turn_id) || !safeKey(p.response_id) ||
            !observed && !this.facts?.byResponse.has(p.turn_id+'/'+p.response_id)) this.usageGap(p.turn_id);
        const previousSize=this.facts?.byResponse.size;
        conflict=this.facts?.response(p,observed);
        if (!this.facts?.checkpoints.has(p.response_id)) {
          if (observed && this.timing && this.facts.byResponse.size>previousSize)
            this.timing.touch(p.turn_id,Date.parse(observed));
          this.speeds?.record(p,at,row.timestamp,conflict);
        }
      }
      if (p.thread_id!==this.id || !safeKey(p.turn_id) || !safeKey(p.response_id)) {
        this.compactions?.missing(at);
        this.deltaBase=null;
        this.cacheSample();
        this.audit.ignoredLines++; return;
      }
      const key=p.turn_id+'/'+p.response_id;
      if (this.responses.has(key)) {
        this.audit.duplicates++;
        // A replay with different counts invalidates either side of the
        // last comparison, even when the model/cache module is disabled.
        if (this.metadataOnly) return;
        const equal=(a,b)=>a===b || same(a,b);
        const single=usage(p.usage), turn=usage(p.turn_token_usage), thread=usage(p.thread_token_usage);
        const changed=r=>r?.id===p.turn_id && r.response===p.response_id &&
          (conflict || r.model!==label(p.model) || !same(r.single,single) ||
           !equal(r.turn,turn) || !equal(r.thread,thread));
        if (changed(this.record)) {
          this.record.conflict=this.deltaConflict=true;
          this.composition?.reset();
        }
        if (changed(this.pairedWith)) {
          if (this.context) this.context={...this.context,quality:'conflict',delta:null};
          this.pairedWith=this.reportParts=null;
        }
        this.compactions.retract(changed);
        this.contextSamples?.retract(changed);
        const index=this.recentResponses.findIndex(entry=>changed(entry.record));
        if (index>=0) this.recentResponses.splice(index,1);
        if (this.deltaConflict || changed(this.deltaBase?.record) || changed(this.deltaBase?.prior)) this.deltaBase=null;
        if (changed(this.cacheAnchor) || changed(this.cacheBefore)) this.cacheSample();
        return;
      }
      const single=this.metadataOnly?null:usage(p.usage);
      const turn=this.metadataOnly?null:usage(p.turn_token_usage);
      const thread=this.metadataOnly?null:usage(p.thread_token_usage);
      if (!this.metadataOnly && !single) {
        this.compactions.missing(at);
        this.deltaBase=null;
        this.cacheSample();
        this.audit.ignoredLines++; return;
      }
      if (older(at,this.record?.at) || older(at,this.boundaryAt) ||
          this.boundaryAt && (precise(row.timestamp,at)==null || this.compactions.requests.has(p.response_id)) ||
          !this.setTurn(p.turn_id,at)) {
        if (!this.compactions?.requests.has(p.response_id)) this.compactions?.missing(at);
        this.cacheSample();
        this.audit.ignoredLines++; return;
      }
      this.responses.add(key);
      if (this.live && !this.live.retired.has(p.turn_id) && (!this.live.id || this.live.id===p.turn_id))
        this.live.lastReport=precise(row.timestamp,at)??this.live.lastReport;
      this.inherited=false;
      if (this.metadataOnly) {
        this.record={at,id:p.turn_id,model:label(p.model)};
        if (this.record.model) this.settings({model:this.record.model},at);
        return;
      }
      this.audit.records++;
      const prev=this.record;
      if (this.deltaBase?.record!==prev) this.deltaBase=null;
      this.deltaConflict=!!conflict;
      for (const [scope,curr] of [['turn',turn],['thread',thread]]) {
        const prior=prev?.[scope];
        if (!curr || !prior || scope==='turn' && prev.id!==p.turn_id) continue;
        this.audit[scope+'Checks']++;
        if (totals.some(k=>[curr[k],prior[k],single[k]].every(Number.isSafeInteger) &&
              curr[k]!==prior[k]+single[k])) this.audit[scope+'Differences']++;
      }
      // Match and deduplicate the original counters. Separately validate each
      // display scope, even when the event-time model analysis is disabled.
      if (!prev || prev.conflict) this.threadTotals={};
      if (!prev || prev.id!==p.turn_id || prev.conflict) this.turnTotals={};
      const validTurn=cumulative(turn,single,this.turnTotals);
      this.invalidTurn=!validTurn;
      this.invalidThread=!cumulative(thread,single,this.threadTotals,validTurn);
      this.record={at,id:p.turn_id,response:p.response_id,precise:precise(row.timestamp,at)!=null,model:label(p.model),single,turn,thread};
      this.compactions.advance(p.response_id);
      if (conflict) {
        this.record.conflict=true;
        this.composition?.reset();
      } else {
        this.composition?.commit(single);
        if (this.composition?.uncertain) this.record.compositionUncertain=true;
        this.recentResponses.push({record:this.record,sample:{at,input:single.input,cached:single.cached,total:single.total}});
        if (this.recentResponses.length>historySize) this.recentResponses.shift();
      }
      this.needsResponse=false;
      if (this.record.model) this.settings({model:this.record.model},at);
      this.cacheSample(!conflict && this.record.model===this.model?this.record:null);
      return;
    }
    const checkpoint=row.type==='compacted';
    const completion=row.type==='event_msg' && p.type==='item_completed' && p.item?.type==='ContextCompaction';
    if (checkpoint || completion || row.type==='event_msg' && p.type==='context_compacted') {
      if (this.metadataOnly) return;
      if (completion && (p.thread_id!==this.id || !safeKey(p.turn_id) || !safeKey(p.item.id))) return;
      this.audit.compactionMarkers++;
      this.audit[checkpoint?'checkpoints':completion?'completedItems':'legacyCompactions']++;
      const stale=older(at,this.contextAt) || older(at,this.record?.at) || older(at,this.turnAt) ||
        older(at,this.boundaryAt) || this.pastTurns.has(p.turn_id);
      const compactMs=precise(row.timestamp,at);
      const when=compactMs!=null?at:null;
      const before=this.compactions.count;
      const accepted=this.compactions.boundary(checkpoint,p,when,stale);
      if (checkpoint && p.compaction_response_id) {
        this.recentResponses=this.recentResponses.filter(entry=>entry.record.response!==p.compaction_response_id);
        this.contextSamples?.retract(r=>r.response===p.compaction_response_id);
        if (this.contextSamples && this.record?.response===p.compaction_response_id) this.record.compactionCharge=true;
      }
      if (stale && checkpoint && when && !this.compactions.requests.has(p.compaction_response_id))
        this.contextSamples?.lateCheckpoint(when);
      if (accepted || stale && (!when || !older(when,this.cacheBefore?.at??this.cacheAnchor?.at))) this.cacheSample();
      this.facts?.boundary(p,when,checkpoint,accepted,stale,this.compactions.count>before);
      if (checkpoint && this.facts?.checkpoints.has(p.compaction_response_id))
        this.speeds?.checkpoint(p.compaction_response_id);
      if (!accepted) return;
      if (compactMs!=null && !stale && this.companionActive() &&
          (p.thread_id==null || p.thread_id===this.id) &&
          (p.turn_id==null || p.turn_id===this.partner.id)) {
        this.partner.observeCompaction(compactMs);
      }
      this.clearContext(when,checkpoint && this.compactions.requests.has(p.compaction_response_id)?'compact':'gap');
      return;
    }
    if (row.type!=='event_msg') return;
    if (p.type==='thread_settings_applied' && p.thread_settings && typeof p.thread_settings==='object') {
      this.facts?.setting('thread',p,observed);
    }
    // The protocol also accepts turn_started / turn_complete aliases.
    const terminal=turnTerminal(p);
    const starts=p.type==='task_started' || p.type==='turn_started';
    if (this.facts?.requestDetails && (starts || terminal) && (row.thread_id==null || row.thread_id===this.id) &&
        (row.turn_id==null || row.turn_id===p.turn_id))
      this.facts.requestClock(p.turn_id,observed,starts?'start':terminal);
    if (starts) {
      this.timing?.start(p.turn_id,startMs(p,row.timestamp,at));
      if (this.speeds?.closed(p.turn_id) || !this.setTurn(p.turn_id,at) || older(at,this.stateAt)) return;
      this.partner?.start(p,startMs(p,row.timestamp,at));
      this.speeds?.start(p,row.timestamp,at);
      this.state='started';
      this.stateAt=at;
    }
    if (p.type==='thread_settings_applied' && p.thread_settings && typeof p.thread_settings==='object' &&
        !this.pastTurns.has(p.turn_id)) {
      this.settings(p.thread_settings,at);
    }
    if (terminal) {
      const key=this.speeds?.finish(p,at,this.turnId,this.turnAt,terminal==='task_complete');
      if (this.timing) {
        const calls=this.speeds.toolCalls(this.speeds.turns.get(key));
        this.facts.finish(p,observed,key,terminal==='task_complete',calls);
        if (safeKey(p.turn_id)) {
          const status=terminal==='task_complete'?'completed':
            terminal==='turn_aborted' || p.status==='interrupted'?'interrupted':'failed';
          this.timing.finish(p.turn_id,precise(row.timestamp,at),p,status,calls);
        } else this.timing.gap(key??this.turnId);
      }
    }
    if ((terminal || this.contextSamples && p.type==='task_error') &&
        (!p.turn_id || !this.turnId || p.turn_id===this.turnId) && !older(at,this.stateAt) && !older(at,this.turnAt)) {
      this.state=terminal || 'error';
      this.stateAt=at;
    }
    if (p.type!=='token_count') return;
    if (this.metadataOnly) {
      // Keep just the latest verified pair. The metadata reader has no
      // response totals, composition, pricing, quota or speed history.
      if (this.sidebarContext && p.info && at && !older(at,this.contextAt) && !older(at,this.turnAt) &&
          !older(at,this.record?.at) && (!p.turn_id || !this.turnId || p.turn_id===this.turnId)) {
        this.contextAt=at;
        const tokens=usage(p.info.last_token_usage)?.total,capacity=count(p.info.model_context_window);
        this.context=tokens!=null && capacity?{tokens,capacity,at}:null;
      }
      return;
    }
    const raw=p.rate_limits;
    if (this.rates && raw && typeof raw==='object' && !Array.isArray(raw)) {
      const id=label(raw.limit_id);
      const previous=this.rates.get(id);
      if ((id || raw.limit_id==null) && !older(at,previous?.at)) {
        const plan=quotaPlan(raw.plan_type);
        const windows=limits(raw,previous?.plan===plan?previous:null,at);
        // Preserve the timestamp of an empty replacement to reject delayed older reports.
        this.rates.set(id,{id,at,plan,windows});
      }
    }
    if (!p.info) return; // a quota-only notification
    this.models?.report(p,observed);
    if (this.record?.conflict || this.needsResponse || this.boundaryAt && precise(row.timestamp,at)==null ||
        this.record && this.record.id!==this.turnId ||
        p.turn_id && this.turnId && p.turn_id!==this.turnId || older(at,this.turnAt) ||
        older(at,this.record?.at) || older(at,this.contextAt)) return;
    const single=usage(p.info.last_token_usage), thread=usage(p.info.total_token_usage);
    if (!this.record && same(single,this.retiredLegacy)) return;
    const paired=same(single,this.record?.single);
    const exact=paired && same(thread,this.record?.thread);
    const basis=p.info.last_usage_includes_reasoning;
    if (this.record && single?.total && typeof basis==='boolean' &&
        this.replayedReport(single,thread,paired,exact)) return;
    this.contextAt=at;
    this.audit.counts++;
    if (!this.record) {
      this.legacySample=single;
      // Legacy reports and response records are separate cumulative series.
      this.invalidThread=!!thread && !cumulative(thread,single,this.threadTotals??={});
    }
    this.snapshot={thread,at};
    if (this.record) this.audit[exact?'matched':paired?'sameLastOnly':'unmatched']++;
    const capacity=count(p.info.model_context_window);
    // The last breakdown can still match when the two cumulative series diverge.
    // Spending-only events lack the reasoning marker in this build.
    this.context=single && single.total>0 && (!this.record || paired) &&
      !(this.record && typeof basis!=='boolean')
      ? {at,tokens:single.total,capacity:capacity||null,percent:usagePercent(single.total,capacity,{rounded:true}),
         quality:exact?'paired':paired?'last-only':'reported-only'} : null;
    this.pairedWith=paired?this.record:null;
    if (this.contextSamples) this.contextModel=this.pairedWith?.model;
    if (this.composition) this.reportParts=paired && this.context?this.composition.view(this.context.tokens):null;
    this.compactions.observe(precise(row.timestamp,at)!=null?this.context:null,paired?this.record:null,basis);
    const ctx=this.context, base=this.deltaBase;
    if (ctx) ctx.delta=null;
    if (ctx?.capacity && exact && this.record.precise && precise(row.timestamp,at)!=null &&
        !this.deltaConflict && this.record.model && this.record.model===this.model) {
      if (base && base.model===this.record.model && base.capacity===ctx.capacity) {
        // Repeated reports for one response must not reset its delta to zero.
        if (base.basis!==basis || base.record===this.record && base.basisChanged) ctx.basisChanged=true;
        else ctx.delta=base.record===this.record ? base.delta : ctx.tokens-base.tokens;
      }
      this.deltaBase={...ctx,basis,model:this.record.model,record:this.record,
        prior:base?.record===this.record?base.prior:base?.record};
    } else this.deltaBase=null;
    if (this.contextSamples) {
      if (this.deltaBase && !this.invalidTurn && !this.invalidThread && !this.record.compactionCharge)
        this.contextSamples.observe(this.deltaBase,this.reportParts);
      else this.contextSamples.interrupt();
    }
  }
  clearContext(at,reason) {
    this.contextSamples?.interrupt(reason);
    this.composition?.reset();
    this.reportParts=null;
    if (!this.record && this.legacySample) this.retiredLegacy=this.legacySample;
    this.context=this.pairedWith=this.deltaBase=null;
    this.boundaryAt=at??[this.contextAt,this.record?.at,this.boundaryAt].filter(Boolean).sort().at(-1);
    this.contextAt=this.boundaryAt;
    this.needsResponse=!!this.record || !at;
  }
  unreadable(head,type=prefixType(head)) {
    if (this.observeLegacy) {
      // Older envelopes put an ordinal before type. Large tool output and
      // extension items do not carry counters or turn boundaries.
      const prefix=legacyPrefix(head);
      const kind=type??prefixType(prefix);
      if (kind!=='response_item' && !(kind==='event_msg' && payloadKind(prefix)==='item_completed' &&
          /"item"\s*:\s*\{\s*"type"\s*:\s*"Extension"/.test(prefix))) this.observeLegacy(null);
    }
    this.audit.ignoredLines++;
    if (this.partner?.id && !this.partner.closed && (!type || type==='event_msg' || type==='turn_context'))
      this.partner.finish('stop',this.partner.at);
    if (this.partner?.id && !this.partner.closed && type==='response_item') {
      const kind=payloadKind(head);
      if (!kind || responseOutputs.has(kind)) this.partner.clearCalls();
    }
    if (!this.bound || this.inherited || this.metadataOnly) return;
    if (type==='event_msg' && (!payloadKind(head) || payloadKind(head)==='token_count')) this.contextSamples?.interrupt();
    if (type==='token_usage_record') {
      this.contextSamples?.interrupt();
      this.compactions.missing();
      this.usageGap();
    }
    if (type==='event_msg' && (!payloadKind(head) || /^(?:(?:task|turn)_(?:started|complete)|turn_aborted|error)$/.test(payloadKind(head))))
      this.timing?.gap(this.turnId);
    if (type==='event_msg' && payloadKind(head)==='item_completed') this.timing?.clearOpen(this.turnId);
    if (type==='response_item') {
      const kind=payloadKind(head);
      if (!kind || toolKinds.has(kind)) this.speeds?.toolGap();
      return;
    }
    if (['compacted','token_usage_record','turn_context'].includes(type) ||
        /"payload"\s*:\s*\{\s*"type"\s*:\s*"(?:thread_settings_applied|context_compacted|item_completed)"/.test(head)) {
      this.facts?.gap();
      this.cacheSample();
      this.deltaBase=null;
    }
    // A truncated checkpoint is not evidence of a count, but it is unsafe
    // to compare readings across its position or revive the prior ring.
    if (type==='compacted') {
      this.compactions.gap();
      this.clearContext(null);
    }
  }
  settings(p,at) {
    if (older(at,this.settingsAt)) return;
    const model=label(p.model);
    if (model && this.model!==model) {
      if (this.model) this.contextSamples?.interrupt('model');
      if (this.model) this.compactions?.modelChanged();
      this.cacheSample();
      this.deltaBase=null;
      this.model=model;
      this.effort=null;
      this.pairedWith=null;
      if (this.record && this.record.model!==model) this.needsResponse=true;
    }
    if ('reasoning_effort' in p || 'effort' in p) this.effort=label(p.reasoning_effort ?? p.effort);
    this.settingsAt=at;
  }
  setTurn(id,at) {
    if (!safeKey(id) || id===this.turnId) return true;
    if (this.pastTurns.has(id) || older(at,this.turnAt) || older(at,this.record?.at) || older(at,this.stateAt)) return false;
    if (this.turnId) this.pastTurns.add(this.turnId);
    this.turnId=id;
    this.turnAt=at;
    this.state=null;
    this.stateAt=null;
    return true;
  }
  companionView() {
    const run=this.partner;
    if (!run || this.inherited || this.child) return null;
    if (!run.id || this.turnId!==run.id) return {turn:0,mode:'daily'};
    return {turn:run.serial,mode:run.mode,...(run.heavy?{heavy:true}:{})};
  }
  companionDelivery(reset=false) {
    const view=this.companionView();
    if (!view) return null;
    const run=this.partner;
    const bm=!reset && !run?.closed && (view.mode==='read' || view.mode==='think')
      ? run.batchTypeMode : null;
    const compact=!reset && !run?.closed && !!run?.compactedInBatch;
    // Keep heavy for catch-up and failure empathy. Only send an ordinal for unusual wins.
    const elapsed=run.at-run.startedAt;
    const finish=view.mode!=='success'||reset?0:
      elapsed>=480000?4:elapsed>=120000||run.workSteps>=16?3:
      elapsed<12000&&run.workSteps<=1?1:0;
    return {
      ...view,
      ...(finish?{finish}:{}),
      ...(bm?{burst:bm==='type'?true:bm}:{}),
      ...(compact?{compact:true}:{})
    };
  }
  ackCompanion() {
    this.partner?.ackBatch();
  }
  companionActive() {
    const run=this.partner;
    return !!(run && !this.inherited && !this.child && run.id && !run.closed && this.turnId===run.id);
  }
  mergeTimingHistory(threadId,rows) {
    if (!this.timing || this.parent || this.child || threadId!==this.id) return false;
    return this.timing.merge(rows,threadId);
  }
  speedView() {
    const active=this.speeds.active, timing=this.timing?.view(active?.id)??null;
    const primary=!this.secondary && !this.live && !this.inherited;
    const speed=this.speeds.view(primary,this.timing);
    if (primary && active && timing?.status==='running' && active.id===this.turnId && active.start===timing.startMs) {
      // For a local equality check in the isolated renderer only. Neither
      // diagnostic JSON nor historical samples contain the binding.
      const hash=createHash('sha256').update(this.id+'\n'+active.id).digest('hex');
      Object.defineProperty(speed,'binding',{value:{thread:this.id,startMs:active.start,hash}});
    }
    return {speed,timing};
  }
  view(query=null) {
    if (!this.bound) return null;
    const metadata={
      modelAt:this.settingsAt??null, model:this.model??null, effort:this.effort??null,
      state:this.state??null, stateAt:this.stateAt??null
    };
    if (this.metadataOnly) return this.sidebarContext?{...metadata,context:this.context??null}:metadata;

    if (this.facts && (this.modules.speed || this.modules.localStats) && this.lastSpeedVersion!==this.facts.speedVersion) {
      this.facts.prepare();
      const primary=this.modules.speed && !this.secondary && !this.live && !this.inherited;
      this.analysis=analyze(this.facts,this.modules.speed,primary?this.speeds:null);
      Object.assign(this.analysis,{child:!!this.child,branch:!!this.parent});
      this.lastSpeedVersion=this.facts.speedVersion;
    }
    const rec=this.record;
    const speed=this.modules.speed?this.speedView():null;
    let insights=speed && this.analysis?.insights;
    const h=insights?.history;
    // Starts alone need not invalidate the cached history. Never pin the
    // previous comparison to an active turn or a new settings selection.
    if (h?.prior && (this.speeds.active || speed.timing?.status!=='completed' ||
        this.model!==h.model || this.effort!==h.effort || rec?.id!==this.turnId)) {
      const {prior,...history}=h;
      insights={...insights,history};
    }
    const current=rec && rec.id===this.turnId;
    const paired=!!(this.context && rec && this.pairedWith===rec && current);
    const context=this.context?.delta!=null && (!paired || !this.deltaBase)?
      {...this.context,delta:null}:this.context || null;
    return {
      ...metadata,
      ...(this.contextSamples?{...this.contextSamples.view(context),contextRunning:this.state==='started',
        ...(context && this.contextModel?{contextModel:this.contextModel}:{})}:{}),
      ...(context?.quality==='conflict' || current && rec.conflict && !this.needsResponse?{contextConflict:true}:{}),
      asOf:rec?.at??this.snapshot?.at??null, context, cacheDrop:this.cacheDrop??null,
      ...(this.cacheGrowth?{cacheGrowth:this.cacheGrowth}:{}),
      last:rec?.conflict?null:rec?.single??null,
      turn:current && !rec.conflict && !this.invalidTurn?rec.turn:null,
      thread:rec?.conflict || this.invalidThread?null:rec?.thread??this.snapshot?.thread??null,
      ...(current && !rec.conflict && this.invalidTurn?{invalidTurn:true}:{}),
      ...(!rec?.conflict && this.invalidThread?{invalidThread:true}:{}),
      paired,
      ...(context && this.reportParts && this.pairedWith?{composition:this.reportParts,
        ...(this.pairedWith.compositionUncertain?{compositionUncertain:true}:{})}:{}),
      source:rec?'token_usage_record':this.snapshot?'token_count':'none',
      ...speed,
      ...(this.models?{modelCache:this.models.view(this.parent,this.child,this.analysis?.turnRates)}:{}),
      ...(query && this.modules.localStats && this.analysis?{localStats:summarize(this.analysis,this.modules,query)}:{}),
      ...(insights?{insights}:{}),
      ...(this.compactions.enabled?{compaction:this.compactions.view(this.audit.compactionMarkers,paired && !this.needsResponse)}:{}),
      recentResponses:this.recentResponses.map(entry=>entry.sample),
      windows:this.rates?[...this.rates.values()].filter(group=>group.windows.length):[], autoCompactThreshold:null
    };
  }
  ingest(line,bytes=0) {
    // Discard everything other than the envelope and allowlisted event types.
    const head=line.slice(0,640);
    const type=envelopeType(line);
    if (bytes>1048576 && type!=='compacted') return this.unreadable(head,type);
    if (type==='response_item') {
      if (!this.bound || this.inherited || this.metadataOnly || !(this.modules.speed || this.composition || this.partner)) return;
      let kind=payloadKind(head);
      if (!kind && (this.composition || this.partner) && line.length>65536) {
        try {kind=projectLine(line,type).payload.type;} catch {return this.unreadable(head,type);}
      }
      const incoming=this.composition && /^(?:message|agent_message|additional_tools|custom_tool_call_output|function_call_output)$/.test(kind);
      const partnerSafe=this.partner && (responseOutputs.has(kind) || kind==='reasoning');
      const partnerWork=this.partner && (toolKinds.has(kind) || kind==='local_shell_call');
      if (!incoming && !partnerSafe && kind && !(this.modules.speed && toolKinds.has(kind)) && !partnerWork) return;
      if (!incoming && !partnerSafe && line.length>65536) return this.unreadable(head,type);
    } else if (!['session_meta','event_msg','token_usage_record','compacted','turn_context'].includes(type)) return;
    if ((this.liveOnly && type==='turn_context') || (this.metadataOnly && type==='compacted')) return;
    if (type==='event_msg') {
      const event=payloadKind(head);
      if (event && !((this.live || this.timing || this.contextSamples) && event==='task_error') &&
          !(this.partner && (beginEvents.has(event) || endEvents.has(event) || event==='agent_reasoning')) &&
          !/^(?:thread_settings_applied|(?:task|turn)_(?:started|complete)|turn_aborted|error|token_count|context_compacted|item_started|item_completed)$/.test(event)) return;
      if (this.metadataOnly && (!this.sidebarContext && event==='token_count' || event==='context_compacted' ||
          !this.live && event==='item_completed' || this.liveOnly && event==='thread_settings_applied')) return;
      const timedItem=(event==='item_started' || event==='item_completed') &&
        (this.live || this.partner || this.timing && /"(?:[cC]ommandExecution|[mM]cpToolCall|[dD]ynamicToolCall)"/.test(line));
      if (event==='item_started' && !timedItem) return;
      if (event==='item_completed' && !timedItem && !line.includes('"ContextCompaction"') &&
          !(this.timing && !this.secondary && /"[aA]gentMessage"/.test(line)) &&
          !(this.childRefs && line.includes('"SubAgentActivity"'))) return;
    }
    let row;
    try { row=projectLine(line,type,this.metadataOnly,!!this.composition,!!this.childRefs,this.liveOnly,this.facts?.requestDetails,!!this.partner); }
    catch { this.unreadable(head,type); return; }
    this.observeLegacy?.(row);
    this.apply(row);
  }
}

export function sessionRoot() {
  return join(process.env.CODEX_HOME || join(homedir(),'.codex'),'sessions');
}
// Partition days describe file creation. Allow the UTC day and the following
// day (including UTC+14), independent of local report cutoffs and DST.
export const partitionLimit=now=>new Date(now+86400000).toISOString().slice(0,10);
const parts=[/^[1-9]\d{3}$/, /^(0[1-9]|1[012])$/, /^(0[1-9]|[12]\d|3[01])$/];
export function partition(name,depth,prefix,limit) {
  if (!parts[depth].test(name)) return null;
  const date=prefix+name;
  if (date>limit || depth===2 && new Date(date).toISOString().slice(0,10)!==date) return null;
  return date;
}
// Only a timestamped rollout may carry a second UUID. Never interpret
// a segment ID as a thread, even when the first UUID is malformed.
export function rolloutPart(name) {
  const m=/^rollout-(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d)-([a-f0-9-]{36})_([a-f0-9-]{36})\.jsonl$/i.exec(name);
  if (m && uuid.test(m[2]) && uuid.test(m[3]))
    return {id:m[2].toLowerCase(),segment:m[3].toLowerCase(),time:m[1]};
  const id=/^rollout-[\w.-]{1,64}-([a-f0-9-]{36})\.jsonl$/i.exec(name)?.[1].toLowerCase();
  return uuid.test(id)?{id,segment:'',time:''}:null;
}
export const rolloutId=name=>rolloutPart(name)?.id??null;
export function orderParts(parts) {
  if (new Set(parts.map(p=>p.segment)).size!==parts.length) throw Error('AMBIGUOUS_LOG');
  return parts.sort((a,b)=>a.time.localeCompare(b.time)||a.segment.localeCompare(b.segment));
}

// Treat the local index as a hint only. A custom reader has no permission
// to query a sibling database. Never open a log path supplied by SQLite.
async function indexedPath(base,id) {
  if (base!==resolve(sessionRoot())) return;
  const dbPath=join(base,'..','state_5.sqlite');
  let db;
  try {
    const stat=await lstat(dbPath);
    if (!stat.isFile() || stat.nlink!==1 || await realpath(dbPath)!==dbPath) return;
    const {DatabaseSync}=await import('node:sqlite');
    db=new DatabaseSync(dbPath,{readOnly:true,timeout:0});
    const path=db.prepare('SELECT rollout_path FROM threads WHERE id=?').get(id)?.rollout_path;
    if (typeof path==='string') return path.replace(/^\\\\\?\\/,'');
  } catch { /* unavailable, busy or incompatible index: use plain partitions */ }
  finally { db?.close(); }
}
async function folders(dir,depth,prefix,limit,signal) {
  signal?.throwIfAborted();
  return (await readdir(dir,{withFileTypes:true})).filter(e=>e.isDirectory() && !e.isSymbolicLink() &&
    partition(e.name,depth,prefix,limit)).map(e=>e.name).sort().reverse();
}
// Resolve an exact UUID by validated filename. Never fall back to the newest thread.
export async function findRollout(id,root=sessionRoot(),signal,now=Date.now()) {
  signal?.throwIfAborted();
  if (typeof id!=='string'||!uuid.test(id)) throw Error('INVALID_THREAD');
  const base=resolve(root),limit=partitionLimit(now),wanted=id.toLowerCase();
  const hint=await indexedPath(base,wanted);
  async function directory(path) {
    signal?.throwIfAborted();
    const stat=await lstat(path).catch(error=>{if (error.code!=='ENOENT') throw error;});
    if (!stat) return false;
    if (stat.isSymbolicLink() || !stat.isDirectory() || await realpath(path)!==path) throw Error('INVALID_LOG');
    return true;
  }
  async function match(dir) {
    signal?.throwIfAborted();
    const files=(await readdir(dir,{withFileTypes:true})).filter(e=>rolloutId(e.name)===wanted);

    if (!files.length) return null;
    const parts=orderParts(files.map(e=>({...rolloutPart(e.name),path:join(dir,e.name)})));
    const file=(parts.find(p=>p.path===hint)??parts.at(-1)).path, stat=await lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink!==1 || await realpath(file)!==file) throw Error('INVALID_LOG');
    signal?.throwIfAborted();
    return file;
  }
  if (await directory(base)) {
    // An index hit skips unrelated partitions but must pass all the same
    // directory, filename, hard-link and realpath checks as discovery.
    if (hint && rolloutId(basename(hint))===wanted) {
      const day=hint.slice(base.length+1).split(/[\\/]/);
      const [y,m,d,name]=day;
      if (day.length===4 && join(base,y,m,d,name)===hint && partition(y,0,'',limit) &&
          partition(m,1,y+'-',limit) && partition(d,2,y+'-'+m+'-',limit) &&
          await directory(join(base,y)) && await directory(join(base,y,m)) && await directory(join(base,y,m,d))) {
        const file=await match(join(base,y,m,d));
        if (file===hint) return file;
      }
    }
    for (const y of await folders(base,0,'',limit,signal)) {
      for (const m of await folders(join(base,y),1,y+'-',limit,signal)) {
        for (const d of await folders(join(base,y,m),2,y+'-'+m+'-',limit,signal)) {
          const file=await match(join(base,y,m,d));
          if (file) return file;
        }
      }
    }
  }
  // A custom root (e.g. a standalone log reader) does not grant access to siblings.
  if (basename(base)==='sessions') {
    const archive=join(base,'..','archived_sessions');
    if (await directory(archive)) {
      const file=await match(archive);
      if (file) return file;
    }
  }
  signal?.throwIfAborted();
  throw Error('NO_LOG');
}

const fileId=s=>s.dev+'/'+s.ino+'/'+s.birthtimeNs;
const signatureOf=s=>fileId(s)+'/'+s.size+'/'+s.mtimeNs;
async function partStat(path) {
  const stat=await lstat(path,{bigint:true});
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink!==1n || await realpath(path)!==path) throw Error('INVALID_LOG');
  return stat;
}
// Overlap filesystem round trips for a small window of already enumerated
// logs. Keep the caller's order and per-file failures, and drain each batch
// before advancing. No handles, paths or stamps outlive this scan.
export async function* logBatches(logs,check) {
  const width=4;
  for (let i=0;i<logs.length;i+=width) {
    check();
    const batch=await Promise.all(logs.slice(i,i+width).map(async log=>{
      try {return {log,stat:await partStat(log.path)};}
      catch (error) {return {log,error};}
    }));
    check();
    yield batch;
  }
}
// Only on initial binding and rotation, only for the exact requested thread.
// The index selects the live file. Never follow a later, unselected segment.
// No decompression or device-wide history scan is authorized by this reader.
async function predecessors(file,id,root,now,signal) {
  const base=resolve(root),limit=partitionLimit(now),wanted=id.toLowerCase(),parts=[];
  // UUIDv7 records creation time. Allow the preceding UTC day for timezone
  // offsets. Older ID formats lack that bound, so retain the full search.
  const birth=wanted[14]==='7'?parseInt(wanted.slice(0,8)+wanted.slice(9,13),16):0;
  const since=birth && birth<=now?new Date(birth-86400000).toISOString().slice(0,10):'';
  let foldersVisited=0;
  async function visit(dir,depth,prefix='') {
    signal?.throwIfAborted();
    if (++foldersVisited>2048) throw Error('READ_BUDGET');
    const folder=await lstat(dir);
    if (!folder.isDirectory() || await realpath(dir)!==dir) throw Error('INVALID_LOG');
    if (depth<3) {
      for (const name of await folders(dir,depth,prefix,limit,signal)) {
        const date=prefix+name;
        if (date<since.slice(0,date.length)) break;
        await visit(join(dir,name),depth+1,date+'-');
      }
      return;
    }
    for (const entry of await readdir(dir,{withFileTypes:true})) {
      const part=rolloutPart(entry.name.replace(/(\.jsonl)\.[a-z0-9]+$/i,'$1'));
      if (part?.id!==wanted) continue;
      if (parts.length>=64) throw Error('READ_BUDGET');
      parts.push({...part,path:join(dir,entry.name),plain:entry.isFile() && /\.jsonl$/i.test(entry.name)});
    }
  }
  if (basename(base)==='sessions') {
    const archive=join(base,'..','archived_sessions');
    if (file===join(archive,basename(file))) await visit(archive,3);
    else await visit(base,0);
  } else await visit(base,0);
  const at=orderParts(parts).findIndex(p=>p.path===file);
  if (at<0) throw Error('NO_LOG');
  const prior=parts.slice(0,at);
  let bytes=0;
  for (const part of prior) {
    signal?.throwIfAborted();
    if (!part.plain) throw Error('INVALID_LOG');
    const s=await partStat(part.path);
    bytes+=Number(s.size);
    if (bytes>64*1024*1024) throw Error('READ_BUDGET');
    part.signature=signatureOf(s);
  }
  return {prior,bytes};
}

// Read whole lines only. A split UTF-8 character or incomplete final line stays buffered.
// Retain the usual 1 MiB line bound except for compacted checkpoints.
// Large replacement histories are skipped by projectLine, but the trailing
// compaction_response_id is needed to retract a previously observed response.
function overLimit(prefix,length) {
  if (length<=1048576) return false;
  if (length>4194304) return true;
  const type=prefixType(prefix.toString('utf8',0,640));
  // A trailing envelope type is unknown until newline. Defer the 1 MiB
  // decision, keeping the hard 4 MiB limit even for reordered checkpoints.
  return !!type && type!=='compacted';
}
export class Tail {
  prior=[];
  priorBytes=0;
  static async open(id,options,root=sessionRoot(),signal) {
    const tail=new Tail(null,id,options);
    await tail.follow(root,signal);
    return tail;
  }
  constructor(file,id,options) { this.file=file; this.id=id; this.options=options; this.reset(); }
  reset() {
    this.index=0;
    this.ledger=this.options?.previousLedger??new Ledger(this.id,this.options);
    this.startPart(!!this.options?.previousLedger);
  }
  startPart(expectHeader) {
    this.offset=0; this.rest=Buffer.alloc(0); this.skip=false;
    this.expectHeader=expectHeader;
    this.checkFork=false;
    this.stamp=null; this.caughtUp=false; this.identityOffset=null;
  }
  get readingPrior() {return this.index<this.prior.length || this.expectHeader;}
  discardPrior() {
    this.prior=[];
    this.priorBytes=0;
    this.historyPartial=true;
    this.reset();
  }
  async follow(root,signal,now=Date.now()) {
    if (this.nextLookup!=null && now<this.nextLookup) return;
    const initial=this.nextLookup==null;
    const path=initial && this.file?this.file:await findRollout(this.id,root,signal,now);
    this.nextLookup=now+5000;
    if (path===this.file && !initial) {
      for (const part of this.prior) {
        signal?.throwIfAborted();
        const stat=await partStat(part.path).catch(()=>null);
        if (!stat || signatureOf(stat)!==part.signature) { this.discardPrior(); break; }
      }
      return true;
    }
    if (this.ledger.metadataOnly || !rolloutPart(basename(path))?.segment) {
      if (path===this.file) return;
      this.file=path;this.prior=[];this.priorBytes=0;this.historyPartial=false;
      this.reset();
      return true;
    }
    try {
      const {prior,bytes}=await predecessors(path,this.id,root,now,signal);
      // Carry the hot ledger across a clean append-only rotation. Any rewrite,
      // backfill or index rewind instead replays checked files from scratch.
      const keep=this.caughtUp && this.ledger.bound && !this.historyPartial && !this.skip && !this.rest.length &&
        prior.length===this.prior.length+1 && this.prior.every((p,i)=>prior[i].path===p.path && prior[i].signature===p.signature) &&
        prior.at(-1).path===this.file && prior.at(-1).signature===this.stamp+'/'+this.offset+'/'+this.mtime;
      this.prior=prior;
      this.priorBytes=bytes;
      this.historyPartial=!initial && path!==this.file && !prior.length && this.file!=null;
      if (keep) { this.index=prior.length; this.startPart(true); }
      else this.reset();
    } catch {
      signal?.throwIfAborted();
      this.discardPrior();
    }
    this.file=path;
    return true;
  }
  // Both live tails and decoded history use the same bounded line parser.
  // offset always refers to decoded bytes, including this chunk.
  consume(buf,n) {
    // A short final read can leave old newlines beyond n in the reused buffer.
    const block=buf.subarray(0,n);
    let start=0,i;
    while ((i=block.indexOf(10,start))!==-1) {
      const bytes=block.subarray(start,i);
      const checkFork=this.checkFork;
      this.checkFork=false;
      if (this.skip || overLimit(this.rest,this.rest.length+bytes.length)) {
        if (this.expectHeader) throw Error('MISSING_IDENTITY');
        this.ledger.unreadable(this.rest.subarray(0,640).toString('utf8'));
      } else {
        const full=this.rest.length?Buffer.concat([this.rest,bytes]):bytes;
        // An overview does not consume response items. Decode only the
        // envelope of large, unambiguous items, never a nested type. Keep
        // the full path for unbound/rotated headers, reordered envelopes and
        // readers which need tool timing, content weights or companion state.
        const ledger=this.ledger;
        if (full.length>1024 && full.length<=1048576 && ledger.bound && !this.expectHeader &&
            !ledger.modules.speed && !ledger.composition && !ledger.partner &&
            prefixType(legacyPrefix(full.toString('utf8',0,640)))==='response_item') {
          this.rest=Buffer.alloc(0);
          start=i+1;
          continue;
        }
        const line=full.toString('utf8');
        const first=this.expectHeader;
        // A rotated log can contain repeated owner headers. Validate their
        // scope and structure before joining any rows, without adopting a
        // fork's inherited parent header as evidence for the selected chat.
        const scoped=this.options?.scopeHeader;
        if (first || scoped && (!this.ledger.bound || envelopeType(line)==='session_meta')) {
          if (envelopeType(line)!=='session_meta') throw Error('MISSING_IDENTITY');
          const p=projectLine(line,'session_meta').payload;
          if (first || !this.ledger.bound || p.id?.toLowerCase()===this.ledger.id) {
            if (p.id?.toLowerCase()!==this.ledger.id || this.ledger.bound && (
                (p.parent_thread_id??null)!==this.ledger.parentThread ||
                (p.forked_from_id??null)!==this.ledger.parent || !!p.source?.subagent!==this.ledger.child ||
                (p.source?.subagent?.thread_spawn?.parent_thread_id?.toLowerCase()??null)!==this.ledger.spawnParent))
              throw Error('THREAD_MISMATCH');
            scoped?.(projectLine(line,'session_meta','weekly').payload);
          }
        }
        if (first) {
          this.expectHeader=false;
          this.checkFork=!!(this.prior.length && this.ledger.parent && this.ledger.record);
        } else if (checkFork && envelopeType(line)==='session_meta' &&
            projectLine(line,'session_meta')?.payload?.id===this.ledger.parent) {
          // Full fork replays can repeat the declared parent's header right
          // after the verified child header. Re-read the active file alone:
          // never accept inherited records into a ledger with its own usage.
          throw Error('SEGMENT_CHANGED');
        }
        const bound=this.ledger.bound;
        this.ledger.ingest(line,full.length);
        if ((first || !bound) && this.ledger.bound) {
          const found=/"id"\s*:\s*("[a-f0-9-]{36}")/i.exec(line);
          if (found && found[1].slice(1,-1).toLowerCase()===this.id.toLowerCase())
            this.identityOffset=this.offset-n+i-full.length+full.indexOf(found[1]);
        }
      }
      this.skip=false; this.rest=Buffer.alloc(0); start=i+1;
    }
    if (!this.skip && start<n) {
      this.rest=Buffer.concat([this.rest,buf.subarray(start,n)]);
      if (overLimit(this.rest,this.rest.length)) {
        this.skip=true; this.rest=Buffer.from(this.rest.subarray(0,640));
      }
    }
  }
  async refresh(budget=8*1024*1024,query=null,signal=null,permit=null) {
    const segmented=this.prior.length>0;
    while (budget>0) {
      signal?.throwIfAborted();
      const part=this.prior[this.index];
      if (!this.caughtUp && segmented && permit && await permit()===false) throw Error('PRIVACY_REQUIRED');
      this.readBytes=0;
      try {
        await this.readPart(part,budget,signal);
        if (!this.caughtUp) return null;
        if (!part && this.expectHeader) {this.caughtUp=false;return null;}
        if (!part) {
          const snapshot=this.ledger.view(query);
          if (snapshot && this.historyPartial) snapshot.historyPartial=true;
          return snapshot;
        }
        if (this.expectHeader || !this.ledger.bound || this.skip || this.rest.length) throw Error('INCOMPLETE_LOG');
        this.index++;
        this.startPart(true);
      } catch (error) {
        signal?.throwIfAborted();
        if (!this.prior.length || !part && !this.expectHeader && error.message!=='SEGMENT_CHANGED') throw error;
        // A damaged prefix must not take the current, independently verifiable
        // window down with it. A second failure on the active file propagates.
        this.discardPrior();
      }
      budget-=this.readBytes;
    }
    return null;
  }
  async readPart(part,budget,signal) {
    signal?.throwIfAborted();
    const path=part?.path??this.file;
    const link=await partStat(resolve(path));
    signal?.throwIfAborted();
    const file=await open(path,'r');
    try {
      const stat=await file.stat({bigint:true});
      if (!stat.isFile() || stat.nlink!==1n || fileId(link)!==fileId(stat)) throw Error('INVALID_LOG');
      if (part && part.signature!==signatureOf(stat)) throw Error('SEGMENT_CHANGED');
      const stamp=fileId(stat);
      const size=Number(stat.size);
      if (this.stamp!=null && (this.stamp!==stamp || size<this.offset || (size===this.offset && this.mtime!==stat.mtimeNs))) {
        if (this.prior.length) throw Error('SEGMENT_CHANGED');
        this.reset();
      }
      // Truncate + refill can grow a file between two polls without changing
      // its inode. Re-check only the exact quoted UUID and the last complete
      // record delimiter on growth, not the history. Charge both to the budget.
      this.verificationBytes=0;
      if (this.offset && !this.expectHeader && this.ledger.bound && size>this.offset && this.mtime!==stat.mtimeNs) {
        if (budget<40) throw Error('READ_BUDGET');
        const check=Buffer.alloc(39);
        let matches=false;
        if (this.identityOffset!=null) {
          signal?.throwIfAborted();
          this.verificationBytes=(await file.read(check,0,38,this.identityOffset)).bytesRead;
          matches=this.verificationBytes===38 && check.toString('utf8',0,38).toLowerCase()===JSON.stringify(this.id.toLowerCase());
          if (matches && !this.skip && this.offset>this.rest.length) {
            this.verificationBytes+=(await file.read(check,38,1,this.offset-this.rest.length-1)).bytesRead;
            matches=check[38]===10;
          }
        }
        this.readBytes+=this.verificationBytes;
        budget-=this.verificationBytes;
        if (!matches) {
          if (this.prior.length) throw Error('SEGMENT_CHANGED');
          this.reset();
        }
      }
      this.stamp=stamp; this.mtime=stat.mtimeNs;
      const buf=this.offset<size?Buffer.allocUnsafe(65536):null;
      while (this.offset<size && budget>0) {
        signal?.throwIfAborted();
        const {bytesRead:n}=await file.read(buf,0,Math.min(size-this.offset,buf.length,budget),this.offset);
        signal?.throwIfAborted();
        if (!n) break;
        this.offset+=n; budget-=n; this.readBytes+=n;
        this.consume(buf,n);
      }
      this.caughtUp=this.offset>=size;
    } finally { await file.close(); }
  }
}
