// Shared labels live in locale-core.js or the first detail group that uses them.
function detailMessages2() {
return messageTable(`
窗口占用趋势|Context usage trend
已压缩|Compacted
查看完整自然日|View full day
查看时段详情|View interval
查看所有分区和项目的请求|View requests across all sections and projects
查看全部项目的请求|View requests across all projects
查看全部分区的请求|View requests across all sections
已忽略分区和项目筛选|Section and project filters do not apply
分布范围|Breakdown period
无法获取所选日期的分布|Breakdown unavailable for the selected date
总预算 {0}% / {1}|Total budget {0}% / {1}
当前筛选|Selection
筛选占预算 {0}% / {1}|Filtered share of budget {0}% / {1}
{0} · 占预算 {1}%|{0} · {1}% of budget
部分计价|Partially priced
会话分析|Session analysis
本机范围已切换为当前会话|Switched from this device to the current chat
返回概览|Back to overview
仅主会话|Main only
明细按自然日统计，未带入精确时段|Details use calendar days. The exact time filter was not applied.
项目无法对应|Project cannot be matched
查看请求|View requests
未覆盖该时段|Interval not covered
未完整覆盖或记录有变化|Partial coverage or records have changed
最早已载入|Oldest loaded
当前会话请求不覆盖子智能体|Current chat requests exclude subagents
配置、请求与返回同名|Configured, requested and returned name
图表指标|Chart metric
图表范围|Chart range
整轮均速|Turn average
最终回复|Final reply
最终回复均速|Final reply average
取消固定|Unpin
查看单轮详情|Toggle turn details
回复缺测|No reply data
未上报|Not reported
近 {0} 轮均值 |Last {0} mean\x20
整轮中位数|Median turn speed
全部 {0} 个样本|All {0} samples
全部 1 个样本|1 sample
同档前 {0} 轮均速|Prior {0} avg. · Same effort
同档前 {0} 轮中位数|Prior {0} median · Same effort
同模型、同档位，不含上轮。均速按耗时加权。|Same model and effort, excluding the last turn. Average weighted by duration.
已完成轮次|Full turns
累计 |Overall\x20
图内均值 |Chart mean\x20
速度显示模式 · 同步到输入框|Speed mode · Also changes the composer
等待更新|Awaiting update
累计输出|Total output
累计耗时|Total time
上报响应|Reports
上报输出|Reported output
上报时耗时|Time at report
上轮输出|Last output
本轮累计估速|Current turn estimate
快 |Faster by\x20
慢 |Slower by\x20
耗时与推理|Time & reasoning
推理占输出 |Reasoning\x20
按命中率排序，占比按 Token 计算。|Sorted by hit rate. Shares use tokens.
按主对话当前所在的 Codex 分区汇总两期用量，子智能体跟随主对话。|Both periods use the main chat’s current Codex section, including its subagents.
分区|Section
全部分区|All sections
分区筛选|Section filter
分区用量|Usage by section
分区排序与占比|Section order and shares
分区快照已失效，已清除分区筛选。|Section snapshot expired. Section filter cleared.
分区无法对应|Section cannot be matched
未分区|Unassigned
未命名分区 #{0}|Unnamed section #{0}
其他或未知分区|Other or unknown sections
含其他或未知分区|Includes other or unknown sections
分区用量已达上限|Section breakdown limit reached
JSON 和 CSV 仅含本期。项目和分区使用匿名编号。|JSON and CSV cover this period only. Projects and sections use anonymous numbers.
全部项目|All projects
项目筛选|Project filter
项目快照已失效，已清除项目筛选。|Project snapshot expired. Project filter cleared.
含其他或未知项目|Includes other or unknown projects
数据较多，已合并时段|High volume. Intervals grouped.
项目分布已达上限|Project breakdown limit reached
对比明细|Comparison details
未舍入美元金额|Unrounded USD
流式生成|Streaming
输出含推理，可能多于可见文本。|Output includes reasoning and may exceed the visible text.
统计口径|How usage is counted
索引明细|Index details
本机 · 可能含多账号|Device · May include multiple accounts
部分数据|Partial data
跳过 {0} 项|Skipped {0}
约为月费 {0} 倍|About {0}× the monthly fee

已计价 {0}/{1}|Priced {0}/{1}
缓存价差 {0}|Cache difference {0}
1 美元 ≈ {0} 元|1 USD ≈ {0} CNY
暂无可用汇率|No exchange rate available
更新失败，沿用上次数据|Update failed. Using previous data.
汇率更新失败|Exchange rate update failed
欧洲央行|ECB
对比说明|Comparison details
两期沿用当前筛选和同一套价格。|Both periods use the same filters and prices.
覆盖不足的指标不计算变化。|Changes require full coverage.
子智能体未核实数可能与跳过数重叠。|Unverified subagents may also be counted in skipped logs.
仅按 OpenAI API 标准文本单价折算，不代表实际账单或订阅权益|Based on standard OpenAI API text rates only. Actual charges and subscription benefits may differ.
估算费用已达到预算上限 {0}|Estimated cost reached the {0} budget limit
旧版维护工具不识别新版偏好文件。建议先恢复 v1.5 新增的外观、快捷键、预算和提醒等偏好的默认值，等待保存完成后再回退。|The older maintenance tool cannot manage the new preferences file. Reset v1.5 settings such as appearance, shortcuts, budgets and alerts to their defaults and wait for them to save before rolling back.
页面内快捷键|In-page shortcuts
预算提醒|Budget alerts
预算周期|Budget period
预算金额|Budget amount
月订阅费|Monthly subscription fee
长轮次提醒|Long turn alerts
提醒时长下限（秒）|Minimum duration for alerts (seconds)
提醒音|Alert sound
侧栏上下文摘要|Sidebar context summary
概览与额度|Overview and quota
子智能体与侧栏|Subagents and sidebar
// Sidebar
DexGraft · 打开用量概览、额度与设置|DexGraft · Open usage, quota and settings
DexGraft · 有新版本可用|DexGraft · Update available
右键或 Shift+F10 打开快捷菜单|Right-click or press Shift+F10 for quick links
请先检查隐私设置|Check your privacy settings first
请先启用统计|Enable statistics first
请先在设置中开启此功能|Enable this feature in Settings
请先打开 Codex 主界面|Open the main Codex view first
请先打开本地对话|Open a local chat first
正在读取模型信息…|Loading model details…
暂无本地模型记录|No local model information
最近使用 · |Last used ·\x20
// Context usage card
缓存与消耗|Cache & usage
本次总计|Latest total
本轮总计|Turn total
本次缓存命中 |Latest cache hit rate\x20
// insights-ui.js
第 {0} 次响应|Response {0}
本轮第 {0} 次响应|This turn, response {0}
 · 工具 {0} 次| · Calls {0}
历史|History
近 {0} 次上报|Last {0} reports
工具 {0} 次|Tool calls {0}
{0}加权|Weighted · {0}
排除 {0} 个样本|Excluded {0}
≥ {0} 次|≥ {0}
同模型首 Token · {0} 轮|First token · Same model · Turns {0}
{0} 个样本 · {1} 输出 Token|Samples {0} · Output tokens {1}
1 轮|1 turn
{0} 轮|{0} turns
{0} 次|{0}
按时间匀速参考剩余 {0}%|Remaining at a steady pace · {0}%
估算|Estimate
整轮|Full turn
未缓存 |Uncached\x20
API 估算 |API estimate\x20
本轮累计均速 |Turn average\x20
图内加权均速 |Weighted mean\x20
本轮速度|Turn speed
近期速度|Recent speed
与缓存| and cache
未入选|Excluded
速度 |Speed\x20
速度 (tok/s)|Speed (tok/s)
缓存 |Cached\x20
缓存命中率 (%)|Cache hit rate (%)
本轮缺少可比数据|No comparable turn data
。绿线以 0–100% 为范围。|. The green line ranges from 0 to 100%.
本轮累计速度|Cumulative speed this turn
同模型整轮速度|Full-turn speed for the same model
，虚线为|, dashed line shows\x20
，绿线为缓存命中率|, green line shows cache hit rate
估算 |Estimate\x20
未入选或缺测|Excluded or missing
，命中 |, hit rate\x20
 · 主会话标准文本价格估算，不代表实际扣款。| · Main session estimate at standard text rates. Actual charges may differ.
生成|Streaming
请求全程|Full request
正在核对子智能体用量…|Checking subagent usage…
已核实 Token|Verified tokens
响应 / 工具调用|Responses / calls
工具调用（已记录）|Recorded tool calls
部分子智能体缺少完整起点。只计已核实的调用，实际次数可能更多。|Some subagents lack a recorded start. Only verified calls count. The actual total may be higher.
含子智能体总计|Total incl. subagents
含子智能体估算|Estimate incl. subagents
上次用量上报于 {0}前|Last usage report {0} ago
 分 | min\x20
 秒前| s ago
中位 |Median\x20
同模型最近 12 个轮次位置中的有效计时。P90 为第 90 百分位，至少 10 个样本才显示。|Valid timings from the last 12 turn slots for this model. P90 is the 90th percentile and needs at least 10 samples.
等待识别当前会话|Waiting to identify the session
上一轮均速|Last turn average
同模型整轮加权，峰值为最快一轮的均速。|Duration-weighted across full turns on this model. Peak is the fastest turn’s average.\x20
同模型均速|Model average
单轮峰值|Peak turn
峰值|Peak
主会话累计|Main session
，不含子智能体。|, excluding subagents.
会话缓存命中|Session hit rate
API 估算 · 部分|API estimate · Partial
更多统计|More stats
已完成轮数 · 可核实的响应数含本轮，已排除失败与中止轮次。|Completed turns and verified responses, including the current turn’s responses. Failed and aborted turns are excluded.
上轮|Last turn
首 Token 延迟|Time to first token
其中缓存读取|Cache reads
会话输出|Session output
已缓存输入|Cached input
新增输入|New input
其他已占|Other used
剩余可用|Available
上下文占用 |Context used\x20
：| ·\x20
多模型|Multiple models
已报 {0} 次响应|Reported responses {0}
近 {0} 轮|Last {0} turns
1 个样本|1 sample
{0} 个样本|{0} samples
{0}耗时|{0} duration
{0}工具调用|{0} tool calls
{0}推理 Token|{0} reasoning tokens

// model-cache-ui.js
轮级均速 (tok/s)|Turn average (tok/s)
同轮内切换，无法拆分前后轮级均速。|Both responses belong to one turn. Its speed cannot be split across the switch.
多模型轮次的均速无法归属到单个模型。|A turn using multiple models has no individual model speed.
缺少可核实的整轮输出或完成耗时，均速留空。|A missing turn average means the full output or duration could not be verified.
输入与上下文 · 口径说明|Input, context and calculation details
命中率不可比|No comparable hit rate
命中率大幅下降|Sharp drop in hit rate
命中率降至零|Hit rate fell to zero
命中率上升|Hit rate up
命中率下降|Hit rate down
命中率持平|Hit rate unchanged
命中率 {0} → {1}|hit rate {0} → {1}
设置依据 · {0}|Settings evidence · {0}
本机对话|This device
刷新|Refresh
上一页|Previous
下一页|Next
请求模型来自用量记录，不代表服务端实际使用的模型。|Usage records identify the requested model, not necessarily the model used by the server.
仅记录连接期间收到的改道通知。|Only reroute notices received while connected are recorded.
按对话|By chat
按轮次|By turn
逐条请求|Individual requests
所选时段|Selected interval
对话 #{0}|Chat #{0}
轮次 #{0}|Turn #{0}
子智能体 #{0}|Subagent #{0}
轮次未归属|Unassigned turn
返回上级|Back up
首条至末条响应|First to last response
子智能体 Token|Subagent tokens
对话与模型|Chat and model
筛选已失效，请清空后重新选择。|Filters expired. Clear and select again.
原时段 {0} 条响应|Original interval · {0} responses
同轮改道通知|Reroute in this turn
返回名不同|Returned name differs
配置名不同|Configured name differs
有后端指纹|Has fingerprint
缺少模型单价|Missing model rate
用量明细不完整|Incomplete usage data
API 估算小计|API estimate subtotal
按模型信息筛选|Filter by model evidence
全部记录|All records
本轮配置模型|Configured model for turn
本轮推理档位|Effort for turn
用量推理档位|Effort used for usage statistics
钻取匹配 {0} 条 · 检查最近 {1} 条，本次扫描共 {2} 条|Drill-down matches {0} · Checked the latest {1} of {2} records in this scan
本机扫描中另有 {0} 条旧版子智能体用量缺少响应 ID，仅计入概览，不列为请求。|Across this device scan, {0} older subagent usage records lack response IDs. They count toward Overview totals but do not appear as requests.
返回模型|Returned model
后端指纹|Backend fingerprint
system_fingerprint 反映后端配置，不能验证模型身份。|The system_fingerprint describes the backend configuration and cannot verify model identity.
model/rerouted 通知对应整轮，无法定位单个请求。|A model/rerouted notice covers the entire turn and cannot identify a specific request.
不同名称可能来自模型别名或版本快照，单凭名称无法确认改道。|Aliases or model snapshots can explain different names. Names alone cannot confirm a reroute.
搜索模型|Search models
搜索模型或指纹|Search models or fingerprint
仅子智能体|Subagents only
子智能体请求|Subagent
排序方式|Sort by
降序|Descending
升序|Ascending
每页条数|Records per page
每页 {0} 条|{0} per page
复制本条 JSON|Copy record as JSON
单条统计 · UTC · USD · 剪贴板可能留存|One record · UTC · USD · May stay on the clipboard
匹配 {0} / {1} 条|Matched {0} of {1}
记录时间|Logged at
请在「隐私与数据」中允许跨会话读取。|Allow cross-session access in Privacy & data.
正在读取请求记录…|Reading request history…
请在「功能」中开启「启用统计」「用量概览与明细」和「Token 与缓存」。|In Features, turn on Enable statistics, Usage overview and details, and Tokens and cache.
请打开本地对话，或在「隐私与数据」中允许跨会话读取。|Open a local chat or allow cross-session access in Privacy & data.
点击刷新读取请求记录。|Select Refresh to read request history.
无法读取请求记录，请稍后刷新。|Could not read request history. Try refreshing later.
暂无请求记录|No request records
仅展示最近 {0} 条，共 {1} 条|Showing the latest {0} of {1} records
记录不完整|Partial history
已跳过 {0} 项|Skipped {0}
当前会话改道通知|Reroute notices for this session

// stats-ui.js
移除「{0}」筛选|Remove “{0}” filter
{0} 条响应|Responses {0}
 · {0} 条 · 输入 {1} · 输出 {2} · 命中 {3}| · Responses {0} · Input {1} · Output {2} · Hit rate {3}
用量趋势|Usage trend
日内用量|Intraday usage
总 Token|Total tokens
目录筛选无法对应请求|Requests cannot be matched by folder
虚线为缺测或未覆盖|Dashed = missing or uncovered
仅含已计价响应|Priced responses only
子智能体 {0} 条 · 当前会话请求仅覆盖主会话|{0} subagent responses · Request history covers the main chat only
子智能体仅显示用量，整轮速度和压缩仅统计本会话。|Subagent usage only. Turn speed and compactions belong to the main chat.
复制筛选结果|Copy filtered brief
逐期明细 · {0} 期|Period details · {0}
{0} 导出预览 · {1} 行（含合计）|{0} export preview · Rows incl. total {1}
{0} 条响应 · 可比 {1} · 整轮 {2} · 输出 {3}|Responses {0} · Comparable {1} · Full turns {2} · Output {3}
合计 {0} · 整轮速度和压缩仅统计本会话|Total {0} · Full-turn speed and compactions cover only this session
{0}占比 {1}|{0} share {1}
日|Day
周|Week
当前目录|Current folder
其他目录|Other folders
未知目录|Unknown folder
导出统计|Export stats
下载 |Download\x20
预览 |Preview\x20
Markdown 简报可含上期变化。|Markdown may include changes from the previous period.
已请求下载。也可在预览中复制。|Download requested. You can also copy from preview.
下载失败，请按 Ctrl+C 复制。|Download failed. Press Ctrl+C to copy.
起日 |From\x20
止日 |To\x20
模型 |Model\x20
档位 |Effort\x20
筛选|Filters
清空筛选|Clear filters
起日|From
止日|To
请求模型|Request model
同轮档位|Turn effort
工作目录|Working folder
目录只表示与最近记录目录的关系。按本机时区分组，每周从周一开始。|Folders are relative to the latest recorded folder. Groups use local time. Weeks start on Monday.
唯一响应|Unique responses
有效整轮|Valid full turns
主会话整轮|Main session turns
点击行筛选，再点清除|Select a row to filter, select again to clear
行详情|Row details
Token 占比|Token share
输出占比|Output share
费用占比|Cost share
输入 |Input\x20
输出 Token|Output tokens
其中推理 |Reasoning\x20
缓存命中|Cache hits
可比 |Comparable\x20
API 估算 · |API estimate ·\x20
仅按当前筛选范围内的响应估算。价格与汇率见概览，非实际账单。|Estimate for filtered responses only. See Overview for prices and exchange rates. Actual charges may differ.
 · 占 | · Share\x20
 · 命中 | · Hit rate\x20
本会话|This session
子智能体合计|Subagent total
仅列出筛选后有响应的子智能体，含多级。序号仅用于本次汇总。|Only subagents with matching responses are listed, including nested ones. Numbers apply to this summary only.
统计明细与样本说明|Stats and sampling details
 加权 | weighted\x20
含多个模型，均速与峰值分模型列出。|Average and peak speed are shown separately for each model.
压缩不能归属到当前筛选|Compactions cannot be attributed to these filters
压缩已关闭|Compaction stats off
速度已关闭|Speed off
命中率按可比输入加权，缺缓存或零输入不参与。输出已含推理。|Hit rate is weighted by comparable input. Missing cache data and zero input are excluded. Output includes reasoning.
按筛选后的普通响应汇总。|Totals cover matching standard responses.
响应按上报日，整轮按完成日，压缩按检查点日。缺测显示 —。|Dates use report time for responses, completion for turns and checkpoints for compactions. A dash (—) means missing data.
（未完整）| (partial)
 · 未覆盖| · No coverage
（当期）| (current)
 · 压缩 | · Compactions\x20
 · 整轮 | · Full turns\x20
点击清除模型筛选|Clear model filter
点击按此模型与档位筛选|Filter by this model and effort
模型 / 档位|Model / effort
命中率|Hit rate
含子智能体|Includes subagents
子智能体记录不完整，仅含已核实用量|Incomplete subagent records · Verified usage only
正在核对子智能体，暂列本会话|Checking subagents · Showing this session for now
不含子智能体用量|Subagent usage excluded
仅当前会话 · 跨会话读取已关闭|Current session only · Cross-session access is off
当前子会话|Current child session
 · 排除分支继承| · Inherited branch history excluded
已请求下载。若未弹出保存，可按 Ctrl+C 复制选中内容。|Download requested. If no save dialog appears, press Ctrl+C to copy the selection.
 · 按| ·\x20
 · 快照已固定| · Snapshot frozen
全部目录|All folders
中文字段 · |English fields ·\x20
汇总导出内容|Exported summary
返回统计|Back to stats
复制内容|Copy content
请按 Ctrl+C 复制|Press Ctrl+C to copy
确认导出 |Export\x20
正在汇总当前会话…|Summarizing this session…
等待本地会话|Waiting for a local session
请检查日期，起日不能晚于止日。|The start date must be on or before the end date.
合计含省略项|Totals include omitted rows
仅对比已计价响应的同档普通输入价，写入费用不变。|Compared with regular input at the same tier for priced responses. Write charges stay the same.
模型用量|Usage by model
项目分布|Usage by project
项目排序与占比|Project order and shares
用量分布|Usage breakdown
未命名项目 #{0}|Unnamed project #{0}
其他或未知项目|Other or unknown projects
复制 Markdown 简报|Copy Markdown brief
已复制 Markdown 简报|Markdown brief copied
DexGraft 用量简报|DexGraft usage brief
模型排序与占比|Model ranking and share
已计价小计为零，暂无占比|Priced subtotal is zero. No share available.
 · 按已计价小计计算占比| · Share of priced subtotal
命中 |Hit\x20
已计价费用|Priced cost

// Shared labels for the frozen preview, CSV headers and JSON keys.
统计|Statistics
当前本地会话|Current local session
周期|Period
模型与档位|Model and effort
不含子智能体|Subagents excluded
仅含已核实子智能体，记录不完整|Only verified subagents included. Records are incomplete.
唯一普通响应按上报日，整轮按完成日，压缩按检查点日。周一起算，自然月。|Unique regular responses use the report date, full turns the completion date and compactions the checkpoint date. Weeks start on Monday. Months follow the calendar.
输出含推理。命中率按可比输入加权。整轮均速按同模型耗时加权，峰值为最快一轮均速。|Output includes reasoning tokens. The hit rate is weighted by comparable input. Average turn speed is weighted by duration within each model. Peak speed is the fastest single-turn average.
空值表示缺测、未覆盖、开关关闭或无法归属。省略行不影响合计。|Blank values indicate missing data, gaps in coverage, disabled metrics or unclear attribution. Totals include omitted rows.
本会话与子智能体合计组成总用量。序号仅用于本次筛选。各行不可重复相加。整轮、压缩和排除项仅指本会话。|Total usage includes this session and the subagent subtotal. Subagent numbers apply only to this filter. Avoid counting subtotals twice. Full turns, compactions and exclusions cover this session only.
按已计价响应估算 API 标准费用，单位为美元。|Estimated standard API costs in USD for priced responses.
切换为英文字段|Switch to Chinese fields
统计时段起点|Period start time
不含终点|end exclusive
区间起点（UTC）|Start (UTC)
区间终点（UTC，不含）|End (UTC, exclusive)
数据不完整|Incomplete data
显示上次结果|Previous snapshot
元数据|Metadata
恢复界面语言|Use interface language
返回总览|Back to Overview
时区|Time zone
本机日期|Local date
范围起日|Range start
范围止日|Range end
粒度|Group by
起日筛选|Start filter
止日筛选|End filter
模型筛选|Model filter
档位筛选|Effort filter
目录筛选|Folder filter
分支会话|Branched session
冲突数|Conflicts
已排除数|Excluded
排除响应数|Excluded responses
跳过日志数|Skipped logs
会话日志|Session logs
上期数据不完整，暂不比较。|Previous period incomplete. Comparison unavailable.
缺时间数|Missing timestamps
未归属轮数|Unassigned turns
省略早期周期数|Omitted early periods
省略分布行数|Omitted group rows
归属口径|Attribution method
计算口径|Calculation method
缺口说明|Missing values
子智能体口径|Subagent scope
子智能体数|Subagent count
省略子智能体数|Omitted subagents
拆分说明|Breakdown notes
计价说明|Pricing notes
类别|Category
周期起日|Period start
已覆盖|Covered
周期未完整|Incomplete period
模型|Model
档位|Effort
子智能体序号|Subagent number
已计价响应数|Priced responses
API 估算（USD）|API estimate (USD)
响应数|Responses
可比响应数|Comparable responses
可比输入|Comparable input
命中率（%）|Hit rate (%)
已确认压缩|Confirmed compactions
整轮样本数|Full turns
整轮样本模型|Turn sample model
周期整轮样本模型|Turn sample model by period
整轮与压缩|Turns and compactions
日内趋势粒度（仅展示）|Intraday interval (display only)
整轮输出|Full-turn output
整轮耗时（ms）|Full-turn duration (ms)
整轮均速（tok/s）|Average turn speed (tok/s)
整轮峰值（tok/s）|Peak turn speed (tok/s)
与前 7 天对比|Compare with previous 7 days
与上期对比|Compare with previous period
收起对比|Hide comparison
指标|Metric
本期|Current
上期|Previous
有一期无匹配记录，暂不比较。|No matching records for one or both periods. Comparison unavailable.
记录不完整或已过期，暂不计算变化。|Changes are unavailable for incomplete or stale data.
模型 Token 变化|Top token changes by model
上期为零时不计算变化百分比。|No percentage change is shown when the previous value was zero.
筛选说明|How filters work
各级子智能体 · {0} 个|Subagents at all levels · {0}
子智能体编号说明|How subagents are numbered
其余 {0} 个已计入合计|Totals include {0} more subagents
缺缓存|Missing cache data
零输入|Zero input
{0} 加权均速|{0} weighted average
排除项仅指本会话，未核实的子智能体目录归入未知目录。|Exclusions cover this session only. Unverified subagent folders count as unknown.
近 {0} 期 · 峰值 {1}|Last {0} periods · Peak {1}
斜纹为未完整周期|Striped = partial period
虚线为输出缺测或未覆盖|Dashed = missing output or coverage
虚线为未覆盖|Dashed = no coverage
会话排除 {0}|Excluded from this session {0}
其中冲突 {0}|Including conflicts {0}
缺时间 {0}|Missing timestamps {0}
未归属轮 {0}|Unassigned turns {0}
省略早期周期 {0}|Earlier periods omitted {0}
省略分布行 {0}|Group rows omitted {0}
省略筛选项 {0}|Filter options omitted {0}
整轮速度和压缩仅统计本会话|Full-turn speed and compactions cover only this session
无匹配记录|No matching records
* 仅部分计价|* Partially priced
轮级均速缺测原因|Why turn speed is unavailable
累计快照含其他请求，上下文仍取单次配对上报。|Cumulative snapshots include other requests. Context uses a single paired report.
档位取自本轮设置，输出含推理。|Effort follows the turn settings. Output includes reasoning.
整轮均速计入思考、工具和等待时间。|Turn averages include reasoning, tools and waits.
设置变化 {0} 次 · 最近 {1} 条记录|Changes {0} · Latest records {1}
设置记录说明|How settings are recorded
相同设置连续出现时保留首次时间。只匹配本条设置至下次变化间的请求模型。单次响应没有独立的思考档位。|Consecutive identical settings keep the first timestamp. Only request models from then until the next change are matched. Individual responses have no separate effort field.
用量记录说明|About usage records
模型证据说明|About model evidence
更新于 {0} {1}|Updated {0} {1}
正在显示上次结果|Showing previous results
本次连接 · 按轮记录|This connection · Per turn
仅含统计，不含对话正文|Statistics only, no chat text
导出空值说明|What blank values mean
JSON 和 CSV 仅含本期。项目使用匿名编号。|JSON and CSV cover this period only. Projects use anonymous numbers.
JSON 和 CSV 仅含本期。|JSON and CSV cover this period only.
`);
}
