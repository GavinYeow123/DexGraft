<p align="center">
  <img src="docs/brand/hero.zh-CN.svg" alt="DexGraft，为 Codex 嫁接新的能力。" width="100%">
</p>

<p align="center"><strong>简体中文</strong> · <a href="README.en.md">English</a></p>

# DexGraft

**看见上下文余量，读懂每一次 Token 消耗。**

DexGraft 是面向 Codex 桌面端的独立增强工具。在输入框旁查看上下文占用与轮级速度，在原生侧栏查看用量概览、缓存复用与模型分布，并深入分析上下文压缩、模型切换和账号额度变化。

**Windows x64 · v1.0.0-beta.2 · MIT License · 简体中文 / English**

> [!WARNING]
> **下方下载链接指向已发布的 v1.0.0-beta.2，该版未接入在线更新。** [v1.0.0-beta.3 开发版](#dexgraft-在线更新)已接入 GitHub Releases。Windows 程序未签名，尚未完成真实客户端集中验收。增强启动会开放本机调试端口，同机程序可能读取或控制页面。新安装默认读取本机日志，可能包含对话正文及多个账号的记录。概览缓存默认保留 7 天，查看概览时按需联网更新单价与汇率。请仅在可信设备上使用，先阅读[隐私说明](PRIVACY.md)，保持系统安全防护开启。

<p align="center">
  <a href="https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.2"><img alt="下载 Windows Beta (v1.0.0-beta.2)" src="https://img.shields.io/badge/%E4%B8%8B%E8%BD%BD%20Beta%20.2-Windows%20x64-7865D4?style=for-the-badge"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-3B825D?style=flat-square"></a>
  <a href="https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.2"><img alt="Public prerelease" src="https://img.shields.io/badge/Release-Public%20beta-555B70?style=flat-square"></a>
</p>

<p align="center"><a href="https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.2"><strong>下载 Windows Beta</strong></a> · <a href="docs/showcase.zh-CN.md">浏览功能图册</a> · <a href="docs/showcase.zh-CN.md#动态演示">观看演示</a> · <a href="https://github.com/GavinYeow123/DexGraft/issues">反馈问题</a></p>

<p align="center"><img src="docs/showcase/v1.0.0-beta/screenshots/zh-CN/dark/hero.png" alt="DexGraft 侧栏与用量概览：热力图、模型分布和 Token 统计，隔离演示" width="100%"></p>

*隔离演示，数据为模拟样本；API 费用为估算，并非实际账单。画面不代表真机验收。 [浅色主题](docs/showcase/v1.0.0-beta/screenshots/zh-CN/light/hero.png)*

**v1.0.0-beta.2** 新安装后即可使用，首次启动无需逐项选择。图册和动图来自原始 **v1.0.0-beta** 隔离环境，安装界面和开关状态与当前版本可能不同。

## 核心功能

### 01 · 不用离开输入框，就能查看上下文余量

圆环展示最近上报的窗口占用，速度读数展示可用的轮级指标。点开圆环查看 Token 与缓存明细、构成估算及压缩记录。占用提醒可在设置中关闭。

![展开后的上下文圆环：构成估算、Token 与缓存明细，隔离演示](docs/showcase/v1.0.0-beta/screenshots/zh-CN/dark/composer-context.png)

*隔离演示，模拟数据。构成分类和本轮动态均速均为估算，缺少独立请求的流式计时。* [收起时的输入框](docs/showcase/v1.0.0-beta/screenshots/zh-CN/dark/composer.png) · [压缩分析](docs/showcase/v1.0.0-beta/screenshots/zh-CN/dark/compaction.png)

### 02 · 用量不再是一串孤立的数字

从原生侧栏进入概览，按时间、模型与档位筛选可归属的记录，查看热力图、Token 消耗、缓存命中率与模型分布。跨会话读取默认开启，可汇总本机多会话与已核实的子智能体用量。费用按标准文本 API 单价估算。

<details>
<summary>观看侧栏与热力图操作演示（GIF）</summary>

![侧栏与热力图演示](docs/showcase/v1.0.0-beta/demo/demo-overview.gif)

*隔离环境交互录制，模拟数据；演示不代表真实响应时间。* 
</details>

### 03 · 切换模型之后，缓存发生了什么变化？

对比模型或思考档位变化前后的缓存命中率、Token 与上下文快照，结合设置记录检查观测差异。还可查看本轮估算速度、上轮均速、首 Token 等待与同模型近期计时。

![模型与档位切换前后的缓存对比，隔离演示](docs/showcase/v1.0.0-beta/screenshots/zh-CN/dark/model-cache.png)

*隔离演示，模拟数据；观测差异不能证明模型切换导致缓存失效。轮级计时包含思考、工具和等待，不是请求级流式计时。* [速度分析](docs/showcase/v1.0.0-beta/screenshots/zh-CN/dark/speed.png) · [同模型历史](docs/showcase/v1.0.0-beta/screenshots/zh-CN/dark/speed-history.png)

### 04 · 了解额度消耗节奏

打开账号额度模块，查看最近上报的剩余比例、重置时间及可用历史趋势。低额度、重置和周额度预计提前耗尽提醒默认开启，可在「设置 → 提醒」中逐项关闭。

![账号额度窗口与历史趋势，隔离演示](docs/showcase/v1.0.0-beta/screenshots/zh-CN/dark/quota.png)

*隔离演示，模拟套餐与额度；不同账号的可用窗口可能不同。预测为估算，提醒限当前窗口，不增加账号额度。历史可能跨账号且存在缺测。* [提醒配置](docs/showcase/v1.0.0-beta/screenshots/zh-CN/dark/quota-alerts.png)

### 05 · 并行任务与每个会话的用量

查看当前会话的统计明细，按日期、模型、档位及目录关系筛选，预览并导出 JSON / CSV 汇总。跨会话读取开启时，可区分已核实的主会话和子智能体用量，查看子智能体独立上下文。

<p align="center"><a href="docs/showcase/v1.0.0-beta/screenshots/zh-CN/dark/subagents.png"><img src="docs/showcase/v1.0.0-beta/screenshots/zh-CN/dark/subagents.png" alt="子智能体独立上下文窗口，模拟数据" width="336"></a></p>

*隔离演示，模拟数据。可核实子智能体的独立窗口不计入主窗口。*

[统计明细](docs/showcase/v1.0.0-beta/screenshots/zh-CN/dark/statistics.png) · [子智能体](docs/showcase/v1.0.0-beta/screenshots/zh-CN/dark/subagents.png) · [导出预览](docs/showcase/v1.0.0-beta/screenshots/zh-CN/dark/statistics-export.png)（均为隔离演示，模拟数据）

### 06 · 在设置里关闭不需要的功能

支持简体中文和 English、深浅色界面与独立模块开关。新安装默认开启统计、显示和提醒功能。到「设置 → 隐私与数据」可关闭跨会话读取、上下文构成分析或联网更新单价与汇率，也可把概览缓存从默认的 7 天改为仅内存、1 天或 30 天。关闭统计后，仍需完全退出客户端和托盘实例才能关闭调试端口。

[模块设置](docs/showcase/v1.0.0-beta/screenshots/zh-CN/dark/settings.png) · [隐私与数据](docs/showcase/v1.0.0-beta/screenshots/zh-CN/dark/privacy.png)（隔离演示，测试偏好，并非默认设置）

[查看双语功能图册及演示视频 →](docs/showcase.zh-CN.md)

## 下载与快速开始

| 下载 | 适用场景 |
| --- | --- |
| [Windows 安装版 · EXE](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.2/DexGraft-1.0.0-beta.2-Setup-x64.exe) | 当前用户安装，含运行时和维护中心 |
| [Windows 便携版 · ZIP](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.2/DexGraft-1.0.0-beta.2-Portable-x64.zip) | 完整解压到独立、可写的空目录 |
| [源码包 · ZIP](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.2/DexGraft-1.0.0-beta.2-Source.zip) | 本次发行验证使用的源码、构建脚本、测试与许可 |
| [SHA-256 校验](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.2/SHA256SUMS.txt) | 校验下载文件完整性 |

1. 确认环境：Windows x64、通过身份检查的 Microsoft Store OpenAI.Codex 桌面应用、Windows PowerShell、.NET Framework 4.x。安装版和便携版均内置 Node.js。使用普通用户权限。
2. 下载后核对 SHA-256。等任务结束，完全退出客户端与托盘。选择安装版或便携版，不合并程序目录；如系统阻止运行，请保持安全防护开启。
3. 全新安装点击「立即安装」，完成后打开桌面的 **Codex Powertools**。如需调整启动选项或导入旧版普通偏好，选择「自定义安装」。便携版先阅读 `START-HERE.txt`，再运行 `Launcher.exe`。
4. 从侧栏或输入框旁打开 DexGraft 即可使用。界面语言初次跟随系统。可在「设置」的「功能」「显示」「提醒」中关闭不需要的项目，在「隐私与数据」中切换语言、调整读取范围或清除缓存。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath '<下载文件>'
```

将输出与 `SHA256SUMS.txt` 对应行比对。校验用于核对文件完整性，不能替代数字签名或安全防护。

[发行说明](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.2) · [安装、退出与恢复指南](native/START-HERE.txt) · [原生安装与维护预览](docs/showcase.zh-CN.md#安装与维护预览)

## DexGraft 在线更新

**v1.0.0-beta.3 开发版新增此功能。** 已发布的 beta.2 及更早版本没有内置更新源，需要手动迁移一次。等任务完成，完全退出 Codex、托盘和维护中心后再切换。

- **安装版**使用新版完整安装器原位升级。支持的旧版及保留范围见下方「兼容版本、旧版切换与恢复」。
- **便携版**先在旧版「设置 → 维护」导出普通偏好，使用过快捷方式时先还原入口。将新版 ZIP 解压到新的可写空目录，运行 `Launcher.exe` 后从「维护」导入。保留旧目录，切勿覆盖。隐私和更新选项需在新副本中单独核对。

在新版「设置 → 关于与更新」点击 **检查更新**，可查看产品版本、发布时间和更新日志。新装测试版默认使用 Beta 渠道，Stable 仅接收正式版，切换渠道不会自动降级。自动检查默认开启，通常每 12 小时一次。自动下载和自动安装默认关闭。

点击 **下载更新** 后，程序按兼容性选择适配器增量包或对应的完整安装版、便携版包，使用内置公钥验证发布清单并核对文件大小和 SHA-256。缺少签名清单的旧版无法在线安装。选择 **下次启动安装** 后，可继续当前任务，等完全退出 Codex 和托盘后再从增强入口启动。自动安装仅适用于同一主版本的自动下载。在线升级保留本机数据和上一版程序，有可恢复版本时可在同页选择恢复，下一次增强启动生效。

## Codex 更新后看不到 DexGraft

Codex 可能在更新后自行重启，丢失增强启动参数。若 DexGraft 检测到这种情况，会短暂提示一次。错过提示也可以按下面的步骤恢复。

1. 打开 **Codex Powertools** 快捷方式或便携版 `Launcher.exe`。如果 Codex 已经退出，增强启动会直接开始。
2. 如果看到「重试」，请等当前任务完成，从系统托盘完全退出 Codex，再点 **重试**。也可以在维护中心显示「更新后未连接」时，退出 Codex 后点 **恢复增强**。仍有客户端进程时会继续等待你操作。
3. 确认侧栏或输入框旁的入口恢复。维护中心点「重新检测」可核对连接和挂载区域。若仍处于安全模式，请先完全退出 Codex，再到维护中心解除。

程序不会关闭已有进程，取消后也不会在后台等候重启。已对 Microsoft Store 包 `26.1209.5187.0` 做只读识别，恢复流程在隔离环境验证，尚未在该版本的真实会话上验证挂载。

## 使用前需要知道

| 问题 | 说明 |
| --- | --- |
| 这是官方插件吗？ | 不是。DexGraft 是独立第三方工具，与 OpenAI 无官方隶属或背书关系，不提升模型能力或扩大额度。 |
| 统计是实时且精确的吗？ | 使用最近可用的本机日志上报，可能滞后。构成、动态轮级速度、API 费用与周额度预测为估算；缺测不是零。 |
| 支持网页版、macOS 或远程会话吗？ | 此 Beta 仅面向通过身份检查的 Windows x64 Microsoft Store 桌面应用；宿主布局或日志归属变化可能使功能不可用。 |
| 会读取哪些信息？ | 统计默认读取可能含正文的本机日志，共用目录的多个账号可能混合统计。概览快照不保存对话正文。联网、保留期限及清除范围见[隐私说明](PRIVACY.md)。 |
| 如何退出和恢复？ | 使用维护中心切换安全模式、还原快捷方式或卸载；移除便携版前先还原入口。完全退出客户端及托盘才会关闭本机调试端口。 |

<details>
<summary>兼容版本、旧版切换与恢复</summary>

已发布的 beta.2 原生文件版本为 0.15.0.8，beta.3 开发版为 0.15.0.9。兼容入口仍名为 Codex Powertools，内置适配器和卸载登记沿用 0.15.0。

beta.3 完整安装器可原位升级原版 0.15.0 R1、v1.0.0-beta、beta.1 和 beta.2，保留普通偏好、快捷方式及安全模式。从这些 Beta 版本升级还会保留已保存的隐私和更新选项，以及仍在有效期且符合设置的概览缓存。R1 升级会重置缓存和更新选项，采用新版默认隐私设置。

若要通过 beta.3 安装器退回上述旧版，需选择相应原版便携 ZIP。这种回退保留普通偏好与快捷方式，清除隐私设置、缓存和更新选项并进入安全模式。卸载后重装仅可保留普通偏好。

请勿覆盖旧预览或混合两个程序目录。切换中断时保留原目录、同级暂存目录、记录和锁，重新打开同一安装器，选择「核验并继续」。如果仅准备阶段中断，按提示重新发起切换。不要强制结束进程或清空锁目录。完整步骤见 [START-HERE.txt](native/START-HERE.txt)。
</details>

<details>
<summary>从源码构建与独立审查</summary>

使用 Windows x64、PowerShell 7.7、Node.js 24.19.0 x64、.NET Framework 4.x 和 Chrome 或 Edge。构建脚本核验指定 Node 二进制摘要。在新建的 `work/source` 中解压源码并进入含 `scripts` 的根目录，避免使用安装目录。完整审查需要不含 .git 和运行数据的独立源码副本。

完整审查请使用发行页的 `DexGraft-1.0.0-beta.2-Source.zip` 或对应标签的源码。主分支另含独立维护的展示素材，未列入发行源码清单。

```powershell
pwsh -NoProfile -File scripts/build.ps1 -Destination ../build-beta
pwsh -NoProfile -File scripts/review.ps1
```

完整审查包含独立构建、解包、合成页面、隔离安装实验和临时密钥验签。缺少对应历史 ZIP 时，脚本会提示跳过部分历史版本验证。请勿发布测试签名附件。隔离测试不等于真实客户端验收。
</details>

## 参与 Beta 测试

欢迎通过 [Issues](https://github.com/GavinYeow123/DexGraft/issues) 反馈入口兼容性、统计口径、布局或维护问题。请仅提供版本、脱敏的错误代码与复现步骤；不要上传日志、令牌、对话、私人路径或安装目录。若项目对你有帮助，欢迎 Star。

普通问题请使用 [缺陷、兼容性或功能建议模板](https://github.com/GavinYeow123/DexGraft/issues/new/choose)；疑似漏洞或敏感数据暴露请按 [安全报告指南](SECURITY.md) 非公开反馈。下一步重点见 [路线图](docs/roadmap.zh-CN.md)，不代表交付承诺。

## 致谢与许可

感谢 WhiteBr1ck 和 [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) 的贡献者。其侧栏入口、用量面板和统计展示启发了 DexGraft 的设计。我们也参考并改写了速度采样与异常值筛选规则，以及让实时读数保持稳定宽度的界面样式。原项目的[版权与 MIT 许可](licenses/agy-powertools-LICENSE.txt)随附保留。

DexGraft 自有代码采用 [MIT License](LICENSE)，版权所有 © 2026 GavinYeow123。第三方组件保留各自的许可与声明，详见[第三方声明](THIRD_PARTY_NOTICES.md)与[隐私说明](PRIVACY.md)。

DexGraft 为独立第三方项目，与 OpenAI 无官方隶属关系，也未获得其官方背书。
