import {optedIn,grantFixture} from './privacy-fixture.mjs';
// Keep the shipped command files byte-identical while covering all 0.8.2 suites.
import './speed.cases.mjs';
import './insights.cases.mjs';
import './local-stats.cases.mjs';
import './export.cases.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {Script} from 'node:vm';
import {appendFile,writeFile,readFile,copyFile,utimes,unlink,mkdtemp,mkdir,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Ledger,Tail,usage,findRollout} from '../src/telemetry.mjs';
import {appURL,selectPage,socketURL,readWidget,readAssets,IsolatedWidget} from '../src/bridge.mjs';
import {defaults} from '../src/settings.mjs';

const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const row=(type,payload)=>({timestamp:'2026-12-12T03:00:00Z',type,payload});
const meta=row('session_meta',{id:A,cwd:'project-private',cli_version:'0.177.1',source:'vscode'});
const start=id=>row('event_msg',{type:'task_started',turn_id:id});
const number=n=>({input_tokens:8*n,cached_input_tokens:5*n,cache_write_input_tokens:0,
  output_tokens:2*n,reasoning_output_tokens:n,total_tokens:10*n});
const response=(id,turn,sub,total)=>row('token_usage_record',{thread_id:A,turn_id:turn,response_id:id,
  model:'unit-test',usage:number(1),turn_token_usage:number(sub),thread_token_usage:number(total)});
const count=(n,window=40)=>row('event_msg',{type:'token_count', info:{
  model_context_window:window,total_token_usage:number(n),last_token_usage:number(1),last_usage_includes_reasoning:true}});
function run(...rows) {
  const s=new Ledger(A);
  [meta,...rows].forEach(x=>s.ingest(JSON.stringify(x)));
  return s;
}
test('reported usage does not double count reasoning or cache',()=>{
  const item=usage(number(1));
  assert.deepEqual([item.total,item.nonCached,item.hitPct,item.reasoning],[10,3,62.5,1]);
  assert.equal(usage(number(0)).hitPct,null);
});
test('invalid and synthetic usage unavailable',()=>{
  for (const over of [{cached_input_tokens:12},{reasoning_output_tokens:3},{input_tokens:-1},{total_tokens:40}])
    assert.equal(usage({...number(1),...over}),null);
  assert.equal(usage({...number(1),cached_input_tokens:undefined}).nonCached,null);
});
test('single response / turn / thread / window are separate',()=>{
  const s=run(response('a','t',1,1),count(1),response('b','t',2,2),count(2),
    start('u'),response('c','u',1,3),count(3));
  const v=s.view();
  assert.deepEqual([v.last.total,v.turn.total,v.thread.total,v.context.percent],[10,10,30,25]);
  assert.equal(v.paired,true); assert.equal(s.audit.matched,3);assert.equal(s.audit.turnChecks,1);
  assert.equal(s.audit.threadChecks,2);assert.equal(s.audit.threadDifferences,0);
});
test('duplicate snapshots replace and duplicate response IDs do not accumulate',()=>{
  const one=response('a','t',1,1);
  const s=run(one,count(1),one,count(1));
  assert.equal(s.audit.duplicates,1);assert.equal(s.view().thread.total,10);
});
test('late count / new turn / compaction markers degrade without guessing',()=>{
  const s=run(response('a','t',1,1),count(1),response('b','t',2,2));
  assert.equal(s.view().paired,false);assert.equal(s.view().thread.total,20);
  s.apply(count(9));assert.equal(s.view().context.quality,'last-only');
  assert.equal(s.view().thread.total,20);assert.equal(s.audit.sameLastOnly,1);
  const other=count(2);other.payload.info.last_token_usage=number(7);
  s.apply(other);assert.equal(s.view().context,null);
  s.apply(start('u'));assert.equal(s.view().turn,null);
  s.apply(row('compacted',{}));assert.equal(s.view().context,null);assert.equal(s.audit.compactionMarkers,1);
});
test('forked header cannot switch identity or leak parent context',()=>{
  const s=new Ledger(B);
  s.apply(row('session_meta',{id:B,forked_from_id:A,source:{subagent:{}}}));
  s.apply(meta);s.apply(count(5));assert.equal(s.view().context,null);
  const own=response('own','child-turn',1,1);own.payload.thread_id=B;s.apply(own);
  s.apply(count(1));assert.equal(s.view().thread.total,10);assert.equal(s.child,true);
  assert.equal(s.audit.parentHeaders,1);
});
test('quota-only snapshot, dynamic cycles, timestamps and null capacity',()=>{
  const s=run(count(1,null),row('event_msg',{type:'token_count',info:null,rate_limits:{
    limit_id:'sample',primary:null,secondary:{used_percent:42,window_minutes:900,resets_at:1000000}}}));
  const v=s.view();
  assert.equal(v.context.percent,null);assert.equal(v.autoCompactThreshold,null);
  assert.equal(v.last,null);assert.equal(v.thread.total,10);
  assert.deepEqual(v.windows[0].windows,[{name:'secondary',remainingPct:58,usedPct:42,minutes:900,resetsAt:'1970-01-12T13:46:40.000Z'}]);
});
test('mismatch in thread metadata and foreign subagent events',()=>{
  const s=run();
  assert.throws(()=>s.apply(row('session_meta',{id:B})),/MISMATCH/);
  const bad=response('a','t',1,1); bad.payload.thread_id=B;s.apply(bad);
  assert.equal(s.view().thread,null);assert.equal(s.audit.foreign,1);
  assert.throws(()=>new Ledger('../a'),/INVALID/);
  assert.throws(()=>new Ledger(A).apply(count(1)),/MISSING/);
});
test('turn context, settings, state and no private paths/text in view',()=>{
  const s=run(start('t'),row('turn_context',{turn_id:'t',model:'m1',effort:'high'}),
    row('event_msg',{type:'thread_settings_applied',thread_settings:{model:'m2',reasoning_effort:'low'}}),
    row('response_item',{type:'function_call',arguments:'PRIVATE'}),
    row('event_msg',{type:'task_complete',turn_id:'t'}));
  assert.deepEqual([s.view().model,s.view().effort,s.view().state,s.audit.toolItems],['m2','low','task_complete',1]);
  assert.doesNotMatch(JSON.stringify(s.view()),/project-private|PRIVATE/);
});
test('tail follows exact UUID and buffers partial lines across read boundaries',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'pt-unit-'));
  const sub=join(dir,'2026','12','12');
  await mkdir(sub,{recursive:true});
  const file=join(sub,'rollout-date-'+A+'.jsonl');
  try {
    const pre=JSON.stringify(meta)+'\n';
    const line=Buffer.from(JSON.stringify(count(1))+'\n');
    await writeFile(file,Buffer.concat([Buffer.from(pre),line.subarray(0,62)]));
    await assert.rejects(findRollout(B,dir),/NO_LOG/);
    const t=new Tail(await findRollout(A,dir),A);
    do {await t.refresh(45);} while(!t.caughtUp);
    assert.equal(t.ledger.view().thread,null);
    await appendFile(file,line.subarray(62));
    assert.equal((await t.refresh()).thread.total,10);
    await t.refresh();assert.equal(t.ledger.audit.counts,1);
    await writeFile(file,pre);
    assert.equal((await t.refresh()).thread,null);
  } finally {
    await unlink(file);await rmdir(sub);await rmdir(join(dir,'2026','12'));await rmdir(join(dir,'2026'));await rmdir(dir);
  }
});
test('application gate never accepts an ordinary site, prewarm, overlay or foreign host',()=>{
  assert.equal(appURL('app://-/index.html'),true);
  for (const url of ['https://chatgpt.com','app://x/index.html','app://-/index.html?initialRoute=%2Favatar-overlay',
    'app://-/index.html?initialRoute=%2Fchatgpt%2Fquick-chat-prewarm','app://user@-/index.html','file:///index.html'])
    assert.equal(appURL(url),false);
});
test('port, target id, page uniqueness and exact WS path enforced',()=>{
  const id='abcdef0123456789abcdef0123456789';
  const t={id,url:'app://-/index.html',type:'page',webSocketDebuggerUrl:'ws://127.0.0.1:50001/devtools/page/'+id};
  assert.equal(selectPage([t],50001),t.webSocketDebuggerUrl);
  assert.throws(()=>selectPage([t,t],50001),/AMBIGUOUS/);
  assert.throws(()=>selectPage([{...t,type:'worker'}],50001),/NO_APP/);
  for (const bad of ['ws://localhost:50001/','ws://192.0.2.1:50001/','ws://127.0.0.1:50002/'])
    assert.throws(()=>socketURL({...t,webSocketDebuggerUrl:bad+'devtools/page/'+id},50001),/ENDPOINT/);
});
test('widget syntax and restricted integration surface',async()=>{
  const src=await readWidget();
  assert.doesNotMatch(src,/innerHTML|electronBridge|localStorage|sessionStorage|\.cookie|XMLHttpRequest|WebSocket|fetch\s*\(|\.pushState\s*=|\.replaceState\s*=/);
});
test('four archival insertion points remain parseable, the panel has no task or organiser UI',async()=>{
  const raw=await readFile(new URL('../src/widget.js',import.meta.url),'utf8');
  const panel=await readFile(new URL('../src/panel-ui.js',import.meta.url),'utf8');
  const combined=await readWidget();
  for(const name of ['TASKS','INSIGHTS','COMPACTION','MODEL_CACHE']) {
    const marker='/* '+name+'_UI */';
    assert.equal(raw.split(marker).length,2);
    assert(!combined.includes(marker));
  }
  for(const text of [combined,raw,panel]) for(const end of ['\n','\r\n']) new Script(text.replace(/\r?\n/g,end));
  assert.equal(combined.split(panel).length,2);
  assert.doesNotMatch(combined,/createTasks\(|setupTasks\(|createSessions\(|taskMemory|taskAction|taskRemovals|pt-task-notice/);
  assert.equal(IsolatedWidget.prototype.updateTasks,undefined);
});

test('the exact panel marker opts into the ordered stylesheets and legacy renderers get only the base CSS',async()=>{
  const assets=await readAssets(), marker='const design=typeof createPanelUI';
  assert.equal(assets.file.split(marker).length,2);
  const [base,...styles]=await Promise.all(['widget','panel','center','context','quota-ui','release-ui','privacy-ui']
    .map(name=>readFile(new URL('../src/'+name+'.css',import.meta.url),'utf8')));
  // Capture the production mount payload without running renderer code in Node.
  for(const [file,expected] of [
    [assets.file,'@layer base {\n'+base+'\n}\n'+styles.join('\n')],
    [assets.file.replace(marker,'const design = typeof createPanelUI'),base]
  ]) {
    const widget=new IsolatedWidget(null);
    widget.evaluate=async expression=>{
      const prefix=file+'(1,';
      assert(expression.startsWith(prefix) && expression.endsWith(')'));
      assert.equal(JSON.parse(expression.slice(prefix.length,-1)).css,expected);
      return true;
    };
    assert(await widget.mount({...assets,file}));
  }
});

test('legacy task flags cannot allocate probes, subscribe to another cursor or consume child activity',()=>{
  const ledger=new Ledger(A,{tasks:true});
  const child={agent_thread_id:B,kind:'completed',occurred_at_ms:1};
  for(const e of [meta,start('t'),row('event_msg',{type:'sub_agent_activity',...child}),
    row('event_msg',{type:'item_completed',item:{type:'SubAgentActivity',...child}}),response('one','t',1,1),count(1)]) {
    ledger.ingest(JSON.stringify(e));
  }
  assert(!('tasks' in ledger));
  assert.equal(Tail.prototype.forTasks,undefined);
  assert.equal(ledger.view().thread.total,10);
  assert(!JSON.stringify(ledger.view()).includes(B));
});

test('an incremental primary read rejects a foreign replacement that grew without changing file identity',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'pt-verify-')), file=join(dir,'sample.jsonl');
  t.after(async()=>{await unlink(file);await rmdir(dir);});
  await writeFile(file,JSON.stringify(meta)+'\n');
  await utimes(file,100,100);
  const tail=new Tail(file,A);
  await tail.refresh();
  await writeFile(file,JSON.stringify(row('session_meta',{...meta.payload,id:B}))+'\n'+JSON.stringify(start('t'))+'\n');
  await utimes(file,200,200);
  await assert.rejects(tail.refresh(),/THREAD_MISMATCH/);
});

test('a stale task-only pulse cannot activate a reader, reload and rejected primary commits still recover',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'pt-single-'));
  const src=join(dir,'src'),run=join(dir,'.runtime'),sessions=join(dir,'sessions');
  const logs=join(sessions,'2026','02','01');
  const names=['runner','privacy','quota-reader','quota-history','children','composition','price-feed','network-env','cost','overview','overview-cache','bridge','render-assets','settings','telemetry','timing','rollout','sidebar','compaction','speed-labels','speed','insights',
    'local-stats','model-cache'].map(name=>name+'.mjs');
  const file=join(logs,'rollout-test-'+A+'.jsonl');
  t.after(async()=>{
    for (const path of [...names.map(name=>join(src,name)),file,join(run,'status.json'),join(run,'privacy.json')]) {
      await unlink(path).catch(e=>{if(e.code!=='ENOENT')throw e;});
    }
    for (const folder of [logs,join(sessions,'2026','02'),join(sessions,'2026'),sessions,run,src,dir]) await rmdir(folder);
  });
  for (const folder of [src,run,logs]) await mkdir(folder,{recursive:true});
  for (const name of names) await copyFile(new URL('../src/'+name,import.meta.url),join(src,name));
  await writeFile(file,[meta,start('t'),response('r','t',1,1),count(1)].map(x=>JSON.stringify(x)).join('\n')+'\n');
  const {watch}=await import(pathToFileURL(join(src,'runner.mjs')).href);
  const report={switches:0,reloads:0}, updates=[];
  const stale={...defaults,tasks:true,taskDone:true,sidebar:true,sidebarState:true,
    context:false,usage:false,quota:false,speed:false,localStats:false,modelCache:false,compaction:false};
  let step=0;
  await grantFixture(run);
  await watch({config:{privacy:optedIn},
    cdp:{open:true},
    pulse(){
      step++;
      assert(step<=5);
      return {epoch:step,generation:1+report.reloads,mounted:true,transitions:0,active:true,
        id:A,kind:'composer',sessionState:'identified',taskReset:0,taskRevision:-1,
        settings:{...stale,usage:step>1},sideIds:step===1?[A,B]:[],
        action:step===2?'reload':step===5?'remove':null,taskAction:{op:'follow',slot:0,epoch:step}};
    },
    mount(){return true;},
    update(id,snapshot,settings){
      assert.equal(id,A);
      assert(!Object.hasOwn(settings,'tasks'));
      assert.equal(settings.sidebarState,false);
      assert.equal(snapshot.thread.total,10);
      updates.push(step);
      return step!==3;
    },
    updateSidebar(){assert.fail('batch hint request reached the UI');},
    updateTasks(){assert.fail('retired callback reached the UI');}
  },report,sessions);
  assert.deepEqual(updates,[3,4]);
  assert.equal(report.reloads,1);
  assert.equal(report.tasksSeen,undefined);
  assert.doesNotMatch(await readFile(join(run,'status.json'),'utf8'),/11111111|22222222|taskAction|tasksSeen/);
});
test('panel assets are isolated from the host theme and retired visual elements',async()=>{
  const {readAssets}=await import('../src/bridge.mjs');
  const {readFile}=await import('node:fs/promises');
  const {file,css,panelCss}=await readAssets();
  const module=await readFile(new URL('../src/panel-ui.js',import.meta.url),'utf8');
  assert.equal(file.split('function createPanelUI(').length,2);
  assert.doesNotMatch(module,/document\.(querySelector|body|documentElement)|setInterval|localStorage|sessionStorage/);
  assert.doesNotMatch(panelCss,/@import|url\(|:host-context/i);
  assert.doesNotMatch(css,/\.(?:pt-preferences|pt-readout|pt-speeds|speed-stats|turn-speed|speed-graph|mc-menu|mc-hero)\b/);
  for(const source of [module,panelCss,css]) assert(source.trim());
});

test('Windows preflight checks identity, capabilities and CLI provenance independently of version',
  {skip:process.platform!=='win32'},()=>{
    const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const fixture=fileURLToPath(new URL('./preflight.ps1',import.meta.url));
    const raw=execFileSync(shell,[
      '-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned','-File',fixture
    ],{windowsHide:true,timeout:15000,encoding:'utf8'});
    assert.deepEqual(JSON.parse(raw),{
      supported:'READY',
      current:'READY',future:'READY',
      packageUpdate:'READY',
      binaryUpdate:'READY',
      running:'DESKTOP_RUNNING',
      previous:'DESKTOP_RUNNING',
      wrongArchitecture:'UNSUPPORTED_HOST',
      unhealthy:'PACKAGE_UNTRUSTED',
      untrusted:'PACKAGE_UNTRUSTED',
      development:'PACKAGE_UNTRUSTED',
      wrongFamily:'PACKAGE_COUNT',
      wrongEntry:'UNSUPPORTED_HOST',
      wrongExe:'UNKNOWN_EXECUTABLE',
      renamed:'UNSUPPORTED_HOST',
      cli:{build:'0123456789abcdef',size:123,digest:'a'.repeat(64)},
      ambiguous:'QUOTA_CLI',unrelated:'QUOTA_CLI',noMain:'MAIN_COUNT',
      restart:{
        bare:true,valued:true,quoted:true,ordinary:false,similar:false,suffix:false,empty:false,
        embedded:false,positional:false,unknown:false,unsupported:false,multiple:false,none:false,
        childOnly:false,debug:false,malformed:false,overflow:false,address:false,pipe:false,futureFlag:false
      },
      resume:{
        inherited:'CANDIDATE',quoted:true,missing:'ARGUMENTS_MISSING',malformed:'ARGUMENTS_MISSING',moved:'ARGUMENTS_MISSING',
        duplicate:'ARGUMENTS_MISSING',pipe:'ARGUMENTS_MISSING',exposed:'ARGUMENTS_MISSING',multiple:'OWNER_MISMATCH',
        session:'OWNER_MISMATCH',user:'OWNER_MISMATCH',untrusted:'PACKAGE_UNTRUSTED',verified:true,
        reused:'OWNER_MISMATCH',wrongOwner:'BIND_MISMATCH',wrongBind:'BIND_MISMATCH'
      },
      restored:'READY'
    });
  });

test('Silent launcher restricts arguments and propagates the synthetic runner exit status',
  {skip:process.platform!=='win32'},async t=>{
    const {copyFile,readFile,realpath,rm}=await import('node:fs/promises');
    const {spawnSync}=await import('node:child_process');
    const dir=await mkdtemp(join(await realpath(tmpdir()),'powertools launcher '));
    t.after(async()=>{
      for(const file of ['modes','Silent.vbs','src/silent.ps1','src/runner.mjs','nodejs/node.exe']) {
        // An exited Windows image can remain mapped briefly on hosted runners.
        // Retry only transient sharing errors on this fixture's known files.
        for(let attempt=0;;attempt++){
          try{await rm(join(dir,file),{force:true});break}
          catch(e){
            if(attempt===12||!['EBUSY','EPERM','EACCES'].includes(e.code))throw e;
            await new Promise(done=>setTimeout(done,150*(attempt+1)));
          }
        }
      }
      await rmdir(join(dir,'src'));
      await rmdir(join(dir,'nodejs'));
      await rmdir(dir);
    });
    await mkdir(join(dir,'src'));
    await mkdir(join(dir,'nodejs'));
    // setup-node installs into the runner tool cache. Supply exactly the test
    // runtime to Silent.vbs without relying on a machine-wide Node install.
    const node=join(dir,'nodejs','node.exe');
    await copyFile(process.execPath,node);
    const {createHash}=await import('node:crypto');
    const hash=async file=>createHash('sha256').update(await readFile(file)).digest('hex');
    assert.equal(await hash(node),await hash(process.execPath));
    // Smoke-test the exact copy first. A Windows runner may need to scan a new
    // executable on first launch. Do not confuse that with the VBS contract.
    const childEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>!['programfiles','node_options','node_path'].includes(k.toLowerCase())));
    childEnv.DEXGRAFT_FIXTURE_ROOT=dir;
    const probe=spawnSync(node,['--version'],{cwd:dir,windowsHide:true,timeout:45000,encoding:'utf8',env:childEnv});
    assert.ifError(probe.error);
    assert.equal(probe.status,0,probe.stderr);
    assert.equal(probe.stdout.trim(),process.version);
    // Windows can reconstruct ProgramFiles when starting cscript, silently
    // substituting a machine-wide Node. Redirect this one lookup only in the
    // disposable fixture, preserving argument handling and exit propagation.
    const vbs=await readFile(new URL('../Silent.vbs',import.meta.url),'utf8');
    assert.equal(vbs.split('%ProgramFiles%').length,2);
    assert.ok(vbs.includes('shell.ExpandEnvironmentStrings("%ProgramFiles%") & "\\nodejs\\node.exe"'));
    const local=vbs.replace('%ProgramFiles%','%DEXGRAFT_FIXTURE_ROOT%');
    assert.equal(local.replace('%DEXGRAFT_FIXTURE_ROOT%','%ProgramFiles%'),vbs);
    await writeFile(join(dir,'Silent.vbs'),local);
    await copyFile(new URL('../src/silent.ps1',import.meta.url),join(dir,'src','silent.ps1'));
    const source=await readFile(join(dir,'src','silent.ps1'));
    assert.equal(source.subarray(0,3).toString('hex'),'efbbbf');
    await writeFile(join(dir,'src','runner.mjs'),`
      import {appendFileSync,realpathSync} from 'node:fs';
      if (realpathSync(process.execPath)!==realpathSync('nodejs/node.exe')) process.exit(2);
      appendFileSync('modes',process.argv.slice(2).join(' ')+'\\n');
      if(process.env.FIXTURE_FAILURE==='1') process.exitCode=2;
    `);
    const host=join(process.env.SystemRoot,'System32','cscript.exe');
    function run(args,fail=false) {
      const result=spawnSync(host,['//B','//Nologo','//T:40',join(dir,'Silent.vbs'),...args],{
        cwd:dir,windowsHide:true,timeout:45000,env:{...childEnv,FIXTURE_FAILURE:fail?'1':'0'}
      });
      assert.ifError(result.error);
      return result.status;
    }
    assert.equal(run(['invalid']),2);
    assert.equal(run(['alias','verify']),2);
    assert.equal(run([]),0);
    assert.equal(run(['alias']),0);
    assert.equal(run(['verify']),0);
    assert.equal(run(['verify'],true),2);
    assert.equal(run([],true),2);
    assert.equal(await readFile(join(dir,'modes'),'utf8'),'start --silent\nalias --silent\ninspect\ninspect\nstart --silent\n');
  });


test('bridge only exposes safe numerical tool counts, confirmed cache changes and grouped overview rows',async()=>{
  const w=new IsolatedWidget(null);
  let data;
  w.evaluate=s=>{data=JSON.parse('['+s.split('(').at(-1).slice(0,-1)+']');return true;};
  const at='2026-12-12T22:12:21.000Z', sample={at,toolCalls:5,call_id:'PRIVATE'};
  const speed={latest:sample,current:{...sample,toolCalls:0},points:[sample]};
  const drop={at,prevHitPct:89,hitPct:17,intervalMs:35000,nonCached:83};
  const view={speed,cacheDrop:{...drop,secret:'PRIVATE'}};
  await w.update(A,view);
  assert.equal(data[1].speed.latest.toolCalls,5);
  assert.equal(data[1].speed.current.toolCalls,0);
  assert(!('toolCalls' in data[1].speed.points[0]));
  assert.deepEqual(data[1].cacheDrop,drop);
  assert(!JSON.stringify(data).includes('PRIVATE'));
  for(const value of [null,-1,2.1,'3',Number.MAX_SAFE_INTEGER+1]) {
    sample.toolCalls=value;
    await w.update(A,view,{...defaults,usage:false});
    assert.equal(data[1].speed.latest.toolCalls,null);
    assert(!('cacheDrop' in data[1]));
  }
  await w.overview(45,{at,files:1,skipped:0,limited:false,path:'PRIVATE',rows:[{day:'2026-12-12',hour:3,count:5,title:'PRIVATE'}]},8);
  assert.equal(data[0],45);assert.equal(data[2],8);assert.equal(data[1].rows[0].count,5);
  assert(!JSON.stringify(data).includes('PRIVATE'));
});
test('bridge projects live quota, usage and context down to bounded display fields',async()=>{
  const w=new IsolatedWidget(null), extra={body:'PRIVATE'};
  let data;
  w.evaluate=expr=>{
    assert.doesNotMatch(expr,/PRIVATE/);
    data=JSON.parse('['+expr.split('?.update(')[1].slice(0,-1)+']')[1];
    return true;
  };
  const at='2026-12-12T02:00:40Z', expected=usage(number(1)), contaminated={...extra,...expected};
  const window={...extra,name:'primary',minutes:60,remainingPct:75,usedPct:25,resetsAt:at,
    history:[extra,...Array(325).fill(25)],observed:[extra,...Array(325).fill(at)]};
  const group={...extra,id:'codex',at,plan:'plus',windows:[window]};
  await w.update(A,{...extra,model:extra,effort:extra,asOf:extra,paired:extra,
    context:{...extra,at,capacity:30,tokens:10,delta:-5,quality:'paired'},
    last:contaminated,turn:contaminated,thread:contaminated,recentResponses:Array(15).fill({...contaminated,at}),
    speed:{latest:{at,output:extra,model:'多模型'},current:{model:extra},points:[{rate:extra,model:'多模型'}]},
    compaction:{count:extra,events:[{...extra,before:{tokens:extra},after:{at:extra},delta:extra}]},
    windows:[group]});
  assert.deepEqual([data.speed.latest.model,data.speed.points[0].model],['multi-model','multi-model']);
  assert.equal(data.context.delta,-5);
  for (const key of ['last','turn','thread']) assert.deepEqual(data[key],expected);
  assert.equal(data.recentResponses.length,12);
  assert.deepEqual(data.recentResponses[0],{at,input:8,cached:5,total:10});
  assert.deepEqual(data.windows[0].windows[0].observed,Array(320).fill(at));
  assert.deepEqual(data.windows[0].windows[0].history,Array(320).fill(25));
  assert.equal(data.windows[0].windows[0].historyLimited,true);
  await w.update(A,{windows:[{...group,windows:[{...window,history:[25,extra,26],observed:[at,at,at]}]}]});
  assert.equal(data.windows[0].windows[0].history,undefined);
  assert.equal(data.windows[0].windows[0].observed,undefined);
  await w.update(A,{windows:[group],context:extra,thread:contaminated},{...defaults,quota:false,context:false,usage:false});
  for (const key of ['windows','context','thread','recentResponses']) assert(!Object.hasOwn(data,key));
});
test('bridge separates local quota history and manual results, including nested points and failures',async()=>{
  const w=new IsolatedWidget(null),extra={path:'PRIVATE'};
  let report;
  w.evaluate=expr=>{
    assert.doesNotMatch(expr,/PRIVATE/);
    const [ticket,r,epoch]=JSON.parse('['+expr.split('?.quotaReport(')[1].slice(0,-1)+']');
    assert.deepEqual([ticket,epoch],[2,4]);
    report=r;
    return true;
  };
  const at='2026-12-12T02:00:40Z',resetsAt='2026-12-12T03:00:40Z';
  const point={...extra,at,remainingPct:50},points=Array(325).fill(point);
  const cycle={...extra,resetsAt,points};
  const series={...cycle,id:'codex',plan:'plus',name:'secondary',minutes:10080,previous:Array(4).fill(cycle)};
  const local={...extra,kind:'local',manual:extra,groups:extra,data:{...extra,files:2,limited:true,series:Array(9).fill(series)}};
  assert(await w.quotaReport(2,local,4));
  assert.deepEqual(Object.keys(report).sort(),['data','kind']);
  assert.equal(report.data.series.length,8);
  const first=report.data.series[0];
  assert.deepEqual([first.id,first.plan,first.name,first.minutes,first.resetsAt],['codex','plus','secondary',10080,resetsAt]);
  assert.equal(first.points.length,320);
  assert.equal(first.previous.length,3);
  assert.equal(first.previous[0].points.length,320);
  assert.deepEqual(first.previous[0].points[0],{at,remainingPct:50});
  const window={...extra,resetsAt,name:'primary',minutes:300,remainingPct:75,usedPct:25};
  const group={...extra,at,plan:'pro',id:'codex',blocked:true,windows:[window]};
  const online={...extra,kind:'online',manual:3,data:extra,groups:[group]};
  assert(await w.quotaReport(2,online,4));
  assert.deepEqual(report,{kind:'online',manual:3,groups:[{id:'codex',at,plan:'pro',blocked:true,windows:[
    {resetsAt,name:'primary',minutes:300,remainingPct:75,usedPct:25}]}]});
  for (const error of ['QUOTA_TIMEOUT','PRIVATE']) {
    assert(await w.quotaReport(2,{...online,error},4));
    assert.deepEqual(report,{kind:'online',manual:3,error:error==='PRIVATE'?'QUOTA_UNAVAILABLE':error});
  }
  assert(await w.quotaReport(2,{...local,error:'PRIVATE'},4));
  assert.deepEqual(report,{kind:'local',error:'QUOTA_HISTORY'});
  assert.equal(await w.quotaReport(2,{kind:'PRIVATE'},4),false);
  assert.equal(await w.quotaReport(2,{...online,manual:extra},4),false);
});
test('device overview without a composer reuses the scan across periods, rejects stale work and refreshes from disk',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'pt-hub-run-'));
  const src=join(dir,'src'),rt=join(dir,'.runtime'),sessions=join(dir,'sessions');
  const at=new Date(), pad=n=>String(n).padStart(2,'0');
  const y=join(sessions,String(at.getFullYear())),m=join(y,pad(1+at.getMonth())),day=join(m,pad(at.getDate()));
  const modules=['runner','privacy','quota-reader','quota-history','children','composition','price-feed','network-env','cost','overview','overview-cache','settings','telemetry','timing','rollout','bridge','render-assets','compaction','sidebar','speed-labels','speed','insights','local-stats','model-cache'];
  const file=join(day,'rollout-test-'+B+'.jsonl');
  t.after(async()=>{
    for(const path of [...modules.map(s=>join(src,s+'.mjs')),file,join(rt,'overview-cache.json'),join(rt,'status.json'),join(rt,'privacy.json')])
      await unlink(path).catch(e=>{if(e.code!=='ENOENT')throw e;});
    for (const folder of [day,m,y,sessions,src,rt,dir]) await rmdir(folder);
  });
  for(const path of [day,src,rt]) await mkdir(path,{recursive:true});
  for(const name of modules) await copyFile(new URL('../src/'+name+'.mjs',import.meta.url),join(src,name+'.mjs'));
  const row=(type,payload)=>JSON.stringify({timestamp:at.toISOString(),type,payload})+'\n';
  const u={input_tokens:400,cached_input_tokens:250,output_tokens:120,total_tokens:520};
  await writeFile(file,row('session_meta',{id:B,cwd:'PRIVATE'})+
    row('turn_context',{thread_id:B,turn_id:'a',model:'alpha',effort:'medium'})+
    row('token_usage_record',{thread_id:B,turn_id:'a',model:'alpha',response_id:'r',usage:u,turn_token_usage:u,thread_token_usage:u}));
  const {watch}=await import(pathToFileURL(join(src,'runner.mjs')).href);
  const received=[];let n=0;
  await grantFixture(rt);
  await watch({config:{privacy:optedIn},cdp:{open:true},async pulse(){
    n++;
    if(n===3) await writeFile(file,row('session_meta',{id:B})+
      row('turn_context',{thread_id:B,turn_id:'b',model:'alpha',effort:'medium'})+
      row('token_usage_record',{thread_id:B,turn_id:'b',model:'alpha',response_id:'r2',
        usage:{...u,output_tokens:130,total_tokens:530},turn_token_usage:u,thread_token_usage:u}));
    return {generation:1,epoch:8,transitions:0,mounted:true,active:true,settings:{...defaults,priceUpdates:false},sideIds:[],
      action:n>=8?'remove':null,overview:n>=7?null:{ticket:n<3?1:n<4?2:n<5?3:4,
        scan:n<5?1:4,period:n===3?'all':n===4?'yesterday':'today',scope:'device'}};
    },waitForOverview(){return new Promise(r=>setTimeout(r,150));
    },overview(ticket,r,epoch){received.push([ticket,epoch,r.rows.map(x=>x.total)]);return true;},
    update(){assert.fail('No current session');}
  },{switches:0,reloads:0},sessions);
  assert.deepEqual(received,[[1,8,[520]],[2,8,[520]],[3,8,[]],[4,8,[530]]]);
  assert.doesNotMatch(await readFile(join(rt,'overview-cache.json'),'utf8'),/PRIVATE|22222222-|rollout|thread_id/);
  assert.doesNotMatch(await readFile(join(rt,'status.json'),'utf8'),/PRIVATE|22222222|rows|alpha/);
  assert.deepEqual(JSON.parse(await readFile(join(rt,'status.json'),'utf8')).pricing,
    {price:'builtin',fx:'builtin',priceIssue:null,fxIssue:null});
});

test('watch joins only selected descendants, projects independent prices and rebinds safely',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'pt-agent-watch-'));
  const src=join(dir,'src'),rt=join(dir,'.runtime'),sessions=join(dir,'sessions'),logs=join(sessions,'2025','02','01');
  const names=['runner','privacy','quota-reader','quota-history','children','composition','price-feed','network-env','cost','overview','overview-cache','settings','telemetry','timing','rollout','bridge','render-assets','compaction','sidebar','speed-labels','speed','insights','local-stats','model-cache'];
  const paths=[];
  t.after(async()=>{
    for (const file of paths.concat([join(rt,'status.json'),join(rt,'overview-cache.json'),join(rt,'privacy.json')]))
      await unlink(file).catch(e=>{if(e.code!=='ENOENT')throw e;});
    for (const p of [logs,join(sessions,'2025','02'),join(sessions,'2025'),sessions,src,rt,dir]) await rmdir(p);
  });
  for (const path of [src,rt,logs]) await mkdir(path,{recursive:true});
  for(const name of names) {
    const target=join(src,name+'.mjs');
    await copyFile(new URL('../src/'+name+'.mjs',import.meta.url),target);
    paths.push(target);
  }
  const C='33333333-3333-4333-8333-333333333333',D='44444444-4444-4444-8444-444444444444';
  for(const [id,parent,n] of [[A,null,1],[B,A,2],[C,B,4],[D,null,8]]) {
    const path=join(logs,'rollout-test-'+id+'.jsonl'),model='gpt-6.2-sol';
    const rec=row('token_usage_record',{thread_id:id,turn_id:'turn',model,response_id:'rsp'+n,
      usage:number(n),turn_token_usage:number(n),thread_token_usage:number(n)});
    const head=row('session_meta',{id,...(parent?{forked_from_id:parent,source:{subagent:{thread_spawn:{parent_thread_id:parent}}}}:{})});
    const lines=[head,rec,rec];
    if(id===B) lines.push(row('token_usage_record',{...rec.payload,response_id:'packed'}),
      row('compacted',{message:'x'.repeat(1200000),compaction_response_id:'packed'}));
    await writeFile(path,lines.map(x=>JSON.stringify(x)+'\n').join(''));
    paths.push(path);
  }
  const {watch}=await import(pathToFileURL(join(src,'runner.mjs')).href);
  const {DatabaseSync}=await import('node:sqlite');
  const path=join(dir,'state_5.sqlite'),db=new DatabaseSync(path);
  paths.push(path);
  db.exec('CREATE TABLE threads(id TEXT PRIMARY KEY,thread_section_id TEXT); CREATE TABLE thread_sections(id TEXT PRIMARY KEY,name TEXT)');
  db.prepare('INSERT INTO thread_sections VALUES(?,?)').run(C,'Section demo');
  db.prepare('INSERT INTO threads VALUES(?,?)').run(A,C);
  db.close();
  const home=process.env.CODEX_HOME;
  process.env.CODEX_HOME=dir;
  t.after(()=>{if(home===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=home;});
  const queries=t.mock.method(DatabaseSync.prototype,'prepare');
  const totals=[],details=[];
  let phase=0,n=0;
  await grantFixture(rt);
  await watch({config:{privacy:optedIn},cdp:{open:true},pulse(){
    assert(++n<80);
    const id=phase===4?B:phase===5?D:A;
    const thread=phase===1 || phase===4;
    return {active:true,kind:'composer',id,generation:1,epoch:id===A?1:id===B?2:3,transitions:0,mounted:true,
      settings:{...defaults,includeAgents:phase!==3,priceUpdates:false},sideIds:[],hasData:true,
      statsQuery:[2,3,5].includes(phase)?{grain:'day'}:null,
      overview:phase===0||thread?{scope:thread?'thread':'device',ticket:phase+1,period:'all'}:null,
      action:phase===6?'remove':null};
  },waitForOverview(){return new Promise(resolve=>setTimeout(resolve,30));},
  overview(ticket,report){
    assert.equal(ticket,phase+1);
    if(phase===0){
      assert.equal(report.sections[0].label,'Section demo');
      const assigned=report.bySection.filter(r=>r.sectionId===report.sections[0].id);
      assert.equal(assigned.reduce((n,r)=>n+r.total,0),70);
      assert.equal(assigned[0].activeCount,1);
    }else assert.equal(report.sections,undefined);
    totals.push([report.rows.reduce((s,r)=>s+r.total,0),report.agentCount,report.rows.filter(r=>r.agent).length]);
    assert.doesNotMatch(JSON.stringify(report),/11111111-|22222222-|33333333-|44444444-|owner|root/);
    phase++;return true;
  },update(id,s){
    const d=s?.localStats;
    if (d && d.agentStatus!=='pending') {
      const p=s.pricing;
      details.push([d.agentStatus,d.total.total,d.agentCount,p.detail.priced,p.cost.priced,s.thread.total]);
      if(d.agentCount) {
        assert.equal(p.detailAgents.length,2);
        assert(Math.abs(p.detail.usd-p.detailPrimary.usd-p.detailDescendants.usd)<1e-10);
      }
      phase++;
    }
    return true;
  }},{switches:0,reloads:0},sessions);
  assert.equal(queries.mock.calls.filter(c=>c.arguments[0].includes('thread_sections')).length,1);
  assert.deepEqual(totals,[[150,2,1],[70,2,1],[60,1,1]]);
  assert.deepEqual(details,[['ready',70,2,3,1,10],['off',10,undefined,1,1,10],['ready',80,0,1,1,80]]);
});
