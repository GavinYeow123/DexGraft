// Rebuild each report from verified historical readings. Only stable per-log
// projections can be shared with the overview cache, never a finished report.
import {createHash} from 'node:crypto';
import {setImmediate as yieldTurn} from 'node:timers/promises';
import {owner} from './quota-history.mjs';
import {quotaPlan} from './telemetry.mjs';
import {scanOverview} from './overview.mjs';
import {quote} from './cost.mjs';

const minute=60000,hour=60*minute,week=168*hour;
const digest=v=>createHash('sha256').update(v).digest('hex');
const close=(a,b)=>Math.abs(a-b)<=5*minute;
const validTime=at=>Number.isSafeInteger(at) && at>0 && at<253402300800000;
const totalKeys=['input','cached','write','output','reasoning','total'];
const modes=['all','h12','h24','h48','p10','p50','p80'];
const MAX_CYCLES=128;
export const labels=['auto','scheduled','tibo','official','card','plan','other','unknown'];

function observation(row,now) {
  const at=Date.parse(row.timestamp),raw=row.payload.rate_limits;
  if (raw?.limit_id!=='codex' || !validTime(at) || at>now ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(row.timestamp)) return;
  const plan=quotaPlan(raw.plan_type);
  const windows=Object.values(raw).filter(w=>w && (w.window_minutes===10080 || w.window_minutes===300) &&
    Number.isSafeInteger(w.resets_at) && validTime(w.resets_at*1000) &&
    Number.isFinite(w.used_percent) && w.used_percent>=0 && w.used_percent<=100 &&
    w.resets_at*1000>at && w.resets_at*1000-w.window_minutes*minute<=at+minute);
  const weekly=windows.filter(w=>w.window_minutes===10080);
  if (weekly.length!==1) return;
  const short=windows.filter(w=>w.window_minutes===300);
  return {at,plan,reset:weekly[0].resets_at*1000,used:weekly[0].used_percent,
    shortReset:short.length===1?short[0].resets_at*1000:null,
    short:short.length===1?short[0].used_percent:null};
}

function collector(now,memo,progress,lookup,scopeOnly=false) {
  const records=new Map(),next=new Map();
  // Prefer the in-process projection. A disk hit additionally requires a
  // verified scope and matching stamps for every currently enumerated part.
  let count=0,limited=false;
  return {
    progress,
    // A 1 MiB plain log holds fewer than 16384 complete weekly events.
    // This also covers the maximum number of samples in a disk entry.
    canBatch:length=>count+length*16384<=250000,
    lookup(key,stamp,bytes) {
      const local=memo?.get(key);
      const item=local?.stamp===stamp?local:lookup?.(key,stamp);
      if (item?.stamp!==stamp || item.cost>bytes || item.now>now ||
          count+item.record.samples.length>250000) return;
      count+=item.record.samples.length;
      records.set(key,item.record);
      return item;
    },
    store(key,item) {
      const record=records.get(key);
      if (memo && record && !record.future && !limited) next.set(key,{...item,record,now});
    },
    publish(scope) {
      if (!memo) return;
      memo.clear();
      for (const [key,item] of next) if (item.record.scope===scope) memo.set(key,item);
    },
    thread(id) {
      const samples=[];
      let scope,conflict=false,main,future=false;
      return {
        header(p) {
          const value=owner(p);
          if (p.id?.toLowerCase()!==id || !value || scope && value!==scope) conflict=true;
          scope=value;
          main=!p.source?.subagent && p.parent_thread_id==null;
        },
        observe(row) {
          if (scopeOnly) return;
          const p=row.payload;
          if (conflict || !main || row.type!=='event_msg' || p.type!=='token_count' ||
              p.thread_id!=null && p.thread_id!==id) return;
          if (Date.parse(row.timestamp)>now) future=true;
          const sample=observation(row,now);
          if (!sample) return;
          if (++count>250000) {limited=true;return;}
          samples.push(sample);
        },
        finish(key,child,partial) {
          if (!conflict && scope && (main || child)) records.set(key,{scope,samples,partial,future});
        }
      };
    },
    attach(nodes,project,section) {
      this.nodes=nodes;
      this.project=project;
      this.section=section;
    },
    records,get limited(){return limited;}
  };
}

// Only *corroboration*, never evidence of redemption. Public batch notices
// use UTC; an announcement can precede or follow an individual refresh.
// Historical sources: https://whenreset.dev/codex and https://aihot.news/resets
const notices=[
  ['2026-12-02T04:44Z','tiboMatch'],
  ['2026-12-03T07:47Z','tiboMatch'],
  ['2026-12-12T04:09Z','tiboMatch'],
  ['2026-12-15T00:00Z','officialMatch',['pro','prolite','promax']],
  ['2026-12-19T22:21Z','tiboMatch'],
  ['2026-12-25T22:49Z','tiboMatch'],
  ['2026-12-27T01:20Z','tiboMatch',['plus']]
].map(([iso,type,plans])=>({at:Date.parse(iso),type,plans}));

function reason(previous,c) {
  if (!previous) return 'unknown';
  const a=previous.last,b=c.first;
  if (a.plan && b.plan && a.plan!==b.plan) return 'plan';
  if (b.at>=previous.reset && c.start>=previous.reset-5*minute) {
    return c.start-previous.reset<=hour && b.at-a.at<week?'scheduled':'unknown';
  }
  if (b.at>=previous.reset || b.used>=a.used) return 'unknown';
  // A balance change alone cannot prove that a card was used.
  if (b.at-a.at<=hour && b.used<=5 &&
      (a.used>=90 || a.short>=80 && b.short!=null && b.short<=5)) return 'cardCandidate';
  return 'early';
}

export function periods(samples,now,batches=notices) {
  const sorted=samples.slice().sort((a,b)=>a.at-b.at),points=[];
  let conflict=false;
  for (let i=0;i<sorted.length;) {
    const first=sorted[i++];
    let bad=false;
    while (sorted[i]?.at===first.at) {
      const other=sorted[i++];
      if (!close(other.reset,first.reset) || first.used!==other.used || first.plan!==other.plan) bad=true;
    }
    if (bad) conflict=true;
    else points.push(first);
  }
  const groups=[];
  for (let i=0;i<points.length;i++) {
    const p=points[i],g=groups.at(-1),next=points[i+1];
    // Two real resets may be only minutes apart. An isolated one-second
    // correction is common, but a new schedule plus a refill is distinct.
    const same=(a,b)=>close(a.reset,b.reset) && (!a.plan || !b.plan || a.plan===b.plan) &&
      !(b.reset-a.reset>1000 && b.used<=5 && g.last.used-b.used>=2);
    if (g && !same(g.first,p)) {
      // Ignore a transient old/stale report. Do not chain small clock drifts
      // into a new week or call a revised estimate a reset.
      if (next && same(g.first,next) && next.at<g.first.reset) {conflict=true;continue;}
      const plan=g.last.plan && p.plan && g.last.plan!==p.plan;
      if (!plan && (p.reset<g.first.reset || p.at<g.first.reset && p.used>=g.last.used)) {
        conflict=true;
        continue;
      }
    }
    if (!g || !same(g.first,p)) groups.push({first:p,last:p,points:[p]});
    else {g.last=p;g.points.push(p);}
  }
  const cycles=[];
  for (const g of groups) {
    const prev=cycles.at(-1),freq=new Map();
    for (const p of g.points) freq.set(p.reset,(freq.get(p.reset)||0)+1);
    g.reset=[...freq].sort((a,b)=>b[1]-a[1])[0][0];
    g.start=Math.min(g.first.at,g.reset-week);
    if (prev && g.start<=prev.last.at) {
      // The schedule overlaps observed usage. Only the new observation is safe.
      g.start=g.first.at;
      g.uncertain=true;
      conflict=true;
    }
    g.cause=reason(prev,g);
    g.sparse=g.uncertain || g.first.at-g.start>6*hour || g.first.used>5 || g.points.length<2;
    if (prev) prev.end=Math.min(prev.reset,g.start);
    g.end=Math.min(now+1,g.reset);
    cycles.push(g);
  }
  // One public notice may explain at most one local reset. When several
  // match, keep the automatic attribution uncertain.
  for (const batch of batches) {
    const matches=cycles.filter((c,i)=>i>0 && (!batch.plans || batch.plans.includes(c.first.plan)) &&
      (c.cause==='early' || c.cause==='cardCandidate') &&
      Math.abs(c.start-batch.at)<=2*hour && c.first.at-cycles[i-1].last.at<=24*hour);
    if (matches.length===1) matches[0].cause=batch.type;
  }
  for (const c of cycles) if (c.end-c.last.at>24*hour) c.sparse=true;
  return {cycles,conflict};
}

function summary(rows) {
  const roots=new Set(),agents=new Set(),days=new Set();
  const m={count:rows.length,priced:0,usd:0,long:0,child:0,missing:0};
  for (const k of totalKeys) m[k]=0;
  for (const r of rows) {
    const {usage,cost}=r;
    for (const k of totalKeys) m[k]+=usage[k]??0;
    if (usage.cached==null) m.missing++;
    if (usage.reasoning==null) m.incompleteReasoning=true;
    if (r.agent) {agents.add(r.agent);m.child+=usage.total;}
    if (cost.priced) {m.usd+=cost.usd;m.priced++;m.long+=cost.long;}
    roots.add(r.root);
    days.add(new Date(r.time).setHours(0,0,0,0));
  }
  if (m.incompleteReasoning) m.reasoning=null;
  if (!m.priced) m.usd=null;
  else m.usd=Number(m.usd.toFixed(6));
  if (!Number.isSafeInteger(m.total)) throw Error('REVIEW_OVERFLOW');
  return {...m,chats:roots.size,agents:agents.size,days:days.size};
}

function top(rows,key) {
  const groups=new Map();
  for (const r of rows) {
    const label=r[key]??null;
    if (!groups.has(label)) groups.set(label,[]);
    groups.get(label).push(r);
  }
  const list=[...groups].map(([name,part])=>({name,...summary(part),
    ...(key==='chat'?{project:part[0].project,first:part[0].time,last:part.at(-1).time}:{})}))
    .sort((a,b)=>b.total-a.total);
  return list.slice(0,10);
}

function stats(c) {
  const result={all:summary(c.rows)};
  for (const mode of modes.slice(1)) {
    if (c.sparse) continue;
    const target=Number(mode.slice(1)),time=mode[0]==='h';
    let at=c.start+target*hour,p;
    if (time) {
      if (at>c.end) continue;
      for (const x of c.points) if (Math.abs(x.at-at)<=30*minute &&
          (!p || Math.abs(x.at-at)<Math.abs(p.at-at))) p=x;
    } else {
      p=c.points.find(x=>x.used>=target);
      if (!p) continue;
      at=p.at;
    }
    const subset=c.rows.filter(r=>r.time<=at);
    if (subset.length) result[mode]={...summary(subset),at,used:p?.used??null};
  }
  return result;
}

function details(c) {
  const rows=c.rows,series=[];
  // Preserve observation times. Leave gaps visible even when decimating.
  const n=Math.min(256,c.points.length);
  let prev=0;
  for (let i=0;i<n;i++) {
    const index=Math.round(i*(c.points.length-1)/Math.max(1,n-1)),p=c.points[index];
    let gap=false;
    for (let j=prev+1;j<=index;j++) if (c.points[j].at-c.points[j-1].at>hour/2) gap=true;
    series.push([p.at,p.used,gap]);
    prev=index;
  }
  return {series,projects:top(rows,'project'),sections:top(rows,'section'),models:top(rows,'model'),
    efforts:top(rows,'effort'),threads:top(rows,'chat')};
}

function groupLabel(index,root,ids) {
  const k=index?.key(root);
  if (!k) return null;
  if (k==='unassigned') return '—';
  if (!ids.has(k)) ids.set(k,ids.size+1);
  const label=index.labels?.get(k);
  return '#'+ids.get(k)+(label?' '+label:'');
}

// Reuse the verified response parser, decompression checks, de-duplication,
// parent graph and price bands. Never read a conversation title or a message.
function accountWindows(c,now) {
  if (!c || c.last.reset<=now) return [];
  const {last,points}=c,iso=t=>new Date(t).toISOString();
  function window(name,minutes,key,field) {
    const rows=points.filter(p=>p[key]===last[key] && p[field]!=null).slice(-320);
    return {name,minutes,resetsAt:iso(last[key]),usedPct:last[field],remainingPct:100-last[field],
      history:rows.map(p=>p[field]),observed:rows.map(p=>iso(p.at)),historyLimited:points.length>320};
  }
  const windows=[window('secondary',10080,'reset','used')];
  if (last.shortReset>now && last.short!=null) windows.unshift(window('primary',300,'shortReset','short'));
  return [{id:'codex',plan:last.plan,at:iso(last.at),windows}];
}

// attachTree has already rejected cycles and orphans. Require independent
// account AND user evidence at each remaining hop, even for nested children.
function eligibleOwners(nodes,records,scope) {
  const accepted=new Map();
  function eligible(owner) {
    const chain=[];
    let k=owner;
    while (k && !accepted.has(k) && records.get(k)?.scope===scope) {
      chain.push(k);
      k=nodes.get(k)?.parent;
    }
    const ok=!k || accepted.get(k)===true;
    for (const entry of chain) accepted.set(entry,ok);
    return ok;
  }
  return eligible;
}

// A review snapshot has no request metadata. Re-read under the same header
// rules without loading or publishing any caches or collecting a second set
// of rate samples. Filter before the request reader builds menus or ordinals.
export async function scanCycleRequests({directory,id,signal,scope,summary,now,includeAgents,requestCompaction}) {
  const {start,end,initial,used,sparse,first,last}=summary;
  if (!scope || !validTime(start) || !validTime(end) || start>=end || end>now+1) throw Error('REVIEW_SCOPE');
  const review=collector(now,null,null,null,true);
  const scan=await scanOverview({directory,signal,now,review,requests:true,analysis:true,sections:true,requestCompaction});
  const {nodes,records}=review,key=id && digest(id.toLowerCase());
  if (key && (records.get(key)?.scope!==scope || nodes.get(key)?.child!==false)) throw Error('REVIEW_SCOPE');
  const eligible=eligibleOwners(nodes,records,scope),rows=[];
  let handled=0;
  for (const r of scan.responses) {
    if (++handled%4096===0) {await yieldTurn();signal.throwIfAborted();}
    if (r.agent && !includeAgents || records.get(r.root)?.scope!==scope || !eligible(r.owner)) continue;
    const time=Date.parse(r.at);
    if (time>=start && time<end) rows.push(r);
  }
  scan.responses=rows;
  // These device-wide counters cannot be attributed to this account/period.
  if (scan.skipped) scan.limited=true;
  scan.skipped=0;
  delete scan.legacyCount;
  scan.cycle={start,end,initial,used,sparse,first,last};
  return scan;
}

export async function scanCycles({directory,id,signal,book,includeAgents,now=Date.now(),memo,progress,
    verifiedScope,onScope,storage}) {
  const epoch=storage?.epoch;
  const lookup=storage && verifiedScope ?
    (key,stamp)=>storage.reviewEntry(verifiedScope,key,stamp,now,epoch):null;
  const review=collector(now,memo,progress,lookup);
  const scan=await scanOverview({directory,signal,now,review,sections:true});
  const {nodes,records}=review,key=id && digest(id.toLowerCase());
  const scope=key?records.get(key)?.scope:verifiedScope;
  if (!scope || key && nodes.get(key)?.child!==false || verifiedScope && scope!==verifiedScope)
    throw Error('REVIEW_SCOPE');
  const samples=[];
  // Keep simultaneous observations in scan order, independent of I/O order.
  for (const [k,node] of nodes) {
    const v=records.get(k);
    if (v?.scope===scope && node.child===false)
      for (const p of v.samples) samples.push({...p,root:k});
  }
  const {cycles,conflict}=periods(samples,now);
  const skipped=scan.skipped,partial=new Set(),projects=new Map(),sections=new Map(),chats=new Map();
  let excluded=0,unplaced=0;
  const eligible=eligibleOwners(nodes,records,scope);
  const rows=[];
  let handled=0;
  for (const r of scan.responses) {
    if (++handled%4096===0) {await yieldTurn();signal?.throwIfAborted();}
    if (r.agent && !includeAgents) continue;
    const time=Date.parse(r.at);
    if (!(time<=now)) continue;
    if (records.get(r.root)?.scope!==scope || !eligible(r.owner)) {excluded++;continue;}
    if (records.get(r.owner)?.partial) partial.add(r.owner);
    if (!chats.has(r.root)) chats.set(r.root,chats.size+1);
    const {usd,priced,long}=quote([r],book);
    rows.push({...r,time,chat:'#'+chats.get(r.root),cost:{usd,priced,long},
      project:groupLabel(review.project,r.root,projects),section:groupLabel(review.section,r.root,sections)});
  }
  rows.sort((a,b)=>a.time-b.time);
  const omitted=Math.max(0,cycles.length-MAX_CYCLES);
  if (omitted) cycles.splice(0,omitted);
  // A response can precede the associated first quota reading by seconds.
  // Align only one verified main response, never an arbitrary neighbouring chat.
  let cursor=0;
  for (let i=0;i<cycles.length;i++) {
    const c=cycles[i],prev=cycles[i-1],near=[];
    while (cursor<rows.length && rows[cursor].time<=c.first.at) {
      const r=rows[cursor++];
      if (r.time>=c.first.at-5000 && !r.agent && r.time>(prev?.last.at??0) &&
          r.root===c.first.root) near.push(r.time);
    }
    if (near.length===1 && near[0]<c.start) {
      c.start=near[0];
      if (prev) prev.end=Math.min(prev.end,c.start);
    }
    c.rows=[];
  }
  cursor=0;
  for (const r of rows) {
    while (cursor<cycles.length && r.time>=cycles[cursor].end) cursor++;
    const c=cycles[cursor];
    if (c && r.time>=c.start) c.rows.push(r);
    else unplaced++;
  }
  const list=[];
  for (const c of cycles) {
    if (c.rows.length>1000) await yieldTurn();
    signal?.throwIfAborted();
    const {start,end,reset,sparse,cause,first,last}=c;
    list.push({key:digest(['cycle-v1',scope,first.at,first.plan].join('/')),
      summary:{start,end,reset,sparse:!!sparse,cause,plan:first.plan,first:first.at,last:last.at,
        initial:first.used,used:last.used,samples:c.points.length,open:reset>now && c===cycles.at(-1)},
      stats:stats(c),detail:details(c)});
  }
  signal?.throwIfAborted();
  review.publish(scope);
  onScope?.(scope);
  if (storage && memo) {
    // Project only stable members of the verified scope. A failed cache
    // write must not discard the in-memory result or the prior disk file.
    await storage.replaceReview(scope,memo,signal,epoch).catch(()=>false);
    signal?.throwIfAborted();
  }
  const windows=accountWindows(cycles.at(-1),now);
  return {windows,list:list.reverse(),info:{now,excluded,skipped,partial:partial.size,unplaced,omitted,conflict,
    includeAgents:!!includeAgents,limited:!!(review.limited || scan.limited || omitted || conflict),
    fx:book.fx??null,date:book.date}};
}
