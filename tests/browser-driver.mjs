// Test helpers for the disposable fixture only. No code in the application
// imports this driver. The baseline switch keeps the old waits for A/B runs.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {readAssets} from '../src/bridge.mjs';

export const baseline=process.env.DEXGRAFT_BROWSER_BASELINE==='1';
export function keepControllerTiming(section){
  return section==='watch'||section==='watch-session'||section==='binding';
}
const stats={};
export function count(name,ms=0,amount=1){
  const item=stats[name]??={count:0,ms:0};
  item.count+=amount;
  item.ms+=Math.round(ms);
}
export function reportDriver(){
  if(process.env.DEXGRAFT_BROWSER_METRICS==='1')
    console.log('[driver]',JSON.stringify({baseline,...stats}));
}

// Only adjacent, read-only scalar queries of one settled fixture. Never
// cross an input, frame boundary, update, controller pulse or permission
// transition. Keep each field's assertion and the old path for comparisons.
export async function readSnapshot(page,fields,individual=baseline){
  const names=Object.keys(fields);
  assert(names.length>0&&names.every(k=>/^[a-z][a-zA-Z0-9]*$/.test(k)));
  let values;
  if(individual){
    values={};
    for(const name of names)values[name]=await page(fields[name]);
  }else{
    const reads=names.map(name=>name+':('+fields[name]+')');
    values=await page('({'+reads.join(',')+'})');
  }
  // Missing properties are dropped by CDP, unlike an explicit null.
  assert(values&&names.every(k=>Object.hasOwn(values,k)&&values[k]!==undefined),'Missing fixture field: '+names.join(', '));
  count('snapshotFields',0,names.length);
  count('snapshotCalls',0,individual?names.length:1);
  return values;
}

// Executed in the host world of the verified fixture. The target must still
// own its center in BOTH hit tests on consecutive observations across a
// frame. Never replay a pointer event. Ignore unrelated perpetual animations.
export async function stablePoint(rootFor,selector){
  const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  const sample=()=>{
    const root=rootFor(),button=root?.querySelector(selector);
    if(!button?.isConnected||button.disabled||
        !button.checkVisibility({opacityProperty:true,visibilityProperty:true}))return null;
    const box=button.getBoundingClientRect();
    const x=box.left+box.width/2,y=box.top+box.height/2;
    if(document.elementFromPoint(x,y)!==root.host||!button.contains(root.elementFromPoint(x,y)))return null;
    return {root,button,x,y,w:box.width,h:box.height};
  };
  let last,scrolled;
  for(let i=0;i<4;i++){
    const node=rootFor()?.querySelector(selector);
    // Resize or category navigation may reset the panel scroll after the
    // first reveal. Re-center only on a miss or replacement, before input.
    if(node&&(node!==scrolled||!last)){
      node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
      scrolled=node;
    }
    const entrance=node?.closest('.panel')?.getAnimations().filter(a=>a.animationName==='pt-pop-in')??[];
    if(entrance.length)await Promise.all(entrance.map(a=>a.finished));
    const current=sample();
    if(current&&last&&current.root===last.root&&current.button===last.button&&current.x===last.x&&current.y===last.y&&
       current.w===last.w&&current.h===last.h)return {x:current.x,y:current.y};
    last=current;
    if(i<3)await frame();
  }
  return null;
}

export async function readyPoint(conn,selector,shadow){
  const expression='('+stablePoint.toString()+')(()=>('+shadow+'),'+JSON.stringify(selector)+')';
  const response=await conn.send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,timeout:2000});
  return response.result?.value;
}

// Wait for actual viewport application plus a painted frame. ResizeObserver
// delivery and the following layout callback must both have a chance to run.
export async function painted(view){
  if(document.fonts?.status==='loading')await document.fonts.ready;
  let previous;
  for(let i=0;i<90;i++){
    await new Promise(resolve=>requestAnimationFrame(resolve));
    if(view&&(innerWidth!==view.width||innerHeight!==view.height||Math.abs(devicePixelRatio-view.scale)>0.001)){
      previous=undefined;
      continue;
    }
    const panel=document.querySelector('[data-pt-stage-one]')?.shadowRoot?.querySelector('.panel');
    const size=[innerWidth,innerHeight,devicePixelRatio,panel?.offsetWidth,panel?.offsetHeight].join('/');
    if(size===previous)return true;
    previous=size;
  }
  return false;
}
export async function afterPaint(conn,oldMs,view){
  const start=performance.now();
  if(baseline)await delay(oldMs);
  else{
    const expression='('+painted.toString()+')('+JSON.stringify(view??null)+')';
    const response=await conn.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,timeout:2000});
    assert.equal(response.result?.value,true,'Layout did not settle: '+JSON.stringify(view??'update'));
  }
  count(view?'viewport':'paint',performance.now()-start);
}

// Only use inside static variant loops. Reuse immutable source strings, never
// the mounted instance, active modules, settings, tickets or browser profile.
// Reload, tamper, live handoff and legacy fixtures keep their own real reads.
export function variantMount(widget,load=readAssets,reuse=!baseline){
  let shared;
  return async()=>{
    if(!shared||!reuse){
      const assets=await load();
      shared={file:assets.file,css:assets.css,panelCss:assets.panelCss,centerCss:assets.centerCss,
        modules:[...assets.modules]};
      count('variantReads');
    }
    count('variantMounts');
    return widget.mount({...shared,modules:new Map(shared.modules)});
  };
}

// A successful browser exit must not leave the losing timeout alive in Node.
export async function waitForClose(closed,ms=1800){
  let timer;
  try{
    await Promise.race([closed,new Promise(resolve=>{timer=setTimeout(resolve,ms)})]);
  }finally{clearTimeout(timer)}
}
