import {readSnapshot,variantMount} from './browser-driver.mjs';
import assert from 'node:assert/strict';
import {delay} from '../src/bridge.mjs';
import {sampleLog} from './insights-layout.mjs';

// Only the synthetic layout fixture in the browser suite's verified test process.
const pages={
  overview:'.pt-ctx-pop',speed:'.pt-velocity',stats:'.pt-summary',quota:'.limit,.pt-qd-card'
};
const settingsPages={
  common:'[name=enabled]',display:'[name=ringSize]',alerts:'[name=compactAt]',chats:'.dg-limit-context',
  thinking:'[name=playfulThinking]',config:'.pt-import-toggle',privacy:'.dg-p-content',updates:'.pt-release-versions'
};

// Run in this fixture's isolated widget world. Advance only its timeout clock,
// leaving native input, layout, paint and the browser process on real time.
function installNoticeClock() {
  const schedule=setTimeout,cancel=clearTimeout,timers=new Map();
  let now=100,serial=0;
  performance.now=()=>now;
  globalThis.setTimeout=(fn,ms=0,...args)=>{
    timers.set(--serial,{at:now+ms,run:()=>fn(...args)});
    return serial;
  };
  globalThis.clearTimeout=id=>{if (!timers.delete(id)) cancel(id);};
  globalThis.ptNoticeClock={
    tick(ms) {
      const end=now+ms;
      for (;;) {
        const first=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
        if (!first || first[1].at>end) break;
        timers.delete(first[0]);
        now=first[1].at;
        first[1].run();
      }
      now=end;
    },
    restore() {
      globalThis.setTimeout=schedule;
      globalThis.clearTimeout=cancel;
      delete performance.now;
      delete globalThis.ptNoticeClock;
    }
  };
  return true;
}

function panelState(root,button,section) {
  const box=root.querySelector('.panel'), style=getComputedStyle(box);
  const visible=sel=>!!root.querySelector(sel)?.checkVisibility({visibilityProperty:true});
  const nav=button?root.querySelector(button)?.parentElement:null;
  const captions=box.querySelectorAll('.hint,.pt-small,.mc-note,.compaction-explanation,'+
    '.pt-ctx-row,.pt-cache-row,.detail-nav button,.categories button,.option > span,.save-state,.pt-option-group-title,.dg-word-counter,.dg-limits label,.dg-limit-presets button,.dg-limit-values,.dg-limit-conversion,.pt-control-help,.pt-ctx-foot button,.pt-time-parts *,.pt-reasoning-share *');
  const tiny=[...captions].filter(el=>el.checkVisibility() && el.textContent && parseFloat(getComputedStyle(el).fontSize)<12);
  return {
    show:(button?visible(button):true) && visible(section),
    active:button?root.querySelector(button)?.getAttribute('aria-pressed')==='true':true,
    selected:button?nav?.querySelectorAll('button[aria-pressed=true]').length:1,
    compact:box.dataset.compact==='true',
    page:box.dataset.page,
    dark:box.classList.contains('dark'),widthOverflow:box.scrollWidth-box.clientWidth,
    size:parseFloat(style.fontSize),tiny:tiny.map(el=>el.className||el.tagName),
    hub:box.dataset.hub,
    brand:!![...box.querySelectorAll('.pt-brand,.hub-brand')].find(el=>el.checkVisibility()),
    background:style.backgroundColor,foreground:style.color
  };
}

async function checkSparks({widget,first,at,root,q,key,page,label}){
  // 365 local days, one absent day, one unpriced day, a real zero, and
  // two sub-cent charges in the first slot. The total peak and valley
  // are consecutive internal points in the same sampling bucket.
  const rows=[];
  for(let i=0;i<365;i++){
    if(i===180)continue;
    const date=new Date(2025,11,14+i);
    const day=[date.getFullYear(),date.getMonth()+1,date.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
    const total=[35,997,0,81][i]??50+i%5;
    const cost={count:1,priced:i===231?0:1,pricedTokens:i===231?0:total,usd:i===231?null:total ? .004 : 0};
    const row={day,hour:0,model:'alpha',count:1,input:total,base:total,cached:0,output:0,total,cost};
    rows.push(row);
    if(!i)rows.push({...row,model:'beta'});
  }
  assert(await widget.overview(first.overview.ticket,{at,files:1,rows,grain:'day',
    start:+new Date(2025,11,14),end:Date.parse(at)+1,pricing:{fx:7,rates:[]}},first.epoch));
  const total=q('[data-opt=spark-total]'),usd=q('[data-opt=spark-usd]');
  const paths=async selector=>page(`(()=>{
    const n=${selector},paths=[...n.querySelectorAll('path[stroke]')].map(p=>{
      const a=p.getAttribute('d').match(/[0-9.]+/g).map(Number),points=[];
      for(let i=0;i<a.length;i+=6)points.push([Math.round(a[i]*364/250),a[i+1]]);
      return points;
    });
    return {paths,width:n.clientWidth};
  })()`);
  const series=await paths(total),points=series.paths.flat();
  assert(points.length<364 && points.length<=series.width,label+' bounded vertices');
  assert.equal(series.paths.length,2,label);
  assert(series.paths[0].at(-1)[0]<180 && series.paths[1][0][0]>180,label+' no path across empty day');
  assert.deepEqual(points.map(([i])=>i).slice(0,3),[0,1,2]);
  assert.deepEqual([points[1][1],points[2][1],points.at(-1)[0]],[3,34,364],label+' peak, valley and end');
  assert(!points.some(([i])=>i===3),label+' fourth day is not a drawn vertex');
  const prices=await paths(usd);
  assert.equal(prices.paths.length,3);
  assert(prices.paths[1].at(-1)[0]<231 && prices.paths[2][0][0]>231,label+' unpriced gap');
  const point=async(n,i)=>page(`(()=>{
    const chart=${n},r=chart.getBoundingClientRect();
    chart.dispatchEvent(new PointerEvent('pointermove',{clientX:r.left+r.width*${i}/364}));
    return [chart.getAttribute('aria-valuetext'),chart.closest('.hub-card').querySelector('.hub-spark-value').innerText];
  })()`);
  const exact='2025-12-17 · 81';
  assert.deepEqual(await point(total,3),[exact,exact]);
  assert.match((await point(total,180))[0],/当前筛选下无记录/);
  assert.match((await point(usd,231))[0],/ · —$/);
  assert.match((await point(usd,2))[0],/[¥$]0\.00$/);
  await page(usd+'.parentElement.scrollIntoView({block:"center",behavior:"instant"})');
  await page(usd+'.focus({preventScroll:true})');
  await key('Home',36);
  const reading=()=>page(usd+'.getAttribute("aria-valuetext")');
  assert.match(await reading(),/^2025-12-14 · (?:¥0\.056|\$0\.008)$/);
  assert(await page(`(()=>{
    const chart=${usd},card=chart.closest('.hub-card'),read=card.querySelector('.hub-spark-value'),tip=read.getBoundingClientRect();
    const controls=[...card.querySelectorAll('button')],root=${root};
    return read.checkVisibility() && read.scrollWidth<=read.clientWidth+1 &&
      root.activeElement===chart && chart.getAttribute('role')==='slider' && controls.length>=3 &&
      controls.every(b=>{
        const r=b.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
        return (tip.top>=r.bottom || tip.bottom<=r.top || tip.left>=r.right || tip.right<=r.left) &&
          document.elementFromPoint(x,y)===root.host && b.contains(root.elementFromPoint(x,y));
      });
  })()`),label+' price controls remain visible and clickable');
  await key('ArrowRight',39);
  assert.match(await reading(),/^2025-12-15 · /);
  await key('End',35);
  assert.match(await reading(),/^2026-12-13 · /);
  assert.equal((await widget.pulse()).overview.ticket,first.overview.ticket);
  await page(usd+'.blur()');
  await page(q('.panel')+'.scrollTop=0');
}

export async function checkPanelDesign({widget,conn,page,click,ok,resize,snap,root,q,ids,app,measure,checkRows,main,shortcut}) {
  const saved=widget.config, id=ids[0];
  const controlHits=()=>page(`[...${app}.querySelectorAll('.controls button')].map(b=>{
    const r=b.getBoundingClientRect();
    return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  })`);
  const key=async (key,code,modifiers=0)=>{
    for (const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
      {type,key,code:key,modifiers,windowsVirtualKeyCode:code,...(type==='keyDown' && key==='Enter'?{text:'\r'}:{})});
  };
  const isFocused=selector=>page(root+'.activeElement==='+q(selector));
  const visible=selector=>page('!!'+q(selector)+'?.checkVisibility()');
  const navigate=async nav=>{
    const buttons=nav+' button';
    await page(q(buttons)+'.focus()');
    const index=()=>page(`[...${root}.querySelectorAll('${buttons}')].indexOf(${root}.activeElement)`);
    const active=()=>page(`[...${root}.querySelectorAll('${buttons}')].findIndex(b=>b.getAttribute('aria-pressed')==='true')`);
    const count=await page(root+'.querySelectorAll("'+buttons+'").length');
    const initial=await active();
    for (const [name,code,i] of [['End',35,count-1],['ArrowLeft',37,count-2],['Home',36,0],['ArrowRight',39,1]]) {
      await key(name,code);
      assert.equal(await index(),i,nav+' '+name);
      assert.equal(await active(),initial,nav+' focus alone must not switch views');
    }
    // Exercise a real scrolled view, not just the initial scroll position.
    const scrolled=await page(`(()=>{const p=${q('.panel')};p.scrollTop=p.scrollHeight;return p.scrollTop})()`);
    if (nav==='.detail-nav') assert(scrolled>0,nav+' fixture needs scrollable content');
    await key('Enter',13);
    assert.equal(await active(),1);
    assert.equal(await index(),1);
    assert(await page(q('.panel')+'.scrollTop<=1'),nav+' new view should begin at the top');
  };
  const groups=()=>page(`[...${root}.querySelectorAll('.pt-option-group')].filter(el=>el.checkVisibility())
    .map(el=>[el.firstElementChild.textContent,...[...el.querySelectorAll('.option:not([hidden]) [name]')].map(c=>c.name)])`);
  const search=async ()=>{
    const field='.pt-search input';
    const modules=()=>page(`[...${root}.querySelectorAll('.categories [data-module]')]
      .filter(b=>b.checkVisibility()).map(b=>b.dataset.module)`);
    const all=await modules();
    const type=async text=>{
      await page(q(field)+'.select()');
      if (text) await conn.send('Input.insertText',{text});
      else await key('Backspace',8);
      assert(await isFocused(field));
    };
    await click(field);
    await type('圆环');
    const filtered=await modules();
    assert(filtered.includes('display') && filtered.length<all.length);
    assert(await page(q('[data-module="display"]')+'.getAttribute("aria-pressed")==="true"'));
    assert(await page(q('[name="ringSize"]')+'.checkVisibility()'));
    assert.deepEqual((await groups()).map(([name])=>name),['上下文圆环']);
    const before=(await widget.pulse()).settings;
    await key('ArrowDown',40);
    assert(await isFocused('[data-module=display]'));
    await page(q(field)+'.focus()');
    await key('Enter',13);
    assert(await isFocused('[name=ringSize]'),'Enter locates the first matching control');
    assert.deepEqual((await widget.pulse()).settings,before,'finding a control never edits preferences');
    await page(q(field)+'.focus()');
    for (const term of ['模型切换','cache reuse','Alt+Shift+S','同周期记录','effort','actual usage']) {
      await type(term);
      assert(await visible('.option[data-match=true]'),term);
      assert.equal((await widget.pulse()).limits,null);
      assert(!(await widget.pulse()).release);
    }
    await type('热重载');
    assert.deepEqual(await modules(),['config']);
    assert(await visible('.pt-reload'));
    await type('任务中心');
    assert.deepEqual(await modules(),[]);
    await type('请求记录');
    assert.deepEqual(await modules(),[]);
    assert(!(await widget.pulse()).requests);
    await type('备用入口');
    assert(await visible('[name=position]'));
    assert.deepEqual(await groups(),[['高级','position']]);
    await type('xyzxyz');
    assert(await page(q('.pt-no-results')+'?.checkVisibility()'));
    assert.equal(await page(q('.pt-no-results')+'.innerText'),'未找到设置');
    assert.deepEqual(await modules(),[]);
    await type('');
    assert.deepEqual(await modules(),all);
    assert(!await page(q('.pt-no-results')+'?.checkVisibility()'));
    assert(await page(q('[data-module="display"]')+'.getAttribute("aria-pressed")==="true"'));
  };
  const well=app+'.querySelector(".well")', side=app+'.querySelector("aside")';
  const settings={...saved.settings,quota:true,sidebar:true};
  const data=sampleLog(id,{modelCache:true,compaction:true}).view({grain:'day',from:'',to:'',model:'',effort:'',project:''});
  const windows=[{id:'codex',plan:'test',at:new Date().toISOString(),windows:[{
    name:'primary',minutes:300,usedPct:30,remainingPct:70,
    history:[5,14,23,30],observed:[3,2,1,0].map(n=>new Date(Date.now()-n*60000).toISOString()),resetsAt:new Date(Date.now()+3600000).toISOString()
  }]}];
  let darkColors;
  try {
    widget.config={...saved,settings};
    const mountVariant=variantMount(widget);
    for (const [width,height,scale,zoom,dark] of [[1180,850,1,1,true],[443,890,2,1.1,false],[355,820,1,1,true]]) {
      const label=width+'px '+(dark?'dark':'light')+' '+Math.round(zoom*100)+'% '+scale+'x';
      if (width<500) {
        await page(app+'.style.setProperty("--rail","0px")');
        await page(side+'.style.visibility="hidden"');
      }
      await page(well+'.style.cssText="zoom:'+zoom+';color:'+(dark?'#ededed':'#23252b')+'"');
      await resize(width,height,scale);
      const hits=await controlHits();
      assert.equal(hits.length,6);
      if (width>=443) assert(hits.every(Boolean),label+' native controls');
      await mountVariant();
      const start=await widget.pulse();
      assert.equal(start.id,id);
      assert(await widget.update(id,{...data,context:main.context,paired:true,windows},settings,start.epoch));
      if (width===1180) {
        // The preceding quota suite can end on a dismissed Home popover.
        // Start a real Tab traversal inside the fixture so a removed focus
        // anchor cannot send that Tab into the browser's own controls.
        await conn.send('Page.bringToFront');
        const native=well+'.querySelector(".controls button")';
        assert(await page(native+'.focus();document.activeElement==='+native));
        await key('Tab',9);
        assert(await page('document.hasFocus() && document.activeElement!==document.body && document.activeElement!=='+native),
          'keyboard traversal remains inside the test page');
        for (const selector of ['#pt-context-ring','#pt-speed']) {
          const focus=await page(`(()=>{
            const root=${root},button=${q(selector)};
            button.focus();
            const standard=getComputedStyle(button).outlineColor;
            root.host.dataset.accent='violet';
            const violet=getComputedStyle(button).outlineColor;
            delete root.host.dataset.accent;
            return [button.matches(':focus-visible'),standard,violet];
          })()`);
          assert.deepEqual(focus,[true,'rgb(76, 141, 246)','rgb(139, 126, 255)'],selector);
        }
      }
      await click('.entry');
      if (width===1180) {
        const media=value=>conn.send('Emulation.setEmulatedMedia',{features:value?[{name:'prefers-reduced-motion',value}]:[]});
        const animation=()=>page(`getComputedStyle(${q('.panel')}).animationName`);
        try {
          await media('no-preference');
          assert.equal(await animation(),'pt-pop-in');
          await media('reduce');
          assert.equal(await animation(),'none');
        } finally { await media(''); }
      }
      assert(!await visible('.numbers') && !await visible('.compaction-details'));
      assert.equal(await page(q('.limits')+'.childElementCount'),0);
      const check=async (button,section)=>{
        await conn.send('Runtime.evaluate',{expression:
          'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',awaitPromise:true});
        const state=await page('('+panelState.toString()+')('+root+','+JSON.stringify(button)+','+JSON.stringify(section)+')');
        const info=label+' '+(button||section)+' '+JSON.stringify(state);
        assert(state.active && state.selected===1 && state.show && state.dark===dark,info);
        assert(state.widthOverflow<=1 && state.size>=14,info);
        assert.deepEqual(state.tiny,[],info);
        const m=await measure();
        assert(m.panelFits,info);
        checkRows(m);
        if (!state.hub) {
          assert.deepEqual(m.hits,[true,true,true],info);
          assert.deepEqual(await controlHits(),hits,info);
        }
        return state;
      };
      const openView=async tab=>{
        if (tab==='overview') { if (!await visible('.pt-ctx-pop')) await click('.entry'); return; }
        if (tab==='speed') {
          if (await visible('#pt-speed')) { await click('#pt-speed'); return; }
          if (!await visible('.speed-tab') && await visible('.pt-back-btn')) await click('.pt-back-btn');
          await click('.speed-tab'); return;
        }
        if (tab==='quota') {
          assert.equal(await page(q('#pt-quota')),null);
          await click('.hub-quota');
          await click.feature(widget,'quota-chart');
          return;
        }
        if (tab==='stats') {
          await click.openHub();
          assert(await visible('.hub-overview'));
          const first=await widget.pulse();
          assert.equal(first.overview.scope,'device');
          assert.equal(await page(root+'.querySelectorAll(".hub-skeleton[role=status] .hub-card").length'),4);
          assert(!await visible('.hub-budget-strip'));
          if (width===1180) {
            assert.equal(await page(q('.hub-overview')+'.clientWidth'),1080);
            assert.equal(await page(q('.hub-inner')+'.clientWidth'),1080);
          }
          const at=new Date(2026,11,13,22).toISOString();
          const read=selector=>page(q(selector)+'.innerText');
          const selected=()=>page(q('[data-opt=mix-day]')+'.value');
          const pick=async (name,stroke,code,expected)=>{
            const selector='select[data-opt='+name+']';
            await page(q(selector)+'.focus()');
            await key(stroke,code);
            assert.equal(await page(q(selector)+'.value'),expected);
          };
          const sample={at,files:1,skipped:0,limited:false,rows:[
            {day:'2026-12-12',hour:19,model:'alpha',effort:'high',count:2,input:400,cached:360,base:400,output:20,total:420},
            {day:'2026-12-13',hour:10,model:'beta',effort:'low',count:1,input:100,cached:40,base:100,output:10,total:110}
          ]};
          await checkSparks({widget,first,at,root,q,key,page,label});
          const send=()=>widget.overview(first.overview.ticket,sample,first.epoch);
          assert(await send());
          await check('.hub-home','.hub-grid');
          const cards=()=>page('[...'+root+'.querySelectorAll(".hub-number")].map(n=>n.textContent)');
          assert.deepEqual(await cards(),['3','530','80%']);
          // 90% of 400 and 40% of 100 give 80%, scaled between 35% and 95%.
          const mean=await page(q('[data-opt=spark-rate] line')+'.getAttribute("y1")');
          assert.equal(Number(mean),10.75,label+' weighted rate guide');
          ok(label+' bounded trends keep extrema, gaps, raw pointer and keyboard values and price controls');
          assert.doesNotMatch(await read('.hub-cards'),/已排除重复上报|含缓存输入|可比输入|输入覆盖/);
          assert.match(await read('.hub-range'),/2 天有记录/);
          const clearFilters='[data-opt=clear-filters]',toggle='[data-opt=toggle-filters]';
          const controls='.hub-filters button,.hub-filters select,.hub-filters label';
          assert(await page(`[...${root}.querySelectorAll('${controls}')].filter(n=>n.checkVisibility()).every(n=>
            parseFloat(getComputedStyle(n).fontSize)>=12 && n.scrollWidth<=n.clientWidth+1)`),label+' filter sizes');
          assert.equal(await visible(toggle),width<560);
          assert.equal(await visible('[data-opt=model]'),width>=560);
          if(width<560){
            assert.equal(await page(q(toggle)+'.ariaExpanded'),'false');
            await click(toggle);
            assert.equal(await page(q(toggle)+'.ariaExpanded'),'true');
            assert(await page(q(toggle)+'.getAttribute("aria-controls")==='+q('[data-opt=model]')+'.parentNode.id'));
          }
          await pick('effort','End',35,'low');
          assert.deepEqual(await cards(),['1','110','40%']);
          assert(await isFocused('[data-opt=effort]'));
          if(width<560){
            await key('Escape',27);
            assert(await isFocused(toggle) && !await visible('[data-opt=effort]'));
            assert(await visible(clearFilters) && await visible('[data-opt=clear-effort]'));
            assert.match(await read('[data-opt=clear-effort]'),/low/);
            await key('Enter',13);
            assert(await visible('[data-opt=effort]'));
          }
          await pick('model','ArrowDown',40,'alpha');
          assert.match(await read('.hub-status'),/没有符合条件的响应/);
          assert(await visible('.hub-status '+clearFilters));
          await click(clearFilters);
          assert(await isFocused('[data-opt=model]'));
          if(width<560)await click(toggle);
          assert.deepEqual(await cards(),['3','530','80%']);
          assert.equal((await widget.pulse()).overview.ticket,first.overview.ticket);
          assert.equal(await page(root+'.querySelectorAll(".hub-usage[data-view=daily] .hub-grid button.hub-cell").length'),7);
          assert(await visible('.hub-mix'));
          assert.equal(await selected(),'2026-12-13');
          assert.match(await read('.hub-heat-detail .hub-value'),/110\s*Token/);
          await click('[data-opt="metric-count"]');
          assert(await page(q('[data-opt="metric-count"]')+'.getAttribute("aria-pressed")==="true"'));
          await click('.hub-model');
          assert.deepEqual(await cards(),['2','420','90%']);
          assert(await visible('[data-opt=clear-model]'));
          await click('.hub-filters '+clearFilters);
          assert(await isFocused(width<560?toggle:'[data-opt=model]'));
          assert.deepEqual(await cards(),['3','530','80%']);
          const overview={...sample,activeCount:2,files:38,rows:[
            {day:'2026-12-12',hour:19,model:'alpha',effort:'high',count:2,input:60,cached:54,base:60,output:20,total:80,
              activeModel:1,activeEffort:1,activePair:1,cost:{count:2,priced:2,pricedTokens:80,usd:.6,cacheDeltaUSD:.03}},
            {day:'2026-12-13',hour:10,model:'beta',effort:'low',count:1,input:40,cached:null,base:null,output:5,total:45,
              agent:true,activeModel:1,activeEffort:1,activePair:1,cost:{count:1,priced:0,pricedTokens:0,usd:null}}],
            pricing:{fx:7,rates:[]}};
          if(width===1180){
            const rows=[];
            const models=['gpt-alpha','gpt-beta','gpt-mini'];
            for(let d=0;d<7;d++)for(let h=8;h<=21;h++){
              if((d+h)%7===0)continue;
              const k=(h+3*d)%5, count=1+(d*h)%12, input=(11000+1270*k)*count;
              const output=(300+100*d)*count, total=input+output;
              const cached=Math.floor(input*(.5+.1*k)),agent=(d+h)%4===0;
              const day='2026-12-'+String(7+d).padStart(2,'0');
              rows.push({day,hour:h,model:models[(d+h)%3],effort:k>=2?'high':'medium',agent,
                count,input,cached,base:input,output,total,cost:{count,priced:count,pricedTokens:total,
                  usd:(input-cached*.9+output*4)/1e6,cacheDeltaUSD:cached*.9/1e6}});
            }
            const demo={...sample,files:46,activeCount:12,agentCount:7,rows,pricing:overview.pricing};
            assert(await widget.overview(first.overview.ticket,demo,first.epoch));
            await click('[data-opt=metric-total]');
            await page(q('.panel')+'.scrollTop=0');
            await snap('overview-week');
            assert.deepEqual(await page(`[...${root}.querySelectorAll('.hub-parts [data-value]')].map(n=>n.style.getPropertyValue('--part'))`),
            ['var(--data-cached)','var(--data-uncached)','var(--data-unknown)','var(--data-output)']);
            assert.doesNotMatch(await read('.hub-parts'),/缓存状态未知/);
            assert.doesNotMatch(await read('.hub-range'),/天有记录/);
            assert.doesNotMatch(await read('.hub-price-card'),/部分计价|已计价|Token 覆盖/);
            assert.match(await read('.hub-price-card'),/缓存价差 [¥$]/);
            await pick('mix-by','ArrowDown',40,'model');
            await page(q('.panel')+'.scrollTop=0');
            await snap('overview-daily');
            await pick('mix-by','Home',36,'agent');
          }
          overview.projects=[{id:'p1',label:'示例工程示例工程示例工程示例工程示例工程示例工程示例工程示例工程示例工程示例工程'},{id:'p2',label:null}];
          overview.byProject=overview.rows.map((row,i)=>({...row,activeCount:1,projectId:'p'+(i+1)}));
          const apply=()=>widget.overview(first.overview.ticket,overview,first.epoch);
          assert(await apply());
          assert.match(await read('.hub-stamp'),/\d\d:\d\d:\d\d 更新$/);
          assert.doesNotMatch(await read('.hub-time'),/本机|多账号|活跃主对话/);
          const help='[data-opt=scope-info]';
          assert.equal(await page(q(help)+'.getAttribute("aria-expanded")'),'false');
          await page(q(help)+'.focus()');
          await key('Enter',13);
          assert.match(await read('.hub-note'),/扫描 38 个主对话[\s\S]*周一[\s\S]*UTC[\s\S]*含缓存输入[\s\S]*可比输入 60/);
          assert.equal(await page(q(help)+'.getAttribute("aria-describedby")'),await page(q(help)+'.getAttribute("aria-controls")'));
          await key('Escape',27);
          assert(await isFocused(help) && await visible('.hub-overview'));
          assert.equal(await page(q(help)+'.getAttribute("aria-expanded")'),'false');
          assert.match(await read('.hub-cards'),/2 个主对话 · 2 个模型/);
          const hasScale=await page(q('.hub-plot')+'.clientWidth>=320');
          if(width===1180)assert(hasScale);
          if(width===355)assert(!hasScale);
          assert.equal(await visible('.hub-y-axis'),hasScale);
          assert.equal(await visible('.hub-peak'),!hasScale);
          const expectedPeak=width===1180?'80':'2';
          assert.equal(await read(hasScale?'.hub-y-axis span':'.hub-peak'),(hasScale?'':'峰值 ')+expectedPeak);
          await click('[data-opt=distribution-projects]');
          await check(null,'.hub-distribution');
          assert.match(await read('.hub-distribution'),/示例工程[\s\S]*未命名项目 #2/);
          assert.match(await read('.hub-project'),/1 个主对话/);
          await click('[data-opt=share-usd]');
          await check(null,'.hub-project');
          assert.equal(await page(q('.hub-distribution')+'.dataset.share'),'usd');
          await click('[data-opt=share-total]');
          await click('[data-opt=distribution-models]');
          assert.deepEqual((await cards()).slice(0,3),['3','125','90%']);
          assert.match(await read('.hub-cards'),/输入覆盖 60%/);
          assert.match(await read('.hub-price-card'),/API 估算[\s\S]*部分计价[\s\S]*已计价 2 \/ 3 次[\s\S]*单价与明细/);
          assert.doesNotMatch(await read('.hub-price-card'),/缓存价差|非实际账单|Token 覆盖|未计入|单价 \d/);
          assert.match(await page(q('.hub-price-card .hub-number')+'.title'),/不代表实际扣费/);
          const heights=()=>page('[...'+root+'.querySelectorAll(".hub-cards .hub-card")].map(n=>n.offsetHeight)');
          const closed=await heights();
          if(width===1180){
            assert.equal(closed.length,4);
            assert(closed.every(h=>h===closed[0] && h<=185),label+' compact KPI cards '+closed);
          }
          const prices='[data-opt=prices]';
          assert.equal(await page(q(prices)+'.ariaExpanded'),'false');
          await click(prices);
          assert.equal(await page(q(prices)+'.ariaExpanded'),'true');
          assert.match(await read('.hub-prices'),/已计价 2 \/ 3 次.*Token 覆盖 64%/);
          assert.match(await read('.hub-prices'),/缓存估算价差\s*[¥$]/);
          assert.deepEqual(await heights(),closed,label+' details outside the cards');
          await click(prices);
          await click('[data-opt=model-alpha]');
          assert.match(await read('.hub-card:first-child'),/1 个主对话/);
          assert.doesNotMatch(await read('.hub-time'),/活跃主对话/);
          assert.doesNotMatch(await read('.hub-cards'),/输入覆盖|Token 覆盖/);
          await click('[data-opt=model-alpha]');
          await click('[data-opt=metric-total]');
          await pick('mix-day','Home',36,'');
          assert(await visible('.hub-grid') && await visible('.hub-mix'));
          assert.match(await read('.hub-heat-detail .hub-value'),/125\s*Token/);
          assert.match(await read('.hub-parts'),/缓存状态未知 40/);
          assert.match(await read('.hub-mix'),/64%[\s\S]*36%/);
          assert.deepEqual(await page('[...'+root+'.querySelectorAll(".hub-parts [data-value]")].map(n=>+n.dataset.value)'),[54,6,40,25]);
          assert.deepEqual(await page(`[...${root}.querySelectorAll('.hub-parts [data-value]')].map(n=>n.style.getPropertyValue('--part'))`),
            ['var(--data-cached)','var(--data-uncached)','var(--data-unknown)','var(--data-output)']);
          await pick('mix-by','ArrowDown',40,'model');
          assert.match(await read('.hub-mix'),/alpha[\s\S]*beta/);
          await pick('mix-by','End',35,'effort');
          assert.match(await read('.hub-mix'),/high[\s\S]*low/);
          await click('[data-opt=metric-usd]');
          assert.match(await read('.hub-mix'),/未计价/);
          assert(!await visible('.hub-parts'));
          assert.equal(await selected(),'');
          await pick('mix-day','End',35,'2026-12-13');
          assert.match(await read('.hub-heat-detail .hub-value'),/未计价/);
          await click('[data-opt=metric-output]');
          assert.equal(await selected(),'2026-12-13');
          assert.match(await read('.hub-heat-detail .hub-value'),/\b5\b/);
          assert(!await visible('.hub-parts'));
          await click('[data-opt=heat-2026-12-12]');
          assert.equal(await selected(),'2026-12-12');
          assert.match(await read('.hub-heat-detail .hub-value'),/\b20\b/);
          assert.match(await read('.hub-mix'),/high/);
          assert.doesNotMatch(await read('.hub-mix'),/low/);
          await click('[data-opt=metric-total]');
          await pick('mix-by','Home',36,'agent');
          assert.equal(await selected(),'2026-12-12');
          await pick('mix-day','End',35,'2026-12-13');
          assert.match(await read('.hub-mix'),/100%/);
          assert.match(await read('.hub-heat-detail .hub-value'),/45\s*Token/);
          assert(await apply());
          assert.equal(await selected(),'2026-12-13');
          await check(null,'.hub-mix');
          assert(await visible('.hub-grid'));
          assert.equal((await widget.pulse()).overview.ticket,first.overview.ticket);
          // A sparse month with the highest amount on the 14th and the latest
          // observation on the 16th. Use local boundaries in every CI time zone.
          await pick('days','ArrowDown',40,'week');
          await pick('days','ArrowDown',40,'month');
          const month=(await widget.pulse()).overview;
          const end=+new Date(2026,11,16,12);
          const rows=[882000,936000,962000,431000,248000].flatMap((n,i)=>[false,true].map(agent=>{
            const day='2026-12-'+(12+i),total=n*(agent?1:3)/4,output=total/10,input=total-output;
            const cached=input*.8,count=(i+5)*(agent?1:3);
            return {day,agent,hour:0,model:agent?'gpt-beta':'gpt-alpha',effort:agent?'medium':'high',
              total,input,base:input,cached,output,count,cost:{count,priced:count,pricedTokens:total,
                usd:(input-cached*.9+output*4)/1e6,cacheDeltaUSD:cached*.9/1e6}};
          }));
          const calendar={...overview,at:new Date(end).toISOString(),agentCount:1,rows,
            start:+new Date(2026,11,1),end:end+1,grain:'day'};
          assert(await widget.overview(month.ticket,calendar,first.epoch));
          assert(await visible('.hub-compare'));
          await check('.hub-home','.hub-usage[data-view=calendar] .hub-grid');
          assert.equal(await page(root+'.querySelectorAll(".hub-cell[data-sample=missing]").length'),11);
          assert.equal(await selected(),'2026-12-16');
          assert.match(await read('.hub-heat-detail .hub-value'),/24\.80万\s*Token/);
          assert.match(await read('.hub-mix'),/75%[\s\S]*25%/);
          await page(q('.hub-usage')+'.scrollIntoView({block:"center",behavior:"instant"})');
          await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
          await snap(width===1180?'overview-calendar':'overview-calendar-'+width);
          await pick('days','ArrowUp',38,'week');
          await click('[data-opt=period-7]');
          assert(await isFocused('[data-opt=period-7]'));
          assert.equal(await page(q('[data-opt=period-7]')+'.ariaPressed'),'true');
          const recovered=(await widget.pulse()).overview;
          assert.equal(recovered.scan,first.overview.scan);
          assert(await widget.overview(recovered.ticket,overview,first.epoch));
          await click('.hub-stats');
          assert.equal((await widget.pulse()).overview,null);
          assert(!await widget.overview(recovered.ticket,overview,first.epoch),'no late overview after switching views');
        }
      };
      for (const [tab,section] of Object.entries(pages)) {
        await openView(tab);
        const state=await check(null,section);
        assert.equal(state.compact,tab!=='stats' && !(tab==='quota' && state.hub==='quota'),label+' '+tab+' compact mode');
        if (tab==='overview') {
          assert(await page(root+'.querySelectorAll(".pt-ctx-seg").length>=2'),label+' segmented context bar');
          if (dark) darkColors=state;
          else {
            assert.notEqual(state.foreground,darkColors.foreground);
            assert.notEqual(state.background,darkColors.background);
          }
          assert.equal(await page(q('.numbers,.pt-usage')),null);
          assert.equal(await page(q('.pt-ctx-mark')+'.style.left'),'85%');
          assert(await visible('.pt-ctx-history'));
          await check(null,'.pt-step-cache');
          const colors=await page(`(()=>{
            const root=${root},get=sel=>getComputedStyle(root.querySelector(sel));
            return ['.pt-sc-hit','.pt-dot.hit','.pt-sc-new','.pt-dot.new'].map(sel=>get(sel).backgroundColor);
          })()`);
          assert.deepEqual(colors,dark?
            ['rgb(52, 211, 153)','rgb(52, 211, 153)','rgb(245, 158, 11)','rgb(245, 158, 11)']:
            ['rgb(15, 118, 110)','rgb(15, 118, 110)','rgb(217, 119, 6)','rgb(217, 119, 6)']);
          assert.deepEqual(await page(`['.pt-ctx-tabs','.ctx-switch'].map(s=>getComputedStyle(${root}.querySelector(s)).borderRadius)`),['0px','8px']);
          assert(await page(q('.pt-ctx-main')+'.nextElementSibling.matches(".pt-ctx-tabs")'));
          assert(await visible('.pt-ctx-tabs[role=group]') && !await visible('.pt-ctx-tabs [data-tab=parts]'));
          await click('.pt-compact-pill');
          await check(null,'.compaction-details');
          assert(!await visible('.pt-ctx-viz') && !await visible('.pt-step-cache'));
          assert(await visible('.pt-ctx-pop .pt-pop-sub'));
          await key('Home',36);
          assert(await page(q('.pt-ctx-tabs [data-tab=parts]')+'.matches(":focus")'));
          assert(await visible('.compaction-details'));
          await key('Enter',13);
          assert(await page(q('.pt-ctx-main')+'.matches(":focus")'));
          assert(await visible('.pt-ctx-viz') && !await visible('.compaction-details'));
        }
        if (tab==='stats') assert(state.brand,label+' wide stats brand');
        if (tab==='quota' && state.hub==='quota') {
          assert.equal(await page(q('.pt-qd-meter div')+'.style.width'),'70%');
          assert(await visible('.pt-qc-plot'));
          assert(!await visible('.pt-quota-change'));
          await page(q('.pt-qc-slider')+'.focus()');
          await key('Home',36);
          assert.match(await page(q('.pt-qc-read')+'.textContent'),/95%/);
          assert(await widget.update(id,{...data,context:main.context,paired:true,windows},settings,start.epoch));
          assert(await isFocused('.pt-qc-slider'));
          assert.match(await page(q('.pt-qc-read')+'.textContent'),/95%/);
          await check(null,'.pt-qd-analytics');
          assert.equal(await page(q('.pt-qd-local')),null);
          assert(await visible('.hub-home'));
          await page(q('.pt-qd-analytics')+'.click()');
          assert.equal((await widget.pulse()).quotaRequest.analytics,0);
          await click('.pt-qd-analytics');
          const req=(await widget.pulse()).quotaRequest;
          assert(req.analytics>0 && !JSON.stringify(req).includes('https'));
          assert(await widget.claimAnalytics(start.generation,start.epoch,req.ticket,req.analytics));
          assert(!await widget.claimAnalytics(start.generation,start.epoch,req.ticket,req.analytics));
          if(width===1180){
            await click('.pt-qd-refresh');
            const request=(await widget.pulse()).quotaRequest;
            const live={...windows[0],at:new Date().toISOString()};
            assert(await widget.quotaReport(request.ticket,{kind:'online',manual:request.manual,groups:[live],resetCredits:{availableCount:2}},start.epoch));
            assert.match(await page(q('.limits')+'.innerText'),/可用重置.*2/);
            await click('.pt-qd-expiry');
            const details=(await widget.pulse()).quotaRequest;
            assert(details.resetDetails && details.manual===request.manual+1);
            assert(await widget.quotaReport(details.ticket,{kind:'online',manual:details.manual,groups:[live],
              resetCredits:{availableCount:2,expiresAt:new Date(Date.now()+3600000).toISOString()}},start.epoch));
            assert.match(await page(q('.limits')+'.innerText'),/最近到期/);
            await click('.pt-qd-analytics');
            const late=(await widget.pulse()).quotaRequest;
            await click('.hub-dismiss');
            assert(!await widget.claimAnalytics(start.generation,start.epoch,late.ticket,late.analytics));
            const week={name:'secondary',minutes:10080,usedPct:38,remainingPct:62,
              resetsAt:new Date(Date.now()+3*86400000).toISOString(),
              history:[18,20,26,30,36,38],observed:[24,20,16,12,6,0].map(h=>new Date(Date.now()-h*3600000).toISOString())};
            const both=[{...windows[0],at:new Date().toISOString(),windows:[...windows[0].windows,week]}];
            assert(await widget.update(id,{...data,context:main.context,paired:true,windows:both},settings,start.epoch));
            await click.openHub();
            await click('.hub-quota');
            assert.match(await page(q('.limits')+'.innerText'),/周额度[\s\S]*62%/);
            await snap('quota-cards');
          } else {
            await click('.hub-home');
            assert(await visible('.hub-overview'));
            await click('.hub-dismiss');
          }
        }
      }
      ok('design '+label+' independent compact popovers, wide stats panel, folds, quota isolation, bounds and native hit targets');
      await openView('stats');
      await click('.pt-stat-info > summary');
      await click('.pt-filter-menu > summary');
      await click('.hub-home');
      assert(await visible('.hub-overview'));
      await click('.hub-settings');
      await navigate('.categories');
      await key('Escape',27);
      assert(await page(q('.panel')+'.hidden'));
      assert.deepEqual(await controlHits(),hits);
      assert.deepEqual((await measure()).hits,[true,true,true]);
      assert(await page('document.activeElement.matches("[data-pt-rail-entry]")'));
      ok('design '+label+' keyboard navigation, back button, scroll reset and Escape focus return');
      await click('.entry');
      await click('.pt-ctx-settings');
      await click('.hub-requests');
      {
        const {requests,epoch,generation}=await click.feature(widget,'request-history');
        assert.equal(requests.scope,'thread');
        assert.equal((await check('.hub-requests','.rq-refresh')).hub,'requests');
        const at=new Date().toISOString();
        const rows=[{at,model:'demo-high-capacity-extended-2026-12-15',configured:'demo-pro',
          input:120000,cached:108000,output:5000,total:125000,fingerprint:'fp_1234567890abcdef',
          server:'demo-pro-long-version-2026-12-19',usd:1.7}];
        assert(await widget.requestReport(generation,epoch,requests.ticket,{at,rows,total:1}));
        await click('.rq-row');
        await check('.hub-requests','.rq-detail');
        assert(!(await widget.pulse()).requests);
        await click('.hub-return');
        assert(await visible('.pt-ctx-pop'));
        assert.equal(await page(q('.dg-requests')),null,'leaving the tab releases its view');
        assert(!(await widget.pulse()).requests);
        assert.equal(await page(root+'.querySelectorAll(".rq-row").length'),0);
      }
      await click.settings();
      await search();
      await click('.dg-modified');
      const modified=q('.dg-modified');
      const colors=()=>page(`(()=>{const b=${modified},s=getComputedStyle(b);return [b.matches(':hover'),s.color,s.backgroundColor]})()`);
      const hover=await colors();
      assert(hover[0] && await page(modified+'.ariaPressed==="true"'),label+' selected filter hover');
      await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
      assert.deepEqual(await colors(),[false,...hover.slice(1)],label+' selected filter retains text and background on hover');
      await click('.dg-modified');
      ok('design '+label+' settings search by category, no results, clear and retained selection');
      for (const [module,field] of Object.entries(settingsPages)) {
        const selector='[data-module="'+module+'"]';
        await click(selector);
        if(module==='updates') {
          const {generation,release}=await widget.pulse();
          assert(await widget.releaseReport({status:'available',latest:'0.16.0-beta.12',current:'0.15.0',
            installed:'0.15.0',autoCheck:true,available:true,notify:true,channel:'beta',previous:'0.14.0'},
            generation,release.ticket));
        }
        await check(selector,field);
        assert(await visible('.pt-module-title'));
        if(module==='config') {
          assert.doesNotMatch(await page(q('.pt-options')+'.innerText'),/自定义词.*预算.*剪贴板|重置保留|移除仅本次/);
          assert(!await visible('.pt-diagnostics .hint'));
          await click('.pt-diagnostics > summary');
          assert.match(await page(q('.pt-diagnostics')+'.innerText'),/DexGraft v[\s\S]*适配器 v[\s\S]*检测到 \d+ 次会话切换/);
          await click('.pt-diagnostics > summary');
        }
        if(module==='common') {
          const saving=!!(await widget.pulse()).dirty;
          assert.equal(await visible('.save-state'),saving,await page(q('.save-state')+'.textContent'));
          if(saving) assert.equal(await page(q('.save-state')+'.textContent'),'正在保存…');
          const button='section.pt-option-group:has([name=speed]) > .pt-info';
          assert(await visible(button));
          assert(!await visible('#pt-help-speed'));
          const original=await widget.pulse();
          await page(q(button)+'.click()');
          assert.equal(await page(q(button)+'.getAttribute("aria-expanded")'),'false');
          await page(q(button)+'.focus()');
          await key('Enter',13);
          assert.match(await page(q('section.pt-option-group:has([name=speed]) > .pt-info-note')+'.innerText'),/可见输出[\s\S]*均速/);
          await key('Escape',27);
          assert(await isFocused(button));
          assert.equal(await page(q(button)+'.getAttribute("aria-expanded")'),'false');
          const next=await widget.pulse();
          assert.deepEqual(next.settings,original.settings);
          assert.equal(next.dirty,original.dirty);
          assert.deepEqual(await groups(),[
            ['总开关','enabled'],['核心监控','context','usage','compaction','speed','modelCache'],
            ['概览与额度','localStats','quota','quotaHistory'],['子智能体','includeAgents','agentLive'],
            ['侧栏','sidebar'],['快捷操作','hotkeys']
          ]);
          assert(await page(`${q('.pt-options-head')}.getBoundingClientRect().top<${q('.pt-option-group')}.getBoundingClientRect().top`));
        }
        if(module==='alerts'||module==='display'){
          const layout=await page(`[...${root}.querySelectorAll('.dg-pair')].filter(el=>el.firstChild.checkVisibility()).map(el=>{
            const [a,b]=[...el.children].map(c=>c.getBoundingClientRect());
            return [a.width>0 && b.width>0 && (a.right<=b.left+1 || a.bottom<=b.top+1),a.top===b.top];
          })`);
          assert.deepEqual(layout,Array(module==='alerts'?3:1).fill([true,width>500]),label+' pairs align or stack without overlap');
        }
        if(module==='thinking'){
          assert.deepEqual((await groups()).map(g=>g[0]),['会话搭档','趣味思考']);
          assert(await visible('[name=keke]') && await visible('[name=kekeReduced]') && await visible('[name=kekeSize]'));
        }
        if(module==='chats') {
          const {generation,limits}=await widget.pulse();
          assert.equal(limits.action,'read');
          assert(await page(q('.dg-limit-scenes button')+'.disabled'));
          assert(!await visible('.dg-limit-compactLimit'));
          assert(await widget.chatLimitsReport(generation,limits.ticket,{context:128000,agents:6,
            supportsCompactLimit:true,compactLimit:180000,resolvedCompactLimit:170000}));
          await check(selector,'.dg-limit-compactLimit');
          assert.match(await page(q('#dg-read-compactLimit')+'.innerText'),/180,000.*170,000.*覆盖/);
          assert.equal(await page(q('#dg-read-agents')+'.textContent'),'');
          assert(await visible('.dg-reported'),'different session capacity is retained');
          await click('[data-module=alerts]');
          await click('.dg-compact-link');
          assert(await isFocused('.dg-limit-compactLimit'));
          assert(!(await widget.pulse()).limits);

          assert(!await visible('.dg-limit-presets button[data-value="230000"]'));
          await click('.dg-limit-compactLimit ~ details summary');
          await click('.dg-limit-presets button[data-value="230000"]');
          assert(await isFocused('.dg-limit-compactLimit'));
          await check(selector,'.dg-limit-compactLimit');
          assert.equal(await page(q('.dg-limit-compactLimit')+'.value'),'230000');
          assert.equal((await widget.pulse()).limits,null);
          await click('.dg-limit-discard');
          assert.equal(await page(q('.dg-limit-compactLimit')+'.value'),'180000');
        }
        if(module==='display') {
          assert.deepEqual(await groups(),[
            ['外观与密度','indicatorTone','density','accentTheme'],['上下文圆环','ringSize','palette','warn','critical'],
            ['输出速度','speedMode'],['费用','currency','priceUpdates'],['高级','scope','position']
          ]);
          const accent='[name=accentTheme]';
          assert.equal(await page(q(accent)+'.value'),'blue');
          const chosen=accent+' + [role=radiogroup] [role=radio][aria-checked=true]';
          await page(q(chosen)+'.focus()');
          for(const [stroke,code,tone] of [['End',35,'violet'],['Home',36,'blue']]) {
            await key(stroke,code);
            assert.equal((await widget.pulse()).settings.accentTheme,tone);
            assert.equal(await page(root+'.host.dataset.accent'),tone);
            assert.equal(await page(q(accent)+'.value'),tone);
            assert(await isFocused(chosen));
            await check(selector,chosen);
          }
          assert.deepEqual(await page(`['.hub-tabs','.categories','.categories button','[name=ringSize]'].map(s=>
            getComputedStyle(${root}.querySelector(s)).borderRadius)`),['12px','12px','8px','8px']);
        }
      }
      await click('.hub-dismiss');
      assert(await page('document.activeElement.matches("[data-pt-rail-entry]")'));
      assert.deepEqual((await widget.pulse()).settings,start.settings);
      ok('design '+label+' eight settings groups, return focus and unchanged preferences');
      assert(await widget.remove());
    }
    // Every visible quantity and the quote must follow the same scope.
    await page(app+'.style.removeProperty("--rail")');
    await page(side+'.style.removeProperty("visibility")');
    await resize(1180,900);
    const edit=well+'.querySelector("[contenteditable]")';
    const focusEdit=()=>page(edit+'.focus()');
    const ignored=async(letters='GCQS',options={})=>{
      for (const letter of letters) {
        await shortcut(letter,{handled:false,...options});
        await closed();
      }
    };
    const rail='document.querySelector("[data-pt-rail-entry]")';
    const focusModel=()=>page(well+'.querySelector(".model").focus()');
    const closed=async()=>assert(!(await widget.pulse()).panelOpen);
    const hot={...settings,hotkeys:true};
    const resetColor=await page(well+'.style.color');
    const alerts={...settings,compaction:false,compactAlert:true,compactAt:'60'};
    await page(well+'.style.color="#ededed"');
    widget.config={...saved,settings:alerts};
    await widget.mount();
    const first=await widget.pulse();
    assert(!first.panelOpen);
    const sampleAt=percent=>widget.update(id,{...main,context:{...main.context,tokens:percent*1000,percent}},alerts,first.epoch);
    assert(await sampleAt(65));
    const digits=async (dark)=>{
      await page(well+'.style.cssText+=";color:'+(dark?'#ededed;background:#202123':'#23252b;background:white')+'"');
      assert(await sampleAt(65));
      const ratios=await page(`(()=>{
        const channels=c=>c.match(/\\d+/g).map(Number);
        const bg=channels(getComputedStyle(${well}).backgroundColor);
        const lum=rgb=>rgb.map(n=>n/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
          .reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
        return [...${root}.querySelectorAll('.context-percent,.speed-label')].map(el=>{
          const style=getComputedStyle(el),a=+style.opacity;
          const x=lum(bg),y=lum(channels(style.color).map((v,i)=>a*v+(1-a)*bg[i]));
          return [el.checkVisibility(),parseFloat(style.fontSize),(Math.max(x,y)+.05)/(Math.min(x,y)+.05)];
        });
      })()`);
      assert.equal(ratios.length,2);
      for(const [shown,size,ratio] of ratios) assert(shown && size>=12 && ratio>=4.5,JSON.stringify(ratios));
    };
    assert(await visible('.compaction-notice'));
    assert(await widget.liveFeedback(true));
    const receipt=q('.dg-update-notice');
    const alert=q('.compaction-notice');
    const bar=q('.pt-notices');
    const feedback=await page(receipt+'.textContent');
    assert.match(feedback,/已更新至/);
    assert(await page(bar+'.matches(".dark:popover-open")'));
    assert(await sampleAt(42));
    assert(!await visible('.compaction-notice'));
    assert.equal(await page(receipt+'.textContent'),feedback,'clearing compaction must preserve the live update receipt');
    assert(await visible('.dg-update-notice'));
    assert(await sampleAt(66));
    assert(await page(alert+'.dataset.tone==="warn" && '+receipt+'.dataset.tone==="info"'));
    assert(await page('getComputedStyle('+alert+').borderInlineStartColor!==getComputedStyle('+receipt+').borderInlineStartColor'));
    await digits(false);
    await digits(true);
    await page(well+'.style.removeProperty("background")');
    assert(await widget.liveFeedback(false));
    assert(await page(receipt+'.dataset.tone==="warn" && '+alert+'.checkVisibility()'));
    const body='.compaction-notice button.pt-notice-body';
    const close='.compaction-notice button.pt-notice-close';
    const dismissUpdate='.dg-update-notice button.pt-notice-close';
    assert(await visible(body) && await visible(close) && await visible(dismissUpdate));
    assert.equal(await page(receipt+'.querySelectorAll("button").length'),1);
    assert.equal(await page(receipt+'.textContent'),await page(q('.dg-update-notice .pt-notice-body')+'.textContent'));
    assert.match(await page(q(close)+'.ariaLabel'),/关闭/);
    assert(await page(`(()=>{
      const bar=${bar},box=bar.getBoundingClientRect();
      return getComputedStyle(bar).pointerEvents==='none' &&
        document.elementFromPoint(box.left+3,box.top+3)!==${root}.host;
    })()`),'the non-interactive margin must pass native hit tests');
    assert((await controlHits()).every(Boolean));
    await page(q(dismissUpdate)+'.click()');
    assert(await visible(dismissUpdate),'a synthetic close cannot dismiss the receipt');
    await page('window.ptHostClicks=0;window.ptObserveClick=()=>window.ptHostClicks++;'+
      'window.addEventListener("click",ptObserveClick)');
    await click('.dg-update-notice span.pt-notice-body');
    assert(await visible(dismissUpdate) && !await visible('.panel'));
    assert(!(await widget.pulse()).release);
    await click(dismissUpdate);
    assert(!await visible('.dg-update-notice') && await visible(body) && await isFocused(close));
    await click(close);
    assert(!await visible('.pt-notices') && !await visible('.panel'));
    assert.equal(await page('window.removeEventListener("click",ptObserveClick);ptHostClicks'),0,
      'neither the receipt nor its dismissal may activate the host');
    await page('delete window.ptHostClicks;delete window.ptObserveClick');
    ok('notification controls are individually dismissible, leaving the host toolbar and margins available');
    const moveTo=point=>conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
    await moveTo({x:2,y:2});
    await focusModel();
    assert(await widget.evaluate('('+installNoticeClock.toString()+')()'));
    try {
      const tick=ms=>widget.evaluate('ptNoticeClock.tick('+ms+')');
      assert(await sampleAt(42) && await sampleAt(65));
      await tick(1000);
      assert(await widget.liveFeedback(true));
      await tick(1500);
      await moveTo(await page(`(()=>{const r=${q(body)}.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`));
      assert(await page(q(body)+'.matches(":hover")'));
      await tick(4999);
      assert(await visible(body) && await visible(dismissUpdate));
      await tick(1);
      assert(await visible(body) && !await visible(dismissUpdate),'only the unpaused receipt expires at 6500 ms');
      await tick(6500);
      assert(await visible(body),'hover alone keeps this reminder alive');
      await page(q(body)+'.focus()');
      await moveTo({x:2,y:2});
      await key('Tab',9);
      assert(await isFocused(close));
      await tick(6500);
      assert(await isFocused(close) && await visible(body),'keyboard focus still pauses after pointer exit');
      await focusModel();
      await tick(3999);
      assert(await visible(body));
      await tick(1);
      assert(!await visible('.pt-notices') && !await visible(body),'resume the remaining 4000 ms, without restarting');
      ok('concurrent notifications keep exact independent deadlines through overlapping hover and keyboard focus');
    } finally {
      await widget.evaluate('ptNoticeClock.restore()');
    }
    assert(await widget.evaluate(`(()=>{
      globalThis.ptReceiptWrites=[];
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
        writeText:async text=>ptReceiptWrites.push(text)
      }});
      return Object.hasOwn(navigator,'clipboard');
    })()`));
    try {
      await page(rail+'.focus()');
      await key('F10',121,8);
      await click('[data-page=compact]','document.querySelector("[data-dg-rail-menu]").shadowRoot');
      assert.equal(await page(q('.dg-copy-notice')+'.textContent'),'已复制');
      await click('.dg-copy-notice span.pt-notice-body');
      assert(!await visible('.panel'));
      await click('.dg-copy-notice button.pt-notice-close');
      assert.deepEqual(await widget.evaluate('ptReceiptWrites'),['/compact'],'receipt interaction never repeats a copy');
    } finally {
      await widget.evaluate('delete navigator.clipboard,delete globalThis.ptReceiptWrites');
    }
    await click.settings();
    await click('[data-module=privacy]');
    await click('.dg-p-history');
    await click('.dg-p-apply');
    const pendingPrivacy=await widget.pulse();
    assert.equal(pendingPrivacy.privacy.value.history,false);
    assert(await sampleAt(42) && await sampleAt(65));
    await click(body);
    assert(await visible('.dg-privacy') && await visible(body));
    assert.deepEqual((await widget.pulse()).privacy,pendingPrivacy.privacy);
    const {ticket,value}=pendingPrivacy.privacy;
    assert(await widget.privacyReport({...value,reviewed:true},first.generation,ticket,'saved'));
    assert(!await visible(body) && !await visible('.pt-notices'));
    assert(!await sampleAt(67),'late data cannot restore a reminder from before permission revocation');
    ok('copy receipts are inert and outstanding privacy actions block navigation until stale reminders are removed');
    assert(await widget.remove());
    await page(well+'.style.color='+JSON.stringify(resetColor));
    ok('first dark reminder, per-message warning and independent live update feedback');
    const mountShortcutVariant=variantMount(widget);
    for (const [prefs,reviewed,blocked=false] of [[settings,true],[hot,false],[hot,true,true],[{...hot,enabled:false},true],
        [{...hot,localStats:false,context:false,speed:false,quota:false},true]]) {
      widget.config={...saved,privacy:{...saved.privacy,reviewed},settings:prefs,blocked};
      await mountShortcutVariant();
      await focusModel();
      await ignored();
      await focusEdit();
      await ignored();
      assert(await page('document.activeElement==='+edit));
      assert.equal(await page(q('.entry')+'.title'),'');
      for(const selector of ['.entry','#pt-speed']){
        assert.equal(await page(q(selector)+'.getAttribute("aria-keyshortcuts")'),null);
        assert.doesNotMatch(await page(q(selector)+'.dataset.hint || ""'),/Alt\+Shift/);
      }
      assert.doesNotMatch(await page(rail+'.title'),/Alt\+Shift/);
      assert(await widget.remove());
    }
    widget.config={...saved,settings:hot};
    await widget.mount();
    const hotStatus=await widget.pulse();
    assert(await widget.update(id,main,hot,hotStatus.epoch));
    assert.match(await page(rail+'.title'),/Alt\+Shift\+G[\s\S]*Alt\+Shift\+Q/);
    for (const [selector,letter] of [['.entry','C'],['#pt-speed','S']]) {
      const chord='Alt+Shift+'+letter;
      const button=q(selector);
      const hint=await readSnapshot(page,{title:button+'.title',keys:button+'.getAttribute("aria-keyshortcuts")',
        description:button+'.getAttribute("aria-description")'});
      assert.equal(hint.title,'');
      assert.equal(hint.keys,chord);
      assert(hint.description.includes(chord));
      await page(button+'.focus()');
      await delay(260);
      assert.equal(await page(root+'.querySelectorAll(".ring-hint:popover-open").length'),1);
      assert.equal((await page(q('.ring-hint')+'.innerText')).split(chord).length,2);
      await key('Escape',27);
      assert(!await visible('.ring-hint'));
      assert(await isFocused(selector));
      await focusModel();
      await shortcut(letter);
      assert(await visible(letter==='C'?'.pt-ctx-main':'.pt-velocity'));
      assert(await isFocused('.panel'));
      await shortcut(letter);
      await closed();
      assert(await isFocused(selector));
    }
    await shortcut('G');
    assert(await visible('.hub-overview'));
    await shortcut('Q');
    assert(await visible('.hub-quota[aria-pressed=true]'));
    await shortcut('G');
    assert(await visible('.hub-overview'));
    await shortcut('G');
    await closed();
    assert(await page('document.activeElement==='+rail));
    await shortcut('C');
    await shortcut('S');
    assert(await visible('.pt-velocity'));
    await key('Escape',27);
    assert(await isFocused('#pt-speed'));
    assert(await page(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'G',altKey:true,shiftKey:true,cancelable:true}))`));
    for (const focus of [focusModel,focusEdit]) {
      await focus();
      for (const modifiers of [1,8,11,13]) await ignored('G',{modifiers});
      await ignored('G',{repeat:true});
      await ignored('X/');
    }
    assert(await page(`${edit}.dispatchEvent(new KeyboardEvent('keydown',{
      key:'G',altKey:true,shiftKey:true,cancelable:true,composed:true,bubbles:true}))`));
    await closed();
    // Run before the widget's document capture listener. CDP cannot express
    // AltGraph as a modifiers bit, so override that query on this stroke only.
    const beforeKey=action=>widget.evaluate(`window.addEventListener('keydown',e=>{${action}},{capture:true,once:true})`);
    await beforeKey('e.preventDefault()');
    await ignored('G',{prevented:true});
    await beforeKey('e.getModifierState=key=>key==="AltGraph"');
    await ignored('G');
    await beforeKey('Object.defineProperty(e,"keyCode",{value:229})');
    await ignored('G');
    assert(await widget.evaluate('Object.defineProperty(document,"hidden",{configurable:true,value:true}).hidden'));
    try { await ignored(); }
    finally { assert(await widget.evaluate('delete document.hidden')); }
    await beforeKey(well+'.querySelector(".model").focus()');
    await ignored('G');
    await beforeKey(edit+'.focus()');
    await ignored('G');
    assert(await page('document.activeElement==='+edit));
    const initialDraft=await page(edit+'.textContent');
    await page(edit+'.textContent=""');
    await ignored('/',{modifiers:0});
    assert.equal(await page(edit+'.textContent'),'/');
    await conn.send('Input.imeSetComposition',{text:'拼',selectionStart:1,selectionEnd:1});
    await ignored('G',{composing:true});
    assert.equal(await page(edit+'.textContent'),'/拼');
    await conn.send('Input.imeSetComposition',{text:'',selectionStart:0,selectionEnd:0});
    await page(edit+'.textContent='+JSON.stringify(initialDraft));
    for (const tag of ['input','textarea','select','textbox','searchbox','combobox','contenteditable','dialog','alertdialog','modal','native']) {
      await page(`(()=>{
        const tag='${tag}',n=document.createElement(tag==='native'?'dialog':['input','textarea','select'].includes(tag)?tag:'div');
        n.id='pt-test-control';
        if (tag==='contenteditable') n.contentEditable='true';
        else if (n.tagName==='DIV' && tag!=='modal') n.setAttribute('role',tag);
        if (['dialog','alertdialog','modal'].includes(tag)) n.setAttribute('aria-modal','true');
        n.tabIndex=0;
        document.body.append(n);
        if (tag==='native') n.show();
        n.focus();
      })()`);
      await ignored('G');
      assert(await page('document.activeElement.id==="pt-test-control"'));
      if (['dialog','alertdialog','modal','native'].includes(tag)) {
        await focusEdit();
        await ignored('G');
        assert(await page('document.activeElement==='+edit));
      }
      await page('document.getElementById("pt-test-control").remove()');
      await widget.pulse();
    }
    ok('host controls, modal overlays, IME, modified, repeated, synthetic, handled and mismatched-focus keys stay with the host');
    const note=app+'.querySelector(".note")';
    await page(note+'.removeAttribute("data-turn-key")');
    await focusModel();
    await ignored('CS');
    await focusEdit();
    await ignored('CS');
    for (const letter of 'GQ') {
      await shortcut(letter);
      assert(await visible(letter==='G'?'.hub-overview':'.hub-quota[aria-pressed=true]'));
      await key('Escape',27);
      await closed();
      assert(await page('document.activeElement==='+edit));
    }
    await widget.pulse();
    for (const selector of ['.entry','#pt-speed'])
      assert.equal(await page(q(selector)+'.getAttribute("aria-keyshortcuts")'),null);
    await page(note+'.setAttribute("data-turn-key","example")');
    await widget.pulse();
    for (const [selector,key] of [['.entry','C'],['#pt-speed','S']]) {
      const chord='Alt+Shift+'+key;
      assert.equal(await page(q(selector)+'.getAttribute("aria-keyshortcuts")'),chord);
      assert((await page(q(selector)+'.getAttribute("aria-description")')).includes(chord));
    }
    const bound=await widget.pulse();
    assert(await widget.update(id,main,hot,bound.epoch));
    // Select backwards across real text nodes. Clear the live browser Range
    // after opening, so a native focus round trip alone cannot pass this test.
    const selectDraft=()=>page(`(()=>{
      const editor=${edit},em=document.createElement('em');
      em.textContent='draft';
      editor.replaceChildren('保留',em);
      editor.focus();
      getSelection().setBaseAndExtent(em.firstChild,4,editor.firstChild,1);
    })()`);
    const restored=async()=>{
      await closed();
      assert.deepEqual(await page(`(()=>{
        const editor=${edit},s=getSelection();
        return [document.activeElement===editor,editor.textContent,s.anchorNode===editor.lastChild.firstChild,
          s.anchorOffset,s.focusNode===editor.firstChild,s.focusOffset,s.toString()];
      })()`),[true,'保留draft',true,4,true,1,'留draf']);
    };
    const destinations={G:'.hub-overview',Q:'.hub-quota[aria-pressed=true]',C:'.pt-ctx-main',S:'.pt-velocity'};
    const openFromEditor=async letter=>{
      await selectDraft();
      await shortcut(letter);
      assert(await visible(destinations[letter]),'opt-in Alt+Shift+'+letter+' from the current main Composer');
      assert(await isFocused('.panel'));
      assert(await page('getSelection().removeAllRanges();!getSelection().rangeCount'));
    };
    for (const letter of 'GQCS') {
      await openFromEditor(letter);
      await key('Escape',27);
      await restored();
      await openFromEditor(letter);
      if (letter==='Q') await click('.hub-dismiss');
      else await shortcut(letter);
      await restored();
    }
    await openFromEditor('C');
    await shortcut('S');
    assert(await visible(destinations.S));
    await click('#pt-speed');
    await restored();
    await openFromEditor('G');
    for (const letter of 'QG') {
      await shortcut(letter);
      assert(await visible(destinations[letter]));
    }
    assert.equal(await page(q('.panel')+'.getAttribute("aria-modal")'),'true');
    for (const modifiers of [0,8,0]) {
      for (const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',{
        type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9,modifiers
      });
      assert(await page(q('.panel')+'.contains('+root+'.activeElement)'));
    }
    await click('.hub-settings');
    const searchBox='.pt-search input';
    await click(searchBox);
    await conn.send('Input.insertText',{text:'快捷键'});
    for (const letter of 'GCQS') {
      // The settings field owns propagation but must keep native editing.
      await shortcut(letter,{handled:false,bubbles:false});
      assert(await isFocused(searchBox));
      assert.equal(await page(q(searchBox)+'.value'),'快捷键');
    }
    await key('Escape',27);
    assert(await isFocused(searchBox));
    assert.equal(await page(q(searchBox)+'.value'),'');
    await key('Escape',27);
    await restored();
    ok('main Composer G/Q/C/S restore backwards selection after toggles, navigation, compact or Hub close, Tab and layered Escape');
    await openFromEditor('G');
    await page(edit+'.lastChild.firstChild.data="other"');
    await key('Escape',27);
    await closed();
    assert.equal(await page(edit+'.textContent'),'保留other');
    assert(await page('!getSelection().toString() && document.activeElement!=='+edit));
    await openFromEditor('S');
    await page(well+'.dataset.aboveComposerConversationId='+JSON.stringify(ids[1]));
    const changed=await widget.pulse();
    assert.equal(changed.id,ids[1]);
    assert(!changed.panelOpen && changed.epoch!==bound.epoch);
    assert(await page('!getSelection().toString() && document.activeElement!=='+edit));
    await page(well+'.dataset.aboveComposerConversationId='+JSON.stringify(id));
    await widget.pulse();
    // A native focus listener can rebind this very editor synchronously,
    // between validating the pin and restoring the selection.
    await openFromEditor('G');
    await page(edit+'.addEventListener("focus",()=>{'+well+'.dataset.aboveComposerConversationId='+
      JSON.stringify(ids[1])+'},{once:true})');
    await key('Escape',27);
    assert.equal((await widget.pulse()).id,ids[1]);
    assert(await page('!getSelection().toString()'));
    await page(well+'.dataset.aboveComposerConversationId='+JSON.stringify(id));
    await widget.pulse();
    await focusModel();
    await shortcut('G');
    await key('Escape',27);
    assert(await page('document.activeElement==='+rail+' && !getSelection().toString()'));
    await openFromEditor('Q');
    const area=well+'.querySelector("textarea")';
    await page(`(()=>{
      const editor=${edit},area=document.createElement('textarea');
      area.value=editor.textContent;
      editor.replaceWith(area);
      window.ptEditor=editor;
    })()`);
    await closed();
    assert(await page('document.activeElement!=='+area+' && !getSelection().toString()'));
    await page(area+'.focus();'+area+'.setSelectionRange(1,5,"backward")');
    await shortcut('G');
    await page(area+'.setSelectionRange(0,0)');
    await key('Escape',27);
    const areaState=()=>page(`(()=>{
      const a=${area};
      return [document.activeElement===a,a.value,a.selectionStart,a.selectionEnd,a.selectionDirection];
    })()`);
    assert.deepEqual(await areaState(),[true,'保留draft',1,5,'backward']);
    await shortcut('G');
    await page(area+'.value="保留other";'+area+'.setSelectionRange(2,4,"forward")');
    await key('Escape',27);
    await closed();
    assert.deepEqual(await areaState(),[false,'保留other',2,4,'forward']);
    await page(area+'.replaceWith(window.ptEditor);delete window.ptEditor;'+edit+'.textContent='+JSON.stringify(initialDraft));
    await widget.pulse();
    ok('textarea selection direction survives close, changed drafts, replacement editors and other threads never receive stale selections');
    await focusEdit();
    for (const letter of 'GC') {
      await page(q('.panel')+'.addEventListener("beforetoggle",e=>e.preventDefault(),{once:true})');
      await ignored(letter);
      assert(await page('document.activeElement==='+edit));
    }
    for (const [selector,letter] of [['.entry','C'],['#pt-speed','S']]) {
      await page(q(selector)+'.disabled=true');
      await ignored(letter);
      await page(q(selector)+'.disabled=false');
      await page(q(selector)+'.style.opacity="0"');
      await ignored(letter);
      await page(q(selector)+'.style.removeProperty("opacity")');
    }
    for (const attribute of ['aria-disabled','aria-readonly']) {
      await page(edit+'.setAttribute("'+attribute+'","true")');
      await ignored();
      await page(edit+'.removeAttribute("'+attribute+'")');
    }
    const composer=well+'.querySelector(".surface")';
    await page(composer+'.removeAttribute("data-codex-composer-root")');
    await ignored();
    await page(composer+'.setAttribute("data-codex-composer-root","")');
    await focusModel();
    await page(well+'.setAttribute("data-chatgpt-composer","")');
    await widget.pulse();
    await ignored();
    await page(well+'.removeAttribute("data-chatgpt-composer")');
    assert(await widget.remove());
    ok('trusted page shortcuts toggle and restore focus, respecting opt-in, consent, features, editors, dialogs and page boundaries');
    const sample={...main,model:'demo-only',thread:{...main.thread,hitPct:72,cached:148320,nonCached:57680},
      last:{...main.last,hitPct:0,cached:0,nonCached:41200},turn:{...main.turn,hitPct:null,cached:null,nonCached:null},
      recentResponses:[{total:18},{total:172},{total:0}]};
    const amounts=()=>page('[".context-summary",".pt-cr-total .pt-cr-pct",".pt-cache-row .pt-cr-pct"]'
      +'.map(s=>'+root+'.querySelector(s)).filter(e=>e && e.checkVisibility()).map(e=>e.textContent)');
    const selected=key=>visible('.ctx-switch [data-scope='+key+'][aria-pressed=true]');
    const mountScopeVariant=variantMount(widget);
    for (const [scope,amount,hit] of [['all','4.20万','0%'],['turn','8.40万','—'],['last','4.20万','0%'],['thread','21.00万','72%']]) {
      const config={...settings,scope,quota:false,currency:'USD',compactAlert:scope!=='last'};
      widget.config={...saved,settings:config};
      await mountScopeVariant();
      const p=await widget.pulse();
      const quoted={...sample,pricing:{scope:'thread',cost:{count:3,priced:3,usd:2},
        contextCosts:{last:{cost:{count:1,priced:1,usd:.12}}}}};
      assert(await widget.update(id,quoted,config,p.epoch));
      await click('.entry');
      assert.equal(await page(q('.ctx-cache-toggle')+'.ariaExpanded'),'false');
      assert(!await visible('.pt-cache-rows'));
      const cacheReadout=await readSnapshot(page,{hit:q('.ctx-cache-toggle strong')+'.textContent',
        title:q('.ctx-cache-base')+'.title',text:q('.ctx-cache-base')+'.textContent'});
      assert.equal(cacheReadout.hit,hit);
      assert.equal(cacheReadout.title,scope==='thread'?'148,320 / 206,000':
        scope==='turn'?'— / 82,400':'0 / 41,200');
      assert.equal(cacheReadout.text,scope==='thread'?'14.83万 / 20.60万':
        scope==='turn'?'— / 8.24万':'0 / 4.12万');
      await click('.ctx-cache-toggle');
      assert(await visible('.pt-cache-rows') && await visible('.ctx-cache-toggle[aria-expanded=true]'));
      assert.deepEqual(await amounts(),['42%',amount,hit]);
      assert(await selected(scope==='all'?'last':scope));
      const threshold=await readSnapshot(page,{left:q('.pt-ctx-mark')+'.style.left',
        text:q('.ctx-limit')+'.innerText',title:q('.pt-ctx-mark')+'.title'});
      assert.equal(threshold.left,config.compactAlert?'85%':settings.warn+'%');
      assert.equal(threshold.text,config.compactAlert?'85% 提醒 · 还差 43,000 Token':settings.warn+'% 预警');
      assert.match(threshold.title,config.compactAlert?/自定义提醒/:/自定义预警/);
      assert.doesNotMatch(threshold.title,/自动压缩/);
      assert.equal(await visible('.ctx-recent'),scope==='thread');
      assert(await visible('.ctx-switch [data-scope=turn]'));
      if (scope==='turn') assert(!await visible('.pt-api-cost'),'missing turn estimate must not use a different scope');
      if (scope==='all') {
        assert.match(await page(q('.pt-api-cost')+'.textContent'),/本次.*\$0\.12/);
        assert.equal(await page(q('.pt-sc-hit')+'.style.width'),'0%');
      }
      await click('.ctx-switch [data-scope=turn]');
      assert(await selected('turn'));
      assert.deepEqual(await amounts(),['42%','8.40万','—']);
      assert(!await visible('.pt-api-cost'));
      quoted.pricing.contextCosts.turn={cost:{count:2,priced:2,usd:.75}};
      assert(await widget.update(id,quoted,config,p.epoch));
      assert.match(await page(q('.pt-api-cost')+'.textContent'),/本轮.*\$0\.75/);
      const {nodes}=await conn.send('Accessibility.getFullAXTree');
      assert(!nodes.some(n=>n.role.value==='table' && n.name?.value==='Token 用量'));
      assert(nodes.some(n=>n.role.value==='group' && n.name?.value==='用量范围'));
      assert.equal(await page(q('.numbers,.pt-usage')),null);
      await click('.ctx-switch [data-scope=thread]');
      assert(await selected('thread'));
      assert.deepEqual(await amounts(),['42%','21.00万','72%']);
      assert.equal(await page(q('.pt-sc-hit')+'.style.width'),'72%');
      assert.match(await page(q('.pt-api-cost')+'.textContent'),/会话.*\$2\.00/);
      assert.equal(await page(q('.pt-cr-total .pt-cr-tok')+'.title'),'4,000 Token');
      assert(await page(q('.ctx-recent [role=group]')+'.getAttribute("aria-label").includes("18、172、0")'));
      assert.match(await page(q('.ctx-recent div button:last-child')+'.title'),/0 Token/);
      assert.match(await page(q('.ctx-recent button:last-child')+'.ariaLabel'),/0 Token/);
      await page(q('.ctx-recent button:last-child')+'.focus()');
      await key('Enter',13);
      assert.equal(await page(q('.ctx-recent span')+'.textContent'),'#3 · 0');
      if(scope==='thread'){
        const at=i=>new Date(Date.UTC(2026,11,12,9,24,i)).toISOString();
        const recentResponses=Array.from({length:13},(_,i)=>({at:at(i),total:500+i,input:400+i,cached:200+i}));
        const contextHistory=recentResponses.map(({at},i)=>({at,capacity:i<9?80000:100000,tokens:30000+1000*i,
          break:({2:'compact',4:'model',6:'gap',8:'basis',9:'capacity'})[i]}));
        const send=async i=>assert(await widget.update(id,{...quoted,contextHistory:contextHistory.slice(i,i+12),
          recentResponses:recentResponses.slice(i,i+12)},config,p.epoch));
        const cursor=async (chart,index)=>{
          const selector=chart+' button:nth-of-type('+index+')';
          assert(await isFocused(selector),'focus '+selector);
          assert(await page(q(selector)+'.tabIndex===0 && '+q(selector)+'.ariaPressed==="true"'));
          assert.equal(await page(root+'.querySelectorAll('+JSON.stringify(chart+' button[tabindex="0"]')+').length'),1);
          return page(q(chart+' span')+'.textContent');
        };
        await send(0);
        await click('.ctx-recent button:nth-of-type(5)');
        const detail=await cursor('.ctx-recent',5);
        assert.match(detail,/\d\d:\d\d:\d\d · 504 Token · 输入 404 · 缓存 204/);
        await send(1);
        assert.equal(await cursor('.ctx-recent',4),detail);
        await key('ArrowLeft',37);
        assert.match(await cursor('.ctx-recent',3),/503 Token/);
        assert(!await visible('.ctx-trend'));
        await click('.pt-ctx-used');
        assert(await visible('.ctx-trend') && await visible('.pt-ctx-used[aria-expanded=true]'));
        const path=await page(q('.ctx-trend path')+'.getAttribute("d")');
        assert.equal(path.match(/M/g).length,6,'a new subpath at each discontinuity');
        assert.equal(path.match(/L/g).length,6);
        await click('.ctx-trend button:nth-of-type(2)');
        assert.match(await cursor('.ctx-trend',2),/压缩/);
        await key('End',35);
        assert.match(await cursor('.ctx-trend',12),/42% · 42,000 \/ 100,000 · 剩余 58,000 · Δ \+1,000/);
        await send(0);
        assert.match(await cursor('.ctx-trend',12),/41%/,'evicted point follows newest');
        await key('Home',36);
        assert.doesNotMatch(await cursor('.ctx-trend',1),/Δ/);
        await key('ArrowRight',39);
        const chosen=await cursor('.ctx-trend',2);
        assert.match(chosen,/Δ \+1,000/);
        await send(1);
        assert.equal((await cursor('.ctx-trend',1)).split(' · Δ')[0],chosen.split(' · Δ')[0]);
        assert.doesNotMatch(await cursor('.ctx-trend',1),/Δ/);
        assert(await page(q('.ctx-trend')+'.scrollWidth<='+q('.ctx-trend')+'.clientWidth+1'));
        await click('.pt-ctx-used');
        assert(!await visible('.ctx-trend') && !await page(q('.ctx-trend')+'.childElementCount'));
        ok('context reports break the line at discontinuities, both history charts retain selection and one tab stop');
      }
      assert(await widget.update(id,{...sample,recentResponses:[{total:18},{total:null}]},config,p.epoch));
      assert(!await visible('.ctx-recent') && !await visible('.pt-api-cost'));
      await click('.ctx-switch [data-scope=last]');
      assert.deepEqual(await amounts(),['42%','4.20万','0%']);
      await click('.ctx-cache-toggle');
      assert(!await visible('.pt-cache-rows') && await visible('.ctx-cache-toggle[aria-expanded=false]'));
      assert.equal(await page(q('.ctx-cache-base')+'.innerText'),'0 / 4.12万');
      assert.equal(await page(q('.ctx-cache-base')+'.title'),'0 / 41,200');
      assert.equal((await widget.pulse()).settings.scope,scope);
      await key('Escape',27);
      assert(await isFocused('.entry'));
      assert(await widget.remove());
    }
    ok('selected usage scope, consistent estimates and totals, missing and zero cache rates, trend gaps and Escape focus');
    const enriched={...sample,context:{...sample.context,delta:8420,quality:'paired'},composition:{user:7000,assistant:9000,results:15000,tools:2000,
      system:3200,skills:500,rules:300,plugins:300,mcp:200,other:1000,agents:1500,reasoning:2000},children:{omitted:0,rows:[
      {name:'layout',model:'demo-one',tokens:48000,capacity:96000,total:98000,state:'completed'},
      {name:'checks',model:'demo-two',effort:'xhigh',tokens:16000,capacity:128000,total:63000,state:'started'}]}};
    widget.config={...saved,settings};
    await widget.mount();
    const before=await widget.pulse();
    assert(!before.contextTicket);
    assert(await widget.update(id,enriched,settings,before.epoch));
    await click('.entry');
    const active=await widget.pulse();
    assert(active.contextTicket>0);
    assert(await visible('.ctx-estimate'));
    const delta='.pt-ctx-hero .context-remaining + .pt-ctx-delta';
    assert(await visible(delta));
    assert.equal(await page(q(delta)+'.textContent'),'较上次 +8,420');
    assert.match(await page(q(delta)+'.title'),/占用/);
    assert(!await visible('.ctx-explain'));
    const usageText=await readSnapshot(page,{
      used:q('.pt-ctx-used')+'.innerText',ratio:q('.pt-ctx-ratio')+'.innerText',
      title:q('.pt-ctx-ratio')+'.title',legend:q('.ctx-legend span')+'.innerText',
      remaining:q('.context-remaining')+'.innerText',label:q('.pt-ctx-bar')+'.ariaLabel',
      history:q('.pt-ctx-history')+'.innerText'
    });
    assert.equal(usageText.used,'42%');
    assert.equal(usageText.ratio,'4.20万 / 10.00万 Token');
    assert(usageText.title.includes('42,000 / 100,000 Token'));
    assert.equal(usageText.legend,'估算 · 占已用量');
    assert.equal(usageText.remaining,'剩余 5.80万');
    assert.match(usageText.label,/上下文窗口，已使用 42%/);
    assert.equal(usageText.history,'用量明细 ›');
    const prev={...enriched.composition,results:7800,assistant:8480,reasoning:1300};
    const change={...enriched,previousComposition:prev};
    const pushContext=patch=>widget.update(id,{...change,...patch},settings,before.epoch);
    assert(await pushContext({}));
    assert.match(await page(q('.ctx-caption')+'.innerText'),/\d\d:\d\d:\d\d/);
    assert(await visible(delta+':enabled'));
    await click(delta);
    assert(await visible('.pt-ctx-rows[data-changes]'));
    assert.equal(await page(q('.ctx-legend strong')+'.textContent'),'本次变化');
    assert.equal(await page(q('.pt-ctx-row[data-seg=tools] .pt-ctx-rpct')+'.textContent'),'+7,200');
    assert.equal(await page(q('.pt-ctx-seg[data-seg=tools]')+'.style.width'),'17.2%');
    assert(await pushContext({compositionUncertain:true}));
    assert(!await visible('.pt-ctx-rows[data-changes]') && await visible(delta+':disabled'));
    assert(await pushContext({contextModel:'old-model',paired:false}));
    assert.match(await page(q('.pt-ctx-main')+'.innerText'),/上次窗口 old-model，等待新模型上报/);
    assert(!await visible('.ctx-limit') && !await visible(delta));
    assert(await pushContext({contextRunning:true,speed:null,context:{...enriched.context,at:new Date(Date.now()-89500).toISOString()}}));
    await delay(1650);
    assert.match(await page(q('.pt-ctx-main')+'.innerText'),/新输入可能尚未计入/);
    assert(await pushContext({contextRunning:false}));
    assert.doesNotMatch(await page(q('.pt-ctx-main')+'.innerText'),/新输入可能尚未计入/);
    assert(await widget.update(id,enriched,settings,before.epoch));
    ok('window differences use comparable source totals, live age is independent of speed and clears on completion');
    await snap('context-delta');
    await click('.ctx-switch [data-scope=thread]');
    await click('.ctx-cache-toggle');
    await click('summary[data-seg=tools]');
    await click('.pt-ctx-history');
    await click('.hub-return');
    assert(await selected('thread') && await visible('.pt-cache-rows'));
    assert(await visible('.ctx-group[data-group=tools][open]') && await isFocused('.pt-ctx-history'));
    await click('.pt-ctx-settings');
    assert(!await visible('.prefs .configure'));
    await key('Escape',27);
    assert(await selected('thread') && await visible('.pt-cache-rows'));
    assert(await visible('.ctx-group[data-group=tools][open]') && await isFocused('.pt-ctx-settings'));
    await click('summary[data-seg=tools]');
    await click('.ctx-cache-toggle');
    await click('.ctx-switch [data-scope=last]');
    ok('returning from session details restores the same composer scope, disclosures and focus');
    await widget.update(id,{...sample,context:{...sample.context,tokens:64200,percent:64.2}},settings,before.epoch);
    assert.equal(await page(q('.context-summary')+'.innerText'),'64.2%');
    assert.equal(await page(q('.pt-ctx-seg[data-seg=used]')+'.style.width'),'64.2%');
    assert.match(await page(q('.pt-ctx-seg[data-seg=used]')+'.title'),/64\.2%$/);
    assert(!await visible('.pt-ctx-rows') && !await page(q('.pt-ctx-rows')+'.children.length'));
    assert.equal(await page(q('.ctx-legend span')+'.innerText'),'暂无可靠的分类明细');
    await widget.update(id,{...sample,composition:{user:42000}},settings,before.epoch);
    assert(await visible('.pt-ctx-rows') && !await visible('.pt-ctx-rpct'));
    await widget.update(id,{...sample,composition:{user:41999,other:1}},settings,before.epoch);
    // Micro-categories keep a focusable legend target without inflating total fill.
    assert(await page(q('.pt-ctx-row[data-seg=other]')+'.offsetHeight>=20'));
    assert.equal(await page(q('.pt-ctx-row[data-seg=other]')+'.tabIndex'),0);
    assert(await page(q('.pt-ctx-seg[data-seg=other]')+'.offsetWidth<=1'));
    assert(await page(q('.pt-ctx-bar')+'.scrollWidth<='+q('.pt-ctx-bar')+'.clientWidth+1'));
    for(const [tokens,capacity,label] of [[4200,828400,'0.5%'],[84999,100000,'<85%'],
      [99999,100000,'<100%'],[100000,100000,'100%'],[100001,100000,'>100%']]){
      const context={...sample.context,tokens,capacity,percent:Math.round(10000*tokens/capacity)/100};
      const composition={user:tokens-400,results:100,system:100,reasoning:100,other:100};
      assert(await widget.update(id,{...sample,context,composition},settings,before.epoch));
      assert.equal(await page(q('.context-summary')+'.textContent'),label);
      assert.equal(await page(q('.context-percent')+'.textContent'),label);
      if(tokens===84999)assert.match(await page(q('.ctx-limit')+'.innerText'),/还差 1 Token$/);
      if(tokens>=99999)assert.match(await page(q('.ctx-limit')+'.innerText'),/已达到$/);
      const [bar,filled]=await page('(()=>{const b='+q('.pt-ctx-bar')+
        ';return [b.clientWidth,[...b.querySelectorAll(".pt-ctx-seg:not([data-seg=free])")].reduce((n,e)=>n+e.getBoundingClientRect().width,0)]})()');
      assert(bar>0 && Math.abs(filled-bar*Math.min(1,tokens/capacity))<=1,JSON.stringify({bar,filled,tokens}));
    }
    for(const [patch,message] of [[{invalidThread:true,thread:null},'会话累计待核实'],
      [{invalidTurn:true,turn:null},'本轮累计待核实'],[{historyPartial:true},'仅覆盖部分历史'],
      [{compositionUncertain:true},'部分来源无法确定'],[{contextConflict:true,paired:false},'上报冲突'],
      [{context:{...enriched.context,basisChanged:true,delta:null}},'推理统计口径变化']]){
      assert(await widget.update(id,{...enriched,...patch},settings,before.epoch));
      assert((await page(q('.pt-ctx-main')+'.innerText')).includes(message),message);
    }
    ok('context fill, exact threshold labels and coverage warnings agree with the source');
    await widget.update(id,sample,settings,before.epoch);
    assert.equal(await page(q('.ctx-legend span')+'.innerText'),'上报 · 占已用量');
    assert.equal(await page(q('.pt-ctx-row[data-seg=input] .pt-ctx-rtok')+'.innerText'),'4.12万');
    assert.equal(await page(q('.pt-ctx-row[data-seg=input] .pt-ctx-rtok')+'.title'),'41,200 Token');
    for(const [n,paired,quality,expected] of [[0,true,'paired','较上次 0'],[-84,true,'paired','较上次 -84'],
      [8420,false,'paired',''],[8420,true,'last-only',''],[null,true,'paired','']]){
      const context={...enriched.context,delta:n,quality};
      assert(await widget.update(id,{...enriched,paired,context},settings,before.epoch));
      assert.equal(await visible(delta),!!expected);
      assert.equal(await page(q(delta)+'.textContent'),expected);
      const status=await page(q('.pt-ctx-main')+'.innerText');
      if(!paired)assert.match(status,/快照 · 待配对.*用量更新于 \d\d:\d\d/);
      else assert.doesNotMatch(status,/快照|待配对/);
      assert.equal(status.includes('最近响应相符，累计值有差异。'),paired && quality==='last-only');
    }
    assert(await widget.update(id,enriched,settings,before.epoch));
    ok('paired context changes display their sign, retain exact zero and hide when the pairing breaks');
    assert.equal(await page(q('.ctx-name')+'.textContent'),'checks');
    assert.equal(await page(q('.ctx-percent')+'.textContent'),'12.5%');
    assert.equal(await page(q('.ctx-model')+'.textContent'),'demo-two');
    assert.equal(await page(q('.pt-ctx-seg[data-seg=free]')+'.style.width'),'58%');
    const agentTab='.pt-ctx-tabs [data-tab=agents]', partsTab='.pt-ctx-tabs [data-tab=parts]';
    const order=()=>page(`[...${root}.querySelectorAll('.pt-ctx-bar [data-seg]')].map(el=>el.dataset.seg)`);
    assert.deepEqual(await order(),['messages','tools','instructions','reasoning','other','free']);
    const compositionColors=await page(`(()=>{
      const root=${root},host=root.host,pop=root.querySelector('.pt-ctx-pop'),probe=document.createElement('span');
      const dark=host.hasAttribute('data-pt-dark'),accent=host.dataset.accent;
      const palettes=[];
      pop.append(probe);
      try {
        for(const night of [false,true])for(const hue of ['blue','violet']){
          host.toggleAttribute('data-pt-dark',night);
          host.dataset.accent=hue;
          const read=el=>{
            for(const motion of el.getAnimations())motion.finish();
            return getComputedStyle(el).backgroundColor;
          };
          const segs=[...pop.querySelectorAll('.pt-ctx-seg')];
          const expected=['cat-1','cat-2','cat-3','data-reasoning','cat-6','seg-free'].map(key=>{
            probe.style.background='var(--'+key+')';
            return read(probe);
          });
          const swatches=segs.slice(0,-1).map(s=>read(pop.querySelector('.pt-ctx-row[data-seg='+s.dataset.seg+'] .pt-ctx-sw')));
          palettes.push({night,hue,expected,segments:segs.map(read),swatches});
        }
        return palettes;
      } finally {
        probe.remove();
        host.toggleAttribute('data-pt-dark',dark);
        if(accent==null)delete host.dataset.accent;else host.dataset.accent=accent;
      }
    })()`);
    for(const {night,hue,expected,segments,swatches} of compositionColors){
      assert.equal(new Set(segments).size,6);
      assert.deepEqual(segments,expected,'context palette '+night+' '+hue);
      assert.deepEqual(swatches,segments.slice(0,-1));
    }
    try {
      await conn.send('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'active'}]});
      const system=await page(`(()=>{
        const style=s=>getComputedStyle(${root}.querySelector(s));
        const color=s=>style(s).backgroundColor;
        return {used:color('.pt-ctx-seg'),unused:color('.pt-ctx-seg[data-seg=free]'),
          marker:color('.pt-ctx-mark'),outline:style('.pt-ctx-mark').outlineStyle,
          line:style('.pt-ctx-seg + .pt-ctx-seg').boxShadow,
          hit:color('.pt-sc-hit'),fresh:color('.pt-sc-new'),ring:style('.ring').backgroundImage};
      })()`);
      assert.notEqual(system.used,system.unused);
      assert.notEqual(system.marker,system.unused);
      assert.equal(system.outline,'solid');
      assert.match(system.line,/inset/);
      assert.notEqual(system.hit,system.fresh);
      assert.match(system.ring,/conic-gradient/);
    } finally { await conn.send('Emulation.setEmulatedMedia',{features:[]}); }
    assert.equal(await page(q('.pt-ctx-seg[data-seg=messages]')+'.style.width'),'17.5%');
    assert.equal(await page(q('.pt-ctx-rows .pt-ctx-rpct')+'.textContent'),'41.7%');
    assert.equal(await page(q('.ctx-share')),null,'show the capacity bar once, keep occupied shares as numbers');
    const rankedRows=()=>page(`[...${root}.querySelectorAll('.pt-ctx-rows > .pt-ctx-row,.ctx-group > summary')].map(row=>
      [row.dataset.seg,row.querySelector('.pt-ctx-rtok').title,row.querySelector('.pt-ctx-rpct').innerText])`);
    assert.deepEqual(await rankedRows(),[
      ['messages','17,500 Token','41.7%'],['tools','17,200 Token','41%'],['instructions','4,300 Token','10.2%'],
      ['reasoning','2,000 Token','4.8%'],['other','1,000 Token','2.4%']
    ]);
    assert.match(await page(q('.pt-ctx-seg[data-seg=tools]')+'.title'),/工具返回.*15,000[\s\S]*MCP.*200/);
    assert(!await visible('.pt-ctx-rows [data-seg=free]') && !await visible('.pt-ctx-action'));
    assert(!await visible('.ctx-agents') && await visible(agentTab+'[data-running]'));
    const inspectButton=selector=>page(`(()=>{
      const b=${q(selector)}, css=getComputedStyle(b);
      return [css.color,css.backgroundColor];
    })()`);
    const hoverButton=async selector=>{
      const point=await page(`(()=>{
        const b=${q(selector)};
        b.scrollIntoView({block:'center',behavior:'instant'});
        const r=b.getBoundingClientRect();
        return {x:r.left+r.width/2,y:r.top+r.height/2};
      })()`);
      await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
      assert(await page(q(selector)+'.matches(":hover")'),selector);
    };
    const linked=async key=>{
      assert(await visible('.pt-ctx-seg.ctx-lit[data-seg='+key+']'));
      assert(await visible('.pt-ctx-row.ctx-lit[data-seg='+key+']'));
      assert.equal(await page(q('.ctx-lit:not([data-seg='+key+'])')),null);
    };
    await hoverButton('summary[data-seg=tools] .pt-ctx-rpct');
    await linked('tools');
    await hoverButton('.pt-ctx-seg[data-seg=messages]');
    await linked('messages');
    await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
    await page(q('summary[data-seg=instructions]')+'.focus()');
    await key('Home',36);
    assert(await isFocused('summary[data-seg=messages]'));
    await key('ArrowDown',40);
    assert(await isFocused('summary[data-seg=tools]'));
    await key('ArrowRight',39);
    assert(await visible('.ctx-group[data-group=tools][open] > div'));
    await linked('tools');
    await key('ArrowLeft',37);
    assert(!await visible('.ctx-group[data-group=tools] > div'));
    await key('End',35);
    assert(await isFocused('.pt-ctx-row[data-seg=other]'));
    await key('ArrowUp',38);
    await key('ArrowUp',38);
    assert(await isFocused('summary[data-seg=instructions]'));
    await key('Tab',9);
    assert(await isFocused('.pt-ctx-row[data-seg=reasoning]'));
    await linked('reasoning');
    assert(await widget.update(id,{...enriched,composition:{...enriched.composition,reasoning:1200,other:1800}},settings,before.epoch));
    assert.deepEqual((await rankedRows()).slice(-2),[['other','1,800 Token','4.3%'],['reasoning','1,200 Token','2.9%']]);
    assert(await isFocused('.pt-ctx-row[data-seg=reasoning]'));
    await linked('reasoning');
    assert(await widget.update(id,enriched,settings,before.epoch));
    ok('one context bar links to ranked numbers by pointer and keyboard, preserving focus after reordering');
    const steadySelection=async selected=>{
      const initial=await inspectButton(selected);
      await hoverButton(selected);
      assert.deepEqual(await inspectButton(selected),initial,selected+' must retain selection on hover');
    };
    await steadySelection('.ctx-switch [aria-pressed=true]');
    await page(q(agentTab)+'.focus()');
    assert(await isFocused(agentTab) && await visible('.pt-ctx-main'));
    await key('Enter',13);
    assert(await isFocused(agentTab) && await visible(agentTab+'[aria-selected=true]'));
    await steadySelection(agentTab);
    assert(await visible('.ctx-agents') && !await visible('.pt-step-cache'));
    assert.equal(await page(q('.ctx-child .ctx-state')+'.innerText'),'运行中');
    assert.equal(await page(q('.ctx-running')+'.innerText'),'1 个运行中');
    assert.equal(await page(q('.ctx-effort')+'.innerText'),'xhigh');
    const childLayout=kind=>page(`(()=>{
      const line=${q(kind+'.ctx-child .ctx-line')};
      return [getComputedStyle(line,'::after').content,
        line.getBoundingClientRect().right-line.querySelector('.ctx-percent').getBoundingClientRect().right];
    })()`);
    assert.deepEqual(await childLayout('article'),['none',0],'static rows have no reserved arrow column');
    assert(await page(q('.ctx-list')+'.scrollWidth<='+q('.ctx-list')+'.clientWidth+1'));
    assert.equal(await page('getComputedStyle('+q('.ctx-list')+').maxHeight'),'none');
    await key('ArrowLeft',37);
    assert(await isFocused(partsTab) && await visible('.ctx-agents'));
    assert(await page(q(partsTab)+'.tabIndex===0 && '+q(agentTab)+'.tabIndex===-1'));
    await widget.update(id,enriched,settings,before.epoch);
    assert(await isFocused(partsTab) && await visible(agentTab+'[aria-selected=true]'));
    await key('Enter',13);
    assert(await isFocused('.pt-ctx-main') && await visible('.pt-ctx-viz'));
    assert(!await visible(partsTab) && await visible('.pt-ctx-tabs[role=group]'));
    await page(q(agentTab)+'.focus()');
    const pair={at:'2026-12-12T12:00:00Z',prevHitPct:90,hitPct:36,prevCached:9000,cached:9000,nonCached:16000,intervalMs:30000};
    const detailed={...enriched,cacheGrowth:pair,cacheDrop:null,children:{omitted:0,rows:[
      {...enriched.children.rows[0],slot:1,partial:false,responses:5,toolCalls:0},
      {...enriched.children.rows[1],slot:2,partial:false,responses:8,toolCalls:null,observedToolCalls:12}
    ]}};
    const update=patch=>widget.update(id,{...detailed,...patch},settings,before.epoch);
    const badgeText=()=>page(q('.pt-cache-badge')+'.textContent');
    assert(await update({}));
    assert.match(await badgeText(),/^输入增加，复用量持平/);
    assert(await visible('.pt-cache-badge[data-neutral="true"]'));
    await key('End',35);
    await key('Enter',13);
    assert(await visible('.ctx-agents'));
    assert(!await visible('.ctx-calls'));
    const [arrow,reserved]=await childLayout('details');
    assert(arrow!=='none' && reserved>=14,'expandable rows keep the disclosure indicator');
    await click('.ctx-summary');
    assert(await visible('.ctx-calls'));
    assert.match(await page(q('.ctx-calls')+'.innerText'),/响应 8 次[\s\S]*工具调用 至少 12 次/);
    const untouched='.ctx-child[data-slot="2"]';
    await page(q(untouched)+'.dataset.sentinel="stable"');
    await page(q(untouched+' summary')+'.focus()');
    await update({children:{omitted:0,rows:[{...detailed.children.rows[0],total:110000},detailed.children.rows[1]]}});
    assert(await visible(untouched+'[data-sentinel="stable"][open]'));
    assert(await isFocused(untouched+' summary'));
    const moved={omitted:0,rows:detailed.children.rows.map(row=>({...row,state:'completed'}))};
    assert(await update({children:moved,cacheGrowth:null,cacheDrop:{...pair,hitPct:10,cached:1000,nonCached:9000}}));
    assert(!await visible(agentTab+'[data-running]'));
    assert(await visible('.ctx-child[data-slot="2"][open] .ctx-calls'));
    assert(!await visible('.ctx-child[data-slot="1"] .ctx-calls'));
    await click('.ctx-summary');
    assert.match(await page(q('.ctx-calls')+'.innerText'),/工具调用 0 次/);
    await click(partsTab);
    assert.match(await badgeText(),/缓存复用量骤降.*90% → 10%/);
    assert(await visible('.pt-cache-badge[data-neutral="false"]'));
    assert.match(await badgeText(),/命中率 90% → 10%/);
    assert.doesNotMatch(await badgeText(),/可检查|换任务时/);
    await click('.pt-cache-badge .pt-info');
    assert.match(await page(q('.pt-cache-change')+'.innerText'),/9,000 → 1,000 Token[\s\S]*可检查模型切换[\s\S]*对话消息/);
    await key('Escape',27);
    assert(await isFocused('.pt-cache-badge .pt-info') && !await visible('.pt-cache-change'));
    await click('.ctx-switch [data-scope=thread]');
    assert(!await visible('.pt-cache-badge'));
    await click('.ctx-switch [data-scope=last]');
    assert(await update({cacheGrowth:null,cacheDrop:{...pair,hitPct:0,cached:0,nonCached:10000}}));
    assert.match(await badgeText(),/本次未命中缓存.*→ 0%/);
    for(const dark of [false,true]){
      await page(well+'.style.color="'+(dark?'#ededed':'#23252b')+'"');
      for (const [tokens,percent,level,day,night] of [
        [69999,70,'','#087c6d','#34d399'],[70000,70,'warn','#a66504','#fbbf24'],
        [89999,90,'warn','#a66504','#fbbf24'],[90000,90,'critical','#c4483e','#fb7185']
      ]) {
        assert(await update({context:{...main.context,tokens,capacity:100000,percent}}));
        assert.equal(await page(q('.pt-ctx-hero')+'.dataset.level'),level);
        assert.equal(await page('getComputedStyle('+q('.ring')+').getPropertyValue("--tone").trim()'),dark?night:day);
        assert.equal(await page(root+'.host.hasAttribute("data-pt-warn")'),tokens>=70000);
      }
    }
    await page(well+'.style.color="#23252b"');
    await widget.pulse();
    assert.equal(await page('getComputedStyle('+q('.ring')+').getPropertyValue("--tone").trim()'),'#c4483e');
    await page(well+'.style.color='+JSON.stringify(resetColor));
    ok('ring and context panel compare exact occupancy at both rounding boundaries and follow theme changes without new samples');
    const high={...main.context,capacity:48000,percent:87.5};
    assert(await update({context:high}));
    assert.match(await page(q('.pt-ctx-action')+'.innerText'),/对话消息.*41\.7%/);
    assert.equal(await page(root+'.querySelectorAll(".pt-ctx-pop .pt-copy-compact").length'),1);
    assert(await visible('.pt-ctx-foot .pt-copy-compact[data-high]'));
    await click(agentTab);
    assert(await visible('.pt-ctx-foot .pt-copy-compact[data-high]'));
    await click(partsTab);
    // Stub only this disposable isolated world's Clipboard API. Do not issue
    // editor input, touch the system clipboard or initiate a model request.
    const editor=app+'.querySelector("[contenteditable=true]")';
    const old=await page(editor+'.textContent');
    assert(await widget.evaluate(`(()=>{
      globalThis.ptCopy=[];
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
        writeText:async text=>{if(ptCopy.length)throw Error();ptCopy.push(text);}
      }});
      return Object.hasOwn(navigator,'clipboard');
    })()`));
    try {
      await page(editor+'.textContent="保留我的草稿"');
      const secondary='.pt-ctx-foot .pt-copy-compact-quiet';
      assert(await visible(secondary+'[data-high]'));
      assert(await update({context:main.context}));
      assert(await visible(secondary+' svg'));
      assert(await visible(secondary+' .pt-command-copy') && !await visible(secondary+' .pt-command-check'));
      assert.match(await page(q(secondary)+'.title'),/不会发送或替换草稿/);
      assert.match(await page(q(secondary)+'.ariaDescription'),/只复制命令，不会发送或替换草稿/);
      await page(q(secondary)+'.click()');
      assert.equal(await widget.evaluate('ptCopy.length'),0);
      // The timeline disappears during a trusted click, before the next layout pass.
      await page(`(()=>{
        const button=${q(secondary)},turn=${note},display=turn.style.display;
        button.addEventListener('click',()=>{turn.style.display='none'},{capture:true,once:true});
        button.addEventListener('click',()=>{turn.style.display=display},{once:true});
      })()`);
      await click(secondary);
      assert.equal(await widget.evaluate('ptCopy.length'),0,'stale composer must not write');
      await widget.evaluate(`(()=>{globalThis.restoreWrite=navigator.clipboard.writeText;
        navigator.clipboard.writeText=text=>new Promise(resolve=>{ptCopy.push(text);globalThis.finishCopy=resolve})})()`);
      await click(secondary);
      await click(secondary);
      assert.deepEqual(await widget.evaluate('ptCopy'),['/compact']);
      await widget.evaluate('finishCopy(),navigator.clipboard.writeText=restoreWrite,ptCopy=[],delete globalThis.finishCopy,delete globalThis.restoreWrite');
      assert(await visible(secondary+'[data-copied=true]'));
      assert(await visible(secondary+' .pt-command-check') && !await visible(secondary+' .pt-command-copy'));
      assert.equal(await page(q(secondary)+'.innerText'),'已复制');
      const copied=async selector=>{
        await hoverButton(selector);
        const [text,background]=await inspectButton(selector);
        assert.deepEqual([text,background],await page(`(()=>{
          const probe=document.createElement('span');
          probe.style.cssText='color:var(--ok);background:var(--ok-bg)';
          ${q('.pt-ctx-pop')}.append(probe);
          const css=getComputedStyle(probe),pair=[css.color,css.backgroundColor];
          probe.remove();
          return pair;
        })()`));
        const luminance=color=>color.match(/\d+/g).map(n=>n/255)
          .map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
          .reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
        const a=luminance(text),b=luminance(background);
        assert((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,selector+' success contrast');
      };
      await copied(secondary);
      await delay(1900);
      assert.equal(await page(q(secondary)+'.innerText'),'复制 /compact');
      assert(!await visible(secondary+'[data-copied]'));
      assert(await update({context:high}));
      await page(q('.pt-copy-compact')+'.click()');
      assert.equal(await widget.evaluate('ptCopy.length'),0);
      await click('.pt-copy-compact');
      assert.deepEqual(await widget.evaluate('ptCopy'),['/compact']);
      assert.equal(await page(q('.pt-ctx-foot .pt-copy-compact span')+'.innerText'),'已复制');
      assert(await visible('.pt-copy-compact[data-copied=true]'));
      await copied('.pt-copy-compact');
      await delay(1900);
      assert.equal(await page(q('.pt-copy-compact')+'.innerText'),'复制 /compact');
      assert(!await visible('.pt-copy-compact[data-copied]'));
      await click('.pt-copy-compact');
      assert.equal(await page(q('.pt-ctx-foot .pt-copy-compact span')+'.innerText'),'无法访问剪贴板');
      assert.equal(await page(editor+'.textContent'),'保留我的草稿');
      await widget.evaluate('ptCopy=[]');
      assert(await update({context:{...main.context,quality:'last-only'},
        thread:{input:100000,cached:1,output:4000,nonCached:99999,total:104000,hitPct:0}}));
      await click('.pt-ctx-foot .pt-copy-btn');
      assert.match(await widget.evaluate('ptCopy[0]'),/上报 \d\d:\d\d.*累计值有差异.*会话缓存命中 <0\.1%/);
      assert(await update({context:high}));
    } finally {
      await widget.evaluate('delete navigator.clipboard,delete globalThis.ptCopy');
      await page(editor+'.textContent='+JSON.stringify(old));
    }
    ok('compact copies a fixed command on a trusted click only, preserves drafts and handles clipboard denial');
    assert(await visible('.pt-cache-badge[data-quiet]') && await visible('.pt-ctx-action'));
    assert.match(await badgeText(),/^命中率 90% → 36%/);
    assert.equal(await page('getComputedStyle('+q('.pt-cache-badge')+').backgroundColor'),'rgba(0, 0, 0, 0)');
    assert(await update({context:high,cacheGrowth:null,cacheDrop:{...pair,hitPct:10,cached:1000},modelCache:sampleLog(id).view().modelCache}));
    assert(await visible('.pt-ctx-action') && await visible('.pt-cache-compare'));
    assert.match(await badgeText(),/^命中率 90% → 10%/);
    await click('.pt-cache-badge .pt-info');
    assert.match(await page(q('.pt-cache-change')+'.innerText'),/缓存复用量骤降/);
    await key('Escape',27);
    assert(await update({paired:false,context:high,cacheGrowth:null,cacheDrop:{...pair,hitPct:10,cached:1000}}));
    assert(!await visible('.pt-ctx-action') && await visible('.pt-cache-badge'));
    assert(!await visible('.pt-copy-compact-quiet'));
    assert.doesNotMatch(await badgeText(),/对话消息/);
    assert(await update({context:{...high,capacity:40000,percent:105}}));
    assert(await visible('.pt-ctx-hero[data-level=critical]'));
    assert.equal(await page(q('.context-summary')+'.textContent'),'105%');
    assert.equal(await page(q('.context-remaining')+'.textContent'),'已超窗口上限');
    assert(!await visible('.pt-ctx-seg[data-seg=free]'));
    assert(await update({last:{input:100000,cached:1,nonCached:99999,hitPct:0,output:50,total:100050}}));
    assert.equal(await page(q('.ctx-cache-toggle strong')+'.innerText'),'<0.1%');
    await click('.ctx-cache-toggle');
    assert.equal((await amounts())[2],'<0.1%');
    const checkpoint={count:1,events:[{at:main.asOf,after:null,reason:'waiting'}]};
    assert(await update({context:null,compaction:checkpoint,paired:false}));
    assert(await visible('.ctx-pending') && !await visible('.pt-step-cache'));
    assert(await update({context:null,compaction:checkpoint,paired:false,asOf:new Date(Date.parse(main.asOf)+1000).toISOString()}));
    assert(await visible('.ctx-pending') && await visible('.pt-step-cache'));
    for (const field of ['.context-summary','.context-remaining','.pt-ctx-ratio','.pt-ctx-delta'])
      assert.equal(await page(q(field)+'.title'),'');
    assert.equal(await page(q('.pt-ctx-bar')+'.getAttribute("aria-label")'),null);
    assert(await widget.update(id,enriched,settings,before.epoch));
    assert(!await visible('.pt-cache-badge') && !await visible('.ctx-summary'));
    ok('cache dilution, reduced reads and zero are distinct, child details stay on the correct row and distinguish exact zero from a lower bound');
    await click('.ctx-estimate');
    assert(await visible('.ctx-explain'));
    assert.match(await page(q('.ctx-explain')+'.innerText'),/缓存复用不会释放上下文/);
    await click('summary[data-seg=messages]');
    assert(await visible('.ctx-group > div'));
    await page(q('summary[data-seg=messages]')+'.focus()');
    await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
    assert(await page(q('.pt-ctx-seg[data-seg=messages]')+'.classList.contains("ctx-lit")'));
    const revised={...enriched,composition:{...enriched.composition,user:7100,assistant:8900}};
    assert(await widget.update(id,revised,settings,before.epoch));
    assert(await visible('.ctx-group > div') && await isFocused('summary[data-seg=messages]'));
    await key('Escape',27);
    assert(await isFocused('.ctx-estimate') && !await visible('.ctx-explain'));
    assert((await widget.pulse()).contextTicket);
    await key('Escape',27);
    assert(!(await widget.pulse()).contextTicket);
    await click('.entry');
    assert(await widget.update(id,{...enriched,childTicket:active.contextTicket},settings,before.epoch));
    assert(!await visible('.ctx-agents') && !await visible(agentTab));
    const childTicket=(await widget.pulse()).contextTicket;
    await update({childTicket,children:{rows:[],pending:true}});
    await click(agentTab);
    const noDetails=async()=>assert(!await visible('.pt-agent-details') && !await visible('.pt-ctx-history'));
    assert(await visible('.ctx-agent-loading'));
    await noDetails();
    await update({childTicket,children:{rows:[],omitted:0}});
    assert.match(await page(q('.ctx-agent-note')+'.innerText'),/尚无直接子智能体/);
    await noDetails();
    await update({childTicket,children:{rows:Array.from({length:12},(_,i)=>({...detailed.children.rows[i%2],
      name:'code-reviewer.'+i,slot:i+1,state:['failed','started','aborted','completed'][i%4]})),omitted:1}});
    assert.equal(await page(q('.ctx-list')+'.clientHeight==='+q('.ctx-list')+'.scrollHeight'),true);
    assert.match(await page(q('.ctx-list')+'.innerText'),/失败[\s\S]*已中断[\s\S]*已完成/);
    assert.match(await page(q('.ctx-agents-head')+'.innerText'),/直接子智能体/);
    assert.equal(await page(q('.ctx-omitted')+'.innerText'),'未显示 1 个');
    assert.equal(await page(q('.pt-agent-details')+'.innerText'),'子智能体明细 ›');
    assert(!await visible('.pt-ctx-history'));
    assert.equal(await page(root+'.querySelectorAll(".ctx-agents .pt-agent-details").length'),1);
    assert(!await visible('.ctx-agent-note'));
    await click('.ctx-agents-head .pt-info');
    assert.match(await page(q('.ctx-agents .pt-info-note')+'.innerText'),/最多检查 12 个.*运行中优先.*无法核实/);
    await key('Escape',27);
    assert(await isFocused('.ctx-agents-head .pt-info'));
    await click('.pt-agent-details');
    const details=await widget.pulse();
    assert(details.statsQuery && !details.contextTicket);
    await key('Escape',27);
    assert(await widget.remove());
    ok('window categories, child denominators, focus and expanded groups survive data changes, stale child tickets are rejected');
    for (const history of [false,true]) {
      const locked={...settings,includeAgents:!history};
      widget.config={...saved,privacy:{...saved.privacy,history,retention:'memory'},settings:locked};
      await widget.mount();
      const {epoch}=await widget.pulse();
      assert(await widget.update(id,{...enriched,childCount:2},settings,epoch));
      await click('.entry');
      await click(agentTab);
      assert.equal((await widget.pulse()).contextTicket,0);
      assert(!await visible('.ctx-child'));
      await noDetails();
      await click('.ctx-agents .pt-agent-permission');
      assert(await visible('[data-module='+(history?'common':'privacy')+'][aria-pressed=true]'));
      if (!history) {
        await click('[data-module=common]');
        assert.deepEqual(await page('[...'+root+'.querySelectorAll(".option [aria-description]")].filter(b=>b.disabled&&b.ariaDescription.includes("跨会话读取权限")).map(b=>b.name).sort()'),
          ['agentLive','includeAgents','quotaHistory','sidebar']);
        assert.equal(await page(root+'.querySelectorAll(".pt-permission-group .pt-agent-permission").length'),1);
        await click('.pt-permission-group .pt-agent-permission');
        assert(await visible('.dg-privacy'));
      }
      assert.equal((await widget.pulse()).privacy,null);
      assert(await widget.remove());
    }
    ok('disabled inclusion and revoked history suppress counts, rows and tickets and link to the corresponding setting');
    const restricted={...settings,usage:false,quota:false};
    widget.config={...saved,settings:restricted};
    await widget.mount();
    const p=await widget.pulse();
    await click('.entry');
    assert(await page(q('.pt-empty')+'.checkVisibility()'));
    assert.equal(await page(q('.pt-ctx-main .pt-empty strong')+'.innerText'),'等待上下文上报');
    assert.equal(await page(q('.pt-ctx-main .pt-empty span')+'.innerText'),'收到数据后自动更新。');
    assert(!await visible('.pt-copy-compact') && !await visible('.pt-copy-compact-quiet'));
    assert(await widget.update(id,sample,restricted,p.epoch));
    assert(!await visible('.pt-ctx-main .pt-empty'));
    assert.deepEqual(await amounts(),['42%']);
    assert(!await visible('.pt-step-cache'));
    const compact='.pt-copy-compact-quiet';
    assert(await widget.evaluate(`(()=>{
      globalThis.ptCommands=[];
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:text=>new Promise(resolve=>{
        ptCommands.push(text);
        if (ptCommands.length===1) globalThis.finishFirst=resolve;
        else throw Error('DENIED');
      })}});
      return Object.hasOwn(navigator,'clipboard');
    })()`));
    await click(compact);
    assert.deepEqual(await widget.evaluate('ptCommands'),['/compact']);
    await page(well+'.dataset.aboveComposerConversationId='+JSON.stringify(ids[1]));
    const switched=await widget.pulse();
    assert.equal(switched.id,ids[1]);
    assert.equal(await page(q('.pt-meta')+'.title'),'');
    assert(!await widget.update(id,sample,restricted,p.epoch));
    await click('.entry');
    assert.deepEqual(await amounts(),[]);
    assert(!await page(q('.content')+'.innerText.includes("demo-only")'));
    assert(await widget.update(ids[1],sample,restricted,switched.epoch));
    await click(compact);
    assert.deepEqual(await widget.evaluate('ptCommands'),['/compact','/compact']);
    assert.equal(await page(q(compact)+'.innerText'),'无法访问剪贴板');
    await widget.evaluate('finishFirst(),delete globalThis.finishFirst,delete globalThis.ptCommands,delete navigator.clipboard');
    assert.equal(await page(q(compact)+'.innerText'),'无法访问剪贴板','the old success must not replace this thread’s error');
    assert(!await visible(compact+'[data-copied]'));
    await page(well+'.dataset.aboveComposerConversationId='+JSON.stringify(id));
    await widget.pulse();
    ok('design disabled usage, waiting state and no stale card values or metadata after changing sessions');
    assert(await widget.remove());
    const off={...restricted,context:false,speed:false,compaction:false,modelCache:false,localStats:false,sidebar:false};
    const usageOnly={...off,usage:true};
    widget.config={...saved,settings:usageOnly};
    await widget.mount();
    const usageEpoch=(await widget.pulse()).epoch;
    assert(await widget.update(id,{model:'pending'},usageOnly,usageEpoch));
    await click('.entry');
    assert.match(await page(q('.pt-ctx-main .pt-empty')+'.innerText'),/等待用量数据\s*收到数据后自动更新。/);
    assert(!await visible('.pt-step-cache') && !await visible('.pt-copy-compact-quiet'));
    assert(await widget.update(id,sample,usageOnly,usageEpoch));
    assert(!await visible('.pt-ctx-main .pt-empty') && await visible('.pt-step-cache'));
    assert(!await visible('.pt-ctx-viz') && !await visible('.pt-copy-compact-quiet'));
    assert(await widget.remove());
    ok('a metadata-only snapshot waits for usage, then shows real totals without enabling context');
    for (const [key,target] of [['quota','.limit'],['speed','.pt-velocity'],['compaction','.pt-compression'],
      ['modelCache','.model-cache-details'],['localStats','.pt-summary']]) {
      const only={...off,[key]:true};
      widget.config={...saved,settings:only};
      await widget.mount();
      const p=await widget.pulse();
      assert(await widget.update(id,{...data,windows},only,p.epoch));
      await click(key==='speed'?'#pt-speed':'.entry');
      assert(await visible(target),key+' only');
      assert(!await visible('.detail-nav'));
      assert.equal(await page(q('#pt-quota')),null);
      assert.equal(await visible('.model-cache-details'),key==='modelCache');
      assert.equal(await visible('.pt-summary'),key==='localStats');
      assert.equal(await visible('.limit'),key==='quota');
      if(key==='quota') {
        assert.equal(await page(q('.limit .meter div')+'.style.width'),'70%');
        assert.doesNotMatch(await page(q('.limits')+'.innerText'),/主窗口|次窗口|已用趋势|test/);
        assert(await visible('.pt-quota-detail'));
        await page(q('.pt-quota-detail')+'.focus()');
        assert(await widget.update(id,{...data,windows},only,p.epoch));
        assert(await isFocused('.pt-quota-detail'));
        await page(q('.pt-quota-detail')+'.click()');
        assert.equal((await widget.pulse()).quotaRequest,null);
        await snap('quota-popover');
        await click('.pt-quota-detail');
        assert(await visible('.pt-qd-analytics'));
      }
      await click.settings();
      assert(await visible('[name=enabled]'));
      assert(await widget.remove());
    }
    ok('design single quota without icon, speed, compression, model or statistics opens directly without navigation');
    for (const sidebar of [true,false]) {
      widget.config={...saved,settings:{...off,sidebar}};
      await widget.mount();
      await click('.entry');
      assert.match(await page(q('.pt-empty')+'.innerText'),/上下文与用量已关闭\s*在功能设置中开启上下文或用量/);
      assert.deepEqual(await amounts(),[]);
      await click.settings();
      assert(await page(q('[name=context]')+'.checkVisibility()'));
      assert.equal((await widget.pulse()).settings.sidebar,sidebar);
      assert(await widget.remove());
    }
    ok('design sidebar-only and all panel modules off keep a visible path to settings without turning on a reader');
  } finally {
    await widget.remove();
    widget.config=saved;
    await page(well+'.removeAttribute("style")');
    await page(app+'.style.removeProperty("--rail")');
    await page(side+'.style.removeProperty("visibility")');
    await resize(1140,960);
  }
}
