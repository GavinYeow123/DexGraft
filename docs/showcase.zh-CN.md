# DexGraft 功能图册

[返回首页](../README.md) · [English](showcase.en.md) · [路线图](roadmap.zh-CN.md) · [正式版 v1.5.3](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.5.3)

**v1.5.0 功能演示。** 每种语言和主题均有 23 张静图和一段 12 秒动图。图册使用隔离环境中的合成数据，拍摄时尚未更新版本号，部分画面仍显示 v1.4.1。主图将概览节选与单独拍摄的上下文浮窗并排展示。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/hero.png">
    <img src="showcase/preview/zh-CN/dark/hero.png" alt="用量变化、预算进度与本轮上下文" width="100%">
  </picture>
</p>

## 动态演示

<details>
<summary>播放 12 秒演示，依次查看上下文、压缩、子智能体和耗时</summary>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/tour.gif">
    <img src="showcase/preview/zh-CN/dark/tour.gif" alt="四个浮窗的循环演示" width="368">
  </picture>
</p>

</details>

<details open>
<summary><strong>01 · 从输入框查看上下文</strong></summary>

示例占用 64.2%，工具与返回占已用空间的 44.5%。点上下文环，在「本次」「本轮」「会话」间切换缓存与消耗。点「复制 /compact」后自行粘贴发送。第 8 次压缩前后均有记录，读数从 9.60 万降至 4.20 万。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/composer.png">
    <img src="showcase/preview/zh-CN/dark/composer.png" alt="合成输入框中的上下文占比和速度" width="760">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/context.png">
    <img src="showcase/preview/zh-CN/dark/context.png" alt="本轮缓存、上下文构成与复制命令" width="340">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/compaction.png">
    <img src="showcase/preview/zh-CN/dark/compaction.png" alt="压缩记录和前后读数" width="340">
  </picture>
</p>

</details>

<details>
<summary><strong>02 · 周额度能否用到重置</strong></summary>

周额度还剩 22%，重置前约有三天半。过去 6 小时消耗了 7 个百分点。按当前观测，建议把日均消耗控制在约 6.3 个百分点。切换到「每日消耗」可从选中的日期打开当天概览。本机趋势与账号额度的来源不同，不能据此确认实际扣减。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/quota.png">
    <img src="showcase/preview/zh-CN/dark/quota.png" alt="周额度、降速建议与本周期趋势" width="930">
  </picture>
</p>

</details>

<details>
<summary><strong>03 · 哪些模型与项目用得最多</strong></summary>

打开概览，选择「近 7 天」与前 7 天对比。变化徽章紧跟本期数字，缓存命中率按百分点变化。先看 Token 变化最大的三个模型，再悬停或聚焦模型色条，核对高亮行。示例采用每周 42 美元的预算，按筛选后的 API 估算显示进度。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/overview.png">
    <img src="showcase/preview/zh-CN/dark/overview.png" alt="上期对比、模型变化、徽章与预算进度" width="930">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/heatmap.png">
    <img src="showcase/preview/zh-CN/dark/heatmap.png" alt="每日用量与高亮联动的模型色条和列表" width="930">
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

在「项目分布」中查看工作区。示例项目名只在本机显示，分享截图前请核对。JSON / CSV 预览固定本期数据和筛选，项目改用匿名编号，可切换中英文字段。想发简短汇总时，在「导出统计」中选择「复制 Markdown 简报」，可包含上期变化和用量前三的模型。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/export.png">
    <img src="showcase/preview/zh-CN/dark/export.png" alt="固定本期数据和语言选项的 JSON 预览" width="930">
  </picture>
</p>

</details>

<details>
<summary><strong>05 · 拆解上轮的 30 秒</strong></summary>

上轮首 Token 等待 2.6 秒，工具执行 8.5 秒，剩余 18.9 秒可能包含生成、思考或其他等待。推理 Token 占输出 28.9%。选择「同模型历史」查看速度与缓存曲线，再到当前会话对照模型或档位切换。轮均速不能说明单个请求的流式速度。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/speed.png">
    <img src="showcase/preview/zh-CN/dark/speed.png" alt="上轮耗时构成和推理占比" width="320">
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

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/menu.png">
    <img src="showcase/preview/zh-CN/dark/menu.png" alt="右键快捷菜单和复制操作" width="381">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/sidebar.png">
    <img src="showcase/preview/zh-CN/dark/sidebar.png" alt="侧栏运行状态和 64.2% 上下文提示" width="485">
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

功能按组排列，可在显示设置中选择经典蓝或 DexGraft 靛紫。对话预设只填草稿，自动压缩阈值取决于当前 CLI。隐私示例将联网更新单价与汇率取消勾选，浮动保存条可保存或还原。更新页模拟便携版尚未检查更新的状态。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/settings.png">
    <img src="showcase/preview/zh-CN/dark/settings.png" alt="分组设置、搜索及可选页面内快捷键" width="930">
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

安装页说明签名和数据访问。维护中心卡片使用内置连接示例，恢复页模拟在线更新中断。实际操作请阅读[安装与恢复指南](../native/START-HERE.txt)。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/zh-CN/light/installer.png">
    <img src="showcase/preview/zh-CN/dark/installer.png" alt="安装和自定义选项" width="704">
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

## 画面来源

实际组件在隔离的无头 Chrome 中运行，使用临时配置与合成会话。输入框和侧栏由测试夹具模拟。原生画面取自隔离 WinForms 预览，不含系统标题栏。动图每幅停留 3 秒。取景、数据与设置随画面而异。

这些示例未验证真实客户端、账号或生产更新。使用前请阅读[隐私与数据](../PRIVACY.md)。
