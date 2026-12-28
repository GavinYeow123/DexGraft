import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import fs,{cp,mkdir,mkdtemp,readFile,readdir,realpath,rename,rm,symlink,unlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {privacyPulse,readPrivacy,savePrivacy,undecided} from '../src/privacy.mjs';
import {QuotaReader} from '../src/quota-reader.mjs';
import {defaults} from '../src/settings.mjs';
import {OverviewCache} from '../src/overview-cache.mjs';
import {SidebarReader} from '../src/sidebar.mjs';
import {Tail} from '../src/telemetry.mjs';

const policy={...undecided,reviewed:true,language:'en',history:true,retention:'7'};
const id='11111111-1111-4111-8111-111111111111';
async function setup(t) {
  const lab=await mkdtemp(join(await realpath(tmpdir()),'dg-boundary-'));
  t.after(()=>rm(lab,{recursive:true,force:true,maxRetries:5}));
  const root=join(lab,'copy'),rt=join(root,'.runtime'),sessions=join(root,'sessions');
  const day=join(sessions,'2025','06','01');
  await mkdir(day,{recursive:true});
  await mkdir(rt);
  const log=join(day,'rollout-fixture-'+id+'.jsonl');
  await writeFile(log,JSON.stringify({type:'session_meta',timestamp:'2025-06-01T00:00:00Z',payload:{id}})+'\n');
  await savePrivacy(rt,policy,undecided);
  return {lab,root,rt,sessions,log,policyFile:join(rt,'privacy.json'),cache:join(rt,'overview-cache.json')};
}
async function adapter(t) {
  const f=await setup(t);
  const src=join(f.root,'src');
  await cp(new URL('../src/',import.meta.url),src,{recursive:true});
  const load=name=>import(pathToFileURL(join(src,name+'.mjs')).href);
  const {watch}=await load('runner');
  const run=async(next,extra={})=>{
    let i=0;
    const widget={config:{privacy:await readPrivacy(f.rt)},generation:1,cdp:{open:true},
      async pulse() {
        assert(i<200,'test adapter did not finish');
        return {settings:defaults,generation:this.generation,epoch:1,transitions:0,mounted:true,
          active:true,kind:'composer',...(await next(i++,this)??{action:'remove'})};
      },
      async waitForOverview(){await wait(5);},
      ...extra};
    return watch(widget,{switches:0,reloads:0},f.sessions);
  };
  return {...f,run,load,src};
}
test('privacy rejects a redirected ancestor, even with a regular runtime directory beneath it',async t=>{
  const {lab,root}=await setup(t);
  const alias=join(lab,'alias');
  await symlink(root,alias,'junction');
  try {
    const redirected=join(alias,'.runtime');
    assert.equal((await readPrivacy(redirected)).blocked,true);
    await assert.rejects(savePrivacy(redirected,policy,policy),/PRIVACY_INVALID/);
  } finally {await unlink(alias);}
});

test('a policy replaced while the old handle is open cannot carry its grant into the next pulse',async t=>{
  const {policyFile,rt}=await setup(t);
  const original=fs.open;
  let replaced=false;
  const hook=t.mock.method(fs,'open',async(path,...args)=>{
    const handle=await original(path,...args);
    if(path===policyFile && !replaced) {
      const read=handle.read.bind(handle);
      handle.read=async(...params)=>{
        const result=await read(...params);
        await rename(path,path+'.old');
        await writeFile(path,'damaged');
        replaced=true;
        return result;
      };
    }
    return handle;
  });
  syncBuiltinESMExports();
  try {
    assert.equal((await readPrivacy(rt)).blocked,true);
    assert(replaced);
  } finally {hook.mock.restore();syncBuiltinESMExports();}
});

test('a stale privacy ticket or old overview pulse cannot resurrect a cleared cache; a new opening can',async t=>{
  const {run,cache,load}=await adapter(t);
  const {OverviewCache:Cache}=await load('overview-cache');
  const replace=Cache.prototype.replace;
  let attempts=0;
  t.mock.method(Cache.prototype,'replace',function(...args){attempts++;return replace.apply(this,args);});
  await writeFile(cache,'old');
  const overview={ticket:4,scope:'device',scan:4,period:'all'};
  const delivered=[],acks=[];
  await run(async i=>{
    if(i===0) return {privacy:{action:'clear',ticket:8},overview};
    if(i===1) return {privacy:{action:'clear',ticket:7},overview:{...overview,ticket:5}};
    if(i===2) return {privacy:{action:'clear',ticket:0},overview:{...overview,ticket:5}};
    if(i===3) return {privacy:{action:'clear',ticket:8},overview};
    if(i===4 || i===5) return {overview,statsQuery:{period:'today'}};
    if(i===6) {
      assert.equal(attempts,0);
      await assert.rejects(readFile(cache),{code:'ENOENT'});
    }
    if(!delivered.length) return {overview:{...overview,ticket:6,scan:6}};
  },{
    async privacyReport(policy,generation,ticket,result){acks.push([ticket,result]);return true;},
    async overview(ticket){delivered.push(ticket);return true;}
  });
  assert.deepEqual(acks,[[8,'cleared'],[8,'cleared']]);
  assert.deepEqual(delivered,[6]);
  assert.equal(attempts,1);
  assert.equal(JSON.parse(await readFile(cache,'utf8')).v,2);
});

test('the adapter withholds current-chat data when a grant disappears during Tail.refresh',async t=>{
  const {run,policyFile,load}=await adapter(t);
  const {Tail:Reader}=await load('telemetry');
  const refresh=Reader.prototype.refresh;
  let reads=0;
  t.mock.method(Reader.prototype,'refresh',async function(...args){
    const data=await refresh.apply(this,args);
    reads++;
    await unlink(policyFile);
    return data;
  });
  const updates=[];
  await run((i,w)=>{
    if(i) assert.equal(w.config.privacy.reviewed,false);
    if(i<3)return {id};
  },{async update(...args){updates.push(args);return true;}});
  assert.equal(reads,1);
  assert.deepEqual(updates,[]);
});

test('a remount error during revocation cannot resume the old pulse or reveal the pending snapshot',async t=>{
  const {run,policyFile,load}=await adapter(t);
  const {Tail:Reader}=await load('telemetry');
  const refresh=Reader.prototype.refresh;
  t.mock.method(Reader.prototype,'refresh',async function(...args){
    const data=await refresh.apply(this,args);
    await unlink(policyFile);
    return data;
  });
  let sent=0;
  await assert.rejects(run(i=>i===0?{id}:undefined,{
    async mount(){throw Error('MOUNT');},
    async update(){sent++;return true;}
  }),/MOUNT/);
  assert.equal(sent,0);
});

test('revocation after a device scan prevents disk publication before another renderer pulse',async t=>{
  const {run,policyFile,cache,load}=await adapter(t);
  const {OverviewCache:Cache}=await load('overview-cache');
  const replace=Cache.prototype.replace;
  let result;
  t.mock.method(Cache.prototype,'replace',async function(...args){
    await unlink(policyFile);
    return result=await replace.apply(this,args);
  });
  await run(i=>i===0?{overview:{scope:'device',ticket:1,period:'all'}}:undefined,
    {async waitForOverview(){await wait(250);}});
  assert.equal(result,false);
  await assert.rejects(readFile(cache),{code:'ENOENT'});
});

const key='a'.repeat(64), stamp='b'.repeat(64);
const row={at:'2025-06-01T00:00:00.000Z',model:'fixture',effort:null,invalidWrite:false,
  usage:{input:100,cached:10,output:2,reasoning:0,write:null,total:102}};
const entries=(extra={})=>new Map([[key,{stamp,child:false,responses:[row],...extra}]]);
test('grant revoked during staging discards the temporary snapshot and leaves unrelated files alone',async t=>{
  const {rt}=await setup(t);
  let checks=0;
  const cache=new OverviewCache(rt,policy,async()=>++checks===1);
  try {
    assert.equal(await cache.replace(entries()),false);
    assert.equal(checks,2);
    assert.equal(cache.get(key,stamp),undefined);
    assert.deepEqual(await readdir(rt),['privacy.json']);
  } finally {await cache.close();}
});

test('hot scans reuse only validated frozen arrays and recover from a changed destination or queued rewrite',async t=>{
  const {rt}=await setup(t);
  const cache=new OverviewCache(rt,policy);
  try {
    assert(await cache.replace(entries()));
    const hit=cache.get(key,stamp);
    assert(Object.isFrozen(hit.responses[0].usage));
    const before=await readFile(cache.file,'utf8');
    assert(await cache.replace(entries(hit)));
    assert.equal(cache.get(key,stamp).responses,hit.responses);
    assert.equal(await cache.replace(entries({responses:Object.freeze([{...row,model:'user-private'}])})),false);
    await writeFile(cache.file,'corrupt');
    assert(await cache.replace(entries(hit)));
    assert.equal(await readFile(cache.file,'utf8'),before);
    assert.deepEqual(await Promise.all([cache.replace(entries({...hit,partial:true})),cache.replace(entries(hit))]),[true,true]);
    assert.equal(await readFile(cache.file,'utf8'),before);
    assert(await cache.replace(entries({...hit,partial:true})));
    assert.equal(cache.get(key,stamp).partial,true);
    assert.notEqual(await readFile(cache.file,'utf8'),before);
  } finally {await cache.close();}
});

test('sidebar cancellation reaches the bounded reader while its refresh is still pending',async t=>{
  const {sessions}=await setup(t);
  const reader=new SidebarReader({root:sessions});
  let signal,resolve;
  const pending=new Promise(r=>{resolve=r;});
  t.mock.method(Tail.prototype,'refresh',async(budget,query,abort)=>{
    signal=abort;
    await pending;
    abort.throwIfAborted();
  });
  try {
    reader.poll([id]);
    for(let i=0;i<100&&!signal;i++) await wait(5);
    assert.equal(signal?.aborted,false);
    reader.clear();
    assert.equal(signal.aborted,true);
  } finally {reader.clear();resolve();}
});

test('CLI guidance follows a confirmed language without changing JSON keys or granting diagnostic access',async t=>{
  const {src,root,rt}=await adapter(t);
  const data=(...args)=>spawnSync(process.execPath,[join(src,'runner.mjs'),'data',...args],{
    cwd:root,windowsHide:true,timeout:10000,encoding:'utf8',
    env:{SystemRoot:process.env.SystemRoot,CODEX_HOME:root,TMP:root,TEMP:root}
  });
  assert.match(data().stdout,/Specify a chat/);
  assert.equal(JSON.parse(data(id).stdout).threadMatched,true);
  await savePrivacy(rt,{...policy,history:false,retention:'memory',language:'zh-CN'},policy);
  assert.match(data().stdout,/未指定会话/);
  assert.match(data(id).stderr,/PRIVACY_REQUIRED/);
});

test('a grant lost during a steady Tail.refresh must block redelivery of unchanged values',async t=>{
  const {run,policyFile,load}=await adapter(t);
  const {Tail:Reader}=await load('telemetry');
  const refresh=Reader.prototype.refresh;
  let calls=0,sent=0;
  t.mock.method(Reader.prototype,'refresh',async function(...args){
    const data=await refresh.apply(this,args);
    if(++calls===2) await unlink(policyFile);
    return data;
  });
  await run(i=>i<2?{id,hasData:false}:undefined,{async update(){sent++;return true;}});
  assert.equal(calls,2);
  assert.equal(sent,1);
});

test('a grant lost during primary presentation must block the same pulse overview and sidebar',async t=>{
  const {run,policyFile}=await adapter(t);
  let sent=[];
  await run(i=>!i?{id,sideIds:[id],needSide:true,settings:{...defaults,sidebar:true,sidebarModel:true},
    overview:{scope:'thread',ticket:1,period:'all',includeAgents:false}}:undefined,{
      async update(){await writeFile(policyFile,'damaged');return true;},
      async overview(){sent.push('overview');return true;},
      async updateSidebar(){sent.push('sidebar');return true;}
    });
  assert.deepEqual(sent,[]);
});

test('a new editor presents its own usage and rechecks access before dispatching device reads',async t=>{
  const {run,load,policyFile}=await adapter(t);
  const {OverviewCache:Cache}=await load('overview-cache');
  const loads=t.mock.method(Cache.prototype,'load');
  let shown=false;
  await run(i=>!i?{id,overview:{scope:'device',ticket:1,period:'all'}}:undefined,{
    async update(){
      assert.equal(loads.mock.callCount(),0);
      shown=true;
      await writeFile(policyFile,'damaged');
      return true;
    },
    async overview(){assert.fail('revoked view');}
  });
  assert(shown);
  assert.equal(loads.mock.callCount(),0);
});

test('memory cache must refuse publication after a grant is revoked',async t=>{
  const {rt}=await setup(t);
  const cache=new OverviewCache(rt,{retention:'memory'},async()=>false);
  try {
    assert.equal(await cache.replace(entries()),false);
    assert.equal(cache.get(key,stamp),undefined);
  } finally {await cache.close();}
});

test('a delayed clear acknowledgement retires every co-delivered ticket and scan',async t=>{
  const {run,load}=await adapter(t);
  const {OverviewCache:Cache}=await load('overview-cache');
  let attempts=0;
  t.mock.method(Cache.prototype,'replace',async()=>{attempts++;return true;});
  const overview={ticket:4,scope:'device',scan:4,period:'all'};
  const repeat={...overview,ticket:5,scan:5};
  const privacy={action:'clear',ticket:8};
  await run(i=>[
    {privacy,overview},
    {privacy,overview:repeat},
    {overview:repeat},
    {overview:{...repeat,ticket:6}},
    {id,statsQuery:{period:'today'},settings:{...defaults,includeAgents:true}}
  ][i],{
    async privacyReport(){return true;},
    async update(){return true;},
    async overview(){return true;},
    async waitForOverview(){await wait(100);}
  });
  assert.equal(attempts,0);
});

test('one pulse rechecks actual bytes and rejects a swapped file handle without caching grants',async t=>{
  const {rt,policyFile}=await setup(t);
  const pulse=privacyPulse(rt);
  const original=fs.open;
  let opens=0,reads=0;
  const hook=t.mock.method(fs,'open',async(path,...args)=>{
    const h=await original(path,...args);
    if (path===policyFile && args[0]==='r') {
      opens++;
      const read=h.read.bind(h);
      h.read=async(...params)=>{reads++;return read(...params);};
    }
    return h;
  });
  syncBuiltinESMExports();
  try {
    const raw=await readFile(policyFile,'utf8');
    assert.deepEqual(await pulse.read(),policy);
    assert.deepEqual(await pulse.read(),policy);
    await writeFile(policyFile,raw.replace('"en"','"xx"'));
    assert.equal((await pulse.read()).blocked,true);
    assert.equal(reads,3);
    assert.equal(opens,1);
    await rename(policyFile,policyFile+'.old');
    await writeFile(policyFile,raw);
    assert.equal((await pulse.read()).blocked,true);
    await pulse.close();
    assert.deepEqual(await pulse.read(),policy);
    assert.equal(opens,2);
  } finally {await pulse.close();hook.mock.restore();syncBuiltinESMExports();}
});

test('a revoked policy blocks loading a disk cache and reusing unchanged rows',async t=>{
  const {rt}=await setup(t);
  let permit=true;
  const cache=new OverviewCache(rt,policy,async()=>permit);
  try {
    assert(await cache.replace(entries()));
    const hit=cache.get(key,stamp);
    const before=await readFile(cache.file,'utf8');
    const labels=cache.projectLabels(cache.epoch);
    labels.set(key,'Example');
    permit=false;
    assert.equal(await cache.replace(entries(hit)),false);
    assert.equal(labels.size,0);
    assert.equal(cache.get(key,stamp),undefined);
    assert.equal(await cache.load(),false);
    assert.equal(cache.get(key,stamp),undefined);
    assert.equal(await readFile(cache.file,'utf8'),before);
  } finally {await cache.close();}
});

test('revocation during a rename retracts only the exact file just published',async t=>{
  const {rt}=await setup(t);
  for(const swap of [false,true]) {
    let checks=0;
    const cache=new OverviewCache(rt,policy,async()=>{
      if (++checks<3) return true;
      if (swap) {
        await rename(cache.file,cache.file+'.old');
        await writeFile(cache.file,'separate');
      }
      return false;
    });
    try {
      assert.equal(await cache.replace(entries()),false);
      assert.equal(checks,3);
      assert.equal(cache.get(key,stamp),undefined);
      if(swap) assert.equal(await readFile(cache.file,'utf8'),'separate');
      else await assert.rejects(readFile(cache.file),{code:'ENOENT'});
    } finally {await cache.close();}
  }
});

test('idle Keke cannot turn an inactive pulse into a rollout, history, quota or pricing read',async t=>{
  const {run,load,sessions,policyFile,log,rt}=await adapter(t);
  await savePrivacy(rt,{...policy,pricing:true,content:true},policy);
  await fs.appendFile(log,JSON.stringify({timestamp:'2025-06-01T00:00:01Z',type:'event_msg',
    payload:{type:'task_started',turn_id:'active'}})+'\n');
  const settings={...defaults,context:false,usage:false,speed:false,modelCache:false,compaction:false,
    localStats:false,quota:false};
  const pulse={mounted:true,composerMounted:true,kind:'composer',active:false,id:null,settings,
    keke:{ticket:1,seq:1,mount:true},sideIds:[]};
  const pushed=[],reads=[],updates=[];
  let activeReads=0;
  const {PriceFeed}=await load('price-feed');
  const {Tail:Reader}=await load('telemetry');
  const refresh=Reader.prototype.refresh;
  let reading=false;
  t.mock.method(PriceFeed.prototype,'refresh',async()=>{reads.push('price');});
  t.mock.method(Reader.prototype,'refresh',function(...args){
    if(reading) activeReads++; else reads.push('tail');
    return refresh.apply(this,args);
  });
  const hooks=['open','readdir','lstat','readFile','opendir'].map(key=>{
    const original=fs[key];
    return t.mock.method(fs,key,(path,...args)=>{
      if(!reading && String(path).startsWith(sessions))reads.push(key);
      return original(path,...args);
    });
  });
  syncBuiltinESMExports();
  try {
    await run(async(i,widget)=>{
      if(!i) return pulse;
      if(i===1)return {...pulse,keke:{ticket:1,seq:2}};
      if(i===2)return {...pulse,epoch:2,keke:{ticket:2,seq:3}};
      if(i===3)return {...pulse,overviewHidden:true};
      if(i===4)return {...pulse,settings:{...settings,keke:false}};
      if(i===5)return {...pulse,settings:{...settings,enabled:false}};
      if(i===6)return {...pulse,composerMounted:false};
      if(i===7)return {...pulse,settings:defaults}; // an inactive reader is not an idle-only session
      if(i===8){
        reading=true;
        return {...pulse,id,active:true,epoch:3,settings:{...settings,usage:true}};
      }
      if(i===9){
        reading=false;
        return {...pulse,epoch:4};
      }
      if(i===10)await unlink(policyFile);
      if(i===11)assert.equal(widget.config.privacy.reviewed,false);
      if(i<12)return {...pulse,epoch:5};
    },{
      async update(key){updates.push(key);return true;},
      async companion(p,state,reset){pushed.push([p.epoch,state,reset]);return true;}
    });
  } finally {
    for(const hook of hooks)hook.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(reads,[]);
  assert.deepEqual(updates,[id]);
  assert.equal(activeReads,1);
  const daily={turn:0,mode:'daily'};
  assert.deepEqual(pushed,[[1,daily,true],[2,daily,true],[3,{turn:1,mode:'think'},true],[4,daily,true]]);
});

test('hover reads wake the runner, reuse idle summaries and stop at epoch and setting boundaries',
  {timeout:10000},async t=>{
  const {run,log,load}=await adapter(t);
  await fs.appendFile(log,JSON.stringify({type:'turn_context',timestamp:'2025-06-01T00:00:01Z',
    payload:{model:'fixture-model',effort:'medium'}})+'\n');
  const {Tail:Reader}=await load('telemetry');
  const original=Reader.prototype.refresh;
  let reads=0;
  t.mock.method(Reader.prototype,'refresh',async function(...args){
    assert(this.options.metadataOnly);
    reads++;
    return original.apply(this,args);
  });
  const hover={needSide:true,sideIds:[id],wakeRevision:1};
  const missing='22222222-2222-4222-8222-222222222222';
  const states=[hover,hover,{active:false},hover,
    {...hover,epoch:2},{...hover,epoch:2},{epoch:2,settings:{...defaults,sidebar:false}},
    {...hover,epoch:2},{...hover,epoch:2},
    {...hover,epoch:2,sideIds:[missing]},{...hover,epoch:2,sideIds:[missing]}];
  const reports=[];
  let pulse;
  await run(i=>{pulse=i;return states[i];},{
    // These pulses must finish on the sidebar read, even if the renderer
    // heartbeat does not fire again. No clock-dependent latency threshold.
    waitForOverview(){if([0,4,7,9].includes(pulse)) return new Promise(()=>{});return wait(5);},
    async updateSidebar(rows,settings,epoch,revision){
      assert.equal(rows.length,1);
      assert.equal(revision,1);
      reports.push([pulse,epoch,reads,rows[0].model]);
      return true;
    }
  });
  assert.deepEqual(reports,[[1,1,1,'fixture-model'],[3,1,1,'fixture-model'],[5,2,2,'fixture-model'],
    [8,2,3,'fixture-model'],[10,2,3,null]]);
});

test('a sidebar lookup revoked before opening the log never starts Tail.refresh',async t=>{
  const {sessions}=await setup(t);
  let checks=0,reads=0;
  const reader=new SidebarReader({root:sessions,permit:async()=>{checks++;return false;}});
  t.mock.method(Tail.prototype,'refresh',async()=>{reads++;});
  try {
    reader.poll([id]);
    for(let i=0;i<100&&!checks;i++) await wait(5);
    assert.equal(checks,1);
    assert.deepEqual(reader.poll([id]),[]);
    assert.equal(reads,0);
  } finally {reader.clear();}
});

test('quota reports require a valid grant and the same cycle after the asynchronous check',async t=>{
  const {sessions}=await setup(t);
  const p={active:true,mounted:true,kind:'composer',epoch:1,quotaRequest:{ticket:1,local:true}};
  const settings={enabled:true,quota:true,localStats:true,quotaHistory:true};
  const groups=[{windows:[{minutes:60,resetsAt:'2025-06-01T00:00:00Z'}]}];
  for(const allowed of [false,true]) {
    let reports=0,checks=0;
    const widget={async quotaReport(){reports++;return true;}};
    const reader=new QuotaReader({directory:sessions,scan:async()=>({}),permit:async()=>{
      checks++;
      if(allowed) reader.step(p,settings,'1',[],widget);
      return allowed;
    }});
    try {
      await reader.step(p,settings,'1',groups,widget);
      assert.equal(checks,1);
      assert.equal(reports,0);
    } finally {reader.clear();}
  }
});

test('the runner preserves a replaced active lock on exit or stale-lock repair',
  {skip:process.platform!=='win32',timeout:120000},async t=>{
  const {src,root,rt}=await adapter(t);
  const marker=join(rt,'active.lock'),safe=join(rt,'SAFE');
  const script=[
    'param($Mode,$OwnerId)',
    "$file=Join-Path (Split-Path $PSScriptRoot -Parent) '.runtime/active.lock'",
    "if ($Mode -eq 'alive' -or ($Mode -eq 'preflight' -and $env:SIM -eq 'start')) {",
    '  $before=[IO.File]::ReadAllText($file)',
    "  [IO.File]::Move($file,$file+'.old')",
    '  [IO.File]::WriteAllText($file,$before)',
    "  if ($Mode -eq 'alive') { '{\"running\":false}'; exit 0 }",
    "  '{\"error\":\"UNSUPPORTED_HOST\"}'; exit 1",
    '}',
    "'{\"ready\":true}'"
  ].join('\n');
  await writeFile(join(src,'windows.ps1'),script);
  for (const mode of ['start','enable']) {
    if(mode==='enable') {
      const exited=spawnSync(process.execPath,['-e','process.exit(0)'],{cwd:root,windowsHide:true});
      assert.equal(exited.status,0);
      await writeFile(marker,String(exited.pid));
      await writeFile(safe,'');
    }
    const result=spawnSync(process.execPath,[join(src,'runner.mjs'),mode],{
      // Keep Windows' initialized PowerShell environment, just like the
      // cold-start fixtures. The only host probe in this copy is the stub
      // above. Its input, settings and locks stay in this temporary tree.
      cwd:root,windowsHide:true,timeout:50000,encoding:'utf8',
      env:{...process.env,CODEX_HOME:root,CODEX_THREAD_ID:'',SIM:mode}
    });
    assert.ifError(result.error);
    assert.equal(result.status,2);
    assert.match(result.stderr,/LOCK_CHANGED/);
    assert.equal(await readFile(marker,'utf8'),await readFile(marker+'.old','utf8'));
    if(mode==='enable') assert.equal(await readFile(safe,'utf8'),'');
    await unlink(marker);
    await unlink(marker+'.old');
  }
});

test('a lost save acknowledgement cannot regrant after deletion without a fresh renderer',async t=>{
  const {run,policyFile,rt}=await adapter(t);
  const {reviewed,...value}=policy;
  const privacy={action:'save',ticket:7,value};
  let acks=0;
  await run(async i=>{
    if(i===1) await unlink(policyFile);
    if(i<3)return {privacy};
  },{async privacyReport(){acks++;return false;}});
  assert.equal(acks,1);
  assert.deepEqual(await readPrivacy(rt),undecided);
});

test('a background revocation interrupts an active primary reader even if the old file returns',
  {timeout:10000},async t=>{
  const {run,policyFile,load,log}=await adapter(t);
  const neighbor='22222222-2222-4222-8222-222222222222';
  await writeFile(log.replace(id,neighbor),(await readFile(log,'utf8')).replace(id,neighbor));
  const {Tail:Reader}=await load('telemetry');
  const original=Reader.prototype.refresh,raw=await readFile(policyFile);
  const side=Promise.withResolvers(),resume=Promise.withResolvers();
  let reads=0,sent=0;
  t.mock.method(Reader.prototype,'refresh',async function(...args){
    if(this.options.metadataOnly) {
      side.resolve();
      await resume.promise;
      return null;
    }
    if (++reads===2) {
      const signal=args[2];
      await unlink(policyFile);
      resume.resolve();
      await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
      await writeFile(policyFile,raw);
      signal.throwIfAborted();
    }
    return original.apply(this,args);
  });
  await run((i,w)=>{
    if(i===2) assert.equal(w.config.privacy.reviewed,false);
    if(i<2) return {id,sideIds:[neighbor],settings:{...defaults,sidebar:true,sidebarModel:true}};
  },{
    async update(){sent++;return true;},
    async updateSidebar(){return true;},
    async waitForOverview(){await side.promise;}
  });
  assert.equal(reads,2);
  assert.equal(sent,1);
});

test('same-pulse hot reload must honor a pending cache clear before remounting',async t=>{
  const {run,cache}=await adapter(t);
  await writeFile(cache,'old');
  let acknowledgements=0,mounts=0;
  await run(i=>i===0?{action:'reload',privacy:{action:'clear',ticket:2}}:undefined,{
    async privacyReport(_p,_g,_t,result){assert.equal(result,'cleared');acknowledgements++;return true;},
    async mount(){mounts++;this.generation++;return true;}
  });
  assert.equal(acknowledgements,1);
  assert.equal(mounts,1);
  await assert.rejects(readFile(cache),{code:'ENOENT'});
});

test('a pre-clear editor epoch cannot resurrect detail or overview history',async t=>{
  const {run,load}=await adapter(t);
  const {OverviewCache:Cache}=await load('overview-cache');
  let attempts=0;
  t.mock.method(Cache.prototype,'replace',async()=>{attempts++;return true;});
  await run(i=>[
    {epoch:5,privacy:{ticket:8,action:'clear'}},
    {epoch:4,id,statsQuery:{period:'today'},settings:{...defaults,includeAgents:true}},
    {epoch:4,overview:{ticket:8,scope:'device',period:'all'}}
  ][i],{
    async privacyReport(){return true;},
    async update(){return true;},async overview(){return true;},
    async waitForOverview(){await wait(80);}
  });
  assert.equal(attempts,0);
});

test('clear never acknowledges success if a different file already replaced the removed snapshot',async t=>{
  const {rt,cache:file}=await setup(t);
  const cache=new OverviewCache(rt,policy);
  await writeFile(file,'old');
  const fn=fs.unlink;
  const hook=t.mock.method(fs,'unlink',async path=>{
    await fn(path);
    if(path===file) await writeFile(path,'replacement');
  });
  syncBuiltinESMExports();
  try {
    assert.equal(await cache.clear(),false);
    assert.equal(await readFile(file,'utf8'),'replacement');
  } finally {hook.mock.restore();syncBuiltinESMExports();await cache.close();}
});

test('an older manual quota intent cannot run again and cancellation before dispatch prevents both probes',async()=>{
  let clock=0,scans=0,online=0;
  const reader=new QuotaReader({now:()=>clock,scan:async()=>{scans++;},read:async()=>{online++;return [];}});
  const pulse=(manual,local=false)=>reader.step({
    active:true,mounted:true,kind:'composer',epoch:1,quotaRequest:{ticket:1,local,manual}
  },{enabled:true,quota:true,quotaHistory:true,localStats:true},'1/1',[{windows:[]}],{async quotaReport(){return true;}});
  for(const n of [1,2,1]){await pulse(n);clock+=6000;}
  const pending=pulse(3,true);
  reader.clear();
  await pending;
  assert.deepEqual([online,scans],[2,0]);
});

test('child lookup must check permission again before opening a resolved file',async t=>{
  const {log,sessions}=await setup(t);
  const child='22222222-2222-4222-8222-222222222222';
  await writeFile(log.replace(id,child),(await readFile(log,'utf8')).replace(id,child));
  const {ChildReader}=await import('../src/children.mjs');
  let opened=0;
  t.mock.method(Tail.prototype,'refresh',async()=>{opened++;});
  const reader=new ChildReader({parentId:id,directory:sessions,permit:async()=>false});
  await reader.refresh([{id:child}]).catch(e=>assert.match(e.message,/PRIVACY_REQUIRED/));
  assert.equal(opened,0);
});

test('a ticket reused for a different action cannot report a successful clear or save',async t=>{
  const {run,cache}=await adapter(t);
  const receipts=[];
  const {reviewed,...value}=policy;
  const save={action:'save',ticket:4,value};
  await writeFile(cache,'keep');
  await run(i=>{
    const privacy=[save,{action:'clear',ticket:4},save][i];
    return privacy?{privacy}:undefined;
  },{async privacyReport(p,g,n,result){receipts.push(result);return true;}});
  assert.deepEqual(receipts,['saved','failed','saved']);
  assert.equal(await readFile(cache,'utf8'),'keep');
});

test('a same-pulse restrictive save takes effect before a hot reload',async t=>{
  const {run,cache,rt}=await adapter(t);
  const {reviewed,...value}={...policy,history:false,retention:'memory'};
  await writeFile(cache,'old');
  let mounted=false;
  await run(i=>!i?{action:'reload',privacy:{action:'save',ticket:2,value}}:undefined,{
    async privacyReport(_p,_g,_t,result){assert.equal(result,'saved');return true;},
    async mount(){
      assert.equal(this.config.privacy.history,false);
      assert.deepEqual(await readPrivacy(rt),this.config.privacy);
      await assert.rejects(readFile(cache),{code:'ENOENT'});
      mounted=true;this.generation++;return true;
    }
  });
  assert(mounted);
});

test('clearing an in-flight disk load stops before another read or JSON parsing',async t=>{
  const {rt}=await setup(t);
  const cache=new OverviewCache(rt,policy);
  assert(await cache.replace(entries()));
  const original=fs.open;
  let reads=0,cleared;
  const hook=t.mock.method(fs,'open',async(path,...args)=>{
    const h=await original(path,...args);
    if(path===cache.file && args[0]==='r') {
      const read=h.read.bind(h);
      h.read=async(buffer,offset,length,position)=>{
        const result=await read(buffer,offset,++reads===1?8:length,position);
        if(reads===1) cleared=cache.clear();
        return result;
      };
    }
    return h;
  });
  syncBuiltinESMExports();
  try {
    assert.equal(await cache.load(),false);
    assert(await cleared);
    assert.equal(reads,1);
    assert.equal(cache.get(key,stamp),undefined);
    await assert.rejects(readFile(cache.file),{code:'ENOENT'});
  } finally {hook.mock.restore();syncBuiltinESMExports();await cache.close();}
});

test('a clear or loss of history permission evicts quota RAM before receipt or remount',async t=>{
  for(const action of ['clear','save','external']) {
    const {run,load,sessions,log,policyFile}=await adapter(t);
    const {scanQuota}=await load('quota-history');
    const now=Date.parse('2025-06-01T12:00:00Z');
    const scan=()=>scanQuota({directory:sessions,now,windows:[{id:'codex',plan:'pro',
      windows:[{name:'primary',minutes:300,resetsAt:new Date(now+3600000).toISOString()}]}]});
    const original=fs.open;
    let reads=0,verified=false;
    const hook=t.mock.method(fs,'open',(file,...args)=>{
      if(file===log) reads++;
      return original(file,...args);
    });
    syncBuiltinESMExports();
    try {
      const {reviewed,...value}={...policy,history:false,retention:'memory'};
      const verify=async()=>{
        assert.equal((await scan()).files,1);
        assert.equal(reads,2,action);
        verified=true;
        return true;
      };
      await run(async i=>{
        if(i) return;
        assert.equal((await scan()).files,1);
        assert.equal((await scan()).files,1);
        assert.equal(reads,1);
        if(action==='external') {await unlink(policyFile);return {};}
        return {privacy:action==='clear'?{action,ticket:1}:{action,ticket:1,value}};
      },{async privacyReport(_p,_g,_t,status){
        assert.equal(status,action==='clear'?'cleared':'saved');
        return verify();
      },async mount(){this.generation++;return verify();}});
      assert(verified,action);
    } finally {hook.mock.restore();syncBuiltinESMExports();}
  }
});
