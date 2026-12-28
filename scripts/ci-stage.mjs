// Only the local, explicitly authorized release-merge path can send a
// candidate. Dispatch the workflow on main, never on the staging branch.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {eligible,stagingRef} from './ci-candidate.mjs';
import {ownerId,preflightRun,PreflightFailed} from './ci-evidence.mjs';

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
