import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdir, mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { SidebarReader } from '../src/sidebar.mjs';
import { Tail } from '../src/telemetry.mjs';

const thread = n => 'aaaaaaaa-1111-4222-8333-' + String(n).padStart(12, '0');
const A = thread(1), B = thread(2), C = thread(3);
const at = '2026-12-12T02:00:00.000Z';
const line = (type, payload) => JSON.stringify({timestamp:at, type, payload}) + '\n';

function count(tokens) {
  const usage = {input_tokens:tokens, output_tokens:0, total_tokens:tokens};
  return line('event_msg', {
    type:'token_count',
    info:{last_token_usage:usage, total_token_usage:usage, model_context_window:100}
  });
}

function history(id, tokens) {
  return line('session_meta', {id, cwd:'private-directory'}) +
    line('turn_context', {turn_id:'turn', model:'fixture-'+tokens, effort:'high'}) +
    count(tokens) + line('event_msg', {type:'task_complete', turn_id:'turn'});
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'pt-sidebar-'));
  const day = join(root, '2026', '12', '12');
  await mkdir(day, {recursive:true});
  const files = new Set();
  const file = id => join(day, 'rollout-test-' + id + '.jsonl');
  const write = async (id, content) => {
    await writeFile(file(id), content);
    files.add(file(id));
  };
  let now = 0;
  const reader = new SidebarReader({root, now:() => now});
  t.after(async () => {
    reader.clear();
    for (const path of files) await unlink(path);
    await rmdir(day);
    await rmdir(join(root, '2026', '12'));
    await rmdir(join(root, '2026'));
    await rmdir(root);
  });
  return {reader, write, file, advance:ms => {now += ms;}};
}

async function until(ready) {
  for (let n = 0; n < 200; n++) {
    if (ready()) return;
    await delay(10);
  }
  assert.fail('Sidebar refresh did not complete');
}

test('selected row uses only the current snapshot and strips unrelated fields', async t => {
  const {reader} = await fixture(t);
  const snapshot = {
    model:'fixture', modelAt:at, effort:'max', state:'started', stateAt:at, asOf:at,
    context:{percent:15, at, tokens:300, capacity:2000},
    windows:[{id:'sensitive'}], thread:{input:99}, project:'private'
  };
  const rows = reader.poll(['invalid', null, [A], A.toUpperCase(), A], A, snapshot);
  assert.deepEqual(rows, [{
    id:A, model:'fixture', modelAt:at, effort:'max', state:'started', stateAt:at,
    contextPct:15,contextTokens:300,contextCapacity:2000,running:false
  }]);
  assert.deepEqual(reader.poll([A], A, {context:{percent:10}}),[]);
  assert.deepEqual(reader.poll([A], A, null), []);
  assert.deepEqual(reader.poll([], A, snapshot), []);
});

test('background rows isolate mismatches and reload after append, replacement or selection', async t => {
  const {reader, file, write, advance} = await fixture(t);
  await write(A, history(A, 24));
  await write(B, history(A, 88));
  const rows = () => reader.poll([A, B], null, null);
  assert.deepEqual(rows(), []);
  await until(() => rows()[0]?.model === 'fixture-24');
  assert.equal(rows()[0].state, 'task_complete');
  assert.equal(rows()[0].stateAt, at);
  assert.equal(rows()[0].modelAt, at);
  assert.equal(rows()[0].contextPct,24);
  assert.equal(rows()[0].contextTokens,24);
  assert.equal(rows()[0].contextCapacity,100);
  assert.equal(rows()[0].running,false);
  assert(!('context' in rows()[0]));
  assert.equal(rows().length, 1);
  assert.doesNotMatch(JSON.stringify(rows()), /private-directory/);

  await appendFile(file(A), count(57)+line('turn_context',{model:'fixture-57'}));
  assert.equal(rows()[0].model, 'fixture-24');
  advance(6000);
  await until(() => rows()[0]?.model === 'fixture-57');
  assert.equal(rows()[0].contextPct,57);
  await write(A, history(B, 70));
  advance(6000);
  await until(() => rows().length === 0);
  await write(A, history(A, 33));
  advance(31000);
  await until(() => rows()[0]?.model === 'fixture-33');
  assert.deepEqual(reader.poll([A], A, null), []);
  assert.deepEqual(reader.poll([A], null, null), []);
  await until(() => reader.poll([A])[0]?.model === 'fixture-33');
  reader.clear();
  assert.deepEqual(reader.poll([]), []);
});

test('hover retains only twelve summaries, with an absolute 60s expiry and explicit revocation', async t => {
  const {reader, write, advance} = await fixture(t);
  const ids = Array.from({length:13}, (_, i) => thread(i + 1));
  for (const [i,id] of ids.entries()) {
    await write(id, history(id, i));
    assert.deepEqual(reader.poll([id]), []);
    await reader.pending(id);
    assert.equal(reader.poll([id])[0]?.model, 'fixture-' + i);
    reader.idle();
  }
  // Reselecting a recent row does not start another file read or renew its TTL.
  advance(59_999);
  assert.equal(reader.poll([B])[0]?.model, 'fixture-1');
  assert.equal(reader.pending(B), null);
  reader.idle();
  assert.deepEqual(reader.poll([A]), [], 'oldest entry was evicted');
  const old = reader.pending(A);
  reader.idle();
  await old;
  advance(1);
  assert.deepEqual(reader.poll([B]), [], 'absolute deadline reached');
  await reader.pending(B);
  reader.idle();
  assert.equal(reader.poll([B])[0]?.model, 'fixture-1');
  reader.idle();
  reader.clear();
  assert.deepEqual(reader.poll([B]), [], 'clear also retires idle summaries');
  await reader.pending(B);
});

test('leaving mid-read aborts the tail and never populates the hover cache', async t => {
  const {reader, write} = await fixture(t);
  await write(A, history(A, 19));
  const original = Tail.prototype.refresh;
  const {promise,resolve} = Promise.withResolvers();
  let signal;
  t.mock.method(Tail.prototype, 'refresh', async function (...args) {
    signal = args[2];
    await promise;
    return original.call(this, args[0]);
  });
  reader.poll([A]);
  const pending = reader.pending(A);
  await until(() => !!signal);
  reader.idle();
  assert(signal.aborted);
  resolve();
  await pending;
  assert.deepEqual(reader.poll([A]), []);
  await reader.pending(A);
  assert.equal(reader.poll([A])[0]?.model, 'fixture-19');
});

test('a large history catches up incrementally and skips repeated scans', async t => {
  const {reader, write, advance} = await fixture(t);
  const padding = line('response_item', {type:'message', text:'x'.repeat(600 * 1024)});
  await write(A, history(A, 11) + padding + count(79) + line('turn_context',{model:'after-padding'}));
  const offsets = [];
  const refresh = Tail.prototype.refresh;
  t.mock.method(Tail.prototype, 'refresh', async function (budget) {
    const start = this.offset;
    const snapshot = await refresh.call(this, budget);
    offsets.push(start);
    return snapshot;
  });
  let last;
  await until(() => {
    last = reader.poll([A])[0];
    return !!last;
  });
  assert.equal(last.model,'after-padding');
  assert(!('context' in last));
  assert.deepEqual(offsets, [0, 512 * 1024]);
  for (let i = 0; i < 10; i++) reader.poll([A]);
  assert.equal(offsets.length, 2);
  advance(6000);
  reader.poll([A]);
  await until(() => offsets.length === 3);
  assert(offsets[2] > offsets[1]);
});

test('limited workers discard queued and late results when the visible set changes', async t => {
  const {reader, write} = await fixture(t);
  const ids = Array.from({length:21}, (_, index) => thread(index + 1));
  for (const id of ids) await write(id, history(id, 8));
  let release;
  const paused = new Promise(resolve => {release = resolve;});
  const refresh = Tail.prototype.refresh;
  const started = [];
  t.mock.method(Tail.prototype, 'refresh', async function (budget) {
    started.push(this.id);
    await paused;
    return refresh.call(this, budget);
  });
  reader.poll(ids);
  await until(() => started.length === 2);
  reader.clear();
  assert.deepEqual(reader.poll([C]), []);
  assert.equal(started.length, 2);
  release();
  await until(() => reader.poll([C]).length === 1);
  assert.deepEqual(started.sort(), [A, B, C]);
  assert.deepEqual(reader.poll(ids).map(row => row.id), [C]);
  await until(() => reader.poll(ids).length === 20);
  assert.deepEqual(reader.poll(ids).map(row => row.id), ids.slice(0, 20));
  assert(!started.includes(ids[20]));
});

test('excess background history is omitted without repeatedly scanning or hiding a selected row', async t => {
  const {reader, write, advance} = await fixture(t);
  const turns = Array.from({length:8200}, (_, n) => line('turn_context', {turn_id:'t' + n})).join('');
  await write(A, history(A, 33) + turns);
  await write(B, history(B, 18));
  const refresh = Tail.prototype.refresh;
  let attempts = 0;
  let finished = false;
  t.mock.method(Tail.prototype, 'refresh', async function (budget) {
    const snapshot = await refresh.call(this, budget);
    if (this.id === A) {
      attempts++;
      finished = this.caughtUp;
    }
    return snapshot;
  });
  await until(() => {
    const rows = reader.poll([A, B]);
    assert(!rows.some(row => row.id === A));
    return finished && rows[0]?.id === B;
  });
  const countBefore = attempts;
  advance(60000);
  reader.poll([A, B]);
  await delay(30);
  assert.equal(attempts, countBefore);
  const selected = reader.poll([A, B], A, {model:'selected',context:{at, percent:55}});
  assert.equal(selected[0].model,'selected');
  assert(!('context' in selected[0]));
});

test('sidebar rounds verified occupancy above 100% and expires open turns without leaking extra fields',async t=>{
  const {reader}=await fixture(t);
  const sample=(age,state,context)=>reader.poll([A],A,{state,stateAt:new Date(Date.now()-age).toISOString(),context})[0];
  const row=sample(100,'started',{tokens:347,capacity:300,turn:'PRIVATE'});
  assert.equal(row.contextPct,115.7);
  assert.equal(row.running,true);
  assert(!JSON.stringify(row).includes('PRIVATE'));
  assert(!sample(100,'task_complete').running);
  assert(!sample(900000,'running').running);
  assert(!sample(-10000,'running').running);
  for(const context of [{tokens:-1,capacity:30},{tokens:1,capacity:0},{tokens:'PRIVATE',capacity:30}]){
    const invalid=sample(0,'started',context);
    assert.deepEqual([invalid.contextTokens,invalid.contextCapacity,invalid.contextPct],[null,null,null]);
  }
});
