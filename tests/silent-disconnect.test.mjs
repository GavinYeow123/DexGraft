import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';

import {launchDesktop} from '../src/runner.mjs';

test('silent launcher suppresses host failures and preserves local setup warnings',{skip:process.platform!=='win32'},()=>{
  const script=readFileSync(new URL('../src/silent.ps1',import.meta.url),'utf8').replace(/^\uFEFF/,'');
  assert.match(script,/未保留调试端口.*无法自动重连.*without its debugging port.*cannot reconnect automatically/);
  // Replace only the popup with an observable exit code, never open a test dialog.
  const stub=script.replace(/^\[void\].*\.Popup\(.*$/m,'if ($seconds -eq 20 -and $icon -eq 64) {exit 43}; exit 42');
  assert.ok(!stub.includes('.Popup(') && stub!==script);
  for(const [reason,status] of [['DISCONNECTED',0],['UNSUPPORTED_BUILD',0],['UNSUPPORTED_HOST',0],
    ['DESKTOP_EXITED',0],['DESKTOP_UPDATED',43],['NO_KNOWN_ANCHOR',0],['FRAME',0],['LOCAL_ERROR',0],['FUTURE_ERROR',0],['SAFE_MODE',42],['NEED_NODE_22',42]]){
    const cmd='& {\n'+stub+'\n} -Reason '+reason+'\nexit $LASTEXITCODE';
    const result=spawnSync(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
      ['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(cmd,'utf16le').toString('base64')],
      {windowsHide:true,timeout:10000});
    assert.equal(result.status,status,reason);
  }
});

const host={ready:true,version:'31.101.501.0',fileVersion:'170.1.2.3',capabilities:{activate:true,alias:false}};
function fixture({preflight=host,activation=host,plain={plain:true},method='activate',silent=true,stop=false}={}) {
  const report={method,phase:'preflight'}, calls=[];
  const probe=async mode=>{
    calls.push(mode);
    const result={preflight,activate:activation,plain}[mode];
    if(result instanceof Error)throw result;
    return result;
  };
  return {report,calls,run:()=>launchDesktop(report,silent,probe,async()=>{},()=>stop)};
}
test('a future package and binary proceed to enhanced activation exactly once',async()=>{
  const f=fixture();
  assert.equal(await f.run(),host);
  assert.deepEqual(f.calls,['preflight','activate']);
  assert.equal(f.report.build,host.version);
  assert.equal(f.report.fileVersion,host.fileVersion);
});
test('only a trusted unsupported host gets a single plain launch from the default silent shortcut',async()=>{
  for(const plain of [{plain:true},Error('DESKTOP_RUNNING')]){
    const f=fixture({preflight:Error('UNSUPPORTED_HOST'),plain});
    await assert.rejects(f.run(),/UNSUPPORTED_HOST/);
    assert.deepEqual(f.calls,['preflight','plain']);
    assert.equal(f.report.fallback,plain.plain?'ordinary':'failed');
    assert.equal(f.report.fallbackError,plain.message);
    assert.equal(f.report.debugMayRemain,undefined);
  }
});
test('never relaunch after attempted activation, even for an ambiguous failure',async()=>{
  for(const reason of ['NO_ACTIVATION_PID','UNSUPPORTED_HOST','WINDOWS_ACTIVATE']){
    const f=fixture({activation:Error(reason)});
    await assert.rejects(f.run(),{message:reason});
    assert.deepEqual(f.calls,['preflight','activate']);
    assert.equal(f.report.debugMayRemain,true);
  }
});
test('no ordinary or enhanced launch on unsafe, busy, cancelled or unverified preflight',async()=>{
  for(const opts of [
    ...['PACKAGE_UNTRUSTED','UNKNOWN_OWNER','DESKTOP_RUNNING','UNKNOWN_EXECUTABLE','USE_STANDARD_USER'].map(reason=>({preflight:Error(reason)})),
    {stop:true},{method:'alias'},{preflight:{ready:false}},
    ...[{stop:true},{method:'alias'},{silent:false}].map(o=>({...o,preflight:Error('UNSUPPORTED_HOST')}))
  ]){
    const f=fixture(opts);
    await assert.rejects(f.run());
    assert.deepEqual(f.calls,['preflight']);
  }
});
