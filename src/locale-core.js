// English resources are keyed only by authored labels. Never translate user
// data, selector strings, command names or protocol keys.
function coreMessages() {
return messageTable(`
定位|Locate
成对恢复|Reset pair
将清空下列自定义值，请核对后确认。|Check which custom values will be cleared before confirming.
已暂停 · 待填写预算金额|Paused · Enter a budget amount
已暂停 · {0}|Paused · {0}
查看「{0}」概览时检查。近 7 天和近 30 天只作参考。|Checked in Overview for {0}. Rolling 7 and 30 days are for reference only.
本周（周一起）|This week (from Monday)
侧栏|Sidebar
快捷操作|Shortcuts
会话搭档|Companion
Codex 解析值 {0}|Resolved by Codex {0}
仅本次停用增强|Disable for this run
诊断与修复|Diagnostics and repair
备份与迁移|Backup and migration
恢复与停用|Reset and disable
重置仅影响普通偏好。解除安全模式需完全退出 Codex 后打开维护中心。|Reset affects ordinary preferences only. To exit safe mode, quit Codex completely and open Maintenance.
停用增强后仍需完全退出客户端和托盘才能关闭调试端口。|Quit Codex and its tray app to close the debugging port, even after disabling DexGraft.
确认仅本次停用增强|Confirm disabling for this run
确认停用增强并进入安全模式|Disable and enter safe mode
需开启额度窗口和用量概览。本机周期趋势可能含多账号。|Requires quota windows and usage overview. Device trends for this cycle may include multiple accounts.
已保存|Saved
只填入窗口上限和并发数，保留压缩阈值。保存后才写入。|Fill only the window and agent limits. The compaction threshold stays unchanged. Save to apply.
净减少占窗口 {0}|Net decrease · {0} of window
压缩后第 {0} 次响应达到 {1}% 预警|Response {0} reached the {1}% warning after compaction
更多筛选|More filters
{0} 个子智能体 · {1} 个模型|Subagents {0} · Models {1}
查看词库|Show phrases
收起词库|Hide phrases
配对显示|Paired value
完整|Full
只看已修改|Modified only
个性化|Personalization
当前值|Current
默认值|Default
仅列普通偏好。恢复金额时一并恢复对应币种。|Preferences only. Amounts reset together with their currencies.
没有匹配的已修改偏好|No matching modified preferences
设置自动压缩 ›|Set up auto-compaction ›
常用值|Common values
将更改 {0} 项|Changes ({0})
偏好项|Preference
原值|Current value
新值|New value
未提供，按默认规则重置|Missing · reset by import defaults
{0} 字符|{0} characters
输入无效|Invalid entry
已保存 {0} → 草稿 {1}|Saved {0} → Draft {1}
输入框预览|Composer preview
自动压缩阈值在「对话」中单独设置。|Set the auto-compaction threshold separately in Chat settings.
修正后，离开编辑框时保存。|Correct the errors and leave the field to save.
离开编辑框时保存。留空恢复内置词库。|Leave the editor to save. An empty list restores built-in phrases.
追加后 {0} 条 · 仅自定义 {1} 条。离开编辑框时保存。|Append · {0} phrases. Custom only · {1} phrases. Leave the editor to save.
已下载版本|Downloaded
待启用版本|Queued
撤销恢复|Undo reset
恢复匹配的 {0} 项|Reset matches ({0})
会话搭档可可|Keke companion
可可减少动画|Reduce Keke motion
可可尺寸|Keke size
小|Small
大|Large
本机|Device
7 天|7 days
30 天|30 days
更多|More
更多时段|More periods
请等待隐私操作完成|Wait for the privacy action to finish
版本与诊断|Versions and diagnostics
{0}说明|{0} details
请求分析|Request analysis
请求|Requests
上下文与额度|Context and quota
 · 滚动参考| · Rolling estimate
预算币种|Budget currency
月费币种|Monthly fee currency
预算与月费各自使用原币种。|Budget and monthly fee each keep their own currency.
费用预算|Cost budget
长轮次|Long turns
留空关闭|Blank to hide
请输入不超过 {0} 的正数，最多两位小数。未保存。|Enter a positive number up to {0} with at most two decimal places. Not saved.
估算费用预算提醒|Estimated cost budget alert
每日|Daily
每周|Weekly
每月|Monthly
月订阅费参考值（可选）|Monthly subscription fee (optional)
长轮次结束提醒|Notify when long turns end
最短耗时|Minimum duration
播放轻提示音|Play a soft chime
试听提示音|Preview chime
需开启输出速度，仅限本窗口跟踪的主对话轮次。|Requires output speed. Only main chat turns tracked in this window.
等待当前会话数据|Waiting for session data
请先打开有内容的本地主对话|Open a local main chat with messages first
需开启上下文圆环和侧栏提示。|Requires the context ring and sidebar previews.
侧栏悬停显示上下文占用|Show context usage on hover
设置|Settings
非输入区域和已识别的 Codex 主对话输入框可用。Alt+Shift+G 切换概览，Alt+Shift+Q 打开账号额度。有消息时可用 Alt+Shift+C 查看上下文，Alt+Shift+S 查看输出速度。输入法组字时暂停。|Works outside input fields and in the verified main Codex composer. Alt+Shift+G toggles Overview and Alt+Shift+Q opens Account quota. In chats with messages, Alt+Shift+C opens Context and Alt+Shift+S opens Output speed. Paused during text composition.
总开关|Master switch
核心监控|Core metrics
强调色|Accent color
经典蓝|Classic blue
DexGraft 靛紫|DexGraft violet
恢复默认|Reset to default
外观与密度|Appearance and density
上下文圆环|Context ring
对话|Chats
读取 Codex 配置|Read Codex settings
尚未读取|Not read yet
未设置用户值|No user value
移除用户值|Remove override
未设置|Unset
放弃草稿|Discard draft
用户值 {0}|User setting {0}
已被其他设置覆盖|Overridden by another setting
子智能体已停用|Subagents are disabled
当前会话上报 {0}|Reported by this chat {0}
已移除清空项的用户值。|Removed your overrides for cleared fields.\x20
实时摘要最多展示 12 个直接子任务|The live list shows up to 12 direct subagents
请先在「隐私与数据」确认设置，并检查本机偏好文件。|Review Privacy & data and check your local preferences file first.
估算可见输出需开启「分析上下文构成」。|Enable “Analyze context composition” for visible output estimates.
上下文窗口上限（Token）|Context window limit (tokens)
每个对话的子智能体并发上限|Concurrent subagents per chat
保存到 Codex|Save to Codex
重新读取|Reload
请输入正整数或留空。|Enter a positive whole number or leave blank.
正在保存并核验…|Saving and verifying…
正在读取 Codex 配置…|Reading Codex settings…
配置已变更，请重新读取后再编辑。|Settings changed. Reload before editing.
未能确认保存结果，请重新读取。|Could not verify the save. Reload to check.
无法读取配置，请检查 Codex 和配置文件后重试。|Could not read settings. Check Codex and the config file, then retry.
其他设置可能覆盖用户值。| Other settings may override your choices.
已保存并核验用户配置。建议重启 Codex 后新建对话。|User settings saved and verified. Restart Codex and open a new chat.
趣味思考|Playful thinking
替换「正在思考」|Replace “Thinking”
正在思考 趣味状态 词库 Thinking|Thinking playful status phrases
词库语言|Phrase language
跟随客户端|Match Codex
简体中文|Simplified Chinese
英文|English
换词间隔|Change phrase every
自定义词库|Custom phrases
使用方式|Use custom phrases
追加到内置词库|Alongside built-ins
仅使用自定义词|Custom only
效果预览|Preview
换一句|Shuffle
每行一句，留空使用内置词库|One per line. Leave blank for built-ins.
还原已保存|Restore saved phrases
已输入 {0} / 32 行 · {1} / 600 字符|{0} / 32 lines · {1} / 600 characters
概览|Overview
速度|Speed
上轮均速|Last turn avg.
额度|Quota
Token|Tokens
Token 用量|Token usage
DexGraft 设置|DexGraft settings
返回|Back
热重载|Reload
进入安全模式|Enter safe mode
功能|Features
显示|Display
提醒|Alerts
提醒不会触发自动压缩。|Alerts never start compaction.
维护|Maintenance
导出不含用量和会话正文。自定义词、预算和月费可能留在剪贴板或文件中。|Exports exclude usage and chat text. Custom phrases, budgets and fees may remain on the clipboard or in the file.
导入偏好|Import preferences
保存 JSON 文件|Save JSON file
已请求下载偏好文件。|Preference file download requested.
隐私与数据|Privacy & data
关于与更新|About & updates
重置 DexGraft 偏好|Reset DexGraft preferences
重置保留隐私、更新和 Codex 对话设置。|Reset keeps privacy, update and Codex chat settings.
DexGraft 设置 JSON|DexGraft settings JSON
粘贴偏好 JSON|Paste preferences JSON
检查导入|Review import
已选中当前偏好，可按 Ctrl+C 复制保存。|Preferences selected. Press Ctrl+C to copy them.
已应用导入的偏好。|Imported preferences applied.
上报标签|Report label
侧栏模型|Sidebar model
概览时段|Overview period
旧版不识别右栏状态设置。请先重新开启「子智能体实时状态」并等候保存完成。|Before rolling back, turn Live subagent status back on and wait for it to save. The older version cannot read this setting.
根据主会话通知估算用时|Time estimated from parent notifications
已结束|Finished
子智能体实时状态|Live subagent status
需开启「包含子智能体」和「Token 与缓存」。|Requires Include subagents and Tokens & cache.
等待中|Waiting
执行命令|Running command
调用工具|Using tool
搜索中|Searching
编辑文件|Editing files
已中断|Interrupted
包含子智能体|Include subagents
全局|Global
可比性有限|Limited comparability
条件不同时，无法判断命中率变化是否由模型或档位引起。|Different conditions make it unclear whether model or effort affected the hit rate.
固定时段|Pinned period
已固定|Pinned
回到最新|Latest
速度趋势需本轮至少 2 次有效上报。|The trend needs at least 2 valid reports in this turn.
速度趋势需同模型至少 2 个有效整轮。|The trend needs at least 2 valid turns with the same model.
方向键查看，回车或单击固定，再按一次或按 Esc 取消固定。|Use arrow keys to inspect. Press Enter or click to pin. Repeat or press Esc to unpin.
{0} · {1} 行|{0} · {1} rows
最近请求模式将改为动态估速。|Last request mode will switch to Dynamic estimate.\x20
缺少的 {0} 项将按默认规则重置。|Missing settings to reset to defaults: {0}.\x20
将更改 |Settings to change ·\x20
 项 · | ·\x20
开|On
关|Off
、|,\x20
与当前偏好相同。|No changes to current preferences.
确认导入|Confirm import
格式、版本或字段无效。当前偏好保持不变。|Invalid format, version or field. Your preferences are unchanged.
启用统计|Enable statistics
指示器配色|Indicator colors
状态色|Status colors
静谧灰|Muted gray
信息密度|Density
标准|Standard
紧凑|Compact
宽松|Relaxed
API 估算币种|API estimate currency
查看周额度周期用量 · 本机 ›|Weekly quota usage · Device ›
查看周额度周期用量 · 当前会话 ›|Weekly quota usage · This session ›
周额度周期 {0} – {1}|Weekly quota cycle {0} – {1}
报表币种 {0}|Report currency {0}
人民币 · CNY|Yuan · CNY
美元 · USD|US dollar · USD
联网更新价格与汇率|Update prices and exchange rates online
输入框上下文圆环|Context ring by the composer
输出速度 · tok/s|Output speed · tok/s
上轮均速 · tok/s|Last turn avg. · tok/s
速度显示模式|Speed display
动态估速|Dynamic estimate
可见输出估速|Visible output estimate
按近 3 秒回复的文字增量估算，不含隐藏推理和工具。优先用原生增量，缺失时用可见文字。|Estimated from reply text added over the last 3 seconds, using native updates when available or visible text otherwise. Excludes hidden reasoning and tools.
最终回复的原生内容 Token 数除以该条消息的持续时间，可能包含结尾标记。|Native content tokens divided by the duration of the final reply. The count may include a closing marker.
同模型历史|Same-model history
仅上轮均速|Last turn average only
上下文压缩分析|Context compaction
上下文占用提醒|Context usage alert
占用达到|Alert at
模型切换与缓存分析|Model changes and cache
用量概览与明细|Usage overview and details
Token 与缓存|Tokens and cache
实时查询|Live check
刚刚|Just now
{0} 分钟前|{0} min ago
额度窗口|Quota windows
额度页汇总本机同周期记录|Include device history for this quota cycle
用量范围|Usage scope
全部|All
最近响应|Latest response
本次|Latest
本轮|Turn
默认用量视角|Default usage view
自动（优先本次）|Auto (latest first)
上下文圆环或压缩分析|Context ring or compaction analysis
快照|Snapshot
会话|Session
侧栏悬停显示模型与档位|Show model and effort on sidebar hover
圆环直径|Ring diameter
圆环配色|Ring colors
青绿 · 琥珀 · 红|Jade · Amber · Red
蓝 · 橙 · 红|Blue · Orange · Red
紫 · 金 · 玫红|Violet · Gold · Rose
预警颜色起点|Warning color from
高占用颜色起点|Critical color from
备用入口位置|Fallback position
靠左|Left
靠右|Right
低额度提醒|Low quota alert
剩余量不高于|Remaining at or below
到达重置时间时提醒|Alert at reset time
周额度预计提前耗尽时提醒|Warn if weekly quota may run out early
隔离测试|Isolated test
无法识别配置，已停止读取数据。请检查 .runtime 下的偏好文件。|Could not read settings. Data access paused. Check the preference files in .runtime.
请在「功能」开启|In Features, enable\x20
或| or\x20
。|.
如需启用，请先检查「隐私与数据」|Check Privacy & data to enable this feature
检测到 |Session switches ·\x20
 次会话切换 · | ·\x20
已识别设置入口|Settings found
等待设置入口|Waiting for settings
正在保存…|Saving…
关闭|Close
确认重置 DexGraft 偏好|Confirm preference reset
时间未知|Time unknown
重置时间未知|Reset time unknown
 天后重置| d until reset
已过期，等待更新|Expired, awaiting update
 分钟后重置| min until reset
 小时 | h\x20
 天 | d\x20
 小时后重置| h until reset
周期未知|Unknown window
 天| d
 小时| h
 分钟| min
 剩余 | remaining ·\x20
 已到重置时间，等待新上报| reached reset time, awaiting a new report
主窗口|Primary
次窗口|Secondary
窗口|Window
快照已过期|Snapshot expired
剩余 |Remaining\x20
上报 |Reported\x20
已用|Used
暂未收到额度窗口数据|Waiting for quota window data
范围|Scope
输入|Input
缓存|Cached
未缓存|Uncached
输出|Output
其中推理|Reasoning
合计|Total
响应|Response
近 |Last\x20
 次响应| responses
 毫秒| ms
 秒| s
耗时含思考、工具和等待。输出含推理，可能多于可见文本。|Time includes reasoning, tools and waits. Output includes reasoning and may exceed the visible text.
上轮均速不可用|Last turn average unavailable
等待同一轮的有效输出量和完成耗时。|Waiting for valid output and completion time from the same turn.
上轮均速  |Last turn average \x20
输出 |Output\x20
（其中推理 | (reasoning\x20
）|)
整轮 |Full turn\x20
  ·  首 Token |  ·  First token\x20
模型未知|Unknown model
本轮动态均速（估）  |Current turn average (est.) \x20
计时 |Elapsed\x20
  ·  已上报 |  ·  Reported\x20
  ·  截至 |  ·  As of\x20
本轮估算|Current turn estimate
上一轮|Last turn
输出速度|Output speed
 个样本| samples
 输出 | output\x20
同模型历史暂无合格样本。|No eligible samples for this model yet.
，|,\x20
DexGraft · 请重启完整新版|DexGraft · Restart with the full update
DexGraft · 统计已暂停，请检查隐私设置|DexGraft · Statistics paused. Check privacy settings
DexGraft · 已关闭|DexGraft · Off
DexGraft · 等待会话创建|DexGraft · Waiting for session
DexGraft · 会话未识别|DexGraft · Session not found
会话 |Session\x20
DexGraft · 暂无数据|DexGraft · No data yet
上下文不可用|Context unavailable
 · 快照| · Snapshot
上下文 · |Context ·\x20
较上次 |Change since last report\x20
缓存命中 |Cache hit rate\x20
本地统计|Local statistics
当前会话|Current session
关闭此提醒|Dismiss this notification
打开{0}|Open {0}
账号额度|Account quota
查看额度详情|View quota details
等待速度数据|Waiting for speed data
查看本机统计|View device stats
查看官方消耗分析 ↗|Open official usage analytics ↗
可用重置 {0} 次|Resets available · {0}
查询有效期|Check expiry
最近到期 {0}|Next expiry · {0}
有效期至 {0}|Expires · {0}
来源不同，默认账号额度请在详情查看。|Sources differ. View default account limits in details.
当前会话 · {0}|This session · {0}
上下文 |Context\x20
打开 DexGraft 设置|Open DexGraft settings
DexGraft 上下文|DexGraft context
最近响应相符，累计值有差异。|Latest response matches, but totals differ.
上次上报后的输入尚未计入。|Input after the last report is excluded.
 用量更新于 | Usage updated at\x20
允许跨会话读取后，在上下文、速度、概览、明细和导出中纳入子智能体。|Allow cross-session access to include subagents in context, speed, overview, details and exports.
需跨会话读取，影响上下文、速度、概览、明细和导出。|Requires cross-session access. Applies to context, speed, overview, details and exports.
按本周节奏预计重置前耗尽时提醒。|Warn if this week’s pace could exhaust quota before reset.
更新设置已保存|Update preferences saved
匹配的设置|Matching settings
已保存到本机|Saved on this device
仅在本窗口生效，保存失败|Save failed. Changes apply only to this window.
快捷入口|Quick links
设置分类|Settings categories
会话统计与导出|Session stats and export
复制摘要|Copy summary
复制脱敏 Markdown 会话摘要|Copy a redacted Markdown summary of this session
关闭面板|Close panel
关闭面板 (Esc)|Close panel (Esc)
上下文窗口|Context window
已使用|Used
缓存复用|Cache reuse
未缓存输入|Uncached input
会话总计|Session total
最近响应的 Token 用量，按时间顺序为 |Recent token counts in chronological order ·\x20
已压缩 {0} 次|Compactions · {0}
已关闭|Off
等待会话创建|Waiting for session
会话未识别|Session not found
等待用量数据|Waiting for usage
暂无数据|No data yet
在「设置」的「功能」中重新启用统计。|Enable statistics in Settings → Features.
最近命中率下降|Hit rate fell
输入增加，复用量|More input, reuse\x20
持平|unchanged
上升|up
本次未命中缓存|No cache hits this time
缓存复用量骤降|Sharp drop in cache reuse
最近两次响应命中率 |Last two hit rates\x20
 · 缓存读取 | · Cache reads\x20
 · 未缓存 | · Uncached\x20
上下文与用量已关闭|Context and usage are off
搜索设置 (/)|Search settings (/)
搜索设置|Search settings
清除搜索|Clear search
恢复本组|Reset group
高级|Advanced
本轮动态均速 同模型历史 上轮均速|current turn estimate history same model last average speed
人民币 美元 币种 货币 CNY USD RMB 价格 API 费用 成本 估价|yuan dollar currency CNY USD RMB price API fees cost estimate
联网更新 公开价格 汇率 API 费用 离线|online update public prices exchange rates api cost offline
高级 备用入口位置|advanced fallback position
圆环 颜色 配色|ring color palette
圆环 大小 直径|ring size diameter
圆环 颜色 阈值|ring color threshold
未找到设置|No settings found
配置 导出 导入 JSON 恢复 默认 安全模式 诊断 热重载 移除组件|configuration export import JSON reset defaults safe mode diagnostics reload remove widget
隐私 数据 权限 缓存 期限 联网 跨会话 上下文构成 语言 privacy English language|privacy data permission cache retention network cross-session context composition language english chinese 中文 语言
版本 检查更新 自动下载 自动安装 回滚 渠道 稳定版 测试版 stable beta release|version update check automatic download install rollback channel stable beta release
未知模型|Unknown model
Codex 会话摘要（|Codex session summary (
总 Token |Total tokens\x20
 · 输出 | · Output\x20
本轮估 ≈|Current turn est. ≈
上轮 |Last turn\x20
已复制|Copied
无法访问剪贴板|Clipboard unavailable
会话统计|Session stats
已计价 {0} / {1} 次|Priced {0} / {1} responses
 API 估算| API estimate
 · 部分| · Partial
 · OpenAI 标准价 · 非实际账单。展开用量概览查看价格与汇率。| · OpenAI standard prices. Estimates only. Open the overview for prices and exchange rates.
返回浮窗|Back to popover
DexGraft 页面|DexGraft pages
当前会话明细|Session details
会话明细 ›|Session details ›
查看当前会话的全部统计，单独筛选或导出|View all stats for this session, filter or export
重新读取概览|Refresh overview
关闭 DexGraft (Esc)|Close DexGraft (Esc)
用量概览|Usage overview
切换报表不更改预算或月费的金额与币种。|Changing the report currency preserves budget and fee amounts and their currencies.
请在「隐私与数据」允许联网更新。|Allow online updates in Privacy & data.
关闭后停止读取数据，保留当前设置和侧栏入口。|When off, pauses data access. Preferences and the sidebar entry are kept.
仅在有消息的 Codex 主对话中显示。|Only in main Codex chats with messages.
在上下文浮窗查看输入、输出和缓存复用。|See input, output and cache reuse in the context panel.
记录压缩前后的上下文变化，缺少样本时保留空值。|Compare context before and after compaction. Missing samples stay blank.
动态模式在浮窗中单列可见输出估速。输入框先计时，收到用量后显示本轮均速。|Dynamic shows elapsed time until usage arrives, then the turn average. The popover shows the text estimate separately.
按授权汇总，本机可能含多账号。|Within your permissions. Device totals may include multiple accounts.
在会话明细中对照切换前后的用量。|Compare usage before and after a switch in session details.
查看余额、重置、趋势及用量节奏。|View remaining quota, resets, trends and pacing.
悬停或聚焦时按授权读取。|Reads permitted data on hover or focus.
静谧灰仅在达到预警阈值时突出显示颜色。|Muted gray uses color only above the warning threshold.
调整浮窗和设置列表的字号与间距。|Adjust font size and spacing in popovers and settings.
整轮耗时包含思考、工具执行与等待时间。|Turn time includes reasoning, tools and waits.
用于上下文浮窗。|For the context panel.
剩余额度达到阈值时提醒。|Warn at the remaining quota threshold.
按已上报的重置时间提醒。|Uses the reported reset time.
模型对比|Compare models
今天|Today
昨天|Yesterday
最近 24 小时|Last 24 hours
近 3 天|Last 3 days
近 7 天|Last 7 days
本周|This week
本月|This month
近 30 天|Last 30 days
本轮周限额|Weekly quota cycle
全部时间|All time
自定义日期|Custom dates
统计时段|Period
起始日期|Start date
结束日期|End date
至|to
应用|Apply
响应次数|Responses
活跃主对话|Active main chats
{0} 个主对话 · {1} 个模型|{0} main chats · {1} models
{0} 个主对话|{0} main chats
项目|Project
占比|Share
 个已识别模型| known models
已排除重复上报|Duplicate reports excluded
累计 Token|Total tokens
 输入 / | input /\x20
 输出| output
含缓存输入|Includes cached input
缓存命中率|Cache hit rate
已复用 {0}|Reused {0}
暂无可比输入|No comparable input
可比输入 |Comparable input\x20
不计作零命中|Missing data is excluded
API 估算|API estimate
 · OpenAI 标准价，不代表实际扣费| · OpenAI standard rates. Actual charges may differ.
暂无可计价响应|No responses with known prices
人民币|CNY
美元|USD
收起单价与明细|Hide price details
单价与明细|Price details
按 OpenAI API 标准单价估算，与订阅账单分开。|Estimated at standard OpenAI API rates, separate from subscription billing.
API 费用明细|API cost breakdown
更新价格与汇率|Update prices and rates
更新价格|Update prices
正在更新…|Updating…
联网更新已关闭|Online updates off
 秒后可更新| s until next update
在线|Online
内置快照|Built-in snapshot
本地缓存|Local cache
未知|Unknown
OpenAI 标准价 · |OpenAI standard prices ·\x20
（| (
单价 |Prices\x20
汇率 |Exchange rate\x20
上次更新成功 · |Last successful update ·\x20
HTTP 403，访问被拒，请检查代理|HTTP 403, access denied. Check the proxy
HTTP 407，代理需要认证|HTTP 407, proxy authentication required
域名解析失败|DNS lookup failed
请检查系统代理。需要认证时请设置 HTTPS_PROXY。|Check the system proxy. For authentication, set HTTPS_PROXY.
安全连接失败|Secure connection failed
无法连接|Connection failed
连接超时|Connection timed out
数据校验失败|Data validation failed
响应过大|Response too large
网络请求失败|Network request failed
更新失败| update failed
。沿用上方数据。|. Using the data above.
单价|Price
汇率|Exchange rate
普通输入|Regular input
缓存读取|Cache read
缓存写入|Cache write
输出（含推理）|Output incl. reasoning
其中长上下文 {0} 次|Long context · {0}
缺模型或单价 |Missing model or price ·\x20
 次未计入| excluded
缓存分项缺失或异常 |Missing or invalid cache breakdown ·\x20
 次未报告写入量，按 0 估算| missing write counts estimated as zero
模型 · 每百万 Token|Model · per 1M tokens
全部模型单价（{0}）|All model rates ({0})
仅看筛选内模型|Show only filtered models
缓存读|Read
缓存写|Write
 · 短| · Short
 · 长| · Long
按每次响应计价。分长短档的模型单次输入超过 |Rates apply per response. For tiered models, more than\x20
 Token 时，整次按长档计价。缓存写入按 30 分钟，已从普通输入中扣除。| input tokens triggers the long rate for the entire response. Cache writes use the 30-minute rate and are excluded from regular input.
按当前标准价折算，仅含文本 Token，未计工具费、加速或折扣，不代表订阅扣款。|Text tokens at current standard rates. Excludes tool fees, priority processing and discounts. Subscription charges may differ.
月|Month
天|day
15 分钟|15 min
小时|hour
费用|Cost
按本地时间分组，每格按{0}统计，颜色越鲜明用量越高。|Local time. Cell interval · {0}. More intense colors indicate higher usage.
查看当天|View day
查看当月|View month
压缩阈值高于窗口，可调整草稿或手动修改。|Threshold exceeds the window. Adjust the draft or edit it manually.
调整草稿|Adjust draft
复制偏好|Copy preferences
侧栏、额度历史和子智能体需要跨会话读取权限。|Sidebar, quota history and subagents require cross-session access.
用量明细|Usage details
压缩与速度|Compaction and speed
前一天|Previous day
后一天|Next day
双击或按 Shift+Enter|Double-click or press Shift+Enter
整个时段|Full period
每 {0}|Per {0}
本地时间，每柱按{0}统计，柱高表示用量。|Local time. Bar interval · {0}. Height indicates usage.
{0} 天有记录|Days with records · {0}
{0} 个月有记录|Months with records · {0}
当前筛选下无记录|No records for these filters
无记录|No records
Token 构成|Token breakdown
输出构成|Output breakdown
响应构成|Response breakdown
费用构成|Cost breakdown
预览 · {0}|Preview · {0}
占本期 {0}|{0} of period
返回原时段|Restore previous range
缓存估算价差|Est. cache difference
输入覆盖 {0}|Input coverage {0}
Token 覆盖 {0}|Token coverage {0}
活跃主对话 {0}|{0} active chats
本机统计 · 可能含多个账号|Device · May include multiple accounts
扫描 {0} 个主对话|Scanned {0} main chats
本地时间，周一开始自然周。近 7 天包含今天。周额度时段仅作对照，官方按 UTC 日统计。|Local time. Weeks start Monday. Last 7 days includes today. Quota periods are for comparison. Official days use UTC.
构成维度|Group by
热力图|Heatmap
所选日期|Selected date
会话来源|Session type
推理档位|Effort
缓存状态未知|Unknown cache status
未计价|Unpriced
未采集|No data
按已计价部分计算占比|Share of priced usage
核对已知子智能体|Verify known subagents
正在核对索引…|Checking index…
索引不可用，沿用本机统计|Index unavailable. Using local stats.
官方索引匹配 {0}/{1}|Index matched {0}/{1}
嵌套 {0}|{0} nested
归档 {0}|{0} archived
时段明细|Interval details
当月明细|Month details
少|Low
多|High
无样本|No sample
打开功能设置|Open Features
用量概览未启用|Overview is off
在功能设置中开启统计和用量概览。|Turn on statistics and the usage overview under Features.
统计来源|Source
所有对话|All sessions
全部模型|All models
全部档位|All efforts
全部来源|All sources
跨会话已关闭|Cross-session access off
 快照 · 正在更新…| snapshot · Updating…
 更新| updated
当前适配器仅支持近 7 天目录抽样。完全退出 Codex 并从增强入口重启后可查看完整历史。|This adapter samples only the last 7 days. Quit Codex completely and relaunch in enhanced mode for full history.
正在汇总本地用量…|Summarizing local usage…
仅在本机缓存用量记录，不保存对话正文。|Usage stays on this device. Message text is excluded from the cache.
正在读取本机会话。|Reading local sessions.
无法读取本地用量|Could not read local usage
请检查本地会话目录或稍后刷新。|Check the local session directory or try refreshing later.
暂无可确认的周限额周期|Weekly quota cycle unavailable
未找到可核实的有效周限额。请打开已上报额度的会话或选择其他时段。|No verifiable weekly quota found. Open a session with a quota report or select another period.
请先开启账号额度，或选择其他时段。|Enable account quota or select another period.
日期无效|Invalid dates
请选择有效的起止日期。|Choose a valid start and end date.
尚未选择本地会话|No local session selected
没有符合条件的响应|No matching responses
可以切换统计时段或统计来源。|Try another period or source.
按响应时间汇总本机对话，含归档，不含子智能体。|Local sessions by response time, including archives and excluding subagents.\x20
本机近 7 天目录抽样，不含归档和子智能体，不区分登录账号。|Last 7 days sampled across accounts, excluding archives and subagents.\x20
已排除 |Excluded\x20
 份子智能体日志。| subagent logs.\x20
另跳过 |Also skipped\x20
 份日志。| logs.\x20
只统计当前会话中可归属的响应。|Only responses attributable to this session are included.\x20
优先使用当前会话的周限额。允许跨会话读取时，可用同一账号的记录补充。|Uses the current session’s weekly quota first. With cross-session access, matching account reports can fill a missing cycle.
刷新失败，显示上次结果|Refresh failed. Showing the previous results.
仅部分数据|Partial data
需先开启自动检查。|Turn on automatic checks first.
正在加载…|Loading…
加载失败，重试|Loading failed. Retry
重试|Retry
剩余 {0} 秒|{0}s remaining
确认已超时，请重新选择操作。|Confirmation timed out. Select the action again.
v{0} 没有可验证的签名清单。请前往 GitHub Releases 手动下载安装包，或等待下一次签名发布。|No signed manifest could be verified for v{0}. Download the installer from GitHub Releases or wait for a signed release.
关闭将放弃尚未保存的设置。|Closing discards unsaved settings.
继续编辑|Keep editing
速度详情 ›|Speed details ›
压缩详情 ›|Compaction details ›
用量明细 ›|Usage details ›
返回上下文|Back to context
打开压缩与速度|Open compaction and speed
DexGraft，有新版本|DexGraft, update available
{0}后重置 · {1}|Resets in {0} · {1}
上次成功 {0} · 刷新失败|Last success {0} · Refresh failed
联网更新已开启|Online updates on
前往显示设置 ›|Go to Display ›
已安装版本|Installed version
`);
}
// Privacy supports a staged language before the new locale is applied.
function privacyMessages() {
  return {
    info:['统计默认读取当前会话日志，可能含正文。可在「功能」关闭。','By default, statistics read the current session log, which may contain message text. Turn off in Features.'],
    paused:['统计已暂停','Statistics paused'],
    missing:['找不到隐私设置文件。请确认并保存以下选择，恢复统计。','Your privacy settings file is missing. Review and save your choices to resume statistics.'],
    port:['调试端口允许本机程序读取或控制页面。完全退出客户端和托盘才能关闭端口。','The local debug port lets other local programs read or control the page. Quit the app and tray process to close it.'],
    content:['分析上下文构成','Analyze context composition'],
    contentInfo:['动态估速仅在内存中分析文字，结果显示在速度浮窗。','Dynamic estimate analyzes text in memory for the speed popover.'],
    history:['允许跨会话读取','Allow cross-session access'],
    historyInfo:['读取当前和归档日志，可能涉及多个账号。','Reads active and archived logs across accounts.'],
    retention:['概览与复盘缓存','Overview and review cache'],
    cache:['清除缓存会保留原会话和复盘标注。','Clearing the cache keeps original sessions and review labels.'],
    details:['缓存清理说明','Cache cleanup details'],
    time:['默认保留 7 天，从首次保存起算。过期后在运行中或下次启动清理，可从日志重建。','The default is 7 days from first save. Expired snapshots are cleared during use or at the next start. Logs can rebuild them.'],
    memory:['仅内存','Memory only'],
    remove:['保存后会清除磁盘缓存，保留原会话。','Saving clears the disk cache and keeps original sessions.'],
    price:['允许联网更新单价与汇率','Allow online prices and exchange rates'],
    priceInfo:['按需访问 OpenAI 和欧洲央行，不发送会话。','Contacts OpenAI and the ECB as needed without sending chats.'],
    priceOff:['前往「显示」开启联网更新 ›','Turn on online price updates in Display ›'],
    separate:['手动刷新额度和软件更新单独联网。','Quota refresh and software updates connect separately.'],
    apply:['保存选择','Save choices'],
    dirty:['隐私设置尚未保存，关闭将放弃。','Unsaved privacy changes. Closing discards them.'],
    discard:['还原更改','Discard changes'],
    clear:['清除概览与复盘缓存','Clear overview and review cache'],
    saving:['正在处理…','Working…'],
    saved:['已保存','Choices saved.'],
    cleared:['已清除概览与复盘缓存。','Overview and review cache cleared.'],
    failed:['操作未完成，原选择保留。请检查本地文件权限。','Could not complete this action. Existing choices were kept. Check local file permissions.'],
    'cleanup-failed':['选择已保存，但旧缓存清理未完成，请检查权限后重试。','Choices saved, but cache cleanup failed. Check permissions and try clearing it again.'],
    blocked:['无法安全读取或保存隐私设置。请检查 .runtime/privacy.json 和文件权限，然后重启。','Could not safely read or save privacy settings. Check .runtime/privacy.json and its permissions, then restart.'],
    chatDraft:['请先保存或放弃对话草稿，再切换语言。','Save or discard chat edits before changing languages.'],
    pendingEdits:['请先处理未保存的设置，再切换语言。','Finish pending edits before changing languages.'],
    language:['界面语言','Interface language']
  };
}
function settingHints() {
  const descriptions={
    sidebarContext:tr('需开启上下文圆环和侧栏提示。'),
    budgetEnabled:tr('费用预算'),
    turnDoneAlert:tr('需开启输出速度，仅限本窗口跟踪的主对话轮次。'),
    hotkeys:tr('非输入区域和已识别的 Codex 主对话输入框可用。Alt+Shift+G 切换概览，Alt+Shift+Q 打开账号额度。有消息时可用 Alt+Shift+C 查看上下文，Alt+Shift+S 查看输出速度。输入法组字时暂停。'),
    currency:tr('预算与月费各自使用原币种。'),
    priceUpdates:tr('请在「隐私与数据」允许联网更新。'),
    enabled:tr('关闭后停止读取数据，保留当前设置和侧栏入口。'),context:tr('仅在有消息的 Codex 主对话中显示。'),
    usage:tr('在上下文浮窗查看输入、输出和缓存复用。'),compaction:tr('记录压缩前后的上下文变化，缺少样本时保留空值。'),
    speed:tr('动态模式在浮窗中单列可见输出估速。输入框先计时，收到用量后显示本轮均速。'),localStats:tr('按授权汇总，本机可能含多账号。'),
    agentLive:tr('需开启「包含子智能体」和「Token 与缓存」。'),
    includeAgents:tr('需跨会话读取，影响上下文、速度、概览、明细和导出。'),
    quotaHistory:tr('需开启额度窗口和用量概览。本机周期趋势可能含多账号。'),
    paceAlert:tr('按本周节奏预计重置前耗尽时提醒。'),
    modelCache:tr('在会话明细中对照切换前后的用量。'),quota:tr('查看余额、重置、趋势及用量节奏。'),sidebar:tr('悬停或聚焦时按授权读取。'),
    indicatorTone:tr('静谧灰仅在达到预警阈值时突出显示颜色。'),density:tr('调整浮窗和设置列表的字号与间距。'),
    speedMode:tr('整轮耗时包含思考、工具执行与等待时间。'),scope:tr('用于上下文浮窗。'),
    compactAlert:tr('提醒不会触发自动压缩。'),lowAlert:tr('剩余额度达到阈值时提醒。'),resetAlert:tr('按已上报的重置时间提醒。')
  };
  for (const [k,s] of Object.entries(descriptions)) {
    const control=controls.get(k);
    if(!control) continue;
    const help=describeOption(control,k,s);
    if(['scope','compactAlert','lowAlert','resetAlert','paceAlert'].includes(k)) help.hidden=true;
  }
  // Search terms are independent of the active language and of disclosure visibility.
  return {
    folded:new Set(['hotkeys','context','usage','compaction','speed','modelCache','localStats','quota',
      'quotaHistory','includeAgents','sidebar','density','indicatorTone']),
    terms:{
      enabled:'启用统计 暂停读取 statistics pause reading',
      hotkeys:'页面内快捷键 非输入区域 主对话输入框 输入法 keyboard shortcuts hotkeys composer IME',
      context:'输入框上下文圆环 占用构成 composer context ring breakdown',
      usage:'输入 输出 缓存复用 tokens input output cache reuse',
      compaction:'压缩前后 样本 compaction samples',
      speed:'输出速度 动态模式 可见输出 整轮均速 output speed dynamic visible turn average',
      modelCache:'模型切换 缓存分析 对照 model switch cache comparison',
      localStats:'用量概览 本机对话 多账号 usage overview device accounts',
      quota:'额度 余额 重置 趋势 节奏 quota balance resets trends pacing',
      quotaHistory:'本机同周期记录 用量趋势 quota cycle history trends',
      includeAgents:'包含子智能体 跨会话读取 include subagents cross-session',
      agentLive:'子智能体实时状态 右侧摘要 用时 live subagent status elapsed',
      sidebar:'侧栏悬停 鼠标停留 键盘聚焦 模型 档位 sidebar hover focus model effort',
      sidebarContext:'侧栏上下文占用 sidebar context usage',
      indicatorTone:'指示器配色 预警阈值 muted gray indicators warning threshold',
      density:'信息密度 字号 间距 density font size spacing',
      speedMode:'整轮耗时 工具等待 speed mode reasoning tools waits',
      scope:'默认用量视角 统计范围 usage scope range',
      currency:'币种 人民币 美元 估算 currency prices estimate',
      priceUpdates:'价格 汇率 联网 离线 online price exchange rate',
      compactAlert:'实际占用提醒 context alert actual usage',
      lowAlert:'低额度 阈值 low quota threshold',resetAlert:'重置提醒 reset alert',
      paceAlert:'周额度 用量节奏 耗尽 weekly quota pace',
      budgetEnabled:'预算费用 budget alert',turnDoneAlert:'长轮次结束 long turn alerts',
      kekeSize:'可可 尺寸 大小 keke size small standard large'
    }
  };
}
