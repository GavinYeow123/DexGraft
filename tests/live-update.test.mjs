import assert from 'node:assert/strict';
import test from 'node:test';
import {appendFile,mkdir,writeFile,unlink,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {applyLive} from '../src/live-update.mjs';
import {createLease,readState,checkLease,selectBoot} from '../src/version-store.mjs';
import {VERSION,defaults} from '../src/settings.mjs';
import {IsolatedWidget} from '../src/bridge.mjs';
import {grantFixture,optedIn} from './privacy-fixture.mjs';
import {withOfflineFixture} from './perf-mount.mjs';
import {fixture as signedFixture,bundleFixture,target,adapter as version} from './signed-product.mjs';

async function queued(t,bundled=false) {
  const {home,runtime,act,offer}=await (bundled?bundleFixture:signedFixture)(t);
  const mine=await createLease(join(runtime,'active.lock'));
  await grantFixture(runtime);
  const {liveAdapter:adapter}=await import(pathToFileURL(join(home,'versions',VERSION,'src','runner.mjs')));
  await act('autoUpdate',true);
  const info=await act('auto');
  assert.equal(info.hotCandidate,true);
  assert.equal(info.pending,target);
  assert.equal(info.adapterInstalled,version);
  assert.equal(adapter.runtime,runtime);
  return {home,runtime,adapter,mine,offer,candidate:{version,product:target},stopped:()=>false};
}

for(const bundled of [false,true])test((bundled?'V2 ':'')+'live updates refuse stale state, switches, lost ownership, changed grants and modified files',async t=>{
  const args=await queued(t,bundled);
  const {home,mine,runtime}=args;
  const before=await readState(home);
  const frame={id:'frame',loader:'page'};
  let mounts=0,probes=0,loads=0;
  const widget={cdp:{open:true,send(){loads++;}},document:frame,mainDocument:async()=>frame,
    config:{privacy:optedIn},mount(){mounts++;}};
  const reject=async extra=>{
    assert.equal(await applyLive({...args,widget,verify(){probes++;},...extra}),null);
    assert.deepEqual(await readState(home),before);
    checkLease(mine.file,mine);
    assert.equal(mounts,0);
    assert.equal(loads,0);
  };
  await reject({candidate:{version,product:'999.0.0'}});
  await reject({candidate:{version:'0.18.1',product:target}});
  await reject({stopped:()=>true});
  await reject({mine:{...mine,token:'old'}});
  for(const file of ['updates.lock','boot.pid','uninstall.pending','.runtime/SAFE']) {
    const path=join(home,file);
    await writeFile(path,'busy');
    await reject({});
    assert.equal(await readFile(path,'utf8'),'busy');
    await unlink(path);
  }
  assert.equal(probes,0);
  await reject({verify(){throw Error('TARGET_CHANGED');}});
  await reject({widget:{...widget,mainDocument:async()=>({...frame,loader:'changed'})}});
  await unlink(join(runtime,'privacy.json'));
  await reject({});
  assert.equal(probes,2);
  await appendFile(join(home,'versions',version,'src',bundled?'request-history.js':'runner.mjs'),'// unexpected');
  await reject({});
  assert.equal(probes,2);
  assert.equal((await selectBoot(home,before)).last,'UPDATE_CORRUPT');
});

// Ask the newly mounted reader for a chart through the real isolated-world
// request. Keyboard activation never uses a synthetic click or external data.
async function checkChart({widget,conn,page,mark,stale}){
  const root='document.querySelector("[data-pt-stage-one]").shadowRoot';
  const activate=async selector=>{
    const focused=await conn.send('Runtime.evaluate',{expression:'(async()=>{const root='+root+';'+
      'await Promise.all(root.querySelector(".panel").getAnimations().filter(a=>a.animationName==="pt-pop-in").map(a=>a.finished));'+
      'const b=root.querySelector('+JSON.stringify(selector)+');'+
      'if(!b?.checkVisibility({opacityProperty:true})||b.disabled)return false;b.focus();return root.activeElement===b;})()',
      returnByValue:true,awaitPromise:true,timeout:1800});
    assert(focused.result.value,selector);
    for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',
      {type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,...(type==='keyDown'?{text:'\r'}:{})});
  };
  const p=await widget.pulse();
  assert(p.id && !p.feature);
  const at=new Date().toISOString(),resetsAt=new Date(Date.now()+9000000).toISOString();
  const windows=[{id:'codex',plan:'plus',at,windows:[{name:'primary',minutes:300,resetsAt,usedPct:38,remainingPct:62}]}];
  assert(await widget.update(p.id,{asOf:at,windows},p.settings,p.epoch));
  await activate('.entry');
  await activate('.pt-ctx-settings');
  await activate('.hub-quota');
  const request=await widget.pulse();
  assert.equal(request.feature?.name,'quota-chart');
  assert.equal(await page(root+'.querySelector(".pt-qc-plot")'),null);
  if(stale){
    assert(!await widget.deliverFeature(stale));
    assert.deepEqual((await widget.pulse()).feature,request.feature);
  }
  assert(await widget.deliverFeature(request));
  assert(await page('!!'+root+'.querySelector(".pt-qc-plot")'));
  assert.equal(await page('getComputedStyle('+root+'.querySelector(".pt-qd-chart")).getPropertyValue("--bundle-revision").trim()'),mark);
  await activate('.hub-dismiss');
  assert(!(await widget.pulse()).panelOpen);
  return request;
}

for(const bundled of [false,true])test((bundled?'V2 ':'')+'signed adapter replaces its reader and isolated UI on one socket without touching the draft',
  {skip:process.platform!=='win32',timeout:60000},async t=>{
  const args=await queued(t,bundled);
  const {home,runtime,mine,adapter}=args;
  const profile=join(home,'browser');
  await mkdir(profile);
  await withOfflineFixture(profile,async({conn,page,fixture,verifyTarget})=>{
    const widget=new IsolatedWidget(conn,{settings:defaults,privacy:optedIn});
    await assert.rejects(widget.attach(),/FRAME/);
    widget.mainDocument=async()=>{
      const {frameTree:{frame}}=await conn.send('Page.getFrameTree');
      assert.equal(frame.url,fixture);
      return {id:frame.id,loader:frame.loaderId};
    };
    widget.document=await widget.mainDocument();
    const world=await conn.send('Page.createIsolatedWorld',{frameId:widget.document.id,worldName:'dg-live-fixture'});
    widget.context=world.executionContextId;
    widget.guard='self===top && location.href==='+JSON.stringify(fixture);
    assert(await widget.mount());
    const draft='document.querySelector("[contenteditable]")';
    await page(draft+'.textContent="keep my draft"');
    const before=await page('performance.timeOrigin');
    const label='document.querySelector("[data-pt-stage-one]").shadowRoot.querySelector(".pt-release-title strong").textContent';
    assert.equal(await page(label),'DexGraft v'+adapter.product);
    const attempt=()=>applyLive({...args,widget,verify:verifyTarget});

    // If the panel opens during preflight the in-world guard must win.
    const key='globalThis.__codexPowertoolsStage1';
    await widget.evaluate('('+key+'.canApply=()=>false,true)');
    assert.equal(await attempt(),null);
    assert.equal((await readState(home)).pending,version);
    assert.equal(await page(label),'DexGraft v'+adapter.product);
    assert(await widget.mount());

    // Simulate a failed first heartbeat after the new renderer has replaced the old one.
    const send=conn.send;
    let failed=false;
    conn.send=async(method,params,...args)=>{
      if (!failed && method==='Runtime.evaluate' && params.expression.includes('?.pulse()')) {
        failed=true;
        throw Error('WIDGET_GONE');
      }
      return send(method,params,...args);
    };
    assert.equal(await attempt(),null);
    conn.send=send;
    assert(failed);
    assert.equal((await readState(home)).active,VERSION);
    assert.equal(await page(label),'DexGraft v'+adapter.product);
    assert((await widget.pulse()).mounted);

    const next=await attempt();
    assert(next);
    assert.equal(next.adapter.version,version);
    assert.notEqual(next.adapter.watch,adapter.watch);
    assert.equal(next.widget.cdp,conn);
    assert.equal(next.widget.context,world.executionContextId);
    assert.equal(await page(label),'DexGraft v'+target);
    assert.equal(await page('document.querySelectorAll("[data-pt-stage-one]").length'),1);
    assert.equal(await page('performance.timeOrigin'),before);
    assert.equal(await page(draft+'.textContent'),'keep my draft');
    checkLease(mine.file,mine);
    const state=await readState(home);
    assert.equal(state.previous,VERSION);
    assert.equal(state.active,version);
    assert.equal(state.trial,version);
    assert.equal(state.pending,'');
    const sessions=join(home,'sessions');
    await mkdir(sessions);
    // Run the new reader through a real confirmation pulse. Limit this
    // fixture to its own empty session directory and local status reads.
    const w=next.widget;
    const pulse=w.pulse.bind(w);
    let count=0;
    w.pulse=async()=>({...await pulse(),action:count++?'remove':null});
    w.waitForOverview=async()=>{};
    await next.adapter.watch(w,{connected:true,ownerVerified:true,switches:0,reloads:0},sessions);
    assert.equal((await readState(home)).last,'BOOT_OK');
    assert.equal((await readState(home)).trial,'');
    assert.equal(JSON.parse(await readFile(join(runtime,'status.json'),'utf8')).phase,'mounted');
    const toast='document.querySelector("[data-pt-stage-one]").shadowRoot.querySelector(".dg-update-notice[data-tone=info]").textContent';
    assert.match(await page(toast),new RegExp(target.replaceAll('.','[.]')));
    // A second signed release must use the new reader on the original socket.
    const product=target.slice(0,-1)+'1',second='0.99.1';
    const {source,calls}=await args.offer({product,version:second,bundled,
      edit:bundled?src=>appendFile(join(src,'quota-chart.css'),'\n.pt-qd-chart { --bundle-revision: second; }\n'):undefined});
    const {perform}=await import(pathToFileURL(join(home,'versions',version,'src','lifecycle.mjs')));
    const act=(action,value,expected)=>perform({runtime,source,action,value,expected});
    assert.equal((await act('check')).kind,'adapter');
    assert.equal((await act('download',product)).downloaded,product);
    assert.equal((await act('install',undefined,product)).hotCandidate,true);
    assert(calls.some(url=>url.endsWith('.ptgz')));
    await assert.rejects(w.mainDocument(),/FRAME/);
    w.mainDocument=widget.mainDocument; // exact fixture URL check for the second reader too
    const network=calls.length;
    w.pulse=pulse;
    const stale=bundled?await checkChart({widget:w,conn,page,mark:''}):null;
    const latest=await applyLive({...args,adapter:next.adapter,widget:w,verify:verifyTarget,candidate:{version:second,product}});
    assert(latest);
    assert.equal(latest.widget.cdp,conn);
    assert.equal(latest.widget.generation,w.generation+1);
    assert.equal(await page(label),'DexGraft v'+product);
    assert.equal(await page('document.querySelectorAll("[data-pt-stage-one]").length'),1);
    assert.equal(await page('performance.timeOrigin'),before);
    assert.equal(await page(draft+'.textContent'),'keep my draft');
    assert.equal((await readState(home)).previous,version);
    if(bundled){
      await assert.rejects(latest.widget.mainDocument(),/FRAME/);
      latest.widget.mainDocument=widget.mainDocument;
      await checkChart({widget:latest.widget,conn,page,mark:'second',stale});
      assert.equal(await page(draft+'.textContent'),'keep my draft');
      assert.equal(calls.length,network,'hot mount and first use must stay local');
    }
    checkLease(mine.file,mine);
    assert(await latest.widget.remove());
    assert.equal((await selectBoot(home,await readState(home))).active,version,'unconfirmed replacement reverts');
  });
});
