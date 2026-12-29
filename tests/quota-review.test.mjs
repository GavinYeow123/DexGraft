import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {OverviewCache} from '../src/overview-cache.mjs';
import {scanOverview} from '../src/overview.mjs';
import assert from 'node:assert/strict';
import {cp,mkdtemp,mkdir,writeFile,readdir,rm,readFile,link,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {setTimeout as pause} from 'node:timers/promises';
import {optedIn,grantFixture} from './privacy-fixture.mjs';
import {defaults} from '../src/settings.mjs';
import {join} from 'node:path';
import {zstdCompressSync} from 'node:zlib';
import {owner} from '../src/quota-history.mjs';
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
test('request analysis rechecks the selected reset, user, workspace and every ancestor before building rows',async t=>{
  const f=await fixture(t),stop=new AbortController(),b=start+4*hour;
  await f.file(1,head(1)+sample(start,start+week,0)+response(1,'before',b-10000)+sample(b-9000,start+week,97)+
    response(1,'boundary',b)+sample(b,b+week,0)+response(1,'after',b+2000)+sample(b+3000,b+week,51));
  const child=n=>({source:{subagent:{thread_spawn:{parent_thread_id:id(n)}}}});
  await f.file(2,head(2,child(1))+response(2,'nested',b+1000),true);
  await f.file(3,head(3,{creator_account_id:id(98)})+response(3,'workspace',b+1000));
  await f.file(4,head(4,{...child(1),creator_user_id:'OTHER'})+response(4,'foreign',b+1000));
  await f.file(5,head(5,child(4))+response(5,'indirect',b+1000));
  await f.file(6,head(6,{account_scoped:false})+response(6,'unverified',b+1000));
  await f.file(7,head(7)+response(7,'fork',b+1000),false,id(40));
  await f.file(7,head(7,{creator_user_id:'other'})+response(7,'another',b+2000),true,id(41));
  const scope=owner(JSON.parse(head(1)).payload),reports=[];
  const reader=new ReviewReader({directory:f.dir,runtime:f.root,signal:stop.signal,permit:async()=>true,
    scan:opts=>scanCycles({...opts,now:start+20*hour})});
  const widget={generation:4,reviewActive:async()=>true,quotaReport:async(t,r)=>{reports.push(r);return true;}};
  const settings={enabled:true,localStats:true,quota:true,usage:true,quotaHistory:true,includeAgents:true};
  const p={generation:4,epoch:2,active:true,mounted:true,panelOpen:true,kind:'composer',id:id(1),composerMounted:true};
  const token={ticket:1,scan:2,seq:1,left:0};
  const step=tok=>reader.step({...p,quotaRequest:{ticket:tok.ticket,review:tok}},settings,widget,book,scope);
  const request=(cycle,prefs=settings)=>reader.requestScan({...p,requests:{query:{cycle}}},scope,stop.signal,prefs);
  await assert.rejects(request(token),/REVIEW_SCOPE/);
  await step(token);
  assert.equal(reports.at(-1).rows[0].all.total,300);
  assert.equal(reader.validCycle({...p,requestCycle:token},scope),true);
  assert.equal(reader.validCycle({...p,requestCycle:token},null),false);
  assert.equal(reader.validCycle({...p,requestCycle:token},'unknown'),false);
  for(const bad of [{ticket:2},{scan:3},{seq:2},{left:1},{left:'0'}])await assert.rejects(request({...token,...bad}),/REVIEW_SCOPE/);
  for(const bad of [{usage:false},{quotaHistory:false},{includeAgents:false}])await assert.rejects(request(token,{...settings,...bad}),/REVIEW_SCOPE/);
  const fresh=await request({...token,start:0,end:now});
  assert.equal(fresh.cycle.start,b);
  assert.deepEqual([fresh.cycle.initial,fresh.cycle.used],[0,51]);
  assert.equal(fresh.responses.length,3);
  assert.equal(fresh.responses.filter(r=>r.agent).length,1);
  assert(!fresh.legacyCount && !fresh.skipped);
  const old={...token,left:1,seq:2};
  await step(old);
  await assert.rejects(request(token),/REVIEW_SCOPE/);
  const prior=await request(old);
  assert.equal(prior.cycle.end,b);
  assert.equal(prior.responses.length,1);
  await f.file(1,head(1,{creator_user_id:'other'})+response(1,'replaced',b));
  await assert.rejects(request(old),/REVIEW_SCOPE/);
  stop.abort();
  assert(!reader.validCycle({...p,requestCycle:old},scope));
});

test('Home rechecks the CLI owner around cycle reads and never reauthorizes by window alone',async t=>{
  const f=await fixture(t),stop=new AbortController();
  await f.file(1,head(1)+sample(start,start+week,5)+response(1,'one',start+1000));
  const scope=owner(JSON.parse(head(1)).payload);
  let checks=0;
  const reader=new ReviewReader({directory:f.dir,runtime:f.root,signal:stop.signal,permit:async()=>true,
    identify:async()=>++checks<5?scope:'b'.repeat(64),scan:opts=>scanCycles({...opts,now:start+20*hour})});
  const widget={generation:1,reviewActive:async()=>true,quotaReport:async()=>true};
  const settings={enabled:true,localStats:true,usage:true,quota:true,quotaHistory:true};
  const p={generation:1,epoch:1,active:true,mounted:true,panelOpen:true,kind:'composer',id:null,
    sessionState:'waiting',activeComposerFound:true,composerMounted:true};
  const token={ticket:1,scan:2,seq:1,left:0};
  await reader.step({...p,quotaRequest:{home:true,ticket:1,review:token}},settings,widget,book);
  const query={...p,requests:{query:{cycle:token}}};
  assert.equal((await reader.requestScan(query,null,stop.signal,settings)).responses.length,1);
  assert.equal(checks,3);
  assert(reader.validCycle(query,null));
  await assert.rejects(reader.requestScan(query,null,stop.signal,settings),/REVIEW_SCOPE/);
  assert.equal(checks,5);
  assert(!reader.validCycle(query,null));
  assert.equal(reader.account,null);
  stop.abort();
});

test('live reader only opens an acknowledged review cycle, then drops its snapshot on invalidation',
  {timeout:15000},async t=>{
    const f=await fixture(t),src=join(f.root,'src'),rt=join(f.root,'.runtime');
    await mkdir(rt);
    await grantFixture(rt);
    await cp(new URL('../src/',import.meta.url),src,{recursive:true});
    const {watch}=await import(pathToFileURL(join(src,'runner.mjs')));
    await f.file(1,head(1)+sample(start,start+week,5)+response(1,'a',start+1000)+
      sample(start+hour,start+week,81)+response(1,'b',start+2*hour)+sample(start+2*hour,start+2*hour+week,1));
    await f.file(2,head(2,{creator_user_id:'other',cwd:'D:/Hidden/Foreign'})+response(2,'other',start+1000));
    const settings={...defaults,priceUpdates:false,usage:true,quota:true,quotaHistory:true,localStats:true};
    const token={ticket:1,scan:2,seq:1,left:1};
    let stage='review',pulses=0;
    const widget={config:{privacy:optedIn},cdp:{open:true},generation:1,
      pulse(){
        assert(++pulses<350,'cycle request stalled at '+stage);
        const p={generation:1,epoch:1,id:id(1),settings,transitions:0,kind:'composer',
          mounted:true,active:true,composerMounted:true,overviewHidden:false,panelOpen:true};
        if (stage==='done') return {...p,action:'remove'};
        if (stage==='review') return {...p,quotaRequest:{ticket:1,review:token,local:false,manual:0}};
        if (stage==='idle') {
          stage='expired';
          return {...p,requestCycle:token,requestView:1};
        }
        const cycle=stage==='expired'?{...token,left:0}:token;
        const query={cycle,period:'all',mode:'chat',size:12,page:0,sort:'total',desc:true};
        return {...p,requestCycle:cycle,requestView:1,requests:{scope:'device',ticket:stage==='read'?1:2,query}};
      },
      waitForOverview:()=>pause(5),async update(){return true;},async reviewActive(){return true;},
      async quotaReport(ticket,data){
        if (!data.progress) {
          assert.equal(data.rows[1].all.total,100);
          stage='read';
        }
        return true;
      },
      async requestReport(g,e,ticket,data){
        assert.doesNotMatch(JSON.stringify(data),/PRIVATE|Foreign|00000000-|creator_user/);
        if (stage==='read') {
          assert.equal(data.analysis.summary.total,100);
          assert.equal(data.analysis.cycle.end,start+2*hour);
          assert.equal(data.rows.length,1);
          stage='idle';
        } else {
          assert.equal(stage,'expired');
          assert(data.cycleExpired && !data.rows.length);
          stage='done';
        }
        return true;
      }};
    await watch(widget,{switches:0,reloads:0},f.dir);
    assert.equal(stage,'done');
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
test('same-time masks use actual cutoffs, including zero usage, independently of the requested comparison',async t=>{
  const f=await fixture(t),stop=new AbortController(),reports=[];
  t.after(()=>stop.abort());
  const at=h=>start+h*hour,reading=(h,base,pct)=>sample(at(h),at(base)+week,pct);
  await f.file(1,head(1)+
    reading(0,0,0)+reading(11.5,0,0)+response(1,'on',at(12))+
    sample(at(23.5)-1,start+week,35)+sample(at(24.5)+1,start+week,44)+
    response(1,'after',at(48)+1)+reading(48.5,0,53)+reading(54,0,79)+
    reading(55,55,0)+response(1,'second',at(56))+reading(66.5,55,9)+reading(67.25,55,11)+
    reading(78.75,55,44)+reading(79.25,55,45)+reading(101,55,56)+reading(109,55,81)+
    reading(110,110,9)+response(1,'sparse',at(111))+reading(122,110,18)+reading(134,110,23)+reading(158,110,27)+
    reading(160,160,0)+reading(172,160,4)+response(1,'late',at(173))+reading(184,160,12)+reading(208,160,16));
  let scans=0;
  const reader=new ReviewReader({directory:f.dir,runtime:f.root,signal:stop.signal,permit:async()=>true,
    scan:opts=>{scans++;return scanCycles({...opts,now:at(210)});}});
  const widget=Object.create(IsolatedWidget.prototype);
  widget.generation=2;widget.reviewActive=async()=>true;
  widget.evaluate=async expr=>{
    reports.push(JSON.parse('['+expr.split('?.quotaReport(')[1].slice(0,-1)+']')[1]);return true;
  };
  const step=async mode=>{
    await reader.step({active:true,mounted:true,panelOpen:true,composerMounted:true,
      generation:2,epoch:1,kind:'composer',id:id(1),quotaRequest:{ticket:1,
        review:{scan:1,seq:reports.length+1,left:3,right:2,mode}}},
      {enabled:true,localStats:true,quota:true,quotaHistory:true},widget,book);
    return reports.at(-1).rows;
  };
  const rows=await step('all');
  assert.deepEqual(rows.map(c=>c.timeMask),[6,0,3,5]);
  assert.equal(rows[3].timeMask & rows[2].timeMask,1);
  assert(rows.every(c=>c.match===null));
  const h12=await step('h12');
  assert.deepEqual(h12.map(c=>c.match?.used),[undefined,undefined,11,0]);
  assert.equal(h12[3].match.count,1);
  const h24=await step('h24');
  assert.equal(h24[2].match.used,44,'ties use the earlier observation');
  assert.equal(h24[3].match.used,null,'outside ±30 min keeps the usage but no quota reading');
  assert.equal(h24[3].match.count,1);
  const fixed=(await step('h48'))[3].match;
  assert.deepEqual([fixed.at,fixed.used,fixed.count],[at(48),53,1]);
  const quota=(await step('p50'))[3].match;
  assert.deepEqual([quota.at,quota.used,quota.count],[at(48.5),53,2]);
  assert.equal((await step('p10'))[3].match.at,at(23.5)-1);
  assert.equal((await step('p80'))[3].match,null);
  for (const report of reports) assert.deepEqual(report.rows.map(c=>c.timeMask),[6,0,3,5]);
  assert.equal(scans,1);
  assert.doesNotMatch(JSON.stringify(reports),/PRIVATE|00000000-|[a-f0-9]{64}|"stats"|"key"/);
});
test('bridge projects only bounded statistics and strips paths, raw ids and keys',async()=>{
  const calls=[],w=Object.create(IsolatedWidget.prototype);
  w.generation=2;w.evaluate=async s=>{calls.push(s);return true;};
  const bad='PRIVATE/user.json',r={kind:'review',generation:2,seq:1,scan:1,info:{date:bad},left:0,right:0,
    detail:{projects:[{name:'#2 '+bad}],series:[[1,100,bad]],threads:[{name:bad}]},
    rows:[{key:bad,plan:bad,cause:bad,label:bad,all:{total:123,prompt:bad}}]};
  assert(await w.quotaReport(1,r,3));assert.equal(calls.length,1);
  assert.match(calls[0],/"total":123/);assert.doesNotMatch(calls[0],/PRIVATE|user.json|prompt/);
  const progress={stage:'scan',done:7,total:11,reused:4,seconds:3,path:bad};
  assert(await w.quotaReport(1,{...r,progress},3));
  assert.match(calls[1],/"reused":4/);
  assert.doesNotMatch(calls[1],/PRIVATE|user.json|path|rows/);
  for (const edit of [{stage:bad},{done:12},{reused:8},{seconds:-1},{total:65537}])
    assert(!await w.quotaReport(1,{...r,progress:{...progress,...edit}},3));
  assert(!await w.quotaReport(1,{...r,generation:4},3));
  assert(!await w.quotaReport(1,{...r,rows:Array(129).fill(r.rows[0])},3));
  const masks=[0,1,2,3,4,5,6,7,-1,8,1.5,'1',bad,null,undefined];
  const rows=masks.map(timeMask=>({timeMask})).concat({timeMask:7,sparse:true});
  assert(await w.quotaReport(1,{...r,rows},3));
  const projected=JSON.parse('['+calls.at(-1).split('?.quotaReport(')[1].slice(0,-1)+']')[1];
  assert.deepEqual(projected.rows.map(c=>c.timeMask),[0,1,2,3,4,5,6,7,0,0,0,0,0,0,0,0]);
});

test('simultaneous weekly readings keep file order across cold, mixed and warm scans',async t=>{
  const {Tail}=await import('../src/telemetry.mjs');
  const f=await fixture(t),memo=new Map(),original=Tail.prototype.refresh;
  const write=(n,user='PRIVATE')=>f.file(n,head(n,{creator_user_id:user})+sample(start,start+week,5,
    {primary:{window_minutes:300,resets_at:(start+5*hour)/1000,used_percent:n}})+response(n,'r',start));
  await write(1);
  await write(2);
  await write(3,'foreign');
  const release=Promise.withResolvers();
  let cold=true;
  t.mock.method(Tail.prototype,'refresh',async function(...args) {
    if (cold && this.id===id(2)) await release.promise;
    try {return await original.apply(this,args);}
    finally {if (this.id===id(1)) release.resolve();}
  });
  const run=()=>f.scan({memo,now:start+hour});
  const first=await run();
  cold=false;
  assert.equal(first.windows[0].windows[0].usedPct,2);
  assert.equal(first.info.excluded,1);
  assert.equal(first.list[0].stats.all.total,200);
  assert.deepEqual(await run(),first);
  await write(2,'other');
  const changed=await run();
  assert.equal(changed.windows[0].windows[0].usedPct,1);
  assert.equal(changed.list[0].stats.all.total,100);
  assert.equal(memo.size,1);
});

test('review reuses stable decoded segments in memory only, with fresh file checks and scope matching',async t=>{
  const f=await fixture(t),memo=new Map(),events=[];
  const run=()=>f.scan({memo,progress:v=>events.push(v)});
  const log=(n,meta={})=>head(n,meta)+sample(start,start+week,5)+response(n,'a',start+1000);
  await f.file(1,log(1));
  await f.file(2,log(2),true);
  await f.file(3,log(3,{creator_user_id:'foreign'}));
  const cold=await run();
  assert.equal(cold.list[0].stats.all.total,200);
  assert.equal(memo.size,2);
  assert.deepEqual(events.at(-1),{stage:'group',done:3,total:3,reused:0});
  assert.doesNotMatch(JSON.stringify([...memo]),/PRIVATE|foreign|Deep|00000000-|creator_|rollout-/);
  assert.deepEqual(await run(),cold);
  assert.deepEqual(events.at(-1),{stage:'group',done:3,total:3,reused:2});
  await f.file(1,log(1)+response(1,'b',start+2000));
  const changed=await run();
  assert.deepEqual(changed,await f.scan());
  assert.equal(changed.list[0].stats.all.total,300);
  assert.equal(events.at(-1).reused,1);
  const archive=join(f.root,'archived_sessions');
  await rm(join(archive,(await readdir(archive))[0]));
  assert.equal((await run()).list[0].stats.all.total,200);
  assert.equal(memo.size,1);
  await f.file(1,log(1)+head(1,{creator_user_id:'foreign'}));
  await assert.rejects(run(),/REVIEW_SCOPE/);
  await f.file(1,log(1,{creator_user_id:'foreign'}));
  assert.deepEqual(await run(),await f.scan());
  assert.equal(events.at(-1).reused,0);
});

test('background review survives hidden windows, closed panels and tabs, reattaches and retries only the reply',async t=>{
  const f=await fixture(t),stop=new AbortController(),reports=[];
  const started=Promise.withResolvers(),release=Promise.withResolvers();
  let scans=0,visible=true,accepted=true;
  const reader=new ReviewReader({directory:f.dir,runtime:f.root,signal:stop.signal,permit:async()=>true,
    scan:async({signal,progress,memo})=>{
      scans++;started.resolve(signal);
      progress({stage:'scan',done:3,total:8,reused:2});
      await release.promise;
      signal.throwIfAborted();
      memo.set('verified',true);
      return {list:[],info:{now}};
    }});
  const widget={generation:4,reviewActive:async()=>visible,quotaReport:async(ticket,data)=>{
    reports.push({ticket,data});return accepted;
  }};
  const settings={enabled:true,localStats:true,quota:true,quotaHistory:true};
  const step=(ticket,scan,extra={})=>reader.step({active:true,mounted:true,panelOpen:true,composerMounted:true,
    generation:4,epoch:2,kind:'composer',id:id(1),quotaRequest:{ticket,review:{scan,seq:1}},...extra},settings,widget,book);
  await step(1,2,{overviewHidden:true});
  assert.equal(scans,0);
  const pending=step(1,2),signal=await started.promise;
  step(1,2);
  await reader.job.sending;
  assert.equal(reports[0].data.progress.done,3);
  visible=false;
  await step(1,2,{overviewHidden:true});
  await step(1,2,{panelOpen:false,quotaRequest:null});
  await step(1,2,{overview:{ticket:2},quotaRequest:null});
  assert(!signal.aborted);
  release.resolve();
  await pending;
  assert.equal(reports.length,1);
  visible=true;accepted=false;
  await step(3,4);
  assert.equal(reports.at(-1).ticket,3);
  assert(!reports.at(-1).data.cached);
  accepted=true;reader.job.retryAt=0;
  await step(3,4);
  assert.deepEqual(reports[1],reports[2]);
  await step(5,6);
  assert(reports.at(-1).data.cached);
  assert.equal(scans,1);
  await step(5,7);
  assert.equal(scans,2);
  assert(!reports.at(-1).data.cached);
  const memo=reader.memo;
  await step(5,7,{id:id(2),epoch:3,panelOpen:false,quotaRequest:null});
  assert.equal(reader.job,null);
  assert.equal(memo.size,0);
  stop.abort();
});

test('revocation aborts a detached review and never delivers late data',async t=>{
  const f=await fixture(t),started=Promise.withResolvers(),stop=new AbortController();
  let delivered=0;
  const reader=new ReviewReader({directory:f.dir,runtime:f.root,signal:stop.signal,permit:async()=>true,
    scan:({signal})=>new Promise((resolve,reject)=>{
      started.resolve(signal);
      signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
    })});
  const widget={generation:1,reviewActive:async()=>true,quotaReport:async()=>{delivered++;return true;}};
  const settings={enabled:true,localStats:true,quota:true,quotaHistory:true};
  const p={active:true,mounted:true,panelOpen:true,composerMounted:true,generation:1,epoch:2,kind:'composer',
    id:id(1),quotaRequest:{ticket:1,review:{scan:2,seq:1}}};
  const job=reader.step(p,settings,widget,book),signal=await started.promise;
  reader.step({...p,quotaRequest:null,panelOpen:false},{...settings,quotaHistory:false},widget,book);
  assert(signal.aborted);
  await job;
  assert.equal(delivered,0);
  assert.equal(reader.job,null);
  stop.abort();
});

test('same account reuses results across verified chats and Home, other users cannot inherit them',async t=>{
  const f=await fixture(t),stop=new AbortController(),reports=[];
  const scope=user=>owner({account_scoped:true,model_provider:'openai',creator_account_id:id(96),creator_user_id:user});
  const first=scope('PRIVATE'),other=scope('other');
  await f.file(1,head(1)+sample(start,start+week,15)+response(1,'a',start+1000));
  await f.file(2,head(2)+response(2,'b',start+3000));
  await f.file(3,head(3,{creator_user_id:'other'})+sample(start,start+week,65)+response(3,'c',start+5000));
  let selected=first,scans=0,checks=0;
  const reader=new ReviewReader({directory:f.dir,runtime:f.root,signal:stop.signal,permit:async()=>true,
    identify:async()=>{checks++;return selected;},
    scan:opts=>{scans++;return scanCycles({...opts,now:start+20*hour});}});
  const widget={generation:1,reviewActive:async()=>true,quotaReport:async(ticket,data)=>{reports.push(data);return true;}};
  const settings={enabled:true,localStats:true,quota:true,quotaHistory:true};
  const step=(epoch,n,bound,scan=1,home=!n)=>reader.step({active:true,mounted:true,panelOpen:true,
    sessionState:n?'identified':'waiting',activeComposerFound:true,composerMounted:true,generation:1,epoch,kind:'composer',
    id:n?id(n):null,quotaRequest:{home,ticket:epoch,review:{scan,seq:1}}},settings,widget,book,bound);
  await step(1,1,first);
  assert.equal(reports.at(-1).rows[0].all.total,200);
  await step(2,2,first);
  assert.equal(scans,1);
  assert(reports.at(-1).cached);
  assert.equal(reports.at(-1).windows[0].windows[0].remainingPct,85);
  await step(2,2,first,2);
  assert.equal(reports.at(-1).info.reused,2);
  await step(3,null,null,1,false);
  assert.equal(checks,0);
  await step(3,null,null);
  assert.equal(checks,1);
  assert.equal(scans,2);
  assert(reports.at(-1).cached);
  selected=other;
  await step(4,null,null);
  assert.equal(scans,3);
  assert.equal(reports.at(-1).info.reused,0);
  assert.equal(reports.at(-1).rows[0].all.total,100);
  assert.equal(reports.at(-1).windows[0].windows[0].remainingPct,35);
  selected=null;
  await step(5,null,null);
  assert.equal(reports.at(-1).error,'account');
  assert.equal(reader.memo.size,0);
  assert.equal(reader.account,null);
  assert.doesNotMatch(JSON.stringify(reports),/PRIVATE|00000000-|[a-f0-9]{64}/);
  stop.abort();
});

test('quota cache survives fresh processes, is isolated by account and user and survives overview publication',async t=>{
  const f=await fixture(t);
  const scope=user=>owner({account_scoped:true,model_provider:'openai',creator_account_id:id(96),creator_user_id:user});
  const original=scope('PRIVATE'),other=scope('other');
  const first=head(1)+sample(start,start+week,6)+response(1,'first',start+1000);
  await f.file(1,first);
  await f.file(2,head(2,{source:{subagent:{thread_spawn:{parent_thread_id:id(1)}}}})+response(2,'child',start+2000),true);
  await f.file(3,head(3,{creator_user_id:'other'})+sample(start,start+week,81)+response(3,'b',start+3000),true);
  const engine=new URL('../src/quota-cycles.mjs',import.meta.url).href;
  const store=new URL('../src/overview-cache.mjs',import.meta.url).href;
  const run=(verifiedScope=original,n=1)=>{
    const options={id:id(n),directory:f.dir,now:start+20*hour,book,includeAgents:true,verifiedScope};
    const js=[
      'import {scanCycles} from '+JSON.stringify(engine)+';',
      'import {OverviewCache} from '+JSON.stringify(store)+';',
      'const storage=new OverviewCache('+JSON.stringify(f.root)+',{retention:"7"});',
      'await storage.load();let progress;',
      'const report=await scanCycles({...'+JSON.stringify(options)+',storage,memo:new Map(),progress:p=>progress=p});',
      'await storage.close();console.log(JSON.stringify({report,progress}));'
    ].join('\n');
    return JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',js],{encoding:'utf8',windowsHide:true}));
  };
  const file=join(f.root,'overview-cache.json');
  const cold=run();
  assert.equal(cold.progress.reused,0);
  assert.equal(cold.report.list[0].stats.all.total,200);
  const bytes=await readFile(file,'utf8');
  assert(!bytes.includes(original));
  assert.doesNotMatch(bytes,/PRIVATE|Deep|Project|private-|00000000-|creator_|rollout-|prompt|title/);
  const warm=run();
  assert.deepEqual(warm.report,cold.report);
  assert.equal(warm.progress.reused,2);
  assert.equal(await readFile(file,'utf8'),bytes);
  const foreign=run(other,3);
  assert.equal(foreign.progress.reused,0);
  assert.equal(foreign.report.list[0].stats.all.total,100);
  const otherHit=run(other,3);
  assert.equal(otherHit.progress.reused,1);
  assert.deepEqual(otherHit.report,foreign.report);
  assert.equal(run().progress.reused,2);
  const cache=new OverviewCache(f.root,{retention:'7'});
  t.after(()=>cache.close());
  assert(await cache.load());
  const [key,entry]=JSON.parse(bytes).entries[0];
  assert.equal(cache.get(key,entry.stamp).weekly,undefined);
  assert.equal(cache.reviewEntry(other,key,entry.stamp,now,cache.epoch),undefined);
  assert.equal(cache.reviewEntry(original,key,entry.stamp,start-1,cache.epoch)?.record.samples.length??0,0);
  await scanOverview({directory:f.dir,cache,force:true,now:start+20*hour});
  assert.equal(run().progress.reused,2);
  assert.equal(run(other,3).progress.reused,1);
  await f.file(1,first+response(1,'new',start+4000));
  const increment=run();
  assert.equal(increment.progress.reused,1);
  assert.deepEqual(increment.report,await f.scan());
  assert.equal(increment.report.list[0].stats.all.total,300);
  const archive=join(f.root,'archived_sessions');
  await rm(join(archive,(await readdir(archive)).find(name=>name.includes(id(2)))));
  const deleted=run();
  assert.equal(deleted.progress.reused,1);
  assert.deepEqual(deleted.report,await f.scan());
  await writeFile(file,'broken');
  assert.equal(run().progress.reused,0);
  assert.equal(run().progress.reused,1);
  assert(await cache.clear());
  assert.equal(run().progress.reused,0);
});
