import assert from 'node:assert/strict';
import {delay,readAssets} from '../src/bridge.mjs';

// Only the dedicated chrome fixture, synthetic thread IDs and fabricated DTOs.
export async function checkCompaction({widget,conn,page,click,ok,resize,snap,root,q,main,ids,app,move,measure,checkRows}) {
  const [a,b]=ids;
  const state=()=>widget.pulse();
  // The shipping update schedules the composer resize in requestAnimationFrame.
  // Hit-test only after the next painted layout, never click a hidden element.
  const paint=()=>conn.send('Runtime.evaluate',{expression:
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',awaitPromise:true});
  const setId=id=>page(app+'.querySelector(".well").dataset.aboveComposerConversationId='+JSON.stringify(id));
  const text=selector=>page(q(selector)+'.textContent');
  const focused=selector=>page(root+'.activeElement==='+q(selector));
  const visible=selector=>page('!!'+q(selector)+'?.checkVisibility()');
  const expand=async()=>{
    if (!await visible('.compaction-details')) await click('.pt-compact-pill');
    await paint();
    assert(await visible('.compaction-details'));
  };
  const toggle=name=>click('[name="'+name+'"]');
  const key=async (key,code)=>{
    for (const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',{type,key,code:key===' '?'Space':key,windowsVirtualKeyCode:code,
      ...(type==='keyDown' && key==='Enter'?{text:'\r'}:{})});
  };
  const fit=()=>page('(()=>{const p='+q('.panel')+',r=p.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight && p.scrollWidth<=p.clientWidth})()');
  const end=Date.parse(main.asOf);
  const events=[-35000,8400,null,0,-42800,-22150,-36800,-54000].map((delta,i)=>{
    const at=offset=>new Date(end-(7-i)*750000+offset).toISOString();
    const report=(tokens,offset)=>({at:at(offset),tokens,capacity:100000,quality:i===1?'last-only':'paired'});
    const tokens=i===1?86500:96000;
    return {at:at(-4000),intervalMs:i?750000:null,kind:i===0?'manual':i===1?'auto':'unknown',
      before:report(tokens,-8000),after:delta==null?null:report(tokens+delta,0),
      delta,reason:delta==null?'missing-after':null};
  });
  events.at(-1).warn70=3;
  const fixture=(percent=42,history=events)=>({...main,model:'gpt-fixture',
    context:percent==null?null:{...main.context,percent,tokens:percent*1000},
    compaction:{count:history.length,markers:2*history.length+1,uncertain:history.length+1,ignored:0,events:history,percent,
      ...Object.fromEntries(['manual','auto','unknown'].map(k=>[k,history.filter(e=>e.kind===k).length]))}});
  const push=async (...args)=>{
    const p=await state();
    assert(await widget.update(p.id,fixture(...args),p.settings,p.epoch));
    await paint();
  };
  await page(app+'.querySelector(".threads").scrollTop=0');
  await page(app+'.querySelector(".well").style.zoom="1.1"');
  await resize(1160,840,2);
  await push();
  await delay(90);
  const layout=await measure();
  checkRows(layout);
  assert.deepEqual(layout.hits,[true,true,true]);
  assert(Math.abs(layout.diameter-30.8)<.1 && layout.clear);
  assert(await page('[...'+app+'.querySelectorAll(".controls button")].every(b=>{const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))})'));
  await click('.entry');
  await paint();
  assert.equal(await page(q('.compaction-tab')),null);
  assert(!await visible('.compaction-details'));
  assert.match(await text('.pt-compact-pill'),/压缩\s*8/);
  assert(await visible('.pt-ctx-pop .pt-pop-sub'));
  assert.match(await text('.pt-ctx-pop .pt-pop-sub'),/gpt-fixture.*max/);
  await expand();
  assert(await visible('.compaction-details') && await fit());
  for (const selector of ['.limits','.speed-details','.pt-ctx-hero','.pt-step-cache','.compaction-help']) {
    assert(!await visible(selector),selector);
  }
  assert.equal(await page(q('.pt-compact-pill')+'.getAttribute("aria-selected")'),'true');
  await page(q('.pt-compact-pill')+'.focus()');
  await key('ArrowLeft',37);
  assert(await focused('.pt-ctx-tabs [data-tab=parts]') && await visible('.compaction-details'));
  await key(' ',32);
  assert(await focused('.pt-ctx-main') && await visible('.pt-ctx-viz'));
  await expand();
  assert.doesNotMatch(await page(q('.compaction-details')+'.innerText'),/原始标志|未确认|忽略|前后上报已配对|距上次/);
  assert.match(await page(q('.compaction-details')+'.innerText'),/压缩前后变化/);
  assert.match(await page(q('.pt-compaction-audit')+'.title'),/已确认 8 次[\s\S]*原始标志 17 条.*未确认 9 条/);
  await click('.pt-compaction-audit');
  assert(await visible('.compaction-help'));
  assert.match(await text('.compaction-help'),/原始标志 17 条.*未确认 9 条/);
  await click('.pt-compaction-audit');
  assert(!await visible('.compaction-help'));
  const audit=q('.pt-compaction-audit');
  const checkHelp=async(open,name='采样说明')=>{
    const data=await page(`(()=>{
      const root=${root}, b=${audit}, note=root.querySelector('.compaction-help');
      return [b.type,b.getAttribute('aria-label'),b.getAttribute('aria-expanded'),b.getAttribute('aria-controls')===note.id,
        !!note.id && [...root.querySelectorAll('[id]')].filter(n=>n.id===note.id).length===1,
        !b.parentElement.closest('button,label,[role=button]'),note.checkVisibility(),b.getAttribute('aria-describedby')===note.id,
        parseFloat(getComputedStyle(note).fontSize)>=12];
    })()`);
    assert.deepEqual(data,['button',name,String(open),true,true,true,open,open,true]);
    assert(await fit());
  };
  const beforeHelp=await state();
  await page(audit+'.click()');
  await checkHelp(false);
  await page(audit+'.focus()');
  await key(' ',32);
  assert(await visible('.compaction-help'));
  await key('Escape',27);
  assert(await visible('.panel') && await focused('.pt-compaction-audit'),'Escape closes sampling details before the panel');
  await checkHelp(false);
  await key('Enter',13);
  await checkHelp(true);
  assert.match(await text('.compaction-help'),/变化量为后值减前值，可能包含新增输入。缺测显示为 —。/);
  await push(43,events.slice(0,7));
  assert(await focused('.pt-compaction-audit'));
  await checkHelp(true);
  assert.match(await text('.compaction-help'),/已确认 7 次[\s\S]*原始标志 15 条.*未确认 8 条/);
  await key('Tab',9);
  assert(await focused('.compaction-graph [aria-current=true][aria-pressed=false]'));
  await push();
  assert(await focused('.compaction-graph [aria-current=true][aria-pressed=false]'));
  await checkHelp(true);
  await key('Escape',27);
  assert(await visible('.panel') && await focused('.pt-compaction-audit'));
  await checkHelp(false);
  await key(' ',32);
  await checkHelp(true);
  await key(' ',32);
  await checkHelp(false);
  assert(await focused('.pt-compaction-audit'));
  assert.equal((await state()).dirty,beforeHelp.dirty);
  ok('trusted Enter/Space toggle inline sampling details, updates preserve expansion and focus, Escape restores the trigger first');
  assert.match(await text('.compaction-info'),/第 8 次.*方式未知.*9\.60万.*4\.20万.*净减少5\.40万-56\.3%/);
  await click('.pt-compaction-audit');
  assert.match(await text('.compaction-help'),/压缩前 .*\d\d:\d\d:\d\d.*压缩后 .*\d\d:\d\d:\d\d.*距上次 12 分 30 秒/);
  assert.match(await text('.compaction-help'),/手动 1 · 自动 1 · 方式未知 6/);
  assert.match(await text('.compaction-help'),/净减少占窗口 54%.*压缩后第 3 次响应达到 70% 预警/);
  await click('.pt-compaction-audit');
  assert.match(await page(q('.compaction-samples div')+'.title'),/96,000 Token.*100,000 Token/);
  assert.equal(await page(q('.compaction-samples .freed')+'.title'),'-54,000 Token');
  assert.match(await text('.compaction-axis'),/#1#8/);
  assert.equal(await page(root+'.querySelectorAll(".compaction-graph button").length'),8);
  assert.deepEqual(await page('[...'+root+'.querySelectorAll(".compaction-graph polyline")].map(p=>p.points.numberOfItems)'),[2,5]);
  assert.equal(await page(root+'.querySelectorAll(".compaction-graph .gap i").length'),0);
  assert.equal(await page(root+'.querySelectorAll(".compaction-graph path").length'),3);
  assert.equal(await page('getComputedStyle('+q('.compaction-graph')+').backgroundImage'),'none');
  assert.deepEqual(await page('[...'+root+'.querySelectorAll(".compaction-tick")].map(t=>t.textContent)'),['−5.40万','+8,400']);
  await push(42,events.slice(0,3));
  assert.equal(await page(root+'.querySelectorAll(".compaction-graph rect").length'),2);
  assert(await page('getComputedStyle('+q('.compaction-graph rect.gained')+').fill!==getComputedStyle('+q('.compaction-graph rect.freed')+').fill'));
  await push();
  ok('compaction tab at 110% and 2x keeps the model visible and distinguishes net change, sampling details and missing data');

  const dot=i=>'.compaction-graph button:nth-of-type('+i+')';
  await page(q(dot(2))+".scrollIntoView({block:'center'})");
  await paint();
  const hoverSecond=async()=>move(await page('(()=>{const r='+q(dot(2))+'.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()'));
  await hoverSecond();
  assert.match(await text('.compaction-info'),/自动.*净增\+8,400.*可能含新增输入.*仅最近响应相符/);
  assert(await visible(dot(8)+'[aria-current=true][aria-pressed=false]'));
  assert(!await visible('.compaction-pin'));
  await page(q(dot(2))+'.click()');
  assert(!await visible('.compaction-pin'));
  await click(dot(2));
  await move({x:8,y:8});
  assert.match(await text('.compaction-info'),/第 2 次/);
  assert.equal(await page(q(dot(2))+'.getAttribute("aria-pressed")'),'true');
  assert(await visible('.compaction-pin'));
  assert.match(await text('.compaction-pin'),/已固定 #2.*回到最新/);
  await click(dot(3));
  assert.match(await text('.compaction-info'),/变化量—.*缺少可靠的压缩后/);
  await hoverSecond();
  assert.match(await text('.compaction-info'),/第 2 次/);
  await move({x:8,y:8});
  assert.match(await text('.compaction-info'),/第 3 次/);
  await key('ArrowRight',39);
  assert.match(await text('.compaction-info'),/第 4 次.*无变化0/);
  assert(await visible(dot(3)+'[aria-pressed=true]'));
  assert(await visible(dot(4)+'[aria-pressed=false]'));
  await key('Enter',13);
  assert(await visible(dot(4)+'[aria-pressed=true]'));
  await push(44);
  assert.match(await page(root+'.activeElement.getAttribute("aria-label")'),/第 4 次/);
  // A new report must neither dislodge a pinned historical event nor lose keyboard focus.
  await push(44,[...events,{...events.at(-1),at:main.asOf}]);
  assert.match(await text('.compaction-info'),/第 4 次/);
  for (const [name,code,i] of [['ArrowLeft',37,3],['Home',36,1],['ArrowLeft',37,1],['End',35,9],['ArrowRight',39,9]]) {
    await key(name,code);
    assert(await page(root+'.activeElement==='+q(dot(i))),name);
    assert(await visible(dot(4)+'[aria-pressed=true]'));
    assert(await visible(dot(i)+'[tabindex="0"][aria-pressed=false]'));
    assert.match(await text('.compaction-info'),new RegExp('第 '+i+' 次'));
  }
  await key('Tab',9);
  assert(await focused('.compaction-pin button'));
  assert.match(await text('.compaction-info'),/第 4 次/);
  await key('Enter',13);
  assert(await focused(dot(9)+'[aria-current=true]'));
  assert(!await visible('.compaction-pin'));
  await click(dot(2));
  await click(dot(2));
  assert(await focused(dot(9)+'[aria-current=true]'));
  assert(!await visible('.compaction-pin'));
  await key('Home',36);
  await key('Enter',13);
  assert(await visible(dot(1)+'[aria-pressed=true]'));
  await key('Enter',13);
  assert(await focused(dot(9)+'[aria-current=true]'));
  assert(!await visible('.compaction-pin'));
  await click(dot(1));
  assert.match(await text('.compaction-info'),/手动.*净减少3\.50万.*可能含新增输入/);
  assert.doesNotMatch(await text('.compaction-info'),/距上次 —|前后上报已配对/);
  await click('.pt-compaction-audit');
  assert.doesNotMatch(await text('.compaction-help'),/距上次/);
  assert.doesNotMatch(await text('.compaction-help'),/达到 70% 预警/);
  assert.equal(await page(audit+'.title'),await text('.compaction-help'));
  await click('.pt-compaction-audit');
  await key('Escape',27);
  assert(await visible('.panel') && !await visible('.compaction-pin'));
  assert(await focused(dot(9)+'[aria-current=true]'));
  await push(44);
  assert(await focused(dot(8)+'[aria-current=true]'));
  assert.match(await text('.compaction-info'),/第 8 次/);
  await key('Escape',27);
  assert(!await visible('.panel'));
  assert.equal(await page(root+'.activeElement?.id'),'pt-context-ring');
  ok('hover previews restore the pinned report, arrows/Home/End move focus, zero differs from a gap and Escape returns to the ring');

  await page(app+'.querySelector(".well").style.removeProperty("zoom")');
  await resize(1080,750);
  await push();
  await click('.entry');
  await paint();
  await expand();
  await move({x:8,y:8});
  assert(await fit());
  await snap('compaction-040');
  await click(dot(1));
  assert(await visible(dot(1)+'[aria-pressed=true]'));
  await click('.pt-compaction-audit');
  await checkHelp(true);
  const old=await state();
  await setId(b);
  assert.equal(await text('.compaction-details'),'');
  await push(50);
  await click('.entry');
  await expand();
  assert(!await visible('.compaction-pin'));
  assert(await visible(dot(8)+'[aria-current=true]'));
  await key('Escape',27);
  await push(50,[]);
  await click('.entry');
  await paint();
  await expand();
  await checkHelp(false);
  assert.match(await text('.pt-compression'),/有待确认.*证据不足/);
  const clean=fixture(50,[]);
  clean.compaction.uncertain=clean.compaction.markers=0;
  const current=await state();
  assert(await widget.update(b,clean,current.settings,current.epoch));
  assert(!await visible('.pt-compression'));
  await setId(a);
  assert(!await widget.update(a,fixture(),old.settings,old.epoch));
  assert.equal(await text('.compaction-details'),'');
  const pending=[{...events[0],after:null,delta:null,reason:'waiting'}];
  await push(95,pending);
  await click('.entry');
  await paint();
  await expand();
  assert.match(await text('.compaction-info'),/等待压缩后/);
  assert(await visible(dot(1)+'[aria-current=true][aria-pressed=false]'));
  assert(!await visible('.compaction-notice'));
  ok('A to B to A clears compaction history, rejects late A and distinguishes pending from unconfirmed');

  const alerts=()=>click('[data-module="alerts"]');
  await click.settings();
  await alerts();
  assert(await page(q('[name="compactAt"]')+'.disabled'));
  assert.match(await text('#pt-help-compactAlert'),/不会触发自动压缩/);
  assert.doesNotMatch(await page(q('.prefs')+'.innerText'),/不会触发自动压缩|按实际占用提醒/);
  await snap('compaction-settings-040');
  await toggle('compactAlert');
  await page(q('[name="compactAt"]')+'.focus()');
  await key('Home',36);
  assert.equal((await state()).settings.compactAt,'60');
  await click.reopen();
  await click('.entry');
  await push(59);
  assert(!await visible('.compaction-notice'));
  await push(60);
  assert(await visible('.compaction-notice'));
  assert.match(await text('.compaction-notice'),/自定义提醒值 60%/);
  await push(null);
  await push(68);
  assert(!await visible('.compaction-notice'));
  await widget.mount();
  await push(68);
  assert(!await visible('.compaction-notice'));
  await setId(b);
  await push(66);
  assert(await visible('.compaction-notice'));
  await setId(a);
  await push(68);
  assert(!await visible('.compaction-notice'));
  await push(54);
  await push(61);
  assert(await visible('.compaction-notice'));
  ok('custom threshold can be enabled, alerts once per crossing and thread, missing reports and hot reload never re-arm');

  const reminder='.compaction-notice button.pt-notice-body';
  assert(await visible(reminder));
  const beforeOpen=await state();
  await page(q(reminder)+'.click()');
  assert(!await visible('.panel') && await visible(reminder),'synthetic reminder activation is ignored');
  for (const guard of ['aria-busy','aria-disabled']) {
    await page(q(reminder)+'.setAttribute("'+guard+'","true")');
    await click(reminder);
    assert(!await visible('.panel') && await visible(reminder),guard);
    await page(q(reminder)+'.removeAttribute("'+guard+'")');
  }
  assert(await widget.liveFeedback(true));
  const message=await text('.dg-update-notice');
  assert.match(message,/已更新至/);
  await page(q(reminder)+'.focus()');
  assert(await focused(reminder));
  await key('Enter',13);
  assert(await visible('.pt-ctx-main') && await focused('.panel'));
  assert(!await visible('.compaction-notice'));
  assert(await visible('.dg-update-notice'),'context navigation must preserve an unrelated update receipt');
  assert.equal(await text('.dg-update-notice'),message);
  const opened=await state();
  assert.equal(opened.dirty,beforeOpen.dirty);
  assert.deepEqual(opened.settings,beforeOpen.settings);
  assert(!opened.action && !opened.quotaRequest && !opened.privacy && !opened.release && !opened.requests);
  await key('Escape',27);
  assert(!await visible('.panel') && await focused('.entry'));
  ok('trusted reminder opens only context and Escape returns focus to its live entry');

  // The native surface can switch during capture, before the observer sees it.
  // A later pulse could hide a transient, stale popover, so watch the open itself.
  await push(54);
  await push(61);
  await page(`(()=>{
    window.ptOldReminder=${q(reminder)};
    window.ptStaleOpen=false;
    window.ptObserveOpen=e=>{if (e.newState==='open') window.ptStaleOpen=true;};
    ${q('.panel')}.addEventListener('beforetoggle',ptObserveOpen);
    ptOldReminder.addEventListener('click',()=>{
      ${app}.querySelector('.well').dataset.aboveComposerConversationId=${JSON.stringify(b)};
    },{capture:true,once:true});
  })()`);
  await click(reminder);
  assert.equal((await state()).id,b);
  await setId(a);
  assert.equal((await state()).id,a);
  assert(await page('!ptOldReminder.isConnected && !ptStaleOpen'));
  await page(q('.panel')+'.removeEventListener("beforetoggle",ptObserveOpen);'+
    'delete window.ptObserveOpen;delete window.ptOldReminder;delete window.ptStaleOpen');
  await push(61);
  assert(!await visible('.compaction-notice') && !await visible('.panel'));
  ok('a trusted click cannot follow a recycled thread, even before the binding observer runs');

  await click('.entry');
  await click.settings();
  await toggle('compaction');
  await alerts();
  assert(await visible('[name="compactAlert"]'));
  assert(await page(q('[name="compactAlert"]')+'.checked'));
  await click.reopen();
  const contextOnly=async(tokens,paired=true)=>{
    const p=await state();
    const data={...main,paired,context:{...main.context,tokens,percent:Math.round(tokens/10)/100}};
    assert(!p.settings.compaction && p.settings.context && p.settings.compactAlert);
    assert(await widget.update(p.id,data,p.settings,p.epoch));
    await paint();
  };
  await contextOnly(51000);
  await contextOnly(59999);
  assert(!await visible('.compaction-notice'),'rounded percentages must not alert prematurely');
  await contextOnly(63000,false);
  assert(!await visible('.compaction-notice'),'unpaired snapshots cannot raise context alerts');
  await contextOnly(60000);
  assert(await visible('.compaction-notice'));
  assert.match(await text('.compaction-notice'),/自定义提醒值 60%/);
  assert(!await visible('.pt-compact-pill'));
  ok('the paired context ring alerts at the exact threshold with compression history disabled');
  await click.settings();
  for (const name of ['context','speed','usage','modelCache','localStats']) await toggle(name);
  const off=await state();
  assert(!off.active && !off.id);
  await alerts();
  assert(!await visible('[name="compactAlert"]'));
  assert.equal(await text('.compaction-details'),'');
  assert(!await visible('.compaction-notice'));
  await click('[data-module="config"]');
  await click('.pt-search input');
  await conn.send('Input.insertText',{text:'上下文压缩分析'});
  await click('.pt-sec-reset');
  await click('.pt-search-clear');
  await alerts();
  await click('.pt-sec-reset');
  const only=await state();
  assert(only.active && only.id===a && only.settings.compaction && only.settings.compactAlert);
  assert.equal(only.settings.compactAt,'85');
  assert(!only.settings.context && !only.settings.speed && !only.settings.usage);
  await alerts();
  await toggle('compactAlert');
  assert(!(await state()).settings.compactAlert);
  await click.reopen();
  await push(93);
  await expand();
  assert(!await visible('.detail-nav'));
  assert(!await visible('.pt-ctx-tabs'));
  assert(await visible('.compaction-details') && !await visible('.compaction-notice'));
  assert(!await visible('#pt-speed') && !await visible('.pt-step-cache'));
  await click.settings();
  await toggle('enabled');
  assert(!(await state()).active);
  assert.equal(await text('.compaction-details'),'');
  await widget.mount();
  assert(!(await state()).active);
  await click('.entry');
  await toggle('enabled');
  await click.reopen();
  await push();
  await expand();
  assert(await visible('.compaction-details'));
  checkRows(await measure());
  ok('module-only reading, all off, isolated reset, master switch across reload and resumption without sidebar additions');

  await click.settings();
  await click('[data-module="config"]');
  const before=await state();
  await click('.pt-import-toggle');
  const importSettings=async data=>{
    await page(q('.transfer textarea')+'.select()');
    await conn.send('Input.insertText',{text:JSON.stringify(data)});
    await click('.import');
  };
  for (const data of [
    {settings:{},compactionOptions:{context:true}},
    {settings:{compaction:true},compactionOptions:{compaction:false}},
    {settings:{},extras:{compactAlert:true}},
    {settings:{compactAt:'99'}}
  ]) {
    await importSettings({version:1,...data});
    assert.match(await text('.transfer .hint'),/无效/);
    assert.equal((await state()).dirty,before.dirty);
  }
  await importSettings({version:1,settings:{speed:false},compactionOptions:{compaction:true,compactAlert:true,compactAt:'90'}});
  assert.match(await text('.transfer .hint'),/将更改.*90/);
  assert.deepEqual((await state()).settings,before.settings);
  await click('.import');
  const imported=(await state()).settings;
  assert(imported.compactAlert && imported.compactAt==='90' && imported.compaction && !imported.speed);
  ok('compaction import validates adapter group, duplicate keys and allowed values before confirmation');

  // Exercise the modern English view and the pre-panel fallback with the same
  // synthetic snapshot. Only the latter must work with widget.css alone.
  const config=widget.config, assets=await readAssets();
  const legacy=assets.file.replace(/const design=typeof createPanelUI[^;]+;/,'const design=null;');
  assert(!legacy.includes('const design=typeof createPanelUI'));
  const well=app+'.querySelector(".well")', side=app+'.querySelector("aside")';
  const nodes=[well,side,app], styles=await page('['+nodes+'].map(n=>n.style.cssText)');
  try {
    await page(well+'.style.color="#23252b"');
    await page(app+'.style.setProperty("--rail","0px")');
    await page(side+'.style.visibility="hidden"');
    assert(await widget.remove());
    widget.config={...config,settings:{...config.settings,context:false,speed:true,compaction:true,
      compactAlert:true,compactAt:'85',localStats:false,modelCache:false}};
    await widget.mount();
    await push(50);
    await push(90);
    assert(!await visible('.entry') && await visible('#pt-speed') && await visible(reminder));
    assert.equal(await page(q(reminder)+'.ariaDescription'),'打开压缩与速度');
    await click(reminder);
    assert(await visible('.hub-motion .pt-compression') && await focused('.pt-compression'));
    assert(!await visible(reminder) && !(await state()).dirty);
    await key('Escape',27);
    assert(!await visible('.panel') && await focused('#pt-speed'));
    ok('a compaction reminder remains actionable without the ring, usage details or model analysis');
    await widget.remove();
    widget.config={...widget.config,settings:{...widget.config.settings,localStats:true}};
    await widget.mount();
    await push(50);
    await click.openHub();await click('.hub-stats');
    assert(await visible('[data-opt=session-usage][aria-pressed=true]'));
    await push(90);
    await click(reminder);
    assert(await visible('.hub-motion .pt-compression') && await focused('.pt-compression'));
    assert.equal((await state()).statsQuery,null);
    const layout=()=>page(`(()=>{
      const motion=${q('.hub-motion')},speed=${q('.speed-details')},log=${q('.pt-compression')};
      return [speed.clientWidth===motion.clientWidth,log.clientWidth===motion.clientWidth,log.offsetTop>speed.offsetTop];
    })()`);
    assert.deepEqual(await layout(),[false,false,false]);
    await click(dot(3));
    await click('[data-opt=session-usage]');
    await click('[data-opt=session-motion]');
    assert(await visible(dot(3)+'[aria-pressed=true]'));
    await push(52,events.slice(0,7));
    assert(await visible(dot(3)+'[aria-pressed=true]'));
    await click('.compaction-pin button');
    assert(await focused(dot(7)+'[aria-current=true]'));
    await push(52);
    assert(await focused(dot(8)+'[aria-current=true]'));
    await push(52,[]);
    assert.deepEqual(await layout(),[true,true,true]);
    assert.match(await text('.pt-compression'),/证据不足/);
    await click('.pt-compaction-audit');
    await checkHelp(true);
    await key('Escape',27);
    const status=await state();
    for(const [compaction,expected] of [[null,/等待本会话统计/],[clean.compaction,/暂无已确认/]]){
      assert(await widget.update(a,{...clean,compaction},status.settings,status.epoch));
      await paint();
      assert.deepEqual(await layout(),[true,true,true]);
      assert.match(await text('.pt-compression'),expected);
      assert(await page(q('.pt-compression')+'.offsetHeight<64'));
    }
    await push(52,events.slice(0,1));
    assert.deepEqual(await layout(),[false,false,false]);
    await resize(443,790);
    assert.deepEqual(await layout(),[true,true,true]);
    assert(await fit());
    ok('Hub full-width speed and one-line compaction status reflow after first report, pins survive tab changes and latest follows new data');
    await key('Escape',27);
    for(const modern of [true,false]) {
      assert(await widget.remove());
      await resize(modern?320:1080,750);
      widget.config={...config,privacy:{...config.privacy,language:'en'}};
      assert(await widget.mount(modern?assets:{file:legacy,css:assets.css}));
      await push();
      await click('.entry');
      await expand();
      await click('.pt-compaction-audit');
      await checkHelp(true,'Sampling details');
      assert.match(await text('.compaction-details'),/Change after compaction/);
      assert(!await page(q('.panel')+'.classList.contains("dark")'));
      assert.match(await text('.compaction-help'),/Confirmed 8[\s\S]*may include new input[\s\S]*data is missing[\s\S]*Markers 17.*Unconfirmed 9.*Ignored 0/);
      assert.match(await text('.compaction-help'),/Manual 1 · Automatic 1 · Unknown method 6/);
      assert.match(await text('.compaction-help'),/Net decrease · 54% of window.*Response 3 reached the 70% warning/);
      if (!modern) {
        assert.equal(await page('getComputedStyle('+q('.panel')+').overflowY'),'auto');
        assert.equal(await page('getComputedStyle('+q('.heading')+').display'),'flex');
        assert.equal(await page('getComputedStyle('+q('input[role=switch]')+',"::before").display'),'block');
      }
      await key('Escape',27);
      await checkHelp(false,'Sampling details');
      assert(await focused('.pt-compaction-audit'));
      await click(dot(3));
      assert.match(await text('.compaction-pin'),/Pinned #3.*Latest/);
      assert(await fit());
      await key('Escape',27);
      assert(await focused(dot(8)+'[aria-current=true]'));
    }
  } finally {
    widget.config=config;
    await page('['+nodes+'].forEach((n,i)=>n.style.cssText='+JSON.stringify(styles)+'[i])');
  }
  ok('English sampling details and the legacy widget-only stylesheet remain usable in the isolated renderer');
}
