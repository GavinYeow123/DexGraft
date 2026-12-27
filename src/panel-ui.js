function currentPanelAction(button,binding=epoch,thread=id) {
	if (!alive || !active() || options.blocked || !id || id!==thread || epoch!==binding || api.closing() ||
			document.hidden || hostModal() || !host.isConnected || panel.hidden || !panel.contains(button) ||
			button.matches(':disabled,[aria-disabled=true]') || !visible(button) ||
			!button.checkVisibility({opacityProperty:true,visibilityProperty:true})) return false;
	const here=locate();
	return here.kind==='composer' && here.editor===editorNode && here.id===id && here.hasContent;
}

function sessionBrief() {
	const m=[value.model,value.effort].filter(Boolean).join(' / ') || tr('未知模型');
	const ctx=value.context, th=value.thread, sp=value.speed?.current || value.speed?.latest;
	const hit=th?.hitPct ?? (th?.input>0 && th.cached!=null?100*th.cached/th.input:null);
	const parts=[tr('Codex 会话摘要（')+m+tr('）')];
	if (ctx && Number.isFinite(ctx.percent)) parts.push(tr('上下文 ')+ctx.percent+'% ('+fmt(ctx.tokens)+'/'+fmt(ctx.capacity)+')'+
		(value.paired?'':' · '+tr('快照 · 待配对')));
	if (th) parts.push(tr('总 Token ')+fmt(th.total)+tr(' · 输出 ')+fmt(th.output));
	if (Number.isFinite(hit)) parts.push(tr('缓存命中 ')+Number(hit.toFixed(1))+'%');
	if (sp?.rate) parts.push((sp===value.speed?.current?tr('本轮估 ≈'):tr('上轮 '))+rate(sp.rate)+' tok/s'+
		(sp.model && sp.model===value.model?'':' ('+(speedModelName(sp.model)||tr('模型未知'))+')'));
	return '> '+parts.join(' · ');
}
function navigateButtons(bar,name) {
	bar.setAttribute('role','group');
	bar.setAttribute('aria-label',name);
	bar.addEventListener('keydown',e=>{
		if (e.altKey || e.metaKey || e.ctrlKey || e.isComposing) return;
		const items=[...bar.children].filter(b=>b.matches('button:enabled') && b.checkVisibility());
		const i=items.indexOf(e.target), n=items.length;
		if (i<0) return;
		const at={ArrowLeft:(i+n-1)%n,ArrowRight:(i+1)%n,ArrowUp:(i+n-1)%n,ArrowDown:(i+1)%n,Home:0,End:n-1}[e.key];
		if (!Number.isInteger(at)) return;
		e.preventDefault();e.stopPropagation();
		items[at].focus();
	});
}
function describeOption(control,id,description) {
	const title=control.previousElementSibling;
	control.setAttribute('aria-label',title.textContent);
	const help=element(title,'span','pt-control-help',description);
	help.id='pt-help-'+id;
	control.setAttribute('aria-describedby',help.id);
	return help;
}
function createChatLimits(body) {
	const tab=categories.querySelector('[data-module=chats]');
	const box=element(body,'div','dg-limits');
	box.hidden=true;
	const intro=element(box,'p','hint',tr('编辑 Codex 用户配置（config.toml）。清空并保存可移除覆盖。'));
	const fields=[],topics=new Map([[intro,[intro.textContent]]]);
	const scenes=element(box,'div','dg-limit-scenes');
	const sceneTitle=tr('快速填入草稿');
	element(scenes,'span','hint',sceneTitle);
	topics.set(scenes,[sceneTitle]);
	const sceneBar=element(scenes,'div','dg-limit-presets');
	navigateButtons(sceneBar,sceneTitle);
	for (const [title,context,agents] of [
		[tr('省流低并发（默认 / 4）'),'',4],
		[tr('均衡常用（272K / 6）'),272000,6],
		[tr('重度并行（400K / 12）'),400000,12]
	]) {
		const button=element(sceneBar,'button',null,title);
		button.dataset.context=String(context);button.dataset.agents=String(agents);
		button.onclick=e=>fill(e,{context,agents});
	}
	const list=element(box,'div','pt-option-list');
	function setDraft(key,text) {
		if (text===userValue(key)) delete edits[key];
		else edits[key]=text;
	}
	function fill(e,values) {
		if (!e.isTrusted || !visible() || !data || pending || e.currentTarget.disabled || !e.currentTarget.checkVisibility()) return;
		for (const [key,value] of Object.entries(values)) setDraft(key,String(value));
		paint('');
		fields.find(f=>f.key===Object.keys(values)[0]).input.focus();
	}
	function field(key,title,help,presets) {
		const row=element(list,'div','option');
		const name=element(row,'label',null,title);
		const input=element(row,'input','dg-limit-'+key);
		name.htmlFor=input.id='dg-limit-'+key;
		input.inputMode='numeric';
		input.maxLength=32;
		input.autocomplete='off';
		const hint=describeOption(input,'limit-'+key,help);
		hint.hidden=true;
		const conversion=key==='agents'?null:element(row,'span','dg-limit-conversion');
		const group=element(row,'details','dg-common');
		element(group,'summary',null,tr('常用值'));
		const bar=element(group,'div','dg-limit-presets');
		navigateButtons(bar,title);
		for (const value of [...presets,'']) {
			const button=element(bar,'button',null,value?compactEnglish(value):tr('恢复默认'));
			button.dataset.value=String(value);
			button.onclick=e=>fill(e,{[key]:value});
		}
		const note=element(row,'span','dg-limit-values');
		note.id='dg-read-'+key;
		input.setAttribute('aria-describedby',input.getAttribute('aria-describedby')+' '+note.id);
		for (const type of ['beforeinput','input','keydown','keyup','keypress','paste','copy','cut'])
			input.addEventListener(type,e=>e.stopPropagation());
		input.oninput=e=>{
			if (!e.isTrusted || !visible() || !data || pending || input.disabled) return;
			setDraft(key,input.value);
			paint();
		};
		topics.set(row,[title,key==='context'?'模型容量 model capacity':help,key,
			...(key==='compactLimit'?['自动压缩 auto compaction auto-compaction']:[])]);
		fields.push({key,input,note,bar,conversion,row,hint});
	}
	field('context',tr('上下文窗口上限（Token）'),tr('按模型容量设置，不改变自动压缩阈值。'),[128000,200000,272000,400000,1000000]);
	field('compactLimit',tr('自动压缩触发阈值（Token）'),tr('达到阈值时，Codex 尝试压缩上下文。'),[180000,230000,340000]);
	field('agents',tr('每个对话的子智能体并发上限'),tr('不含主智能体。提高并发可能增加用量。'),[4,6,8,12]);
	const conflict=element(fields.find(f=>f.key==='compactLimit').row,'div','dg-threshold');
	const warning=element(conflict,'span',null,tr('压缩阈值高于窗口，可调整草稿或手动修改。'));
	warning.id='dg-compact-warning';
	const adjust=element(conflict,'button','dg-adjust');
	const suggested=()=>({272000:230000,400000:340000})[raw('context')];
	adjust.onclick=e=>{
		const value=suggested();
		if(value && !conflict.hidden && data?.supportsCompactLimit)fill(e,{compactLimit:value});
	};
	const actions=element(box,'div','dg-limit-actions dg-draft-bar');
	const reminder=element(panel,'div','dg-chat-draft');
	panel.insertBefore(reminder,content);
	reminder.setAttribute('role','status');
	reminder.hidden=true;
	const remind=()=>{reminder.hidden=!box.hidden || !Object.keys(edits).length;};
	const status=element(actions,'p','hint');
	status.setAttribute('role','status');
	const save=element(actions,'button','dg-limit-save',tr('保存到 Codex'));
	const read=element(actions,'button','dg-limit-read');
	const discard=element(actions,'button','dg-limit-discard',tr('放弃草稿'));
	const visible=()=>alive && !options.blocked && policy.reviewed && !document.hidden && box.checkVisibility() && category==='chats';
	let serial=0,pending=null,data,edits={},timer,message='';
	const userValue=key=>String(data?.[key]??'');
	const raw=key=>edits[key]??userValue(key);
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
			.map(f=>f.input.getAttribute('aria-label')).join(tr('、')):'';
		remind();
		actions.toggleAttribute('data-dirty',dirty);
		read.disabled=!!pending || !!options.blocked || !policy.reviewed;
		read.textContent=data || message?tr('重新读取'):tr('读取 Codex 配置');
		discard.hidden=!dirty;
		discard.disabled=!!pending;
		let valid=true;
		for (const button of sceneBar.children){
			button.disabled=read.disabled || !data;
			button.setAttribute('aria-pressed',String(!!data && raw('context')===button.dataset.context && raw('agents')===button.dataset.agents));
		}
		const positive=v=>/^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v));
		conflict.hidden=!data?.supportsCompactLimit || !positive(raw('context')) || !positive(raw('compactLimit')) ||
			Number(raw('compactLimit'))<=Number(raw('context'));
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
			const text=raw(key);
			const ok=!text || /^[1-9]\d*$/.test(text) && Number.isSafeInteger(Number(text));
			input.setAttribute('aria-invalid',String(!ok));
			if (text!==input.value) input.value=text;
			if (conversion) {
				conversion.hidden=!ok || !text;
				conversion.textContent=conversion.hidden?'':'≈ '+compactEnglish(Number(text));
			}
			for (const button of bar.children) {
				button.disabled=input.disabled;
				button.setAttribute('aria-pressed',String(!!data && button.dataset.value===text));
			}
			valid&&=ok;
			const labels=[];
			if (data) {
				const user=data[key],effective=key==='context'?data.resolvedContext:
					key==='compactLimit'?data.resolvedCompactLimit:data.resolvedAgents;
				const saved=user==null?tr('未设置'):fmt(user);
				const draft=text?ok?fmt(Number(text)):tr('输入无效'):tr('移除用户值');
				const edited=Object.hasOwn(edits,key);
				if(edited || effective!=null && effective!==user)labels.push(edited?tr`已保存 ${saved} → 草稿 ${draft}`:tr`用户值 ${saved}`);
				note.toggleAttribute('data-edited',edited);
				if(effective!=null && effective!==user) labels.push(tr`解析值 ${fmt(effective)}`);
				if (effective!=null && user!=null && effective!==user) labels.push(tr('已被其他设置覆盖'));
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
					element(note,'span','dg-reported',lastReport);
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
		if (!e.isTrusted || !visible() || pending || read.disabled || !e.currentTarget.checkVisibility()) return;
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
		// Keep only fields the user actually edited. After a conflicting write a
		// fresh read may update the untouched field without changing the draft.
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
		const item=fields.find(f=>f.key==='compactLimit').input;
		(item.disabled?read:item).focus();
	};
	const load=e=>start(e,'read');
	tab.addEventListener('click',e=>{if(!data)load(e);});
	read.onclick=load;
	save.onclick=e=>start(e,'save');
	discard.onclick=e=>{
		if (!e.isTrusted || !visible() || pending || !discard.checkVisibility()) return;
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
	return {topics,reset,jump,canJump:()=>!data || data.supportsCompactLimit,
		searchable:row=>!data || !row.hidden,
		searchTarget:row=>row.querySelector('input')?.disabled?read:null,section(){
			if (category==='chats') {box.hidden=false;paint();}
			else if (!box.hidden) reset(true);
		},
		invalidate(){data=null;paint('');},
		refresh(){if (!box.hidden && reported()!==lastReport)paint();},
		request:()=>pending,active:t=>pending?.ticket===t && visible(),deliver};
}
// A desktop notification identifies a turn, never an individual response.
// It comes through the shared page and is informational only. No page event
// can choose a file, start a scan, change preferences or authorize access.
// Local calendar buckets contain both occurrences of a repeated wall time.
// Clip to the exact scan boundaries before testing the bounded request batch.
function peakIntervals(key,report) {
	const day=key.slice(0,10),start=new Date(day+'T00:00'),end=new Date(start);
	end.setDate(end.getDate()+1);
	const spans=[];
	function add(a,b) {
		a=Math.max(a,report.start);b=Math.min(b,report.end);
		if(a<b)spans.push({start:a,end:b});
	}
	if(key===day)add(+start,+end);
	else {
		const width=report.grain==='quarter'?15:60;
		const minute=Number(key.slice(11,13))*60+Number(key.slice(14));
		for(let t=+start;t<end;t+=60000) {
			const d=new Date(t);
			if(d.getHours()*60+d.getMinutes()===minute)add(t,t+width*60000);
		}
	}
	return spans;
}
function peakRows(data,{windows,model,effort,role,expected,scope}) {
	const batch=data.rows.slice(0,200);
	const oldest=Math.min(...batch.map(r=>Date.parse(r.at)));
	const rows=batch.filter(r=>windows.some(w=>Date.parse(r.at)>=w.start && Date.parse(r.at)<w.end) &&
		(!model || (r.model||'?')===model) && (!effort || (r.usageEffort||'?')===effort) &&
		(!(scope==='thread'||role) || !!r.agent===(role==='agent')));
	const truncated=data.total>batch.length;
	const uncovered=!!(data.limited || data.skipped || truncated && windows.some(w=>w.start<=oldest));
	return {rows,batch:batch.length,oldest,truncated,uncovered,partial:uncovered||rows.length!==expected};
}
function createRequestPanel() {
	const holder=element(panel,'section','dg-request-panel');
	const view=createRequestHistory(holder,load,copyRecord,allowed);
	const enabled=()=>alive && active() && !options.blocked && prefs.localStats && prefs.usage;
	const current=()=>kind==='composer' && !!id && host.isConnected;
	const visible=()=>enabled() && !document.hidden && panel.dataset.hub==='requests' &&
		!panel.hidden && holder.checkVisibility() && !design?.privacy?.request();
	const permitted=s=>s==='thread'?current():s==='device' && policy.history;
	let serial=0,pending,report,scope,peak,events=[],observed=-1,binding=-1,failed=false;
	function allowed(){
		return binding===epoch && visible() && permitted(scope) && !api.closing() && !hostModal();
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
			b.checkVisibility({opacityProperty:true,visibilityProperty:true}) &&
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
			field.setAttribute('aria-label',tr('请按 Ctrl+C 复制'));
			field.value=text;
			field.focus();field.select();
		}finally{
			if(holder.contains(b) && !pending)b.disabled=false;
		}
	}
	holder.hidden=true;
	function paint() {
		view.render({scope,peak,enabled:enabled(),canThread:current(),canDevice:!!policy.history,busy:!!pending,report,failed});
	}
	function load(next) {
		reconcile();
		if (!visible() || !permitted(next) || pending && scope===next || binding!==epoch || api.closing() || hostModal()) return;
		if (scope!==next) report=peak=null;
		if(peak?.blocked)return;
		failed=false;
		holder.querySelector('.rq-manual')?.remove();
		const feedback=holder.querySelector('.rq-copy-status');
		if(feedback)feedback.textContent='';
		scope=next;
		// Match using opaque positions. No log identifiers go to the page.
		const routes=next==='thread'?events.slice():[];
		pending={epoch,ticket:++serial,scope,routes};
		paint();
		notifyRunner();
	}
	function request() {
		if (!pending || pending.epoch!==epoch || !visible() || !permitted(scope)) return;
		return {ticket:pending.ticket,scope,turns:pending.routes.map(r=>r.turn)};
	}
	function deliver(ticket,data) {
		if (request()?.ticket!==ticket || !pending) return false;
		const routes=pending.routes.map(({at,from,to})=>({at,from,to}));
		pending=null;
		failed=!!(data?.error && report && !report.error);
		if(!failed) {
			const slice=peak && !data.error?peakRows(data,peak):null;
			report={...data,...slice,routes:peak?[]:routes,
				rows:(slice?.rows||data.rows.slice(0,200)).map(r=>({...r,route:routes[r.routeIndex]}))};
		}
		paint();
		return true;
	}
	function reset() {
		holder.hidden=true;
		scope=report=pending=peak=null;
		binding=-1;failed=false;
		view.clear();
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
		if(scope && (binding!==epoch || !enabled() || !permitted(scope)))reset();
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
	return {bind,request,deliver,open,reset,dispose,dismiss:view.dismiss,resize:view.resize};
}
function createPanelUI() {
	const ns='http://www.w3.org/2000/svg';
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
		const svg=document.createElementNS(ns,'svg');
		svg.setAttribute('viewBox','0 0 24 24');
		svg.setAttribute('aria-hidden','true');
		svg.setAttribute('class','pt-icon');
		const path=document.createElementNS(ns,'path');
		path.setAttribute('d',icons[key]||icons.sliders);
		svg.append(path);
		if (append) parent.append(svg);
		else parent.prepend(svg);
		return svg;
	}
	function brand(bar,title) {
		const b=element(bar,'div','pt-brand');
		icon(element(b,'span','pt-logo'),'sliders');
		element(b,'strong',null,title);
		bar.prepend(b);
		return b;
	}
	navigateButtons(nav,tr('快捷入口'));
	navigateButtons(categories,tr('设置分类'));

	heading.classList.add('pt-head');
	settingsHeader.classList.add('pt-head');
	const statsBack=element(heading,'button','pt-back-btn',tr('返回'));
	icon(statsBack,'back');
	let lastCompact='overview';
	statsBack.onclick=()=>{
		view=lastCompact;
		draw();
	};
	const headBrand=brand(heading,tr('会话统计与导出'));
	heading.prepend(statsBack);
	const meta=element(heading,'span','pt-meta');
	heading.insertBefore(meta,configure);
	const copyBtn=element(heading,'button','pt-copy-btn',tr('复制摘要'));
	heading.insertBefore(copyBtn,configure);
	copyBtn.title=tr('复制脱敏 Markdown 会话摘要');
	copyBtn.setAttribute('aria-label',tr('复制会话摘要'));
	const briefResult=element(heading,'span','pt-brief-result');
	briefResult.setAttribute('role','status');
	icon(copyBtn,'copy');
	icon(configure,'gear');
	const close=element(heading,'button','pt-close');
	close.setAttribute('aria-label',tr('关闭面板'));
	close.title=tr('关闭面板 (Esc)');
	icon(close,'close');
	close.onclick=e=>{
		if (!e.isTrusted && shortcutOrigin) return;
		closePanel(editorFocused()?null:target);
		hideHover();
	};
	const top=element(content,'div','pt-top');
	content.prepend(top);
	top.append(heading);

	const popFoot=element(content,'div','pt-pop-foot');
	const quotaDetail=element(popFoot,'button','pt-quota-detail',tr('查看额度详情'));
	quotaDetail.onclick=e=>{
		if(e.isTrusted && quotaDetail.checkVisibility() && active() && prefs.quota && view==='quota')center.open('quota');
	};
	popFoot.append(nav);

	const ctxPop=element(content,'div','pt-ctx-pop');
	top.after(ctxPop);
	const context=createContextUI(ctxPop,icon);
	const ctxHead=context.head || ctxPop.querySelector('.pt-pop-head');
	ctxHead.classList.add('dg-pop-top');
	icon(ctxHead,'context');
	const foot=element(ctxPop,'div','pt-ctx-foot');
	const history=element(foot,'button','pt-ctx-history');
	foot.append(context.quiet);
	const speedHead=element(content,'div','dg-pop-top');
	speedDetails.before(speedHead);
	icon(speedHead,'speed');
	const returnCtx=element(speedHead,'button','dg-ctx-back');
	returnCtx.title=tr('返回上下文');
	returnCtx.setAttribute('aria-label',returnCtx.title);
	icon(returnCtx,'back');
	returnCtx.onclick=e=>{
		if(!e.isTrusted || view!=='speed' || !speedButton.hidden || overviewTab.hidden ||
			!currentPanelAction(returnCtx))return;
		target=entry;view='overview';draw();panel.focus({preventScroll:true});
	};
	element(speedHead,'strong','pt-pop-title',tr('输出速度'));
	element(speedHead,'span','dg-pop-speed-mode');
	const speedModel=element(speedHead,'span','pt-pop-sub dg-pop-speed-model');
	const failed=element(content,'div','dg-speed-failure');
	speedHead.after(failed);
	element(failed,'span',null,tr('仅在本窗口生效，保存失败')).setAttribute('role','status');
	const retry=element(failed,'button',null,tr('重试'));
	retry.onclick=e=>{if(e.isTrusted && view==='speed' && currentPanelAction(retry))retryPreferences(e);};
	function speedSaveState(failedSave){
		failed.hidden=!failedSave || speedHead.hidden;
	}
	const speedFoot=element(content,'div','pt-speed-foot');
	speedDetails.after(speedFoot);
	const speedHistory=element(speedFoot,'button','pt-speed-details-link',tr('速度详情 ›'));
	const speedGear=element(speedHead,'button','pt-speed-settings');
	const gear=element(ctxHead,'button','pt-ctx-settings');
	for(const b of [gear,speedGear]){
		icon(b,'sliders');
		b.title=tr('DexGraft 设置');
		b.setAttribute('aria-label',b.title);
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
	const layout=element(settings,'div','pt-preferences');
	const rail=element(layout,'div','pt-rail');
	const search=element(rail,'label','pt-search');
	icon(search,'find');
	const field=element(search,'input');
	field.type='search'; field.placeholder=tr('搜索设置 (/)'); field.autocomplete='off';
	field.spellcheck=false; field.maxLength=64; field.setAttribute('aria-label',tr('搜索设置'));
	const clearBtn=element(search,'button','pt-search-clear','×');
	clearBtn.setAttribute('aria-label',tr('清除搜索')); clearBtn.hidden=true;
	clearBtn.onclick=e=>{ e.preventDefault(); field.value=''; filter(); field.focus(); };
	const modified=element(rail,'button','dg-modified',tr('只看已修改'));
	modified.ariaPressed='false';
	const only=()=>modified.ariaPressed==='true';
	modified.onclick=e=>{
		if(!e.isTrusted || modified.disabled || !modified.checkVisibility() || document.hidden)return;
		modified.ariaPressed=String(!only());
		filter();
	};
	rail.append(categories);
	const body=element(layout,'div','pt-options');
	const optionsHead=element(body,'div','pt-options-head');
	const moduleTitle=element(optionsHead,'strong','pt-module-title');
	const secReset=element(optionsHead,'button','pt-sec-reset',tr('恢复本组'));
	secReset.hidden=true; icon(secReset,'refresh');
	const undo=element(optionsHead,'button','dg-undo-reset',tr('撤销恢复'));
	undo.hidden=true;
	const diff=element(body,'div','dg-changes');
	diff.tabIndex=-1;
	diff.hidden=true;
	let restoreGroup;
	function resetKeys(group=category){
		const query=field.value.trim().toLowerCase(),[name,fields]=modules[group],preview=only();
		const defs=defaultsForReset(),changed=k=>prefs[k]!==defs[k];
		// Legacy and remembered options still round-trip without a dedicated editor.
		const extra=group==='common'?['sidebarModel']:group==='display' && preview?['style','overviewPeriod']:[];
		const all=fields.concat(extra).filter(k=>Object.hasOwn(defs,k));
		const matches=all.filter(k=>!query || (preview || controls.get(k)?.parentElement.checkVisibility()) &&
			(name.toLowerCase().includes(query) || (itemText.get(k)??preferenceLabel(k).toLowerCase()).includes(query)));
		const selected=new Set(matches.filter(k=>!preview || changed(k)));
		for(const [a,b] of [...Object.entries(amountUnits),['sidebar','sidebarModel']]){
			if(!matches.includes(a) && !matches.includes(b))continue;
			if(preview && !changed(a) && !changed(b))continue;
			for(const k of [a,b])if(!preview || a!=='sidebar' || changed(k))selected.add(k);
		}
		return all.filter(k=>selected.has(k));
	}
	const canReset=e=>e.isTrusted && alive && !options.blocked && editing && category!=='config' &&
		!document.hidden && !hostModal() && e.currentTarget.checkVisibility({opacityProperty:true,visibilityProperty:true});
	secReset.onclick=e=>{
		if(!canReset(e))return;
		const defs=defaultsForReset(), scope=resetKeys(), keys=scope.filter(k=>prefs[k]!==defs[k]);
		if(!keys.length)return;
		const previous=Object.fromEntries(keys.map(k=>[k,prefs[k]]));
		for(const k of scope)amountDrafts.delete(k);
		for(const k of keys)prefs[k]=defs[k];
		if(keys.includes('thinkingCustom'))syncWords?.(true);
		changed();
		restoreGroup=previous;
		undo.hidden=false;
		undo.focus({preventScroll:true});
	};
	undo.onclick=e=>{
		if(!canReset(e) || !restoreGroup)return;
		Object.assign(prefs,restoreGroup);
		if(Object.hasOwn(restoreGroup,'thinkingCustom'))syncWords?.(true);
		changed();
		queueMicrotask(()=>secReset.focus({preventScroll:true}));
	};
	body.append(categoryHelp);
	const permission=element(body,'div','pt-permission-group');
	permission.id='pt-access-note';
	element(permission,'span',null,tr('侧栏、额度历史和子智能体需要跨会话读取权限。'));
	const grant=element(permission,'button','pt-agent-permission',tr('前往隐私设置 ›'));
	grant.onclick=e=>{
		if(!e.isTrusted || document.hidden || !grant.checkVisibility())return;
		field.value='';category='privacy';filter();
		body.querySelector('.dg-p-history')?.focus();
	};
	const copyPrefs=element(transfer,'button','pt-copy-settings',tr('复制偏好'));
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
	// Descriptions must exist before we build the search index.
	const hints=typeof settingHints==='function'?settingHints():null;
	const demo=element(body,'div','dg-demo');
	function previewDisplay(){
		demo.hidden=!['display','alerts'].includes(category);
		if(demo.hidden)return;
		demo.replaceChildren();
		if(category==='display'){
			const line=element(demo,'div','dg-example');
			element(line,'span',null,tr('输入框预览'));
			if(prefs.enabled && prefs.context){
				const ring=element(line,'i');
				ring.style.width=ring.style.height=prefs.ringSize+'px';
				const key=['warn','critical'].find(k=>controls.get(k)===root.activeElement);
				const sample=key?Number(prefs[key]):64.2;
				ring.style.setProperty('--fill',sample+'%');
				ring.style.color=ringTone(sample);
				if(prefs.indicatorTone==='muted' && Number(prefs.warn)>sample)ring.style.filter='grayscale(1)';
				element(line,'strong',null,sample+'%');
			}
			if(prefs.enabled && prefs.speed){
				icon(line,'speed');
				element(line,'strong',null,'46.8 tok/s');
				const label=Array.from(controls.get('speedMode')?.options||[]).find(o=>o.value===prefs.speedMode);
				if(label)element(line,'span',null,label.textContent);
			}
			if(!prefs.enabled || !prefs.speed && !prefs.context)element(line,'span',null,tr('已关闭'));
		}
		if(prefs.context || prefs.compaction){
			const levels=element(demo,'div','dg-levels');
			if(category==='display' && prefs.context)for(const [name,label] of [['warn',tr('预警颜色起点')],['critical',tr('高占用颜色起点')]]){
				const item=element(levels,'span',null,label+' '+prefs[name]+'%');
				item.style.borderColor=ringTone(Number(prefs[name]));
			}
			if(category==='alerts'){
				element(levels,'span',prefs.compactAlert?'dg-alert':'',tr('上下文占用提醒')+' '+(prefs.compactAlert?prefs.compactAt+'%':tr('已关闭')));
				if(limits?.canJump()){
					const jump=element(demo,'button','dg-compact-link',tr('设置自动压缩 ›'));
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
				const control=controls.get(name);
				const help=root.getElementById('pt-help-'+name);
				help.hidden=true;
				return control.getAttribute('aria-label')+' · '+help.textContent;
			});
			infoDisclosure(group,group,tr`${title}说明`,lines.join('\n'),{title:''});
		}
		const rows=element(group,'div','pt-option-list');
		for (const name of names) cards.set(name,{rows,title});
	}
	const list=element(body,'div','pt-option-list');
	const itemText=new Map(),optionNames=new Map();
	const playful=canThink?thinkingPreview(body):null;
	for (const name of Object.values(modules).flatMap(group=>group[1])) {
		const input=controls.get(name);
		if (!input) continue;
		const rowEl=input.parentElement;
		const custom=name==='thinkingMode'||name==='thinkingCustom';
		const card=cards.get(name);
		(custom?playful.details:card?.rows||list).append(rowEl);
		const extraTerms=name==='hotkeys'?'Alt+Shift+G Alt+Shift+Q Alt+Shift+C Alt+Shift+S':
			name==='speedMode'?tr('本轮动态均速 同模型历史 上轮均速'):
			name==='currency'?tr('人民币 美元 币种 货币 CNY USD RMB 价格 API 费用 成本 估价'):
			name==='priceUpdates'?tr('联网更新 公开价格 汇率 API 费用 离线'):
			name==='playfulThinking'?tr('正在思考 趣味状态 词库 Thinking'):
			name==='position'?tr('高级 备用入口位置'):name==='palette'?tr('圆环 颜色 配色'):
			name==='ringSize'?tr('圆环 大小 直径'):name==='warn'||name==='critical'?tr('圆环 颜色 阈值'):'';
		const names=Array.from(input.options||[],opt=>opt.textContent.toLowerCase());
		optionNames.set(name,[rowEl.firstElementChild.firstChild?.textContent.toLowerCase(),...names]);
		itemText.set(name,[rowEl.firstElementChild?.textContent,rowEl.querySelector('.pt-control-help')?.textContent,
			card?.title,extraTerms,thinkingFields.includes(name)?tr('趣味思考'):'',hints?.terms[name],...names].join(' ').toLowerCase());
	}
	body.append(transfer,restore,safety);
	const privacy=modules.privacy?createPrivacyUI(body,applyItemFilter):null;
	const language=element(optionsHead,'button','dg-language-link',tr('界面语言 ›'));
	language.onclick=e=>{
		if(!e.isTrusted || !privacy || !language.checkVisibility() || document.hidden || category!=='display')return;
		field.value='';category='privacy';filter();
		body.querySelector('.dg-language')?.focus();
	};
	const limits=modules.chats?createChatLimits(body):null;
	const requests=options.requestHistory && typeof createRequestHistory==='function'?createRequestPanel():null;
	const updates=modules.updates?createReleaseUI(body,()=>{
		field.value='';category='config';filter();
		diagnostics.open=true;
		const technical=diagnostics.querySelector('.pt-release-technical');
		if(technical)technical.open=true;
		diagnostics.firstElementChild.focus();
	}):null;
	const empty=element(layout,'div','pt-no-results',tr('未找到设置'));
	empty.setAttribute('role','status');
	const index=new Map();
	for (const key of Object.keys(modules)) {
		const button=categories.querySelector('[data-module="'+key+'"]');
		if (!button) continue;
		categories.append(button);
		icon(button,key);
		const [name,fields]=modules[key];
		const source=key==='privacy'?privacy:key==='updates'?updates:key==='chats'?limits:null;
		const topics=source?.topics;
		const items=topics?[...topics].map(([row,terms])=>[row,terms.join(' ').toLowerCase(),[terms[0].toLowerCase()]]):
			key==='config'?[copyPrefs,exportButton,importToggle,reset,diagnostics.firstElementChild,refresh,remove,safeButton]
				.map(el=>[el,el.textContent.toLowerCase(),[el.textContent.toLowerCase()]]):
			fields.filter(k=>controls.has(k)).map(k=>[controls.get(k).parentElement,itemText.get(k),optionNames.get(k),k]);
		const badge=element(button,'span','pt-match-count');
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
		const query=field.value.trim().toLowerCase();
		clearBtn.hidden=!query;
		// Never hide consent actions, language or update confirmations behind a search.
		for(const {topics,items,source} of index.values()) if(topics) {
			const matches=query && items.some(([el,s])=>el.matches('label') && source.searchable?.(el)!==false && s.includes(query));
			for(const [el,s] of items) {
				const hit=query && source.searchable?.(el)!==false && s.includes(query);
				if(el.matches('label') && topics!==limits?.topics) el.hidden=!!matches && !hit && !el.hasAttribute('data-unsaved');
				if(hit) el.dataset.match='true'; else delete el.dataset.match;
			}
		}
		const titleHit=!query || modules[category][0].toLowerCase().includes(query);
		for (const [name,control] of controls) {
			const rowEl=control.parentElement;
			if (!query || titleHit) { delete rowEl.dataset.match; continue; }
			const hit=(itemText.get(name)||'').includes(query) || !prefs[name] && category==='thinking' &&
				modules.thinking[1].some(k=>ownerOf(k)===name && itemText.get(k)?.includes(query));
			if(rowEl.hidden && !(hit && modules[category][1].includes(name) && category==='alerts')){
				delete rowEl.dataset.match;continue;
			}
			if(hit && rowEl.hidden)control.disabled=true;
			rowEl.hidden=!hit;
			if (hit) rowEl.dataset.match='true'; else delete rowEl.dataset.match;
		}
	}
	function updateSectionReset() {
		body.toggleAttribute('data-modified',only());
		diff.hidden=!only();
		diff.replaceChildren();
		if (category==='config' || options.blocked) { secReset.hidden=true; return; }
		const keys=resetKeys(),defs=defaultsForReset();
		const count=keys.filter(k=>prefs[k]!==defs[k]).length;
		if(only()){
			if(!keys.length && !restoreGroup) {secReset.hidden=true; return;}
			element(diff,'p','hint',tr('仅列普通偏好。恢复金额时一并恢复对应币种。'));
			preferenceTable(diff,keys,defs);
			rank(field.value.trim().toLowerCase());
		}
		secReset.hidden=!count;
		secReset.lastChild.textContent=field.value.trim()?tr`恢复匹配的 ${only()?count:keys.filter(k=>controls.has(k)).length} 项`:tr('恢复本组');
	}
	body.addEventListener('toggle',updateSectionReset,true);
	function rank(query){
		clearBtn.hidden=!query;
		let best,rank=Infinity;
		const defs=defaultsForReset();
		for (const [button,entry] of index) {
			const {terms,badge}=entry,key=button.dataset.module;
			const title=modules[key][0].toLowerCase(),hits=only()?resetKeys(key):query?matches(entry,query):[];
			button.hidden=!hits.length && (only()?!(key===category && restoreGroup):!terms.includes(query));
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
		const query=field.value.trim().toLowerCase();
		if(query && editing){rank(query);applyItemFilter();}
	}
	const filter=()=>{
		const query=field.value.trim().toLowerCase();
		restoreGroup=null;
		const best=rank(query);
		if (best && category!==best) { category=best; discardImport(); syncControls(); }
		else if (best) syncControls();
		if (best==='display' && query && ['position','scope'].some(k=>itemText.get(k)?.includes(query))) advanced.open=true;
		if (best==='thinking' && query && ['thinkingMode','thinkingCustom'].some(k=>itemText.get(k)?.includes(query))) playful.details.open=true;
		panel.scrollTop=0;
		if (kind==='composer' && panel.matches(':popover-open')) placePopup(panel);
	};
	function showCategory(key,control){
		if (!editing || !modules[key] || panel.hidden || !policy.reviewed) return;
		modified.ariaPressed='false';
		field.value='';
		category=key;
		filter();
		const node=control && controls.get(control);
		const focus=node?.hidden?node.parentElement.querySelector('[aria-checked=true]'):node;
		const tab=categories.querySelector('[data-module="'+key+'"]');
		const chosen=focus?.checkVisibility() && !focus.disabled?focus:tab;
		chosen?.focus({preventScroll:true});
		chosen?.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
	}
	function searchTarget(tab) {
		if(!tab)return;
		if(only())return diff;
		const entry=index.get(tab),query=field.value.trim().toLowerCase();
		for(const {row,key} of matches(entry,query)){
			const input=controls.get(key);
			const owner=ownerOf(key);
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
			const need=!prefs.enabled?'enabled':({budgetAmount:'budgetEnabled',budgetCurrency:'budgetEnabled',budgetPeriod:'budgetEnabled',
				turnDoneMinSec:'turnDoneAlert',turnDoneSound:'turnDoneAlert',compactAt:'compactAlert',lowAt:'lowAlert',
				speedMode:'speed',scope:'usage'})[key];
			const prerequisite=controls.get(need);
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
			const tab=categories.querySelector('button[aria-pressed=true]:not([hidden])');
			const target=e.key==='ArrowDown'?tab:e.key==='Enter' && !body.hidden?searchTarget(tab):null;
			if(target){
				e.preventDefault();
				target.focus({preventScroll:true});
				target.scrollIntoView({block:'nearest',inline:'nearest'});
			}
		}
		if (e.key==='Escape' && field.value && !e.isComposing) {
			e.preventDefault(); e.stopPropagation(); field.value=''; filter(); return;
		}
		e.stopPropagation();
	});
	for (const type of ['beforeinput','input','keyup','keypress','paste','copy','cut'])
		field.addEventListener(type,e=>e.stopPropagation());

	let copyTimer=0,copySerial=0;
	function resetBrief() {
		++copySerial;
		clearTimeout(copyTimer);
		delete copyBtn.dataset.copied;
		copyBtn.removeAttribute('aria-busy');
		briefResult.textContent='';
	}
	copyBtn.onclick=async e=>{
		const binding=epoch,thread=id,page=view;
		const allowed=()=>value && view===page && !editing && currentPanelAction(copyBtn,binding,thread);
		if (!e.isTrusted || copyBtn.hasAttribute('aria-busy') || !allowed()) return;
		resetBrief();
		const ticket=copySerial;
		copyBtn.setAttribute('aria-busy','true');
		let copied=false;
		try {
			await navigator.clipboard.writeText(sessionBrief());
			copied=true;
		} catch {}
		if (ticket!==copySerial) return;
		copyBtn.removeAttribute('aria-busy');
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
			e.preventDefault();e.stopPropagation();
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
		// Keep access to speed when the toolbar is too narrow, and to standalone model comparison.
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

	function privacyLink(parent,key){
		if(!parent || !privacy || parent.querySelector('button'))return;
		const link=element(parent,'button','pt-agent-permission',tr('前往隐私设置 ›'));
		link.onclick=e=>{
			e.preventDefault();
			if(!e.isTrusted || document.hidden || !link.checkVisibility())return;
			showCategory('privacy');
			body.querySelector('.dg-p-'+key)?.focus();
		};
	}
	let previous='', sectionKey='';
	function section() {
		restoreGroup=null;
		modified.disabled=!!options.blocked || !policy.reviewed;
		undo.hidden=true;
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
		language.hidden=!privacy || category!=='display';
		permission.hidden=category!=='common'||policy.history||!modules.privacy;
		for(const key of ['sidebar','quotaHistory','includeAgents','agentLive']){
			const control=controls.get(key);
			if(!permission.hidden)control?.setAttribute('aria-description',permission.firstChild.textContent);
			else control?.removeAttribute('aria-description');
		}
		// Explain unavailable controls at the point of use. Keep aria-describedby and search intact.
		for(const [key,show] of [
			['agentLive',policy.history && (!prefs.includeAgents || !prefs.usage)],
			['sidebarContext',policy.history && (!prefs.context || !prefs.sidebar)],
			['priceUpdates',!policy.pricing],['currency',!!(prefs.budgetAmount || prefs.subFee)],
			['budgetEnabled',prefs.budgetEnabled],
			['turnDoneAlert',!prefs.speed]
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
			if(categories.scrollWidth<=categories.clientWidth)return;
			const b=categories.querySelector('[aria-pressed=true]');
			if(!b?.checkVisibility())return;
			const r=b.getBoundingClientRect(),c=categories.getBoundingClientRect();
			if(r.left<c.left || r.right>c.right)
				categories.scrollLeft=b.offsetLeft-categories.offsetLeft-(categories.clientWidth-b.offsetWidth)/2;
		});
	}
	function resetDesign(keepDraft) {
		speedModel.title=speedModel.textContent='';
		restoreGroup=null;
		undo.hidden=true;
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
		const rgb=getComputedStyle(host).color.match(/\d+/g)?.slice(0,3).map(Number);
		const dark=rgb?.length===3 && rgb[0]+rgb[1]+rgb[2]>400;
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
		const key=editing?'settings':view;
		const compact=!editing && (view==='overview' || view==='speed' || view==='quota');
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
		const destination=speedMenu?speedFoot:compact && overview && !center?.opened()?foot:heading;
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
		history.setAttribute('aria-description',isLog()?tr('打开压缩与速度'):
			prefs.localStats?tr('查看当前会话的全部统计，单独筛选或导出'):tr('模型对比'));
		gear.hidden=speedGear.hidden=!center;
		foot.hidden=history.hidden && context.quiet.hidden && copyBtn.hidden;

		const titles={overview:tr('上下文窗口'),speed:tr('输出速度'),quota:tr('账号额度'),stats:tr('会话统计'),settings:tr('设置')};
		panel.setAttribute('aria-label','DexGraft · '+(titles[key]||tr('上下文窗口')));
	}
	return {showCategory,refreshSearch,speedSaveState,limits,requests,contextHint:context.preview,contextScope:context.scope,openAgents:context.openAgents,dispose:()=>{limits?.reset();requests?.dispose();context.resetCopy();resetBrief();playful?.stop();updates?.reset();},render,section,syncMenuButtons,theme:detectTheme,reset:resetDesign,updates,privacy};
}
