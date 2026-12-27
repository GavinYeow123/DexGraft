import {lstat,realpath} from 'node:fs/promises';
import {agentLabel as label,agentState} from './composition.mjs';
import {Tail,uuid} from './telemetry.mjs';
import {quote} from './cost.mjs';
import {addCoverage,verifiedInputs} from './insights.mjs';

const MiB=1024*1024, limit=12;
const idOf=x=>typeof x==='string' && uuid.test(x)?x.toLowerCase():null;
const stateOf=s=>s==='task_complete'?'completed':s==='turn_aborted' || s==='interrupted'?'aborted':
  s==='error'?'failed':agentState(s);
const count=x=>Number.isSafeInteger(x) && x>=0;
const oversized=Symbol('oversized'), indirect=Symbol('indirect');
// Disposable numbers only. A name (including a missing or duplicate one)
// or a row position cannot safely restore an expanded child after sorting.
let nextSlot=0;

// The child's first prompt can contain its parent's history. Only count usage
// reported by this child. The existing timeline retracts conflicting duplicates
// and late compaction charges. Never add a cumulative snapshot to the sum.
function cumulative(responses) {
  let total=0, input=0, cached=0;
  for (const {usage:u} of responses) {
    if (!count(total+u.total)) return null;
    total+=u.total;
    input+=u.input;
    cached=cached!=null && (u.cached!=null || !u.input)?cached+(u.cached??0):null;
  }
  return responses.length?{total,input,cached}:null;
}

// A child may inherit a nonzero thread counter from its parent. Verify the
// sum against each child's own turn counters, never against that baseline.
function summaryCounts(tail,usage,responses) {
  const unknown={partial:true,responses:null,toolCalls:null};
  const {facts,speeds,audit}=tail.ledger;
  if (!usage || tail.historyPartial || tail.skip || tail.rest.length || facts.conflicts || facts.bad ||
      facts.unplaced || audit.ignoredLines || facts.timeline.requests.length!==responses.length) return unknown;
  const groups=new Map(), seen=new Set();
  for (const {record:r} of facts.timeline.requests) {
    if (seen.has(r.response) || !r.turnUsage) return unknown;
    seen.add(r.response);
    const g=groups.get(r.turn)??{};
    groups.set(r.turn,g);
    addCoverage(g,r);
    if (!g.last || r.turnUsage.total>=g.last.total) g.last=r.turnUsage;
  }
  for (const g of groups.values()) {
    const verified=verifiedInputs(g,g.last);
    if (!verified || (usage.cached!=null && verified.cached==null)) return unknown;
  }
  const result={partial:false,responses:responses.length,toolCalls:null};
  // Forked children may lack their own start. Count only distinct keyed
  // events observed after the child's first attributed report. This is a
  // lower bound and never substitutes for a complete toolCalls reading.
  if (tail.ledger.child && tail.ledger.modules.speed && speeds.toolIds.size) {
    const owned=new Set();
    for (const [id,t] of speeds.turns)
      if (groups.has(id) && t.start==null && !t.failed && !facts.terminals.get(id)?.failed) owned.add(t.seq);
    let observed=0;
    for (const entry of speeds.toolIds.values()) if (entry.afterReport && owned.has(entry.seq)) observed++;
    if (observed) result.observedToolCalls=observed;
  }
  // The terminal ledger retains de-duplicated calls even after a turn leaves
  // the recent speed samples. Never infer zero when a start was inherited.
  if (!tail.ledger.modules.speed || speeds.unclaimedToolMs!=null ||
      speeds.turns.size+speeds.retired.size!==groups.size) return result;
  let calls=0;
  for (const id of groups.keys()) {
    const end=facts.terminals.get(id), t=speeds.turns.get(id);
    const n=end?end.toolCalls:t && t===speeds.active?speeds.toolCalls(t):null;
    if (!count(n) || t?.failed || t?.toolGap || end?.failed) return result;
    calls+=n;
  }
  if (calls<speeds.toolIds.size || (!calls && audit.toolItems)) return result;
  return {...result,toolCalls:calls};
}

function project(ref,tail,snapshot,book,summary,status) {
  // The header may be verified before we reach the end of a large log. Do
  // not publish a partial total, or an inherited/previous context as current.
  const ledger=tail.ledger, responses=snapshot && ledger.analysis?.responses;
  const latest=responses?.at(-1);
  const model=label(latest?.model)??label(ref.model);
  const effort=label(latest?.effort)??(model && model===ref.model?label(ref.effort):null);
  const paired=ledger.pairedWith;
  const valid=r=>r && !ledger.facts.byResponse.get(r.id+'/'+r.response)?.conflict &&
    !ledger.facts.checkpoints.has(r.response);
  const context=snapshot?.context && latest && latest.at===ledger.record?.at && valid(ledger.record) &&
    valid(paired) && paired.id===ledger.turnId && (snapshot.paired || paired.model && paired.model===model)
    ?snapshot.context:null;
  const usage=responses && cumulative(responses);
  const cost=usage && book?quote(responses,book):null;
  const totals={total:usage?.total??null,cached:usage?.cached??null,input:usage?.input??null,
    ...(cost && cost.count===cost.priced && cost.usd!=null?{usd:cost.usd}:{})};
  const counts=summaryCounts(tail,usage,responses);
  if (summary) return {...totals,...counts};
  // A new parent notice can precede this turn's first child record. Never
  // attach a previous run's speed to an acknowledged or restarted task.
  const {state,endedAt}=status.row, speed=snapshot?.speed;
  const rate=!status.local?null:state==='completed' && endedAt===instant(speed?.latest?.at)?
    speed?.latest?.rate:state==='started' && ledger.speeds.active?.id===ledger.live.id?speed?.current?.rate:null;
  return {name:label(ref.name),model,effort,state,tokens:context?.tokens??null,capacity:context?.capacity??null,
    ...(!latest?.model && model?{assigned:true}:{}),
    ...(context && !snapshot.paired?{prior:true}:{}),
    ...totals,...(counts.partial?(usage?{partial:true}:{}):counts),
    rate:Number.isFinite(rate) && rate>0?rate:null};
}

const running=s=>s==='started' || s==='waiting';
const stopped=s=>s==='failed' || s==='aborted';
function instant(value) {
  const ms=typeof value==='string' && /^\d{4}-\d\d-\d\dT/.test(value)?Date.parse(value):value;
  return Number.isSafeInteger(ms) && ms>0 && ms<=8640000000000000?ms:null;
}

// Match the native Codex palette for verified child UUIDs. Only the
// 28-way image index leaves this reader. It can collide and is not a key.
function avatarIndex(id) {
  let hash=0;
  for (let i=0;i<id.length;i++) hash=(31*hash+id.charCodeAt(i))%0x7fffffff;
  return hash%28;
}

function childStatus(ref,run) {
  const notice=stateOf(ref.state);
  const at=instant(ref.stateAt);
  const latestStart=instant(ref.lastStartAt)??(notice==='started'?at:null);
  let start=instant(ref.startedAt)??(notice==='started'?at:null);
  const previousNotice=latestStart && latestStart<=run?.previousAt;
  const report=run?.lastReport;
  // Notification timestamps are observations, not the child's own clock.
  // Never reuse a prior completion, action or start after a follow-up.
  if (run?.state) {
    if (start && start<=run.previousAt) start=null;
    if (run.endedAt && latestStart>run.endedAt) {
      if (!start || start<=run.endedAt) start=latestStart;
      run=null;
    } else if (start && start>(run.endedAt??run.at+1000)) run=null;
  }
  // Only a scoped tool start after the wait can resume the same turn.
  // A late completion, replay or usage report is not evidence of a restart.
  const waiting=notice==='waiting';
  const boundary=run?.endedAt??run?.startedAt??0;
  // A parent can acknowledge completion of the delegation even when the
  // child's own turn failed or was interrupted. A later start reset run above.
  const genericEnd=notice==='completed' && stopped(run?.state);
  const newer=notice && at && at>boundary && notice!=='started' && !previousNotice && !genericEnd &&
    !(waiting && (run?.endedAt || run?.toolStartedAt>at));
  const state=!run?.state || newer?notice:run.state;
  const localEnd=state && state===run?.state?run.endedAt:null;
  const endedAt=state && !running(state)?localEnd??at:null;
  const first=run?.startedAt??start;
  const startedAt=state && first && (!endedAt || first<=endedAt)?first:null;
  const approximate=!!(startedAt && !run?.startedAt || endedAt && !localEnd);
  const row={state,startedAt,endedAt,approximate,
    activity:state==='started'?run?.activity??null:null};
  return {row,local:!!state && state===run?.state,last:Math.max(run?.at??0,notice==='started'?at??0:0,report??0)};
}

// A crash can leave only a start event. Recheck even when the underlying
// file has not changed. Never turn silence into a successful completion.
function visibleLive({row,last},now) {
  if (row.state!=='started' || last && last<=now+1000 && now-last<=15*60*1000) return row;
  return {...row,state:null,startedAt:null,endedAt:null,activity:null,approximate:false};
}

// Only idle a finished summary when every selected child was verified. Even
// then, recheck capped sets occasionally. A new parent event bypasses the wait.
export function liveIdleMs(refs,{liveRows,omitted,capped=0}) {
  const terminal=row=>['completed','failed','aborted'].includes(row.state);
  if(!liveRows?.length || omitted!==capped || liveRows.length+capped!==refs.length ||
     !refs.every(terminal) || !liveRows.every(row=>terminal(row) && row.endedAt && !row.approximate))return 0;
  return capped?15000:Infinity;
}

// The live batch and a requested usage reading share identity, budget and
// replay checks. A one-off reading never replaces the live ledger or slot.
async function readChild({directory,parentId},id,entry,options,budget,guard,verify) {
  if (entry.tail) await entry.tail.follow(directory,{throwIfAborted:guard});
  const tail=entry.tail??=await Tail.open(id,options,directory,{throwIfAborted:guard});
  // A walk for one child can outlive the parent pulse. Do not open
  // another log after permission changes or the popover is closed.
  await verify();
  const stat=await lstat(tail.file,{bigint:true});
  if (!stat.isFile() || stat.nlink!==1n) throw Error('INVALID_LOG');
  if (stat.size>64*MiB) throw oversized;
  if (tail.priorBytes+Number(stat.size)>64*MiB) tail.discardPrior();
  // Tail calls this between 64 KiB reads. Stop on a wrong parent and
  // cap retained replay keys without silently evicting any of them.
  const gate={throwIfAborted() {
    guard();
    const l=tail.ledger;
    if (l.bound && l.child && l.spawnParent && l.spawnParent!==parentId && l.spawnParent!==id) throw indirect;
    if (l.bound && (!l.child || l.spawnParent!==parentId)) throw Error('WRONG_PARENT');
    if (l.facts?.rows.length>16384 || l.responses.size+l.pastTurns.size>8192 ||
        l.live?.retired.size>8192) throw oversized;
  }};
  const stamp=stat.dev+'/'+stat.ino+'/'+stat.birthtimeNs;
  const unchanged=tail.caughtUp && stamp===tail.stamp && tail.mtime===stat.mtimeNs &&
    BigInt(tail.offset)===stat.size && await realpath(tail.file)===tail.file;
  gate.throwIfAborted();
  const snapshot=unchanged?entry.snapshot:await tail.refresh(budget,null,gate,verify);
  await verify();
  gate.throwIfAborted();
  if (tail.readingPrior) return;
  if (tail.stamp!==stamp) throw Error('INVALID_LOG');
  entry.snapshot=snapshot;
  tail.ledger.rates.clear();
  tail.ledger.project=null;
  tail.ledger.facts?.directories.clear();
  return tail;
}

// Check the published file and any verified predecessors before reusing a
// reading. File timestamps are for invalidation only, never activity times.
async function stillCurrent(tail,prior,guard) {
  async function signature(path) {
    guard();
    const s=await lstat(path,{bigint:true});
    if (!s.isFile() || s.nlink!==1n || await realpath(path)!==path) return null;
    return s.dev+'/'+s.ino+'/'+s.birthtimeNs+'/'+s.size+'/'+s.mtimeNs;
  }
  if (await signature(tail.file)!==tail.stamp+'/'+tail.offset+'/'+tail.mtime) return false;
  for (const part of prior) if (await signature(part.path)!==part.signature) return false;
  return true;
}

function detailRow(slot,ref,{tail,snapshot,row:usage},now) {
  const {ledger}=tail, run=ledger.live;
  const status=childStatus(ref,run);
  const row=usage && Object.hasOwn(usage,'model')?usage:project(ref,tail,snapshot,null,false,status);
  // A follow-up may start in the parent before the child has written its
  // first new response. Its cumulative total remains useful across turns.
  const last=ledger.analysis?.responses.at(-1);
  const old=last && (!ledger.record || ledger.record.at!==last.at || ledger.record.conflict || ledger.record.id!==ledger.turnId ||
    run?.id && run.id!==ledger.record.id ||
    status.row.startedAt && instant(last.at)<status.row.startedAt);
  const reported=!old && label(last?.model), model=reported||label(ref.model);
  const effort=reported?label(last.effort):model?label(ref.effort):null;
  const times=[status.last,status.row.endedAt,status.row.startedAt,
    status.row.state==='waiting'?instant(ref.stateAt):null];
  const lastAt=Math.max(0,...times.filter(t=>instant(t) && t<=now))||null;
  return {slot,model,effort,assigned:!!model && !reported,prior:!old && !!row.prior,
    partial:!!(row.partial || tail.historyPartial || tail.skip || tail.rest.length || ledger.facts.conflicts ||
      ledger.facts.bad || ledger.facts.unplaced || ledger.audit.ignoredLines),
    tokens:old?null:row.tokens,capacity:old?null:row.capacity,total:row.total,lastAt};
}

// One reader lives for one visible subscription on one parent. Refs come
// from that parent's own SubAgentActivity events, never from the page.
export class ChildReader {
  #entries=new Map();
  #published=new Map();
  #cached;
  #request;
  #indirect;
  constructor({parentId,directory,signal,speed=true,summary=false,permit,live=false,liveOnly=false,now=Date.now,excluded=new Set()}) {
    this.#indirect=excluded;
    this.parentId=idOf(parentId);
    if (!this.parentId) throw Error('INVALID_THREAD');
    this.directory=directory;
    this.signal=signal;
    this.permit=permit;
    this.summary=summary;
    this.live=live || liveOnly;
    this.liveOnly=liveOnly;
    this.now=now;
    // The context view needs the same scoped turn tracker even with the
    // native summary collapsed. A speed-only summary still needs no states.
    this.options={speed:speed && !liveOnly,localStats:!speed && !liveOnly,
      modelCache:false,compaction:false,details:false,live:this.live || !summary,liveOnly};
  }
  directRefs(refs) {
    return this.#indirect.size?refs.filter(r=>!this.#indirect.has(idOf(r?.id))):refs;
  }
  async detail(slot,signal) {
    const target=this.#published.get(slot);
    if (!target || !Number.isSafeInteger(slot) || slot<=0) return null;
    const {id,entry,ref}=target, request=this.#request={};
    const guard=()=>{
      this.signal?.throwIfAborted();
      signal?.throwIfAborted();
      if (request!==this.#request || this.#published.get(slot)!==target || this.#indirect.has(id))
        throw Error('STALE_CHILD');
    };
    const verify=async()=>{
      guard();
      if (this.permit && await this.permit()!==true) throw Error('PRIVACY_REQUIRED');
      guard();
    };
    try {
      await verify();
      const {tail,key}=entry;
      if (!tail.caughtUp || !entry.snapshot || tail.readingPrior) return null;
      const cached=this.#cached;
      if (cached?.slot===slot && cached.key===key && await stillCurrent(tail,cached.prior,guard)) {
        await verify();
        return {...cached.row};
      }
      let source=entry;
      if (this.liveOnly) {
        if (!await stillCurrent(tail,[],guard)) return null;
        const options={...this.options,liveOnly:false,localStats:true};
        source={tail:new Tail(tail.file,id,options)};
        // Recheck permission between slices, including on large rotations.
        for (let i=0;i<32 && !source.snapshot;i++)
          await readChild(this,id,source,options,2*MiB,guard,verify);
      }
      const full=source.tail;
      if (!source.snapshot || !full.ledger.bound || !full.ledger.child || full.ledger.spawnParent!==this.parentId ||
          full.file!==tail.file || full.stamp!==tail.stamp || full.mtime!==tail.mtime || full.offset!==tail.offset ||
          !await stillCurrent(tail,full.prior,guard)) return null;
      await verify();
      const row=detailRow(slot,ref,source,this.now());
      this.#cached=full.historyPartial?null:{slot,key,row,prior:full.prior};
      return {...row};
    } catch {
      if (this.#request===request) this.#cached=null;
      return null;
    }
  }
  async refresh(refs,book=null) {
    this.#published.clear();
    const {parentId,signal}=this;
    signal?.throwIfAborted();
    const unique=new Map();
    for (const ref of refs) {
      const id=idOf(ref?.id);
      if (!id || id===parentId) continue;
      const prev=unique.get(id);
      unique.delete(id);
      unique.set(id,{name:ref.name??prev?.name,model:ref.model??prev?.model,
        effort:ref.effort??prev?.effort,state:ref.state??prev?.state,stateAt:ref.stateAt??prev?.stateAt,
        startedAt:ref.startedAt,lastStartAt:ref.lastStartAt});
    }
    // An ancestor can receive notices about a grandchild. A valid spawn
    // header for another parent is conclusive for this parent ledger.
    for (const id of this.#indirect) if (!unique.delete(id)) this.#indirect.delete(id);
    const active=[],rest=[];
    for (const pair of unique) (running(pair[1].state)?active:rest).push(pair);
    const priority=active.slice(-limit);
    // Keep known failures and interruptions ahead of ordinary recent history
    // for admission only. Preserve the existing display order and read cap.
    const room=limit-priority.length;
    let history=room?rest:[];
    if (history.length>room) {
      const keep=new Set();
      for (let i=rest.length-1;i>=0 && keep.size<room;i--) {
        const [id,ref]=rest[i], prior=this.#entries.get(id)?.live?.row;
        if (stopped(stateOf(ref.state)) || stopped(prior?.state) && !(instant(ref.lastStartAt)>prior.endedAt))
          keep.add(id);
      }
      for (let i=rest.length-1;i>=0 && keep.size<room;i--) keep.add(rest[i][0]);
      history=rest.filter(([id])=>keep.has(id));
    }
    const selected=new Map([...priority,...history]);
    for (const id of this.#entries.keys()) if (!selected.has(id)) this.#entries.delete(id);
    if (!selected.size) {
      this.#cached=null;
      return {rows:[],omitted:0,...(this.live?{liveRows:[]}:null)};
    }
    const queue=[...selected], results=[], budget=Math.min(2*MiB,Math.floor(4*MiB/selected.size));
    const check=this.permit, stop=new AbortController();
    const guard=()=>{
      signal?.throwIfAborted();
      stop.signal.throwIfAborted();
    };
    const verify=async()=>{
      guard();
      if (check && await check()!==true) throw Error('PRIVACY_REQUIRED');
      guard();
    };
    const read=async([id,ref])=>{
      guard();
      const entry=this.#entries.get(id)??{};
      if (entry.retryAt>performance.now()) return;
      this.#entries.set(id,entry);
      try {
        const tail=await readChild(this,id,entry,this.options,budget,guard,verify);
        if (tail?.ledger.bound) {
          const {snapshot}=entry;
          entry.failures=0;
          // The file can be unchanged for many heartbeats. Do not sum or
          // reprice thousands of responses on every idle poll.
          const key=JSON.stringify([tail.index,tail.offset,ref,!!snapshot]);
          if (entry.ledger!==tail.ledger || entry.key!==key || entry.book!==book) {
            if (this.options.live) entry.live=childStatus(ref,snapshot && !tail.skip?tail.ledger.live:null);
            if (!this.liveOnly) {
              entry.row=project(ref,tail,snapshot,book,this.summary,entry.live);
              entry.stale=null;
            }
            const expanded=!this.summary && entry.row?.responses!=null;
            if ((this.live || expanded) && (entry.ledger!==tail.ledger || !entry.slot)) entry.slot=++nextSlot;
            if (expanded) entry.row.slot=entry.slot;
            if (this.live) Object.assign(entry.live.row,{slot:entry.slot,name:label(ref.name),avatar:avatarIndex(id)});
            entry.key=key;entry.ledger=tail.ledger;entry.book=book;
          }
          return entry;
        }
      } catch (error) {
        guard();
        if(error?.message==='PRIVACY_REQUIRED') throw error;
        if (error===indirect) {
          this.#indirect.add(id);
          this.#entries.delete(id);
          selected.delete(id);
          unique.delete(id);
          return;
        }
        entry.tail=entry.ledger=entry.row=entry.stale=entry.live=entry.snapshot=null;
        entry.failures=Math.min(6,(entry.failures||0)+1);
        entry.retryAt=error===oversized?Infinity:performance.now()+Math.min(60000,2000*2**(entry.failures-1));
      }
    };
    // Reserve a slice of the shared 4 MiB before dispatch. Join siblings
    // on cancellation so a late completion cannot race the next refresh.
    let index=0;
    async function worker() {
      try {
        while (index<queue.length) {
          const i=index++;
          results[i]=await read(queue[i]);
        }
      } catch (error) { stop.abort(error); }
    }
    await Promise.all(Array.from({length:Math.min(3,queue.length)},worker));
    guard();
    const entries=results.filter(Boolean), now=this.options.live && this.now();
    if (this.live) {
      for (const [i,entry] of results.entries()) if (entry) {
        const [id,ref]=queue[i];
        this.#published.set(entry.slot,{id,ref,entry});
      }
      if (this.#cached && !this.#published.has(this.#cached.slot)) this.#cached=null;
    }
    const visible=this.options.live && entries.map(e=>visibleLive(e.live,now));
    const rows=this.liveOnly?[]:entries.map((entry,i)=>{
      if (this.summary || entry.row.state===visible[i].state) return entry.row;
      return entry.stale??={...entry.row,state:visible[i].state,rate:null};
    });
    return {rows,omitted:unique.size-entries.length,
      ...(this.live && unique.size>selected.size?{capped:unique.size-selected.size}:null),
      ...(this.live?{liveRows:visible}:null)};
  }
}
