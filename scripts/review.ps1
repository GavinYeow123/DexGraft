#requires -Version 7.4
# Local Windows review only. No login, release publishing or production keys.
param([string]$R1Zip,[string]$IconDirectory,[string]$PreviousZip,[string]$Previous4Zip,[string]$Previous5Zip,[string]$Previous6Zip,[string]$Previous7Zip,[string]$Previous8Zip,[string]$Previous9Zip,[string]$Previous11Zip,[string]$Previous12Zip)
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
if($R1Zip){
    $R1Zip=(Resolve-Path -LiteralPath $R1Zip).Path
    if((Get-FileHash -LiteralPath $R1Zip).Hash -ne '99c4c319ec9497848eb4b8b218878f838219da9503f8e48a876b20da608c7dd7'){
        throw 'Expected the original R1 portable ZIP.'
    }
}
if($PreviousZip){
    $PreviousZip=(Resolve-Path -LiteralPath $PreviousZip).Path
    if((Get-FileHash -LiteralPath $PreviousZip).Hash -ne '0a93462f85ab16be1a2e9f6e1b1faefc1ebb239bc88d63007faa49f97ef01aa0'){
        throw 'Expected the previous 0.15.0.3 portable ZIP.'
    }
}
if($Previous4Zip){
    $Previous4Zip=(Resolve-Path -LiteralPath $Previous4Zip).Path
    if((Get-FileHash -LiteralPath $Previous4Zip).Hash -ne '1b4a371be5ca7bff6494abfaef8a3bd50b8066a464e1c8572a5ba0466fa6b197'){
        throw 'Expected the previous 0.15.0.4 portable ZIP.'
    }
}
if($Previous5Zip){
    $Previous5Zip=(Resolve-Path -LiteralPath $Previous5Zip).Path
    if((Get-FileHash -LiteralPath $Previous5Zip).Hash -ne '41d54ae250e934780a2867ab30042f41801447b95b5bc1950e8c0eefc1c37345'){
        throw 'Expected the previous 0.15.0.5 portable ZIP.'
    }
}
if($Previous6Zip){
    $Previous6Zip=(Resolve-Path -LiteralPath $Previous6Zip).Path
    if((Get-FileHash -LiteralPath $Previous6Zip).Hash -ne '232ffbf37c679034d57bbb710401ee719d82e6123f2d141a76c0437e5a9dec8a'){
        throw 'Expected the original v1.0.0-beta portable ZIP.'
    }
}
if($Previous7Zip){
    $Previous7Zip=(Resolve-Path -LiteralPath $Previous7Zip).Path
    if((Get-FileHash -LiteralPath $Previous7Zip).Hash -ne '22b502b155aa05bd466950596a76cdc8fd5b93d4dc4627df6c77ca3c3bf25a2d'){
        throw 'Expected the original v1.0.0-beta.1 portable ZIP.'
    }
}
if($Previous8Zip){
    $Previous8Zip=(Resolve-Path -LiteralPath $Previous8Zip).Path
    if((Get-FileHash -LiteralPath $Previous8Zip).Hash -ne '6e31fd7ab942050ea6fed7acbe84b7d47c66005d3215829a0268b27dc73ad8aa'){
        throw 'Expected the original v1.0.0-beta.2 portable ZIP.'
    }
}
if($Previous9Zip){
    $Previous9Zip=(Resolve-Path -LiteralPath $Previous9Zip).Path
    if((Get-FileHash -LiteralPath $Previous9Zip).Hash -ne 'f3f755a6c6c7fe9f479fcf0c3682d6a9a040120d87f83f3d9166ac92971b3cff'){
        throw 'Expected the original v1.0.0-beta.3 portable ZIP.'
    }
}
if($Previous11Zip){
    $Previous11Zip=(Resolve-Path -LiteralPath $Previous11Zip).Path
    if((Get-FileHash -LiteralPath $Previous11Zip).Hash -ne '9ea5a0dac0cab97add21121ed76103228acefc1832f5936757e4f347c98a429b'){
        throw 'Expected the original v1.0.0-beta.5 portable ZIP.'
    }
}
if($Previous12Zip){
    $Previous12Zip=(Resolve-Path -LiteralPath $Previous12Zip).Path
    if((Get-FileHash -LiteralPath $Previous12Zip).Hash -ne 'ec518c3a0ba5d7b3e5c0a096ec40bdf1cacb3826bb7566f845a8a44be083d9a6'){
        throw 'Expected the original v1.0.0 portable ZIP.'
    }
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
$metadata=& $node 'scripts/initialize.mjs' --versions
if($LASTEXITCODE){throw 'Build version check failed.'}
$product=($metadata | ConvertFrom-Json).product
$portable="DexGraft-$product-Portable-x64.zip"
$setup="DexGraft-$product-Setup-x64.exe"
$pwsh=Join-Path $PSHOME 'pwsh.exe'
function Invoke-DexGraftStep([string]$Tool,[string[]]$Arguments){
    & $Tool @Arguments
    if($LASTEXITCODE){throw "Stopped at $($Arguments -join ' ') with status $LASTEXITCODE"}
}
function Read-DexGraftSource {
    $body=& $node 'scripts/source-check.mjs'
    if($LASTEXITCODE){throw 'Source preflight failed.'}
    return ($body | ConvertFrom-Json -AsHashtable -Depth 6)
}
$inventory=Read-DexGraftSource
Write-Output "PASS source inventory, $($inventory.files) files, SHA256 $($inventory.sha256)"
Write-Output "PowerShell $($PSVersionTable.PSVersion) · Roslyn $([Microsoft.CodeAnalysis.CSharp.CSharpCompilation].Assembly.GetName().Version) · Node 24.19.0"
Invoke-DexGraftStep $node @('tests/run.mjs','full')
foreach($target in $first,$second){
    $build=@('-NoProfile','-File','scripts/build.ps1','-Destination',$target)
    if($IconDirectory){$IconDirectory=(Resolve-Path -LiteralPath $IconDirectory).Path;$build+=@('-IconDirectory',$IconDirectory)}
    Invoke-DexGraftStep $pwsh $build
}
$checks=foreach($file in $portable,$setup,'portable\Launcher.exe','portable\Maintenance.exe','icons\DexGraft.ico','icons\DexGraft.icns'){
    $hash=(Get-FileHash -LiteralPath (Join-Path $first $file)).Hash
    if($hash -ne (Get-FileHash -LiteralPath (Join-Path $second $file)).Hash){throw "Non-reproducible build of $file"}
    $hash.ToLowerInvariant()+'  '+$file.Replace('\','/')
}
Write-Output 'PASS duplicate builds match byte for byte'
Invoke-DexGraftStep $node @('tests/verify-delivery.mjs',$first)
$online=@('tests/verify-online.mjs',$first)
if($Previous11Zip){$online+=$Previous11Zip}
elseif($Previous12Zip){$online+='-'}
if($Previous12Zip){$online+=$Previous12Zip}
Invoke-DexGraftStep $node $online
Invoke-DexGraftStep $pwsh @('-NoProfile','-File','tests/native-language.ps1')
Invoke-DexGraftStep $pwsh @('-NoProfile','-File','tests/native-process.ps1')
Invoke-DexGraftStep $node @('tests/worker-lab.mjs')
$arguments=@('-NoProfile','-File','tests/native-lab.ps1',(Join-Path $first $portable))
if($R1Zip){$arguments+=@('-R1Zip',$R1Zip)}
else {Write-Warning 'No original R1 ZIP provided. Upgrade and downgrade coverage is incomplete.'}
if($PreviousZip){$arguments+=@('-PreviousZip',$PreviousZip)}
else {Write-Warning 'No previous preview ZIP. Archive-specific rejection is not tested.'}
if($Previous4Zip){$arguments+=@('-Previous4Zip',$Previous4Zip)}
else {Write-Warning 'No 0.15.0.4 ZIP. Archive-specific rejection is not tested.'}
if($Previous5Zip){$arguments+=@('-Previous5Zip',$Previous5Zip)}
else {Write-Warning 'No 0.15.0.5 ZIP. Archive-specific rejection is not tested.'}
if($Previous6Zip){$arguments+=@('-Previous6Zip',$Previous6Zip)}
else {Write-Warning 'No v1.0.0-beta ZIP. Public beta upgrade and downgrade coverage is incomplete.'}
if($Previous7Zip){$arguments+=@('-Previous7Zip',$Previous7Zip)}
else {Write-Warning 'No v1.0.0-beta.1 ZIP. Public beta.1 upgrade and downgrade coverage is incomplete.'}
if($Previous8Zip){$arguments+=@('-Previous8Zip',$Previous8Zip)}
else {Write-Warning 'No v1.0.0-beta.2 ZIP. Public beta.2 upgrade and downgrade coverage is incomplete.'}
if($Previous9Zip){$arguments+=@('-Previous9Zip',$Previous9Zip)}
else {Write-Warning 'No v1.0.0-beta.3 ZIP. Public beta.3 upgrade and downgrade coverage is incomplete.'}
if($Previous11Zip){$arguments+=@('-Previous11Zip',$Previous11Zip)}
else {Write-Warning 'No v1.0.0-beta.5 ZIP. Public beta.5 upgrade and downgrade coverage is incomplete.'}
if($Previous12Zip){$arguments+=@('-Previous12Zip',$Previous12Zip)}
else {Write-Warning 'No v1.0.0 ZIP. Public stable upgrade and downgrade coverage is incomplete.'}
Invoke-DexGraftStep $pwsh $arguments
$notices=@('tests/verify-release-notices.mjs',$signed)
# Keep the same argument order as the offline verifier. Only these pinned
# archives may supply a historical module.
$archives=[ordered]@{
    r1=$R1Zip; preview=$PreviousZip; preview4=$Previous4Zip; preview5=$Previous5Zip
    beta=$Previous6Zip; beta1=$Previous7Zip; beta2=$Previous8Zip; beta3=$Previous9Zip; beta5=$Previous11Zip; stable100=$Previous12Zip
}
foreach($pair in $archives.GetEnumerator()){
    if(!$pair.Value){continue}
    $name=$pair.Key
    $verifier=Join-Path $run "$name-verifier.mjs"
    $old=[IO.Compression.ZipFile]::OpenRead($pair.Value)
    try {
        $entry=$old.GetEntry('versions/0.15.0/src/update-package.mjs')
        if(!$entry -or $entry.Length -gt 32768){throw "Unexpected $name verifier."}
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$verifier,$false)
    } finally {$old.Dispose()}
    $notices+=@("--$name-verifier",$verifier)
}
Invoke-DexGraftStep $node $notices
# Re-scan the original, archive only verified inputs and rebuild the
# actual source ZIP with the same offline tools. Do not copy test keys.
if((Read-DexGraftSource).sha256 -cne $inventory.sha256){throw 'Source changed during review.'}
$sourceZip=Join-Path $run "DexGraft-$product-Source.zip"
$rebuild=Join-Path $run 'rebuild'
$restore=Join-Path $work.FullName ('source-'+[guid]::NewGuid().ToString('N').Substring(0,10))
. "$PSScriptRoot\native-build.ps1"
Add-Type -AssemblyName System.IO.Compression.FileSystem
New-DexGraftArchive -Directory $src.FullName -Destination $sourceZip
Invoke-DexGraftStep $node @('scripts/publish.mjs','verify-source',$sourceZip)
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
    Invoke-DexGraftStep $pwsh $args3
    Invoke-DexGraftStep $node @('tests/verify-delivery.mjs',$rebuild)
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
Write-Output "PASS release review bundle. No test signing materials. Full historical coverage = $([bool]($R1Zip -and $PreviousZip -and $Previous4Zip -and $Previous5Zip -and $Previous6Zip -and $Previous7Zip -and $Previous8Zip -and $Previous9Zip -and $Previous11Zip -and $Previous12Zip))"
[IO.File]::WriteAllLines((Join-Path $run 'SHA256SUMS.txt'),[string[]]$checks)
Write-Output "PASS local review. R1 exercised = $([bool]$R1Zip). Products under $internals"
