import test from 'node:test';
import assert from 'node:assert/strict';
import {appendFile,link,mkdir,mkdtemp,rmdir,symlink,truncate,unlink,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import fs from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {scanQuota,clearQuotaHistoryCache} from '../src/quota-history.mjs';

const hour=3600000,week=168*hour,now=Date.parse('2026-05-08T12:12:00.000Z');
const end=now+hour, iso=t=>new Date(t).toISOString();
const id=n=>'00000000-0123-4567-abcd-'+String(n).padStart(12,'0');
const window=(name='primary',minutes=10080,reset=end)=>({name,minutes,resetsAt:iso(reset)});
const group=(windows=[window()],plan='pro')=>({id:'codex',plan,at:iso(now),windows});
const row=(type,payload,at=now)=>JSON.stringify({type,timestamp:iso(at),payload})+'\n';
const header=(n,extra={})=>row('session_meta',{id:id(n),cwd:'PRIVATE',instructions:'PRIVATE',...extra});
const slot=(used_percent,window_minutes=10080,reset=end)=>({used_percent,window_minutes,resets_at:reset/1000});
const rate=(at,pct,extra={},scope={})=>row('event_msg',{type:'token_count',...scope,info:null,
  rate_limits:{limit_id:'codex',plan_type:'pro',primary:slot(pct),...extra}},at);
const point=(at,remainingPct)=>({at:iso(at),remainingPct});
async function fixture(t) {
  const root=await mkdtemp(join(tmpdir(),'pt-quota-')), directory=join(root,'sessions');
  const remove=[()=>rmdir(root)], dirs=new Set();
  t.after(async()=>{for (const fn of remove.reverse()) await fn();});
  async function folder(...parts) {
    let path=root;
    for (const p of parts) {
      path=join(path,p);
      if (dirs.has(path)) continue;
      await mkdir(path); dirs.add(path);
      const created=path;
      remove.push(()=>rmdir(created));
    }
    return path;
  }
  await folder('sessions');
  async function log(n,data,partition='2026-05-08',segment) {
    const dir=partition==='archive'?await folder('archived_sessions'):await folder('sessions',...partition.split('-'));
    const path=join(dir,segment?'rollout-2026-05-08T11-00-00-'+id(n)+'_'+id(segment)+'.jsonl':
      'rollout-'+partition+'-'+id(n)+'.jsonl');
    await writeFile(path,data,{flag:'wx'});
    remove.push(()=>unlink(path));
    return path;
  }
  const read=(windows=[group()],extra={})=>scanQuota({directory,now,windows,...extra});
  return {root,directory,folder,remove,log,read};
}

test('quota: merge dated and archived reports by exact window and timestamp, without leaking log fields',async t=>{
  const f=await fixture(t);
  await f.log(1,header(1)+rate(now,25)+rate(now-hour,15)+rate(now-hour,15)+
    row('response_item',{type:'message',data:rate(now,88),content:[{text:'PRIVATE'}]})+
    rate(now-10,90,{plan_type:'plus'})+rate(now-20,91,{limit_id:'other'})+
    rate(now-30,92,{primary:slot(92,10080,end+2000)})+rate(now-40,93,{primary:slot(93,300)})+
    rate(now-42,93,{primary:slot(-1)})+rate(now+1,94)+rate(end-week-1,99));
  await f.log(2,header(2)+rate(now-2*hour,10),'2024-02-29');
  await f.log(3,header(3)+rate(end-week,0)+rate(now-hour,15),'archive');
  const result=await f.read();
  assert.deepEqual(result,{files:3,limited:false,series:[{id:'codex',plan:'pro',...window(),previous:[],
    points:[point(end-week,100),point(now-2*hour,90),point(now-hour,85),point(now,75)]}]});
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|0123-4567|jsonl|rollout|thread|cwd|token_count/);
});

test('quota: UTC day buffer and reordered headers preserve only matched observations',async t=>{
  const f=await fixture(t);
  const reorder=text=>text.trim().split('\n').map(line=>{
    const {type,timestamp,payload}=JSON.parse(line);
    return JSON.stringify({payload,other:{type:'PRIVATE',body:'PRIVATE'.repeat(120)},timestamp,type})+'\n';
  }).join('');
  await f.log(1,reorder(header(1)+rate(now,12)+rate(now+1,13)),'2026-05-09');
  await f.log(2,header(2)+rate(now-hour,22),'2026-05-10');
  const result=await f.read();
  assert.deepEqual([result.files,result.limited,result.series[0].points],[1,false,[point(now,88)]]);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
});

test('quota: bounded weekly history keeps real resets even for a partial day and never combines adjacent periods',async t=>{
  const f=await fixture(t),boundary=end-week,short=boundary-8*hour;
  const sample=(reset,at,p)=>rate(at,p,{primary:slot(p,10080,reset)});
  await f.log(1,header(1)+sample(boundary,short+hour,15)+sample(boundary,boundary-hour,46)+
    sample(short,short-hour,88)+sample(short,short,94)+sample(end,now,22)+
    sample(end-2*hour,now-3*hour,99)+sample(end-3*week-hour,end-3*week-2*hour,10));
  const {series:[current]}=await f.read();
  assert.deepEqual(current.points,[point(now,78)]);
  assert.deepEqual(current.previous,[
    {resetsAt:iso(boundary),points:[point(short+hour,85),point(boundary-hour,54)]},
    {resetsAt:iso(short),points:[point(short-hour,12)]}
  ]);
});

test('quota: allow at most three prior weekly periods and a unique moved slot',async t=>{
  const f=await fixture(t);
  let text=header(1);
  for (let n=0;n<=4;n++) {
    const reset=end-n*week;
    text+=rate(reset-hour,10,{primary:null,secondary:slot(10+n,10080,reset)})+
      rate(reset-1,98,{primary:slot(98,10080,reset-1000)})+
      rate(reset,88,{primary:slot(88,10080,reset)})+
      rate(reset-week-1,77,{primary:slot(77,10080,reset)});
  }
  text+=rate(now-1,35,{secondary:slot(60)})+rate(now-2,10,{primary:null,other:slot(70),secondary:slot(51)})+
    rate(now-3,10,{primary:slot(12,300)})+rate(now-5*hour,10,{primary:slot(9,300,end-5*hour)});
  await f.log(1,text);
  const result=await f.read([group([window(),window('secondary',300)])]);
  assert.deepEqual(result.series[0].points,[point(now-1,65),point(now,90)]);
  assert.deepEqual(result.series[0].previous,[1,2,3].map(n=>({
    resetsAt:iso(end-n*week),points:[point(now-n*week,90-n)]})));
  assert.deepEqual(result.series[1].points,[point(now-3,88)]);
  assert.deepEqual(result.series[1].previous,[]);
  const dual=await f.read([group([window(),window('secondary')])]);
  assert.deepEqual(dual.series[0].points,[point(now-1,65)]);
  assert.deepEqual(dual.series[1].points,[point(now-2,49),point(now-1,40),point(now,90)]);
});

test('quota: a missing plan is not a wildcard, unknown IDs and expired or incomplete windows cannot be joined',async t=>{
  const f=await fixture(t);
  await f.log(1,header(1)+rate(now-1,10,{plan_type:null})+rate(now,12,{plan_type:undefined})+
    rate(now-2,9)+rate(now-3,8,{plan_type:'other'})+rate(now-4,7,{limit_id:null,plan_type:null}));
  const q=await f.read([group([window()],null)]);
  assert.deepEqual(q.series[0].points,[point(now-1,90),point(now,88)]);
  assert.equal(q.series[0].plan,null);
  assert.deepEqual(await f.read([{...group(),id:null},{...group(),id:'user-private'},group([window('primary',10080,now),
    window('primary',0),{name:'secondary',minutes:300,resetsAt:null}])]),{files:0,limited:false,series:[]});
});

test('quota: skip child, foreign and inherited history, reject conflicting percentages at one instant',async t=>{
  const f=await fixture(t);
  await f.log(1,header(1)+rate(now-500,4)+rate(now-400,8,{}, {thread_id:id(3)})+rate(now-300,8));
  await f.log(2,header(2,{forked_from_id:id(1)})+header(1)+rate(now-200,98)+
    row('token_usage_record',{thread_id:id(2),turn_id:'turn',response_id:'response'})+
    rate(now-300,7)+rate(now,10));
  await f.log(3,header(3,{source:{subagent:{thread_spawn:{parent_thread_id:id(1)}}}})+rate(now-100,99));
  await f.log(4,header(4)+rate(now-300,8));
  const q=await f.read();
  assert.deepEqual([q.files,q.limited],[3,true]);
  assert.deepEqual(q.series[0].points,[point(now-500,96),point(now,90)]);
});

test('quota: cache rechecks signatures, handles split records and invalidates on file edits and cycles',async t=>{
  const f=await fixture(t);
  const first=header(1)+row('response_item',{type:'message',content:[{text:'多'.repeat(87340)}]})+rate(now-1,4);
  const path=await f.log(1,first+rate(now,22).trimEnd());
  const before=await f.read();
  assert.deepEqual(before.series[0].points,[point(now-1,96)]);
  assert(before.limited);
  assert.deepEqual(await f.read(),before);
  await appendFile(path,'\n');
  const after=await f.read();
  assert.deepEqual(after.series[0].points,[point(now-1,96),point(now,78)]);
  assert(!after.limited);
  assert.deepEqual(await f.read(),after);
  assert.deepEqual((await f.read([group([window('primary',10080,end+1000)])])).series[0].points,after.series[0].points);
  assert.deepEqual((await f.read([group([window('primary',10080,end+2000)])])).series[0].points,[]);
  await writeFile(path,header(1)+rate(now,44));
  assert.deepEqual((await f.read()).series[0].points,[point(now,56)]);
  await writeFile(path,header(1)+rate(now,55));
  assert.deepEqual((await f.read()).series[0].points,[point(now,45)]);
  await f.log(1,header(1)+rate(now,44),'archive');
  assert.deepEqual((await f.read()).series[0].points,[]);
});

test('quota: an oversized message cannot hide later reports; dense observations preserve endpoints and hourly coverage',async t=>{
  const f=await fixture(t);
  let data=header(1)+row('response_item',{type:'message',content:[{text:'x'.repeat(1300000)}]});
  for (let i=0;i<=1000;i++) data+=rate(now-(1000-i)*9*60000,i/10);
  await f.log(1,data);
  const q=await f.read(), a=q.series[0].points;
  assert(q.limited && a.length===320);
  assert.deepEqual(a[0],point(now-150*hour,100));
  assert.deepEqual(a.at(-1),point(now,0));
  assert(a.every((p,i)=>!i || p.at>a[i-1].at));
  assert.equal(new Set(a.map(p=>p.at.slice(0,13))).size,151);
  const days=new Map();
  for(let i=0;i<=1000;i++) {
    const at=now-(1000-i)*9*60000,day=new Date(at).toDateString();
    if(!days.has(day)) days.set(day,[]);
    days.get(day).push(iso(at));
  }
  for(const [day,times] of days) {
    const selected=a.filter(p=>new Date(p.at).toDateString()===day);
    assert.deepEqual([selected[0].at,selected.at(-1).at],[times[0],times.at(-1)]);
  }
  assert.deepEqual(a.slice(-12).map(p=>p.at),Array.from({length:12},(_,i)=>iso(now-(11-i)*9*60000)));
});

test('quota: repeated levels at distinct times remain available to the recent and daily tabs',async t=>{
  const f=await fixture(t);
  const times=Array.from({length:20},(_,i)=>now-(19-i)*60000);
  await f.log(1,header(1)+times.map(at=>rate(at,7)).join(''));
  const q=await f.read();
  assert.deepEqual(q.series[0].points,times.map(at=>point(at,93)));
  assert(!q.limited);
});

test('quota: reject redirects, hard links, header mismatches and oversize files without returning private paths',async t=>{
  const f=await fixture(t);
  for (const directory of [undefined,f.root,'sessions',f.directory+'/../sessions','//host/share/sessions'])
    await assert.rejects(f.read(undefined,{directory}),/INVALID_QUOTA_DIRECTORY/);
  const path=await f.log(1,header(1)+rate(now,50));
  const hard=join(f.root,'linked');
  await link(path,hard);
  f.remove.push(()=>unlink(hard));
  await f.log(2,header(3)+rate(now,55));
  const huge=await f.log(3,header(3)+rate(now,88));
  await truncate(huge,64*1024*1024+1);
  await f.log(4,header(4)+rate(now,23));
  const linkPath=join(f.root,'archived_sessions');
  await symlink(await f.folder('sessions','2026','05','08'),linkPath,'junction');
  f.remove.push(()=>unlink(linkPath));
  const q=await f.read();
  assert.deepEqual([q.files,q.limited,q.series[0].points],[1,true,[point(now,77)]]);
});

test('quota: cancellation propagates before and during filesystem work',async t=>{
  const f=await fixture(t);
  await f.log(1,header(1)+rate(now,5));
  const ctrl=new AbortController();
  const pending=f.read(undefined,{signal:ctrl.signal});
  setImmediate(()=>ctrl.abort());
  await assert.rejects(pending,{name:'AbortError'});
  await assert.rejects(f.read(undefined,{signal:ctrl.signal}),{name:'AbortError'});
  assert.deepEqual((await f.read()).series[0].points,[point(now,95)]);
});

test('quota: bounded overlapping reads isolate split lines, errors and cancellation',async t=>{
  const f=await fixture(t),paths=new Set(),controller=new AbortController();
  const padding=row('response_item',{type:'message',text:'合'.repeat(87300)});
  for (let n=1;n<=9;n++)
    paths.add(await f.log(n,header(n===3?30:n)+padding+rate(now-n,n)));
  const expected=[9,8,7,6,5,4,2,1].map(n=>point(now-n,100-n));
  const original=fs.open;
  let active=0,peak=0,reads=0,cancel=false;
  const hook=t.mock.method(fs,'open',async(file,...args)=>{
    if (!paths.has(file)) return original(file,...args);
    peak=Math.max(peak,++active);
    reads++;
    try {
      if (cancel && active===2) controller.abort();
      return await original(file,...args);
    } finally {active--;}
  });
  syncBuiltinESMExports();
  try {
    const first=await f.read();
    assert(peak>1 && peak<=4);
    assert.equal(first.files,8);
    assert(first.limited);
    assert.deepEqual(first.series[0].points,expected);
    assert.deepEqual(await f.read(),first);
    assert.equal(reads,10,'only the failed identity is retried');
    clearQuotaHistoryCache();
    cancel=true;
    await assert.rejects(f.read(undefined,{signal:controller.signal}),{name:'AbortError'});
    assert.equal(active,0);
    const before=reads;
    cancel=false;
    assert.deepEqual(await f.read(),first);
    assert.equal(reads-before,9,'an aborted batch cannot publish partial hits');
  } finally {hook.mock.restore();syncBuiltinESMExports();clearQuotaHistoryCache();}
});

test('quota: clear invalidates cached observations and an in-flight scan cannot refill them',async t=>{
  const f=await fixture(t), path=await f.log(1,header(1)+rate(now,20));
  const original=fs.open;
  let reads=0;
  const hook=t.mock.method(fs,'open',async(file,...args)=>{
    if(file===path && ++reads===2) clearQuotaHistoryCache();
    return original(file,...args);
  });
  syncBuiltinESMExports();
  try {
    const first=await f.read();
    assert.deepEqual(first.series[0].points,[point(now,80)]);
    assert.deepEqual(await f.read(),first);
    assert.equal(reads,1);
    clearQuotaHistoryCache();
    assert.deepEqual(await f.read(),first);
    assert.equal(reads,2);
    assert.deepEqual(await f.read(),first);
    assert.equal(reads,3);
  } finally {hook.mock.restore();syncBuiltinESMExports();clearQuotaHistoryCache();}
});

test('weekly overview borrows only active, scoped reports and preserves competing boundaries',async t=>{
  const {scanWeekly,WeeklyFallback}=await import('../src/quota-history.mjs');
  const {currentOverview}=await import('../src/overview.mjs');
  const f=await fixture(t), scope={account_scoped:true,creator_account_id:id(99),creator_user_id:'private-user',model_provider:'openai'};
  const read=()=>scanWeekly({directory:f.directory,now,id:id(1)});
  const other=rate(now,9,{primary:slot(9,10080,end+hour)});
  await f.log(1,header(1,scope));
  await f.log(2,header(2,{...scope,creator_account_id:id(98)})+other);
  await f.log(3,header(3,{...scope,creator_user_id:'another'})+other);
  await f.log(4,header(4,{...scope,account_scoped:false})+other);
  await f.log(5,header(5,{...scope,source:{subagent:{}}})+other);
  await f.log(6,header(6,{...scope,forked_from_id:id(8)})+other);
  await f.log(7,header(7,scope)+rate(now+1,5)+rate(now-hour,5,{primary:slot(5,10080,now)}));
  assert.deepEqual(await read(),[]);
  await f.log(8,header(8,scope)+rate(now-3000,5,{primary:slot(5,10080,end+2000)})+rate(now,10),'archive');
  const expected=[{windows:[{minutes:10080,resetsAt:iso(end)}]}];
  assert.deepEqual(await read(),expected);
  const fallback=new WeeklyFallback();
  const step=(key,windows=[])=>fallback.step(key,id(1),windows,f.directory,now);
  assert.deepEqual(step(false),[]);
  assert.equal(fallback.job,null);
  step('bound');
  await fallback.job.pending;
  assert.deepEqual(step('bound'),expected);
  const live=[group()];
  assert.equal(step('bound',live),live);
  assert.equal(fallback.job,null);
  step('again');
  const job=fallback.job;
  step(false);
  await job.pending;
  assert(job.stop.signal.aborted);
  assert.equal(fallback.job,null);
  await f.log(9,header(9,scope)+other);
  const report=currentOverview({responses:[]},now,0,{period:'cycle'},await read());
  assert(report.unavailable && report.cycleConflict);
  assert.deepEqual(await scanWeekly({directory:f.directory,id:id(4),now}),[]);
});

const scoped={account_scoped:true,creator_account_id:id(99),creator_user_id:'private-user',model_provider:'openai'};
test('weekly fallback verifies all parts of each main thread before joining reports across stores',async t=>{
  const {scanWeekly,WeeklyFallback}=await import('../src/quota-history.mjs');
  const {currentOverview}=await import('../src/overview.mjs');
  const f=await fixture(t);
  const read=()=>scanWeekly({directory:f.directory,now,id:id(1)});
  const expected=[{windows:[{minutes:10080,resetsAt:iso(end)}]}];
  await f.log(1,header(1,scoped));
  await f.log(2,header(2,scoped)+rate(now,10));
  assert.deepEqual(await read(),expected);
  const anchor=await f.log(1,header(1,scoped),'archive',11);
  const candidate=await f.log(2,header(2,scoped)+rate(now-hour,5),'archive',12);
  assert.deepEqual(await read(),expected);
  for(const [path,n] of [[anchor,1],[candidate,2]]) {
    for(const invalid of [header(3,scoped),header(n),header(n,{...scoped,creator_user_id:'other'}),
      header(n,{...scoped,creator_account_id:id(97)}),header(n,{...scoped,source:{subagent:{}}}),
      header(n,{...scoped,account_scoped:false}),header(n,{...scoped,model_provider:'other'}),header(n,{...scoped,parent_thread_id:id(8)}),
      header(n,scoped)+header(n,scoped)]) {
      await writeFile(path,invalid);
      assert.deepEqual(await read(),[]);
    }
    await writeFile(path,header(n,scoped));
    assert.deepEqual(await read(),expected);
  }
  await appendFile(candidate,rate(now,9,{primary:slot(9,10080,end+hour)}));
  const report=currentOverview({responses:[]},now,0,{period:'cycle'},await read());
  assert(report.unavailable && report.cycleConflict);
  const fallback=new WeeklyFallback(), live=[group()];
  assert.equal(fallback.step('grant',id(1),live,f.directory,now),live);
  assert.equal(fallback.job,null);
  assert.deepEqual(fallback.step(false,id(1),[],f.directory,now),[]);
  assert.equal(fallback.job,null);
});

test('weekly fallback skips stale unrelated files and rechecks the full anchor after a concurrent append',async t=>{
  const {scanWeekly}=await import('../src/quota-history.mjs');
  const f=await fixture(t);
  const read=()=>scanWeekly({directory:f.directory,now,id:id(1)});
  await f.log(1,header(1,scoped));
  const part=await f.log(1,header(1,scoped),'archive',15);
  const candidate=await f.log(2,header(2,scoped)+rate(now,10));
  const stale=await f.log(3,header(3,scoped)+rate(now,20),'2024-04-01');
  await fs.utimes(stale,new Date(now-week-10000),new Date(now-week-10000));
  const original=fs.open,seen=[];
  let append=false;
  const hook=t.mock.method(fs,'open',async(file,...args)=>{
    seen.push(file);
    if(append && file===candidate)await appendFile(part,rate(now,20));
    return original(file,...args);
  });
  syncBuiltinESMExports();
  try {
    assert.deepEqual(await read(),[{windows:[{minutes:10080,resetsAt:iso(end)}]}]);
    assert(!seen.includes(stale));
    append=true;
    assert.deepEqual(await read(),[]);
    assert(!seen.includes(stale));
  } finally {hook.mock.restore();syncBuiltinESMExports();}
});

test('a duplicated segment invalidates its thread even with an otherwise eligible main file',async t=>{
  const {scanWeekly}=await import('../src/quota-history.mjs');
  for(const n of [1,2]){
    const f=await fixture(t), read=()=>scanWeekly({directory:f.directory,now,id:id(1)});
    await f.log(1,header(1,scoped));
    await f.log(2,header(2,scoped)+rate(now,10));
    await f.log(n,header(n,scoped),'archive',11);
    await f.log(n,header(n,scoped),undefined,11);
    assert.deepEqual(await read(),[]);
  }
});
