// Only the local, explicitly authorized release-merge path can send a
// candidate. Dispatch the workflow on main, never on the staging branch.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {eligible,stagingRef} from './ci-candidate.mjs';
import {ownerId,preflightRun,PreflightFailed} from './ci-evidence.mjs';

// Read-only work may overlap. A failed sibling never leaves an export,
// Git fetch or status lookup running as another phase begins.
export async function independent(...tasks){
  const results=await Promise.allSettled(tasks.map(task=>Promise.resolve().then(task)));
  for(const item of results)if(item.status==='rejected')throw item.reason;
  return results.map(item=>item.value);
}

export async function mergeBarrier({base,prepare,proof,healthy,live}){
  const [result]=await independent(proof,prepare);
  assert(healthy(),'Local review failed while waiting for the candidate');
  assert.equal(await live(),base,'Main changed during preflight. Resync and retest.');
  assert(healthy(),'Local review failed during the final main lookup');
  return result;
}

// Keep the final run check after the other reads. Neither a failed
// predecessor check nor an early null CI result can authorize a write.
export async function publicationChecks({local,remote,history,proof}){
  const ready=independent(remote,history);
  const [[,previous],result]=await independent(()=>ready,async()=>{
    const digest=await local();
    return proof(digest,()=>ready);
  });
  assert.ok(result,'No trusted matching full Windows CI');
  return previous;
}

// Only GETs used to discover and verify CI evidence can be retried. Never
// retry a dispatch, a push, a verification decision or a write.
export async function readAction(path,request,{signal,wait=delay,log=console.warn}={}){
  const endpoint=/^\/actions\/(?:workflows\/(?:ci\.yml|[1-9]\d*)(?:\/runs)?|runs\/[1-9]\d*(?:\/attempts\/[1-9]\d*\/jobs)?)(?:\?[a-z0-9_=&]+)?$/;
  assert(endpoint.test(path),'Unexpected metadata path');
  for(let attempt=0;attempt<3;attempt++){
    signal?.throwIfAborted();
    try{return await request(path)}
    catch(error){
      const code=error.cause?.code??error.code;
      const transient=error.name==='TimeoutError'||['ECONNRESET','ETIMEDOUT','EAI_AGAIN','UND_ERR_SOCKET'].includes(code)
        ||/\b(?:EOF|connection reset by peer|TLS handshake timeout|i\/o timeout)\b/i.test(error.stderr??'');
      if(!transient||attempt===2)throw error;
      log('Temporary Actions read failure, retrying metadata only',attempt+1);
      await wait(attempt===0?1000:3000,undefined,{signal});
    }
  }
}

export async function mainStatus(sha,request,options){
  assert.match(sha,/^[a-f0-9]{40}$/);
  const path='/actions/workflows/ci.yml/runs?event=push&branch=main&head_sha='+sha+'&per_page=2';
  const result=await readAction(path,request,options);
  assert([0,1].includes(result.total_count)&&result.workflow_runs.length===result.total_count,'Ambiguous main run');
  const item=result.workflow_runs[0];
  if(item){
    assert.equal(item.head_sha,sha);
    assert.equal(item.event,'push');
    assert.equal(item.head_branch,'main');
  }
  return item;
}

export function stageCandidate({base,sha,digest,git,user,dispatch,log=console.log}){
  if(!eligible(base,sha,git))return;
  assert.match(digest,/^[a-f0-9]{64}$/);
  const name=stagingRef(sha),ref='refs/heads/'+name;
  let created=false;
  try{
    if(user()!==ownerId)return;
    const current=git('ls-remote','origin',ref);
    if(!current){
      git('-c','push.followTags=false','push','--no-follow-tags','origin',sha+':'+ref);
      created=true;
    }
    if(git('ls-remote','origin',ref)!==sha+'\t'+ref)return;
    if(created){
      // Never blindly retry an ambiguous dispatch, which could create
      // two competing receipts for the very same candidate.
      dispatch('workflow','run','ci.yml','--repo','GavinYeow123/DexGraft','--ref','main','-f','candidate='+sha);
    }
    log('Checking full Windows preflight for',sha,'on',base);
  }catch{
    log('Preflight submission unavailable. Main will independently check for evidence or run in full.');
  }
  return {sha,base,digest,created};
}

export async function waitCandidate(stage,request,{wait=delay,now=Date.now,timeout=25*60000}={}){
  if(!stage)return null;
  const until=now()+timeout;
  let previous;
  while(now()<until){
    let result;
    try{
      // Once discovered, poll one job-independent run record. This is a
      // wakeup only: it cannot produce a receipt or authorize the handoff.
      if(previous){
        const current=await request('/actions/runs/'+previous);
        if(current.id!==previous)throw new PreflightFailed('Candidate run changed');
        if(current.run_attempt!==1||current.status==='completed'&&current.conclusion!=='success')
          throw new PreflightFailed('Failed or superseded candidate '+previous);
        if(current.status!=='completed'){
          await wait(3000);
          continue;
        }
      }
      result=await preflightRun({...stage,request,now:now()});
    }
    catch(error){
      if(error instanceof PreflightFailed)throw error;
      return null;
    }
    if(!result)return null;
    if(previous&&previous!==result.id)throw Error('Candidate run changed');
    if(!result.pending)return result;
    previous=result.id;
    await wait(3000);
  }
  throw Error('Timed out waiting for Windows preflight');
}

// Only a branch created by this run and now merged into main is disposable.
// Keep it for investigation on any mismatch or failure.
export function retireCandidate(stage,git){
  if(!stage?.created)return;
  const ref='refs/heads/'+stagingRef(stage.sha);
  if(git('ls-remote','origin',ref)!==stage.sha+'\t'+ref)return;
  git('merge-base','--is-ancestor',stage.sha,'origin/main');
  git('-c','push.followTags=false','push','--no-follow-tags','origin',':'+ref);
}
