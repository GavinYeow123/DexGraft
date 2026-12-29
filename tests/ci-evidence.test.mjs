import {test} from 'node:test';
import {equal,match,doesNotMatch} from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lookup,stagingRef} from '../scripts/ci-candidate.mjs';
import {waitCandidate} from '../scripts/ci-stage.mjs';
import {verifiedRun,onlineDigest,reuseOnline,ownerId,preflightRun,proofKey,PreflightFailed} from '../scripts/ci-evidence.mjs';

const sha='1'.repeat(40),digest='a'.repeat(64);
const repo={id:1494779399,full_name:'GavinYeow123/DexGraft'};
const success={status:'completed',conclusion:'success'};
const now=Date.parse('2026-12-01T10:00:00Z');

function sample() {
  const workflow={id:100,path:'.github/workflows/ci.yml',state:'active'};
  const run={...success,id:555,run_attempt:2,repository:{...repo},head_repository:{...repo},
    workflow_id:workflow.id,path:workflow.path,event:'push',head_branch:'main',head_sha:sha,
    created_at:new Date(now-60000).toISOString()};
  function job(name,...steps) {
    return {...success,name,run_id:run.id,head_sha:sha,labels:[name==='windows'?'ubuntu-24.04':'windows-2025'],
      steps:steps.map(name=>({name,...success}))};
  }
  const inventory='Export the release inventory';
  const jobs=[
    job('impact','Check affected modules'),
    job('regression',inventory,'Run the full ordered browser suite','Recheck the regression sources'),
    job('delivery',inventory,'Test native dialogs and child processes',
      'Build Setup and portable packages and verify delivery','Verify the complete synthetic online matrix',
      'Verified online payloads '+'c'.repeat(64),'Recheck the source tree and the actual ZIP'),
    job('windows','Verified inventory '+digest),
    job('unit',inventory,'Run the full unit suite','Recheck the unit sources')
  ];
  const current={...run};
  const gate=name=>({name,...success});
  for(const i of [0,1,2,4])jobs[i].steps.push(gate('Verify Windows runtime identity'));
  jobs[0].steps.push(gate('Verify preflight on main'));
  jobs[3].steps.push(gate('Require the exact execution plan'),gate('Verified schedule regular'));
  jobs.push(job('route','Schedule independent Windows work'));
  jobs[5].labels=['ubuntu-24.04'];
  for(const i of [1,2,4])jobs.push({...jobs[i],name:'early-'+jobs[i].name,conclusion:'skipped',steps:[]});
  const routes=new Map([
    ['/actions/workflows/ci.yml',workflow],
    ['/actions/workflows/100/runs?event=push&branch=main&head_sha='+sha+'&per_page=2',{total_count:1,workflow_runs:[run]}],
    ['/actions/runs/555/attempts/2/jobs?per_page=100',{total_count:jobs.length,jobs}],
    ['/actions/runs/555',current]
  ]);
  return {workflow,run,jobs,current,routes,request:async path=>routes.get(path)};
}

test('reuse only the successful full main attempt for the exact reviewed inventory',async()=>{
  const data=sample();
  equal(await verifiedRun({sha,digest,now,request:data.request}),555);
  equal((await verifiedRun({sha,digest,now,request:data.request,details:true})).online,'c'.repeat(64));
  for (const [commit,hash] of [[sha,'b'.repeat(64)],['2'.repeat(40),digest],['main',digest],[sha,'']]) {
    equal(await verifiedRun({sha:commit,digest:hash,now,request:data.request}),null);
  }
});

test('missing, stale, ambiguous or untrusted metadata requires a full tag review',async()=>{
  const changes=[
    d=>d.workflow.path='other.yml',d=>d.workflow.state='disabled_manually',d=>d.run.path='other.yml',
    d=>d.run.workflow_id++,d=>d.run.head_branch='feature',d=>d.run.event='pull_request',
    d=>d.run.head_sha='f'.repeat(40),d=>d.run.head_repository.id++,d=>d.run.repository.full_name='another/repo',
    d=>d.run.created_at=new Date(now-86400000).toISOString(),d=>d.run.created_at='malformed',
    d=>d.run.status='queued',d=>d.run.conclusion='failure',d=>d.current.run_attempt++,
    d=>d.current.status='in_progress',d=>d.jobs[0].conclusion='skipped',d=>d.jobs[1].head_sha='wrong',
    d=>{d.jobs[1].conclusion=d.jobs[2].conclusion='skipped';d.jobs[3].steps[0].name='Verify daily checks';},
    d=>d.jobs[1].run_id++,d=>d.jobs[1].labels=['self-hosted'],d=>d.jobs[2].steps.pop(),
    d=>d.jobs[2].steps[3].conclusion='failure',d=>d.jobs[2].steps[4].name+='x',
    d=>d.jobs[2].steps.splice(4,1),d=>d.jobs[2].steps.push(d.jobs[2].steps[4]),
    d=>d.jobs[2].steps[4].conclusion='skipped',
    d=>d.jobs[2].steps[1].conclusion='skipped',d=>d.jobs[3].steps.push(d.jobs[3].steps[0]),
    d=>d.jobs[3].name='other',d=>d.jobs.splice(0,1),d=>d.jobs[1].steps=null,
    d=>d.jobs.pop(),d=>d.jobs[4].steps[1].conclusion='skipped',d=>d.jobs[4].steps.pop(),
    d=>d.jobs[4].head_sha=base,d=>d.jobs[4].labels=['self-hosted'],d=>d.jobs[4].steps.push(d.jobs[4].steps[1]),
    d=>[...d.routes.values()][1].total_count++,d=>d.routes.clear(),d=>d.request=async()=>{throw Error('offline');}
  ];
  for (const change of changes) {
    const data=sample();
    change(data);
    equal(await verifiedRun({sha,digest,now,request:data.request}),null,String(change));
  }
});

test('the full workflow includes all evidence gates and keeps signing isolated',()=>{
  const workflow=file=>readFileSync(new URL('../.github/workflows/'+file+'.yml',import.meta.url),'utf8');
  const ci=workflow('ci'),release=workflow('release');
  for (const job of sample().jobs) {
    for (const step of job.steps) {
      if(step.name.startsWith('Verified online payloads '))match(ci,/name: Verified online payloads \$\{\{ steps\.online\.outputs\.digest }}/);
      else if (job.name!=='windows') equal(ci.includes('name: '+step.name+'\n'),true,step.name);
    }
  }
  match(ci,/git tag --merged HEAD --list \$tag/);
  match(ci,/GITHUB_EVENT_NAME -eq 'push' -and \$released -cne \$tag/);
  equal((ci.match(/needs: \[impact, route\]\n    if: needs\.impact\.outputs\.scope == 'release' && \(needs\.route\.outputs\.early != 'true' \|\| \(github\.event_name == 'push' && needs\.impact\.outputs\.binding == ''\)\)/g)||[]).length,3);
  match(ci,/if \[\[ "\$SCOPE" == daily \]\]; then\s+\[\[ "\$NORMAL_RESULTS" == "\$off" && "\$EARLY_RESULTS" == "\$off" && "\$EARLY" == false \]\]/);
  match(ci,/ok=success,success,success\s+off=skipped,skipped,skipped/);
  match(ci,/"\$ROUTE" == success && "\$IMPACT" == success/);
  match(ci,/"\$NORMAL_RESULTS" == "\$ok"/);
  match(ci,/"\$EARLY_RESULTS" == "\$ok"/);
  match(ci,/"\$REGRESSION" == "\$DELIVERY" && "\$REGRESSION" == "\$UNIT"/);
  match(ci,/"\$EARLY_REGRESSION" == "\$EARLY_DELIVERY" && "\$EARLY_REGRESSION" == "\$EARLY_UNIT"/);
  match(ci,/needs: \[route, impact, regression, unit, delivery, early-regression, early-unit, early-delivery\]/);
  match(ci,/name: Verified inventory \$\{\{ steps\.plan\.outputs\.digest }}/);
  match(ci,/node tests\/run\.mjs full-unit\n/);
  match(ci,/node tests\/run\.mjs ui full\n/);
  match(ci,/node tests\/verify-online\.mjs \.\.\/build --ci-matrix/);
  match(release,/online: \$\{\{ steps\.evidence\.outputs\.online }}/);
  match(release,/ONLINE_DIGEST: \$\{\{ needs\.review\.outputs\.online }}[\s\S]*--tag-proof=\$env:ONLINE_DIGEST/);
  doesNotMatch(ci,/secrets\.|contents: write|continue-on-error/);
  const [review,publish]=release.split('\n  publish:\n');
  match(review,/if: steps\.evidence\.outputs\.reuse != 'true'[\s\S]+node tests\/run\.mjs full[\s\S]+native-language\.ps1/);
  match(review,/name: Test offline signing and recheck the tagged source\s+working-directory:[^\n]+\s+run:/);
  doesNotMatch(review,/secrets\.|contents: write|continue-on-error/);
  match(publish,/needs: review\s+environment: release/);
  match(publish,/Assert-DexGraftInventory[\s\S]+scripts\/tag-checks\.mjs[\s\S]+Assert-DexGraftInventory[\s\S]+secrets\.DEXGRAFT_SIGNING_KEY/);
  const labs=readFileSync(new URL('../scripts/tag-checks.mjs',import.meta.url),'utf8');
  match(labs,/tests\/verify-online\.mjs[\s\S]+tests\/worker-lab\.mjs[\s\S]+tests\/native-lab\.ps1/);
  equal((publish.match(/secrets\./g)||[]).length,1);
});

test('online reuse binds every deterministic asset, independently of temporary test keys',()=>{
  const files=new Map(['Setup.exe','Portable.zip','Source.zip','dexgraft-release.json','pack.bin',
    'powertools-manifest.json','dexgraft-release.sig','powertools-manifest.sig','SHA256SUMS.txt'].map(n=>[n,Buffer.from(n)]));
  const proof=onlineDigest(files);
  const focused=onlineDigest(files,['beta3','stable1121']);
  equal(reuseOnline(files,focused,['beta3','stable1121']),true);
  equal(reuseOnline(files,focused,['beta3']),false);
  equal(reuseOnline(files,focused,['stable1121','beta3']),false);
  equal(reuseOnline(files,focused),false);
  equal(reuseOnline(new Map([...files].reverse()),proof),true);
  for(const value of ['','bad','0'.repeat(64)])equal(reuseOnline(files,value),false);
  for(const name of files.keys()){
    const changed=new Map(files);
    changed.set(name,Buffer.from('different'));
    equal(reuseOnline(changed,proof),name.endsWith('.sig')||name==='SHA256SUMS.txt',name);
  }
  files.delete('pack.bin');
  equal(reuseOnline(files,proof),false);
});
const base='2'.repeat(40);
const owner={id:ownerId};
function promoted(){
  const main=sample();
  const info={actor:owner,triggering_actor:owner};
  Object.assign(main.run,info);
  Object.assign(main.current,info);
  const candidate={...main.run,event:'workflow_dispatch',head_sha:base,id:777,run_attempt:1,display_title:'Preflight '+sha};
  const last={...candidate};
  const jobs=structuredClone(main.jobs);
  const step=name=>({name,...success});
  for(const job of jobs)Object.assign(job,{run_id:777,run_attempt:1,head_sha:base});
  jobs[3].steps.push(step('Checked candidate '+sha));
  jobs[3].steps.find(s=>s.name==='Verified schedule regular').name='Verified schedule parallel';
  jobs[0].steps.pop();
  for(const [i,k] of [[1,6],[2,7],[4,8]])[jobs[i].name,jobs[k].name]=[jobs[k].name,jobs[i].name];
  const list={total_count:1,workflow_runs:[candidate]};
  main.routes.set('/actions/workflows/100/runs?event=workflow_dispatch&branch=main&head_sha='+base+'&per_page=100',list);
  main.routes.set('/actions/runs/777/attempts/1/jobs?per_page=100',{total_count:9,jobs});
  main.routes.set('/actions/runs/777',last);
  const [impact,regression,delivery,windows,unit]=main.jobs;
  unit.steps.push(step('Compare preflight unit sources'));
  for(const s of [regression.steps[1],unit.steps[1],delivery.steps[1],delivery.steps[3],delivery.steps[4]])s.conclusion='skipped';
  regression.steps.push(step('Compare preflight regression sources'));
  delivery.steps.push(step('Compare rebuilt preflight payloads'),step('Rebuilt online payloads '+'c'.repeat(64)));
  windows.steps.push(step('Confirmed preflight '+base+' 777 1'));
  const review=()=>verifiedRun({sha,digest,now,request:main.request,details:true});
  const lookup=()=>preflightRun({base,sha,digest,now,request:main.request});
  return {...main,review,lookup,candidate,last,list,preJobs:jobs,impact,regression,delivery,windows};
}

test('only a main push can promote the exact independently verified full run and rebuilt payloads',async()=>{
  const data=promoted();
  assertProof(await data.review());
  const candidate=await data.lookup();
  equal(candidate.id,777);equal(candidate.sha,sha);equal(candidate.base,base);
  const result=await data.review();
  equal(proofKey(result),'555/2/777/'+('c'.repeat(64)));
  data.run.event='workflow_dispatch';
  equal(await data.review(),null);
  function assertProof(proof){
    equal(proof.id,555);equal(proof.candidate,777);equal(proof.attempt,2);
  }
});

test('local handoff and main independently reconstruct the candidate binding, source drift forces full checks',async()=>{
  const data=promoted();
  const env={GITHUB_REPOSITORY:repo.full_name,GITHUB_REPOSITORY_ID:String(repo.id),
    GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'push',GITHUB_ACTOR_ID:String(ownerId),GITHUB_SHA:sha,BASE:base};
  const verify=(tree=digest,tip=sha)=>lookup(env,(cmd,arg)=>{
    if(cmd==='diff')return '';
    if(cmd==='rev-list')return sha+' '+base;
    if(arg==='refs/remotes/origin/'+stagingRef(sha))return tip;
    return sha;
  },data.request,()=>({sha256:tree}));
  const confirmed=await waitCandidate({base,sha,digest},data.request,{now:()=>now});
  equal(confirmed.id,777);
  const fresh=new Date(Date.now()-5000).toISOString();
  data.candidate.created_at=data.last.created_at=fresh;
  equal((await verify()).id,confirmed.id);
  equal(await verify('e'.repeat(64)),null);
  equal(await verify(digest,base),null);
  data.candidate.conclusion='failure';
  let reason;
  try{await verify()}catch(e){reason=e}
  equal(reason instanceof PreflightFailed,true);
});

test('dispatch metadata, job shape, runner, commit binding and both payload digests are independently mandatory',async()=>{
  const changes=[
    d=>d.run.actor={id:42},d=>d.current.triggering_actor={id:42},
    d=>d.candidate.actor={id:42},d=>d.candidate.triggering_actor={id:42},
    d=>d.candidate.event='push',d=>d.candidate.head_sha=sha,d=>d.candidate.head_branch='other',
    d=>d.candidate.head_repository={...repo,id:42},d=>d.candidate.path='other',
    d=>d.candidate.workflow_id++,d=>d.candidate.display_title='Preflight '+base,
    d=>d.candidate.created_at=new Date(now-86400000).toISOString(),d=>d.candidate.created_at=new Date(now+1).toISOString(),
    d=>d.list.total_count++,d=>{d.list.workflow_runs.push({...d.candidate,id:888});d.list.total_count++},
    d=>d.last.id++,d=>d.last.status='in_progress',
    d=>d.preJobs[1].steps[1].conclusion='skipped',d=>d.preJobs[1].run_id=555,
    d=>d.preJobs[4].steps[1].conclusion='skipped',d=>d.preJobs[4].run_id=555,
    d=>d.jobs[4].steps.pop(),d=>d.preJobs[4].steps.pop(),d=>d.preJobs[4].steps[1].name='Run the full ordered browser suite',
    d=>d.preJobs[2].steps[3].conclusion='failure',d=>d.preJobs[2].labels=['self-hosted'],
    d=>d.preJobs[2].steps[4].name='Verified online payloads '+'b'.repeat(64),
    d=>d.preJobs[2].run_attempt++,d=>d.preJobs[3].steps[1].name='Checked candidate '+base,
    d=>d.preJobs[3].steps[1].conclusion='skipped',d=>d.preJobs[3].steps.push(d.preJobs[3].steps[1]),
    d=>d.preJobs[3].steps[0].name='Verified inventory '+'f'.repeat(64),
    d=>d.impact.steps.pop(),d=>d.regression.steps.pop(),d=>d.delivery.steps.pop(),
    d=>d.delivery.steps[2].conclusion='skipped',d=>d.delivery.steps[7].conclusion='skipped',
    d=>d.windows.steps[1].name='Confirmed preflight '+base+' 888 1',d=>d.windows.steps[1].conclusion='skipped',
    d=>d.windows.steps.push(d.windows.steps[1]),d=>d.windows.steps[1].name='Confirmed preflight '+sha+' 777 1',
    d=>d.candidate.status='in_progress',d=>d.routes.delete('/actions/runs/777')
  ];
  for(const change of changes){
    const d=promoted();change(d);equal(await d.review(),null,String(change));
  }
  const changed=promoted(),before=changed.request;
  let lists=0;
  changed.request=async path=>{
    if(path.includes('event=workflow_dispatch')&&++lists===2)return {total_count:0,workflow_runs:[]};
    return before(path);
  };
  equal(await verifiedRun({sha,digest,now,request:changed.request}),null);
});

test('known failed, cancelled or rerun candidates cannot be laundered into new evidence',async()=>{
  for(const change of [d=>d.candidate.conclusion='failure',d=>d.candidate.conclusion='cancelled',
    d=>d.candidate.conclusion='timed_out',d=>d.candidate.run_attempt++,d=>d.last.run_attempt++,d=>d.last.conclusion='failure']){
    const d=promoted();change(d);
    let reason;
    try{await d.review()}catch(e){reason=e}
    equal(reason instanceof PreflightFailed,true);
  }
});

function earlyPush(d,fallback=false){
  const step=name=>({name,...success});
  const schedule=d.windows.steps.find(s=>s.name==='Verified schedule regular');
  schedule.name='Verified schedule '+(fallback?'fallback':'parallel');
  for(const [i,k] of [[1,6],[2,7],[4,8]]){
    const original=d.jobs[i],early=d.jobs[k];
    early.conclusion='success';
    early.steps=original.steps.filter(s=>s.conclusion==='success'&&!s.name.startsWith('Compare')&&
      !s.name.startsWith('Rebuilt')&&!s.name.startsWith('Verified online')&&
      !s.name.startsWith('Run the full')&&!s.name.startsWith('Test native')&&!s.name.startsWith('Verify the complete'));
    if(!fallback){
      d.windows.steps.push(...original.steps.filter(s=>s.name.startsWith('Compare')));
      original.steps=[];
      original.conclusion='skipped';
    }
  }
  d.jobs[7].steps.push(step('Measure independent main payloads'),step('Measured online payloads '+'c'.repeat(64)));
}

test('parallel promotion needs all independent comparisons and rejects unexpected or partial lanes',async()=>{
  const good=promoted();
  earlyPush(good);
  equal(proofKey(await good.review()),'555/2/777/'+('c'.repeat(64)));
  for(const mutate of [
    d=>d.jobs[5].labels=['windows-2025'],d=>d.jobs[5].conclusion='failure',
    d=>d.jobs[1].conclusion='success',d=>d.jobs[4].steps.push({...success,name:'extra'}),
    d=>d.jobs[7].steps.at(-1).name+='a',d=>d.jobs[7].steps.at(-2).conclusion='skipped',
    d=>d.jobs[6].steps.pop(),d=>d.jobs[8].steps[0].conclusion='failure',
    d=>d.windows.steps.pop(),d=>d.windows.steps.push(d.windows.steps.at(-1)),
    d=>d.windows.steps.find(s=>s.name.startsWith('Verified schedule')).name='Verified schedule regular',
    d=>d.preJobs[3].steps.find(s=>s.name.startsWith('Verified schedule')).name='Verified schedule fallback',
    d=>d.jobs[2].head_sha=base,d=>d.preJobs[8].name='spare',d=>d.jobs[5].run_id++
  ]){
    const d=promoted();earlyPush(d);mutate(d);
    equal(await d.review(),null,String(mutate));
  }
});

test('when a scheduling hint has no proof, all full checks and the early reconstruction must agree',async()=>{
  const review=d=>verifiedRun({sha,digest,now,request:d.request});
  const make=()=>{const d=sample();earlyPush({...d,windows:d.jobs[3]},true);return d};
  equal(await review(make()),555);
  for(const mutate of [d=>d.jobs[7].steps.at(-1).name='Measured online payloads '+'b'.repeat(64),
      d=>d.jobs[4].steps[1].conclusion='skipped',d=>d.jobs[1].steps[1].conclusion='failure',
      d=>d.jobs[7].conclusion='skipped',d=>d.jobs[2].steps[3].conclusion='skipped']){
    const d=make();mutate(d);equal(await review(d),null);
  }
});

test('a changed attempt while local checks drain cannot authorize the tag',async()=>{
  const d=sample();let waited=false;
  equal(await verifiedRun({sha,digest,now,request:d.request,beforeFinal:async()=>{waited=true;d.current.run_attempt++}}),null);
  equal(waited,true);
});
