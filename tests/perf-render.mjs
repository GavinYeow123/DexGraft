// Windows offline benchmark. From a trusted checkout:
// node tests/perf-render.mjs --baseline --runs=21
// Omit --baseline for an exported source tree. No release assets are generated.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cp,lstat,mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {delay} from '../src/bridge.mjs';
import {defaults} from '../src/settings.mjs';
import {fixtureWidget,withOfflineFixture} from './perf-mount.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const baseline='3a8dd270b02afd5b836dc585483c6fb0590b65e0';
const args=process.argv.slice(2);
assert(args.every(arg=>arg==='--baseline' || /^--runs=[1-9]\d?$/.test(arg)));
const runs=Number(args.find(arg=>arg.startsWith('--runs='))?.slice(7)??21);
const temp=await realpath(tmpdir()), lab=await mkdtemp(join(temp,'dexgraft-render-'));
const now=()=>performance.now(),round=n=>+n.toFixed(3);
const settings={...defaults,keke:false};
const privacy={reviewed:true,language:'zh-CN',history:false,content:false,pricing:false,retention:'memory'};
const panel='document.querySelector("[data-pt-stage-one]").shadowRoot';
const rail='<nav role="navigation" style="position:fixed;right:0;top:0;width:160px;padding:0">'+
  '<div data-app-action-sidebar-scroll><div data-sidebar-nav-list style="display:flex;flex-direction:column">'+
  '<button data-sidebar-destination data-sidebar-cycle-item>新对话</button>'+
  '<button class="sidebar-item" data-state="closed"><div><span class="icon-leading-slot"></span>'+
  '<span class="text-fade-truncate">更多</span></div></button></div></div></nav>';
const probeName='perf-lookup';
// Real lookup code and a deterministic catalogue, generated only in the temporary copy.
const entries=Array.from({length:5452},(_,i)=>String((i+1)*48271).padStart(9,'0'));
const probe='(function createLookup(){const rows='+JSON.stringify(entries)+';return {lookup:index=>rows[index]}})';
assert(Math.abs(probe.length-64*1024)<128);

async function variants() {
  const list={};
  const load=name=>import(pathToFileURL(join(lab,name,'src','bridge.mjs')));
  if(args.includes('--baseline')) {
    // Pin the trusted release instead of executing arbitrary files from a user path.
    const archive=join(lab,'baseline.tar');
    execFileSync('git',['archive','--format=tar','--output='+archive,baseline,'src'],{cwd:root,windowsHide:true});
    const old=join(lab,'v112');
    await mkdir(old);
    execFileSync('tar',['-xf',archive,'-C',old],{windowsHide:true});
    list.v112=await load('v112');
  }
  // One volume, adjacent directories and an identical starting snapshot.
  const original=join(lab,'current','src'),copy=join(lab,'expanded','src');
  await cp(join(root,'src'),original,{recursive:true});
  await cp(original,copy,{recursive:true});
  const manifest=join(copy,'render-assets.mjs');
  assert((await lstat(manifest)).isFile());
  const source=await readFile(manifest,'utf8');
  const marker=/export const features\s*=\s*\[/;
  assert.match(source,marker);
  const item={name:probeName,script:probeName+'.js',requires:['quota']};
  await writeFile(manifest,source.replace(marker,'$&\n  '+JSON.stringify(item)+','));
  await writeFile(join(copy,item.script),probe,{flag:'wx'});
  list.current=await load('current');
  list.expanded=await load('expanded');
  return list;
}

// Keep references only during the measured operation. Parse after timing, using
// exactly what send() received including the real request and execution IDs.
const frames=[];
const send=WebSocket.prototype.send;
function record(data) {
  frames.push(data);
  return send.call(this,data);
}
function bytes(data) {return Buffer.byteLength(data,'utf8');}
function expressionOf(data) {
  const command=JSON.parse(data);
  assert.equal(command.method,'Runtime.evaluate');
  return command.params.expression;
}
async function enter(conn) {
  for(const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
    {type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,...(type==='keyDown'?{text:'\r'}:{})});
}
async function focus(page,selector,scope=panel) {
  const button=scope+'.querySelector('+JSON.stringify(selector)+')';
  assert(await page('(()=>{const b='+button+';if(!b?.checkVisibility()||b.disabled)return false;'+
    'b.focus();return '+scope+'.activeElement===b})()'),selector);
}
async function openHub({conn,page},w) {
  const state=await w.pulse();
  assert.equal(state.id,'11111111-1111-4111-8111-111111111111');
  const stamp=h=>new Date(Date.now()-120000+h*3600000).toISOString();
  const window={name:'secondary',minutes:10080,resetsAt:stamp(84),usedPct:38,remainingPct:62,
    history:[26,29,38],observed:[stamp(-18),stamp(-3),stamp(0)]};
  const data={model:'fixture',asOf:stamp(0),windows:[{id:'codex',plan:'plus',at:stamp(0),windows:[window]}]};
  assert(await w.update(state.id,data,settings,state.epoch));
  await page('document.body.insertAdjacentHTML("beforeend",'+JSON.stringify(rail)+')');
  for(let n=0;n<30&&!await page('!!document.querySelector("[data-pt-rail-entry]")');n++) await delay(20);
  await focus(page,'[data-pt-rail-entry]','document');
  await enter(conn);
  const result=await conn.send('Runtime.evaluate',{expression:'Promise.all('+panel+
    '.querySelector(".panel").getAnimations().filter(a=>a.animationName==="pt-pop-in").map(a=>a.finished)).then(()=>true)',
    returnByValue:true,awaitPromise:true,timeout:1800});
  assert.equal(result.result.value,true);
}
async function deliver(w,state,name,metrics,key) {
  assert.equal(state.feature?.name,name);
  const start=frames.length,begin=now();
  assert(await w.deliverFeature(state,settings));
  metrics[key+'TransferMs']=round(now()-begin);
  return frames.slice(start);
}
function transfers(calls,metrics,key) {
  const deliveries=calls.filter(data=>data.includes('?.acceptFeature?.('));
  assert.equal(deliveries.length,calls.length?1:0);
  metrics[key+'Bytes']=calls.length?bytes(deliveries[0]):0;
  // Include the controller's Page.getFrameTree document recheck separately.
  metrics[key+'DeliveryBytes']=calls.reduce((total,data)=>total+bytes(data),0);
}
async function visit({conn,page},w,name,key,needCode,metrics) {
  const quota=name==='quota-chart',selector=quota?'.pt-qc-slider':'.dg-requests .rq-row';
  await focus(page,quota?'.hub-quota':'.hub-requests');
  const prior=await w.pulse();
  assert(!prior.feature && prior.overview);
  const wake=w.waitForOverview(prior.overview,900,prior.wakeRevision);
  const start=frames.length,begin=now();
  await enter(conn);
  assert(await wake,'gesture did not wake idle controller');
  const state=await w.pulse();
  if(!needCode) assert(!state.feature,'unexpected module request');
  const calls=needCode?await deliver(w,state,name,metrics,key):[];
  if(quota) {
    assert(state.quotaRequest && !state.quotaRequest.manual && !state.quotaRequest.local);
  } else {
    assert.equal(state.requests.scope,'thread');
    const row={at:'2026-12-12T04:00:00Z',model:'fixture',input:100,output:12,total:112};
    assert(await w.requestReport(state.generation,state.epoch,state.requests.ticket,{rows:[row]}));
  }
  assert(await page('!!'+panel+'.querySelector('+JSON.stringify(selector)+')?.checkVisibility()'),selector);
  metrics[key+'Ms']=round(now()-begin);
  transfers(calls,metrics,key);
  assert.equal(frames.slice(start).filter(data=>data.includes('?.acceptFeature?.(')).length,needCode?1:0);
  assert(!(await w.pulse()).feature);
  await focus(page,'.hub-home');
  await enter(conn);
  assert(!await page('!!'+panel+'.querySelector('+JSON.stringify(selector)+')?.checkVisibility()'));
}
async function sample(fixture,adapter,lazy) {
  const w=await fixtureWidget(fixture,true,adapter.IsolatedWidget);
  w.config={settings,privacy};
  frames.length=0;
  const start=now(),assets=await adapter.readAssets(),checked=now();
  assert(await w.mount(assets));
  const mounted=now();
  const first=await w.pulse();
  const ready=now();
  assert(first.mounted && !first.feature);
  assert.equal(frames.length,2);
  const expression=expressionOf(frames[0]);
  assert(!expression.includes(entries.join('","')));
  if(lazy) {
    for(const {factory} of assets.modules.values()) assert(!expression.includes(factory));
  }
  const signature=createHash('sha256').update(expression).digest('hex');
  const metrics={preflightMs:round(checked-start),mountMs:round(mounted-checked),startupMs:round(ready-start),
    mountBytes:bytes(frames[0]),mountUnits:expression.length};
  const idle=now();
  for(let i=0;i<5;i++) {
    const state=await w.pulse();
    assert(state.mounted && !state.feature);
  }
  metrics.idlePulseMs=round((now()-idle)/5);
  assert.equal(frames.length,7);
  metrics.idlePulseBytes=bytes(frames.at(-1));
  await openHub(fixture,w);
  for(const [name,key] of [['quota-chart','quota'],['request-history','requests']]) {
    await visit(fixture,w,name,key+'First',lazy,metrics);
    await visit(fixture,w,name,key+'Repeat',false,metrics);
  }
  assert(!frames.some(data=>data.includes(entries.at(-1))),'probe transferred before trigger');
  assert(await w.remove());
  return {signature,metrics,inventory:assets.inventory};
}

// Test-only trigger in a separate, unmeasured mount. The production expressions
// above contain neither the probe nor its trigger. Exercise the same factory
// request, ticket, delivery and cache as both real features.
async function expansion(fixture,adapter) {
  const w=await fixtureWidget(fixture,true,adapter.IsolatedWidget);
  w.config={settings,privacy};
  const assets=await adapter.readAssets();
  const trigger='closeProbe(){releaseFeature("'+probeName+'");panel.querySelector("#perf-out").remove();},'+
    'openProbe(){const slot=document.createElement("output");slot.id="perf-out";panel.append(slot);'+
    'const draw=()=>{const module=useFeature("'+probeName+'",slot,{},()=>slot.isConnected&&!panel.hidden,draw);'+
    'if(module)slot.textContent=module.lookup(5451);};draw();},';
  assert.equal(assets.file.split('const api={').length,2);
  assert(await w.mount({...assets,file:assets.file.replace('const api={','const api={'+trigger)}));
  await openHub(fixture,w);
  const metrics={units:probe.length};
  for(const key of ['first','repeat']) {
    frames.length=0;
    const begin=now();
    await w.evaluate('globalThis.__codexPowertoolsStage1.openProbe()');
    const state=await w.pulse();
    if(key==='repeat')assert(!state.feature);
    const calls=key==='first'?await deliver(w,state,probeName,metrics,key):[];
    assert.equal(await fixture.page(panel+'.querySelector("#perf-out").textContent'),entries.at(-1));
    metrics[key+'Ms']=round(now()-begin);
    transfers(calls,metrics,key);
    assert.equal(frames.filter(data=>data.includes(entries.at(-1))).length,key==='first'?1:0);
    await w.evaluate('globalThis.__codexPowertoolsStage1.closeProbe()');
  }
  assert(await w.remove());
  return metrics;
}

function summarize(samples) {
  return Object.fromEntries(Object.keys(samples[0]).map(key=>{
    const values=samples.map(row=>row[key]).sort((a,b)=>a-b),mid=Math.floor(values.length/2);
    const median=values.length%2?values[mid]:round((values[mid-1]+values[mid])/2);
    return [key,{median,min:values[0],max:values.at(-1),...(values.length>=20?{p95:values[Math.ceil(values.length*.95)-1]}:{})}];
  }));
}
try {
  const adapters=await variants();
  const names=Object.keys(adapters),samples=Object.fromEntries(names.map(name=>[name,[]]));
  const profile=join(lab,'browser');
  await mkdir(profile);
  WebSocket.prototype.send=record;
  const signatures={},probeSamples=[],inventory={};
  const browser=await withOfflineFixture(profile,async fixture=>{
    for(let i=0;i<=runs;i++) {
      // Rotate the order to spread warm caches and background noise.
      const offset=i%names.length;
      for(const name of [...names.slice(offset),...names.slice(0,offset)]) {
        const {signature,metrics,inventory:files}=await sample(fixture,adapters[name],name!=='v112');
        if(files)inventory[name]=files;
        signatures[name]??=signature;
        assert.equal(signature,signatures[name]);
        if(i)samples[name].push(metrics);
      }
      assert.equal(signatures.current,signatures.expanded,'new feature changed the mount expression');
      assert.deepEqual(inventory.current,inventory.expanded.filter(row=>row.owner!==probeName));
      assert.equal(inventory.expanded.find(row=>row.owner===probeName).crlf,probe.length);
    }
    await expansion(fixture,adapters.expanded);
    for(let i=0;i<runs;i++)probeSamples.push(await expansion(fixture,adapters.expanded));
  });
  const results=Object.fromEntries(names.map(name=>[name,summarize(samples[name])]));
  const warnings=[];
  if(results.v112) {
    assert(results.current.mountBytes.max<results.v112.mountBytes.min);
    for(const [key,{median}] of Object.entries(results.v112)) {
      // No fixed wall-clock gate on a shared machine. Flag material changes
      // against the same interleaved run, ignoring sub-ms timing noise.
      if(key.endsWith('Ms') && results.current[key].median>median*1.5+1)warnings.push(key);
    }
  }
  console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,browser,runs,
    baseline:results.v112?baseline:undefined,signatures,results,probe:summarize(probeSamples),warnings,samples,probeSamples},null,2));
} finally {
  WebSocket.prototype.send=send;
  const location=await realpath(lab);
  assert(location===lab && dirname(location)===temp && /^dexgraft-render-[a-zA-Z0-9]{6}$/.test(basename(location)) &&
    !(await lstat(lab)).isSymbolicLink());
  await rm(lab,{recursive:true,maxRetries:6,retryDelay:300});
}
