#requires -Version 7.4
# Local Windows review only. No login, release publishing or production keys.
param([string]$R1Zip,[string]$IconDirectory,[string]$PreviousZip,[string]$Previous4Zip,[string]$Previous5Zip,[string]$Previous6Zip,[string]$Previous7Zip,[string]$Previous8Zip,[string]$Previous9Zip,[string]$Previous11Zip,[string]$Previous12Zip,[string]$Previous13Zip,[string]$Previous14Zip,[string]$Previous15Zip,[string]$Previous16Zip,[string]$Previous17Zip,[string]$Previous18Zip,[string]$Previous19Zip,[string]$Previous20Zip,[string]$Previous21Zip,[string]$Stable153Zip,[string]$Stable154Zip,[string]$Stable155Zip,[string]$Stable160Zip,[string]$Stable161Zip,[string]$Stable162Zip,[string]$Stable170Zip,[string]$Stable171Zip,[string]$Stable172Zip,[string]$Stable173Zip,[string]$Stable174Zip,[string]$Stable175Zip,[string]$Stable180Zip,[string]$Stable181Zip,[string]$Stable190Zip,
    [string]$Stable1100Zip,[string]$Stable1110Zip,[string]$Stable1120Zip,[string]$Stable1121Zip,
    [string]$HistoryDirectory,[switch]$RequireFullHistory,[switch]$Serial,[string]$TimingPath,[string]$ReadyPath)
$ErrorActionPreference='Stop'
$src=[IO.DirectoryInfo]::new((Split-Path $PSScriptRoot -Parent))
$work=$src.Parent
if(!$IsWindows -or !$work -or $work.Name -ne 'work' -or $src.FullName -ne (Get-Location).Path){
    throw 'Use PowerShell 7 in a disposable Windows work/<source> copy.'
}
for ($dir=$src;$null -ne $dir;$dir=$dir.Parent){
    if($dir.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Redirected review directory.'}
}
foreach($name in '.git','.runtime','current.json','powertools.json','backups','runtime','versions','evidence'){
    if(Test-Path -LiteralPath (Join-Path $src.FullName $name)){throw 'Expected a clean source copy without Git, installation state or captures.'}
}
$node=Join-Path $env:ProgramFiles 'nodejs\node.exe'
if((Get-FileHash -LiteralPath $node).Hash -ne '3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237'){
    throw 'Unexpected Windows x64 Node 24.19.0 runtime.'
}
$env:NODE_OPTIONS='';$env:NODE_PATH='';$env:NODE_USE_ENV_PROXY='0'
$run=Join-Path $work.FullName ('review-'+[guid]::NewGuid().ToString('N').Substring(0,10))
[void](New-Item -ItemType Directory -Path $run)
$first=Join-Path $run 'first'
$second=Join-Path $run 'second'
$signed=Join-Path $run 'offline-test-only'
$clock=[Diagnostics.Stopwatch]::StartNew()
$pending=[Collections.Generic.List[object]]::new()
$steps=[Collections.Generic.List[object]]::new()
$report=[ordered]@{serial=[bool]$Serial;passed=$false;steps=$steps}
$parallelLabs=$RequireFullHistory -and !$Serial -and $env:DEXGRAFT_BASELINE -ne '1' -and [Environment]::ProcessorCount -ge 6
if(!$TimingPath){$TimingPath=Join-Path $run 'timings.json'}
$TimingPath=$ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($TimingPath)
if($TimingPath.StartsWith($src.FullName+'\',[StringComparison]::OrdinalIgnoreCase)){
    throw 'Place the timing report outside the source copy.'
}
if($ReadyPath){
    $ReadyPath=$ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($ReadyPath)
    if([IO.Path]::GetDirectoryName($ReadyPath) -ne $work.FullName -or
       [IO.Path]::GetFileName($ReadyPath).IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0 -or
       $ReadyPath -eq $TimingPath -or (Test-Path -LiteralPath $ReadyPath)){
        throw 'ReadyPath must be a new file directly under the review work directory.'
    }
}
$timingFile=[IO.File]::Open($TimingPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
function Start-DexGraftStep([string]$Name,[string]$Tool,[string[]]$Arguments){
    $info=[Diagnostics.ProcessStartInfo]::new($Tool)
    $info.UseShellExecute=$false
    $info.CreateNoWindow=$true
    $info.WorkingDirectory=(Get-Location).ProviderPath
    $info.RedirectStandardOutput=$true
    $info.RedirectStandardError=$true
    $info.StandardOutputEncoding=$info.StandardErrorEncoding=[Text.Encoding]::UTF8
    foreach($arg in $Arguments){$info.ArgumentList.Add($arg)}
    foreach($key in @($info.Environment.Keys)){
        if($key -match 'TOKEN|SECRET|KEY|PASSWORD'){[void]$info.Environment.Remove($key)}
    }
    $info.Environment['CODEX_HOME']=(New-Item -ItemType Directory -Path (Join-Path $run "home-$Name")).FullName
    if($Serial){$info.Environment['DEXGRAFT_SERIAL']='1'}
    $step=[ordered]@{name=$Name;startMs=$clock.ElapsedMilliseconds;passed=$false}
    if($plan -and $Name -eq 'native-lab' -and !$parallelLabs){$step.nativeIds=@($plan.native)}
    $steps.Add($step)
    Write-Information "START $Name" -InformationAction Continue
    $process=[Diagnostics.Process]::Start($info)
    $job=@{process=$process;step=$step;stdout=$process.StandardOutput.ReadToEndAsync();stderr=$process.StandardError.ReadToEndAsync()}
    $pending.Add($job)
    return $job
}
function Wait-DexGraftStep($Job){
    $process=$Job.process
    try {
        $process.WaitForExit()
        # Use the child's own exit time, not the moment the parent joined it.
        $Job.step.durationMs=[long]($process.ExitTime.ToUniversalTime()-$process.StartTime.ToUniversalTime()).TotalMilliseconds
        $out=$Job.stdout.GetAwaiter().GetResult()
        $err=$Job.stderr.GetAwaiter().GetResult()
        if($out){Write-Output $out.TrimEnd()}
        if($err){Write-Output $err.TrimEnd()}
        $Job.step.exitCode=$process.ExitCode
        if($process.ExitCode){throw "Stopped at $($Job.step.name) with status $($process.ExitCode)"}
        if($plan -and $Job.step.name -eq 'online'){
            $Job.step.onlineIds=@(foreach($id in $plan.online){
                $version=$versions[$id].Substring(1)
                foreach($form in 'setup','portable'){
                    if(!$out.Contains("PASS $form pinned $version to $product ")){throw "Missing $form upgrade from $id"}
                }
                $id
            })
            foreach($form in 'setup','portable'){
                if(!$out.Contains("PASS $form mixed 1.10.0 shell with 1.12.1 to ")){throw "Missing mixed $form upgrade"}
            }
        }
        if($plan -and $Job.step.name -eq 'notices'){
            $Job.step.verifiers=@(foreach($id in $versions.Keys){
                if(!$out.Contains("PASS pinned $($versions[$id]) verifier ")){throw "Missing verifier $id"}
                $id
            })
        }
        if($Job.step.Contains('nativeIds')){
            foreach($id in $Job.step.nativeIds){
                $line=switch($id){
                    'r1' {'PASS R1 full switch in both directions'}
                    'preview' {'PASS previous 0.15.0.3 preserved'}
                    'preview4' {'PASS previous 0.15.0.4 preserved'}
                    'preview5' {'PASS previous 0.15.0.5 preserved'}
                    default {"PASS $id full upgrade and downgrade,"}
                }
                if(!$out.Contains($line)){throw "Missing native result for $id"}
            }
        }
        $Job.step.passed=$true
        Write-Output "PASS $($Job.step.name) in $($Job.step.durationMs)ms"
    } finally {
        [void]$pending.Remove($Job)
        $process.Dispose()
    }
}
function Invoke-DexGraftStep([string]$Name,[string]$Tool,[string[]]$Arguments){
    # Surface any completed background failure before scheduling more work.
    foreach($job in $pending.ToArray()){
        if(!$job.process.HasExited){continue}
        Wait-DexGraftStep $job
    }
    Wait-DexGraftStep (Start-DexGraftStep $Name $Tool $Arguments)
}
function Read-DexGraftSource {
    $body=& $node 'scripts/source-check.mjs'
    if($LASTEXITCODE){throw 'Source preflight failed.'}
    return ($body | ConvertFrom-Json -AsHashtable -Depth 6)
}
try {
    # No signing credentials should reach the local test plan.
    if($env:DEXGRAFT_SIGNING_KEY){throw 'Run offline review without production signing credentials.'}
    . "$PSScriptRoot\review-history.ps1"
    $plan=$null
    if($RequireFullHistory){
        $policyArgs=@('scripts/review-policy.mjs')
        if($parallelLabs -and [Environment]::ProcessorCount -ge 12 -and $env:DEXGRAFT_NATIVE_LANES -ne '3'){
            $policyArgs+='--four-lanes'
        }
        $planJson=& $node @policyArgs
        if($LASTEXITCODE){throw 'Invalid release history plan'}
        $plan=$planJson | ConvertFrom-Json -AsHashtable
        $versions=[ordered]@{}
        foreach($row in (Get-Content scripts/review-history.json -Raw | ConvertFrom-Json)){$versions[$row.id]=$row.version}
        Write-Output "History $($plan.mode): $($plan.native.Count) native, $($plan.online.Count) online, $($plan.required.Count) archives"
    }
    $history=Resolve-DexGraftHistory -Supplied $PSBoundParameters -Directory $HistoryDirectory -OutputDirectory $run -RequireFull:$RequireFullHistory -Plan $plan
    $report.history=@{present=$history.present;missing=$history.missing}
    if($plan){$report.history.plan=$plan}
    $metadata=& $node 'scripts/initialize.mjs' --versions
    if($LASTEXITCODE){throw 'Build version check failed.'}
    $product=($metadata | ConvertFrom-Json).product
    $notes=Join-Path $src.FullName "docs/release-v$product.md"
    if((Test-Path -LiteralPath $notes) -and [IO.File]::ReadAllText($notes).Length -gt 4096){throw 'Release notes exceed 4096 characters.'}
    $portable="DexGraft-$product-Portable-x64.zip"
    $setup="DexGraft-$product-Setup-x64.exe"
    $pwsh=Join-Path $PSHOME 'pwsh.exe'
    $inventory=Read-DexGraftSource
    Write-Output "PASS source inventory, $($inventory.files) files, SHA256 $($inventory.sha256)"
    Write-Output "PowerShell $($PSVersionTable.PSVersion) · Roslyn $([Microsoft.CodeAnalysis.CSharp.CSharpCompilation].Assembly.GetName().Version) · Node 24.19.0"
    $report.sourceSha256=$inventory.sha256
    $steps.Add(@{name='preflight';startMs=0;durationMs=$clock.ElapsedMilliseconds;passed=$true})

    # All jobs read the same clean export. Native labs create separate random
    # siblings in work/. No consumer runs until its own input has been built.
    $full=Start-DexGraftStep 'full' $node @('tests/run.mjs','full')
    if($Serial){Wait-DexGraftStep $full}
    foreach($target in $first,$second){
        $build=@('-NoProfile','-File','scripts/build.ps1','-Destination',$target)
        if($IconDirectory){$IconDirectory=(Resolve-Path -LiteralPath $IconDirectory).Path;$build+=@('-IconDirectory',$IconDirectory)}
        Invoke-DexGraftStep (Split-Path $target -Leaf) $pwsh $build
    }
    $checks=foreach($file in $portable,$setup,'portable\Launcher.exe','portable\Maintenance.exe','icons\DexGraft.ico','icons\DexGraft.icns'){
        $hash=(Get-FileHash -LiteralPath (Join-Path $first $file)).Hash
        if($hash -ne (Get-FileHash -LiteralPath (Join-Path $second $file)).Hash){throw "Non-reproducible build of $file"}
        $hash.ToLowerInvariant()+'  '+$file.Replace('\','/')
    }
    Write-Output 'PASS duplicate builds match byte for byte'
    Invoke-DexGraftStep 'delivery' $node @('tests/verify-delivery.mjs',$first)
    $nativeBase=@('-NoProfile','-File','tests/native-lab.ps1',(Join-Path $first $portable))
    $onlineArgs=@('tests/verify-online.mjs',$first)
    if($plan){$onlineArgs+='--pinned-plan'}
    $onlineArgs+=$history.online
    if($parallelLabs){
        # Each process owns its installation, mock registry, mutex and profile.
        # Preserve the R1/preview and mixed-launcher families, and repeat the
        # switch at each boundary so adjacent transitions still run together.
        $rows=@(Get-Content scripts/review-history.json -Raw | ConvertFrom-Json | Where-Object { $_.id -cin $plan.native })
        $part=0
        foreach($lane in $plan.lanes){
            $name=if($part){"native-lab-$part"}else{'native-lab'}
            $params=foreach($id in $lane){
                $i=[array]::IndexOf($rows.id,$id)
                if($i -lt 0 -or $history.native[2*$i] -cne ('-'+$rows[$i].parameter)){throw 'Invalid native partition'}
                $history.native[2*$i]
                $history.native[2*$i+1]
            }
            $lab=Start-DexGraftStep $name $pwsh ($nativeBase+$params)
            $lab.step.nativeIds=@($lane)
            $part++
        }
    }elseif(!$Serial){[void](Start-DexGraftStep 'native-lab' $pwsh ($nativeBase+$history.native))}
    $earlyOnline=!$Serial -and $env:DEXGRAFT_BASELINE -ne '1'
    if($earlyOnline){[void](Start-DexGraftStep 'online' $node $onlineArgs)}
    Invoke-DexGraftStep 'language' $pwsh @('-NoProfile','-File','tests/native-language.ps1')
    Invoke-DexGraftStep 'process' $pwsh @('-NoProfile','-File','tests/native-process.ps1')
    # These checks only need the verified build and the pinned history.
    # Keep the serialized diagnostic path intact. Drain completed failures
    # before issuing a merge marker and require both results for publication.
    $earlyExtras=$ReadyPath -and !$Serial -and $env:DEXGRAFT_BASELINE -ne '1'
    if($earlyExtras){
        [void](Start-DexGraftStep 'worker' $node @('tests/worker-lab.mjs'))
        [void](Start-DexGraftStep 'notices' $node (@('tests/verify-release-notices.mjs',$signed)+$history.notices))
    }
    if($ReadyPath){
        # Optional early handoff for main only. This marker is not a release
        # approval. Check the exact exported inputs again after the merge gates.
        if($pending.Contains($full)){Wait-DexGraftStep $full}
        foreach($job in $pending.ToArray()){
            if($job.process.HasExited){Wait-DexGraftStep $job}
        }
        if((Read-DexGraftSource).sha256 -cne $inventory.sha256){throw 'Source changed before merge handoff.'}
        $marker=[Text.Encoding]::UTF8.GetBytes((@{sourceSha256=$inventory.sha256} | ConvertTo-Json -Compress))
        $ready=[IO.File]::Open($ReadyPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
        try {$ready.Write($marker,0,$marker.Length)} finally {$ready.Dispose()}
        Write-Output 'PASS local merge checks. Additional release checks are still required.'
    }
    if(!$earlyOnline){Invoke-DexGraftStep 'online' $node $onlineArgs}
    if(!$earlyExtras){Invoke-DexGraftStep 'worker' $node @('tests/worker-lab.mjs')}
    if($Serial){Invoke-DexGraftStep 'native-lab' $pwsh ($nativeBase+$history.native)}
    if(!$earlyExtras){Invoke-DexGraftStep 'notices' $node (@('tests/verify-release-notices.mjs',$signed)+$history.notices)}
    foreach($job in $pending.ToArray()){Wait-DexGraftStep $job}
    # Re-scan the original, archive only verified inputs and rebuild the
    # actual source ZIP with the same offline tools. Do not copy test keys.
    if((Read-DexGraftSource).sha256 -cne $inventory.sha256){throw 'Source changed during review.'}
    $sourceZip=Join-Path $run "DexGraft-$product-Source.zip"
    $rebuild=Join-Path $run 'rebuild'
    $restore=Join-Path $work.FullName ('source-'+[guid]::NewGuid().ToString('N').Substring(0,10))
    . "$PSScriptRoot\native-build.ps1"
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    New-DexGraftArchive -Directory $src.FullName -Destination $sourceZip
    Invoke-DexGraftStep 'source-zip' $node @('scripts/publish.mjs','verify-source',$sourceZip)
    $zip=[IO.Compression.ZipFile]::OpenRead($sourceZip)
    try{
        if($zip.Entries.Count -ne $inventory.files){throw 'Source archive count mismatch.'}
        $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
        foreach($entry in $zip.Entries){
            $key=$entry.FullName
            if(!$seen.Add($key) -or !$inventory.hashes.Contains($key) -or $entry.Length -gt 4MB){throw 'Unexpected source archive entry.'}
            $inputFile=$entry.Open()
            try{$actual=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($inputFile))}
            finally{$inputFile.Dispose()}
            if($actual -ne $inventory.hashes[$key]){throw 'Source archive digest mismatch.'}
        }
    }finally{$zip.Dispose()}
    if(Test-Path -LiteralPath $restore){throw 'Choose a new source directory.'}
    [IO.Compression.ZipFile]::ExtractToDirectory($sourceZip,$restore)
    Push-Location -LiteralPath $restore
    try {
        if((Read-DexGraftSource).sha256 -cne $inventory.sha256){throw 'Extracted source mismatch.'}
        Write-Output "PASS delivered source ZIP round-trip, $($inventory.files) files"
        $args3=@('-NoProfile','-File','scripts/build.ps1','-Destination',$rebuild)
        if($IconDirectory){$args3+=@('-IconDirectory',$IconDirectory)}
        Invoke-DexGraftStep 'rebuild' $pwsh $args3
        Invoke-DexGraftStep 'rebuild-delivery' $node @('tests/verify-delivery.mjs',$rebuild)
        if((Read-DexGraftSource).sha256 -cne $inventory.sha256){throw 'Extracted files changed during rebuild.'}
    }finally{Pop-Location}
    foreach($line in $checks){
        $name=$line.Substring(66)
        if((Get-FileHash -LiteralPath (Join-Path $rebuild $name)).Hash -ne $line.Substring(0,64)){throw "Rebuild mismatch in $name"}
    }
    $baseTree=Join-Path $first 'portable'
    $tree=Get-ChildItem -LiteralPath $baseTree -Recurse -File -Force
    foreach($folder in $second,$rebuild){
        $other=Join-Path $folder 'portable'
        if(@(Get-ChildItem -LiteralPath $other -Recurse -File -Force).Count -ne $tree.Count){throw 'Portable file count mismatch.'}
        foreach($item in $tree){
            $peer=Join-Path $other ([IO.Path]::GetRelativePath($baseTree,$item.FullName))
            if((Get-FileHash -LiteralPath $peer).Hash -ne (Get-FileHash -LiteralPath $item.FullName).Hash){throw 'Portable content mismatch.'}
        }
    }
    Write-Output "PASS independent source rebuild, six matching artifacts and $($tree.Count) matching portable files"
    $checks+=(Get-FileHash -LiteralPath $sourceZip).Hash.ToLowerInvariant()+'  '+[IO.Path]::GetFileName($sourceZip)
    $internals=Join-Path $run 'artifacts'
    [void](New-Item -ItemType Directory -Path $internals)
    $manifest=foreach($original in (Join-Path $first $setup),(Join-Path $first $portable),$sourceZip){
        $leaf=[IO.Path]::GetFileName($original)
        $dest=Join-Path $internals $leaf
        [IO.File]::Copy($original,$dest,$false)
        $digest=(Get-FileHash -LiteralPath $dest).Hash.ToLowerInvariant()
        if($digest -ne (Get-FileHash -LiteralPath $original).Hash){throw 'Internal artifact mismatch.'}
        "$digest  $leaf"
    }
    [IO.File]::WriteAllLines((Join-Path $internals 'SHA256SUMS.txt'),[string[]]$manifest)
    Write-Output "PASS release review bundle. No test signing materials. Required history complete = $($history.missing.Count -eq 0)"
    [IO.File]::WriteAllLines((Join-Path $run 'SHA256SUMS.txt'),[string[]]$checks)
    Write-Output "PASS local review. R1 exercised = $($history.present -contains 'r1'). Products under $internals"
    $report.passed=$true
} finally {
    # Let already-started fixtures clean up even if a sibling fails. Never
    # write an approval or start a rebuild after any failed child.
    foreach($job in $pending.ToArray()){
        try {Wait-DexGraftStep $job} catch {Write-Warning $_.Exception.Message}
    }
    $report.durationMs=$clock.ElapsedMilliseconds
    try {
        $bytes=[Text.Encoding]::UTF8.GetBytes(($report | ConvertTo-Json -Depth 6))
        $timingFile.Write($bytes,0,$bytes.Length)
    } finally {$timingFile.Dispose()}
    Write-Output "Review timings: $TimingPath"
}
