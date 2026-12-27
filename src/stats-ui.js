// Demand-driven summaries. Filters and the frozen export live in this mount only.
function summaryCard(parent,key,label,cls='') {
	const box=element(parent,'article','hub-card dg-card'+cls);
	const top=element(box,'div','hub-label',label);
	if(key)center?.icon(element(top,'span','hub-mark'),key);
	else center?.currency(top);
	return box;
}
function createStats() {
	const tab=element(nav,'button','stats-tab',tr('会话统计'));
	nav.insertBefore(tab,quotaTab);
	const pane=element(content,'section','pt-stats');
	const initial=()=>({grain:'day',from:'',to:'',model:'',effort:'',project:''});
	const units={day:tr('日'),week:tr('周'),month:tr('月')};
	const dirs={current:tr('当前目录'),other:tr('其他目录'),unknown:tr('未知目录')};
	const pct=n=>n==null?'—':n.toFixed(1)+'%';
	let query=initial(),serial=0,binding,last=null,shown=null,menu=null;
	const exporter=createExporter();
	let modelOrder='total',modelDetails=false;
	function dispose() {
		exporter.dispose();
		reset();
	}
	const enabled=()=>active() && prefs.localStats && !!id && kind==='composer';
	const selected=()=>!center?.opened() || center.sessionView('usage');
	const visible=()=>enabled() && !editing && !panel.hidden && !document.hidden && view==='stats' && selected();
	const info=(box,t)=>element(box,'div','pt-small',t);
	const button=(box,cls,title,action)=>{
		const b=element(box,'button',cls,title);
		b.onclick=e=>{if (e.isTrusted) action(b);};
		b.dataset.focus=cls;
		return b;
	};
	const key=()=>generation+'/'+epoch+'/'+id;
	let jump,pinnedPeriod,unpin,transfer='',metric='total',manual=false,position;
	function remember(requests=false){
		if(visible() && shown)position={y:panel.scrollTop,requests};
	}
	function resume(){
		if(!visible() || !position)return;
		if(!shown || shown.agentStatus==='pending'){panel.focus({preventScroll:true});return;}
		panel.scrollTop=position.y;
		if(position.requests)(pane.querySelector('.pt-requests:not([hidden])')||pane.querySelector('.pt-day')).focus({preventScroll:true});
		position=null;
	}
	function dismissTrend(e){
		if(!visible() || !pinnedPeriod || !unpin || e.altKey || e.ctrlKey || e.metaKey ||
				!e.composedPath().some(n=>n?.matches?.('.pt-trend,.pt-inspect,.pt-history')))return false;
		unpin();
		return true;
	}
	function openAgents() {
		if (!visible()) return;
		jump=key();
		focusAgents();
	}
	function focusAgents() {
		if (!jump || jump!==key() || !shown || shown.agentStatus==='pending') return;
		jump=null;
		const fold=pane.querySelector('.pt-agent-usage');
		if (fold) fold.open=true;
		const target=fold?.firstChild||pane.querySelector('.pt-agent-empty');
		if (target) {
			target.focus({preventScroll:true});
			target.scrollIntoView({block:'center'});
		}
	}
	function close() {
		if (exporter.opened()) last=null;
		exporter.close();
	}
	function reset() {
		close();
		position=pinnedPeriod=unpin=null;
		manual=false;metric='total';
		modelOrder='total';modelDetails=false;
		query=initial();transfer='';
		serial++;
		menu=shown=last=null;
		pane.replaceChildren();
	}
	function inherit(filters,message) {
		reset();binding=key();
		query={...query,...filters};transfer=message;
	}
	function update(changes) {
		if ('from' in changes && 'to' in changes) {delete query.role;delete query.slot;transfer='';}
		position=pinnedPeriod=unpin=null;
		query={...query,...changes};
		close();
		serial++;
		draw();
		notifyRunner();
	}
	function section(parent,cls,label) {
		const box=element(parent,'details',cls);
		element(box,'summary',null,label).dataset.focus=cls;
		return box;
	}
	function help(box,key,label,text,opened) {
		const {button}=infoDisclosure(box,box,label,text,{buttonClass:key,open:opened.has(key)});
		button.dataset.focus=key;
	}
	function filters(d,ready,opened) {
		let tabs=pane.querySelector('.pt-grain');
		if(!tabs){
			if(transfer)info(pane,transfer).classList.add('hub-partial','dg-badge');
			tabs=element(element(pane,'div','heading pt-toolbar'),'div','pt-grain dg-seg');
			navigateButtons(tabs,tr('统计时段'));
			for(const [grain,title] of Object.entries(units))
				button(tabs,'pt-'+grain,title,()=>{manual=true;update({grain});});
		}
		const top=tabs.parentNode;
		for(const b of tabs.children)b.ariaPressed=String(b.className==='pt-'+query.grain);
		while(tabs.nextSibling)tabs.nextSibling.remove();
		while(top.nextSibling)top.nextSibling.remove();
		if(!transfer)top.previousSibling?.remove();
		if (ready) {
			const menu=exportMenu(top,(format,trigger,direct)=>openPreview(format,ready,trigger,direct));
			menu.querySelector('.pt-markdown').textContent=tr('复制筛选结果');
			const agents=scopeLabelFor(ready,tr);
			sourcePicker(top,ready.roles,query.role||'',role=>update({role}));
			exportNotice(menu,(ready.child?tr('当前子会话'):tr('当前会话'))+' · '+agents,tr('仅含统计，不含对话正文'));
		}
		const chipSpecs=[
			query.from && ['from',tr('起日 ')+query.from],
			query.to && ['to',tr('止日 ')+query.to],
			query.model && ['model',tr('模型 ')+(query.model==='?'?tr('未知'):query.model)],
			query.effort && ['effort',tr('档位 ')+(query.effort==='?'?tr('未知'):query.effort)],
			dirs[query.project] && ['project',dirs[query.project]]
		].filter(Boolean);
		const fm=section(top,'pt-filter-menu',tr('筛选')+(chipSpecs.length?' ('+chipSpecs.length+')':''));
		if (chipSpecs.length) button(top,'pt-clear',tr('清空筛选'),()=>update({...initial(),grain:query.grain}));
		const f=element(fm,'div','pt-filters');
		function input(name,title,choices) {
			const label=element(f,'label');
			element(label,'span',null,title);
			const field=element(label,choices?'select':'input');
			field.dataset.stat=field.dataset.focus=name;
			if (choices) {
				element(field,'option',null,tr('全部')).value='';
				for(const [v,t] of choices) element(field,'option',null,t).value=v;
			} else field.type='date';
			field.value=query[name];
			field.onchange=e=>{if(e.isTrusted)update({[name]:field.value});};
		}
		const choices=(list,v)=>[...new Set([...(list||[]),...(v?[v]:[]),'?'])].map(x=>[x,x==='?'?tr('未知'):x]);
		input('from',tr('起日'));input('to',tr('止日'));
		input('model',tr('请求模型'),choices(d?.models,query.model));
		input('effort',tr('同轮档位'),choices(d?.efforts,query.effort));
		input('project',tr('工作目录'),Object.entries(dirs));
		help(fm,'pt-filter-info',tr('筛选说明'),tr('目录只表示与最近记录目录的关系。按本机时区分组，每周从周一开始。'),opened);
		if (chipSpecs.length) {
			const bar=element(pane,'div','pt-chips');
			for (const [field,label] of chipSpecs) {
				const chip=button(bar,'pt-chip',label+' ×',()=>update({[field]:''}));
				chip.title=tr`移除「${label}」筛选`;
			}
		}
	}
	function totals(d,opened) {
		const t=d.total, cards=element(pane,'div','pt-summary hub-cards');
		const card=(key,label,number,caption,raw,extra)=>{
			const box=summaryCard(cards,key,label);
			element(box,'strong','hub-number',number).title=raw;
			element(box,'div','hub-copy',caption).title=extra;
		};
		const usage=(x,f)=>tr('输入 ')+f(x.input)+tr(' · 输出 ')+f(x.output);
		card('total',tr('Token 合计'),short(t.total),usage(t,short),tokenCount(t.total),usage(t,tokenCount));
		const turns=prefs.speed && d.query.role!=='agent';
		const samples=d.agentCount?tr('主会话整轮'):tr('有效整轮');
		card('count',tr('响应次数'),fmt(t.count),turns?samples+' '+fmt(t.samples):tr('其中推理 ')+short(t.reasoning),
			tr('唯一响应')+' '+fmt(t.count),tr('其中推理 ')+tokenCount(t.reasoning));
		card('rate',tr('缓存命中率'),pct(t.hitPct),tr('可比 ')+fmt(t.comparable)+' / '+fmt(t.count)+tr(' · 未缓存 ')+short(t.nonCached),
			t.hitPct==null?'—':t.hitPct.toFixed(2)+'%',tr('可比输入 ')+tokenCount(t.base)+tr(' · 未缓存 ')+tokenCount(t.nonCached));
		const p=value?.pricing, c=p?.detail;
		if(c && c.count===t.count && typeof priceText==='function') {
			cards.classList.add('hub-with-cost');
			const box=summaryCard(cards,null,tr('API 估算'),' hub-price-card pt-stats-cost');
			const usd=c.priced?c.usd:null;
			element(box,'strong','hub-number',priceText(usd,p)).title=priceText(usd,p,true);
			element(box,'div','hub-copy',c.priced?priceCoverage(c):tr('暂无可计价响应'));
			const saved=priceText(c.cacheDeltaUSD,p);
			if(c.priced && c.cacheDeltaUSD>0 && saved!=='—')
				element(box,'div','hub-copy hub-saving',tr`缓存价差 ${saved}`);
			box.title=tr('仅按当前筛选范围内的响应估算。价格与汇率见概览，非实际账单。');
		}
		if (!d.agentCount || !d.descendants || !d.primary || !Array.isArray(d.agents)) return;
		const share=t.total && d.descendants.total!=null?tr(' · 占 ')+pct(d.descendants.total*100/t.total):'';
		const split=section(pane,'pt-fold pt-agent-usage',tr`各级子智能体 · ${fmt(d.agentCount)} 个`);
		element(split.firstChild,'span',null,tokenCount(d.descendants.total,short)+share).title=tokenCount(d.descendants.total);
		function part(box,name,x,cost) {
			const line=element(box,'div','pt-api-cost');
			const priced=cost?.count===x.count && cost.count>0 && typeof priceText==='function';
			element(line,'span',null,name+' · '+tr`${fmt(x.count)} 条响应`);
			element(line,'strong',null,tokenCount(x.total,short)+(priced?' · '+priceText(cost.usd,p):'')).title=tokenCount(x.total);
			const hit=tr(' · 命中 ')+pct(x.hitPct);
			info(box,usage(x,short)+hit+(priced && cost.priced<cost.count?' · '+priceCoverage(cost):'')).title=usage(x,fmt)+hit;
		}
		if(d.query.role!=='agent'){
			part(split,tr('本会话'),d.primary,p?.detailPrimary);
			part(split,tr('子智能体合计'),d.descendants,p?.detailDescendants);
		}
		help(split,'pt-agent-info',tr('子智能体编号说明'),tr('仅列出筛选后有响应的子智能体，含多级。序号仅用于本次汇总。'),opened);
		if (agentAccess() && prefs.context) button(split,'pt-agent-windows',tr('查看直接子智能体窗口 ›'),openAgentWindows);
		const list=element(split,'div','pt-periods');
		for (const [i,x] of d.agents.entries()) part(list,tr`子智能体 ${i+1}`,x,p?.detailAgents?.[i]);
		if (d.agentCount>d.agents.length)
			info(split,tr`其余 ${fmt(d.agentCount-d.agents.length)} 个已计入合计`);
	}
	function diagnostics(d) {
		const t=d.total;
		const line=section(pane,'pt-stat-info',tr('统计明细与样本说明'));
		const grid=element(line,'dl','pt-stat-pairs');
		const pair=(name,text)=>{
			const item=element(grid,'div');
			element(item,'dt',null,name);
			element(item,'dd',null,text);
		};
		pair(tr('Token 合计'),fmt(t.total));
		pair(tr('其中推理'),fmt(t.reasoning));
		pair(tr('缓存写入'),fmt(t.write));
		pair(tr('缓存读取'),fmt(t.cached));
		pair(tr('可比输入'),fmt(t.base));
		pair(tr('未缓存输入'),fmt(t.nonCached));
		const own=d.query.role!=='agent';
		if(own)pair(tr('已确认压缩'),t.compactions!=null?fmt(t.compactions):
			prefs.compaction?tr('压缩不能归属到当前筛选'):tr('压缩已关闭'));
		if (t.missing) pair(tr('缺缓存'),fmt(t.missing));
		if (t.zero) pair(tr('零输入'),fmt(t.zero));
		if (t.unknownModel) pair(tr('模型未知'),fmt(t.unknownModel));
		if (t.unknownEffort) pair(tr('档位未知'),fmt(t.unknownEffort));
		if(own)pair(tr('整轮样本数'),t.samples!=null?fmt(t.samples):prefs.speed?'—':tr('速度已关闭'));
		if (own && t.samples && t.model) {
			pair(tr`${t.model} 加权均速`,rate(t.rate)+' tok/s');
			pair(tr('单轮峰值'),rate(t.peak)+' tok/s');
		}
		if (own && t.samples && !t.model) info(line,tr('含多个模型，均速与峰值分模型列出。'));
		info(line,tr('命中率按可比输入加权，缺缓存或零输入不参与。输出已含推理。'));
		if(own)info(line,tr('响应按上报日，整轮按完成日，压缩按检查点日。缺测显示 —。'));
		if (includesAgents(d)) info(line,tr('排除项仅指本会话，未核实的子智能体目录归入未知目录。'));
	}
	function pricedRows(list,quotes){
		const p=value?.pricing;
		return list.map((x,i)=>{
			const c=quotes?.[i],q=c?.count===x.count && c.priced<=x.count?c:null;
			const total=x.input!=null && x.output!=null && Number.isSafeInteger(x.input+x.output)?x.input+x.output:null;
			return {...x,total,q,usd:q?.priced && priceText(q.usd,p)!=='—'?q.usd:null};
		});
	}
	function trend(d) {
		const slots=d.grain==='day' && d.periods.length===1 && d.intraday;
		const list=slots?slots.periods:d.periods;
		if (!list.length) return;
		const pricing=value?.pricing, quotes=slots?pricing?.detailIntraday:pricing?.detailPeriods;
		const children=d.query.role==='agent';
		const time=ms=>new Date(ms).toTimeString().slice(0,5);
		const range=x=>slots?x.period+'–'+time(x.end):x.period;
		const rows=pricedRows(list,quotes);
		for(const x of rows)x.key=slots?x.start+'/'+x.end:x.period;
		const slice=slots?rows:rows.slice(-36);
		const money=x=>x.usd==null?'—':priceText(x.usd,pricing)+(x.q.priced<x.count?' · '+priceCoverage(x.q):'');
		const speed=prefs.speed && !children;
		function describe(x,format=short) {
			return range(x)+(x.partial?tr('（未完整）'):'')+(!x.count?tr(' · 未覆盖'):
				tr` · ${fmt(x.count)} 条 · 输入 ${format(x.input)} · 输出 ${format(x.output)} · 命中 ${pct(x.hitPct)}`+
				(x.nonCached!=null?tr(' · 未缓存 ')+format(x.nonCached):'')+
				(speed && x.rate!=null?' · '+rate(x.rate)+' tok/s':'')+
				(quotes?' · '+tr('API 估算 ')+money(x):''));
		}
		if(slice.some(x=>x.count)){
			const header=element(pane,'div','heading pt-history');
			const grain=slots?(slots.grain==='quarter'?tr('15 分钟'):tr('小时')):units[d.grain];
			const title=slots?tr('日内用量'):tr('用量趋势');
			element(header,'strong',null,title+' · '+grain);
			if(slots){
				const select=element(header,'select','hub-filter pt-interval');
				select.dataset.focus='slot';select.ariaLabel=tr('统计时段');
				for(const [v,t] of [['',tr('自动')],['hour',tr('小时')],['quarter',tr('15 分钟')]])
					element(select,'option',null,t).value=v;
				select.value=query.slot||'';
				select.onchange=e=>{if(e.isTrusted)update({slot:select.value});};
			}
			const labels={total:tr('总 Token'),output:tr('输出'),usd:tr('API 估算')};
			if(!slice.some(x=>x.usd!=null))delete labels.usd;
			const field=labels[metric]?metric:'total';
			const number=n=>field==='usd'?priceText(n,pricing):short(n);
			const peak=Math.max(...slice.map(x=>x[field]||0));
			if(slice.length>1){
				const controls=element(header,'div','pt-metric dg-seg');
				navigateButtons(controls,tr('图表指标'));
				for(const [v,label] of Object.entries(labels)){
					const b=button(controls,'pt-metric-'+v,label,()=>{metric=v;draw();});
					b.ariaPressed=String(v===field);
				}
				const legend=[tr`近 ${slice.length} 期 · 峰值 ${number(peak)}`];
				if(slice.some(x=>x.partial && x[field]!=null))legend.push(tr('斜纹为未完整周期'));
				if(slice.some(x=>x[field]==null))legend.push(tr('虚线为缺测或未覆盖'));
				if(field==='usd' && slice.some(x=>x.usd!=null && x.q.priced<x.count))legend.push(tr('仅含已计价响应'));
				info(header,legend.join(' · ')).title=field==='usd'?priceText(peak,pricing,true):tokenCount(peak);
			}
			const chart=slice.length>1?element(pane,'div','pt-spark pt-trend'):null;
			if(chart){
				navigateButtons(chart,title+' · '+labels[field]);
				chart.ariaDescription=tr('方向键查看，回车或单击固定，再按一次或按 Esc 取消固定。');
				const axis=element(pane,'div','pt-trend-axis');
				const end=slice.at(-1);
				element(axis,'span',null,slice[0].period);
				element(axis,'span',null,(slots?time(end.end):end.period)+(end.current?tr('（当期）'):end.partial?tr('（未完整）'):''));
			}
			const tooltip=info(pane,'');
			const tools=element(pane,'div','pt-inspect');
			const note=info(tools,'');
			const latest=button(tools,'pt-reset-pin',tr('回到最新'),()=>unpin());
			const chosen=()=>slice.find(x=>x.key===pinnedPeriod);
			const last=slice.findLast(x=>x.count);
			if((!chart || !chosen()) && d.agentStatus!=='pending')pinnedPeriod=null;
			const inspect=button(tools,'pt-requests',tr('查看请求'),b=>{
				reconcile();
				const point=chosen()||last;
				if(!visible() || shown!==d || !currentPanelAction(b) || !pane.contains(b) || !available(point))return;
				center.sessionRequests({scope:'thread',windows:[{start:point.start,end:point.end}],
					model:query.model,effort:query.effort,role:'main',mixed:!!point.agentCount,
					expected:point.count-(point.agentCount||0)});
			});
			const available=x=>prefs.usage && center?.sessionRequests && !query.project && !children &&
				d.agentStatus!=='pending' && x.count>(x.agentCount||0) && Number.isSafeInteger(x.start) &&
				Number.isSafeInteger(x.end) && x.start<x.end;
			function preview(point){
				const x=point||chosen()||last;
				const value=x[field]!=null?' · '+labels[field]+' '+number(x[field]):'';
				tooltip.textContent=(pinnedPeriod===x.key?tr('固定时段')+' · ':'')+describe(x)+(field==='total'?value:'');
			}
			const focusPoint=()=>slice.find(x=>x.key===root.activeElement?.dataset.focus);
			function sync(){
				const x=chosen()||last;
				if(chart)slice.forEach((p,i)=>{
					const b=chart.children[i];
					b.tabIndex=p===x?0:-1;
					b.ariaPressed=String(p.key===pinnedPeriod);
				});
				preview(x);
				latest.hidden=!chosen();
				inspect.hidden=!available(x);
				const mixed=x.agentCount>0;
				note.textContent=children||mixed?tr`子智能体 ${fmt(x.agentCount||0)} 条 · 当前会话请求仅覆盖主会话`:
					query.project?tr('目录筛选无法对应请求'):'';
				inspect.textContent=tr('查看请求')+' · '+range(x)+' ('+fmt(x.count-(x.agentCount||0))+')';
				tools.hidden=inspect.hidden && latest.hidden && !note.textContent;
			}
			unpin=()=>{
				pinnedPeriod=null;sync();
				chart?.querySelector('[tabindex="0"]')?.focus({preventScroll:true});
			};
			if(chart)for (const x of slice) {
				const b=element(chart,'button');
				b.dataset.focus=x.key;
				b.title=describe(x,fmt)+(x.total!=null?' · '+tokenCount(x.total):'');
				b.ariaLabel=b.title;
				const bar=element(b,'i'),v=x[field];
				if (v==null) bar.className='missing';
				else {
					bar.style.height=(v===0?2:Math.max(5,v*100/peak))+'%';
					if (x.partial) bar.className='partial';
				}
				b.onfocus=()=>{
					for(const n of chart.children)n.tabIndex=n===b?0:-1;
					preview(x);
				};
				b.onpointerenter=()=>preview(x);
				b.onpointerleave=()=>preview(focusPoint());
				b.onblur=sync;
				b.onclick=e=>{
					if(!e.isTrusted || !chart.isConnected)return;
					if(pinnedPeriod===x.key)unpin();
					else {pinnedPeriod=x.key;sync();}
				};
			}
			sync();
		}
		else if(d.agentStatus!=='pending')pinnedPeriod=null;
		if (list.length>1) {
			const periods=section(pane,'pt-periods',tr`逐期明细 · ${fmt(list.length)} 期`);
			periods.ontoggle=()=>{
				if (!periods.open || periods.childElementCount>1) return;
				for (const x of rows.toReversed()) info(periods,describe(x,fmt)+
					(x.compactions!=null && !children?tr(' · 压缩 ')+fmt(x.compactions):'')+(speed && x.samples!=null?tr(' · 整轮 ')+fmt(x.samples):''));
				if (periods.isConnected && kind==='composer' && panel.matches(':popover-open')) placePopup(panel);
			};
		}
		models(d);
	}
	function models(d){
		const p=value?.pricing,c=p?.detail,t=d.total;
		const child=d.query.role==='agent',speed=prefs.speed && !child;
		const quotes=c?.count===t.count && typeof priceText==='function' && p.detailGroups;
		// Pair quotes before sorting to preserve export order.
		const rows=pricedRows(d.groups,quotes).filter(g=>!child || g.count);
		if(!rows.length)return;
		const head=element(pane,'div','heading pt-models');
		element(head,'strong',null,tr('模型用量'));
		info(head,tr('点击行筛选，再点清除'));
		const order=element(element(head,'label',null,tr('排序方式')),'select','pt-order');
		order.dataset.focus='pt-order';
		const byCost=rows.some(g=>g.usd!=null);
		const names={total:tr('Token 合计'),output:tr('输出'),hitPct:tr('命中率'),usd:tr('API 估算')};
		for(const [k,name] of Object.entries(names))
			if(k!=='usd'||byCost)element(order,'option',null,name).value=k;
		const details=button(head,'pt-detail-toggle',tr('行详情'),()=>paint(!modelDetails));
		const table=element(pane,'div','pt-breakdown');
		const note=info(pane,tr('* 仅部分计价')+tr(' · 按已计价小计计算占比'));
		navigateButtons(table,tr('模型 / 档位'));
		table.classList.toggle('pt-no-speed',!speed);
		order.onchange=e=>paint(modelDetails,e.isTrusted && order.value || modelOrder);
		function paint(expand=modelDetails,sort=modelOrder){
			if(!head.isConnected)return;
			modelOrder=sort;modelDetails=expand;
			details.ariaPressed=String(expand);
			const k=order.value=sort==='usd'&&!byCost?'total':sort;
			const money=k==='usd',share=k==='hitPct'?'total':k,base=money?c.usd:t[share];
			note.hidden=!money || c.priced===c.count;
			const headers=[tr('模型 / 档位'),money?names.usd:names.total,
				money?tr('费用占比'):k==='output'?tr('输出占比'):tr('Token 占比'),
				uiLocale==='en'?tr('响应数'):tr('响应'),names.output,names.hitPct,
				...(speed?[uiLocale==='en'?tr('整轮样本数'):tr('整轮'),'tok/s']:[])];
			table.replaceChildren();
			const title=element(table,'div');
			for(const text of headers)element(title,'b',null,text);
			for(const g of rows.toSorted((a,b)=>(b[k]??-1)-(a[k]??-1))){
				const model=g.model||'?',effort=g.effort||'?';
				const active=query.model===model && query.effort===effort;
				const r=button(table,'pt-breakdown-row','',b=>{
					if(b.isConnected)update(active?{model:'',effort:''}:{model,effort});
				});
				const amount=money?priceText(g.usd,p)+(g.usd!=null && g.q.priced<g.count?' *':''):short(g.total);
				const items=[(g.model||tr('未知'))+' / '+(g.effort||tr('未知')),amount,
					base>0 && g[share]!=null?pct(g[share]*100/base):'—',fmt(g.count),short(g.output),
					pct(g.hitPct),...(speed?[fmt(g.samples),rate(g.rate)]:[])];
				const values=items.map((v,i)=>{
					const cell=element(r,'span',null,v);
					if(i===1&&!money)cell.title=tokenCount(g.total);
					if(i===4)cell.title=tokenCount(g.output);
					if(i===5&&g.hitPct!=null)cell.className=g.hitPct>=75?'pt-hit-high':g.hitPct<40?'pt-hit-low':'';
					return i?headers[i]+' '+(cell.title||v):v;
				});
				if(expand){
					const extra=[tr('输入 ')+fmt(g.input),tr('未缓存输入')+' '+fmt(g.nonCached),
						speed && tr('单轮峰值')+' '+rate(g.peak)+' tok/s',
						g.q && tr('API 估算 · ')+priceText(g.usd,p,true)+' · '+priceCoverage(g.q)].filter(Boolean).join(' · ');
					element(r,'span','pt-group-info',extra);
					values.push(extra);
				}
				r.title=active?tr('点击清除模型筛选'):tr('点击按此模型与档位筛选');
				r.ariaPressed=String(active);
				r.ariaLabel=[...values,r.title].join(' · ');
				r.dataset.focus='model/'+model+'/'+effort;
			}
		}
		paint();
	}
	const includesAgents=d=>d.agentStatus==='ready' || d.agentStatus==='partial';
	function coverage(d) {
		const scope=({ready:tr('含子智能体'),partial:tr('子智能体记录不完整，仅含已核实用量'),
			pending:tr('正在核对子智能体，暂列本会话'),off:policy.history?tr('不含子智能体用量'):tr('仅当前会话 · 跨会话读取已关闭')})[d.agentStatus];
		return [(d.child?tr('当前子会话'):tr('当前会话'))+(d.branch?tr(' · 排除分支继承'):''),d.from||'—',tr('至'),d.to||'—',d.zone].join(' ')+
			(d.query.role?' · '+roleName(d.query.role,tr):'')+(scope && (!d.query.role||d.agentStatus!=='ready')?' · '+scope:'');
	}
	function gaps(d) {
		const notes=[];
		if (d.excluded) notes.push(tr`会话排除 ${fmt(d.excluded)}`);
		if (d.conflicts) notes.push(tr`其中冲突 ${fmt(d.conflicts)}`);
		if (d.unplaced) notes.push(tr`缺时间 ${fmt(d.unplaced)}`);
		if (d.unassigned) notes.push(tr`未归属轮 ${fmt(d.unassigned)}`);
		if (d.omitted) notes.push(tr`省略早期周期 ${fmt(d.omitted)}`);
		if (d.groupsOmitted) notes.push(tr`省略分布行 ${fmt(d.groupsOmitted)}`);
		if (d.optionsOmitted) notes.push(tr`省略筛选项 ${fmt(d.optionsOmitted)}`);
		if (d.omitted || d.groupsOmitted || d.optionsOmitted) notes.push(tr('合计含省略项'));
		return notes.join(' · ');
	}
	function openPreview(format,d,trigger,direct) {
		reconcile();
		if (!visible() || d!==shown || d.agentStatus==='pending') return;
		const pricing=value?.pricing,t=d.total,q=d.query,initialKey=key();
		const history=policy.history,agents=prefs.includeAgents;
		const canRead=()=>visible() && initialKey===key() && history===policy.history && agents===prefs.includeAgents &&
			(!includesAgents(d) || history && agents!==false);
		const notes=[
			[coverage(d)+tr(' · 按')+units[d.grain],q.model||tr('全部模型'),q.effort||tr('全部档位'),dirs[q.project]||tr('全部目录')]
				.map(v=>v==='?'?tr('未知'):v).join(' · ')+tr(' · 快照已固定'),
			q.role==='agent'?tr`${fmt(t.count)} 条响应`+' · '+tr('输出 ')+fmt(t.output):
				tr`${fmt(t.count)} 条响应 · 可比 ${fmt(t.comparable)} · 整轮 ${fmt(t.samples)} · 输出 ${fmt(t.output)}`,
			gaps(d),
			includesAgents(d) && tr('整轮速度和压缩仅统计本会话'),
			d.agentCount>d.agents?.length && tr`其余 ${fmt(d.agentCount-d.agents.length)} 个已计入合计`
		].filter(Boolean);
		exporter.open(pane,{format,menu:trigger,direct,scopeLabel:d.child?tr('当前子会话'):tr('当前会话'),name:d.grain+'-'+d.today,canRead,current:()=>d===shown,
			prepare:box=>{pane.replaceChildren(box);draw();},notes,label:tr('返回统计'),
			encode:t=>format==='markdown'?makeSessionBrief(d,t,prefs.currency,pricing):makeExport(d,format,pricing,t),
			restore:()=>{last=null;draw();(pane.querySelector('.pt-export-menu > summary')||panel).focus();}});
	}
	function render(show) {
		tab.hidden=!show;
		tab.ariaPressed=String(view==='stats');
		if (!show || !prefs.localStats || !value && shown || key()!==binding) { reset();binding=key(); }
		pane.hidden=!show || !prefs.localStats || editing || panel.hidden || view!=='stats' || !selected();
		if (pane.hidden) {
			if(!position || panel.hidden || !center?.opened())pinnedPeriod=position=null;
			unpin=jump=null;close();last=shown=null;pane.replaceChildren();return;
		}
		if (exporter.opened()) return;
		const d=value?.localStats;
		const sameScope=!d?.agentStatus || prefs.includeAgents==null || (policy.history && prefs.includeAgents)===(d.agentStatus!=='off');
		const match=d && sameScope && d.grain===query.grain && Object.keys(query).every(k=>k==='grain'||(d.query[k]??'')===query[k]);
		const p=match?value.pricing:null;
		if(match && !manual && d.periods.length && d.agentStatus!=='pending'){
			const days=(Date.parse(d.to)-Date.parse(d.from))/864e5;
			const grain=days>=252?'month':days>=36?'week':'day';
			if(grain!==d.grain)return update({grain});
		}
		const signature=JSON.stringify([match?d:[query,d?.models,d?.efforts],prefs.speed,prefs.compaction,
			prefs.currency,prefs.usage,policy.history,p?.fx,p?.detail,p?.detailPrimary,p?.detailDescendants,p?.detailAgents,
			p?.detailPeriods,p?.detailGroups,p?.detailIntraday,metric]);
		if (signature===last) return;
		const focused=pane.contains(root.activeElement)?root.activeElement.dataset.focus:null;
		const opened=new Set([...pane.querySelectorAll('details[open],.pt-info[aria-expanded=true]')].map(e=>e.dataset.focus||e.className));
		unpin=null;
		// Preserve geometry during a request without keeping the old summary.
		const y=panel.scrollTop;
		pane.style.minHeight=!match&&y?pane.offsetHeight+'px':'';
		last=signature;
		shown=match?d:null;
		if (d) menu={models:d.models,efforts:d.efforts,zone:d.zone};
		filters(menu,match && !d.invalid && d.agentStatus!=='pending'?d:null,opened);
		if (!match) {
			const msg=info(pane,id?tr('正在汇总当前会话…'):tr('等待本地会话'));
			if(y)msg.style.cssText='position:sticky;top:var(--hub-header)';
			if(focused?.startsWith('model/')){msg.dataset.focus=focused;msg.tabIndex=-1;}
		}
		else if (d.invalid) info(pane,tr('请检查日期，起日不能晚于止日。'));
		else {
			const bar=element(pane,'div','pt-range');
			info(bar,coverage(d));
			if (d.query.role==='agent')info(bar,tr('子智能体仅显示用量，整轮速度和压缩仅统计本会话。'));
			else if (d.agentCount) info(bar,tr`合计 ${tokenCount(d.total.total,short)} · 整轮速度和压缩仅统计本会话`).title=tokenCount(d.total.total);
			else if (includesAgents(d)) info(bar,tr('整轮速度和压缩仅统计本会话'));
			const noAgents=!d.agentCount && includesAgents(d) && query.role!=='main';
			const empty=!d.periods.length?tr('无匹配记录'):noAgents?tr('无匹配的子智能体响应'):'';
			const status=[empty,gaps(d)].filter(Boolean).join(' · ');
			if (status) {
				const line=info(bar,status);
				if (noAgents) {
					line.classList.add('pt-agent-empty');
					line.tabIndex=-1;
				}
			}
			totals(d,opened);
			if (d.agentStatus==='off') button(bar,'pt-agent-permission',policy.history?tr('打开功能设置'):tr('前往隐私设置 ›'),openAgentSettings);
			trend(d);
			diagnostics(d);
		}
		for (const box of pane.querySelectorAll('details')) if (opened.has(box.className)) box.open=true;
		if (focused) ([...pane.querySelectorAll('[data-focus]')].find(e=>e.dataset.focus===focused)||
			pane.querySelector('.pt-filter-menu > summary'))?.focus({preventScroll:true});
		panel.scrollTop=y;
		if(position && match && d.agentStatus!=='pending')resume();
		focusAgents();
	}
	tab.onclick=()=>{view='stats';draw();};
	function invalidateScope(){
		delete query.role;
		position=pinnedPeriod=unpin=null;
		close();serial++;last=shown=null;
	}
	return {render,reset,close,dispose,inherit,openAgents,invalidateScope,dismissTrend,remember,resume,query:()=>visible()?{...query,serial}:null};
}

// Overview and model distributions share the same filtered, unrounded rows.
function overviewSum(items) {
	const t={count:0,input:0,total:0,output:0,base:0,cached:0};
	const c={priced:0,usd:0,inputUSD:0,readUSD:0,writeUSD:0,outputUSD:0,long:0,assumed:0,missingUsage:0,missingRate:0};
	const valid=n=>Number.isSafeInteger(n) && n>=0;
	let delta=0,pricedTokens=0,inputsKnown=true;
	for(const row of items) {
		for(const k of ['count','input','total','output']) t[k]+=row[k]??0;
		const cost=row.cost;
		if (!valid(row.input)) inputsKnown=false;
		else if (valid(row.base) && valid(row.cached) && row.cached<=row.base && row.base<=row.input) {
			t.base+=row.base;
			t.cached+=row.cached;
		}
		// A priced response count does not imply token coverage.
		if (!valid(row.total) || !valid(cost?.pricedTokens) || cost.pricedTokens>row.total ||
				cost.pricedTokens>0 && !cost.priced) pricedTokens=null;
		else if (pricedTokens!=null) pricedTokens+=cost.pricedTokens;
		if(!cost)continue;
		for(const k of Object.keys(c)) c[k]+=cost[k]??0;
		if(!cost.priced)continue;
		// Older snapshots may omit cache savings.
		if(!Number.isFinite(cost.cacheDeltaUSD)||cost.cacheDeltaUSD<0)delta=null;
		else if(delta!=null)delta+=cost.cacheDeltaUSD;
	}
	if(!c.priced)c.usd=null;
	const cacheCoverage=inputsKnown && valid(t.input) && t.input>0?100*t.base/t.input:null;
	const tokenCoverage=pricedTokens!=null && valid(t.total) && t.total>0?100*pricedTokens/t.total:null;
	return {...t,...c,pricedTokens,tokenCoverage,cacheCoverage,cacheDeltaUSD:c.priced?delta:null,
		rate:t.base?100*t.cached/t.base:null};
}

function showCacheDelta(box,t,pricing) {
	const amount=priceText(t.cacheDeltaUSD,pricing);
	if(amount==='—')return;
	const line=element(box,'div','hub-copy hub-cache-delta');
	element(line,'span',null,tr('缓存估算价差'));
	element(line,'strong',null,amount);
	element(line,'span',null,tr('仅对比已计价响应的同档普通输入价，写入费用不变。'));
}

function overviewGroupName(kind,choices,id) {
	const section=kind==='section';
	if(!id)return section?tr('其他或未知分区'):tr('其他或未知项目');
	if(section && id==='s0')return tr('未分区');
	const label=choices.find(p=>p.id===id)?.label;
	if(!label)return section?tr`未命名分区 #${id.slice(1)}`:tr`未命名项目 #${id.slice(1)}`;
	return choices.some(p=>p.id!==id&&p.label===label) || section && label===tr('未分区')?label+' #'+id.slice(1):label;
}

function overviewModels(parent,rows,ms,t,{btn,compact,percentage,pricing,metric,onMetric,onModel,activeModel,
	projects,sections,distribution,onDistribution,activeCount,expandedInfo}) {
	const byModel=new Map([...ms].map(name=>[name,[]]));
	for(const row of rows)byModel.get(row.model||'?').push(row);
	const modelGroups=[...byModel].map(([name,items])=>({name,...overviewSum(items)}));
	function breakdown(rows,key){
		const byId=new Map();
		for(const row of rows){
			const id=row[key];
			if(!byId.has(id))byId.set(id,[]);
			byId.get(id).push(row);
		}
		return [...byId].map(([id,items])=>({id,activeCount:activeCount(items),...overviewSum(items)}));
	}
	const projectGroups=breakdown(projects.rows,'projectId'),sectionGroups=breakdown(sections.rows,'sectionId');
	const views=[['models',tr('模型用量'),modelGroups]];
	if(sectionGroups.length)views.push(['sections',tr('分区用量'),sectionGroups,sections,'section']);
	if(projectGroups.length)views.push(['projects',tr('项目分布'),projectGroups,projects,'project']);
	const [current,,items,group,kind]=views.find(([k])=>k===distribution)||views[0];
	const groups=[...items];
	groups.sort((a,b)=>b.total-a.total);
	const colors=new Map(groups.map((g,i)=>[g,'var(--cat-'+(i%6+1)+')']));
	// Hit rate changes order only. Exports keep the original order.
	const cost=pricing && metric==='usd',key=cost?'usd':'total',base=t[key];
	const order=metric==='rate'?'rate':key;
	// Sort unknown prices below true zero.
	if(order!=='total')groups.sort((a,b)=>(b[order]??-1)-(a[order]??-1));
	const block=element(parent,'section','hub-block dg-card hub-distribution');
	block.dataset.share=key;
	block.dataset.order=order;
	const hdr=element(block,'div','hub-label');
	if(views.length>1){
		const tabs=element(hdr,'div','hub-tabs');
		navigateButtons(tabs,tr('用量分布'));
		for(const [k,name] of views){
			const b=btn(tabs,'',name,()=>onDistribution(k));
			b.dataset.opt='distribution-'+k;
			b.ariaPressed=String(current===k);
		}
	}else element(hdr,'strong',null,tr('模型用量'));
	const sort=element(hdr,'div','hub-tabs');
	navigateButtons(sort,kind==='section'?tr('分区排序与占比'):group?tr('项目排序与占比'):tr('模型排序与占比'));
	for(const [k,name] of [['total',tr('Token')],['usd',tr('API 估算')],['rate',tr('命中率')]]) {
		if(k==='usd'&&!pricing)continue;
		const b=btn(sort,'',name,()=>onMetric(k));
		b.dataset.opt='share-'+k;
		b.ariaPressed=String(order===k);
	}
	const hint=!cost?'':!t.priced?tr('暂无可计价响应'):
		!base?tr('已计价小计为零，暂无占比'):priceCoverage(t)+tr(' · 按已计价小计计算占比');
	const partial=groups.some(g=>g.priced>0 && g.priced<g.count);
	const notes=[hint,order==='rate'&&tr('按命中率排序，占比按 Token 计算。'),pricing && partial && tr('* 仅部分计价')].filter(Boolean);
	if(notes.length) element(block,'div','hub-copy',notes.join(' · '));
	const stripe=base>0?element(block,'div','hub-stripe'):null;
	const tooltip=element(block,'div','hub-tooltip');
	tooltip.hidden=true;
	tooltip.ariaHidden='true';
	const nodes=new Map();
	let highlighted;
	function highlight(target){
		const id=target?.dataset.model;
		tooltip.hidden=!id;
		if(id){
			tooltip.textContent=target.getAttribute('aria-label');
			const r=target.getBoundingClientRect(),zoom=panel.currentCSSZoom||1;
			const above=r.top-tooltip.getBoundingClientRect().height-6*zoom;
			const limit=Math.max(hdr.getBoundingClientRect().bottom,panel.querySelector('.hub-head').getBoundingClientRect().bottom);
			const top=above>=limit?above:r.bottom+6*zoom;
			tooltip.style.top=(top-block.getBoundingClientRect().top)/zoom-block.clientTop+'px';
		}
		if(id===highlighted)return;
		for(const node of nodes.get(highlighted)||[])node.classList.remove('hub-highlight');
		for(const node of nodes.get(id)||[])node.classList.add('hub-highlight');
		block.classList.toggle('hub-highlighting',!!id);
		highlighted=id;
	}
	function connect(node,id,tip){
		if(!nodes.has(id))nodes.set(id,[]);
		nodes.get(id).push(node);
		node.dataset.model=id;
		node.ariaLabel=tip;
		node.onpointerenter=node.onfocus=()=>highlight(node);
		node.onpointerleave=()=>highlight(root.activeElement);
		node.onblur=()=>highlight(block.querySelector('[data-model]:hover'));
	}
	for(const g of groups) {
		const id=group?g.id||'?':g.name;
		const name=group?overviewGroupName(kind,group.choices,g.id):g.name==='?'?tr('未知模型'):g.name;
		const share=base>0 && g[key]!=null?percentage(100*g[key]/base):'—';
		const portion=tr`${cost?tr('已计价费用'):'Token'}占比 ${share}`;
		const count=tr`${fmt(g.count)} 次响应`;
		const active=group?(Number.isSafeInteger(g.activeCount)?tr`${fmt(g.activeCount)} 个主对话`:tr('活跃主对话')+' —')+' · ':'';
		const rate=tr('命中 ')+percentage(g.rate);
		const coverage=g.cacheCoverage!=null&&g.cacheCoverage<100?
			tr`输入覆盖 ${g.cacheCoverage>=99.95?'<100%':percentage(g.cacheCoverage)}`:'';
		const tip=[name,active+count,tokenCount(g.total),rate,coverage,
			pricing?priceText(g.usd,pricing,true)+(g.priced&&g.priced<g.count?tr(' · 部分'):''):'',portion].filter(Boolean).join(' · ');
		const row=element(block,'div','hub-group-row');
		const selectable=group?.choose && g.id;
		const apply=target=>group.choose(g.id===group.active?'':g.id,target);
		const b=!group?btn(row,'hub-model','',()=>onModel(g.name)):
			selectable?btn(row,'hub-model hub-project','',()=>apply(b)):element(row,'div','hub-model hub-project');
		if(group && !selectable){b.tabIndex=0;b.role='group';}
		else b.ariaPressed=String(group?group.active===g.id:activeModel===g.name);
		b.dataset.opt=(kind||'model')+'-'+id;
		connect(b,id,selectable?tr('筛选')+' · '+tip:tip);
		if(stripe && g[key]>0){
			const segment=btn(stripe,'hub-segment','',()=>selectable?apply(segment):group?b.focus():onModel(g.name));
			segment.dataset.opt='segment-'+id;
			segment.dataset.share=share;
			segment.style.flexGrow=String(g[key]/base);
			segment.style.background=colors.get(g);
			connect(segment,id,b.getAttribute('aria-label'));
		}
		element(b,'i').style.background=colors.get(g);
		element(b,'span','hub-name',name);
		element(b,'span','hub-sub',active+count);
		element(b,'span','hub-sub hub-rate',rate+(order==='rate'&&coverage?' · '+coverage:''));
		element(b,'span','hub-amount',tokenCount(g.total,compact));
		if(pricing) {
			const price=priceText(g.usd,pricing);
			const partial=price!=='—' && g.priced>0 && g.priced<g.count;
			element(b,'span','hub-model-cost',price+(partial?' *':''));
		}
		element(b,'strong',null,share);
		const detail=[tip,tr('输入 ')+fmt(g.input)+tr(' · 输出 ')+fmt(g.output),
			g.base?tr('缓存输入')+' '+fmt(g.cached)+' / '+tr('可比输入 ')+fmt(g.base):tr('暂无可比输入'),
			pricing && tr('API 估算 · ')+priceCoverage(g)].filter(Boolean).join('\n');
		const opt='group-'+b.dataset.opt;
		const {button}=infoDisclosure(row,row,tr`${name}说明`,detail,{title:'',open:expandedInfo?.has(opt)});
		button.dataset.opt=opt;
	}
	return {groups:modelGroups,projectGroups,sectionGroups};
}
