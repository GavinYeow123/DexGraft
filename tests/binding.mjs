import {optedIn,grantFixture} from './privacy-fixture.mjs';
import assert from 'node:assert/strict';
import {rendererInventory} from '../src/render-assets.mjs';
import {readFile,readdir,writeFile,mkdir,copyFile,appendFile,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {delay} from '../src/bridge.mjs';
import {checkKeke} from './keke-browser.mjs';
import {Tail} from '../src/telemetry.mjs';


// Test-only identifiers. The temporary suffix deliberately matches another
// valid synthetic rollout, so treating it as a real local ID fails the test.
const keys=[1,2,3,4].map(i=>String(i).repeat(8)+'-1234-4321-8099-'+String(i).repeat(12));
const [A,B,C,D]=keys;
const provisional='local:client-new-thread:'+B;
const host='document.querySelector("[data-pt-stage-one]")';
const shadow=host+'.shadowRoot';

function hiddenPinFixture([a,b,c],temporary) {
  globalThis.shelvedFixture=[...document.body.children];
  for (const child of shelvedFixture) child.remove();
  const stage=document.createElement('main');
  stage.id='binding-test';
  const side=document.createElement('aside');
  side.id='test-selection';
  side.setAttribute('aria-current','page');
  side.dataset.appActionSidebarThreadId=temporary;
  side.textContent='示例';
  stage.append(side);
  const turn=document.createElement('article');
  turn.dataset.turnKey='example';
  turn.textContent='示例';
  stage.append(turn);
  for (const [key,id] of [['cached-before',b],['current',a],['cached-after',c]]) {
    const footer=document.createElement('section');
    footer.id=key;
    footer.dataset.threadScrollFooter='';
    if (key!=='current') footer.style.display='none';
    const form=document.createElement('form');
    form.dataset.composer='';
    const composer=document.createElement('div');
    composer.dataset.codexComposerRoot='';
    const pin=document.createElement('span');
    pin.style.display='none';
    pin.dataset.aboveComposerConversationId=id;
    const editor=document.createElement('div');
    editor.contentEditable='true';
    editor.setAttribute('role','textbox');
    composer.append(pin,editor);
    form.append(composer);
    footer.append(form);
    stage.append(footer);
  }
  document.body.append(stage);
  return true;
}
const setup=page=>page('('+hiddenPinFixture.toString()+')('+JSON.stringify(keys)+','+JSON.stringify(provisional)+')');
const footer='document.getElementById("current")';
const side='document.getElementById("test-selection")';
const composer=footer+'.querySelector("[data-codex-composer-root]")';
const pin=composer+'.querySelector("[data-above-composer-conversation-id]")';
const label=shadow+'.querySelector(".label").textContent';

async function observations(page) {
  return page('('+function(){
    const count=selector=>document.querySelectorAll(selector).length;
    const visible=selector=>[...document.querySelectorAll(selector)].filter(el=>el.checkVisibility()).length;
    return {pins:count('[data-above-composer-conversation-id]'),visiblePins:visible('[data-above-composer-conversation-id]'),
      visibleEditors:visible('[contenteditable=true]'),visibleComposers:visible('[data-codex-composer-root]'),
      visibleFooters:visible('[data-thread-scroll-footer]'),hashEmpty:!location.hash};
  }.toString()+')()');
}

// The test copy uses the complete production renderer inventory without
// preloading modules in the browser or copying launch and update entry points.
export async function copyWatchSources(src,extra=[]) {
  const files=rendererInventory(await readdir(new URL('../src/',import.meta.url)));
  const controller=[
    'bridge.mjs','children.mjs','compaction.mjs','composition.mjs','cost.mjs','insights.mjs',
    'keke-art.mjs','keke-ext.mjs','keke-failure.mjs','keke-host.mjs','keke-player.mjs','keke-skin.mjs',
    'keke-success.mjs','local-stats.mjs','model-cache.mjs','network-env.mjs','overview-cache.mjs',
    'overview.mjs','price-feed.mjs','privacy.mjs','quota-history.mjs','quota-reader.mjs',
    'quota-refresh.mjs','render-assets.mjs','request-analysis.mjs','rollout.mjs','runner.mjs','settings.mjs','sidebar.mjs',
    'speed-labels.mjs','speed.mjs','telemetry.mjs','timing.mjs'
  ];
  for (const name of [...files.keys(),...controller,...extra])
    await copyFile(new URL('../src/'+name,import.meta.url),join(src,name));
}

async function environment({dir,widget,page}) {
  assert(await setup(page));
  const shape=await observations(page);
  assert.deepEqual(shape,{pins:3,visiblePins:0,visibleEditors:1,visibleComposers:1,visibleFooters:1,hashEmpty:true});
  const lab=join(dir,'pt-binding');
  const src=join(lab,'src'), run=join(lab,'.runtime'), sessions=join(lab,'sessions');
  const logs=join(sessions,'2026','12','12');
  for (const folder of [src,run,logs]) await mkdir(folder,{recursive:true});
  await copyWatchSources(src);
  const log=id=>join(logs,'rollout-test-'+id+'.jsonl');
  // Sidebar navigation visits Overview. Keep this temporary controller offline.
  const {PriceFeed}=await import(pathToFileURL(join(src,'price-feed.mjs')).href);
  PriceFeed.prototype.refresh=async function(){return this.current;};
  const {watch}=await import(pathToFileURL(join(src,'runner.mjs')).href);
  const {IsolatedWidget:LocalWidget}=await import(pathToFileURL(join(src,'bridge.mjs')).href);
  await grantFixture(run);
  const local=new LocalWidget(widget.cdp);
  local.config={...local.config,privacy:optedIn};
  for(const key of ['guard','context','document','mainDocument']) local[key]=widget[key];
  const report={switches:0,reloads:0};
  let done, failure;
  const status=join(run,'status.json');
  async function start() {
    await local.mount();
    done=watch(local,report,sessions).catch(e=>{failure=e;});
  }
  async function close() {
    await writeFile(join(run,'SAFE'),'');
    await done;
    assert(await local.remove());
    assert(await page('(()=>{document.getElementById("binding-test").remove();document.body.append(...shelvedFixture);delete globalThis.shelvedFixture;location.hash="";return true})()'));
    if (failure) throw failure;
  }
  async function until(condition,name,timeout=5500) {
    const end=Date.now()+timeout;
    do {
      if (failure) throw failure;
      if (await condition()) return;
      await delay(70);
    } while (Date.now()<end);
    throw Error('binding timeout '+name+' · '+report.data+' · '+report.sessionState+' / '+report.sessionReason);
  }
  return {shape,run,log,start,close,report,until,status,local};
}


// Distinct synthetic thread totals, on-turn estimates, completed-turn speeds,
// models, cache ratios and confirmed compactions reveal cross-thread leakage.
function example(id) {
  const i=keys.indexOf(id)+1;
  const model='example-'+i;
  // The second turn is live until its completion is actually appended.
  const base=Date.now()-32000;
  const line=(offset,type,payload)=>JSON.stringify({
    timestamp:new Date(base+offset*1000),type,payload
  })+'\n';
  const u=(input,cached,output)=>({input_tokens:input,cached_input_tokens:cached,output_tokens:output,
    total_tokens:input+output,reasoning_output_tokens:20,cache_write_input_tokens:0});
  const first=u(1000,900,100), second=u(9000*i,900*i*i,300*i), total=u(1000+9000*i,900+900*i*i,100+300*i);
  const turn=(number,start,model,effort,usage,cumulative)=>{
    const turn_id='synthetic-turn-'+number;
    return line(start,'event_msg',{type:'task_started',turn_id})+
      line(start+1,'turn_context',{turn_id,model,effort,...(i===1?{cwd:'synthetic-directory'}:{})})+
      line(start+5,'token_usage_record',{thread_id:id,turn_id,response_id:'synthetic-response-'+number,model,usage,
        turn_token_usage:usage,thread_token_usage:cumulative})+
      line(start+6,'event_msg',{type:'token_count',turn_id,info:{model_context_window:50000,last_usage_includes_reasoning:true,
        last_token_usage:usage,total_token_usage:cumulative}});
  };
  const finish=(n,seconds)=>line(seconds,'event_msg',{type:'task_complete',turn_id:'synthetic-turn-'+n,duration_ms:10000});
  const head=line(0,'session_meta',{id});
  const stream=turn(1,1,'starter','high',first,first)+finish(1,11)+
    Array.from({length:i%3},(_,j)=>line(13+j,'compacted',{compaction_response_id:'synthetic-compact-'+j})).join('')+
    turn(2,21,model,'max',second,total);
  return {head,stream,end:finish(2,31),model,context:second.total_tokens.toLocaleString('zh-CN'),speed:60*i,
    finalSpeed:30*i,cache:10*i,compactions:i%3,total:total.total_tokens.toLocaleString('zh-CN')};
}

export async function checkBinding(params) {
  const {page,ok,click}=params;
  await checkKeke(params);
  const {run,log,start,close,report,until,status,local}=await environment(params);
  const select=id=>page(pin+'.dataset.aboveComposerConversationId='+JSON.stringify(id));
  const sidebar=id=>page(side+'.dataset.appActionSidebarThreadId='+JSON.stringify(id));
  const pulse=()=>local.pulse();
  const text=selector=>page(shadow+'.querySelector('+JSON.stringify(selector)+').textContent');
  const title=selector=>page(shadow+'.querySelector('+JSON.stringify(selector)+').title');
  const visible=selector=>page('!!'+shadow+'.querySelector('+JSON.stringify(selector)+')?.checkVisibility()');
  const emptyCache=async()=>{
    assert.doesNotMatch(await text('.pt-step-cache'),/\d/);
    assert.doesNotMatch(await page('[...'+shadow+'.querySelectorAll(".pt-cache-row [title]")].map(el=>el.title).join()'),/\d/);
  };
  const speed=()=>text('.speed-label');
  const disk=async()=>JSON.parse(await readFile(status,'utf8'));
  const countHosts=()=>page('document.querySelectorAll("[data-pt-stage-one]").length');
  const paired=async (id,source='composer',complete=false)=>{
    const stats=example(id);
    const expected=(complete?stats.finalSpeed:stats.speed)+'.0 tok/s';
    await until(async()=>report.data==='paired' && report.sessionSource===source && report.rolloutMatched && report.statsLoaded &&
      (await page(label))?.includes(stats.context+' / 50,000') && (await speed())===expected,'load '+stats.model,13000);
    const p=await pulse();
    assert(p.mounted && p.hasData && p.activeComposerFound && p.sessionState==='identified');
    assert.equal(p.id,id);
    assert.equal(p.sessionSource,source);
    assert.equal(await countHosts(),1);
    return p;
  };
  async function quiet(state) {
    await until(()=>report.sessionState===state && !report.rolloutMatched && !report.statsLoaded,'quiet '+state);
    const p=await pulse();
    assert(!p.hasData && !p.id);
    assert.equal(p.sessionState,state);
    if (p.mounted && !p.kind) {
      // The test rail can keep the adapter mounted without a composer.
      assert.equal(await countHosts(),0);
      assert(await page('!!document.querySelector("[data-pt-rail-entry]")'));
    } else if (p.mounted) {
      assert.equal(await speed(),'—');
      await emptyCache();
      for (const sel of ['.compaction-details','.model-cache-details']) assert.equal(await text(sel),'');
    }
    return p;
  }
  async function inspect(id) {
    const s=example(id);
    await click('.entry');
    const model='.pt-ctx-pop .pt-pop-sub';
    const total='.pt-cr-total .pt-cr-pct';
    assert(await visible(model) && (await text(model)).includes(s.model));
    assert.equal(await title(total),s.context+' Token');
    assert.equal(parseFloat(await text('.pt-cache-row:not(.pt-cr-total) .pt-cr-pct')),s.cache);
    await click('.ctx-switch [data-scope=thread]');
    assert.equal(await title(total),s.total+' Token');
    if (s.compactions) {
      await click('.pt-compact-pill');
      assert(await visible(model) && (await text(model)).includes(s.model));
      assert(await visible('.compaction-details') && !await visible('.pt-step-cache'));
      assert((await title('.pt-compaction-audit')).includes('已确认 '+s.compactions+' 次'));
    } else {
      assert(!await visible('.pt-compact-pill') && !await visible('.compaction-details'));
    }
    await click('.pt-ctx-history');
    if(await page(shadow+'.querySelector("[data-opt=session-model]").checkVisibility()')){
      await click('[data-opt=session-model]');
      assert.equal((await pulse()).statsQuery,null);
    }
    await until(()=>page(shadow+'.querySelector("summary[data-mc=compare]")!==null'),'switch available');
    assert(await page(shadow+'.querySelector("summary[data-mc=compare]").parentElement.open'));
    if(!await page(shadow+'.querySelector("[data-panel=metrics]").open'))await click('[data-panel=metrics] summary');
    await until(async()=>(await text('.model-cache-details')).includes(s.model),'compare filled');
    const details=await text('.model-cache-details');
    assert(details.includes(s.model) && details.includes(Number(s.cache).toFixed(1)+'%') && details.includes(s.context),details);
    assert((await page('[...'+shadow+'.querySelectorAll(".mc-rate")].map(r=>r.title)')).includes(Number(s.cache).toFixed(2)+'%'));
    for (const other of keys.filter(k=>k!==id)) assert(!details.includes(example(other).model));
  }
  try {
    for (const id of [A,B,C]) {
      const rows=example(id);
      await writeFile(log(id),rows.head+rows.stream);
    }
    await start();
    const initial=await paired(A);
    assert(initial.provisionalSidebar && initial.scopedPinCount===1 && initial.sessionReason);
    await until(async()=>report.dynamicSpeedSeen && report.compactionSeen && report.modelCacheSeen &&
      report.modelChangeSeen && report.contextSeen && report.speedSeen,'all modules');
    const diagnostic=await disk();
    assert(diagnostic.activeComposerFound && diagnostic.provisionalSidebar && diagnostic.scopedPinCount===1);
    assert(diagnostic.rolloutMatched && diagnostic.statsLoaded && diagnostic.sessionSource==='composer');
    assert.equal(diagnostic.sessionState,'identified');
    assert(diagnostic.sessionReason);
    assert.doesNotMatch(JSON.stringify(diagnostic),/synthetic|example-|client-new-thread|[0-9a-f]{8}-[0-9a-f]{4}-|rollout-test|\.jsonl|50000|9,300|示例/);
    ok('P0 03 · hidden active pin overrides a temporary sidebar suffix that belongs to a different readable rollout');
    const written=(await stat(status)).mtimeMs;
    await delay(1150);
    assert.equal((await stat(status)).mtimeMs,written);
    ok('P0 diagnostics report verified identity, paired data and loaded statistics without identifiers or repeated idle writes');
    await page(side+'.hidden=true');
    const single=await paired(A);
    assert(!single.provisionalSidebar && single.scopedPinCount===1);
    assert.equal(await page('location.hash'),'');
    ok('P0 06 · an empty URL fragment requires no route fallback when the composer owns a real UUID');
    await page('for(const e of document.querySelectorAll("#cached-before,#cached-after"))e.remove()');
    assert.equal((await observations(page)).pins,1);
    await paired(A);
    ok('P0 01 · a single visible editor binds a display-none local identity');
    await page('(()=>{const c='+footer+';for(const [id,prev] of '+JSON.stringify([[B,true],[C,false]])+
      '){const x=c.cloneNode(true);x.querySelector("[data-pt-stage-one]")?.remove();x.id=prev?"cached-before":"cached-after";x.style.display="none";'+
      'x.querySelector("[data-above-composer-conversation-id]").dataset.aboveComposerConversationId=id;prev?c.before(x):c.after(x)}})()');
    assert.equal((await observations(page)).pins,3);
    assert.equal((await paired(A)).scopedPinCount,1);
    ok('P0 02 · three retained DOMs bind the middle active editor only, excluding both hidden histories');
    await sidebar('local:'+A);
    await page(side+'.hidden=false');
    await paired(A);
    ok('P0 07 · matching composer and selected sidebar identities preserve normal reading');
    await click('.entry');
    await click.openHub();
    await click('.hub-stats');
    await until(async()=>report.localStatsSeen && (await text('.pt-stats')).includes(example(A).model),'local stats appear');
    await click('.pt-month');
    await until(()=>page(shadow+'.querySelector(".pt-json")!==null'),'monthly load');
    await click('.pt-export-menu > summary');
    await click('.pt-json');
    assert((await text('.pt-stats')).includes('快照已固定'));
    const lastEpoch=(await pulse()).epoch;
    await page('(()=>{const el='+pin+';for(const id of '+JSON.stringify([B,A])+')el.dataset.aboveComposerConversationId=id})()');
    assert(!(await local.update(A,await new Tail(log(A),A).refresh(),initial.settings,lastEpoch)));
    assert((await paired(A)).epoch>lastEpoch);
    assert.equal(await text('.pt-stats'),'');
    assert.equal((await pulse()).statsQuery,null);
    ok('P1 real watch drops pending monthly export and selection on same-batch round trip');
    ok('P0 same observer batch A to B to A rejects an earlier A and reloads the current log');
    await page('document.getElementById("cached-before").style.display=""');
    await quiet('inactive');
    await page('document.getElementById("cached-before").style.display="none"');
    await paired(A);
    ok('P0 two visible editors disable binding despite a valid selected sidebar until one remains');
    await page('(()=>{const el='+pin+';el.style.cssText="display:block;width:0;height:0";'+footer+'.append(el)})()');
    assert.equal((await paired(A)).scopedPinCount,1);
    await page('(()=>{const el='+footer+'.querySelector("[data-above-composer-conversation-id]");el.style.display="none";'+composer+'.append(el)})()');
    await paired(A);
    ok('P0 zero-size metadata in the active footer outside its composer root is accepted');
    await inspect(A);
    await sidebar(B);
    await until(async()=> !(await text('.model-cache-details')) && await speed()==='—','clear stale modules',800);
    assert((await quiet('conflict')).activeComposerFound);
    assert(!await local.update(A,await new Tail(log(A),A).refresh(),initial.settings,initial.epoch));
    ok('P0 08 · conflicting local sidebar and active pin clear all views and reject late statistics');
    await sidebar(A);
    await paired(A);
    await page('(()=>{const x='+pin+'.cloneNode();x.id="second-pin";x.dataset.aboveComposerConversationId='+JSON.stringify(C)+';'+composer+'.append(x)})()');
    assert.equal((await quiet('conflict')).scopedPinCount,2);
    await page('document.getElementById("second-pin").remove()');
    await paired(A);
    ok('P0 09 · two conflicting hidden UUIDs in the active root suspend binding, then recover after removal');
    // Also exercise the no-anchor case, with no sidebar to keep the adapter mounted.
    await page('document.getElementById("pt-test-rail")?.remove()');
    await page(footer+'.style.display="none"');
    const hidden=await quiet('inactive');
    assert(!hidden.mounted && !hidden.activeComposerFound && await countHosts()===0);
    ok('P0 10 · a selected sidebar cannot bind when every retained editor is hidden');
    await page(footer+'.style.display=""');
    await paired(A);
    await page('(()=>{'+side+'.dataset.appActionSidebarThreadId='+JSON.stringify(provisional)+';'+pin+'.removeAttribute("data-above-composer-conversation-id")})()');
    const waiting=await quiet('waiting');
    assert(waiting.provisionalSidebar && !waiting.scopedPinCount);
    assert.match(await page(label),/等待会话创建/);
    ok('P0 04 · only a provisional selection waits without reading the real rollout sharing its suffix');
    await page(composer+'.querySelector("span").dataset.aboveComposerConversationId='+JSON.stringify(A));
    await paired(A);
    await sidebar('local:'+A);
    await paired(A);
    ok('P0 05 · a real hidden pin appears before sidebar confirmation and automatically reactivates the statistics');
    const before=await paired(A);
    const pending=new Tail(log(A),A).refresh();
    let release;
    const gate=new Promise(resolve=>{release=resolve;});
    const delivery=pending.then(async value=>{await gate;return local.update(A,value,before.settings,before.epoch);});
    await page(side+'.hidden=true');
    await select(B);
    await paired(B);
    release();
    assert.equal(await delivery,false);
    await paired(B);
    ok('P0 12 · delayed A delivery through the real bridge cannot overwrite B after the B snapshot was committed');
    await inspect(B);
    await select(A);
    await paired(A);
    await inspect(A);
    ok('P0 18 · active thread swaps context, usage, speed, confirmations, request model and cache without stale fields');
    const old=await pulse();
    await select(B);
    await select(C);
    await paired(C);
    assert(!await local.update(A,await pending,old.settings,old.epoch));
    await inspect(C);
    ok('P0 11 · rapid A to B to C renders only the final thread, including its zero compactions');
    await select(D);
    await until(()=>['NO_LOG','no-log'].includes(report.data) && !report.rolloutMatched && !report.statsLoaded,'uncreated rollout');
    assert(!(await pulse()).hasData);
    assert.equal(await speed(),'—');
    assert.equal(await text('.model-cache-details'),'');
    await emptyCache();
    const created=example(D);
    await writeFile(log(D),created.head);
    await until(()=>report.rolloutMatched && !report.statsLoaded,'header only',13500);
    assert.equal(await speed(),'—');
    await emptyCache();
    ok('P0 13 · a new ID with no file and then only a metadata header never inherits prior usage or speed');
    await appendFile(log(D),created.stream);
    await paired(D);
    await appendFile(log(D),created.end);
    await paired(D,'composer',true);
    ok('P0 14 · a missing file is discovered automatically and later appends update live speed and the completed average');
    await page('(()=>{const old='+footer+', fresh=old.cloneNode(true);fresh.querySelector("[data-pt-stage-one]")?.remove();'+
      'fresh.querySelector("[data-above-composer-conversation-id]").dataset.aboveComposerConversationId='+JSON.stringify(A)+';old.replaceWith(fresh)})()');
    await paired(A);
    assert(await page(footer+'.contains('+host+')'));
    ok('P0 15 · replacing the complete footer, composer root and editor automatically binds the new hidden pin');
    await page('document.body.insertAdjacentHTML("beforeend",\'<nav id="test-settings" aria-label="设置"></nav>\')');
    await until(()=>report.anchor==='settings' && !report.statsLoaded && !report.rolloutMatched,'settings');
    assert(!(await pulse()).hasData);
    await page('document.getElementById("test-settings").remove()');
    await paired(A);
    ok('P0 16 · settings temporarily unbind the reader and returning restores the active conversation');
    await sidebar(A);
    await page(side+'.hidden=false');
    await select('remote:'+A);
    await quiet('unsupported');
    await select('not-a-local-id');
    await quiet('unsupported');
    await select('');
    await quiet('unsupported');
    await select(A);
    await paired(A);
    await sidebar('remote:'+B);
    await quiet('unsupported');
    await sidebar(A);
    await paired(A);
    ok('P0 empty active pin and remote sidebar never authorize fallback to another local source');
    ok('P0 17 · remote or malformed composer metadata cannot fall back to a selected local conversation');
    await page(pin+'.removeAttribute("data-above-composer-conversation-id")');
    await paired(A,'sidebar');
    // The same editor survives the whole A -> B -> A change. Mutation delivery
    // sees only the final DOM, so checking the visible ID alone is insufficient.
    const snapshot=await new Tail(log(A),A).refresh();
    for(const [attribute,active] of [['aria-current','page'],['aria-selected','true']]){
      await page(`(()=>{
        const a=${side};
        a.removeAttribute("aria-current");a.setAttribute("${attribute}","${active}");
        const b=a.cloneNode(true);
        b.id="alternate-thread";b.removeAttribute("${attribute}");
        b.dataset.appActionSidebarThreadId=${JSON.stringify(B)};
        a.after(b);
      })()`);
      const start=await paired(A,'sidebar');
      assert.equal(start.scopedPinCount,0);
      await page(`(()=>{
        const a=${side},b=document.getElementById("alternate-thread");
        a.removeAttribute("${attribute}");b.setAttribute("${attribute}","${active}");
        b.removeAttribute("${attribute}");a.setAttribute("${attribute}","${active}");
      })()`);
      assert.equal(await local.update(A,snapshot,start.settings,start.epoch),false,attribute+' stale delivery');
      assert((await paired(A,'sidebar')).epoch>start.epoch);
      await page('document.getElementById("alternate-thread").remove()');
    }
    const selected=await paired(A,'sidebar');
    await page(`(()=>{
      const row=${side};
      row.dataset.appActionSidebarThreadId=${JSON.stringify(B)};
      row.dataset.appActionSidebarThreadId=${JSON.stringify(A)};
    })()`);
    assert.equal(await local.update(A,snapshot,selected.settings,selected.epoch),false);
    const rebound=await paired(A,'sidebar');
    await page(`(()=>{
      const chat=document.createElement('div'),row=${side}.cloneNode(true);
      chat.dataset.messageId='example';row.id='ignored-thread';
      row.dataset.appActionSidebarThreadId=${JSON.stringify(B)};
      chat.append(row);document.body.append(chat);
      const unrelated=document.createElement('button');
      document.body.append(unrelated);
      for(const el of [row,unrelated]) {
        el.setAttribute('aria-selected','false');el.setAttribute('aria-selected','true');
      }
      chat.remove();unrelated.remove();
    })()`);
    assert.equal((await pulse()).epoch,rebound.epoch);
    ok('sidebar-only selection and ID round trips reject old results without invalidating chat content or unrelated selections');
    await page('(()=>{'+side+'.hidden=true;location.hash="/local/'+B+'"})()');
    await paired(B,'url');
    await page(composer+'.querySelector("span").dataset.aboveComposerConversationId='+JSON.stringify(A));
    await quiet('conflict');
    await page('location.hash=""');
    await paired(A);
    ok('P0 fallbacks · selected sidebar and anchored URL work independently, but a conflicting URL blocks both');
    await sidebar(provisional);
    await page(side+'.hidden=false');
    await writeFile(join(run,'RELOAD'),'');
    await until(()=>report.reloads===1,'reload');
    const renewed=await paired(A);
    assert(renewed.generation>initial.generation && renewed.provisionalSidebar);
    await inspect(A);
    ok('P0 reload · explicit isolated watch reload resolves the same hidden identity, one widget and all module outputs');
  } finally { await close(); }
}
