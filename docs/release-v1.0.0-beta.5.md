**DexGraft v1.0.0-beta.5 · Windows x64**　这次更新包含新的启动器、安装器和维护中心。beta.3 用户可在「设置 → 关于与更新」选择 **Beta** 渠道检查更新，安装版和便携版都会获取各自的完整包。

[安装版](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.5/DexGraft-1.0.0-beta.5-Setup-x64.exe) · [便携版](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.5/DexGraft-1.0.0-beta.5-Portable-x64.zip) · [源码](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.5/DexGraft-1.0.0-beta.5-Source.zip) · [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.5/SHA256SUMS.txt)

beta.4 在发布前的卸载验证中发现编码兼容问题，未发布安装包。beta.5 已修复该问题，可直接从 beta.3 更新。

### 主要变化

- 改善 Windows 启动、额度刷新、云同步桌面兼容性、更新锁回收和中断恢复。完整包下载改为写入临时文件并核验，减轻内存占用。
- 撤销跨会话授权会清理相关内存缓存。修复快速切换对话、跨时区扫描和短时读取失败时的统计显示问题。
- 改进设置搜索、未保存提示、图表、键盘导航和多屏缩放。统计导出的 JSON 键和 CSV 表头随界面语言变化，依赖中文字段的脚本请在中文界面导出。
- 新增 Windows 持续集成和源码 ZIP 逐文件验证，图标可离线重复构建。

### 升级与回退

可先选择「下次启动安装」，等任务完成并完全退出 Codex 和托盘后，再从增强入口启动。beta.2 及更早版本需手动迁移。原版 R1 及公开 beta 至 beta.3 的安装版可使用本版安装器。手动切换便携版前，先导出普通偏好并还原受管理的快捷方式，解压至新的可写空目录。若已创建英文开始菜单入口，退回旧版前先在本版维护中心还原原图标。

[安装与恢复](https://github.com/GavinYeow123/DexGraft/blob/v1.0.0-beta.5/native/START-HERE.txt) · [隐私](https://github.com/GavinYeow123/DexGraft/blob/v1.0.0-beta.5/PRIVACY.md) · [许可声明](https://github.com/GavinYeow123/DexGraft/blob/v1.0.0-beta.5/THIRD_PARTY_NOTICES.md)

### English

[Windows x64 Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.5/DexGraft-1.0.0-beta.5-Setup-x64.exe) · [Portable](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.5/DexGraft-1.0.0-beta.5-Portable-x64.zip) · [Source](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.5/DexGraft-1.0.0-beta.5-Source.zip) · [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.5/SHA256SUMS.txt)

The beta.4 tag did not ship binaries. This build fixes the uninstall helper’s UTF-8 handshake and upgrades directly from beta.3.

This release improves startup, cloud desktop compatibility, interrupted updates, privacy cache clearing and session tracking. It also improves settings search, charts, keyboard navigation and display scaling. JSON keys and CSV headers in statistics exports now follow the interface language. Choose Chinese before exporting if your scripts expect Chinese field names. Windows CI checks both packages and the contents of the source archive.

On beta.3, select **Beta** in Settings → About & updates. Both editions use a full update. Finish your tasks and quit Codex including its tray process before the next enhanced launch. Earlier versions require manual migration. Setup supports original R1 and public betas through beta.3. For a manual portable upgrade, export preferences, restore managed shortcuts and extract into a new writable folder. Restore any English Start menu shortcuts in Maintenance before downgrading.

Native file version 0.15.0.11. Adapter and uninstall registration remain at 0.15.0. Ed25519 protects update manifests. The Windows executables have no Authenticode signature.
