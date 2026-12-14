## DexGraft 1.1.0 · Windows x64

打开速度浮窗，就能看到这一轮跑了多久、整个会话累计运行了多久。账号额度环移到模型名称左侧，周额度图默认显示本周期。

[下载安装版](https://github.com/GavinYeow123/DexGraft/releases/download/v1.1.0/DexGraft-1.1.0-Setup-x64.exe) · [便携版](https://github.com/GavinYeow123/DexGraft/releases/download/v1.1.0/DexGraft-1.1.0-Portable-x64.zip) · [源码](https://github.com/GavinYeow123/DexGraft/releases/download/v1.1.0/DexGraft-1.1.0-Source.zip) · [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.1.0/SHA256SUMS.txt)

### 本次更新

- **会话计时**　累计时间排除两轮之间的空闲，重叠区间只计一次。能核实工具用时、首 Token 延迟时才显示。测速说明收进 ⓘ，更多统计中可查看主会话累计 API 估算。
- **账号额度**　输入框左侧保留上下文和速度，右侧额度环在空间不足时自动调整。浮窗显示余量、重置时间与近期变化。详情页支持本周期、近期消耗与周额度对比，可打开官方消耗分析。手动刷新时若有可用重置次数，可进一步查询有效期。
- **用量概览**　按筛选条件统计活跃主对话。在热力图和每日构成之间切换，按会话来源、模型或推理档位查看。上下文浮窗增加较上次的占用变化，缓存和价格估算标明覆盖不足的部分。
- **侧栏与趣味思考**　侧栏入口对齐原生导航。「设置 → 趣味思考」可轮换或自定义中英文短句，默认关闭，不会发起模型请求。

### 升级

v1.0.0、v1.0.0-beta.5 和 beta.3 可从「设置 → 关于与更新」检查更新。Stable 和 Beta 渠道均可接收本版。安装版与便携版都会下载对应的完整包。选择「下次启动安装」后，等任务结束，完全退出 Codex 和托盘，再从增强入口启动。更早版本请按[安装与恢复指南](https://github.com/GavinYeow123/DexGraft/blob/v1.1.0/native/START-HERE.txt)手动升级。

启用趣味思考或自定义词库后，如需回到旧版，先导出偏好，在「趣味思考」中恢复本组默认值并等候保存。增强启动会开放本机调试端口，统计默认读取可能含对话正文的本机日志。历史计时和已知子会话索引核对需主动点击，仅在支持的官方 CLI 和授权条件下可用。[隐私与数据](https://github.com/GavinYeow123/DexGraft/blob/v1.1.0/PRIVACY.md)

## English

[Windows Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.1.0/DexGraft-1.1.0-Setup-x64.exe) · [Portable ZIP](https://github.com/GavinYeow123/DexGraft/releases/download/v1.1.0/DexGraft-1.1.0-Portable-x64.zip)

The speed popover shows turn time and total session runtime, excluding idle gaps and counting overlaps once. Tool time and first-token latency appear when supported. Account quota sits beside the model picker when space permits. Quota charts open on the current cycle, with recent changes, weekly comparisons and a link to official analytics.

The overview counts active chats across filters and lets you switch between a heatmap and daily breakdowns. Context shows changes since the last comparable response. The sidebar entry aligns with native navigation. Optional playful Thinking phrases support custom lists and stay off by default.

From v1.0.0, beta.5 or beta.3, check **Settings → About & updates** on either channel. Both editions use a full package. Finish tasks, quit Codex and its tray process, then use the enhanced launcher. Earlier versions need a manual upgrade. Before rolling back, export preferences and reset the Thinking group if customized.

Enhanced launch opens a local debugging port. Stats can read logs containing chat text. Optional history checks require a supported local CLI and an explicit click. [Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.1.0/PRIVACY.md#privacy-and-local-data)

Native 0.15.0.13 · Adapter 0.16.0 · Ed25519-signed update manifests. Windows executables have no Authenticode signature. Windows 程序未做 Authenticode 签名，在线更新使用 Ed25519 签名清单。
