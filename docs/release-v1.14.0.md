# DexGraft v1.14.0 · 周额度复盘与大日志统计

## 中文

- **按重置周期看用量**　从已绑定的 Codex 主对话打开「账号额度 → 周额度复盘」。比较各期累计、相同用时，或第一次用到 10%、50%、80% 时的本机用量。按项目、分区、模型、思考档位和匿名对话查看明细，可导出 CSV 和 Markdown 简报。
- **标注重置原因**　根据额度上报估算周期边界，区分按期重置、套餐变化和提前恢复。公开批次匹配和疑似用卡都是线索。选中周期后可以保存本机标注，也可恢复自动判断。标注不会改变用量或兑换重置卡。
- **修复历史漏计**　普通日志和 Zstandard 压缩日志的单段读取上限提高至 1 GiB。分段日志中重复出现的有效会话头不再导致复盘遗漏主对话和关联子智能体。账号或用户范围冲突时仍不合并。
- **范围与升级**　复盘需要启用跨会话读取、账号额度、用量概览和本机同周期记录。API 折算仅供参考。v1.13.0 用户请在「设置 → 关于与更新」使用分组更新。更早的受支持版本可直接在线升级。请按提示完成切换或重启。

## English

- **Weekly quota review.** From a bound Codex chat, open Account quota → Weekly quota review. Compare totals, elapsed time or the first reading at 10%, 50% or 80% usage. Explore projects, sections, models, reasoning effort and anonymous chats. Export cycle summaries as CSV or Markdown.
- **Reset labels.** Review estimated boundaries, scheduled resets, plan changes and early refills. Announcement matches and possible banked resets are hints. Save a local label or restore automatic detection. Labels never change usage or redeem a reset.
- **History fixes.** Plain and Zstandard logs now support up to 1 GiB per decoded part. Repeated verified headers across rotations retain main chats and their subagents. Conflicting account or user scopes stay separate.
- **Access and updates.** Enable cross-session access, quota windows, usage overview and device quota history. API equivalents are estimates. Use Settings → About & updates for a signed group update from v1.13.0 or a direct upgrade from an earlier supported version.

DexGraft 1.14.0 · Adapter 0.29.0 · Native 0.15.0.29

## 下载 · Downloads

- [安装版 · Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.14.0/DexGraft-1.14.0-Setup-x64.exe)
- [便携版 · Portable](https://github.com/GavinYeow123/DexGraft/releases/download/v1.14.0/DexGraft-1.14.0-Portable-x64.zip)
- [源码 · Source](https://github.com/GavinYeow123/DexGraft/releases/download/v1.14.0/DexGraft-1.14.0-Source.zip)
- [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.14.0/SHA256SUMS.txt)
- [升级与回退 · Guide](https://github.com/GavinYeow123/DexGraft/blob/v1.14.0/native/START-HERE.txt)
- [隐私 · Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.14.0/PRIVACY.md)
