function sourcePicker(parent,roles,role,change) {
	if(!options.usageRole || !policy.history || !prefs.includeAgents || !(roles&2 || role))return;
	const box=element(parent,'select','hub-filter hub-agents');
	box.dataset.opt=box.dataset.focus='role';
	box.dataset.roles=String(roles);
	box.ariaLabel=tr('会话来源');
	for(const k of ['','main','agent']) {
		const missing=k && !(roles&(k==='agent'?2:1));
		if(missing && role!==k)continue;
		const o=element(box,'option',null,roleName(k,tr)||tr('全部来源'));
		o.value=k;o.disabled=!!missing;
	}
	box.value=role;
	box.onchange=e=>{
		if(e.isTrusted && visible(box) && policy.history && prefs.includeAgents && !hostModal() &&
			!document.hidden && !box.selectedOptions[0]?.disabled)change(box.value);
		else box.value=role;
	};
}
function createAgentOverview(showDetails) {
	if (!Object.hasOwn(prefs,'includeAgents')) return null;
	function details(line,source){
		if(source!=='thread' || kind!=='composer' || !id || !policy.history || !prefs.includeAgents)return;
		const link=btn(line,'hub-link hub-agent-details',tr('查看明细 ›'));
		link.title=tr('会话分析');
		link.dataset.opt='agent-details';
		link.onclick=e=>{if (e.isTrusted && link.isConnected) showDetails();};
	}
	function split(home,source,report,rows,total,percentage,unfiltered) {
		if(!policy.history || !prefs.includeAgents || !rows.some(r=>r.agent)) return;
		const wrap=element(home,'section','hub-agent-split');
		wrap.ariaLabel=tr('按会话来源拆分用量');
		const parent=source==='device'?tr('主会话'):tr('当前会话');
		const agents=unfiltered && report.agentCount?tr`子智能体 · ${fmt(report.agentCount)} 个`:tr('子智能体');
		for(const [child,label] of [[false,parent],[true,agents]]) {
			const t=overviewSum(rows.filter(r=>!!r.agent===child));
			const group=div(wrap,child?'hub-agent-child':'hub-agent-main');
			const line=div(group,'hub-label');
			span(line,null,label);
			if(child)details(line,source);
			if(!t.count) {
				div(group,'hub-copy',tr('筛选范围内无可核实的响应'));
				continue;
			}
			strong(line,null,tokenCount(t.total,short)).title=tokenCount(t.total);
			const share=total.total?tr` · Token 占比 ${percentage(t.total*100/total.total)}`:'';
			const text=div(group,'hub-copy',tr`${fmt(t.count)} 次响应`+share);
			if(report.pricing) {
				const part=t.priced && t.priced<t.count?tr('（部分）'):'';
				const money=span(text,null,tr`API 估算 ${priceText(t.usd,report.pricing)}`+part);
				money.title=priceCoverage(t)+tr(' · 标准价估算，不代表订阅扣款');
			}
		}
	}
	function note(report,source,role) {
		const device=source==='device';
		const gaps=report?.childrenSkipped||0, others=report?.otherAgents||0;
		const {unsupportedLogs=0,unreadableLogs=0,limitedLogs=0,partialThreads=0}=report||{};
		// A child reference can point to an already unreadable or capped file.
		// Use the scan's skipped count verbatim and never add exclusions or partial chats to it.
		const classified=unsupportedLogs+unreadableLogs+limitedLogs;
		const overlap=gaps && classified;
		const other=(report.skipped||0)-classified-gaps;
		let s=device?tr('按响应时间汇总本机对话，含归档。'):tr('按响应时间统计当前会话。');
		s+=role?roleName(role,tr)+'。':prefs.includeAgents?tr('包含可核实的各级子智能体用量。'):tr('未计入子智能体的独立用量。');
		if(gaps) s+=tr`${fmt(gaps)} 份子智能体日志未能核实。`;
		if(device && others) s+=tr`已排除 ${fmt(others)} 份系统辅助或其他代理日志。`;
		if(device && unsupportedLogs) s+=tr`格式不支持，跳过 ${fmt(unsupportedLogs)} 份日志。`;
		if(device && unreadableLogs) s+=tr`无法读取或核实，跳过 ${fmt(unreadableLogs)} 份日志。`;
		if(device && limitedLogs) s+=tr`达到扫描上限，跳过 ${fmt(limitedLogs)} 份日志。`;
		if(device && partialThreads) s+=tr`${fmt(partialThreads)} 个会话的记录不完整。`;
		if(overlap)s+=' '+tr('子智能体未核实数可能与跳过数重叠。');
		else if(other>0)s+=tr`另跳过 ${fmt(other)} 份日志。`;
		return s;
	}
	return {split,details,note};
}
