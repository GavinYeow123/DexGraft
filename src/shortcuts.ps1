# Windows PowerShell 5.1. Per-user links only. No app launch, pinning, registry or shared-folder writes.
param(
    [ValidateSet('scan','apply','repair','restore','legacy','unlock')][string] $Mode='scan',
    [string] $HomeDir='',
    [switch] $Reuse,
    [switch] $Login,
    [string] $SandboxDir='',
    [string] $SwitchReceiptRoot=''
)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$WarningPreference='SilentlyContinue'
$utf8=[Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding=$utf8
$result=[ordered]@{
    ok=$false; found=0; managed=0; missing=0; changed=0; reuse=$false; login=$false
    pinned='unknown'; error=''; hasRecord=$false; adapted=0
}
$family='OpenAI.Codex_2p2nqsd0c76g0'
$appId=$family+'!App'
$explorer=Join-Path $env:SystemRoot 'explorer.exe'
$marker='Codex Powertools'
$hex='^[0-9A-F]{64}$'
$lock=$null

function Test-LinkCloudDirectory([string]$p) {
    try {
        # Match only IO_REPARSE_TAG_CLOUD through _F. The label is localized.
        $rows=@(& "$env:SystemRoot\System32\fsutil.exe" reparsepoint query $p 2>$null)
        return ($LASTEXITCODE -eq 0 -and $rows.Count -gt 0 -and $rows[0] -match '\b0x9000[0-9a-f]01a\s*$')
    } catch { return $false }
}
function Get-LinkRoot([string]$p) {
    if ($p -notmatch '^[a-z]:\\' -or $p.Substring(2).Contains(':')) { throw 'LINK_PATH' }
    $full=[IO.Path]::GetFullPath($p).TrimEnd('\')
    if ($full.Length -lt 4) { throw 'LINK_PATH' }
    # Check parents first, including inaccessible paths and dangling links.
    $ancestors=[Collections.Generic.Stack[string]]::new()
    for ($d=[IO.DirectoryInfo]::new($full); $null -ne $d; $d=$d.Parent) { $ancestors.Push($d.FullName) }
    foreach ($name in $ancestors) {
        try { $attrs=[IO.File]::GetAttributes($name) }
        catch [IO.FileNotFoundException],[IO.DirectoryNotFoundException] { continue }
        catch { throw 'LINK_REDIRECTED' }
        if (($attrs -band [IO.FileAttributes]::ReparsePoint) -and
            (!($attrs -band [IO.FileAttributes]::Directory) -or !(Test-LinkCloudDirectory $name))) { throw 'LINK_REDIRECTED' }
    }
    return $full
}
function Remove-StaleLinkLock([string]$lockFile) {
    try { $attrs=[IO.File]::GetAttributes($lockFile) }
    catch [IO.FileNotFoundException],[IO.DirectoryNotFoundException] { return }
    catch { throw 'LINK_BUSY' }
    # A live writer holds FileShare.None until DeleteOnClose. Deny all readers
    # and writers while validating and deleting an abandoned empty marker.
    $unsafe=[IO.FileAttributes]::ReparsePoint -bor [IO.FileAttributes]::Directory
    try {
        if ($attrs -band $unsafe) { throw 'LINK_BUSY' }
        $lease=[IO.File]::Open($lockFile,[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::Delete)
        try {
            if ($lease.Length -ne 0 -or ([IO.File]::GetAttributes($lockFile) -band $unsafe)) { throw 'LINK_BUSY' }
            [IO.File]::Delete($lockFile)
        } finally { $lease.Dispose() }
    } catch { throw 'LINK_BUSY' }
}
function Get-LinkHash([string]$p) {
    if ([IO.Directory]::Exists($p)) { throw 'LINK_CONFLICT' }
    if (![IO.File]::Exists($p)) { return '' }
    $item=[IO.FileInfo]::new($p)
    if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -gt 262144) {
        throw 'LINK_UNSAFE_FILE'
    }
    $sha=[Security.Cryptography.SHA256]::Create()
    try {
        $file=[IO.File]::OpenRead($p)
        try { return [BitConverter]::ToString($sha.ComputeHash($file)).Replace('-','') }
        finally { $file.Dispose() }
    } finally { $sha.Dispose() }
}
function New-LinkId { [Guid]::NewGuid().ToString('N') }
function Read-LinkJson([string]$p) {
    if (!(Get-LinkHash $p)) { return $null }
    try { return ([IO.File]::ReadAllText($p,$utf8) | ConvertFrom-Json -ErrorAction Stop) }
    catch { throw 'LINK_RECORD_INVALID' }
}
function Write-LinkJson([string]$p,$value) {
    $tmp=Join-Path $archive ((New-LinkId)+'.tmp')
    try {
        $text=ConvertTo-Json -InputObject $value -Depth 6 -Compress
        [IO.File]::WriteAllText($tmp,$text,$utf8)
        if (Get-LinkHash $p) {
            $prior=Join-Path $archive ((New-LinkId)+'.tmp')
            [IO.File]::Replace($tmp,$p,$prior)
            try { [IO.File]::Delete($prior) } catch {}
        } else { [IO.File]::Move($tmp,$p) }
    } finally { [IO.File]::Delete($tmp) }
}

function Test-LinkAlias([string]$p,[string]$bin) {
    try {
        $rows=@(& "$env:SystemRoot\System32\fsutil.exe" reparsepoint query $p 2>$null)
        if ($LASTEXITCODE -ne 0 -or $rows[0] -notmatch '0x8000001b') { return $false }
        [byte[]]$data=foreach ($row in $rows) {
            if ($row -match '^[a-f0-9]{4}:\s+((?:[a-f0-9]{2}\s+){1,16})') {
                foreach ($v in ($Matches[1].Trim() -split '\s+')) { [Convert]::ToByte($v,16) }
            }
        }
        $parts=[Text.Encoding]::Unicode.GetString($data,4,$data.Length-4).Split([char]0)
        return ($parts[0] -eq $family -and $parts[1] -eq $appId -and $parts[2] -eq $bin)
    } catch { return $false }
}
function Get-OfficialTargets {
    if ($SandboxDir) { return }
    try {
        $packages=@(Get-AppxPackage -Name OpenAI.Codex | Where-Object PackageFamilyName -EQ $family)
        if ($packages.Count -ne 1) { return }
        $pkg=$packages[0]
        if ($pkg.IsDevelopmentMode -or $pkg.Status -ne 'Ok' -or $pkg.SignatureKind -notin @('Store','System')) { return }
        $m=Get-AppxPackageManifest -Package $pkg.PackageFullName
        $app=@($m.Package.Applications.Application | Where-Object Id -EQ 'App')
        if ($app.Count -ne 1 -or $app[0].EntryPoint -ne 'Windows.FullTrustApplication') { return }
        $rel=$app[0].Executable.Replace('/','\')
        if ($rel -notmatch '^app\\(Codex|ChatGPT)\.exe$') { return }
        $bin=Join-Path $pkg.InstallLocation $rel
        if (![IO.File]::Exists($bin)) { return }
        $bin
        if ($app[0].OuterXml -match 'Alias="chatgpt-desktop\.exe"') {
            $dir=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Microsoft\WindowsApps'
            foreach ($suffix in @("$family\chatgpt-desktop.exe",'chatgpt-desktop.exe')) {
                $p=Join-Path $dir $suffix
                if ([IO.File]::Exists($p) -and (Test-LinkAlias $p $bin)) { $p }
            }
        }
    } catch {} # Shell AUMID links can still be identified if package discovery is unavailable.
}
function Test-OriginalName([string]$name) {
    return ($name -match '^(ChatGPT|Codex)([ _(-][^\\/:*?"<>|\x00-\x1f]{0,100})?\.lnk$' -and
        $name -ne 'Codex Powertools.lnk')
}
function Test-OriginalTarget($link) {
    if ($link.TargetPath -eq $explorer) {
        $expected="shell:AppsFolder\$appId"
        return ($link.Arguments -eq $expected -or $link.Arguments -eq ('"'+$expected+'"'))
    }
    return ($link.Arguments -eq '' -and $link.TargetPath -in $official)
}
function Get-LinkCandidates([string]$folder,[bool]$pinnedOnly) {
    if (![IO.Directory]::Exists($folder)) { return }
    foreach ($p in [IO.Directory]::EnumerateFiles($folder,'*.lnk')) {
        $name=[IO.Path]::GetFileName($p)
        if (!(Test-OriginalName $name) -and !($pinnedOnly -and $name -eq 'Codex Powertools.lnk')) { continue }
        try {
            $sha=Get-LinkHash $p
            if (!$sha) { continue }
            $link=$shell.CreateShortcut($p)
            if (Test-OriginalTarget $link) {
                if ($pinnedOnly) { 'official' }
                else { [pscustomobject]@{name=$name; hash=$sha; icon=$link.IconLocation} }
            } elseif ($pinnedOnly -and $link.TargetPath -eq $launcher -and !$link.Arguments) { 'enhanced' }
        } catch {} # Leave unsupported, malformed or unreadable unrelated entries alone.
    }
}

# Installer-only hint. It never runs the old script, reads settings or writes diagnostics.
function Get-LegacyDirectory {
    try {
        if ($SandboxDir) { $desktop=Get-LinkRoot (Join-Path (Get-LinkRoot $SandboxDir) 'Desktop') }
        else { $desktop=Get-LinkRoot ([Environment]::GetFolderPath('DesktopDirectory')) }
        $p=Join-Path $desktop 'ChatGPT - Powertools.lnk'
        if (!(Get-LinkHash $p)) { return '' }
        $link=(New-Object -ComObject WScript.Shell).CreateShortcut($p)
        if ($link.TargetPath -notin @("$env:SystemRoot\System32\wscript.exe","$env:SystemRoot\SysWOW64\wscript.exe")) { return '' }
        $v=$link.Arguments.Trim()
        if ($v -match '^"([^"]+)"$') { $v=$Matches[1] }
        elseif ($v -match '[\s"]') { return '' }
        if ($v -notmatch '^[a-z]:\\[^:]+\\Silent\.vbs$') { return '' }
        $previous=Get-LinkRoot ([IO.Path]::GetDirectoryName($v))
        if ($SandboxDir -and !$previous.StartsWith((Get-LinkRoot $SandboxDir)+'\',[StringComparison]::OrdinalIgnoreCase)) { return '' }
        foreach ($name in @('Silent.vbs','src\runner.mjs','.runtime\settings.json')) {
            $f=[IO.FileInfo]::new((Join-Path $previous $name))
            [void](Get-LinkRoot $f.DirectoryName)
            if (!$f.Exists -or ($f.Attributes -band [IO.FileAttributes]::ReparsePoint)) { return '' }
        }
        return $previous
    } catch { return '' }
}

# Never accept a full destination path from a receipt or the recovery journal.
function Get-LinkPath([string]$kind,[string]$name) {
    if ($kind -eq 'reuse') {
        if (!(Test-OriginalName $name)) { throw 'LINK_RECORD_INVALID' }
        return Join-Path $desktop $name
    }
    # Old receipts and pending steps have an empty name and always mean
    # the Chinese path. Resolve the other variant from constants only.
    if ($englishMenu.ContainsKey($kind) -and $name -ceq $englishMenu[$kind]) {
        return Join-Path $menu $englishMenu[$kind]
    }
    if ($name -or !$fixed.Contains($kind)) { throw 'LINK_RECORD_INVALID' }
    return $fixed[$kind]
}
function Get-LinkBlob([string]$sha) {
    if ($sha -cnotmatch $hex) { throw 'LINK_RECORD_INVALID' }
    return Join-Path $archive ($sha+'.bin')
}
function Confirm-LinkBlob([string]$sha) {
    $p=Get-LinkBlob $sha
    if ((Get-LinkHash $p) -cne $sha) { throw 'LINK_BACKUP_INVALID' }
    return $p
}
function Save-LinkBlob([string]$p,[string]$sha) {
    $dest=Get-LinkBlob $sha
    if (![IO.File]::Exists($dest)) { [IO.File]::Copy($p,$dest,$false) }
    [void](Confirm-LinkBlob $sha)
}
function Test-ManagedLink([string]$p,[string]$kind) {
    $target=if ($kind -eq 'maintenance') { $maintenance } else { $launcher }
    $arg=if ($kind -eq 'plain') { '--plain' } else { '' }
    # WScript can treat a valid .lnk outside the ANSI code page as a new
    # empty shortcut. Read Unicode paths without resolving or launching them.
    if ($p -cmatch '[^\x00-\x7f]') {
        $hash=Get-LinkHash $p
        if (!$hash) { return $false }
        $parent=Get-LinkRoot ([IO.Path]::GetDirectoryName($p))
        $folder=(New-Object -ComObject Shell.Application).NameSpace($parent)
        $item=$folder.ParseName([IO.Path]::GetFileName($p))
        if (!$item.IsLink -or ![string]::Equals($item.Path,$p,[StringComparison]::OrdinalIgnoreCase)) { return $false }
        $v=$item.GetLink
        $actual=$v.Path
        if ((Get-LinkHash $p) -cne $hash) { return $false }
    } else {
        $v=$shell.CreateShortcut($p)
        $actual=$v.TargetPath
    }
    return ($actual -eq $target -and $v.Arguments -eq $arg -and
        $v.WorkingDirectory -eq $HomeDir -and $v.Description -eq "$marker ($kind)")
}
function New-ManagedLink([string]$kind,[string]$name,[string]$original,[string]$icon) {
    $tmp=Join-Path $archive ((New-LinkId)+'.lnk')
    try {
        $link=$shell.CreateShortcut($tmp)
        $target=if ($kind -eq 'maintenance') { $maintenance } else { $launcher }
        $link.TargetPath=$target
        if ($kind -eq 'plain') { $link.Arguments='--plain' }
        $link.Description="$marker ($kind)"
        $link.WorkingDirectory=$HomeDir
        # Retain an existing local icon, never copy untrusted arguments or run-as flags.
        if ($kind -eq 'reuse' -and $icon -match '^[a-z]:\\[^:]+,\s*-?\d+$') { $link.IconLocation=$icon }
        elseif ($kind -eq 'reuse' -and $official.Count) { $link.IconLocation=$official[0]+',0' }
        else { $link.IconLocation=$target+',0' }
        $link.Save()
        if (!(Test-ManagedLink $tmp $kind)) { throw 'LINK_VERIFY_FAILED' }
        $sha=Get-LinkHash $tmp
        Save-LinkBlob $tmp $sha
        return [pscustomobject]@{kind=$kind; name=$name; hash=$sha; original=$original}
    } finally { [IO.File]::Delete($tmp) }
}
function Assert-LinkRecord($state) {
    if ($state.scope -ne $scope) { throw 'LINK_LOCATION_CHANGED' }
    if ($state.format -ne 1 -or $state.id -cnotmatch '^[a-f0-9]{32}$' -or
        $state.reuse -isnot [bool] -or $state.login -isnot [bool] -or $state.items -isnot [array] -or
        $state.ownMenu -isnot [bool] -or $state.items.Count -gt 64) { throw 'LINK_RECORD_INVALID' }
    $paths=@{}
    foreach ($entry in $state.items) {
        $p=Get-LinkPath $entry.kind $entry.name
        # Both localized names occupy a single required slot in a receipt.
        if ($englishMenu.ContainsKey($entry.kind)) { $p=$fixed[$entry.kind] }
        if ($paths.ContainsKey($p) -or $entry.hash -cnotmatch $hex) { throw 'LINK_RECORD_INVALID' }
        $paths[$p]=$true
        if ($entry.kind -eq 'reuse') {
            if (!$state.reuse -or $entry.original -cnotmatch $hex) { throw 'LINK_RECORD_INVALID' }
        } elseif ($entry.original) { throw 'LINK_RECORD_INVALID' }
    }
    if ($state.items.Count) {
        foreach ($kind in $fixed.Keys) {
            if ($paths.ContainsKey($fixed[$kind]) -ne ($kind -ne 'login' -or $state.login)) { throw 'LINK_RECORD_INVALID' }
        }
    }
}
function Get-LinkStep($entry,[string]$before,[string]$after) {
    if ($before -eq $after) { return }
    foreach ($hash in @($before,$after)) { if ($hash) { [void](Confirm-LinkBlob $hash) } }
    [pscustomobject]@{kind=$entry.kind; name=$entry.name; before=$before; after=$after}
}

# Commit each file with no-overwrite creation or atomic replacement. Check the actual file
# displaced by a replacement too, so an edit racing preflight is retained.
function Set-LinkBytes($step,[string]$expected,[string]$desired) {
    $p=Get-LinkPath $step.kind $step.name
    $parent=Get-LinkRoot ([IO.Path]::GetDirectoryName($p))
    if ($desired) { [void][IO.Directory]::CreateDirectory($parent) }
    $tmp=Join-Path $parent ((New-LinkId)+'.tmp')
    $old=Join-Path $parent ((New-LinkId)+'.tmp')
    try {
        if ($desired) {
            [IO.File]::Copy((Confirm-LinkBlob $desired),$tmp,$false)
            if ((Get-LinkHash $tmp) -ne $desired) { throw 'LINK_BACKUP_INVALID' }
        }
        if ((Get-LinkHash $p) -ne $expected) { throw 'LINK_CHANGED' }
        if (!$expected) { [IO.File]::Move($tmp,$p) }
        elseif (!$desired) { [IO.File]::Move($p,$old) }
        else { [IO.File]::Replace($tmp,$p,$old) }
        if ($expected) {
            if ((Get-LinkHash $old) -ne $expected) {
                if ($desired -and (Get-LinkHash $p) -eq $desired) { [IO.File]::Move($p,$tmp) }
                [IO.File]::Move($old,$p)
                throw 'LINK_CHANGED'
            }
            [IO.File]::Delete($old)
        }
        if ((Get-LinkHash $p) -ne $desired) { throw 'LINK_VERIFY_FAILED' }
    } finally { [IO.File]::Delete($tmp) }
}
function Undo-LinkSteps($txn) {
    if ($txn.scope -ne $scope -or $txn.steps -isnot [array] -or $txn.steps.Count -gt 128 -or
        $txn.id -cnotmatch '^[a-f0-9]{32}$') { throw 'LINK_JOURNAL_INVALID' }
    $failed=$false
    for ($i=$txn.steps.Count-1; $i -ge 0; $i--) {
        $step=$txn.steps[$i]
        try {
            $p=Get-LinkPath $step.kind $step.name
            $sha=Get-LinkHash $p
            if ($sha -eq $step.before) { continue }
            if ($sha -ne $step.after) { throw 'LINK_CHANGED' }
            Set-LinkBytes $step $step.after $step.before
        } catch { $failed=$true }
    }
    if ($failed) { throw 'LINK_RECOVERY_REQUIRED' }
}

function Invoke-LinkManager {
    $launcher=Join-Path $HomeDir 'Launcher.exe'
    $maintenance=Join-Path $HomeDir 'Maintenance.exe'
    $archive=Get-LinkRoot (Join-Path $HomeDir 'backups\links')
    # Read the original receipts even between directory renames. Shortcut
    # targets and scope are still resolved against the fixed install path.
    if ($SwitchReceiptRoot) {
        $source=Get-LinkRoot $SwitchReceiptRoot
        if ($Mode -ne 'scan' -or $source -notin @($HomeDir,($HomeDir+'-switch-recovery-v1'))) { throw 'LINK_LOCATION_CHANGED' }
        $archive=Get-LinkRoot (Join-Path $source 'backups\links')
    }
    $receipt=Join-Path $archive 'state.json'
    $journal=Join-Path $archive 'pending.json'
    $lockFile=Join-Path $archive 'commit.lock'
    if ($SandboxDir) {
        $sandbox=Get-LinkRoot $SandboxDir
        if (!$HomeDir.StartsWith($sandbox+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'LINK_SANDBOX' }
    } elseif ($Mode -ne 'scan') {
        $user=[Security.Principal.WindowsIdentity]::GetCurrent()
        if (([Security.Principal.WindowsPrincipal]$user).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
            throw 'USE_STANDARD_USER'
        }
    }
    # Offline recovery can run while both sets of program files are incomplete.
    # It must not create folders, touch shortcuts, or use an alternate receipt root.
    if ($Mode -eq 'unlock') { Remove-StaleLinkLock $lockFile; return }
    if ($SandboxDir) {
        $desktop=Get-LinkRoot (Join-Path $sandbox 'Desktop')
        $programs=Get-LinkRoot (Join-Path $sandbox 'Programs')
        $startup=Get-LinkRoot (Join-Path $sandbox 'Startup')
        $taskbar=Join-Path $sandbox 'TaskBar'
    } else {
        $desktop=Get-LinkRoot ([Environment]::GetFolderPath('DesktopDirectory',[Environment+SpecialFolderOption]::DoNotVerify))
        $programs=Get-LinkRoot ([Environment]::GetFolderPath('Programs',[Environment+SpecialFolderOption]::DoNotVerify))
        $startup=Get-LinkRoot ([Environment]::GetFolderPath('Startup',[Environment+SpecialFolderOption]::DoNotVerify))
        $taskbar=Join-Path ([Environment]::GetFolderPath('ApplicationData')) 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar'
    }
    $menu=Get-LinkRoot (Join-Path $programs 'Codex Powertools')
    $scope=$HomeDir+'|'+$desktop+'|'+$menu+'|'+$startup
    $englishMenu=@{plain='Normal Launch.lnk'; maintenance='Maintenance & Updates.lnk'}
    $fixed=[ordered]@{
        desktop=(Join-Path $desktop 'Codex Powertools.lnk')
        launch=(Join-Path $menu 'Codex Powertools.lnk')
        plain=(Join-Path $menu '普通启动.lnk')
        maintenance=(Join-Path $menu '维护与更新.lnk')
        login=(Join-Path $startup 'Codex Powertools.lnk')
    }
    if ($Mode -ne 'scan') {
        if ($Mode -eq 'restore' -and ![IO.Directory]::Exists($archive)) { return }
        if ($Mode -ne 'restore' -and (![IO.File]::Exists($launcher) -or ![IO.File]::Exists($maintenance))) { throw 'LINK_PROGRAM_MISSING' }
        [void][IO.Directory]::CreateDirectory($archive)
        Remove-StaleLinkLock $lockFile
        try {
            $script:lock=[IO.FileStream]::new($lockFile,[IO.FileMode]::CreateNew,[IO.FileAccess]::ReadWrite,
                [IO.FileShare]::None,4096,[IO.FileOptions]::DeleteOnClose)
        } catch { throw 'LINK_BUSY' }
    }
    $shell=New-Object -ComObject WScript.Shell
    $state=Read-LinkJson $receipt
    if ($state) { Assert-LinkRecord $state }
    elseif ([IO.File]::Exists($receipt)) { throw 'LINK_RECORD_INVALID' }
    elseif ([IO.Directory]::Exists($archive) -and [IO.Directory]::GetFiles($archive,'*.bin').Length) {
        throw 'LINK_RECORD_MISSING'
    }
    if ($SwitchReceiptRoot) {
        if (!$state) { throw 'LINK_RECORD_MISSING' }
        # Pinned legacy managers reject non-empty fixed-slot names. Report only
        # a compatibility flag to the setup probe, never link names or paths.
        $result.englishMenu=$false
        foreach ($item in $state.items) {
            if ($englishMenu.ContainsKey($item.kind) -and $item.name) { $result.englishMenu=$true }
        }
        if (!$state.items.Count -and ($state.reuse -or $state.login -or $state.ownMenu)) { throw 'LINK_RECORD_INVALID' }
        foreach ($kind in $fixed.Keys) {
            if ((!$state.items.Count -or ($kind -eq 'login' -and !$state.login)) -and (Get-LinkHash $fixed[$kind])) { throw 'LINK_CONFLICT' }
            if (!$state.items.Count -and $englishMenu.ContainsKey($kind) -and
                (Get-LinkHash (Get-LinkPath $kind $englishMenu[$kind]))) { throw 'LINK_CONFLICT' }
        }
    }
    $pending=Read-LinkJson $journal
    if ([IO.File]::Exists($journal)) {
        if (!$pending) { throw 'LINK_JOURNAL_INVALID' }
        if ($Mode -eq 'scan') { throw 'LINK_INTERRUPTED' }
        if (!$state -or $state.id -ne $pending.id) { Undo-LinkSteps $pending }
        [IO.File]::Delete($journal)
    }
    if ($Mode -eq 'repair' -and !$state.items.Count) { throw 'NO_LINK_RECORD' }
    if ($Mode -eq 'restore' -and !$state.items.Count) { return }
    # Write a durable empty receipt before creating the first backup. A later loss of
    # the active receipt can then be distinguished from a genuinely portable copy.
    if ($Mode -eq 'apply' -and !$state) {
        $state=@{format=1; id=(New-LinkId); scope=$scope; reuse=$false; login=$false; items=@(); ownMenu=$false}
        Write-LinkJson $receipt $state
    }
    $official=@(Get-OfficialTargets)
    try {
        $pin=@(Get-LinkCandidates (Get-LinkRoot $taskbar) $true | Sort-Object -Unique)
        if ($pin.Count -ge 2) { $result.pinned='both' } elseif ($pin.Count) { $result.pinned=$pin[0] }
    } catch {}
    $existing=@{}
    $result.hasRecord=[bool]$state.items.Count
    $result.reuse=[bool]$state.reuse
    $result.login=[bool]$state.login
    foreach ($entry in $state.items) {
        $p=Get-LinkPath $entry.kind $entry.name
        $existing[$p]=$entry
        if ($SwitchReceiptRoot) { [void](Confirm-LinkBlob $entry.hash) }
        if ($entry.original) { [void](Confirm-LinkBlob $entry.original); $result.adapted++ }
        $sha=Get-LinkHash $p
        if (!$sha) { $result.missing++ }
        elseif ($sha -ne $entry.hash -or !(Test-ManagedLink $p $entry.kind)) { $result.changed++ }
        else { $result.managed++ }
    }
    $candidates=@(Get-LinkCandidates $desktop $false)
    $result.found=$candidates.Count+$result.adapted
    if ($result.changed) { throw 'LINK_CHANGED' }
    if ($Mode -eq 'scan') { return }
    $wantReuse=($Mode -eq 'apply' -and $Reuse) -or ($Mode -eq 'repair' -and $state.reuse)
    $wantLogin=($Mode -eq 'apply' -and $Login) -or ($Mode -eq 'repair' -and $state.login)
    $next=[ordered]@{
        format=1; id=(New-LinkId); scope=$scope; reuse=$wantReuse; login=$wantLogin; items=@()
        ownMenu=($Mode -ne 'restore' -and ($state.ownMenu -eq $true -or ![IO.Directory]::Exists($menu)))
    }
    $steps=@()
    foreach ($entry in $state.items) {
        $p=Get-LinkPath $entry.kind $entry.name
        $sha=Get-LinkHash $p
        if ($sha -and $sha -ne $entry.hash) { throw 'LINK_CHANGED' }
        $drop=$Mode -eq 'restore' -or ($entry.kind -eq 'login' -and !$wantLogin) -or ($entry.kind -eq 'reuse' -and !$wantReuse)
        if ($drop) { $steps+=@(Get-LinkStep $entry $sha $entry.original) }
        else {
            if (!$sha) { $steps+=@(Get-LinkStep $entry '' $entry.hash) }
            $next.items+=$entry
        }
    }
    if ($Mode -ne 'restore') {
        foreach ($kind in $fixed.Keys) {
            $p=$fixed[$kind]
            if ($existing.ContainsKey($p) -or ($kind -eq 'login' -and !$wantLogin)) { continue }
            $name=''
            if ($englishMenu.ContainsKey($kind)) {
                $other=Get-LinkPath $kind $englishMenu[$kind]
                if ($existing.ContainsKey($other)) { continue }
                if (Get-LinkHash $other) { throw 'LINK_CONFLICT' }
                if ([Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName -ne 'zh') {
                    $name=$englishMenu[$kind]
                }
            }
            if (Get-LinkHash $p) { throw 'LINK_CONFLICT' }
            $entry=New-ManagedLink $kind $name '' ''
            $next.items+=$entry
            $steps+=@(Get-LinkStep $entry '' $entry.hash)
        }
    }
    if ($Mode -eq 'apply' -and $wantReuse) {
        foreach ($item in $candidates) {
            $p=Get-LinkPath 'reuse' $item.name
            if ($existing.ContainsKey($p)) { continue }
            Save-LinkBlob $p $item.hash
            $entry=New-ManagedLink 'reuse' $item.name $item.hash $item.icon
            $next.items+=$entry
            $steps+=@(Get-LinkStep $entry $item.hash $entry.hash)
        }
    }
    Assert-LinkRecord $next
    $pending=@{scope=$scope; id=$next.id; steps=$steps}
    Write-LinkJson $journal $pending
    try {
        foreach ($step in $steps) { Set-LinkBytes $step $step.before $step.after }
        foreach ($entry in $next.items) {
            $p=Get-LinkPath $entry.kind $entry.name
            if ((Get-LinkHash $p) -ne $entry.hash -or !(Test-ManagedLink $p $entry.kind)) { throw 'LINK_VERIFY_FAILED' }
        }
        Write-LinkJson $receipt $next
    } catch {
        $problem=$_.Exception
        Undo-LinkSteps $pending
        [IO.File]::Delete($journal)
        if ($problem.Message -cmatch '^[A-Z_]{3,48}$') { throw $problem }
        throw 'LINK_WRITE_FAILED'
    }
    [IO.File]::Delete($journal)
    if ($Mode -eq 'restore' -and $state.ownMenu -eq $true) {
        try { [IO.Directory]::Delete($menu,$false) } catch {} # Never delete user additions.
    }
    $result.hasRecord=[bool]$next.items.Count
    $result.reuse=$wantReuse
    $result.login=$wantLogin
    $result.managed=$next.items.Count
    $result.adapted=@($next.items | Where-Object kind -EQ 'reuse').Count
    $result.missing=0
}
if ($Mode -eq 'legacy') {
    ConvertTo-Json -InputObject @{ok=$true; legacy=(Get-LegacyDirectory)} -Compress
    exit 0
}
try {
    $HomeDir=Get-LinkRoot $HomeDir
    Invoke-LinkManager
    $result.ok=$true
} catch {
    $code=$_.Exception.Message
    if ($code -cnotmatch '^[A-Z_]{3,48}$') { $code='LINK_FAILURE_LINE_'+$_.InvocationInfo.ScriptLineNumber }
    $result.error=$code
} finally {
    if ($lock) { $lock.Dispose() }
}
ConvertTo-Json -InputObject $result -Compress
if (!$result.ok) { exit 2 }
exit 0
