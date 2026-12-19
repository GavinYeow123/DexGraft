import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {copyFile,mkdtemp,readFile,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const scripts=new URL('../scripts/',import.meta.url);
const history=JSON.parse(await readFile(new URL('review-history.json',scripts),'utf8'));

test('all original archive and verifier pins match the trusted release matrix',async()=>{
  const laboratory=await readFile(new URL('native-lab.ps1',import.meta.url),'utf8');
  const review=await readFile(new URL('review.ps1',scripts),'utf8');
  const pins=history.map(r=>[r.id,r.version,r.adapter,r.native,r.archiveSha256,r.verifierSha256,r.baseHash]);
  // Check the existing trust anchors independently of adding later versions.
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,10))).digest('hex'),
    '5d762a8a440e3def06fd1499d84b292fb0234e981f525ae1a9304e40e06c6dae');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,11))).digest('hex'),
    'e344a6b1abe40d5562d40827f58f23ccaa9562af78cef994fb4524faddc877aa');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,12))).digest('hex'),
    'b93b6e4b3a3dff214f6039789ea8435ae41135f7250d11bc4bc6a01257d5b249');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,13))).digest('hex'),
    '3e542a3cd23f66fa555bf486cf371328523cfd1efaf29b46905a0f6cd1641ee9');
  assert.equal(createHash('sha256').update(JSON.stringify(pins)).digest('hex'),
    '4715b7aa1ffa4771dd070fb3ded61108c51a6a9fb9af204287cd32f0e3eeaf4a');
  assert.deepEqual(history.filter(r=>r.online).map(r=>r.id),['beta5','stable100','stable110','stable120','stable130','stable131']);
  for(const name of ['id','parameter','archiveSha256','verifierSha256']){
    assert.equal(new Set(history.map(r=>r[name])).size,history.length);
  }
  for(const row of history){
    assert.ok(laboratory.includes(row.archiveSha256));
    for(const source of [review,laboratory])assert.ok(source.includes('[string]$'+row.parameter));
  }
});

test('history preflight checks overrides, partial coverage, adapter paths and tampering',async t=>{
  const root=await mkdtemp(join(await realpath(tmpdir()),'dg-history-'));
  t.after(()=>rm(root,{recursive:true,maxRetries:5}));
  await copyFile(new URL('review-history.ps1',scripts),join(root,'review-history.ps1'));
  await copyFile(new URL('review-history.json',scripts),join(root,'review-history.json'));
  const result=execFileSync('pwsh',['-NoProfile','-NonInteractive','-Command',String.raw`
    $ErrorActionPreference='Stop'
    . ./review-history.ps1
    function Test-Preflight([string]$Previous12Zip,[string]$Previous13Zip,[string]$Previous14Zip,[string]$Previous15Zip,[string]$Previous16Zip,[switch]$All){
      Resolve-DexGraftHistory -Supplied $PSBoundParameters -Directory . -OutputDirectory . -RequireFull:$All
    }
    function Assert-Blocked($Action,$Reason){
      try {& $Action} catch {if($_.Exception.Message -match $Reason){return};throw}
      throw "Expected rejection: $Reason"
    }
    $list=Get-Content ./review-history.json -Raw | ConvertFrom-Json
    $last=$list[-1]
    if($last.adapter -ne '0.18.1'){throw 'Expected v1.3.1 adapter.'}
    $zip=[IO.Compression.ZipFile]::Open('fixture.zip',[IO.Compression.ZipArchiveMode]::Create)
    try {
      $file=$zip.CreateEntry('versions/0.18.1/src/update-package.mjs').Open()
      try {$file.Write([byte[]](1,2,3),0,3)} finally {$file.Dispose()}
    } finally {$zip.Dispose()}
    Assert-Blocked {Test-Preflight -All} 'Incomplete history'
    Assert-Blocked {Test-Preflight -Previous12Zip fixture.zip} 'Expected the original v1\.0\.0 '
    Assert-Blocked {Test-Preflight -Previous13Zip fixture.zip} 'Expected the original v1\.1\.0 '
    Assert-Blocked {Test-Preflight -Previous14Zip fixture.zip} 'Expected the original v1\.2\.0 '
    Assert-Blocked {Test-Preflight -Previous15Zip fixture.zip} 'Expected the original v1\.3\.0 '
    Assert-Blocked {Test-Preflight -Previous16Zip fixture.zip} 'Expected the original v1\.3\.1 '
    $last.archiveSha256=(Get-FileHash fixture.zip).Hash.ToLowerInvariant()
    $last.verifierSha256=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([byte[]](1,2,3))).ToLowerInvariant()
    $list | ConvertTo-Json | Set-Content ./review-history.json
    $plan=Test-Preflight
    if($plan.missing.Count -ne 13 -or $plan.present.Count -ne 1 -or $plan.present[0] -ne 'stable131' -or
       $plan.native[0] -ne '-Previous16Zip' -or $plan.online.Count -ne 6 -or $plan.online[0] -ne '-' -or
       $plan.online[1] -ne '-' -or $plan.online[2] -ne '-' -or $plan.online[3] -ne '-' -or $plan.online[4] -ne '-' -or $plan.online[5] -ne $plan.native[1] -or
       $plan.notices[0] -ne '--stable131-verifier'){throw 'Incorrect partial history plan.'}
    $other=(New-Item -ItemType Directory -Path mismatch).FullName
    $last.adapter='0.15.0'
    $list | ConvertTo-Json | Set-Content ./review-history.json
    Assert-Blocked {Resolve-DexGraftHistory @{} . $other} 'Unexpected .* verifier'
    $last.adapter='0.18.1'
    $last.verifierSha256='0'*64
    $list | ConvertTo-Json | Set-Content ./review-history.json
    Assert-Blocked {Resolve-DexGraftHistory @{} . $other} 'verifier digest'
    $list[0..12] | ConvertTo-Json | Set-Content ./review-history.json
    Assert-Blocked {Test-Preflight} 'Unexpected historical review matrix'
    $list[1..13] | ConvertTo-Json | Set-Content ./review-history.json
    Assert-Blocked {Test-Preflight} 'Unexpected historical review matrix'
    'HISTORY_OK'
  `],{cwd:root,windowsHide:true,timeout:30000,encoding:'utf8'});
  assert.match(result,/HISTORY_OK/);
});
