# 参与 DexGraft · Contributing to DexGraft

[简体中文](#简体中文) · [English](#english)

## 简体中文

欢迎用中文或英文提交复现步骤、文档修正和代码。请遵守[行为准则](CODE_OF_CONDUCT.md)并先查找已有讨论。

- **反馈问题**　从 [Issue 表单](https://github.com/GavinYeow123/DexGraft/issues/new/choose)选择缺陷、兼容性或功能建议。复现时写明产品版本、客户端版本、安装方式、操作步骤与预期结果。疑似漏洞或隐私泄露请按[安全指引](SECURITY.md)私下报告。
- **提交改动**　从 `main` 新建分支，每个 PR 围绕一个问题。修复缺陷时补充回归用例。界面文案同步中英文，新增、改名或删除发行源码文件时按字典序更新 `scripts/source-files.txt`。
- **保护用户**　用临时配置、合成会话和隔离浏览器测试。保留权限、路径、签名和可信操作校验。`src/` 和 `bootstrap/` 仅使用 Node 内置模块及本地模块。请勿提交真实日志、对话、账号信息、私人路径或密钥。提交前核对[隐私说明](PRIVACY.md)。
- **说明验证范围**　按下表选择检查，在 PR 中写明命令、结果和未覆盖项。界面改动可附合成数据截图，注明语言及主题。

## English

Reproduction steps, documentation fixes and code are welcome in English or Chinese. Follow the [Code of Conduct](CODE_OF_CONDUCT.md#english) and search existing discussions first.

- **Report an issue.** Choose a [bug, compatibility or feature form](https://github.com/GavinYeow123/DexGraft/issues/new/choose). For bugs, include the product and client versions, distribution, steps and expected behavior. Report suspected vulnerabilities or data exposure privately through [SECURITY.md](SECURITY.md#english).
- **Make a focused change.** Branch from `main` and address one problem per pull request. Add a regression case for a fix. Keep English and Chinese UI strings in sync. When you add, rename or remove release files, update `scripts/source-files.txt` in sorted order.
- **Protect users.** Test with temporary settings, synthetic sessions and an isolated browser. Preserve permission, path, signature and trusted event checks. Use only Node built-ins and local modules in `src/` and `bootstrap/`. Keep logs, chats, account details, private paths and keys out of submissions. Review the [privacy notice](PRIVACY.md#privacy-and-local-data).
- **Describe your checks.** Choose the relevant checks below. Include commands, results and gaps in your PR. Label screenshots with the language, theme and use of synthetic data.

## 本地检查 · Local checks

在 Windows 上使用 `Dev.cmd test` 根据相对主线的改动选择检查。可用 `node tests/run.mjs standard quota context --plan` 查看合并后的测试清单。快速结果不能替代要求的全套检查。详见[验证流程](docs/pipeline.md)。

On Windows, use `Dev.cmd test` for local impact checks. Preview combined suites with `node tests/run.mjs standard quota context --plan`. Focused results never replace required full checks. See the [workflow guide](docs/pipeline.md).

Windows x64 · Node.js ≥ 22.15 (CI 24.19.0 x64) · Chrome / Edge · PowerShell 7.4+ · .NET Framework 4.x

| 改动范围 · Scope | 检查方式 · Check |
| --- | --- |
| 文档 · Docs | 预览排版，检查链接和两种语言的内容。Preview both languages and check links. |
| 界面 · UI | `node tests/run.mjs light` |
| 单个模块 · One module | `node tests/run.mjs standard quota` · 其他模块见 / More profiles via `node tests/run.mjs --help` |
| 跨模块或原生窗口 · Cross-module or native UI | 在独立副本中运行下列命令。Use the isolated copy below. |

从仓库根目录开始，选用尚不存在的目标目录。Start at the repository root with a fresh destination under `work/`.

```powershell
& {
    $ErrorActionPreference = 'Stop'
    $PSNativeCommandUseErrorActionPreference = $true
    node scripts/publish.mjs source work/review
    Push-Location work/review
    try {
        node tests/run.mjs full
        pwsh -NoProfile -File tests/native-language.ps1
        node scripts/source-check.mjs
    } finally {
        Pop-Location
    }
}
```

更多构建和交付检查见 [Windows CI](.github/workflows/ci.yml)。The workflow includes additional build and delivery checks.
