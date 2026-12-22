# DexGraft 在线更新发布指南

适用于 `GavinYeow123/DexGraft` 的 Windows x64 安装版和便携版。插件只需要公开的 GitHub Releases 和内置公钥。用户无需 GitHub 账号、令牌或签名密钥。公开版 beta.2 及更早版本缺少签名资产，首次接入需要手动换到支持在线更新的完整包。请先结束任务，完全退出客户端和托盘，再按安装版或便携版的迁移说明操作。

## 首次启用

1. 建议在仓库设置中保护 `main` 和 `v*` 标签，限制发布标签的创建、更新和删除。发布前核对待发布标签指向已经过审的 `main` 提交，尤其检查工作流、构建脚本、更新验证和签名代码。工作流会拒绝不在 `main` 历史中的提交。
2. 预先创建 [GitHub Environment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) `release`，部署范围只选 `v*` 标签，并设置发布审批。仅在这个环境下设置 `DEXGRAFT_SIGNING_KEY`，内容为与 `src/release-source.mjs` 中公钥配对的 Ed25519 PKCS#8 PEM 原文，保留真实换行。不要放在仓库变量、日志、命令行参数、源码、测试夹具或发布包中。
3. 在受控位置保留密钥恢复备份。更换公钥前，使用旧密钥签发能识别新密钥的迁移版本。若密钥丢失或疑似泄露，先停止自动发布，通过独立可信渠道提供新的完整包。
4. 允许 Actions 在发布作业中使用具有 `contents: write` 权限的 `GITHUB_TOKEN`。私钥仅传给签名步骤，上传步骤只使用 GitHub 的短期令牌。仓库必须允许使用工作流中锁定的 checkout 和 setup-node 版本。

## 本地与持续集成检查

维护者可用[统一验证入口](pipeline.md)自动导出、运行完整检查和历史矩阵。下列命令用于分步诊断，不需要在完整审查前后重复执行。主线 CI 并行执行快速反馈、回归与交付，汇总检查同时要求各项成功且源码摘要一致。签名工作流独立导出标签源码，仅在证明同一提交近期已经在受信主线上完成全部检查时复用 full 和原生语言结果。缺少证据时重跑这两项。签名前的发布专项和发布后验收均保留。

基础命令需要 Node.js 22.15.0 以上版本。完整验证请用 Windows x64、PowerShell 7.4 或更高版本、Node.js 24.19.0 x64，以及 Chrome 或 Edge。构建会核对 Node 的 SHA-256。图标生成仅用 Node 内置模块，更新品牌 SVG 时须一起检查生成脚本的几何参数、源文件摘要和像素基线。浏览器用于合成页面测试。

推向 main 的提交及以 main 为目标的 PR 会触发只读的 Windows CI。它从清单导出独立副本，检查测试前后源码一致性、原生窗口和子进程、安装版和便携版，并核验实际源码压缩包。该工作流没有发布环境、签名私钥或上传步骤。

在仓库根目录执行以下命令。导出目标必须尚不存在。无需安装 npm 依赖。源码清单检查只能在不含 Git 元数据和构建输出的 work 下一级独立目录运行。

```powershell
node scripts/publish.mjs source work/ci
Set-Location work/ci
npm run check:source
npm test
npm run test:full
./tests/native-language.ps1
./tests/native-process.ps1
./scripts/build.ps1 -NodePath (Get-Command node.exe).Source -Destination (Join-Path $PWD '../build')
node tests/verify-delivery.mjs ../build
. ./scripts/native-build.ps1
New-DexGraftArchive -Directory $PWD.Path -Destination (Join-Path $PWD '../ci-source.zip')
node scripts/publish.mjs verify-source ../ci-source.zip
```

源码 ZIP 的目录、文件头、文件名、CRC 和解压字节须与本地同版源码清单及文件匹配。签名前和上传前会重复核验。复查已发布文件请使用相同标签的可信检出副本，保留原始换行符。签名清单覆盖程序包，源码包另由逐项比对及 SHA-256 校验。

本地完整审查可用 `scripts/review.ps1`。历史输入 `Previous8Zip` 对应公开 beta.2，`Previous9Zip` 对应 beta.3，`Previous11Zip` 对应 beta.5，`Previous12Zip` 对应 v1.0.0，`Previous13Zip` 对应 v1.1.0（`stable110`，原生 `0.15.0.13`），`Previous14Zip` 对应 v1.2.0（`stable120`，适配器 `0.17.0`，原生 `0.15.0.14`），`Previous15Zip` 对应 v1.3.0（`stable130`，适配器 `0.18.0`，原生 `0.15.0.15`），`Previous16Zip` 对应 v1.3.1（`stable131`，适配器 `0.18.1`，原生 `0.15.0.16`），`Previous17Zip` 对应 v1.4.0（`stable140`，适配器 `0.19.0`，原生 `0.15.0.17`），`Previous18Zip` 对应 v1.4.1（`stable141`，适配器 `0.19.1`，原生 `0.15.0.18`），`Previous19Zip` 对应 v1.5.0（`stable150`，适配器 `0.20.0`，原生 `0.15.0.19`）。beta.4 未公开发行安装包。连同 R1、三版旧预览、首次公开 beta 和 beta.1 共十七份，缺少任何一份都会标记历史覆盖不完整。请使用发行页的原版便携 ZIP，脚本会核对固定 SHA-256。

## 从源码测试 Windows 启动

安装版和便携版已随包提供原生激活程序。根目录 `Silent.vbs` 仅供源码开发和项目内测试快捷方式使用，旧版偏好迁移仍会检查它。测试源码中的 COM 探测或启动入口前，在该源码目录执行 `pwsh -NoProfile -File scripts/build.ps1 -Destination work/build`。目标目录需尚未创建。源码入口固定读取这次构建的 `work/build/portable`，检查启动器和维护程序是否一致、原生版本是否匹配。请使用可信源码和同一次构建的完整文件。

构建本身不会激活 Codex。启动入口会实际打开客户端，增强模式使用临时回环端口。只验证启动逻辑时，在独立源码副本中运行 `node --test tests/compat-launch.test.mjs`，该测试使用模拟激活程序和合成数据。

## 核对更新方式

- 增强启动后默认自动检查，通常每 12 小时一次。发现可用更新时，点击带「有更新」标签的侧栏 DexGraft，应直接打开「关于与更新」。分别核对默认仅检查、只自动下载和开启自动更新三种设置。自动更新默认关闭，开启后自动检查、下载、验证并安装同主版本更新。
- 分别验证手动安装和自动安装。兼容的同主版本签名增量包在当前增强窗口自动应用。更新页保留约 3 秒的取消时间，再自动收起。其他页面、隐私请求和未保存的设置应阻止自动收起。首次从旧版更新仍遵循旧版的面板行为。核对插件版本、侧栏提示和窗口状态，确认普通启动的客户端不受影响。
- v1.2.0 起支持兼容的增量热更新。v1.5.2 更新了原生组件，从 v1.5.1、v1.5.0、v1.4.1、v1.4.0、v1.3.1、v1.3.0、v1.2.0、v1.1.0、v1.0.0、公开版 beta.5 或 beta.3 升级时，安装版和便携版都要使用相应完整包。完整包、跨主版本更新、回退或无法热加载的更新在完全退出 Codex 和托盘后的下一次增强启动时生效。发布说明应写明适用的来源版本、包类型和生效时机。
- 实测从 v1.5.1 在线升级及回退，并分别核对 v1.5.2 安装器的原位升级和原版便携 ZIP 回退。退回 v1.5.1 或 v1.5.0 时核对 `.runtime/ux-options.json` 保留有效偏好。退回 v1.4.1 或更早版本前，按[回退说明](../README.md#dexgraft-在线更新)恢复 v1.5 新增偏好的默认值并等候保存。另测试退回这些旧版时该文件仍存在的情形，在线回退应给出提醒，完整安装器应拒绝降级并保留现有安装和偏好。

## 普通更新优先使用增量包

- 先检查 `Release.cmd prepare` 的 `recommended` 和 `nativeChanges`。普通功能、样式和适配器修复默认仅递增产品和适配器版本，保持原生兼容版本。手动复核协议、运行环境、权限和依赖。不要为维护窗口文案或历史 ZIP 名单顺带升级原生组件。
- 新安装包仍须同步产品版本、适配器版本和安装器显示信息。现有安装只替换适配器，保留原生文件。若修改启动器逻辑、控制器、运行环境或本地启动协议，单独安排完整更新。原生版本不同时仍须验证整包和冷启动回退。
- 为只走在线升级的前序版本在 `scripts/review-history.json` 追加 `onlineOnly: true`、`online: true` 的记录（例如 `id=online152`、`parameter=Online152Zip`），固定原始 ZIP、校验模块摘要、baseHash 和版本。同步历史测试的独立可信清单与在线矩阵，从历史包目录提供原包。该记录不宣称支持离线安装器原位迁移，也不替代任何已有原生迁移测试。
- 安装版和便携版都要验证真实签名增量包、错误签名拒绝、原生文件未变、更新后确认和回退。用隔离浏览器验证连续两次挂载、草稿保留和失败恢复。v1.5.2 首次升级仍需关闭旧面板一次。

## 发布一个版本

- 同步 `package.json` 的 `version`、`src/settings.mjs` 的 `PRODUCT_VERSION`、安装器元数据和发布说明。构建与审查会自动读取包版本，若与运行时代码不符即停止。产品标签形如 `v1.0.0-beta.5` 或 `v1.3.0`。稳定版标记为 Latest，预发布标记为 Prerelease。
- 仅更新适配器时保持 `NATIVE_BASE` 一致并递增 `VERSION`，同步所有适配器目录和握手版本。需要更新启动器、控制器、运行时、安装器或根目录文件时，务必递增原生版本，更新原生兼容规则和验证。适配器版本没有增加时，客户端也会选择完整包。
- v1.5.2 的产品版本、适配器和原生文件版本分别为 `1.5.2`、`0.20.2`、`0.15.0.21`。Windows 卸载登记与 `installed.flag` 保留旧安装标识 `0.15.0`，在线整包切换不会重写这两项。原生更新后请分别验证从上个正式版和可用预发布版升级、确认启动及回退。
- 新增发行源码文件时，把相对路径按序加入 `scripts/source-files.txt`。发布源包由该清单构建，不会打包开发仓库的 Git 历史、未列出的本地文件或宣传素材。
- 将已审核的提交合入 `main` 后，推送与产品版本完全相同的受保护标签。也可以通过 `gh workflow run release.yml --ref <现有标签>` 对未发布的标签手动触发。推送标签会启动发布流程，单纯提交代码不会创建发行版。
- 审阅待部署提交和测试结果后批准 `release` 环境。工作流使用 Windows x64、PowerShell 7.4+ 和固定 SHA-256 的 Node 24.19.0。它会在独立 runner 上复核源码、运行隔离测试、生成完整包、执行交付验证、构建增量包并签名。发布优先使用源码清单中的 `docs/release-<标签>.md`，内容限制为 4096 个字符。缺少该文件时使用 GitHub 自动生成的说明。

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
node scripts/publish.mjs verify path-to-release v1.5.2
```

常见失败包括 `PUBLISH_NO_KEY`（环境密钥未配置）、`PUBLISH_KEY_MISMATCH`（与内置公钥不配对）、`PUBLISH_TAG_MOVED`（标签已移动）、`PUBLISH_EXISTS`（版本已存在）、`PUBLISH_OLDER`（版本不高于相应渠道的已有版本）、`PUBLISH_REMOTE_ASSET`（远端文件校验失败）。不要通过关闭签名检查或覆盖现有发布来绕过这些错误。

## 完整包切换断电恢复

通常的写入异常会当场撤销。若在换文件时断电且安装目录存在 `online/switch.json`，保留整个目录，完全退出 Codex、托盘和其他维护窗口。优先打开与中断版本匹配的维护中心、启动器或安装器，按恢复页提示核验并恢复。需要命令行恢复时，从本次可信源码包独立解压的目录使用 Node 24.19.0 运行 `node scripts/recover-online.mjs "完整安装目录"`。该命令只复原上一份程序文件，不启动程序。它会检查客户端状态、互斥锁及两套程序的完整指纹。若检测失败，保留两侧文件及记录待核验，不要手工删除锁或合并目录。恢复后原更新意图仍在，下次增强启动会重新校验和尝试更新。此流程只针对在线更新，旧版首次安装迁移中断遵循原安装器的恢复说明。
