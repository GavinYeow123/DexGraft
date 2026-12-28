import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough,Writable} from 'node:stream';
import childProcess from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFile,link,mkdir,mkdtemp,readdir,readFile,realpath,rm,rmdir,unlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {VERSION} from '../src/settings.mjs';
import {createScopeReader,createQuotaReader,createHistoryReader,createAgentIndexReader,createChatLimitReader,findQuotaCli} from '../src/quota-refresh.mjs';

// The production executable and default account are never contacted.
const weekly={usedPercent:37,windowDurationMins:10080,resetsAt:1797508800};
const regular={limitId:'codex',planType:'plus',primary:weekly,secondary:null};
const base={rateLimits:regular};
function fixture(reply=base,{timeout=2000,init,hang=false,history=false,index=false,limits=false,identity=false,exec,locate}={}) {
  const launches=[],sent=[];
  const read=(identity?createScopeReader:limits?createChatLimitReader:index?createAgentIndexReader:history?createHistoryReader:createQuotaReader)({
    timeout,locate:locate|| (async()=>'/synthetic/codex.exe'),
    exec:exec||(()=>{throw Error('no schema');}),
    start(file,args,options) {
      const child=new EventEmitter();
      launches.push({file,args,options,child});
      child.stdout=new PassThrough();
      child.pid=42;
      child.kill=()=>{child.killed=true;child.emit('exit',null,'SIGTERM');return true;};
      child.stdin=new Writable({
        write(raw,enc,cb) {
          const message=JSON.parse(raw);
          sent.push(message);
          cb();
          if (!message.id) return;
          queueMicrotask(()=>{
            if (child.killed) return;
            if (message.id===1) {
              const result={codexHome:options.env.CODEX_HOME,userAgent:'codex_cli_rs/0.177.4 (Windows)',...init};
              child.stdout.write(JSON.stringify({id:1,result})+'\r\n');
              return;
            }
            if (typeof reply==='function') return reply(child,message);
            const bytes=Buffer.from(JSON.stringify({method:'ignored'})+'\n'+JSON.stringify({id:2,result:reply})+'\r\n');
            for (let i=0;i<bytes.length;i+=17) child.stdout.write(bytes.subarray(i,i+17));
          });
        },
        final(cb) {
          cb();
          if (!hang) queueMicrotask(()=>{child.exitCode=0;child.emit('exit',0);child.emit('close',0);});
        }
      });
      return child;
    }
  });
  return {read,sent,launches};
}
const matches=code=>err=>err.message===code;

test('local chat limits use only verified user values, conditional batch writes and a checked readback',async t=>{
  const home=await mkdtemp(join(await realpath(tmpdir()),'pt-chat-limits-')),prior=process.env.CODEX_HOME;
  process.env.CODEX_HOME=home;
  t.after(async()=>{
    if (prior===undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME=prior;
    await rm(home,{recursive:true,force:true});
  });
  const file=join(home,'config.toml');
  const modern='max_concurrent_threads_per_session',old='max_threads';
  const version='sha256:'+'a'.repeat(64),next='sha256:'+'b'.repeat(64);
  const permit=async()=>true;
  const change={version,context:450000,agents:8};
  function cli({field,mode}={}) {
    return fixture((child,{id})=>{
      const result=id===3?{version:next,status:'ok',filePath:mode==='destination'?'PRIVATE':file}:{
        config:{model_context_window:id===4?change.context:100000,
          agents:{[modern]:id===4?change.agents:field?2:null,enabled:mode!=='disabled'},password:'PRIVATE'},
        layers:[
          {name:{type:'system'},config:{model_context_window:111,agents:{max_threads:999}}},
          {name:{type:'user',file:mode==='foreign'?'PRIVATE':file,profile:null},version:id===4?next:version,
            config:{secret:'PRIVATE',model_context_window:id===4 && mode!=='mismatch'?change.context:100000,
              agents:{max_depth:2,...(field?{[field]:2}:{}),...(id===4?{[field||modern]:8}:{}),
                ...(mode==='duplicate'?{[modern]:1,[old]:1}:{})}}}]
      };
      child.stdout.write(JSON.stringify({id,result})+'\n');
    },{limits:true,init:{userAgent:'codex_powertools/0.179.0-alpha.5.1 (Windows)'}});
  }
  for (const field of [undefined,old,modern]) {
    const {read,sent}=cli({field});
    const initial=await read({permit});
    assert.deepEqual(initial,{version,agents:field?2:null,context:100000,overridden:false,disabled:false,
      resolvedContext:100000,resolvedAgents:field?2:null,supportsCompactLimit:false});
    assert.deepEqual(await read({permit,change}),{...change,version:next,overridden:false,disabled:false,
      resolvedContext:450000,resolvedAgents:8,supportsCompactLimit:false});
    assert.deepEqual(sent.filter(m=>m.method.startsWith('config/')),[
      {method:'config/read',id:2,params:{includeLayers:true}},
      {method:'config/read',id:2,params:{includeLayers:true}},
      {method:'config/batchWrite',id:3,params:{edits:[
        {keyPath:'model_context_window',value:450000,mergeStrategy:'replace'},
        {keyPath:'agents.'+(field||modern),value:8,mergeStrategy:'replace'}],expectedVersion:version}},
      {method:'config/read',id:4,params:{includeLayers:true}}
    ]);
    assert.doesNotMatch(JSON.stringify(sent),/PRIVATE/);
  }
  const compactKey='model_auto_compact_token_limit';
  const desired={version,context:100000,agents:null,compactLimit:230000};
  const compact=(mode='ok')=>fixture((child,{id})=>{
    const after=id===4;
    const user=after?(mode==='reset'?null:mode==='mismatch'?340000:230000):180000;
    const resolved=mode==='override'?190000:user;
    const result=id===3?{version:next,status:'ok',filePath:file}:{
      config:{model_context_window:100000,agents:{},...(mode==='lost' && after?{}:{[compactKey]:resolved})},
      layers:[{name:{type:'user',file},version:after?next:version,config:{model_context_window:100000,
        ...(user===null?{}:{[compactKey]:mode==='invalid'?0:user})}}]};
    child.stdout.write(JSON.stringify({id,result})+'\n');
  },{limits:true});
  const modernCli=compact();
  const initial={...desired,compactLimit:180000,resolvedCompactLimit:180000,resolvedContext:100000,
    resolvedAgents:null,disabled:false,overridden:false,supportsCompactLimit:true};
  assert.deepEqual(await modernCli.read({permit}),initial);
  assert.deepEqual(await modernCli.read({permit,change:{...desired,compactLimit:180000}}),initial);
  assert(!modernCli.sent.some(m=>m.method==='config/batchWrite'));
  assert.deepEqual(await modernCli.read({permit,change:desired}),{...initial,version:next,compactLimit:230000,resolvedCompactLimit:230000});
  assert.deepEqual(modernCli.sent.filter(m=>m.method==='config/batchWrite').map(m=>m.params),[
    {expectedVersion:version,edits:[{keyPath:compactKey,value:230000,mergeStrategy:'replace'}]}]);
  assert.deepEqual(await compact('override').read({permit,change:desired}),
    {...initial,version:next,overridden:true,compactLimit:230000,resolvedCompactLimit:190000});
  const remove=compact('reset');
  assert.deepEqual(await remove.read({permit,change:{...desired,compactLimit:null}}),
    {...initial,version:next,compactLimit:null,resolvedCompactLimit:null});
  assert.deepEqual(remove.sent[3].params.edits,[{keyPath:compactKey,value:null,mergeStrategy:'replace'}]);
  for(const [helper,request] of [[cli(),desired],[compact(),change],[compact(),{...desired,version:next}]]){
    assert.deepEqual(await helper.read({permit,change:request}),{stale:true});
    assert(!helper.sent.some(m=>m.method==='config/batchWrite'));
  }
  for(const mode of ['lost','mismatch','invalid']){
    const helper=compact(mode);
    await assert.rejects(helper.read({permit,change:desired}),matches('QUOTA_PROTOCOL'));
    assert.equal(helper.sent.filter(m=>m.method==='config/batchWrite').length,mode==='invalid'?0:1);
  }
  const stale=cli();
  assert.deepEqual(await stale.read({permit,change:{...change,version:next}}),{stale:true});
  assert.equal(stale.sent.length,3);
  assert.deepEqual(await cli({mode:'disabled'}).read({permit}),{version,agents:null,context:100000,overridden:true,
    disabled:true,resolvedContext:100000,resolvedAgents:null,supportsCompactLimit:false});
  // Two independent config reads can each fit the per-reply limit but exceed
  // it in aggregate. Neither the user config nor the resolved layer is forwarded.
  const large=bytes=>fixture((child,{id})=>{
    const config={secret:'x'.repeat(bytes),...(id===4?{}:{model_context_window:100000,agents:{[old]:5}})};
    const result=id===3?{version:next,status:'okOverridden',filePath:file}:{
      config:{secret:config.secret,model_context_window:180000,agents:{[modern]:2}},
      layers:[{name:{type:'user',file},version:id===4?next:version,config}]};
    child.stdout.write(JSON.stringify({id,result})+'\n');
  },{limits:true});
  const clearing={version,context:null,agents:null};
  const big=large(280000);
  assert.deepEqual(await big.read({permit,change:clearing}),{...clearing,version:next,overridden:true,
    disabled:false,resolvedContext:180000,resolvedAgents:2,supportsCompactLimit:false});
  assert.equal(big.sent.filter(m=>m.method==='config/batchWrite').length,1);
  const excess=large(550000);
  await assert.rejects(excess.read({permit,change:clearing}),matches('QUOTA_PROTOCOL'));
  assert(!excess.sent.some(m=>m.method==='config/batchWrite'));
  for(const mode of ['duplicate','foreign','mismatch','destination']){
    const f=cli({mode});
    await assert.rejects(f.read({permit,change}),matches('QUOTA_PROTOCOL'));
    assert.equal(f.sent.filter(m=>m.method==='config/batchWrite').length,['mismatch','destination'].includes(mode)?1:0);
  }
  const f=cli();
  for(const value of [0,-1,1.5,'1',Number.MAX_SAFE_INTEGER+1,undefined]){
    for(const key of ['context','agents','compactLimit']) await assert.rejects(f.read({permit,change:{...change,[key]:value}}),/INVALID_LIMITS/);
  }
  assert.equal(f.launches.length,0);
  let allows=0;
  await assert.rejects(f.read({permit:async()=>++allows<=3,change}));
  assert.equal(f.sent.length,3);
  const reset=cli({field:old});
  // A dishonest success response followed by the wrong data cannot confirm a reset.
  await assert.rejects(reset.read({permit,change:{version,context:100000,agents:null}}),matches('QUOTA_PROTOCOL'));
  assert.deepEqual(reset.sent[3].params.edits,[{keyPath:'agents.max_threads',value:null,mergeStrategy:'replace'}]);
  await writeFile(file,'# fixture');
  await link(file,join(home,'linked.toml'));
  const linked=cli();
  await assert.rejects(linked.read({permit,change}));
  assert.equal(linked.launches.length,0);
});

test('zone-marked quota helper runs in Windows PowerShell and the local digest is still enforced',
  {skip:process.platform!=='win32'},async t=>{
    const root=await mkdtemp(join(tmpdir(),'pt quota zone ')),prior=process.env.LOCALAPPDATA;
    t.after(async()=>{
      if (prior===undefined) delete process.env.LOCALAPPDATA;
      else process.env.LOCALAPPDATA=prior;
      await rm(root,{recursive:true,force:true});
    });
    process.env.LOCALAPPDATA=root;
    const src=new URL('../src/',import.meta.url);
    for (const name of await readdir(src)) {
      if (name.endsWith('.mjs')) await copyFile(new URL(name,src),join(root,name));
    }
    const build='0123456789abcdef',bytes=Buffer.from('fixture, never launched');
    const file=join(root,'OpenAI','Codex','bin',build,'codex.exe');
    await mkdir(dirname(file),{recursive:true});
    await writeFile(file,bytes);
    const ref={build,size:bytes.length,digest:createHash('sha256').update(bytes).digest('hex')};
    const script=join(root,'windows.ps1'),zone='[ZoneTransfer]\r\nZoneId=3\r\n';
    await writeFile(script,"param($Mode)\nif ($Mode -ne 'quotaCli') { exit 2 }\n'"+JSON.stringify(ref)+"'");
    await writeFile(script+':Zone.Identifier',zone);
    const isolated=await import(pathToFileURL(join(root,'quota-refresh.mjs')).href);
    assert.equal(await isolated.findQuotaCli(),file);
    await writeFile(file,Buffer.alloc(bytes.length));
    await assert.rejects(isolated.findQuotaCli(),matches('QUOTA_CLI'));
    assert.equal(await readFile(script+':Zone.Identifier','utf8'),zone);
  });

test('refresh revalidates the package reference and local copy across updates without starting any CLI',
  {skip:process.platform!=='win32'},async t=>{
    const base=await mkdtemp(join(tmpdir(),'powertools quota ')),original=process.env.LOCALAPPDATA;
    const bin=join(base,'OpenAI','Codex','bin'),files=[];
    t.after(async()=>{
      if(original===undefined) delete process.env.LOCALAPPDATA;
      else process.env.LOCALAPPDATA=original;
      for(const file of files){await unlink(file);await rmdir(dirname(file));}
      for(const dir of [bin,dirname(bin),dirname(dirname(bin)),base]) await rmdir(dir);
    });
    process.env.LOCALAPPDATA=base;
    await mkdir(bin,{recursive:true});
    let reply,problem;
    const probe=t.mock.method(childProcess,'execFile',(_file,_args,_opts,callback)=>callback(problem,reply));
    const signal=new AbortController().signal;
    let valid;
    for (const build of ['1111111111111111','abcdef0123456789']) {
      const file=join(bin,build,'codex.exe');
      const bytes=Buffer.alloc(1024*1024+17,build);
      await mkdir(dirname(file));
      await writeFile(file,bytes);
      files.push(file);
      valid={build,size:bytes.length,digest:createHash('sha256').update(bytes).digest('hex')};
      reply=JSON.stringify(valid)+'\r\n';
      assert.equal(await findQuotaCli({signal}),file);
    }
    assert.equal(probe.mock.callCount(),2);
    const [shell,args,opts]=probe.mock.calls[0].arguments;
    assert.equal(shell,join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'));
    assert.deepEqual(args,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass',
      '-File',fileURLToPath(new URL('../src/windows.ps1',import.meta.url)),'-Mode','quotaCli']);
    assert.equal(opts.signal,signal);
    assert.equal(opts.shell,false);
    assert.equal(opts.windowsHide,true);
    assert.ok(opts.timeout>0 && opts.timeout<=18000 && opts.maxBuffer<=4096);
    assert(!Object.hasOwn(opts.env,'OPENAI_API_KEY'));
    let launches=0;
    const read=createQuotaReader({start(){launches++;throw Error('unexpected launch');}});
    for(const invalid of ['PRIVATE',null,[],{error:'PRIVATE'},{...valid,path:files[0]},
      {...valid,error:'PRIVATE'},{...valid,build:'..'},{...valid,build:[valid.build]},
      {...valid,digest:'0'.repeat(64)},{...valid,digest:valid.digest.toUpperCase()},
      {...valid,size:String(valid.size)},{...valid,size:valid.size-1}]) {
      reply=typeof invalid==='string'?invalid:JSON.stringify(invalid);
      await assert.rejects(read(),matches('QUOTA_CLI'));
    }
    reply=JSON.stringify(valid);
    problem=Error('PRIVATE');
    await assert.rejects(read(),matches('QUOTA_CLI'));
    problem=null;
    // A same-size replacement with a previously accepted build ID must fail.
    await writeFile(files[1],Buffer.alloc(valid.size,1));
    await assert.rejects(read(),matches('QUOTA_CLI'));
    assert.equal(launches,0);
  });

test('aborting or timing out a package lookup never starts the quota process',
  {skip:process.platform!=='win32'},async t=>{
    const probes=[];
    t.mock.method(childProcess,'execFile',(_file,_args,{signal},callback)=>{
      probes.push(signal);
      signal.addEventListener('abort',()=>callback(Error('PRIVATE')),{once:true});
    });
    let launches=0;
    const read=createQuotaReader({start(){launches++;},timeout:40});
    const stop=new AbortController();
    const request=read({signal:stop.signal});
    stop.abort();
    await assert.rejects(request,matches('QUOTA_CANCELLED'));
    await assert.rejects(read(),matches('QUOTA_TIMEOUT'));
    assert.deepEqual(probes.map(s=>s.aborted),[true,true]);
    assert.equal(launches,0);
  });

test('manual refresh exchanges only the three stdio messages, redacting host and account details',async()=>{
  const {read,sent,launches}=fixture({
    ...base,accountId:'PRIVATE',rateLimitUpsell:{body:'sensitive'},
    rateLimitResetCredits:{credits:[{description:'PRIVATE'}]},
    rateLimitsByLimitId:{
      codex:{...regular,credits:{balance:'PRIVATE'},limitName:'PRIVATE',primary:{...weekly,usedPercent:41}},
      'codex-mini':{secondary:{usedPercent:12,windowDurationMins:300},planType:'PRIVATE'},
      'account-private':regular,'account-personal':{primary:weekly},'user_name':{primary:weekly},
      'sk-secret':{primary:weekly},'x@y.invalid':{primary:weekly},'x':{...regular,limitId:'y'}
    }
  });
  assert.equal(launches.length,0);
  const {groups:data}=await read({threadId:'PRIVATE',url:'PRIVATE',method:'never',command:'never'});
  const {file,args,options,child}=launches[0];
  assert.equal(file,'/synthetic/codex.exe');
  assert.deepEqual(args.slice(0,2),['app-server','--stdio']);
  assert.equal(options.shell,false); assert.equal(options.windowsHide,true);
  assert.deepEqual(options.stdio,['pipe','pipe','ignore']);
  assert(!Object.hasOwn(options.env,'OPENAI_API_KEY'));
  assert(!Object.hasOwn(options.env,'CODEX_THREAD_ID'));
  assert.deepEqual(sent.map(m=>m.method),['initialize','initialized','account/rateLimits/read']);
  assert.deepEqual(sent[0].params.clientInfo,{name:'codex_powertools',version:VERSION});
  assert.deepEqual(sent[2],{id:2,method:'account/rateLimits/read',params:{excludeResetCreditDetails:true}});
  assert(!JSON.stringify([data,sent,args]).includes('PRIVATE'));
  assert(child.stdin.writableEnded);
  const at=data[0].at;
  assert.equal(new Date(at).toISOString(),at);
  assert.deepEqual(data,[
    {id:'codex',plan:'plus',at,windows:[{name:'primary',usedPct:41,remainingPct:59,
      minutes:10080,resetsAt:new Date(weekly.resetsAt*1000).toISOString()}]},
    {id:'codex-mini',plan:null,at,windows:[{name:'secondary',usedPct:12,remainingPct:88,minutes:300,resetsAt:null}]}
  ]);
});

test('single legacy group, arbitrary durations and missing values retain uncertainty',async()=>{
  const {groups:[one]}=await fixture({rateLimits:{primary:{usedPercent:110,windowDurationMins:null,resetsAt:null},
    secondary:{usedPercent:0,windowDurationMins:60,resetsAt:1797508800000}},ordinaryUsageAllowed:false}).read();
  assert.equal(one.id,null);
  assert.equal(one.blocked,true);
  assert.deepEqual(one.windows,[
    {name:'primary',usedPct:110,remainingPct:0,minutes:null,resetsAt:null},
    {name:'secondary',usedPct:0,remainingPct:100,minutes:60,resetsAt:null}
  ]);
  const {groups:[two]}=await fixture({rateLimits:{...regular,spendControlReached:true},rateLimitsByLimitId:{}}).read();
  assert.equal(two.blocked,true);
  assert.equal(two.windows.length,1);
  assert.equal(two.windows[0].remainingPct,63);
});
test('invalid percentages and absent windows do not invent a refill',async()=>{
  for (const primary of [null,{usedPercent:null},{usedPercent:'37'},{usedPercent:-5},{usedPercent:4.3}]) {
    await assert.rejects(fixture({rateLimits:{...regular,primary}}).read(),matches('QUOTA_EMPTY'));
  }
  const rateLimitsByLimitId=Object.fromEntries(Array.from({length:33},(_,i)=>['g'+i,{primary:weekly}]));
  await assert.rejects(fixture({rateLimitsByLimitId}).read(),matches('QUOTA_PROTOCOL'));
});
test('profile mismatch stops before an account request',async()=>{
  const f=fixture(base,{init:{codexHome:'X:\\unrelated'}});
  await assert.rejects(f.read(),matches('QUOTA_CLI'));
  assert.deepEqual(f.sent.map(m=>m.method),['initialize']);
  assert(f.launches[0].child.killed);
});
test('bounded reply parsing and transport failures expose only known codes',async()=>{
  for(const [reply,code] of [
    [c=>c.stdout.write('not JSON PRIVATE\n'),'QUOTA_PROTOCOL'],
    [c=>c.stdout.write('{"id":3,"result":{}}\n'),'QUOTA_PROTOCOL'],
    [c=>c.stdout.write('{"id":2,"method":"approval"}\n'),'QUOTA_PROTOCOL'],
    [c=>c.stdout.write('{"id":2,"error":{"message":"PRIVATE"}}\n'),'QUOTA_UNAVAILABLE'],
    [c=>c.stdout.write('x'.repeat(1024*1024+2)),'QUOTA_PROTOCOL'],
    [c=>c.stdout.write('{}\n'.repeat(256)),'QUOTA_PROTOCOL'],
    [c=>c.emit('error',Error('PRIVATE')),'QUOTA_UNAVAILABLE'],
    [c=>c.emit('close',1),'QUOTA_UNAVAILABLE'],
    [c=>c.stdin.emit('error',Error('PRIVATE')),'QUOTA_UNAVAILABLE']
  ]) {
    const f=fixture(reply);
    await assert.rejects(f.read(),matches(code));
    assert(f.launches[0].child.killed);
  }
  const read=createQuotaReader({locate:async()=>{throw Error('PRIVATE');}});
  await assert.rejects(read(),matches('QUOTA_UNAVAILABLE'));
});
test('cancel before launch, cancellation in flight and timeout clean up; overlapping reads rejected',async()=>{
  const controller=new AbortController(),signal=controller.signal;
  const f=fixture(()=>{});
  const running=f.read({signal});
  await assert.rejects(f.read(),matches('QUOTA_BUSY'));
  await new Promise(done=>setImmediate(done));
  assert.equal(f.sent.length,3);
  controller.abort('PRIVATE');
  await assert.rejects(running,matches('QUOTA_CANCELLED'));
  assert(f.launches[0].child.killed);
  await assert.rejects(f.read({signal}),matches('QUOTA_CANCELLED'));
  await assert.rejects(findQuotaCli({signal}),matches('QUOTA_CANCELLED'));
  assert.equal(f.launches.length,1);
  const t=fixture(()=>{},{timeout:25});
  await assert.rejects(t.read(),matches('QUOTA_TIMEOUT'));
  assert(t.launches[0].child.killed);
});
test('unresponsive private server receives EOF and termination even after a successful read',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const f=fixture(base,{hang:true});
  await f.read();
  const child=f.launches[0].child;
  assert(child.stdin.writableEnded && !child.killed);
  t.mock.timers.tick(800);
  assert(child.killed);
});

const threadId='aaaaaaaa-bbbb-cccc-dddd-123456789abc';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',
  c='33333333-3333-4333-8333-333333333333',d='44444444-4444-4444-8444-444444444444';
const listed=(id,parent=null,depth=1)=>({id,sessionId:'PRIVATE',name:'same',agentNickname:'same',path:'PRIVATE',
  cwd:'PRIVATE',preview:'PRIVATE',turns:[],cliVersion:'0.177.4',ephemeral:false,parentThreadId:parent,
  source:parent?{subAgent:{thread_spawn:{parent_thread_id:parent,depth}}}:'appServer'});
const indexParams=()=>({threadId,parents:new Map([[a,threadId],[b,a],[c,threadId],[d,threadId]]),permit:async()=>true});
function indexFixture(pages,init,exec) {
  return fixture((child,{id})=>{
    const result=pages[id-2];
    child.stdout.write(JSON.stringify({id,result})+'\n');
  },{index:true,init,exec});
}
test('thread index first establishes account visibility, pins every page and checks rooted nested archive edges by ID',async()=>{
  const f=indexFixture([{data:[listed(threadId)]},{data:[listed(b,a,2)],nextCursor:'p2'},
    {data:[listed(a,threadId)]},{data:[listed(c,threadId)]}]);
  const result=await f.read(indexParams());
  assert.deepEqual(result,{known:4,matched:3,archived:1,nested:1});
  assert.doesNotMatch(JSON.stringify([result,f.sent]),/PRIVATE|same/);
  const calls=f.sent.slice(2);
  assert.equal(calls.length,4);
  for(const [i,{method,params}] of calls.entries()) {
    assert.equal(method,'thread/list');
    assert.deepEqual(params,{currentAccountOnly:true,useStateDbOnly:true,includedThreadIds:i?[a,b,c,d]:[threadId],
      sourceKinds:i?['subAgentThreadSpawn']:['cli','vscode','exec','appServer'],
      limit:100,archived:i===3,cursor:i===2?'p2':null});
  }
});

test('verified CLI metadata dialects retain scope, never imply wildcard support for a prerelease',async()=>{
  const {Ledger}=await import('../src/telemetry.mjs');
  const version='0.179.0-alpha.5.1',init={userAgent:'codex_powertools/'+version+' (Windows)'};
  const ledger=new Ledger(threadId);
  ledger.ingest(JSON.stringify({timestamp:'2026-12-19T01:00:00Z',type:'session_meta',
    payload:{id:threadId,source:'cli',cli_version:version}}));
  assert.equal(ledger.cliVersion,version);
  const root={...listed(threadId),cliVersion:version};
  const first={data:[root]},leaf={data:[listed(a,threadId)]},end={data:[]};
  const index=indexFixture([first,leaf,end],init);
  assert.deepEqual(await index.read(indexParams()),{known:4,matched:1,nested:0,archived:0});
  assert(index.sent.slice(2).every(({params:p})=>p.currentAccountOnly&&p.useStateDbOnly&&p.includedThreadIds.length));
  const clock=fixture({data:[{id:'one',status:'completed',items:[],itemsView:'notLoaded',durationMs:3000,
    startedAt:1,completedAt:4}],nextCursor:null,itemsRevision:'private'},{init,history:true});
  assert.deepEqual(await clock.read({threadId}),[{id:'one',status:'completed',durationMs:3000,startedAt:1,completedAt:4}]);
  assert.equal(clock.sent.at(-1).params.itemsView,'notLoaded');
  for (const cliVersion of [version+'0','0.179.0-alpha.5','0.177.40','0.179.0-beta','0.180.0']) {
    const gate=indexFixture([],{userAgent:'cli/'+cliVersion+' (Windows)'});
    await assert.rejects(gate.read(indexParams()),matches('QUOTA_CLI'));
    assert.equal(gate.sent.length,1);
    const mismatch=indexFixture([{data:[{...root,cliVersion}]}],init);
    await assert.rejects(mismatch.read(indexParams()),matches('QUOTA_PROTOCOL'));
    assert.equal(mismatch.sent.length,3);
  }
});

test('new CLI versions prove both metadata restrictions offline before sending any ID',async()=>{
  for (const problem of ['account','scope','items','none']) {
    const version=problem==='none'?'0.180.0-alpha.5.1':'0.180.0';
    const init={userAgent:'codex_cli_rs/'+version+' (Windows)'};
    let dir;
    const exec=(file,args,{cwd,env},done)=>{
      dir=cwd;
      assert.equal(file,'/synthetic/codex.exe');
      assert.deepEqual(args,['app-server','generate-json-schema','--out',dir]);
      assert.equal(env.CODEX_HOME,dir);
      assert(!env.PATH && !env.OPENAI_API_KEY);
      const list={title:'ThreadListParams',type:'object',properties:{
        currentAccountOnly:{type:problem==='account'?'null':'boolean'},useStateDbOnly:{type:'boolean'},
        includedThreadIds:problem==='scope'?undefined:{type:['array','null'],items:{type:'string'}}}};
      const turns={title:'ThreadTurnsListParams',type:'object',properties:{
        threadId:{type:'string'},itemsView:{anyOf:[{$ref:'#/definitions/TurnItemsView'}]}},
        definitions:{TurnItemsView:{oneOf:[{type:'string',enum:[problem==='items'?'summary':'notLoaded']}]}}};
      mkdir(join(dir,'v2')).then(()=>Promise.all([list,turns].map(s=>
        writeFile(join(dir,'v2',s.title+'.json'),JSON.stringify(s))))).then(()=>done(),done);
    };
    // The current app can be newer than the CLI that wrote this thread.
    const cliVersion='0.179.1';
    const f=indexFixture([{data:[{...listed(threadId),cliVersion}]},{data:[listed(a,threadId)]},{data:[]}],init,exec);
    if (problem==='none') {
      assert.equal((await f.read({...indexParams(),cliVersion})).matched,1);
      assert.deepEqual(f.sent[2].params.includedThreadIds,[threadId]);
      assert(!Object.hasOwn(f.sent[2].params,'cliVersion'));
      let digest='a'.repeat(64),probes=0,verifications=0;
      const clock=fixture({data:[]},{init,history:true,
        exec(...args){probes++;exec(...args);},
        async locate({onVerified}){verifications++;onVerified(digest);return '/synthetic/codex.exe';}});
      assert.deepEqual(await clock.read({threadId}),[]);
      assert.equal(clock.sent.at(-1).params.itemsView,'notLoaded');
      assert.deepEqual(await clock.read({threadId}),[]);
      assert.equal(probes,1);
      assert.equal(verifications,3);
      digest='b'.repeat(64);
      assert.deepEqual(await clock.read({threadId}),[]);
      assert.equal(probes,2);
    } else {
      await assert.rejects(f.read(indexParams()),matches('QUOTA_CLI'));
      assert.equal(f.sent.length,1);
    }
    assert(dir);
    await assert.rejects(readdir(dir),{code:'ENOENT'});
  }
});

test('index refuses foreign IDs, materialized turns, duplicate cursors, unsupported versions and missing roots',async()=>{
  const root=listed(threadId),child=listed(a,threadId);
  for(const data of [[],[child],[{...root,parentThreadId:a}],[{...root,forkedFromId:a}],[{...root,turns:[{}]}]]) {
    const f=indexFixture([{data}]);
    await assert.rejects(f.read(indexParams()));
    assert.equal(f.sent.length,3,'children are not requested without a visible independent parent');
  }
  const wrong=indexFixture([],{userAgent:'codex_cli_rs/0.176.0'});
  await assert.rejects(wrong.read(indexParams()),matches('QUOTA_CLI'));
  assert.equal(wrong.sent.length,1);
  for(const bad of [[{data:[listed(threadId)]}],[{data:[child,child]}],[{data:[child]},{data:[child]}],
    [{data:[{...child,turns:[{text:'PRIVATE'}]}]}],[{data:[child],nextCursor:'p'},{data:[],nextCursor:'p'}],
    [{data:[{...child,sessionId:'different'}]}]]) {
    const f=indexFixture([{data:[root]},...bad,{data:[]}]);
    await assert.rejects(f.read(indexParams()),matches('QUOTA_PROTOCOL'));
    assert(f.sent.slice(2).every(m=>m.params.includedThreadIds.length>0));
  }
  for (const parents of [new Map(),new Map([[threadId,null]]),new Map([['PRIVATE',null]]),
    new Map(Array.from({length:101},(_,i)=>[a.slice(0,-3)+String(i).padStart(3,'0'),null]))]) {
    const f=indexFixture([]);
    await assert.rejects(f.read({...indexParams(),parents}));
    assert.equal(f.launches.length,0);
  }
});
test('index never promotes conflicting parents, ordinary forks or cycles and rechecks permissions before each page',async()=>{
  const root={data:[listed(threadId)]};
  const f=indexFixture([root,{data:[listed(a,b),listed(b,a,2),{...listed(c,threadId),forkedFromId:a},
    {...listed(d,threadId),parentThreadId:a}]},{data:[]}]);
  assert.deepEqual(await f.read(indexParams()),{known:4,matched:0,archived:0,nested:0});
  const depth=indexFixture([root,{data:[listed(a,threadId,3),listed(b,a,2)]},{data:[]}]);
  assert.deepEqual(await depth.read(indexParams()),{known:4,matched:0,archived:0,nested:0});
  let checks=0;
  const denied=indexFixture([root,{data:[listed(a,threadId)]}]);
  await assert.rejects(denied.read({...indexParams(),permit:async()=>++checks<2}));
  assert.equal(denied.sent.length,3);
  assert(denied.launches[0].child.killed);
});
test('only current-thread timing metadata survives bounded, notLoaded pagination',async()=>{
  for(const mode of ['ok','items','cursor','version','foreign','duplicate','cancel']){
    const stop=new AbortController();
    let page=0;
    const x=fixture(child=>{
      page++;
      const row={id:'turn-'+(mode==='duplicate'?1:page),status:'completed',startedAt:100,completedAt:110,durationMs:10000,
        items:mode==='items'?[{text:'secret'}]:[],error:'secret'};
      const result={data:[row],nextCursor:page===1||mode==='cursor'?'next':null};
      if(mode==='foreign')result.threadId='00000000-0000-0000-0000-000000000000';
      if(mode==='cancel')stop.abort();
      else child.stdout.write(JSON.stringify({id:page+1,result})+'\n');
    },{history:true,init:mode==='version'?{userAgent:'cli/0.176.0'}:null});
    const request=x.read({threadId,signal:stop.signal});
    if(mode!=='ok'){
      await assert.rejects(request);
      if(mode==='version')assert.equal(page,0);
    }else{
      const rows=await request;
      assert.equal(rows.length,2);
      assert.doesNotMatch(JSON.stringify(rows),/secret|items/);
      assert.deepEqual(x.sent.slice(2).map(r=>[r.method,r.params.threadId,r.params.itemsView,r.params.cursor]),
        [['thread/turns/list',threadId,'notLoaded',null],['thread/turns/list',threadId,'notLoaded','next']]);
    }
  }
});

const nowSeconds=Math.floor(Date.now()/1000);
const credit=(id,seconds)=>({id,resetType:'codexRateLimits',status:'available',grantedAt:nowSeconds-1,
  expiresAt:seconds,title:'PRIVATE',description:'PRIVATE'});
const withCredits=(availableCount,credits)=>fixture({...base,accountId:'PRIVATE',
  rateLimitResetCredits:{availableCount,credits}});

test('manual quota checks expose only a positive account reset count without requesting details',async()=>{
  const credits=[credit('PRIVATE-A',nowSeconds+300),credit('PRIVATE-B',nowSeconds+120)];
  for(const resetDetails of [undefined,false,1,'true']) {
    const f=withCredits(2,credits),answer=await f.read({resetDetails});
    assert.deepEqual(answer.resetCredits,{availableCount:2});
    assert.equal(answer.groups.length,1);
    assert.equal(f.sent.length,3);
    assert.equal(f.sent[2].params.excludeResetCreditDetails,true);
    assert.doesNotMatch(JSON.stringify(answer),/PRIVATE|expiresAt|grantedAt|description|accountId/);
  }
  for(const count of [-2,0,'1',null,undefined,1.5,Number.MAX_SAFE_INTEGER+1]) {
    const answer=await withCredits(count,credits).read({resetDetails:true});
    assert(!Object.hasOwn(answer,'resetCredits'));
  }
});

test('a 60 second grant clock skew never extends an expiry',async t=>{
  t.mock.method(Date,'now',()=>nowSeconds*1000);
  for (const [seconds,expiresAt,ok] of [[1,null,true],[60,null,true],[61,null,false],[0,nowSeconds,false],[60,nowSeconds+10,false]]) {
    const item={...credit('PRIVATE',expiresAt),grantedAt:nowSeconds+seconds};
    const {resetCredits}=await withCredits(1,[item]).read({resetDetails:true});
    assert.deepEqual(resetCredits,{availableCount:1,...(ok?{noExpiry:true}:{})});
  }
});

test('only complete, verified details with explicit null expirations prove no expiry',async()=>{
  const a=credit('PRIVATE-A',null),b=credit('PRIVATE-B',null);
  for(const credits of [[a],[a,b]]){
    const f=withCredits(credits.length,credits);
    const r=await f.read({resetDetails:true});
    assert.deepEqual(r.resetCredits,{availableCount:credits.length,noExpiry:true});
    assert.doesNotMatch(JSON.stringify(r),/PRIVATE|grantedAt|description|accountId|resetType/);
    assert.deepEqual((await withCredits(credits.length,credits).read()).resetCredits,{availableCount:credits.length});
  }
  for(const entries of [[a],[a,a],[a,{...b,expiresAt:undefined}],[a,{...b,status:'redeeming'}]]){
    assert.deepEqual((await withCredits(2,entries).read({resetDetails:true})).resetCredits,{availableCount:2});
  }
});

test('explicit details reveal only the earliest verified expiration in seconds across all available credits',async()=>{
  const credits=[credit('PRIVATE-A',nowSeconds+300),credit('PRIVATE-B',nowSeconds+120),credit('PRIVATE-C',null)];
  const f=withCredits(3,credits),answer=await f.read({resetDetails:true});
  assert.deepEqual(f.sent[2],{id:2,method:'account/rateLimits/read',params:{excludeResetCreditDetails:false}});
  assert.equal(f.sent.length,3);
  assert.deepEqual(answer.resetCredits,{availableCount:3,expiresAt:new Date((nowSeconds+120)*1000).toISOString()});
  assert.doesNotMatch(JSON.stringify(answer),/PRIVATE|grantedAt|description|title|accountId|resetType/);
  const [a,b]=credits;
  for(const details of [undefined,null,[],[a],[a,a],[a,b,credits[2]], [a,null],
    [a,{...b,expiresAt:nowSeconds*1000}],[a,{...b,expiresAt:undefined}],
    [a,{...b,expiresAt:nowSeconds-1}],[a,{...b,grantedAt:nowSeconds+10000}],
    [a,{...b,status:'redeeming'}],[a,{...b,status:'redeemed'}],[a,{...b,resetType:'unknown'}]]) {
    const r=await withCredits(2,details).read({resetDetails:true});
    assert.deepEqual(r.resetCredits,{availableCount:2});
  }
});

test('Home identity uses only account/read with no refresh and returns the matching digest or nothing',async()=>{
  const account='00000000-0000-4000-8000-000000000098',user='local-only';
  const data={account:{type:'chatgpt',email:'PRIVATE'},userId:user,workspaceRouting:{chatgptAccountId:account}};
  const f=fixture(data,{identity:true}),permit=async()=>true;
  assert.equal(await f.read({permit}),createHash('sha256').update(account+'/'+user).digest('hex'));
  assert.deepEqual(f.sent.map(m=>m.method),['initialize','initialized','account/read']);
  assert.deepEqual(f.sent[2].params,{refreshToken:false});
  assert.equal(f.sent[0].params.capabilities.experimentalApi,true);
  assert.doesNotMatch(JSON.stringify(f.sent),/PRIVATE|local-only/);
  for(const changed of [{userId:null},{workspaceRouting:null},{account:{type:'apiKey'}}])
    await assert.rejects(fixture({...data,...changed},{identity:true}).read({permit}),matches('QUOTA_PROTOCOL'));
  const denied=fixture(data,{identity:true});
  await assert.rejects(denied.read({permit:async()=>false}),matches('QUOTA_CANCELLED'));
  assert.equal(denied.launches.length,0);
});
