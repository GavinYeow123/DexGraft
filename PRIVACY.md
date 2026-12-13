# DexGraft 隐私与数据处理说明

[English · Privacy and local data](#privacy-and-local-data)

更新于 2026 年 12 月 13 日。适用于 Windows x64 v1.0.0-beta.1 公开测试版，内部协议和安装路径仍与 Codex Powertools 0.15.0 基线兼容。本页所说的首次选择与缓存期限适用于此测试版，仍在使用 R1 的用户仍按旧版行为运行。DexGraft 是独立第三方工具，本说明只涵盖其自身代码。Codex 客户端、官方 CLI、网络代理和操作系统各自的数据处理不在本说明范围内。

**使用前请留意三件事。** 增强启动会开放本机调试端口。用量统计会读取可能含有对话正文的本机日志，跨会话统计可能混合不同账号。首次打开增强面板时，请先选择允许的统计范围。可随时在「设置 → 隐私与数据」调整。

## 增强启动与页面访问

启动器检查本机应用包、相关进程的路径和启动参数、监听端口及启动入口。增强启动在本机 `127.0.0.1` 上选择随机端口，通过 Chrome DevTools Protocol（CDP）取得页面列表，核对进程和目标页面，再在 Codex 主页面的隔离脚本环境中运行本地组件。组件读取页面结构、可见输入框及侧栏的会话标识、路由等，并向页面添加统计和设置界面。

已连接的客户端退出后，安装版和便携版可在本机做一次只读检测。确认新版客户端按更新流程以普通模式重新打开时，会短暂提示恢复方式。维护诊断仅报告是否检测到此类重启，不记录更新参数值。恢复须由用户主动发起，程序不会关闭已有任务或自动接管新进程。

**仅在可信设备上使用增强启动。** 能接入该端口的其他本机程序可能读取或控制页面。隔离脚本环境仍与宿主共享页面，屏幕和页面上的统计也可能被看到。关闭统计、移除组件或进入安全模式均不能保证已开启的端口关闭。请完全退出客户端及托盘实例，再从「普通启动」或官方入口启动。

## 首次使用和权限

- 增强启动后，选择侧栏 DexGraft 或输入框旁的设置入口。可在首次引导和「隐私与数据」切换简体中文与 English。仅切换语言不会启动日志读取或保存授权。选择「确认并开始」或「保存选择」后，界面采用已保存的语言。安装和维护窗口读取现有语言，Ctrl+L 仅临时切换当前窗口。关闭引导不会同意读取日志。确认前，本地组件已连接页面并能识别页面结构和会话标识。程序还会读取自身偏好及已有的本地价格文件、维护运行状态，但不会启动会话日志统计、跨会话概览或自动获取价格。
- 确认后，若「启用统计」已开启，可读取当前会话日志。默认不允许上下文构成分析、跨会话读取、联网获取价格或保留磁盘概览快照。它们与普通显示开关分别管理。旧偏好中开启的功能仍需相应隐私许可。导入和重置普通偏好不能扩大这些许可。
- 隐私选择仅存于本副本。保存以界面确认结果为准。适配器在运行时轮询复核已保存的选择，发现文件丢失、损坏或被外部替换为其他选择时暂停相关读取。读取授权时检查文件身份和目录路径，拒绝重定向目录。在会话定位完成、长日志增量刷新和持久快照发布前等位置补做复核。诊断还会在分块读取及输出前检查。运行中的撤销依赖轮询和任务取消，无法保证在外部修改的瞬间中止已开始的系统调用。保存失败时请检查提示，必要时完全退出。不要手动编辑文件或通过同步软件在多个设备间覆盖。
- 以上控制的是 DexGraft 对日志、概览缓存和价格更新的访问。它们不会撤销已经启动的客户端调试连接。手动额度刷新、软件更新及官方客户端自身的联网行为另行管理。

## 会话、上下文与用量

会话根目录取自 `CODEX_HOME`，未设置时使用当前用户的 `%USERPROFILE%\.codex`。以下功能读取本地 Codex 已有的 JSONL 日志。统计代码以只读方式打开这些日志。

| 何时读取 | 数据范围和用途 |
| --- | --- |
| 增强统计开启并识别到本地会话 | 从 `sessions` 中匹配会话标识，分块读取日志，处理会话、轮次、响应、调用与父子关系标识，模型、推理档位、时间与耗时，Token、缓存、上下文容量、压缩及额度事件等。工作目录可在内存中用于当前目录与其他目录的分类。 |
| 允许「分析上下文构成」并开启上下文圆环及 Token 用量 | 分析默认关闭。程序会在内存中检查消息、指令、工具定义及工具结果的部分前缀、类型、字符和长度，估算各类上下文占用。原始行和未读完的行片段可能包含正文。该计算向统计界面提供分类和估算值，正常生成的概览缓存不保存对话正文。 |
| 允许跨会话读取并展开子智能体详情或启用侧栏悬停 | 可按关联标识读取子会话，显示经过筛选的子智能体名称、状态和用量。侧栏模型悬停默认关闭，开启后可读取所指会话的模型与档位等元数据。 |
| 查看本机概览、含子智能体的当前会话概览或明细 | 「允许跨会话读取」关闭时只汇总当前会话，独立子会话不计入。允许跨会话后，程序可能遍历 `sessions` 和 `archived_sessions`，核查父子关系，汇总并缓存响应记录。时间区间和显示筛选不限制目录遍历范围。授权后若计入子智能体，即使选择当前会话，也可能读取其他会话。 |
| 打开额度页 | 「额度窗口」默认关闭。启用后可查看日志中的额度类型、套餐、使用比例、窗口时长和重置时间。若允许跨会话读取并同时启用用量统计和本机同周期记录，程序可扫描上述两个目录。额度历史扫描结果缓存在内存中。手动联网刷新另见下表。 |

即使关闭构成分析，读取 Token 等事件仍会在内存中经过可能含正文的原始日志行。关闭构成分析仅停止按正文前缀和长度估算占比。仅当前会话模式仍需在本机目录中定位匹配的日志文件。开发诊断命令 data 需要显式指定会话标识，并要求允许跨会话读取、启用统计且未在安全模式。

多个账号共用同一个 Codex 数据目录时，统计无法可靠隔离账号，也无法据此确认订阅扣减。日志可能缺失，读取也有资源限制。不要将统计视为账单或完整活动记录。各显示开关控制不同功能，关闭单一指标后，其他已启用功能仍可能读取同一日志。

## 何时联网

在本版本的 DexGraft 代码中，未发现向项目维护者自动上报对话、用量、使用行为或崩溃报告的服务。文件名 `telemetry.mjs` 对应本地日志解析。以下功能会或可能产生网络请求。

| 功能 | 触发条件与传输内容 |
| --- | --- |
| 单价与汇率 | 默认关闭。确认允许联网且「显示」中的联网更新已开启后，打开用量概览时，按缓存状态或手动刷新，通过 HTTPS 获取 [OpenAI 价格表](https://developers.openai.com/api/docs/pricing.md)。人民币模式还会获取 [欧洲央行汇率](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml)。成功缓存后通常 24 小时内不自动重复获取。固定请求地址不附加本机会话、模型选择或用量。可在「设置 → 显示」关闭「联网更新价格与汇率」。 |
| 手动刷新额度 | 点击「刷新额度」后，启动经核对的本机官方 Codex CLI，传入客户端名称及版本并请求默认账号的额度。CLI 可使用现有配置、登录状态及网络访问账号服务。DexGraft 没有向这次查询附加会话正文或线程标识。默认账号可能与当前会话不同。程序请求该 CLI 关闭分析和启动更新检查，不能保证第三方进程的全部行为。 |
| 软件更新 | 本版未绑定发布仓库和公钥，检查更新不会请求 GitHub。绑定后的构建可访问 GitHub Releases API、发布资产及其下载域名，请求中可见仓库、所选发布接口或版本及文件名。自动检查默认开启，自动下载和安装默认关闭。可在「关于与更新」中单独设置。 |

网络服务可看到来源 IP、请求时间和请求头等连接信息。价格和软件更新使用系统下载工具，并可使用环境变量或 Windows 系统代理。价格及更新的代理查询和下载进程只接收必要的系统、临时目录、证书或选定代理配置等指定环境变量。代理可能处理认证信息。此范围不适用于所有辅助程序或官方 CLI。关闭价格更新不影响手动额度查询或软件更新设置。

## 本机保存的数据

安装版根目录为 `%LOCALAPPDATA%\CodexPowertools`，便携版为解压目录。源码运行时使用源码目录下的 `.runtime`。以下文件依功能和操作而存在。程序未对这些本地记录另行加密，请保护目录访问权限，避免把运行目录同步或公开。

| 位置 | 内容 |
| --- | --- |
| `.runtime/privacy.json` | 本副本的隐私授权、概览缓存期限和界面语言。不随普通偏好导入、导出、迁移或保留偏好卸载。 |
| `.runtime` 内的偏好 JSON | 统计开关、显示和提醒选项、价格与额度选项、概览时段及子智能体选择等。部分文件包含上一版偏好和校验摘要。 |
| `.runtime/overview-cache.json` | 选择持久化后才写入。包含每次响应的时间、模型、推理档位、各类 Token 计数和完整性标记，及以 SHA-256 摘要表示的会话关联、父子关系和文件状态。掌握原会话标识的人可能重新关联这些数据，时间和用量也能反映工作规律。 |
| `.runtime/price-book.json`、`.runtime/price-fx.json` | 价格、汇率和获取时间等。 |
| `.runtime/status.json`、运行锁及模式标记 | 最近运行状态、时间、版本、进程号、连接及挂载情况、统计功能使用标记、切换次数、价格来源或错误代码等。 |
| 根目录版本与更新文件、版本目录 | `powertools.json`、`current.json`、`updates.json` 等保存产品和版本标识、摘要、更新选项、检查时间、发布说明或失败状态。更新可产生暂存文件和历史版本。 |
| `backups/links`、Windows 快捷方式与卸载登记 | 管理启动入口时可保存桌面、开始菜单和启动目录的绝对路径、快捷方式文件名、原链接二进制副本、摘要及操作记录。路径可能含 Windows 用户名。安装版还在当前用户注册表中登记安装位置、版本和卸载命令。 |

选择导入旧版时，只读取指定的普通偏好并校验、重建，不复制旧版概览、价格、汇率缓存或隐私选择。旧版目录导入会保留来源。请只从可信目录导入。

安装版与原版 R1 的完整切换会在原安装位置换入另一版本，保留校验后的普通偏好、受管理的快捷方式和备份，清空缓存、更新偏好和隐私授权。若中断或清理失败，原文件可能仍留在同级恢复目录中，请保护其中的数据。回到 R1 后默认进入安全模式。R1 不具备上述隐私控制，解除安全模式可能重新允许跨会话读取和联网更新价格。

本批原生文件版本 0.15.0.7 的完整安装器会在同级写入 `-switch-v2.*` 切换记录和暂存目录。记录包含切换方向、随机标识、安装进程号、安装位置摘要、相对文件名、文件标识与 SHA-256，用于核实两侧和继续清理，不含会话正文、偏好原文或授权原文。旧目录和备份本身仍可能包含这些本地设置与快捷方式。完成后清除相应记录和已核实的旧目录。只有准备记录时，核验通过后原安装保持不变，无法确认归属的暂存项会留在本地，可能包含重建的普通偏好和入口备份。请妥善保护。若中断，请保护两侧、锁和记录，完全退出客户端、托盘和维护窗口，再用同一完整安装器选择「核验并继续」。冲突时保留文件，不要上传这些本地记录。

整页重新加载后，如原连接、进程归属、页面目标及主框架均通过复核，组件可在新文档中重新挂载。程序会重读偏好与授权，不采纳外部新增的权限。关闭客户端不会因此被重新启动。

同一轮前台读取可以复用已打开的只读授权文件句柄。每个复核点仍比较路径和文件身份并重读实际内容，不缓存一次许可供后续轮次使用。撤销时会取消相关工作，正在执行的系统调用和已送出的界面请求仍可能完成。

## 复制、导出与反馈

- 复制会话摘要或维护中心的「复制诊断」会写入系统剪贴板。维护诊断按固定字段生成，包含版本、功能状态、入口数量和错误代码等。开发命令输出可能包含更多系统或统计信息。
- 导出的统计 JSON / CSV 可包含时区、日期、筛选条件、模型与档位、Token 数、速度、费用估算和子智能体分项等。英文导出预览附字段对照。JSON 和 CSV 的字段名及机器可读值沿用旧格式。导出偏好会在页面上显示可复制的 JSON。下载位置、剪贴板历史和云同步受所在系统及客户端设置影响。
- 反馈前请先检查和遮盖个人信息。不要直接上传会话日志、整个安装目录、快捷方式备份、登录配置、令牌或含私人内容的截图。公开 Issue 中的内容可能被其他人看到。

## 停止读取与清理

1. 在「设置 → 功能」关闭「启用统计」以暂停统计读取。只想查看当前会话时，在「设置 → 隐私与数据」关闭「允许跨会话读取」并保存。要停止增强连接，请使用安全模式并完全退出客户端和托盘实例。
2. 「隐私与数据 → 清除概览缓存」清除本副本的概览内存快照及对应文件，不会删除会话、价格、汇率、设置或导出。首次确认仅内存模式或切回仅内存并保存时，也会尝试清除旧概览文件。权限不足时会提示清理失败，请核对文件。仅内存指概览快照，其他偏好、状态和价格文件仍可能写入。
3. 允许跨会话后可选 1 天、7 天或 30 天保留期。按整份快照首次写入的时间计算，每天为 24 小时，增量刷新不续期。到期在适配器运行时或下次加载时清理，关闭程序期间没有后台清理服务。新写入的限期快照保存首次写入时间及检验摘要，启动时在授权范围内核对固定长度文件头。到期依据首次写入和修改时间中较早者，单独改新修改时间不能延长保留期限。没有时间头的旧快照沿用修改时间，实际改写时保留旧起点。缓存期限不限制源日志的日期范围，允许读取时重新打开概览可重建。
4. 卸载安装版时，选择保留偏好会清除缓存并留下偏好，选择不保留会一并清理插件设置。便携版先在维护中心还原入口，再在完全退出后移除解压目录。遇到文件占用、未知文件或入口冲突时，清理可能中止，请检查结果。
5. 卸载不会删除 Codex 原始会话、其他版本或副本、手动导出文件、剪贴板历史及用户另存的备份。临时清理程序或失败时的残留目录也可能需要另行核查。

## Privacy and local data

Windows x64 · v1.0.0-beta.1 public test build · 13 December 2026

DexGraft is an independent add-on. This notice covers its own behavior. The desktop client, official CLI, proxy and operating system have their own data practices.

### Before you start

Enhanced startup opens a random local debugging port on `127.0.0.1`. Other local programs may read or control the page. Use it only on trusted devices. Turning off statistics, removing the widget or enabling safe mode may leave that port open. Quit the client and tray process completely, then use the official shortcut or **Start normally**.

DexGraft checks the local app package, processes, port and page identity. Its isolated script shares the page with the host. Before consent it can see page structure, the visible composer, session identifiers and routes. It reads its own preferences, local price files and operating state. It does not start session log analysis, cross-session totals or automatic price retrieval before confirmation.

When a connected desktop exits, installed and portable copies can perform one local read-only check. If a new build has reopened in ordinary mode after an update, a brief notice explains recovery. Maintenance reports a yes/no flag for this condition and excludes the update argument value. Recovery requires a user action. DexGraft leaves existing tasks and the new process alone.

### Control access

Open DexGraft in the sidebar or by the composer. Selecting a language or dismissing the guide gives no consent. Confirming allows current-session statistics when **Enable statistics** is on. The language takes effect across the interface after saving. **Ctrl+L** in a native window changes only that window.

Under **Settings → Privacy & data**, choose context composition, cross-session access, online prices and disk retention separately. All are off by default. Importing or resetting preferences cannot grant access. Permissions are local to this copy. The adapter checks the file while running and pauses affected reads if it detects missing, corrupt or changed choices. Revocation uses polling and cancellation. A system call already in progress may finish before the change is observed.

The session root is `CODEX_HOME` or the current user's `.codex` directory. Matching and reading local JSONL logs may process raw text in memory. Statistics can use session, turn, response, tool and parent identifiers, model and effort, dates, durations, token counts, compactions, quota and working directory. Optional composition estimates inspect prefixes, types and lengths of instructions, messages and tool data. The overview cache excludes conversation text.

Cross-session access allows scans of `sessions` and `archived_sessions` for device totals, subagents, quota history and sidebar details. Time filters do not restrict directory traversal. Even a current-session view may scan other logs when subagents are included. Multiple accounts can share a data directory. Figures may be incomplete and cannot establish actual subscription charges. Developer data diagnostics require a specific session ID, cross-session permission, enabled statistics and safe mode off.

### Connections and files

Online price updates can contact [OpenAI](https://developers.openai.com/api/docs/pricing.md) and, for CNY, the [European Central Bank](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml). These requests omit session content, identifiers and usage. Successful data is normally reused for 24 hours. Manual quota refresh is separate and uses the verified official CLI and its default account, which can differ from the current session. Software updates are also separate. This build has no production repository or key. A configured build could contact GitHub and asset hosts. Automatic checks default to on, automatic download and installation to off. Services can see connection metadata. Downloads may use system or environment proxies.

The installed root is `%LOCALAPPDATA%\CodexPowertools`. Portable data stays under the extracted folder. Files are not separately encrypted. The `.runtime` directory can contain preferences and prior values, `privacy.json`, status and mode files, locks, prices, exchange rates and `overview-cache.json`. Disk snapshots include timestamps, models, effort, usage, coverage and hashed file or session relationships. Prior knowledge can make some records identifiable. Version state, update metadata, staged packages, shortcut paths and backups, and per-user uninstall registration may also remain on the device.

### Clear, export or remove

**Clear overview cache** removes the current copy's memory snapshot and associated disk cache. It leaves chats, settings, prices and exports intact. Memory only is the default. Optional retention is 1, 7 or 30 periods of 24 hours from the first snapshot write. Incremental updates do not extend the deadline. Cleanup runs while active or on the next load. The app runs no cleanup service while closed. New dated snapshots include the first write time and a checksum. With permission, startup checks a short header. The earlier of that time and the file modification time sets the deadline. Old snapshots without this field use their modification time and retain that starting point when rewritten. Authorized scans can rebuild a snapshot.

A legacy import rebuilds only general preferences and leaves the source folder intact. Switching installations between this build and the original R1 keeps validated preferences, managed shortcuts and their backups. It resets privacy choices, caches and software update preferences. Interrupted cleanup can leave data in a recovery folder. R1 starts in safe mode after downgrade. Leaving it can allow cross-session reads and online pricing under older rules.

The 0.15.0.7 full installer writes adjacent staging folders and `-switch-v2.*` records. They identify the direction, transaction, process, installation path digest, relative names, file identities and hashes. They exclude raw preferences, consent contents and chat text. Old folders and link backups can still hold personal information. Verified retired data and records are removed on completion. If preparation alone was interrupted, the original installation stays intact. Unverified staging files can remain and may include rebuilt preferences and shortcut backups. If interrupted, preserve both copies, locks and records. Fully quit the app, tray and Maintenance and choose **Verify and resume** in the same full installer. Do not share these local records.

After a page reload the component may remount in a new document only after rechecking the same connection, process owner, target and main frame. It rereads preferences and permissions and rejects new grants from external edits. Closing the app does not start it again.

Within a foreground poll, checks can reuse a read-only handle. Each check still reads the bytes and verifies the path and file identity. Authorization is never extended across polls. Cancellation cannot recall system calls or UI requests already dispatched.

Copied summaries and diagnostics enter the system clipboard. JSON and CSV exports may include dates, filters, models, effort, costs, speed, usage and subagent totals. They retain the original Chinese schema. Check clipboard history, cloud sync and exported files. Redact personal details before sharing feedback. Never upload raw session logs, private configuration, credentials or the installation folder.

Use **Features** to pause statistics. Uninstall can keep general preferences or remove add-on data. Restore shortcuts before removing a portable folder. Check for warnings about locked files, changed links or incomplete cleanup. Uninstall does not remove original sessions, other copies, manual exports, clipboard history or separate backups.
