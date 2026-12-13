<p align="center">
  <img src="docs/brand/hero.zh-CN.svg" alt="DexGraft，为 Codex 嫁接新的能力" width="100%">
</p>

<p align="center"><strong>简体中文</strong> &nbsp; | &nbsp; <a href="README.en.md">English</a></p>

# DexGraft v1.0.0-beta.2

DexGraft 是面向 Codex 桌面端的独立增强工具。你可以在原生侧栏打开用量概览，在输入框旁查看当前会话的上下文、Token 用量和速度，也可以单独关闭不需要的模块。

**Windows x64 公开测试版，程序未签名。** 已进行隔离自动化测试，未进行真实客户端集中验收。使用增强模式会开启本机调试端口，同机程序可能访问页面。日志可能含有对话正文，多账号共用目录时汇总可能混合账号。请先阅读[隐私说明](PRIVACY.md)。

## 下载

| 选择 | 使用方法 |
| --- | --- |
| [安装器](https://github.com/GavinYeow123/DexGraft-Releases/releases/download/v1.0.0-beta.2/DexGraft-1.0.0-beta.2-Setup-x64.exe) | 当前用户安装，含运行时和维护中心 |
| [便携包](https://github.com/GavinYeow123/DexGraft-Releases/releases/download/v1.0.0-beta.2/DexGraft-1.0.0-beta.2-Portable-x64.zip) | 解压到独立可写的空目录，阅读 START-HERE.txt 后打开 Launcher.exe |
| [源码 ZIP](https://github.com/GavinYeow123/DexGraft-Releases/releases/download/v1.0.0-beta.2/DexGraft-1.0.0-beta.2-Source.zip) | 含完整构建脚本、测试和许可文件 |
| [SHA-256](https://github.com/GavinYeow123/DexGraft-Releases/releases/download/v1.0.0-beta.2/SHA256SUMS.txt) | 用 PowerShell 执行 `Get-FileHash -Algorithm SHA256 -LiteralPath '<下载文件>'` 并比对对应行 |

[发行说明](https://github.com/GavinYeow123/DexGraft-Releases/releases/tag/v1.0.0-beta.2) · [中英文使用与恢复指南](native/START-HERE.txt) · [问题反馈](https://github.com/GavinYeow123/DexGraft-Releases/issues)

## 开始使用

1. 使用普通用户权限。目标环境是 Windows x64 和通过身份检查的 Microsoft Store OpenAI.Codex 桌面应用。需有 Windows PowerShell、.NET Framework 4.x。安装器与便携版均内置 Node.js，无需单独安装 Node。
2. 等任务完成，完全退出客户端和托盘。安装和便携方式二选一。遇系统策略阻止时请保留防护。
3. 新安装点 **立即安装**，从桌面的 **Codex Powertools** 启动。需要设置登录启动、复用图标、安装后启动或导入普通偏好时，展开「自定义安装」。便携版请完整解压到可写空目录并运行 Launcher.exe。
4. 首次运行直接显示指标。统计、上下文构成、跨会话读取、额度提醒和按需联网更新单价与汇率默认开启。到「设置 → 功能」或「提醒」关闭不需要的选项。
5. 「设置 → 隐私与数据」可修改读取范围、联网、语言及概览缓存。默认保留 7 天，可选仅内存、1 天、7 天或 30 天。修改后点「保存选择」。

## Codex 更新后看不到 DexGraft

Codex 可能在更新后自行重启，丢失增强启动参数。若 DexGraft 检测到这种情况，会短暂提示一次。错过提示也可以按下面的步骤恢复。

1. 打开 **Codex Powertools** 快捷方式或便携版 `Launcher.exe`。如果 Codex 已经退出，增强启动会直接开始。
2. 如果看到「重试」，请等当前任务完成，从系统托盘完全退出 Codex，再点 **重试**。也可以在维护中心显示「更新后未连接」时，退出 Codex 后点 **恢复增强**。仍有客户端进程时会继续等待你操作。
3. 确认侧栏或输入框旁的入口恢复。维护中心点「重新检测」可核对连接和挂载区域。若仍处于安全模式，请先完全退出 Codex，再到维护中心解除。

程序不会关闭已有进程，取消后也不会在后台等候重启。已对 Microsoft Store 包 `26.1209.5187.0` 做只读识别，恢复流程在隔离环境验证，尚未在该版本的真实会话上验证挂载。

## 退出与恢复

维护中心可切换安全模式、还原快捷方式和卸载。停止增强后还需完全退出客户端及托盘才能关闭调试端口。移除便携版前先还原入口。

产品版本为 1.0.0-beta.2，原生文件为 0.15.0.8。内部适配器和卸载登记沿用 0.15.0。完整安装器支持从原版 R1、v1.0.0-beta 或 v1.0.0-beta.1 升级，也可选择对应的原版便携 ZIP 回退。切换保留普通偏好与快捷方式，重置缓存和软件更新选项。从两个 Beta 版本原位升级会保留已保存的隐私设置。回退会重置隐私设置并进入安全模式。

请勿覆盖旧预览或混合两个程序目录。切换中断时保留原目录、同级暂存目录、记录和锁，重新打开同一安装器，选择「核验并继续」。如果仅准备阶段中断，按提示重新发起切换。

## 从源码构建

使用 Windows x64、PowerShell 7.7、Node.js 24.19.0 x64、.NET Framework 4.x 和 Chrome 或 Edge。构建脚本核验指定 Node 二进制摘要。在新建的 `work/source` 中解压源码并进入含 `scripts` 的根目录，避免使用安装目录。完整审查需要不含 .git 和运行数据的独立源码副本。

```powershell
pwsh -NoProfile -File scripts/build.ps1 -Destination ../build-beta
pwsh -NoProfile -File scripts/review.ps1
```

完整审查包含独立构建、解包、合成页面、隔离安装实验和临时密钥验签。缺少对应历史 ZIP 时，脚本会提示跳过部分历史版本验证。请勿发布测试签名附件。反馈时请提供版本和脱敏错误代码，勿上传日志、令牌、对话或安装目录。

## 致谢

感谢 WhiteBr1ck 和 [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) 的贡献者。其侧栏入口、用量面板和统计展示启发了 DexGraft 的设计。我们也参考并改写了速度采样与异常值筛选规则，以及让实时读数保持稳定宽度的界面样式。原项目的[版权与 MIT 许可](licenses/agy-powertools-LICENSE.txt)随附保留。

DexGraft 为独立第三方项目，与 OpenAI 无官方隶属关系，也未获得其官方背书。

## 许可与隐私

DexGraft 自有代码采用 [MIT License](LICENSE)，版权所有 © 2026 GavinYeow123。第三方组件保留各自的许可与声明，详见[第三方声明](THIRD_PARTY_NOTICES.md)。
