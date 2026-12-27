# DexGraft v1.13.0 · 分组更新与跨版本迁移

## 中文

- **首次迁移**　从 v1.12.1 或更早的受支持版本直接检查更新，无需逐版安装。更新器会按原生兼容性选择签名组件或对应的完整包。如果提示重启，请先完成任务，完全退出 Codex 和托盘进程，再从增强入口启动。
- **同代增量更新**　下载时核对签名索引和已有文件，只获取缺少或变化的资源组。程序、按需视图和可可图片分别计量。所有资源会先在本地重建并校验，使用功能时不需要下载代码。
- **回退**　保留已验证的上一版供离线恢复。通过「设置 → 关于与更新」安排回退。使用离线安装器降级前请核对偏好兼容性和安全模式说明。Windows 程序未作 Authenticode 签名。

## English

- **Migration** · Check for updates directly from v1.12.1 or an earlier supported release. The updater selects signed components or a full package for your edition. If a restart is required, finish your work, quit Codex and its tray process and use the enhanced launcher.
- **Compatible updates** · The updater validates a signed index and existing files, downloads missing or changed groups, and verifies the reconstructed version before activation. Core code, on-demand views and Keke artwork can update independently. Opening a view never downloads code.
- **Rollback** · The previous verified version remains available offline. Schedule rollback under Settings → About & updates. Review preference compatibility and safe mode before downgrading with Setup. Windows binaries have no Authenticode signature.

DexGraft 1.13.0 · Adapter 0.28.0 · Native 0.15.0.29

## 下载 · Downloads

- [安装版 · Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.13.0/DexGraft-1.13.0-Setup-x64.exe)
- [便携版 · Portable](https://github.com/GavinYeow123/DexGraft/releases/download/v1.13.0/DexGraft-1.13.0-Portable-x64.zip)
- [源码 · Source](https://github.com/GavinYeow123/DexGraft/releases/download/v1.13.0/DexGraft-1.13.0-Source.zip)
- [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.13.0/SHA256SUMS.txt)
- [升级与回退 · Guide](https://github.com/GavinYeow123/DexGraft/blob/v1.13.0/native/START-HERE.txt)
- [隐私 · Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.13.0/PRIVACY.md)
