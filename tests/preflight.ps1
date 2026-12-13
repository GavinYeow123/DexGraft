# Windows PowerShell 5.1, synthetic package, desktop and CLI. No activation.
$ErrorActionPreference = 'Stop'
Import-Module Microsoft.PowerShell.Utility
$entry = Join-Path $PSScriptRoot '..\src\windows.ps1'
$installRoot = 'C:\Powertools-Test-Package'
$desktopPath = Join-Path $installRoot 'app\ChatGPT.exe'

# These functions stand in for the installed package, executable and process list.
function Get-AppxPackage {
    param($Name)
    [pscustomobject]@{
        Name = $Name
        PackageFullName = 'PowertoolsFixture'
        PackageFamilyName = $fixtureFamily
        InstallLocation = $installRoot
        Version = $packageVersion
        Architecture = $architecture
        Status = $status
        SignatureKind = $signature
        IsDevelopmentMode = $devMode
    }
}
function Get-AppxPackageManifest {
    param($Package)
    [xml]('<Package><Applications><Application Id="App" Executable="'+$relativePath+'" EntryPoint="'+$entryPoint+'" /></Applications></Package>')
}
function Get-Item {
    param($LiteralPath)
    if ($LiteralPath -eq (Join-Path $installRoot 'app\resources\codex.exe')) {
        return [pscustomobject]@{Length=123;Attributes=0}
    }
    if ($LiteralPath -ne (Join-Path $installRoot $relativePath)) { throw 'FIXTURE_PATH' }
    [pscustomobject]@{ Name = (Split-Path -Leaf $relativePath); VersionInfo = @{ FileVersion = $fileVersion } }
}
function Get-FileHash {
    param($LiteralPath,$Algorithm)
    if ($LiteralPath -ne (Join-Path $installRoot 'app\resources\codex.exe') -or $Algorithm -ne 'SHA256') {throw 'BAD_REFERENCE'}
    [pscustomobject]@{Hash=('A'*64)}
}
function Test-Path {
    # The fixture has no execution alias. Never inspect the local alias.
    return $false
}
function Get-CimInstance {
    param($Class,$Filter)
    if ($Filter -eq "Name='codex.exe'") {
        foreach($child in $children) {
            [pscustomobject]@{ParentProcessId=$child[0];ExecutablePath=(Join-Path $env:LOCALAPPDATA ("OpenAI\Codex\bin\"+$child[1]+"\codex.exe"))}
        }
        return
    }
    if ($previous) {
        [pscustomobject]@{
            Name = 'ChatGPT.exe'
            ExecutablePath = 'C:\Fixture\OpenAI.Codex_1.0.0.0_x64__2p2nqsd0c76g0\app\ChatGPT.exe'
            CommandLine = 'ChatGPT.exe'
        }
    }
    if ($running) {
        $index=0
        foreach ($line in $lines) {
            [pscustomobject]@{
                Name = 'ChatGPT.exe'
                ExecutablePath = $desktopPath
                CommandLine = $line
                ProcessId = 1234 + $index
                ParentProcessId = 100
            }
            $index++
        }
    }
}

function Invoke-FixturePreflight {
    param($packageVersion, $fileVersion, [bool]$running = $false,
        $architecture='X64', $status='Ok', $signature='Store', [switch]$previous,
        $fixtureFamily='OpenAI.Codex_2p2nqsd0c76g0',$relativePath='app/ChatGPT.exe',
        $entryPoint='Windows.FullTrustApplication',[switch]$devMode,$children=@(),
        [switch]$hostProbe,$lines=@('ChatGPT.exe'))
    $mode=if ($hostProbe) {'host'} elseif ($children.Count) {'quotaCli'} else {'preflight'}
    $result = & $entry -Mode $mode | ConvertFrom-Json
    if ($LASTEXITCODE -eq 0 -and $hostProbe) {
        if ($result.updateRestart -isnot [bool] -or
            (($result.PSObject.Properties.Name | Sort-Object) -join ',') -ne 'architecture,capable,mainCount,running,trusted,updateRestart,version' -or
            ($result | ConvertTo-Json -Compress) -match 'fixture-opaque') { throw 'BAD_HOST_RESULT' }
        return $result.updateRestart
    }
    if ($LASTEXITCODE -eq 0 -and $mode -eq 'quotaCli') { return $result }
    if ($LASTEXITCODE -eq 0 -and $result.ready -eq $true) {
        if ($result.capabilities.activate -ne $true -or $result.capabilities.alias -ne $false) {
            throw 'BAD_CAPABILITIES'
        }
        return 'READY'
    }
    if ($LASTEXITCODE -ne 2 -or !$result.error) { throw 'UNEXPECTED_PREFLIGHT_RESULT' }
    return $result.error
}

$knownPackage = '26.1209.2770.0'
$knownFile = '159.0.8154.59'
$update='"C:\Program Files\Fixture\ChatGPT.exe" --codex-update-attempt=fixture-opaque'
function Invoke-FixtureHost {
    param($commands,[string]$signatureKind='Store',[string]$arch='X64')
    Invoke-FixturePreflight '26.1209.5187.0' $knownFile $true -hostProbe -lines $commands -signature $signatureKind -architecture $arch
}
# GitHub's Windows VMs run elevated. Exercise the real refusal first. The
# remaining cases need a synthetic standard-user identity for preflight only.
$fixturePath = $null
$simulation = $null
$principal = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    if ((Invoke-FixturePreflight $knownPackage $knownFile) -cne 'USE_STANDARD_USER') {
        throw 'EXPECTED_ADMIN_REFUSAL'
    }
    $source = [IO.File]::ReadAllText($entry)
    $role = '([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)'
    if ([regex]::Matches($source,[regex]::Escape($role)).Count -ne 1) { throw 'UNEXPECTED_ROLE_CHECK' }
    $simulation = $source.Replace($role,'$Mode -ne ''preflight'' -or $fixtureFamily -ne $family')
    $path = Join-Path ([IO.Path]::GetTempPath()) ('dexgraft-fixture-'+[guid]::NewGuid().ToString('N')+'.ps1')
}
try {
    if ($simulation) {
        $stream = [IO.File]::Open($path,'CreateNew','Write','None')
        $fixturePath = $path
        try {
            $data = [Text.Encoding]::UTF8.GetBytes($simulation)
            $stream.Write($data,0,$data.Length)
        } finally { $stream.Dispose() }
        $entry = $fixturePath
    }
[ordered]@{
    supported = Invoke-FixturePreflight $knownPackage $knownFile
    current = Invoke-FixturePreflight '26.1209.4107.0' $knownFile
    future = Invoke-FixturePreflight '30.101.100.0' '165.0.999.1'
    packageUpdate = Invoke-FixturePreflight '26.1209.2771.0' $knownFile
    binaryUpdate = Invoke-FixturePreflight $knownPackage '159.0.8154.60'
    running = Invoke-FixturePreflight $knownPackage $knownFile $true
    previous = Invoke-FixturePreflight $knownPackage $knownFile -previous
    wrongArchitecture = Invoke-FixturePreflight $knownPackage $knownFile -architecture 'Arm64'
    unhealthy = Invoke-FixturePreflight $knownPackage $knownFile -status 'Modified'
    untrusted = Invoke-FixturePreflight $knownPackage $knownFile -signature 'Developer'
    development = Invoke-FixturePreflight $knownPackage $knownFile -devMode
    wrongFamily = Invoke-FixturePreflight $knownPackage $knownFile -fixtureFamily 'OpenAI.Codex_fake'
    wrongEntry = Invoke-FixturePreflight $knownPackage $knownFile -entryPoint 'Other'
    wrongExe = Invoke-FixturePreflight $knownPackage $knownFile -relativePath 'app/Other.exe'
    renamed = Invoke-FixturePreflight $knownPackage $knownFile -relativePath 'app/Codex.exe'
    cli = Invoke-FixturePreflight $knownPackage $knownFile $true -children @(@(1234,'0123456789abcdef'),@(1234,'0123456789abcdef'),@(42,'bad'))
    ambiguous = Invoke-FixturePreflight $knownPackage $knownFile $true -children @(@(1234,'0123456789abcdef'),@(1234,'0000000000000000'))
    unrelated = Invoke-FixturePreflight $knownPackage $knownFile $true -children @(@(789,'0123456789abcdef'),@(1234,'invalid'))
    noMain = Invoke-FixturePreflight $knownPackage $knownFile -children @(@(789,'0123456789abcdef'),@(1234,'invalid'))
    restart = [ordered]@{
        bare = Invoke-FixtureHost 'ChatGPT.exe --codex-update-attempt'
        valued = Invoke-FixtureHost @($update,'ChatGPT.exe --type=renderer')
        quoted = Invoke-FixtureHost 'ChatGPT.exe "--codex-update-attempt=fixture-opaque"'
        ordinary = Invoke-FixtureHost 'ChatGPT.exe'
        similar = Invoke-FixtureHost 'ChatGPT.exe --codex-update-attempt-extra'
        suffix = Invoke-FixtureHost 'ChatGPT.exe --codex-update-attempt.other'
        empty = Invoke-FixtureHost 'ChatGPT.exe --codex-update-attempt='
        embedded = Invoke-FixtureHost 'ChatGPT.exe --other="value --codex-update-attempt more"'
        positional = Invoke-FixtureHost 'ChatGPT.exe -- --codex-update-attempt'
        unknown = Invoke-FixtureHost $update 'Developer'
        unsupported = Invoke-FixtureHost $update 'Store' 'Arm64'
        multiple = Invoke-FixtureHost @('ChatGPT.exe',$update)
        none = Invoke-FixtureHost ($update+' --type=renderer')
        childOnly = Invoke-FixtureHost @('ChatGPT.exe',($update+' --type=renderer'))
        debug = Invoke-FixtureHost ($update+' --remote-debugging-port=9222')
        malformed = Invoke-FixtureHost ($update+' --remote-debugging-port=not-a-number')
        overflow = Invoke-FixtureHost ($update+' --remote-debugging-port=999999999999999')
        address = Invoke-FixtureHost ($update+' --remote-debugging-address')
        pipe = Invoke-FixtureHost ($update+' "--remote-debugging-pipe"')
        futureFlag = Invoke-FixtureHost ($update+' --remote-debugging-unknown=true')
    }
    restored = Invoke-FixturePreflight $knownPackage $knownFile
} | ConvertTo-Json -Compress
} finally {
    if ($fixturePath) { [IO.File]::Delete($fixturePath) }
}
