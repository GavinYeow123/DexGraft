# DexGraft v1.5.2

## 中文

- 修复长对话切换日志后上下文和速度停留在旧记录的问题。继续使用原对话即可，旧版单文件日志仍受支持。
- 概览和跨会话请求记录按对话合并分段。相同响应只计一次，累计用量快照不会重复加入费用。无法确认归属的日志会跳过。
- 请求记录移至概览旁。缺少数据时隐藏相应详情和筛选项。
- 在原有读取授权范围内，可按对话 ID 只读查询本地索引中的日志路径。索引不可用时按日志目录查找。

Windows x64 安装版和便携版均使用完整包。请等任务完成，完全退出客户端和托盘后再切换。回退到 v1.5.1 可使用该版原始便携 ZIP。请先备份偏好，回退后重新核对隐私设置。

## English

- Context and speed now follow the active log when a long conversation rotates. Existing single-file conversations remain supported.
- Overview and cross-session request history combine segments by thread and count each response once. Cumulative snapshots are excluded from billing totals. Ambiguous logs are skipped.
- Request history is next to Overview. Unavailable details and filters are hidden.
- Within existing read permissions, a read-only lookup by thread ID can locate the active log in the local index. Directory discovery remains available without the index.

Both Windows x64 editions require a full package. Finish active tasks and exit the client and tray before switching. Back up preferences before rolling back with the original v1.5.1 portable ZIP and review privacy settings afterward.

DexGraft 1.5.2 · Adapter 0.20.2 · Native 0.15.0.21

## 下载 · Downloads

- [安装版 · Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.5.2/DexGraft-1.5.2-Setup-x64.exe)
- [便携版 · Portable](https://github.com/GavinYeow123/DexGraft/releases/download/v1.5.2/DexGraft-1.5.2-Portable-x64.zip)
- [源码 · Source](https://github.com/GavinYeow123/DexGraft/releases/download/v1.5.2/DexGraft-1.5.2-Source.zip)
- [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.5.2/SHA256SUMS.txt)
- [安装与回退 · Guide](https://github.com/GavinYeow123/DexGraft/blob/v1.5.2/native/START-HERE.txt)
- [隐私 · Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.5.2/PRIVACY.md)
