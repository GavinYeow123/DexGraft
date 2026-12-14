import assert from 'node:assert/strict';
import {Ledger} from '../src/telemetry.mjs';

// Fabricated envelopes shared between the isolated layout and the real watch()
// tests. Both sides exercise the shipping parser, model join and bridge.
export function modelExample(id) {
  const line=(seconds,type,payload)=>JSON.stringify({
    timestamp:new Date(Date.UTC(2026,11,12,9,24,seconds)),type,payload
  })+'\n';
  const tokens=(input,cached,output,reasoning,write)=>({
    input_tokens:input,cached_input_tokens:cached,output_tokens:output,total_tokens:input+output,
    reasoning_output_tokens:reasoning,cache_write_input_tokens:write
  });
  const usageA=tokens(1000,900,200,50,0), usageB=tokens(9000,900,300,100,20), both=tokens(10000,1800,500,150,20);
  const record=(n,seconds,model,usage,thread_token_usage)=>line(seconds,'token_usage_record',{
    thread_id:id,turn_id:'private-turn-'+n,response_id:'private-response-'+n,
    model,usage,turn_token_usage:usage,thread_token_usage
  });
  const settings=(n,seconds,model,effort)=>line(seconds,'turn_context',{
    turn_id:'private-turn-'+n,model,effort,instructions:'MUST_NOT_RENDER',
    cwd:n<=2?'private-directory-one':'private-directory-two'
  });
  const count=(seconds,last_token_usage,total_token_usage,model_context_window=50000)=>line(seconds,'event_msg',{type:'token_count',
    info:{model_context_window,last_usage_includes_reasoning:true,last_token_usage,total_token_usage}});
  const finish=(n,seconds)=>line(seconds,'event_msg',{type:'task_complete',turn_id:'private-turn-'+n,duration_ms:5000});
  const thread=(seconds,model,reasoning_effort)=>line(seconds,'event_msg',{
    type:'thread_settings_applied',thread_settings:{model,reasoning_effort}
  });
  const head=line(-5,'session_meta',{id});
  const first=head+thread(0,'gpt-alpha','high')+settings(1,1,'gpt-alpha','high')+
    record(1,6,'gpt-alpha',usageA,usageA)+count(7,usageA,usageA)+finish(1,8);
  const replay=record(2,36,'gpt-beta',usageB,both);
  const second=thread(30,'gpt-beta','max')+settings(2,31,'gpt-beta','max')+replay+count(37,usageB,both)+finish(2,38);
  const noRequest=thread(50,'gpt-pending','low');
  const thirdUsage=tokens(600,0,90,0,0), fourthUsage=tokens(400,undefined,160,10,0);
  const third=line(80000,'compacted',{compaction_response_id:'private-compact'})+
    thread(86400,'gpt-beta','low')+settings(3,86401,'gpt-beta','low')+
    record(3,86406,'gpt-beta',thirdUsage,tokens(10600,1800,590,150,20))+
    count(86407,thirdUsage,tokens(10600,1800,590,150,20),80000);
  const fourth=thread(86415,'gpt-alpha','low')+settings(4,86416,'gpt-alpha','low')+
    record(4,86421,'gpt-alpha',fourthUsage,tokens(11000,undefined,750,160,20));
  return {head,first,second,replay,noRequest,third,fourth};
}

export async function checkModelCache({widget,conn,page,click,ok,resize,snap,root,q,ids,app,move,measure,checkRows}) {
  const [a,b]=ids;
  const pane='.model-cache-details';
  const mc=key=>pane+' [data-mc="'+key+'"]';
  const paint=()=>conn.send('Runtime.evaluate',{expression:
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',awaitPromise:true});
  const get=async (selector,prop='textContent')=>page(q(selector)+'.'+prop);
  const text=()=>get(pane,'innerText');
  const visible=selector=>get(selector,'checkVisibility()');
  const fit=()=>page('(()=>{const p='+q('.panel')+',r=p.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight && p.scrollWidth<=p.clientWidth})()');
  const key=async (key,code)=>{
    for (const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
      {type,key,code:key,windowsVirtualKeyCode:code,...(type==='keyDown' && key==='Enter'?{text:'\r'}:{})});
  };
  const select=async (field,value)=>{
    const selector=field==='reset'?'.pt-reset-select':mc(field);
    assert(await visible(selector),field);
    const options=await page('[...'+q(selector)+'.options].map(el=>el.value)');
    const i=value==null?0:options.indexOf(value);
    assert(i>=0,field+' missing '+value+' from '+JSON.stringify(options));
    await page(q(selector)+'.focus()');
    await key('Home',36);
    for (let j=0;j<i;j++) {
      await page(q(selector)+'.focus()');
      await key('ArrowDown',40);
    }
    assert.equal(await get(selector,'value'),options[i]);
    await paint();
  };
  const setId=id=>page(app+'.querySelector(".well").dataset.aboveComposerConversationId='+JSON.stringify(id));
  const snapshot=(id,lines)=>{
    const ledger=new Ledger(id,{modelCache:true,localStats:true});
    for (const row of lines.trim().split('\n')) ledger.ingest(row);
    return {ledger,...ledger.view({})};
  };
  const push=async data=>{
    const p=await widget.pulse();
    assert(await widget.update(p.id,data.ledger.view(p.statsQuery||{}),p.settings,p.epoch));
    await paint();
  };
  const open=async()=>{
    await click('.entry');
    await paint();
    await click.openHub();
    await click('.hub-stats');
    await paint();
    assert(await visible(pane) && await fit());
    if (await page(q(mc('compare'))+'!==null')) {await click(mc('compare')); await paint();}
  };
  const {first,second,replay,noRequest,third,fourth}=modelExample(a);
  const two=snapshot(a,first+second+replay);
  const four=snapshot(a,first+second+third+fourth);
  const waiting=snapshot(a,first+second+noRequest);
  assert.equal(two.modelCache.responses,2);
  assert.equal(two.modelCache.changeCount,1);
  await page(app+'.querySelector(".well").style.zoom="1.1"');
  await resize(1160,910,2);
  await push(two);
  const geometry=await measure();
  checkRows(geometry);
  assert.deepEqual(geometry.hits,[true,true,true]);
  assert(Math.abs(geometry.diameter-30.8)<.1 && geometry.clear);
  assert.equal(await page(root+'.querySelectorAll(".row button").length'),3);
  assert(!await visible('#pt-quota'));
  await open();
  assert(await page(q('.pt-trend')+'===null'));
  assert(await page(q('.model-cache-tab')+'===null'));
  assert(await page(q('[data-mc=summary]')+'===null'));
  assert(await page(q('.pt-filter-menu')+'!==null'));
  assert.equal(await page(root+'.querySelectorAll(".hub-stats").length'),1);
  for (const selector of ['.pt-step-cache','.limits','.speed-details','.context-summary','.compaction-details']) {
    assert(!await visible(selector),selector);
  }
  const comparison=await text();
  for (const value of ['gpt-alpha','gpt-beta','1,000','9,000','900','8,100','1,200','9,300']) {
    assert(comparison.includes(value),value+' in '+comparison);
  }
  const rates=()=>page('[...'+q(pane)+'.querySelectorAll(".mc-rate")].map(n=>n.textContent)');
  assert.deepEqual(await rates(),['90.00%','10.00%']);
  assert.match(comparison,/[-−]80\.00 个百分点/);
  assert.doesNotMatch(comparison,/private-|MUST_NOT_RENDER|aaaaaaaa-/);
  ok('model comparison via real parser and pointer hits at 110% zoom and 2x shows 90%, 10%, -80 points, context and usage');
  const fractional=snapshot(a,first.replaceAll('"cached_input_tokens":900','"cached_input_tokens":773')+
    second.replaceAll('"cached_input_tokens":900','"cached_input_tokens":7088')
      .replaceAll('"cached_input_tokens":1800','"cached_input_tokens":7861'));
  await push(fractional);
  assert.deepEqual(await rates(),['77.30%','78.76%']);
  assert.match(await text(),/\+1\.46 个百分点/);
  await push(two);
  ok('cache percentages and point differences keep two decimals after rounding and repaint');
  await select('scope','turn');
  assert.match(await text(),/9,300/);
  await select('scope','thread');
  assert.match(await text(),/10,500/);
  await select('scope','usage');
  assert.doesNotMatch(await text(),/10,500/);
  await key('Escape',27);
  assert(!await visible('.panel'));
  assert(await page('document.activeElement.matches("[data-pt-rail-entry]")'));
  ok('trusted keyboard switches response, turn and thread snapshots without adding cumulative totals and Escape restores focus');

  await page(app+'.querySelector(".well").style.removeProperty("zoom")');
  await resize(1080,850);
  await open();
  await move({x:8,y:8});
  await page(q('.panel')+'.scrollTop=0');
  await snap('model-switch-082');
  await click(mc('compare'));
  const summary=()=>get('.pt-stats','innerText');
  const stat=field=>'[data-stat="'+field+'"]';
  const selectStats=async(field,value,data)=>{
    const selector=stat(field);
    const opts=await page('[...'+q(selector)+'.options].map(e=>e.value)');
    const i=opts.indexOf(value);
    assert(i>=0);
    await page(q(selector)+'.focus()');
    await key('Home',36);
    for(let n=0;n<i;n++) {
      await page(q(selector)+'.focus()');
      await key('ArrowDown',40);
    }
    await push(data);
    assert.equal(await get(selector,'value'),value);
  };
  const detail=async()=>{
    if (!await get('.pt-stat-info','open')) await click('.pt-stat-info > summary');
    await paint();
  };
  await detail();
  assert(await fit());
  assert.match(await summary(),/18(?:\.0+)?%/);
  assert.match(await summary(),/8,200/);
  assert.match(await summary(),/Token 合计 10,500 · 缓存写入 20/);
  assert.match(await summary(),/缺缓存 0 条 · 零输入 0 条/);
  await page(q('.panel')+'.scrollTop=0');
  await move({x:8,y:8});
  await snap('model-summary-082');
  await click('.pt-filter-menu > summary');
  await selectStats('model','gpt-alpha',two);
  assert.match(await summary(),/90(?:\.0+)?%/);
  assert.doesNotMatch(await summary(),/8,200/);
  await selectStats('model','',two);
  await selectStats('effort','max',two);
  await detail();
  assert.match(await summary(),/8,100/);
  await selectStats('effort','',two);
  await detail();
  assert.match(await summary(),/8,200/);
  ok('one full-query weighted summary excludes replay, shows write and total, omits a single-day chart and recalculates model or effort filters');
  await push(four);
  await selectStats('project','other',four);
  assert.equal(await page(root+'.activeElement?.dataset.stat'),'project');
  await detail();
  assert.match(await summary(),/8,200/);
  assert.doesNotMatch(await summary(),/private-directory/);
  await selectStats('project','current',four);
  await detail();
  assert.match(await summary(),/600/);
  assert.doesNotMatch(await summary(),/8,200/);
  await selectStats('project','',four);
  ok('directory filter and retained focus use current versus other labels without sending paths to the panel');
  const days=four.localStats.periods.map(p=>p.period);
  assert.equal(days.length,2);
  assert.equal(await get('.pt-trend','childElementCount'),2);
  const date=async day=>{
    await page(q(stat('from'))+'.value='+JSON.stringify(day));
    await page(q(stat('from'))+'.focus()');
    await key('ArrowUp',38);
    await key('ArrowDown',40);
    await key('Tab',9);
    await push(four);
    assert.equal((await widget.pulse()).statsQuery.from,day);
  };
  await date(days[1]);
  await selectStats('model','gpt-beta',four);
  const hit=()=>get('.pt-summary > :last-child strong');
  assert.equal(await hit(),'0%');
  await selectStats('model','gpt-alpha',four);
  assert.equal(await hit(),'—');
  assert(await page(q('.pt-trend')+'===null'));
  await click(mc('compare'));
  await paint();
  const changes=await page('[...'+q(mc('change'))+'.options].map(o=>o.value)');
  assert.equal(changes.length,3);
  assert.deepEqual(await rates(),['0.00%','—']);
  await select('change',changes[1]);
  assert.match(await text(),/low/);
  assert.match(await text(),/跨压缩/);
  assert.match(await text(),/窗口容量变化/);
  assert.match(await text(),/30 分钟/);
  assert.deepEqual(await rates(),['10.00%','0.00%']);
  await select('change',changes.at(-1));
  await select('change',changes[0]);
  assert.notEqual(await get(mc('change'),'value'),changes.at(-1));
  ok('calendar-day and model filters distinguish a measured zero from a missing cache count, keyboard history remains selectable');
  await push(waiting);
  await click(mc('settings'));
  await paint();
  assert.match(await text(),/gpt-pending/);
  assert.match(await text(),/未观测到同模型请求/);
  await move({x:8,y:8});
  await page(q('.panel')+'.scrollTop=0');
  await paint();
  await snap('model-settings-082');
  await click(mc('settings'));
  assert.doesNotMatch(await text(),/gpt-pending/);
  assert.match(await text(),/gpt-beta/);
  assert.equal(waiting.modelCache.changeCount,1);
  ok('settings without a matching request stay distinct from observed request changes');
  const previous=await widget.pulse();
  await setId(b);
  assert.equal(await get(pane),'');
  await push(snapshot(b,modelExample(b).first));
  await open();
  assert.doesNotMatch(await text(),/gpt-|8,200|9,300|最近请求/);
  assert(await page(q('.mc-table')+'===null'));
  assert(await page(q(mc('compare'))+'===null'));
  await setId(a);
  assert(!await widget.update(a,two,previous.settings,previous.epoch));
  assert.equal(await get(pane),'');
  await push(two);
  await open();
  await page('location.hash="/local/'+b+'"');
  await widget.pulse();
  assert.equal(await get(pane),'');
  assert(!await widget.update(a,two));
  await page('location.hash=""');
  await push(two);
  ok('thread change, empty selection, stale epoch on rapid return and conflicting route discard all prior analysis');

  await page(app+'.style.setProperty("--rail","0px")');
  await page(app+'.querySelector("aside").style.visibility="hidden"');
  await page(app+'.querySelector(".well").style.zoom="1.1"');
  await resize(443,760,2);
  await widget.pulse();
  assert.deepEqual(await page('[...'+app+'.querySelectorAll(".controls button")].map(b=>{const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))})'),Array(6).fill(true));
  const edit=app+'.querySelector("[contenteditable]")';
  await page('(()=>{const box='+edit+';box.textContent="保留未发草稿";box.focus()})()');
  await click('.entry');
  assert.equal(await page('document.activeElement==='+edit),true);
  await click.openHub();
  await page(q('.hub-stats')+'.focus()');
  await key('Enter',13);
  await paint();
  assert(await visible(pane) && await fit());
  for (const name of ['settings','compare']) {
    await click(mc(name));
    await paint();
    assert(await fit(),name);
  }
  await key('Escape',27);
  assert(!await visible('.panel'));
  assert.equal(await page(edit+'.textContent'),'保留未发草稿');
  await page(edit+'.textContent=""');
  await page(app+'.querySelector(".well").style.removeProperty("zoom")');
  await page(app+'.style.removeProperty("--rail")');
  await page(app+'.querySelector("aside").style.removeProperty("visibility")');
  await resize(1160,860);
  ok('narrow model tabs fit at 443px, 110% and double density while all six native actions and draft remain intact');

  const module=name=>click('[data-module="'+name+'"]');
  const toggle=name=>click('[name="'+name+'"]');
  await open();
  await click('.hub-settings');
  for (const name of ['context','speed','usage','compaction','localStats']) await toggle(name);
  await toggle('modelCache');
  const off=await widget.pulse();
  assert(!off.active && !off.id && !off.hasData);
  assert.equal(await get(pane),'');
  await module('config');
  await select('reset','modelCache');
  await click('.module-reset');
  const only=await widget.pulse();
  assert(only.active && only.id===a && only.settings.modelCache);
  assert(!['context','usage','compaction','speed','quota','sidebar'].some(key=>only.settings[key]));
  await click.reopen();
  await push(two);
  assert(await visible(pane));
  assert(!await visible('.overview-tab') && !await visible('.pt-stats'));
  assert.equal((await widget.pulse()).statsQuery,null);
  assert.match(await text(),/gpt-beta/);
  checkRows(await measure());
  ok('isolated module reset activates the analysis-only reader from full disable without altering the sidebar or enabling other modules');
  await click.settings();
  await module('config');
  await click('.export');
  const exported=JSON.parse(await get('.transfer textarea','value'));
  assert.deepEqual(exported.modelCacheOptions,{modelCache:true});
  assert(!Object.hasOwn(exported.settings,'modelCache'));
  assert.doesNotMatch(JSON.stringify(exported),/gpt-|private-|aaaaaaa-|cached|8,200|2026-/);
  const paste=async data=>{
    await page(q('.transfer textarea')+'.select()');
    await conn.send('Input.insertText',{text:JSON.stringify({version:1,settings:{},...data})});
    await click('.import');
  };
  const before=await widget.pulse();
  for (const bad of [
    {modelCacheOptions:{modelCache:'true'}},
    {modelCacheOptions:{modelCache:false},settings:{modelCache:true}},
    {modelCacheOptions:{enabled:false}},
    {settings:{speed:true},extras:{modelCache:false}},
    {settings:{context:true},modelCacheOptions:null}
  ]) {
    await paste(bad);
    assert.match(await get('.transfer .hint'),/无效/);
    assert.equal((await widget.pulse()).dirty,before.dirty);
  }
  await paste({...exported,modelCacheOptions:{modelCache:false}});
  assert.match(await get('.transfer .hint'),/将更改/);
  assert((await widget.pulse()).settings.modelCache);
  await click('.import');
  assert(!(await widget.pulse()).active);
  await paste(exported);
  assert(!(await widget.pulse()).active);
  await click('.import');
  assert.deepEqual((await widget.pulse()).settings,before.settings);
  ok('model preference export, malformed/duplicate import rejection, preview and explicit confirmation round-trip');
  for (const settings of [
    {context:false,usage:false,quota:false,sidebar:true},
    {context:false,usage:false,quota:false,sidebar:false,speed:false,compaction:false}
  ]) {
    await paste({settings});
    await click('.import');
    const old=(await widget.pulse()).settings;
    assert.equal(old.sidebar,settings.sidebar);
    assert(!['context','speed','usage','compaction','quota','modelCache'].some(k=>old[k]));
  }
  ok('legacy sidebar-only and all-off imports keep every primary reader off, including model analysis');
}
