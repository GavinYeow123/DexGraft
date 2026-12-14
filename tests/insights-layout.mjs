import assert from 'node:assert/strict';
import {Ledger} from '../src/telemetry.mjs';
import {delay} from '../src/bridge.mjs';

export function sampleLog(id,options={}) {
  const l=new Ledger(id,{localStats:true,...options});
  const base=Date.UTC(2026,10,25,4);
  const put=(n,type,payload)=>l.ingest(JSON.stringify({timestamp:new Date(base+n*1000),type,payload}));
  put(0,'session_meta',{id});
  for(let i=0;i<18;i++){
    const turn_id='private-'+i, n=i*86400;
    const model=i%5===0?'gpt-alpha':'gpt-beta',effort=i%5===0?'high':'max';
    put(n,'turn_context',{model,effort,turn_id,cwd:i<9?'private-1':'private-2'});
    put(n+1,'event_msg',{type:'task_started',turn_id});
    const input=3000+400*i, output=300+((i*313)%670);
    const u={input_tokens:input,cached_input_tokens:Math.floor(input*(.35+.03*i)),
      output_tokens:output,total_tokens:input+output,reasoning_output_tokens:80+i};
    put(n+6,'token_usage_record',{turn_id,model,usage:u,turn_token_usage:u,thread_token_usage:u,
      thread_id:id,response_id:'private-response-'+i});
    if(i!==17) put(n+10,'event_msg',{type:i===8?'turn_aborted':'task_complete',turn_id,
      duration_ms:10000+i*300,time_to_first_token_ms:1023});
    if(i===3 || i===14) put(n+20,'compacted',{compaction_response_id:'private-compaction-'+i});
  }
  return l;
}

export async function checkInsights({widget,conn,page,click,ok,resize,snap,q,ids,measure:geometry,checkRows}) {
  const l=sampleLog(ids[0],{modelCache:false});
  const s=l.view();
  const push=async(snapshot=s)=>{
    const p=await widget.pulse();
    assert(await widget.update(p.id,snapshot,p.settings,p.epoch));
    await delay(100);
  };
  const label=()=>page(q('.speed-label')+'.textContent');
  const content=()=>page(q('.speed-details')+'.innerText');
  const mode=async(index,name)=>{
    await click.settings();
    await click('[data-module="display"]');
    await page(q('[name=speedMode]')+'.focus()');
    const key=async(key,code)=>{
      for (const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:code});
    };
    await key('Home',36);
    for(let i=0;i<index;i++)await key('ArrowDown',40);
    assert.equal((await widget.pulse()).settings.speedMode,name);
    await click.reopen('#pt-speed');
    await push();
  };
  await resize(1150,940);
  await push();
  await click('#pt-speed');
  const live=await label();
  assert.match(live,/^≈\d+\.\d tok\/s$/);
  assert.match(await content(),/本轮估算/);
  assert.doesNotMatch(await content(),/缺少同响应计时|最近请求|不区分模型/);
  assert.equal(await page(q('[name=speedMode]')+'.options.length'),3);
  assert.equal(await page(q('[name=speedMode] [value=request]')+'===null'),true);
  assert.match(await page(q('#pt-speed')+'.getAttribute("aria-label")'),/本轮动态均速/);
  ok('speed shows compact number with estimate mark, no unavailable request mode, screen reader retains definition');
  const aged=ms=>push({...s,speed:{...s.speed,current:{...s.speed.current,at:new Date(Date.now()-ms).toISOString()}}});
  await aged(93000);
  assert.match(await content(),/上次用量上报于 1 分/);
  assert.doesNotMatch(await content(),/卡死|断流|重试/);
  await aged(1000);
  assert.doesNotMatch(await content(),/上次用量上报/);
  ok('only an older live estimate shows the report age and clears on new reports');
  await push({...s,speed:{...s.speed,current:null,points:[]}});
  assert.match(await label(),/^\d+\.\d tok\/s$/);
  assert.match(await content(),/上一轮/);
  assert.equal((await content()).split(await label()).length,2);
  assert.equal(await page(q('.pt-time-detail')),null);
  assert.match(await content(),/首 Token 延迟/);
  assert.equal(await page(q('.pt-sample-chart')+'.querySelectorAll("button").length'),12);
  assert(await page(q('.pt-rate-line')+'!==null && '+q('.pt-cache-line')+'!==null'));
  const ticks=()=>page('[...'+q('.pt-spark-card')+'.querySelectorAll(".pt-speed-axis span")].map(t=>t.textContent)');
  const peak=Math.max(...s.insights.trend.map(p=>p.rate));
  assert.deepEqual(await ticks(),[peak.toFixed(1),'0','100%','0%']);
  assert(await page(`(()=>{
    const box=${q('.pt-sample-chart')},plot=box.getBoundingClientRect();
    const left=box.previousElementSibling,right=box.nextElementSibling;
    const y=t=>(t.getBoundingClientRect().top-plot.top+t.getBoundingClientRect().height/2)/plot.height;
    return left.getBoundingClientRect().right<=plot.left && right.getBoundingClientRect().left>=plot.right &&
      [left,right].every(axis=>axis.checkVisibility() && Math.abs(y(axis.firstChild)-8/72)<.01 &&
        Math.abs(y(axis.lastChild)-64/72)<.01) && plot.width>100 &&
      box.querySelector('.pt-rate-line').getAttribute('d').startsWith('M6 8 ');
  })()`));
  const firstLive={...s.speed.current,at:s.speed.latest.at,rate:20,output:20,durationMs:1000,cached:null};
  const current={...s.speed.current,responses:2};
  await push({...s,speed:{...s.speed,current,points:[firstLive,current]}});
  assert.deepEqual(await ticks(),[current.rate.toFixed(1),'0']);
  assert(!await page(q('.pt-cache-line')+'!==null'));
  ok('trend ticks align with the plotted peak and zero, and a single cache sample adds no second axis');
  const last={...s,speed:{...s.speed,current:null,points:[]},childCount:2,
    pricing:{scope:'last',partial:false,fx:7,cost:{usd:1,count:1,priced:1},
      threadCost:{usd:2,count:17,priced:17},threadPartial:false}};
  const recent=n=>{
    let i=0;
    const trend=s.insights.trend.map(p=>p.rate?{...p,usd:++i,firstTokenMs:i<=n?i*200:null}:p);
    return push({...last,insights:{...s.insights,trend}});
  };
  await recent(10);
  const usd=(await widget.pulse()).settings.currency==='USD';
  const firstCost=usd?/\$1\.00/:/¥7\.00/;
  const first=q('.pt-sample-chart button');
  await page(first+'.focus()');
  assert.match(await page(q('.pt-turn-usage')+'.textContent'),new RegExp('未缓存 [\\d,]+ · 1 次响应 · API 估算 '+firstCost.source));
  assert.match(await page(first+'.getAttribute("aria-label")'),/未缓存 .+次响应 · API 估算/);
  await page(q('.pt-sample-chart button:last-child')+'.focus()');
  assert.doesNotMatch(await page(q('.pt-turn-usage')+'.textContent'),firstCost);
  await click('.pt-speed-history > summary');
  assert.match(await content(),/同模型首 Token · 10 轮\s*中位 1\.1 秒 · P90 1\.82 秒/);
  await recent(3);
  assert.match(await content(),/同模型首 Token · 3 轮\s*中位 400 毫秒/);
  assert.doesNotMatch(await content(),/P90/);
  await recent(2);
  assert.doesNotMatch(await content(),/同模型首 Token/);
  await click('.pt-speed-history > summary');
  ok('historical point charges, uncached inputs and TTFT percentiles respect selected points, gaps and minimum samples');
  await push(last);
  assert.match(await content(),usd?/\$2\.00/:/¥14\.00/);
  assert.equal((await widget.pulse()).contextTicket,0);
  assert.equal((await widget.pulse()).speedChildren,false);
  const usage={input:100,cached:90,total:120,usd:1,responses:1,toolCalls:2,partial:false};
  const partial={...usage,input:300,cached:150,total:320,toolCalls:null,observedToolCalls:3};
  await click('.pt-speed-agents > summary');
  await delay(60);
  const {contextTicket:ticket,speedChildren}=await widget.pulse();
  assert(ticket>0 && speedChildren);
  const children=(rows,childTicket=ticket)=>push({...last,childTicket,speedChildren:true,children:{rows,omitted:2-rows.length}});
  await children([usage]);
  assert.match(await content(),/已核实 1 \/ 2/);
  assert.doesNotMatch(await content(),/含子智能体总计/);
  await children([usage,partial]);
  const sum=()=>page(q('.pt-children-sum')+'.innerText');
  assert.match(await sum(),/60\.0%/);
  assert.match(await sum(),/≥ 5 次/);
  const totalCost=usd?/\$4\.00/:/¥28\.00/;
  assert.match(await sum(),totalCost);
  assert.equal((await widget.pulse()).contextTicket,ticket);
  await children([usage,{...partial,usd:null}]);
  assert.doesNotMatch(await sum(),/含子智能体估算/);
  assert.doesNotMatch(await sum(),totalCost);
  await click('.pt-speed-agents > summary');await delay(60);
  assert.equal((await widget.pulse()).contextTicket,0);
  await click('.pt-speed-agents > summary');await delay(60);
  assert((await widget.pulse()).contextTicket>ticket);
  await children([usage,partial],ticket);
  assert.doesNotMatch(await content(),/含子智能体总计/);
  await click('.pt-speed-agents > summary');await delay(60);
  await push({...last,childCount:0,pricing:{...last.pricing,threadPartial:true}});
  assert.match(await content(),/API 估算 · 部分/);
  ok('dual curves, whole-thread pricing, on-demand children, weighted cache, partial results and stale ticket rejection');
  await click('.pt-speed-history > summary');
  await page(q('.pt-speed-history > summary')+'.focus()');
  await push();
  assert(await page(q('.pt-speed-history')+'.open'));
  assert(await page(q('.pt-speed-history > summary')+'.matches(":focus")'));
  assert.doesNotMatch(await content(),/计时说明/);
  ok('completed rate and first token latency, history focus retained across live updates');
  await push({...s,speed:{...s.speed,current:null,latest:null}});
  assert.equal(await label(),'—');
  assert.match(await content(),/等待/);
  await mode(1,'history');
  assert.equal(await label(),s.insights.history.rate.toFixed(1)+' tok/s');
  assert.match(await content(),/同模型历史/);
  await click('.pt-speed-history > summary');
  assert.match(await content(),/整轮加权/);
  assert(await page(q('.pt-spark .missing')+'!==null'));
  assert.doesNotMatch(await content(),/private-/);
  checkRows(await geometry());
  ok('same-model history, gaps and accessible foldout independent of model analysis');
  await push({...s,insights:{...s.insights,history:{...s.insights.history,count:0,rate:null,points:[]}}});
  assert.equal(await label(),live);
  assert.match(await content(),/样本不足/);
  await mode(2,'last');
  assert.match(await label(),/^\d+\.\d tok\/s$/);
  assert(!await page(q('.turn-chart')+'!==null'));
  await mode(0,'dynamic');
  assert.equal(await label(),live);
  await click('#pt-speed');
  ok('three modes and missing-history fallback after repeated switches');
}
