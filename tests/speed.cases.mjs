import {test} from 'node:test';
import assert from 'node:assert/strict';
import {measure,history,MULTI_MODEL} from '../src/speed.mjs';
import {Ledger} from '../src/telemetry.mjs';

const model='fixture-a';
const stamp=ms=>new Date(Date.UTC(2026,11,12)+ms).toISOString();
const request=(output,streamingMs,durationMs,ms=1)=>({
  output,model,at:stamp(ms),...measure({output,streamingMs,durationMs})
});
const turn=(output,durationMs,ms=1)=>({
  output,model,at:stamp(ms),durationMs,basis:'turn',rate:durationMs?output*1000/durationMs:null
});

test('G1 | request generation, whole request and whole turn use independent clocks',()=>{
  const stream=request(1200,8000,11000);
  assert.deepEqual([stream.basis,stream.rate,stream.durationMs],['stream',150,8000]);
  const whole=request(1200,null,11000);
  assert.deepEqual([whole.basis,whole.durationMs,whole.rate,whole.rate.toFixed(1)],
    ['whole',11000,stream.wholeRate,'109.1']);
  assert.equal(history([turn(1200,30000)],model).rate,40);
  const none=measure({output:1200,turnDurationMs:30000,turnFirstTokenMs:2200,reportGapMs:8000});
  assert.equal(none.reasonCode,'NO_CLOCK');
  assert.deepEqual([none.basis,none.rate,none.durationMs,none.reason],[null,null,null,'缺少同响应计时']);
});

test('G2 | minimum stream and sustained samples use inclusive duration and output thresholds',()=>{
  const a=request(20,500,900), b=request(19,500,900), c=request(20,499,900);
  assert.deepEqual([a.basis,a.rate,b.basis,b.rate.toFixed(1),c.basis],['stream',40,'whole','21.1','whole']);
  assert.equal(request(19,500).rate,null);
  const brief=[a,request(99,3000),request(100,2999)];
  assert.equal(history(brief,model).count,3);
  const h=history([...brief,request(100,3000)],model);
  assert.deepEqual([h.count,h.short,h.excluded,h.output,h.durationMs],[1,3,3,100,3000]);
  assert.equal(a.rate,40);
});

test('G3 | buffered-tail fallback requires all three strict conditions and a known request total',()=>{
  const buffered=request(1200,1000,30000);
  assert.deepEqual([buffered.basis,buffered.rate],['whole',40]);
  assert.equal(buffered.reasonCode,'BUFFERED_TAIL');
  assert.match(buffered.reason,/集中释放/);
  assert.equal(request(500,1499,30000).basis,'whole');
  for (const r of [request(499,1000,30000),request(500,900,15000),request(500,1500,30000),
      request(1200,1000)]) assert.equal(r.basis,'stream');
  const partial=measure({output:1200,streamingMs:1000,firstTokenMs:29000});
  assert.deepEqual([partial.wholeRate,partial.wholeMs,partial.rate],[null,null,1200]);
});

test('G4 | weighted history retains all selected output and elapsed ms before presentation rounding',()=>{
  const h=history([request(300,3000,4000),request(1400,7000,9000,2)],model);
  assert.deepEqual([h.count,h.output,h.durationMs,h.rate,h.peak,h.from,h.to],[2,1700,10000,170,200,stamp(1),stamp(2)]);
  assert.equal(history([request(101,3003),request(107,3007)],model).rate,208000/6010);
});

test('G5 | IQR fence removes an unsupported extreme and accepts exactly half-speed whole evidence',()=>{
  const summary=last=>history([300,330,360,390,3000].map((n,i)=>request(n,3000,i===4?last:4000,i)),model);
  const h=summary(15000);
  assert.deepEqual([h.rate,h.peak,h.count,h.excluded,h.outliers,h.points.at(-1).rate],[115,130,4,1,1,null]);
  for (const ms of [undefined,6001]) assert.equal(summary(ms).outliers,1);
  const allowed=summary(6000);
  assert.deepEqual([allowed.rate,allowed.peak,allowed.count,allowed.outliers],[292,1000,5,0]);
});

test('IQR uses (n-1) linear interpolation, inclusive fence, 1.25 floor and a five-sample minimum',()=>{
  const pool=values=>history(values.map(n=>request(n*3,3000,8000)),model);
  assert.equal(pool([100,110,120,130,140,175]).count,6);
  assert.equal(pool([100,110,120,130,140,176]).count,5);
  assert.equal(pool([100,100,100,100,125]).count,5);
  assert.equal(pool([100,100,100,100,126]).count,4);
  assert.equal(pool([100,100,100,10000]).count,4);
  assert.equal(history([100,100,100,100,10000].map(n=>turn(n,1000)),model).count,5);
  assert.equal(history([100,100,100,100,10000].map(n=>request(n,null,1000)),model).count,5);
});

test('request clocks reject invalid numbers, contradictory provenance, failures and impossible durations',()=>{
  const valid={output:300,streamingMs:3000,durationMs:4000,firstTokenMs:1000};
  assert.equal(measure(valid).firstTokenMs,1000);
  for (const invalid of [{output:0},{output:-1},{output:'100'},{output:NaN},{output:Infinity},
    {streamingMs:5000},{durationMs:0},{durationMs:-1},{durationMs:Infinity},{firstTokenMs:1001},
    {failed:true},{aborted:true},{conflict:true},{clockConflict:true},{matched:false}]) {
    const r=measure({...valid,...invalid});
    assert.deepEqual([r.basis,r.rate,r.wholeRate],[null,null,null]);
    assert.match(r.reasonCode,/^[A-Z_]+$/);
    assert.ok(r.reason);
  }
  for (const ms of [NaN,Infinity,-10,0,'1000',Number.MIN_VALUE]) {
    assert.equal(measure({output:100,durationMs:ms}).rate,null);
    assert.equal(measure({output:100,streamingMs:ms}).rate,null);
  }
});

test('history isolates model and clock families, leaves gaps and never fills unknown model from settings',()=>{
  const rows=[request(300,3000),{...request(999,3000),model:'fixture-b'},turn(51,1000),
    request(200,null,5000,2),request(300,null,null,3),request(900,3000,5000,4)];
  const h=history(rows,model);
  assert.deepEqual([h.basis,h.rate,h.count,h.excluded],['stream',200,2,2]);
  assert.deepEqual(h.points.map(x=>x.rate),[100,null,null,300]);
  assert.equal(history(rows,'fixture-b').rate,333);
  const full=history(rows.slice(2,5),model);
  assert.deepEqual([full.basis,full.count,full.rate,full.excluded],['whole',1,40,1]);
  const aggregate=history([request(120),turn(51,1000),request(331),turn(40,null),turn(99,1000)],model);
  assert.deepEqual([aggregate.basis,aggregate.count,aggregate.rate,aggregate.excluded],['turn',2,75,1]);
  assert.deepEqual(aggregate.points.map(x=>x.rate),[51,null,99]);
  for (const unknown of [null,undefined,'','多模型',MULTI_MODEL]) {
    const empty=history([{...turn(100,1000),model:unknown}],unknown);
    assert.deepEqual([empty.basis,empty.count,empty.rate,empty.peak,empty.from,empty.to],[null,0,null,null,null,null]);
  }
});

test('dynamic estimates, nonfinite values and inconsistent rates cannot influence same-model history',()=>{
  const t=turn(30,1000);
  const removed=history([{...t,basis:'dynamic'},{...t,rate:Infinity},{...t,rate:null},
    {...t,durationMs:0},{...t,output:-1},{...t,output:1000}],model);
  assert.equal(removed.count,0);
  assert.equal(removed.rate,null);
});

test('full history stays independent from its last 24 projected points, stable ties and private fields',()=>{
  const rows=Array.from({length:80},(_,i)=>({...turn(i+1,1000,Math.floor(i/2)),private:'PRIVATE'}));
  const h=history(rows,model);
  assert.deepEqual([h.count,h.rate,h.peak,h.points.length,h.points[0].rate,h.points.at(-1).rate],[80,40.5,80,24,57,80]);
  assert.equal(h.median,40.5);
  assert.doesNotMatch(JSON.stringify(h),/PRIVATE/);
});

test('turn median gives equal weight to every eligible turn without mixing clock families',()=>{
  const rows=[turn(50,1000),turn(1,1000),turn(900,90000),turn(42,null),turn(0,2000)];
  const h=history(rows,model);
  assert.deepEqual([h.count,h.rate,h.median],[3,951/92,10]);
  assert.equal(history([...rows,turn(20,1000)],model).median,15);
  assert.equal(history([...rows,request(100,1000,2000)],model).median,undefined);
  assert.equal(history([turn(42,null)],model).median,undefined);
});

// Exercise the shipping turn cursor with synthetic rollout envelopes, including replay.
function completed(counters,ms,firstToken) {
  const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const ledger=new Ledger(id);
  const ingest=(time,type,payload)=>ledger.ingest(JSON.stringify({timestamp:stamp(time),type,payload}));
  const tokens=output=>({input_tokens:10,total_tokens:10+output,output_tokens:output});
  ingest(0,'session_meta',{id});
  ingest(0,'event_msg',{type:'task_started',turn_id:'a'});
  counters.forEach((n,i)=>{
    const row={thread_id:id,turn_id:'a',response_id:'r'+i,model,usage:tokens(n-(counters[i-1]??0)),
      turn_token_usage:tokens(n),thread_token_usage:tokens(n)};
    ingest(5000*(i+1),'token_usage_record',row);
    ingest(5000*(i+1)+1,'token_usage_record',row);
  });
  ingest(ms,'event_msg',{type:'task_complete',turn_id:'a',duration_ms:ms,time_to_first_token_ms:firstToken});
  return ledger.view();
}

test('C1 | whole-turn TTFT stays separate, no fabricated generation rate',()=>{
  const {speed,last}=completed([4439],113714,2787);
  assert.deepEqual([speed.latest.rate.toFixed(2),speed.latest.firstTokenMs,speed.latest.durationMs],['39.04',2787,113714]);
  assert.equal(measure({output:last.output,turnDurationMs:113714,turnFirstTokenMs:2787}).rate,null);
});

test('C2 | four cumulative snapshots replace each other, no fallback from the latest response to a report gap',()=>{
  const {speed,last}=completed([139,361,388,1834],69098,3321);
  assert.deepEqual([speed.latest.output,speed.latest.rate.toFixed(2),speed.latest.firstTokenMs,last.output],
    [1834,'26.54',3321,1446]);
  assert.equal(speed.current,null);
  assert.equal(measure({output:last.output,reportGapMs:5000}).rate,null);
});

test('an effort fallback keeps the requested clock, never mixing stream, whole request and turn rates',()=>{
  const rows=[{...turn(600,3000),effort:'high'},
    {...request(500,5000,6000),effort:'low'},
    {...turn(100,7000),effort:'low'},
    {...request(900,null,3000),effort:'low'}];
  const h=history(rows,model,'high','turn');
  assert.deepEqual([h.basis,h.count,h.rate,h.crossEffort],['turn',2,70,true]);
  const s=history(rows,model,'high','stream');
  assert.deepEqual([s.count,s.rate,s.crossEffort],[1,100,true]);
  const w=history(rows,model,'low','whole');
  assert.deepEqual([w.count,w.rate,w.effort,w.crossEffort],[1,300,'low',false]);
  const t=history([...rows,{...turn(200,1000),effort:'high'}],model,'high');
  assert.deepEqual([t.basis,t.rate,t.count,t.effort,t.crossEffort],['turn',200,2,'high',false]);
});
