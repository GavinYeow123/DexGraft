import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';

for(const western of [false,true])test('PowerShell 5.1 synthetic shortcut lifecycle and recovery, '+(western?'Western ANSI layout':'local ANSI layout'), {
  skip:process.platform!=='win32',timeout:60000
},()=>{
  const folder=fileURLToPath(new URL('.',import.meta.url));
  const lab=mkdtempSync(join(folder,'link-test-'));
  try {
    const ps=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const run=spawnSync(ps,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',
      join(folder,'shortcuts-lab.ps1'),'-Lab',lab,...(western?['-Western']:[])],{windowsHide:true,encoding:'utf8',timeout:50000});
    assert.equal(run.status,0,run.error?.message||run.stderr||run.stdout);
    assert.match(run.stdout,western?/PASS SHORTCUTS ACP=1252 CJK=False/:/PASS SHORTCUTS ACP=/);
  } finally {
    // A fresh mkdtemp subfolder, never the desktop, Start menu, app or real backup folder.
    rmSync(lab,{recursive:true,force:true,maxRetries:2});
  }
});
