## DexGraft 1.3.1 · Windows x64

**本次升级使用完整包，包括从 v1.3.0 升级。** 等任务完成，完全退出 Codex 和托盘，再从增强入口启动。

[下载安装版](https://github.com/GavinYeow123/DexGraft/releases/download/v1.3.1/DexGraft-1.3.1-Setup-x64.exe) · [便携版](https://github.com/GavinYeow123/DexGraft/releases/download/v1.3.1/DexGraft-1.3.1-Portable-x64.zip) · [源码](https://github.com/GavinYeow123/DexGraft/releases/download/v1.3.1/DexGraft-1.3.1-Source.zip) · [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.3.1/SHA256SUMS.txt)

### 本次更新

- 修复切换「请求批准」「帮我批准」「完全访问权限」后，输入框里的上下文、速度和额度图标可能一起移到右上方的问题。
- 切换对话时，额度图标会短暂等待模型选择器加载，减少先出现在左侧再跳回模型旁的情况。

### 升级与回退

v1.3.0、v1.2.0、v1.1.0、v1.0.0、公开版 beta.3 和 beta.5 可通过「设置 → 关于与更新」下载对应完整包。手动更新时选择「下次启动安装」。本次原生组件已更新，需要重新增强启动。更早版本请按[随包指南](https://github.com/GavinYeow123/DexGraft/blob/v1.3.1/native/START-HERE.txt)手动升级。

回退前先导出偏好。回到 v1.3.0 或 v1.2.0 可保留「子智能体实时状态」的关闭设置。回到 v1.1.0 或更早版本前，若已关闭该功能，请重新开启并等候保存。回到 v1.0.0 或更早版本前还需重置曾修改的「趣味思考」。增强启动会开放本机调试端口，统计可能读取包含正文的日志。[隐私说明](https://github.com/GavinYeow123/DexGraft/blob/v1.3.1/PRIVACY.md)

## English

**This release requires a full package, including upgrades from v1.3.0.** Finish your work, fully quit Codex and its tray process, then use the enhanced launcher.

[Windows Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.3.1/DexGraft-1.3.1-Setup-x64.exe) · [Portable ZIP](https://github.com/GavinYeow123/DexGraft/releases/download/v1.3.1/DexGraft-1.3.1-Portable-x64.zip)

- Keep context, speed and quota indicators in the composer when the approval mode changes or the permission menu has its own wrapper.
- Wait briefly for the model picker when switching chats so the quota indicator can appear beside it without jumping across the toolbar.

From v1.3.0, v1.2.0, v1.1.0, v1.0.0, public beta.3 or beta.5, get the full package in **Settings → About & updates**. For manual updates, choose **Install on next launch**. The new native components take effect on the next enhanced launch. Earlier builds need a manual upgrade.

Before rollback, export preferences. **Live subagent status** can stay off for v1.3.0 or v1.2.0. For v1.1.0 and earlier, turn it back on if disabled and wait for the save to finish. For v1.0.0 and earlier, also reset **Playful thinking** if customized. Enhanced launch opens a local debugging port. Logs used for stats may contain chat text. [Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.3.1/PRIVACY.md#privacy-and-local-data)

Native 0.15.0.16 · Adapter 0.18.1 · Ed25519-signed manifests. Windows executables have no Authenticode signature. Windows 程序未做 Authenticode 签名，在线更新使用 Ed25519 签名清单。
