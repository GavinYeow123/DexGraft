import {lstat,realpath} from 'node:fs/promises';
import {agentLabel as label} from './composition.mjs';
import {Tail,findRollout,uuid} from './telemetry.mjs';
import {quote} from './cost.mjs';
import {addCoverage,verifiedInputs} from './insights.mjs';

const MiB=1024*1024, limit=12;
const idOf=x=>typeof x==='string' && uuid.test(x)?x.toLowerCase():null;
const stateOf=s=>['started','completed','failed','aborted'].includes(s)?s:
  s==='task_complete'?'completed':s==='turn_aborted'?'aborted':s==='error'?'failed':null;
const count=x=>Number.isSafeInteger(x) && x>=0;
const oversized=Symbol('oversized');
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
  if (!usage || tail.skip || tail.rest.length || facts.conflicts || facts.bad ||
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

function project(ref,tail,snapshot,book,summary) {
  // The header may be verified before we reach the end of a large log. Do
  // not publish a partial total, or an inherited/previous context as current.
  const ledger=tail.ledger, responses=snapshot && ledger.analysis?.responses;
  const latest=responses?.at(-1);
  const model=label(latest?.model)??label(ref.model);
  const effort=label(latest?.effort)??(model && model===ref.model?label(ref.effort):null);
  // Parent notifications can arrive after the child stopped writing, or
  // announce a new run before its first local report. Never reuse an old rate.
  const local=stateOf(snapshot?.state), notified=stateOf(ref.state);
  const newer=notified && ref.stateAt && snapshot?.stateAt && ref.stateAt>snapshot.stateAt;
  const state=newer?notified:local??notified;
  const paired=ledger.pairedWith;
  const valid=r=>r && !ledger.facts.byResponse.get(r.id+'/'+r.response)?.conflict &&
    !ledger.facts.checkpoints.has(r.response);
  const context=snapshot?.context && latest && latest.at===ledger.record?.at && valid(ledger.record) &&
    valid(paired) && paired.id===ledger.turnId && (snapshot.paired || paired.model && paired.model===model)
    ?snapshot.context:null;
  const speed=snapshot?.speed;
  const rate=newer && state!==local?null:state==='completed' && speed?.latest?.at===snapshot?.stateAt?
    speed?.latest?.rate:state==='started'?speed?.current?.rate:null;
  const usage=responses && cumulative(responses);
  const cost=usage && book?quote(responses,book):null;
  const totals={total:usage?.total??null,cached:usage?.cached??null,input:usage?.input??null,
    ...(cost && cost.count===cost.priced && cost.usd!=null?{usd:cost.usd}:{})};
  const counts=summaryCounts(tail,usage,responses);
  if (summary) return {...totals,...counts};
  return {name:label(ref.name),model,effort,state,tokens:context?.tokens??null,capacity:context?.capacity??null,
    ...(!latest?.model && model?{assigned:true}:{}),
    ...(context && !snapshot.paired?{prior:true}:{}),
    ...totals,...(counts.partial?{}:counts),
    rate:Number.isFinite(rate) && rate>0?rate:null};
}

// One reader lives for one open popover on one parent. Refs are collected
// from that parent's own SubAgentActivity events, never supplied by the page.
export class ChildReader {
  #entries=new Map();
  constructor({parentId,directory,signal,speed=true,summary=false,permit}) {
    this.parentId=idOf(parentId);
    if (!this.parentId) throw Error('INVALID_THREAD');
    this.directory=directory;
    this.signal=signal;
    this.permit=permit;
    this.summary=summary;
    // Either flag enables the response timeline. No stats query is requested.
    this.options={speed,localStats:!speed,modelCache:false,compaction:false,details:false};
  }
  async refresh(refs,book=null) {
    const {parentId,directory,signal}=this;
    signal?.throwIfAborted();
    const unique=new Map();
    for (const ref of refs) {
      const id=idOf(ref?.id);
      if (!id || id===parentId) continue;
      const prev=unique.get(id);
      unique.delete(id);
      unique.set(id,{name:ref.name??prev?.name,model:ref.model??prev?.model,
        effort:ref.effort??prev?.effort,state:ref.state??prev?.state,stateAt:ref.stateAt??prev?.stateAt});
    }
    const active=[],rest=[];
    for (const pair of unique) (pair[1].state==='started'?active:rest).push(pair);
    const running=active.slice(-limit);
    const selected=new Map([...running,...rest.slice(Math.max(0,rest.length-(limit-running.length)))]);
    for (const id of this.#entries.keys()) if (!selected.has(id)) this.#entries.delete(id);
    if (!selected.size) return {rows:[],omitted:0};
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
        const tail=entry.tail??=new Tail(await findRollout(id,directory,{throwIfAborted:guard}),id,this.options);
        // A walk for one child can outlive the parent pulse. Do not open
        // another log after permission changes or the popover is closed.
        await verify();
        const stat=await lstat(tail.file,{bigint:true});
        if (!stat.isFile() || stat.nlink!==1n) throw Error('INVALID_LOG');
        if (stat.size>64*MiB) throw oversized;
        // Tail calls this between 64 KiB reads. Stop on a wrong parent and
        // cap retained replay keys without silently evicting any of them.
        const gate={throwIfAborted() {
          guard();
          const l=tail.ledger;
          if (l.bound && (!l.child || l.spawnParent!==parentId)) throw Error('WRONG_PARENT');
          if (l.facts.rows.length>16384 || l.responses.size+l.pastTurns.size>8192) throw oversized;
        }};
        const stamp=stat.dev+'/'+stat.ino+'/'+stat.birthtimeNs;
        const unchanged=tail.caughtUp && stamp===tail.stamp && tail.mtime===stat.mtimeNs &&
          BigInt(tail.offset)===stat.size && await realpath(tail.file)===tail.file;
        gate.throwIfAborted();
        const snapshot=unchanged?entry.snapshot:await tail.refresh(budget,null,gate);
        await verify();
        gate.throwIfAborted();
        if (tail.stamp!==stamp) throw Error('INVALID_LOG');
        entry.snapshot=snapshot;
        tail.ledger.rates.clear();
        tail.ledger.project=null;
        tail.ledger.facts.directories.clear();
        if (tail.ledger.bound) {
          entry.failures=0;
          // The file can be unchanged for many heartbeats. Do not sum or
          // reprice thousands of responses on every idle poll.
          const key=JSON.stringify([tail.offset,ref,!!snapshot]);
          if (entry.ledger!==tail.ledger || entry.key!==key || entry.book!==book) {
            entry.row=project(ref,tail,snapshot,book,this.summary);
            if (!this.summary && entry.row.responses!=null) {
              if (entry.ledger!==tail.ledger || !entry.slot) entry.slot=++nextSlot;
              entry.row.slot=entry.slot;
            }
            entry.key=key;entry.ledger=tail.ledger;entry.book=book;
          }
          return entry.row;
        }
      } catch (error) {
        guard();
        if(error?.message==='PRIVACY_REQUIRED') throw error;
        entry.tail=entry.ledger=entry.row=entry.snapshot=null;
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
    const rows=results.filter(Boolean);
    return {rows,omitted:unique.size-rows.length};
  }
}
