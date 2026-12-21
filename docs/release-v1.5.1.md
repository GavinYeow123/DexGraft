## DexGraft 1.5.1 · Windows x64

适配 Codex 26.1215 的右栏和思考提示，新增「设置 → 请求记录」。

- **子智能体**　展开右侧摘要中的「子智能体」，可再次按组查看运行状态和用时。需允许跨会话读取，并开启「Token 与缓存」「包含子智能体」和「子智能体实时状态」。
- **趣味思考**　修复开始响应后短句消失的问题。工具进度、计时和审批提示保留原文。
- **请求记录**　查看最近的已完成响应，最多显示 200 条有用量记录的结果。展开一行可对照本轮配置、请求模型、日志提供的返回模型和后端指纹，并查看 Token 明细和 API 估算。查看「本机对话」需允许跨会话读取。
- **模型改道**　当前会话按轮次显示连接期间收到的改道通知。一轮可能包含多个请求，通知无法定位到某一条。模型名称或指纹差异不足以证明改道，没有通知也不能排除改道。

### 升级与回退

**从 v1.5.0 升级也需要完整包。** 安装版和便携版均可在「设置 → 关于与更新」选择「下次启动安装」。等任务结束，完全退出 Codex 和托盘，再从增强入口启动。

支持从 v1.5.0、v1.4.1、v1.4.0、v1.3.1、v1.3.0、v1.2.0、v1.1.0、v1.0.0、公开版 beta.3 和 beta.5 在线升级。更早版本请按指南手动升级。

回退前请导出普通偏好。回到 v1.5.0 可保留 v1.5 新增偏好。回到 v1.4.1 或更早版本前，请按指南将这组偏好恢复默认并等候保存。回退或卸载会保留已写入 Codex 的对话设置。增强启动会开放本机调试端口，统计可能读取含正文的日志。

## English

This release restores two features in Codex 26.1215 and adds **Settings → Request history**.

- Expand **Subagents** in the right summary to see status and elapsed time by group again. Enable cross-session access, Tokens and cache, Include subagents and Live subagent status.
- **Playful thinking** keeps displaying phrases after a response starts. Tool progress, timers and approval prompts keep their original text.
- **Request history** shows up to 200 recent completed responses with usage records. Expand a row to compare the configured and requested models with any returned model and backend fingerprint in the log. Check token counts and API estimates. **This device** requires cross-session access.
- **Reroute notices** received while attached to the current session identify a turn. A turn can include several requests. A notice cannot pinpoint one request. Different model names or fingerprints alone cannot prove a reroute. A missing notice cannot rule one out.

**Both editions require a full package, even from v1.5.0.** Choose **Install on next launch** in **Settings → About & updates**. Finish tasks, fully quit Codex and its tray process, then use the enhanced launcher.

Online upgrades support v1.5.0, v1.4.1, v1.4.0, v1.3.1, v1.3.0, v1.2.0, v1.1.0, v1.0.0, public beta.3 and beta.5. Earlier versions need a manual upgrade.

Export preferences before rollback. You can keep v1.5 preferences when returning to v1.5.0. For v1.4.1 or earlier, reset these options as described in the guide and wait for the save. Rollback and uninstall keep settings saved to Codex. Enhanced startup opens a local debugging port. Logs may contain messages.

### 下载 · Downloads

Native 0.15.0.20 · Adapter 0.20.1 · Ed25519-signed manifests · Windows executables have no Authenticode signature. 在线更新使用签名清单，Windows 程序未做 Authenticode 签名。

- [安装版 · Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.5.1/DexGraft-1.5.1-Setup-x64.exe)
- [便携版 · Portable](https://github.com/GavinYeow123/DexGraft/releases/download/v1.5.1/DexGraft-1.5.1-Portable-x64.zip)
- [源码 · Source](https://github.com/GavinYeow123/DexGraft/releases/download/v1.5.1/DexGraft-1.5.1-Source.zip)
- [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.5.1/SHA256SUMS.txt)
- [安装与回退 · Guide](https://github.com/GavinYeow123/DexGraft/blob/v1.5.1/native/START-HERE.txt)
- [隐私 · Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.5.1/PRIVACY.md)
