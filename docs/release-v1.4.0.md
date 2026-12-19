## DexGraft 1.4.0 · Windows x64

**从 v1.3.1 升级也需要完整包。** 打开「设置 → 关于与更新」，检查并下载更新，选择「下次启动安装」。等任务结束，完全退出 Codex 和托盘，再从增强入口启动。

[下载安装版](https://github.com/GavinYeow123/DexGraft/releases/download/v1.4.0/DexGraft-1.4.0-Setup-x64.exe) · [便携版](https://github.com/GavinYeow123/DexGraft/releases/download/v1.4.0/DexGraft-1.4.0-Portable-x64.zip) · [源码](https://github.com/GavinYeow123/DexGraft/releases/download/v1.4.0/DexGraft-1.4.0-Source.zip) · [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.4.0/SHA256SUMS.txt)

### 本次更新

- **对话设置**　在「设置 → 对话」调整上下文窗口大小和每个对话的子智能体并发上限。主智能体不计入上限。点击「保存到 Codex」写入用户级配置，清空某项再保存可恢复默认。建议重启 Codex 后新建对话。实际可用窗口受模型和项目限制。
- **输入框**　Codex 主对话有消息后才显示上下文和速度。空对话、ChatGPT 和侧边对话均隐藏这两项。移除输入框额度图标，仍可从侧栏查看账号额度和趋势。
- **动态估速**　开启「分析上下文构成」后，按最近 3 秒可见回复的文字增量估速，每 400 毫秒采样。没有连续输出时，回到已上报的本轮或上轮均速。可见输出估值不计入费用和历史统计。
- **API 单价**　兼容 OpenAI 新版价格表，修复单价更新时的格式错误。
- **更新后重连**　Codex 更新重启时，若保留更新标记和原调试端口，DexGraft 会短暂等待并在核验后重连。若 Windows 以普通模式重启或核验失败，请等任务结束，完全退出客户端和托盘，再从增强入口启动。

### 升级与回退

v1.3.1、v1.3.0、v1.2.0、v1.1.0、v1.0.0、公开版 beta.3 和 beta.5 可在线更新。更早版本请按[随包指南](https://github.com/GavinYeow123/DexGraft/blob/v1.4.0/native/START-HERE.txt)手动升级。回退前请导出偏好。回退或卸载 DexGraft 会保留写入 Codex 的对话设置。增强启动会开放本机调试端口，统计可能读取含正文的日志。[隐私说明](https://github.com/GavinYeow123/DexGraft/blob/v1.4.0/PRIVACY.md)

## English

**Use the full package, including when upgrading from v1.3.1.** Open **Settings → About & updates**, download the update and choose **Install on next launch**. Finish your tasks, fully quit Codex and its tray process, then use the enhanced launcher.

[Windows Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.4.0/DexGraft-1.4.0-Setup-x64.exe) · [Portable ZIP](https://github.com/GavinYeow123/DexGraft/releases/download/v1.4.0/DexGraft-1.4.0-Portable-x64.zip)

- **Settings → Chats** sets the context window and concurrent subagent limit per chat, excluding the main agent. Save to Codex updates your user configuration. Clear a field and save to restore its default. Restart Codex and open a new chat. Model and project limits still apply.
- Context and speed appear only in main Codex chats with messages. They stay hidden in ChatGPT and side chats. Use the sidebar for quota and trends.
- With **Analyze context composition** on, dynamic speed samples visible reply growth every 400 ms over a 3-second window. Pauses restore the reported turn estimate or previous average. These estimates stay out of costs and history.
- Price refresh now accepts the updated OpenAI pricing table.
- DexGraft can reconnect after a verified Codex update restart that preserves the update marker and original debugging port. Ordinary restarts and failed verification still require manual recovery.

Online updates support v1.3.1, v1.3.0, v1.2.0, v1.1.0, v1.0.0, public beta.3 and beta.5. Earlier builds need a manual upgrade. Export preferences before rollback. Removing or rolling back DexGraft keeps your Codex chat settings. Enhanced launch opens a local debugging port. Logs may include chat text. [Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.4.0/PRIVACY.md#privacy-and-local-data)

Native 0.15.0.17 · Adapter 0.19.0 · Ed25519-signed manifests. Windows executables have no Authenticode signature. Windows 程序未做 Authenticode 签名，在线更新使用 Ed25519 签名清单。
