import assert from 'node:assert/strict';
import {downloadPreferences} from './modules.mjs';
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
    const selector=mc(field);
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
  const usageTab='.hub-session-tabs [data-opt=session-usage]',modelTab='.hub-session-tabs [data-opt=session-model]';
  const pressed=selector=>get(selector,'getAttribute("aria-pressed")');
  async function checkUsage() {
    assert(await visible('.pt-stats') && !await visible(pane));
    assert.equal(await get(pane),'');
    assert.equal(await pressed(usageTab),'true');
    assert.equal(await pressed(modelTab),'false');
    assert((await widget.pulse()).statsQuery);
  }
  async function chooseModel(keyboard=false) {
    if (keyboard) {
      await page(q(modelTab)+'.focus()');
      await key('Enter',13);
    } else await click(modelTab);
    await paint();
    assert(await visible(pane) && await fit());
    assert(!await visible('.pt-stats'));
    assert.equal(await pressed(modelTab),'true');
    assert.equal(await pressed(usageTab),'false');
    const p=await widget.pulse();
    assert.equal(p.statsQuery,null);
    assert(!p.hubSpeed && !p.contextTicket && !p.timingTicket && !p.speedChildren && !p.agentWindows);
  }
  const open=async(usage=false)=>{
    await click('.entry');
    await paint();
    await click.openHub();
    await click('.hub-stats');
    await paint();
    await checkUsage();
    if (!usage) await chooseModel();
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
  assert.equal(await page(root+'.querySelectorAll(".row button").length'),2);
  assert.equal(await page(q('#pt-quota')),null);
  await open(true);
  assert(await page(q('.pt-trend')+'===null'));
  assert(await page(q('.model-cache-tab')+'===null'));
  assert(await page(q('[data-mc=summary]')+'===null'));
  assert(await page(q('.pt-filter-menu')+'!==null'));
  await page(q(modelTab)+'.click()');
  await checkUsage();
  await chooseModel();
  assert.equal(await page(q('[data-mc=summary]')),null);
  assert.equal(await page(root+'.querySelectorAll(".hub-stats").length'),1);
  for (const selector of ['.pt-step-cache','.limits','.speed-details','.context-summary','.compaction-details']) {
    assert(!await visible(selector),selector);
  }
  assert(await get(mc('compare'),'parentElement.open'));
  assert(!await get(mc('metrics'),'parentElement.open'));
  const older='.mc-choices button:first-of-type',newer='.mc-choices button:last-of-type';
  const hint='.mc-result > .mc-note:first-child';
  assert.equal(await get(modelTab),'模型与档位');
  assert.match(await get(mc('compare')),/模型与档位 · 1 次变化 · 整个会话/);
  assert(!await visible(older) && !await visible(newer));
  const core='.mc-result > table > tbody';
  const turnRow=()=>page('[...'+q(core)+'.lastChild.cells].map(el=>el.firstChild.textContent)');
  assert.deepEqual(await page('[...'+q(core)+'.rows].map(r=>r.cells[0].textContent)'),
    ['缓存读取','未缓存输入','输出 Token','轮级均速 (tok/s)']);
  assert.deepEqual(await turnRow(),['轮级均速 (tok/s)','40.0','60.0','+20.0']);
  assert.doesNotMatch(await text(),/缓存写入|上报上下文|单独证明/);
  assert.match(await get(mc('change'),'selectedOptions[0].textContent'),/\d\d:\d\d:\d\d · 模型与档位变化$/);
  const routeTitle=await get(mc('change'),'title');
  assert.match(routeTitle,
    /\d\d:\d\d:\d\d · gpt-alpha \(high\) → gpt-beta \(max\) · −80\.0 个百分点/);
  assert.equal(await get(mc('change'),'selectedOptions[0].ariaLabel'),routeTitle);
  assert.equal(await get(mc('change'),'ariaDescription'),routeTitle);
  assert.match(await get(hint),/单次响应.*各自所在整轮/);
  const compare=(scope,left,right,delta)=>page('['+q(mc('scope'))+'.value,...[...'+q(pane)+'.querySelectorAll(".mc-rate")].map(el=>el.textContent),'+
    q(core)+'.rows[1].cells[3].textContent]').then(actual=>assert.deepEqual(actual,[scope,left,right,delta]));
  await compare('usage','90.0%','10.0%','+8,000');
  assert.equal(await get('.mc-diff'),'命中率大幅下降 −80.0 个百分点');
  assert.doesNotMatch(await text(),/切至|设置依据/);
  const colors=()=>page('[...'+q(pane)+'.querySelectorAll(".mc-diff strong,.mc-card")].map(n=>[n.dataset.tone,getComputedStyle(n).getPropertyValue("--tone").trim()])');
  const palette=await page('["error","sub","ok","alert"].map(t=>getComputedStyle('+q(pane)+').getPropertyValue("--"+t).trim())');
  assert(palette.every(Boolean));
  const [error,sub,good,warn]=palette;
  assert.deepEqual(await colors(),[['error',error],['neutral',sub],['error',error]]);
  assert.equal(await get(core+' tr:nth-child(2) td:last-child','dataset.tone'),'alert');
  await click(mc('metrics'));
  await paint();
  const comparison=await text();
  for (const value of ['gpt-alpha','gpt-beta','1,000','9,000','900','8,100','1,200','9,300']) {
    assert(comparison.includes(value),value+' in '+comparison);
  }
  const rates=(prop='textContent')=>page('[...'+q(pane)+'.querySelectorAll(".mc-rate")].map(n=>n.'+prop+')');
  assert.deepEqual(await rates(),['90.0%','10.0%']);
  assert.deepEqual(await rates('title'),['90.00%','10.00%']);
  assert.match(comparison,/[-−]80\.0 个百分点/);
  assert.match(await get('.mc-diff strong','title'),/−80\.00 个百分点/);
  assert.match(comparison,/上报上下文/);
  assert.doesNotMatch(comparison,/单独证明|无法推断/);
  assert.match(comparison,/档位取自本轮设置，输出含推理/);
  assert.match(comparison,/设置依据.*gpt-alpha.*gpt-beta/);
  assert.match(comparison,/整轮均速.*思考.*工具.*等待时间/);
  assert.doesNotMatch(comparison,/private-|MUST_NOT_RENDER|aaaaaaaa-/);
  ok('model comparison via real parser and pointer hits at 110% zoom and 2x shows 90%, 10%, -80 points, context and usage');
  const fractional=snapshot(a,first.replaceAll('"cached_input_tokens":900','"cached_input_tokens":773')+
    second.replaceAll('"cached_input_tokens":900','"cached_input_tokens":7088')
      .replaceAll('"cached_input_tokens":1800','"cached_input_tokens":7861'));
  await push(fractional);
  assert.deepEqual(await rates(),['77.3%','78.8%']);
  assert.deepEqual(await rates('title'),['77.30%','78.76%']);
  assert.match(await text(),/\+1\.5 个百分点/);
  assert.match(await get('.mc-diff strong','title'),/\+1\.46 个百分点/);
  assert.deepEqual(await colors(),[['ok',good],['neutral',sub],['ok',good]]);
  const mild=snapshot(a,first.replaceAll('"cached_input_tokens":900','"cached_input_tokens":790')+
    second.replaceAll('"cached_input_tokens":900','"cached_input_tokens":6975')
      .replaceAll('"cached_input_tokens":1800','"cached_input_tokens":7765'));
  await push(mild);
  assert.deepEqual(await colors(),[['alert',warn],['neutral',sub],['alert',warn]]);
  assert.match(await get('.mc-diff'),/命中率下降 −1\.5 个百分点/);
  await push(snapshot(a,first+second.replaceAll('private-turn-2','private-turn-1')));
  assert.deepEqual(await turnRow(),['轮级均速 (tok/s)','—','—','—']);
  assert.match(await get(hint),/同轮变化，无法分别测速/);
  const explainRate=async pattern=>{
    const control='.mc-result > table td .pt-info';
    assert.equal(await get(control,'previousSibling.textContent'),'—');
    assert.doesNotMatch(await text(),pattern);
    await page(q(control)+'.focus()');
    await key('Enter',13);
    assert.equal(await get(control,'getAttribute("aria-expanded")'),'true');
    assert.match(await text(),pattern);
    await key('Escape',27);
    assert(await get(control,'matches(":focus")'));
    assert.doesNotMatch(await text(),pattern);
  };
  await explainRate(/同轮内切换，无法拆分/);
  await push(snapshot(a,first+second.replaceAll('max','')));
  assert.match(await get(mc('change'),'selectedOptions[0].textContent'),/ · 模型变化$/);
  assert.match(await text(),/档位证据不足/);
  assert.match(await get('.mc-diff .mc-warning','title'),/模型或档位/);
  const mixed=structuredClone(two.modelCache);
  mixed.changes[0].before.mixed=true;
  const beforeMix=await widget.pulse();
  assert(await widget.update(a,{...two.ledger.view(beforeMix.statsQuery),modelCache:mixed},beforeMix.settings,beforeMix.epoch));
  await paint();
  assert.deepEqual(await turnRow(),['轮级均速 (tok/s)','—','60.0','—']);
  assert.match(await get('.mc-diff'),/可比性有限/);
  assert.deepEqual(await colors(),[['alert',warn],['neutral',sub],['alert',warn]]);
  await explainRate(/多模型轮次.*单个模型/);
  await push(two);
  assert(await get(mc('metrics'),'parentElement.open'));
  ok('four core rows plus hit-rate cards, one-decimal rates with precise titles, semantic decline and improvement colors and unsplittable same-turn speeds');
  // Native menus must retain the original control and options while focused,
  // even if a later switch arrives or the unfiltered response count changes.
  await page('(()=>{const el='+q(mc('change'))+';el.focus();el.dataset.test="kept";el.options[0].dataset.test="kept"})()');
  const unchanged=snapshot(a,first+second+second.replaceAll('private-turn-2','private-turn-5')
    .replaceAll('private-response-2','private-response-5').replaceAll('09:24:','09:25:'));
  assert.equal(unchanged.modelCache.responses,3);
  assert.equal(unchanged.modelCache.changeCount,1);
  await page(q(core)+'.dataset.test="stable"');
  await push(unchanged);
  assert.equal(await get(core,'dataset.test'),'stable');
  await push(waiting);
  await push(four);
  assert(await page(root+'.activeElement==='+q(mc('change'))));
  assert.equal(await get(mc('change'),'dataset.test'),'kept');
  assert.equal(await get(mc('change'),'options[0].dataset.test'),'kept');
  assert.equal(await get(mc('change'),'options.length'),1);
  await page(q(mc('scope'))+'.focus()');
  await paint();
  assert.equal(await get(mc('change'),'options.length'),3);
  await push(two);
  assert(await page(root+'.activeElement==='+q(mc('scope'))));
  ok('native switch picker and focused scope control survive heartbeats and deferred option updates settle after blur');
  await select('scope','turn');
  assert.match(await text(),/9,300/);
  assert.match(await get(hint),/当轮累计.*各自所在整轮/);
  await select('scope','thread');
  assert.match(await text(),/10,500/);
  assert.deepEqual(await rates(),['90.0%','18.0%']);
  assert.match(await get(mc('change'),'selectedOptions[0].ariaLabel'),/−72\.0 个百分点/);
  assert.match(await get(mc('change'),'title'),/−72\.0 个百分点/);
  assert.match(await get(hint),/会话累计.*各自所在整轮/);
  assert.deepEqual(await turnRow(),['轮级均速 (tok/s)','40.0','60.0','+20.0']);
  await compare('thread','90.0%','18.0%','+8,100');
  assert.match(await text(),/累计.*其他请求/);
  await select('scope','usage');
  assert.doesNotMatch(await text(),/10,500/);
  await click(mc('metrics'));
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
  await paint();
  assert(!await get(mc('compare'),'parentElement.open'));
  await click(usageTab);
  await paint();
  await checkUsage();
  await push(two);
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
  const diagnostics=()=>page('Object.fromEntries([...'+q('.pt-stat-info dl')+'.children].map(pair=>[pair.firstChild.textContent,pair.lastChild.textContent]))');
  const totals=await diagnostics();
  assert.equal(totals['Token 合计'],'10,500');
  assert.equal(totals['缓存写入'],'20');
  assert.equal(totals['已确认压缩'],'0');
  assert.equal(two.localStats.total.missing,0);
  assert.equal(two.localStats.total.zero,0);
  assert(!('缺缓存' in totals || '零输入' in totals));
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
  assert.equal((await diagnostics())['缺缓存'],'1');
  assert.equal(await get(pane),'');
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
  assert.equal(await hit(),'0.0%');
  await selectStats('model','gpt-alpha',four);
  assert.equal(await hit(),'—');
  assert(await page(q('.pt-trend')+'===null'));
  await chooseModel();
  assert(!await get(mc('compare'),'parentElement.open'));
  await click(mc('compare'));
  await paint();
  const changes=await page('[...'+q(mc('change'))+'.options].map(o=>o.value)');
  assert.equal(changes.length,3);
  assert.deepEqual(await page('[...'+q(mc('change'))+'.options].map(o=>o.textContent.split(" · ").at(-1))'),
    ['仅换模型','仅调档位','模型与档位变化']);
  assert(await visible(older) && await visible(newer));
  assert(await get(newer,'disabled') && !await get(older,'disabled'));
  await page(q(older)+'.click()');
  assert.equal(await get(mc('change'),'value'),changes[0]);
  await click(older);
  assert.equal(await get(mc('change'),'value'),changes[1]);
  assert.deepEqual(await rates(),['10.0%','0.0%']);
  await page(q(older)+'.focus()');await key('Enter',13);
  assert(await get(older,'disabled') && !await get(newer,'disabled'));
  assert.equal(await get(mc('change'),'value'),changes[2]);
  assert(await get(mc('change'),'matches(":focus")'));
  await click(newer);await click(newer);
  assert.equal(await get(mc('change'),'value'),changes[0]);
  assert(await get(newer,'disabled'));
  ok('switch type, scope, full accessible descriptions, trusted previous and next changes and keyboard boundaries');
  assert.deepEqual(await rates(),['0.0%','—']);
  assert.deepEqual(await rates('title'),['0.00%','—']);
  assert.match(await get('.mc-diff'),/命中率不可比/);
  assert.match(await text(),/缓存或用量缺报/);
  await explainRate(/缺少可核实的整轮输出或完成耗时/);
  assert.deepEqual(await colors(),[['neutral',sub],['neutral',sub],['neutral',sub]]);
  await select('change',changes[1]);
  assert.match(await text(),/low/);
  assert.match(await text(),/跨压缩/);
  assert.match(await text(),/窗口容量变化/);
  assert.match(await text(),/30 分钟/);
  assert.deepEqual(await rates(),['10.0%','0.0%']);
  assert.deepEqual(await rates('title'),['10.00%','0.00%']);
  assert.deepEqual(await colors(),[['neutral',sub],['neutral',sub],['neutral',sub]]);
  assert.match(await get('.mc-diff'),/可比性有限.*命中率降至零/);
  assert.match(await get('.mc-diff strong','title'),/−10\.00 个百分点/);
  assert.equal(await get('.mc-diff strong','dataset.tone'),'neutral');
  ok('confounded switches keep the measured change but do not imply the new model caused it');
  await select('change',changes.at(-1));
  assert.deepEqual(await rates(),['90.0%','10.0%']);
  assert.deepEqual(await turnRow(),['轮级均速 (tok/s)','40.0','60.0','+20.0']);
  await select('change',changes[0]);
  assert.notEqual(await get(mc('change'),'value'),changes.at(-1));
  ok('calendar-day and model filters distinguish a measured zero from a missing cache count, keyboard history remains selectable');
  await push(waiting);
  await click(mc('settings'));
  await paint();
  assert.match(await text(),/gpt-pending/);
  assert.match(await text(),/未观测到同模型请求/);
  assert.match(await text(),new RegExp('最近 '+waiting.modelCache.settings.length+' 条记录'));
  assert.doesNotMatch(await text(),/保留首次时间/);
  await click('[data-panel=settings] .pt-info');
  assert.match(await text(),/保留首次时间.*下次变化.*思考档位/);
  await key('Escape',27);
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
  await checkUsage();
  await chooseModel(true);
  for (const name of ['settings','compare','compare','metrics']) {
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
  await click('.pt-search input');
  await conn.send('Input.insertText',{text:'模型切换与缓存分析'});
  await click('.pt-sec-reset');
  await click('.pt-search-clear');
  const only=await widget.pulse();
  assert(only.active && only.id===a && only.settings.modelCache);
  assert(!['context','usage','compaction','speed','quota','sidebar'].some(key=>only.settings[key]));
  await click.reopen();
  await push(two);
  assert(await visible(pane));
  assert(!await visible('.overview-tab') && !await visible('.pt-stats'));
  assert.equal((await widget.pulse()).statsQuery,null);
  assert.match(await text(),/gpt-beta/);
  assert.doesNotMatch(await get(pane),/速度已关闭|轮级均速|tok\/s/);
  assert.deepEqual(await page('[...'+q(core)+'.rows].map(r=>r.cells[0].textContent)'),
    ['缓存读取','未缓存输入','输出 Token']);
  assert.deepEqual(await rates(),['90.0%','10.0%']);
  assert.equal(await get(core,'querySelector(".pt-info")'),null);
  checkRows(await measure());
  ok('isolated module reset activates the analysis-only reader from full disable without altering the sidebar or enabling other modules');
  await click.settings();
  await click('.hub-stats');
  await paint();
  assert(await visible(pane) && await fit());
  assert(!await visible('.pt-stats'));
  assert.equal(await page(q(usageTab)+'?.checkVisibility()||false'),false);
  assert.equal((await widget.pulse()).statsQuery,null);
  assert.deepEqual(await rates(),['90.0%','10.0%']);
  assert.doesNotMatch(await get(pane),/速度已关闭|轮级均速|tok\/s/);
  assert.deepEqual(await page('[...'+q(core)+'.rows].map(r=>r.cells[0].textContent)'),
    ['缓存读取','未缓存输入','输出 Token']);
  await click('.hub-settings');
  await module('config');
  const exported=JSON.parse(await downloadPreferences(conn,click));
  await click('.pt-import-toggle');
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

  const saved=widget.config,well=app+'.querySelector(".well")',side=app+'.querySelector("aside")';
  const styles=await page('['+[well,side,app].join(',')+'].map(n=>n.style.cssText)');
  const slug='m'.repeat(48);
  const unmeasured=snapshot(a,(first+second+noRequest+third+fourth).replaceAll('gpt-alpha',slug));
  const conflict=snapshot(a,first+second+replay.replace('gpt-beta','gpt-delta'));
  assert.equal(conflict.modelCache.excluded,1);
  assert.equal(conflict.modelCache.conflicts,1);
  async function verifyCards(language,dark) {
    const en=language==='en',accentTheme=dark?'violet':'blue';
    assert(await widget.remove());
    await page(well+'.style.cssText="zoom:1;color:'+(dark?'#ededed':'#23252b')+'"');
    await resize(1180,850);
    widget.config={...saved,settings:{...saved.settings,accentTheme},privacy:{...saved.privacy,language}};
    assert(await widget.mount());
    await push(snapshot(a,modelExample(a).head));
    await click.openHub();
    await click('.hub-stats');
    await checkUsage();
    await chooseModel();
    assert.match(await text(),en?/No model or effort changes/:/暂无模型或档位切换/);
    await push(conflict);
    assert.match(await text(),en?/Excluded 1 .*including 1 conflict/:/已排除 1 条（含冲突 1 条）/);
    assert(await visible('.mc-status'));
    assert.equal(await page(q('.mc-card')),null);
    await push(unmeasured);
    assert.equal(await page(q('.mc-status')),null);
    assert.equal(await get(modelTab),en?'Model and effort':'模型与档位');
    assert.equal(await get(older,'ariaLabel'),en?'Previous change':'上一次变化');
    assert.equal(await get(newer,'ariaLabel'),en?'Next change':'下一次变化');
    assert.match(await get(hint),en?/each full turn/:/各自所在整轮/);
    assert((await get(mc('change'),'title')).includes(slug));
    assert(!(await get(mc('change'),'selectedOptions[0].textContent')).includes(slug));
    await click(mc('metrics'));
    await click(mc('settings'));
    await paint();
    assert.deepEqual(await rates(),['0.0%','—']);
    assert.deepEqual(await rates('title'),['0.00%','—']);
    assert.match(await text(),en?/Missing cache or usage data/:/缓存或用量缺报/);
    assert.match(await text(),en?/No comparable hit rate/:/命中率不可比/);
    assert.match(await text(),en?/Settings evidence/:/设置依据/);
    assert.match(await text(),en?/No matching request observed/:/未观测到同模型请求/);
    assert.doesNotMatch(await get(pane),/private-|MUST_NOT_RENDER|aaaaaaaa-/);
    for (const [width,dpr=1,zoom=1] of [[1180],[443,2,1.1],[400,1.5,1.25],[375],[355],[340],[320]]) {
      await page(well+'.style.zoom='+zoom);
      await resize(width,850,dpr);
      await widget.pulse();
      await paint();
      const sample=await page(`(()=>{
        const r=${root}, p=r.querySelector('.panel'), m=r.querySelector('.model-cache-details');
        const cards=[...m.querySelectorAll('.mc-card')], bounds=p.getBoundingClientRect();
        const rects=cards.map(n=>n.getBoundingClientRect());
        const visible=n=>n.checkVisibility({opacityProperty:true,visibilityProperty:true});
        const attrs=['aria-description','aria-label','aria-valuetext','title','placeholder','data-help'];
        const blocks=[p,r.querySelector('.content'),m,...r.querySelectorAll('.hub-session-row,.hub-session-tabs,.hub-session-tabs button:not([hidden])'),...m.querySelectorAll(
          'summary,select,button,.mc-choices,.mc-section,.mc-result,.mc-flags,.mc-warning,.mc-diff,.mc-cards,.mc-card,.mc-model,.mc-top,.mc-rate,.mc-log,.mc-note,.mc-table,th,td')];
        return {width:innerWidth,dpr:devicePixelRatio,zoom:p.currentCSSZoom,dark:p.classList.contains('dark'),
          accent:r.host.dataset.accent,page:document.documentElement.scrollWidth-document.documentElement.clientWidth,
          font:parseFloat(getComputedStyle(p).fontSize),
          failed:blocks.filter(n=>{
            const b=n.getBoundingClientRect();
            return !visible(n) || !b.width || b.left<bounds.left-1 || b.right>bounds.right+1 ||
              n.scrollWidth>n.clientWidth+1 || parseFloat(getComputedStyle(n).fontSize)<12;
          }).map(n=>[n.className||n.tagName,n.scrollWidth,n.clientWidth]),
          captions:cards.map(c=>c.querySelector('.mc-top span').textContent),
          labels:cards.map(c=>c.querySelector('.mc-model').innerText),
          tracks:cards.map(c=>[c.querySelector('.mc-track').classList.contains('mc-missing'),
            c.querySelector('.mc-track i')?.style.width??null]),
          stacked:rects.length===2 && rects[0].bottom<rects[1].top && rects.every(b=>Math.abs(b.width-m.getBoundingClientRect().width)<1),
          paired:rects.length===2 && rects[0].right<rects[1].left && rects[0].top===rects[1].top,
          chinese:/[\u3400-\u9fff]/.test(m.innerText+[...m.querySelectorAll('*')].filter(visible)
            .flatMap(n=>attrs.map(a=>n.getAttribute(a))).join(''))};
      })()`);
      const why=[language,width,zoom,JSON.stringify(sample)].join(' ');
      assert.deepEqual([sample.width,sample.dpr,sample.dark,sample.accent],[width,dpr,dark,accentTheme],why);
      assert(sample.font>=14 && sample.page<=1 && Math.abs(sample.zoom-zoom)<.001,why);
      assert.deepEqual(sample.failed,[],why);
      assert.equal(sample.chinese,!en,why);
      assert.deepEqual(sample.captions,en?['Before','After']:['切换前','切换后'],why);
      assert.deepEqual(sample.labels,['gpt-beta · low',slug+' · low'],why);
      assert.deepEqual(sample.tracks,[[false,'0%'],[true,null]],why);
      assert(width===1180?sample.paired:sample.stacked,why);
    }
    await explainRate(en?/full output or duration could not be verified/:/缺少可核实的整轮输出或完成耗时/);
    const help='[data-panel=settings] .pt-info';
    await click(help);
    assert.match(await text(),en?/Consecutive identical settings keep the first timestamp/:/保留首次时间/);
    await key('Escape',27);
    assert(await get(help,'matches(":focus")'));
    assert.equal(await get(help,'getAttribute("aria-expanded")'),'false');
    assert(await fit());
    ok('session comparison and diagnostics preserve long labels, zero vs missing and conflict notices at 320–1180px · '+language+' '+accentTheme);
  }
  try {
    await page(app+'.style.setProperty("--rail","0px");'+side+'.style.visibility="hidden"');
    for(const language of ['zh-CN','en'])for(const dark of [false,true])await verifyCards(language,dark);
  } finally {
    widget.config=saved;
    for(const [i,node] of [well,side,app].entries())await page(node+'.style.cssText='+JSON.stringify(styles[i]));
    await resize(1160,860);
  }
}
