import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,mkdirSync,mkdtempSync,copyFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {plan,browserGroup,browserGroups,batches,failureFile} from './profiles.mjs';

const files=readdirSync(new URL('./',import.meta.url));
const schedule=(...args)=>plan(args,files);
const ui=group=>['tests/browser.mjs','--fixture-only','--group='+group];

test('daily profiles start one fixture and skip all unrelated unit and watch suites',()=>{
  assert.deepEqual(schedule().steps,[ui('light')]);
  assert.deepEqual(schedule('ui').steps,[ui('light')]);
  for (const name of ['light','quick']) assert.deepEqual(schedule(name).steps,[ui(name)]);
});
test('feature profiles have local unit files and a matching, isolated browser group',()=>{
  assert.equal(schedule('standard').group,'settings');
  assert.equal(schedule('standard','context').group,'panel');
  for(const f of ['children','projection','composition']) assert(schedule('standard','context').steps[0].includes('tests/'+f+'.test.mjs'));
  assert.equal(schedule('focus').group,'binding');
  for (const name of ['panel','settings','composer','speed','stats','compaction','model','rail','overview','pricing','data','binding','watch']) {
    const deep=['data','binding','watch'].includes(name);
    const [unit,browser]=schedule(deep?'focus':'standard',name).steps;
    assert(unit.length>2 && !unit.includes('tests/core.test.mjs'));
    for (const file of unit.slice(2)) assert(files.includes(file.slice(6)),file);
    assert.deepEqual(browser,ui(['overview','pricing'].includes(name)?'rail':name==='data'?'binding':name));
    assert.equal(browserGroup(browser.slice(1)),browser.at(-1).slice(8));
  }
});
test('export and local stats each run their own cases and the real stats layout suite',()=>{
  for(const name of ['export','local-stats']) assert.deepEqual(schedule('standard',name).steps,[
    ['--test','--test-reporter=spec','tests/'+name+'.cases.mjs'],ui('stats')
  ]);
});
test('full includes all unit suites and the independent rail test once, without duplicating core imports',()=>{
  const [unit,browser]=schedule('full').steps;
  assert.deepEqual(schedule('full-unit').steps,[unit]);
  assert.deepEqual(schedule('ui','full').steps,[browser]);
  assert.throws(()=>schedule('full-unit','settings'));
  assert.equal(unit.length,new Set(unit).size);
  for (const file of [...files.filter(s=>s.endsWith('.test.mjs')),'rail-entry.mjs'])
    assert(unit.includes('tests/'+file),file);
  assert(!unit.some(s=>s.endsWith('.cases.mjs')));
  assert.deepEqual(browser,ui('full'));
  assert.equal(browserGroup([]),'full');
  assert.equal(browserGroup(['--fixture-only','--rail-only']),'rail');
  for (const name of browserGroups) assert.deepEqual(schedule('ui',name).steps,[ui(name)]);
});
test('typos, conflicting groups and extra arguments cannot silently expand the run',()=>{
  for (const args of [['ligt'],['light','full'],['ui','x'],['standard','constructor'],['focus','__proto__'],['full','--plan','--plan']])
    assert.throws(()=>schedule(...args));
  for (const args of [['--group='],['--group=mystery'],['--rail-only','--group=panel'],['--fixture-onl']])
    assert.throws(()=>browserGroup(args));
});
test('CLI preview is inert, rejects unknown profiles and works outside the project directory',()=>{
  const file=fileURLToPath(new URL('./run.mjs',import.meta.url));
  const run=(...args)=>spawnSync(process.execPath,[file,...args],{
    cwd:new URL('./',import.meta.url),windowsHide:true,encoding:'utf8',timeout:5000
  });
  const printed=run('standard','stats','--plan');
  assert.equal(printed.status,0,printed.stderr);
  assert.match(printed.stdout,/local-stats\.cases\.mjs/);
  assert.match(printed.stdout,/--fixture-only --group=stats/);
  assert.doesNotMatch(printed.stdout,/PASS|Total|core\.test|runner\.mjs/);
  assert.equal(run('invalid').status,2);
});

test('combined standard modules run each file and each browser group once in first-use order',()=>{
  const keys=['quota','context','panel','stats','export','local-stats','quota','speed','composer'];
  const singles=keys.map(name=>schedule('standard',name).steps);
  const [unit,...uiSteps]=schedule('standard',...keys).steps;
  assert.deepEqual(unit,[...new Set(singles.flatMap(([files])=>files))]);
  assert.deepEqual(uiSteps,['panel','stats','speed','composer'].map(ui));
  assert.throws(()=>schedule('standard','quota','unknown'));
  assert.throws(()=>schedule('focus','watch','data'));
});
test('diagnostics accept only local test basenames and preserve core imports exactly once',()=>{
  assert.deepEqual(schedule('unit','core.test.mjs','speed.cases.mjs','core.test.mjs').steps,
    [['--test','--test-reporter=spec','tests/core.test.mjs']]);
  assert.deepEqual(schedule('unit','speed.cases.mjs','rail-entry.mjs').steps,
    [['--test','--test-reporter=spec','tests/speed.cases.mjs','tests/rail-entry.mjs']]);
  assert.throws(()=>schedule('unit'));
  for (const name of ['missing.test.mjs','browser.mjs','../core.test.mjs','--test-only','tests/core.test.mjs'])
    assert.throws(()=>schedule('unit',name));
  assert.equal(failureFile('test at tests\\store-guard.test.mjs:253:1',files),'store-guard.test.mjs');
  assert.equal(failureFile('test at tests/speed.cases.mjs:33:2',files),'speed.cases.mjs');
  assert.equal(failureFile('test at tests/unknown.test.mjs:1:2',files),null);
});
test('full preserves all unit files and the original stateful browser chain across both modes',()=>{
  const {steps}=schedule('full');
  const serial=batches(steps,{serial:true,hosted:false,cores:16});
  assert.deepEqual(serial,steps.map(step=>[step]));
  for (const [cores,hosted,limit] of [[16,false,4],[1,false,1],[8,true,2]]) {
    const parallel=batches(steps,{serial:false,hosted,cores});
    assert.equal(parallel.length,1);
    const [[unit,browser]]=parallel;
    assert.equal(unit[1],'--test-concurrency='+limit);
    assert.deepEqual(unit.filter((_,i)=>i!==1),steps[0]);
    assert.deepEqual(browser,ui('full'));
  }
  const multi=schedule('standard','rail','quota','speed','settings').steps;
  assert.deepEqual(batches(multi,{serial:false,hosted:true,cores:4}).map(batch=>batch.length),[2,2,1]);
});

test('failed parallel lanes return nonzero, report a targeted rerun and drain the other fixture once',t=>{
  const root=mkdtempSync(join(tmpdir(),'pt-profile-'));
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:5}));
  const dir=join(root,'tests');
  mkdirSync(dir);
  for (const file of ['run.mjs','profiles.mjs']) copyFileSync(new URL(file,import.meta.url),join(dir,file));
  writeFileSync(join(dir,'core.test.mjs'),"import test from 'node:test';test('example',()=>{if(process.env.FAIL_LANE==='unit')throw Error('expected');});");
  writeFileSync(join(dir,'rail-entry.mjs'),"console.log('rail-finished');");
  writeFileSync(join(dir,'browser.mjs'),"console.log('browser-finished');if(process.env.FAIL_LANE==='browser')process.exitCode=7;");
  for (const lane of ['unit','browser']) {
    const env={...process.env,DEXGRAFT_SERIAL:'0',FAIL_LANE:lane};
    delete env.NODE_TEST_CONTEXT;
    const result=spawnSync(process.execPath,['tests/run.mjs','full'],{cwd:root,env,encoding:'utf8',windowsHide:true,timeout:15000});
    assert.equal(result.status,lane==='unit'?1:7,result.stderr+result.stdout);
    for (const label of ['browser-finished','rail-finished']) assert.equal(result.stdout.split(label).length,2,result.stdout);
    if (lane==='unit') assert.match(result.stderr,/node tests\/run.mjs unit core\.test\.mjs\s*$/m);
    assert.match(result.stderr,/FAIL full \/ full/);
  }
});
