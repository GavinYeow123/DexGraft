// Consult only Actions metadata on the pinned repository. Never load a CI artifact,
// shell command, URL or executable from the API. Missing evidence means full review.
import {appendFile,readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

const repo='GavinYeow123/DexGraft',repoId=1494779399;
const workflowPath='.github/workflows/ci.yml';
const successful=item=>item?.status==='completed' && item.conclusion==='success';
const positive=n=>Number.isSafeInteger(n) && n>0;
const ours=repository=>repository?.id===repoId && repository.full_name===repo;
const inventory='Export the release inventory';
const onlineStep='Verify the complete synthetic online matrix';
const receipt='Verified online payloads ';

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

function allGates(result,run,digest) {
  const gates={
    impact:['Check affected modules'],
    regression:[inventory,'Run unit and isolated browser tests','Recheck the regression sources'],
    delivery:[inventory,'Test native dialogs and child processes',
      'Build Setup and portable packages and verify delivery','Recheck the source tree and the actual ZIP'],
    windows:['Verified inventory '+digest]
  };
  if (result.total_count!==Object.keys(gates).length || result.jobs.length!==result.total_count) return false;
  return Object.entries(gates).every(([name,steps])=>{
    const matches=result.jobs.filter(j=>j.name===name);
    const job=matches[0],runner=name==='windows'?'ubuntu-24.04':'windows-2025';
    if (matches.length!==1 || !successful(job) || job.run_id!==run.id || job.head_sha!==run.head_sha ||
        job.labels.length!==1 || job.labels[0]!==runner || !Array.isArray(job.steps)) return false;
    return steps.every(gate=>{
      const found=job.steps.filter(step=>step.name===gate);
      return found.length===1 && successful(found[0]);
    });
  });
}

export async function verifiedRun({sha,digest,request,now=Date.now(),details=false}) {
  try {
    if (!/^[a-f0-9]{40}$/.test(sha) || !/^[a-f0-9]{64}$/.test(digest)) return null;
    const workflow=await request('/actions/workflows/ci.yml');
    if (!positive(workflow.id) || workflow.path!==workflowPath || workflow.state!=='active') return null;
    const runs=await request('/actions/workflows/'+workflow.id+'/runs?event=push&branch=main&head_sha='+sha+'&per_page=2');
    if (runs.total_count!==1 || runs.workflow_runs.length!==1) return null;
    const run=runs.workflow_runs[0];
    function approved(r) {
      const age=now-Date.parse(r.created_at);
      return positive(r.id) && positive(r.run_attempt) && successful(r) && ours(r.repository) &&
        ours(r.head_repository) && r.workflow_id===workflow.id && r.path===workflowPath &&
        r.event==='push' && r.head_branch==='main' && r.head_sha===sha && age>=0 && age<86400000;
    }
    if (!approved(run)) return null;
    const path='/actions/runs/'+run.id;
    const result=await request(path+'/attempts/'+run.run_attempt+'/jobs?per_page=100');
    if (!allGates(result,run,digest)) return null;
    const steps=result.jobs.find(job=>job.name==='delivery').steps;
    const checks=steps.filter(s=>s.name===onlineStep);
    const receipts=steps.filter(s=>s.name?.startsWith(receipt));
    if(checks.length!==1||!successful(checks[0])||receipts.length!==1||!successful(receipts[0]))return null;
    const online=receipts[0].name.slice(receipt.length);
    if(!/^[a-f0-9]{64}$/.test(online))return null;
    // A rerun or cancellation while reading job results invalidates this decision.
    const current=await request(path);
    if(!approved(current)||current.id!==run.id||current.run_attempt!==run.run_attempt)return null;
    return details?{id:run.id,online}:run.id;
  } catch {
    return null;
  }
}

async function main() {
  const {GITHUB_REPOSITORY,GITHUB_SHA,GITHUB_OUTPUT,GH_TOKEN}=process.env;
  const {sha256:digest}=JSON.parse(await readFile('work/inventory.json','utf8'));
  const request=async path=>{
    const response=await fetch('https://api.github.com/repos/'+repo+path,{
      redirect:'error',signal:AbortSignal.timeout(5000),
      headers:{accept:'application/vnd.github+json',authorization:'Bearer '+GH_TOKEN}
    });
    if (!response.ok) throw Error('CI_METADATA');
    return response.json();
  };
  const proof=GITHUB_REPOSITORY===repo && GH_TOKEN && await verifiedRun({sha:GITHUB_SHA,digest,request,details:true});
  console.log(proof ? 'Verified full Windows CI for this inventory, run '+proof.id : 'Running full independent tag checks');
  await appendFile(GITHUB_OUTPUT,'reuse='+Boolean(proof)+'\nonline='+(proof?.online??'')+'\n');
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) await main();
