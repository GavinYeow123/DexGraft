import {afterPaint} from './browser-driver.mjs';
import assert from 'node:assert/strict';
import {Ledger} from '../src/telemetry.mjs';
import {delay} from '../src/bridge.mjs';

export function sampleLog(id,options={},base=Date.UTC(2026,10,25,4)) {
  const l=new Ledger(id,{localStats:true,...options});
  const put=(n,type,payload)=>l.ingest(JSON.stringify({timestamp:new Date(base+n*1000),type,payload}));
  put(0,'session_meta',{id});
  const totals={};
  for(let i=0;i<18;i++){
    const turn_id='private-'+i, n=i*86400;
    const model=i%5===0?'gpt-alpha':'gpt-beta',effort=i%5===0?'high':'max';
    put(n,'turn_context',{model,effort,turn_id,cwd:i<9?'private-1':'private-2'});
    put(n+1,'event_msg',{type:'task_started',turn_id});
    const input=3000+400*i, output=300+((i*313)%670);
    const u={input_tokens:input,cached_input_tokens:Math.floor(input*(.35+.03*i)),
      output_tokens:output,total_tokens:input+output,reasoning_output_tokens:80+i};
    // The fixture has one response per turn. Only the thread counters span turns.
    for(const [k,v] of Object.entries(u))totals[k]=(totals[k]??0)+v;
    put(n+6,'token_usage_record',{turn_id,model,usage:u,turn_token_usage:u,thread_token_usage:totals,
      thread_id:id,response_id:'private-response-'+i});
    if(i!==17) put(n+10,'event_msg',{type:i===8?'turn_aborted':'task_complete',turn_id,
      duration_ms:10000+i*300,time_to_first_token_ms:1023});
    if(i===3 || i===14) put(n+20,'compacted',{compaction_response_id:'private-compaction-'+i});
  }
  return l;
}

export async function checkInsights({widget,conn,page,click,ok,resize,snap,q,ids,measure:geometry,checkRows}) {
  // Keep the final active report within its real clock lease. Other suites
  // still use the fixed dates for charts, filters and calendar assertions.
  const l=sampleLog(ids[0],{modelCache:false},Date.now()-17*86400000-6000);
  const s=l.view();
  assert.equal(l.audit.threadDifferences,0);
  assert.equal(s.thread.total,l.analysis.responses.reduce((n,r)=>n+r.usage.total,0));
  const push=async(snapshot=s)=>{
    const p=await widget.pulse();
    assert(await widget.update(p.id,snapshot,p.settings,p.epoch));
    await afterPaint(conn,100);
  };
  const label=()=>page(q('.speed-label')+'.textContent');
  const pendingClock=()=>page(q('.dg-pending-time')+'.innerText');
  const pendingLeader=async()=>{
    const [timer,composer]=await page('['+q('.dg-pending-time')+'.innerText,'+q('.speed-label')+'.innerText]');
    assert.match(timer,timerLabel);
    assert.equal(timer,composer);
    assert(!await page(q('.pt-speed-compare')+'?.checkVisibility()'));
  };
  const content=()=>page(q('.speed-details')+'.innerText');
  const hint=()=>page(q('#pt-speed')+'.dataset.hint');
  const timerLabel=/^(?:\d+s|\d+:\d{2}(?::\d{2})?)$/;
  // The one-second refresh is independent of the report's millisecond phase.
  const tick=async(read,before)=>{
    for(let i=0;i<25 && await read()===before;i++)await delay(100);
    assert.notEqual(await read(),before);
  };
  const turnLabel=async expected=>{
    assert.equal(await label(),expected);
    assert.equal(await page(q('.pt-speed-lead strong')+'.textContent'),expected);
    assert.equal(await page(q('.measure-text')+'.textContent'),expected);
  };
  const sendKey=async(key,code)=>{
    for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',
      {type,key,code:key,windowsVirtualKeyCode:code,...(key==='Enter'&&type==='keyDown'?{text:'\r'}:{})});
  };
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
  // The clock must run before the first usage report, independent of the speed mode.
  const timing={status:'running',startMs:Date.now()-59000,liveUntilMs:Date.now()+60000,
    totalMs:2698000,closedMs:2698000,valid:4,turns:5,firstTokenCount:3,averageFirstTokenMs:6600,
    timedTools:2,toolCalls:2,toolMs:15000};
  const visibilityHooks=()=>widget.evaluate('globalThis.ptTimerHooks.size');
  assert(await widget.evaluate(`(()=>{
    const hooks=globalThis.ptTimerHooks=new Set();
    for(const k of ['addEventListener','removeEventListener']){
      const original=document[k];
      document[k]=function(type,fn,...rest){
        if(type==='visibilitychange')hooks[k==='addEventListener'?'add':'delete'](fn);
        return original.call(this,type,fn,...rest);
      };
    }
    return true;
  })()`));
  await push({speed:{},timing});
  assert.equal(await visibilityHooks(),1);
  const initialTimer=await label();
  assert.match(initialTimer,timerLabel);
  assert.match(await hint(),/尚无用量上报/);
  assert.doesNotMatch(await hint(),/等待连续输出/);
  assert.match(await content(),/本轮已运行[\s\S]*会话累计运行/);
  assert.doesNotMatch(await content(),/含本轮/);
  assert.match(await page(q('.pt-clock .pt-kv-row:nth-child(2)')+'.title'),/含本轮/);
  assert.match(await content(),/平均首 Token 延迟[\s\S]*6.6 秒/);
  assert.match(await content(),/工具用时[\s\S]*15 秒/);
  // Grow only rendered text. No token_usage_record or completed turn is sent.
  const sampling=()=>page(q('#pt-speed')+'.hasAttribute("data-sampling")');
  await page(`(()=>{
    const note=document.querySelector('#pt-layout .note');
    const add=(parent,key,value='')=>{
      const el=document.createElement('div');el.setAttribute('data-'+key,value);parent.append(el);return el;
    };
    const turn=add(note,'turn-transcript','live');
    turn.style.cssText='height:14px;overflow:hidden';
    const fake=add(add(turn,'work-side-chat'),'markdown-text-style','assistant-message');
    const user=add(turn,'user-message-bubble');
    const reply=add(turn,'markdown-text-style','assistant-message');
    const control=document.createElement('button');
    reply.append('固定文本',control);
    const hidden=['display:none','visibility:hidden','opacity:0','content-visibility:hidden'].map(css=>{
      const parent=document.createElement('div');
      parent.style.cssText=css;
      reply.append(parent);
      return add(parent,'nested');
    });
    globalThis.streamTest={turn,reply,control,user,fake};
    streamTest.timer=setInterval(()=>{
      for(const node of [fake,control,user,...hidden])node.append('IGNORE_THIS_TEXT');
    },100);
  })()`);
  await delay(1650);
  assert.equal(await sampling(),false);
  await tick(label,initialTimer);
  assert.match(await label(),/^1:\d\d$/);
  await pendingLeader();
  await page(`streamTest.timer2=setInterval(()=>streamTest.reply.append("生成文字"),100)`);
  for(let n=0;n<35 && !await sampling();n++)await delay(100);
  assert(await sampling(),'composer samples a continuous visible reply before the first usage report');
  const secondary=()=>page(q('.pt-visible-rate strong')+'.textContent');
  const estimate=async()=>parseFloat((await secondary()).replace(/^≈/,''));
  assert.match(await secondary(),/^≈\d+\.\d tok\/s$/);
  assert.match(await label(),timerLabel);
  const slower=await estimate();
  assert(slower>=10 && slower<90,slower);
  assert.match(await hint(),/可见输出估速[\s\S]*近 3 秒/);
  assert.doesNotMatch(await hint(),/文字增量估算|等待连续输出/);
  assert.match(await content(),/可见输出估速[\s\S]*tok\/s/);
  assert.doesNotMatch(await content(),/等待速度数据|生成文字|IGNORE_THIS_TEXT/);
  await click('.pt-speed-top .pt-info');
  assert.match(await content(),/文字增量估算，不含隐藏推理和工具/);
  await click('.pt-speed-top .pt-info');
  assert.doesNotMatch(await content(),/文字增量估算/);
  const latest={at:new Date(timing.startMs-1000).toISOString(),model:'test',output:500,durationMs:20000,rate:25};
  await push({speed:{latest},timing,model:'current-model'});
  assert.match(await label(),timerLabel);
  assert.equal(await page(q('.dg-pop-speed-model')+'.textContent'),'current-model');
  const reference=/上轮均速\s*25\.0 tok\/s · test/;
  assert.match(await hint(),reference);
  assert.match(await page(q('.pt-first-report')+'.innerText'),/尚无用量上报/);
  assert.match(await page(q('.pt-speed-top')+'.innerText'),/本轮已运行/);
  assert.match(await page(q('.pt-speed-history summary')+'.innerText'),/上一轮均速[\s\S]*test[\s\S]*25\.0 tok\/s/);
  assert(!await page(q('.dg-speed-grid')+'.checkVisibility()'));
  assert.match(await content(),/可见输出估速 · 近 3 秒/);
  await pendingLeader();
  await snap('speed-first-report');
  await page('clearInterval(streamTest.timer2);streamTest.timer2=setInterval(()=>streamTest.reply.append("生成文字".repeat(6)),100)');
  for(let n=0;n<25 && !(await estimate()>slower*1.5);n++)await delay(100);
  assert(await estimate()>slower*1.5);
  assert.match(await label(),timerLabel);
  await page('clearInterval(streamTest.timer2)');
  await delay(2000);
  assert.equal(await sampling(),false);
  assert.match(await label(),timerLabel,'a pause before usage must not substitute the previous turn average');
  assert.match(await hint(),reference);
  assert.doesNotMatch(await hint(),/等待连续输出|可见输出估速/);
  assert(!await page(q('.pt-visible-rate')+'.checkVisibility()'));
  await tick(pendingClock,await pendingClock());
  await pendingLeader();
  await click('.pt-speed-history summary');
  assert.match(await page(q('.dg-speed-grid')+'.innerText'),/上轮首 Token 延迟[\s\S]*上轮耗时\s*20 秒[\s\S]*上轮输出\s*500 Token/);
  await click('.pt-speed-history summary');
  await push({speed:{},timing});
  assert.match(await label(),timerLabel);
  await page('clearInterval(streamTest.timer);streamTest.reply.replaceChildren("a".repeat(65537))');
  await delay(650);
  assert.match(await content(),/回复较长，已暂停文字估速/);
  await push({speed:{latest},timing});
  assert.match(await hint(),/回复较长，已暂停文字估速/);
  assert.match(await hint(),reference);
  assert.match(await label(),timerLabel);
  await pendingLeader();
  assert.match(await page(q('.pt-speed-history summary')+'.innerText'),/25\.0 tok\/s/);
  const longTurn={...latest,at:new Date(timing.startMs+20000).toISOString(),rate:42,output:840,responses:3};
  await push({speed:{latest,current:longTurn,points:[longTurn]},timing});
  await turnLabel('42.0 tok/s');
  assert(!await sampling());
  assert.match(await hint(),/本轮估算 42\.0 tok\/s[\s\S]*回复较长/);
  await push({speed:{latest},timing});
  assert.match(await label(),timerLabel,'never substitute the last turn after losing current reports');
  await page('streamTest.reply.replaceChildren("短回复")');
  await delay(650);
  assert.doesNotMatch(await content(),/回复较长/);
  await page('streamTest.reply.replaceChildren(...Array(2049).fill("a"))');
  await delay(650);
  assert.match(await content(),/回复较长，已暂停文字估速[\s\S]*上一轮均速[\s\S]*25\.0 tok\/s/);
  assert.match(await label(),timerLabel);
  await page('streamTest.turn.remove();delete globalThis.streamTest');
  await checkToolClock();
  async function checkToolClock(){
    const thread_id=ids[0],turn_id='tool-clock',base=Date.now()-11000;
    const log=new Ledger(thread_id);
    const put=(ms,type,payload)=>log.ingest(JSON.stringify({timestamp:new Date(base+ms),type,payload}));
    const event=(ms,type,fields={})=>put(ms,'event_msg',{type,thread_id,turn_id,...fields});
    const item={id:'tool-1',type:'CommandExecution'};
    put(0,'session_meta',{id:thread_id});
    event(0,'task_started');
    put(4900,'response_item',{type:'function_call',turn_id,call_id:item.id});
    event(5000,'item_started',{item,started_at_ms:base+5000});
    await push(log.view());
    const tool=()=>page(q('.pt-tool-time')+'?.innerText');
    const first=await tool();
    assert.match(first,/工具已运行\s*\d+ 秒/);
    assert.match(await label(),timerLabel);
    const usage={input_tokens:400,output_tokens:130,total_tokens:530,reasoning_output_tokens:60};
    put(5000,'token_usage_record',{thread_id,turn_id,response_id:'tool-call',model:'model-a',usage,
      turn_token_usage:usage,thread_token_usage:usage});
    await push(log.view());
    await turnLabel('26.0 tok/s');
    const age=()=>page(q('.pt-speed-age')+'.innerText');
    const reported=await age();
    assert.match(reported,/\d+ 秒前上报/);
    assert.match(await hint(),/本轮估算 26\.0 tok\/s · model-a[\s\S]*\d+ 秒前上报/);
    await tick(age,reported);
    assert.match(await tool(),/工具已运行\s*\d+ 秒/);
    assert.notEqual(await tool(),first);
    await turnLabel('26.0 tok/s');
    await snap('speed-active-tool');
    event(10000,'item_completed',{item,started_at_ms:base+5000,completed_at_ms:base+10000});
    await push(log.view());
    assert.doesNotMatch(await content(),/工具已运行/);
    await turnLabel('26.0 tok/s');
    ok('verified tool and report clocks advance independently of the plain, frozen turn rate');
  }
  await checkReplySpeed();
  async function checkReplySpeed(){
    // Exercise the actual ledger, bridge, isolated-world events and final reading.
    const thread_id=ids[0],turn_id='live-speed',itemId='final-1',base=Date.now()-12000;
    const log=new Ledger(thread_id);
    let ordinal=0;
    const put=(ms,type,payload)=>log.ingest(JSON.stringify({timestamp:new Date(base+ms),ordinal:++ordinal,type,payload}));
    const event=(ms,type,fields={})=>put(ms,'event_msg',{type,thread_id,turn_id,...fields});
    put(0,'session_meta',{id:thread_id});
    put(0,'turn_context',{thread_id,turn_id,model:'model-a'});
    event(0,'task_started');
    const usage={input_tokens:500,output_tokens:250,total_tokens:750,reasoning_output_tokens:100};
    put(4000,'token_usage_record',{thread_id,turn_id,response_id:'first',model:'model-a',usage,turn_token_usage:usage,thread_token_usage:usage});
    const info={last_token_usage:usage,total_token_usage:usage,model_context_window:1000,last_usage_includes_reasoning:true};
    event(5500,'token_count',{info});
    await push(log.view());
    await turnLabel('62.5 tok/s');
    assert.doesNotMatch(await hint(),/等待连续输出/);
    await page(`(()=>{
      const send=(method,fields)=>window.dispatchEvent(new MessageEvent('message',{origin:location.origin,source:window,
        data:{type:'mcp-notification',hostId:'local',method,params:{threadId:${JSON.stringify(thread_id)},turnId:'live-speed',...fields}}}));
      const item={id:'final-1',type:'agentMessage'};
      send('item/started',{item});
      const timer=setInterval(()=>send('item/agentMessage/delta',{itemId:item.id,delta:'abcd'.repeat(5)}),100);
      globalThis.endSpeedStream=()=>{clearInterval(timer);send('item/completed',{item});delete globalThis.endSpeedStream;};
    })()`);
    try{
      for(let n=0;n<35 && !await sampling();n++)await delay(100);
      assert(await sampling(),'native deltas work without a rendered reply');
      assert.match(await content(),/原生增量估速 · 近 3 秒/);
      assert.match(await secondary(),/^≈\d+\.\d tok\/s$/);
      await turnLabel('62.5 tok/s');
      assert(await page('parseFloat(getComputedStyle('+q('.pt-speed-lead strong')+').fontSize)>parseFloat(getComputedStyle('+q('.pt-visible-rate strong')+').fontSize)'));
      await snap('speed-native-text');
    }finally{await page('endSpeedStream()');}
    await delay(450);
    await turnLabel('62.5 tok/s');
    assert(!await sampling());
    event(9000,'item_completed',{item:{type:'AgentMessage',id:itemId,phase:'final_answer'},
      content_token_count:100,started_at_ms:base+7000,completed_at_ms:base+9000});
    event(10000,'task_complete',{duration_ms:10000,time_to_first_token_ms:500});
    await push(log.view());
    await turnLabel('25.0 tok/s');
    assert.equal(await secondary(),'50.0 tok/s');
    assert.equal(await sampling(),false);
    const completeHint=/上轮均速 25\.0 tok\/s · model-a[\s\S]*回复均速 · 50\.0 tok\/s/;
    assert.match(await hint(),completeHint);
    assert.match(await content(),/最终回复均速[\s\S]*50\.0 tok\/s[\s\S]*整轮均速[\s\S]*25\.0 tok\/s/);
    assert.match(await page(q('.pt-reply-start')+'.innerText'),/最终回复前\s*7 秒/);
    assert.equal(await page(q('.pt-reply-duration')+'.innerText'),'100 Token / 2 秒');
    assert.equal(await page(q('.pt-turn-duration')+'.innerText'),'250 Token / 10 秒');
    assert(await page(q('.pt-reply-duration')+'.checkVisibility() && !'+q('.pt-speed-history')+'.open'));
    assert(!await page(q('.pt-tool-time')+'?.checkVisibility()'));
    await snap('speed-final-reply');
    await click('.pt-speed-help');
    assert.match(await content(),/原生内容 Token 数/);
    await click('.pt-speed-help');
    const model=()=>page(q('.dg-pop-speed-model')+'.textContent');
    const preview=()=>page(q('#pt-speed')+'.dataset.hint');
    assert.equal(await model(),'model-a');
    const hover=async capture=>{
      await click('#pt-speed');
      const move=point=>conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
      await move({x:1,y:1});
      const {x,y,width,height}=await page(q('#pt-speed')+'.getBoundingClientRect().toJSON()');
      await move({x:x+width/2,y:y+height/2});
      const opened=()=>page(q('.ring-hint')+'.matches(":popover-open")');
      for(let n=0;n<30&&!await opened();n++)await delay(50);
      assert(await opened());
      assert.equal(await page(q('.ring-hint')+'.textContent'),await preview());
      if(capture)await snap('speed-model-source-hover');
      await click('#pt-speed');
    };
    const a=log.view();
    assert.deepEqual([a.speed.latest.rate,a.insights.trend[0].rate,a.insights.history.rate],[25,25,25]);
    assert.equal(a.insights.history.count,1);
    assert.equal(a.thread.output,250);
    assert.match(await content(),/推理占输出 40\.0%/);
    const pairLayout=()=>page(`(()=>{
      const hero=${q('.dg-rate-block')},grid=${q('.dg-speed-grid')};
      const box=hero.getBoundingClientRect();
      return [...hero.querySelectorAll('.pt-speed-value,.pt-turn-duration,.pt-reply-duration'),...grid.children].map(el=>{
        const r=el.getBoundingClientRect();
        return [r.left-box.left,r.top-box.top,r.width,r.height];
      });
    })()`);
    const layout=await pairLayout();
    assert.equal(layout.length,6);
    assert(layout.every(([,y,w,h])=>y>=0&&w>0&&h>0));
    assert(layout[0][0]>layout[1][0] && layout[2][0]<layout[3][0],'each amount and duration is under its matching rate');
    assert.equal(layout[2][1],layout[3][1]);
    await click('.pt-speed-history > summary');
    assert(await page(q('.pt-reply-duration')+'.checkVisibility()'));
    assert.deepEqual(await pairLayout(),layout,'opening reasoning does not hide or reflow the rate inputs');
    const expanded=await content();
    assert.match(expanded,/上轮推理 40\.0%\s*100 \/ 250/);
    assert.match(expanded,/250 Token \/ 10 秒/);
    assert.match(expanded,/会话累计运行\s*10 秒/);
    assert.match(expanded,/会话输出\s*250/);
    assert.match(expanded,/首 Token 延迟\s*500 毫秒/);
    assert.match(expanded,/上轮工具调用\s*0 次/);
    await snap('speed-reply-expanded');
    await click('.pt-speed-history > summary');
    assert.match(await content(),/推理占输出 40\.0%/);
    assert(await widget.evaluate('Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async t=>{globalThis.brief=t}}}) && true'));
    const copy=async()=>{
      assert.equal(await page(q('.pt-speed-foot .pt-copy-btn')+'.innerText'),'复制会话摘要');
      await widget.evaluate('delete globalThis.brief');
      await click('.pt-speed-foot .pt-copy-btn');
      return widget.evaluate('globalThis.brief');
    };
    try {
      await hover();
      const first=await copy();
      assert.match(first,/model-a.*上下文 75%.*上轮 25\.0 tok\/s$/);
      assert.doesNotMatch(first,/50\.0 tok\/s|快照/);
      const b={thread_id,turn_id:'next-speed',model:'model-b'};
      put(10200,'turn_context',b);
      await push(log.view());
      assert.equal(await model(),'model-a');
      assert.match(await preview(),completeHint);
      assert.match(await preview(),/model-a/);
      assert.doesNotMatch(await preview(),/model-b/);
      await hover(true);
      await click('.pt-speed-history > summary');
      assert.equal(await page(q('.pt-reply-duration')+'.innerText'),'100 Token / 2 秒');
      await snap('speed-reply-source');
      await click('.pt-speed-history > summary');
      const pending=await copy();
      assert.match(pending,/model-b.*快照 · 待配对.*上轮 25\.0 tok\/s \(model-a\)/);
      assert.doesNotMatch(pending,/50\.0 tok\/s/);
      event(10300,'task_started',b);
      await push(log.view());
      assert.match(await label(),timerLabel);
      assert.equal(await model(),'model-b');
      assert.doesNotMatch(await content(),/最终回复前|回复均速|回复用时/);
      put(11000,'token_usage_record',{...b,response_id:'second',usage,turn_token_usage:usage,thread_token_usage:usage});
      event(11100,'token_count',{...b,info});
      await push(log.view());
      await turnLabel('357.1 tok/s');
      assert.equal(await model(),'model-b');
      assert.doesNotMatch(await preview(),/model-a|50\.0 tok\/s/);
      await hover();
      const paired=await copy();
      assert.match(paired,/model-b.*上下文 75%.*本轮估 ≈357\.1 tok\/s/);
      assert.doesNotMatch(paired,/快照|待配对|model-a/);
      event(11800,'task_complete',{...b,duration_ms:1500});
      await push(log.view());
      await turnLabel('166.7 tok/s');
      assert.equal(await model(),'model-b');
      assert.match(await preview(),/上轮均速 166\.7 tok\/s · model-b/);
      assert.doesNotMatch(await preview(),/model-a|回复均速/);
      await hover();
      const complete=await copy();
      assert.match(complete,/model-b.*上轮 166\.7 tok\/s$/);
      assert.doesNotMatch(complete,/快照|待配对|model-a/);
    } finally {await widget.evaluate('(delete navigator.clipboard,delete globalThis.brief)');}
    assert.equal((expanded.match(/40\.0%/g)||[]).length,1,expanded);
    assert.equal((expanded.match(/250 Token \/ 10 秒/g)||[]).length,1,expanded);
    assert.equal((expanded.match(/100 Token \/ 2 秒/g)||[]).length,1,expanded);
    assert.equal((expanded.match(/\b250\b/g)||[]).length,3,'turn rate inputs, reasoning denominator and independent session total');
    // Equal numeric rates are not proof of equal scope.
    await push({...a,speed:{...a.speed,latest:{...a.speed.latest,reply:{output:50,durationMs:2000,rate:25}}}});
    assert.doesNotMatch(await content(),/最终回复前/);
    for(const selector of ['.pt-visible-rate strong','.pt-speed-lead strong']){
      assert(await page(q(selector)+'.checkVisibility()'));
      assert.equal(await page(q(selector)+'.textContent'),'25.0 tok/s');
    }
    ok('one reasoning share with independent reply, turn and session totals and model provenance through the first pairing');
    ok('native deltas are scoped to the running turn, final reply and turn averages stay distinct');
  }
  await push({speed:{},timing});
  ok('CSS-hidden descendants contribute no visible speed, the primary rate follows the composer and bounded fallbacks explain their source');
  ok('secondary estimate follows only visible assistant deltas, ignores controls and side chats, and expires during a pause');
  const held=await page(`globalThis.heldClock=${q('.pt-clock strong')},heldClock.textContent`);
  await delay(1200);
  assert.notEqual(await page('heldClock.textContent'),held);
  assert.match(await page('heldClock.textContent'),/1 分/);
  await click('#pt-speed');
  assert.equal(await visibilityHooks(),0);
  assert(await widget.evaluate('(delete document.addEventListener,delete document.removeEventListener,delete globalThis.ptTimerHooks)'));
  const stopped=await page('heldClock.textContent');
  const closedTimer=await label();
  await delay(1200);
  await tick(label,closedTimer);
  assert.equal(await page('heldClock.textContent'),stopped);
  assert.match(await label(),timerLabel);
  // Only the composer is mounted. A new report need not arrive at the deadline.
  const lease=ms=>push({speed:{latest,current:longTurn,points:[longTurn]},timing:{...timing,liveUntilMs:Date.now()+ms}});
  await lease(750);
  assert.equal(await label(),'42.0 tok/s');
  await tick(label,'42.0 tok/s');
  assert.equal(await label(),'—');
  assert.match(await hint(),/状态待更新/);
  assert.doesNotMatch(await hint(),/tok\/s/);
  await lease(10000);
  assert.equal(await label(),'42.0 tok/s');
  assert.match(await hint(),/本轮估算 42\.0 tok\/s/);
  assert.doesNotMatch(await hint(),/状态待更新/);
  assert(await page(q('.panel')+'.hidden'));
  ok('the closed composer keeps time, discards an expired live rate and recovers when the lease renews');
  await click('#pt-speed');
  await push({speed:{},timing:{...timing,liveUntilMs:Date.now()-1}});
  assert.equal(await label(),'—');
  assert.doesNotMatch(await content(),/含本轮|本轮已运行/);
  assert.match(await content(),/已记录[\s\S]*44 分 58 秒/);
  await push({speed:{},timing:{...timing,status:'failed',turnMs:15200,failed:1,partial:true}});
  assert.equal(await label(),'—');
  assert.match(await content(),/失败[\s\S]*15 秒/);
  const closed={...timing,status:'completed',firstTokenMs:2400,turnMs:48200,turnToolMs:31000,toolMs:150000};
  await push({speed:{},timing:closed});
  assert.equal(await label(),'48s','reliable completed timing survives a missing speed sample');
  const breakdown=(patch={},r={})=>push({speed:{latest:{...latest,reasoning:392,...r}},timing:{...closed,...patch}});
  await breakdown();
  assert(await page(q('.dg-speed-grid')+'.checkVisibility()'));
  assert(!await page(q('.pt-reasoning-bar')+'.checkVisibility()'));
  await click('.pt-speed-history > summary');
  assert.match(await content(),/上轮推理 78\.4%[\s\S]*392 \/ 500/);
  assert.deepEqual(await page(`[...${q('.pt-time-breakdown')}.children].map(b=>b.title.split('\\n')[0])`),
    ['首 Token · 2,400 毫秒 · 5%','工具 · 31,000 毫秒 · 64.3%','其余 · 14,800 毫秒 · 30.7%']);
  assert.equal(await page(q('.pt-reasoning-bar')+'.offsetHeight'),6);
  assert(await page(`(()=>{
    const sections=${q('.pt-time-breakdown')},labels=${q('.pt-time-legend')};
    const fills=[...sections.children].map(node=>getComputedStyle(node).backgroundColor);
    return new Set(fills).size===3 && fills.every((color,i)=>
      getComputedStyle(labels.children[i],'::before').backgroundColor===color &&
      Math.abs(sections.children[i].getBoundingClientRect().width/sections.getBoundingClientRect().width-
        [2400,31000,14800][i]/48200)<.001);
  })()`));
  const luminance=css=>css.match(/\d+/g).reduce((sum,n,i)=>{
    const c=n/255;
    return sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
  },0);
  let minContrast=Infinity;
  for(const percent of [0,1,28.9,50,99,100]){
    await breakdown({},{output:1000,reasoning:Math.round(percent*10)});
    const {width,fill,colors}=await page(`(()=>{
      const bar=${q('.pt-reasoning-bar')},part=bar.firstElementChild;
      const host=bar.getRootNode().host,original=host.getAttribute('data-accent'),dark=host.hasAttribute('data-pt-dark');
      const colors=[];
      try{
        for(const night of [true,false])for(const accent of ['violet','blue']){
          host.toggleAttribute('data-pt-dark',night);
          host.dataset.accent=accent;
          colors.push([getComputedStyle(bar).backgroundColor,getComputedStyle(part).backgroundColor]);
        }
      }finally{
        host.toggleAttribute('data-pt-dark',dark);
        if(original===null)delete host.dataset.accent;else host.dataset.accent=original;
      }
      return {width:bar.getBoundingClientRect().width,fill:part.getBoundingClientRect().width,colors};
    })()`);
    assert(width>0 && Math.abs(fill-width*percent/100)<.05,JSON.stringify({width,fill,percent}));
    assert.equal(await page(q('.pt-reasoning-label strong')+'.textContent'),'上轮推理 '+percent.toFixed(1)+'%');
    for(const pair of colors){
      const [low,high]=pair.map(luminance).sort((a,b)=>a-b);
      minContrast=Math.min(minContrast,(high+.05)/(low+.05));
      assert((high+.05)/(low+.05)>=3,'Reasoning contrast at '+percent+'%: '+pair.join(' / '));
    }
  }
  await breakdown();
  try {
    await conn.send('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'active'}]});
    const [track,fill]=await page(`[getComputedStyle(${q('.pt-reasoning-bar')}).backgroundColor,
      getComputedStyle(${q('.pt-reasoning-bar span')}).backgroundColor]`);
    assert.notEqual(track,fill);
  } finally { await conn.send('Emulation.setEmulatedMedia',{features:[]}); }
  ok('six reasoning shares retain geometry in both palettes, minimum contrast '+minContrast.toFixed(2)+':1 and distinct system colors');
  for (const width of [320,302,276]) {
    const shape=await page(`(()=>{
      const box=${q('.panel')};
      box.style.maxWidth='${width}px';
      const nodes=[...box.querySelectorAll('.pt-time-parts *, .pt-reasoning-share *')];
      return [box.offsetWidth,box.scrollWidth-box.clientWidth,nodes.every(el=>!el.textContent ||
        parseFloat(getComputedStyle(el).fontSize)>=12 && el.scrollWidth-el.clientWidth<=1)];
    })()`);
    assert(shape[0]<=width && shape[1]<=1 && shape[2],JSON.stringify(shape));
  }
  const timedReply=async end=>{
    const log=new Ledger(ids[0]),turn_id='measured',thread_id=ids[0],base=Date.now()-11000;
    const put=(n,type,payload)=>log.ingest(JSON.stringify({timestamp:new Date(base+n),type,payload}));
    const event=(n,type,fields={})=>put(n,'event_msg',{thread_id,turn_id,type,...fields});
    put(0,'session_meta',{id:thread_id});
    event(0,'task_started');
    put(2000,'response_item',{type:'function_call',turn_id,call_id:'tool'});
    const item={type:'CommandExecution',id:'tool'};
    event(2000,'item_started',{item,started_at_ms:base+2000});
    event(end,'item_completed',{item,completed_at_ms:base+end});
    event(9000,'item_completed',{item:{type:'AgentMessage',id:'answer',phase:'final_answer'},
      content_token_count:100,started_at_ms:base+7000,completed_at_ms:base+9000});
    const usage={input_tokens:500,output_tokens:250,total_tokens:750};
    put(9000,'token_usage_record',{thread_id,turn_id,response_id:'one',model:'test',usage,
      turn_token_usage:usage,thread_token_usage:usage});
    event(10000,'task_complete',{duration_ms:10000,time_to_first_token_ms:500});
    await push(log.view());
  };
  await timedReply(5000);
  assert.deepEqual(await page(`[...${q('.pt-time-breakdown')}.children].map(b=>b.title.split('\\n')[0])`),
    ['首 Token · 500 毫秒 · 5%','工具 · 3,000 毫秒 · 30%','最终回复 · 2,000 毫秒 · 20%','其余 · 4,500 毫秒 · 45%']);
  assert.match(await page(q('.pt-time-legend span:nth-child(3)')+'.title'),/最终回复前 7 秒/);
  assert(await page(`(()=>{const box=${q('.panel')},bar=${q('.pt-time-breakdown')};
    box.style.maxWidth='276px';
    return box.scrollWidth<=box.clientWidth+1 && new Set([...bar.children].map(e=>getComputedStyle(e).backgroundColor)).size===4;
  })()`));
  await timedReply(8000);
  assert.equal(await page(q('.pt-time-breakdown')),null);
  assert.match(await page(q('.pt-clock')+'.innerText'),/上轮工具执行\s*6 秒[\s\S]*最终回复\s*2 秒[\s\S]*含并行重叠/);
  ok('only verified disjoint reply, first-token and tool times reduce the remainder');
  await breakdown({turnToolMs:47000});
  assert.equal(await page(q('.pt-time-breakdown')),null);
  assert.match(await content(),/上轮首 Token 延迟[\s\S]*上轮工具执行[\s\S]*含并行重叠/);
  await breakdown({turnOverlap:true},{reasoning:null});
  assert.equal(await page(q('.pt-time-breakdown,.pt-reasoning-bar')),null);
  await breakdown({turnToolMs:null,firstTokenMs:null},{output:0,reasoning:0});
  assert.equal(await page(q('.pt-time-breakdown,.pt-reasoning-bar')),null);
  await breakdown({turnToolMs:null},{reasoning:0});
  assert.equal(await page(q('.pt-time-breakdown')+'.childElementCount'),2);
  assert.equal(await page(q('.pt-reasoning-bar span')+'.style.width'),'0%');
  assert.doesNotMatch(await page(q('.pt-time-legend')+'.textContent'),/工具/);
  await breakdown({firstTokenMs:null});
  assert.equal(await page(q('.pt-time-breakdown')+'.childElementCount'),2);
  assert.doesNotMatch(await page(q('.pt-time-legend')+'.textContent'),/首 Token/);
  for (const status of ['running','interrupted','failed','unknown']) {
    await breakdown({status});
    assert.equal(await page(q('.pt-time-breakdown')),null);
  }
  ok('turn breakdown excludes cumulative time and overlaps, with reliable reasoning shares and no overflow through 276px');
  await click('.pt-speed-history > summary');
  await push();
  const demo={...s.speed.current,at:new Date().toISOString(),output:6106,durationMs:192000,rate:6106/192,toolCalls:2};
  await push({...s,speed:{...s.speed,current:demo,points:[demo]},timing:{...timing,startMs:Date.now()-192000,averageFirstTokenMs:6600,
    timedTools:6,toolCalls:6,toolMs:132000,previousFirstTokenMs:2400},timingCheck:'available'});
  assert.match(await content(),/本轮已运行[\s\S]+3 分/);
  assert.equal((await widget.pulse()).timingTicket,0);
  assert.doesNotMatch(await content(),/含本轮|轮级均速|流式起止|推理占比|工具 0 次|上次用量上报于/);
  await snap('session-runtime');
  await click('.pt-speed-history > summary');
  assert.equal(((await content()).match(/本轮已运行/g)||[]).length,1);
  await page(q('.pt-speed-history button.pt-speed-switch')+'.click()');
  assert.equal((await widget.pulse()).timingTicket,0);
  await click('.pt-speed-history button.pt-speed-switch');
  assert((await widget.pulse()).timingTicket>0);
  await click('#pt-speed');
  assert.equal((await widget.pulse()).timingTicket,0);
  await click('#pt-speed');
  await push();
  const live=await label();
  assert.match(live,/^\d+\.\d tok\/s$/);
  for(const selector of ['.speed-label','.measure-text']){
    assert.equal(await page(q(selector)+'.dataset.reserve'),'88.8 tok/s');
  }
  assert.equal(await page(q('.measure-text')+'.textContent'),live);
  assert.equal(await page(q('#pt-speed')+'.classList.contains("estimating")'),true);
  assert.match(await content(),/本轮累计估速/);
  assert.doesNotMatch(await content(),/缺少同响应计时|最近请求|不区分模型/);
  assert.equal(await page(q('[name=speedMode]')+'.options.length'),3);
  assert.equal(await page(q('[name=speedMode] [value=request]')+'===null'),true);
  assert.match(await page(q('#pt-speed')+'.getAttribute("aria-label")'),/本轮动态均速/);
  ok('speed shows a plain number with the estimate in the preview, no unavailable request mode, screen reader retains definition');
  const select=q('.dg-speed-select');
  assert.doesNotMatch(await content(),/轮级均速|流式起止时间/);
  assert.match(await page(q('#pt-speed')+'.dataset.hint'),/本轮估算 [\d.]+ tok\/s · gpt-beta[\s\S]+上轮均速 [\d.]+ tok\/s · 上轮首 Token 1\.02 秒/);
  assert(await page(q('.pt-speed-switch')+'===null'));
  await click('.pt-speed-help');
  assert.match(await content(),/轮级均速[\s\S]*耗时含思考、工具和等待[\s\S]*文字增量估算/);
  assert.equal(await page(q('.pt-speed-help')+'.ariaExpanded'),'true');
  await click('.pt-speed-help');
  assert.doesNotMatch(await content(),/耗时含思考、工具和等待/);
  await page(select+'.value="history";'+select+'.dispatchEvent(new Event("change"))');
  const initial=await widget.pulse();
  assert.equal(initial.settings.speedMode,'dynamic');
  assert.equal(await page(select+'.value'),'dynamic');
  await page(select+'.focus()');
  await sendKey('ArrowDown',40);
  assert.equal(await page(q('[name=speedMode]')+'.value'),'history');
  assert.equal(await label(),s.insights.history.rate.toFixed(1)+' tok/s');
  assert.equal((await widget.pulse()).epoch,initial.epoch);
  assert((await widget.pulse()).dirty>initial.dirty);
  for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',{type,key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
  assert.equal((await widget.pulse()).settings.speedMode,'last');
  assert(await page(select+'.matches(":focus") && '+select+'.value==="last"'));
  assert.equal(await label(),s.speed.latest.rate.toFixed(1)+' tok/s');
  await sendKey('Home',36);
  assert.equal(await label(),live);
  const changedMode=await widget.pulse(),retry='.dg-speed-failure button';
  await widget.settingsSaved(changedMode.dirty,false);
  assert(await page(q(retry)+'.checkVisibility()'));
  await page(q(retry)+'.click()');
  assert.equal((await widget.pulse()).dirty,0);
  await click(retry);
  const retried=await widget.pulse();
  assert(retried.dirty>changedMode.dirty);
  assert.deepEqual(retried.settings,changedMode.settings);
  await widget.settingsSaved(retried.dirty,true);
  assert(!await page(q(retry)+'.checkVisibility()'));
  ok('speed modes require trusted input, update Settings, retain epoch and explain the whole-turn clock');
  const aged=ms=>{
    const at=Date.now()-ms;
    const point={...s.speed.current,at:new Date(at).toISOString()};
    return push({...s,speed:{...s.speed,current:point,points:[point]},timing:{...s.timing,startMs:at-point.durationMs}});
  };
  await aged(93000);
  await turnLabel(live);
  assert(await page(q('#pt-speed')+'.classList.contains("stale")'));
  assert.match(await page(q('#pt-speed')+'.dataset.hint'),/等待新的用量上报/);
  assert.match(await content(),/等待更新 · 上次用量上报于/);
  assert(await page(q('.pt-speed-age')+'.checkVisibility() && !'+q('.pt-speed-history')+'.open'));
  assert.match(await page(q('.pt-speed-age')+'.textContent'),/上次用量上报于 1 分/);
  assert.doesNotMatch(await content(),/卡死|断流|重试/);
  await aged(1000);
  await turnLabel(live);
  assert(!await page(q('#pt-speed')+'.classList.contains("stale")'));
  assert.doesNotMatch(await page(q('#pt-speed')+'.dataset.hint'),/等待新的用量上报/);
  assert.doesNotMatch(await content(),/上次用量上报/);
  assert.match(await page(q('.pt-speed-age')+'.innerText'),/\d+ 秒前上报/);
  ok('report age updates beside the current rate and the stale warning clears on a fresh report');
  await push({...s,speed:{...s.speed,current:null,points:[]}});
  assert.match(await label(),timerLabel);
  assert.match(await content(),/尚无用量上报/);
  assert.match(await content(),/上一轮/);
  assert.equal(await page(q('.dg-rate-block')+'.querySelectorAll(".pt-speed-value").length'),1);
  const previous=s.speed.latest.rate.toFixed(1)+' tok/s';
  await pendingLeader();
  assert((await page(q('.pt-speed-history summary')+'.innerText')).includes(previous));
  assert.equal(await page(q('.pt-speed-note strong')+'.innerText'),previous);
  assert.equal(await page(q('.pt-time-detail')),null);
  assert.match(await page(q('.pt-speed-history .dg-speed-grid')+'.textContent'),/上轮首 Token 延迟/);
  assert(!await page(q('.pt-speed-history .dg-speed-grid')+'.checkVisibility()'));
  assert.equal(await page(q('.pt-sample-chart')+'.querySelectorAll("button").length'),12);
  assert(await page(q('.pt-rate-line')+'!==null && '+q('.pt-cache-line')+'===null'));
  assert(await page(`(()=>{
    const svg=${q('.pt-sample-chart svg')},lines=svg.querySelectorAll('line,path[stroke]');
    return svg.querySelectorAll('line').length===1 && lines.length>=5 &&
      svg.querySelector('.pt-rate-line').getAttribute('d').includes(' C') &&
      svg.querySelector('path:not([stroke])').getAttribute('d').endsWith(' 64 Z') &&
      [...lines].every(node=>getComputedStyle(node).vectorEffect==='non-scaling-stroke');
  })()`));
  const ticks=()=>page('[...'+q('.pt-spark-card')+'.querySelectorAll(".pt-speed-axis span")].map(t=>t.textContent)');
  const peak=Math.max(...s.insights.trend.slice(-12).map(p=>p.rate));
  assert.deepEqual(await ticks(),['90','0']);
  assert(await page(`(()=>{
    const box=${q('.pt-sample-chart')},plot=box.getBoundingClientRect();
    const left=box.previousElementSibling;
    const mean=${q('.pt-mean')}.getBoundingClientRect();
    const y=t=>(t.getBoundingClientRect().top-plot.top+t.getBoundingClientRect().height/2)/plot.height;
    return left.getBoundingClientRect().right<=plot.left && mean.bottom<=plot.top &&
      [left].every(axis=>axis.checkVisibility() && Math.abs(y(axis.firstChild)-8/72)<.02 &&
        Math.abs(y(axis.lastChild)-64/72)<.02) && plot.width>100 &&
      Math.abs(Number(box.querySelector('.pt-rate-line').getAttribute('d').split(' ')[1])-(64-56*${peak}/90))<1e-6 &&
      [...box.querySelectorAll('.pt-cursor')].every(dot=>dot.offsetWidth===dot.offsetHeight && dot.offsetHeight>0);
  })()`));
  await click('.dg-trend-metric [value=cache]');
  assert.deepEqual(await ticks(),['100%','0%']);
  assert(await page(q('.pt-rate-line')+'===null && '+q('.pt-cache-line')+'!==null'));
  const good=s.insights.trend.slice(-12).filter(p=>p.cached!=null && p.input>0);
  const total=k=>good.reduce((n,p)=>n+p[k],0);
  assert.equal(await page(q('.pt-mean')+'.textContent'),'近 12 轮均值 '+Number((100*total('cached')/total('input')).toFixed(1))+'%');
  await click('.dg-trend-metric [value=rate]');
  const firstLive={...s.speed.current,at:s.speed.latest.at,rate:20,output:20,durationMs:1000,cached:null};
  const current={...s.speed.current,responses:2};
  await push({...s,speed:{...s.speed,current,points:[firstLive,current]}});
  assert.deepEqual(await ticks(),['200','0']);
  assert.equal(await page(q('.pt-mean')+'.textContent'),'累计 '+current.rate.toFixed(1));
  assert(!await page(q('.dg-trend-metric')+'.checkVisibility()'));
  assert(!await page(q('.pt-cache-line')+'!==null'));
  ok('rounded trend axes align with the true peak and zero, and a single cache sample adds no second axis');
  // A live report can renew the clock without changing any chart measurement.
  const now=Date.now(),longClock={...timing,startMs:now-7200000,liveUntilMs:now+60000};
  const points=Array.from({length:12},(_,i)=>({...current,at:new Date(now-(11-i)*600000).toISOString(),
    output:(i+1)*12000,durationMs:(i+1)*600000,rate:20,responses:i+1}));
  const longSession=liveUntilMs=>({...s,speed:{...s.speed,current:points.at(-1),points},
    timing:{...longClock,liveUntilMs}});
  const heartbeat=ms=>push(longSession(longClock.liveUntilMs+ms));
  await heartbeat(0);
  await click('.pt-speed-history > summary');
  await page(`(()=>{
    const mark=globalThis.speedBeat={clock:${q('.pt-clock')},chart:${q('.turn-chart')},
      hero:${q('.pt-velocity')},fold:${q('.pt-speed-history')},panel:${q('.panel')}};
    mark.chart.querySelector('button').focus({preventScroll:true});
    mark.panel.scrollTop=16;
    mark.scroll=mark.panel.scrollTop;
  })()`);
  const retained=()=>page(`[speedBeat.hero,speedBeat.clock,speedBeat.chart,speedBeat.fold].map(el=>el.isConnected)`);
  const clockBefore=await page('speedBeat.clock.innerText');
  assert.match(clockBefore,/2 小时/);
  await heartbeat(0);
  await delay(1100);
  assert.notEqual(await page('speedBeat.clock.innerText'),clockBefore);
  assert.deepEqual(await retained(),[true,true,true,true]);
  await heartbeat(1000);
  await heartbeat(2000);
  assert.deepEqual(await retained(),[true,true,true,true]);
  assert(await page(q('.turn-chart button')+'.matches(":focus")'));
  assert.match(await page(q('.pt-speed-note')+'.innerText'),/第 1 次响应/);
  assert(await page(q('.pt-speed-history')+'.open && speedBeat.panel.scrollTop===speedBeat.scroll'));
  const hoverPoint=await page(`(()=>{
    const target=speedBeat.chart.querySelector('button:nth-of-type(6)');
    target.scrollIntoView({block:'nearest',behavior:'instant'});
    const r=target.getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2};
  })()`);
  await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',...hoverPoint});
  await delay(70);
  const reading=()=>page(q('.pt-speed-note')+'.innerText');
  const selected=await reading();
  assert.match(selected,/第 6 次响应/);
  const tickBefore=await page('speedBeat.clock.innerText');
  await push(longSession(Date.now()+800));
  await heartbeat(3000);
  await delay(1100);
  assert.deepEqual(await retained(),[true,true,true,true]);
  assert.notEqual(await page('speedBeat.clock.innerText'),tickBefore);
  assert.equal(await reading(),selected);
  assert(await page(q('.turn-chart button')+'.matches(":focus")'));
  await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:10,y:10});
  // Even an earlier replacement deadline is authoritative. A stale epoch
  // must not extend it. Wait for expiry without sending another update.
  await push(longSession(Date.now()+600));
  const stale=await widget.pulse();
  assert.equal(await widget.update(stale.id,longSession(now+90000),stale.settings,stale.epoch-1),false);
  await delay(1100);
  assert.equal(await page(q('.pt-clock.running')+'===null'),true);
  assert.equal(await label(),'—','no rate from an expired turn');
  assert.doesNotMatch(await content(),/本轮已运行/);
  assert.match(await content(),/已记录[\s\S]*44 分 58 秒[\s\S]*状态待更新/);
  const stoppedClock=await page('speedBeat.clock.innerText');
  await heartbeat(4000);
  assert(await page(q('.pt-clock.running')+'?.isConnected'));
  await push(longSession(Date.now()-1));
  assert.equal(await page(q('.pt-clock.running')+'===null'),true);
  assert.equal(await page('speedBeat.clock.innerText'),stoppedClock);
  ok('long turns preserve mounted chart, focus, hover, scroll and folds on renewal and honor shorter or expired timing');
  await page('delete globalThis.speedBeat');
  await click('.pt-speed-history > summary');
  const last={...s,speed:{...s.speed,current:null,points:[]},childCount:2,
    pricing:{scope:'last',partial:false,fx:7,cost:{usd:1,count:1,priced:1},
      threadCost:{usd:2,count:17,priced:17},threadPartial:false}};
  const prior={count:11,rate:51,median:49.2};
  const comparable={...last,timing:{...closed,turnMs:last.speed.latest.durationMs},
    insights:{...last.insights,history:{...s.insights.history,prior,median:48.5}}};
  await push(comparable);
  const baseRow=()=>page(q('.dg-speed-prior')+'?.innerText');
  assert.match(await baseRow(),/同档前 11 轮均速 51\.0\s*慢 9\.2 tok\/s/);
  assert.equal(await label(),previous);
  await click('.pt-speed-history > summary');
  assert.match(await content(),/同档前 11 轮中位数\s*49\.2 tok\/s/);
  assert.match(await page(q('.dg-speed-prior')+'.title'),/同模型、同档位，不含上轮/);
  await click('.pt-speed-history > summary');
  await push({...comparable,insights:{...comparable.insights,
    history:{...comparable.insights.history,crossEffort:true}}});
  assert.equal(await baseRow(),undefined);
  await push({...comparable,timing:{...longClock,liveUntilMs:Date.now()+60000}});
  assert.equal(await baseRow(),undefined);
  ok('completed turns compare against prior peers only, never another effort or the current timer');
  const recent=n=>{
    let i=0;
    const trend=s.insights.trend.slice(-12).map(p=>p.rate?{...p,usd:++i,firstTokenMs:i<=n?i*200:null}:p);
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
  assert.match(await content(),/首 Token · 近 12 轮有效 10\s*中位 1\.1 秒 · P90 1\.82 秒/);
  const aligned=()=>page(`(()=>{
    const row=${q('.pt-wait')},a=row.firstChild.getBoundingClientRect(),b=row.lastChild.getBoundingClientRect();
    return row.scrollWidth<=row.clientWidth && a.right<=b.left && Math.abs(a.top-b.top)<2 &&
      a.height<23 && b.height<23 && ${q('.panel')}.getBoundingClientRect().width<=Math.min(356,innerWidth-16);
  })()`);
  assert(await aligned());
  const slow=s.insights.trend.slice(-12).map(p=>p.rate?{...p,firstTokenMs:1152}:p);
  await push({...last,insights:{...s.insights,trend:slow}});
  assert.match(await content(),/中位 1\.15 秒 · P90 1\.15 秒/);
  assert(await aligned());
  const sizes=await page(`(()=>{
    const row=${q('.pt-wait')},plot=${q('.pt-spark-card')},host=row.getRootNode().host;
    const saved=host.dataset.density,measure=d=>{
      host.dataset.density=d;
      return [row.offsetHeight,parseFloat(getComputedStyle(plot).paddingTop)];
    };
    const readings=['compact','standard','comfortable'].map(measure);
    host.dataset.density=saved;
    return readings;
  })()`);
  for(const i of [0,1])assert(sizes[0][i]<sizes[1][i] && sizes[1][i]<sizes[2][i],JSON.stringify(sizes));
  await recent(3);
  assert.match(await content(),/首 Token · 近 12 轮有效 3\s*中位 400 毫秒/);
  assert.doesNotMatch(await content(),/P90/);
  await recent(2);
  assert.doesNotMatch(await content(),/首 Token · 近/);
  assert.equal(await page(q('.pt-wait')+'===null'),true);
  await click('.pt-speed-history > summary');
  ok('historical point charges, uncached inputs and TTFT percentiles respect selected points, gaps and minimum samples');
  const series=Array.from({length:25},(_,i)=>{
    const at=new Date(Date.UTC(2026,11,12,3,i)).toISOString();
    if(i===5)return {at,rate:null};
    const output=i===16?200:30+i,durationMs=i===16?50:1000;
    return {at,output,durationMs,rate:output*1000/durationMs,input:200,cached:100+i,responses:1,usd:i};
  });
  const chart=(trend,fields={})=>push({...last,...fields,insights:{...last.insights,trend}});
  const countPoints=()=>page(q('.pt-sample-chart')+'.querySelectorAll("button").length');
  const keyChart=async(key,code)=>{
    for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:code});
  };
  await chart(series.slice(0,24));
  assert.equal(await countPoints(),12);
  await page(q('.pt-speed-range button')+'.focus()');
  await keyChart('ArrowRight',39);
  assert.equal(await countPoints(),24);
  assert(await page(q('.pt-speed-range [value="24"]')+'.matches(":focus[aria-pressed=true]")'));
  assert.equal(await page(q('.pt-sample-chart')+'.querySelectorAll(".pt-rate-line").length'),2);
  assert.equal(await page(q('.pt-sample-chart')+'.querySelectorAll(".pt-spike").length'),1);
  assert(await page(q('.pt-sample-chart .missing')+'.checkVisibility()'));
  assert.equal((await ticks())[0],'85');
  const mean=series.slice(0,24).reduce((n,p)=>n+(p.output||0),0)*1000/22050;
  assert.equal(await page(q('.pt-mean')+'.textContent'),'近 24 轮均值 '+mean.toFixed(1));
  const spike=q('.pt-sample-chart button[title]');
  assert.match(await page(spike+'.getAttribute("aria-label")'),/超出图表上限 · 4000\.0 tok\/s/);
  const read=()=>page(q('.pt-spark-card .pt-speed-note')+'.textContent');
  const fixed=()=>page(q('.pt-spark-head')+'.textContent+'+q('.pt-spark-legend span:first-child')+'.textContent');
  const headings=await fixed();
  const point=await page(`(()=>{const r=${spike}.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
  await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
  await delay(70);
  const hovered=await read();
  assert.match(hovered,/↑ 4000\.0 tok\/s缓存 58\.0%/);
  assert.match(await page(q('.pt-turn-usage')+'.textContent'),usd?/\$16\.00/:/¥112\.00/);
  await page(q('.pt-sample-chart')+'.dataset.kept="yes"');
  await chart(series.slice(0,24),{childCount:1});
  assert.equal(await page(q('.pt-sample-chart')+'.dataset.kept'),'yes');
  assert.equal(await read(),hovered);
  await chart(series);
  assert.equal(await countPoints(),24);
  assert.equal(await read(),hovered);
  assert.equal(await fixed(),headings);
  await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:10,y:10});
  await delay(70);
  assert.match(await read(),/54\.0 tok\/s缓存 62\.0%/);
  await page(spike+'.focus()');
  await keyChart('Home',36);
  assert.match(await read(),/31\.0 tok\/s缓存 50\.5%/);
  await keyChart('End',35);
  assert.match(await read(),/54\.0 tok\/s缓存 62\.0%/);
  await keyChart('Home',36);
  assert.equal(await page(`[...${q('.pt-sample-chart')}.querySelectorAll('button')].filter(b=>b.tabIndex===0).length`),1);
  await keyChart('Tab',9);
  assert(await page(q('[data-point=turn-detail]')+'.matches(":focus")'));
  await keyChart('Tab',9);
  assert(await page(q('.pt-speed-history summary')+'.matches(":focus")'));
  // A bottom-anchored popover used to move its 84 px plot by 49 px on pin.
  // Send two clicks to one fixed coordinate, without re-locating the second hit.
  const mid=q('.pt-sample-chart button:nth-of-type(12)');
  const centre=()=>page(`(()=>{const r=${mid}.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
  const atPoint=await centre();
  for(const pinned of [true,false,true]){
    for(const type of ['mousePressed','mouseReleased'])
      await conn.send('Input.dispatchMouseEvent',{type,...atPoint,button:'left',clickCount:1});
    await delay(180);
    assert.equal(await page(mid+'.ariaPressed'),String(pinned));
    assert(Math.abs((await centre()).y-atPoint.y)<=1);
    assert.equal(await page(q('.pt-unpin')+'.checkVisibility()'),pinned);
  }
  await click('.pt-unpin');
  assert(!await page(q('.pt-spark-card')+'.hasAttribute("data-pinned")'));
  await click('.pt-sample-chart button');
  await click('.pt-speed-help');
  await keyChart('Escape',27);
  assert(await page(q('.pt-speed-help')+'.ariaExpanded==="false" && '+first+'.ariaPressed==="true"'));
  await page(q('.pt-speed-history summary')+'.focus()');
  await keyChart('Escape',27);
  assert(await page(first+'.ariaPressed==="false" && '+q('.panel')+'.matches(":popover-open")'));
  ok('pin and unpin use the same coordinate, and Escape respects help before clearing a pin from outside the plot');
  await click('.pt-sample-chart button');
  await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:10,y:10});
  assert.match(await read(),/31\.0 tok\/s缓存 50\.5%/);
  const primary=()=>page(q('.pt-speed-note strong')+'.innerText');
  assert.equal(await primary(),'31.0 tok/s');
  const textColor=()=>page('getComputedStyle('+q('.pt-speed-note strong')+').color');
  const speedColor=await textColor();
  await click('[data-point=turn-detail]');
  assert(await page(q('.pt-turn-usage')+'.checkVisibility()'));
  assert.match(await page(q('.pt-turn-usage')+'.innerText'),/未缓存 99 · 1 次响应 · API 估算/);
  await click('[data-point=turn-detail]');
  assert(!await page(q('.pt-turn-usage')+'.checkVisibility()'));
  await click('.dg-trend-metric [value=cache]');
  const locked=await read();
  assert.match(locked,/50\.5%31\.0 tok\/s/);
  assert.match(locked,/缓存 101 \/ 200/);
  assert.equal(await primary(),'50.5%');
  assert.notEqual(await textColor(),speedColor);
  assert(await page(q('.pt-sample-chart button')+'.ariaPressed==="true"'));
  await click('.pt-speed-history summary');
  await click('.pt-speed-details-link');
  assert(await page(q('.hub-session-tabs [data-opt=session-motion]')+'.ariaPressed==="true"'));
  assert(await page(q('.pt-rate-line')+'!==null && '+q('.pt-cache-line')+'!==null'));
  assert.equal(await page(q('.dg-pop-speed-model')+'.textContent'),'');
  assert.equal(await countPoints(),24);
  assert(await page(first+'.matches(":focus")'),'detail opens on the pinned sample');
  assert(await page(first+'.ariaPressed==="true"'));
  assert.match(await read(),/速度 31\.0.*缓存 50\.5%/);
  assert.match(await page(q('.pt-speed-pin')+'.innerText'),/已固定.*回到最新/s);
  assert.match(await page(q('.pt-mode-sync')+'.innerText'),/同步到输入框/);
  const beforeBrowse=await widget.pulse();
  await page(q('.pt-speed-modes button')+'.focus()');
  await keyChart('ArrowRight',39);
  assert(await page(q('.pt-speed-modes [value=history]')+'.matches(":focus")'));
  assert.equal((await widget.pulse()).settings.speedMode,beforeBrowse.settings.speedMode);
  assert.equal((await widget.pulse()).dirty,beforeBrowse.dirty);
  await sendKey('Enter',13);
  assert.equal((await widget.pulse()).settings.speedMode,'history');
  await click('.pt-speed-modes [value=dynamic]');
  assert.equal((await widget.pulse()).settings.speedMode,'dynamic');
  await click('.hub-session-tabs [data-opt=session-usage]');
  assert.equal(await page(q('.pt-spark-card')),null);
  await click('.hub-session-tabs [data-opt=session-motion]');
  assert.equal(await countPoints(),24);
  assert(await page(first+'.ariaPressed==="true"'));
  await page(first+'.focus()');
  const over=await page(`(()=>{
    const r=${q('.pt-sample-chart button:nth-of-type(3)')}.getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2};
  })()`);
  await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',...over});
  assert.match(await read(),/速度 33\.0.*缓存 51\.5%/);
  assert(await page(first+'.ariaPressed==="true"'));
  await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:10,y:10});
  assert.match(await read(),/速度 31\.0.*缓存 50\.5%/);
  await keyChart('ArrowRight',39);
  assert.match(await read(),/速度 32\.0.*缓存 51\.0%/);
  assert(await page(first+'.ariaPressed==="true"'));
  await keyChart('Tab',9);
  assert.match(await read(),/速度 31\.0.*缓存 50\.5%/);
  await click('.pt-speed-pin button');
  assert(!await page(q('.pt-spark-card')+'.hasAttribute("data-pinned")'));
  assert(await page(q('.pt-sample-chart button:last-child')+'.matches(":focus")'));
  assert.match(await read(),/速度 54\.0.*缓存 62\.0%/);
  await click('.pt-sample-chart button');
  await chart(series.slice(-1),{timing:null});
  assert.match(await content(),/速度趋势需同模型至少 2 个有效整轮/);
  await push({...last,insights:{...last.insights,trend:series,history:{...last.insights.history,effort:'low'}}});
  assert.equal(await countPoints(),12);
  assert(!await page(q('.pt-spark-card')+'.hasAttribute("data-pinned")'));
  await chart(series);
  ok('speed detail inherits range and pin, arrow previews leave preferences intact, subtabs resume the pin and Latest resets it');
  await click('.hub-return');
  assert(await page(q('.pt-speed-details-link')+'.matches(":focus")'));
  assert(await page(q('.pt-speed-history')+'.open'));
  assert.equal(await countPoints(),24);
  assert.equal(await read(),locked);
  assert(await page(q('.pt-sample-chart button')+'.ariaPressed==="true"'));
  assert(await page(q('.dg-trend-metric [value=cache]')+'.ariaPressed==="true"'));
  const selectedMode=(await widget.pulse()).settings.speedMode;
  for(const keyboard of [true,false]){
    await click('.pt-speed-settings');
    assert(await page(q('[name=speedMode]')+'.matches(":focus")'));
    assert(!await page(q('.prefs .configure')+'.checkVisibility()'));
    if(keyboard)await keyChart('Escape',27); else await click('.hub-return');
    assert(await page(q('.pt-speed-settings')+'.matches(":focus")'));
    assert.equal((await widget.pulse()).settings.speedMode,selectedMode);
    assert(await page(q('.pt-speed-history')+'.open'));
    assert.equal(await countPoints(),24);
    assert.equal(await read(),locked);
    assert(await page(q('.pt-sample-chart button')+'.ariaPressed==="true"'));
    assert(await page(q('.dg-trend-metric [value=cache]')+'.ariaPressed==="true"'));
  }
  ok('both keyboard and header return from settings preserve the compact speed mode, pinned trend, metric, expansion and focus');
  await click('.pt-speed-history summary');
  await click('.dg-trend-metric [value=rate]');
  await page(first+'.focus()');
  await sendKey('Enter',13);
  assert(await page(first+'.ariaPressed==="false"'));
  await sendKey('Enter',13);
  assert(await page(first+'.ariaPressed==="true"'));
  await keyChart('ArrowRight',39);
  assert.match(await read(),/32\.0 tok\/s缓存 51\.0%/);
  assert(await page(first+'.ariaPressed==="true"'));
  await snap('speed-compact-pinned');
  await keyChart('Escape',27);
  assert(!await page(q('.pt-spark-card')+'.hasAttribute("data-pinned")'));
  assert(await page(q('.panel')+'.matches(":popover-open")'));
  assert.match(await read(),/54\.0 tok\/s缓存 62\.0%/);
  await keyChart('Home',36);
  await sendKey('Enter',13);
  assert(await page(q('.pt-spark-card')+'.hasAttribute("data-pinned")'));
  await click('.pt-speed-range [value="12"]');
  assert.equal(await countPoints(),12);
  assert(!await page(q('.pt-spark-card')+'.hasAttribute("data-pinned")'));
  await snap('speed-compact-history');
  ok('compact speed and cache trends share one tab stop, pinned points, raw peaks, weighted means, charges and gaps across heartbeats');
  const replies=series.slice(0,24).map((p,i)=>({at:p.at,output:500,durationMs:10000,rate:50,
    input:200,cached:i===23?null:100,responses:1,usd:1}));
  const sampleReply=(i,output,durationMs)=>{
    replies[i].reply={output,durationMs,rate:output*1000/durationMs};
  };
  const replyChoice='.dg-trend-metric [value=reply]';
  sampleReply(14,80,1000);
  await chart(replies);
  assert.equal(await page(q(replyChoice)),null);
  await click('.dg-trend-metric [value=cache]');
  assert.equal(await primary(),'未上报');
  assert.match(await read(),/未上报50\.0 tok\/s/);
  sampleReply(3,20,1000);
  sampleReply(4,60,2000);
  await chart(replies);
  assert.equal(await countPoints(),12);
  await click(replyChoice);
  assert.equal(await countPoints(),24);
  const twelve=q('.pt-speed-range [value="12"]');
  assert(await page(twelve+'.disabled'));
  assert.equal(await page(q('.pt-mean')+'.innerText'),'近 24 轮均值 40.0');
  assert.equal(await page(q('.pt-sample-chart')+'.querySelectorAll(".missing").length'),21);
  assert.equal(await page(q('.pt-sample-chart')+'.querySelectorAll(".pt-rate-line").length'),1);
  assert.equal(await page(q('.pt-sample-chart')+'.querySelectorAll(".pt-single").length'),1);
  assert.equal(await primary(),'回复缺测');
  const replyDot='.pt-sample-chart button:nth-of-type(4)';
  await click(replyDot);
  assert.equal(await primary(),'20.0 tok/s');
  assert.match(await read(),/输出 20 · 1 秒/);
  assert.doesNotMatch(await read(),/输出 500|API 估算|未缓存/);
  assert.match(await page(q(replyDot)+'.ariaLabel'),/最终回复.*20\.0 tok\/s/);
  await click('.pt-speed-details-link');
  assert.equal(await countPoints(),24);
  assert(await page(q(replyDot)+'.ariaPressed==="true"'));
  assert.match(await read(),/速度 50\.0.*最终回复 20\.0 tok\/s/);
  await click('.hub-return');
  assert(await page(q(replyChoice)+'.ariaPressed==="true" && '+q(replyDot)+'.ariaPressed==="true"'));
  assert.equal(await primary(),'20.0 tok/s');
  await click('.dg-trend-metric [value=rate]');
  assert(await page(q(replyDot)+'.ariaPressed==="true"'));
  assert.equal(await primary(),'50.0 tok/s');
  await click(replyChoice);
  assert.equal(await primary(),'20.0 tok/s');
  sampleReply(21,40,1000);
  await chart(replies);
  assert(!await page(twelve+'.disabled'));
  await click('.pt-speed-range [value="12"]');
  assert.equal(await countPoints(),12);
  assert.equal(await page(q('.pt-mean')+'.innerText'),'近 12 轮均值 60.0');
  assert(!await page(q('.pt-spark-card')+'.hasAttribute("data-pinned")'));
  await snap('speed-final-reply-trend');
  ok('reply trends count only verified replies, keep gaps and pinned identities, and reveal sparse samples in the wider range');
  await push(last);
  assert.match(await page(q('.pt-speed-history')+'.textContent'),usd?/\$2\.00/:/¥14\.00/);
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
  assert.match(await content(),/直接子智能体[\s\S]*已核实 1\/2[\s\S]*已核实 Token[\s\S]*120/);
  assert.doesNotMatch(await content(),/最多检查 12 个|子智能体缓存命中|子智能体 API 估算/);
  await click('.pt-children-sum .pt-info');
  assert.match(await content(),/仅计已核实的小计。最多检查 12 个，运行中优先。/);
  await children([{...usage,total:140}]);
  assert.match(await content(),/仅计已核实的小计[\s\S]*已核实 Token[\s\S]*140/);
  assert(await page(q('.pt-children-sum .pt-info')+'.matches(":focus[aria-expanded=true]")'));
  assert.equal((await widget.pulse()).contextTicket,ticket);
  await keyChart('Escape',27);
  assert(await page(q('.pt-children-sum .pt-info')+'.matches(":focus[aria-expanded=false]")'));
  assert.equal((await widget.pulse()).contextTicket,ticket);
  assert.doesNotMatch(await content(),/含子智能体总计/);
  await children([usage,partial]);
  assert(await page(`(()=>{
    const panel=${q('.panel')},foot=${q('.pt-speed-foot')};
    const height=panel.style.maxHeight,scroll=panel.scrollTop;
    try{
      panel.style.maxHeight='280px';
      const visible=()=>{
        const box=panel.getBoundingClientRect(),bar=foot.getBoundingClientRect();
        return bar.top>box.top && bar.bottom<=box.bottom+1 && box.bottom-bar.bottom<=3;
      };
      panel.scrollTop=0;
      if(panel.scrollHeight<=panel.clientHeight || !visible())return false;
      panel.scrollTop=panel.scrollHeight;
      return visible();
    }finally{panel.style.maxHeight=height;panel.scrollTop=scroll;}
  })()`),'compact speed actions stay visible with subagents expanded at both scroll limits');
  const sum=()=>page(q('.pt-children-sum')+'.innerText');
  assert.match(await sum(),/60\.0%/);
  assert.match(await sum(),/≥ 5 次/);
  const totalCost=usd?/\$4\.00/:/¥28\.00/;
  assert.match(await sum(),totalCost);
  assert.match(await sum(),/含子智能体总计/);
  await push({...last,thread:null,invalidThread:true,childTicket:ticket,speedChildren:true,
    children:{rows:[usage,partial],omitted:0}});
  assert.doesNotMatch(await sum(),/含子智能体总计|含子智能体估算/);
  assert.match(await sum(),usd?/\$2\.00/:/¥14\.00/);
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
  await page(q('.pt-speed-agents-link')+'.click()');
  assert((await widget.pulse()).speedChildren);
  await click('.pt-speed-agents-link');
  const direct=await widget.pulse();
  assert(!direct.speedChildren && direct.contextTicket>ticket && direct.agentWindows);
  assert(await page(q('.pt-ctx-tabs [data-tab=agents]')+'.matches(":focus")'));
  await children([usage,partial],ticket);
  assert(!await page('!!'+q('.ctx-child')));
  await push({...last,childTicket:direct.contextTicket,children:{rows:[{name:'qa-1.2',state:'started',effort:'high'}]}});
  assert.equal(await page(q('.ctx-name')+'.innerText'),'qa-1.2');
  await click('#pt-speed');
  await click('.pt-speed-agents > summary');await delay(60);
  assert((await widget.pulse()).speedChildren);
  ok('trusted summary link opens direct subagent windows with a new ticket and rejects the old counters');
  await click('.pt-speed-agents > summary');await delay(60);
  await push({...last,childCount:0,pricing:{...last.pricing,threadPartial:true}});
  assert.doesNotMatch(await content(),/主会话累计 API 估算/);
  assert.match(await page(q('.pt-speed-history')+'.textContent'),/主会话累计 API 估算 · 部分/);
  ok('dual curves, whole-thread pricing, on-demand children, weighted cache, partial results and stale ticket rejection');
  await click('.pt-speed-history > summary');
  await page(q('.pt-speed-history > summary')+'.focus()');
  await push();
  assert(await page(q('.pt-speed-history')+'.open'));
  assert(await page(q('.pt-speed-history > summary')+'.matches(":focus")'));
  assert.doesNotMatch(await content(),/计时说明/);
  ok('completed rate and first token latency, history focus retained across live updates');
  await push({...s,speed:{...s.speed,current:null,latest:null}});
  assert.match(await label(),timerLabel);
  assert.match(await content(),/尚无用量上报/);
  await mode(1,'history');
  assert.equal(await label(),s.insights.history.rate.toFixed(1)+' tok/s');
  assert.match(await content(),/同模型历史/);
  const historicalOnly=async()=>{
    assert.doesNotMatch(await content(),/上一轮|上轮(?:均速|推理|首 Token|耗时|工具调用)|本轮(?:已运行|推理|首 Token)|历史不足/);
    assert.equal(await page(q('.pt-reasoning-share,.pt-time-parts,.pt-time-overlap,.turn-chart')+'===null'),true);
    assert.doesNotMatch(await page(q('#pt-speed')+'.dataset.hint'),/上一轮|上轮|本轮/);
  };
  await historicalOnly();
  assert.match(await page(q('.pt-speed-compare')+'.innerText'),/全部 12 个样本[\s\S]*整轮中位数/);
  assert.match(await content(),new RegExp(s.insights.history.median.toFixed(1)+' tok/s'));
  const samples=s.insights.history.count+' 个样本';
  assert((await content()).includes(samples));
  assert.match(await content(),/整轮加权/);
  assert.match(await page(q('#pt-speed')+'.dataset.hint'),/整轮加权/);
  assert.match(await page(q('#pt-speed')+'.ariaDescription'),/整轮加权/);
  await click('.pt-speed-history > summary');
  assert.match(await content(),/整轮加权/);
  assert(await page(q('.pt-sample-chart .missing')+'.checkVisibility()'));
  assert(await page(q('.pt-speed-history .pt-spark')+'===null'));
  assert.doesNotMatch(await content(),/private-/);
  checkRows(await geometry());
  await push({...s,timing:closed});
  await historicalOnly();
  assert.match(await content(),/会话累计运行[\s\S]*累计工具用时[\s\S]*平均首 Token 延迟/);
  assert.match(await content(),/单轮峰值[\s\S]*排除 1 个样本[\s\S]*主会话累计/);
  await push({...s,timing:{...longClock,previousFirstTokenMs:1700}});
  await historicalOnly();
  assert.match(await content(),/会话累计运行[\s\S]*2 小时/);
  await push({...s,timing:null});
  await historicalOnly();
  for(const [basis,text,method] of [['stream','流式生成加权',/同响应流式计时/],['whole','请求全程加权',/缺少可靠的流式计时/]]){
    await push({...s,timing:closed,insights:{...s.insights,history:{...s.insights.history,basis,crossEffort:true}}});
    await historicalOnly();
    assert.equal(await page(q('.pt-sample-chart')+'===null'),true);
    assert((await content()).includes(text) && (await content()).includes(samples));
    assert.match(await content(),/跨档位/);
    assert((await page(q('#pt-speed')+'.dataset.hint')).includes(text));
    await click('.pt-speed-help');
    assert.match(await content(),method);
    assert.match(await content(),/输出含推理，可能多于可见文本/);
    assert.doesNotMatch(await content(),/耗时含思考、工具和等待/);
    await click('.pt-speed-help');
  }
  ok('same-model history, gaps and accessible foldout independent of model analysis');
  await push({...s,insights:{...s.insights,history:{...s.insights.history,count:0,rate:null,points:[]}}});
  assert.equal(await label(),live);
  assert.match(await content(),/历史不足 · 显示本轮估算/);
  assert.match(await content(),/本轮推理/);
  // No new snapshots arrive between the checks. Crossing the stale threshold
  // must update the visible warning even when History owns the selector.
  const fallbackAge=ms=>{
    const now=Date.now(),at=now-ms,point={...s.speed.current,at:new Date(at).toISOString()};
    return push({...s,timing:{...timing,startMs:at-point.durationMs,liveUntilMs:now+15000},
      speed:{...s.speed,current:point,points:[point]},insights:{...s.insights,history:{count:0,points:[]}}});
  };
  await fallbackAge(88200);
  const warning=()=>page(q('.pt-speed-age')+'.textContent');
  assert.match(await warning(),/^8[89] 秒前上报$/);
  for(let n=0;n<40 && !(await warning()).includes('等待更新');n++)await delay(100);
  assert.match(await warning(),/等待更新 · 上次用量上报于/);
  assert.match(await hint(),/等待新的用量上报/);
  assert.equal(await label(),live);
  await fallbackAge(500);
  assert.doesNotMatch(await warning(),/等待更新/);
  assert.doesNotMatch(await hint(),/等待新的用量上报/);
  assert.equal(await page(select+'.value'),'history');
  ok('history fallback ages through 90 seconds without a new snapshot and recovers with the next report');
  await push({...s,speed:{...s.speed,current:null},insights:{...s.insights,
    history:{...s.insights.history,count:0,rate:null,points:[]}},timingCheck:'available'});
  assert.match(await content(),/历史不足 · 显示上轮均速/);
  assert.match(await content(),/上轮推理/);
  assert.match(await page(q('#pt-speed')+'.dataset.hint'),/历史不足 · 显示上轮均速/);
  if(!await page(q('.pt-speed-history')+'.open'))await click('.pt-speed-history > summary');
  assert.equal(await page(q('.pt-speed-history .pt-speed-switch')+'.innerText'),'用 CLI 核对耗时');
  assert.match(await page(q('.pt-speed-history .pt-speed-switch')+'.ariaDescription'),/本机 CLI 核对本会话历史耗时/);
  await push({speed:{},timing:null});
  assert.equal(await label(),'—');
  assert.match(await content(),/同模型历史暂无合格样本/);
  assert.doesNotMatch(await content(),/显示本轮估算|显示上轮均速/);
  await mode(2,'last');
  assert.match(await label(),/^\d+\.\d tok\/s$/);
  assert(!await page(q('.turn-chart')+'!==null'));
  await mode(0,'dynamic');
  assert.equal(await label(),live);
  assert.equal(await page(select+'.value'),'dynamic');
  const source=sampleLog(ids[0]), full=source.view();
  await push({...full,timingCheck:'available'});
  const link='.pt-speed-switch[data-point=switch]', box='[data-panel=compare]';
  assert(await page(q('.pt-speed-history .pt-speed-switch')+'!==null'));
  if(!await page(q(link)+'.checkVisibility()'))await click('.pt-speed-history > summary');
  assert(await page(q(link)+'.checkVisibility()'));
  assert.match(await page(q(link)+'.innerText'),new RegExp('模型与档位切换 · '+full.modelCache.changeCount+' 次'));
  assert.match(await page(q(link)+'.innerText'),/个百分点/);
  await page(q(link)+'.click()');
  assert.equal((await widget.pulse()).statsQuery,null);
  await click(link);
  assert.equal((await widget.pulse()).statsQuery,null);
  assert(await page(q('.hub-session-tabs [data-opt=session-model]')+'.matches("[aria-pressed=true]")'));
  assert(await page(q('.hub-stats')+'.matches("[aria-pressed=true]")'));
  assert(await page(q(box)+'.open && '+q(box+' summary')+'.matches(":focus")'));
  // A late, unfiltered usage summary cannot displace the requested comparison.
  await push({...source.view({grain:'day',from:'',to:'',model:'',effort:'',project:''}),timingCheck:'available'});
  await delay(600);
  assert(await page(`(()=>{
    const r=${q(box+' summary')}.getBoundingClientRect();
    return r.top>=${q('.hub-head')}.getBoundingClientRect().bottom-1 && r.bottom<${q('.panel')}.getBoundingClientRect().bottom;
  })()`),'comparison remains visible below the fixed header after the local summary arrives');
  await click(box+' summary');
  assert(!await page(q(box)+'.open'));
  await click('.hub-return');
  assert(await page(q(link)+'.matches(":focus")'));
  await click(link);
  assert(await page(q(box)+'.open'));
  await click('.hub-dismiss');
  assert(await page(q('#pt-speed')+'.matches(":focus")'));
  const cacheDrop={at:full.asOf,prevHitPct:90,hitPct:10,prevCached:9000,cached:1000,nonCached:9000,intervalMs:30000};
  await push({...full,cacheDrop});
  await click('.entry');
  await click('.pt-cache-compare');
  assert(await page(q(box)+'.open && '+q(box+' summary')+'.matches(":focus")'));
  await click('.hub-return');
  assert(await page(q('.pt-cache-compare')+'.matches(":focus")'));
  await click('.entry');
  ok('speed and cache drop open the latest full-session comparison, even when collapsed, and restore focus');
  ok('three modes and missing-history fallback after repeated switches');
  // Renew while a user-initiated check is busy and the child summary is
  // expanded. Only the check and the expanded summary may keep their tickets.
  const busy=ms=>({...longSession(Date.now()+ms),childCount:1,timingCheck:'available'});
  await push(busy(60000));
  await click('#pt-speed');
  await click('.pt-speed-history > summary');
  const verify='.pt-speed-history button.pt-speed-switch';
  await click(verify);
  await click('.pt-speed-agents > summary');
  await delay(60);
  const active=await widget.pulse();
  assert(active.timingTicket>0 && active.contextTicket>0 && active.speedChildren);
  await push(busy(70000));
  assert(await page(q(verify)+'.disabled'));
  const renewed=await widget.pulse();
  assert.equal(renewed.timingTicket,active.timingTicket);
  assert.equal(renewed.contextTicket,active.contextTicket);
  await push({...busy(80000),childCount:2});
  assert(await page(q(verify)+'.disabled'));
  assert.equal((await widget.pulse()).timingTicket,active.timingTicket);
  await click('.pt-speed-agents > summary');
  await delay(60);
  assert.equal((await widget.pulse()).contextTicket,0);
  const switchTo=id=>page('document.querySelector("#pt-layout .well").dataset.aboveComposerConversationId='+JSON.stringify(id));
  await switchTo(ids[1]);
  assert.equal((await widget.pulse()).timingTicket,0);
  assert(await page(q('.speed-details')+'.childElementCount===0'));
  await switchTo(ids[0]);
  assert.equal(await widget.update(active.id,busy(90000),active.settings,active.epoch),false);
  assert.equal(await label(),'—');
  await push(busy(60000));
  await click('#pt-speed');
  assert(await page(q('.pt-clock.running')+'?.isConnected'));
  const beforeOff=await widget.pulse();
  await click.settings();
  await click('[data-module=common]');
  await click('[name=speed]');
  const off=await widget.pulse();
  assert(!off.settings.speed && !off.timingTicket && !off.speedChildren);
  assert(await page(q('.speed-details')+'.childElementCount===0'));
  assert.equal(await widget.update(beforeOff.id,busy(90000),beforeOff.settings,beforeOff.epoch),false);
  await click('[name=speed]');
  await click.reopen('#pt-speed');
  assert.equal(await label(),'—');
  assert.equal(await page(q('.pt-clock')+'===null'),true);
  await click('#pt-speed');
  ok('renewals keep pending timing checks disabled and cannot revive a collapsed, rebound or disabled reader');
  await checkHubMotion({widget,conn,page,click,ok,resize,q,ids});
}

async function checkHubMotion({widget,conn,page,click,ok,resize,q,ids}) {
  const [a,b]=ids, original=widget.config;
  const app='document.getElementById("pt-layout")',well=app+'.querySelector(".well")';
  const note=app+'.querySelector(".note")',nodes=[app,well,app+'.querySelector("aside")'];
  const styles=await page('['+nodes+'].map(n=>n.style.cssText)');
  const marker=await page(note+'.dataset.turnKey');
  const bind=id=>page(well+'.dataset.aboveComposerConversationId='+JSON.stringify(id));
  const tab=name=>'.hub-session-tabs [data-opt=session-'+name+']';
  const motion=tab('motion'),usage=tab('usage'),agents='[data-opt=session-agents]';
  const fold='.pt-speed-agents > summary',history='.pt-speed-history',verify=history+' button.pt-speed-switch';
  const visible=s=>page('!!'+q(s)+'?.checkVisibility()');
  const text=s=>page(q(s)+'.textContent');
  const enter=async selector=>{
    await page(q(selector)+'.focus()');
    assert(await page(q(selector)+'.matches(":focus")'),selector);
    for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',{
      type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,...(type==='keyDown'?{text:'\r'}:{})
    });
  };
  const pulse=()=>widget.pulse();
  // These checks use a fresh mount with the independent right-hand status reader off.
  async function demand({child=0,timing=0,stats=false}={}) {
    const p=await pulse();
    assert.deepEqual([p.contextTicket,p.speedChildren,p.timingTicket,p.agentWindows,p.agentIndexTicket,p.liveTicket],
      [child,child>0,timing,false,0,0]);
    if(stats)assert(p.statsQuery);
    else assert.equal(p.statsQuery,null);
    assert(!p.overview && !p.requests);
    return p;
  }
  const data=new Map([a,b].map(id=>[id,sampleLog(id).view()]));
  function snapshot(id,extra={}) {
    const now=Date.now(),at=offset=>new Date(now+offset).toISOString();
    const points=[1,2,3].map(n=>({at:at((n-3)*10000),model:id===a?'model-a':'model-b',
      durationMs:n*10000,output:n*200,reasoning:n*50,input:n*400,cached:n*100,rate:20,responses:n}));
    const sample=(offset,tokens)=>({at:at(offset),tokens,capacity:100000,quality:'paired'});
    const events=[{at:at(-45000),kind:'manual',before:sample(-50000,73000),after:null,delta:null,reason:'missing-after'},
      {at:at(-15000),kind:'auto',before:sample(-20000,60000),after:sample(-10000,68400),delta:8400}];
    return {...data.get(id),asOf:at(0),childCount:2,timingCheck:'available',
      speed:{current:points.at(-1),points},timing:{status:'running',startMs:now-30000,liveUntilMs:now+60000,
        valid:1,turns:2,closedMs:18000,totalMs:18000},
      compaction:{events,count:2,markers:3,uncertain:1,ignored:0},...extra};
  }
  const reply=p=>snapshot(p.id,{childTicket:p.contextTicket,speedChildren:true,
    children:{rows:[{total:321,input:300,cached:30,responses:1,toolCalls:2,partial:false}],omitted:1}});
  async function push(data) {
    const p=await pulse();
    assert(await widget.update(p.id,data??snapshot(p.id),p.settings,p.epoch));
  }
  async function startChecks() {
    if(!await page(q(history)+'.open'))await click(history+' > summary');
    await page(q(verify)+'.click()');
    await page(q(fold)+'.click()');
    await delay(40);
    assert.equal(await page(q('.pt-speed-agents')+'.open'),false);
    await page(q('.pt-speed-agents')+'.open=true');
    await delay(60);
    assert.equal(await page(q('.pt-speed-agents')+'.open'),false);
    await demand();
    await click(verify);
    const timing=(await pulse()).timingTicket;
    assert(timing>0);
    await demand({timing});
    await click(fold);
    const child=(await pulse()).contextTicket;
    assert(child>0);
    const p=await demand({child,timing});
    await push(reply(p));
    assert.match(await text('.pt-children-sum'),/已核实 1\/2.*已核实 Token.*321/);
    assert(await page(q(verify)+'.disabled'));
    return demand({child,timing});
  }
  async function openSession() {
    await click.openHub();
    await click('.hub-stats');
    const stats=(await demand({stats:true})).statsQuery;
    assert(stats && !stats.model && !stats.effort);
    assert(await visible(usage+'[aria-pressed=true]'));
    assert(!await visible('.pt-velocity') && !await visible('.pt-compression'));
  }
  const empty=async()=>{
    assert.equal((await demand()).hubSpeed,false);
    assert.equal(await page(q('.pt-clock.running,.pt-velocity,.pt-children-sum')),null);
    assert(!await visible('.pt-compression'));
  };
  const hide=async hidden=>{
    assert.equal(await widget.evaluate('(()=>{'+(hidden?
      'Object.defineProperty(document,"hidden",{configurable:true,value:true});':'delete document.hidden;')+
      'document.dispatchEvent(new Event("visibilitychange"));return document.hidden})()'),hidden);
  };
  try {
    assert(marker);
    for(const language of ['zh-CN','en']) {
      const en=language==='en';
      assert(await widget.remove());
      widget.config={...original,settings:{...original.settings,agentLive:false,accentTheme:en?'violet':'blue'},
        privacy:{...original.privacy,language}};
      await page(well+'.style.color="'+(en?'#ededed':'#23252b')+'"');
      await resize(1180,920);
      assert(await widget.mount());
      await push();
      const initial=await demand();
      assert.equal(initial.id,a);
      assert(initial.composerMounted && initial.sessionState==='identified');
      await openSession();
      assert(!await visible(agents),'global scope is edited only in settings');
      await page(q(motion)+'.click()');
      await demand({stats:true});
      assert(!await visible('.pt-velocity'));
      await enter(motion);
      assert.equal((await demand()).hubSpeed,true);
      assert.equal(await text(motion),en?'Compaction and speed':'压缩与速度');
      assert(await visible(motion+'[aria-pressed=true]'));
      const parts=['.pt-velocity','.pt-speed-modes','.pt-clock.running','.turn-chart','.pt-reasoning-bar',
        history,fold,'.pt-compression','.compaction-info','.pt-compaction-audit'];
      const panel=q('.panel');
      assert(await page(panel+'.matches("[data-hub=stats][aria-modal=true]")'));
      assert.equal(await page(panel+'.classList.contains("dark")'),en);
      for(const part of parts)assert(await visible(part),part);
      assert.equal(await page(panel+'.querySelectorAll(".turn-chart button").length'),3);
      assert(await page(`(()=>{
        const plot=${q('.turn-chart')},box=plot.getBoundingClientRect();
        const left=plot.previousElementSibling,right=plot.nextElementSibling;
        const mean=${q('.pt-mean')}.getBoundingClientRect();
        const relative=t=>(t.getBoundingClientRect().top-box.top+t.getBoundingClientRect().height/2)/box.height;
        const svg=plot.querySelector('svg');
        return !!svg.querySelector('.pt-rate-line') && !!svg.querySelector('.pt-cache-line') &&
          svg.querySelectorAll('line').length===2 &&
          [...svg.querySelectorAll('line,path[stroke]')].every(el=>getComputedStyle(el).vectorEffect==='non-scaling-stroke') &&
          left.getBoundingClientRect().right<=box.left && right.getBoundingClientRect().left>=box.right &&
          mean.bottom<=box.top && ${q('.pt-spark-legend')}.contains(${q('.pt-mean')}) &&
          svg.querySelector('.pt-rate-line').getAttribute('d').includes(' C') &&
          svg.querySelector('path:not([stroke])').getAttribute('d').endsWith(' 64 Z') &&
          [left,right].every(axis=>axis.checkVisibility() && Math.abs(relative(axis.firstChild)-8/72)<.01 &&
            Math.abs(relative(axis.lastChild)-64/72)<.01) && box.width>100;
      })()`),'full session keeps the weighted mean above both scales and ends the fill at zero');
      assert.equal(await page(q('.pt-sample-chart')),null,'the current turn is not a history series');
      assert.deepEqual(await page('[".speed-details",".pt-compression"].map(s=>'+panel+'.querySelectorAll(s).length)'),[1,1]);
      assert.match(await text('.pt-speed-value'),/20\.0 tok\/s/);
      assert.match(await text('.pt-speed-top'),en?/Current turn estimate.*model-a/:/本轮估算.*model-a/);
      const short=snapshot(a);
      short.speed.points=short.speed.points.slice(-1);
      await push(short);
      assert.match(await text('.pt-trend-wait'),en?/at least 2 valid reports/:/本轮至少 2 次有效上报/);
      await push();
      assert.equal(await page(q('.pt-trend-wait')),null);
      assert.match(await text(fold),en?/Direct subagents/:/直接子智能体/);
      assert.match(await text('.compaction-info'),en?/Net increase\+8\.4K/:/净增\+8,400/);
      assert(await visible('.compaction-graph .gap'));
      await click('.pt-compaction-audit');
      assert.match(await text('.compaction-help'),en?/Confirmed 2.*Markers 3/s:/已确认 2 次.*原始标志 3 条/s);
      await click('.pt-compaction-audit');
      await demand();
      assert.equal(await widget.mount(undefined,null,widget.config.privacy,true),false,'an open Hub blocks a live replacement');
      if(en) {
        await page(app+'.style.setProperty("--rail","0px");'+nodes[2]+'.style.visibility="hidden"');
        await click(history+' > summary');
        await click(fold);
        const p=await pulse();
        await push(reply(p));
        assert.match(await text('.pt-children-sum'),/Verified tokens.*321/);
        await click('.pt-compaction-audit');
        for(const width of [443,375,355,320]) {
          await resize(width,790,width===443?2:1);
          const shape=await page('['+[panel,q('.content'),q('.hub-motion'),q('.pt-velocity'),q('.pt-compression')]+
            '].map(n=>[n.className,n.clientWidth,n.scrollWidth])');
          assert(shape.every(([,client,scroll])=>client>0 && scroll<=client+1),JSON.stringify({width,shape}));
          assert(await visible(verify) && await visible('.compaction-help'));
          await demand({child:p.contextTicket});
        }
        await click('.hub-dismiss');
        await empty();
        ok('English Hub speed and compaction share the live views and fit narrow windows with both details open');
        continue;
      }
      const first=await startChecks();
      await click(tab('model'));
      await empty();
      assert(await visible(tab('model')+'[aria-pressed=true]'));
      await push(reply(first));
      await empty();
      await click(motion);
      await demand();
      assert(await visible('.pt-speed-agents:not([open])'));
      assert.equal(await text('.pt-children-sum'),'');
      assert(!await page(q(verify)+'.disabled'));
      await click(usage);
      await demand({stats:true});
      assert(!await visible(agents));
      await click('.hub-settings');
      await click('[data-module=common]');
      const globalScope='[name=includeAgents]';
      await page(q(globalScope)+'.click()');
      assert((await pulse()).settings.includeAgents);
      await click(globalScope);
      assert(!(await pulse()).settings.includeAgents);
      await click('.hub-stats');
      await click(motion);
      await push(reply(first));
      assert(!await visible(fold));
      await demand();
      await click(usage);
      await click('.hub-settings');
      await click('[data-module=common]');
      await click(globalScope);
      assert((await pulse()).settings.includeAgents);
      await click('.hub-stats');
      await push();
      await click(motion);
      const old=await startChecks();
      assert(old.timingTicket>first.timingTicket && old.contextTicket>first.contextTicket);
      await click(fold);
      await demand({timing:old.timingTicket});
      assert.equal(await text('.pt-children-sum'),'');
      await click(fold);
      const again=await pulse();
      assert(again.contextTicket>old.contextTicket);
      await push(reply(old));
      assert.doesNotMatch(await text('.pt-children-sum'),/321/);
      await demand({child:again.contextTicket,timing:old.timingTicket});
      await click(fold);
      await demand({timing:old.timingTicket});
      await bind(b);
      const switched=await demand();
      assert.equal(switched.id,b);
      assert(switched.epoch>old.epoch && !switched.panelOpen);
      await empty();
      assert(!await widget.update(a,reply(old),old.settings,old.epoch));
      await push();
      await openSession();
      await click(motion);
      assert.match(await text('.pt-speed-top'),/model-b/);
      assert.doesNotMatch(await text('.pt-speed-top'),/model-a/);
      const pending=await startChecks();
      await hide(true);
      assert((await pulse()).overviewHidden);
      await empty();
      await push(reply(pending));
      await empty();
      await hide(false);
      await demand();
      assert(await visible('.pt-clock.running') && await visible('.pt-speed-agents:not([open])'));
      assert(!await page(q(verify)+'.disabled'));
      await click(fold);
      const restored=await pulse();
      assert(restored.contextTicket>pending.contextTicket && restored.speedChildren);
      const beforeRevocation=reply(pending);
      await push(beforeRevocation);
      assert.doesNotMatch(await text('.pt-children-sum'),/321/);
      await click('.turn-chart button');
      assert(await visible('.pt-spark-card[data-pinned]'));
      await click('.hub-settings');
      await demand();
      await click('[data-module=privacy]');
      await click('.dg-p-history');
      await click('.dg-p-apply');
      const {privacy,generation}=await pulse();
      assert.equal(privacy?.action,'save');
      assert.equal(privacy.value.history,false);
      const revoked={...privacy.value,reviewed:true};
      assert(await widget.privacyReport(revoked,generation,privacy.ticket,'saved'));
      assert((await demand()).epoch>restored.epoch);
      assert(!await widget.update(b,reply(restored),restored.settings,restored.epoch));
      assert(!await widget.privacyReport(original.privacy,generation,privacy.ticket,'saved'));
      await click('.hub-stats');
      assert(!await visible(agents));
      await push({...reply(restored),speed:beforeRevocation.speed,timing:beforeRevocation.timing});
      await click(motion);
      assert(await visible('.pt-velocity') && await visible('.compaction-info'));
      assert(!await visible('.pt-spark-card[data-pinned]'));
      assert.equal(await page(q('.pt-speed-agents')),null);
      await demand();
      ok('Hub timing and direct child reads require separate gestures, close across tabs, rebind, hide and revocation, and reject stale replies');

      await page(note+'.removeAttribute("data-turn-key")');
      const blank=await demand();
      assert.equal(blank.id,b);
      assert(!await visible(motion) && !await visible('.pt-velocity'));
      await push();
      await demand();
      assert(!await visible('.pt-velocity') && !await visible('.pt-compression'));
      await page(note+'.dataset.turnKey='+JSON.stringify(marker));
      await bind(a);
      assert.equal((await demand()).id,a);
      assert(!await widget.update(a,reply(old),old.settings,old.epoch));
      await push();
      await click('#pt-speed');
      assert(await visible('.pt-velocity') && !await visible('.pt-compression'));
      assert(!await visible('.hub-head') && !await visible(fold));
      await click(history+' > summary');
      await click(verify);
      const popup=await pulse();
      assert(!popup.hubSpeed && popup.timingTicket>pending.timingTicket);
      await click('#pt-speed');
      await empty();
      ok('a blank thread with a valid ID cannot revive Hub motion, and the original speed popover still checks timing on request');
    }
  } finally {
    widget.config=original;
    await widget.evaluate('delete document.hidden');
    await page('['+nodes+'].forEach((n,i)=>n.style.cssText='+JSON.stringify(styles)+'[i]);'+
      note+'.dataset.turnKey='+JSON.stringify(marker));
    await bind(a);
    await resize(1150,940);
  }
}
