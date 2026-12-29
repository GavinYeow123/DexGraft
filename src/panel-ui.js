function currentPanelAction(button,binding=epoch,thread=id) {
	if (!alive || !active() || options.blocked || !id || id!==thread || epoch!==binding || api.closing() ||
			document.hidden || hostModal() || !host.isConnected || panel.hidden || !panel.contains(button) ||
			button.matches(':disabled,[aria-disabled=true]') || !visible(button) ||
			!button.checkVisibility(fullyVisible)) return false;
	const here=locate();
	return here.kind==='composer' && here.editor===editorNode && here.id===id && here.hasContent;
}

function sessionBrief() {
	const m=[value.model,value.effort].filter(Boolean).join(' / ') || tr('未知模型'),
		ctx=value.context, th=value.thread, sp=value.speed?.current || value.speed?.latest,
		hit=hitRate(th), note=contextNote(value), parts=[tr('Codex 会话摘要（')+m+tr('）')];
	if (ctx) parts.push(tr('上下文 ')+contextPercent(occupancy(ctx),true)+' ('+fmt(ctx.tokens)+'/'+fmt(ctx.capacity)+')'+
		(ctx.at?' · '+tr('上报 ')+clock(ctx.at):''));
	if (note) parts.push(note);
	if (th) parts.push(tr('总 Token ')+fmt(th.total)+tr(' · 输出 ')+fmt(th.output));
	if (Number.isFinite(hit)) parts.push(tr('会话缓存命中 ')+contextPercent(hit));
	if (sp?.rate) parts.push((sp===value.speed?.current?tr('本轮估 ≈'):tr('上轮 '))+rate(sp.rate)+' tok/s'+
		(sp.model && sp.model===value.model?'':' ('+(speedModelName(sp.model)||tr('模型未知'))+')'));
	return '> '+parts.join(' · ');
}
function consume(e){e.preventDefault();e.stopPropagation();}
const categoryTab=key=>categories.querySelector('[data-module="'+key+'"]');
async function copyBrief(compact=false) {
	try {
		await navigator.clipboard.writeText(compact?'/compact':sessionBrief());
		return true;
	} catch {return false;}
}
function navigateButtons(bar,name) {
	bar.role='group';
	bar.ariaLabel=name;
	bar.addEventListener('keydown',e=>{
		if (e.altKey || e.metaKey || e.ctrlKey || e.isComposing) return;
		const items=[...bar.children].filter(b=>b.matches('button:enabled') && b.checkVisibility()),
			i=items.indexOf(e.target), n=items.length;
		if (i<0) return;
		const at=menuIndex(e.key,i,n);
		if (!Number.isInteger(at)) return;
		consume(e);
		items[at].focus();
	});
}
function describeOption(control,id,description) {
	const title=control.previousElementSibling;
	control.ariaLabel=title.textContent;
	const help=span(title,'pt-control-help',description);
	help.id='pt-help-'+id;
	control.setAttribute('aria-describedby',help.id);
	return help;
}
function createChatLimits(body) {
	const tab=categoryTab('chats'), box=div(body,'dg-limits');
	box.hidden=true;
	const intro=element(box,'p','hint',tr('编辑 Codex 用户配置（config.toml）。清空并保存可移除覆盖。')),
		fields=[],topics=new Map([[intro,[intro.textContent]]]), scenes=div(box,'dg-limit-scenes'), sceneTitle=tr('快速填入草稿');
	span(scenes,'hint',sceneTitle+' · '+tr('只填入窗口上限和并发数，保留压缩阈值。保存后才写入。'));
	topics.set(scenes,[sceneTitle]);
	const sceneBar=div(scenes,'dg-limit-presets');
	navigateButtons(sceneBar,sceneTitle);
	for (const [title,context,agents] of [
		[tr('省流低并发（默认 / 4）'),'',4],
		[tr('均衡常用（272K / 6）'),272000,6],
		[tr('重度并行（400K / 12）'),400000,12]
	]) {
		topics.get(scenes).push(title);
		const button=btn(sceneBar,null,title);
		button.dataset.context=context;button.dataset.agents=agents;
		button.onclick=e=>fill(e,{context,agents});
	}
	const list=div(box,'pt-option-list');
	function setDraft(key,text) {
		if (text===userValue(key)) delete edits[key];
		else edits[key]=text;
	}
	function fill(e,values) {
		if (!canEdit(e) || !data || e.currentTarget.disabled) return;
		for (const [key,value] of Object.entries(values)) setDraft(key,String(value));
		paint('');
		fields.find(f=>f.key===Object.keys(values)[0]).input.focus();
	}
	function field(key,title,help,presets) {
		const row=div(list,'option'), name=element(row,'label',null,title), input=element(row,'input','dg-limit-'+key);
		name.htmlFor=input.id='dg-limit-'+key;
		input.inputMode='numeric';
		input.maxLength=32;
		input.autocomplete='off';
		const hint=describeOption(input,'limit-'+key,help);
		hint.hidden=true;
		const conversion=key==='agents'?null:span(row,'dg-limit-conversion'), group=element(row,'details','dg-common');
		element(group,'summary',null,tr('常用值'));
		const bar=div(group,'dg-limit-presets');
		navigateButtons(bar,title);
		for (const value of [...presets,'']) {
			const button=btn(bar,null,value?compactEnglish(value):tr('恢复默认'));
			button.dataset.value=value;
			button.onclick=e=>fill(e,{[key]:value});
		}
		const note=span(row,'dg-limit-values');
		note.id='dg-read-'+key;
		input.setAttribute('aria-describedby',hint.id+' '+note.id);
		input.oninput=e=>{
			if (!e.isTrusted || !visible() || !data || pending || input.disabled) return;
			setDraft(key,input.value);
			paint();
		};
		topics.set(row,[title,key==='context'?'模型容量 model capacity':help,key,
			...presets.map(compactEnglish),...presets,tr('恢复默认'),
			key==='compactLimit'?'自动压缩 auto compaction auto-compaction model_auto_compact_token_limit':
			key==='context'?'model_context_window':'agents.max_threads max_concurrent_threads_per_session 子代理']);
		fields.push({key,input,note,bar,conversion,row,hint});
	}
	field('context',tr('上下文窗口上限（Token）'),tr('按模型容量设置，不改变自动压缩阈值。'),[128000,200000,272000,400000,1000000]);
	field('compactLimit',tr('自动压缩触发阈值（Token）'),tr('达到阈值时，Codex 尝试压缩上下文。'),[180000,230000,340000]);
	field('agents',tr('每个对话的子智能体并发上限'),tr('不含主智能体。提高并发可能增加用量。'),[4,6,8,12]);
	const compact=fields.find(f=>f.key==='compactLimit'),conflict=div(compact.row,'dg-threshold'),
		warning=span(conflict,null,tr('压缩阈值高于窗口，可调整草稿或手动修改。'));
	warning.id='dg-compact-warning';
	const adjust=btn(conflict,'dg-adjust'), suggested=()=>({272000:230000,400000:340000})[raw('context')];
	adjust.onclick=e=>{
		const value=suggested();
		if(value && !conflict.hidden && data?.supportsCompactLimit)fill(e,{compactLimit:value});
	};
	const actions=div(box,'dg-limit-actions dg-draft-bar'), reminder=div(panel,'dg-chat-draft');
	panel.insertBefore(reminder,content);
	reminder.role='status';
	reminder.hidden=true;
	const remind=()=>{reminder.hidden=!box.hidden || !Object.keys(edits).length;}, status=element(actions,'p','hint');
	status.role='status';
	const save=btn(actions,'dg-limit-save',tr('保存到 Codex')), read=btn(actions,'dg-limit-read');
	topics.set(read,[tr('读取 Codex 配置'),tr('重新读取')]);
	const discard=btn(actions,'dg-limit-discard',tr('放弃草稿')),
		visible=()=>alive && !options.blocked && policy.reviewed && !document.hidden && box.checkVisibility() && category==='chats';
	let serial=0,pending=null,data,edits={},timer,message='',reference;
	const userValue=key=>String(data?.[key]??''), raw=key=>edits[key]??userValue(key),
		canEdit=e=>e.isTrusted && visible() && !pending && e.currentTarget.checkVisibility();
	function reported() {
		if (box.hidden || !active() || !prefs.context || kind!=='composer' || !id) return '';
		const n=value?.context?.capacity;
		return Number.isSafeInteger(n) && n>0 && (n!==data?.context || n!==data?.resolvedContext || Object.hasOwn(edits,'context'))?tr`当前会话上报 ${fmt(n)}`:'';
	}
	let lastReport;
	function paint(feedback=message) {
		message=feedback;
		const dirty=Object.keys(edits).length>0;
		tab.classList.toggle('dg-unsaved',dirty);
		reminder.textContent=dirty?tr('对话设置尚未保存，关闭将放弃草稿。')+' '+fields.filter(f=>Object.hasOwn(edits,f.key))
			.map(f=>f.input.ariaLabel).join(tr('、')):'';
		remind();
		actions.toggleAttribute('data-dirty',dirty);
		read.disabled=!!pending || !!options.blocked || !policy.reviewed;
		read.textContent=data || message?tr('重新读取'):tr('读取 Codex 配置');
		discard.hidden=!dirty;
		discard.disabled=!!pending;
		let valid=true;
		for (const button of sceneBar.children){
			button.disabled=read.disabled || !data;
			button.ariaPressed=!!data && raw('context')===button.dataset.context && raw('agents')===button.dataset.agents;
		}
		const positive=v=>/^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v));
		const context=raw('context'),threshold=raw('compactLimit');
		conflict.hidden=!data?.supportsCompactLimit || !positive(context) || !positive(threshold) || Number(threshold)<=Number(context);
		const proposal=conflict.hidden?null:suggested();
		adjust.hidden=!proposal;
		adjust.disabled=read.disabled || !proposal;
		adjust.textContent=proposal?tr('调整草稿')+' · '+compactEnglish(proposal):'';
		read.classList.toggle('dg-read-first',!data);
		for (const {key,input,note,bar,conversion,row,hint} of fields) {
			hint.hidden=key!=='agents' || !Object.hasOwn(edits,key);
			row.hidden=key==='compactLimit' && !data?.supportsCompactLimit;
			if (row.hidden) {input.disabled=true;input.value='';note.textContent='';continue;}
			input.disabled=read.disabled || !data;
			input.placeholder=!data?tr('尚未读取'):edits[key]===''?tr('移除用户值'):tr('未设置用户值');
			const text=raw(key), ok=!text || positive(text);
			input.ariaInvalid=!ok;
			if (text!==input.value) input.value=text;
			if (conversion) {
				conversion.hidden=!ok || !text;
				conversion.textContent=conversion.hidden?'':'≈ '+compactEnglish(Number(text));
			}
			for (const button of bar.children) {
				button.disabled=input.disabled;
				button.ariaPressed=!!data && button.dataset.value===text;
			}
			valid&&=ok;
			const labels=[];
			if (data) {
				const user=data[key],effective=key==='context'?data.resolvedContext:
					key==='compactLimit'?data.resolvedCompactLimit:data.resolvedAgents,overridden=effective!=null && effective!==user;
				const saved=user==null?tr('未设置'):fmt(user), draft=text?ok?fmt(Number(text)):tr('输入无效'):tr('移除用户值'),
					edited=Object.hasOwn(edits,key);
				if(edited || overridden)labels.push(edited?tr`已保存 ${saved} → 草稿 ${draft}`:tr`用户值 ${saved}`);
				note.toggleAttribute('data-edited',edited);
				if(overridden)labels.push(tr`Codex 解析值 ${fmt(effective)}`);
				if(overridden && user!=null)labels.push(tr('已被其他设置覆盖'));
				if (key==='agents' && data.disabled) labels.push(tr('子智能体已停用'));
			}
			if (key==='context') {
				lastReport=reported();
				if(lastReport) labels.push(lastReport);
			} else if (key==='agents' && (Number(text)>12 || data?.resolvedAgents>12)) labels.push(tr('实时摘要最多展示 12 个直接子任务'));
			const line=labels.join(' · ');
			note.hidden=!line;
			if (line!==note.textContent) {
				if(key==='context' && lastReport) {
					labels.pop();
					note.textContent=labels.length?labels.join(' · ')+' · ':'';
					span(note,'dg-reported',lastReport);
				} else note.textContent=line;
			}
		}
		save.disabled=read.disabled || !data || !valid || !dirty;
		const notice=options.blocked || !policy.reviewed?tr('请先在「隐私与数据」确认设置，并检查本机偏好文件。'):
			pending?feedback:!valid && data?tr('请输入正整数或留空。'):dirty && data?
			tr('对话设置尚未保存，关闭将放弃草稿。'):feedback;
		if(status.textContent!==notice)status.textContent=notice;
	}
	function start(e,action) {
		if (!canEdit(e) || read.disabled) return;
		const write=action==='save';
		if (write && (!data || !Object.keys(edits).length || save.disabled ||
				fields.some(({key,input,row})=>!row.hidden && input.value!==raw(key)))) return;
		const ticket=++serial;
		pending={action,ticket};
		if (write) for (const {key} of fields) {
			if (key!=='compactLimit' || data.supportsCompactLimit) pending[key]=raw(key)?Number(raw(key)):null;
		}
		paint(write?tr('正在保存并核验…'):tr('正在读取 Codex 配置…'));
		timer=setTimeout(()=>deliver(ticket,null),24000);
		notifyRunner();
	}
	function deliver(t,result) {
		if (!pending || pending.ticket!==t) return false;
		clearTimeout(timer);
		const write=pending.action==='save',removed=write && Object.values(edits).includes('');
		pending=null;
		data=result?.stale?null:result;
		reference=data?.supportsCompactLimit && data.resolvedCompactLimit>0?{epoch,n:data.resolvedCompactLimit}:null;
		// Refresh untouched fields after a conflict, retaining edits.
		if (data) for (const key of Object.keys(edits)) {
			if (write || edits[key]===userValue(key) || key==='compactLimit' && !data.supportsCompactLimit) delete edits[key];
		}
		const note=result?.stale?tr('配置已变更，请重新读取后再编辑。'):
			!data?write?tr('未能确认保存结果，请重新读取。'):tr('无法读取配置，请检查 Codex 和配置文件后重试。'):
			write?(removed?tr('已移除清空项的用户值。'):'')+tr('已保存并核验用户配置。建议重启 Codex 后新建对话。'):'';
		paint(note+(data?.overridden && !data.disabled?tr('其他设置可能覆盖用户值。'):''));
		design?.refreshSearch?.();
		return true;
	}
	const jump=()=>{
		const item=compact.input;
		(item.disabled?read:item).focus();
	};
	const load=e=>start(e,'read');
	tab.addEventListener('click',e=>{if(!data)load(e);});
	read.onclick=load;
	save.onclick=e=>start(e,'save');
	discard.onclick=e=>{
		if (!canEdit(e)) return;
		edits={};
		paint(data?'':message);
		read.focus();
	};
	function reset(keepDraft=false) {
		box.hidden=true;
		if (pending) deliver(pending.ticket,null);
		if (!keepDraft) {
			data=null;edits={};
			paint('');
		}
		remind();
	}
	reset();
	return {topics,reset,jump,reference:()=>reference?.epoch===epoch?reference.n:null,canJump:()=>!data || data.supportsCompactLimit,
		searchable:row=>!data || !row.hidden,
		searchTarget:row=>row.querySelector('input')?.disabled?read:null,section(){
			if (category==='chats') {box.hidden=false;paint();}
			else if (!box.hidden) reset(true);
		},
		invalidate(){reference=data=null;paint('');},
		refresh(){if (!box.hidden && reported()!==lastReport)paint();},
		request:()=>pending,active:t=>pending?.ticket===t && visible(),deliver};
}
// A desktop notification identifies a turn, never an individual response.
// It comes through the shared page and is informational only. No page event
// can choose a file, start a scan, change preferences or authorize access.
// Local calendar buckets contain both occurrences of a repeated wall time.
// Clip to the exact scan boundaries before testing the bounded request batch.
function peakIntervals(key,report,grain=report.grain) {
	const day=key.slice(0,10),start=new Date(day+'T00:00'),end=new Date(start);
	end.setDate(end.getDate()+1);
	const spans=[];
	function add(a,b) {
		a=Math.max(a,report.start);b=Math.min(b,report.end);
		if(a<b)spans.push({start:a,end:b});
	}
	if(key===day)add(+start,+end);
	else {
		const width=grain==='quarter'?15:60, minute=Number(key.slice(11,13))*60+Number(key.slice(14));
		for(let t=+start;t<end;t+=60000) {
			const d=new Date(t);
			if(d.getHours()*60+d.getMinutes()===minute)add(t,t+width*60000);
		}
	}
	return spans;
}
function peakRows(data,{windows,model,effort,role,expected,scope}) {
	const batch=data.rows.slice(0,200), oldest=Math.min(...batch.map(r=>Date.parse(r.at)));
	const rows=batch.filter(r=>windows.some(w=>Date.parse(r.at)>=w.start && Date.parse(r.at)<w.end) &&
		(!model || (r.model||'?')===model) && (!effort || (r.usageEffort||'?')===effort) &&
		(!(scope==='thread'||role) || !!r.agent===(role==='agent')));
	const truncated=data.total>batch.length,
		uncovered=!!(data.limited || data.skipped || truncated && windows.some(w=>w.start<=oldest));
	return {rows,batch:batch.length,oldest,truncated,uncovered,partial:uncovered||expected!=null&&rows.length!==expected};
}
// Own the permission checks, live binding and pending reads even while the
// presentation is loading. The table only sees the latest bounded snapshot.
function createRequestHistory() {
	const holder=element(panel,'section','dg-request-panel'), feature='request-history',
		enabled=()=>alive && active() && !options.blocked && prefs.localStats && prefs.usage,
		current=()=>kind==='composer' && !!id && host.isConnected;
	const panelVisible=()=>enabled() && !document.hidden && panel.dataset.hub==='requests' &&
		!panel.hidden && holder.checkVisibility() && !design?.privacy?.request();
	const permitted=s=>s==='thread'?current():s==='device' && policy.history;
	let serial=0,viewId,criteria,captured,pending,report,scope,peak,events=[],observed=-1,binding=-1,failed=false;
	function allowed(){
		return binding===epoch && panelVisible() && permitted(scope) && !api.closing() && !hostModal();
	}
	// Revalidate the visible statistics. Never copy the report object,
	// evidence, notification text or opaque positions from the controller.
	function recordText(r){
		const count=n=>Number.isSafeInteger(n)&&n>=0;
		if(typeof r.at!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(r.at) ||
				!Number.isFinite(Date.parse(r.at)) || ![r.input,r.output,r.total].every(count) ||
				r.input+r.output!==r.total)return;
		const data={at:r.at};
		for(const key of ['model','configured','server','effort'])if(model(r[key]))data[key]=r[key];
		if(r.agent===true)data.agent=true;
		data.input=r.input;
		if(count(r.cached)&&r.cached<=r.input)data.cached=r.cached;
		data.output=r.output;
		if(count(r.reasoning)&&r.reasoning<=r.output)data.reasoning=r.reasoning;
		data.total=r.total;
		if(priceText(r.usd,report.pricing)!=='—')data.usd=r.usd;
		return JSON.stringify(data,null,2);
	}
	async function copyRecord(r,b){
		reconcile();
		const source=report,revision=serial,detail=b.closest('.rq-detail');
		const valid=()=>allowed() && !pending && source===report && serial===revision &&
			source?.rows.includes(r) && detail && holder.contains(detail) && detail.contains(b) &&
			b.checkVisibility(fullyVisible) &&
			detail.previousElementSibling?.getAttribute('aria-expanded')==='true';
		if(b.disabled || !valid())return;
		const text=recordText(r);
		if(!text)return;
		const feedback=detail.querySelector('.rq-copy-status');
		feedback.textContent='';
		detail.querySelector('.rq-manual')?.remove();
		b.disabled=true;
		try {
			await navigator.clipboard.writeText(text);
			if(valid())feedback.textContent=tr('已复制');
		}catch{
			if(!valid())return;
			feedback.textContent=tr('请按 Ctrl+C 复制');
			const field=element(detail,'textarea','rq-manual');
			field.readOnly=true;
			field.ariaLabel=tr('请按 Ctrl+C 复制');
			field.value=text;
			field.focus();field.select();
		}finally{
			if(holder.contains(b) && !pending)b.disabled=false;
		}
	}
	holder.hidden=true;
	let table;
	function setCurrency(key,button) {
		reconcile();
		if(!allowed() || !report || pending || button.disabled || !visible(button) || !holder.contains(button) ||
				prefs.currency===key || options.blocked || !options.choices.currency?.includes(key)) return;
		prefs.currency=key;
		changed();
		if(allowed())paint();
	}
	function paint() {
		table=useFeature(feature,holder,{parent:holder,refresh:load,copy:copyRecord,allowed,setCurrency,
			activeElement:()=>root.activeElement,tr,uiLocale,div,btn,element,span,strong,navigateButtons,
			infoDisclosure,priceText,short,fmt,exactRange,roleName},
			()=>binding===epoch && panelVisible() && !api.closing() && (permitted(scope) || !pending&&!report),paint);
		if(!table)return;
		try {
			table.render({scope,peak,enabled:enabled(),canThread:current(),canDevice:!!policy.history,busy:!!pending,
				report,failed,currency:prefs.currency,includeAgents:prefs.includeAgents,
				blocked:!!options.blocked,showCurrency:!!options.choices.currency});
		} catch {
			table=null;
			holder.replaceChildren();
			failFeature(feature);
		}
	}
	function load(next,query) {
		reconcile();
		if (!panelVisible() || !permitted(next) || pending && scope===next && !query || binding!==epoch || api.closing() || hostModal()) return;
		if (scope!==next) {report=peak=criteria=null;viewId=0;}
		if(peak?.blocked)return;
		failed=false;
		holder.querySelector('.rq-manual')?.remove();
		const feedback=holder.querySelector('.rq-copy-status');
		if(feedback)feedback.textContent='';
		scope=next;
		// Match using opaque positions. No log identifiers go to the page.
		const refresh=!query && !!criteria;
		if(query && pending?.refresh)return;
		if(!viewId)viewId=serial+1;
		if(!query)captured=next==='thread'?events.slice():[];
		const initial={mode:next==='thread'?'turn':'chat',size:12,page:0,sort:'total',desc:true,period:'all'};
		if(peak)Object.assign(initial,{period:'peak',windows:peak.windows,usage:true,
			model:peak.model,effort:peak.effort,role:peak.role,...peak.groups});
		criteria=query||(criteria?{...criteria,chat:0,turn:0,page:0}:initial);
		pending={epoch,ticket:++serial,scope,routes:captured,query:criteria,refresh};
		paint();
		notifyRunner();
	}
	function request() {
		if (featureFailed(feature) || !pending || pending.epoch!==epoch || !panelVisible() || !permitted(scope)) return;
		return {ticket:pending.ticket,scope,turns:pending.routes.map(r=>r.turn),query:pending.query,refresh:pending.refresh};
	}
	function deliver(ticket,data) {
		if (request()?.ticket!==ticket || !pending) return false;
		const routes=pending.routes.map(({at,from,to})=>({at,from,to}));
		pending=null;
		failed=!!(data?.error && report && !report.error);
		if(failed)criteria=report.criteria;
		if(!failed) {
			if(data.analysis) {
				report={...data,criteria,routes:peak?[]:routes,rows:data.rows.map(r=>({...r,
					effort:criteria.usage && data.analysis.mode==='row'?r.usageEffort:r.effort,route:routes[r.routeIndex]}))};
			} else {
				const slice=peak && !data.error?peakRows(data,peak):null;
				report={...data,...slice,routes:peak?[]:routes,
					rows:(slice?.rows||data.rows.slice(0,200)).map(r=>({...r,effort:slice?r.usageEffort:r.effort,route:routes[r.routeIndex]}))};
			}
		}
		paint();
		return true;
	}
	function reset() {
		holder.hidden=true;
		viewId=criteria=captured=null;
		scope=report=pending=peak=null;
		binding=-1;failed=false;
		table=null;
		releaseFeature(feature);
		holder.replaceChildren();
	}
	function open(slice) {
		holder.hidden=false;
		binding=epoch;
		peak=slice;
		scope=peak?.scope||(current() || !policy.history?'thread':'device');
		paint();
		load(scope);
	}
	const model=s=>typeof s==='string' && /^[a-z][a-z0-9._-]{0,47}$/i.test(s) &&
		!/(?:^|[_.-])(?:acct|account|org|user|session|sk|key|token)(?:[_.-]|$)|[a-f0-9]{16}|[0-9]{8}|^[a-f0-9]{8}-[a-f0-9]{4}-/i.test(s);
	function notice(event) {
		if (event.source!==window || event.origin!==location.origin || !enabled() ||
				observed!==epoch || !current() || design?.privacy?.request()) return;
		try {
			// The desktop dispatches a MessageEvent, not a trusted user gesture.
			const m=event.data;
			if (m?.type!=='mcp-notification' || m.method!=='model/rerouted' || m.hostId!=='local') return;
			const {threadId,turnId:turn,fromModel:from,toModel:to}=m.params||{};
			if (threadId!==id || typeof turn!=='string' || !/^[\w.:-]{1,100}$/.test(turn) ||
					!model(from) || !model(to) || from===to ||
					events.some(e=>e.turn===turn && e.from===from && e.to===to)) return;
			events.unshift({turn,from,to,at:new Date().toISOString()});
			events.length=Math.min(events.length,12);
		} catch { /* Ignore inaccessible data from other worlds. */ }
	}
	function bind() {
		// A blank Home page without history can still explain the disabled scopes.
		// No pending read, drill or report may survive a loss of access.
		if(scope && (binding!==epoch || !enabled() || !permitted(scope) && (pending || report || peak)))reset();
		const next=enabled() && current()?epoch:-1;
		if (next===observed) return;
		events=[];
		observed=next;
		window.removeEventListener('message',notice);
		if (next>=0) window.addEventListener('message',notice);
	}
	function dispose() {
		window.removeEventListener('message',notice);
		events=[];
		reset();
	}
	return {bind,request,deliver,open,reset,dispose,view:()=>allowed()?viewId:0,dismiss:e=>table?.dismiss(e),resize:()=>table?.resize()};
}
function createPanelUI() {
	const icons={
		sliders:'M4 6h7m4 0h5M4 12h2m4 0h10M4 18h10m4 0h2M12 3v6M7 9v6m8 0v6',
		common:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
		chats:'M4 18V6q0-2 2-2h12q2 0 2 2v9q0 2-2 2h-8l-6 4ZM8 9h8m-8 4h5',
		privacy:'M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8.5 11.5l2.5 2.6 4.5-5',
		updates:'M20 9a8 8 0 1 0 0 6M20 4v5h-5M12 16V8m-3 3 3-3 3 3',
		gear:'M9.6 3 10 2h4l.7 2.4 2 .9 2.3-1 2.4 3.6-1.7 2.1v3.8l1.7 2.3-2.4 3.5-2.3-.9-2 .9L14 22h-4l-.7-2.4-2-.9-2.3.9-2.4-3.5 1.7-2.3V10L2.6 7.9 5 4.3l2.3 1 2-.9zM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
		config:'m8 6-6 6 6 6m8-12 6 6-6 6m-3-14-2 16',
		display:'M3 4h18v13H3zM12 17v3M8 20h8',
		alerts:'M5 16l1-3V9a6 6 0 0 1 12 0v4l2 3H5M10 20a3 3 0 0 0 4 0',
		thinking:'M10 4q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9ZM19 2v6m-3-3h6',
		back:'M20 12H4m7-7-7 7 7 7', close:'M6 6l12 12M6 18 18 6',
		refresh:'M20 11a8 8 0 1 0-2 6M20 4v7h-7',
		remove:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
		find:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
		check:'M4 12l5 5L20 6',
		copy:'M9 9h10v10H9zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
		stats:'M5 20v-7m7 7V5m7 15v-11',
		compact:'M3 3l7 7M4 10h6V4m11 17-7-7m6 0h-6v6',
		context:'M20.3 8.4A9 9 0 1 1 12 3v9h9M16 2.8a10.5 10.5 0 0 1 5.3 5.1',
		speed:'M3 18a10 10 0 1 1 18 0M12 14l5-6M10.5 15a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0'
	};
	function icon(parent,key,append=false) {
		const svg=svgElement(parent,'svg',{viewBox:'0 0 24 24','aria-hidden':true,class:'pt-icon'});
		svgElement(svg,'path',{d:icons[key]||icons.sliders});
		if(!append)parent.prepend(svg);
		return svg;
	}
	function brand(bar,title) {
		const b=div(bar,'pt-brand');
		icon(span(b,'pt-logo'),'sliders');
		strong(b,null,title);
		bar.prepend(b);
		return b;
	}
	navigateButtons(nav,tr('快捷入口'));
	navigateButtons(categories,tr('设置分类'));

	heading.classList.add('pt-head');
	settingsHeader.classList.add('pt-head');
	const statsBack=btn(heading,'pt-back-btn',tr('返回'));
	icon(statsBack,'back');
	let lastCompact='overview';
	statsBack.onclick=()=>{
		view=lastCompact;
		draw();
	};
	const headBrand=brand(heading,tr('会话统计与导出'));
	heading.prepend(statsBack);
	const meta=span(heading,'pt-meta');
	heading.insertBefore(meta,configure);
	const copyBtn=btn(heading,'pt-copy-btn',tr('复制摘要'));
	heading.insertBefore(copyBtn,configure);
	copyBtn.title=tr('复制脱敏 Markdown 会话摘要');
	copyBtn.ariaLabel=tr('复制会话摘要');
	const briefResult=span(heading,'pt-brief-result');
	briefResult.role='status';
	icon(copyBtn,'copy');
	icon(configure,'gear');
	const close=btn(heading,'pt-close');
	close.ariaLabel=tr('关闭面板');
	close.title=tr('关闭面板 (Esc)');
	icon(close,'close');
	close.onclick=e=>{
		if (!e.isTrusted && shortcutOrigin) return;
		closePanel(editorFocused()?null:target);
		hideHover();
	};
	const top=div(content,'pt-top');
	content.prepend(top);
	top.append(heading);

	const popFoot=div(content,'pt-pop-foot'), quotaDetail=btn(popFoot,'pt-quota-detail',tr('查看额度详情'));
	quotaDetail.onclick=e=>{
		if(e.isTrusted && quotaDetail.checkVisibility() && active() && prefs.quota && view==='quota')center.open('quota');
	};
	popFoot.append(nav);

	const ctxPop=div(content,'pt-ctx-pop');
	top.after(ctxPop);
	const context=createContextUI(ctxPop,icon), ctxHead=context.head || ctxPop.querySelector('.pt-pop-head');
	ctxHead.classList.add('dg-pop-top');
	icon(ctxHead,'context');
	const foot=div(ctxPop,'pt-ctx-foot'), history=btn(foot,'pt-ctx-history');
	foot.append(context.quiet);
	const speedHead=div(content,'dg-pop-top');
	speedDetails.before(speedHead);
	icon(speedHead,'speed');
	const returnCtx=btn(speedHead,'dg-ctx-back');
	returnCtx.title=tr('返回上下文');
	returnCtx.ariaLabel=returnCtx.title;
	icon(returnCtx,'back');
	returnCtx.onclick=e=>{
		if(!e.isTrusted || view!=='speed' || !speedButton.hidden || overviewTab.hidden ||
			!currentPanelAction(returnCtx))return;
		target=entry;view='overview';draw();panel.focus(noScroll);
	};
	strong(speedHead,'pt-pop-title',tr('输出速度'));
	span(speedHead,'dg-pop-speed-mode');
	const speedModel=span(speedHead,'pt-pop-sub dg-pop-speed-model'), failed=div(content,'dg-speed-failure');
	speedHead.after(failed);
	span(failed,null,tr('仅在本窗口生效，保存失败')).role='status';
	const retry=btn(failed,null,tr('重试'));
	retry.onclick=e=>{if(e.isTrusted && view==='speed' && currentPanelAction(retry))retryPreferences(e);};
	function speedSaveState(failedSave){
		failed.hidden=!failedSave || speedHead.hidden;
	}
	const speedFoot=div(content,'pt-speed-foot');
	speedDetails.after(speedFoot);
	const speedHistory=btn(speedFoot,'pt-speed-details-link',tr('速度详情 ›')), speedGear=btn(speedHead,'pt-speed-settings'),
		gear=btn(ctxHead,'pt-ctx-settings');
	for(const b of [gear,speedGear]){
		icon(b,'sliders');
		b.title=tr('DexGraft 设置');
		b.ariaLabel=b.title;
		b.onclick=e=>{
			if(!e.isTrusted || !alive || document.hidden || hostModal() || api.closing() || editing || panel.hidden ||
				!center || center.opened() || !visible(b) || !b.checkVisibility({opacityProperty:true}))return;
			center.open('settings',false,b);
			showCategory('display',b===gear?'ringSize':'speedMode');
		};
	}
	const isLog=()=>context.tab?.()==='log';
	const hasDetails=()=>!!center && active() && !!id && context.tab?.()!=='agents' && (prefs.localStats || prefs.modelCache || isLog() && prefs.compaction);
	history.onclick=speedHistory.onclick=e=>{
		const b=e.currentTarget,speed=b===speedHistory;
		if(!e.isTrusted || !center || center.opened() || !currentPanelAction(b) ||
				(speed?view!=='speed'||!prefs.speed:view!=='overview'||!hasDetails()))return;
		const log=!speed && isLog() && prefs.compaction;
		center.open('stats',false,b,speed||log?'motion':'');
		if(speed||log)center.focusMotion(log);
	};

	settingsHeader.querySelector('strong').remove();
	brand(settingsHeader,tr('DexGraft 设置'));
	settingsHeader.insertBefore(preferenceStatus,retrySave);
	const layout=div(settings,'pt-preferences'), rail=div(layout,'pt-rail'), search=element(rail,'label','pt-search');
	icon(search,'find');
	const field=element(search,'input'), searchText=()=>field.value.trim().toLowerCase();
	field.type='search'; field.placeholder=tr('搜索设置 (/)'); field.autocomplete='off';
	field.spellcheck=false; field.maxLength=64; field.ariaLabel=tr('搜索设置');
	const clearBtn=btn(search,'pt-search-clear','×');
	clearBtn.ariaLabel=tr('清除搜索'); clearBtn.hidden=true;
	clearBtn.onclick=e=>{ e.preventDefault(); field.value=''; filter(); field.focus(); };
	const modified=btn(rail,'dg-modified',tr('只看已修改'));
	modified.ariaPressed='false';
	const only=()=>modified.ariaPressed==='true';
	modified.onclick=e=>{
		if(!e.isTrusted || modified.disabled || !modified.checkVisibility() || document.hidden)return;
		modified.ariaPressed=!only();
		filter();
	};
	rail.append(categories);
	const body=div(layout,'pt-options'), optionsHead=div(body,'pt-options-head'), moduleTitle=strong(optionsHead,'pt-module-title'),
		secReset=btn(optionsHead,'pt-sec-reset',tr('恢复本组'));
	secReset.hidden=true; icon(secReset,'refresh');
	const undo=btn(optionsHead,'dg-undo-reset',tr('撤销恢复'));
	undo.hidden=true;
	const diff=div(body,'dg-changes');
	diff.tabIndex=-1;
	diff.hidden=true;
	let restoreGroup,confirmKeys;
	const pairs=[...Object.entries(amountUnits),['sidebar','sidebarModel']], paired=k=>pairs.find(pair=>pair.includes(k))||[k],
		modifiedKeys=(keys,defs)=>keys.filter(k=>prefs[k]!==defs[k]);
	function resetKeys(group=category){
		const query=searchText(),fields=modules[group][1],defs=defaultsForReset(),
			extra=group==='common'?['sidebarModel']:group==='display' && only()?['style','overviewPeriod']:[],
			all=fields.concat(extra).filter(k=>Object.hasOwn(defs,k));
		// Card headings and hint copy aid navigation, but never authorize a reset.
		const direct=all.filter(k=>!query || (only() || controls.get(k)?.parentElement.checkVisibility()) &&
			(resetTerms.get(k)??preferenceLabel(k).toLowerCase()).includes(query));
		const changes=modifiedKeys(direct,defs), selected=new Set(changes.flatMap(paired));
		return all.filter(k=>selected.has(k) && (!only() || !paired(k).includes('sidebar') || prefs[k]!==defs[k]));
	}
	const canAct=e=>e.isTrusted && alive && !options.blocked && editing &&
		!document.hidden && !hostModal() && e.currentTarget.checkVisibility(fullyVisible);
	const cancelReset=btn(optionsHead,'dg-cancel-reset',tr('取消'));
	cancelReset.hidden=true;
	function forgetReset(){
		restoreGroup=null;undo.hidden=true;
	}
	function resetSelection(e,key){
		if(!canAct(e) || category==='config')return;
		const defs=defaultsForReset(),scope=resetKeys().filter(k=>!key || paired(key).includes(k)), keys=modifiedKeys(scope,defs);
		if(!keys.length)return;
		if(!only() && keys.some(k=>k==='thinkingCustom'||amountUnits[k]) && confirmKeys!==keys.join()){
			confirmKeys=keys.join();
			updateSectionReset();
			diff.focus(noScroll);
			diff.scrollIntoView({block:'nearest'});
			return;
		}
		const previous=Object.fromEntries(keys.map(k=>[k,prefs[k]]));
		// Invalid drafts can exist even when both persisted values are already defaults.
		for(const k of !key && !only() && !searchText()?modules[category][1]:scope)amountDrafts.delete(k);
		for(const k of keys)prefs[k]=defs[k];
		if(keys.includes('thinkingCustom'))syncWords?.(true);
		changed();
		restoreGroup={previous,category};
		undo.hidden=false;
		undo.focus(noScroll);
	}
	secReset.onclick=e=>resetSelection(e);
	cancelReset.onclick=e=>{
		if(!canAct(e))return;
		confirmKeys=null;
		updateSectionReset();
		secReset.focus();
	};
	undo.onclick=e=>{
		if(!canAct(e) || !restoreGroup)return;
		const {previous}=restoreGroup;
		for(const k of Object.keys(previous).flatMap(paired))amountDrafts.delete(k);
		Object.assign(prefs,previous);
		if(Object.hasOwn(previous,'thinkingCustom'))syncWords?.(true);
		changed();
		queueMicrotask(()=> (secReset.checkVisibility()?secReset:field).focus(noScroll));
	};
	body.append(categoryHelp);
	const permission=div(body,'pt-permission-group');
	permission.id='pt-access-note';
	span(permission,null,tr('侧栏、额度历史和子智能体需要跨会话读取权限。'));
	const grant=btn(permission,'pt-agent-permission',tr('前往隐私设置 ›'));
	grant.onclick=e=>{
		if(!e.isTrusted || document.hidden || !grant.checkVisibility())return;
		field.value='';category='privacy';filter();
		body.querySelector('.dg-p-history')?.focus();
	};
	const copyPrefs=btn(transfer,'pt-copy-settings',tr('复制偏好'));
	exportButton.before(copyPrefs);
	copyPrefs.disabled=!!options.blocked;
	copyPrefs.onclick=async e=>{
		const current=()=>transferAllowed(copyPrefs);
		if(!e.isTrusted || copyPrefs.disabled || !current())return;
		const text=sharePreferences(),start=epoch,initial=jsonBox.value;
		discardImport();
		copyPrefs.disabled=true;
		try{
			await navigator.clipboard.writeText(text);
			if(current() && epoch===start && jsonBox.value===initial)preview.textContent=tr('已复制');
		}catch{
			if(current() && epoch===start && jsonBox.value===initial)manualCopy(text);
		}finally{copyPrefs.disabled=!!options.blocked;}
	};
	const hints=typeof settingHints==='function'?settingHints():null, demo=div(body,'dg-demo'),speedDemo=div(body,'dg-demo');
	function previewDisplay(){
		if(category!=='display' && category!=='alerts')return;
		demo.replaceChildren();
		if(category==='display'){
			cards.get('ringSize').rows.before(demo);
			cards.get('speedMode').rows.before(speedDemo);
			speedDemo.replaceChildren();
			const line=div(demo,'dg-example');
			span(line,null,tr('输入框预览'));
			if(prefs.enabled && prefs.context){
				const ring=element(line,'i');
				ring.style.width=ring.style.height=prefs.ringSize+'px';
				const key=['warn','critical'].find(k=>controls.get(k)===root.activeElement), sample=key?Number(prefs[key]):64.2;
				ring.style.setProperty('--fill',sample+'%');
				ring.style.color=ringTone(sample);
				if(prefs.indicatorTone==='muted' && Number(prefs.warn)>sample)ring.style.filter='grayscale(1)';
				strong(line,null,sample+'%');
			}else span(line,null,tr('已关闭'));
			if(prefs.enabled && prefs.speed){
				const line=div(speedDemo,'dg-example');
				span(line,null,tr('效果预览'));
				icon(line,'speed');
				strong(line,null,'46.8 tok/s');
				span(line,null,preferenceValue('speedMode',prefs.speedMode));
			}else span(speedDemo,null,tr('已关闭'));
		}else controls.get('compactAt')?.closest('.dg-pair')?.after(demo);
		if(prefs.context || prefs.compaction){
			const levels=div(demo,'dg-levels');
			if(category==='display' && prefs.context)for(const [name,label] of [['warn',tr('预警颜色起点')],['critical',tr('高占用颜色起点')]]){
				const item=span(levels,null,label+' '+prefs[name]+'%');
				item.style.borderColor=ringTone(Number(prefs[name]));
			}
			if(category==='alerts'){
				span(levels,prefs.compactAlert?'dg-alert':'',tr('上下文占用提醒')+' '+(prefs.compactAlert?prefs.compactAt+'%':tr('已关闭')));
				if(limits?.canJump()){
					const jump=btn(demo,'dg-compact-link',tr('设置自动压缩 ›'));
					jump.onclick=e=>{
						if(!e.isTrusted || !jump.checkVisibility() || document.hidden || options.blocked)return;
						showCategory('chats');
						limits.jump();
					};
				}
			}
		}
	}
	const cards=new Map();
	let advanced;
	for (const [title,names,fold] of Object.values(optionGroups).flat()) {
		const group=element(body,fold?'details':'section',fold?'pt-option-group pt-advanced':'pt-option-group');
		if (fold) advanced=group;
		element(group,fold?'summary':'h3','pt-option-group-title',title);
		const hidden=names.filter(name=>hints?.folded.has(name) && controls.has(name));
		if (!fold && hidden.length && typeof infoDisclosure==='function') {
			const lines=hidden.map(name=>{
				const control=controls.get(name), help=root.getElementById('pt-help-'+name);
				help.hidden=true;
				return control.getAttribute('aria-label')+' · '+help.textContent;
			});
			infoDisclosure(group,group,tr`${title}说明`,lines.join('\n'),{title:''});
		}
		const rows=div(group,'pt-option-list');
		for (const name of names) cards.set(name,{rows,title});
	}
	const itemText=new Map(),optionNames=new Map(),resetTerms=new Map(),
		playful=canThink?thinkingPreview(cards.get('playfulThinking').rows.parentElement):null;
	for (const name of Object.values(modules).flatMap(group=>group[1])) {
		const input=controls.get(name);
		if (!input) continue;
		const rowEl=input.parentElement, custom=name==='thinkingMode'||name==='thinkingCustom', card=cards.get(name);
		(custom?playful.details:card.rows).append(rowEl);
		const aliases=({accentTheme:'主题 theme',quotaHistory:'额度历史 quota history',speed:'速率',
			includeAgents:'子代理',turnDoneSound:'声音 sound',turnDoneAlert:'通知 notification'})[name]||'';
		const first=rowEl.previousElementSibling;
		if(first && ['compactAt','lowAt',...Object.values(amountUnits)].includes(name))
			div(card.rows,'dg-pair').append(first,rowEl);
		const extraTerms=name==='hotkeys'?'Alt+Shift+G Alt+Shift+Q Alt+Shift+C Alt+Shift+S':
			name==='speedMode'?tr('本轮动态均速 同模型历史 上轮均速'):
			name==='currency'?tr('人民币 美元 币种 货币 CNY USD RMB 价格 API 费用 成本 估价'):
			name==='priceUpdates'?tr('联网更新 公开价格 汇率 API 费用 离线'):
			name==='playfulThinking'?tr('正在思考 趣味状态 词库 Thinking'):
			name==='position'?tr('高级 备用入口位置'):name==='palette'?tr('圆环 颜色 配色'):
			name==='ringSize'?tr('圆环 大小 直径'):name==='warn'||name==='critical'?tr('圆环 颜色 阈值'):'';
		const names=Array.from(input.options||[],opt=>opt.textContent.toLowerCase()),
			label=rowEl.firstElementChild.firstChild?.textContent.toLowerCase();
		optionNames.set(name,[label,...names]);
		resetTerms.set(name,[label,...names,aliases,extraTerms,thinkingFields.includes(name)?tr('趣味思考'):''].join(' ').toLowerCase());
		itemText.set(name,[rowEl.firstElementChild?.textContent,rowEl.querySelector('.pt-control-help')?.textContent,
			card.title,aliases,extraTerms,hints?.terms[name],...names].join(' ').toLowerCase());
	}
	body.append(transfer,safety);
	const privacy=modules.privacy?createPrivacyUI(body,applyItemFilter,optionsHead):null,
		limits=modules.chats?createChatLimits(body):null,
		requests=options.requestHistory && typeof createRequestHistory==='function' &&
			typeof useFeature==='function'?createRequestHistory():null;
	const updates=modules.updates?createReleaseUI(body,()=>{
		field.value='';category='config';filter();
		diagnostics.open=true;
		const technical=diagnostics.querySelector('.pt-release-technical');
		if(technical)technical.open=true;
		diagnostics.firstElementChild.focus();
	}):null;
	const empty=div(layout,'pt-no-results',tr('未找到设置'));
	empty.role='status';
	const index=new Map();
	for (const key of Object.keys(modules)) {
		const button=categoryTab(key);
		if (!button) continue;
		categories.append(button);
		icon(button,key);
		const [name,fields]=modules[key], source=key==='privacy'?privacy:key==='updates'?updates:key==='chats'?limits:null,
			topics=source?.topics;
		const items=topics?[...topics].map(([row,terms])=>[row,terms.join(' ').toLowerCase(),[terms[0].toLowerCase()]]):
			key==='config'?[copyPrefs,exportButton,importToggle,reset,diagnostics.firstElementChild,refresh,remove,safeButton]
				.map((el,i)=>{
					const labels=[el.textContent.toLowerCase(),...['复制设置','导出 导出偏好 备份 备份与迁移 export backup','迁移 migrate','恢复默认 reset',
						'诊断与修复 修复 repair','reload','移除组件 remove','恢复与停用'][i].split(' ')];
					return [el,labels.join(' '),labels];
				}):
			fields.filter(k=>controls.has(k)).map(k=>[controls.get(k).parentElement,itemText.get(k),optionNames.get(k),k]);
		if(key==='display' && privacy && policy.reviewed)items.unshift(privacy.languageItem);
		const badge=span(button,'pt-match-count');
		badge.title=tr('匹配的设置');
		badge.hidden=true;
		const terms=[name,
			key==='config'?tr('配置 导出 导入 JSON 恢复 默认 安全模式 诊断 热重载 移除组件'):
			key==='privacy'?tr('隐私 数据 权限 缓存 期限 联网 跨会话 上下文构成 语言 privacy English language'):
			key==='updates'?tr('版本 检查更新 自动下载 自动安装 回滚 渠道 稳定版 测试版 stable beta release'):''].join(' ').toLowerCase();
		index.set(button,{terms,items,badge,topics,source});
	}
	function matches(entry,query) {
		const hits=[];
		for(const [row,text,labels,key] of entry.items){
			if(!text.includes(query) || entry.source?.searchable?.(row)===false)continue;
			const primary=key==='budgetEnabled' && ['预算','budget'].includes(query);
			const score=primary || labels.includes(query)?1:labels[0]?.startsWith(query)?2:
				labels[0]?.includes(query)?3:4;
			hits.push({row,key,score});
		}
		return hits.sort((a,b)=>a.score-b.score);
	}
	function applyItemFilter() {
		const query=searchText();
		const mark=(el,hit)=>{if(hit)el.dataset.match='true';else delete el.dataset.match;};
		clearBtn.hidden=!query;
		// Never hide consent actions, language or update confirmations behind a search.
		for(const {topics,items,source} of index.values()) if(topics) {
			const hitFor=(el,s)=>query && source.searchable?.(el)!==false && s.includes(query);
			const matches=items.some(([el,s])=>el.matches('label') && hitFor(el,s));
			for(const [el,s] of items) {
				const hit=hitFor(el,s);
				if(el.matches('label') && topics!==limits?.topics) el.hidden=!!matches && !hit && !el.hasAttribute('data-unsaved');
				mark(el,hit);
			}
		}
		for(const [row,text] of index.get(categoryTab('config')).items)mark(row,query && text.includes(query));
		const [title,fields]=modules[category],titleHit=!query || title.toLowerCase().includes(query),
			hits=fields.filter(k=>itemText.get(k)?.includes(query));
		const parents=new Set(hits.flatMap(k=>[ownerOf(k),needsSetting[k],
			...({sidebarContext:['sidebar','context'],agentLive:['usage','includeAgents'],quotaHistory:['quota','localStats']})[k]||[]]));
		if(!prefs.enabled)parents.add('enabled');
		if(privacy)privacy.languageItem[0].hidden=category!=='display' || !titleHit && !privacy.languageItem[1].includes(query);
		for (const [name,control] of controls) {
			const rowEl=control.parentElement;
			if (!query || titleHit) { delete rowEl.dataset.match; continue; }
			const hit=hits.includes(name);
			if(rowEl.hidden && !(hit && fields.includes(name) && category==='alerts')){
				delete rowEl.dataset.match;continue;
			}
			if(hit && rowEl.hidden)control.disabled=true;
			rowEl.hidden=!hit && !parents.has(name);
			mark(rowEl,hit);
		}
	}
	function updateSectionReset() {
		body.toggleAttribute('data-modified',only());
		const defs=defaultsForReset(), countAll=modifiedKeys(Object.keys(defs),defs).length;
		modified.dataset.count=String(countAll);
		modified.ariaLabel=tr('只看已修改')+' · '+countAll;
		cancelReset.hidden=!confirmKeys;
		diff.hidden=!only() && !confirmKeys;
		diff.replaceChildren();
		if (category==='config' || options.blocked) { secReset.hidden=true; return; }
		const keys=resetKeys(), count=modifiedKeys(keys,defs).length;
		if(!diff.hidden){
			element(diff,'p','hint',confirmKeys?tr('将清空下列自定义值，请核对后确认。'):tr('仅列普通偏好。恢复金额时一并恢复对应币种。'));
			preferenceTable(diff,keys,defs);
			if(only()){
				for(const row of diff.querySelectorAll('tr[data-key]')){
					const k=row.dataset.key;
					if(controls.has(k)){
						const locate=btn(row.cells[2],'dg-find',tr('定位'));
						locate.ariaLabel=locate.textContent+' · '+preferenceLabel(k);
						locate.onclick=e=>{if(canAct(e))showCategory(category,k);};
					}
					if(prefs[k]===defs[k])continue;
					const pair=paired(k).filter(v=>prefs[v]!==defs[v]);
					const one=btn(row.cells[2],'dg-one',pair.length>1?tr('成对恢复'):tr('恢复默认'));
					one.ariaLabel=tr`恢复 ${pair.map(preferenceLabel).join(' + ')}`;
					one.onclick=e=>resetSelection(e,k);
				}
				rank(searchText());
			}
		}
		secReset.hidden=!count;
		secReset.lastChild.textContent=confirmKeys?tr('确认恢复'):field.value.trim()?tr`恢复匹配的 ${count} 项`:tr('恢复本组');
	}
	body.addEventListener('toggle',updateSectionReset,true);
	function rank(query){
		clearBtn.hidden=!query;
		let best,rank=Infinity;
		const defs=defaultsForReset();
		for (const [button,entry] of index) {
			const {terms,badge}=entry,key=button.dataset.module,
				title=modules[key][0].toLowerCase(),hits=only()?resetKeys(key):query?matches(entry,query):[];
			button.hidden=!hits.length && (only()?!(key===category && restoreGroup?.category===key):!terms.includes(query));
			badge.hidden=button.hidden || (only()?!hits.length:!query);
			badge.textContent=badge.hidden?'':String(only()?hits.filter(k=>prefs[k]!==defs[k]).length:hits.length||1);
			if (!button.hidden) {
				const score=title===query || !query && key===category?0:hits[0]?.score??(title.includes(query)?3:5);
				if (score<rank) { best=key; rank=score; }
			}
		}
		empty.textContent=only()?tr('没有匹配的已修改偏好'):tr('未找到设置');
		body.hidden=!best; empty.hidden=!!best;
		return best;
	}
	function refreshSearch(){
		const query=searchText();
		if(query && editing){rank(query);applyItemFilter();}
	}
	const filter=()=>{
		const query=searchText();
		confirmKeys=null;
		const best=rank(query);
		if (best && category!==best) { category=best; discardImport(); }
		if (best) syncControls();
		if (best==='display' && query && ['position','scope'].some(k=>itemText.get(k)?.includes(query))) advanced.open=true;
		if (best==='thinking' && query && ['thinkingMode','thinkingCustom'].some(k=>itemText.get(k)?.includes(query))) playful.details.open=true;
		panel.scrollTop=0;
		if (kind==='composer' && isOpen(panel)) placePopup(panel);
	};
	function bookmark(){
		const tab=category,phrase=field.value,mode=only(),top=panel.scrollTop, expanded=advanced.open,words=playful?.details.open;
		return ()=>{
			field.value=phrase;
			modified.ariaPressed=mode;
			advanced.open=expanded;
			if(playful)playful.details.open=words;
			category=tab;
			const best=rank(searchText());
			if(categoryTab(tab).hidden && best)category=best;
			syncControls();
			queueMicrotask(()=>{if(editing)panel.scrollTop=top;});
		};
	}
	function showCategory(key,control){
		if (!editing || !modules[key] || panel.hidden || !policy.reviewed) return;
		modified.ariaPressed='false';
		body.removeAttribute('data-modified');
		field.value='';
		category=key;
		filter();
		const owner=ownerOf(control), node=control && controls.get(owner&&!prefs[owner]?owner:control),
			details=node?.closest('details');
		if(details)details.open=true;
		let focus=node?.hidden?node.parentElement.querySelector('[aria-checked=true]'):node;
		if(focus?.disabled){
			focus=node.parentElement;
			focus.tabIndex=-1;
		}
		const chosen=focus?.checkVisibility() && !focus.disabled?focus:categoryTab(key);
		chosen?.focus(noScroll);
		chosen?.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
	}
	function searchTarget(tab) {
		if(!tab)return;
		if(only())return diff;
		const entry=index.get(tab),query=searchText();
		for(const {row,key} of matches(entry,query)){
			const input=controls.get(key), owner=ownerOf(key);
			if(owner && !prefs[owner]){
				const parent=controls.get(owner);
				if(!parent.disabled)return parent;
				parent.parentElement.tabIndex=-1;
				return parent.parentElement;
			}
			const target=entry.source?.searchTarget?.(row) || (input?.hidden?
				[...row.querySelectorAll('[role=radio]')].find(b=>b.textContent.toLowerCase()===query)||
				row.querySelector('[aria-checked=true]'):input) ||
				(row.matches('input,button,summary')?row:row.querySelector('input,select,textarea,button,summary'));
			if(!target?.checkVisibility())continue;
			if(!target.disabled)return target;
			const need=prefs.enabled?needsSetting[key]:'enabled', prerequisite=controls.get(need);
			if(prerequisite && !prerequisite.disabled && modules[category][1].includes(need)){
				prerequisite.parentElement.hidden=false;
				if(prerequisite.checkVisibility())return prerequisite;
			}
			if(row.title && grant.checkVisibility())return grant;
			if(row===target)return tab;
			row.tabIndex=-1;
			return row;
		}
		return tab;
	}
	field.addEventListener('input',e=>{if(!e.isComposing)filter();});
	field.addEventListener('compositionend',filter);
	field.addEventListener('keydown',e=>{
		if (e.isTrusted && !e.altKey && !e.metaKey && !e.ctrlKey && !e.isComposing && field.value.trim()) {
			const tab=categories.querySelector('button[aria-pressed=true]:not([hidden])'),
				target=e.key==='ArrowDown'?tab:e.key==='Enter' && !body.hidden?searchTarget(tab):null;
			if(target){
				e.preventDefault();
				target.focus(noScroll);
				target.scrollIntoView({block:'nearest',inline:'nearest'});
			}
		}
		if (e.key==='Escape' && field.value && !e.isComposing) {
			consume(e);field.value='';filter();return;
		}
		e.stopPropagation();
	});

	let copyTimer=0,copySerial=0;
	function resetBrief() {
		++copySerial;
		clearTimeout(copyTimer);
		delete copyBtn.dataset.copied;
		copyBtn.ariaBusy=null;
		briefResult.textContent='';
	}
	copyBtn.onclick=async e=>{
		const binding=epoch,thread=id,page=view,
			allowed=()=>value && view===page && !editing && currentPanelAction(copyBtn,binding,thread);
		if (!e.isTrusted || copyBtn.hasAttribute('aria-busy') || !allowed()) return;
		resetBrief();
		const ticket=copySerial;
		copyBtn.ariaBusy='true';
		const copied=await copyBrief();
		if (ticket!==copySerial) return;
		copyBtn.ariaBusy=null;
		if (!allowed()) return;
		if (copied) copyBtn.dataset.copied='true';
		briefResult.textContent=copied?tr('已复制'):tr('无法访问剪贴板');
		if (copied) copyTimer=setTimeout(resetBrief,1800);
		scheduleLayout();
	};

	panel.addEventListener('keydown',e=>{
		if (e.altKey || e.metaKey || e.ctrlKey || e.isComposing) return;
		const tag=e.target?.tagName;
		if (tag==='INPUT' || tag==='TEXTAREA' || tag==='SELECT') return;
		if (e.key!=='/' || !e.isTrusted) return;
		const input=editing?field:panel.dataset.hub==='requests'?panel.querySelector('.rq-search'):null;
		if(input?.checkVisibility()) {
			consume(e);
			input.focus();input.select();
		}
	});

	function syncMenuButtons(compact) {
		returnCtx.hidden=!compact || view!=='speed' || !speedButton.hidden || overviewTab.hidden;
		const quotaMenu=compact && view==='quota';
		quotaDetail.hidden=!quotaMenu;
		if (quotaMenu) {
			if (configure.parentElement!==popFoot) popFoot.append(configure);
		} else if (configure.parentElement!==heading) heading.insertBefore(configure,close);
		// Keep narrow speed and standalone comparison accessible.
		let anyVisible=false;
		for (const b of nav.children) {
			if (!compact) { delete b.dataset.menuHide; continue; }
			const show=b===speedTab ? view!=='speed' && speedButton.hidden :
				b.classList.contains('stats-tab') && !quotaMenu && view!=='overview' && !center && !prefs.localStats && prefs.modelCache;
			b.dataset.menuHide=String(!show);
			if (!show || b.hidden) continue;
			if (!b.querySelector('svg')) icon(b,b===speedTab?'speed':'stats');
			anyVisible=true;
		}
		nav.dataset.hasItems=String(anyVisible);
		popFoot.hidden=!quotaMenu && (nav.hidden || !anyVisible);
		top.hidden=compact;
	}

	function jump(parent,title,run){
		const link=btn(parent,'pt-agent-permission',title);
		link.onclick=e=>{
			e.preventDefault();
			if(canAct(e))run();
		};
		return link;
	}
	function privacyLink(parent,key){
		if(!parent || !privacy || parent.querySelector('button'))return;
		jump(parent,tr('前往隐私设置 ›'),()=>{
			showCategory('privacy');
			body.querySelector('.dg-p-'+key)?.focus();
		});
	}
	const groupOf=k=>cards.get(k).rows.parentElement, budgetPeriod=()=>prefs.budgetPeriod==='day'?'today':prefs.budgetPeriod,
		budgetHint=root.getElementById('pt-help-budgetEnabled'),
		turnHint=root.getElementById('pt-help-turnDoneAlert'),turnReason=turnHint?.textContent;
	if(budgetHint)jump(groupOf('currency'),tr('费用预算')+' ›',()=>showCategory('alerts','budgetEnabled'));
	const overview=budgetHint && jump(groupOf('budgetEnabled'),'',()=>{
		if(!active() || !prefs.localStats)return showCategory('common',active()?'localStats':'enabled');
		if(!privacy?.request() && prefs.budgetEnabled && prefs.budgetAmount)
			center.open('home',false,null,budgetPeriod());
	});
	const links=[];
	for(const [k,need] of [['turnDoneAlert','speed'],['speedMode','speed'],['scope','usage']]){
		if(!controls.has(k))continue;
		const link=jump(groupOf(k),tr('打开功能设置')+' · '+preferenceLabel(need)+' ›',()=>showCategory('common',need));
		links.push([link,need]);
	}
	function conditions(){
		for(const [link,need] of links)link.hidden=!active() || prefs[need];
		if(category!=='alerts' || !budgetHint)return;
		const reason=!active()?tr('请先启用统计'):!prefs.localStats?tr('用量概览未启用'):'',
			when=prefs.budgetPeriod==='week'?tr('本周（周一起）'):preferenceValue('overviewPeriod',budgetPeriod());
		budgetHint.textContent=!prefs.budgetEnabled?'':reason?tr`已暂停 · ${reason}`:!prefs.budgetAmount?tr('已暂停 · 待填写预算金额'):
			tr`查看「${when}」概览时检查。近 7 天和近 30 天只作参考。`;
		overview.hidden=!prefs.budgetEnabled || !reason && !(prefs.budgetAmount && center);
		overview.textContent=(reason?tr('打开功能设置'):tr('概览')+' · '+when)+' ›';
		turnHint.textContent=prefs.turnDoneAlert && (!prefs.speed || !active())?tr`已暂停 · ${active()?turnReason:tr('请先启用统计')}`:turnReason;
	}
	let previous='', sectionKey='';
	function section() {
		confirmKeys=null;
		modified.disabled=!!options.blocked || !policy.reviewed;
		playful?.section();
		preferenceReceipt();
		limits?.section();
		updates?.section();privacy?.section();
		const modeHint=body.querySelector('#pt-help-speedMode');
		if (modeHint && category==='display') {
			const needsContent=!policy.content && prefs.speed && prefs.speedMode==='dynamic';
			modeHint.hidden=!needsContent;
			modeHint.textContent=!needsContent?tr('整轮耗时包含思考、工具执行与等待时间。'):
				tr('估算可见输出需开启「分析上下文构成」。');
			if (needsContent)privacyLink(modeHint,'content');
		}
		if(category==='display' && !policy.pricing)privacyLink(body.querySelector('#pt-help-priceUpdates'),'pricing');
		conditions();
		permission.hidden=category!=='common'||policy.history||!modules.privacy;
		for(const key of ['sidebar','quotaHistory','includeAgents','agentLive']){
			const control=controls.get(key);
			if(control)control.ariaDescription=permission.hidden?null:permission.firstChild.textContent;
		}
		// Hide help visually, keeping search and ARIA intact.
		for(const [key,show] of [
			['agentLive',policy.history && (!prefs.includeAgents || !prefs.usage)],
			['quotaHistory',policy.history && (!prefs.quota || !prefs.localStats)],
			['sidebarContext',policy.history && (!prefs.context || !prefs.sidebar)],
			['priceUpdates',!policy.pricing],['currency',!!(prefs.budgetAmount || prefs.subFee)],
			['budgetEnabled',prefs.budgetEnabled],
			['turnDoneAlert',!prefs.speed || !active()]
		]) {
			const help=root.getElementById('pt-help-'+key);
			if(help) help.hidden=!show;
		}
		moduleTitle.textContent=modules[category][0];
		advanced.hidden=category!=='display' || !(controls.has('position') || controls.has('scope'));
		previewDisplay();
		if (sectionKey!==category) panel.scrollTop=0;
		sectionKey=category;
		queueMicrotask(()=>{
			applyItemFilter(); updateSectionReset();
		});
	}
	function resetDesign(keepDraft) {
		speedModel.title=speedModel.textContent='';
		if(!keepDraft)forgetReset();
		confirmKeys=null;
		resetBrief();
		playful?.stop();
		limits?.reset(keepDraft);
		requests?.reset();
		updates?.reset();privacy?.reset(keepDraft);
		diagnostics.open=false;
		context.clear();
		previous=sectionKey='';
		modified.ariaPressed='false';
		body.removeAttribute('data-modified');diff.hidden=true;diff.replaceChildren();
		panel.scrollTop=0; field.value=''; clearBtn.hidden=true; advanced.open=false;
		for (const [b,{badge}] of index) { b.hidden=false;badge.hidden=true;badge.textContent=''; }
		applyItemFilter();
		for (const control of controls.values()) delete control.parentElement.dataset.match;
		body.hidden=false; empty.hidden=true;
	}
	const detectTheme=()=>{
		const dark=hasDarkTheme(host);
		host.toggleAttribute('data-pt-dark',!!dark);
		for (const el of [panel,hover,sideTip,notice]) el?.classList.toggle('dark',!!dark);
	};
	icon(refresh,'refresh'); icon(remove,'remove');
	function render(overview,ctx,model,title) {
		if (panel.hidden) {
			context.clear();
			resetBrief();
			ctxPop.hidden=popFoot.hidden=speedFoot.hidden=speedHead.hidden=failed.hidden=true;
			speedModel.title=speedModel.textContent='';
			meta.textContent='';
			meta.removeAttribute('title');
			return;
		}
		if (editing) limits?.refresh();
		const key=editing?'settings':view, compact=!editing && (view==='overview' || view==='speed' || view==='quota');
		if (compact) lastCompact=view;
		panel.dataset.compact=String(compact);
		panel.dataset.page=key;
		if (previous!==key) { resetBrief(); panel.scrollTop=0; previous=key; }
		if (!back.querySelector('svg')) icon(back,kind==='settings'?'close':'back');
		const speedMenu=compact && view==='speed' && !center?.opened();
		speedHead.hidden=!speedMenu;
		if(!speedMenu) speedModel.title=speedModel.textContent='';
		speedSaveState(saveFailed);
		speedFoot.hidden=!speedMenu || !center;
		const destination=speedMenu?speedFoot:compact && overview && !center?.opened()?foot:heading,
			label=view==='stats'||speedMenu?copyBtn.ariaLabel:tr('复制摘要');
		if(copyBtn.lastChild.data!==label)copyBtn.lastChild.data=label;
		if (copyBtn.parentElement!==destination) {
			resetBrief();
			const before=destination===heading?close:null;
			destination.insertBefore(copyBtn,before);
			destination.insertBefore(briefResult,before);
		}
		copyBtn.hidden=editing || view==='quota' || !active() || !value || !id || !!options.blocked ||
			!(value.thread || value.context || value.speed?.current || value.speed?.latest);
		if (copyBtn.hidden && briefResult.textContent) resetBrief();
		const compactTabs=[['overview',overviewTab],['speed',speedTab],['quota',quotaTab]].filter(([,b])=>!b.hidden);
		statsBack.hidden=view!=='stats' || !compactTabs.length;
		if (view==='stats' && compactTabs.length && !compactTabs.some(([k])=>k===lastCompact)) lastCompact=compactTabs[0][0];
		headBrand.querySelector('strong').textContent=view==='stats'?tr('会话统计与导出'):'DexGraft';
		meta.textContent=view==='stats'?(model || ''):'';
		meta.title=meta.textContent;
		syncMenuButtons(compact);
		context.render(overview && !editing && !center?.opened(),ctx,model);
		history.hidden=!hasDetails();
		speedHistory.hidden=!speedMenu || !center || !active() || !id || !prefs.speed;
		const caption=isLog()?tr('压缩详情 ›'):!prefs.localStats?tr('模型对比'):
			uiLocale==='en'?tr('查看明细 ›'):tr('用量明细 ›');
		if(history.textContent!==caption) history.textContent=caption;
		history.ariaDescription=isLog()?tr('打开压缩与速度'):
			prefs.localStats?tr('查看当前会话的全部统计，单独筛选或导出'):tr('模型对比');
		gear.hidden=speedGear.hidden=!center;
		foot.hidden=history.hidden && context.quiet.hidden && copyBtn.hidden;

		const titles={overview:tr('上下文窗口'),speed:tr('输出速度'),quota:tr('账号额度'),stats:tr('会话统计'),settings:tr('设置')};
		panel.ariaLabel='DexGraft · '+(titles[key]||tr('上下文窗口'));
	}
	return {bookmark,forgetReset,showCategory,refreshSearch,speedSaveState,limits,requests,contextHint:context.preview,contextScope:context.scope,openAgents:context.openAgents,dispose:()=>{limits?.reset();requests?.dispose();context.resetCopy();resetBrief();playful?.stop();updates?.reset();},render,section,syncMenuButtons,theme:detectTheme,reset:resetDesign,updates,privacy};
}
