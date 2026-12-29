import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFile,mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {VERSION} from '../src/settings.mjs';
import {initialize} from '../src/version-store.mjs';
import {readPrivacy,savePrivacy,undecided} from '../src/privacy.mjs';

test('the native activation helper uses fixed modes and a verified local pair, including marked files',
  {skip:process.platform!=='win32',timeout:90000},async t=>{
    const root=await mkdtemp(join(tmpdir(),'pt native '));
    t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200}));
    const script=await readFile(new URL('../src/windows.ps1',import.meta.url),'utf8');
    assert.doesNotMatch(script,/Add-Type\s+-TypeDefinition|ActivateApplication|FromCLSID/i);
    const native=await readFile(new URL('../native/Program.cs',import.meta.url),'utf8');
    assert.match(native,/if\(arg=="--activate-host"\)return Activation\.Dispatch\(argv\)/);
    assert.match(native,/manager\.ActivateApplication\(AppId,flags,0,out pid\)/);
    // Compile just the shipped argument/port selection as a .NET Framework
    // WinExe. Never include a COM object or the actual application entry point.
    const dispatch=native.match(/internal static int Dispatch\(string\[\] args\) \{[\s\S]*?\n   \}/)?.[0];
    assert(dispatch && !/Activator|FromCLSID|Process\.Start/.test(dispatch));
    const source=`
      using System;
      using System.Net;
      using System.Net.Sockets;
      using System.Globalization;
      [assembly:System.Reflection.AssemblyProduct("DexGraft")]
      [assembly:System.Reflection.AssemblyFileVersion("1.2.3.4")]
      static class Fixture {
        [STAThread] public static int Main(string[] args){return Dispatch(args);}
        ${dispatch.replace(/new WindowsPrincipal\([^;]+?WindowsBuiltInRole\.Administrator\)/,'false')}
        static uint Run(string flags,bool probe) {
          System.IO.File.WriteAllText("called",probe?"probe":flags);
          if (System.IO.File.Exists("stall")) System.Threading.Thread.Sleep(30000);
          return probe?0u:12345u;
        }
      }`;
    assert.doesNotMatch(source,/WindowsPrincipal/);
    await writeFile(join(root,'Fixture.cs'),source);
    const build=join(root,'compile.ps1');
    await writeFile(build,String.raw`
      $ErrorActionPreference='Stop'
      $framework=Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319'
      [Microsoft.CodeAnalysis.MetadataReference[]]$refs=foreach($name in 'mscorlib','System'){
        [Microsoft.CodeAnalysis.MetadataReference]::CreateFromFile((Join-Path $framework "$name.dll"))
      }
      $tree=[Microsoft.CodeAnalysis.CSharp.CSharpSyntaxTree]::ParseText([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'Fixture.cs')))
      $options=[Microsoft.CodeAnalysis.CSharp.CSharpCompilationOptions]::new([Microsoft.CodeAnalysis.OutputKind]::WindowsApplication)
      $code=[Microsoft.CodeAnalysis.CSharp.CSharpCompilation]::Create('Launcher',[Microsoft.CodeAnalysis.SyntaxTree[]]@($tree),$refs,$options)
      $resources=$code.CreateDefaultWin32Resources($true,$false,$null,$null)
      $file=[IO.File]::Create((Join-Path $PSScriptRoot 'Launcher.exe'))
      try {
        $result=$code.Emit($file,$null,$null,$resources,[Collections.Generic.List[Microsoft.CodeAnalysis.ResourceDescription]]::new(),$null,[Threading.CancellationToken]::None)
        if(!$result.Success){throw ($result.Diagnostics -join ' ')}
      } finally {$file.Dispose();$resources.Dispose()}
    `);
    const exec=(exe,args,input)=>spawnSync(exe,args,{cwd:root,windowsHide:true,encoding:'utf8',timeout:20000,input});
    const compiled=exec('pwsh',['-NoProfile','-NonInteractive','-File',build]);
    assert.ifError(compiled.error);
    assert.equal(compiled.status,0,compiled.stderr);
    const launcher=join(root,'Launcher.exe'),maintenance=join(root,'Maintenance.exe');
    assert.equal(exec(launcher,['--activate-host','1234'],'activate\n').status,2);
    assert.equal(exec(launcher,['--activate-host'],'anything\n').status,2);
    const original=await readFile(launcher);
    const marker=JSON.stringify({format:1,product:'CodexPowertools',native:'1.2.3.4'});
    const zone='[ZoneTransfer]\r\nZoneId=3\r\n';
    const entry=join(root,'versions','1.2.3','src','windows.ps1');
    await mkdir(join(root,'versions','1.2.3','src'),{recursive:true});
    const simulated=script.replace(/function Assert-StandardUser \{[\s\S]*?\n\}/,'function Assert-StandardUser {}')
      .replace(/function Get-PackageInfo \{[\s\S]*?\n\}/,`function Get-PackageInfo {
        return @{trusted=$true;capabilities=@{activate=($Mode -ne 'plain')}}
      }`)
      .replace(/function Get-RestartIdentity\(\$row\) \{[\s\S]*?\n\}/,"function Get-RestartIdentity {throw 'NO_RESUME'}")
      .replace(/function Get-DesktopProcess \{[\s\S]*?\n\}/,`function Get-DesktopProcess {
        if ($script:checked -and $env:PT_SIM -eq 'busy') {return @{role='main'}}
        $script:checked=$true
      }`)
      .replace('$child.WaitForExit(12000)','$child.WaitForExit(2000)');
    assert.doesNotMatch(simulated,/Get-AppxPackage|function Get-DesktopProcess \{[^}]*Get-CimInstance|WindowsIdentity|Invoke-CimMethod/);
    await writeFile(entry,simulated);
    await writeFile(entry+':Zone.Identifier',zone);
    await writeFile(launcher+':Zone.Identifier',zone);
    await writeFile(join(root,'powertools.json'),marker);
    const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const run=(mode,expected=0,probe=entry,scenario='')=>{
      const result=spawnSync(shell,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',probe,'-Mode',mode],{
        cwd:root,env:{...process.env,PT_SIM:scenario},windowsHide:true,timeout:12000,encoding:'utf8'});
      assert.ifError(result.error);
      assert.equal(result.status,expected,result.stderr+result.stdout);
      return JSON.parse(result.stdout);
    };
    assert.equal(run('com',2).error,'UPDATE_NATIVE_REQUIRED');
    await writeFile(maintenance,'mismatch');
    assert.equal(run('com',2).error,'INTEGRITY');
    await writeFile(maintenance,original);
    assert.equal(run('activate',2,entry,'busy').error,'DESKTOP_RUNNING');
    assert(!(await readdir(root)).includes('called'));
    const called=()=>readFile(join(root,'called'),'utf8');
    assert.deepEqual(run('com'),{comInterface:true,launched:false});
    assert.equal(await called(),'probe');
    for (const mode of ['normal','plain']) {
      assert.deepEqual(run(mode),{plain:true});
      assert.equal(await called(),'');
    }
    const result=run('activate');
    assert.equal(result.owner,12345);
    assert(result.port>=1024&&result.port<=65535);
    assert.equal(await called(),'--remote-debugging-address=127.0.0.1 --remote-debugging-port='+result.port);
    assert.equal(await readFile(launcher+':Zone.Identifier','utf8'),zone);
    const sourceRoot=join(root,'source'),dev=join(sourceRoot,'src','windows.ps1');
    const bin=join(sourceRoot,'work','build','portable');
    for(const path of [join(sourceRoot,'src'),join(sourceRoot,'native'),bin]) await mkdir(path,{recursive:true});
    await writeFile(dev,simulated);
    await writeFile(join(sourceRoot,'native','Program.cs'),'// fixture');
    assert.equal(run('com',2,dev).error,'UPDATE_NATIVE_REQUIRED');
    for(const file of ['powertools.json','Launcher.exe','Maintenance.exe'])await copyFile(join(root,file),join(bin,file));
    assert.deepEqual(run('com',0,dev),{comInterface:true,launched:false});
    await writeFile(join(root,'stall'),'');
    assert.equal(run('com',2).error,'MANAGER_TIMEOUT');
    // A leaked WinExe would still be mapped and prevent opening for write.
    await writeFile(launcher,original);
  });

// Exercise the real runner, including its silent error handler and final
// status/lock cleanup. No activation code, network or page is in the fixture.
test('silent cold start from a zone-marked archive only notifies for updates and setup issues',
  {skip:process.platform!=='win32',timeout:180000},async t=>{
    const root=await mkdtemp(join(tmpdir(),'pt-cold-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const src=join(root,'versions',VERSION,'src'),state=join(root,'.runtime');
    await mkdir(src,{recursive:true});
    await writeFile(join(src,'shortcuts.ps1'),"throw 'NO_LINKS'");
    await mkdir(state);
    const original=new URL('../src/',import.meta.url);
    for (const name of await readdir(original)) {
      if (name.endsWith('.mjs') && name!=='bridge.mjs')
        await copyFile(new URL(name,original),join(src,name));
    }
    const notice=join(src,'silent.ps1');
    await writeFile(notice,[
      'param($Reason)',
      "if ((Get-ExecutionPolicy -Scope Process) -ne 'Bypass') { exit 3 }",
      "Set-Content -LiteralPath (Join-Path $PWD '.runtime/dialog') -Value $Reason"
    ].join('\n'));
    const zone='[ZoneTransfer]\r\nZoneId=3\r\n';
    await writeFile(notice+':Zone.Identifier',zone);
    assert.equal(await readFile(notice+':Zone.Identifier','utf8'),zone);
    await writeFile(join(src,'windows.ps1'),[
      'param($Mode,$OwnerId,$Port,$StartedAt)',
      "Add-Content -LiteralPath (Join-Path $PWD '.runtime/calls') -Value $Mode",
      "if ($Mode -eq 'preflight' -and $env:PT_SIM -in 'plain','retry') { '{\"error\":\"UNSUPPORTED_HOST\"}'; exit 2 }",
      "if ($Mode -eq 'alive') { '{\"running\":false}'; exit 0 }",
      "if ($Mode -eq 'host' -and $env:PT_SIM -eq 'update') { '{\"version\":\"30.1.2.4\",\"mainCount\":1,\"running\":true,\"updateRestart\":true,\"capable\":true,\"trusted\":true}'; exit 0 }",
      "if ($Mode -eq 'host' -and $env:PT_SIM -in 'resume','busy') { '{\"version\":\"30.1.2.4\",\"mainCount\":1,\"running\":true,\"updateRestart\":false,\"capable\":true,\"trusted\":true}'; exit 0 }",
      "if ($Mode -eq 'host') { '{\"running\":false}'; exit 0 }",
      "if ($Mode -eq 'resume') {",
      "  if ($Port -ne 12345 -or [IO.File]::Exists((Join-Path $PWD '.runtime/active.lock'))) { throw 'LEASE_OR_PORT' }",
      "  if ($env:PT_SIM -eq 'busy') { Set-Content -LiteralPath (Join-Path $PWD 'boot.pid') -Value 123 }",
      "  @{version='30.1.2.4';fileVersion='202.2.3.4';owner=456;startedAt=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()} | ConvertTo-Json -Compress; exit 0",
      "}",
      "if ($Mode -eq 'check' -and $OwnerId -ne 123 -and ($OwnerId -ne 456 -or $Port -ne 12345 -or !$StartedAt)) {throw 'WRONG_TARGET'}",
      "if ($Mode -eq 'plain') { '{\"plain\":true}'; exit 0 }",
      "if ($Mode -eq 'check') { '{\"verified\":true}'; exit 0 }",
      "'{\"ready\":true,\"capabilities\":{\"activate\":true},\"version\":\"30.1.2.3\",\"fileVersion\":\"201.1.2.3\",\"owner\":123,\"port\":12345}'"
    ].join('\n'));
    await writeFile(join(src,'bridge.mjs'),[
      'export function readAssets(){}',
      'export function delay(){}',
      'export function listPages(){return []}',
      'export function selectPage(){return "synthetic"}',
      'export {selectPage as initialPage};',
      'export function connect(){return {open:true,close(){this.open=false}}}',
      'export class IsolatedWidget {',
      '  constructor(connection,config){this.cdp=connection;this.config=config;}',
      '  attach(){if(process.env.PT_SIM==="frame")throw Error("FRAME");this.context=1;}',
      '  mount(){',
      '    const {settings:s,privacy:p}=this.config;',
      '    if(!s.enabled || !s.quota || !s.sidebar || !p.reviewed) throw Error("DEFAULTS");',
      '    if(process.env.PT_SIM==="mount")throw Error("MOUNT");',
      '    if(process.env.PT_SIM==="exit" && !(p.history && p.content && p.pricing && p.retention==="7")) throw Error("FIRST_RUN");',
      '    if(["update","resume","busy"].includes(process.env.PT_SIM) && (p.history || p.content || p.pricing || p.retention!=="memory")) throw Error("OPT_OUT");',
      '  }',
      '  watchDocuments(){',
      '    if(this.config.build==="30.1.2.4") return;',
      '    if(process.env.PT_SIM==="resume"){this.cdp.close();throw Error("OWNER_MISMATCH");}',
      '    throw Error("DISCONNECTED");',
      '  }',
      '  remove(){return true;}',
      '}'
    ].join('\n'));
    await initialize(root,VERSION);
    await writeFile(join(state,'status.json'),JSON.stringify({failedAt:'mounted',error:'COMMAND_TIMEOUT',
      at:'2026-01-01T00:00:00.000Z',adapter:VERSION,raw:'PRIVATE'}));
    for (const scenario of ['plain','retry','frame','mount','exit','resume','busy','update']) {
      await writeFile(join(state,'calls'),'');
      const args=[join(src,'runner.mjs'),'start','--silent'];
      if(scenario==='retry')args.push('--retry');
      const child=spawnSync(process.execPath,args,{
        cwd:root,env:{...process.env,PT_SIM:scenario,CODEX_HOME:root},windowsHide:true,timeout:60000
      });
      assert.ifError(child.error);
      const closed=['exit','update','resume','busy'].includes(scenario);
      assert.equal(child.status,closed?0:2,child.stderr.toString());
      const report=JSON.parse(await readFile(join(state,'status.json'),'utf8'));
      assert.equal(report.adapter,VERSION);
      assert.deepEqual(report.timeouts,[{at:'2026-01-01T00:00:00.000Z',adapter:VERSION,
        command:'unknown',attempts:0,outcome:'failed'}]);
      assert(!JSON.stringify(report).includes('PRIVATE'));
      assert.equal(report.phase,closed?'stopped':'stopped-with-error');
      assert.equal(report.connected,false);
      assert.equal((await readdir(state)).includes('dialog'),scenario==='update');
      assert.equal((await readdir(state)).includes('active.lock'),false);
      const policy=await readPrivacy(state);
      if(['plain','retry','frame'].includes(scenario))assert.deepEqual(policy,undecided);
      if(scenario==='exit')await savePrivacy(state,{...undecided,reviewed:true},policy);
      const calls=(await readFile(join(state,'calls'),'utf8')).trim().split(/\s+/);
      if (scenario==='resume' || scenario==='busy') {
        const restored=scenario==='resume';
        assert.deepEqual(calls,['preflight','activate','check','check','alive','host','resume',...(restored?['check','check']:[])]);
        assert.equal(report.updateReconnect,restored?true:undefined);
        assert.equal(report.build,restored?'30.1.2.4':'30.1.2.3');
        assert.equal(report.ownerVerified,true);
        assert.doesNotMatch(JSON.stringify(report),/12345|startedAt|codex-update-attempt/);
        if (!restored) {
          assert.equal((await readFile(join(root,'boot.pid'),'utf8')).trim(),'123');
          await rm(join(root,'boot.pid'));
        }
        continue;
      }
      if (closed) {
        assert.equal(report.stopReason,'DESKTOP_EXITED');
        assert.deepEqual(calls,['preflight','activate','check','check','alive','host']);
        if(scenario==='update')assert.equal((await readFile(join(state,'dialog'),'utf8')).trim(),'DESKTOP_UPDATED');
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
    // The setup-error handler is a second independent silent.ps1 call site.
    await writeFile(join(state,'SAFE'),'');
    const blocked=spawnSync(process.execPath,[join(src,'runner.mjs'),'start','--silent'],{
      cwd:root,env:{...process.env,CODEX_HOME:root},windowsHide:true,timeout:30000
    });
    assert.ifError(blocked.error);
    assert.equal(blocked.status,2,blocked.stderr.toString());
    assert.equal((await readFile(join(state,'dialog'),'utf8')).trim(),'SAFE_MODE');
    assert.equal(await readFile(notice+':Zone.Identifier','utf8'),zone);
  });
