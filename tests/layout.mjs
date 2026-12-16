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
  assert(group==='all' || group==='composer' || Object.hasOwn(suites,group),'Unknown layout group: '+group);
  const withComposer=group==='all' || group==='composer';
  const withSettings=group==='all' || group==='settings';
  const config=widget.config;
  const resize=async(width,height,scale=1)=>{
    await conn.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:scale,mobile:false});
    await delay(150);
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
  const inspectSpeed=()=>page(`(()=>{
    const r=${root}, b=r.getElementById('pt-speed'), box=b.getBoundingClientRect();
    const ring=r.querySelector('.entry').getBoundingClientRect(), y=box.top+box.height/2;
    const x=box.left+box.width/2, right=document.querySelector('.model').getBoundingClientRect().left;
    const hits=[box.left+4,x,box.right-4].map(p=>document.elementFromPoint(p,y)===r.host&&b.contains(r.elementFromPoint(p,y)));
    return {x,y,hits,compact:b.classList.contains('compact'),visible:b.checkVisibility(),clear:box.right<right,
      label:b.textContent,gap:box.left-ring.right,width:box.width};
  })()`);
  const move=async({x,y})=>{await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});await delay(280);};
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
  async function checkQuotaAnchor(main,settings) {
    const model=app+'.querySelector(".model")', button=q('#pt-quota');
    const read=async(pulse=true)=>{
      if (pulse) await widget.pulse();
      return page(`(()=>{
        const r=${root}, b=${button}, box=b.getBoundingClientRect(), m=${model}.getBoundingClientRect();
        const y=box.top+box.height/2, x=box.left+box.width/2, left=r.host.getBoundingClientRect().right;
        const visible=sel=>r.querySelector(sel).checkVisibility();
        const hits=[box.left+3,x,box.right-3].every(p=>document.elementFromPoint(p,y)===r.host&&b.contains(r.elementFromPoint(p,y)));
        const native=[...${app}.querySelectorAll('.controls button')].filter(n=>n.checkVisibility()).every(n=>{
          const z=n.getBoundingClientRect();return n.contains(document.elementFromPoint(z.left+z.width/2,z.top+z.height/2));
        });
        return {hits,native,gap:m.left-box.right,center:y-m.top-m.height/2,width:box.width,height:box.height,
          empty:box.left-left>10&&document.elementFromPoint((box.left+left)/2,y)!==r.host,
          label:b.innerText,name:b.getAttribute('aria-label'),count:r.querySelectorAll('#pt-quota').length,
          context:visible('.entry'),speed:visible('#pt-speed'),quota:visible('#pt-quota')};
      })()`);
    };
    const aligned=(r,scale=1)=>{
      assert(r.hits&&r.native&&r.quota&&r.count===1&&Math.abs(r.gap-4*scale)<1&&
        Math.abs(r.center)<1&&Math.abs(r.height-28*scale)<1,JSON.stringify(r));
    };
    const switchLoading=async key=>{
      await page(model+'.hidden=true');
      await page(app+'.querySelector(".well").dataset.aboveComposerConversationId='+JSON.stringify(key));
      const pending=await read();
      assert(!pending.quota && pending.width===0,'loading must not put quota in the left group');
    };
    await switchLoading('client-new-thread:'+ids[1]);
    await delay(1500);
    const fallback=await read(false);
    assert(fallback.quota && fallback.hits,'missing model must recover without a pulse');
    await switchLoading(ids[0]);
    await delay(120);
    assert(!(await read(false)).quota);
    await page(model+'.hidden=false');
    await delay(150);
    aligned(await read(false));
    await page(model+'.hidden=true');
    assert(!(await read()).quota,'brief model redraw must not flash on the left');
    await page(model+'.hidden=false');
    assert(await widget.update(ids[0],main,settings));
    const before=await read();
    aligned(before);
    ok('quota waits for the model across session switches and redraws, with bounded fallback');
    assert(before.empty&&before.width===28&&before.name==='账号额度'&&!before.label,JSON.stringify(before));
    await page(button+'.focus()');
    const key=async(keyName,code)=>{
      for(const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
        {type,key:keyName,code:keyName,windowsVirtualKeyCode:code,...(type==='keyDown'&&code===13?{text:'\r'}:{})});
    };
    await key('Enter',13);
    assert(await page(button+'.getAttribute("aria-expanded")==="true"'));
    await page(model+'.textContent="GPT-6.3 Astra · Ultra ▾"');
    await page(app+'.querySelector(".send").setAttribute("aria-label","停止")');
    await page(app+'.querySelector(".well").style.zoom="1.1"');
    await resize(1170,760,2);
    aligned(await read(),1.1);
    assert((await measure()).panelFits);
    await key('Escape',27);
    assert(await page(root+'.activeElement==='+button));
    await page(app+'.querySelector(".well").style.removeProperty("zoom")');
    await page(model+'.textContent="自定义模型 · 扩展推理"');
    assert((await read()).gap>30,'unknown label returns the button to the left');
    await page(model+'.setAttribute("data-testid","composer-model-selector")');
    aligned(await read());
    await page(model+'.after('+model+'.cloneNode(true))');
    await page(model+'.nextElementSibling.style.marginLeft="0"');
    assert((await read()).gap>30,'ambiguous visible anchors must not select a model');
    await page(model+'.nextElementSibling.hidden=true');
    aligned(await read());
    await page(model+'.nextElementSibling.remove()');
    await page(model+'.replaceWith('+model+'.cloneNode(true))');
    await delay(120);
    aligned(await read(false));
    assert(await page(root+'.activeElement==='+button));
    await page(model+'.style.marginLeft="215px"');
    await delay(100);
    aligned(await read(false));
    await page(model+'.style.removeProperty("margin-left")');
    await page(`(()=>{
      const b=document.createElement('button');b.type='button';b.textContent='辅助';b.style.marginLeft='auto';
      ${model}.style.marginLeft='0';${model}.before(b);
    })()`);
    await delay(120);
    const busy=await read(false);
    assert(busy.gap>40&&busy.native&&busy.hits,JSON.stringify(busy));
    await page(model+'.previousElementSibling.remove()');
    await page(model+'.style.removeProperty("margin-left")');
    await delay(120);
    aligned(await read(false));
    await page(model+'.removeAttribute("data-testid")');
    await page(model+'.textContent="模型选择"');
    await page(app+'.querySelector(".send").setAttribute("aria-label","发送")');
    const report=async(age=0,blocked=false)=>{
      const now=Date.now(),at=new Date(now-age).toISOString();
      const windows=[{id:'codex',at,blocked,windows:[{name:'secondary',minutes:10080,
        resetsAt:new Date(now+86400000).toISOString(),usedPct:96,remainingPct:4}]}];
      assert(await widget.update(ids[0],{...main,windows},settings));
      return read();
    };
    const low=await report();
    aligned(low);
    assert(low.width>28 && low.label==='周余 4%',JSON.stringify(low));
    assert.equal(await page(root+'.querySelectorAll(".quota-glyph circle[stroke-dashoffset]").length'),1);
    await page(model+'.textContent="GPT‑6.3 Astra · Ultra ▾"');
    await delay(120);
    aligned(await read(false));
    await snap('quota-anchor');
    if(process.argv.includes('--capture-layout')){
      const windows=[{id:'codex',at:new Date().toISOString(),windows:[{name:'primary',minutes:300,
        resetsAt:new Date(Date.now()+3600000).toISOString(),usedPct:27,remainingPct:73},
        {name:'secondary',minutes:10080,resetsAt:new Date(Date.now()+86400000).toISOString(),usedPct:38,remainingPct:62}]}];
      await clickControl('#pt-quota');
      await clickControl('#pt-quota');
      assert(await widget.update(ids[0],{...main,windows},settings));
      await move({x:8,y:8});
      await snap('composer-ready');
      await report();
    }
    await page(model+'.style.marginLeft="158px"');
    const tight=await read();
    assert(!tight.label && tight.width===28 && tight.native,JSON.stringify(tight));
    await page(model+'.style.marginLeft="auto"');
    assert(!(await report(3600000)).label);
    assert(!(await report(0,true)).label);
    await page(model+'.setAttribute("aria-label","Choose model")');
    await page(model+'.textContent="Extended reasoning · Ultra"');
    for (const [context,speed,quotaIcon] of [[false,false,true],[true,false,true],[false,true,true],[true,true,false]]) {
      assert(await widget.remove());
      const options={...settings,context,speed,quotaIcon};
      widget.config={...config,settings:options,privacy:{...config.privacy,language:'en'}};
      await widget.mount();
      assert(await widget.update(ids[0],main,options));
      const reading=await read();
      assert.deepEqual([reading.context,reading.speed,reading.quota],[context,speed,quotaIcon]);
      if (quotaIcon) {
        aligned(reading);
        assert.equal(reading.name,'Account quota');
        await clickControl('#pt-quota');
        assert(await page(q('.limits')+'.checkVisibility()'));
        await clickControl('#pt-quota');
      }
    }
    await page(model+'.removeAttribute("aria-label")');
    await page(model+'.textContent="模型选择"');
    assert(await widget.remove());
    await resize(1893,1029,2);
    widget.config={...config,settings};
    await widget.mount();
    await widget.update(ids[0],main,settings);
    await widget.pulse();
    aligned(await read());
    ok('one account button tracks the model through zoom, stop, rebuild and ambiguity with native hits, keyboard and fresh low quota only');
  }
  async function checkComposer({main,settings,rows,speed}) {
    const wide=await measure();
    console.log('GEOMETRY '+JSON.stringify(wide));
    checkRows(wide);
    checkRing(wide);
    assert.equal(await page(root+'.querySelector(".ring").style.getPropertyValue("--fill")'),'42%');
    assert.equal(await page(root+'.querySelector(".label").getClientRects().length'),0);
    ok('no sidebar nodes, centered 16px ring and visible percentage next to approval at 2x scaling');
    await checkQuotaAnchor(main,settings);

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
    await move({x:20,y:20});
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
    await move({x:20,y:20});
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
    for (const [gap,visible,reading] of [[110,true,'42%'],[78,false,'42%'],[40,false,null]]) {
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
    await widget.update(ids[0],main,settings);
    assert.equal(await page(q('.turn-chart')+'===null'),true);
    assert.equal((await inspectSpeed()).label,'30.0 tok/s');
    ok('dynamic readings remain accessible when folded into the ring and clear on completion');
    await clickControl('.entry');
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
    const context={widget,conn,page,clickControl,click:clickControl,ok,resize,snap,root,q,main,ids,app,
      move,inspectSpeed,measure,checkRows,dir};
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
    if (group==='all'||group==='panel') {
      begin('layout/quota','panel');
      await checkQuotaLayout(context);
    }
    for (const [name,check] of Object.entries(suites)) {
      if (name==='settings' || (group!=='all' && group!==name)) continue;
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
