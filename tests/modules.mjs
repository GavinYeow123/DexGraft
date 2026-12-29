import {readSnapshot,variantMount} from './browser-driver.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {delay} from '../src/bridge.mjs';
import {choices,defaults} from '../src/settings.mjs';
import {optedIn} from './privacy-fixture.mjs';

// Probe bubbling in the host world without reading or writing the system clipboard.
export async function checkInputBoundary(page,expression){
  const types=['keydown','keypress','keyup','paste','copy','cut','beforeinput','input'];
  const events=await page(`(()=>{
    const field=${expression},inside=[],leaked=[],blocked=[],control=[],stop=new AbortController();
    const host=document.createElement('input');
    document.body.append(host);
    try {
      for(const type of ${JSON.stringify(types)}){
        const send=el=>el.dispatchEvent(new Event(type,{composed:true,bubbles:true,cancelable:true}));
        document.addEventListener(type,e=>(e.target===host?control:leaked).push(type),{signal:stop.signal});
        field.addEventListener(type,e=>inside.push(type),{signal:stop.signal});
        if(!send(field))blocked.push(type);
        send(host);
      }
      return {inside,control,leaked,blocked};
    } finally {stop.abort();host.remove();}
  })()`);
  assert.deepEqual(events,{inside:types,control:types,leaked:[],blocked:[]},expression);
}

export async function downloadPreferences(conn,click){
  const dir=await mkdtemp(join(tmpdir(),'prefs-export-'));
  try {
    await conn.send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:dir});
    await click('.export');
    for(let i=0;i<80;i++) {
      try{return await readFile(join(dir,'DexGraft-preferences.json'),'utf8');}
      catch(error){if(error.code!=='ENOENT')throw error;}
      await delay(50);
    }
    assert.fail('No downloaded preference JSON in the isolated folder');
  }finally{
    await conn.send('Page.setDownloadBehavior',{behavior:'deny'});
    await rm(dir,{recursive:true,force:true,maxRetries:3});
  }
}

export async function checkModules({widget,conn,page,clickControl:click,ok,resize,snap,root,q,main,ids,app,move,inspectSpeed}) {
  const module=name=>click('[data-module="'+name+'"]');
  const toggle=name=>click('[name="'+name+'"]');
  const confirmReset=async()=>{
    const before=await status();
    await click('.pt-sec-reset');
    assert(await visible('.dg-cancel-reset') && await visible('.dg-changes'));
    assert.equal(await text('.pt-sec-reset'),'确认恢复');
    assert.deepEqual((await status()).settings,before.settings);
    assert.equal((await status()).dirty,before.dirty);
    await click('.pt-sec-reset');
  };
  const restoreSection=async(name,confirm=false)=>{
    await module(name);
    if(confirm)await confirmReset();
    else await click('.pt-sec-reset');
  };
  const text=selector=>page(q(selector)+'.textContent');
  const visible=selector=>page(q(selector)+'.checkVisibility()');
  const status=()=>widget.pulse();
  const key=async (key,code,modifiers=0)=>{
    for (const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
      {type,key,code:key,modifiers,windowsVirtualKeyCode:code,...(type==='keyDown' && key==='Enter'?{text:'\r'}:{})});
  };
  const focused=selector=>page(root+'.activeElement==='+q(selector));
  const navigateReminder=async(selector,destination)=>{
    const before=await status();
    await click(selector+' button.pt-notice-body');
    assert(await visible(destination) && !await visible(selector),selector+' opens '+destination);
    const next=await status();
    assert.deepEqual(next.settings,before.settings);
    assert.equal(next.dirty,before.dirty);
    assert(!next.action && !next.privacy && !next.release && !next.requests && !next.quotaRequest?.manual);
    return next;
  };
  const segment=name=>'[name='+name+'] + [role=radiogroup]';
  const selected=name=>segment(name)+' [role=radio][aria-checked=true][tabindex="0"]';
  const choose=async (name,toLast=true)=>{
    const target=['indicatorTone','density','currency'].includes(name)?selected(name):'select[name='+name+']';
    await page(q(target)+'.focus()');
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
  assert.equal(await text('.context-remaining'),'剩余 5.80万');
  assert.equal(await page(q('.context-remaining')+'.title'),'58,000 Token');
  assert.match(await page(q('.pt-ctx-ratio')+'.title'),/42,000.*100,000.*\+800/);
  await click.settings();
  assert.deepEqual(await page(`[...${root}.querySelectorAll('.categories button')].map(b=>b.textContent)`),
    ['功能','显示','提醒','对话','个性化','隐私与数据','维护','关于与更新']);
  {
    const count=s=>page(root+'.querySelectorAll("'+s+'").length');
    const options=()=>page('[...'+q('.rq-evidence')+'.options].map(o=>o.value)');
    const fields=()=>page('[...'+root+'.querySelectorAll(".rq-detail dt")].map(o=>o.textContent)');
    assert.equal(await count('[data-module=requests]'),0);
    assert.equal(await text('.hub-tabs .hub-home + .hub-requests'),'请求分析');
    await page(q('.hub-requests')+'.click()');
    assert(!(await status()).requests,'programmatic selection does not read requests');
    assert.equal(await page(q('.panel')+'.dataset.hub'),'settings');
    await click('.hub-requests');
    const first=await click.feature(widget,'request-history');
    assert.equal(first.requests?.scope,'thread');
    assert.deepEqual(first.requests.turns,[]);
    assert(!first.overview && !first.statsQuery);
    assert.equal(await page(q('.panel')+'.dataset.hub'),'requests');
    assert(await visible('.hub-requests[aria-pressed=true]'));
    assert(!await visible('.prefs'));
    const at=new Date().toISOString();
    const plain=Array.from({length:161},(_,i)=>({at:new Date(Date.parse(at)-i*62000).toISOString(),
      model:'demo-pro',configured:'demo-pro',effort:'high',input:15000-i,cached:12000-i,output:150+i,
      total:15150,reasoning:0,usd:0}));
    const ordinary=plain.map((r,i)=>({...r,effort:'ultra',input:220000-180*i,cached:218900-183*i,
      output:1400+6*i,total:221400-174*i,reasoning:100+i,usd:.15-i*.0005}));
    assert(await widget.requestReport(first.generation,first.epoch,first.requests.ticket,
      {at,rows:ordinary,total:ordinary.length,pricing:{fx:7}}));
    assert.equal(await count('.rq-row'),12);
    assert.match(await text('.rq-count'),/161 \/ 161/);
    assert(await page(`(()=>{
      const list=${q('.dg-requests')},filters=list.querySelector('.rq-filters');
      const table=list.querySelector('.rq-list'),pager=list.querySelector('.rq-pager');
      return list.querySelector('.rq-toolbar').offsetHeight<=38 && filters.offsetHeight<=38 &&
        table.offsetTop-list.offsetTop<100 && (table.compareDocumentPosition(pager)&Node.DOCUMENT_POSITION_FOLLOWING) &&
        pager.contains(list.querySelector('.rq-next')) && pager.contains(list.querySelector('.rq-size'));
    })()`),'regular request controls fit two rows before the table with paging and size after the last record');
    assert.doesNotMatch(await text('.dg-requests'),/无法确认实际模型|服务端实际使用|改道通知/);
    assert.doesNotMatch(await text('.rq-status'),/最近 161 条/);
    const explanation='.rq-toolbar .pt-info';
    await page(q(explanation)+'.focus()');
    await key('Enter',13);
    assert.match(await text('.dg-requests'),/请求模型来自用量记录.*服务端实际使用.*连接期间.*改道通知/);
    await key('Escape',27);
    assert(await page(q(explanation)+'.matches(":focus")'));
    assert(!await visible('.rq-clear'));
    assert.deepEqual(await options(),[]);
    assert(!await visible('.rq-evidence') && !await visible('.rq-model'));
    await click('.rq-row');
    assert.doesNotMatch(await text('.dg-requests'),/指纹|返回模型|改道|未提供|system_fingerprint/);
    assert(await fits());
    await page(q('.panel')+'.scrollTop=0');
    await snap('requests-current-clean');
    assert(!(await status()).requests);
    await push(main);
    assert(!(await status()).requests,'a normal heartbeat does not re-read history');
    assert(await visible('.rq-detail'),'an active detail stays open during updates');
    await click('.hub-settings');
    assert(await visible('[data-module=common][aria-pressed=true]'));
    assert.equal(await count('.rq-row'),0);
    assert(!(await status()).requests);
    // Reproduce the desktop's main-world dispatch with the actual isolated
    // widget listening. An unrelated thread or a different host cannot match.
    const notice=(threadId,hostId='local',toModel='demo-fast')=>page(
      "window.dispatchEvent(new MessageEvent('message',{origin:location.origin,source:window,data:"+
      JSON.stringify({type:'mcp-notification',method:'model/rerouted',hostId,
        params:{threadId,turnId:'turn-demo',fromModel:'demo-pro',toModel}})+"}))");
    await notice(ids[1]);
    await notice(ids[0],'remote');
    await notice(ids[0],'local','sk-hidden');
    await notice(ids[0],'local','abcdefab-abcd-1234-abcd-abcdefabcfab');
    await notice(ids[0]);
    await notice(ids[0]);
    await click('.hub-requests');
    const {generation,epoch,requests}=await status();
    assert.equal(requests?.scope,'thread');
    assert(requests.ticket>first.requests.ticket);
    assert.deepEqual(requests.turns,['turn-demo']);
    const rows=Array.from({length:14},(_,i)=>({at:new Date(Date.parse(at)-i*78000).toISOString(),
      configured:'demo-pro',model:i===2?'demo-mini':'demo-pro',effort:'high',
      server:i===0?'demo-pro-2026-12-01':null,fingerprint:i===0?'fp_1234abcd':null,
      routeIndex:i===1?0:null,input:18000-245*i,cached:14400-300*i,output:540+i*20,
      reasoning:188,total:18540-225*i,usd:.0142,agent:i===3}));
    const report={rows,total:rows.length,at,pricing:{fx:7}};
    const send=()=>widget.requestReport(generation,epoch,requests.ticket,report);
    assert(!await widget.requestReport(generation,epoch+1,requests.ticket,report));
    assert(await send());
    assert(!(await status()).requests);
    assert(!await send());
    assert.deepEqual(await options(),['','route','server','configured','fingerprint']);
    assert.equal(await count('.rq-row'),12);
    assert.equal(await count('.rq-route-flag'),1);
    assert.equal(await count('.rq-server-flag'),1);
    assert.equal(await count('.rq-configured-flag'),1);
    assert.match(await text('.rq-routes'),/demo-pro → demo-fast/);
    assert.match(await text('.rq-routes'),/本次连接 · 按轮记录/);
    await page(q('.panel')+'.scrollTop=0');
    await snap('request-list');
    await click('.rq-row');
    assert.match(await text('.rq-detail'),/fp_1234abcd/);
    assert.doesNotMatch(await text('.rq-detail'),/demo-fast/);
    assert(!(await fields()).includes('同轮改道通知'));
    assert.doesNotMatch(await text('.rq-detail'),/不能验证模型身份|无法确认改道/);
    assert.equal(await count('.rq-detail .pt-info[aria-expanded=false]'),1);
    await click('.rq-detail .pt-info');
    assert.match(await text('.rq-detail'),/system_fingerprint.*后端配置.*不能验证模型身份[\s\S]*别名.*无法确认改道/);
    await key('Escape',27);
    await click('.rq-row:has(.rq-route-flag)');
    assert.match(await text('.rq-detail'),/demo-pro → demo-fast/);
    assert.doesNotMatch(await text('.rq-detail'),/model\/rerouted/);
    await click('.rq-detail .pt-info');
    assert.match(await text('.rq-detail'),/model\/rerouted.*整轮.*单个请求/);
    await key('Escape',27);
    await click('.rq-row');
    assert(await fits());
    await page(q('.panel')+'.scrollTop=0');
    await snap('request-history');
    await click('.rq-next');
    assert.equal(await count('.rq-row'),2);
    assert.equal(await count('.rq-detail'),0);
    await page(q('.rq-evidence')+'.focus()');
    await key('End',35);
    assert.equal(await count('.rq-row'),1);
    await page(q('.rq-model')+'.focus()');
    await key('ArrowDown',40);
    assert.deepEqual(await options(),['','configured']);
    assert(await visible('.rq-clear'));
    assert.equal(await page(q('.rq-evidence')+'.value'),'');
    assert.equal(await count('.rq-row'),1);
    await click('.rq-row');
    assert.doesNotMatch(await text('.rq-detail'),/指纹|返回模型|改道通知|未提供/);
    await page(q('.rq-clear')+'.click()');
    assert.equal(await count('.rq-row'),1);
    await click('.rq-clear');
    assert.equal(await count('.rq-row'),12);
    assert(!await visible('.rq-clear'));
    assert.equal(await page(q('.rq-model')+'.value'),'');
    assert(!(await status()).requests);
    await page(q('.rq-model')+'.focus()');
    await key('ArrowDown',40);
    await key('Home',36);
    await page(q('.rq-evidence')+'.focus()');
    await key('End',35);
    const refreshRows=async rows=>{
      await click('.rq-refresh');
      const pulse=await status();
      assert(await widget.requestReport(generation,epoch,pulse.requests.ticket,{...report,rows,total:rows.length}));
    };
    await refreshRows(plain);
    assert.deepEqual(await options(),[]);
    assert(!await visible('.rq-evidence') && !await visible('.rq-model'));
    assert.equal(await count('.rq-row'),12);
    await click('.rq-row');
    assert.deepEqual(await fields(),['本轮配置模型','本轮推理档位','请求模型','输入','缓存读取','输出','其中推理','Token 合计','API 估算']);
    assert.doesNotMatch(await text('.rq-detail'),/未提供|指纹|返回模型|改道|system_fingerprint/);
    assert.match(await text('.rq-detail'),/其中推理0/);
    assert.match(await text('.rq-detail'),/API 估算[¥$]0\.00/);
    await refreshRows([...plain,{...plain[0],server:'demo-pro',fingerprint:'fp_1234abcd'}]);
    assert.deepEqual(await options(),['','fingerprint'],'include later pages, exclude identical names');
    await page(q('.rq-evidence')+'.focus()');
    await key('End',35);
    assert.equal(await count('.rq-row'),1);
    await click('.rq-row');
    assert((await fields()).includes('配置、请求与返回同名'));
    assert.equal((await text('.rq-detail')).match(/demo-pro/g).length,1);
    assert(!(await fields()).includes('返回模型'));
    assert((await fields()).includes('后端指纹'));
    await refreshRows([{at,input:3,output:5,total:8}]);
    assert.equal(await count('.rq-head span'),4);
    assert.deepEqual(await page('[...'+root+'.querySelectorAll(".rq-column")].map(b=>b.dataset.sort)'),
      ['time','input','output','total']);
    assert.equal(await count('.rq-column[data-sort=rate],.rq-column[data-sort=cost]'),0);
    assert.equal(await count('.rq-sort option:disabled'),2);
    await click('.rq-row');
    assert.deepEqual(await fields(),['输入','输出','Token 合计']);
    assert(await fits());
    await refreshRows([]);
    assert(!await visible('.rq-evidence') && !await visible('.rq-model'));
    assert.equal(await count('.rq-row'),0);
    assert.equal(await count('.rq-detail'),0);
    await click('.rq-device');
    const device=(await status()).requests;
    assert.equal(device.scope,'device');
    assert.deepEqual(device.turns,[]);
    assert(await widget.requestReport(generation,epoch,device.ticket,{...report,rows:plain,total:plain.length+40,limited:true,skipped:2}));
    assert.match(await text('.rq-status'),/最近 161 条.*201 条.*记录不完整.*跳过 2 项.*更新于.*可能含多.*账号/);
    assert.equal(await count('.rq-row'),12);
    await click('.rq-row');
    assert.doesNotMatch(await text('.dg-requests'),/指纹|返回模型|改道|未提供|system_fingerprint/);
    assert(await fits());
    await page(q('.panel')+'.scrollTop=0');
    await snap('requests-available-only');
    await click('.rq-refresh');
    const stale=(await status()).requests;
    assert.match(await text('.rq-status'),/读取请求记录.*更新于.*显示上次结果/);
    await page('window.priorRequests='+q('.dg-requests'));
    await click('.hub-settings');
    assert.equal(await page(q('.panel')+'.dataset.hub'),'settings');
    assert(await visible('[data-module=common][aria-pressed=true]'));
    assert(!await widget.requestReport(generation,epoch,stale.ticket,report));
    assert.equal(await count('.rq-row'),0);
    assert.equal(await page(q('.dg-requests')),null);
    assert.doesNotMatch(await page('window.priorRequests.textContent'),/demo-pro|fp_1234abcd|demo-fast/);
    await page('delete window.priorRequests');
    const {requestSnapshot,analyzeRequests}=await import('../src/request-analysis.mjs');
    await click('.hub-requests');
    assert(!(await status()).feature,'reopening reuses the already delivered feature');
    await click('.rq-device');
    const snapshot=await requestSnapshot({scope:'device'},{responses:Array.from({length:305},(_,i)=>({
      at:new Date(Date.parse(at)-i*60000).toISOString(),owner:'PRIVATE'+i%13,root:'PRIVATE'+i%13,
      model:'demo-pro',effort:'high',turnNumber:i+1,usage:{input:500+i,cached:200,output:30,total:530+i}
    }))},{rates:{'demo-pro':{short:{input:2,cached:1,output:4}}},threshold:2000,fx:7},true);
    async function sendPage(mode,index,source=snapshot){
      const pulse=await status(),{query,ticket}=pulse.requests;
      assert.equal(query.mode,mode);
      assert.equal(query.page,index);
      const data=await analyzeRequests(source,query);
      assert(await widget.requestReport(pulse.generation,pulse.epoch,ticket,data));
      assert.doesNotMatch(await text('.dg-requests'),/PRIVATE/);
      assert(await fits());
    }
    await sendPage('chat',0);
    assert.match(await text('.rq-status'),/305 \/ 305/);
    assert.equal(await count('.rq-row'),12);
    const summaryAll=await text('.rq-summary');
    await click('.rq-next');
    await sendPage('chat',1);
    assert.equal(await count('.rq-row'),1);
    assert.equal(await text('.rq-summary'),summaryAll);
    await click('.rq-row');
    await click('.rq-drill-turn');
    await sendPage('turn',0);
    await click('.rq-row');
    await click('.rq-drill-row');
    await sendPage('row',0);
    assert.equal(await count('.rq-row'),1);
    await click('.rq-mode-row');
    await sendPage('row',0);
    await click('.rq-column[data-sort=uncached]');
    await sendPage('row',0);
    assert.equal(await text('.rq-row .rq-uncached'),'604');
    await resize(390,820);
    await click('.rq-row');
    assert(await fits());
    assert.match(await text('.rq-detail'),/未缓存输入604/);
    await resize(1170,810);
    await click('.rq-refresh');
    const origin=Date.parse(at)-60000;
    const signals=await requestSnapshot({scope:'device'},{responses:Array.from({length:11},(_,i)=>({
      at:new Date(origin+i*1000).toISOString(),owner:'PRIVATE',root:'PRIVATE',model:'demo-pro',effort:'high',
      turnNumber:Math.min(6,i+1),usage:{input:10000,cached:i===6?0:9000,output:30,total:10030},
      ...(i===5?{started:origin+4900}:i===6?{compressedAt:origin+5600}:i===10?{ended:origin+11000,outcome:'task_complete'}:{})
    }))},{rates:{},threshold:20000},true);
    await sendPage('row',0,signals);
    assert.match(await text('.rq-chips'),/高消耗轮次 · 1.*响应次数偏高 · 1.*命中率下降 · 1.*未缓存输入激增 · 1/);
    await click('.rq-chip[data-flag="4"]');
    await sendPage('turn',0,signals);
    assert.equal(await count('.rq-row'),1);
    await click('.rq-row');
    assert.match(await text('.rq-findings'),/累计 Token ×6\.0.*响应次数 ×6\.0/);
    await click('.rq-timeline');
    await sendPage('row',0,signals);
    assert.match(await text('.rq-list'),/轮次开始.*已确认压缩.*轮次完成/);
    assert.equal(await count('.rq-row'),6);
    assert.equal(await count('.rq-event'),3);
    assert(!await visible('.rq-sort'));
    await resize(390,820);
    await click('.rq-row:has(.rq-notable):nth-of-type(2)');
    assert.match(await text('.rq-findings'),/90\.0% → 0\.0%.*1,000 → 10,000.*无法确定原因/);
    assert(await fits());
    await click('.rq-back');
    await sendPage('turn',0,signals);
    assert(await visible('.rq-sort'));
    await resize(1170,810);
    await click('.hub-settings');
    assert(!(await status()).requestView);
    ok('distinct alert counts, comparison basis, chronological task markers and responsive timeline details');
    ok('request analysis totals across 305 rows, chat and turn drills, ranking, mobile and release');
    ok('request history, isolated desktop rerouting notifications, evidence, pagination and stale replies');
    ok('request history hides empty fields and filters, preserves zero, and rechecks all pages after refresh');
  }
  assert.equal(await page(q('.actions,.pt-live-pill')),null);
  assert.equal(await page(root+'.querySelectorAll(".prefs [name]").length'),38);
  assert.equal(await page(q('[name=modelCache]')),null);
  assert.equal(await page(q('[name=accentTheme]')+'.value'),'blue');
  await click('.pt-search input');
  await conn.send('Input.insertText',{text:'紧凑'});
  await key('Enter',13);
  assert(await page(root+'.activeElement.matches("[role=radio][tabindex=\\"-1\\"]")'));
  await key('Tab',9);
  assert(!await focused('.hub-home') && await page(q('.panel')+'.contains('+root+'.activeElement)'));
  assert.equal((await status()).settings.density,'standard');
  await click('.pt-search-clear');
  await module('common');
  assert(await visible('[name=quotaHistory]'));
  assert(await visible('[name=includeAgents]'));
  assert.equal((await status()).settings.includeAgents,true);
  assert(await visible('[name=agentLive]'));
  assert.equal((await status()).settings.agentLive,true);
  assert(!await visible('[name=keke]') && !await visible('[name=kekeSize]'));
  await module('thinking');
  await snap('personalization');
  assert(await visible('[name=keke]') && await visible('[name=kekeReduced]') && await visible('[name=kekeSize]'));
  assert.equal((await status()).settings.keke,true);
  assert.equal((await status()).settings.kekeSize,'standard');
  await toggle('kekeReduced');
  assert.equal((await status()).settings.kekeReduced,true);
  await choose('kekeSize');
  assert.equal((await status()).settings.kekeSize,'large');
  await toggle('keke');
  assert.equal((await status()).settings.keke,false);
  assert(await page(q('[name=kekeReduced]')+'.disabled'));
  assert(await page(q('[name=kekeSize]')+'.disabled'));
  assert(!await visible('[name=kekeSize]') && !await visible('[name=kekeReduced]'));
  await click('.pt-search input');
  await conn.send('Input.insertText',{text:'可可尺寸'});
  await key('Enter',13);
  assert(await focused('[name=keke]') && !(await status()).settings.keke);
  await click('.pt-search-clear');
  await toggle('keke');
  await toggle('kekeReduced');
  await choose('kekeSize',false);
  assert.equal((await status()).settings.kekeSize,'small');
  await key('ArrowDown',40);
  assert.equal((await status()).settings.kekeReduced,false);
  assert.equal((await status()).settings.kekeSize,'standard');
  await module('common');
  const initialEpoch=(await status()).epoch;
  assert.equal((await status()).settings.hotkeys,false);
  assert(await visible('[name=hotkeys]'));
  assert.match(await text('#pt-help-hotkeys'),/已识别的 Codex 主对话输入框.*Alt\+Shift\+G.*Alt\+Shift\+Q.*有消息.*Alt\+Shift\+C.*Alt\+Shift\+S.*组字时暂停/);
  await toggle('hotkeys');
  assert.equal((await status()).settings.hotkeys,true);
  assert.equal((await status()).epoch,initialEpoch);
  await module('config');
  assert.equal(await page(q('.module-reset,.pt-reset-select')),null);
  await restoreSection('common');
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
  assert(await visible(selected('currency')) && !await visible('[name=priceUpdates]'));
  assert.equal(await page(q(segment('currency'))+'.getAttribute("aria-describedby")'),'pt-help-currency');
  await page(q(segment('currency')+' [aria-checked=false]')+'.click()');
  assert.equal((await status()).settings.currency,defaults.currency);
  await choose('currency',defaults.currency==='CNY');
  assert.equal((await status()).settings.currency,defaults.currency==='CNY'?'USD':'CNY');
  await click('.pt-search-clear');
  await conn.send('Input.insertText',{text:'汇率'});
  assert(!await visible(selected('currency')) && await visible('[name=priceUpdates]'));
  await toggle('priceUpdates');
  assert.equal((await status()).settings.priceUpdates,false);
  assert.equal((await status()).epoch,displayBefore.epoch);
  await click('.pt-search-clear');
  await module('config');
  await restoreSection('display');
  assert.equal((await status()).settings.currency,defaults.currency);
  assert.equal((await status()).settings.priceUpdates,true);
  await module('display');
  ok('search, switch currency, turn off price updates and reset pricing preferences without losing the session');
  assert(!await visible('[name=position]') && !await visible('[name=scope]'));
  await click('.pt-advanced summary');
  assert(await visible('[name=position]') && await visible('[name=scope]'));
  await choose('ringSize');
  await choose('palette');
  for(const name of ['warn','critical']){
    await choose(name,false);
    assert(await page(`(()=>{
      const ring=${q('.dg-example i')},field=${root}.querySelector('[name=${name}]');
      return ring.style.getPropertyValue('--fill')===field.value+'%' &&
        getComputedStyle(ring).color===getComputedStyle(${q('.dg-levels')}.children[${name==='warn'?0:1}]).borderLeftColor;
    })()`),name+' preview uses the edited threshold and its status color');
  }
  await choose('indicatorTone');
  await click(segment('density')+' button:nth-child(2)');
  assert.equal((await status()).settings.density,'compact');
  await key('ArrowLeft',37);
  assert(await focused(selected('density')+':first-child'));
  await key('ArrowUp',38);
  assert(await focused(selected('density')+':last-child'));
  await key('ArrowRight',39);
  await key('ArrowDown',40);
  assert(await focused(selected('density')+':nth-child(2)'));
  await choose('density');
  assert.equal((await status()).settings.indicatorTone,'muted');
  assert.equal((await status()).settings.density,'comfortable');
  assert(await page(root+'.host.dataset.tone==="muted" && '+root+'.host.dataset.density==="comfortable"'));
  assert.equal((await status()).epoch,displayBefore.epoch);
  assert((await status()).hasData);
  assert.equal(await page(q('.ring')+'.style.getPropertyValue("--fill")'),'42%');
  ok('eight settings groups, 38 named preference controls, conditional alerts, tone and density changes preserve reader and context');
  await push({...main,context:{...main.context,percent:60,tokens:60000}});
  assert.equal(await page(q('.ring')+'.getBoundingClientRect().width'),20);
  const night=await page('getComputedStyle('+root+'.host).color.match(/\\d+/g).slice(0,3).map(Number).reduce((a,b)=>a+b)>400');
  assert.equal(await page('getComputedStyle('+q('.ring')+').getPropertyValue("--tone").trim()'),night?'#facc15':'#916600');
  assert.equal(await page('getComputedStyle('+q('.ring')+').filter'),'none','muted mode must keep a warning visible');
  await push(main);
  assert.equal(await page('getComputedStyle('+q('.ring')+').filter'),'grayscale(1)');
  await push({...main,context:{...main.context,percent:60,tokens:60000}});
  await snap('context-settings-030');
  const beforeSearch=(await status()).settings;
  assert.equal(await page(q('.dg-example i')+'.getBoundingClientRect().width'),20);
  assert.equal(await text('.dg-levels'),'预警颜色起点 '+beforeSearch.warn+'%高占用颜色起点 '+beforeSearch.critical+'%');
  assert(!await page(q('.dg-compact-link')+'?.checkVisibility()'));
  await module('alerts');
  assert.equal(await text('.dg-levels'),'上下文占用提醒 '+beforeSearch.compactAt+'%');
  assert(!await page(q('.dg-example')+'?.checkVisibility()') && await visible('.dg-compact-link'));
  await click('.dg-compact-link');
  assert(await visible('.dg-limits') && await focused('.dg-limit-read'));
  assert.deepEqual((await status()).settings,beforeSearch);
  assert(!(await status()).limits,'going to the configuration editor does not read or write a file');
  await module('display');
  assert.match(await text('.pt-option-group:has([name=ringSize]) .dg-example'),/64\.2%/);
  assert.match(await text('.pt-option-group:has([name=speedMode]) .dg-example'),/效果预览46\.8 tok\/s/);
  assert.equal(beforeSearch.ringSize,'20');
  await click('.pt-search input');
  await conn.send('Input.insertText',{text:'圆环直径'});
  assert(await visible('[name=ringSize]') && !await visible('[name=palette]'));
  assert.match(await text('.pt-sec-reset'),/恢复匹配的 1 项/);
  await page(q('.pt-sec-reset')+'.click()');
  assert.deepEqual((await status()).settings,beforeSearch);
  await click('.pt-sec-reset');
  assert.deepEqual((await status()).settings,{...beforeSearch,ringSize:'16'});
  assert(!await visible('.pt-sec-reset') && await focused('.dg-undo-reset'));
  await page(q('.dg-undo-reset')+'.click()');
  assert.equal((await status()).settings.ringSize,'16');
  await click('.dg-undo-reset');
  assert.deepEqual((await status()).settings,beforeSearch);
  assert(await focused('.pt-sec-reset'));
  await click('.pt-search-clear');
  await click('.pt-search input');
  await conn.send('Input.insertText',{text:beforeSearch.density==='compact'?'宽松':'紧凑'});
  await key('Enter',13);
  assert(await page(root+'.activeElement.matches("[role=radio][tabindex=\\"-1\\"]")'));
  await key('Tab',9);
  assert(!await focused('.hub-home'));
  assert(await page(q('.panel')+'.contains('+root+'.activeElement)'));
  assert.deepEqual((await status()).settings,beforeSearch);
  await click('.pt-search-clear');
  await click('.pt-search input');
  await conn.send('Input.insertText',{text:'圆环配色'});
  await click('.hub-home');
  await click('.hub-settings');
  assert.equal(await page(q('.pt-search input')+'.value'),'圆环配色');
  assert(await visible('[name=palette]') && !await visible('[name=ringSize]'));
  await click('.pt-search-clear');
  const scroll=await page('('+q('.panel')+'.scrollTop=73,'+q('.panel')+'.scrollTop)');
  assert(scroll>0);
  await page(q('.hub-home')+'.focus({preventScroll:true})');
  await key('Enter',13);
  await click('.hub-settings');
  assert(await visible('[data-module=display][aria-pressed=true]'));
  assert.equal(await page(q('.panel')+'.scrollTop'),scroll);
  ok('filtered reset changes only displayed settings and undo requires a trusted action');
  ok('settings search and scroll resume only inside the same hub, keyboard location never edits the selection');
  await module('common');
  await toggle('speed');
  assert(!(await status()).settings.speed && !await visible('#pt-speed'));
  await module('config');
  await restoreSection('common');
  assert((await status()).settings.speed && (await status()).settings.ringSize==='20');
  await restoreSection('display');
  assert.equal((await status()).settings.ringSize,'16');
  await toggle('priceUpdates');
  assert.equal((await status()).settings.priceUpdates,false);
  ok('context remaining, positive delta, custom threshold colors, size and isolated section resets');

  await module('config');
  const initial=await status();
  assert(!await visible('.pt-restore .hint'));
  assert.deepEqual(await page('[...'+root+'.querySelectorAll(".transfer h3,.safety h3")].map(h=>h.innerText)'),['备份与迁移','诊断与修复','恢复与停用']);
  assert.match(await text('.pt-restore small'),/重置仅影响普通偏好.*维护中心/);
  assert(await visible('.pt-restore small') && await visible('.pt-restore .safe') && await visible('.pt-restore .pt-remove'));
  await click('.pt-remove');
  assert(await visible('.safety > .hint'));
  assert.match(await text('.safety > .hint'),/完全退出.*调试端口/);
  assert.equal(await text('.pt-remove'),'确认仅本次停用增强');
  assert(!(await status()).action);
  await click('.pt-reset-all');
  assert.equal(await text('.pt-reset-all'),'确认重置 DexGraft 偏好');
  assert(await visible('.pt-restore .hint'));
  assert(!await visible('.safety > .hint'));
  assert.equal(await text('.pt-remove'),'仅本次停用增强');
  assert.equal((await status()).dirty,initial.dirty);
  await module('display');
  await module('config');
  assert.equal(await text('.pt-reset-all'),'重置 DexGraft 偏好');
  assert(!await visible('.pt-restore .hint'));
  assert.match(await text('.pt-restore .hint'),/保留隐私、更新和 Codex 对话设置/);
  ok('removal and full reset require a second click and cancelling does not change settings');
  const box=q('.transfer textarea');
  assert(!await visible('.transfer textarea') && !await visible('.transfer .import'));
  await snap('maintenance-actions');
  const source=await downloadPreferences(conn,click);
  assert(!await visible('.transfer textarea'));
  await click('.pt-import-toggle');
  assert(await focused('.transfer textarea') && await visible('.transfer .import'));
  const {modelCache,...shared}=(await status()).settings;
  assert.deepEqual(JSON.parse(source),{version:1,settings:shared,modelCacheOptions:{modelCache}});
  assert.doesNotMatch(source,/quotaIcon|response|duration|windows|model-b|aaaaaaa-/);
  const paste=async json=>{await page(box+'.select()');await conn.send('Input.insertText',{text:json});};
  const before=await status();
  for (const bad of [
    ...[{unknownKey:true},{accentTheme:'green'},{turnDoneMinSec:60},{hotkeys:1},{budgetPeriod:'year'},
      {budgetCurrency:'EUR'},{subFeeCurrency:null},{budgetAmount:1},{budgetAmount:'1e2'},{budgetAmount:'0.001'},{budgetAmount:'100000.01'},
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
  assert.deepEqual(await page('[...'+q('.dg-import tr')+'.children].map(c=>c.innerText)'),['偏好项','原值','新值']);
  assert.match(await text('.dg-import small'),/默认规则重置/);
  assert.doesNotMatch(await text('.dg-import'),/动态模式优先估算|需跨会话读取/);
  assert.equal(await page(q('.dg-import')+'.scrollWidth<='+q('.dg-import')+'.clientWidth+1'),true);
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
  const words=thinkingCustom=>JSON.stringify({...JSON.parse(source),settings:{...shared,thinkingCustom}});
  await paste(words('思考中'));
  await click('.import');
  await click('.import');
  const savedWords=await status();
  await paste(words('推敲中'));
  await click('.import');
  const phrases='.transfer tr[data-key=thinkingCustom]';
  assert.match(await text(phrases),/3 字符.*3 字符/);
  assert.doesNotMatch(await text(phrases),/思考中|推敲中/);
  for(const [index,term] of [[2,'思考中'],[3,'推敲中']]){
    const cell=phrases+' td:nth-child('+index+')',reveal=cell+' button';
    await page(q(reveal)+'.click()');
    assert.equal(await page(q(reveal)+'.ariaExpanded'),'false');
    await click(reveal);
    assert.equal(await text(cell+' div'),term);
    await click(reveal);
    assert.equal(await text(cell+' div'),'');
  }
  assert.equal((await status()).dirty,savedWords.dirty);
  assert.deepEqual((await status()).settings,savedWords.settings);
  await paste(source);
  assert.equal(await page(q(phrases)),null);
  await click('.import');
  await click('.import');
  assert.deepEqual((await status()).settings,before.settings);
  ok('equal-length phrase changes stay folded until a trusted reveal and preview never applies them');
  const custom={accentTheme:'violet',hotkeys:true,budgetEnabled:true,budgetPeriod:'month',budgetAmount:'100000.00',
    subFee:'0.01',turnDoneAlert:true,turnDoneMinSec:'300',turnDoneSound:false,sidebarContext:false};
  const legacyUnits={...shared,...custom,currency:'USD'};
  delete legacyUnits.budgetCurrency;
  delete legacyUnits.subFeeCurrency;
  await paste(JSON.stringify({...JSON.parse(source),settings:legacyUnits}));
  await click('.import');
  assert(!await page('[...'+root+'.querySelectorAll(".dg-import th:has(small)")].some(el=>/预算币种|月费币种/.test(el.textContent))'));
  await click('.import');
  assert.deepEqual((await status()).settings,{...before.settings,...custom,currency:'USD',budgetCurrency:'USD',subFeeCurrency:'USD'});
  await paste(source);
  await click('.import');
  await click('.import');
  Object.assign(custom,{budgetCurrency:'CNY',subFeeCurrency:'USD'});
  await paste(JSON.stringify({...JSON.parse(source),settings:{...shared,...custom}}));
  await click('.import');
  assert.deepEqual((await status()).settings,before.settings);
  await click('.import');
  assert.deepEqual((await status()).settings,{...before.settings,...custom});
  assert.deepEqual(JSON.parse(await downloadPreferences(conn,click)).settings,{...shared,...custom});
  await paste(source);
  await click('.import');
  await click('.import');
  assert.deepEqual((await status()).settings,before.settings);
  // Change every live preference via the real legacy importer, including fields with no editor.
  const changed=Object.fromEntries(Object.entries(defaults).filter(([k])=>k!=='sidebarState').map(([k,v])=>[k,
    typeof v==='boolean'?!v:k==='thinkingCustom'?'私有测试短语':k==='budgetAmount'||k==='subFee'?'19.99':choices[k].find(n=>n!==v)]));
  await paste(JSON.stringify({version:1,settings:changed}));
  await click('.import');
  await click('.import');
  const allChanges=(await status()).settings;
  assert.deepEqual(allChanges,{...defaults,...changed});
  await click('.dg-modified');
  const found=[];
  for(const key of ['common','display','alerts','thinking']){
    await module(key);
    const rows=await page('[...'+q('.dg-changes')+'.querySelectorAll("tr[data-key]")].map(r=>r.dataset.key)');
    found.push(...rows);
    assert.doesNotMatch(await text('.dg-changes'),/私有测试短语/);
    if(key==='thinking'){
      const reveal='.dg-changes tr[data-key=thinkingCustom] button';
      await page(q(reveal)+'.click()');
      assert.doesNotMatch(await text('.dg-changes'),/私有测试短语/);
      await click(reveal);
      assert.match(await text('.dg-changes'),/私有测试短语/);
      await click(reveal);
      assert.doesNotMatch(await text('.dg-changes'),/私有测试短语/);
    }

    assert(!await visible('.dg-limit-save') && !await visible('.dg-p-apply') && !await visible('.pt-release-autoCheck'));
    assert(await fits());
    await click('.pt-sec-reset');
    assert.deepEqual((await status()).settings,{...allChanges,...Object.fromEntries(rows.map(k=>[k,defaults[k]]))});
    await click('.dg-undo-reset');
    assert.deepEqual((await status()).settings,allChanges);
  }
  assert.deepEqual(found.sort(),Object.keys(changed).filter(k=>k!=='modelCache').sort());
  await click('.pt-search input');
  await conn.send('Input.insertText',{text:'清除概览缓存'});
  assert(await visible('.pt-no-results') && !await visible('.pt-sec-reset'));
  assert(await visible('.pt-search-clear'));
  await click('.pt-search-clear');
  await click('.pt-search input');
  await conn.send('Input.insertText',{text:'趣味思考'});
  const thinkingKeys=['playfulThinking','thinkingLanguage','thinkingInterval','thinkingMode','thinkingCustom'];
  assert.deepEqual(await page('[...'+q('.dg-changes')+'.querySelectorAll("tr[data-key]")].map(r=>r.dataset.key)'),thinkingKeys);
  await click('.pt-sec-reset');
  assert.deepEqual((await status()).settings,{...allChanges,...Object.fromEntries(thinkingKeys.map(k=>[k,defaults[k]]))});
  await click('.dg-undo-reset');
  assert.deepEqual((await status()).settings,allChanges);
  await click('.pt-search-clear');
  await click('.dg-modified');
  await module('config');
  await paste(source);
  await click('.import');
  await click('.import');
  assert.deepEqual((await status()).settings,before.settings);
  ok('every modified preference is listed exactly once, including hidden legacy fields, without consent, update policy or Codex writes');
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
  const quotaNavigation=await navigateReminder('.quota-notice','.hub-quota[aria-pressed=true]');
  await click.feature(widget,'quota-chart',quotaNavigation);
  assert.equal(quotaNavigation.quotaRequest.manual,0);
  assert(!quotaNavigation.overview && await focused('.panel'));
  assert.match(await text('.pt-qd-card[aria-pressed=true]'),/5 小时额度/);
  assert.match(await text('.pt-qc-head strong'),/5 小时额度/);
  await click('.hub-dismiss');
  await click.openHub();
  await click('.hub-quota');
  assert(await visible('.limits') && !await visible('.pt-step-cache'));
  assert.match(await text('.limits'),/5 小时[\s\S]*周额度/);
  assert.match(await text('.pt-qc-head strong'),/周额度/);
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
  const group=data.windows[0];
  const more=[60,120,300,360,10080].map((minutes,i)=>({minutes,name:'w'+i,
    resetsAt:new Date(Date.now()+minutes*30000).toISOString(),
    remainingPct:i===0?0.004:i===2?4:90,usedPct:i===0?99.996:i===2?96:10}));
  await push({...data,windows:[{...group,windows:more}]});
  await delay(100);
  const rows='.quota-notice button.pt-notice-body';
  assert.equal(await page(root+'.querySelectorAll("'+rows+'").length'),2);
  assert.match(await text(rows),/剩余 <0\.01%/);
  await click(rows+':last-child');
  assert.match(await text('.pt-qc-head strong'),/5 小时额度/);
  assert.equal(await page(q('.pt-qd-choose')+'.selectedIndex'),2);
  assert.equal((await status()).quotaRequest.manual,0);
  await click('.hub-dismiss');
  await push(data);
  ok('quota notices target the triggering window, including a second message and a collapsed list');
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

  await click.settings();
  await module('alerts');
  assert.equal(await page(root+'.querySelectorAll(".prefs [data-ux]").length'),10);
  const ux=name=>'[data-ux='+name+']';
  const type=async(name,text)=>{
    await click(ux(name));
    await page(q(ux(name))+'.select()');
    await conn.send('Input.insertText',{text});
  };
  const unit=()=>page(q(ux('budgetAmount'))+'.parentElement.dataset.unit');
  const beforeAlerts=await status();
  assert(!beforeAlerts.settings.turnDoneAlert && !beforeAlerts.settings.budgetEnabled);
  assert(await page(q(ux('budgetAmount'))+'.disabled'));
  const field='.pt-search input';
  for(const [query,selector] of [['预算金额',ux('budgetEnabled')],['最短耗时',ux('turnDoneAlert')],['声音',ux('turnDoneSound')],
      ['额度历史','[name=quotaHistory]'],['主题','[name=accentTheme] + [role=radiogroup]'],['导出','.export'],['重度并行','.dg-limit-scenes'],
      ['272K','.dg-limit-scenes'],['读取 Codex 配置','.dg-limit-read'],['model_context_window','.dg-limit-context']]){
    await click(field);await page(q(field)+'.select()');await conn.send('Input.insertText',{text:query});
    assert(await visible(selector),query);
    await key('Enter',13);
    const s=await status();
    assert(!s.limits && !s.privacy && !s.release,query);
    assert.deepEqual(s.settings,beforeAlerts.settings);
  }
  await click('.pt-search-clear');await module('alerts');
  await click(ux('budgetEnabled'));
  assert.equal(await unit(),beforeAlerts.settings.currency==='CNY'?'¥':'$');
  const setUnit=async(name,toUSD)=>{
    await page(q(ux(name))+'.focus()');
    await key(toUSD?'End':'Home',toUSD?35:36);
  };
  // Explicitly keep the amount and currency at their defaults, regardless of the host locale.
  await setUnit('budgetCurrency',defaults.budgetCurrency==='USD');
  await type('budgetAmount','100001');
  await key('Tab',9);
  const invalid=await status();
  assert.equal(invalid.settings.budgetAmount,'');
  assert.equal(invalid.settings.budgetCurrency,defaults.budgetCurrency);
  assert.equal(await page(q(ux('budgetAmount'))+'.ariaInvalid'),'true');
  await module('display');
  await module('alerts');
  assert.equal(await page(q(ux('budgetAmount'))+'.value'),'100001');
  await click('.pt-sec-reset');
  assert.equal(await page(q(ux('budgetAmount'))+'.value'),'');
  assert.equal(await page(q(ux('budgetAmount'))+'.ariaInvalid'),null);
  await click('.dg-undo-reset');
  assert.deepEqual((await status()).settings,invalid.settings);
  assert(!await page(q(ux('budgetCurrency'))+'.disabled'));
  ok('group reset discards an invalid draft even when its amount and currency are unchanged defaults');
  await setUnit('budgetCurrency',true);
  await type('budgetAmount','0');
  assert.equal(await page(q(ux('budgetAmount'))+'.ariaInvalid'),'true');
  assert.equal((await status()).settings.budgetAmount,'');
  const preEdit=await status();
  for(const digit of '100001'){
    if(digit==='1' && await page(q(ux('budgetAmount'))+'.value')==='0')await page(q(ux('budgetAmount'))+'.select()');
    await conn.send('Input.insertText',{text:digit});
    assert.equal((await status()).settings.budgetAmount,'');
    assert.equal((await status()).dirty,preEdit.dirty);
  }
  assert.equal(await page(q(ux('budgetAmount'))+'.ariaInvalid'),'true');
  await key('Tab',9);
  assert(await page(q(ux('budgetCurrency'))+'.disabled'));
  assert.equal((await status()).settings.budgetAmount,'');
  await click('.pt-sec-reset');
  assert.equal(await page(q(ux('budgetAmount'))+'.value'),'');
  assert.equal(await page(q(ux('budgetAmount'))+'.ariaInvalid'),null);
  await click('.dg-undo-reset');
  assert.equal((await status()).settings.budgetCurrency,'USD');
  await type('budgetAmount','0.05');
  await key('Enter',13);
  assert.equal((await status()).settings.budgetAmount,'0.05');
  const receipt=q(ux('budgetAmount'))+'.previousElementSibling';
  await widget.settingsSaved((await status()).dirty,true);
  assert.equal(await page(receipt+'.dataset.saved'),'已保存');
  assert.equal(await page('getComputedStyle('+receipt+', "::after").content'),'"已保存"');
  assert(await focused(ux('budgetAmount')));
  await type('budgetAmount','100001');
  assert(!await page(receipt+'.dataset.saved'));
  assert(await page(q(ux('budgetCurrency'))+'.disabled'));
  await key('Escape',27);
  assert(!await visible('.panel'));
  await click.settings();
  await module('alerts');
  const restoredAmount=async(amount,currency)=>{
    const state=await readSnapshot(page,{amount:q(ux(amount))+'.value',
      invalid:q(ux(amount))+'.ariaInvalid',disabled:q(ux(currency))+'.disabled'});
    assert.equal(state.amount,'0.05');
    assert.equal(state.invalid,null);
    assert(!state.disabled);
  };
  await restoredAmount('budgetAmount','budgetCurrency');
  await type('budgetAmount','100001');
  await module('display');
  assert.equal((await status()).settings.budgetAmount,'0.05');
  await module('alerts');
  await type('budgetAmount','12.345');
  await key('Enter',13);
  assert.equal((await status()).settings.budgetAmount,'0.05');
  await type('budgetAmount','20');
  assert.equal((await status()).settings.budgetAmount,'0.05');
  await key('Enter',13);
  assert.equal((await status()).settings.budgetAmount,'20');
  await page(q(ux('budgetPeriod'))+'.focus()');
  await key('End',35);
  await module('display');
  await choose('currency',true);
  await setUnit('subFeeCurrency',true);
  await type('subFee','0.05');
  await key('Tab',9);
  assert.equal((await status()).settings.subFee,'0.05');
  await confirmReset();
  await type('subFee','10001');
  assert(await page(q(ux('subFeeCurrency'))+'.disabled'));
  await click('.dg-undo-reset');
  await restoredAmount('subFee','subFeeCurrency');
  ok('close and undo clear invalid amount drafts, restore saved amounts and unlock both currencies');
  await page(q(ux('subFee'))+'.select()');
  for(const text of '10001'){
    await conn.send('Input.insertText',{text});
    assert.equal((await status()).settings.subFee,'0.05');
  }
  await key('Enter',13);
  assert(await page(q(ux('subFeeCurrency'))+'.disabled'));
  assert.equal((await status()).settings.subFee,'0.05');
  await page(q(ux('subFee'))+'.select()');
  await key('Backspace',8);
  await key('Tab',9);
  assert.equal((await status()).settings.subFee,'');
  await type('subFee','10');
  await module('alerts');
  assert.equal(await unit(),'$');
  assert.equal((await status()).settings.subFee,'10');
  assert.equal((await status()).settings.budgetPeriod,'month');
  await setUnit('budgetCurrency',false);
  const original=(await status()).settings;
  assert.equal(original.budgetCurrency,'CNY');
  assert.equal(original.subFeeCurrency,'USD');
  assert.equal(original.priceUpdates,false);
  const findPref=async text=>{
    await click('.pt-search input');
    await page(q('.pt-search input')+'.select()');
    await conn.send('Input.insertText',{text});
  };
  await findPref('速度');
  assert(await visible('[name=speedMode]'));
  assert(!await visible(ux('subFee')) && !await visible(ux('subFeeCurrency')));
  assert(!await visible('.pt-sec-reset'));
  await findPref('预算币种');
  assert(await visible(ux('budgetCurrency')) && !await visible(ux('budgetAmount')));
  assert.equal(await visible('.pt-sec-reset'),original.budgetCurrency!==defaults.budgetCurrency);
  await findPref('预算金额');
  await click('.pt-sec-reset');
  assert.match(await text('.dg-changes'),/预算金额20.*预算币种/);
  await click('.dg-cancel-reset');
  assert.deepEqual((await status()).settings,original);
  await confirmReset();
  assert.deepEqual((await status()).settings,{...original,budgetAmount:'',budgetCurrency:defaults.budgetCurrency});
  await click('.pt-search-clear');
  await module('display');
  await click('.dg-undo-reset');
  assert.deepEqual((await status()).settings,original);
  await module('alerts');
  ok('paired resets disclose cleared values, cancel safely and stay undoable across filters and groups');
  const changedOnly='.dg-modified';
  await page(q(changedOnly)+'.focus()');
  await key('Enter',13);
  assert.equal(await page(q(changedOnly)+'.ariaPressed'),'true');
  assert.match(await text('.dg-changes'),/偏好项当前值默认值.*预算金额20.*预算币种(?:配对显示)?CNY/);
  assert(!await visible('[data-module=privacy]') && !await visible('[data-module=updates]') &&
    !await visible('[data-module=chats]') && !await visible('[data-module=config]'));
  assert.deepEqual((await status()).settings,original);
  await snap('changed-alerts');
  assert.equal(Number(await page(q(changedOnly)+'.dataset.count')),Object.keys(defaults).filter(k=>original[k]!==defaults[k]).length);
  const line='.dg-changes tr[data-key=budgetAmount] ';
  await page(q(line+'.dg-one')+'.click()');
  assert.deepEqual((await status()).settings,original);
  await click(line+'.dg-one');
  assert.deepEqual((await status()).settings,{...original,budgetAmount:'',budgetCurrency:defaults.budgetCurrency});
  await click('.dg-undo-reset');
  await click(line+'.dg-find');
  assert(await focused(ux('budgetAmount')));
  assert.deepEqual((await status()).settings,original);
  await click(changedOnly);
  for(const [search,amount,currency,title] of [
    ['预算金额','budgetAmount','budgetCurrency','预算币种'],['月订阅费','subFee','subFeeCurrency','月费币种']
  ]){
    await click('.pt-search input');
    await conn.send('Input.insertText',{text:search});
    await key('Enter',13);
    const scope=await text('.dg-changes');
    assert(scope.includes(original[amount]) && scope.includes(title) && scope.includes(original[currency]),scope);
    assert.equal(await page(q('.dg-changes')+'.querySelectorAll("tr").length'),3);
    const paired=original[currency]===defaults[currency];
    assert.equal((await text('.dg-changes')).includes('配对显示'),paired);
    assert.equal(await text('.pt-sec-reset'),'恢复匹配的 '+(paired?1:2)+' 项');
    const state=await status();
    assert.deepEqual(state.settings,original);
    assert(!state.privacy && !state.release && !state.limits);
    assert(await fits());
    await page(q('.pt-sec-reset')+'.click()');
    assert.deepEqual((await status()).settings,original);
    await click('.pt-sec-reset');
    assert.deepEqual((await status()).settings,{...original,[amount]:'',[currency]:defaults[currency]});
    assert(await focused('.dg-undo-reset') && !await visible('.pt-sec-reset'));
    await click('.dg-undo-reset');
    assert.deepEqual((await status()).settings,original);
    assert(await focused('.pt-sec-reset'));
    await click('.pt-search-clear');
  }
  await module('alerts');
  await click(changedOnly);
  ok('modified-only previews combine with search, reset and undo each currency pair without touching other settings or permissions');
  await setUnit('budgetCurrency',true);
  await module('common');
  await toggle('hotkeys');
  await click('.pt-sec-reset');
  const restored=(await status()).settings;
  assert.deepEqual(restored,{...original,budgetCurrency:'USD'});
  await module('alerts');
  await snap('amount-alerts');
  assert.deepEqual(await page('[...'+q(ux('turnDoneMinSec'))+'.options].map(o=>o.value)'),['30','60','120','300']);
  // Simulate two oscillator nodes without ever creating a real audio device.
  await widget.evaluate(`(()=>{
    globalThis.testAudio={saved:AudioContext,notes:[],gain:[],stops:[],closed:0};
    globalThis.AudioContext=class {
      currentTime=0;
      createGain(){return {connect(){},gain:{setValueAtTime(){},exponentialRampToValueAtTime(){},
        linearRampToValueAtTime(n){testAudio.gain.push(n)}}};}
      createOscillator(){return {frequency:{},connect(){},start(){testAudio.notes.push(this.frequency.value)},
        stop(t){testAudio.stops.push(t);if(this.onended)queueMicrotask(this.onended)}};}
      async close(){testAudio.closed++;}
    };
    return true;
  })()`);
  try {
    await page(q('.dg-preview-sound')+'.click()');
    assert.equal(await widget.evaluate('testAudio.notes.length'),0);
    await click('.dg-preview-sound');
    assert.deepEqual(await widget.evaluate('[testAudio.notes,testAudio.gain,testAudio.closed]'),[[523.25,659.25],[.08,.08],1]);
    assert(await widget.evaluate('Math.max(...testAudio.stops)<.35'));
    const base=Date.now()-240000;
    const timing=(status,i,turnMs=60000)=>push({...main,timing:{status,startMs:base+i*10000,
      liveUntilMs:Date.now()+60000,turnMs:status==='running'?null:turnMs}});
    await timing('running',0);await timing('completed',0);
    await click(ux('turnDoneAlert'));
    await timing('completed',1);
    await timing('running',2);await timing('completed',2,59999);
    await timing('running',3);await timing('failed',4);
    assert.equal(await text('.dg-turn-notice'),'');
    assert.equal(await widget.evaluate('testAudio.closed'),1);
    for(const [i,end,expected] of [[5,'completed','已完成'],[6,'failed','失败'],[7,'interrupted','已中断']]){
      await timing('running',i);await timing(end,i);
      assert.equal(await text('.dg-turn-notice'),'本轮'+expected+' · 耗时 1 分 0 秒');
      assert.equal(await page(q('.dg-turn-notice')+'.dataset.tone'),end==='completed'?'info':'warn');
      await timing(end,i);await timing('running',i);await timing(end,i);
      assert.equal(await widget.evaluate('testAudio.closed'),i-3);
      assert.deepEqual(await widget.evaluate('testAudio.notes.slice(-2)'),i===5?[523.25,659.25]:[659.25,523.25]);
    }
    await click(ux('turnDoneSound'));
    await timing('running',8);await timing('completed',8,138000);
    assert.match(await text('.dg-turn-notice'),/2 分 18 秒/);
    assert.equal(await widget.evaluate('testAudio.closed'),4);
    const turn='.dg-turn-notice button.pt-notice-body';
    const close='.dg-turn-notice button.pt-notice-close';
    await page(q('.panel')+'.focus()');
    await key('Tab',9,8);
    assert(await focused(close));
    await key('Tab',9,8);
    assert(await focused(turn));
    await key('Enter',13);
    assert(await visible('.hub-settings[aria-pressed=true]') && await focused(turn),'do not leave an active editor');
    await key('Tab',9);
    assert(await focused(close));
    await key('Escape',27);
    assert(!await visible('.dg-turn-notice') && await focused('.panel') && await visible(ux('turnDoneAlert')));
    await click('.hub-dismiss');
    await timing('running',9);await timing('completed',9,140000);
    const speed=await navigateReminder('.dg-turn-notice','.pt-velocity');
    assert.equal(speed.timingTicket,0,'opening speed must not request additional timing data');
    assert(!speed.overview && await focused('.panel') && await visible('#pt-speed[aria-expanded=true]'));
    assert.equal(await widget.evaluate('testAudio.closed'),4);
    await key('Escape',27);
    assert(await focused('#pt-speed'));
    await click.openHub();
    ok('Hub Tab reaches turn reminders, editing blocks navigation and Escape dismisses only the focused item');
    ok('offline preview and bound turn reminders respect trust, opt-in, duration, status, sound, deduplication and cleanup');
  } finally {await widget.evaluate('globalThis.AudioContext=testAudio.saved,delete globalThis.testAudio');}

  await click('.hub-home');
  const days=q('[data-opt=days]');
  assert.equal(await page(q('[data-opt=period-7]')+'.ariaPressed'),'true');
  assert.equal(await page(days+'.value'),'');
  for (let n=0;n<2;n++) {await page(days+'.focus()');await key('ArrowDown',40);}
  const monthly=await status();
  assert.equal(monthly.overview.period,'month');
  const report=async (usd,priced=1,count=1,fx=7,limited=false,other=null)=>{
    const current=await status();
    const now=new Date(),day=[now.getFullYear(),now.getMonth()+1,now.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
    assert(await widget.overview(current.overview.ticket,{at:now.toISOString(),grain:'day',files:1,
      start:+new Date(now.getFullYear(),now.getMonth(),current.overview.period==='30'?now.getDate()-29:1),
      end:+now+1,pricing:{fx,rates:[]},limited,skipped:limited?2:0,
      rows:[{day,hour:0,model:'alpha',count,input:10,output:2,base:10,cached:0,total:12,cost:{usd,priced,count}},
        ...(other==null?[]:[{day,hour:0,model:'beta',count:1,input:5,output:1,base:5,cached:0,total:6,cost:{usd:other,priced:1,count:1}}])]},current.epoch));
  };
  await click('[data-opt=period-30]');
  await report(30);
  assert.match(await text('.hub-budget'),/150\.0%.*滚动参考/);
  await report(4,1,1,7,false,18);
  await click('[data-opt=model-alpha]');
  assert.equal(await text('.hub-price-card .hub-number'),'$4.00');
  assert.match(await text('.hub-budget'),/总预算 110\.0%.*滚动参考/);
  assert.equal(await page(q('.hub-budget')+'.dataset.tone'),'bad');
  assert.equal(await text('.hub-contribution'),'当前筛选 $4.00 · 占预算 20.0%');
  await report(2,1,2,7,false,19);
  assert.match(await text('.hub-budget'),/总预算 105\.0%.*部分/);
  assert.match(await text('.hub-contribution'),/10\.0%.*部分/);
  await report(null,0,1,7,false,19);
  assert.match(await text('.hub-contribution'),/暂无可计价响应/);
  assert.equal(await text('.hub-price-card .hub-number'),'—');
  await click('[data-opt=clear-model]');
  assert.equal(await page(q('.hub-contribution')),null);
  assert.equal(await text('.dg-budget-notice'),'');
  for(let n=0;n<2;n++){await page(days+'.focus()');await key('ArrowDown',40);}
  assert.equal((await status()).overview.period,'month');
  await report(null,0);
  assert.equal(await page(q('.hub-budget')),null);
  assert.equal(await page(q('.hub-budget-strip')),null);
  await report(0);
  assert.match(await text('.hub-budget'),/0\.0%/);
  assert.equal(await page(q('.hub-sub-fee')),null);
  await report(16);
  assert.equal(await page(q('.hub-budget')+'.dataset.tone'),'warn');
  assert.match(await text('.hub-sub-fee'),/1\.6 倍/);
  assert.match(await page(q('.hub-sub-fee')+'.title'),/不代表实际账单/);
  const kpis=()=>page(`[...${q('.hub-cards')}.querySelectorAll('.hub-number')].map(n=>n.textContent)`);
  assert.deepEqual(await kpis(),['1','12','0%','$16.00']);
  assert.match(await text('.hub-budget'),/80\.0%.*\$20\.00/);
  assert.equal(await page(q('.hub-budget-track span')+'.style.width'),'80%');
  assert(await page(`(()=>{
    const strip=${q('.hub-budget-strip')},cards=${q('.hub-cards')};
    if (!strip || strip.previousElementSibling!==cards || cards.querySelector('.hub-budget,.hub-sub-fee')) return false;
    const bar=strip.querySelector('.hub-budget-track'),fill=bar.firstElementChild;
    return strip.querySelector('.hub-sub-fee') && strip.querySelector('.hub-budget') &&
      strip.scrollWidth<=strip.clientWidth+1 && bar.clientWidth>0 &&
      Math.abs(fill.getBoundingClientRect().width/bar.getBoundingClientRect().width-.8)<.001;
  })()`),'one budget strip follows the cards, with an accurate track and no duplicate');
  await report(4,1,2);
  assert.deepEqual(await kpis(),['2','12','0%','$4.00']);
  assert.match(await text('.hub-budget'),/20\.0%.*部分/);
  assert.match(await text('.hub-sub-fee'),/0\.4 倍.*部分/);
  await report(4,1,1,null);
  assert(await visible('.hub-currency-hint'));
  assert.match(await text('.hub-currency-hint'),/报表币种 USD.*不更改预算或月费的金额与币种/);
  assert.equal(await page(q('[data-opt=currency-CNY]')+'.getAttribute("aria-describedby")'),await page(q('.hub-currency-hint')+'.id'));
  await click('[data-opt=currency-CNY]');
  assert.match(await text('.hub-currency-hint'),/报表币种 CNY.*不更改预算或月费的金额与币种/);
  assert.deepEqual(await kpis(),['1','12','0%','—']);
  assert.match(await text('.hub-budget'),/20\.0%.*\$20\.00/);
  assert.match(await text('.hub-sub-fee'),/0\.4 倍.*USD/);
  assert.equal((await status()).settings.budgetCurrency,'USD');
  assert.equal((await status()).settings.subFeeCurrency,'USD');
  assert.equal((await status()).settings.budgetAmount,'20');
  assert.equal((await status()).settings.subFee,'10');
  await click('[data-opt=currency-USD]');
  await report(16);
  assert.deepEqual(await kpis(),['1','12','0%','$16.00']);
  ok('identical KPI, budget and subscription amounts with zero, partial pricing and missing conversion');
  assert.equal(await text('.dg-budget-notice'),'');
  await report(20,1,1,7,true);
  assert.match(await text('.hub-budget'),/部分/);
  assert.match(await text('.dg-budget-notice'),/部分/);
  assert.equal(await page(q('.hub-budget')+'.dataset.tone'),'bad');
  assert.match(await text('.dg-budget-notice'),/预算上限 \$20/);
  const beforeBudget=await status();
  const budgetNavigation=await navigateReminder('.dg-budget-notice','.hub-home[aria-pressed=true]');
  assert.deepEqual(budgetNavigation.overview,beforeBudget.overview,'do not rescan a visible budget');
  assert(await visible('.hub-budget') && await focused('.panel'));
  ok('quota, turn and budget reminders only navigate without sending manual requests or changing settings');
  await click('.hub-settings');
  await click('.hub-home');
  await report(30);
  assert.equal(await text('.dg-budget-notice'),'');
  await click('[data-opt=currency-CNY]');
  await report(30);
  assert.equal(await text('.dg-budget-notice'),'','report unit never re-arms the same budget');
  await click('.hub-settings');
  await module('alerts');
  await confirmReset();
  assert(!(await status()).settings.budgetEnabled && !(await status()).settings.turnDoneAlert);
  await module('config');
  assert.match(await page(q('.pt-options')+'.innerText'),/不含用量和会话正文.*自定义词.*预算.*剪贴板/);
  assert.equal((await status()).settings.subFee,'10');
  await restoreSection('display',true);
  assert.equal((await status()).settings.subFee,'');
  await click('.hub-dismiss');
  ok('currency-aware amounts, threshold colors and one alert per cycle, missing costs, subscription reference and resets');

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
  const saved=widget.config;
  try{
    const jump=k=>'.pt-option-group:has('+ux(k)+') > .pt-agent-permission:not([hidden])';
    for(const lang of ['zh-CN','en']){
      const en=lang==='en',budget=jump('budgetEnabled');
      assert(await widget.remove());
      widget.config={...saved,privacy:{...saved.privacy,language:lang,history:!en,retention:en?'memory':'7'},
        settings:{...saved.settings,overviewPeriod:'7',budgetPeriod:'day',budgetEnabled:true,budgetAmount:'',
          turnDoneAlert:true,speed:true,localStats:true}};
      assert(await widget.mount());
      assert.equal((await status()).id,ids[0],lang);
      await push(main);
      await click.settings();
      await module('display');
      await click(jump('subFee'));
      assert(await focused(ux('budgetEnabled')));
      assert.match(await text('#pt-help-budgetEnabled'),en?/Enter a budget amount/:/待填写预算金额/);
      assert(!await page(q(budget)));
      await type('budgetAmount','120');
      await key('Enter',13);
      await module('common');
      await toggle('localStats');
      if(!en)assert(await visible('#pt-help-quotaHistory'));
      await toggle('speed');
      await module('alerts');
      assert.match(await text('#pt-help-budgetEnabled'),en?/Paused.*Overview is off/:/暂停.*概览未启用/);
      assert.match(await text('#pt-help-turnDoneAlert'),en?/Paused.*output speed/:/暂停.*输出速度/);
      assert((await status()).settings.turnDoneAlert);
      await click(jump('turnDoneAlert'));
      assert(await focused('[name=speed]') && !(await status()).settings.speed);
      await toggle('speed');
      await module('alerts');
      assert(!await visible('#pt-help-turnDoneAlert'));
      await click(budget);
      assert(await focused('[name=localStats]') && !(await status()).settings.localStats);
      await toggle('localStats');
      for(const [period,zh,english] of [['today','今天','Today'],['week','本周（周一起）','This week (from Monday)'],['month','本月','This month']]){
        await module('alerts');
        if(period!=='today'){await page(q(ux('budgetPeriod'))+'.focus()');await key('ArrowDown',40);}
        assert((await text('#pt-help-budgetEnabled')).includes(en?english:zh));
        await page(q(budget)+'.click()');
        const before=await status();
        assert(!before.overview && !before.privacy && !before.release);
        await click(budget);
        const after=await status();
        assert.equal(after.overview.period,period);
        assert.equal(after.overview.scope,en?'thread':'device');
        assert.equal(after.settings.overviewPeriod,'7');
        assert.equal(after.dirty,before.dirty);
        assert.deepEqual(after.settings,before.settings);
        await click('.hub-settings');
      }
      ok('alert dependencies, deliberate period jumps and unchanged consent and preferences · '+lang);
    }
  }finally{widget.config=saved;}
  await checkRequestHistory({widget,conn,page,click,ok,resize,root,q,main,ids,app,key,focused,text,visible,setId,push});
}

// Exercise the real thread projection and a fixed device sample through
// the same isolated renderer. No log files or system clipboard are used.
async function checkRequestHistory({widget,conn,page,click,ok,resize,root,q,main,ids,app,key,focused,text,visible,setId,push}) {
  const saved=widget.config,well=app+'.querySelector(".well")',side=app+'.querySelector("aside")';
  const style=await page('['+[well,app,side].map(el=>el+'.style.cssText').join(',')+']');
  const pulse=()=>widget.pulse();
  const value=s=>page(q(s)+'.value');
  const focus=s=>page(q(s)+'.focus()');
  const activate=async s=>{await focus(s);assert(await focused(s),s);await key('Enter',13);};
  const options=s=>page('[...'+q(s)+'.options].map(o=>o.value)');
  const rows=()=>page('[...'+root+'.querySelectorAll(".rq-row .rq-identity strong")].map(n=>n.textContent)');
  const report=(p,data)=>widget.requestReport(p.generation,p.epoch,p.requests.ticket,data);
  const busy=()=>page(q('.dg-requests')+'.ariaBusy');
  const search='input.rq-search[type=search]',role='select.rq-role',effort='select.rq-effort';
  const expanded='.rq-row[aria-expanded=true]',currency=code=>'.rq-currency [data-unit='+code+']';
  const input=async word=>{
    await click(search);
    await page(q(search)+'.select()');
    await conn.send('Input.insertText',{text:word});
    assert.equal(await value(search),word);
    assert(await focused(search));
  };
  const choose=async (s,name)=>{
    const choices=await options(s),index=choices.indexOf(name);
    assert(index>=0,s+' missing '+name);
    await focus(s);
    if(index===choices.length-1)await key('End',35);
    else {
      await key('Home',36);
      for(let i=0;i<index;i++)await key('ArrowDown',40);
    }
    assert.equal(await value(s),name);
  };
  const at='2026-06-20T16:00:00.000Z',stamp=i=>new Date(Date.parse(at)-i*60000).toISOString();
  const name=i=>'request-'+String(i).padStart(3,'0');
  const data={at,total:239,skipped:3,limited:true,pricing:{fx:7},rows:Array.from({length:201},(_,i)=>({
    at:stamp(i),model:name(i),configured:name(i),effort:i===2?'medium':'high',agent:i%2===1,
    input:10*(i+1),cached:i*5,output:11,reasoning:0,total:10*(i+1)+11,usd:i+1,
    server:i===199?'reply-omega':i===0?name(i):null,fingerprint:i%3===1?'fp_'+(0xabc000+i).toString(16):null
  }))};
  const {Ledger}=await import('../src/telemetry.mjs');
  const {recentRequests}=await import('../src/runner.mjs');
  const ledger=new Ledger(ids[0],{requests:true,localStats:true});
  const past=i=>new Date(Date.UTC(2020,0,1,0,i)).toISOString();
  ledger.ingest(JSON.stringify({timestamp:past(0),type:'session_meta',payload:{id:ids[0]}}));
  for(let i=0;i<18;i++){
    const usage={input_tokens:50,cached_input_tokens:10,output_tokens:2,total_tokens:52};
    ledger.ingest(JSON.stringify({timestamp:past(i+1),type:'token_usage_record',payload:{
      thread_id:ids[0],turn_id:'turn',response_id:'r'+i,model:name(i),usage,
      turn_token_usage:usage,thread_token_usage:usage}}));
  }
  ledger.view({});
  const parsed=recentRequests({scope:'thread'},ledger,{rates:{},threshold:100},true);
  assert.equal(parsed.rows.length,18);
  assert(parsed.rows.every(r=>!r.agent));
  async function checkAgentFilter() {
    assert(await page(q(role)+'.offsetHeight>=24 && !!'+q(role)+'.ariaLabel'));
    assert.deepEqual(await options(role),['','main','agent']);
    await page(q(role)+'.value="agent";'+q(role)+'.dispatchEvent(new Event("change",{bubbles:true}))');
    assert.equal(await value(role),'','a synthetic change cannot filter the snapshot');
    assert.match(await text('.rq-count'),/200 \/ 200/);
    await choose(role,'main');
    assert.match(await text('.rq-count'),/100 \/ 200/);
    assert.deepEqual(await rows(),Array.from({length:12},(_,i)=>name(i*2)));
    await choose(role,'agent');
    assert.match(await text('.rq-count'),/100 \/ 200/);
    assert.deepEqual(await rows(),Array.from({length:12},(_,i)=>name(i*2+1)));
    await click('.rq-refresh');
    const mainOnly=await pulse();
    assert.equal(mainOnly.requests.scope,'device');
    assert(await report(mainOnly,{...data,total:1,rows:[data.rows[0]]}));
    assert(!await visible(role) && await value(role)==='');
    assert.deepEqual(await rows(),[name(0)]);
    await click('.rq-refresh');
    assert(await report(await pulse(),data));
    assert(await visible(role));
    await choose(role,'agent');
    await click('.rq-thread');
    assert(await report(await pulse(),parsed));
    assert(!await visible(role) && await value(role)==='');
    assert.match(await text('.rq-count'),/18 \/ 18/);
    ok('request agent filter follows the current batch through refresh, source change and actual thread parsing');
  }
  const refresh=async data=>{
    await click('.rq-refresh');
    const p=await pulse();
    assert.equal(p.requests?.scope,'thread');
    assert(await report(p,data));
  };
  async function checkPages() {
    const before=await pulse();
    assert.equal(await busy(),'false');
    assert.deepEqual(await options('.rq-sort'),['time','cost','input','rate','output','total']);
    assert(!await visible('.rq-sort') && !await visible('.rq-direction'));
    assert(await visible('.rq-column[data-sort=rate]'));
    await click('.rq-row');
    assert.match(await text('.rq-detail'),/配置、请求与返回同名/);
    assert.doesNotMatch(await text('.rq-detail'),/本轮配置模型|请求模型|返回模型/);
    await click('.rq-row');
    assert.deepEqual(await options('.rq-size'),['12','25','50']);
    assert.equal(await value('.rq-sort'),'time');
    assert.equal(await value('.rq-size'),'12');
    assert.equal(await page(q('.rq-direction')+'.dataset.direction'),'desc');
    assert.match(await text('.rq-status'),/最近 200 条.*239 条.*跳过 3 项/);
    assert.match(await text('.rq-count'),/200 \/ 200/);
    assert.deepEqual(await rows(),data.rows.slice(0,12).map(r=>r.model));
    assert.equal(await page(q('.rq-row .rq-return')),null);
    const inputHeader='.rq-column[data-sort=input]',byTime='.rq-column[data-sort=time]';
    await page(q(inputHeader)+'.click()');
    assert.equal(await value('.rq-sort'),'time','synthetic sort is ignored');
    await click(inputHeader);
    assert.equal(await value('.rq-sort'),'input');
    assert.equal((await rows())[0],name(199));
    assert(await focused(inputHeader));
    await key('Enter',13);
    assert.equal((await rows())[0],name(0));
    assert.equal(await page(q(inputHeader)+'.dataset.direction'),'asc');
    await click(byTime);
    assert.deepEqual(await rows(),data.rows.slice(0,12).map(r=>r.model));
    await key('/',191);
    assert(await focused(search));
    await key('ArrowDown',40);
    assert(await focused('.rq-row'));
    await key('End',35);
    assert(await focused('.rq-row:last-child'));
    await key('Enter',13);
    assert(await page('(()=>{const box='+q('.rq-detail dd')+'.getBoundingClientRect();return box.top>='+
      q('.rq-head')+'.getBoundingClientRect().bottom-1 && box.bottom<='+q('.panel')+'.getBoundingClientRect().bottom+1})()'),
      'opening the last row brings its first detail value into view');
    await key('ArrowUp',38);
    assert.equal(await page(root+'.activeElement.querySelector("strong").textContent'),name(10));
    await key('Escape',27);
    assert.equal(await page(q('.rq-detail')),null);
    assert(await visible('.dg-requests'),'Escape dismisses the open detail even after the row focus moves');
    await focus('.rq-row:last-child');
    await key('ArrowUp',38);
    assert.equal(await page(root+'.activeElement.querySelector("strong").textContent'),name(10));
    await key('Enter',13);
    assert(await visible('.rq-detail'));
    await key('Escape',27);
    assert.equal(await page(q('.rq-detail')),null);
    assert(await visible('.dg-requests'));
    assert.equal(await page(root+'.activeElement.querySelector("strong").textContent'),name(10));
    await key('Home',36);
    assert(await focused('.rq-row'));
    await key('PageDown',34);
    assert(await focused('.rq-row'));
    assert.deepEqual(await rows(),data.rows.slice(12,24).map(r=>r.model));
    await key('PageUp',33);
    assert(await focused('.rq-row'));
    assert.deepEqual(await rows(),data.rows.slice(0,12).map(r=>r.model));
    assert(!(await pulse()).requests);
    ok('request headers and keyboard navigation sort and inspect the in-memory page without restarting the reader');
    await click('.rq-row');
    assert.match(await text('.rq-detail'),/配置、请求与返回同名request-000本轮推理档位high/);
    await choose('.rq-size','25');
    assert.equal(await text(expanded+' strong'),name(0));
    await choose('.rq-size','12');
    assert.equal(await text(expanded+' strong'),name(0));
    await click('.rq-row');
    assert.equal(await page('getComputedStyle('+q('.rq-head')+').position'),'sticky');
    await page(q('.rq-row:last-child')+'.scrollIntoView({block:"start"})');
    assert(await page('Math.abs('+q('.rq-head')+'.getBoundingClientRect().top-'+q('.hub-head')+'.getBoundingClientRect().bottom)<2'));
    await activate('.rq-next');
    assert(await focused('.rq-row'));
    assert.deepEqual(await rows(),data.rows.slice(12,24).map(r=>r.model));
    await input(name(200));
    assert.deepEqual(await rows(),[],'the 201st row is outside the approved snapshot');
    assert.match(await text('.rq-count'),/0 \/ 200/);
    for(const query of ['REQUEST-199','RePLy-OmEgA',data.rows[199].fingerprint.toUpperCase()]){
      await input(query);
      assert.deepEqual(await rows(),[name(199)],query);
    }
    await checkInputBoundary(page,q(search));
    await page(`window.searchKeys=[];window.searchGuard=new AbortController();
      for(const type of ['keydown','keyup'])document.addEventListener(type,e=>searchKeys.push(e.key),{signal:searchGuard.signal});`);
    await key('Escape',27);
    assert.deepEqual(await page('searchGuard.abort();delete window.searchGuard;searchKeys.splice(0)'),[]);
    await page('delete window.searchKeys');
    assert(await focused(search) && await visible(search));
    assert.equal(await value(search),'');
    assert.deepEqual(await rows(),data.rows.slice(0,12).map(r=>r.model));
    await input('request-');
    await choose(role,'agent');
    assert.match(await text('.rq-count'),/100 \/ 200/);
    await click('.rq-next');
    await choose('.rq-evidence','fingerprint');
    const matches=Array.from({length:34},(_,i)=>name(1+6*i));
    assert.match(await text('.rq-count'),/34 \/ 200/);
    assert.deepEqual(await rows(),matches.slice(0,12));
    await click('.rq-next');
    await click('.rq-column[data-sort=cost]');
    matches.reverse();
    assert.deepEqual(await rows(),matches.slice(0,12),'sort the whole filtered result before paging');
    await click('.rq-next');
    assert.deepEqual(await rows(),matches.slice(12,24));
    await choose('.rq-size','25');
    assert.deepEqual(await rows(),matches.slice(0,25));
    await click('.rq-next');
    assert.deepEqual(await rows(),matches.slice(25));
    assert(await page(q('.rq-next')+'.disabled'));
    await choose('.rq-size','50');
    assert.deepEqual(await rows(),matches);
    await click('.rq-clear');
    assert.equal(await value(search),'');
    assert.equal(await value(role),'');
    assert.equal(await value('.rq-evidence'),'');
    for(let i=0;i<4;i++){
      if(i)await click('.rq-next');
      assert.deepEqual(await rows(),Array.from({length:50},(_,j)=>name(199-50*i-j)));
    }
    assert(await page(q('.rq-next')+'.disabled'));
    await choose('.rq-size','12');
    await click('.rq-column[data-sort=time]');
    const after=await pulse();
    assert.deepEqual(after.settings,before.settings);
    assert.equal(after.dirty,before.dirty);
    assert(!after.requests,'filter, sort and paging do not re-read history');
    ok('requests limit, model, returned model and fingerprint search, agent and evidence intersection before 12/25/50 paging');
  }

  async function checkBreakdown() {
    // Twelve priced rows fill page one. Include a larger input on page two
    // so neither summing the page nor averaging individual rates can pass.
    const priced=Array.from({length:12},(_,i)=>({at:stamp(i),model:'standard',configured:i?'standard':'configured-only',
      effort:'high',input:10,cached:8,output:1,total:11,usd:1,
      cost:{inputUSD:.5,readUSD:.25,writeUSD:.15,outputUSD:.10}}));
    const records=[...priced,
      {at:stamp(12),model:'missing-rate',effort:'high',input:80,cached:4,output:2,total:82,cost:{missingRate:true}},
      {at:stamp(13),model:'missing-usage',effort:'medium',input:23,output:40,total:63,cost:{missingUsage:true}},
      {at:stamp(14),model:'free',input:1,cached:0,output:0,total:1,usd:0}];
    await refresh({at,total:records.length,pricing:{fx:7},rows:records});
    assert.deepEqual((await options(effort)).sort(),['','?','high','medium']);
    assert.match(await text('.rq-row .rq-identity'),/high/);
    assert.match(await text('.rq-summary'),/—/,'missing cache usage must not silently count as zero');
    assert.match(await text('#rq-price-hint'),/13\s*\/\s*15/);
    await input('CONFIGURED-ONLY');
    assert.deepEqual(await rows(),['standard']);
    await click('.rq-clear');
    await choose(effort,'high');
    assert.match(await text('.rq-count'),/13 \/ 15/);
    assert.equal((await rows()).length,12);
    const summary=await text('.rq-summary'),hint=await text('#rq-price-hint');
    assert.match(summary,/输入\s*200.*输出\s*14.*50\.0%/);
    assert.match(hint,/12\s*\/\s*13/);
    assert.match(hint,/\$12\.00/);
    await click('.rq-row');
    const detail=await text('.rq-detail');
    for(const part of [/普通输入\$0\.50/,/缓存读取\$0\.25/,/缓存写入\$0\.15/,/输出（含推理）\$0\.10/])
      assert.match(detail,part);
    await click('.rq-next');
    assert.deepEqual(await rows(),['missing-rate']);
    assert.equal(await text('.rq-summary'),summary);
    assert.equal(await text('#rq-price-hint'),hint);
    await choose('.rq-evidence','unpriced');
    assert.deepEqual(await rows(),['missing-rate']);
    assert.match(await text('#rq-price-hint'),/0\s*\/\s*1/);
    assert.doesNotMatch(await text('#rq-price-hint'),/[$¥]/);
    await click('.rq-row');
    assert.match(await text('.rq-detail'),/缺少模型单价/);
    await click('.rq-clear');
    await choose(effort,'medium');
    assert.deepEqual(await rows(),['missing-usage']);
    await click('.rq-row');
    assert.match(await text('.rq-detail'),/用量明细不完整/);
    await choose(effort,'?');
    assert.deepEqual(await rows(),['free']);
    assert.match(await text('#rq-price-hint'),/\$0\.00/);
    await click('.rq-clear');
    assert.equal(await value(effort),'');
    assert.equal(await value('.rq-evidence'),'');
    assert(!(await pulse()).requests);
    ok('request effort, configuration search and itemized pricing use every matching row and distinguish unpriced from zero');
  }

  async function checkSort() {
    // Equal timestamps, rates and costs are deliberately out of model order.
    const models=['delta','alpha','beta','gamma','epsilon'];
    const sample=[[3,8,4,0,3],[1,16,4,1,1],[3,8,4,null,8],[2,0,0,0,3],[1,16,0,.75,2]];
    await refresh({at,total:5,pricing:{fx:7},rows:sample.map(([minute,input,cached,usd,output],i)=>({
      at:stamp(minute),model:models[i],input,cached,output,total:input+output,usd
    }))});
    await click('.rq-row');
    const selectedModel=await text(expanded+' strong');
    for(const [field,desc,asc] of [
      ['time',[1,4,3,0,2],[0,2,3,1,4]],['cost',[1,4,0,3,2],[0,3,4,1,2]],
      ['input',[1,4,0,2,3],[3,0,2,1,4]],['rate',[0,2,1,4,3],[4,1,0,2,3]],
      ['output',[2,0,3,4,1],[1,4,0,3,2]],['total',[4,1,2,0,3],[3,0,2,1,4]]
    ]){
      const selected='.rq-column[data-sort='+field+']';
      if(await value('.rq-sort')!==field)await activate(selected);
      assert.equal(await page(q(selected)+'.dataset.direction'),'desc');
      assert.deepEqual(await rows(),desc.map(i=>models[i]),field+' descending');
      await activate(selected);
      assert.equal(await page(q('.rq-direction')+'.dataset.direction'),'asc');
      assert.deepEqual(await rows(),asc.map(i=>models[i]),field+' ascending');
      await click(selected);
      assert.deepEqual(await rows(),desc.map(i=>models[i]),field+' descending again');
      assert.equal(await text(expanded+' strong'),selectedModel,field+' keeps the same open record on this page');
    }
    await click(expanded);
    await click('.rq-column[data-sort=rate]');
    assert(await focused('.rq-column[data-sort=rate]'));
    await resize(530,850);
    await pulse();
    assert(await visible('.rq-sort') && await focused('.rq-sort'),'narrow keeps column focus');
    assert.equal(await value('.rq-sort'),'rate');
    await resize(1180,850);
    await pulse();
    assert(await focused('.rq-column[data-sort=rate]'),'wide keeps column focus');
    await click('.rq-column[data-sort=time]');
    ok('request sort is stable in both directions with genuine zero before unavailable cost and zero-denominator hit rates');
  }

  const share={at:stamp(1),model:'example-pro',configured:'example-base',server:'example-return',effort:'high',
    input:8,cached:0,output:3,reasoning:0,total:11,usd:.121};
  const privateRow={...share,fingerprint:'fp_cafebabe',routeIndex:0,internalIndex:17,path:'/private/example',
    cost:{inputUSD:.121,readUSD:0,writeUSD:0,outputUSD:0},
    account:'hidden-account',turnId:'turn-example',threadId:ids[0],body:'PRIVATE_BODY',apiKey:'PRIVATE_KEY'};
  const other={at:stamp(2),model:'other',input:1,output:0,total:1,usd:0};
  const sample={at,pricing:{fx:7},total:2,rows:[privateRow,other]};
  const copied=()=>widget.evaluate('requestProbe.writes');
  const feedback='.rq-copy-status[role=status]',manual='textarea.rq-manual';
  async function checkRefresh() {
    await page("window.dispatchEvent(new MessageEvent('message',{origin:location.origin,source:window,data:"+
      JSON.stringify({type:'mcp-notification',method:'model/rerouted',hostId:'local',
        params:{threadId:ids[0],turnId:'turn-example',fromModel:'example-base',toModel:'demo-route'}})+"}))");
    await refresh(sample);
    await activate('.rq-row');
    assert.match(await text('.rq-detail'),/fp_cafebabe.*example-base → demo-route/);
    await activate('.rq-refresh');
    const pending=await pulse();
    assert.equal(await busy(),'true');
    assert.match(await text('.rq-status'),/正在读取请求记录.*正在显示上次结果/);
    assert(await visible('.rq-detail'));
    for(const s of ['.rq-copy','.rq-refresh',currency('CNY'),currency('USD')])assert(await page(q(s)+'.disabled'),s);
    await page(q('.rq-copy')+'.click()');
    assert.deepEqual(await copied(),[]);
    await focus(expanded);
    const newer={...sample,total:3,rows:[{...other,model:'newer',at},...sample.rows]};
    assert(await report(pending,newer));
    assert.equal(await busy(),'false');
    assert(await focused(expanded));
    assert.equal(await text(expanded+' strong'),share.model);
    assert.deepEqual(await rows(),['newer',share.model,other.model]);
    assert(!await report(pending,sample));
    const inserted=Array.from({length:12},(_,i)=>({...other,model:name(i),at:stamp(-i)}));
    await click('.rq-refresh');
    await focus(expanded);
    assert(await report(await pulse(),{...sample,total:14,rows:[...inserted,...sample.rows]}));
    assert.deepEqual(await rows(),[share.model,other.model]);
    assert(await focused(expanded) && await page(q('.rq-next')+'.disabled'));
    await refresh(newer);
    await activate('.rq-refresh');
    assert(await report(await pulse(),{error:true,rows:[]}));
    assert.match(await text('.rq-status'),/无法读取请求记录.*正在显示上次结果/);
    assert.equal(await busy(),'false');
    assert(await focused('.rq-refresh'));
    assert.deepEqual(await rows(),['newer',share.model,other.model]);
    assert.equal(await text(expanded+' strong'),share.model);
    await refresh({...sample,rows:[privateRow,privateRow]});
    assert.equal(await page(q('.rq-detail')),null,'identical rows cannot recover a unique selection');
    await refresh(sample);
    assert.doesNotMatch(await text('.rq-status'),/无法读取请求记录|正在显示上次结果/);
    await activate('.rq-row');
    await push(main);
    assert(!(await pulse()).requests);
    assert(await focused(expanded));
    ok('same-scope refresh keeps rows, restores focus and unique details after insertion, marks failure and discards ambiguous selections');
  }

  async function checkCopy() {
    assert.match(await text('#rq-price-hint'),/API 估算/);
    await activate('.rq-toolbar .pt-info');
    assert.match(await text('.dg-requests > .pt-info-note'),/不更改预算或月费的金额与币种/);
    await key('Escape',27);
    assert(await focused('.rq-toolbar .pt-info'));
    assert.match(await text('#rq-copy-hint'),/单条统计.*UTC.*USD.*剪贴板/);
    const initial=await pulse();
    for(const s of ['.rq-copy',currency('CNY'),'.rq-direction','.rq-device','.rq-refresh',role])
      await page(q(s)+'.click()');
    assert.deepEqual(await copied(),[]);
    assert.equal(await text(feedback),'');
    assert.deepEqual((await pulse()).settings,initial.settings);
    assert(!(await pulse()).requests);
    assert.equal(await value(role),'');
    assert.equal(await page(q('.rq-direction')+'.dataset.direction'),'desc');
    await activate('.rq-copy');
    assert.equal(await text(feedback),'已复制');
    assert.deepEqual((await copied()).map(s=>JSON.parse(s)),[share]);
    assert.equal(await text(expanded+' .rq-cost'),'$0.12');
    await click(currency('CNY'));
    assert.equal(await text(expanded+' .rq-cost'),'¥0.85');
    const changed=await pulse();
    assert.deepEqual(changed.settings,{...initial.settings,currency:'CNY'});
    assert.deepEqual([changed.settings.budgetAmount,changed.settings.subFee],['20','10']);
    assert(!changed.requests);
    await refresh({...sample,pricing:{}});
    assert.match(await text('#rq-price-hint'),/暂无可用汇率/);
    assert.equal(await page(q('.rq-cost')),null);
    await click('.rq-copy');
    const {usd,...withoutPrice}=share;
    assert.deepEqual(JSON.parse((await copied())[1]),withoutPrice);
    await activate(currency('USD'));
    assert.deepEqual((await pulse()).settings,initial.settings);
    const bare={at,model:'sparse',input:1,output:0,total:1};
    await refresh({at,total:2,rows:[{...bare,server:'sk-hidden',configured:'/private/model',effort:ids[0],
      cached:2,reasoning:1,usd:-1,agent:false},other]});
    await click('.rq-row');
    await click('.rq-copy');
    assert.deepEqual(JSON.parse((await copied())[2]),bare);
    await click('.rq-row:last-child');
    await widget.evaluate("requestProbe.mode='deny'");
    await click('.rq-copy');
    assert.equal(await text(feedback),'请按 Ctrl+C 复制');
    assert(await visible(manual) && await focused(manual));
    assert.deepEqual(JSON.parse(await value(manual)),other);
    assert(await page('((f)=>f.readOnly && f.selectionStart===0 && f.selectionEnd===f.value.length)('+q(manual)+')'));
    assert.deepEqual((await copied()).map(s=>JSON.parse(s)),[share,withoutPrice,bare,other]);
    ok('trusted single-request JSON copies visible fields only, preserves zero, omits absent prices and provides selected manual fallback');
    ok('request currency warning, missing rate and unchanged nonzero budget and subscription');
  }

  async function checkSource() {
    await widget.evaluate("requestProbe.mode='wait'");
    await click('.rq-copy');
    assert(await page(q('.rq-copy')+'.disabled'));
    assert.equal((await copied()).length,5);
    await click('.rq-device');
    const device=await pulse();
    assert.equal(device.requests?.scope,'device');
    assert.equal(await busy(),'true');
    assert.equal(await page(q('.rq-row,.rq-detail,.rq-copy,.rq-manual')),null);
    assert.doesNotMatch(await text('.dg-requests'),/sparse|demo-route|fp_cafebabe|example-pro/);
    assert(await report(device,data));
    await click('.rq-row');
    assert(await widget.evaluate('(requestProbe.reject(Error("DELAYED")),true)'));
    assert.equal(await text(feedback),'');
    assert.equal(await page(q(manual)),null);
    assert.equal(await text(expanded+' strong'),name(0));
    await input(name(1));
    await click('.rq-row');
    await click('.rq-refresh');
    const stale=await pulse();
    assert.equal(stale.requests?.scope,'device');
    await click('.rq-thread');
    const current=await pulse();
    assert.equal(current.requests?.scope,'thread');
    assert.equal(await busy(),'true');
    assert.equal(await value(search),'');
    assert.equal(await page(q('.rq-row,.rq-detail')),null);
    assert.doesNotMatch(await text('.dg-requests'),/request-001|最近 200 条/);
    assert(!await report(stale,data));
    assert.deepEqual((await pulse()).requests,current.requests);
    assert(await report(current,sample));
    assert.deepEqual(await rows(),[share.model,other.model]);
    assert(!await report(stale,data));
    ok('request source changes immediately clear old rows, pending clipboard failures and stale read tickets');
  }

  async function checkInvalidation() {
    for(const action of ['clear','save']){
      await click('.rq-device');
      assert(await report(await pulse(),data));
      await choose(role,'agent');
      assert.equal(await value(role),'agent');
      await click('.rq-row');
      await click('.rq-refresh');
      const stale=await pulse();
      assert.equal(stale.requests?.scope,'device');
      await click('.hub-settings');
      assert.equal(await page(q('.rq-row,.rq-detail,.rq-copy')),null);
      await click('[data-module=privacy]');
      if(action==='save')await click('.dg-p-history');
      await click(action==='save'?'.dg-p-apply':'.dg-p-clear');
      const {privacy,generation}=await pulse();
      assert.equal(privacy?.action,action);
      const policy=action==='save'?{...privacy.value,reviewed:true}:optedIn;
      assert.equal(policy.history,action==='clear');
      assert(await widget.privacyReport(policy,generation,privacy.ticket,action==='save'?'saved':'cleared'));
      assert((await pulse()).epoch>stale.epoch);
      assert(!await report(stale,sample));
      await click('.hub-requests');
      const next=await pulse();
      assert.equal(next.requests?.scope,'thread');
      assert.deepEqual(next.requests.turns,[]);
      assert.equal(await page(q('.rq-device')+'.disabled'),action==='save');
      assert.equal(await page(q('.rq-row,.rq-detail')),null);
      assert(!await report(stale,sample));
      assert(await report(next,sample));
      assert(!await visible(role) && await value(role)==='');
    }
    await click('.rq-row');
    await click('.rq-refresh');
    const old=await pulse();
    await page('window.priorRequests='+q('.dg-requests'));
    await setId(ids[1]);
    assert.equal((await pulse()).id,ids[1]);
    assert.equal(await page(q('.rq-row,.rq-detail,.rq-copy')),null);
    assert.equal(await page(q('.dg-requests')),null);
    assert.doesNotMatch(await page('window.priorRequests.textContent'),/example-pro|fp_cafebabe|demo-route/);
    await page('delete window.priorRequests');
    await setId(ids[0]);
    assert.equal((await pulse()).id,ids[0]);
    assert(!await report(old,sample));
    assert(!(await pulse()).requests);
    ok('cache clear, history revocation and thread recycling discard request rows, route notices and stale replies');
  }

  const mountVariant=variantMount(widget);
  async function mount(language,dark) {
    // A hot mount intentionally keeps the old user's preferences. Start each
    // independent fixture without inheriting the preceding currency or accent.
    assert(await widget.remove());
    await page(well+'.style.cssText="zoom:1;color:'+(dark?'#ededed':'#23252b')+'"');
    await resize(1180,850);
    widget.config={...saved,privacy:{...optedIn,language},settings:{...saved.settings,
      accentTheme:dark?'violet':'blue',currency:'USD',budgetEnabled:true,budgetAmount:'20',subFee:'10'}};
    assert(await mountVariant());
    await push(main);
    await click.openHub();
    await click('.hub-requests');
    const p=await click.feature(widget,'request-history');
    assert.equal(p.requests?.scope,'thread');
    assert.deepEqual([p.settings.currency,p.settings.budgetAmount,p.settings.subFee,p.settings.accentTheme],
      ['USD','20','10',dark?'violet':'blue']);
    assert.equal(await busy(),'true');
    assert(await report(p,parsed));
    assert.match(await text('.rq-count'),language==='en'?/Matched 18 of 18/:/18 \/ 18/);
    assert(!await visible(role));
    await click('.rq-device');
    const device=await pulse();
    assert.equal(device.requests.scope,'device');
    // Exercise the UI contract with already-projected, anonymous usage only.
    const legacy={at,rows:[],total:0,legacyCount:7};
    assert(await widget.evaluate('globalThis.__codexPowertoolsStage1.requestReport('+
      [device.generation,device.epoch,device.requests.ticket,JSON.stringify(legacy)].join(',')+')'));
    assert.match(await text('.rq-status'),language==='en'?/device scan.*7 older subagent.*lack response IDs/:/本机扫描.*7 条旧版子智能体.*缺少响应 ID/);
    assert.equal(await page(q('.rq-row,.rq-detail,.rq-copy')),null);
    await click('.rq-refresh');
    assert(await report(await pulse(),data));
    assert.doesNotMatch(await text('.rq-status'),/older subagent|旧版子智能体/);
    assert(await visible(role));
  }

  async function checkLayout(language,dark) {
    await click('.rq-column[data-sort=cost]');
    await click('.rq-row');
    assert.equal(await text(expanded+' strong'),name(199));
    assert.equal(await text(expanded+' .rq-return'),'↳ reply-omega');
    const nodes=['.panel','.dg-request-panel','.dg-requests','.rq-toolbar','.rq-filters','.rq-price','.rq-find',
      '.rq-order','.rq-summary','.rq-list','.rq-row','.rq-detail','.rq-share','.rq-pager'];
    const controls=[search,role,effort,'.rq-model','.rq-evidence','.rq-size',
      '.rq-next','.rq-copy',currency('CNY'),currency('USD'),'#rq-copy-hint','#rq-price-hint'];
    for(const [width,dpr=1,zoom=1] of [[1180],[640],[620],[443,2,1.1],[400,1.5,1.25],[375],[355],[340],[320]]){
      await page(well+'.style.zoom='+zoom);
      await resize(width,850,dpr);
      await pulse();
      const more='.rq-more',compact=await visible(more);
      if(width>=1180)assert(!compact,'wide windows expose filters inline');
      if(width<=443)assert(compact,'small windows have one filter disclosure');
      if(compact){
        assert.equal(await page(q(more)+'.ariaExpanded'),'false');
        for(const s of [role,effort,'.rq-model','.rq-evidence'])assert(!await visible(s),s+' initially collapsed');
        await page(q(more)+'.click()');
        assert.equal(await page(q(more)+'.ariaExpanded'),'false','synthetic click cannot reopen the disclosure');
        await click(more);
        assert.equal(await page(q(more)+'.ariaExpanded'),'true');
      }
      const sample=await page(`(()=>{
        const r=${root}, panel=r.querySelector('.panel'),list=r.querySelector('.dg-requests');
        const nodes=${JSON.stringify(nodes)}.map(s=>r.querySelector(s)),controls=${JSON.stringify(controls)}.map(s=>r.querySelector(s));
        if(${compact})controls.push(r.querySelector('.rq-more'));
        const visible=n=>n?.checkVisibility({opacityProperty:true,visibilityProperty:true});
        const head=visible(r.querySelector('.rq-head'));
        const narrow=['.rq-sort','.rq-direction'].map(s=>r.querySelector(s));
        if(head)controls.push(...r.querySelectorAll('.rq-column'));
        else controls.push(...narrow);
        const mismatch=narrow.some(n=>visible(n)===head);
        const bounds=panel.getBoundingClientRect();
        const fits=n=>{
          if(!visible(n))return false;
          const b=n.getBoundingClientRect();
          return b.width>0 && b.left>=bounds.left-1 && b.right<=bounds.right+1 && n.scrollWidth<=n.clientWidth+1;
        };
        const attrs=['title','aria-label','placeholder','aria-description','aria-valuetext','data-help','data-label'];
        return {mismatch,viewport:innerWidth,dpr:devicePixelRatio,zoom:panel.currentCSSZoom,dark:panel.classList.contains('dark'),
          accent:r.host.dataset.accent,page:document.documentElement.scrollWidth-document.documentElement.clientWidth,
          panel:parseFloat(getComputedStyle(panel).fontSize),failed:[...nodes,...controls].filter(n=>!fits(n) ||
            parseFloat(getComputedStyle(n).fontSize)<12).map(n=>[n?.className,n?.dataset.sort,n?.scrollWidth,n?.clientWidth]),
          chinese:/[\u3400-\u9fff]/.test(list.innerText+[...list.querySelectorAll('*')].filter(visible)
            .flatMap(n=>attrs.map(a=>n.getAttribute(a))).join(''))};
      })()`);
      const label=[language,width,zoom,JSON.stringify(sample)].join(' ');
      assert.equal(sample.mismatch,false,label);
      assert.deepEqual([sample.viewport,sample.dpr,sample.dark,sample.accent],[width,dpr,dark,dark?'violet':'blue'],label);
      assert(sample.panel>=14 && sample.page<=1 && Math.abs(sample.zoom-zoom)<.001,label);
      assert.deepEqual(sample.failed,[],label);
      assert.equal(sample.chinese,language==='zh-CN',label);
      if(compact){
        await click(more);
        assert.equal(await page(q(more)+'.ariaExpanded'),'false');
        assert(await visible(search) && await visible('.rq-detail'),'closing filters keeps search and expanded rows available');
      }
    }
    await choose('.rq-sort','cost');
    await activate('.rq-direction');
    assert.equal(await page(q('.rq-direction')+'.dataset.direction'),'asc');
    await click('.rq-direction');
    assert.equal(await page(q('.rq-direction')+'.dataset.direction'),'desc');
    if(!await page(q('.rq-copy')))await click('.rq-row');
    await click('.rq-copy');
    assert.equal(await text(feedback),language==='en'?'Copied':'已复制');
    const copiedRow=JSON.parse((await copied()).at(-1));
    assert.equal(copiedRow.model,name(199));
    assert.equal(copiedRow.agent,true);
    const {fingerprint,...publicFields}=data.rows[199];
    assert(fingerprint && !Object.hasOwn(copiedRow,'fingerprint'));
    assert.deepEqual(copiedRow,publicFields);
    await click('.rq-next');
    assert(await focused('.rq-row'));
    assert.equal((await rows())[0],name(187));
    await activate('.rq-prev');
    assert.equal((await rows())[0],name(199));
    ok('request controls and detail fit 320–1180px including zoom, with keyboard paging and narrow copy · '+language+' '+(dark?'dark':'light'));
  }

  try {
    assert(await widget.evaluate(`(()=>{
      globalThis.requestProbe={saved:Object.getOwnPropertyDescriptor(navigator,'clipboard'),writes:[],mode:'allow'};
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{
        requestProbe.writes.push(text);
        if(requestProbe.mode==='deny')throw Error('DENIED');
        if(requestProbe.mode==='wait')return new Promise((resolve,reject)=>{requestProbe.reject=reject;});
      }}});
      return true;
    })()`));
    await page(app+'.style.setProperty("--rail","0px");'+side+'.style.visibility="hidden"');
    await mount('zh-CN',false);
    await checkPages();
    await checkAgentFilter();
    await checkBreakdown();
    await checkSort();
    await checkRefresh();
    await checkCopy();
    await checkSource();
    await checkInvalidation();
    await widget.evaluate("requestProbe.mode='allow'");
    for(const language of ['zh-CN','en'])for(const dark of [false,true]){
      await mount(language,dark);
      await checkLayout(language,dark);
    }
  } finally {
    await widget.evaluate(`(()=>{
      if(!globalThis.requestProbe)return;
      if(requestProbe.saved)Object.defineProperty(navigator,'clipboard',requestProbe.saved);
      else delete navigator.clipboard;
      delete globalThis.requestProbe;
    })()`);
    widget.config=saved;
    await setId(ids[0]);
    for(const [i,node] of [well,app,side].entries())await page(node+'.style.cssText='+JSON.stringify(style[i]));
    await resize(650,580,2);
  }
}
