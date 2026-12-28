# DexGraft 功能图册

[返回首页](../README.md) · [English](showcase.en.md) · [路线图](roadmap.zh-CN.md) · [正式版 v1.14.0](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.14.0)

**桌面界面预览**　图册使用合成数据展示 v1.10.0 的界面。[v1.12.0 的右栏子智能体详情、用量追踪与设置变化见发行说明](release-v1.12.0.md)。截图拍摄于更新版本号之前，画面中的产品版本仍为 v1.9.0。每种语言、主题各有 33 张静图和一段 12 秒动图。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/hero.png">
    <img src="showcase/preview/zh-CN/dark/hero.png" alt="本机概览、预算和趋势" width="100%">
  </picture>
</p>

## 动态演示

<details>
<summary>播放 12 秒演示，查看概览、请求记录、压缩与速度、显示设置</summary>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/tour.gif">
    <img src="showcase/preview/zh-CN/dark/tour.gif" alt="概览、请求、速度与显示设置轮播" width="930">
  </picture>
</p>

</details>

<details open>
<summary><strong>01 · 从输入框查看上下文</strong></summary>

示例占用 64.2%。点上下文环可查看本次、本轮和会话的用量。点「复制 /compact」后自行粘贴发送。压缩页按实际采样显示压缩前后的读数。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/composer.png">
    <img src="showcase/preview/zh-CN/dark/composer.png" alt="合成输入框中的上下文占比和速度" width="760">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/context.png">
    <img src="showcase/preview/zh-CN/dark/context.png" alt="会话用量与上下文" width="340">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/compaction.png">
    <img src="showcase/preview/zh-CN/dark/compaction.png" alt="压缩记录和前后读数" width="340">
  </picture>
</p>

</details>

<details>
<summary><strong>02 · 周额度能否用到重置</strong></summary>

周额度还剩 62%。在每日消耗中可从有观测的日期跳到概览。只有一次观测时仍显示样本不足。本机趋势与账号额度来源不同。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/quota.png">
    <img src="showcase/preview/zh-CN/dark/quota.png" alt="周额度剩余量与观测变化" width="930">
  </picture>
</p>

</details>

<details>
<summary><strong>03 · 哪些模型与项目用得最多</strong></summary>

切到 7 天并展开上期对比，点模型变化可筛选两期。切到 30 天查看日历热力图，选中日期后可双击或按 Shift+Enter 查看当天。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/overview.png">
    <img src="showcase/preview/zh-CN/dark/overview.png" alt="上期对比、模型变化、徽章与预算进度" width="930">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/heatmap.png">
    <img src="showcase/preview/zh-CN/dark/heatmap.png" alt="30 天日历热力图及当日构成" width="930">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/projects.png">
    <img src="showcase/preview/zh-CN/dark/projects.png" alt="按项目查看用量、缓存与费用" width="930">
  </picture>
</p>

</details>

<details>
<summary><strong>04 · 分享筛选后的统计</strong></summary>

项目和分区可按 Token、费用或命中率排序。文件只用匿名项目和分区编号。JSON 和 CSV 仅含本期，可直接下载，或在预览中切换字段语言。概览和会话均可复制 Markdown 简报。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/export.png">
    <img src="showcase/preview/zh-CN/dark/export.png" alt="固定本期数据和语言选项的 JSON 预览" width="930">
  </picture>
</p>

</details>

<details>
<summary><strong>05 · 区分本轮估算与历史均速</strong></summary>

使用动态和历史模式查看速度、缓存与推理占比。模型切换页展示变化前后的数据及可比性。轮级均速无法证明单次请求的流式速度。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/speed.png">
    <img src="showcase/preview/zh-CN/dark/speed.png" alt="本轮速度估算、推理与趋势" width="320">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/speed-history.png">
    <img src="showcase/preview/zh-CN/dark/speed-history.png" alt="同模型历史与近 12 轮速度曲线" width="320">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/model-cache.png">
    <img src="showcase/preview/zh-CN/dark/model-cache.png" alt="模型与档位切换前后的五项对比" width="930">
  </picture>
</p>

</details>

<details>
<summary><strong>06 · 侧栏与子智能体</strong></summary>

右键侧栏 DexGraft，或聚焦后按 Shift+F10。复制摘要和命令都不会代为发送。允许跨会话读取并开启悬停详情和上下文预览后，聚焦会话可看模型、档位、运行状态及上下文占用。独立子会话还需启用「包含子智能体」。上下文浮窗最多列出 12 个直接子智能体，速度页只接收获准的数值汇总。

**v1.12.0**　右栏的子智能体增强列表将失败和中断置顶。悬停或聚焦可查看任务的模型、最近活动和用量。下图展示的是上下文和速度浮窗。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/menu.png">
    <img src="showcase/preview/zh-CN/dark/menu.png" alt="右键快捷菜单和复制操作" width="260">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/sidebar.png">
    <img src="showcase/preview/zh-CN/dark/sidebar.png" alt="侧栏运行状态和 64.2% 上下文提示" width="260">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/subagents.png">
    <img src="showcase/preview/zh-CN/dark/subagents.png" alt="直接子智能体的独立上下文窗口" width="340">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/speed-agents.png">
    <img src="showcase/preview/zh-CN/dark/speed-agents.png" alt="速度浮窗中的子智能体数值汇总" width="320">
  </picture>
</p>

</details>

<details>
<summary><strong>07 · 配置、隐私与更新</strong></summary>

图中的显示页可直达语言草稿。v1.12.0 的「显示」页可直接切换界面语言，沿用已保存的权限。均衡场景保留手填的 340K 阈值，允许单独调整草稿。隐私页用主题色圆点标出未保存的选择，琥珀色提示说明调试端口的风险。更新页展示四档策略及当前版本。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/settings.png">
    <img src="showcase/preview/zh-CN/dark/settings.png" alt="分组设置、搜索及可选页面内快捷键" width="930">
  </picture>
</p>

在「设置 → 个性化」中调整可可尺寸、减少动画或自定义趣味思考词库。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/personalization.png">
    <img src="showcase/preview/zh-CN/dark/personalization.png" alt="可可和趣味思考设置" width="930">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/keke.png">
    <img src="showcase/preview/zh-CN/dark/keke.png" alt="输入框附近的可可" width="680">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/chats.png">
    <img src="showcase/preview/zh-CN/dark/chats.png" alt="对话预设、窗口上限、自动压缩阈值与并发数" width="930">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/privacy.png">
    <img src="showcase/preview/zh-CN/dark/privacy.png" alt="未保存的隐私草稿及浮动保存条" width="930">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/updates.png">
    <img src="showcase/preview/zh-CN/dark/updates.png" alt="便携版更新选项和版本信息" width="930">
  </picture>
</p>

</details>

<details>
<summary><strong>08 · 安装与维护中心</strong></summary>

安装前核对权限和签名告知。维护中心按状态区分更新、启动与恢复。安装切换和在线更新的中断各有核验步骤。详见[安装与恢复指南](../native/START-HERE.txt)。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/installer.png">
    <img src="showcase/preview/zh-CN/dark/installer.png" alt="安装前的权限与更新告知" width="704">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/maintenance.png">
    <img src="showcase/preview/zh-CN/dark/maintenance.png" alt="维护中心的状态卡片与安全恢复分区" width="704">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/recovery.png">
    <img src="showcase/preview/zh-CN/dark/recovery.png" alt="中断后的核验与恢复预览" width="704">
  </picture>
</p>

</details>

<details>
<summary><strong>09 · 请求记录与会话分析</strong></summary>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/requests.png">
    <img src="showcase/preview/zh-CN/dark/requests.png" alt="搜索、按证据筛选和分页查看请求用量" width="930">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/request-detail.png">
    <img src="showcase/preview/zh-CN/dark/request-detail.png" alt="展开一条请求查看证据和复制范围" width="930">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/usage.png">
    <img src="showcase/preview/zh-CN/dark/usage.png" alt="当前会话用量及子智能体开关" width="930">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/motion.png">
    <img src="showcase/preview/zh-CN/dark/motion.png" alt="压缩变化与本轮速度" width="930">
  </picture>
</p>

</details>

<details>
<summary><strong>10 · 显示设置与安装恢复</strong></summary>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/display.png">
    <img src="showcase/preview/zh-CN/dark/display.png" alt="强调色、密度及语言入口" width="930">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/completion.png">
    <img src="showcase/preview/zh-CN/dark/completion.png" alt="安装完成及启动选项" width="704">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/switch-version.png">
    <img src="showcase/preview/zh-CN/dark/switch-version.png" alt="切换版本前的核对与风险说明" width="704">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/online-recovery.png">
    <img src="showcase/preview/zh-CN/dark/online-recovery.png" alt="在线更新中断后的两步恢复" width="704">
  </picture>
</p>

</details>

## 画面来源

实际组件在隔离的无头 Chrome 中运行，使用临时配置与合成会话。输入框和侧栏由测试夹具模拟。原生画面取自隔离 WinForms 预览，不含系统标题栏。动图每幅停留 3 秒。取景、数据与设置随画面而异。

这些示例未验证真实客户端、账号或生产更新。使用前请阅读[隐私与数据](../PRIVACY.md)。
