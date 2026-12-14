import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {plan,browserGroup,browserGroups} from './profiles.mjs';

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
