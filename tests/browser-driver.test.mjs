import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {stablePoint,readyPoint,painted,variantMount,waitForClose,keepControllerTiming,readSnapshot} from './browser-driver.mjs';

test('one settled snapshot keeps every value, missing-field failure and operation boundary',async()=>{
  const state={label:'a',focus:false,cost:null};
  let calls=0;
  const page=async expression=>{calls++;return JSON.parse(JSON.stringify(runInNewContext(expression,{state})))};
  const fields={name:'state.label',active:'state.focus',estimate:'state.cost'};
  const old=await readSnapshot(page,fields,true);
  assert.equal(calls,3);
  assert.deepEqual(await readSnapshot(page,fields,false),old);
  assert.equal(calls,4);
  state.label='b';
  assert.equal((await readSnapshot(page,fields,false)).name,'b');
  await assert.rejects(readSnapshot(page,{absent:'state.missing'},false),/Missing fixture field/);
  await assert.rejects(readSnapshot(page,{absent:'state.missing.length'},false),/undefined/);
});

test('independent controller refreshes retain their original frame ordering',()=>{
  for(const section of ['watch','watch-session','binding'])assert(keepControllerTiming(section));
  for(const section of ['layout/panel','layout/settings','rail','english'])assert(!keepControllerTiming(section));
});

// Exercise the exact serialized function that crosses CDP, with controlled
// changes between animation frames and no access to a real desktop.
function target(next=()=>{},flags={}){
  const host={},events=[];
  let frames=0;
  const button={
    isConnected:true,disabled:false,visible:true,x:10,
    contains:node=>node===button,
    closest:()=>({getAnimations:()=>flags.animations??[]}),
    scrollIntoView(){events.push('scroll');flags.reveal?.(button)},
    getBoundingClientRect:()=>({left:button.x,top:20,width:16,height:12}),
    checkVisibility(options){
      assert(options.visibilityProperty&&options.opacityProperty);
      return button.visible;
    }
  };
  const root={
    host,querySelector:()=>flags.missing?null:button,
    elementFromPoint:()=>flags.overlay?{}:button
  };
  const context={root,document:{elementFromPoint:()=>flags.obstructed?{}:host},
    requestAnimationFrame:callback=>{events.push('frame');next(button,++frames,flags);callback()}};
  const run=()=>runInNewContext('('+stablePoint.toString()+')(()=>root,".fixture")',context);
  return {button,events,run,context};
}
test('fixture target requires a stable rectangle and both hit tests, and never dispatches input',async()=>{
  const t=target((b,n)=>{if(n===1)b.x=30});
  assert.deepEqual({...await t.run()},{x:38,y:26});
  assert.deepEqual(t.events,['scroll','frame','frame']);
  for(const flag of ['missing','overlay','obstructed'])assert.equal(await target(undefined,{[flag]:true}).run(),null);
  for(const change of [{visible:false},{disabled:true},{isConnected:false}]){
    const probe=target();
    Object.assign(probe.button,change);
    assert.equal(await probe.run(),null);
  }
  assert.equal(await target(b=>b.x++).run(),null);
});
test('replacement invalidates a matching coordinate and a scroll reset requires a new reveal',async()=>{
  const first=target(),second=target();
  let frames=0;
  first.context.requestAnimationFrame=callback=>{
    first.context.root=second.context.root;
    first.context.document=second.context.document;
    frames++;
    callback();
  };
  assert.deepEqual({...await first.run()},{x:18,y:26});
  assert.equal(frames,2);
  let scrolls=0;
  const t=target((b,n)=>{if(n===1)b.visible=false},{reveal(b){scrolls++;b.visible=true}});
  assert.deepEqual({...await t.run()},{x:18,y:26});
  assert.equal(scrolls,2);
});
test('entrance is awaited, unrelated animations are ignored and errors propagate',async()=>{
  const enter=Promise.withResolvers();
  const flags={animations:[{animationName:'pt-pop-in',finished:enter.promise},
    {animationName:'loop',get finished(){throw Error('loop should not be awaited')}}]};
  const t=target(undefined,flags),done=t.run();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(t.events,['scroll']);
  enter.resolve();
  assert.deepEqual({...await done},{x:18,y:26});
  const conn={send:async(method,params)=>{
    assert.equal(method,'Runtime.evaluate');
    assert(params.awaitPromise&&params.returnByValue&&params.timeout===2000);
    return {result:{value:await runInNewContext(params.expression,t.context)}};
  }};
  assert.deepEqual({...await readyPoint(conn,'a[title="quoted"]','root')},{x:18,y:26});
  await assert.rejects(readyPoint({send:async()=>{throw Error('closed')}},'.a','root'),/closed/);
});
test('layout waits for the requested viewport, scale, fonts and consecutive stable dimensions',async()=>{
  const panel={offsetWidth:100,offsetHeight:80},fonts=Promise.withResolvers();
  let frames=0;
  const env={innerWidth:640,innerHeight:480,devicePixelRatio:1,requestAnimationFrame(callback){
    frames++;
    if(frames===2)env.devicePixelRatio=2;
    if(frames===3)panel.offsetWidth=120;
    callback();
  },document:{fonts:{status:'loading',ready:fonts.promise},querySelector:()=>({shadowRoot:{querySelector:()=>panel}})}};
  const run=()=>runInNewContext('('+painted.toString()+')({width:640,height:480,scale:2})',env);
  const ready=run();
  assert.equal(frames,0);
  fonts.resolve();
  assert.equal(await ready,true);
  assert.equal(frames,4);
  env.innerWidth=641;
  assert.equal(await run(),false);
});
test('variant reuse shares only validated sources, isolated module maps and mounts remain fresh',async()=>{
  let reads=0;
  const load=async()=>({file:'fixture-'+(++reads),css:'css',panelCss:'p',centerCss:'c',modules:new Map([['chart',Object.freeze({css:'ok'})]])});
  const widget={setting:'a',mount(assets){
    assert.equal(assets.modules.get('chart').css,'ok');
    assets.modules.clear();
    return [this.setting,assets.file];
  }};
  const mount=variantMount(widget,load,true);
  assert.deepEqual(await mount(),['a','fixture-1']);
  widget.setting='b';
  assert.deepEqual(await mount(),['b','fixture-1']);
  assert.deepEqual(await variantMount(widget,load,true)(),['b','fixture-2']);
  const reload=variantMount(widget,load,false);
  assert.deepEqual(await reload(),['b','fixture-3']);
  assert.deepEqual(await reload(),['b','fixture-4']);
  await assert.rejects(variantMount(widget,async()=>{throw Error('invalid source')},true)(),/invalid source/);
});
test('browser exit cancels its watchdog and a still-running process retains the timeout path',async t=>{
  const cleared=t.mock.method(globalThis,'clearTimeout');
  const set=t.mock.method(globalThis,'setTimeout');
  await waitForClose(Promise.resolve());
  assert.equal(set.mock.calls[0].arguments[1],1800);
  assert.equal(cleared.mock.calls[0].arguments[0],set.mock.calls[0].result);
  await waitForClose(new Promise(()=>{}),10);
  assert.equal(cleared.mock.calls[1].arguments[0],set.mock.calls[1].result);
  await assert.rejects(waitForClose(Promise.reject(Error('close failed')),10),/close failed/);
  assert.equal(cleared.mock.calls[2].arguments[0],set.mock.calls[2].result);
});
