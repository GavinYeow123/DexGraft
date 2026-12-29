import {baseline,keepControllerTiming,readyPoint,afterPaint,variantMount,waitForClose,count,reportDriver,readSnapshot} from './browser-driver.mjs';
import {checkInputBoundary} from './modules.mjs';
import {checkEnglishDetails} from './detail-en.mjs';
import {checkPrivacy} from './privacy-layout.mjs';
import {optedIn,grantFixture} from './privacy-fixture.mjs';
// Independent Chrome or Edge user-data directory. The production URL gate is never widened.
import assert from 'node:assert/strict';
import { spawn, execFileSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, realpath, readFile, writeFile, appendFile, rm, lstat, mkdir, copyFile, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve, basename, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { once } from 'node:events';
import { IsolatedWidget, listPages, socketURL, connect, delay, readAssets } from '../src/bridge.mjs';
import { usage, findRollout, Tail, uuid } from '../src/telemetry.mjs';
import { checkLayout } from './layout.mjs';
import { checkBinding,copyWatchSources } from './binding.mjs';
import { modelExample } from './model-cache-layout.mjs';
import { readSettings } from '../src/settings.mjs';
import { browserGroup } from './profiles.mjs';
import { checkSmoke } from './ui-smoke.mjs';
import { checkThinking } from './thinking.mjs';
import { checkReleasePanel } from './release-layout.mjs';
import {sampleLog} from './insights-layout.mjs';
import {summarize} from '../src/local-stats.mjs';
import { bundled } from '../src/price-feed.mjs';
import { currentOverview } from '../src/overview.mjs';
import { priceOverview,quote } from '../src/cost.mjs';

const group=browserGroup(process.argv.slice(2));
// Preserve one CDP session for full, including cross-group state transitions.
let section='fixture',targetGroup=group,started=performance.now(),baseCount=0;
function timing(state) {
  console.log('[timing] browser '+section+' '+Math.round(performance.now()-started)+'ms checks='+(passed-baseCount)+' '+state);
}
function begin(name,diagnostic=group) {
  timing('ok');
  section=name;targetGroup=diagnostic;started=performance.now();baseCount=passed;
}
const bin=['C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
if (!bin) {console.error('NO_TEST_BROWSER');process.exit(2);}
const fixture=new URL('./fixture.html',import.meta.url).href;
const base=await realpath(tmpdir());
const dir=await mkdtemp(join(base,'pt-isolated-'));
const browser=spawn(bin,['--headless=new','--no-first-run','--no-default-browser-check',
  '--disable-sync','--disable-background-networking','--disable-extensions','--disable-component-update',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost','--disable-gpu',
  '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+dir,
  '--window-size=900,510',fixture],{windowsHide:true,stdio:'ignore'});
const closed=once(browser,'exit').catch(()=>{});
const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
const sample=usage({input_tokens:12000,cached_input_tokens:9000,output_tokens:500,
  reasoning_output_tokens:300,cache_write_input_tokens:0,total_tokens:12500});
const data={model:'fixture',effort:'test',paired:true,asOf:'2026-12-12T04:00:00Z',
  context:{at:'2026-12-12T04:00:00Z',percent:25,tokens:12500,capacity:50000},
  thread:sample,turn:sample,last:sample};
let conn,verified=false;
let passed=0;
function ok(label) { console.log('PASS '+label); passed++; }
const query='document.querySelector("[data-pt-stage-one]")';
const panel=query+'.shadowRoot';
const liveHost='document.querySelector("[data-dg-agent-status]")';
const liveRoot=liveHost+'?.shadowRoot';
const liveText=()=>page(liveHost+'?.shadowRoot.textContent');
const liveNode=selector=>liveRoot+'.querySelector('+JSON.stringify(selector)+')';
const pin='document.querySelector("[data-above-composer-conversation-id]")';
const page=async expr=>(await conn.send('Runtime.evaluate',{expression:expr,returnByValue:true})).result.value;

// A DOM click() can trigger a hidden button. Hit-test the visible control, then
// dispatch a pointer click to this verified fixture tab only.
async function legacyPoint(selector,shadow) {
  // A newly opened popover can still be transparent after two frames on a
  // busy machine. Wait only for its entrance, never for a looping chart.
  const ready=await conn.send('Runtime.evaluate',{expression:`(async()=>{
    const button=${shadow}.querySelector(${JSON.stringify(selector)});
    button?.scrollIntoView({block:'center',behavior:'instant'});
    const animations=button?.closest('.panel')?.getAnimations()||[];
    await Promise.all(animations.filter(a=>a.animationName==='pt-pop-in').map(a=>a.finished));
    return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))));
  })()`,awaitPromise:true,returnByValue:true,timeout:2000});
  assert.equal(ready.result?.value,true,'Control entrance did not finish: '+selector);
  const point=await page(`(()=>{
    const root=${shadow};
    const button=root.querySelector(${JSON.stringify(selector)});
    if (!button || button.disabled || !button.checkVisibility({opacityProperty:true,visibilityProperty:true})) return null;
    button.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    const box=button.getBoundingClientRect();
    const x=box.left+box.width/2, y=box.top+box.height/2;
    if (document.elementFromPoint(x,y)!==root.host || !button.contains(root.elementFromPoint(x,y))) return null;
    return {x,y};
  })()`);
  return point;
}

async function clickControl(selector,shadow=panel) {
  const start=performance.now();
  // A stable rectangle cannot prove that a live controller has finished its
  // independent settings write and refresh. Keep the original two-frame
  // ordering for these stateful fixture sessions, even in a full run.
  const point=baseline||keepControllerTiming(section)?await legacyPoint(selector,shadow):await readyPoint(conn,selector,shadow);
  count('clickReady',performance.now()-start);
  assert(point,'Control hidden, moving or obstructed: '+selector);
  for (const type of ['mousePressed','mouseReleased']) {
    await conn.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
  }
  if (selector.includes('summary')) await conn.send('Runtime.evaluate',{expression:
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',awaitPromise:true});
}

async function checkNoStatusFooter() {
  assert.equal(await page(panel+'.querySelector(".actions,.pt-live-pill")'),null);
  assert.doesNotMatch(await page(panel+'.querySelector(".panel").textContent'),/暂停统计|恢复统计|监听中|已暂停/);
}

async function checkCacheCard(factor) {
  if(await page(panel+'.querySelector(".pt-cache-rows").hidden')) await clickControl('.ctx-cache-toggle');
  assert(await page(panel+'.querySelector(".ctx-cache-toggle").ariaExpanded==="true"'));
  const titles=await page(`[...${panel}.querySelectorAll(".pt-cache-row .pt-cr-tok,.pt-cr-total .pt-cr-pct")]
    .filter(cell=>cell.checkVisibility()).map(cell=>cell.title)`);
  assert.deepEqual(titles,[9000,3000,500,12500].map(n=>(n*factor).toLocaleString('zh-CN')+' Token'));
  assert.equal(await page(panel+'.querySelector(".pt-cr-total .pt-cr-pct").textContent'),(1.25*factor).toFixed(2)+'万');
}

async function checkEmptyCache() {
  assert(await page(panel+'.querySelector(".pt-step-cache").hidden'));
  assert.doesNotMatch(await page(panel+'.querySelector(".pt-step-cache").textContent'),/\d/);
  assert.doesNotMatch(await page('[...'+panel+'.querySelectorAll(".pt-cache-row [title]")].map(el=>el.title).join()'),/\d/);
}

async function openSettingsPanel() {
  assert.equal(await page(panel+'.querySelector(".label").textContent'),'DexGraft');
  assert.equal(await page(panel+'.querySelector(".panel").hidden'),true);
  await clickControl('.entry');
  assert.equal(await page(panel+'.querySelector(".entry").getAttribute("aria-expanded")'),'true');
  assert.equal(await page(panel+'.querySelector(".panel").hidden'),false);
}

const rail='<nav id="pt-test-rail" role="navigation"><div data-app-action-sidebar-scroll>'+
    '<div data-sidebar-nav-list style="display:flex;flex-direction:column">'+
    '<button data-sidebar-destination data-sidebar-cycle-item>新对话</button>'+
    '<button class="sidebar-item" data-state="closed"><div><span class="icon-leading-slot"></span>'+
    '<span class="text-fade-truncate">更多</span></div></button></div></div></nav>';

// Use the same native sidebar as the desktop. Enter activates the real rail
// button even when a compact popover would cover it on the narrow fixture.
clickControl.openHub=async()=>{
  if (await page(panel+'.querySelector(".hub-head").checkVisibility()')) {
    await clickControl('.hub-home');
    return;
  }
  await page('(()=>{if(document.querySelector("#pt-test-rail"))return;'+
    'const scope=document.querySelector("#binding-test,#pt-layout")||document.body;'+
    'scope.insertAdjacentHTML("beforeend",'+JSON.stringify(rail)+');'+
    'document.querySelector("#pt-test-rail").style.cssText="position:fixed;right:0;top:0;width:160px;padding:0";})()');
  const button='document.querySelector("#pt-test-rail [data-pt-rail-entry]")';
  for(let n=0;n<25 && !await page('!!'+button);n++) await delay(20);
  assert(await page('(()=>{const b='+button+';if(!b?.checkVisibility())return false;b.focus();return document.activeElement===b})()'));
  for(const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
    {type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,...(type==='keyDown'?{text:'\r'}:{})});
  // Keyboard activation can finish before the first compositor tick. Wait
  // for this panel's entrance, then verify opacity as well as layout.
  const entered=await conn.send('Runtime.evaluate',{expression:`(async()=>{
    const root=${panel};
    await Promise.all(root.querySelector('.panel').getAnimations()
      .filter(a=>a.animationName==='pt-pop-in').map(a=>a.finished));
    return root.querySelector('.hub-overview').checkVisibility({opacityProperty:true,visibilityProperty:true});
  })()`,awaitPromise:true,returnByValue:true,timeout:1800});
  assert.equal(entered.result?.value,true,'Hub entrance finished with a visible overview');
};
// Suites without a runner explicitly consume the first demand, as watch()
// does after its grant checks. Never install a factory at mount time.
clickControl.feature=async(widget,name,state)=>{
  const demand=state??await widget.pulse();
  assert.equal(demand.feature?.name,name,'expected a cold request for '+name);
  assert(await widget.deliverFeature(demand),'failed to deliver '+name);
  return demand;
};
clickControl.settings=async()=>{
  if (!await page(panel+'.querySelector(".hub-head").checkVisibility()')) await clickControl.openHub();
  await clickControl('.hub-settings');
};
clickControl.reopen=async(button='.entry')=>{
  if (await page(panel+'.querySelector(".prefs .configure").checkVisibility()')) {
    await clickControl('.prefs .configure');
    return;
  }
  await clickControl('.hub-dismiss');
  const selector=await page('(()=>{const r='+panel+';return '+JSON.stringify([button,'.entry','#pt-speed'])+
    '.find(s=>r.querySelector(s)?.checkVisibility())})()');
  assert(selector,'composer button missing after closing settings');
  await clickControl(selector);
};

async function checkModelShares(widget,p,now) {
  const at=new Date(now).toISOString();
  const item=(model,input,cached)=>({at,model,usage:{input,cached,write:0,output:0,total:input}});
  const make=responses=>priceOverview(currentOverview({responses},now,bundled.threshold),{
    ...bundled,fx:7,rates:{alpha:{short:{input:10,cached:5,output:20,write:10}},beta:{short:{input:1,cached:.1,output:2}},
      'gpt-zero':{short:{input:1,cached:.1,output:2}}}});
  const send=r=>widget.overview(p.overview.ticket,r,p.epoch);
  const shareRows=()=>page('[...'+panel+'.querySelectorAll(".hub-model")].map(b=>[b.querySelector(".hub-name").textContent,b.querySelector("strong").textContent])');
  const text=sel=>page(panel+'.querySelector('+JSON.stringify(sel)+')?.textContent||""');
  const stripe=()=>page('[...'+panel+'.querySelectorAll(".hub-stripe .hub-segment")].map(b=>b.dataset.share).join(",")');
  const mixed=make([item('alpha',100000,50000),item('alpha',1000,null),item('beta',250000,0),item('gpt-zero',0,0),item('unknown',400000,0)]);
  // Include a genuinely zero-price model. A model with no usable tariff stays last.
  const zero=make([item('beta',0,0)]);
  assert(await send(mixed));
  assert.equal((await shareRows())[0][0],'unknown');
  assert.match(await text('.hub-cache-delta'),/\$0\.25/);
  const tokenStripe=await stripe();
  assert.equal(tokenStripe,'53.3%,33.3%,13.4%');
  const linked=async (selector,id)=>{
    await page(panel+'.querySelector('+JSON.stringify(selector)+').focus()');
    assert.deepEqual(await page('[...'+panel+'.querySelectorAll(".hub-highlight")].map(el=>el.dataset.model)'),[id,id]);
    assert(await page(panel+'.querySelector(".hub-highlighting .hub-segment:not(.hub-highlight)").getBoundingClientRect().width>=3'));
    await page('(() => {for(const animation of '+panel+'.querySelector(".hub-distribution").getAnimations({subtree:true}))animation.finish()})()');
    assert(await page('getComputedStyle('+panel+'.querySelector(".hub-highlighting .hub-model:not(.hub-highlight)")).opacity<1'));
  };
  // A focused row may scroll under the stationary pointer left on the
  // currency selector. Keep pointer hover separate from the keyboard check.
  await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:2,y:2});
  await linked('[data-opt=segment-alpha]','alpha');
  await linked('[data-opt=model-beta]','beta');
  await clickControl('[data-opt=segment-alpha]');
  assert.match(await text('.pt-chips'),/alpha/);
  assert.equal(await text('.hub-number'),'2');
  await clickControl('[data-opt=clear-model]');
  assert.equal(await stripe(),tokenStripe);
  await clickControl('[data-opt=share-usd]');
  assert.deepEqual(await shareRows(),[['alpha','75%'],['beta','25%'],['gpt-zero','0%'],['unknown','—']]);
  assert.match(await text('.hub-distribution>.hub-copy'),/3 \/ 5 次.*部分/);
  assert.match(await text('.hub-model-cost'),/\$0\.75 \*/);
  assert.notEqual(await stripe(),tokenStripe);assert.match(await stripe(),/75%/);
  await clickControl('[data-opt=currency-CNY]');
  assert.match(await text('.hub-cache-delta'),/¥1\.75/);
  assert.deepEqual((await shareRows())[0],['alpha','75%']);
  await conn.send('Emulation.setDeviceMetricsOverride',{width:320,height:790,deviceScaleFactor:1,mobile:false});
  await afterPaint(conn,160,{width:320,height:790,scale:1});
  for(const metric of ['total','usd']){
    await clickControl('[data-opt=share-'+metric+']');
    assert(await page('(()=>{const n='+panel+'.querySelector(".panel");return n.scrollWidth<=n.clientWidth+1;})()'),'model share layout fits 320px');
  }
  await conn.send('Emulation.clearDeviceMetricsOverride');await afterPaint(conn,100);
  await clickControl('[data-opt=currency-USD]');
  delete mixed.rows.find(r=>r.model==='alpha').cost.cacheDeltaUSD;
  assert(await send(mixed));assert.equal(await text('.hub-cache-delta'),'');
  assert(await send(zero));assert.deepEqual(await shareRows(),[['beta','—']]);
  assert.equal(await stripe(),'');assert.match(await text('.hub-cache-delta'),/\$0\.00/);
  assert(await send(make([item('unknown',400,0)])));
  assert.deepEqual(await shareRows(),[['unknown','—']]);assert.equal(await stripe(),'');
  assert.equal(await text('.hub-cache-delta'),'');
  assert.match(await text('.hub-prices'),/暂无可计价响应/);
  assert(await send(make([item('alpha',400,null)])));
  assert.match(await text('.hub-card:nth-child(3)'),/暂无可比输入.*输入覆盖 0%/);
  assert.match(await text('.hub-prices'),/缓存分项缺失或异常 1 次未计入/);
  const incomplete=item('alpha',400,20);
  delete incomplete.usage.write;
  assert(await send(make([incomplete])));
  assert.doesNotMatch(await text('.hub-price-card'),/未报告写入量/);
  assert.match(await text('.hub-prices'),/1 次未报告写入量，按 0 估算/);
  assert(await send(make([item('alpha',10000,0),item('beta',1,null)])));
  assert.match(await text('.hub-card:nth-child(3)'),/输入覆盖 <100%/);
  assert.doesNotMatch(await text('.hub-price-card'),/未计入|Token 覆盖/);
  assert.match(await text('.hub-prices'),/Token 覆盖 <100%/);
  await clickControl('[data-opt=share-total]');
  assert.equal((await widget.pulse()).overview.ticket,p.overview.ticket);
  ok('model shares and stripe switch together at 320px, preserve null vs zero, partial coverage, comparison currency and legacy data');
}

async function checkAgentScope(widget,request,epoch,now) {
  const at=new Date(now).toISOString(), child='a'.repeat(64);
  const item=(model,input,agent)=>({at,model,agent,usage:{input,cached:0,write:0,output:0,total:input}});
  const book={...bundled,fx:7,rates:{alpha:{short:{input:10,output:20}},beta:{short:{input:1,output:2}}}};
  const responses=[item('alpha',100000),item('beta',200000,child),item('unknown',100000,child)];
  const text=sel=>page(panel+'.querySelector('+JSON.stringify(sel)+')?.textContent||""');
  const send=(req,flags={})=>{
    const data=currentOverview({responses,files:1,limited:true,skipped:3,childrenSkipped:1,otherAgents:4,...flags},now,book.threshold,req);
    return widget.overview(req.ticket,priceOverview(data,book),epoch);
  };
  assert.equal(request.includeAgents,true);
  assert(await send(request));
  assert.equal(await text('.hub-number'),'3');
  assert.equal(await text('.hub-filters .hub-global'),'');
  assert.equal(await text('.hub-filters .hub-agents'),'全部来源仅主会话仅子智能体');
  const role=async (area,value)=>{
    const el=panel+'.querySelector("'+area+' select.hub-agents")';
    await page(el+'.focus()');
    const command=async(key,windowsVirtualKeyCode)=>{
      for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',{type,key,windowsVirtualKeyCode});
    };
    if(value==='main')await command('ArrowDown',40);
    else if(value==='agent')await command('End',35);
    else await command('Home',36);
    return widget.pulse();
  };
  assert.match(await text('.hub-agent-main'),/10\.00万 Token.*25%.*¥7\.00/);
  assert.match(await text('.hub-agent-child'),/子智能体 · 1 个.*30\.00万 Token.*75%.*¥1\.40（部分）/);
  assert.deepEqual(await page('[...'+panel+'.querySelectorAll(".hub-agent-split strong")].map(n=>n.title)'),
    ['100,000 Token','300,000 Token']);
  const scopeInfo='[data-opt=scope-info]';
  assert.equal(await text('.hub-partial'),'');
  assert.doesNotMatch(await text('.hub-note'),/子智能体日志|另跳过/);
  await clickControl(scopeInfo);
  assert.match(await text('.hub-note'),/部分数据.*跳过 3 项/);
  assert.match(await text('.hub-note'),/1 份子智能体日志.*另跳过 2 份/);
  if(request.scope==='device') {
    assert.match(await text('.hub-note'),/4 份系统辅助/);
    // A missing child can already be in the unreadable file count.
    assert(await send(request,{unreadableLogs:1,limitedLogs:1,unsupportedLogs:1,partialThreads:2}));
    assert.match(await text('.hub-note'),/部分数据.*跳过 3 项$/);
    assert.match(await text('.hub-note'),/未能核实.*4 份系统辅助.*格式不支持.*无法读取.*扫描上限.*2 个会话的记录不完整/);
    assert.doesNotMatch(await text('.hub-note'),/另跳过|跳过 -/);
    assert(await page(panel+'.querySelector("[data-opt=scope-info]").matches(":focus")'));
    await clickControl(scopeInfo);
    assert(await send(request,{limited:false,skipped:0,childrenSkipped:0}));
    assert.equal(await text('.hub-partial'),'');
    await clickControl(scopeInfo);
    assert.match(await text('.hub-note'),/已排除 4 份系统辅助/);
    assert.doesNotMatch(await text('.hub-note'),/跳过|记录不完整/);
    await clickControl(scopeInfo);
    assert(await send(request));
  } else {
    await clickControl(scopeInfo);
    assert.match(await text('.hub-agent-main'),/当前会话/);
    const detail=currentOverview({responses},now,book.threshold,request);
    const state=agentIndex=>widget.overview(request.ticket,{...priceOverview(detail,book),agentIndex},epoch);
    await state({state:'available',known:3});
    await page(panel+'.querySelector("[data-opt=verify-tree]").click()');
    assert.equal((await widget.pulse()).agentIndexTicket,0);
    await clickControl('[data-opt=verify-tree]');
    const check=await widget.pulse();
    assert(check.agentIndexTicket>0);
    assert(await widget.agentIndexActive(check.generation,epoch,request.ticket,check.agentIndexTicket));
    await state({state:'verified',known:3,matched:2,nested:1,archived:1});
    assert.match(await text('.hub-index'),/官方索引匹配 2\/3/);
    assert.doesNotMatch(await text('.hub-index'),/嵌套|归档/);
    await clickControl('[data-opt=index-info]');
    assert.match(await text('.hub-index'),/2\/3.*嵌套 1.*归档 1/);
    await clickControl('[data-opt=index-info]');
    assert(await page('(()=>{const n='+panel+'.querySelector(".panel");return n.scrollWidth<=n.clientWidth+1;})()'),'agent split fits narrow view');
    await page(panel+'.querySelector(".hub-agent-details").click()');
    assert.equal((await widget.pulse()).overview.ticket,request.ticket);
    await clickControl('.hub-agent-details');
    const p=await widget.pulse();
    assert(p.statsQuery && !p.overview && !p.contextTicket);
    assert.deepEqual([p.statsQuery.from,p.statsQuery.to],[detail.start,detail.end-1].map(at=>{
      const d=new Date(at);
      return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
    }));
    assert(!await widget.agentIndexActive(check.generation,epoch,request.ticket,check.agentIndexTicket));
    const ledger=sampleLog(p.id);
    const snapshot=ledger.view(p.statsQuery);
    const response={...ledger.analysis.responses[0],at};
    const analysis={...ledger.analysis,agentStatus:'ready',responses:[response,{...response,agent:'private-child'}]};
    snapshot.localStats=summarize(analysis,ledger.modules,p.statsQuery);
    assert(await widget.update(p.id,snapshot,p.settings,p.epoch));
    assert(await page(panel+'.querySelector(".pt-agent-usage[open] > summary").matches(":focus")'));
    assert.doesNotMatch(await text('.pt-agent-usage'),/private-child/);
    const select=await role('.pt-stats','agent');
    assert(select.settings.includeAgents && select.statsQuery.role==='agent');
    const deliver=async p=>{
      const localStats=summarize(analysis,ledger.modules,p.statsQuery);
      assert(await widget.update(p.id,{...snapshot,localStats},p.settings,p.epoch));
      return localStats;
    };
    assert.equal((await deliver(select)).primary.count,0);
    await deliver(await role('.pt-stats',''));
    await clickControl('.pt-agent-usage summary');
    await clickControl('.pt-agent-windows');
    const direct=await widget.pulse();
    assert(direct.contextTicket>0 && direct.agentWindows && !direct.statsQuery);
    const reply=rows=>widget.update(p.id,{...snapshot,childTicket:direct.contextTicket,children:{rows,omitted:0}},p.settings,p.epoch);
    assert(await reply([]));
    assert(!await page(panel+'.querySelector(".pt-agent-details")?.checkVisibility()'));
    assert(!await page(panel+'.querySelector(".pt-ctx-history").checkVisibility()'));
    assert(await reply([{slot:1,state:'completed',responses:1,total:1234}]));
    // The Hub has switched to a newly opened popover. Wait for its first
    // visible frame before the unchanged pointer hit test below.
    await conn.send('Runtime.evaluate',{expression:`Promise.all(${panel}.querySelector('.panel').getAnimations()
      .filter(a=>a.animationName==='pt-pop-in').map(a=>a.finished)).then(()=>true)`,awaitPromise:true,timeout:1800});
    assert(!await page(panel+'.querySelector(".pt-ctx-history").checkVisibility()'));
    await clickControl('.pt-agent-details');
    const back=await widget.pulse();
    assert(back.statsQuery);
    assert(await widget.update(back.id,snapshot,back.settings,back.epoch));
    assert(await page(panel+'.querySelector(".pt-agent-usage[open] > summary").matches(":focus")'));
    ok('thread split opens anonymous details after async delivery, then direct child windows and back');
    return;
  }
  await clickControl('[data-opt=model-beta]');
  const filtered=await text('.hub-agent-child');
  assert.match(filtered,/20\.00万 Token.*100%/);
  assert.doesNotMatch(filtered,/1 个/,'do not show a full period agent count under a model filter');
  await clickControl('[data-opt=model-beta]');
  const toggle='[data-opt=toggle-filters]',picker='.hub-filters .hub-agents',chip='[data-opt=clear-role]';
  const visible=s=>page(panel+'.querySelector('+JSON.stringify(s)+')?.checkVisibility()');
  assert(await visible(toggle) && !await visible(picker));
  assert(await visible('[data-opt=model]') && await visible('[data-opt=effort]'),'wide primary filters stay visible');
  await clickControl(toggle);
  assert(await visible(picker));
  assert.deepEqual((await widget.pulse()).overview,request,'expanding filters must not issue a query');
  const off=await role('.hub-filters','main');
  assert.equal(off.settings.includeAgents,true);
  assert.equal(off.overview.includeAgents,true);
  assert.equal(off.overview.role,'main');
  assert.equal(off.overview.scan,request.scan);
  assert.equal(await text('.hub-number'),'','a cached preview with children must not appear under the other scope');
  assert(!await send(request));
  assert(await send(off.overview));
  assert.equal(await text('.hub-number'),'1');
  assert.equal(await text('.hub-agent-split'),'');
  assert.equal(await text('[data-opt=model-beta]'),'');
  assert.match(await text(chip),/仅主会话/);
  const childOnly=await role('.hub-filters','agent');
  assert.equal(childOnly.overview.role,'agent');
  assert.equal(childOnly.settings.includeAgents,true);
  assert(!await send(off.overview));
  assert(await send(childOnly.overview));
  assert.equal(await text('.hub-number'),'2');
  assert.match(await text('.hub-card:nth-child(2)'),/30.00万/);
  assert.match(await text('.hub-card:first-child'),/1 个子智能体 · 2 个模型/);
  assert.equal(await text('.hub-agent-split'),'','agent-only mode omits empty parent and 100% rows');
  await clickControl(toggle);
  assert(!await visible(picker) && await visible(chip));
  assert.match(await text(chip),/仅子智能体/);
  await clickControl('[data-opt=drill]');
  const childDay=(await widget.pulse()).overview;
  assert.equal(childDay.role,'agent');
  assert(await send(childDay));
  await clickControl(chip);
  const allDay=(await widget.pulse()).overview;
  assert(!allDay.role && allDay.period==='custom');
  assert(await send(allDay));
  await clickControl('[data-opt=restore]');
  const childBack=(await widget.pulse()).overview;
  assert.deepEqual({...childBack,ticket:childOnly.overview.ticket},childOnly.overview);
  assert(await send(childBack));
  assert(!await visible(picker) && await visible(chip));
  const size=await page('[innerWidth,innerHeight]');
  try {
    await conn.send('Emulation.setDeviceMetricsOverride',{width:520,height:810,deviceScaleFactor:1,mobile:false});
    await afterPaint(conn,120,{width:520,height:810,scale:1});
    assert(await visible(chip) && !await visible(picker) && !await visible('[data-opt=model]'));
    assert(await page(panel+'.querySelector(".panel").scrollWidth<='+panel+'.querySelector(".panel").clientWidth+1'));
    await clickControl(chip);
    const cleared=(await widget.pulse()).overview;
    assert(!cleared.role && cleared.scan===request.scan && cleared.ticket!==childOnly.overview.ticket);
    assert(await send(cleared));
    assert.equal(await page(panel+'.activeElement?.dataset.opt'),'toggle-filters');
    assert.equal(await text(chip),'');
    assert.equal(await text('.hub-number'),'3');
  } finally {
    await conn.send('Emulation.setDeviceMetricsOverride',{width:size[0],height:size[1],deviceScaleFactor:1,mobile:false});
    await afterPaint(conn,120,{width:size[0],height:size[1],scale:1});
  }
  await clickControl(toggle);
  const again=(await role('.hub-filters','agent')).overview;
  assert.equal(again.role,'agent');
  assert(await send(again));
  const on=(await role('.hub-filters','')).overview;
  assert.equal(on.includeAgents,true);
  assert.equal(await text('.hub-number'),'');
  assert(!await send(off.overview));
  assert(await send(on));
  await clickControl(toggle);
  ok('temporary subagent scope reprojects prices and coverage without changing global preferences or accepting stale scans');
  return on;
}

async function checkPeriodComparison(widget,initial,epoch,now) {
  const toggle='[data-opt=compare]',box='.hub-comparison',query=sel=>panel+'.querySelector('+JSON.stringify(sel)+')';
  const text=sel=>page(query(sel)+'.innerText');
  const sample=(when,input,cached,output,model='alpha',effort='high')=>{
    const at=new Date(now);at.setDate(at.getDate()-when);
    return {at:at.toISOString(),model,effort,usage:{input,cached,output,total:input+output,write:0}};
  };
  const current=sample(1,160000,120000,40000),past=sample(9,80000,40000,20000);
  const rates={alpha:{short:{input:10,output:20,cached:1}}};
  const send=(req,responses=[current,past],state={})=>{
    const data=currentOverview({responses},now,bundled.threshold,req);
    return widget.overview(req.ticket,priceOverview({...data,...state},{...bundled,rates,fx:7}),epoch);
  };
  assert(await send(initial));
  assert.match(await text(toggle),/前 7 天/);
  await page(query(toggle)+'.click()');
  assert.equal((await widget.pulse()).overview.compare,undefined);
  await clickControl(toggle);
  const active=await widget.pulse(),req=active.overview;
  assert(req.compare && req.ticket!==initial.ticket && req.scan===initial.scan);
  assert.equal(active.settings.overviewPeriod,'7');
  assert(!await send(initial));
  assert(await send(req));
  assert(await page(query(toggle)+'.matches(":focus")'));
  const values=k=>page('[...'+query(box+' [data-metric='+k+']')+'.querySelectorAll("td")].map(x=>x.innerText)');
  const details=query('.hub-compare-details');
  assert.equal(await page(details+'.open'),false);
  assert.equal(await page(query(box+' table')+'.checkVisibility()'),false);
  assert.match(await text('.hub-shift'),/alpha.*\+100,000/);
  assert.match(await text('.hub-stamp'),/本期 .* · .*上期 /);
  assert(await page(query(box)+'.offsetHeight<=52'),'collapsed comparison occupies one row on desktop');
  const previous=()=>page('[...'+panel+'.querySelectorAll(".hub-card .hub-previous")].map(x=>x.innerText)');
  assert.deepEqual(await previous(),['上期 1','上期 10.00万','上期 50%','上期 ¥5.88']);
  assert.equal(await text('.hub-card:nth-child(2) .hub-number'),'20.00万');
  assert.equal(await page(query('.hub-card:nth-child(2) .hub-previous')+'.title'),'100,000');
  await clickControl('.hub-compare-details > summary');
  assert.equal(await page(details+'.open'),true);
  assert.equal(await page(query(box+' table')+'.checkVisibility()'),true);
  assert.deepEqual(await values('total'),['200,000','100,000','+100%']);
  assert.deepEqual(await values('output'),['40,000','20,000','+100%']);
  assert.deepEqual(await values('rate'),['75%','50%','+25 个百分点']);
  assert.deepEqual(await values('count'),['1','1','0%']);
  assert.equal((await values('cacheDeltaUSD'))[2],'+200%');
  assert.equal(await page(panel+'.querySelectorAll(".hub-value-row > .hub-number + .hub-delta-badge").length'),4);
  assert.equal(await page(query('.hub-card:nth-child(3) .hub-delta-badge')+'.dataset.tone'),'ok');
  assert.equal(await page(query(box+' [data-metric=rate] td:last-child')+'.dataset.direction'),'up');
  assert.equal(await text('.hub-card:nth-child(3) .hub-delta-badge'),'+25 个百分点');
  assert(await send(req,[sample(1,10000,8074,0),sample(9,10000,8068,0)]));
  assert.deepEqual(await values('rate'),['80.74%','80.68%','+0.06 个百分点']);
  assert.equal(await text('.hub-card:nth-child(3) .hub-number'),'80.74%');
  assert.equal((await previous())[2],'上期 80.68%');
  assert.equal(await text('.hub-card:nth-child(3) .hub-delta-badge'),'+0.06 个百分点');
  assert(await send(req,[current,past,sample(2,500,0,0,'beta'),sample(1,1000,0,0,'gamma'),sample(2,1,0,0,'delta')]));
  assert.deepEqual(await page('[...'+query('.hub-shift')+'.querySelectorAll("button")].map(n=>n.innerText.split(" ")[0])'),['alpha','gamma','beta']);
  const topAlpha=query('[data-opt=shift-alpha]');
  await page(topAlpha+'.click()');
  assert.equal(await page(query('[data-opt=model]')+'.value'),'');
  await page(topAlpha+'.focus()');
  for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',
    {type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,...(type==='keyDown'?{text:'\r'}:{})});
  assert.deepEqual(await values('total'),['200,000','100,000','+100%']);
  assert(await page(topAlpha+'.matches(":focus") && '+topAlpha+'.ariaPressed==="true"'));
  await clickControl('[data-opt=shift-alpha]');
  assert.deepEqual(await values('total'),['201,501','100,000','+101.5%']);
  await clickControl('[data-opt=shift-gamma]');
  assert.equal(await page(query('[data-opt=model]')+'.value'),'gamma');
  assert.deepEqual(await values('total'),['1,000','—','—']);
  assert(await page(query('[data-opt=clear-model]')+'.matches(":focus")'));
  await clickControl('[data-opt=clear-model]');
  assert.deepEqual((await widget.pulse()).overview,req);
  ok('top three model shifts filter both periods without another scan, retain focus and reject synthetic activation');
  assert(await send(req,[sample(1,100,25,0),past]));
  assert.equal(await text('.hub-card:nth-child(2) .hub-number'),'100');
  assert.equal(await text('.hub-card:nth-child(2) .hub-previous'),'上期 100,000');
  assert.equal(await page(query('.hub-card:nth-child(3) .hub-delta-badge')+'.dataset.tone'),'warn');
  assert(await send(req));
  assert.match(await text(box),/alpha.*\+100,000/);
  assert.equal(await text('.hub-number'),'1');
  await clickControl('[data-opt=currency-USD]');
  assert.deepEqual(await values('usd'),['$1.32','$0.84','+57.1%']);
  const closeAmounts=[sample(1,12100,0,0),sample(9,12000,0,0)];
  assert(await send(req,closeAmounts));
  assert.deepEqual(await values('total'),['12,100','12,000','+0.8%']);
  assert.deepEqual(await values('usd'),['$0.12','$0.12','+0.8%']);
  await clickControl('.pt-export-menu > summary');
  await clickControl('.pt-json');
  const raw=JSON.parse(await page(query('.pt-preview textarea')+'.value'));
  assert.equal(raw.统计[0]['API 估算（USD）'],.121);
  await clickControl('.pt-cancel');
  const priceBadge=()=>page(query('.hub-price-card .hub-delta-badge')+'?.textContent??null');
  const roundedBadge=await priceBadge();
  assert.equal(await text('.hub-price-card .hub-number'),'$0.12');
  assert.equal(await text('.hub-price-card .hub-previous'),'上期 $0.12');
  assert.match(await text('.hub-compare-raw'),/\$0\.121.*\$0\.12$/);
  assert(await send(req,[sample(1,12100,12100,0),sample(9,12000,12000,0)]));
  assert.deepEqual(await values('cacheDeltaUSD'),['$0.11','$0.11','+0.8%']);
  assert.match(await text('.hub-compare-raw'),/缓存估算价差.*\$0\.1089.*\$0\.108$/);
  assert(await send(req,[sample(1,2,0,0),sample(9,1,0,0)]));
  assert.deepEqual(await values('usd'),['<$0.0001','<$0.0001','+100%']);
  assert.equal(await priceBadge(),null);
  assert.match(await text('.hub-compare-raw'),/\$0\.00002.*\$0\.00001$/);
  assert(await send(req,closeAmounts));
  await clickControl('[data-opt=currency-CNY]');
  assert.deepEqual(await values('usd'),['¥0.85','¥0.84','+0.8%']);
  assert.equal(await priceBadge(),'+0.8%');
  assert.equal(roundedBadge,null,'identical displayed amounts must not have a change badge');
  assert(await send(req));
  assert.deepEqual(await values('usd'),['¥9.24','¥5.88','+57.1%']);
  assert(await send(req,[current,past,sample(8,500,null,200,'old-only','low')]));
  assert.equal(await page(details+'.open'),true);
  assert.deepEqual(await previous(),['上期 2','上期 10.07万']);
  assert.equal(await page(query('.hub-card:nth-child(2) .hub-previous')+'.title'),'100,700');
  assert.match((await values('rate'))[1],/输入覆盖/);
  assert.match((await values('usd'))[1],/1 \/ 2/);
  for(const k of ['rate','usd','cacheDeltaUSD'])assert.equal((await values(k))[2],'—');
  assert.match(await text(box),/覆盖不足的指标不计算变化/);
  assert.equal(await page(panel+'.querySelectorAll(".hub-delta-badge").length'),2);
  await clickControl('[data-opt=model-alpha]');
  assert.equal((await values('rate'))[2],'+25 个百分点');
  await clickControl('[data-opt=model-alpha]');
  const effort=async(key,code)=>{
    await page(query('[data-opt=effort]')+'.focus()');
    for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',
      {type,key,code:key,windowsVirtualKeyCode:code});
  };
  await effort('ArrowDown',40);
  assert.equal((await values('rate'))[2],'+25 个百分点');
  await effort('End',35);
  assert.match(await text(box),/无匹配记录/);
  assert.match(await text('.hub-status'),/没有符合条件的响应[\s\S]*清空筛选/);
  assert.equal(await page(panel+'.querySelectorAll(".hub-overview [data-opt=clear-filters]").length'),1);
  assert.deepEqual(await values('total'),['—','700','—']);
  await clickControl('.hub-status .hub-link');
  assert.equal(await page(query('[data-opt=effort]')+'.value'),'');
  assert.deepEqual(await values('total'),['200,000','100,700','+98.6%']);
  await effort('End',35);
  await effort('Home',36);
  assert.equal((await widget.pulse()).overview.ticket,req.ticket);
  await clickControl('.pt-export-menu > summary');
  await clickControl('.pt-json');
  const frozen=await page(query('.pt-preview textarea')+'.value');
  assert.equal(JSON.parse(frozen).统计[0].响应数,1);
  assert.doesNotMatch(frozen,/old-only|previous|上期/);
  await clickControl('.pt-cancel');
  assert(await send(req,[current,sample(8,0,0,0)]));
  assert.equal((await values('total'))[2],'—');
  assert.match(await text(box),/上期为零/);
  assert(await send(req,[current]));
  assert.match(await text(box),/无匹配记录/);
  for(const state of [{stale:true},{limited:true}]){
    assert(await send(req,[current,past],state));
    assert.match(await text(box),/不完整或已过期/);
    assert.deepEqual(await previous(),[]);
    assert.equal(await page(panel+'.querySelectorAll(".hub-delta-badge").length'),0);
    assert.equal(await page(query('.hub-partial')),null);
    await clickControl('[data-opt=scope-info]');
    assert.match(await text('.hub-note'),state.stale?/刷新失败，显示上次结果/:/部分数据/);
    assert.match(await text('.hub-stamp'),state.stale?/上次成功 .* · 刷新失败/:/部分数据/);
    await clickControl('[data-opt=scope-info]');
    assert.equal((await values('total'))[2],'—');
  }
  await conn.send('Emulation.setDeviceMetricsOverride',{width:320,height:790,deviceScaleFactor:1,mobile:false});
  assert(await send(req));
  assert.equal(await page(details+'.open'),true);
  assert(await page(query(box)+'.scrollWidth<='+query(box)+'.clientWidth+1'));
  await clickControl('.hub-compare-details > summary');
  assert(await send(req,[current,past],{stale:true}));
  assert.equal(await page(details+'.open'),false);
  assert.match(await text(box),/不完整或已过期/);
  await clickControl(toggle);
  const closed=(await widget.pulse()).overview;
  assert.equal(closed.compare,undefined);
  assert.equal(closed.scan,initial.scan);
  assert(!await send(req));
  assert.equal(await page(query(box)),null);
  await conn.send('Emulation.setDeviceMetricsOverride',{width:1100,height:800,deviceScaleFactor:1,mobile:false});
  ok('opt-in comparison reuses a scan, filters both periods, handles missing coverage and zeros, and exports only this period');
  return closed;
}

async function checkHeatMap(widget,{overview,epoch}) {
  const now=+new Date(2026,8,26,12);
  const reports=[
    ['2026-09-01',i=>new Date(2026,8,20+i)],
    ['2025-01-01',i=>new Date(2026,5+i,1)],
    ['2026-09-26',i=>new Date(2026,8,26,7+i)],
    ['2026-07-01',i=>new Date(2026,8,20+i)],
    ['2026-09-20',i=>new Date(2026,8,20+i)],
    ['2025-09-27',i=>new Date(2026,5+i,1)]
  ].map(([from,date])=>{
    const responses=[20,40,60,100].map((input,i)=>({
      at:date(i).toISOString(),
      model:'alpha',usage:{input,output:0,total:input}
    }));
    return currentOverview({responses},now,bundled.threshold,{period:'custom',from,to:'2026-09-26'});
  });
  try {
    for(const [width,dark,accent] of [[1100,false,'blue'],[1100,true,'blue'],[375,true,'blue'],
      [1100,false,'violet'],[375,true,'violet'],[320,false,'blue'],[320,true,'violet']]){
      await page(panel+'.host.dataset.accent='+JSON.stringify(accent));
      await conn.send('Emulation.setDeviceMetricsOverride',{width,height:790,deviceScaleFactor:1,mobile:false});
      await page('document.body.classList.toggle("dark",'+dark+')');
      await widget.pulse();
      await afterPaint(conn,150,{width,height:790,scale:1});
      const samples=[];
      for(const report of reports){
        assert(await widget.overview(overview.ticket,report,epoch));
        samples.push(await page(`(()=>{
          const root=${panel},grid=root.querySelector('.hub-grid'),cells=[...grid.querySelectorAll('button.hub-cell')];
          const {width,height}=cells[0].getBoundingClientRect();
          const ramp=[...root.querySelectorAll('.hub-ramp i')].map(el=>getComputedStyle(el).backgroundColor);
          const ctx=document.createElement('canvas').getContext('2d');
          ramp.forEach((color,i)=>{ctx.fillStyle=color;ctx.fillRect(i,0,1,1);});
          const view=root.querySelector('.hub-usage').dataset.view;
          const columns=grid.querySelector('.hub-axis').querySelectorAll('.hub-hour').length;
          const bars=[...grid.querySelectorAll('.hub-cell i')].map(el=>[parseFloat(el.style.height),el.getBoundingClientRect().height]);
          const axis=grid.querySelector('.hub-y-axis'),peak=root.querySelector('.hub-peak');
          return {view,columns,bars,ratio:width/height,
            locate:root.querySelector('[data-opt=locate-peak]')?.innerText,
            plot:grid.parentElement.clientWidth,axis:axis?.checkVisibility(),peak:peak?.checkVisibility(),
            ticks:axis&&[...axis.children].map(n=>n.textContent),
            fits:grid.scrollWidth<=grid.clientWidth+1,dark:root.querySelector('.panel').classList.contains('dark'),
            matches:cells.every(el=>getComputedStyle(el).backgroundColor===ramp[el.dataset.level]),
            levels:cells.map(el=>+el.dataset.level).filter(Boolean),
            green:ramp.length?[...ctx.getImageData(0,0,ramp.length,1).data].filter((_,i)=>i%4===1):[]};
        })()`));
      }
      const detail=accent+' '+width+'px '+JSON.stringify(samples);
      assert.deepEqual(samples.map(s=>s.view),['calendar','month','quarter','dense','daily','month'],detail);
      assert.deepEqual(samples.map(s=>s.columns),[7,12,24,13,7,12],detail);
      for(const s of samples){
        assert.match(s.locate,s.view==='month'?/2026\/09 · 定位峰值/:s.view==='quarter'?/09\/26 10:00 · 定位峰值/:/09\/23 · 定位峰值/);
        assert(s.fits&&s.ratio>0&&s.ratio<=2.6&&s.dark===dark,detail);
        if(s.view==='calendar')assert(s.ratio>=1&&s.ratio<=1.6,detail);
        assert.deepEqual(s.levels.sort(),[1,2,3,4],detail);
        if(s.view==='calendar'||s.view==='dense'){
          assert(s.matches&&s.green.length===5,detail);
          assert(s.green.slice(1).every((g,i)=>(g-s.green[i])*(dark?1:-1)>=20),detail);
        }else{
          assert.deepEqual([s.axis,s.peak,s.ticks],[s.plot>=320,s.plot<320,['100','50','0']],detail);
          assert.deepEqual(s.bars.map(b=>b[0]),[20,40,60,100],detail);
          assert(s.bars.every(([pct,h])=>h>0&&Math.abs(h/s.bars.at(-1)[1]*100-pct)<1),detail);
        }
      }
    }
  } finally {
    await page('delete '+panel+'.host.dataset.accent');
    await page('document.body.classList.remove("dark")');
    await conn.send('Emulation.setDeviceMetricsOverride',{width:1100,height:800,deviceScaleFactor:1,mobile:false});
    await widget.pulse();
  }
  ok('adaptive day, month and quarter bars, weekday calendars and compact week columns retain their scales in both themes');
  // Size the real plot across the axis breakpoint. Keep the original bars
  // and read the actual numeric ticks, alignment, fonts and available space.
  for(const n of [1,3,101]){
    const odd=structuredClone(reports[4]);
    odd.rows=[{...odd.rows[0],input:n,total:n}];
    assert(await widget.overview(overview.ticket,odd,epoch));
    const axes=await page(`(()=>{
      const root=${panel},plot=root.querySelector('.hub-plot'),axis=plot.querySelector('.hub-y-axis');
      const mid=axis.querySelector('.hub-mid'),style=plot.style.width;
      try {
        return [319,320,321].map(w=>{
          plot.style.width=w+'px';
          const r=axis.getBoundingClientRect(),m=mid?.getBoundingClientRect();
          return {width:plot.clientWidth,axis:axis.checkVisibility(),labels:[...axis.children].map(n=>n.textContent),
            position:m&&r.height?(m.top+m.height/2-r.top)/r.height:null,
            full:[...axis.children].every(n=>n.scrollWidth<=n.clientWidth+1 && parseFloat(getComputedStyle(n).fontSize)>=12),
            fit:plot.scrollWidth<=plot.clientWidth+1&&plot.firstChild.scrollWidth<=plot.firstChild.clientWidth+1,
            exact:plot.querySelector('.hub-cell[data-sample=observed]').getAttribute('aria-label')};
        });
      } finally {plot.style.width=style;}
    })()`);
    assert.deepEqual(axes.map(a=>[a.width,a.axis]),[[319,false],[320,true],[321,true]]);
    for(const a of axes){
      assert(a.fit&&a.full,JSON.stringify(a));
      assert.deepEqual(a.labels,n===1?['1','0']:[String(n),String(Math.round(n/2)),'0']);
      assert(a.exact.includes(' · '+n+' Token'),a.exact);
      if(a.axis&&n>1)assert(Math.abs(a.position-(1-Math.round(n/2)/n))<.001,JSON.stringify(a));
    }
  }
  ok('319/320/321px plots use aligned integer ticks and preserve one, three and 101 tokens');
  const priced=priceOverview(reports[0],{...bundled,fx:7});
  const refresh=async()=>assert(await widget.overview(overview.ticket,priced,epoch));
  const key=async(key,windowsVirtualKeyCode)=>{
    for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',{
      type,key,code:key,windowsVirtualKeyCode,...(key==='Enter'&&type==='keyDown'?{text:'\r'}:{})
    });
  };
  const focus=opt=>page(panel+'.querySelector("[data-opt='+opt+']").focus()');
  const active=()=>page(panel+'.activeElement?.dataset.opt');
  await refresh();
  assert(await page(panel+'.querySelector(".hub-cell[data-sample=missing]")!==null'));
  const selected=()=>page(panel+'.querySelector("[data-opt=mix-day]").value');
  const hover=async d=>{
    const point=await page(`(()=>{
      const cell=${panel}.querySelector('[data-opt="heat-2026-09-${d}"]');
      cell.scrollIntoView({block:'center',behavior:'instant'});
      const r=cell.getBoundingClientRect();
      return {x:r.x+r.width/2,y:r.y+r.height/2};
    })()`);
    await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
  };
  assert.equal(await selected(),'2026-09-23');
  await hover(20);
  assert(await page(panel+'.querySelector(".hub-pinned-label").hidden'));
  assert.match(await page(panel+'.querySelector(".hub-value").textContent'),/^20 Token/);
  assert.equal(await selected(),'2026-09-23');
  await hover('02');
  assert.match(await page(panel+'.querySelector(".hub-coverage:not(.hub-card *)").textContent'),/当前筛选下无记录/);
  assert(await page(panel+'.querySelector("[data-opt=drill]").hidden'));
  await clickControl('[data-opt=heat-2026-09-02]');
  await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:2,y:2});
  assert.equal(await selected(),'2026-09-23');
  assert.match(await page(panel+'.querySelector(".hub-value").textContent'),/^100 Token/);
  assert(await page(panel+'.querySelector(".hub-pinned-label").checkVisibility()'));
  assert.equal((await widget.pulse()).overview.ticket,overview.ticket);
  ok('hover previews without committing, empty dates cannot drill and leaving restores the pinned day');
  await page('window.dgCards='+panel+'.querySelector(".hub-cards")');
  await clickControl('[data-opt=metric-output]');
  assert(await page('window.dgCards==='+panel+'.querySelector(".hub-cards")'),'metric toggle preserves the cards');
  await page('delete window.dgCards');
  assert(await page(panel+'.querySelector(".hub-cell[data-sample=zero]")!==null'));
  assert(!await page(panel+'.querySelector("[data-opt=locate-peak]")'),'a zero series has no peak action');
  assert.equal(await page(panel+'.querySelectorAll(".hub-cell:not([data-level=\\\"0\\\"])").length'),0,
    'real responses with zero output stay at level zero');
  await clickControl('[data-opt=metric-total]');
  await page('window.ptOriginalGrid='+panel+'.querySelector(".hub-grid")');
  assert(await widget.overview(overview.ticket,{...priced,at:new Date(Date.parse(priced.at)+15000).toISOString()},epoch));
  assert(await page('window.ptOriginalGrid==='+panel+'.querySelector(".hub-grid")'),'clock-only refresh keeps the grid');
  await page('delete window.ptOriginalGrid');
  const rates=structuredClone(reports[0]);
  rates.rows.forEach((r,i)=>Object.assign(r,{input:100,total:100,base:100,cached:78+2*i}));
  assert(await widget.overview(overview.ticket,rates,epoch));
  assert(await page(`(()=>{
    const spark=${panel}.querySelector('.hub-card:nth-child(3) .hub-spark');
    const path=spark.querySelector('path[stroke]');
    return spark.querySelector('line') && path.getAttribute('d').includes(' C') && path.getBBox().height>15;
  })()`),'a six point cache rate swing uses the available height');
  assert(await page(`(()=>{
    const spark=${panel}.querySelector('.hub-card .hub-spark'),rect=spark.getBoundingClientRect();
    const read=spark.parentElement.querySelector('.hub-spark-value');
    spark.dispatchEvent(new PointerEvent('pointermove',{clientX:rect.x+rect.width*.5}));
    const readings=[...spark.closest('.hub-cards').querySelectorAll('.hub-spark-value')];
    const synced=()=>readings.length>=3 && readings.filter(el=>el.checkVisibility()).length===1 &&
      readings.filter(el=>getComputedStyle(el.closest('.hub-card').querySelector('.hub-number')).visibility==='visible').length===readings.length-1 &&
      readings.every(el=>
      el.textContent.split(' · ')[0]===read.textContent.split(' · ')[0]);
    const shown=read.checkVisibility() && /^\\d{4}-\\d{2}/.test(read.textContent) && synced();
    spark.dispatchEvent(new PointerEvent('pointerleave'));
    const hidden=!read.checkVisibility();
    spark.focus({preventScroll:true});
    const focused=read.textContent;
    spark.dispatchEvent(new PointerEvent('pointermove',{clientX:rect.x+rect.width}));
    const preview=read.textContent;
    spark.dispatchEvent(new PointerEvent('pointerleave'));
    const restored=read.checkVisibility() && read.textContent===focused && focused!==preview && synced();
    const peer=spark.closest('.hub-cards').querySelector('[data-opt=spark-rate]');
    peer.dispatchEvent(new PointerEvent('pointermove',{clientX:peer.getBoundingClientRect().left}));
    const other=synced() && !read.checkVisibility() && read.textContent!==focused;
    peer.dispatchEvent(new PointerEvent('pointerleave'));
    const returned=synced() && read.textContent===focused;
    spark.blur();
    return shown && hidden && restored && other && returned && readings.every(el=>!el.checkVisibility());
  })()`));
  assert(await widget.overview(overview.ticket,{...rates,rows:rates.rows.slice(0,1)},epoch));
  assert(await page(`(()=>{
    const spark=${panel}.querySelector('.hub-card:nth-child(3) .hub-spark'),dot=spark.querySelector('i').getBoundingClientRect();
    return dot.width>0 && dot.width===dot.height && !spark.querySelector('circle');
  })()`),'a lone cache sample is a round dot independent of the SVG scale');
  await refresh();
  for(const [from,to] of [['currency-CNY','currency-USD'],['metric-total','metric-count']]){
    await focus(from);
    await key('ArrowRight',39);
    assert.equal(await active(),to);
    assert.equal(await page(panel+'.activeElement.getAttribute("aria-pressed")'),'false');
    await key('Enter',13);
    assert.equal(await active(),to);
    assert.equal(await page(panel+'.activeElement.getAttribute("aria-pressed")'),'true');
    await refresh();
    assert.equal(await active(),to);
    await key('Home',36);
    await key('Enter',13);
    assert.equal(await active(),from);
  }
  await key('End',35);
  await key('Tab',9);
  const focused=()=>page(`(()=>{
    const root=${panel},grid=root.querySelector('.hub-grid'),cell=root.activeElement;
    return grid.matches('[role=grid]') && cell.matches('[role=row] > [role=gridcell][tabindex="0"]') &&
      grid.querySelectorAll('[tabindex="0"]').length===1 && getComputedStyle(cell).outlineStyle!=='none' &&
      cell.getAttribute('aria-label')===cell.title &&
      (cell.getAttribute('aria-selected')==='true'||root.querySelector('.hub-preview').textContent.includes(cell.title.slice(5,10).replace('-','/'))) &&
      cell.title||JSON.stringify({active:cell.className,opt:cell.dataset.opt,title:cell.title,
        tip:root.querySelector('.hub-preview').textContent,outline:getComputedStyle(cell).outlineStyle});
  })()`);
  assert.match(await focused(),/^2026-09-23 .*100/);
  await key('ArrowUp',38);
  await key('End',35);
  assert.match(await focused(),/^2026-09-20 .*20/);
  const {nodes}=await conn.send('Accessibility.getFullAXTree');
  assert(nodes.some(n=>n.role?.value==='gridcell'&&/^2026-09-20 .*20/.test(n.name?.value)&&
    n.properties?.some(p=>p.name==='focused'&&p.value.value)),'focused date and amount reach the browser accessibility tree');
  await key('Home',36);
  assert.match(await focused(),/^2026-09-14 /);
  await key('ArrowDown',40);
  await key('ArrowRight',39);
  assert.match(await focused(),/^2026-09-22 .*60/);
  assert.equal(await selected(),'2026-09-23');
  await key('Enter',13);
  assert.equal(await selected(),'2026-09-22');
  assert.equal((await widget.pulse()).overview.ticket,overview.ticket);
  await refresh();
  assert.match(await focused(),/^2026-09-22 .*60/);
  await key('ArrowUp',38);
  await key('ArrowUp',38);
  await key('ArrowUp',38);
  await key('ArrowLeft',37);
  assert.match(await focused(),/^2026-09-01 /,'a partial first week never focuses a blank slot');
  assert(await widget.overview(overview.ticket,reports[1],epoch));
  assert.match(await focused(),/^2026-09 .*100/,'a range change moves the focus to the latest populated month');
  await key('Tab',9);
  assert(!await page(panel+'.activeElement?.closest(".hub-grid")!=null'));
  const years=structuredClone(reports[1]);
  years.start=+new Date(2023,0,1);
  years.rows.forEach((r,i)=>{r.day=(2023+i)+'-06-01';});
  assert(await widget.overview(overview.ticket,years,epoch));
  const monthInView=()=>page(`(()=>{
    const grid=${panel}.querySelector('.hub-grid'),cell=grid.querySelector('[aria-selected=true]');
    const r=grid.getBoundingClientRect(),c=cell.getBoundingClientRect();
    return grid.scrollHeight>grid.clientHeight&&c.top>=r.top-1&&c.bottom<=r.bottom+1;
  })()`);
  assert(await monthInView(),'the latest month must be visible in long histories');
  await clickControl('[data-opt=metric-count]');
  assert(await monthInView(),'switching metrics keeps the selected year in view');
  const coarse={...years,start:+new Date(2026,5,1),end:+new Date(2026,6,1),rows:years.rows.slice(-1)};
  assert(await widget.overview(overview.ticket,coarse,epoch));
  assert(await page(panel+'.querySelector("[data-opt=drill]").hidden'),'a coarsened month cannot recursively reload itself');
  await clickControl('[data-opt=metric-total]');
  ok('currency, metrics and a single heatmap tab stop support keyboard movement, names and focus across repaint');
  const responses=[[7,15,80,20],[7,30,70,30],[7,45,50,10],[8,0,25,235],[9,0,110,0]].map(([hour,minute,input,output])=>({
    at:new Date(2026,8,26,hour,minute).toISOString(),model:minute===45?'unknown':'alpha',
    usage:{input,cached:0,write:0,output,total:input+output}
  }));
  const day=currentOverview({responses},now,bundled.threshold,{period:'today'});
  const locator='[data-opt=locate-peak]',get=(s,expr)=>page(panel+'.querySelector('+JSON.stringify(s)+').'+expr);
  assert(await widget.overview(overview.ticket,priceOverview(day,{...bundled,fx:7,rates:{alpha:{short:{input:10,output:20}}}}),epoch));
  const columns=()=>get('.hub-grid .hub-row','childElementCount');
  const card=()=>get('.hub-cards','innerText');
  const totals=await card();
  assert.equal(await columns(),96);
  await clickControl('[data-opt="heat-2026-09-26 07:30"]');
  assert.equal(await selected(),'2026-09-26 07:30');
  await get('[data-opt=grain-hour]','click()');
  assert.equal(await columns(),96,'synthetic grain change ignored');
  await clickControl('[data-opt=grain-hour]');
  assert.equal(await columns(),24);
  assert.equal(await active(),'grain-hour');
  assert.equal(await selected(),'2026-09-26 07:00');
  assert.match(await get('.hub-value','textContent'),/^260 Token/);
  assert.match(await get(locator,'title'),/并列/);
  assert.match(await get(locator,'textContent'),/08:00/);
  await key('ArrowRight',39);await key('Enter',13);
  assert.equal(await active(),'grain-quarter');
  assert.equal(await selected(),'2026-09-26 07:30','return to the original quarter when possible');
  await clickControl('[data-opt=grain-hour]');
  await get(locator,'click()');
  assert.equal(await selected(),'2026-09-26 07:00','synthetic peak change ignored');
  await clickControl(locator);
  assert.equal(await active(),'heat-2026-09-26 08:00');
  assert.equal(await selected(),'2026-09-26 08:00','the most recent of tied peaks is pinned');
  await clickControl('[data-opt=metric-count]');
  await clickControl(locator);
  assert.equal(await selected(),'2026-09-26 07:00');
  assert.match(await get('.hub-value','textContent'),/^3 /);
  await clickControl('[data-opt=metric-usd]');
  assert.match(await get('.hub-heat-detail .hub-coverage','textContent'),/已计价 2 \/ 3 次/);
  await clickControl('[data-opt=metric-total]');
  await clickControl('[data-opt=grain-quarter]');
  assert.equal(await columns(),96);
  assert.equal(await card(),totals);
  assert.equal((await widget.pulse()).overview.ticket,overview.ticket);
  ok('hourly rollups keep the quarter, price coverage and totals without a scan, while peak follows the metric');
}

// Observe the disposable isolated world only. There must be no live hooks
// between the final gesture and the runner's next removal heartbeat.
async function checkRetirement(w) {
  const track=()=>{
    const listeners=new Map(),leases=new Set(),original=[];
    let scans=0;
    function wrap(object,key,handler) {
      const fn=object[key],own=Object.hasOwn(object,key);
      original.push(()=>{if(own)object[key]=fn;else delete object[key];});
      object[key]=function(...args){return handler(fn.bind(this),...args);};
    }
    for(const owner of [document,window]) {
      wrap(owner,'addEventListener',(fn,type,listener,...args)=>{
        if(!listeners.has(type)) listeners.set(type,new Set());
        listeners.get(type).add(listener);return fn(type,listener,...args);
      });
      wrap(owner,'removeEventListener',(fn,type,listener,...args)=>{
        listeners.get(type)?.delete(listener);return fn(type,listener,...args);
      });
    }
    wrap(window,'setInterval',(fn,...args)=>{const id=fn(...args);leases.add(id);return id;});
    wrap(window,'clearInterval',(fn,id)=>{leases.delete(id);return fn(id);});
    wrap(document,'querySelectorAll',(fn,s)=>{
      if(s.startsWith('nav[role="navigation"]') && s.endsWith('[data-sidebar-nav-list]')) scans++;
      return fn(s);
    });
    globalThis.ptLab={reset(){scans=0;},counts:()=>[[...listeners.values()].reduce((n,set)=>n+set.size,0),leases.size,scans],
      dispose(){for(const restore of original)restore();delete globalThis.ptLab;}};
    return true;
  };
  assert(await w.evaluate('('+track.toString()+')()'));
  const counts=()=>w.evaluate('ptLab.counts()');
  try {
    for(const action of ['remove','safe']) {
      assert(await w.mount());
      await clickControl.settings();
      await clickControl('[data-module=config]');
      const initial=await counts();
      assert(initial[0]===12 && initial[1]===1 && initial[2]>0,JSON.stringify(initial));
      await page('(()=>{const e=document.createElement("div");e.dataset.messageId="fixture";e.id="pt-stream";document.body.append(e)})()');
      await delay(180);
      await w.evaluate('(ptLab.reset(),true)');
      for(let i=0;i<5;i++){
        await page(`(()=>{
          document.getElementById('pt-stream').append(document.createTextNode('x'));
          ${panel}.querySelector('.prefs').dispatchEvent(new Event('scroll',{composed:true}));
        })()`);
        await delay(22);
      }
      await delay(120);
      assert.equal((await counts())[2],0,'stream output and shadow scrolling must not rescan the host');
      await clickControl(action==='remove'?'.pt-remove':'.safe');
      await clickControl(action==='remove'?'.pt-remove':'.safe');
      assert.deepEqual((await counts()).slice(0,2),[0,0]);
      assert.equal(await page(query),null);
      const state=await w.pulse();
      assert.equal(state.action,action);
      assert(!state.active && !state.mounted && !state.id);
      assert.equal(await w.mount(),false);
      assert(await w.remove());
      await page('document.getElementById("pt-stream").remove();document.getElementById("pt-test-rail")?.remove()');
    }
    ok('stream and Shadow DOM scroll isolation, zero listeners or leases before removal and safe-mode receipts');
  } finally {
    await w.remove();
    await w.evaluate('(ptLab.dispose(),true)');
  }
}

// Reuse the production renderer and controller in the disposable world. Drop
// exactly one feature command, keeping the connection and heartbeat healthy.
async function checkFeatureDelivery(widget) {
  const saved=widget.config, evaluate=widget.evaluate, hadRail=await page('!!document.getElementById("pt-test-rail")');
  const q=sel=>panel+'.querySelector('+JSON.stringify(sel)+')';
  const sheets=()=>page(panel+'.adoptedStyleSheets.length');
  const setId=id=>page(pin+'.dataset.aboveComposerConversationId="local:'+id+'"');
  const now=Date.now(), iso=minutes=>new Date(now+minutes*60000).toISOString();
  const push=async(remaining=73)=>{
    const {id,epoch,settings}=await widget.pulse();
    assert.equal(id,A);
    const window={name:'primary',minutes:300,usedPct:100-remaining,remainingPct:remaining,
      resetsAt:iso(90),history:[10,100-remaining],observed:[iso(-10),iso(0)]};
    assert(await widget.update(id,{...data,windows:[{id:'codex',at:iso(0),windows:[window]}]},settings,epoch));
  };
  let fail=false,writes=0,previous;
  widget.evaluate=async function(expression,...args) {
    if(expression.includes('.acceptFeature?.(')){
      writes++;
      previous=expression;
      if(fail){fail=false;throw Error('CDP_COMMAND');}
    }
    return evaluate.call(this,expression,...args);
  };
  try {
    widget.config={...saved,privacy:{...optedIn,history:false,pricing:false,retention:'memory'}};
    assert(await widget.mount());
    await push();
    const base=await sheets();
    assert(!(await widget.pulse()).feature);
    assert.equal(await page(q('.pt-qc-wrap,.dg-requests,.dg-feature-loading')),null);
    await clickControl.openHub();
    assert(!(await widget.pulse()).feature);
    await clickControl('.hub-quota');
    const first=await widget.pulse();
    assert.equal(first.feature?.name,'quota-chart');
    assert.equal(first.quotaRequest.local,false);
    assert.equal(first.quotaRequest.manual,0);
    assert.deepEqual((await widget.pulse()).feature,first.feature,'one pending ticket across heartbeats');
    assert(await page(q('.dg-feature-loading')+'?.checkVisibility()'));
    assert.equal(await page(q('.pt-qc-plot')),null);
    assert.equal(await sheets(),base);
    await clickControl('.hub-home');
    await clickControl('.hub-quota');
    const again=await widget.pulse();
    assert.notEqual(again.feature.ticket,first.feature.ticket);
    assert(!await widget.deliverFeature(first),'closed demand cannot satisfy a later open');
    assert.deepEqual((await widget.pulse()).feature,again.feature);
    await setId(B);
    assert.equal((await widget.pulse()).id,B);
    await setId(A);
    await push();
    await clickControl.openHub();
    await clickControl('.hub-quota');
    const rebound=await widget.pulse();
    assert(rebound.epoch>again.epoch);
    assert(!await widget.deliverFeature(again),'old A cannot draw on the new A');
    assert.equal(await page(q('.pt-qc-plot')),null);
    assert.deepEqual((await widget.pulse()).feature,rebound.feature);
    assert(!await widget.deliverFeature({...rebound,settings:{...rebound.settings,quota:false}}));
    assert(!await widget.deliverFeature({...rebound,feature:{...rebound.feature,name:'../widget.js'}}));
    fail=true;
    assert(!await widget.deliverFeature(rebound));
    assert.equal(fail,false,'the controller attempted exactly the requested feature');
    assert.equal(await sheets(),base);
    const retry='button.dg-feature-retry';
    assert(await page(q(retry)+'?.checkVisibility()'));
    await page(q(retry)+'.click()');
    assert(!(await widget.pulse()).feature,'synthetic retry is ignored');
    assert.equal(await page(q('.pt-qd-number strong')+'.textContent'),'73%');
    await clickControl(retry);
    const retried=await widget.pulse();
    assert.notEqual(retried.feature.ticket,rebound.feature.ticket);
    await push(62);
    const latest=await widget.pulse(), before=writes;
    assert.deepEqual(await Promise.all([widget.deliverFeature(latest),widget.deliverFeature(latest)]),[true,true]);
    assert.equal(writes,before+1,'concurrent consumers share the CDP transfer');
    assert.equal(await sheets(),base+1);
    assert.match(await page(q('.pt-qc-read')+'.textContent'),/62%/);
    assert.equal(await page(q('.dg-feature-loading,.dg-feature-retry')),null);
    assert(!(await widget.pulse()).feature);
    const chart=previous;
    await clickControl('.hub-requests');
    assert.equal(await sheets(),base);
    const history=await widget.pulse();
    assert.equal(history.feature?.name,'request-history');
    assert.equal(history.requests.scope,'thread');
    assert(!await evaluate.call(widget,chart),'a delayed chart cannot reappear on another tab');
    assert(await widget.requestReport(history.generation,history.epoch,history.requests.ticket,
      {at:iso(0),rows:[{at:iso(-1),model:'fixture',input:10,output:5,total:15}],total:1}));
    assert.equal(await page(q('.dg-requests')),null,'a data response does not deliver executable code');
    await clickControl.feature(widget,'request-history',history);
    assert.equal(await page(panel+'.querySelectorAll(".rq-row").length'),1);
    assert(await page(q('.rq-device')+'.disabled'));
    assert.equal(await sheets(),base+1);
    const delivered=writes;
    await clickControl('.hub-quota');
    assert.equal(await page(q('.dg-requests')),null);
    assert(!(await widget.pulse()).feature);
    assert.match(await page(q('.pt-qc-read')+'.textContent'),/62%/);
    await clickControl('.hub-requests');
    assert(!(await widget.pulse()).feature);
    assert(await page(q('.rq-device')+'.disabled'));
    assert.equal(await page(q('.rq-row')),null,'the code cache contains no prior rows');
    assert.equal(writes,delivered);
    await clickControl('.hub-dismiss');
    assert.equal(await sheets(),base);
    ok('cold feature demand, trusted retry, coalescing, latest data, thread-only scope, A-B-A and isolated style cleanup');

    // An isolated, syntactically valid factory can still throw after partially
    // constructing its DOM. Only this mount receives the defective fixture.
    const assets=await readAssets();
    assets.modules.set('request-history',{...assets.modules.get('request-history'),
      factory:'(function broken({parent}){parent.append("partial-row");throw Error("FIXTURE")})'});
    assert(await widget.mount(assets));
    await push();
    await clickControl.openHub();
    await clickControl('.hub-quota');
    const fresh=await widget.pulse();
    assert(fresh.generation>latest.generation);
    assert.equal(fresh.feature?.name,'quota-chart','replacement must use its own version of the chart');
    assert(!await evaluate.call(widget,chart));
    assert.deepEqual((await widget.pulse()).feature,fresh.feature);
    assert(await widget.deliverFeature(fresh));
    const loaded=previous;
    await clickControl('.hub-requests');
    const broken=await widget.pulse();
    assert.equal(broken.feature?.name,'request-history');
    assert(!await widget.deliverFeature(broken));
    assert(!(await widget.pulse()).requests,'no scan while the request view is broken');
    assert.equal(await sheets(),base);
    assert.doesNotMatch(await page(q('.dg-request-panel')+'.textContent'),/partial-row/);
    assert(await page(q(retry)+'?.checkVisibility()'));
    await clickControl('.hub-quota');
    assert.match(await page(q('.pt-qc-read')+'.textContent'),/73%/);
    assert(!(await widget.pulse()).feature);
    assert.equal(await sheets(),base+1);
    ok('throwing feature factory drops partial DOM and styles without losing the companion view or heartbeat');
    assert(await widget.remove());
    assert(!await evaluate.call(widget,loaded));
    assert.equal(await page(query),null);
    assert.equal(await page('typeof globalThis.__codexPowertoolsStage1'),'undefined');
    ok('late module commands cannot cross a hot replacement, escape isolation or restore a disposed widget');

    await page(pin+'.dataset.composerPlacement="home"');
    assert(await widget.mount());
    assert.equal((await widget.pulse()).id,null);
    await clickControl.openHub();
    await clickControl('.hub-requests');
    const denied=await clickControl.feature(widget,'request-history');
    assert(!denied.requests && !denied.overview && !denied.quotaRequest);
    assert(await page(q('.rq-status')+'?.checkVisibility()'));
    assert.match(await page(q('.rq-status')+'.innerText'),/请打开本地对话.*允许跨会话读取/);
    for(const selector of ['.rq-thread','.rq-device','.rq-refresh']) assert(await page(q(selector)+'.disabled'));
    const stillDenied=await widget.pulse();
    assert(!stillDenied.requests && !stillDenied.feature);
    assert.equal(await page(q('.rq-row')),null);
    ok('Home without cross-session permission explains unavailable history without issuing a data ticket');
  } finally {
    delete widget.evaluate;
    await widget.remove();
    widget.config=saved;
    await page('delete '+pin+'.dataset.composerPlacement');
    await setId(A);
    if(!hadRail)await page('document.getElementById("pt-test-rail")?.remove()');
  }
}

async function checkSideTip(widget,session) {
  const tip=panel+'.querySelector(".side-tip")';
  const row='document.getElementById("pt-side-target")';
  const move=(x,y)=>conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
  await move(500,400);
  await page(`(()=>{
    const area=document.createElement('aside'),row=document.createElement('button');
    area.id='pt-side-lab';
    area.style.cssText='position:fixed;left:10px;top:200px;z-index:100;width:150px';
    row.id='pt-side-target';row.dataset.appActionSidebarThreadId='${B}';
    row.style.cssText='width:150px;height:32px';
    const more=document.createElement('button');
    more.textContent='…';more.style.cssText='position:absolute;right:0;width:80px;height:32px';
    area.append(row,more);document.body.append(area);
    ${tip}.style.zoom='1.5';
  })()`);
  try {
    const wake=widget.waitForOverview(null,900,session.wakeRevision);
    await move(27,216);
    assert.equal(await wake,true,'hover wakes the waiting heartbeat');
    const active=await widget.pulse();
    assert.deepEqual(active.sideIds,[B],'native actions overlaying the midpoint leave the title visible');
    assert.equal(await widget.waitForOverview(null,900,session.wakeRevision),true,'wake before registration');
    assert.match(await page(tip+'.textContent'),/正在读取模型/);
    const send=(pulse,id,model)=>widget.updateSidebar([{id,model,effort:'high',modelAt:data.asOf}],
      active.settings,pulse.epoch,pulse.wakeRevision);
    assert(!await send({...active,epoch:active.epoch-1},B,'wrong-epoch'));
    assert(!await send(active,A,'wrong-row'));
    assert(await send(active,B,'model-beta'));
    assert.equal(await page(tip+'.querySelector(".side-tip-model").textContent'),'model-beta');
    assert.equal(await page(tip+'.querySelector(".side-tip-effort").textContent'),'high');
    assert.match(await page(tip+'.textContent'),/最近使用/);
    const hint={id:B,model:'model-beta',effort:'high',modelAt:data.asOf,running:true,
      contextTokens:174624,contextCapacity:272000,contextPct:64.2,private:'PRIVATE'};
    assert(await widget.updateSidebar([hint],active.settings,active.epoch,active.wakeRevision));
    assert.match(await page(tip+'.textContent'),/运行中.*上下文 64\.2% · 17\.46万 \/ 27\.20万/);
    try {
      await conn.send('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'active'}]});
      assert.match(await page('getComputedStyle('+tip+'.querySelector(".side-tip-context span")).backgroundImage'),/conic-gradient/);
    } finally { await conn.send('Emulation.setEmulatedMedia',{features:[]}); }
    assert(await widget.updateSidebar([hint],{...active.settings,sidebarContext:false},active.epoch,active.wakeRevision));
    assert.doesNotMatch(await page(tip+'.textContent'),/运行中|上下文|PRIVATE/);
    assert(await page(`(()=>{const a=${row}.getBoundingClientRect(),t=${tip},b=t.getBoundingClientRect();
      return t.currentCSSZoom>1 && Math.abs(b.left-a.right-8)<=1 && Math.abs(b.top-a.top)<=1 &&
        getComputedStyle(t).pointerEvents==='none';})()`),'scaled tooltip anchored beside row');
    const leave=widget.waitForOverview(null,900,active.wakeRevision);
    await move(110,216);
    assert.equal(await leave,true,'leaving for native menu cancels the read');
    assert.deepEqual((await widget.pulse()).sideIds,[]);
    assert(!await page(tip+'.matches(":popover-open")'));
    await page(row+'.parentElement.style.left="calc(100vw - 160px)"');
    const before=await widget.pulse();
    const focus=widget.waitForOverview(null,900,before.wakeRevision);
    await page(row+'.focus()');
    assert.equal(await focus,true,'focus also requests the row');
    const next=await widget.pulse();
    assert.deepEqual(next.sideIds,[B]);
    assert(!await send(active,B,'stale'),'delayed result from previous hover is rejected');
    assert(await send(next,B,null));
    assert.match(await page(tip+'.textContent'),/暂无本地模型记录/);
    assert(await page(`(()=>{const a=${row}.getBoundingClientRect(),b=${tip}.getBoundingClientRect();
      return b.bottom<=a.top && b.right<=innerWidth;})()`),'flip above the row at the right edge');
    for(const type of ['keyDown','keyUp'])
      await conn.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    assert(!await page(tip+'.matches(":popover-open")'));
    assert.deepEqual((await widget.pulse()).sideIds,[]);
    assert(await page('document.activeElement==='+row));
    assert(!await send(next,B,'late-after-escape'));
    await page(row+'.blur()');
    assert.deepEqual((await widget.pulse()).sideIds,[]);
    ok('hover and focus wake immediately, preserve native menus, handle loading, misses, zoom and late results');
  } finally {
    await page(tip+'.style.removeProperty("zoom");document.getElementById("pt-side-lab").remove()');
  }
}

async function checkRailShortcuts(widget,selector,draft){
  const host='document.querySelector("[data-dg-rail-menu]")';
  const menu=host+'.shadowRoot';
  const key=async(key,code,modifiers=0)=>{
    for(const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
      {type,key,code:key,modifiers,windowsVirtualKeyCode:code,...(key==='Enter'&&type==='keyDown'?{text:'\r'}:{})});
  };
  const right=async target=>{
    const hit=await page('(()=>{const r='+target+'.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
    for(const type of ['mousePressed','mouseReleased'])
      await conn.send('Input.dispatchMouseEvent',{type,...hit,button:'right',clickCount:1});
  };
  const viaKey=async()=>{
    assert(await page('(()=>{const button='+selector+';button.focus({preventScroll:true});return document.activeElement===button})()'),
      'the DexGraft rail entry owns the keyboard gesture');
    await key('F10',121,8);
    assert(await page(host+'?.matches(":popover-open")'),'Shift+F10 shows the shortcut menu');
  };
  const current=()=>page(panel+'.querySelector(".panel").dataset.hub');
  const out=async()=>{
    await clickControl('.hub-dismiss');
    assert(await page('document.activeElement==='+selector));
  };
  const before=await widget.pulse();
  assert([A,B].includes(before.id));
  const other=before.id===A?B:A;
  assert(await widget.update(before.id,{...data,secret:'PRIVATE'},before.settings,before.epoch));
  await page(selector+'.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true}))');
  assert(!await page('!!'+host),'untrusted menu rejected');
  await page('document.addEventListener("contextmenu",()=>window.nativeMenu=true,{once:true})');
  await right(selector+'.previousElementSibling');
  assert(await page('window.nativeMenu'));
  await page('delete window.nativeMenu');
  assert(!await page('!!'+host),'native row keeps its own context menu');
  await right(selector);
  assert(await page(host+'?.matches(":popover-open")'));
  assert.deepEqual(await page('[...'+menu+'.querySelectorAll("button")].map(b=>b.dataset.page)'),
    ['home','requests','stats','quota','summary','compact','settings']);
  assert.equal(await page(menu+'.querySelectorAll("button svg").length'),7);
  const requests=menu+'.querySelector("[data-page=requests]")';
  const shortcutInfo=await readSnapshot(page,{text:requests+'.innerText',
    icon:requests+'.querySelector("svg path").getTotalLength()>0',disabled:requests+'.ariaDisabled'});
  assert.equal(shortcutInfo.text,'请求分析');
  assert(shortcutInfo.icon);
  assert.equal(shortcutInfo.disabled,'false');
  await page(requests+'.click()');
  assert(await page(host+'?.matches(":popover-open")'),'synthetic request shortcut ignored');
  assert(!(await widget.pulse()).requests);
  await clickControl('[data-page=requests]',menu);
  assert.equal(await current(),'requests');
  const thread=await widget.pulse();
  assert.equal(thread.requests?.scope,'thread');
  assert(!thread.release && !thread.overview && !thread.quotaRequest);
  assert(await page(panel+'.querySelector(".hub-requests[aria-pressed=true]").checkVisibility()'));
  await out();
  assert(!await widget.requestReport(thread.generation,thread.epoch,thread.requests.ticket,{rows:[]}));
  // A native focus handler can change the binding as the menu returns focus to the rail.
  await viaKey();
  await key('ArrowDown',40);
  await page('window.ptRailObserved=false;window.ptRailObserver=new MutationObserver(()=>window.ptRailObserved=true);'+
    'ptRailObserver.observe('+panel+'.querySelector(".panel"),{attributeFilter:["data-hub"]});'+
    selector+'.addEventListener("focus",()=>'+pin+'.dataset.composerPlacement="home",{once:true})');
  await key('Enter',13);
  assert.equal((await widget.pulse()).id,null);
  assert.equal(await page('ptRailObserver.disconnect();window.ptRailObserved'),false,'focus change must not open stale requests');
  await page('delete window.ptRailObserved;delete window.ptRailObserver;delete '+pin+'.dataset.composerPlacement');
  assert.equal((await widget.pulse()).id,before.id);
  assert(await widget.update(before.id,{...data,secret:'PRIVATE'},before.settings,(await widget.pulse()).epoch));
  await viaKey();
  assert.equal(await page(menu+'.querySelector("[data-page=summary]").innerText'),'复制会话摘要');
  assert.equal(await page(menu+'.querySelectorAll("[role=separator]").length'),2);
  assert(await widget.evaluate(`(()=>{
    globalThis.ptRailWrites=[];
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText:async text=>{ptRailWrites.push(text);}
    }});
    return true;
  })()`));
  try {
    for(const pageKey of ['summary','compact']){
      const item='[data-page='+pageKey+']';
      assert.equal(await page(menu+'.querySelector("'+item+'").ariaDisabled'),'false');
      await page(menu+'.querySelector("'+item+'").click()');
      assert(await page(host+'?.matches(":popover-open")'));
      await clickControl(item,menu);
      assert(!await page('!!'+host));
      await viaKey();
    }
    const writes=await widget.evaluate('ptRailWrites');
    assert.equal(writes.length,2);
    assert.match(writes[0],/^> Codex 会话摘要.*fixture.*12,500/);
    assert.doesNotMatch(writes[0],/PRIVATE|草稿/);
    assert.equal(writes[1],'/compact');
    const {Ledger}=await import('../src/telemetry.mjs');
    const ledger=new Ledger(before.id);
    let time=Date.UTC(2026,0,1);
    const ingest=(type,payload)=>ledger.ingest(JSON.stringify({timestamp:new Date(time+=500).toISOString(),type,payload}));
    const summary=async()=>{
      const p=await widget.pulse();
      assert(await widget.update(before.id,ledger.view(),p.settings,p.epoch));
      await clickControl('[data-page=summary]',menu);
      await viaKey();
      return widget.evaluate('ptRailWrites.at(-1)');
    };
    ingest('session_meta',{id:before.id});
    for(const [model,total] of [['model-a',30],['model-b',40]]){
      const ids={thread_id:before.id,turn_id:model};
      const usage={input_tokens:total-12,cached_input_tokens:2,output_tokens:12,total_tokens:total};
      ingest('turn_context',{...ids,model});
      if(model==='model-b') {
        const pending=await summary();
        assert.match(pending,/model-b.*上下文 30%.*快照 · 待配对.*上轮 60\.0 tok\/s.*model-a/);
      }
      ingest('token_usage_record',{...ids,response_id:model,model,usage,turn_token_usage:usage,thread_token_usage:usage});
      ingest('event_msg',{...ids,type:'token_count',info:{last_token_usage:usage,total_token_usage:usage,
        model_context_window:100,last_usage_includes_reasoning:true}});
      ingest('event_msg',{...ids,type:'task_complete',duration_ms:200});
      const matched=await summary();
      assert(matched.includes(model) && matched.includes('上下文 '+total+'%'));
      assert.match(matched,/上轮 60\.0 tok\/s$/);
      assert.doesNotMatch(matched,/快照|待配对/);
      if(model==='model-b')assert.doesNotMatch(matched,/model-a/);
    }
    ok('summary flags stale context and names the prior speed model until a new pairing and completion');
    const receipt=panel+'.querySelector(".dg-copy-notice")';
    assert.equal(await page(receipt+'.dataset.tone'),'info');
    assert(await widget.evaluate('(navigator.clipboard.writeText=async()=>{throw Error("DENIED")},true)'));
    await clickControl('[data-page=compact]',menu);
    assert.equal(await page(receipt+'.textContent'),'无法访问剪贴板');
    assert.equal(await page(receipt+'.dataset.tone'),'warn');
    assert(await widget.liveFeedback(true));
    assert.equal(await page(receipt+'.textContent'),'无法访问剪贴板');
    assert(await page(panel+'.querySelector(".dg-update-notice[data-tone=info]").checkVisibility()'));
    await viaKey();
  } finally {await widget.evaluate('delete navigator.clipboard,delete globalThis.ptRailWrites');}
  const state=await widget.pulse();
  assert(state.panelOpen && !state.overview && !state.quotaRequest && !state.release);
  await page(menu+'.querySelector("[data-page=quota]").click()');
  assert(await page(host+'?.matches(":popover-open")'),'untrusted shortcut ignored');
  await clickControl('[data-page=quota]',menu);
  assert.equal(await current(),'quota');
  const quota=await widget.pulse();
  assert(!quota.overview && quota.quotaRequest && !quota.quotaRequest.manual);
  await out();
  await viaKey();
  await key('ArrowDown',40);
  assert(await page(menu+'.activeElement==='+requests));
  await key('ArrowDown',40);
  await key('Enter',13);
  assert.equal(await current(),'stats');
  await out();
  await viaKey();
  await key('End',35);await key('Enter',13);
  assert.equal(await current(),'settings');
  assert(await page(panel+'.querySelector("[data-module=common]").ariaPressed==="true"'));
  assert.equal((await widget.pulse()).release,null,'opening Settings stays offline');
  await clickControl('[data-module=updates]');
  assert.equal((await widget.pulse()).release?.action,'refresh');
  await out();
  await viaKey();
  await key('Escape',27);
  assert(!await page('!!'+host));
  assert(await page('document.activeElement==='+selector));
  await viaKey();
  await page(pin+'.dataset.composerPlacement="home"');
  assert.equal((await widget.pulse()).id,null);
  assert(!await page('!!'+host),'navigation retires open shortcuts');
  await viaKey();
  await key('ArrowDown',40);
  assert(await page(menu+'.activeElement==='+requests+' && '+requests+'.ariaDisabled==="false"'));
  for (const name of ['stats','quota','summary','compact']) {
    await key('ArrowDown',40);
    if(name==='quota')continue;
    const item=menu+'.querySelector("[data-page='+name+'][aria-disabled=true]")';
    assert(await page(menu+'.activeElement==='+item));
    assert.equal(await page(item+'.querySelector("small").textContent'),'仅会话页');
    assert.match(await page(item+'.ariaDescription'),name==='stats'?/本地对话/:/主对话/);
    await key('Enter',13);
    assert(await page(host+'?.matches(":popover-open")'));
  }
  await key('Escape',27);
  await checkSideTip(widget,await widget.pulse());
  const trySide=async(duplicate=false)=>{
    await page(`(()=>{
      const area=document.createElement('aside');
      area.id='pt-home-side';
      area.style.cssText='position:fixed;left:0;top:180px;width:156px;z-index:120';
      const row=document.createElement('button');
      row.dataset.appActionSidebarThreadId='${B}';
      row.style.cssText='width:150px;height:32px;display:block';
      area.append(row);if(${duplicate})area.append(row.cloneNode());
      document.body.append(area);row.focus();
    })()`);
    await delay(210);
    const ids=(await widget.pulse()).sideIds;
    await page('document.getElementById("pt-home-side").remove()');
    return ids;
  };
  assert.deepEqual(await trySide(true),[],'duplicate Home targets never prompt a read');
  await page('location.hash="/remote/example"');
  assert.equal((await widget.pulse()).sessionState,'unsupported');
  assert.deepEqual(await trySide(),[],'remote Home cannot read a local sidebar target');
  await page('location.hash="/thread/'+other+'"');
  assert.equal((await widget.pulse()).sessionState,'conflict');
  assert.deepEqual(await trySide(),[],'a conflict with the local pin still suppresses sidebar reads');
  await page('location.hash=""');
  await page('delete '+pin+'.dataset.composerPlacement');
  assert.equal((await widget.pulse()).id,before.id);
  await page('document.getElementById("pt-test-rail").style.width="80px";location.hash="/chatgpt/example"');
  const idle=await widget.pulse();
  assert(idle.standby && !idle.active && !idle.mounted && !idle.id && !idle.sideIds.length);
  assert(!await widget.update(before.id,data,idle.settings,before.epoch));
  await page('location.hash=""');
  const resumed=await widget.pulse();
  assert(resumed.mounted && resumed.id===before.id && resumed.active && !resumed.standby);
  assert.equal(await page('document.querySelectorAll("[data-pt-stage-one]").length'),1);
  assert.equal(await page('document.querySelector("main [contenteditable=true]").textContent'),draft);
  await page(pin+'.setAttribute("data-chatgpt-composer","")');
  assert((await widget.pulse()).standby,'explicit ChatGPT main editor can keep the same shell URL');
  await page(pin+'.setAttribute("data-work-side-chat","")');
  assert(!(await widget.pulse()).standby,'side chat alone cannot suppress the missing-anchor guard');
  await page(pin+'.removeAttribute("data-work-side-chat");'+pin+'.removeAttribute("data-chatgpt-composer")');
  await page('document.getElementById("pt-test-rail").style.removeProperty("width")');
  await widget.pulse();
  await viaKey();await key('Enter',13);
  assert.equal(await current(),'home');
  await out();
  await viaKey();await clickControl('[data-page=settings]',menu);
  assert.equal(await current(),'settings');
  assert(await page(panel+'.querySelector("[data-module=common]").ariaPressed==="true"'));
  await clickControl('[data-module=privacy]');
  await clickControl('.dg-p-clear');
  const pending=(await widget.pulse()).privacy;
  assert.equal(pending?.action,'clear');
  await out();
  await viaKey();
  assert.equal(await page(requests+'.ariaDisabled'),'true');
  assert.match(await page(requests+'.ariaDescription'),/请等待隐私操作完成/);
  await clickControl('[data-page=requests]',menu);
  assert.deepEqual((await widget.pulse()).privacy,pending);
  assert(!(await widget.pulse()).requests);
  await widget.remove();
  const prior=widget.config;
  widget.config={...prior,privacy:{...optedIn,language:'en',history:false,retention:'memory'},
    settings:{...prior.settings,quota:false}};
  await conn.send('Emulation.setDeviceMetricsOverride',{width:320,height:240,deviceScaleFactor:1,mobile:false});
  await page(pin+'.dataset.composerPlacement="home"');
  await widget.mount();
  assert.deepEqual(await trySide(),[],'history opt-out on Home');
  await viaKey();
  const disabledQuota=menu+'.querySelector("[data-page=quota][aria-disabled=true]")';
  assert.equal(await page(disabledQuota+'.querySelector("small").textContent'),'Off');
  assert.match(await page(disabledQuota+'.ariaDescription'),/Enable this feature/);
  assert.match(await page(menu+'.querySelector("[data-page=summary]").innerText'),/Copy session summary/);
  await key('ArrowDown',40);
  assert(await page(menu+'.activeElement==='+requests));
  assert.equal(await page(requests+'.ariaDisabled'),'true');
  assert.match(await page(requests+'.innerText'),/Request analysis\s*Session pages only/);
  assert.match(await page(requests+'.ariaDescription'),/Open a local chat or allow cross-session access/);
  await key('Enter',13);
  assert(await page(host+'?.matches(":popover-open")'));
  assert(!(await widget.pulse()).requests);
  assert(await page('(()=>{const r='+host+'.getBoundingClientRect();return r.top>=0&&r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight})()'));
  await key('Escape',27);
  await page('delete '+pin+'.dataset.composerPlacement');
  await conn.send('Emulation.setDeviceMetricsOverride',{width:1100,height:800,deviceScaleFactor:1,mobile:false});
  await widget.pulse();
  await viaKey();
  // Chromium may deliver the resize from the previous emulated viewport
  // after keyboard activation. The menu was measured at the new dimensions.
  await page('window.dispatchEvent(new Event("resize"))');
  assert(await page(host+'?.matches(":popover-open")'),'a queued resize must not dismiss a newly measured menu');
  await page('document.dispatchEvent(new Event("scroll"))');
  assert(await page(host+'?.matches(":popover-open")'),'a delayed scroll with the same anchor is harmless');
  await page('document.querySelector("main").dispatchEvent(new Event("scroll"))');
  assert(await page(host+'?.matches(":popover-open")'),'transcript scrolling cannot dismiss the rail menu');
  await conn.send('Emulation.setDeviceMetricsOverride',{width:760,height:580,deviceScaleFactor:1,mobile:false});
  await conn.send('Runtime.evaluate',{expression:'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))',awaitPromise:true});
  assert(!await page('!!'+host),'a real viewport change still retires the menu');
  await viaKey();
  await key('ArrowDown',40);
  await key('Enter',13);
  const local=await clickControl.feature(widget,'request-history');
  assert.equal(local.requests?.scope,'thread','history opt-out retains local requests');
  assert.doesNotMatch(await page(panel+'.querySelector(".dg-requests").innerText'),/Current session only · Cross-session access is off/);
  assert(await page(panel+'.querySelector(".rq-device").disabled'));
  assert.match(await page(panel+'.querySelector(".rq-device").title'),/Allow cross-session access in Privacy/);
  await out();
  await viaKey();
  await widget.remove();
  await conn.send('Emulation.setDeviceMetricsOverride',{width:1100,height:800,deviceScaleFactor:1,mobile:false});
  assert(!await page('!!'+host));
  for(const [overrides,reason] of [
    [{settings:{...prior.settings,usage:false}},/Token 与缓存/],
    [{settings:{...prior.settings,localStats:false}},/用量概览与明细/],
    [{settings:{...prior.settings,enabled:false}},/请先启用统计/],
    [{privacy:{reviewed:false}},/请先检查隐私设置/],
    [{blocked:true},/无法识别配置/],
    [{blocked:true,settings:{...prior.settings,enabled:false}},/无法识别配置/]
  ]){
    widget.config={...prior,...overrides};
    await widget.mount();
    await viaKey();
    assert.equal(await page(requests+'.ariaDisabled'),'true');
    assert.match(await page(requests+'.ariaDescription'),reason);
    await clickControl('[data-page=requests]',menu);
    assert(await page(host+'?.matches(":popover-open")'));
    assert(!(await widget.pulse()).requests);
    await widget.remove();
  }
  for(const feature of ['speed','compaction','modelCache',null]){
    const settings={...prior.settings,localStats:false,modelCache:false,compaction:false,speed:false};
    if(feature)settings[feature]=true;
    widget.config={...prior,settings};
    await widget.mount();
    await viaKey();
    const item=menu+'.querySelector("[data-page=stats]")',name=feature==='modelCache'?'模型对比':'会话分析';
    assert.equal(await page(item+'.ariaDisabled'),String(!feature),String(feature));
    assert.equal(await page(item+'.querySelector("span").firstChild.textContent'),name);
    await clickControl('[data-page=stats]',menu);
    if(feature){
      assert.equal(await current(),'stats');
      const mode=feature==='modelCache'?'model':'motion';
      assert(await page(panel+'.querySelector("[data-opt=session-'+mode+']").ariaPressed==="true"'));
    }else{
      assert(await page(host+'?.matches(":popover-open")'));
      await clickControl('[data-page=settings]',menu);
      assert.equal(await current(),'settings');
    }
    assert.equal(await page(panel+'.querySelector(".hub-stats").hidden'),!feature);
    assert.equal(await page(panel+'.querySelector(".hub-stats").ariaLabel'),name);
    await out();
    await widget.remove();
  }
  ok('session shortcuts and primary navigation agree with only speed, compaction, models or none enabled');
  widget.config=prior;
  const assets=await readAssets();
  const file=assets.file.replace('function createRequestHistory(','function legacyWithoutRequestHistory(');
  assert.notEqual(file,assets.file);
  await widget.mount({...assets,file});
  await viaKey();
  assert.deepEqual(await page('[...'+menu+'.querySelectorAll("button")].map(b=>b.dataset.page)'),
    ['home','stats','quota','summary','compact','settings']);
  await key('End',35);await key('Enter',13);
  assert.equal(await current(),'settings');
  assert.equal(await page(panel+'.querySelector(".hub-requests")'),null);
  assert(await page(panel+'.querySelector("[data-module=updates]").checkVisibility()'));
  await out();
  await widget.remove();
  assert(!await page('!!'+host));
  ok('rail request history respects thread scope, feature switches, privacy and legacy capabilities');
  ok('trusted rail shortcuts, Home hover and intentional ChatGPT standby restore the same draft');
}

async function checkOverviewMenu(widget,clickRail,press) {
  const mountVariant=variantMount(widget);
  const saved=widget.config,q=s=>panel+'.querySelector('+JSON.stringify(s)+')';
  const original=await page('[document.body.classList.contains("dark"),document.querySelector("main").style.zoom]');
  const resize=(width,height=790,deviceScaleFactor=1)=>
    conn.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false});
  const selector='.hub-filters .pt-export-menu';
  const focused=()=>page(panel+'.activeElement.dataset.opt');
  const dates=['2024-10-01','2024-10-11'];
  try {
    for(const language of ['zh-CN','en'])for(const dark of [false,true]){
      const en=language==='en',accentTheme=dark?'violet':'blue';
      const labels=en?['Download JSON','Download CSV','Preview JSON','Preview CSV','Copy Markdown brief']:
        ['下载 JSON','下载 CSV','预览 JSON','预览 CSV','复制 Markdown 简报'];
      const brief=en?'Statistics only, no chat text · Markdown may include changes from the previous period.':
        '仅含统计，不含对话正文 · Markdown 简报可含上期变化。';
      const scope=en?'JSON and CSV cover this period only. Projects use anonymous numbers.':'JSON 和 CSV 仅含本期。项目使用匿名编号。';
      await resize(1100,800);
      await page('document.body.classList.toggle("dark",'+dark+');document.querySelector("main").style.zoom=1');
      widget.config={...saved,privacy:{...optedIn,language},settings:{...saved.settings,accentTheme}};
      await mountVariant();
      await clickRail();
      await page(q('[data-opt=days]')+'.focus()');
      await press('End',35);
      for(const [i,name] of ['from','to'].entries())await page(q('[data-opt='+name+']')+'.value="'+dates[i]+'"');
      await clickControl('[data-opt=apply]');
      const {overview,epoch}=await widget.pulse();
      assert.deepEqual([overview.scope,overview.period,overview.from,overview.to],['device','custom',...dates]);
      const report=currentOverview({responses:[{at:new Date(2024,9,6,12).toISOString(),model:'alpha',
        usage:{input:100,cached:80,output:20,total:120}}]},+new Date(2024,9,12),bundled.threshold,overview);
      report.projects=[{id:'p1',label:'SyntheticWorkspace'}];
      report.byProject=report.rows.map(row=>({...row,projectId:'p1',activeCount:1}));
      assert(await widget.overview(overview.ticket,report,epoch));
      // Derive viewport widths from the real scrollbar gutters. Leave the panel's positioning code in charge.
      let gutter;
      for(const [size,dpr=1,zoom=1] of [[320],[340],[355],[375],[400,1.5,1.25],[443,2,1.1],[559],[560],[561]]){
        const breakpoint=size>=559,width=breakpoint?size+gutter:size;
        const label=[language,accentTheme,width+'px',zoom+' zoom',dpr+'x'].join(' ');
        await page('document.querySelector("main").style.zoom='+zoom);
        await resize(width,790,dpr);
        await widget.pulse();
        await clickControl(selector+' > summary');
        const sample=await page(`(()=>{
          const root=${panel},box=root.querySelector('.panel'),filters=root.querySelector('.hub-filters');
          const menu=filters.querySelector('.pt-export-menu'),bar=menu.querySelector('.pt-toolbar');
          const notice=bar.querySelector('.pt-export-scope'),buttons=[...bar.querySelectorAll('button')];
          const brief=bar.querySelector('.pt-brief-scope');
          const receipt=filters.querySelector('.hub-brief');
          const fits=n=>n.scrollWidth<=n.clientWidth+1;
          const inside=(r,b)=>r.left>=b.left-1 && r.right<=b.right+1 && r.top>=b.top-1 && r.bottom<=b.bottom+1;
          const readable=n=>{
            const area=n.getBoundingClientRect(),range=document.createRange();
            range.selectNodeContents(n);
            const lines=[...range.getClientRects()];
            return n.checkVisibility({opacityProperty:true,visibilityProperty:true}) && parseFloat(getComputedStyle(n).fontSize)>=12 &&
              fits(n) && n.scrollHeight<=n.clientHeight+1 && inside(area,bar.getBoundingClientRect()) &&
              lines.length>0 && lines.every(line=>line.width>0 && inside(line,area));
          };
          const hit=n=>{
            const r=n.getBoundingClientRect(),y=r.top+r.height/2;
            return !n.disabled && [r.left+5,r.left+r.width/2,r.right-5].every(x=>
              document.elementFromPoint(x,y)===root.host && n.contains(root.elementFromPoint(x,y)));
          };
          return {width:box.clientWidth,viewport:innerWidth,dpr:devicePixelRatio,zoom:box.currentCSSZoom,
            accent:root.host.dataset.accent,dark:box.classList.contains('dark'),open:menu.open,
            receipt:receipt?.checkVisibility() && receipt.innerText,
            scope:notice.innerText,labels:buttons.map(b=>b.innerText),collapsed:filters.querySelector('.hub-filter-toggle').checkVisibility(),
            brief:brief.innerText,
            visible:inside(bar.getBoundingClientRect(),box.getBoundingClientRect()) && [notice,brief,...buttons].every(readable),
            targets:buttons.every(hit),overflow:[document.documentElement,box,filters,bar].map(n=>n.scrollWidth-n.clientWidth)};
        })()`);
        const detail=label+' '+JSON.stringify(sample);
        assert(sample?.open && sample.visible && sample.targets && sample.overflow.every(n=>n<=1),detail);
        assert.deepEqual([sample.viewport,sample.dpr,sample.accent,sample.dark],[width,dpr,accentTheme,dark],detail);
        assert(Math.abs(sample.zoom-zoom)<.001,detail);
        // The 375px action just copied a brief. Its live receipt must not push
        // a reopened menu outside the panel, even on the negative scroll side.
        if(size===400)assert.equal(sample.receipt,en?'Markdown brief copied':'已复制 Markdown 简报',detail);
        if(size===375)gutter=width-sample.width;
        if(breakpoint)assert.deepEqual([sample.width,sample.collapsed],[size,size<=560],detail);
        assert.equal(sample.scope,scope,detail);
        assert.equal(sample.brief,brief,detail);
        assert.deepEqual(sample.labels,labels,detail);
        if(process.env.DEXGRAFT_LAYOUT_TRACE==='1')console.log('export layout',detail);
        for(const name of ['pt-save-json','pt-save-csv','pt-json','pt-csv','pt-markdown']){
          await press('Tab',9);
          assert.equal(await focused(),name,detail);
        }
        await press('Escape',27);
        assert.equal(await focused(),'pt-export-menu',detail);
        assert.equal(await page(q(selector)+'.open'),false,detail);
        if(size===375){
          for(const format of ['json','csv']){
            await press('Enter',13);
            await clickControl(selector+' .pt-'+format);
            assert(await page(q('.pt-preview')+'.innerText.includes('+JSON.stringify(scope)+')'),detail);
            const value=await page(q('.pt-preview textarea')+'.value');
            assert.doesNotMatch(value,/SyntheticWorkspace/);
            if(format==='json')assert(JSON.parse(value)[en?'Statistics':'统计'].length>0);
            else assert.match(value,/^\uFEFF"/);
            await press('Escape',27);
            assert.equal(await focused(),'pt-export-menu',detail);
          }
          assert(await widget.evaluate(`Object.defineProperty(navigator,'clipboard',{configurable:true,
            value:{writeText:async text=>{globalThis.ptMenuBrief=text;}}}),true`));
          try {
            await press('Enter',13);
            await clickControl(selector+' .pt-markdown');
            const text=await widget.evaluate('globalThis.ptMenuBrief');
            assert.match(text,/2024-10-01.*2024-10-11/);
            assert.doesNotMatch(text,/SyntheticWorkspace/);
          } finally {await widget.evaluate('delete navigator.clipboard,delete globalThis.ptMenuBrief');}
        }
        assert.deepEqual((await widget.pulse()).overview,overview,detail);
      }
      // The same gallery with a live project snapshot now has optional filters
      // on desktop too. Keep primary controls in view across the breakpoint.
      assert(await widget.overview(overview.ticket,{...report,projectSnapshot:361},epoch));
      for(const size of [560,561]){
        await resize(size+gutter);
        await widget.pulse();
        const toggle='[data-opt=toggle-filters]',project='[data-opt=project]';
        const shown=field=>page(q(field)+'.checkVisibility()');
        assert(await shown(toggle) && !await shown(project));
        assert.equal(await shown('[data-opt=model]'),size>560);
        assert.equal(await page(q(toggle)+'.innerText'),size>560?(en?'More filters':'更多筛选'):(en?'Filters':'筛选'));
        await clickControl(toggle);
        assert(await shown(project) && await shown('[data-opt=effort]'));
        await page(q(project)+'.focus()');
        await press('Escape',27);
        assert.equal(await focused(),'toggle-filters');
        assert(!await shown(project) && await shown(selector+' > summary'));
        assert.deepEqual((await widget.pulse()).overview,overview);
      }
      await widget.remove();
    }
  } finally {
    widget.config=saved;
    await widget.remove();
    await page('document.body.classList.toggle("dark",'+original[0]+');document.querySelector("main").style.zoom='+JSON.stringify(original[1]));
    await resize(1100,800);
  }
  ok('overview export scope, labels, pointer targets, keyboard and focus across 36 bilingual theme and width cases');
}

async function checkPriceAccess(widget,clickRail,press) {
  const mountVariant=variantMount(widget);
  const saved=widget.config,q=s=>panel+'.querySelector('+JSON.stringify(s)+')';
  try {
    for(const pricing of [false,true])for(const priceUpdates of [false,true]){
      const settings={...saved.settings,priceUpdates,currency:'USD',budgetEnabled:true,budgetAmount:'20',budgetCurrency:'CNY'};
      widget.config={...saved,settings,privacy:{...optedIn,pricing}};
      await mountVariant();
      await clickRail();
      const {overview,epoch}=await widget.pulse();
      const data=currentOverview({responses:[]},Date.now(),bundled.threshold,overview);
      assert(await widget.overview(overview.ticket,priceOverview(data,bundled),epoch));
      await clickControl('[data-opt=prices]');
      assert.match(await page(q('.hub-prices')+'.innerText'),/1 美元|暂无可用汇率/);
      const on=pricing && priceUpdates;
      const action=q(on?'[data-opt=update-prices]':'[data-opt=price-settings]');
      assert.match(await page(q('.hub-prices')+'.innerText'),on?/联网更新已开启/:/联网更新已关闭/);
      assert(await page(action+'?.checkVisibility()'));
      await page(action+'.click()');
      assert.deepEqual((await widget.pulse()).overview,overview);
      if(on){
        await clickControl('[data-opt=update-prices]');
        assert.equal((await widget.pulse()).overview.reprice,1);
      }else{
        assert.equal(await page(q('[data-opt=update-prices]')),null);
        assert.match(await page(action+'.innerText'),pricing?/显示设置/:/隐私设置/);
        await page(action+'.focus()');await press('Enter',13);
        const focus=pricing?'[name=priceUpdates]':'.dg-p-pricing';
        assert(await page(panel+'.activeElement==='+q(focus)),focus);
        const next=await widget.pulse();
        assert(!next.overview && !next.privacy && !next.dirty);
        assert.equal(next.settings.priceUpdates,priceUpdates);
        if(pricing){
          await clickControl('[data-module=privacy]');
          const link='.dg-privacy .pt-agent-permission';
          assert.match(await page(q(link)+'?.innerText || ""'),/显示/);
          await page(q(link)+'.click()');
          assert(await page(q('.dg-p-pricing')+'.checked'));
          await clickControl(link);
          assert(await page(panel+'.activeElement==='+q(focus)));
          assert(!(await widget.pulse()).dirty);
          await clickControl('[name=priceUpdates]');
          assert.equal((await widget.pulse()).settings.priceUpdates,true);
          await clickControl('[data-module=privacy]');
          assert(!await page(q(link)+'?.checkVisibility()'));
        }
        assert.equal(await page(q('.dg-p-pricing')+'.checked'),pricing);
        if(!pricing){
          await clickControl('.dg-p-pricing');
          assert(!await page(q('.dg-privacy .pt-agent-permission')+'?.checkVisibility()'),'an unsaved grant cannot activate a price shortcut');
          await clickControl('.dg-p-pricing');
        }
        assert(!(await widget.pulse()).privacy);
      }
      await widget.remove();
    }
  }finally{widget.config=saved;await widget.remove();}
}

async function checkRailCenter(widget) {
  const saved=widget.config;
  const settings={...saved.settings,currency:'CNY'}; // Exercise the CNY -> USD transition on either system locale.
  const selector='document.querySelector("[data-pt-rail-entry]")';
  await page('document.getElementById("pt-test-rail")?.remove()');
  await page('document.querySelector("main").hidden=true');
  await page('document.body.insertAdjacentHTML("afterbegin",'+JSON.stringify(rail)+')');
  try {
    widget.config={...saved,settings};
    await widget.mount();
    const detached=await widget.pulse();
    assert.equal(detached.sidebarMounted,true);
    assert.equal(detached.composerMounted,false);
    assert(detached.mounted && !detached.id && !detached.kind && !detached.overview);
    assert.equal(await page(query),null);
    const press=async(key,code,modifiers=0)=>{
      for(const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
        {type,key,code:key,modifiers,windowsVirtualKeyCode:code,...(key==='Enter'&&type==='keyDown'?{text:'\r'}:{})});
    };
    await page(selector+'.focus()');
    await press('F10',121,8);
    const menu='document.querySelector("[data-dg-rail-menu]").shadowRoot';
    const requestItem=menu+'.querySelector("[data-page=requests]")';
    assert.equal(await page(menu+'.host.dataset.accent'),detached.settings.accentTheme);
    assert(await page(`(()=>{
      const menu=${menu},probe=document.createElement('span');
      probe.style.color=getComputedStyle(menu.host).getPropertyValue('--accent');
      return probe.style.color && getComputedStyle(menu.activeElement).outlineColor===probe.style.color &&
        [...menu.querySelectorAll('button')].every(b=>b.offsetHeight>=24);
    })()`),'sidebar menu uses current accent and accessible targets');
    assert.equal(await page(requestItem+'?.ariaDisabled'),'false','sidebar alone can open authorized device requests');
    assert(!(await widget.pulse()).requests);
    await press('ArrowDown',40);
    assert(await page(menu+'.activeElement==='+requestItem));
    await press('Enter',13);
    const device=await clickControl.feature(widget,'request-history');
    assert.equal(device.requests?.scope,'device');
    assert(!device.id && !device.release && !device.overview && !device.quotaRequest);
    assert.match(await page(panel+'.querySelector(".dg-requests").innerText'),/本机统计 · 可能含多个账号/);
    await press('Escape',27);
    assert.equal(await page(query),null);
    assert(await page('document.activeElement==='+selector));
    assert(!await widget.requestReport(device.generation,device.epoch,device.requests.ticket,{rows:[]}));
    ok('sidebar-only keyboard opens authorized device requests without loading overview or accepting stale data');
    const clickRail=async()=>{
      const hit=await page('(()=>{const b='+selector+';if(b?.previousElementSibling.textContent!=="更多")return null;'+
        'const r=b.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;'+
        'return b.contains(document.elementFromPoint(x,y))?{x,y}:null})()');
      assert(hit);
      for(const type of ['mousePressed','mouseReleased'])
        await conn.send('Input.dispatchMouseEvent',{type,...hit,button:'left',clickCount:1});
    };
    if (group!=='light') {
      await widget.remove();
      await checkPriceAccess(widget,clickRail,press);
      ok('all price consent and preference combinations reach only the missing control or a permitted refresh');
      await widget.mount();
    }
    await clickRail();
    const p=await widget.pulse();
    assert.equal(p.overview?.scope,'device');
    assert(await page(panel+'.querySelector(".hub-overview").checkVisibility()'));
    await checkNoStatusFooter();
    assert(await page(panel+'.querySelector(".hub-stats").hidden'));
    assert.equal(await page(selector+'.getAttribute("aria-expanded")'),'true');
    if (group!=='light') {
      const now=Date.now(),at=new Date(now).toISOString();
      const usage={input:100000,cached:80000,write:5000,output:2500,reasoning:1200,total:102500};
      const report=currentOverview({responses:[{at,model:'gpt-6.3-astra',usage},{at,model:'unknown-model',usage}]},now,bundled.threshold);
      const send=(book,retryAt)=>widget.overview(p.overview.ticket,priceOverview(report,book,false,retryAt),p.epoch);
      const money=()=>page(panel+'.querySelector(".hub-price-card .hub-number").textContent');
      assert(await send({...bundled,fx:7}));
      assert.equal(await money(),'¥2.11');
      const summary=()=>page(panel+'.querySelector(".hub-price-card").innerText');
      const prices=()=>page(panel+'.querySelector(".hub-prices").innerText');
      const hint=()=>page(panel+'.querySelector(".hub-price-card .hub-number").title');
      assert.match(await hint(),/已计价 1 \/ 2 次/);
      assert.match(await summary(),/部分计价[\s\S]*已计价 1 \/ 2 次/);
      assert.doesNotMatch(await summary(),/缓存价差|Token 覆盖|单价 \d|1 美元|缺模型|未计入/);
      await page('window.dgGrid='+panel+'.querySelector(".hub-grid")');
      await clickControl('[data-opt=prices]');
      assert(await page('window.dgGrid==='+panel+'.querySelector(".hub-grid")'),'prices preserve the grid');
      await page('delete window.dgGrid');
      assert.match(await prices(),/已计价 1 \/ 2 次[\s\S]*Token 覆盖 50%/);
      assert.match(await prices(),/缓存估算价差\s*¥/);
      assert.match(await prices(),/缺模型或单价 1 次未计入/);
      assert.match(await prices(),/单价 \d{4}-\d\d-\d\d.*1 美元 ≈ 7 元/);
      const tariffs=()=>page(panel+'.querySelector(".hub-tariffs").innerText');
      assert.doesNotMatch(await tariffs(),/gpt-6\.1-terra|gpt-5\.2-codex/);
      await clickControl('[data-opt=all-prices]');
      assert.match(await tariffs(),/gpt-6\.1-terra/);
      assert.match(await tariffs(),/gpt-5\.2-codex/);
      assert.equal(await money(),'¥2.11');
      await clickControl('[data-opt=all-prices]');
      assert.doesNotMatch(await tariffs(),/gpt-6\.1-terra|gpt-5\.2-codex/);
      const id='gpt-6.3-astra',fallback={...bundled.rates[id],builtin:bundled.date};
      assert(await send({...bundled,source:'cache',fx:7,rates:{...bundled.rates,[id]:fallback}}));
      assert.match(await tariffs(),/gpt-6\.3-astra \*/);
      assert.match(await prices(),/\* 内置快照 · \d{4}-\d\d-\d\d/);
      await clickControl('[data-opt=prices]');
      assert(await send({...bundled,fx:null,fxError:true,fxIssue:'TIMEOUT'}));
      assert.equal(await money(),'—');
      assert.match(await hint(),/暂无可用汇率/);
      assert.match(await hint(),/更新失败/);
      assert.doesNotMatch(await summary(),/沿用|缓存价差/);
      assert(await send({...bundled,fx:7}));
      await clickControl('[data-opt=currency-USD]');
      assert.equal(await money(),'$0.30');
      assert.equal((await widget.pulse()).settings.currency,'USD');
      await clickControl('[data-opt=prices]');
      assert.match(await page(panel+'.querySelector(".hub-tariffs").innerText'),/\$40\.00/);
      await clickControl('[data-opt=update-prices]');
      const after=await widget.pulse();
      assert.equal(after.overview.ticket,p.overview.ticket);
      assert.equal(after.overview.reprice,1);
      const old={...bundled,source:'cache',priceAt:now-1000,fxError:true,fxIssue:'TIMEOUT'};
      assert(await send({...old,priceError:true,priceIssue:'HTTP_403'},Date.now()+1500));
      const disabled=()=>page(panel+'.querySelector("[data-opt=update-prices]").disabled');
      assert.match(await prices(),/单价更新失败.*HTTP 403.*代理/);
      assert.match(await prices(),/更新失败.*沿用/);
      assert.match(await prices(),/整次按长档计价[\s\S]*未计工具费/);
      assert.match(await prices(),/上次更新成功.*单价/);
      assert.doesNotMatch(await prices(),/汇率更新失败/);
      assert(await disabled());
      assert.match(await prices(),/秒后可更新/);
      await delay(1800);
      assert(!await disabled());
      assert(await send({...old,priceError:true,priceIssue:'FORMAT'}));
      assert.match(await prices(),/数据校验失败/);
      await clickControl('[data-opt=prices]');
      assert.match(await hint(),/更新失败.*沿用/);
      await clickControl('[data-opt=prices]');
      await clickControl('[data-opt=currency-CNY]');
      assert.match(await prices(),/汇率更新失败.*超时/);
      await clickControl('[data-opt=currency-USD]');
      assert(await send({...bundled,source:'live',priceAt:now}));
      assert.doesNotMatch(await prices(),/更新失败/);
      assert.match(await prices(),/在线/);
      ok('price errors are source-specific, retry countdown clears, and the last good estimate survives recovery');
      assert.equal(await money(),'$0.30');
      await checkModelShares(widget,p,now);
      assert(await send({...bundled,fx:7}));
      await clickControl('[data-opt=metric-usd]');
      await clickControl('[data-opt=model-unknown-model]');
      assert.equal(await money(),'—');
      await clickControl('[data-opt=currency-CNY]');
      ok('API estimate in CNY and USD, partial coverage, rate breakdown, refresh without rescanning and unpriced model filter');
    }
    await clickControl('.hub-settings');
    assert(await page(panel+'.querySelector(".prefs [name=enabled]").checkVisibility()'));
    await checkNoStatusFooter();
    assert(!await widget.overview(p.overview.ticket,{rows:[]},p.epoch));
    await page('document.body.classList.toggle("dark")');
    await widget.pulse();
    assert.equal(await page(panel+'.querySelector(".panel").classList.contains("dark")'),await page('document.body.classList.contains("dark")'));
    await page('document.body.classList.toggle("dark")');
    await widget.pulse();
    await checkReleasePanel({widget,conn,page,panel,selector,clickRail,click:clickControl,ok});
    await clickControl('.hub-dismiss');
    assert.equal(await page(query),null);
    assert(await page('document.activeElement==='+selector));
    assert.equal(await page(selector+'.getAttribute("aria-expanded")'),'false');
    assert.equal((await widget.pulse()).overview,null);
    assert(await widget.remove());
    assert.equal(await page(selector),null);
    ok('sidebar More opens overview and settings without an editor, discards late data, restores focus and removes cleanly');
    if(group==='rail-tools')return;
    await page('document.querySelector("main").hidden=false');
    await conn.send('Emulation.setDeviceMetricsOverride',{width:1100,height:800,deviceScaleFactor:1,mobile:false});
    widget.config={...saved,settings:{...settings,quota:true}};
    await widget.mount();
    const session=await widget.pulse();
    assert.equal(session.kind,'composer');
    assert.equal(session.composerMounted,true);
    if(group!=='light') await checkSideTip(widget,session);
    const draft='尚未发送的草稿';
    const editor='document.querySelector("main [contenteditable=true]")';
    await page(editor+'.textContent='+JSON.stringify(draft));
    const check=async (expected,step)=>{
      await delay(85);
      const shown=await page('(()=>{const p='+panel+'.querySelector(".panel");'+
        'return !p.hidden && p.matches(":popover-open")?p.dataset.hub:null})()');
      assert.equal(await page(editor+'.textContent'),draft);
      assert.equal((await widget.pulse()).epoch,session.epoch);
      assert.equal(shown,expected,step+' · host focus redirects '+await page('window.ptRedirects||0'));
    };
    await clickRail();
    await check('home','open from sidebar');
    if(group!=='light') await checkHeatMap(widget,await widget.pulse());
    // Capture phase simulates a host which acts before bubble guards. These
    // listeners live in the page world, not the isolated widget world.
    await page('(()=>{window.ptRedirects=0;window.ptHostEvents=new AbortController();const host='+query+',editor='+editor+';'+
      'window.ptBubbled=[];for (const type of ["pointerdown","mousedown","click"])'+
      'document.addEventListener(type,e=>{if(e.composedPath().includes(host))window.ptBubbled.push(type)},'+
      '{signal:window.ptHostEvents.signal});'+
      'const reclaim=()=>{window.ptRedirects++;editor.focus({preventScroll:true})};'+
      'window.ptReclaim=(type,ms=0)=>{const listener=e=>{if(!e.isTrusted||!e.composedPath().includes(host))return;'+
      'document.removeEventListener(type,listener,true);if(ms)setTimeout(reclaim,ms);else reclaim()};'+
      'document.addEventListener(type,listener,{capture:true,signal:window.ptHostEvents.signal})};})()');
    await page('window.ptReclaim("mousedown")');
    await clickControl('.hub-quota');
    await check('quota','mousedown redirected into editor while choosing quota');
    assert.equal(await page('window.ptRedirects'),1);
    await page('window.ptReclaim("click")');
    await clickControl('.hub-settings');
    await check('settings','focus restored to composer during settings switch');
    assert.equal(await page('window.ptRedirects'),2);
    await clickControl('.pt-search input');
    assert(await page(panel+'.activeElement==='+panel+'.querySelector(".pt-search input")'));
    await conn.send('Input.insertText',{text:'圆环直径'});
    assert.equal(await page(panel+'.querySelector(".pt-search input").value'),'圆环直径');
    assert(await page(panel+'.querySelector("[name=ringSize]").checkVisibility()'));
    await check('settings','search accepts Chinese input without touching draft');
    await clickControl('.hub-home');
    await page('window.ptReclaim("pointerdown",30)');
    await clickControl('select[data-opt=days]');
    await check('home','asynchronous editor focus after selector click');
    assert.equal(await page('window.ptRedirects'),3);
    const key=async (key,code)=>{
      for (const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
        {type,key,code:key,windowsVirtualKeyCode:code});
    };
    const period=panel+'.querySelector("select[data-opt=days]")';
    const selectedPeriod=()=>page(panel+'.querySelector(".hub-periods button[aria-pressed=true]")?.dataset.opt');
    const periods=()=>page(`[...${panel}.querySelectorAll('.hub-periods button,select[data-opt=days] option:enabled')]
      .map(n=>n.dataset.opt?.slice(7)??n.value)`);
    assert.deepEqual(await periods(),['today','7','30','week','month','yesterday','24h','3','cycle','all','custom']);
    assert.equal(await selectedPeriod(),'period-7');
    assert.equal(await page(period+'.value'),'');
    assert.equal(await page(period+'.selectedOptions[0].textContent'),'更多');
    await clickControl('select[data-opt=days]');
    await key('ArrowDown',40);
    await key('Enter',13);
    await check('home','choosing a period from the native selector');
    assert.equal(await page(period+'.value'),'week');
    assert.equal(await selectedPeriod(),undefined);
    assert.deepEqual(await page('window.ptBubbled'),[],'panel gestures must not reach editor handlers');
    await key('Escape',27);
    await check(null,'Escape dismisses panel');
    await clickRail();
    await check('home','second sidebar activation');
    assert.equal(await page(period+'.value'),'week','the manually selected preset survives reopening');
    assert.equal((await widget.pulse()).settings.overviewPeriod,'week');
    if(group!=='light'){
      const focus=sel=>page(panel+'.querySelector('+JSON.stringify(sel)+').focus()');
      const opt=name=>'[data-opt='+name+']';
      const periodKey=async(keyName,code)=>{
        await focus(opt('days'));
        await key(keyName,code);
        return (await widget.pulse()).overview;
      };
      const shortcut=async period=>{
        await clickControl(opt('period-'+period));
        assert.equal(await selectedPeriod(),'period-'+period);
        assert.equal(await page(panel+'.activeElement.dataset.opt'),'period-'+period);
        return (await widget.pulse()).overview;
      };
      const weekBefore=(await widget.pulse()).overview;
      await page(panel+'.querySelector("[data-opt=period-7]").click()');
      await focus(opt('period-today'));await key('End',35);
      assert.equal(await page(panel+'.activeElement.dataset.opt'),'period-30');
      await key('ArrowLeft',37);
      assert.equal(await page(panel+'.activeElement.dataset.opt'),'period-7');
      assert.deepEqual((await widget.pulse()).overview,weekBefore,'untrusted activation and focus do not change the period');
      await press('Enter',13);
      let current=(await widget.pulse()).overview;
      assert.equal(await selectedPeriod(),'period-7');
      assert.equal(current.scan,weekBefore.scan);
      assert.deepEqual(await shortcut('7'),current,'same preset does not rescan');
      assert.equal(current.scope,'device');assert.equal(current.period,'7');
      const now=Date.now(),day=new Date(now);
      current=await checkAgentScope(widget,current,session.epoch,now);
      current=await checkPeriodComparison(widget,current,session.epoch,now);
      const at=d=>new Date(d).toISOString();
      const earlier=n=>+new Date(day.getFullYear(),day.getMonth(),day.getDate()-n,11,32);
      const responses=[now,earlier(1),earlier(10),earlier(430)].map((time,i)=>({
        at:at(time),model:'gpt-6.3-astra',effort:'medium',usage:{input:20000,cached:14000,output:3000,total:23000}
      }));
      const send=async req=>{
        const report=currentOverview({responses},now,bundled.threshold,req);
        return widget.overview(req.ticket,priceOverview(report,bundled),session.epoch);
      };
      const count=()=>page(panel+'.querySelector(".hub-number")?.textContent');
      assert(await send(current));
      assert.equal(await count(),'2');
      await clickControl('.hub-dismiss');
      const opening=widget.waitForOverview(null,900);
      await clickRail();
      assert.equal(await opening,true,'opening wakes the controller');
      assert.equal(await count(),'2','a fresh matching preview paints synchronously');
      const reused=(await widget.pulse()).overview;
      assert(reused.scan!==current.scan);
      const waking=widget.waitForOverview(reused,900);
      const today=await shortcut('today');
      assert.equal(await waking,true,'period selection wakes the controller');
      assert.equal(today.period,'today');assert.equal(today.scan,reused.scan);
      assert(!await send(reused),'previous filter rejected');
      assert(await send(today));assert.equal(await count(),'1');
      const cells=()=>page(panel+'.querySelectorAll(".hub-grid button.hub-cell").length');
      const quarters=async()=>{
        assert.equal(await page(panel+'.querySelectorAll(".hub-usage[data-view=quarter] .hub-row > *").length'),96);
        assert.equal(await page(panel+'.querySelectorAll(".hub-cell[aria-disabled=true][aria-selected=true]").length'),0);
      };
      await quarters();
      // Keep the frozen peak independent of live drafts and of any later report.
      const jump='[data-opt=peak-requests]',pin='.hub-cell:not([aria-disabled=true])';
      await clickControl(pin);
      const peakValue=()=>page(panel+'.querySelector("[data-opt=mix-day]").value');
      const point=await peakValue();
      const amount=await page(panel+'.querySelector(".hub-price-card .hub-number").textContent');
      assert.match(point,/ \d\d:\d\d$/);
      await page(panel+'.querySelector("[data-opt=peak-requests]").click()');
      assert(!(await widget.pulse()).requests);
      await clickControl(jump);
      const arrived=await clickControl.feature(widget,'request-history');
      assert.equal(arrived.requests.scope,'device');
      assert(!arrived.overview);
      const observed={at:at(now),model:'gpt-6.3-astra',effort:'low',usageEffort:'high',input:20000,cached:14000,output:3000,total:23000,usd:quote([responses[0]],bundled).usd};
      const deliverPeak=(pulse,rows,total)=>widget.requestReport(pulse.generation,pulse.epoch,pulse.requests.ticket,
        {at:at(now+1),pricing:{fx:bundled.fx},rows,total});
      const status=()=>page(panel+'.querySelector(".rq-status").textContent');
      const list=()=>page(panel+'.querySelectorAll(".rq-row").length');
      assert(await deliverPeak(arrived,[{...observed,at:at(now+1)},observed,{...observed,at:at(earlier(1))}],3));
      assert.equal(await list(),1,'only a request in the original half-open quarter');
      assert.equal(await page(panel+'.querySelector(".rq-cost").textContent'),amount,'same tariff and conversion on both pages');
      assert((await status()).includes(point) && (await status()).includes(Intl.DateTimeFormat().resolvedOptions().timeZone));
      const scopeText=await status();
      assert.match(scopeText,/钻取匹配 1 条.*检查最近 3 条.*扫描共 3 条/);
      for(const unit of ['USD','CNY']){
        await clickControl('.rq-currency [data-unit='+unit+']');
        const state=await widget.pulse();
        assert.equal(state.settings.currency,unit);
        assert(!state.requests && !state.overview,'currency changes do not rescan');
        assert.equal(await status(),scopeText,'changing currency keeps the selected interval and batch coverage');
        assert.equal(await list(),1);
        const price=await page(panel+'.querySelector(".rq-cost").textContent');
        assert.match(price,unit==='USD'?/^\$/ : /^¥/);
      }
      await clickControl('.rq-row');
      const detailText=()=>page(panel+'.querySelector(".rq-detail").textContent');
      assert.match(await detailText(),/用量推理档位high/);
      assert.doesNotMatch(await detailText(),/low/);
      await key('Escape',27);
      await clickControl('.rq-refresh');
      assert(await deliverPeak(await widget.pulse(),Array.from({length:200},()=>({...observed,at:at(now+1)})),231));
      assert.equal(await list(),0);
      assert.match(await status(),/未覆盖/);
      assert.match(await status(),/钻取匹配 0 条.*检查最近 200 条.*扫描共 231 条/);
      assert.doesNotMatch(await status(),/暂无请求|仅展示最近/);
      await clickControl('.hub-return');
      const back=(await widget.pulse()).overview;
      assert.equal(back.scope,'device');
      assert.equal(back.period,'today');
      assert(!await send(today));
      assert(await send(back));
      assert.equal(await peakValue(),point);
      assert.equal(await page(panel+'.activeElement?.dataset.opt'),'peak-requests');
      ok('selected quarter opens the bounded device request batch, distinguishes an uncovered interval and restores the selection');
      assert.equal((await periodKey('ArrowDown',40)).period,'week');
      assert.equal((await periodKey('ArrowDown',40)).period,'month');
      const yesterday=await periodKey('ArrowDown',40);
      assert.equal(yesterday.period,'yesterday');assert(await send(yesterday));
      assert.equal(await count(),'1');
      const verifyRange=async (name,start)=>{
        await clickControl('.hub-filters .pt-export-menu > summary');
        await clickControl('.hub-filters .pt-json');
        const preview=panel+'.querySelector(".pt-preview")';
        const body=await page(preview+'.innerText');
        const json=JSON.parse(await page(preview+'.querySelector("textarea").value'));
        assert(body.includes(name) && body.includes('不含终点') && body.includes(json.时区));
        assert.equal(json['区间起点（UTC）'],at(start));
        assert.equal(json['区间终点（UTC，不含）'],at(now+1));
        for(const ms of [start,now+1]){
          const local=at(ms-new Date(ms).getTimezoneOffset()*60000).slice(0,-1).replace('T',' ');
          assert(body.includes(local),body+' '+local);
        }
        await clickControl('.pt-preview .pt-cancel');
      };
      const rolling=await periodKey('ArrowDown',40);
      assert.equal(rolling.period,'24h');assert(await send(rolling));
      await verifyRange('最近 24 小时',now-86400000);
      assert.match(await page(panel+'.querySelector(".hub-time").textContent'),/\d\d:\d\d:\d\d — /);
      const custom=await periodKey('End',35);
      assert.equal(custom.period,'custom');
      assert(await send(custom));
      assert(await page(panel+'.querySelector(".hub-custom").checkVisibility()'));
      assert(await page(panel+'.querySelector(".hub-compare").checkVisibility()'));
      await focus(opt('from'));
      for(const name of ['from','to'])await checkInputBoundary(page,panel+'.querySelector("[data-opt='+name+']")');
      await page('window.ptDateField='+panel+'.activeElement');
      assert(await send(custom));
      assert(await page('window.ptDateField.isConnected && window.ptDateField==='+panel+'.activeElement'));
      await page('delete window.ptDateField');
      const date=n=>new Date(earlier(n)-new Date(earlier(n)).getTimezoneOffset()*60000).toISOString().slice(0,10);
      for(const [name,n] of [['from',2],['to',12]]) await page(panel+'.querySelector("[data-opt='+name+']").value="'+date(n)+'"');
      await clickControl(opt('apply'));
      let applied=(await widget.pulse()).overview;
      assert.equal(applied.scan,reused.scan);
      assert.deepEqual([applied.from,applied.to],[date(12),date(2)]);
      assert.equal((await widget.pulse()).settings.overviewPeriod,'24h','never persist custom dates');
      assert(await send(applied));assert.equal(await count(),'1');
      assert.equal(await cells(),11);
      const dayField=k=>panel+'.querySelector("[data-opt='+k+']")';
      const checkDay=async(n,prior)=>{
        const req=(await widget.pulse()).overview;
        assert.deepEqual([req.period,req.from,req.to,req.scan],['custom',date(n),date(n),prior.scan]);
        assert.notEqual(req.ticket,prior.ticket);
        assert(!await send(prior));
        assert(await send(req));
        assert.equal(await page(dayField('from')+'.value'),date(n));
        assert.equal(await page(dayField('to')+'.value'),date(n));
        return req;
      };
      await focus(opt('heat-'+date(9)));
      await press('Enter',13,8);
      assert.deepEqual((await widget.pulse()).overview,applied,'Shift+Enter cannot drill into an empty day');
      await focus(opt('heat-'+date(10)));
      assert.equal(await page(panel+'.activeElement.getAttribute("aria-keyshortcuts")'),'Shift+Enter');
      await page(panel+'.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",shiftKey:true,bubbles:true}))');
      assert.deepEqual((await widget.pulse()).overview,applied,'synthetic Shift+Enter does not authorize a drill');
      await press('Enter',13,8);
      const singleDay=await checkDay(10,applied);
      await page(dayField('prev-day')+'.click()');
      assert.deepEqual((await widget.pulse()).overview,singleDay,'synthetic stepping is ignored');
      await focus(opt('prev-day'));await press('Enter',13);
      const emptyDay=await checkDay(11,singleDay);
      assert.equal(await count(),undefined,'an empty day must not jump to a populated day');
      assert.equal(await page(panel+'.activeElement.dataset.opt'),'prev-day');
      await press('Enter',13);
      const lowerDay=await checkDay(12,emptyDay);
      assert(await page(dayField('prev-day')+'.disabled'));
      assert.equal(await page(panel+'.activeElement.dataset.opt'),'apply');
      await clickControl(opt('restore'));
      applied=(await widget.pulse()).overview;
      assert.deepEqual([applied.from,applied.to,applied.scan],[date(12),date(2),lowerDay.scan]);
      assert(await send(applied));assert.equal(await count(),'1');
      assert.equal(await page(panel+'.activeElement.dataset.opt'),'heat-'+date(10));
      ok('Shift+Enter drills a populated day, steps keep gaps and the original lower boundary, restore returns focus');
      async function roundTrip(req,n,tab) {
        const scroll=await page(`(()=>{
          const root=${panel},box=root.querySelector('.panel');
          window.ptTabs=root.querySelector('.hub-inner>.hub-tabs');
          box.scrollTop=65;
          root.querySelector('.hub-'+${JSON.stringify(tab)}).focus({preventScroll:true});
          return box.scrollTop;
        })()`);
        for(const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
          {type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,...(type==='keyDown'?{text:'\r'}:{})});
        const off=await widget.pulse();
        assert.equal(off.overview,null);
        assert.equal(off.pausedOverview,req.scan);
        assert(!await send(req));
        assert(await page('window.ptTabs.querySelector(".hub-'+tab+'").getAttribute("aria-pressed")==="true"'));
        await clickControl('.hub-home');
        assert.equal(await count(),n,'matching preview visible before any new delivery');
        assert.equal(await page(panel+'.querySelector(".panel").scrollTop'),scroll);
        assert(await page('window.ptTabs==='+panel+'.querySelector(".hub-inner>.hub-tabs") && '+
          'window.ptTabs.querySelector(".hub-stats") && window.ptTabs.querySelectorAll("[aria-pressed=true]").length===1'));
        await page('delete window.ptTabs');
        const resumed=(await widget.pulse()).overview;
        assert.deepEqual({...resumed,ticket:req.ticket},req);
        assert.notEqual(resumed.ticket,req.ticket);
        assert(!await send(req));assert(await send(resumed));
        return resumed;
      }
      applied=await roundTrip(applied,'1','stats');
      assert.deepEqual([applied.from,applied.to],[date(12),date(2)]);
      ok('custom range and scroll survive fixed-tab navigation without a second scan or a stale ticket');
      for(const [name,value] of [['from','2024-03-13'],['to','2025-03-19']])
        await page(dayField(name)+'.value="'+value+'"');
      await clickControl(opt('apply'));
      let long=(await widget.pulse()).overview;
      const series=['2024-03-03','2024-03-14','2025-03-18','2025-03-20'].map(d=>({...responses[0],at:at(new Date(d+'T12:00'))}));
      const sendLong=req=>widget.overview(req.ticket,priceOverview(currentOverview({responses:series},now,bundled.threshold,req),bundled),session.epoch);
      assert(await sendLong(long));assert.equal(await count(),'2');
      for(const [ym,a,b] of [['2024-03','13','31'],['2025-03','01','19']]){
        await clickControl(opt('heat-'+ym));
        await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:2,y:2});
        assert.equal(await peakValue(),ym);
        await clickControl(opt('drill'));
        const cut=(await widget.pulse()).overview;
        assert.deepEqual([cut.from,cut.to,cut.scan],[ym+'-'+a,ym+'-'+b,long.scan]);
        assert(await sendLong(cut));assert.equal(await count(),'1');
        await key('Escape',27);long=(await widget.pulse()).overview;
        assert(await sendLong(long));assert.equal(await count(),'2');
        assert.equal(await peakValue(),ym);
      }
      for(const [name,value] of [['from',date(12)],['to',date(2)]])await page(dayField(name)+'.value="'+value+'"');
      await clickControl(opt('apply'));applied=(await widget.pulse()).overview;
      assert(await send(applied));
      ok('custom month edges never expand the parent interval, Escape restores each selection');
      for(const width of [559,560,561]){
        const dimensions=await page(`(()=>{
          const root=${panel},box=root.querySelector('.panel'),original=box.style.width;
          try {
            box.style.width=(${width}+box.offsetWidth-box.clientWidth)+'px';
            return [box.clientWidth,root.querySelector('.hub-filter-toggle').checkVisibility(),
              root.querySelector('[data-opt=model]').checkVisibility(),root.querySelector('[data-opt=effort]').checkVisibility(),
              box.scrollWidth<=box.clientWidth+1];
          } finally {box.style.width=original;}
        })()`);
        assert.deepEqual(dimensions,[width,width<=560,width>560,width>560,true],'overview filter breakpoint');
      }
      await conn.send('Emulation.setDeviceMetricsOverride',{width:375,height:790,deviceScaleFactor:1,mobile:false});
      await afterPaint(conn,150,{width:375,height:790,scale:1});
      assert(await page('(()=>{const n='+panel+'.querySelector(".panel");return n.scrollWidth<=n.clientWidth+1;})()'),'custom dates fit at 375px');
      await clickControl('.hub-filters .pt-export-menu > summary');
      assert(await page(`(()=>{
        const root=${panel},box=root.querySelector('.panel'),bounds=box.getBoundingClientRect();
        const menu=root.querySelector('.hub-filters .pt-export-menu .pt-toolbar'),r=menu.getBoundingClientRect();
        return menu.checkVisibility() && r.left>=bounds.left && r.right<=bounds.right && box.scrollWidth<=box.clientWidth+1;
      })()`),'open overview export menu fits beside the filters');
      await key('Escape',27);
      assert.equal(await page(panel+'.activeElement.dataset.opt'),'pt-export-menu');
      assert.deepEqual((await widget.pulse()).overview,applied);
      let all=await periodKey('ArrowUp',38);
      assert.equal(all.period,'all');assert(await send(all));
      assert.equal(await count(),'4');
      const firstMonth=date(430).slice(0,7);
      await clickControl(opt('heat-'+firstMonth));
      assert.equal((await widget.pulse()).overview.ticket,all.ticket);
      await clickControl(opt('drill'));
      const pickedMonth=(await widget.pulse()).overview;
      assert.equal(pickedMonth.from,firstMonth+'-01');
      assert.equal(pickedMonth.scan,all.scan);
      assert(await send(pickedMonth));
      assert.equal(await count(),'1');
      assert.equal(await page(panel+'.querySelector(".hub-usage").dataset.view'),'calendar');
      await clickControl(opt('restore'));
      all=(await widget.pulse()).overview;
      assert.equal(all.period,'all');assert(await send(all));
      assert.equal(await page(panel+'.querySelector("[data-opt=mix-day]").value'),firstMonth);
      const cycle=await periodKey('ArrowUp',38);
      assert.equal(cycle.period,'cycle');assert(await send(cycle));
      assert.equal((await widget.pulse()).settings.overviewPeriod,'24h','all-time and quota windows are temporary');
      assert.match(await page(panel+'.querySelector(".hub-status").innerText'),/周限额周期/);
      const cycleWindows=[{windows:[{minutes:10080,resetsAt:at(now+86400000)}]}];
      const active=currentOverview({responses},now,bundled.threshold,cycle,cycleWindows);
      assert(await widget.overview(cycle.ticket,priceOverview(active,bundled),session.epoch));
      await verifyRange('本轮周限额',now-6*86400000);
      const edge=earlier(6),boundary=[edge-1,edge,edge+1].map(time=>({...responses[0],at:at(time)}));
      const windows=[{windows:[{minutes:10080,resetsAt:at(edge+7*86400000)}]}];
      const scoped=req=>widget.overview(req.ticket,priceOverview(currentOverview({responses:boundary.concat(responses)},now,bundled.threshold,req,windows),bundled),session.epoch);
      assert(await scoped(cycle));
      await clickControl(opt('heat-'+date(6)));
      await clickControl(opt('drill'));
      const clipped=(await widget.pulse()).overview;
      assert.deepEqual([clipped.clipStart,clipped.clipEnd,clipped.from,clipped.to],[edge,now+1,date(6),date(6)]);
      assert(await scoped(clipped));assert.equal(await count(),'2');
      await clickControl(opt('apply'));
      const whole=(await widget.pulse()).overview;
      assert.equal(whole.clipStart,undefined);assert(await scoped(whole));assert.equal(await count(),'3');
      await key('Escape',27);
      const restoredCycle=(await widget.pulse()).overview;
      assert.equal(restoredCycle.period,'cycle');assert(await scoped(restoredCycle));
      assert.equal(await peakValue(),date(6));
      ok('weekly edge clips the drill, explicit full-day view and Escape preserve the original period');
      ok('rolling and quota previews show local times, zone and the exact exclusive end matching UTC files');
      let month=await shortcut('30');
      assert.equal(month.period,'30');assert(await send(month));
      assert.equal(await count(),'3');assert.equal(await cells(),30);
      await clickControl('.hub-model');
      month=await roundTrip(month,'3','quota');
      assert.equal(await page(panel+'.querySelector("[data-opt=model]").value'),'gpt-6.3-astra');
      const chosenDate=date(10),selector='[data-opt=heat-'+chosenDate+']';
      await page(panel+'.querySelector("'+selector+'").click()');
      assert.equal((await widget.pulse()).overview.ticket,month.ticket,'synthetic click must not change dates');
      await clickControl(selector);
      assert.equal((await widget.pulse()).overview.ticket,month.ticket,'pinning must not alter the global period');
      assert.equal(await page(panel+'.querySelector("[data-opt=mix-day]").value'),chosenDate);
      await clickControl(opt('range-day'));
      const linked=(await widget.pulse()).overview;
      assert.equal(linked.distributionDay,chosenDate);
      assert.equal(linked.scan,month.scan);
      assert(await send(linked));
      assert.equal(await count(),'3');
      assert.match(await page(panel+'.querySelector(".hub-model").textContent'),/1 次响应/);
      await page('window.ptLinkedGrid='+panel+'.querySelector(".hub-grid")');
      await clickControl(opt('heat-'+date(1)));
      const relinked=(await widget.pulse()).overview;
      assert.equal(relinked.distributionDay,date(1));assert.equal(relinked.scan,month.scan);
      assert(!await send(linked));assert(await send(relinked));
      assert(await page('window.ptLinkedGrid==='+panel+'.querySelector(".hub-grid") && delete window.ptLinkedGrid'),
        'reprojecting only the distribution must not replace the active double-click target');
      assert.equal(await peakValue(),date(1));
      await clickControl(opt('range-all'));month=(await widget.pulse()).overview;
      assert(!month.distributionDay);assert(await send(month));
      assert.match(await page(panel+'.querySelector(".hub-model").textContent'),/3 次响应/);
      await clickControl(selector);
      ok('date-linked model distribution uses one scan, rejects stale days and preserves the full report');
      await page(panel+'.querySelector("[data-opt=drill]").click()');
      assert.equal((await widget.pulse()).overview.ticket,month.ticket,'synthetic drill is ignored');
      await page(panel+'.querySelector("[data-opt=drill]").scrollIntoView({block:"center",behavior:"instant"})');
      const beforeDay=await page(panel+'.querySelector(".panel").scrollTop');
      assert(beforeDay>0);
      await clickControl(opt('drill'));
      const drilled=(await widget.pulse()).overview;
      assert.deepEqual([drilled.period,drilled.from,drilled.to,drilled.scan],['custom',chosenDate,chosenDate,month.scan]);
      assert(await send(drilled));
      assert.equal(await count(),'1');await quarters();
      assert.equal(await cells(),96,'all four quarters for every hour of the selected past day');
      assert.deepEqual(await page('[...'+panel+'.querySelector("[data-opt=mix-day]").options].map(o=>o.value)'),
        ['',chosenDate,chosenDate+' 11:30'],'narrow screens can select the reported interval without hitting a tiny column');
      await clickControl('[data-opt="heat-'+chosenDate+' 11:30"]');
      assert.equal(await page(panel+'.querySelector("[data-opt=mix-day]").value'),chosenDate+' 11:30');
      assert.equal((await widget.pulse()).overview.ticket,drilled.ticket);
      await clickControl(opt('grain-hour'));
      assert.equal(await peakValue(),chosenDate+' 11:00');
      await clickControl(jump);
      const hour=(await widget.pulse());
      assert(hour.requests);
      const rowAt=m=>({...observed,at:at(new Date(chosenDate+'T'+m+':00')),usageEffort:'medium'});
      assert(await deliverPeak(hour,['12:00','11:59','11:32','11:00','10:59'].map(rowAt),5));
      assert.equal(await list(),3,'hour request interval covers all four quarters and excludes adjacent hours');
      await key('Escape',27);
      assert(await send((await widget.pulse()).overview));
      assert.equal(await peakValue(),chosenDate+' 11:00');
      await clickControl(opt('grain-quarter'));
      assert.equal(await peakValue(),chosenDate+' 11:30');
      await clickControl('[data-opt=metric-output]');
      assert.match(await page(panel+'.querySelector(".hub-value").textContent'),/3,000 输出 Token/);
      await clickControl('.hub-model');
      assert.equal(await page(panel+'.querySelector("[data-opt=model]").value'),'');
      await clickControl(opt('restore'));
      month=(await widget.pulse()).overview;
      assert.equal(month.period,'30');assert.equal(month.scan,drilled.scan);
      assert(await send(month));assert.equal(await count(),'3');
      const restoredDay=await readSnapshot(page,{
        day:panel+'.querySelector("[data-opt=mix-day]").value',focus:panel+'.activeElement.dataset.opt',
        model:panel+'.querySelector("[data-opt=model]").value',
        pressed:panel+'.querySelector("[data-opt=metric-total]").getAttribute("aria-pressed")',
        scroll:panel+'.querySelector(".panel").scrollTop'
      });
      assert.equal(restoredDay.day,chosenDate);
      assert.equal(restoredDay.focus,'heat-'+chosenDate);
      assert.equal(restoredDay.model,'gpt-6.3-astra');
      assert.equal(restoredDay.pressed,'true');
      assert.equal(restoredDay.scroll,beforeDay);
      ok('30-day snapshot, model and scan survive quota navigation, day drill-down and restore');
      const recent='heat-'+date(1);
      await clickControl(opt(recent));
      await page(dayField(recent)+'.dispatchEvent(new MouseEvent("dblclick",{bubbles:true,detail:2}))');
      assert.deepEqual((await widget.pulse()).overview,month,'single click pins and synthetic double-click cannot drill');
      const hit=await page(`(()=>{
        const root=${panel},cell=${dayField(recent)},r=cell.getBoundingClientRect();
        const x=r.left+r.width/2,y=r.top+r.height/2;
        return document.elementFromPoint(x,y)===root.host&&cell.contains(root.elementFromPoint(x,y))?{x,y}:null;
      })()`);
      assert(hit);
      for(const type of ['mousePressed','mouseReleased'])
        await conn.send('Input.dispatchMouseEvent',{type,...hit,button:'left',clickCount:2});
      const recentDay=await checkDay(1,month);
      await clickControl(opt('next-day'));
      const latestDay=await checkDay(0,recentDay);
      assert(await page(dayField('next-day')+'.disabled'));
      assert(await page(panel+'.querySelector(".panel").scrollWidth<='+panel+'.querySelector(".panel").clientWidth+1'));
      await clickControl(opt('restore'));
      month=(await widget.pulse()).overview;
      assert.deepEqual([month.period,month.scan],['30',latestDay.scan]);
      assert(await send(month));
      assert.equal(await page(dayField('model')+'.value'),'gpt-6.3-astra');
      assert.equal(await page(panel+'.activeElement.dataset.opt'),recent);
      ok('trusted double-click opens a date, next day stops at today and back preserves the model and pinned day');
      await page(panel+'.querySelector("[data-opt=scope-thread]").click()');
      await focus(opt('scope-device'));await key('End',35);
      assert.equal(await page(panel+'.activeElement.dataset.opt'),'scope-thread');
      assert.deepEqual((await widget.pulse()).overview,month,'moving the scope focus does not authorize a scan');
      await press('Enter',13);
      assert.equal(await page(panel+'.activeElement.dataset.opt'),'scope-thread');
      assert.equal(await page(panel+'.activeElement.ariaPressed'),'true');
      const single=(await widget.pulse()).overview;
      assert.equal(single.scope,'thread');assert.equal(single.period,'30');assert(!await send(month));
      await checkAgentScope(widget,single,session.epoch,now);
      await clickControl('.hub-dismiss');await clickRail();
      const reopened=(await widget.pulse()).overview;
      assert.equal(reopened.scope,'device');assert.equal(reopened.period,'30');
      assert.equal(await count(),undefined,'do not display the old 7-day preview under a different period');
      assert(!await send(single),'late single-session report rejected after reopen');
      ok('manual rolling preset survives closing with a different scope, custom dates and quota periods stay transient');
      assert(await send(reopened));await clickControl('.hub-refresh');
      const forced=(await widget.pulse()).overview;
      assert(forced.force && forced.scan!==reopened.scan);assert.equal(await count(),'3');
      const stamp=()=>page(panel+'.querySelector(".hub-stamp")?.innerText');
      assert(await widget.overview(forced.ticket,null,session.epoch));
      assert.equal(await count(),'3');
      assert((await stamp()).includes('上次成功 '+day.getFullYear()));
      assert((await stamp()).includes(day.toLocaleTimeString('zh-CN',{hour12:false})+' · 刷新失败'));
      const failedStamp=await stamp();
      assert(!await widget.overview(reopened.ticket,null,session.epoch));
      assert(await widget.overview(forced.ticket,null,session.epoch));
      assert.equal(await stamp(),failedStamp);
      assert(await send(forced));
      assert.doesNotMatch(await stamp(),/刷新失败|上次成功/);
      ok('a failed manual refresh preserves only its bound snapshot and displays the actual success timestamp until recovery');
      await conn.send('Emulation.setDeviceMetricsOverride',{width:1100,height:800,deviceScaleFactor:1,mobile:false});
      await afterPaint(conn,100,{width:1100,height:800,scale:1});
      ok('all conversations default, wake-up, cached preview, rolling and calendar periods, custom dates, responsive heatmap, stale reports and manual refresh');
    }

    await page(`(()=>{
      const b=document.createElement('button');
      b.id='under-hub';b.style='position:fixed;left:0;top:0;width:12px;height:12px;z-index:9999';
      window.ptUnderlyingEvents=[];
      for(const t of ['pointerdown','click'])b.addEventListener(t,()=>ptUnderlyingEvents.push(t));
      document.body.append(b);
    })()`);
    try {
      const tap=async()=>{
        for(const type of ['mousePressed','mouseReleased'])
          await conn.send('Input.dispatchMouseEvent',{type,x:3,y:3,button:'left',clickCount:1});
      };
      await tap();
      await check(null,'the first real backdrop click dismisses the modal');
      assert.deepEqual(await page('window.ptUnderlyingEvents'),[],'no host action through backdrop');
      await tap();
      assert.deepEqual(await page('window.ptUnderlyingEvents'),['pointerdown','click']);
    } finally {await page('document.querySelector("#under-hub").remove();delete window.ptUnderlyingEvents');}
    ok('sidebar panel survives redirected composer focus on quota, settings and dropdown, Escape and outside close with draft intact');
    if(group!=='light') {
      await widget.remove();
      const assets=await readAssets(),capability='const extended=options.overviewRanges===true;';
      assert.equal(assets.file.split(capability).length,2);
      await widget.mount({...assets,file:assets.file.replace(capability,'const extended=false;')});
      await clickRail();
      assert.deepEqual(await periods(),['today','7','week','yesterday','3']);
      assert.equal(await selectedPeriod(),'period-7');
      const legacy=await widget.pulse();
      const oldSample={at:new Date(2026,11,13,12).toISOString(),files:1,skipped:0,limited:false,rows:[
        {day:'2026-12-12',hour:12,model:'alpha',count:1,input:24,base:24,cached:12,output:1,total:25},
        {day:'2026-12-13',hour:10,model:'beta',count:2,input:40,base:40,cached:0,output:2,total:42}
      ]};
      assert(await widget.overview(legacy.overview.ticket,oldSample,legacy.epoch));
      const total=()=>page(panel+'.querySelector(".hub-card:nth-child(2) .hub-number").textContent');
      assert.equal(await total(),'67');
      await clickControl('[data-opt=period-today]');
      assert.equal(await total(),'42');
      await page(period+'.focus()');await key('End',35);
      assert.equal(await page(period+'.value'),'3');
      assert.equal(await total(),'67');
      const legacyAfter=await widget.pulse();
      assert.equal(legacyAfter.settings.overviewPeriod,legacy.settings.overviewPeriod);
      assert.equal(legacyAfter.overview.ticket,legacy.overview.ticket);
      assert.match(await page(panel+'.querySelector(".hub-upgrade").innerText'),/仅支持近 7 天/);
      await clickControl('.hub-dismiss');
      ok('legacy overview supports five local periods without changing the saved preset or requesting a scan');
      await widget.remove();
      await checkOverviewMenu(widget,clickRail,press);
      await widget.mount();
      await checkRailShortcuts(widget,selector,draft);
    }
  } finally {
    widget.config=saved;
    await widget.remove();
    await page('window.ptHostEvents?.abort();delete window.ptHostEvents;delete window.ptReclaim;delete window.ptRedirects;delete window.ptBubbled;'+
      'document.querySelector("main [contenteditable=true]").textContent=""');
    await page('document.getElementById("pt-test-rail").remove();document.querySelector("main").hidden=false');
  }
}

try {
  let port;
  for (let i=0;i<100;i++) {
    try {port=Number((await readFile(join(dir,'DevToolsActivePort'),'utf8')).split('\n')[0]);if(port) break;} catch {}
    if (browser.exitCode!==null) throw Error('BROWSER_EXIT');
    await delay(150);
  }
  assert(Number.isInteger(port) && port>=1024 && port<=65535 && browser.pid>0);
  const verify='$t=@(Get-NetTCPConnection -State Listen -LocalPort '+port+
    '); if($t.Count -eq 1 -and $t[0].LocalAddress -eq "127.0.0.1" -and $t[0].OwningProcess -eq '+browser.pid+
    '){ "OK" }else{ "count=$($t.Count) address=$($t.LocalAddress) owner=$($t.OwningProcess) wanted='+browser.pid+'" }';
  const checked=execFileSync(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-Command',verify],{windowsHide:true,encoding:'utf8',timeout:18000});
  assert.equal(checked.trim(),'OK');
  let target;
  for (let i=0;i<30;i++) {
    target=(await listPages(port)).find(t=>t.type==='page' && t.url===fixture);
    if (target) break;
    await delay(100);
  }
  assert(target,'No exact local fixture target');
  conn=await connect(socketURL(target,port));
  assert.equal(await page('location.href'),fixture);
  verified=true;
  ok('loopback owner + real CDP WebSocket');
  const w=new IsolatedWidget(conn);
  await assert.rejects(()=>w.attach(),/FRAME/);
  ok('production gate rejects file URL');
  // The fixture uses same-document fragment changes to exercise route switches.
  w.mainDocument=async()=>{
    const {frameTree:{frame}}=await conn.send('Page.getFrameTree');
    assert.equal(frame.url.split('#')[0],fixture);
    assert(!frame.parentId && frame.id && frame.loaderId);
    return {id:frame.id,loader:frame.loaderId};
  };
  w.document=await w.mainDocument();
  const world=await conn.send('Page.createIsolatedWorld',{frameId:w.document.id,worldName:'pt-fixture-only'});
  w.context=world.executionContextId;
  w.guard='self===top && location.href.split("#")[0]==='+JSON.stringify(fixture);
  const snap=async name=>{
    if (!process.argv.includes('--capture')) return;
    const {data}=await conn.send('Page.captureScreenshot',{format:'png'});
    await writeFile(fileURLToPath(new URL('../evidence/p0-'+name+'.png',import.meta.url)),Buffer.from(data,'base64'));
  };
  if (group==='full'||group==='quick') {
    begin('privacy','quick');
    await checkPrivacy({w,conn,page,click:clickControl,panel,ok,dir});
  }
  if (group==='full'||group==='english') {
    begin('english','english');
    await checkEnglishDetails({w,conn,page,click:clickControl,panel,ok,A,data});
  }
  w.config={...w.config,privacy:optedIn};
  if (group==='quick'||group==='full') {
    begin('retirement','quick');
    await checkRetirement(w);
    begin('feature-delivery','quick');
    await checkFeatureDelivery(w);
  }
  if (['light','settings','full'].includes(group)) {
    begin('agent-summary');
    await checkAgentSummary(w);
    await checkSplitAgentSummary(w);
    await checkAgentNavigation(w);
    await checkAgentDetails(w);
    begin('thinking');
    await checkThinking({widget:w,conn,page,click:clickControl,ok,panel,A,full:group==='full'});
  }
  const smoke=quick=>checkSmoke({widget:w,conn,page,click:clickControl,ok,panel,query,A,data,checkNoStatusFooter,quick});
  if (group==='quick' || group==='light') {
    begin('smoke');
    await smoke(group==='quick');
    if (group==='light') {
      begin('rail');
      await checkRailCenter(w);
    }
  } else if (group==='rail'||group==='rail-tools') {
    begin(group);
    await checkRailCenter(w);
  } else if (group==='binding') {
    begin('binding');
    await checkBinding({dir,widget:w,page,click:clickControl,ok,conn});
  } else if (group==='watch'||group==='watch-session') {
    begin(group);
    await conn.send('Emulation.setDeviceMetricsOverride',{width:890,height:650,deviceScaleFactor:1,mobile:false});
    await checkLoop(w,snap);
  } else if (group!=='full' && group!=='english') {
    begin('layout');
    await checkLayout({widget:w,conn,page,clickControl,ok,dir,group,begin});
  } else if(group==='full') {
  begin('smoke','light');
  await smoke(false);
  begin('binding','binding');
  await checkBinding({dir,widget:w,page,click:clickControl,ok,conn});
  begin('lifecycle');
  await w.mount();
  const p=await w.pulse();
  assert(p.mounted && p.id===A && p.kind==='composer');
  assert.equal(await page('typeof globalThis.__codexPowertoolsStage1'),'undefined');
  assert.equal(await page(query+'.nextElementSibling.tagName'),'FORM');
  assert(await w.update(A,data));
  assert.match(await page(panel+'.querySelector(".label").textContent'),/25%/);
  ok('isolated JS + CSS + composer anchor + values');
  await conn.send('Emulation.setDeviceMetricsOverride',{width:890,height:650,deviceScaleFactor:1,mobile:false});
  const readout=()=>page(panel+'.querySelector(".context-percent").textContent');
  assert.equal(await readout(),'25%');
  assert(await w.update(A,{...data,context:{...data.context,percent:104,tokens:52000}}));
  assert.equal(await readout(),'104%');
  assert.equal(await page(panel+'.querySelector(".ring").style.getPropertyValue("--fill")'),'100%');
  const hint=panel+'.querySelector(".ring-hint")';
  await page(panel+'.querySelector(".entry").focus()');
  for (let i=0;i<40 && !await page(hint+'.matches(":popover-open")');i++) await delay(25);
  assert(await page(hint+'.matches(":popover-open")'));
  assert.match(await page(hint+'.textContent'),/104%.*超/);
  await page(panel+'.querySelector(".entry").blur()');
  assert(!await page(hint+'.matches(":popover-open")'));
  assert(await w.update(A,data));
  ok('context ring keeps the real overflow percentage, clamps its fill and previews on focus');
  await clickControl('.entry');
  await checkNoStatusFooter();
  assert.equal(await page(panel+'.querySelector(".pt-usage,.numbers")'),null);
  assert.match(await page(panel+'.querySelector(".pt-cache-row:not(.pt-cr-total) .pt-cr-pct").textContent'),/^75(?:\.0)?%$/);
  await checkCacheCard(1);
  await delay(100);
  await snap('fixture');
  await page('document.body.classList.add("dark")');
  await conn.send('Emulation.setDeviceMetricsOverride',{width:355,height:780,deviceScaleFactor:1,mobile:false});
  await afterPaint(conn,150,{width:355,height:780,scale:1});
  assert(await page('document.documentElement.scrollWidth<=innerWidth'));
  assert(await page('(()=>{const t='+panel+'.querySelector(".pt-ctx-pop");return t.checkVisibility() && t.scrollWidth<=t.clientWidth})()'));
  await snap('narrow');
  ok('details, dark theme, 355px viewport');
  await page(pin+'.setAttribute("data-above-composer-conversation-id","local:'+B+'")');
  await delay(170);
  assert.doesNotMatch(await page(panel+'.querySelector(".label").textContent'),/25%/);
  assert.equal((await w.pulse()).id,B);
  assert.equal(await w.update(A,data),false);
  assert(await w.update(B,{...data,context:{...data.context,percent:92,tokens:46000}}));
  assert.match(await page(panel+'.querySelector(".label").textContent'),/92%/);
  ok('A to B clears old UI and refuses late A');
  await page('document.querySelector("form").replaceWith(document.querySelector("form").cloneNode(true))');
  await delay(170);
  assert.equal(await page(query+'.nextElementSibling.tagName'),'FORM');
  assert.equal(await page('document.querySelectorAll("[data-pt-stage-one]").length'),1);
  ok('remount on editor replacement');
  await page('location.hash="/local/'+A+'"');
  await delay(120);
  assert.equal((await w.pulse()).id,null);
  assert.equal(await w.update(B,data),false);
  assert.equal(await w.update(A,data),false);
  await checkEmptyCache();
  assert.equal(await page(panel+'.querySelector(".label").textContent'),'DexGraft · 会话未识别');
  await page('location.hash=""');
  assert.equal((await w.pulse()).id,B);
  assert.equal((await w.pulse()).hasData,false);
  ok('conflicting identities fail closed');
  const panels='<section id="test-prefs"><button data-settings-panel-slug="general">General</button>'+
    '<button data-settings-panel-slug="appearance">Appearance</button></section>';
  await page('document.body.insertAdjacentHTML("beforeend",'+JSON.stringify(panels)+')');
  await delay(160);
  assert.equal(await page(query+'.parentNode.id'),'test-prefs');
  await openSettingsPanel();
  await clickControl('.entry');
  assert.equal(await page(panel+'.querySelector(".panel").hidden'),true);
  assert.equal(await page('document.querySelectorAll("#test-prefs [data-settings-panel-slug]").length'),2);
  ok('panel-slug settings entry opens and closes with pointer clicks');
  await page('document.getElementById("test-prefs").remove()');
  await delay(160);
  const brief=await w.pulse();
  assert.equal(brief.kind,'composer'); assert(brief.settingsSeen);
  await page('document.body.insertAdjacentHTML("beforeend",'+JSON.stringify(panels+panels.replace('test-prefs','other-prefs'))+')');
  await delay(160);
  assert.equal((await w.pulse()).kind,'composer');
  await page('document.querySelectorAll("#test-prefs,#other-prefs").forEach(n=>n.remove())');
  ok('settings panel IDs, brief visit retained, ambiguous groups rejected');
  await page('document.body.insertAdjacentHTML("beforeend",\'<nav aria-label="设置"></nav>\')');
  await delay(150);
  assert.equal((await w.pulse()).kind,'settings');
  assert.equal(await page(query+'.parentNode.tagName'),'NAV');
  await openSettingsPanel();
  await clickControl('[name=enabled]');
  assert.equal((await w.pulse()).active,false);
  await w.mount();
  assert.equal((await w.pulse()).active,false);
  await openSettingsPanel();
  await checkNoStatusFooter();
  await clickControl('[name=enabled]');
  assert.equal((await w.pulse()).active,true);
  await page('document.querySelector("nav").remove()');
  await delay(200);
  assert.equal((await w.pulse()).id,B);
  assert.equal(await page(panel+'.querySelector(".panel").hidden'),true);
  assert.equal(await page(query+'.nextElementSibling.tagName'),'FORM');
  assert(await w.update(B,data));
  ok('settings master switch survives reload and re-enables reading on return to the composer');
  await clickControl('.entry');
  await clickControl.settings();
  await clickControl('[data-module=config]');
  await clickControl('.pt-reload');
  assert.equal((await w.pulse()).action,'reload');
  await w.mount(); await w.mount();
  assert.equal((await w.pulse()).generation,p.generation+3);
  assert.equal(await page('document.querySelectorAll("[data-pt-stage-one]").length'),1);
  ok('three reloads, single widget');
  if (!process.argv.includes('--fixture-only') && uuid.test(process.env.CODEX_THREAD_ID)) {
    const id=process.env.CODEX_THREAD_ID;
    const t=new Tail(await findRollout(id),id);
    let v; do {v=await t.refresh();} while(!t.caughtUp);
    assert(v?.context && v.thread && v.last);
    assert(await w.update(B,v)); // numeric DTO, simulated UI identity
    assert((await page(panel+'.querySelector(".label").textContent')).includes(v.context.tokens.toLocaleString('zh-CN')));
    ok('current rollout numeric snapshot in isolated fixture');
  }
  await assert.rejects(()=>w.evaluate('(()=>{ throw new Error("test") })()'),/CDP_COMMAND/);
  assert(await page('document.querySelector("form").isConnected'));
  ok('isolated exception leaves editor usable');
  assert(await w.remove());assert(await w.remove());
  await page('document.querySelector("form").replaceWith(document.querySelector("form").cloneNode(true))');
  await delay(170);
  assert.equal(await page(query),null);
  ok('idempotent dispose, no observer resurrection');
  begin('rail','rail');
  await checkRailCenter(w);
  begin('layout');
  await checkLayout({widget:w,conn,page,clickControl,ok,dir,begin});
  begin('watch','watch');
  await conn.send('Emulation.setDeviceMetricsOverride',{width:890,height:650,deviceScaleFactor:1,mobile:false});
  await checkLoop(w,snap);
  ok('log reader + real watch loop + rapid return + reload and recovery scripts');
  begin('expiry');
  await w.mount();
  await w.evaluate('(()=>{const real=Date.now; Date.now=()=>real()+30000;return true})()');
  await delay(2300);
  assert.equal(await page(query),null);
  assert.equal(await w.evaluate('typeof globalThis.__codexPowertoolsStage1'),'undefined');
  await page('document.querySelector("form").replaceWith(document.querySelector("form").cloneNode(true))');
  await delay(170);
  assert.equal(await page(query),null);
  assert(await page('document.querySelector("form [contenteditable]").isContentEditable'));
  ok('heartbeat expiry removes the widget and prevents resurrection after a redraw');
  }
  assert(passed>2,'No browser checks ran for '+group);
  timing('ok');
  reportDriver();
  console.log(passed+' browser checks passed ('+group+')');
} catch (error) {
  timing('failed');
  console.error('Diagnostic only: node tests/run.mjs ui '+targetGroup);
  throw error;
} finally {
  // Only this test's fresh headless process, never the desktop application.
  if (verified && conn?.open && browser.exitCode===null) {
    await conn.send('Browser.close').catch(()=>{});
  }
  conn?.close();
  if (browser.exitCode===null) {
    if(baseline)await Promise.race([closed,delay(1800)]);
    else await waitForClose(closed);
  }
  if (browser.exitCode===null) {
    // ChildProcess is the handle returned by spawn of the isolated test above.
    browser.kill(); await closed;
  }
  const path=await realpath(dir);
  if (path===resolve(dir) && dirname(path)===base && /^pt-isolated-[a-zA-Z0-9]{6}$/.test(basename(path))
      && !(await lstat(dir)).isSymbolicLink()) {
    await rm(path,{recursive:true,maxRetries:6,retryDelay:250});
  }
}

// Match the accordion and avatar slots of the local thread summary. The
// original button stays mounted and must keep its own event handlers.
function addAgentSummary(english=false) {
  const host=document.createElement('aside');
  host.id='sample-agents';
  host.setAttribute('data-thread-summary-card-host','true');
  host.style.cssText='position:fixed;right:0;top:0;width:310px;max-height:100vh;overflow:auto;background:Canvas;color:CanvasText';
  host.innerHTML='<div data-summary-panel-variant="summary"><section role="presentation">'+
    '<header><button type="button" aria-expanded="true"><span>'+(english?'Subagents':'子智能体')+'</span></button></header>'+
    '<div class="native"><button type="button" data-slot="thread-summary-panel-item-button" aria-label="'+(english?'Open subagents':'打开子代理')+'">'+
    '<span data-slot="thread-summary-panel-item-avatar-group"><img aria-hidden="true" width="16" height="16" src="/assets/be806a0053d6.svg"></span> '+
    (english?'1 working':'1 个运行中')+'</button></div></section></div>';
  host.querySelector('button[aria-label]').onclick=()=>{
    host.dataset.visited='yes';
    if (host.dataset.stalled) return;
    // Native tab opening temporarily pushes the summary out of view.
    host.style.transform='translateX(120%)';
    // The native list normally materializes asynchronously. Put the other
    // Duplicate first so picking the first label cannot pass the test.
    setTimeout(()=>{
      if (!host.isConnected) return;
      const list=document.createElement('div');
      list.id='sample-agent-list';
      list.setAttribute('role','tabpanel');
      list.setAttribute('data-app-shell-tab-panel-controller','right');
      list.dataset.tabId='subagents:'+document.querySelector('[data-above-composer-conversation-id]')
        .getAttribute('data-above-composer-conversation-id').replace(/^local:/,'');
      list.style.cssText='position:fixed;left:0;bottom:0;width:240px';
      const collision=host.dataset.collision==='yes';
      const avatar=collision?'be806a0053d6':'fbade9c51600';
      list.innerHTML='<section><h2>'+(english?'Active':'活跃')+' · 2</h2>'+
        '<div data-slot="thread-summary-panel-item-group"></div></section>';
      for (const [key,icon] of [['other',avatar],['target','be806a0053d6']]) {
        const row=document.createElement('button');
        row.type='button';
        row.innerHTML='<img aria-hidden="true" width="16" height="16" src="/assets/'+icon+'.svg">'+
          '<span><span><span>Duplicate</span></span></span>';
        row.onclick=()=>host.dataset.opened=(host.dataset.opened||'')+key;
        list.querySelector('[data-slot]').append(row);
      }
      document.body.append(list);
      if (host.dataset.paged==='yes') {
        const last=list.querySelector('button:last-child');
        last.remove();
        const more=document.createElement('button');
        more.type='button';
        more.textContent=english?'Show 1 more':'显示另外 1 个';
        more.onclick=()=>{
          more.remove();
          list.querySelector('[data-slot]').append(last);
          host.dataset.paged='done';
        };
        list.querySelector('section').append(more);
      }
    },45);
  };
  document.body.append(host);
}
function addDirectSummary() {
  const native=document.querySelector('#sample-agents .native');
  window.savedSummary=native.firstElementChild;
  native.replaceChildren();
  for (const [i,icon] of ['be806a0053d6','fbade9c51600'].entries()) {
    const b=document.createElement('button');
    b.type='button';
    b.dataset.slot='thread-summary-panel-item-button';
    b.style.cssText='display:flex;align-items:center;width:100%;flex-wrap:wrap';
    b.innerHTML='<span data-slot="thread-summary-panel-item-leading"><img aria-hidden="true" width="16" height="16" src="/assets/'+icon+'.svg"></span>'+
      '<span data-slot="thread-summary-panel-item-label">Duplicate</span>';
    b.onclick=()=>document.querySelector('#sample-agents').dataset.native=String(i);
    native.append(b);
  }
}
async function checkAgentSummary(widget) {
  const original=widget.config;
  const toggle='document.querySelector("#sample-agents [aria-expanded]")';
  const fixtureHost='document.getElementById("sample-agents")';
  const nativeList='document.getElementById("sample-agent-list")';
  const reset=()=>page(fixtureHost+'?.remove();'+nativeList+'?.remove()');
  const issues='[data-group=issues]',running='[data-group=running]';
  const unknown='[data-group=unknown]',finished='[data-group=finished]';
  const groupButton=group=>group+' button[aria-expanded]';
  const agent=group=>group+' [role=listitem] button.agent';
  const click=selector=>clickControl(selector,liveRoot);
  const visible=selector=>page('!!'+liveNode(selector)+'?.checkVisibility()');
  const states=()=>page('[...'+liveRoot+'.querySelectorAll("[data-state]")].filter(el=>el.checkVisibility()).map(el=>el.dataset.state).sort()');
  const groupOrder=()=>page('[...'+liveRoot+'.querySelectorAll("[data-group]")].filter(el=>el.checkVisibility()).map(el=>el.dataset.group)');
  async function enter(selector){
    await page(liveNode(selector)+'.focus()');
    assert(await page(liveRoot+'.activeElement==='+liveNode(selector)));
    for(const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
      {type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,...(type==='keyDown'?{text:'\r'}:{})});
  }
  async function checkGroup(group,expanded,count) {
    const header=liveNode(groupButton(group));
    const view=await readSnapshot(page,{
      shown:'!!'+header+'?.checkVisibility()',expanded:header+'.ariaExpanded',
      count:header+'.querySelector(".count").textContent',visible:'!!'+liveNode(agent(group))+'?.checkVisibility()',
      controls:header+'.getAttribute("aria-controls")',list:liveNode(group+' [role=list]')+'.id'
    });
    assert(view.shown,group+' heading');
    assert.equal(view.expanded,String(expanded));
    assert.equal(view.count,String(count),group);
    assert.equal(view.visible,expanded,group);
    assert.equal(view.controls,view.list);
  }
  try {
    const mountSummary=variantMount(widget);
    for (const [key,patch] of Object.entries({agentLive:false,usage:false,includeAgents:false,history:false})) {
      widget.config={privacy:{...optedIn,retention:'memory',history:key!=='history'},settings:key==='history'?{}:{[key]:patch}};
      await mountSummary();
      await page('('+addAgentSummary+')()');
      assert.equal((await widget.pulse()).liveTicket,0,key);
      assert.equal(await page('!!'+liveHost),false);
      await reset();
      await widget.remove();
    }
    for (const en of [false,true]) {
      widget.config={privacy:{...optedIn,language:en?'en':'zh-CN'}};
      await mountSummary();
      await page('('+addAgentSummary+')('+en+')');
      const p=await widget.pulse();
      assert(p.liveTicket>0 && p.id===A);
      const time=Date.now()-180000;
      const rows=[
        {name:'duplicate',avatar:1,slot:2,state:'completed',startedAt:time,endedAt:time+72000},
        {name:'duplicate',avatar:0,slot:1,state:'started',startedAt:time,activity:'command'},
        {name:'anoTher-tAsk__name',avatar:2,slot:3,state:'aborted',startedAt:time,endedAt:time+17000,approximate:true},
        {name:'sk_sensitive',slot:4,state:'failed',startedAt:null,endedAt:time,activity:'PRIVATE'}
      ];
      const send=(ticket,list=rows,counts={})=>widget.update(p.id,{liveTicket:ticket,liveRows:list,...counts},undefined,p.epoch);
      const workers=Array.from({length:14},(_,i)=>({slot:i+1,name:'worker_'+i,state:'started',startedAt:time}));
      assert(await send(p.liveTicket,workers));
      await checkGroup(running,true,12);
      const notice=()=>page(liveNode('.omissions span')+'.textContent');
      const feedback=()=>page(liveNode('[role=status]')+'.textContent');
      const unavailable=en?'No unique subagent match':'无法唯一匹配子智能体';
      const noList=en?'No unique list control':'无法唯一匹配列表入口';
      const control=fixtureHost+'.querySelector(".native button")';
      const more=liveNode('.omissions button');
      assert(await page(`[...${liveRoot}.querySelectorAll('[data-group]')].every(g=>
        g.compareDocumentPosition(${liveNode('.omissions')}) & Node.DOCUMENT_POSITION_FOLLOWING)`),'Omissions follow every group');
      assert.equal(await notice(),en?'Over limit: 2':'超限 2 个');
      assert.equal(await page(liveNode(agent(running))+'.ariaDisabled'),'true','No avatar to verify');
      assert.equal(await page(liveNode(agent(running))+'.ariaDescription'),unavailable);
      await click(agent(running));
      assert.equal(await feedback(),unavailable);
      assert(!await page(fixtureHost+'.hasAttribute("data-visited")'));
      await page(control+'.after('+control+'.cloneNode(true))');
      assert.equal(await page(more+'.ariaDisabled'),'true');
      assert.equal(await page(more+'.ariaDescription'),noList);
      await click('.omissions button');
      assert.equal(await feedback(),noList);
      assert(!await page(fixtureHost+'.hasAttribute("data-visited")'));
      await page(control+'.nextElementSibling.remove()');
      assert.notEqual(await page(more+'.ariaDisabled'),'true');
      assert.equal(await feedback(),'');
      await page(more+'.setAttribute("aria-disabled","true")');
      await click('.omissions button');
      assert(!await page(fixtureHost+'.hasAttribute("data-visited")'),'A disabled button cannot open a valid native target');
      await page(more+'.removeAttribute("aria-disabled");'+fixtureHost+'.dataset.stalled="yes"');
      await click('.omissions button');
      assert.equal(await page(more+'.ariaBusy'),'true');
      assert.equal(await feedback(),en?'Opening list…':'正在打开列表…');
      await page('delete '+fixtureHost+'.dataset.stalled;delete '+fixtureHost+'.dataset.visited');
      for(const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
        {type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      assert.equal(await feedback(),'');
      assert.notEqual(await page(more+'.ariaBusy'),'true');
      await page(liveNode('.omissions button')+'.click()');
      assert(!await page(fixtureHost+'.hasAttribute("data-visited")'));
      await click('.omissions button');
      for(let i=0;i<20 && !await page('!!'+nativeList);i++)await delay(50);
      assert(await page('!!'+nativeList));
      assert(!await page(fixtureHost+'.hasAttribute("data-opened")'));
      await page(nativeList+'.remove();'+fixtureHost+'.style.transform="";delete '+fixtureHost+'.dataset.visited');
      const reattached=await widget.pulse();
      assert(reattached.liveTicket>0);
      p.liveTicket=reattached.liveTicket;
      assert(await send(p.liveTicket,workers.slice(0,11),{liveCapped:2,liveMissing:1}));
      await checkGroup(running,true,11);
      assert.equal(await notice(),en?'Over limit: 2 · Unverified: 1':'超限 2 个 · 未核实 1 个');
      assert(await send(p.liveTicket,[],{liveMissing:1}));
      assert.equal(await notice(),en?'Unverified: 1':'未核实 1 个');
      assert(await page(more+'.checkVisibility()'));
      // The reader can retain an early failure beside the latest eleven successes.
      const successes=workers.slice(0,11).map((r,i)=>({...r,state:'completed',slot:i+10,endedAt:time+72000}));
      assert(await send(p.liveTicket,[rows[3],...successes],{liveCapped:1}));
      await checkGroup(issues,true,1);
      await checkGroup(finished,false,11);
      assert.deepEqual(await states(),['failed']);
      assert.equal(await notice(),en?'Over limit: 1':'超限 1 个');
      assert(await page(more+'.checkVisibility()'));
      assert(await send(p.liveTicket,[rows[1],{...rows[1],slot:5}]));
      assert.equal(await page(liveNode(agent(running))+'.ariaDisabled'),'true');
      await click(agent(running));
      assert.equal(await feedback(),unavailable);
      assert(!await page(fixtureHost+'.hasAttribute("data-visited")'));
      assert(await send(p.liveTicket));
      assert.equal(await notice(),'');
      assert.equal(await feedback(),'');
      const names=await liveText();
      assert.match(names,en?/Running command/:/执行命令/);
      assert.match(names,/Another task name/);
      assert.match(names,/00:17/);
      assert.match(names,/—/);
      assert.doesNotMatch(names,/PRIVATE|sk_sensitive|≈/);
      assert.match(names,en?/Interrupted/:/已中断/);
      assert.deepEqual(await groupOrder(),['issues','running','finished']);
      await checkGroup(issues,true,2);
      await checkGroup(running,true,1);
      await checkGroup(finished,true,1);
      assert.match(await page(liveNode(groupButton(issues))+'.textContent'),en?/Issues/:/异常/);
      assert.match(await page(liveNode(groupButton(running))+'.textContent'),en?/In progress/:/进行中/);
      assert.match(await page(liveNode(groupButton(finished))+'.textContent'),en?/Completed/:/已完成/);
      assert(!await visible('.attention'));
      await click(groupButton(issues));
      await checkGroup(issues,false,2);
      assert.equal(await page(liveNode(issues+' .detail')+'.innerText'),en?'Failed 1 · Interrupted 1':'失败 1 · 已中断 1');
      await enter(groupButton(issues));
      await checkGroup(issues,true,2);
      const rowFields=selector=>page('[...'+liveRoot+'.querySelectorAll('+JSON.stringify(selector)+')].map(x=>x.textContent)');
      const dots=await page(`[...${liveRoot}.querySelectorAll('[data-state]')].map(el=>{
        const css=getComputedStyle(el.querySelector('.face'),'::after');
        return [el.dataset.state,css.width,css.backgroundColor,css.borderStyle,css.animationName];
      })`);
      assert.equal(dots.length,4);
      assert(dots.every(row=>row[1]==='6px'));
      const colors=await page(`['ok','error','sub'].map(key=>{
        const probe=document.createElement('span');
        probe.style.color=getComputedStyle(${liveHost}).getPropertyValue('--'+key);
        return probe.style.color;
      })`);
      assert(colors.every(Boolean) && new Set(colors).size===3);
      for (const [i,state] of ['started','failed','completed'].entries())
        assert.equal(dots.find(row=>row[0]===state)[2],colors[i],state);
      assert.equal(dots.find(row=>row[0]==='aborted')[3],'solid');
      for (const [scheme,custom] of [['dark',''],['light',''],['dark','rgb(56, 72, 92)']]) {
        const [halo,surface]=await page(`(()=>{
          const aside=${fixtureHost};
          aside.style.colorScheme='${scheme}';
          aside.style.setProperty('--color-background-primary','${custom}');
          const face=${liveNode(running+' .face')};
          return [getComputedStyle(face,'::after').boxShadow,getComputedStyle(aside).backgroundColor];
        })()`);
        assert(halo.includes(custom||surface),scheme+' status halo '+halo+' on '+(custom||surface));
      }
      await page(fixtureHost+'.style.colorScheme="";'+fixtureHost+'.style.removeProperty("--color-background-primary")');
      assert.deepEqual(await rowFields(running+' .name'),['Duplicate']);
      assert.deepEqual(await rowFields(running+' .index'),['#1']);
      assert.deepEqual(await rowFields(finished+' .index'),['#2']);
      assert.match(await page(liveNode(running+' img.avatar')+'.getAttribute("src")'),/be806a0053d6\.svg$/);
      assert.match(await page(liveNode(finished+' img.avatar')+'.getAttribute("src")'),/fbade9c51600\.svg$/);
      const estimate=liveNode('[data-state=aborted] time');
      assert.equal(await page(estimate+'.textContent'),'00:17');
      for(const attr of ['title','ariaDescription'])assert.match(await page(estimate+'.'+attr),en?/estimat/i:/估算/);
      assert.doesNotMatch(await page(`[...${liveRoot}.querySelectorAll('time')].map(t=>
        t.textContent+getComputedStyle(t,'::before').content+getComputedStyle(t,'::after').content).join('')`),/≈/);
      const clock=()=>page(liveNode(running+' time')+'.textContent');
      const initial=await clock();
      await page(fixtureHost+'.style.width="175px"');
      assert(await page(liveHost+'.scrollWidth<='+liveHost+'.clientWidth'));
      await delay(1150);
      assert.notEqual(await clock(),initial);
      assert.match(await liveText(),/01:12/);
      const long='integration_compatibility_review_and_tests';
      const narrow=[
        {...rows[1],name:long,startedAt:time-3600000},
        {...rows[3],name:'A',startedAt:time,endedAt:time+18000},
        {slot:5,name:'B',state:'waiting',startedAt:time}
      ];
      assert(await send(p.liveTicket,narrow));
      assert.match(await page(liveNode('[data-state=started] .agent')+'.title'),/Integration compatibility review and tests/);
      assert.match(await clock(),/^01:\d\d:\d\d$/);
      for(const width of [175,240,295,296,320]){
        await page(fixtureHost+'.style.width="'+width+'px"');
        assert(await page(liveHost+'.scrollWidth<='+liveHost+'.clientWidth'),'summary fits '+width);
        assert(await page(`[...${liveRoot}.querySelectorAll('.agent')].every(b=>{
          const clock=b.querySelector('time'),state=b.querySelector('.state');
          const row=b.getBoundingClientRect(),end=clock.getBoundingClientRect(),label=state.getBoundingClientRect();
          return b.scrollWidth<=b.clientWidth && clock.scrollWidth<=clock.clientWidth &&
            end.width>0 && end.left>=row.left && end.right<=row.right+1 &&
            (${width}<240 || b.closest('[data-state=started]') ||
              state.scrollWidth<=state.clientWidth && label.right<=end.left && label.bottom>end.top && label.top<end.bottom);
        })`),'full clocks and compact short labels at '+width);
      }
      await page(fixtureHost+'.style.width="310px"');
      const extra=[{...rows[0],name:'gamma',slot:5},{...rows[0],name:'delta',slot:6}];
      assert(await send(p.liveTicket,[...rows,extra[0]]));
      await checkGroup(finished,true,2);
      const busy=[...rows,...extra];
      assert(await send(p.liveTicket,busy));
      await checkGroup(finished,false,3);
      assert.deepEqual(await states(),['aborted','failed','started']);
      await page(liveNode(groupButton(finished))+'.click()');
      await checkGroup(finished,false,3);
      await enter(groupButton(finished));
      await checkGroup(finished,true,3);
      assert(await send(p.liveTicket,[...busy,{slot:7,state:null}]));
      await checkGroup(finished,true,3);
      await click(groupButton(finished));
      await checkGroup(finished,false,3);
      await checkGroup(running,true,1);
      await click(groupButton(running));
      await checkGroup(running,false,1);
      await checkGroup(finished,false,3);
      // A follow-up moves from the folded finished list back into active work.
      const followup={...rows[0],state:'started',endedAt:null,activity:'search'};
      assert(await send(p.liveTicket,[followup,...busy.slice(1)]));
      await checkGroup(running,false,2);
      await checkGroup(finished,false,2);
      await checkGroup(issues,true,2);
      await click(groupButton(running));
      await checkGroup(running,true,2);
      await checkGroup(finished,false,2);
      assert.deepEqual(await rowFields(running+' .name'),['Duplicate','Duplicate']);
      assert.match(await liveText(),en?/Searching/:/搜索中/);
      assert(await send(p.liveTicket,busy));
      await checkGroup(finished,false,3);
      await click(groupButton(finished));
      await checkGroup(finished,true,3);
      assert.match(await liveText(),/01:12/);
      assert.doesNotMatch(await page(liveNode(finished+' [role=listitem]')+'.textContent'),/已完成|Completed|Done/);
      assert(await send(p.liveTicket));
      const open=agent(running);
      // A summary-level caption is not a child-specific native row.
      await page(`(()=>{
        const text=document.createElement('span');
        text.dataset.slot='thread-summary-panel-item-label';
        ${control}.append(text);
      })()`);
      assert.notEqual(await page(liveNode(open)+'.ariaDisabled'),'true');
      await page(liveNode(open)+'.click()');
      assert.equal(await page(fixtureHost+'.hasAttribute("data-visited")'),false);
      assert(await send(p.liveTicket),'an identical refresh must leave the existing target operable');
      await page(fixtureHost+'.dataset.stalled="yes";'+liveNode(open)+'.focus()');
      for(const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
        {type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,...(type==='keyDown'?{text:'\r'}:{})});
      assert.equal(await page(liveNode(open)+'.ariaBusy'),'true');
      assert.equal(await feedback(),en?'Opening subagent…':'正在打开子智能体…');
      for(const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
        {type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      assert.equal(await feedback(),'');
      assert.notEqual(await page(liveNode(open)+'.ariaBusy'),'true');
      await click(open);
      for (let i=0;i<65 && await page(liveNode(open)+'.ariaBusy==="true"');i++) await delay(50);
      assert.equal(await feedback(),en?'Opening timed out. Try again.':'打开超时，请重试');
      assert.equal(await page(liveRoot+'.activeElement==='+liveNode(open)),true);
      await page('delete '+fixtureHost+'.dataset.stalled;delete '+fixtureHost+'.dataset.visited');
      await page(fixtureHost+'.dataset.paged="yes"');
      await click(open);
      for (let i=0;i<50 && !await page(fixtureHost+'.dataset.opened');i++) await delay(50);
      assert.equal(await page(fixtureHost+'.dataset.visited'),'yes');
      assert.equal(await page(fixtureHost+'.dataset.paged'),'done');
      await page(fixtureHost+'.style.transform=""');
      assert.equal(await page(fixtureHost+'.dataset.opened'),'target');
      assert.equal(await feedback(),'');
      await page(nativeList+'.remove();'+fixtureHost+'.dataset.collision="yes";delete '+fixtureHost+'.dataset.opened');
      await click(open);
      for (let i=0;i<50 && !await page('!!'+nativeList);i++) await delay(50);
      assert.equal(await page(nativeList+'.querySelectorAll("button").length'),2);
      await delay(150);
      assert.equal(await page(fixtureHost+'.hasAttribute("data-opened")'),false,'No guess for identical names and avatars');
      assert.equal(await feedback(),unavailable);
      await page(nativeList+'.remove();'+fixtureHost+'.style.transform=""');
      await page(toggle+'.setAttribute("aria-expanded","false")');
      assert.equal((await widget.pulse()).liveTicket,0);
      assert.equal(await page('!!'+liveHost),false);
      await page(toggle+'.setAttribute("aria-expanded","true")');
      const next=await widget.pulse();
      assert(next.liveTicket>p.liveTicket);
      await send(p.liveTicket);
      assert.equal(await page('!!'+liveHost),false);
      await send(next.liveTicket);
      assert.match(await liveText(),/Duplicate/);
      const supplement='.supplement';
      const supplementOpen=()=>page(liveNode(supplement)+'.ariaExpanded');
      const marks=()=>page('[...document.querySelectorAll("#sample-agents [data-dg-agent-time]")].filter(b=>b.shadowRoot).map(b=>b.shadowRoot.textContent)');
      // Two native buttons with identical names and distinct confirmed icons,
      // in reverse ledger order. Never replace, hide or retarget host controls.
      await page('('+addDirectSummary+')()');
      assert(await send(next.liveTicket,rows.slice(0,2)));
      const labels=await marks();
      assert.equal(labels.length,2);
      assert.match(labels[0],en?/Running command.*\d\d:\d\d/:/执行命令.*\d\d:\d\d/);
      assert.match(labels[1],en?/Completed.*01:12/:/已完成.*01:12/);
      assert.equal(await page(liveRoot+'.querySelectorAll(".agent").length'),0);
      assert(!await visible('.attention') && !await visible(supplement));
      assert(await send(next.liveTicket,[{...rows[0],startedAt:null,approximate:true},rows[1]]));
      assert.match((await marks())[1],/ · —$/,'unknown intervals do not get estimate markers');
      assert(await send(next.liveTicket,[{...rows[0],approximate:true},rows[1]]));
      assert.doesNotMatch((await marks())[1],/≈/);
      const inlineEstimate=fixtureHost+'.querySelector(".native button:last-child [data-dg-agent-time]").shadowRoot.querySelector("time")';
      for(const attr of ['title','ariaDescription'])assert.match(await page(inlineEstimate+'.'+attr),en?/estimat/i:/估算/);
      assert(await send(next.liveTicket,rows.slice(0,2)));
      const swap=()=>page(`(()=>{
        const [a,b]=${fixtureHost}.querySelectorAll('.native img');
        [a.src,b.src]=[b.getAttribute('src'),a.getAttribute('src')];
      })()`);
      await swap();
      assert.match((await marks())[0],/01:12/,'reusing both nodes together must swap their status, too');
      await swap();
      assert.match((await marks())[1],/01:12/);
      assert(await send(next.liveTicket,rows.slice(0,2),{liveMissing:1}));
      assert.deepEqual(await marks(),[],'partial reports never attach to native rows');
      assert.equal(await notice(),en?'Unverified: 1':'未核实 1 个');
      assert(!await visible('.omissions button'),'no list control in direct mode');
      assert(await visible(supplement));
      assert.equal(await supplementOpen(),'false');
      assert.deepEqual(await states(),[]);
      await page(liveNode(supplement)+'.click()');
      assert.equal(await supplementOpen(),'false');
      await click(supplement);
      assert.equal(await supplementOpen(),'true');
      assert.deepEqual(await states(),['completed','started']);
      assert.equal(await page(liveRoot+'.querySelectorAll(".agent[aria-disabled=true]").length'),2);
      await enter(agent(running));
      assert(!await page(fixtureHost+'.hasAttribute("data-native")'));
      assert(!await page('!!'+nativeList));
      await enter(supplement);
      assert.equal(await supplementOpen(),'false');
      assert.deepEqual(await states(),[]);
      assert(await send(next.liveTicket,rows.slice(0,2),{liveCapped:1}));
      assert.deepEqual(await marks(),[]);
      assert.equal(await notice(),en?'Over limit: 1':'超限 1 个');
      assert(!await visible('.omissions button'));
      assert.equal(await supplementOpen(),'false');
      assert(await send(next.liveTicket,rows.slice(0,2)));
      assert(!await visible(supplement));
      assert.deepEqual((await marks()).map(x=>x.includes('01:12')),[false,true]);
      assert.equal(await page(fixtureHost+'.querySelectorAll(".native button:enabled").length'),2);
      await page(fixtureHost+'.style.width="175px"');
      assert(await page(fixtureHost+'.scrollWidth<='+fixtureHost+'.clientWidth'));
      const point=await page(`(()=>{
        const b=${fixtureHost}.querySelector('.native button:last-child'),{x,y,width,height}=b.getBoundingClientRect();
        const p={x:x+width/2,y:y+height/2};
        return b.contains(document.elementFromPoint(p.x,p.y))&&p;
      })()`);
      assert(point);
      for(const type of ['mousePressed','mouseReleased'])
        await conn.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
      assert.equal(await page(fixtureHost+'.dataset.native'),'1');
      await page(control+'.querySelector("img").src="/assets/fbade9c51600.svg"');
      assert.deepEqual(await marks(),[],'two native buttons now have the same name and avatar');
      assert.equal(await supplementOpen(),'false');
      await click(supplement);
      assert.equal(await page(liveNode(agent(running))+'.ariaDisabled'),'true');
      await click(supplement);
      await page(control+'.querySelector("img").src="/assets/be806a0053d6.svg"');
      assert.equal((await marks()).length,2);
      assert(!await visible(supplement));
      await page(control+'.querySelector("[data-slot=thread-summary-panel-item-label]").firstChild.data="Recycled"');
      assert.equal((await marks()).length,1);
      await page(control+'.querySelector("[data-slot=thread-summary-panel-item-label]").textContent="Duplicate"');
      assert.equal((await marks()).length,2);
      assert(await send(next.liveTicket,[rows[1],{...rows[1],slot:5}]));
      assert.deepEqual(await marks(),[],'one native button cannot stand for two reports');
      assert(await send(next.liveTicket,rows.slice(0,2)));
      await page(control+'.replaceWith('+control+'.cloneNode(true))');
      assert.equal((await marks()).length,2,'a recycled node must get a new verified view');
      await page(fixtureHost+'.querySelector(".native").replaceChildren(window.savedSummary);delete window.savedSummary');
      assert.deepEqual(await marks(),[]);
      await page(fixtureHost+'.style.width="310px"');
      assert(await send(next.liveTicket,rows));
      await checkGroup(finished,true,1);
      await click(groupButton(finished));
      await checkGroup(finished,false,1);
      assert(await send(next.liveTicket,[],{liveMissing:1}));
      assert.equal(await notice(),en?'Unverified: 1':'未核实 1 个');
      assert.deepEqual(await groupOrder(),[]);
      const counts={liveCapped:2,liveMissing:1};
      const mix=[...rows,{slot:5,state:'waiting',startedAt:time},{slot:6,state:null}];
      assert(await send(next.liveTicket,mix,counts));
      assert.deepEqual(await groupOrder(),['issues','running','unknown','finished']);
      await checkGroup(issues,true,2);
      await checkGroup(running,true,2);
      assert.equal(await page(liveNode(running+' .detail')+'.innerText'),en?'Waiting 1':'等待中 1');
      await checkGroup(unknown,true,1);
      assert.match(await page(liveNode(groupButton(unknown))+'.textContent'),en?/Unknown/:/状态未知/);
      await checkGroup(finished,false,1);
      assert.deepEqual(await states(),['aborted','failed','started','unknown','waiting']);
      assert.equal(await notice(),en?'Over limit: 2 · Unverified: 1':'超限 2 个 · 未核实 1 个');
      assert(await send(next.liveTicket,[followup,...mix.slice(1)],counts));
      assert.deepEqual(await states(),['aborted','failed','started','started','unknown','waiting']);
      assert.deepEqual(await groupOrder(),['issues','running','unknown']);
      await page(liveNode(groupButton(running))+'.focus()');
      assert(await send(next.liveTicket,[rows[0],rows[2],mix[5]],counts));
      assert(await page(liveRoot+'.activeElement==='+liveNode(groupButton(unknown))),'focus follows the next visible group');
      assert(await send(next.liveTicket,[rows[0]]));
      await checkGroup(finished,false,1);
      assert(await page(liveRoot+'.activeElement==='+liveNode(groupButton(finished))));
      assert.deepEqual(await states(),[]);
      await enter(groupButton(finished));
      await checkGroup(finished,true,1);
      assert.deepEqual(await states(),['completed']);
      assert.equal((await widget.pulse()).liveTicket,next.liveTicket);
      await click(groupButton(finished));
      await page(toggle+'.setAttribute("aria-expanded","false")');
      assert.equal((await widget.pulse()).liveTicket,0);
      assert.equal(await page('!!'+liveHost),false);
      await page(toggle+'.setAttribute("aria-expanded","true")');
      const restored=await widget.pulse();
      assert(restored.liveTicket>next.liveTicket);
      assert(await send(restored.liveTicket,rows));
      await checkGroup(finished,false,1);
      assert(await send(restored.liveTicket,[followup,rows[1]]));
      await page(liveNode(running+' .agent[data-slot="2"]')+'.focus()');
      assert(await send(restored.liveTicket,rows));
      assert(await page(liveRoot+'.activeElement==='+liveNode(groupButton(finished))),'a focused row entering a folded group focuses its heading');
      await page('document.body.append(document.getElementById("sample-agents").cloneNode(true))');
      assert.equal((await widget.pulse()).liveTicket,0);
      await reset();
      await reset();
      await widget.remove();
      assert.equal(await page('!!'+liveHost),false);
    }
    ok('capped and unverified live tasks stay separate in both languages, View all opens only the verified native list');
    ok('agent navigation explains unavailable controls, handles keyboard cancellation and times out without guessing');
    ok('unique native rows carry status in place, collisions and reuse invalidate decorations without touching host navigation');
    ok('success folds preserve exceptions, limits and unknown states, remember trusted changes and follow renewed work');
    ok('partial native summaries remain usable and only expand read-only supplemental rows on demand');
    ok('compact labels and complete clocks fit narrow summaries, keyboard focus tracks moving tasks and disappearing groups');
    ok('live groups keep counts, folds, native names, icons and calibrated times while tasks move');
    ok('native summary keeps controls, filters private data, routes only trusted unique matches and drops stale subscriptions');
  } finally {
    await widget.remove();
    await reset();
    widget.config=original;
  }
}
async function checkAgentNavigation(widget) {
  const original=widget.config;
  const host='document.getElementById("sample-agents")',list='document.getElementById("sample-agent-list")';
  const all='.omissions button',open=()=>clickControl('.agent',liveRoot);
  const waitFor=async expr=>{
    for(let i=0;i<40;i++) {if(await page(expr))return;await delay(40);}
    assert.fail('Expected '+expr);
  };
  const change=body=>page(`(()=>{const list=${list},host=${host};${body};return true})()`).then(assert.ok);
  const cancel=async()=>{
    for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',
      {type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    assert.notEqual(await page(liveNode('.agent')+'.ariaBusy'),'true');
  };
  try {
    widget.config={privacy:{...optedIn,language:'zh-CN'}};
    await widget.mount();
    await page('('+addAgentSummary+')()');
    await change('host.querySelector(".native button").click();host.style.transform=""');
    await waitFor('!!'+list);
    const p=await widget.pulse();
    assert(p.liveTicket>0);
    assert(await widget.update(p.id,{liveTicket:p.liveTicket,liveCapped:1,
      liveRows:[{name:'duplicate',slot:1,avatar:0,state:'started',startedAt:Date.now()}]},undefined,p.epoch));
    // The first group alone looks unique. A second group has an exact collision.
    await change(`
      const other=list.firstChild.cloneNode(true);
      other.querySelector('h2').textContent='新分组 · 2';
      list.append(other)`);
    for(const edit of ['',
      'list.lastChild.firstChild.textContent="Done · 2";list.lastChild.querySelector("button:last-child img").src="/assets/000000000000.svg"',
      'list.lastChild.querySelector("h2").remove()']) {
      await change(edit);
      await open();
      assert(!await page(host+'.dataset.opened'));
      assert.equal(await page(liveNode('[role=status]')+'.textContent'),'无法唯一匹配子智能体');
    }
    // Replacing a button without loading another row is not progress.
    await change(`
      list.lastChild.remove();
      const second=list.firstChild.cloneNode(true),group=second.lastChild;
      group.lastChild.remove();
      second.firstChild.textContent='Done · 3';
      const more=document.createElement('button');
      more.textContent='Show 2 more';more.type='button';
      host.dataset.pages=0;
      more.onclick=function again(){
        host.dataset.pages++;
        const next=this.cloneNode(true);
        next.onclick=again;this.replaceWith(next);
      };
      second.append(more);list.append(second)`);
    await open();
    await delay(300);
    assert.equal(await page(host+'.dataset.pages'),'1');
    await cancel();
    // Stop after three successful expansions. Reuse the same button to load the rest.
    await change(`
      const second=list.lastChild,more=second.lastChild,group=more.previousElementSibling;
      host.dataset.pages=0;
      second.firstChild.textContent='Done · 6';
      more.textContent='Show 1 more';
      more.onclick=()=>{
        host.dataset.pages++;
        group.append(group.firstChild.cloneNode(true));
        if(group.childElementCount===6)more.remove();
      }`);
    await delay(120);
    assert.equal(await page(host+'.dataset.pages'),'0','cancelled navigation stays cancelled');
    await open();
    await waitFor(host+'.dataset.pages==="3"');
    await delay(180);
    assert.equal(await page(host+'.dataset.pages'),'3');
    assert(!await page(host+'.dataset.opened'));
    await cancel();
    await open();
    await waitFor(host+'.dataset.opened==="target"');
    assert.equal(await page(host+'.dataset.pages'),'5');
    ok('all native groups must be verified and reused pagination needs progress, a limit and cancellation');
    const detail=`
      delete host.dataset.opened;
      const sections=[...list.children],back=document.createElement('button');
      back.type='button';back.ariaLabel='返回子代理列表';
      back.onclick=()=>{host.dataset.returns++;list.replaceChildren(...sections);};
      list.replaceChildren(back)`;
    await change(detail+';host.dataset.returns=0;list.append(back.cloneNode(true))');
    await widget.pulse();
    assert.equal(await page(liveNode(all)+'.ariaDisabled'),'true');
    await clickControl(all,liveRoot);
    assert.equal(await page(host+'.dataset.returns'),'0');
    await change('list.lastChild.remove()');
    await widget.pulse();
    assert.notEqual(await page(liveNode(all)+'.ariaDisabled'),'true');
    assert.equal(await page(liveNode(all)+'.textContent'),'返回列表');
    await clickControl(all,liveRoot);
    await waitFor(liveNode(all)+'.ariaDisabled==="true"');
    assert.equal(await page(host+'.dataset.returns'),'1');
    assert(!await page(host+'.dataset.opened'));
    await change(detail);
    await open();
    await waitFor(host+'.dataset.opened==="target"');
    assert.equal(await page(host+'.dataset.returns'),'2');
    ok('only a unique native back control can return to the list or switch directly to another child');
    await change(detail);
    await page(liveNode('.agent')+'.focus()');
    await page(liveNode('.agent')+'.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
    assert.equal(await page(host+'.dataset.returns'),'2','ignore untrusted Esc');
    await cancel();
    assert.equal(await page(host+'.dataset.returns'),'3');
    await open();
    await waitFor(host+'.dataset.opened==="target"');
    await change('list.remove();host.style.transform="translateX(120%)"');
    assert.equal((await widget.pulse()).liveTicket,0);
    await change('host.style.transform=""');
    const returned=await widget.pulse();
    assert(returned.liveTicket>p.liveTicket);
    const refresh=()=>widget.update(returned.id,{liveTicket:returned.liveTicket,liveRows:[
      {slot:1,name:'other',avatar:2,state:'started',startedAt:Date.now()},
      {slot:2,name:'duplicate',avatar:0,state:'completed',startedAt:Date.now()-2000,endedAt:Date.now()}
    ]},undefined,returned.epoch);
    assert(await refresh());
    assert(await page(liveRoot+'.activeElement==='+liveNode('[data-slot="2"]')),'return to matching task even when the old slot was reused');
    await change('delete host.dataset.opened;host.querySelector(".native button").click();host.style.transform=""');
    await waitFor('!!'+list);
    await clickControl('[data-slot="2"]',liveRoot);
    await waitFor(host+'.dataset.opened==="target"');
    await change('document.querySelector("[contenteditable]").focus();list.remove()');
    await widget.pulse();
    assert(await page('document.activeElement.isContentEditable'),'do not take focus away from the composer');
    ok('scoped Escape and focus restoration respect trusted input and refreshed slots');
  } finally {
    await widget.remove();
    await page(host+'?.remove();'+list+'?.remove()');
    widget.config=original;
  }
}
async function checkAgentDetails(widget) {
  const original=widget.config;
  const host='document.getElementById("sample-agents")';
  const tip=liveNode('.agent-tip[role=tooltip]');
  const visible=()=>page('!!'+tip+'?.checkVisibility()');
  const text=async()=>await visible()?page(tip+'.innerText'):'';
  const row=slot=>liveNode('.agent[data-slot="'+slot+'"]');
  const move=async target=>{
    const point=target?await page(`(()=>{
      const button=${target},root=button.getRootNode();
      const r=button.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return document.elementFromPoint(x,y)===root.host && button.contains(root.elementFromPoint(x,y)) && {x,y};
    })()`):{x:2,y:2};
    assert(point,'the intended agent must be under the pointer');
    await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
  };
  const cleanup=async()=>{
    await move();
    await widget.remove();
    await page(host+'?.remove();delete window.savedSummary');
  };
  try {
    for(const en of [false,true]){
      await move();
      widget.config={privacy:{...optedIn,language:en?'en':'zh-CN'}};
      await widget.mount();
      await page('('+addAgentSummary+')('+en+')');
      const {id,epoch,liveTicket,liveSlot}=await widget.pulse();
      assert(id===A && liveTicket>0);
      assert.equal(liveSlot,0);
      const startedAt=Date.now()-180000;
      // Same label, distinct native icons, reversed native order and non-positional slots.
      const liveRows=[
        {name:'duplicate',avatar:1,slot:47,state:'completed',startedAt,endedAt:startedAt+110000},
        {name:'duplicate',avatar:0,slot:31,state:'started',startedAt,activity:'command'}
      ];
      const first={slot:31,model:'gpt-alpha',effort:'xhigh',tokens:100,capacity:400,total:817};
      const second={slot:47,model:'gpt-beta',effort:'medium',tokens:200,capacity:500,total:932};
      const send=async detail=>widget.update(id,{liveTicket,liveRows,...(detail?{liveDetail:{
        visit:(await widget.pulse()).liveVisit,
        assigned:false,prior:false,partial:false,lastAt:Date.now()-70000,...detail,private:'PRIVATE'
      }}:{})},undefined,epoch);
      const slot=async()=>{
        const p=await widget.pulse();
        assert.equal(p.liveTicket,liveTicket);
        return p.liveSlot;
      };
      const requested=async expected=>{
        for(let i=0;i<40;i++){
          const current=await slot();
          if(current===expected)return;
          assert.equal(current,0,'must not request a different child');
          await delay(40);
        }
        assert.fail('No request for live slot '+expected);
      };
      const dismissed=async()=>{
        assert.equal(await slot(),0);
        assert(!await visible(),'an inactive row must not retain a visible tooltip');
      };
      const check=async(detail,pct)=>{
        assert(await send(detail));
        const info=await text();
        for(const value of [detail.model,detail.effort,String(detail.total)])assert(info.includes(value),info);
        assert.match(info,new RegExp(pct+'(?:[.]0+)?%'));
        assert.match(info,en?/Last activity/i:/最近活动/);
        assert.match(info,/01:1\d/);
        assert.doesNotMatch(info,/PRIVATE/);
        assert(await page(`(()=>{
          const t=${tip},b=t.getBoundingClientRect();
          return b.width>0 && b.height>0 && b.left>=0 && b.top>=0 &&
            b.right<=innerWidth+1 && b.bottom<=innerHeight+1 && t.scrollWidth<=t.clientWidth+1;
        })()`),'tooltip fits at the right edge');
      };
      assert(await send());
      await page(`(()=>{
        const b=${row(31)};
        for(const type of ['pointerover','pointerenter'])b.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'mouse'}));
        for(const type of ['focus','focusin'])b.dispatchEvent(new FocusEvent(type,{bubbles:true}));
      })()`);
      await delay(350);
      await dismissed();
      assert(await send(first));
      await dismissed();
      // Passing over a task without dwelling must cancel the pending request.
      await move(row(31));
      await move();
      await delay(350);
      await dismissed();
      await move(row(31));
      await requested(31);
      await check(first,25);
      const oldVisit=(await widget.pulse()).liveVisit;
      await move(row(47));
      await requested(47);
      assert(await send(first));
      assert.equal(await slot(),47);
      assert.doesNotMatch(await text(),/gpt-alpha|xhigh|817/,'a delayed sibling cannot populate the new target');
      await check(second,40);
      assert.doesNotMatch(await text(),/gpt-alpha|xhigh|817/);
      await move();
      await dismissed();
      await page(row(31)+'.focus()');
      await requested(31);
      assert(await send({...first,visit:oldVisit}));
      assert.doesNotMatch(await text(),/gpt-alpha|817/,'returning to the same slot must reject an old visit');
      assert(await send({...first,assigned:true,partial:true,prior:true,total:0}));
      assert.match(await text(),en?/Assigned model/:/指派模型/);
      assert.match(await text(),en?/Previous window/:/上次窗口/);
      assert.match(await text(),en?/0 · Partial/:/0 · 部分/);
      await check(first,25);
      await page(row(31)+'.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,composed:true}))');
      assert.equal(await slot(),31,'synthetic Escape does not dismiss a trusted request');
      for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',
        {type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      await dismissed();
      assert(await page(liveRoot+'.activeElement==='+row(31)),'Escape leaves focus on the task');
      assert(await send(first));
      await dismissed();
      await page(row(47)+'.focus()');
      await requested(47);
      await check(second,40);
      await page(row(47)+'.blur()');
      await dismissed();

      await page('('+addDirectSummary+')()');
      assert(await send());
      const native=host+'.querySelector(".native button:last-child")';
      assert(await page('!!'+native+'.querySelector("[data-dg-agent-time]")'));
      await page(native+'.focus()');
      await requested(47);
      await check(second,40);
      await page(native+'.querySelector("img").src="/assets/be806a0053d6.svg"');
      assert.equal(await page(host+'.querySelectorAll("[data-dg-agent-time]").length'),0);
      await dismissed();
      assert(await send(second));
      await dismissed();
      assert(await page('document.activeElement==='+native),'native focus survives losing the unique match');
      assert(!await page(host+'.hasAttribute("data-native")'),'detail previews never click native controls');
      await cleanup();
    }
    ok('trusted hover and keyboard focus request one agent by slot and dismiss late or recycled details in both languages');
  } finally {
    await cleanup();
    widget.config=original;
  }
}
// The active thread and the summary can live in parallel active pages.
// A display:contents page has no rectangle of its own, unlike its visible panel.
async function checkSplitAgentSummary(widget) {
  const right='document.getElementById("summary-page")';
  const rail='document.getElementById("sample-agents")';
  const surface='document.querySelector("main[data-app-shell-main-surface]")';
  const pane=surface+'.querySelector("[data-app-shell-main-pane]")';
  const assertOff=async reason=>{
    assert.equal((await widget.pulse()).liveTicket,0,reason);
    assert.equal(await page('!!'+liveHost),false,reason);
  };
  const show=async (p,id=A)=>{
    assert(p.liveTicket>0 && p.id===id);
    const startedAt=Date.now()-60000;
    assert(await widget.update(id,{liveTicket:p.liveTicket,liveRows:[
      {slot:1,name:'alpha',state:'started',startedAt},
      {slot:2,name:'beta',state:'completed',startedAt,endedAt:startedAt+17000}
    ]},undefined,p.epoch));
    assert.equal(await page(liveRoot+'.querySelectorAll("time[datetime]").length'),2);
    assert.match(await liveText(),/00:17/);
  };
  try {
    await page('('+addAgentSummary+')()');
    await page(`(()=>{
      const main=document.querySelector('main'), aside=${rail};
      main.setAttribute('data-app-shell-main-surface','default');
      const pane=document.createElement('div');
      pane.setAttribute('data-app-shell-main-pane','true');
      const thread=document.createElement('div'), summary=document.createElement('div');
      thread.dataset.appShellActivePage=summary.dataset.appShellActivePage='true';
      summary.id='summary-page';
      summary.style.display='contents';
      aside.setAttribute('data-app-shell-focus-area','right-panel');
      thread.append(...main.childNodes);
      pane.append(thread);
      summary.append(aside);
      main.append(pane,summary);
    })()`);
    await widget.mount();
    const first=await widget.pulse();
    await show(first);
    await page(right+'.dataset.appShellActivePage="false"');
    await assertOff('inactive summary');
    await page(right+'.dataset.appShellActivePage="true"');
    for (const [key,value] of [['workSideChat',''],['tabId','side-chat:other'],['tabId','sidechat-1'],
      ['appShellTabPanelController','right'],['chatgptComposer',''],['dotComposer','']]) {
      await page(right+'.dataset.'+key+'='+JSON.stringify(value));
      await assertOff('unrelated surface '+key+' '+value);
      await page('delete '+right+'.dataset.'+key);
    }
    await page(pane+'.append('+right+')');
    await assertOff('another page inside the main pane');
    await page(`(()=>{
      const other=document.createElement('main');
      other.id='other-surface';
      other.setAttribute('data-app-shell-main-surface','default');
      document.body.append(other);
      other.append(${right});
    })()`);
    await assertOff('another surface');
    await page(surface+'.append('+right+');'+rail+'.setAttribute("data-app-shell-focus-area","main")');
    await assertOff('unrecognized sibling');
    await page(rail+'.setAttribute("data-app-shell-focus-area","right-panel");'+rail+'.after('+rail+'.cloneNode(true))');
    await assertOff('two summaries');
    await page(right+'.lastElementChild.remove()');
    const again=await widget.pulse();
    assert(again.liveTicket>first.liveTicket);
    await show(again);
    const fold='[data-group=finished] .toggle';
    await clickControl(fold,liveRoot);
    assert.equal(await page(liveNode(fold)+'.ariaExpanded'),'false');
    await page(pin+'.setAttribute("data-above-composer-conversation-id","local:'+B+'")');
    const changed=await widget.pulse();
    assert.equal(changed.id,B);
    assert.equal(await page('!!'+liveHost),false);
    assert.equal(await widget.update(A,{liveTicket:again.liveTicket,liveRows:[]},undefined,again.epoch),false);
    await show(await widget.pulse(),B);
    assert.equal(await page(liveNode(fold)+'.ariaExpanded'),'true','no preference leaks to another thread');
    await page(pin+'.setAttribute("data-above-composer-conversation-id","local:'+A+'")');
    await show(await widget.pulse());
    assert.equal(await page(liveNode(fold)+'.ariaExpanded'),'true','leaving a thread clears its temporary folds');
    ok('split summary binds only to its active main surface and clears on thread changes');
  } finally {
    await widget.remove();
    await page(`(()=>{
      const main=${surface}, thread=${pane}.firstElementChild;
      ${pin}.setAttribute('data-above-composer-conversation-id','local:${A}');
      main.replaceChildren(...thread.childNodes);
      main.removeAttribute('data-app-shell-main-surface');
      document.getElementById('other-surface')?.remove();
    })()`);
  }
}
// The controller publishes primary numbers before it delivers the companion,
// which can still move the entry. Observe the DOM first: a pulse invalidates
// outstanding deliveries. A disabled/unavailable companion needs no space.
async function waitForComposerLayout(widget,until,label){
  let polls=0;
  await until(async()=>await page('!!document.querySelector("[data-dg-keke]")') ||
    ++polls%10===0 && !(await widget.pulse()).keke?.mount,label+' waiting for composer layout');
  count('composerReady');
  if(polls)count('composerPending');
}

// The base rename can be observed before the side files and the renderer's
// matching receipt. Poll the UI while a write is in flight. Keep the independent
// on-disk assertions below, without holding open the controller's targets.
async function savedPreference(widget,until,name,expected) {
  const state=await widget.pulse();
  const label='watch '+name+'='+expected;
  assert.equal(state.settings[name],expected,label+' did not reach the renderer');
  const receipt=()=>page(panel+'.querySelector(".save-state").textContent');
  await until(async()=>{
    const status=await receipt();
    assert.notEqual(status,'仅在本窗口生效，保存失败',label+' rejected by the writer');
    return status==='已保存到本机';
  },label+' waiting for the save receipt');
  const saved=await widget.pulse();
  assert.equal(saved.generation,state.generation,label+' renderer changed during the save');
  assert.equal(saved.dirty,0,label+' still pending');
  assert.equal(saved.settings[name],expected,label+' changed during the save');
  // On re-enable the companion can still be reserving space alongside the
  // composer. Resolve this before reopen() measures the real click target.
  if(name==='enabled' && expected && saved.keke?.mount)await waitForComposerLayout(widget,until,label);
}

// Exercise the shipping controller in a copy under the disposable profile, with
// artificial rollouts. This never calls the activation code or the live adapter.
async function checkLoop(widget,snap) {
  const lab=join(dir,'pt-loop');
  const src=join(lab,'src'), run=join(lab,'.runtime'), logs=join(lab,'sessions','2026','12','12');
  for (const folder of [src,run,logs]) await mkdir(folder,{recursive:true});
  await copyWatchSources(src,[
    'keke-assets.mjs','update-package.mjs','version-store.mjs','keke-extra-read.mjs',
    'keke-extra-notes.mjs','keke-extra-sip.mjs','keke-extra-list.mjs','keke-extra-yawn.mjs',
    'keke-extra-sleep.mjs','keke-extra-peek.mjs'
  ]);
  const logFile=id=>join(logs,'rollout-test-'+id+'.jsonl');
  const initialSeconds=Math.floor(Date.now()/1000)-3600;
  const tokens=n=>({
    total_tokens:12500*n,input_tokens:12000*n,cached_input_tokens:9000*n,
    output_tokens:500*n,reasoning_output_tokens:300*n
  });
  for (const [id,factor,capacity] of [[A,1,25000],[B,2,100000]]) {
    const one=tokens(factor), turn=tokens(2*factor), thread=tokens(3*factor);
    const rows=[
      {type:'session_meta',payload:{id}},
      {type:'turn_context',payload:{turn_id:'one',model:'gpt-6.3-astra',effort:'max'}},
      {type:'token_usage_record',payload:{thread_id:id,turn_id:'one',response_id:'r',usage:one,turn_token_usage:turn,thread_token_usage:thread,
        ...(id===A?{response_model:'demo-returned',system_fingerprint:'fp_1234abcd'}:{})}},
      {type:'event_msg',payload:{type:'task_complete',turn_id:'one',duration_ms:20000,time_to_first_token_ms:1500}},
      {type:'event_msg',payload:{type:'token_count',info:{last_token_usage:one,total_token_usage:thread,model_context_window:capacity,last_usage_includes_reasoning:true}}}
    ];
    const reset=Math.floor(Date.now()/1000)+10800;
    for (const used of [9,14,19]) {
      rows.push({type:'event_msg',payload:{type:'token_count',rate_limits:{
        limit_id:'codex',plan_type:'pro',primary:{used_percent:used,window_minutes:300,resets_at:reset},
        secondary:{used_percent:35,window_minutes:10080,resets_at:1000000}
      }}});
    }
    await writeFile(logFile(id),rows.map((x,i)=>JSON.stringify({timestamp:new Date((initialSeconds+i)*1000),...x})).join('\n')+'\n');
  }
  const file=join(src,'runner.mjs'), lock=join(run,'active.lock');
  // Sidebar navigation visits Overview. Keep this temporary controller offline.
  const {PriceFeed}=await import(pathToFileURL(join(src,'price-feed.mjs')).href);
  PriceFeed.prototype.refresh=async function(){return this.current;};
  const {watch}=await import(pathToFileURL(file).href);
  const act=mode=>promisify(execFile)(process.execPath,[file,mode],{windowsHide:true,timeout:15000});
  const report={switches:0,reloads:0};
  const until=async (check,description='')=>{
    for(let k=0;k<60;k++){if(await check()) return; await delay(100);}
    throw Error('LOOP_TIMEOUT '+description);
  };
  const shown=async n=>(await page(panel+'.querySelector(".label").textContent')).includes(n+'%');
  const point=id=>page(pin+'.setAttribute("data-above-composer-conversation-id","local:'+id+'")');
  const checkUsage=async expected=>{
    assert.equal(await page(panel+'.querySelector(".label").textContent'),expected.label);
    assert.equal(await page(panel+'.querySelector(".speed-label").textContent'),expected===usageA?'50.0 tok/s':'100.0 tok/s');
    await clickControl('.entry');
    // The cache values are available before the popover finishes moving.
    // Wait for the actual entrance, then hit-test the buttons as usual.
    const opened=await conn.send('Runtime.evaluate',{expression:`(async()=>{
      const panelNode=${panel}.querySelector('.panel');
      await Promise.all(panelNode.getAnimations().filter(a=>a.animationName==='pt-pop-in').map(a=>a.finished));
      return panelNode.matches(':popover-open') && panelNode.checkVisibility({opacityProperty:true,visibilityProperty:true});
    })()`,awaitPromise:true,returnByValue:true,timeout:1800});
    assert.equal(opened.result?.value,true,'Usage popover is open and visible');
    await checkCacheCard(expected.factor);
    await clickControl('.ctx-switch [data-scope=thread]');
    await checkCacheCard(3*expected.factor);
    await clickControl('.ctx-switch [data-scope=last]');
    await checkCacheCard(expected.factor);
  };
  const usageA={label:'上报 50% · 12,500 / 25,000',factor:1};
  const usageB={label:'上报 25% · 25,000 / 100,000',factor:2};
  await point(A);
  await writeFile(lock,String(process.pid));
  await grantFixture(run);
  const runLoop=(target,fields)=>watch(target,fields,join(lab,'sessions'));
  let done, stopped=false;
  try {
    await checkRejectedReload(widget,src,runLoop,act);
    await widget.mount();
    done=runLoop(widget,report).then(async()=>{
      stopped=await widget.remove();
      await unlink(lock);
    });
    done.catch(()=>{});
    await until(()=>shown(50));
    await point(B); await delay(165); await point(A);
    assert.equal(await widget.update(B,data),false);
    await until(async()=>report.switches===2 && await shown(50));
    const basePaired=report.pairedSwitches;
    assert(basePaired===0 || basePaired===2);
    // Actual controller + disposable logs + isolated renderer. Both sessions
    // reuse the turn key, but only the selected thread can own a live notice.
    await page("window.dispatchEvent(new MessageEvent('message',{origin:location.origin,source:window,data:"+
      JSON.stringify({type:'mcp-notification',method:'model/rerouted',hostId:'local',
        params:{threadId:A,turnId:'one',fromModel:'demo-pro',toModel:'demo-fast'}})+"}))");
    await clickControl.openHub();
    await clickControl('.hub-requests');
    assert.equal(await page(panel+'.querySelector(".panel").dataset.hub'),'requests');
    const requestCount=()=>page(panel+'.querySelectorAll(".rq-row").length');
    await until(async()=>await requestCount()===1);
    assert.equal(await page(panel+'.querySelector(".rq-mode-turn").ariaPressed'),'true');
    await clickControl('.rq-row');
    await clickControl('.rq-drill-row');
    await until(async()=>await page(panel+'.querySelector(".rq-mode-row").ariaPressed')==='true');
    await clickControl('.rq-row');
    const detail=await page(panel+'.querySelector(".rq-detail").textContent');
    assert.match(detail,/demo-returned/);
    assert.match(detail,/demo-pro → demo-fast/);
    assert.match(detail,/fp_1234abcd/);
    assert.doesNotMatch(detail,/11111111-|thread_id|response_id/);
    await clickControl('.rq-device');
    await until(async()=>await requestCount()===2);
    assert.equal(await page(panel+'.querySelector(".rq-mode-chat").ariaPressed'),'true');
    await clickControl('.rq-mode-row');
    await until(async()=>await page(panel+'.querySelector(".rq-mode-row").ariaPressed')==='true');
    assert.equal(await requestCount(),2);
    assert.equal(await page(panel+'.querySelectorAll(".rq-route-flag").length'),0);
    assert.equal(await page(panel+'.querySelectorAll(".rq-fingerprint-flag").length'),1);
    await clickControl('.hub-dismiss');
    assert.equal(await requestCount(),0);
    ok('request history across the live controller and isolated page, without cross-session route attribution');
    await checkUsage(usageA);
    const child='33333333-3333-4333-8333-333333333333';
    const childBase=Date.now()-180000;
    const line=(when,type,payload)=>JSON.stringify({timestamp:new Date(childBase+when*1000),type,payload})+'\n';
    const childSample=n=>line(n,'token_usage_record',{thread_id:child,turn_id:'child',model:'gpt-5.4-mini',
      response_id:'child-'+n,usage:tokens(n),turn_token_usage:tokens(n),thread_token_usage:tokens(n)})+
      line(n,'event_msg',{type:'token_count',info:{last_token_usage:tokens(n),total_token_usage:tokens(n),
        model_context_window:100000,last_usage_includes_reasoning:true}});
    await writeFile(logFile(child),line(0,'session_meta',{id:child,forked_from_id:A,parent_thread_id:A,
      source:{subagent:{thread_spawn:{parent_thread_id:A}}}})+childSample(1));
    await appendFile(logFile(A),line(1,'event_msg',{type:'item_completed',thread_id:A,turn_id:'one',
      item:{type:'SubAgentActivity',kind:'started',agent_thread_id:child,agent_path:'/root/layout_check'}}));
    const agents=()=>page(panel+'.querySelector(".ctx-agents").innerText');
    const agentsTab='.pt-ctx-tabs [data-tab=agents]';
    await until(()=>page(panel+'.querySelector("'+agentsTab+'")?.checkVisibility()'));
    await clickControl(agentsTab);
    assert(!await page(panel+'.querySelector(".pt-step-cache").checkVisibility()'));
    await until(async()=> (await agents()).includes('layout_check'));
    assert.match(await agents(),/gpt-5.4-mini[\s\S]*12.5%/);
    await appendFile(logFile(child),childSample(2));
    await until(async()=> /25(?:\.0)?%/.test(await agents()));
    assert(await shown(50));
    assert.doesNotMatch(await agents(),/33333333|thread_id/);
    await clickControl('.pt-ctx-tabs [data-tab=parts]');
    await checkCacheCard(1);
    ok('verified child refreshes independently of parent offset and never changes the parent total');
    await clickControl('.entry');
    await page('('+addAgentSummary+')()');
    const liveRow=group=>liveNode('[data-group='+group+'] [role=listitem]');
    await until(()=>page(liveRow('running')+'?.querySelector(".name").textContent==="Layout check"'));
    const visibleHeading=group=>page(liveNode('[data-group='+group+'] .toggle')+
      '.checkVisibility() && '+liveNode('[data-group='+group+'] .toggle span')+'.textContent');
    assert.equal(await visibleHeading('running'),'进行中');
    assert.match(await page(liveRow('running')+'.querySelector(".agent").title'),/运行中/);
    assert.doesNotMatch(await page(liveRow('running')+'.textContent'),/进行中|运行中|≈/);
    const livePulse=await widget.pulse();
    assert(livePulse.liveTicket>0 && livePulse.contextTicket===0,'Live status without any popover');
    assert.equal(livePulse.liveSlot,0);
    const liveTip=liveNode('.agent-tip');
    await page(liveRow('running')+'.querySelector(".agent").focus()');
    await until(()=>page(liveTip+'?.innerText.includes("gpt-5.4-mini")'),'on-demand model via the running controller');
    const hoverInfo=await page(liveTip+'.innerText');
    assert.match(hoverInfo,/25(?:\.0)?%/);
    assert.match(hoverInfo,/37,500/);
    assert.match(hoverInfo,/最近活动/);
    assert.doesNotMatch(hoverInfo,/33333333|thread_id|private|PRIVATE/);
    await page(liveRow('running')+'.querySelector(".agent").blur()');
    assert.equal((await widget.pulse()).liveSlot,0);
    assert(!await page(liveTip+'.checkVisibility()'));
    ok('a live-only preview reads just the focused child and releases it on blur');
    const childEvent=(when,type,item)=>line(when,'event_msg',{type,turn_id:'live',thread_id:child,item});
    await appendFile(logFile(child),childEvent(3,'task_started')+
      childEvent(4,'item_started',{type:'CommandExecution',id:'private-id',command:'PRIVATE'}));
    await until(async()=>/执行命令/.test(await liveText()));
    assert.doesNotMatch(await liveText(),/PRIVATE|private-id|33333333/);
    // Parent delivery can reach the watcher before the child's final flush.
    // The approximate duration must not prevent a later exact correction.
    await appendFile(logFile(A),line(77,'event_msg',{type:'item_completed',thread_id:A,turn_id:'one',
      item:{type:'SubAgentActivity',kind:'completed',agent_thread_id:child,agent_path:'/root/layout_check'}}));
    const doneClock=liveRow('finished')+'?.querySelector("time")';
    await until(()=>page(doneClock+'?.textContent==="01:14"'));
    assert.match(await page(doneClock+'.title'),/估算/);
    assert.equal(await visibleHeading('finished'),'已完成');
    assert.equal(await visibleHeading('running'),false);
    await appendFile(logFile(child),childEvent(75,'task_complete'));
    await until(()=>page(doneClock+'?.textContent==="01:12"'));
    assert.doesNotMatch(await page(doneClock+'.title'),/估算/);
    assert.doesNotMatch(await page(liveRow('finished')+'.textContent'),/已完成|≈/);
    ok('right summary loads a verified direct child, updates tools and freezes the child clock without a popover');
    // Both surfaces subscribe to this one verified child. Keep its fork and
    // the same late delivery, including across a parent-only follow-up.
    await clickControl('.entry');
    await clickControl(agentsTab);
    const both=async(state,label)=>{
      const live=liveNode('[role=listitem]');
      const context=panel+'.querySelector(".ctx-child .ctx-state")';
      await until(()=>page(live+'?.dataset.state==="'+state+'" && '+context+'?.dataset.state==="'+state+'"'),state);
      assert.equal(await page(context+'.textContent'),label);
      if (['failed','aborted','waiting'].includes(state))
        assert.equal(await page(live+'.querySelector(".state").textContent'),label);
    };
    const notice=(when,kind)=>line(when,'event_msg',{type:'item_completed',thread_id:A,turn_id:'one',
      item:{type:'SubAgentActivity',kind,agent_thread_id:child,agent_path:'/root/layout_check'}});
    const follow=(when,type,turn_id)=>line(when,'event_msg',{type,thread_id:child,turn_id});
    await both('completed','已完成');
    await appendFile(logFile(child),follow(89,'turn_started','next')+follow(91,'task_error','next'));
    await appendFile(logFile(A),notice(88,'started')+notice(95,'completed'));
    await both('failed','失败');
    await appendFile(logFile(A),notice(100,'started')+notice(101,'waiting'));
    await both('waiting','等待中');
    await appendFile(logFile(child),follow(102,'task_started','third'));
    await both('started','运行中');
    await appendFile(logFile(A),notice(104,'waiting'));
    await both('waiting','等待中');
    await appendFile(logFile(child),line(105,'event_msg',{type:'item_started',thread_id:child,turn_id:'third',
      item:{type:'CommandExecution',id:'resume',command:'PRIVATE'}}));
    await both('started','运行中');
    assert.equal(await page(liveNode('[data-state=started] .state')+'.textContent'),'执行命令');
    assert.doesNotMatch(await liveText(),/PRIVATE/);
    await appendFile(logFile(child),follow(110,'turn_aborted','third'));
    await appendFile(logFile(A),notice(111,'completed'));
    await both('aborted','已中断');
    assert.equal(await visibleHeading('issues'),'异常');
    await clickControl('.entry');
    ok('the context popover and live list agree on completion, failure, waiting, restart and interruption');
    await point(B); await until(()=>shown(25));
    assert.equal(await page('!!'+liveHost),false);
    await page('document.getElementById("sample-agents").remove()');
    await checkUsage(usageB);
    assert.equal(await agents(),'');
    await act('reload');
    await until(async()=>report.reloads===1 && await shown(25));
    await waitForComposerLayout(widget,until,'watch reload');
    await checkUsage(usageB);
    assert(report.contextSeen && report.composerSeen);
    assert.equal(report.switches,3); assert.equal(report.pairedSwitches,basePaired+1);
    await point(A);
    await until(async()=>report.pairedSwitches===basePaired+2 && await shown(50));
    await checkUsage(usageA);
    ok('A to B to A preserves speed and switches all response and session amounts together across reload');
    const readStatus=async()=>JSON.parse(await readFile(join(run,'status.json'),'utf8'));
    await until(async()=>(await readStatus()).pairedSwitches===basePaired+2);
    const saved=await readStatus();
    assert.equal(saved.switches,4); assert.equal(saved.pairedSwitches,basePaired+2);
    assert(!JSON.stringify(saved).includes(A) && !JSON.stringify(saved).includes(B));
    ok('independent observed and paired switches survive reload without persisting IDs');
    if(group==='watch-session'){
      await act('recover');await done;
      assert(stopped && existsSync(join(run,'SAFE')) && !existsSync(lock));
      assert.equal(await page(query),null);
      ok('session-only watch exits through safe mode and releases its fixture');
      return;
    }
    await checkPreferences(run,until,shown,snap,widget);

    // A matching filename with the wrong session header must not reuse either view.
    const validB=await readFile(logFile(B));
    await writeFile(logFile(B),JSON.stringify({type:'session_meta',payload:{id:A}})+'\n');
    await point(B);
    await until(()=>report.data==='THREAD_MISMATCH');
    assert.equal((await widget.pulse()).hasData,false);
    assert.equal(await page(panel+'.querySelector(".speed-label").textContent'),'—');
    await checkEmptyCache();
    await point(A);
    await until(()=>shown(50));
    await checkUsage(usageA);
    assert.equal(report.pairedSwitches,basePaired+2);
    ok('wrong session header clears data, skips pairing and permits a valid return');
    await writeFile(logFile(B),validB);

    // Append to an actual disposable rollout, without faking the renderer clock or speed.
    const speedText=()=>page(panel+'.querySelector(".speed-label").textContent');
    const seconds=Math.floor(Date.now()/1000)-70;
    const append=async (offset,type,payload)=>appendFile(logFile(A),
      JSON.stringify({timestamp:new Date((seconds+offset)*1000),type,payload})+'\n');
    const checkpoint=(offset,num,n,turnId='two')=>append(offset,'token_usage_record',{
      thread_id:A,turn_id:turnId,response_id:'reply-'+num,model:'fixture',usage:tokens(num===2?2:1),
      turn_token_usage:tokens(n),thread_token_usage:tokens(3+n)
    });
    await clickControl('.entry');
    await append(0,'event_msg',{type:'task_started',turn_id:'two',started_at:seconds});
    await checkpoint(5,1,1);
    await until(async()=>await speedText()==='100.0 tok/s');
    assert(report.dynamicSpeedSeen);
    await checkpoint(5,1,1);
    await delay(1150);
    assert.equal(await speedText(),'100.0 tok/s');
    await checkpoint(12,2,3);
    await until(async()=>await speedText()==='125.0 tok/s');
    await clickControl('#pt-speed');
    await checkNoStatusFooter();
    const dots=()=>page(panel+'.querySelectorAll(".turn-chart button").length');
    assert.equal(await dots(),2);
    assert.equal(await page(panel+'.querySelectorAll(".speed-graph button").length'),0);
    ok('watch loop joins a real synthetic start and cumulative updates, freezes through idle and duplicate records');

    const changeMode=async (key,code,mode)=>{
      await clickControl.settings();
      await clickControl('[data-module="display"]');
      const control=panel+'.querySelector("[name=speedMode]")';
      await page(control+'.focus()');
      assert(await page(control+'.matches(":focus:enabled") && '+control+'.checkVisibility()'),'speed mode focused');
      for (const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:code});
      assert.equal(await page(control+'.value'),mode,'speed mode keyboard selection');
      await savedPreference(widget,until,'speedMode',mode);
      assert.equal(JSON.parse(await readFile(join(run,'settings.json'),'utf8')).speedOptions.speedMode,mode,'speed mode on disk');
      await clickControl.reopen('#pt-speed');
    };
    await changeMode('End',35,'last');
    assert.equal(await speedText(),'50.0 tok/s');
    assert.equal(await dots(),0);
    await act('reload');
    await until(async()=>report.reloads===2 && await speedText()==='50.0 tok/s');
    assert.equal((await widget.pulse()).settings.speedMode,'last');
    await clickControl('#pt-speed');
    await changeMode('Home',36,'dynamic');
    await until(async()=>await speedText()==='125.0 tok/s');
    assert.equal(await dots(),2);
    ok('trusted keyboard mode change, last-only preferences on disk and reload, then dynamic mode resumes');
    await append(25,'event_msg',{type:'task_complete',turn_id:'two',duration_ms:24000,time_to_first_token_ms:600});
    await until(async()=>await speedText()==='62.5 tok/s');
    assert.equal(await dots(),0);
    assert.equal(await page(panel+'.querySelectorAll(".speed-graph button").length'),0);
    assert.equal(await page(panel+'.querySelector(".pt-speed-value").textContent'),'62.5 tok/s');
    await append(30,'event_msg',{type:'task_started',turn_id:'three',started_at:seconds+30});
    await checkpoint(40,1,1,'three');
    await until(async()=>await speedText()==='50.0 tok/s');
    assert.equal(await dots(),0); // one point cannot form a trend
    await append(45,'event_msg',{type:'turn_aborted',turn_id:'three'});
    await until(async()=>await speedText()==='—');
    assert.equal(await dots(),0);
    assert.equal(await page(panel+'.querySelectorAll(".speed-graph button").length'),0);
    assert((await readStatus()).dynamicSpeedSeen);
    assert.doesNotMatch(JSON.stringify(await readStatus()),/reply-|tok\/s|durationMs|responses|output|points/);
    ok('official duration calibrates to 62.5, estimates excluded from weighted history, abort and diagnostics stay clean');

    // No active desktop. These rows go only into the disposable fixture under tmpdir().
    await clickControl('.entry');
    const details=()=>page(panel+'.querySelector(".compaction-details").textContent');
    const audit=()=>page(panel+'.querySelector(".pt-compaction-audit")?.title||""');
    const released='净减少2.50万-66.7%';
    const notify=()=>page(panel+'.querySelector(".compaction-notice").checkVisibility()');
    const input=name=>clickControl('[name="'+name+'"]');
    const disableReading=async()=>{
      await clickControl.settings();
      await input('enabled');
      await until(async()=>report.data==='paused' && !(await widget.pulse()).hasData);
    };
    const enableReading=async()=>{
      await input('enabled');
      await savedPreference(widget,until,'enabled',true);
      await clickControl.reopen();
    };
    const pair=async (offset,n,reply)=>{
      await append(offset,'token_usage_record',{thread_id:A,turn_id:'four',response_id:reply,
        model:'fixture',usage:tokens(n),turn_token_usage:tokens(n),thread_token_usage:tokens(n)});
      await append(offset+1,'event_msg',{type:'token_count',info:{last_token_usage:tokens(n),
        total_token_usage:tokens(n),model_context_window:50000,last_usage_includes_reasoning:true}});
    };
    await append(48,'event_msg',{type:'task_started',turn_id:'four'});
    await pair(49,3,'before');
    await until(()=>shown(75));
    assert(!await notify());
    await append(52,'compacted',{compaction_response_id:'installed',message:'MUST_NOT_RENDER'});
    await append(53,'event_msg',{type:'token_count',info:{model_context_window:50000,
      last_token_usage:{...tokens(0),total_tokens:12500},last_usage_includes_reasoning:true}});
    // The checkpoint alone can trigger a refresh. Exercise the two reads
    // separately so a frame with only the first marker cannot satisfy both.
    await until(async()=>report.compactionEventSeen && await page(panel+'.querySelector(".pt-compact-pill").checkVisibility()'));
    await clickControl('.pt-compact-pill');
    assert(await page(panel+'.querySelector(".compaction-details").checkVisibility()'));
    assert.match(await details(),/等待压缩后/);
    assert.match(await audit(),/已确认 1 次[\s\S]*原始标志 1 条/);
    await append(54,'event_msg',{type:'context_compacted'});
    await until(async()=>(await audit()).includes('原始标志 2 条'));
    assert(!await shown(75));
    assert.match(await audit(),/已确认 1 次[\s\S]*原始标志 2 条/);
    await pair(57,1,'after');
    await until(()=>shown(25));
    assert.match(await details(),/压缩前3\.75万[\s\S]*压缩后1\.25万/);
    assert((await details()).includes(released));
    assert.doesNotMatch(await page(panel+'.querySelector(".compaction-details").innerText'),/原始标志|未确认|忽略/);
    assert.doesNotMatch(await details()+await audit(),/MUST_NOT_RENDER|installed/);
    const samples=await page('[...'+panel+'.querySelectorAll(".compaction-samples > div")].map(el=>el.title)');
    assert.deepEqual(samples.map(s=>s.split(' · ')[0]),['37,500 Token','12,500 Token','-25,000 Token']);
    assert.doesNotMatch(JSON.stringify(await readStatus()),/MUST_NOT_RENDER|installed|before|tokens|delta|events/);
    ok('live fixture loop counts a checkpoint once, skips a recomputed estimate and joins the first fresh report');
    await clickControl.settings();
    for (const name of ['context','speed','usage','modelCache','localStats','quota','sidebar']) await input(name);
    const active=await widget.pulse();
    assert(active.active && active.id===A && active.settings.compaction && !active.settings.modelCache);
    await clickControl('[data-module="alerts"]');
    await input('compactAlert');
    assert(!(await widget.pulse()).settings.compactAlert);
    await input('compactAlert');
    assert((await widget.pulse()).settings.compactAlert,'compaction preference reached renderer');
    const savedCompaction=async()=>JSON.parse(await readFile(join(run,'settings.json'),'utf8')).compactionOptions;
    await savedPreference(widget,until,'compactAlert',true);
    assert.equal((await savedCompaction()).compactAlert,true);
    await clickControl.reopen();
    await until(async()=> (await details()).includes(released));
    assert(await page(panel+'.querySelector(".compaction-details").checkVisibility()'));
    assert(!await page(panel+'.querySelector(".pt-ctx-tabs").checkVisibility()'));
    await pair(60,4,'rise');
    await until(notify);
    assert.match(await page(panel+'.querySelector(".compaction-notice").innerText'),/100%.*85%/);
    assert(!await page(panel+'.querySelector(".speed-button").checkVisibility()'));
    await disableReading();
    assert(!await notify());
    assert.equal(await details(),'');
    await act('reload');
    await until(async()=>report.reloads===3 && !(await widget.pulse()).active);
    await clickControl('.entry');
    await enableReading();
    await until(async()=> (await details()).includes(released));
    assert(!await notify());
    assert.equal((await widget.pulse()).settings.compactAlert,true);
    ok('compaction-only reading and persisted local alert survive reload while disabled without duplicating the reminder');
    await point(B);
    await until(async()=>report.switches===7 && (await widget.pulse()).hasData);
    await clickControl('.entry');
    assert.match(await details(),/暂无记录|暂无已确认/);
    assert(!(await details()).includes(released));
    await point(A);
    await until(async()=>report.switches===8 && (await widget.pulse()).hasData);
    await clickControl('.entry');
    assert((await details()).includes(released));
    assert(!await notify());
    ok('watch switches compaction-only A to B to A, no stale pairs or repeated high-water notice');

    // Start the analysis-only watch on B with one reported response, then append
    // the switch, its paired count and a replay. Do not inject the result via update().
    const {first,second,replay}=modelExample(B);
    await writeFile(logFile(B),first);
    const mc='.model-cache-details';
    const analysis=()=>page(panel+'.querySelector(".model-cache-details").innerText');
    const openAnalysis=async()=>{
      await clickControl('.entry');
      assert(await page(panel+'.querySelector(".model-cache-details").checkVisibility()'));
      assert(!await page(panel+'.querySelector(".pt-compression").checkVisibility()'));
      assert(!await page(panel+'.querySelector(".speed-button").checkVisibility()'));
      await checkEmptyCache();
    };
    await clickControl.settings();
    await input('compaction');
    assert(!(await widget.pulse()).active);
    await input('modelCache');
    await until(async()=>!(await widget.pulse()).dirty && (await readSettings(run)).settings.modelCache);
    const enabled=(await readSettings(run)).settings;
    assert(!['context','speed','usage','compaction','quota','sidebar'].some(k=>enabled[k]));
    assert(!JSON.stringify(JSON.parse(await readFile(join(run,'settings.json'),'utf8'))).includes('modelCache'));
    await point(B);
    await until(async()=>report.switches===9 && (await widget.pulse()).hasData);
    await openAnalysis();
    assert.doesNotMatch(await analysis(),/gpt-beta/);
    await appendFile(logFile(B),second+replay);
    await until(async()=>report.modelCacheSeen && report.modelChangeSeen && (await analysis()).includes('gpt-beta'));
    assert.match(await analysis(),/gpt-alpha/);
    assert.match(await analysis(),/[-−]80(?:\.0+)?/);
    assert.doesNotMatch(await analysis(),/private-response|private-turn|MUST_NOT_RENDER/);
    assert.equal(await page(panel+'.querySelector("[data-mc=summary]")===null'),true);
    await until(async()=>(await readStatus()).modelChangeSeen);
    const phase=await readStatus();
    assert(phase.modelCacheSeen && phase.modelChangeSeen);
    assert.doesNotMatch(JSON.stringify(phase),/gpt-|private-|MUST_NOT_RENDER|9,000|2026-12-11|cached|nonCached/);
    ok('analysis-only live watch joins a switch, rejects replay, avoids a duplicate summary without logging samples');
    await disableReading();
    assert.equal(await analysis(),'');
    await act('reload');
    await until(async()=>report.reloads===4 && !(await widget.pulse()).active);
    await clickControl('.entry');
    await enableReading();
    await until(async()=> (await analysis()).includes('gpt-beta'));
    await point(A);
    await until(async()=>report.switches===10 && (await widget.pulse()).hasData);
    await openAnalysis();
    assert.doesNotMatch(await analysis(),/gpt-beta/);
    await point(B);
    await until(async()=>report.switches===11 && (await widget.pulse()).hasData);
    await openAnalysis();
    assert.match(await analysis(),/gpt-beta/);
    ok('watch replays only the newly selected thread after reload while disabled and B to A to B');
    await clickControl.settings();
    await input('modelCache');
    await until(async()=>!(await widget.pulse()).dirty && !(await readSettings(run)).settings.modelCache);
    await input('localStats');
    await until(async()=>!(await widget.pulse()).dirty && (await readSettings(run)).settings.localStats);
    await clickControl.reopen();
    const stats=()=>page(panel+'.querySelector(".pt-stats").textContent');
    await until(async()=>report.localStatsSeen && (await stats()).includes('8,200'));
    assert.match(await stats(),/缓存命中率18\.0%可比 2 \/ 2/);
    assert.match(await stats(),/速度已关闭/);
    assert.match(await stats(),/压缩已关闭/);
    assert(!(await widget.pulse()).settings.modelCache);
    await clickControl('.pt-week');
    await until(async()=>await page(panel+'.querySelector(".pt-json")!==null'));
    await clickControl('.pt-export-menu > summary');
    await clickControl('.pt-json');
    await until(async()=>await page(panel+'.querySelector(".pt-preview")!==null'));
    await disableReading();
    assert.equal(await stats(),'');
    await enableReading();
    assert(!await page(panel+'.querySelector(".panel").hidden'));
    await until(async()=> (await stats()).includes('8,200'));
    assert(!await page(panel+'.querySelector(".pt-preview")!==null'));
    await clickControl.settings();
    await input('localStats');
    await until(async()=>!(await widget.pulse()).dirty && !(await readSettings(run)).settings.localStats);
    ok('P1 statistics-only watch, no speed, compaction or model cache, disabling clears filters and preview');
    const disabled=await widget.pulse();
    assert(!disabled.hasData && !disabled.active && !disabled.id);
    assert.equal(await analysis(),'');
    await page('document.body.insertAdjacentHTML("beforeend",'+JSON.stringify(
      '<aside id="test-side" style="position:fixed;left:4px;top:6px;width:180px;height:30px" data-app-action-sidebar-thread-id="'+B+'">会话 B</aside>')+')');
    await input('sidebar');
    assert.deepEqual((await widget.pulse()).sideIds,[]);
    // The modal owns this position until it closes. A covered thread must
    // never trigger a metadata read, even after the sidebar's hover delay.
    const shade=panel+'.querySelector(".dg-shade")';
    assert(await page(shade+'.matches(":popover-open")'));
    await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:5,y:12});
    await delay(260);
    assert(await page(panel+'.elementFromPoint(5,12)==='+shade));
    assert.deepEqual((await widget.pulse()).sideIds,[]);
    assert(!await page(panel+'.querySelector(".side-tip").matches(":popover-open")'));
    await clickControl('.hub-dismiss');
    assert(!await page(shade+'.matches(":popover-open")'));
    assert(await page('document.elementFromPoint(5,12)===document.getElementById("test-side")'));
    await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:5,y:12});
    await until(()=>page(panel+'.querySelector(".side-tip").matches(":popover-open")'));
    await until(()=>page('!!'+panel+'.querySelector(".side-tip-model")'));
    const tip=await page(panel+'.querySelector(".side-tip").textContent');
    assert.match(tip,/gpt-beta/);
    assert.doesNotMatch(tip,/%|缓存|上下文|压缩|速度|tok\/s|8,200|gpt-alpha/);
    assert.equal(await page('document.getElementById("test-side").childElementCount'),0);
    assert(!(await widget.pulse()).hasData);
    assert.equal(await analysis(),'');
    await page('document.getElementById("test-side").remove()');
    ok('all-off watch stops reading, then selected sidebar-only metadata does not revive analysis or expose its history');

    assert.equal(typeof (await widget.pulse()).taskAction,'undefined');
    assert.equal(await page(panel+'.querySelector(".tasks-tab")===null'),true);
    ok('retired task view is absent and no polling action is sent');
    await act('recover'); await done;
    assert(stopped && existsSync(join(run,'SAFE')) && !existsSync(lock));
    assert.equal(await page(query),null);
    await act('recover');
    await assert.rejects(act('reload'),error=>error.code===2 && error.stderr.includes('NOT_ACTIVE'));
    const state=JSON.parse((await act('status')).stdout);
    assert(state.safeMode && !state.lockPresent && !existsSync(join(run,'RELOAD')));
    ok('repeated recovery preserves safe mode and blocks stale reloads');
    // This is the scratch profile's marker, never the source directory.
    await unlink(join(run,'SAFE'));
    await widget.mount();
    await clickControl('.entry');
    await clickControl.settings();
    await clickControl('[data-module=config]');
    await clickControl('.safe');
    assert.equal(await page(query+'.isConnected'),true);
    await clickControl('.safe');
    assert.equal(await widget.mount(),false);
    assert.equal(await page(query),null);
    await runLoop(widget,{switches:0,reloads:0});
    assert(existsSync(join(run,'SAFE')) && await widget.remove());
    ok('confirmed in-app safe mode writes SAFE in the disposable profile and removes the widget');
  } finally {
    await writeFile(join(run,'SAFE'),'');
    await done?.catch(()=>{});
  }
}

async function checkPreferences(run,until,shown,snap,widget) {
  const tooltip=panel+'.querySelector(".side-tip")';
  const title=panel+'.querySelector(".label").textContent';
  const read=async()=>JSON.parse(await readFile(join(run,'settings.json'),'utf8')).settings;
  const preferences=()=>clickControl.settings();
  const close=()=>clickControl.reopen();
  const toggle=name=>clickControl('input[name="'+name+'"]');
  await page('document.body.classList.remove("dark")');
  await conn.send('Emulation.setDeviceMetricsOverride',{width:920,height:980,deviceScaleFactor:1,mobile:false});
  assert(await page(panel+'.querySelector(".limits").hidden'));
  assert(!existsSync(join(run,'settings.json')));
  const uxPath=join(run,'ux-options.json');
  assert(!existsSync(uxPath));
  await preferences();
  const initial=(await widget.pulse()).settings;
  assert(initial.quota && initial.sidebar);
  await toggle('quota');
  await toggle('sidebar');
  await savedPreference(widget,until,'sidebar',false);
  assert(existsSync(join(run,'settings.json')) && !(await read()).sidebar);
  assert(!(await read()).quota);
  await toggle('quota');
  await toggle('sidebar');
  await savedPreference(widget,until,'sidebar',true);
  assert(existsSync(join(run,'settings.json')) && (await read()).sidebar);
  assert((await read()).quota);
  assert(!JSON.stringify(await read()).includes(A));
  await snap('settings');
  await close();
  await until(()=>shown(50));
  assert(await page(panel+'.querySelector(".limits").hidden'));
  await clickControl.openHub();
  await clickControl('.hub-quota');
  await checkNoStatusFooter();
  const quota=await page(panel+'.querySelector(".limits").textContent');
  assert.match(quota,/pro/i);
  assert.match(quota,/5 小时/);
  assert.match(quota,/剩余 81%/);
  assert.match(quota,/周额度/);
  assert(await page(panel+'.querySelector(\'.pt-qd-label strong[title*="7 天"]\')?.checkVisibility()'));
  assert.match(quota,/已过期/);
  assert.equal(await page(panel+'.querySelector(".pt-qd-chart").dataset.samples'),"3");
  await until(()=>page('!!'+panel+'.querySelector(".pt-qc-plot")'),'runner delivered the chart');
  ok('default quota and sidebar can be disabled, saved and restored with history and expired snapshot');
  await snap('quota');
  await clickControl('.hub-dismiss');
  await clickControl('.entry');

  const aside='<aside id="list" style="width:300px;position:fixed;left:8px;top:12px">'+
    [A,B].map((id,i)=>'<div data-app-action-sidebar-thread-id="'+id+'" style="height:32px">示例 '+(i+1)+'</div>').join('')+'</aside>';
  await page('document.body.insertAdjacentHTML("beforeend",'+JSON.stringify(aside)+')');
  assert.equal(await page(panel+'.querySelector("[name=sidebarMeter]")'),null);
  const hoverRow=async y=>{
    await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:40,y});
    await until(()=>page(tooltip+'.matches(":popover-open")'));
    await until(()=>page('!!'+tooltip+'.querySelector(".side-tip-model")'));
  };
  assert.deepEqual((await widget.pulse()).sideIds,[]);
  await hoverRow(58);
  assert.deepEqual((await widget.pulse()).sideIds,[B]);
  assert.doesNotMatch(await page(tooltip+'.textContent'),/最近事件|完成/);
  assert.match(await page(tooltip+'.textContent'),/gpt-6.3-astra/);
  assert.match(await page(tooltip+'.textContent'),/上下文 25\.0% · 2\.50万 \/ 10\.00万/);
  assert.doesNotMatch(await page(tooltip+'.textContent'),/上报|缓存|速度|75,000/);
  await preferences();
  const legacyBytes=await readFile(join(run,'settings.json'));
  assert(!existsSync(uxPath));
  await clickControl('[data-ux=sidebarContext]');
  await savedPreference(widget,until,'sidebarContext',false);
  assert(!(await readSettings(run)).settings.sidebarContext);
  const ux=await readFile(uxPath);
  assert(ux.length<=8192);
  assert.equal(JSON.parse(ux).sidebarContext,false);
  assert.equal(JSON.parse(ux).turnDoneAlert,false);
  assert.deepEqual(await readFile(join(run,'settings.json')),legacyBytes);
  assert(await page('(()=>{const p='+panel+'.querySelector(".prefs");return p.scrollWidth-p.clientWidth<=1&&'+
    'p.querySelectorAll("[name]").length===39&&p.querySelectorAll("[data-ux]").length===10})()'));
  const controls=await page('[...'+panel+'.querySelectorAll(".prefs [data-ux]")].map(c=>c.dataset.ux)');
  assert.deepEqual(controls.filter(k=>!k.endsWith('Currency')).sort(),[
    'budgetEnabled','budgetPeriod','budgetAmount','subFee','turnDoneAlert','turnDoneMinSec','turnDoneSound','sidebarContext'
  ].sort());
  assert.deepEqual(controls.filter(k=>k.endsWith('Currency')).sort(),['budgetCurrency','subFeeCurrency']);
  await close();
  await clickControl('.entry');
  await hoverRow(58);
  assert.match(await page(tooltip+'.textContent'),/gpt-6.3-astra/);
  assert.doesNotMatch(await page(tooltip+'.textContent'),/%|上报|上下文/);
  assert.equal(await page('document.querySelectorAll("[data-pt-sidebar]").length'),0);
  await page('document.querySelector("#list").lastElementChild.setAttribute("data-app-action-sidebar-thread-id","remote:invalid")');
  await until(async()=>!await page(tooltip+'.matches(":popover-open")'));
  await preferences();
  await toggle('sidebar');
  await savedPreference(widget,until,'sidebar',false);
  assert(!(await read()).sidebar);
  assert.deepEqual((await widget.pulse()).sideIds,[]);
  assert(!await page(tooltip+'.matches(":popover-open")'));
  await page('document.getElementById("list").remove()');
  await toggle('quota');
  await toggle('context');
  await toggle('usage');
  await toggle('compaction');
  await toggle('modelCache');
  await toggle('localStats');
  await until(async()=>await page(panel+'.querySelector(".speed-label").textContent')==='50.0 tok/s');
  assert(await page(panel+'.querySelector(".entry").hidden'));
  await toggle('speed');
  const hidden=await widget.pulse();
  assert.equal(hidden.id,null);
  assert(!hidden.active && hidden.sideIds.length===0);
  await savedPreference(widget,until,'speed',false);
  assert.equal(JSON.parse(await readFile(join(run,'settings.json'),'utf8')).extras.speed,false);
  assert.equal((await readSettings(run)).settings.speed,false);
  ok('speed-only delivery, then persistent independent disable and zero active readers');
  await toggle('modelCache');
  await toggle('localStats');
  await toggle('compaction');
  await toggle('usage');
  await toggle('context');
  await toggle('speed');
  await toggle('sidebar');
  await clickControl('[data-ux=sidebarContext]');
  await savedPreference(widget,until,'sidebarContext',true);
  assert(!existsSync(join(run,'ux-options.json')));
  assert.equal((await readSettings(run)).settings.sidebarContext,true);
  ok('isolated settings keep optional UX separate from legacy files and remove it on reset');
  ok('metadata-only hover, legacy meter retired, native rows intact and recycled id cleared');

  const key=async (name,code)=>{
    for (const type of ['keyDown','keyUp']) {
      await conn.send('Input.dispatchKeyEvent',{type,key:name,code:name,windowsVirtualKeyCode:code});
    }
  };
  await conn.send('Emulation.setDeviceMetricsOverride',{width:440,height:680,deviceScaleFactor:2,mobile:false});
  // The controller's actual writer must see no prefix, even across heartbeats.
  await clickControl('[data-module=alerts]');
  await clickControl('[data-ux=budgetEnabled]');
  await savedPreference(widget,until,'budgetEnabled',true);
  const baseline=await readFile(uxPath);
  await clickControl('[data-ux=budgetAmount]');
  for(const text of '100001'){
    await conn.send('Input.insertText',{text});
    const draft=await widget.pulse();
    assert.equal(draft.dirty,0);
    assert.equal(draft.settings.budgetAmount,'');
  }
  await key('Tab',9);
  assert.deepEqual(await readFile(uxPath),baseline);
  await page(panel+'.querySelector("[data-ux=budgetAmount]").select()');
  await conn.send('Input.insertText',{text:'0.05'});
  await key('Enter',13);
  await savedPreference(widget,until,'budgetAmount','0.05');
  assert.equal((await readSettings(run)).settings.budgetAmount,'0.05');
  await clickControl('.dg-modified');
  assert.equal(await page(panel+'.querySelector(".dg-modified").ariaPressed'),'true');
  assert(await page(panel+'.querySelector(".dg-changes").innerText.includes("0.05")'));
  assert(await page(panel+'.querySelector(".panel").clientWidth >= '+panel+'.querySelector(".panel").scrollWidth'));
  await clickControl('.pt-sec-reset');
  await savedPreference(widget,until,'budgetAmount','');
  assert(!existsSync(uxPath));
  await clickControl('.dg-undo-reset');
  await savedPreference(widget,until,'budgetAmount','0.05');
  const undone=(await readSettings(run)).settings;
  assert(undone.budgetEnabled && undone.budgetCurrency===initial.budgetCurrency);
  await clickControl('.dg-modified');
  await clickControl('.pt-sec-reset');
  assert(await page(panel+'.querySelector(".dg-cancel-reset").checkVisibility()'));
  assert.equal((await widget.pulse()).settings.budgetAmount,'0.05');
  await clickControl('.pt-sec-reset');
  await savedPreference(widget,until,'budgetEnabled',false);
  assert(!existsSync(uxPath));
  ok('watch persists only whole amounts, with no keystroke prefix in the UX file');
  const focusScope=async()=>{
    await clickControl('[data-module=display]');
    if (!await page(panel+'.querySelector(".pt-advanced").open')) await clickControl('.pt-advanced > summary');
    assert(await page(panel+'.querySelector(".pt-advanced select[name=scope]").checkVisibility()'));
    await page(panel+'.querySelector("select[name=scope]").focus()');
  };
  await focusScope();
  await key('End',35);
  await savedPreference(widget,until,'scope','thread');
  assert.equal((await read()).scope,'thread','scope on disk');
  await close();
  await until(()=>shown(50));
  await until(()=>page(panel+'.querySelector(".pt-step-cache").checkVisibility()'));
  await checkCacheCard(3);
  assert(await page('document.documentElement.scrollWidth<=innerWidth'));
  await preferences();
  await focusScope();
  await key('ArrowUp',38);
  await savedPreference(widget,until,'scope','turn');
  assert.equal((await read()).scope,'turn','scope on disk');
  await close();
  await until(()=>page(panel+'.querySelector(".pt-step-cache").checkVisibility()'));
  await checkCacheCard(2);
  await key('Escape',27);
  assert(await page(panel+'.querySelector(".panel").hidden'));
  await conn.send('Emulation.setDeviceMetricsOverride',{width:920,height:980,deviceScaleFactor:1,mobile:false});
  await delay(160);
  await clickControl('.entry');
  await preferences();
  await clickControl('[data-module=config]');
  await clickControl('.pt-reset-all');
  await clickControl('.pt-reset-all');
  await clickControl('[data-module=common]');
  await savedPreference(widget,until,'scope','all');
  assert.equal((await read()).scope,'all','scope on disk');
  ok('keyboard settings, selected scope, Escape and high-density narrow viewport');

  await toggle('context');
  await close();
  await until(async()=>await page(title)==='会话 37,500 Token');
  await preferences();
  await toggle('context');
  await toggle('usage');
  await close();
  await until(()=>shown(50));
  await checkEmptyCache();
  await preferences();
  await toggle('enabled');
  await savedPreference(widget,until,'enabled',false);
  assert(!(await read()).enabled);
  assert.equal(await page(title),'DexGraft · 已关闭');
  await clickControl('[data-module=config]');
  await clickControl('.pt-reset-all');
  await clickControl('.pt-reset-all');
  await clickControl('[data-module=common]');
  await savedPreference(widget,until,'enabled',true);
  assert((await read()).quota && (await read()).enabled);
  assert((await read()).sidebar);
  await close();
  await until(()=>shown(50));
  await until(()=>page(panel+'.querySelector(".pt-step-cache").checkVisibility()'));
  await checkCacheCard(1);
  assert(await page(panel+'.querySelector(".limits").hidden'));
  ok('settings persist, context and usage can be disabled independently, reset restores defaults');
}

async function checkRejectedReload(fixtureWidget,src,watch,act) {
  // The copied bridge resolves widget.js relative to its own temporary directory.
  const {IsolatedWidget:LocalWidget}=await import(pathToFileURL(join(src,'bridge.mjs')).href);
  const widget=new LocalWidget(fixtureWidget.cdp);
  widget.config={...widget.config,privacy:optedIn};
  for(const key of ['guard','context','document','mainDocument']) widget[key]=fixtureWidget[key];
  const script=join(src,'widget.js');
  await widget.mount();
  try {
    assert(await widget.update(A,data));
    const part=join(src,'model-cache-ui.js');
    await writeFile(part,'function badModelUI(');
    await act('reload');
    await assert.rejects(watch(widget,{switches:0,reloads:0}),SyntaxError);
    const original=await widget.pulse();
    assert(original.generation===1 && original.hasData && original.settings.modelCache);
    await copyFile(new URL('../src/model-cache-ui.js',import.meta.url),part);
    ok('invalid model UI fails syntax verification before replacing the mounted widget');
    const chart=join(src,'quota-chart.js');
    await writeFile(chart,'(function invalidChart(');
    await act('reload');
    await assert.rejects(watch(widget,{switches:0,reloads:0}),SyntaxError);
    const retained=await widget.pulse();
    assert.equal(retained.generation,original.generation);
    assert(retained.hasData && !retained.feature);
    await copyFile(new URL('../src/quota-chart.js',import.meta.url),chart);
    ok('malformed optional chart rejected before reload even if it has never been opened');
    await writeFile(script,'(function invalid(');
    await act('reload');
    const report={switches:0,reloads:0};
    await assert.rejects(watch(widget,report),SyntaxError);
    assert.equal(report.reloads,0);
    const state=await widget.pulse();
    assert(state.generation===1 && state.hasData);
    assert.equal(await page('document.querySelectorAll("[data-pt-stage-one]").length'),1);
    assert(await widget.remove());
    assert.equal(await page(query),null);
    assert(await page('document.querySelector("form [contenteditable]").isContentEditable'));
    ok('malformed reload rejected before replacement, original widget remains removable');
  } finally {
    await copyFile(new URL('../src/widget.js',import.meta.url),script);
  }
}
