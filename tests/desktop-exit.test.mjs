import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {desktopExited,notifyUpdateRestart} from '../src/runner.mjs';

const active={connected:true,ownerVerified:true};
const lost=Error('DISCONNECTED');
const fast=async()=>{};
test('only a verified ordinary update restart of a different build gets a single recovery notice',async()=>{
  const old={ownerVerified:true,stopReason:'DESKTOP_EXITED',build:'26.1209.4107.0'};
  const next={trusted:true,capable:true,running:true,mainCount:1,updateRestart:true,version:'26.1209.5187.0'};
  async function run(report,os,stop=()=>false){
    const events=[];
    await notifyUpdateRestart(report,async mode=>{
      events.push(mode);if(os instanceof Error)throw os;return os;
    },async()=>{events.push('notice');throw Error('NO_UI');},stop);
    return events;
  }
  assert.deepEqual(await run(old,next),['host','notice']);
  for(const patch of [{ownerVerified:false},{stopReason:'DISCONNECTED'},{build:'unknown'}])
    assert.deepEqual(await run({...old,...patch},next),[]);
  for(const patch of [{trusted:false},{capable:false},{running:false},{mainCount:2},{updateRestart:false},
    {updateRestart:undefined},{version:old.build},{version:'unknown'}])
    assert.deepEqual(await run(old,{...next,...patch}),['host']);
  assert.deepEqual(await run(old,Error('PACKAGE_COUNT')),['host']);
  assert.deepEqual(await run(old,next,()=>true),[]);
  let checks=0;
  assert.deepEqual(await run(old,next,()=>++checks>1),['host']);
});
test('renderer closes before verified owner exits',async()=>{
  const calls=[];
  const probe=async(...args)=>{calls.push(args);return {running:calls.length<3};};
  assert.equal(await desktopExited(lost,active,123,probe,fast),true);
  assert.deepEqual(calls,Array(3).fill(['alive',['-OwnerId',123]]));
});
test('retain original warning for live or unknown owner',async()=>{
  for(const probe of [async()=>({running:true}),async()=>({}),async()=>{throw Error('UNKNOWN');}])
    assert.equal(await desktopExited(lost,active,123,probe,fast),false);
});
test('startup and unrelated errors never suppressed',async()=>{
  let count=0;
  for(const args of [[lost,{},123],[lost,{connected:true},123],[lost,active,undefined],[Error('LOCAL_ERROR'),active,123]])
    assert.equal(await desktopExited(...args,async()=>{count++;return {running:false};},fast),false);
  assert.equal(count,0);
});
test('in-flight commands during desktop shutdown',async()=>{
  for(const code of ['CDP_COMMAND','COMMAND_TIMEOUT'])
    assert.equal(await desktopExited(Error(code),active,123,async()=>({running:false}),fast),true);
});
test('real Windows alive check on current process and exited child',{skip:process.platform!=='win32'},async()=>{
  assert.equal(await desktopExited(lost,active,process.pid,undefined,fast),false);
  const child=spawn(process.execPath,['-e','process.exit(0)'],{windowsHide:true});
  await once(child,'exit');
  assert.equal(await desktopExited(lost,active,child.pid,undefined,fast),true);
});
