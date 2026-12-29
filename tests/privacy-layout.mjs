import assert from 'node:assert/strict';
import {downloadPreferences} from './modules.mjs';
import {mkdir,writeFile,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {initializePrivacy,savePrivacy} from '../src/privacy.mjs';
import {readSettings,defaults,PRODUCT_VERSION,VERSION} from '../src/settings.mjs';
import {currentOverview} from '../src/overview.mjs';
import {priceOverview} from '../src/cost.mjs';
import {bundled} from '../src/price-feed.mjs';
import {sampleLog} from './insights-layout.mjs';

// The isolated browser owns this entire directory, including its synthetic settings.
export async function checkPrivacy({w,conn,page,click,panel,ok,dir}) {
  const q=key=>panel+'.querySelector('+JSON.stringify(key)+')';
  const visible=key=>page(q(key)+'?.checkVisibility()');
  const change=async (selector,key,number)=>{
    await page(q(selector)+'.focus()');
    for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',{
      type,key,code:key,windowsVirtualKeyCode:number
    });
  };
  const shot=async language=>{
    if(!process.argv.includes('--capture'))return;
    const {data}=await conn.send('Page.captureScreenshot',{format:'png'});
    await writeFile(new URL('../evidence/privacy-'+language+'.png',import.meta.url),Buffer.from(data,'base64'));
  };
  const saved=w.config;
  // Resolve color-mix(), translucent surfaces and the missing-day stripes in Chromium.
  const minimum={action:Infinity,calendar:Infinity};
  async function checkContrast(selector,count,kind) {
    const readings=await page(`(()=>{
      const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
      const paint=color=>{ctx.fillStyle=color;ctx.fillRect(0,0,1,1);};
      const pixel=()=>Array.from(ctx.getImageData(0,0,1,1).data);
      return [...${panel}.querySelectorAll(${JSON.stringify(selector)})].filter(el=>el.checkVisibility()).map(el=>{
        for(const animation of el.getAnimations())animation.finish();
        const css=getComputedStyle(el),stack=[];
        for(let n=el;n;n=n.parentElement)stack.unshift(getComputedStyle(n).backgroundColor);
        const samples=[];
        const stops=css.backgroundImage.match(/(?:color|rgba?)\\([^)]+\\)/g)||[];
        for(const shade of new Set(['transparent',...stops])){
          ctx.clearRect(0,0,1,1);stack.forEach(paint);paint(shade);
          const background=pixel();paint(css.color);
          samples.push([background,pixel()]);
        }
        return {key:el.dataset.level||el.className,samples};
      });
    })()`);
    assert.equal(readings.length,count,selector);
    function luminance(rgb) {
      assert.equal(rgb[3],255);
      return rgb.slice(0,3).reduce((sum,n,i)=>{
        const c=n/255;
        return sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
      },0);
    }
    for(const {key,samples} of readings)for(const pair of samples) {
      const [low,high]=pair.map(luminance).sort((a,b)=>a-b);
      const ratio=(high+.05)/(low+.05);
      assert(ratio>=4.5,JSON.stringify({key,pair,selector}));
      minimum[kind]=Math.min(minimum[kind],ratio);
    }
    return readings;
  }
  async function checkBar(selector) {
    const state=await page(`(()=>{
      const box=${q('.panel')},bar=${q(selector)},before=box.scrollTop;
      box.scrollTop=0;
      const style=getComputedStyle(bar),rect=bar.getBoundingClientRect();
      const result=[style.position,style.bottom,style.boxShadow!=='none',bar.hasAttribute('data-dirty'),
        rect.bottom<=box.getBoundingClientRect().bottom+1,bar.scrollWidth<=bar.clientWidth+1];
      box.scrollTop=before;
      return result;
    })()`);
    assert.deepEqual(state,['sticky','0px',true,true,true,true],selector);
  }
  async function checkSettingsTheme(dark) {
    await page('document.body.classList.toggle("dark",'+dark+')');
    await w.pulse();
    assert.equal(await page(q('.panel')+'.classList.contains("dark")'),dark);
    const styles={},hover=[];
    for (const [tab,control,action] of [['common','[name=enabled]'],['config',null,'.transfer .import'],
      ['updates','.pt-release-autoCheck','.pt-release-check'],['privacy','.dg-p-content','.dg-p-apply']]) {
      await click('[data-module='+tab+']');
      if(tab==='config' && !await visible(action))await click('.pt-import-toggle');
      if(tab==='privacy') {
        assert(await page(q(action)+'.disabled'));
        await click('.dg-p-pricing'); // Enable the save action without changing the sampled content switch.
        assert(await visible('.dg-p-discard'));
        await checkBar('.dg-p-actions');
        assert(await page(`(()=>{
          const title=${q('.dg-p-line[data-unsaved] strong')},dot=getComputedStyle(title,'::after');
          const color=document.createElement('span');
          color.style.color=getComputedStyle(title).getPropertyValue('--accent');
          return dot.width==='6px' && color.style.color===dot.backgroundColor &&
            dot.backgroundColor!==getComputedStyle(${q('.dg-port')}).borderInlineStartColor;
        })()`),'privacy edits use the accent dot while the port warning keeps its own color');
        assert.deepEqual(await page(`['.dg-language','.dg-p-retention'].map(s=>{const css=getComputedStyle(${panel}.querySelector(s));
          return [css.height,css.borderRadius,css.borderTopWidth]})`),[['30px','8px','1px'],['30px','8px','1px']]);
        for(const accent of ['violet','blue']) {
          const palette=await page(`(()=>{
            const root=${panel};
            root.host.dataset.accent='${accent}';
            const css=getComputedStyle(root.querySelector('.panel'));
            return ['accent','action','on-action','blue','selected','data-output','data-reasoning','alert','soft','switch-off','bg','control','switch-on'].map(name=>css.getPropertyValue('--'+name).trim());
          })()`);
          const [focus,action,onAction,blue,selected,output,reasoning,alert,soft,off,bg,edge,on]=palette;
          await checkContrast('.dg-p-apply,.hub-settings[aria-pressed=true],[data-module=privacy][aria-pressed=true]',3,'action');
          const purple=accent==='violet';
          assert.equal(focus,purple?(dark?'#8b7eff':'#5b4fd6'):(dark?'#4c8df6':'#2563eb'));
          assert.equal(output,purple?(dark?'#9b8cff':'#6e7dff'):(dark?'#60a5fa':'#3b82f6'));
          assert.equal(reasoning,purple?(dark?'#60c3e7':'#087492'):(dark?'#b19bf8':'#7054c5'));
          assert.notEqual(reasoning,output);
          function luminance(hex) {
            if(hex.length===4) hex=hex.replace(/[^#]/g,c=>c+c);
            return hex.slice(1).match(/../g).reduce((sum,part,i)=>{
              const n=parseInt(part,16)/255;
              return sum+[.2126,.7152,.0722][i]*(n<=.04045?n/12.92:((n+.055)/1.055)**2.4);
            },0);
          }
          for(const [a,b] of [[off,bg],[off,soft],[edge,bg],[on,'#fff']]){
            const x=luminance(a),y=luminance(b);
            assert((Math.max(x,y)+.05)/(Math.min(x,y)+.05)>=3,JSON.stringify({a,b}));
          }
          for(const [text,bg] of [[onAction,action],[blue,selected],[alert,soft]]) {
            const a=luminance(text),b=luminance(bg);
            assert((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,JSON.stringify(palette));
          }
        }
        await page(`delete ${panel}.host.dataset.accent`);
      }
      if(tab==='updates'){
        const {release}=await w.pulse();
        assert(await page(q(action)+'.disabled'));
        assert(await w.releaseReport({status:'idle',autoCheck:true},w.generation,release.ticket));
      }
      for (const selector of [control,action].filter(Boolean)) {
        assert(await visible(selector),selector);
        styles[selector]=await page(`(()=>{
          const el=${q(selector)},css=getComputedStyle(el);
          return [css.backgroundColor,css.color,css.width,css.height,el.checked,el.disabled,
            getComputedStyle(el,'::before').backgroundColor];
        })()`);
      }
      if(action) {
        const point=await page(`(()=>{
          const el=${q(action)};
          el.scrollIntoView({block:'center',behavior:'instant'});
          const rect=el.getBoundingClientRect();
          return {x:rect.x+rect.width/2,y:rect.y+rect.height/2};
        })()`);
        await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
        assert(await page(q(action)+'.matches(":hover")'),action);
        hover.push(await page('getComputedStyle('+q(action)+').backgroundColor'));
      }
    }
    await click('.dg-p-discard');
    assert(await page(q('.dg-p-pricing')+'.checked'));
    assert(!await visible('.dg-draft'));
    assert(!await page(q('.dg-p-actions')+'.hasAttribute("data-dirty")'));
    const primary=styles['.transfer .import'].slice(0,2);
    for (const [selector,[bg,fg,width,height,checked,disabled,thumb]] of Object.entries(styles)){
      assert(!disabled,selector);
      if(checked==null) assert.deepEqual([bg,fg,height],[...primary,styles['.transfer .import'][3]],selector);
      else assert.deepEqual([width,height,checked,bg,thumb],['38px','24px',true,
        dark?'rgb(82, 103, 222)':'rgb(49, 95, 198)','rgb(255, 255, 255)'],JSON.stringify(styles));
    }
    assert.equal(new Set(hover).size,1,JSON.stringify(hover));
    assert.notEqual(hover[0],primary[0]);
  }
  const runtime=join(dir,'privacy-test');
  await mkdir(runtime);
  try {
    if(process.argv.includes('--capture')) await conn.send('Emulation.setDeviceMetricsOverride',
      {width:1100,height:850,deviceScaleFactor:1,mobile:false});
    const initial=await initializePrivacy(runtime,'zh-CN');
    w.config={...await readSettings(runtime),privacy:initial};
    await w.mount();
    const start=await w.pulse();
    assert.equal(start.settings.currency,defaults.currency);
    assert(start.active && start.id && !start.privacy && !start.overview && !start.release);
    assert(!await visible('.panel'));
    await click('.entry');
    assert(await visible('.content'));
    assert(!await visible('.dg-privacy'));
    await click('.entry');
    await click.openHub();
    const home=await w.pulse();
    assert.equal(home.overview.scope,'device');
    assert(home.overview.includeAgents);
    try {
      for(const [name,value,animation] of [['prefers-reduced-motion','no-preference','hub-shimmer'],
        ['prefers-reduced-motion','reduce','none'],['forced-colors','active','none']]){
        await conn.send('Emulation.setEmulatedMedia',{features:[{name,value}]});
        assert.equal(await page('getComputedStyle('+q('.hub-skeleton .hub-card')+').animationName'),animation);
      }
    } finally { await conn.send('Emulation.setEmulatedMedia',{features:[]}); }
    await click('.hub-settings');
    assert(await visible('[name=enabled]'));
    assert.equal(await page(q('.panel')+'.getAttribute("aria-modal")'),'true');
    const tab=async backwards=>{
      for(const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
        {type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9,modifiers:backwards?8:0});
    };
    const stops=`[...${q('.panel')}.querySelectorAll('button,input,select,textarea,summary,[tabindex]')]
      .filter(b=>b.tabIndex>=0 && b.checkVisibility() && !b.matches(':disabled'))`;
    await page(stops+'.at(-1).focus()');
    await tab(false);
    assert(await page(panel+'.activeElement==='+stops+'[0]'));
    await tab(true);
    assert(await page(panel+'.activeElement==='+stops+'.at(-1)'));
    await page('document.querySelector("form [contenteditable=true]").focus()');
    await tab(false);
    assert(await page(q('.panel')+'.contains('+panel+'.activeElement)'));
    const description=async selector=>page(`(()=>{
      const input=${q(selector)},help=${panel}.getElementById(input.getAttribute('aria-describedby'));
      return [input.getAttribute('aria-label'),help?.checkVisibility() && help.textContent];
    })()`);
    assert(!await visible('.save-state'));
    assert.deepEqual(await description('[name=enabled]'),['启用统计','关闭后停止读取数据，保留当前设置和侧栏入口。']);
    assert.equal(await page(q('#pt-help-enabled')+'.textContent'),'关闭后停止读取数据，保留当前设置和侧栏入口。');
    assert.equal(await page('[...'+panel+'.querySelectorAll(".pt-option-group .pt-control-help:not(#pt-help-enabled)")].filter(el=>el.checkVisibility()).length'),0);
    const tree=(await conn.send('Accessibility.getFullAXTree')).nodes;
    assert(tree.some(n=>n.role.value==='switch' && n.name?.value==='启用统计' && n.description?.value.includes('关闭后停止读取数据')));
    assert(tree.some(n=>n.role.value==='dialog' && n.properties?.some(p=>p.name==='modal' && p.value.value)));
    await click('[data-module=updates]');
    assert.match((await description('.pt-release-channel'))[1],/自动降级/);
    const pending=(await w.pulse()).release;
    assert(await w.releaseReport({status:'idle',autoCheck:true},w.generation,pending.ticket));
    await click('[data-module=common]');
    ok('hub traps forward and backward tabs and associates real setting help with its controls');
    for(const name of ['context','usage','quota','sidebar','modelCache','localStats','speed','compaction',
      'includeAgents','agentLive','playfulThinking','quotaHistory','priceUpdates','compactAlert','lowAlert','resetAlert','paceAlert']){
      assert.equal(start.settings[name],true,name);
      assert.equal(await page(q('[name='+name+']')+'.checked'),true,name);
    }
    await click('[data-module=privacy]');
    assert(await visible('.dg-p-apply'));
    assert(await page(q('.dg-p-apply')+'.disabled'));
    assert(!await visible('.dg-p-result'));
    assert.equal(await page(q('.dg-p-result')+'.textContent'),'');
    assert.equal(await page(q('.pt-module-title')+'.innerText'),'隐私与数据');
    assert.equal(await page(q('.dg-p-head label')+'.innerText'),'界面语言');
    assert(await page(q('.dg-p-head label')+'.control==='+q('.dg-language')));
    assert.match(await page(q('.dg-intro')+'.innerText'),/默认.*当前会话.*日志.*正文.*功能/);
    assert.match((await description('.dg-p-history'))[1],/归档.*多个账号/);
    assert(!await visible('#dg-privacy-help-retention'));
    assert.match((await description('.dg-p-pricing'))[1],/按需.*OpenAI.*欧洲央行.*不.*会话/);
    assert.match(await page(q('.dg-privacy')+'.innerText'),/手动刷新额度.*软件更新.*单独联网/);
    assert.match((await description('.dg-p-clear'))[1],/清除缓存.*保留原会话.*复盘标注/);
    assert.match(await page(q('.dg-p-clear')+'.innerText'),/清除概览与复盘缓存/);
    const cacheInfo='.dg-cache-info',cacheNote='.dg-cache-note';
    assert(await visible(cacheInfo));
    assert.equal(await page(q(cacheInfo)+'.closest("label")'),null);
    assert.equal(await page(q(cacheInfo)+'.getAttribute("aria-controls")'),await page(q(cacheNote)+'.id'));
    assert.equal(await page(q(cacheInfo)+'.getAttribute("aria-label")'),'缓存清理说明');
    await page(q(cacheInfo)+'.click()');
    assert(!await visible(cacheNote));
    for(const [key,code,num,text] of [['Enter','Enter',13,'\r'],[' ','Space',32,' ']]){
      await page(q(cacheInfo)+'.focus()');
      for(const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
        {type,key,code,windowsVirtualKeyCode:num,...(type==='keyDown'?{text}:{})});
      assert(await visible(cacheNote));
      assert.match(await page(q(cacheNote)+'.innerText'),/默认.*7 天.*首次保存.*过期.*下次启动.*重建/);
      assert.equal(await page(q(cacheInfo)+'.getAttribute("aria-expanded")'),'true');
      await change(cacheInfo,'Escape',27);
      assert(!await visible(cacheNote));
      assert.equal(await page(q(cacheInfo)+'.getAttribute("aria-expanded")'),'false');
      assert(await page(panel+'.activeElement==='+q(cacheInfo)));
      assert.equal((await w.pulse()).privacy,null);
    }
    assert(!await visible('.dg-p-discard'));
    assert(await page(q('.dg-privacy')+'.offsetWidth==='+q('.dg-privacy')+'.parentElement.clientWidth - parseFloat(getComputedStyle('+q('.dg-privacy')+'.parentElement).paddingInlineStart) - parseFloat(getComputedStyle('+q('.dg-privacy')+'.parentElement).paddingInlineEnd)'));
    for(const [name,meaning] of [['paceAlert',/本周.*重置前.*耗尽/],['quotaHistory',/本机.*多账号/],
      ['agentLive',/包含子智能体.*Token 与缓存/]]){
      const input='[name='+name+']';
      assert.equal(await page(q(input)+'.getAttribute("aria-describedby")'),'pt-help-'+name);
      assert.match(await page(q('#pt-help-'+name)+'.textContent'),meaning);
    }
    assert(tree.some(n=>n.role.value==='switch' && n.description?.value.includes('切换前后')));
    assert.equal(await page(q('.dg-p-retention')+'.value'),'7');
    assert.equal(await page(q('.dg-p-retention')+'.disabled'),false);
    for(const name of ['content','history','pricing'])
      assert.equal(await page(q('.dg-p-'+name)+'.checked'),true);
    assert.match(await page(q('.dg-port')+'.innerText'),/调试端口.*本机程序.*读取或控制页面.*完全退出客户端和托盘.*关闭端口/);
    assert(await visible('.hub-tabs'));
    assert(await visible('.pt-rail'));
    await new Promise(resolve=>setTimeout(resolve,260));
    await shot('zh-CN');
    const geometry=await page(`(()=>{
      const p=${q('.panel')}, r=p.getBoundingClientRect();
      return [Math.abs(r.top+r.bottom-innerHeight),Math.abs(r.left+r.right-innerWidth),
        getComputedStyle(p,'::backdrop').backdropFilter];
    })()`);
    assert(geometry[0]<2 && geometry[1]<2 && geometry[2].includes('blur'),JSON.stringify(geometry));
    await checkSettingsTheme(true);
    await checkSettingsTheme(false);
    ok('light and dark settings share checked switches and primary actions across sections');
    ok('first mount opens the composer and device overview directly with all feature switches on');
    await click('[data-module=common]');
    for (let i=0;i<2;i++) {
      await click('[name=sidebar]');
      if(i===1)await w.evaluate(`(()=>{const original=setTimeout;
        globalThis.setTimeout=(fn,ms,...args)=>{
          if(ms===2500){globalThis.expireReceipt=fn;globalThis.setTimeout=original;return;}
          return original(fn,ms,...args);
        };return true;})()`);
      await w.settingsSaved((await w.pulse()).dirty,true);
    }
    assert(await visible('.save-state'));
    assert.match(await page(q('.save-state')+'.textContent'),/已保存到本机/);
    assert(await visible('.pt-options-head .save-state'));
    const rowReceipt=q('[name=sidebar]')+'.previousElementSibling.dataset.saved';
    assert.equal(await page(rowReceipt),'已保存');
    assert(!await visible('.dg-autosave'));
    assert(await w.evaluate('(globalThis.expireReceipt(),delete globalThis.expireReceipt)'));
    assert(!await page(rowReceipt));
    assert(!await visible('.save-state'));
    await click('[name=sidebar]');
    const failed=await w.pulse();
    await w.settingsSaved(failed.dirty,false);
    assert(!await page(rowReceipt));
    await page(q('.panel')+'.scrollTop=10000');
    assert(await visible('.dg-retry-save'));
    assert(await page(`(()=>{
      const b=${q('.dg-retry-save')}, r=b.getBoundingClientRect(), search=${q('.pt-search')}.getBoundingClientRect();
      const x=r.x+r.width/2, y=r.y+r.height/2;
      return b.contains(${panel}.elementFromPoint(x,y)) && (${q('.categories')}.scrollWidth>${q('.categories')}.clientWidth || search.top>=r.bottom);
    })()`),'failure retry is reachable after scrolling, clear of settings search');
    assert.match(await page(q('.save-state')+'.innerText'),/保存失败/);
    await click('.dg-modified');
    assert(await visible('.dg-retry-save') && await visible('.dg-changes'));
    assert.match(await page(q('.dg-changes')+'.innerText'),/侧栏模型/);
    await click('.dg-modified');
    await click('[data-module=config]');
    await click('.pt-reload');
    assert.equal((await w.pulse()).action,'reload');
    await w.mount();
    assert.equal((await w.pulse()).dirty,0);
    await click.settings();
    assert(await visible('.dg-retry-save'));
    await click('.dg-modified');
    assert.match(await page(q('.dg-changes')+'.innerText'),/侧栏模型/);
    assert.deepEqual((await w.pulse()).settings,failed.settings);
    await click('.dg-modified');
    assert.match(await page(q('.save-state')+'.innerText'),/保存失败/);
    await click('[data-module=privacy]');
    assert(await visible('.save-state') && await visible('.dg-retry-save'));
    await page(q('.dg-retry-save')+'.click()');
    assert.equal((await w.pulse()).dirty,0);
    await click('.dg-retry-save');
    const retried=await w.pulse();
    assert(retried.dirty>failed.dirty);
    assert.equal(retried.privacy,null);
    assert.deepEqual(retried.settings,failed.settings);
    assert(!await visible('.dg-retry-save'));
    await w.settingsSaved(failed.dirty,true);
    assert.equal((await w.pulse()).dirty,retried.dirty);
    await w.settingsSaved(retried.dirty,true);
    assert(!await visible('.save-state'));
    await click('[data-module=common]');
    await click('[name=sidebar]');
    await w.settingsSaved((await w.pulse()).dirty,true);
    ok('failed preference save stays visible across tabs and a trusted retry preserves privacy and rejects stale receipts');
    await click('[data-module=privacy]');
    assert(!await visible('.save-state'));
    await click('.dg-p-content');
    assert(await visible('.dg-draft'));
    await click('[data-module=common]');
    assert.match(await page(q('.dg-draft')+'.innerText'),/隐私.*尚未保存，关闭将放弃/);
    assert.equal((await w.pulse()).privacy,null);
    await click('.hub-home');
    assert(await visible('.dg-draft'));
    await click('.hub-dismiss');
    assert(await visible('.hub-leave') && await visible('.dg-draft'));
    await page('document.body.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}))');
    assert(await visible('.hub-leave') && await visible('.dg-draft'));
    await page(q('.hub-discard')+'.click()');
    assert(await visible('.hub-leave'),'a synthetic event cannot discard unsaved privacy edits');
    await click('.hub-stay');
    assert(await visible('.dg-p-content') && !await visible('.hub-leave'));
    assert.equal((await w.pulse()).privacy,null);
    await click('.hub-settings');
    await click('[data-module=privacy]');
    assert.equal(await page(q('.dg-p-content')+'.checked'),false);
    await click('.dg-p-content');
    assert(!await visible('.dg-draft'));
    await click('.dg-p-history');
    await change('.dg-language','End',35);
    assert(await visible('[data-module=privacy].dg-unsaved'));
    const picker='.dg-display-language';
    await click('[data-module=display]');
    assert(await visible(picker) && await page(q(picker)+'.disabled'));
    assert.equal(await page(q(picker)+'.value'),'zh-CN');
    assert.match(await page(q('#dg-language-status')+'.innerText'),/未保存/);
    assert(!(await w.pulse()).privacy);
    await click('[data-module=config]');
    await click('.pt-reload');
    assert(!(await w.pulse()).action && !(await w.pulse()).privacy);
    assert(await visible('.hub-leave'));
    await click('.hub-stay');
    assert(await visible('[data-module=privacy].dg-unsaved'));
    assert.match(await page(q('.dg-draft')+'.innerText'),/Unsaved.*privacy.*Closing.*discards/);
    await page(q('.dg-p-discard')+'.click()');
    assert(await visible('.dg-draft'));
    await click('.dg-p-discard');
    assert(!await visible('[data-module=privacy].dg-unsaved'));
    assert.equal(await page(q('.dg-language')+'.value'),'zh-CN');
    assert.equal(await page(q('.dg-p-retention')+'.value'),'7');
    assert(await page(q('.dg-p-history')+'.checked'));
    assert(await page(q('.dg-p-apply')+'.disabled'));
    assert.equal((await w.pulse()).privacy,null);
    ok('privacy draft marker, trusted discard, full-width panel and setting hints');
    const search=async text=>{
      await click('.pt-search input');
      await page(q('.pt-search input')+'.select()');
      await conn.send('Input.insertText',{text});
    };
    await click('.dg-p-history');
    await click('.dg-p-history');
    assert.equal(await page(q('.dg-p-retention')+'.value'),'7');
    assert(await page(q('.dg-p-apply')+'.disabled'));
    await change('.dg-p-retention','End',35);
    await click('.dg-p-history');
    await click('.dg-p-history');
    assert.equal(await page(q('.dg-p-retention')+'.value'),'30');
    await click('.dg-p-discard');
    await click('.dg-p-history');
    await search('汇率');
    await click('[data-module=privacy]');
    assert(await visible('.dg-p-history'));
    assert(await visible('.dg-p-retention'));
    assert.match(await page(q('.dg-p-retention')+'.closest("label").innerText'),/会清除磁盘/);
    assert.equal(await page(q('.dg-p-retention')+'.value'),'memory');
    await click('.dg-p-discard');
    assert(!await visible('.dg-p-retention'));
    await search('动态估速');
    assert(await visible('[name=speedMode]'));
    assert(await visible('[data-module=privacy]'));
    await search('first save');
    assert(await visible('.dg-p-line[data-match=true] .dg-p-retention'));
    await search('首次保存');
    assert(await visible('.dg-p-line[data-match=true] .dg-p-retention'));
    await search('48 字符');
    assert(await visible('#pt-thinking-help'));
    assert(await visible('[name=thinkingCustom]'));
    const locate=async(text,selector)=>{
      const prior=await w.pulse();
      await search(text);
      await change('.pt-search input','Enter',13);
      assert(await page(panel+'.activeElement==='+q(selector)),text);
      const next=await w.pulse();
      assert.deepEqual(next.settings,prior.settings);
      assert.equal(next.dirty,prior.dirty);
      assert(!next.limits && !next.privacy && !next.release);
    };
    await locate('预算','[data-ux=budgetEnabled]');
    await locate('预算金额','[data-ux=budgetEnabled]');
    await locate('界面语言',picker);
    await locate('自动压缩','.dg-limit-read');
    await search('config.toml');
    assert(await visible('.dg-limits'));
    assert.equal((await w.pulse()).limits,null);
    await search('并发');
    assert(await visible('.dg-limits'));
    assert.equal((await w.pulse()).limits,null);
    assert.equal(await page(q('#dg-read-context')+'.innerText'),'');
    assert.equal(await page(q('.dg-limit-context')+'.placeholder'),'尚未读取');
    assert.match(await page(q('.dg-limits > .hint')+'.innerText'),/编辑 Codex 用户配置.*config\.toml.*清空.*保存.*移除.*覆盖/);
    assert.match(await page(q('.dg-limit-scenes')+'.innerText'),/快速填入草稿.*只填入窗口上限和并发数.*保留压缩阈值.*保存后才写入/);
    assert(!await visible('#pt-help-limit-agents'));
    assert.match(await page(q('#pt-help-limit-agents')+'.textContent'),/不含主智能体.*可能增加用量/);
    assert.equal(await page(q('.dg-limit-read')+'.textContent'),'读取 Codex 配置');
    assert(await page(q('.dg-limit-agents')+'.disabled'));
    await click('.pt-search-clear');
    await search('汇率');
    ok('search shows uncommitted privacy changes and distinguishes unread limits from defaults');
    for(const key of ['display','privacy'])
      assert(await visible('[data-module='+key+'] .pt-match-count'));
    await click('[data-module=privacy]');
    assert(await visible('.dg-p-line[data-match=true] .dg-p-pricing'));
    assert(!await visible('.dg-p-content'));
    await search('自动下载更新');
    assert(!await visible('.save-state'));
    assert(await visible('.option[data-match=true] .pt-release-autoDownload'));
    assert(!await visible('.pt-release-channel'));
    const lookup=(await w.pulse()).release;
    assert.equal(lookup.action,'status','search results must stay offline');
    assert(await w.releaseReport({status:'idle',autoCheck:true},w.generation,lookup.ticket));
    await click('.pt-search-clear');
    assert(await visible('.pt-release-channel'));
    assert(!await visible('[data-module=updates] .pt-match-count'));
    await click('[data-module=privacy]');
    ok('general receipts stay separate, draft survives tab changes and search marks matching settings across tabs');
    for(const name of ['content','history','pricing']) await click('.dg-p-'+name);
    assert.equal(await page(q('.dg-p-retention')+'.value'),'memory');
    assert.equal(await page(q('.dg-p-retention')+'.disabled'),true);
    // Neither scripted clicks nor setting checkbox state directly may grant access.
    await page(q('.dg-p-history')+'.click()');
    await page(q('.dg-p-pricing')+'.closest("label").click()');
    assert(!await page(q('.dg-p-history')+'.checked'));
    assert(!await page(q('.dg-p-pricing')+'.checked'));
    await page(q('.dg-p-history')+'.checked=true');
    await page(q('.dg-p-apply')+'.click()');
    assert.equal((await w.pulse()).privacy,null);
    await change('.dg-language','End',35);
    assert.equal(await page(q('.dg-p-history')+'.checked'),false);
    const draft=await w.pulse();
    assert.equal(draft.privacy,null);
    assert(draft.active && draft.id && !draft.overview && !draft.release);
    assert.equal(await page(q('.dg-p-head label')+'.innerText'),'Interface language');
    assert(await page(q('.dg-p-head')+'.hasAttribute("data-unsaved")'));
    assert(await page(q('.dg-language')+'.closest(".dg-privacy").lang==="en"'));
    assert.match(await page(q('.dg-intro')+'.innerText'),/default.*current.*log.*message text/i);
    assert.match(await page(q('.dg-port')+'.innerText'),/local.*port.*local programs.*control.*quit.*tray.*close/i);
    assert.match(await page(q('.dg-privacy')+'.innerText'),/clearing.*keeps.*original sessions/i);
    assert.equal(await page(q(cacheInfo)+'.getAttribute("aria-label")'),'Cache cleanup details');
    await click(cacheInfo);
    assert.match(await page(q(cacheNote)+'.innerText'),/first save.*next start.*rebuild/i);
    await change(cacheInfo,'Escape',27);
    assert.equal(await page(panel+'.host.lang'),'zh-CN');
    if(process.argv.includes('--capture')){
      await page("document.body.classList.add('dark')");
      await w.pulse();
      await new Promise(resolve=>setTimeout(resolve,240));
    }
    await shot('en');
    await click('.dg-p-apply');
    const req=(await w.pulse()).privacy;
    assert.deepEqual(req.value,{language:'en',content:false,pricing:false,history:false,retention:'memory'});
    await click('.hub-requests');
    assert(!(await w.pulse()).requests);
    assert(await visible('.hub-settings[aria-pressed=true]'));
    const local=await savePrivacy(runtime,{...req.value,reviewed:true},initial);
    assert.deepEqual(await initializePrivacy(runtime,'zh-CN'),local);
    assert.equal(await w.privacyReport(local,w.generation+1,req.ticket,'saved'),false);
    assert.equal(await w.privacyReport(local,w.generation,req.ticket+1,'saved'),false);
    const generation=w.generation;
    assert(await w.privacyReport(local,generation,req.ticket,'saved'));
    assert.equal(w.generation,generation+1);
    assert.equal(await page(panel+'.host.lang'),'en');
    assert.equal(await w.privacyReport(local,generation,req.ticket,'saved'),false);
    assert.equal(await page(q('.hub-dismiss')+'.getAttribute("aria-label")'),'Close DexGraft (Esc)');
    ok('language drafts never grant access and saved locale invalidates stale receipts');
    const now=await w.pulse();
    assert(now.active && !now.privacy);
    assert.equal(await page(q('.dg-p-result')+'.textContent'),'Choices saved.');
    assert(!await visible('.dg-draft') && !await visible('.save-state'));
    assert(await visible('.hub-tabs'));
    assert(await visible('.pt-rail'));
    for (const name of ['sidebar','quotaHistory','includeAgents','agentLive','priceUpdates']) {
      assert(await page(q('[name='+name+']')+'.disabled'));
      assert(!await page(q('[name='+name+']')+'.checked'));
    }
    await click('[data-module=display]');
    const priceLink='#pt-help-priceUpdates button';
    assert.match(await page(q(priceLink)+'?.innerText || ""'),/Privacy/);
    await page(q(priceLink)+'.click()');
    assert(await visible('[name=priceUpdates]'));
    await click(priceLink);
    assert(await page(panel+'.activeElement==='+q('.dg-p-pricing')));
    assert(!await page(q('.dg-p-pricing')+'.checked'));
    assert(!(await w.pulse()).privacy);
    await click('.dg-p-history');
    await change('.dg-p-retention','End',35);
    await click('.dg-p-content');
    await click('.dg-p-pricing');
    await click('.dg-p-apply');
    const all=(await w.pulse()).privacy;
    assert.deepEqual(all.value,{language:'en',history:true,content:true,pricing:true,retention:'30'});
    assert(await w.privacyReport(local,w.generation,all.ticket,'failed'));
    assert.match(await page(q('.dg-p-result')+'.textContent'),/Could not/);
    assert(await page(`(()=>{
      const error=${q('.dg-p-result.dg-error')},probe=document.createElement('span');
      probe.style.color='var(--error)';
      error.after(probe);
      try{return getComputedStyle(error).color===getComputedStyle(probe).color;}
      finally{probe.remove();}
    })()`));
    assert.equal(await page(q('.dg-p-history')+'.checked'),false);
    assert.equal(await page(q('.dg-p-pricing')+'.checked'),false);
    assert.equal(await page(q('.dg-p-retention')+'.value'),'memory');
    await click('.dg-p-clear');
    const clear=(await w.pulse()).privacy;
    assert.deepEqual(clear,{action:'clear',ticket:3});
    assert(await w.privacyReport(local,w.generation,clear.ticket,'cleared'));
    assert.match(await page(q('.dg-p-result')+'.textContent'),/cleared/);
    await click('.hub-home');
    const request=(await w.pulse()).overview;
    assert.equal(request.scope,'thread');
    assert.equal(request.includeAgents,false);
    assert.equal(await page(q('[data-opt=scope]')+'.innerText'),'Current session');
    assert.equal(await page(q('.hub-filters [data-opt=scope-device],.hub-filters [data-opt=scope-thread]')),null);
    assert(await visible('[data-opt=history-off]'));
    assert(!await visible('.hub-agents'));
    // Exercise the real overview, including missing prices and accessible names.
    const english=async name=>{
      const remaining=await page(`(()=>{
        const root=${panel}, out=[root.querySelector('.panel').innerText];
        for(const el of root.querySelectorAll('button,input,textarea,select,svg,[title],[aria-label],[aria-description],[data-help]')){
          if(!el.checkVisibility())continue;
          for(const attr of ['aria-label','aria-description','title','data-help','placeholder'])out.push(el.getAttribute(attr)||'');
        }
        return out.join(' ').replaceAll('简体中文','').match(/.{0,20}[\\u3400-\\u9fff].{0,22}/g)||[];
      })()`);
      assert.deepEqual(remaining,[],name);
      assert.equal(await page(q('.panel')+'.scrollWidth<='+q('.panel')+'.clientWidth+1'),true,name);
    };
    const time=Date.now(),at=new Date(time).toISOString();
    const usage={input:100000,cached:80000,write:5000,output:2500,reasoning:1200,total:102500};
    for(const [total,expected] of [[0,'0 tokens'],[1,'1 token'],[2,'2 tokens'],[47204509,'47,204,509 tokens']]){
      const row={input:total,cached:total,output:0,total};
      const single=currentOverview({responses:[{at,model:'test',usage:row}]},time,bundled.threshold);
      assert(await w.overview(request.ticket,single,(await w.pulse()).epoch));
      assert.equal(await page(q('[data-opt=metric-total]')+'.textContent'),'Tokens');
      const populated='.hub-cell[title$=" · '+expected+'"]';
      assert.equal(await page(q(populated)+'.title.split(" · ").at(-1)'),expected);
      assert.equal(await page(q(populated)+'.dataset.level'),total===0?'0':'4');
      const compact=total>1e6?'47.2M tokens':expected;
      assert.equal(await page(q('.hub-amount')+'.textContent'),compact);
      assert.equal(await page(q('.hub-heat-detail .hub-value')+'.textContent'),compact);
      assert.equal(await page(q('[data-opt=mix-day]')+'.value'),single.rows[0].day);
    }
    ok('English overview, daily bars and selected values preserve zero, one, plural and compact millions');
    const overview=currentOverview({responses:[{at,model:'gpt-6.3-astra',usage},{at,model:'unknown-model',usage}]},time,bundled.threshold);
    assert(await w.overview(request.ticket,priceOverview(overview,{...bundled,fx:7}), (await w.pulse()).epoch));
    assert.match(await page(q('.hub-price-card')+'.innerText'),/API estimate[\s\S]*Partially priced[\s\S]*Priced 1 \/ 2 responses[\s\S]*Price details/);
    assert.match(await page(q('.hub-price-card .hub-number')+'.title'),/Actual charges may differ/);
    const rowLayout=await page(`(()=>{
      const hub=${panel},rect=s=>hub.querySelector(s).getBoundingClientRect();
      const cards=[...hub.querySelectorAll('.hub-overview .hub-card')];
      const y=cards.map(c=>c.querySelector('.hub-number').getBoundingClientRect().top);
      return {width:rect('.hub-filters').width,delta:Math.max(...y)-Math.min(...y),
        exportGap:Math.abs(rect('.hub-periods').top-rect('.hub-filters .pt-export-menu').top)};
    })()`);
    if(rowLayout.width>=900)assert(rowLayout.delta<2 && rowLayout.exportGap<4,JSON.stringify(rowLayout));
    await click('[data-opt=scope-info]');
    assert.match(await page(q('.hub-note')+'.innerText'),/Only responses attributable[\s\S]*Monday[\s\S]*UTC[\s\S]*Includes cached input/);
    await english('English usage definitions and calendar rules');
    await click('[data-opt=scope-info]');
    assert.equal((await w.pulse()).settings.currency,start.settings.currency);
    assert.match(await page(q('.hub-price-card')+'.innerText'),start.settings.currency==='USD'?/\$0\.30/:/¥2\.11/);
    assert.match(await page(q('.hub-model .hub-sub')+'.textContent'),/response/i);
    await english('English overview and filters');
    const priorPrice={...priceOverview(overview,{...bundled,fx:7,priceError:true}),limited:true,stale:true,skipped:2};
    assert(await w.overview(request.ticket,priorPrice,(await w.pulse()).epoch));
    assert.equal(await page(q('.hub-partial')),null);
    await click('[data-opt=scope-info]');
    assert.match(await page(q('.hub-note')+'.innerText'),/Refresh failed.*previous results.*Partial data.*Skipped 2/);
    await click('[data-opt=scope-info]');
    assert.match(await page(q('.hub-price-card .hub-number')+'.title'),/Update failed.*previous data/);
    assert.match(await page(q('.hub-stamp')+'.innerText'),/Last success .*Refresh failed.*Partial data/);
    await english('English stale price and skipped records');
    assert(await w.overview(request.ticket,priceOverview(overview,{...bundled,fx:7}), (await w.pulse()).epoch));
    assert.equal(await page(q('.hub-partial')),null);
    await click('[data-opt=prices]');
    await english('English price details');
    assert.match(await page(q('.hub-prices')+'.innerText'),/Priced 1 \/ 2 responses[\s\S]*Token coverage 50%/);
    assert.match(await page(q('.hub-prices')+'.innerText'),/Est\. cache difference\s*[¥$]/);
    assert.match(await page(q('.hub-prices')+'.innerText'),/Missing model or price.*1 excluded/);
    assert.match(await page(q('.hub-prices')+'.innerText'),/Online updates off/);
    assert.match(await page(q('[data-opt=price-settings]')+'.innerText'),/Privacy/);
    assert.match(await page(q('.hub-prices')+'.innerText'),/Write charges stay the same[\s\S]*long rate[\s\S]*tool fees/);
    assert.match(await page(q('.hub-usage[data-view=daily] .hub-grid')+'.getAttribute("aria-label")'),/^Local time.*height/i);
    await shot('en-overview');
    const month=currentOverview({responses:[{at,model:'test',usage}]},time,bundled.threshold,{period:'30'});
    assert(await w.overview(request.ticket,month,(await w.pulse()).epoch));
    assert.match(await page(q('.hub-usage[data-view=calendar] .hub-grid')+'.getAttribute("aria-label")'),/^Local time.*intens/i);
    await english('English usage calendar and selected day');
    const samples=[0,20,40,60,100].map((input,i)=>{
      const day=new Date(time);
      day.setDate(day.getDate()-i);
      return {at:day.toISOString(),model:'test',usage:{input,cached:0,output:0,total:input}};
    });
    const calendar=currentOverview({responses:samples},time,bundled.threshold,{period:'30'});
    assert(await w.overview(request.ticket,calendar,(await w.pulse()).epoch));
    const originalDark=await page('document.body.classList.contains("dark")');
    try {
      for(const dark of [false,true]) {
        await page('document.body.classList.toggle("dark",'+dark+')');
        await w.pulse();
        assert.equal(await page(q('.panel')+'.classList.contains("dark")'),dark);
        for(const accent of ['blue','violet']) {
          await page(panel+'.host.dataset.accent='+JSON.stringify(accent));
          const cells=await checkContrast('.hub-usage[data-view=calendar] .hub-cell',30,'calendar');
          assert.deepEqual([...new Set(cells.map(c=>c.key))].sort(),['0','1','2','3','4']);
          assert(cells.some(c=>c.samples.length>1),'missing days retain their striped treatment');
        }
      }
    } finally {
      await page('document.body.classList.toggle("dark",'+originalDark+')');
      await w.pulse();
    }
    const mixed=currentOverview({responses:[...samples.slice(0,4),{...samples[2],model:'unknown'},
      {...samples[4],model:'unknown'}]},time,bundled.threshold,{period:'30'});
    const rates={test:{short:{input:1,cached:.1,output:2}}};
    assert(await w.overview(request.ticket,priceOverview(mixed,{...bundled,rates,fx:7}),(await w.pulse()).epoch));
    await click('[data-opt=metric-usd]');
    const distinctions=()=>page(`[getComputedStyle(${q('.hub-cell[data-sample=partial]')}).borderBottomStyle,
      getComputedStyle(${q('.hub-cell[data-sample=unpriced]')}).borderTopStyle,
      getComputedStyle(${q('.hub-cell[data-sample=zero]')}).borderTopStyle]`);
    assert.deepEqual(await distinctions(),['dotted','dashed','solid']);
    await checkContrast('.hub-cell[data-sample=partial],.hub-cell[data-sample=unpriced]',2,'calendar');
    try {
      await conn.send('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'active'}]});
      assert.deepEqual(await distinctions(),['dotted','dashed','solid']);
      assert.deepEqual(await page(`[getComputedStyle(${q('.hub-cell[aria-selected=true]')}).outlineWidth,
        getComputedStyle(${q('.hub-cell[data-sample=missing]')}).borderTopStyle,
        getComputedStyle(${q('.hub-cell[data-sample=zero]')}).borderTopStyle]`),['2px','dotted','solid']);
    } finally { await conn.send('Emulation.setEmulatedMedia',{features:[]}); }
    await click('[data-opt=metric-total]');
    ok('minimum text contrast for actions and selections '+minimum.action.toFixed(2)+':1, calendar '+minimum.calendar.toFixed(2)+
      ':1. Missing, zero, partial and unpriced days keep distinct treatments in forced colors');
    await click('[data-opt=compare]');
    const compare=(await w.pulse()).overview;
    assert.equal(compare.compare,true);
    assert.equal(compare.scope,'thread');
    assert.equal(compare.includeAgents,false);
    assert.equal(compare.scan,request.scan);
    const older=new Date(time);
    older.setDate(older.getDate()-8);
    const selected=currentOverview({responses:[{at,model:'alpha',usage},
      {at:older.toISOString(),model:'alpha',usage:{input:100,cached:0,output:1,total:101}},
      {at:older.toISOString(),model:'excluded',usage,agent:'PRIVATE'}]},time,bundled.threshold,compare);
    assert(await w.overview(compare.ticket,priceOverview(selected,bundled),(await w.pulse()).epoch));
    await english('English period comparison with history off');
    assert.equal(await page(q('[data-opt=distribution-projects]')),null);
    assert.equal(await page(q('.hub-card:nth-child(3) .hub-delta-badge')+'.textContent'),'+80pp');
    assert.equal(await page(q('.hub-comparison tbody')+'.rows.length'),6);
    assert.equal(await page(q('.hub-card:nth-child(3) .hub-previous')+'.innerText'),'Previous 0%');
    assert.equal(await page(q('.hub-compare-details')+'.open'),false);
    assert.equal(await page(q('.hub-compare-details > summary')+'.innerText'),'Comparison details');
    await click('[data-opt=compare-info]');
    assert.match(await page(q('.hub-comparison')+'.innerText'),/Both periods use the same filters and prices/);
    await english('English comparison rules');
    await click('[data-opt=compare-info]');
    await page(q('.hub-compare-details > summary')+'.focus()');
    for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',
      {type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,...(type==='keyDown'?{text:'\r'}:{})});
    assert.equal(await page(q('.hub-compare-details')+'.open'),true);
    assert(await page('[...'+q('.hub-comparison tbody')+'.rows].every(r=>r.cells.length===4)'));
    assert.match(await page(q('.hub-comparison')+'.innerText'),/Current[\s\S]*Previous[\s\S]*\+80 pp/);
    assert.equal(await page(q('.hub-comparison [data-metric=total] td:nth-child(3)')+'.innerText'),'101');
    await click('[data-opt=compare]');
    ok('English overview, price coverage, offline action, currency, daily bars and calendar labels');
    await click('.hub-stats');
    const detail=await w.pulse();
    const snapshot=sampleLog(detail.id).view(detail.statsQuery);
    snapshot.localStats={...snapshot.localStats,agentStatus:'off'};
    assert(await w.update(detail.id,snapshot,detail.settings,detail.epoch));
    assert.match(await page(q('.pt-stats')+'.innerText'),/Cross-session access is off/);
    assert.doesNotMatch(await page(q('.pt-stats')+'.innerText'),/正在汇总当前会话|Summarizing (the )?current session/i);
    assert.deepEqual(await page('[...'+panel+'.querySelectorAll(".pt-grain button")].map(el=>el.textContent)'),['Day','Week','Month']);
    await english('English session details');
    const clientLocale=await page('document.documentElement.lang');
    await page('document.documentElement.lang="en"');
    assert.equal(await page(q('.hub-home + .hub-requests')+'.textContent'),'Request analysis');
    await click('.hub-requests');
    {
      const {epoch,generation,requests}=await click.feature(w,'request-history');
      assert.equal(requests.scope,'thread');
      assert(await page(q('.rq-device')+'.disabled'));
      assert(await w.requestReport(generation,epoch,requests.ticket,{rows:[
        {at,configured:'demo',model:'demo',input:44,cached:20,output:10,total:54}]}));
      await click('.rq-row');
      assert.doesNotMatch(await page(q('.rq-detail')+'.innerText'),/Not reported|fingerprint|Returned model|Reroute|API estimate|Effort for turn/i);
      assert(!await visible('.rq-evidence') && !await visible('.rq-model'));
      assert.equal(await page(panel+'.querySelectorAll(".rq-cost").length'),0);
      assert(!await visible('.rq-route-flag'));
      assert(!(await w.pulse()).requests);
      await english('English request history without optional evidence');
      await click('.rq-refresh');
      const fresh=(await w.pulse()).requests;
      assert(await w.requestReport(generation,epoch,fresh.ticket,{rows:[
        {at,model:'demo',input:44,output:10,total:54,fingerprint:'fp_1234abcd'}]}));
      await click('.rq-row');
      assert.doesNotMatch(await page(q('.dg-requests')+'.innerText'),/cannot verify the actual model|model used by the server/i);
      await click('.rq-toolbar .pt-info');
      assert.match(await page(q('.dg-requests')+'.innerText'),/Usage records.*requested model.*model used by the server/i);
      await click('.rq-toolbar .pt-info');
      assert.doesNotMatch(await page(q('.rq-detail')+'.innerText'),/cannot verify model identity/i);
      assert.doesNotMatch(await page(q('.rq-detail')+'.innerText'),/system_fingerprint/);
      await click('.rq-detail .pt-info');
      assert.match(await page(q('.rq-detail')+'.innerText'),/system_fingerprint.*backend configuration.*cannot verify model identity/i);
      assert.equal(await page(panel+'.querySelectorAll(".rq-cache,.rq-cost").length'),0);
      if(await visible('.rq-more')){
        assert.equal(await page(q('.rq-more')+'.ariaExpanded'),'false');
        assert(!await visible('.rq-evidence'));
        await click('.rq-more');
        assert.equal(await page(q('.rq-more')+'.ariaExpanded'),'true');
      }
      assert(await visible('.rq-evidence'));
      assert.deepEqual(await page('[...'+q('.rq-evidence')+'.options].map(o=>o.value)'),['','fingerprint']);
      assert(await page(q('.rq-device')+'.disabled'));
      assert(!(await w.pulse()).requests);
      await english('English request history with a reported fingerprint');
    }
    await click('.hub-settings');
    assert(!(await w.pulse()).requests);
    for(const key of ['common','display','alerts','chats','thinking','config','updates','privacy']){
      await click('[data-module='+key+']');
      if(key==='common'){
        assert.deepEqual(await description('[name=enabled]'),['Enable statistics','When off, pauses data access. Preferences and the sidebar entry are kept.']);
        assert.equal(await page(q('#pt-help-enabled')+'.textContent'),'When off, pauses data access. Preferences and the sidebar entry are kept.');
        await click('.pt-option-group:has([name=hotkeys]) > .pt-info');
        assert.match(await page(q('.pt-option-group:has([name=hotkeys]) > .pt-info-note')+'.innerText'),
          /verified main Codex composer.*Alt\+Shift\+G.*Alt\+Shift\+Q.*with messages.*Alt\+Shift\+C.*Alt\+Shift\+S.*text composition/);
        await click('.pt-option-group:has([name=hotkeys]) > .pt-info');
      }
      if(key==='config'){
        assert.doesNotMatch(await page(q('.pt-options')+'.innerText'),/custom phrases.*budget.*clipboard/i);
        await click('.pt-diagnostics > summary');
        assert(await visible('.pt-diagnostics .hint'));
        await click('.pt-diagnostics > summary');
      }
      if(key==='updates'){
        const r=(await w.pulse()).release;
        assert.equal(await page(q('.pt-release-title strong')+'.textContent'),'DexGraft v'+PRODUCT_VERSION);
        assert.match(await page(q('.pt-release-versions')+'.innerText'),/Latest/);
        assert.match(await page(q('.pt-release-technical')+'.textContent'),/Running adapter/);
        assert((await page(q('.safety .hint')+'.textContent')).startsWith('DexGraft v'+PRODUCT_VERSION+' · Adapter v'+VERSION+' · '));
        assert(await w.releaseReport({status:'error',error:'UPDATE_NATIVE_REQUIRED'},w.generation,r.ticket));
        assert.match(await page(q('.pt-releases')+'.innerText'),/installer/i);
        assert(!await visible('.pt-release-foot'));
        await click('.pt-release-title .pt-info');
        assert.match(await page(q('.pt-release-foot')+'.innerText'),/GitHub.*signatures.*files.*local.*exports/i);
        assert.match(await page(q('.pt-release-autoCheck')+'.title'),/page.*channel.*12 hours/i);
        assert.match(await page(q('.pt-release-autoUpdate')+'.title'),/check.*download.*install.*same major/i);
        assert(await w.releaseReport({status:'current',policySupported:true,adapterCurrent:VERSION,autoCheck:true},w.generation,0));
        assert(await w.releaseReport({status:'current',policySupported:true,adapterCurrent:VERSION,autoCheck:true,
          current:PRODUCT_VERSION,latest:PRODUCT_VERSION,adapterInstalled:VERSION,adapterLatest:VERSION,
          notes:'# DexGraft v'+PRODUCT_VERSION+' · 副标题\n\n## 中文\n- 说明\n## English\n- Details here'},w.generation,0));
        await click('.pt-release-notes summary');
        assert.equal((await page(q('.pt-releases')+'.innerText')).split('v'+PRODUCT_VERSION).length,2);
        assert.match(await page(q('.pt-release-notes')+'.innerText'),/Details here/);
        assert.doesNotMatch(await page(q('.pt-release-notes')+'.innerText'),/English|副标题|说明/);
        await click('.pt-release-notes summary');
        await locate('Auto-download','.pt-release-policy-download');
        await locate('Update automatically','.pt-release-policy-install');
        await locate('Adapter details','.pt-release-diagnostics');
        assert.equal(await page(q('[data-module=updates] .pt-match-count')+'.textContent'),'1');
        await click('.pt-search-clear');
      }
      if(key==='thinking'){
        assert.equal(await page(q('.pt-module-title')+'.innerText'),'Personalization');
        assert.equal(await page(q('.dg-modified')+'.innerText'),'Modified only');
        assert(await visible('[name=keke]') && await visible('[name=thinkingLanguage]'));
        await click('.pt-advanced:not([hidden]) summary');
        assert.equal(await page(q('#pt-thinking-help')+'.innerText'),'Up to 48 characters per line');
        assert.equal(await page(q('.dg-word-restore')+'.textContent'),'Restore saved phrases');
        const saved=(await w.pulse()).settings;
        await change('[name=thinkingInterval]','End',35);
        await click('.dg-modified');
        await search('Playful thinking');
        await english('modified preferences and search');
        assert.equal(await page(q('.dg-changes tr[data-key=thinkingInterval] td')+'.innerText'),'15 s');
        assert.deepEqual(await page('[...'+q('.dg-changes tr')+'.children].map(c=>c.innerText)'),['Preference','Current','Default']);
        await click('.pt-sec-reset');
        assert.deepEqual((await w.pulse()).settings,saved);
        await click('.pt-search-clear');
        await click('.dg-modified');
      }
      if(key==='chats'){
        const g=w.generation, request=(await w.pulse()).limits;
        assert.deepEqual(request,{action:'read',ticket:1});
        assert(await w.chatLimitsActive(g,1));
        const response={context:150000,agents:null,secret:'PRIVATE',resolvedContext:128000,resolvedAgents:2,overridden:true};
        assert.equal(await w.chatLimitsReport(g+1,1,response),false);
        assert.equal(await w.chatLimitsReport(g,2,response),false);
        assert(await w.chatLimitsReport(g,1,response));
        const context='.dg-limit-context',agents='.dg-limit-agents',save='.dg-limit-save';
        const type=async(selector,text)=>{
          await page(q(selector)+'.select()');
          if (text) await conn.send('Input.insertText',{text});
          else await change(selector,'Backspace',8);
        };
        assert.equal(await page(q(context)+'.value'),'150000');
        assert.equal(await page(q(agents)+'.placeholder'),'No user value');
        assert.match(await page(q('.dg-limits > .hint')+'.innerText'),/config\.toml.*clear.*save.*override/i);
        assert.match(await page(q('.dg-limit-scenes')+'.innerText'),/Draft presets.*window and agent limits.*compaction threshold stays unchanged.*Save to apply/);
        assert(!await visible('#pt-help-limit-agents'));
        assert(await w.update(detail.id,{...snapshot,context:{tokens:3000,capacity:90000,percent:3.33,at}},detail.settings,detail.epoch));
        assert.match(await page(q('#dg-read-context')+'.innerText'),/User setting 150,000.*Resolved by Codex 128,000.*Overridden.*Reported by this chat 90,000/);
        assert.doesNotMatch(await page(q('.dg-limits')+'.innerText'),/PRIVATE/);
        const scene=n=>'.dg-limit-scenes button:nth-child('+n+')';
        assert(!await visible('.dg-limit-compactLimit'));
        await page(q(scene(1))+'.click()');
        assert.equal(await page(q(context)+'.value'),'150000');
        for (const [n,window,count] of [[1,'','4'],[2,'272000','6'],[3,'400000','12']]) {
          await click(scene(n));
          assert.equal(await page(q(context)+'.value'),window);
          assert.equal(await page(q(agents)+'.value'),count);
          assert.equal((await w.pulse()).limits,null);
        }
        assert(!await visible('.dg-limit-presets button[data-value="1000000"]'));
        assert.equal(await page(q('.dg-limit-context ~ details summary')+'.innerText'),'Common values');
        await click('.dg-limit-context ~ details summary');
        await click('.dg-limit-presets button[data-value="1000000"]');
        assert.equal(await page(q(context)+'.value'),'1000000');
        const conversion='.dg-limit-context ~ .dg-limit-conversion';
        assert.equal(await page(q(conversion)+'.textContent'),'≈ 1M');
        await type(context,'272000');
        assert.equal(await page(q(conversion)+'.textContent'),'≈ 272K');
        await type(context,'01');
        assert(!await visible(conversion));
        assert(await page(q(save)+'.disabled'));
        await click('.dg-limit-context ~ details .dg-limit-presets button:last-child');
        assert.equal(await page(q(context)+'.value'),'');
        assert(!await visible(conversion));
        await click('.dg-limit-agents ~ details summary');
        await click('.dg-limit-presets button[data-value="8"]');
        assert.equal(await page(q(agents)+'.value'),'8');
        assert.equal((await w.pulse()).limits,null);
        await click('.dg-limit-discard');
        assert.equal(await page(q(context)+'.value'),'150000');
        await type(agents,'16');
        assert.match(await page(q('#dg-read-agents')+'.innerText'),/Saved Unset.*Draft 16/);
        assert(await visible('#pt-help-limit-agents'));
        assert.match(await page(q('#pt-help-limit-agents')+'.innerText'),/excludes.*primary agent.*increase usage/i);
        await checkBar('.dg-limit-actions');
        assert.match(await page(q('#dg-read-agents')+'.innerText'),/up to 12/);
        await click('[data-module=display]');
        assert(await visible('[data-module=chats].dg-unsaved'));
        assert(await visible('.dg-chat-draft'));
        await click('[data-module=config]');
        await click('.pt-reload');
        assert(!(await w.pulse()).action && !(await w.pulse()).limits);
        await click('.hub-stay');
        assert(await visible('[data-module=chats].dg-unsaved'));
        assert.match(await page(q('#dg-read-agents')+'.innerText'),/Draft 16/);
        await click('[data-module=display]');
        assert.match(await page(q('.dg-chat-draft')+'.innerText'),/Unsaved chat settings.*subagent/i);
        assert(await page(q(picker)+'.disabled'));
        assert.match(await page(q('#dg-language-status')+'.innerText'),/pending edits/);
        assert.match(await page(q('#pt-help-speedMode')+'.innerText'),/Analyze context composition/);
        await click('#pt-help-speedMode button');
        assert(await visible('.dg-p-content'));
        assert(!await page(q('.dg-p-content')+'.checked'));
        await change('.dg-language','Home',36);
        await click('.dg-p-apply');
        assert.match(await page(q('.dg-p-result')+'.innerText'),/先保存或放弃对话草稿/);
        assert.equal((await w.pulse()).privacy,null);
        await click('.dg-p-discard');
        await click('[data-module=chats]');
        assert.equal(await page(q(agents)+'.value'),'16');
        assert.equal((await w.pulse()).limits,null);
        await click('.dg-limit-discard');
        assert(!await visible('.dg-chat-draft'));
        assert.equal(await page(q(agents)+'.value'),'');
        assert(await page(q(save)+'.disabled'));
        for(const invalid of ['0','-1','1.2','1e4','9007199254740992']){
          await type(agents,invalid);
          assert(await page(q(save)+'.disabled'));
          assert.equal(await page(q(agents)+'.getAttribute("aria-invalid")'),'true');
        }
        await type(agents,'7');
        await type(context,'');
        assert(!await page(q(save)+'.disabled'));
        await page(q(save)+'.click()');
        assert.equal((await w.pulse()).limits,null);
        await click(save);
        assert.deepEqual((await w.pulse()).limits,{action:'save',ticket:2,context:null,agents:7});
        assert(await page(q(agents)+'.disabled'));
        assert(await w.chatLimitsReport(g,2,{context:null,agents:7,resolvedContext:170000,disabled:true,overridden:true}));
        assert.match(await page(q('#dg-read-context')+'.innerText'),/Unset.*170,000/);
        assert.match(await page(q('#dg-read-agents')+'.innerText'),/disabled/);
        assert.match(await page(q('.dg-limits')+'.innerText'),/Removed your overrides for cleared fields.*saved and verified/);
        assert.equal(await w.chatLimitsReport(g,2,response),false);
        await type(context,'500000');
        await click(save);
        assert(await w.chatLimitsReport(g,3,{stale:true}));
        assert.match(await page(q('.dg-limits')+'.innerText'),/Reload before editing/);
        assert(await page(q(save)+'.disabled'));
        await click('.dg-limit-read');
        assert.deepEqual((await w.pulse()).limits,{action:'read',ticket:4});
        ok('trusted Codex chat settings, default removal, validation, receipts and stale write protection');
      }
      if(key==='config'){
        const obj=JSON.parse(await downloadPreferences(conn,click));
        assert.equal(obj.version,1);
        assert(!('language' in obj.settings||'privacy' in obj.settings||'agents' in obj.settings||'model_context_window' in obj.settings));
        assert.equal(await w.chatLimitsActive(w.generation,4),false);
        assert.equal(await w.chatLimitsReport(w.generation,4,{context:null,agents:5}),false);
        assert.equal(obj.settings.scope,detail.settings.scope);
        await w.evaluate(`Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async s=>{
          if(globalThis.prefSample)throw Error('denied');globalThis.prefSample=s;
        }}}),true`);
        try {
          await page(q('.pt-copy-settings')+'.click()');
          assert(await w.evaluate('!globalThis.prefSample'));
          await click('.pt-copy-settings');
          assert.deepEqual(JSON.parse(await w.evaluate('prefSample')),obj);
          assert(!await visible('.transfer textarea'));
          await click('.pt-copy-settings');
          assert.match(await page(q('.transfer')+'.innerText'),/Ctrl\+C/);
          assert.equal(await page(q('.transfer textarea')+'.selectionStart'),0);
          assert(await page(q('.transfer textarea')+'.selectionEnd==='+q('.transfer textarea')+'.value.length'));
        } finally {await w.evaluate('delete navigator.clipboard,delete globalThis.prefSample');}
        await click('.import');
        assert.match(await page(q('.transfer')+'.innerText'),/Confirm import/);
      }
      await english('English '+key);
    }
    await page('document.documentElement.lang='+JSON.stringify(clientLocale));
    ok('English settings, maintenance, import preview, native incompatibility and accessible controls');
    await click('[data-module=common]');
    await locate('Budget','[data-ux=budgetEnabled]');
    await locate('Auto-compaction','.dg-limit-read');
    await search('调试端口');
    assert(await visible('.dg-port[data-match=true]'));
    await search('48 characters');
    assert(await visible('#pt-thinking-help'));
    assert(await visible('[name=thinkingCustom]'));
    await search('Dynamic estimate');
    assert(await visible('[name=speedMode]'));
    await search('ring diameter');
    assert.equal(await page(q('[data-module=display]')+'.getAttribute("aria-pressed")'),'true');
    await change('.pt-search input','Escape',27);
    assert.equal(await page(q('.pt-search input')+'.value'),'');
    assert(await visible('.hub-settings'));
    await conn.send('Emulation.setDeviceMetricsOverride',{width:400,height:680,deviceScaleFactor:1.5,mobile:false});
    await page("document.body.classList.add('dark');document.documentElement.style.zoom='1.25'");
    await w.pulse();
    await new Promise(resolve=>setTimeout(resolve,160));
    await english('narrow display controls at 125% zoom');
    await click('[data-module=chats]');
    await english('narrow chat limits at 125% zoom');
    const reread=(await w.pulse()).limits;
    assert.deepEqual(reread,{action:'read',ticket:5});
    assert(await w.chatLimitsReport(w.generation,5,{context:210000,agents:10,resolvedAgents:10,resolvedContext:210000}));
    await search('Auto-compaction');
    assert(!await visible('[data-module=chats]'));
    assert(!await visible('.dg-limit-compactLimit'));
    assert(!(await w.pulse()).limits);
    await change('.pt-search input','Escape',27);
    assert.equal(await page(q('.dg-limit-context')+'.value'),'500000');
    assert.equal(await page(q('.dg-limit-agents')+'.value'),'10');
    assert.equal((await page(q('#dg-read-context')+'.innerText')).match(/210,000/g)?.length,1);
    assert.match(await page(q('.dg-limits')+'.innerText'),/Unsaved chat settings.*Closing.*discards.*draft/);
    await english('reconciled values and pending draft on a narrow screen');
    await checkBar('.dg-limit-actions');
    // Exercise the timeout with a controlled timer in this isolated world.
    await w.evaluate(`(()=>{const original=setTimeout;
      globalThis.setTimeout=(fn,ms,...args)=>{
        if(ms===24000){globalThis.expireChat=fn;globalThis.setTimeout=original;return;}
        return original(fn,ms,...args);
      };return true;})()`);
    await click('.dg-limit-save');
    assert.deepEqual((await w.pulse()).limits,{action:'save',ticket:6,context:500000,agents:10});
    assert(await w.evaluate('(globalThis.expireChat(),delete globalThis.expireChat)'));
    assert.equal((await w.pulse()).limits,null);
    assert(await page(q('.dg-limit-save')+'.disabled'));
    assert(!await page(q('.dg-limit-read')+'.disabled'));
    assert.match(await page(q('.dg-limits')+'.innerText'),/Could not verify/);
    assert.equal(await w.chatLimitsReport(w.generation,6,{context:1,agents:2}),false);
    await click('.dg-limit-read');
    assert(await w.chatLimitsReport(w.generation,7,{context:500000,agents:10,supportsCompactLimit:true,
      compactLimit:null,resolvedCompactLimit:180000}));
    assert(!await visible('.dg-limit-discard'));
    assert(await page(q('.dg-limit-save')+'.disabled'));
    await english('optional compact limit and presets');
    assert.match(await page(q('#dg-read-compactLimit')+'.innerText'),/Unset.*180,000/);
    await click('.dg-limit-compactLimit ~ details summary');
    await click('.dg-limit-presets button[data-value="340000"]');
    assert.equal(await page(q('.dg-limit-compactLimit ~ .dg-limit-conversion')+'.textContent'),'≈ 340K');
    await click('.dg-limit-scenes button:nth-child(2)');
    assert.equal((await w.pulse()).limits,null);
    await click('.dg-limit-save');
    assert.deepEqual((await w.pulse()).limits,{action:'save',ticket:8,context:272000,agents:6,compactLimit:340000});
    assert(await w.chatLimitsReport(w.generation,8,{context:272000,agents:6,supportsCompactLimit:true,
      compactLimit:340000,resolvedCompactLimit:340000}));
    assert(await visible('.dg-threshold') && await visible('.dg-adjust'));
    assert.equal(await page(q('.dg-limit-scenes button:nth-child(2)')+'.ariaPressed'),'true');
    await page(q('.dg-adjust')+'.click()');
    assert.equal(await page(q('.dg-limit-compactLimit')+'.value'),'340000');
    await click('.dg-adjust');
    assert.equal(await page(q('.dg-limit-compactLimit')+'.value'),'230000');
    assert.equal((await w.pulse()).limits,null);
    assert(!await visible('.dg-threshold'));
    await click('.dg-limit-discard');
    assert.equal(await page(q('.dg-limit-compactLimit')+'.value'),'340000');
    await click('.dg-limit-compactLimit ~ details .dg-limit-presets button:last-child');
    await click('.dg-limit-save');
    assert.deepEqual((await w.pulse()).limits,{action:'save',ticket:9,context:272000,agents:6,compactLimit:null});
    assert(await w.chatLimitsReport(w.generation,9,{stale:true}));
    await click('.dg-limit-read');
    assert(await w.chatLimitsReport(w.generation,10,{context:272000,agents:6,supportsCompactLimit:false}));
    assert(!await visible('.dg-limit-compactLimit'));
    assert(!await visible('.dg-limit-discard'));
    assert(await page(q('.dg-limit-save')+'.disabled'));
    ok('presets change drafts only and compact limits follow supported CLI schemas');
    ok('resolved settings and chat reports stay distinct, drafts survive conflicts and timeouts require a read');
    await click('[data-module=privacy]');
    await english('narrow dark privacy controls');
    // The native pane uses the same categories without the centering attribute.
    for(const centered of [true,false]){
      const rows=await page(`(()=>{
        const root=${panel}, box=root.querySelector('.panel'), hub=box.dataset.hub;
        if(!${centered}) delete box.dataset.hub;
        try {
          const buttons=[...root.querySelectorAll('.categories button')];
          return buttons.map(b=>[b.offsetLeft,b.offsetTop,b.scrollWidth<=b.clientWidth+1]);
        } finally {box.dataset.hub=hub;}
      })()`);
      assert.equal(rows.length,8);
      if(centered){
        assert(new Set(rows.map(r=>r[1])).size>1,JSON.stringify(rows));
        assert(await page(`(()=>{const group=${q('.categories')},nav=group.getBoundingClientRect();
          return group.scrollWidth<=group.clientWidth && [...group.children].every(b=>{
            const r=b.getBoundingClientRect();
            return b.checkVisibility() && r.left>=nav.left-1 && r.right<=nav.right+1 && r.top>=nav.top-1 && r.bottom<=nav.bottom+1;
          });
        })()`),'all categories wrap inside the narrow Hub');

        for(const [key,code,index] of [['End',35,7],['Home',36,0]]){
          await change('.categories button',key,code);
          assert(await page(`(()=>{
            const group=${q('.categories')},b=group.children[${index}],rect=b.getBoundingClientRect(),r=group.getBoundingClientRect();
            return b.matches(':focus') && rect.left>=r.left-1 && rect.right<=r.right+1;
          })()`));
        }
      }else{
        assert(rows.every((r,i)=>r[0]===rows[i%3][0]),JSON.stringify(rows));
        assert.equal(new Set(rows.map(r=>r[0])).size,3,JSON.stringify(rows));
        assert.equal(new Set(rows.map(r=>r[1])).size,3,JSON.stringify(rows));
      }
      assert(rows.every(r=>r[2]),JSON.stringify(rows));
    }
    ok('eight categories wrap and support keyboard navigation in the narrow Hub and retain three columns in the embedded pane');
    assert.equal(await page(q('.dg-p-clear')+'.closest("label")'),null);
    await click('[data-module=display]');
    await locate('Interface language',picker);
    assert(await page(q(picker)+'.matches(":focus")'));
    await search('first save');
    await click('.pt-search-clear');
    assert(await page(`(()=>{
      const tab=${q('[data-module=privacy]')}.getBoundingClientRect(),nav=${q('.categories')}.getBoundingClientRect();
      return tab.left>=nav.left-1 && tab.right<=nav.right+1;
    })()`),'selected settings tab stays visible after clearing a narrow search');
    assert.equal((await w.pulse()).privacy,null);
    await shot('en-narrow');
    await change('.dg-language','Home',36);
    await checkBar('.dg-p-actions');
    const preview=await w.pulse();
    assert(!preview.privacy && preview.active);
    await click('.dg-p-apply');
    const reverse=(await w.pulse()).privacy;
    assert.deepEqual(reverse.value,{...req.value,language:'zh-CN'});
    assert(await w.privacyReport({...local,language:'zh-CN'},w.generation,reverse.ticket,'saved'));
    assert.equal(await page(panel+'.host.lang'),'zh-CN');
    assert.equal(await page(q('.hub-home')+'.textContent'),'概览');
    assert.equal(await page(q('.dg-p-history')+'.checked'),false);
    await click('.hub-home');
    await click('.hub-stats');
    const back=await w.pulse();
    assert(detail.statsQuery.from && detail.statsQuery.to,'a loaded calendar scope carries into analysis');
    assert.deepEqual([back.statsQuery.from,back.statsQuery.to],['',''],'new generation starts without the old scope');
    assert(await w.update(back.id,snapshot,back.settings,back.epoch));
    assert.match(await page(q('.pt-stats')+'.innerText'),/正在汇总当前会话/,'late data cannot satisfy another filter');
    const fresh=sampleLog(back.id).view(back.statsQuery);
    fresh.localStats.agentStatus='off';
    assert(await w.update(back.id,fresh,back.settings,back.epoch));
    assert.match(await page(q('.pt-stats')+'.innerText'),/跨会话读取已关闭/);
    assert.doesNotMatch(await page(q('.pt-stats')+'.innerText'),/正在汇总当前会话/);
    ok('English search, Escape, dark narrow 125% zoom and Chinese round trip with identical grants');
    assert.equal(await page(q('.panel')+'.scrollWidth<='+q('.panel')+'.clientWidth+1'),true);
    ok('privacy opt-outs, bilingual choices, trusted clicks, stale acknowledgments and cache clear');
    await click('.hub-settings');
    await click('[data-module=privacy]');
    await click('.dg-p-history');
    const beforeRevocation=await w.pulse();
    assert(await visible('[data-module=privacy].dg-unsaved'));
    assert.equal(await w.mount(),false);
    assert(await visible('.hub-leave'));
    await click('.hub-stay');
    assert.equal((await w.pulse()).generation,beforeRevocation.generation);
    await unlink(join(runtime,'privacy.json'));
    const missing=await initializePrivacy(runtime,'zh-CN');
    w.config={...saved,privacy:missing};
    assert(await w.mount());
    const paused=await w.pulse();
    assert.equal(paused.generation,beforeRevocation.generation+1);
    assert(!await visible('.hub-leave'));
    assert(!await visible('[data-module=privacy].dg-unsaved'));
    ok('revocation always replaces a guarded draft with a paused page');
    assert(!paused.active && !paused.id && !paused.overview && !paused.privacy);
    assert(!await visible('.panel'));
    await click('.entry');
    assert.match(await page(q('.dg-intro')+'.innerText'),/统计已暂停.*找不到隐私设置文件.*当前会话.*日志.*正文/);
    assert(await visible('.pt-rail'));
    assert(!await visible('.hub-tabs'));
    await click('.dg-p-apply');
    const retry=(await w.pulse()).privacy;
    assert.deepEqual(retry.value,{...req.value,language:'zh-CN'});
    const recovered=await savePrivacy(runtime,{...retry.value,reviewed:true},missing);
    // As in the watch loop, advance the controller's policy only after the
    // durable write. A stale receipt must not activate any renderer capability.
    w.config.privacy=recovered;
    assert(!await w.privacyReport(recovered,w.generation,retry.ticket+1,'saved'));
    assert(!w.mountedPrivacy.reviewed);
    assert(await w.privacyReport(recovered,w.generation,retry.ticket,'saved'));
    const resumed=await w.pulse();
    assert(resumed.active && resumed.id && resumed.epoch>paused.epoch);
    assert.equal(resumed.generation,paused.generation,'same-language recovery does not require a remount');
    assert.deepEqual(w.mountedPrivacy,recovered);
    assert(await visible('.hub-tabs'));
    await click('.hub-requests');
    const restored=await click.feature(w,'request-history');
    assert.equal(restored.generation,paused.generation);
    assert.equal(restored.requests?.scope,'thread');
    assert(await visible('.rq-thread') && await page(q('.rq-thread')+'.ariaPressed==="true"'));
    assert(await page(q('.rq-device')+'.disabled'));
    await page(q('.rq-device')+'.click()');
    assert.deepEqual((await w.pulse()).requests,restored.requests);
    ok('same-language recovery restores local feature delivery without granting cross-session access');
    await w.remove();
    await writeFile(join(runtime,'privacy.json'),'damaged');
    w.config={...saved,privacy:await initializePrivacy(runtime,'zh-CN')};
    await w.mount();
    assert(!(await w.pulse()).active);
    await click('.entry');
    assert.match(await page(q('.dg-intro')+'.textContent'),/privacy\.json/);
    assert(await page(q('.dg-p-apply')+'.disabled'));
    assert(await page(q('.dg-p-history')+'.disabled'));
    ok('missing privacy file pauses reading and permits manual recovery, damaged file blocks changes');
    await w.remove();
    w.config={...saved,privacy:initial};
    await w.mount();
    await click.settings();
    await click('[data-module=privacy]');
    await click('.dg-p-history');
    await click('.dg-p-apply');
    const restricted=(await w.pulse()).privacy;
    assert.deepEqual(restricted.value,{language:'zh-CN',history:false,retention:'memory',content:true,pricing:true});
    assert(await w.privacyReport({...restricted.value,reviewed:true},w.generation,restricted.ticket,'cleanup-failed'));
    assert(await visible('.dg-p-result.dg-error'));
    assert.match(await page(q('.dg-p-result')+'.innerText'),/已保存.*清理未完成.*权限.*重试/);
    assert(!await page(q('.dg-p-history')+'.checked'));
    assert(await page(q('.dg-p-apply')+'.disabled'));
    assert.equal((await w.pulse()).privacy,null);
    w.config={...w.config,privacy:{...restricted.value,reviewed:true}};
    await click('[data-module=config]');
    await click('.pt-reload');
    assert.equal((await w.pulse()).action,'reload');
    assert(await w.mount());
    await click.settings();
    await click('[data-module=privacy]');
    assert.match(await page(q('.dg-p-result')+'.innerText'),/已保存.*清理未完成.*权限.*重试/);
    assert(!(await w.pulse()).privacy);
    await click('.dg-p-history');
    await click('.dg-p-apply');
    const rejected=(await w.pulse()).privacy;
    assert(await w.privacyReport(w.config.privacy,w.generation,rejected.ticket,'failed'));
    await click('[data-module=config]');
    await click('.pt-reload');
    assert.equal((await w.pulse()).action,'reload');
    assert(await w.mount());
    await click.settings();
    await click('[data-module=privacy]');
    assert.match(await page(q('.dg-p-result')+'.innerText'),/操作未完成.*原选择保留/);
    assert(!await page(q('.dg-p-history')+'.checked'));
    assert(!(await w.pulse()).privacy);
    await click('.dg-p-history');
    await click('[data-module=config]');
    await click('.pt-reload');
    await click('.hub-discard');
    assert.equal((await w.pulse()).action,'reload');
    await click('[data-module=privacy]');
    assert(!await page(q('.dg-p-history')+'.checked'));
    await click('.dg-p-history');
    assert.equal(await w.mount(),false,'a new draft during delayed reload needs its own confirmation');
    await click('.hub-discard');
    assert.equal((await w.pulse()).action,'reload');
    assert(await w.mount());
    assert(!(await w.pulse()).privacy);
    ok('privacy keeps access and port notices visible, keyboard cache details and partial cleanup failures distinct');
    await click.settings();
    await click('[data-module=config]');
    await click('.pt-import-toggle');
    await conn.send('Input.insertText',{text:'{ "version": 1'});
    await click('[data-module=display]');
    assert(await page(q(picker)+'.disabled'));
    assert(!(await w.pulse()).privacy);
    await click('[data-module=config]');
    assert.equal(await page(q('#pt-import-json')+'.value'),'{ "version": 1');
    await click('.pt-import-toggle');
    await click('[data-module=display]');
    await page(q(picker)+'.value="en";'+q(picker)+'.dispatchEvent(new Event("change"))');
    assert.equal((await w.pulse()).privacy,null);
    assert.equal(await page(q(picker)+'.value'),'zh-CN');
    await page(q('.dg-p-history')+'.checked=true');
    await change(picker,'End',35);
    const attempt=(await w.pulse()).privacy;
    assert.deepEqual(attempt.value,{...restricted.value,language:'en'});
    assert(await page(q(picker)+'.disabled'));
    assert(await w.privacyReport(w.config.privacy,w.generation,attempt.ticket,'failed'));
    assert.equal(await page(q(picker)+'.value'),'zh-CN');
    assert.match(await page(q('#dg-language-status')+'.innerText'),/操作未完成/);
    await change(picker,'End',35);
    const next=(await w.pulse()).privacy;
    assert.deepEqual(next.value,attempt.value);
    assert(next.ticket>attempt.ticket);
    assert(!await w.privacyReport(w.config.privacy,w.generation,attempt.ticket,'failed'));
    assert(await w.privacyReport({...next.value,reviewed:true},w.generation,next.ticket,'saved'));
    assert.equal(await page(panel+'.host.lang'),'en');
    assert(await visible('[data-module=display][aria-pressed=true]'));
    assert(await page(q(picker)+'.matches(":focus")'));
    assert(!await page(q('.dg-p-history')+'.checked'));
    assert(!(await w.pulse()).privacy);
    ok('Display switches language directly with saved grants only, draft protection and matched receipts');
  } finally {
    await w.remove();
    await page('document.getElementById("pt-test-rail")?.remove()');
    await page("document.body.classList.remove('dark');document.documentElement.style.zoom=''");
    await conn.send('Emulation.clearDeviceMetricsOverride');
    w.config=saved;
  }
}
