## DexGraft 1.5.0 · Windows x64

**本次更新包含原生组件，从 v1.4.1 升级也需要完整包。** 安装版和便携版都可在「设置 → 关于与更新」选择「下次启动安装」。等任务结束，完全退出 Codex 和托盘，再从增强入口启动。

### 这次可以做什么

- 在概览按项目查看用量，选择本月或自定义日期与上期对比，找出 Token 变化最大的三个模型。复制 Markdown 简报即可分享筛选后的统计。简报省略项目名，JSON 和 CSV 用项目编号。
- 从周额度的每日消耗图打开当天概览。观测充分且消耗过快时，可查看建议日均上限。可设日、周或月预算，在对应时段查看进度。API 估算和月订阅费对比仅供参考。
- 点上下文环，切换本次、本轮或会话的缓存与用量。点速度读数，按可用记录查看首 Token 等待、工具耗时、其余时间和推理占比。
- 右键侧栏 DexGraft 复制会话摘要或 `/compact`，由你手动发送。悬停可看上下文占用，需允许跨会话读取。子智能体分组保留原生详情入口。
- 在分组设置中选择强调色，页面内快捷键、预算提醒和长轮次结束提醒默认关闭。开启输出速度后，可设置长轮次完成、失败或中断时的提示音。对话预设只填草稿，点击「保存到 Codex」才写入。自动压缩阈值需当前 CLI 支持。
- Windows 维护中心用卡片显示连接状态，分开常规操作和恢复操作。

### 升级与回退

v1.4.1、v1.4.0、v1.3.1、v1.3.0、v1.2.0、v1.1.0、v1.0.0、公开版 beta.3 和 beta.5 可在线获取完整包。更早版本请按指南手动升级。

回退前先导出普通偏好。将强调色、快捷键、预算、订阅费、长轮次提醒和侧栏上下文选项恢复默认并等候保存。旧版维护工具无法管理新偏好文件，文件仍在时安装器会阻止降级。回退和卸载都会保留已写入 Codex 的对话设置。增强启动会开放本机调试端口，统计可能读取含正文的日志。

## English

**Native components changed. Both editions require a full package, even from v1.4.1.** Under **Settings → About & updates**, choose **Install on next launch**. Finish your tasks, fully quit Codex and its tray process, then use the enhanced launcher.

- Compare this month or custom dates with the previous period. See usage by project and the three biggest token changes by model. Copy a Markdown brief without project names. JSON and CSV use project numbers.
- Open a day in Overview from weekly quota. When enough readings show fast spending, check the suggested daily limit. Track a daily, weekly or monthly budget in the matching view. API estimates and monthly fee comparisons are for reference.
- Open the context ring for usage and cache by response, turn or session. Open speed for available first-token, tool and remaining times, plus the reasoning share of output.
- Right-click DexGraft to copy a session summary or `/compact`. You decide when to send it. Sidebar context previews require cross-session access. Grouped subagents link to native details.
- Choose an accent in grouped Settings. In-page shortcuts, budget alerts and long-turn alerts are off by default. Enable output speed to use long-turn alerts with an optional offline chime when a turn completes, fails or stops. Chat presets fill a draft until you select **Save to Codex**. The auto-compaction threshold requires CLI support.
- Windows Maintenance separates connection status, routine actions and recovery.

Online upgrades support v1.4.1, v1.4.0, v1.3.1, v1.3.0, v1.2.0, v1.1.0, v1.0.0, public beta.3 and beta.5. Earlier versions need a manual upgrade.

Before rollback, export preferences. Reset the accent, shortcuts, budget, fee, long-turn alerts and sidebar context options to defaults and wait for the save. Older tools cannot manage the new preferences file. Setup blocks downgrades until you restore these defaults. Rollback and uninstall keep chat settings saved to Codex. Enhanced startup opens a local debugging port. Logs may contain messages.

### 下载 · Downloads

Native 0.15.0.19 · Adapter 0.20.0 · Ed25519-signed manifests · Windows executables have no Authenticode signature. 在线更新使用签名清单，Windows 程序未做 Authenticode 签名。

- [安装版 · Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.5.0/DexGraft-1.5.0-Setup-x64.exe)
- [便携版 · Portable](https://github.com/GavinYeow123/DexGraft/releases/download/v1.5.0/DexGraft-1.5.0-Portable-x64.zip)
- [源码 · Source](https://github.com/GavinYeow123/DexGraft/releases/download/v1.5.0/DexGraft-1.5.0-Source.zip)
- [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.5.0/SHA256SUMS.txt)
- [安装与回退 · Guide](https://github.com/GavinYeow123/DexGraft/blob/v1.5.0/native/START-HERE.txt)
- [隐私 · Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.5.0/PRIVACY.md)
