import assert from 'node:assert/strict';
import {companionPlate,companionSource,delay} from '../src/bridge.mjs';
import {optedIn,grantFixture} from './privacy-fixture.mjs';
import {cp,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

// Real isolated world, synthetic main editor. Never access a desktop target.
export async function checkKeke({widget,page,ok,conn,dir,click}) {
  const motion=value=>conn.send('Emulation.setEmulatedMedia',{features:value?
    [{name:'prefers-reduced-motion',value}]:[]});
  const count=()=>page('document.querySelectorAll("[data-dg-keke]").length');
  const original=widget.config;
  await widget.remove();
  const originalMarkup=await page('document.body.innerHTML');
  widget.config={...original,privacy:optedIn};
  try {
    await page(`document.body.innerHTML='<main data-request-input-activity-root><article data-turn-key="live" style="height:190px">Fixture</article><section data-thread-scroll-footer data-above-composer-conversation-id="local:11111111-1111-4111-8111-111111111111"><form data-codex-composer-root><div contenteditable="true" role="textbox"></div><button type="button" data-approval-mode>Mode</button></form></section></main>'`);
    await idleOnly({widget,page,ok,dir,click,count});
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
      // Some Windows hosts default to reduced motion. Exercise both settings
      // on this synthetic tab and restore the host preference on exit.
      await motion('reduce');
      assert.equal(await page("matchMedia('(prefers-reduced-motion: reduce)').matches"),true);
      const reduced=await widget.pulse();
      assert(await widget.companion(reduced,{turn:2,mode:'notes'},false));
      await delay(550);
      assert.deepEqual((await widget.pulse()).keke.plates,[],'reduced motion must skip new art');
      await motion('no-preference');
      assert.equal(await page("matchMedia('(prefers-reduced-motion: reduce)').matches"),false);
      // Optional artwork is requested only by its active pose. Never wait
      // for the network, show an old gesture on a delayed decode or deliver
      // more than one new atlas per pulse.
      for(const [mode,key] of [['notes','notes'],['check','list'],['wait','sip'],['read','read']]){
        const pulse=await widget.pulse();
        assert(await widget.companion(pulse,{turn:2,mode},false));
        let wanted;
        for(let n=0;n<55;n++){
          await delay(55);
          wanted=await widget.pulse();
          if(wanted.keke?.plates?.length)break;
        }
        const name='extra-'+key;
        assert.deepEqual(wanted.keke?.plates,[name]);
        assert(await widget.companionPlate(wanted,name));
        assert.deepEqual((await widget.pulse()).keke.plates,[]);
        // Allow wait/read dwell and the existing star transition to finish.
        await delay(mode==='wait'?2200:mode==='read'?1050:680);
        const pixels=await page(`(()=>{
          const canvas=document.querySelector('[data-dg-keke]').shadowRoot.querySelector('canvas');
          const gl=canvas.getContext('webgl2'),w=canvas.width,rgba=new Uint8Array(w*w*4);
          gl.readPixels(0,0,w,w,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
          let ink=0;
          for(let i=3;i<rgba.length;i+=4)if(rgba[i]>127)ink++;
          return {err:gl.getError(),ink:ink/(w*w)};
        })()`);
        assert.equal(pixels.err,0);
        assert(pixels.ink>.15&&pixels.ink<.85,mode);
      }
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
      // Fallback docking shares its row with both readings. Check real hit targets,
      // including after zoom and size changes, rather than only testing z order.
      async function fallback(width,language,side,zoom=1){
        const result=await widget.pulse(),at=new Date().toISOString();
        assert(result.settings.speed && result.settings.context && result.settings.keke);
        assert(await widget.update(result.id,{asOf:at,paired:true,context:{at,tokens:64200,capacity:100000,percent:64.2},
          speed:{latest:{at,output:430,durationMs:10000,rate:43}}},result.settings,result.epoch));
        await page(`document.querySelector('[data-approval-mode]').hidden=true;
          document.querySelector('form').style.width='${width}px';
          document.documentElement.style.zoom='${zoom}'`);
        await widget.pulse();
        await delay(220);
        const root='document.querySelector("[data-pt-stage-one]").shadowRoot';
        const metrics=await page(`(()=>{
          const root=${root},host=root.host,actor=document.querySelector('[data-dg-keke]');
          const canvas=actor.shadowRoot.querySelector('canvas'),box=canvas.getBoundingClientRect();
          const ring=root.querySelector('.entry'),speed=root.querySelector('#pt-speed');
          const r=ring.getBoundingClientRect(),s=speed.getBoundingClientRect();
          const form=document.querySelector('form').getBoundingClientRect();
          return {inline:host.hasAttribute('data-pt-inline'),lang:host.lang,side:canvas.offsetWidth,
            visible:getComputedStyle(actor).visibility==='visible',
            clear:r.left>=form.left-1 && r.width>=24 && s.width>=24 && r.right<=s.left+1 && s.right<=form.right+1,
            gap:box.left-s.right,labels:ring.innerText+' '+speed.innerText};
        })()`);
        assert(metrics && !metrics.inline && metrics.lang===language && metrics.clear,JSON.stringify(metrics));
        assert.equal(metrics.visible,side!==0,JSON.stringify(metrics));
        if(side){
          assert.equal(metrics.side,side);
          assert(metrics.gap>=1 && metrics.gap<=7,JSON.stringify(metrics));
          assert.match(metrics.labels,/64.2%.*43.0 tok\/s/);
        }
        for(const [trigger,pane] of [['.entry','overview'],['#pt-speed','speed']]){
          await click(trigger);
          assert(await page(root+'.querySelector(".panel").dataset.page')===pane);
          await click(trigger);
          assert(await page(root+'.querySelector(".panel").hidden'));
        }
        await page(`document.documentElement.style.zoom='';document.querySelector('[data-approval-mode]').hidden=false;
          document.querySelector('form').style.width='560px'`);
        await widget.pulse();
        assert(await page(root+'.host.hasAttribute("data-pt-inline")'));
      }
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
      await fallback(560,'zh-CN',128);
      await widget.remove();
      widget.config={...original,privacy:{...optedIn,language:'en'},settings:{...original.settings,kekeSize:'small'}};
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
      await fallback(500,'en',88,1.1);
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
      await fallback(560,'zh-CN',104);
      await fallback(140,'zh-CN',0);
      await fallback(300,'zh-CN',80);
      ok('Keke fallback separates all size tiers from the context and speed controls in Chinese and English');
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
    if (gl) await checkRestPlates(page);
    ok('Keke identity, blank-composer idle, child/side/ChatGPT/unmarked exclusion, replay, lazy mount and cleanup, WebGL2='+gl);
  } finally {
    await motion(null);
    await widget.remove();
    widget.config=original;
    await page('document.body.innerHTML='+JSON.stringify(originalMarkup));
  }
}

// Exercise a cold mount through the actual runner. The test has its own
// profile, an identified main editor, no sidebar request and no current log.
async function idleOnly({widget,page,ok,dir,click,count}) {
  const lab=join(dir,'idle-partner'),src=join(lab,'src'),rt=join(lab,'.runtime');
  await mkdir(rt,{recursive:true});
  await grantFixture(rt);
  await cp(new URL('../src/',import.meta.url),src,{recursive:true});
  const {watch}=await import(pathToFileURL(join(src,'runner.mjs')).href);
  const settings={...widget.config.settings,context:false,usage:false,speed:false,modelCache:false,
    compaction:false,localStats:false,quota:false,keke:true};
  const gl=await page('!!document.createElement("canvas").getContext("webgl2")');
  const original=widget.config;
  const wrapper=Object.create(widget);
  wrapper.releaseReport=null; // this isolated run cannot request release checks
  const delivered=[];
  wrapper.companion=async(p,state,reset)=>{
    const result=await widget.companion(p,state,reset);
    delivered.push([state,reset,result]);
    return result;
  };
  const actor='document.querySelector("[data-dg-keke]")';
  const panel='document.querySelector("[data-pt-stage-one]").shadowRoot';
  const daily={turn:0,mode:'daily'};
  const checkIdle=async()=>{
    const p=await widget.pulse();
    assert(p.composerMounted && p.sessionState==='identified' && !p.active && !p.hasData);
    assert.equal(p.id,null);
    assert.deepEqual(p.sideIds,[]);
    assert(!p.timingTicket && !p.hubSpeed && !p.liveTicket && !p.statsQuery);
    assert(!await page(panel+'.querySelector(".speed-button").checkVisibility()'));
    return p;
  };
  // Observe the isolated renderer's 200ms sampler without changing its clock.
  assert(await widget.evaluate('(()=>{const interval=window.setInterval;window.testSamples=0;'+
    'window.setInterval=(f,n,...a)=>{if(n===200)testSamples++;return interval(f,n,...a)};'+
    'window.restoreInterval=()=>{window.setInterval=interval;delete window.testSamples;delete window.restoreInterval};return true})()'));
  try {
    widget.config={...original,settings};
    await widget.mount();
    const cold=await checkIdle();
    assert(cold.keke?.load && cold.keke.mount);
    assert(!await widget.companion(cold,{turn:1,mode:'think'},true));
    const claimed={...cold,id:'11111111-1111-4111-8111-111111111111'};
    assert(!await widget.companion(claimed,{turn:1,mode:'read'},true));
    assert(!await widget.companion(claimed,{...daily,pressure:'warn'},true));
    assert(!await widget.companion({...cold,epoch:cold.epoch+1},daily,true));
    let step=0;
    wrapper.pulse=async()=>{
      if(step++===0)return widget.pulse();
      if(step===2){
        assert.deepEqual(delivered,[[daily,true,true]],'cold idle delivery');
        assert.equal(await count(),Number(gl));
        if(gl){
          assert(await page(actor+'.shadowRoot.querySelector("canvas")!==null'));
          await page('document.querySelector("[contenteditable]").focus()');
          assert.equal(await page('getComputedStyle('+actor+').pointerEvents'),'none');
        }
        const previous=await checkIdle();
        await page('document.querySelector("section").dataset.aboveComposerConversationId="local:22222222-2222-4222-8222-222222222222"');
        assert(!await widget.companion(previous,daily,true),'old owner rejected despite two absent IDs');
        const next=await checkIdle();
        assert(next.epoch>previous.epoch);
        return next;
      }
      return {settings,action:'remove',generation:widget.generation};
    };
    wrapper.waitForOverview=()=>delay(180);
    const report={switches:0,reloads:0};
    await watch(wrapper,report,join(lab,'sessions'));
    assert.deepEqual(delivered,[[daily,true,true],[daily,true,true]]);
    assert.equal(report.data,'paused');
    assert(!report.statsLoaded && !report.rolloutMatched && !report.speedSeen);
    assert.equal(await count(),Number(gl));
    if(gl){
      // A toolbar with no permission picker uses a separate action row.
      // A dormant companion must leave its settings entry unobstructed.
      await page('document.querySelector("[data-approval-mode]").hidden=true');
      await checkIdle();
      const boxes=await page('(()=>{const host=document.querySelector("[data-pt-stage-one]");'+
        'const action=host.shadowRoot.querySelector(".entry").getBoundingClientRect(),'+
        'canvas='+actor+'.shadowRoot.querySelector("canvas").getBoundingClientRect();'+
        'return {inline:host.hasAttribute("data-pt-inline"),right:action.right,left:canvas.left}})()');
      assert(!boxes.inline && boxes.right<=boxes.left,JSON.stringify(boxes));
      await page('document.querySelector("[data-approval-mode]").hidden=false');
      await checkIdle();
    }
    for(const attr of ['data-subagent','data-work-side-chat','data-chatgpt-composer']){
      await page('document.querySelector("main").setAttribute("'+attr+'","")');
      assert(!(await widget.pulse()).keke);
      assert.equal(await count(),0);
      await page('document.querySelector("main").removeAttribute("'+attr+'")');
      const p=await checkIdle();
      assert(await widget.companion(p,daily,true));
    }
    await click('.entry');
    await click('.pt-ctx-settings');
    await click('[data-module=common]');
    assert(!await page(panel+'.querySelector("[name=keke]").checkVisibility()'));
    await click('[data-module=thinking]');
    await click('[name=kekeReduced]');
    const low=await checkIdle();
    assert(low.settings.kekeReduced);
    assert.equal(await count(),Number(gl));
    await click('[name=keke]');
    assert.equal(await count(),0);
    assert(!(await checkIdle()).keke);
    assert(!await widget.companion(low,daily,true));
    await click('[name=keke]');
    assert(await widget.companion(await checkIdle(),daily,true));
    await click('[data-module=common]');
    const old=await checkIdle();
    await click('[name=usage]');
    assert(!await widget.companion(old,daily,true));
    const resumed=await widget.pulse();
    assert(resumed.active && resumed.id?.startsWith('2222') && resumed.keke.mount);
    assert(await widget.companion(resumed,{turn:1,mode:'read'},true));
    assert.equal(await widget.evaluate('window.testSamples'),0);
    ok('standalone Keke cold mount, local rebind, optional motion, exclusion and no speed sampler, WebGL2='+gl);
  } finally {
    await widget.evaluate('restoreInterval()');
    await widget.remove();
    widget.config=original;
    await page('document.querySelector("section").dataset.aboveComposerConversationId="local:11111111-1111-4111-8111-111111111111"');
  }
}

async function checkRestPlates(page) {
  // Use the production player with its injected base art, without the desktop host.
  const src=await companionSource({deferPlates:true});
  const prefix='(()=>{const kit=(',end=src.indexOf(')({extraPlates:');
  assert(src.startsWith(prefix)&&end>prefix.length);
  const factory=src.slice(prefix.length,end);
  try {
    await page('window.__kekeRest={plates:{}};true');
    for (const key of ['extra-yawn','extra-sleep','extra-peek']) {
      const data=await companionPlate(key);
      assert(data&&await page(`!!(window.__kekeRest.plates["${key}"]=${JSON.stringify(data)})`));
    }
    // page() returns by value without awaiting promises. Poll a small result,
    // keeping image decode and animation frames outside the CDP command timeout.
    assert(await page(`(test=>{(${exerciseRestPlayer})(${factory},test.plates)
      .then(()=>test.done=true,e=>test.done=String(e));return true})(window.__kekeRest)`));
    let result;
    for (let i=0;i<400&&result==null;i++) {
      await delay(50);
      result=await page('window.__kekeRest.done');
    }
    assert.equal(result,true,'Keke ambient clips: '+(result??'timeout'));
  } finally {
    await page('delete window.__kekeRest');
  }
}

// Only this synthetic composer's playback clock is virtual. Keep real WebGL,
// requestAnimationFrame, image decoding and the outer page clock intact.
async function exerciseRestPlayer(factory,plates) {
  const frame=document.createElement('iframe');
  frame.style.cssText='position:fixed;top:0;left:0;width:540px;height:180px;border:0;pointer-events:none';
  document.body.append(frame);
  const doc=frame.contentDocument,anchor=doc.createElement('div');
  anchor.style.cssText='position:absolute;left:8px;top:142px;width:510px';
  doc.body.append(anchor);
  let now=0,c,kit;
  frame.contentWindow.performance.now=()=>now;
  const check=(ok,label)=>{if(!ok)throw Error(label+' at '+now+'ms: '+JSON.stringify(c.status()))};
  async function until(test,label) {
    const deadline=performance.now()+4000;
    while (!test()) {
      check(!c.status().lost&&performance.now()<deadline,label);
      await new Promise(resolve=>setTimeout(resolve,15));
    }
  }
  async function tick(ms=0) {
    const before=c.status().frames;
    now+=ms;
    await until(()=>c.status().frames>before,'no new frame');
  }
  async function shown(id,ms=800) {
    await tick(ms);
    await until(()=>c.status().pose===id,'expected '+id);
    check(c.neededPlate()===null,'stale request after '+id);
    if (plates['extra-'+id]) {
      const gl=c.api.view.getContext('webgl2');
      const {width,height}=gl.canvas,pixels=new Uint8Array(width*height*4);
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      let ink=0;
      for(let i=3;i<pixels.length;i+=4)if(pixels[i]>100)ink++;
      check(c.api.hasPlate('extra-'+id)&&gl.getError()===gl.NO_ERROR&&ink>width*height*.05,'render '+id);
    }
  }
  const send=kind=>check(c.send({kind,session:'main',turn:'1',epoch:1,seq:1}),'send '+kind);
  async function idle() {
    c.reset();send('select');c.circadian(false,0);
    await shown('daily');
  }
  async function mount(extraPlates) {
    kit=factory({extraPlates});
    c=kit.mount(anchor,{reduced:false});
    check(await c.ready,'mount');
    await tick();
    await idle();
  }
  async function need(key) {
    await tick();
    check(c.neededPlate()===key&&!c.api.hasPlate(key),'lazy request '+key);
  }
  async function deliver(key,data=plates[key],valid=true) {
    check(kit.hydrate(key,data),'deliver '+key);
    // Await the decoder already started by hydrate, without giving it a second payload.
    check(await c.api.hydratePlate(key,'')===valid&&c.api.hasPlate(key)===valid,'decode '+key);
    await tick();
  }
  function destroy() {
    c.destroy();
    check(c.status().dead&&!anchor.firstChild&&!c.neededPlate(),'destroy');
  }
  try {
    // A partial installation and a valid WebP of the wrong dimensions both retain daily.
    await mount(['extra-yawn']);
    c.circadian(true,240);await shown('daily');
    await idle();
    c.circadian(true,125);await need('extra-yawn');
    await deliver('extra-yawn',doc.createElement('canvas').toDataURL('image/webp').split(',')[1],false);
    await shown('daily');
    destroy();

    // Each factory owns a separate cache, including failed deliveries.
    await mount(Object.keys(plates));
    c.reduce(true);c.circadian(true,240);await tick();
    check(c.status().reduced&&!c.neededPlate()&&!c.pet({hide:true})&&c.status().pose==='daily','reduced motion');
    c.reduce(false);await idle();
    c.circadian(true,125);await need('extra-yawn');
    send('question');await deliver('extra-yawn');await shown('question');
    await idle();
    c.circadian(true,125);await tick();await shown('yawn');
    await shown('daily',9000);
    c.circadian(true,125);await tick();await shown('daily'); // One yawn per idle spell.
    c.circadian(true,240);await need('extra-sleep');
    await deliver('extra-sleep');await shown('sleep');
    send('approval');await shown('approval');

    await idle();
    check(c.pet({hide:true}),'pet');
    await need('extra-peek');await deliver('extra-peek');
    await shown('daily',1100);await shown('daily',4100); // Pat, then shy through 5.35s.
    await tick(300);await shown('peek');
    send('type');await shown('type');
    destroy();
  } finally {
    c?.destroy();frame.remove();
  }
}
