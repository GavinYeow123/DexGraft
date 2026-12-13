# No link is executed. Each call runs the shipped script against a fresh local profile.
param([Parameter(Mandatory=$true)][string]$Lab,[switch]$Western)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$Lab=[IO.Path]::GetFullPath($Lab)
if ([IO.Path]::GetDirectoryName($Lab) -ne $PSScriptRoot -or [IO.Path]::GetFileName($Lab) -notmatch '^link-test-[a-z0-9]{6}$' -or
    ![IO.Directory]::Exists($Lab) -or [IO.Directory]::GetFileSystemEntries($Lab).Count -or
    ([IO.DirectoryInfo]::new($Lab).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'LAB_REQUIRED' }
$scriptPath=Join-Path (Split-Path -Parent $PSScriptRoot) 'src\shortcuts.ps1'
# WScript's shortcut setters use the local ANSI code page. Keep the
# Unicode menu names everywhere and test both representable home layouts.
$encoding=if ($Western) { [Text.Encoding]::GetEncoding(1252) } else { [Text.Encoding]::Default }
$sample='安装目录旧版'
$cjk=$encoding.GetString($encoding.GetBytes($sample)) -ceq $sample
$labHome=Join-Path $Lab $(if ($cjk) { '安装目录 [A]' } else { 'Install dir [A]' })
$desk=Join-Path $Lab 'Desktop'
$pins=Join-Path $Lab 'TaskBar'
$suiteMenu=Join-Path $Lab 'Programs\Codex Powertools'
$start=Join-Path $Lab 'Startup\Codex Powertools.lnk'
$enhanced=Join-Path $desk 'Codex Powertools.lnk'
$original=Join-Path $desk 'ChatGPT.lnk'
$backups=Join-Path $labHome 'backups\links'
$file=Join-Path $backups 'state.json'
$target=Join-Path $labHome 'Launcher.exe'
$maint=Join-Path $labHome 'Maintenance.exe'
$ws=New-Object -ComObject WScript.Shell
$exe=Join-Path $env:SystemRoot 'explorer.exe'
$aumid='shell:AppsFolder\OpenAI.Codex_2p2nqsd0c76g0!App'
function Assert-Lab([bool]$ok,[string]$tag) { if (!$ok) { throw "FAIL $tag" } }
function Add-LabShortcut($loc,$path,$cmd='') {
    $v=$ws.CreateShortcut($loc)
    $v.TargetPath=$path
    $v.Arguments=$cmd
    $v.IconLocation=$exe+',0'
    $v.Save()
}
function Get-LabHash($p) {
    $sha=[Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($p))).Replace('-','') }
    finally { $sha.Dispose() }
}
function Invoke-Lab($op,$expect='',[switch]$opt,[switch]$boot) {
    $params=@{Mode=$op; SandboxDir=$Lab}
    if ($op -ne 'legacy') { $params.HomeDir=$labHome }
    if ($opt) { $params.Reuse=$true }
    if ($boot) { $params.Login=$true }
    $output=@(& $scriptPath @params)
    $code=$LASTEXITCODE
    Assert-Lab ($output.Count -eq 1) "$op single output"
    $v=ConvertFrom-Json -InputObject $output[0]
    if ($op -eq 'legacy') { Assert-Lab ($v.ok -and $code -eq 0) 'legacy success'; return $v }
    Assert-Lab (!$output[0].Contains('Desktop') -and !$output[0].Contains('link-test-')) "$op private"
    if ($expect) {
        Assert-Lab ($code -eq 2 -and !$v.ok -and $v.error -eq $expect) "$op expected $expect got $output"
    } else { Assert-Lab ($code -eq 0 -and $v.ok) "$op expected success got $output" }
    return $v
}
foreach ($d in @($labHome,$desk,$pins,"$Lab\Programs")) { [void][IO.Directory]::CreateDirectory($d) }
foreach ($program in @($target,$maint)) { [IO.File]::WriteAllText($program,'inert') }
Add-LabShortcut $original $exe $aumid
$expected=Get-LabHash $original
$fake=Join-Path $desk 'Codex.lnk'
$extra=Join-Path $desk 'ChatGPT (other).lnk'
Add-LabShortcut $fake "$labHome\explorer.exe" $aumid
Add-LabShortcut $extra $exe ($aumid+' --other')
$fakeHash=Get-LabHash $fake
$extraHash=Get-LabHash $extra
$pin=Join-Path $pins 'ChatGPT.lnk'
[IO.File]::Copy($original,$pin)
$old=Join-Path $Lab $(if ($cjk) { '旧版 Powertools' } else { 'Legacy Powertools' })
$entry=Join-Path $desk 'ChatGPT - Powertools.lnk'
$argument='"'+$old+'\Silent.vbs"'
Add-LabShortcut $entry "$env:SystemRoot\System32\wscript.exe" $argument
Assert-Lab (!(Invoke-Lab legacy).legacy) 'reject incomplete migration'
foreach ($d in @("$old\src","$old\.runtime")) { [void][IO.Directory]::CreateDirectory($d) }
foreach ($f in @("$old\Silent.vbs","$old\src\runner.mjs","$old\.runtime\settings.json")) { [IO.File]::WriteAllText($f,'inert') }
Assert-Lab ((Invoke-Lab legacy).legacy -eq $old) 'legacy hint'
Add-LabShortcut $entry "$env:SystemRoot\System32\wscript.exe" ($argument+' alias')
Assert-Lab (!(Invoke-Lab legacy).legacy) 'reject additional legacy options'
$r=Invoke-Lab scan
Assert-Lab ($r.found -eq 1 -and !$r.hasRecord -and $r.pinned -eq 'official' -and ![IO.Directory]::Exists($backups)) 'detect only'
[void](Invoke-Lab repair NO_LINK_RECORD)
Add-LabShortcut $enhanced $exe $aumid
[void](Invoke-Lab apply LINK_CONFLICT)
[IO.File]::Delete($enhanced)
# A file blocking the menu directory forces failure after the first desktop write.
[IO.File]::WriteAllText($suiteMenu,'obstacle')
[void](Invoke-Lab apply LINK_WRITE_FAILED -opt -boot)
Assert-Lab (![IO.File]::Exists($enhanced) -and (Get-LabHash $original) -eq $expected) 'undo partial writes'
[IO.File]::Delete($suiteMenu)
$r=Invoke-Lab apply
Assert-Lab ($r.managed -eq 4 -and !$r.reuse -and !$r.login -and !$r.adapted) 'defaults'
Assert-Lab ((Get-LabHash $original) -eq $expected -and ![IO.File]::Exists($start)) 'default leaves user links untouched'
$menu=(New-Object -ComObject Shell.Application).NameSpace($suiteMenu)
$plain=$menu.ParseName('普通启动.lnk')
$maintenance=$menu.ParseName('维护与更新.lnk')
Assert-Lab ($plain.IsLink -and $plain.GetLink.Arguments -eq '--plain' -and $plain.GetLink.Path -eq $target) 'plain'
Assert-Lab ($maintenance.IsLink -and $maintenance.GetLink.Path -eq $maint) 'maintenance'
$r=Invoke-Lab apply -opt -boot
Assert-Lab ($r.managed -eq 6 -and $r.reuse -and $r.login -and $r.adapted -eq 1) 'opt in'
$adapted=Get-LabHash $original
Assert-Lab ($ws.CreateShortcut($original).TargetPath -eq $target -and $ws.CreateShortcut($original).Arguments -eq '' -and
    $ws.CreateShortcut($original).IconLocation -eq ($exe+',0')) 'new target and icon'
Assert-Lab ($ws.CreateShortcut($start).TargetPath -eq $target) 'login'
[IO.File]::Copy($enhanced,"$pins\Codex Powertools.lnk")
Assert-Lab ((Invoke-Lab scan).pinned -eq 'both') 'read-only pinned detection'
[IO.File]::Delete($original)
[IO.File]::Delete($start)
$r=Invoke-Lab scan
Assert-Lab ($r.missing -eq 2 -and $r.managed -eq 4) 'missing'
$r=Invoke-Lab repair
Assert-Lab ($r.managed -eq 6 -and $r.reuse -and $r.login -and (Get-LabHash $original) -eq $adapted) 'repair missing'
$editable=$ws.CreateShortcut($original)
$editable.Description='user-edited'
$editable.Save()
$edit=Get-LabHash $original
[void](Invoke-Lab restore LINK_CHANGED)
[void](Invoke-Lab repair LINK_CHANGED)
Assert-Lab ((Get-LabHash $original) -eq $edit -and [IO.File]::Exists($start)) 'protect user edits'
[IO.File]::Copy("$backups\$adapted.bin",$original,$true)
$backup="$backups\$expected.bin"
$safe=[IO.File]::ReadAllBytes($backup)
[IO.File]::WriteAllText($backup,'tampered')
[void](Invoke-Lab restore LINK_BACKUP_INVALID)
Assert-Lab ((Get-LabHash $original) -eq $adapted) 'never restore damaged backup'
[IO.File]::WriteAllBytes($backup,$safe)
$receipt=[IO.File]::ReadAllBytes($file)
[IO.File]::Delete($file)
[void](Invoke-Lab restore LINK_RECORD_MISSING)
[IO.File]::WriteAllBytes($file,$receipt)
$state=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($file))
($state.items | Where-Object kind -EQ 'reuse').name='..\outside.lnk'
[IO.File]::WriteAllText($file,(ConvertTo-Json -InputObject $state -Depth 6 -Compress))
[void](Invoke-Lab restore LINK_RECORD_INVALID)
[IO.File]::WriteAllBytes($file,$receipt)
$before=Get-LabHash $start
$interrupted=@{id=[guid]::NewGuid().ToString('N'); scope=$state.scope; steps=@(
    @{kind='login';name='';before=$before;after=''}
)}
[IO.File]::WriteAllText("$backups\pending.json",(ConvertTo-Json -InputObject $interrupted -Depth 6 -Compress))
[IO.File]::Delete($start)
[void](Invoke-Lab scan LINK_INTERRUPTED)
[void](Invoke-Lab repair)
Assert-Lab ((Get-LabHash $start) -eq $before -and ![IO.File]::Exists("$backups\pending.json")) 'recover incomplete transaction'
$r=Invoke-Lab apply
Assert-Lab ((Get-LabHash $original) -eq $expected -and ![IO.File]::Exists($start) -and $r.managed -eq 4) 'opt out'
[void](Invoke-Lab apply -opt -boot)
[IO.File]::Delete($original)
[IO.File]::WriteAllText("$suiteMenu\private.txt",'keep')
[void](Invoke-Lab restore)
[void](Invoke-Lab restore)
Assert-Lab ((Get-LabHash $original) -eq $expected -and (Get-LabHash $pin) -eq $expected) 'byte exact restore'
Assert-Lab ((Get-LabHash $fake) -eq $fakeHash -and (Get-LabHash $extra) -eq $extraHash) 'unknown links unchanged'
Assert-Lab (![IO.File]::Exists($start) -and ![IO.File]::Exists($enhanced) -and [IO.File]::Exists("$suiteMenu\private.txt")) 'preserve additions'
"PASS SHORTCUTS ACP=$($encoding.CodePage) CJK=$cjk"
