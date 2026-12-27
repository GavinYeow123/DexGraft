// Segment widths use the window capacity. Ranked shares use occupied tokens.
// Cache reuse has its own denominator (input in the selected scope).
function createContextUI(pop,icon) {
	const head=div(pop,'pt-pop-head dg-pop-top');
	const title=span(head,'pt-pop-title',tr('上下文窗口'));
	const main=element(pop,'section','pt-ctx-main');
	main.tabIndex=-1;
	main.ariaLabel=tr('构成');
	// Main view ends in the shortcuts. Other tabs replace it below the same controls.
	const tabs=div(pop,'pt-ctx-tabs dg-seg');
	const log=content.querySelector('.pt-compression');
	if (log) pop.append(log);
	const agents=element(pop,'section','ctx-agents');
	const tag=span(head,'pt-pop-sub');
	const blank=div(main,'pt-empty');
	const noData=element(blank,'strong'), why=span(blank);
	const pending=element(main,'p','ctx-pending',tr('压缩已完成，等待新的上下文用量。'));
	const hero=div(main,'pt-ctx-hero');
	const lead=div(hero,'ctx-lead');
	const caption=div(lead,'ctx-caption',tr('已用比例'));
	const when=span(caption);
	const method=tr('占用取最近上报，分类按消息、指令和工具的长度估算，占比以已用量为准。会话总计包含历次响应。缓存复用不会释放上下文。');
	const {button:badge,close:resetHelp,setText:explain}=infoDisclosure(caption,main,tr('查看分类估算方法'),method,
		{buttonClass:'ctx-estimate',noteClass:'ctx-explain',title:tr('查看分类估算方法')});
	const usedLine=btn(lead,'pt-ctx-used');
	usedLine.append(summary);
	usedLine.ariaDescription=tr('窗口占用趋势');
	usedLine.setAttribute('aria-controls','ctx-trend');
	const spare=div(hero,'pt-ctx-spare');
	spare.append(remaining);
	const delta=btn(spare,'pt-ctx-delta');
	let changes=false;
	delta.onclick=e=>{
		if(e.isTrusted && !delta.disabled){changes=!changes;draw();}
	};
	main.append(hint);
	const trend=div(main,'ctx-trend');
	trend.id='ctx-trend';
	const renderTrend=chart(trend,true);
	usedLine.onclick=e=>{
		if(!e.isTrusted || !visible(usedLine))return;
		usedLine.ariaExpanded=String(trend.hidden);
		renderTrend(trend.hidden?value.contextHistory:null);
		scheduleLayout();
	};
	const viz=div(main,'pt-ctx-viz');
	const bar=div(viz,'pt-ctx-bar');
	bar.setAttribute('role','img');
	const scale=div(viz,'ctx-scale');
	const ratio=span(scale,'pt-ctx-ratio');
	const thresholdLabel=span(scale,'ctx-limit');
	const action=div(viz,'pt-ctx-action');
	const warning=element(action,'strong');
	const quiet=btn(pop,'pt-copy-compact pt-copy-compact-quiet');
	const commandLabel=tr('复制 /compact');
	let attempt=0, resetTimer=0, copying=false;
	function resetCopy(){
		attempt++;
		copying=false;
		clearTimeout(resetTimer);
		delete quiet.dataset.copied;
		quiet.lastChild.textContent=commandLabel;
	}
	{
		const button=quiet;
		button.title=tr('只复制命令，不会发送或替换草稿。');
		button.ariaDescription=button.title;
		icon(button,'copy').classList.add('pt-command-copy');
		icon(button,'check',true).classList.add('pt-command-check');
		span(button,null,commandLabel).role='status';
		button.onclick=async e=>{
			const binding=epoch, thread=id;
			const allowed=()=>prefs.context && value?.paired && value.context && kind==='composer' && view==='overview' &&
				!editing && !center?.opened() && panel.matches(':popover-open') && currentPanelAction(button,binding,thread);
			if (!e.isTrusted || copying || !allowed()) return;
			resetCopy();
			const ticket=attempt;
			copying=true;
			let copied=false;
			try { await navigator.clipboard.writeText('/compact'); copied=true; }
			catch {}
			if (ticket!==attempt) return;
			copying=false;
			if (!allowed()) return;
			if (copied) button.dataset.copied='true';
			button.lastChild.textContent=copied?tr('已复制'):tr('无法访问剪贴板');
			resetTimer=setTimeout(resetCopy,1800);
		};
	}
	const legend=div(viz,'ctx-legend');
	const legendTitle=element(legend,'strong',null,tr('已用构成'));
	const basis=span(legend);
	const rows=div(viz,'pt-ctx-rows');
	rows.role='group';
	rows.ariaLabel=tr('占用构成');
	// Move between categories in their displayed rank order. Tab and native
	// summary activation still work, including when only a single row exists.
	rows.addEventListener('keydown',e=>{
		if (!e.isTrusted || e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		const row=e.target;
		if (row!==root.activeElement || !row.matches('.pt-ctx-row')) return;
		const items=[...rows.querySelectorAll('summary,.pt-ctx-row[tabindex]')];
		const i=items.indexOf(row);
		if (i<0) return;
		const move={ArrowUp:i-1,ArrowDown:i+1,Home:0,End:items.length-1}[e.key];
		if (Number.isInteger(move)) items[move]?.focus();
		else if (row.matches('summary') && (e.key==='ArrowLeft' || e.key==='ArrowRight')) {
			row.parentElement.open=e.key==='ArrowRight';
			scheduleLayout();
		} else return;
		e.preventDefault();
		e.stopPropagation();
	});
	meter.remove();
	const cache=element(main,'section','pt-step-cache');
	const cacheHead=div(cache,'pt-cache-head');
	const cacheTitle=span(cacheHead,'pt-cache-title',tr('输入缓存命中率'));
	cacheTitle.title=tr('缓存命中率按所选范围的输入 Token 计算。缓存复用不会释放上下文。');
	const modes=div(cacheHead,'ctx-switch dg-seg');
	navigateButtons(modes,tr('用量范围'));
	const modeButtons=new Map();
	let selected='', current='parts', last='', childSig='';
	const scope=()=>selected || (prefs.scope==='all'?(!value?.last && value?.thread?'thread':'last'):prefs.scope);
	for (const [key,name] of [['last',tr('本次')],['turn',tr('本轮')],['thread',tr('会话')]]) {
		const b=btn(modes,null,name);
		b.dataset.scope=key;
		b.onclick=e=>{if (e.isTrusted && selected!==key) {selected=key;draw();}};
		modeButtons.set(key,b);
	}
	const expand=btn(cache,'ctx-cache-toggle');
	expand.title=tr('缓存与消耗');
	const rate=element(expand,'strong');
	const cacheBar=span(expand,'pt-step-cache-bar');
	const hitFill=span(cacheBar,'pt-sc-hit'), newFill=span(cacheBar,'pt-sc-new');
	const base=span(expand,'ctx-cache-base');
	const cacheRows=div(cache,'pt-cache-rows');
	cacheRows.id='pt-cache-detail';
	expand.setAttribute('aria-controls',cacheRows.id);
	function expandCache(open) {
		cacheRows.hidden=!open;
		expand.ariaExpanded=String(open);
	}
	expandCache(false);
	expand.onclick=e=>{
		if (!e.isTrusted || !expand.checkVisibility() || panel.hidden) return;
		expandCache(cacheRows.hidden);
		scheduleLayout();
	};
	const cacheBadge=div(cache,'pt-cache-badge');
	const conclusion=span(cacheBadge);
	const cacheChange=infoDisclosure(cacheBadge,cache,tr('缓存变化说明'),'',{noteClass:'pt-cache-change'});
	const compare=btn(cache,'pt-cache-compare',tr('查看模型切换对比 ›'));
	compare.onclick=e=>{if (e.isTrusted) center.openModelCache();};
	function cacheRow(key,name) {
		const line=div(cacheRows,'pt-cache-row');
		span(line,'pt-dot '+key);
		span(line,'pt-cr-lbl',name);
		return {amount:span(line,'pt-cr-tok'),pct:span(line,'pt-cr-pct')};
	}
	const reused=cacheRow('hit',tr('缓存复用')), fresh=cacheRow('new',tr('未缓存输入'));
	const totalRow=div(cacheRows,'pt-cache-row pt-cr-total');
	const totalLabel=span(totalRow,'pt-cr-lbl');
	const output=span(totalRow,'pt-cr-tok');
	const total=element(totalRow,'strong','pt-cr-pct');
	const renderRecent=chart(div(cacheRows,'ctx-recent'));

	const views=new Map();
	navigateButtons(tabs,tr('上下文窗口'));
	tabs.setAttribute('role','tablist');
	for (const [key,section,name] of [['parts',main,tr('构成')],['log',log,tr('压缩')],['agents',agents,tr('子智能体')]]) {
		if (!section) continue;
		const b=btn(tabs,key==='log'?'pt-compact-pill':null);
		b.dataset.tab=key;
		b.id='pt-tab-'+key;
		section.id='pt-view-'+key;
		b.setAttribute('aria-controls',section.id);
		const label=key==='log'?span(b,null,name):b;
		if (key==='log') icon(b,'compact');
		else label.textContent=name;
		views.set(key,{b,section,name,label});
		// Arrows move focus only. Activating Parts hides its own tab.
		b.onfocus=()=>{
			if(current!=='parts')for(const tab of tabs.children)tab.tabIndex=tab===b?0:-1;
		};
		b.onclick=e=>{
			if (!e.isTrusted || current===key) return;
			current=key;
			panel.scrollTop=0;
			draw();
			if(key==='parts')main.focus({preventScroll:true});
		};
	}
	function renderTabs(only,children) {
		const c=prefs.compaction && value?.compaction;
		for (const [key,{b,name,label}] of views) {
			if (key==='parts') b.hidden=only;
			if (key==='log') {
				b.hidden=!only && !(c && (c.count || c.uncertain || c.events?.length));
				label.textContent=name+(c?.count?' '+fmt(c.count):c?.uncertain?' ?':'');
				b.title=c?.uncertain?tr('有待确认的记录'):tr('压缩记录');
			}
			if (key==='agents') {
				b.hidden=!children;
				b.textContent=name+(children?.rows.length?' '+fmt(children.rows.length):'');
				b.toggleAttribute('data-running',!!children?.rows.some(r=>r.state==='started'));
			}
		}
		const prev=views.get(current);
		const restore=prev.b.hidden && (prev.b===root.activeElement || prev.section.contains(root.activeElement));
		if (prev.b.hidden) current=only?'log':'parts';
		tabs.hidden=[...views.values()].filter(v=>!v.b.hidden).length<2;
		const links=current==='parts',focus=root.activeElement;
		const stop=tabs.contains(focus) && !focus.hidden?focus:views.get(current).b;
		tabs.setAttribute('role',links?'group':'tablist');
		if (links) views.get('parts').b.hidden=true;
		for (const [key,{b,section}] of views) {
			const on=current===key;
			if (links) {
				b.removeAttribute('role');
				b.removeAttribute('aria-selected');
			} else {
				b.setAttribute('role','tab');
				b.ariaSelected=String(on);
			}
			b.tabIndex=links || stop===b?0:-1;
			section.hidden=!on;
			if (tabs.hidden || links) {
				section.removeAttribute('role');
				section.removeAttribute('aria-labelledby');
			} else {
				section.setAttribute('role','tabpanel');
				section.setAttribute('aria-labelledby',b.id);
			}
		}
		if (restore) (tabs.hidden||links?panel:views.get(current).b).focus({preventScroll:true});
	}
	const pct=(n,d)=>Number.isSafeInteger(n) && d>0?contextPercent(100*n/d):'—';
	function amount(el,n,prefix='') {
		el.textContent=prefix+short(n);
		el.title=tokenCount(n);
	}
	const groups=[
		['tools',tr('工具与返回'),[['results',tr('工具返回')],['tools',tr('系统工具定义')],['mcp',tr('MCP 工具定义')]]],
		['messages',tr('对话消息'),[['user',tr('用户消息')],['assistant',tr('模型输出（含调用）')],['agents',tr('子智能体消息')]]],
		['instructions',tr('指令与配置'),[['system',tr('系统提示')],['developer',tr('开发者指令')],['environment',tr('运行环境')],
			['skills',tr('技能')],['rules',tr('规则')],['plugins',tr('插件')]]],
		['reasoning',tr('推理过程')],['other',tr('其他上下文')]
	];
	function breakdown(ctx,compare=false) {
		const parts=prefs.usage && value?.composition;
		if (!parts) return [];
		const count=k=>parts[k]-(compare?value.previousComposition[k]:0);
		const list=[];
		for (const [key,name,children] of groups) {
			const items=children?.map(([k,label])=>[label,count(k)]).filter(([,n])=>n);
			const n=items?items.reduce((sum,[,v])=>sum+v,0):count(key);
			if (n || compare) list.push({key,name,n,items});
		}
		return list.sort((a,b)=>Math.abs(b.n)-Math.abs(a.n));
	}
	function preview(ctx) {
		const percent=occupancy(ctx);
		const info=[tr('上下文 ')+contextPercent(percent,true),short(ctx.tokens)+' / '+short(ctx.capacity)];
		if (ctx.capacity>0) info.push(percent>100?tr('已超窗口上限'):tr('剩余 ')+short(ctx.capacity-ctx.tokens));
		const top=value.paired && breakdown(ctx)[0], hit=prefs.usage?hitRate(value.last):null;
		const extra=[];
		if (top) extra.push(top.name+' '+pct(top.n,ctx.tokens));
		if (Number.isFinite(hit)) extra.push(tr('本次缓存命中 ')+contextPercent(hit));
		if (!top && ctx.at) extra.push(tr('上报 ')+clock(ctx.at));
		const note=contextNote(value);
		if (note) extra.push(note);
		return [info.join(' · '),extra.join(' · ')].filter(Boolean).join('\n');
	}
	function highlight(k) {
		if (k) viz.dataset.hover=k; else delete viz.dataset.hover;
		for (const n of viz.querySelectorAll('[data-seg]')) n.classList.toggle('ctx-lit',n.dataset.seg===k);
	}
	const segment=node=>viz.contains(node)?node?.closest?.('[data-seg]')?.dataset.seg:null;
	viz.addEventListener('pointerover',e=>highlight(segment(e.target)||segment(root.activeElement)));
	viz.addEventListener('pointerleave',()=>highlight(segment(root.activeElement)));
	viz.addEventListener('focusin',e=>highlight(segment(e.target)));
	viz.addEventListener('focusout',e=>highlight(segment(e.relatedTarget)||viz.querySelector('[data-seg]:hover')?.dataset.seg));
	function clearParts() {
		changes=false;
		when.textContent='';
		explain(method);
		renderTrend(null);
		usedLine.ariaExpanded='false';
		last='';
		rows.replaceChildren();
		bar.replaceChildren();
		bar.removeAttribute('aria-label');
		delete hero.dataset.level;
		delete viz.dataset.hover;
		resetCopy();
		for (const el of [ratio,summary,remaining,delta,thresholdLabel,basis]) {
			el.removeAttribute('title');
			el.textContent='';
		}
		warning.textContent='';
		badge.hidden=action.hidden=quiet.hidden=spare.hidden=delta.hidden=true;
	}
	function renderParts(ctx) {
		usedLine.disabled=!(value.contextHistory?.length>1);
		const open=!usedLine.disabled && usedLine.ariaExpanded==='true';
		usedLine.ariaExpanded=String(open);
		renderTrend(open?value.contextHistory:null);
		const used=ctx.tokens, cap=ctx.capacity, percent=occupancy(ctx), rest=Math.max(0,cap-used);
		const parts=breakdown(ctx);
		const estimated=parts.length>0;
		badge.hidden=current!=='parts';
		hero.toggleAttribute('data-prior',!value.paired);
		when.textContent=ctx.at?'· '+clock(ctx.at):'';
		const ref=design?.limits?.reference();
		explain(method+' '+tr('提醒值由 DexGraft 设置，实际自动压缩点未知。')+(ref?' '+tr`自动压缩配置参考 ${tokenCount(ref)}`:''));
		const threshold=Number(prefs.compactAlert?prefs.compactAt:prefs.warn);
		const high=cap>0 && (percent>=Number(prefs.warn) || percent>=threshold);
		const reading=contextPercent(percent,true);
		summary.textContent=reading.replace(/%$/,'');
		if (reading.endsWith('%')) element(summary,'small',null,'%');
		summary.title=ratio.title=(Number.isFinite(percent)?reading+' · ':'')+fmt(used)+' / '+tokenCount(cap);
		delta.hidden=!(cap>0 && value.paired && (!ctx.quality || ctx.quality==='paired') && Number.isSafeInteger(ctx.delta));
		delta.disabled=delta.hidden || !estimated || !value.previousComposition;
		if (delta.disabled) changes=false;
		delta.ariaPressed=String(changes);
		delta.textContent=delta.hidden?'':tr`较上次 ${(ctx.delta>0?'+':'')+fmt(ctx.delta)}`;
		delta.title=delta.hidden?'':delta.disabled?tr('与上一次配对响应相比，当前窗口占用的 Token 变化。'):
			changes?tr('已用构成'):tr('本次变化');
		delta.ariaDescription=delta.title;
		if(!delta.hidden)ratio.title+=' · '+delta.textContent;
		ratio.textContent=short(used)+' / '+tokenCount(cap,short);
		spare.hidden=remaining.hidden=!(cap>0);
		remaining.textContent=used>cap?tr('已超窗口上限'):tr('剩余 ')+short(rest);
		remaining.title=cap>0?tokenCount(rest):'';
		hero.dataset.level=percent>=Number(prefs.critical)?'critical':high?'warn':'';
		action.hidden=!(high && value.paired);
		quiet.hidden=!value.paired || !!options.blocked;
		if (quiet.hidden) resetCopy();
		quiet.toggleAttribute('data-high',high);
		if (!action.hidden) {
			const top=parts[0];
			const condition=percent>100?tr('已超窗口上限'):percent>=Number(prefs.critical)?tr('上下文即将满载'):tr('空间偏紧');
			warning.textContent=condition+(top?' · '+top.name+' '+pct(top.n,used):'');
			warning.title=tr('建议发送 /compact 或新开会话继续');
		}
		if (!estimated) {
			const u=prefs.usage && value.paired?value.last:null;
			if (Number.isSafeInteger(u?.input) && Number.isSafeInteger(u?.output) &&
				u.input+u.output===used && (u.reasoning??0)<=u.output) {
				if (u.input) parts.push({key:'input',name:tr('输入'),n:u.input});
				const reasoning=u.reasoning??0;
				if (u.output>reasoning) parts.push({key:'output',name:u.reasoning==null?tr('输出（含推理）'):tr('输出'),n:u.output-reasoning});
				if (reasoning) parts.push({key:'reasoning',name:tr('推理过程'),n:reasoning});
				parts.sort((a,b)=>b.n-a.n);
			} else parts.push({key:'used',name:tr('已占上下文'),n:used});
		}
		if (cap>used) parts.push({key:'free',name:tr('剩余空间'),n:rest});
		const diff=changes && breakdown(ctx,true);
		const signature=JSON.stringify([cap,used,parts,threshold,prefs.compactAlert,prefs.usage,reading,value.compositionUncertain,diff,value.paired]);
		if (last===signature) return;
		last=signature;
		const opened=new Set([...rows.querySelectorAll('details[open]')].map(el=>el.dataset.group));
		const focus=segment(root.activeElement);
		bar.replaceChildren();
		rows.replaceChildren();
		bar.hidden=!(cap>0);
		bar.ariaLabel=tr`上下文窗口，已使用 ${reading}`;
		const detailed=parts.some(p=>p.key!=='used' && p.key!=='free');
		rows.hidden=legendTitle.hidden=!detailed;
		legend.hidden=!prefs.usage;
		legendTitle.textContent=changes?tr('本次变化'):tr('已用构成');
		basis.textContent=changes?tr('估算 · 净变化'):!detailed?tr('暂无可靠的分类明细'):estimated?tr('估算 · 占已用量')+
			(value.compositionUncertain?' · '+tr('部分来源无法确定'):''):tr('上报 · 占已用量');
		thresholdLabel.hidden=!(cap>0 && threshold>0 && threshold<=100 && value.paired);
		thresholdLabel.textContent=thresholdLabel.hidden?'':prefs.compactAlert?tr`${threshold}% 提醒`:tr`${threshold}% 预警`;
		if(!thresholdLabel.hidden && prefs.compactAlert){
			const left=Math.ceil(cap*threshold/100)-used;
			thresholdLabel.append(' · '+(left>0?tr`还差 ${tokenCount(left)}`:tr('已达到')));
		}
		function createRow(parent,tag,name,n,key,tone) {
			const row=element(parent,tag,'pt-ctx-row');
			row.dataset.seg=key;
			const square=span(row,'pt-ctx-sw');
			if (tone) square.style.background=tone;
			span(row,'pt-ctx-rlbl',name).title=name;
			if(changes)span(row,'pt-ctx-rpct',(n>0?'+':'')+fmt(n)).title=tokenCount(n);
			else{
				amount(span(row,'pt-ctx-rtok'),n);
				if(n!==used)span(row,'pt-ctx-rpct',pct(n,used));
			}
			return row;
		}
		rows.toggleAttribute('data-changes',changes);
		for (const {key,name,n,items} of parts) {
			const tone='var(--ctx-'+key+',var(--accent))';
			const tip=[name+' · '+tokenCount(n)+' · '+pct(n,key==='free'||key==='used'?cap:used),
				...(items||[]).map(([label,v])=>label+' · '+tokenCount(v))].join('\n');
			if (cap>0 && n>0) {
				const seg=span(bar,'pt-ctx-seg');
				seg.dataset.seg=key;
				seg.style.width=100*n/Math.max(cap,used)+'%';
				seg.style.background=tone;
				seg.title=tip;
			}
		}
		for(const {key,name,n,items} of diff||parts){
			if (key==='free' || key==='used') continue;
			const tone='var(--ctx-'+key+',var(--accent))';
			const tip=changes?name+' · '+tokenCount(n):bar.querySelector('[data-seg="'+key+'"]')?.title || name+' · '+tokenCount(n);
			if (items?.length>1) {
				const more=element(rows,'details','ctx-group');
				more.dataset.group=key;
				more.open=opened.has(key);
				createRow(more,'summary',name,n,key,tone).title=tip;
				for (const [label,v] of items) createRow(more,'div',label,v,key).title=label+' · '+tokenCount(v);
			} else {
				const row=createRow(rows,'div',name,n,key,tone);
				row.title=tip;
				row.tabIndex=0;
				row.role='group';
				row.ariaLabel=tip;
			}
		}
		if (!thresholdLabel.hidden) {
			const mark=span(bar,'pt-ctx-mark');
			mark.style.left=threshold+'%';
			thresholdLabel.title=mark.title=(prefs.compactAlert?tr('自定义提醒 '):tr('自定义预警 '))+threshold+'%';
			bar.ariaLabel+=' · '+thresholdLabel.textContent;
		}
		if (focus) {
			const targetRow=rows.querySelector('.pt-ctx-row[data-seg="'+focus+'"]');
			(targetRow || panel).focus({preventScroll:true});
		}
		highlight(segment(root.activeElement)||viz.querySelector('[data-seg]:hover')?.dataset.seg);
	}
	// Keep an explicitly selected report, never its sliding column index.
	function chart(box,line=false) {
		let key,pin;
		return data=>{
			const next=JSON.stringify(data||[]);
			if(key===next)return;
			key=next;
			const focus=box.contains(root.activeElement), n=data?.length;
			box.replaceChildren();
			box.hidden=!(n>1 && (line || data.every(r=>Number.isSafeInteger(r.total) && r.total>=0)));
			if(box.hidden){pin=null;return;}
			if(line)element(box,'strong',null,tr('窗口占用趋势')+' · '+tr`近 ${n} 次上报`);
			const label=span(box), plot=div(box), dots=[], readings=[], values=data.map(r=>line?occupancy(r):r.total);
			const peak=Math.max(line?100:1,...values);
			let path='';
			plot.role='group';
			plot.ariaLabel=line?tr('窗口占用趋势'):tr('最近响应的 Token 用量，按时间顺序为 ')+values.join(tr('、'));
			function select(i,move) {
				pin=data[i].at;
				dots.forEach((b,j)=>{
					b.tabIndex=i===j?0:-1;
					b.ariaPressed=String(i===j);
				});
				label.textContent=readings[i];
				if(move)dots[i].focus(noScroll);
			}
			data.forEach((r,i)=>{
				const b=btn(plot), mark=element(b,'i'), h=100*values[i]/peak;
				dots.push(b);
				const info=[r.at?clock(r.at):'#'+(i+1)];
				if(line){
					const y=90-.8*h, reason={compact:tr('已压缩'),model:tr('模型变化'),capacity:tr('窗口容量变化'),
						basis:tr('推理统计口径变化'),gap:tr('采样中断，无法比较')}[r.break];
					path+=(i && !reason?'L':'M')+(i+.5)+' '+y;
					mark.style.top=y+'%';
					if(reason)b.className='gap';
					const d=i?r.tokens-data[i-1].tokens:0;
					info.push(contextPercent(values[i],true),fmt(r.tokens)+' / '+fmt(r.capacity),
						tr('剩余 ')+fmt(Math.max(0,r.capacity-r.tokens)),reason || (i?'Δ '+(d>0?'+':'')+fmt(d):''));
				}else{
					mark.style.height=h+'%';
					info.push(r.at?tokenCount(r.total):short(r.total));
					if(r.input!=null)info.push(tr('输入 ')+fmt(r.input),tr('缓存 ')+fmt(r.cached));
				}
				readings[i]=info.filter(Boolean).join(' · ');
				b.title=b.ariaLabel=readings[i]+(line || r.at?'':' · '+tokenCount(r.total));
				b.onclick=b.onkeydown=e=>{
					if(!e.isTrusted || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.isComposing)return;
					const j=e.type==='click'?i:menuIndex(e.key,i,n);
					if(!Number.isInteger(j))return;
					e.preventDefault();
					e.stopPropagation();
					select(j,true);
					scheduleLayout();
				};
			});
			if(line)svgElement(svgElement(plot,'svg',{viewBox:'0 0 '+n+' 100',preserveAspectRatio:'none','aria-hidden':true}),'path',{d:path});
			const at=pin?data.findIndex(r=>r.at===pin):-1;
			select(at<0?n-1:at,focus);
			if(at<0){
				pin=null;
				if(!line && !focus)label.textContent=tr('近 ')+n+tr(' 次响应');
			}
		};
	}
	function clearChange(){
		cacheBadge.hidden=true;
		cacheBadge.title=conclusion.textContent='';
		cacheChange.close();
		cacheChange.setText('');
	}
	function renderCache(show,high) {
		cache.hidden=!show;
		compare.hidden=true;
		if (!show) {
			hitFill.style.width=newFill.style.width='';
			expandCache(false);
			rate.textContent=base.textContent=base.title='';
			expand.removeAttribute('aria-label');
			clearChange();
			for (const el of [reused.amount,reused.pct,fresh.amount,fresh.pct,output,total]) el.title=el.textContent='';
			renderRecent(null);
			return;
		}
		const frame=scope(), u=value[frame], hit=hitRate(u);
		for (const [key,b] of modeButtons) {
			b.disabled=!value[key] && frame!==key;
			b.ariaPressed=String(frame===key);
		}
		rate.textContent=contextPercent(hit);
		base.textContent=short(u?.cached)+' / '+short(u?.input);
		base.title=fmt(u?.cached)+' / '+fmt(u?.input);
		expand.ariaLabel=cacheTitle.textContent+' '+rate.textContent+' · '+base.title+' · '+expand.title;
		cacheBar.hidden=!(u?.input>0 && Number.isFinite(hit));
		if (cacheBar.hidden) hitFill.style.width=newFill.style.width='';
		else {
			const width=Math.max(0,Math.min(100,hit));
			hitFill.style.width=width+'%';
			newFill.style.width=100-width+'%';
		}
		amount(reused.amount,u?.cached);
		reused.pct.textContent=contextPercent(hit);
		amount(fresh.amount,u?.nonCached);
		fresh.pct.textContent=Number.isFinite(hit)?contextPercent(Math.max(0,100-hit)):'—';
		totalLabel.textContent=({last:tr('本次总计'),turn:tr('本轮总计'),thread:tr('会话总计')})[frame];
		amount(output,u?.output,tr('输出 '));
		amount(total,u?.total);
		renderRecent(frame==='thread'?value.recentResponses:null);
		const change=value.cacheDrop??value.cacheGrowth;
		cacheBadge.hidden=frame!=='last' || !change;
		if (cacheBadge.hidden) clearChange();
		else {
			const {prevCached:a,cached:b,prevHitPct,hitPct,nonCached}=change;
			const known=Number.isSafeInteger(a) && Number.isSafeInteger(b);
			cacheBadge.dataset.neutral=String(!known || b>=a);
			const label=!known?tr('最近命中率下降'):b>=a?tr('输入增加，复用量')+(b===a?tr('持平'):tr('上升')):
				b===0?tr('本次未命中缓存'):tr('缓存复用量骤降');
			const rateLabel=known?tr`命中率 ${contextPercent(prevHitPct)} → ${contextPercent(hitPct)}`:contextPercent(prevHitPct)+' → '+contextPercent(hitPct);
			// One prominent warning at a time. Keep the change and comparison reachable.
			cacheBadge.toggleAttribute('data-quiet',high);
			conclusion.textContent=high?rateLabel:label+' · '+rateLabel;
			const notes=[];
			if (value.cacheDrop) {
				compare.hidden=!(center && prefs.modelCache && value.modelCache?.changes?.length);
				const ctx=prefs.context && value.paired && value.context, top=ctx && breakdown(ctx)[0];
				notes.push(tr('可检查模型切换、上下文改写或较长间隔'));
				if (top) notes.push(top.name+' '+pct(top.n,ctx.tokens)+tr(' · 换任务时可新开会话'));
			}
			cacheBadge.title=tr('最近两次响应命中率 ')+prevHitPct+'% → '+hitPct+'%'+
				(known?tr(' · 缓存读取 ')+fmt(a)+' → '+tokenCount(b):'')+tr(' · 未缓存 ')+tokenCount(nonCached);
			cacheChange.setText([high?label:'',cacheBadge.title,...notes].filter(Boolean).join('\n'));
		}
	}
	const rowKeys=new WeakMap();
	function renderAgents(data) {
		const style=[prefs.speed,prefs.localStats,prefs.warn,prefs.critical,prefs.currency,value?.pricing?.fx];
		const sig=JSON.stringify([data,style]);
		if (sig===childSig) return;
		childSig=sig;
		if (!data) { agents.replaceChildren();return; }
		const focused=agents.contains(root.activeElement)?root.activeElement?.closest('[data-slot]')?.dataset.slot:null;
		const prior=new Map([...agents.querySelectorAll('[data-slot]')].map(el=>[el.dataset.slot,el]));
		const existing=!data.pending && !data.locked && agents.querySelector('.ctx-list');
		if (!existing) agents.replaceChildren();
		let header=agents.querySelector('.ctx-agents-head');
		if (!header) {
			header=div(agents,'ctx-agents-head');
			span(header,'ctx-bot').ariaHidden='true';
			span(header,null,tr('直接子智能体'));
			element(header,'b');
			if (!data.locked && !data.pending) infoDisclosure(header,agents,tr('子智能体核实规则'),
				tr('各子智能体独立统计，累计用量不并入主窗口。状态为最近一次记录。')+'\n'+
				tr('最多检查 12 个，运行中优先，跳过无法核实的记录。'));
		}
		const count=header.querySelector('b');
		count.hidden=!data.rows.length;
		count.textContent=data.rows.length?String(data.rows.length):'';
		header.querySelector('.ctx-running')?.remove();
		const running=data.rows.filter(r=>r.state==='started').length;
		if (running) span(header,'ctx-state ctx-running',tr`${fmt(running)} 个运行中`).dataset.state='started';
		const note=agents.querySelector('.ctx-agent-note')||element(agents,'p','hint ctx-agent-note');
		note.role='status';
		if (data.locked) {
			note.textContent=policy.history?tr('已关闭「包含子智能体」。'):tr('跨会话读取已关闭，无法查看子智能体窗口。');
			const link=btn(agents,'pt-agent-permission',policy.history?tr('打开功能设置'):tr('前往隐私设置 ›'));
			link.onclick=e=>{if(e.isTrusted) openAgentSettings();};
			return;
		}
		if (data.pending) {
			note.textContent=tr('正在读取子智能体用量…');
			div(agents,'ctx-agent-loading').ariaHidden='true';
			return;
		}
		const message=!data.rows.length && !data.omitted?tr('尚无直接子智能体记录。'):'';
		note.hidden=!message;
		if (note.textContent!==message) note.textContent=message;
		const list=existing||div(agents,'ctx-list');
		const states={started:tr('运行中'),waiting:tr('等待中'),completed:tr('已完成'),aborted:tr('已中断'),failed:tr('失败')};
		const active=r=>r.state==='started' || r.state==='waiting';
		const sorted=[...data.rows].sort((a,b)=>Number(active(b))-Number(active(a)));
		sorted.forEach((r,i)=>{
			const key=JSON.stringify([r,style,r.name?null:i]);
			const at=list.children[i];
			const old=r.slot?prior.get(String(r.slot)):at?.dataset.slot?null:at;
			if (old && rowKeys.get(old)===key) {
				if (old!==at) list.insertBefore(old,at||null);
				return;
			}
			const expand=Number.isSafeInteger(r.responses) && r.responses>0;
			const item=element(list,expand?'details':'article','ctx-child');
			if (old?.parentNode===list) old.remove();
			if (list.children[i]!==item) list.insertBefore(item,list.children[i]||null);
			rowKeys.set(item,key);
			const top=expand?element(item,'summary','ctx-summary'):item;
			const line=span(top,'ctx-line');
			const state=span(line,'ctx-state');
			state.dataset.state=r.state||'unknown';
			state.title=states[r.state]||tr('状态未知');
			state.textContent=state.title;
			state.ariaLabel=state.title;
			const name=element(line,'strong','ctx-name',r.name||tr`子智能体 ${i+1}`);
			name.title=name.textContent+' · '+state.title;
			const model=span(line,'ctx-model',(r.assigned?tr('指派 '):'')+(r.model||tr('模型未知')));
			if (r.effort) span(line,'ctx-effort',r.effort).title=r.effort;
			model.title=[r.assigned?tr('指派模型，等待响应'):tr('最近响应模型'),r.model,r.effort].filter(Boolean).join(' · ');
			const known=r.tokens!=null && r.capacity>0;
			const percent=element(line,'strong','ctx-percent',known?contextPercent(100*r.tokens/r.capacity,true):'—');
			const usage=span(top,'ctx-child-usage');
			const track=span(usage,'ctx-track');
			if (known) {
				const fill=span(track);
				const w=Math.min(100,r.tokens*100/r.capacity);
				fill.style.width=w+'%';
				if (w>=Number(prefs.warn)) percent.style.color=fill.style.background=w>=Number(prefs.critical)?'var(--error)':'var(--alert)';
			}
			const windowText=span(usage,null,r.tokens==null?tr('等待窗口上报'):(r.prior?tr('上次 '):'')+short(r.tokens)+' / '+short(known?r.capacity:null));
			windowText.title=r.tokens==null?tr('未收到配对的窗口数据'):fmt(r.tokens)+' / '+tokenCount(r.capacity);
			const info=span(top,'ctx-child-info');
			const total=span(info,null,r.partial?tr`已核实 ${short(r.total)}`:tr`累计 ${short(r.total)}`);
			total.title=tr`可核对的独立响应合计 ${tokenCount(r.total)}`;
			if (r.input>0 && r.cached!=null && r.cached<=r.input)
				span(info,null,tr`缓存 ${pct(r.cached,r.input)}`).title=fmt(r.cached)+' / '+tokenCount(r.input);
			if (prefs.speed && r.rate>0) span(info,null,(r.state==='started'?'≈':'')+Number(r.rate.toFixed(1))+' tok/s');
			if (prefs.localStats && r.usd!=null && typeof priceText==='function') {
				const estimate=priceText(r.usd,value?.pricing);
				if (estimate!=='—') span(info,null,estimate).title=tr('该子智能体的累计 API 估算，按各响应所用模型计价。');
			}
			if (!expand) return;
			if (Number.isSafeInteger(r.slot) && r.slot>0) {
				item.dataset.slot=String(r.slot);
				item.open=!!old?.open;
			}
			top.title=prefs.speed?tr('查看响应和工具调用次数'):tr('查看响应次数');
			const counts=div(item,'ctx-calls');
			span(counts,null,tr`响应 ${fmt(r.responses)} 次`);
			if (prefs.speed) {
				const exact=Number.isSafeInteger(r.toolCalls) && r.toolCalls>=0;
				const min=!exact && Number.isSafeInteger(r.observedToolCalls) && r.observedToolCalls>0;
				const tools=span(counts,null,exact?tr`工具调用 ${fmt(r.toolCalls)} 次`:
					min?tr`工具调用 至少 ${fmt(r.observedToolCalls)} 次`:tr('工具调用 —'));
				if (!exact) tools.title=min?tr('缺少独立起点，仅统计本线程首次上报后可核实的调用。'):tr('缺少可核实的完整调用记录。');
			}
			if (r.input!=null) span(counts,null,tr('输入 ')+tokenCount(r.input,short));
			if (r.cached!=null) span(counts,null,tr('缓存读取')+' '+tokenCount(r.cached,short));
			item.ontoggle=()=>{if (item.isConnected && !panel.hidden) placePopup(panel);};
		});
		while (list.childElementCount>sorted.length) list.lastChild.remove();
		if (focused && !agents.contains(root.activeElement))
			list.querySelector('[data-slot="'+focused+'"] summary')?.focus({preventScroll:true});
		const omitted=agents.querySelector('.ctx-omitted')||element(agents,'p','hint ctx-omitted');
		omitted.hidden=!data.omitted;
		omitted.textContent=data.omitted?tr`未显示 ${fmt(data.omitted)} 个`:'';
		const old=agents.querySelector('.pt-agent-details');
		if (!prefs.localStats || !center || !data.rows.length) old?.remove();
		else if (!old) {
			const link=btn(agents,'pt-agent-details',tr('子智能体明细 ›'));
			link.onclick=e=>{
				if (!e.isTrusted || !agentAccess() || !prefs.localStats || !currentPanelAction(link)) return;
				center.open('stats',false,link);
				localUI.openAgents();
			};
		}
	}
	function openAgents() {
		resume=null;
		current='agents';
		draw();
		views.get('agents').b.focus({preventScroll:true});
		panel.scrollTop=0;
		placePopup(panel);
	}
	// Only keep UI choices on a round trip through this session's Hub. Never
	// keep numbers, agent identities or a copy receipt after the panel closes.
	let resume;
	function clear() {
		if (panel.hidden || !active() || !id) resume=null;
		else if (!pop.hidden && center?.opened()) resume={
			epoch,id,selected,current,defaultScope:prefs.scope,expanded:!cacheRows.hidden,scroll:panel.scrollTop,
			groups:[...rows.querySelectorAll('details[open]')].map(el=>el.dataset.group)
		};
		childSig=selected='';
		current='parts';
		clearParts();
		agents.replaceChildren();
		renderCache(false);
		tag.title=tag.textContent='';
		for (const {b,name,label} of views.values()) {
			label.textContent=name;
			b.removeAttribute('data-running');
		}
		agents.hidden=pop.hidden=true;
		resetHelp();
	}
	function render(show,ctx,model) {
		if (!show) {if (!pop.hidden) clear();return;}
		const back=resume && resume.epoch===epoch && resume.id===id?resume:null;
		resume=null;
		if (back) {
			current=back.current==='agents' && !agentAccess()?'parts':back.current;
			if (back.defaultScope===prefs.scope && prefs.usage) selected=back.selected;
			expandCache(back.expanded);
		}
		pop.hidden=false;
		const usage=prefs.usage && !!value;
		const hasUsage=usage && !!(value.last || value.turn || value.thread);
		const only=!!compactUI && prefs.compaction && active() && !prefs.usage && !prefs.context;
		const checkpoint=value?.compaction?.events?.at(-1);
		const waiting=prefs.context && !ctx && checkpoint && !checkpoint.after;
		// A response's billing record can arrive before its paired window report.
		const freshUsage=!waiting || Date.parse(value.asOf)>Date.parse(checkpoint.at);
		const children=!usage || !prefs.context?null:!agentAccess()?{rows:[],locked:true}:
			value.children || (current==='agents'||value.childCount?{rows:[],pending:true}:null);
		renderTabs(only,children);
		renderAgents(children);
		title.textContent=only?tr('压缩记录'):tr('上下文窗口');
		const time=ctx?.at?tr('上报 ')+clock(ctx.at):'';
		tag.textContent=[value?.model,value?.effort].filter(Boolean).join(' · ') || time;
		tag.title=[model,time].filter(Boolean).join(' · ');
		tag.hidden=!tag.textContent;
		pending.hidden=!waiting;
		blank.hidden=!!ctx || waiting || !prefs.context && (hasUsage || only);
		if (!prefs.context && !prefs.usage && !only) {
			noData.textContent=tr('上下文与用量已关闭');
			why.textContent=tr('在功能设置中开启上下文或用量。');
		} else if (!blank.hidden) {
			noData.textContent=!prefs.enabled?tr('已关闭'):!id?(session.sessionState==='waiting'?tr('等待会话创建'):tr('会话未识别')):
				!prefs.context?tr('等待用量数据'):tr('等待上下文上报');
			why.textContent=!prefs.enabled?tr('在「设置」的「功能」中重新启用统计。'):
				!id?tr('请先打开有内容的本地主对话'):tr('收到数据后自动更新。');
		}
		why.hidden=!why.textContent;
		hero.hidden=viz.hidden=!ctx;
		if (ctx) renderParts(ctx);
		else clearParts();
		if (badge.hidden) resetHelp();
		renderCache(hasUsage && freshUsage,!action.hidden);
		if (back) {
			for (const group of rows.querySelectorAll('details')) group.open=back.groups.includes(group.dataset.group);
			queueMicrotask(()=>{
				if (alive && !pop.hidden && !panel.hidden && epoch===back.epoch && id===back.id && !center?.opened())
					panel.scrollTop=back.scroll;
			});
		}
	}
	return {render,clear,scope,preview,openAgents,quiet,resetCopy,head,tab:()=>current};
}
