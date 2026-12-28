// Read only pinned Actions metadata. A dispatch can attest to the tests of
// one immutable commit, but can never serve as the main push or authorize a tag.
import {appendFile,readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

const repo='GavinYeow123/DexGraft',repoId=1494779399;
export const ownerId=361000585;
const workflowPath='.github/workflows/ci.yml';
const successful=item=>item?.status==='completed' && item.conclusion==='success';
const positive=n=>Number.isSafeInteger(n) && n>0;
const ours=repository=>repository?.id===repoId && repository.full_name===repo;
const inventory='Export the release inventory';
const onlineStep='Verify the complete synthetic online matrix';
const receipt='Verified online payloads ';
const rebuilt='Rebuilt online payloads ';
const commit=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s)&&!/^0+$/.test(s);
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const trustedActor=run=>run.actor?.id===ownerId && run.triggering_actor?.id===ownerId;
const validWorkflow=w=>positive(w.id)&&w.path===workflowPath&&w.state==='active';
const marker='Confirmed preflight ';
export class PreflightFailed extends Error {}


// assemble() already verified both temporary signatures. The test key changes
// on every run, so exclude just its signatures and their derived checksum list.
// Include the exact Setup, portable and source ZIP bytes and every update pack.
export function onlineDigest(assets,matrix=[]){
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  const exclude=new Set(['dexgraft-release.sig','powertools-manifest.sig','SHA256SUMS.txt']);
  const files=[...assets.keys()].filter(k=>!exclude.has(k)).sort().map(k=>[k,hash(assets.get(k))]);
  return hash(JSON.stringify({matrix,files}));
}
export function reuseOnline(assets,proof,matrix=[]){
  return /^[a-f0-9]{64}$/.test(proof)&&onlineDigest(assets,matrix)===proof;
}

function attested(run,workflow,sha,event,now){
  const age=now-Date.parse(run?.created_at);
  return positive(run?.id) && positive(run.run_attempt) && ours(run.repository) && ours(run.head_repository) &&
    run.workflow_id===workflow.id && run.path===workflowPath && run.head_sha===sha &&
    run.event===event && run.head_branch==='main' && age>=0 && age<86400000;
}

function checks(result,run,digest,promotion=false){
  const gates={
    impact:['Check affected modules'],
    regression:[inventory,'Recheck the regression sources'],
    unit:[inventory,'Recheck the unit sources'],
    delivery:[inventory,'Build Setup and portable packages and verify delivery','Recheck the source tree and the actual ZIP'],
    windows:['Verified inventory '+digest]
  };
  if(promotion){
    gates.impact.push('Verify preflight on main');
    gates.regression.push('Compare preflight regression sources');
    gates.unit.push('Compare preflight unit sources');
    gates.delivery.push('Compare rebuilt preflight payloads');
  }else{
    gates.regression.push('Run the full ordered browser suite');
    gates.unit.push('Run the full unit suite');
    gates.delivery.push('Test native dialogs and child processes',onlineStep);
  }
  if(result.total_count!==5 || result.jobs.length!==5)return null;
  const jobs={};
  for(const [name,steps] of Object.entries(gates)){
    const matches=result.jobs.filter(j=>j.name===name);
    const job=matches[0],runner=name==='windows'?'ubuntu-24.04':'windows-2025';
    if(matches.length!==1 || !successful(job) || job.run_id!==run.id || job.head_sha!==run.head_sha ||
        job.labels.length!==1 || job.labels[0]!==runner || !Array.isArray(job.steps) ||
        job.run_attempt!==undefined && job.run_attempt!==run.run_attempt)return null;
    for(const gate of steps){
      const found=job.steps.filter(step=>step.name===gate);
      if(found.length!==1||!successful(found[0]))return null;
    }
    jobs[name]=job.steps;
  }
  const prefix=promotion?rebuilt:receipt;
  const receipts=jobs.delivery.filter(s=>s.name?.startsWith(prefix));
  if(receipts.length!==1||!successful(receipts[0]))return null;
  const online=receipts[0].name.slice(prefix.length);
  return hash(online)?{online,jobs}:null;
}

const jobsPath=run=>'/actions/runs/'+run.id+'/attempts/'+run.run_attempt+'/jobs?per_page=100';
const getWorkflow=request=>request('/actions/workflows/ci.yml');

// github.sha on workflow_dispatch is the original main commit. The checkout
// under test is recorded separately, after both halves checked HEAD, exported
// the source, and agreed on its digest. Run titles are only discovery hints.
export async function preflightRun({request,sha,base,digest,now=Date.now(),workflow}){
  if(!commit(base)||!commit(sha)||sha===base||!hash(digest))return null;
  workflow??=await getWorkflow(request);
  if(!validWorkflow(workflow))return null;
  const title='Preflight '+sha;
  const query='/actions/workflows/'+workflow.id+'/runs?event=workflow_dispatch&branch=main&head_sha='+base+'&per_page=100';
  const valid=r=>attested(r,workflow,base,'workflow_dispatch',now)&&trustedActor(r)&&r.display_title===title;
  async function find(){
    const list=await request(query);
    if(list.total_count!==list.workflow_runs.length||list.total_count>100)return null;
    const matches=list.workflow_runs.filter(r=>r.display_title===title);
    for(const r of matches){
      if(valid(r)&&(r.run_attempt!==1||r.status==='completed'&&!successful(r)))
        throw new PreflightFailed('Failed, cancelled or rerun preflight '+r.id);
    }
    return matches.length===1&&valid(matches[0])?matches[0]:null;
  }
  const run=await find();
  if(!run)return null;
  if(!successful(run))return {pending:true,id:run.id};
  const result=checks(await request(jobsPath(run)),run,digest);
  if(!result)return null;
  const bound=result.jobs.windows.filter(s=>s.name?.startsWith('Checked candidate '));
  if(bound.length!==1||!successful(bound[0])||bound[0].name!=='Checked candidate '+sha)return null;
  const current=await request('/actions/runs/'+run.id);
  if(current.id===run.id && (current.run_attempt!==1||current.status==='completed'&&!successful(current)))
    throw new PreflightFailed('Preflight changed while checking its jobs');
  if(!valid(current)||!successful(current)||current.id!==run.id)return null;
  const again=await find();
  if(again?.id!==run.id||!successful(again))return null;
  return {id:run.id,base,sha,digest,online:result.online,attempt:1};
}

export async function verifiedRun({sha,digest,request,now=Date.now(),details=false}){
  try{
    if(!commit(sha)||!hash(digest))return null;
    const workflow=await getWorkflow(request);
    if(!validWorkflow(workflow))return null;
    const query='/actions/workflows/'+workflow.id+'/runs?event=push&branch=main&head_sha='+sha+'&per_page=2';
    const runs=await request(query);
    if(runs.total_count!==1||runs.workflow_runs.length!==1)return null;
    const run=runs.workflow_runs[0];
    const approved=r=>attested(r,workflow,sha,'push',now)&&successful(r);
    if(!approved(run))return null;
    const jobs=await request(jobsPath(run));
    const markers=jobs.jobs.find(j=>j.name==='windows')?.steps.filter(s=>s.name?.startsWith(marker)&&s.conclusion!=='skipped');
    if(!markers||markers.length>1)return null;
    const promoted=markers.length===1;
    const result=checks(jobs,run,digest,promoted);
    if(!result)return null;
    let candidate;
    if(promoted){
      const binding=/^Confirmed preflight ([a-f0-9]{40}) ([1-9][0-9]*) 1$/.exec(markers[0].name);
      if(!binding||!successful(markers[0])||!trustedActor(run))return null;
      candidate=await preflightRun({request,sha,base:binding[1],digest,now,workflow});
      if(!candidate||candidate.pending||String(candidate.id)!==binding[2]||candidate.online!==result.online)return null;
    }
    // A cancellation or new attempt during either lookup invalidates both.
    const current=await request('/actions/runs/'+run.id);
    if(!approved(current)||current.id!==run.id||current.run_attempt!==run.run_attempt||
        promoted&&!trustedActor(current))return null;
    return details?{id:run.id,online:result.online,attempt:run.run_attempt,candidate:candidate?.id}:run.id;
  }catch(error){
    if(error instanceof PreflightFailed)throw error;
    return null;
  }
}

export async function actionsRequest(path){
  // One process can reuse the HTTPS connection, never a cached answer. The
  // only endpoints allowed here are read-only Actions metadata on this repo.
  if(!/^\/actions\/(?:runs|workflows)\/[a-z0-9./?&=_-]+$/i.test(path)||path.includes('..'))
    throw Error('CI_PATH');
  const response=await fetch('https://api.github.com/repos/'+repo+path,{
    redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000),
    headers:{accept:'application/vnd.github+json',authorization:'Bearer '+process.env.GH_TOKEN}
  });
  if(!response.ok)throw Error('CI_METADATA');
  return response.json();
}

export function proofKey(proof){
  return [proof.id,proof.attempt,proof.candidate??0,proof.online].join('/');
}

async function main(){
  const {GITHUB_REPOSITORY,GITHUB_SHA,GITHUB_OUTPUT,GH_TOKEN,REVIEWED_DIGEST,REVIEWED_PROOF}=process.env;
  const recheck=process.argv[2]==='--recheck';
  const digest=recheck?REVIEWED_DIGEST:JSON.parse(await readFile('work/inventory.json','utf8')).sha256;
  const proof=GITHUB_REPOSITORY===repo && GH_TOKEN && await verifiedRun({sha:GITHUB_SHA,digest,request:actionsRequest,details:true});
  if(recheck){
    if(!proof||proofKey(proof)!==REVIEWED_PROOF)throw Error('CI proof changed before signing');
    return;
  }
  console.log(proof?'Verified full Windows CI for this inventory, run '+proof.id:'Running full independent tag checks');
  await appendFile(GITHUB_OUTPUT,'reuse='+Boolean(proof)+'\nonline='+(proof?.online??'')+'\nproof='+(proof?proofKey(proof):'')+'\n');
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)await main();
