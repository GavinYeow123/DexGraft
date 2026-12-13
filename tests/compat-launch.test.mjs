import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFile,mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {VERSION} from '../src/settings.mjs';

// Exercise the real runner, including its silent error handler and final
// status/lock cleanup. No activation code, network or page is in the fixture.
test('silent cold start handles host changes without dialogs, duplicate launches or stale locks',
  {skip:process.platform!=='win32',timeout:60000},async t=>{
    const root=await mkdtemp(join(tmpdir(),'pt-cold-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const src=join(root,'src'),state=join(root,'.runtime');
    await mkdir(src);
    await mkdir(state);
    const original=new URL('../src/',import.meta.url);
    for (const name of await readdir(original)) {
      if (name.endsWith('.mjs') && name!=='bridge.mjs')
        await copyFile(new URL(name,original),join(src,name));
    }
    await writeFile(join(src,'silent.ps1'),"Set-Content -LiteralPath (Join-Path $PSScriptRoot 'dialog') -Value 'unexpected'");
    await writeFile(join(src,'windows.ps1'),[
      'param($Mode,$OwnerId,$Port)',
      "Add-Content -LiteralPath (Join-Path $PSScriptRoot 'calls') -Value $Mode",
      "if ($Mode -eq 'preflight' -and $env:PT_SIM -eq 'plain') { '{\"error\":\"UNSUPPORTED_HOST\"}'; exit 2 }",
      "if ($Mode -eq 'plain') { '{\"plain\":true}'; exit 0 }",
      "if ($Mode -eq 'check') { '{\"verified\":true}'; exit 0 }",
      "'{\"ready\":true,\"capabilities\":{\"activate\":true},\"version\":\"30.1.2.3\",\"fileVersion\":\"201.1.2.3\",\"owner\":123,\"port\":12345}'"
    ].join('\n'));
    await writeFile(join(src,'bridge.mjs'),[
      'export function readAssets(){}',
      'export function delay(){}',
      'export function listPages(){return []}',
      'export function selectPage(){return "synthetic"}',
      'export function connect(){return {open:true,close(){this.open=false}}}',
      'export class IsolatedWidget {',
      '  constructor(connection){this.cdp=connection;}',
      '  attach(){if(process.env.PT_SIM==="frame")throw Error("FRAME");this.context=1;}',
      '  mount(){throw Error("MOUNT");}',
      '  remove(){return true;}',
      '}'
    ].join('\n'));
    for (const scenario of ['plain','frame','mount']) {
      await writeFile(join(src,'calls'),'');
      const child=spawnSync(process.execPath,[join(src,'runner.mjs'),'start','--silent'],{
        cwd:root,env:{...process.env,PT_SIM:scenario,CODEX_HOME:root},windowsHide:true,timeout:15000
      });
      assert.ifError(child.error);
      assert.equal(child.status,2,child.stderr.toString());
      const report=JSON.parse(await readFile(join(state,'status.json'),'utf8'));
      assert.equal(report.adapter,VERSION);
      assert.equal(report.phase,'stopped-with-error');
      assert.equal(report.connected,false);
      assert.equal((await readdir(src)).includes('dialog'),false);
      assert.equal((await readdir(state)).includes('active.lock'),false);
      const calls=(await readFile(join(src,'calls'),'utf8')).trim().split(/\s+/);
      if (scenario==='plain') {
        assert.equal(report.error,'UNSUPPORTED_HOST');
        assert.equal(report.fallback,'ordinary');
        assert.deepEqual(calls,['preflight','plain']);
      } else {
        assert.equal(report.build,'30.1.2.3');
        assert.equal(report.ownerVerified,true);
        assert.equal(report.debugMayRemain,true);
        assert.equal(report.failedAt,scenario==='frame'?'attaching':'mounting');
        assert.equal(report.removed,scenario==='mount');
        assert.equal(report.error,scenario.toUpperCase());
        assert.deepEqual(calls,['preflight','activate','check','check']);
      }
    }
  });
