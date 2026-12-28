import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dispatchTarget,eligible,lookup,stagingRef} from '../scripts/ci-candidate.mjs';
import {mainStatus,readAction,stageCandidate,waitCandidate,retireCandidate} from '../scripts/ci-stage.mjs';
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
  assert.match(flow,/workflow_dispatch:[\s\S]*ref: \$\{\{ needs\.impact\.outputs\.target }}/);
  assert.match(flow,/if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/);
  assert.match(flow,/Nested reuse/);
  assert.match(flow,/Compare rebuilt preflight payloads[\s\S]*node scripts\/ci-candidate\.mjs rebuild/);
  for(const step of ['Run the full unit suite','Run the full ordered browser suite','Test native dialogs and child processes','Verify the complete synthetic online matrix']){
    const section=flow.split('name: '+step)[1].split('working-directory:')[0];
    assert.match(section,/needs\.impact\.outputs\.binding == ''/);
  }
  const local=source('scripts/engineering.mjs');
  const [before,after]=local.split("mode==='release publish'");
  assert(!before.includes("git('tag',tag,sha)"));
  assert.match(before,/waitCandidate[\s\S]*pushMain\(sha,base\)[\s\S]*follow\(sha/);
  assert.match(after,/assert\.equal\(requested,tag\)[\s\S]*checkProof[\s\S]*verifiedRun[\s\S]*git\('tag',tag,sha\)/);
});
