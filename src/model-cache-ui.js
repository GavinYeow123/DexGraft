// Model history ignores usage filters.
function createModelCache() {
	// Legacy standalone view.
	const standalone=typeof createStats!=='function' && btn(nav,'stats-tab',tr('会话统计'));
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
		const card=div(box,'mc-card');
		card.dataset.tone=color;
		const top=div(card,'mc-top');
		span(top,null,title);
		span(top,null,when(s.at));
		strong(card,'mc-model',label(s));
		const header=div(card,'mc-top'), n=hit(s[scope]);
		strong(header,'mc-rate',percent(n)).title=percent(n,2);
		span(header,null,tr('缓存命中率'));
		const track=div(card,'mc-track');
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
			// Cache reads offset input cost.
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
		const line=div(box,'mc-diff');
		const status=change==null?tr('命中率不可比'):change<0 && y===0?tr('命中率降至零'):color==='error'?tr('命中率大幅下降'):
			change>0?tr('命中率上升'):change<0?tr('命中率下降'):tr('命中率持平');
		const badge=strong(line,null,status+(change?' '+points(change):''));
		badge.dataset.tone=color;
		badge.title=tr`命中率变化 ${points(change,2)}`;
		const flags=div(box,'mc-flags');
		span(flags,null,(c.sameTurn?tr('同轮'):tr('跨轮'))+tr` · 间隔 ${since(c.intervalMs)}`);
		const flag=text=>span(flags,'mc-warning',text);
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
			const caution=span(line,'mc-warning',tr('可比性有限'));
			caution.title=tr('条件不同时，无法判断命中率变化是否由模型或档位引起。');
			line.prepend(caution);
			if(cautions>1 || c.compact || c.capacity || c.basis)badge.dataset.tone='neutral';
			else if(color==='error')badge.dataset.tone='alert';
		}
		const cards=div(box,'mc-cards');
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
		const controls=div(box,'mc-choices');
		function picker(key,title) {
			const select=element(controls,'select');
			select.dataset.mc=key;
			select.ariaLabel=select.title=title;
			return select;
		}
		const field=picker('change',tr('按请求时间选择变化'));
		function step(delta,text,title) {
			const b=btn(controls,null,text);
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
		const result=div(box,'mc-result');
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
			// Defer option changes until blur or selection.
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
		const header=div(pane,'mc-note',tr`设置变化 ${fmt(data.settingCount)} 次 · 最近 ${fmt(data.settings.length)} 条记录`);
		infoDisclosure(header,pane,tr('设置记录说明'),tr('相同设置连续出现时保留首次时间。只匹配本条设置至下次变化间的请求模型。单次响应没有独立的思考档位。'));
		if (!data.settings.length) note(pane,tr('未读到带时间的设置记录。'));
		for (const r of data.settings.slice().reverse()) {
			const item=div(pane,'mc-log');
			const line=div(item,'mc-top');
			strong(line,null,label(r));
			span(line,null,kinds[r.kind] || tr('首次或信息补充'));
			const source=(r.source==='turn'?tr('轮次'):tr('会话'))+(r.scoped?'':tr('（归属受限）'));
			span(item,null,tr`${source}设置 ${when(r.at)}`);
			span(item,null,r.observedAt?tr`同模型首次请求 ${when(r.observedAt)}`:tr('未观测到同模型请求'));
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
				settingsLog={box,body:div(box)};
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
