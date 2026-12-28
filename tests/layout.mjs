import {afterPaint} from './browser-driver.mjs';
import {checkPanelDesign} from './panel-design.mjs';
import {checkQuotaLayout} from './quota-layout.mjs';
import {checkStats} from './stats-layout.mjs';
import {checkInsights} from './insights-layout.mjs';
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {delay} from '../src/bridge.mjs';
import {checkModules} from './modules.mjs';
import {checkCompaction} from './compaction-layout.mjs';
import {checkModelCache} from './model-cache-layout.mjs';

const names=['整理项目计划','讨论组件布局','这是很长的会话名称用于检验标题的截断与图标是否重叠','检查待办清单',
  '导出本地统计','检查版本','初次运行','移动端适配','组件回归','项目归档','色彩对比'];
const ids=names.map((_,i)=>'aaaaaaaa-1111-4222-8333-'+String(i+1).padStart(12,'0'));
const usage=[36,87,93,8,71,100,0,65,7,19,55];
const at='2026-12-12T09:25:00Z';

function populate(html,titles,keys,extraControls) {
  document.body.insertAdjacentHTML('beforeend',html);
  const list=document.querySelector('#pt-layout .threads');
  for (const [i,key] of keys.entries()) {
    const slot=document.createElement('div');
    slot.className='slot';
    slot.dataset.appActionSidebarThreadId=key;
    const button=document.createElement('button');
    button.className='item';
    const name=document.createElement('span');
    name.className='name';
    name.textContent=titles[i];
    const more=document.createElement('span');
    more.className='more';
    more.textContent='•••';
    button.append(name,more);
    slot.append(button);
    list.append(slot);
  }
  document.querySelector('.well').dataset.aboveComposerConversationId=keys[0];
  // In a full run checkModules adds these controls before the later suites.
  if (extraControls) {
    const send=document.querySelector('#pt-layout .controls .send');
    for (const label of ['麦克风','停止']) {
      const b=document.createElement('button');
      b.type='button';b.textContent=label;b.setAttribute('aria-label',label);
      send.before(b);
    }
  }
}

function layoutGeometry() {
  const app=document.getElementById('pt-layout');
  const host=document.querySelector('[data-pt-stage-one]');
  const root=host.shadowRoot;
  const box=app.querySelector('.surface').getBoundingClientRect();
  const approval=app.querySelector('.approve').getBoundingClientRect();
  const button=root.querySelector('.entry').getBoundingClientRect();
  const panel=root.querySelector('.panel').getBoundingClientRect();
  const ring=root.querySelector('.ring').getBoundingClientRect();
  const value=root.querySelector('.entry .context-percent');
  const label=value.getBoundingClientRect();
  const rows=[...app.querySelectorAll('.slot')];
  const y=button.top+button.height/2;
  const hits=[button.left+4,button.left+button.width/2,button.right-4].map(x=>document.elementFromPoint(x,y)===host &&
    root.querySelector('.entry').contains(root.elementFromPoint(x,y)));
  return {
    hits,
    inline:host.hasAttribute('data-pt-inline'),
    extraChildren:rows.filter(row=>row.childElementCount!==1).length,
    badges:document.querySelectorAll('[data-pt-sidebar]').length,
    pitch:rows[1].getBoundingClientRect().top-rows[0].getBoundingClientRect().top,
    sideScroll:app.querySelector('.threads').scrollHeight,
    ringWidth:ring.width,ringHeight:ring.height,
    // The circular hit area retains its height while the button grows to fit the readout.
    diameter:button.height,buttonWidth:button.width,gap:button.left-approval.right,
    percent:value.checkVisibility({opacityProperty:true,visibilityProperty:true})?value.textContent:null,
    beside:label.width>0 && label.left>ring.right && label.right<=button.right &&
      label.top>=button.top && label.bottom<=button.bottom && value.scrollWidth<=value.clientWidth,
    labelPoint:{x:label.left+label.width/2,y:label.top+label.height/2},
    ringPoint:{x:ring.left+ring.width/2,y:ring.top+ring.height/2},
    centered:button.top+button.height/2-approval.top-approval.height/2,
    hostWidth:host.getBoundingClientRect().width,
    panelGap:button.top-panel.bottom,
    inside:button.left>=box.left && button.right<=box.right && button.top>=box.top && button.bottom<=box.bottom,
    clear:host.getBoundingClientRect().right<app.querySelector('.model').getBoundingClientRect().left,
    panelFits:panel.left>=0 && panel.right<=innerWidth && panel.top>=0 && panel.bottom<=innerHeight,
    horizontalOverflow:document.documentElement.scrollWidth-innerWidth
  };
}

const suites={settings:checkModules,compaction:checkCompaction,speed:checkInsights,
  panel:checkPanelDesign,stats:checkStats,model:checkModelCache};

export async function checkLayout({widget,conn,page,clickControl,ok,dir,group='all',begin=()=>{}}) {
  assert(['all','composer','panel-quota','panel-body'].includes(group)||Object.hasOwn(suites,group),'Unknown layout group: '+group);
  const withComposer=group==='all' || group==='composer';
  const withSettings=group==='all' || group==='settings';
  const config=widget.config;
  const resize=async(width,height,scale=1)=>{
    await conn.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:scale,mobile:false});
    await afterPaint(conn,150,{width,height,scale});
  };
  const measure=()=>page('('+layoutGeometry.toString()+')()');
  const root='document.querySelector("[data-pt-stage-one]").shadowRoot';
  const app='document.getElementById("pt-layout")';
  const snap=async name=>{
    const flag=name.endsWith('-080')?'--capture-080':name.endsWith('-070')?'--capture-070':name.endsWith('-060')?'--capture-060':name.endsWith('-050')?'--capture-050':name.endsWith('-040')?'--capture-040':name.endsWith('-031')?'--capture-031':'--capture-layout';
    if (!process.argv.includes(flag)) return;
    await delay(300);
    const clip=name==='session-runtime'||name==='quota-popover'||name==='context-delta'?await page(`(()=>{
      const r=${q('.panel')}.getBoundingClientRect();
      return {x:Math.max(0,r.x-18),y:Math.max(0,r.y-18),width:r.width+36,height:r.height+36,scale:2};
    })()`):undefined;
    const picture=await conn.send('Page.captureScreenshot',{format:'png',clip});
    await writeFile(new URL('../evidence/'+name+'.png',import.meta.url),Buffer.from(picture.data,'base64'));
  };
  function checkRows(rect) {
    assert.equal(rect.extraChildren,0);
    assert.equal(rect.badges,0);
    assert.equal(rect.pitch,30);
    assert.equal(rect.sideScroll,30*names.length);
    assert.equal(rect.horizontalOverflow,0);
  }
  function checkRing(rect) {
    assert(rect.inline && rect.inside && rect.clear,JSON.stringify(rect));
    assert.deepEqual(rect.hits,[true,true,true],'native input layer must not intercept the button');
    assert.equal(rect.diameter,28);
    assert.equal(rect.percent,'42%');
    assert(rect.beside && rect.buttonWidth>28 && rect.hostWidth>=rect.buttonWidth && rect.hostWidth<250,JSON.stringify(rect));
    assert.equal(rect.ringHeight,16);
    assert.equal(rect.ringWidth,16);
    assert(Math.abs(rect.centered)<1 && Math.abs(rect.gap-4)<1,JSON.stringify(rect));
  }
  const q=selector=>root+'.querySelector('+JSON.stringify(selector)+')';
  // Observe a trusted key before widget capture and again after propagation. A
  // closed panel by itself cannot prove the host still received the shortcut.
  const shortcut=async(letter,{handled=true,modifiers=9,repeat=false,prevented=false,composing=false,bubbles=!handled}={})=>{
    await page(`window.addEventListener('keydown',e=>{
      window.ptStroke={event:e,bubbled:false,bubble(){window.ptStroke.bubbled=true}};
      window.addEventListener('keydown',window.ptStroke.bubble);
    },{once:true,capture:true})`);
    const slash=letter==='/';
    for (const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',{
      type,key:letter,code:slash?'Slash':'Key'+letter,modifiers,
      windowsVirtualKeyCode:slash?191:letter.charCodeAt(0),autoRepeat:repeat,
      ...(type==='keyDown' && slash && !modifiers?{text:letter}:{})
    });
    const state=await page(`(()=>{
      const {event:e,bubbled,bubble}=window.ptStroke;
      window.removeEventListener('keydown',bubble);
      delete window.ptStroke;
      return [e.key,e.isTrusted,e.repeat,e.isComposing,e.defaultPrevented,bubbled];
    })()`);
    assert.deepEqual(state,[letter,true,repeat,composing,handled||prevented,bubbles],
      'shortcut '+letter+' modifiers='+modifiers+' trusted / repeat / composing / prevented / reached host');
  };
  const inspectSpeed=()=>page(`(()=>{
    const r=${root}, b=r.getElementById('pt-speed'), box=b.getBoundingClientRect();
    const ring=r.querySelector('.entry').getBoundingClientRect(), y=box.top+box.height/2;
    const x=box.left+box.width/2, right=document.querySelector('.model').getBoundingClientRect().left;
    const hits=[box.left+4,x,box.right-4].map(p=>document.elementFromPoint(p,y)===r.host&&b.contains(r.elementFromPoint(p,y)));
    return {x,y,hits,compact:b.classList.contains('compact'),visible:b.checkVisibility(),clear:box.right<right,
      label:b.textContent,gap:box.left-ring.right,width:box.width};
  })()`);
  const move=async({x,y},hover=true)=>{
    await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    if(hover)await delay(280);
    else await afterPaint(conn,280);
  };
  async function clickPoint(point) {
    for (const type of ['mousePressed','mouseReleased'])
      await conn.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
  }
  async function checkPreview(selector,point,words) {
    const b=q(selector);
    const preview=async()=>assert(await page(`(()=>{
      const b=${b}, r=b.getRootNode();
      return !b.title && !b.querySelector('[title],svg title') &&
        (b.matches('.entry') ? /42%.*4.20万.*10.00万.*剩余 5.80万[\\s\\S]*87.4%/.test(r.querySelector('.ring-hint:popover-open')?.textContent):
          b.matches('#pt-speed') && /(?:上轮均速 30\\.0 tok\\/s.*model-b[\\s\\S]*325 毫秒|本轮估算 55\\.0 tok\\/s.*model-b[\\s\\S]*12 次响应[\\s\\S]*上轮均速 30\\.0 tok\\/s)/.test(r.querySelector('.ring-hint:popover-open')?.textContent)) && r.querySelector('.panel').hidden;
    })()`),selector+' hover/focus preview without opening the panel');
    await move(point);
    assert(await page(b+'.matches(":hover")'));
    await preview();
    await page(b+'.focus()');
    await delay(280);
    assert(await page(root+'.activeElement==='+b));
    await preview();
    const description=await page(`[${b}.getAttribute('aria-label'),${b}.getAttribute('aria-description')].join(' ')`);
    for (const word of words) assert(description.includes(word),description);
  }
  async function checkConversationBoundaries(main,settings) {
    const work=app+'.querySelector(".work")', well=app+'.querySelector(".well")', note=work+'.querySelector(".note")';
    const edit=well+'.querySelector("[contenteditable]")', model=well+'.querySelector(".model")';
    const shown=async (context,speed)=>{
      const result=await page(`(()=>{
        const host=document.querySelector('[data-pt-stage-one]'), r=host?.shadowRoot;
        const controls=[...${well}.querySelectorAll('.controls button')].filter(b=>b.checkVisibility());
        const native=controls.every(b=>{
          const d=b.getBoundingClientRect();return b.contains(document.elementFromPoint(d.left+d.width/2,d.top+d.height/2));
        });
        return ['.entry','#pt-speed','#pt-quota,.quota-glyph,[name=quotaIcon]'].map((sel,i)=>
          i===2?!!r?.querySelector(sel):!!r?.querySelector(sel)?.checkVisibility()).concat(native);
      })()`);
      assert.deepEqual(result,[context,speed,false,true]);
    };
    const hot={...settings,hotkeys:true};
    assert(await widget.remove());
    widget.config={...config,settings:hot};
    assert(await widget.mount());
    assert(await widget.update(ids[0],main,hot));
    const ignored=async(field=edit)=>{
      assert(await page(field+'.focus();document.activeElement==='+field));
      for (const letter of 'GCQS') await shortcut(letter,{handled:false});
      assert(!(await widget.pulse()).panelOpen);
      assert(await page('document.activeElement==='+field));
    };
    // The route can already have a UUID and a previous snapshot as a blank composer appears.
    await page(note+'.removeAttribute("data-turn-key");'+edit+'.textContent="仅有草稿";'+edit+'.focus()');
    await delay(150);
    await shown(false,false);
    assert.equal(await page(root+'.host.getBoundingClientRect().height'),0);
    assert(await widget.update(ids[0],main,hot));
    await shown(false,false);
    await page(`(()=>{
      const main=${work},side=main.cloneNode(true);
      side.className='side-test';side.dataset.tabId='sidechat:example';
      side.querySelector('[data-pt-stage-one]')?.remove();
      side.querySelector('.note').dataset.turnKey='other';
      side.querySelector('.well').dataset.aboveComposerConversationId=${JSON.stringify(ids[1])};
      side.style.cssText='position:fixed;top:10px;right:0;width:420px';
      main.after(side);
      main.insertAdjacentHTML('afterbegin','<article hidden data-turn-key="cached">history</article>');
    })()`);
    await delay(150);
    await shown(false,false);
    await page(note+'.setAttribute("data-turn-key","first")');
    await delay(150);
    await shown(true,true);
    assert.equal((await widget.pulse()).id,ids[0]);
    assert(await page(well+'.contains('+root+'.host) && document.activeElement==='+edit));
    assert.equal(await page(edit+'.textContent'),'仅有草稿');
    await ignored('document.querySelector(".side-test [contenteditable]")');
    await page(work+'.style.visibility="hidden"');
    assert.equal((await widget.pulse()).kind,null);
    await page(work+'.style.removeProperty("visibility");document.querySelector(".side-test").remove();'+
      work+'.querySelector("article").remove();'+edit+'.textContent=""');
    for(const [attribute,value] of [['data-work-side-chat','true'],['data-floating-chat-surface','true'],
        ['data-tab-id','sidechat-loading:example'],['data-tab-id','sidechat:example'],
        ['data-chatgpt-composer',''],['data-app-shell-tab-panel-controller','right']]) {
      await page(well+'.setAttribute('+JSON.stringify(attribute)+','+JSON.stringify(value)+')');
      assert.equal((await widget.pulse()).kind,null,attribute);
      await ignored();
      await page(well+'.removeAttribute('+JSON.stringify(attribute)+')');
      assert.equal((await widget.pulse()).id,ids[0]);
    }
    await page(well+'.dataset.composerPlacement="home"');
    assert.equal((await widget.pulse()).id,null);
    await ignored();
    await shown(false,false);
    const hadRail=await page('!!document.getElementById("pt-test-rail")');
    await clickControl.openHub();
    await clickControl('.hub-quota');
    assert(await page(q('.panel[data-hub=quota]')+'.checkVisibility()'));
    await clickControl('.hub-dismiss');
    if (!hadRail) await page('document.getElementById("pt-test-rail")?.remove()');
    await page(well+'.dataset.composerPlacement="thread"');
    for (const route of ['/c/','/g/example/c/','/chatgpt/']) {
      await page('location.hash='+JSON.stringify(route+ids[0]));
      assert.equal((await widget.pulse()).kind,null,route);
      await ignored();
    }
    await page('location.hash=""');
    await page(well+'.dataset.aboveComposerConversationId='+JSON.stringify('client-new-thread:'+ids[1]));
    assert.equal((await widget.pulse()).id,null);
    await ignored();
    await shown(false,false);
    await page(well+'.dataset.aboveComposerConversationId='+JSON.stringify(ids[0]));
    await widget.pulse();
    await shown(true,true);
    await page(edit+'.focus()');
    await shortcut('C');
    assert(await page(q('.pt-ctx-pop')+'.checkVisibility()'));
    await shortcut('C');
    assert(await page('document.activeElement==='+edit));
    ok('opted-in shortcuts reach only the bound main editor, excluding simultaneous side chat, ChatGPT, home and pending threads');
    await clickControl('.entry');
    await page(note+'.removeAttribute("data-turn-key")');
    await delay(150);
    assert(await page(q('.panel')+'.hidden'));
    await shown(false,false);
    await page(note+'.setAttribute("data-turn-key","first");'+note+'.replaceChildren()');
    await delay(150);
    await shown(false,false);
    await page(note+'.textContent="第一条消息"');
    await delay(150);
    await shown(true,true);
    await page(note+'.hidden=true');
    await delay(150);
    await shown(false,false);
    // The client can render the composer separately from the scrolling transcript.
    await page('(()=>{const main='+work+', turn='+note+', transcript=document.createElement("div");'+
      'main.removeAttribute("data-request-input-activity-root");main.dataset.appShellActivePage="true";'+
      'transcript.dataset.requestInputActivityRoot="true";turn.before(transcript);transcript.append(turn);turn.hidden=false})()');
    await delay(150);
    await shown(true,true);
    await page('(()=>{const main='+work+', turn='+note+';turn.parentElement.replaceWith(turn);'+
      'main.dataset.requestInputActivityRoot="true";delete main.dataset.appShellActivePage})()');
    ok('blank threads, drafts, cached turns, ChatGPT and side chats never supply an indicator or shadow the main Codex thread');

    await page(model+'.textContent="GPT-6.3 Astra · Ultra ▾"');
    await page(app+'.querySelector(".send").setAttribute("aria-label","停止")');
    for (const [context,speed] of [[true,false],[false,true],[true,true]]) {
      assert(await widget.remove());
      const options={...settings,context,speed,quota:true};
      widget.config={...config,settings:options,privacy:{...config.privacy,language:'en'}};
      assert(await widget.mount());
      assert(await widget.update(ids[0],main,options));
      await widget.pulse();
      await shown(context,speed);
      assert(!Object.hasOwn((await widget.pulse()).settings,'quotaIcon'));
    }
    await page(model+'.textContent="模型选择"');
    await page(app+'.querySelector(".send").setAttribute("aria-label","发送")');
    assert(await widget.remove());
    widget.config={...config,settings};
    assert(await widget.mount());
    assert(await widget.update(ids[0],main,settings));
    await widget.pulse();
    await snap('composer-ready');
    ok('no quota button, low balance badge or control with either context or speed enabled');
  }
  async function checkComposer({main,settings,rows,speed}) {
    const wide=await measure();
    console.log('GEOMETRY '+JSON.stringify(wide));
    checkRows(wide);
    checkRing(wide);
    assert.equal(await page(root+'.querySelector(".ring").style.getPropertyValue("--fill")'),'42%');
    assert.equal(await page(root+'.querySelector(".label").getClientRects().length'),0);
    ok('no sidebar nodes, centered 16px ring and visible percentage next to approval at 2x scaling');
    await checkConversationBoundaries(main,settings);

    for (const [percent,tokens,expected] of [
      [42.56,42560,'42.6%'],[42.5,42500,'42.5%'],[100,100000,'100%'],[0,1,'<0.1%'],[0,0,'0%'],
      [101,101000,'101%'],[null,10,null],[null,null,null],[42,42000,'42%']
    ]) {
      const context=tokens===null?null:{...main.context,percent,tokens,capacity:percent===null?null:main.context.capacity};
      assert(await widget.update(ids[0],{...main,context},settings));
      await widget.pulse();
      const rect=await measure();
      assert.equal(rect.percent,expected);
      assert(rect.clear && (expected?rect.beside:rect.buttonWidth===28),JSON.stringify(rect));
    }
    ok('inline usage updates across fractional, full, tiny, zero and missing context reports');

    await page(app+'.querySelector(".well").style.zoom="1.1"');
    await delay(220);
    const scaled=await measure();
    assert.deepEqual(scaled.hits,[true,true,true]);
    assert(Math.abs(scaled.diameter-30.8)<0.1 && Math.abs(scaled.centered)<1);
    assert(scaled.beside && scaled.percent==='42%' && scaled.clear,JSON.stringify(scaled));
    await checkPreview('.entry',scaled.labelPoint,['上下文','42%','42,000','100,000']);
    await clickPoint(scaled.labelPoint);
    await delay(120);
    const opened=await measure();
    assert(opened.panelFits && Math.abs(opened.panelGap-8)<1,JSON.stringify(opened));
    assert(await page(q('.pt-ctx-pop')+'.checkVisibility()'));
    await clickControl.settings();
    assert(await page(root+'.querySelector(".prefs").checkVisibility()'));
    await clickControl.reopen();
    await clickControl('.entry');
    assert(await page(root+'.querySelector(".panel").hidden'));
    ok('110% zoom and 2x rendering: percentage hover and focus preview, click the number, settings, return, close');
    const speedRect=await inspectSpeed();
    assert.deepEqual(speedRect.hits,[true,true,true]);
    assert(speedRect.gap>0 && speedRect.gap<5 && speedRect.clear && !speedRect.compact);
    assert.equal(speedRect.label,'30.0 tok/s');
    await checkPreview('#pt-speed',speedRect,['上轮均速','900','30 秒','325 毫秒','model-b','推理','工具','等待']);
    await clickControl('#pt-speed');
    assert.equal(await page(q('.speed-details')+'.checkVisibility()'),true);
    assert.equal(await page(root+'.querySelectorAll(".speed-graph button").length'),0);
    assert.equal(await page(q('.pt-speed-value')+'.innerText'),'30.0 tok/s');
    assert.equal((await page(q('.speed-details')+'.innerText')).split('30.0 tok/s').length,2);
    await clickControl.settings();
    await clickControl.reopen('#pt-speed');
    assert(await page(q('.speed-details')+'.checkVisibility()'));
    await clickControl('#pt-speed');
    assert(await page(q('.panel')+'.hidden'));
    ok('speed at 110% and 2x: three hits, speed hover and focus preview, accessible reading, click, settings and back');
    const points=[28,39,33,42,46,41,48,52,47,53,56,55,62.8].map((rate,i)=>({
      at:new Date(Date.parse(at)+(i+1)*10000).toISOString(),responses:i+1,model:'model-b',rate,
      output:Math.round(10*(i+1)*rate),reasoning:100*(i+1),durationMs:10000*(i+1)
    }));
    const updateLive=async count=>{
      const subset=points.slice(0,count);
      assert(await widget.update(ids[0],{...main,speed:{...speed,current:subset.at(-1),points:subset}},settings));
      await delay(110);
    };
    await updateLive(12);
    const liveRect=await inspectSpeed();
    assert.deepEqual(liveRect.hits,[true,true,true]);
    assert.equal(liveRect.label,'55.0 tok/s');
    await move({x:20,y:20},false);
    await checkPreview('#pt-speed',liveRect,['本轮动态均速（估）','12 次响应','等待','工具']);
    await clickControl('#pt-speed');
    assert.equal(await page(root+'.querySelectorAll(".turn-chart button").length'),12);
    assert.equal(await page(root+'.querySelectorAll(".speed-graph button").length'),0);
    await page(q('.turn-chart button:nth-of-type(3)')+'.focus()');
    assert.match(await page(q('.pt-speed-note')+'.textContent'),/3 次响应/);
    await updateLive(13);
    assert.equal((await inspectSpeed()).label,'62.8 tok/s');
    assert.equal(await page(root+'.querySelectorAll(".turn-chart button").length'),12);
    assert.match(await page(root+'.activeElement.getAttribute("aria-label")'),/第 3 次响应/);
    assert.equal(await page(q('.turn-chart button')+'.getAttribute("aria-label").includes("第 2 次响应")'),true);
    await clickControl('#pt-speed');
    ok('one live readout and a 12-point series preserve a focused report across updates');
    await page(app+'.querySelector(".well").style.removeProperty("zoom")');
    await resize(1100,790);
    await move({x:20,y:20},false);
    await move(await inspectSpeed());
    await snap('hover-031');
    await clickControl('#pt-speed');
    assert((await measure()).panelFits);
    await snap('speed-031');
    await clickControl.settings();
    await clickControl('[data-module="display"]');
    assert(await page(q('[name="speedMode"]')+'.checkVisibility()'));
    await snap('mode-031');
    await clickControl.reopen('#pt-speed');
    await clickControl('#pt-speed');
    await page(app+'.querySelector(".well").style.zoom="1.1"');
    await resize(1120,820,2);
    const model=app+'.querySelector(".model")';
    for (const [gap,visible,reading] of [[110,true,'42%'],[78,true,null],[40,false,null]]) {
      await page(model+'.style.marginLeft="'+gap+'px"');
      await widget.pulse();
      const rect=await inspectSpeed();
      assert.equal(rect.visible,visible);
      if (visible) {assert(rect.compact);assert.deepEqual(rect.hits,[true,true,true]);}
      const layout=await measure();
      assert(layout.inline && layout.clear,JSON.stringify(layout));
      assert.equal(layout.percent,reading);
      assert.deepEqual(layout.hits,[true,true,true]);
    }
    await clickControl('.entry');
    await clickControl('.speed-tab');
    assert(await page(q('.speed-details')+'.checkVisibility()'));
    assert(await page(q('.turn-chart')+'.checkVisibility()'));
    await page(model+'.style.marginLeft="115px"');
    await widget.pulse();
    assert.equal(await page(q('#pt-speed')+'.ariaExpanded'),'true');
    assert.equal(await page(q('.entry')+'.ariaExpanded'),'false');
    await page(model+'.style.marginLeft="40px"');
    await widget.pulse();
    assert.equal(await page(q('.entry')+'.ariaExpanded'),'true');
    assert(await page(q('.dg-ctx-back')+'.checkVisibility()'));
    await widget.update(ids[0],main,settings);
    assert.equal(await page(q('.turn-chart')+'===null'),true);
    assert.equal((await inspectSpeed()).label,'30.0 tok/s');
    ok('dynamic readings remain accessible when folded into the ring and clear on completion');
    await clickControl('.entry');
    assert(await page(q('.pt-ctx-pop')+'.checkVisibility()'),'one click returns to context in a folded toolbar');
    await clickControl('.entry');
    assert(await page(q('.panel')+'.hidden'));
    let lastRank=-1;
    for(const gap of [40,56,64,70,78,86,90,100,115,152,190]){
      await page(model+'.style.marginLeft="'+gap+'px"');
      await widget.pulse();
      const speed=await inspectSpeed(),slot=await measure();
      const rank=Number(speed.visible)*2+Number(!!slot.percent)+Number(speed.visible&&!speed.compact);
      assert(rank>=lastRank && slot.clear && slot.inside,'growing toolbar must retain both actions at '+gap);
      lastRank=rank;
    }
    assert.equal(lastRank,4);
    await page(model+'.style.marginLeft="auto"');
    await widget.pulse();
    assert(!(await inspectSpeed()).compact && (await inspectSpeed()).visible);
    assert.equal((await measure()).percent,'42%');
    ok('constrained toolbar collapses text, folds speed into ring, then restores');
    await page(`(()=>{const edit=${app}.querySelector('[contenteditable]');edit.textContent='草稿保留';edit.focus()})()`);
    await clickControl('#pt-speed');
    assert.equal(await page('document.activeElement.textContent'),'草稿保留');
    for (const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    assert(await page(q('.panel')+'.hidden'));
    assert.equal(await page('document.activeElement.textContent'),'草稿保留');
    await page(app+'.querySelector("[contenteditable]").textContent=""');
    await widget.update(ids[0],{...main,speed:null},settings);
    assert.equal((await inspectSpeed()).label,'—');
    await widget.update(ids[0],main,settings);
    ok('draft and editor focus survive speed click and Escape, missing data shows dash');
    await page(app+'.querySelector(".well").style.removeProperty("zoom")');
    await resize(1120,725);
    await snap('composer-030');
    await move(await inspectSpeed());
    await snap('hover-030');
    await clickControl('#pt-speed');
    await snap('speed-030');
    await clickControl('#pt-speed');
    await resize(1320,440);
    console.log('NORMAL '+JSON.stringify(await measure()));
    const {ringPoint}=await measure();
    await checkPreview('.entry',ringPoint,['上下文','42%','42,000','100,000']);
    await clickPoint(ringPoint);
    await delay(120);
    const open=await measure();
    await snap('overview-030');
    assert(await page(root+'.querySelector(".panel").matches(":popover-open")'));
    checkRing(open);
    assert(open.panelFits);
    await clickControl('.entry');
    await page(app+'.style.setProperty("--reserve","210px")');
    await delay(180);
    checkRing(await measure());
    await resize(920,590);
    checkRing(await measure());
    await page('document.querySelector("#pt-layout .threads").scrollTop=94');
    await delay(150);
    await widget.updateSidebar(rows,settings);
    checkRows(await measure());
    ok('ring preview, click to open, breakdown, window resizing and fixed-height scrolling');

    const mode=app+'.querySelector(".approve")';
    for (const label of ['请求批准','完全访问权限','完全 访问权限','帮我批准','Ask for approval','Request approval']) {
      await page(mode+'.querySelector("span").textContent='+JSON.stringify(label));
      await delay(140);
      checkRing(await measure());
    }
    await page(mode+'.setAttribute("aria-haspopup","menu")');
    await page(mode+'.querySelector("span").textContent="Vollzugriff"');
    await page('(()=>{const b='+mode+', g=document.createElement("div"); b.before(g);g.append(b)})()');
    await widget.pulse();
    checkRing(await measure());
    await page('(()=>{const b='+mode+'; b.parentNode.replaceWith(b)})()');
    ok('approval mode changes and nested permission menus keep the inline controls aligned');
    await page(mode+'.querySelector("span").textContent="Vollzugriff"');
    await page(mode+'.setAttribute("aria-haspopup","menu")');
    await widget.pulse();
    checkRing(await measure());
    await page(app+'.querySelector(".model").setAttribute("aria-haspopup","menu")');
    await page(mode+'.setAttribute("data-testid","permission-picker")');
    await widget.pulse();
    checkRing(await measure());
    await page(mode+'.removeAttribute("data-testid")');
    await page(app+'.querySelector(".controls button").setAttribute("aria-haspopup","menu")');
    await page(app+'.querySelector(".controls button").style.marginLeft="auto"');
    await page(mode+'.style.marginLeft="auto"');
    await widget.pulse();
    assert(!(await measure()).inline,'ambiguous toolbar with multiple potential gaps');
    await page(mode+'.style.removeProperty("margin-left")');
    await page(app+'.querySelector(".controls button").style.removeProperty("margin-left")');
    await page(app+'.querySelectorAll(".controls button").forEach(b=>b.removeAttribute("aria-haspopup"))');
    ok('localized permission picker, explicit stable test identity and ambiguous toolbar fallback');
    await page(app+'.querySelector(".approve").setAttribute("aria-label","Approve for me")');
    await page(app+'.querySelector(".approve span").textContent=""');
    await delay(140);
    checkRing(await measure());
    await page(app+'.querySelector(".model").style.marginLeft="0"');
    await widget.pulse();
    const tight=await measure();
    assert(!tight.inline);
    const hit=await page('(()=>{const b='+app+'.querySelector(".model");const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.left+6,r.top+10))})()');
    assert(hit,'native model button remains clickable');
    await page(app+'.querySelector(".model").style.marginLeft="auto"');
    await widget.pulse();
    checkRing(await measure());
    ok('icon-only approval label and safe fallback when controls have no gap');
  }
  try {
    await resize(1893,1029,2);
    const fixture=await readFile(new URL('./layout-fixture.html',import.meta.url),'utf8');
    await page('('+populate.toString()+')('+[fixture,names,ids,!withComposer && !withSettings].map(x=>JSON.stringify(x)).join(',')+')');
    const settings={...config.settings,sidebar:true,sidebarMeter:true};
    const usageFor=n=>({input:41200*n,cached:36000*n,nonCached:5200*n,
      output:800*n,reasoning:250*n,total:42000*n,hitPct:87.38});
    const samples=[12,18,25,20,28,22,14,26,21,24,18,30].map((rate,i)=>({
      at:new Date(Date.parse(at)-(11-i)*60000).toISOString(),model:i<4?'model-a':'model-b',
      output:30*rate,reasoning:100,durationMs:30000,firstTokenMs:325,rate
    }));
    const speed={samples,latest:samples.at(-1),peak:30,average:samples.reduce((s,x)=>s+x.rate,0)/12};
    const main={paired:true,asOf:at,model:'示例模型',effort:'max',speed,
      last:usageFor(1),turn:usageFor(2),thread:usageFor(5),
      context:{at,percent:42,tokens:42000,capacity:100000,delta:800}};
    const context={widget,conn,page,clickControl,click:clickControl,ok,resize,snap,root,q,main,ids,app,shortcut,
      // Plot pointers update on the paint cycle. The composer's delayed
      // hover/focus preview above still exercises the real hover timer.
      move:point=>move(point,false),inspectSpeed,measure,checkRows,dir};
    if (withComposer || withSettings) {
      widget.config={...config,settings};
      await widget.mount();
      const report=await widget.pulse();
      assert.equal(report.id,ids[0]);
      assert(!report.settings.sidebarMeter);
      const rows=ids.map((id,i)=>({id,model:'sample-model',effort:'max',state:'task_complete',
        context:{at,percent:usage[i]},modelAt:at,stateAt:at}));
      await widget.update(ids[0],main,settings);
      await widget.updateSidebar(rows,settings);
      await delay(120);
      if (withComposer) {
        begin('layout/composer','composer');
        await checkComposer({main,settings,rows,speed});
      }
      if (withSettings) {
        begin('layout/settings','settings');
        await checkModules(context);
      }
      assert(await widget.remove());
    }
    if (group==='all'||group==='panel'||group==='panel-quota') {
      begin('layout/quota','panel');
      await checkQuotaLayout(context);
    }
    for (const [name,check] of Object.entries(suites)) {
      if (name==='settings' || (group!=='all' && group!==name && !(group==='panel-body'&&name==='panel'))) continue;
      begin('layout/'+name,name);
      // These suites exercise a single remaining reader and isolated module reset.
      widget.config=['model','compaction'].includes(name)?{...config,settings:{
        ...config.settings,quota:false,sidebar:false,compactAlert:false
      }}:config;
      if (name!=='panel') {
        // checkPanelDesign owns its own mounts across multiple viewports.
        await widget.mount();
      }
      await check(context);
      if (name!=='panel' && name!=='model') assert(await widget.remove());
    }
  } finally {
    await page('document.getElementById("pt-panes")?.remove()');
    await widget.remove();
    widget.config=config;
    await page('document.getElementById("pt-layout")?.remove()');
    await resize(890,650);
  }
}
