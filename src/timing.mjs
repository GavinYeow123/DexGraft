import {createHash} from 'node:crypto';

// A turn timer is independent of token sampling. Keep only numeric evidence
// in this ledger, which is retired with the currently bound rollout.
const instant=n=>Number.isSafeInteger(n) && n>0 && n<=8640000000000000;
const epoch=n=>instant(n)?(n<1e11?n*1000:n):null;
const skew=(a,b)=>a!=null && b!=null && Math.abs(a-b)>1000;
const toolKinds=new Set(['CommandExecution','McpToolCall','DynamicToolCall',
  'commandExecution','mcpToolCall','dynamicToolCall']);
// A missing terminal, after a crash or rotation, cannot run forever. The
// renderer also checks the adapter heartbeat and only ticks while visible.
const freshness=15*60*1000;

function union(ranges,cutoff=Infinity) {
  let total=0,last=0;
  for (const [start,end] of ranges.sort((a,b)=>a[0]-b[0])) {
    if (start>=cutoff) break;
    total+=Math.max(0,Math.min(end,cutoff)-Math.max(start,last));
    last=Math.max(last,end);
  }
  return total;
}

// Official times can be truncated to seconds. Respect the millisecond
// duration if it agrees with the endpoints to within that precision.
function interval(turn,official) {
  if (turn.conflict || official?.conflict) return null;
  const {start,end,duration,status}=turn;
  if (official && (status && status!=='completed' || skew(start,official.start) ||
      skew(end,official.end) || duration!=null && official.duration!=null && duration!==official.duration)) return null;
  const finish=end??official?.end;
  const span=duration??official?.duration;
  const begin=start??official?.start??(span && finish!=null?finish-span:null);
  if (!instant(begin) || !instant(finish) || finish<begin ||
      span!=null && (!instant(span) || skew(finish-begin,span))) return null;
  const stop=span!=null?begin+span:finish;
  return stop>begin && instant(stop)?[begin,stop]:null;
}

export class TurnTiming {
  rows=new Map();
  toolSize=0;
  constructor(safeKey) { this.key=safeKey; }
  touch(id,ms) {
    if (!this.key(id)) return null;
    if (!this.rows.has(id)) {
      this.cached=null;
      this.rows.set(id,{});
    }
    const t=this.rows.get(id);
    // A new live report only renews the lease, never re-sort all historical
    // turns or tool intervals. Keep previously returned snapshots immutable.
    if (instant(ms) && !t.status && (!t.last || ms>t.last)) {
      // A fresh usage report can resume a stalled clock without proving
      // that a tool seen before the gap is still running.
      if (t.last && ms-t.last>=freshness) this.clearOpen(id);
      t.last=ms;
      if (this.cached?.status==='running' && this.activeId===id)
        this.cached={...this.cached,liveUntilMs:ms+freshness};
    }
    return t;
  }
  gap(id) {
    this.partial=true;
    this.cached=null;
    const t=this.rows.get(id);
    if (t) t.uncertain=true;
  }
  start(id,ms) {
    const t=this.touch(id,ms);
    if (!t) return this.gap();
    this.cached=null;
    if (!instant(ms) || t.start!=null && t.start!==ms) t.conflict=true;
    else t.start=ms;
  }
  finish(id,ms,p,status,toolCalls) {
    const t=this.touch(id,ms);
    if (!t) return this.gap();
    this.cached=null;
    if (t.status && t.status!==status) t.stateConflict=true;
    if (t.stateConflict || skew(t.end,ms) ||
        p.duration_ms!=null && (!instant(p.duration_ms) || t.duration!=null && t.duration!==p.duration_ms))
      t.conflict=true;
    t.status=status;
    t.open=null;
    t.end??=ms;
    t.duration??=p.duration_ms;
    t.calls=toolCalls;
    const first=p.time_to_first_token_ms;
    if (Number.isSafeInteger(first) && first>=0 && (t.duration==null || first<=t.duration)) {
      if (t.first!=null && t.first!==first) t.firstConflict=true;
      t.first=first;
    }
  }
  clearOpen(id) {
    const t=this.rows.get(id);
    if (t?.open?.size) {
      t.open=null;
      this.cached=null;
    }
  }
  tool(p,observed) {
    const {id,type}=p.item??{};
    if (!toolKinds.has(type)) return;
    this.cached=null;
    const t=this.touch(p.turn_id);
    if (!t || typeof id!=='string' || !id.trim() || id.length>512) {
      if (t) t.toolGap=true;
      else this.toolGap=true;
      return;
    }
    const key=createHash('sha256').update(id).digest('base64url');
    const tools=t.tools??=new Map();
    if (!tools.has(key)) {
      if (this.toolSize>=65536) { t.toolGap=true; return; }
      tools.set(key,{type});
      this.toolSize++;
    }
    const item=tools.get(key);
    const starts=p.type==='item_started', prop=starts?'start':'end';
    const raw=starts?p.started_at_ms:p.completed_at_ms, alias=starts?p.startedAtMs:p.completedAtMs;
    const clock=raw??alias;
    const fresh=item[prop]==null;
    if (type!==item.type || !instant(clock) || alias!=null && alias!==clock || !fresh && item[prop]!==clock)
      item.conflict=true;
    else item[prop]=clock;
    // Closed or conflicting IDs stay retired. A delayed replay cannot
    // reopen the tool or extend the lease. Counts alone never start it.
    if (item.conflict || t.status || !t.start || clock<t.start || !instant(observed) || clock>observed+1000 ||
        starts && (item.end!=null || p.error!=null || p.success===false ||
          p.status!=null && !['started','running','in_progress'].includes(p.status))) {
      t.open?.delete(item);
      return;
    }
    if (!fresh) return;
    this.touch(p.turn_id,clock);
    if (starts) (t.open??=new Set()).add(item);
    else t.open?.delete(item);
  }
  // The caller verifies the source, version and thread binding before this
  // atomic merge. CLI status has no authority over a live local turn.
  merge(rows,threadId) {
    if (!Array.isArray(rows)) return false;
    const history=new Map();
    for (const row of rows) {
      if (!this.key(row?.id) || row.threadId!=null && row.threadId!==threadId ||
          row.itemsView!=null && row.itemsView!=='notLoaded' ||
          row.items!=null && (!Array.isArray(row.items) || row.items.length)) return false;
      const prior=history.get(row.id);
      let record=null;
      if (row.status==='completed') {
        record={start:epoch(row.startedAt),end:epoch(row.completedAt),duration:row.durationMs};
        if (!record.start || !record.end) record=null;
        else if (!interval(record)) record.conflict=true;
      }
      if (prior!==undefined && (prior?.start!==record?.start || prior?.end!==record?.end ||
          prior?.duration!==record?.duration || prior?.conflict)) record={conflict:true};
      history.set(row.id,record);
    }
    this.history=history;
    this.cached=null;
    return true;
  }
  view(activeId) {
    if (this.cached && this.activeId===activeId) return this.cached;
    const live=this.rows.get(activeId);
    const running=live?.start && !live.status && !live.uncertain && !live.conflict;
    const startMs=running?live.start:null;
    let latest=null, failed=0, interrupted=0, firstTokenCount=0, firstSum=0, activeToolStartMs;
    let toolCalls=0, partialTools=!!this.toolGap, conflict=false;
    const ranges=[], tools=[];
    const ids=new Set(this.rows.keys());
    if (this.history) for (const id of this.history.keys()) ids.add(id);
    if (!ids.size) return null;
    for (const id of ids) {
      const t=this.rows.get(id)??{};
      const official=this.history?.get(id);
      if (t.toolGap) partialTools=true;
      if (!t.stateConflict && t.status==='interrupted') interrupted++;
      if (!t.stateConflict && t.status==='failed') failed++;
      if (t===live && !t.status) {
        if (official) conflict=true;
        if (t.tools?.size) partialTools=true;
        if (running && !official && !t.toolGap && !this.toolGap && t.open?.size)
          for (const {start} of t.open) activeToolStartMs=Math.min(activeToolStartMs??start,start);
        continue;
      }
      const range=interval(t,official);
      const first=t.first;
      const firstTokenMs=range && !t.firstConflict && first!=null && first<=range[1]-range[0]?first:null;
      const at=t.end??t.last??official?.end;
      const newest=at!=null && (!latest || at>=latest.at);
      if (newest) {
        const status=t.stateConflict?'unknown':t.status??(range?'completed':'unknown');
        latest={id,at,status,start:range?.[0],turnMs:range?range[1]-range[0]:null,firstTokenMs};
      }
      if (!range) continue;
      ranges.push(range);
      if (firstTokenMs!=null) { firstTokenCount++; firstSum+=firstTokenMs; }
      const entries=t.tools?.size??0;
      toolCalls+=Math.max(entries,t.calls??0);
      if (t.calls==null || entries!==t.calls) partialTools=true;
      const offset=tools.length;
      if (entries) for (const item of t.tools.values()) {
        const a=Math.max(range[0],item.start), b=Math.min(range[1],item.end);
        if (!item.conflict && a<b) tools.push([a,b]);
      }
      // Keep this turn independent of gaps or concurrent calls in other turns.
      // A matched count alone is insufficient if an endpoint is missing.
      if (newest && latest.status==='completed' && !t.uncertain && !t.toolGap && !this.toolGap &&
          entries && entries===t.calls && tools.length-offset===entries) {
        latest.tools={offset,entries,start:range[0]};
      }
    }
    if (!live && latest?.tools) {
      const {offset,entries,start}=latest.tools;
      const local=tools.slice(offset,offset+entries);
      latest.turnToolMs=union(local);
      latest.turnOverlap=latest.firstTokenMs!=null && local.some(([a])=>a<start+latest.firstTokenMs);
    }
    const closedMs=ranges.length?union(ranges):null;
    const partial=!!this.partial || conflict || ranges.length+(running?1:0)<ids.size;
    this.activeId=activeId;
    this.latestId=live?null:latest?.id;
    this.span=null;
    return this.cached={
      status:running?'running':live?'unknown':latest?.status??'unknown',
      startMs:live?startMs:latest?.start??null,liveUntilMs:running?live.last+freshness:null,
      ...(activeToolStartMs?{activeToolStartMs}:{}),
      turnMs:live?null:latest?.turnMs??null,
      turnToolMs:live?null:latest?.turnToolMs??null,turnOverlap:!live && !!latest?.turnOverlap,
      totalMs:running && closedMs!=null?union(ranges,startMs):closedMs,closedMs,
      valid:ranges.length,turns:ids.size,partial,interrupted,failed,
      firstTokenMs:live?null:latest?.firstTokenMs??null,
      previousFirstTokenMs:running?latest?.firstTokenMs??null:null,
      averageFirstTokenMs:firstTokenCount?firstSum/firstTokenCount:null,firstTokenCount,
      toolMs:tools.length?union(tools):null,timedTools:tools.length,toolCalls,
      partialTools:partial || partialTools || tools.length!==toolCalls
    };
  }
  // Only compare intervals inside the exact same completed turn. The CLI may
  // have contributed a newer turn, even one with identical timestamps.
  replySpan(turn,{beforeMs,durationMs}) {
    const timing=this.cached, row=this.rows.get(turn.id);
    if (beforeMs==null || turn.id!==this.latestId || !row || row.uncertain ||
        timing?.status!=='completed' || timing.startMs!==turn.start ||
        timing.turnMs!==turn.durationMs || row.end!==Date.parse(turn.at)) return;
    if (this.span?.beforeMs===beforeMs && this.span.durationMs===durationMs) return this.span;
    const start=turn.start+beforeMs,end=start+durationMs;
    let overlap=timing.firstTokenMs>beforeMs;
    // Only intervals that actually participate in the breakdown matter.
    if (timing.turnToolMs) for (const item of row.tools.values()) {
      if (item.start<end && item.end>start) { overlap=true; break; }
    }
    return this.span={timing,beforeMs,durationMs,overlap};
  }
}
