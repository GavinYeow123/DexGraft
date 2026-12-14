import assert from 'node:assert/strict';
import {sampleLog} from './insights-layout.mjs';

// Only the synthetic layout fixture in the browser suite's verified test process.
const pages={
  overview:'.pt-ctx-pop',speed:'.pt-velocity',stats:'.pt-summary',quota:'.limit,.pt-qd-card'
};
const settingsPages={
  common:'[name=enabled]',display:'[name=ringSize]',alerts:'[name=compactAt]',config:'.transfer textarea',updates:'.pt-release-versions'
};

function panelState(root,button,section) {
  const box=root.querySelector('.panel'), style=getComputedStyle(box);
  const visible=sel=>!!root.querySelector(sel)?.checkVisibility({visibilityProperty:true});
  const nav=button?root.querySelector(button)?.parentElement:null;
  const captions=box.querySelectorAll('.hint,.pt-small,.mc-note,.compaction-explanation,'+
    '.numbers span,.detail-nav button,.categories button,.option > span,.save-state');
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

export async function checkPanelDesign({widget,conn,page,click,ok,resize,root,q,ids,app,measure,checkRows,main}) {
  const saved=widget.config, id=ids[0];
  const controlHits=()=>page(`[...${app}.querySelectorAll('.controls button')].map(b=>{
    const r=b.getBoundingClientRect();
    return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  })`);
  const key=async (key,code)=>{
    for (const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
      {type,key,code:key,windowsVirtualKeyCode:code,...(type==='keyDown' && key==='Enter'?{text:'\r'}:{})});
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
    await type('热重载');
    assert.deepEqual(await modules(),['config']);
    assert(await visible('.pt-reload'));
    await type('任务中心');
    assert.deepEqual(await modules(),[]);
    await type('备用入口');
    assert(await visible('[name=position]'));
    await type('xyzxyz');
    assert(await page(q('.pt-no-results')+'?.checkVisibility()'));
    assert.deepEqual(await modules(),[]);
    await type('');
    assert.deepEqual(await modules(),all);
    assert(!await page(q('.pt-no-results')+'?.checkVisibility()'));
    assert(await page(q('[data-module="display"]')+'.getAttribute("aria-pressed")==="true"'));
  };
  const well=app+'.querySelector(".well")', side=app+'.querySelector("aside")';
  const settings={...saved.settings,quota:true,quotaIcon:true,sidebar:true};
  const data=sampleLog(id,{modelCache:true,compaction:true}).view({grain:'day',from:'',to:'',model:'',effort:'',project:''});
  const windows=[{id:'codex',plan:'test',at:main.asOf,windows:[{
    name:'primary',minutes:300,usedPct:30,remainingPct:70,
    history:[5,14,23,30],resetsAt:new Date(Date.now()+3600000).toISOString()
  }]}];
  let darkColors;
  try {
    widget.config={...saved,settings};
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
      await widget.mount();
      const start=await widget.pulse();
      assert.equal(start.id,id);
      assert(await widget.update(id,{...data,context:main.context,paired:true,windows},settings,start.epoch));
      await click('.entry');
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
          if (await visible('#pt-quota')) {
            await click('.hub-dismiss');
            await click('#pt-quota');
          } else await click('.hub-quota');
          return;
        }
        if (tab==='stats') {
          await click.openHub();
          assert(await visible('.hub-overview'));
          const first=await widget.pulse();
          assert.equal(first.overview.scope,'device');
          const at='2026-12-13T12:00:00+08:00';
          const sample={at,files:1,skipped:0,limited:false,rows:[
            {day:'2026-12-12',hour:19,model:'alpha',effort:'high',count:2,input:400,cached:360,base:400,output:20,total:420},
            {day:'2026-12-13',hour:10,model:'beta',effort:'low',count:1,input:100,cached:40,base:100,output:10,total:110}
          ]};
          const send=()=>widget.overview(first.overview.ticket,sample,first.epoch);
          assert(await send());
          await check('.hub-home','.hub-grid');
          const cards=()=>page('[...'+root+'.querySelectorAll(".hub-number")].map(n=>n.textContent)');
          assert.deepEqual(await cards(),['3','530','80%']);
          assert.equal(await page(root+'.querySelectorAll(".hub-grid i").length'),168);
          await click('[data-opt="metric-count"]');
          assert(await page(q('[data-opt="metric-count"]')+'.getAttribute("aria-pressed")==="true"'));
          await click('.hub-model');
          assert.deepEqual(await cards(),['2','420','90%']);
          await click('.hub-link');
          assert.deepEqual(await cards(),['3','530','80%']);
          await click('.hub-stats');
          assert.equal((await widget.pulse()).overview,null);
          assert(!await send(),'no late overview after switching views');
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
          await click('.pt-usage > summary');
          await check(null,'.numbers');
          await click('.pt-compact-pill');
          await check(null,'.compaction-details');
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
        } else if (tab==='quota') {
          assert.equal(await page(q('.limit .meter div')+'.style.width'),'70%');
          assert(!await visible('.pt-quota-change .spark'));
          await click('.pt-quota-change > summary');
          await check(null,'.pt-quota-change .spark');
          await page(q('.pt-quota-change > summary')+'.focus()');
          assert(await widget.update(id,{...data,context:main.context,paired:true,windows},settings,start.epoch));
          assert(await isFocused('.pt-quota-change > summary'));
          assert(await visible('.pt-quota-change .spark'));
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
      await click.settings();
      await search();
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
      }
      await click('.hub-dismiss');
      assert(await page('document.activeElement.matches("[data-pt-rail-entry]")'));
      assert.deepEqual((await widget.pulse()).settings,start.settings);
      ok('design '+label+' six settings groups, return focus and unchanged preferences');
      assert(await widget.remove());
    }
    // The context popover must use the same scope as the table. Include a genuine zero
    // and a missing reading so that these two cases cannot look identical.
    await page(app+'.style.removeProperty("--rail")');
    await page(side+'.style.removeProperty("visibility")');
    await resize(1180,900);
    const sample={...main,model:'demo-only',thread:{...main.thread,hitPct:72},
      last:{...main.last,hitPct:0,cached:0},turn:{...main.turn,hitPct:null,cached:null},
      recentResponses:[{total:18},{total:172},{total:0}]};
    const amounts=()=>page('[".context-summary",".pt-cr-total .pt-cr-pct",".pt-step-cache p.pt-cr-pct"]'
      +'.map(s=>'+root+'.querySelector(s)).filter(e=>e && e.checkVisibility()).map(e=>e.textContent)');
    for (const [scope,amount,hit] of [['all','210,000','0%'],['turn','84,000','—'],['last','42,000','0%']]) {
      const config={...settings,scope,quota:false};
      widget.config={...saved,settings:config};
      await widget.mount();
      const p=await widget.pulse();
      assert(await widget.update(id,sample,config,p.epoch));
      await click('.entry');
      assert.deepEqual(await amounts(),['42%',amount,hit]);
      if(scope==='all') {
        await click('.ctx-switch');
        assert.deepEqual(await amounts(),['42%',amount,'72%']);
      }
      assert(!await visible('.numbers'));
      await click('.pt-usage > summary');
      assert(await visible('.numbers'));
      const {nodes}=await conn.send('Accessibility.getFullAXTree');
      const index=new Map(nodes.map(n=>[n.nodeId,n]));
      const usage=nodes.find(n=>n.role.value==='table' && n.name?.value==='Token 用量');
      assert(usage,'usage table should be exposed in the compact popover');
      const rows=usage.childIds.map(id=>index.get(id));
      assert.equal(rows.length,scope==='all'?4:2);
      for(const [i,row] of rows.entries()) {
        assert.equal(row.role.value,'row');
        const cells=row.childIds.map(id=>index.get(id));
        assert.deepEqual(cells.map(c=>c.role.value),i?['rowheader',...Array(6).fill('cell')]:Array(7).fill('columnheader'));
        assert(cells.every(c=>c.name?.value));
        if(!i)assert.deepEqual(cells.map(c=>c.name.value),['范围','输入','缓存','未缓存','输出','其中推理','合计']);
      }
      assert.equal(rows.some(r=>index.get(r.childIds[6]).name.value===amount),true);
      assert(await page(q('.trend svg')+'.getAttribute("aria-label").includes("18、172、0")'));
      assert(await widget.update(id,{...sample,recentResponses:[{total:18},{total:null}]},config,p.epoch));
      assert(!await page('!!'+q('.trend svg')));
      await key('Escape',27);
      assert(await isFocused('.entry'));
      assert(await widget.remove());
    }
    ok('design selected usage scope, missing and zero cache rates, response trend gaps and Escape close focus');
    const enriched={...sample,composition:{user:7000,assistant:9000,results:15000,tools:2000,
      system:5500,agents:1500,reasoning:2000},children:{omitted:0,rows:[
      {name:'layout',model:'demo-one',tokens:48000,capacity:96000,total:98000,state:'completed'},
      {name:'checks',model:'demo-two',tokens:16000,capacity:128000,total:63000,state:'started'}]}};
    widget.config={...saved,settings};
    await widget.mount();
    const before=await widget.pulse();
    assert(!before.contextTicket);
    assert(await widget.update(id,enriched,settings,before.epoch));
    await click('.entry');
    const active=await widget.pulse();
    assert(active.contextTicket>0);
    assert(await visible('.ctx-estimate'));
    assert.equal(await page(q('.ctx-name')+'.textContent'),'checks');
    assert.equal(await page(q('.ctx-percent')+'.textContent'),'12.5%');
    assert.equal(await page(q('.ctx-model')+'.textContent'),'demo-two');
    assert.equal(await page(q('.pt-ctx-seg[data-seg=free]')+'.style.width'),'58%');
    assert.equal(await page(q('.pt-ctx-seg[data-seg=agents]')+'.style.width'),'1.5%');
    const pair={at:'2026-12-12T12:00:00Z',prevHitPct:90,hitPct:36,prevCached:9000,cached:9000,nonCached:16000,intervalMs:30000};
    const detailed={...enriched,cacheGrowth:pair,cacheDrop:null,children:{omitted:0,rows:[
      {...enriched.children.rows[0],slot:1,partial:false,responses:5,toolCalls:0},
      {...enriched.children.rows[1],slot:2,partial:false,responses:8,toolCalls:null,observedToolCalls:12}
    ]}};
    const update=patch=>widget.update(id,{...detailed,...patch},settings,before.epoch);
    const badgeText=()=>page(q('.pt-cache-badge')+'.textContent');
    assert(await update({}));
    assert.equal(await badgeText(),'输入增加，复用量持平');
    assert(await visible('.pt-cache-badge[data-neutral="true"]'));
    assert(!await visible('.ctx-calls'));
    await click('.ctx-summary');
    assert(await visible('.ctx-calls'));
    assert.match(await page(q('.ctx-calls')+'.innerText'),/响应 8 次[\s\S]*工具调用 至少 12 次/);
    const moved={omitted:0,rows:detailed.children.rows.map(row=>({...row,state:'completed'}))};
    assert(await update({children:moved,cacheGrowth:null,cacheDrop:{...pair,hitPct:10,cached:1000,nonCached:9000}}));
    assert.equal(await badgeText(),'缓存复用量骤降');
    assert(await visible('.pt-cache-badge[data-neutral="false"]'));
    assert(await visible('.ctx-child[data-slot="2"][open] .ctx-calls'));
    assert(!await visible('.ctx-child[data-slot="1"] .ctx-calls'));
    await click('.ctx-summary');
    assert.match(await page(q('.ctx-calls')+'.innerText'),/工具调用 0 次/);
    assert(await update({cacheGrowth:null,cacheDrop:{...pair,hitPct:0,cached:0,nonCached:10000}}));
    assert.equal(await badgeText(),'本次未命中缓存');
    assert(await widget.update(id,enriched,settings,before.epoch));
    assert(!await visible('.pt-cache-badge') && !await visible('.ctx-summary'));
    ok('cache dilution, reduced reads and zero are distinct, child details stay on the correct row and distinguish exact zero from a lower bound');
    await click('.ctx-estimate');
    assert(await visible('.ctx-explain'));
    await click('summary[data-seg=messages]');
    assert(await visible('.ctx-group > div'));
    await page(q('summary[data-seg=messages]')+'.focus()');
    assert(await page(q('.pt-ctx-seg[data-seg=messages]')+'.classList.contains("ctx-lit")'));
    const revised={...enriched,composition:{...enriched.composition,user:7100,assistant:8900}};
    assert(await widget.update(id,revised,settings,before.epoch));
    assert(await visible('.ctx-group > div') && await isFocused('summary[data-seg=messages]'));
    await key('Escape',27);
    assert(!(await widget.pulse()).contextTicket);
    await click('.entry');
    assert(await widget.update(id,{...enriched,childTicket:active.contextTicket},settings,before.epoch));
    assert(!await visible('.ctx-agents'));
    await key('Escape',27);
    assert(await widget.remove());
    ok('window categories, child denominators, focus and expanded groups survive data changes, stale child tickets are rejected');
    const restricted={...settings,usage:false,quota:false};
    widget.config={...saved,settings:restricted};
    await widget.mount();
    const p=await widget.pulse();
    await click('.entry');
    assert(await page(q('.pt-empty')+'.checkVisibility()'));
    assert(await widget.update(id,sample,restricted,p.epoch));
    assert.deepEqual(await amounts(),['42%']);
    assert(!await visible('.pt-usage'));
    await page(well+'.dataset.aboveComposerConversationId='+JSON.stringify(ids[1]));
    const switched=await widget.pulse();
    assert.equal(switched.id,ids[1]);
    assert.equal(await page(q('.pt-meta')+'.title'),'');
    assert(!await widget.update(id,sample,restricted,p.epoch));
    await click('.entry');
    assert.deepEqual(await amounts(),[]);
    assert(!await page(q('.content')+'.innerText.includes("demo-only")'));
    await page(well+'.dataset.aboveComposerConversationId='+JSON.stringify(id));
    await widget.pulse();
    ok('design disabled usage, waiting state and no stale card values or metadata after changing sessions');
    assert(await widget.remove());
    const off={...restricted,context:false,speed:false,compaction:false,modelCache:false,localStats:false,sidebar:false,quotaIcon:false};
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
      assert(!await visible('#pt-quota'));
      assert.equal(await visible('.model-cache-details'),key==='modelCache');
      assert.equal(await visible('.pt-summary'),key==='localStats');
      assert.equal(await visible('.limit'),key==='quota');
      await click.settings();
      assert(await visible('[name=enabled]'));
      assert(await widget.remove());
    }
    ok('design single quota without icon, speed, compression, model or statistics opens directly without navigation');
    for (const sidebar of [true,false]) {
      widget.config={...saved,settings:{...off,sidebar}};
      await widget.mount();
      await click('.entry');
      assert.match(await page(q('.pt-empty')+'.innerText'),/可在设置中启用/);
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
