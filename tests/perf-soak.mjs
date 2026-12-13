// Long-lived synthetic adapter benchmark. Run only in work/<copy>.
// --quick checks the protocol. --rounds=240 gives 240 samples per mode.
// One Node child and one watch() invocation per retention mode, in sequence.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {setImmediate as tick} from 'node:timers/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=await fs.realpath(fileURLToPath(new URL('../',import.meta.url)));
assert.equal(basename(dirname(root)),'work','Use a disposable work/<copy> directory');
assert.equal(resolve(process.cwd()),root);
for(const item of ['.git','.runtime','powertools.json','current.json','backups','versions'])
  await assert.rejects(fs.lstat(join(root,item)),{code:'ENOENT'});
const [option='--rounds=240',mode,...rest]=process.argv.slice(2);
const rounds=option==='--quick'?4:Number(/^--rounds=([1-9][0-9]{0,2})$/.exec(option)?.[1]);
assert(rounds>=4 && rounds<=512 && !rest.length,'Use --quick or --rounds=4..512');
const segments=Math.min(6,Math.floor(rounds/2)), now=()=>performance.now();
const round=n=>+n.toFixed(3), mib=n=>round(n/1048576);
const cpuMs=base=>{const t=process.cpuUsage(base);return (t.user+t.system)/1000;};
function memory() {
  const {rss,heapUsed,heapTotal,external,arrayBuffers}=process.memoryUsage();
  return {rss:mib(rss),heapUsed:mib(heapUsed),heapTotal:mib(heapTotal),external:mib(external),
    arrayBuffers:mib(arrayBuffers),maxRSS:round(process.resourceUsage().maxRSS/1024)};
}
function resources() {
  const counts={};
  for(const name of process.getActiveResourcesInfo().sort()) counts[name]=(counts[name]||0)+1;
  return counts;
}
function quantiles(timings,from=0,to=rounds) {
  return Object.fromEntries(Object.entries(timings).map(([key,values])=>{
    const ms=values.slice(from,to).sort((a,b)=>a-b);
    assert.equal(ms.length,to-from,key);
    const percentile=p=>ms[Math.ceil(p*ms.length/100)-1];
    return [key,{n:ms.length,min:ms[0],p50:percentile(50),p95:percentile(95),p99:percentile(99),max:ms.at(-1)}];
  }));
}
const files=25,long=1024,short=128,fanout=16,start=Date.UTC(2025,5,1);
const id=i=>'01111111-1111-4111-8111-'+String(i).padStart(12,'0');
const line=(i,type,payload)=>JSON.stringify({timestamp:new Date(start+i*1000).toISOString(),type,payload})+'\n';
// Same initial logs and four-response increments as perf-016.
function rows(thread,from,n) {
  let data='';
  for(let i=from;i<from+n;i++) {
    const scope={thread_id:id(thread),turn_id:'t'+i,model:'test-model'};
    const usage={input_tokens:1200,cached_input_tokens:900,output_tokens:100,total_tokens:1300};
    data+=line(i,'turn_context',scope)+line(i,'response_item',{type:'message',role:'user',
      content:[{type:'input_text',text:'SYNTHETIC '.repeat(100)}]})+
      line(i,'token_usage_record',{...scope,response_id:'r'+i,usage,turn_token_usage:usage,
        thread_token_usage:Object.fromEntries(Object.entries(usage).map(([k,v])=>[k,v*(i+1)]))});
  }
  return data;
}

async function exercise(lab) {
  const sessions=join(lab,'sessions'),day=join(sessions,'2025','06','01');
  const file=i=>join(day,'rollout-bench-'+id(i)+'.jsonl');
  const rt=join(lab,'.runtime'),grant=join(rt,'privacy.json'),cache=join(rt,'overview-cache.json');
  process.env.CODEX_HOME=lab;
  await fs.mkdir(day,{recursive:true});
  await fs.mkdir(rt);
  await fs.cp(join(root,'src'),join(lab,'src'),{recursive:true});
  const hash=createHash('sha256');
  let bytes=0,count=long;
  function add(raw) {bytes+=Buffer.byteLength(raw);hash.update(raw);}
  for(let i=0;i<files;i++) {
    const raw=line(0,'session_meta',{id:id(i)})+rows(i,0,i?short:long);
    add(raw);
    await fs.writeFile(file(i),raw,{flag:'wx'});
  }
  // Count explicit FileHandles, including those not keeping the event loop alive.
  // Count before diagnostic GC as well, so GC cannot hide an overdue close.
  const handles={opened:0,closed:0,peak:0}, open=fs.open;
  fs.open=async(...args)=>{
    const h=await open(...args);
    handles.opened++;
    handles.peak=Math.max(handles.peak,handles.opened-handles.closed);
    h.once('close',()=>handles.closed++);
    return h;
  };
  syncBuiltinESMExports();
  // The 7-day cache timer uses unref(), invisible to getActiveResourcesInfo().
  // Track explicit long timers separately, leaving the 30s watchdog out.
  const timers={started:0,cleared:0,fired:0,peak:0},tracked=new WeakSet();
  const schedule=global.setTimeout,cancel=global.clearTimeout;
  global.setTimeout=(fn,ms,...args)=>{
    if(!(ms>=60000)) return schedule(fn,ms,...args);
    const token=schedule(function(...values){
      if(tracked.delete(token)) timers.fired++;
      return fn.apply(this,values);
    },ms,...args);
    tracked.add(token);
    timers.started++;
    timers.peak=Math.max(timers.peak,timers.started-timers.cleared-timers.fired);
    return token;
  };
  global.clearTimeout=token=>{
    if(tracked.delete(token)) timers.cleared++;
    return cancel(token);
  };
  const load=name=>import(pathToFileURL(join(lab,'src',name+'.mjs')).href);
  const {watch}=await load('runner'),{defaults}=await load('settings');
  const {readPrivacy,savePrivacy,undecided}=await load('privacy');
  const {Tail}=await load('telemetry'),{OverviewCache}=await load('overview-cache');
  const settings={...defaults,sidebar:true,priceUpdates:false};
  const choices={language:'zh-CN',history:true,pricing:false,content:false,retention:mode};
  const policy=await savePrivacy(rt,{reviewed:true,...choices},undecided);
  const observed={pulses:0,primary:0,overview:0,sideRows:0,cacheCommits:0,
    scanStopped:0,sideStopped:0,scanInterrupted:0,sideInterrupted:0,clearAck:0,
    revokeMount:0,saveAck:0,reloadMount:0,deniedPulses:0,privacyChecks:0,readsBeforePause:0};
  const stale={primary:0,overview:0,sidebar:0,cache:0,reads:0};
  const timings={},blocks=[];
  let gate,paused=false,scanning,pendingReads=0,step='start',cycle=0,expect,sideReady,timedSide;
  let before,frameEpoch,switchAt,waitScan=false,watchdog;
  const metric=(key,since)=>(timings[key]??=[]).push(round(now()-since));
  const arm=()=>gate={side:Promise.withResolvers(),scan:Promise.withResolvers()};
  function cancelled() {
    for(const lane of ['scan','side']) {
      assert.throws(()=>gate[lane].signal.throwIfAborted(),{name:'AbortError'});
      observed[lane+'Stopped']++;
    }
    gate=null;
  }
  const refresh=Tail.prototype.refresh, replace=OverviewCache.prototype.replace;
  Tail.prototype.refresh=async function(...params) {
    if(paused) {
      if(step==='revoke') observed.readsBeforePause++;
      else stale.reads++;
    }
    const lane=this.options.metadataOnly?'side':this.options.speed===false?'scan':'primary';
    const sideAt=lane==='side' && this.id===id(3) && step==='coldOverview' && !timedSide?now():null;
    pendingReads++;
    try {
      const pending=refresh.apply(this,params);
      if(gate && gate[lane] && !gate[lane].signal) {
        gate[lane].signal=params[2];
        gate[lane].resolve();
      }
      const data=await pending;
      if(sideAt!==null) {metric('sideRefresh',sideAt);timedSide=true;}
      return data;
    } catch(e) {
      if(lane!=='primary' && e.name==='AbortError') observed[lane+'Interrupted']++;
      throw e;
    } finally {pendingReads--;}
  };
  OverviewCache.prototype.replace=async function(...params) {
    const result=await replace.apply(this,params);
    if(result) {
      if(paused || !scanning) stale.cache++;
      observed.cacheCommits++;
    }
    return result;
  };
  const peakMiB={rss:0,heapUsed:0,external:0};
  function sample() {
    const m=memory();
    for(const key of Object.keys(peakMiB)) peakMiB[key]=Math.max(peakMiB[key],m[key]);
    return m;
  }
  async function checkpoint() {
    await tick();await tick();
    assert.equal(pendingReads,0,'pending Tail reads at checkpoint');
    assert.equal(handles.opened,handles.closed,'explicit open handles at checkpoint');
    assert.equal(timers.started,timers.cleared+timers.fired,'cancelled retention timer at checkpoint');
    const preGC=sample(),active=resources();
    global.gc();
    await tick();
    return {preGC,postGC:sample(),active,handles:{...handles},timers:{...timers},pendingReads};
  }
  const absent=()=>assert.rejects(fs.lstat(cache),{code:'ENOENT'});
  async function cacheTime() {
    if(mode==='memory') {await absent();return null;}
    const info=await fs.lstat(cache,{bigint:true});
    assert(info.isFile() && info.size>0);
    return info.mtimeMs;
  }
  function frame(epoch,thread,extra={}) {
    frameEpoch=epoch;
    return {generation:widget.generation,epoch,transitions:(cycle-1)*4+epoch-1,
      kind:'composer',mounted:true,active:true,settings,id:id(thread),hasData:true,...extra};
  }
  const request=(ticket,force=false)=>({scope:'device',period:'all',ticket,scan:ticket,force});
  function* scan(name,ticket,epoch,thread,since) {
    step=name;
    scanning={ticket,since};
    waitScan=true;
    do {
      yield frame(epoch,thread,{overview:request(ticket),needSide:true,sideIds:[id(3)]});
    } while(scanning || name==='coldOverview' && !sideReady);
    waitScan=false;
  }
  const report={switches:0,reloads:0};
  let startCpu,startWall,blockCpu,blockWall;
  async function* flow() {
    for(cycle=1;cycle<=rounds;cycle++) {
      watchdog.refresh();
      const begin=now(),cpu=process.cpuUsage();
      await absent();
      sideReady=timedSide=false;
      expect=0;
      yield* scan('coldOverview',1,1,0,now());
      assert.equal(expect,undefined);
      assert(sideReady,'sidebar did not deliver during cold scan');
      const written=await cacheTime();
      const chunk=rows(0,count,4);
      add(chunk);
      count+=4;
      if(cycle===7) assert.equal(hash.copy().digest('hex'),'3349ca55d79f379b53dbe486617f5bfcc757c16c8a376c74b306bb924a9cc7de');
      before=now();
      const batch=Promise.all(Array.from({length:fanout},()=>readPrivacy(rt))).then(group=>{
        for(const entry of group) assert.deepEqual(entry,policy);
        observed.privacyChecks+=fanout;
        metric('verify16',before);
      });
      await fs.appendFile(file(0),chunk);
      expect=0;
      yield* scan('incrementalOverview',2,1,0,before);
      await batch;
      assert.equal(expect,undefined);
      assert.equal(await cacheTime(),written,'incremental updates must not renew retention');
      step='switch';
      switchAt=now();
      expect=1;yield frame(2,1);assert.equal(expect,undefined);
      expect=2;yield frame(3,2);assert.equal(expect,undefined);
      expect=1;
      yield* scan('warmOverview',3,4,1,now());
      assert.equal(expect,undefined);
      assert.equal(await cacheTime(),written);
      assert.equal(observed.cacheCommits,cycle*3);

      // Both cancellation paths start only after the overview and sidebar
      // entered real bounded reads. No synthetic sleeps or replaced data.
      step='clearScan';arm();
      yield frame(4,1,{overview:request(4,true),sideIds:[id(0)]});
      step='clear';before=now();
      yield frame(4,1,{overview:request(4),privacy:{action:'clear',ticket:1}});
      assert.equal(observed.clearAck,cycle);
      step='replay';
      yield frame(4,1,{overview:request(4)});
      await absent();
      step='revokeScan';arm();
      yield frame(4,1,{overview:request(5,true),sideIds:[id(0)]});
      step='revoke';before=now();
      await fs.unlink(grant);
      paused=true;
      yield frame(4,1,{overview:request(5),sideIds:[id(0)]});
      assert.equal(observed.revokeMount,cycle);
      step='denied';
      yield frame(1,0,{overview:request(5),sideIds:[id(3)]});
      observed.deniedPulses++;
      await absent();
      step='save';before=now();
      yield frame(1,0,{privacy:{action:'save',value:choices,ticket:1}});
      assert.equal(observed.saveAck,cycle);
      paused=false;
      step='reload';before=now();
      yield frame(1,0,{action:'reload'});
      assert.equal(observed.reloadMount,cycle);
      assert.equal(observed.overview,cycle*3);
      assert.deepEqual(stale,{primary:0,overview:0,sidebar:0,cache:0,reads:0});
      assert.deepEqual((await fs.readdir(rt)).sort(),['privacy.json','status.json']);
      metric('cycle',begin);
      timings.cpu??=[];
      timings.cpu.push(round(cpuMs(cpu)));
      if(cycle===Math.ceil((blocks.length+1)*rounds/segments)) {
        const elapsedMs=round(now()-blockWall),cpu=round(cpuMs(blockCpu));
        const from=blocks.at(-1)?.through??0;
        blocks.push({from:from+1,through:cycle,elapsedMs,cpuMs:cpu,
          latencyMs:quantiles(timings,from,cycle),memoryMiB:await checkpoint()});
        blockCpu=process.cpuUsage();blockWall=now();
      }
    }
    step='done';
    yield frame(1,0,{action:'remove'});
  }
  const iterator=flow();
  const widget={cdp:{open:true},generation:1,config:{privacy:policy},
    async pulse(){
      observed.pulses++;
      sample();
      const next=await iterator.next();
      assert(!next.done);
      return next.value;
    },
    async waitForOverview() {
      // Let watchPage's own pending scan drive the next heartbeat.
      if(waitScan && scanning) return new Promise(()=>{});
      if(gate) return Promise.all([gate.scan.promise,gate.side.promise]);
    },
    async update(thread,snapshot,options,epoch) {
      if(paused) stale.primary++;
      assert.equal(epoch,frameEpoch);
      if(expect!==undefined) {
        assert.equal(thread,id(expect));
        assert.equal(snapshot.thread.total,1300*(expect?short:count));
        if(step==='incrementalOverview') metric('appendToUpdate',before);
        if(step==='warmOverview') metric('switchABA',switchAt);
        expect=undefined;
      }
      observed.primary++;
      return true;
    },
    async overview(ticket,data,epoch) {
      if(paused || !scanning) stale.overview++;
      assert.equal(scanning?.ticket,ticket);
      assert.equal(epoch,frameEpoch);
      assert.equal(data.files,files);
      assert.equal(data.limited,false);
      assert.equal(data.rows.reduce((s,r)=>s+r.total,0),(count+(files-1)*short)*1300);
      metric(step,scanning.since);
      scanning=null;
      observed.overview++;
      return true;
    },
    async updateSidebar(rows) {
      if(paused && rows.length) stale.sidebar++;
      for(const row of rows) {
        assert.equal(row.id,id(3));
        assert.equal(row.model,'test-model');
        sideReady=true;
        observed.sideRows++;
      }
      return true;
    },
    async privacyReport(p,generation,ticket,result) {
      assert.equal(ticket,1);
      assert.equal(generation,this.generation);
      assert.deepEqual(p,policy);
      if(step==='clear') {
        assert.equal(result,'cleared');
        metric('clearAck',before);
        cancelled();observed.clearAck++;
      } else {
        assert.equal(step,'save');
        assert.equal(result,'saved');
        metric('saveAck',before);
        observed.saveAck++;
      }
      return true;
    },
    async mount() {
      if(step==='revoke') {
        metric('revokeMount',before);
        assert.deepEqual(this.config.privacy,undecided);
        cancelled();observed.revokeMount++;
      } else {
        assert.equal(step,'reload');
        assert.deepEqual(this.config.privacy,policy);
        metric('reloadMount',before);
        observed.reloadMount++;
      }
      this.generation++;
      return true;
    }
  };
  try {
    const initial=await checkpoint();
    const timeout=new Promise((_,reject)=>{
      watchdog=setTimeout(()=>reject(Error('Stalled cycle '+cycle+' at '+step)),30000);
    });
    startCpu=blockCpu=process.cpuUsage();startWall=blockWall=now();
    await Promise.race([watch(widget,report,sessions),timeout]);
    clearTimeout(watchdog);
    const elapsedMs=round(now()-startWall),cpu=round(cpuMs(startCpu));
    const final=await checkpoint();
    assert.equal(step,'done');
    assert.equal(report.reloads,rounds*2);
    assert.equal(observed.scanStopped,rounds*2);
    assert.equal(observed.sideStopped,rounds*2);
    assert.deepEqual(final.active,initial.active,'referenced resources after watch');
    return {mode,elapsedMs,cpuMs:cpu,set:{files,responses:count+short*(files-1),bytes,sha256:hash.digest('hex')},
      observed,stale,initial,final,peakMiB,latencyMs:quantiles(timings),blocks,timings};
  } finally {
    clearTimeout(watchdog);
    Tail.prototype.refresh=refresh;
    OverviewCache.prototype.replace=replace;
    global.setTimeout=schedule;
    global.clearTimeout=cancel;
    fs.open=open;
    syncBuiltinESMExports();
  }
}
if(!mode) {
  // Separate heaps, no concurrent benchmarks, no user launch options.
  const env=Object.fromEntries(['SystemRoot','TEMP','TMP','TMPDIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
  const results=['memory','7'].map(retention=>{
    const child=spawnSync(process.execPath,['--expose-gc',fileURLToPath(import.meta.url),option,retention],
      {cwd:root,env,windowsHide:true,stdio:['ignore','pipe','inherit'],encoding:'utf8'});
    if(child.error) throw child.error;
    assert.equal(child.status,0,'Failed retention '+retention);
    return JSON.parse(child.stdout);
  });
  assert.deepEqual(results[0].set,results[1].set);
  console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,
    rounds,segments,fanout,percentiles:'nearest rank',modes:results},null,2));
} else {
  assert(['memory','7'].includes(mode) && typeof global.gc==='function');
  const temp=await fs.realpath(tmpdir()),lab=await fs.mkdtemp(join(temp,'dexgraft-soak-'));
  try {console.log(JSON.stringify(await exercise(lab)));}
  finally {
    const actual=await fs.realpath(lab);
    assert.equal(actual,resolve(lab));
    assert.equal(dirname(actual),temp);
    assert.match(basename(actual),/^dexgraft-soak-[a-zA-Z0-9]{6}$/);
    assert(!(await fs.lstat(lab)).isSymbolicLink());
    await fs.rm(lab,{recursive:true,maxRetries:6,retryDelay:300});
  }
}
