import http from 'node:http';
import { lstat, readFile } from 'node:fs/promises';
import {readAssets,renderLimits} from './render-assets.mjs';
export {readWidget,readAssets} from './render-assets.mjs';
import {defaults, choices, extensionFields, VERSION, PRODUCT_VERSION,uxKeys} from './settings.mjs';
import {checkedPrivacy,sectionLabel,samePrivacy} from './privacy.mjs';
import {MULTI_MODEL,isMultiModel} from './speed-labels.mjs';
import {agentLabel,agentState,partKeys} from './composition.mjs';

export const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export function appURL(value) {
  try {
    const u=new URL(value);
    if (u.protocol!=='app:' || u.hostname!=='-' || u.port || u.username || u.password || u.pathname!=='/index.html') return false;
    const route=(u.searchParams.get('initialRoute')||'')+' '+u.hash;
    return !/avatar-overlay|quick-chat|prewarm/i.test(route) && u.searchParams.getAll('initialRoute').length<=1;
  } catch { return false; }
}
export function socketURL(target,port) {
  const id=target?.id;
  if (!Number.isInteger(port) || port<1024 || port>65535 || !/^[0-9a-f]{16,64}$/i.test(id)) throw Error('ENDPOINT');
  const endpoint='ws://127.0.0.1:'+port+'/devtools/page/'+id;
  if (target.webSocketDebuggerUrl!==endpoint) throw Error('ENDPOINT');
  return endpoint;
}
function pageEndpoints(rows,port) {
  if (!Array.isArray(rows)) throw Error('TARGETS');
  const pages=rows.filter(t=>t?.type==='page' && appURL(t.url)).map(t=>socketURL(t,port));
  if (!pages.length) throw Error('NO_APP_PAGE');
  if (new Set(pages).size!==pages.length) throw Error('AMBIGUOUS_PAGE');
  return pages;
}
export function selectPage(rows,port,expected) {
  const pages=pageEndpoints(rows,port);
  if (expected!==undefined) {
    if (!pages.includes(expected)) throw Error('TARGET_CHANGED');
    return expected;
  }
  if (pages.length!==1) throw Error('AMBIGUOUS_PAGE');
  return pages[0];
}
// Probe only visibility in the same guarded world as the widget. No mounting,
// focus changes or session reads while resolving a multi-window launch.
export async function initialPage(rows,port,open=connect,beforeProbe) {
  const pages=pageEndpoints(rows,port);
  if (pages.length===1) return pages[0];
  // Bound concurrent loopback connections. Never infer focus from a subset.
  if (pages.length>16) throw Error('AMBIGUOUS_PAGE');
  await beforeProbe?.();
  const states=await Promise.all(pages.map(async endpoint=>{
    let socket;
    try {
      socket=await open(endpoint);
      const probe=new IsolatedWidget(socket);
      await probe.attach();
      return await probe.evaluate('document.hidden ? 0 : document.hasFocus() ? 2 : 1');
    } catch { return null; }
    finally { socket?.close(); }
  }));
  // A failed probe is not evidence that the other window is active.
  if (states.some(n=>![0,1,2].includes(n))) throw Error('AMBIGUOUS_PAGE');
  const best=Math.max(...states);
  if (!best || states.indexOf(best)!==states.lastIndexOf(best))
    throw Error('AMBIGUOUS_PAGE');
  return pages[states.indexOf(best)];
}
// No proxy, DNS, redirects, arbitrary hosts, target URLs or CDP data in log output.
export function listPages(port) {
  if (!Number.isInteger(port) || port<1024 || port>65535) throw Error('PORT');
  return new Promise((resolve,reject)=>{
    const req=http.get({hostname:'127.0.0.1',port,path:'/json/list',agent:false},res=>{
      if (res.statusCode!==200) { res.destroy(); reject(Error('HTTP')); return; }
      let size=0, chunks=[];
      res.on('data',data=>{
        size+=data.length;
        if (size>512*1024) { req.destroy(); reject(Error('SIZE')); return; }
        chunks.push(data);
      });
      res.on('error',()=>reject(Error('HTTP')));
      res.on('end',()=>{
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch { reject(Error('TARGETS')); }
      });
    });
    req.setTimeout(2200,()=>req.destroy());
    req.on('error',()=>reject(Error('HTTP')));
  });
}

export async function connect(url) {
  if (!/^ws:\/\/127\.0\.0\.1:\d+\/devtools\/page\/[a-f0-9]+$/i.test(url)) throw Error('ENDPOINT');
  const ws=new WebSocket(url);
  const waiting=new Map();
  let seq=0;
  function finish() {
    for (const entry of waiting.values()) entry.fail(Error('DISCONNECTED'));
    waiting.clear();
  }
  ws.addEventListener('close',finish);
  ws.addEventListener('error',finish);
  ws.addEventListener('message', e=>{
    if (typeof e.data!=='string' || e.data.length>1024*1024) return;
    let msg;
    try { msg=JSON.parse(e.data); } catch { return; }
    const slot=waiting.get(msg?.id);
    if (slot) {
      waiting.delete(msg.id);
      if (msg.error || msg.result?.exceptionDetails) slot.fail(Error('CDP_COMMAND'));
      else slot.done(msg.result);
    }
  });
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{ws.close(); reject(Error('CONNECT_TIMEOUT'));},3500);
    ws.addEventListener('open',()=>{clearTimeout(timer); resolve();},{once:true});
    ws.addEventListener('error',()=>{clearTimeout(timer);reject(Error('CONNECT'));},{once:true});
  });
  return {
    get open(){return ws.readyState===WebSocket.OPEN;},
    get endpoint(){return url;},
    boundedCommands:true,slowReceipts:true,
    close(){ws.close();},
    async send(method,params={},maxBytes,onSlow) {
      if (ws.readyState!==WebSocket.OPEN) throw Error('DISCONNECTED');
      const id=++seq;
      const message=encodeCommand(id,method,params,maxBytes);
      return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{
          if (!onSlow) {waiting.delete(id);reject(Error('COMMAND_TIMEOUT'));return;}
          // Keep this exact receipt while the mounted monitor probes the page.
          // Never retransmit an action whose side effects are unknown.
          const receipt=new Promise(done=>waiting.set(id,{
            done:value=>done({value}),fail:error=>done({error})
          }));
          Promise.resolve().then(()=>onSlow(receipt)).finally(()=>waiting.delete(id)).then(resolve,reject);
        },4000);
        waiting.set(id,{done:r=>{clearTimeout(timer);resolve(r);},fail:e=>{clearTimeout(timer);reject(e);}});
        ws.send(message);
      });
    }
  };
}

const api='globalThis.__codexPowertoolsStage1';
const asset=name=>readFile(new URL('./'+name,import.meta.url),'utf8');
// Companion assets retain their separate image and player budgets.
async function readGroup(names,limit) {
  const parts=await Promise.all(names.map(asset));
  if (parts.reduce((total,s)=>total+s.length,0)>limit) throw Error('WIDGET_SIZE');
  if (parts.some(s=>!s.trim())) throw Error('WIDGET_ASSETS');
  return parts;
}
export function encodeCommand(id,method,params,maxBytes) {
  const message=JSON.stringify({id,method,params});
  if (maxBytes!==undefined && Buffer.byteLength(message)>maxBytes) throw Error('WIDGET_TRANSFER');
  return message;
}

// Do not spread local facts into the isolated world. Only approved scalar
// columns and bounded projections pass, even if the ledger grows new fields.
const take=(object,names)=>Object.fromEntries(names.split(' ').map(k=>{
    const v=object?.[k];
    return [k,typeof v==='boolean' || Number.isFinite(v) || typeof v==='string' && v.length<=64?v:null];
  }));
const amounts=(obj,keys)=>Object.fromEntries(keys.split(' ').map(k=>[k,
  Number.isFinite(obj?.[k]) && obj[k]>=0?obj[k]:null]));
const list=v=>Array.isArray(v)?v:[];
const stamp=v=>typeof v==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(v) &&
  Number.isFinite(Date.parse(v))?v:null;
const slug=v=>typeof v==='string' && /^[a-z][a-z0-9._-]{0,47}$/i.test(v) &&
  !/(?:^|[_.-])(?:acct|account|org|user|session|sk|key|token)(?:[_.-]|$)|[a-f0-9]{16}|[0-9]{8}|^[a-f0-9]{8}-[a-f0-9]{4}-/i.test(v)?v:null;
// This boundary also accepts older reports. Never forward the project hash,
// caller-provided names outside the display alphabet or unbounded identifiers.
function displayProject(name) {
  return typeof name==='string' && /^[a-zA-Z0-9\u3400-\u9fff ._-]{1,40}$/.test(name) &&
    /[a-zA-Z0-9\u3400-\u9fff]/.test(name) && name.trim()===name &&
    !/^(?:windows|system32|syswow64|programdata|program files|appdata|root|home|tmp|var|etc|bin|usr|sys|boot|dev|proc)$/i.test(name) &&
    !/acct|account|org|user|session|sk|key|token|[a-f\d]{16}|\d{8}|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}/i.test(name)?name:null;
}
const speedModel=v=>isMultiModel(v)?MULTI_MODEL:slug(v);
const quotaKey=g=>({id:slug(g?.id),plan:slug(g?.plan)});
const quotaWindow=w=>({name:slug(w?.name),minutes:Number.isSafeInteger(w?.minutes)&&w.minutes>0?w.minutes:null,
  resetsAt:stamp(w?.resetsAt)});
function projectWindows(groups,online=false) {
  const result=[];
  for (const g of list(groups).slice(0,32)) {
    const windows=[];
    for (const w of list(g?.windows).slice(0,32)) {
      const item={...quotaWindow(w),...amounts(w,'remainingPct usedPct')};
      if (!item.name || item.usedPct===null || item.remainingPct===null || item.remainingPct>100) continue;
      // Only local reports may carry a trend. Keep timestamps paired with percentages.
      const history=list(w.history).slice(-320),observed=list(w.observed).slice(-320);
      if (!online && history.length && history.every(n=>Number.isFinite(n)&&n>=0)) {
        item.history=history;
        if (w.historyLimited===true || w.history.length>320)item.historyLimited=true;
        if (w.observed?.length===w.history.length && observed.length===history.length && observed.every(stamp)) item.observed=observed;
      }
      windows.push(item);
    }
    if (windows.length) result.push({...quotaKey(g),at:stamp(g.at),windows,...(g.blocked===true?{blocked:true}:{})});
  }
  return result;
}
function projectReview(r) {
  const {generation,scan,seq}=r;
  if (![generation,scan,seq].every(v=>Number.isSafeInteger(v) && v>0)) return null;
  const head={kind:'review',generation,scan,seq};
  if (r.progress) {
    const {stage,done,total,reused,seconds}=r.progress;
    if (!['account','discover','scan','group'].includes(stage) ||
        ![done,total,reused,seconds].every(n=>Number.isSafeInteger(n) && n>=0 && n<=65536) ||
        done>total || reused>done) return null;
    return {...head,progress:{stage,done,total,reused,seconds}};
  }
  if (r.error) return {...head,error:['account','scope'].includes(r.error)?r.error:'read'};
  if (!Array.isArray(r.rows) || r.rows.length>128 || !r.info) return null;
  const metric=x=>x?amounts(x,'at used count input cached output reasoning total child chats agents days usd priced missing long'):null;
  const series=a=>list(a).slice(0,256).filter(p=>Array.isArray(p) && Number.isSafeInteger(p[0]) &&
    p[0]>0 && Number.isFinite(p[1]) && p[1]>=0 && p[1]<=100).map(([at,v,gap])=>[at,v,gap===true]);
  const cause=v=>['scheduled','plan','tiboMatch','officialMatch','cardCandidate','early',
    'unknown','auto','official','card','tibo','other'].includes(v)?v:'unknown';
  const rows=r.rows.map(c=>({...amounts(c,'start end reset first last initial used samples'),
    timeMask:!c.sparse && Number.isInteger(c.timeMask) && c.timeMask>=0 && c.timeMask<=7?c.timeMask:0,
    plan:slug(c.plan),label:cause(c.label),cause:cause(c.cause),sparse:c.sparse===true,open:c.open===true,
    all:metric(c.all),match:metric(c.match)}));
  const detail={series:series(r.detail?.series)};
  function numbered(raw,verify) {
    const m=typeof raw==='string' && /^(#\d{1,6})(?: (.{1,64}))?$/u.exec(raw);
    const label=m && verify?.(m[2]);
    return m?m[1]+(label?' '+label:''):null;
  }
  for (const key of ['projects','sections','threads','efforts','models']) {
    detail[key]=list(r.detail?.[key]).slice(0,10).map(x=>{
      if (key==='threads') return {name:numbered(x.name),project:numbered(x.project,displayProject),
        ...amounts(x,'first last'),...metric(x)};
      const name=['efforts','models'].includes(key)?slug(x.name):
        numbered(x.name,key==='projects'?displayProject:sectionLabel);
      return {name,...metric(x)};
    });
  }
  const i=r.info;
  return {...head,rows,detail,windows:projectWindows(r.windows),other:series(r.other),...amounts(r,'left right'),
    mode:['all','h12','h24','h48','p10','p50','p80'].includes(r.mode)?r.mode:'all',
    cached:r.cached===true,failed:r.failed===true,readOnly:r.readOnly===true,
    info:{...amounts(i,'now excluded skipped partial unplaced omitted fx files reused'),conflict:i.conflict===true,
      limited:i.limited===true,includeAgents:i.includeAgents===true,
      date:typeof i.date==='string' && /^\d{4}-\d\d-\d\d$/.test(i.date)?i.date:null}};
}
function projectQuota(report) {
  if (report?.kind==='review') return projectReview(report);
  if (report?.kind==='online') {
    const {manual,error}=report;
    if (!Number.isSafeInteger(manual) || manual<1) return null;
    const groups=error?[]:projectWindows(report.groups,true);
    const known=['QUOTA_CLI','QUOTA_TIMEOUT','QUOTA_CANCELLED','QUOTA_PROTOCOL','QUOTA_EMPTY','QUOTA_BUSY'];
    if (!groups.length) return {kind:'online',manual,error:known.includes(error)?error:'QUOTA_UNAVAILABLE'};
    const clean={kind:'online',manual,groups};
    const {availableCount,expiresAt}=report.resetCredits??{};
    const now=Date.now(),at=Date.parse(groups[0].at);
    if (Number.isSafeInteger(availableCount) && availableCount>0 && at<=now+60000 && now-at<600000 &&
        groups.every(g=>g.at===groups[0].at)) {
      clean.resetCredits={availableCount};
      const expiry=Date.parse(stamp(expiresAt));
      if (expiry>Math.max(at,now) && new Date(expiry).toISOString()===expiresAt)
        clean.resetCredits.expiresAt=expiresAt;
      else if (expiresAt===undefined && report.resetCredits.noExpiry===true)
        clean.resetCredits.noExpiry=true;
    }
    return clean;
  }
  if (report?.kind!=='local') return null;
  const {data}=report;
  if (report.error || !Array.isArray(data?.series)) return {kind:'local',error:'QUOTA_HISTORY'};
  // Match scanQuota's limits on windows, previous cycles and observations.
  const points=s=>list(s?.points).slice(-320).map(p=>({at:stamp(p?.at),...amounts(p,'remainingPct')}))
    .filter(p=>p.at && p.remainingPct!==null && p.remainingPct<=100);
  const series=data.series.slice(0,8).map(s=>({...quotaKey(s),...quotaWindow(s),points:points(s),
    previous:list(s?.previous).slice(0,3).map(c=>({resetsAt:stamp(c?.resetsAt),points:points(c)}))}));
  return {kind:'local',data:{...amounts(data,'files'),limited:data.limited===true||data.series.length>8,series}};
}
const counter=n=>Number.isSafeInteger(n) && n>=0?n:null;
function contextParts(source,total) {
  if (!source || !(counter(total)>0)) return;
  const parts={};
  let sum=0;
  for (const k of partKeys) {
    const n=counter(source[k]??0);
    if (n==null) return;
    parts[k]=n;
    sum+=n;
  }
  if (sum===total) return parts;
}
// Omit an invalid series rather than connecting the samples on either side.
function contextPoints(history,compaction) {
  const points=[];
  let prior;
  for (const row of list(history).slice(-12)) {
    const at=stamp(row?.at),tokens=counter(row?.tokens),capacity=counter(row?.capacity);
    if (!at || !tokens || !capacity || prior && Date.parse(at)<Date.parse(prior.at)) return;
    const point={at,tokens,capacity};
    if (prior && row.break) point.break=(['model','capacity','basis'].includes(row.break) ||
      compaction && row.break==='compact')?row.break:'gap';
    else if (prior && prior.capacity!==capacity) point.break='capacity';
    points.push(point);
    prior=point;
  }
  if (points.length>1) return points;
}
// The selected date reuses the parent report's validated ordinals. Never
// project another set of names, keys, response identifiers or price bands.
function distributionSlice(r) {
  return {model:slug(r?.model),effort:slug(r?.effort),...amounts(r,'count input cached base output total'),
    activeCount:counter(r?.activeCount),activeModel:counter(r?.activeModel),
    activeEffort:counter(r?.activeEffort),activePair:counter(r?.activePair),
    ...(r?.cost?{cost:amounts(r.cost,'count priced pricedTokens usd cacheDeltaUSD')}:{})};
}
function selectedBreakdown(data,start,end) {
  const day=data?.day;
  if (!Array.isArray(data?.rows) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start>=end ||
      typeof day!=='string' || !/^[1-9]\d{3}-\d\d-\d\d$/.test(day)) return;
  const first=new Date(day+'T00:00:00');
  if (!Number.isFinite(+first) || first.getDate()!==Number(day.slice(-2)) ||
      +first>=end || first.setHours(24,0,0,0)<=start) return;
  return {day,activeCount:counter(data.activeCount),limited:data.limited===true || data.rows.length>1500,
    rows:data.rows.slice(0,1500).map(r=>({day,agent:r?.agent===true,...distributionSlice(r)}))};
}
const cost=(c,includeDelta=false)=>c?{
  ...amounts(c,'count priced usd inputUSD readUSD writeUSD outputUSD long assumed missingUsage missingRate'),
  ...(includeDelta?{...amounts(c,'cacheDeltaUSD'),pricedTokens:counter(c.pricedTokens)}:{})
}:null;
// Older reports have only a USD total. Never fill an unknown split with zeroes.
function requestTotals(r) {
  const t=amounts(r,'count input output total cached uncached reasoning priced usd agentCount agentTotal agentUSD agentPriced');
  return t;
}
function analysisPage(data) {
  if (!['row','chat','turn'].includes(data?.mode)) return;
  const page={mode:data.mode,timeline:data.mode==='row' && data.timeline===true,
    highlights:amounts(data.highlights,'high frequent drops surges'),projectLimited:data.projectLimited===true,sectionLimited:data.sectionLimited===true,
    expired:data.expired===true,hasAgents:data.hasAgents===true,
    length:counter(data.length),page:counter(data.page),summary:requestTotals(data.summary),
    filters:list(data.filters).filter(k=>['route','server','configured','fingerprint','unpriced'].includes(k)).slice(0,5)};
  const c=data.cycle;
  if (counter(c?.start) && counter(c.end) && c.start<c.end && c.end<=Date.now()+5000) {
    const percent=n=>Number.isFinite(n) && n>=0 && n<=100?n:null;
    page.cycle={start:c.start,end:c.end,first:counter(c.first),last:counter(c.last),initial:percent(c.initial),used:percent(c.used),sparse:c.sparse===true};
  }
  for (const key of ['models','efforts']) page[key]=list(data[key]).slice(0,128)
    .map(x=>x==='?'?x:slug(x)).filter(Boolean);
  for (const key of ['project','section']) {
    const section=key==='section';
    const valid=section?/^s(?:[0-9]|[1-5][0-9]|6[0-4])$/:/^p(?:[1-9]|[1-5][0-9]|6[0-4])$/;
    page[key+'Snapshot']=counter(data[key+'Snapshot']);
    page[key+'s']=list(data[key+'s']).slice(0,64).filter(x=>typeof x?.id==='string' && valid.test(x.id))
      .map(x=>({id:x.id,label:section?x.id==='s0'?null:sectionLabel(x.label):displayProject(x.label)}));
  }
  return page;
}
function requestPrice(r) {
  const price=amounts(r,'usd'), c=r.cost;
  if (!c) return price;
  if (price.usd===null) {
    if (c.missingUsage===true && !c.missingRate) price.cost={missingUsage:true};
    if (c.missingRate===true && !c.missingUsage) price.cost={missingRate:true};
  } else {
    const parts=amounts(c,'inputUSD readUSD writeUSD outputUSD');
    const values=Object.values(parts);
    if (!values.includes(null) && values.reduce((a,b)=>a+b)===price.usd) price.cost=parts;
  }
  return price;
}
function pricing(p,table=false) {
  const source=v=>['live','cache','builtin'].includes(v)?v:null;
  const date=v=>typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v)?v:null;
  const info={...amounts(p,'fx threshold'),date:date(p.date),fxDate:date(p.fxDate),
    source:source(p.source),fxSource:source(p.fxSource),pending:p.pending===true,
    priceError:p.priceError===true,fxError:p.fxError===true};
  const tier=v=>v?amounts(v,'input cached write output'):null;
  if (table) {
    const issue=v=>typeof v==='string' && /^(HTTP_[3-5]\d\d|TIMEOUT|DNS|CONNECT|PROXY|TLS|LIMIT|FORMAT|NETWORK)$/.test(v)?v:null;
    const time=v=>Number.isSafeInteger(v) && v>0 && v<=Date.now()+5000?v:null;
    Object.assign(info,{priceIssue:issue(p.priceIssue),fxIssue:issue(p.fxIssue),
      priceAt:time(p.priceAt),fxAt:time(p.fxAt),retryAt:time(p.retryAt)});
    const rates=rows=>list(rows).slice(0,256).filter(r=>slug(r?.model) && r.short)
      .map(r=>({model:r.model,short:tier(r.short),long:tier(r.long),
        ...(date(r.builtin)?{builtin:r.builtin}:{}),...(r.shortOnly===true?{shortOnly:true}:{})}));
    info.rates=rates(p.rates);
    if (p.catalog) info.catalog=rates(p.catalog);
  }
  else {
    if (p.detail) {
      info.detail=cost(p.detail,true);
      // Keep identical slices and null placeholders to preserve the row-to-quote mapping.
      const subtotal=v=>v?amounts(v,'count priced usd'):null;
      if (Array.isArray(p.detailPeriods)) info.detailPeriods=p.detailPeriods.slice(-512).map(subtotal);
      if (Array.isArray(p.detailIntraday)) info.detailIntraday=p.detailIntraday.slice(0,128).map(subtotal);
      if (Array.isArray(p.detailGroups)) info.detailGroups=p.detailGroups.slice(0,256).map(subtotal);
    }
    if (p.detailPrimary && p.detailDescendants && Array.isArray(p.detailAgents)) {
      info.detailPrimary=cost(p.detailPrimary);
      info.detailDescendants=cost(p.detailDescendants);
      info.detailAgents=p.detailAgents.slice(0,256).map(v=>cost(v));
    }
    if (p.cost && ['last','thread','turn'].includes(p.scope))
      Object.assign(info,{scope:p.scope,cost:cost(p.cost),partial:p.partial===true});
  }
  return info;
}
function projectInsights(d,latest,timing) {
  const h=d.history;
  const p=h.prior;
  const positive=v=>Number.isFinite(v) && v>0;
  const turn=h.basis==='turn' && Number.isSafeInteger(h.count) && h.count>0;
  const compare=turn && timing?.status==='completed' && !h.crossEffort && slug(h.effort) &&
    latest?.model && latest.model===h.model && latest.at && latest.at===h.to &&
    Number.isSafeInteger(p?.count) && p.count>=3 && p.count<h.count && positive(p.rate) && positive(p.median);
  return {...take(d,'unassigned conflicts unplaced excluded'),
    history:{effort:slug(h.effort),crossEffort:h.crossEffort===true,...take(h,'model basis count excluded short outliers output durationMs rate peak from to'),
      ...(turn && positive(h.median)?{median:h.median}:{}),
      ...(compare?{prior:amounts(p,'count rate median')}:{}),
      points:h.points.slice(-24).map(p=>take(p,'at rate'))}};
}
function projectReply(turn) {
  const r=turn?.reply;
  if (!Number.isSafeInteger(r?.output) || r.output<20 || !Number.isSafeInteger(r.durationMs) ||
      r.durationMs<500 || !Number.isSafeInteger(turn.output) || r.output>turn.output ||
      !Number.isSafeInteger(turn.durationMs) || r.durationMs>turn.durationMs ||
      r.output>=500 && r.durationMs<1500 && r.durationMs/turn.durationMs<.06 ||
      r.rate!==r.output*1000/r.durationMs) return;
  return amounts(r,'output durationMs rate');
}
function projectStats(s,settings) {
  const common='count input cached nonCached output reasoning base comparable hitPct model';
  const sample=g=>({...take(g,common),usageModel:slug(g?.usageModel),
    ...take(settings.speed?g:null,'samples rate peak ms speedOutput'),
    ...take(settings.compaction?g:null,'compactions')});
  const list=(a,n)=>a.filter(x=>typeof x==='string' && x.length<=48).slice(0,n);
  const split=g=>amounts(g,'count input cached nonCached output reasoning base comparable hitPct total');
  const period=p=>({...sample(p),...take(p,'partial covered current'),...amounts(p,'agentCount start end'),
    period:typeof p?.period==='string' && /^(?:\d{4}-\d\d-\d\d|\d\d:\d\d)$/.test(p.period)?p.period:null});
  const intraday=s.grain==='day' && ['quarter','hour'].includes(s.intraday?.grain) &&
    /^\d{4}-\d\d-\d\d$/.test(s.intraday.day) && Array.isArray(s.intraday.periods)?{
      intraday:{day:s.intraday.day,grain:s.intraday.grain,periods:s.intraday.periods.slice(0,128).map(period)}
    }:{};
  const agents=['pending','partial','ready','off'].includes(s.agentStatus)?{
    agentStatus:s.agentStatus,...amounts(s,'agentCount roles'),primary:split(s.primary),descendants:split(s.descendants),
    agents:(s.agents||[]).slice(0,256).map(split)
  }:{};
  return {...agents,...take(s,'zone today grain invalid from to conflicts excluded unplaced limited omitted groupsOmitted optionsOmitted branch child'),
    ...amounts(settings.speed?s:null,'unassigned'),query:{...take(s.query,'from to model effort project'),
      ...(['quarter','hour'].includes(s.query?.slot)?{slot:s.query.slot}:{}),
      ...(['main','agent'].includes(s.query?.role)?{role:s.query.role}:{})},
    models:list(s.models,256),efforts:list(s.efforts,128),
    total:{...sample(s.total),...take(s.total,'total write missing zero unknownModel unknownEffort')},
    ...intraday,periods:s.periods.slice(-512).map(period),
    groups:s.groups.slice(0,256).map(g=>({...sample(g),...take(g,'effort')}))};
}
function projectModels(data,speed) {
  const usage=u=>u?take(u,'input cached nonCached output reasoning total write hitPct'):null;
  const sample=s=>s?{
    ...take(s,'at model effort settingAt settingModel settingEffort source quality mixed'),
    ...(speed && Number.isFinite(s.turnRate) && s.turnRate>0?{turnRate:s.turnRate}:{}),
    usage:usage(s.usage),turn:usage(s.turn),thread:usage(s.thread),
    context:s.context?take(s.context,'at tokens capacity quality'):null
  }:null;
  return {
    ...take(data,'branch child responses conflicts unplaced excluded changeCount settingCount'),
    changes:data.changes.slice(-32).map(c=>({
      ...take(c,'kind at intervalMs sameTurn compact gap capacity basis contextDelta'),delta:usage(c.delta),
      before:sample(c.before),after:sample(c.after)
    })),
    settings:data.settings.slice(-32).map(r=>take(r,'at model effort source scoped kind observedAt'))
  };
}

// Release bodies are untrusted Markdown. Pass only the selected section and
// plain link captions to the renderer, never GitHub's targets or HTML nodes.
export function releaseNotes(raw,language) {
  if(typeof raw!=='string')return '';
  const clean=raw.slice(0,6000).replace(/[\x00-\x08\x0b-\x1f\x7f\u202A-\u202E\u2066-\u2069]/g,'');
  const heading=/^#{1,3}[ \t]+English[ \t]*\r?$/im.exec(clean);
  const section=heading?(language==='en'?clean.slice(heading.index+heading[0].length):clean.slice(0,heading.index)):'';
  // The published download appendix becomes a list of dead captions here.
  return (section.trim()||clean)
    .replace(/^#[ \t]+DexGraft[ \t]+v\d+\.\d+\.\d+[\w.+-]*(?:[ \t]+[^\n]*)?(?:\n+|$)/i,'')
    .replace(/^##[ \t]+中文[ \t]*(?:\n+|$)/,'')
    .split(/^## 下载 · Downloads[ \t]*\r?$/im,1)[0]
    .replace(/\nDexGraft [\w.+-]+ · Adapter [\w.+-]+ · Native [\w.+-]+\s*$/i,'')
    .replace(/!?\[([^\]\r\n]{1,256})\]\([^\r\n)]*(?:\)|$)/gm,'$1')
    .replace(/https?:\/\/[^\s<>"']+/gi,'').trim();
}

// These assets are separate from the startup widget and share neither its
// budget nor a global name. Reconstruct the reviewed S05 script only on demand.
export async function companionPlate(name) {
  const {deliveryPlates,readPlateModule}=await import('./keke-assets.mjs');
  if (!deliveryPlates.includes(name)) throw Error('KEKE_ASSETS');
  const [raw]=await readGroup(['keke-'+name+'.mjs'],2400000);
  return readPlateModule(name,Buffer.from(raw)).toString('base64');
}
export async function companionSource({deferPlates=false}={}) {
  const {deliveryPlates,originalPlates,extraPlate}=await import('./keke-assets.mjs');
  const [player,host]=await readGroup(['keke-player.mjs','keke-host.mjs'],240*1024);
  const names=deferPlates?['art','skin']:['art','skin','success','failure','ext'];
  const plates=await readGroup(names.map(n=>'keke-'+n+'.mjs'),deferPlates?3400000:6400000);
  let code=player;
  for (const [i,name] of names.entries()) {
    const data=/^export default "(UklGR[A-Za-z0-9+/=]+)";\s*$/.exec(plates[i]);
    const slot='__KEKE_'+name+'__';
    if (!data || code.split(slot).length!==2) throw Error('KEKE_ASSETS');
    code=code.replace(slot,()=>data[1]);
  }
  if (deferPlates) {
    for (const name of originalPlates) {
      const slot='__KEKE_'+name+'__';
      if (code.split(slot).length!==2) throw Error('KEKE_ASSETS');
      code=code.replace(slot,'');
    }
  }
  const fn=s=>s.slice(s.indexOf('export default function')+'export default '.length);
  // A legacy adapter update has no extra images. Never repeatedly request
  // a missing file or load the image contents during composer bootstrap.
  const extras=(await Promise.all(deliveryPlates.filter(extraPlate).map(async name=>{
    const file=new URL('./keke-'+name+'.mjs',import.meta.url);
    const st=await lstat(file).catch(()=>null);
    return st?.isFile()&&st.nlink===1&&st.size>0&&st.size<=2400000?name:null;
  }))).filter(Boolean);
  return '(()=>{const kit=('+fn(code)+')({extraPlates:'+JSON.stringify(extras)+'});const run=env=>('+fn(host)+
    ')(kit,env);run.hydrate=kit.hydrate;run.plates=kit.availablePlates;return run;})()';
}

export class IsolatedWidget {
  constructor(connection,config={settings:defaults}) {
    this.cdp=connection;
    this.config=config;
    this.generation=0;
  }
  async mainDocument() {
    const {frameTree}=await this.cdp.send('Page.getFrameTree');
    const frame=frameTree?.frame;
    if (!appURL(frame?.url) || frame.parentId || !frame.id || !frame.loaderId) throw Error('FRAME');
    return {id:frame.id,loader:frame.loaderId};
  }
  async attach(expected) {
    const frame=await this.mainDocument();
    if (expected && (frame.id!==expected.id || frame.loader!==expected.loader)) throw Error('FRAME_CHANGED');
    const world=await this.cdp.send('Page.createIsolatedWorld',{
      frameId:frame.id,worldName:'codex-powertools-poc-v1'
    });
    if (!Number.isInteger(world.executionContextId)) throw Error('WORLD');
    this.context=world.executionContextId;
    this.guard='('+appURL.toString()+')(location.href) && self === top';
    if (await this.evaluate('true')!==true) throw Error('FRAME');
    this.document=frame;
  }
  // A navigation destroys the isolated world. Only a different document
  // in the original top frame on this still-verified socket may be mounted.
  // Returning normally (remove/safe) or losing the socket never restarts.
  async watchDocuments(watch,verify,readConfig,stopped,record) {
    let attempts=[];
    for(;;) {
      try {
        this.#monitor={verify,stopped,record};
        try {return await watch();} finally {this.#monitor=null;}
      }
      catch(error) {
        if(error?.message==='STOPPED' && stopped())return;
        if(!['CDP_COMMAND','WIDGET_GONE'].includes(error?.message) ||
           !this.document || !this.cdp.open || stopped()) throw error;
        const now=performance.now();
        attempts=attempts.filter(t=>now-t<60000);
        if(attempts.length>=3) throw error;
        const prior=this.document;
        const next=await this.mainDocument();
        if(next.id!==prior.id || next.loader===prior.loader) throw error;
        attempts.push(now);
        await verify();
        if(stopped())return;
        await this.attach(next);
        const assets=await readAssets();
        const current=await this.mainDocument();
        if(current.id!==next.id || current.loader!==next.loader)throw Error('FRAME_CHANGED');
        if(stopped())return;
        this.config=await readConfig(this.config);
        if(stopped())return;
        // A lost socket during config I/O must reach desktopExited, not
        // masquerade as an explicit removal or safe-mode request.
        if(!this.cdp.open)throw Error('DISCONNECTED');
        if(!await this.mount(assets))return;
      }
    }
  }
  #monitor;
  async #recoverCommand(monitor,receipt,heartbeat,params) {
    const {verify,stopped,record}=monitor;
    const prior=this.document,generation=this.generation,context=this.context;
    let attempts=0,finished=false,timer;
    const started=performance.now();
    const check=()=>{
      if (finished || stopped() || this.#monitor!==monitor) throw Error('STOPPED');
      if (!this.cdp.open) throw Error('DISCONNECTED');
      if (this.document!==prior || context!==this.context || generation!==this.generation) throw Error('FRAME_CHANGED');
      if (performance.now()-started>=15000) throw Error('COMMAND_TIMEOUT');
    };
    const probe=async()=>{
      for (const pause of [0,400,1200,2000]) {
        if (pause) await delay(pause);
        check();
        attempts++;
        let frame;
        try {frame=await this.mainDocument();}
        catch (error) {
          if (error.message==='COMMAND_TIMEOUT') continue;
          throw error;
        }
        check();
        if (frame.id!==prior.id) throw Error('FRAME_CHANGED');
        // A navigation must go through the normal, rate-limited reload path.
        if (frame.loader!==prior.loader) throw Error('CDP_COMMAND');
        await verify();
        check();
        if (heartbeat) {
          // A stale pulse could authorize reads for a previously visible session.
          // Sample current permissions, pending removal and tickets instead.
          let fresh;
          try {fresh=await this.cdp.send('Runtime.evaluate',params);}
          catch(error) {
            if(error.message==='COMMAND_TIMEOUT')continue;
            throw error;
          }
          check();
          const state=fresh?.result?.value;
          if (!state?.alive) throw Error('WIDGET_GONE');
          if (state.generation!==generation) throw Error('FRAME_CHANGED');
          return fresh;
        }
        const result=await receipt;
        check();
        if (result.error) throw result.error;
        // A reply can arrive after navigation, even if the first probe passed.
        const current=await this.mainDocument();
        check();
        if (current.id!==prior.id) throw Error('FRAME_CHANGED');
        if (current.loader!==prior.loader) throw Error('CDP_COMMAND');
        return result.value;
      }
      throw Error('COMMAND_TIMEOUT');
    };
    let outcome='failed';
    try {
      const limit=new Promise((_,reject)=>{
        timer=setInterval(()=>{try {check();} catch(error) {reject(error);}},100);
      });
      const result=await Promise.race([probe(),limit]);
      outcome='recovered';
      return result;
    } catch(error) {
      if(stopped()) outcome='stopped';
      throw error;
    } finally {
      finished=true;
      clearInterval(timer);
      record?.(heartbeat?'pulse':'evaluate',attempts,outcome);
    }
  }
  async evaluate(expression,maxBytes) {
    if (!this.context || !this.guard) throw Error('WORLD');
    const params={
      expression:'('+this.guard+') ? ('+expression+') : null', contextId:this.context,
      returnByValue:true,silent:true,timeout:1800,allowUnsafeEvalBlockedByCSP:false
    };
    // A hot handoff can retain a pre-budget socket. Its two-argument send
    // ignores maxBytes, so account for the longest possible request ID here.
    if (maxBytes!==undefined && !this.cdp.boundedCommands)
      encodeCommand(Number.MAX_SAFE_INTEGER,'Runtime.evaluate',params,maxBytes);
    const monitor=this.#monitor,heartbeat=expression===api+'?.pulse()';
    const recover=monitor && this.document && this.generation && maxBytes!==renderLimits.mountBytes
      ? receipt=>this.#recoverCommand(monitor,receipt,heartbeat,params) : undefined;
    let out;
    try {out=await this.cdp.send('Runtime.evaluate',params,maxBytes,recover);}
    catch(error) {
      // A hot update may retain a socket predating receipt retention.
      if (!recover || !heartbeat || error.message!=='COMMAND_TIMEOUT' || this.cdp.slowReceipts) throw error;
      out=await recover();
    }
    return out?.result?.value;
  }
  async mount(assets,resume=null,policy=this.config.privacy,live=false) {
    const {file,css,panelCss,centerCss,modules}=assets??await readAssets();
    const next=this.generation+1;
    const options={...this.config,resume,privacy:checkedPrivacy(policy),version:VERSION,productVersion:PRODUCT_VERSION,
      comparePeriods:true,multiModel:MULTI_MODEL,overviewRanges:true,releases:true,usageAnalytics:true,chatLimits:true,requestHistory:true,usageRole:true,defaults,choices,extensionFields,uxKeys,
      // Keep the original renderer complete for pre-0.8.1 hosts, even on partial upgrades.
      css:file.includes('const design=typeof createPanelUI')?'@layer base {\n'+css+'\n}\n'+panelCss+'\n'+centerCss:css};
    const expression=file+'('+next+','+JSON.stringify(options)+')';
    // Recheck synchronously in the same isolated world as the replacement.
    const result=await this.evaluate(live?api+'?.canApply?.('+this.generation+') ? '+expression+' : "closing"':expression,renderLimits.mountBytes);
    if (result==='closing') return false;
    if (result!==true) throw Error('MOUNT');
    this.mountedPrivacy=options.privacy;
    this.#delivery={modules:new Map(modules),document:this.document,context:this.context,inflight:new Map()};
    this.generation=next;
    return true;
  }
  #delivery;
  async deliverFeature(p,settings=p?.settings) {
    const mount=this.#delivery;
    const {name,ticket}=p?.feature??{};
    const code=mount?.modules.get(name);
    if (!code || !mount.document || !mount.context || this.config.blocked || !this.mountedPrivacy?.reviewed || p.generation!==this.generation ||
        ![p.generation,p.epoch,ticket].every(n=>Number.isSafeInteger(n) && n>0) ||
        !p.mounted || !p.panelOpen || p.overviewHidden || p.action || p.privacy ||
        !settings?.enabled || !code.requires.every(key=>settings[key]===true)) return false;
    const args=[VERSION,p.generation,p.epoch,name,ticket].map(v=>JSON.stringify(v)).join(',');
    if (mount.inflight.has(args)) return mount.inflight.get(args);
    const current=()=>this.#delivery===mount && this.context===mount.context && this.document===mount.document;
    const send=async()=>{
      if (!current()) return false;
      const frame=await this.mainDocument();
      if (!current() || frame.id!==mount.document.id || frame.loader!==mount.document.loader) return false;
      // Never reopen a path supplied by the page or fetch new code after preflight.
      // The guarded receiver rechecks its epoch, ticket and visible view synchronously.
      const expression=api+'?.acceptFeature?.('+args+',(()=>{"use strict";return ('+code.factory+'\n)})(),'+JSON.stringify(code.css)+')';
      return await this.evaluate(expression,renderLimits.featureBytes)===true;
    };
    const task=send().catch(async()=>{
      if (current()) await this.evaluate(api+'?.rejectFeature?.('+args+')').catch(()=>{});
      return false;
    }).finally(()=>mount.inflight.delete(args));
    mount.inflight.set(args,task);
    return task;
  }
  async pulse() {
    const state=await this.evaluate(api+'?.pulse()');
    if (!state?.alive) throw Error('WIDGET_GONE');
    return state;
  }
  // A one-bit wake-up in the same isolated world, without a binding into
  // Node. The normal heartbeat still wins if renderer timers are throttled.
  async waitForOverview(request,ms,revision=null) {
    const idle=delay(ms);
    if (!this.context || !this.guard || request===undefined) return idle;
    const key=[request?.ticket,request?.reprice].map(n=>Number.isSafeInteger(n)?n:0);
    key.push(ms,Number.isSafeInteger(revision)?revision:'null');
    const wake=this.cdp.send('Runtime.evaluate',{
      expression:'('+this.guard+') && '+api+'?.waitOverview?.('+key.join(',')+')',
      contextId:this.context,awaitPromise:true,returnByValue:true,silent:true,allowUnsafeEvalBlockedByCSP:false
    }).then(reply=>reply?.result?.value===true?true:idle,()=>idle);
    return Promise.race([idle,wake]);
  }
  async companion(p,state,reset) {
    const {ticket,seq,load}=p.keke??{};
    const validId=typeof p.id==='string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(p.id);
    const emptyDaily=p.id===null && state?.turn===0 && state.mode==='daily' && !state.burst && !state.heavy && !state.compact && !state.pressure && !state.agents;
    if (this.config.blocked || !this.mountedPrivacy?.reviewed || p.generation!==this.generation ||
        !p.settings?.enabled || !p.settings.keke || !p.composerMounted ||
        (!validId && !emptyDaily) || p.kind!=='composer' ||
        ![p.epoch,ticket,seq].every(n=>Number.isSafeInteger(n) && n>0)) return false;
    const args=[p.generation,p.epoch,ticket,seq,reset===true,JSON.stringify(validId?p.id:null)];
    const burst=['edit','run','notes','check'].includes(state?.burst) ? state.burst : state?.burst===true ? true : null;
    const heavy=state?.heavy===true && (state.mode==='success' || state.mode==='failure');
    const finish=state?.mode==='success' && [1,3,4].includes(state.finish)?state.finish:0;
    const compact=state?.compact===true && !['daily','success','failure','stop'].includes(state.mode);
    const pressure=state?.pressure==='warn' || state?.pressure==='critical' ? state.pressure : null;
    const agents=state?.agents===1 || state?.agents===2 ? state.agents : 0;
    const data=state && counter(state.turn)!=null &&
      ['daily','think','type','edit','run','read','search','wait','notes','check','success','failure','stop'].includes(state.mode)
      ?{turn:state.turn,mode:state.mode,...(burst?{burst}:{}),...(heavy?{heavy:true}:{}),...(compact?{compact:true}:{}),
        ...(pressure?{pressure}:{}),...(agents?{agents}:{}),...(finish?{finish}:{})}:null;
    const factory=data && load===true?await companionSource({deferPlates:true}):'null';
    return await this.evaluate(api+'?.companion?.('+args.join(',')+','+JSON.stringify(data)+','+factory+')');
  }
  async companionPlate(p,name) {
    if (this.config.blocked || !this.mountedPrivacy?.reviewed || p.generation!==this.generation ||
        !p.settings?.enabled || !p.settings.keke || !(await import('./keke-assets.mjs')).deliveryPlates.includes(name)) return false;
    const data=await companionPlate(name);
    return await this.evaluate(api+'?.companionPlate?.('+p.generation+','+JSON.stringify(name)+','+JSON.stringify(data)+')')===true;
  }
  async update(id,snapshot,settings=defaults,epoch=null) {
    // Only data for enabled modules crosses into the isolated renderer.
    if (id!=null && (typeof id!=='string' || id.length>64) || epoch!=null && !Number.isSafeInteger(epoch)) return false;
    let data=null;
    if (snapshot && settings.enabled) {
      const {asOf,context,model,effort,last,turn,thread,paired,recentResponses}=snapshot;
      data={asOf:stamp(asOf),model:slug(model),effort:slug(effort),paired:paired===true};
      if (settings.context) data.context=context?{at:stamp(context.at),...amounts(context,'tokens capacity percent'),
        delta:Number.isSafeInteger(context.delta)?context.delta:null,quality:slug(context.quality)}:null;
      if (data.context && context.basisChanged===true) data.context.basisChanged=true;
      if (settings.context && snapshot.contextConflict===true) data.contextConflict=true;
      if (settings.context) {
        const points=contextPoints(snapshot.contextHistory,settings.compaction);
        if (points) data.contextHistory=points;
        if (context && snapshot.contextRunning===true) data.contextRunning=true;
        if (context && slug(snapshot.contextModel)) data.contextModel=snapshot.contextModel;
      }
      if ((settings.context || settings.usage || settings.compaction) && snapshot.historyPartial===true)
        data.historyPartial=true;
      const policy=this.mountedPrivacy??this.config.privacy;
      const allowed=settings.includeAgents===true && policy?.reviewed===true && policy.history===true;
      if (allowed && settings.usage && settings.agentLive===true && !this.config.blocked &&
          Number.isSafeInteger(snapshot.liveTicket) && snapshot.liveTicket>0 && Array.isArray(snapshot.liveRows)) {
        const stampMs=n=>Number.isSafeInteger(n) && n>0 && n<=8640000000000000?n:null;
        data.liveTicket=snapshot.liveTicket;
        const capped=counter((counter(snapshot.liveCapped)??0)+Math.max(0,snapshot.liveRows.length-12));
        if(capped)data.liveCapped=capped;
        if(counter(snapshot.liveMissing))data.liveMissing=snapshot.liveMissing;
        data.liveRows=snapshot.liveRows.slice(0,12).map(row=>{
          const state=agentState(row.state);
          const activity=state==='started' && ['command','tool','search','edit'].includes(row.activity)?row.activity:null;
          const avatar=row.avatar;
          return {name:agentLabel(row.name),slot:stampMs(row.slot),state,activity,
            ...(Number.isInteger(avatar) && avatar>=0 && avatar<28?{avatar}:{}),
            startedAt:stampMs(row.startedAt),endedAt:stampMs(row.endedAt),approximate:row.approximate===true};
        });
        // A preview belongs to one visible, verified row, even for duplicate names.
        const d=snapshot.liveDetail;
        if (stampMs(d?.slot) && stampMs(d.visit) && data.liveRows.filter(r=>r.slot===d.slot).length===1) {
          const model=agentLabel(d.model),lastAt=stampMs(d.lastAt);
          data.liveDetail={slot:d.slot,visit:d.visit,model,effort:model?agentLabel(d.effort):null,
            assigned:!!model && d.assigned===true,partial:d.partial===true,total:counter(d.total),
            lastAt:lastAt && lastAt<=Date.now()?lastAt:null,
            ...(settings.context && counter(d.tokens)!=null && counter(d.capacity)>0?
              {tokens:d.tokens,capacity:d.capacity,prior:d.prior===true}:{})};
        }
      }
      if (settings.usage && (settings.context || settings.speed)) {
        const number=n=>Number.isSafeInteger(n) && n>=0?n:null;
        if (settings.context && context && policy?.reviewed && policy.content===true) {
          const parts=contextParts(snapshot.composition,context.tokens);
          if (parts) {
            data.composition=parts;
            if (snapshot.compositionUncertain===true) data.compositionUncertain=true;
            else if (data.paired && context.quality==='paired' && !context.basisChanged && !data.historyPartial &&
                !data.contextConflict && !snapshot.invalidThread && !snapshot.invalidTurn && data.context.delta!=null) {
              const previous=contextParts(snapshot.previousComposition,context.tokens-data.context.delta);
              if (previous) data.previousComposition=previous;
            }
          }
        }
        if (allowed && settings.speed && number(snapshot.childCount)>0) data.childCount=snapshot.childCount;
        const summary=snapshot.speedChildren===true;
        if (allowed && (summary?settings.speed:settings.context) && Array.isArray(snapshot.children?.rows)) {
          const {rows,omitted,pending}=snapshot.children;
          data.childTicket=number(snapshot.childTicket);
          data.children={pending:pending===true,omitted:(number(omitted)??0)+Math.max(0,rows.length-12),
            rows:rows.slice(0,12).map(r=>{
              const totals={input:number(r.input),cached:number(r.cached),total:number(r.total),
                usd:settings.localStats && Number.isFinite(r.usd) && r.usd>=0?r.usd:null};
              const counters={responses:number(r.responses),...(settings.speed?{
                toolCalls:number(r.toolCalls),
                ...(r.toolCalls==null && number(r.observedToolCalls)>0?{observedToolCalls:r.observedToolCalls}:{})
              }:{})};
              // The speed summary needs counters, not child identities or context.
              if (summary) return {...totals,partial:r.partial!==false,...counters};
              const details=r.partial===false && counters.responses>0 && totals.total!=null
                ?{...counters,slot:number(r.slot)}:{};
              return {...totals,...details,...(r.partial===true?{partial:true}:{}),
                name:agentLabel(r.name),model:agentLabel(r.model),effort:agentLabel(r.effort),
                state:agentState(r.state),
                tokens:number(r.tokens),capacity:number(r.capacity),prior:r.prior===true,assigned:r.assigned===true,
                rate:settings.speed && Number.isFinite(r.rate) && r.rate>0?r.rate:null};
            })};
        }
      }
      if (settings.localStats && snapshot.localStats) data.localStats=projectStats(snapshot.localStats,settings);
      if (settings.localStats && snapshot.pricing) {
        data.pricing=pricing(settings.usage?snapshot.pricing:{...snapshot.pricing,cost:null});
        if (settings.usage && snapshot.pricing.contextCosts) {
          const costs={};
          for (const key of ['last','turn','thread']) {
            const row=snapshot.pricing.contextCosts[key];
            if (row?.cost && (key!==data.pricing.scope || key==='turn'))
              costs[key]={...amounts(row.cost,'count priced usd'),partial:row.partial===true};
          }
          data.pricing.contextCosts=costs;
        }
        if (settings.speed && settings.usage && snapshot.pricing.threadCost) {
          data.pricing.threadCost=amounts(snapshot.pricing.threadCost,'count priced usd');
          data.pricing.threadPartial=snapshot.pricing.threadPartial!==false;
        }
      }
      if (settings.modelCache && snapshot.modelCache) data.modelCache=projectModels(snapshot.modelCache,settings.speed);
      if (settings.compaction && snapshot.compaction) {
        const sample=s=>s?take(s,'at tokens capacity quality'):null;
        data.compaction={...amounts(snapshot.compaction,'markers count uncertain ignored'),
          ...amounts(settings.compactAlert?snapshot.compaction:null,'percent'),
          events:snapshot.compaction.events.slice(-12).map(e=>{
            const row={...take(e,'at intervalMs kind delta reason'),before:sample(e.before),after:sample(e.after)};
            for (const k of ['warn50','warn60','warn70','warn80']) if (counter(e[k])>0) row[k]=e[k];
            return row;
          })};
        for (const k of ['auto','manual','unknown']) {
          const n=counter(snapshot.compaction[k]);
          if (n!=null) data.compaction[k]=n;
        }
      }
      if (settings.speed && snapshot.speed) {
        const calls=v=>Number.isSafeInteger(v) && v>=0?v:null;
        const inputs=p=>{
          if (!settings.usage) return {};
          const input=calls(p.input), cached=calls(p.cached);
          return {input,cached:input!=null && cached<=input?cached:null};
        };
        const sample=p=>({at:stamp(p.at),model:speedModel(p.model),...amounts(p,'output reasoning durationMs firstTokenMs rate'),
          ...(p.toolCalls===undefined?{}:{toolCalls:calls(p.toolCalls)})});
        const {latest,current,points}=snapshot.speed;
        data.speed={latest:latest?sample(latest):null};
        const reply=projectReply(latest);
        if (reply) {
          const beforeMs=calls(latest.reply.beforeMs);
          if (beforeMs!=null && beforeMs<=latest.durationMs-reply.durationMs) reply.beforeMs=beforeMs;
          data.speed.latest.reply=reply;
        }
        const t=snapshot.timing;
        if (t) {
          data.speed.timing={...amounts(t,'startMs liveUntilMs turnMs totalMs closedMs valid turns interrupted failed firstTokenMs previousFirstTokenMs averageFirstTokenMs firstTokenCount toolMs timedTools toolCalls'),
            turnToolMs:t.status==='completed' && t.turnToolMs>0 && t.turnToolMs<=t.turnMs?calls(t.turnToolMs):null,
            turnOverlap:t.turnOverlap===true,partial:t.partial===true,partialTools:t.partialTools===true,
            status:['running','completed','failed','interrupted'].includes(t.status)?t.status:'unknown'};
          const span=latest?.replySpan, message=data.speed.latest?.reply;
          if (span?.timing===t && message?.beforeMs!=null && message.beforeMs===span.beforeMs &&
              message.durationMs===span.durationMs && typeof span.overlap==='boolean')
            data.speed.timing.replyOverlap=span.overlap;
          const binding=snapshot.speed.binding;
          if (settings.speedMode==='dynamic' && !this.config.blocked &&
              t.status==='running' && calls(t.startMs)>0 && calls(t.liveUntilMs)>t.startMs &&
              binding && binding.thread===id && binding.startMs===t.startMs) {
            const now=Date.now();
            if (calls(t.activeToolStartMs)>=t.startMs && t.activeToolStartMs<=now && now<t.liveUntilMs)
              data.speed.timing.activeToolStartMs=t.activeToolStartMs;
            if (policy?.reviewed===true && policy.content===true &&
                typeof binding.hash==='string' && /^[a-f0-9]{64}$/.test(binding.hash))
              data.speed.timing.turnHash=binding.hash;
          }
        }
        if (['available','pending','verified','unavailable'].includes(snapshot.timingCheck))
          data.speed.check=snapshot.timingCheck;
        if (snapshot.insights) {
          const {counts,trend}=snapshot.insights;
          data.speed.insights=projectInsights(snapshot.insights,data.speed.latest,data.speed.timing);
          if (counts) data.speed.counts={turns:calls(counts.turns),responses:calls(counts.responses)};
          if (Array.isArray(trend)) data.speed.trend=trend.slice(-24).map(p=>{
            const at=typeof p?.at==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(p.at) &&
              Number.isFinite(Date.parse(p.at))?p.at:null;
            const durationMs=calls(p?.durationMs),output=calls(p?.output);
            const valid=at && durationMs && output && p.rate===output*1000/durationMs;
            const first=valid?calls(p.firstTokenMs):null;
            const answer=valid && projectReply(p);
            const usage=inputs(valid?p:{});
            const priced=settings.localStats && usage.cached!=null && calls(p.responses)>0 &&
              Number.isFinite(p.usd) && p.usd>=0;
            return {at,rate:valid?p.rate:null,durationMs:valid?durationMs:null,output:valid?output:null,
              firstTokenMs:valid && first<=durationMs?first:null,toolCalls:valid?calls(p.toolCalls):null,
              responses:valid?calls(p.responses):null,...usage,...(answer?{reply:answer}:{}),...(priced?{usd:p.usd}:{})};
          });
        }
        if (['dynamic','history'].includes(settings.speedMode) && current && Array.isArray(points)) {
          const point=p=>({at:stamp(p.at),model:speedModel(p.model),...amounts(p,'output reasoning durationMs rate responses'),...inputs(p)});
          data.speed.current=point(current);
          if (current.toolCalls!==undefined) data.speed.current.toolCalls=calls(current.toolCalls);
          data.speed.points=points.slice(-12).map(point);
        }
      }
      if (settings.usage) {
        if (snapshot.invalidTurn===true) data.invalidTurn=true;
        if (snapshot.invalidThread===true) data.invalidThread=true;
        const usage=u=>u?amounts(u,'input cached write nonCached output reasoning total hitPct'):null;
        Object.assign(data,{last:usage(last),turn:usage(turn),thread:usage(thread),
          recentResponses:list(recentResponses).slice(-12).map(r=>({at:stamp(r?.at),...amounts(r,'input cached total')}))});
        if ('cacheDrop' in snapshot || snapshot.cacheGrowth) {
          const c=snapshot.cacheDrop??snapshot.cacheGrowth;
          data.cacheDrop=null;
          if (c && typeof c.at==='string' && Number.isFinite(Date.parse(c.at)) &&
              [c.prevHitPct,c.hitPct].every(n=>Number.isFinite(n)&&n>=0&&n<=100) &&
              Number.isSafeInteger(c.nonCached) && c.nonCached>=0 &&
              Number.isSafeInteger(c.intervalMs) && c.intervalMs>0 && c.intervalMs<300000) {
            const pair=take(c,'at prevHitPct hitPct nonCached intervalMs');
            if (Number.isSafeInteger(c.prevCached) && c.prevCached>0 &&
                Number.isSafeInteger(c.cached) && c.cached>=0) {
              pair.prevCached=c.prevCached;
              pair.cached=c.cached;
              if (c.cached>=c.prevCached) data.cacheGrowth=pair;
              else if (c.cached<=c.prevCached/2) data.cacheDrop=pair;
            } else if (c===snapshot.cacheDrop && c.prevCached==null && c.cached==null) data.cacheDrop=pair;
          }
        }
      }
      if (settings.quota) data.windows=projectWindows(snapshot.windows);
    }
    return await this.evaluate(api+'?.update('+JSON.stringify(id)+','+JSON.stringify(data)+','+JSON.stringify(epoch)+')');
  }
  async agentIndexActive(generation,epoch,ticket,gesture) {
    const args=[generation,epoch,ticket,gesture];
    if (generation!==this.generation || !args.every(n=>Number.isSafeInteger(n) && n>0)) return false;
    return await this.evaluate(api+'?.agentIndexActive?.('+args.join(',')+')')===true;
  }
  async claimAnalytics(generation,epoch,ticket,analytics) {
    const args=[generation,epoch,ticket,analytics];
    if (generation!==this.generation || !args.every(n=>Number.isSafeInteger(n) && n>0)) return false;
    return await this.evaluate(api+'?.claimAnalytics?.('+args.join(',')+')')===true;
  }
  async reviewActive(generation,epoch,ticket,scan,seq) {
    const args=[generation,epoch,ticket,scan,seq];
    if (generation!==this.generation || !args.every(n=>Number.isSafeInteger(n) && n>0)) return false;
    return await this.evaluate(api+'?.reviewActive?.('+args.join(',')+')')===true;
  }
  async quotaReport(ticket,report,epoch) {
    if (!Number.isSafeInteger(ticket)||!Number.isSafeInteger(epoch)) return false;
    if (report?.kind==='review' && report.generation!==this.generation) return false;
    const clean=projectQuota(report);
    if (!clean) return false;
    return this.evaluate(api+'?.quotaReport('+ticket+','+JSON.stringify(clean)+','+epoch+')');
  }
  async requestReport(g,epoch,ticket,report) {
    if (g!==this.generation || ![g,epoch,ticket].every(Number.isSafeInteger) || ticket<1) return false;
    const analysis=analysisPage(report?.analysis);
    const rows=[],recent=list(report?.rows).slice(0,analysis?50:200);
    for (const r of recent) {
      if (!stamp(r?.at)) continue;
      if (analysis?.timeline && ['start','task_complete','turn_aborted','error','compact'].includes(r.event)) {
        const ordinal=n=>counter(n) && n<=250000?n:null;
        rows.push({event:r.event,at:r.at,chat:ordinal(r.chat),owner:ordinal(r.owner),turn:ordinal(r.turn),
          agent:r.agent===true,unknown:r.unknown===true});
        continue;
      }
      const input=counter(r.input),output=counter(r.output),total=counter(r.total);
      if (input==null || output==null || total==null || input+output!==total) continue;
      const cached=counter(r.cached),reasoning=counter(r.reasoning);
      const fp=r.fingerprint,index=counter(r.routeIndex);
      rows.push({at:r.at,model:slug(r.model),configured:slug(r.configured),effort:slug(r.effort),
        agent:r.agent===true,server:slug(r.server),usageEffort:slug(r.usageEffort),
        fingerprint:typeof fp==='string' && /^fp_[a-f0-9]{6,16}$/i.test(fp)?fp:null,
        routeIndex:index!=null && index<12?index:null,input,output,total,
        cached:cached!=null && cached<=input?cached:null,reasoning:reasoning!=null && reasoning<=output?reasoning:null,
        ...requestPrice(r)});
      if (analysis) {
        const item=rows.at(-1);
        item.uncached=item.cached==null?null:item.input-item.cached;
        for (const key of ['chat','turn','owner']) {
          const n=counter(r[key]);
          if (n && n<=250000) item[key]=n;
        }
        for (const key of ['section','project']) {
          if (analysis[key+'s'].some(x=>x.id===r[key])) item[key]=r[key];
        }
        item.unknown=r.unknown===true;
        if (counter(r.link)!=null && r.link<64) item.link=r.link;
        if (counter(r.flags) && r.flags<=127) {
          item.flags=r.flags;
          if (r.previousRate>=0 && r.previousRate<=1 && Number.isFinite(r.previousRate)) item.previousRate=r.previousRate;
          if (counter(r.previousUncached)!=null) item.previousUncached=r.previousUncached;
          for (const key of ['totalRatio','costRatio','countRatio'])
            if (Number.isFinite(r[key]) && r[key]>=3) item[key]=r[key];
        }
        if (analysis.mode!=='row') Object.assign(item,{first:stamp(r.first)},requestTotals(r));
      }
    }
    // Invalid records count as gaps within this window. Do not backfill
    // from older entries or confuse the 200-record window with data loss.
    const rejected=recent.length-rows.length,skipped=counter(report?.skipped);
    const clean={rows,...(analysis?{analysis}:{}),...(report?.cycleExpired===true?{cycleExpired:true}:{}),at:stamp(report?.at),limited:report?.limited===true || rejected>0,
      skipped:rejected?counter((skipped??0)+rejected):skipped,
      ...(counter(report?.legacyCount)?{legacyCount:report.legacyCount}:{}),
      total:Math.max(counter(report?.total)??0,analysis?.timeline?0:list(report?.rows).length),
      error:!report || report.error===true,pricing:amounts(report?.pricing,'fx')};
    return this.evaluate(api+'?.requestReport?.('+[g,epoch,ticket].join(',')+','+JSON.stringify(clean)+')');
  }
  async overview(ticket,report,epoch) {
    if (!Number.isSafeInteger(ticket)||!Number.isSafeInteger(epoch)) return false;
    const gaps=r=>counter(r.excluded)==null?{}:{excluded:r.excluded,conflicts:counter(r.conflicts),unplaced:counter(r.unplaced)};
    const clean=report?{...take(report,'at files skipped childrenSkipped limited'),...gaps(report),
      ...amounts(report,'roles agentCount otherAgents unsupportedLogs unreadableLogs limitedLogs partialThreads'),activeCount:counter(report.activeCount),
      start:Number.isFinite(report.start)?report.start:null,end:Number.isFinite(report.end)?report.end:null,
      unavailable:report.unavailable===true,...(report.cycleConflict===true?{cycleConflict:true}:{}),...(report.stale===true?{stale:true}:{}),
      grain:['quarter','hour','day','month'].includes(report.grain)?report.grain:null,
      ...(report.pricing?{pricing:pricing(report.pricing,true)}:{}),
      rows:report.rows.slice(0,1500).map(r=>({agent:r.agent===true,...take(r,'day hour minute model effort count input cached base output total'),
        activeModel:counter(r.activeModel),activeEffort:counter(r.activeEffort),activePair:counter(r.activePair),
        ...(r.cost?{cost:cost(r.cost,true)}:{})}))}:null;
    if (clean) {
      if (report.rows.length>1500) clean.limited=true;
      if (report.coarsened===true) clean.coarsened=true;
      const selected=selectedBreakdown(report.dayBreakdown,clean.start,clean.end);
      if (selected) clean.dayBreakdown=selected;
      for (const kind of ['project','section']) {
        const section=kind==='section', items=kind+'s', id=kind+'Id';
        const group=section?'bySection':'byProject', choices=list(report[items]), slices=list(report[group]);
        if (report[kind+'Unknown']===true) clean[kind+'Unknown']=true;
        if (report[kind+'Limited']===true || choices.length>64 || slices.length>1500)
          clean[kind+'Limited']=true;
        if (!choices.length) continue;
        const labels=new Map();
        const valid=section?/^s(?:[0-9]|[1-5][0-9]|6[0-4])$/:/^p(?:[1-9]|[1-5][0-9]|6[0-4])$/;
        for (const p of choices.slice(0,64)) {
          if (typeof p?.id==='string' && valid.test(p.id))
            labels.set(p.id,section?p.id==='s0'?null:sectionLabel(p.label):displayProject(p.label));
        }
        const ordinal=r=>labels.has(r?.[id])?r[id]:null;
        const snapshot=counter(report[kind+'Snapshot']);
        // A filtered scan may have no rows. Preserve its validated choices
        // without exposing controls for old reports that cannot reproject.
        if (!labels.size || !snapshot && (!slices.length || slices.length>1500)) continue;
        clean[items]=Array.from(labels,([id,label])=>({id,label}));
        if (snapshot) {
          clean[kind+'Snapshot']=snapshot;
          if (ordinal(report)) clean[id]=report[id];
        }
        const project=r=>({[id]:ordinal(r),...distributionSlice(r)});
        if (slices.length<=1500) {
          clean.rows.forEach((r,i)=>{r[id]=ordinal(report.rows[i]);});
          clean[group]=slices.map(project);
        }
        if (selected) {
          const rows=report.dayBreakdown[group];
          if (report.dayBreakdown[kind+'Limited']===true || list(rows).length>1500)
            selected[kind+'Limited']=true;
          if (Array.isArray(rows) && rows.length<=1500) selected[group]=rows.map(project);
        }
      }
    }
    const prior=report?.previous;
    if (Array.isArray(prior?.rows) && Number.isSafeInteger(prior.start) && Number.isSafeInteger(prior.end) &&
        prior.start<prior.end && prior.end<=clean.start) {
      clean.previous={start:prior.start,end:prior.end,...gaps(prior),limited:prior.limited===true || prior.rows.length>1500,
        rows:prior.rows.slice(0,1500).map(r=>({model:slug(r.model),effort:slug(r.effort),
          ...amounts(r,'count input cached base output total'),
          ...(r.cost?{cost:amounts(r.cost,'count priced pricedTokens usd cacheDeltaUSD')}:{})}))};
    }
    if (report?.agentIndex) {
      const {state,known,matched,nested,archived}=report.agentIndex;
      const within=(n,max)=>Number.isSafeInteger(n) && n>=0 && n<=max;
      if (within(known,100) && known>0) {
        if (['available','pending','unavailable'].includes(state)) clean.agentIndex={state,known};
        else if (state==='verified' && within(matched,known) && within(nested,matched) && within(archived,matched))
          clean.agentIndex={state,known,matched,nested,archived};
      }
    }
    return this.evaluate(api+'?.overview?.('+ticket+','+JSON.stringify(clean)+','+epoch+')');
  }
  async chatLimitsActive(g,t) {
    if (g!==this.generation || !Number.isSafeInteger(g) || !Number.isSafeInteger(t) || t<1) return false;
    return this.evaluate(api+'?.chatLimitsActive?.('+g+','+t+')');
  }
  async chatLimitsReport(g,t,data) {
    if (g!==this.generation || !Number.isSafeInteger(g) || !Number.isSafeInteger(t) || t<1) return false;
    const count=v=>Number.isSafeInteger(v) && v>0?v:null;
    const supportsCompactLimit=data?.supportsCompactLimit===true;
    const clean=data?.stale===true?{stale:true}:
      [data?.context,data?.agents,...(supportsCompactLimit?[data.compactLimit]:[])].every(v=>v===null || count(v)!==null)?
        {context:data.context,agents:data.agents,overridden:data.overridden===true,disabled:data.disabled===true,
          resolvedContext:count(data.resolvedContext),resolvedAgents:count(data.resolvedAgents),supportsCompactLimit,
          ...(supportsCompactLimit?{compactLimit:data.compactLimit,resolvedCompactLimit:count(data.resolvedCompactLimit)}:{})}:null;
    return this.evaluate(api+'?.chatLimitsReport?.('+g+','+t+','+JSON.stringify(clean)+')');
  }
  async liveFeedback(ok) {
    return this.evaluate(api+'?.liveFeedback?.('+this.generation+','+(ok===true)+')');
  }
  async releaseReport(data,generation,ack,basis=0) {
    if (!Number.isSafeInteger(generation) || generation!==this.generation ||
        !Number.isSafeInteger(ack) || ack<0 || !Number.isSafeInteger(basis) || basis<0) return false;
    // Never pass source, filesystem, signatures, URLs or other internal fields through.
    const safe=(v,pattern)=>typeof v==='string' && v.length<=72 && pattern.test(v)?v:'';
    const clean={
      status:safe(data?.status,/^[a-z-]+$/),
      error:safe(data?.error,/^[A-Z0-9_]+$/),
      busy:safe(data?.busy,/^[a-zA-Z]+$/),
      channel:data?.channel==='beta'?'beta':'stable',
      distribution:safe(data?.distribution,/^(?:setup|portable)$/),
      last:safe(data?.last,/^(?:BOOT_REVERTED|UPDATE_CORRUPT|UNCONFIRMED_BOOT|BOOT_FAILED|INSTALL_CANCELLED)$/),
      liveIssue:safe(data?.liveIssue,/^[A-Z_]+$/),
      kind:safe(data?.kind,/^(?:adapter|full)$/),
      publishedAt:safe(data?.publishedAt,/^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$/),
      checkedAt:safe(data?.checkedAt,/^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$/),
      failedAt:safe(data?.failedAt,/^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$/),
      retryAt:safe(data?.retryAt,/^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$/),
      notes:releaseNotes(data?.notes,this.mountedPrivacy?.language),
      ...amounts(data,'received total transfer')
    };
    for (const k of ['current','installed','latest','downloaded','pending','previous','ignored','held',
                     'adapterCurrent','adapterInstalled','adapterLatest'])
      clean[k]=safe(data?.[k],/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/);
    for (const k of ['autoCheck','autoDownload','autoInstall','policySupported','available','notify','manualOnly','livePending','nativePending','cancellable'])
      clean[k]=data?.[k]===true;
    return this.evaluate(api+'?.releaseReport?.('+JSON.stringify(clean)+','+generation+','+ack+','+basis+')');
  }
  async privacyReport(privacy,generation,ticket,outcome) {
    if (generation!==this.generation || !Number.isSafeInteger(ticket) || ticket<1 ||
        !['saved','cleared','cleanup-failed','failed'].includes(outcome)) return false;
    const confirmed=checkedPrivacy(privacy);
    const args=[confirmed,generation,ticket,outcome].map(v=>JSON.stringify(v));
    const where=await this.evaluate(api+'?.privacyReport?.('+args.join(',')+')');
    // Rebuild controls and search indices only after the matching write receipt.
    // A new generation invalidates delayed tickets from the old language.
    if(generation!==this.generation)return false;
    if(['hidden','rail','settings','display','display-rail'].includes(where) && ['saved','cleanup-failed'].includes(outcome))
      return this.mount(undefined,{where,ticket,result:outcome},privacy);
    // Recovery in the same language does not remount. Accept only a receipt
    // for the current generation and the policy already saved by the runner.
    if (where===true && ['saved','cleanup-failed'].includes(outcome) &&
        this.config.privacy && samePrivacy(confirmed,this.config.privacy)) this.mountedPrivacy=confirmed;
    return where===true;
  }
  async settingsSaved(revision,saved) {
    return this.evaluate(api+'?.saved('+Number(revision)+','+Boolean(saved)+')');
  }
  async updateSidebar(rows,settings,epoch=null,revision=null) {
    const row=rows.length===1 && rows[0];
    const context={};
    if (settings.context!==false && settings.sidebarContext!==false && row) {
      const {contextTokens:n,contextCapacity:d,contextPct:p}=row;
      if (Number.isSafeInteger(n) && n>=0 && Number.isSafeInteger(d) && d>0 &&
          Number.isFinite(p) && p===Math.round(1000*n/d)/10) {
        Object.assign(context,{contextTokens:n,contextCapacity:d,contextPct:p});
      }
      if (typeof row.running==='boolean') context.running=row.running;
    }
    const visible=settings.enabled!==false && settings.sidebar!==false && settings.sidebarModel &&
      typeof row?.id==='string' && /^[a-z0-9-]{1,64}$/i.test(row.id)?
      [{id:row.id,model:slug(row.model),effort:slug(row.effort),modelAt:stamp(row.modelAt),...context}]:[];
    const ticket=Number.isSafeInteger(revision)?','+revision:'';
    return this.evaluate(api+'?.sidebar('+JSON.stringify(visible)+','+JSON.stringify(epoch)+ticket+')');
  }
  async remove() {
    return await this.evaluate('('+api+'?.dispose(), !'+api+' && !document.querySelector("[data-pt-stage-one]"))')===true;
  }
}
