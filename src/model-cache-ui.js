// Model evidence covers the full thread, independent of summary filters.
function createModelCache() {
	// Early adapters have model evidence without the separate statistics module.
	const standalone=typeof createStats!=='function' && element(nav,'button','stats-tab',tr('会话统计'));
	if (standalone) {
		nav.insertBefore(standalone,quotaTab);
		standalone.onclick=e=>{if(e.isTrusted){view='stats';draw();}};
	}
	const pane=element(content,'section','model-cache-details');
	pane.ariaLabel=tr('模型与档位变化及设置记录');
	const kinds={model:tr('模型变化'),effort:tr('档位变化'),both:tr('模型与档位变化')};
	const unknown=tr('未知');
	const scopes={usage:tr('单次响应'),turn:tr('当轮累计'),thread:tr('会话累计')};
	const signed=(n,format=fmt)=>!Number.isFinite(n)?'—':(n>0?'+':n<0?'−':'')+format(Math.abs(n));
	const decimal=(n,digits)=>n>0 && n<.5*10**-digits?'<'+(10**-digits).toFixed(digits):
		(Math.round(n*10**digits+1e-9)/10**digits).toFixed(digits);
	const percent=(n,digits=1)=>!Number.isFinite(n)?'—':decimal(n,digits)+'%';
	const points=(n,digits=1)=>signed(n,x=>decimal(x,digits)+tr(' 个百分点'));
	const hit=u=>u?.cached!=null && u.input>0?100*u.cached/u.input:null;
	const diff=(x,y)=>Number.isFinite(x) && Number.isFinite(y)?y-x:null;
	const tone=(n,zero=false)=>n>0?'ok':n<0?(zero || n<=-20?'error':'alert'):'neutral';
	const date=new Intl.DateTimeFormat(uiLocale,{month:'2-digit',day:'2-digit',
		hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
	const when=x=>x && Number.isFinite(Date.parse(x))?date.format(new Date(x)):'—';
	const since=ms=>ms<60000?elapsed(ms):
		[Math.floor(ms/3600000)+tr(' 小时'),Math.floor(ms/60000)%60+tr(' 分'),Math.floor(ms/1000)%60+tr(' 秒')]
			.filter(x=>!x.startsWith('0 ')).join(' ');
	const note=(box,text)=>element(box,'p','mc-note',text);
	const label=s=>[s.model||tr('模型未知'),s.effort||tr('档位未知')].join(' · ');
	const route=s=>(s.model||tr('模型未知'))+(s.effort?' ('+s.effort+')':'');
	const write=(node,text)=>{if(node.textContent!==text) node.textContent=text;};
	const opened=new Map();
	let scope='usage',choice='',binding,comparison,settingsLog;

	function section(parent,name,title) {
		const box=element(parent,'details','mc-section');
		box.dataset.panel=name;
		const summary=element(box,'summary',null,title);
		summary.dataset.mc=name;
		box.open=opened.get(name)??(name==='compare');
		box.ontoggle=()=>{
			if (!box.isConnected) return;
			opened.set(name,box.open);
			if (box.open && name==='settings') paintSettings(value.modelCache);
			if (kind==='composer' && panel.matches(':popover-open')) placePopup(panel);
		};
		return box;
	}

	function sampleCard(box,s,title,color='neutral') {
		const card=element(box,'div','mc-card');
		card.dataset.tone=color;
		const top=element(card,'div','mc-top');
		element(top,'span',null,title);
		element(top,'span',null,when(s.at));
		element(card,'strong','mc-model',label(s));
		const header=element(card,'div','mc-top'), n=hit(s[scope]);
		element(header,'strong','mc-rate',percent(n)).title=percent(n,2);
		element(header,'span',null,tr('缓存命中率'));
		const track=element(card,'div','mc-track');
		track.ariaHidden='true';
		if (n==null) track.classList.add('mc-missing');
		else element(track,'i').style.width=Math.min(100,Math.max(0,n))+'%';
	}

	function table(box,title) {
		const t=element(box,'table','mc-table');
		t.ariaLabel=title;
		const header=element(element(t,'thead'),'tr');
		for(const text of [tr('用量'),tr('切换前'),tr('切换后'),tr('变化量')])
			element(header,'th',null,text).scope='col';
		const body=element(t,'tbody');
		return (name,left,right,change,color)=>{
			const row=element(body,'tr');
			element(row,'th',null,name).scope='row';
			for(const text of [left,right,change]) element(row,'td',null,text);
			if(color) row.lastChild.dataset.tone=color;
			return row;
		};
	}
	function details(box,c) {
		const {before:b,after:a}=c;
		const first=b[scope],last=a[scope];
		const row=table(box,tr('用量与上下文对比'));
		for(const [key,name] of [['cached',tr('缓存读取')],['nonCached',tr('未缓存输入')],['output',tr('输出 Token')]]) {
			const x=first?.[key],y=last?.[key],d=diff(x,y);
			// Reading more cache and adding uncached input have opposite cost implications.
			const favorable=key==='cached'?d:-d;
			row(name,fmt(x),fmt(y),signed(d),key==='output'||!d?null:favorable>0?'ok':'alert');
		}
		if (prefs.speed) {
			const turn=s=>!c.sameTurn && !s.mixed && s.turnRate>0?s.turnRate:null;
			const before=turn(b),after=turn(a);
			const speed=row(tr('轮级均速 (tok/s)'),rate(before),rate(after),signed(diff(before,after),n=>decimal(n,1)));
			if (before==null || after==null) {
				const reason=s=>c.sameTurn?tr('同轮内切换，无法拆分前后轮级均速。'):
					s.mixed?tr('多模型轮次的均速无法归属到单个模型。'):tr('缺少可核实的整轮输出或完成耗时，均速留空。');
				const help=(index,text)=>infoDisclosure(speed.cells[index],box,tr('轮级均速缺测原因'),text);
				if (before==null) help(1,reason(b));
				if (after==null && (before!=null || reason(b)!==reason(a))) help(2,reason(a));
			}
		}

		const extra=section(box,'metrics',tr('输入与上下文 · 口径说明'));
		const more=table(extra,tr('输入与上下文 · 口径说明'));
		for(const [key,name] of [['input',tr('输入')],['write',tr('缓存写入')],['reasoning',tr('其中推理')],['total',tr('Token 合计')]]) {
			const x=first?.[key],y=last?.[key];
			more(name,fmt(x),fmt(y),signed(diff(x,y)));
		}
		more(tr('上报上下文'),fmt(b.context?.tokens),fmt(a.context?.tokens),signed(c.contextDelta)).className='mc-border';
		more(tr('窗口容量'),fmt(b.context?.capacity),fmt(a.context?.capacity),'—');
		more(tr('上报时间'),clock(b.context?.at),clock(a.context?.at),'—');
		note(extra,[
			scope!=='usage' && tr('累计快照含其他请求，上下文仍取单次配对上报。'),
			tr('档位取自本轮设置，输出含推理。'),
			prefs.speed && tr('整轮均速计入思考、工具和等待时间。')
		].filter(Boolean).join(' '));
		return extra;
	}

	function diagnose(box,c) {
		const {before:b,after:a}=c;
		const first=b[scope],last=a[scope];
		const x=hit(first),y=hit(last),change=diff(x,y),color=tone(change,y===0);
		if(prefs.speed) note(box,c.sameTurn?tr('同轮变化，无法分别测速。'):tr`用量按「${scopes[scope]}」统计，速度取各自所在整轮。`);
		const line=element(box,'div','mc-diff');
		const status=change==null?tr('命中率不可比'):change<0 && y===0?tr('命中率降至零'):color==='error'?tr('命中率大幅下降'):
			change>0?tr('命中率上升'):change<0?tr('命中率下降'):tr('命中率持平');
		const badge=element(line,'strong',null,status+(change?' '+points(change):''));
		badge.dataset.tone=color;
		badge.title=tr`命中率变化 ${points(change,2)}`;
		const flags=element(box,'div','mc-flags');
		element(flags,'span',null,(c.sameTurn?tr('同轮'):tr('跨轮'))+tr` · 间隔 ${since(c.intervalMs)}`);
		const flag=text=>element(flags,'span','mc-warning',text);
		const list=[b,a];
		if (c.compact) flag(tr('跨压缩或窗口标志'));
		if (c.capacity) flag(tr('窗口容量变化'));
		if (c.basis) flag(tr('上下文推理计入口径变化'));
		if (c.intervalMs>=1800000) flag(tr('间隔达到 30 分钟'));
		if (list.some(s=>s.mixed)) flag(tr('同轮多模型'));
		if (list.some(s=>s.quality==='conflict')) flag(tr('设置与请求证据冲突'));
		if (list.some(s=>s.quality!=='turn')) flag(tr('档位证据不足'));
		if (list.some(s=>!s.context?.capacity)) flag(tr('上下文或容量缺测'));
		if (list.some(s=>s.context?.quality==='last-only')) flag(tr('仅最近响应吻合'));
		if (list.some(s=>s[scope]?.cached==null)) flag(tr('缓存或用量缺报'));
		if (list.some(s=>s[scope]?.input===0)) flag(tr('输入为零'));
		const cautions=flags.childElementCount-1;
		if(cautions){
			const caution=element(line,'span','mc-warning',tr('可比性有限'));
			caution.title=tr('条件不同时，无法判断命中率变化是否由模型或档位引起。');
			line.prepend(caution);
			if(cautions>1 || c.compact || c.capacity || c.basis)badge.dataset.tone='neutral';
			else if(color==='error')badge.dataset.tone='alert';
		}
		const cards=element(box,'div','mc-cards');
		sampleCard(cards,b,tr('切换前'));
		sampleCard(cards,a,tr('切换后'),badge.dataset.tone);
		const metrics=details(box,c);
		const evidence=s=>s.source?(s.source==='turn'?tr('轮次'):tr('会话'))+' '+clock(s.settingAt)+' · '+
			(s.settingModel||unknown)+' / '+(s.settingEffort||unknown):tr('设置未知');
		note(metrics,tr`设置依据 · ${list.map(evidence).join(' → ')}`);
	}
	function createComparison() {
		const box=section(pane,'compare','');
		pane.prepend(box);
		const controls=element(box,'div','mc-choices');
		function picker(key,title) {
			const select=element(controls,'select');
			select.dataset.mc=key;
			select.ariaLabel=select.title=title;
			return select;
		}
		const field=picker('change',tr('按请求时间选择变化'));
		function step(delta,text,title) {
			const b=element(controls,'button',null,text);
			b.title=b.ariaLabel=title;
			b.onclick=e=>{
				const target=entries[field.selectedIndex+delta];
				if(!e.isTrusted || !target || !b.isConnected || b.disabled)return;
				choice=target[0];
				paint(value.modelCache,true);
				if(b.disabled)field.focus({preventScroll:true});
			};
			return b;
		}
		const older=step(1,'‹',tr('上一次变化')),newer=step(-1,'›',tr('下一次变化'));
		const basis=picker('scope',tr('用量口径'));
		for(const [key,label] of Object.entries(scopes)) element(basis,'option',null,label).value=key;
		basis.value=scope;
		const result=element(box,'div','mc-result');
		let entries=[],last,waiting=false,hadSpeed;
		function paint(data,force=false) {
			const changes=data.changes;
			const samples=changes.map((e,i)=>{
				const n=data.changeCount-changes.length+i+1;
				const change=diff(hit(e.before[scope]),hit(e.after[scope]));
				const type=e.kind==='effort'?tr('仅调档位'):e.kind==='model' && e.before.effort && e.after.effort?
					tr('仅换模型'):kinds[e.kind]||unknown;
				const time=when(e.at)+' · ';
				return [e.at+'#'+n,time+type,time+route(e.before)+' → '+route(e.after)+
					' · '+(change==null?tr('命中率不可比'):points(change))+' · '+type+' · #'+n];
			}).reverse();
			const changed=entries.length!==samples.length ||
				samples.some(([id,,title],i)=>id!==entries[i][0] || title!==entries[i][2]);
			// Replacing options closes the native menu. Defer until blur or selection.
			waiting=changed && !force && hadSpeed===prefs.speed && root.activeElement===field;
			if(waiting) return;
			hadSpeed=prefs.speed;
			if(changed) {
				field.replaceChildren(...samples.map(([key,name,title])=>{
					const option=new Option(name,key);
					option.title=option.ariaLabel=title;
					return option;
				}));
				entries=samples;
			}
			const index=entries.findIndex(([key])=>key===choice);
			if(index<1) choice=''; // Follow the latest.
			const pos=Math.max(index,0),selected=entries[pos];
			if(field.value!==selected[0]) field.value=selected[0];
			if(field.title!==selected[2]) field.title=field.ariaDescription=selected[2];
			if(changed)older.hidden=newer.hidden=entries.length<2;
			older.disabled=pos===entries.length-1;
			newer.disabled=pos===0;
			if(basis.value!==scope) basis.value=scope;
			write(box.firstChild,tr`模型与档位 · ${fmt(data.changeCount)} 次变化 · 整个会话`);
			const c=changes[changes.length-1-pos];
			const current=JSON.stringify([c,scope,prefs.speed,data.changeCount>changes.length,changes.length]);
			if(last===current) return;
			last=current;
			const more=result.querySelector('[data-panel=metrics]');
			const focused=more?.firstChild===root.activeElement;
			if(more) opened.set('metrics',more.open);
			result.replaceChildren();
			diagnose(result,c);
			if(data.changeCount>changes.length) note(result,tr`可选择最近 ${changes.length} 次切换。`);
			if(focused) result.querySelector('summary').focus({preventScroll:true});
		}
		field.onblur=()=>{if(waiting && box.isConnected) queueMicrotask(()=>{if(box.isConnected) draw();});};
		field.onchange=basis.onchange=e=>{
			if(!box.isConnected) return;
			if(e.isTrusted) {
				if(e.target===field) choice=field.value;
				else scope=basis.value;
			}
			paint(value.modelCache,true);
		};
		return {box,paint};
	}

	function settingsPage(pane,data) {
		const header=element(pane,'div','mc-note',tr`设置变化 ${fmt(data.settingCount)} 次 · 最近 ${fmt(data.settings.length)} 条记录`);
		infoDisclosure(header,pane,tr('设置记录说明'),tr('相同设置连续出现时保留首次时间。只匹配本条设置至下次变化间的请求模型。单次响应没有独立的思考档位。'));
		if (!data.settings.length) note(pane,tr('未读到带时间的设置记录。'));
		for (const r of data.settings.slice().reverse()) {
			const item=element(pane,'div','mc-log');
			const line=element(item,'div','mc-top');
			element(line,'strong',null,label(r));
			element(line,'span',null,kinds[r.kind] || tr('首次或信息补充'));
			const source=(r.source==='turn'?tr('轮次'):tr('会话'))+(r.scoped?'':tr('（归属受限）'));
			element(item,'span',null,tr`${source}设置 ${when(r.at)}`);
			element(item,'span',null,r.observedAt?tr`同模型首次请求 ${when(r.observedAt)}`:tr('未观测到同模型请求'));
		}
	}
	function paintSettings(data) {
		const log=settingsLog;
		if(!log?.box.open) return;
		const key=JSON.stringify([data.settingCount,data.settings]);
		if(log.key===key) return;
		log.key=key;
		log.body.replaceChildren();
		settingsPage(log.body,data);
	}
	function clear() {
		for(const box of pane.querySelectorAll('details')) opened.set(box.dataset.panel,box.open);
		pane.replaceChildren();
		comparison=settingsLog=null;
	}
	function render(enabled) {
		if (standalone) {
			standalone.hidden=!enabled;
			standalone.ariaPressed=String(view==='stats');
		}
		const data=value?.modelCache;
		const key=generation+'/'+epoch+'/'+id;
		if (!enabled || binding!==key || !id || !data) {
			clear();
			opened.clear();
			binding=key;
			choice='';
			scope='usage';
		}
		pane.hidden=!enabled || view!=='stats' || panel.hidden || editing ||
			(center?.opened() && !center.sessionView('model')) || !!content.querySelector('.pt-preview');
		const stats=content.querySelector('.pt-stats');
		if (stats && stats.nextElementSibling!==pane) stats.after(pane);
		if (pane.hidden) {
			if (pane.childElementCount) clear();
			return;
		}
		const separate=!prefs.localStats || center?.opened();
		if (!id || !data) {
			if (separate) element(pane,'p','mc-note mc-empty',id?tr('等待本会话的模型记录。'):tr('尚未识别本地会话。'));
			return;
		}
		if(data.changes.length) {
			pane.querySelector('.mc-empty')?.remove();
			comparison??=createComparison();
			comparison.paint(data);
		} else {
			comparison?.box.remove();
			comparison=null;
			if(separate || data.settingCount) {
				const empty=pane.querySelector('.mc-empty')||element(pane,'p','mc-note mc-empty');
				write(empty,tr('暂无模型或档位切换'));
				if(empty!==pane.firstChild && !empty.previousElementSibling?.matches('.mc-status')) pane.prepend(empty);
			} else pane.querySelector('.mc-empty')?.remove();
		}
		if(data.settings.length) {
			if(!settingsLog) {
				const box=section(pane,'settings',tr('设置记录与诊断 · 整个会话'));
				settingsLog={box,body:element(box,'div')};
			}
			paintSettings(data);
		} else {
			settingsLog?.box.remove();
			settingsLog=null;
		}
		const warnings=separate && [data.branch?tr('分支会话，仅计明确归属的请求'):'',data.child?tr('子会话'):'',
			data.excluded?tr`已排除 ${fmt(data.excluded)} 条（含冲突 ${fmt(data.conflicts)} 条）`:'',
			data.unplaced?tr`时间或记录缺失 ${fmt(data.unplaced)} 条`:''].filter(Boolean).join(' · ');
		const warning=pane.querySelector('.mc-status');
		if(warnings) {
			const status=warning||element(pane,'p','mc-status mc-note');
			write(status,warnings);
			if(status!==pane.firstChild) pane.prepend(status);
		} else warning?.remove();
	}
	function openCompare() {
		if(!comparison || pane.hidden || !value?.modelCache?.changes.length) return;
		choice='';
		scope='usage';
		comparison.paint(value.modelCache,true);
		comparison.box.open=true;
		comparison.box.firstChild.focus({preventScroll:true});
		return comparison.box;
	}
	return {render,openCompare,points};
}

// The visible Request history tab owns a single bounded, in-memory snapshot.
// Never infer a route from a name mismatch or a missing response field.
function createRequestHistory(parent,refresh,copy,allowed) {
	const box=element(parent,'div','dg-requests');
	const toolbar=element(box,'div','rq-toolbar');
	const scopes=element(toolbar,'div','rq-scopes');
	const trusted=e=>e.isTrusted && !document.hidden && box.contains(e.currentTarget) &&
		e.currentTarget.checkVisibility({opacityProperty:true,visibilityProperty:true}) &&
		(scopes.contains(e.currentTarget) || allowed());
	function button(target,cls,text,action) {
		const b=element(target,'button',cls,text);
		b.onclick=e=>{if(trusted(e) && !b.disabled) action(b);};
		return b;
	}
	const thread=button(scopes,'rq-thread',tr('当前会话'),()=>refresh('thread'));
	const device=button(scopes,'rq-device',tr('本机对话'),()=>refresh('device'));
	navigateButtons(scopes,tr('请求记录'));
	const find=element(toolbar,'div','rq-find');
	const reload=button(toolbar,'rq-refresh',tr('刷新'),()=>{if(state) refresh(state.scope);});
	const filters=element(box,'div','rq-filters');
	const status=element(filters,'div','rq-status');
	status.role='status';
	const routes=element(box,'div','rq-routes');
	const help=infoDisclosure(toolbar,box,tr('用量记录说明'),tr('请求模型来自用量记录，不代表服务端实际使用的模型。')+
		' '+tr('仅记录连接期间收到的改道通知。')+' '+tr('切换报表不更改预算或月费的金额与币种。'));
	const pricing=element(filters,'div','rq-price');
	const units=element(pricing,'div','rq-scopes rq-currency');
	navigateButtons(units,tr('API 估算币种'));
	const hint=element(pricing,'span');
	hint.id='rq-price-hint';
	for(const [key,label] of [['CNY',tr('人民币')],['USD',tr('美元')]]) {
		const b=button(units,'',key,()=>{
			reconcile();
			if(!allowed() || !state?.report || state.busy || b.disabled || !visible(b) ||
					!units.contains(b) || prefs.currency===key || options.blocked ||
					!options.choices.currency?.includes(key)) return;
			prefs.currency=key;
			changed();
			if(state) render(state);
		});
		b.dataset.unit=key;
		b.ariaLabel=label;
		b.setAttribute('aria-describedby',hint.id);
	}
	const order=element(filters,'div','rq-order');
	const caption=element(order,'span','rq-count');
	caption.setAttribute('aria-live','polite');
	const pager=element(filters,'div','rq-pager');
	const table=element(box,'div','rq-list');
	const prev=button(pager,'rq-prev',tr('上一页'),()=>move(-1));
	const pageText=element(pager,'span');
	const next=button(pager,'rq-next',tr('下一页'),()=>move(1));
	const date=new Intl.DateTimeFormat(uiLocale,{month:'2-digit',day:'2-digit'});
	const time=new Intl.DateTimeFormat(uiLocale,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
	const when=(at,format=time)=>Number.isFinite(Date.parse(at))?format.format(new Date(at)):'—';
	const checks={
		route:r=>!!r.route,
		server:r=>r.server && r.model && r.server!==r.model,
		configured:r=>r.configured && r.model && r.configured!==r.model,
		fingerprint:r=>!!r.fingerprint
	};
	const labels={route:tr('同轮改道通知'),server:tr('返回名不同'),configured:tr('配置名不同'),fingerprint:tr('有后端指纹')};
	const records=new WeakMap();
	let state,page=0,opened,model='',evidence='',currency,query='',agents=false,
		sort='time',desc=true,size=12,refocus=false;
	function firstPage() {
		page=0;
		list();
	}
	function picker(target,cls,name,value,change) {
		const select=element(target,'select',cls);
		select.ariaLabel=name;
		select.onchange=e=>{
			if(!trusted(e)) {select.value=value();return;}
			change(select.value);
			firstPage();
		};
		return select;
	}
	const search=element(find,'input','rq-search');
	search.type='search';
	search.autocomplete='off';
	search.spellcheck=false;
	search.maxLength=100;
	search.oninput=e=>{
		if(!trusted(e)) {search.value=query;return;}
		query=search.value;
		firstPage();
	};
	const models=picker(find,'rq-model',tr('请求模型'),()=>model,v=>{model=v;});
	const match=picker(find,'rq-evidence',tr('按模型信息筛选'),()=>evidence,v=>{evidence=v;});
	const label=element(find,'label');
	const only=element(label,'input','rq-agents');
	only.type='checkbox';
	only.role='switch';
	element(label,'span',null,tr('仅子智能体'));
	label.addEventListener('click',e=>{if(!trusted(e)) e.preventDefault();},true);
	only.onchange=e=>{
		if(!trusted(e)) {only.checked=agents;return;}
		agents=only.checked;
		firstPage();
	};
	function resetFilters() {
		model=evidence=query=search.value='';
		agents=only.checked=false;
		page=0;
	}
	const clearFilter=button(find,'rq-clear',tr('清空筛选'),()=>{
		resetFilters();
		list();
		search.focus({preventScroll:true});
	});
	const by=picker(order,'rq-sort',tr('排序方式'),()=>sort,v=>{sort=v;});
	for(const [key,name] of [['time',tr('记录时间')],['cost',tr('费用')],['input',tr('输入')],['rate',tr('缓存命中率')]])
		element(by,'option',null,name).value=key;
	const direction=button(order,'rq-direction','',()=>{desc=!desc;firstPage();});
	const limit=picker(order,'rq-size',tr('每页条数'),()=>size,v=>{size=Number(v);});
	for(const n of [12,25,50]) element(limit,'option',null,tr`每页 ${n} 条`).value=n;
	const cost=r=>priceText(r.usd,state.report.pricing);

	// Use all pages for the selected model. Filtering by evidence itself must
	// not remove the user's other choices. Clear a stale filter on refresh.
	function evidenceOptions(rows) {
		const keys=Object.keys(checks).filter(key=>rows.some(checks[key]));
		if(evidence && !keys.includes(evidence)) {evidence='';page=0;}
		match.hidden=!keys.length;
		match.replaceChildren();
		if(!keys.length) return;
		element(match,'option',null,tr('全部记录')).value='';
		for(const key of keys) element(match,'option',null,labels[key]).value=key;
		match.value=evidence;
	}

	function focusRow(row) {
		row.focus({preventScroll:true});
		row.scrollIntoView({block:'nearest',behavior:'instant'});
	}
	box.addEventListener('keydown',e=>{
		if(!e.isTrusted || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing ||
				!allowed() || !state?.report) return;
		const row=e.target.closest('.rq-row');
		if(!row && !(e.target===search && (e.key==='Enter'||e.key==='ArrowDown')))return;
		const rows=[...table.querySelectorAll('.rq-row')];
		const at=rows.indexOf(row);
		const next=!row?rows[0]:({ArrowDown:rows[at+1],ArrowUp:rows[at-1],Home:rows[0],End:rows.at(-1)})[e.key];
		if(!next)return;
		e.preventDefault();e.stopPropagation();
		focusRow(next);
	});
	function dismiss(e) {
		if(!opened || !e.isTrusted || !allowed() || !e.composedPath().some(n=>n===opened || n===opened.nextElementSibling))return false;
		const row=opened;
		toggle(row);
		focusRow(row);
		return true;
	}
	function move(step) {
		page+=step;
		list();
		const first=table.querySelector('.rq-row');
		first?.focus({preventScroll:true});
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
		const detail=element(table,'div','rq-detail');
		row.after(detail);
		const grid=element(detail,'dl');
		function field(name,value) {
			if(value==null || value==='' || value==='—') return;
			const pair=element(grid,'div');
			element(pair,'dt',null,name);
			element(pair,'dd',null,value);
		}
		const sameName=r.model && r.configured===r.model && r.model===r.server;
		if(sameName)field(tr('配置、请求与返回同名'),r.model);
		else field(tr('本轮配置模型'),r.configured);
		if(state.report.batch!=null)field(tr('用量推理档位'),r.effort||tr('未知'));
		else field(tr('本轮推理档位'),r.effort);
		if(!sameName) {
			field(tr('请求模型'),r.model);
			field(tr('返回模型'),r.server);
		}
		field(tr('后端指纹'),r.fingerprint);
		field(labels.route,r.route?r.route.from+' → '+r.route.to:null);
		field(tr('输入'),fmt(r.input));
		field(tr('缓存读取'),fmt(r.cached));
		field(tr('输出'),fmt(r.output));
		field(tr('其中推理'),fmt(r.reasoning));
		field(tr('Token 合计'),fmt(r.total));
		field(tr('API 估算'),cost(r));
		const rules=[];
		if(r.fingerprint) {
			rules.push(tr('system_fingerprint 反映后端配置，不能验证模型身份。'));
		}
		if(checks.server(r) || checks.configured(r)) {
			rules.push(tr('不同名称可能来自模型别名或版本快照，单凭名称无法确认改道。'));
		}
		if(r.route) {
			rules.push(tr('model/rerouted 通知对应整轮，无法定位单个请求。'));
		}
		const share=element(detail,'div','rq-share');
		if(rules.length) infoDisclosure(share,detail,tr('模型证据说明'),rules.join('\n'),{open,title:''});
		const send=button(share,'rq-copy',tr('复制本条 JSON'),b=>{
			if(state && !state.busy && opened===row && row.nextElementSibling===detail) copy(r,b);
		});
		send.disabled=state.busy;
		element(share,'span','rq-copy-status').role='status';
		const warning=element(share,'span',null,tr('单条统计 · UTC · USD · 剪贴板可能留存'));
		warning.id='rq-copy-hint';
		send.setAttribute('aria-describedby',warning.id);
	}
	function record(r,{identity,cache:showCache,cost:showCost}) {
		const b=button(table,'rq-row rq-grid','',row=>toggle(row,r));
		records.set(b,r);
		b.ariaExpanded='false';
		const stamp=element(b,'span','rq-time',when(r.at));
		element(stamp,'small',null,when(r.at,date));
		stamp.title=new Date(r.at).toLocaleString(uiLocale);
		if(identity) {
			const info=element(b,'span','rq-identity');
			const name=r.model||tr('模型未知');
			element(info,'strong',null,name).title=name;
			if(r.server && r.server!==r.model) element(info,'small','rq-return','↳ '+r.server).title=r.server;
			const flags=element(info,'span','rq-flags');
			if(r.agent) element(flags,'small',null,tr('子智能体请求'));
			for(const [key,test] of Object.entries(checks))
				if(test(r)) element(flags,'small','rq-'+key+'-flag',labels[key]);
		}
		function metric(cls,label,text) {
			const cell=element(b,'span',cls,text);
			cell.dataset.label=label;
			cell.ariaLabel=label+' '+text;
			return cell;
		}
		metric('rq-input',tr('输入'),fmt(r.input));
		const cache=showCache && metric('rq-cache',tr('缓存读取'),fmt(r.cached));
		if(r.cached!=null && r.input>0) {
			const pct=(100*r.cached/r.input).toFixed(1)+'%';
			element(cache,'small',null,pct);
			cache.title=tr('缓存命中率')+' '+pct;
			cache.ariaLabel=tr('缓存读取')+' '+fmt(r.cached)+' · '+cache.title;
		}
		metric('rq-output',tr('输出'),fmt(r.output));
		if(showCost) metric('rq-cost',tr('API 估算'),cost(r));
		return b;
	}

	// A response has no public ID. Never use an array position or timestamps
	// alone to carry a selection between snapshots, even across page changes.
	function resolve(row,prior,rows) {
		const old=records.get(row);
		if(!old || !prior) return;
		if(prior===rows) return old;
		const same=r=>['at','model','server','agent','configured','effort','fingerprint',
			'input','cached','output','reasoning','total','usd'].every(k=>r[k]===old[k]) &&
			['at','from','to'].every(k=>r.route?.[k]===old.route?.[k]);
		const found=rows.filter(same);
		if(found.length===1 && prior.filter(same).length===1) return found[0];
	}
	function sortValue(r) {
		if(sort==='time') return Date.parse(r.at);
		if(sort==='cost') return r.usd;
		if(sort==='input') return r.input;
		if(r.input>0 && r.cached!=null) return r.cached/r.input;
	}
	function syncOrder() {
		by.value=sort;
		limit.value=size;
		direction.dataset.direction=desc?'desc':'asc';
		direction.textContent=desc?'↓ '+tr('降序'):'↑ '+tr('升序');
	}
	function list(prior) {
		syncOrder();
		models.value=model;
		const rows=state.report.rows;
		const focus=root.activeElement,inside=table.contains(focus);
		const headerFocus=inside && focus.dataset.sort;
		const keep=resolve(opened,prior,rows);
		const restore=inside && resolve(focus.closest('.rq-row')||opened,prior,rows);
		const info=!!table.querySelector('.pt-info[aria-expanded=true]');
		opened=null;
		table.replaceChildren();
		const selected=model?rows.filter(r=>r.model===model):rows;
		evidenceOptions(selected);
		clearFilter.hidden=!model && !evidence && !query && !agents;
		const term=query.trim().toLowerCase();
		const filtered=selected.filter(r=>(!evidence || checks[evidence](r)) && (!agents || r.agent) &&
			(!term || [r.model,r.server,r.fingerprint].some(s=>s?.toLowerCase().includes(term))));
		const rate=filtered.some(r=>r.cached!=null && r.input>0),priced=filtered.some(r=>cost(r)!=='—');
		for(const item of by.options) {
			item.hidden=item.disabled=item.value==='cost'?!priced:item.value==='rate'?!rate:false;
			if(filtered.length && item.hidden && sort===item.value){sort='time';syncOrder();}
		}
		// Sort the filtered copy. Keep original order for ties and gaps last both ways.
		filtered.sort((a,b)=>{
			const x=sortValue(a),y=sortValue(b);
			return Number.isFinite(x) && Number.isFinite(y)?(desc?y-x:x-y):Number.isFinite(y)-Number.isFinite(x);
		});
		// A newly logged response can push the selected row onto another page.
		const at=filtered.indexOf(restore||keep);
		if(at>=0) page=Math.floor(at/size);
		const pages=Math.ceil(filtered.length/size);
		page=Math.min(page,Math.max(0,pages-1));
		caption.textContent=tr`匹配 ${fmt(filtered.length)} / ${fmt(rows.length)} 条`;
		pager.hidden=pages<2;
		prev.disabled=page===0;
		next.disabled=page+1>=pages;
		pageText.textContent=pages?(page+1)+' / '+pages:'';
		if(!filtered.length) {
			element(table,'div','pt-empty',tr('无匹配记录'));
			if(inside) search.focus({preventScroll:true});
			return;
		}
		const columns={identity:filtered.some(r=>r.model || r.server || r.agent || r.route || r.fingerprint),
			cache:filtered.some(r=>r.cached!=null),cost:priced};
		table.classList.toggle('rq-no-identity',!columns.identity);
		table.style.setProperty('--rq-metrics',String(2+Number(columns.cache)+Number(columns.cost)));
		const header=element(table,'div','rq-head rq-grid');
		// Only expose direct sorting where the visible metric is the sort key.
		// Cache hit rate remains separate from the cached token count.
		for(let [label,key] of [[tr('记录时间'),'time'],[columns.identity && tr('请求模型')],[tr('输入'),'input'],
			[columns.cache && tr('缓存读取'),rate?'rate':null],[tr('输出')],[columns.cost && tr('API 估算'),'cost']]) {
			if(!label)continue;
			const cell=element(header,'span',null,key?null:label);
			if(!key)continue;
			if(key==='rate') {
				element(cell,'div',null,label);
				label=tr('命中率');
			}
			const b=button(cell,'rq-column',label,()=>{
				desc=sort===key?!desc:true;
				sort=key;
				firstPage();
				table.scrollIntoView({block:'start',behavior:'instant'});
			});
			b.dataset.sort=key;
			if(sort===key)b.dataset.direction=direction.dataset.direction;
			b.title=tr('排序方式')+' · '+label;
			b.ariaLabel=b.title+(sort===key?' · '+(desc?tr('降序'):tr('升序')):'');
		}
		let target;
		for(const r of filtered.slice(page*size,page*size+size)) {
			const b=record(r,columns);
			if(r===keep) toggle(b,r,info);
			if(r===restore) {
				const child=focus.matches('.pt-info')?'.pt-info':focus.matches('.rq-copy')?'.rq-copy':null;
				target=child && r===keep?b.nextElementSibling.querySelector(child):b;
			}
		}
		if(inside) {
			const column=headerFocus && [...header.querySelectorAll('button')].find(b=>b.dataset.sort===headerFocus && b.checkVisibility());
			(column||target||search).focus({preventScroll:true});
		}
	}
	function empty() {
		resetFilters();
		opened=null;
		for(const node of [caption,models,match,table,pageText,hint]) node.replaceChildren();
		table.classList.remove('rq-no-identity');
		table.style.removeProperty('--rq-metrics');
		search.placeholder='';
		search.removeAttribute('aria-label');
		label.hidden=find.hidden=pricing.hidden=order.hidden=pager.hidden=true;
	}
	function clear() {
		state=null;
		sort='time';desc=true;size=12;refocus=false;
		syncOrder();
		box.removeAttribute('aria-busy');
		status.replaceChildren();
		routes.replaceChildren();
		help.close();
		help.button.hidden=true;
		empty();
	}
	function render(nextState) {
		const {scope,peak,enabled,canThread,canDevice,busy,report,failed}=nextState;
		const permitted=enabled && (scope==='thread'?canThread:canDevice);
		if(!permitted || state?.scope!==scope || state.canDevice!==canDevice || state.canThread!==canThread) clear();
		const previous=state?.report;
		const keep=previous===report && currency===prefs.currency;
		state={scope,enabled,canThread,canDevice,busy,report:permitted?report:null,failed};
		currency=prefs.currency;
		box.ariaBusy=String(busy);
		thread.disabled=!enabled || !canThread;
		device.disabled=!enabled || !canDevice;
		thread.title=canThread?'':tr('请先打开本地对话');
		device.title=canDevice?'':tr('请在「隐私与数据」中允许跨会话读取。');
		thread.ariaPressed=String(!!permitted && scope==='thread');
		device.ariaPressed=String(!!permitted && scope==='device');
		if(busy) refocus=root.activeElement===reload;
		reload.disabled=!permitted || busy || !!peak?.blocked;
		if(!busy && refocus) {
			refocus=false;
			if(!root.activeElement && allowed()) reload.focus({preventScroll:true});
		}
		const loading=tr('正在读取请求记录…');
		const message=!enabled?tr('请在「功能」中开启「启用统计」「用量概览与明细」和「Token 与缓存」。'):
			!permitted?tr('请打开本地对话，或在「隐私与数据」中允许跨会话读取。'):
			peak?.blocked|| (busy?loading:!report?tr('点击刷新读取请求记录。'):failed || report.error?tr('无法读取请求记录，请稍后刷新。'):
			!report.rows?.length?report.uncovered?tr('未覆盖该时段'):tr('暂无请求记录'):'');
		const visible=permitted && report && !report.error;
		const messages=[];
		if(peak && permitted){
			const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
			for(const w of peak.windows)messages.push(exactRange({report:w,zone},tr,scope==='thread'?tr('当前会话'):tr('本机')));
			messages.push(peak.model && tr('模型 ')+peak.model,peak.effort && tr('档位 ')+peak.effort,roleName(peak.role,tr),
				peak.mixed && !peak.blocked && tr('当前会话请求不覆盖子智能体'));
		}
		messages.push(message);
		if(visible) {
			const count=report.batch??report.rows.length;
			if(report.truncated && count)messages.push(tr('最早已载入')+' '+new Date(report.oldest).toLocaleString(uiLocale));
			if(report.partial && (report.rows.length || !report.uncovered))messages.push(tr('未完整覆盖或记录有变化'));
			if(peak)messages.push(tr`钻取匹配 ${fmt(report.rows.length)} 条 · 检查最近 ${fmt(count)} 条，本次扫描共 ${fmt(report.total)} 条`);
			else if(report.total>count) messages.push(tr`仅展示最近 ${fmt(count)} 条，共 ${fmt(report.total)} 条`);
			if(scope==='device' && prefs.includeAgents && report.legacyCount>0)
				messages.push(tr`本机扫描中另有 ${fmt(report.legacyCount)} 条旧版子智能体用量缺少响应 ID，仅计入概览，不列为请求。`);
			if(report.limited || report.skipped) messages.push(tr('记录不完整'));
			if(report.skipped) messages.push(tr`已跳过 ${fmt(report.skipped)} 项`);
			if(report.at) messages.push(tr`更新于 ${when(report.at,date)} ${when(report.at)}`);
			if((busy || failed) && count) messages.push(tr('正在显示上次结果'));
		}
		if(enabled && scope==='device' && canDevice) messages.push(tr('本机统计 · 可能含多个账号'));
		const text=messages.filter(Boolean).join(' · ');
		if(status.textContent!==text)status.textContent=text;
		status.toggleAttribute('data-detail',!!(peak || message || report?.limited || report?.skipped || report?.partial || report?.legacyCount));
		help.button.hidden=!visible || !report.rows.length;
		if(help.button.hidden) help.close();
		for(const b of units.children) {
			b.disabled=!!options.blocked || busy;
			b.ariaPressed=String(b.dataset.unit===currency);
		}
		if(keep && visible && report.rows.length) {
			const send=table.querySelector('.rq-copy');
			if(send) send.disabled=busy;
			return;
		}
		routes.replaceChildren();
		if(visible && scope==='thread' && report.routes?.length) {
			element(routes,'strong',null,tr('当前会话改道通知'));
			element(routes,'div','rq-note',tr('本次连接 · 按轮记录'));
			for(const r of report.routes)
				element(routes,'div',null,when(r.at,date)+' '+when(r.at)+' · '+r.from+' → '+r.to);
		}
		if(!visible || !report.rows.length) return empty();
		find.hidden=order.hidden=false;
		const rows=report.rows;
		label.hidden=!canDevice || !prefs.includeAgents || !rows.some(r=>r.agent===true);
		if(label.hidden && agents) {
			agents=only.checked=false;
			page=0;
			if(root.activeElement===only) search.focus({preventScroll:true});
		}
		pricing.hidden=!options.choices.currency;
		if(!pricing.hidden) {
			const priced=rows.filter(r=>Number.isFinite(r.usd) && r.usd>=0).length;
			const fx=report.pricing?.fx;
			hint.textContent=[tr('API 估算'),
				!priced?tr('暂无可计价响应'):priced<rows.length?tr`已计价 ${fmt(priced)}/${fmt(rows.length)}`:'',
				currency==='CNY' && !(Number.isFinite(fx) && fx>0)?tr('暂无可用汇率'):''].filter(Boolean).join(' · ');
		}
		search.placeholder=rows.some(checks.fingerprint)?tr('搜索模型或指纹'):tr('搜索模型');
		search.ariaLabel=search.placeholder;
		const choices=[...new Set(report.rows.map(r=>r.model).filter(Boolean))].sort();
		models.hidden=!choices.length || choices.length===1 && report.rows.every(r=>r.model===choices[0]);
		if(model && (models.hidden || !choices.includes(model))) {model='';page=0;}
		models.replaceChildren();
		if(!models.hidden) {
			element(models,'option',null,tr('全部模型')).value='';
			for(const name of choices) element(models,'option',null,name).value=name;
		}
		list(previous?.rows);
	}
	function resize() {
		const f=root.activeElement;
		if(!f || !box.contains(f) || f.checkVisibility())return;
		if(f===by || f===direction)table.querySelector('[data-sort="'+sort+'"]')?.focus({preventScroll:true});
		else if(f.dataset.sort)by.focus({preventScroll:true});
	}
	return {render,clear,dismiss,resize};
}
