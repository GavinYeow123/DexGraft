**安装版和便携版都能在「设置 → 关于与更新」检查、下载和安排更新了。** 从 beta.2 或更早版本升级，需要先手动安装本版一次。

[下载 Windows x64 安装版](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.3/DexGraft-1.0.0-beta.3-Setup-x64.exe) · [下载便携版](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.3/DexGraft-1.0.0-beta.3-Portable-x64.zip) · [源码包](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.3/DexGraft-1.0.0-beta.3-Source.zip) · [SHA-256 校验](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.3/SHA256SUMS.txt)

### 首次升级

- **安装版**可从原版 0.15.0 R1、beta、beta.1 和 beta.2 原位升级。等任务完成，完全退出 Codex、托盘和维护中心，再运行安装器。Beta 原位升级会保留已保存的隐私选择、更新选项和仍符合保留策略的概览缓存。
- **便携版**请先导出普通偏好，若复用过快捷方式，先在旧版中还原。将 ZIP 解压到独立的可写空目录，打开 `Launcher.exe`，导入偏好并核对隐私选项。请保留旧目录，避免混用不同版本的文件。

### 后续更新

- 新装预发布版默认使用 **Beta** 渠道。已有的渠道选择会保留。想继续接收测试版，请确认选择了 Beta。Stable 仅接收正式版。
- 默认每 12 小时自动检查，自动下载和安装默认关闭。更新前验证 Ed25519 签名清单和包的 SHA-256，根据兼容性选择适配器增量包或完整包。
- 选择「下次启动安装」后可以继续当前任务。完全退出 Codex 及托盘，再从增强入口启动时才会切换。支持恢复上一版，首次启动未确认时会在下一次冷启动回退。

[安装与恢复](https://github.com/GavinYeow123/DexGraft/blob/v1.0.0-beta.3/native/START-HERE.txt) · [隐私与数据](https://github.com/GavinYeow123/DexGraft/blob/v1.0.0-beta.3/PRIVACY.md) · [第三方许可](https://github.com/GavinYeow123/DexGraft/blob/v1.0.0-beta.3/THIRD_PARTY_NOTICES.md)

---

### English

[Windows x64 setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.3/DexGraft-1.0.0-beta.3-Setup-x64.exe) · [Portable ZIP](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.3/DexGraft-1.0.0-beta.3-Portable-x64.zip) · [Source ZIP](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.3/DexGraft-1.0.0-beta.3-Source.zip) · [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.3/SHA256SUMS.txt)

Both editions now support **Settings → About & updates**. Users on beta.2 or earlier need one manual upgrade. Finish active tasks, quit Codex including the tray icon, and close Maintenance. Run Setup for an installed copy. For portable use, export preferences and restore managed shortcuts first, then extract into a new writable folder and launch `Launcher.exe`.

Fresh prerelease installations use Beta. Existing channel preferences are preserved. Checks run about every 12 hours. Automatic downloads and installation are off by default. DexGraft verifies a signed manifest and package hashes before staging a compatible adapter or full update. Changes apply on the next cold enhanced start, without closing active tasks. You can restore the previous version. An unconfirmed first start triggers rollback on the next cold start.

[Installation and recovery](https://github.com/GavinYeow123/DexGraft/blob/v1.0.0-beta.3/native/START-HERE.txt) · [Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.0.0-beta.3/PRIVACY.md#privacy-and-local-data) · [Third-party notices](https://github.com/GavinYeow123/DexGraft/blob/v1.0.0-beta.3/THIRD_PARTY_NOTICES.md)
