import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readdir,rm,readFile,link,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {zstdCompressSync} from 'node:zlib';
import {periods,scanCycles} from '../src/quota-cycles.mjs';
import {readNotes,saveNote} from '../src/quota-notes.mjs';
import {ReviewReader} from '../src/quota-reader.mjs';
import {IsolatedWidget} from '../src/bridge.mjs';

const hour=3600000,week=168*hour,start=Date.UTC(2025,2,1),now=start+week+5*hour;
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const observation=(h,b,p,plan='plus',short=null)=>({at:start+h*hour,reset:start+b*hour+week,plan,used:p,short});
const resolve=(rows,batches=[])=>periods(rows,now,batches);
const base=[observation(0,0,0),observation(1,0,15),observation(4,4,0),observation(4.1,4,98),
  observation(4.2,4.2,0),observation(4.3,4.2,9)];

test('two early resets within hours supersede old schedules, without inferring a spent card',()=>{
  const {cycles}=resolve([...base].reverse());
  assert.equal(cycles.length,3);
  assert.deepEqual(cycles.map(c=>c.cause),['unknown','early','cardCandidate']);
  assert.equal(cycles[0].end,cycles[1].start);
  assert.equal(cycles[1].end,cycles[2].start);
  assert.equal(cycles[1].end-cycles[1].start,12*60000);
  assert.equal(cycles[2].end,cycles[2].reset);
  assert.equal(periods(base,start+6*hour).cycles[2].end,start+6*hour+1);
  assert.equal(resolve(base,[{at:start+4*hour,type:'officialMatch',plans:['pro']}]).cycles[1].cause,'early');
  const batch=resolve(base.slice(0,4),[{at:start+4*hour,type:'tiboMatch'}]);
  assert.equal(batch.cycles[1].cause,'tiboMatch');
  assert.equal(resolve(base,[{at:start+4*hour,type:'tiboMatch'}]).cycles[1].cause,'early');
  const quick=resolve([observation(0,0,0),observation(.02,0,4),observation(.04,.04,0),observation(.05,.04,1)]);
  assert.equal(quick.cycles.length,2);
  assert.equal(resolve([observation(0,0,21,'plus',92),observation(.5,.5,0,'plus',0)]).cycles[1].cause,'cardCandidate');
});

test('schedule, plan change, five-hour-only reset, missing and conflicting observations',()=>{
  const {cycles}=resolve([observation(0,0,0,'plus',90),observation(3,0,0,'plus',0),
    observation(167,0,98),observation(168,168,0),observation(169,169,0,'pro')]);
  assert.deepEqual(cycles.map(c=>c.cause),['unknown','scheduled','plan']);
  const sparse=resolve([observation(12,0,42),observation(13,0,43)]);
  assert(sparse.cycles[0].sparse);
  const race=resolve([observation(0,0,0),observation(1,.001,70),observation(1.1,1.1,0),
    observation(1.2,0,70),observation(1.3,0,71),observation(1.3,0,72)]);
  assert.equal(race.cycles.length,1);
  assert(race.conflict);
  assert.equal(race.cycles[0].points.length,3);
  assert.equal(resolve([observation(0,0,0),observation(6,1,2)]).cycles.length,1);
});

const book={threshold:1000,date:'2025-03-01',fx:7,rates:{alpha:{short:{input:1,output:2,cached:.1,write:1}}}};
const row=(type,payload,at=start)=>JSON.stringify({type,payload,timestamp:new Date(at).toISOString()})+'\n';
const head=(n,extra={})=>row('session_meta',{id:id(n),account_scoped:true,creator_account_id:id(96),
  creator_user_id:'PRIVATE',model_provider:'openai',cwd:'D:\\Deep\\Project',...extra});
const sample=(t,reset,pct,other={})=>row('event_msg',{type:'token_count',rate_limits:{
  limit_id:'codex',plan_type:'plus',secondary:{window_minutes:10080,resets_at:reset/1000,used_percent:pct},...other}},t);
function response(n,k,t){
  const u={input_tokens:90,output_tokens:10,total_tokens:100,cached_input_tokens:60,reasoning_output_tokens:3};
  return row('turn_context',{turn_id:k,thread_id:id(n),model:'alpha',effort:'high'},t)+
    row('token_usage_record',{thread_id:id(n),turn_id:k,response_id:'private-'+k,model:'alpha',
      usage:u,turn_token_usage:u,thread_token_usage:u},t);
}
async function fixture(t){
  const root=await mkdtemp(join(await realpath(tmpdir()),'dg-review-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const dir=join(root,'sessions'),day=join(dir,'2025','03','01'),archive=join(root,'archived_sessions');
  await mkdir(day,{recursive:true});await mkdir(archive);
  const file=(n,text,z=false,segment='')=>writeFile(join(z?archive:day,
    'rollout-2025-03-01T12-00-00-'+id(n)+(segment?'_'+segment:'')+'.jsonl'+(z?'.zst':'')),
    z?zstdCompressSync(text):text);
  const scan=(opts={})=>scanCycles({id:id(1),directory:dir,now:start+20*hour,book,includeAgents:true,...opts});
  return {root,dir,file,scan};
}
test('real scanner joins only explicit scope, includes verified compressed children and splits a chat at the reset',async t=>{
  const f=await fixture(t),b=start+4*hour;
  await f.file(1,head(1)+sample(start,start+week,0)+response(1,'before',b-10000)+
    sample(b-9000,start+week,97)+response(1,'at',b)+sample(b,b+week,0)+
    response(1,'after',b+2000)+sample(b+3000,b+week,51)+sample(b+hour,b+week,80));
  await f.file(2,head(2,{source:{subagent:{thread_spawn:{parent_thread_id:id(1)}}}})+
    sample(b+1,b+hour+week,3)+response(2,'nested',b+1000),true);
  const foreign=[{creator_account_id:id(88)},{creator_user_id:'other'},{account_scoped:false},{model_provider:'other'}];
  for(const [i,x] of foreign.entries())
    await f.file(i+3,head(i+3,x)+sample(b+1,b+1,0)+response(i+3,'other',b+1000));
  await f.file(7,head(7,{creator_user_id:'other',source:{subagent:{thread_spawn:{parent_thread_id:id(1)}}}})+response(7,'misbound',b+2000));
  const {list,info}=await f.scan();
  assert.equal(info.excluded,5);
  assert.equal(list.length,2);
  const [fresh,old]=list;
  assert.equal(fresh.summary.cause,'cardCandidate');
  assert.equal(fresh.summary.start,b);
  assert.equal(old.summary.end,b);
  assert.deepEqual([fresh.stats.all.total,old.stats.all.total,fresh.stats.all.child,fresh.stats.all.chats],[300,100,100,1]);
  assert.equal(fresh.stats.all.usd,.000168);
  assert.equal(fresh.stats.p50.total,300);
  assert.equal(fresh.stats.h12.used,null);
  assert.equal(fresh.stats.all.reasoning,9);
  assert.equal(fresh.detail.projects[0].name,'#1 Project');
  assert.equal(fresh.detail.threads[0].project,'#1 Project');
  assert.equal(fresh.detail.threads[0].first,b);
  assert.equal(fresh.detail.threads[0].last,b+2000);
  assert.doesNotMatch(JSON.stringify({list,info}),/PRIVATE|00000000-|Deep|private-|creator_user/);
  assert.equal((await f.scan({includeAgents:false})).list[0].stats.all.total,200);
  await assert.rejects(f.scan({id:id(2)}),/REVIEW_SCOPE/);
  await assert.rejects(f.scan({id:id(5)}),/REVIEW_SCOPE/);
  await assert.rejects(f.scan({signal:AbortSignal.abort()}),/aborted/);
});
test('verified repeated headers retain both sides of rotations and descendants, never a changed scope',async t=>{
  const f=await fixture(t);
  const first=head(1)+sample(start,start+week,0)+response(1,'before',start+1000);
  await f.file(1,first,false,id(40));
  const rotate=extra=>f.file(1,head(1)+head(1,extra)+response(1,'before',start+1000)+
    response(1,'after',start+2000)+sample(start+hour,start+week,10),true,id(41));
  await rotate({});
  await f.file(2,head(2,{source:{subagent:{thread_spawn:{parent_thread_id:id(1)}}}})+response(2,'child',start+3000));
  const {list}=await f.scan();
  assert.equal(list.length,1);
  assert.deepEqual([list[0].stats.all.total,list[0].stats.all.child,list[0].stats.all.count],[300,100,3]);
  for (const change of [{creator_user_id:'another'},{creator_account_id:id(95)},{account_scoped:false},
      {model_provider:'other'},{parent_thread_id:id(3)}]){
    await rotate(change);
    await assert.rejects(f.scan(),/REVIEW_SCOPE/);
  }
});
test('segments must all be scoped; private scope does not enter ordinary cache or UI',async t=>{
  const f=await fixture(t);
  await f.file(1,head(1)+sample(start,start+week,0)+response(1,'x',start),false,id(40));
  await f.file(1,head(1,{creator_user_id:'other'})+response(1,'y',start+hour),true,id(41));
  await assert.rejects(f.scan(),/REVIEW_SCOPE/);
});
test('manual labels survive reload, reject bad input, changed files, cancellation and hard links',async t=>{
  const {root}=await fixture(t);
  const empty=await readNotes(root),key='a'.repeat(64),ok=async()=>true;
  assert.equal(empty.items.size,0);
  const first=await saveNote(root,empty,key,'card',ok);
  assert.equal((await readNotes(root)).items.get(key),'card');
  await assert.rejects(saveNote(root,empty,key,'other',ok));
  await assert.rejects(saveNote(root,first,key,'../../tmp',ok));
  await assert.rejects(saveNote(root,first,'arbitrary','other',ok));
  let n=0;
  await assert.rejects(saveNote(root,first,key,'other',async()=>++n===1));
  assert.equal((await readNotes(root)).items.get(key),'card');
  await saveNote(root,first,key,'auto',ok);
  assert.equal((await readNotes(root)).items.size,0);
  const file=join(root,'quota-labels.json');
  assert.doesNotMatch(await readFile(file,'utf8'),/card|aaaa/);
  await writeFile(file,'{"v":1,"items":[["sensitive","not-allowed"]]}');
  await assert.rejects(readNotes(root));
  await link(file,join(root,'alias'));
  await assert.rejects(readNotes(root));
});
test('review controller scans once per binding, rechecks gestures and refuses late work',async t=>{
  const f=await fixture(t),stop=new AbortController();
  await f.file(1,head(1)+sample(start,start+week,0)+sample(start+hour,start+week,80)+response(1,'one',start));
  let reads=0,permitted=true,live=true;
  const reader=new ReviewReader({directory:f.dir,runtime:f.root,signal:stop.signal,permit:async()=>permitted,
    scan:opts=>{reads++;return f.scan({signal:opts.signal});}});
  const widget={generation:4,reviewActive:async()=>live,quotaReport:async(t,r,e)=>{reports.push(r);return true;}};
  const reports=[],settings={enabled:true,localStats:true,quota:true,quotaHistory:true,includeAgents:true};
  const step=(seq,edit={},pulse={},prefs={})=>reader.step({active:true,mounted:true,panelOpen:true,composerMounted:true,
    generation:4,epoch:2,kind:'composer',id:id(1),quotaRequest:{ticket:1,review:{scan:1,seq,left:0,...edit}},...pulse},
    {...settings,...prefs},widget,book);
  await step(1,{},{},{quotaHistory:false});
  await step(1,{},{overviewHidden:true});
  await step(1,{},{generation:2});
  assert.equal(reads,0);
  await step(1);await step(1);await step(2,{mode:'p50'});
  assert.equal(reads,1);assert.equal(reports.length,2);
  assert.equal(reports[1].rows[0].match.total,100);
  await step(3,{set:'card'});
  assert.equal(reports.at(-1).rows[0].label,'card');
  assert.doesNotMatch(JSON.stringify(reports),/[a-f0-9]{64}|PRIVATE|00000000-/);
  live=false;await step(4,{set:'tibo'});
  assert.equal(reports.length,3);
  reader.clear();live=true;await step(5);
  assert.equal(reports.at(-1).rows[0].label,'card');
  assert.equal(reads,2);
  permitted=false;await step(6,{set:'tibo'});
  assert.equal(reports.length,4);
  stop.abort();assert.equal(reader.job,null);
  assert.deepEqual((await readdir(f.root)).sort(),['archived_sessions','quota-labels.json','sessions']);
});
test('bridge projects only bounded statistics and strips paths, raw ids and keys',async()=>{
  const calls=[],w=Object.create(IsolatedWidget.prototype);
  w.generation=2;w.evaluate=async s=>{calls.push(s);return true;};
  const bad='PRIVATE/user.json',r={kind:'review',generation:2,seq:1,scan:1,info:{date:bad},left:0,right:0,
    detail:{projects:[{name:'#2 '+bad}],series:[[1,100,bad]],threads:[{name:bad}]},
    rows:[{key:bad,plan:bad,cause:bad,label:bad,all:{total:123,prompt:bad}}]};
  assert(await w.quotaReport(1,r,3));assert.equal(calls.length,1);
  assert.match(calls[0],/"total":123/);assert.doesNotMatch(calls[0],/PRIVATE|user.json|prompt/);
  assert(!await w.quotaReport(1,{...r,generation:4},3));
  assert(!await w.quotaReport(1,{...r,rows:Array(129).fill(r.rows[0])},3));
});
