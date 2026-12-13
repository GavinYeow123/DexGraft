# DexGraft 开发路线图

[返回首页](../README.md) · [English](roadmap.en.md) · [版本发行](https://github.com/GavinYeow123/DexGraft/releases)

本页描述公开 Beta 阶段的工作重点，不承诺发布日期、功能范围或跨平台支持。根据验证和反馈调整优先级。

## 当前版本

- **v1.0.0-beta**：首个公开测试版；包含输入框与侧栏增强、上下文、用量、模型与缓存、轮级计时、额度等功能。演示来自隔离环境，数据为模拟样本。
- **v1.0.0-beta.1**：维护更新，增加 Codex 更新后恢复增强的流程。
- **[v1.0.0-beta.2](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.2)** 简化了安装和首次启动。新安装默认开启统计、提醒和数据访问，可到设置中关闭。原位升级保留普通偏好和已保存的 Beta 隐私设置。
- **[v1.0.0-beta.3](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.3)** 为安装版和便携版增加在线更新。支持 Stable 与 Beta 渠道、更新清单验签、下次启动安装和版本回退。[查看首次迁移步骤](../README.md#dexgraft-在线更新)

## 下一步重点

| 优先级 | 工作方向 | 当前状态 |
| --- | --- | --- |
| P0 | Windows x64 客户端兼容性、冷启动、挂载、会话切换与更新恢复 | 持续验证 |
| P0 | 数据访问开关、退出增强、端口关闭、安装与恢复路径 | 持续验证 |
| P1 | 验证统计口径、缺测处理、模型/档位变化与子智能体归属 | 持续验证，收集脱敏反馈 |
| P1 | 布局、深浅色与中英文显示的兼容性 | 持续验证 |
| P2 | 根据实际反馈改进安装引导、文档、图册与问题反馈流程 | 持续整理 |

尚未承诺支持 macOS、Linux、网页版、远程会话或所有客户端版本。

欢迎提交 [普通问题与建议](https://github.com/GavinYeow123/DexGraft/issues/new/choose)。疑似漏洞或隐私暴露请按 [安全报告指南](../SECURITY.md) 非公开反馈。
