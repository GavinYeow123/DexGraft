import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {dailyReceipt} from '../scripts/impact-receipt.mjs';
import {runGroups,queue} from '../scripts/review-schedule.mjs';
import {plan,browserGroups} from './profiles.mjs';
import {classify,changes,releasePlan,programBody,runImpact,selectChecks} from '../scripts/impact.mjs';

test('ordinary updates keep the existing native base and packaging metadata separate',()=>{
  const files=['src/widget.js','src/runner.mjs','native/START-HERE.txt','native/Program.cs','tests/browser.mjs'];
  assert.equal(releasePlan(files,false).recommended,'adapter');
  assert.deepEqual(releasePlan(files,true).nativeChanges,['native/Program.cs']);
  for(const path of ['bootstrap/controller.mjs','native/Install.cs','src/version-store.mjs','src/shortcuts.ps1','scripts/build.ps1'])
    assert.equal(releasePlan([...files,path],false).recommended,'full');
  const metadata='[assembly: AssemblyInformationalVersion("1.5.2+base.0.20.2")]\r\n internal static string Revision { get {return T("v1.5.2","v1.5.2");} }';
  assert.equal(programBody(metadata),programBody(metadata.replaceAll('1.5.2','1.6.0')));
  assert.notEqual(programBody(metadata),programBody(metadata+'\nvoid Install(){}'));
});

test('daily UI, data and doc checks combine without duplicate units, packaging or full regression',()=>{
  assert.deepEqual(classify(['README.md','docs/pipeline.md']),{units:[],ui:[],native:[],unmapped:[]});
  assert.deepEqual(classify(['src/quota-ui.js','tests/quota-layout.mjs','src/locale-core.js']),
    {units:['locale.test.mjs','package-capacity.test.mjs','quota-review.test.mjs','render-assets.test.mjs'],ui:['english','panel'],native:[],unmapped:[]});
  for(const file of ['src/quota-cycles.mjs','src/quota-notes.mjs','src/quota-review.js','src/quota-review.css']){
    const checks=classify([file]);
    assert(checks.units.includes('quota-review.test.mjs'));
    assert(checks.ui.includes('panel'));
  }
  const mixed=classify(['src/quota-history.mjs','tests/quota-history.test.mjs','src/speed.mjs','README.md']);
  assert.deepEqual(mixed.ui,['panel','speed']);
  assert(mixed.units.includes('speed.cases.mjs'));
  assert.equal(mixed.units.filter(x=>x==='quota-history.test.mjs').length,1);
  assert.deepEqual(mixed.native,[]);
  assert.deepEqual(classify(['src/widget.js']).ui,['composer','quick','settings']);
  for(const name of ['rail-entry','privacy-ui','widget'])
    assert(classify(['src/'+name+'.js']).units.includes('rail-entry.mjs'));
  assert.deepEqual(classify(['src/privacy.mjs']).units,['cache-policy.test.mjs','privacy-boundaries.test.mjs','privacy-policy.test.mjs']);
  assert.deepEqual(classify(['src/settings.mjs']).ui,['quick','settings']);
  for(const file of ['src/bridge.mjs','src/runner.mjs','src/lifecycle.mjs'])
    assert(classify([file]).units.includes('compat-launch.test.mjs'),file+' needs the silent cold-start fixture');
  assert.deepEqual(classify(['native/Center.cs']).native,['language']);
  assert.deepEqual(classify(['native/Install.cs']).native,['process']);
  assert.deepEqual(classify(['scripts/build.ps1']).native,['delivery']);
  assert.deepEqual(classify(['tests/profiles.mjs']).units,['impact.test.mjs','profiles.test.mjs']);
  assert.deepEqual(classify(['.github/workflows/ci.yml']).units,['ci-candidate.test.mjs','ci-evidence.test.mjs','impact.test.mjs','profiles.test.mjs']);
  for(const name of ['scripts/ci-candidate.mjs','scripts/ci-stage.mjs','scripts/engineering.mjs'])
    assert(classify([name]).units.includes('ci-candidate.test.mjs'));
  for(const name of ['.github/workflows/release.yml','scripts/tag-checks.mjs'])
    assert(classify([name]).units.includes('tag-checks.test.mjs'));
  assert.deepEqual(classify(['scripts/source-files.txt']).units,['build.test.mjs','source-check.test.mjs']);
  for(const id of ['extra-yawn','extra-sleep','extra-peek']){
    assert.deepEqual(classify(['src/keke-'+id+'.mjs']),{
      units:['keke.test.mjs','product-release.test.mjs','publish.test.mjs','review-run.test.mjs','upgrade-flow.test.mjs'],
      ui:['binding','panel','settings'],native:[],unmapped:[]
    });
  }
  for(const file of ['src/adapter-bundles.mjs','src/version-store.mjs','scripts/publish.mjs','tests/verify-online.mjs']){
    const plan=classify([file]);
    for(const name of ['adapter-bundles','bundle-capacity','bundle-flow','publish','live-update','upgrade-flow','store-guard'])
      assert(plan.units.includes(name+'.test.mjs'),file+' missing '+name);
  }
  assert.deepEqual(classify(['tests/modules.mjs']).ui,['settings']);
  assert.deepEqual(classify(['tests/v1-fixture.mjs']).units,['live-update.test.mjs','native-runtime.test.mjs','product-release.test.mjs','upgrade-flow.test.mjs']);
  assert.deepEqual(classify(['tests/browser.mjs']).ui,['quick','watch']);
  const driver=classify(['tests/browser-driver.mjs']);
  assert.deepEqual(driver.units,['browser-driver.test.mjs']);
  assert.deepEqual(driver.ui,['binding','compaction','composer','english','model','panel','quick','rail','settings','speed','stats','watch']);
  assert.deepEqual(classify(['tests/binding.mjs']).ui,['binding','watch']);
  for (const file of ['src/request-history.js','src/quota-chart.css','src/render-assets.mjs','src/feature-ui.js','src/bridge.mjs']) {
    const selected=classify([file]);
    for (const unit of ['render-assets.test.mjs','package-capacity.test.mjs']) assert(selected.units.includes(unit));
  }
  assert.deepEqual(classify(['src/unknown.css']).unmapped,['src/unknown.css']);
  assert.deepEqual(classify(['src/unknown.css']).ui,['quick']);
  assert.deepEqual(classify(['src/unknown.mjs']).units,['source-check.test.mjs']);
});
test('daily checks select runnable cases and never duplicate cases imported by core',()=>{
  const files=readFileSync(new URL('../scripts/source-files.txt',import.meta.url),'utf8').trim().split(/\r?\n/);
  assert.deepEqual(classify(files).unmapped,[]);
  const tests=files.filter(f=>f.startsWith('tests/')).map(f=>f.slice(6));
  for(const file of files){
    const {units,ui}=classify([file]);
    if(units.length)assert.doesNotThrow(()=>plan(['unit',...units],tests),file);
    for(const group of ui)assert(group!=='full' && browserGroups.includes(group),file);
  }
  const merged=classify(['src/telemetry.mjs','src/speed.mjs','src/local-stats.mjs']);
  assert(merged.units.includes('core.test.mjs'));
  assert(!merged.units.some(x=>x.endsWith('.cases.mjs')));
});
test('bad paths and missing comparisons do not produce green daily checks',async()=>{
  assert.throws(()=>classify(['docs/../README.md']),/Invalid changed path/);
  assert.deepEqual(changes('0'.repeat(40),'a'.repeat(40)),[]);
  assert.deepEqual(changes('--help','HEAD'),[]);
  await assert.rejects(runImpact([]),/No changes/);
});

test('daily subsets preserve the wider plan for shared consumers and retain explicit unit cases',()=>{
  const daily=(...files)=>selectChecks(files,false);
  assert.deepEqual(daily('tests/quota-layout.mjs').ui,['panel-quota']);
  assert.deepEqual(daily('tests/panel-design.mjs').ui,['panel-body']);
  assert.deepEqual(daily('tests/quota-layout.mjs','tests/panel-design.mjs').ui,['panel']);
  assert.deepEqual(daily('src/cost.mjs').ui,['rail-tools']);
  assert.deepEqual(daily('src/cost.mjs','src/overview.mjs').ui,['panel','rail']);
  assert(daily('src/request-history.js').ui.includes('watch-session'));
  const mixed=daily('src/request-history.js','src/runner.mjs','src/speed.mjs');
  assert(!mixed.ui.includes('watch-session'));
  for(const group of ['watch','panel','speed','binding'])assert(mixed.ui.includes(group));
  assert(mixed.units.includes('speed.cases.mjs')&&mixed.units.includes('core-shared.cases.mjs'));
  assert(!mixed.units.includes('core-windows.cases.mjs'));
  assert(daily('src/windows.ps1').units.includes('core-windows.cases.mjs'));
  for(const name of ['insights','local-stats'])assert(daily('src/bridge.mjs').units.includes(name+'.cases.mjs'));
  assert.deepEqual(selectChecks(['src/runner.mjs'],true),classify(['src/runner.mjs']));
  assert.deepEqual(daily('src/privacy.mjs'),classify(['src/privacy.mjs']));
  assert.deepEqual(daily('src/overview-cache.mjs'),classify(['src/overview-cache.mjs']));
  const files=readFileSync(new URL('../scripts/source-files.txt',import.meta.url),'utf8').trim().split(/\r?\n/);
  const tests=files.filter(f=>f.startsWith('tests/')).map(f=>f.slice(6));
  for(const file of files){
    const chosen=daily(file);
    if(chosen.units.length)assert.doesNotThrow(()=>plan(['unit',...chosen.units],tests),file);
    assert(chosen.ui.every(name=>browserGroups.includes(name)&&name!=='full'));
  }
});

test('two independent slots fill immediately, serial and baseline retain the original order',async()=>{
  const groups=['binding','quick','panel','watch','unknown'],seen=[];
  const latch=Promise.withResolvers();
  await runGroups(groups,async group=>{
    seen.push(group);
    if(group==='watch')await latch.promise;
    if(group==='binding')latch.resolve();
  },{});
  assert.deepEqual(seen,['watch','panel','binding','unknown','quick']);
  for(const mode of [{DEXGRAFT_SERIAL:'1'},{DEXGRAFT_BASELINE:'1'}]){
    const started=[];
    await runGroups(groups,async group=>started.push(group),mode);
    assert.deepEqual(started,groups);
  }
  const events=[];
  await assert.rejects(queue([1,2,3],async n=>{
    events.push(n);
    if(n===1)throw Error('fixture failed');
    await new Promise(resolve=>setImmediate(resolve));
    events.push('closed');
  }),/fixture failed/);
  assert.deepEqual(events,[1,2,'closed']);
});

test('daily result is single use, scoped to the worktree, versions, diff, inventory and clock',{skip:process.platform!=='win32'},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dg-check-')),file=join(dir,'daily');
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let now=2000;
  const key={root:'one',sha:'a',base:'b'},plan={source:'x',files:['a'],selection:{ui:['panel']}};
  const cache=(context=key,host='v1')=>dailyReceipt(file,context,()=>now,()=>host);
  const proof=cache();
  proof.save(plan);
  assert.equal(cache({...key,base:'z'}).consume(plan),false);
  assert.equal(cache({...key,sha:'c'}).consume(plan),false);
  assert.equal(cache({...key,root:'two'}).consume(plan),false);
  assert.equal(cache(key,'v2').consume(plan),false);
  for(const change of [{files:[]},{source:'y'},{selection:{ui:[]}}])assert.equal(proof.consume({...plan,...change}),false);
  now=1802000;assert.equal(proof.consume(plan),false);
  now=1999;assert.equal(proof.consume(plan),false);
  now=2001;assert.equal(proof.consume(plan),true);
  assert.equal(proof.consume(plan),false);
  await writeFile(file,'{}');
  assert.equal(proof.consume(plan),false);
});
