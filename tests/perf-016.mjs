// Standalone, local synthetic benchmark. Run in an isolated work/<copy> only.
// Each invocation uses the same data. No desktop launch, network or real logs.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cp,realpath,mkdtemp,lstat,mkdir,rm,writeFile,appendFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,basename,dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {defaults} from '../src/settings.mjs';
import {readPrivacy,savePrivacy,undecided} from '../src/privacy.mjs';
import {scanOverview,currentOverview} from '../src/overview.mjs';
import {OverviewCache} from '../src/overview-cache.mjs';
import {Tail,findRollout} from '../src/telemetry.mjs';

const root=await realpath(fileURLToPath(new URL('../',import.meta.url)));
assert.equal(basename(dirname(root)),'work','Use a disposable work/<copy> directory');
assert.equal(resolve(process.cwd()),root);
const temp=await realpath(tmpdir()), lab=await mkdtemp(join(temp,'dexgraft-perf-'));
const sessions=join(lab,'sessions'),day=join(sessions,'2025','06','01');
const rt=join(lab,'.runtime');
const runs=7, start=Date.UTC(2025,5,1), files=25, mainCount=1024, otherCount=128;
const policy={...undecided,reviewed:true,history:true};
const fingerprint=createHash('sha256');
const id=i=>'01111111-1111-4111-8111-'+String(i).padStart(12,'0');
const file=i=>join(day,'rollout-bench-'+id(i)+'.jsonl');
const line=(i,type,payload)=>JSON.stringify({timestamp:new Date(start+i*1000).toISOString(),type,payload})+'\n';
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
const samples=new Map();
const round=n=>+n.toFixed(3);
async function measure(key,action) {
  const cpu=process.cpuUsage(), begin=performance.now();
  const value=await action();
  const ms=performance.now()-begin, time=process.cpuUsage(cpu);
  if(!samples.has(key)) samples.set(key,[]);
  samples.get(key).push([ms,(time.user+time.system)/1000]);
  return value;
}
function summary() {
  return Object.fromEntries([...samples].map(([key,values])=>{
    const times=values.map(v=>v[0]).sort((a,b)=>a-b);
    return [key,{n:times.length,medianMs:round(times[Math.floor(times.length/2)]),
      minMs:round(times[0]),maxMs:round(times.at(-1)),cpuMsTotal:round(values.reduce((a,v)=>a+v[1],0))}];
  }));
}
async function benchmark() {
  await mkdir(day,{recursive:true});
  await mkdir(rt);
  await savePrivacy(rt,policy,undecided);
  let bytes=0;
  for(let i=0;i<files;i++) {
    const raw=line(0,'session_meta',{id:id(i)})+rows(i,0,i?otherCount:mainCount);
    bytes+=Buffer.byteLength(raw);
    fingerprint.update(raw);
    await writeFile(file(i),raw,{flag:'wx'});
  }
  // A copy isolates status writes and the policy file from the source checkout.
  await cp(join(root,'src'),join(lab,'src'),{recursive:true});
  const {watch}=await import(pathToFileURL(join(lab,'src','runner.mjs')).href);
  for(let i=0;i<runs;i++) {
    await measure('verify100',async()=>{
      for(let j=0;j<100;j++) assert.deepEqual(await readPrivacy(rt),policy);
    });
    let pulse=0,commits=0;
    await measure('switchABA',()=>watch({
      cdp:{open:true},config:{privacy:policy},generation:1,
      pulse:async()=>({generation:1,epoch:++pulse,id:id(pulse===2?2:1),transitions:pulse-1,kind:'composer',
        active:true,mounted:true,settings:defaults,action:pulse<=3?'':'remove'}),
      async update(thread,snapshot,settings,epoch) {
        assert.equal(epoch,pulse);
        assert.equal(thread,id(pulse===2?2:1));
        assert.equal(snapshot.thread.total,otherCount*1300);
        commits++;
        return true;
      },
      async waitForOverview(){}
    },{switches:0,reloads:0},sessions));
    assert.equal(commits,3);
  }
  let total=mainCount;
  for(let i=0;i<runs;i++) {
    const tail=await measure('longRead',async()=>{
      const t=new Tail(await findRollout(id(0),sessions),id(0),{localStats:true,speed:true,modelCache:true,compaction:true});
      const snapshot=await t.refresh();
      assert.equal(snapshot.thread.total,total*1300);
      return t;
    });
    const chunk=rows(0,total,4);
    fingerprint.update(chunk);
    bytes+=Buffer.byteLength(chunk);
    await appendFile(file(0),chunk);
    total+=4;
    const offset=tail.offset;
    const snapshot=await measure('increment4',()=>tail.refresh());
    assert.equal(tail.offset-offset,Buffer.byteLength(chunk));
    assert.equal(snapshot.thread.total,total*1300);
  }
  for(let i=0;i<runs;i++) {
    for(const retention of (i%2?['7','memory']:['memory','7'])) {
      const directory=join(lab,retention+i);
      await mkdir(directory);
      const options={retention};
      const cache=new OverviewCache(directory,options);
      const scan=async target=>{
        const data=await scanOverview({directory:sessions,cache:target});
        assert.equal(data.files,files);
        assert.equal(data.limited,false);
        const result=currentOverview(data,start+86400000,undefined,{period:'all'});
        assert.equal(result.rows.reduce((n,r)=>n+r.total,0),(total+otherCount*(files-1))*1300);
      };
      await measure(retention+'Cold',async()=>{assert.equal(await cache.load(),false);await scan(cache);});
      await measure(retention+'Warm',()=>scan(cache));
      await cache.close();
      if(retention==='7') {
        const fresh=new OverviewCache(directory,options);
        await measure('7Reopen',async()=>{assert(await fresh.load());await scan(fresh);});
        await fresh.close();
      } else await assert.rejects(lstat(cache.file),{code:'ENOENT'});
    }
  }
  return {files,responses:total+otherCount*(files-1),bytes,sha256:fingerprint.digest('hex')};
}
try {
  const args=process.argv.slice(2);
  assert(['','--mount'].includes(args.join(' ')));
  const set=args.length?await (await import('./perf-mount.mjs')).measureMount(lab,measure,runs):await benchmark();
  console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,set,
    results:summary(),nodeMaxRSSMiB:round(process.resourceUsage().maxRSS/1024)},null,2));
} finally {
  const location=await realpath(lab);
  if(location===resolve(lab) && dirname(location)===temp && /^dexgraft-perf-[a-zA-Z0-9]{6}$/.test(basename(location))
     && !(await lstat(lab)).isSymbolicLink()) await rm(lab,{recursive:true,maxRetries:6,retryDelay:300});
}
