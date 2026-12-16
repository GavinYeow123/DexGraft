# DexGraft 功能图册

[返回首页](../README.md) · [English](showcase.en.md) · [路线图](roadmap.zh-CN.md) · [正式版 v1.3.0](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.3.0)

这里展示 **v1.0.0 的功能**。19 个画面均有中英文和深浅色版本。更新页和原生窗口取自 v1.0.0 的隔离测试环境。下图把两个独立画面并排放置，左边是概览节选，右边是上下文浮窗。

v1.3.0 将用量图表与构成放在一起，v1.2.0 增加了子智能体分组和自动更新，v1.1.0 调整了额度环位置、速度浮窗、额度曲线与概览。改动见[路线图](roadmap.zh-CN.md)。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/hero.png">
    <img src="showcase/preview/zh-CN/dark/hero.png" alt="合成数据下的用量概览与上下文构成" width="100%">
  </picture>
</p>

## 动态演示

动图按构成、压缩、子智能体和同模型历史的顺序轮播。下方每节都能单独展开，静态截图随主题切换。

<details>
<summary>播放 12 秒浮窗演示</summary>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/tour.gif">
    <img src="showcase/preview/zh-CN/dark/tour.gif" alt="四个隔离界面截图组成的循环演示" width="388">
  </picture>
</p>

</details>

<details open>
<summary><strong>01 · 从输入框读数开始</strong></summary>

圆环的 77.3% 是已用比例。点开后，按已用量降序排列的五类构成中，工具与返回占 41.4%。色条上的细线标出提醒阈值，空间偏紧时可按提示发送 `/compact`。压缩页第 7 次记录有前后样本，本次释放约 8.77 万 Token。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/composer.png">
    <img src="showcase/preview/zh-CN/dark/composer.png" alt="输入框旁的上下文、轮级均速与双环" width="760">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/context.png">
    <img src="showcase/preview/zh-CN/dark/context.png" alt="按占用排列的构成与缓存用量" width="340">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/compaction.png">
    <img src="showcase/preview/zh-CN/dark/compaction.png" alt="压缩前后读数及间隔" width="340">
  </picture>
</p>

</details>

<details>
<summary><strong>02 · 按卡片切换额度周期</strong></summary>

点周额度卡片，图表切到当前周期。示例中的模拟查询更新了余额，本机趋势仍在。把剩余曲线与周匀速参考线对照，再决定是否要调整用量。手动刷新使用官方 CLI 默认账号。重置时间 ±60 秒只用于实时读数的显示匹配，本机历史和周用量仍按 ±1000 毫秒匹配。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/quota.png">
    <img src="showcase/preview/zh-CN/dark/quota.png" alt="模拟实时余额、选中的周额度卡片与本周期曲线" width="920">
  </picture>
</p>

</details>

<details>
<summary><strong>03 · 从一周查到一刻钟</strong></summary>

从侧栏打开概览。顶栏固定，切到其他页面后再返回可先看到匹配的近期快照。图中最近七天有 508 次响应。选中一天，切到费用查看每 15 分钟的 API 估算，再返回原时段。主会话和已核实的各级子智能体分开列出。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/overview.png">
    <img src="showcase/preview/zh-CN/dark/overview.png" alt="七天概览、小时热力图和模型分布" width="890">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/heatmap.png">
    <img src="showcase/preview/zh-CN/dark/heatmap.png" alt="一天内的 15 分钟费用估算与模型费用" width="890">
  </picture>
</p>

</details>

<details>
<summary><strong>04 · 把同一份数据交给两种语言的读者</strong></summary>

在概览或当前会话筛选后打开导出预览。数据和筛选在这里冻结。切换字段语言可改变 JSON 键和 CSV 表头。先确认字段与下游脚本一致，再复制或确认导出。空值可能表示缺测、未开启或无法归属。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/export.png">
    <img src="showcase/preview/zh-CN/dark/export.png" alt="当前会话的冻结 JSON 预览与字段语言切换" width="920">
  </picture>
</p>

</details>

<details>
<summary><strong>05 · 从速度追到模型切换</strong></summary>

在动态、同模型历史、仅上轮之间切换。双轴图可看最近 12 或 24 轮。轮级均速包含思考、工具和等待，首 Token 延迟反映等待时间。两者及相邻上报间隔均不能用于推算请求流式速度。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/speed.png">
    <img src="showcase/preview/zh-CN/dark/speed.png" alt="本轮动态估算和模型切换入口" width="320">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/speed-history.png">
    <img src="showcase/preview/zh-CN/dark/speed-history.png" alt="同模型历史的 24 轮双轴趋势" width="320">
  </picture>
</p>

点底部的切换入口，可查看整个会话的记录。样本命中率从 78.8% 降至 77.3%，相差 1.5 个百分点。结合缓存读取、未缓存输入、输出和轮级均速判断影响。仅凭前后差异无法认定原因。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/model-cache.png">
    <img src="showcase/preview/zh-CN/dark/model-cache.png" alt="整个会话的切换对比与五行诊断" width="908">
  </picture>
</p>

</details>

<details>
<summary><strong>06 · 侧栏与子智能体</strong></summary>

悬停或聚焦会话 150 毫秒可调出最近的模型和档位。摘要仅在内存保存 60 秒。独立子智能体读取同时受「跨会话读取」和「包含子智能体」控制，浮窗还需启用用量及对应功能。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/sidebar.png">
    <img src="showcase/preview/zh-CN/dark/sidebar.png" alt="双环入口与会话模型摘要，宿主侧栏为测试布景" width="448">
  </picture>
</p>

主窗口构成只计收到的子智能体消息。独立窗口最多列 12 个直接子智能体，运行中优先。速度浮窗只接收获准的数值汇总。概览、当前会话明细和导出则可包含各级子智能体的匿名统计。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/subagents.png">
    <img src="showcase/preview/zh-CN/dark/subagents.png" alt="运行中的直接子智能体及其独立上下文" width="340">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/speed-agents.png">
    <img src="showcase/preview/zh-CN/dark/speed-agents.png" alt="速度页展开后的直接子智能体合计" width="320">
  </picture>
</p>

</details>

<details>
<summary><strong>07 · 设置、隐私与更新</strong></summary>

用搜索定位功能。在隐私页修改选项后可以还原或保存。示例暂时取消了价格联网权限，仍未保存。关于与更新展示隔离便携副本的「尚未检查」状态。正式版新装默认使用 Stable，升级保留已有选择。自动安装依赖自动下载，安装或回退的确认有 60 秒时限，失败重试需再次确认。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/settings.png">
    <img src="showcase/preview/zh-CN/dark/settings.png" alt="功能开关和设置分类" width="920">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/privacy.png">
    <img src="showcase/preview/zh-CN/dark/privacy.png" alt="隐私选项的未保存更改与还原入口" width="920">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/updates.png">
    <img src="showcase/preview/zh-CN/dark/updates.png" alt="尚未检查更新的便携副本及适配器详情" width="920">
  </picture>
</p>

</details>

<details>
<summary><strong>08 · 安装与维护预览</strong></summary>

安装器提示程序没有 Windows 签名，并说明数据访问范围。维护页的连接状态来自内置预览，恢复页模拟在线更新中断。真实操作请按[安装与恢复指南](../native/START-HERE.txt)进行。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/installer.png">
    <img src="showcase/preview/zh-CN/dark/installer.png" alt="原生安装器的立即安装与自定义选项" width="704">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/maintenance.png">
    <img src="showcase/preview/zh-CN/dark/maintenance.png" alt="维护中心内置预览状态" width="704">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/recovery.png">
    <img src="showcase/preview/zh-CN/dark/recovery.png" alt="模拟在线更新中断后的恢复页" width="704">
  </picture>
</p>

</details>

## 画面来源

在 Windows 10 22H2 上，用独立的无头 Chrome、临时配置和合成会话运行界面组件。输入框和侧栏宿主为测试布景，额度、费用、模型与会话均为示例。安装、维护、恢复画面来自隔离的 WinForms 客户区，不含系统标题栏。动图按固定间隔切换截图。

这些画面用于说明操作与统计范围，未测试真实账号、生产更新或 Windows 11 客户端。不同画面的设置和样本可能不同。[v1.0.0 发行说明](release-v1.0.0.md)与图册对应。使用前请阅读[隐私与数据](../PRIVACY.md)。
