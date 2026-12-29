param([Parameter(Mandatory)][ValidatePattern('^[A-Z0-9_]{2,64}$')][string]$Reason)
$ErrorActionPreference='Stop'
function Get-LaunchMessage([string]$reason) {
    switch ($reason) {
        'DESKTOP_UPDATED' { return "Codex 更新后未保留调试端口，DexGraft 无法自动重连。等任务完成，从托盘完全退出 Codex，再打开 Codex Powertools 或 Launcher.exe。`n`nCodex restarted without its debugging port after updating. DexGraft cannot reconnect automatically. Finish your tasks, quit Codex from the tray, then open Codex Powertools or Launcher.exe." }
        'NEED_NODE_22' { return "需要 Program Files 下的 Node.js 22.15 或更高版本。`nInstall Node.js 22.15 or later under Program Files." }
        'NO_RUNNER' { return "缺少 src\runner.mjs，请重新解压完整的 DexGraft。`nMissing src\runner.mjs. Extract the full DexGraft package again." }
        'SAFE_MODE' { return "安全模式已开启。请等任务结束并完全退出客户端，再从维护中心解除。源码版请运行 node src/runner.mjs enable。`nSafe mode is on. Wait for tasks to finish and quit the client completely. Exit safe mode in Maintenance or run node src/runner.mjs enable from source." }
        'ALREADY_ACTIVE_OR_STALE_LOCK' { return "适配器正在运行或上次运行留下了锁。请先在维护中心检查连接状态。`nAdapter active or stale lock. Check the connection in Maintenance first." }
        'USE_STANDARD_USER' { return "请用普通用户权限运行 DexGraft。`nRun DexGraft as a standard user." }
    }
}

$message=Get-LaunchMessage $Reason
if (!$message) { exit 0 }
$seconds=0
$icon=48
if ($Reason -eq 'DESKTOP_UPDATED') { $seconds=20; $icon=64 }
[void](New-Object -ComObject WScript.Shell).Popup($message,$seconds,"DexGraft · $Reason",$icon)
