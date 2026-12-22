# 开发、验证与集中发布

所有命令在 Windows 检出根目录运行。使用 PowerShell 7.4+、Node 24.19.0 x64、Git 和已登录的 GitHub CLI。工作目录默认在仓库的 `work` 下。长路径环境可将 `DEXGRAFT_WORK` 指向独立的短路径目录，验证、复用和清理须使用同一目录。不要用目录联接。产品和历史包只在隔离副本中验证。

## 日常开发

1. `Dev.cmd check` 核对公开仓库 ID、推送地址、主线、工作树、版本及邮箱。检查工作流变更时留意 CLI 授权与 Git 使用的凭据可能不同。用 GitHub 提供的 noreply 地址提交，不改全局身份。
2. `Dev.cmd test` 读取相对 origin/main 的差异及未跟踪文件。文档检查清单和仓库内链接，已知模块执行对应单测和界面检查，其他变更执行 full。多模块手动复测可用 `node tests/run.mjs standard quota context`。使用 `--plan` 预览。单测失败可用 `node tests/run.mjs unit launcher-survival.test.mjs` 定位，界面失败可单跑 `node tests/run.mjs ui watch`。单项成功只用于诊断。
3. 复核并提交相关文件。经授权的维护者用 `Dev.cmd merge <完整提交SHA>` 再检查干净提交，跨模块增加原生、构建及双包验证。已通过下文完整审查的提交可用 `Dev.cmd merge <完整提交SHA> <审查目录>`。仅快进 main，等待完整 CI。主线变化或拒绝推送时停止，重新同步和验证。外部贡献由 PR 流程合入。
4. 主线与 PR 的 impact 先报结果，regression 和 delivery 各自独立导出、复查摘要。windows 汇总全部成功且两个摘要匹配才通过。即使只改文档，也保留完整托管覆盖。

## 发布审查

- `Release.cmd prepare` 只整理相对上个正式版本的提交、文件、版本和中英文说明草稿。手动审核产品、适配器、原生兼容边界与对外文案。该命令不变更版本。完整发布条件见[在线更新指南](online-release.md)。
- 将历史 ZIP 原包放在同一目录，按 scripts/review-history.json 固定摘要识别。新增原生迁移支持时同步原生识别和恢复、测试夹具及独立信任断言。纯在线前序版本按[在线更新指南](online-release.md)单独固定和验证。模块路径取该包的 adapter 字段。缺少包、摘要错误、测试未通过都不能签发审查记录。原有 review.ps1 参数仍可用于局部诊断。
- 在干净的提交上执行 `Release.cmd verify <历史包目录>`。脚本只在工作目录生成独立导出、日志、timings.json、artifacts 和 verified.json。完整单测和浏览器独立运行，浏览器保留原顺序。构建完成后历史迁移实验与其他专项并行。双次构建、源码 ZIP 解压重建及逐字节核对均保留。若要对照，在同一提交上另跑一次并附加 `--serial`，比较 source、files、steps、history、断言和耗时。
- 仅在维护者允许普通合入先行时，可为 verify 追加 `--merge-tested=<完整提交SHA>`。普通合入所需的回归、原生、交付和清单复核全部通过后才快进 main，让 CI 与剩余历史实验并行。主线更新后若后续实验失败，保留现场，修复后重新验证。仅合入不代表允许发布。未指定此参数时 verify 完全不推送。
- 仅在维护者明确授权本次发布后，使用 `Release.cmd publish <v版本号> <完整提交SHA> <审查目录>`。本机拒绝不完整的证明、已存在的标签、非主线或未覆盖上一正式版的候选。推送新标签即触发签名，不能当成演练。不可将正式密钥传给本机命令。
- 标签独立检出并核对版本和主线祖先，只复用同仓库、同 SHA、同清单、24 小时内唯一成功的主线 push 完整 CI。运行尝试、平台、步骤和摘要均须匹配，两次查询状态一致。证据不足时标签工作流重新执行完整测试和原生语言验证。始终独立验证离线签名、正式环境输入、交付、更新、进程、原生安装、签名及草稿，不执行 CI 下载的代码或产物。
- 发布成功后，在对应可信标签上执行 `Release.cmd audit <历史包目录>`。核对公开附件、签名和源码。上一稳定版使用真实网络，其他固定前序版本复用已核验附件。按原生兼容版本和适配器版本分别验证增量包、组件和完整包的升级与回退。原生交接需要双进程测试及新版确认，见[交接与恢复](online-release.md#原生后台交接)。增量包的实际页面挂载另由隔离浏览器覆盖。真实客户端冷启动另行验收。
- 验收完成并确认没有活动进程或下游依赖后，`Dev.cmd cleanup <审查目录>` 核验独立归档与清单，清除已登记的成功审查临时副本。保留报告、归档、历史包及不确定现场。失败时只在查明原因并核实恢复材料后人工处理。

## English summary

Run Dev.cmd check and Dev.cmd test before integration. CI always requires both exhaustive lanes and matching inventories. Release.cmd prepare and verify do not publish. Only an explicitly authorized maintainer may opt into early main integration or push a new release tag. Preserve all historical fixtures, signed update checks and independent source rebuilds. Use the audit command on the trusted released commit. Never supply a production signing key locally.
