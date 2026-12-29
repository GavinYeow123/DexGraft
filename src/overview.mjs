import {lstat,open,opendir,realpath} from 'node:fs/promises';
import {createZstdDecompress,constants} from 'node:zlib';
import {pipeline} from 'node:stream/promises';
import {createHash} from 'node:crypto';
import {basename,isAbsolute,join,resolve,win32,posix} from 'node:path';
import {homedir} from 'node:os';
import {projectLine} from './rollout.mjs';
import {calendar,responseGaps} from './local-stats.mjs';
import {meter} from './cost.mjs';
import {sectionLabel} from './privacy.mjs';
import {sessionRoot,Tail,usage,uuid,partitionLimit,partition,rolloutPart,orderParts,logBatches} from './telemetry.mjs';

// Partitions denote creation, not activity. Scan all plain date directories
// and the flat archive, then apply the requested interval to response times.
const dayOf=calendar();
const MiB=1024*1024;
const limits={entries:65536,candidates:8192,bytes:8192*MiB,fileBytes:1024*MiB,
  milliseconds:120000,events:16384,responses:250000,buckets:1500};
// Review collects scoped observations separately. Neither reader displays
// a live per-thread quota chart for every historical conversation.
const projection={localStats:true,speed:false,modelCache:false,compaction:false,childRefs:true,quotaWindows:false};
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
      // Drilling from a quota window may only narrow the selected calendar dates.
      const lower=query.clipStart??-Infinity, upper=query.clipEnd??Infinity;
      if (lower!==-Infinity && !Number.isSafeInteger(lower) ||
          upper!==Infinity && !Number.isSafeInteger(upper)) return null;
      const start=Math.max(lower,+new Date(from+'T00:00:00'));
      const stop=Math.min(upper,end,midnight(new Date(to+'T00:00:00'),1));
      return start<stop?{start,end:stop}:null;
    }
    default: return null;
  }
}

// Compare the same wall-clock progress across local days. The rolling preset
// alone uses adjacent elapsed intervals. Never count the boundary twice.
function previousRange(period,start,end) {
  if (period==='24h') return {start:start-(end-start),end:start};
  if (period==='month') {
    const d=new Date(end-1), y=d.getFullYear(), m=d.getMonth()-1;
    return {start:+new Date(y,m,1),end:Math.min(start,
      +new Date(y,m,d.getDate(),d.getHours(),d.getMinutes(),d.getSeconds(),d.getMilliseconds())+1)};
  }
  if (!['today','yesterday','3','7','30','week','custom'].includes(period)) return;
  // Include a partial final day in the civil-day offset. A custom range
  // ending this morning compares through the same local time, like Today.
  const days=period==='custom'?1+(Date.parse(dayOf(end-1))-Date.parse(dayOf(start)))/86400000:
    period==='week'?7:Number(period)||1;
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
function accumulate(row,r,threshold) {
  const u=r.usage;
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

// Stable anonymous ordinals belong to one device job. The two dimensions
// renew independently: a project disappearing need not clear a section.
const projectIndexes=new WeakMap(), sectionIndexes=new WeakMap(), sectionMaps=new WeakMap();
let serial=0;
// A request scan must displace the device scan. Keep only the bounded
// digest-to-ordinal maps behind an opaque key, never the old scan, labels,
// thread assignments or any of the closures that could retain those.
export function parkProjectIndex(scan) {
  let handle;
  for (const indexes of [projectIndexes,sectionIndexes]) {
    const state=indexes.get(scan);
    if (!state?.ids.size || indexes===sectionIndexes && !sectionMaps.get(scan)?.current()) continue;
    indexes.set(handle??={},state);
    indexes.delete(scan);
  }
  return handle;
}
function renew(indexes,previous,next,key) {
  const index=indexes.get(previous), nodes=trees.get(next);
  if (!index?.ids.size || !nodes || indexes.has(next)) return;
  const missing=new Set(index.ids.keys());
  for (const node of nodes.values()) {
    const root=node.rows?.[0]?.root;
    if (root) missing.delete(key(root));
    if (!missing.size) {
      indexes.delete(previous);
      indexes.set(next,index);
      return;
    }
  }
}
export function renewProjectIndex(previous,next) {
  renew(projectIndexes,previous,next,root=>trees.get(next).get(root)?.project);
  const sections=sectionMaps.get(next);
  if (sections) renew(sectionIndexes,previous,next,root=>sections.keys.get(root));
}
function breakdown(scan,query) {
  const nodes=trees.get(scan);
  if (!nodes) return {};
  function index(kind,indexes,labels,key) {
    let state=indexes.get(scan);
    if (!state) {
      state={snapshot:++serial,ids:new Map()};
      indexes.set(scan,state);
    }
    const id=query[kind+'Id'];
    const selected=query[kind+'Snapshot']===state.snapshot && [...state.ids.values()].includes(id)?id:null;
    return {...state,selected,labels,key,kind};
  }
  const sections=sectionMaps.get(scan);
  return {
    project:index('project',projectIndexes,projectLabels.get(scan),root=>nodes.get(root)?.project),
    section:sections?.current()?index('section',sectionIndexes,sections.labels,root=>sections.keys.get(root)):null
  };
}

// Collect choices before applying the filter. The parallel distribution
// then counts exactly the same responses as the filtered timeline.
function distribution({ids,labels,snapshot,selected,key,kind},threshold) {
  const isSection=kind==='section', idKey=kind+'Id', listKey=kind+'s';
  const available=new Set(), slices=new Map(), groups=new Map();
  let full=false,excess=false,unknown=false;
  function identify(root) {
    const hash=key(root);
    if (!hash) return null;
    if (!ids.has(hash)) {
      if (ids.size>=64) {excess=true;return null;}
      const ordinal=ids.size+(ids.has('unassigned')?0:1);
      ids.set(hash,hash==='unassigned'?'s0':kind[0]+ordinal);
    }
    const id=ids.get(hash);
    available.add(id);
    return id;
  }
  function members(map,key) {
    if (!map.has(key)) map.set(key,new Set());
    return map.get(key);
  }
  function add(root,r,row,id) {
    if (id==null && !key(root)) unknown=true;
    if (full) return;
    if (!row.count) row[idKey]=id;
    else if (row[idKey]!==id) row[idKey]=null;
    if (!groups.has(id)) groups.set(id,{all:new Set(),models:new Map(),efforts:new Map()});
    const group=groups.get(id);
    const {model,effort}=row;
    const pair=(id??'?')+'/'+(model??'?')+'/'+(effort??'?');
    let slice=slices.get(pair);
    if (!slice) {
      if (slices.size>=limits.buckets) {full=true;return;}
      const data={[idKey]:id,model,effort,count:0,input:0,cached:null,base:null,output:0,total:0};
      slice={data,all:group.all,models:members(group.models,model),efforts:members(group.efforts,effort),roots:new Set()};
      slices.set(pair,slice);
    }
    slice.all.add(root);
    slice.models.add(root);
    slice.efforts.add(root);
    slice.roots.add(root);
    accumulate(slice.data,r,threshold);
  }
  function finish(result,buckets) {
    if (excess || full) result[kind+'Limited']=true;
    if (unknown && !selected) result[kind+'Unknown']=true;
    if (selected) {
      result[idKey]=selected;
      available.add(selected); // A valid zero-result selection can still be cleared.
    }
    if (!available.size) {
      for (const row of buckets.values()) delete row[idKey];
      return;
    }
    result[kind+'Snapshot']=snapshot;
    result[listKey]=[];
    for (const [hash,id] of ids) if (available.has(id))
      result[listKey].push({id,label:labels.get(hash)??null});
    if (full) {
      for (const row of buckets.values()) delete row[idKey];
      return;
    }
    result[isSection?'bySection':'byProject']=Array.from(slices.values(),({data,all,models,efforts,roots})=>({
      ...data,activeCount:all.size,activeModel:models.size,activeEffort:efforts.size,activePair:roots.size
    }));
  }
  return {identify,add,finish};
}

// Copy only ordinal maps from the parked overview. They remain available
// for Back. IDs are never rebound to a different digest, even on refresh.
export function requestDimensions(scan,previous) {
  const choices={},mapped=new Map();
  for (const indexes of [projectIndexes,sectionIndexes]) {
    const state=indexes.get(previous);
    if (state && !indexes.has(scan)) indexes.set(scan,{snapshot:state.snapshot,ids:new Map(state.ids)});
  }
  const dimensions=breakdown(scan,{});
  for (const kind of ['project','section']) {
    const index=dimensions[kind];
    if (!index) continue;
    const series=distribution(index);
    for (const {root} of scan.responses) {
      if (!mapped.has(root)) mapped.set(root,{});
      const labels=mapped.get(root);
      if (!(kind in labels)) labels[kind]=series.identify(root);
    }
    series.finish(choices,new Map());
  }
  return {choices,mapped,handle:parkProjectIndex(scan)};
}

function group(analysis,threshold,result,start,end,grain,scope,index,prior=false,role='',pick) {
  const {project,section}=index||{};
  const projects=project && !prior?distribution(project,threshold):null;
  const sections=section && !prior?distribution(section,threshold):null;
  const buckets=new Map(), agents=new Set();
  const selected=pick && [];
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
    // A verified root owns its descendants' usage. Filter original responses
    // before combining identical time/model buckets, pricing or counting roots.
    const root=scope==='thread'?true:r.root??(scope==='device'?null:true);
    const projectId=projects?.identify(root);
    const sectionId=sections?.identify(root);
    if (project?.selected && (prior?project.ids.get(project.key(root)):projectId)!==project.selected ||
        section?.selected && (prior?section.ids.get(section.key(root)):sectionId)!==section.selected) continue;
    if (!prior) result.roles=(result.roles||0)|(r.agent?2:1);
    if (role && !!r.agent!==(role==='agent')) continue;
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
    if (!row && buckets.size>=limits.buckets && grain!=='month') {
      result.coarsened=true;
      return group(analysis,threshold,result,start,end,coarser[grain],scope,index,prior,role,pick);
    }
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
    roots.add(root);
    for (const set of filters.get(row)) set.add(root);
    if (agent) agents.add(r.agent);
    previous=row;
    total+=u.total;
    projects?.add(root,r,row,projectId);
    sections?.add(root,r,row,sectionId);
    accumulate(row,r,threshold);
    if (pick && time>=pick.start && time<pick.end) selected.push(r);
  }
  projects?.finish(result,buckets);
  sections?.finish(result,buckets);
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
  if (pick) {
    // Keep only accepted responses for the pinned date, after filtering and
    // caps. Reuse the same ordinals even when several projects shared one
    // timeline bucket. No daily cross-product or second scan is needed.
    const part=group({responses:selected.reverse()},threshold,{},pick.start,pick.end,'day',scope,index);
    const detail=result.dayBreakdown={day:pick.day,rows:part.rows,
      activeCount:Array.isArray(analysis.responses)?part.activeCount:null};
    for (const key of ['byProject','bySection','projectLimited','sectionLimited'])
      if (part[key]) detail[key]=part[key];
    if (result.limited || part.limited) detail.limited=true;
  }
  return result;
}

// Both the selected ledger and the transient multi-conversation snapshot
// use this projection. Only grouped values go through the bridge.
export function currentOverview(analysis,now=Date.now(),threshold,query={},windows) {
  const result={at:new Date(now).toISOString(),files:analysis?.files??Number(Array.isArray(analysis?.responses)),
    skipped:analysis?.skipped??0,limited:!!analysis?.limited,rows:[]};
  for (const key of ['unsupportedLogs','unreadableLogs','limitedLogs','partialThreads'])
    if (analysis?.[key]) result[key]=analysis[key];
  if(analysis?.childrenSkipped)result.childrenSkipped=analysis.childrenSkipped;
  if (analysis?.otherAgents) result.otherAgents=analysis.otherAgents;
  const scan=query?.scope==='device'?analysis:null;
  const main=!scan && analysis?.insights?analysis:null;
  if (query?.includeAgents===false && analysis?.responses)
    analysis={responses:analysis.responses.filter(r=>!r.agent)};
  const range=overviewRange(query,now,windows);
  if (!range) {
    if (query?.period==='cycle' && windows?.some(g=>g.windows?.some(w=>w.minutes===10080 &&
        Date.parse(w.resetsAt)>now && Date.parse(w.resetsAt)<=now+10080*60000))) result.cycleConflict=true;
    return {...result,unavailable:true};
  }
  let {start,end}=range;
  if (start===-Infinity) {
    start=now;
    for (const r of main?.excludedAt||[]) start=Math.min(start,Date.parse(r.at));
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
  const index=scan && breakdown(scan,query);
  const role=['agent','main'].includes(query.role)?query.role:'';
  function coverage(target) {
    if (!main) return target;
    const gaps=responseGaps(main,stamp=>{
      const at=Date.parse(stamp);
      return at>=target.start && at<target.end;
    });
    return Object.assign(target,gaps,{limited:!!(target.limited || gaps.limited)});
  }
  coverage(result);
  if (previous) {
    result.previous=group(analysis??{},threshold,coverage({...previous,limited:!!main?.limited}),
      previous.start,previous.end,'month',query.scope,index,true,role);
  }
  const day=query.distributionDay;
  const civil=typeof day==='string' && overviewRange({period:'custom',from:day,to:day},now);
  const pick=civil && civil.start<end && civil.end>start?
    {day,start:Math.max(start,civil.start),end:Math.min(end,civil.end)}:null;
  return group(analysis??{},threshold,result,start,end,grain,query.scope,index,false,role,pick);
}

async function plainDirectory(path) {
  const stat=await lstat(path);
  if (stat.isSymbolicLink() || !stat.isDirectory() || await realpath(path)!==path)
    throw Error('INVALID_OVERVIEW_DIRECTORY');
}

const digest=value=>createHash('sha256').update(value).digest('hex');
// A cwd is an untrusted label, never a filesystem target. Use Windows
// normalization for drive paths even in portable tests on another OS.
function normalized(cwd) {
  if (typeof cwd!=='string' || !cwd || cwd.length>32767 || /[\x00-\x1f]/.test(cwd)) return;
  const windows=/^[a-z]:[\\/]|^[\\/]{2}/i.test(cwd);
  const paths=windows?win32:posix;
  if (!paths.isAbsolute(cwd)) return;
  const path=paths.normalize(cwd), root=paths.parse(path).root;
  const value=path===root?path:path.replace(/[\\/]+$/,'');
  return {key:windows || process.platform==='win32'?value.toLowerCase():value,
    name:value===root?null:paths.basename(value)};
}
export function projectKey(cwd) {
  const path=normalized(cwd);
  return path?digest('project:'+path.key):null;
}
function projectLabel(name) {
  if (typeof name!=='string' || name.length>40 || !/^[a-zA-Z0-9\u3400-\u9fff ._-]+$/.test(name) ||
      !/[a-zA-Z0-9\u3400-\u9fff]/.test(name) || name!==name.trim() ||
      /acct|account|org|user|session|sk|key|token|[a-f\d]{16}|\d{8}|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}/i.test(name) ||
      /^(?:windows|system32|syswow64|programdata|program files|appdata|root|home|tmp|var|etc|bin|usr|sys|boot|dev|proc)$/i.test(name)) return null;
  return name;
}
const homeKey=normalized(homedir())?.key;
export function safeProjectLabel(cwd) {
  const path=normalized(cwd);
  if (!path || path.key===homeKey || /^(?:[a-z]:\\(?:windows|program files(?: \(x86\))?|programdata|system volume information)|\/(?:etc|usr|var|sys|boot|dev|proc|bin|sbin|root))(?:[\\/]|$)|[\\/]appdata[\\/]|^[a-z]:\\users\\[^\\]+$|^\/home\/[^/]+$|^\\\\[?.]\\/i.test(path.key)) return null;
  return projectLabel(path.name);
}
const projectLabels=new WeakMap();
// Invalidate pre-project log stamps without changing the v2 TTL header.
const logStamp=s=>digest(['projection-6',s.dev,s.ino,s.birthtimeNs,s.mtimeNs,s.ctimeNs,s.size].join('/'));
async function plainLog(path) {
  const stat=await lstat(path,{bigint:true});
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink!==1n || await realpath(path)!==path)
    throw Error('INVALID_LOG');
  return stat;
}

// Above the old per-part budget, reject a padded/truncated tail before even
// consulting the cache. Never treat a readable prefix as a complete large log.
async function largePart(part) {
  if (part.compressed || part.stat.size<=256*MiB) return;
  const file=await open(part.path,'r');
  try {
    const end=Buffer.alloc(1);
    if (logStamp(await file.stat({bigint:true}))!==part.stamp ||
        (await file.read(end,0,1,Number(part.stat.size)-1)).bytesRead!==1 ||
        end[0]!==10) throw oversized;
  } finally {await file.close();}
}

// Codex writes one Zstandard frame per compressed part. Node may accept a
// truncated last block or silently stop at a second frame. Walk the block
// boundaries alongside the decoder and require the exact end of this file.
async function compressedPart(tail,part,budget,gate) {
  const file=await open(part.path,'r');
  try {
    const stat=await file.stat({bigint:true});
    if (!stat.isFile() || stat.nlink!==1n || logStamp(stat)!==part.stamp) throw Error('INVALID_LOG');
    const size=Number(stat.size);
    tail.stamp=stat.dev+'/'+stat.ino+'/'+stat.birthtimeNs;
    tail.mtime=stat.mtimeNs;
    let expected=null;
    async function* chunks() {
      let pos=0, next=0, end=null, checksum=0, header=Buffer.alloc(0);
      while (pos<size) {
        gate.throwIfAborted();
        const buf=Buffer.allocUnsafe(Math.min(65536,size-pos));
        const {bytesRead:n}=await file.read(buf,0,buf.length,pos);
        if (!n) throw Error('INCOMPLETE_LOG');
        const block=buf.subarray(0,n);
        if (!pos) {
          if (n<6 || buf.readUInt32LE(0)!==0xfd2fb528) throw Error('INVALID_FRAME');
          const flags=buf[4], single=(flags>>5)&1, width=[single,2,4,8][flags>>6];
          checksum=flags&4;
          const offset=6-single+[0,1,2,4][flags&3];
          next=offset+width;
          if (n<next) throw Error('INCOMPLETE_LOG');
          if (width) {
            expected=width===8?Number(buf.readBigUInt64LE(offset)):buf.readUIntLE(offset,width)+(width===2?256:0);
            // Even a run-length block needs a three-byte header for at most
            // 128 KiB of output. Reject impossible declared sizes up front.
            if (expected>budget || expected>Math.floor(size/3)*128*1024) throw oversized;
          }
        }
        while (end===null && next<pos+n) {
          const slice=block.subarray(next-pos,next-pos+3-header.length);
          next+=slice.length;
          header=header.length?Buffer.concat([header,slice]):slice;
          if (header.length<3) break;
          const word=header.readUIntLE(0,3);
          next+=(word&6)===2?1:word>>>3;
          header=Buffer.alloc(0);
          if (word&1) end=next+checksum;
        }
        pos+=n;
        if ((end!==null || pos===size) && end!==size) throw Error('INVALID_FRAME');
        yield block;
      }
    }
    const decoder=createZstdDecompress({chunkSize:65536,params:{[constants.ZSTD_d_windowLogMax]:27}});
    await pipeline(chunks(),decoder,async output=>{
      for await (const buf of output) {
        gate.throwIfAborted();
        tail.offset+=buf.length;
        if (tail.offset>budget) throw oversized;
        tail.consume(buf,buf.length);
      }
    });
    if (!tail.offset || expected!==null && tail.offset!==expected || tail.rest.length || tail.skip ||
        logStamp(await file.stat({bigint:true}))!==part.stamp) throw Error('INCOMPLETE_LOG');
    tail.caughtUp=true;
    tail.ledger.view();
  } finally {await file.close();}
}

// A restart can recover a label from one bounded, verified header per key.
// Missing, oversized or changed headers leave the numeric fallback intact.
async function headerLabel(path,id,stamp,project,check,compressed=false) {
  const file=await open(path,'r');
  try {
    const matches=async()=>{
      const s=await file.stat({bigint:true});
      return s.isFile() && s.nlink===1n && logStamp(s)===stamp;
    };
    if (!await matches()) return null;
    check();
    const buf=Buffer.alloc(4096);
    if (compressed) {
      // Only recover a display label from an already matched file. Limit
      // input to a block plus framing and stop at the first header line.
      const input=Buffer.allocUnsafe(132*1024);
      const {bytesRead}=await file.read(input,0,input.length,0);
      const decoder=createZstdDecompress({chunkSize:4096,params:{[constants.ZSTD_d_windowLogMax]:27}});
      decoder.end(input.subarray(0,bytesRead));
      let pos=0;
      for await (const chunk of decoder) {
        check();
        pos+=chunk.copy(buf,pos);
        if (pos===buf.length || buf.includes(10)) break;
      }
    } else await file.read(buf,0,buf.length,0);
    const end=buf.indexOf(10);
    if (end<0 || !await matches() || logStamp(await plainLog(path))!==stamp) return null;
    check();
    const row=projectLine(buf.toString('utf8',0,end),'session_meta');
    const p=row?.payload;
    if (row?.type!=='session_meta' || typeof p?.id!=='string' || p.id.toLowerCase()!==id ||
        p.source?.subagent || projectKey(p.cwd)!==project) return null;
    return safeProjectLabel(p.cwd);
  } finally {await file.close();}
}

// Older spawned logs may have no response IDs. Accept only a single completed
// child task with its own time-ordered UUID, context and exact per-event deltas.
// Fork replay can be re-timestamped at creation. Its counters are a baseline
// only, never responses. Do not synthesize request IDs or live speed samples.
function legacyChild(id) {
  const born=key=>typeof key==='string' && uuid.test(key) && key[14]==='7'?
    parseInt(key.slice(0,13).replace('-',''),16):NaN;
  let header, fork, turn, context, baseline, last, done=false, invalid=false;
  const rows=[], keys=['input','cached','write','output','reasoning','total'];
  function observe(row) {
    if (invalid) return;
    const p=row?.payload, at=Date.parse(row?.timestamp);
    const fail=()=>{invalid=true;};
    if (!p || typeof row.timestamp!=='string' || row.type==='token_usage_record' || row.type==='compacted') return fail();
    if (row.type==='session_meta') {
      if (header!=null || !p.source?.subagent?.thread_spawn || !Number.isFinite(at) ||
          !(born(id)<=at)) return fail();
      header=at;
      fork=!!p.forked_from_id;
      return;
    }
    if (header==null) return fail();
    const event=row.type==='event_msg'?p.type:null;
    if (event==='task_started') {
      if (turn || !Number.isSafeInteger(p.started_at) || !Number.isFinite(born(p.turn_id))) return fail();
      if (fork && born(p.turn_id)<born(id) && p.started_at<Math.floor(header/1000)) return;
      if (!(born(p.turn_id)>=born(id) && at>=header && born(p.turn_id)<=at) ||
          p.started_at<Math.floor(header/1000) || p.started_at>Math.floor(at/1000) ||
          (p.thread_id!=null && p.thread_id!==id) || (fork && !baseline)) return fail();
      turn=p.turn_id;
      last=at;
      return;
    }
    if (!turn) {
      if (!fork) return fail();
      if (event==='token_count' && p.info) baseline=usage(p.info.total_token_usage);
      return;
    }
    if (done || !(at>=last) || p.thread_id!=null && p.thread_id!==id ||
        p.turn_id!=null && p.turn_id!==turn) return fail();
    last=at;
    if (row.type==='turn_context') {
      if (context || p.turn_id!==turn) return fail();
      context={model:label(p.model),effort:label(p.effort)};
    } else if (event==='task_complete') {
      if (p.turn_id!==turn || !rows.length) return fail();
      done=true;
    } else if (event==='token_count' && p.info) {
      const total=usage(p.info.total_token_usage), single=usage(p.info.last_token_usage);
      if (!context || !total || !single?.total || rows.length>=limits.events ||
          !keys.every(k=>count(total[k]) && count(single[k]) &&
            total[k]-(baseline?baseline[k]:0)===single[k])) return fail();
      rows.push(projectResponse({...context,at:new Date(at).toISOString(),usage:single}));
      baseline=total;
    } else if (['turn_aborted','error','context_compacted','turn_started','turn_complete'].includes(event) ||
               p.item?.type==='ContextCompaction') return fail();
  }
  return {observe,finish:()=>done && !invalid?rows:null};
}

// Keep only response-level counters. The topology uses hashed thread IDs,
// never a path, a raw identifier, cumulative counters or conversation text.
function projectResponse(r) {
  const {input,cached,write,output,reasoning,total}=r.usage;
  const model=label(r.model);
  return {at:r.at,model,effort:model?label(r.effort):null,
    usage:{input,cached,write,output,reasoning,total},invalidWrite:!!r.invalidWrite};
}

// Node only. The live binding uses a turn key to correlate explicit routing
// notices. A device scan has no such binding and must discard the key.
export function requestRows(ledger,includeTurn=true) {
  const facts=ledger?.facts;
  if (!ledger?.bound || !facts?.requestDetails) return [];
  facts.prepare();
  const rows=[],turns=new Map(),last=new Map();
  for (const {record:r,configured,configuredEffort,effort,gap,checkpoints} of facts.timeline.requests) {
    if (r.conflict || !r.usage) continue;
    const row=projectResponse(r);
    if (gap) row.gap=true;
    // Only installed checkpoints count. Associate each with the first
    // subsequent admitted response, without charging the checkpoint itself.
    if (checkpoints) {
      row.compressedAt=checkpoints.at(-1);
      if (checkpoints.length>1) row.checkpoints=checkpoints;
    }
    const clock=facts.requestClocks?.get(r.turn);
    if (clock) {
      const prior=last.get(r.turn);
      if (!prior && clock.start && clock.start<=r.at) row.started=Date.parse(clock.start);
      last.set(r.turn,row);
    }
    row.configured=configured;
    row.effort=configuredEffort;
    // The overview excludes conflicting turn settings from the effort bucket.
    row.usageEffort=row.model?label(effort):null;
    row.server=r.server??null;
    row.fingerprint=r.fingerprint??null;
    if (includeTurn) row.turn=r.turn;
    else if (r.turn) {
      // A local ordinal is meaningful only within this ledger, never across children.
      if (!turns.has(r.turn)) turns.set(r.turn,turns.size+1);
      row.turnNumber=turns.get(r.turn);
    }
    rows.push(row);
  }
  for (const [turn,row] of last) {
    const clock=facts.requestClocks.get(turn);
    if (clock.end && clock.end>=row.at) {
      row.ended=Date.parse(clock.end);
      row.outcome=clock.kind;
    }
  }
  return rows;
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
      if (node.legacyCount) result.legacyCount=(result.legacyCount||0)+node.legacyCount;
      else if (!node.responses.length) { result.childrenSkipped++; result.skipped++; result.limited=true; }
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
    if (node.partial) {
      result.limited=true;
      result.partialThreads=(result.partialThreads||0)+1;
    }
    node.rows=node.responses.map(r=>({...r,owner,root,...(node.child?{agent:owner}:{}),
      project:'unknown',usage:{...r.usage,nonCached:r.usage.cached==null?null:r.usage.input-r.usage.cached}}));
    for (const row of node.rows) result.responses.push(row);
    delete node.responses;
  }
  trees.set(result,nodes);
}

// Private, immutable per-scan relation. Only descendants of the selected
// thread are returned. Its own live ledger is merged separately by the runner.
export function descendants(scan,id,live) {
  const key=typeof id==='string' && uuid.test(id)?digest(id.toLowerCase()):id;
  const nodes=trees.get(scan), origin=nodes?.get(key);
  // Replace the coarse all-time flag only when the live ledger can account
  // for the exact same single, stable log. Unreadable or segmented histories
  // and any gaps in the actual children stay conservative.
  const covered=origin?.tailVersion && live?.caughtUp && !live.skip && !live.rest.length &&
    live.ledger.analysis?.excludedAt?.length && live.ledger.analysis.responses.length &&
    origin.tailVersion===digest([live.stamp,live.mtime,live.offset].join('/'));
  const out={responses:[],files:0,children:0,childrenSkipped:0,skipped:0,limited:!!origin?.partial && !covered};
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

// Look up just the main threads already verified by this scan. Never use a
// database path supplied by the renderer, accept an alternate sessions tree,
// read titles, or copy mutable section membership into the disk cache.
async function readSections(root,ids,nodes,signal) {
  if (root!==resolve(sessionRoot())) return;
  const roots=[];
  for (const id of ids) if (nodes.get(digest(id))?.child===false) roots.push(id);
  if (!roots.length) return;
  const path=join(root,'..','state_5.sqlite');
  let db;
  try {
    const stat=await lstat(path);
    if (!stat.isFile() || stat.nlink!==1 || await realpath(path)!==path) return;
    const {DatabaseSync}=await import('node:sqlite');
    if (signal?.aborted) return;
    db=new DatabaseSync(path,{readOnly:true,timeout:0});
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
    // A single statement sees a consistent mapping, including unassigned
    // threads. Missing rows and dangling references stay unknown.
    const rows=db.prepare(`SELECT t.id, t.thread_section_id IS NULL AS unassigned, s.id AS section,
        CASE WHEN length(CAST(s.name AS BLOB))<=256 THEN s.name END AS label
      FROM threads t LEFT JOIN thread_sections s ON t.thread_section_id=s.id
      WHERE t.id IN (SELECT value FROM json_each(?)) LIMIT ?`).all(JSON.stringify(roots),roots.length+1);
    if (rows.length>roots.length) return;
    const labels=new Map(), keys=new Map();
    for (const row of rows) {
      const key=digest(row.id);
      if (keys.has(key) || nodes.get(key)?.child!==false) return;
      if (row.unassigned) keys.set(key,'unassigned');
      else if (typeof row.section==='string' && uuid.test(row.section)) {
        const hash=digest('section:'+row.section);
        labels.set(hash,sectionLabel(row.label));
        keys.set(key,hash);
      }
    }
    if (labels.size) return {labels,keys};
  } catch { /* Missing, busy or older index: keep ordinary device totals. */ }
  finally { db?.close(); }
}

// The runner supplies the only allowed sessions root. Neither a date picker
// nor a conversation selection can change the set of directories walked.
// One on-demand review uses the same validated tree and labels as Overview.
// Review owns the scope-checked lookup. Ordinary overview hits lack that proof.
export async function scanOverview({directory,signal,now=Date.now(),cache,force=false,requests=false,sections=false,analysis=false,requestCompaction=false,review}={}) {
  signal?.throwIfAborted();
  // Request metadata never enters the reusable overview snapshot. A normal
  // cache hit also cannot provide the evidence we need for this projection.
  requests=requests===true;
  if (requests || review) cache=undefined;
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
  const labels=cache?.projectLabels?.(cacheEpoch)??new Map(), checked=new Set();
  projectLabels.set(result,labels);
  function remember(key,name) {
    if (cache?.epoch!==cacheEpoch) return;
    if (!labels.has(key) && labels.size>=64) labels.delete(labels.keys().next().value);
    labels.set(key,name);
  }
  const next=cache?new Map():null;
  const deadline=performance.now()+limits.milliseconds;
  let bytes=limits.bytes, entries=0, attempted=0;
  function check() {
    signal?.throwIfAborted();
    if (performance.now()>=deadline) throw stop;
  }
  const files=[], groups=new Map();
  let done=0,reused=0;
  const progress=stage=>review?.progress?.({stage,done,total:files.length,reused});
  progress('discover');
  function gap(key,n=1) {
    if (!n) return;
    result[key]=(result[key]||0)+n;
    result.skipped+=n;
    result.limited=true;
  }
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
        const compressed=/\.jsonl\.zst$/i.test(ent.name);
        const part=rolloutPart(compressed?ent.name.slice(0,-4):ent.name);
        if (!part && /\.jsonl\.[a-z0-9]+$/i.test(ent.name) &&
            rolloutPart(ent.name.slice(0,ent.name.lastIndexOf('.')))) gap('unsupportedLogs');
        if (!part) continue;
        const {id}=part;
        if (ent.isSymbolicLink() || !ent.isFile()) { gap('unreadableLogs'); continue; }
        const file={...part,compressed,path:join(path,ent.name)};
        if (!groups.has(id)) groups.set(id,[]);
        groups.get(id).push(file);
        files.push(file);
      }
    } catch (error) {
      signal?.throwIfAborted();
      if (error===stop || path===root) throw error;
      if (path!==archive || error.code!=='ENOENT') result.limited=true;
    }
  }
  const archive=join(root,'..','archived_sessions');
  // Each reader spends a private allowance. The ordered consumer below owns
  // the shared budgets, label eviction, topology and cache publication.
  async function readThread({log:{id,path:checkedPath,parts},stat:initial,error},allowance) {
    let remaining=allowance,tail;
    try {
      // Always re-enumerate both trees and check the current path, identity
      // and limits before a hit. A stale entry cannot resurrect a file.
      orderParts(parts);
      if (error) throw error;
      let size=0;
      for (const part of parts) {
        check();
        const stat=part.stat=initial && part.path===checkedPath?initial:await plainLog(part.path);
        size+=Number(stat.size);
        if (stat.size>limits.fileBytes || size>remaining) throw oversized;
        part.stamp=logStamp(stat);
        await largePart(part);
      }
      const key=digest(id), stamp=digest(parts.map(p=>
        [p.segment,p.time,p.compressed?'zst':'plain',p.stamp].join(':')).join('/'));
      // For both memory and persistent review hits, charge the original decoded
      // cost, including compressed parts, and rebuild all tree edges below.
      check();
      const hit=review?.lookup?.(key,stamp,remaining);
      let entry=hit?.entry,projectName=hit?.name;
      if (cache && !force) {
        try { entry=cache.get(key,stamp); } catch { /* read the source */ }
      }
      check();
      let stable=true;
      const cached=entry && typeof entry.child==='boolean' && Array.isArray(entry.responses) &&
        entry.responses.length<=(entry.child&&!entry.parent?0:limits.events);
      if (cached) {
        // A cache hit already charges the entire root file to the scan.
        if (hit) remaining-=hit.cost;
        else remaining-=entry.child&&!entry.parent?Math.min(65536,size):size;
      } else {
        let project;
        // Carry one ledger across verified headers. Its response keys,
        // late conflicts and compaction withdrawals span file boundaries.
        let ledger, auxiliary, subagent;
        const legacy=parts.length===1?legacyChild(id):null;
        const evidence=review?.thread(id);
        for (const part of parts) {
          const {path,stat,stamp}=part;
          const observeLegacy=evidence?row=>{
            legacy?.observe(row);
            if (row && !tail.ledger.inherited) evidence.observe(row);
          }:legacy?.observe;
          tail=new Tail(path,id,{...projection,requests,observeLegacy,scopeHeader:evidence?.header,
            compaction:requests && analysis===true && requestCompaction===true,
            previousLedger:ledger,captureProject(cwd) {
            if (requests && !(analysis===true && sections===true)) return;
            project=projectKey(cwd);
            projectName=safeProjectLabel(cwd);
          }});
          const gate={throwIfAborted(){
            check();
            if (tail.ledger.child && !tail.ledger.spawnParent) throw child;
            if (tail.ledger.facts.rows.length>limits.events || tail.ledger.childRefs.size>limits.candidates) throw oversized;
          }};
          try {
            const budget=Math.min(remaining,limits.fileBytes);
            if (!part.compressed && stat.size>budget) throw oversized;
            if (part.compressed) await compressedPart(tail,part,budget,gate);
            else await tail.refresh(budget,null,gate);
            gate.throwIfAborted();
          } catch (error) {
            if (error!==child) throw error;
          }
          ledger=tail.ledger;
          subagent=!!ledger.child;
          auxiliary=subagent && !ledger.spawnParent;
          if (tail.stamp!==stat.dev+'/'+stat.ino+'/'+stat.birthtimeNs || tail.expectHeader ||
              !auxiliary && (!tail.caughtUp || !ledger.analysis)) throw Error('INCOMPLETE_LOG');
          if (!auxiliary && (tail.rest.length || tail.skip)) stable=false;
          if ((cache || requests || review) && (tail.mtime!==stat.mtimeNs || logStamp(await plainLog(path))!==stamp)) stable=false;
          remaining=Math.max(0,remaining-tail.offset);
          tail=null;
          if (auxiliary) break;
        }
        if (auxiliary && ledger.spawnDeclared) {
          // Conflicting fork and spawn headers cannot prove either edge.
          return {key,invalid:true,cost:allowance-remaining};
        }
        const refs=auxiliary?[]:[...ledger.childRefs.values()].filter(r=>r.state).map(r=>digest(r.id));
        const recovered=stable && ledger.spawnParent && !ledger.analysis.responses.length && legacy?.finish();
        const partial=!recovered && (!stable || !auxiliary && (ledger.snapshot && !ledger.analysis.responses.length ||
          ledger.facts.conflicts || ledger.facts.unplaced || ledger.facts.bad ||
          ledger.facts.timeline.requests.length!==ledger.analysis.responses.length));
        if (evidence && !auxiliary) evidence.finish(key,subagent,partial);
        entry={child:subagent,...(project && !subagent?{project}:{}),...(ledger.spawnParent?{parent:digest(ledger.spawnParent)}:{}),
          ...(refs.length?{refs}:{}),...(partial?{partial:true}:{}),
          // Count verified legacy usage separately. No request identity
          // can be inferred from a token_count event, even in a valid tree.
          ...(requests && recovered?{legacyCount:recovered.length}:{}),
          responses:auxiliary?[]:requests?requestRows(ledger,false):recovered||ledger.analysis.responses.map(projectResponse)};
      }
      return {key,stamp,entry,stable,projectName,cached,hit:!!hit,cost:allowance-remaining};
    } catch (error) {
      return {error,cost:allowance-remaining+(tail?.offset??0)};
    }
  }

  async function* candidates() {
    const selected=[];
    let count=0;
    for (const file of files) {
      const parts=groups.get(file.id);
      if (!parts) continue;
      groups.delete(file.id);
      count+=parts.length;
      if (count>limits.candidates) break;
      selected.push({...file,parts});
    }
    for await (const batch of logBatches(selected,check)) {
      // Overlap small independent reads only when even the worst case fits.
      // Never speculate across rotations, decompression or a budget boundary.
      const width=batch.length;
      const parallel=width>1 && bytes>=width*MiB && rows+width*limits.events<=limits.responses &&
        (!review || review.canBatch?.(width)) &&
        batch.every(({log,stat})=>log.parts.length===1 && !log.compressed && stat?.size<=MiB);
      const results=parallel && await Promise.all(batch.map(item=>readThread(item,MiB)));
      let recheck=false;
      for (const [i,item] of batch.entries()) {
        check();
        if (bytes<=0) throw stop;
        // After a potentially long sequential read, don't reuse an earlier
        // file check to authorize the next cache hit.
        if (recheck) item.stat=undefined;
        const data=parallel?results[i]:await readThread(item,bytes);
        signal?.throwIfAborted();
        recheck ||= !parallel && !data.cached;
        yield {parts:item.log.parts,data};
      }
    }
    if (count>limits.candidates) throw stop;
  }

  try {
    await visit(root,0);
    await visit(archive,3);
    files.sort((a,b)=>a.path<b.path?1:a.path>b.path?-1:0);
    progress('scan');
    for await (const {parts,data} of candidates()) {
      attempted+=parts.length;
      const {key,stamp,entry,stable,hit,cost,error}=data;
      bytes=Math.max(0,bytes-cost);
      try {
        if (error) throw error;
        if (data.invalid) {
          nodes.set(key,{child:true,invalid:true});
          continue;
        }
        let {projectName}=data;
        const {path,id,compressed}=parts[0];
        if (hit) reused+=parts.length;
        if (entry.project && projectName!==undefined) remember(entry.project,projectName);
        if (data.cached && (hit || !compressed) && !entry.child && entry.project && !labels.has(entry.project) &&
            checked.size<64 && !checked.has(entry.project)) {
          checked.add(entry.project);
          let name=null;
          try {name=await headerLabel(path,id,parts[0].stamp,entry.project,check,compressed);} catch {check();}
          check();
          remember(entry.project,name);
        }
        if (hit && entry.project) projectName=labels.get(entry.project);
        const {responses}=entry;
        if (rows+responses.length>limits.responses) throw stop;
        rows+=responses.length;
        if (next && stable) next.set(key,{...entry,stamp});
        if (stable) review?.store?.(key,{entry,stamp,cost,name:projectName});
        const node={...entry};
        if (entry.partial && stable && parts.length===1 && !parts[0].compressed) {
          // Private to this scan. Never write file identity to the cache or bridge.
          const s=parts[0].stat;
          node.tailVersion=digest([s.dev,s.ino,s.birthtimeNs,s.mtimeNs,s.size].join('/'));
        }
        nodes.set(key,node);
      } catch (error) {
        signal?.throwIfAborted();
        gap(error===stop || error===oversized?'limitedLogs':'unreadableLogs',parts.length);
        if (error===stop) throw error;
      } finally {
        done+=parts.length;
        progress('scan');
      }
    }
  } catch (error) {
    signal?.throwIfAborted();
    if (error!==stop) throw Error('INVALID_OVERVIEW_DIRECTORY');
    result.limited=true;
    gap('limitedLogs',files.length-attempted);
  }
  signal?.throwIfAborted();
  if (result.limited) result.incomplete=true;
  const seen=new Set(files.map(f=>f.id));
  progress('group');
  attachTree(result,nodes,seen);
  if (sections===true && (!requests || analysis===true)) {
    const mapping=await readSections(root,seen,nodes,signal);
    signal?.throwIfAborted();
    if (mapping) sectionMaps.set(result,{...mapping,current:()=>!signal?.aborted && cache?.epoch===cacheEpoch});
  }
  if (cache) {
    // Replace rather than merge, dropping deleted, ambiguous and unstable logs.
    try { await cache.replace(next,signal,cacheEpoch); } catch { /* caching is optional */ }
    signal?.throwIfAborted();
  }
  if (review) {
    const {project,section}=breakdown(result,{});
    review.attach(nodes,project,section);
  }
  return result;
}

export async function readOverview({directory,signal,now=Date.now(),threshold,query,windows,cache,force}={}) {
  return currentOverview(await scanOverview({directory,signal,now,cache,force,sections:query?.scope==='device'}),now,threshold,query,windows);
}
