import test from 'node:test';
import assert from 'node:assert/strict';
import {requestSnapshot,analyzeRequests} from '../src/request-analysis.mjs';
import {IsolatedWidget} from '../src/bridge.mjs';

const minute=60000,start=+new Date(2025,0,1);
const usage={input:100,cached:70,output:10,reasoning:4,total:110};
const book={threshold:1000,rates:{demo:{short:{input:4,cached:1,output:8}}}};
const response=(i,extra={})=>({at:new Date(start+i*minute).toISOString(),model:'demo',root:'PRIVATE',
  owner:'PRIVATE',turnNumber:1,usage,effort:'low',usageEffort:'high',...extra});
const snapshot=(responses,enabled=true)=>requestSnapshot({scope:'device'},{responses},book,enabled);
const query=(s,extra={})=>analyzeRequests(s,{period:'all',mode:'row',size:12,page:0,sort:'time',desc:true,...extra});

test('filter 300 responses before paging, reuse sorted results, count entire window and clamp the last page',async()=>{
  const s=await snapshot(Array.from({length:300},(_,i)=>response(i)));
  for (const offset of [0,90,285]) {
    const time=start+offset*minute;
    const q={period:'peak',windows:[{start:time,end:time+15*minute}],usage:true,effort:'high'};
    const first=await query(s,q),last=s.last;
    assert.equal(first.rows.length,12);
    assert.equal(first.analysis.length,15);
    assert.equal(first.analysis.summary.uncached,450);
    assert.equal(first.analysis.summary.reasoning,60);
    assert.equal(first.analysis.summary.total,1650);
    const page=await query(s,{...q,page:19});
    assert.equal(s.last,last);
    assert.equal(page.rows.length,3);
    assert.equal(page.rows.at(-1).at,new Date(time).toISOString());
    assert.equal((await query(s,{...q,usage:false})).rows.length,0);
  }
  assert.equal((await query(s,{period:'custom',from:'2025-01-01',to:'2025-01-01',size:50})).rows.length,50);
  assert.equal((await query(s,{period:'today'})).rows.length,0);
  await assert.rejects(query(s,{period:'custom',from:'2025-02-30',to:'2025-03-01'}));
  await assert.rejects(query(s,{size:201}));
  await assert.rejects(query(s,{period:'peak',windows:[]}));
  await assert.rejects(query(s,{evidence:'constructor'}));
});

test('owner-scoped native turns, child splits, unknown usage, ordering, route evidence and drill totals',async()=>{
  const child={agent:'PRIVATE-CHILD',owner:'PRIVATE-CHILD'};
  const data=[response(0),response(1,{...child,model:'unpriced'}),response(2,child),
    response(3,{turnNumber:null,usage:{...usage,cached:null}}),response(4,{root:'PRIVATE2',owner:'PRIVATE2',
      usage:{...usage,cached:1},server:'other',fingerprint:'fp_abcdef12'})];
  const s=await snapshot(data);
  const chats=await query(s,{mode:'chat',sort:'total'});
  assert.equal(chats.rows.length,2);
  const [top]=chats.rows;
  assert.deepEqual([top.count,top.agentCount,top.agentTotal,top.priced,top.agentPriced],[4,2,220,2,1]);
  assert.equal(top.uncached,null);
  const turns=await query(s,{mode:'turn',sort:'count',chat:top.chat});
  assert.equal(turns.rows.length,3);
  assert.equal(turns.rows.filter(r=>r.unknown).length,1);
  assert.equal(turns.rows[0].count,2);
  assert.equal((await query(s,{turn:turns.rows[0].turn,role:'agent'})).rows.length,2);
  assert.equal((await query(s,{evidence:'unpriced'})).rows.length,2);
  assert.equal((await query(s,{term:'FP_ABC',evidence:'server'})).rows.length,1);
  assert.equal((await query(s,{sort:'uncached'})).rows[0].uncached,99);
  assert.equal((await query(s,{sort:'uncached',desc:false})).rows.at(-1).uncached,null);
  assert.equal((await query(await snapshot(data,false))).analysis.summary.count,3);
  assert.doesNotMatch(JSON.stringify([s,chats,turns]),/PRIVATE/);
  const stale=await query(s,{sectionId:'s1',sectionSnapshot:999});
  assert(stale.analysis.expired);
  assert.equal(stale.rows.length,0);
});

test('signal filters count a high turn once and timeline events never change response totals',async()=>{
  const s=await snapshot(Array.from({length:12},(_,i)=>response(i,{
    turnNumber:Math.min(6,i+1),usageEffort:'low',
    usage:{input:10000,cached:i===6?0:9600,output:100,total:10100},
    ...(i===5?{started:start+5*minute-50}:i===6?{compressedAt:start+6*minute-100}:i===11?
      {ended:start+11*minute+500,outcome:'task_complete'}:{})
  })));
  const report=await query(s,{mode:'turn',flag:4});
  assert.deepEqual(report.analysis.highlights,{high:1,frequent:1,drops:1,surges:1});
  assert.equal(report.rows.length,1);
  assert.equal(report.rows[0].countRatio,7);
  assert.equal(report.rows[0].flags,31);
  const flagged=await query(s,{flag:2});
  assert.equal(flagged.analysis.summary.count,1);
  assert.equal(flagged.rows[0].previousUncached,400);
  const options={timeline:true,sort:'time',desc:false,chat:1,turn:6};
  const timeline=await query(s,options);
  assert.deepEqual(timeline.rows.filter(x=>x.event).map(x=>x.event),['start','compact','task_complete']);
  assert.equal(timeline.analysis.summary.count,7);
  assert.equal(timeline.analysis.summary.total,report.rows[0].total);
  assert.equal(timeline.analysis.summary.usd,report.analysis.summary.usd);
  assert.deepEqual(timeline.rows.map(x=>x.at),timeline.rows.map(x=>x.at).sort());
  const cut=await query(s,{...options,period:'peak',windows:[{start:start+6*minute,end:start+7*minute}]});
  assert.equal(cut.rows.length,1);
  assert.equal(cut.rows[0].total,10100);
  await assert.rejects(query(s,{...options,chat:0}));
  await assert.rejects(query(s,{flag:128}));
});

test('only a unique current sidebar ordinal can identify a chat, including cached pages',async()=>{
  const {createHash}=await import('node:crypto');
  const id='00000000-0000-4000-8000-000000000001';
  const root=createHash('sha256').update(id).digest('hex');
  const s=await snapshot([response(0,{root})]);
  const read=async links=>(await analyzeRequests(s,{mode:'chat',period:'all',size:12,page:0,sort:'total',desc:true},
    undefined,links)).rows[0];
  assert.equal((await read([id])).link,0);
  assert.equal((await read([id,id])).link,undefined);
  assert.equal((await read([])).link,undefined);
  assert.equal((await read(['invalid',id])).link,1);
  assert.doesNotMatch(JSON.stringify(s),/00000000|PRIVATE/);
});

test('request page is bounded and allowlisted independently of scan and query',async()=>{
  const s=await snapshot([response(0)]);
  const report=await query(s,{mode:'chat'});
  report.rows=Array(201).fill({...report.rows[0],owner:'PRIVATE',section:'PRIVATE',turn:'PRIVATE',prompt:'PRIVATE'});
  Object.assign(report.analysis,{projects:[{id:'p1',label:'C:/PRIVATE'}],sections:[{id:'s0',label:'PRIVATE'}],
    account:'PRIVATE',filters:['PRIVATE'],summary:{...report.analysis.summary,token:'PRIVATE'}});
  const widget=new IsolatedWidget(null);
  widget.generation=1;
  widget.evaluate=expression=>{
    assert.doesNotMatch(expression,/PRIVATE/);
    const out=JSON.parse('['+expression.split('?.requestReport?.(')[1].slice(0,-1)+']')[3];
    assert.equal(out.rows.length,50);
    assert.equal(out.analysis.summary.count,1);
    assert.equal(out.rows[0].uncached,30);
    return true;
  };
  assert(await widget.requestReport(1,1,1,report));
});
