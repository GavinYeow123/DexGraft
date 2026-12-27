# DexGraft v1.12.1 · 额度趋势和请求记录按需加载

## 中文

- **首屏更轻**　首次打开额度趋势图或请求记录时，DexGraft 才把对应的界面代码和样式送入当前窗口。同一次挂载期间再次打开会复用代码。首次打开可能短暂显示加载提示，若加载失败，可在原位置重试。
- **切换与隐私**　关闭面板或切换会话后，迟到的结果不会覆盖新页面。查看当前会话的额度趋势仍无需开启跨会话读取。模块随安装包在本机提供，沿用已保存的偏好和隐私选择，无需额外下载脚本。
- **升级**　v1.10.0、v1.11.0 和 v1.12.0 用户可在「设置 → 关于与更新」安装签名适配器增量包，保留原生组件。若提示重启，请先完成任务，完全退出 Codex 和托盘，再从增强入口启动。Windows 程序未作 Authenticode 签名。

## English

- **Smaller initial payload** · DexGraft sends the quota chart and request history UI to the window when you first open each view. Reopening a view reuses its code until the widget reloads. A brief loading message may appear on first use. If loading fails, retry in place.
- **Navigation and privacy** · Late results cannot overwrite another view after you close a panel or switch conversations. Current-session quota trends still work with cross-session access off. All modules ship locally and use your existing preferences and permissions. No extra script downloads are required.
- **Updates** · From v1.10.0, v1.11.0 or v1.12.0, use **Settings → About & updates** for the signed adapter update. Native components stay in place. If prompted, finish work, quit Codex and its tray process, then use the enhanced launcher. Windows binaries have no Authenticode signature.

DexGraft 1.12.1 · Adapter 0.27.1 · Native 0.15.0.28

## 下载 · Downloads

- [安装版 · Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.12.1/DexGraft-1.12.1-Setup-x64.exe)
- [便携版 · Portable](https://github.com/GavinYeow123/DexGraft/releases/download/v1.12.1/DexGraft-1.12.1-Portable-x64.zip)
- [源码 · Source](https://github.com/GavinYeow123/DexGraft/releases/download/v1.12.1/DexGraft-1.12.1-Source.zip)
- [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.12.1/SHA256SUMS.txt)
- [安装与回退 · Guide](https://github.com/GavinYeow123/DexGraft/blob/v1.12.1/native/START-HERE.txt)
- [隐私 · Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.12.1/PRIVACY.md)
