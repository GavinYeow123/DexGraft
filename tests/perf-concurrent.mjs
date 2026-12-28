// Standalone, offline stress test for work/<copy>. --baseline records known
// pre-fix leaks for A/B comparison. Normal runs fail on any stale delivery.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {appendFile,cp,lstat,mkdir,mkdtemp,readdir,realpath,rm,unlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=await realpath(fileURLToPath(new URL('../',import.meta.url)));
assert.equal(basename(dirname(root)),'work','Use a disposable work/<copy> directory');
assert.equal(resolve(process.cwd()),root);
const args=process.argv.slice(2);
assert(args.length===0 || args.length===1 && args[0]==='--baseline');
const temp=await realpath(tmpdir()), lab=await mkdtemp(join(temp,'dexgraft-load-'));
const sessions=join(lab,'sessions'),day=join(sessions,'2025','06','01');
const rt=join(lab,'.runtime'),grant=join(rt,'privacy.json'),cache=join(rt,'overview-cache.json');
const start=Date.UTC(2025,5,1), runs=7, files=25, long=1024, short=128, fanout=16;
const id=i=>'01111111-1111-4111-8111-'+String(i).padStart(12,'0');
const file=i=>join(day,'rollout-bench-'+id(i)+'.jsonl');
const line=(i,type,payload)=>JSON.stringify({timestamp:new Date(start+i*1000).toISOString(),type,payload})+'\n';
// Byte-for-byte parity with perf-016, checked before reporting.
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
const now=()=>performance.now(), round=n=>+n.toFixed(3);
const samples=new Map();
function record(key,elapsed) {
  assert(Number.isFinite(elapsed) && elapsed>=0,key);
  if(!samples.has(key)) samples.set(key,[]);
  samples.get(key).push(round(elapsed));
}
function results() {
  return Object.fromEntries([...samples].map(([key,ms])=>{
    const sorted=[...ms].sort((a,b)=>a-b);
    assert.equal(ms.length,runs);
    return [key,{n:ms.length,medianMs:sorted[Math.floor(ms.length/2)],minMs:sorted[0],maxMs:sorted.at(-1),ms}];
  }));
}
const absent=path=>assert.rejects(lstat(path),{code:'ENOENT'});
const stale={primary:0,overview:0,sidebar:0,cache:0};
const observed={};
const load=name=>import(pathToFileURL(join(lab,'src',name+'.mjs')).href);
const increment=(mode,key)=>{const counts=observed[mode]??={};counts[key]=(counts[key]??0)+1;};
async function exercise() {
  await mkdir(day,{recursive:true});
  await mkdir(rt);
  await cp(join(root,'src'),join(lab,'src'),{recursive:true});
  const {watch}=await load('runner'),{Tail}=await load('telemetry'),{defaults}=await load('settings');
  const {OverviewCache}=await load('overview-cache');
  const {readPrivacy,savePrivacy,undecided}=await load('privacy');
  const settings={...defaults,sidebar:true,priceUpdates:false};
  const policy=retention=>({...undecided,reviewed:true,history:true,retention});
  async function run(retention,adapter) {
    const privacy=await savePrivacy(rt,policy(retention),undecided);
    const widget={cdp:{open:true},generation:1,config:{privacy},...adapter};
    let timer;
    try {
      await Promise.race([watch(widget,{switches:0,reloads:0},sessions),new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Error('Watch did not finish: '+adapter.phase())),20000);
      })]);
    } finally {clearTimeout(timer);}
  }
  const frame=(epoch,selected)=>({generation:1,epoch,transitions:epoch-1,settings,kind:'composer',
    mounted:true,active:true,id:id(selected),sideIds:[id(3)],needSide:true});
  const verify=async expected=>{
    const group=await Promise.all(Array.from({length:fanout},()=>readPrivacy(rt)));
    for(const entry of group) assert.deepEqual(entry,expected);
  };
  const refresh=Tail.prototype.refresh,replace=OverviewCache.prototype.replace;
  let monitor;
  // Observe actual reads without inserting sleeps or changing IO budgets.
  Tail.prototype.refresh=async function(...params) {
    const probe=monitor, offset=this.offset;
    const lane=this.options.metadataOnly?'side':this.options.speed===false?'scan':'primary';
    const started=lane==='side'?now():0;
    const pending=refresh.apply(this,params);
    const stage=probe?.start?.(lane,params[2]);
    try {
      const value=await pending;
      if(lane==='side') probe?.sideRefresh?.(this.id,started);
      if(lane==='primary' && this.offset===offset && offset>0) await probe?.unchanged?.();
      return value;
    } catch(e) {
      if(e.name==='AbortError') probe?.cancel?.(lane,stage);
      throw e;
    }
  };
  OverviewCache.prototype.replace=async function(...params) {
    const probe=monitor;
    const result=await replace.apply(this,params);
    if(result) probe?.published?.();
    return result;
  };
  async function pressure(mode,total,chunk) {
    const metric=(name,started)=>record(mode+'.'+name,now()-started);
    const overview=ticket=>({ticket,scan:ticket,period:'all',scope:'device',force:ticket>5});
    let step=0,acked=0,mounted=0,delivered=0,updates=0,sideRows=0,measuredSide=false;
    let switchAt,coldAt,warmAt,incrementAt,clearAt,revokeAt,batch,gate;
    const arm=()=>gate={scan:Promise.withResolvers(),side:Promise.withResolvers()};
    const checkStopped=()=>{
      for(const lane of ['scan','side']) {
        assert.throws(()=>gate[lane].signal.throwIfAborted(),{name:'AbortError'});
        increment(mode,lane+'Stopped');
      }
      gate=null;
    };
    monitor={
      start(lane,signal) {
        if(lane!=='primary') {
          increment(mode,lane+'Reads');
          if(gate && !gate[lane].signal) {
            gate[lane].signal=signal;
            gate[lane].resolve();
          }
        }
        return step;
      },
      // Time the first successful short metadata read, excluding lookup
      // and any delay until a subsequent renderer poll collects the row.
      sideRefresh(thread,started) {
        if(!measuredSide && thread===id(3)) {
          metric('sideRefresh',started);
          measuredSide=true;
        }
      },
      cancel(lane,stage){if(stage) increment(mode,lane+'Interrupted');},
      published(){if(clearAt) stale.cache++;else increment(mode,'cacheCommits');}
    };
    await absent(cache);
    const cpu=process.cpuUsage(),begin=now();
    await run(mode,{
      phase:()=>step,
      async pulse() {
        // A sidebar read can wake watchPage before the overview finishes.
        // Keep the same view until its exact ticket has actually arrived.
        if (step===6 && delivered===0 || step===8 && delivered===1)
          return {...frame(4,1),overview:overview(4+delivered),hasData:true};
        if (step===9 || step===13) await Promise.all([gate.scan.promise,gate.side.promise]);
        step++;
        switch(step) {
          case 1:return {...frame(1,0),overview:overview(1)};
          case 2:{
            incrementAt=now();
            batch=verify(policy(mode)).then(()=>metric('verify16',incrementAt));
            await appendFile(file(0),chunk);
            return {...frame(1,0),overview:overview(1),hasData:true};
          }
          case 3:switchAt=now();return {...frame(2,1),overview:overview(2)};
          case 4:return {...frame(3,2),overview:overview(3)};
          case 5:coldAt=now();return {...frame(4,1),overview:overview(4)};
          case 6:return {...frame(4,1),overview:overview(4),hasData:true};
          case 7:warmAt=now();return {...frame(4,1),overview:overview(5),hasData:true};
          case 8:return {...frame(4,1),overview:overview(5),hasData:true};
          case 9:
            assert.equal(delivered,2);
            if(mode==='memory') await absent(cache); else assert((await lstat(cache)).size>0);
            arm();
            return {...frame(4,1),overview:overview(6),hasData:true,sideIds:[id(0)]};
          case 10:case 11:
            if(step===10) clearAt=now();
            return {...frame(4,1),overview:overview(6),privacy:{ticket:1,action:'clear'}};
          case 12:return {...frame(4,1),overview:overview(6)};
          case 13:
            assert.equal(acked,2);
            await absent(cache);
            arm();
            return {...frame(4,1),overview:overview(7),hasData:true,sideIds:[id(0)]};
          case 14:
            revokeAt=now();
            await unlink(grant);
            await batch;
            batch=verify(undecided).then(()=>metric('revoked16',revokeAt));
            return {...frame(4,1),overview:overview(7)};
          case 15:return {...frame(4,1),generation:this.generation,overview:overview(7)};
          case 16:return {generation:this.generation,settings,action:'remove'};
          default:throw Error('Unexpected pulse');
        }
      },
      async waitForOverview(){
        // Resume on the real scan promise in watchPage. No idle polling delay.
        if((step===5 || step===6) && delivered===0 || (step===7 || step===8) && delivered===1)
          return new Promise(()=>{});
        if(step===9 || step===13) return Promise.all([gate.scan.promise,gate.side.promise]);
      },
      async update(thread,snapshot,options,epoch) {
        if(revokeAt) {if(snapshot) stale.primary++;return true;}
        if(step<=5) {
          const selected=[0,0,1,2,1][step-1];
          assert.equal(thread,id(selected));
          assert.equal(epoch,Math.max(1,step-1));
          assert.equal(snapshot.thread.total,1300*(selected?short:total+(step===2?4:0)));
          updates++;
          if(step===2) metric('appendThroughUpdate',incrementAt);
          if(step===5) metric('switchABA',switchAt);
        }
        return true;
      },
      async overview(ticket,data,epoch) {
        if(clearAt) {stale.overview++;return true;}
        assert.equal(epoch,4);
        assert.equal(ticket,4+delivered);
        assert.equal(data.files,files);
        assert.equal(data.limited,false);
        assert.equal(data.rows.reduce((s,r)=>s+r.total,0),(total+4+(files-1)*short)*1300);
        if(delivered++===0) metric('coldOverview',coldAt); else metric('warmOverview',warmAt);
        return true;
      },
      async updateSidebar(rows) {
        if(revokeAt && rows.length) stale.sidebar++;
        for(const row of rows) {
          assert.equal(row.model,'test-model');
          assert.equal(row.id,id(3));
          sideRows++;
        }
        return true;
      },
      async privacyReport(p,generation,ticket,result) {
        assert.equal(ticket,1);
        assert.equal(result,'cleared');
        if(!acked++) {metric('clearAck',clearAt);checkStopped();}
        return true;
      },
      async mount() {
        metric('revokeMount',revokeAt);
        checkStopped();
        assert.equal(this.config.privacy.reviewed,false);
        mounted++;
        this.generation++;
        return true;
      }
    });
    await batch;
    metric('workflow',begin);
    const time=process.cpuUsage(cpu);
    record(mode+'.cpu',(time.user+time.system)/1000);
    assert.equal(mounted,1);
    assert.equal(updates,5);
    assert(sideRows>0);
    assert.deepEqual((await readdir(rt)).filter(f=>f.startsWith('overview-cache')),[]);
  }
  // Two deterministic races outside the timed load. An update already in
  // progress is not counted as a new delivery after loss of authorization.
  async function race(duringUpdate) {
    let n=0,revoked=false;
    const revoke=async()=>{await writeFile(grant,'broken');revoked=true;};
    monitor={unchanged:async()=>{if(!duringUpdate && !revoked) await revoke();}};
    await run('memory',{
      phase:()=>n,
      async pulse() {
        if(++n>2 || revoked) return {generation:this.generation,action:'remove',settings};
        return {...frame(1,1),sideIds:[id(1)],hasData:false,
          overview:{ticket:n,scope:'thread',includeAgents:false,period:'all'}};
      },
      async waitForOverview(){},
      async update(thread,snapshot) {
        assert(snapshot.thread.total>0);
        if(revoked) stale.primary++;
        else if(duringUpdate) await revoke();
        return true;
      },
      async updateSidebar(rows){if(revoked && rows.length) stale.sidebar++;return true;},
      async overview(ticket,data){if(revoked && data?.rows.length) stale.overview++;return true;}
    });
    assert(revoked);
    await unlink(grant);
  }
  try {
    const fingerprint=createHash('sha256');
    let prefix,bytes=0;
    for(let i=0;i<files;i++) {
      const raw=line(0,'session_meta',{id:id(i)})+rows(i,0,i?short:long);
      if(!i) prefix=raw;
      fingerprint.update(raw);
      bytes+=Buffer.byteLength(raw);
      await writeFile(file(i),raw,{flag:'wx'});
    }
    for(let i=0;i<runs;i++) {
      const total=long+i*4,chunk=rows(0,total,4);
      for(const mode of i%2?['7','memory']:['memory','7']) {
        await writeFile(file(0),prefix);
        await pressure(mode,total,chunk);
      }
      prefix+=chunk;
      fingerprint.update(chunk);
      bytes+=Buffer.byteLength(chunk);
      await race(true);
      await race(false);
    }
    const sha256=fingerprint.digest('hex');
    assert.equal(sha256,'3349ca55d79f379b53dbe486617f5bfcc757c16c8a376c74b306bb924a9cc7de');
    return {files,responses:long+runs*4+short*(files-1),bytes,sha256};
  } finally {
    Tail.prototype.refresh=refresh;
    OverviewCache.prototype.replace=replace;
  }
}
try {
  const set=await exercise();
  console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,
    baseline:!!args.length,runs,fanout,set,results:results(),observed,stale,nodeMaxRSSMiB:round(process.resourceUsage().maxRSS/1024)},null,2));
  if(!args.length) assert.deepEqual(stale,{primary:0,overview:0,sidebar:0,cache:0});
} finally {
  const location=await realpath(lab);
  if(location===resolve(lab) && dirname(location)===temp && /^dexgraft-load-[a-zA-Z0-9]{6}$/.test(basename(location))
    && !(await lstat(lab)).isSymbolicLink()) await rm(lab,{recursive:true,maxRetries:6,retryDelay:300});
}
