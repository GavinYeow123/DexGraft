(function createRequestTable({parent,refresh,copy,allowed,setCurrency,openChat,activeElement,
	tr,uiLocale,div,btn,element,span,strong,navigateButtons,infoDisclosure,priceText,short,fmt,exactRange,roleName}) {
	// One bounded snapshot. Never infer routes from missing or mismatched names.
	const box=div(parent,'dg-requests'),
		toolbar=div(box,'rq-toolbar');
	const scopes=div(toolbar,'rq-scopes'),
		focusQuiet=b=>b?.focus({preventScroll:true});
	const trusted=({isTrusted,currentTarget:b})=>isTrusted&&!document.hidden&&box.contains(b)&&
		b.checkVisibility({opacityProperty:true,visibilityProperty:true})&&(scopes.contains(b)||allowed());
	function button(target,cls,text,action) {
		const b=btn(target,cls,text);
		b.onclick=e=>{if(trusted(e)&&!b.disabled) action(b,e);};
		return b;
	}
	const thread=button(scopes,'rq-thread',tr('当前会话'),()=>refresh('thread')),
		device=button(scopes,'rq-device',tr('本机对话'),()=>refresh('device'));
	navigateButtons(scopes,tr('请求分析'));
	const find=div(toolbar,'rq-find'),
		reload=button(toolbar,'rq-refresh',tr('刷新'),()=>{if(state) refresh(state.scope);});
	const filters=div(box,'rq-filters'),
		status=div(filters,'rq-status');
	status.role='status';
	const routes=div(box,'rq-routes'),
		help=infoDisclosure(toolbar,box,tr('用量记录说明'),tr('请求模型来自用量记录，不代表服务端实际使用的模型。')+
		' '+tr('仅记录连接期间收到的改道通知。')+' '+tr('切换报表不更改预算或月费的金额与币种。'));
	const order=div(filters,'rq-order'),
		caption=span(order,'rq-count');
	caption.ariaLive='polite';
	const summary=span(order,'rq-summary'),
		pricing=div(filters,'rq-price');
	const units=div(pricing,'rq-scopes rq-currency');
	navigateButtons(units,tr('API 估算币种'));
	const hint=span(pricing);
	hint.id='rq-price-hint';
	for(const [key,label] of [['CNY',tr('人民币')],['USD',tr('美元')]]) {
		const b=button(units,'',key,()=>{
			if(state?.report&&!state.busy&&units.contains(b))setCurrency(key,b);
		});
		b.dataset.unit=key;
		b.ariaLabel=label;
		b.setAttribute('aria-describedby',hint.id);
	}
	const table=div(box,'rq-list'),
		pager=div(box,'rq-pager');
	const date=new Intl.DateTimeFormat(uiLocale,{month:'2-digit',day:'2-digit'}),
		time=new Intl.DateTimeFormat(uiLocale,{timeStyle:'medium',hourCycle:'h23'});
	const when=(at,f=time)=>isNaN(Date.parse(at))?'—':f.format(new Date(at));
	const checks={
		route:r=>!!r.route,
		server:r=>r.server&&r.model&&r.server!==r.model,
		configured:r=>r.configured&&r.model&&r.configured!==r.model,
		fingerprint:r=>!!r.fingerprint
	};
	const labels={route:tr('同轮改道通知'),server:tr('返回名不同'),configured:tr('配置名不同'),fingerprint:tr('有后端指纹')},
		records=new WeakMap();
	let state,page=0,opened,currency,query='',desc=true,refocus=false;
	const pick={sort:'time',size:'12',role:'',effort:'',model:'',evidence:''};
	// Range, drill and paging stay in this on-demand module. Only the
	// controller sees the full matching set. It never accepts paths or titles.
	const tools=div(box,'rq-tools'),modes=div(tools,'rq-scopes'),dates=div(tools,'rq-dates'),
		period=element(tools,'select','rq-period'),groups=div(tools,'rq-groups'),crumb=div(tools,'rq-crumb');
	toolbar.after(tools);
	tools.hidden=true;
	period.after(dates);
	let searchTimer,nextFocus;
	const analysis=()=>state?.report?.analysis;
	function ask(delta) {
		if(!analysis()||!allowed())return;
		clearTimeout(searchTimer);
		searchTimer=null;
		const q={...state.report.criteria,term:query,...pick,desc,size:+pick.size,page:0,...delta};
		refresh(state.scope,q);
	}
	const modesText={chat:tr('按对话'),turn:tr('按轮次'),row:tr('逐条请求')};
	for(const [key,label] of Object.entries(modesText)){
		const b=button(modes,'rq-mode-'+key,label,()=>ask({mode:key,timeline:false,chat:0,turn:0,
			sort:key==='row'?'time':'total',desc:true}));
		b.dataset.mode=key;
	}
	navigateButtons(modes,tr('请求分析'));
	period.ariaLabel=tr('统计时段');
	for(const [k,v] of [['peak',tr('所选时段')],['all',tr('全部时间')],['today',tr('今天')],
			['7',tr('近 7 天')],['30',tr('近 30 天')],['custom',tr('自定义日期')]])period.add(new Option(v,k));
	period.onchange=e=>{
		if(!trusted(e))return;
		dates.hidden=period.value!=='custom';
		if(dates.hidden)ask({period:period.value});
	};
	function dateInput(label) {
		const el=element(dates,'input');
		el.type='date';el.required=true;el.ariaLabel=label;
		el.min='1000-01-01';el.max='9998-12-31';
		return el;
	}
	const from=dateInput(tr('起始日期')),to=dateInput(tr('结束日期'));
	button(dates,'rq-apply',tr('应用'),()=>{
		if(from.reportValidity()&&to.reportValidity())ask({period:'custom',from:from.value,to:to.value});
	});
	const dimensions={section:tr('全部分区'),project:tr('全部项目')};
	const selectors={};
	for(const [kind,label] of Object.entries(dimensions)){
		const s=selectors[kind]=element(groups,'select','rq-'+kind);
		s.ariaLabel=label;
		s.onchange=e=>{
			if(trusted(e))ask({[kind+'Id']:s.value,[kind+'Snapshot']:analysis()[kind+'Snapshot'],chat:0,turn:0,timeline:false});
		};
	}
	function labelFor(kind,id){
		if(!id)return '';
		const item=analysis()[kind+'s'].find(x=>x.id===id);
		return id==='s0'?tr('未分区'):item?.label||id;
	}
	const chatName=n=>tr`对话 #${fmt(n)}`,turnName=r=>r.unknown?tr('轮次未归属'):tr`轮次 #${fmt(r.turn)}`;
	function identity(r){
		return [chatName(r.chat),r.turn&&turnName(r),r.agent&&tr`子智能体 #${fmt(r.owner)}`].filter(Boolean).join(' · ');
	}
	// Changes are local observations. A concurrent compression or model
	// switch does not prove causality, and higher usage is not a failure.
	const signalNames={1:tr('命中率下降'),2:tr('未缓存输入激增'),4:tr('高消耗轮次'),8:tr('响应次数偏高'),
		16:tr('已确认压缩'),32:tr('模型变化'),64:tr('档位变化')};
	const markerNames={start:tr('轮次开始'),compact:tr('已确认压缩'),task_complete:tr('轮次完成'),
		turn_aborted:tr('轮次中断'),error:tr('轮次报错')};
	const signals=div(box,'rq-signals'),chips=div(signals,'rq-chips');
	tools.after(signals);
	signals.hidden=true;
	const explanation=infoDisclosure(signals,signals,tr('对比说明'),[
		tr('在同一会话内比较，子智能体分别计算。当前筛选只改变显示范围。'),
		tr('相邻响应间隔不超过 15 分钟。两次输入都至少 4,096 且命中率下降至少 30 个百分点，或未缓存输入达到上次 3 倍且多出至少 8,192。'),
		tr('轮次与最近 20 个同模型、同档位轮次的中位数比较，至少需要 5 个可比样本。达到 3 倍且多出至少 2 万 Token、0.25 美元或 5 次响应才提示。'),
		tr('同期变化仅供排查，无法确定原因。')
	].join('\n'));
	function highlight(a,q) {
		chips.replaceChildren();
		if(!a||q.timeline||a.expired){signals.hidden=true;explanation.close();return;}
		for(const [bit,key] of [[4,'high'],[8,'frequent'],[1,'drops'],[2,'surges']]){
			const count=a.highlights?.[key]||0;
			if(!count && q.flag!==bit)continue;
			const b=button(chips,'rq-chip',signalNames[bit]+' · '+fmt(count),()=>ask(q.flag===bit?
				{flag:0}:{flag:bit,mode:bit>=4?'turn':'row',sort:bit===8?'count':bit===4?'total':'time',desc:true}));
			b.ariaPressed=q.flag===bit;
			b.dataset.flag=bit;
		}
		signals.hidden=!chips.childElementCount;
		if(signals.hidden)explanation.close();
		else chips.prepend(strong(chips,null,tr('值得关注')));
	}
	function facts(detail,r) {
		if(!r.flags)return;
		const lines=[];
		if(r.flags&1 && r.previousRate!=null && r.input>0 && r.cached!=null)
			lines.push(tr('缓存命中率')+' '+(100*r.previousRate).toFixed(1)+'% → '+(100*r.cached/r.input).toFixed(1)+'%');
		if(r.flags&2 && r.previousUncached!=null)
			lines.push(tr('未缓存输入')+' '+fmt(r.previousUncached)+' → '+fmt(r.uncached));
		const ratios=[[tr('累计 Token'),r.totalRatio],[tr('API 估算'),r.costRatio],[tr('响应次数'),r.countRatio]]
			.filter(([,n])=>n!=null).map(([label,n])=>label+' ×'+n.toFixed(1));
		if(ratios.length)lines.push(tr('本轮相对历史中位数')+' · '+ratios.join(' / '));
		if(r.flags&112)lines.push(tr('同期变化仅供排查，无法确定原因。'));
		if(lines.length)div(detail,'rq-findings',lines.join(' · '));
	}
	function mark(r) {
		const line=div(table,'rq-event');
		span(line,'rq-time',when(r.at,date)+' '+when(r.at)).title=new Date(r.at).toLocaleString(uiLocale);
		strong(line,null,markerNames[r.event]);
		span(line,'rq-note',r.event==='compact'?chatName(r.chat)+(r.agent?' · '+tr`子智能体 #${fmt(r.owner)}`:''):identity(r));
	}
	function openTimeline(target,r) {
		if(!r.chat || analysis().timeline)return;
		button(target,'rq-timeline',tr('执行时间轴'),()=>ask({mode:'row',timeline:true,flag:0,chat:r.chat,
			turn:r.turn||0,sort:'time',desc:false}));
	}
	function syncAnalysis(a,q) {
		highlight(a,q);
		by.hidden=dir.hidden=!!a.timeline;
		table.classList.toggle('rq-chronology',!!a.timeline);
		if(tools.hidden)orderChoices(true);
		tools.hidden=false;
		for(const b of modes.children)b.ariaPressed=b.dataset.mode===a.mode;
		period.disabled=!!q.cycle;
		period.options[0].hidden=!q.windows;
		period.value=q.period;
		dates.hidden=q.period!=='custom';
		from.value=q.from||'';to.value=q.to||'';
		for(const [kind,label] of Object.entries(dimensions)){
			const s=selectors[kind],list=a[kind+'s'];
			s.hidden=!list.length;
			s.replaceChildren(new Option(label,''));
			for(const item of list)s.add(new Option(labelFor(kind,item.id),item.id));
			s.value=q[kind+'Id']||'';
		}
		crumb.replaceChildren();
		if(q.chat || a.expired) {
			if(q.chat)span(crumb,null,[chatName(q.chat),a.timeline?tr('执行时间轴'):q.turn&&tr('逐条请求')].filter(Boolean).join(' · '));
			button(crumb,'rq-back',a.expired?tr('清空筛选'):tr('返回上级'),()=>ask(a.expired?
				{projectId:'',sectionId:'',chat:0,turn:0,timeline:false}:
				{mode:q.turn?'turn':'chat',timeline:false,turn:0,chat:q.turn?q.chat:0,sort:'total',desc:true}));
		}
		for(const k of Object.keys(pick))pick[k]=String(q[k]??'');
		desc=q.desc;page=a.page;
		if(!searchTimer)query=search.value=q.term||'';
		fill('model',tr('全部模型'),a.models.map(k=>[k,k==='?'?tr('模型未知'):k]));
		fill('effort',tr('全部档位'),a.efforts.map(k=>[k,k==='?'?tr('档位未知'):k]));
		fill('role',tr('全部来源'),a.hasAgents?[['main',tr('仅主会话')],['agent',tr('仅子智能体')]]:[]);
		fill('evidence',tr('全部记录'),a.filters.map(k=>[k,labels[k]||tr('未计价')]));
		search.ariaLabel=search.placeholder=a.filters.includes('fingerprint')?tr('搜索模型或指纹'):tr('搜索模型');
	}
	function jump(target,r) {
		if(state.scope!=='device' || !Number.isInteger(r.link))return;
		button(target,'rq-open-chat',tr('打开主对话'),(b,event)=>{
			if(!openChat(r,event) && !target.querySelector('.rq-link-message'))
				span(target,'rq-note rq-link-message',tr('对话入口已变化，请刷新后重试。')).role='status';
		});
	}
	function groupDetail(detail,r) {
		const sections=div(detail,'rq-sections');
		const grid=element(sections,'dl','rq-tokens');
		function line(label,value) {
			const pair=div(grid);
			element(pair,'dt',null,label);
			element(pair,'dd',null,value);
		}
		line(tr('响应次数'),fmt(r.count));
		line(tr('首条至末条响应'),new Date(r.first).toLocaleString(uiLocale)+' – '+new Date(r.at).toLocaleString(uiLocale));
		line(tr('其中推理'),fmt(r.reasoning));
		const split=element(sections,'dl','rq-estimate');
		function part(label,n,tokens,priced,usd){
			if(!n)return;
			const pair=div(split);
			element(pair,'dt',null,label);
			element(pair,'dd',null,[tr`${fmt(n)} 条响应`,fmt(tokens)+' Token',
				priced?money(Math.max(0,usd)):tr('未计价'),priced<n?tr`已计价 ${fmt(priced)}/${fmt(n)}`:''].filter(Boolean).join(' · '));
		}
		part(tr('主会话'),r.count-r.agentCount,r.total-r.agentTotal,r.priced-r.agentPriced,r.usd-r.agentUSD);
		part(tr('子智能体'),r.agentCount,r.agentTotal,r.agentPriced,r.agentUSD);
		const actions=div(detail,'rq-share');
		const drill=mode=>ask({mode,chat:r.chat,turn:r.turn||0,sort:mode==='row'?'time':'total',desc:true});
		if(!r.turn)button(actions,'rq-drill-turn',tr('按轮次'),()=>drill('turn'));
		button(actions,'rq-drill-row',tr('逐条请求'),()=>drill('row'));
		openTimeline(actions,r);
		jump(actions,r);
	}
	function first(){if(analysis())return ask({});page=0;list();}
	function picker(target,key,name) {
		const s=element(target,'select','rq-'+key);
		s.ariaLabel=name;
		s.onchange=e=>{
			if(!trusted(e)) {s.value=pick[key];return;}
			pick[key]=s.value;
			first();
		};
		return s;
	}
	const search=element(find,'input','rq-search');
	search.type='search';
	search.autocomplete='off';
	search.spellcheck=false;
	search.maxLength=100;
	search.oninput=e=>{
		if(!trusted(e)) {search.value=query;return;}
		query=search.value;
		if(analysis()){
			clearTimeout(searchTimer);
			searchTimer=setTimeout(()=>{searchTimer=null;first();},180);
		}else first();
	};
	const more=button(find,'rq-more','',b=>b.ariaExpanded=b.ariaExpanded!=='true'),
		choices=div(find,'rq-choices');
	choices.id='rq-choices';
	more.setAttribute('aria-controls',choices.id);
	const menus={model:tr('请求模型'),effort:tr('推理档位'),role:tr('会话来源'),evidence:tr('筛选')};
	for(const k in menus)menus[k]=picker(choices,k,menus[k]);
	const controls=Object.values(menus);
	function fill(key,title,items) {
		const s=menus[key];
		if(pick[key]&&!items.some(([k])=>k===pick[key])){
			if(analysis())items.push([pick[key],pick[key]==='?'?tr('未知'):pick[key]]);
			else {page=0;pick[key]='';}
		}
		s.hidden=!items.length;
		s.replaceChildren();
		if(!s.hidden) {
			for(const [k,v] of [['',title],...items])s.add(new Option(v,k));
			s.value=pick[key];
		}
	}
	function resetFilters() {
		query=search.value='';
		for(const k in menus)menus[k].value=pick[k]='';
		page=0;
	}
	const clearBtn=button(find,'rq-clear',tr('清空筛选'),()=>{
		resetFilters();
		if(analysis())ask({chat:0,turn:0,timeline:false,flag:0,sectionId:'',projectId:''});else list();
		focusQuiet(search);
	});
	const by=picker(order,'sort',tr('排序方式')),
		headings={time:tr('记录时间'),cost:tr('费用'),input:tr('输入'),rate:tr('缓存命中率'),output:tr('输出'),total:tr('Token 合计'),
			uncached:tr('未缓存输入'),count:tr('响应次数'),reasoning:tr('其中推理'),agentTotal:tr('子智能体 Token')};
	function orderChoices(extended) {
		by.replaceChildren();
		for(const k in headings) {
			if(!extended&&['uncached','count','reasoning','agentTotal'].includes(k))continue;
			by.add(new Option(headings[k],k));
		}
	}
	orderChoices(false);
	const dir=button(order,'rq-direction','',()=>{desc=!desc;first();}),
		limit=picker(pager,'size',tr('每页条数'));
	for(const n of [12,25,50]) limit.add(new Option(tr`每页 ${n} 条`,n));
	const prev=button(pager,'rq-prev',tr('上一页'),()=>move(-1)),
		index=span(pager);
	const next=button(pager,'rq-next',tr('下一页'),()=>move(1)),
		money=n=>priceText(n,state.report.pricing);
	const unpriced=r=>r.usd==null;
	function analysisTotals(t) {
		const rate=t.input&&t.cached!=null?(100*t.cached/t.input).toFixed(1)+'%':'—';
		summary.textContent=[tr('输入 ')+short(t.input),tr('未缓存输入')+' '+(t.uncached==null?'—':short(t.uncached)),
			tr('输出 ')+short(t.output),tr('命中率')+' '+rate].join(' · ');
		hint.textContent=[tr('API 估算小计'),t.priced?money(t.usd):'—',t.priced<t.count?
			'* '+tr`已计价 ${fmt(t.priced)}/${fmt(t.count)}`:'',money(0)==='—'?tr('暂无可用汇率'):''].filter(Boolean).join(' · ');
		return t.priced>0;
	}
	function totals(rows) {
		let input=0,output=0,cached=0,usd=0,priced=0;
		for(const r of rows) {
			input+=r.input;output+=r.output;
			cached+=r.cached??NaN;
			if(!unpriced(r)){priced++;usd+=r.usd;}
		}
		const rate=input&&[input,cached].every(Number.isSafeInteger)?(100*cached/input).toFixed(1)+'%':'—';
		summary.textContent=rows.length?tr('输入 ')+short(input)+' · '+tr('输出 ')+short(output)+' · '+tr('命中率')+' '+rate:'';
		const sum=priced?money(usd):'—',partial=priced<rows.length;
		hint.textContent=[partial?tr`已计价 ${fmt(priced)}/${fmt(rows.length)}`:'',
			partial&&priced?tr('API 估算 · 部分'):tr('API 估算小计'),sum==='—'?'':sum,
			money(0)==='—'?tr('暂无可用汇率'):''].filter(Boolean).join(' · ');
		return sum!=='—';
	}

	function focusRow(row) {
		focusQuiet(row);
		row.scrollIntoView({block:'nearest',behavior:'instant'});
	}
	function onKey(e) {
		if(!e.isTrusted||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.isComposing ||
				!allowed()||!state?.report) return;
		const row=e.target.closest('.rq-row');
		if(!row&&!(e.target===search&&(e.key==='Enter'||e.key==='ArrowDown')))return;
		const rows=[...table.querySelectorAll('.rq-row')];
		if(row&&(e.key==='PageDown'||e.key==='PageUp')) {
			e.preventDefault();e.stopPropagation();
			const step=e.key==='PageDown'?1:-1;
			if(!(step>0?next:prev).disabled)move(step);
			return;
		}
		const at=rows.indexOf(row),
			target=!row?rows[0]:({ArrowDown:rows[at+1],ArrowUp:rows[at-1],Home:rows[0],End:rows.at(-1)})[e.key];
		if(!target)return;
		e.preventDefault();e.stopPropagation();
		focusRow(target);
	}
	box.addEventListener('keydown',onKey);
	function dismiss(e) {
		if(!opened||!e.isTrusted||!allowed()||!e.composedPath().includes(table))return;
		const row=activeElement()?.closest('.rq-row')||opened;
		toggle(opened);
		focusRow(row);
		return true;
	}
	function move(step) {
		if(analysis()){nextFocus=true;return ask({page:page+step});}
		page+=step;
		list();
		focusQuiet(table.querySelector('.rq-row'));
		table.scrollIntoView({block:'start'});
	}
	function toggle(row,r,open=false) {
		const hide=opened===row;
		if(opened) {
			opened.ariaExpanded='false';
			opened.nextElementSibling.remove();
			opened=null;
		}
		if(hide) return;
		opened=row;
		row.ariaExpanded='true';
		const detail=div(table,'rq-detail');
		row.after(detail);
		facts(detail,r);
		if(r.count)return groupDetail(detail,r);
		const groups=div(detail,'rq-sections');
		let grid=element(groups,'dl','rq-models');
		function field(name,value) {
			if(value==null||value===''||value==='—') return;
			const pair=div(grid);
			element(pair,'dt',null,name);
			element(pair,'dd',null,value);
		}
		const same=r.model&&r.configured===r.model&&r.model===r.server;
		if(same)field(tr('配置、请求与返回同名'),r.model);
		else field(tr('本轮配置模型'),r.configured);
		if(state.report.batch!=null)field(tr('用量推理档位'),r.effort||tr('未知'));
		else field(tr('本轮推理档位'),r.effort);
		if(!same) {
			field(tr('请求模型'),r.model);
			field(tr('返回模型'),r.server);
		}
		field(tr('后端指纹'),r.fingerprint);
		field(labels.route,r.route?r.route.from+' → '+r.route.to:null);
		grid=element(groups,'dl','rq-tokens');
		field(tr('输入'),fmt(r.input));
		field(tr('缓存读取'),fmt(r.cached));
		if(analysis())field(tr('未缓存输入'),fmt(r.uncached));
		field(tr('输出'),fmt(r.output));
		field(tr('其中推理'),fmt(r.reasoning));
		field(tr('Token 合计'),fmt(r.total));
		grid=element(groups,'dl','rq-estimate');
		const c=r.cost;
		field(tr('API 估算'),c?.missingRate?tr('缺少模型单价'):c?.missingUsage?tr('用量明细不完整'):money(r.usd));
		if(c&&!unpriced(r)) {
			field(tr('普通输入'),money(c.inputUSD));
			field(tr('缓存读取'),money(c.readUSD));
			field(tr('缓存写入'),money(c.writeUSD));
			field(tr('输出（含推理）'),money(c.outputUSD));
		}
		const rules=[r.fingerprint&&tr('system_fingerprint 反映后端配置，不能验证模型身份。'),
			(checks.server(r)||checks.configured(r))&&tr('不同名称可能来自模型别名或版本快照，单凭名称无法确认改道。'),
			r.route&&tr('model/rerouted 通知对应整轮，无法定位单个请求。')].filter(Boolean);
		const share=div(detail,'rq-share');
		openTimeline(share,r);
		jump(share,r);
		if(rules.length) infoDisclosure(share,detail,tr('模型证据说明'),rules.join('\n'),{open,title:''});
		const send=button(share,'rq-copy',tr('复制本条 JSON'),b=>{
			if(state&&!state.busy&&opened===row&&row.nextElementSibling===detail) copy(r,b);
		});
		send.disabled=state.busy;
		span(share,'rq-copy-status').role='status';
		const warn=span(share,null,tr('单条统计 · UTC · USD · 剪贴板可能留存'));
		warn.id='rq-copy-hint';
		send.setAttribute('aria-describedby',warn.id);
	}
	function record(r,cols,term) {
		const b=button(table,'rq-row rq-grid','',row=>{
			toggle(row,r);
			if(opened){
				for(const el of [row.nextElementSibling,row])el.scrollIntoView({block:'nearest'});
			}
		});
		records.set(b,r);
		b.ariaExpanded='false';
		const stamp=span(b,'rq-time',when(r.at));
		element(stamp,'small',null,when(r.at,date));
		stamp.title=new Date(r.at).toLocaleString(uiLocale);
		if(cols.identity) {
			const info=span(b,'rq-identity'),
				name=r.model||tr('模型未知');
			if(analysis()){
				strong(info,null,identity(r)).title=identity(r);
				const group=[labelFor('section',r.section),labelFor('project',r.project)].filter(Boolean).join(' / ');
				if(group)element(info,'small','rq-config',group).title=group;
				if(r.count)element(info,'small','rq-level',tr`${fmt(r.count)} 条响应`);
			}
			if(!r.count||r.model)strong(info,null,name).title=name;
			if(r.effort)element(info,'small','rq-level',r.effort).title=r.effort;
			if(term&&r.configured!==r.model&&r.configured?.toLowerCase().includes(term))
				element(info,'small','rq-config',tr('本轮配置模型')+' · '+r.configured);
			if(r.server&&r.server!==r.model) element(info,'small','rq-return','↳ '+r.server).title=r.server;
			const flags=span(info,'rq-flags');
			if(r.flags)for(const [bit,label] of Object.entries(signalNames))
				if(r.flags&bit)element(flags,'small',+bit<16?'rq-notable':'rq-context',label);
			if(r.agent) element(flags,'small',null,tr('子智能体请求'));
			for(const [key,test] of Object.entries(checks))
				if(test(r)) element(flags,'small','rq-'+key+'-flag',labels[key]);
		}
		function metric(cls,label,text) {
			const cell=span(b,cls,text);
			cell.dataset.label=label;
			cell.ariaLabel=label+' '+text;
			return cell;
		}
		metric('rq-input',tr('输入'),fmt(r.input));
		if(analysis())metric('rq-uncached',tr('未缓存输入'),fmt(r.uncached));
		const cache=cols.cache&&metric('rq-cache',tr('缓存读取'),fmt(r.cached));
		if(r.cached!=null&&r.input>0) {
			const pct=(100*r.cached/r.input).toFixed(1)+'%';
			element(cache,'small',null,pct);
			cache.title=tr('缓存命中率')+' '+pct;
			cache.ariaLabel=tr('缓存读取')+' '+fmt(r.cached)+' · '+cache.title;
		}
		metric('rq-output',tr('输出'),fmt(r.output));
		metric('rq-total',tr('合计'),fmt(r.total));
		if(cols.cost)metric('rq-cost',tr('API 估算'),unpriced(r)?tr('未计价'):money(r.usd)+(r.priced<r.count?' *':''));
		return b;
	}

	// Only unique matches can carry selection across snapshots.
	function resolve(row,prior,rows) {
		const old=records.get(row);
		if(!old||!prior) return;
		if(prior===rows) return old;
		const same=r=>'chat turn owner count at model server agent configured effort fingerprint input cached output reasoning total usd'.split(' ').every(k=>r[k]===old[k]) &&
			['at','from','to'].every(k=>r.route?.[k]===old.route?.[k]);
		const found=rows.filter(same);
		if(found.length===1&&prior.filter(same).length===1) return found[0];
	}
	function rank(r) {
		const {sort}=pick;
		if(sort==='time') return Date.parse(r.at);
		if(sort==='cost') return r.usd;
		if(sort!=='rate') return r[sort];
		if(r.input>0&&r.cached!=null) return r.cached/r.input;
	}
	function syncOrder() {
		by.value=pick.sort;
		limit.value=pick.size;
		dir.dataset.direction=desc?'desc':'asc';
		dir.textContent=desc?'↓ '+tr('降序'):'↑ '+tr('升序');
	}
	function list(prior) {
		syncOrder();
		const {rows,criteria:q}=state.report,size=+pick.size,a=analysis();
		const focus=activeElement(),inside=table.contains(focus),
			sortKey=inside&&focus.dataset.sort;
		const keep=resolve(opened,prior||rows,rows),
			restore=inside&&resolve(focus.closest('.rq-row')||opened,prior,rows);
		const info=!!table.querySelector('.pt-info[aria-expanded=true]');
		opened=null;
		table.replaceChildren();
		const subset=!a&&pick.model?rows.filter(r=>r.model===pick.model):rows,
			items=Object.keys(checks).filter(k=>subset.some(checks[k])).map(k=>[k,labels[k]]);
		if(rows.some(unpriced)&&rows.some(r=>!unpriced(r)))items.push(['unpriced',tr('未计价')]);
		if(!a)fill('evidence',tr('全部记录'),items);
		const {evidence,role,effort}=pick;
		const count=Object.keys(menus).filter(k=>pick[k]).length;
		more.hidden=choices.hidden=controls.every(s=>s.hidden);
		more.textContent=tr('筛选')+(count?' · '+count:'');
		clearBtn.hidden=!count&&!query&&!q?.flag&&!q?.projectId&&!q?.sectionId;
		const term=query.trim().toLowerCase(),
			check=evidence==='unpriced'?unpriced:checks[evidence];
		const hits=a?rows:subset.filter(r=>(!check||check(r))&&(!role||!!r.agent===(role==='agent')) &&
			(!effort||(r.effort||'?')===effort) &&
			(!term||[r.model,r.configured,r.server,r.fingerprint].some(s=>s?.toLowerCase().includes(term))));
		const rate=a||hits.some(r=>r.cached!=null&&r.input>0),priced=a?analysisTotals(a.summary):totals(hits);
		for(const item of by.options) {
			item.hidden=item.disabled=['count','agentTotal'].includes(item.value)?!a||a.mode==='row':
				['reasoning','uncached'].includes(item.value)?!a:!a&&(item.value==='cost'?!priced:item.value==='rate'?!rate:false);
			if(hits.length&&item.hidden&&pick.sort===item.value){pick.sort='time';syncOrder();}
		}
		// Only refresh follows the selection across pages.
		if(!a)hits.sort((a,b)=>{
			const x=rank(a),y=rank(b);
			return Number.isFinite(x)&&Number.isFinite(y)?(desc?y-x:x-y):Number.isFinite(y)-Number.isFinite(x);
		});
		const at=!a&&prior?hits.indexOf(restore||keep):-1;
		if(at>=0) page=Math.floor(at/size);
		const length=a?a.length:hits.length,pages=Math.ceil(length/size);
		page=Math.min(page,Math.max(0,pages-1));
		caption.textContent=a?(a.timeline?tr('执行时间轴'):modesText[a.mode])+' · '+fmt(length):tr`匹配 ${fmt(hits.length)} / ${fmt(rows.length)} 条`;
		pager.hidden=!pages||length<=12&&size===12;
		prev.hidden=next.hidden=index.hidden=pages<2;
		prev.disabled=page===0;
		next.disabled=page+1>=pages;
		index.textContent=pages?(page+1)+' / '+pages:'';
		if(!hits.length) {
			div(table,'pt-empty',tr('无匹配记录'));
			if(inside) focusQuiet(search);
			return;
		}
		const cols={identity:!!a||hits.some(r=>r.model||r.effort||r.server||r.agent||r.route||r.fingerprint),
			cache:hits.some(r=>r.cached!=null),cost:!!a||priced||hits.some(r=>r.cost&&unpriced(r))};
		table.classList.toggle('rq-no-identity',!cols.identity);
		table.style.setProperty('--rq-metrics',String(3+(+cols.cache)+(+cols.cost)+Number(!!a)));
		const head=div(table,'rq-head rq-grid');
		head.hidden=!!a?.timeline;
		// Sort the rate, not the cached token count.
		for(let [label,key] of [[tr('记录时间'),'time'],[a?tr('对话与模型'):cols.identity&&tr('请求模型')],[tr('输入'),'input'],[a&&tr('未缓存输入'),'uncached'],
			[cols.cache&&tr('缓存读取'),rate?'rate':null],[tr('输出'),'output'],[tr('合计'),'total'],[cols.cost&&tr('API 估算'),priced&&'cost']]) {
			if(!label)continue;
			const cell=span(head,null,key?null:label);
			if(!key)continue;
			if(key==='rate') {
				div(cell,null,label);
				label=tr('命中率');
			}
			const b=button(cell,'rq-column',label,()=>{
				desc=pick.sort===key?!desc:true;
				pick.sort=key;
				first();
				table.scrollIntoView({block:'start',behavior:'instant'});
			});
			b.dataset.sort=key;
			if(pick.sort===key)b.dataset.direction=dir.dataset.direction;
			b.title=tr('排序方式')+' · '+label;
			b.ariaLabel=b.title+(pick.sort===key?' · '+(desc?tr('降序'):tr('升序')):'');
		}
		let target;
		for(const r of a?hits:hits.slice(page*size,page*size+size)) {
			if(r.event){mark(r);continue;}
			const b=record(r,cols,term);
			if(r===keep) toggle(b,r,info);
			if(r===restore) {
				const child=focus.matches('.pt-info')?'.pt-info':focus.matches('.rq-copy')?'.rq-copy':null;
				target=child&&r===keep?b.nextElementSibling.querySelector(child):b;
			}
		}
		if(nextFocus) {
			nextFocus=false;
			const firstRow=table.querySelector('.rq-row');
			if(firstRow)focusRow(firstRow);
			else table.scrollIntoView({block:'nearest'});
		}else if(inside) {
			const column=sortKey&&[...head.querySelectorAll('button')].find(b=>b.dataset.sort===sortKey&&b.checkVisibility());
			focusQuiet(column||target||search);
		}
	}
	function empty() {
		resetFilters();
		opened=null;
		for(const node of [caption,summary,...controls,table,index,hint]) node.replaceChildren();
		table.classList.remove('rq-no-identity');
		table.style.removeProperty('--rq-metrics');
		search.placeholder='';
		search.ariaLabel=null;
		more.ariaExpanded='false';
		find.hidden=pricing.hidden=order.hidden=pager.hidden=true;
	}
	function clear() {
		clearTimeout(searchTimer);
		searchTimer=nextFocus=null;
		tools.hidden=true;
		orderChoices(false);
		highlight(null);
		by.hidden=dir.hidden=false;
		table.classList.remove('rq-chronology');
		crumb.replaceChildren();
		for(const s of Object.values(selectors))s.replaceChildren();
		state=null;
		pick.sort='time';desc=true;pick.size='12';refocus=false;
		syncOrder();
		box.ariaBusy=null;
		status.replaceChildren();
		routes.replaceChildren();
		help.close();
		help.button.hidden=true;
		empty();
	}
	function render(view) {
		const {scope,peak,enabled,canThread,canDevice,busy,report,failed}=view;
		const local=scope==='thread',access=enabled&&(local?canThread:canDevice);
		if(!access||state?.scope!==scope||state.canDevice!==canDevice||state.canThread!==canThread) clear();
		const prior=state?.report,
			keep=prior===report&&currency===view.currency;
		state={...view,report:access?report:null};
		currency=view.currency;
		box.ariaBusy=busy;
		thread.disabled=!enabled||!canThread||!!peak?.cycle;
		device.disabled=!enabled||!canDevice||!!peak?.cycle;
		thread.title=canThread?'':tr('请先打开本地对话');
		device.title=canDevice?'':tr('请在「隐私与数据」中允许跨会话读取。');
		thread.ariaPressed=!!access&&local;
		device.ariaPressed=!!access&&!local;
		if(busy) refocus=activeElement()===reload;
		reload.disabled=!access||busy||!!peak?.blocked;
		if(!busy&&refocus) {
			refocus=false;
			if(!activeElement()&&allowed()) focusQuiet(reload);
		}
		const ready=access&&report&&!report.error,length=report?.rows?.length,a=ready&&report.analysis,
			message=!enabled?tr('请在「功能」中开启「启用统计」「用量概览与明细」和「Token 与缓存」。'):
			!access?tr('请打开本地对话，或在「隐私与数据」中允许跨会话读取。'):
			peak?.blocked|| (busy?tr('正在读取请求记录…'):!report?tr('点击刷新读取请求记录。'):failed||report.error?tr('无法读取请求记录，请稍后刷新。'):
			a?.expired?tr('筛选已失效，请清空后重新选择。'):!length?report.uncovered?tr('未覆盖该时段'):tr('暂无请求记录'):'');
		const messages=[],note=(...a)=>messages.push(...a);
		if(peak&&access&&(!a||report.criteria.period==='peak')){
			const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
			for(const w of peak.windows)note(exactRange({report:w,zone},tr,local?tr('当前会话'):tr('本机')));
			note(peak.across&&tr('已忽略分区和项目筛选'),!a&&peak.model&&tr('模型 ')+peak.model,!a&&peak.effort&&tr('档位 ')+peak.effort,!a&&roleName(peak.role,tr),
				peak.mixed&&!peak.blocked&&tr('当前会话请求不覆盖子智能体'));
		}
		note(message);
		if(ready) {
			const count=report.batch??length;
			if(report.truncated&&count)note(tr('最早已载入')+' '+new Date(report.oldest).toLocaleString(uiLocale));
			if(report.partial&&(length||!report.uncovered))note(tr('未完整覆盖或记录有变化'));
			if(a){
				note(tr`匹配 ${fmt(a.summary.count)} / ${fmt(report.total)} 条`,a.projectLimited&&tr('项目分布已达上限'),
					a.sectionLimited&&tr('分区用量已达上限'));
				if(peak&&report.criteria.period==='peak'&&peak.expected!=null)note(tr`原时段 ${fmt(peak.expected)} 条响应`);
			}
			else if(peak)note(tr`钻取匹配 ${fmt(length)} 条 · 检查最近 ${fmt(count)} 条，本次扫描共 ${fmt(report.total)} 条`);
			else if(report.total>count) note(tr`仅展示最近 ${fmt(count)} 条，共 ${fmt(report.total)} 条`);
			if(!local&&view.includeAgents&&report.legacyCount>0)
				note(tr`本机扫描中另有 ${fmt(report.legacyCount)} 条旧版子智能体用量缺少响应 ID，仅计入概览，不列为请求。`);
			if(report.limited||report.skipped) note(tr('记录不完整'));
			if(report.skipped) note(tr`已跳过 ${fmt(report.skipped)} 项`);
			if(report.at) note(tr`更新于 ${when(report.at,date)} ${when(report.at)}`);
			if((busy||failed)&&count) note(tr('正在显示上次结果'));
		}
		if(peak?.cycle && a?.cycle) {
			const {initial,used,sparse,first,last}=a.cycle;
			const clock=ms=>new Date(ms).toLocaleString(uiLocale);
			note(tr('周额度复盘'),first && last && tr('首末观测')+' '+clock(first)+' – '+clock(last),initial!=null && used!=null &&
				tr`周期已用额度 ${fmt(initial)}% → ${fmt(used)}%（变化 ${fmt(+(used-initial).toFixed(2))} 个百分点）`,
				sparse&&tr('观测稀疏'),tr('仅含已核实账号的同期请求，不能据此分摊官方扣减。'));
		}else if(enabled&&!local&&canDevice&&!peak?.cycle) note(tr('本机统计 · 可能含多个账号'));
		const text=messages.filter(Boolean).join(' · ');
		if(status.textContent!==text)status.textContent=text;
		status.toggleAttribute('data-detail',!!(peak||message||report?.limited||report?.skipped||report?.partial||report?.legacyCount));
		help.button.hidden=!ready||!length;
		if(help.button.hidden) help.close();
		for(const b of units.children) {
			b.disabled=view.blocked||busy;
			b.ariaPressed=b.dataset.unit===currency;
		}
		if(keep&&ready&&(a||length)) {
			const send=table.querySelector('.rq-copy');
			if(send) send.disabled=busy;
			return;
		}
		routes.replaceChildren();
		if(ready&&local&&report.routes?.length) {
			strong(routes,null,tr('当前会话改道通知'));
			div(routes,'rq-note',tr('本次连接 · 按轮记录'));
			for(const r of report.routes)
				div(routes,null,when(r.at,date)+' '+when(r.at)+' · '+r.from+' → '+r.to);
		}
		if(!ready||!length&&!a) return empty();
		if(a){
			find.hidden=order.hidden=false;
			pricing.hidden=!view.showCurrency;
			syncAnalysis(a,report.criteria);
			list(prior?.rows);
			return;
		}
		find.hidden=order.hidden=false;
		const {rows}=report,focused=activeElement();
		for(const key of ['model','effort']) {
			const keys=[...new Set(rows.map(r=>r[key]||'?'))].sort();
			fill(key,key==='model'?tr('全部模型'):tr('全部档位'),
				keys.length<2?[]:keys.filter(k=>k!=='?'||key==='effort').map(k=>[k,k==='?'?tr('档位未知'):k]));
		}
		fill('role',tr('全部来源'),canDevice&&view.includeAgents&&rows.some(r=>r.agent)?
			[['main',tr('仅主会话')],['agent',tr('仅子智能体')]]:[]);
		pricing.hidden=!view.showCurrency;
		search.ariaLabel=search.placeholder=rows.some(checks.fingerprint)?tr('搜索模型或指纹'):tr('搜索模型');
		list(prior?.rows);
		if(controls.some(s=>s.hidden&&s===focused))focusQuiet(search);
	}
	function resize() {
		const f=activeElement();
		if(!f||!box.contains(f)||f.checkVisibility())return;
		if(f===by||f===dir)focusQuiet(table.querySelector('[data-sort="'+pick.sort+'"]'));
		else if(f.dataset.sort)focusQuiet(by);
		else focusQuiet(choices.contains(f)?more:search);
	}
	function dispose() {
		box.removeEventListener('keydown',onKey);
		clear();
		box.replaceChildren();
		box.remove();
	}
	return {render,dismiss,resize,dispose};
})
