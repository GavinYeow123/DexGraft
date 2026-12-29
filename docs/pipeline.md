# 开发、验证与集中发布

所有命令在 Windows 检出根目录运行。使用 PowerShell 7.4+、Node 24.19.0 x64、Git 和已登录的 GitHub CLI。工作目录默认在仓库的 `work` 下。长路径环境可将 `DEXGRAFT_WORK` 指向独立的短路径目录，验证、复用和清理须使用同一目录。不要用目录联接。产品和历史包只在隔离副本中验证。

## 日常开发

脚本分别选择共享核心、Windows 启动和各功能用例。额度布局、面板主体、侧栏工具和会话切换可分别用 `node tests/run.mjs ui panel-quota`、`panel-body`、`rail-tools`、`watch-session` 定位。多个文件共同影响完整分组时自动合并。隐私、共享控制器和恢复相关改动继续运行对应的完整组。

浏览器专项默认优先启动耗时较长的组，最多同时运行两组，空出位置立即补下一组。出错后停止领取新任务并等待同批环境退出。完整回归仍使用单个浏览器，保持有状态的检查顺序。

浏览器回归通过 [隔离测试驱动](../tests/browser-driver.mjs) 等待视口和布局稳定。交互前确认入场动画结束、控件跨帧位置稳定且同时通过页面和 Shadow DOM 命中检查，再发送一次真实指针操作。监听、会话绑定与真实写入使用原双帧顺序。只在同一静态变体循环内复用已验证的渲染源码，每次仍重新挂载。热重载、损坏输入和兼容性实验保持独立读取。

用 `node tests/run.mjs ui full` 复测完整浏览器链。仅在对照进程设置 `DEXGRAFT_BROWSER_BASELINE=1` 恢复旧等待与初始化方式。两组均可设置 `DEXGRAFT_BROWSER_METRICS=1` 输出分项计数和耗时。交替运行同一源码，每轮使用新隔离配置，逐项比较通过记录、顺序和分段计数。真实计时、过期、隐私与恢复断言不允许通过缩短测试窗口或重试点击来提速。

已在干净的分支提交上执行过 `Dev.cmd test` 时，脚本在当前工作树的 Git 元数据目录写入由 Windows 当前用户保护的短期证明。30 分钟内首次合入同一提交时重新检查主线、源码清单、差异、测试计划和工具环境。全部一致才复用这次本机选测。证明缺失、失效或损坏就重测，工作区未提交的测试不生成证明。远端 CI 与发版不读取此证明。

1. `Dev.cmd check` 核对公开仓库 ID、推送地址、主线、工作树、版本及邮箱。检查工作流变更时留意 CLI 授权与 Git 使用的凭据可能不同。用 GitHub 提供的 noreply 地址提交，不改全局身份。
2. `Dev.cmd plan` 预览相对 `origin/main` 的变更和未跟踪文件对应的单测、界面组和原生检查。`scripts/impact.mjs` 合并多模块的选择，去掉重复项。文档检查源码清单与本地链接。未映射文件会列在 `unmapped` 中，执行源码检查及适用的语法检查，界面文件另跑快速检查。请根据实际影响补充规则。
3. 只需本地测试时用 `Dev.cmd test`。准备合入时直接用 `Dev.cmd merge <完整提交SHA>`，脚本在独立副本中选测，复核清单，通过后快进推送并等待 CI。无需预跑相同测试。定位问题时可用 `node tests/run.mjs ui settings` 等单组命令。主线变化时先同步和复核，再检查新的差异。
4. 日常主线和 PR 均由 `impact` 执行选测，`windows` 检查结果。主线推送的产品版本尚无对应的已合入标签时，视为发布候选。此时 `unit`、`regression` 和 `delivery` 在三台 Windows 运行器上各自导出源码。完整回归、原生检查和模拟升级可以由下述候选流程预先执行。主线始终验证本次独立构建。三边都成功且清单摘要一致，才产生可用于发布的完整 CI 证明。日常选测不能用于发布。

界面开发遵循[按需模块指南](render-capacity.md)。选测中的 `renderBenchmark` 表示在隔离副本实测模块交付和独立扩展。对新增界面单独核对首屏变化和更新包余量。新增模块或改动加载链时记录首次打开与重复打开的实测结果。

## 候选全测与主线复核

### 同时启动本机和远端检查

仅在已授权提前合入且有新版本时，用 `Release.cmd verify <历史包目录> --merge-tested=<完整SHA>`。本机独立导出源码，启动全部审查后，由维护者账号把这个提交送到临时分支 `dg-candidate/<完整SHA>`，并从 **main** 手动触发同一个 [Windows CI](../.github/workflows/ci.yml)。该临时分支只传递对象，分支名本身不提供信任，也不会触发签名。普通 `Dev.cmd`、`prepare` 和无提前合入选项的 `verify` 均不会创建临时分支或启动预检。

- [候选检查](../scripts/ci-candidate.mjs)要求固定仓库及维护者 ID、主线工作流首次运行、明确的完整 SHA 和当前 main 的直接单父提交。涉及工作流、证明校验和构建等关键逻辑的变化走主线完整检查。变基后需重新审查，不能沿用旧证明。
- 手动触发的 GitHub 运行记录以 main 原提交为基准。三个 Windows 作业都按候选 SHA 检出并验证 HEAD。完整回归保持单浏览器顺序，交付执行原生测试、构建、安装版与便携版验证、完整模拟升级矩阵及源包复核。最后一个作业须同时记录候选 SHA 和三边一致的清单摘要。预检不接触正式签名密钥，不从候选下载可执行文件。
- 本机合入标记到达后，如果预检仍在进行，等待其结束。确认失败、取消、重跑或等待超时会中止提前合入。核对当前分支和主线基准后仅快进推送。已有合入标记不代替完整本机证明，全部历史迁移、回退、签名读取及源码重建必须结束并通过。
- 主线推送独立核对基准、实际提交、临时引用、工作流、所有者、运行次数、平台和步骤。同一候选只接受 24 小时内的唯一成功记录。无法验证或缺少预检时，主线执行原有全部检查。已确认失败的检查不得通过复用或重试掩盖。
- 命中后，主线三路仍独立导出源码、检查清单和 ZIP，重新构建并验证安装版及便携版。重新计算安装包、便携包、源码、更新分组和模拟版本清单的联合摘要。只有两次构建一致才能采信先前的完整检查。主线重建不一致会失败，须查明原因并重新验证。
- [发布证明](../scripts/ci-evidence.mjs)的入口仍是唯一成功的 main push。若主线复用了候选，则沿着对应运行 ID 和尝试号再校验完整记录。发布时和签名前都要验证。证明规则不接受普通 PR、日常选测或手动触发的记录单独放行。完成本机审查与主线 CI 后，仅清理本次创建且未变的临时引用。失败时保留现场。

### 并行调度与证明

本机仅在独立目录导出源码，同时读取主线和历史版本。全部入口条件通过后才执行候选。提前合入时，在等待完整回归前启动后台进程和历史签名检查。准备快进与等待候选证明并行，完成后重新读取主线、范围、工作区和本机审查状态。推送成功后并行查询新引用和主线 CI。所有读取都要结束，发现失败时不得重发写请求。

Windows CI 保留 `impact` 和 `windows`。新增无凭据的 `route` 只选择启动时间。常规和提前启动的三路共用同一份步骤定义。证明读取器逐项核验九个作业，包括必须跳过的副本。日常模式要求两组三路全部跳过。

| 路径 | 提前启动的三路 | 常规三路 | 汇总要求 |
| --- | --- | --- | --- |
| 候选预检 | 各自从受信主线检查候选资格，再切换到精确 SHA 并完整测试 | 跳过 | 三份清单相等，记录候选、模拟矩阵和交付摘要 |
| 主线有提示且预检有效 | 独立导出、构建、验证和重算实际值 | 跳过 | 将三份清单和重建摘要分别与入口核实的候选证明比较 |
| 主线有提示但无可用证明 | 独立重建 | 主线全测 | 两组全部通过且清单和交付摘要一致 |
| 主线无提示 | 跳过 | 主线全测或按入口核实的证明逐项复核 | 完整校验原有各项步骤 |

提前调度的提示来自同一 SHA 的临时引用。它不授权复用。只有 Windows 入口具备读取预检记录的权限。候选不得嵌套复用。出现已知失败、未知作业、错误平台、未切换到目标提交、复核结果不一致或任何必需步骤缺失时均不得放行。

Windows 准备环境时先查固定 Node 版本的现有二进制。缺失时与检出同时从 Node 官方站点获取 Windows x64 可执行文件。只有与构建脚本固定摘要相同才加入 PATH，否则走固定版本的 setup-node。每台都再次核对执行文件摘要、版本、平台和架构。

发布前，本机独立复核、最新主线、前序版本检查与 CI 读取交叠。最后复查候选及主线状态前要等其他读取完成。一键发布额外比对前后两份前序版本信息、主线运行号和尝试号。最后核对本地标签、工作区、HEAD 及同一次远端查询的主线与目标标签状态。标签独立验证和签名前复读不变。

### 无发布演练

仅在候选等于当前 main 时，可勾选 `baseline` 对照原有顺序调度和 setup-node 准备方式。默认走并行调度。两种都执行同样的全测和附加专项，均不能替代 main push 证明。比较时固定 SHA、历史包和工具版本，分开记录作业排队、环境准备、实际测试与汇总时间。

在 GitHub Actions 的 Windows CI 中选择 main，输入与当前 main 相同的完整 SHA。该模式仅做对照，要求完整回归、模拟矩阵、载荷复算和三个签名前专项。它不能作为候选提前合入证明，不会创建标签、草稿或发行版。更改 CI 工作流时，主线在日常检查之外也跑完整测试，可比较同一提交的两次源码清单、用例和载荷摘要。

### 签名前并行检查

[签名前检查](../scripts/tag-checks.mjs)在同一份交付物上并行启动协议与中断恢复、后台进程、原生安装。三个进程分别使用独立临时目录，不继承签名密钥或工作流输出文件。等待所有子进程结束并检查退出码、通过记录和源码及交付物摘要。任意一项失败都不允许签名。可在单独诊断进程设置 `DEXGRAFT_SERIAL=1` 串行运行全部专项。

保留原先分开的审查、合入和发布命令。**只有同时获得合入及本次正式发布授权时**，才可用 `Release.cmd publish <v版本号> <完整SHA> "--verify-and-merge=<历史包目录>"` 一次衔接。该命令仍先执行完整审查、主线验证和发布前复核，才会推送真实标签。单用 `verify` 或 `merge` 不能发布。已经有完整证明时，直接使用下文原来的发布命令即可。

## 测量与比对

- `node tests/run.mjs full-unit` 与 `node tests/run.mjs ui full` 合起来与 `full` 使用同一份测试计划。单测包括全部测试文件和独立的侧栏入口。浏览器仍使用同一个 CDP 连接和原有有状态顺序。主线和预检均需精确核对五个作业，包括三份独立导出及测试后的清单复核。日常选测仍要求三个完整作业全部跳过。旧的四作业记录不能替代新证明。
- 同一静态画面中合并相邻只读查询，保留各字段断言。只在同一组静态变体中复用已验证的资源，控件、模块映射和权限仍逐次挂载。启用 `DEXGRAFT_BROWSER_METRICS=1` 时，`snapshotFields` 与 `snapshotCalls` 分别统计合并读取的字段和请求数。与基线逐项核对 22 个浏览器分段的记录和顺序。
- 本地在固定仓库地址上并行核对仓库身份和拉取主线，再回读远端引用。等待已发现的候选时只轮询本次运行，完成后重新核验全部证明。已有 `GH_TOKEN` 的进程可复用只读 Actions 连接，不缓存响应。其余环境继续使用 GitHub CLI，无需手工提供令牌。发布前再次核对本机审查、主线、候选尝试号和标签不存在。
- 安装版与便携版的协议探针和恢复用例分别使用独立目录，每轮两边完成后才进入下一轮。设置 `DEXGRAFT_SERIAL=1` 可串行复测。发布记录包含逐件附件的大小、耗时和异常状态回读。写入结果不明时，只接受本次草稿中与全部已发送附件完全一致的记录。若无法确认，停止并保留现场，禁止盲目重传或删除已有资产。

## 历史版本策略

运行 `node scripts/review-policy.mjs` 查看当前候选的实际计划。版本历史来自 [固定摘要清单](../scripts/review-history.json)。`Release.cmd prepare` 还会从 GitHub 读取最新三个正式版，显示 priority 和未登记的 missingPriority。候选版本递增并补齐上一个正式版后再进行完整审查。提前合入和推送标签前均会再次核对。

- **正式版**　按版本号取目标之前最近三个正式版。草稿和预发布不占名额。每个不同的 native 号另取最新正式版，重复版本只计算一次。选中版本按实际能力验证在线升级、回退和原生安装。仅在线版本不会自动取得原生原位安装资格。
- **必须保留的场景**　保留 R1 恢复、预览版拒绝覆盖、Beta 的隐私与缓存边界、可可偏好降级保护、跨币种保护、混合原生程序和适配器、V1 完整包回退、V2 分包读取、签名篡改、进程中断和离线恢复。安装版、便携版分别验证。边界夹具独立于每代的代表名额。
- **签名与原包**　历次归档与可信摘要继续保留。required 是本轮必须提供的 ZIP。所有版本的旧验证器均须执行。只有原生版本号和验证模块 SHA-256 同时一致时，才能共用已从可信包取出并再次校验的验证模块。缺少必需包或任何一种验证器均会阻止审查通过。
- **模拟旧版**　候选 CI 使用当前代码构造模拟版本，按稳定与预发布渠道、回退行为和原生兼容性覆盖各类的首尾样本及最近三个正式版。证明还绑定版本清单。真实旧版读取器由本机真实原包审查覆盖，不能用模拟结果替代。
- **更早版本**　允许用户先备份偏好，再卸载旧版并安装最新版。已有升级和回退代码继续保留。重装不保证恢复旧版缓存，遇到签名失败或正在恢复时不能以重装绕开校验。

需要逐个历史原包排查时仅为该次进程设置 `DEXGRAFT_HISTORY=all`。对照 P1 时使用 `DEXGRAFT_P1=1`，还原全部历史迁移与旧日常选测范围，保留 P1 的动态调度和并行实验。对照后清除变量。默认不需要设置环境变量。

## 发布审查

默认流程按以下顺序缩短等待时间。

1. 先定稿版本信息、历史清单、README、隐私说明和发布说明。提前合入时先检查上个正式版、版本递增和原生兼容边界。完整审查在启动长任务之前核对每份入选在线原包的程序基础指纹。不要把适配器文件树摘要填入 baseHash。
2. 常规审查在 12 个及以上逻辑处理器上用四组原生实验，根据现代版、早期版和 R1 的相对耗时分配连续区间。6 至 11 个逻辑处理器使用三组，更少时顺序执行。全历史对照仍沿用原分组。可用 `node scripts/review-policy.mjs --four-lanes` 查看四组，或仅在诊断进程中设置 `DEXGRAFT_NATIVE_LANES=3` 对照三组。R1 与预览版、需要配对的原生版本分别保持同组。分界版本重复验证，任一版本缺少通过记录就拒绝签发证明。在线升级分别在安装版和便携版目录并行，单个目录内的升级和回退保持顺序。提前合入后同时跟踪 CI，独立实验仍须全部结束。
3. 发布候选的 delivery 作业在无签名密钥的环境执行完整的分组模拟升级矩阵。标签独立构建，核对同一次可信主线作业及其结果、源码、安装包、便携包、源码包、清单和更新资源。只排除两份临时测试签名及包含它们的校验和文件。缺证据或摘要不同则在标签端重跑。始终在待签包执行协议、故障恢复、原生安装、进程与交付检查，再由独立步骤正式签名。
4. 发布公开后先告知可下载。验收先验证正式签名和全部附件，再依次完成上一稳定版的两种真实联网升级，其他历史版本最多两路并行。分别报告公开、验收与真实客户端状态。

性能对照可仅在测试进程设置 `DEXGRAFT_BASELINE=1`，恢复更早的固定浏览器批次及完整历史矩阵、单原生实验及逐项在线检查。两轮都保留新预检与所有断言。用同一 SHA、历史包和机器，分别记录进程时间、源码与三份交付文件摘要，核对各版本和形态。对照完成即清除该变量。`--serial` 用于彻底串行诊断，耗时不代表旧默认流程。

- `Release.cmd prepare` 只整理相对上个正式版本的提交、文件、版本和中英文说明草稿。手动审核产品、适配器、原生兼容边界与对外文案。该命令不变更版本。完整发布条件见[在线更新指南](online-release.md)。
- 将历史 ZIP 原包放在同一目录，按 scripts/review-history.json 固定摘要识别。新增原生迁移支持时同步原生识别和恢复、测试夹具及独立信任断言。纯在线前序版本按[在线更新指南](online-release.md)单独固定和验证。模块路径取该包的 adapter 字段。缺少计划内原包、摘要错误、测试未通过都不能签发审查记录。原有 review.ps1 参数仍可用于局部诊断。
- 在干净的提交上执行 `Release.cmd verify <历史包目录>`。脚本只在工作目录生成独立导出、日志、timings.json、artifacts 和 verified.json。完整单测和浏览器独立运行，浏览器保留原顺序。构建完成后历史迁移实验与其他专项并行。双次构建、源码 ZIP 解压重建及逐字节核对均保留。若要对照，在同一提交上另跑一次并附加 `--serial`，比较 source、files、steps、history、断言和耗时。
- 仅在维护者允许普通合入先行时，可为 verify 追加 `--merge-tested=<完整提交SHA>`。普通合入所需的回归、原生、交付和清单复核全部通过后才快进 main。符合条件时，候选全测已与本机审查并行启动。主线更新后若后续实验失败，保留现场，修复后重新验证。仅合入不代表允许发布。未指定此参数时 verify 完全不推送。
- 仅在维护者明确授权本次发布后，使用 `Release.cmd publish <v版本号> <完整提交SHA> <审查目录>`。本机拒绝不完整的证明、已存在的标签、非主线或未覆盖上一正式版的候选。推送新标签即触发签名，不能当成演练。不可将正式密钥传给本机命令。
- 标签独立检出并核对版本和主线祖先，只复用同仓库、同 SHA、同清单、24 小时内唯一成功的主线 push 证明，必要时一并核对其引用的预检。运行尝试、平台、步骤和摘要均须匹配，两次查询状态一致。证据不足时标签工作流重新执行完整测试和原生语言验证。始终独立验证离线签名、正式环境输入、交付、更新、进程、原生安装、签名及草稿，不执行 CI 下载的代码或产物。
- 发布成功后，在对应可信标签上执行 `Release.cmd audit <历史包目录>`。核对公开附件、签名和源码。上一稳定版使用真实网络，其他入选前序版本复用已核验附件。按原生兼容版本和适配器版本分别验证增量包、组件和完整包的升级与回退。原生交接需要双进程测试及新版确认，见[交接与恢复](online-release.md#原生后台交接)。增量包的实际页面挂载另由隔离浏览器覆盖。真实客户端冷启动另行验收。
- 验收完成并确认没有活动进程或下游依赖后，`Dev.cmd cleanup <审查目录>` 核验独立归档与清单，清除已登记的成功审查临时副本。保留报告、归档、历史包及不确定现场。失败时只在查明原因并核实恢复材料后人工处理。

## English summary

The default review covers the three most recent stable predecessors, the newest stable release per native version and dedicated security and recovery fixtures. All historical signature readers remain checked. Earlier installations may require a clean reinstall after backing up preferences. Set DEXGRAFT_HISTORY=all for an exhaustive historical diagnostic.

Daily checks use two dynamic browser slots. A clean local test can supply one Windows user-protected receipt for the same checkout, commit, base, export, plan and environment within 30 minutes. CI still runs independently. Release review validates the program fingerprints before starting isolated native partitions. The candidate delivery job runs the entire synthetic matrix. Tags independently rebuild and require exact payload and source evidence before reusing predecessor checks. All signing, recovery and public verification gates remain mandatory.

Use Dev.cmd plan to preview daily checks. Dev.cmd merge runs the selected checks before pushing, so a separate Dev.cmd test is optional. Daily CI uses the same selection. Main pushes for a new product version require all three Windows lanes and matching inventories. Release.cmd prepare and verify do not publish. Only an explicitly authorized maintainer may opt into early main integration or push a new release tag. Preserve all historical fixtures, signed update checks and independent source rebuilds. Use the audit command on the trusted released commit. Never supply a production signing key locally.

With explicit early merge authorization, a main-based dispatch may run full checks for the exact direct child while local review runs. Only the owner can request this preflight. The temporary branch carries the object. Main verifies the dispatch, exports the source on each Windows runner, rebuilds delivery and checks all payloads before reuse. Missing proof runs the original full checks on main. Failed attempts block the handoff. Dispatching the current main SHA on main rehearses the unsigned path only. The three final pre-signing checks run in isolated processes and must all pass. Only the explicit publish command may push a tag.
