import assert from 'node:assert/strict';
import {delay} from '../src/bridge.mjs';
import {optedIn} from './privacy-fixture.mjs';

// Real isolated world, synthetic main editor. Never access a desktop target.
export async function checkKeke({widget,page,ok}) {
  const count=()=>page('document.querySelectorAll("[data-dg-keke]").length');
  const original=widget.config;
  await widget.remove();
  const originalMarkup=await page('document.body.innerHTML');
  widget.config={...original,privacy:optedIn};
  try {
    await page(`document.body.innerHTML='<main data-request-input-activity-root><article data-turn-key="live" style="height:190px">Fixture</article><section data-thread-scroll-footer data-above-composer-conversation-id="local:11111111-1111-4111-8111-111111111111"><form data-codex-composer-root><div contenteditable="true" role="textbox"></div><button type="button" data-approval-mode>Mode</button></form></section></main>'`);
    await widget.mount();
    const p=await widget.pulse();
    assert(p.keke?.load && p.settings.keke);
    assert.equal(await count(),0);
    assert(!await widget.companion(p,null,true));
    assert.equal(await count(),0);
    const history={turn:1,mode:'success'};
    const before=await widget.pulse();
    const next=await widget.pulse();
    assert(!await widget.companion(before,history,true));
    assert(!await widget.companion({...next,id:next.id.replaceAll('1','2')},history,true));
    assert(await widget.companion(next,history,true));
    assert(!await widget.companion(next,history,false));
    const gl=await page('!!document.createElement("canvas").getContext("webgl2")');
    await delay(900);
    if (gl) {
      assert.equal(await count(),1);
      assert(await page('!window.Keke5 && getComputedStyle(document.querySelector("[data-dg-keke]")).pointerEvents==="none"'));
      const current=await widget.pulse();
      assert(!current.keke.load);
      assert.deepEqual(current.keke.plates,['success','failure','ext']);
      assert(await widget.companionPlate(current,'success'));
      assert.deepEqual((await widget.pulse()).keke.plates,['failure','ext']);
      assert(await widget.companionPlate(current,'failure'));
      assert.deepEqual((await widget.pulse()).keke.plates,['ext']);
      assert(await widget.companionPlate(current,'ext'));
      assert.deepEqual((await widget.pulse()).keke.plates,[]);
      const hydrated=await widget.pulse();
      assert(await widget.companion(hydrated,{turn:2,mode:'search'},false));
      const editPulse=await widget.pulse();
      assert(await widget.companion(editPulse,{turn:2,mode:'edit'},false));
      const runPulse=await widget.pulse();
      assert(await widget.companion(runPulse,{turn:2,mode:'run',compact:true,pressure:'critical',agents:2},false));
      const burstPulse=await widget.pulse();
      assert(await widget.companion(burstPulse,{turn:2,mode:'read',burst:'edit',pressure:'warn',agents:1},false));
      await page(`document.documentElement.dataset.theme='dark'`);
      await delay(80);
      await page(`document.documentElement.dataset.theme='light'`);
      await page(`(()=>{
        const ed=document.querySelector('[contenteditable]');
        const r=ed.getBoundingClientRect();
        document.dispatchEvent(new PointerEvent('pointermove',{clientX:r.left+20,clientY:r.top+10}));
        ed.focus();
        ed.dispatchEvent(new CompositionEvent('compositionstart',{data:'可'}));
        ed.textContent='可可测试';
        ed.dispatchEvent(new InputEvent('input',{bubbles:true,data:'可可测试'}));
        ed.dispatchEvent(new CompositionEvent('compositionend',{data:'可可测试'}));
      })()`);
      assert.equal(await page('document.querySelector("[contenteditable]").textContent'),'可可测试');
      const canvasMetrics=await page(`(()=>{
        const c=document.querySelector('[data-dg-keke]').shadowRoot.querySelector('canvas');
        return {w:c.width,css:parseInt(c.style.width,10),tf:c.style.transform,dpr:window.devicePixelRatio};
      })()`);
      assert.match(canvasMetrics.tf,/^translateY\(\d+(?:\.\d+)?px\)$/);
      assert(canvasMetrics.w>=canvasMetrics.css && canvasMetrics.w<=canvasMetrics.css*3);
      assert.equal(await count(),1);
      // Size tier large scales up to 128px with 2x physical supersampling (capped at 3x), small caps at 88px.
      await page(`document.querySelector('[data-codex-composer-root]').style.width='560px'`);
      await widget.remove();
      widget.config={...original,privacy:optedIn,settings:{...original.settings,kekeSize:'large'}};
      await widget.mount();
      const lp=await widget.pulse();
      assert.equal(lp.settings.kekeSize,'large');
      assert(await widget.companion(lp,{turn:3,mode:'think'},true));
      await delay(350);
      const largeMetrics=await page(`(()=>{
        const c=document.querySelector('[data-dg-keke]').shadowRoot.querySelector('canvas');
        return {w:c.width,css:parseInt(c.style.width,10),pe:getComputedStyle(c).pointerEvents};
      })()`);
      assert.equal(largeMetrics.css,128);
      assert(largeMetrics.w>=largeMetrics.css*2 && largeMetrics.w<=largeMetrics.css*3);
      assert.equal(largeMetrics.pe,'none');
      await widget.remove();
      widget.config={...original,privacy:optedIn,settings:{...original.settings,kekeSize:'small'}};
      await widget.mount();
      const sp=await widget.pulse();
      assert(await widget.companion(sp,{turn:4,mode:'think'},true));
      await delay(350);
      const smallMetrics=await page(`(()=>{
        const c=document.querySelector('[data-dg-keke]').shadowRoot.querySelector('canvas');
        return {css:parseInt(c.style.width,10),pe:getComputedStyle(c).pointerEvents};
      })()`);
      assert.equal(smallMetrics.css,88);
      assert.equal(smallMetrics.pe,'none');
      await widget.remove();
      widget.config={...original,privacy:optedIn};
      await widget.mount();
      const rp=await widget.pulse();
      assert(await widget.companion(rp,{turn:5,mode:'think'},true));
      assert(await widget.companionPlate(rp,'success'));
      assert(await widget.companionPlate(rp,'failure'));
      assert(await widget.companionPlate(rp,'ext'));
      await delay(350);
      await page(`document.querySelector('[data-codex-composer-root]').style.width=''`);
      // Narrow 80px composer keeps pointer-events:none and compact readability without breaking layout.
      await page(`(()=>{
        const form=document.querySelector('[data-codex-composer-root]');
        form.style.width='300px';
      })()`);
      await delay(150);
      const narrow=await page(`(()=>{
        const host=document.querySelector('[data-dg-keke]');
        const c=host.shadowRoot.querySelector('canvas');
        return {css:parseInt(c.style.width,10),pe:getComputedStyle(c).pointerEvents,hpe:getComputedStyle(host).pointerEvents};
      })()`);
      assert.equal(narrow.css,80);
      assert.equal(narrow.pe,'none');
      assert.equal(narrow.hpe,'none');
      await page(`document.querySelector('[data-codex-composer-root]').style.width=''`);
      await delay(120);
      // The native request card has a dismiss button and a separate freeform
      // input. It can animate above a stationary editor without resizing it.
      await page(`(()=>{
        const form=document.querySelector('[data-codex-composer-root]');
        window.__beforeCard=document.querySelector('[data-dg-keke]').getBoundingClientRect().top;
        form.parentElement.classList.add('composer-question-open');
        const box=document.createElement('div');
        box.id='askCard';box.className='@container/request-card';
        box.style.cssText='position:fixed;top:124px;left:40px;width:360px;height:150px;z-index:50;background:white';
        box.innerHTML='<div style="height:55px"></div><textarea></textarea><button data-request-input-dismiss>Skip</button>';
        form.before(box);
      })()`);
      await delay(250);
      const cardAligned=()=>page(`(()=>{
        const h=document.querySelector('[data-dg-keke]'),b=document.querySelector('#askCard');
        if(!h||!b)return false;
        const r=b.getBoundingClientRect(),a=h.getBoundingClientRect(),c=h.shadowRoot.querySelector('canvas').getBoundingClientRect();
        return Math.abs(a.top-r.top)<1.2&&Math.abs(a.right-r.right)<1.2&&c.top>=-1&&c.top<r.top&&
          c.bottom-r.top<=c.height*.08+1.1&&getComputedStyle(h).visibility==='visible'&&getComputedStyle(h).pointerEvents==='none';
      })()`);
      assert(await cardAligned(),'Keke must move to the request card instead of the dismiss button');
      assert.equal((await widget.pulse()).id,rp.id);
      await page(`document.querySelector('#askCard').style.transform='translate(16px,-52px)'`);
      await delay(180);
      assert(await cardAligned(),'follow the moving question and fit limited vertical space');
      await page(`document.querySelector('#askCard').remove();document.querySelector('section').classList.remove('composer-question-open')`);
      await delay(200);
      assert(await page(`Math.abs(document.querySelector('[data-dg-keke]').getBoundingClientRect().top-window.__beforeCard)<1.2`));
      // History and side-chat prompts cannot drag the main companion away.
      await page(`(()=>{
        const node=document.createElement('div');
        node.id='otherCard';node.dataset.workSideChat='';
        node.innerHTML='<div class="@container/request-card" style="position:fixed;top:100px;width:350px"><button data-request-input-dismiss>Skip</button></div>';
        document.querySelector('section').prepend(node);
      })()`);
      await delay(200);
      assert(await page(`Math.abs(document.querySelector('[data-dg-keke]').getBoundingClientRect().top-window.__beforeCard)<1.2`));
      await page('document.querySelector("#otherCard").remove();delete window.__beforeCard');
      // Idle head-pat passive pointermove never intercepts clicks or errors.
      const dailyPulse=await widget.pulse();
      assert(await widget.companion(dailyPulse,{turn:2,mode:'stop'},false));
      await page(`(()=>{
        const c=document.querySelector('[data-dg-keke]').shadowRoot.querySelector('canvas');
        const r=c.getBoundingClientRect();
        const y=r.top+r.height*.26;
        for (const f of [.32,.66,.32,.66,.32])
          document.dispatchEvent(new PointerEvent('pointermove',{clientX:r.left+r.width*f,clientY:y}));
      })()`);
      assert.equal(await page('getComputedStyle(document.querySelector("[data-dg-keke]").shadowRoot.querySelector("canvas")).pointerEvents'),'none');
      await page('window.__kekeCanvas=document.querySelector("[data-dg-keke]").shadowRoot.querySelector("canvas")');
    } else assert.equal(await count(),0);
    const old=await widget.pulse();
    await page(`{const n=document.querySelector("section"),a=n.dataset.aboveComposerConversationId;
      n.dataset.aboveComposerConversationId=a.replaceAll('1','2'); n.dataset.aboveComposerConversationId=a;}`);
    assert(!await widget.companion(old,history,false));
    assert.equal(await count(),0);
    for (const key of ['data-subagent','data-agent-thread-id','data-work-side-chat','data-chatgpt-composer']) {
      await page('document.querySelector("main").setAttribute("'+key+'","")');
      assert(!(await widget.pulse()).keke);
      await page('document.querySelector("main").removeAttribute("'+key+'")');
    }
    await page('document.querySelector("article").remove()');
    const empty=await widget.pulse();
    assert(empty.keke && !empty.hasData);
    // Blank new conversation (Home / no UUID yet) keeps idle Keke available, admitting daily only.
    await page('document.querySelector("section").removeAttribute("data-above-composer-conversation-id");document.querySelector("form").setAttribute("data-composer-placement","home")');
    const blank=await widget.pulse();
    assert(blank.keke && blank.id===null);
    if (gl) {
      assert.equal(blank.keke.load,false);
      assert.deepEqual(blank.keke.plates,[]);
    }
    assert(blank.keke.mount===true);
    assert(!await widget.companion(blank,{turn:1,mode:'think'},true));
    assert(await widget.companion(blank,{turn:0,mode:'daily'},true));
    await delay(120);
    if (gl) {
      assert.equal(await count(),1);
      // Instant session-switch rebind reuses the exact same parked Keke WebGL2 canvas without 5MB reload.
      assert(await page('document.querySelector("[data-dg-keke]").shadowRoot.querySelector("canvas")===window.__kekeCanvas'));
      await page('delete window.__kekeCanvas');
    } else assert.equal(await count(),0);
    // Unmarked plain composer and unsupported remote session still exclude Keke.
    await page('document.querySelector("section").setAttribute("data-above-composer-conversation-id","remote:bad")');
    assert(!(await widget.pulse()).keke);
    assert.equal(await count(),0);
    await page('document.querySelector("section").removeAttribute("data-above-composer-conversation-id");document.querySelector("form").removeAttribute("data-codex-composer-root")');
    assert(!(await widget.pulse()).keke);
    assert.equal(await count(),0);
    ok('Keke identity, blank-composer idle, child/side/ChatGPT/unmarked exclusion, replay, lazy mount and cleanup, WebGL2='+gl);
  } finally {
    await widget.remove();
    widget.config=original;
    await page('document.body.innerHTML='+JSON.stringify(originalMarkup));
  }
}
