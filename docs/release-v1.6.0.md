# DexGraft v1.6.0

## 中文

这次更新重做了概览、当前会话和设置页，也调整了安装与维护中心。支持 Windows x64 安装版和便携版。

- **概览**　按项目筛选两期用量、费用和活跃主对话。点击变化最大的模型可继续筛选。日历支持双击或 Shift+Enter 查看当天，趋势图保留峰谷和缺测。
- **请求记录**　在获准的最近 200 条记录内搜索模型和指纹，按证据或子智能体筛选，排序后每页显示 12、25 或 50 条。单条统计可复制为 JSON，排除正文、指纹和内部标识。
- **当前会话**　用量明细、模型切换、压缩与速度分开查看。概览和会话都能直接下载 JSON、CSV，也可预览、切换字段语言或复制 Markdown 简报。
- **设置**　宽屏左栏、窄屏横向导航。场景快填保留手填压缩阈值。调整草稿后仍需点「保存到 Codex」。更新策略可选手动、仅检查、自动下载、自动更新，保留旧选择和已有排期。
- **操作与维护**　页面快捷键默认关闭。开启后支持在已识别的主对话输入框打开面板。提醒可以单独暂停和关闭。维护中心按状态突出更新或修复，并区分启动、恢复与卸载后果。

**升级须知**　本版包含原生组件变更。从 v1.5.5 等支持在线更新的旧版升级，请在「设置 → 关于与更新」检查更新并按提示安装。兼容的旧版可复用本机运行时。若提示重启，请先保存工作，完全退出 Codex 和托盘，再从增强入口启动。手动安装可选 Setup，便携版请解压至新目录并保留原目录。回退前请查看仓库中的升级与回退说明。

Windows 可执行文件没有 Authenticode 签名，在线更新会独立验证发布签名与文件校验和。

## English

DexGraft v1.6.0 redesigns Overview, Current session, Settings, Setup and Maintenance for Windows x64.

- **Overview** filters both periods by project, including cost and distinct active chats. Select a model change to filter further. Double-click a day or press Shift+Enter to see intervals. Trends preserve peaks, valleys and gaps.
- **Request history** lets you search models and fingerprints, filter evidence and subagents, then sort and page through up to 200 authorized records. Copy one record as JSON without chat text, fingerprints or internal IDs.
- **Current session** separates usage, model changes, compaction and speed. Download JSON or CSV, preview either field language or copy a Markdown brief from Overview or session details.
- **Settings** uses a side rail or a single scrolling row. Presets preserve manual compaction thresholds. Drafts require an explicit save. Choose manual checks, checks only, automatic downloads or automatic updates. Existing preferences and schedules are preserved.
- **Controls and recovery** add individually dismissible alerts, opt-in shortcuts for a verified main composer and clearer recovery actions in Maintenance.

**Upgrading**　This version changes native components. On v1.5.5 and other supported releases, check for updates in Settings → About & updates and follow the prompts. Compatible clients can reuse their installed runtime. If a restart is required, save your work, fully quit Codex and its tray process, then use the enhanced launcher. For manual installation, use Setup or extract the portable ZIP into a fresh folder. Keep the old folder and review rollback instructions first.

Windows executables lack Authenticode signatures. The updater verifies release signatures and file checksums independently.

DexGraft 1.6.0 · Adapter 0.21.0 · Native 0.15.0.23

## 下载 · Downloads

- [安装版 · Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.6.0/DexGraft-1.6.0-Setup-x64.exe)
- [便携版 · Portable](https://github.com/GavinYeow123/DexGraft/releases/download/v1.6.0/DexGraft-1.6.0-Portable-x64.zip)
- [源码 · Source](https://github.com/GavinYeow123/DexGraft/releases/download/v1.6.0/DexGraft-1.6.0-Source.zip)
- [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.6.0/SHA256SUMS.txt)
- [安装与回退 · Guide](https://github.com/GavinYeow123/DexGraft/blob/v1.6.0/native/START-HERE.txt)
- [隐私 · Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.6.0/PRIVACY.md)
