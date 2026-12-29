import test from 'node:test';
import {zstdCompressSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,truncate,symlink,link,unlink,rmdir} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {defaults} from '../src/settings.mjs';
import {optedIn,grantFixture} from './privacy-fixture.mjs';
import {overviewRange,currentOverview,readOverview,scanOverview,renewProjectIndex,descendants,projectKey,safeProjectLabel,requestRows} from '../src/overview.mjs';
import {Ledger} from '../src/telemetry.mjs';
import {priceOverview} from '../src/cost.mjs';
import {IsolatedWidget} from '../src/bridge.mjs';

const now=+new Date(2026,0,3,17,26);
const earlier=+new Date(2025,11,28);
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const row=(type,payload,at=now)=>JSON.stringify({timestamp:new Date(at).toISOString(),type,payload})+'\n';
const header=(n,extra={})=>row('session_meta',{id:id(n),cwd:'PRIVATE',instructions:'PRIVATE',...extra},earlier);
const keyOf=n=>createHash('sha256').update(id(n)).digest('hex');
const spawn=(n,parent,extra={})=>header(n,{source:{subagent:{thread_spawn:{parent_thread_id:id(parent)}}},...extra});
const activity=(n,agent,kind='started')=>row('event_msg',{type:'item_completed',thread_id:id(n),
  turn_id:'turn',item:{type:'SubAgentActivity',agent_thread_id:id(agent),kind}});
function response(n,key,{at=now,input=10,cached=6,output=8,model='alpha',effort='high',owner=id(n)}={}) {
  const usage={input_tokens:input,cached_input_tokens:cached===null?undefined:cached,
    output_tokens:output,total_tokens:input+output};
  const scope={thread_id:owner,turn_id:'turn-'+key,model};
  return row('turn_context',{...scope,effort,cwd:'PRIVATE'},at)+
    row('token_usage_record',{...scope,response_id:'secret-'+key,usage,
      turn_token_usage:usage,thread_token_usage:usage},at);
}
async function fixture(t) {
  const root=await mkdtemp(join(tmpdir(),'pt-overview-'));
  const directory=join(root,'sessions');
  const cleanup=[()=>rmdir(root)];
  t.after(async()=>{for (const remove of cleanup.reverse()) await remove();});
  const dirs=new Set();
  async function dir(path) {
    if (!dirs.has(path)) {
      await mkdir(path);
      dirs.add(path);
      cleanup.push(()=>rmdir(path));
    }
    return path;
  }
  await dir(directory);
  const folder=async date=>{
    let path=directory;
    for (const part of date.split('-')) path=await dir(join(path,part));
    return path;
  };
  const archive=join(root,'archived_sessions');
  const log=async (n,text,date='2026-01-03',name='rollout-'+date+'T12-00-00-'+id(n)+'.jsonl',archived=false)=>{
    const path=join(archived?await dir(archive):await folder(date),name);
    await writeFile(path,text,{flag:'wx'});
    cleanup.push(()=>unlink(path));
    return path;
  };
  const archived=(n,text)=>log(n,text,'2024-02-29',undefined,true);
  return {directory,root,folder,log,archive,archived,cleanup,read:(signal)=>readOverview({directory,now,signal})};
}

function request(key,extra={},at=now) {
  const usage={input_tokens:10,cached_input_tokens:6,output_tokens:8,reasoning_output_tokens:2,total_tokens:18};
  return row('token_usage_record',{thread_id:id(1),turn_id:'turn-a',response_id:'secret-'+key,
    model:'selected',usage,turn_token_usage:usage,thread_token_usage:usage,...extra},at);
}
const history={requests:true,localStats:true};
const reported={server_model:'returned',system_fingerprint:'fp_1234abcd'};

test('request rows keep selection, same-turn settings and optional provider evidence distinct and opt-in',()=>{
  const lines=[header(1),request('1',reported),
    row('turn_context',{turn_id:'turn-a',model:'configured',effort:'high'},now-10),
    row('event_msg',{type:'thread_settings_applied',thread_id:id(1),thread_settings:{model:'different'}}),
    request('2',{turn_id:'turn-b'},now+1),
    row('turn_context',{turn_id:'turn-b',model:'later',effort:'low'},now+2),
    request('3',{turn_id:'turn-b',response_model:'other'},now+3)];
  for (const options of [{},history,{requests:true},{localStats:true},{...history,metadataOnly:true}]) {
    const ledger=new Ledger(id(1),options);
    for (const line of lines) ledger.ingest(line);
    const snapshot=ledger.view({});
    assert.doesNotMatch(JSON.stringify([snapshot,ledger.analysis]),/fp_|returned|secret-/);
    if (options!==history) {
      assert.deepEqual(requestRows(ledger),[]);
      assert.doesNotMatch(JSON.stringify(ledger.facts?.rows??[]),/fp_|returned/);
      continue;
    }
    const rows=requestRows(ledger);
    assert.deepEqual(rows.map(r=>[r.turn,r.model,r.configured,r.effort,r.server,r.fingerprint]),[
      ['turn-a','selected','configured','high','returned','fp_1234abcd'],
      ['turn-b','selected',null,null,null,null],
      ['turn-b','selected','later','low','other',null]
    ]);
    assert.equal(rows[0].usage.reasoning,2);
    assert.equal(ledger.analysis.responses[0].effort,null);
    assert.deepEqual(rows.map(r=>r.usageEffort),ledger.analysis.responses.map(r=>r.effort));
    assert.doesNotMatch(JSON.stringify(rows),/secret-|PRIVATE|00000000-/);
  }
});

test('malformed or contradictory provider metadata never withdraws usage or survives as evidence',()=>{
  const ledger=new Ledger(id(1),history);
  ledger.ingest(header(1));
  ledger.ingest(request('1'));
  ledger.ingest(request('1',reported));
  assert.equal(requestRows(ledger)[0].server,'returned');
  ledger.ingest(request('1',{response_model:'conflict',system_fingerprint:'fp_000000'}));
  ledger.ingest(request('1',reported));
  ledger.ingest(request('2',{server_model:'a',response_model:'b',system_fingerprint:'fp_not_hex'}));
  ledger.ingest(request('3',{server_model:'sk-private',system_fingerprint:'fp_00000000000000000'}));
  ledger.ingest(request('4',{server_model:'PRIVATE'.repeat(5000),system_fingerprint:{token:'PRIVATE'}}));
  ledger.ingest(request('5',{server_model:'a'}).replace('"server_model":','"server_model":"b","server_model":'));
  ledger.ingest(request('6',{server_model:['a'],headers:reported,system_fingerprint:123}));
  const rows=requestRows(ledger);
  assert.equal(rows.length,6);
  assert(rows.every(r=>r.server===null && r.fingerprint===null && r.usage.total===18));
  assert.equal(ledger.view().modelCache.responses,6);
  assert.equal(ledger.facts.conflicts,0);
  assert.doesNotMatch(JSON.stringify(ledger.facts.rows),/private|fp_|returned/i);
});

test('request scans bypass all cache access and keep ownership, compaction and replay exclusions',async t=>{
  const f=await fixture(t);
  await f.log(1,header(1)+row('turn_context',{turn_id:'turn-a',model:'configured',effort:'low'})+
    request('1',reported)+request('1',reported)+request('2',{thread_id:id(2)})+
    request('3')+request('3',{model:'conflict'})+request('4')+
    row('compacted',{compaction_response_id:'secret-4'})+request('5',{kind:'guardian'}));
  await f.archived(2,spawn(2,1)+response(2,'child'));
  await f.log(3,spawn(3,99)+response(3,'orphan'));
  const base={directory:f.directory,now};
  const cache=memoryCache();
  const ordinary=await scanOverview({...base,cache});
  assert.doesNotMatch(JSON.stringify([ordinary,[...cache.entries]]),/server|fingerprint|configured|returned|fp_/);
  let touched=false;
  const scan=await scanOverview({...base,requests:true,cache:new Proxy(cache,{get(){touched=true;}})});
  assert.equal(touched,false);
  assert.equal(scan.responses.length,2);
  assert.equal(scan.responses.filter(r=>r.agent).length,1);
  const [main]=scan.responses.filter(r=>!r.agent);
  assert.deepEqual([main.model,main.configured,main.effort,main.server,main.fingerprint],
    ['selected','configured','low','returned','fp_1234abcd']);
  assert.doesNotMatch(JSON.stringify(scan),/PRIVATE|secret-|turn-|00000000-|orphan/);
  assert.equal(scan.limited,true);
});

test('request timeline uses confirmed compactions and explicit scoped start and end clocks only',async t=>{
  const f=await fixture(t);
  const scope={thread_id:id(1),turn_id:'turn-a'};
  const event=(type,offset,extra={})=>row('event_msg',{...scope,type,...extra},now+offset);
  const marker=row('compacted',{compaction_response_id:'c1'},now-30);
  await f.log(1,header(1)+event('task_started',-80)+response(1,'a',{at:now-70})+
    event('context_compacted',-40)+row('compacted',{compaction_response_id:'c0'},now-35)+marker+marker+response(1,'b',{at:now-10})+
    event('task_complete',-5,{turn_id:'turn-b',thread_id:id(2)})+
    event('turn_aborted',-1,{turn_id:'turn-b'}));
  const run=requestCompaction=>scanOverview({directory:f.directory,now,requests:true,analysis:true,requestCompaction});
  const first=(await run(true)).responses;
  assert.equal(first.length,2);
  assert.equal(first[0].started,now-80);
  assert.equal(first[1].compressedAt,now-30);
  assert.deepEqual(first[1].checkpoints,[now-35,now-30]);
  assert.equal(first[1].ended,now-1);
  assert.equal(first[1].outcome,'turn_aborted');
  assert.equal(first[0].ended,undefined);
  assert.equal((await run(false)).responses[1].compressedAt,undefined);
  assert.doesNotMatch(JSON.stringify(first),/PRIVATE|turn-a|secret-|00000000-/);
});

test('overview combines ordinary sessions by local day, hour, model and effort with paired cache coverage',async t=>{
  const f=await fixture(t);
  await f.log(1,header(1)+response(1,'a')+response(1,'a')+
    response(1,'b',{input:90,cached:null})+response(1,'c',{model:'beta',cached:null})+
    response(1,'d',{effort:'low',cached:0})+response(1,'e',{at:now-3600000})+
    row('response_item',{type:'message',id:'PRIVATE',content:[{text:'PRIVATE'}]}));
  await f.log(2,header(2)+response(2,'a',{input:40,cached:20})+
    response(2,'prev',{at:earlier})+response(2,'outside',{at:earlier-1})+response(2,'future',{at:now+1}),
    '2025-12-28');
  // A conversation created before the time filter can still be active today.
  await f.log(3,header(3)+response(3,'a'),'2025-12-27');
  await f.log(4,header(4)+response(4,'a'),'2026-01-06');
  await f.log(5,header(5)+response(5,'a'),'2026-01-03','other-'+id(5)+'.jsonl');
  const data=await f.read();
  assert.deepEqual([data.files,data.skipped,data.limited,data.rows.length],[3,0,false,5]);
  assert.deepEqual(data.rows.map(r=>[r.day,r.hour,r.model,r.effort,r.count,r.input,r.cached,r.base,r.output,r.total]),[
    ['2025-12-28',0,'alpha','high',1,10,6,10,8,18],
    ['2026-01-03',16,'alpha','high',1,10,6,10,8,18],
    ['2026-01-03',17,'alpha','high',4,150,32,60,32,182],
    ['2026-01-03',17,'alpha','low',1,10,0,10,8,18],
    ['2026-01-03',17,'beta','high',1,10,null,null,8,18]
  ]);
  assert.doesNotMatch(JSON.stringify(data),/PRIVATE|secret|rollout|jsonl|turn-|00000000-0000/);
});

test('snapshot covers all calendar partitions and the flat archive without retaining identities or text',async t=>{
  const f=await fixture(t);
  const old=+new Date(2024,1,29,12,15);
  await f.log(1,header(1)+response(1,'old',{at:old})+response(1,'new'),'2024-02-29');
  await f.archived(2,header(2)+response(2,'archived',{model:'user-secret'}));
  await f.log(3,header(3)+response(3,'repeated'));
  await f.archived(3,header(3)+response(3,'repeated'));
  for (const bad of ['2025-02-29','2026-01-06','2025-13-30','misc','2026-1-02'])
    await f.log(4,header(4)+response(4,'wrong'),bad);
  const scan=await scanOverview({directory:f.directory,now});
  assert.deepEqual([scan.files,scan.skipped,scan.limited,scan.responses.length],[2,2,true,3]);
  const r=scan.responses.find(v=>v.at===new Date(old).toISOString());
  assert.deepEqual(r,{at:new Date(old).toISOString(),model:'alpha',effort:'high',invalidWrite:false,
    project:'unknown',owner:keyOf(1),root:keyOf(1),
    usage:{input:10,cached:6,write:null,output:8,total:18,reasoning:null,nonCached:4}});
  assert(scan.responses.some(v=>v.model===null && v.effort===null));
  assert.doesNotMatch(JSON.stringify(scan),/PRIVATE|secret|thread|rollout|jsonl|turn-|00000000-0000/);
});

test('own spawned usage counts once, excluding inheritance, unknown owners, replay conflicts and delayed checkpoints',async t=>{
  const f=await fixture(t);
  await f.log(1,header(1)+response(1,'first')+response(1,'wrong',{owner:id(2)})+
    response(1,'bad',{owner:null})+response(1,'changed')+response(1,'changed',{output:7})+
    response(1,'compaction')+row('compacted',{compaction_response_id:'secret-compaction'}));
  await f.log(2,header(2,{forked_from_id:id(1)})+header(1)+response(1,'first')+response(2,'branch'));
  await f.log(3,header(3,{source:{subagent:{thread_spawn:{parent_thread_id:id(1)}}}})+response(3,'child'));
  const data=await f.read();
  assert.deepEqual([data.files,data.skipped,data.limited],[2,0,true]);
  assert.equal(data.rows.reduce((sum,r)=>sum+r.count,0),3);
  assert.equal(data.rows.reduce((sum,r)=>sum+r.total,0),54);
});

test('verified trees include >12 children, archived descendants and own claims without inheriting a parent baseline',async t=>{
  const f=await fixture(t);
  await f.log(1,header(1)+response(1,'root')+activity(1,2)+activity(1,2,'completed'));
  await f.log(2,spawn(2,1,{forked_from_id:id(1),parent_thread_id:id(1)})+header(1)+
    response(1,'root')+response(2,'child')+response(2,'child')+activity(2,3));
  await f.archived(3,spawn(3,2)+response(3,'archive',{at:earlier})+response(3,'later',{model:'beta'}));
  for (let n=4;n<=16;n++) await f.log(n,spawn(n,1)+response(n,'own'));
  await f.log(17,header(17)+response(17,'root')+activity(17,1,'interacted'));
  await f.log(18,header(18,{source:{subagent:{other:'guardian'}},parent_thread_id:id(17)})+response(18,'review'));
  const cache=memoryCache();
  const scan=()=>scanOverview({directory:f.directory,now,cache});
  for (const data of [await scan(),await scan()]) {
    assert.deepEqual([data.files,data.children,data.childrenSkipped,data.otherAgents,data.limited],[2,15,0,1,false]);
    const d=descendants(data,id(1));
    assert.equal(d.responses.length,16);
    assert.equal(d.children,15);
    assert(d.responses.every(r=>r.owner===r.agent && r.root===keyOf(1)));
    assert.deepEqual(descendants(data,keyOf(2)).responses.map(r=>r.owner),[keyOf(3),keyOf(3)]);
    for (const n of [3,17]) assert.equal(descendants(data,id(n)).responses.length,0);
    assert.equal(descendants(data,id(1000)).limited,true);
    const read=query=>currentOverview(data,now,123,query);
    const combined=read({period:'all'}),main=read({period:'all',includeAgents:false});
    const total=r=>r.rows.reduce((s,r)=>s+r.total,0);
    assert.deepEqual([total(combined),combined.agentCount,total(main),main.agentCount],[18*18,15,2*18,0]);
    assert.equal(total(read({period:'today'})),17*18);
    assert.equal(read({period:'custom',from:'2025-12-28',to:'2025-12-28'}).agentCount,1);
    assert.doesNotMatch(JSON.stringify(combined),/[a-f0-9]{64}|PRIVATE|secret|00000000-0000/);
  }
  assert.equal(cache.hits,18);
  assert.doesNotMatch(JSON.stringify([...cache.entries]),/PRIVATE|secret|00000000-0000|guardian|cwd/);
});

test('orphan, cyclic, conflicting, missing and unverified spawn records create explicit gaps',async t=>{
  const f=await fixture(t);
  await f.log(1,header(1)+response(1,'root')+activity(1,8)+activity(1,9)+activity(1,9,'completed'));
  await f.log(2,spawn(2,45)+response(2,'orphan'));
  await f.log(3,spawn(3,2)+response(3,'orphan-descendant'));
  await f.log(4,spawn(4,5)+response(4,'cycle'));
  await f.log(5,spawn(5,4)+response(5,'cycle'));
  await f.log(6,spawn(6,6)+response(6,'self'));
  await f.log(7,spawn(7,1)+response(1,'parent'));
  await f.log(8,spawn(8,1,{forked_from_id:id(2)})+response(8,'conflict'));
  await f.log(10,header(10)+response(10,'independent'));
  const data=await scanOverview({directory:f.directory,now});
  assert.deepEqual([data.files,data.children,data.childrenSkipped,data.skipped,data.limited],[2,0,8,8,true]);
  const d=descendants(data,id(1));
  assert.deepEqual([d.responses.length,d.childrenSkipped,d.limited],[0,3,true]);
  assert.equal(descendants(data,id(10)).limited,false);
});

test('cache hits revalidate edges after parent removal and archive migration',async t=>{
  const f=await fixture(t), cache=memoryCache();
  await f.log(2,spawn(2,1)+response(2,'agent'));
  await f.log(1,header(1)+response(1,'root'));
  const scan=()=>scanOverview({directory:f.directory,now,cache});
  assert.equal((await scan()).children,1);
  await f.cleanup.pop()();
  const gap=await scan();
  assert.deepEqual([gap.children,gap.childrenSkipped,gap.limited],[0,1,true]);
  await f.archived(1,header(1)+response(1,'restored'));
  const restored=await scan();
  assert.deepEqual([restored.children,restored.childrenSkipped,restored.limited],[1,0,false]);
});

test('ambiguous logs, mismatched headers, oversize files and hard links are skipped without disclosing identifiers',async t=>{
  const f=await fixture(t);
  await f.log(1,header(1)+response(1,'a'));
  await f.log(1,header(1)+response(1,'b'),'2026-01-02');
  await f.log(2,header(22)+response(22,'a'));
  const huge=await f.log(3,header(3)+response(3,'a'));
  await truncate(huge,256*1024*1024+1);
  const hard=await f.log(4,header(4)+response(4,'a'));
  const other=join(f.root,'outside');
  await link(hard,other);
  f.cleanup.push(()=>unlink(other));
  await f.log(5,header(5)+response(5,'a'));
  const data=await f.read();
  assert.deepEqual([data.files,data.skipped,data.limited,data.rows.length],[1,5,true,1]);
  assert.equal(data.rows[0].count,1);
});

test('only an absolute sessions directory and plain local calendar directories are accepted',async t=>{
  const f=await fixture(t);
  for (const directory of [undefined,f.root,'sessions',f.directory+'/../sessions','//host/share/sessions'])
    await assert.rejects(readOverview({directory,now}),/INVALID_OVERVIEW_DIRECTORY/);
  await f.log(1,header(1)+response(1,'a'),'2025-12-27');
  const redirect=join(await f.folder('2026-01'),'03');
  await symlink(await f.folder('2025-12-27'),redirect,'junction');
  f.cleanup.push(()=>unlink(redirect));
  const data=await f.read();
  assert.deepEqual([data.files,data.limited,data.rows.length],[1,true,1]);
  assert.equal(data.rows[0].count,1);
});

test('the optional archive cannot redirect the scanner to another folder',async t=>{
  const f=await fixture(t);
  await f.log(1,header(1)+response(1,'a'));
  await symlink(await f.folder('2026-01-03'),f.archive,'junction');
  f.cleanup.push(()=>unlink(f.archive));
  const data=await f.read();
  assert.deepEqual([data.files,data.limited,data.rows[0].count],[1,true,1]);
});

test('reading beyond the former 96-file sample supports cancellation before and during I/O',async t=>{
  const f=await fixture(t);
  for (let n=1;n<=97;n++) await f.log(n,header(n)+response(n,'ok'));
  const aborted=new AbortController();
  aborted.abort();
  await assert.rejects(f.read(aborted.signal),{name:'AbortError'});
  const ctrl=new AbortController();
  const pending=f.read(ctrl.signal);
  setImmediate(()=>ctrl.abort());
  await assert.rejects(pending,{name:'AbortError'});
  const data=await f.read();
  assert.deepEqual([data.files,data.skipped,data.limited,data.rows[0].count],[97,0,false,97]);
});

test('current overview allows the selected child, never reads a directory, sanitizes labels and bounds output',()=>{
  assert.deepEqual(currentOverview(null,now),{at:new Date(now).toISOString(),files:0,skipped:0,agentCount:0,activeCount:null,limited:false,rows:[],start:earlier,end:now+1,grain:'hour'});
  const r={at:new Date(now).toISOString(),model:'alpha',effort:'high',project:'PRIVATE',
    usage:{input:100,cached:null,output:10,total:110}};
  const data=currentOverview({child:true,responses:[r,{...r,model:'user-secret'}, {...r,model:'a@b.test'}]},now);
  assert.equal(data.files,1);
  assert.equal(data.rows.length,2);
  assert.equal(data.rows.find(x=>!x.model).count,2);
  assert.doesNotMatch(JSON.stringify(data),/PRIVATE|secret|@|project|child/);
  const responses=Array.from({length:1501},(_,n)=>({...r,model:'m'+n}));
  const bounded=currentOverview({responses},now);
  assert.deepEqual([bounded.rows.length,bounded.limited],[1500,true]);
  const {dayBreakdown,...same}=currentOverview({responses},now,0,{distributionDay:'2026-01-03'});
  assert.deepEqual(same,bounded);
  assert(dayBreakdown.limited);
  assert.deepEqual(dayBreakdown.rows.map(r=>r.model),bounded.rows.map(r=>r.model));
});

test('invalid counters, unknown dates and overflows cannot corrupt totals or leak values',()=>{
  const usage={input:1,cached:0,output:1,total:2};
  const r={at:new Date(now).toISOString(),model:'alpha',effort:'high',usage};
  const huge={input:Number.MAX_SAFE_INTEGER,output:0,total:Number.MAX_SAFE_INTEGER};
  const data=currentOverview({responses:[
    {...r,usage:huge}, {...r,usage:{...usage,input:'PRIVATE'}}, {...r,usage:{...usage,cached:2}},
    {...r,conflict:true}, {...r,at:null}, {...r,at:'invalid'}, null, r
  ]},now);
  assert.equal(data.limited,true);
  assert.deepEqual(data.rows,[{day:'2026-01-03',hour:17,model:'alpha',effort:'high',
    count:1,input:1,cached:0,base:1,output:1,total:2,activeModel:1,activeEffort:1,activePair:1}]);
});

test('overview periods use local Monday and calendar boundaries, keeping rolling 24h separate',()=>{
  const time=+new Date(2026,0,4,17,26,10,321); // Sunday
  const range=period=>overviewRange({period},time);
  const end=time+1;
  assert.deepEqual(range('all'),{start:-Infinity,end});
  assert.deepEqual(range('24h'),{start:time-86400000,end});
  assert.deepEqual(range('yesterday'),{start:+new Date(2026,0,3),end:+new Date(2026,0,4)});
  for (const [period,day] of [['today',4],['3',2],['7',-2],['30',-25],['week',-2],['month',1]]) {
    assert.deepEqual(range(period),{start:+new Date(2026,0,day),end});
  }
  assert.deepEqual(overviewRange({},time),range('7'));
  assert.equal(overviewRange({period:'week'},+new Date(2026,0,5,1)).start,+new Date(2026,0,5));
  for (const bad of [null,7,[],{},'','14','toString']) assert.equal(range(bad),null);
});

test('custom dates include both days, reject rollover, swap endpoints and clip at the snapshot',()=>{
  const time=+new Date(2024,2,3,18);
  const range=(from,to)=>overviewRange({period:'custom',from,to},time);
  assert.deepEqual(range('2024-03-01','2024-02-29'),{start:+new Date(2024,1,29),end:+new Date(2024,2,2)});
  assert.deepEqual(range('2024-02-29','2024-02-29'),{start:+new Date(2024,1,29),end:+new Date(2024,2,1)});
  assert.deepEqual(range('2024-03-02','2025-01-01'),{start:+new Date(2024,2,2),end:time+1});
  assert.equal(range('2024-03-04','2024-03-08'),null);
  for (const bad of [undefined,'','2023-02-29','2024-02-30','2024-02-01Z','2024-01-00',['2024-02-29']])
    assert.equal(range('2024-03-01',bad),null);
});

test('UTC partitions cross the year without changing the actual response-time cutoff',async t=>{
  const f=await fixture(t),time=Date.parse('2025-12-31T23:00:00Z');
  await f.log(1,header(1)+response(1,'valid',{at:time})+response(1,'future',{at:time+1}),'2026-01-01');
  await f.log(2,header(2)+response(2,'far',{at:time}),'2026-01-02');
  const data=await readOverview({directory:f.directory,now:time,query:{period:'all'}});
  assert.deepEqual([data.files,data.rows.length,data.rows[0]?.count],[1,1,1]);
});

test('child dates clip the exact half-open parent window before billing, comparison and grouping',()=>{
  const clipStart=+new Date(2026,0,1,18,17,21,320),clipEnd=+new Date(2026,0,3,16,4);
  const query={period:'custom',from:'2026-01-01',to:'2026-01-01',clipStart,clipEnd,compare:true};
  const next=+new Date(2026,0,2);
  assert.deepEqual(overviewRange(query,now),{start:clipStart,end:next});
  assert.deepEqual(overviewRange({...query,from:'2026-01-03',to:'2026-01-03'},now),{start:+new Date(2026,0,3),end:clipEnd});
  for(const clipStart of ['2026-01-01',clipEnd,NaN,Infinity,clipEnd+1])
    assert.equal(overviewRange({...query,clipStart},now),null);
  const responses=[clipStart-1,clipStart,next-1,next].map(at=>({
    at:new Date(at).toISOString(),model:'alpha',usage:{input:90,output:10,total:100,cached:50,write:0}
  }));
  const data=currentOverview({responses},now,128000,query);
  assert.equal(data.rows.reduce((n,r)=>n+r.total,0),200);
  assert.equal(data.previous.start,+new Date(2025,11,31,18,17,21,320));
  assert.equal(data.previous.end,+new Date(2026,0,1));
  assert.equal(currentOverview({responses},now,128000,{...query,clipStart:undefined}).rows.reduce((n,r)=>n+r.total,0),300);
});

test('quota cycle requires one active weekly reset within one second, never a calendar-week guess',()=>{
  const time=+new Date(2026,0,4,17,26), day=86400000;
  const window=(days,minutes=10080)=>({minutes,resetsAt:new Date(time+days*day).toISOString()});
  const cycle=windows=>overviewRange({period:'cycle'},time,[{windows}]);
  assert.equal(overviewRange({period:'cycle'},time),null);
  assert.equal(cycle([window(0),window(8),window(1,300),{minutes:10080,resetsAt:null}]),null);
  assert.equal(cycle([window(1),window(2)]),null);
  assert.deepEqual(cycle([window(2),window(2),window(-1)]),{start:time-5*day,end:time+1});
  const shifted=ms=>({...window(2),resetsAt:new Date(time+2*day+ms).toISOString()});
  for(const windows of [[shifted(0),shifted(1000)],[shifted(1000),shifted(0)]])
    assert.deepEqual(cycle(windows),{start:time-5*day+1000,end:time+1});
  assert.equal(cycle([shifted(0),shifted(1001)]),null);
  assert.equal(cycle([shifted(0),shifted(-1000),shifted(1000)]),null);
});

test('one snapshot serves every period, cutting exactly at the rolling boundary before grouping',async t=>{
  const f=await fixture(t), before=now-86400000;
  const times=[+new Date(2024,1,29),earlier,before-1,before,before+1,+new Date(2026,0,3),now,now+1];
  await f.log(1,header(1)+times.map((at,i)=>response(1,i,{at})).join(''),'2024-02-29');
  const scan=await scanOverview({directory:f.directory,now});
  const read=(period,dates)=>currentOverview(scan,now,123,{period,...dates});
  for (const [period,count,grain] of [['today',2,'quarter'],['24h',4,'quarter'],['yesterday',3,'quarter'],
    ['week',5,'hour'],['month',5,'hour'],['7',6,'hour'],['30',6,'day'],['all',7,'month']]) {
    const r=read(period);
    assert.equal(r.grain,grain,period);
    assert.equal(r.rows.reduce((n,r)=>n+r.count,0),count,period);
    assert.equal(r.rows.reduce((n,r)=>n+r.total,0),count*18,period);
    assert.equal(r.rows.reduce((n,r)=>n+r.bands.flat().reduce((q,b)=>q+b.count,0),0),count,period);
  }
  assert.equal(read('24h').rows[0].minute,15);
  assert.equal(read('cycle').unavailable,true);
  assert.equal(read('custom',{from:'2024-02-29',to:'2024-02-29'}).rows[0].count,1);
  assert.equal(read('custom',{from:'2024-02-30',to:'2024-02-29'}).unavailable,true);
});
test('large overviews coarsen time buckets before discarding valid model totals',()=>{
  const responses=Array.from({length:1800},(_,i)=>({at:new Date(now-Math.floor(i/15)*3600000).toISOString(),
    model:'gpt-'+(i%15),usage:{input:10,output:3,total:13}}));
  const data=currentOverview({responses},now);
  assert.equal(data.grain,'day');
  assert.equal(data.coarsened,true);
  assert.equal(data.limited,false);
  assert.equal(data.rows.reduce((n,r)=>n+r.count,0),1800);
});

test('thread gaps follow affected intervals through summary, pricing and the isolated bridge',async()=>{
  for (const speed of [false,true]) {
    const ledger=new Ledger(id(1),{localStats:true,speed,modelCache:false});
    ledger.ingest(header(1));
    const yesterday=now-86400000;
    for(const at of [now,yesterday]) ledger.ingest(request(String(at),{},at));
    ledger.ingest(request('replay'));
    ledger.ingest(request('replay',{model:'different'}));
    const query={scope:'thread',period:'today',compare:true,includeAgents:false};
    const view=()=>{
      const detail=ledger.view({from:'2026-01-03'}).localStats;
      const report=currentOverview(ledger.analysis,now,0,query);
      assert.deepEqual([detail.conflicts,detail.excluded,detail.unplaced],[report.conflicts,report.excluded,report.unplaced]);
      assert.equal(report.rows[0].count,1);
      assert.equal(report.previous.rows[0].count,1);
      return report;
    };
    let report=view();
    assert.deepEqual([report.limited,report.conflicts,report.excluded,report.skipped],[true,1,1,0]);
    assert.equal(report.previous.limited,false);
    ledger.ingest(request('bad',{thread_id:null},yesterday));
    ledger.ingest(request('invalid',{usage:null},yesterday));
    report=view();
    assert.deepEqual([report.excluded,report.previous.limited,report.previous.excluded,report.previous.conflicts],[1,true,2,0]);
    assert.equal(ledger.view({to:'2026-01-02'}).localStats.excluded,2);
    const prior=currentOverview(ledger.analysis,now,0,{...query,period:'yesterday'});
    assert.deepEqual([prior.excluded,prior.limited,prior.previous.limited],[2,true,false]);
    const older=currentOverview(ledger.analysis,now,0,{...query,period:'custom',from:'2026-01-01',to:'2026-01-01'});
    assert.equal(older.limited,false);
    ledger.ingest(request('missing').replace(new Date(now).toISOString(),'missing'));
    report=view();
    assert.deepEqual([report.unplaced,report.previous.unplaced],[1,1]);
    const unknown=currentOverview(ledger.analysis,now,0,{...query,period:'custom',from:'2026-01-01',to:'2026-01-01'});
    assert(unknown.limited && unknown.previous.limited);
    let clean;
    const widget=new IsolatedWidget(null);
    widget.evaluate=expr=>{
      assert.doesNotMatch(expr,/PRIVATE|secret-|turn-|00000000-|excludedAt/);
      clean=JSON.parse('['+expr.split('?.overview?.(')[1].slice(0,-1)+']')[1];
      return true;
    };
    await widget.overview(1,priceOverview(report,{rates:{},threshold:10}),1);
    for (const [r,count] of [[clean,1],[clean.previous,2]]) {
      assert.equal(r.limited,true);
      assert.equal(r.excluded,count);
      assert.equal(r.unplaced,1);
    }
  }
});

test('only a matching live ledger may replace a coarse parent flag, never a child or file gap',async t=>{
  const {Tail}=await import('../src/telemetry.mjs');
  const f=await fixture(t),cache=memoryCache();
  const parent=header(1)+request('a')+request('b')+request('b',{model:'different'});
  const main=await f.log(1,parent),sub=spawn(2,1)+response(2,'one');
  const child=await f.log(2,sub);
  const tail=new Tail(main,id(1),{localStats:true});
  await tail.refresh();
  const read=()=>scanOverview({directory:f.directory,now,cache});
  for (let n=0;n<2;n++){
    const data=await read();
    assert.equal(data.limited,true);
    assert.equal(descendants(data,id(1)).limited,true);
    assert.equal(descendants(data,id(1),tail).limited,false);
    assert.doesNotMatch(JSON.stringify([...cache.entries]),/tailVersion|excludedAt|PRIVATE/);
  }
  assert.equal(cache.hits,2);
  await writeFile(child,sub+response(2,'bad',{owner:null}));
  assert.equal(descendants(await read(),id(1),tail).limited,true);
  await writeFile(child,sub);
  await writeFile(main,parent+request('c'));
  assert.equal(descendants(await read(),id(1),tail).limited,true);
  await tail.refresh();
  await writeFile(main,parent+request('c')+'unfinished');
  assert.equal(descendants(await read(),id(1),tail).limited,true);
});

test('ordinary usage excludes checkpoints without treating a verified retraction as a lost response',()=>{
  const ledger=new Ledger(id(1),history);
  for (const line of [header(1),request('own'),request('checkpoint'),
    row('compacted',{compaction_response_id:'secret-checkpoint'})])ledger.ingest(line);
  const detail=ledger.view({}).localStats;
  const report=currentOverview(ledger.analysis,now,0,{scope:'thread',period:'today'});
  assert.deepEqual([report.rows[0].count,report.excluded,report.limited],[1,1,false]);
  assert.deepEqual([detail.total.count,detail.excluded,detail.limited],[1,1,false]);
});

test('the live thread remains authoritative for dated gaps when a verified child tree is attached',async t=>{
  const {cp,rm}=await import('node:fs/promises');
  const f=await fixture(t),src=join(f.root,'src'),rt=join(f.root,'.runtime');
  for (const path of [src,rt]) f.cleanup.push(()=>rm(path,{recursive:true,force:true,maxRetries:4}));
  await cp(new URL('../src/',import.meta.url),src,{recursive:true});
  await mkdir(rt);await grantFixture(rt);
  const {watch}=await import(pathToFileURL(join(src,'runner.mjs')));
  await f.log(1,header(1)+request('good')+request('replay')+request('replay',{model:'different'})+
    request('past',{},now-86400000));
  await f.log(2,spawn(2,1)+response(2,'child'));
  const settings={...defaults,priceUpdates:false,quota:false,includeAgents:true};
  let step=0,pulses=0;
  t.mock.method(Date,'now',()=>now);
  await watch({generation:1,config:{privacy:optedIn},cdp:{open:true},
    pulse(){
      assert(++pulses<250,'thread view did not settle at step '+step);
      return {generation:1,epoch:1,transitions:0,mounted:true,active:true,settings,id:id(1),kind:'composer',
        composerMounted:true,overview:{scope:'thread',period:step===2?'yesterday':'today',compare:true,
          ticket:step+1,scan:1,includeAgents:step!==0},action:step===3?'remove':null};
    },
    waitForOverview(){return delay(5);},
    async update(){return true;},
    async overview(ticket,data){
      assert.equal(ticket,step+1);
      assert.equal(data.rows.reduce((n,row)=>n+row.count,0),step===1?2:1);
      assert.deepEqual([data.limited,data.excluded,data.conflicts],step===2?[false,0,0]:[true,1,1]);
      assert.deepEqual([data.previous.limited,data.previous.excluded],[false,0]);
      assert.doesNotMatch(JSON.stringify(data),/PRIVATE|secret-|excludedAt|00000000-/);
      step++;
      return true;
    }
  },{switches:0,reloads:0},f.directory);
  assert.equal(step,3);
});

test('previous periods compare exact progress before grouping and do not double-count boundaries',()=>{
  const at=(day,hour=0)=>+new Date(2026,0,day,hour,0,0,0);
  const sample=ms=>({at:new Date(ms).toISOString(),model:'alpha',effort:'high',usage:{input:2,output:1,total:3,cached:1}});
  const time=at(3,13)+412,empty={responses:[]},run=(period,compare=true)=>
    currentOverview(empty,time,123,{period,compare});
  const day=86400000;
  for (const [period,start,end] of [
    ['today',at(2),at(2,13)+413],['yesterday',at(1),at(2)],['24h',time-day*2-1,time-day],
    ['week',at(-9),at(-4,13)+413],['3',at(-2),at(0,13)+413],['7',at(-10),at(-4,13)+413],
    ['30',at(-56),at(-27,13)+413],['month',+new Date(2025,11,1),+new Date(2025,11,3,13)+413]
  ]) {
    const current=run(period);
    assert.deepEqual([current.previous.start,current.previous.end],[start,end],period);
    assert(current.previous.end<=current.start);
    assert(!run(period,false).previous);
    const times=[...new Set([start-1,start,end-1,end,current.start,current.end-1,current.end])];
    const result=currentOverview({responses:times.map(sample)},time,123,{period,compare:true});
    const count=data=>data.rows.reduce((n,r)=>n+r.count,0);
    assert.equal(count(result.previous),2,period);
    assert.equal(count(result),2,period);
  }
  for(const period of ['all','custom','cycle'])assert(!run(period).previous);
  assert(!run('7','true').previous);
});

test('same scoped scan and price book feed both periods without changing current usage, tariff list or projection',async()=>{
  const old=new Date(now);old.setDate(old.getDate()-8);
  const sample=(date,model,agent)=>({at:date.toISOString(),model,effort:'high',agent,
    root:'PRIVATE',project:'PRIVATE',usage:{input:20,cached:10,output:2,total:22,write:0}});
  const analysis={responses:[sample(old,'alpha'),sample(old,'beta','PRIVATE'),sample(new Date(now),'alpha'),
    sample(new Date(now),'alpha','PRIVATE'),{...sample(old,'gamma'),conflict:true}]};
  const rates={short:{input:10,output:20,cached:1},long:{input:20,output:30,cached:2}};
  const book={rates:{alpha:rates,beta:rates},threshold:10};
  for(const scope of ['thread','device'])for(const includeAgents of [false,true]){
    const make=compare=>currentOverview(analysis,now,book.threshold,{scope,includeAgents,period:'7',compare});
    const query=make(true);
    const {previous,...rest}=priceOverview(query,book);
    assert.deepEqual(rest,priceOverview(make(false),book));
    assert.deepEqual(rest.pricing.rates.map(r=>r.model),['alpha']);
    assert.equal(previous.rows.reduce((s,r)=>s+r.count,0),includeAgents?2:1);
    assert.equal(rest.rows.reduce((s,r)=>s+r.count,0),includeAgents?2:1);
    assert.equal(previous.rows[0].cost.usd,rest.rows[0].cost.usd);
    assert.equal(previous.rows[0].cost.long,1);
    assert(!JSON.stringify(previous).includes('PRIVATE'));
    const newer=priceOverview(query,{...book,rates:{}}); // No old quotes mixed in after a refresh.
    assert([...newer.rows,...newer.previous.rows].every(r=>r.cost.priced===0&&r.cost.usd===null));
    let clean;
    const widget=new IsolatedWidget(null);
    widget.evaluate=expr=>{assert.doesNotMatch(expr,/PRIVATE/);
      clean=JSON.parse('['+expr.split('?.overview?.(')[1].slice(0,-1)+']')[1];return true;};
    const row={...previous.rows[0],file:'PRIVATE',model:'user-PRIVATE',cost:{...previous.rows[0].cost,value:'PRIVATE'}};
    await widget.overview(1,{...rest,previous:{...previous,id:'PRIVATE',rows:Array(1501).fill(row)}},9);
    assert.equal(clean.previous.limited,true);
    assert.equal(clean.previous.rows.length,1500);
    assert.equal(clean.previous.rows[0].model,null);
    assert.equal(clean.previous.rows[0].cost.usd,row.cost.usd);
    assert.equal(clean.limited,false);
    await widget.overview(1,{...rest,previous:{...previous,end:rest.start+1}},9);
    assert(!clean.previous);
  }
});

test('selected-day distributions clip the civil date to a rolling window and preserve the original book, filters and periods',async()=>{
  const day='2026-01-02',start=now-86400000;
  const item=(at,root,agent)=>({at:new Date(at).toISOString(),root,agent,model:'alpha',effort:'high',
    usage:{input:100,output:20,total:120,cached:10,write:0}});
  const data={responses:[item(start-1,'PRIVATE'),item(start,'first'),item(start+1,'first'),
    item(start+3000,'first','child'),item(now,'second'),item(now+1,'PRIVATE')]};
  const book={threshold:50,rates:{alpha:{short:{input:1,output:2,cached:.5},long:{input:10,output:20,cached:1}}}};
  const read=opts=>currentOverview(data,now,book.threshold,{scope:'device',period:'24h',compare:true,...opts});
  const selected=read({distributionDay:day}),{dayBreakdown:detail,...full}=priceOverview(selected,book);
  assert.deepEqual(full,priceOverview(read(),book));
  assert.equal(full.activeCount,2);
  assert.equal(full.previous.rows[0].count,1);
  assert.deepEqual([detail.day,detail.activeCount,detail.rows.length],[day,1,2]);
  assert.equal(detail.rows.reduce((n,r)=>n+r.total,0),360);
  assert.deepEqual(detail.rows.map(r=>r.cost.long).sort(),[1,2]);
  for(const r of detail.rows) {
    assert.deepEqual([r.day,r.activeModel,r.activeEffort,r.activePair],[day,1,1,1]);
    assert.equal(r.cost.usd,full.rows.find(p=>p.day===day && p.agent===r.agent).cost.usd);
  }
  assert(priceOverview(selected,{...book,rates:{}}).dayBreakdown.rows.every(r=>r.cost.usd===null));
  assert.equal(read({distributionDay:day,role:'agent'}).dayBreakdown.rows[0].count,1);
  const thread=read({scope:'thread',distributionDay:day,includeAgents:false}).dayBreakdown;
  assert.deepEqual([thread.activeCount,thread.rows.length,thread.rows[0].count],[1,1,2]);
  for(const distributionDay of ['2026-01-01','2026-01-04','2025-12-34','../PRIVATE',[],null])
    assert.deepEqual(read({distributionDay}),read());
  let clean;
  const widget=new IsolatedWidget(null);
  widget.evaluate=expr=>{
    assert.doesNotMatch(expr,/PRIVATE/);
    clean=JSON.parse('['+expr.split('?.overview?.(')[1].slice(0,-1)+']')[1];
    return true;
  };
  const row={...detail.rows[0],id:'PRIVATE',model:'user-PRIVATE',cost:{usd:1,raw:'PRIVATE'}};
  await widget.overview(1,{...full,dayBreakdown:{day,raw:'PRIVATE',rows:Array(1501).fill(row)}},1);
  assert.deepEqual([clean.limited,clean.dayBreakdown.limited,clean.dayBreakdown.rows.length],[false,true,1500]);
  assert.equal(clean.dayBreakdown.rows[0].model,null);
  assert.equal(clean.dayBreakdown.rows[0].cost.usd,1);
  for(const bad of ['2026-01-01','2026-01-04','2025-12-34','PRIVATE']) {
    await widget.overview(1,{...full,dayBreakdown:{...detail,day:bad}},1);
    assert(!clean.dayBreakdown);
  }
});

function memoryCache() {
  return {
    entries:new Map(),lookups:0,hits:0,writes:0,
    get(key,stamp) {
      this.lookups++;
      const entry=this.entries.get(key);
      if (entry?.stamp===stamp) { this.hits++; return entry; }
    },
    async replace(entries,signal) {
      signal?.throwIfAborted();
      this.entries=entries;
      this.writes++;
    }
  };
}

test('independent overview reads overlap in bounded batches, commit in scan order and drain on abort',async t=>{
  const {Tail}=await import('../src/telemetry.mjs');
  const f=await fixture(t),cache=memoryCache(),controller=new AbortController();
  for (let n=1;n<=9;n++) await f.log(n,header(n)+response(n,'a'));
  const original=Tail.prototype.refresh;
  let active=0,peak=0,cancel=false;
  const finished=[],release=Promise.withResolvers();
  t.mock.method(Tail.prototype,'refresh',async function(...args) {
    peak=Math.max(peak,++active);
    try {
      if (cancel) controller.abort();
      if (this.id===id(9)) await release.promise;
      const result=await original.apply(this,args);
      finished.push(this.id);
      return result;
    } finally {
      if (this.id===id(8)) release.resolve();
      active--;
    }
  });
  const scan=force=>scanOverview({directory:f.directory,cache,now,force,signal:controller.signal});
  const first=await scan(false);
  assert(peak>1 && peak<=4);
  assert(finished.indexOf(id(8))<finished.indexOf(id(9)));
  assert.deepEqual(first.responses.map(r=>r.owner),Array.from({length:9},(_,i)=>keyOf(9-i)));
  assert.deepEqual(await scan(false),first);
  assert.equal(finished.length,9);
  cancel=true;
  await assert.rejects(scan(true),{name:'AbortError'});
  assert.equal(active,0);
  assert.equal(cache.writes,2);
});

test('cache hits skip Tail for both ordinary logs and children, changed files and forced refresh re-read',async t=>{
  const {createHash}=await import('node:crypto');
  const {Tail}=await import('../src/telemetry.mjs');
  const reader=t.mock.method(Tail.prototype,'refresh');
  const f=await fixture(t), cache=memoryCache();
  const scan=(opts={})=>scanOverview({directory:f.directory,now,cache,...opts});
  const file=await f.log(1,header(1)+response(1,'a'));
  await f.archived(2,header(2,{source:{subagent:{}}})+response(2,'child'));
  const data=await scan();
  assert.deepEqual([data.files,data.skipped,data.otherAgents,data.limited,reader.mock.callCount()],[1,0,1,false,2]);
  const key=n=>createHash('sha256').update(id(n)).digest('hex');
  const stamp=cache.entries.get(key(1)).stamp;
  assert.match(stamp,/^[a-f0-9]{64}$/);
  assert.equal(cache.entries.get(key(2)).child,true);
  assert.deepEqual(cache.entries.get(key(2)).responses,[]);
  assert.doesNotMatch(JSON.stringify([...cache.entries]),/PRIVATE|secret|project|thread|rollout|jsonl|turn-|00000000-0000/);
  assert.deepEqual(await scan(),data);
  assert.deepEqual([cache.hits,reader.mock.callCount()],[2,2]);
  await writeFile(file,header(1)+response(1,'b',{input:100}));
  const changed=await scan();
  assert.equal(changed.responses[0].usage.input,100);
  assert.notEqual(cache.entries.get(key(1)).stamp,stamp);
  assert.deepEqual([cache.hits,reader.mock.callCount()],[3,3]);
  cache.entries.get(key(1)).responses=[]; // simulate bad metadata hit
  assert.deepEqual(await scan({force:true}),changed);
  assert.deepEqual([cache.lookups,reader.mock.callCount()],[6,5]);
});

test('cache is pruned for absent, ambiguous, hard-linked and oversized logs before lookup',async t=>{
  const f=await fixture(t), cache=memoryCache();
  const scan=()=>scanOverview({directory:f.directory,now,cache});
  const ordinary=await f.log(1,header(1)+response(1,'x'));
  const huge=await f.log(2,header(2)+response(2,'x'));
  await f.log(3,header(3)+response(3,'x'));
  await f.log(4,header(4)+response(4,'x'));
  assert.equal((await scan()).files,4);
  assert.equal(cache.entries.size,4);
  await f.cleanup.pop()(); // delete log 4
  await f.archived(3,header(3)+response(3,'duplicate'));
  await truncate(huge,256*1024*1024+1);
  const alias=join(f.root,'outside');
  await link(ordinary,alias);
  f.cleanup.push(()=>unlink(alias));
  const data=await scan();
  assert.deepEqual([data.files,data.skipped,data.limited,data.responses.length],[0,4,true,0]);
  assert.deepEqual([cache.lookups,cache.entries.size],[4,0]);
});

test('partial, mismatched and changing logs never produce a reusable entry',async t=>{
  const f=await fixture(t), cache=memoryCache();
  const {writeFileSync}=await import('node:fs');
  const path=await f.log(1,header(1)+response(1,'initial'));
  cache.get=()=>{writeFileSync(path,header(1)+response(1,'changed')+response(1,'later'));};
  const scan=()=>scanOverview({directory:f.directory,now,cache});
  assert.equal((await scan()).limited,true);
  assert.equal(cache.entries.size,0);
  cache.get=()=>undefined;
  await writeFile(path,header(1)+response(1,'a')+'{"type":');
  await f.log(2,header(22)+response(22,'wrong'));
  const data=await scan();
  assert.deepEqual([cache.entries.size,data.files,data.skipped,data.limited],[0,1,1,true]);
});

test('aborted scans never publish a partial cache, and a cache I/O failure preserves live statistics',async t=>{
  const f=await fixture(t), cache=memoryCache(), ctrl=new AbortController();
  await f.log(1,header(1)+response(1,'x'));
  const scan=signal=>scanOverview({directory:f.directory,now,cache,signal});
  const complete=await scan();
  cache.get=()=>ctrl.abort();
  await assert.rejects(scan(ctrl.signal),{name:'AbortError'});
  assert.equal(cache.writes,1);
  cache.get=cache.replace=()=>{throw Error('cache unavailable');};
  assert.deepEqual(await scan(),complete);
});

test('a new cache instance can reopen the scanner projection without reading unchanged logs',async t=>{
  const {OverviewCache}=await import('../src/overview-cache.mjs');
  const {Tail}=await import('../src/telemetry.mjs');
  const f=await fixture(t), first=new OverviewCache(f.root);
  await f.log(1,header(1)+response(1,'a',{cached:null}));
  await f.archived(2,header(2)+response(2,'b'));
  await f.log(3,header(3,{source:{subagent:{}}})+response(3,'child'));
  const scan=cache=>scanOverview({directory:f.directory,now,cache});
  const original=await scan(first);
  f.cleanup.push(()=>unlink(first.file));
  const reopened=new OverviewCache(f.root);
  assert.equal(await reopened.load(),true);
  const reader=t.mock.method(Tail.prototype,'refresh');
  assert.deepEqual(await scan(reopened),original);
  assert.equal(reader.mock.callCount(),0);
});

test('active conversations deduplicate verified roots across dates, models, efforts and nested archived agents',async t=>{
  const f=await fixture(t),cache=memoryCache();
  await f.log(1,header(1)+response(1,'a')+response(1,'a')+
    response(1,'prior',{at:now-3600000})+response(1,'b',{model:'beta',effort:'low'}));
  await f.log(2,spawn(2,1)+response(2,'child'));
  await f.archived(3,spawn(3,2)+response(3,'nested',{model:'beta'}));
  await f.log(4,header(4)+response(4,'early',{at:earlier}));
  await f.log(5,spawn(5,4)+response(5,'active',{effort:'low'}));
  await f.log(6,header(6)+response(6,'other',{model:'beta',effort:'low'}));
  await f.log(7,header(7)+response(7,'unknown',{model:'user-secret'}));
  await f.log(8,header(8)+response(8,'inactive',{at:earlier}));
  for(let i=0;i<2;i++) {
    const scan=await scanOverview({directory:f.directory,now,cache});
    const view=(opts={})=>currentOverview(scan,now,123,{period:'today',scope:'device',...opts});
    const all=view(),main=view({includeAgents:false});
    assert.deepEqual([all.files,all.agentCount,all.activeCount,main.activeCount],[5,3,4,3]);
    assert.deepEqual([view({period:'7'}).activeCount,view({period:'yesterday'}).activeCount],[5,0]);
    const counts=(report,model,effort,expected)=>{
      const rows=report.rows.filter(r=>r.model===model && r.effort===effort);
      assert(rows.length);
      for(const r of rows)assert.deepEqual([r.activeModel,r.activeEffort,r.activePair],expected);
    };
    counts(all,'alpha','high',[2,1,1]);
    counts(all,'alpha','low',[2,3,1]);
    counts(all,'beta','high',[2,1,1]);
    counts(all,'beta','low',[2,3,2]);
    counts(all,null,null,[1,1,1]);
    counts(main,'alpha','high',[1,1,1]);
    counts(main,'beta','low',[2,2,2]);
    const tree=descendants(scan,id(1));
    const direct=scan.responses.filter(r=>r.owner===keyOf(1)).map(({owner,root,...r})=>r);
    const current=currentOverview({responses:[...direct,...tree.responses]},now,123,{scope:'thread',period:'today'});
    assert.equal(current.activeCount,1);
    counts(current,'beta','high',[1,1,1]);
    assert.doesNotMatch(JSON.stringify([all,current]),/root|owner|PRIVATE|secret|[a-f0-9]{64}|00000000-0000/);
  }
  assert.doesNotMatch(JSON.stringify([...cache.entries]),/activeCount|activePair|activeModel|activeEffort/);
});

test('only accepted responses count after exact rolling cutoffs, exclusions and bucket coarsening',()=>{
  const r={at:new Date(now).toISOString(),model:'m',effort:'high',root:keyOf(1),
    usage:{input:0,cached:null,output:0,total:0}};
  const accepted=currentOverview({responses:[r,{...r,root:keyOf(2),at:new Date(now-86400000).toISOString()},
    {...r,root:keyOf(3),at:new Date(now-86400001).toISOString()},{...r,root:keyOf(4),conflict:true},
    {...r,root:keyOf(5),usage:{...r.usage,total:20}}]},now,123,{scope:'device',period:'24h'});
  assert.equal(accepted.activeCount,2);
  assert(accepted.rows.every(row=>row.activePair===2));
  const unknown=currentOverview({responses:[{...r,root:null}]},now,123,{scope:'device'});
  assert.equal(unknown.activeCount,null);
  assert.equal(unknown.rows[0].activePair,null);
  const many=Array.from({length:1800},(_,i)=>({...r,at:new Date(now-Math.floor(i/15)*3600000).toISOString(),
    model:'m'+i%15,root:keyOf(i%4)}));
  const coarse=currentOverview({responses:many},now,123,{scope:'device'});
  assert.equal(coarse.grain,'day');
  assert.equal(coarse.activeCount,4);
  assert(coarse.rows.every(r=>r.activePair===4));
});

test('month progress clips to leap and common February, custom periods are adjacent civil days',()=>{
  const prior=(at,query)=>currentOverview({responses:[]},+at,0,{compare:true,...query}).previous;
  for (const [year,month,day,cut] of [[2024,2,29,false],[2024,2,30,true],[2025,2,29,true],[2026,4,31,true]]) {
    const result=prior(new Date(year,month,day,17,22),{period:'month'});
    assert.deepEqual([result.start,result.end],[+new Date(year,month-1,1),
      cut?+new Date(year,month,1):+new Date(year,month-1,day,17,22)+1]);
  }
  const result=prior(new Date(2026,3,1),{period:'custom',from:'2026-03-10',to:'2026-03-08'});
  assert.deepEqual([result.start,result.end],[+new Date(2026,2,5),+new Date(2026,2,8)]);
  const clipped=prior(new Date(2026,3,3,9),{period:'custom',from:'2026-04-02',to:'2026-04-03'});
  assert.deepEqual([clipped.start,clipped.end],[+new Date(2026,2,31),+new Date(2026,3,1,9)+1]);
  for (const at of [new Date(2026,3,3),new Date(2026,3,3,9,23),new Date(2026,3,3,23,59,59,999)]) {
    assert.deepEqual(prior(at,{period:'custom',from:'2026-04-03',to:'2026-04-03'}),prior(at,{period:'today'}));
  }
});

test('only safe project basenames reach memory and hashes use a domain-separated normalized path',()=>{
  assert.equal(projectKey('C:/Work/Alpha/'),createHash('sha256').update('project:c:\\work\\alpha').digest('hex'));
  assert.equal(projectKey('c:\\Work\\ALPHA'),projectKey('C:/Work/Alpha/'));
  assert.equal(projectKey(null),null);
  assert.equal(projectKey('relative'),null);
  assert.equal(safeProjectLabel('C:/Work/示例 Alpha.2_-3/'),'示例 Alpha.2_-3');
  for (const name of ['','C:\\',homedir(),'C:\\Windows\\Temp',join('C:/','Users','Example'),'C:\\Program Files\\Apps',
    ...['a'.repeat(41),id(2),'feDabC0123456789','log12345678','acCTs','sk-local','myKey','TokenA','orgA',
      'User-1','session','account-2','a+b','d:e','name@domain','a\u202eb'].map(n=>'C:/Work/'+n)])
    assert.equal(safeProjectLabel(name),null);
});

test('device projects follow verified roots across models, cache restarts and revocation without multiplying time buckets',async t=>{
  const {OverviewCache}=await import('../src/overview-cache.mjs');
  const {readFile}=await import('node:fs/promises');
  const {Tail}=await import('../src/telemetry.mjs');
  const f=await fixture(t),first=new OverviewCache(f.root);
  const path='C:/HiddenParent/示例 Alpha';
  await f.log(1,header(1,{cwd:path})+response(1,'one')+response(1,'b',{model:'beta'}));
  await f.log(2,spawn(2,1,{cwd:'C:/HiddenParent/ChildName'})+response(2,'child'));
  await f.archived(3,header(3,{cwd:path+'/'})+response(3,'three',{effort:'low'}));
  await f.log(4,header(4,{cwd:'C:/HiddenParent/acct4'})+response(4,'four'));
  await f.log(5,header(5,{cwd:'C:/HiddenParent/LargeHeader',instructions:'x'.repeat(5000)})+response(5,'five'));
  const scan=cache=>scanOverview({directory:f.directory,now,cache});
  const view=(s,opts)=>currentOverview(s,now,100,{scope:'device',...opts});
  const original=await scan(first);
  const disk=await readFile(first.file,'utf8');
  f.cleanup.push(()=>unlink(first.file).catch(e=>{if(e.code!=='ENOENT')throw e;}));
  assert.match(disk,/^[\x00-\x7f]+$/);
  assert.doesNotMatch(disk,/Alpha|PRIVATE|LargeHeader|HiddenParent|ChildName|acct4/);
  assert(disk.includes(projectKey(path)));
  assert(!disk.includes(projectKey('C:/HiddenParent/ChildName')));
  assert.doesNotMatch(JSON.stringify(original),/示例|HiddenParent|Alpha|ChildName/);
  assert.equal(view(original).projects.length,3);
  assert(!view(original,{scope:'thread'}).projects);
  const reopened=new OverviewCache(f.root);
  assert(await reopened.load());
  const reader=t.mock.method(Tail.prototype,'refresh');
  const hot=await scan(reopened);
  assert.equal(reader.mock.callCount(),0);
  const data=view(hot);
  assert.equal(data.projects.filter(p=>p.label===null).length,2);
  const id=data.projects.find(p=>p.label==='示例 Alpha').id;
  const slices=data.byProject.filter(p=>p.projectId===id);
  assert.equal(data.rows.length,4);
  assert.equal(data.rows.find(r=>!r.agent && r.model==='alpha' && r.effort==='high').projectId,null);
  assert.equal(slices.length,3);
  assert.equal(slices.reduce((n,p)=>n+p.count,0),4);
  const match=slices.find(r=>r.model==='alpha' && r.effort==='high');
  assert.deepEqual([match.activeCount,match.activeModel,match.activeEffort,match.activePair],[2,2,1,1]);
  assert.equal(view(hot,{includeAgents:false}).byProject.reduce((n,p)=>n+p.count,0),5);
  const quoted=priceOverview(data,{threshold:100,rates:{alpha:{short:{input:2,cached:1,output:3}}}});
  assert.equal(quoted.byProject.reduce((n,p)=>n+p.cost.priced,0),5);
  let clean;
  const widget=new IsolatedWidget(null);
  widget.evaluate=expr=>{
    assert.doesNotMatch(expr,/PRIVATE|HiddenParent|ChildName|acct4|LargeHeader|[a-f0-9]{64}/);
    clean=JSON.parse('['+expr.split('?.overview?.(')[1].slice(0,-1)+']')[1];return true;
  };
  quoted.projects.push({id:'p65',label:'PRIVATE'},{id:'p64',label:'c:/PRIVATE'},{id:'p63',label:'user-PRIVATE'});
  quoted.byProject.push({projectId:'p65',model:'../PRIVATE',file:'PRIVATE',cost:{usd:'PRIVATE'}});
  await widget.overview(3,quoted,5);
  assert.equal(clean.projects.length,5);
  assert.deepEqual(clean.projects.slice(-2).map(p=>p.label),[null,null]);
  assert.equal(clean.byProject.at(-1).projectId,null);
  const clearing=reopened.clear();
  assert(view(hot).projects.every(p=>p.label===null));
  assert(await clearing);
  await first.close();
  assert(view(original).projects.every(p=>p.label===null));
});

test('one scan reprojects a mixed time bucket before grouping, comparing and pricing, then clears to the original totals',async t=>{
  const f=await fixture(t),cache=memoryCache();
  for (const [n,name,input] of [[1,'Alpha',100],[2,'Beta',200]]) {
    const data=(at,input)=>response(n,'r'+at,{at,input,output:0,cached:0});
    await f.log(n,header(n,{cwd:'C:/HiddenParent/'+name})+data(now-86400000,input/10)+data(now,input));
  }
  const load=()=>scanOverview({directory:f.directory,now,cache});
  const scan=await load();
  const query={scope:'device',period:'today',compare:true};
  const read=(opts={},source=scan)=>currentOverview(source,now,150,{...query,...opts});
  const all=read(), {projectSnapshot}=all;
  assert(Number.isSafeInteger(projectSnapshot) && projectSnapshot>0);
  assert.equal(all.rows.length,1);
  assert.deepEqual([all.rows[0].projectId,all.rows[0].count,all.rows[0].total,all.activeCount],[null,2,300,2]);
  assert.equal(all.previous.rows[0].total,30);
  const choose=name=>({projectSnapshot,projectId:all.projects.find(p=>p.label===name).id});
  const a=choose('Alpha'),b=choose('Beta');
  const book={threshold:150,rates:{alpha:{short:{input:1,output:1},long:{input:2,output:2}}}};
  const multi=read({period:'7'}),dayQuery=read({period:'7',distributionDay:'2026-01-03'});
  const {dayBreakdown:daily,...untouched}=priceOverview(dayQuery,book);
  assert.deepEqual(untouched,priceOverview(multi,book));
  assert.deepEqual(daily.byProject,priceOverview(all,book).byProject);
  assert.equal(daily.rows[0].count,2);
  assert.equal(daily.rows[0].projectId,null,'a mixed hourly bucket cannot be used to infer project shares');
  for(const [selection,total,usd] of [[a,100,.0001],[b,200,.0004]]) {
    const value=read(selection);
    assert.deepEqual(value.projects,all.projects);
    assert.equal(value.projectId,selection.projectId);
    assert.equal(value.projectSnapshot,projectSnapshot);
    assert.equal(value.rows.length,1);
    const row=value.rows[0];
    assert.deepEqual([row.day,row.hour,row.minute,row.model,row.effort,row.total,row.projectId],
      ['2026-01-03',17,15,'alpha','high',total,selection.projectId]);
    assert.deepEqual([value.activeCount,row.activeModel,row.activeEffort,row.activePair],[1,1,1,1]);
    assert.deepEqual(value.byProject.map(r=>[r.projectId,r.total]),[[selection.projectId,total]]);
    assert.deepEqual(value.previous.rows.map(r=>r.total),[total/10]);
    const priced=priceOverview(value,book);
    assert.deepEqual([priced.rows[0].cost.usd,priced.byProject[0].cost.usd,priced.previous.rows[0].cost.usd],
      [usd,usd,total/10/1e6]);
    assert.equal(priced.rows[0].cost.long,Number(total>150));
    const refreshed=priceOverview(read(selection),{...book,rates:{}});
    assert.equal(refreshed.projectSnapshot,projectSnapshot);
    assert([...refreshed.rows,...refreshed.previous.rows,...refreshed.byProject].every(r=>r.cost.usd===null));
  }
  assert.deepEqual(read({projectSnapshot}),all);
  for(const invalid of [{projectId:a.projectId},{...a,projectSnapshot:String(projectSnapshot)},
      {...a,projectId:'p65'},{...a,projectId:'p3'},{...a,projectId:'Alpha'},{...a,projectId:'?'}])
    assert.deepEqual(read(invalid),all);
  const empty=read({...a,period:'custom',from:'2026-01-01',to:'2026-01-01'});
  assert.deepEqual([empty.projectId,empty.activeCount,empty.rows.length,empty.byProject.length],[a.projectId,0,0,0]);
  assert.deepEqual(empty.projects,[{id:a.projectId,label:'Alpha'}]);
  const current=read({...a,scope:'thread'});
  assert.equal(current.projectId,undefined);
  assert.equal(current.projectSnapshot,undefined);
  assert.equal(current.rows[0].total,300);
  assert.deepEqual([cache.writes,cache.lookups],[1,2]);
  assert.doesNotMatch(JSON.stringify([...cache.entries]),/projectSnapshot|projectId|HiddenParent|Alpha|Beta/);
  const next=await load();
  assert.equal(cache.hits,2);
  const stale=read(a,next);
  assert.notEqual(stale.projectSnapshot,projectSnapshot);
  assert.deepEqual([stale.projectId,stale.rows[0].total,stale.previous.rows[0].total],[undefined,300,30]);
  assert.deepEqual(stale,read({},next));
  assert.doesNotMatch(JSON.stringify([all,read(a),read(b)]),/PRIVATE|HiddenParent|secret-|[a-f0-9]{64}|00000000-0000/);

  let clean;
  const widget=new IsolatedWidget(null);
  widget.evaluate=expr=>{
    assert.doesNotMatch(expr,/PRIVATE|HiddenParent|secret-|[a-f0-9]{64}|00000000-0000/);
    clean=JSON.parse('['+expr.split('?.overview?.(')[1].slice(0,-1)+']')[1];return true;
  };
  await widget.overview(1,priceOverview(read(b),book),5);
  assert.deepEqual([clean.projectSnapshot,clean.projectId,clean.projects,clean.rows[0].total,clean.previous.rows[0].total],
    [projectSnapshot,b.projectId,all.projects,200,20]);
  await widget.overview(2,empty,5);
  assert.deepEqual([clean.projectSnapshot,clean.projectId,clean.projects,clean.byProject],[projectSnapshot,a.projectId,empty.projects,[]]);
  for (const bad of [0,-1,1.5,'PRIVATE',Number.MAX_SAFE_INTEGER+1,undefined]) {
    await widget.overview(3,{...all,projectId:a.projectId,projectSnapshot:bad,coarsened:'PRIVATE'},5);
    assert.equal(clean.projectSnapshot,undefined);
    assert.equal(clean.projectId,undefined);
    assert.equal(clean.coarsened,undefined);
    assert.deepEqual(clean.projects,all.projects);
  }
  await widget.overview(4,{...all,projectId:'p65',coarsened:true,
    rows:Array(1501).fill(all.rows[0]),byProject:Array(1501).fill(all.byProject[0])},5);
  assert.equal(clean.projectId,undefined);
  assert.deepEqual([clean.rows.length,clean.limited,clean.coarsened,clean.projectLimited,clean.byProject],[1500,true,true,true,undefined]);
});

test('a stale child scan keeps its actual success timestamp when the current thread is reprojected',async t=>{
  const {cp,rm,readFile}=await import('node:fs/promises');
  const f=await fixture(t),src=join(f.root,'src'),rt=join(f.root,'.runtime');
  for (const path of [src,rt]) f.cleanup.push(()=>rm(path,{recursive:true,force:true,maxRetries:4}));
  await cp(new URL('../src/',import.meta.url),src,{recursive:true});
  await mkdir(rt);await grantFixture(rt);
  await f.log(1,header(1)+response(1,'main'));
  await f.log(2,spawn(2,1)+response(2,'child'));
  // Only the periodic directory refresh fails. The live primary ledger stays available.
  const file=join(src,'overview.mjs');
  await writeFile(file,(await readFile(file,'utf8')).replace('export async function scanOverview(',
    'let first=true;export async function scanOverview(opts){if(!first)throw Error("TEST_BUSY");first=false;return realScan(opts);}\nasync function realScan('));
  const {watch}=await import(pathToFileURL(join(src,'runner.mjs')));
  let clock=now,pulses=0,done=false;
  t.mock.method(Date,'now',()=>clock);
  const settings={...defaults,priceUpdates:false,quota:false,includeAgents:true};
  await watch({generation:1,config:{privacy:optedIn},cdp:{open:true},
    pulse(){
      assert(++pulses<150,'missing retry result');
      return {generation:1,epoch:1,id:id(1),kind:'composer',transitions:0,mounted:true,active:true,settings,
        overview:{scope:'thread',period:'7',scan:1,ticket:1,includeAgents:true},action:done?'remove':null};
    },
    waitForOverview(){return delay(5);},async update(){return true;},
    async overview(ticket,data){
      assert.equal(ticket,1);
      assert.equal(data.rows.reduce((n,r)=>n+r.total,0),36);
      if(data.stale){
        assert.equal(Date.parse(data.at),now);
        assert.equal(data.end,clock+1);
        done=true;
      }else if(clock===now)clock+=16000;
      return true;
    }
  },{switches:0,reloads:0},f.directory);
  assert(done);
});

test('only a periodic refresh of the same device job keeps a verified project mapping',async t=>{
  const {cp,rm}=await import('node:fs/promises');
  const f=await fixture(t),src=join(f.root,'src'),rt=join(f.root,'.runtime');
  for (const path of [src,rt]) f.cleanup.push(()=>rm(path,{recursive:true,force:true,maxRetries:4}));
  await cp(new URL('../src/',import.meta.url),src,{recursive:true});
  await mkdir(rt);await grantFixture(rt);
  const {watch}=await import(pathToFileURL(join(src,'runner.mjs')));
  const log=(n,drive,input)=>header(n,{cwd:drive+':/HiddenParent/Shared'})+
    response(n,'past',{at:now-86400000,input:input/10,cached:0,output:0})+
    response(n,'now',{input,cached:0,output:0});
  const first=await f.log(1,log(1,'C',100)),second=await f.log(2,log(2,'D',200));
  let clock=now,step=0,pulses=0,epoch=1;
  t.mock.method(Date,'now',()=>clock);
  const settings={...defaults,priceUpdates:false,quota:false,includeAgents:false};
  let req={scope:'device',period:'today',compare:true,scan:1,ticket:1};
  const select=(data,total)=>({projectSnapshot:data.projectSnapshot,
    projectId:data.byProject.find(r=>r.total===total).projectId});
  await watch({generation:1,config:{privacy:optedIn},cdp:{open:true},
    pulse(){
      assert(++pulses<300,'device refresh did not settle at step '+step);
      return {generation:1,epoch,transitions:0,mounted:true,active:true,settings,overview:req,
        action:step===7?'remove':null};
    },
    waitForOverview(){return delay(5);},
    async overview(ticket,data,binding){
      assert.equal(ticket,req.ticket);
      assert.equal(binding,epoch);
      assert.deepEqual(data.projects.map(p=>p.label),['Shared','Shared']);
      const total=[300,100,110,330,330,330,330][step];
      assert.deepEqual(data.rows.map(r=>r.total),[total]);
      assert.deepEqual(data.previous.rows.map(r=>r.total),[total/10]);
      if (step===0) {
        req={...req,...select(data,100),ticket:2};
      } else if (step===1 || step===2) {
        assert.deepEqual([data.projectSnapshot,data.projectId],[req.projectSnapshot,req.projectId]);
        if (step===1) {
          // Reverse discovery order and replace both amounts. Only the
          // normalized directory digest can distinguish these two names.
          await writeFile(first,log(1,'D',210));
          await writeFile(second,log(2,'c',110));
        } else {
          // Same label and same thread as before, different root directory.
          await writeFile(second,log(2,'E',120));
        }
        clock+=16000;
      } else {
        assert.notEqual(data.projectSnapshot,req.projectSnapshot);
        assert.equal(data.projectId,undefined);
        if (step===3) req={...req,ticket:3}; // Replaying the expired selection cannot revive it.
        if (step===4) req={...req,...select(data,120),ticket:4,scan:4,force:true};
        if (step===5) {epoch++;req={...req,...select(data,120),ticket:5,force:false};}
      }
      step++;
      return true;
    }
  },{switches:0,reloads:0},f.directory);
  assert.equal(step,7);
});

test('same project names stay distinct, child usage follows the root and unknown roots never join a named filter',async t=>{
  const f=await fixture(t);
  const here='D:/HiddenParent/Shared',other='E:/HiddenParent/Shared';
  await f.log(1,header(1,{cwd:here})+response(1,'first')+response(1,'early',{at:now-3600000}));
  await f.archived(2,header(2,{cwd:here})+response(2,'second',{effort:'low'}));
  await f.log(3,header(3,{cwd:other})+response(3,'other'));
  await f.log(4,spawn(4,1,{cwd:other})+response(4,'child',{model:'beta'}));
  await f.log(5,spawn(5,4,{cwd:other})+response(5,'nested')+response(5,'past',{at:now-86400000}));
  await f.log(6,header(6)+response(6,'unknown'));
  const scan=await scanOverview({directory:f.directory,now});
  const view=opts=>currentOverview(scan,now,100,{scope:'device',period:'today',compare:true,...opts});
  const all=view();
  assert.deepEqual(all.projects.map(p=>p.label),['Shared','Shared']);
  assert.equal(all.projectUnknown,true);
  assert.equal(all.byProject.find(p=>p.projectId===null).count,1);
  const projectId=all.byProject.find(p=>p.model==='beta').projectId;
  const filter={projectId,projectSnapshot:all.projectSnapshot};
  const chosen=view(filter);
  assert.equal(chosen.projectUnknown,undefined);
  assert.deepEqual([chosen.activeCount,chosen.agentCount,chosen.previous.activeCount,chosen.previous.agentCount],[2,2,1,1]);
  assert.equal(chosen.rows.reduce((n,r)=>n+r.count,0),5);
  assert(chosen.rows.every(r=>r.projectId===projectId));
  const children=chosen.rows.filter(r=>r.agent);
  assert.equal(children.length,2);
  assert(children.every(r=>r.activeEffort===1 && r.activePair===1));
  assert.equal(children.find(r=>r.model==='alpha').activeModel,2);
  const main=view({...filter,includeAgents:false});
  assert.deepEqual([main.agentCount,main.activeCount,main.previous.activeCount],[0,2,0]);
  assert.equal(main.rows.reduce((n,r)=>n+r.count,0),3);
  assert(main.rows.every(r=>!r.agent));
  const separate=view({...filter,projectId:all.projects.find(p=>p.id!==projectId).id});
  assert.deepEqual([separate.rows.length,separate.rows[0].count,separate.agentCount,separate.activeCount],[1,1,0,1]);
  assert.deepEqual(view(),all);
});

test('the project table caps labels at 64 without multiplying quarter-hour rows or losing totals',async t=>{
  const f=await fixture(t);
  for(let i=1;i<=65;i++){
    const timeline=Array.from({length:24},(_,n)=>response(i,'slot'+n,{at:now-n*900000})).join('');
    await f.log(i,header(i,{cwd:'D:/Examples/App-'+i})+timeline);
  }
  const scan=await scanOverview({directory:f.directory,now});
  const report=currentOverview(scan,now,0,{scope:'device',period:'today'});
  assert.equal(report.limited,false);
  assert.equal(report.grain,'quarter');
  assert.equal(report.rows.length,24);
  assert.equal(report.projects.length,64);
  assert.equal(report.projectLimited,true);
  assert.equal(report.projectUnknown,undefined);
  assert.equal(report.coarsened,undefined);
  assert.equal(report.byProject.length,65);
  assert.equal(report.byProject.filter(r=>r.projectId===null).length,1);
  assert.equal(report.byProject.reduce((n,r)=>n+r.count,0),65*24);
  assert.equal(report.rows.reduce((n,r)=>n+r.count,0),65*24);
  const selected=currentOverview(scan,now,0,{scope:'device',period:'today',projectId:'p64',projectSnapshot:report.projectSnapshot});
  assert.equal(selected.rows.reduce((n,r)=>n+r.count,0),24);
  assert.equal(selected.projects.length,64);
  assert.equal(selected.projectLimited,true);
});

test('a full project distribution is never presented as complete and still permits exact reprojection',async t=>{
  const f=await fixture(t);
  for (const n of [1,2]) {
    const rows=Array.from({length:751},(_,i)=>response(n,'slot'+i,{model:'m'+i})).join('');
    await f.log(n,header(n,{cwd:'D:/Examples/App-'+n})+rows);
  }
  const scan=await scanOverview({directory:f.directory,now});
  const query={scope:'device',period:'today'};
  const all=currentOverview(scan,now,0,query);
  assert.deepEqual([all.rows.length,all.limited,all.projectLimited,all.byProject,all.projects.length],
    [751,false,true,undefined,2]);
  assert(all.rows.every(r=>r.count===2 && !Object.hasOwn(r,'projectId')));
  const part=currentOverview(scan,now,0,{...query,projectId:'p1',projectSnapshot:all.projectSnapshot});
  assert.equal(part.byProject.length,751);
  assert(part.rows.every(r=>r.count===1 && r.projectId==='p1'));
});

test('old and segmented rollouts share response deduplication across dates, requests and cache hits',async t=>{
  const {log,directory}=await fixture(t);
  const first=response(1,'first',{at:now-5000});
  await log(1,header(1)+response(1,'checkpoint',{at:now-6000})+first,'2026-01-01');
  const name=n=>'rollout-2026-01-03T00-00-0'+n+'-'+id(1)+'_'+id(n)+'.jsonl';
  const cumulative={input_tokens:1000,cached_input_tokens:800,output_tokens:100,total_tokens:1100};
  const snapshot=row('event_msg',{type:'token_count',info:{total_token_usage:cumulative}});
  await log(1,header(1)+first+row('compacted',{compaction_response_id:'secret-checkpoint'})+
    response(1,'second')+snapshot+snapshot,'2026-01-03',name(2));
  let saved=new Map();
  const cache={get:(k,s)=>saved.get(k)?.stamp===s?saved.get(k):null,replace:m=>{saved=m;}};
  for (const options of [{cache},{cache},{requests:true}]) {
    const result=await scanOverview({directory,now,...options});
    assert.equal(result.skipped,0);
    assert.equal(result.files,1);
    assert.equal(result.responses.length,2);
    assert.equal(result.responses.reduce((n,r)=>n+r.usage.total,0),36);
  }
  await log(1,header(1)+response(1,'third',{at:now+1}),'2026-01-03',name(3));
  assert.equal((await scanOverview({directory,now,cache})).responses.length,3);
  await log(1,header(2)+response(1,'wrong'),'2026-01-03',name(4));
  assert.equal((await scanOverview({directory,now,cache})).responses.length,0);
});

test('compressed history, mixed rotations, verified children and cache identity survive recompression',async t=>{
  const f=await fixture(t),cache=memoryCache();
  const scan=(extra={})=>scanOverview({directory:f.directory,now,cache,...extra});
  const name=n=>'rollout-2026-01-03T12-00-00-'+id(n)+'.jsonl.zst';
  const first=header(1)+response(1,'before');
  await f.log(1,first);
  assert.equal((await scan()).responses.length,1);
  await f.cleanup.pop()();
  const zipped=await f.log(1,zstdCompressSync(first),undefined,name(1));
  await f.log(1,first+response(1,'after'),undefined,
    'rollout-2026-01-03T13-00-00-'+id(1)+'_'+id(2)+'.jsonl');
  await f.log(2,zstdCompressSync(spawn(2,1)+response(2,'child')),undefined,name(2),true);
  for(const options of [{},{},{requests:true},{force:true}]){
    const data=await scan(options);
    assert.deepEqual([data.files,data.children,data.skipped,data.responses.length],[1,1,0,3]);
    assert.equal(data.responses.reduce((a,r)=>a+r.usage.total,0),54);
  }
  assert.equal(cache.hits,2);
  assert.doesNotMatch(JSON.stringify([...cache.entries]),/PRIVATE|secret-|jsonl|00000000-/);
  await writeFile(zipped,zstdCompressSync(header(1)+response(1,'replacement')));
  assert.equal((await scan()).responses.length,4);
  await writeFile(zipped,zstdCompressSync(header(9)));
  const bad=await scan();
  assert.equal(bad.responses.length,0);
  assert.equal(bad.unreadableLogs,2);
  assert.equal(cache.entries.has(keyOf(1)),false);
});

test('truncated, concatenated, unsupported and oversize frames cannot publish partial counters',async t=>{
  const f=await fixture(t),cache=memoryCache();
  const name=n=>'rollout-2026-01-03T12-00-00-'+id(n)+'.jsonl.';
  const frame=n=>zstdCompressSync(header(n)+response(n,'a'));
  await f.log(1,frame(1).subarray(0,-1),undefined,name(1)+'zst');
  await f.log(2,Buffer.concat([frame(2),frame(2)]),undefined,name(2)+'zst');
  await f.log(3,header(3),undefined,name(3)+'gz');
  await f.log(4,Buffer.from('28b52ffda001000010010000','hex'),undefined,name(4)+'zst');
  await f.log(5,frame(5),undefined,name(5)+'zst');
  const data=await scanOverview({directory:f.directory,now,cache});
  const report=currentOverview(data,now);
  assert.deepEqual([report.unsupportedLogs,report.unreadableLogs,report.limitedLogs],[1,2,1]);
  assert.deepEqual([report.skipped,report.limited,data.responses.length,cache.entries.size],[4,true,1,1]);
});

test('plain and compressed history stream past 64 MiB without losing the final response',async t=>{
  const f=await fixture(t);
  const padding=(JSON.stringify({type:'response_item',payload:{text:'x'.repeat(65536)}})+'\n').repeat(1024);
  await f.log(1,header(1)+padding+response(1,'last'));
  await f.log(2,zstdCompressSync(header(2)+padding+response(2,'last')),undefined,
    'rollout-2026-01-03T12-00-00-'+id(2)+'.jsonl.zst');
  const data=await f.read();
  assert.deepEqual([data.files,data.skipped,data.rows[0].count,data.rows[0].total],[2,0,2,36]);
});

test('large complete logs retain late responses and compressed children on cold, warm and request scans',async t=>{
  const {createWriteStream}=await import('node:fs');
  const {createZstdCompress}=await import('node:zlib');
  const {pipeline}=await import('node:stream/promises');
  const f=await fixture(t),cache=memoryCache();
  // Generate the parent and child incrementally. No giant string or decoded copy.
  const padding=Buffer.from(row('response_item',{type:'message',text:'x'.repeat(128*1024)}).repeat(8));
  async function* parts(n) {
    yield n===1?header(n)+activity(1,2):spawn(n,1);
    yield response(n,'before');
    for(let i=0;i<257;i++)yield padding;
    yield response(n,'before')+response(n,'after');
  }
  await pipeline(parts(1),createWriteStream(await f.log(1,'')));
  const path=await f.log(2,'',undefined,'rollout-2026-01-03T12-00-00-'+id(2)+'.jsonl.zst');
  await pipeline(parts(2),createZstdCompress(),createWriteStream(path));
  const scan=requests=>scanOverview({directory:f.directory,now,cache,requests});
  for(const requests of [false,false,true]){
    const data=await scan(requests);
    assert.deepEqual([data.files,data.children,data.skipped,data.responses.length],[1,1,0,4]);
    assert.equal(data.responses.filter(r=>r.agent).length,2);
    assert.equal(data.responses.reduce((sum,r)=>sum+r.usage.total,0),72);
  }
  assert.equal(cache.hits,2);
  const huge=await f.log(3,header(3));
  await truncate(huge,1024*1024*1024+1);
  const limited=await scan(false);
  assert.deepEqual([limited.responses.length,limited.limitedLogs,limited.skipped],[4,1,1]);
  assert.equal(cache.entries.size,2);
});

test('legacy children require a complete own turn, exact deltas and no response records',async t=>{
  const f=await fixture(t), start=now-10000;
  const key=n=>(start+n).toString(16).padStart(12,'0').replace(/^(.{8})/,'$1-')+'-7000-8000-000000000000';
  const total=n=>({input_tokens:8*n,output_tokens:2*n,cached_input_tokens:3*n,reasoning_output_tokens:n,
    cache_write_input_tokens:0,total_tokens:10*n});
  const event=(type,p,at=now)=>row('event_msg',{type,...p},at);
  const count=n=>event('token_count',{info:{last_token_usage:total(1),total_token_usage:total(n)}});
  await f.log(1,header(1)+response(1,'root'));
  async function child(n,{fork=true,base=100,complete=true,extra='',badTurn=false}={}) {
    const childId=key(n),turn_id=badTurn?key(-2):key(100+n);
    const head=row('session_meta',{id:childId,source:{subagent:{thread_spawn:{parent_thread_id:id(1)}}},
      ...(fork?{forked_from_id:id(1)}:{})},start+90);
    const inherited=fork?event('task_started',{turn_id:key(-3),started_at:Math.floor(start/1000)-1})+count(100):'';
    const body=event('task_started',{turn_id,started_at:Math.floor((start+150)/1000)},start+150)+
      row('turn_context',{turn_id,model:'alpha',effort:'high'},start+151)+
      count(base+1)+extra+count(base+2)+(complete?event('task_complete',{turn_id}):'');
    await f.log(n,zstdCompressSync(head+inherited+body),'2026-01-03','rollout-legacy-'+childId+'.jsonl.zst');
  }
  const bulky=event('item_completed',{item:{type:'Extension',text:'x'.repeat(1100000)}})
    .replace(',"type":"event_msg"',',"ordinal":3,"type":"event_msg"');
  await child(2,{extra:bulky+row('response_item',{type:'message',text:'x'.repeat(1100000)})});
  await child(3,{fork:false,base:0});
  await child(4,{base:101});
  await child(5,{complete:false});
  await child(6,{extra:count(101)});
  await child(7,{badTurn:true});
  await child(8,{extra:event('turn_aborted',{})});
  await child(9,{extra:row('token_usage_record',{thread_id:id(1)})});
  const cache=memoryCache();
  for (let i=0;i<2;i++) {
    const scan=await scanOverview({directory:f.directory,now,cache});
    assert.equal(scan.children,2);
    assert.equal(scan.childrenSkipped,6);
    assert.equal(scan.responses.length,5);
    const tree=descendants(scan,id(1));
    assert.equal(tree.responses.reduce((n,r)=>n+r.usage.total,0),40);
    assert(tree.responses.every(r=>r.model==='alpha' && r.effort==='high'));
  }
  const scan=await scanOverview({directory:f.directory,now,requests:true});
  assert.equal(scan.responses.length,1);
  assert.equal(scan.legacyCount,4);
  const {recentRequests}=await import('../src/runner.mjs');
  const recent=include=>recentRequests({scope:'device'},scan,{rates:{},threshold:1000},include);
  assert.deepEqual([recent(true).total,recent(true).legacyCount,recent(false).legacyCount],[1,4,undefined]);
});

test('temporary role applies before pricing, active counts and comparison, never overrides authorization',()=>{
  const at=new Date(now).toISOString(),prior=new Date(now-86400000).toISOString();
  const main={at,model:'selected',root:'one',usage:{input:60,cached:10,output:40,total:100}};
  const child={...main,root:'other',agent:'private',usage:{input:80,cached:70,output:40,total:120}};
  const data={responses:[main,child,{...main,at:prior},{...child,at:prior}]};
  const report=(role,includeAgents=true)=>currentOverview(data,now,100,{scope:'device',period:'today',compare:true,role,includeAgents});
  for (const [role,total] of [['main',100],['agent',120]]) {
    const d=report(role);
    assert.deepEqual([d.roles,d.activeCount,d.rows.length,d.rows[0].total,d.previous.rows[0].total],
      [3,1,1,total,total]);
    assert.equal(d.rows[0].activePair,1);
  }
  assert.equal(report('agent',false).rows.length,0);
  assert.equal(report('').activeCount,2);
});

test('final reply timing never adds a request, charge or cache sample to either usage view', async()=>{
  const {recentRequests}=await import('../src/runner.mjs');
  const {priceSnapshot}=await import('../src/cost.mjs');
  const ledger=new Ledger(id(1),{...history,speed:true,modelCache:true});
  const base=Date.now()-12000,thread_id=id(1),turn_id='live-speed',model='model-a';
  const put=(ms,type,payload)=>ledger.ingest(row(type,payload,base+ms));
  const emit=(ms,type,fields={})=>put(ms,'event_msg',{type,thread_id,turn_id,...fields});
  put(0,'session_meta',{id:thread_id});
  put(0,'turn_context',{thread_id,turn_id,model,effort:'high'});
  emit(0,'task_started');
  const usage={input_tokens:500,cached_input_tokens:200,output_tokens:250,total_tokens:750,reasoning_output_tokens:100};
  put(5000,'token_usage_record',{thread_id,turn_id,response_id:'first',model,usage,turn_token_usage:usage,thread_token_usage:usage});
  emit(5500,'token_count',{info:{last_token_usage:usage,total_token_usage:usage,model_context_window:1000,last_usage_includes_reasoning:true}});
  const book={threshold:10000,rates:{[model]:{short:{input:10,cached:5,output:20}}}};
  const before=ledger.view({});
  assert.equal(before.localStats.total.count,1);
  emit(9000,'item_completed',{item:{type:'AgentMessage',id:'final-1',phase:'final_answer'},
    content_token_count:100,started_at_ms:base+7000,completed_at_ms:base+9000});
  emit(10000,'task_complete',{duration_ms:10000,time_to_first_token_ms:500});
  const after=ledger.view({}),t=after.localStats.total;
  assert.deepEqual([after.speed.latest.reply.rate,after.speed.latest.rate,after.insights.history.rate,
    after.insights.trend[0].rate,t.rate,t.reasoning/t.output],[50,25,25,25,25,.4]);
  assert.deepEqual([t.samples,t.count,t.comparable,t.cached,t.total,t.output],[1,1,1,200,750,250]);
  const req=recentRequests({scope:'thread'},ledger,book,true);
  assert.deepEqual([req.rows.length,req.total,req.rows[0].usageEffort],[1,1,'high']);
  const overview=priceOverview(currentOverview(ledger.analysis,base+11000,10000,{scope:'thread',period:'all'}),book);
  const price=priceSnapshot(after,ledger,defaults,book).pricing;
  assert.deepEqual([overview.rows.length,overview.rows[0].count,price.detail.count,price.cost.count],[1,1,1,1]);
  for(const usd of [req.rows[0].usd,price.detail.usd,price.cost.usd,overview.rows[0].cost.usd])assert.equal(usd,300*10/1e6+200*5/1e6+250*20/1e6);
});

test('device sections use the current local index, intersect projects and follow verified roots on cache hits',async t=>{
  const f=await fixture(t);
  const {DatabaseSync}=await import('node:sqlite');
  const {OverviewCache}=await import('../src/overview-cache.mjs');
  const {readFile}=await import('node:fs/promises');
  const dbPath=join(f.root,'state_5.sqlite'),db=new DatabaseSync(dbPath);
  const cache=new OverviewCache(f.root);
  const saved=process.env.CODEX_HOME;
  f.cleanup.push(async()=>{
    if (saved===undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME=saved;
    db.close();await unlink(dbPath);
    await cache.clear();
  });
  db.exec('CREATE TABLE thread_sections(id TEXT PRIMARY KEY,name TEXT); CREATE TABLE threads(id TEXT PRIMARY KEY,thread_section_id TEXT)');
  const insert=db.prepare('INSERT INTO thread_sections VALUES(?,?)');
  insert.run(id(101),'🎨 美术');
  insert.run(id(102),'🎨 美术');
  insert.run(id(103),'C:/PRIVATE');
  const add=db.prepare('INSERT INTO threads VALUES(?,?)');
  for (const [n,section] of [[1,101],[2,102],[3,101],[4,102],[5,103],[6,null],[8,109]])
    add.run(id(n),section?id(section):null);
  const log=(n,project)=>header(n,{cwd:'C:/Hidden/'+project})+response(n,'now')+
    response(n,'before',{at:now-86400000});
  await f.log(1,log(1,'Alpha'));
  await f.log(2,spawn(2,1)+response(2,'child',{model:'beta'}));
  await f.archived(3,log(3,'Beta'));
  for(let n=4;n<=8;n++)await f.log(n,log(n,'Beta'));
  const scan=(opts={})=>scanOverview({directory:f.directory,now,cache,sections:true,...opts});
  const view=(s,opts={})=>currentOverview(s,now,100,{scope:'device',period:'today',compare:true,...opts});
  process.env.CODEX_HOME=join(f.root,'elsewhere');
  assert(!view(await scan()).sections,'alternate session roots have no access to a sibling database');
  process.env.CODEX_HOME=f.root;
  assert(!view(await scan({sections:false})).sections);
  assert(!view(await scan({requests:true})).sections);
  const first=await scan(),all=view(first);
  assert(!view(first,{scope:'thread'}).sections);
  assert.doesNotMatch(JSON.stringify(first)+await readFile(cache.file,'utf8'),/section|美术|PRIVATE|00000000-0000/i);
  const {sectionSnapshot,projectSnapshot}=all;
  assert.equal(all.sections.filter(x=>x.label==='🎨 美术').length,2);
  assert.equal(all.sections.length,4);
  assert.equal(all.sectionUnknown,true);
  assert.equal(all.bySection.find(x=>x.sectionId===null).count,2,'absent and dangling assignments stay unknown');
  assert.equal(all.bySection.reduce((n,r)=>n+r.total,0),8*18);
  const sectionId=all.bySection.find(x=>x.model==='beta').sectionId;
  const projectId=all.projects.find(p=>p.label==='Beta').id;
  const pick={sectionId,sectionSnapshot};
  const {requestSnapshot,analyzeRequests}=await import('../src/request-analysis.mjs');
  const {parkProjectIndex}=await import('../src/overview.mjs');
  const origin=await scan(),report=view(origin);
  const handle=parkProjectIndex(origin);
  const snapshot=await requestSnapshot({scope:'device'},await scan({requests:true,analysis:true}),{rates:{}},true,handle);
  const requestQuery={mode:'chat',size:12,page:0,sort:'total',desc:true,period:'peak',windows:[{start:now,end:now+1}],
    sectionId:report.bySection.find(x=>x.model==='beta').sectionId,sectionSnapshot:report.sectionSnapshot,
    projectId:report.projects.find(x=>x.label==='Alpha').id,projectSnapshot:report.projectSnapshot};
  const matches=await analyzeRequests(snapshot,requestQuery);
  assert.equal(matches.rows.length,1);
  assert.equal(matches.rows[0].agentCount,1);
  assert.equal(matches.rows[0].count,2);
  assert.equal(matches.rows[0].total,36);
  assert.doesNotMatch(JSON.stringify(matches),/PRIVATE|00000000-0000/);
  const mismatch=await analyzeRequests(snapshot,{...requestQuery,sectionSnapshot:0});
  assert(mismatch.analysis.expired && !mismatch.rows.length);
  const v=view(first,pick);
  assert.deepEqual([v.activeCount,v.agentCount,v.previous.activeCount],[2,1,2]);
  assert.equal(v.byProject.length,3);
  assert.deepEqual(v.bySection.map(x=>x.activeCount),[2,2]);
  assert.deepEqual(view(first,{...pick,role:'agent'}).rows.map(x=>x.total),[18]);
  assert.equal(view(first,{...pick,includeAgents:false}).rows[0].total,36);
  const alpha=view(first,{projectId:all.projects.find(p=>p.label==='Alpha').id,projectSnapshot});
  assert.equal(alpha.sectionUnknown,undefined);
  const intersection=view(first,{...pick,projectId,projectSnapshot});
  assert.deepEqual([intersection.activeCount,intersection.rows[0].total,intersection.previous.rows[0].total],[1,18,18]);
  const selected=view(first,{...pick,projectId,projectSnapshot,period:'7',distributionDay:'2026-01-02'});
  assert.deepEqual(selected.dayBreakdown.byProject.map(r=>[r.projectId,r.total,r.activeCount]),[[projectId,18,1]]);
  assert.deepEqual(selected.dayBreakdown.bySection.map(r=>[r.sectionId,r.total,r.activePair]),[[sectionId,18,1]]);
  const unassigned=view(first,{sectionSnapshot,sectionId:'s0'});
  assert.equal(unassigned.activeCount,1);
  assert.equal(view(first,{sectionId,sectionSnapshot:projectSnapshot}).sectionId,undefined);
  const priced=priceOverview(view(first,{...pick,distributionDay:'2026-01-03'}),{rates:{alpha:{short:{input:1,output:2,cached:1}}}});
  assert.deepEqual(priced.dayBreakdown.bySection,priced.bySection);
  assert.deepEqual(priced.dayBreakdown.byProject,priced.byProject);
  priced.dayBreakdown.bySection.push({sectionId:'s65',model:'user-PRIVATE',raw:'PRIVATE'});
  priced.dayBreakdown.byProject.push({projectId:'p65',model:'user-PRIVATE',raw:'PRIVATE'});
  assert.equal(priced.bySection.reduce((n,r)=>n+r.cost.priced,0),2);
  assert.equal(priced.bySection.find(r=>r.model==='alpha').cost.usd,priced.rows.find(r=>r.model==='alpha').cost.usd);
  const widget=new IsolatedWidget(null);
  widget.evaluate=expr=>{
    assert.doesNotMatch(expr,/PRIVATE|00000000-0000|[a-f0-9]{64}|s65/);
    const clean=JSON.parse('['+expr.split('?.overview?.(')[1].slice(0,-1)+']')[1];
    assert.equal(clean.sectionId,sectionId);
    assert.equal(clean.sections.length,4);
    assert.equal(clean.sections.find(s=>s.id==='s0').label,null);
    assert.equal(clean.bySection.length,2);
    assert.deepEqual(clean.dayBreakdown.bySection.slice(0,2),clean.bySection);
    assert.deepEqual(clean.dayBreakdown.byProject.slice(0,3),clean.byProject);
    assert.equal(clean.dayBreakdown.bySection.at(-1).sectionId,null);
    assert.equal(clean.dayBreakdown.byProject.at(-1).projectId,null);
    return true;
  };
  priced.sections.push({id:'s65',label:'PRIVATE'});
  priced.sections.find(p=>p.id==='s0').label='PRIVATE';
  await widget.overview(1,priced,2);
  db.prepare('UPDATE threads SET thread_section_id=? WHERE id=?').run(id(102),id(3));
  db.prepare('UPDATE thread_sections SET name=? WHERE id=?').run('策划',id(101));
  const hot=await scan();
  renewProjectIndex(first,hot);
  const moved=view(hot,pick);
  assert.deepEqual([moved.sectionId,moved.activeCount,moved.previous.activeCount],[sectionId,1,1]);
  assert.equal(moved.sections.find(x=>x.id===sectionId).label,'策划');
  db.exec('DROP TABLE thread_sections');
  const fallback=view(await scan(),pick);
  assert(!fallback.sections && !fallback.sectionId);
  assert.equal(fallback.activeCount,7);
  await cache.clear();
  assert(!view(hot).sections);
});
