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
import {fixture as signedFixture,target,adapter as version} from './signed-product.mjs';

async function queued(t) {
  const {home,runtime,act}=await signedFixture(t);
  const mine=await createLease(join(runtime,'active.lock'));
  await grantFixture(runtime);
  const {liveAdapter:adapter}=await import(pathToFileURL(join(home,'versions',VERSION,'src','runner.mjs')));
  await act('autoUpdate',true);
  const info=await act('auto');
  assert.equal(info.hotCandidate,true);
  assert.equal(info.pending,target);
  assert.equal(info.adapterInstalled,version);
  assert.equal(adapter.runtime,runtime);
  return {home,runtime,adapter,mine,candidate:{version,product:target},stopped:()=>false};
}

test('live updates refuse stale state, switches, lost ownership, changed grants and modified files',async t=>{
  const args=await queued(t);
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
  await appendFile(join(home,'versions',version,'src','runner.mjs'),'// unexpected');
  await reject({});
  assert.equal(probes,2);
  assert.equal((await selectBoot(home,before)).last,'UPDATE_CORRUPT');
});

test('signed adapter replaces its reader and isolated UI on one socket without touching the draft',
  {skip:process.platform!=='win32',timeout:60000},async t=>{
  const args=await queued(t);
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
    conn.send=async(method,params)=>{
      if (!failed && method==='Runtime.evaluate' && params.expression.includes('?.pulse()')) {
        failed=true;
        throw Error('WIDGET_GONE');
      }
      return send(method,params);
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
    const {source,calls}=await signedFixture(t,{product,version:second});
    const {perform}=await import(pathToFileURL(join(home,'versions',version,'src','lifecycle.mjs')));
    const act=(action,value,expected)=>perform({runtime,source,action,value,expected});
    assert.equal((await act('check')).kind,'adapter');
    assert.equal((await act('download',product)).downloaded,product);
    assert.equal((await act('install',undefined,product)).hotCandidate,true);
    assert(calls.some(url=>url.endsWith('.ptgz')));
    await assert.rejects(w.mainDocument(),/FRAME/);
    w.mainDocument=widget.mainDocument; // exact fixture URL check for the second reader too
    const latest=await applyLive({...args,adapter:next.adapter,widget:w,verify:verifyTarget,candidate:{version:second,product}});
    assert(latest);
    assert.equal(latest.widget.cdp,conn);
    assert.equal(latest.widget.generation,w.generation+1);
    assert.equal(await page(label),'DexGraft v'+product);
    assert.equal(await page('document.querySelectorAll("[data-pt-stage-one]").length'),1);
    assert.equal(await page('performance.timeOrigin'),before);
    assert.equal(await page(draft+'.textContent'),'keep my draft');
    assert.equal((await readState(home)).previous,version);
    checkLease(mine.file,mine);
    assert(await latest.widget.remove());
    assert.equal((await selectBoot(home,await readState(home))).active,version,'unconfirmed replacement reverts');
  });
});
