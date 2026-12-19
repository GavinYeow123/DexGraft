## DexGraft 1.4.1 · Windows x64

新增上期用量对比、侧栏快捷菜单、对话配置对照、复制 `/compact` 和取消待安装更新。**从 v1.4.0 升级也需完整包**。等任务结束，完全退出 Codex 和托盘后再从增强入口启动。


### 新功能

- 在概览选择「近 7 天 → 与前 7 天对比」。沿用当前筛选和价格，比较 Token、输出、缓存命中率及 API 估算。覆盖不足的指标不计算变化。导出仍仅包含本期。
- 右键侧栏 DexGraft 或聚焦后按 Shift+F10，可直达概览、当前会话、账号额度、设置和更新。
- 「设置 → 对话」分别显示用户配置、本机解析值和当前会话上报的窗口容量。切换分类保留草稿。保存后请重启 Codex 并新建对话，实际窗口受项目和模型限制。
- 上下文紧张时可复制 `/compact`，由你决定是否发送。右栏最多展示 12 个直接子任务，有遗漏时显示提示。
- 装好 v1.4.1 后，可在「设置 → 关于与更新」取消后续尚未开始的安装，保留下载包。回退后暂停对应版本的自动安装，仍可手动重试。

### 修复与升级

- 改善切换 ChatGPT、收起侧栏及 Codex 更新后的恢复。修正隐藏文本误计速度、详情主读数不一致、配置回执丢失及隐私缓存期限误改。改进设置搜索、CLI 核对、更新失败提示和双语日志。
- v1.4.0、v1.3.1、v1.3.0、v1.2.0、v1.1.0、v1.0.0、公开版 beta.3 和 beta.5 可在线获取完整包。手动更新请选择「下次启动安装」。更早版本请按随包指南手动升级。回退或卸载保留已写入 Codex 的对话配置。增强启动会开放本机调试端口，统计可能读取含正文的日志。

## English

**Use the full package, including from v1.4.0.** Choose **Install on next launch**, finish tasks, quit Codex and its tray process, then use the enhanced launcher.

- Compare matching periods in Overview with the same filters and prices. Exports still cover the current period only.
- Right-click DexGraft or press Shift+F10 on its sidebar entry for shortcuts.
- Compare user settings, resolved limits and the reported context capacity under Settings → Chats. Drafts survive category changes. Restart Codex and open a new chat after saving.
- Copy `/compact` when space runs low. You choose when to send it. The live summary indicates omitted agents.
- Once on v1.4.1, cancel a queued install before it starts and keep the download. Rollbacks pause automatic installation of the reverted release.
- Improved reconnection, visible speed estimates, configuration receipts, privacy choices, CLI checks and update messages.

Online upgrades support v1.4.0, v1.3.1, v1.3.0, v1.2.0, v1.1.0, v1.0.0, public beta.3 and beta.5. Earlier builds need a manual upgrade. Reverting or uninstalling keeps Codex chat settings. Enhanced mode opens a local debugging port. Logs may contain messages.

### 下载 · Downloads

[安装版 · Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.4.1/DexGraft-1.4.1-Setup-x64.exe) · [便携版 · Portable](https://github.com/GavinYeow123/DexGraft/releases/download/v1.4.1/DexGraft-1.4.1-Portable-x64.zip) · [源码 · Source](https://github.com/GavinYeow123/DexGraft/releases/download/v1.4.1/DexGraft-1.4.1-Source.zip) · [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.4.1/SHA256SUMS.txt)

[安装与回退 · Guide](https://github.com/GavinYeow123/DexGraft/blob/v1.4.1/native/START-HERE.txt) · [隐私 · Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.4.1/PRIVACY.md)

Native 0.15.0.18 · Adapter 0.19.1 · Ed25519-signed manifests · Windows executables have no Authenticode signature. 在线更新使用签名清单，Windows 程序未做 Authenticode 签名。
