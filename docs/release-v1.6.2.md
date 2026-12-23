# DexGraft v1.6.2

## 中文

- 概览卡片更紧凑。价格、汇率和扫描范围可在「单价与明细」和「统计口径」中查看。
- 精简设置、请求记录、用量明细、账号额度及 Windows 安装和维护窗口的中英文说明。权限不足、数据不完整和需要确认的操作仍有提示。
- 修复周额度周期识别。优先使用当前会话的上报，允许跨会话读取时可补用同一账号的有效记录。多个周期冲突时不混算。
- 补计部分旧版子智能体日志中可核实的用量，避免重复计入已有响应或继承自父会话的用量。
- 安装版和便携版均可在线更新。v1.6.1、v1.6.0 及 v1.5.3 至 v1.5.5 可下载签名原生组件并复用匹配的运行时。若需重启，请在任务结束后完全退出 Codex 和托盘，再从增强入口启动。
- 在线更新会验证发布签名和文件摘要。Windows 可执行文件未作 Authenticode 签名。

## English

- Overview cards use less space. Open Price details or How usage is counted for pricing, exchange rates and scan coverage.
- Shorter Chinese and English labels in settings, request history, usage details, quota, Windows Setup and Maintenance. Permission issues, incomplete records and confirmation prompts remain visible when relevant.
- Fixed weekly quota selection. The current session takes priority. With cross-session access, matching account records can supply a missing cycle. Conflicting cycles stay separate.
- Recovered verifiable usage from older subagent logs while excluding inherited usage and duplicate responses.
- Setup and portable editions support online updates. Versions 1.6.1, 1.6.0 and 1.5.3 through 1.5.5 can download signed native components and reuse a matching runtime. If a restart is needed, finish your tasks, quit Codex and its tray process, then launch through DexGraft.
- Online updates verify release signatures and file digests. The Windows executables are not Authenticode signed.

DexGraft 1.6.2 · Adapter 0.21.2 · Native 0.15.0.24

## 下载 · Downloads

- [安装版 · Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.6.2/DexGraft-1.6.2-Setup-x64.exe)
- [便携版 · Portable](https://github.com/GavinYeow123/DexGraft/releases/download/v1.6.2/DexGraft-1.6.2-Portable-x64.zip)
- [源码 · Source](https://github.com/GavinYeow123/DexGraft/releases/download/v1.6.2/DexGraft-1.6.2-Source.zip)
- [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.6.2/SHA256SUMS.txt)
- [安装与回退 · Guide](https://github.com/GavinYeow123/DexGraft/blob/v1.6.2/native/START-HERE.txt)
- [隐私 · Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.6.2/PRIVACY.md)
