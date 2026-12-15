## DexGraft 1.2.0 · Windows x64

**从 v1.1.0 升级到本版需要完整包和一次重新启动。** 装好 v1.2.0 后，后续兼容的增量更新才可在当前窗口直接生效。

[下载安装版](https://github.com/GavinYeow123/DexGraft/releases/download/v1.2.0/DexGraft-1.2.0-Setup-x64.exe) · [便携版](https://github.com/GavinYeow123/DexGraft/releases/download/v1.2.0/DexGraft-1.2.0-Portable-x64.zip) · [源码](https://github.com/GavinYeow123/DexGraft/releases/download/v1.2.0/DexGraft-1.2.0-Source.zip) · [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.2.0/SHA256SUMS.txt)

### 本次更新

- **子智能体**　展开 Codex 右侧摘要，按组查看最多 12 个直接子任务的状态和用时。点击一行，名称和头像唯一匹配时会打开原生详情。需要允许跨会话读取并启用「包含子智能体」和「Token 与缓存」。
- **更新提示**　默认约每 12 小时检查一次。侧栏出现「有更新」时，点击 DexGraft 直达「关于与更新」。
- **自动更新**　默认关闭。开启后自动检查、下载、验证，并自动安装同一主版本的更新。也可只开启自动下载。无论手动还是自动安装，兼容的同主版本签名增量包会在面板关闭后尝试重新加载插件。完整包、跨主版本更新、回退或无法直接应用时，需完全退出后再增强启动。
- **趣味思考**　默认开启，保留已保存的关闭设置。可在「设置 → 趣味思考」关闭。
- **发布验证**　并行运行隔离检查，合并重复测试，按提交核验主线结果与公开发行文件。

### 升级与回退

v1.1.0、v1.0.0、公开版 beta.3 和 beta.5 可在「设置 → 关于与更新」下载对应完整包，选择「下次启动安装」。等任务结束，完全退出 Codex 和托盘，再从增强入口启动。更早版本请按[随包指南](https://github.com/GavinYeow123/DexGraft/blob/v1.2.0/native/START-HERE.txt)手动升级。

回退前导出偏好。若关闭过「子智能体实时状态」，请重新开启并等候保存。回到 v1.0.0 或更早版本前还应重置已修改的「趣味思考」。增强启动开放本机调试端口，统计可能读取包含正文的日志。[隐私说明](https://github.com/GavinYeow123/DexGraft/blob/v1.2.0/PRIVACY.md)

## English

**Upgrading from v1.1.0 requires a full package and one restart.** Live updates apply to future compatible releases after you install v1.2.0.

[Windows Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.2.0/DexGraft-1.2.0-Setup-x64.exe) · [Portable ZIP](https://github.com/GavinYeow123/DexGraft/releases/download/v1.2.0/DexGraft-1.2.0-Portable-x64.zip)

- The right summary groups up to 12 direct subagents by status and shows elapsed time. Select a row to open native details for a unique name and avatar match. Requires cross-session access, Include subagents and Tokens and cache.
- Checks run about every 12 hours by default. When the **Update** badge appears, select DexGraft in the sidebar to open **About & updates**.
- **Update automatically** is off by default. Enable it to check, download and verify releases and install updates within the same major version. Downloads alone are also available. For manual or automatic installs of compatible signed adapter updates within the same major version, DexGraft tries to reload when the panel closes. Full packages, major upgrades, rollbacks and deferred updates need a fresh enhanced launch.
- Playful thinking now defaults to on and respects saved opt-outs. The release workflow runs isolated checks in parallel, avoids duplicate tests and verifies the commit and public assets.

From v1.1.0, v1.0.0, public beta.3 or beta.5, download the full package in **Settings → About & updates** and choose **Install on next launch**. Finish tasks, quit Codex and its tray process, then use the enhanced launcher. Earlier builds need a manual upgrade.

Before rollback, export preferences, turn Live subagent status back on if disabled and let it save. Reset customized Playful thinking settings before returning to v1.0.0 or earlier. Enhanced launch opens a local debugging port. Logs used for stats may contain chat text. [Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.2.0/PRIVACY.md#privacy-and-local-data)

Native 0.15.0.14 · Adapter 0.17.0 · Ed25519-signed manifests. Windows executables have no Authenticode signature. Windows 程序未做 Authenticode 签名，在线更新使用 Ed25519 签名清单。
