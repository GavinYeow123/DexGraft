# 参与 DexGraft · Contributing to DexGraft

[简体中文](#简体中文) · [English](#english)

## 简体中文

欢迎用中文或英文提交复现步骤、文档修正和代码。请遵守[行为准则](CODE_OF_CONDUCT.md)并先查找已有讨论。

- **反馈问题**　从 [Issue 表单](https://github.com/GavinYeow123/DexGraft/issues/new/choose)选择缺陷、兼容性或功能建议。复现时写明产品版本、客户端版本、安装方式、操作步骤与预期结果。疑似漏洞或隐私泄露请按[安全指引](SECURITY.md)私下报告。
- **提交改动**　从 `main` 新建分支，每个 PR 围绕一个问题。修复缺陷时补充回归用例。界面文案同步中英文，新增、改名或删除发行源码文件时按字典序更新 `scripts/source-files.txt`。
- **渲染容量**　先读[按需模块指南](docs/render-capacity.md)。低频界面和专用样式默认按需交付。用 `node scripts/render-capacity.mjs` 比较改动前后的首屏、各模块和[签名分包](docs/adapter-bundles.md)，解释新增首屏开销。禁止为腾空间精简无关模块、牺牲可读性、隐藏计量或放宽旧更新器限制。新增模块需实测首次加载、重开复用和关闭时的清理。
- **保护用户**　用临时配置、合成会话和隔离浏览器测试。保留权限、路径、签名和可信操作校验。`src/` 和 `bootstrap/` 仅使用 Node 内置模块及本地模块。请勿提交真实日志、对话、账号信息、私人路径或密钥。提交前核对[隐私说明](PRIVACY.md)。
- **说明验证范围**　按下表选择检查，在 PR 中写明命令、结果和未覆盖项。界面改动可附合成数据截图，注明语言及主题。

## English

Reproduction steps, documentation fixes and code are welcome in English or Chinese. Follow the [Code of Conduct](CODE_OF_CONDUCT.md#english) and search existing discussions first.

- **Report an issue.** Choose a [bug, compatibility or feature form](https://github.com/GavinYeow123/DexGraft/issues/new/choose). For bugs, include the product and client versions, distribution, steps and expected behavior. Report suspected vulnerabilities or data exposure privately through [SECURITY.md](SECURITY.md#english).
- **Make a focused change.** Branch from `main` and address one problem per pull request. Add a regression case for a fix. Keep English and Chinese UI strings in sync. When you add, rename or remove release files, update `scripts/source-files.txt` in sorted order.
- **Renderer capacity.** Read the [module guide](docs/render-capacity.md). Load infrequent views and their styles on demand. Run `node scripts/render-capacity.mjs` before and after the change. Report startup, module and [update group](docs/adapter-bundles.md) deltas and justify new startup work. Never shrink unrelated features, shorten names, delete useful comments, hide assets or relax installed updater limits to make room. Test first use, reuse and cleanup in an isolated browser.
- **Protect users.** Test with temporary settings, synthetic sessions and an isolated browser. Preserve permission, path, signature and trusted event checks. Use only Node built-ins and local modules in `src/` and `bootstrap/`. Keep logs, chats, account details, private paths and keys out of submissions. Review the [privacy notice](PRIVACY.md#privacy-and-local-data).
- **Describe your checks.** Choose the relevant checks below. Include commands, results and gaps in your PR. Label screenshots with the language, theme and use of synthetic data.

## 本地检查 · Local checks

准备合入时直接用 `Dev.cmd merge`，默认采用动态调度。已在干净提交上通过的 `Dev.cmd test` 可由脚本自动复核并复用一次。远端独立选测。

Maintainers can run `Dev.cmd merge` directly. Dynamic scheduling is enabled by default. A matching clean local test can be reused once. Hosted CI verifies the change independently.

在 Windows 上运行 `Dev.cmd plan` 预览改动影响。`Dev.cmd test` 在独立副本执行相关测试。日常合入和 GitHub CI 使用同一套选测规则。仅在发布前执行全套验证。详见[验证流程](docs/pipeline.md)。

Run `Dev.cmd plan` on Windows to preview the affected checks. `Dev.cmd test` runs them in an isolated copy. Daily integration and CI use the same selection. Full regression runs before release. See the [workflow guide](docs/pipeline.md).

Windows x64 · Node.js ≥ 22.15 (CI 24.19.0 x64) · Chrome / Edge · PowerShell 7.4+ · .NET Framework 4.x

| 改动范围 · Scope | 检查方式 · Check |
| --- | --- |
| 文档 · Docs | 预览排版、核对链接。Preview layout and check links. |
| 功能和界面 · Features and UI | 按改动选择单测及界面组。Combine relevant unit and browser tests once. |
| 原生窗口和构建 · Native UI and build | 按改动选择窗口、进程或交付检查。Run the relevant dialog, process or package checks. |
| 发布前 · Release candidate | [完整验证与发布流程 · Full review](docs/pipeline.md) |
