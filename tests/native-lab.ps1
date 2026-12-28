# Usage: pwsh -NoProfile -File tests/native-lab.ps1 <path-to-portable.zip>
# Add -R1Zip <original-R1-portable.zip> for the pinned full switch and recovery scenarios.
# Exercise both directions with the original public betas and stable releases through v1.12.1.
param([Parameter(Mandatory=$true)][string]$Zip,[string]$R1Zip,[string]$PreviousZip,[string]$Previous4Zip,[string]$Previous5Zip,[string]$Previous6Zip,[string]$Previous7Zip,[string]$Previous8Zip,[string]$Previous9Zip,[string]$Previous11Zip,[string]$Previous12Zip,[string]$Previous13Zip,[string]$Previous14Zip,[string]$Previous15Zip,[string]$Previous16Zip,[string]$Previous17Zip,[string]$Previous18Zip,[string]$Previous19Zip,[string]$Previous20Zip,[string]$Previous21Zip,[string]$Stable153Zip,[string]$Stable154Zip,[string]$Stable155Zip,[string]$Stable160Zip,[string]$Stable161Zip,[string]$Stable162Zip,[string]$Stable170Zip,[string]$Stable171Zip,[string]$Stable172Zip,[string]$Stable173Zip,[string]$Stable174Zip,[string]$Stable175Zip,[string]$Stable180Zip,[string]$Stable181Zip,[string]$Stable190Zip,[string]$Stable1100Zip,[string]$Stable1110Zip,[string]$Stable1120Zip,[string]$Stable1121Zip)
$ErrorActionPreference='Stop'
$source=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\native\Install.cs'))
$work=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\'))
if ([IO.Path]::GetFileName($work.TrimEnd('\')) -ne 'work') {throw 'Run from an isolated work/<source>/tests directory'}
# Keep room for the removal nonce and full backup hashes in the Win32 fixture.
$lab=Join-Path $work ('NativeLab-'+[guid]::NewGuid().ToString('N').Substring(0,12))
for ($d=[IO.DirectoryInfo]::new($work);$null -ne $d;$d=$d.Parent) {
    if ($d.Attributes -band [IO.FileAttributes]::ReparsePoint) {throw 'Unexpected link'}
}
$bundle=(Resolve-Path -LiteralPath $Zip).Path
if ([IO.Path]::GetExtension($bundle) -ne '.zip') {throw 'Portable ZIP required'}
$hash=(Get-FileHash -LiteralPath $bundle -Algorithm SHA256).Hash.ToLowerInvariant()
$labdir=New-Item -ItemType Directory -Path $lab
$target=Join-Path $lab 'App'
foreach ($folder in @('Desktop','Programs','TaskBar','Startup','Temp')) {
    [void](New-Item -ItemType Directory -Path (Join-Path $lab $folder))
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=[IO.Compression.ZipFile]::OpenRead($bundle)
try {
    $stream=$archive.GetEntry('Maintenance.exe').Open()
    try { $maintenanceHash=(Get-FileHash -InputStream $stream -Algorithm SHA256).Hash.ToLowerInvariant() }
    finally { $stream.Dispose() }
} finally { $archive.Dispose() }
if ($R1Zip) {
    $original=(Resolve-Path -LiteralPath $R1Zip).Path
    if ((Get-FileHash -LiteralPath $original).Hash.ToLowerInvariant() -ne '99c4c319ec9497848eb4b8b218878f838219da9503f8e48a876b20da608c7dd7') {throw 'Use the original Windows x64 R1 portable archive.'}
    Copy-Item -LiteralPath $original -Destination (Join-Path $lab 'R1.zip')
}
if ($Previous6Zip) {
    $betaHash='232ffbf37c679034d57bbb710401ee719d82e6123f2d141a76c0437e5a9dec8a'
    if ((Get-FileHash -LiteralPath $Previous6Zip).Hash -ne $betaHash -or $hash -eq $betaHash) {throw 'Expected distinct v1.0.0-beta and current archives.'}
    Copy-Item -LiteralPath $Previous6Zip -Destination (Join-Path $lab 'Beta.zip')
}
if ($Previous7Zip) {
    $beta1Hash='22b502b155aa05bd466950596a76cdc8fd5b93d4dc4627df6c77ca3c3bf25a2d'
    if ((Get-FileHash -LiteralPath $Previous7Zip).Hash -ne $beta1Hash -or $hash -eq $beta1Hash) {throw 'Expected distinct v1.0.0-beta.1 and current archives.'}
    Copy-Item -LiteralPath $Previous7Zip -Destination (Join-Path $lab 'Beta1.zip')
}
if ($Previous8Zip) {
    $beta2Hash='6e31fd7ab942050ea6fed7acbe84b7d47c66005d3215829a0268b27dc73ad8aa'
    if ((Get-FileHash -LiteralPath $Previous8Zip).Hash -ne $beta2Hash -or $hash -eq $beta2Hash) {throw 'Expected distinct v1.0.0-beta.2 and current archives.'}
    Copy-Item -LiteralPath $Previous8Zip -Destination (Join-Path $lab 'Beta2.zip')
}
if ($Previous9Zip) {
    $beta3Hash='f3f755a6c6c7fe9f479fcf0c3682d6a9a040120d87f83f3d9166ac92971b3cff'
    if ((Get-FileHash -LiteralPath $Previous9Zip).Hash -ne $beta3Hash -or $hash -eq $beta3Hash) {throw 'Expected distinct v1.0.0-beta.3 and current archives.'}
    Copy-Item -LiteralPath $Previous9Zip -Destination (Join-Path $lab 'Beta3.zip')
}
if ($Previous11Zip) {
    $beta5Hash='9ea5a0dac0cab97add21121ed76103228acefc1832f5936757e4f347c98a429b'
    if ((Get-FileHash -LiteralPath $Previous11Zip).Hash -ne $beta5Hash -or $hash -eq $beta5Hash) {throw 'Expected distinct v1.0.0-beta.5 and current archives.'}
    Copy-Item -LiteralPath $Previous11Zip -Destination (Join-Path $lab 'Beta5.zip')
}
if ($Previous12Zip) {
    $stableHash='ec518c3a0ba5d7b3e5c0a096ec40bdf1cacb3826bb7566f845a8a44be083d9a6'
    if ((Get-FileHash -LiteralPath $Previous12Zip).Hash -ne $stableHash -or $hash -eq $stableHash) {throw 'Expected distinct v1.0.0 and current archives.'}
    Copy-Item -LiteralPath $Previous12Zip -Destination (Join-Path $lab 'Stable100.zip')
}
if ($Previous13Zip) {
    $stable110Hash='34f8d13a0f71b0f369ad72fe677468973313257c111a5c6fd78ece3613ad5879'
    if ((Get-FileHash -LiteralPath $Previous13Zip).Hash -ne $stable110Hash -or $hash -eq $stable110Hash) {throw 'Expected distinct v1.1.0 and current archives.'}
    Copy-Item -LiteralPath $Previous13Zip -Destination (Join-Path $lab 'Stable110.zip')
}
if ($Previous14Zip) {
    $stable120Hash='c000210b28ac1b844ca8dadaf0351000af0b0bba3fcf56c4fc39e769bd2a2d64'
    if ((Get-FileHash -LiteralPath $Previous14Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable120Hash -or $hash -eq $stable120Hash) {throw 'Expected distinct v1.2.0 and current archives.'}
    Copy-Item -LiteralPath $Previous14Zip -Destination (Join-Path $lab 'Stable120.zip')
}
if ($Previous15Zip) {
    $stable130Hash='421aa05a2ebc7fc7ce7bcd153bcb74979e17927e9f4393bee477931fe4005de0'
    if ((Get-FileHash -LiteralPath $Previous15Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable130Hash -or $hash -eq $stable130Hash) {throw 'Expected distinct v1.3.0 and current archives.'}
    Copy-Item -LiteralPath $Previous15Zip -Destination (Join-Path $lab 'Stable130.zip')
}
if ($Previous16Zip) {
    $stable131Hash='dd33454af80e7f9368dbde6a1891031ee6cce7d721ef9ce41834ff453338c2ad'
    if ((Get-FileHash -LiteralPath $Previous16Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable131Hash -or $hash -eq $stable131Hash) {throw 'Expected distinct v1.3.1 and current archives.'}
    Copy-Item -LiteralPath $Previous16Zip -Destination (Join-Path $lab 'Stable131.zip')
}
if ($Previous17Zip) {
    $stable140Hash='9f6eef7f11ffabebf7741d2a46f7f12cca4fefb732e96a9ba37cfa525377fd1c'
    if ((Get-FileHash -LiteralPath $Previous17Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable140Hash -or $hash -eq $stable140Hash) {throw 'Expected distinct v1.4.0 and current archives.'}
    Copy-Item -LiteralPath $Previous17Zip -Destination (Join-Path $lab 'Stable140.zip')
}
if ($Previous18Zip) {
    $stable141Hash='2b50daa9a038b554a329a818f234975b7ff6233f57b64aab8ec72ffe521955b1'
    if ((Get-FileHash -LiteralPath $Previous18Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable141Hash -or $hash -eq $stable141Hash) {throw 'Expected distinct v1.4.1 and current archives.'}
    Copy-Item -LiteralPath $Previous18Zip -Destination (Join-Path $lab 'Stable141.zip')
}
if ($Previous19Zip) {
    $stable150Hash='1a2c06272df8db0c01a8ad14de542a32786ff4a336288be9a6decf4d6ba081ce'
    if ((Get-FileHash -LiteralPath $Previous19Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable150Hash -or $hash -eq $stable150Hash) {throw 'Expected distinct v1.5.0 and current archives.'}
    Copy-Item -LiteralPath $Previous19Zip -Destination (Join-Path $lab 'Stable150.zip')
}
if ($Previous20Zip) {
    $stable151Hash='c95ef18bb07c2a7ed3ea5cbec5ef550d5fdf9e3888f9e569c2124410ccc39c56'
    if ((Get-FileHash -LiteralPath $Previous20Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable151Hash -or $hash -eq $stable151Hash) {throw 'Expected distinct v1.5.1 and current archives.'}
    Copy-Item -LiteralPath $Previous20Zip -Destination (Join-Path $lab 'Stable151.zip')
}
if ($Previous21Zip) {
    $stable152Hash='f88a65de61e67302ac54716cace070e5a28836085d8e50021e3202c3d1634c0d'
    if ((Get-FileHash -LiteralPath $Previous21Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable152Hash -or $hash -eq $stable152Hash) {throw 'Expected distinct v1.5.2 and current archives.'}
    Copy-Item -LiteralPath $Previous21Zip -Destination (Join-Path $lab 'Stable152.zip')
}
if ($Stable153Zip) {
    $stable153Hash='c922b9a49faeb1e63ac52670164ec41d42e11746c9e0fdcc47c7efad9aa56acf'
    if ((Get-FileHash -LiteralPath $Stable153Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable153Hash -or $hash -eq $stable153Hash) {throw 'Expected distinct v1.5.3 and current archives.'}
    Copy-Item -LiteralPath $Stable153Zip -Destination (Join-Path $lab 'Stable153.zip')
}
if ($Stable154Zip) {
    $stable154Hash='4a995782baef81030e7a3130a10c1b7ac6f348d606bbfb26372806679074ed94'
    if ((Get-FileHash -LiteralPath $Stable154Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable154Hash -or $hash -eq $stable154Hash) {throw 'Expected distinct v1.5.4 and current archives.'}
    Copy-Item -LiteralPath $Stable154Zip -Destination (Join-Path $lab 'Stable154.zip')
}
if ($Stable155Zip) {
    $stable155Hash='6e200a087e3bd04fb812853f893a4a3d79f3a0220edf002f53775dc7eeb35984'
    if ((Get-FileHash -LiteralPath $Stable155Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable155Hash -or $hash -eq $stable155Hash) {throw 'Expected distinct v1.5.5 and current archives.'}
    Copy-Item -LiteralPath $Stable155Zip -Destination (Join-Path $lab 'Stable155.zip')
}
if ($Stable160Zip) {
    $stable160Hash='a1a3ec2fbd698c8a140af31cf114d69c2f9fc7ab711d433e20ef5f0170c829cf'
    if ((Get-FileHash -LiteralPath $Stable160Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable160Hash -or $hash -eq $stable160Hash) {throw 'Expected distinct v1.6.0 and current archives.'}
    Copy-Item -LiteralPath $Stable160Zip -Destination (Join-Path $lab 'Stable160.zip')
}
if ($Stable161Zip) {
    $stable161Hash='1b235d4cfa9200b20cd04d00c3c8229392c47edb63e306ba7205d3412cd80ac5'
    if ((Get-FileHash -LiteralPath $Stable161Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable161Hash -or $hash -eq $stable161Hash) {throw 'Expected distinct v1.6.1 and current archives.'}
    Copy-Item -LiteralPath $Stable161Zip -Destination (Join-Path $lab 'Stable161.zip')
}
if ($Stable162Zip) {
    $stable162Hash='29eb2a8ce500c52bfd08b2d859ed36bf18d7ed25640ccaf420301a3f4100e5fd'
    if ((Get-FileHash -LiteralPath $Stable162Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable162Hash -or $hash -eq $stable162Hash) {throw 'Expected distinct v1.6.2 and current archives.'}
    Copy-Item -LiteralPath $Stable162Zip -Destination (Join-Path $lab 'Stable162.zip')
}
if ($Stable170Zip) {
    $stable170Hash='e7f5593db18a3d784cdd064b050ac39458f73cc3d627874e3e2f3e2621d994ad'
    if ((Get-FileHash -LiteralPath $Stable170Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable170Hash -or $hash -eq $stable170Hash) {throw 'Expected distinct v1.7.0 and current archives.'}
    Copy-Item -LiteralPath $Stable170Zip -Destination (Join-Path $lab 'Stable170.zip')
}
if ($Stable171Zip) {
    $stable171Hash='75aaf45658c52af12bf1e6760c81dfd9214316526204f136392fcfddfad5e8c7'
    if ((Get-FileHash -LiteralPath $Stable171Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable171Hash -or $hash -eq $stable171Hash) {throw 'Expected distinct v1.7.1 and current archives.'}
    Copy-Item -LiteralPath $Stable171Zip -Destination (Join-Path $lab 'Stable171.zip')
}
if ($Stable172Zip) {
    $stable172Hash='aa24ef038b69def295d115b5f3fd33ee73d567a74481a992a96f3dd0572a0c3a'
    if ((Get-FileHash -LiteralPath $Stable172Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable172Hash -or $hash -eq $stable172Hash) {throw 'Expected distinct v1.7.2 and current archives.'}
    Copy-Item -LiteralPath $Stable172Zip -Destination (Join-Path $lab 'Stable172.zip')
}
if ($Stable173Zip) {
    $stable173Hash='77e7739d1a35cd89170d89570036685b9c11ab6da61aea6a09974b267024f681'
    if ((Get-FileHash -LiteralPath $Stable173Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable173Hash -or $hash -eq $stable173Hash) {throw 'Expected distinct v1.7.3 and current archives.'}
    Copy-Item -LiteralPath $Stable173Zip -Destination (Join-Path $lab 'Stable173.zip')
}
if ($Stable174Zip) {
    $stable174Hash='dfffded588dfcb9cad1e3c6285815abac72f17323ab8f1589d9c0283601ffbba'
    if ((Get-FileHash -LiteralPath $Stable174Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable174Hash -or $hash -eq $stable174Hash) {throw 'Expected distinct v1.7.4 and current archives.'}
    Copy-Item -LiteralPath $Stable174Zip -Destination (Join-Path $lab 'Stable174.zip')
}
if ($Stable175Zip) {
    $stable175Hash='989704389a2f2b45b820f9048afc66090d4579292a55fc39680703d61f1a290c'
    if ((Get-FileHash -LiteralPath $Stable175Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable175Hash -or $hash -eq $stable175Hash) {throw 'Expected distinct v1.7.5 and current archives.'}
    Copy-Item -LiteralPath $Stable175Zip -Destination (Join-Path $lab 'Stable175.zip')
}
if ($Stable180Zip) {
    $stable180Hash='c51a68b9f003dec8f2b57de2ff922c83bf70b4083b6cff25fc30c022a4cfefb6'
    if ((Get-FileHash -LiteralPath $Stable180Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable180Hash -or $hash -eq $stable180Hash) {throw 'Expected distinct v1.8.0 and current archives.'}
    Copy-Item -LiteralPath $Stable180Zip -Destination (Join-Path $lab 'Stable180.zip')
}
if ($Stable181Zip) {
    $stable181Hash='5d13c7da12fb039445c8521c6dec8ca2e8e57b5a03afcd508134c2234199f9cb'
    if ((Get-FileHash -LiteralPath $Stable181Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable181Hash -or $hash -eq $stable181Hash) {throw 'Expected distinct v1.8.1 and current archives.'}
    Copy-Item -LiteralPath $Stable181Zip -Destination (Join-Path $lab 'Stable181.zip')
}
if ($Stable190Zip) {
    $stable190Hash='85cab871826df37a29a2bd1f0edaff39d1de1764da50030246d138094263e238'
    if ((Get-FileHash -LiteralPath $Stable190Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable190Hash -or $hash -eq $stable190Hash) {throw 'Expected distinct v1.9.0 and current archives.'}
    Copy-Item -LiteralPath $Stable190Zip -Destination (Join-Path $lab 'Stable190.zip')
}
if ($Stable1100Zip) {
    $stable1100Hash='2ebc92258ffabf84a8d645e6c16a5a874cc204f1008aae32a95cc16a20f8d17c'
    if ((Get-FileHash -LiteralPath $Stable1100Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable1100Hash -or $hash -eq $stable1100Hash) {throw 'Expected distinct v1.10.0 and current archives.'}
    Copy-Item -LiteralPath $Stable1100Zip -Destination (Join-Path $lab 'Stable1100.zip')
}
if ($Stable1110Zip) {
    $stable1110Hash='fe94d1369b401cb526b127a1e4ad9004b141f8dfef7f9f1fc8d0dfbbe728231b'
    if ((Get-FileHash -LiteralPath $Stable1110Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable1110Hash -or $hash -eq $stable1110Hash) {throw 'Expected distinct v1.11.0 and current archives.'}
    Copy-Item -LiteralPath $Stable1110Zip -Destination (Join-Path $lab 'Stable1110.zip')
}
if ($Stable1120Zip) {
    $stable1120Hash='709c4daeec4b24285aee00a9a8a091191e1f1d99933f863a9f6b152201e75325'
    if ((Get-FileHash -LiteralPath $Stable1120Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable1120Hash -or $hash -eq $stable1120Hash) {throw 'Expected distinct v1.12.0 and current archives.'}
    Copy-Item -LiteralPath $Stable1120Zip -Destination (Join-Path $lab 'Stable1120.zip')
}
if ($Stable1121Zip) {
    $stable1121Hash='9b020185678ed7514e5171facf5639e1b3b63131bf5f2b7a5d79fd6701626b33'
    if ((Get-FileHash -LiteralPath $Stable1121Zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $stable1121Hash -or $hash -eq $stable1121Hash) {throw 'Expected distinct v1.12.1 and current archives.'}
    Copy-Item -LiteralPath $Stable1121Zip -Destination (Join-Path $lab 'Stable1121.zip')
}
if ($R1Zip -or $Previous6Zip -or $Previous7Zip -or $Previous8Zip -or $Previous9Zip -or $Previous11Zip -or $Previous12Zip -or $Previous13Zip -or $Previous14Zip -or $Previous15Zip -or $Previous16Zip -or $Previous17Zip -or $Previous18Zip -or $Previous19Zip -or $Previous20Zip -or $Previous21Zip -or $Stable153Zip -or $Stable154Zip -or $Stable155Zip -or $Stable160Zip -or $Stable161Zip -or $Stable162Zip -or $Stable170Zip -or $Stable171Zip -or $Stable172Zip -or $Stable173Zip -or $Stable174Zip -or $Stable175Zip -or $Stable180Zip -or $Stable181Zip -or $Stable190Zip -or $Stable1100Zip -or $Stable1110Zip -or $Stable1120Zip -or $Stable1121Zip) {
    # Use only the trusted source tree for the migration helper. Code from
    # neither archive is run, even when a negative case modifies the fixture.
    $helper=Join-Path $lab 'helper'
    [void](New-Item -ItemType Directory -Path $helper)
    foreach ($relative in '..\bootstrap\controller.mjs','..\src\version-store.mjs','..\src\settings.mjs'){
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $relative) -Destination $helper
    }
    $code=@'
import {migrate} from './controller.mjs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const src=dirname(fileURLToPath(import.meta.url)),root=dirname(src);
const [home,legacy]=process.argv.slice(2).map(p=>resolve(p));
if(dirname(home)!==root||legacy!==resolve(root,'App'))throw Error('LAB_SCOPE');
try{console.log(JSON.stringify(await migrate(home,src,legacy)))}
catch(e){console.log(JSON.stringify({error:e.message}));process.exitCode=1}
'@
    [IO.File]::WriteAllText((Join-Path $helper 'migrate.mjs'),$code)
}
if ($PreviousZip) {
    if ((Get-FileHash -LiteralPath $PreviousZip).Hash -ne '0a93462f85ab16be1a2e9f6e1b1faefc1ebb239bc88d63007faa49f97ef01aa0') {throw 'Expected the previous 0.15.0.3 archive.'}
    Copy-Item -LiteralPath $PreviousZip -Destination (Join-Path $lab 'Previous.zip')
}
$previous4Hash='1b4a371be5ca7bff6494abfaef8a3bd50b8066a464e1c8572a5ba0466fa6b197'
if ($Previous4Zip) {
    if ((Get-FileHash -LiteralPath $Previous4Zip).Hash -ne $previous4Hash -or $hash -eq $previous4Hash) {throw 'Expected distinct previous 0.15.0.4 and current archives.'}
    Copy-Item -LiteralPath $Previous4Zip -Destination (Join-Path $lab 'Previous4.zip')
}
$previous5Hash='41d54ae250e934780a2867ab30042f41801447b95b5bc1950e8c0eefc1c37345'
if ($Previous5Zip) {
    if ((Get-FileHash -LiteralPath $Previous5Zip).Hash -ne $previous5Hash -or $hash -eq $previous5Hash) {throw 'Expected distinct previous 0.15.0.5 and current archives.'}
    Copy-Item -LiteralPath $Previous5Zip -Destination (Join-Path $lab 'Previous5.zip')
}
$desktop=Join-Path $lab 'Desktop\ChatGPT.lnk'
$ws=New-Object -ComObject WScript.Shell
$link=$ws.CreateShortcut($desktop)
$link.TargetPath=Join-Path $env:SystemRoot 'explorer.exe'
$link.Arguments='shell:AppsFolder\OpenAI.Codex_2p2nqsd0c76g0!App'
$link.Save()
[void](New-Item -ItemType Junction -Path (Join-Path $lab 'Redirect') -Target (Join-Path $lab 'Temp'))
$mutexName='Local\CodexPowertools-Lab-'+[guid]::NewGuid().ToString('N')
$subjects=foreach ($part in 'Install.cs','Language.cs','Switch.cs','Recovery.cs') {
$body=[IO.File]::ReadAllText((Join-Path (Split-Path $source -Parent) $part))
$body=$body.Replace('using Microsoft.Win32.SafeHandles;','').Replace('using Microsoft.Win32;','').Replace('using System.Windows.Forms;','')
$body=$body.Replace('Registry.CurrentUser','MockStore.CurrentUser').Replace('Center.Prompt','LabMessage')
$body=$body.Replace('Path.GetTempPath()','LabTemp').Replace('Process.GetCurrentProcess().Id','1')
$body=$body.Replace('var system=Environment.SystemDirectory;','var system=LabSystem;').Replace('var child=Process.Start(command);','var child=LabStartCleanup(command);')
$body=$body.Replace('AppDomain.CurrentDomain.ProcessExit+=delegate{SignalCleanup(release);};','SignalCleanup(release);')
$body=$body.Replace('try{using(var p=Process.GetProcessById(pid))return !p.HasExited;}','try{return SimulatedLive;}')
$body=$body.Replace('Local\CodexPowertools-Setup-v1',$mutexName)
$body=$body -replace '(?m)^\s*try\{using\(var p=Process.GetProcessById\(id\)\).+$','   if(id!=1)throw new Exception("LAB_PID");'
if ($body -match 'Microsoft\.Win32|\bRegistry\.|\bProcess\.|MessageBox\.|GetTempPath|GetFolderPath|Environment\.') {throw 'A live OS boundary is still present'}
if ($part -eq 'Recovery.cs') { $body="using Microsoft.Win32.SafeHandles;`n"+$body }
[IO.File]::WriteAllText((Join-Path $lab $part),$body,[Text.UTF8Encoding]::new($true))
Join-Path $lab $part
}
$test=@'
using System;
using System.IO;
using System.Diagnostics;
using System.Text;
using System.Security.Cryptography;
using System.Web.Script.Serialization;
using Data=System.Collections.Generic.Dictionary<string,object>;
namespace Powertools {
static class Build { public const string BundleHash="__HASH__",MaintenanceHash="__MAINT__"; }
enum RegistryValueKind { DWord, String }
partial class MockStore : IDisposable {
 public static MockStore CurrentUser=new MockStore(),Entry;
 public static bool Fail,FailSwitch,FailAfter,FailDelete;
 public static Action BeforeCleanup;
 Data values=new Data();
 public int ValueCount {get{return values.Count;}}
 public int SubKeyCount {get{return 0;}}
 public MockStore OpenSubKey(string key,bool writable=false){return Entry;}
 public MockStore CreateSubKey(string key){return Entry=new MockStore();}
 public void DeleteSubKey(string key,bool unused){if(FailDelete)throw new IOException();Entry=null;}
 public object GetValue(string k,object def){return values.ContainsKey(k)?values[k]:def;}
 public void SetValue(string k,object v,RegistryValueKind kind=RegistryValueKind.DWord){
  if((Fail&&k=="DisplayVersion")||(FailSwitch&&k=="DisplayName"))throw new Exception("REGISTRATION_FAILED");
  values[k]=v;
  if(k=="UninstallString"&&v.ToString().Contains(" --finish ")&&BeforeCleanup!=null)BeforeCleanup();
  if(FailAfter&&k=="DisplayName"){FailAfter=false;throw new Exception("POST_WRITE_FAILURE");}
 }
 public RegistryValueKind GetValueKind(string name){return values[name] is int?RegistryValueKind.DWord:RegistryValueKind.String;}
 public void Flush(){}
 public void Dispose(){}
}
static partial class App {
 const string Version="0.15.0",Nonce="__LAB_NONCE__";
 static string Root,Target,Me,Here,LabTemp;
 static bool capable=true,running=false;
 static string MenuLanguage="zh-CN";
 static int checks=0;
 static bool SimulatedLive,IsInterrupted;
 static string stopAt;
 static void InterruptAt(string point){
   ProcessBoundary(point);
   if(point==stopAt){stopAt=null;IsInterrupted=true;throw new Exception("LAB_STOP");}
 }
 static Data SwitchProbe(string resource,string receipts){
   Check(Same(receipts,Target)||Same(receipts,Recovery),"PROBE_SCOPE");
   if(resource=="host")return Call(Target,"probe");
   Check(resource=="links","LINK_PROBE");
   return Call(Target,"scan",receipts);
 }
 static void Check(bool b,string test){if(!b)throw new Exception("LAB_"+test);checks++;}
 static void LabMessage(string s){Check(s.Length>0,"MESSAGE");}
 static string Quote(string s){if(s.Contains("\""))throw new Exception("INVALID");return "\""+s+"\"";}
 static bool Same(string a,string b){return String.Equals(Path.GetFullPath(a).TrimEnd('\\'),Path.GetFullPath(b).TrimEnd('\\'),StringComparison.OrdinalIgnoreCase);}
 static void Plain(string path){if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new Exception("REPARSE");}
 static string Hash(string file){using(var h=SHA256.Create())using(var f=File.OpenRead(file))return BitConverter.ToString(h.ComputeHash(f)).Replace("-","").ToLowerInvariant();}
 static bool Yes(this Data d,string k){return d.ContainsKey(k)&&(bool)d[k];}
 static string Get(this Data d,string k){return d[k].ToString();}
 static string LabSystem {get{return Environment.SystemDirectory;}}
 static Process LabStartCleanup(ProcessStartInfo command){
  Check(command.FileName==Path.Combine(LabSystem,@"WindowsPowerShell\v1.0\powershell.exe")&&
    command.CreateNoWindow&&!command.UseShellExecute&&command.RedirectStandardInput,"CLEANUP_SHELL");
  Check(command.EnvironmentVariables.Count==3&&command.EnvironmentVariables["DG_CLEAN_FILE"]==Me&&
    command.EnvironmentVariables["DG_CLEAN_HASH"]==Hash(Me),"CLEANUP_ENV");
  Check(Same(Here,Root)&&Match(Path.GetFileName(Me),@"App-uninstall-[a-f0-9]{32}\.exe")&&
    Same(Path.GetDirectoryName(Me),Root),"CLEANUP_SCOPE");
  Guard(Root);Plain(Me);
  var child=Process.Start(command);
  // Force a UTF-8 preamble on hosts where the Framework StreamWriter did
  // not already send one. The helper still needs the exact completion line.
  var input=child.StandardInput;
  if(input.Encoding.GetPreamble().Length==0){
    byte[] bom=new UTF8Encoding(true).GetPreamble();
    input.BaseStream.Write(bom,0,bom.Length);input.BaseStream.Flush();
  }
  return child;
 }
 static string cleanupFile,cleanupArgs;
 static void AwaitRelease(){
  for(int i=0;i<180&&File.Exists(cleanupFile);i++)System.Threading.Thread.Sleep(100);
  Check(!File.Exists(cleanupFile),"NO_HELPER_LEAK");
  Check(Directory.GetFileSystemEntries(LabTemp).Length==0,"TEMP_NOT_EMPTY");
  Check(Directory.GetFileSystemEntries(Root,"App-uninstall-*").Length==0&&
    Directory.GetFileSystemEntries(Root,"App-removing-*").Length==0,"NO_RETIRED_LEAK");
 }
 static void Open(string file,string args){
  Check(args.StartsWith("--finish 1 "),"BLOCK_EXECUTE");
  cleanupFile=file;cleanupArgs=args;
 }
 static void LabFinish(string args){
  var words=args.Split(' ');
  Check(words.Length==5&&words[4]==(English?"en":"zh-CN"),"CLEANUP_LANGUAGE");
  Here=Path.GetDirectoryName(cleanupFile);Me=cleanupFile;
  try{Finish(words[1],words[2]=="purge",words[3]);}
  finally{Here=Target;Me=Path.Combine(Here,"Maintenance.exe");}
 }
 static void LabRemove(bool purge){
  Remove(purge);
  if(purge){
   MockStore.BeforeCleanup=delegate{throw new IOException("REGISTRATION_FAILED");};
   try{Expect(()=>LabFinish(cleanupArgs),"REGISTRATION_FAILED");}
   finally{MockStore.BeforeCleanup=null;}
  }else using(File.Open(Path.Combine(Target,@".runtime\privacy.json"),FileMode.Open,FileAccess.Read,FileShare.None)){
   Expect(()=>LabFinish(cleanupArgs),"MANAGER_BUSY");
  }
  AwaitRelease();
  Check(File.Exists(Me)&&Object.Equals(MockStore.Entry.GetValue("UninstallString",""),Quote(Me)+" --uninstall"),"ROLLBACK_REGISTRATION");
  Remove(purge);
  string token=cleanupArgs.Split(' ')[3],retired=Target+"-removing-"+token;
  string command=Quote(cleanupFile)+" "+FinishArgs("retry-"+Hash(cleanupFile),purge,token);
  string retry=command.Substring(Quote(cleanupFile).Length+1);
  FileStream held=null;
  MockStore.BeforeCleanup=delegate{held=File.Open(Path.Combine(retired,@".runtime\privacy.json"),FileMode.Open,FileAccess.Read,FileShare.None);};
  try{Expect(()=>LabFinish(cleanupArgs),"CLEANUP_RETRY");}
  finally{MockStore.BeforeCleanup=null;if(held!=null)held.Dispose();}
  Check(held!=null&&File.Exists(cleanupFile)&&Directory.Exists(retired)&&
    Object.Equals(MockStore.Entry.GetValue("UninstallString",""),command),"DURABLE_RETRY");
  MockStore.Entry.SetValue("UninstallString","foreign");
  Expect(()=>LabFinish(retry),"CLEANUP_RETRY");
  Check(Directory.Exists(retired)&&Object.Equals(MockStore.Entry.GetValue("UninstallString",""),"foreign"),"KEEP_CHANGED_REGISTRATION");
  MockStore.Entry.SetValue("UninstallString",command);
  Expect(()=>LabFinish(retry.Replace(purge?" purge ":" keep ",purge?" keep ":" purge ")),"CLEANUP_RETRY");
  string foreign=Path.Combine(retired,"unrelated.txt");
  File.WriteAllText(foreign,"keep");
  Expect(()=>LabFinish(retry),"CLEANUP_RETRY");
  Check(File.ReadAllText(foreign)=="keep","UNKNOWN_RETAINED");File.Delete(foreign);
  string marker=Path.Combine(retired,"uninstall.pending");
  File.WriteAllText(marker,new string('f',32));
  Expect(()=>LabFinish(retry),"CLEANUP_RETRY");
  Check(File.Exists(cleanupFile)&&File.Exists(marker),"KEEP_CHANGED_TOKEN");File.WriteAllText(marker,token);
  File.Delete(Path.Combine(retired,"installed.flag")); // interrupted after partial deletion
  MockStore.FailDelete=true;
  try{Expect(()=>LabFinish(retry),"CLEANUP_RETRY");}finally{MockStore.FailDelete=false;}
  Check(!Directory.Exists(retired)&&File.Exists(cleanupFile)&&MockStore.Entry!=null,"KEEP_REGISTRY_RETRY");
  using(File.OpenRead(cleanupFile)){
   LabFinish(retry);
   System.Threading.Thread.Sleep(500);
   Check(File.Exists(cleanupFile),"WAIT_FOR_IMAGE_UNLOCK");
  }
  AwaitRelease();
 }
 static Data Call(string home,string mode,params string[] args){
  Check(Same(Path.GetDirectoryName(home),Root),"ROOT");
  if(mode=="probe")return new Data{{"trusted",true},{"capable",capable},{"running",running}};
  if(mode=="migrate"){
   Check(Same(args[0],Target)&&Path.GetFileName(home).StartsWith("App-new-"),"MIGRATE_SCOPE");
   string node=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),@"nodejs\node.exe");
   Check(Hash(node)=="3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237","NODE");
   var migration=new ProcessStartInfo(node,Quote(Path.Combine(Root,@"helper\migrate.mjs"))+" "+Quote(home)+" "+Quote(Target)){
     WorkingDirectory=Root,CreateNoWindow=true,UseShellExecute=false,RedirectStandardOutput=true,StandardOutputEncoding=Encoding.UTF8};
   foreach(var key in new[]{"NODE_PATH","NODE_OPTIONS","NODE_V8_COVERAGE","NODE_COMPILE_CACHE","NODE_REPL_HISTORY"})migration.EnvironmentVariables.Remove(key);
   using(var proc=Process.Start(migration)){
     string output=proc.StandardOutput.ReadToEnd();proc.WaitForExit();
     var result=new JavaScriptSerializer().Deserialize<Data>(output);
     if(proc.ExitCode!=0)throw new Exception(result.Get("error"));
     return result;
   }
  }
  Check(Same(home,Target),"HOME");
  bool uninstall=mode=="uninstall";
  if(uninstall)mode="restore";
  if(mode!="restore"&&mode!="apply"&&mode!="scan")throw new Exception("NO_EXTERNAL_CALLS");
  string script=Path.Combine(Root,"lab-links.ps1");
  var line="-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "+Quote(script)+" -Culture "+MenuLanguage+
    " -Mode "+mode+" -SandboxDir "+Quote(Root)+" -HomeDir "+Quote(home);
  if(mode=="scan"&&args.Length==1)line+=" -SwitchReceiptRoot "+Quote(args[0]);
  if(mode=="apply"){if(args[0]=="1")line+=" -Reuse";if(args[1]=="1")line+=" -Login";}
  var psi=new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0\powershell.exe"),line);
  psi.WorkingDirectory=Root;psi.CreateNoWindow=true;psi.UseShellExecute=false;psi.RedirectStandardOutput=true;psi.StandardOutputEncoding=Encoding.UTF8;
  using(var p=Process.Start(psi)){
   string output=p.StandardOutput.ReadToEnd();p.WaitForExit();
   var d=new JavaScriptSerializer().Deserialize<Data>(output);
   if(p.ExitCode!=0||!d.Yes("ok"))throw new Exception(d.Get("error"));
   if(uninstall)File.WriteAllText(Path.Combine(Target,"uninstall.pending"),args[0]);
   return d;
  }
 }
 static void Expect(Action a,string code){
  try{a();throw new Exception("EXPECTED_"+code);}catch(Exception e){if(e.Message!=code)throw;checks++;}
 }
 public static int Main(string[] args){
  // Match the launcher's path mode, including nested disposable checkouts.
  AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling",false);
  AppContext.SetSwitch("Switch.System.IO.BlockLongPaths",false);
  try{InitLabRoot();if(args.Length>0)RunChild(args);else RunLab();return 0;}catch(Exception e){Console.Error.WriteLine(e.ToString());return 9;}
 }
 static string Grant="{\"version\":1,\"language\":\"en\",\"history\":false,\"content\":false,\"pricing\":false,\"retention\":\"memory\"}\n";
 static void NativeLanguage(string privacy){
  Check(ReadEnglish(Target)==(System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName!="zh")&&!File.Exists(privacy),"LANG_NO_WRITE");
  File.WriteAllText(privacy,Grant);
  Check(ReadEnglish(Target),"LANG_EN");
  English=true;
  Check(T("中","English")=="English"&&File.ReadAllText(privacy)==Grant,"LANG_WINDOW");
  English=false;
  Check(T("中文","EN")=="中文"&&File.ReadAllText(privacy)==Grant,"LANG_TOGGLE");
  foreach(var bad in new[]{Grant.Replace("en\"","zh-CN\""),Grant+" ",Grant.Replace("memory","7"),Grant.Replace("\"history\":","\"history\":true,\"history\":"),new string('A',1025)}){
   File.WriteAllText(privacy,bad);
   Check(!ReadEnglish(Target)&&File.ReadAllText(privacy)==bad,"LANG_FALLBACK");
  }
  File.WriteAllText(privacy,Grant.Replace("\"history\":false","\"history\":true").Replace("memory","30"));
  Check(ReadEnglish(Target),"LANG_RETAINED");
  File.Delete(privacy);
 }
 static void Interrupted(string point,Action operation){
   stopAt=point;
   try{Expect(operation,"LAB_STOP");Check(IsInterrupted&&ExistingSetup()=="recover","RESUME_"+point);}
   finally{IsInterrupted=false;stopAt=null;}
 }
 static void NegativeRecovery(string orig){
   var tx=SwitchRecord.Read(Pending);
   string foreign=Path.Combine(tx.Stage,"foreign.txt"),locked=Path.Combine(Recovery,"installed.flag");
   string lease=Path.Combine(Recovery,"lifecycle.lock",tx.Holder),swap=Path.Combine(Root,"held");
   string config=Path.Combine(tx.Stage,"current.json"),receipt=Path.Combine(tx.Stage,@"backups\links\state.json");
   var before=Snapshot(Recovery,tx.Holder);var after=Snapshot(tx.Stage,tx.Holder);
   string retired=Path.Combine(tx.Stage,@".runtime\tasks.json");
   string required=Path.Combine(tx.Stage,@".runtime\agent-options.json");
   Check(!File.Exists(retired)&&File.Exists(required),"MIGRATED_SET");
   File.WriteAllText(retired,"extra");
   Expect(()=>RecoverSwitch(),"SWITCH_RECOVERY");
   Check(File.ReadAllText(retired)=="extra","KEEP_EXTRA_PREF");File.Delete(retired);
   File.Move(required,swap);
   Expect(()=>RecoverSwitch(),"SWITCH_RECOVERY");
   Check(File.Exists(swap)&&!File.Exists(required),"KEEP_MISSING_PREF");File.Move(swap,required);
   SimulatedLive=true;Expect(()=>RecoverSwitch(),"MANAGER_BUSY");SimulatedLive=false;
   File.WriteAllText(foreign,"leave");Expect(()=>RecoverSwitch(),"UNEXPECTED_FILES");
   Check(File.ReadAllText(foreign)=="leave","FOREIGN");File.Delete(foreign);
   using(File.Open(locked,FileMode.Open,FileAccess.Read,FileShare.None))Expect(()=>RecoverSwitch(),"MANAGER_BUSY");
   string active=Path.Combine(Recovery,@".runtime\active.lock");
   File.WriteAllText(active,"1");Expect(()=>RecoverSwitch(),"MANAGER_BUSY");File.Delete(active);
   foreach(var file in new[]{Pending,config,receipt,Path.Combine(Recovery,"current.json")}){
     var valid=File.ReadAllBytes(file);
     File.AppendAllText(file,"!");
     Expect(()=>RecoverSwitch(),"SWITCH_RECOVERY");Check(new FileInfo(file).Length>valid.Length,"KEEP_TAMPERED");
     File.WriteAllBytes(file,valid);
   }
   File.Move(lease,swap);
   File.WriteAllText(lease,"bad");Expect(()=>RecoverSwitch(),"LOCK_CHANGED");
   File.WriteAllText(lease,tx.Pid.ToString());Expect(()=>RecoverSwitch(),"LOCK_CHANGED");
   Check(File.Exists(lease)&&File.Exists(swap),"REPLACED_LEASE");File.Delete(lease);File.Move(swap,lease);
   string lockdir=Path.GetDirectoryName(lease);
   Directory.Move(lockdir,swap);Directory.CreateDirectory(lockdir);
   Expect(()=>RecoverSwitch(),"LOCK_CHANGED");Check(Directory.Exists(lockdir),"EMPTY_REPLACEMENT");
   Directory.Delete(lockdir,false);Directory.Move(swap,lockdir);
   var junction=Path.Combine(Root,"Redirect");
   Directory.Move(junction,foreign);
   Expect(()=>RecoverSwitch(),"REPARSE");
   Directory.Move(foreign,junction);
   MockStore.Entry.SetValue("DisplayName",tx.After);Expect(()=>RecoverSwitch(),"SWITCH_RECOVERY");
   MockStore.Entry.SetValue("DisplayName",tx.Before);
   MockStore.Entry.SetValue("InstallLocation",Root);Expect(()=>RecoverSwitch(),"INSTALL_CONFLICT");
   MockStore.Entry.SetValue("InstallLocation",Target);
   MockStore.Entry.SetValue("NoRepair","1");Expect(()=>RecoverSwitch(),"INSTALL_CONFLICT");MockStore.Entry.SetValue("NoRepair",1);
   byte[] link=File.ReadAllBytes(orig);
   File.AppendAllText(orig,"changed");Expect(()=>RecoverSwitch(),"LINK_CHANGED");
   Check(File.ReadAllBytes(orig).Length>link.Length,"CHANGED_LINK");File.WriteAllBytes(orig,link);
   running=true;Expect(()=>RecoverSwitch(),"DESKTOP_RUNNING");running=false;
   Check(!Directory.Exists(Target)&&System.Linq.Enumerable.SequenceEqual(before,Snapshot(Recovery,tx.Holder))&&
      System.Linq.Enumerable.SequenceEqual(after,Snapshot(tx.Stage,tx.Holder)),"BOTH_PRESERVED");
 }
 static void CrashChain(string zip,string orig,string prefs,string privacy,string cache){
   bool down=zip!=null;
   string before=down?CurrentName:PriorName,after=down?PriorName:CurrentName;
   string links=Path.Combine(Target,@"backups\links\state.json");
   string icons=Hash(orig),receipt=Hash(links),fingerprint=PackageFingerprint(Target);
   File.WriteAllText(privacy,Grant);File.WriteAllText(cache,"not portable");
   Interrupted("reserved-one",()=>SwitchInstall(zip));
   Expect(()=>Install(false,false,""),"SWITCH_RECOVERY");Expect(()=>Remove(true),"SWITCH_RECOVERY");
   Interrupted("reserved",()=>RecoverSwitch());
   Interrupted("moved",()=>RecoverSwitch());
   Check(!Directory.Exists(Target)&&PackageFingerprint(Recovery)==fingerprint&&Registration(null)==before,"GAP");
   NegativeRecovery(orig);
   Interrupted("placed",()=>RecoverSwitch());
   Check(Registration(null)==before&&PackageFingerprint(Recovery)==fingerprint,"PLACED");
   Check(!File.Exists(privacy)&&!File.Exists(cache)&&File.Exists(prefs),"RESET");
   Check(File.Exists(Path.Combine(Target,@".runtime\SAFE")),"SAFE_MODE");
   Check(File.ReadAllText(Path.Combine(Recovery,@".runtime\privacy.json"))==Grant,"OLD_GRANT_STAYS");
   Interrupted("registered",()=>RecoverSwitch());
   Check(Registration(null)==after&&Directory.Exists(Recovery),"REGISTERED");
   Interrupted("committed",()=>RecoverSwitch());
   MockStore.Entry.SetValue("DisplayName",before);Expect(()=>RecoverSwitch(),"INSTALL_CONFLICT");
   MockStore.Entry.SetValue("DisplayName",after);
   Interrupted("trimming",()=>RecoverSwitch());
   string conflict=Path.Combine(Recovery,"keep.txt");
   File.WriteAllText(conflict,"keep");Expect(()=>RecoverSwitch(),"UNEXPECTED_FILES");
   Check(File.ReadAllText(conflict)=="keep","PRESERVE_DURING_CLEANUP");File.Delete(conflict);
   Interrupted("retired",()=>RecoverSwitch());
   Check(!Directory.Exists(Recovery)&&File.Exists(Committed),"LAST_LEASE");
   Interrupted("released",()=>RecoverSwitch());
   Check(RecoverSwitch()==(down?"down":"up")&&RecoverSwitch()=="none"&&RecoverSwitch()=="none","REPEAT");
   Check(ExistingSetup()==(down?"upgrade":"current")&&PackageFingerprint(Target)==(down?R1Files:CurrentPackage.Value),"DESTINATION");
   Check(Hash(links)==receipt&&Hash(orig)==icons&&!File.Exists(privacy)&&!File.Exists(cache)&&Registration(null)==after,"RESUMED");
   CheckMigratedSet(Path.Combine(Target,".runtime"),"RESUMED_PREFS");
   Check(Directory.GetFileSystemEntries(Root,"App-*").Length==0,"NO_LEFTOVER");
   Console.WriteLine("PASS "+(down?"downgrade":"upgrade")+" interrupted at both reservations, both moves, registration, commit, partial cleanup, retirement and release. Conflicts preserved; repeated resume safe.");
 }
 static void PreviousPreview(string name,string pin,string version){
   string original=Target,zip=Path.Combine(Root,name+".zip");
   if(!File.Exists(zip))return;
   try{
     Target=Path.Combine(Root,name);Directory.CreateDirectory(Target);
     using(var s=File.OpenRead(zip))ExtractContent(Target,s,pin);
     File.WriteAllText(Path.Combine(Target,"installed.flag"),Version);
     var prior=Snapshot(Target,null);
     Expect(()=>ExistingSetup(),"PREVIEW_CONFLICT");
     Expect(()=>SwitchInstall(null),"PREVIEW_CONFLICT");
     Expect(()=>SwitchInstall(Path.Combine(Root,"R1.zip")),"PREVIEW_CONFLICT");
     Check(System.Linq.Enumerable.SequenceEqual(prior,Snapshot(Target,null)),"PREVIEW_UNCHANGED");
     Console.WriteLine("PASS previous "+version+" preserved (neither direction accepted).");
   }finally{Target=original;}
 }
 static void CheckStablePrefs(string thinking,string agents,bool liveSupported,string label){
  string saved=File.ReadAllText(agents);
  Check(File.ReadAllText(thinking).Contains("\"playfulThinking\": false")&&File.ReadAllText(thinking).Contains("fixture")&&
    saved.Contains("\"includeAgents\": false")&&HasLiveAgentOption(Target)==liveSupported&&
    (!liveSupported||saved.Contains("\"agentLive\": false")),label);
 }
 static void WriteUxFixture(string ux,string prefs,int n=0,string units=""){
  string keke=n>=170?",\"keke\":false,\"kekeReduced\":true":"";
  if(n>=171)keke+=",\"kekeSize\":\"large\"";
  File.WriteAllText(ux,"{\"version\":1,\"baseSha256\":\""+Hash(prefs)+"\","+
    "\"accentTheme\":\"violet\",\"hotkeys\":true,\"budgetEnabled\":true,\"budgetPeriod\":\"week\","+
    "\"budgetAmount\":\"120.50\",\"subFee\":\"20\",\"turnDoneAlert\":false,\"turnDoneMinSec\":\"60\","+
    "\"turnDoneSound\":true,\"sidebarContext\":false"+keke+units+"}");
 }
 static void CheckUxFixture(string ux,string prefs,int n,string label){
    var saved=new JavaScriptSerializer().Deserialize<Data>(File.ReadAllText(ux));
    Check(saved.Get("baseSha256")==Hash(prefs)&&saved.Get("accentTheme")=="violet"&&saved.Yes("hotkeys")&&
      saved.Yes("budgetEnabled")&&saved.Get("budgetPeriod")=="week"&&saved.Yes("turnDoneSound")&&saved.Get("turnDoneMinSec")=="60"&&
      saved.Get("budgetAmount")=="120.50"&&saved.Get("subFee")=="20"&&saved.ContainsKey("turnDoneAlert")&&
      !saved.Yes("turnDoneAlert")&&saved.ContainsKey("sidebarContext")&&!saved.Yes("sidebarContext"),label);
    Check(n>=170?saved.ContainsKey("keke")&&!saved.Yes("keke")&&saved.Yes("kekeReduced"):
      !saved.ContainsKey("keke")&&!saved.ContainsKey("kekeReduced"),label+"_KEKE");
    Check(n>=171?saved.Get("kekeSize")=="large":!saved.ContainsKey("kekeSize"),label+"_SIZE");
    if(n>=190){
      var file=Path.Combine(Path.GetDirectoryName(prefs),"pricing-options.json");
      var prices=new JavaScriptSerializer().Deserialize<Data>(File.ReadAllText(file));
      Check(prices.Get("baseSha256")==Hash(prefs)&&prices.Get("currency")=="USD"&&
        prices.ContainsKey("priceUpdates")&&!prices.Yes("priceUpdates"),label+"_PRICING");
      // The fee uses the report unit. Only the separate budget unit is written.
      Check(saved.Get("budgetCurrency")=="CNY"&&!saved.ContainsKey("subFeeCurrency"),label+"_SPLIT_CURRENCY");
    }else Check(!saved.ContainsKey("budgetCurrency")&&!saved.ContainsKey("subFeeCurrency"),label+"_LEGACY_CURRENCY");
 }
 static void CheckStagedUx(string stage,string ux){
    string candidate=Path.Combine(stage,@".runtime\ux-options.json");
    byte[] bytes=File.ReadAllBytes(candidate);
    string original=Hash(ux);
    File.AppendAllText(candidate,"!");
    Expect(()=>RecoverSwitch(),"SWITCH_RECOVERY");
    Check(Hash(ux)==original,"UX_RECOVERY_SOURCE_UNCHANGED");
    File.WriteAllBytes(candidate,bytes);
 }
 // A real online-updated installation can retain the launcher pair from
 // another build with the same native ABI. Neither pair is evidence that
 // the rest of this tree matches the offline migration allowlist.
 static void MixedNativePair(int n,string originalTree){
   string zip=Path.Combine(Root,n==1121?"Stable1100.zip":"Stable1121.zip");
   if(!File.Exists(zip))return;
   string launcher=Path.Combine(Target,"Launcher.exe"),maintenance=Path.Combine(Target,"Maintenance.exe");
   var saved=File.ReadAllBytes(launcher);
   using(var stream=File.OpenRead(zip)){
     Check(Digest(stream)==(n==1121?Stable1100Archive:Stable1121Archive),"MIXED_ARCHIVE_PIN");
     stream.Position=0;
     using(var archive=new System.IO.Compression.ZipArchive(stream,System.IO.Compression.ZipArchiveMode.Read))
     using(var input=archive.GetEntry("Maintenance.exe").Open())
     using(var output=new MemoryStream()){
       input.CopyTo(output);
       var other=output.ToArray();
       File.WriteAllBytes(launcher,other);
       Expect(()=>SwitchInstall(null),"PREVIEW_CONFLICT");
       File.WriteAllBytes(maintenance,other);
     }
   }
   Check(Hash(maintenance)==(n==1121?Stable1100Exe:Stable1121Exe),"MIXED_VALID_PAIR");
   var before=Snapshot(Target,null);
   Expect(()=>SwitchInstall(null),"PREVIEW_CONFLICT");
   Check(!HasSwitchEvidence()&&System.Linq.Enumerable.SequenceEqual(before,Snapshot(Target,null)),"MIXED_TREE_PRESERVED");
   File.WriteAllBytes(launcher,saved);File.WriteAllBytes(maintenance,saved);
   Check(PackageFingerprint(Target)==originalTree,"MIXED_FIXTURE_RESTORED");
 }
 static void PublicSwitch(string orig,string prefs,string privacy,int n){
  var elapsed=System.Diagnostics.Stopwatch.StartNew();
  string files,archive,adapter;
  switch(n){
   case 0: files=BetaFiles;archive=BetaArchive;adapter="0.15.0";break;
   case 1: files=Beta1Files;archive=Beta1Archive;adapter="0.15.0";break;
   case 2: files=Beta2Files;archive=Beta2Archive;adapter="0.15.0";break;
   case 3: files=Beta3Files;archive=Beta3Archive;adapter="0.15.0";break;
   case 5: files=Beta5Files;archive=Beta5Archive;adapter="0.15.0";break;
   case 100: files=Stable100Files;archive=Stable100Archive;adapter="0.15.0";break;
   case 110: files=Stable110Files;archive=Stable110Archive;adapter="0.16.0";break;
   case 120: files=Stable120Files;archive=Stable120Archive;adapter="0.17.0";break;
   case 130: files=Stable130Files;archive=Stable130Archive;adapter="0.18.0";break;
   case 131: files=Stable131Files;archive=Stable131Archive;adapter="0.18.1";break;
   case 140: files=Stable140Files;archive=Stable140Archive;adapter="0.19.0";break;
   case 141: files=Stable141Files;archive=Stable141Archive;adapter="0.19.1";break;
   case 150: files=Stable150Files;archive=Stable150Archive;adapter="0.20.0";break;
   case 151: files=Stable151Files;archive=Stable151Archive;adapter="0.20.1";break;
   case 152: files=Stable152Files;archive=Stable152Archive;adapter="0.20.2";break;
   case 153: files=Stable153Files;archive=Stable153Archive;adapter="0.20.3";break;
   case 154: files=Stable154Files;archive=Stable154Archive;adapter="0.20.4";break;
   case 155: files=Stable155Files;archive=Stable155Archive;adapter="0.20.5";break;
   case 160: files=Stable160Files;archive=Stable160Archive;adapter="0.21.0";break;
   case 161: files=Stable161Files;archive=Stable161Archive;adapter="0.21.1";break;
   case 162: files=Stable162Files;archive=Stable162Archive;adapter="0.21.2";break;
   case 170: files=Stable170Files;archive=Stable170Archive;adapter="0.22.0";break;
   case 171: files=Stable171Files;archive=Stable171Archive;adapter="0.22.1";break;
   case 172: files=Stable172Files;archive=Stable172Archive;adapter="0.22.2";break;
   case 173: files=Stable173Files;archive=Stable173Archive;adapter="0.22.3";break;
   case 174: files=Stable174Files;archive=Stable174Archive;adapter="0.22.4";break;
   case 175: files=Stable175Files;archive=Stable175Archive;adapter="0.22.5";break;
   case 180: files=Stable180Files;archive=Stable180Archive;adapter="0.23.0";break;
   case 181: files=Stable181Files;archive=Stable181Archive;adapter="0.23.1";break;
   case 190: files=Stable190Files;archive=Stable190Archive;adapter="0.24.0";break;
   case 1100: files=Stable1100Files;archive=Stable1100Archive;adapter="0.25.0";break;
   case 1110: files=Stable1110Files;archive=Stable1110Archive;adapter="0.26.0";break;
   case 1120: files=Stable1120Files;archive=Stable1120Archive;adapter="0.27.0";break;
   case 1121: files=Stable1121Files;archive=Stable1121Archive;adapter="0.27.1";break;
   default:throw new Exception("LAB_UNKNOWN_VERSION");
  }
  bool stable=n>=100,thinkingSupported=n>=110,liveSupported=n>=120,uxSupported=n>=150;
  string tail=n==0?"":n.ToString(),zip=Path.Combine(Root,(stable?"Stable":"Beta")+tail+".zip");
  string prior=(stable?"stable":"beta")+tail;
  if(!File.Exists(zip))return;
  string runtime=Path.GetDirectoryName(prefs),safe=Path.Combine(runtime,"SAFE"),cache=Path.Combine(runtime,"overview-cache.json");
  string links=Path.Combine(Target,@"backups\links\state.json"),state=Path.Combine(Target,"current.json");
  string fresh=PackageFingerprint(Target),icons=Hash(orig),receipt=Hash(links);
  Check(Hash(zip)==archive,"ARCHIVE_PIN");
  string initialized=Path.Combine(runtime,"privacy.initialized");
  File.WriteAllText(initialized,"");
  File.WriteAllText(prefs,"{\"version\":1,\"settings\":{\"enabled\":false,\"position\":\"left\"}}");
  string updates=Path.Combine(Target,"updates.json");
  File.WriteAllText(privacy,Grant);File.WriteAllText(cache,"not portable");File.WriteAllText(updates,"legacy");
  string thinking=Path.Combine(runtime,"thinking-options.json"),agents=Path.Combine(runtime,"agent-options.json");
  string script=Path.Combine(Target,"versions",adapter,"src","runner.mjs");
  // Development builds may share an adapter number with the last release.
  // Match the actual program bytes in that case, in addition to both tree pins.
  string currentScript=Path.Combine(Target,@"versions\0.30.0\src\runner.mjs");
  string currentHash=Hash(currentScript);
  if(thinkingSupported){
    string prefix="{\"version\":1,\"baseSha256\":\""+Hash(prefs)+"\",";
    File.WriteAllText(thinking,prefix+"\"playfulThinking\":false,\"thinkingLanguage\":\"en\",\"thinkingInterval\":\"4\",\"thinkingMode\":\"append\",\"thinkingCustom\":\"fixture\"}");
    File.WriteAllText(agents,prefix+"\"includeAgents\":false,\"agentLive\":false}");
    Check(HasLiveAgentOption(Target),"SAVED_LIVE_OPT_OUT");
    if(n==110){
      var before=Snapshot(Target,null);
      Expect(()=>SwitchInstall(zip),"AGENT_LIVE_DOWNGRADE");
      Check(!HasSwitchEvidence()&&System.Linq.Enumerable.SequenceEqual(before,Snapshot(Target,null)),"DOWN_KEEP_LIVE_AGENT_OPTION");
      File.WriteAllText(agents,prefix+"\"includeAgents\":false}");
      Check(!HasLiveAgentOption(Target),"COMPATIBLE_AGENT_SETTINGS");
    }
  }
  if(n==100){
    Check(!HasThinkingOptions(Target),"NO_THINKING_SLOT");
    File.WriteAllText(thinking,"preserve before downgrade");
    using(File.Open(thinking,FileMode.Open,FileAccess.Read,FileShare.None))
      Check(HasThinkingOptions(Target),"THINKING_PATH_ONLY");
    var before=Snapshot(Target,null);
    Expect(()=>SwitchInstall(zip),"THINKING_DOWNGRADE");
    Check(!HasSwitchEvidence()&&System.Linq.Enumerable.SequenceEqual(before,Snapshot(Target,null)),"DOWN_KEEP_THINKING");
    File.Delete(thinking);
  }
  string ux=Path.Combine(runtime,"ux-options.json");
  Check(!HasUxOptions(Target),"NO_UX_SLOT");
  if(n==141){
    Directory.CreateDirectory(ux);
    Expect(()=>HasUxOptions(Target),"UNEXPECTED_FILES");
    Directory.Delete(ux);
    File.WriteAllBytes(ux,new byte[8192]);
    Check(HasUxOptions(Target),"UX_MAX");
    File.AppendAllText(ux,"!");
    Expect(()=>HasUxOptions(Target),"IMPORT_INVALID");
    Expect(()=>SwitchInstall(zip),"IMPORT_INVALID");
    Check(!HasSwitchEvidence()&&new FileInfo(ux).Length==8193,"UX_INVALID_UNTOUCHED");
  }
  if(uxSupported){
    if(n==180||n==181){
      // Distinct units force at least one explicit field regardless of locale.
      WriteUxFixture(ux,prefs,n,",\"budgetCurrency\":\"CNY\",\"subFeeCurrency\":\"USD\"");
      var before=Snapshot(Target,null);
      Expect(()=>SwitchInstall(zip),"CURRENCY_DOWNGRADE");
      Check(!HasSwitchEvidence()&&System.Linq.Enumerable.SequenceEqual(before,Snapshot(Target,null)),prior+"_KEEP_CURRENCY");
    }
    // Downgrading across the introduction of Keke or its size option must
    // preserve the source until the incompatible preferences are reset.
    if(n==162||n==170){
      WriteUxFixture(ux,prefs,n==162?170:171);
      var before=Snapshot(Target,null);
      Expect(()=>SwitchInstall(zip),"KEKE_DOWNGRADE");
      Check(!HasSwitchEvidence()&&System.Linq.Enumerable.SequenceEqual(before,Snapshot(Target,null)),prior+"_KEEP_KEKE");
    }
    if(n>=190){
      File.WriteAllText(Path.Combine(runtime,"pricing-options.json"),"{\"version\":1,\"baseSha256\":\""+Hash(prefs)+
        "\",\"currency\":\"USD\",\"priceUpdates\":false}");
      WriteUxFixture(ux,prefs,n,",\"budgetCurrency\":\"CNY\",\"subFeeCurrency\":\"USD\"");
    }else WriteUxFixture(ux,prefs,n);
  }
  else{
    File.WriteAllText(ux,"preserve before downgrade");
    using(File.Open(ux,FileMode.Open,FileAccess.Read,FileShare.None))
      Check(HasUxOptions(Target),"UX_PATH_ONLY");
    var uxBefore=Snapshot(Target,null);
    Expect(()=>SwitchInstall(zip),"UX_DOWNGRADE");
    Check(!HasSwitchEvidence()&&System.Linq.Enumerable.SequenceEqual(uxBefore,Snapshot(Target,null)),"DOWN_KEEP_UX");
    File.Delete(ux);
  }
  // Both builds register as DexGraft. A switch must not rewrite a valid key.
  MockStore.FailSwitch=true;
  Interrupted("published",()=>SwitchInstall(zip));
  Check(SwitchRecord.ReadPreparation().Prior==prior&&SwitchRecord.Read(Pending).Prior==prior,"BETA_RECEIPTS");
  if(n==141){
    var changed=SwitchRecord.Read(Pending);
    changed.New=System.Linq.Enumerable.ToArray(System.Linq.Enumerable.Concat(changed.New,new[]{".runtime/ux-options.json "+Digest("{}")+" "+new string('a',24)}));
    Expect(()=>ValidatePair(changed),"SWITCH_RECOVERY");
  }
  if(uxSupported)CheckStagedUx(SwitchRecord.Read(Pending).Stage,ux);
  Interrupted("moved",()=>RecoverSwitch());
  Check(!Directory.Exists(Target)&&PackageFingerprint(Recovery)==fresh,"BETA_GAP");
  Check(RecoverSwitch()=="down"&&RecoverSwitch()=="none"&&ExistingSetup()==prior&&
        PackageFingerprint(Target)==files&&Registration(null)==CurrentName&&!File.Exists(initialized),"BETA_DOWN");
  Check(File.Exists(safe)&&!File.Exists(privacy)&&!File.Exists(cache)&&!File.Exists(updates)&&File.ReadAllText(prefs).Contains("\"enabled\": false"),"BETA_DATA");
  Check(Hash(orig)==icons&&Hash(links)==receipt,"BETA_LINKS");
  if(n>=1100)MixedNativePair(n,files);
  if(uxSupported)CheckUxFixture(ux,prefs,n,"UX_DOWNGRADE_COMPATIBLE");
  if(thinkingSupported)CheckStablePrefs(thinking,agents,liveSupported,prior+"_COMPATIBLE_PREFERENCES");
  if(stable){
    string flag=Path.Combine(Target,"installed.flag");
    Check(File.ReadAllText(flag)=="0.15.0"&&File.Exists(script)&&
      (Same(script,currentScript)?Hash(script)!=currentHash:!File.Exists(currentScript)),prior+"_IDENTITY");
    MockStore.Entry.SetValue("DisplayVersion",n>=153?"0.30.0":n==152?"0.20.3":n==151?"0.20.2":n==150?"0.20.1":n==141?"0.20.0":n==140?"0.19.1":n==131?"0.19.0":n==130?"0.18.1":n==120?"0.18.0":n==110?"0.17.0":"0.16.0");
    Expect(()=>SwitchInstall(null),"INSTALL_CONFLICT");
    MockStore.Entry.SetValue("DisplayVersion",Version);
    foreach(string blocked in new[]{"boot.pid","updates.lock",@".runtime\active.lock"}){
      string path=Path.Combine(Target,blocked);
      File.WriteAllText(path,"1");
      Expect(()=>SwitchInstall(null),"MANAGER_BUSY");
      Check(File.ReadAllText(path)=="1"&&!HasSwitchEvidence(),prior+"_LOCK");
      File.Delete(path);
    }
  }
  Expect(()=>SwitchInstall(zip),"PREVIEW_CONFLICT");
  MockStore.FailSwitch=false;
  MockStore.Entry.SetValue("DisplayName",PriorName);Expect(()=>SwitchInstall(null),"INSTALL_CONFLICT");
  MockStore.Entry.SetValue("DisplayName",CurrentName);
  foreach(string file in new[]{state,script,Path.Combine(Target,"Launcher.exe")}){
    byte[] valid=File.ReadAllBytes(file);
    File.AppendAllText(file,"!");
    Expect(()=>SwitchInstall(null),"PREVIEW_CONFLICT");
    Check(!HasSwitchEvidence()&&new FileInfo(file).Length==valid.Length+1,"BETA_MODIFIED_UNTOUCHED");
    File.WriteAllBytes(file,valid);
  }
  running=true;Expect(()=>SwitchInstall(null),"DESKTOP_RUNNING");running=false;
  if(n==3||n==5||stable){
    // A pending online payload is not part of a pinned predecessor.
    // A manual upgrade must stop before writing a receipt or removing it.
    string online=Path.Combine(Target,"online"),payload=Path.Combine(online,Guid.NewGuid().ToString()+".pkg");
    Directory.CreateDirectory(online);
    File.WriteAllText(payload,"pending fixture");
    var before=Snapshot(Target,null);
    Expect(()=>SwitchInstall(null),"PREVIEW_CONFLICT");
    Check(!HasSwitchEvidence()&&System.Linq.Enumerable.SequenceEqual(before,Snapshot(Target,null)),"BETA_PENDING_PRESERVED");
    File.Delete(payload);Directory.Delete(online);
  }
  string policy=n>=2?Grant.Replace("\"history\":false","\"history\":true").Replace("memory","7"):Grant;
  string raw="{\"v\":2,\"entries\":[]",snapshot=raw+",\"sha256\":\""+Digest(raw+"}")+"\"}";
  File.WriteAllText(privacy,policy);File.WriteAllText(initialized,"");
  File.WriteAllText(cache,snapshot);File.WriteAllText(updates,"{\"autoCheck\":false}");
  if(n>=2){
    foreach(int age in new[]{1,8}){
      var date=DateTime.UtcNow.AddDays(-age).ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'",System.Globalization.CultureInfo.InvariantCulture);
      string prefix="{\"v\":2,\"firstWrite\":\""+date;
      string data=prefix+"\",\"firstWriteHash\":\""+Digest(prefix)+"\",\"entries\":[]";
      File.WriteAllText(cache,data+",\"sha256\":\""+Digest(data+"}")+"\"}");
      Check(KeepOverview(runtime)==(age<7),"DATED_CACHE_EXPIRY");
    }
    File.WriteAllText(cache,snapshot);
  }
  File.SetLastWriteTimeUtc(cache,DateTime.UtcNow.AddDays(-8));
  Check(!KeepOverview(runtime),"EXPIRED_CACHE");
  File.SetLastWriteTimeUtc(cache,DateTime.UtcNow.AddDays(-1));
  DateTime stamp=File.GetLastWriteTimeUtc(cache);
  Check(KeepOverview(runtime)==(n>=2),"DISK_HISTORY_POLICY");
  // Simulate a preference left by a newer adapter after an online rollback.
  if(n==141)WriteUxFixture(ux,prefs);
  MockStore.FailSwitch=true;
  Interrupted("published",()=>SwitchInstall(null));
  Check(SwitchRecord.ReadPreparation().Prior==prior&&SwitchRecord.Read(Pending).Prior==prior,"BETA_UP_RECEIPTS");
  string staged=Path.Combine(SwitchRecord.Read(Pending).Stage,@".runtime\privacy.json");
  if(n==141||uxSupported)CheckStagedUx(SwitchRecord.Read(Pending).Stage,ux);
  Check(File.ReadAllText(staged)==policy,"BETA_STAGED_POLICY");
  File.AppendAllText(staged,"!");
  Expect(()=>RecoverSwitch(),"SWITCH_RECOVERY");
  Check(File.ReadAllText(privacy)==policy,"BETA_KEEP_ORIGINAL_POLICY");
  File.WriteAllText(staged,policy);
  Interrupted("placed",()=>RecoverSwitch());
  Check(PackageFingerprint(Recovery)==files&&PackageFingerprint(Target)==fresh,"BETA_PLACED");
  Check(RecoverSwitch()=="up"&&RecoverSwitch()=="none"&&ExistingSetup()=="current"&&Registration(null)==CurrentName,"BETA_UP");
  MockStore.FailSwitch=false;
  Check(File.Exists(safe)&&File.ReadAllText(privacy)==policy&&File.Exists(initialized)&&File.ReadAllText(prefs).Contains("\"position\": \"left\""),"BETA_UP_DATA");
  Check(File.ReadAllText(updates)=="{\"autoCheck\":false}","UPDATE_PREFERENCES");
  Check(n>=2?File.ReadAllText(cache)==snapshot&&File.GetLastWriteTimeUtc(cache)==stamp:!File.Exists(cache),"RETAIN_ELIGIBLE_CACHE_ONLY");
  Check(Hash(orig)==icons&&Hash(links)==receipt&&!HasSwitchEvidence()&&!Directory.Exists(Recovery),"BETA_UP_LINKS");
  if(stable)Check(Hash(currentScript)==currentHash&&(Same(script,currentScript)||!File.Exists(script))&&
    File.ReadAllText(Path.Combine(Target,"installed.flag"))=="0.15.0"&&
    (string)MockStore.Entry.GetValue("DisplayVersion","")=="0.15.0",prior+"_NEW_ADAPTER_SAME_INSTALL");
  Check(HasUxOptions(Target)==(n==141||uxSupported),"UX_OPTIONAL_AFTER_SWITCH");
  if(n==141||uxSupported){
    CheckUxFixture(ux,prefs,n,"UX_UPGRADE");
    File.Delete(ux);
  }
  if(thinkingSupported){
    CheckStablePrefs(thinking,agents,liveSupported,prior+"_UP_PREFERENCES");
    // Do not carry a v1.2 opt-out into the separate R1 rollback scenario.
    File.Delete(thinking);
    if(liveSupported)File.Delete(agents);
  }
  Console.WriteLine("PASS "+prior+" full upgrade and downgrade, pinned files, interrupted resume, preferences, preserved opt-outs and unchanged registration.");
  Console.WriteLine("[timing] native "+prior+" "+elapsed.ElapsedMilliseconds+"ms");
 }
 static void EnglishMenuPreflight(string orig,string initial){
  string menu=Path.Combine(Root,@"Programs\Codex Powertools"),plain=Path.Combine(menu,"Normal Launch.lnk"),
    maintenance=Path.Combine(menu,"Maintenance & Updates.lnk");
  var source=Snapshot(Target,null);
  string icons=Hash(orig),launch=Hash(plain),maint=Hash(maintenance);
  // Detect from the receipt even if the OS language changed after setup.
  MenuLanguage="zh-CN";
  CheckEnvironment(Target);
  Expect(()=>CheckEnvironment(Target,true),"LINK_DOWNGRADE_LANGUAGE");
  foreach(string name in new[]{"R1.zip","Beta.zip","Beta1.zip","Beta2.zip","Beta3.zip","Beta5.zip","Stable100.zip","Stable110.zip","Stable120.zip","Stable130.zip","Stable131.zip","Stable140.zip","Stable141.zip","Stable150.zip","Stable151.zip","Stable152.zip","Stable153.zip","Stable154.zip","Stable155.zip","Stable160.zip","Stable161.zip","Stable162.zip","Stable170.zip","Stable171.zip","Stable172.zip","Stable173.zip","Stable174.zip","Stable175.zip","Stable180.zip","Stable181.zip","Stable190.zip","Stable1100.zip","Stable1110.zip","Stable1120.zip","Stable1121.zip"}){
   string zip=Path.Combine(Root,name);
   if(File.Exists(zip))Expect(()=>SwitchInstall(zip),"LINK_DOWNGRADE_LANGUAGE");
  }
  Check(!HasSwitchEvidence()&&System.Linq.Enumerable.SequenceEqual(source,Snapshot(Target,null))&&
    Registration(null)==CurrentName&&Hash(orig)==icons&&Hash(plain)==launch&&Hash(maintenance)==maint,"ENGLISH_MENU_PRESERVED");
  Call(Target,"restore");
  Check(Hash(orig)==initial&&!File.Exists(plain)&&!File.Exists(maintenance),"ENGLISH_MENU_RESTORED");
  CheckEnvironment(Target,true);
  // Exercise unchanged legacy-format receipts through all historical switches.
  Call(Target,"apply","1","1");
  CheckEnvironment(Target,true);
  Check(Hash(orig)!=initial&&File.Exists(Path.Combine(menu,"普通启动.lnk"))&&
    File.Exists(Path.Combine(menu,"维护与更新.lnk")),"LEGACY_MENU_READY");
  Console.WriteLine("PASS English menu downgrade blocked before preparation; restore and legacy receipts accepted.");
 }
 static void CheckMigratedSet(string runtime,string label){
   Check(Prefs.Length==11&&Array.IndexOf(Prefs,"ux-options.json")>=0&&Array.IndexOf(Prefs,"tasks.json")>=0&&Array.IndexOf(Prefs,"thinking-options.json")>=0,label+"_SCHEMA");
   foreach(string name in Prefs)Check(File.Exists(Path.Combine(runtime,name))==(name!="tasks.json"&&name!="thinking-options.json"&&name!="ux-options.json"),label+"_"+name);
 }
 static void NativeSwitch(string orig,string prefs,string privacy){
  string zip=Path.Combine(Root,"R1.zip");
  Check(ExistingSetup()=="current","PIN_CURRENT");
  Expect(()=>SwitchInstall(null),"PREVIEW_CONFLICT");
  string bad=Path.Combine(Root,"wrong.zip");File.WriteAllText(bad,"do not execute");
  Expect(()=>SwitchInstall(bad),"INTEGRITY");
  Directory.CreateDirectory(Recovery);
  Expect(()=>ExistingSetup(),"SWITCH_RECOVERY");
  Directory.Delete(Recovery,false);
  foreach(int n in new[]{1121,1120,1110,1100,190,181,180,175,174,173,172,171,170,162,161,160,155,154,153,152,151,150,141,0,1,2,3,5,100,110,120,130,131,140})PublicSwitch(orig,prefs,privacy,n);
  if(!File.Exists(zip)){Console.WriteLine("Native switch skipped: supply -R1Zip to run the historical archive checks.");return;}
  string runtime=Path.GetDirectoryName(prefs),safe=Path.Combine(runtime,"SAFE"),active=Path.Combine(runtime,"active.lock");
  string cache=Path.Combine(runtime,"overview-cache.json"),state=Path.Combine(Target,"current.json");
  string links=Path.Combine(Target,@"backups\links\state.json");
  string fresh=PackageFingerprint(Target),icons=Hash(orig),receipt=Hash(links);
  string seed="{\"version\":1,\"settings\":{\"enabled\":false,\"position\":\"left\"}}";
  File.WriteAllText(privacy,Grant);
  File.WriteAllText(cache,"do not import");
  File.WriteAllText(prefs,seed);
  Check(Hash(zip)==R1Archive,"PIN_R1");
  File.WriteAllText(active,"1");Expect(()=>SwitchInstall(zip),"MANAGER_BUSY");File.Delete(active);
  using(File.Open(prefs,FileMode.Open,FileAccess.Read,FileShare.None))Expect(()=>SwitchInstall(zip),"MANAGER_BUSY");
  running=true;Expect(()=>SwitchInstall(zip),"DESKTOP_RUNNING");running=false;
  File.WriteAllText(prefs,"{}");Expect(()=>SwitchInstall(zip),"IMPORT_INVALID");
  File.WriteAllText(prefs,seed);
  MockStore.FailSwitch=true;Expect(()=>SwitchInstall(zip),"REGISTRATION_FAILED");MockStore.FailSwitch=false;
  Check(File.ReadAllText(privacy)==Grant&&File.ReadAllText(cache)=="do not import"&&File.ReadAllText(prefs)==seed,"DOWN_ROLLBACK_DATA");
  Check(PackageFingerprint(Target)==fresh&&Hash(orig)==icons&&Hash(links)==receipt&&!Directory.Exists(Recovery),"DOWN_ROLLBACK_PROGRAM");
  SwitchInstall(zip);
  Check(ExistingSetup()=="upgrade"&&PackageFingerprint(Target)==R1Files,"DOWN_R1_EXACT");
  Check((string)MockStore.Entry.GetValue("DisplayName","")==PriorName,"DOWN_KEY");
  Check(File.Exists(safe)&&!File.Exists(privacy)&&!File.Exists(cache),"DOWN_SAFE");
  Check(Hash(links)==receipt&&Hash(orig)==icons,"DOWN_IDENTITY");
  CheckMigratedSet(runtime,"DOWN_PREF");
  Check(File.ReadAllText(prefs)!=seed&&File.ReadAllText(prefs).Contains("\"enabled\": false"),"DOWN_REBUILT");
  Expect(()=>SwitchInstall(zip),"PREVIEW_CONFLICT");
  string valid=File.ReadAllText(state);File.AppendAllText(state," ");
  Expect(()=>SwitchInstall(null),"PREVIEW_CONFLICT");
  File.WriteAllText(state,valid);
  string originalScript=Path.Combine(Target,@"versions\0.15.0\src\runner.mjs");
  byte[] adapter=File.ReadAllBytes(originalScript);File.AppendAllText(originalScript,"\n");
  Expect(()=>SwitchInstall(null),"PREVIEW_CONFLICT");
  File.WriteAllBytes(originalScript,adapter);
  string foreign=Path.Combine(Target,"keep.txt");File.WriteAllText(foreign,"keep");
  Expect(()=>SwitchInstall(null),"UNEXPECTED_FILES");Check(File.ReadAllText(foreign)=="keep","NO_FOREIGN_DELETE");File.Delete(foreign);
  byte[] managed=File.ReadAllBytes(orig);File.AppendAllText(orig,"edited");
  Expect(()=>SwitchInstall(null),"LINK_CHANGED");
  Check(Hash(orig)!=icons&&Hash(links)==receipt&&PackageFingerprint(Target)==R1Files,"NO_CHANGED_LINK_OVERWRITE");
  File.WriteAllBytes(orig,managed);
  File.WriteAllText(cache,"do not migrate");
  MockStore.FailSwitch=true;Expect(()=>SwitchInstall(null),"REGISTRATION_FAILED");MockStore.FailSwitch=false;
  MockStore.FailAfter=true;Expect(()=>SwitchInstall(null),"POST_WRITE_FAILURE");
  Check(PackageFingerprint(Target)==R1Files&&File.Exists(cache)&&File.Exists(safe)&&Hash(orig)==icons&&Hash(links)==receipt,"UP_ROLLBACK");
  Check((string)MockStore.Entry.GetValue("DisplayName","")==PriorName&&!Directory.Exists(Recovery),"UP_ROLLBACK_KEY");
  SwitchInstall(null);
  Check(ExistingSetup()=="current"&&PackageFingerprint(Target)==fresh,"UP_EXACT");
  Check((string)MockStore.Entry.GetValue("DisplayName","")==CurrentName,"UP_KEY");
  Check(File.Exists(safe)&&!File.Exists(privacy)&&!File.Exists(cache),"UP_NO_CONSENT");
  Check(Hash(links)==receipt&&Hash(orig)==icons,"UP_LINKS");
  CheckMigratedSet(runtime,"UP_PREF");
  Check(File.ReadAllText(prefs).Contains("\"position\": \"left\""),"UP_REBUILT");
  Check(!Directory.Exists(Recovery)&&Directory.GetDirectories(Root,"App-*").Length==0,"NO_RETIRED");
  Expect(()=>SwitchInstall(null),"PREVIEW_CONFLICT");
  PreviousPreview("Previous","0a93462f85ab16be1a2e9f6e1b1faefc1ebb239bc88d63007faa49f97ef01aa0","0.15.0.3");
  PreviousPreview("Previous4","__PREVIOUS4__","0.15.0.4");
  PreviousPreview("Previous5","__PREVIOUS5__","0.15.0.5");
  MockStore.FailSwitch=true;
  Interrupted("reverse-gap",()=>SwitchInstall(zip));
  MockStore.FailSwitch=false;
  Check(!Directory.Exists(Target)&&File.Exists(Reverting),"REVERSE_GAP");
  Interrupted("reverse-back",()=>RecoverSwitch());
  Interrupted("trimming",()=>RecoverSwitch());
  Check(RecoverSwitch()=="reverted"&&ExistingSetup()=="current"&&Hash(orig)==icons&&Hash(links)==receipt,"REVERSED");
  CrashChain(zip,orig,prefs,privacy,cache);
  CrashChain(null,orig,prefs,privacy,cache);
  ProcessRecovery(orig,prefs,privacy,cache);
  Console.WriteLine("PASS R1 full switch in both directions, integrity, busy host, import, backup and rollback.");
 }
 static void InitLabRoot(){
  Root=Path.GetDirectoryName(System.Reflection.Assembly.GetExecutingAssembly().Location);
  Check(Path.GetFileName(Root).StartsWith("NativeLab-"),"ROOT_NAME");
  Target=Here=Path.Combine(Root,"App");Me=Path.Combine(Here,"Maintenance.exe");LabTemp=Path.Combine(Root,"Temp");
  Guard(Root);
  Check(Path.GetFileName(Path.GetDirectoryName(Root)).Equals("work",StringComparison.OrdinalIgnoreCase),"WORK_SCOPE");
 }
 static void RunLab(){
  Expect(()=>Guard(Path.Combine(Root,@"Redirect\child")),"UNSAFE_DIRECTORY");
  Expect(()=>HasUxOptions(Path.Combine(Root,"Redirect")),"UNSAFE_DIRECTORY");
  Expect(()=>HasCurrencyOption(Path.Combine(Root,"Redirect")),"UNSAFE_DIRECTORY");
  string moneyHome=Path.Combine(Root,"Money"),moneyDir=Path.Combine(moneyHome,".runtime");
  Directory.CreateDirectory(moneyDir);
  string moneyFile=Path.Combine(moneyDir,"ux-options.json");
  Check(!HasCurrencyOption(moneyHome),"NO_CURRENCY_OVERRIDE");
  foreach(string key in new[]{"budgetCurrency","subFeeCurrency"})foreach(bool previous in new[]{false,true}){
    string saved="{\"budgetAmount\":\"\",\"subFee\":\"\",\""+key+"\":\"CNY\"}";
    if(previous)saved="{\"previous\":"+saved+"}";
    File.WriteAllText(moneyFile,saved);
    foreach(int old in new[]{150,162,170,175,180,181}){
      Expect(()=>CheckUxDowngrade(moneyHome,old,false),"CURRENCY_DOWNGRADE");
      Expect(()=>CheckUxDowngrade(moneyHome,old,true),"SWITCH_RECOVERY");
    }
    foreach(int compatible in new[]{182,190,200,1100,1110,1120,1121}){
      CheckUxDowngrade(moneyHome,compatible,false);
      CheckUxDowngrade(moneyHome,compatible,true);
    }
    Check(File.ReadAllText(moneyFile)==saved,"KEEP_CURRENCY_SOURCE");
  }
  File.Delete(moneyFile);Directory.Delete(moneyDir,false);Directory.Delete(moneyHome,false);
  Console.WriteLine("PASS separate currencies, blank amounts and previous slot: block through v1.8.1, preserve for v1.9.0 through v1.12.1.");
  var data=new FindData{Attributes=FileAttributes.ReparsePoint|FileAttributes.Directory};
  for(uint i=0;i<16;i++){
    data.ReparseTag=0x9000001au|(i<<12);
    Check(CloudDirectory(data),"CLOUD_DIRECTORY");
  }
  foreach(uint tag in new uint[]{0,0xa000000c,0xa0000003,0x9000001b,0x90001018,0x9000ffff}){
    data.ReparseTag=tag;Check(!CloudDirectory(data),"REJECT_UNTRUSTED_TAG");
  }
  data.ReparseTag=0x9000001au;
  data.Attributes=FileAttributes.ReparsePoint;Check(!CloudDirectory(data),"REJECT_CLOUD_FILE");
  data.Attributes=FileAttributes.Directory;Check(!CloudDirectory(data),"REJECT_STALE_TAG");
  var orig=Path.Combine(Root,@"Desktop\ChatGPT.lnk");string initial=Hash(orig);
  var prefs=Path.Combine(Target,@".runtime\settings.json");
  capable=false;
  Expect(()=>Install(true,true,""),"UNSUPPORTED_HOST");
  Check(!Directory.Exists(Target)&&MockStore.Entry==null,"NO_PACKAGE");
  capable=true;
  MockStore.Fail=true;
  Expect(()=>Install(true,true,""),"REGISTRATION_FAILED");
  Check(!Directory.Exists(Target)&&Hash(orig)==initial&&MockStore.Entry==null,"UNDO_INSTALL");
  MockStore.Fail=false;
  MenuLanguage="en-US";
  Install(true,true,"");
  Check(Hash(orig)!=initial&&MockStore.Entry!=null,"INSTALLED");
  Check((string)MockStore.Entry.GetValue("InstallLocation","")==Target,"REGISTERED");
  Check((string)MockStore.Entry.GetValue("DisplayName","")=="DexGraft","DISPLAY_NAME");
  Check((string)MockStore.Entry.GetValue("DisplayVersion","")==Version,"BASE_VERSION");
  Expect(()=>Install(false,false,""),"INSTALL_CONFLICT");
  Check(File.Exists(Path.Combine(Target,"installed.flag"))&&MockStore.Entry!=null,"NO_OVERLAY");
  foreach(var doc in new[]{"LICENSE","PRIVACY.md","THIRD_PARTY_NOTICES.md",@"licenses\Node-LICENSE.txt",@"licenses\Node-extra.txt",@"licenses\agy-powertools-LICENSE.txt"}){
    Check(new FileInfo(Path.Combine(Target,doc)).Length>0,"DOCUMENT");
  }
  var custom=Path.Combine(Target,@"licenses\personal-license.txt");File.WriteAllText(custom,"keep");
  Expect(()=>Remove(false),"UNEXPECTED_FILES");Check(File.Exists(custom),"KEEP_UNKNOWN_NOTICE");File.Delete(custom);
  Check(Directory.GetFiles(Path.Combine(Root,"Startup"),"*.lnk").Length==1,"LOGIN");
  Directory.CreateDirectory(Path.GetDirectoryName(prefs));
  File.WriteAllText(prefs,"{}");
  var privacy=Path.Combine(Target,@".runtime\privacy.json");
  NativeLanguage(privacy);
  EnglishMenuPreflight(orig,initial);
  NativeSwitch(orig,prefs,privacy);
  // Signed online payloads and retained program backups may be present on
  // uninstall. Never classify unrelated files or user state as a backup.
  string online=Path.Combine(Target,"online");
  Directory.CreateDirectory(online);
  string j=Path.Combine(online,"switch.json"),m=Path.Combine(Target,"powertools.json"),p=Path.Combine(Target,"Maintenance.exe");
  File.WriteAllText(j,"fixture");
  File.Move(m,m+".test");File.Move(p,p+".test");
  Check(OnlinePending(Target)&&ExistingSetup()=="online","ONLINE_BEFORE_MISSING_PROGRAM");
  MockStore.Entry.SetValue("InstallLocation",Root);
  Expect(()=>ExistingSetup(),"INSTALL_CONFLICT");
  MockStore.Entry.SetValue("InstallLocation",Target);
  File.Move(p+".test",p);File.Move(m+".test",m);
  Check(File.ReadAllText(j)=="fixture","ONLINE_NO_MUTATION");
  File.Delete(j);
  Check(!OnlinePending(Target)&&ExistingSetup()=="current","ONLINE_CLEAR");
  string backup=Path.Combine(online,"backup-"+Guid.NewGuid().ToString());
  Directory.CreateDirectory(Path.Combine(backup,@"versions\0.15.0\src"));
  File.WriteAllText(Path.Combine(backup,@"versions\0.15.0\src\runner.mjs"),"fixture");
  File.WriteAllText(Path.Combine(online,Guid.NewGuid().ToString()+".pkg"),"fixture");
  File.WriteAllText(Path.Combine(online,Guid.NewGuid().ToString()+".pkg.tmp"),"fixture");
  File.WriteAllText(Path.Combine(Target,@".runtime\switch-error.json"),"{}");
  File.WriteAllText(Path.Combine(Target,@".runtime\switch-error.json."+Guid.NewGuid().ToString()+".tmp"),"{}");
  File.WriteAllText(Path.Combine(online,"worker-"+new string('a',64)+".exe"),"fixture");
  foreach(string file in new[]{Path.Combine(online,"switch.json"),Path.Combine(backup,"updates.json"),Path.Combine(backup,"my-file.txt"),
      Path.Combine(online,new string('a',36)+".pkg.tmp"),Path.Combine(online,"personal.pkg.tmp"),Path.Combine(Target,@".runtime\switch-error.json.bak")}){
    File.WriteAllText(file,"keep");
    Expect(()=>Remove(false),"UNEXPECTED_FILES");
    Check(File.ReadAllText(file)=="keep","KEEP_UNKNOWN_ONLINE_FILE");
    File.Delete(file);
  }
  Inventory(Target,"",true);
  File.WriteAllText(prefs,"{}");
  string thinking=Path.Combine(Target,@".runtime\thinking-options.json");
  File.WriteAllText(thinking,"retained local preference");
  string ux=Path.Combine(Target,@".runtime\ux-options.json");
  File.WriteAllText(ux,"retained UX preference");
  File.WriteAllText(privacy,"{}");
  File.WriteAllText(Path.Combine(Target,@".runtime\privacy.initialized"),"");
  var foreign=privacy+".backup";
  File.WriteAllText(foreign,"keep");
  Expect(()=>Remove(false),"UNEXPECTED_FILES");Check(File.Exists(foreign),"KEEP_UNKNOWN_PRIVACY");File.Delete(foreign);
  var blocked=Path.Combine(Target,"must-not-delete.txt");File.WriteAllText(blocked,"keep");
  var marker=Path.Combine(Target,@"backups\links\commit.lock");
  File.WriteAllText(marker,"");
  Expect(()=>Remove(false),"UNEXPECTED_FILES");Check(File.Exists(blocked),"NO_DELETE");File.Delete(blocked);
  Check(File.Exists(marker)&&Hash(orig)!=initial,"NO_EARLY_RESTORE");
  Expect(()=>Inventory(Target,"",false),"UNEXPECTED_FILES");
  using(File.Open(marker,FileMode.Open,FileAccess.ReadWrite,FileShare.None)){
    Expect(()=>Remove(false),"LINK_BUSY");
    Check(File.Exists(marker)&&Hash(orig)!=initial,"KEEP_LIVE_LOCK");
  }
  English=true;
  LabRemove(false);
  English=false;
  Check(File.ReadAllText(prefs)=="{}"&&Hash(orig)==initial&&MockStore.Entry==null,"KEEP");
  Check(File.ReadAllText(thinking)=="retained local preference","KEEP_THINKING");
  Check(File.ReadAllText(ux)=="retained UX preference","KEEP_UX");
  File.WriteAllBytes(ux,new byte[8193]);
  Expect(()=>Install(false,false,""),"IMPORT_INVALID");
  Check(MockStore.Entry==null&&File.ReadAllText(prefs)=="{}"&&new FileInfo(ux).Length==8193,"RETAINED_UX_GUARD");
  File.WriteAllText(ux,"retained UX preference");
  Check(!File.Exists(privacy)&&!File.Exists(Path.Combine(Target,@".runtime\privacy.initialized")),"NO_RETAINED_CONSENT");
  Check(Directory.GetFiles(Path.Combine(Root,"Startup")).Length==0,"UNLINK");
  MockStore.Fail=true;
  Expect(()=>Install(true,true,""),"REGISTRATION_FAILED");
  Check(File.ReadAllText(prefs)=="{}"&&Hash(orig)==initial&&MockStore.Entry==null,"RETAINED_ROLLBACK");
  MockStore.Fail=false;
  Install(false,false,"");
  Check(File.ReadAllText(prefs)=="{}"&&Hash(orig)==initial,"REINSTALL");
  Check(File.ReadAllText(thinking)=="retained local preference","REINSTALL_THINKING");
  Check(File.ReadAllText(ux)=="retained UX preference","REINSTALL_UX");
  Check(!File.Exists(privacy),"NO_IMPLICIT_CONSENT");
  File.WriteAllText(privacy,"{}");
  LabRemove(true);
  Check(!Directory.Exists(Target)&&MockStore.Entry==null&&Hash(orig)==initial,"PURGE");
  Console.WriteLine("PASS native install, registration rollback, opt-in links, keep, reinstall and purge: "+checks+" checks.");
 }
}
}
'@
[IO.File]::WriteAllText((Join-Path $lab 'Test.cs'),$test.Replace('__LAB_NONCE__',[guid]::NewGuid().ToString('N')).Replace('__PREVIOUS4__',$previous4Hash).Replace('__PREVIOUS5__',$previous5Hash).Replace('__HASH__',$hash).Replace('__MAINT__',$maintenanceHash),[Text.UTF8Encoding]::new($true))
$links=Join-Path $PSScriptRoot '..\src\shortcuts.ps1'
if ([IO.File]::ReadAllText($links) -notmatch 'if \(\$SandboxDir\) \{ return \}') {throw 'Missing sandbox'}
Copy-Item -LiteralPath $links -Destination (Join-Path $lab 'shortcuts.ps1')
# Set culture in the disposable child only. The production script remains byte-identical.
$runner=@'
param(
    [Parameter(Mandatory=$true)][ValidateSet('zh-CN','en-US')][string]$Culture,
    [Parameter(Mandatory=$true)][string]$SandboxDir,
    [string]$HomeDir,[string]$Mode,[switch]$Reuse,[switch]$Login,[string]$SwitchReceiptRoot
)
$ErrorActionPreference='Stop'
if ($SandboxDir -ne $PSScriptRoot) { throw 'Lab sandbox required' }
[Threading.Thread]::CurrentThread.CurrentUICulture=[Globalization.CultureInfo]::GetCultureInfo($Culture)
[void]$PSBoundParameters.Remove('Culture')
& (Join-Path $PSScriptRoot 'shortcuts.ps1') @PSBoundParameters
exit $LASTEXITCODE
'@
[IO.File]::WriteAllText((Join-Path $lab 'lab-links.ps1'),$runner,[Text.UTF8Encoding]::new($true))
$exe=Join-Path $lab 'Lab.exe'
& "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /platform:x64 /r:System.IO.Compression.dll /r:System.Web.Extensions.dll "/win32manifest:$(Join-Path $PSScriptRoot '..\native\desktop.manifest')" "/resource:$bundle,bundle" "/out:$exe" /define:SETUP /define:DEXGRAFT_REVIEW /define:SWITCH_LAB @subjects (Join-Path $lab 'Test.cs') (Join-Path $PSScriptRoot 'native-process.cs')
if ($LASTEXITCODE) {throw 'Compilation failed'}
& $exe
if ($LASTEXITCODE) {throw "Native lab failed in $lab"}
Write-Output $lab
