import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dispatchTarget,eligible,lookup,stagingRef} from '../scripts/ci-candidate.mjs';
import {independent,mergeBarrier,publicationChecks,mainStatus,readAction,stageCandidate,waitCandidate,retireCandidate} from '../scripts/ci-stage.mjs';
import {actionsRequest,ownerId,PreflightFailed} from '../scripts/ci-evidence.mjs';

const sha='1'.repeat(40),base='2'.repeat(40),digest='a'.repeat(64);
const env={GITHUB_REPOSITORY:'GavinYeow123/DexGraft',GITHUB_REPOSITORY_ID:'1494779399',
  GITHUB_REF:'refs/heads/main',GITHUB_SHA:base,GITHUB_ACTOR_ID:String(ownerId),
  GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_RUN_ATTEMPT:'1',CANDIDATE:sha};
function history({parent=base,tip=base,stage=sha,changes=''}={}){
  return (cmd,...args)=>{
    if(cmd==='rev-parse'){
      if(args[0]==='HEAD'||args[0]==='origin/main')return tip;
      assert.equal(args[0],'refs/remotes/origin/'+stagingRef(sha));
      return stage;
    }
    if(cmd==='rev-list')return sha+' '+parent;
    assert.equal(cmd,'diff');
    for(const file of ['.github/workflows','scripts/ci-evidence.mjs','scripts/ci-stage.mjs','scripts/ci-candidate.mjs','scripts/engineering.mjs','scripts/tag-checks.mjs'])assert(args.includes(file));
    return changes;
  };
}

test('main polling retries only transient reads of the same SHA, never failed checks, ambiguity or writes',async()=>{
  const item={head_sha:sha,event:'push',head_branch:'main',status:'completed',conclusion:'failure'};
  const eof=Object.assign(Error('cli'),{stderr:'Get: unexpected EOF'});
  const calls=[],waits=[];
  const config={wait:async ms=>waits.push(ms),log:()=>{}};
  const result=await mainStatus(sha,async path=>{
    calls.push(path);
    if(calls.length===1)throw eof;
    if(calls.length===2)throw Object.assign(Error('fetch'),{cause:{code:'ECONNRESET'}});
    return {total_count:1,workflow_runs:[item]};
  },config);
  assert.equal(result.conclusion,'failure');
  assert.deepEqual(waits,[1000,3000]);
  assert.deepEqual([...new Set(calls)],['/actions/workflows/ci.yml/runs?event=push&branch=main&head_sha='+sha+'&per_page=2']);
  let count=0;
  await assert.rejects(mainStatus(sha,()=>{count++;throw eof},config),/cli/);
  assert.equal(count,3);
  await assert.rejects(mainStatus(sha,()=>{count++;throw Error('HTTP 403')},config),/403/);
  assert.equal(count,4);
  for(const bad of [{total_count:2,workflow_runs:[item,item]},...['head_sha','event','head_branch'].map(k=>
    ({total_count:1,workflow_runs:[{...item,[k]:'wrong'}]}))])
    await assert.rejects(mainStatus(sha,()=>bad,config));
  await assert.rejects(mainStatus(sha,()=>{count++},{...config,signal:AbortSignal.abort()}),/aborted/);
  assert.equal(count,4);
});

test('evidence GET retries cannot reach release, dispatch or rerun endpoints',async()=>{
  for(const path of ['/actions/workflows/ci.yml','/actions/runs/1','/actions/runs/1/attempts/2/jobs?per_page=100',
      '/actions/workflows/5/runs?event=workflow_dispatch&branch=main&head_sha='+base+'&per_page=100']){
    let calls=0;
    assert.equal(await readAction(path,async same=>{
      assert.equal(path,same);
      if(++calls===1)throw Object.assign(Error('cli'),{stderr:'unexpected EOF'});
      return 'fresh';
    },{wait:async()=>{},log:()=>{}}),'fresh');
    assert.equal(calls,2);
  }
  for(const forbidden of ['/actions/workflows/ci.yml/dispatches','/actions/runs/1/rerun','/releases','/actions/runs/1/../secrets'])
    await assert.rejects(readAction(forbidden,()=>assert.fail('not a GET')),/Unexpected metadata path/);
});

test('only a maintainer dispatch pinned to main can check an immutable child or rehearse main itself',()=>{
  assert.equal(dispatchTarget(env,history()),sha);
  assert.equal(dispatchTarget({...env,CANDIDATE:base},history()),base);
  assert(!eligible(base,base,history()));
  for(const change of [{GITHUB_ACTOR_ID:'42'},{GITHUB_REPOSITORY_ID:'1'},{GITHUB_REPOSITORY:'fork/DexGraft'},
      {GITHUB_EVENT_NAME:'pull_request'},{GITHUB_RUN_ATTEMPT:'2'},{GITHUB_REF:'refs/heads/other'},
      {CANDIDATE:'HEAD'},{CANDIDATE:'--help'},{CANDIDATE:sha+'\nscope=release'}])
    assert.throws(()=>dispatchTarget({...env,...change},history()));
  for(const data of [{stage:base},{parent:sha},{parent:base+' '+sha},{tip:sha},{changes:'scripts/ci-evidence.mjs'}])
    assert.throws(()=>dispatchTarget(env,history(data)));
});

function stageInput(){
  const calls=[];
  let current='';
  const git=(...args)=>{
    calls.push(args);
    if(args[0]==='ls-remote')return current;
    if(args[0]==='merge-base')return '';
    if(args[0]!=='-c')return history()(...args);
    assert.deepEqual(args.slice(0,-1),['-c','push.followTags=false','push','--no-follow-tags','origin']);
    const spec=args.at(-1);
    assert([sha+':refs/heads/dg-candidate/'+sha,':refs/heads/dg-candidate/'+sha].includes(spec));
    current=spec.startsWith(':')?'':sha+'\trefs/heads/dg-candidate/'+sha;
  };
  return {base,sha,digest,git,user:()=>ownerId,dispatch:(...args)=>calls.push(args),log:()=>{},
    calls,replace:()=>{current='different'}};
}

test('one staging ref, one main dispatch, no branch deletion on mismatch or retries',()=>{
  const input=stageInput(),first=stageCandidate(input);
  assert(first.created);
  assert.deepEqual(input.calls.at(-1),['workflow','run','ci.yml','--repo','GavinYeow123/DexGraft','--ref','main','-f','candidate='+sha]);
  const repeated=stageCandidate(input);
  assert(!repeated.created);
  retireCandidate(repeated,input.git);
  assert.equal(input.calls.filter(c=>c[0]==='workflow').length,1);
  input.replace();
  retireCandidate(first,input.git);
  assert.equal(input.calls.filter(c=>c[0]==='-c').length,1);
  const valid=stageInput();
  retireCandidate(stageCandidate(valid),valid.git);
  assert.equal(valid.calls.at(-1).at(-1),':refs/heads/dg-candidate/'+sha);
  assert.equal(stageCandidate({...input,user:()=>42}),undefined);
  assert.equal(stageCandidate({...input,git:history({changes:'workflow'})}),undefined);
});

test('unavailable evidence falls back to main full, observed failures block, pending work has a deadline',async()=>{
  const stage={base,sha,digest},workflow={id:100,state:'active',path:'.github/workflows/ci.yml'};
  const repo={id:1494779399,full_name:'GavinYeow123/DexGraft'};
  const run={head_sha:base,display_title:'Preflight '+sha,actor:{id:ownerId},triggering_actor:{id:ownerId},
    head_branch:'main',workflow_id:100,path:workflow.path,event:'workflow_dispatch',repository:repo,head_repository:repo,
    status:'in_progress',conclusion:null,run_attempt:1,id:77,created_at:new Date().toISOString()};
  const request=path=>path==='/actions/workflows/ci.yml'?workflow:{total_count:1,workflow_runs:[run]};
  const now=Date.now();let clock=now;
  await assert.rejects(waitCandidate(stage,request,{now:()=>clock,timeout:100,wait:async()=>{clock+=100}}),/Timed out/);
  const probes=[];
  const second=async path=>{
    probes.push(path);
    if(path==='/actions/runs/77')return {...run,status:'completed',conclusion:'success'};
    if(probes.length>2&&path==='/actions/workflows/ci.yml')
      Object.assign(run,{status:'completed',conclusion:'failure'});
    return request(path);
  };
  const bounded={now:()=>clock,timeout:5000,wait:async ms=>{clock+=ms}};
  await assert.rejects(waitCandidate(stage,second,bounded),PreflightFailed);
  assert.equal(probes[2],'/actions/runs/77');
  assert.equal(probes.filter(x=>x==='/actions/workflows/ci.yml').length,2);
  Object.assign(run,{status:'in_progress',conclusion:null});
  for(const changed of [{id:99},{run_attempt:2},{status:'completed',conclusion:'cancelled'}]){
    const drift=path=>path==='/actions/runs/77'?{...run,...changed}:request(path);
    await assert.rejects(waitCandidate(stage,drift,bounded),PreflightFailed);
  }
  assert.equal(await waitCandidate(stage,()=>{throw Error('metadata unavailable')}),null);
  const push={...env,GITHUB_EVENT_NAME:'push',GITHUB_SHA:sha,BASE:base};
  const lookupMain=(req,change={})=>lookup({...push,...change},history({tip:sha}),req,()=>({sha256:digest}));
  assert.equal(await lookupMain(request),null);
  assert.equal(await lookupMain(()=>{throw Error()}),null);
  Object.assign(run,{status:'completed',conclusion:'failure'});
  await assert.rejects(waitCandidate(stage,request),PreflightFailed);
  await assert.rejects(lookupMain(request),PreflightFailed);
  assert.equal(await lookupMain(request,{GITHUB_EVENT_NAME:'workflow_dispatch'}),null);
});

test('a pending local export drains even if the concurrent workflow lookup fails',async()=>{
  const signal=Promise.withResolvers(),finish=Promise.withResolvers();
  let ended=false;
  const probe=lookup({...env,GITHUB_EVENT_NAME:'push',BASE:base,GITHUB_SHA:sha},history({tip:sha}),
    async()=>{signal.resolve();throw Error('offline')},async()=>{await finish.promise;return {sha256:digest}})
    .finally(()=>{ended=true});
  await signal.promise;
  await new Promise(r=>setImmediate(r));
  assert(!ended);
  finish.resolve();
  assert.equal(await probe,null);
});

test('Actions GETs stay on the fixed repo and see fresh state on the second read',async t=>{
  let calls=0;
  t.mock.method(globalThis,'fetch',async(url,config)=>{
    assert.equal(url,'https://api.github.com/repos/GavinYeow123/DexGraft/actions/runs/77');
    assert.equal(config.redirect,'error');
    assert.equal(config.cache,'no-store');
    return Response.json({attempt:++calls});
  });
  for(const value of ['https://example.org','/actions/runs/../releases','/releases/latest','//other'])
    await assert.rejects(actionsRequest(value),/CI_PATH/);
  for(const attempt of [1,2])assert.deepEqual(await actionsRequest('/actions/runs/77'),{attempt});
  assert.equal(calls,2);
});

test('no tag creation from verify and no cache path for a preflight itself',()=>{
  const source=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
  const flow=source('.github/workflows/ci.yml');
  assert.match(flow,/workflow_dispatch:[\s\S]*TARGET: \$\{\{ needs\.impact\.outputs\.target }}/);
  assert.match(flow,/node scripts\/ci-candidate\.mjs dispatch\s+if \(\$env:TARGET -cne \$env:CANDIDATE[\s\S]*git checkout --detach \$env:CANDIDATE[\s\S]*\(git rev-parse HEAD\) -cne \$env:TARGET/);
  assert.match(flow,/TARGET: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.candidate \|\| github\.sha }}/);
  assert.match(flow,/CHECKS: \$\{\{ github\.event_name == 'workflow_dispatch' && 'full' \|\| 'measure' }}/);
  assert.match(flow,/CHECKS: \$\{\{ needs\.impact\.outputs\.binding != '' && 'compare' \|\| 'full' }}/);
  assert.match(flow,/if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/);
  assert.match(flow,/Nested reuse/);
  assert.match(flow,/Compare rebuilt preflight payloads[\s\S]*node scripts\/ci-candidate\.mjs rebuild/);
  for(const step of ['Run the full unit suite','Run the full ordered browser suite','Test native dialogs and child processes','Verify the complete synthetic online matrix']){
    const section=flow.split('name: '+step)[1].split('working-directory:')[0];
    assert.match(section,/if: env\.CHECKS == 'full'/);
  }
  const local=source('scripts/engineering.mjs');
  const [before,after]=local.split("mode==='release publish'");
  assert(!before.includes("git('tag',tag,sha)"));
  assert.match(before,/waitCandidate[\s\S]*pushMain\(sha,base,healthy\)[\s\S]*follow\(sha/);
  assert.match(after,/assert\.equal\(requested,tag\)[\s\S]*checkProof[\s\S]*verifiedRun[\s\S]*git\('tag',tag,sha\)/);
});

test('entry and handoff drain concurrent work and check the live base and local health last',async()=>{
  const began=Promise.withResolvers(),events=[];
  const ok={base,healthy:()=>true,
    prepare:async()=>{events.push('prepare');began.resolve()},
    proof:async()=>{await began.promise;events.push('proof');return {id:77}},
    live:async()=>{events.push('live');return base}};
  assert.equal((await mergeBarrier(ok)).id,77);
  assert.deepEqual(events,['prepare','proof','live']);
  await assert.rejects(mergeBarrier({...ok,live:()=>sha}),/Main changed/);
  let good=true;
  await assert.rejects(mergeBarrier({...ok,healthy:()=>good,live:()=>{good=false;return base}}),/review failed/);
  let drained=false;
  await assert.rejects(mergeBarrier({...ok,proof:()=>{throw new PreflightFailed('cancelled')},
    prepare:async()=>{await new Promise(setImmediate);drained=true},live:()=>assert.fail()}),PreflightFailed);
  assert.equal(drained,true);
  await assert.rejects(independent(()=>{throw Error('failure')},()=>42),/failure/);
});

test('tag reads overlap but last evidence lookup waits for fresh history and live main',async()=>{
  const begin=Promise.withResolvers(),events=[];
  const checks={
    local:async()=>digest,
    remote:async()=>{await begin.promise;events.push('main')},
    history:async()=>{await begin.promise;events.push('history');return ['prior']},
    proof:async(value,barrier)=>{
      assert.equal(value,digest);events.push('first');begin.resolve();
      await barrier();events.push('last');return 88;
    }
  };
  assert.deepEqual(await publicationChecks(checks),['prior']);
  assert.deepEqual(events,['first','main','history','last']);
  for(const key of ['local','remote','history','proof']){
    await assert.rejects(publicationChecks({...checks,[key]:async()=>{throw Error('read failed')}}),/read failed/);
  }
  await assert.rejects(publicationChecks({...checks,proof:()=>null}),/No trusted/);
});

test('both schedules use identical gates, the runtime is pinned, and dispatch cannot sign',()=>{
  const source=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
  const flow=source('.github/workflows/ci.yml');
  for(const name of ['regression','unit','delivery']){
    assert(flow.includes('steps: &'+name+'-steps'));
    assert(flow.split('  early-'+name+':')[1].split('\n\n')[0].includes('steps: *'+name+'-steps'));
  }
  const pin=source('scripts/build.ps1').match(/[a-f0-9]{64}/)[0];
  assert.equal(flow.split(pin).length-1,3);
  assert.match(flow,/echo transferred > finished[\s\S]*<\/dev\/null >\/dev\/null 2>&1 &[\s\S]*actions\/checkout@/);
  assert.match(flow,/Test-Path -LiteralPath \$done[\s\S]*-cin @\('local','transferred'\)[\s\S]*Get-FileHash -LiteralPath \$file/);
  assert.match(flow,/if: steps\.selected\.outputs\.pinned != 'true'\s+uses: actions\/setup-node@/);
  assert.match(flow,/Validate runtime before adding to PATH[\s\S]*Get-FileHash[\s\S]*GITHUB_PATH[\s\S]*actions\/setup-node@[\da-f]{40}[\s\S]*Verify Windows runtime identity/);
  assert.equal(flow.match(/actions: read/g).length,1);
  assert.doesNotMatch(flow,/contents: write|secrets\.|git push|git tag (?!\-\-merged)/);
  assert.match(flow,/Measured online payloads[\s\S]*"\$MEASURED" == "\$NORMAL_ONLINE"[\s\S]*"\$MEASURED" == "\$ONLINE"/);
  const review=source('scripts/review.ps1');
  assert.match(review,/if\(\$earlyExtras\)[\s\S]*Start-DexGraftStep 'worker'[\s\S]*Start-DexGraftStep 'notices'[\s\S]*Wait-DexGraftStep \$full[\s\S]*Read-DexGraftSource[\s\S]*Open\(\$ReadyPath/);
  const command=source('scripts/engineering.mjs').split("mode==='release publish'")[1];
  assert.match(command,/publicationChecks[\s\S]*Main CI changed[\s\S]*Stable releases changed[\s\S]*git\('tag','--list',tag\)[\s\S]*git\('ls-remote','origin','refs\/heads\/main','refs\/tags\/'\+tag\)[\s\S]*git\('tag',tag,sha\)/);
});
