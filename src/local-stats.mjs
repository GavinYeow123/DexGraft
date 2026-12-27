// Day labels are local calendar dates. Arithmetic on those labels uses UTC
// only to step between civil days, never to divide an elapsed time by 24 h.
const pad=n=>String(n).padStart(2,'0');
export function calendar(zone) {
  if (!zone) return at=>{
    const d=new Date(at);
    return String(d.getFullYear()).padStart(4,'0')+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
  };
  const fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
  return at=>fmt.format(new Date(at));
}
const day=calendar(), iso=d=>d.toISOString().slice(0,10);
const valid=x=>/^\d{4}-\d\d-\d\d$/.test(x) && x>='1000-01-01' && x<='9998-12-31' &&
  Number.isFinite(Date.parse(x)) && iso(new Date(x))===x;
export function periodOf(date,grain) {
  if (grain==='month') return date.slice(0,7)+'-01';
  if (grain==='week') {
    const d=new Date(date);
    d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
    return iso(d);
  }
  return date;
}
function shift(date,grain,step) {
  const d=new Date(date);
  if (grain==='month') d.setUTCMonth(d.getUTCMonth()+step);
  else d.setUTCDate(d.getUTCDate()+step*(grain==='week'?7:1));
  return iso(d);
}
function span(a,b,grain) {
  if (grain==='month') return 1+12*(+b.slice(0,4)-a.slice(0,4))+(+b.slice(5,7)-a.slice(5,7));
  return 1+(Date.parse(b)-Date.parse(a))/(86400000*(grain==='week'?7:1));
}
const plus=(a,b)=>a!=null && b!=null && Number.isSafeInteger(a+b)?a+b:null;
// Only the filtered grand total needs diagnostics. Group and period projections
// stay bounded, and all three levels share the same response inclusion rules.
function bucket(speed,compact) {
  return {count:0,input:0,output:0,reasoning:0,cached:0,nonCached:0,base:0,comparable:0,hitPct:null,
    compactions:compact?0:null,samples:speed?0:null,ms:0,speedOutput:0,rate:null,peak:null,model:null};
}
function add(g,r) {
  const u=r.usage;
  if (u) {
    g.count++;
    for (const k of ['input','output','reasoning']) g[k]=plus(g[k],u[k]);
    if ('total' in g) {
      g.total=plus(g.total,u.total);
      g.write=plus(g.write,u.write);
      if (!r.model) g.unknownModel++;
      if (!r.effort) g.unknownEffort++;
      if (u.cached==null) g.missing++;
      else if (u.input===0) g.zero++;
    }
    if (u.cached!=null && u.input>0) {
      g.comparable++;
      g.base=plus(g.base,u.input);
      g.cached=plus(g.cached,u.cached);
      g.nonCached=plus(g.nonCached,u.nonCached);
    }
  } else if (r.rate>0) {
    if (!g.samples) g.model=r.model;
    if (g.model!==r.model) g.model=null;
    g.samples++;
    g.ms=plus(g.ms,r.durationMs);
    g.speedOutput=plus(g.speedOutput,r.output);
    g.peak=Math.max(g.peak,r.rate);
  }
}
function done(g) {
  if (!g.count) {
    g.input=g.output=g.reasoning=null;
    if ('total' in g) g.total=g.write=null;
  }
  if (!g.comparable) g.cached=g.nonCached=g.base=null;
  if (g.base && g.cached!=null) g.hitPct=g.cached*100/g.base;
  // Only a sample count may combine model pools. The weighted numerator,
  // denominator, peak and rate must belong to one exact request model.
  if (g.model && g.ms && g.speedOutput!=null) g.rate=g.speedOutput*1000/g.ms;
  else g.speedOutput=g.ms=g.peak=null;
  return g;
}
export function matchesGroup(r,{model,effort,project}) {
  return (!model || (r.model??'?')===model) && (!effort || (r.effort??'?')===effort) &&
    (!project || (r.project??'unknown')===project);
}
// Statistics and charges must select exactly the same local-day response set.
// Options intentionally include allowed rows outside the current filters.
export const splitAgents=status=>status==='ready' || status==='partial';
export const groupKey=r=>JSON.stringify([r.model,r.effort]);
function rangeDay(at,{from,to}) {
  if (at==null) return null;
  const d=day(at);
  return !valid(d) || from && d<from || to && d>to ? null : d;
}
// Apply the temporary source only to usage records. Turn
// clocks and compression checkpoints remain owned by the selected ledger.
export function selectedDay(r,query,split,models,efforts,available) {
  if (r.conflict || !split && r.agent) return null;
  if (r.model) models?.add(r.model);
  if (r.effort) efforts?.add(r.effort);
  const date=matchesGroup(r,query)?rangeDay(r.at,query):null;
  if (date && r.usage) {
    if (available) available.roles|=r.agent?2:1;
    if (query.role && (query.role==='agent')!==!!r.agent) return null;
  }
  return date;
}
// Subtract only exclusions demonstrably outside the selection. Missing
// timestamps and legacy counts without dates remain uncertain in each range.
// Verified checkpoint retractions preserve ordinary response coverage.
export function responseGaps(a,inRange) {
  let {conflicts=0,excluded=0,unplaced=0}=a.insights;
  let checkpoints=0;
  for (const row of a.excludedAt||[]) {
    if (!inRange(row.at)) {
      excluded--;
      if (row.conflict) conflicts--;
    } else if (row.checkpoint) checkpoints++;
  }
  return {conflicts,excluded,unplaced,limited:!!(unplaced || conflicts || excluded>checkpoints)};
}

export function summarize(a,modules,params={},now=new Date()) {
  const grain=['day','week','month'].includes(params.grain)?params.grain:'day';
  const today=day(now);
  const source=['from','to','model','effort','project'];
  const query=Object.fromEntries(source.map(k=>[k,typeof params[k]==='string'?params[k]:'']));
  const agentStatus=['ready','partial','pending','off'].includes(a.agentStatus)?a.agentStatus:null;
  if (['main','agent'].includes(params.role)) query.role=params.role;
  const split=splitAgents(agentStatus),available={roles:0};
  const key=JSON.stringify([grain,today,query,agentStatus]);
  if (a.memo?.key===key && a.memo.source===a.responses) return a.memo.value;
  const {from,to,model,effort,project}=query;
  const invalid=!!(from && !valid(from) || to && !valid(to) || from && to && from>to ||
    !['','current','other','unknown'].includes(project) ||
    [model,effort].some(x=>x && x!=='?' && !/^[a-z][\w.-]{0,47}$/i.test(x)));
  const compact=modules.compaction && !model && !effort && !project;
  const speed=modules.speed;
  const create=()=>bucket(speed,compact);
  const models=new Set(),efforts=new Set(),groups=new Map(),periods=new Map();
  const total={...create(),total:0,write:0,missing:0,zero:0,unknownModel:0,unknownEffort:0};
  // The private owner keys live only in this map. The price projection uses
  // the same first-match order after filters, never a durable agent ID.
  const agents=new Map(),primary=bucket(false,false),descendants=bucket(false,false);
  const finishPart=g=>{
    const {count,input,output,reasoning,cached,nonCached,base,comparable,hitPct}=done(g);
    return {count,input,output,reasoning,cached,nonCached,base,comparable,hitPct,total:plus(input,output)};
  };
  let min=null,max=null;
  const recordDay=d=>{
    if (invalid || !d) return null;
    if (!min || min>d) min=d;
    if (!max || max<d) max=d;
    return d;
  };
  const period=d=>{
    const k=periodOf(d,grain);
    if (!periods.has(k)) periods.set(k,create());
    return periods.get(k);
  };
  const accept=r=>{
    const d=recordDay(selectedDay(r,query,split,models,efforts,available));
    if (!d) return;
    const k=groupKey(r);
    if (!groups.has(k)) groups.set(k,{...bucket(speed,false),effort:r.effort,groupModel:r.model});
    add(total,r); add(period(d),r); add(groups.get(k),r);
    if (split && r.usage) {
      if (!r.agent) add(primary,r);
      else {
        add(descendants,r);
        if (!agents.has(r.agent)) agents.set(r.agent,agents.size<256?bucket(false,false):null);
        const part=agents.get(r.agent);
        if (part) add(part,r);
      }
    }
  };
  for (const r of a.responses) accept(r);
  if (speed) for (const t of a.turns) if (!t.agent && t.rate>0) accept(t);
  if (compact) for (const at of a.installs) {
    const d=recordDay(rangeDay(at,query));
    if (d) { total.compactions++;period(d).compactions++; }
  }
  const start=from || min, end=to || max;
  const entries=[];
  let omitted=0;
  if (start && end && start<=end && !invalid && periods.size) {
    const lo=periodOf(start,grain),hi=periodOf(end,grain);
    omitted=Math.max(0,span(lo,hi,grain)-512);
    const current=periodOf(today,grain);
    for(let n=shift(lo,grain,omitted);n<=hi;n=shift(n,grain,1)){
      const g=periods.get(n);
      const partial=n===current || n<start || shift(n,grain,1)>shift(end,'day',1);
      const v=done(g||create());
      if (!g) v.count=v.samples=v.compactions=v.comparable=null;
      entries.push({...v,period:n,covered:!!g,partial});
    }
  }
  const breakdown=[...groups.values()].sort((l,r)=>r.count-l.count).slice(0,256)
    .map(g=>{const {groupModel,...v}=done(g);return {...v,model:groupModel};});
  const {unassigned}=a.insights;
  const {conflicts,excluded,unplaced,limited}=responseGaps(a,at=>rangeDay(at,query));
  const value={zone:Intl.DateTimeFormat().resolvedOptions().timeZone,today,grain,query,invalid,
    from:start,to:end,conflicts,excluded,unplaced,limited,unassigned:speed?unassigned:null,omitted,
    groupsOmitted:groups.size-breakdown.length,total:done(total),periods:entries,groups:breakdown,
    branch:a.branch,child:a.child,models:[...models].sort().slice(0,256),efforts:[...efforts].sort().slice(0,128),
    optionsOmitted:Math.max(0,models.size-256)+Math.max(0,efforts.size-128)};
  if (agentStatus) value.agentStatus=agentStatus;
  if (split) Object.assign(value,{...available,agentCount:agents.size,primary:finishPart(primary),
    descendants:finishPart(descendants),agents:[...agents.values()].slice(0,256).map(finishPart)});
  a.memo={key,source:a.responses,value};
  return value;
}

