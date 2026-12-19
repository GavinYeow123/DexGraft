import {lstat,opendir,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {basename,isAbsolute,join,resolve} from 'node:path';
import {calendar} from './local-stats.mjs';
import {meter} from './cost.mjs';
import {Tail,uuid,partitionLimit,partition,rolloutId} from './telemetry.mjs';

// Partitions denote creation, not activity. Scan all plain date directories
// and the flat archive, then apply the requested interval to response times.
const dayOf=calendar();
const MiB=1024*1024;
const limits={entries:65536,candidates:8192,bytes:2048*MiB,fileBytes:64*MiB,
  milliseconds:60000,events:16384,responses:250000,buckets:1500};
const projection={localStats:true,speed:false,modelCache:false,compaction:false,childRefs:true};
const stop=Symbol('stop'), child=Symbol('child'), oversized=Symbol('oversized');
const label=x=>typeof x==='string' && /^[a-z][a-z0-9._-]{0,47}$/i.test(x) &&
  !uuid.test(x) && !/(?:^|[_.-])(?:acct|account|org|user|session|sk|key|token)(?:[_.-]|$)|[a-f0-9]{16}|[0-9]{8}/i.test(x)?x:null;
const count=x=>Number.isSafeInteger(x) && x>=0;

// Response times are milliseconds in [start, end). Only rolling windows use
// elapsed time. Construct each local midnight separately across DST changes.
export function overviewRange(query={},now=Date.now(),windows) {
  if (!query || typeof query!=='object' || Array.isArray(query) || !Number.isSafeInteger(now)) return null;
  const date=new Date(now), end=now+1;
  if (!Number.isFinite(+date)) return null;
  const midnight=(d,offset=0)=>+new Date(d.getFullYear(),d.getMonth(),d.getDate()+offset);
  const {period='7'}=query;
  switch (period) {
    case 'all': return {start:-Infinity,end};
    case '24h': return {start:now-86400000,end};
    case 'today': return {start:midnight(date),end};
    case 'yesterday': return {start:midnight(date,-1),end:midnight(date)};
    case 'week': return {start:midnight(date,-((date.getDay()+6)%7)),end};
    case 'month': return {start:midnight(date,1-date.getDate()),end};
    case '3': case '7': case '30': return {start:midnight(date,1-Number(period)),end};
    case 'cycle': {
      let first=Infinity,last=-Infinity;
      for (const group of windows||[]) for (const w of group.windows||[]) {
        if (w.minutes!==10080 || typeof w.resetsAt!=='string') continue;
        const reset=Date.parse(w.resetsAt), start=reset-10080*60000;
        if (start<=now && reset>now) {first=Math.min(first,start);last=Math.max(last,start);}
      }
      // Only count time common to all reported windows. Compare extremes so
      // a chain of adjacent one-second differences cannot merge two cycles.
      return Number.isFinite(last) && last-first<=1000?{start:last,end}:null;
    }
    case 'custom': {
      let {from,to}=query;
      for (const x of [from,to]) {
        if (typeof x!=='string' || !/^\d{4}-\d\d-\d\d$/.test(x) || x<'1000-01-01' ||
            x>'9998-12-31' || dayOf(x+'T00:00:00')!==x) return null;
      }
      if (from>to) [from,to]=[to,from];
      const start=+new Date(from+'T00:00:00');
      return start>now?null:{start,end:Math.min(end,midnight(new Date(to+'T00:00:00'),1))};
    }
    default: return null;
  }
}

// Compare the same wall-clock progress across local days. The rolling preset
// alone uses adjacent elapsed intervals. Never count the boundary twice.
function previousRange(period,start,end) {
  if (period==='24h') return {start:start-(end-start),end:start};
  if (!['today','yesterday','3','7','30','week'].includes(period)) return;
  const days=period==='week'?7:Number(period)||1;
  const earlier=ms=>{
    const d=new Date(ms);
    return d.setDate(d.getDate()-days);
  };
  return {start:earlier(start),end:Math.min(start,earlier(end-1)+1)};
}

// Filter before rounding to buckets. In particular, rolling and quota windows
// can start halfway through an hour. Long histories trade resolution for
// coverage before the renderer's row budget can drop any model groups.
const coarser={quarter:'hour',hour:'day',day:'month'};
function group(analysis,threshold,result,start,end,grain,scope) {
  const buckets=new Map(), agents=new Set();
  // Filters change locally in the renderer. Count distinct roots for each
  // possible filter, across *all* time buckets and both primary/agent rows.
  // Only the counts leave this projection, never the temporary sets or keys.
  const roots=new Set(), models=new Map(), efforts=new Map(), pairs=new Map(), filters=new Map();
  function members(map,key) {
    if (!map.has(key)) map.set(key,new Set());
    return map.get(key);
  }
  const distinct=set=>set.has(null)?null:set.size;
  let total=0;
  let previous, dateKey, day;
  // Ledger.analysis already contains only explicitly owned, deduplicated
  // responses, with late conflicts and compaction requests withdrawn.
  for (let n=(analysis.responses?.length||0)-1;n>=0;n--) {
    const r=analysis.responses[n], u=r?.usage;
    if (!u || r.conflict || !count(u.input) || !count(u.output) || u.total!==u.input+u.output ||
        u.cached!=null && (!count(u.cached) || u.cached>u.input) || typeof r.at!=='string') continue;
    const time=Date.parse(r.at);
    if (!Number.isFinite(time) || time<start || time>=end) continue;
    const at=new Date(time);
    // Adjacent responses often share a local date and billing bucket.
    // Compare civil components, including across DST, never elapsed days.
    const local=(at.getFullYear()*12+at.getMonth())*32+at.getDate();
    if (dateKey!==local) {
      const date=dayOf(at);
      day=grain==='month'?date.slice(0,7)+'-01':date;
      dateKey=local;
    }
    const hour=grain==='month'||grain==='day'?0:at.getHours();
    const minute=grain==='quarter'?Math.floor(at.getMinutes()/15)*15:0;
    const agent=!!r.agent;
    // Only raw values identical to the prior sanitized labels can reuse a
    // bucket. Missing or malformed labels still follow the regular path.
    let row=previous, key, model, effort;
    if (!row || row.day!==day || row.hour!==hour || (row.minute??0)!==minute ||
        row.model!==r.model || row.effort!==r.effort || !!row.agent!==agent) {
      model=label(r.model);
      effort=model?label(r.effort):null;
      key=JSON.stringify([day,hour,minute,model,effort,agent]);
      row=buckets.get(key);
    }
    if (!row && buckets.size>=limits.buckets && grain!=='month')
      return group(analysis,threshold,result,start,end,coarser[grain],scope);
    if (!Number.isSafeInteger(total+u.total) || !row && buckets.size>=limits.buckets) {
      result.limited=true;
      continue;
    }
    if (!row) {
      row={...(agent?{agent:true}:{}),day,hour,...(minute?{minute}:{}),model,effort,count:0,input:0,cached:null,base:null,output:0,total:0};
      buckets.set(key,row);
      filters.set(row,[members(models,model),members(efforts,effort),members(pairs,(model??'?')+'/'+(effort??'?'))]);
    }
    // A selected thread and its verified descendants form exactly one tree.
    // An unverified root cannot contribute a guessed count in a device scan.
    const root=scope==='thread'?true:r.root??(scope==='device'?null:true);
    roots.add(root);
    for (const set of filters.get(row)) set.add(root);
    if (agent) agents.add(r.agent);
    previous=row;
    total+=u.total;
    row.count++;
    row.input+=u.input;
    row.output+=u.output;
    row.total+=u.total;
    if (threshold && !r.invalidWrite) meter(row.bands??=[],u,threshold);
    if (u.input>0 && u.cached!=null) {
      row.base=(row.base??0)+u.input;
      row.cached=(row.cached??0)+u.cached;
    }
  }
  result.activeCount=Array.isArray(analysis.responses)?distinct(roots):null;
  for (const [row,[model,effort,pair]] of filters) {
    row.activeModel=distinct(model);
    row.activeEffort=distinct(effort);
    row.activePair=distinct(pair);
  }
  result.agentCount=agents.size;
  result.grain=grain;
  result.rows=[...buckets.values()].sort((a,b)=>a.day.localeCompare(b.day) || a.hour-b.hour ||
    (a.minute||0)-(b.minute||0) || (a.model??'').localeCompare(b.model??'') || (a.effort??'').localeCompare(b.effort??''));
  return result;
}

// Both the selected ledger and the transient multi-conversation snapshot
// use this projection. Only grouped values go through the bridge.
export function currentOverview(analysis,now=Date.now(),threshold,query={},windows) {
  const result={at:new Date(now).toISOString(),files:analysis?.files??Number(Array.isArray(analysis?.responses)),
    skipped:analysis?.skipped??0,limited:!!analysis?.limited,rows:[]};
  if(analysis?.childrenSkipped)result.childrenSkipped=analysis.childrenSkipped;
  if (analysis?.otherAgents) result.otherAgents=analysis.otherAgents;
  if (query?.includeAgents===false && analysis?.responses)
    analysis={responses:analysis.responses.filter(r=>!r.agent)};
  const range=overviewRange(query,now,windows);
  if (!range) return {...result,unavailable:true};
  let {start,end}=range;
  if (start===-Infinity) {
    start=now;
    for (const r of analysis?.responses||[]) {
      if (!r?.usage || r.conflict || typeof r.at!=='string') continue;
      const at=Date.parse(r.at);
      if (at<start) start=at;
    }
  }
  result.start=start;
  result.end=end;
  const days=1+(Date.parse(dayOf(end-1))-Date.parse(dayOf(start)))/86400000;
  const grain=days<=2 || query.period==='24h'?'quarter':days<=8?'hour':days<=370?'day':'month';
  // Reuse this already authorized projection. The reference period needs no
  // fine-grained timeline. Its row cap and coverage never affect the export.
  const previous=query.compare===true && previousRange(query.period??'7',start,end);
  if (previous) {
    result.previous=group(analysis??{},threshold,{...previous,limited:false},
      previous.start,previous.end,'month',query.scope);
  }
  return group(analysis??{},threshold,result,start,end,grain,query.scope);
}

async function plainDirectory(path) {
  const stat=await lstat(path);
  if (stat.isSymbolicLink() || !stat.isDirectory() || await realpath(path)!==path)
    throw Error('INVALID_OVERVIEW_DIRECTORY');
}

const digest=value=>createHash('sha256').update(value).digest('hex');
// Discard old cache hits that may have silently skipped reordered records.
const logStamp=s=>digest(['projection-3',s.dev,s.ino,s.birthtimeNs,s.mtimeNs,s.ctimeNs,s.size].join('/'));
async function plainLog(path) {
  const stat=await lstat(path,{bigint:true});
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink!==1n || await realpath(path)!==path)
    throw Error('INVALID_LOG');
  return stat;
}

// Keep only response-level counters. The topology uses hashed thread IDs,
// never a path, a raw identifier, cumulative counters or conversation text.
function projectResponse(r) {
  const {input,cached,write,output,reasoning,total}=r.usage;
  const model=label(r.model);
  return {at:r.at,model,effort:model?label(r.effort):null,
    usage:{input,cached,write,output,reasoning,total},invalidWrite:!!r.invalidWrite};
}

// Complete the tree only after discovering duplicate IDs across live and
// archived logs. A spawn header proves the edge. Activity events are useful
// for detecting missing logs, never for assigning a sibling to a parent.
const trees=new WeakMap();
function attachTree(result,nodes,seen) {
  const roots=new Map(), missing=new Set(), known=new Set([...seen].map(digest));
  for (const [key,node] of nodes) {
    if (!node.child) roots.set(key,key);
    else if (!node.parent) {
      roots.set(key,null);
      if (!node.invalid) result.otherAgents++;
    }
  }
  // Iterative path compression handles arbitrary depth, cycles and orphans.
  for (const key of nodes.keys()) {
    const path=new Set();
    let k=key;
    while (!roots.has(k) && nodes.has(k) && !path.has(k)) {
      path.add(k);
      k=nodes.get(k).parent;
    }
    for (const id of path) roots.set(id,roots.get(k)??null);
  }
  for (const [owner,node] of nodes) {
    const root=roots.get(owner);
    if (!root) {
      if (node.parent || node.invalid) { result.childrenSkipped++; result.skipped++; result.limited=true; }
      continue;
    }
    if (node.parent) {
      const parent=nodes.get(node.parent);
      (parent.children??=[]).push(owner);
      if (!node.responses.length) { result.childrenSkipped++; result.skipped++; result.limited=true; }
      else result.children++;
    } else result.files++;
    for (const ref of node.refs||[]) {
      if (nodes.has(ref)) {
        if (!roots.get(ref) && (nodes.get(ref).invalid || nodes.get(ref).parent))
          (node.missing??=[]).push(ref);
        continue;
      }
      (node.missing??=[]).push(ref);
      if (missing.has(ref)) continue;
      missing.add(ref);
      result.childrenSkipped++;
      if (!known.has(ref)) result.skipped++;
      result.limited=true;
    }
    if (node.partial) result.limited=true;
    node.rows=node.responses.map(r=>({...r,owner,root,...(node.child?{agent:owner}:{}),
      project:'unknown',usage:{...r.usage,nonCached:r.usage.cached==null?null:r.usage.input-r.usage.cached}}));
    for (const row of node.rows) result.responses.push(row);
    delete node.responses;
  }
  trees.set(result,nodes);
}

// Private, immutable per-scan relation. Only descendants of the selected
// thread are returned. Its own live ledger is merged separately by the runner.
export function descendants(scan,id) {
  const key=typeof id==='string' && uuid.test(id)?digest(id.toLowerCase()):id;
  const nodes=trees.get(scan), origin=nodes?.get(key);
  const out={responses:[],files:0,children:0,childrenSkipped:0,skipped:0,limited:!!origin?.partial};
  if (!origin?.rows) return {...out,limited:true};
  const queue=[origin], missing=new Set();
  for (const node of queue) {
    for (const ref of node.missing||[]) missing.add(ref);
    for (const child of node.children||[]) {
      const entry=nodes.get(child);
      queue.push(entry);
      if (entry.partial) out.limited=true;
      if (!entry.rows.length) { missing.add(child); continue; }
      out.children++;
      for (const row of entry.rows) out.responses.push(row);
    }
  }
  out.skipped=out.childrenSkipped=missing.size;
  out.limited ||= missing.size>0 || !!scan.incomplete;
  return out;
}

// A current overview can cross-check only agents both observed by its own
// ledger and connected by trusted local spawn headers. Never reverse or
// persist hashes, enumerate a new directory, or infer an ID from a name.
export function knownAgentParents(scan,id,refs) {
  if (!refs?.size || refs.size>100 || !uuid.test(id)) return;
  const nodes=trees.get(scan),root=digest(id),origin=nodes?.get(root);
  if (!origin?.rows || origin.child) return;
  const known=new Map([[root,id]]);
  for (const [key,ref] of refs) {
    if (ref.id===key && ref.state && uuid.test(key)) known.set(digest(key),key);
  }
  const parents=new Map(),queue=[root];
  for (const parent of queue) {
    for (const child of nodes.get(parent).children||[]) {
      if (!known.has(child)) continue;
      parents.set(known.get(child),known.get(parent));
      queue.push(child);
    }
  }
  if (parents.size) return parents;
}

// The runner supplies the only allowed sessions root. Neither a date picker
// nor a conversation selection can change the set of directories walked.
export async function scanOverview({directory,signal,now=Date.now(),cache,force=false}={}) {
  signal?.throwIfAborted();
  if (typeof directory!=='string' || !isAbsolute(directory) || /^[\\/]{2}/.test(directory) ||
      directory.split(/[\\/]/).includes('..') || basename(directory)!=='sessions')
    throw Error('INVALID_OVERVIEW_DIRECTORY');
  const root=resolve(directory), limit=partitionLimit(now);
  const result={at:new Date(now).toISOString(),files:0,skipped:0,children:0,childrenSkipped:0,otherAgents:0,limited:false,responses:[]};
  const nodes=new Map();
  let rows=0;
  // Clearing or expiring a cache while a scan is reading must also invalidate
  // scans which have not reached the publication queue yet.
  const cacheEpoch=cache?.epoch;
  const next=cache?new Map():null;
  const deadline=performance.now()+limits.milliseconds;
  let bytes=limits.bytes, entries=0, attempted=0;
  function check() {
    signal?.throwIfAborted();
    if (performance.now()>=deadline) throw stop;
  }
  const files=[], seen=new Set(), ambiguous=new Set();
  async function visit(path,depth,prefix='') {
    check();
    try {
      await plainDirectory(path);
      for await (const ent of await opendir(path)) {
        check();
        if (++entries>limits.entries) throw stop;
        if (depth<3) {
          const date=partition(ent.name,depth,prefix,limit);
          if (!date) continue;
          if (ent.isSymbolicLink() || !ent.isDirectory()) { result.limited=true; continue; }
          await visit(join(path,ent.name),depth+1,date+'-');
          continue;
        }
        const id=rolloutId(ent.name);
        if (!id) continue;
        if (ent.isSymbolicLink() || !ent.isFile()) { result.skipped++; result.limited=true; continue; }
        // Discover ambiguous IDs across both trees before accepting any log.
        if (seen.has(id)) ambiguous.add(id);
        seen.add(id);
        files.push({path:join(path,ent.name),id});
      }
    } catch (error) {
      signal?.throwIfAborted();
      if (error===stop || path===root) throw error;
      if (path!==archive || error.code!=='ENOENT') result.limited=true;
    }
  }
  const archive=join(root,'..','archived_sessions');
  try {
    await visit(root,0);
    await visit(archive,3);
    files.sort((a,b)=>a.path<b.path?1:a.path>b.path?-1:0);
    for (const {path,id} of files) {
      check();
      if (attempted>=limits.candidates || !bytes) throw stop;
      attempted++;
      if (ambiguous.has(id)) { result.skipped++; result.limited=true; continue; }
      let tail;
      try {
        // Always re-enumerate both trees and check the current path, identity
        // and limits before a hit. A stale entry cannot resurrect a file.
        const stat=await plainLog(path);
        if (stat.size>Math.min(bytes,limits.fileBytes)) throw oversized;
        const key=digest(id), stamp=cache && logStamp(stat);
        let entry;
        if (cache && !force) {
          try { entry=cache.get(key,stamp); } catch { /* read the source */ }
        }
        check();
        let stable=true;
        if (entry && typeof entry.child==='boolean' && Array.isArray(entry.responses) &&
            entry.responses.length<=(entry.child&&!entry.parent?0:limits.events)) {
          bytes-=entry.child&&!entry.parent?Math.min(65536,Number(stat.size)):Number(stat.size);
        } else {
          tail=new Tail(path,id,projection);
          // Auxiliary agents (e.g. guardian) do not have a spawn edge.
          const gate={throwIfAborted(){
            check();
            if (tail.ledger.child && !tail.ledger.spawnParent) throw child;
            if (tail.ledger.facts.rows.length>limits.events || tail.ledger.childRefs.size>limits.candidates) throw oversized;
          }};
          try {
            await tail.refresh(Math.min(bytes,limits.fileBytes),null,gate);
            gate.throwIfAborted();
          } catch (error) {
            if (error!==child) throw error;
          }
          const {ledger}=tail, subagent=!!ledger.child;
          const auxiliary=subagent && !ledger.spawnParent;
          if (tail.stamp!==stat.dev+'/'+stat.ino+'/'+stat.birthtimeNs ||
              !auxiliary && (!tail.caughtUp || !ledger.analysis)) throw Error('INCOMPLETE_LOG');
          if (!auxiliary && (tail.rest.length || tail.skip)) stable=false;
          if (cache && (tail.mtime!==stat.mtimeNs || logStamp(await plainLog(path))!==stamp)) stable=false;
          if (auxiliary && ledger.spawnDeclared) {
            // Conflicting fork and spawn headers cannot prove either edge.
            nodes.set(key,{child:true,invalid:true});
            continue;
          }
          const refs=auxiliary?[]:[...ledger.childRefs.values()].filter(r=>r.state).map(r=>digest(r.id));
          const partial=!stable || !auxiliary && (ledger.facts.conflicts || ledger.facts.unplaced || ledger.facts.bad ||
            ledger.facts.timeline.requests.length!==ledger.analysis.responses.length);
          entry={child:subagent,...(ledger.spawnParent?{parent:digest(ledger.spawnParent)}:{}),
            ...(refs.length?{refs}:{}),...(partial?{partial:true}:{}),
            responses:auxiliary?[]:ledger.analysis.responses.map(projectResponse)};
        }
        const {responses}=entry;
        if (rows+responses.length>limits.responses) throw stop;
        rows+=responses.length;
        if (next && stable) next.set(key,{...entry,stamp});
        nodes.set(key,{...entry});
      } catch (error) {
        signal?.throwIfAborted();
        result.skipped++;
        if (error===stop) throw error;
        result.limited=true;
      } finally { if (tail) bytes-=tail.offset; }
    }
  } catch (error) {
    signal?.throwIfAborted();
    if (error!==stop) throw Error('INVALID_OVERVIEW_DIRECTORY');
    result.limited=true;
    result.skipped+=files.length-attempted;
  }
  signal?.throwIfAborted();
  if (result.limited) result.incomplete=true;
  attachTree(result,nodes,seen);
  if (cache) {
    // Replace rather than merge, dropping deleted, ambiguous and unstable logs.
    try { await cache.replace(next,signal,cacheEpoch); } catch { /* caching is optional */ }
    signal?.throwIfAborted();
  }
  return result;
}

export async function readOverview({directory,signal,now=Date.now(),threshold,query,windows,cache,force}={}) {
  return currentOverview(await scanOverview({directory,signal,now,cache,force}),now,threshold,query,windows);
}
