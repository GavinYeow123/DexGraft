# Windows PowerShell 5.1. Only project-local test links are managed. No process shutdown.
param(
    [ValidateSet('inspect','preflight','activate','alias','check','com','ui','shortcut','link','unlink','alive','plain','quotaCli','host','normal','resume')]
    [string] $Mode='inspect',
    [int] $OwnerId=0,
    [int] $Port=0,
    [long] $StartedAt=0,
    [string] $Scratch=''
)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$family='OpenAI.Codex_2p2nqsd0c76g0'
$appId=$family+'!App'
# Historical identifiers for diagnostics only. Never use these to authorize a launch.
$observedBuilds=@('26.1209.2770.0','26.1209.4107.0','26.1209.5187.0')
function Assert-StandardUser {
    $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
    if (([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'USE_STANDARD_USER'
    }
}
function Write-Result($value) { ConvertTo-Json -InputObject $value -Depth 7 -Compress }

function Get-ActivationRoot {
    $src=[IO.DirectoryInfo]::new($PSScriptRoot)
    if ($src.Name -cne 'src' -or $src.FullName -notmatch '^[A-Z]:\\') { throw 'UNSAFE_DIRECTORY' }
    $base=$src.Parent
    if ($base.Parent.Name -ceq 'versions') {
        if ($base.Name -cnotmatch '^\d{1,9}\.\d{1,9}\.\d{1,9}(?:-(?:alpha|beta|rc)(?:\.\d{1,9})?)?$') { throw 'UNSAFE_DIRECTORY' }
        $root=$base.Parent.Parent
        $dirs=@($root,$base.Parent,$base,$src)
    } else {
        # Source-only entry points require an explicit build from this checkout.
        if (![IO.File]::Exists((Join-Path $base.FullName 'native\Program.cs'))) {throw 'UPDATE_NATIVE_REQUIRED'}
        $root=[IO.DirectoryInfo]::new((Join-Path $base.FullName 'work\build\portable'))
        $dirs=@($base,$src,$root.Parent.Parent,$root.Parent,$root)
    }
    foreach ($dir in $dirs) {
        if (!$dir.Exists) { throw 'UPDATE_NATIVE_REQUIRED' }
        if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'UNSAFE_DIRECTORY' }
    }
    return $root.FullName
}
function Invoke-Activation {
    $dir=Get-ActivationRoot
    $pins=@()
    $child=$null
    try {
        foreach ($name in 'Launcher.exe','Maintenance.exe','powertools.json') {
            $path=Join-Path $dir $name
            if (![IO.File]::Exists($path)) {throw 'UPDATE_NATIVE_REQUIRED'}
            $file=Get-Item -LiteralPath $path -Force
            if (($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $file.LinkType -or
                $file.Length -lt 1 -or $file.Length -gt 16MB) {throw 'INTEGRITY'}
            $pins+=[IO.File]::OpenRead($path)
        }
        $sha=[Security.Cryptography.SHA256]::Create()
        try {
            if ($pins[2].Length -gt 4096 -or
                [BitConverter]::ToString($sha.ComputeHash($pins[0])) -cne
                [BitConverter]::ToString($sha.ComputeHash($pins[1]))) {throw 'INTEGRITY'}
        } finally { $sha.Dispose() }
        $launcher=Join-Path $dir 'Launcher.exe'
        $marker=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText((Join-Path $dir 'powertools.json')))
        $ver=[Diagnostics.FileVersionInfo]::GetVersionInfo($launcher)
        if ($marker.format -ne 1 -or $marker.product -cne 'CodexPowertools' -or
            $ver.ProductName -cne 'DexGraft' -or $ver.FileVersion -cne $marker.native -or
            [Reflection.AssemblyName]::GetAssemblyName($launcher).Name -cne 'Launcher') {throw 'INTEGRITY'}
        # Keep the validated pair read-locked until the helper exits. The only
        # input is the operation. The helper chooses its own loopback port.
        $psi=[Diagnostics.ProcessStartInfo]::new($launcher,'--activate-host')
        $psi.WorkingDirectory=$dir
        $psi.UseShellExecute=$false
        $psi.CreateNoWindow=$true
        $psi.RedirectStandardInput=$true
        $psi.RedirectStandardOutput=$true
        if ($Mode -in 'plain','activate' -and @(Get-DesktopProcess).Count -ne 0) {throw 'DESKTOP_RUNNING'}
        $child=[Diagnostics.Process]::Start($psi)
        $reply=$child.StandardOutput.ReadToEndAsync()
        $child.StandardInput.WriteLine($Mode.ToLowerInvariant())
        $child.StandardInput.Close()
        if (!$child.WaitForExit(12000) -or !$reply.Wait(1000)) {throw 'MANAGER_TIMEOUT'}
        if ($child.ExitCode -ne 0 -or $reply.Result.Trim() -cnotmatch '^activated:(\d{1,10}):(\d{1,5})$') {throw 'NO_ACTIVATION_PID'}
        $launched=[int]$Matches[1]
        $selected=[int]$Matches[2]
        if (($Mode -eq 'com') -ne ($launched -eq 0)) {throw 'NO_ACTIVATION_PID'}
        if ($Mode -eq 'activate') {
            if ($selected -lt 1024 -or $selected -gt 65535) {throw 'ARGUMENTS_MISSING'}
        } elseif ($selected -ne 0) {throw 'ARGUMENTS_MISSING'}
        return @{owner=$launched;port=$selected}
    } finally {
        if ($child) {
            try { if (!$child.HasExited) { $child.Kill(); [void]$child.WaitForExit(1000) } } catch {}
            $child.Dispose()
        }
        foreach ($pin in $pins) { $pin.Dispose() }
    }
}
function Get-PackageInfo {
    $list=@(Get-AppxPackage -Name OpenAI.Codex | Where-Object PackageFamilyName -EQ $family)
    if ($list.Count -ne 1) { throw 'PACKAGE_COUNT' }
    $pkg=$list[0]
    $manifest=Get-AppxPackageManifest -Package $pkg.PackageFullName
    $apps=@($manifest.Package.Applications.Application | Where-Object Id -EQ 'App')
    if ($apps.Count -ne 1) { throw 'APP_ID' }
    $relative=$apps[0].Executable.Replace('/','\')
    if ($relative -notmatch '^app\\(ChatGPT|Codex)\.exe$') { throw 'UNKNOWN_EXECUTABLE' }
    $script:binPath=Join-Path $pkg.InstallLocation $relative
    $file=Get-Item -LiteralPath $script:binPath
    $script:appAlias=Join-Path $env:LOCALAPPDATA "Microsoft\WindowsApps\$family\chatgpt-desktop.exe"
    $script:processName=$file.Name
    $trusted=($pkg.Name -eq 'OpenAI.Codex' -and $pkg.Status -eq 'Ok' -and
        $pkg.SignatureKind -in @('Store','System') -and $pkg.IsDevelopmentMode -ne $true)
    $eligible=($trusted -and $pkg.Architecture -eq 'X64' -and $relative -eq 'app\ChatGPT.exe' -and
        $apps[0].EntryPoint -eq 'Windows.FullTrustApplication')
    $known=($eligible -and [string]$pkg.Version -in $observedBuilds -and $file.VersionInfo.FileVersion -eq '159.0.8154.59')
    $declared=($apps[0].OuterXml -match 'Alias="chatgpt-desktop\.exe"')
    $verified=Test-AppAlias
    [ordered]@{
        package=$pkg.Name; family=$pkg.PackageFamilyName; version=[string]$pkg.Version
        architecture=[string]$pkg.Architecture; signature=[string]$pkg.SignatureKind
        appId=$appId; executable=$relative; entry=$apps[0].EntryPoint
        fileVersion=$file.VersionInfo.FileVersion; known=$known; trusted=$trusted
        capabilities=@{
            activate=$eligible
            alias=($eligible -and $declared -and $verified)
        }
        aliasDeclared=$declared
        aliasPresent=(Test-Path -LiteralPath "$env:LOCALAPPDATA\Microsoft\WindowsApps\chatgpt-desktop.exe")
        aliasMatches=$verified
    }
}
function Test-AppAlias {
    # A package-scoped AppExecLink must refer to this PFN, AUMID and manifest executable.
    # Reject symlinks, ordinary EXEs and unrecognised reparse data.
    try {
        if (!(Test-Path -LiteralPath $script:appAlias)) {return $false}
        $dump=@(& "$env:SystemRoot\System32\fsutil.exe" reparsepoint query $script:appAlias 2>$null)
        if ($LASTEXITCODE -ne 0 -or $dump[0] -notmatch '0x8000001b') { return $false }
        [byte[]]$bytes=foreach($line in $dump) {
            if ($line -match '^[0-9a-f]{4}:\s+((?:[a-f0-9]{2}\s+){1,16})') {
                foreach($v in ($Matches[1].Trim() -split '\s+')) {[Convert]::ToByte($v,16)}
            }
        }
        $parts=[Text.Encoding]::Unicode.GetString($bytes,4,$bytes.Length-4).Split([char]0)
        return ($parts[0] -eq $family -and $parts[1] -eq $appId -and $parts[2] -eq $script:binPath)
    } catch { return $false }
}
function Test-LocalTestLink($link,$dir) {
    return ($link.TargetPath -eq (Join-Path $env:SystemRoot 'System32\wscript.exe') -and
        $link.Arguments -eq ('"'+(Join-Path $dir 'Silent.vbs')+'"') -and
        $link.WorkingDirectory -eq $dir -and $link.Description -eq 'Local Powertools test (opt-in debugging)')
}
function New-LocalTestLink {
    if (!$info.trusted) { throw 'PACKAGE_UNTRUSTED' }
    if (!$info.capabilities.activate) { throw 'UNSUPPORTED_HOST' }
    Assert-StandardUser
    $dir=Split-Path -Parent $PSScriptRoot
    $dest=Join-Path $dir 'Codex Powertools (test).lnk'
    $scriptFile=Join-Path $dir 'Silent.vbs'
    if (Test-Path -LiteralPath $dest) { throw 'LINK_EXISTS' }
    foreach ($file in @($scriptFile, (Join-Path $PSScriptRoot 'silent.ps1'), (Join-Path $PSScriptRoot 'runner.mjs'))) {
        if (!(Test-Path -LiteralPath $file -PathType Leaf)) {throw 'LINK_NO_SCRIPT'}
    }
    $ws=New-Object -ComObject WScript.Shell
    $tmp=Join-Path $dir ('powertools-'+[guid]::NewGuid().ToString('N')+'.lnk')
    try {
        $link=$ws.CreateShortcut($tmp)
        $link.TargetPath=Join-Path $env:SystemRoot 'System32\wscript.exe'
        $link.Arguments='"'+$scriptFile+'"'
        $link.IconLocation=$script:binPath+',0'
        $link.WorkingDirectory=$dir
        $link.Description='Local Powertools test (opt-in debugging)'
        $link.Save()
        $saved=$ws.CreateShortcut($tmp)
        if (!(Test-LocalTestLink $saved $dir) -or $saved.IconLocation -ne ($script:binPath+',0')) {
            throw 'LINK_VERIFY_FAILED'
        }
        # File.Move never overwrites a destination created during verification.
        [IO.File]::Move($tmp,$dest)
    } finally { [IO.File]::Delete($tmp) }
    Write-Result @{created=$true; iconMatches=$true; targetMatches=$true}
}
function Remove-LocalTestLink {
    $dir=Split-Path -Parent $PSScriptRoot
    $dest=Join-Path $dir 'Codex Powertools (test).lnk'
    if (!(Test-Path -LiteralPath $dest)) { Write-Result @{link='absent'}; return }
    $item=Get-Item -LiteralPath $dest -Force
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'LINK_CHANGED' }
    $link=(New-Object -ComObject WScript.Shell).CreateShortcut($dest)
    if (!(Test-LocalTestLink $link $dir)) { throw 'LINK_CHANGED' }
    Remove-Item -LiteralPath $dest -ErrorAction Stop
    Write-Result @{link='removed'}
}
function Test-UpdateRestart([string]$line) {
    # A hint for recovery, never launch authorization. Treat ambiguous quoting
    # and every debugging switch (including malformed ports) as inconclusive.
    if ($line -cnotmatch '--codex-update-attempt' -or $line -match '--remote-debugging-' -or
        $line.Contains('\"') -or $line.Contains('""') -or ($line.Split('"').Length % 2 -eq 0)) { return $false }
    # Keep quoted paths and values together. Skip the executable and never
    # interpret a positional argument after the switch terminator as a flag.
    $tokens=[regex]::Matches($line,'(?:[^ \t"]|"[^"]*")+')
    $found=$false
    for ($i=1; $i -lt $tokens.Count; $i++) {
        $arg=$tokens[$i].Value.Replace('"','')
        if ($arg -eq '--') { break }
        if ($arg -match '^--(?:type=|remote-debugging-)') { return $false }
        if ($arg -cmatch '^--codex-update-attempt(?:=.+)?$') { $found=$true }
    }
    return $found
}
# Stronger than the ordinary restart hint. Only the updater UUID and the
# exact two original switches may follow the executable, in any order.
function Get-RestartIdentity($row) {
    $pattern='^(?:"[^"]+"|[^"\s]+)(?:[ \t]+(?<flag>"[^"\s]+"|[^"\s]+)){3}[ \t]*$'
    $line=[regex]::Match($row.CommandLine,$pattern)
    if ($Port -lt 1024 -or $Port -gt 65535 -or !$line.Success) { throw 'ARGUMENTS_MISSING' }
    $flags=@($line.Groups['flag'].Captures | ForEach-Object { $_.Value.Trim('"') })
    if ($flags -cnotcontains '--remote-debugging-address=127.0.0.1' -or
        $flags -cnotcontains "--remote-debugging-port=$Port" -or
        !($flags -cmatch '^--codex-update-attempt=[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$')) {
        throw 'ARGUMENTS_MISSING'
    }
    if ($row.CreationDate -isnot [DateTime] -or
        $row.SessionId -ne [Diagnostics.Process]::GetCurrentProcess().SessionId) { throw 'OWNER_MISMATCH' }
    $owner=Invoke-CimMethod -InputObject $row -MethodName GetOwnerSid
    if ($owner.ReturnValue -ne 0 -or $owner.Sid -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value) {
        throw 'OWNER_MISMATCH'
    }
    return ([DateTimeOffset]$row.CreationDate).ToUnixTimeMilliseconds()
}
function Get-DesktopProcess {
    $rows=@(Get-CimInstance Win32_Process -Filter "Name='ChatGPT.exe' or Name='Codex.exe'")
    foreach($row in $rows) {
        if (!$row.ExecutablePath -and $row.Name -eq $script:processName) { throw 'UNKNOWN_OWNER' }
        if ($row.ExecutablePath -ne $script:binPath) {
            # An update can leave the previous package's desktop process alive.
            if ($row.ExecutablePath -match '\\OpenAI\.Codex_[^\\]+__2p2nqsd0c76g0\\app\\(ChatGPT|Codex)\.exe$') {
                throw 'DESKTOP_RUNNING'
            }
            continue
        }
        if (!$row.CommandLine) { throw 'UNKNOWN_FLAGS' }
        $role='main'
        if ($row.CommandLine -match '(?:^|\s)--type=([a-z-]+)') { $role=$Matches[1] }
        $debugPort=$null
        if ($Mode -ne 'host' -and $row.CommandLine -match '(?:^|\s)--remote-debugging-port=(\d+)(?:\s|$)') { $debugPort=[int]$Matches[1] }
        $facts=[ordered]@{
            id=[int]$row.ProcessId; parent=[int]$row.ParentProcessId; role=$role
            flagNames=@([regex]::Matches($row.CommandLine,'(?<!\S)--[\w-]+') | ForEach-Object {$_.Value})
            port=$debugPort; loopback=($row.CommandLine -match '(?:^|\s)--remote-debugging-address=127\.0\.0\.1(?:\s|$)')
        }
        if ($Mode -eq 'check' -and $role -eq 'main') {
            if ($row.CreationDate -isnot [DateTime] -or $row.SessionId -ne [Diagnostics.Process]::GetCurrentProcess().SessionId) {throw 'OWNER_MISMATCH'}
            $sid=Invoke-CimMethod -InputObject $row -MethodName GetOwnerSid
            if ($sid.ReturnValue -ne 0 -or $sid.Sid -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value) {throw 'OWNER_MISMATCH'}
            $facts.created=([DateTimeOffset]$row.CreationDate).ToUnixTimeMilliseconds()
        }
        if ($Mode -eq 'host' -and $role -eq 'main') { $facts.updateRestart=Test-UpdateRestart $row.CommandLine }
        if ($role -eq 'main' -and ($Mode -eq 'resume' -or ($Mode -eq 'check' -and $StartedAt -gt 0))) {
            $facts.startedAt=Get-RestartIdentity $row
            # Exact switch values were checked above, even if individually quoted.
            $facts.port=$Port
            $facts.loopback=$true
        }
        [pscustomobject]$facts
    }
}
function Get-Listeners {
    @(Get-NetTCPConnection -State Listen | Select-Object OwningProcess,LocalAddress,LocalPort)
}
function Get-QuotaCli {
    # MSIX resources are the reference, not a launch path. Only accept the
    # desktop's own direct child, never the newest directory or a PATH hit.
    if ($main.Count -ne 1) { throw 'MAIN_COUNT' }
    $root=Join-Path $env:LOCALAPPDATA 'OpenAI\Codex\bin'
    $pattern='^'+[regex]::Escape($root)+'\\([a-f0-9]{16})\\codex\.exe$'
    $builds=@(Get-CimInstance Win32_Process -Filter "Name='codex.exe'" | ForEach-Object {
        if ($_.ParentProcessId -eq $main[0].id -and $_.ExecutablePath -match $pattern) {
            $Matches[1].ToLowerInvariant()
        }
    } | Sort-Object -Unique)
    if ($builds.Count -ne 1) { throw 'QUOTA_CLI' }
    $reference=Join-Path (Split-Path -Parent $script:binPath) 'resources\codex.exe'
    $file=Get-Item -LiteralPath $reference
    if ($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $file.Length -le 0 -or $file.Length -gt 1GB) { throw 'QUOTA_CLI' }
    $digest=(Get-FileHash -LiteralPath $reference -Algorithm SHA256).Hash.ToLowerInvariant()
    Write-Result @{build=$builds[0]; digest=$digest; size=$file.Length}
}
function Get-LinkFacts([string]$Path) {
    $link=(New-Object -ComObject WScript.Shell).CreateShortcut($Path)
    $kind='other'
    if ($link.TargetPath -eq $script:binPath) { $kind='package-exe' }
    elseif ([IO.Path]::GetFileName($link.TargetPath) -eq 'explorer.exe' -and
        $link.Arguments.Trim('"') -eq "shell:AppsFolder\$appId") { $kind='explorer-aumid' }
    elseif ([IO.Path]::GetFileName($link.TargetPath) -eq 'chatgpt-desktop.exe') { $kind='execution-alias' }
    elseif (!$link.TargetPath) { $kind='shell-link' }
    [pscustomobject]@{target=$kind; debug=($link.Arguments -match '--remote-debugging-'); argumentLength=$link.Arguments.Length}
}
function Get-Entrances {
    $roots=[ordered]@{
        desktop=[Environment]::GetFolderPath('DesktopDirectory')
        sharedDesktop=[Environment]::GetFolderPath('CommonDesktopDirectory')
        programs=[Environment]::GetFolderPath('Programs')
        sharedPrograms=[Environment]::GetFolderPath('CommonPrograms')
        taskbar="$env:APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"
    }
    $found=[ordered]@{}
    foreach ($key in $roots.Keys) {
        $dir=$roots[$key]
        if (!(Test-Path -LiteralPath $dir)) { $found[$key]=$null; continue }
        $found[$key]=@(Get-ChildItem -LiteralPath $dir -File -Recurse:($key -match 'Programs') -Filter '*.lnk' -ErrorAction SilentlyContinue |
            Where-Object BaseName -Match '^(Codex|ChatGPT)( - .+)?$' | ForEach-Object { Get-LinkFacts $_.FullName })
    }
    $found['startRegistered']=@(Get-StartApps | Where-Object AppID -EQ $appId | Select-Object Name,AppID)
    return $found
}
function Test-ShortcutCopy {
    $source=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'ChatGPT.lnk'
    $before=(Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash
    $facts=Get-LinkFacts $source
    if ($facts.target -ne 'explorer-aumid') { throw 'UNKNOWN_LINK' }
    $tmp=Join-Path (Resolve-Path -LiteralPath $Scratch).Path ('probe-'+[guid]::NewGuid().ToString('N')+'.lnk')
    [IO.File]::Copy($source,$tmp,$false)
    try {
        $ws=New-Object -ComObject WScript.Shell
        $copy=$ws.CreateShortcut($tmp)
        $copy.Arguments+=' --powertools-probe'
        $copy.Save()
        $read=$ws.CreateShortcut($tmp)
        Write-Result @{copyTarget=[IO.Path]::GetFileName($read.TargetPath); stored=$read.Arguments.EndsWith(' --powertools-probe')
            sourceIdentical=($before -eq (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash); executed=$false}
    } finally { [IO.File]::Delete($tmp) }
}
function Get-WindowFacts([int]$mainId) {
    # No window title, ValuePattern, text content, messages or keyboard input.
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
    $ae=[Windows.Automation.AutomationElement]
    $scope=[Windows.Automation.TreeScope]
    $condition=[Windows.Automation.PropertyCondition]
    $root=$ae::RootElement
    $windows=$root.FindAll($scope::Children,$condition::new($ae::ProcessIdProperty,$mainId))
    $edits=0; $docs=0; $identified=0
    foreach ($window in $windows) {
        $ed=$window.FindAll($scope::Descendants,$condition::new($ae::ControlTypeProperty,[Windows.Automation.ControlType]::Edit))
        $edits+=$ed.Count
        $docs+=$window.FindAll($scope::Descendants,$condition::new($ae::ControlTypeProperty,[Windows.Automation.ControlType]::Document)).Count
        foreach ($el in $ed) {
            if ($el.Current.AutomationId -match '(?i)prompt|composer|chat-input') { $identified++ }
        }
    }
    $tray=$root.FindFirst($scope::Children,$condition::new($ae::ClassNameProperty,'Shell_TrayWnd'))
    $trayMatch=$null
    if ($tray) {
        $trayMatch=0
        foreach ($el in $tray.FindAll($scope::Descendants,[Windows.Automation.Condition]::TrueCondition)) {
            if ($el.Current.AutomationId -like "*$appId*") { $trayMatch++ }
        }
    }
    Write-Result @{windows=$windows.Count; documents=$docs; edits=$edits; composerIds=$identified; taskbarIdMatches=$trayMatch}
}
try {
    if ($Mode -eq 'unlink') { Remove-LocalTestLink; exit 0 }
    if ($Mode -eq 'alive') {
        if ($OwnerId -lt 1) {throw 'BAD_PID'}
        Write-Result @{running=[bool](Get-Process -Id $OwnerId -ErrorAction SilentlyContinue)}
        exit 0
    }
    if ($Mode -eq 'com') {
        [void](Invoke-Activation)
        Write-Result @{comInterface=$true; launched=$false}
        exit 0
    }
    $info=Get-PackageInfo
    if ($Mode -eq 'link') { New-LocalTestLink; exit 0 }
    if ($Mode -eq 'shortcut') { Test-ShortcutCopy; exit 0 }
    $all=@(Get-DesktopProcess)
    $main=@($all | Where-Object role -EQ 'main')
    if ($Mode -eq 'host') {
        Write-Result @{trusted=[bool]$info.trusted; capable=[bool]$info.capabilities.activate; version=$info.version
            architecture=$info.architecture; running=($all.Count -gt 0); mainCount=$main.Count
            updateRestart=($info.trusted -and $info.capabilities.activate -and $main.Count -eq 1 -and $main[0].updateRestart)}
        exit 0
    }
    if ($Mode -eq 'normal') {
        if (!$info.trusted -or $main.Count -gt 1) {throw 'PACKAGE_UNTRUSTED'}
        Assert-StandardUser
        [void](Invoke-Activation)
        Write-Result @{plain=$true}
        exit 0
    }
    if ($Mode -eq 'inspect') {
        $sockets=@(Get-Listeners | Where-Object { $_.OwningProcess -in $all.id })
        $servers=@(Get-CimInstance Win32_Process -Filter "Name='codex.exe'" | Where-Object {
            ($_.ParentProcessId -in $all.id) -and $_.CommandLine -match '(?:^|\s)app-server(?:\s|$)'
        })
        $summary=@($all | Group-Object role | Select-Object Name,Count)
        Write-Result @{os=[Environment]::OSVersion.Version.ToString(); app=$info; roles=$summary; main=$main
            listeners=$sockets; desktopAppServers=$servers.Count; entrances=(Get-Entrances)}
        exit 0
    }
    if ($Mode -eq 'ui') {
        if ($main.Count -ne 1) { throw 'MAIN_COUNT' }
        Get-WindowFacts $main[0].id
        exit 0
    }
    if (!$info.trusted) { throw 'PACKAGE_UNTRUSTED' }
    if ($Mode -eq 'plain') {
        # Only before an enhanced launch has been attempted, for a trusted
        # but unsupported host. Never take over or relaunch a current instance.
        if ($info.capabilities.activate) { throw 'HOST_CHANGED' }
        Assert-StandardUser
        if ($all.Count -gt 0) { throw 'DESKTOP_RUNNING' }
        [void](Invoke-Activation)
        Write-Result @{plain=$true}
        exit 0
    }
    if (!$info.capabilities.activate) { throw 'UNSUPPORTED_HOST' }
    if ($Mode -eq 'quotaCli') { Get-QuotaCli; exit 0 }
    if ($Mode -eq 'resume') {
        Assert-StandardUser
        if ($main.Count -ne 1 -or $main[0].id -le 0 -or $main[0].startedAt -le 0) {throw 'OWNER_MISMATCH'}
        # This is a candidate only. The listener and this process identity
        # must agree again on both sides of target selection.
        Write-Result @{owner=$main[0].id; startedAt=$main[0].startedAt; version=$info.version; fileVersion=$info.fileVersion}
        exit 0
    }
    if ($Mode -eq 'check') {
        if ($OwnerId -le 0 -or $Port -lt 1024 -or $Port -gt 65535 -or $main.Count -ne 1 -or
            $main[0].id -ne $OwnerId) {throw 'OWNER_MISMATCH'}
        if ($StartedAt -gt 0 -and $main[0].startedAt -ne $StartedAt) {throw 'OWNER_MISMATCH'}
        if ($main[0].port -ne $Port -or !$main[0].loopback) {throw 'ARGUMENTS_MISSING'}
        $bound=@(Get-Listeners | Where-Object LocalPort -EQ $Port)
        if ($bound.Count -eq 0) {throw 'NO_LISTENER'}
        if ($bound.Count -ne 1 -or $bound[0].LocalAddress -ne '127.0.0.1' -or $bound[0].OwningProcess -ne $OwnerId) { throw 'BIND_MISMATCH' }
        Write-Result @{verified=$true;created=$main[0].created}
        exit 0
    }
    if ($all.Count -gt 0) { throw 'DESKTOP_RUNNING' }
    Assert-StandardUser
    if ($Mode -eq 'preflight') {
        Write-Result @{ready=$true; capabilities=$info.capabilities; version=$info.version; fileVersion=$info.fileVersion}
        exit 0
    }
    if ($Mode -eq 'alias') {
        if (!$info.capabilities.alias) { throw 'ALIAS_NOT_VERIFIED' }
        $reservation=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
        $reservation.Start()
        try { $selected=$reservation.LocalEndpoint.Port } finally { $reservation.Stop() }
        if (@(Get-DesktopProcess).Count -ne 0) { throw 'DESKTOP_RUNNING' }
        $flags="--remote-debugging-address=127.0.0.1 --remote-debugging-port=$selected"
        $psi=[Diagnostics.ProcessStartInfo]::new($script:appAlias,$flags)
        $psi.UseShellExecute=$false
        $launched=[Diagnostics.Process]::Start($psi).Id
    } elseif ($Mode -eq 'activate') {
        $result=Invoke-Activation
        $launched=$result.owner
        $selected=$result.port
    } else { throw 'ALIAS_NOT_VERIFIED' }
    if (!$launched) { throw 'NO_ACTIVATION_PID' }
    Write-Result @{owner=[int]$launched; port=$selected; version=$info.version; fileVersion=$info.fileVersion}
} catch {
    $reason=$_.Exception.Message
    if ($reason -cnotmatch '^[A-Z_]{3,48}$') { $reason="WINDOWS_$($Mode.ToUpper())_LINE_$($_.InvocationInfo.ScriptLineNumber)" }
    Write-Result @{error=$reason}
    exit 2
}
