import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dispatchTarget,eligible,lookup,stagingRef} from '../scripts/ci-candidate.mjs';
import {stageCandidate,waitCandidate,retireCandidate} from '../scripts/ci-stage.mjs';
import {ownerId,PreflightFailed} from '../scripts/ci-evidence.mjs';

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

test('no tag creation from verify and no cache path for a preflight itself',()=>{
  const source=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
  const flow=source('.github/workflows/ci.yml');
  assert.match(flow,/workflow_dispatch:[\s\S]*ref: \$\{\{ needs\.impact\.outputs\.target }}/);
  assert.match(flow,/if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/);
  assert.match(flow,/Nested reuse/);
  assert.match(flow,/Compare rebuilt preflight payloads[\s\S]*node scripts\/ci-candidate\.mjs rebuild/);
  for(const step of ['Run unit and isolated browser tests','Test native dialogs and child processes','Verify the complete synthetic online matrix']){
    const section=flow.split('name: '+step)[1].split('working-directory:')[0];
    assert.match(section,/needs\.impact\.outputs\.binding == ''/);
  }
  const local=source('scripts/engineering.mjs');
  const [before,after]=local.split("mode==='release publish'");
  assert(!before.includes("git('tag',tag,sha)"));
  assert.match(before,/waitCandidate[\s\S]*pushMain\(sha,base\)[\s\S]*follow\(sha/);
  assert.match(after,/assert\.equal\(requested,tag\)[\s\S]*checkProof[\s\S]*verifiedRun[\s\S]*git\('tag',tag,sha\)/);
});
