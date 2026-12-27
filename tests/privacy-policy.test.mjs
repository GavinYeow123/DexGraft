import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import nativeFs from 'node:fs';
import fs,{cp,link,lstat,mkdir,mkdtemp,readFile,readdir,realpath,rm,symlink,unlink,writeFile} from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {checkedPrivacy,effectiveSettings,initializePrivacy,privacyRequest,readPrivacy,savePrivacy,undecided} from '../src/privacy.mjs';
import {checkedSettings,defaults,readSettings,saveSettings} from '../src/settings.mjs';

const current='11111111-1111-4111-8111-111111111111', other='22222222-2222-4222-8222-222222222222';
const local={language:'en',history:false,content:false,pricing:false,retention:'memory'};
const dated={...local,history:true,retention:'7'};
const reviewed=value=>({reviewed:true,...value});
const save=(value,ticket=1)=>({action:'save',value,ticket});
const generous={...defaults,enabled:true,context:true,usage:true,sidebar:true,sidebarModel:true,includeAgents:true,
  quota:true,quotaHistory:true,priceUpdates:true,localStats:true};

async function fixture(t) {
  const dir=await mkdtemp(join(await realpath(tmpdir()),'dexgraft-policy-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4}));
  const rt=join(dir,'.runtime');
  await mkdir(rt);
  return {dir,rt,file:join(rt,'privacy.json'),cache:join(rt,'overview-cache.json')};
}

test('enhanced startup sets all features once, follows the system language and keeps later opt-outs',async t=>{
  for (const [locale,language] of [['zh-CN','zh-CN'],['zh-HK','zh-CN'],['en-US','en'],['de-DE','en']]) {
    const {rt,file}=await fixture(t);
    assert.deepEqual(await readPrivacy(rt),undecided);
    assert.deepEqual(await readdir(rt),[]);
    const initial=await initializePrivacy(rt,locale);
    assert.deepEqual(initial,reviewed({...dated,content:true,pricing:true,language}));
    const settings=effectiveSettings((await readSettings(rt)).settings,initial);
    assert.deepEqual(settings,defaults);
    await savePrivacy(rt,reviewed(local),initial);
    const before=await readFile(file);
    assert.deepEqual(await initializePrivacy(rt,'zh-CN'),reviewed(local));
    assert.deepEqual(await readFile(file),before);
    await unlink(file);
    assert.deepEqual(await initializePrivacy(rt,'zh-CN'),undecided);
    await assert.rejects(lstat(file),{code:'ENOENT'});
    await savePrivacy(rt,reviewed(local),undecided);
    assert.deepEqual(await initializePrivacy(rt,'zh-CN'),reviewed(local));
  }
});

// Pause the first exclusive write at the point where the old initializer
// exposed a partially written policy. Never inspect the real user runtime.
async function interceptFirstWrite(t,{rt},intercept) {
  const original=fs.open;
  let used=false;
  const hook=t.mock.method(fs,'open',async(path,flags,...args)=>{
    const h=await original(path,flags,...args);
    if (!used && flags==='wx' && path.startsWith(join(rt,'privacy.json'))) {
      used=true;
      intercept(h);
    }
    return h;
  });
  syncBuiltinESMExports();
  try {
    const result=await initializePrivacy(rt,'en-US');
    assert(used);
    return result;
  } finally {hook.mock.restore();syncBuiltinESMExports();}
}
test('failed initial writes and flushes leave no partial policy and can be retried',async t=>{
  for (const operation of ['writeFile','sync']) {
    const f=await fixture(t);
    const result=await interceptFirstWrite(t,f,h=>{
      h[operation]=async()=>{
        if (operation==='writeFile') await h.write('{"version":');
        throw Error('DISK_FULL');
      };
    });
    assert.deepEqual(result,{...undecided,blocked:true});
    assert.deepEqual(await readdir(f.rt),[]);
    assert.deepEqual(await initializePrivacy(f.rt,'en-US'),reviewed({...dated,content:true,pricing:true}));
    assert.equal((await lstat(f.file)).nlink,1);
  }
});
test('first startup preserves a concurrent opt-out and cannot resurrect a missing initialized policy',async t=>{
  for (const lost of [false,true]) {
    const f=await fixture(t);
    let saved;
    const result=await interceptFirstWrite(t,f,h=>{
      const sync=h.sync.bind(h);
      h.sync=async()=>{
        await sync();
        await savePrivacy(f.rt,reviewed(local),undecided);
        saved=await readFile(f.file);
        if (lost) {
          await writeFile(join(f.rt,'privacy.initialized'),'');
          await unlink(f.file);
        }
      };
    });
    assert(saved);
    assert.deepEqual(result,lost?undecided:reviewed(local));
    assert.deepEqual((await readdir(f.rt)).sort(),lost?['privacy.initialized']:['privacy.initialized','privacy.json']);
    if (!lost) assert.deepEqual(await readFile(f.file),saved);
  }
});
test('concurrent initializers read the single published policy without replacing it',async t=>{
  const {rt}=await fixture(t);
  const results=await Promise.all(['zh-CN','en-US'].map(locale=>initializePrivacy(rt,locale)));
  const final=await readPrivacy(rt);
  assert(final.reviewed);
  for (const result of results) assert.deepEqual(result,final);
  assert.deepEqual((await readdir(rt)).sort(),['privacy.initialized','privacy.json']);
});
test('only the exact interrupted first-publish link pair can be recovered on startup',async t=>{
  for (const variant of ['interrupted','initialized','opt-out','other','extra','different']) {
    const {rt,file,dir}=await fixture(t);
    const initial=reviewed({...dated,content:true,pricing:true});
    await savePrivacy(rt,variant==='opt-out'?reviewed(local):initial,undecided);
    const temp=file+'.'+current+'.tmp';
    if (variant==='initialized') await writeFile(join(rt,'privacy.initialized'),'');
    if (variant==='different') await writeFile(temp,await readFile(file));
    else await link(file,variant==='other'?file+'.foreign':temp);
    if (variant==='extra' || variant==='different') await link(file,join(dir,'external'));
    const before=await readdir(rt);
    assert.equal((await readPrivacy(rt)).blocked,true);
    const result=await initializePrivacy(rt,'zh-CN');
    if (variant==='interrupted') {
      assert.deepEqual(result,initial);
      assert.equal((await lstat(file)).nlink,1);
      assert.deepEqual((await readdir(rt)).sort(),['privacy.initialized','privacy.json']);
    } else {
      assert.deepEqual(result,{...undecided,blocked:true});
      assert.deepEqual(await readdir(rt),before);
    }
  }
});
test('unsupported links leave privacy undecided, never replace the destination and allow manual selection',async t=>{
  const {rt}=await fixture(t);
  const hook=t.mock.method(nativeFs,'linkSync',()=>{throw Object.assign(Error(),{code:'ENOTSUP'});});
  syncBuiltinESMExports();
  try {
    assert.deepEqual(await initializePrivacy(rt),undecided);
    assert.deepEqual(await readdir(rt),[]);
    await savePrivacy(rt,reviewed(local),undecided);
    assert.deepEqual(await initializePrivacy(rt),reviewed(local));
  } finally {hook.mock.restore();syncBuiltinESMExports();}
});

test('startup respects pre-existing policies and never overwrites a damaged or redirected file',async t=>{
  const {rt,dir,file}=await fixture(t);
  await savePrivacy(rt,reviewed(local),undecided);
  assert.deepEqual(await initializePrivacy(rt,'zh-CN'),reviewed(local));
  await writeFile(file,'{}');
  assert.equal((await initializePrivacy(rt)).blocked,true);
  assert.equal(await readFile(file,'utf8'),'{}');
  const second=await fixture(t);
  const redirected=join(dir,'redirect');
  await symlink(second.rt,redirected,'junction');
  try {
    assert.equal((await initializePrivacy(redirected)).blocked,true);
    assert.deepEqual(await readdir(second.rt),[]);
  } finally {await unlink(redirected);}
  await mkdir(join(second.rt,'privacy.initialized'));
  assert.equal((await initializePrivacy(second.rt)).blocked,true);
  await assert.rejects(lstat(second.file),{code:'ENOENT'});
});

test('privacy grants are exact one-shot intents, independent of portable and legacy feature preferences',async t=>{
  const {rt}=await fixture(t);
  assert.equal(privacyRequest({action:'clear',ticket:1}),null);
  for (const value of [local,dated,...['1','30','memory'].map(retention=>({...dated,retention})),
    {...dated,language:'zh-CN',pricing:true,content:true}]) {
    assert.deepEqual(privacyRequest(save(value)),reviewed(value));
  }
  for (const bad of [null,{},save(local,0),save(local,1.5),save(local,Number.MAX_SAFE_INTEGER+1),
    save({...local,history:1}),save({...local,language:'de'}),save({...local,retention:'1'}),
    save({...dated,retention:'forever'}),save({...local,content:undefined}),save({...local,pricing:'true'}),
    save({...local,reviewed:true}),save({...local,path:'PRIVATE'}),{action:'reset',ticket:1},
    {action:'clear',ticket:1,value:local},{action:'clear',ticket:1,file:'privacy.json'}])
    assert.throws(()=>privacyRequest(bad),/PRIVACY_INVALID/);
  assert.throws(()=>checkedPrivacy({...reviewed(dated),blocked:true}),/PRIVACY_INVALID/);
  assert.throws(()=>checkedSettings({...generous,privacy:reviewed(dated)}),/SETTINGS_FIELD/);
  await saveSettings(rt,generous);
  assert.deepEqual(await readPrivacy(rt),undecided);
  const imported=(await readSettings(rt)).settings;
  for (const policy of [undecided,{...undecided,blocked:true},reviewed(local)]) {
    const effective=effectiveSettings(imported,checkedPrivacy(policy));
    assert.equal(effective.enabled,policy.reviewed);
    for (const flag of ['includeAgents','sidebar','quotaHistory','priceUpdates']) assert.equal(effective[flag],false);
  }
  assert.equal(imported.priceUpdates,true);
  assert.equal(imported.includeAgents,true);
  assert.equal(imported.sidebar,true);
  assert.equal(imported.quotaHistory,true);
});

test('canonical policy survives restart; stale writes, corrupt grants and linked files fail closed',async t=>{
  const {rt,dir,file}=await fixture(t);
  assert.deepEqual(await savePrivacy(rt,reviewed(local),undecided),reviewed(local));
  const initial=await readPrivacy(rt);
  assert.deepEqual(initial,reviewed(local));
  await savePrivacy(rt,reviewed(dated),initial);
  const canonical=await readFile(file,'utf8');
  await assert.rejects(savePrivacy(rt,reviewed(local),initial),/PRIVACY_INVALID/);
  await saveSettings(rt,generous);
  assert.deepEqual(await readPrivacy(rt),reviewed(dated));
  assert.equal(await readFile(file,'utf8'),canonical);
  for (const raw of [canonical.trim(),canonical.replace('"version":1','"version":2'),
    canonical.replace('"history":true','"history":false,"history":true'),
    canonical.replace('"pricing":false','"token":"PRIVATE","pricing":false'),
    canonical.replace('"history":true','"history":false'),canonical.slice(1),'x'.repeat(1025)]) {
    await writeFile(file,raw);
    const blocked=await readPrivacy(rt);
    assert.deepEqual(blocked,{...undecided,blocked:true});
    await assert.rejects(savePrivacy(rt,reviewed(dated),blocked),/PRIVACY_INVALID/);
    assert.equal(await readFile(file,'utf8'),raw);
  }
  await writeFile(file,canonical);
  const linked=join(dir,'privacy-copy');
  await link(file,linked);
  assert.equal((await readPrivacy(rt)).blocked,true);
  await assert.rejects(savePrivacy(rt,reviewed(local),reviewed(dated)));
  assert.equal(await readFile(linked,'utf8'),canonical);
  await unlink(linked);
  const redirected=join(dir,'redirect');
  await symlink(rt,redirected,'junction');
  try {
    assert.equal((await readPrivacy(redirected)).blocked,true);
    await assert.rejects(savePrivacy(redirected,reviewed(local),reviewed(dated)));
  } finally {await unlink(redirected);}
  assert.deepEqual((await readdir(rt)).filter(name=>name.endsWith('.tmp')),[]);
});

// Copy the adapter before importing it so even a failed assertion cannot write
// to a developer's runtime. Only the renderer and external services are faked.
async function adapter(t) {
  const f=await fixture(t);
  const src=join(f.dir,'src'),sessions=join(f.dir,'sessions'),archive=join(f.dir,'archived_sessions');
  const day=join(sessions,'2025','01','02');
  await cp(new URL('../src/',import.meta.url),src,{recursive:true});
  await mkdir(day,{recursive:true});
  await mkdir(archive);
  const at=new Date(Date.now()-5000).toISOString();
  for (const [i,id] of [current,other].entries()) {
    const line=(type,payload)=>JSON.stringify({timestamp:at,type,payload})+'\n';
    const scope={thread_id:id,turn_id:'t',model:'test-model'};
    const usage={input_tokens:10,cached_input_tokens:5,output_tokens:3,total_tokens:13};
    await writeFile(join(day,'rollout-test-'+id+'.jsonl'),line('session_meta',{id,cwd:'PRIVATE'})+
      line('turn_context',scope)+line('token_usage_record',{...scope,response_id:'r'+i,usage,
        turn_token_usage:usage,thread_token_usage:usage}));
  }
  const load=name=>import(pathToFileURL(join(src,name+'.mjs')).href);
  const {watch,ReleaseController}=await load('runner');
  const {PriceFeed}=await load('price-feed'),{QuotaReader}=await load('quota-reader');
  const {Tail}=await load('telemetry');
  const calls={network:[],reads:[],tails:[],acks:[],summaries:[],sidebar:[],updates:[]};
  const prices=[],currencies=[],retries=[];
  // Simulate a slow connection. There is no real HTTP request or proxy lookup.
  t.mock.method(PriceFeed.prototype,'refresh',async({signal,currency})=>{
    calls.network.push('price');
    prices.push(signal);
    currencies.push(currency);
    if (!signal.aborted) await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
  });
  const retry=PriceFeed.prototype.retryAt;
  t.mock.method(PriceFeed.prototype,'retryAt',function(currency){
    retries.push(currency);
    return retry.call(this,currency);
  });
  t.mock.method(ReleaseController.prototype,'run',action=>{
    if (action!=='status') calls.network.push('release-'+action);
  });
  const step=QuotaReader.prototype.step;
  t.mock.method(QuotaReader.prototype,'step',function(...args){
    this.read=async()=>{calls.network.push('quota');return [];};
    return step.apply(this,args);
  });
  const refresh=Tail.prototype.refresh;
  t.mock.method(Tail.prototype,'refresh',function(...args){
    calls.tails.push([this.id,this.options.details]);
    return refresh.apply(this,args);
  });
  const run=async(next,ack=()=>true,extra={})=>{
    const config={privacy:await readPrivacy(f.rt)};
    let index=0;
    const widget={generation:1,cdp:{open:true},config,
      async pulse() {
        assert(index<350,'unexpected additional pulses');
        const change=await next(index++,calls,widget);
        return {generation:widget.generation,epoch:1,id:current,transitions:0,kind:'composer',
          active:true,mounted:true,settings:generous,...(change??{action:'remove'})};
      },
      async privacyReport(...args){calls.acks.push(args);return ack(...args);},
      async update(id,data,settings){calls.updates.push({id,data,settings});return true;},
      async overview(ticket,data){calls.summaries.push({ticket,data});return true;},
      async updateSidebar(rows){calls.sidebar.push(rows);return true;},
      async releaseReport(){return true;},async quotaReport(){return true;},
      async settingsSaved(_,ok){assert(ok);return true;},
      async waitForOverview(){await wait(5);},
      ...extra
    };
    // Observe both directory enumeration and file access. No alternate source
    // path or live renderer is provided. Restore builtin bindings on all exits.
    const mocks=['lstat','readdir','realpath','open','opendir','readFile'].map(name=>{
      const original=fs[name];
      return t.mock.method(fs,name,function(path,...args){
        if (typeof path==='string' && (path.startsWith(sessions)||path.startsWith(archive)||path===f.cache))
          calls.reads.push([name,path]);
        return original.call(this,path,...args);
      });
    });
    syncBuiltinESMExports();
    try {await watch(widget,{switches:0,reloads:0},sessions);}
    finally {
      for (const m of mocks) m.mock.restore();
      syncBuiltinESMExports();
    }
    return calls;
  };
  return {...f,run,sessions,archive,prices,src,currencies,retries};
}

const requested={sideIds:[other],needSide:true,contextTicket:1,speedChildren:true,
  overview:{scope:'device',ticket:1,scan:1,reprice:1,includeAgents:true,period:'7'}};

test('request history joins only the current turn, device scans skip disk cache, retired tickets stay retired',async t=>{
  const {rt,run,cache}=await adapter(t);
  await initializePrivacy(rt,'en');
  const reports=[];
  const extra={requestReport(g,e,ticket,data){
    reports.push({g,e,ticket,data});
    return true;
  }};
  const pulse=(ticket,scope='thread')=>({panelOpen:true,requests:{ticket,scope,turns:['other','t']}});
  let saved=false;
  const calls=await run((i,c)=>{
    if(!i)return {...pulse(1),panelOpen:false};
    if(i===1)return {...pulse(2),overviewHidden:true};
    if(i===2)return {...pulse(3),settings:{...generous,usage:false}};
    if(i===3)return {...pulse(4),settings:{...generous,localStats:false}};
    if(i===4)return {...pulse(5),requests:{ticket:5,scope:'other'}};
    if(i<7)return pulse(6);
    if(reports.length<2)return {...pulse(7,'device'),kind:'settings',id:null};
    if(!saved){saved=true;return {privacy:save(local)};}
    if(c.acks.length && i<20)return {...pulse(8,'device'),epoch:2};
  },undefined,extra);
  assert.deepEqual(reports.map(r=>r.ticket),[6,7]);
  const [thread,device]=reports.map(r=>r.data);
  assert.equal(thread.rows.length,1);
  assert.equal(thread.rows[0].routeIndex,1);
  assert.equal(thread.rows[0].configured,'test-model');
  assert.equal(thread.rows[0].total,13);
  assert.equal(device.rows.length,2);
  assert(device.rows.every(r=>r.routeIndex===null));
  assert.doesNotMatch(JSON.stringify(reports),/PRIVATE|11111111-|22222222-|response_id|thread_id|"turn"|owner/);
  assert.deepEqual(calls.network,[]);
  assert.equal(calls.acks.at(-1)[3],'saved');
  await assert.rejects(lstat(cache),{code:'ENOENT'});
});

test('request history bounds a delayed thread timeline before delivery and ignores idle heartbeats',async t=>{
  const {rt,run,sessions}=await adapter(t);
  await initializePrivacy(rt,'en');
  const now=Date.now()-10000;
  const file=join(sessions,'2025','01','02','rollout-test-'+current+'.jsonl');
  const row=(type,payload,i=0)=>JSON.stringify({timestamp:new Date(now+i*1000).toISOString(),type,payload})+'\n';
  const scope={thread_id:current,turn_id:'t',model:'test-model'};
  const lines=Array.from({length:205},(_,i)=>{
    const usage={input_tokens:i+1,cached_input_tokens:0,output_tokens:1,total_tokens:i+2};
    return row('token_usage_record',{...scope,response_id:'private-response-'+i,usage,
      turn_token_usage:usage,thread_token_usage:usage},i-205);
  });
  // The last appended record is older than the visible window.
  await writeFile(file,row('session_meta',{id:current,cwd:'PRIVATE'},-240)+
    row('turn_context',scope,-230)+lines.slice(1).join('')+lines[0]);
  const reports=[];
  let idle=0;
  const calls=await run(()=>{
    if(!reports.length || ++idle<=3)return {panelOpen:true,requests:{ticket:1,scope:'thread',turns:[]}};
  },undefined,{requestReport(g,e,ticket,data){reports.push(data);return true;}});
  assert.equal(reports.length,1);
  assert.equal(reports[0].total,205);
  assert.deepEqual(reports[0].rows.map(r=>r.input),Array.from({length:200},(_,i)=>205-i));
  assert.deepEqual(calls.network,[]);
  assert.doesNotMatch(JSON.stringify(reports),/PRIVATE|private-response-|thread_id|response_id/);
});

test('request estimates project four unrounded amounts or a single reason and preserve zero prices',async()=>{
  const {recentRequests}=await import('../src/runner.mjs');
  const {IsolatedWidget}=await import('../src/bridge.mjs');
  const usage={input:100,cached:40,write:10,output:20,total:120,reasoning:5};
  const short={input:2,cached:.5,write:4,output:8};
  const book={rates:{demo:{short},free:{short:{input:0,cached:0,write:0,output:0}}},threshold:100};
  const records=[{},{model:'free'},{model:'unknown'},{usage:{...usage,cached:null}},{invalidWrite:true}];
  const responses=records.map((r,i)=>({at:new Date(Date.UTC(2025,0,1,0,0,10-i)).toISOString(),
    model:'demo',usage,response_id:'PRIVATE',cost:{path:'PRIVATE'},...r}));
  const report=recentRequests({scope:'device'},{responses},book,true);
  const split={inputUSD:100/1e6,readUSD:20/1e6,writeUSD:40/1e6,outputUSD:160/1e6};
  const usd=split.inputUSD+split.readUSD+split.writeUSD+split.outputUSD;
  const expected=[[usd,split],[0,{inputUSD:0,readUSD:0,writeUSD:0,outputUSD:0}],
    [null,{missingRate:true}],[null,{missingUsage:true}],[null,{missingUsage:true}]];
  assert.deepEqual(report.rows.map(r=>[r.usd,r.cost]),expected);
  assert.doesNotMatch(JSON.stringify(report),/PRIVATE/);
  const widget=new IsolatedWidget(null);
  widget.generation=1;
  let clean;
  widget.evaluate=expression=>{
    assert.doesNotMatch(expression,/PRIVATE|response_id/);
    clean=JSON.parse('['+expression.split('?.requestReport?.(')[1].slice(0,-1)+']')[3];
    return true;
  };
  for(const row of report.rows) row.cost.response_id='PRIVATE';
  const malformed=[undefined,{...split,readUSD:undefined},{...split,inputUSD:'PRIVATE'},
    {...split,readUSD:-1},{...split,writeUSD:Infinity},{...split,outputUSD:1}];
  report.rows.push(...malformed.map(cost=>({...report.rows[0],cost})),
    {...report.rows[2],cost:{missingUsage:true,missingRate:true}});
  assert(await widget.requestReport(1,1,1,report));
  assert.deepEqual(clean.rows.slice(0,records.length).map(r=>[r.usd,r.cost]),expected);
  assert.deepEqual(clean.rows.slice(records.length).map(r=>r.usd),[...malformed.map(()=>usd),null]);
  assert(clean.rows.slice(records.length).every(r=>!('cost' in r)));
});

test('request bridge rejects stale generations, bad counters and fields outside the display allowlist',async()=>{
  const {IsolatedWidget}=await import('../src/bridge.mjs');
  const widget=new IsolatedWidget(null);
  widget.generation=1;
  let clean;
  widget.evaluate=expression=>{
    assert.doesNotMatch(expression,/PRIVATE|11111111-|sk-|agent_id|thread_id|response_id/);
    clean=JSON.parse('['+expression.split('?.requestReport?.(')[1].slice(0,-1)+']')[3];
    return true;
  };
  const r={at:new Date().toISOString(),model:'demo',input:7,output:3,total:10,cached:8,reasoning:4,
    fingerprint:'fp_PRIVATE',configured:'sk-PRIVATE',server:current,agent_id:'PRIVATE',thread_id:current,
    response_id:'PRIVATE',routeIndex:12,turn:'PRIVATE',usd:'PRIVATE'};
  const report={rows:[{...r,total:0},r,...Array(205).fill({...r,routeIndex:0,fingerprint:'fp_12345678'})]};
  assert(!await widget.requestReport(0,1,1,report));
  assert(!await widget.requestReport(1,1,0,report));
  assert(await widget.requestReport(1,1,1,report));
  assert.equal(clean.rows.length,199);
  assert.deepEqual([clean.limited,clean.skipped,clean.total],[true,1,207]);
  const mixed=clean;
  assert(await widget.requestReport(1,1,2,{rows:Array(201).fill({...r,total:10}),total:205,skipped:2}));
  assert.deepEqual([clean.rows.length,clean.total,clean.skipped,clean.limited],[200,205,2,false]);
  for (const legacyCount of [3,0,'PRIVATE',-1,1.2]) {
    assert(await widget.requestReport(1,1,3,{legacyCount,rows:[]}));
    assert.equal(clean.legacyCount,legacyCount===3?3:undefined);
  }
  clean=mixed;
  for(const k of ['configured','server','cached','reasoning','routeIndex','fingerprint','usd'])
    assert.equal(clean.rows[0][k],null);
  assert.equal(clean.rows[1].routeIndex,0);
  assert.equal(clean.rows[1].fingerprint,'fp_12345678');
});

test('mixed currencies refresh and retry FX only when the report, enabled budget or fee needs it',async t=>{
  const {rt,run,currencies,retries}=await adapter(t);
  await savePrivacy(rt,reviewed({...local,pricing:true}),undecided);
  const base={...generous,currency:'USD',budgetAmount:'25',budgetCurrency:'CNY',budgetEnabled:false,
    subFeeCurrency:'CNY',subFee:''};
  const states=[{}, {budgetEnabled:true,budgetAmount:''}, {budgetEnabled:true},
    {budgetEnabled:true,subFee:'20'}, {subFee:'20'}, {subFee:'20',subFeeCurrency:'USD'}, {currency:'CNY'}];
  const overview={...requested.overview,scope:'thread'};
  await run(i=>i<states.length?{overview,settings:{...base,...states[i]}}:undefined);
  assert.deepEqual(currencies,['USD','CNY','USD','CNY']);
  assert.deepEqual(retries,['USD','USD','CNY','CNY','CNY','USD','CNY']);
});

test('invalid preferences receive a failed receipt, stop old reads and let a valid heartbeat recover',async t=>{
  const {rt,run,prices}=await adapter(t);
  await savePrivacy(rt,reviewed({...local,pricing:true}),undecided);
  const receipt=[],overview={...requested.overview,scope:'thread'};
  const calls=await run(async(i,c)=>{
    if (!i) return {overview};
    if (i===1) return {overview,settings:{...generous,budgetAmount:'PRIVATE'},dirty:6};
    if (i===2) {
      assert.deepEqual(receipt,[[6,false]]);
      assert.deepEqual(c.network,['price']);
      assert.deepEqual((await readSettings(rt)).settings,defaults);
      return {overview,settings:{...generous,unknown:true},dirty:-1};
    }
    if (i===3) return {overview,settings:{...generous,currency:'USD'},dirty:7};
  },undefined,{settingsSaved(revision,saved){
    assert.equal(prices[0].aborted,true);
    receipt.push([revision,saved]);
    return true;
  }});
  assert.deepEqual(receipt,[[6,false],[7,true]]);
  assert.deepEqual(calls.network,['price','price']);
  assert.equal((await readSettings(rt)).settings.currency,'USD');
});

test('first mount works without a settings action and a later opt-out stops history, pricing and disk caching',async t=>{
  const {rt,run,cache}=await adapter(t);
  await initializePrivacy(rt,'zh-CN');
  let saved=false;
  const calls=await run(async(i,c)=>{
    if(!c.summaries.length)return {overview:requested.overview};
    if(!saved){
      assert.doesNotMatch(await readFile(cache,'utf8'),/PRIVATE|rollout|11111111-/);
      saved=true;
      return {privacy:save(local)};
    }
  });
  assert.equal(calls.summaries[0].data.rows.reduce((n,r)=>n+r.total,0),26);
  assert(calls.network.length>0);
  assert.equal(calls.acks.at(-1)[3],'saved');
  await assert.rejects(lstat(cache),{code:'ENOENT'});
  assert.deepEqual(await initializePrivacy(rt,'zh-CN'),reviewed(local));
});

test('unreviewed and blocked watches reject forged activity, device and thread requests without opening a session',async t=>{
  const {run,cache,file}=await adapter(t);
  await writeFile(cache,'legacy');
  for (const blocked of [false,true]) {
    if (blocked) await writeFile(file,'{"history":true}');
    const calls=await run(i=>[
      {...requested,dirty:1,quotaRequest:{ticket:1,manual:1,local:true},release:{ticket:1,action:'check'}},
      {...requested,overview:{...requested.overview,scope:'thread'}},
      {...requested,overview:null,statsQuery:{period:'today'}},
      {privacy:save(dated),generation:2},{privacy:save(dated),mounted:false}
    ][i]);
    for (const values of Object.values(calls)) assert.deepEqual(values,[]);
    assert.equal(await readFile(cache,'utf8'),'legacy');
  }
});

test('explicit local-only first choice deletes old disk snapshot and replayed clear returns the original receipt only',async t=>{
  const {run,cache,rt}=await adapter(t);
  await writeFile(cache,'old');
  const command={action:'clear',ticket:2};
  const calls=await run(async i=>{
    if (!i) return {privacy:save(local)};
    if (i===1) {
      await assert.rejects(lstat(cache),{code:'ENOENT'});
      await writeFile(cache,'before-clear');
      return {privacy:command};
    }
    if (i===2) {
      await assert.rejects(lstat(cache),{code:'ENOENT'});
      await writeFile(cache,'created-after-clear');
      return {privacy:command};
    }
    if (i===3) return {privacy:save(dated,1)};
  },(_,generation,ticket)=>ticket!==2);
  assert.deepEqual(calls.acks.map(([,gen,ticket,outcome])=>[gen,ticket,outcome]),[
    [1,1,'saved'],[1,2,'cleared'],[1,2,'cleared']
  ]);
  assert.deepEqual(await readPrivacy(rt),reviewed(local));
  assert.equal(await readFile(cache,'utf8'),'created-after-clear');
});

test('restarted local-only watch permits the current session but blocks classification, sidebar, history and price refresh',async t=>{
  const {run,rt,cache,archive}=await adapter(t);
  await savePrivacy(rt,reviewed(local),undecided);
  const calls=await run(i=>[
    {...requested,dirty:2},
    {...requested,overview:{...requested.overview,scope:'thread',ticket:2}},
    {...requested,overview:null}
  ][i]);
  assert(calls.tails.length>0 && calls.tails.every(([id,details])=>id===current&&!details));
  assert(calls.reads.some(([name,path])=>name==='open' && path.endsWith(current+'.jsonl')));
  assert(!calls.reads.some(([name,path])=>name==='opendir'||path.startsWith(archive)||path===cache||path.includes(other)));
  assert.deepEqual(calls.network,[]);
  assert.deepEqual(calls.sidebar,[]);
  assert.deepEqual(calls.summaries.map(x=>x.ticket),[2]);
  assert.equal(calls.summaries[0].data.rows.reduce((n,r)=>n+r.total,0),13);
});

test('a persisted grant allows a real scan; explicit clear cancels another scan and prevents cache resurrection',async t=>{
  const {run,rt,cache}=await adapter(t);
  await savePrivacy(rt,reviewed(dated),undecided);
  let stage=0;
  const calls=await run(async(i,c)=>{
    if (!c.summaries.length) return {overview:requested.overview};
    if (!stage++) {
      assert.doesNotMatch(await readFile(cache,'utf8'),/PRIVATE|rollout|11111111-/);
      return {overview:{...requested.overview,ticket:2,scan:2,force:true}};
    }
    if (stage===2) return {privacy:{action:'clear',ticket:1}};
    if (stage<5) return {};
  });
  assert.equal(calls.summaries[0].data.rows.reduce((n,r)=>n+r.total,0),26);
  assert.equal(calls.acks.at(-1)[3],'cleared');
  assert.deepEqual(calls.network,[]);
  await assert.rejects(lstat(cache),{code:'ENOENT'});
  assert.deepEqual(await readPrivacy(rt),reviewed(dated));
});

test('a lost clear receipt cannot relaunch the stale overview request carried by a retried pulse',async t=>{
  const {run,rt,cache}=await adapter(t);
  await savePrivacy(rt,reviewed(dated),undecided);
  await writeFile(cache,'prior-snapshot');
  let replies=0;
  const calls=await run(i=>i<2?
    {privacy:{action:'clear',ticket:5},id:null,overview:requested.overview}:undefined,()=>++replies===2);
  assert.deepEqual(calls.acks.map(a=>a[3]),['cleared','cleared']);
  assert(!calls.reads.some(([op])=>op==='opendir'));
  await assert.rejects(lstat(cache),{code:'ENOENT'});
});

test('malformed requests do not grant access; failed cleanup cannot roll back a stricter saved policy',async t=>{
  const {run,rt,dir,cache}=await adapter(t);
  await savePrivacy(rt,reviewed(dated),undecided);
  await writeFile(cache,'unchanged');
  const sibling=join(dir,'other-file');
  await link(cache,sibling);
  const calls=await run(i=>[
    {privacy:save({...dated,unexpected:'PRIVATE'})},
    {privacy:save(local,2)},
    requested
  ][i]);
  assert.deepEqual(calls.acks.map(([policy,,,outcome])=>[policy.history,outcome]),[
    [true,'failed'],[false,'cleanup-failed']
  ]);
  assert.doesNotMatch(JSON.stringify(calls.acks),/PRIVATE|other-file|overview-cache/);
  assert.deepEqual(await readPrivacy(rt),reviewed(local));
  assert.equal(await readFile(sibling,'utf8'),'unchanged');
  assert.deepEqual(calls.summaries,[]);
  assert.deepEqual(calls.network,[]);
});

test('data diagnostic requires an explicit ID, history permission and enabled statistics',async t=>{
  const {dir,src,rt,file}=await adapter(t);
  const data=(...args)=>spawnSync(process.execPath,[join(src,'runner.mjs'),'data',...args],{
    cwd:dir,windowsHide:true,timeout:10000,encoding:'utf8',
    env:{SystemRoot:process.env.SystemRoot,CODEX_HOME:dir,CODEX_THREAD_ID:current,TMP:dir,TEMP:dir}
  });
  const hintOnly=()=>{
    const p=data();
    assert.equal(p.status,0);
    assert.match(p.stdout,/data .*UUID/i);
    assert.doesNotMatch(p.stdout,/test-model|threadMatched|response_id/);
  };
  const denied=()=>{
    const p=data(current);
    assert.equal(p.error,undefined);
    assert.notEqual(p.status,0);
    assert.match(p.stderr,/PRIVACY_REQUIRED/);
    assert.doesNotMatch(p.stdout+p.stderr,/test-model|threadMatched|response_id|11111111-/);
  };
  hintOnly();
  denied();
  await writeFile(file,'damaged');
  denied();
  await unlink(file);
  await savePrivacy(rt,reviewed(local),undecided);
  denied();
  await savePrivacy(rt,reviewed(dated),reviewed(local));
  await saveSettings(rt,{...generous,enabled:false});
  denied();
  await saveSettings(rt,generous);
  hintOnly();
  const allowed=data(current);
  assert.equal(allowed.status,0);
  assert.equal(JSON.parse(allowed.stdout).usage.model,'test-model');
});

const visibleThread={overview:{scope:'thread',ticket:1,scan:1,period:'7',includeAgents:false}};
test('loss or corruption of a granted policy revokes access on the next pulse even without a renderer remount',async t=>{
  const {run,rt,file,cache,sessions,archive,prices}=await adapter(t);
  for (const corrupt of [false,true]) {
    await savePrivacy(rt,reviewed({...dated,pricing:true}),undecided);
    const index=prices.length;
    let marker;
    const sample=c=>[c.reads.filter(([,path])=>path.startsWith(sessions)||path.startsWith(archive)).length,
      c.updates.length,c.tails.length,c.network.length,c.summaries.length];
    const result=await run(async(i,c,widget)=>{
      if (i===0) return visibleThread;
      if (i===1) {
        assert.equal(prices.length,index+1);
        assert(!prices[index].aborted);
        assert(c.tails.length>0);
        marker=sample(c);
        if (corrupt) await writeFile(file,'damaged');
        else await unlink(file);
        return requested;
      }
      assert.equal(widget.config.privacy.reviewed,false);
      assert.equal(widget.config.privacy.history,false);
      assert(prices[index].aborted);
      if (i<4) return requested;
    });
    assert.deepEqual(sample(result),marker);
    await assert.rejects(lstat(cache),{code:'ENOENT'});
  }
});

test('price cancellation precedes preference acknowledgements, policy receipts and renderer reloads',async t=>{
  const {run,rt,prices}=await adapter(t);
  await savePrivacy(rt,reviewed({...local,pricing:true}),undecided);
  for (const mode of ['display','reload','both','privacy']) {
    const index=prices.length;
    const stopped=()=>assert(prices[index].aborted,'request still active: '+mode);
    let mounts=0,settingsAcks=0,policyAcks=0;
    await run(i=>{
      if (i===0) return visibleThread;
      if (i===1) {
        assert.equal(prices.length,index+1);
        assert(!prices[index].aborted);
        if (mode==='privacy') return {privacy:save(local)};
        return {
          ...(mode!=='reload'?{settings:{...generous,priceUpdates:false},dirty:1}:{}),
          ...(mode!=='display'?{action:'reload'}:{})
        };
      }
      stopped();
    },(_,gen,ticket,result)=>{
      stopped();
      assert.equal(result,'saved');
      policyAcks++;
      return true;
    },{
      async settingsSaved(_,ok){stopped();assert(ok);settingsAcks++;return true;},
      async mount(){stopped();mounts++;this.generation++;return true;}
    });
    assert.equal(mounts,Number(mode==='reload'||mode==='both'));
    assert.equal(settingsAcks,Number(mode==='display'||mode==='both'));
    assert.equal(policyAcks,Number(mode==='privacy'));
  }
});
