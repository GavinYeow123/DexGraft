import {setImmediate as yieldTask} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {markRequestSignals} from './request-signals.mjs';
import {quote} from './cost.mjs';
import {overviewRange,requestDimensions,requestRows} from './overview.mjs';

// Keep a one-way lookup local to a single authorized view. Match the
// currently mounted native candidates again on every page, including hits.
const destinations=new WeakMap();
function localTargets(snapshot,links){
  const targets=new Map(),chats=destinations.get(snapshot);
  if (!chats || !Array.isArray(links)) return targets;
  for (const [i,id] of links.slice(0,64).entries()) {
    if (typeof id!=='string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) continue;
    const chat=chats.get(createHash('sha256').update(id.toLowerCase()).digest('hex'));
    if (chat) targets.set(chat,targets.has(chat)?null:i);
  }
  return targets;
}
const dimensions=['project','section'];
const modes=['chat','turn','row'];
const order=['time','input','rate','uncached','total','output','cost','count','reasoning','agentTotal'];
const evidence={
  route:r=>r.routeIndex!=null,server:r=>r.server && r.model && r.server!==r.model,
  configured:r=>r.configured && r.model && r.configured!==r.model,
  fingerprint:r=>!!r.fingerprint,unpriced:r=>r.usd==null
};
const validNumber=n=>Number.isSafeInteger(n) && n>=0;
function ranges(q,now) {
  if (q.period==='peak') {
    const spans=q.windows;
    if (Array.isArray(spans) && spans.length && spans.length<=2 && spans.every(w=>
        Number.isSafeInteger(w?.start) && Number.isSafeInteger(w.end) && w.start<w.end)) return spans;
  } else if (['today','7','30','all','custom'].includes(q.period)) {
    const range=overviewRange({period:q.period,from:q.from,to:q.to},now);
    if (range) return [range];
  }
  throw Error('INVALID_INTERVAL');
}
function validate(q) {
  if (q.timeline && (q.mode!=='row' || !q.chat || q.sort!=='time' || q.desc || q.flag) ||
      q.flag && ![1,2,4,8].includes(q.flag) || !modes.includes(q.mode) || !order.includes(q.sort) || typeof q.desc!=='boolean' ||
      ![12,25,50].includes(q.size) || !validNumber(q.page) || q.page>250000 ||
      q.role && !['main','agent'].includes(q.role) ||
      q.evidence && !Object.hasOwn(evidence,q.evidence) ||
      ['term','model','effort'].some(k=>q[k]!=null && (typeof q[k]!=='string'||q[k].length>100)) ||
      ['chat','turn'].some(k=>q[k]!=null && !validNumber(q[k]))) throw Error('INVALID_QUERY');
}
// Events are an alternate view of the matching responses. Never invent
// model latencies, or include synthetic markers in the usage or cost sums.
function timeline(items,r,windows) {
  function mark(event,ms) {
    if (!event || !Number.isSafeInteger(ms) || !windows.some(w=>ms>=w.start && ms<w.end)) return;
    const {chat,turn,agent,owner,unknown}=r;
    items.push({event,at:new Date(ms).toISOString(),chat,turn,agent,owner,unknown});
  }
  mark('start',r.started);
  if (r.checkpoints) for (const ms of r.checkpoints) mark('compact',ms);
  else mark('compact',r.compressedAt);
  items.push(r);
  mark(r.outcome,r.ended);
}
function totals(){
  return {count:0,agentCount:0,agentTotal:0,agentUSD:0,agentPriced:0,priced:0,
    cached:0,input:0,uncached:0,output:0,total:0,reasoning:0,usd:null};
}
function add(t,r){
  t.count++;
  t.input+=r.input;
  t.output+=r.output;
  t.total+=r.total;
  for(const k of ['cached','uncached','reasoning'])
    t[k]=t[k]==null || r[k]==null?null:t[k]+r[k];
  if (r.usd!=null) {t.priced++;t.usd=(t.usd??0)+r.usd;}
  if (r.agent) {
    t.agentCount++;
    t.agentTotal+=r.total;
    if (r.usd!=null) {t.agentPriced++;t.agentUSD+=r.usd;}
  }
}
function rank(sort,r) {
  if (sort==='time') return r.at;
  if (sort==='cost') return r.usd;
  if (sort==='rate') return r.input && r.cached!=null?r.cached/r.input:null;
  return r[sort];
}
function compare(sort,desc) {
  return (a,b)=>{
    const x=rank(sort,a),y=rank(sort,b);
    if (x==null || y==null) return Number(x==null)-Number(y==null);
    return (desc?-1:1)*(x<y?-1:x>y?1:0);
  };
}

// One immutable, memory-only projection for the visible view. Drop all raw
// response, owner, root and turn keys before retaining any of it for paging.
export async function requestSnapshot(req,source,book,includeAgents,previous,signal) {
  const device=req.scope==='device', now=Date.now();
  const {choices={},mapped,handle}=device?requestDimensions(source,previous):{};
  const all=device?source.responses:requestRows(source);
  const events=!device && Array.isArray(req.turns)?req.turns.slice(0,12):[];
  const facts=source.facts;
  const limited=device?source.limited:!!(facts?.bad || facts?.conflicts || facts?.unplaced ||
    facts?.timeline?.requests.length!==all.length);
  const chats=new Map(),owners=new Map(),turns=new Map(),rows=[];
  const models=new Set(),efforts=new Set(),usageEfforts=new Set(),filters=new Set();
  let hasAgents=false,turnCount=0,step=0;
  function ordinal(map,key) {
    if (!map.has(key)) map.set(key,map.size+1);
    return map.get(key);
  }
  for (const r of all) {
    if (++step%2048===0) {await yieldTask();signal?.throwIfAborted();}
    const atMs=Date.parse(r.at);
    if (r.agent && !includeAgents || !(atMs<=now)) continue;
    const chat=ordinal(chats,r.root),owner=ordinal(owners,r.owner);
    const native=device?r.turnNumber:r.turn;
    if (!turns.has(owner)) turns.set(owner,new Map());
    const local=turns.get(owner);
    if (!local.has(native||null)) local.set(native||null,++turnCount);
    // Missing IDs share a clearly marked unassigned bucket per owner.
    const turn=local.get(native||null);
    const i=events.indexOf(r.turn);
    const routeIndex=i>=0 && events.lastIndexOf(r.turn)===i?i:null;
    const {input,cached,output,reasoning,total}=r.usage;
    // Keep only the scalar needed for sorting. Recompute the component
    // breakdown for the visible page from this same local price book.
    const {usd}=quote([r],book);
    const row={at:r.at,atMs,flags:0,model:r.model,configured:r.configured,effort:r.effort,usageEffort:r.usageEffort,server:r.server,
      fingerprint:r.fingerprint,agent:!!r.agent,routeIndex,input,cached,output,reasoning,total,usd,write:r.usage.write,invalidWrite:r.invalidWrite,
      uncached:cached==null?null:input-cached,chat,turn,owner,unknown:!native,...mapped?.get(r.root)};
    if (r.gap) row.gap=true;
    if (r.compressedAt && (!source.cycle || r.compressedAt>=source.cycle.start)) {
      row.compressedAt=r.compressedAt;
      if (r.checkpoints) row.checkpoints=source.cycle?r.checkpoints.filter(t=>t>=source.cycle.start):r.checkpoints;
    }
    if (r.started && (!source.cycle || r.started>=source.cycle.start)) row.started=r.started;
    if (r.ended && r.ended<=now && (!source.cycle || r.ended<source.cycle.end)) {
      row.ended=r.ended;
      row.outcome=r.outcome;
    }
    rows.push(row);
    if (r.agent) hasAgents=true;
    models.add(r.model||'?');
    efforts.add(r.effort||'?');
    usageEfforts.add(r.usageEffort||'?');
    for (const k of Object.keys(evidence)) if (evidence[k](row)) filters.add(k);
  }
  await markRequestSignals(rows,signal);
  const menu={...choices,...(source.cycle?{cycle:source.cycle}:{}),models:[...models].sort(),efforts:[...efforts].sort(),usageEfforts:[...usageEfforts].sort(),filters:[...filters],hasAgents};
  const base={at:new Date(now).toISOString(),limited,skipped:source.skipped??0,total:rows.length,
    legacyCount:device && includeAgents?source.legacyCount:0,pricing:{fx:book.fx}};
  const snapshot={rows,menu,handle,base,now,book};
  if (device) destinations.set(snapshot,chats);
  return snapshot;
}

export async function analyzeRequests(snapshot,q,signal,links) {
  validate(q);
  const {menu,now,rows,base}=snapshot;
  const windows=menu.cycle?[menu.cycle]:ranges(q,now);
  const {mode,role,model,effort,sort,desc,size}=q;
  for(const kind of dimensions) {
    const id=q[kind+'Id'];
    if (id && (q[kind+'Snapshot']!==menu[kind+'Snapshot'] ||
        !menu[kind+'s']?.some(item=>item.id===id))) {
      return {...base,rows:[],analysis:{...menu,expired:true,mode,summary:totals(),length:0,page:0}};
    }
  }
  const term=q.term?.trim().toLowerCase(),test=q.evidence && evidence[q.evidence];
  const key=JSON.stringify([mode,windows,role,model,effort,sort,desc,term,q.evidence,q.chat,q.turn,q.projectId,q.sectionId,q.usage,q.flag,q.timeline]);
  if (snapshot.last?.key!==key) {
    const summary=totals(),groups=new Map(),items=[];
    const highlights={drops:0,surges:0},high=new Set(),frequent=new Set();
    let step=0;
    for (const r of rows) {
      if (++step%4096===0) {await yieldTask();signal?.throwIfAborted();}
      const at=r.atMs;
      const level=q.usage?r.usageEffort:r.effort;
      if (q.chat && q.chat!==r.chat || q.turn && q.turn!==r.turn ||
          q.projectId && q.projectId!==r.project || q.sectionId && q.sectionId!==r.section ||
          role && r.agent!==(role==='agent') || model && (r.model||'?')!==model ||
          effort && (level||'?')!==effort || test && !test(r) ||
          !windows.some(w=>at>=w.start && at<w.end) ||
          term && ![r.model,r.server,r.configured,r.fingerprint].some(s=>s?.toLowerCase().includes(term))) continue;
      // Count distinct flagged turns, independently of the selected chip.
      if (r.flags&1) highlights.drops++;
      if (r.flags&2) highlights.surges++;
      if (r.flags&4) high.add(r.turn);
      if (r.flags&8) frequent.add(r.turn);
      if (q.flag && !(r.flags&q.flag)) continue;
      add(summary,r);
      if (mode==='row') {
        if (q.timeline) timeline(items,r,windows);
        else items.push(r);
        continue;
      }
      const id=r[mode];
      let group=groups.get(id);
      if (!group) {
        group={...totals(),at:r.at,first:r.at,chat:r.chat,project:r.project,section:r.section,
          ...(mode==='turn'?{owner:r.owner,turn:r.turn,agent:r.agent,unknown:r.unknown}:{}),
          model:r.model,effort:level};
        groups.set(id,group);
        items.push(group);
      }
      if (r.at>group.at) group.at=r.at;
      if (r.at<group.first) group.first=r.at;
      if (group.model!==r.model) group.model=null;
      if (group.effort!==level) group.effort=null;
      if (r.flags) {
        group.flags=(group.flags||0)|r.flags;
        if (mode==='turn') for (const key of ['costRatio','totalRatio','countRatio'])
          if (r[key]) group[key]=r[key];
      }
      add(group,r);
    }
    items.sort(compare(sort,desc));
    signal?.throwIfAborted();
    snapshot.last={key,items,summary,highlights:{...highlights,high:high.size,frequent:frequent.size}};
  }
  const {items,summary,highlights}=snapshot.last,length=items.length;
  const page=Math.min(q.page,Math.max(0,Math.ceil(length/size)-1));
  const visible=items.slice(page*size,(page+1)*size);
  const pageRows=mode!=='row'?visible:visible.map(r=>{
    if (r.event) return r;
    const {inputUSD,readUSD,writeUSD,outputUSD,missingUsage,missingRate}=quote([
      {model:r.model,usage:r,invalidWrite:r.invalidWrite}
    ],snapshot.book);
    const cost=missingUsage?{missingUsage:true}:missingRate?{missingRate:true}:{inputUSD,readUSD,writeUSD,outputUSD};
    return {...r,cost};
  });
  const targets=localTargets(snapshot,links);
  const linked=pageRows.map(r=>targets.get(r.chat)!=null?{...r,link:targets.get(r.chat)}:r);
  return {...base,rows:linked,analysis:{...menu,highlights,timeline:q.timeline===true,efforts:q.usage?menu.usageEfforts:menu.efforts,mode,page,length,summary}};
}
