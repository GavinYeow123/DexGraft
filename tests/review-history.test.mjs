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
  const native=history.filter(row=>!row.onlineOnly);
  // New online-only pins are reviewed independently of the native matrix.
  const onlineOnly=history.filter(row=>row.onlineOnly);
  assert.deepEqual(onlineOnly,[
    {
      "id": "online153",
      "parameter": "Online153Zip",
      "version": "v1.5.3",
      "adapter": "0.20.3",
      "native": "0.15.0.22",
      "archiveSha256": "c922b9a49faeb1e63ac52670164ec41d42e11746c9e0fdcc47c7efad9aa56acf",
      "verifierSha256": "cc84d4575d1440bc4633f1cfbbecaff2f88f53b9ae71c27dc3a0ef8699f2936c",
      "online": true,
      "onlineOnly": true,
      "baseHash": "4e7ae34053b464a370f58d2fadeadc64acaf32bc7a3fc6cc21dc1f2e27bf2e3f"
    },
    {
      "id": "online154",
      "parameter": "Online154Zip",
      "version": "v1.5.4",
      "adapter": "0.20.4",
      "native": "0.15.0.22",
      "archiveSha256": "4a995782baef81030e7a3130a10c1b7ac6f348d606bbfb26372806679074ed94",
      "verifierSha256": "cc84d4575d1440bc4633f1cfbbecaff2f88f53b9ae71c27dc3a0ef8699f2936c",
      "online": true,
      "onlineOnly": true,
      "baseHash": "6a3bf28baa5efb45177849ce96f9ba7cac005b9292f80804bf9c33d8a7c23193"
    }
  ]);
  const pins=native.map(r=>[r.id,r.version,r.adapter,r.native,r.archiveSha256,r.verifierSha256,r.baseHash]);
  // Check the existing trust anchors independently of adding later versions.
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,10))).digest('hex'),
    '5d762a8a440e3def06fd1499d84b292fb0234e981f525ae1a9304e40e06c6dae');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,11))).digest('hex'),
    'e344a6b1abe40d5562d40827f58f23ccaa9562af78cef994fb4524faddc877aa');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,12))).digest('hex'),
    'b93b6e4b3a3dff214f6039789ea8435ae41135f7250d11bc4bc6a01257d5b249');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,13))).digest('hex'),
    '3e542a3cd23f66fa555bf486cf371328523cfd1efaf29b46905a0f6cd1641ee9');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,14))).digest('hex'),
    '4715b7aa1ffa4771dd070fb3ded61108c51a6a9fb9af204287cd32f0e3eeaf4a');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,15))).digest('hex'),
    '172f020cd840cce8e27ca8939717b0a8875573531984a22e8d572ff629fb5f49');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,16))).digest('hex'),
    '6a4d16f28c2aad544f9636624768971052c4b726743008a5289765d14c872752');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,17))).digest('hex'),
    'f46a1b40aebcb181231c98c331c8e9eec0b8cda25a1a384bbc96dd35cd7c45a9');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,18))).digest('hex'),
    'adeca4061346d542f7de64dec3de65451b576b2daf4d01ac08c4ff23ce363580');
  assert.equal(createHash('sha256').update(JSON.stringify(pins)).digest('hex'),
    '00cbcf37a785a86d8aa870e8b7801e09804571ca7bac0c4370b1303b30700862');
  const online=['beta5','stable100','stable110','stable120','stable130','stable131','stable140','stable141','stable150','stable151','stable152'];
  assert.deepEqual(history.filter(r=>r.online).map(r=>r.id),[...online,...onlineOnly.map(r=>r.id)]);
  assert.deepEqual(history.filter(r=>r.baseHash).map(r=>r.id),['beta3',...online,...onlineOnly.map(r=>r.id)]);
  // Compatible builds may ship byte-identical verifier code. Keep all
  // original uniqueness assertions and separately pin later shared digests.
  assert.equal(new Set(native.map(r=>r.verifierSha256)).size,native.length);
  for(const name of ['id','parameter','archiveSha256']){
    assert.equal(new Set(history.map(r=>r[name])).size,history.length);
  }
  for(const row of native){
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
    function Test-Preflight([string]$Previous12Zip,[string]$Previous13Zip,[string]$Previous14Zip,[string]$Previous15Zip,[string]$Previous16Zip,[string]$Previous17Zip,[string]$Previous18Zip,[string]$Previous19Zip,[string]$Previous20Zip,[string]$Previous21Zip,[switch]$All){
      Resolve-DexGraftHistory -Supplied $PSBoundParameters -Directory . -OutputDirectory . -RequireFull:$All
    }
    function Assert-Blocked($Action,$Reason){
      try {& $Action} catch {if($_.Exception.Message -match $Reason){return};throw}
      throw "Expected rejection: $Reason"
    }
    $list=Get-Content ./review-history.json -Raw | ConvertFrom-Json
    $list=@($list | Where-Object { !$_.onlineOnly })
    $list | ConvertTo-Json | Set-Content ./review-history.json
    if($list[-5].adapter -ne '0.19.0'){throw 'Expected v1.4.0 adapter.'}
    if($list[-4].adapter -ne '0.19.1'){throw 'Expected v1.4.1 adapter.'}
    if($list[-3].adapter -ne '0.20.0'){throw 'Expected v1.5.0 adapter.'}
    if($list[-2].adapter -ne '0.20.1'){throw 'Expected v1.5.1 adapter.'}
    if($list[-1].adapter -ne '0.20.2'){throw 'Expected v1.5.2 adapter.'}
    $zip=[IO.Compression.ZipFile]::Open('fixture.zip',[IO.Compression.ZipArchiveMode]::Create)
    try {
      foreach($adapter in '0.19.0','0.19.1','0.20.0','0.20.1','0.20.2'){
        $file=$zip.CreateEntry("versions/$adapter/src/update-package.mjs").Open()
        try {$file.Write([Text.Encoding]::ASCII.GetBytes($adapter))} finally {$file.Dispose()}
      }
    } finally {$zip.Dispose()}
    Assert-Blocked {Test-Preflight -All} 'Incomplete history'
    Assert-Blocked {Test-Preflight -Previous12Zip fixture.zip} 'Expected the original v1\.0\.0 '
    Assert-Blocked {Test-Preflight -Previous13Zip fixture.zip} 'Expected the original v1\.1\.0 '
    Assert-Blocked {Test-Preflight -Previous14Zip fixture.zip} 'Expected the original v1\.2\.0 '
    Assert-Blocked {Test-Preflight -Previous15Zip fixture.zip} 'Expected the original v1\.3\.0 '
    Assert-Blocked {Test-Preflight -Previous16Zip fixture.zip} 'Expected the original v1\.3\.1 '
    Assert-Blocked {Test-Preflight -Previous17Zip fixture.zip} 'Expected the original v1\.4\.0 '
    Assert-Blocked {Test-Preflight -Previous18Zip fixture.zip} 'Expected the original v1\.4\.1 '
    Assert-Blocked {Test-Preflight -Previous19Zip fixture.zip} 'Expected the original v1\.5\.0 '
    $original=Get-Content ./review-history.json -Raw
    Assert-Blocked {Test-Preflight -Previous20Zip fixture.zip} 'Expected the original v1\.5\.1 '
    Assert-Blocked {Test-Preflight -Previous21Zip fixture.zip} 'Expected the original v1\.5\.2 '
    foreach($slot in 6,7,8,9,10){
      $list=$original | ConvertFrom-Json
      $row=@($list | Where-Object online)[$slot]
      $id,$parameter,$adapter=switch($slot){
        6 {'stable140','Previous17Zip','0.19.0'}
        7 {'stable141','Previous18Zip','0.19.1'}
        10 {'stable152','Previous21Zip','0.20.2'}
        9 {'stable151','Previous20Zip','0.20.1'}
        8 {'stable150','Previous19Zip','0.20.0'}
      }
      $row.archiveSha256=(Get-FileHash fixture.zip).Hash.ToLowerInvariant()
      $row.verifierSha256=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::ASCII.GetBytes($adapter))).ToLowerInvariant()
      $list | ConvertTo-Json | Set-Content ./review-history.json
      $plan=Test-Preflight
      if($plan.missing.Count -ne 18 -or $plan.present.Count -ne 1 -or $plan.present[0] -ne $id -or
         $plan.native[0] -ne "-$parameter" -or $plan.native[1] -ne (Resolve-Path fixture.zip).Path -or
         $plan.online.Count -ne 11 -or $plan.notices[0] -ne "--$id-verifier"){throw 'Incorrect partial history plan.'}
      foreach($i in 0..10){
        $expected=if($i -eq $slot){$plan.native[1]}else{'-'}
        if($plan.online[$i] -ne $expected){throw 'Wrong predecessor position.'}
      }
      $other=(New-Item -ItemType Directory -Path "mismatch-$id").FullName
      $row.adapter='0.15.0'
      $list | ConvertTo-Json | Set-Content ./review-history.json
      Assert-Blocked {Resolve-DexGraftHistory @{} . $other} 'Unexpected .* verifier'
      $row.adapter=$adapter
      $row.verifierSha256='0'*64
      $list | ConvertTo-Json | Set-Content ./review-history.json
      Assert-Blocked {Resolve-DexGraftHistory @{} . $other} 'verifier digest'
    }
    $list=$original | ConvertFrom-Json
    $extra=$list[-1].PSObject.Copy()
    $extra.id='online153'
    $extra.parameter='Online153Zip'
    $extra | Add-Member -NotePropertyName onlineOnly -NotePropertyValue $true
    $extra.archiveSha256=(Get-FileHash fixture.zip).Hash.ToLowerInvariant()
    $extra.verifierSha256=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::ASCII.GetBytes('0.20.2'))).ToLowerInvariant()
    ($list+@($extra)) | ConvertTo-Json | Set-Content ./review-history.json
    $plan=Test-Preflight
    if($plan.native.Count -or $plan.online.Count -ne 12 -or $plan.online[-1] -ne (Resolve-Path fixture.zip).Path -or
        $plan.notices[0] -ne '--online153-verifier' -or $plan.present[0] -ne 'online153'){throw 'Online-only history bypassed verification or changed native migration.'}
    $extra.online=$false
    ($list+@($extra)) | ConvertTo-Json | Set-Content ./review-history.json
    Assert-Blocked {Test-Preflight} 'Invalid online-only predecessor'
    $list[0..15] | ConvertTo-Json | Set-Content ./review-history.json
    Assert-Blocked {Test-Preflight} 'Unexpected historical review matrix'
    $list[1..18] | ConvertTo-Json | Set-Content ./review-history.json
    Assert-Blocked {Test-Preflight} 'Unexpected historical review matrix'
    $list[-2].online=$false
    $list | ConvertTo-Json | Set-Content ./review-history.json
    Assert-Blocked {Test-Preflight} 'Unexpected historical review matrix'
    'HISTORY_OK'
  `],{cwd:root,windowsHide:true,timeout:30000,encoding:'utf8'});
  assert.match(result,/HISTORY_OK/);
});
