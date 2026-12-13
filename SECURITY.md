# Security & privacy / 安全与隐私反馈

[简体中文](#简体中文) · [English](#english)

## 简体中文

DexGraft 是独立第三方 Windows x64 工具。Windows 程序未使用 Authenticode 签名，尚未完成真机集中验收。请先阅读 [隐私说明](PRIVACY.md) 与 [启动和恢复指南](native/START-HERE.txt)。

### 更新校验

已发布的 beta.2 及更早版本没有在线更新源，首次升级请从 [GitHub Releases](https://github.com/GavinYeow123/DexGraft/releases) 获取完整安装器或便携 ZIP，核对 SHA-256 并保留系统防护。首次下载时，对照同页校验值只能检查文件完整性。

v1.0.0-beta.3 开发版内置发布仓库和 Ed25519 公钥。在线更新校验 `dexgraft-release.json` 的签名，并按清单核对产品、目标版本、包名、大小和 SHA-256。该签名仅用于 DexGraft 的更新验证。缺少签名或验证失败时不要绕过检查，也不要直接运行暂存文件。请记录版本与错误代码，按下方方式报告异常。

### 非公开报告

如果发现可能导致未授权访问、敏感信息暴露、恶意更新或其他安全问题，请使用仓库 [Security → Report a vulnerability](https://github.com/GavinYeow123/DexGraft/security/advisories/new) 的非公开漏洞报告入口（以 GitHub 实际启用状态为准）。不要在公开 Issues、PR、社区帖子或截图中披露漏洞细节或敏感数据。如果入口不可用，请通过已建立的非公开渠道联系维护者，不要改用公开反馈披露漏洞。

请优先提交：涉及版本、脱敏的复现步骤、影响范围、预期与实际表现；如需补充证据，先与维护者确定合适的私下传输方式。不要提交真实日志、对话、令牌、Cookie、账号标识、私人路径或安装目录。不要尝试在未经授权的设备、账号或会话上验证问题。

普通功能异常、兼容性或非敏感建议请使用 [Issues 模板](https://github.com/GavinYeow123/DexGraft/issues/new/choose)。维护者将根据影响和复现条件评估报告；不承诺固定响应时间。

## English

DexGraft is an independent third-party Windows x64 tool. Live desktop acceptance is incomplete and Windows binaries have no Authenticode signature. Read the [privacy notice](PRIVACY.md#privacy-and-local-data) and [startup and recovery guide](native/START-HERE.txt).

### Update verification

Public beta.2 and earlier builds have no online update source. For the first manual upgrade, get the full installer or portable ZIP from [GitHub Releases](https://github.com/GavinYeow123/DexGraft/releases), compare SHA-256 and keep system protections on. A checksum on the same release page checks file integrity only.

The v1.0.0-beta.3 development build pins the release repository and an Ed25519 public key. The updater verifies the signature on `dexgraft-release.json` and checks the product, target version, package name, size and SHA-256. This signature applies only to the DexGraft update mechanism. If a signature is missing or verification fails, keep checks enabled and leave staged files unopened. Record the version and error code and report any concern privately.

### Private reporting

For suspected unauthorized access, sensitive data exposure, malicious update behavior or another security concern, use [Security → Report a vulnerability](https://github.com/GavinYeow123/DexGraft/security/advisories/new) when private vulnerability reporting is available in the repository. Do not disclose details or sensitive evidence through public Issues, PRs, community posts or screenshots. If the private entry is unavailable, use an established private channel to contact the maintainer; do not disclose the issue publicly instead.

Include affected versions, redacted reproduction steps, potential impact, and expected versus observed behavior. Agree on a suitable private evidence-transfer method before sharing additional material. Never submit raw logs, chats, tokens, cookies, account identifiers, private paths or installation folders. Do not test on devices, accounts or sessions you are not authorized to use.

Use the [Issue forms](https://github.com/GavinYeow123/DexGraft/issues/new/choose) for ordinary bugs, compatibility feedback and non-sensitive suggestions. Reports are triaged according to impact and reproducibility; no fixed response time is promised.
