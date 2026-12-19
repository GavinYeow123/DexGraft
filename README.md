<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="docs/brand/logo-light.svg">
    <img src="docs/brand/logo-dark.svg" width="38" align="absmiddle" alt="">
  </picture>
  DexGraft
</h1>

<p align="center"><strong>简体中文</strong> · <a href="README.en.md">English</a></p>

<p align="center">
  <a href="https://github.com/GavinYeow123/DexGraft/releases"><img alt="最新正式版" src="https://img.shields.io/github/v/release/GavinYeow123/DexGraft?sort=date&amp;style=flat-square&amp;color=6256C6"></a>
  <a href="https://github.com/GavinYeow123/DexGraft/releases"><img alt="全部发行附件累计下载次数" src="https://img.shields.io/github/downloads/GavinYeow123/DexGraft/total?style=flat-square&amp;color=2868B8"></a>
  <a href="native/START-HERE.txt"><img alt="Windows x64" src="https://img.shields.io/badge/Windows-x64-345783?style=flat-square"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-197567?style=flat-square"></a>
</p>

<p align="center">
  <strong>在 Codex 输入框旁，查看上下文余量和会话运行时间。</strong><br>
  右键侧栏 DexGraft，选择「账号额度」，看看周额度能否用到重置。<br>
  从侧栏打开概览，按日期查看用量和构成。
</p>

<p align="center">
  <a href="https://github.com/GavinYeow123/DexGraft/releases/download/v1.4.1/DexGraft-1.4.1-Setup-x64.exe"><strong>下载安装版 · EXE</strong></a>　·　
  <a href="https://github.com/GavinYeow123/DexGraft/releases/download/v1.4.1/DexGraft-1.4.1-Portable-x64.zip"><strong>下载便携版 · ZIP</strong></a>　·　
  <a href="https://github.com/GavinYeow123/DexGraft/releases/download/v1.4.1/SHA256SUMS.txt">SHA-256</a>　·　
  <a href="docs/showcase.zh-CN.md#动态演示">观看演示</a>
</p>

<p align="center"><a href="https://github.com/GavinYeow123/DexGraft/releases/tag/v1.4.1">v1.4.1</a> 正式版 · 下图与图册为 v1.0.0 的隔离合成示例。</p>

<p align="center">
  <a href="docs/showcase.zh-CN.md">
    <picture>
      <source media="(prefers-color-scheme: light)" srcset="docs/showcase/preview/zh-CN/light/hero.png">
      <img src="docs/showcase/preview/zh-CN/dark/hero.png" alt="概览热力图与上下文构成浮窗并排展示，均为合成样本" width="100%">
    </picture>
  </a>
</p>

## 功能导览

[浏览完整图册](docs/showcase.zh-CN.md) · [查看已发布功能与开发进展](docs/roadmap.zh-CN.md)

| 想知道什么 | 从哪里看 |
| --- | --- |
| 如何直接打开额度或设置？ | 右键侧栏 DexGraft，或聚焦后按 Shift+F10。快捷菜单提供概览、当前会话、账号额度、设置和更新。 |
| 本期用量有什么变化？ | 概览中选择「与前 7 天对比」或「与上期对比」。支持今天、昨天、最近 24 小时、近 3 / 7 / 30 天及本周。按相同进度、筛选和价格对照 Token、输出、缓存命中率及 API 估算。覆盖不足时不计算变化，导出只包含本期。 |
| 这个对话跑了多久？ | Codex 主对话有消息后，输入框旁会显示速度与上下文。点速度读数，查看本轮已运行时间或上轮耗时，以及主会话累计运行时间。只合并有依据的运行区间，排除轮间空闲。重叠部分只算一次，并行子智能体的耗时不另加。 |
| 上下文还剩多少？ | 点左侧上下文环，查看剩余量和相对上次响应的占用变化。仅在同模型、同容量且连续配对时显示差值。点 ⓘ 查看构成估算方法。空间紧张时可复制 `/compact`，由你手动发送。「压缩」可核对前后读数。 |
| 周额度能撑到重置吗？ | 从侧栏打开 DexGraft，选择「账号额度」。周额度和 5 小时窗口默认看本周期。周图可切到近 24 小时或每日消耗，5 小时图可看近 1 小时。 |
| 哪段时间花得最多？ | 从侧栏打开 DexGraft 概览，按时段、模型和推理档位筛选。悬停预览，单击选中日期，按主会话与子智能体、模型或档位查看构成。选择「查看当天」可细看每 15 分钟的用量，也可返回原时段。活跃主对话按筛选结果去重。 |
| 换模型后为什么看起来更慢？ | 在速度浮窗切换动态、同模型历史或仅上轮。用最近 12 或 24 轮双轴图对照均速与缓存，再打开模型与档位切换。先读一句话结论，再查切换前后的五项变化。对比覆盖整个会话。 |
| 哪个子任务还在跑？ | 实时摘要最多展示 12 个直接子任务，超出时会提示。「子智能体」中的「运行中」和「已完成」可分别折叠。点击带头像的子任务行可打开原生详情，无法唯一匹配时保留原生列表。需要允许跨会话读取，并开启「包含子智能体」和「Token 与缓存」。可在「设置 → 功能」关闭「子智能体实时状态」。 |
| 怎样分享同一份统计？ | 概览和当前会话都支持导出。打开预览即冻结筛选与数据，可在中英文字段间切换，核对后复制或导出 JSON / CSV。 |
| 想换掉「正在思考」的文字？ | 趣味思考默认开启，可在「设置 → 趣味思考」关闭。可选中英短句或自定义词库，保留具体进度、计时和操作提示。 |
| 如何调整上下文和子智能体数量？ | 在「设置 → 对话」输入模型支持的上下文 Token 数和每个对话可同时打开的子智能体上限（不含主智能体），点击「保存到 Codex」。清空某项再保存可移除用户值。对照用户值、本机配置解析值与当前会话实际报告的窗口大小。切换分类保留草稿，关闭面板会丢弃未保存的修改。设置写入 Codex 用户配置，建议重启后新建对话。项目或模型可能另有限制。 |
| 怎样调整权限或恢复更新？ | 设置中可搜索功能、还原未保存的隐私选择、调整更新渠道。更新中断后，维护中心、启动器或安装器可引导核验与恢复。 |

## 下载与快速开始

[发行说明](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.4.1) · [对应源码 ZIP](https://github.com/GavinYeow123/DexGraft/releases/download/v1.4.1/DexGraft-1.4.1-Source.zip) · [安装、退出与恢复指南](native/START-HERE.txt) · [隐私说明](PRIVACY.md)

1. 使用普通用户权限，确认环境为 Windows x64、通过包身份检查的 Microsoft Store 版 OpenAI.Codex、Windows PowerShell 和 .NET Framework 4.x。两种发行包都内置 Node.js。
2. 在下载目录运行下方命令，便携版换成 ZIP 文件名。与上方 SHA-256 中的同名条目核对。完成手头任务后，完全退出 Codex 和托盘。首次增强启动会开放本机调试端口，请先阅读下方使用须知。
3. **安装版**点「立即安装」，从桌面的 **Codex Powertools** 启动。「自定义安装」可调整启动选项或导入普通偏好。**便携版**解压到独立、可写的空目录，先读 `START-HERE.txt`，再运行 `Launcher.exe`。
4. 初始语言跟随系统。按需到「设置 → 功能、显示、提醒」关闭项目，到「隐私与数据」调整语言、读取权限和缓存期限并保存。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\DexGraft-1.4.1-Setup-x64.exe
```

## DexGraft 在线更新

**beta.3 起**，安装版和便携版均可在「设置 → 关于与更新」检查。全新安装 v1.4.1 默认使用 Stable，只接收正式版。升级会保留已保存的渠道和更新选项。切换渠道不会自动降级。默认每 12 小时左右检查一次，自动下载和安装默认关闭。

更新器核验 Ed25519 清单签名、文件大小和 SHA-256，按兼容性选择适配器增量包或对应的完整包。**从 v1.4.0、v1.3.1、v1.3.0、v1.2.0、v1.1.0、v1.0.0、公开版 beta.3 或 beta.5 在线升级到 v1.4.1，安装版与便携版均使用各自的完整包**。手动更新时，在旧版中选择「下次启动安装」。等任务结束，完全退出 Codex 和托盘，再从增强入口启动。

**装好 v1.4.1 后，如何接收后续更新**

- **查看新版本**　侧栏 DexGraft 右侧出现「有更新」时，点击 DexGraft 直接打开「关于与更新」。
- **选择更新方式**　开启「自动更新」即可自动检查、下载和验证更新，并自动安装同一主版本的更新。也可以只开启自动下载，自己决定何时安装。安装尚未开始时可点「取消本次安装」，保留已验证的下载。取消或回退后暂停该版本的自动安装，可手动重试。不能取消已开始的切换或回退。
- **让更新生效**　同一主版本的兼容适配器增量包通过签名验证后，无论手动还是自动安装，DexGraft 都会等面板关闭再尝试重新加载插件。成功后无需重启 Codex。热更新仅作用于当前增强窗口。
- **需要重新启动时**　完整包、跨主版本更新、回退以及无法热加载的更新在下次增强启动时生效。等任务结束并完全退出 Codex 和托盘，再从增强入口启动。有可用旧版时可在同页安排回退。

<details>
<summary>手动迁移、版本兼容与回退</summary>

beta.2 及更早版本需手动升级一次。关闭客户端、托盘及维护中心。v1.4.1 安装器可从原版 0.15.0 R1、v1.0.0-beta、beta.1、beta.2、beta.3、beta.5、v1.0.0、v1.1.0、v1.2.0、v1.3.0、v1.3.1 或 v1.4.0 原位升级，保留普通偏好、快捷方式和安全模式。v1.4.0、v1.3.1、v1.3.0、v1.2.0、v1.1.0、v1.0.0 和这些 Beta 版本升级时还会保留已保存的隐私与更新选项及符合条件的有效概览缓存。R1 升级重置缓存和更新选项，采用新版默认隐私设置。

手动迁移便携版前，先在「设置 → 维护」导出普通偏好并还原受管理的快捷方式。在新目录解压、启动、导入，单独核对隐私与更新选项。保留原目录，避免混用文件。

回退前先导出普通偏好。回到 v1.4.0、v1.3.1、v1.3.0 或 v1.2.0 可以保留「子智能体实时状态」的关闭设置。回到 v1.1.0 或更早版本前，若关掉了该功能，请在「设置 → 功能」重新开启并等候保存。回到 v1.0.0 或更早版本前，如调整过「趣味思考」，还须恢复该组默认值并等候保存。

通过 v1.4.1 安装器退回上述旧版需选对应的原版便携 ZIP。先还原英文开始菜单图标。此操作保留普通偏好和快捷方式，清除隐私、缓存和更新选项并进入安全模式。卸载后重装仅可保留普通偏好。中断时保留目录、记录与锁，重新打开同一安装器，按提示核验后继续。详见 [START-HERE.txt](native/START-HERE.txt)。

</details>

<details>
<summary>Codex 更新后入口消失</summary>

增强启动的 Codex 退出后，DexGraft 会在 30 秒内短暂复查。若新版客户端携带更新标记并沿用原来的本机调试端口，DexGraft 会核验新进程并自动重连。若 Windows 以普通模式重启 Codex、更新耗时过长或校验失败，则需要手动恢复。

打开 **Codex Powertools** 或便携版 `Launcher.exe`。若提示重试，请先完成任务并完全退出客户端和托盘，再点「重试」。维护中心显示「更新后未连接」时也可在退出后点「恢复增强」。用「重新检测」核对连接，必要时在完全退出后解除安全模式。DexGraft 不会强制关闭已有任务。

</details>

## 使用前须知与统计口径

| 项目 | 如何理解 |
| --- | --- |
| 身份与版本 | DexGraft 是独立第三方项目，与 OpenAI 无隶属或背书关系。仅面向上述 Windows 桌面版。v1.4.1 使用原生文件版本 0.15.0.18 和适配器 0.19.1。为兼容旧版，Windows 卸载登记和 `installed.flag` 保留 0.15.0。Windows 程序没有 Authenticode 签名。校验值用于核对文件完整性，请保持系统防护开启。 |
| 调试与退出 | 仅在可信设备上使用。本机程序可能通过调试端口读取或控制页面。暂停统计或切换安全模式后仍须完全退出客户端和托盘才能关闭端口。维护中心可还原入口或卸载。移除便携版前先还原受管理的快捷方式。 |
| 默认读取 | 新装默认开启统计、跨会话读取、构成分析和按需联网更新价格与汇率。本机日志可能含正文，多账号共用目录可能混算。概览快照不存正文，默认保留 7 天，可选仅内存、1 天或 30 天。手动额度刷新和软件更新单独联网。 |
| 上下文与子智能体 | 总量取最近上报，分类按已用量估算。主窗口只计收到的子智能体消息。独立读取须同时允许跨会话读取并开启「包含子智能体」。上下文最多展示 12 个直接子智能体的独立窗口，速度只接收获准的数值汇总。概览、当前会话明细及导出可含已核实的各级匿名统计。 |
| 速度与缓存 | 动态模式每 400 毫秒检查一次正在生成的主对话回复，按近 3 秒文字增量估速。需要开启「分析上下文构成」。没有持续输出时，显示已上报的本轮估算或上轮均速。整轮耗时含首 Token 延迟、推理、工具和等待，可用本机官方 CLI 主动核对。缓存命中率只用可比较的输入计算，输入覆盖率说明其占比。 |
| 额度与费用 | 手动刷新读取官方 CLI 默认账号，同周期的新读数保留本机历史。数据可用时显示可用重置次数，点「查询有效期」才查询明细。官方消耗分析在默认浏览器中打开，使用浏览器登录账号。该账号、CLI 默认账号和当前会话可能不同。周额度预测和按标准文本 API 价格折算的费用均为估算，账单以服务方为准。 |

## 参与项目

[问题与建议](https://github.com/GavinYeow123/DexGraft/issues/new/choose) · [贡献与隔离测试](CONTRIBUTING.md) · [行为准则](CODE_OF_CONDUCT.md) · [安全报告](SECURITY.md) · [路线图](docs/roadmap.zh-CN.md)

请只提供版本、脱敏错误代码与复现步骤。漏洞或隐私暴露请私下报告。构建使用 Node.js 24.19.0 x64、PowerShell 7.4+ 和 Chrome 或 Edge。在独立的 `work/source` 源码副本根目录运行 `pwsh -NoProfile -File scripts/review.ps1` 可进行完整审查，历史迁移覆盖需要对应旧版归档。图册媒体单独随 Git 仓库维护。

感谢 WhiteBr1ck 和 [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) 贡献者对侧栏、用量面板和统计展示的启发。速度采样、异常值筛选和读数稳宽样式参考并改写自该项目，保留其[版权与 MIT 许可](licenses/agy-powertools-LICENSE.txt)。

© 2026 GavinYeow123 · [MIT 许可](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md) · [隐私说明](PRIVACY.md)
