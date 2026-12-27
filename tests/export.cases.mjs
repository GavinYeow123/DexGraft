import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Script} from 'node:vm';

// Exercise exactly the browser source in an empty world without document, Node or a network API.
async function encoder() {
  const source=await readFile(new URL('../src/export-ui.js',import.meta.url),'utf8');
  return new Script(source+'\nmakeExport').runInNewContext({});
}

async function englishEncoder(overview=false) {
  const files=['locale.js','locale-core.js','locale-details.js','locale-details-stats.js','export-ui.js'];
  const sources=await Promise.all(files.map(f=>readFile(new URL('../src/'+f,import.meta.url),'utf8')));
  return new Script(sources.join('\n')+"\nconst en=translator('en'); "+
    (overview?"(d,f)=>makeOverviewExport(d,f,en)":"(d,f,p)=>makeExport(d,f,p,en)")).runInNewContext({});
}

// Parse quoted cells including CRLF within labels, independently of the production encoder.
function parseCSV(text) {
  assert.equal(text[0],'\ufeff');
  const rows=[];
  let row=[], field='', quoted=false;
  for (let n=1;n<text.length;n++) {
    const c=text[n];
    if (quoted) {
      if (c!=='"') field+=c;
      else if (text[n+1]==='"') {field+='"'; n++;}
      else quoted=false;
    } else if (c==='"') {
      assert.equal(field,''); quoted=true;
    } else if (c===',' || c==='\r') {
      row.push(field); field='';
      if (c==='\r') {
        assert.equal(text[++n],'\n');
        rows.push(row); row=[];
      }
    } else field+=c;
  }
  assert(!quoted && !field && !row.length);
  const [headers,...lines]=rows;
  assert.equal(new Set(headers).size,headers.length);
  return {headers,rows:lines.map(line=>{
    assert.equal(line.length,headers.length);
    return Object.fromEntries(headers.map((k,i)=>[k,line[i]]));
  })};
}
// Every measurement stays in the rectangular CSV. Verify all scope/filter
// metadata once on the total and every detailed note in the JSON instead.
function verifyCompact(json,csv,records,meta,english=false) {
  const parsed=parseCSV(csv.text),key=english?'Metadata':'元数据';
  const fields=Object.keys(records[0]);
  assert.deepEqual([...json.fields],[...fields,...Object.keys(meta)]);
  assert.deepEqual([...csv.fields],parsed.headers);
  assert.deepEqual(parsed.headers,[...fields,key]);
  assert(parsed.headers.length<=26);
  assert.equal(parsed.rows.length,records.length);
  for (const [i,r] of records.entries()) {
    assert.deepEqual(Object.keys(r),fields);
    for (const [k,v] of Object.entries(r)) assert.equal(parsed.rows[i][k],String(v??''),k);
    if (i>0) assert.equal(parsed.rows[i][key],'');
  }
  const compact={...meta};
  const notes=english?['Attribution method','Calculation method','Missing values','Pricing notes']:
    ['归属口径','计算口径','缺口说明','计价说明'];
  if (meta[english?'Subagent scope':'子智能体口径']) notes.push(english?'Breakdown notes':'拆分说明');
  for (const note of notes) {
    assert(meta[note].length>10);
    assert(!csv.text.includes(meta[note]));
    delete compact[note];
  }
  assert.deepEqual(JSON.parse(parsed.rows[0][key]),compact);
}
const total={count:2,input:10000,cached:1800,nonCached:8200,output:1200,reasoning:120,base:10000,
  comparable:2,hitPct:18,compactions:1,samples:1,rate:40,peak:40,model:'新模型',ms:30000,speedOutput:1200};
const data={zone:'Asia/Hong_Kong',today:'2026-12-12',from:'2026-12-01',to:'2026-12-12',grain:'week',
  query:{from:'2026-12-01',to:'',model:'新模型',effort:'?',project:'other'},
  conflicts:3,excluded:4,unplaced:5,unassigned:6,omitted:7,groupsOmitted:8,child:true,branch:false,
  total,periods:[{...total,period:'2026-11-30',partial:false,covered:true},
    {...total,count:null,period:'2026-12-07',partial:true,covered:false,input:null,hitPct:null,rate:null}],
  groups:[{...total,effort:null}]};

test('export preview snapshot preserves all reported metrics, coverage, local filters and omissions in both formats',async()=>{
  const make=await encoder();
  const before=JSON.stringify(data), json=make(data,'json'), csv=make(data,'csv');
  assert.equal(JSON.stringify(data),before);
  const {统计:rows,...meta}=JSON.parse(json.text);
  const parsed=parseCSV(csv.text);
  assert.equal(json.rows,4);
  assert.equal(csv.rows,json.rows);
  assert.equal(parsed.rows.length,json.rows);
  verifyCompact(json,csv,rows,meta);
  assert.deepEqual(rows.map(r=>r.类别),['合计','周期','周期','模型与档位']);
  assert.deepEqual([rows[0].响应数,rows[0].可比输入,rows[0].缓存输入,rows[0].未缓存输入,rows[0]['命中率（%）']],
    [2,10000,1800,8200,18]);
  assert.deepEqual([rows[0].整轮样本数,rows[0].整轮输出,rows[0]['整轮耗时（ms）'],rows[0]['整轮均速（tok/s）']],
    [1,1200,30000,40]);
  assert.deepEqual([rows[1].周期起日,rows[2].已覆盖,rows[2].周期未完整,rows[2].输入],['2026-11-30',false,true,null]);
  assert.deepEqual([meta.时区,meta.范围起日,meta.范围止日,meta.粒度,meta.模型筛选,meta.档位筛选,meta.目录筛选],
    ['Asia/Hong_Kong','2026-12-01','2026-12-12','周','新模型','未知','其他目录']);
  assert.deepEqual([meta.冲突数,meta.已排除数,meta.缺时间数,meta.未归属轮数,meta.省略早期周期数,meta.省略分布行数],
    [3,4,5,6,7,8]);
});

test('export neutralizes spreadsheet formulas after whitespace and tabs and round-trips quoted Chinese text',async()=>{
  const make=await encoder();
  const dangerous=['=1+2','  +3',' -9','@value','\tword',' \t +1','\ncmd','\r\n =10','\u00a0\u200b=SUM(1,2)','＝A1'];
  const labels=[...dangerous,'模型, "例"\r\n第二行','中文-正常','a+b'];
  const d={...data,periods:[],query:{...data.query,model:'  =4',effort:'\t@a'},
    groups:labels.map(model=>({...total,model,effort:model}))};
  const json=JSON.parse(make(d,'json').text);
  const {rows}=parseCSV(make(d,'csv').text);
  assert.equal(JSON.parse(rows[0].元数据).模型筛选,"'  =4");
  assert.equal(JSON.parse(rows[0].元数据).档位筛选,"'\t@a");
  for(const [i,name] of labels.entries()) {
    const expected=dangerous.includes(name)?"'"+name:name;
    assert.equal(json.统计[i+1].模型,name);
    assert.equal(rows[i+1].模型,expected);
    assert.equal(rows[i+1].档位,expected);
  }
});

test('export never serializes unrelated keys, nested objects, menu values, raw IDs or paths',async()=>{
  const make=await encoder();
  const bad={thread_id:'PRIVATE',response_id:'PRIVATE',cwd:'PRIVATE',windows:['PRIVATE'],message:'PRIVATE'};
  const d={...data,...bad,query:{...bad,project:'PRIVATE',effort:bad},models:['PRIVATE'],efforts:['PRIVATE'],
    total:{...total,...bad,model:bad,input:'PRIVATE',output:Infinity},
    periods:[{...bad,period:'PRIVATE',count:bad}],groups:[{...bad,model:bad,effort:bad},
      {model:'C:\\PRIVATE\\folder',effort:'/home/PRIVATE'}, {model:'11111111-1111-4111-8111-111111111111',effort:'\\\\PRIVATE\\path'}]};
  for(const format of ['json','csv']) {
    const {text}=make(d,format);
    assert.doesNotMatch(text,/PRIVATE|11111111|thread_id|response_id|cwd|windows|message|Infinity|object Object/);
  }
  assert.throws(()=>make(d,'html'));
});

test('export keeps empty aggregates and genuine zeros distinct from unavailable metrics without a mutable snapshot reference',async()=>{
  const make=await encoder();
  const d={...data,periods:[],groups:[],query:{},total:{count:0,output:0,reasoning:null,samples:null,compactions:null}};
  const json=make(d,'json'), csv=make(d,'csv');
  d.total.count=77;
  d.query.model='changed';
  assert.equal(json.rows,1);
  assert.equal(csv.rows,1);
  const aggregate=JSON.parse(json.text).统计[0];
  assert.equal(aggregate.输出,0);
  assert.equal(aggregate.其中推理,null);
  assert.equal(aggregate.已确认压缩,null);
  assert.equal(aggregate.整轮样本数,null);
  const first=parseCSV(csv.text).rows[0];
  assert.equal(first.响应数,'0');
  assert.equal(first.其中推理,'');
  assert.equal(JSON.parse(first.元数据).模型筛选,'全部');
});

test('agent exports label verified subtotals, omissions and USD coverage, without private agent keys',async()=>{
  const make=await encoder();
  const primary={count:1,input:6000,output:800};
  const descendants={count:1,input:4000,output:400,agent:'PRIVATE',owner:'PRIVATE'};
  const d={...data,agentStatus:'partial',primary,descendants,agentCount:1,agents:[descendants]};
  const quote={count:1,priced:1,usd:.03,agent:'PRIVATE'};
  const pricing={detail:{count:2,priced:2,usd:.06},detailPrimary:quote,detailDescendants:quote,detailAgents:[quote]};
  const json=make(d,'json',pricing),csv=make(d,'csv',pricing);
  assert.doesNotMatch(json.text+csv.text,/PRIVATE|owner|agent/);
  const {统计:rows,...meta}=JSON.parse(json.text);
  assert.match(meta.子智能体口径,/记录不完整/);
  assert.equal(meta.省略子智能体数,0);
  assert.deepEqual(rows.slice(-3).map(r=>[r.类别,r.子智能体序号,r['Token 合计'],r.已计价响应数,r['API 估算（USD）']]),
    [['本会话',null,6800,1,.03],['子智能体合计',null,4400,1,.03],['子智能体',1,4400,1,.03]]);
  verifyCompact(json,csv,rows,meta);
  assert.equal(make({...d,agentStatus:'off'},'json').rows,4);
  assert.throws(()=>make({...d,agentStatus:'pending'},'csv'),/EXPORT_PENDING/);
});

test('turn evidence cannot label unrelated response totals, and agent-only exports carry no primary clocks',async()=>{
  const {summarize}=await import('../src/local-stats.mjs');
  const make=await encoder(),en=await englishEncoder();
  const at=new Date(2026,11,1,10).toISOString();
  const main={at,model:'alpha',effort:'high',usage:{input:200,output:20,total:220,cached:100,nonCached:100}};
  const sub={...main,agent:'PRIVATE',model:'beta',usage:{input:100,output:4,total:104,cached:50,nonCached:50}};
  const source={agentStatus:'ready',responses:[main,sub,{...sub,at:new Date(2026,11,1,10,40).toISOString()}],
    turns:[{at,model:'alpha',effort:'high',rate:10,output:20,durationMs:2000}],installs:[at],insights:{}};
  const opts={speed:true,compaction:true};
  for (const role of ['','main','agent']) {
    const d=summarize(source,opts,{role});
    const json=make(d,'json'),csv=make(d,'csv');
    const {统计:rows,...meta}=JSON.parse(json.text);
    verifyCompact(json,csv,rows,meta);
    assert.equal(meta.粒度,'日');
    assert.equal(meta['日内趋势粒度（仅展示）'],'15 分钟');
    assert.equal(rows.filter(r=>r.类别==='周期').length,1);
    assert.doesNotMatch(en(d,'json').text+en(d,'csv').text,/[\u3400-\u9fff]|PRIVATE/);
    for (const row of rows.slice(0,2)) {
      assert.equal(row.模型,role==='main'?'alpha':role==='agent'?'beta':null);
      assert.equal(row['Token 合计'],role==='main'?220:role==='agent'?208:428);
    }
    if (role==='agent') {
      assert.equal(meta.整轮样本模型,undefined);
      assert.doesNotMatch(json.text+csv.text,/alpha|PRIVATE/);
      for (const row of rows)
        assert.deepEqual([row.整轮样本数,row.已确认压缩,row['整轮均速（tok/s）']],[null,null,null]);
    } else {
      assert.equal(meta.整轮样本模型,'alpha');
      assert.deepEqual(meta.周期整轮样本模型,{'2026-12-01':'alpha'});
      assert.match(meta.整轮与压缩,/仅统计本会话/);
      assert.equal(rows[0]['整轮均速（tok/s）'],10);
    }
  }
});

test('English exports localize the same approved fields, aggregate notes and statuses without translating data',async()=>{
  const make=await englishEncoder();
  const primary={count:2,input:10000,output:1200,model:'alpha',owner:'PRIVATE'};
  const d={...data,total:primary,primary,query:{effort:'?',model:'',project:'other'},agentStatus:'partial',
    descendants:primary,agentCount:2,agents:[primary],periods:[{...primary,period:data.from,covered:false}],
    groups:[{...primary,effort:'high'}],thread_id:'PRIVATE'};
  const pricing={detail:{count:2,priced:1,usd:.01,token:'PRIVATE'}};
  const json=make(d,'json',pricing),csv=make(d,'csv',pricing);
  assert.doesNotMatch(json.text+csv.text,/[\u3400-\u9fff]|PRIVATE|thread_id/);
  const {Statistics:rows,...meta}=JSON.parse(json.text);
  assert.deepEqual(rows.map(r=>r.Category),['Total','Period','Model and effort','This session','Subagent total','Subagents']);
  assert.equal(rows[0]['API estimate (USD)'],.01);
  assert.equal(rows[1].Covered,false);
  assert.equal(rows[1]['API estimate (USD)'],null);
  assert.equal(rows[5]['Subagent number'],1);
  assert.equal(meta['Omitted subagents'],1);
  assert.match(meta['Subagent scope'],/incomplete/i);
  assert.deepEqual([meta['Model filter'],meta['Effort filter'],meta['Folder filter']],['All','Unknown','Other folders']);
  verifyCompact(json,csv,rows,meta,true);
  for(const [grain,agentStatus] of [['day','ready'],['month','off']])
    assert.doesNotMatch(make({...d,grain,agentStatus},'json').text,/[\u3400-\u9fff]/);
  d.groups[0].model='未知';
  d.query.model='\u200b=SUM(1,2)';
  assert.equal(JSON.parse(make(d,'json').text).Statistics[2].Model,'未知');
  assert.equal(JSON.parse(parseCSV(make(d,'csv').text).rows[0].Metadata)['Model filter'],"'\u200b=SUM(1,2)");
  assert.throws(()=>make({...d,agentStatus:'pending'},'csv'),/EXPORT_PENDING/);
});

test('totals and period/group quotes work independently of agent scope and preserve free vs. missing costs',async()=>{
  const make=await encoder();
  const valid={count:2,priced:1,usd:.125};
  const quote={detail:valid,detailPeriods:[{...valid,usd:0},valid],detailGroups:[valid]};
  for (const agentStatus of [undefined,null,'off']) {
    const sample={...data,agentStatus};
    const json=make(sample,'json',quote),csv=make(sample,'csv',quote);
    const {统计:rows,...meta}=JSON.parse(json.text);
    verifyCompact(json,csv,rows,meta);
    assert.deepEqual(rows.map(r=>[r['Token 合计'],r.已计价响应数,r['API 估算（USD）']]),
      [[11200,1,.125],[11200,1,0],[null,null,null],[11200,1,.125]]);
    const mismatch=JSON.parse(make(sample,'json',{detail:{...valid,count:3},detailGroups:[{...valid,priced:3}]}).text).统计;
    assert.equal(mismatch[0]['API 估算（USD）'],null);
    assert.equal(mismatch[3].已计价响应数,null);
    assert.equal(JSON.parse(make(sample,'json').text).统计[0]['Token 合计'],11200);
  }
});

test('overview uses filtered totals, chronological buckets, model charges and only allowed bilingual fields',async()=>{
  const source=await readFile(new URL('../src/export-ui.js',import.meta.url),'utf8');
  const zh=new Script(source+'\nmakeOverviewExport').runInNewContext({}),en=await englishEncoder(true);
  const hidden={agent:'PRIVATE',thread_id:'PRIVATE',response_id:'PRIVATE',cwd:'PRIVATE',body:'PRIVATE'};
  const t={...hidden,count:2,total:1100,input:1000,output:100,base:1000,cached:800,rate:80,priced:1,usd:.5};
  const d={...hidden,first:data.from,last:data.to,zone:data.zone,source:'device',agents:true,
    model:'gpt-alpha',effort:'high',total:t,groups:[{...t,name:'gpt-alpha'}],
    slots:[{k:'2026-12-12 11:00',t},null,{k:'PRIVATE',t},{k:'2026-12-12 10:45',t:{...t,count:0,priced:0,usd:null}}],
    report:{...hidden,pricing:hidden,rows:[hidden],limited:true,stale:true,grain:'quarter',skipped:4,
      start:Date.parse('2026-12-01T00:00:00Z'),end:Date.parse('2026-12-12T12:00:00Z')}};
  const frozen=JSON.stringify(d);
  const json=zh(d,'json'),csv=zh(d,'csv'),english=en(d,'json'),sheet=en(d,'csv');
  assert.equal(JSON.stringify(d),frozen);
  assert.doesNotMatch(json.text+csv.text+english.text+sheet.text,/PRIVATE|thread_id|response_id|cwd|body/);
  assert.doesNotMatch(english.text+sheet.text,/[\u3400-\u9fff]/);
  const {统计:rows,...meta}=JSON.parse(json.text);
  assert.deepEqual(rows.map(r=>[r.类别,r.统计时段起点,r.模型,r['API 估算（USD）']]),[
    ['合计',null,null,.5],['周期','2026-12-12 10:45',null,null],['周期','2026-12-12 11:00',null,.5],['模型用量',null,'gpt-alpha',.5]
  ]);
  assert.deepEqual([meta.范围,meta.粒度,meta.包含子智能体,meta.模型筛选,meta.档位筛选,meta.数据不完整,meta.显示上次结果,meta.已排除数],
    ['所有对话','15 分钟',true,'gpt-alpha','high',true,true,4]);
  assert.equal(meta['区间终点（UTC，不含）'],'2026-12-12T12:00:00.000Z');
  const parsed=parseCSV(csv.text);
  assert.deepEqual(parsed.headers,[...Object.keys(rows[0]),'元数据']);
  assert.equal(parsed.rows.length,4);
  assert.equal(JSON.parse(parsed.rows[0].元数据).时区,d.zone);
  assert.equal(parsed.rows[1].元数据,'');
  assert.equal(parsed.rows[3]['Token 合计'],'1100');
  assert.equal(JSON.parse(english.text).Statistics[0]['Hit rate (%)'],80);
  assert.equal(parseCSV(sheet.text).rows[3]['API estimate (USD)'],'0.5');
  d.groups[0].name=d.model='\u200b+SUM(1,2)';
  const dangerous=parseCSV(en(d,'csv').text);
  assert.equal(dangerous.rows[3].Model,"'\u200b+SUM(1,2)");
  assert.equal(JSON.parse(dangerous.rows[0].Metadata)['Model filter'],"'\u200b+SUM(1,2)");
  assert.throws(()=>zh(d,'html'),/EXPORT_FORMAT/);
});

test('thread brief and both files distinguish excluded responses, conflicts, missing time and skipped logs',async()=>{
  const files=['locale.js','locale-core.js','locale-details.js','locale-details-stats.js','export-ui.js'];
  const sources=await Promise.all(files.map(f=>readFile(new URL('../src/'+f,import.meta.url),'utf8')));
  const {brief,encode}=new Script(sources.join('\n')+
    '\n;({brief:(d,l)=>makeOverviewBrief(d,translator(l),"USD"),encode:(d,f,l)=>makeOverviewExport(d,f,translator(l))})')
    .runInNewContext({});
  const d={first:data.from,last:data.to,source:'thread',total,groups:[],slots:[],deltas:{count:25},
    report:{limited:true,excluded:3,conflicts:1,unplaced:2,skipped:4,previous:{}}};
  for(const lang of ['zh-CN','en']){
    const en=lang==='en',md=brief(d,lang),json=JSON.parse(encode(d,'json',lang).text);
    const meta=JSON.parse(parseCSV(encode(d,'csv',lang).text).rows[0][en?'Metadata':'元数据']);
    for(const fields of [json,meta]){
      assert.equal(fields[en?'Incomplete data':'数据不完整'],true);
      assert.equal(fields[en?'Excluded responses':'排除响应数'],3);
      assert.equal(fields[en?'Excluded':'已排除数'],3);
      assert.equal(fields[en?'Skipped logs':'跳过日志数'],4);
      assert.equal(fields[en?'Conflicts':'冲突数'],1);
      assert.equal(fields[en?'Missing timestamps':'缺时间数'],2);
    }
    assert.match(md,en?/Excluded responses 3.*Conflicts 1.*Missing timestamps 2.*Skipped logs 4/:
      /排除响应数 3.*冲突数 1.*缺时间数 2.*跳过日志数 4/);
    assert.doesNotMatch(md,/\+25%/);
    const previousOnly=brief({...d,report:{limited:false,previous:{limited:true,excluded:1}}},lang);
    assert.match(previousOnly,en?/Previous period incomplete/:/上期数据不完整/);
    assert.doesNotMatch(previousOnly,/\+25%/);
  }
});

test('exact overview briefs identify rolling and quota ranges down to the file boundaries',async()=>{
  const files=['locale.js','locale-core.js','locale-details.js','locale-details-stats.js','export-ui.js'];
  const sources=await Promise.all(files.map(f=>readFile(new URL('../src/'+f,import.meta.url),'utf8')));
  const {brief,encode}=new Script(sources.join('\n')+
    '\n;({brief:(d,l)=>makeOverviewBrief(d,translator(l),"USD"),encode:(d,f,l)=>makeOverviewExport(d,f,translator(l))})')
    .runInNewContext({});
  const start=Date.parse('2026-12-25T06:08:09.057Z'),end=start+86400001;
  const d={source:'thread',first:'2026-12-25',last:'2026-12-26',zone:'Asia/Shanghai',period:'24h',
    total,groups:[],slots:[],report:{start,end}};
  for(const lang of ['zh-CN','en']){
    const en=lang==='en',md=brief(d,lang);
    assert.match(md,en?/Last 24 hours/:/最近 24 小时/);
    assert.match(md,/2026-12-25 14:08:09\.057.*2026-12-26 14:08:09\.058.*Asia\/Shanghai/);
    assert.match(md,en?/exclusive/:/不含终点/);
    const json=JSON.parse(encode(d,'json',lang).text);
    assert.equal(json[en?'Start (UTC)':'区间起点（UTC）'],new Date(start).toISOString());
    assert.equal(json[en?'End (UTC, exclusive)':'区间终点（UTC，不含）'],new Date(end).toISOString());
    const cycle=brief({...d,period:'cycle',report:{start:start+3600000,end}},lang);
    assert.match(cycle,en?/Weekly quota cycle/:/本轮周限额/);
    assert.match(cycle,/2026-12-25 15:08.*2026-12-26 14:08/);
    assert.notEqual(md.split('\n')[0],cycle.split('\n')[0]);
    const other=brief({...d,report:{start:start+3600000,end:end+3600000}},lang);
    assert.notEqual(md.split('\n')[0],other.split('\n')[0]);
    assert.doesNotMatch(brief({...d,zone:'[PRIVATE](https://bad)'},lang),/PRIVATE/);
    const dst=Date.parse('2026-11-01T05:30:00Z');
    const repeated=brief({...d,period:'cycle',zone:'America/New_York',report:{start:dst,end:dst+3600000}},lang);
    assert.match(repeated,/01:30:00\.000 GMT[−-]04:00.*01:30:00\.000 GMT[−-]05:00/);
  }
});

test('overview total active chats is independent of project fields with unknown distinct from zero',async()=>{
  const source=await readFile(new URL('../src/export-ui.js',import.meta.url),'utf8');
  const zh=new Script(source+'\nmakeOverviewExport').runInNewContext({}),en=await englishEncoder(true);
  for(const encode of [zh,en])for(const source of ['device','thread'])for(const activeCount of [null,0,2]){
    const d={source,total,groups:[{...total,name:'alpha'}],slots:[],activeCount,report:{}};
    const rows=JSON.parse(encode(d,'json').text)[en===encode?'Statistics':'统计'];
    const csv=parseCSV(encode(d,'csv').text);
    const key=en===encode?'Active main chats':'活跃主对话';
    assert.equal(rows[0][key],activeCount);
    assert.equal(csv.rows[0][key],activeCount==null?'':String(activeCount));
    assert.equal(rows[1][key],null);
    assert.equal(csv.rows[1][key],'');
    assert(!Object.hasOwn(rows[0],en===encode?'Project':'项目'));
  }
});

test('device project exports are ordinal only and bilingual Markdown is a separate whitelist',async()=>{
  const files=['locale.js','locale-core.js','locale-details.js','locale-details-stats.js','export-ui.js'];
  const sources=await Promise.all(files.map(f=>readFile(new URL('../src/'+f,import.meta.url),'utf8')));
  const {brief,encode}=new Script(sources.join('\n')+
    '\n;({brief:(d,l,c)=>makeOverviewBrief(d,translator(l),c),encode:(d,f,l)=>makeOverviewExport(d,f,translator(l))})')
    .runInNewContext({});
  const privateFields={label:'LocalProject',hash:'a'.repeat(64),cwd:'C:/private/path',message:'private-message'};
  const total={...privateFields,count:4,priced:4,input:90,cached:45,base:90,output:10,total:100,rate:50,usd:1,cacheDeltaUSD:.4};
  const snapshot={first:'2026-12-13',last:'2026-12-19',source:'device',agents:true,activeCount:2,
    model:'',effort:'high',total,slots:[],deltas:{count:0,total:25,rate:-5,usd:10},
    report:{pricing:{fx:7},previous:{},projects:[privateFields],byProject:[privateFields]},
    projectGroups:[{...total,activeCount:2,name:'LocalProject',id:'p1'}],
    groups:['alpha','beta','gamma','delta'].map((name,i)=>({...total,name,total:(i+1)*10}))};
  for(const lang of ['zh-CN','en']){
    const en=lang==='en',text=brief(snapshot,lang,en?'USD':'CNY');
    assert.match(text,en?/usage brief[\s\S]*Active main chats 2[\s\S]*USD 1\.0000/:/用量简报[\s\S]*活跃主对话 2[\s\S]*CNY 7\.0000/);
    assert.match(text,/Token \+25%.*-5pp.*\+10%/);
    assert.match(text,/delta \| 40 \| 40%[\s\S]*gamma[\s\S]*beta/);
    assert.doesNotMatch(text,/alpha/);
    const json=encode(snapshot,'json',lang).text,csv=encode(snapshot,'csv',lang).text;
    assert.doesNotMatch(text+json+csv,/private|LocalProject|[a-f0-9]{64}|p1/);
    if(en)assert.doesNotMatch(text+json+csv,/[\u3400-\u9fff]/);
    const name=en?'Project 1':'项目 1',key=en?'Project':'项目';
    assert.equal(JSON.parse(json)[en?'Statistics':'统计'].at(-1)[key],name);
    assert.equal(parseCSV(csv).rows.at(-1)[key],name);
    const filtered={...snapshot,report:{...snapshot.report,projectSnapshot:921736,projectId:'p64'},
      projectGroups:[{...snapshot.projectGroups[0],id:'p64'}]};
    const filter=en?'Project filter':'项目筛选',ordinal=en?'Project 64':'项目 64';
    const record=encode(filtered,'json',lang).text,table=encode(filtered,'csv',lang).text;
    const result=JSON.parse(record),sheet=parseCSV(table).rows;
    const summary=brief(filtered,lang,'USD');
    assert.equal(result[filter],ordinal);
    assert.equal(result[en?'Statistics':'统计'][0][en?'Active main chats':'活跃主对话'],2);
    assert.equal(JSON.parse(sheet[0][en?'Metadata':'元数据'])[filter],ordinal);
    assert.equal(sheet.at(-1)[key],ordinal);
    assert(summary.includes(ordinal));
    assert.doesNotMatch(record+table+summary,/921736|projectId|p64|LocalProject|private|[a-f0-9]{64}/);
    for(const [id,name] of [['s64',en?'Section 64':'分区 64'],['s0',en?'Unassigned':'未分区'],['s65',null]]){
      const d={...filtered,report:{...filtered.report,sectionSnapshot:921736,sectionId:id,sections:[privateFields]},
        sectionGroups:[{...total,id,activeCount:2,name:'LocalSection'}]};
      const json=encode(d,'json',lang).text,csv=encode(d,'csv',lang).text,md=brief(d,lang,'USD');
      assert.doesNotMatch(json+csv+md,/921736|sectionId|s64|s65|LocalSection|LocalProject|private|[a-f0-9]{64}/);
      const key=en?'Section filter':'分区筛选';
      assert.equal(JSON.parse(json)[key],name??undefined);
      assert.equal(parseCSV(csv).rows.at(-1)[en?'Section':'分区'],name??(en?'Other or unknown sections':'其他或未知分区'));
      if(name)assert(md.includes(name) && md.includes(ordinal));
      if(en)assert.doesNotMatch(json+csv+md,/[\u3400-\u9fff]/);
    }
    for(const id of ['p65','p0','p1/private','p03',true]){
      const invalid={...filtered,report:{...filtered.report,projectId:id}};
      assert(!Object.hasOwn(JSON.parse(encode(invalid,'json',lang).text),filter));
      assert.doesNotMatch(brief(invalid,lang,'USD'),/private|Project 0|项目 0/);
    }
  }
  snapshot.report.limited=true;
  snapshot.model='[private](https://example.com)';
  snapshot.groups[3].name='folder/private';
  assert.doesNotMatch(brief(snapshot,'en','USD'),/private|https|\+25%/);
});

test('session Markdown uses the filtered aggregate, independently validated labels, genuine zeros and bilingual coverage',async()=>{
  const files=['locale.js','locale-core.js','locale-details.js','locale-details-stats.js','export-ui.js'];
  const sources=await Promise.all(files.map(f=>readFile(new URL('../src/'+f,import.meta.url),'utf8')));
  const brief=new Script(sources.join('\n')+
    '\n;(d,l,c,p)=>makeSessionBrief(d,translator(l),c,p)').runInNewContext({});
  const privateFields={body:'PRIVATE',agent:'PRIVATE',thread_id:'PRIVATE',cwd:'C:/PRIVATE'};
  const d={...data,...privateFields,agentStatus:'partial',branch:true,agents:[privateFields],
    query:{...privateFields,model:'gpt-alpha',effort:'high',project:'current'},
    total:{...total,...privateFields,comparable:1,rate:89},zone:'PRIVATE',deltas:{count:1234}};
  const before=JSON.stringify(d),pricing={...privateFields,fx:7,detail:{count:2,priced:1,usd:.125}};
  for(const lang of ['zh-CN','en']){
    const en=lang==='en',text=brief(d,lang,en?'USD':'CNY',pricing);
    assert.match(text,/^### DexGraft .*2026-12-01 — 2026-12-12/);
    assert.match(text,en?/Current child session.*Inherited.*gpt-alpha.*high.*Current folder.*incomplete/:
      /当前子会话.*排除分支继承.*gpt-alpha.*high.*当前目录.*记录不完整/);
    assert.match(text,en?/Responses 2.*Total tokens 11200/:/响应次数 2.*累计 Token 11200/);
    assert.match(text,en?/Cache hit rate 18% · Partial/:/缓存命中率 18% · 部分/);
    assert.match(text,en?/API estimate USD 0\.1250 · Partial/:/API 估算 CNY 0\.8750 · 部分/);
    assert.doesNotMatch(text,/PRIVATE|thread_id|cwd|1234|89%|新模型/);
    if(en)assert.doesNotMatch(text,/[\u3400-\u9fff]/);
    for(const model of ['[PRIVATE](https://x)','C:/PRIVATE','user-PRIVATE','sk-PRIVATE','org-PRIVATE','gpt-12345678']){
      const bad={...d,query:{model,effort:model,project:model},from:model,to:model};
      assert.doesNotMatch(brief(bad,lang,'USD',pricing),/PRIVATE|https:|12345678/);
    }
  }
  assert.equal(JSON.stringify(d),before);
  const free={detail:{count:2,priced:2,usd:0}};
  assert.match(brief(d,'en','USD',free),/USD 0\.0000/);
  assert.match(brief(d,'en','CNY',free),/API estimate —/);
  assert.match(brief(d,'en','USD',{detail:{count:1,priced:1,usd:.5}}),/API estimate —/);
  const empty={...d,agentStatus:'off',total:{count:0,input:null,output:null,rate:89}};
  assert.match(brief(empty,'en','USD',pricing),/Responses 0.*Total tokens —[\s\S]*Cache hit rate —[\s\S]*API estimate —/);
  assert.throws(()=>brief({...d,agentStatus:'pending'},'en','USD',pricing),/EXPORT_PENDING/);
});

test('request drill-through clips local buckets, binds effort to usage and refuses unproven subsets',async()=>{
  const source=await readFile(new URL('../src/panel-ui.js',import.meta.url),'utf8');
  const {peakIntervals,peakRows}=new Script(source+'\n;({peakIntervals,peakRows})').runInNewContext({});
  const start=+new Date(2026,11,26,23,48,10),end=+new Date(2026,11,27,0,20);
  const report={start,end,grain:'quarter'};
  const windows=peakIntervals('2026-12-26 23:45',report);
  assert.deepEqual(JSON.parse(JSON.stringify(windows)),[{start,end:+new Date(2026,11,27)}]);
  assert.deepEqual(JSON.parse(JSON.stringify(peakIntervals('2026-12-27',report))),[{start:+new Date(2026,11,27),end}]);
  const row=(t,model='alpha',agent=true,usageEffort='high')=>({at:new Date(t).toISOString(),model,agent,effort:'high',usageEffort});
  const sample={windows,scope:'device',role:'agent',model:'alpha',effort:'high',expected:1};
  const set=[row(start-1),row(start),row(start,'beta'),row(start,'alpha',false),row(start,'alpha',true,null),row(windows[0].end)];
  const filtered=peakRows({rows:set,total:set.length},sample);
  assert.deepEqual(filtered.rows,[set[1]]);
  assert.equal(filtered.partial,false);
  const read=scope=>peakRows({rows:set}, {...sample,scope,role:''});
  assert.deepEqual(read('thread').rows,[set[3]]);
  assert.equal(read('device').rows.length,2);
  const empty=peakRows({rows:[],total:0},{...sample,expected:0});
  assert.equal(empty.partial,false);
  const old=peakRows({rows:[...Array(200).fill(row(end)),row(start)],total:201},sample);
  assert.deepEqual([old.rows.length,old.truncated,old.partial,old.oldest],[0,true,true,end]);
});
