# DexGraft v1.16.0 · 周额度复盘与请求分析

## 中文

- **按相同进度复盘额度**　在「账号额度」顶部点「周额度复盘」。系统会从前 12、24、48 小时中选择两期同套餐且都有数据的最长时段。也可手动比较各期累计，或首次用到 10%、50%、80% 额度时的用量。摘要、指标和曲线同步切换。
- **查看额度用在哪里**　在「用量去向」按项目、分区、模型、思考档位或匿名对话展开整期明细。在「历史周期」选择参照、交换两期或导出汇总。展开重置原因可查看依据并标注。每点输出按账号已用额度和本机记录折算，API 费用仅供参考。
- **追查高消耗请求**　原「会话分析」独立入口已移除。现在可在「请求分析」按对话、轮次或逐条请求查看，筛选用量异常、缓存命中率下降等情况，再展开执行时间轴。从复盘点「查看整期请求」可核对同账号、同用户的同期记录，无法据此分摊单条请求的官方额度扣减。
- **改善连接恢复**　页面已连接但暂时无响应时，DexGraft 会尝试恢复连接，不会自动重放操作。若 Codex 更新后没有保留调试端口，请等任务结束，从系统托盘退出 Codex，再启动增强版。
- **升级**　v1.13.0 至 v1.15.1 可在「设置 → 关于与更新」安装签名分组更新。保留现有偏好与隐私选择。

## English

- **Compare weekly quota at the same point in each cycle.** Select **Weekly quota review** in **Account quota**. Automatic mode uses the longest shared 12, 24 or 48 hour preset with data on the same plan. Choose cycle totals or the first reading at 10%, 50% or 80% usage to update the summary, metrics and chart together.
- **Explore usage.** Expand the selected cycle’s breakdown by project, section, model, reasoning effort or anonymous chat. In **Past cycles**, select a reference, swap cycles or export totals. Expand the reset cause to inspect or label it. Per-point output combines account usage and local records. API values are estimates.
- **Investigate spikes.** The separate Session analysis page has been removed. **Request analysis** groups activity by chat, turn or individual request. Filter unusual usage or cache hit rate drops and inspect the execution timeline. **All cycle requests** shows records for the verified account and user over the selected cycle. It cannot determine individual quota charges.
- **Recover from stalls.** DexGraft tries to reconnect when an attached page stops responding, without replaying actions. If Codex restarts without its debugging port, finish your tasks, quit from the tray and relaunch with enhancements.
- **Updating.** From v1.13.0 through v1.15.1, use the signed group update in Settings → About & updates. Your preferences and privacy choices carry over.

DexGraft 1.16.0 · Adapter 0.31.0 · Native 0.15.0.29

## 下载 · Downloads

- [安装版 · Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.16.0/DexGraft-1.16.0-Setup-x64.exe)
- [便携版 · Portable](https://github.com/GavinYeow123/DexGraft/releases/download/v1.16.0/DexGraft-1.16.0-Portable-x64.zip)
- [源码 · Source](https://github.com/GavinYeow123/DexGraft/releases/download/v1.16.0/DexGraft-1.16.0-Source.zip)
- [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.16.0/SHA256SUMS.txt)
- [升级与回退 · Guide](https://github.com/GavinYeow123/DexGraft/blob/v1.16.0/native/START-HERE.txt)
- [隐私 · Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.16.0/PRIVACY.md)
