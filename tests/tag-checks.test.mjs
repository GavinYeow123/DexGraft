import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {PRODUCT_VERSION} from '../src/settings.mjs';
import {checkOutput,labEnvironment,runChecks,tagLabs} from '../scripts/tag-checks.mjs';

test('empty output, incomplete recovery and truncated native checks fail closed',()=>{
  for(const lab of ['worker','native','online'])assert.throws(()=>checkOutput(lab,''));
  assert.throws(()=>checkOutput('native','PASS native install, registration rollback, complete: 289 checks.'));
  const lines=[];
  for(const form of ['setup','portable']){
    for(const n of [0,1,2])
      lines.push('PASS '+form+' synthetic '+PRODUCT_VERSION.split('.')[0]+'.0.0-alpha.'+n+' to '+PRODUCT_VERSION+' success');
    lines.push('PASS '+form+' interrupted recovery resumed by native worker','PASS '+form+' cold full upgrade, data preservation');
  }
  checkOutput('online',lines.join('\n'));
  for(const item of lines)assert.throws(()=>checkOutput('online',lines.filter(x=>x!==item).join('\n')));
});

test('the actual delivery gets all three probes, including the empty-proof full fallback',()=>{
  for(const value of ['','a'.repeat(64)]){
    const flag='--tag-proof='+value;
    const jobs=tagLabs('build',flag);
    assert.deepEqual(jobs.map(x=>x.name),['online','worker','native']);
    assert.deepEqual(jobs[0].args,['tests/verify-online.mjs','build',flag]);
    assert.deepEqual(jobs[1].args,['tests/worker-lab.mjs']);
    assert.deepEqual(jobs[2].args.slice(-3),['tests/native-lab.ps1','-Zip',join('build','DexGraft-'+PRODUCT_VERSION+'-Portable-x64.zip')]);
  }
  for(const bad of ['--ci-matrix','--tag-proof=xyz','--tag-proof='+('a'.repeat(65))])
    assert.throws(()=>tagLabs('build',bad));
  const flow=readFileSync(new URL('../.github/workflows/release.yml',import.meta.url),'utf8');
  assert.match(flow,/node tests\/verify-delivery\.mjs[\s\S]*node scripts\/tag-checks\.mjs \$build "--tag-proof=\$env:ONLINE_DIGEST"[\s\S]*Assert-DexGraftInventory[\s\S]*--recheck[\s\S]+secrets\.DEXGRAFT_SIGNING_KEY/);
});

test('probe environments have separate roots and cannot inherit signing or CI output handles',()=>{
  assert.equal(labEnvironment({DEXGRAFT_SERIAL:'1'},'serial').DEXGRAFT_SERIAL,'1');
  assert.equal(labEnvironment({DEXGRAFT_SERIAL:'other'},'parallel').DEXGRAFT_SERIAL,undefined);
  const env={PATH:'bin',TEMP:'other',TMP:'other',GH_TOKEN:'x',github_output:'x',ACTIONS_RUNTIME_URL:'x',
    CODEX_HOME:'other',DEXGRAFT_SIGNING_KEY:'x',NODE_OPTIONS:'x',RUNNER_TEMP:'x',CODEX_THREAD_ID:'x'};
  for(const name of ['online','worker','native']){
    assert.deepEqual(labEnvironment(env,name),{PATH:'bin',CODEX_HOME:join(name,'home'),TEMP:name,TMP:name,NODE_USE_ENV_PROXY:'0'});
  }
});

test('parallel checks join every child on synchronous and asynchronous failure, serial stops on error',async()=>{
  const jobs=tagLabs('build','--tag-proof=');
  const started=[],finished=[];
  const latch=Promise.withResolvers();
  let settled=false;
  const work=runChecks(jobs,job=>{
    started.push(job.name);
    if(job.name==='online')throw Error('spawn failed');
    if(job.name==='worker')return Promise.reject(Error('bad result'));
    return latch.promise.then(()=>finished.push(job.name));
  }).finally(()=>{settled=true});
  await new Promise(done=>setImmediate(done));
  assert.deepEqual(started,['online','worker','native']);
  assert(!settled);
  latch.resolve();
  await assert.rejects(work,e=>e instanceof AggregateError&&e.errors.length===2);
  assert.deepEqual(finished,['native']);
  started.length=0;
  await assert.rejects(runChecks(jobs,async job=>{started.push(job.name);throw Error('failure')},true));
  assert.deepEqual(started,['online']);
  await runChecks(jobs,async job=>finished.push(job.name));
  assert.deepEqual(finished,['native','online','worker','native']);
});
