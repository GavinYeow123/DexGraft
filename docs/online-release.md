# DexGraft 在线更新发布指南

适用于 `GavinYeow123/DexGraft` 的 Windows x64 安装版和便携版。插件只需要公开的 GitHub Releases 和内置公钥。用户无需 GitHub 账号、令牌或签名密钥。历史版本缺少签名资产，首次接入需要手动换到支持在线更新的完整包。请先结束任务，完全退出客户端和托盘，再按安装版或便携版的迁移说明操作。

## 首次启用

1. 建议在仓库设置中保护 `main` 和 `v*` 标签，限制发布标签的创建、更新和删除。发布前核对待发布标签指向已经过审的 `main` 提交，尤其检查工作流、构建脚本、更新验证和签名代码。工作流会拒绝不在 `main` 历史中的提交。
2. 预先创建 [GitHub Environment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) `release`，部署范围只选 `v*` 标签，并设置发布审批。仅在这个环境下设置 `DEXGRAFT_SIGNING_KEY`，内容为与 `src/release-source.mjs` 中公钥配对的 Ed25519 PKCS#8 PEM 原文，保留真实换行。不要放在仓库变量、日志、命令行参数、源码、测试夹具或发布包中。
3. 在受控位置保留密钥恢复备份。更换公钥前，使用旧密钥签发能识别新密钥的迁移版本。若密钥丢失或疑似泄露，先停止自动发布，通过独立可信渠道提供新的完整包。
4. 允许 Actions 在发布作业中使用具有 `contents: write` 权限的 `GITHUB_TOKEN`。私钥仅传给签名步骤，上传步骤只使用 GitHub 的短期令牌。仓库必须允许使用工作流中锁定的 checkout 和 setup-node 版本。

## 发布一个版本

- 同步 `package.json` 的 `version`、`src/settings.mjs` 的 `PRODUCT_VERSION`、安装器元数据、构建脚本、交付测试与发布说明。产品标签形如 `v1.0.0-beta.3` 或 `v1.0.0`。稳定版标记为 Latest，预发布标记为 Prerelease。
- 仅更新适配器时保持 `NATIVE_BASE` 一致并递增 `VERSION`，同步所有适配器目录和握手版本。需要更新启动器、控制器、运行时、安装器或根目录文件时，务必递增原生版本，更新原生兼容规则和验证。适配器版本没有增加时，客户端也会选择完整包。
- 新增发行源码文件时，把相对路径按序加入 `scripts/source-files.txt`。发布源包由该清单构建，不会打包开发仓库的 Git 历史、未列出的本地文件或宣传素材。
- 将已审核的提交合入 `main` 后，推送与产品版本完全相同的受保护标签。也可以通过 `gh workflow run release.yml --ref <现有标签>` 对未发布的标签手动触发。推送标签会启动发布流程，单纯提交代码不会创建发行版。
- 审阅待部署提交和测试结果后批准 `release` 环境。工作流使用 Windows x64、PowerShell 7 和固定 SHA-256 的 Node 24.19.0。它会在独立 runner 上复核源码、运行隔离测试、生成完整包、执行交付验证、构建增量包并签名。发布优先使用源码清单中的 `docs/release-<标签>.md`，内容限制为 4096 个字符。缺少该文件时使用 GitHub 自动生成的说明。

## 每次发布的十个文件

| 文件 | 用途 |
| --- | --- |
| `DexGraft-<产品版本>-Setup-x64.exe` | 安装版完整包，嵌入同一批便携 ZIP |
| `DexGraft-<产品版本>-Portable-x64.zip` | 便携版完整包 |
| `DexGraft-<产品版本>-Source.zip` | 经过清单核对的源码 |
| `dexgraft-release.json`、`dexgraft-release.sig` | 产品版本、适配器、原生版本、完整包和增量包的文件名、大小、SHA-256 及 Ed25519 签名 |
| `powertools-<适配器版本>-win-x64.ptgz` | 兼容的适配器增量包 |
| `powertools-manifest.json`、`powertools-manifest.sig` | 适配器清单和独立签名 |
| `DexGraft-<适配器版本>-Notices.txt` | 增量包所附许可声明 |
| `SHA256SUMS.txt` | 其余九个文件的 SHA-256，供手动核对 |

产品签名覆盖清单的原始 UTF-8 字节，签名文件为 64 字节的二进制数据。`baseHash` 取便携包文件树中除 `versions/`、`current.json`、`powertools.json` 以外的所有文件。相对路径使用正斜杠，按 ordinal 排序。每行由路径、一个空格、小写 SHA-256 和 LF 组成，再对拼接结果计算 SHA-256。客户端依赖签名清单验证可执行载荷。校验和文件用于检查交付完整性，不能代替公钥验证，也不代表 Windows Authenticode 签名。

## 失败处理与离线复查

工作流先创建新草稿，上传所有文件，再从 [GitHub Releases API](https://docs.github.com/en/rest/releases/releases) 读回每个文件的名称、大小、状态和 SHA-256。全部匹配且标签仍指向同一提交时才公开，随后再次读回。网络中断时先确认 GitHub 页面实际状态。已发布的同名版本和仍存在的同名草稿都会阻止再次发布，不会自动覆盖。若有残缺草稿，确认归属和缺失文件后由维护者处理。若版本已公开，修复应使用更高的新版本号。

以下命令用于本地复查，不会上传文件或启动 Codex。第二条从当前仓库复制清单中的源文件，目标应为空且尚不存在。最后一条需要已经下载齐全的十件资产，目录中不能混入其它文件，且当前源码版本须与标签一致。

```powershell
node --test tests/publish.test.mjs
node scripts/publish.mjs source work/review
node scripts/publish.mjs verify path-to-release v1.0.0-beta.3
```

常见失败包括 `PUBLISH_NO_KEY`（环境密钥未配置）、`PUBLISH_KEY_MISMATCH`（与内置公钥不配对）、`PUBLISH_TAG_MOVED`（标签已移动）、`PUBLISH_EXISTS`（版本已存在）、`PUBLISH_OLDER`（版本不高于相应渠道的已有版本）、`PUBLISH_REMOTE_ASSET`（远端文件校验失败）。不要通过关闭签名检查或覆盖现有发布来绕过这些错误。

## 完整包切换断电恢复

通常的写入异常会当场撤销。若在换文件时断电且安装目录存在 `online/switch.json`，保留整个目录，完全退出 Codex、托盘和维护窗口。从本次可信源码包独立解压的目录使用 Node 24.19.0 运行 `node scripts/recover-online.mjs "完整安装目录"`。该命令只复原上一份程序文件，不启动程序。它会检查客户端状态、互斥锁及两套程序的完整指纹。若检测失败，保留两侧文件及记录待核验，不要手工删除锁或合并目录。恢复后原更新意图仍在，下次增强启动会重新校验和尝试更新。此流程只针对在线更新，旧版首次安装迁移中断遵循原安装器的恢复说明。
