import assert from 'node:assert/strict';
import {delay} from '../src/bridge.mjs';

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
  const visible=selector=>page(q(selector)+'.checkVisibility()');
  const expand=async()=>{
    const toggle=await visible('.pt-compact-pill')?'.pt-compact-pill':'.pt-compression > summary';
    assert(await visible(toggle));
    if (!await page(q('.pt-compression')+'.open')) await click(toggle);
    await paint();
  };
  const toggle=name=>click('[name="'+name+'"]');
  const key=async (key,code)=>{
    for (const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:code});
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
  const fixture=(percent=42,history=events)=>({...main,
    context:percent==null?null:{...main.context,percent,tokens:percent*1000},
    compaction:{count:history.length,markers:2*history.length+1,uncertain:history.length+1,ignored:0,events:history,percent}});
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
  assert.match(await text('.pt-compression > summary'),/已确认 8 次/);
  await expand();
  assert(await visible('.compaction-details') && await fit());
  for (const selector of ['.numbers','.limits','.speed-details']) assert(!await visible(selector));
  assert(await visible('.context-summary'));
  assert(!await visible('.pt-compaction-audit p'));
  await click('.pt-compaction-audit summary');
  assert(await visible('.pt-compaction-audit p'));
  assert.match(await text('.pt-compaction-audit'),/原始标志 17 条.*未确认 9 条/);
  await click('.pt-compaction-audit summary');
  assert.match(await text('.compaction-info'),/第 8 次.*方式未知.*96,000.*42,000.*-54,000.*12 分 30 秒/);
  assert.equal(await page(root+'.querySelectorAll(".compaction-graph button").length'),8);
  assert.deepEqual(await page('[...'+root+'.querySelectorAll(".compaction-graph polyline")].map(p=>p.points.numberOfItems)'),[2,5]);
  assert.equal(await page(root+'.querySelectorAll(".compaction-graph .gap i").length'),0);
  ok('overview compaction fold at 110% and 2x separates raw markers, confirmed events, intervals and gap-separated segments');

  const dot=i=>'.compaction-graph button:nth-of-type('+i+')';
  await page(q(dot(2))+".scrollIntoView({block:'center'})");
  await paint();
  const pos=await page('(()=>{const r='+q(dot(2))+'.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()');
  await move(pos);
  assert.match(await text('.compaction-info'),/自动.*\+8,400.*仅最近响应相符/);
  await click(dot(3));
  assert.match(await text('.compaction-info'),/变化量—.*缺少可靠的压缩后/);
  await key('Tab',9);
  assert.match(await text('.compaction-info'),/第 4 次.*变化量0Token/);
  await push(44);
  assert.match(await page(root+'.activeElement.getAttribute("aria-label")'),/第 4 次/);
  await click(dot(1));
  assert.match(await text('.compaction-info'),/手动.*距上次 —/);
  await key('Escape',27);
  assert(!await visible('.panel'));
  assert.equal(await page(root+'.activeElement?.id'),'pt-context-ring');
  ok('pointer hover and click, keyboard zero vs missing, classification, focus retention and Escape');

  await page(app+'.querySelector(".well").style.removeProperty("zoom")');
  await resize(1080,750);
  await push();
  await click('.entry');
  await paint();
  await expand();
  await move({x:8,y:8});
  assert(await fit());
  await snap('compaction-040');
  const old=await state();
  await setId(b);
  assert.equal(await text('.compaction-details'),'');
  await push(50,[]);
  await click('.entry');
  await paint();
  await expand();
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
  assert(!await visible('.compaction-notice'));
  ok('A to B to A clears compaction history, rejects late A and distinguishes pending from unconfirmed');

  const alerts=()=>click('[data-module="alerts"]');
  await click.settings();
  await alerts();
  assert(await page(q('[name="compactAt"]')+'.disabled'));
  assert.match(await text('.prefs'),/不会触发自动压缩/);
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

  await click('.entry');
  await click.settings();
  for (const name of ['context','speed','usage','modelCache','localStats']) await toggle(name);
  await toggle('compaction');
  const off=await state();
  assert(!off.active && !off.id);
  await alerts();
  assert(!await visible('[name="compactAlert"]'));
  assert.equal(await text('.compaction-details'),'');
  assert(!await visible('.compaction-notice'));
  await click('[data-module="config"]');
  await page(q('.pt-reset-select')+'.value="compaction"');
  await click('.module-reset');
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
  assert(await visible('.compaction-details') && !await visible('.compaction-notice'));
  assert(!await visible('#pt-speed') && !await visible('.numbers'));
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
}
