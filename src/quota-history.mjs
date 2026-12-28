import {lstat,open,opendir,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {basename,isAbsolute,join,resolve} from 'node:path';
import {projectLine,envelopeType} from './rollout.mjs';
import {uuid,quotaPlan,partitionLimit,partition,rolloutPart,logBatches} from './telemetry.mjs';

// An observation is a percentage reported by the host. It is not a debit,
// an account identifier or proof that two conversations use the same account.
const MiB=1024*1024, week=10080, hour=3600000;
const cap={entries:32768,files:2048,bytes:256*MiB,file:64*MiB,ms:6000,
  rows:96000,perFile:16000,series:8,points:320};
const stop=Symbol('quota-budget');
const slug=s=>typeof s==='string' && /^[a-z][\w.-]{0,47}$/i.test(s) && !uuid.test(s) &&
  !/(?:^|[_.-])(?:acct|account|org|user|session|sk|key|token)(?:[_.-]|$)|[a-f0-9]{16}|[0-9]{8}/i.test(s);
const iso=t=>new Date(t).toISOString();
const digest=s=>createHash('sha256').update(s).digest('hex');
const stamp=s=>[s.dev,s.ino,s.birthtimeNs,s.ctimeNs,s.mtimeNs,s.size].join('/');
const key=(id,plan)=>id+'|'+(plan??'');
// Cache just one scan in RAM. Keys are digests; values contain numeric
// observations indexed by the ordered window selection. Never retain a
// path, thread ID, log buffer, or content in the cache.
let cache=new Map(), epoch=0;
export function clearQuotaHistoryCache() {
  cache.clear();
  epoch++; // A read already in progress must not repopulate a retired cache.
}

function select(windows,now,result) {
  const groups=new Map(), seen=new Set();
  for (const g of Array.isArray(windows)?windows:[]) {
    if (!slug(g?.id) || g.plan!=null && !quotaPlan(g.plan) || !Array.isArray(g.windows)) continue;
    const id=g.id, plan=g.plan??null, k=key(id,plan);
    for (const w of g.windows) {
      const minutes=w?.minutes, reset=typeof w?.resetsAt==='string'?Date.parse(w.resetsAt):NaN;
      if (!slug(w?.name) || !Number.isSafeInteger(minutes) || minutes<=0 ||
          !Number.isSafeInteger(minutes*60000) || !Number.isFinite(reset) ||
          reset<=now || reset-now>minutes*60000) continue;
      const signature=[k,w.name,minutes,reset].join('|');
      if (seen.has(signature)) continue;
      if (seen.size>=cap.series) { result.limited=true; return groups; }
      seen.add(signature);
      if (!groups.has(k)) groups.set(k,[]);
      const index=result.series.length;
      groups.get(k).push({index,name:w.name,minutes,reset});
      result.series.push({id,plan,name:w.name,minutes,resetsAt:iso(reset),points:[],previous:[]});
    }
  }
  return groups;
}

// Reuse the allowlisted projection. No JSON.parse on a whole log line.
// A missing plan matches only another missing plan. A slot can move from
// primary to secondary only when both sides uniquely identify its period.
function collect(row,groups,rows) {
  const raw=row.payload.rate_limits;
  if (!raw || !slug(raw.limit_id) || raw.plan_type!=null && !quotaPlan(raw.plan_type)) return;
  const targets=groups.get(key(raw.limit_id,raw.plan_type));
  if (!targets || typeof row.timestamp!=='string' ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(row.timestamp)) return;
  const at=Date.parse(row.timestamp);
  if (!Number.isFinite(at)) return;
  const slots=Object.entries(raw).filter(([name,w])=>slug(name) && w && typeof w==='object');
  for (const {index,name,minutes,reset} of targets) {
    const span=minutes*60000;
    const drift=minutes>=60?1000:0;
    // Earlier weekly resets need not be multiples of seven days. Only
    // accept historical boundaries outside the current nominal interval.
    const same=slots.filter(([,w])=>{
      if(w.window_minutes!==minutes || !Number.isSafeInteger(w.resets_at))return false;
      const distance=reset-w.resets_at*1000;
      return Math.abs(distance)<=drift ||
        minutes===week && distance>=span-drift && distance<=3*span+drift;
    });
    const exact=same.find(([slot])=>slot===name);
    const one=exact || (same.length===1 && targets.filter(t=>t.minutes===minutes && t.reset===reset).length===1?same[0]:null);
    if (!one) continue;
    const w=one[1], end=w.resets_at*1000;
    const nominal=reset-Math.round((reset-end)/span)*span;
    const aligned=Math.abs(nominal-end)<=drift?nominal:end;
    if (at<Math.max(end,aligned)-span || at>=Math.min(end,aligned) || !Number.isFinite(w.used_percent) || w.used_percent<0) continue;
    if (rows.length>=cap.perFile) throw Error('QUOTA_LOG_LIMIT');
    rows.push([index,aligned,at,Number(Math.max(0,100-w.used_percent).toFixed(6))]);
  }
}

async function plainDir(path) {
  const s=await lstat(path);
  if (!s.isDirectory() || s.isSymbolicLink() || await realpath(path)!==path) throw Error('INVALID_QUOTA_DIRECTORY');
}
async function plainFile(path) {
  const s=await lstat(path,{bigint:true});
  if (!s.isFile() || s.isSymbolicLink() || s.nlink!==1n || await realpath(path)!==path) throw Error('INVALID_LOG');
  return s;
}

// Partition dates are creation dates, so old conversations can have new reports.
// Find duplicate parts across both stores before accepting either occurrence.
async function discover(root,now,check,result) {
  const archive=join(root,'..','archived_sessions'), limit=partitionLimit(now);
  const files=new Map();
  let entries=0;
  async function visit(path,depth,prefix='') {
    check();
    try {
      await plainDir(path);
      for await (const ent of await opendir(path)) {
        check();
        if (++entries>cap.entries) throw stop;
        if (depth<3) {
          const day=partition(ent.name,depth,prefix,limit);
          if (!day) continue;
          if (!ent.isDirectory() || ent.isSymbolicLink()) {result.limited=true;continue;}
          await visit(join(path,ent.name),depth+1,day+'-');
          continue;
        }
        const part=rolloutPart(ent.name);
        if (!part) continue;
        const {id,segment}=part, key=id+'/'+segment;
        if (!ent.isFile() || ent.isSymbolicLink() || files.has(key)) {
          result.limited=true;
          result.rejected?.add(id);
          files.set(key,null);
          continue;
        }
        files.set(key,{id,path:join(path,ent.name),name:ent.name});
      }
    } catch (error) {
      check();
      if (error===stop || path===root) throw error;
      if (path!==archive || error.code!=='ENOENT') result.limited=true;
    }
  }
  await visit(root,0);
  await visit(archive,3);
  return [...files.values()].filter(Boolean).sort((a,b)=>a.name<b.name?1:a.name>b.name?-1:0);
}

// One background lookup per visible selection. Never block the heartbeat,
// keep an account key, or reuse a result across grants/editor bindings.
export class WeeklyFallback {
  clear() {
    this.job?.stop.abort();
    this.job=null;
  }
  step(key,id,windows,directory,now=Date.now()) {
    if (!key || !id || windows?.some(g=>g.windows.some(w=>w.minutes===week &&
        Date.parse(w.resetsAt)>now && Date.parse(w.resetsAt)<=now+week*60000))) {
      this.clear();
      return windows;
    }
    if (this.job?.key!==key || this.job.id!==id || this.job.expires<=now) {
      this.clear();
      const stop=new AbortController();
      const job=this.job={key,id,stop,expires:now+60000};
      job.pending=scanWeekly({directory,id,signal:stop.signal,now})
        .then(data=>{job.windows=data;},()=>{job.windows=[];})
        .finally(()=>{job.pending=null;});
    }
    return this.job.windows;
  }
}

// A fallback needs explicit account AND user scope. Neither a matching plan
// nor a shared directory proves identity. Keep the join local to one scan.
export function owner(p) {
  const account=p.creator_account_id, user=p.creator_user_id;
  return p.account_scoped===true && p.model_provider==='openai' &&
    typeof account==='string' && uuid.test(account) &&
    typeof user==='string' && /^[a-z0-9_-]{1,128}$/i.test(user)?
    digest(account.toLowerCase()+'/'+user):null;
}

function weeklyReport(row,now,rows) {
  const raw=row.payload.rate_limits, at=Date.parse(row.timestamp);
  if (raw?.limit_id!=='codex' || !(at<=now) || typeof row.timestamp!=='string' ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(row.timestamp)) return;
  for (const w of Object.values(raw)) {
    if (w?.window_minutes!==week || !Number.isSafeInteger(w.resets_at) ||
        !Number.isFinite(w.used_percent) || w.used_percent<0 || w.used_percent>100) continue;
    const reset=w.resets_at*1000;
    if (reset>now && reset-week*60000<=at) {
      if (rows.length>=cap.perFile) throw Error('QUOTA_LOG_LIMIT');
      // Older reports may have been corrected by the host. Preserve all
      // windows tied at the newest observation, even when they conflict.
      if (rows.length && at>rows[0].at) rows.length=0;
      if (!rows.length || at===rows[0].at) rows.push({at,reset});
    }
  }
}

// Reuse the quota reader's path checks, fork filter and budgets. Only return
// the extremes so multiple reset times cannot be chained through a middle one.
export async function scanWeekly({directory,id,signal,now=Date.now()}) {
  if (!uuid.test(id) || !Number.isSafeInteger(now) || typeof directory!=='string' ||
      !isAbsolute(directory) || /^[\\/]{2}/.test(directory) || directory.split(/[\\/]/).includes('..') ||
      basename(directory)!=='sessions') return [];
  const deadline=performance.now()+cap.ms, budget={left:cap.bytes};
  function check() {
    signal?.throwIfAborted();
    if (performance.now()>=deadline) throw stop;
  }
  const rejected=new Set(),threads=new Map();
  const logs=await discover(resolve(directory),now,check,{rejected});
  if (logs.length>cap.files) return [];
  for (const log of logs) {
    if (rejected.has(log.id)) continue;
    if (!threads.has(log.id)) threads.set(log.id,[]);
    threads.get(log.id).push(log);
  }
  const current=threads.get(id);
  if (!current) return [];
  const buf=Buffer.allocUnsafe(MiB+256*1024);
  // A header authenticates one segment only. Never borrow from the good
  // half of a thread with missing identity, a child or an ambiguous part.
  async function inspect(parts,match) {
    let scope=match,newest=-Infinity,first=Infinity,last=-Infinity;
    const stamps=[],files=[];
    try {
      for (const log of parts) {
        check();
        const file=await plainFile(log.path);
        if (file.size>cap.file) return;
        files.push({log,file,stale:Number(file.mtimeMs)<now-week*60000});
      }
      if (match && files.every(f=>f.stale)) return;
      for (const {log,file,stale} of files) {
        check();
        const entry=await readLog(log,file,null,check,budget,buf,{now,match:scope,headerOnly:!match||stale});
        scope??=entry.scope;
        if (!scope || entry.child || entry.scope!==scope || entry.limited) return;
        stamps.push([log.path,stamp(file)]);
        if (!match || stale) continue;
        // Match weeklyReport across segments. Preserve every reset tied at
        // the latest observation, regardless of discovery or archive order.
        for (const {at,reset} of entry.rows) {
          if (at<newest) continue;
          if (at>newest) {newest=at;first=Infinity;last=-Infinity;}
          first=Math.min(first,reset);
          last=Math.max(last,reset);
        }
      }
      return {scope,first,last,stamps};
    } catch (e) {
      check();
      if (e===stop) throw e;
    }
  }
  const anchor=await inspect(current);
  if (!anchor) return [];
  let first=Infinity,last=-Infinity;
  const checked=anchor.stamps;
  for (const [thread,parts] of threads) {
    if (thread===id) continue;
    const result=await inspect(parts,anchor.scope);
    if (!result || !Number.isFinite(result.first)) continue;
    checked.push(...result.stamps);
    first=Math.min(first,result.first);
    last=Math.max(last,result.last);
  }
  if (!Number.isFinite(first)) return [];
  for (const [path,before] of checked) {
    check();
    if (stamp(await plainFile(path))!==before) return [];
  }
  check();
  return [{windows:[...new Set([first,last])].map(reset=>({minutes:week,resetsAt:iso(reset)}))}];
}

const meta=Buffer.from('"session_meta"'), rates=Buffer.from('"rate_limits"'), usage=Buffer.from('"token_usage_record"');
async function readLog({path,id},stat,groups,check,budget,buf,weekly) {
  const file=await open(path,'r');
  const rows=[];
  let scope=null, bound=false, parent=null, inherited=false, child=false, limited=false;
  function parse(line) {
    if (bound && !line.includes(meta) && (weekly?.headerOnly || !line.includes(rates) && !(inherited && line.includes(usage)))) return;
    const text=line.toString('utf8'),type=envelopeType(text);
    if (type==='session_meta') {
      const p=projectLine(text,type,weekly?'weekly':true).payload;
      if (bound && parent && p.id===parent) {inherited=true;return;}
      if (typeof p.id!=='string' || p.id.toLowerCase()!==id) throw Error('THREAD_MISMATCH');
      if (weekly) {
        if (bound) throw Error('DUPLICATE_HEADER');
        scope=owner(p);
      }
      if (bound) return;
      bound=true;
      child=!!p.source?.subagent || !!weekly && (p.parent_thread_id!=null || !scope || !!weekly.match && weekly.match!==scope);
      parent=uuid.test(p.forked_from_id)?p.forked_from_id:null;
      inherited=!!parent;
      return;
    }
    if (!bound) throw Error('MISSING_IDENTITY');
    if (weekly?.headerOnly) return;
    if (inherited && type==='token_usage_record') {
      const p=projectLine(text,type,true).payload;
      if (p.thread_id===id && p.turn_id && p.response_id) inherited=false;
      return;
    }
    if (inherited || type!=='event_msg' || !line.includes(rates)) return;
    let row;
    try {row=projectLine(text,type);} catch {limited=true;return;}
    const p=row.payload;
    if (p.type==='token_count' && (p.thread_id==null || p.thread_id===id)) {
      if (weekly) weeklyReport(row,weekly.now,rows);
      else collect(row,groups,rows);
    }
  }
  try {
    if (stamp(await file.stat({bigint:true}))!==stamp(stat)) throw Error('CHANGED_LOG');
    const size=Number(stat.size);
    let offset=0,rest=0,skip=false;
    while (offset<size && !child) {
      check();
      const want=Math.min(256*1024,size-offset,budget.left);
      if (!want) throw stop;
      const n=(await file.read(buf,rest,want,offset)).bytesRead;
      if (!n) throw Error('SHORT_LOG');
      offset+=n; budget.left-=n;
      check();
      const block=buf.subarray(0,rest+n);
      let start=0,end;
      while ((end=block.indexOf(10,start))!==-1) {
        if (!skip && end-start<=MiB) parse(block.subarray(start,end));
        else limited=true;
        if (child) break;
        start=end+1; skip=false;
      }
      if (block.length-start>MiB) skip=true;
      rest=skip?0:block.length-start;
      if (rest && !child) block.copy(buf,0,start);
    }
    if (!bound) throw Error('MISSING_IDENTITY');
    if (stamp(await file.stat({bigint:true}))!==stamp(stat) || stamp(await plainFile(path))!==stamp(stat))
      throw Error('CHANGED_LOG');
    return {...(weekly?{scope}:{}),child,rows,limited:!child && (limited || !!rest || skip)};
  } finally {await file.close();}
}

// Preserve actual observations, never synthesize 100% at the cycle boundary.
// Daily first/last values must match the local-day detail, including zones
// with non-integer UTC offsets. Keep recent readings and transition edges.
function points(map,result) {
  const list=[...map].filter(([,pct])=>pct!==null).sort((a,b)=>a[0]-b[0]);
  const format=([at,remainingPct])=>({at:iso(at),remainingPct});
  if (list.length<=cap.points) return list.map(format);
  result.limited=true;
  const edges=[],hours=[],changes=[],other=[];
  let previousDay;
  const localDay=t=>new Date(t).setHours(0,0,0,0);
  let day=localDay(list[0][0]);
  for (let i=0;i<list.length;i++) {
    const next=i+1<list.length?localDay(list[i+1][0]):undefined;
    if (i>=list.length-12 || day!==previousDay || day!==next) edges.push(i);
    else if (Math.floor(list[i][0]/hour)!==Math.floor(list[i+1][0]/hour)) hours.push(i);
    else if (list[i][1]!==list[i-1][1] || list[i][1]!==list[i+1][1]) changes.push(i);
    else other.push(i);
    previousDay=day;
    day=next;
  }
  const chosen=[];
  for (const items of [edges,hours,changes,other]) {
    const n=Math.min(items.length,cap.points-chosen.length);
    for (let i=0;i<n;i++) chosen.push(items[Math.round(i*(items.length-1)/Math.max(1,n-1))]);
  }
  return chosen.sort((a,b)=>a-b).map(i=>format(list[i]));
}

// Give each simultaneous read its own scratch space. Only overlap complete
// files that fit together. At the byte boundary, a child may stop after its
// header, so spend the actual bytes in order before admitting the next file.
async function* quotaEntries(logs,groups,signature,check,budget) {
  const buffers=[];
  async function read(item,index) {
    const {log,stat}=item;
    if (item.error || item.entry || item.limited) return item;
    try {
      check();
      if (stat.size>budget.left) return {...item,limited:true};
      const size=stat.size<=256*1024?256*1024:MiB+256*1024;
      if (!buffers[index] || buffers[index].length<size)
        buffers[index]=Buffer.allocUnsafe(size);
      item.entry=await readLog(log,stat,groups,check,budget,buffers[index]);
    } catch (error) {item.error=error;}
    return item;
  }
  for await (const batch of logBatches(logs.slice(0,cap.files),check)) {
    let bytes=0;
    for (const item of batch) {
      if (item.error) continue;
      if (item.stat.size>cap.file) {item.limited=true;continue;}
      item.key=digest(signature+'|'+item.log.path+'|'+stamp(item.stat));
      item.entry=cache.get(item.key);
      if (!item.entry) bytes+=Number(item.stat.size);
    }
    if (bytes<=budget.left && batch.length*cap.perFile<=budget.rows)
      yield* await Promise.all(batch.map(read));
    else for (const item of batch) yield await read(item,0);
  }
  if (logs.length>cap.files) throw stop;
}

export async function scanQuota({directory,windows,signal,now=Date.now()}={}) {
  signal?.throwIfAborted();
  if (typeof directory!=='string' || !isAbsolute(directory) || /^[\\/]{2}/.test(directory) ||
      directory.split(/[\\/]/).includes('..') || basename(directory)!=='sessions' ||
      !Number.isSafeInteger(now) || !Number.isFinite(+new Date(now))) throw Error('INVALID_QUOTA_DIRECTORY');
  const result={series:[],limited:false,files:0}, groups=select(windows,now,result);
  if (!groups.size) return result;
  const deadline=performance.now()+cap.ms, budget={left:cap.bytes,rows:cap.rows};
  function check() {
    signal?.throwIfAborted();
    if (performance.now()>=deadline) throw stop;
  }
  const signature=digest(JSON.stringify(result.series)), next=new Map(), started=epoch;
  const sets=result.series.map(()=>new Map());
  try {
    const logs=await discover(resolve(directory),now,check,result);
    for await (const {key,entry,error,limited} of quotaEntries(logs,groups,signature,check,budget)) {
      check();
      try {
        if (error) throw error;
        if (limited) {result.limited=true;continue;}
        if ((budget.rows-=entry.rows.length)<0) throw stop;
        next.set(key,entry);
        if (entry.child) continue;
        if (entry.limited) result.limited=true;
        result.files++;
        for (const [i,cycle,at,pct] of entry.rows) {
          if (at>now) continue;
          if(!sets[i].has(cycle))sets[i].set(cycle,new Map());
          const map=sets[i].get(cycle);
          if (map.has(at) && map.get(at)!==pct) {map.set(at,null);result.limited=true;}
          else map.set(at,pct);
        }
      } catch (error) {
        signal?.throwIfAborted();
        if (error===stop) throw error;
        result.limited=true;
      }
    }
  } catch (error) {
    signal?.throwIfAborted();
    if (error!==stop) throw Error('INVALID_QUOTA_DIRECTORY');
    result.limited=true;
  }
  signal?.throwIfAborted();
  if(started===epoch) cache=next;
  for (const [i,s] of result.series.entries()) {
    const current=Date.parse(s.resetsAt), periods=sets[i];
    s.points=points(periods.get(current)||[],result);
    const older=[...periods.keys()].filter(t=>t!==current).sort((a,b)=>b-a);
    if(older.length>3)result.limited=true;
    for (const [n,end] of older.slice(0,3).entries()) {
      const map=periods.get(end);
      for(const at of map.keys())if(at<older[n+1]){map.delete(at);result.limited=true;}
      const data=points(map,result);
      if (data.length) s.previous.push({resetsAt:iso(end),points:data});
    }
  }
  return result;
}
