import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,mkdir,writeFile,unlink,rmdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {ReleaseController,runtimeFor} from '../src/runner.mjs';
import {IsolatedWidget,releaseNotes} from '../src/bridge.mjs';
import {perform} from '../src/lifecycle.mjs';
import {fixture as signedFixture,target} from './signed-product.mjs';
import {VERSION,PRODUCT_VERSION} from '../src/settings.mjs';

test('a mount pins the public product version separately from the adapter handshake',async()=>{
  const widget=new IsolatedWidget(null,{version:'other',productVersion:'other'});
  widget.evaluate=async expression=>{
    const options=JSON.parse(expression.slice(expression.indexOf(',')+1,-1));
    assert.equal(options.productVersion,PRODUCT_VERSION);
    assert.equal(options.version,VERSION);
    assert.notEqual(options.version,options.productVersion);
    return true;
  };
  assert(await widget.mount({file:'fixture',css:'',panelCss:'',centerCss:''}));
});

const pulse={generation:1,mounted:true,settings:{enabled:true}};
function make(adapter) {
  const calls=[],reports=[];
  const widget={releaseReport:async (state,generation,ack)=>{
    reports.push({...state,generation,ack});
    return true;
  }};
  const updates=new ReleaseController(async args=>{
    calls.push(args);
    return adapter?.(args) || {autoCheck:true,installed:PRODUCT_VERSION,adapterInstalled:VERSION,status:'current'};
  },0);
  const step=(release,at=0,fields={})=>updates.step(widget,{...pulse,...fields,release:release&&{basis:updates.sent,...release}},at);
  const finish=async (...args)=>{
    await step(...args);
    await updates.job;
    await step(...args);
  };
  return {updates,step,finish,calls,reports};
}
test('managed installs use one shared runtime, ordinary checkouts do not inherit an unrelated parent',async t=>{
  const temp=await mkdtemp(join(tmpdir(),'pt013 bridge '));
  const parts=join(temp,'versions'), state=join(temp,'powertools.json');
  t.after(async()=>{await unlink(state);await rmdir(parts);await rmdir(temp);});
  await mkdir(parts);
  const active=join(parts,'0.15.0');
  assert.equal(runtimeFor(active),join(active,'.runtime'));
  await writeFile(state,'{}');
  for (const version of ['0.15.0','1.0.0-beta.1','1.0.1-rc.2'])
    assert.equal(runtimeFor(join(parts,version)),join(temp,'.runtime'));
  for (const root of [join(parts,'archive'),join(parts,'0.1.2-..'),join(temp,'src','0.15.0')])
    assert.equal(runtimeFor(root),join(root,'.runtime'));
});
test('first status is local, automatic polls are delayed and manual checks bypass scheduling',async()=>{
  const {step,finish,calls}=make();
  await step(null,0,{mounted:false});
  assert.equal(calls.length,0);
  await finish();
  assert.deepEqual(calls.map(c=>c.action),['status']);
  await step(null,14999);
  await step(null,15000,{settings:{enabled:false}});
  assert.equal(calls.length,1);
  await finish(null,15000);
  await finish({action:'check',ticket:1},16000);
  await step(null,15000+6*3600_000-1);
  assert.deepEqual(calls.map(c=>c.action),['status','auto','check']);
  await finish(null,15000+6*3600_000);
  assert.equal(calls.at(-1).action,'auto');
});
test('page open finds a newly signed release before the next background poll',async t=>{
  const {runtime,source,r,act,calls}=await signedFixture(t);
  const current={...r,tag_name:'v'+PRODUCT_VERSION,assets:[]};
  const fetch=source.fetcher;
  source.fetcher=async url=>Response.json(url.endsWith('/latest')?current:[current]);
  assert.equal((await act('auto')).status,'current');
  source.fetcher=fetch;
  assert.equal((await act('auto')).status,'current');
  const {finish,reports}=make(args=>perform({...args,runtime,source}));
  await finish();
  assert.deepEqual(calls,[]);
  const request={ticket:1,action:'refresh'};
  await finish(request,100,{panelOpen:true});
  await finish(request,200,{panelOpen:true});
  const result=reports.at(-1);
  assert.equal(result.ack,1);
  assert.equal(result.status,'available');
  assert.equal(result.latest,target);
  assert.equal(result.kind,'adapter');
  assert.equal(result.downloaded,'');
  assert.equal(calls.length,3,'one release lookup, one manifest and one signature');
});
test('open refresh requires a visible panel and an enabled, idle update policy',async()=>{
  for(const [state,fields,expected] of [
    [{},{panelOpen:true},'auto'],
    [{},{panelOpen:false},'status'],
    [{},{panelOpen:true,overviewHidden:true},'status'],
    [{autoCheck:false},{panelOpen:true},'status'],
    [{pending:'1.99.0'},{panelOpen:true},'status'],
    [{status:'unconfigured'},{panelOpen:true},'status']
  ]){
    const {calls,finish}=make(()=>({autoCheck:true,...state}));
    await finish();
    await finish({ticket:1,action:'refresh'},100,fields);
    assert.deepEqual(calls.map(c=>c.action),['status',expected]);
    assert.equal(calls[1].refreshOnOpen,expected==='auto');
  }
});
test('untrusted action names, paths, URLs, booleans and forged automatic checks are denied',async()=>{
  const {calls,finish}=make();
  await finish();
  let ticket=0;
  for(const [action,value] of [['__proto__'],['auto'],['refresh',true],['exec'],['install'],['rollback'],
      ['channel','stable/../'],['autoDownload','true'],['download','file:///data'],['ignore',{v:'2.0.0'}],
      ['policy',['install']],['policy','auto'],['policy',true],
      ['autoInstall',1],['autoUpdate','true'],['check',{url:'https://evil.invalid'}]]) await finish({ticket:++ticket,action,value});
  assert.equal(calls.length,1);
  await finish({ticket:++ticket,action:'channel',value:'beta'});
  await finish({ticket:++ticket,action:'autoInstall',value:true});
  assert.deepEqual(calls.slice(1).map(c=>c.value),['beta',true]);
});
test('policy binds to both revisions, resumes only downloads and keeps scheduled installs',async t=>{
  const {runtime,source,act}=await signedFixture(t);
  const {updates,finish,calls,reports}=make(args=>perform({...args,runtime,source}));
  await finish();
  assert.equal(reports.at(-1).policySupported,true);
  const basis=updates.sent;
  await act('autoDownload',true);
  await act('autoCheck',false);
  await finish({ticket:1,action:'policy',value:'install'});
  assert.equal(reports.at(-1).error,'UPDATE_CHANGED');
  assert.equal(reports.at(-1).autoCheck,false);
  await finish({ticket:2,action:'policy',value:'install',basis});
  assert.equal(reports.at(-1).error,'STATE_CHANGED');
  const resume={ticket:3,action:'policy',value:'resume'};
  await finish(resume);
  assert.equal(reports.at(-1).ack,3);
  assert.equal(reports.at(-1).busy,'');
  await finish(resume);
  assert.equal(reports.at(-1).downloaded,target);
  assert.equal(reports.at(-1).pending,'');
  await finish({ticket:4,action:'policy',value:'install'});
  await finish();
  assert.equal(reports.at(-1).pending,target);
  await finish({ticket:5,action:'policy',value:'manual'});
  assert.equal(reports.at(-1).autoCheck,false);
  assert.equal(reports.at(-1).pending,target);
  assert.equal(reports.at(-1).cancellable,true);
  assert.deepEqual(calls.map(c=>c.action),['status','policy','policy','auto','policy','auto','policy']);
});
test('controller accepts each intent once, pins version to backend facts and rejects stale generation acknowledgements',async()=>{
  const {calls,finish,reports}=make(()=>({available:true,latest:'0.16.0',downloaded:'0.16.0',previous:'0.14.0',autoCheck:false}));
  await finish();
  let ticket=0;
  for(const action of ['ignore','later','download','install','rollback']) {
    const intent={action,ticket:++ticket,extra:'private'};
    await finish(intent);
    await finish(intent);
    assert.equal(calls.length,1+ticket);
    assert.equal(calls.at(-1).extra,undefined);
    assert.equal(reports.at(-1).ack,ticket);
  }
  assert.deepEqual(calls.slice(1).map(c=>c.expected??c.value),['0.16.0','0.16.0','0.16.0','0.16.0','0.14.0']);
  await finish(null,90000);
  assert(!calls.some(c=>c.action==='auto'));
  await finish(null,90000,{generation:2});
  assert.equal(reports.at(-1).ack,0);
  assert.equal(reports.at(-1).generation,2);
});
test('an automatic check cannot substitute a different target after the user chooses a displayed release',async()=>{
  const {finish,calls,reports,updates}=make(({action})=>({available:true,latest:action==='auto'?'0.17.0':'0.16.0',autoCheck:true}));
  await finish();
  const basis=updates.sent;
  await finish(null,16000);
  await finish({action:'download',ticket:1,basis},17000);
  assert.deepEqual(calls.map(c=>c.action),['status','auto']);
  assert.equal(reports.at(-1).error,'STATE_CHANGED');
  assert.equal(reports.at(-1).ack,1);
});
test('release reports separate the loaded product from its adapter and reject manual-only download intents',async()=>{
  const {calls,finish,reports}=make(()=>({current:'2.3.4',adapterCurrent:'9.8.7',
    latest:'2.3.5',available:true,manualOnly:true}));
  await finish();
  assert.equal(reports.at(-1).current,PRODUCT_VERSION);
  assert.equal(reports.at(-1).adapterCurrent,VERSION);
  await finish({action:'download',ticket:1});
  assert.deepEqual(calls.map(c=>c.action),['status']);
  assert.equal(reports.at(-1).error,'STATE_CHANGED');
});
test('download cancellation follows the visible transfer across progress revisions, never a replacement',async()=>{
  const info={available:true,latest:'0.16.0',autoCheck:true};
  const {calls,step,finish,reports,updates}=make(({action,signal})=>action==='download'?
    new Promise(resolve=>signal.addEventListener('abort',()=>resolve({...info,error:'UPDATE_CANCELLED'}),{once:true})):info);
  await finish();
  let ticket=0,old=0;
  for (let i=0;i<2;i++){
    await step({action:'download',ticket:++ticket});
    const {signal,onProgress}=calls.at(-1);
    const value=reports.at(-1).transfer,basis=updates.sent;
    assert(value>old);
    const stop=fields=>step({action:'cancelDownload',ticket:++ticket,value,basis,...fields},0,{panelOpen:true});
    await stop({value:old});
    await stop({basis:basis-1});
    await step({action:'cancelDownload',ticket:++ticket,value,basis},0,{panelOpen:false});
    assert(!signal.aborted);
    onProgress({received:50,total:100});
    await step();
    assert(updates.sent>basis);
    await stop();
    assert(signal.aborted);
    await updates.job;
    await step();
    assert.equal(reports.at(-1).ack,ticket);
    assert.equal(reports.at(-1).status,'cancelled');
    assert.equal(reports.at(-1).transfer,0);
    assert.equal(updates.candidate,undefined);
    old=value;
  }
  assert.deepEqual(calls.map(c=>c.action),['status','download','download']);
});

test('network waits never block the pulse, progress is bounded and errors expose only normalized codes',async()=>{
  let complete;
  const slow=new Promise(resolve=>{complete=resolve;});
  const {step,finish,calls,reports,updates}=make(({action})=>{
    if (action==='download') return slow;
    if (action==='check') throw Error('SECRET/private');
    return {available:true,latest:'0.16.0',autoCheck:true};
  });
  await finish();
  await step({action:'download',ticket:1});
  assert.equal(calls.length,2);
  const {onProgress}=calls.at(-1);
  onProgress({received:33,total:99});
  onProgress({received:101,total:99});
  await step({action:'check',ticket:2});
  assert.equal(reports.at(-1).received,33);
  assert.equal(reports.at(-1).ack,0);
  assert.equal(calls.length,2);
  complete({status:'downloaded'});
  await updates.job;
  await finish({action:'check',ticket:2});
  assert.equal(calls.length,3);
  assert.equal(reports.at(-1).error,'LOCAL_ERROR');
  assert.equal(reports.at(-1).ack,2);
});
test('one opt-in runs immediately and only a new queue receipt arms a live handoff',async()=>{
  const nextMinor=version=>{
    const [major,minor]=version.split('.').map(Number);
    return major+'.'+(minor+1)+'.0';
  };
  const pending=nextMinor(PRODUCT_VERSION),adapterInstalled=nextMinor(VERSION);
  const {finish,step,updates,calls,reports}=make(({action,value})=>({
    autoUpdate:value!==false,autoDownload:value!==false,autoCheck:true,pending,adapterInstalled,hotCandidate:action==='auto'||action==='status'
  }));
  const closed={...pulse,panelOpen:false};
  await finish();
  assert(!updates.ready(closed),'even a status response cannot start an install');
  await finish({ticket:1,action:'autoUpdate',value:true},0,{settings:{enabled:false}});
  await updates.job;
  await step();
  assert.deepEqual(calls.map(a=>a.action),['status','autoUpdate','auto']);
  assert(reports.at(-1).livePending);
  assert(updates.ready(closed));
  assert(updates.ready({...closed,settings:{enabled:false}}));
  for (const blocking of [{privacy:{}},{action:'remove'},{dirty:1},{panelOpen:true},{release:{}},
      {generation:2},{mounted:false}])
    assert(!updates.ready({...closed,...blocking}));
  await finish({ticket:2,action:'status'});
  assert(updates.ready(closed));
  await finish({ticket:3,action:'autoUpdate',value:false});
  assert.equal(calls.at(-1).action,'autoUpdate');
  assert(!updates.ready(closed));
  assert.equal(calls.filter(a=>a.action==='auto').length,1);
});
test('native handoff is armed by a local install only and binds to the signed target adapter',async()=>{
  let installed=false;
  const {updates,finish}=make(({action})=>{
    if(action==='install')installed=true;
    return {autoCheck:false,downloaded:'1.99.1',latest:'1.99.1',kind:'full',nativePending:true,
      pending:installed?'1.99.1':'',adapterInstalled:VERSION,adapterLatest:'0.99.1',nativeCandidate:true};
  });
  await finish();
  assert(!updates.candidate);
  await finish({action:'install',ticket:1});
  assert.deepEqual(updates.candidate,{product:'1.99.1',version:'0.99.1',automatic:false,native:true});
  assert(!updates.ready({...pulse,panelOpen:true}));
  assert(updates.ready({...pulse,panelOpen:false}));
});

test('a trusted cancellation disarms a pending live handoff and cannot target a rollback or an older view',async()=>{
  const version='1.99.1',adapter='0.99.1';
  let queued=false,canCancel=true;
  const {finish,updates,calls,reports}=make(({action})=>{
    if(action==='install')queued=true;
    if(action==='cancelInstall')queued=false;
    return {autoCheck:false,pending:queued?version:'',downloaded:version,adapterInstalled:queued?adapter:VERSION,
      hotCandidate:action==='install',cancellable:queued&&canCancel};
  });
  await finish();
  await finish({action:'install',ticket:1});
  const closed={...pulse,panelOpen:false};
  assert(updates.ready(closed));
  const old=updates.sent;
  await finish({action:'cancelInstall',ticket:2});
  assert.equal(calls.at(-1).expected,version);
  assert(!updates.ready(closed));
  assert.equal(reports.at(-1).pending,'');
  await finish({action:'install',ticket:3});
  await finish({action:'cancelInstall',ticket:4,basis:old});
  assert.equal(reports.at(-1).error,'STATE_CHANGED');
  assert(!updates.ready(closed),'explicit cancellation cannot run a stale handoff');
  canCancel=false;
  await finish({action:'status',ticket:5});
  await finish({action:'cancelInstall',ticket:6});
  assert.equal(reports.at(-1).error,'STATE_CHANGED');
  assert.equal(calls.filter(x=>x.action==='cancelInstall').length,1);
});

test('a snoozed reminder returns via a local read even if automatic checks are off',async()=>{
  let count=0;
  const {finish,calls,reports}=make(()=>({autoCheck:false,available:true,latest:target,
    remindAt:++count===1?8000:0,notify:count>1}));
  await finish();
  await finish(null,7999);
  assert.equal(calls.length,1);
  await finish(null,8000);
  assert.equal(reports.at(-1).notify,true);
  await finish(null,9000);
  assert.deepEqual(calls.map(c=>c.action),['status','status']);
});

test('failed automatic checks return at the retry deadline, not the next six-hour poll',async()=>{
  const retryAt=new Date(15000+1800000).toISOString();
  const {finish,calls}=make(({action})=>action==='auto'?{autoCheck:true,status:'error',error:'UPDATE_HTTP_429',retryAt}:undefined);
  await finish();
  await finish(null,15000);
  await finish(null,15000+1800000-1);
  assert.deepEqual(calls.map(v=>v.action),['status','auto']);
  await finish(null,15000+1800000);
  assert.deepEqual(calls.map(v=>v.action),['status','auto','auto']);
});

test('only language-specific plain-text notes survive in the panel',()=>{
  const notes='## 中文\r\n[查看](https://example.org/a)\r\n## English\r\n[Read](https://example.org/b)\r\n- Fixed';
  assert.equal(releaseNotes(notes,'zh-CN'),'查看');
  assert.equal(releaseNotes(notes,'en'),'Read\n- Fixed');
  const published='# DexGraft v1.2.3\n## 中文\n修复\n## English\nFixed\n\nDexGraft 1.2.3 · Adapter 0.1.0 · Native 0.2.0.0\n\n## 下载 · Downloads\n- [Setup](https://example.org/a)';
  assert.equal(releaseNotes(published,'en'),'Fixed');
  assert.equal(releaseNotes(published,'zh-CN'),'修复');
  const subtitle=published.replace('v1.2.3','v1.8.1 · 同一时刻，四项用量一起看')
    .replace('修复','### 变更\n- **修复** [说明](https://example.org/b)').replaceAll('\n','\r\n');
  assert.equal(releaseNotes(subtitle,'zh-CN'),'### 变更\n- **修复** 说明');
  assert.equal(releaseNotes(subtitle,'en'),'Fixed');
  assert.equal(releaseNotes('# DexGraft v1.8.1\n正文\n## 内容','zh-CN'),'正文\n## 内容');
  assert.equal(releaseNotes('# Other tool\n## 中文\n正文','zh-CN'),'# Other tool\n## 中文\n正文');
  assert.equal(releaseNotes('Short note https://example.org/','en'),'Short note');
  assert.equal(releaseNotes('Incomplete [Notes](https://...','en'),'Incomplete Notes');
});

test('only the bounded public projection enters the isolated renderer',async()=>{
  const widget=new IsolatedWidget(null);
  let rendered;
  widget.generation=3;
  widget.evaluate=s=>{rendered=JSON.parse('['+s.slice(s.indexOf('(')+1,-1)+']');return true;};
  assert(!await widget.releaseReport({},2,0));
  assert(!await widget.releaseReport({},3,-1));
  const payload={current:'0.15.0',latest:'0.16.0-beta.2',autoInstall:'true',notify:true,channel:'unsafe',
    previous:'file:///PRIVATE',error:'unsafe/PRIVATE',source:{repo:'PRIVATE'},stage:'PRIVATE',
    distribution:'PRIVATE',kind:'PRIVATE',adapterCurrent:'PRIVATE',adapterInstalled:'PRIVATE',adapterLatest:'PRIVATE',
    publishedAt:'PRIVATE',manualOnly:'true',policySupported:'true',
    notes:'\u202e'+ 'x'.repeat(8000)};
  assert(await widget.releaseReport(payload,3,0));
  const [data,generation,ack]=rendered;
  assert.equal(generation,3);assert.equal(ack,0);
  assert.equal(data.latest,payload.latest);
  assert.equal(data.autoInstall,false);assert.equal(data.channel,'stable');
  assert.equal(data.manualOnly,false);
  assert.equal(data.policySupported,false);
  assert(data.notes.length<=6000);assert.doesNotMatch(JSON.stringify(data),/PRIVATE|\u202e/);
  const safe={distribution:'portable',kind:'full',adapterCurrent:VERSION,adapterInstalled:VERSION,adapterLatest:'0.16.0',
    manualOnly:true,policySupported:true,publishedAt:'2026-12-13T06:10:00Z',received:50*1024**2,total:100*1024**2};
  assert(await widget.releaseReport(safe,3,0));
  for(const [key,value] of Object.entries(safe))assert.equal(rendered[0][key],value);
});

test('failed handoff keeps download revision and retries only the exact local pending version',async()=>{
  for(const native of [true,false]){
    const v='1.99.1',adapter='0.99.1';
    let queued=false,changed=false;
    const {updates,finish,calls}=make(({action,onProgress})=>{
      if(action==='install'){
        queued=true;
        for(let i=1;i<=40;i++)onProgress({received:i,total:40});
      }
      return {autoCheck:false,kind:native?'full':'adapter',latest:v,downloaded:v,pending:queued?v:'',
        nativeCandidate:native && action==='install',hotCandidate:!native && action==='install',
        nativePending:native,cancellable:queued,adapterInstalled:changed?'0.99.2':adapter,
        adapterLatest:changed?'0.99.2':adapter};
    });
    await finish();
    await finish({ticket:1,action:'install'});
    const basis=updates.sent;
    assert(basis>40);
    const original=updates.take();
    assert(original);
    updates.resume('PAGE_BUSY');
    await updates.job;
    await finish({ticket:2,action:'status'});
    assert(updates.sent>basis);
    assert.equal(updates.ack,2);
    assert.equal(updates.state.liveIssue,'PAGE_BUSY');
    assert(!updates.candidate);
    await finish({ticket:3,action:'retryLive'},0,{panelOpen:true});
    assert.deepEqual(updates.take(),original);
    updates.resume('TIMEOUT');
    await updates.job;
    await finish();
    changed=true;
    await finish({ticket:4,action:'retryLive'},0,{panelOpen:true});
    assert(!updates.candidate);
    assert.equal(calls.filter(c=>c.action!=='status').length,1);
  }
});
