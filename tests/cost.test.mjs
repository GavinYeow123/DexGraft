import test from 'node:test';
import assert from 'node:assert/strict';
import {bundled} from '../src/price-feed.mjs';
import {priceOverview,priceSnapshot,quote} from '../src/cost.mjs';
import {summarize} from '../src/local-stats.mjs';
import {currentOverview} from '../src/overview.mjs';
import {Ledger} from '../src/telemetry.mjs';
import {defaults} from '../src/settings.mjs';
import {IsolatedWidget} from '../src/bridge.mjs';

const now=+new Date(2026,11,13,11,45), at=new Date(now).toISOString();
const model='gpt-6.3-astra', id='11111111-1111-4111-8111-111111111111';
const response=(input=100000,cached=80000,write=5000,output=2500,name=model)=>
  ({at,model:name,effort:'high',usage:{input,cached,write,output,total:input+output,reasoning:output}});
const close=(a,b)=>assert(Math.abs(a-b)<1e-10,a+' vs '+b);
const project=responses=>currentOverview({responses},now,bundled.threshold);

test('cache writes replace ordinary input, reasoning is included in output, source totals are not added',()=>{
  const c=quote([{...response(),turn:response().usage,thread:response().usage}],bundled);
  assert.equal(c.priced,1);
  close(c.inputUSD,.12);close(c.readUSD,.032);close(c.writeUSD,.05);close(c.outputUSD,.1);
  close(c.usd,.302);
  close(c.cacheDeltaUSD,.608);
});
test('read comparison reprices the same cached input per tier, preserving the original subtotal and all writes',()=>{
  const short=response(272000,100000,10000,3000), long=response(272001,100000,10000,3000);
  const mixed=[short,long,response(200,null,0),response(100,35,0,5,'unpriced')];
  const baseline=quote(mixed,bundled);
  const ordinary=quote(mixed.map(r=>r.usage.cached==null?r:{...r,usage:{...r.usage,cached:0}}),bundled);
  assert.deepEqual([baseline.priced,baseline.count],[2,4]);
  close(baseline.cacheDeltaUSD,2.28);
  close(baseline.cacheDeltaUSD,ordinary.usd-baseline.usd);
  close(baseline.writeUSD,ordinary.writeUSD);close(baseline.outputUSD,ordinary.outputUSD);
  const report=project(mixed);
  const [priced,unknown]=priceOverview(report,bundled).rows;
  close(priced.cost.cacheDeltaUSD,baseline.cacheDeltaUSD);
  assert.equal(unknown.cost.cacheDeltaUSD,null);
  const old=bundled.rates[model], changed={...bundled,rates:{[model]:{...old,short:{...old.short,cached:1}}}};
  close(priceOverview(report,changed).rows[0].cost.cacheDeltaUSD,2.22);
  close(priceOverview(report,bundled).rows[0].cost.cacheDeltaUSD,2.28);
  assert.equal(quote([response(23000,0,1000)],bundled).cacheDeltaUSD,0);
  assert.equal(quote([response(200,null,0)],bundled).cacheDeltaUSD,null);
});
test('threshold applies per request to input including cached tokens and reprices the whole response',()=>{
  const short=response(272000,100000,10000,3000), long=response(272001,100000,10000,3000);
  const rows=[short,short,long];
  const expected=(2*(162000*8+100000*.4+10000*10+3000*40)+162001*16+100000*.8+10000*20+3000*60)/1e6;
  const report=project(rows);
  assert.equal(report.rows.length,1);
  const c=priceOverview(report,bundled).rows[0].cost;
  assert.deepEqual([c.priced,c.long],[3,1]);close(c.usd,expected);
  close(quote(rows,bundled).usd,expected);
  const old=bundled.rates[model];
  const changed={...bundled,rates:{[model]:{...old,short:{...old.short,output:50}}}};
  close(priceOverview(report,changed).rows[0].cost.usd,expected+.06);
  close(priceOverview(report,bundled).rows[0].cost.usd,expected);
});
test('only exact IDs and dated snapshots match. Unknown cache data and unusable rates remain unpriced',()=>{
  const bad=[response(100,null,0),response(10,9,2),response(10,1,-1),response(10,1,0,40,'gpt-5.5-pro'),
    response(42,20,1,2,'gpt-5.4'),response(1,1,0,2,model+'-custom'),response(1,1,0,2,'constructor')];
  const all=quote(bad,bundled);
  assert.deepEqual([all.usd,all.priced,all.missingUsage,all.missingRate],[null,0,3,4]);
  assert.equal(quote([],bundled).usd,null);
  const c=quote([...bad,response(),response(100000,80000,5000,2500,model+'-2026-12-10')],bundled);
  assert.equal(c.priced,2);close(c.usd,.604);
  const mixed=priceOverview(project([response(),...bad]),bundled);
  const row=mixed.rows.find(r=>r.model===model);
  assert.deepEqual([row.cost.priced,row.cost.missingUsage],[1,3]);
  close(row.cost.usd,.302);
});
test('Codex models use independent per-request Standard rates across current, authorized and historical IDs',()=>{
  const listed=['gpt-6.3-astra','gpt-6.2-astra','gpt-6.2-sol','gpt-6.1-terra','gpt-6.1-sol',
    'gpt-6-astra','gpt-6-sol','gpt-6-luna','gpt-5.6-luna'];
  for (const id of [...listed,'gpt-5.6-terra','gpt-5.6-sol','gpt-6.2-cyber','gpt-6-rosalind']) {
    const records=[response(272000,120000,40000,2000,id),response(272001,120000,40000,2000,id)];
    const c=quote(records,bundled);
    assert.deepEqual([c.priced,c.long],[2,1],id);
    close(priceOverview(project(records),bundled).rows[0].cost.usd,c.usd);
  }
  for (const [name,input,read,output] of [
    ['gpt-5.2-codex',1.75,.175,14],['GPT-5.1-CODEX-MAX',1.25,.125,10],['gpt-5.1-codex-mini',.25,.025,2],
    ['gpt-5-codex',1.25,.125,10],['codex-mini-latest',1.5,.375,6],['o3-2025-04-16',2,.5,8],['o4-mini',1.1,.275,4.4]
  ]) {
    const c=quote([response(160000,60000,0,3000,name)],bundled);
    assert.equal(c.priced,1,name);
    close(c.usd,(100000*input+60000*read+3000*output)/1e6);
  }
  const limited='gpt-rosalind-research';
  assert.equal(quote([response(272000,0,0,2000,limited)],bundled).priced,1);
  for(const id of [limited,'gpt-reserve','codex-auto-review','gpt-5.3-codex-spark','gpt-5.2-codex-custom']) {
    const c=quote([response(272001,0,0,2000,id)],bundled);
    assert.equal(c.missingRate,1,id);assert.equal(c.usd,null);
  }
});
test('true zero, absent writes, unsupported cache tariffs, and small charges remain distinguishable',()=>{
  assert.equal(quote([response(0,null,null,0)],bundled).usd,0);
  const uncertain=quote([response(100,0,null,0)],bundled);
  assert.equal(uncertain.assumed,1);close(uncertain.usd,.0008);
  const flat=quote([response(300000,100000,0,0,'gpt-5.4-mini')],bundled);
  assert.equal(flat.long,0);close(flat.usd,.1575);
  close(quote([response(1,0,0,0,'gpt-6-luna')],bundled).usd,1e-7);
});

function fixture() {
  const ledger=new Ledger(id,{localStats:true,speed:false});
  const add=(type,payload,t=now)=>ledger.ingest(JSON.stringify({type,timestamp:new Date(t).toISOString(),payload}));
  add('session_meta',{id,cwd:'PRIVATE'},now-95000000);
  function push(turn,key,name,input,t=now,write=0) {
    const usage={input_tokens:input,cached_input_tokens:0,cache_write_input_tokens:write,
      output_tokens:100,reasoning_output_tokens:90,total_tokens:input+100};
    const scope={thread_id:id,turn_id:turn,model:name};
    add('turn_context',{...scope,effort:'high',cwd:'PRIVATE'},t);
    add('token_usage_record',{...scope,response_id:key,usage,turn_token_usage:usage,thread_token_usage:usage},t);
  }
  return {add,push,ledger};
}
test('scope follows latest ID, turn and thread across model changes. Details use independent date/model filters',()=>{
  const {ledger,push}=fixture();
  push('first','a','gpt-6.2-sol',10000,now-86400000);
  push('second','b',model,10000,now-1000);
  push('second','c',model,50000);
  push('second','c',model,50000);
  const d=ledger.view({from:'2026-12-13',model,effort:'high'});
  // Sol adds 10,000 × 2 + 100 × 10 per million to the 0.488 USD Astra turn.
  for (const [scope,n,total] of [['all',3,.509],['thread',3,.509],['turn',2,.488],['last',1,.404]]) {
    const p=priceSnapshot(d,ledger,{...defaults,scope},bundled).pricing;
    assert.equal(p.cost.count,n);close(p.cost.usd,total);
    close(p.contextCosts.last.cost.usd,.404);
    close(p.contextCosts.thread.cost.usd,.509);
    assert.equal(p.contextCosts.last.partial,false);
    assert.equal(p.contextCosts.thread.partial,true);
    assert.equal(p.contextCosts.turn.cost.count,2);
    close(p.contextCosts.turn.cost.usd,.488);
    assert.equal(p.contextCosts.turn.partial,true);
    assert.equal(p.contextCosts[p.scope].cost,p.cost);
    assert.equal(p.detail.count,2);close(p.detail.usd,.488);
    assert.equal(p.partial,n>1);
  }
  assert.equal(priceSnapshot(d,ledger,{...defaults,localStats:false},bundled),d);
  assert.equal(priceSnapshot(d,ledger,{...defaults,usage:false},bundled).pricing.cost,undefined);
});
test('a missing predecessor cannot become complete coverage on equal counters',()=>{
  const {ledger,push}=fixture();
  push('first','a',model,10000);
  const s=priceSnapshot({...ledger.view(),historyPartial:true},ledger,defaults,bundled);
  assert(!s.pricing.contextCosts.last.partial);
  assert(s.pricing.contextCosts.turn.partial && s.pricing.contextCosts.thread.partial && s.pricing.threadPartial);
});
test('invalid totals suppress selected, alternate and speed quotes but retain verified response prices',()=>{
  const {ledger,push}=fixture();
  push('first','a',model,10000,now-1000);
  push('first','b',model,2000);
  const data=ledger.view({});
  for (const scope of ['all','turn','thread','last']) {
    const p=priceSnapshot(data,ledger,{...defaults,scope},bundled).pricing;
    assert.deepEqual(Object.keys(p.contextCosts),['last']);
    assert.equal(p.contextCosts.last.cost.priced,1);
    assert.equal(p.threadCost,undefined);
    assert.equal(p.cost,scope==='last'?p.contextCosts.last.cost:undefined);
    assert.equal(p.detail.priced,2);
  }
});
test('detail costs reject invalid days and unsplit agents while keeping the exact filtered main quote',()=>{
  const main={...response(),project:'current'},child={...main,agent:'PRIVATE'};
  for (const agentStatus of [undefined,'pending','off','partial','ready']) {
    const analysis={agentStatus,insights:{},responses:[
      main,child,{...main,conflict:true},{...main,at:'bad'},{...main,at:null},{...child,at:'bad'},
      {...main,effort:'low'},{...main,project:'other'},{...main,model:'unselected'}
    ]};
    const localStats=summarize(analysis,{},{model,effort:'high',project:'current'});
    const {pricing:p}=priceSnapshot({localStats},{analysis},{localStats:true},bundled);
    const split=['partial','ready'].includes(agentStatus);
    assert.equal(localStats.total.count,split?2:1);
    assert.deepEqual(p.detail,quote(split?[main,child]:[main],bundled));
    if (split) {
      assert.deepEqual(p.detailPrimary,quote([main],bundled));
      assert.deepEqual(p.detailDescendants,quote([child],bundled));
      assert.deepEqual(p.detailAgents,[quote([child],bundled)]);
    } else {
      for (const name of ['detailPrimary','detailDescendants','detailAgents']) assert(!(name in p));
    }
    assert.doesNotMatch(JSON.stringify(p),/PRIVATE/);
  }
});

test('detail subtotals follow the displayed order, gaps, filters and exact per-response tariff tiers',()=>{
  const atDay=n=>new Date(2026,11,n,12).toISOString();
  const short={...response(),at:atDay(10)},long={...response(300000),at:atDay(12)};
  const unknown={...long,model:'unpriced'},different={...long,effort:'low'};
  const analysis={insights:{},responses:[unknown,long,short,different,{...short,at:atDay(9)}]};
  const one=(...rows)=>{
    const {count,priced,usd}=quote(rows,bundled);
    return {count,priced,usd};
  };
  for (const grain of ['day','week','month']) {
    const localStats=summarize(analysis,{},{grain,from:'2026-12-10',to:'2026-12-12'});
    const {pricing:p}=priceSnapshot({localStats},{analysis},{localStats:true},bundled);
    const all=[unknown,long,short,different];
    assert.deepEqual(p.detail,quote(all,bundled));
    assert.deepEqual(p.detailPeriods,grain==='day'?[one(short),null,one(unknown,long,different)]:[one(...all)]);
    assert.deepEqual(p.detailGroups,[one(long,short),one(unknown),one(different)]);
    const stale={...analysis,responses:analysis.responses.slice(1)};
    assert.equal(priceSnapshot({localStats},{analysis},{localStats:true},bundled,stale).pricing.detail,undefined);
  }
});

test('intraday prices follow exact filtered slots and bridge only approved slot scalars',async()=>{
  const first=response(),last={...response(300000),at:new Date(now+1800000).toISOString(),agent:'PRIVATE'};
  const unknown={...last,model:'unpriced'};
  const analysis={insights:{},responses:[last,first,unknown,{...first,conflict:true}],agentStatus:'ready'};
  const view=q=>priceSnapshot({localStats:summarize(analysis,{},q)},{analysis},{localStats:true},bundled);
  const snapshot=view({slot:'quarter'}),{pricing:p,localStats:d}=snapshot;
  const one=(...rows)=>{
    const {count,priced,usd}=quote(rows,bundled);
    return {count,priced,usd};
  };
  assert.deepEqual(p.detailIntraday,[one(first),null,one(last,unknown)]);
  assert.deepEqual(view({role:'agent'}).pricing.detailIntraday,[one(last,unknown)]);
  assert.deepEqual(view({role:'main'}).pricing.detailIntraday,[one(first)]);
  assert.equal(view({grain:'week'}).pricing.detailIntraday,undefined);
  assert.deepEqual(d.intraday.periods.map(r=>r.agentCount),[0,0,2]);
  const widget=new IsolatedWidget(null);
  let result;
  widget.evaluate=s=>{result=JSON.parse('['+s.split('(').at(-1).slice(0,-1)+']')[1];return true;};
  p.detailIntraday[0].owner='PRIVATE';
  d.intraday.periods[0].path='PRIVATE';
  d.intraday.name='PRIVATE';
  await widget.update(id,snapshot,{...defaults,usage:false},1);
  assert.equal(result.localStats.query.slot,'quarter');
  assert.deepEqual(result.pricing.detailIntraday,[one(first),null,one(last,unknown)]);
  for (const key of ['start','end','period','current','covered','count','input','output','agentCount','usageModel'])
    assert.deepEqual(result.localStats.intraday.periods.map(r=>r[key]),d.intraday.periods.map(r=>r[key]),key);
  assert.doesNotMatch(JSON.stringify(result),/owner|PRIVATE/);
});

test('malformed write data, duplicate conflicts and checkpoint retractions never become a zero-dollar quote',()=>{
  const {ledger,push,add}=fixture();
  push('first','a',model,100,now-20,-1);
  push('first','b',model,100,now-10);
  push('first','b',model,500,now-10);
  push('first','c',model,200);
  add('compacted',{compaction_response_id:'c'});
  const snapshot=ledger.view({});
  const p=priceSnapshot(snapshot,ledger,defaults,bundled).pricing;
  assert.equal(p.contextCosts.last.cost.usd,null);
  assert.equal(p.contextCosts.last.cost.count,0);
  assert.equal(p.detail.count,1);
  assert.equal(p.detail.missingUsage,1);assert.equal(p.detail.usd,null);
  const item=priceOverview(project(ledger.analysis.responses),bundled).rows[0];
  assert.equal(item.cost.usd,null);
  const old=priceSnapshot({thread:{total:99}},{analysis:{responses:[]}},defaults,bundled);
  assert.equal(old.pricing.cost.usd,null);
});
test('bridge exposes numbers and public rate data only, without private counters, paths, IDs or network errors',async()=>{
  const widget=new IsolatedWidget(null);
  let result;
  widget.evaluate=s=>{result=JSON.parse('['+s.split('(').at(-1).slice(0,-1)+']')[1];return true;};
  const report=priceOverview(project([response()]),bundled,true);
  report.pricing.url='PRIVATE';report.pricing.priceError='PRIVATE';report.pricing.fxSource='PRIVATE';
  Object.assign(report.pricing,{priceIssue:'PRIVATE',fxIssue:'HTTP_403',priceAt:'PRIVATE',fxAt:Date.now(),retryAt:1e15});
  report.rows[0].cost.path='PRIVATE';
  report.pricing.rates[0].short={...report.pricing.rates[0].short,private:'PRIVATE'};
  report.pricing.catalog.push({model:'user-PRIVATE',short:{input:1}});
  Object.assign(report.pricing.catalog[0],{private:'PRIVATE',builtin:'PRIVATE'});
  await widget.overview(1,report,2);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|bands/);
  assert.equal(result.pricing.pending,true);assert.equal(result.pricing.rates[0].short.input,8);
  assert.deepEqual(result.pricing.rates.map(r=>r.model),[model]);
  assert.deepEqual(result.pricing.catalog.map(r=>r.model),Object.keys(bundled.rates));
  assert.equal(result.pricing.priceIssue,null);assert.equal(result.pricing.fxIssue,'HTTP_403');
  assert.equal(result.pricing.fxAt,report.pricing.fxAt);assert.equal(result.pricing.retryAt,null);
  close(result.rows[0].cost.usd,.302);
  close(result.rows[0].cost.cacheDeltaUSD,.608);
  delete report.rows[0].cost.cacheDeltaUSD;
  await widget.overview(1,report,2);
  assert.equal(result.rows[0].cost.cacheDeltaUSD,null);
  const data={pricing:{...report.pricing,cost:report.rows[0].cost,scope:'thread'}};
  const row={cost:{...report.rows[0].cost,private:'PRIVATE'},partial:true};
  data.pricing.contextCosts={last:row,thread:row,turn:row,private:row};
  await widget.update(id,data,{...defaults,speed:false},1);
  assert.deepEqual(Object.keys(result.pricing.contextCosts),['last','turn']);
  assert.deepEqual(result.pricing.contextCosts.turn,result.pricing.contextCosts.last);
  assert.deepEqual(Object.keys(result.pricing.contextCosts.last).sort(),['count','partial','priced','usd']);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
  await widget.update(id,data,{...defaults,usage:false},1);
  assert.equal(result.pricing.contextCosts,undefined);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|inputUSD|rates/);
  await widget.update(id,data,{...defaults,localStats:false},1);
  assert(!result.pricing);
});

test('the detail bridge keeps bounded aligned subtotals, including gaps and zero, without leaking identifiers',async()=>{
  const widget=new IsolatedWidget(null);
  let result;
  widget.evaluate=s=>{result=JSON.parse('['+s.split('(').at(-1).slice(0,-1)+']')[1];return true;};
  const rows=Array.from({length:513},(_,i)=>({count:1,priced:1,usd:i,owner:'PRIVATE',other:1}));
  rows[2]=null;
  const data={pricing:{detail:quote([response()],bundled),detailPeriods:rows,detailGroups:rows,detailIntraday:rows}};
  await widget.update(id,data,{...defaults,usage:false},1);
  const {detail,detailPeriods,detailGroups}=result.pricing;
  close(detail.cacheDeltaUSD,.608);
  assert.equal(detailPeriods.length,512);
  assert.equal(detailGroups.length,256);
  assert.equal(result.pricing.detailIntraday.length,128);
  assert.deepEqual(result.pricing.detailIntraday,detailGroups.slice(0,128));
  assert.deepEqual(detailPeriods.slice(0,2),[{count:1,priced:1,usd:1},null]);
  assert.deepEqual(detailGroups[0],{count:1,priced:1,usd:0});
  assert.equal(detailGroups[2],null);
  assert.equal(detailGroups.at(-1).usd,255);
  assert.equal(detailPeriods.at(-1).usd,512);
  assert.doesNotMatch(JSON.stringify(result),/owner|PRIVATE|"other"/);
  await widget.update(id,data,{...defaults,localStats:false},1);
  assert(!result.pricing);
});

test('overview cache hit, input coverage and priced token share use independent weighted denominators',async()=>{
  const {readFile}=await import('node:fs/promises');
  const {runInNewContext}=await import('node:vm');
  const source=await readFile(new URL('../src/stats-ui.js',import.meta.url),'utf8');
  const sum=runInNewContext(source+'\noverviewSum',{});
  const items=[response(60,54,4,12),response(40,null,null,8)];
  const data=priceOverview(project(items),bundled);
  const t=sum(data.rows);
  assert.deepEqual([t.count,t.priced,t.input,t.base,t.cached,t.rate,t.cacheCoverage],[2,1,100,60,54,90,60]);
  assert.deepEqual([t.total,t.pricedTokens,t.tokenCoverage],[120,72,60]);
  assert.equal(quote(items,bundled).pricedTokens,72);
  const unknown=response(40,20,0,8,'unknown-price');
  const mixed=sum(priceOverview(project([...items,unknown]),bundled).rows);
  assert.deepEqual([mixed.count,mixed.priced,mixed.total,mixed.pricedTokens],[3,1,168,72]);
  close(mixed.tokenCoverage,100*72/168);
  close(mixed.cacheCoverage,100*100/140);
  const unavailable=sum(priceOverview(project([unknown]),bundled).rows);
  assert.deepEqual([unavailable.usd,unavailable.pricedTokens,unavailable.tokenCoverage],[null,0,0]);
  const zero=sum(priceOverview(project([response(0,null,null,0)]),bundled).rows);
  assert.deepEqual([zero.usd,zero.rate,zero.cacheCoverage,zero.tokenCoverage],[0,null,null,null]);
  const noCache=sum(priceOverview(project([response(40,null,null,8)]),bundled).rows);
  assert.deepEqual([noCache.rate,noCache.cacheCoverage,noCache.tokenCoverage],[null,0,0]);
  const row=data.rows[0];
  const old={...row,cost:{...row.cost,pricedTokens:null}};
  assert.equal(sum([old,row]).tokenCoverage,null);
  assert.equal(sum([row,{...row,total:null}]).tokenCoverage,null);
  assert.equal(sum([{...row,cost:{...row.cost,pricedTokens:121}}]).tokenCoverage,null);
  assert.equal(sum([row,{...row,input:null}]).cacheCoverage,null);
  assert.equal(sum([row,{...row,cost:null}]).tokenCoverage,null);
  for (const extra of [{cached:null},{cached:99},{base:101},{cached:0,base:null}]) {
    const partial=sum([row,{...row,...extra}]);
    assert.deepEqual([partial.cacheCoverage,partial.rate],[30,90]);
  }
  assert.equal(sum([{...row,cost:{...row.cost,priced:0}}]).tokenCoverage,null);
});

test('only counts cross the overview bridge and an unavailable priced numerator stays unknown',async()=>{
  const widget=new IsolatedWidget(null);
  let data;
  widget.evaluate=s=>{data=JSON.parse('['+s.split('(').at(-1).slice(0,-1)+']')[1];return true;};
  const report=priceOverview(project([response(60,54,4,12),response(40,null,null,8)]),bundled);
  Object.assign(report.rows[0],{root:'PRIVATE',owner:'PRIVATE',agent:'PRIVATE'});
  await widget.overview(1,report,2);
  const row=data.rows[0];
  assert.deepEqual([data.activeCount,row.activeModel,row.activeEffort,row.activePair,row.cost.pricedTokens],[1,1,1,1,72]);
  assert.doesNotMatch(JSON.stringify(data),/PRIVATE|root|owner|bands/);
  report.activeCount=-1;
  Object.assign(report.rows[0],{activeModel:'PRIVATE',activeEffort:1.5,activePair:0.1});
  report.rows[0].cost.pricedTokens='PRIVATE';
  await widget.overview(1,report,2);
  const invalid=data.rows[0];
  assert.deepEqual([data.activeCount,invalid.activeModel,invalid.activeEffort,invalid.activePair,invalid.cost.pricedTokens],
    [null,null,null,null,null]);
});
