# DexGraft v1.5.4

## 中文

修复 Codex 压缩旧会话后，概览累计 Token 反而减少的问题。

- 概览和请求记录的「所有对话」现在分块读取普通日志与 Zstandard 压缩日志。跨分段的重复响应只计一次，单个分段支持到 256 MiB。
- 首次打开时会重新核验历史数据，可能需要多等一会儿。无需清空缓存或解压日志。缓存不保留对话正文。
- 扫描达到上限、格式不支持或记录无法核实时，概览会提示缺口。统计仍按所选时段内可归属的响应计算，输入包含缓存命中。

**v1.5.3 安装版和便携版**可在「关于与更新」应用签名增量包。原生组件保持不变。v1.5.2 及更早的在线更新版本仍需完整包，请在任务结束后退出客户端和托盘，再从增强入口启动。

回退到 v1.5.3 请使用更新页的回退功能，完成后检查隐私和更新设置。

## English

Fixed falling Overview totals after Codex compresses older conversations.

- The All conversations view in Overview and Requests now reads plain and Zstandard logs in chunks. Repeated responses across parts count once. Each decoded part can be up to 256 MiB.
- The first scan rechecks local history and may take longer. There is no need to clear the cache or extract files. Cached statistics exclude conversation text.
- Overview reports skipped formats, scan limits and incomplete records. Totals count attributable responses in the selected period, including cached input.

**Setup and portable users on v1.5.3** can apply the signed adapter update in About & updates. Native components stay unchanged. Older online updaters still need a full package. Finish active tasks, exit Codex and the tray process, then launch with DexGraft.

Use the updater to roll back to v1.5.3 and check your privacy and update settings afterward.

DexGraft 1.5.4 · Adapter 0.20.4 · Native 0.15.0.22

## 下载 · Downloads

- [安装版 · Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.5.4/DexGraft-1.5.4-Setup-x64.exe)
- [便携版 · Portable](https://github.com/GavinYeow123/DexGraft/releases/download/v1.5.4/DexGraft-1.5.4-Portable-x64.zip)
- [源码 · Source](https://github.com/GavinYeow123/DexGraft/releases/download/v1.5.4/DexGraft-1.5.4-Source.zip)
- [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.5.4/SHA256SUMS.txt)
- [安装与回退 · Guide](https://github.com/GavinYeow123/DexGraft/blob/v1.5.4/native/START-HERE.txt)
- [隐私 · Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.5.4/PRIVACY.md)
