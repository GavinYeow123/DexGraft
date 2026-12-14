<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="docs/brand/logo-light.svg">
    <img src="docs/brand/logo-dark.svg" width="38" align="absmiddle" alt="">
  </picture>
  DexGraft
</h1>

<p align="center"><strong>简体中文</strong> · <a href="README.en.md">English</a></p>

<p align="center">
  <a href="https://github.com/GavinYeow123/DexGraft/releases"><img alt="公开版本（含预发布）" src="https://img.shields.io/github/v/release/GavinYeow123/DexGraft?include_prereleases&amp;sort=date&amp;style=flat-square&amp;color=6256C6"></a>
  <a href="https://github.com/GavinYeow123/DexGraft/releases"><img alt="全部发行附件累计下载次数" src="https://img.shields.io/github/downloads/GavinYeow123/DexGraft/total?style=flat-square&amp;color=2868B8"></a>
  <a href="native/START-HERE.txt"><img alt="Windows x64" src="https://img.shields.io/badge/Windows-x64-345783?style=flat-square"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-197567?style=flat-square"></a>
</p>

<p align="center">
  <strong>在 Codex 输入框旁，看清上下文还剩多少。</strong><br>
  从侧栏找到用量高峰，点开当天的热力图。<br>
  切换模型后，逐轮比较速度和缓存命中率。
</p>

<p align="center">
  <a href="https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.5/DexGraft-1.0.0-beta.5-Setup-x64.exe"><strong>下载安装版 · EXE</strong></a>　·　
  <a href="https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.5/DexGraft-1.0.0-beta.5-Portable-x64.zip"><strong>下载便携版 · ZIP</strong></a>　·　
  <a href="https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.5/SHA256SUMS.txt">SHA-256</a>　·　
  <a href="docs/showcase.zh-CN.md#动态演示">观看演示</a>
</p>

<p align="center">下载的是 <a href="https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.5">v1.0.0-beta.5</a> 预发布版。下图与功能导览展示后续开发版，使用隔离环境和合成数据。</p>

<p align="center">
  <a href="docs/showcase.zh-CN.md">
    <picture>
      <source media="(prefers-color-scheme: light)" srcset="docs/showcase/preview/zh-CN/light/hero.png">
      <img src="docs/showcase/preview/zh-CN/dark/hero.png" alt="开发版概览热力图与上下文构成浮窗并排展示，均为合成样本" width="100%">
    </picture>
  </a>
</p>

## 功能导览

[浏览完整图册](docs/showcase.zh-CN.md) · [查看已发布功能与开发进展](docs/roadmap.zh-CN.md)

| 想知道什么 | 从哪里看 |
| --- | --- |
| 上下文快满了，先处理什么？ | 点输入框旁的圆环。构成页按占用量排列工具与返回、对话消息、指令与配置、推理过程和其他上下文。对照阈值刻度，空间偏紧时可按提示发送 `/compact`。切到「压缩」核对前后读数。 |
| 周额度能撑到重置吗？ | 双环显示短周期与周额度。点「账号额度」里的卡片切换曲线。手动刷新后，同周期的新余额接在本机曲线上，保留原有历史和重置时间。 |
| 哪段时间花得最多？ | 从侧栏的双环入口打开 DexGraft。固定顶栏连接概览、当前会话、账号额度和设置。按时段、模型与档位筛选，点热力图下钻到 15 分钟，再切换 Token、响应、输出或估算费用。返回时可先复用符合条件的快照。 |
| 换模型后为什么看起来更慢？ | 在速度浮窗切换动态、同模型历史或仅上轮。用最近 12 或 24 轮双轴图对照均速与缓存，再打开模型与档位切换。先读一句话结论，再查切换前后的五项变化。对比覆盖整个会话。 |
| 哪个子任务还在跑？ | 悬停或聚焦侧栏会话可查看最近的模型与档位。点圆环的「子智能体」查看直接子任务，运行中的排在前面。速度浮窗可展开合计，当前会话明细可继续按各级子智能体筛选。 |
| 怎样分享同一份统计？ | 概览和当前会话都支持导出。打开预览即冻结筛选与数据，可在中英文字段间切换，核对后复制或导出 JSON / CSV。 |
| 怎样调整权限或恢复更新？ | 设置中可搜索功能、还原未保存的隐私选择、调整更新渠道。更新中断后，维护中心、启动器或安装器可引导核验与恢复。 |

## 下载与快速开始

[发行说明](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.5) · [对应源码 ZIP](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.5/DexGraft-1.0.0-beta.5-Source.zip) · [安装、退出与恢复指南](native/START-HERE.txt) · [隐私说明](PRIVACY.md)

1. 使用普通用户权限，确认环境为 Windows x64、通过包身份检查的 Microsoft Store 版 OpenAI.Codex、Windows PowerShell 和 .NET Framework 4.x。两种发行包都内置 Node.js。
2. 在下载目录运行下方命令，便携版换成 ZIP 文件名。与上方 SHA-256 中的同名条目核对。完成手头任务后，完全退出 Codex 和托盘。首次增强启动会开放本机调试端口，请先阅读下方使用须知。
3. **安装版**点「立即安装」，从桌面的 **Codex Powertools** 启动。「自定义安装」可调整启动选项或导入普通偏好。**便携版**解压到独立、可写的空目录，先读 `START-HERE.txt`，再运行 `Launcher.exe`。
4. 初始语言跟随系统。按需到「设置 → 功能、显示、提醒」关闭项目，到「隐私与数据」调整语言、读取权限和缓存期限并保存。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\DexGraft-1.0.0-beta.5-Setup-x64.exe
```

## DexGraft 在线更新

**beta.3 起**，安装版和便携版均可在「设置 → 关于与更新」检查。新装预发布版默认选择 Beta，Stable 只接收正式版。切换渠道不会自动降级。默认每 12 小时左右检查一次，自动下载和安装默认关闭。

更新器核验 Ed25519 清单签名、文件大小和 SHA-256，按兼容性选择适配器增量包或对应的完整包。**从 beta.3 升至 beta.5 用完整包**。选「下次启动安装」后可继续工作，等任务结束并完全退出 Codex 和托盘，再从增强入口启动。自动安装限同主版本的自动下载。有可用旧版时可在同页安排回退。

<details>
<summary>手动迁移、版本兼容与回退</summary>

beta.2 及更早版本需手动升级一次。关闭客户端、托盘及维护中心。beta.5 安装器可从原版 0.15.0 R1、beta、beta.1、beta.2、beta.3 原位升级，保留普通偏好、快捷方式和安全模式。旧 Beta 还会保留已保存的隐私与更新选项及符合条件的有效概览缓存。R1 升级重置缓存和更新选项，采用新版默认隐私设置。

手动迁移便携版前，先在「设置 → 维护」导出普通偏好并还原受管理的快捷方式。在新目录解压、启动、导入，单独核对隐私与更新选项。保留原目录，避免混用文件。

通过 beta.5 安装器退回上述旧版需选对应的原版便携 ZIP。先还原英文开始菜单图标。此操作保留普通偏好和快捷方式，清除隐私、缓存和更新选项并进入安全模式。卸载后重装仅可保留普通偏好。中断时保留目录、记录与锁，重新打开同一安装器，按提示核验后继续。详见 [START-HERE.txt](native/START-HERE.txt)。

</details>

<details>
<summary>Codex 更新后入口消失</summary>

客户端自行重启可能丢失增强启动参数。打开 **Codex Powertools** 或便携版 `Launcher.exe`。若提示重试，请先完成任务并完全退出客户端和托盘，再点「重试」。维护中心显示「更新后未连接」时也可在退出后点「恢复增强」。用「重新检测」核对连接，必要时在完全退出后解除安全模式。DexGraft 不会强制关闭已有任务。

</details>

## 使用前须知与统计口径

| 项目 | 如何理解 |
| --- | --- |
| 身份与版本 | DexGraft 是独立第三方项目，与 OpenAI 无隶属或背书关系。仅面向上述 Windows 桌面版。beta.5 原生文件版本为 0.15.0.11，适配器与卸载登记为 0.15.0。Windows 程序没有 Authenticode 签名。校验值用于核对文件完整性，请保持系统防护开启。 |
| 调试与退出 | 仅在可信设备上使用。本机程序可能通过调试端口读取或控制页面。暂停统计或切换安全模式后仍须完全退出客户端和托盘才能关闭端口。维护中心可还原入口或卸载。移除便携版前先还原受管理的快捷方式。 |
| 默认读取 | 新装默认开启统计、跨会话读取、构成分析和按需联网更新价格与汇率。本机日志可能含正文，多账号共用目录可能混算。概览快照不存正文，默认保留 7 天，可选仅内存、1 天或 30 天。手动额度刷新和软件更新单独联网。 |
| 上下文与子智能体 | 总量取最近上报，分类按已用量估算。主窗口只计收到的子智能体消息。独立读取须同时允许跨会话读取并开启「包含子智能体」。上下文最多展示 12 个直接子智能体的独立窗口，速度只接收获准的数值汇总。概览、当前会话明细及导出可含已核实的各级匿名统计。 |
| 速度与缓存 | 轮级均速包含思考、工具和等待。本轮为动态估算，首 Token 延迟衡量等待。上述指标和相邻上报间隔均不能代表请求流式速度。切换前后的命中率变化只能说明观测差异。 |
| 额度与费用 | 手动刷新读取官方 CLI 默认账号，可能与当前会话不同。实时余额仅在显示匹配时容许重置时间相差 ±60 秒，本机历史和周用量仍按 ±1000 毫秒匹配。周额度预测和按标准文本 API 价格折算的费用均为估算。缺测留空，账单以服务方为准。 |

## 参与项目

[问题与建议](https://github.com/GavinYeow123/DexGraft/issues/new/choose) · [贡献与隔离测试](CONTRIBUTING.md) · [行为准则](CODE_OF_CONDUCT.md) · [安全报告](SECURITY.md) · [路线图](docs/roadmap.zh-CN.md)

请只提供版本、脱敏错误代码与复现步骤。漏洞或隐私暴露请私下报告。构建使用 Node.js 24.19.0 x64、PowerShell 7.4+ 和 Chrome 或 Edge。在独立的 `work/source` 源码副本根目录运行 `pwsh -NoProfile -File scripts/review.ps1` 可进行完整审查，历史迁移覆盖需要对应旧版归档。图册媒体单独随 Git 仓库维护。

感谢 WhiteBr1ck 和 [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) 贡献者对侧栏、用量面板和统计展示的启发。速度采样、异常值筛选和读数稳宽样式参考并改写自该项目，保留其[版权与 MIT 许可](licenses/agy-powertools-LICENSE.txt)。

© 2026 GavinYeow123 · [MIT 许可](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md) · [隐私说明](PRIVACY.md)
