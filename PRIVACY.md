# DexGraft 隐私与数据处理说明

[English · Privacy and local data](#privacy-and-local-data)

更新于 2026 年 12 月 29 日。本文适用于 Windows x64 版 DexGraft v1.16.0。beta.2 及更早版本未接入 GitHub 在线更新。DexGraft 是独立第三方工具，本说明只涵盖其自身代码。Codex 客户端、官方 CLI、网络代理和操作系统各自的数据处理不在本说明范围内。

在已获准读取的对话范围内，DexGraft 可按对话 ID 只读查询本地 state_5.sqlite 的 rollout_path，定位当前日志分段。路径仅用于与本地日志目录中的候选文件核对，不上传、不写入统计缓存。

**新安装首次增强启动后，统计直接生效。** 增强启动会开放本机调试端口。统计会读取可能包含对话正文的本机日志，跨会话统计可能混合不同账号。概览与复盘缓存默认在本机保留 7 天，查看概览时可按需联网更新单价与汇率。可在「设置 → 功能」暂停统计，在「设置 → 隐私与数据」调整读取范围、缓存和联网选项。

## 增强启动与页面访问

启动器检查本机应用包、相关进程的路径和启动参数、监听端口及启动入口。增强启动在本机 `127.0.0.1` 上选择随机端口，通过 Chrome DevTools Protocol（CDP）取得页面列表，核对进程和目标页面，再在 Codex 主页面的隔离脚本环境中运行本地组件。组件读取页面结构、可见输入框及侧栏的会话标识、路由等，并向页面添加统计和设置界面。

额度趋势图、周额度复盘和请求分析的代码随本地安装包或签名更新提供。打开相应视图时，DexGraft 通过已有的本机连接把代码送入隔离环境。加载界面无需联网下载脚本，也不会授予额外的数据访问权限。

首次连接时，若有多个符合条件的 Codex 窗口，程序会核对各自的可见性和焦点。只有唯一符合条件的窗口才会加载组件。无法区分时会重试，核对过程中不会切换焦点或读取会话。刷新页面时仍要核验原连接。

已连接的客户端退出后，安装版和便携版会在断开后的 30 秒内短暂复查。只有新版客户端携带更新标记、沿用同一个本机调试端口，且通过应用包、进程归属、Windows 用户与会话、启动时间、监听地址和页面校验时，才尝试自动重连。重连时重新核对隐私设置。恢复过程中，程序不会主动启动或关闭客户端。若检测到更新后以普通模式重启，会短暂提示手动恢复方式。维护诊断不记录更新参数值。

**仅在可信设备上使用增强启动。** 能接入该端口的其他本机程序可能读取或控制页面。隔离脚本环境仍与宿主共享页面，屏幕和页面上的统计也可能被看到。关闭统计、移除组件或进入安全模式均不能保证已开启的端口关闭。请完全退出客户端及托盘实例，再从「普通启动」或官方入口启动。

会话搭档可可默认开启，可在「设置 → 个性化」关闭或减少动画。总开关和可可开启、七项统计及侧栏读取均停用时，她只在本地待机和互动，不启动日志读取、联网请求或文字测速。她在空白新建及进行中的 Codex 主对话输入框右上沿显示，空白阶段仅展示本地待机动作且不读取日志；有消息后复用已获准读取的当前主会话状态，检查输入框和等待控件的位置与可见性。动画只接收临时编号和动作状态，不保存正文、不联网、不发声，不批准或回复。ChatGPT、侧聊、子智能体及未核实页面中隐藏。

页面内快捷键默认关闭。启用后，从已识别的 Codex 主对话输入框打开面板时，组件会在当前页面临时记录焦点和选区，并检查草稿是否变化。普通文本框仅在面板打开期间暂存原值以便比对，富文本输入框则监听编辑变动。恢复选区不会重写或发送草稿，这些信息不写入偏好、缓存或导出文件。

## 首次使用和权限

- 新安装首次增强启动通过校验后，DexGraft 自动创建本副本的隐私设置，无需逐项确认。统计、上下文构成分析、跨会话读取、联网更新单价与汇率、侧栏上下文摘要、上下文及额度提醒默认开启。页面内快捷键、预算提醒和长轮次结束提醒默认关闭。已有偏好继续生效。导入或重置普通偏好不会改变隐私设置。
- 从侧栏 DexGraft 或输入框旁进入设置，可在「功能」「显示」「提醒」中逐项关闭功能。在「隐私与数据」调整选项后点击「保存选择」。系统语言为中文时，初始界面为简体中文，其他语言使用英文。也可在「显示」直接切换界面语言。该操作沿用已保存的读取权限、联网选项与缓存期限，不会一并提交隐私草稿。安装和维护窗口的 Ctrl+L 只临时切换当前窗口。
- 程序在运行中复核文件路径、身份和内容。隐私设置丢失、损坏或被外部改成其他值时，会暂停相关读取。初始化标记仍在时，重启也不会自动补回丢失的设置。文件缺失时可在「隐私与数据」重新保存选择。文件无效或无法安全读写时，请检查文件和权限并重启。不要手动编辑设置文件或在设备间同步覆盖。
- 以上控制的是 DexGraft 对日志、概览缓存和价格更新的访问。它们不会撤销已经启动的客户端调试连接。手动额度刷新、软件更新及官方客户端自身的联网行为另行管理。

「趣味思考」默认开启，可以在「设置 → 个性化」中关闭。开启时仅在本机识别当前会话的原生思考标签，不发送模型请求。独立偏好文件 `.runtime/thinking-options.json` 可包含自定义短语，导出普通偏好时也会包含这些短语。当前展示的短语会出现在客户端页面中，请勿填入敏感内容。

点击「设置 → 对话」或读取按钮会通过校验过的本机 Codex CLI 查询配置。仅搜索定位不会调用 CLI。配置层可能包含私密信息，界面仅接收支持的选项值和状态，包括用户值和本机解析值。场景快填只改草稿。当前会话容量取自统计与上下文圆环开启后收到的上报。点击「保存到 Codex」会按读取时的版本更新用户级 `config.toml`，仅修改有变动的选项，包括 `model_context_window` 和 `agents.max_concurrent_threads_per_session`（已用旧名时保留 `agents.max_threads`）。仅当当前 CLI 在配置中提供 `model_auto_compact_token_limit` 时才显示和读写自动压缩阈值。配置版本或支持范围有变需重新读取。写入后回读核验，并提示本机解析值是否受其他配置覆盖。修改影响使用同一配置的 Codex 实例。清空某项再保存可移除该项覆盖。导入、重置普通偏好或卸载 DexGraft 均不会恢复这些值。

## 会话、上下文与用量

**请求分析范围与跳转**　相邻响应只在同一主会话或同一子智能体内部比较，轮次按模型和档位分别建立参照。时间轴仅显示能与匹配响应关联的事件，不推算单次模型耗时。压缩标记需要开启压缩统计并有已确认安装记录。本机模式可将最多 64 个可见侧栏候选的本地标识发送给本机主控匹配，结果只返回临时序号。跳转前重新核对原生入口和用户操作，不读取标题、不拼接链接、不记录跳转历史。

从周额度复盘打开的请求分析限定在已核实的账号、用户和所选周期内，每层主子关系均须通过核对。空白主页首次查询及刷新时会在扫描前后复验官方 CLI 默认账号，翻页沿用该次核实的快照。当前对话或授权失效时清空结果。周期内的调用不代表官方逐条扣减。

**请求分析**　开启统计、「Token 与缓存」和「用量概览与明细」后，当前会话在内存中保留日志提供的返回模型和后端配置指纹。组件在绑定本地主对话期间筛选桌面的 `model/rerouted` 通知，最多暂存 12 条，使用轮次标识、收取时间和模型名。切换会话、重新绑定、重载、关闭相关统计或清除缓存后丢弃。通知来自共享页面，不能认证后端身份。没有通知也不能排除改道。

从概览的日期或时段选择「查看请求」、打开「请求分析」页签或点击刷新，可查看授权扫描范围内的响应用量。选择「本机对话」需允许跨会话读取。没有当前对话时，打开页签会在有此权限时直接查看本机对话。该扫描使用下述日志目录，不读写概览缓存。记录页面不拦截网络请求，不保存提示词、回复或凭据，不单独联网获取价格。离开页签会清空列表。本机模式沿用概览的分区和项目读取边界。主控在内存中按原生轮次和主对话分组，使用临时编号，不传递原始标识或对话标题。子智能体的轮次独立统计。搜索和筛选先于汇总、排序和分页，每次最多向界面传递 50 行。关闭、撤权或切换会话会释放分析数据。单条估算的输入、缓存读写和输出费用由本地价表计算，分项与缺失原因不随单条 JSON 复制。从概览查看请求时，档位按用量归属显示和复制。缺少响应 ID 的旧版子智能体用量仅在核实后纳入概览，本机扫描单列这类记录总数，不生成请求行。项目或分区筛选无法可靠对应时会给出提示。仅在主动选择忽略这些筛选后，才可查看更大范围的请求。概览中的临时来源筛选只在当前授权的数据上生效，不改变「设置 → 功能」中的长期选择。主动复制单条 JSON 时，仅含该条的时间（UTC）、可见模型、推理档位、子智能体标记、Token 统计和可显示的美元估算。指纹、轮次通知、账号、路径、会话和请求标识不随这项操作复制。请留意剪贴板历史和同步。

会话根目录取自 `CODEX_HOME`，未设置时使用当前用户的 `%USERPROFILE%\.codex`。以下功能读取本地 Codex 已有的 JSONL 日志。统计代码以只读方式打开这些日志。

| 何时读取 | 数据范围和用途 |
| --- | --- |
| 增强统计开启并识别到本地会话 | 从 `sessions` 中匹配会话标识，分块读取日志，处理会话、轮次、响应、调用与父子关系标识，模型、推理档位、时间与耗时，Token、缓存、上下文容量、压缩及额度事件等。工作目录可在内存中用于当前目录与其他目录的分类。 |
| 允许「分析上下文构成」并开启上下文圆环及 Token 用量 | 程序会在内存中检查消息、指令、工具定义及工具结果的部分前缀、类型、字符和长度，估算各类上下文占用。原始行和未读完的行片段可能包含正文。该计算向统计界面提供分类和估算值，正常生成的概览缓存不保存对话正文。 |
| 开启输出速度 | 用主对话的累计输出和时间记录计算本轮均速。从完成记录提取最终回复的类型、标识、原生内容 Token 数和起止时间。按会话、轮次和消息核对后，界面可接收该条回复的计数、耗时、均速及从本轮开始到该条回复开始的时长。动态模式按工具标识匹配开始和结束事件。运行中工具计时只用仍在执行的工具中最早的启动时间，不传递工具参数或结果。 |
| 允许「分析上下文构成」并开启动态估速 | 主对话运行期间，每 200 毫秒检查一次。页面内核对会话、轮次和消息标识后使用原生文字增量。增量不可用时检查可见回复。根据字符类型和长度估算最近 3 秒的速度。采样器在内存中短暂保留匹配标识、计数和时间点，不保存或发送文字，不用于历史统计和计费。 |
| 允许跨会话读取并开启「包含子智能体」 | 可按关联标识读取子会话。上下文浮窗最多显示 12 个直接子智能体的独立窗口，包括经筛选的名称、状态和用量。速度浮窗仅接收获准的数值汇总。概览和导出可包含各级子智能体的匿名统计。 |
| 允许跨会话读取，开启「包含子智能体」「Token 与缓存」和「子智能体实时状态」 | 实时状态默认开启。展开右栏子智能体分区后，摘要按需核实最多 12 个直接子会话，使用筛选后的名称、临时编号、内置头像序号、状态、起止时间和活动类型。点击增强行后，仅在当前对话的原生列表中名称和头像唯一匹配时打开详情。分组展开选择只在当前对话临时保留。 |
| 悬停或聚焦右栏子智能体行，并符合上述读取条件 | 仅为当前已核实的直接子任务按需读取详情。可显示指派或最近响应的模型与推理档位、最近活动的事件时间、独立累计 Token 和数据是否完整。还需开启「输入框上下文圆环」才会显示该子任务的窗口用量与容量。预览只在内存中处理，不另建磁盘缓存或联网。状态和预览不展示对话正文、命令参数或工具输出。 |
| 允许跨会话读取，并悬停或聚焦左侧栏会话 | 开启悬停摘要后，可读取所指会话的模型、档位与时间等元数据。同时开启上下文环和悬停占用时，还可显示运行状态和经校验的数字（已用 Token、容量和百分比）。摘要不传递正文或路径。 |
| 查看本机概览、含子智能体的当前会话概览 | 跨会话读取开启时，程序可能遍历 `sessions` 和 `archived_sessions`，核查父子关系，汇总并缓存响应记录。时间区间和显示筛选不限制目录遍历范围。计入子智能体时，即使选择当前会话，也可能读取其他会话。关闭跨会话读取后只汇总当前会话，独立子会话不计入。 |
| 开启「额度窗口」 | 可查看日志中的额度类型、套餐、使用比例、窗口时长和重置时间。若允许跨会话读取并同时启用用量统计和本机同周期记录，打开额度页时程序可扫描上述两个目录。额度历史扫描结果缓存在内存中。手动联网刷新另见下表。 |

即使关闭构成分析，读取 Token 等事件仍会在内存中经过可能含正文的原始日志行。关闭构成分析仅停止按正文前缀和长度估算占比。仅当前会话模式仍需在本机目录中定位匹配的日志文件。开发诊断命令 data 需要显式指定会话标识，并要求允许跨会话读取、启用统计且未在安全模式。

多个账号共用同一个 Codex 数据目录时，统计无法可靠隔离账号，也无法据此确认订阅扣减。日志可能缺失，读取也有资源限制。不要将统计视为账单或完整活动记录。各显示开关控制不同功能，关闭单一指标后，其他已启用功能仍可能读取同一日志。

**周限额与旧版用量**　开启账号额度和跨会话读取后，若当前会话缺少有效周限额，选择本轮周限额可在内存中核对本地 OpenAI 会话头中明确限定的账号和用户标识，仅用匹配的主会话上报确定周期。标识和比对摘要不写入缓存或界面。周期只限定时间，本机用量仍可能包含多个账号。旧版子智能体缺少响应标识时，概览可计入有独立轮次、完整结束记录和逐项累计差值佐证的用量，不生成请求记录。

**Codex 分区**　允许跨会话读取并查看「本机」概览或「本机对话」请求分析时，程序从本机 `state_5.sqlite` 只读查询已核实主对话的 `threads.thread_section_id` 及对应的 `thread_sections` 编号和名称。两期用量和子智能体均按主对话当前归属计算。明确未分区的对话与归属未知的对话分开统计。最多区分 64 组。分区名经过筛选后仅在本机显示，分区名称和对应关系不写入概览磁盘缓存、不上传。导出和简报使用匿名编号。分区筛选无法核实时会清除。查看请求时，程序会提示哪些筛选无法对应。分享截图前请检查分区名称。

**工作区与项目**　概览按主会话的规范化工作目录聚合。磁盘概览缓存对项目只保存 SHA-256 摘要（64 位十六进制），不写入明文路径、目录名或正文。仅在内存中按白名单筛选末级文件夹名，用于本机显示。无法安全命名时使用编号或未知分组。概览在本机汇总前按项目筛选两期响应，最多区分 64 个项目。更新后无法核实项目对应关系时会清除项目筛选。已知路径仍可能与摘要匹配，分享截图时请检查项目名。

**长轮次提醒**　默认关闭，依赖输出速度。只根据本窗口跟踪的主会话轮次状态和时长提示完成、失败或中断。提醒不读取正文，不联网。可选提示音由 Web Audio 在本机合成，不下载音频。

**周额度复盘**　需启用统计、额度、用量概览、本机同周期记录和跨会话读取。打开「账号额度」后自动在本机扫描。已有主对话以本机日志中明确的 OpenAI 账号和用户范围为准。新对话首页尚无会话标识时，通过已核验的官方 CLI 调用 `account/read`，只使用默认登录用户和所选工作区的匹配摘要，不要求刷新令牌，不列出或切换登录账号。CLI 默认账号可能与桌面端不同，页面会标注来源。无法核实身份时不借用上次账号结果。切换面板页签、关闭面板或最小化时，已经开始的读取可在后台完成。它复用概览的日志校验和父子归属，逐段核对范围，仅用匹配的主对话周额度上报划分窗口。按当前设置决定是否纳入已核实的子智能体。复盘不读取对话标题。复盘和概览共用本机缓存及保留期限，默认从首次保存起保留 7 天，增量更新不延期。重启后先核实账号和用户，逐段比对文件标识、时间及大小，只复用范围与文件状态都匹配的记录。每次重新计算归属、周期和费用。切换账号会清空当前复盘视图，其他账号的磁盘记录仍受原保留期限约束。清除缓存、改为「仅内存」或关闭跨会话读取会一并清理磁盘缓存，保留手动标注。项目和分区按本机当前可核实信息展示。导出或复制的周期表不含项目名、分区名和对话编号。

可查看最近 128 个可辨认的窗口，缺测、截断和未归期记录会影响结果。起点按上报的计划重置时间推算，时间回拨或用量下降本身不能证明使用了重置卡。部分公开批次时间随版本提供，复盘不会联网查公告、购买或兑换重置卡。匹配公开时间只是线索。账号可能还有其他设备或共享用量。沿用已有本机价表和月费设置，折算值不能代替实际账单。

点击「保存标注」才在本副本的 `.runtime/quota-labels.json` 保存不透明的单期匹配摘要和固定原因，最多 512 项。摘要按账号与用户范围、首报时间和套餐区分，不保存原始标识、路径、标题、用量或正文。标注独立于概览缓存和普通偏好，清缓存不删除标注。选择「恢复自动判断」后保存可移除该项。关闭增强程序后也可删除此文件清除所有标注。

## 何时联网

在本版本的 DexGraft 代码中，未发现向项目维护者自动上报对话、用量、使用行为或崩溃报告的服务。文件名 `telemetry.mjs` 对应本地日志解析。以下功能会或可能产生网络请求。

| 功能 | 触发条件与传输内容 |
| --- | --- |
| 单价与汇率 | 「隐私与数据」和「显示」中的联网更新默认均开启。查看用量概览时，程序按缓存状态或手动刷新请求，通过 HTTPS 获取 [OpenAI 价格表](https://developers.openai.com/api/docs/pricing.md)。报表、已启用并填写金额的预算或已填写的月费中，只要有一项使用人民币，程序还会按需获取 [欧洲央行汇率](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml)。成功缓存后通常 24 小时内不自动重复获取。请求不附加本机会话、模型选择或用量。关闭任一联网更新开关即可停用。 |
| 核对子智能体 | 仅在允许跨会话读取、包含子智能体且明确选中当前会话时，主动点击核对才向本机官方 CLI 提交当前会话与已知关联标识。按当前账号可见性读取限定范围的本地索引，丢弃可能随结果返回的标题、预览和路径，只显示匹配数量。 |
| 核对会话耗时 | 仅在速度浮窗主动选择核对时，向核验过的本机官方 CLI 传入当前主会话标识，按页读取轮次计时元数据，要求不加载消息事项。版本、身份或返回内容无法核实时沿用本地记录。 |
| 对话设置 | 查询和保存调用本机官方 CLI 的配置接口，不附加会话标识或正文。CLI 启动时可按自身配置进行联网或缓存维护。 |
| 手动刷新额度 | 点击「刷新额度」后，启动经核对的本机官方 Codex CLI，传入客户端名称及版本并请求默认账号的额度。CLI 可使用现有配置、登录状态及网络访问账号服务。刷新时可显示可用重置次数，主动选择「查询有效期」后才向官方请求明细。账号与权益编号不会传到界面。DexGraft 没有向这次查询附加会话正文或线程标识。默认账号可能与当前会话不同。程序请求该 CLI 关闭分析和启动更新检查，不能保证第三方进程的全部行为。 |
| 官方消耗分析 | 主动点击后在默认浏览器打开固定的 ChatGPT [用量分析页](https://chatgpt.com/settings/usage?tab=analytics)。网站使用浏览器登录账号。DexGraft 不读取该页面或浏览器登录信息。 |
| 软件更新 | 新装 v1.16.0 默认使用 Stable，升级保留已保存的更新选项。从 beta.3 起，安装版和便携版默认在增强启动后自动检查，后台通常每 12 小时一次。开启自动检查时，主动打开「关于与更新」或切换更新渠道也会联网检查。关闭「自动检查更新」后，仅在手动点击「检查更新」时检查。自动下载和自动安装默认关闭。检查会访问 GitHub Releases API，按需获取发布清单和签名。下载更新还会请求对应软件包。同代增量更新会验证签名索引并在本机核对文件摘要，只请求缺少或变化的程序、功能和图片分组。Beta 版发行列表过大时会分页查询。不会上传本地文件或摘要。可可日常显示和互动不联网。GitHub 和发布资产下载服务可见仓库、请求接口、版本和文件名，可能据此判断渠道与安装方式。更新请求不附带会话、用量、偏好、账号标识或 GitHub 令牌。 |
| 自动更新 | 从 v1.2.0 起提供「自动更新」开关，默认关闭。开启后会自动检查、下载、验证并安装同一主版本的更新。可单独开启自动下载，保留手动安装。兼容的同主版本签名增量包可在面板关闭后通过当前增强连接重新加载。此操作不接管普通启动的窗口。暂停统计后，已启用的自动下载或自动更新仍可联网。要停止后台检查，请关闭「自动检查更新」。 |

网络服务可看到来源 IP、请求时间和请求头等连接信息。价格和软件更新使用系统下载工具，并可使用环境变量或 Windows 系统代理。价格及更新的代理查询和下载进程只接收必要的系统、临时目录、证书或选定代理配置等指定环境变量。代理可能处理认证信息。系统代理地址含用户名或密码时会停止该请求。需要认证时请检查本机 HTTPS_PROXY 配置，反馈问题时不要附上代理地址或凭据。此范围不适用于所有辅助程序或官方 CLI。关闭价格更新不影响手动额度查询或软件更新设置。

## 本机保存的数据

安装版根目录为 `%LOCALAPPDATA%\CodexPowertools`，便携版为解压目录。源码运行时使用源码目录下的 `.runtime`。以下文件依功能和操作而存在。程序未对这些本地记录另行加密，请保护目录访问权限，避免把运行目录同步或公开。

| 位置 | 内容 |
| --- | --- |
| `.runtime/privacy.json` | 本副本的隐私设置、概览与复盘缓存期限和界面语言。普通偏好的导入、导出与卸载保留均不包含此文件。 |
| `.runtime/privacy.initialized` | 空文件，标记本副本已初始化。若它与隐私设置文件同时被删除，下次增强启动会应用新安装的默认隐私设置。 |
| `.runtime` 内的偏好 JSON | 统计开关、显示和提醒选项、价格与额度选项、概览时段及子智能体选择等。部分文件包含上一版偏好和校验摘要。 |
| `.runtime/ux-options.json` | 可选的强调色、页面内快捷键、预算与月订阅费参考及各自币种、长轮次提醒与提示音、侧栏上下文预览。全部为默认值时不创建，恢复默认并保存后删除。普通偏好导出包含这些设置，分享前请检查金额。可可的开关、减少动画和尺寸偏好也使用此文件。回退到 v1.7.1 至 v1.12.1 可保留可可偏好。回退到 v1.7.0 前先将可可尺寸恢复标准。回退到 v1.6.2 或更早版本前，先恢复全部可可默认设置并等待保存，否则旧版可能暂停统计。回到 v1.5.0 至 v1.12.1 可保留兼容的偏好文件。回退到 v1.4.1 或更早版本前，先导出普通偏好，再将这组设置恢复默认并等待保存。这些旧版维护工具不识别该文件，文件仍在时 v1.16.0 安装器会阻止降级到这些版本。 |
| `.runtime/overview-cache.json` | 默认按需写入，保留 7 天。包含每次响应的时间、模型、推理档位、各类 Token 计数和完整性标记，及以 SHA-256 摘要表示的会话关联、父子关系和文件状态。复盘可附带每组文件独立的账号与用户匹配摘要，以及观测时间、套餐、额度使用百分比、重置时间和读取字节数。不保存账号或用户原值、路径、项目名、对话标题、消息正文或凭据。掌握原会话标识的人可能重新关联这些数据，时间和用量也能反映工作规律。 |
| `.runtime/price-book.json`、`.runtime/price-fx.json` | 价格、汇率和获取时间等。 |
| `.runtime/status.json`、运行锁及模式标记 | 最近运行状态、时间、版本、进程号、连接及挂载情况、统计功能使用标记、切换次数、价格来源或错误代码等。后台交接与启动确认仅增加阶段、相对耗时、重试次数和限定错误码。保留最近 24 次挂载通信超时的时间、适配器版本、命令类别、探测次数及结果，不保存命令正文、页面或会话标识。 |
| 根目录版本与更新文件、版本目录 | `powertools.json`、`current.json`、`updates.json` 等保存产品和版本标识、摘要、更新选项、暂停自动安装的目标版本、检查时间、发布说明或失败状态。更新可产生暂存文件和历史版本。 |
| `online/` 和更新暂存目录 | 下载、校验及切换版本时可保存软件包、签名清单和切换记录。在线升级保留一份上一版程序以便恢复。更新选项独立保存，不随普通偏好导入或导出。清除概览与复盘缓存不会清除已下载的软件包。 |
| `backups/links`、Windows 快捷方式与卸载登记 | 管理启动入口时可保存桌面、开始菜单和启动目录的绝对路径、快捷方式文件名、原链接二进制副本、摘要及操作记录。路径可能含 Windows 用户名。安装版还在当前用户注册表中登记安装位置、版本和卸载命令。 |

选择导入旧版时，只读取指定的普通偏好并校验、重建，不复制旧版概览、价格、汇率缓存或隐私选择。旧版目录导入会保留来源。请只从可信目录导入。

后台交接只在当前已验证的增强窗口中进行。新旧进程通过本机私有通道核对当前窗口、进程身份和一次性标识。安装目录的 `online/` 下可保存经核验的 Node 副本、暂存组件和上一版备份。交接不增加会话读取权限。

概览在本机分块读取普通日志和 Zstandard 压缩分段，不生成解压副本。单个分段解压后最多 1 GiB，每轮最多读取 8 GiB，最长 120 秒。超过 256 MiB 的普通分段须以完整行结束，未写完时暂时跳过。共用缓存保存用量统计、复盘样本和校验信息。从 v1.13.0 至 v1.15.1 在线升级仅更新适配器。

回到 v1.9.0 至 v1.15.1 可保留预算和月费各自的币种。回到 v1.8.1 或更早版本前，先导出普通偏好，核对金额后将非空项统一到报表币种，空项币种恢复默认并等待保存。不兼容时，安装器会阻止降级，旧读写器可能暂停统计。

在线升级保留本机偏好、隐私选择和使用数据，原有缓存期限不变。从 v1.12.1 及以前的版本首次迁移时需要更新原生组件。已经在线替换过适配器的安装请使用在线升级和回退。公开版 beta.3、beta.5 及 v1.0.0 至 v1.15.1 的正式版可在线更新至 v1.16.0，beta.2 及更早版本需手动升级。手动迁移便携版时应保留原目录，将新版解压到新目录，只导入普通偏好，并核对新副本的隐私与更新选项。

v1.16.0 完整安装器支持原版 0.15.0 R1、v1.0.0-beta、beta.1、beta.2、beta.3、beta.5 及 v1.0.0 至 v1.12.1 正式版的原位升级与回退，保留校验后的普通偏好、受管理的快捷方式和备份。从上述 Beta 或正式版原位升级还保留已保存的隐私设置、初始化标记、更新选项，以及符合设置且未过期的概览缓存。未保存的设置使用新版默认值。R1 升级重置缓存和更新选项，首次增强启动采用新版默认隐私设置。通过安装器回退至旧版会清除隐私设置、缓存和更新选项并进入安全模式。在 R1 解除安全模式后可能跨会话读取日志并联网更新价格。

原生版本 0.15.0.29 的完整安装器会在同级写入 `-switch-v2.*` 切换记录和暂存目录。记录包含切换方向、随机标识、安装进程号、安装位置摘要、相对文件名、文件标识与 SHA-256，用于核实两侧和继续清理，不含会话正文、偏好或隐私设置原文。旧目录和暂存目录仍可能含有这些设置、概览缓存与快捷方式备份。完成后清除相应记录和已核实的旧目录。只有准备记录时，核验通过后原安装保持不变，无法确认归属的暂存项会留在本地。若中断，请保留两侧目录、锁和记录，完全退出客户端、托盘和维护窗口，再用同一完整安装器选择「核验并继续」。遇到冲突时请保留文件，不要上传这些本地记录。

整页重新加载后，如原连接、进程归属、页面目标及主框架均通过复核，组件可在新文档中重新挂载。程序会重读偏好与隐私设置，不采纳外部新增的权限。关闭客户端不会因此被重新启动。

同一轮前台读取可以复用已打开的隐私设置文件句柄。每次复核仍比较路径和文件身份并重读实际内容。关闭相关选项时，程序会取消对应任务，正在执行的系统调用和已送出的界面请求仍可能完成。

## 复制、导出与反馈

- 概览上期对比复用已授权的本机汇总。JSON / CSV 仅导出本期，项目和分区用「项目 1」「分区 1」等匿名编号，省略分区名、目录名、路径与项目摘要值。「复制 Markdown 简报」会将筛选后的统计写入剪贴板，省略项目名与分区名。概览简报可包含模型占比和上期变化，会话简报只包含所选会话范围。两处均可直接下载 JSON 或 CSV，也可先预览。
- 点击「复制 /compact」只把命令写入系统剪贴板，不修改草稿或代为发送。复制会话摘要或维护中心的「复制诊断」会写入系统剪贴板。维护诊断按固定字段生成，包含版本、功能状态、入口数量和错误代码等。开发命令输出可能包含更多系统或统计信息。
- 导出的统计 JSON / CSV 可包含时区、日期、筛选条件、模型与档位、Token 数、速度、费用估算和子智能体分项等。统计预览打开时固定数据与筛选条件。字段名与固定说明默认跟随界面语言，预览中可切换中英文。偏好 JSON 的字段不受语言影响。可复制偏好或保存 JSON 文件，复制失败时会选中内容供手动复制。预算、月费和自定义词可能随文件或剪贴板一起分享。下载位置、剪贴板历史和云同步受所在系统及客户端设置影响。
- 反馈前请先检查和遮盖个人信息。不要直接上传会话日志、整个安装目录、快捷方式备份、登录配置、令牌或含私人内容的截图。公开 Issue 中的内容可能被其他人看到。

## 停止读取与清理

1. 在「设置 → 功能」关闭「启用统计」以暂停统计读取。只想查看当前会话时，在「设置 → 隐私与数据」关闭「允许跨会话读取」并保存。要停止增强连接，请使用安全模式并完全退出客户端和托盘实例。
2. 「隐私与数据 → 清除概览与复盘缓存」清除本副本的概览和复盘内存快照及对应文件，保留会话、复盘标注、价格、汇率、设置和导出。改为「仅内存」或关闭跨会话读取并保存时，也会尝试清除旧概览文件。权限不足时会提示清理失败，请核对文件。「仅内存」只适用于概览与复盘快照，偏好、状态和价格文件仍可能写入。
3. 允许跨会话后可选 1 天、7 天或 30 天保留期。按整份快照首次写入的时间计算，每天为 24 小时，增量刷新不续期。到期在适配器运行时或下次加载时清理，关闭程序期间没有后台清理服务。新写入的限期快照保存首次写入时间及检验摘要，启动时在授权范围内核对固定长度文件头。到期依据首次写入和修改时间中较早者，单独改新修改时间不能延长保留期限。没有时间头的旧快照沿用修改时间，实际改写时保留旧起点。缓存期限不限制源日志的日期范围，允许读取时重新打开概览可重建。
4. 安装版卸载时可选择保留普通偏好或清除全部插件设置。两种方式都会清除缓存、隐私设置和初始化标记。重装后首次增强启动会重新应用默认隐私设置。便携版先在维护中心还原入口，再在完全退出后移除解压目录。遇到文件占用、未知文件或入口冲突时，清理可能中止，请检查结果。
5. 卸载不会删除 Codex 原始会话、其他版本或副本、手动导出文件、剪贴板历史及用户另存的备份。临时清理程序或失败时的残留目录也可能需要另行核查。

## Privacy and local data

**Weekly quota review.** Opening Account quota starts a local scan. Once started, it can finish while you switch tabs, close the panel or minimize the window. This requires statistics, quota windows, local usage, device quota history, and cross-session access. A bound main chat uses its verified OpenAI account and user scope. On a blank local Home screen, the verified official CLI can supply the selected workspace and user via `account/read` without requesting a token refresh or listing or switching logins. Only the matching digest stays in memory. The default CLI account may differ from the desktop account. Unverified identities cannot retrieve earlier results. Each part and parent chain must match. Main chats supply quota samples. Verified subagents contribute usage only when enabled. The review shares the overview cache and its retention period. The default is seven days from first write. Updates do not extend it. After restart, each hit requires verified user and workspace scope and matching file identities, timestamps, sizes and segments. Attribution, periods and costs are recomputed. Switching accounts clears the active review. Disk entries for other accounts retain their original expiry. Clearing the cache, choosing memory only or disabling cross-session access removes both disk projections and keeps manual labels. Exports omit project names, section names and chat identifiers.

The latest 128 identifiable windows are available. Starts are estimates. Gaps, truncation, unassigned responses and shared usage can affect comparisons. A date change, usage drop or match to a bundled public announcement cannot prove redemption. No announcement lookup, purchase or redemption runs. API and fee estimates are not bills.

Only Save label writes to `.runtime/quota-labels.json` in this copy. Up to 512 fixed choices are keyed by an opaque per-cycle digest of the account and user scope, first reading time and plan. No raw identifiers, paths, titles, usage or text are saved. This file is separate from preferences and survives overview cache clearing. Save automatic detection to remove one choice, or remove the file after closing the enhanced app to clear all labels.

Windows x64 · DexGraft v1.16.0 · 29 December 2026.

For permitted threads, DexGraft can query rollout_path by thread ID in the local state_5.sqlite index in read-only mode. The path is only matched against local log candidates. It is never uploaded or stored in the statistics cache.

DexGraft is an independent add-on. This notice covers its own behavior. The desktop client, official CLI, proxy and operating system have their own data practices.

### Before you start

**On a new installation, statistics start automatically with the first enhanced launch.** Local logs may contain message text, and totals may combine multiple accounts. Overview and review snapshots stay on the device for 7 days by default. Viewing the overview may trigger requests for prices and exchange rates.

Enhanced startup opens a random local debugging port on `127.0.0.1`. Other local programs may read or control the page. Use it only on trusted devices. Turning off statistics, removing the widget or enabling safe mode may leave that port open. Quit the client and tray process completely, then use the official shortcut or **Start normally**.

DexGraft checks the local app package, processes, port and page identity. Its isolated script shares the page with the host and can see page structure, the visible composer, session identifiers and routes. It also reads the add-on's own preferences, local price files and operating state.

The quota chart, weekly quota review and request analysis ship with the local installation or signed update. When you open a view, DexGraft sends its code to the isolated environment over the existing local connection. Loading the view downloads no scripts and grants no additional access to data.

When several Codex windows qualify at startup, DexGraft checks their visibility and focus. It attaches only when it can identify one window and retries if the choice is ambiguous. These checks leave focus unchanged and do not read chats. A page reload requires verification of the original connection.

Both editions check locally for an update restart for up to 30 seconds after a connected desktop exits. Automatic reconnection requires a newer client with the update marker and the same loopback debugging port. DexGraft checks the package, process identity, Windows user and session, start time, listener and page. It rechecks the privacy settings on reconnect. This recovery path never starts or closes the client. A brief notice explains manual recovery if the client reopened in ordinary mode after an update. Maintenance diagnostics exclude the update argument value.

Keke is on by default. Turn her off or reduce motion under Settings → Personalization. With the main switch and Keke on and all seven statistics features and sidebar reads off, local idle interactions require no logs, network calls or text sampling. She appears on the top-right edge of both blank new and active main Codex composers, staying in local idle without reading logs before a conversation starts, and otherwise reuses the authorized main conversation state and checks composer and prompt visibility. The animation receives temporary numbers and activity states only. It stores no message text, makes no network requests, plays no sound and cannot approve or answer. She stays hidden on ChatGPT, side chats, subagents and unverified pages.

In-page shortcuts are off by default. When you use one in a verified main Codex composer, DexGraft temporarily tracks focus and selection on the page and checks whether the draft changed. For a plain text area, it keeps the original value in memory while the panel is open. For rich text, it watches for edits. Restoring the selection never rewrites or sends the draft. This information stays out of preferences, caches and exports.

### Control access

Playful thinking is on by default. You can disable it in Settings. When enabled, it recognizes the native thinking label in the active conversation locally and makes no model requests. The optional `.runtime/thinking-options.json` file and exported preferences can contain custom phrases. The current phrase appears on the client page. Keep sensitive information out of the list.

Selecting **Settings → Chats** or its read button queries the verified local Codex CLI. A settings search alone makes no call. Only user values, resolved values and status for supported options reach the UI. Presets edit a draft. The current chat capacity comes from usage reports when statistics and the context ring are enabled. **Save to Codex** checks the previously read revision of the user’s `config.toml` and writes only changed settings. These include `model_context_window` and `agents.max_concurrent_threads_per_session` (preserving the legacy `agents.max_threads` spelling when present). The auto-compaction field is shown, read and written only if the current CLI exposes `model_auto_compact_token_limit`. A changed revision or different CLI support requires a fresh read. DexGraft verifies the saved values by reading them back and flags overrides in the resolved configuration. Changes apply to Codex instances sharing this configuration. Clear a field and save to remove its override. Importing or resetting general preferences and uninstalling DexGraft leave these values in place.

After startup checks, DexGraft creates privacy settings for this copy without a first-run questionnaire. New installations enable statistics, context analysis, cross-session access, online pricing, sidebar context previews, context alerts and quota alerts by default. In-page shortcuts, budget alerts and long-turn alerts start off. Existing preferences still apply.

Open DexGraft from the sidebar or by the composer. Turn off **Enable statistics** in **Settings → Features** to pause log analysis. Under **Settings → Privacy & data**, adjust context analysis, cross-session access, online pricing, cache retention or language and select **Save choices**. Importing or resetting general preferences leaves these choices unchanged. DexGraft initially uses Simplified Chinese on systems set to Chinese and English elsewhere. Changing the language directly in **Display** reuses saved permissions, online pricing and cache retention. It leaves unsaved privacy choices untouched. **Ctrl+L** changes only the current installer or maintenance window.

The adapter checks the privacy file while running and pauses affected reads if it detects missing, corrupt or externally changed settings. If the file is missing, save your choices again under **Privacy & data**. If the file is invalid or inaccessible, check it and its permissions, then restart. Avoid hand-editing these files or syncing them between devices.

**Request analysis scope and navigation.** Adjacent comparisons stay within one main chat or subagent. Turn comparisons use the same model and effort. Timeline markers require matching recorded evidence. Confirmed compactions require compaction tracking. In Device mode, at most 64 visible sidebar candidates can send local identifiers to the local controller for matching. The table receives temporary positions only. Opening the main chat rechecks the native target and user gesture without reading titles, constructing URLs or storing navigation history.

Requests opened from the weekly review are restricted to its verified account, user and period. Each ancestor must match. On Home, the official CLI default account is checked before and after the initial scan and refresh. Paging reuses that verified snapshot. Losing the binding or permission discards the results. Activity within the period cannot establish per-request quota charges.

**Request analysis** requires statistics, token and cache usage, and local usage details. The current session can retain a returned model and backend configuration fingerprint from the log in memory. While attached to a local main chat, the widget filters desktop `model/rerouted` notifications and keeps up to 12 notices with turn identifiers, receipt times and model names. Switching sessions, rebinding, reloading, disabling the required statistics or clearing the cache discards the notices. Shared-page notifications cannot authenticate a backend, and missing notifications cannot rule out rerouting.

Choosing **View requests** in Overview, opening **Request analysis** or refreshing shows response usage records within the authorized scan. Device scope requires cross-session access and is selected on opening when permitted and no session is bound. This scan uses the log directories below and bypasses the overview cache. The view does not intercept traffic, store prompts, replies or credentials, or fetch prices from the network. Leaving the tab clears the list. Device queries use the same project and section permissions as Overview. The controller groups records in memory by chat and native turn, keeping subagent turns separate. It sends temporary numbers instead of chat titles or raw identifiers. Search and filters precede aggregation, sorting and paging. Each page contains at most 50 rows. Closing the view, revoking access or switching chats releases the analysis. Per-request input, cache read and write, and output estimates use local rates. Copying a record as JSON omits these components and any reason for missing prices. When you open requests from Overview, the effort shown and copied follows the usage filter. A separate device-wide count identifies verified legacy subagent usage without response IDs. If a section or project cannot be matched, DexGraft explains the mismatch. A wider result requires an explicit choice to drop those filters. Temporary source filters in Overview use authorized records and leave Settings → Features unchanged. Copying one row as JSON includes its UTC time, visible models, effort, subagent flag, token counts and available USD estimate. The copy excludes fingerprints, reroute notifications, accounts, paths and identifiers for sessions and requests. Review clipboard history and sync before sharing.

The session root is `CODEX_HOME` or the current user's `.codex` directory. Matching and reading local JSONL logs may process raw text in memory. Statistics can use session, turn, response, tool and parent identifiers, model and effort, dates, durations, token counts, compactions, quota and working directory. Optional composition estimates inspect prefixes, types and lengths of instructions, messages and tool data. The overview cache excludes conversation text.

With **Output speed** enabled, DexGraft uses cumulative output and timestamps from the main chat to calculate the turn average. It reads the final reply’s type, identifier, native content token count and timestamps from local completion records. After matching the conversation, turn and message, it can show the reply count, duration, average and time from turn start to reply start. Dynamic mode matches tool start and end events by identifier. For the active tool timer, the display receives only the earliest start time among tools still running. Tool arguments and results are excluded.

When **Analyze context composition** and dynamic speed are enabled, the page checks for native reply updates every 200 ms and matches the conversation, turn and message. If these updates are unavailable it samples visible text. The sampler estimates speed from character types and lengths over the last 3 seconds. It keeps matching identifiers, counts and times briefly in memory. It neither saves nor sends text. Estimates are excluded from history and costs.

With quota and cross-session access enabled, a missing weekly cycle can be resolved by comparing explicit OpenAI account and user scopes from local session headers in memory. Only matching main sessions supply fallback reset times. Neither the identifiers nor comparison hashes are cached or displayed. This sets a time range only. Device totals can still cover multiple accounts. For older subagents without response IDs, Overview can count increments verified by a distinct completed turn and matching counter deltas. These do not create request history entries.

Cross-session access allows scans of `sessions` and `archived_sessions` for device totals, subagents, quota history and sidebar details. Reading subagent usage also requires **Include subagents**. The context popover shows up to 12 direct agents with filtered names, status and usage. The speed popover receives only authorized numeric totals. Overview and exports can include anonymous figures at every depth. Time filters do not restrict directory traversal. Even a current-session view may scan other logs when subagents are included. Multiple accounts can share a data directory. Figures may be incomplete and cannot establish actual subscription charges. Developer data diagnostics require a specific session ID, cross-session permission, enabled statistics and safe mode off.

**Live subagent status** is on by default. It requires cross-session access, **Include subagents** and **Tokens and cache**. Expanding Subagents in the right sidebar lets DexGraft check up to 12 direct child sessions. Rows use filtered names, temporary numbers, built-in avatar indices, states, timestamps and activity categories. DexGraft opens native details from an enhanced row only if the name and avatar uniquely match in the current chat. Group expansion choices stay in memory for that chat.

**Hovering over or focusing a subagent row** with those permissions active requests details only for that verified direct child. The preview can show the assigned or latest reported model and effort, the latest recorded event time, the child’s cumulative tokens and whether the data is complete. Window usage and capacity also require **Context ring by the composer**. The preview uses memory only and makes no network requests. Status and preview rows exclude chat text, command arguments and tool output.

**Hovering over or focusing a chat in the left sidebar** requires cross-session access and sidebar hover details. The summary can show model, effort and time. With the context ring and hover preview enabled, it can also show running status and validated numbers for tokens used, capacity and percentage. The summary excludes chat text and paths.

**Codex sections** use a read-only lookup in the local `state_5.sqlite` index when cross-session access is enabled and you view Device overview or Device request analysis. Only verified main chats are matched to `threads.thread_section_id` and the corresponding IDs and names in `thread_sections`. Both periods and subagents follow the main chat’s current assignment. Unassigned chats are separate from unknown assignments. Up to 64 groups are available. Filtered names appear locally. Section names and mappings stay out of disk snapshots and network requests. Exports and briefs use anonymous numbers. Unverified filters are cleared. The request view identifies filters it cannot apply. Check section names before sharing screenshots.

**Projects** group usage by normalized working directory of the main session. The disk overview cache stores only a SHA-256 digest (64 hexadecimal characters) for each project identity. It excludes paths, folder names and chat text. An allowlist filters the last folder name in memory for local display. Unsafe or missing labels fall back to numbers or an unknown group. Overview filters both periods by project locally before grouping responses, with up to 64 distinct projects. If a refresh cannot verify the project mapping, the filter clears. Someone who knows a path may match its digest. Check project names before sharing screenshots.

**Long-turn alerts** are off by default and require output speed. They use the status and elapsed time of main chat turns tracked in this window to report completion, failure or interruption. Alerts use no message text or network access. Web Audio synthesizes the optional chime offline.

### Connections and files

The overview can request prices from [OpenAI](https://developers.openai.com/api/docs/pricing.md) and, when needed, exchange rates from the [European Central Bank](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml). The exchange rate is needed when the report, an enabled budget with an amount, or a monthly fee uses CNY. These requests omit session content, identifiers and usage. Successful data is normally reused for 24 hours. Disable online pricing under either **Privacy & data** or **Display** to stop these requests.

With cross-session access and subagents enabled, you can explicitly verify a bound session’s known associations via the local CLI. Index requests are scoped to known IDs visible to the current account. Titles, previews and paths are discarded. The UI receives counts only.

Checking session times from the speed popover sends only the bound main thread ID and pagination options to the verified local CLI. It requests timing metadata without loading items. Unsupported versions or unverified results fall back to local observations.

Chat settings use the local CLI’s configuration API without sending chat identifiers or content. The CLI can access the network or maintain its own caches on startup.

Manual quota refresh is separate and uses the verified official CLI and its default account, which can differ from the current session. Quota refresh may show the number of resets available. Only an explicit expiry check requests reset details. Neither account IDs nor credit IDs are passed to the UI. The analytics button opens a fixed ChatGPT URL in the default browser, without adding account or chat identifiers or reading the page. Services can see the source IP address, time and headers. Price and software downloads may use system or environment proxies. A Windows proxy address containing a username or password stops the request. If your proxy requires authentication, check the local HTTPS_PROXY setting. Omit proxy addresses and credentials from reports.

Both editions have supported software updates since beta.3. New v1.16.0 installations default to Stable. Upgrades retain saved update preferences. Public beta.2 and earlier builds have no GitHub update source. By default, DexGraft checks after enhanced startup, roughly every 12 hours in the background, and when you open **About & updates** or change the update channel. Automatic downloads and installation default to off. In **Settings → About & updates**, turn off **Check automatically** to check manually only. Checks contact the GitHub Releases API and can fetch a release manifest and its signature. Downloads also request the matching package. Compatible updates verify a signed index and compare local file hashes before requesting missing or changed groups of code, features and artwork. Beta checks can request smaller pages if the release list is too large. DexGraft does not upload local files or hashes. Keke displays and reacts offline. GitHub and its asset hosts can see repository, endpoint, version and file names, which may reveal the selected channel and edition. DexGraft does not attach session data, usage, preferences, account identifiers or GitHub tokens to these requests.

Automatic updates have been available since v1.2.0 and are off by default. Enabling them turns on automatic checks, downloads and verification, and allows automatic installation within the same major version. You can opt into downloads alone and install manually. After the panel closes, DexGraft can reload a compatible signed adapter update within the same major version over the current enhanced connection. Windows launched normally are unaffected. When statistics are paused, automatic downloads or updates can still use the network if enabled. Turn off **Check automatically** to stop background checks.

The installed root is `%LOCALAPPDATA%\CodexPowertools`. Portable data stays under the extracted folder. Files are not separately encrypted. The `.runtime/privacy.json` file holds privacy settings, cache retention and language. An empty `.runtime/privacy.initialized` file prevents automatic restoration of defaults if the settings file goes missing. If both files are removed, the next enhanced launch applies the default privacy settings.

The optional `.runtime/ux-options.json` stores the accent color, in-page shortcuts, budget and monthly fee with their respective currencies, long-turn alerts and chime, and sidebar context preview. Defaults create no file. Saving all defaults removes it. General preference exports include these settings, so review amounts before sharing. Keke preferences (toggle, reduced motion and size) also use this file. Versions v1.7.1 through v1.12.1 can keep Keke preferences. Before reverting to v1.7.0, reset Keke size to Standard. For v1.6.2 and earlier, restore all Keke defaults and wait for the save, or the older version may pause statistics. Releases from v1.5.0 through v1.12.1 can retain a compatible preferences file. Before rolling back to v1.4.1 or earlier, export preferences, reset this group to defaults and wait for the save. Maintenance tools in those versions cannot handle the file. Setup v1.16.0 blocks downgrades to them while the file remains.

Local `status.json` keeps up to 24 mounted command timeouts with time, adapter version, command category, probe count and outcome. The history excludes command text and page or session identifiers.

The `.runtime` directory can also contain preferences and prior values, status and mode files, locks, prices, exchange rates and `overview-cache.json`. Local handoff and startup diagnostics add only phases, relative timings, retry counts and predefined error codes. Disk snapshots include timestamps, models, effort, usage, coverage and hashed file or session relationships. Weekly reviews may add a per-log scope digest, sample times, plans, usage percentages, reset times and byte counts. No raw user or account identifiers, paths, project names, titles, messages or credentials are saved. Prior knowledge can make some records identifiable. Version state, update metadata, staged packages, shortcut paths and backups, and per-user uninstall registration may also remain on the device.

The `online/` folder and staging directories can hold downloaded packages, signed manifests and records of the switch. Online upgrades preserve local preferences, privacy choices, usage data and the existing cache deadline. A previous program version is retained for rollback. Clearing the overview cache leaves downloaded packages intact. General preference exports exclude update settings.

### Clear, export or remove

**Clear overview and review cache** removes both in-memory snapshots and their shared disk cache. It leaves chats, manual review labels, settings, prices and exports intact. Switching to **Memory only** or disabling cross-session access and saving also clears the disk snapshot. Check for cleanup warnings. Other preferences, status and price files can still be written.

Choose 1, 7 or 30 days of disk retention. The default is 7 days. Each day is 24 hours from the first snapshot write. Incremental updates do not extend the deadline. Cleanup runs while active or on the next load. The app runs no cleanup service while closed. New dated snapshots include the first write time and a checksum. With access enabled, startup checks a short header. The earlier of that time and the file modification time sets the deadline. Old snapshots without this field use their modification time and retain that starting point when rewritten. Later scans can rebuild a snapshot.

During a background update, the two workers use a private local channel to verify the current enhanced window, process identity and a one-time identifier. The local `online/` directory may contain verified Node copies, staged components and a previous version. Handoff does not expand access to conversations.

Overview streams plain and Zstandard-compressed parts locally without extracting files to disk. Each decoded part is limited to 1 GiB. Each scan allows up to 8 GiB and 120 seconds. Plain parts over 256 MiB are skipped until the final line is complete. The shared cache retains usage projections, quota samples and verification metadata. Online upgrades from v1.13.0 through v1.15.1 keep the native components.

Budgets and monthly fees retain their own currencies when reverting to any version from v1.9.0 through v1.15.1. Before rolling back to v1.8.1 or earlier, export general preferences, reconcile amounts with the report currency and restore default currencies for empty amounts. Wait for the save. Setup rejects incompatible downgrades. Older readers may pause statistics.

A legacy import rebuilds only general preferences and leaves the source folder intact. The first migration from v1.12.1 or earlier updates native components. Use online updates and rollback for installations that already received adapter updates. Public beta.3, beta.5 and stable versions from v1.0.0 through v1.15.1 can update online to v1.16.0. Beta.2 and earlier builds need one manual upgrade. For a manual portable upgrade, extract the new build into a fresh folder and review its privacy and update settings separately.

The v1.16.0 full installer can upgrade from or roll back to original 0.15.0 R1, v1.0.0-beta, beta.1, beta.2, beta.3, beta.5 or stable builds from v1.0.0 through v1.12.1. It keeps validated general preferences, managed shortcuts and their backups. In-place upgrades from those beta and stable builds also keep saved privacy settings, the initialization marker, update preferences and eligible unexpired overview snapshots. Upgrading R1 resets caches and update preferences and applies the new privacy defaults. Downgrading with this installer clears privacy settings, caches and update preferences and enables safe mode. Leaving safe mode in R1 may allow cross-session reads and online pricing.

The 0.15.0.29 full installer writes adjacent staging folders and `-switch-v2.*` records. The records identify the direction, transaction, process, installation path digest, relative names, file identities and hashes. They exclude raw preferences, privacy settings and chat text. Old and staged folders can still contain these settings, overview snapshots and shortcut backups. Verified retired data and records are removed on completion. If preparation alone was interrupted, the original installation stays intact. Unverified staging files can remain. If interrupted, preserve both copies, locks and records. Fully quit the app, tray and Maintenance and choose **Verify and resume** in the same full installer. Do not share these local records.

After a page reload the component may remount in a new document only after rechecking the same connection, process owner, target and main frame. It rereads preferences and permissions and rejects new grants from external edits. Closing the app does not start it again.

Within a foreground poll, checks can reuse a read-only handle. Each check still reads the bytes and verifies the path and file identity. Authorization is never extended across polls. Cancellation cannot recall system calls or UI requests already dispatched.

Period comparison reuses authorized local statistics. JSON and CSV cover the current period only. Projects and sections use anonymous labels such as “Project 1” and “Section 1” without local names, paths or project digests. **Copy Markdown brief** copies filtered statistics without project or section names. Overview can include model shares and period changes. The session brief covers the selected session scope. Both views offer direct JSON and CSV downloads and a preview. A local version marker prevents automatic reinstallation of a canceled or reverted release. Copy /compact writes only the command to the system clipboard and leaves your draft intact. Copied summaries and diagnostics also enter the clipboard. JSON and CSV exports may include dates, filters, models, effort, costs, speed, usage and subagent totals. Opening an export preview freezes the data and filters. Field names and fixed labels default to the interface language. You can switch between Chinese and English in the preview. Preference JSON keys stay the same in both languages. Copying or downloading preferences can expose custom phrases, budgets and fees. If copying fails, the JSON is selected for manual copying. Check clipboard history, cloud sync and exported files. Redact personal details before sharing feedback. Never upload raw session logs, private configuration, credentials or the installation folder.

Uninstall can keep general preferences or remove all add-on settings. Either way, it removes caches, privacy settings and the initialization marker. Reinstalling restores default privacy settings on the first enhanced launch. Restore shortcuts before removing a portable folder. Check for warnings about locked files, changed links or incomplete cleanup. Uninstall does not remove original sessions, other copies, manual exports, clipboard history or separate backups.
