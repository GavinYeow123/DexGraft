import assert from 'node:assert/strict';
import {delay} from '../src/bridge.mjs';
import {defaults} from '../src/settings.mjs';

export async function checkModules({widget,conn,page,clickControl:click,ok,resize,snap,root,q,main,ids,app,move,inspectSpeed}) {
  const module=name=>click('[data-module="'+name+'"]');
  const toggle=name=>click('[name="'+name+'"]');
  const restoreModule=async name=>{
    await page(q('.pt-reset-select')+'.value='+JSON.stringify(name));
    await click('.module-reset');
  };
  const text=selector=>page(q(selector)+'.textContent');
  const visible=selector=>page(q(selector)+'.checkVisibility()');
  const status=()=>widget.pulse();
  const key=async (key,code)=>{
    for (const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
      {type,key,code:key,windowsVirtualKeyCode:code,...(type==='keyDown' && key==='Enter'?{text:'\r'}:{})});
  };
  const choose=async (name,toLast=true)=>{
    await page(q('select[name="'+name+'"]')+'.focus()');
    await key(toLast?'End':'Home',toLast?35:36);
  };
  const setId=id=>page(app+'.querySelector(".well").dataset.aboveComposerConversationId='+JSON.stringify(id));
  const push=async data=>{const prefs=await status();assert(await widget.update(ids[0],data,prefs.settings,prefs.epoch));};
  const at=await status();
  await setId(ids[1]);
  assert.equal(await text('.speed-label'),'—');
  await setId(ids[0]);
  assert(!await widget.update(ids[0],main,at.settings,at.epoch));
  assert.equal(await text('.speed-label'),'—');
  await push(main);
  ok('A to B to A immediately clears speed and rejects a stale update for the original A');
  const slot=app+'.querySelector(".slot")';
  await page(slot+'.setAttribute("aria-current","page")');
  await page(app+'.querySelector(".well").removeAttribute("data-above-composer-conversation-id")');
  await push(main);
  const earlier=await status();
  for (const id of [ids[1],ids[0]]) await page(slot+'.dataset.appActionSidebarThreadId='+JSON.stringify(id));
  assert.equal(await text('.speed-label'),'—');
  assert(!await widget.update(ids[0],main,earlier.settings,earlier.epoch));
  await setId(ids[0]);
  await page(slot+'.removeAttribute("aria-current")');
  await push(main);
  ok('rapid selected sidebar identity recycling without a composer pin invalidates the old epoch');
  await page(app+'.style.setProperty("--reserve","0px")');
  await page(app+'.querySelector(".approve span").textContent="帮我批准"');
  await resize(1170,810);
  await page(`(()=>{
    const bar=${app}.querySelector('.controls');
    for(const title of ['麦克风','停止']) {
      const b=document.createElement('button');b.type='button';b.textContent=title;b.setAttribute('aria-label',title);
      bar.querySelector('.send').before(b);
    }
  })()`);
  const nativeHits=()=>page(`[...${app}.querySelectorAll('.controls button')].map(b=>{
    const box=b.getBoundingClientRect();
    return b.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2));
  })`);
  await status();
  assert.deepEqual(await nativeHits(),Array(6).fill(true));
  await page(app+'.style.setProperty("--rail","0px")');
  await page(app+'.querySelector("aside").style.visibility="hidden"');
  await resize(443,760,2);
  await page(app+'.querySelector(".well").style.zoom="1.1"');
  await delay(160);
  assert.deepEqual(await nativeHits(),Array(6).fill(true));
  const narrow=await inspectSpeed();
  assert(!narrow.visible || (narrow.compact && narrow.clear));
  await click('.entry');
  await click('.speed-tab');
  const fits=()=>page(`(()=>{
    const panel=${q('.panel')}, b=panel.getBoundingClientRect();
    return b.left>=0 && b.right<=innerWidth && b.top>=0 && b.bottom<=innerHeight && panel.scrollWidth<=panel.clientWidth;
  })()`);
  assert(await fits());
  await snap('narrow-030');
  await click.settings();
  await module('config');
  assert(await fits());
  await click('.hub-dismiss');
  await page(app+'.querySelector(".well").style.removeProperty("zoom")');
  await page(app+'.style.removeProperty("--rail")');
  await page(app+'.querySelector("aside").style.removeProperty("visibility")');
  await resize(1170,810);
  ok('narrow 443px composer with six native actions, 110% zoom, 2x density and no panel overflow');
  await click('.entry');
  assert.equal(await text('.context-remaining'),'剩余 5.80万 (58%)');
  assert.equal(await page(q('.context-remaining')+'.title'),'58,000 Token');
  assert.match(await page(q('.pt-ctx-ratio')+'.title'),/42,000.*100,000.*\+800/);
  await click.settings();
  assert.deepEqual(await page(`[...${root}.querySelectorAll('.categories button')].map(b=>b.textContent)`),
    ['功能','显示','提醒','对话','趣味思考','维护','隐私与数据','关于与更新']);
  assert.equal(await page(q('.actions,.pt-live-pill')),null);
  assert.equal(await page(root+'.querySelectorAll(".prefs [name]").length'),36);
  assert.equal(await page(q('[name=accentTheme]')+'.value'),'blue');
  assert(await visible('[name=quotaHistory]'));
  assert(await visible('[name=includeAgents]'));
  assert.equal((await status()).settings.includeAgents,true);
  assert(await visible('[name=agentLive]'));
  assert.equal((await status()).settings.agentLive,true);
  const initialEpoch=(await status()).epoch;
  assert.equal((await status()).settings.hotkeys,false);
  assert(await visible('[name=hotkeys]'));
  assert.match(await text('#pt-help-hotkeys'),/Alt\+Shift\+G.*Alt\+Shift\+Q.*Alt\+Shift\+C.*Alt\+Shift\+S/);
  await toggle('hotkeys');
  assert.equal((await status()).settings.hotkeys,true);
  assert.equal((await status()).epoch,initialEpoch);
  await module('config');
  await restoreModule('hotkeys');
  assert.equal((await status()).settings.hotkeys,false);
  assert.equal((await status()).epoch,initialEpoch);
  await module('common');
  await toggle('agentLive');
  assert.equal((await status()).settings.agentLive,false);
  assert.equal((await status()).epoch,initialEpoch);
  await toggle('agentLive');
  await toggle('includeAgents');
  assert.equal((await status()).settings.includeAgents,false);
  assert.equal(await page(q('[name=agentLive]')+'.disabled'),true);
  await toggle('includeAgents');
  assert.equal(await page(q('[name=agentLive]')+'.disabled'),false);
  for (const old of ['tasks','taskDone','taskFailed','taskApproval','sidebarState','sidebarModel','style'])
    assert.equal(await page(q('[name="'+old+'"]')),null);
  assert.equal(await page(q('[name=speedMode] option[value=request]')),null);
  assert.equal((await status()).settings.quota,true);
  await toggle('quota');
  await module('alerts');
  assert(await visible('[name=compactAlert]') && !await visible('[name=lowAlert]'));
  await module('common');
  await toggle('quota');
  // Changing a reader invalidates the previous snapshot. Use its new epoch.
  assert(!(await status()).hasData);
  await push(main);
  await module('alerts');
  assert(await visible('[name=lowAlert]'));
  await module('display');
  const displayBefore=await status();
  assert.equal(displayBefore.settings.currency,defaults.currency);
  assert.equal(displayBefore.settings.priceUpdates,true);
  await click('.pt-search input');
  await conn.send('Input.insertText',{text:'美元'});
  assert(await visible('[name=currency]') && !await visible('[name=priceUpdates]'));
  await choose('currency',defaults.currency==='CNY');
  assert.equal((await status()).settings.currency,defaults.currency==='CNY'?'USD':'CNY');
  await click('.pt-search-clear');
  await conn.send('Input.insertText',{text:'汇率'});
  assert(!await visible('[name=currency]') && await visible('[name=priceUpdates]'));
  await toggle('priceUpdates');
  assert.equal((await status()).settings.priceUpdates,false);
  assert.equal((await status()).epoch,displayBefore.epoch);
  await click('.pt-search-clear');
  await module('config');
  await restoreModule('localStats');
  assert.equal((await status()).settings.currency,defaults.currency);
  assert.equal((await status()).settings.priceUpdates,true);
  await module('display');
  ok('search, switch currency, turn off price updates and reset pricing preferences without losing the session');
  assert(!await visible('[name=position]') && !await visible('[name=scope]'));
  await click('.pt-advanced summary');
  assert(await visible('[name=position]') && await visible('[name=scope]'));
  await choose('ringSize');
  await choose('palette');
  await choose('warn',false);
  await choose('critical',false);
  await choose('indicatorTone');
  await choose('density');
  assert.equal((await status()).settings.indicatorTone,'muted');
  assert.equal((await status()).settings.density,'comfortable');
  assert(await page(root+'.host.dataset.tone==="muted" && '+root+'.host.dataset.density==="comfortable"'));
  assert.equal((await status()).epoch,displayBefore.epoch);
  assert((await status()).hasData);
  assert.equal(await page(q('.ring')+'.style.getPropertyValue("--fill")'),'42%');
  ok('eight settings groups, 36 preference controls, conditional alerts, tone and density changes preserve reader and context');
  await push({...main,context:{...main.context,percent:60,tokens:60000}});
  assert.equal(await page(q('.ring')+'.getBoundingClientRect().width'),20);
  assert.equal(await page(q('.ring')+'.style.getPropertyValue("--tone")'),'#c59816');
  await snap('context-settings-030');
  await module('common');
  await toggle('speed');
  assert(!(await status()).settings.speed && !await visible('#pt-speed'));
  await module('config');
  await restoreModule('speed');
  assert((await status()).settings.speed && (await status()).settings.ringSize==='20');
  await restoreModule('context');
  assert.equal((await status()).settings.ringSize,'16');
  ok('context remaining, positive delta, custom threshold colors, size and isolated module resets');

  await module('config');
  const initial=await status();
  await click('.pt-remove');
  assert.match(await text('.pt-remove'),/确认移除/);
  assert(!(await status()).action);
  await click('.pt-reset-all');
  assert.equal(await text('.pt-reset-all'),'确认重置 DexGraft 偏好');
  assert.equal(await text('.pt-remove'),'移除组件');
  assert.equal((await status()).dirty,initial.dirty);
  await module('display');
  await module('config');
  assert.equal(await text('.pt-reset-all'),'重置 DexGraft 偏好');
  assert.match(await text('.pt-restore .hint'),/保留隐私、更新和 Codex 对话设置/);
  ok('removal and full reset require a second click and cancelling does not change settings');
  await click('.export');
  const box=q('.transfer textarea');
  const source=await page(box+'.value');
  const {modelCache,...shared}=(await status()).settings;
  assert.deepEqual(JSON.parse(source),{version:1,settings:shared,modelCacheOptions:{modelCache}});
  assert.doesNotMatch(source,/quotaIcon|response|duration|windows|model-b|aaaaaaa-/);
  const paste=async json=>{await page(box+'.select()');await conn.send('Input.insertText',{text:json});};
  const before=await status();
  for (const bad of [
    ...[{unknownKey:true},{accentTheme:'green'},{turnDoneMinSec:60},{hotkeys:1},{budgetPeriod:'year'},
      {budgetAmount:1},{budgetAmount:'1e2'},{budgetAmount:'0.001'},{budgetAmount:'100000.01'},
      {subFee:'10000.01'},{subFee:'0'},{subFee:'-1'}].map(settings=>JSON.stringify({version:1,settings})),
    '{"version":1,"settings":{"localStats":true,"localStats":false}}','{"version":1,"settings":{},"speedOptions":{"speedMode":"request"}}','{','{"version":2,"settings":{}}','{"version":1,"settings":{"speed":"yes"}}',
    '{"version":1,"settings":{},"extras":{"enabled":true}}','{"version":1,"settings":{"__proto__":true}}','{"version":1,"settings":{"ringSize":"21"}}',
    '{"version":1,"settings":{"quotaIcon":false}}','{"version":1,"settings":{},"extras":{"quotaIcon":true}}',
    '{"version":1,"settings":{"tasks":false,"sidebarState":true}}','{"version":1,"settings":{"quotaIcon":1}}','{"version":1,"settings":{"tasks":"yes"}}','{"version":1,"settings":{"sidebarState":"no"}}',
    '{"version":1,"settings":{"currency":"EUR"}}','{"version":1,"settings":{"priceUpdates":"false"}}']) {
    await paste(bad);
    await click('.import');
    assert.match(await text('.transfer .hint'),/无效/);
    assert.equal((await status()).dirty,before.dirty);
  }
  await paste(JSON.stringify({version:1,settings:{quota:true,sidebarMeter:true,speed:false,
    tasks:true,taskDone:true,taskFailed:true,taskApproval:true,speedMode:'request',style:'compact',
    sidebar:true,sidebarModel:false,sidebarState:true},extras:{quotaIcon:true}}));
  await click('.import');
  assert.deepEqual((await status()).settings,before.settings);
  assert.match(await text('.transfer .hint'),/将更改/);
  assert.match(await text('.transfer .hint'),/最近请求模式将改为动态估速/);
  assert.match(await text('.transfer .hint'),/缺少的 [1-9]\d* 项将按默认规则重置/);
  await click('.import');
  const migrated=(await status()).settings;
  assert(!Object.hasOwn(migrated,'quotaIcon') && migrated.quota && !migrated.speed && !('sidebarMeter' in migrated));
  assert.equal(migrated.speedMode,'dynamic');
  assert.equal(migrated.style,'compact');
  for (const k of ['tasks','taskDone','taskFailed','taskApproval']) assert(!Object.hasOwn(migrated,k));
  assert(!migrated.sidebar && !migrated.sidebarModel && !migrated.sidebarState);
  await module('common');
  await toggle('sidebar');
  const optedIn=(await status()).settings;
  assert(optedIn.sidebar && optedIn.sidebarModel && !optedIn.sidebarState);
  await module('config');
  ok('obsolete task and sidebar event fields stay inactive, old speed mode migrates and sidebar model can be re-enabled');
  await paste(source);
  assert.equal(await page(box+'.value'),source);
  await click('.import');
  assert.match(await text('.transfer .hint'),/将更改/);
  assert.equal(await text('.import'),'确认导入');
  await click('.import');
  assert.match(await text('.transfer .hint'),/已应用/);
  assert.deepEqual((await status()).settings,before.settings);
  const custom={accentTheme:'violet',hotkeys:true,budgetEnabled:true,budgetPeriod:'month',budgetAmount:'100000.00',
    subFee:'0.01',turnDoneAlert:true,turnDoneMinSec:'300',turnDoneSound:false,sidebarContext:false};
  await paste(JSON.stringify({...JSON.parse(source),settings:{...shared,...custom}}));
  await click('.import');
  assert.deepEqual((await status()).settings,before.settings);
  await click('.import');
  assert.deepEqual((await status()).settings,{...before.settings,...custom});
  await click('.export');
  assert.deepEqual(JSON.parse(await page(box+'.value')).settings,{...shared,...custom});
  await paste(source);
  await click('.import');
  await click('.import');
  assert.deepEqual((await status()).settings,before.settings);
  ok('settings-only JSON round trip, invalid and future formats, v1 migration and confirmation before changes');
  await module('display');
  assert.equal(await page(q('[name=quotaIcon]')),null);
  await module('alerts');
  for (const k of ['lowAlert','resetAlert','paceAlert']) {
    await toggle(k);
    assert.equal((await status()).settings[k],false);
    if(k!=='paceAlert') await toggle(k);
  }
  await click('.hub-dismiss');
  const future=new Date(Date.now()+3600000).toISOString();
  const data={...main,windows:[{id:'codex',at:new Date().toISOString(),windows:[
    {name:'primary',minutes:300,usedPct:93,remainingPct:7,resetsAt:future},
    {name:'secondary',minutes:10080,usedPct:30,remainingPct:70,resetsAt:new Date(Date.now()+86400000).toISOString()}
  ]}]};
  await push({...data,windows:[{...data.windows[0],at:new Date(Date.now()-31*60000).toISOString()}]});
  assert(!await visible('.quota-notice'),'old observations cannot raise fresh low alerts');
  await push(data);
  await delay(100);
  assert(await visible('.quota-notice'));
  assert.match(await text('.quota-notice'),/剩余 7%/);
  assert.deepEqual(await nativeHits(),Array(6).fill(true));
  assert.equal(await page(q('#pt-quota')),null);
  await click.openHub();
  await click('.hub-quota');
  assert(await visible('.limits') && !await visible('.pt-step-cache'));
  assert.match(await text('.limits'),/5 小时[\s\S]*周额度/);
  await snap('quota-030');
  await click('.hub-dismiss');
  await push(data);
  assert(!await visible('.quota-notice'));
  const oldClock='globalThis.__testNativeClock';
  try {
    await widget.evaluate('('+oldClock+'=Date.now,Date.now=()=>'+oldClock+'()+3601000,true)');
    await push(data);
    assert.match(await text('.quota-notice'),/已到重置时间，等待新上报/);
    await click.openHub();
    await click('.hub-quota');
    assert.match(await text('.limits'),/已过期/);
    await click('.hub-dismiss');
    await push(data);
    assert(!await visible('.quota-notice'));
  } finally {await widget.evaluate('(Date.now='+oldClock+',delete '+oldClock+',true)');}
  ok('native attachment, approval, model, mic, stop and send hits, dual windows, low and reset hints only once');
  await widget.mount();
  await push(data);
  assert(!await visible('.quota-notice'));
  assert.equal(await page(q('#pt-quota')),null);
  await page(q('#pt-speed')+'.focus()');
  assert.equal(await page(root+'.activeElement?.id'),'pt-speed');
  await key('Enter',13);
  assert(await visible('.speed-details'));
  assert.equal(await page(q('.pt-time-detail')),null);
  assert.match(await text('.pt-velocity'),/首 Token 延迟325 毫秒/);
  await key('Escape',27);
  assert(await page(root+'.activeElement.id')==='pt-speed');
  await click('#pt-speed');
  for (const type of ['mousePressed','mouseReleased']) await conn.send('Input.dispatchMouseEvent',{type,x:300,y:50,button:'left',clickCount:1});
  assert(!await visible('.panel'));
  ok('keyboard speed view retains latency, Escape restores speed focus, outside click and alert deduplication after reload');

  const html='<section id="pt-panes" data-settings-root style="display:grid;grid-template-columns:200px minmax(0,1fr);position:fixed;inset:30px;background:white;color:#222">'+
    '<nav aria-label="设置"><strong>设置</strong><p>常规</p><p>外观</p></nav><div data-settings-content style="min-width:0">原生设置内容</div></section>';
  await page('document.body.insertAdjacentHTML("beforeend",'+JSON.stringify(html)+')');
  assert.equal((await status()).kind,'settings');
  await click('.entry');
  const matchesPane=()=>page(`(()=>{
    const a=document.querySelector('[data-settings-content]').getBoundingClientRect(), b=${q('.panel')}.getBoundingClientRect();
    return ['top','left','bottom','right'].every(k=>Math.abs(a[k]-b[k])<1);
  })()`);
  assert(await matchesPane());
  await module('alerts');
  await snap('settings-030');
  await resize(650,580,2);
  assert(await matchesPane());
  await page('document.querySelector("[data-settings-content]").tabIndex=0');
  await page('document.querySelector("[data-settings-content]").focus()');
  assert(!await visible('.panel'));
  await click('.entry');
  await click('.prefs .configure');
  assert.equal(await page('document.querySelector("[data-settings-content]").textContent'),'原生设置内容');
  await page('document.querySelector("#pt-panes").style.gridTemplateColumns="194px minmax(0,1fr)"');
  await click('.entry');
  assert(await visible('.prefs') && !await page(q('.panel')+'.hasAttribute("popover")'));
  await click('.entry');
  await page('document.querySelector("#pt-panes").remove()');
  await status();
  assert.equal(await page('document.querySelectorAll("[data-pt-stage-one]").length'),1);
  assert.equal(await page('document.querySelectorAll("[data-pt-sidebar]").length'),0);
  ok('native settings pane alignment and resize, untouched content, compact navigation fallback and return');
}
