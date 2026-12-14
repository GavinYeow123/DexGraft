# DexGraft 路线图

[项目首页](../README.md) · [English](roadmap.en.md) · [功能图册](showcase.zh-CN.md) · [公开发行记录](https://github.com/GavinYeow123/DexGraft/releases)

## 现在可以下载什么

**[v1.0.0](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0) 是 Windows x64 正式版**，提供安装版和便携版。公开版 beta.3 和 beta.5 均可在线获取完整包。新装默认使用 Stable，升级保留已保存的更新选项。[查看升级与回退步骤](../README.md#dexgraft-在线更新)

<details>
<summary>早期版本沿革</summary>

| 版本 | 变化 |
| --- | --- |
| [beta](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta) | 首次公开上下文、用量、轮级计时、模型缓存与额度视图。 |
| [beta.1](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.1) | 增加 Codex 更新后恢复增强的流程。 |
| [beta.2](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.2) | 简化首次安装。新装默认开启统计与数据访问，已有选择保留。 |
| [beta.3](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.3) | 接入双渠道在线更新、签名清单、下次启动安装和回退。 |
| [beta.5](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.5) | 改善启动与更新恢复、统计归属、键盘导航和导出字段语言。beta.4 仅有标签，没有公开安装包。 |

</details>

## v1.0.0 的主要变化

[双语图册](showcase.zh-CN.md)使用隔离测试浏览器、WinForms 窗体和合成数据。

| 领域 | 可以核对的变化 |
| --- | --- |
| 上下文 | 340 像素浮窗按占用排序五类构成。阈值刻度、`/compact` 建议、前后配对和子智能体窗口各有对应视图。 |
| 账号额度 | 双环和卡片选择器连接周期曲线。显示层融合较新的同周期余额，本机历史和周用量保留原匹配精度。 |
| 用量与导出 | 固定顶栏、跨页快照、热力图下钻、统一统计卡片、按计价覆盖范围估算费用。导出冻结数据，字段可切换中英文。 |
| 速度与缓存 | 模型事件增量处理，热事件最多 20,000 条。三种速度模式、12 / 24 轮双轴图和整会话切换对比。轮级计时不能代表请求流式速度。 |
| 侧栏、权限与维护 | 悬停显示模型与档位。直接子智能体窗口、速度数值汇总、各级匿名用量按授权分别展示。隐私改动可还原，安装和回退有确认时限，原生窗口支持深色与中断恢复。 |
| 项目文档 | 中英文首页、主题自适应图册、问题表单、贡献指南、行为准则与拉取请求模板。 |

## 开发中 · 趣味思考

在开发版的「设置 → 趣味思考」中开启，默认关闭。只在 Codex 显示“正在思考”或 “Thinking” 时轮换趣味短句。具体进度、工具、计时和需要你处理的提示继续由客户端显示。无法确认当前会话或文字结构时保留原样。

中英文各 64 句。默认跟随原生文案，每 4 秒换一句，可选择 2 至 15 秒。每个会话独立抽取，一轮内不重复。自定义词库支持追加或替换，留空时使用内置词库。这里可以预览、换一句或恢复本组默认值。此功能不发起模型请求。

旧版维护器可能不识别新增的偏好文件。如需回退到旧版，请先导出偏好，在「趣味思考」中恢复本组默认值并等候保存完成。

## 后续关注

- 在获授权的 Windows 桌面环境核对冷启动、托盘退出、客户端更新后的挂载和不同 DPI 下的窗口表现。
- 用脱敏反馈核对缺测、跨账号目录、额度周期、子智能体归属及中英文字段兼容性。
- 后续每次发布前核对安装版与便携版的升级和恢复路径、签名清单、下载链接及版本说明。发行时间与支持范围以公开发行页为准。

[提交问题或建议](https://github.com/GavinYeow123/DexGraft/issues/new/choose) · [参与贡献](../CONTRIBUTING.md) · [私下报告安全问题](../SECURITY.md)
