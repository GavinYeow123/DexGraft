import {afterPaint} from './browser-driver.mjs';
import {checkInputBoundary} from './modules.mjs';
import assert from 'node:assert/strict';
import {readFile,mkdir,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {sampleLog} from './insights-layout.mjs';
import {delay,readAssets} from '../src/bridge.mjs';
import {summarize} from '../src/local-stats.mjs';
import {currentOverview} from '../src/overview.mjs';
import {priceOverview} from '../src/cost.mjs';
import {bundled} from '../src/price-feed.mjs';

export async function checkStats({widget,conn,page,click,ok,resize,snap,q,ids,app,measure,checkRows,dir}) {
  const [a,b]=ids;
  const folder=join(dir,'stats-test');
  await mkdir(folder);
  await conn.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:folder});
  const l=sampleLog(a);
  const get=(selector,field='textContent')=>page(q(selector)+'.'+field);
  const push=async (source=l)=>{
    const p=await widget.pulse();
    assert.equal(p.id,a);
    const s=source.view(p.statsQuery);
    assert(await widget.update(a,s,p.settings,p.epoch));
    await afterPaint(conn,110);
    return s.localStats;
  };
  const key=async(key,code)=>{
    for (const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',{type,key,code:key===' '?'Space':key,windowsVirtualKeyCode:code,
      ...(type==='keyDown' && key==='Enter'?{text:'\r'}:{})});
  };
  const choose=async (name,keyName='ArrowDown')=>{
    await page(q('[data-stat='+name+']')+'.focus()');
    await key(keyName,keyName==='End'?35:40);
    return await push();
  };
  const readout=()=>get('.pt-stats','innerText');
  const preview=()=>get('.pt-preview textarea','value');
  const focused=selector=>page(q(selector)+'.matches(":focus")');
  async function checkExportContrast() {
    const well=app+'.querySelector(".well")',saved=await page(well+'.style.color');
    const move=(x,y)=>conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    const luminance=rgb=>{
      const [r,g,b]=rgb.match(/\d+/g).map(n=>n/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
      return .2126*r+.7152*g+.0722*b;
    };
    try {
      for (const dark of [false,true]) {
        await page(well+'.style.color="'+(dark?'#ededed':'#23252b')+'"');
        await widget.pulse();
        assert.equal(await get('.panel','classList.contains("dark")'),dark);
        const {x,y}=await page(`(()=>{
          const b=${q('.pt-confirm')};
          b.scrollIntoView({block:'nearest',behavior:'instant'});
          const r=b.getBoundingClientRect();
          return {x:r.left+r.width/2,y:r.top+r.height/2};
        })()`);
        for (const hover of [false,true]) {
          if (hover) await move(x,y); else await move(1,1);
          const [hit,fg,bg]=await page(`(()=>{
            const b=${q('.pt-confirm')},s=getComputedStyle(b);
            return [b.matches(':hover'),s.color,s.backgroundColor];
          })()`);
          assert.equal(hit,hover);
          const [lo,hi]=[fg,bg].map(luminance).sort((a,b)=>a-b);
          assert((hi+.05)/(lo+.05)>=4.5,`Export contrast: ${fg} on ${bg}, hover=${hover}`);
        }
      }
    } finally {
      await move(1,1);
      await page(well+'.style.color='+JSON.stringify(saved));
      await widget.pulse();
    }
  }
  async function help(selector,pattern) {
    const button=selector+' .pt-info';
    await page(q(button)+'.focus()');
    const target='#'+await get(button,'getAttribute("aria-controls")');
    assert.equal(await get(button,'getAttribute("aria-expanded")'),'false');
    assert(await get(target,'hidden'));
    await key('Enter',13);
    assert.equal(await get(button,'getAttribute("aria-expanded")'),'true');
    assert.equal(await get(button,'getAttribute("aria-describedby")'),target.slice(1));
    assert(await get(target,'checkVisibility()'));
    assert.match(await get(target),pattern);
    await key('Escape',27);
    assert(await get(target,'hidden') && await focused(button));
  }
  async function checkPreviewKeys() {
    assert(await page(`(()=>{
      const field=${q('.pt-preview textarea')},code=field.parentElement,style=getComputedStyle(code);
      const line=parseFloat(getComputedStyle(field).lineHeight),n=field.clientHeight/line;
      const room=code.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom);
      return Math.abs(n-Math.round(n))<.1 && room-field.clientHeight<line+1 &&
        room>=field.clientHeight-1 && ${q('.pt-export-actions')}.getBoundingClientRect().top>=field.getBoundingClientRect().bottom;
    })()`),'the preview uses whole lines up to the action bar');
    assert(await focused('.pt-cancel'));
    await key('Tab',9);
    assert(await focused('.pt-copy-export'));
    await key('Tab',9);
    assert(await focused('.pt-confirm'));
    await checkExportContrast();
    await key('Tab',9);
    assert(await focused('.hub-home'),'Tab must wrap to the first visible Hub control');
  }
  async function expand(cls) {
    if (!await get(cls,'open')) await click(cls+' > summary');
  }
  async function download(format) {
    await expand('.pt-export-menu');
    await click('.pt-'+format);
  }
  const fit=async()=>{
    const p=q('.panel');
    assert(await page(p+'.scrollWidth<='+p+'.clientWidth+1'));
    const r=await measure();
    checkRows(r);assert(r.panelFits);
    assert.equal(await get('.panel','dataset.hub'),'stats');
  };
  await resize(1180,940);
  await push();await click('.entry');
  assert.deepEqual((await measure()).hits,[true,true,true]);
  await click.openHub();await click('.hub-stats');
  const d=await push();
  assert.equal(d.total.count,18);
  assert.equal(d.total.samples,16);
  assert.equal(d.total.compactions,2);
  assert.match(await get('.pt-summary'),/Token 合计12\.63万输入 11\.52万 · 输出 1\.11万响应次数18有效整轮 16/);
  assert.equal(await get('.pt-summary > :nth-child(2) .hub-number','title'),'唯一响应 18');
  assert.match(await get('.pt-summary'),/可比 18 \/ 18 · 未缓存 3\.97万/);
  assert.match(await readout(),/命中/);
  assert.doesNotMatch(await readout(),/private-|response_id/);
  assert.equal(await page(q('.pt-trend')+'.childElementCount'),18);
  assert.match(await get('.pt-history'),/近 18 期 · 峰值/);
  const variants=(partial,missing)=>({view(query) {
    const snapshot=l.view(query),s=snapshot.localStats;
    const periods=s.periods.map((x,i)=>({...x,partial:partial && i===0,
      ...(!missing || i!==1?{}:{covered:false,output:null})}));
    return {...snapshot,localStats:{...s,periods}};
  }});
  for(const [partial,missing] of [[false,false],[true,false],[false,true],[true,true]]) {
    await push(variants(partial,missing));
    const legend=await get('.pt-history');
    assert.equal(legend.includes('斜纹'),partial);
    assert.equal(legend.includes('虚线'),missing);
    assert.equal(await page(q('.pt-trend')+'.querySelectorAll("i.partial").length'),Number(partial));
    assert.equal(await page(q('.pt-trend')+'.querySelectorAll("i.missing").length'),Number(missing));
  }
  await push();
  await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:18,y:16});
  await delay(60);await fit();await snap('statistics-060');
  ok('P1 current session daily chart, full count and split model speeds on real parsed records');
  // Same-day sessions use the ledger, not the much smaller recent-request window.
  const slotSource=(length=18,children=false)=>({view(query){
    const base=l.view(query),now=Date.UTC(2026,11,12,3);
    const responses=l.analysis.responses.slice(0,length).map((r,i)=>({...r,
      at:new Date(now+600000*i).toISOString(),agent:children && i===1?'private-child':undefined}));
    const localStats=summarize({...l.analysis,responses,turns:[],installs:[],memo:null,
      agentStatus:children?'ready':undefined},l.modules,query);
    const price=t=>t.count?{count:t.count,priced:t.count,usd:t.output/1000}:null;
    return {...base,localStats,pricing:{fx:7,detail:price(localStats.total),
      detailIntraday:localStats.intraday?.periods.map(price)}};
  }});
  const intra=slotSource(18,true);
  const inspect='.pt-requests',point='.pt-trend button:first-child',slot='.pt-interval';
  await push(slotSource(1));
  assert.equal(await page(q('.pt-trend')+'===null'),true);
  assert(await get(inspect,'checkVisibility()'));
  const daily=await push(intra),bucket=daily.intraday.periods[0];
  assert.equal(daily.total.count,18);
  assert.equal(await get('.pt-trend','childElementCount'),12);
  assert.match(await get('.pt-history'),/15 分钟/);
  assert.equal(await get('.pt-metric-total','ariaPressed'),'true');
  await expand('details.pt-periods');
  assert.equal(await get('details.pt-periods','childElementCount'),13);
  await click(point);
  assert.equal(await get(point,'ariaPressed'),'true');
  await click('details.pt-periods > summary');
  await click('.pt-metric-output');
  assert.equal(await get(point,'ariaPressed'),'true');
  await click('.pt-metric-usd');
  assert.equal(await get('.pt-metric-usd','ariaPressed'),'true');
  assert.match(await get('.pt-trend-axis + .pt-small'),/固定时段.*API 估算/);
  assert.match(await get('.pt-inspect'),/子智能体 1 条.*查看请求.*\(1\)/);
  await click('[data-opt=session-model]');
  await click('[data-opt=session-usage]');await push(intra);
  assert.equal(await get(point,'ariaPressed'),'true');
  await snap('session-intraday-060');
  await page(q(inspect)+'.click()');
  assert(!(await widget.pulse()).requests);
  await click(inspect);
  const request=await click.feature(widget,'request-history');
  assert.equal(request.requests.scope,'thread');
  assert.equal(request.statsQuery,null);
  assert.equal(await get('.hub-return','ariaLabel'),'返回统计');
  const row=(at,agent=false)=>({at:new Date(at).toISOString(),model:'gpt-alpha',usageEffort:'high',
    input:3000,cached:1050,output:300,total:3300,agent});
  const deliverSlice=async(p,rows,total)=>widget.requestReport(p.generation,p.epoch,p.requests.ticket,
    {at:new Date().toISOString(),rows,total,pricing:{fx:7}});
  assert(await deliverSlice(request,[row(bucket.end),row(bucket.start+1,true),row(bucket.start),row(bucket.start-1)],4));
  assert.equal(await page(q('.dg-request-panel')+'.querySelectorAll(".rq-row").length'),1);
  assert.match(await get('.rq-status'),/子智能体/);
  await click('.rq-refresh');
  assert(await deliverSlice(await widget.pulse(),Array.from({length:200},()=>row(bucket.end+1)),210));
  assert.equal(await page(q('.dg-request-panel')+'.querySelectorAll(".rq-row").length'),0);
  assert.match(await get('.rq-status'),/未覆盖/);
  await click('.hub-return');await push(intra);
  assert(await focused(inspect));
  assert.equal(await get(point,'ariaPressed'),'true');
  assert.equal(await get('.pt-metric-usd','ariaPressed'),'true');
  await click('.pt-reset-pin');
  assert.equal(await get(point,'ariaPressed'),'false');
  const longSession={view(query){
    const base=l.view(query),responses=l.analysis.responses.map((r,i)=>i? r:
      {...r,at:new Date(Date.UTC(2026,9,30,4)).toISOString()});
    const localStats=summarize({...l.analysis,responses,memo:null},l.modules,query);
    return {...base,localStats};
  }};
  await push(longSession);
  assert.equal((await widget.pulse()).statsQuery.grain,'week');
  await push(longSession);await push(intra);
  assert.equal((await widget.pulse()).statsQuery.grain,'day');
  await push(intra);
  await page(q(slot)+'.focus()');await key('ArrowDown',40);
  const hourly=await push(intra);
  assert.equal(hourly.intraday.grain,'hour');
  assert.equal(await get('.pt-trend','childElementCount'),3);
  await page(q(slot)+'.focus()');await key('Home',36);await push(intra);
  await click('.pt-metric-total');await click('.pt-week');
  const weekly=await push();
  assert(weekly.periods.at(-1).partial);
  assert.equal(await get('.pt-trend-axis span:last-child'),weekly.periods.at(-1).period+
    (weekly.periods.at(-1).current?'（当期）':'（未完整）'));
  await click('.pt-day');await push();
  await push(longSession);
  assert.equal((await widget.pulse()).statsQuery.grain,'day','a manual day selection overrides the automatic week');
  await push();
  ok('single-slot summary, intraday metrics, partial periods and scoped request round trip retain the pinned point');
  await page(q('.pt-day')+'.focus()');
  await key('End',35);
  assert(await focused('.pt-month'));
  await key('ArrowLeft',37);
  assert(await focused('.pt-week'));
  assert.equal((await widget.pulse()).statsQuery.grain,'day');
  const priced=(usd,count=18)=>({view(query) {
    const snapshot=l.view(query),t=snapshot.localStats.total;
    return {...snapshot,localStats:{...snapshot.localStats,total:{...t,total:105032509,input:47204509,output:57828000}},
      pricing:{fx:7,detail:{count,priced:count,usd,cacheDeltaUSD:.5}}};
  }});
  await push(priced(1));
  assert.equal(await get('.pt-summary.hub-cards','childElementCount'),4);
  assert.equal(await get('.pt-summary','getBoundingClientRect().height'),await get('.pt-summary .hub-card','getBoundingClientRect().height'));
  assert.match(await get('.pt-summary'),/4720\.45万.*5782\.80万/);
  assert.equal(await get('.pt-summary .hub-number','title'),'105,032,509 Token');
  assert.equal(await get('.pt-summary .hub-copy','title'),'输入 47,204,509 Token · 输出 57,828,000 Token');
  assert.match(await get('.pt-stats-cost'),/已计价 18 \/ 18 次/);
  assert.match(await get('.pt-summary .hub-saving'),/缓存价差/);
  assert.doesNotMatch(await get('.pt-stats-cost','innerText'),/非实际账单/);
  assert.match(await get('.pt-stats-cost','title'),/筛选范围.*非实际账单/);
  const trend='.pt-trend button',firstPoint=trend+':first-child',readPoint=()=>get('.pt-trend-axis + .pt-small');
  assert.equal(await page(q('.hub-session-row .hub-global,.hub-session-row input,.pt-stats .hub-agents')),null,'no children and no duplicate global editor');
  assert.equal(await page('[...'+q('.pt-trend')+'.children].filter(b=>b.tabIndex===0).length'),1);
  await page(q(firstPoint)+'.click()');
  assert.equal(await get(firstPoint,'ariaPressed'),'false');
  await click(firstPoint);
  assert.equal(await get(firstPoint,'ariaPressed'),'true');
  const pinned=await readPoint();
  assert(pinned.includes(d.periods[0].period) && pinned.includes('固定时段'));
  await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:12,y:12});
  assert.equal(await readPoint(),pinned);
  await key('ArrowRight',39);
  assert((await readPoint()).includes(d.periods[1].period));
  await key('Tab',9);
  assert(!await get('.pt-trend','matches(":focus-within")'));
  assert.equal(await readPoint(),pinned);
  await push(priced(2));
  assert.equal(await readPoint(),pinned);
  await page(q(firstPoint)+'.focus()');
  await key('Escape',27);
  assert.equal(await get('.panel','dataset.hub'),'stats');
  assert.equal(await get(firstPoint,'ariaPressed'),'false');
  await key('End',35);
  await key('Enter',13);
  assert.equal(await get(trend+':last-child','ariaPressed'),'true');
  await key('Enter',13);
  assert.equal(await get(trend+':last-child','ariaPressed'),'false');
  await push(priced(1));
  ok('current-session trend has one Tab stop and trusted pins survive pointer exit, keyboard preview and re-pricing');
  const originalCurrency=(await widget.pulse()).settings.currency;
  assert(['USD','CNY'].includes(originalCurrency));
  const cur=code=>'.pt-summary [data-opt="currency-'+code+'"]';
  const switchTo=originalCurrency==='USD'?'CNY':'USD';
  await click(cur(switchTo));
  assert.equal(await get('.pt-stats-cost .hub-number'),switchTo==='CNY'?'¥7.00':'$1.00');
  assert(await focused(cur(switchTo)));
  await click(cur(originalCurrency));
  await page(q('.pt-trend')+'.dataset.probe="retained"');
  await push(priced(1));
  assert.equal(await get('.pt-trend','dataset.probe'),'retained');
  await push(priced(2));
  assert.equal(await get('.pt-stats-cost .hub-number'),originalCurrency==='CNY'?'¥14.00':'$2.00');
  await push(priced(2,17));
  assert.equal(await get('.pt-summary','childElementCount'),3);
  assert(await page(q('.pt-stats-cost')+'===null'));
  await push();
  ok('session cards share the overview style, compact counts retain precise titles, unchanged delivery preserves nodes, quotes follow currency and coverage');
  const choice='.pt-breakdown > button';
  const byGroup={view(query){
    const snapshot=l.view(query);
    return {...snapshot,pricing:{fx:7,detail:{count:18,priced:17,usd:4},
      detailGroups:[{count:14,priced:14,usd:1},{count:4,priced:3,usd:3}]}};
  }};
  await push(byGroup);
  const order=async(k,n,field)=>{
    await page(q('.pt-order')+'.focus()');await key(k,n);
    assert.equal(await get('.pt-order','value'),field);
    assert(await focused('.pt-order'));
  };
  const cell=i=>get(choice+' span:nth-child('+i+')');
  assert.equal(await cell(1),'gpt-beta / max');
  assert.equal(await cell(3),'79.5%');
  await order('ArrowDown',40,'output');
  assert.equal(await cell(3),'83.0%');
  await order('ArrowDown',40,'hitPct');
  assert.equal(await cell(3),'79.5%');
  await order('ArrowDown',40,'usd');
  assert.equal(await cell(1),'gpt-alpha / high');
  assert.equal(await cell(2),originalCurrency==='USD'?'$3.00 *':'¥21.00 *');
  assert.equal(await cell(3),'75.0%');
  assert.match(await readout(),/仅部分计价.*按已计价小计计算占比/);
  await click('.pt-detail-toggle');
  assert.match(await get(choice+' .pt-group-info'),/未缓存输入 8,702 · 单轮峰值 57\.7 tok\/s.*已计价 3 \/ 4 次/);
  assert.equal((await widget.pulse()).statsQuery.model,'');
  await click('.pt-detail-toggle');await order('Home',36,'total');
  await push();
  assert.equal(await page(q('.pt-order option[value=usd]')+'===null'),true);
  ok('model sorting uses matching denominators, associates quotes before sort and never applies a model filter');
  assert.equal(await page(q('.pt-breakdown')+'.querySelectorAll("button").length'),d.groups.length);
  const periods='details.pt-periods';
  await expand(periods);
  const sizes=await page(`(()=>{
    const head=getComputedStyle(${q('.hub-head')});
    const rows=[${q(periods)},${q('.pt-breakdown')}].map(el=>[getComputedStyle(el).maxHeight,
      el.scrollHeight-el.clientHeight,el.childElementCount]);
    return {rows,border:head.borderBottomWidth,sticky:head.position};
  })()`);
  assert.deepEqual(sizes,{rows:[['none',0,d.periods.length+1],['none',0,d.groups.length+1]],border:'1px',sticky:'sticky'});
  await click(periods+' > summary');
  ok('Hub statistics expand in the panel scroll area below a separated sticky header');
  const first=d.groups[0];
  assert.match(await get(choice,'getAttribute("aria-label")'),/响应 .*输出 .*命中率/);
  await page(q(choice)+'.click()');
  assert.equal((await widget.pulse()).statsQuery.model,'');
  await page(q(choice)+'.focus()');
  await key('Enter',13);
  const chosen=await push();
  assert.equal(chosen.query.model,first.model);
  assert.equal(chosen.query.effort,first.effort);
  assert.equal(await get(choice,'getAttribute("aria-pressed")'),'true');
  await page(q(choice)+'.focus()');
  await key(' ',32);
  const cleared=await push();
  assert.equal(cleared.query.model,'');
  assert.equal(cleared.query.effort,'');
  ok('model rows use native keyboard buttons with spoken values and trusted activation');
  await resize(1010,470);
  const second=choice+':nth-of-type(2)';
  const scroll=()=>get('.panel','scrollTop');
  const initial=await page(`(()=>{
    const row=${q(second)},toolbar=${q('.pt-grain')},panel=${q('.panel')};
    toolbar.dataset.probe='retained';
    row.focus();
    panel.scrollTop=100;
    return {top:panel.scrollTop,model:row.firstChild.textContent};
  })()`);
  assert(initial.top>0);
  await key('Enter',13);
  assert.equal(await scroll(),initial.top);
  assert.match(await readout(),/正在汇总当前会话/);
  assert.equal(await page(q('.pt-summary,.pt-trend,.pt-breakdown,.pt-export-menu')),null);
  await push();
  assert(await focused(choice));
  assert.equal(await get(choice+' > span'),initial.model);
  assert.equal(await scroll(),initial.top);
  await key('Enter',13);
  await push();
  assert(await focused(second));
  assert.equal(await scroll(),initial.top);
  await page(q('.pt-week')+'.focus({preventScroll:true})');
  await key('Enter',13);
  assert.equal(await get('.pt-grain','dataset.probe'),'retained');
  assert.equal(await scroll(),initial.top);
  await push();
  assert.equal(await get('.pt-grain','dataset.probe'),'retained');
  assert(await focused('.pt-week'));
  assert.equal(await scroll(),initial.top);
  assert.equal(await get('.pt-stats','style.minHeight'),'');
  await click('.pt-day');
  await push();
  await resize(1180,940);
  ok('session grain controls, scroll and model focus persist while stale summary and export are withdrawn');
  for(const [grain,n] of [['week',3],['month',2],['day',18]]){
    await click('.pt-'+grain);
    const data=await push();
    assert.equal(data.periods.length,n);
    assert.equal(data.periods.reduce((sum,g)=>sum+g.output,0),d.total.output);
    assert.equal(await page(q('.pt-trend')+'.childElementCount'),n);
  }
  ok('P1 weekly Monday and natural month totals equal daily totals after repeated UI switches');
  assert(!await get('.pt-filter-menu','open'));
  assert(!await get('.pt-export-menu','open'));
  const beforeMenu=await get('.pt-summary','getBoundingClientRect().top');
  await expand('.pt-export-menu');
  assert.equal(await get('.pt-summary','getBoundingClientRect().top'),beforeMenu);
  assert(await page(q('.pt-json')+'.checkVisibility()'));
  await key('Escape',27);
  assert(!await get('.pt-export-menu','open'));
  assert.equal(await get('.panel','dataset.hub'),'stats');
  assert(!await get('.pt-stat-info','open'));
  assert.equal(await get('.hub-home'),'概览');
  assert.equal(await get('.hub-home','getAttribute("aria-pressed")'),'false');
  assert.equal(await get('.hub-inner > .hub-tabs .hub-stats'),'会话分析');
  assert.equal(await get('.hub-stats','getAttribute("aria-pressed")'),'true');
  assert(await page(q('.model-cache-tab')+'===null'));
  await expand('.pt-filter-menu');
  await help('.pt-filter-menu',/最近记录目录.*本机时区.*周一/);
  let filtered=await choose('model');
  assert.equal(filtered.query.model,'gpt-alpha');assert.equal(filtered.total.count,4);
  assert.equal(filtered.total.compactions,null);assert(filtered.total.rate>0);
  assert.equal(filtered.query.effort,'');
  assert.equal(await get(choice,'ariaPressed'),'false');
  await click(choice);
  const precise=await push();
  assert.equal(precise.query.model,'gpt-alpha');
  assert.equal(precise.query.effort,'high');
  assert.match(await get('.pt-requests'),/查看请求/);
  assert.equal(await get(choice,'ariaPressed'),'true');
  await click(choice);
  assert.equal((await push()).query.model,'');
  filtered=await choose('model');
  assert.equal(filtered.query.model,'gpt-alpha');
  ok('a model-only filter narrows to the chosen effort before an exact match can clear it');
  filtered=await choose('effort');assert.equal(filtered.query.effort,'high');
  filtered=await choose('project');assert.equal(filtered.query.project,'current');
  assert.equal(filtered.total.count,2);
  assert(await get('.pt-requests','hidden'));
  assert.match(await get('.pt-inspect'),/目录筛选无法对应请求/);
  await click('.pt-filter-menu > summary');
  assert(!await get('.pt-filter-menu','open'));
  assert.equal(await get('.pt-filter-menu > summary'),'筛选 (3)');
  assert.match(await get('.pt-chips','innerText'),/gpt-alpha[\s\S]*high[\s\S]*当前目录/);
  assert(await page(q('.pt-clear')+'.checkVisibility()'));
  await expand('.pt-stat-info');
  assert.match(await readout(),/不能归属/);
  assert.match(await readout(),/Token 合计/);
  assert.match(await readout(),/缓存写入/);
  assert.match(await readout(),/可比输入加权/);
  assert.doesNotMatch(await readout(),/按筛选后的普通响应汇总/);
  const columns=()=>page('getComputedStyle('+q('.pt-stat-info dl')+').gridTemplateColumns.split(" ").length');
  assert.equal(await columns(),2);
  assert.doesNotMatch(await get('.pt-stat-info'),/会话排除 0|未归属轮 0|省略早期周期 0/);
  ok('single stats navigation keeps applied filters and clear visible when collapsed, details cover filtered usage and attribution');
  await download('json');
  const frozen=await preview();
  assert.equal(await get('.pt-export-actions .pt-small'),'当前会话');
  assert.equal((await get('.pt-preview','innerText')).match(/\d+ 行（含合计）/g)?.length,1);
  assert.doesNotMatch(await get('.pt-export-actions .pt-small'),/\d+ 行/);
  assert(await get('.pt-preview textarea','clientHeight')>250);
  assert.equal(await page('getComputedStyle('+q('.pt-export-actions')+').position'),'sticky');
  await checkPreviewKeys();
  assert.equal(JSON.parse(frozen).统计[0].响应数,2);
  assert.doesNotMatch(frozen,/private-|usage|response_id|thread_id|cwd|windows/);
  assert.match(await readout(),/中文字段/);
  assert.match(await readout(),/仅含统计，不含对话正文/);
  assert.match(await readout(),/快照已固定/);
  assert.doesNotMatch(await readout(),/空值表示/);
  await help('.pt-preview',/空值表示.*缺测.*关闭.*归属/);
  assert.equal(await preview(),frozen);
  await snap('preview-060');
  const newer=sampleLog(a);
  newer.apply({type:'compacted',timestamp:'2026-12-12T05:00:00Z',payload:{compaction_response_id:'private-response-15'}});
  assert.equal((await push(newer)).total.count,1);
  assert.equal(await preview(),frozen);
  await click('.pt-export-language');
  assert.equal(JSON.parse(await preview()).Statistics[0].Responses,2);
  await click('.pt-export-language');
  assert.equal(await preview(),frozen);
  await click('.pt-cancel');
  assert(await focused('.pt-export-menu > summary'));
  assert.deepEqual(await readdir(folder),[]);
  await push();
  ok('P1 trusted model, effort and directory filters, frozen JSON preview, late retraction and cancel without a file');
  async function confirmDownload(f,destination) {
    await download(f);
    const text=await preview();
    await page(q('.pt-confirm')+'.click()');
    assert(!(await readdir(destination)).some(name=>name.endsWith('.'+f)));
    await click('.pt-confirm');
    const actual=await savedBytes(f,destination);
    // A textarea exposes normalized LF. The frozen CSV bytes use CRLF and a BOM.
    assert.equal(actual,f==='csv'?text.replaceAll('\n','\r\n'):text);
    return actual;
  }
  async function savedBytes(f,destination) {
    let path;
    for (let n=0;n<60;n++) {
      const name=(await readdir(destination)).find(x=>x.endsWith('.'+f));
      if (name) { path=join(destination,name);break; }
      await delay(50);
    }
    assert(path,'no '+f+' download');
    return readFile(path,'utf8');
  }
  async function directDownload(f,parent,expected,english=false) {
    const target=join(parent,'direct-'+f);
    await mkdir(target,{recursive:true});
    await conn.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:target});
    try {
      await expand('.pt-export-menu');
      const selector='.pt-save-'+f;
      assert.equal(await get(selector),(english?'Download ':'下载 ')+f.toUpperCase());
      assert.match(await get('.pt-brief-scope','innerText'),english?/Statistics only, no chat text/:/仅含统计，不含对话正文/);
      await page(q(selector)+'.click()');
      assert(await get('.pt-export-menu','open'));
      assert.deepEqual(await readdir(target),[]);
      if(f==='json'){
        await page(q(selector)+'.focus()');
        await key('Enter',13);
      } else await click(selector);
      assert(!await get('.pt-export-menu','open'));
      assert(await focused('.pt-export-menu > summary'));
      assert.equal(await page(q('.pt-preview')),null);
      assert.match(await get('.hub-brief'),english?/Download requested/:/已请求下载/);
      assert.equal(await savedBytes(f,target),expected);
      assert.equal((await readdir(target)).length,1);
    } finally {
      await conn.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:parent});
    }
  }
  for(const f of ['json','csv']) {
    const actual=await confirmDownload(f,folder);
    if (f==='csv') assert(actual.startsWith('\ufeff') && actual.includes('整轮均速'));
    else assert.deepEqual(JSON.parse(actual),JSON.parse(frozen));
    await click('.pt-cancel');
    ok('P1 '+f.toUpperCase()+' confirmed browser download in disposable profile matches frozen preview bytes');
    await directDownload(f,folder,actual);
  }
  ok('one-step session JSON and CSV downloads match both confirmed files byte for byte');
  assert(await widget.evaluate(`(()=>{
    const calls=globalThis.sessionCopies=[];
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText(text){
        calls.push(text);
        if(calls.length===1)return Promise.resolve();
        if(calls.length===2)return Promise.reject(Error('denied'));
        return new Promise((_,reject)=>{globalThis.rejectBrief=reject;});
      }
    }});
    return Object.hasOwn(navigator,'clipboard');
  })()`));
  try {
    await expand('.pt-export-menu');
    await page(q('.pt-markdown')+'.click()');
    assert.equal(await widget.evaluate('sessionCopies.length'),0);
    await click('.pt-markdown');
    const text=await widget.evaluate('sessionCopies[0]');
    assert.match(text,/^### DexGraft 用量简报[\s\S]*模型 gpt-alpha.*档位 high.*当前目录[\s\S]*响应次数 2/);
    assert.doesNotMatch(text,/private-|response_id|thread_id|cwd|windows/);
    assert.match(await get('.hub-brief'),/已复制 Markdown 简报/);
    assert(await focused('.pt-export-menu > summary'));
    await expand('.pt-export-menu');await click('.pt-markdown');
    assert.equal(await preview(),text);
    assert(await get('.pt-preview textarea','readOnly'));
    assert.equal(await get('.pt-preview textarea','selectionStart'),0);
    assert.equal(await get('.pt-preview textarea','selectionEnd'),text.length);
    assert.match(await get('.pt-preview'),/Ctrl\+C/);
    assert.equal(await page(q('.pt-preview .pt-confirm')),null);
    await key('Escape',27);
    assert(await focused('.pt-export-menu > summary'));
    await expand('.pt-export-menu');await click('.pt-markdown');
    assert.equal(await widget.evaluate('sessionCopies.length'),3);
    assert.equal((await push(newer)).total.count,1);
    await widget.evaluate('rejectBrief()');
    assert.equal(await page(q('.pt-preview,.hub-brief')),null);
    await push();
    ok('filtered session brief requires trusted input, selects a fallback and drops late denials after a new snapshot');
  } finally {
    assert(await widget.evaluate('delete navigator.clipboard && delete globalThis.sessionCopies && delete globalThis.rejectBrief'));
  }
  await expand('.pt-filter-menu');
  await choose('model','End');
  const empty=await push();
  assert.equal(empty.total.count,0);
  assert.match(await get('.pt-range'),/无匹配记录/);
  assert(await get('.pt-clear','checkVisibility()'));
  await download('json');
  assert.equal(JSON.parse(await preview()).统计[0].响应数,0);
  await click('.pt-cancel');await click('.pt-clear');
  assert.equal((await push()).total.count,18);
  await expand('.pt-filter-menu');
  for(const k of ['from','to'])await checkInputBoundary(page,q('[data-stat='+k+']'));
  await page(q('[data-stat=from]')+'.value="2026-11-26"');
  await page(q('[data-stat=from]')+'.focus()');
  await key('ArrowUp',38);
  await key('Tab',9);
  const p=await widget.pulse();
  assert(p.statsQuery.from);
  const ranged=await push();
  assert.equal(ranged.query.from,p.statsQuery.from);
  await click('.pt-clear');await push();
  ok('P1 empty export and date input, clear restores all response rows');
  await page(app+'.querySelector(".well").style.zoom="1.1"');
  await page(app+'.style.setProperty("--rail","0px")');
  await page(app+'.querySelector("aside").style.visibility="hidden"');
  await resize(443,890,2);await widget.pulse();await fit();
  const agents=agentStatus=>({view(query) {
    const snapshot=l.view(query),extra=l.analysis.responses.slice(0,2).map((r,i)=>({...r,agent:'private-'+i,project:'unknown'}));
    const analysis={...l.analysis,agentStatus,responses:[...l.analysis.responses,...extra]};
    const localStats=summarize(analysis,l.modules,query);
    const cost={count:1,priced:1,usd:.25};
    return {...snapshot,localStats,pricing:{fx:7,detailPrimary:{count:18,priced:18,usd:1},
      detailAgents:[cost,cost],detailDescendants:{count:2,priced:2,usd:.5}}};
  }});
  const gaps={view(query){
    const snapshot=l.view(query),localStats={...snapshot.localStats,conflicts:1,excluded:2,unplaced:3,
      unassigned:4,omitted:5,groupsOmitted:6,optionsOmitted:7};
    return {...snapshot,localStats};
  }};
  await push(gaps);
  const omitted=/会话排除 2.*冲突 1.*缺时间 3.*未归属轮 4.*早期周期 5.*分布行 6.*筛选项 7.*合计含省略项/;
  assert.match(await get('.pt-range','innerText'),omitted);
  await download('csv');
  assert.match(await readout(),omitted);
  await fit();
  await click('.pt-cancel');
  await push(agents('pending'));
  assert.equal(await page(q('.pt-export-menu')+'===null'),true);
  assert.match(await readout(),/正在核对子智能体/);
  const combined=await push(agents('partial'));
  assert.equal(combined.total.count,20);
  assert.match(await readout(),/记录不完整/);
  await expand('.pt-agent-usage');await fit();
  assert.match(await readout(),/子智能体 2/);
  assert.match(await readout(),/各级子智能体/);
  assert.match(await readout(),/整轮速度和压缩仅统计本会话/);
  await help('.pt-agent-usage',/序号仅用于本次汇总/);
  await expand('.pt-stat-info');
  assert.equal(await columns(),1);
  await fit();
  assert.doesNotMatch(await readout(),/private-/);
  await download('json');
  const split=JSON.parse(await preview());
  assert.equal(split.子智能体数,2);
  assert.equal(split.统计.at(-1)['API 估算（USD）'],.25);
  assert.doesNotMatch(await preview(),/private-/);
  await click('.pt-cancel');
  assert.match(await get('.pt-summary'),/主会话整轮 16/);
  const agentSelector=q('.pt-stats .hub-agents');
  await page(agentSelector+'.focus()');await key('End',35);
  const scoped=await push(agents('ready'));
  assert.equal(scoped.query.role,'agent');
  assert.equal(scoped.total.count,2);
  await click('.pt-detail-toggle');await fit();
  assert.doesNotMatch(await get('.pt-summary'),/整轮/);
  assert.doesNotMatch(await get('.pt-stat-info'),/整轮|压缩|速度已关闭/);
  assert.doesNotMatch(await get('.pt-breakdown'),/tok\/s|整轮|单轮峰值/);
  assert(await page(q('.pt-breakdown')+'.scrollWidth<='+q('.pt-breakdown')+'.clientWidth+1'));
  await click('.pt-detail-toggle');
  await page(agentSelector+'.focus()');await key('Home',36);
  assert.equal((await push(agents('ready'))).query.role,undefined);
  await push();
  ok('agent details at 110% zoom hide pending exports and retain anonymous, priced subtotals for partial data');
  await page(app+'.style.removeProperty("--rail")');
  await page(app+'.querySelector("aside").style.removeProperty("visibility")');
  await resize(1160,940);
  await page(app+'.querySelector(".well").style.removeProperty("zoom")');
  await expand('.pt-filter-menu');await choose('model');await download('csv');
  const old=await widget.pulse();
  await page('(()=>{const pin='+app+'.querySelector(".well");for(const v of '+JSON.stringify([b,a])+')pin.dataset.aboveComposerConversationId=v})()');
  await delay(150);
  assert((await widget.pulse()).epoch>old.epoch);
  assert(!await widget.update(a,l.view(old.statsQuery),old.settings,old.epoch));
  assert.equal(await get('.pt-stats'),'');
  await push();await click('.entry');await click.openHub();await click('.hub-stats');
  const again=await push();
  assert.equal(again.total.count,18);assert(!again.query.model);
  assert(!await page(q('.pt-preview')+'!==null'));
  ok('P1 narrow 110% at double density, same-batch A-B-A removes chart, filters and frozen download, rejects old epoch');
  await click('.hub-home');
  const destination=join(folder,'overview');
  await mkdir(destination);
  await conn.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:destination});
  const {overview,epoch}=await widget.pulse();
  const now=+new Date(2026,8,26,12,32);
  // Force the token and cost orderings to disagree. The seventh identity shares
  // a swatch, so also verify row labels, accessible names and focus linkage.
  const series=Array.from({length:7},(_,i)=>{
    const input=7000-1000*i;
    return {at:new Date(now).toISOString(),model:'sample-'+i,usage:{input,cached:0,write:0,output:0,total:input}};
  });
  const rates=Object.fromEntries(series.map(({model},i)=>[model,{short:{input:3**i,cached:1,output:1}}]));
  const distribution=priceOverview(currentOverview({responses:series},now,bundled.threshold),{...bundled,rates,fx:7});
  distribution.projects=series.map((_,i)=>({id:'p'+(i+1),label:'Sample '+i}));
  distribution.byProject=distribution.rows.map((row,i)=>({...row,projectId:'p'+(i+1),activeCount:1}));
  assert(await widget.overview(overview.ticket,distribution,epoch));
  const readSeries=()=>page(`(()=>{
    const el=${q('.hub-distribution')},segments=[...el.querySelectorAll('.hub-segment')];
    return [...el.querySelectorAll('.hub-model')].map(row=>{
      const id=row.dataset.model,segment=segments.find(node=>node.dataset.model===id),dot=row.querySelector('i');
      return {id,color:getComputedStyle(dot).backgroundColor,token:dot.style.background,
        linked:getComputedStyle(segment).backgroundColor===getComputedStyle(dot).backgroundColor &&
          !row.title && !segment.title && segment.ariaLabel===row.ariaLabel && row.ariaLabel.includes(row.querySelector('.hub-name').textContent) &&
          row.querySelector('strong').textContent===segment.dataset.share};
    });
  })()`);
  for(const type of ['models','projects']) {
    await click('[data-opt=distribution-'+type+']');
    const entries=await readSeries();
    assert.doesNotMatch(await get('.hub-distribution'),/选择模型查看趋势|导出使用编号/);
    assert.equal(entries.length,7);
    assert.equal(new Set(entries.map(r=>r.color)).size,6);
    assert(entries.every((r,i)=>r.linked && r.token==='var(--cat-'+(i%6+1)+')'));
    await page(q('.hub-group-row:last-child .hub-model')+'.focus()');
    assert(await focused('.hub-group-row:last-child .hub-model'));
    assert.deepEqual(await page(`[...${q('.hub-distribution')}.querySelectorAll('.hub-highlight')].map(n=>n.dataset.model)`),
      [entries.at(-1).id,entries.at(-1).id]);
    await page('window.dgUsage='+q('.hub-usage'));
    await click('[data-opt=share-usd]');
    assert(await page('window.dgUsage && window.dgUsage==='+q('.hub-usage')),'distribution sorting keeps the usage chart');
    await page('delete window.dgUsage');
    const reordered=await readSeries();
    assert.deepEqual(reordered,entries.toReversed());
    await click('[data-opt=share-total]');
  }
  await expand('.pt-export-menu');
  assert.match(await get('.pt-export-scope','innerText'),/仅含本期.*匿名编号/);
  await click('.pt-json');
  assert.match(await get('.pt-preview','innerText'),/可能含多账号[\s\S]*仅含本期.*匿名编号/);
  const projects=JSON.parse(await preview()).统计.filter(r=>r.类别==='项目分布');
  assert.equal(projects.length,7);
  assert.equal(projects[0].项目,'项目 1');
  assert.doesNotMatch(await preview(),/Sample [0-9]/);
  await click('.pt-cancel');
  await click('[data-opt=distribution-models]');
  ok('seven model and project identities keep their palette, linked labels and keyboard highlight when cost reverses the order');
  // Split sample 1 into a 100% and a 0% bucket. Its 20% weighted rate sorts
  // below 30%, not at the 50% arithmetic mean. Keep zero ahead of missing.
  const slices=series.flatMap(({model,usage},i)=>{
    const part=(input,cached,hour)=>({model,input,total:input,cached,base:cached==null?null:input,
      count:1,output:0,day:'2026-09-26',hour,projectId:'p'+(i+1),activeCount:i===4?null:1});
    return i===1?[part(1200,1200,10),part(4800,0,11)]:[part(usage.input,[0,0,1500,3200,null,600,1000][i],10)];
  });
  const aliases=distribution.projects.map((p,i)=>i<2?{...p,label:'Same'}:p);
  const rateReport={...distribution,projects:aliases,pricing:null,rows:slices,byProject:slices};
  assert(await widget.overview(overview.ticket,rateReport,epoch));
  const dist=q('.hub-distribution');
  const move=(x,y)=>conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
  for(const type of ['models','projects']){
    await click('[data-opt=distribution-'+type+']');
    const identities=await readSeries();
    assert.equal(await page(dist+'.querySelector("[data-opt=share-usd]")'),null);
    if(type==='projects')assert.deepEqual(await page(`[...${dist}.querySelectorAll('.hub-name')].slice(0,2).map(n=>n.textContent)`),
      ['Same #1','Same #2']);
    await page(q('[data-opt=share-total]')+'.focus()');await key('End',35);
    assert(await focused('[data-opt=share-rate]'));await key('Enter',13);
    assert(await focused('[data-opt=share-rate]'));
    assert.deepEqual(await page(`[${dist}.dataset.order,${dist}.dataset.share,${q('[data-opt=share-rate]')}.ariaPressed]`),
      ['rate','total','true']);
    assert.match(await get('.hub-distribution>.hub-copy'),/按命中率排序，占比按 Token 计算/);
    assert.deepEqual(await readSeries(),[6,3,2,5,1,0,4].map(i=>identities[i]));
    assert.deepEqual(await page(`[...${dist}.querySelectorAll('.hub-rate')].map(n=>n.textContent)`),
      ['命中 100%','命中 80%','命中 30%','命中 30%','命中 20%','命中 0%','命中 — · 输入覆盖 0%']);
    assert.deepEqual(await page(`[...${dist}.querySelectorAll('.hub-segment')].map(n=>n.dataset.share)`),
      ['3.6%','14.3%','17.9%','7.1%','21.4%','25%','10.7%']);
    // Mirror the narrow host fixture above. Leaving the 274px sidebar open
    // collapses the main editor to zero width and invalidates its binding.
    await page(app+'.style.setProperty("--rail","0px")');
    await page(app+'.querySelector("aside").style.visibility="hidden"');
    await resize(320,790);
    const narrow=await widget.pulse();
    assert.equal(await page('innerWidth'),320);
    assert.equal(narrow.id,a);
    assert.equal(narrow.epoch,epoch);
    assert.deepEqual(narrow.overview,overview);
    await page(dist+'.querySelector(".hub-segment").scrollIntoView({block:"center",behavior:"instant"})');
    await delay(50);
    const point=await page(`(()=>{
      const seg=${dist}.querySelector('.hub-segment');
      const r=seg.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];
    })()`);
    await move(...point);
    assert(await page(`(()=>{
      const d=${dist},header=d.querySelector('.hub-label'),seg=d.querySelector('.hub-segment'),tip=d.querySelector('.hub-tooltip');
      const r=tip.getBoundingClientRect(),panel=${q('.panel')};
      return seg.matches(':hover.hub-highlight') && tip.checkVisibility() && tip.innerText===seg.ariaLabel &&
        r.top>=header.getBoundingClientRect().bottom && r.top>=seg.getBoundingClientRect().bottom &&
        r.bottom<=panel.getBoundingClientRect().bottom && [panel,d,tip,...d.querySelectorAll('.hub-group-row,.hub-rate')]
          .every(n=>n.checkVisibility() && n.scrollWidth<=n.clientWidth+1);
    })()`),'320px rate view keeps the hovered segment and sort controls clear of the tooltip');
    await move(1,1);
    const row=i=>'.hub-group-row:has(.hub-model[data-model="'+identities[i].id+'"])';
    await help(row(1),/命中 20%[\s\S]*缓存输入 1,200 \/ 可比输入 6,000/);
    await click(row(4)+' .pt-info');
    assert.match(await get(row(4)+' .pt-info-note'),/暂无可比输入/);
    if(type==='projects')assert.match(await get(row(4)+' .hub-sub'),/活跃主对话 —/);
    const refreshed=slices.map(r=>r.projectId==='p5'?{...r,cached:0,base:r.input}:r);
    assert(await widget.overview(overview.ticket,{...rateReport,rows:refreshed,byProject:refreshed},epoch));
    assert(await focused(row(4)+' .pt-info'));
    assert.equal(await get(row(4)+' .pt-info','ariaExpanded'),'true');
    assert.match(await get(row(4)+' .pt-info-note'),/缓存输入 0 \/ 可比输入 3,000/);
    assert(await page(q('.panel')+'.scrollWidth<='+q('.panel')+'.clientWidth+1'));
    await key('Escape',27);
    assert(await focused(row(4)+' .pt-info'));
    assert.equal(await get('.hub-number'),'8');
    assert.deepEqual((await widget.pulse()).overview,overview);
    await click('[data-opt=share-total]');
    await resize(1160,940);
    await page(app+'.style.removeProperty("--rail")');
    await page(app+'.querySelector("aside").style.removeProperty("visibility")');
    const wide=await widget.pulse();
    assert.equal(wide.id,a);
    assert.equal(wide.epoch,epoch);
    assert.deepEqual(wide.overview,overview);
    assert(await widget.overview(overview.ticket,rateReport,epoch));
  }
  await click('[data-opt=distribution-models]');
  ok('weighted hit order keeps token shares, unknowns, duplicate project labels and in-place keyboard details independent of filters');
  const send=async (time,count)=>{
    const at=new Date(now).toISOString();
    const item=model=>({at,model,effort:'high',message:'private-message',thread_id:'private-thread',
      usage:{input:1000,cached:0,write:0,output:100,total:1100}});
    const responses=[item('beta'),...Array.from({length:count},()=>item('alpha'))];
    const report=currentOverview({responses},time,bundled.threshold,{period:'today'});
    const book={...bundled,rates:{alpha:{short:{input:10,cached:1,output:20}}}};
    assert(await widget.overview(overview.ticket,priceOverview(report,book),epoch));
  };
  await send(now,1);
  await click('[data-opt=model-alpha]');
  // The model action preserves the list viewport. Center the export trigger
  // before measuring, matching click()'s own scrolling without opening it.
  await page(q('.pt-export-menu > summary')+'.scrollIntoView({block:"center",behavior:"instant"})');
  const cardsY=await get('.hub-cards','getBoundingClientRect().top');
  await expand('.pt-export-menu');
  assert.equal(await get('.hub-cards','getBoundingClientRect().top'),cardsY);
  assert.match(await get('.pt-export-menu'),/JSON.*CSV.*仅含本期/);
  assert.doesNotMatch(await get('.pt-export-menu'),/匿名编号/);
  await send(now+1000,1);
  assert(await get('.pt-export-menu','open'));
  await click('.pt-json');
  const raw=await preview(),report=JSON.parse(raw);
  await checkPreviewKeys();
  assert.equal(await get('.hub-overview','checkVisibility()'),false);
  assert.equal(report.模型筛选,'alpha');
  assert.match(await get('.pt-preview'),/仅含本期/);
  assert.equal(report['区间终点（UTC，不含）'],new Date(now+1001).toISOString());
  assert.doesNotMatch(raw,/beta|private-|thread_id|message/);
  assert.equal(report.统计[0].响应数,1);
  assert.equal(report.统计[0]['Token 合计'],1100);
  assert.equal(report.统计[0]['API 估算（USD）'],.012);
  assert.equal(report.统计.at(-1).模型,'alpha');
  assert.equal(report.统计.at(-1)['API 估算（USD）'],.012);
  const slots=report.统计.filter(r=>r.类别==='周期');
  assert.equal(slots.length,51);
  assert.equal(slots.at(-1).统计时段起点,'2026-09-26 12:30');
  assert.equal(slots.at(-1).响应数,1);
  await send(now+2000,2);
  assert.equal(await preview(),raw);
  await click('.pt-export-language');
  assert.equal(JSON.parse(await preview()).Statistics[0].Responses,1);
  await key('Escape',27);
  assert(await page(q('.hub-overview')+'.checkVisibility()'));
  assert(await focused('.pt-export-menu > summary'));
  assert.equal(await get('.hub-number'),'2');
  await expand('.pt-export-menu');
  await click('.hub-home');
  assert(!await get('.pt-export-menu','open'));
  for (const format of ['json','csv']) {
    const actual=await confirmDownload(format,destination);
    if (format==='json') assert.equal(JSON.parse(actual).统计[0].响应数,2);
    else assert.match(actual,/^\ufeff"类别","统计时段起点"/);
    assert.doesNotMatch(actual,/beta|private-|thread_id|message/);
    await click('.pt-cancel');
    await directDownload(format,destination,actual);
  }
  ok('filtered overview bounds, heat cells and model charges stay frozen, direct files match both confirmed previews');
  assert(await widget.evaluate(`(()=>{
    const calls=globalThis.briefCalls=[];
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText(text){calls.push(text);return calls.length===1?Promise.resolve():Promise.reject(Error('denied'));}
    }});
    return Object.hasOwn(navigator,'clipboard');
  })()`));
  try{
    await expand('.pt-export-menu');
    await page(q('.pt-markdown')+'.click()');
    assert.equal(await widget.evaluate('briefCalls.length'),0);
    await click('.pt-markdown');
    const text=await widget.evaluate('briefCalls[0]');
    assert.match(text,/^### DexGraft 用量简报 · 2026-09-26/);
    assert.match(text,/模型 alpha[\s\S]*响应次数 2[\s\S]*\| alpha \| 2200 \| 100%/);
    assert.doesNotMatch(text,/beta|private-|thread_id|message/);
    assert.match(await get('.hub-brief'),/已复制 Markdown 简报/);
    await delay(1850);
    assert(await page(q('.hub-brief')+'===null'));
    await expand('.pt-export-menu');
    await click('.pt-markdown');
    assert.equal(await preview(),text);
    assert.match(await get('.pt-preview'),/Ctrl\+C/);
    assert.equal(await get('.pt-preview textarea','selectionEnd'),text.length);
    assert(await page(q('.pt-preview .pt-confirm')+'===null'));
    await click('.pt-cancel');
    assert.equal(await widget.evaluate('briefCalls.length'),2);
    ok('trusted overview Markdown copy uses the filtered scope, expires its notice and falls back to a selected preview');
  }finally{
    assert(await widget.evaluate('delete navigator.clipboard && delete globalThis.briefCalls'));
  }
  await click('.hub-dismiss');
  assert.deepEqual((await measure()).hits,[true,true,true]);

  // Observe only this disposable isolated world. No real clipboard calls.
  const saved=widget.config,english=join(folder,'en');
  await mkdir(english);
  await conn.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:english});
  try {
    widget.config={...saved,privacy:{...saved.privacy,language:'en'}};
    await widget.mount();
    await push();await click.openHub();await click('.hub-stats');await push();
    assert.equal(await get('.pt-grain .pt-month'),'Month');
    assert(await widget.evaluate(`(()=>{
      const start=setTimeout,stop=clearTimeout,create=URL.createObjectURL,revoke=URL.revokeObjectURL;
      const urls=new Set(),timers=new Map();
      const click=HTMLAnchorElement.prototype.click;
      const probe=globalThis.exportProbe={
        restoreClick:()=>{HTMLAnchorElement.prototype.click=click;},
        state:()=>[urls.size,...timers.values()],
        restore:()=>{
          setTimeout=start;clearTimeout=stop;URL.createObjectURL=create;URL.revokeObjectURL=revoke;
          delete navigator.clipboard;delete globalThis.exportProbe;
        }
      };
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
        writeText:()=>probe.copied?new Promise(resolve=>{probe.resolve=resolve;}):Promise.resolve(probe.copied=true)
      }});
      URL.createObjectURL=blob=>{const url=create(blob);urls.add(url);return url;};
      URL.revokeObjectURL=url=>{urls.delete(url);revoke(url);};
      setTimeout=(fn,ms,...args)=>{
        const id=start(fn,ms,...args);
        if(ms===30000)probe.expire=fn;
        if(ms===1500||ms===30000)timers.set(id,ms);
        return id;
      };
      clearTimeout=id=>{timers.delete(id);stop(id);};
      return Object.hasOwn(navigator,'clipboard');
    })()`));
    const json=await confirmDownload('json',english);
    assert.equal(JSON.parse(json).Statistics[0].Responses,18);
    assert.match(await readout(),/English fields/);
    assert.match(await readout(),/Statistics only, no chat text/);
    await help('.pt-preview',/Blank values.*missing data.*disabled metrics/);
    await click('.pt-cancel');
    await directDownload('json',english,json,true);
    assert.deepEqual(await widget.evaluate('exportProbe.state()'),[2,30000,30000]);
    await widget.evaluate('exportProbe.expire()');
    assert.deepEqual(await widget.evaluate('exportProbe.state()'),[1,30000]);
    assert(await widget.evaluate("HTMLAnchorElement.prototype.click=()=>{throw Error('denied')},true"));
    try {
      await expand('.pt-export-menu');await click('.pt-save-json');
      assert.equal(await preview(),json);
      assert.match(await get('.pt-preview'),/Download failed.*Ctrl\+C/);
      assert.equal(await get('.pt-preview textarea','selectionEnd'),json.length);
      assert.deepEqual(await widget.evaluate('exportProbe.state()'),[1,30000]);
      await click('.pt-cancel');
    } finally {
      await widget.evaluate('exportProbe.restoreClick()');
    }
    ok('direct download expiry and failed browser save both release the Blob URL and keep a selectable fallback');
    const csv=await confirmDownload('csv',english);
    assert.match(csv,/^\ufeff"Category","Period start"/);
    assert.doesNotMatch(json+csv,/[\u3400-\u9fff]|private-|response_id/);
    await click('.pt-copy-export');await click('.pt-copy-export');
    assert.deepEqual(await widget.evaluate('exportProbe.state()'),[2,30000,30000,1500]);
    assert(await widget.remove());
    await widget.evaluate('exportProbe.resolve()');
    assert.deepEqual(await widget.evaluate('exportProbe.state()'),[0]);
    ok('English confirmed downloads match previews and teardown releases Blob URLs and timers even after late copy completion');
  } finally {
    await widget.evaluate('globalThis.exportProbe?.restore()');
    widget.config=saved;
  }
  try{
    const {Ledger}=await import('../src/telemetry.mjs');
    const source=new Ledger(a,{localStats:true});
    const ingest=(at,type,payload)=>source.ingest(JSON.stringify({timestamp:new Date(at).toISOString(),type,payload}));
    ingest(now,'session_meta',{id:a});
    for(const [response_id,at,n] of [['past',now-86400000,8],['own',now,10],['bad',now,20],['bad',now,30]]){
      const usage={input_tokens:n,cached_input_tokens:0,output_tokens:1,total_tokens:n+1};
      ingest(at,'token_usage_record',{thread_id:a,turn_id:'t',response_id,model:'alpha',usage,
        turn_token_usage:usage,thread_token_usage:usage});
    }
    widget.config={...saved,settings:{...saved.settings,overviewPeriod:'today',includeAgents:false}};
    await widget.mount();await push(source);await click.openHub();await click('[data-opt=scope-thread]');
    const deliver=async()=>{
      const p=await widget.pulse(),req=p.overview;
      assert.equal(req.scope,'thread');
      assert(!req.includeAgents);
      assert(await widget.overview(req.ticket,currentOverview(source.analysis,now,bundled.threshold,req),p.epoch));
    };
    await deliver();
    await click('[data-opt=scope-info]');
    assert.match(await get('.hub-note'),/部分数据.*排除响应数 1.*冲突数 1/);
    await click('[data-opt=scope-info]');
    await click('[data-opt=compare]');await deliver();
    assert.match(await get('.hub-comparison'),/不完整或已过期/);
    assert.equal(await page(q('.hub-delta-badge')),null);
    await download('json');
    const record=JSON.parse(await preview());
    assert.deepEqual([record.数据不完整,record.跳过日志数,record.排除响应数,record.冲突数,record.统计[0].活跃主对话],
      [true,0,1,1,1]);
    assert.match(await get('.pt-preview'),/排除响应数 1.*冲突数 1/);
    await click('.pt-cancel');
    await click('.hub-stats');await push(source);
    assert.match(await get('.pt-range'),/会话排除 1.*冲突 1/);
    await download('json');
    const detail=JSON.parse(await preview());
    assert.deepEqual([detail.数据不完整,detail.已排除数,detail.冲突数],[true,1,1]);
    await click('.pt-cancel');
    ok('thread conflicts reach both pages and frozen exports and block comparison');
  }finally{
    await widget.remove();
    widget.config=saved;
  }
  // Only the legacy directory sample counts intentionally excluded children
  // inside the aggregate exclusion field. Keep the exported raw total intact.
  const assets=await readAssets(), capability='const extended=options.overviewRanges===true;';
  assert.equal(assets.file.split(capability).length,2);
  // Without the price option a fresh adapter can only promise three cards.
  const withoutPrice=assets.file.replace("'use strict';","'use strict'; delete options.choices.currency;");
  assert.notEqual(withoutPrice,assets.file);
  assert(await widget.mount({...assets,file:withoutPrice}));
  await push();await click.openHub();
  const plain=await widget.pulse();
  assert.equal(await page(q('.hub-skeleton .hub-cards')+'.children.length'),3);
  assert.equal(await page(q('.hub-skeleton .hub-with-cost')),null);
  const unpriced=currentOverview({responses:series,files:2},now,bundled.threshold);
  assert(await widget.overview(plain.overview.ticket,unpriced,plain.epoch));
  assert.equal(await page(q('.hub-overview .hub-cards')+'.children.length'),3);
  assert.equal(await page(q('.hub-price-card,.hub-budget-strip')),null);
  assert(await widget.remove());
  ok('loading and unpriced overview work without a price capability or an existing report');
  for(const legacy of [true,false]){
    const file=legacy?assets.file.replace(capability,'const extended=false;'):assets.file;
    assert(await widget.mount({...assets,file}));
    await push();await click.openHub();
    const state=await widget.pulse();
    assert.equal(state.overview.scope,'device');
    const summary=currentOverview({responses:series,files:2,skipped:3,childrenSkipped:2,limited:true},now,bundled.threshold);
    assert(await widget.overview(state.overview.ticket,priceOverview(summary,{...bundled,rates,fx:7}),state.epoch));
    const count=legacy?1:3;
    assert.equal(await page(q('.hub-filters .hub-partial')),null);
    await click('[data-opt=scope-info]');
    assert((await get('.hub-note')).includes('跳过 '+count+' 项'));
    await click('[data-opt=scope-info]');
    await expand('.pt-export-menu');
    await click('.pt-json');
    assert((await get('.pt-preview','innerText')).includes('已跳过 '+count+' 项'));
    assert.equal((await get('.pt-preview','innerText')).includes('已排除 2 份子智能体日志'),legacy);
    assert.equal(JSON.parse(await preview()).已排除数,3);
    assert.equal(JSON.parse(await preview()).跳过日志数,count);
    await click('.pt-cancel');
    assert(await widget.remove());
  }
  ok('legacy excluded children and modern unverified children keep distinct skip counts in the overview and frozen preview');

  // Two projects with the same display name, timestamp, model and effort.
  // Project-specific reports come from the original synthetic responses. The
  // all-projects bucket deliberately has no usable project identity.
  try {
    widget.config={...saved,settings:{...saved.settings,currency:'USD',overviewPeriod:'7',includeAgents:true}};
    await widget.mount();await push();await click.openHub();
    const state=await widget.pulse(),initial=state.overview;
    assert.deepEqual([initial.scope,initial.period,initial.includeAgents],['device','7',true]);
    const snapshot=401,labels=['p1','p2'].map(id=>({id,label:'Same'}));
    const sample=(row,amount,day=26,agent=false)=>({
      at:new Date(2026,8,day,12).toISOString(),model:'alpha',effort:agent?'low':'high',
      root:'private-root-'+row,agent:agent?'private-child-'+row:null,
      usage:{input:amount,output:0,cached:row===1?amount:0,write:0,total:amount}
    });
    const book={...bundled,fx:7,rates:{alpha:{short:{input:10000,cached:10000,output:10000}}}};
    function projectReport(req,serial=snapshot,children=false) {
      const selected=req.projectId;
      const groups=labels.map(({id},i)=>{
        const n=i+1;
        const responses=children?[sample(n,75*n),sample(n,25*n,26,true)]:[sample(n,100*n)];
        responses.push(sample(n,i===0?50:80,18));
        return {id,responses};
      }).filter(g=>!selected||selected===g.id);
      const project=responses=>priceOverview(currentOverview({responses},now,book.threshold,{
        period:'7',scope:'device',includeAgents:true,compare:req.compare===true
      }),book);
      const data=project(groups.flatMap(g=>g.responses));
      data.projects=labels;
      data.projectSnapshot=serial;
      if(selected)data.projectId=selected;
      data.byProject=groups.flatMap(({id,responses})=>project(responses).rows.map(r=>({...r,projectId:id,activeCount:1})));
      data.rows.forEach(r=>{r.projectId=selected??null;});
      if(!selected&&!children)assert.deepEqual(data.rows.map(r=>[r.model,r.total,r.projectId]),[['alpha',300,null]]);
      return data;
    }
    const deliver=(req,data=projectReport(req))=>widget.overview(req.ticket,data,state.epoch);
    const request=async()=>(await widget.pulse()).overview;
    const select='select[data-opt=project]',chip='[data-opt=clear-project]';
    const opt=k=>'[data-opt='+k+']',one=opt('project-p1');
    const plain=req=>{
      assert(!Object.hasOwn(req,'projectId')&&!Object.hasOwn(req,'projectSnapshot'));
    };
    async function change(previous,id){
      const next=await request();
      assert.equal(next.scan,initial.scan);
      assert.notEqual(next.ticket,previous.ticket);
      assert.equal(next.compare,true);
      if(id)assert.deepEqual([next.projectId,next.projectSnapshot],[id,snapshot]);
      else plain(next);
      assert(!await deliver(previous),'old project ticket must not overwrite this projection');
      assert(await deliver(next));
      return next;
    }
    async function check(total,prior,roots,hit){
      const values=await page(`[...${q('.hub-cards')}.querySelectorAll('.hub-number')].map(n=>n.textContent)`);
      assert.deepEqual(values,[String(roots),String(total),hit,'$'+(total/100).toFixed(2)]);
      assert.doesNotMatch(await get('.hub-stamp'),/活跃主对话/);
      assert((await get('.hub-card:first-child .hub-copy:not(.hub-previous)')).includes(roots+' 个主对话'));
      assert.equal(await get('[data-opt=heat-2026-09-26]','ariaLabel'),'2026-09-26 · '+total+' Token');
      const compare=metric=>page(`[...${q('.hub-comparison [data-metric='+metric+']')}.querySelectorAll('td')].map(n=>n.textContent)`);
      assert.deepEqual((await compare('total')).slice(0,2),[String(total),String(prior)]);
      assert.deepEqual((await compare('usd')).slice(0,2),['$'+(total/100).toFixed(2),'$'+(prior/100).toFixed(2)]);
      assert.equal(await get('.hub-card:nth-child(2) .hub-previous'),'上期 '+prior);
      assert.equal(await get('.hub-filters [data-opt=model]','value'),'');
      assert.equal(await get('.hub-filters [data-opt=effort]','value'),'');
      assert(await page(q('.panel')+'.scrollWidth<='+q('.panel')+'.clientWidth+1'));
    }
    plain(initial);
    const oldReport=projectReport(initial);
    delete oldReport.projectSnapshot;
    assert(await deliver(initial,oldReport));
    await click(opt('distribution-projects'));
    assert.equal(await get(one,'tagName'),'DIV');
    await click(one);
    assert.deepEqual(await request(),initial,'legacy project rows support local inspection only');
    assert(await deliver(initial));
    await click(opt('compare'));
    const all=await change(initial);
    await check(300,130,2,'33.3%');
    assert.equal(await get(one,'tagName'),'BUTTON');
    await page(q(one)+'.click()');
    assert.deepEqual(await request(),all,'scripted selection cannot authorize a projection');
    await page(q(one)+'.focus()');await key('Enter',13);
    const first=await change(all,'p1');
    await check(100,50,1,'100%');
    assert.equal(await get(select,'value'),'p1');
    assert(!await get(select,'checkVisibility()') && await focused(opt('toggle-filters')));
    assert(await get(chip,'checkVisibility()'));
    await page(app+'.style.setProperty("--rail","0px")');
    await page(app+'.querySelector("aside").style.visibility="hidden"');
    await resize(320,790);
    assert.deepEqual(await request(),first);
    assert(!await get(select,'checkVisibility()') && await get(chip,'checkVisibility()'));
    await click(opt('toggle-filters'));
    assert(await get(select,'checkVisibility()'));
    assert(await page(`[${q('.panel')},${q('.hub-filters')},${q('.hub-secondary')},${q(chip)}].every(n=>n.scrollWidth<=n.clientWidth+1)`));
    await page(q(select)+'.focus()');await key('Escape',27);
    assert(await focused(opt('toggle-filters')));
    await resize(1160,940);
    await page(app+'.style.removeProperty("--rail")');
    await page(app+'.querySelector("aside").style.removeProperty("visibility")');
    assert.deepEqual(await request(),first);
    assert.deepEqual(await page(`[...${q(select)}.options].map(o=>o.value)`),['','p1','p2']);
    assert(!await get(select,'checkVisibility()'));
    await click(opt('toggle-filters'));
    assert(await get(select,'checkVisibility()') && await get(opt('model'),'checkVisibility()'));
    assert.deepEqual(await request(),first);
    await page(q(select)+'.focus()');await key('End',35);
    const second=await change(first,'p2');
    assert(!await deliver(second,projectReport(all)),'reject an unfiltered reply for a selected project in the same scan');
    assert(!await deliver(second,projectReport(first)),'reject a different project with the same ticket');
    assert(!await deliver(second,projectReport(second,snapshot+1)),'reject matching ordinals from a different scan');
    await check(200,80,1,'0%');
    assert.equal(await get(select,'value'),'p2');
    assert(await focused(select));
    assert(await get(chip,'checkVisibility()'));
    await click(opt('distribution-models'));
    assert.equal(await get(opt('model-alpha')+' .hub-amount'),'200 Token');
    const privateFields=/Same|\bp[12]\b|projectId|projectSnapshot|private-|thread_id|message/;
    await download('json');
    const raw=await preview(),json=JSON.parse(raw);
    assert.doesNotMatch(raw,privateFields);
    assert.equal(json.项目筛选,'项目 2');
    assert.deepEqual(Object.keys(json).sort(),['范围','时区','范围起日','范围止日','区间起点（UTC）','区间终点（UTC，不含）',
      '粒度','模型筛选','档位筛选','包含子智能体','项目筛选','数据不完整','显示上次结果','已排除数','跳过日志数','计价说明','统计'].sort());
    const fields=['类别','统计时段起点','模型','项目','活跃主对话','响应数','Token 合计','输入','输出','可比输入',
      '缓存输入','命中率（%）','已计价响应数','API 估算（USD）'];
    for(const r of json.统计){
      assert.deepEqual(Object.keys(r),fields);
      assert.equal(r.项目,'项目 2');
    }
    const total=json.统计[0];
    assert.deepEqual([total.类别,total['Token 合计'],total.活跃主对话,total['API 估算（USD）']],['合计',200,1,2]);
    assert.deepEqual(json.统计.filter(r=>r.类别==='项目分布').map(r=>[r.项目,r['Token 合计'],r.活跃主对话]),[['项目 2',200,1]]);
    assert.deepEqual(json.统计.filter(r=>r.类别==='模型用量').map(r=>[r.模型,r['Token 合计']]),[['alpha',200]]);
    assert.deepEqual(json.统计.filter(r=>r.类别==='周期'&&r.响应数).map(r=>[r.统计时段起点,r['Token 合计']]),[['2026-09-26 12:00',200]]);
    await click('.pt-cancel');
    await download('csv');
    const csv=await preview();
    assert.doesNotMatch(csv,privateFields);
    assert.match(csv,/项目筛选.*项目 2/);
    await click('.pt-cancel');
    const projectDir=join(folder,'selected-project');
    await directDownload('json',projectDir,raw);
    await directDownload('csv',projectDir,csv.replaceAll('\n','\r\n'));
    assert(await widget.evaluate(`Object.defineProperty(navigator,'clipboard',{configurable:true,
      value:{writeText:async text=>{globalThis.projectBrief=text;}}}),Object.hasOwn(navigator,'clipboard')`));
    try {
      await expand('.pt-export-menu');await click('.pt-markdown');
      const brief=await widget.evaluate('globalThis.projectBrief');
      assert.doesNotMatch(brief,privateFields);
      assert.match(brief,/项目 2[\s\S]*活跃主对话 1[\s\S]*累计 Token 200[\s\S]*USD 2\.0000/);
    } finally {
      assert(await widget.evaluate('delete navigator.clipboard && delete globalThis.projectBrief'));
    }
    await click(chip);
    const cleared=await change(second);
    await check(300,130,2,'33.3%');
    assert.equal(await get(select,'value'),'');
    assert.equal(await page(q(chip)),null);
    ok('same-model mixed bucket 300 → 100 → 200 → 300 keeps one scan, filtered pricing, periods, comparison and anonymous exports');

    await click(opt('distribution-projects'));
    await click(one);
    const again=await change(cleared,'p1');
    assert(await deliver(again,projectReport(again,snapshot,true)));
    assert.equal(await get('.hub-agent-main strong'),'75 Token');
    assert.equal(await get('.hub-agent-child strong'),'25 Token');
    assert.match(await get('.hub-card:first-child .hub-copy:not(.hub-previous)'),/1 个主对话/);
    await page(q(opt('effort'))+'.focus()');await key('End',35);
    assert.equal(await get(opt('effort'),'value'),'low');
    assert.equal(await get('.hub-card:nth-child(2) .hub-number'),'25');
    assert.equal(await get('.hub-price-card .hub-number'),'$0.25');
    assert.match(await get('.hub-agent-main'),/无可核实的响应/);
    assert.deepEqual(await request(),again);
    await click(opt('clear-filters'));
    const reset=await change(again);
    await check(300,130,2,'33.3%');
    await click(one);
    const selected=await change(reset,'p1');
    const replacement=projectReport(reset,snapshot+1);
    Object.assign(replacement,{projectUnknown:true,projectLimited:true,coarsened:true});
    assert(await deliver(selected,replacement));
    plain(await request());
    assert.equal(await page(q(chip)),null);
    assert.equal(await get(select,'value'),'');
    assert(await get('.hub-project-reset','checkVisibility()'));
    assert.equal(await page(q('.hub-filters .hub-partial')),null);
    await click(opt('scope-info'));
    assert.match(await get('.hub-note'),/已合并时段.*项目分布已达上限.*含其他或未知项目/);
    await click(opt('scope-info'));
    await check(300,130,2,'33.3%');
    await page(q(select)+'.focus()');await key('ArrowDown',40);
    const bounded=await request();
    assert.deepEqual([bounded.scan,bounded.projectId,bounded.projectSnapshot],[initial.scan,'p1',snapshot+1]);
    assert(await deliver(bounded,projectReport(bounded,snapshot+1)));
    await click(opt('heat-2026-09-26'));
    assert(await get(opt('peak-requests'),'checkVisibility()'));
    assert.equal(await page(q(opt('all-requests'))),null);
    await page(q(opt('peak-requests'))+'.click()');
    assert.equal(await page(q('.rq-row')),null);
    assert(!(await widget.pulse()).requests,'anonymous project ordinals are not portable across scans');
    await click(opt('peak-requests'));
    const inherited=await click.feature(widget,'request-history');
    assert.equal(inherited.requests.scope,'device');
    assert.equal(inherited.pausedOverview,initial.scan);
    assert.deepEqual(Object.keys(inherited.requests).sort(),['query','refresh','scope','ticket','turns']);
    assert.equal(inherited.requests.query.projectId,'p1');
    assert.equal(inherited.requests.query.projectSnapshot,snapshot+1);
    assert.doesNotMatch(await get('.rq-status'),/已忽略分区和项目筛选/);
    await key('Escape',27);
    const restored=await request();
    assert.equal(restored.projectId,'p1');
    assert.equal(restored.projectSnapshot,snapshot+1);
    assert(!await deliver(bounded));
    ok('project and effort filter verified agents without double counting roots, and a new snapshot releases matching anonymous ordinals');

    // One section crosses two projects. A second section and an unassigned
    // conversation also share the same model, effort and time bucket.
    const sections=[{id:'s1',label:'示例策划'},{id:'s2',label:'示例美术'},{id:'s0',label:null}];
    const sectionSnapshot=82731;
    function sectionReport(req,serial=sectionSnapshot){
      const {projectId,sectionId}=req;
      const records=[['p1','s1',100],['p2','s1',200],['p2','s2',100],['p1','s0',100]]
        .map(([projectId,sectionId,n],i)=>({projectId,sectionId,responses:[sample(i+1,n,req.distributionDay&&i?25:26),sample(i+1,n/10,18)]}))
        .filter(r=>(!projectId||r.projectId===projectId)&&(!sectionId||r.sectionId===sectionId));
      const summary=items=>priceOverview(currentOverview({responses:items.flatMap(r=>r.responses)},now,book.threshold,
        {scope:'device',period:'7',compare:req.compare}),book);
      const slices=(key,list)=>list.flatMap(({id})=>{
        const group=summary(records.filter(r=>r[key]===id));
        return group.rows.map(row=>({...row,[key]:id,activeCount:group.activeCount}));
      });
      return {...summary(records),projects:labels,projectSnapshot:snapshot+1,projectId,sections,sectionSnapshot:serial,sectionId,
        byProject:slices('projectId',labels),bySection:slices('sectionId',sections)};
    }
    async function applySections(sectionId,projectId){
      const req=await request();
      assert.deepEqual([req.sectionId,req.sectionSnapshot,req.projectId,req.compare,req.scan],
        [sectionId,sectionId?sectionSnapshot:undefined,projectId,true,restored.scan]);
      assert(await deliver(req,sectionReport(req)));
      return req;
    }
    await applySections(undefined,'p1');
    await click(chip);
    const unfiltered=await applySections();
    await click(opt('range-day'));
    const dayRequest=await request();
    assert.deepEqual([dayRequest.scan,dayRequest.distributionDay],[restored.scan,'2026-09-26']);
    const linkedReport=sectionReport(dayRequest);
    const slice=sectionReport({...dayRequest,sectionId:'s1',projectId:'p1'});
    // The secondary projection can be smaller than the parent totals. A
    // switched breakdown must never be used as the full-period export.
    linkedReport.dayBreakdown={day:dayRequest.distributionDay,rows:slice.rows,
      byProject:slice.byProject,bySection:slice.bySection,activeCount:1};
    assert(await deliver(dayRequest,linkedReport));
    assert.equal(await get('.hub-card:nth-child(2) .hub-number'),'500');
    assert.equal(await get('.hub-model .hub-amount'),'100 Token');
    await click(opt('distribution-sections'));
    assert.equal(await get(opt('section-s1')+' .hub-amount'),'100 Token');
    await click(opt('distribution-projects'));
    assert.equal(await get(one+' .hub-amount'),'100 Token');
    await download('json');
    const entire=JSON.parse(await preview()).统计;
    assert.equal(entire.filter(r=>r.类别==='分区用量').reduce((n,r)=>n+r['Token 合计'],0),500);
    await click('.pt-cancel');
    await click(opt('range-all'));
    await applySections();
    ok('pinned-day sections and projects share the selected scope without changing full-period exports');
    await click(opt('distribution-sections'));
    assert.equal(await get(opt('section-s0')+' .hub-name'),'未分区');
    assert.equal(await get(opt('section-s1')+' .hub-name'),'示例策划');
    assert.equal(await get(opt('section-s1')+' .hub-amount'),'300 Token');
    await click(opt('section-s1'));
    const filtered=await applySections('s1');
    assert(!await deliver(filtered,sectionReport(unfiltered)),'reject a same-snapshot reply missing the section filter');
    assert.equal(await get(opt('section'),'value'),'s1');
    await check(300,30,2,'33.3%');
    assert.equal(await get('.hub-scope-note','role'),'status');
    assert.equal(await page(q(opt('all-requests'))),null);
    assert(await get(opt('peak-requests'),'checkVisibility()'));
    assert(!(await widget.pulse()).requests);
    if(!await get(select,'checkVisibility()'))await click(opt('toggle-filters'));
    assert(await get(opt('section'),'checkVisibility()'));
    await page(q(select)+'.focus()');await key('End',35);
    await applySections('s1','p2');
    await check(200,20,1,'0%');
    assert.equal(await page(q(opt('all-requests'))),null);
    assert(await get(opt('peak-requests'),'checkVisibility()'));
    assert(!(await widget.pulse()).requests);
    await download('json');
    const exported=JSON.parse(await preview());
    assert.doesNotMatch(await preview(),/示例策划|示例美术|Same|sectionId|sectionSnapshot|82731|\b[sp][012]\b/);
    assert.deepEqual([exported.项目筛选,exported.分区筛选],['项目 2','分区 1']);
    assert.deepEqual(exported.统计.filter(r=>r.类别==='分区用量').map(r=>[r.分区,r['Token 合计'],r.活跃主对话]),[['分区 1',200,1]]);
    await click('.pt-cancel');
    await click(opt('clear-section'));
    const onlyProject=await applySections(undefined,'p2');
    await check(300,30,2,'0%');
    await click(opt('section-s2'));
    const both=await applySections('s2','p2');
    assert(await deliver(both,sectionReport(onlyProject,sectionSnapshot+1)));
    const refreshed=await request();
    assert.deepEqual([refreshed.sectionId,refreshed.sectionSnapshot,refreshed.projectId],[undefined,undefined,'p2']);
    assert.equal(await page(q(opt('clear-section'))),null);
    await check(300,30,2,'0%');
    ok('section totals span projects, intersect filters for both periods and anonymous exports, and expire independently');
  } finally {
    await widget.remove();
    widget.config=saved;
  }
}
