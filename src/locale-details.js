// Shared labels live in locale-core.js or the first detail group that uses them.
function detailMessages() {
return messageTable(`
恢复自动判断|Use automatic detection
提前重置汇总|Early resets
仅汇总同套餐的提前恢复量。批次匹配只是时间线索，疑似用卡未经兑换记录证实。|Only early refills on the same plan. Announcement times are clues. Possible card use has no redemption receipt.
原因未知|Unknown cause
按期重置|Scheduled reset
提前重置，原因待定|Early reset, cause uncertain
疑似使用重置卡|Possible banked reset
套餐变更|Plan change
与 Tibo 批次吻合|Matches a Tibo announcement
与官方批次吻合|Matches a reported rollout
Tibo 提前重置|Early reset by Tibo
其他官方重置|Other automatic reset
使用重置卡|Banked reset
其他|Other
各期累计|Cycle totals
前 12 小时|First 12 hours
前 24 小时|First 24 hours
前 48 小时|First 48 hours
用到 10%|At 10% used
用到 50%|At 50% used
用到 80%|At 80% used
思考档位|Reasoning effort
高消耗对话|Top chats
手动标注|Your label
正在查找本机记录|Finding local records
正在核对文件|Checking files
正在汇总周期|Summarizing cycles
复用文件|Files reused
已检查文件|Files checked
可关闭面板，后台会继续读取。同账号的对话可复用结果。|You can close the panel while scanning. Chats on the same account can reuse the result.
正在核实 CLI 默认账号|Verifying the default CLI account
CLI 默认账号 · 本机记录|Default CLI account · Local records
同账号本机记录|Local records for this account
可直接刷新额度，无需先发送消息。|You can refresh quota before sending a message.
无法核实 CLI 默认账号和用户。可刷新额度，或打开已有主对话查看复盘。|Could not verify the default CLI account and user. Refresh quota or open an existing main chat for the review.
等待复盘结果超时，请重新读取。|Review timed out. Reload to try again.
重置后经过时间与周额度已用比例。观测间隔超过 30 分钟时断线。|Weekly usage by time since reset. Gaps over 30 minutes are left open.
选中周期|Selected
参照周期|Reference
经过时间|Elapsed
周额度已用|Weekly usage
非缓存输入|Uncached input
输入缓存率|Input cache hit rate
长输入占比|Long input share
主对话 / 子智能体|Chats / subagents
子智能体占比|Subagent token share
响应数 / 活跃日|Responses / active days
已计价 / 总响应|Priced / all responses
API 等价费用|API equivalent
每点总 Token|Tokens per point
每点输出 Token|Output per point
每点 API 折算|API value per point
按时长分摊月费|Prorated fee
等价费用 / 分摊月费|API value / fee
按当前设置的月费和当地日历月分摊。套餐变更前的历史月费可能不同。|Prorated by local calendar month using your current fee. Past plans may have cost a different amount.
套餐不同或未知，单位额度不宜直接比较。|Plans differ or are unknown. Per-point figures may not be comparable.
较参照周期，总 Token 变化|Total token change vs. reference
输出 Token 变化|Output token change
取首次达到目标的上报，固定时长取前后 30 分钟内最近读数。未达目标或缺测显示空值。|Uses the first reading at or above the target, or the closest reading within 30 minutes of a time target. Unavailable values stay blank.
本期明细|Cycle breakdown
按本期总 Token 取前十。匿名编号仅供本次扫描比较，分区按当前归属。|Top ten by cycle tokens. Anonymous numbers last for this scan. Sections reflect current membership.
本期开始原因|Cycle started by
自动判断|Automatic
较原计划提前|Ahead of schedule
观测恢复|Observed recovery
个百分点|percentage points
到下一次提前重置前，超出原余额的已用量估算|Estimated usage beyond the prior balance before the next early reset
无法安全读取本机标注，已暂停编辑。|Local labels could not be verified. Editing is paused.
重置原因|Reset cause
保存标注|Save label
仅在本机保存原因。恢复自动判断后保存可移除标注。标注不改变用量或周期边界。|Saved on this device. Save automatic detection to remove a label. Labels do not change usage or cycle boundaries.
未能保存。请重新读取后核对标注。|Could not confirm the save. Reload to check your label.
观测稀疏|Sparse readings
推算起点|Estimated start
结束或截止|End or cutoff
套餐|Plan
末报已用|Last usage
导出周期 CSV|Export cycles as CSV
Markdown 简报|Markdown brief
导出全部已列周期的汇总，时间使用 UTC，不含项目名和对话标识。|Exports listed cycle totals in UTC without project names or chat identifiers.
周额度复盘|Weekly quota review
当前主对话没有可核实的账号和用户范围，无法合并历史。|No verified account and user scope for this chat. History cannot be combined.
读取失败，请重新读取。|Read failed. Please reload.
同账号本机用量|Local usage for this account
仅主对话|Main chats only
存在冲突上报|Conflicting reports
跳过日志|Skipped logs
部分会话|Partial chats
范围外响应|Out-of-scope responses
未归期响应|Unassigned responses
未找到同账号的周额度上报。|No weekly reports for this account.
推算区间|Estimated interval
次观测|readings
最后上报|Last report
对比范围|Compare by
每点按周额度已用百分点计算。账号可能含其他设备和共享消耗，API 折算仅为可计价文本的参考值。|Per point of weekly usage. Other devices and shared usage may count. API values cover priced text only.
净减少|Net decrease
会话累计待核实|Session total unverified
本轮累计待核实|Turn total unverified
仅覆盖部分历史|Partial history
部分来源无法确定|Some sources unknown
会话缓存命中 |Session cache hit rate\x20
推理统计口径变化|Reasoning basis changed
本次变化|Latest changes
估算 · 净变化|Est. net change
已达到|Reached
还差 {0}|{0} to go
上次窗口 {0}，等待新模型上报|Previous window ({0}). Waiting for the new model.
提醒值由 DexGraft 设置，实际自动压缩点未知。|DexGraft alerts are separate from the unknown auto-compaction trigger.
自动压缩配置参考 {0}|Configured auto-compaction reference: {0}
上报冲突|Conflicting reports
已核实 {0}|Verified {0}
可能含新增输入|May include new input
时间粒度|Time interval
1 小时|1 hour
已选|Selected
定位峰值|Go to peak
并列时定位最近一项|Latest of tied peaks
异常|Issues
进行中|In progress
返回列表|Back to list
展开状态摘要|Show status summary
收起状态摘要|Hide status summary
本轮用时|Turn duration
最近活动|Last activity
{0} 前|{0} ago
上次窗口|Previous window
上下文占用|Context used
指派模型|Assigned model
仅供查看，请从原生列表打开详情|Read only. Open details in the native list.
超限 {0} 个|Over limit: {0}
未核实 {0} 个|Unverified: {0}
无法唯一匹配子智能体|No unique subagent match
无法唯一匹配列表入口|No unique list control
子智能体标签页已打开|Subagents tab already open
正在打开子智能体…|Opening subagent…
正在打开列表…|Opening list…
打开超时，请重试|Opening timed out. Try again.
压缩前后变化|Change after compaction
快照 · 待配对|Snapshot · Awaiting match
已用比例|Window used
已用构成|Breakdown
估算 · 占已用量|Est. share of used
上报 · 占已用量|Reported share of used
暂无可靠的分类明细|No reliable breakdown available
{0}% 提醒|{0}% alert
{0}% 预警|{0}% warning
输入缓存命中率|Input cache hits
上报于 {0}，新输入可能尚未计入。|Reported at {0}. New input may not be counted yet.
占用取最近上报，分类按消息、指令和工具的长度估算，占比以已用量为准。会话总计包含历次响应。缓存复用不会释放上下文。|Usage comes from the latest report. Category shares use occupied tokens and estimated message, instruction and tool lengths. Session totals include all responses. Cache reuse does not free context space.
缓存变化说明|Cache change details
直接子智能体|Direct subagents
子智能体核实规则|How subagents are verified
最多检查 12 个，运行中优先，跳过无法核实的记录。|Up to 12 are checked, running first. Unverified records are skipped.
尚无直接子智能体记录。|No direct subagents recorded.
未显示 {0} 个|Omitted {0}
子智能体明细 ›|Subagent details ›
在功能设置中开启上下文或用量。|Enable context or usage in Features.
等待上下文上报|Waiting for a context report
查看窗口 ›|View windows ›
已核实 {0}/{1}|Verified {0}/{1}
仅计已核实的小计。最多检查 12 个，运行中优先。|Only verified usage counts toward the subtotal. Up to 12 subagents are checked, running first.
用 CLI 核对耗时|Check timings with CLI
历史不足 · 显示本轮估算|Limited history · Showing this turn’s estimate
历史不足 · 显示上轮均速|Limited history · Showing last turn’s average
待确认|Awaiting confirmation
未开启|Off
仅会话页|Session pages only
复制会话摘要|Copy session summary
去概览查看当天 ›|View day in Overview ›
本轮已完成|Turn completed
本轮失败|Turn failed
本轮已中断|Turn interrupted
 · 耗时 | · Elapsed\x20
省流低并发（默认 / 4）|Light (default / 4)
均衡常用（272K / 6）|Balanced (272K / 6)
重度并行（400K / 12）|Parallel (400K / 12)
自动压缩触发阈值（Token）|Auto-compaction threshold (tokens)
超过 600 字符|More than 600 characters
超过 32 行|More than 32 lines
第 {0} 行包含不允许的控制字符|Line {0} contains a prohibited control character
第 {0} 行不能为空|Line {0} cannot be blank
第 {0} 行超过 48 字符|Line {0} exceeds 48 characters
// Speed and model navigation
可见输出估速 · 近 3 秒|Visible output estimate · Last 3 s
原生增量估速 · 近 3 秒|Native text estimate · Last 3 s
回复均速|Reply average
回复输出与耗时|Reply tokens and time
尚无用量上报|No usage reported yet
{0} 秒前上报|Reported {0} s ago
工具已运行|Tool running for
最终回复前|Time to final reply
回复用时|Reply duration
回复较长，已暂停文字估速。|Text sampling paused for this long reply.
本轮已运行|This turn · Running
上轮耗时|Last turn
上轮中断|Last turn · Interrupted
上轮失败|Last turn · Failed
会话累计运行|Session runtime
含本轮|incl. this turn
已记录|Recorded
有效 {0}/{1} 轮|{0}/{1} turns timed
中断 {0} 轮|{0} interrupted
失败 {0} 轮|{0} failed
状态待更新|Awaiting an update
仅统计主会话各轮运行区间，重叠只计一次，含工具及等待。|Main session only. Overlaps count once. Includes tools and waits.
上轮耗时构成|Last turn breakdown
上轮工具执行|Last turn tools
首 Token|TTFT
含并行重叠|Includes overlapping intervals
其余|Other
扣除已知时段后的剩余时间，可能包含模型生成、思考、等待及未计时的活动。|Time left after measured intervals. May include generation, reasoning, waits and unmeasured activity.
本轮推理|This turn · Reasoning
上轮推理|Last turn · Reasoning
平均首 Token 延迟|Mean TTFT
本轮首 Token 延迟|This turn TTFT
上轮首 Token 延迟|Last turn TTFT
累计工具用时|Session tool time
累计工具用时 · 部分|Tool time · Partial
已合并重叠区间，已计时 {0}/{1} 次调用。|Overlaps merged. Timed {0}/{1} calls.
主会话累计 API 估算|Main session API estimate
主会话累计 API 估算 · 部分|Main session API estimate · Partial
跨档位|Mixed efforts
通过本机 CLI 核对本会话历史耗时|Check this session’s times with local CLI
正在核对历史耗时…|Checking turn times…
已核对历史耗时|Turn times checked
历史核对不可用，沿用本机记录|Check unavailable. Using local records.
查看模型切换对比 ›|Compare model changes ›
均 |Avg\x20
超出图表上限|Above chart range
上轮首 Token |Last turn TTFT\x20
动态|Dynamic
仅上轮|Last turn
模型与档位切换 · {0} 次|Model and effort changes · {0}
最近一次切换前后的缓存命中率变化|Cache hit rate change across the latest switch
等待新的用量上报，可能仍在思考或执行工具。|Waiting for usage. Reasoning or a tool may still be running.
首 Token · 近 {0} 轮有效 {1}|TTFT · {1} of last {0}
查看速度计算方法|How speed is calculated
同响应流式计时|Measured using the response’s stream clock
请求全程均速 · 缺少可靠的流式计时|Full request average · No reliable stream timing
轮级均速 · 未上报同一请求的流式起止时间|Turn average · No per-request stream timestamps
// agent-overview.js
子智能体 · {0} 个|Subagents · {0}
 · Token 占比 {0}| · Token share {0}
1 次响应|1 response
{0} 次响应|{0} responses
API 估算 {0}|API estimate {0}
{0} 份子智能体日志未能核实。| Unverified subagent logs · {0}.
已排除 {0} 份系统辅助或其他代理日志。| Excluded logs from system helpers or other agents · {0}.
格式不支持，跳过 {0} 份日志。| Unsupported log formats skipped · {0}.
无法读取或核实，跳过 {0} 份日志。| Unreadable or unverified logs skipped · {0}.
达到扫描上限，跳过 {0} 份日志。| Logs skipped due to scan limits · {0}.
{0} 个会话的记录不完整。| Conversations with incomplete records · {0}.
另跳过 {0} 份日志。| Other logs skipped · {0}.
运行中|Running
{0} 个运行中|{0} running
已关闭「包含子智能体」。|Include subagents is off.
跨会话读取已关闭，无法查看子智能体窗口。|Cross-session access is off. Subagent windows are unavailable.
前往隐私设置 ›|Privacy settings ›
查看明细 ›|View details ›
查看各级子智能体，沿用明细页的独立筛选。|View all levels of subagents with the filters on the details page.
查看直接子智能体窗口 ›|View direct subagent windows ›
无匹配的子智能体响应|No matching subagent responses
按会话来源拆分用量|Usage by session source
主会话|Main sessions
子智能体|Subagents
筛选范围内无可核实的响应|No verified responses match the filters
（部分）| (partial)
 · 标准价估算，不代表订阅扣款| · Estimated at standard rates. Subscription charges may differ.
按响应时间汇总本机对话，含归档。|All sessions on this device, including archives, by response time.
按响应时间统计当前会话。|Current session by response time.
包含可核实的各级子智能体用量。| Includes verified usage from all levels of subagents.
未计入子智能体的独立用量。| Excludes separate subagent usage.

// compaction-ui.js
上下文占用 {0}% · 已达到自定义提醒值 {1}%|Context used {0}% · Reached your {1}% alert threshold
第 {0} 次 · {1}|#{0} · {1}
 · 窗口 {0}| · Window {0}
距上次 {0}|Interval {0}
最近 {0} 次变化量|Recent changes · {0}
第 {0} 次，{1}，{2}，|Compaction {0}, {1}, {2},\x20
变化 {0}|Change {0}
已确认 {0} 次 · {1}|Confirmed {0} · {1}
原始标志 {0} 条 · 未确认 {1} 条 · 忽略 {2} 条|Markers {0} · Unconfirmed {1} · Ignored {2}
压缩记录|Compaction history
净增|Net increase
无变化|No change
手动|Manual
自动|Automatic
方式未知|Unknown method
 分| min
等待压缩后的首次可靠上报|Waiting for the first reliable report after compaction
缺少可靠的压缩前上报|No reliable report before compaction
缺少可靠的压缩后上报|No reliable report after compaction
模型变化或无法核实，无法比较|Cannot compare. The model changed or could not be verified.
上下文窗口变化或缺失，无法比较|Cannot compare. The context window changed or is missing.
上报顺序异常，无法比较|Cannot compare reports that arrived out of order
采样中断，无法比较|A gap in sampling prevents comparison
压缩前|Before
压缩后|After
变化量|Change
仅最近响应相符|Only the latest response matched
前后上报已配对|Before and after reports matched
Token · 按时间排列|Tokens · Chronological
缺少数据|Missing data
有待确认的记录|Unconfirmed events
暂无记录|No records
变化量为后值减前值，可能包含新增输入。缺测显示为 —。|Change is the later value minus the earlier one and may include new input. A dash (—) means data is missing.
尚未识别本地会话。|Local session not yet identified.
等待本会话统计。|Waiting for session statistics.
已有压缩标志，证据不足以确认次数。|Compaction markers found, but the count cannot be verified.
当前会话暂无已确认的压缩记录。|No confirmed compactions in this session.
采样说明|Sampling details

// context-ui.js
上下文窗口，已使用 {0}|Context window, {0} used
子智能体 {0}|Subagent {0}
累计 {0}|Total {0}
可核对的独立响应合计 {0}|Verified separate responses total {0}
缓存 {0}|Cached {0}
响应 {0} 次|Responses {0}
工具调用 {0} 次|Tool calls {0}
分类估算|Estimates
较上次 {0}|Change {0}
与上一次配对响应相比，当前窗口占用的 Token 变化。|Change in tokens occupying this window since the previous paired response.
自定义提醒 |Your alert at\x20
自定义预警 |Your warning at\x20
缓存命中率按所选范围的输入 Token 计算。缓存复用不会释放上下文。|Cache hit rate uses input tokens in the selected scope. Reuse does not free context space.
查看分类估算方法|How we estimate categories
构成|Breakdown
 · 换任务时可新开会话| · Start a new conversation for a new task
压缩|Compactions
占用构成|Share of used context
对话消息|Messages
工具与返回|Tools & results
指令与配置|Instructions & settings
推理过程|Reasoning
已超窗口上限|Over capacity
提醒阈值 |Reminder at\x20
上下文即将满载|Context nearly full
空间偏紧|Low on space
查看全部|View all
复制 /compact|Copy /compact
只复制命令，不会发送或替换草稿。|Copies the command without sending it or replacing your draft.
建议发送 /compact 或新开会话继续|Send /compact or start a new conversation
可检查模型切换、上下文改写或较长间隔|Check for a model change, rewritten context or a long pause
压缩已完成，等待新的上下文用量。|Compaction complete. Waiting for updated context usage.
消息|Messages
用户消息|User messages
模型输出（含调用）|Output incl. calls
系统提示|System prompt
开发者指令|Developer
运行环境|Environment
工具|Tools
系统工具定义|Tool definitions
工具返回|Tool results
子智能体消息|Subagent messages
技能|Skills
规则|Rules
插件|Plugins
MCP 工具定义|MCP tool definitions
推理|Reasoning
其他上下文|Other context
已占上下文|Context used
剩余空间|Available
各子智能体独立统计，累计用量不并入主窗口。状态为最近一次记录。|Each subagent has its own usage and last reported status. Its total is separate from the main context window.
已启动|Started
已完成|Completed
已中止|Aborted
失败|Failed
状态未知|Unknown status
指派 |Assigned\x20
指派模型，等待响应|Assigned model, awaiting response
最近响应模型|Latest response model
等待窗口上报|Waiting for context data
上次 |Previous\x20
未收到配对的窗口数据|No matching context window data
该子智能体的累计 API 估算，按各响应所用模型计价。|Total API estimate for this subagent, using the model for each response.
查看响应和工具调用次数|Show response and tool call counts
查看响应次数|Show response count
工具调用 —|Tool calls —
缺少独立起点，仅统计本线程首次上报后可核实的调用。|No independent start point. Only verified calls after the first session report are counted.
缺少可核实的完整调用记录。|A complete call history could not be verified.
正在读取子智能体用量…|Reading subagent usage…
会话输入|Session input
看本次|Latest
看会话|Session
工具调用 至少 {0} 次|Tool calls ≥ {0}

// model-cache-ui.js
第 {0} 次 · {1} · {2}|#{0} · {1} · {2}
命中率变化 {0}|Hit rate change {0}
 · 间隔 {0}| · Gap {0}
设置依据　{0}|Settings evidence · {0}
可选择最近 {0} 次切换。|Latest switches available for comparison · {0}.
{0}设置 {1}|{0} settings · {1}
同模型首次请求 {0}|First matching request {0}
模型与档位 · {0} 次变化 · 整个会话|Model and effort changes · {0} · Full session
已排除 {0} 条（含冲突 {1} 条）|Excluded {0} (including {1} conflicts)
时间或记录缺失 {0} 条|Missing timestamp or record · {0}
模型与档位变化及设置记录|Model and effort changes and settings
仅换模型|Model only
仅调档位|Effort only
上一次变化|Previous change
下一次变化|Next change
用量按「{0}」统计，速度取各自所在整轮。|Usage · {0}. Speed is measured over each full turn.
同轮变化，无法分别测速。|One turn, no separate speeds.
模型变化|Model changed
档位变化|Effort changed
模型与档位变化|Model and effort changed
缓存输入|Cached input
Token 合计|Total tokens
 个百分点| pp
档位未知|Unknown effort
用量与上下文对比|Usage and context comparison
用量|Usage
切换前|Before
切换后|After
上报上下文|Context used
窗口容量|Window size
上报时间|Reported
按请求时间选择变化|Select a change by request time
用量口径|Usage scope
单次响应|Response
当轮累计|Turn total
会话累计|Session total
同轮|Same turn
跨轮|Across turns
跨压缩或窗口标志|Compaction or window marker between reports
窗口容量变化|Window size changed
上下文推理计入口径变化|Reasoning counted differently in context
间隔达到 30 分钟|At least 30 minutes apart
同轮多模型|Multiple models in one turn
设置与请求证据冲突|Settings conflict with request data
档位证据不足|Effort unverified
上下文或容量缺测|Missing context usage or capacity
仅最近响应吻合|Only the latest response matched
缓存或用量缺报|Missing cache or usage data
输入为零|Zero input
轮次|Turn
设置未知|Unknown settings
未读到带时间的设置记录。|No timestamped settings found.
首次或信息补充|First or updated record
（归属受限）| (limited attribution)
未观测到同模型请求|No matching request observed
等待本会话的模型记录。|Waiting for model data from this session.
暂无模型或档位切换|No model or effort changes
设置记录与诊断 · 整个会话|Settings and diagnostics · Full session
分支会话，仅计明确归属的请求|Branched session. Only attributable requests count.
子会话|Child session

// quota-chart.js
近 24 小时|Last 24h
近 1 小时|Last hour
每日消耗|Daily usage
匀速参考|Steady pace
不到 1 秒|under 1s
读数未变|Reading unchanged
读数有波动|Readings fluctuated
观测 {0} · 读数未变|Observed over {0} · Reading unchanged
 · 有缺测| · Gaps
间隔超过 1 小时处缺测|Gaps over 1h shown as breaks
间隔超过 6 小时处缺测|Gaps over 6h shown as breaks
 · 起点推算| · Estimated start
{0} 按近期消耗，预计提前 {1} 耗尽|{0} · At the recent pace, quota may run out {1} early
日均可用按上报时剩余天数计算。预测仅参考本周期近 24 小时内的实际观测。|Daily budget uses the days left at report time. Forecasts use this cycle’s observations from the past 24 hours only.
减少 {0} 个百分点|Down {0} pp
第 {0} 次|#{0}
{0} 次观测|Samples {0}
本周期|This cycle
周期对比|Compare
图表|Chart
上周同期|Last week at the same point
较上周同期 {0} 个百分点|{0} pp vs. last week
已更新 {0}/{1} 个窗口|Updated {0} of {1} windows
CLI 默认账号 · 其他读数（不参与趋势和提醒）|Default CLI account · Other readings (excluded from trends and alerts)
上周同期暂无可比读数|No comparable reading at this point last week
额度剩余变化|Remaining quota over time
剩余变化 · 已过期|Remaining · Expired
剩余变化|Remaining
查看剩余变化|View remaining quota over time
首尾持平|No net change
正在读取本机额度记录…|Reading local quota history…
逐次查看剩余额度|Inspect quota by report
周匀速参考|Steady weekly pace
仅本周期|This cycle only
 · 剩余 | · Remaining\x20
，匀速参考 |, steady pace\x20
无法确认周期范围|Unknown cycle dates
等待包含窗口时长和重置时间的上报。|Waiting for a report with the window length and reset time.
所选范围内暂无观测|No samples in this range
此窗口已过期，等待新周期上报。|This window has expired. Waiting for a new cycle.
无观测|No data
样本不足|Too little data
等待新的额度上报。|Waiting for a new quota report.
暂无可对比的历史周期|No past cycles to compare
已过期|Expired
本周期暂无带时间的上报|No timestamped reports this cycle
回升 {0} 个百分点|Up {0} pp

// quota-ui.js
依据当前会话和同周期查询，本窗口每类每周期一次。|Based on this session and matching checks. Once per alert type per cycle in this window.
快照较早|Old snapshot
近 {0}{1}|{1} over {0}
样本不足 · 仅 1 次观测|Too little data · One sample
可比样本不足|Too few comparable samples
预计仅够用 {0}|About {0} left at this pace
预计可用到重置|Likely to last until reset
建议日均 ≤ {0} 个百分点|Aim for ≤ {0} pp per day
日均可用约 {0} 个百分点|≈ {0} pp per day
约为当前速率的 {0}%|About {0}% of current pace
快照较早，等待会话上报|Old snapshot · Waiting for a session report
可手动刷新或等待会话上报|Refresh manually or wait for a session report
刷新会联网，CLI 默认账号可能与会话不同|Refresh goes online. The default CLI account may differ from this session’s.
CLI 与会话周期或套餐不同，分开展示|CLI and session cycles or plans differ. Balances shown separately.
等待会话上报后显示趋势|Waiting for a session report to show trends
本机记录|Device records
 · 可能含多账号| · May include multiple accounts
按限制类型、套餐、周期和重置时刻匹配。可在设置 → 功能关闭本机历史。|Matched by limit type, plan, cycle and reset time. Disable device history in Settings → Features.
本周期本机 Token 用量 ›|Device token usage this cycle ›
本周期当前会话 Token 用量 ›|Session token usage this cycle ›
浏览器账号可能不同|Browser account may differ
历史周期|Past cycles
历史仅含部分观测，缺少上次重置时按周期推算起点。同期对比仅限起点已确认的相邻两周，取上周此时前后 30 分钟内最近的观测。|History is partial. Missing start times are estimated. Comparisons require confirmed weekly boundaries and use the closest sample within 30 minutes of a week earlier.
额度统计说明|How quota is calculated
不计跨日间隔，缺测不按零消耗计算。|Overnight gaps excluded. Missing usage stays unknown.
每日消耗计算方法|How daily usage is measured
按本地日期比较当天首末观测。|Compares the first and last samples of each local day.
收到数据后自动更新。|Updates automatically when data arrives.
额度来源|Quota source
CLI 默认账号|Default CLI account
近 {0} 消耗 {1}|Used {1} in the last {0}
领先匀速 +{0}%|+{0}% ahead of pace
落后匀速 {0}%|{0}% behind pace
当前日均消耗 {0}%|Current pace {0}%/day
查看中|Selected
{0}额度|{0} quota
剩余 ≤ {0}%|Remaining ≤ {0}%
{0} 按本轮均速，预计提前 {1} 耗尽|{0} · At this cycle’s average rate, quota may run out {1} early
上次剩余 {0}|Last remaining {0}
已用 {0}|Used {0}
{0}剩余|{0} remaining
按上报时刻计算的匀速参考剩余 {0}%|At a steady pace, {0}% would remain at the time of the report
低额提醒阈值 {0}%|Alert threshold {0}%
{0}，已保留之前的数据。|{0}. Previous data kept.
周额度|Weekly quota
无法核实官方 CLI 或默认配置目录|Could not verify the official CLI or default settings folder
默认账号没有返回额度窗口|The default account returned no quota windows
额度查询超时|Quota request timed out
请稍等几秒再刷新|Wait a few seconds before refreshing
无法识别额度数据|Unrecognized quota data
查询已取消|Request canceled
查询失败，请检查 Codex 登录状态和网络|Request failed. Check your Codex sign-in and network
低额度提醒阈值|Low quota threshold
到达重置时间|At reset time
周额度预计提前耗尽|Weekly quota may run out early
 · 7 天| · 7 days
已到重置时间，等待新上报|Reset due. Waiting for a new report.
原重置时间|Previous reset
常规使用受限|Standard use restricted
额度用尽|Exhausted
额度偏低|Low quota
周期刚开始|New cycle
最后一天|Last day
近期消耗偏快|Over budget recently
近期在预算内|Within budget recently
同期预算约 {0} 个百分点|Budget for that span ≈ {0} pp
比匀速参考多 {0} 个百分点|{0} pp above steady pace
比匀速参考少 {0} 个百分点|{0} pp below steady pace
接近匀速参考|Near steady pace
余量较少|Low balance
服务端报告常规使用受限|Server reports restricted standard use
距重置|Resets in
重置时间|Reset time
返回账号额度|Back to quota
设置额度提醒|Quota alert settings
无到期日|No expiry date
有效期暂无法确认|Expiry could not be confirmed
正在查询…|Checking…
刷新额度|Refresh quota
用本机官方 Codex 查询默认账号，不会发送会话内容|Check the default account through the local Codex CLI. No session content is sent.
本机历史读取失败，已保留现有上报。|Could not read local history. Existing reports kept.
查看哪个额度窗口|Select a quota window
当前会话记录|Current session records
本机记录不完整|Incomplete local history
正在汇总本机同周期记录…|Reading local records for this cycle…
存在多个周额度周期，无法确定用量范围。|Multiple weekly cycles found. The usage period is unclear.
暂无有效周额度周期。|No valid weekly cycle.

// release-ui.js
{0} {1}？完全退出客户端和托盘后，下次通过增强入口启动时生效。|{0} {1}? Fully quit the client and tray app. The change takes effect on the next enhanced launch.
已安排 {0}。完全退出客户端和托盘后，再通过增强入口启动即可生效。|Scheduled {0}. Fully quit the client and tray app, then use the enhanced launcher.
{0} 已就绪。确认安装后，下次通过增强入口启动时生效。|{0} is ready. Confirm to install on the next enhanced launch.
已忽略 {0} 的自动提醒，仍可手动更新。|Automatic alerts for {0} are off. You can still update manually.
下次启动安装 {0}|Install {0} on next launch
恢复 {0}|Restore {0}
自动检查更新|Check automatically
自动下载更新|Download automatically
自动更新|Update automatically
有更新|Update
安装 {0}|Install {0}
安装 {0}？更新页将自动收起并应用新版，无需重启 Codex。|Install {0}? The update panel will close automatically to apply the update without restarting Codex.
等待应用|Ready to apply
后台组件更新|Background component update
DexGraft 已更新至 v{0}|DexGraft updated to v{0}
暂时无法应用更新，将在下次增强启动时重试。|Could not apply the update now. DexGraft will retry on the next enhanced launch.
更改更新选项不会取消已安排的安装或回退。|Changing preferences keeps the scheduled install or rollback.
即将自动收起更新页并应用 {0}。如有未保存的设置，请先处理。|The update panel will close to apply {0}. Finish any unsaved edits first.
确认安装后将自动应用，无需重启 Codex。|Confirm installation to apply the update automatically without restarting Codex.
随自动更新开启。关闭此项也会关闭自动更新。|Enabled by automatic updates. Turning this off also disables automatic updates.
已暂停。重新开启自动检查后恢复下载。|Paused. Downloads resume when you turn automatic checks back on.
重新读取状态|Reload status
重试检查|Retry check
新版本可用，已下载的 {0} 仍可安装。|A newer version is available. You can still install the downloaded {0}.
提醒已暂停，仍可手动安装。|Alerts are paused. You can still install manually.
检查更新|Check for updates
适配器|Adapter
运行中的适配器|Running adapter
已安装的适配器|Installed adapter
最新适配器|Latest adapter
正在运行|Running
本机安装|Installed
最新版本|Latest
更新包下载进度|Update download progress
下载更新|Download update
下次启动安装|Install on next launch
24 小时后提醒|Remind me in 24 hours
忽略此版本|Skip this version
恢复上一版|Restore previous version
确认|Confirm
取消|Cancel
更新日志|Release notes
更新渠道|Update channel
稳定版 Stable|Stable
测试版 Beta|Beta
安装版|Installed edition
便携版|Portable edition
更新方式|Update type
适配器详情|Adapter details
更新策略|Update policy
仅检查|Check only
自动下载|Auto-download
点击「检查更新」时连接 GitHub。|Connects to GitHub when you check for updates.
同一主版本内自动安装，立即或下次启动生效。|Updates within this major version apply immediately or at next launch.
自动下载已暂停。恢复下载不会恢复安装。|Downloads are paused. Resuming them leaves automatic installation off.
保留了历史安装选项。仅明确选择自动更新才会启用。|Saved install choice is inactive. Select automatic updates to enable it.
恢复自动下载|Resume downloads
适配器增量包|Adapter only
完整更新包|Full package
发布于 {0}|Published {0}
上次更新启动未确认，已恢复上一版。|The last update did not confirm startup. The previous version was restored.
上次更新验证或切换失败，已保留原版本。|The last update failed verification or installation. Your original version was kept.
需手动更新|Manual update required
恢复至|Restore
旧版不支持自选尺寸。到「个性化」将可可尺寸恢复标准，保存后再回退。|Custom sizes are unsupported. In Personalization, set Keke size to Standard and wait for the save.
安装|Install
确认恢复|Confirm restore
旧版不支持可可偏好。到「个性化」开启可可、关闭可可减少动画并将尺寸恢复标准，保存后再回退。|Keke preferences are unsupported. In Personalization, enable Keke, turn off Reduce Keke motion and set size to Standard. Wait for the save.
旧版不支持趣味思考偏好。请先导出偏好，搜索「趣味思考」并恢复匹配项，等待保存后再回退。|The older version cannot read Playful thinking. Export preferences, search for Playful thinking and choose Reset matches. Wait for the save.
确认安装|Confirm install
此版本需要新的安装器，原安装保持不变。|This version needs a new installer. Your current installation is unchanged.
版本状态已变化，请重新打开本页核对。|Version information changed. Reopen this page to review it.
更新包未通过验证，已停止安装。|Update verification failed. Installation stopped.
取消本次安装|Cancel installation
取消下载|Cancel download
下载已取消|Download canceled
取消安装 {0}|Cancel installation of {0}
已取消本次安装，下载包已保留。|Installation canceled. The download is still available.
已暂停 {0} 的自动安装，仍可手动安装。|Automatic installation of {0} is paused. You can still install it manually.
回退会保留已写入 Codex 的对话设置。|Rollback keeps the chat settings saved to Codex.
更新版本启动失败，已恢复上一版。|The update failed to start. The previous version was restored.
GitHub 拒绝了访问，请稍后重试或检查网络代理。|GitHub denied access. Try again later or check your proxy.
请求过于频繁，请稍后重试。|Too many requests. Try again later.
上次检查失败|Last check failed
{0} 检查失败|Check failed at {0}
显示 {0} 的结果|Showing results from {0}
最早 {0} 自动重试|Automatic retry no earlier than {0}
连接失败，请检查网络和系统代理后重试。|Connection failed. Check your network and system proxy, then try again.
另一项维护操作正在进行，请稍后重试。|Maintenance in progress. Try again later.
当前从源码启动，请使用安装版或便携版更新。|Running from source. Use an installed or portable build to update.
无法完成操作。请重试，或在维护工具中检查。|Could not complete the action. Retry or check the maintenance tool.
尚未检查|Not checked yet
读取中…|Loading…
正在下载并验证…|Downloading and verifying…
正在检查…|Checking…
源码运行|Running from source
请使用安装版或便携版管理更新。|Use an installed or portable build to manage updates.
操作未完成|Action incomplete
重新应用|Retry now
更新尚未应用|Update not applied
请先保存设置并关闭其他面板。|Save your settings and close other panels first.\x20
后台交接超时。|The background handoff timed out.\x20
更新交接未完成。|The update handoff did not finish.\x20
可重新应用，或在下次增强启动时安装。|Retry now or install at the next enhanced launch.
等待重启|Restart required
更新源未配置|Update source unavailable
已下载并验证|Downloaded and verified
有新版本|Update available
已暂停本次版本提醒。|Alerts for this version are paused.
当前渠道暂无发布|No releases on this channel
已是最新版本|Up to date
当前渠道没有更高版本|No newer version on this channel
已下载 |Downloaded\x20
上次检查  {0}|Last checked  {0}
编辑 Codex 用户配置（config.toml）。清空并保存可移除覆盖。|Edit config.toml. Clear a field and save to remove its override.
快速填入草稿|Draft presets
按模型容量设置，不改变自动压缩阈值。|Stay within model capacity. The auto-compaction threshold stays unchanged.
达到阈值时，Codex 尝试压缩上下文。|Codex tries to compact context at this threshold.
不含主智能体。提高并发可能增加用量。|Excludes the primary agent. Higher limits may increase usage.
对话设置尚未保存，关闭将放弃草稿。|Unsaved chat settings. Closing discards the draft.
每行最多 48 字符|Up to 48 characters per line
增强启动、打开本页、切换渠道及后台约每 12 小时检查一次。|Checks at enhanced startup, on opening this page or changing channels, and about every 12 hours.
自动检查、下载并验证，同一主版本内自动安装。|Checks, downloads and verifies updates. Installs within the same major version.
自动下载并验证，确认后安装。|Downloads and verifies automatically. Confirm to install.
切换会清除待安装的下载包，不会自动降级。|Switching discards staged downloads without downgrading.
更新说明|About updates
GitHub 更新包在安装前验证签名和文件。更新设置仅存本机，不随偏好导出。|DexGraft verifies GitHub package signatures and files before installation. Update settings stay local and are excluded from exports.
旧版不支持独立币种，统计可能暂停。请先保存偏好 JSON，将预算和月费改为报表币种，空金额的币种恢复默认，等候保存再回退。|Older versions cannot read independent currencies and may pause statistics. Save a preference JSON file, match the budget and fee to the report currency, and reset currencies for blank amounts to their defaults. Wait for the save before rolling back.
发布信息|Release details
`);
}

// Keep all localized rollback messages and status descriptions together.
// Display text never controls the availability of an update action.
function rollbackWarning(to) {
  let text=' '+tr('回退会保留已写入 Codex 的对话设置。');
  if (/^1\.0\.0(?:-|$)/.test(to) && thinkingFields.some(k=>prefs[k]!==options.defaults[k]))
    text+=' '+tr('旧版不支持趣味思考偏好。请先导出偏好，搜索「趣味思考」并恢复匹配项，等待保存后再回退。');
  if (/^1\.(?:0\.\d+|1\.0)(?:-|$)/.test(to) && prefs.agentLive===false)
    text+=' '+tr('旧版不识别右栏状态设置。请先重新开启「子智能体实时状态」并等候保存完成。');
  if (/^(?:0\.\d+\.\d+|1\.(?:[0-3]\.\d+|4\.[01]))(?:-|$)/.test(to) &&
      options.uxKeys?.some(k=>prefs[k]!==options.defaults[k]))
    text+=' '+tr('旧版维护工具不识别新版偏好文件。建议先恢复 v1.5 新增的外观、快捷键、预算和提醒等偏好的默认值，等待保存完成后再回退。');
  if (/^(?:0\.\d+\.\d+|1\.[0-6]\.\d+)(?:-|$)/.test(to) &&
      (prefs.keke===false || prefs.kekeReduced===true || (prefs.kekeSize && prefs.kekeSize!=='standard')))
    text+=' '+tr('旧版不支持可可偏好。到「个性化」开启可可、关闭可可减少动画并将尺寸恢复标准，保存后再回退。');
  if (/^1\.7\.0(?:-|$)/.test(to) && prefs.kekeSize && prefs.kekeSize!=='standard')
    text+=' '+tr('旧版不支持自选尺寸。到「个性化」将可可尺寸恢复标准，保存后再回退。');
  if (/^(?:0\.\d+\.\d+|1\.(?:[0-7]\.\d+|8\.[01]))(?:-|$)/.test(to) &&
      Object.entries(amountUnits).some(([amount,unit])=>unit in prefs &&
        prefs[unit]!== (prefs[amount]?prefs.currency:options.defaults[unit])))
    text+=' '+tr('旧版不支持独立币种，统计可能暂停。请先保存偏好 JSON，将预算和月费改为报表币种，空金额的币种恢复默认，等候保存再回退。');
  return text;
}

function releaseStatus(info,{busy,loaded,configured,error,waiting,ready,stillDownloading,expired,canDownload,canReload}) {
  function failure(code) {
    if (code==='UPDATE_NATIVE_REQUIRED') return tr('此版本需要新的安装器，原安装保持不变。');
    if (/STATE_CHANGED|UPDATE_CHANGED|RESTART_REQUIRED/.test(code)) return tr('版本状态已变化，请重新打开本页核对。');
    if (/SIGNATURE|DIGEST|HASH|SHA256|VERIFY|KEY|MANIFEST|INTEGRITY/.test(code)) return tr('更新包未通过验证，已停止安装。');
    if (/HTTP_403/.test(code)) return tr('GitHub 拒绝了访问，请稍后重试或检查网络代理。');
    if (/RATE_LIMIT|HTTP_429/.test(code)) return tr('请求过于频繁，请稍后重试。');
    if (/PROXY|HTTP_407/.test(code)) return tr('请检查系统代理。需要认证时请设置 HTTPS_PROXY。');
    if (/NETWORK|HTTP|TIMEOUT|CONNECT|TLS|DNS/.test(code)) return tr('连接失败，请检查网络和系统代理后重试。');
    if (/LOCK|BUSY/.test(code)) return tr('另一项维护操作正在进行，请稍后重试。');
    if (/NOT_MANAGED|UNMANAGED/.test(code)) return tr('当前从源码启动，请使用安装版或便携版更新。');
    return tr('无法完成操作。请重试，或在维护工具中检查。');
  }
  let label=tr('尚未检查'), explanation='';
  if (!loaded || busy==='status') label=tr('读取中…');
  else if (busy) {
    label=stillDownloading?tr('正在下载并验证…'):['auto','check'].includes(busy)?tr('正在检查…'):tr('正在保存…');
  } else if (info.status==='cancelled') label=tr('下载已取消');
  else if (info.error==='UNMANAGED') {
    label=tr('源码运行');
    explanation=tr('请使用安装版或便携版管理更新。');
  } else if (error) {
    label=tr('操作未完成');
    explanation=failure(info.error||'')+(info.error?' ('+info.error+')':'');
  } else if (waiting && info.livePending) {
    label=tr('等待应用');
    explanation=tr`即将自动收起更新页并应用 ${waiting}。如有未保存的设置，请先处理。`;
  } else if (waiting && info.liveIssue) {
    label=tr('更新尚未应用');
    explanation=(info.liveIssue==='PAGE_BUSY'?tr('请先保存设置并关闭其他面板。'):
      info.liveIssue==='TIMEOUT'?tr('后台交接超时。'):tr('更新交接未完成。'))+
      tr('可重新应用，或在下次增强启动时安装。')+' ('+info.liveIssue+')';
  } else if (waiting) {
    label=tr('等待重启');
    explanation=tr`已安排 ${waiting}。完全退出客户端和托盘后，再通过增强入口启动即可生效。`;
  } else if (!configured) {
    label=tr('更新源未配置');
  } else if (ready) {
    label=tr('已下载并验证');
    if (info.ignored===info.downloaded) explanation=tr`已忽略 ${info.downloaded} 的自动提醒，仍可手动更新。`;
    else if (info.notify===false && info.available && info.held!==info.downloaded && !info.failedAt)
      explanation=tr('提醒已暂停，仍可手动安装。');
    else explanation=canReload()?tr('确认安装后将自动应用，无需重启 Codex。'):tr`${info.downloaded} 已就绪。确认安装后，下次通过增强入口启动时生效。`;
  } else if (info.failedAt) {
    label=tr('上次检查失败');
  } else if (info.manualOnly && info.latest && info.status!=='current') {
    label=tr('需手动更新');
    explanation=tr`v${info.latest} 没有可验证的签名清单。请前往 GitHub Releases 手动下载安装包，或等待下一次签名发布。`;
  } else if (canDownload) {
    label=tr('有新版本');
    if (info.ignored===info.latest) explanation=tr`已忽略 ${info.latest} 的自动提醒，仍可手动更新。`;
    else if (info.notify===false) explanation=tr('已暂停本次版本提醒。');
    else if (info.downloaded) explanation=tr`新版本可用，已下载的 ${info.downloaded} 仍可安装。`;
  } else if (info.status==='no-release') label=tr('当前渠道暂无发布');
  else if (info.status==='current') label=info.latest && info.latest!==info.current?tr('当前渠道没有更高版本'):tr('已是最新版本');
  if(!busy&&!error&&!waiting&&!info.downloaded&&['BOOT_REVERTED','UNCONFIRMED_BOOT','BOOT_FAILED'].includes(info.last))
    explanation=info.last==='BOOT_FAILED'?tr('更新版本启动失败，已恢复上一版。'):tr('上次更新启动未确认，已恢复上一版。');
  if(!busy&&!error&&!waiting&&info.held&&info.held===(ready?info.downloaded:info.latest)){
    if(info.last==='INSTALL_CANCELLED'&&info.downloaded===info.held)explanation=tr('已取消本次安装，下载包已保留。');
    explanation+=(explanation?' ':'')+tr`已暂停 ${info.held} 的自动安装，仍可手动安装。`;
  }
  if(!busy&&!error&&!waiting&&!info.downloaded&&info.last==='UPDATE_CORRUPT')
    explanation=tr('上次更新验证或切换失败，已保留原版本。');
  if (waiting && !busy) explanation+=' '+tr('更改更新选项不会取消已安排的安装或回退。');
  if(expired && !busy && !waiting) explanation=tr('确认已超时，请重新选择操作。')+(error?' '+explanation:'');
  return {label,explanation};
}
