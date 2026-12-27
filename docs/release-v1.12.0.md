# DexGraft v1.12.0 · 子智能体详情、用量追踪与设置

## 中文

- **右栏子智能体**　增强列表把失败和中断置顶，「进行中」标出等待数量。混合列表里的成功任务达到 3 项时默认收起。悬停任务行或用键盘聚焦，可区分指派模型与最近响应模型，并查看推理档位、最近活动时间和子任务独立累计 Token。开启上下文圆环后还可查看窗口占用。实时摘要最多核实 12 个直接子任务，优先显示活跃任务和已知异常。原生列表已有任务行时就地标注，无法唯一匹配时保留原生导航。此功能需要允许跨会话读取，并开启「包含子智能体」「Token 与缓存」和「子智能体实时状态」。
- **上下文与速度**　查看窗口占用趋势、离提醒阈值还有多少空间，以及压缩前后的净变化。缺少可比上报时保留空缺。速度浮窗区分整轮和最终回复，样本足够时可比较同模型、同档位的历史表现。模型和推理档位的切换分别标明。
- **从峰值查到单条请求**　在概览或会话分析中固定时段，查看最近 200 条记录中的匹配项。按费用、输入或命中率等排序，展开一条请求查看估算分项或缺价原因。汇总覆盖所有匹配页。会话明细还可查看日内趋势和模型占比。概览明确区分总预算进度和筛选结果对预算的贡献。
- **额度与设置**　周额度可与上周同期对照，缺测不计作零消耗。可从提醒设置打开对应的预算周期。设置支持搜索、预览、按组恢复和撤销。「显示」可直接切换界面语言，沿用已保存的权限。普通偏好保存失败可就地重试。
- **数据与界面**　改善连续日志的用量归属和冲突处理。合并重复样式、精简双语词表的存储格式，为渲染器留出空间，保留原有总量上限。
- **升级**　v1.10.0 和 v1.11.0 请在「设置 → 关于与更新」安装签名适配器增量包，沿用原生组件。v1.5.3 至 v1.9.0 可用签名组件包，更早的受支持版本使用完整包。若提示重启，请先完成任务，完全退出 Codex 和托盘，再从增强入口启动。Windows 程序未作 Authenticode 签名。

## English

- **Subagents in the right sidebar** · The enhanced list puts failures and interruptions first and counts waiting tasks under **In progress**. In mixed lists, three or more successes collapse by default. Hover over a row or focus it with the keyboard to see the assigned or latest reported model, effort, latest activity time and the subagent’s own token total. Enable the context ring to see window usage. The summary checks up to 12 direct subagents, prioritizing active tasks and known issues. Native rows keep their controls. DexGraft opens details only on a unique match. This feature requires cross-session access, **Include subagents**, **Tokens and cache** and **Live subagent status**.
- **Context and speed** · Inspect context history, distance to a warning threshold and net changes after compaction. Gaps mark missing comparisons. Check full-turn and final-reply speeds separately and compare earlier turns at the same model and effort when samples allow. Model and effort changes have separate labels.
- **From a peak to a request** · Pin an interval in Overview or Session analysis and find matches in the latest 200 records. Sort by cost, input or cache hit rate, then expand a request for itemized estimates or missing rates. Totals cover all matching pages. Session details show intraday trends and model shares. Overview separates total budget progress from the filtered contribution.
- **Quota and settings** · Compare your remaining quota with the same point last week. Missing readings stay unknown. Open the matching budget period from Alerts. Search preferences, preview changes, undo group resets and retry failed saves. Change the interface language under Display using saved permissions.
- **Data and layout** · Improved usage attribution across log segments and handling of conflicting reports. Shared styles and more compact translation tables free up space under the existing renderer limit.
- **Updates** · From v1.10.0 or v1.11.0, use **Settings → About & updates** for the signed adapter update. Native components stay in place. Versions v1.5.3 through v1.9.0 can use signed components. Earlier supported versions use full packages. If prompted, finish work, quit Codex and its tray process, then use the enhanced launcher. Windows binaries have no Authenticode signature.

DexGraft 1.12.0 · Adapter 0.27.0 · Native 0.15.0.28

## 下载 · Downloads

- [安装版 · Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.12.0/DexGraft-1.12.0-Setup-x64.exe)
- [便携版 · Portable](https://github.com/GavinYeow123/DexGraft/releases/download/v1.12.0/DexGraft-1.12.0-Portable-x64.zip)
- [源码 · Source](https://github.com/GavinYeow123/DexGraft/releases/download/v1.12.0/DexGraft-1.12.0-Source.zip)
- [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.12.0/SHA256SUMS.txt)
- [安装与回退 · Guide](https://github.com/GavinYeow123/DexGraft/blob/v1.12.0/native/START-HERE.txt)
- [隐私 · Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.12.0/PRIVACY.md)
