import assert from 'node:assert/strict';

// Runs only in browser.mjs's verified, disposable fixture. No watch loop or settings writes.
export async function checkSmoke({widget,conn,page,click,ok,panel,query,A,data,checkNoStatusFooter,quick=false}) {
  const saved=widget.config;
  const editor='document.querySelector("form [contenteditable=true]")';
  const original=await page(editor+'.textContent');
  const draft='未发送的测试草稿';
  const settings={...saved.settings,quota:true};
  const snapshot={...data,
    speed:{latest:{at:data.asOf,model:data.model,output:500,durationMs:20000,rate:25}},
    windows:[{id:'codex',plan:'test',at:data.asOf,windows:[{name:'primary',minutes:300,
      usedPct:30,remainingPct:70,resetsAt:new Date(Date.now()+3600000).toISOString()}]}]};
  const q=selector=>panel+'.querySelector('+JSON.stringify(selector)+')';
  async function checkPopover(button,name,selector,reading,end) {
    await click(button);
    await checkNoStatusFooter();
    const result=await page(`(()=>{
      const box=${q('.panel')}, value=${q(selector)}, control=${q(end)};
      const r=box.getBoundingClientRect();
      return {name:box.dataset.page,open:box.matches(':popover-open'),compact:box.dataset.compact,
        value:value?.checkVisibility()?value.textContent:null,
        menu:[...box.querySelectorAll('.content .stats-tab,.content .quota-tab,.content .configure,.pt-pop-foot')]
          .some(el=>el.checkVisibility()),
        timing:!!box.querySelector('.pt-time-detail') || box.innerText.includes('计时说明'),
        fits:r.left>=0 && r.top>=0 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1 &&
          box.scrollWidth<=box.clientWidth+1,
        gap:control?.checkVisibility()?box.scrollHeight-(control.getBoundingClientRect().bottom-r.top-
          box.clientTop+box.scrollTop):null};
    })()`);
    const info=name+' '+JSON.stringify(result);
    assert(result?.open && result.name===name && result.compact==='true' && result.fits,info);
    assert(result.value?.includes(reading),info);
    assert.equal(result.menu,name==='quota',info);
    assert(!result.timing,info);
    // Measure from the final data block to catch an empty row left by a removed menu.
    assert(result.gap!==null && result.gap>=-1 && result.gap<=16,info);
    ok(name+' popover shows its reading, fits the viewport and ends at '+end);
  }
  try {
    if (!quick) {
      await conn.send('Emulation.setDeviceMetricsOverride',{width:443,height:890,deviceScaleFactor:1,mobile:false});
      widget.config={...saved,settings};
    }
    await page(editor+'.textContent='+JSON.stringify(draft));
    assert(await widget.mount());
    const start=await widget.pulse();
    assert(start.mounted && start.active && start.kind==='composer' && start.id===A);
    assert(await widget.update(A,quick?data:snapshot,start.settings,start.epoch));
    assert.equal(await page(q('.ring')+'.style.getPropertyValue("--fill")'),'25%');
    ok('composer mounts and renders the fixture context reading');
    if (!quick) {
      await checkPopover('.entry','overview','.context-summary','25%','.pt-ctx-foot');
      const copy='.pt-ctx-foot .pt-copy-btn';
      assert(await page(q(copy)+'?.checkVisibility()'));
      assert.equal(await page(q(copy)+'.ariaLabel'),'复制会话摘要');
      // Clipboard stays in the disposable isolated world, including error paths.
      await widget.evaluate(`(()=>{
        globalThis.copyLog=[];
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
          async writeText(text){copyLog.push(text); if(copyLog.length===2)throw Error('DENIED');}
        }});
      })()`);
      try {
        await page(q(copy)+'.click()');
        assert.deepEqual(await widget.evaluate('copyLog'),[]);
        await click(copy);
        const writes=await widget.evaluate('copyLog');
        assert.equal(writes.length,1);
        assert.match(writes[0],/^> Codex 会话摘要.*fixture.*12,500.*25\.0 tok\/s/);
        assert(!writes[0].includes(A) && !writes[0].includes(draft));
        assert.equal(await page(q(copy)+'.dataset.copied'),'true');
        await click(copy);
        assert.equal(await page(q('.pt-brief-result')+'.innerText'),'无法访问剪贴板');
        assert.equal(await page(editor+'.textContent'),draft);
      } finally {await widget.evaluate('delete navigator.clipboard,delete globalThis.copyLog');}
      await click('.pt-ctx-settings');
      assert(await page(q('[name=ringSize]')+'.matches(":focus")'));
      assert(!await page(q('.prefs .configure')+'.checkVisibility()'));
      for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      assert(await page(q('.pt-ctx-settings')+'.matches(":focus")'));
      await click('.pt-ctx-settings');
      await click('.hub-return');
      assert(await page(q('.pt-ctx-settings')+'.matches(":focus")'));
      await checkPopover('#pt-speed','speed','.pt-speed-value','25.0','.pt-speed-foot');
      const history='.pt-speed-details-link',gear='.pt-speed-settings';
      assert(await page(q(history)+'.checkVisibility() && '+q(gear)+'.checkVisibility()'));
      await page(q(history)+'.focus()');
      assert(await widget.update(A,snapshot,start.settings,start.epoch));
      assert(await page(panel+'.activeElement==='+q(history)));
      await page(q(history)+'.click();'+q(gear)+'.click()');
      assert(await page(q('.pt-velocity')+'.checkVisibility()'));
      await click(history);
      assert.equal(await page(q('.panel')+'.dataset.hub'),'stats');
      assert(await page(q('.hub-motion .speed-details')+'.matches(":focus")'));
      assert.equal((await widget.pulse()).statsQuery,null);
      await click('.hub-return');
      assert(await page(q('.pt-velocity')+'.checkVisibility()'));
      assert(await page(q(history)+'.matches(":focus")'));
      await click(gear);
      assert.equal(await page(q('.panel')+'.dataset.hub'),'settings');
      assert(await page(q('[name=speedMode]')+'.matches(":focus")'));
      await click('.hub-return');
      assert(await page(q('.pt-velocity')+'.checkVisibility()'));
      assert(await page(q(gear)+'.matches(":focus")'));
      const delayed='.pt-speed-foot .pt-copy-btn';
      // On Hub return the native popover restarts its entrance at zero opacity.
      const entered=await conn.send('Runtime.evaluate',{expression:`(async()=>{
        const pop=${q('.panel')};
        await Promise.all(pop.getAnimations().filter(a=>a.animationName==='pt-pop-in').map(a=>a.finished));
        return ${q(delayed)}.checkVisibility({opacityProperty:true,visibilityProperty:true});
      })()`,awaitPromise:true,returnByValue:true});
      assert.equal(entered.result?.value,true);
      const pin='document.querySelector("[data-above-composer-conversation-id]")';
      const originalPin=await page(pin+'.dataset.aboveComposerConversationId');
      assert(await widget.evaluate(`(()=>{
        globalThis.lateSummary={count:0};
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>new Promise(resolve=>{
          lateSummary.count++;lateSummary.resolve=resolve;
        })}});
        return true;
      })()`));
      try {
        await click(delayed);await click(delayed);
        assert.equal(await widget.evaluate('lateSummary.count'),1);
        await page(pin+'.dataset.aboveComposerConversationId="22222222-2222-4222-8222-222222222222"');
        assert.notEqual((await widget.pulse()).epoch,start.epoch);
        await page(pin+'.dataset.aboveComposerConversationId='+JSON.stringify(originalPin));
        const fresh=await widget.pulse();
        assert.equal(fresh.id,A);
        assert(await widget.update(A,snapshot,fresh.settings,fresh.epoch));
        await click('#pt-speed');
        await widget.evaluate('lateSummary.resolve()');
        assert.equal(await page(q('.pt-brief-result')+'.textContent'),'');
        assert(!await page(q(delayed)+'.matches("[aria-busy],[data-copied]")'));
      } finally {
        await page(pin+'.dataset.aboveComposerConversationId='+JSON.stringify(originalPin));
        await widget.evaluate('delete navigator.clipboard,delete globalThis.lateSummary');
      }
      ok('compact summaries reject untrusted and late writes, handle denial, and speed exits restore the right focus');
      assert(await widget.remove());
      widget.config={...saved,settings:{...settings,context:false,usage:false,speed:false,compaction:false,
        localStats:false,modelCache:false}};
      assert(await widget.mount());
      const quota=await widget.pulse();
      assert(await widget.update(A,snapshot,quota.settings,quota.epoch));
      assert.equal(await page(q('#pt-quota')),null);
      await checkPopover('.entry','quota','.limit .heading strong','70%','.pt-pop-foot .configure');
      await click('.pt-pop-foot .configure');
      await checkNoStatusFooter();
      await click('.prefs [name=enabled]');
      const disabled=await widget.pulse();
      assert(!disabled.active && !disabled.hasData && !disabled.id && !disabled.settings.enabled);
      assert.equal(await widget.update(A,snapshot,settings),false);
      await click('.prefs [name=enabled]');
      const resumed=await widget.pulse();
      assert(resumed.active && resumed.id===A && resumed.settings.enabled);
      assert(await widget.update(A,snapshot,resumed.settings,resumed.epoch));
      assert((await widget.pulse()).hasData);
      ok('master switch clears readings, blocks updates and resumes from settings');
    }
    if(quick) await click.settings();
    const generation=(await widget.pulse()).generation;
    assert(await widget.mount());
    const after=await widget.pulse();
    assert(after.mounted && after.generation===generation+1 && after.id===A && after.active);
    assert.equal(await page('document.querySelectorAll("[data-pt-stage-one]").length'),1);
    assert.equal(await page(editor+'.textContent'),draft);
    if(quick) {
      assert(await page('document.activeElement.matches("[data-pt-rail-entry]")'));
      await page('document.getElementById("pt-test-rail")?.remove()');
    } else assert(await page(panel+'.activeElement==='+q('.entry')));
    assert(!await page(q('.panel')+'.hasAttribute("aria-modal")'));
    ok('hot reload keeps one widget, the same conversation and the unsent draft');
  } finally {
    widget.config=saved;
    await widget.remove();
    await page(editor+'.textContent='+JSON.stringify(original));
    if (!quick) await conn.send('Emulation.clearDeviceMetricsOverride');
  }
}
