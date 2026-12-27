// All amounts are Standard text-token equivalents in unrounded USD. This
// module only sees local ledger projections, never the public network client.
import {groupKey,periodOf,selectedDay,slotIndex,splitAgents} from './local-stats.mjs';

const valid=n=>Number.isSafeInteger(n) && n>=0;
const ratesFor=(book,model)=>{
  if (typeof model!=='string') return null;
  const key=model.toLowerCase();
  if (Object.hasOwn(book.rates,key)) return book.rates[key];
  // A dated snapshot may use its exact base rate. Never strip a model variant.
  const base=key.replace(/-\d{4}-\d{2}-\d{2}$/,'');
  return Object.hasOwn(book.rates,base)?book.rates[base]:null;
};

// Up to eight groups per model/hour, independent of the number of requests.
// Keep long requests and requests requiring a read/write rate separate so a
// refreshed tariff can be applied without opening the session directory again.
export function meter(bands,u,threshold) {
  const {input,output}=u, cached=u.cached??0, write=u.write??0;
  if (!valid(input)||!valid(output)||!valid(cached)||!valid(write)||
      input>0 && u.cached==null || cached>input || write>input-cached ||
      !Number.isSafeInteger(input+output) || u.total!==input+output) return;
  const long=input>threshold;
  const i=(long?4:0)+(cached?2:0)+(write?1:0);
  const b=bands[i]??={long,count:0,input:0,cached:0,write:0,output:0,assumed:0};
  if (u.write==null && input>cached) b.assumed++;
  b.count++;
  b.input+=input-cached-write;
  b.cached+=cached;
  b.write+=write;
  b.output+=output;
}

function empty() {
  return {count:0,priced:0,pricedTokens:0,usd:null,inputUSD:0,readUSD:0,writeUSD:0,outputUSD:0,
    cacheDeltaUSD:null,long:0,assumed:0,missingUsage:0,missingRate:0};
}
function add(cost,tariff,bands,count) {
  cost.count+=count;
  cost.missingUsage+=count;
  for(const b of bands) {
    if(!b) continue;
    cost.missingUsage-=b.count;
    const p=b.long && (tariff?.long || tariff?.shortOnly)?tariff.long:tariff?.short;
    if(!p || !Number.isFinite(p.input) || !Number.isFinite(p.output) ||
        b.cached && !Number.isFinite(p.cached) || b.write && !Number.isFinite(p.write)) {
      cost.missingRate+=b.count;
      continue;
    }
    cost.priced+=b.count;
    // meter splits input into three disjoint bands. Reasoning is already
    // included in output. Add only after this full request tier is priced.
    const tokens=b.input+b.cached+b.write+b.output;
    cost.pricedTokens=cost.pricedTokens!=null && valid(cost.pricedTokens+tokens)?cost.pricedTokens+tokens:null;
    if (b.long && tariff.long) cost.long+=b.count;
    if (p.write!=null) cost.assumed+=b.assumed;
    cost.inputUSD+=b.input*p.input/1e6;
    cost.readUSD+=b.cached*(p.cached??0)/1e6;
    // Reprice only the reads at this request tier's ordinary input rate.
    // Keep this comparison out of the bill and distinguish $0 from no coverage.
    cost.cacheDeltaUSD=(cost.cacheDeltaUSD??0)+b.cached*(p.input-(p.cached??0))/1e6;
    cost.writeUSD+=b.write*(p.write??0)/1e6;
    cost.outputUSD+=b.output*p.output/1e6;
  }
  cost.usd=cost.priced?cost.inputUSD+cost.readUSD+cost.writeUSD+cost.outputUSD:null;
  return cost;
}
function measure(r,book,bands) {
  bands.length=0;
  if (!r.invalidWrite) meter(bands,r.usage,book.threshold);
  return ratesFor(book,r.model);
}
export function quote(responses,book) {
  const cost=empty(), bands=[];
  for (const r of responses) {
    if (!r?.usage || r.conflict) continue;
    const tariff=measure(r,book,bands);
    add(cost,tariff,bands,1);
  }
  return cost;
}
const metadata=({date,source,fx,fxDate,fxSource,priceError,fxError,threshold})=>
  ({date,source,fx,fxDate,fxSource,priceError,fxError,threshold});
export function priceOverview(report,book,pending=false,retryAt=0) {
  if (!report) return null;
  const rates=new Map(report.rows.length?[]:Object.entries(book.rates));
  const rows=report.rows.map(({bands,...row})=>{
    const tariff=ratesFor(book,row.model);
    if (tariff) rates.set(row.model,tariff);
    return {...row,cost:add(empty(),tariff,bands||[],row.count)};
  });
  // Revalue both periods from this one book. Earlier models must not change
  // the tariff table, groups or export for the current period.
  const quoteRows=rows=>rows.map(({bands,...row})=>({
    ...row,cost:add(empty(),ratesFor(book,row.model),bands||[],row.count)
  }));
  const previous=report.previous && {...report.previous,rows:quoteRows(report.previous.rows)};
  const distributions=data=>({
    ...(data.byProject?{byProject:quoteRows(data.byProject)}:{}),
    ...(data.bySection?{bySection:quoteRows(data.bySection)}:{})
  });
  const day=report.dayBreakdown;
  const {priceAt,fxAt,priceIssue,fxIssue}=book;
  const entries=([model,t])=>({model,...t});
  return {...report,rows,...distributions(report),
    ...(day?{dayBreakdown:{...day,rows:quoteRows(day.rows),...distributions(day)}}:{}),
    ...(previous?{previous}:{}),
    pricing:{...metadata(book),pending,retryAt,priceAt,fxAt,priceIssue,fxIssue,
      rates:[...rates].map(entries),...(rows.length?{catalog:Object.entries(book.rates).map(entries)}:{})}};
}

// Price each included response at its own tier once. Reuse that measurement
// for the visible (bounded, sorted) export rows and anonymous agent subtotals.
function priceDetails(pricing,d,responses,book) {
  const split=splitAgents(d.agentStatus);
  const detail=empty(), bands=[];
  const periods=new Map((d.periods??[]).map(p=>[p.period,empty()]));
  const intraday=d.intraday?.periods.map(empty);
  const groups=new Map((d.groups??[]).map(g=>[groupKey(g),empty()]));
  const primary=split && empty(), children=split && empty(), agents=split && new Map();
  for (const r of responses) {
    if (!r?.usage || r.conflict) continue;
    const date=selectedDay(r,d.query,split);
    if (!date) continue;
    const tariff=measure(r,book,bands);
    add(detail,tariff,bands,1);
    const period=periods.get(periodOf(date,d.grain)), group=groups.get(groupKey(r));
    if (period) add(period,tariff,bands,1);
    if (intraday) {
      const slot=intraday[slotIndex(d.intraday.periods,r.at)];
      if (slot) add(slot,tariff,bands,1);
    }
    if (group) add(group,tariff,bands,1);
    if (!split) continue;
    add(r.agent?children:primary,tariff,bands,1);
    if (r.agent) {
      if (!agents.has(r.agent) && agents.size<256) agents.set(r.agent,empty());
      const agent=agents.get(r.agent);
      if (agent) add(agent,tariff,bands,1);
    }
  }
  if (detail.count!==d.total.count) return;
  const subtotal=({count,priced,usd})=>count?{count,priced,usd}:null;
  pricing.detail=detail;
  pricing.detailPeriods=Array.from(periods.values(),subtotal);
  if (intraday) pricing.detailIntraday=intraday.map(subtotal);
  pricing.detailGroups=Array.from(groups.values(),subtotal);
  if (split) Object.assign(pricing,{detailPrimary:primary,detailDescendants:children,
    detailAgents:[...agents.values()]});
}

// The popover includes the full selected thread, even when the overview is
// showing only today. Match a turn/response by its private key in Node only.
export function priceSnapshot(snapshot,ledger,settings,book,detailAnalysis=ledger?.analysis) {
  if (!settings.localStats || !ledger?.analysis || !snapshot) return snapshot;
  const {responses}=ledger.analysis, pricing=metadata(book);
  if (settings.usage) {
    const scope=['last','turn'].includes(settings.scope)?settings.scope:'thread';
    // Keep the persisted default for older adapters. The popover can also
    // switch scopes locally, without a new scan or a preferences write.
    const rec=ledger.record, costs={};
    // A last-response quote can use the verified ID directly. Never bill a
    // retracted checkpoint, a conflicted duplicate or an unplaced record.
    const latest=rec && ledger.facts?.byResponse.get(rec.id+'/'+rec.response);
    function price(key,selected) {
      if (!snapshot[key]) return;
      const covered=selected.reduce((n,r)=>n+r.usage.total,0);
      costs[key]={cost:quote(selected,book),partial:covered!==snapshot[key].total ||
        (key!=='last' && snapshot.historyPartial===true)};
    }
    price('thread',responses);
    price('last',latest?.at && latest.usage && !latest.conflict && !ledger.facts.checkpoints.has(latest.response)?[latest]:[]);
    if (snapshot.turn) {
      const current=[];
      for (const {record:r} of ledger.facts.timeline.requests)
        if (rec && r.turn===rec.id && !r.conflict && r.usage) current.push(r);
      price('turn',current);
    }
    if (costs[scope]) Object.assign(pricing,{scope,...costs[scope]});
    pricing.contextCosts=costs;
    // The trend is scoped to verified completed turns only. Point identity
    // separates even simultaneous turns. Never mutate the unpriced ledger.
    if (settings.speed && snapshot.insights?.trend?.length && ledger.analysis.trendRows) {
      const trend=snapshot.insights.trend.map(point=>{
        const rows=ledger.analysis.trendRows.get(point);
        if (!rows?.length || rows.length!==point.responses) return point;
        const c=quote(rows,book);
        return c.priced===rows.length && Number.isFinite(c.usd) ? {...point,usd:c.usd} : point;
      });
      snapshot={...snapshot,insights:{...snapshot.insights,trend}};
    }
    // The speed popover always shows the primary thread. A response/turn
    // selection affects only the context popover. Reuse the default quote.
    if (settings.speed && snapshot.thread) {
      const {cost:amount,partial:missing}=costs.thread;
      const h=ledger.analysis.insights;
      pricing.threadCost=amount;
      pricing.threadPartial=!!(missing || !amount.count || amount.count!==amount.priced ||
        h?.conflicts || h?.unplaced || ledger.facts?.bad);
    }
  }
  const d=snapshot.localStats;
  if (d && !d.invalid) priceDetails(pricing,d,detailAnalysis.responses,book);
  return {...snapshot,pricing};
}
