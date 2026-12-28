import {test} from 'node:test';
import {equal,match,doesNotMatch} from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifiedRun,onlineDigest,reuseOnline} from '../scripts/ci-evidence.mjs';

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
    job('regression',inventory,'Run unit and isolated browser tests','Recheck the regression sources'),
    job('delivery',inventory,'Test native dialogs and child processes',
      'Build Setup and portable packages and verify delivery','Verify the complete synthetic online matrix',
      'Verified online payloads '+'c'.repeat(64),'Recheck the source tree and the actual ZIP'),
    job('windows','Verified inventory '+digest)
  ];
  const current={...run};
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
  equal((ci.match(/needs: impact\n    if: needs\.impact\.outputs\.scope == 'release'/g)||[]).length,2);
  match(ci,/Verify daily checks[\s\S]*"\$IMPACT" == success && "\$REGRESSION" == skipped && "\$DELIVERY" == skipped/);
  match(ci,/"\$SCOPE" == release && "\$RESULTS" == success,success,success/);
  match(ci,/needs: \[impact, regression, delivery\]/);
  match(ci,/name: Verified inventory \$\{\{ needs\.regression\.outputs\.digest }}/);
  match(ci,/node tests\/run\.mjs full/);
  match(ci,/node tests\/verify-online\.mjs \.\.\/build --ci-matrix/);
  match(release,/online: \$\{\{ steps\.evidence\.outputs\.online }}/);
  match(release,/ONLINE_DIGEST: \$\{\{ needs\.review\.outputs\.online }}[\s\S]*--tag-proof=\$env:ONLINE_DIGEST/);
  doesNotMatch(ci,/secrets\.|contents: write|continue-on-error/);
  const [review,publish]=release.split('\n  publish:\n');
  match(review,/if: steps\.evidence\.outputs\.reuse != 'true'[\s\S]+node tests\/run\.mjs full[\s\S]+native-language\.ps1/);
  match(review,/name: Test offline signing and recheck the tagged source\s+working-directory:[^\n]+\s+run:/);
  doesNotMatch(review,/secrets\.|contents: write|continue-on-error/);
  match(publish,/needs: review\s+environment: release/);
  match(publish,/Assert-DexGraftInventory[\s\S]+tests\/native-lab\.ps1[\s\S]+Assert-DexGraftInventory[\s\S]+secrets\.DEXGRAFT_SIGNING_KEY/);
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
