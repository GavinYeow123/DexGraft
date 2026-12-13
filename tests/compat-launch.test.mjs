import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFile,mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {VERSION} from '../src/settings.mjs';
import {readPrivacy,savePrivacy,undecided} from '../src/privacy.mjs';

// Exercise the real runner, including its silent error handler and final
// status/lock cleanup. No activation code, network or page is in the fixture.
test('silent cold start handles host changes without dialogs, duplicate launches or stale locks',
  {skip:process.platform!=='win32',timeout:180000},async t=>{
    const root=await mkdtemp(join(tmpdir(),'pt-cold-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const src=join(root,'versions',VERSION,'src'),state=join(root,'.runtime');
    await mkdir(src,{recursive:true});
    await writeFile(join(root,'powertools.json'),'{}');
    await mkdir(state);
    const original=new URL('../src/',import.meta.url);
    for (const name of await readdir(original)) {
      if (name.endsWith('.mjs') && name!=='bridge.mjs')
        await copyFile(new URL(name,original),join(src,name));
    }
    await writeFile(join(src,'silent.ps1'),"param($Reason)\nSet-Content -LiteralPath (Join-Path $PSScriptRoot 'dialog') -Value $Reason");
    await writeFile(join(src,'windows.ps1'),[
      'param($Mode,$OwnerId,$Port)',
      "Add-Content -LiteralPath (Join-Path $PSScriptRoot 'calls') -Value $Mode",
      "if ($Mode -eq 'preflight' -and $env:PT_SIM -in 'plain','retry') { '{\"error\":\"UNSUPPORTED_HOST\"}'; exit 2 }",
      "if ($Mode -eq 'alive') { '{\"running\":false}'; exit 0 }",
      "if ($Mode -eq 'host' -and $env:PT_SIM -eq 'update') { '{\"version\":\"30.1.2.4\",\"mainCount\":1,\"running\":true,\"updateRestart\":true,\"capable\":true,\"trusted\":true}'; exit 0 }",
      "if ($Mode -eq 'host') { '{\"running\":false}'; exit 0 }",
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
      '  constructor(connection,config){this.cdp=connection;this.config=config;}',
      '  attach(){if(process.env.PT_SIM==="frame")throw Error("FRAME");this.context=1;}',
      '  mount(){',
      '    const {settings:s,privacy:p}=this.config;',
      '    if(!s.enabled || !s.quota || !s.sidebar || !p.reviewed) throw Error("DEFAULTS");',
      '    if(process.env.PT_SIM==="mount")throw Error("MOUNT");',
      '    if(process.env.PT_SIM==="exit" && !(p.history && p.content && p.pricing && p.retention==="7")) throw Error("FIRST_RUN");',
      '    if(process.env.PT_SIM==="update" && (p.history || p.content || p.pricing || p.retention!=="memory")) throw Error("OPT_OUT");',
      '  }',
      '  watchDocuments(){throw Error("DISCONNECTED");}',
      '  remove(){return true;}',
      '}'
    ].join('\n'));
    for (const scenario of ['plain','retry','frame','mount','exit','update']) {
      await writeFile(join(src,'calls'),'');
      const args=[join(src,'runner.mjs'),'start','--silent'];
      if(scenario==='retry')args.push('--retry');
      const child=spawnSync(process.execPath,args,{
        cwd:root,env:{...process.env,PT_SIM:scenario,CODEX_HOME:root},windowsHide:true,timeout:60000
      });
      assert.ifError(child.error);
      const closed=scenario==='exit'||scenario==='update';
      assert.equal(child.status,closed?0:2,child.stderr.toString());
      const report=JSON.parse(await readFile(join(state,'status.json'),'utf8'));
      assert.equal(report.adapter,VERSION);
      assert.equal(report.phase,closed?'stopped':'stopped-with-error');
      assert.equal(report.connected,false);
      assert.equal((await readdir(src)).includes('dialog'),scenario==='update');
      assert.equal((await readdir(state)).includes('active.lock'),false);
      const policy=await readPrivacy(state);
      if(['plain','retry','frame'].includes(scenario))assert.deepEqual(policy,undecided);
      if(scenario==='exit')await savePrivacy(state,{...undecided,reviewed:true},policy);
      const calls=(await readFile(join(src,'calls'),'utf8')).trim().split(/\s+/);
      if (closed) {
        assert.equal(report.stopReason,'DESKTOP_EXITED');
        assert.deepEqual(calls,['preflight','activate','check','check','alive','host']);
        if(scenario==='update')assert.equal((await readFile(join(src,'dialog'),'utf8')).trim(),'DESKTOP_UPDATED');
      } else if (scenario==='retry') {
        assert.equal(report.error,'UNSUPPORTED_HOST');
        assert.equal(report.fallback,undefined);
        assert.deepEqual(calls,['preflight']);
      } else if (scenario==='plain') {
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
