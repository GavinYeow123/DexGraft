import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {desktopExited,followUpdateRestart} from '../src/runner.mjs';

const active={connected:true,ownerVerified:true};
const lost=Error('DISCONNECTED');
const fast=async()=>{};
test('only a verified ordinary update restart of a different build gets a single recovery notice',async()=>{
  const old={ownerVerified:true,stopReason:'DESKTOP_EXITED',build:'26.1209.4107.0'};
  const next={trusted:true,capable:true,running:true,mainCount:1,updateRestart:true,version:'26.1209.5187.0'};
  async function run(report,os,stop=()=>false){
    const events=[];
    await followUpdateRestart({report,session:{owner:123,port:23456},disconnectedAt:Date.now()},async mode=>{
      events.push(mode);if(os instanceof Error)throw os;return os;
    },async()=>{events.push('notice');throw Error('NO_UI');},stop,fast);
    return events;
  }
  assert.deepEqual(await run(old,next),['host','notice']);
  for(const patch of [{ownerVerified:false},{stopReason:'DISCONNECTED'},{build:'unknown'}])
    assert.deepEqual(await run({...old,...patch},next),[]);
  for(const patch of [{trusted:false},{capable:false},{running:false},{mainCount:2},{version:'26.1209.99.0'},
    {updateRestart:undefined},{version:old.build},{version:'unknown'}])
    assert.deepEqual(await run(old,{...next,...patch}),['host']);
  assert.deepEqual(await run(old,{...next,updateRestart:false}),['host','resume']);
  assert.deepEqual(await run(old,Error('PACKAGE_COUNT')),['host','host','host','host']);
  assert.deepEqual(await run(old,Error('PACKAGE_UNTRUSTED')),['host']);
  assert.deepEqual(await run(old,next,()=>true),[]);
  let checks=0;
  assert.deepEqual(await run(old,next,()=>++checks>1),['host']);
});
test('update recovery waits briefly for registration and pins the old port to a new verified desktop',async()=>{
  const disconnectedAt=Date.now();
  const report={ownerVerified:true,stopReason:'DESKTOP_EXITED',build:'26.1209.900.0'};
  const session={owner:123,port:34567};
  const next={trusted:true,capable:true,running:true,mainCount:1,updateRestart:false,version:'26.1209.1000.0'};
  const candidate={version:next.version,fileVersion:'201.1',owner:234,startedAt:disconnectedAt};
  const invoke=async (hosts,replacement=candidate,old=session,stop=()=>false)=>{
    const calls=[];
    const result=await followUpdateRestart({report,session:old,disconnectedAt},async (mode,args)=>{
      calls.push([mode,args]);
      const value=mode==='host'?(hosts.length===1?hosts[0]:hosts.shift()):replacement;
      if (value instanceof Error) throw value;
      return value;
    },async()=>calls.push(['notice']),stop,fast);
    return {calls,result};
  };
  const empty={...next,running:false,mainCount:0};
  const same={...empty,version:report.build};
  const recovered=await invoke([same,Error('PACKAGE_COUNT'),empty,next],{...candidate,port:9222,extra:'ignored'});
  assert.deepEqual(recovered.result,{...candidate,port:session.port});
  assert.deepEqual(recovered.calls,[...Array(4).fill(['host',undefined]),['resume',['-Port',session.port]]]);
  const helpers={...empty,running:true};
  const lingering=await invoke([{...same,running:true},helpers,next]);
  assert.deepEqual(lingering.result,{...candidate,port:session.port});
  assert.deepEqual(lingering.calls,[...Array(3).fill(['host',undefined]),['resume',['-Port',session.port]]]);
  assert.equal((await invoke([helpers])).calls.length,7,'a lingering helper cannot itself resume');
  assert.equal((await invoke([{...helpers,running:null},next])).calls.length,1);
  for(const invalid of [Error('ARGUMENTS_MISSING'),{owner:123},{owner:0},{owner:'234'},
    {startedAt:disconnectedAt-6000},{startedAt:disconnectedAt+120000},{startedAt:undefined},{version:report.build}]){
    const {calls,result}=await invoke([next],invalid instanceof Error?invalid:{...candidate,...invalid});
    assert.deepEqual(calls,[['host',undefined],['resume',['-Port',session.port]]]);
    assert.equal(result,undefined);
  }
  for(const invalid of [{port:0},{port:65536},{port:'34567'},{owner:0}])
    assert.deepEqual((await invoke([next],candidate,{...session,...invalid})).calls,[]);
  assert.equal((await invoke([same])).calls.length,3);
  assert.equal((await invoke([empty])).calls.length,7);
  let n=0;
  assert.equal((await invoke([next],candidate,session,()=>++n===3)).result,undefined);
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
