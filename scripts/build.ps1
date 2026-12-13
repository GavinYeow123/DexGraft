param([Parameter(Mandatory=$true)][string]$Destination,[string]$NodePath="$env:ProgramFiles\nodejs\node.exe",
      [string]$IconDirectory)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$target=[IO.Path]::GetFullPath($Destination)
if(Test-Path -LiteralPath $target){throw 'Choose a new, empty destination.'}
$node=(Resolve-Path -LiteralPath $NodePath).Path
function Get-PtDigest([string]$p) {
  $f=[IO.File]::OpenRead($p);$a=[Security.Cryptography.SHA256]::Create()
  try {return [BitConverter]::ToString($a.ComputeHash($f)).Replace('-','').ToLowerInvariant()}finally{$f.Dispose();$a.Dispose()}
}
if ((Get-PtDigest $node) -ne '3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237'){throw 'Use approved Windows x64 Node 24.19.0 (verify the runtime and license before updating).'}
$env:NODE_OPTIONS='';$env:NODE_PATH='';$env:NODE_USE_ENV_PROXY='0'
$version=(& $node --input-type=module -e "import {pathToFileURL} from 'node:url'; console.log((await import(pathToFileURL(process.argv[1]))).VERSION)" "$root\src\settings.mjs")
if ($version -notmatch '^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)(?:\.\d+)?)?$'){throw 'Invalid adapter version'}
$pkg=Join-Path $target 'portable';$v=Join-Path $pkg "versions\$version"
foreach($p in @("$pkg\bootstrap","$pkg\runtime","$pkg\licenses","$v\src")){[void][IO.Directory]::CreateDirectory($p)}
& $node "$root\scripts\distribution-docs.mjs" $pkg
if($LASTEXITCODE){throw 'Distribution documents are missing or invalid.'}
Copy-Item -LiteralPath $node -Destination "$pkg\runtime\node.exe"
Copy-Item -LiteralPath "$root\bootstrap\controller.mjs","$root\src\version-store.mjs" -Destination "$pkg\bootstrap"
Copy-Item -LiteralPath "$root\native\START-HERE.txt" -Destination $pkg
Get-ChildItem -LiteralPath "$root\src" -File | Where-Object Name -Match '^[a-zA-Z0-9_-]+\.(mjs|ps1|js|css|cmd)$' | Copy-Item -Destination "$v\src"
& $node "$root\scripts\initialize.mjs" $pkg
if($LASTEXITCODE){throw 'Manifest generation failed.'}
. "$PSScriptRoot\native-build.ps1"
Add-Type -AssemblyName System.IO.Compression.FileSystem
# Use the master from this checkout by default. An explicit prebuilt pair
# also goes through the same offline size, transparency and mark checks.
$icons=Join-Path $target 'icons'
if($IconDirectory){
  $supplied=(Resolve-Path -LiteralPath $IconDirectory).Path
  [void][IO.Directory]::CreateDirectory($icons)
  foreach($name in 'DexGraft.ico','DexGraft.icns'){
    $asset=Get-Item -LiteralPath (Join-Path $supplied $name)
    if($asset.PSIsContainer -or ($asset.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $asset.Length -gt 16MB){throw 'Invalid icon asset.'}
    [IO.File]::Copy($asset.FullName,(Join-Path $icons $name),$false)
  }
}else{
  & $node "$root\scripts\build-icons.mjs" $icons
  if($LASTEXITCODE){throw 'Icon build failed.'}
}
& "$root\tests\verify-icons.ps1" -Directory $icons
[IO.File]::Copy("$icons\DexGraft.ico","$target\icon.ico",$false)
function Invoke-PtCompiler([string]$outPath,[string]$archive) {
  $nh=Get-PtDigest "$pkg\runtime\node.exe"
  $ch=Get-PtDigest "$pkg\bootstrap\controller.mjs"
  $sh=Get-PtDigest "$pkg\bootstrap\version-store.mjs"
  $bh='';$mh=''
  if ($archive) {
    $bh=Get-PtDigest $archive;$mh=Get-PtDigest "$pkg\Maintenance.exe"
  }
  $code='namespace Powertools { static class Build { public const string NodeHash="'+$nh+'",ControllerHash="'+$ch+'",StoreHash="'+$sh+'",BundleHash="'+$bh+'",MaintenanceHash="'+$mh+'"; } }'
  [IO.File]::WriteAllText("$target\Build.cs",$code)
  $sources=@("$target\Build.cs","$root\native\Program.cs","$root\native\Install.cs","$root\native\Center.cs","$root\native\Switch.cs","$root\native\Recovery.cs","$root\native\Language.cs")
  New-DexGraftNative -OutputPath $outPath -Sources $sources -Icon "$target\icon.ico" -Manifest "$root\native\desktop.manifest" -Bundle $archive -Links "$root\src\shortcuts.ps1"
}
Invoke-PtCompiler "$pkg\Launcher.exe" ''
Copy-Item -LiteralPath "$pkg\Launcher.exe" -Destination "$pkg\Maintenance.exe"
$file=Join-Path $target "DexGraft-1.0.0-beta.3-Portable-x64.zip"
New-DexGraftArchive -Directory $pkg -Destination $file
Invoke-PtCompiler "$target\DexGraft-1.0.0-beta.3-Setup-x64.exe" $file
Write-Output "DexGraft v1.0.0-beta.3 (adapter $version) built under $target. Use the original installer for R1 repairs."

