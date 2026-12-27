// Inlined into mount() by adapters with compaction support. Uses the existing
// isolated shadow root and popover without adding any native toolbar controls.
// Shared by the panel views, including the widget-only compatibility path.
// Pass a non-interactive heading outside the form label and a body for the note.
let infoSequence=0;
const infoClosers=new WeakMap();
function infoDisclosure(heading,body,label,text,{open=false,buttonClass='',noteClass='',title=text}={}) {
	const button=element(heading,'button',('pt-info '+buttonClass).trim(),'ⓘ');
	const note=element(body,'p',('hint pt-info-note '+noteClass).trim());
	note.id='pt-info-'+(++infoSequence);
	button.setAttribute('aria-label',label);
	button.setAttribute('aria-controls',note.id);
	const followText=!!title && title===text;
	if (title) button.title=title;
	function show(expanded) {
		button.setAttribute('aria-expanded',String(expanded));
		note.hidden=!expanded;
		note.textContent=expanded?text:'';
		if (expanded) button.setAttribute('aria-describedby',note.id);
		else button.removeAttribute('aria-describedby');
	}
	function toggle() {
		show(note.hidden);
		if (panel.matches(':popover-open')) placePopup(panel);
		if (note.hidden) button.focus();
	}
	show(open);
	infoClosers.set(button,toggle);
	button.onclick=e=>{
		if (!e.isTrusted || !visible(button)) return;
		e.preventDefault();
		e.stopPropagation();
		toggle();
	};
	function setText(next) {
		if (text===next) return;
		text=next;
		if (followText) button.title=text;
		if (!note.hidden) note.textContent=text;
	}
	return {button,note,setText,close:()=>show(false)};
}
function dismissInfo(e) {
	if (!e.isTrusted || !e.composedPath().includes(host) || !panel.contains(root.activeElement)) return false;
	const open=unique(panel,'.pt-info[aria-expanded=true]');
	const close=infoClosers.get(open.includes(root.activeElement)?root.activeElement:open.at(-1));
	if (!close) return compactUI?.dismiss(e);
	close();
	return true;
}

function createCompaction() {
	const section=element(content,'section','pt-compression');
	const pane=element(section,'div','compaction-details');
	const alert=element(notice,'div','compaction-notice');
	// A threshold latch, never a sample history. Missing reports cannot re-arm it.
	const cycles=prior?.compactCycles?.() || new Map();
	function clear() { releaseNotice(alert); }
	function remind(percent) {
		if (!id || !host.isConnected || !notice.showPopover || document.hidden) return;
		const valid=Number.isFinite(percent) && percent>=0;
		if (!valid || percent<Number(prefs.compactAt)) {
			if (valid) cycles.delete(id);
			if (alert.textContent) clear();
			return;
		}
		if (cycles.get(id)===prefs.compactAt) return;
		cycles.set(id,prefs.compactAt);
		if (cycles.size>96) cycles.delete(cycles.keys().next().value);
		showNotice(alert,tr`上下文占用 ${Number(percent.toFixed(2))}% · 已达到自定义提醒值 ${prefs.compactAt}%`);
	}

	const signed=n=>(n>0?'+':'')+fmt(n);
	const when=at=>at?new Date(at).toLocaleString(uiLocale,{month:'2-digit',day:'2-digit',
		hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}):'—';
	const mode=k=>k==='manual'?tr('手动'):k==='auto'?tr('自动'):tr('方式未知');
	function interval(ms) {
		if (!Number.isSafeInteger(ms) || ms<0) return '—';
		if (ms<60000) return elapsed(ms);
		const seconds=Math.floor(ms/1000), minutes=Math.floor(seconds/60), hours=Math.floor(minutes/60);
		return [hours&&hours+tr(' 小时'),minutes%60&&minutes%60+tr(' 分'),seconds%60&&seconds%60+tr(' 秒')].filter(Boolean).join(' ');
	}
	const reasons={
		waiting:tr('等待压缩后的首次可靠上报'),
		'missing-before':tr('缺少可靠的压缩前上报'),
		'missing-after':tr('缺少可靠的压缩后上报'),
		model:tr('模型变化或无法核实，无法比较'),
		capacity:tr('上下文窗口变化或缺失，无法比较'),
		order:tr('上报顺序异常，无法比较'),
		gap:tr('采样中断，无法比较')
	};

	function describe(box,event,index,showTimes) {
		box.replaceChildren();
		const title=element(box,'div','heading');
		element(title,'strong',null,tr`第 ${fmt(index)} 次 · ${mode(event.kind)}`);
		element(title,'span',null,when(event.at));
		const samples=element(box,'div','compaction-samples');
		for (const [label,report] of [[tr('压缩前'),event.before],[tr('压缩后'),event.after]]) {
			const col=element(samples,'div');
			element(col,'span',null,label);
			element(col,'strong',null,short(report?.tokens));
			if (report) col.title=tokenCount(report.tokens)+tr` · 窗口 ${tokenCount(report.capacity)}`+' · '+when(report.at);
		}
		const {delta}=event, before=event.before?.tokens;
		const diff=element(samples,'div',delta<0?'freed':delta>0?'gained':null);
		element(diff,'span',null,delta<0?tr('释放'):delta>0?tr('净增'):delta===0?tr('无变化'):tr('变化量'));
		element(diff,'strong',null,delta<0?short(-delta):delta>0?'+'+short(delta):fmt(delta));
		if (Number.isSafeInteger(delta)) {
			diff.title=tokenCount(delta,signed);
			if (delta<0 && before>0) {
				const ratio=-delta*100/before;
				element(diff,'small',null,(ratio<.05?'':'-')+contextPercent(ratio));
			}
			if (delta>0) element(diff,'small',null,tr('含本轮新增输入'));
		}
		const cause=reasons[event.reason];
		const quality=[event.before,event.after].some(r=>r?.quality==='last-only')?tr('仅最近响应相符'):'';
		const since=event.intervalMs==null?'':tr`距上次 ${interval(event.intervalMs)}`;
		showTimes([tr('压缩前')+' '+when(event.before?.at),tr('压缩后')+' '+when(event.after?.at),since].filter(Boolean).join(' · '));
		const note=[cause,quality].filter(Boolean).join(' · ');
		if (note) element(box,'p','compaction-explanation',note);
	}

	// Follow the latest report until the user explicitly picks a historical point.
	let pinnedKey, release;
	function dismiss(e) {
		if (!pinnedKey || !release || e.altKey || e.ctrlKey || e.metaKey || !e.composedPath().includes(pane)) return false;
		release();
		return true;
	}
	function chart(events,count,showTimes) {
		const plot=element(pane,'div','compaction-graph');
		plot.setAttribute('role','group');
		plot.setAttribute('aria-label',tr('Token · 按时间排列'));
		plot.ariaDescription=tr('方向键查看，回车或单击固定，再按一次或按 Esc 取消固定。');
		const svg=svgElement(plot,'svg',{viewBox:'0 0 300 72',preserveAspectRatio:'none','aria-hidden':true});
		const values=events.map(e=>e.delta).filter(Number.isSafeInteger);
		const lo=Math.min(0,...values), hi=Math.max(0,...values);
		const y=v=>hi===lo?36:8+56*(hi-v)/(hi-lo);
		for(const v of new Set([lo,0,hi])){
			svgElement(svg,'path',{d:'M0 '+y(v)+'H300','vector-effect':'non-scaling-stroke'});
			const tick=element(plot,'span',v?'compaction-tick':'compaction-zero',v?(v>0?'+':'−')+short(Math.abs(v)):'0');
			tick.style.top=y(v)/72*100+'%';
			if(!v && lo && hi && Math.abs(y(0)-36)>12)tick.classList.add('near');
		}
		const first=count-events.length+1;
		const axis=element(pane,'div','compaction-axis');
		axis.setAttribute('aria-hidden','true');
		axis.style.gridTemplateColumns='repeat('+events.length+',minmax(0,1fr))';
		element(axis,'span',null,'#'+fmt(first));
		if (first<count) element(axis,'span',null,'#'+fmt(count)).style.gridColumn='-2';
		const pin=element(pane,'div','heading compaction-pin');
		const label=element(pin,'span');
		const latest=element(pin,'button',null,tr('回到最新'));
		const info=element(pane,'div','compaction-info');
		info.setAttribute('aria-live','polite');
		const buttons=[];
		let selected, shown;
		function preview(i) {
			if (shown===i) return;
			shown=i;
			describe(info,events[i],first+i,showTimes);
		}
		function tab(i) {
			for (const [j,b] of buttons.entries()) b.tabIndex=j===i?0:-1;
		}
		function select(i) {
			selected=i<0?events.length-1:i;
			pinnedKey=i<0?null:buttons[i].dataset.point;
			pin.hidden=i<0;
			label.textContent=i<0?'':tr('已固定')+' #'+fmt(first+i);
			tab(selected);
			for (const [j,b] of buttons.entries()) {
				b.setAttribute('aria-pressed',String(j===i));
				b.ariaCurrent=i<0 && j===selected?'true':null;
			}
			preview(selected);
		}
		release=()=>{
			select(-1);
			buttons[selected].focus({preventScroll:true});
			placePopup(panel);
		};
		latest.onclick=e=>{if(e.isTrusted && pin.isConnected && !pin.hidden)release();};
		plot.onkeydown=e=>{
			if (!e.isTrusted || e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
			const i=buttons.indexOf(e.target), end=buttons.length-1;
			const next={ArrowLeft:Math.max(0,i-1),ArrowRight:Math.min(end,i+1),Home:0,End:end}[e.key];
			if (i<0 || !Number.isInteger(next)) return;
			e.preventDefault();
			e.stopPropagation();
			buttons[next].focus({preventScroll:true});
		};
		// Each missing observation ends a segment. A measured zero stays on the axis.
		let segment;
		for (const [i,event] of events.entries()) {
			const {at,delta}=event, index=first+i;
			const b=element(plot,'button');
			buttons.push(b);
			b.dataset.point=index+'-'+at;
			const measured=Number.isSafeInteger(delta);
			b.setAttribute('aria-label',tr`第 ${index} 次，${when(at)}，${mode(event.kind)}，`+
				(measured?tr`变化 ${tokenCount(delta,signed)}`:reasons[event.reason] || tr('缺少数据')));
			if (measured) {
				segment??=svgElement(svg,'polyline',{'vector-effect':'non-scaling-stroke'});
				const point=svg.createSVGPoint();
				point.x=(i+.5)*300/events.length;
				point.y=y(delta);
				segment.points.appendItem(point);
				const dot=element(b,'i',delta<0?'freed':delta>0?'gained':null);
				dot.style.top=point.y/72*100+'%';
				if(delta && events.length<=5)svgElement(svg,'rect',{x:point.x-12,y:Math.min(y(0),point.y),
					height:Math.abs(y(0)-point.y),width:24,rx:3,class:dot.className});
			} else {
				segment=null;
				b.className='gap';
				element(b,'span',null,'—');
			}
			// Opening a taller tab can place a different point under a stationary
			// pointer. Keep the newest selected until the pointer actually moves.
			b.onfocus=()=>{tab(i);preview(i);};
			b.onblur=e=>{
				if(plot.isConnected && !plot.contains(e.relatedTarget)){tab(selected);preview(selected);}
			};
			b.onpointermove=()=>preview(i);
			b.onpointerleave=()=>{
				const focused=buttons.indexOf(root.activeElement);
				preview(focused<0?selected:focused);
			};
			b.onclick=e=>{
				if(!e.isTrusted || !plot.isConnected)return;
				if(pinnedKey===b.dataset.point)return release();
				select(i);
				placePopup(panel);
			};
		}
		select(buttons.findIndex(b=>b.dataset.point===pinnedKey));
	}
	let previous, owner;
	function render(enabled) {
		const data=value?.compaction;
		if (kind==='composer' && active() && prefs.compactAlert) {
			// Without history, use the paired context sample directly. Never arm
			// from a rounded display value or a stale unpaired snapshot.
			const ctx=value?.context;
			const paired=prefs.context && value?.paired && ctx?.capacity>0 && Number.isSafeInteger(ctx.tokens);
			remind(enabled?data?.percent:paired?occupancy(ctx):null);
		}
		const events=data?.events || [];
		const only=!prefs.context && !prefs.usage;
		const motion=center?.sessionView('motion') && !document.hidden;
		const available=enabled && (motion || view==='overview' && (only || events.length || data?.count || data?.uncertain));
		if (!design) section.hidden=!available;
		const same=owner===epoch && enabled;
		if (!same || !events.length) pinnedKey=null;
		owner=epoch;
		const next=available?JSON.stringify([epoch,only,motion,data?.count,data?.markers,data?.uncertain,data?.ignored,events]):'';
		if (previous===next) return;
		const focus=same && pane.contains(root.activeElement) && root.activeElement;
		const open=same && !!pane.querySelector('.pt-compaction-audit[aria-expanded=true]');
		previous=next;
		release=null;
		pane.replaceChildren();
		if (!available) return;
		const title=element(pane,'div','heading');
		if (events.length) element(title,design?'span':'strong',null,tr('压缩前后变化'));
		else if (!design || motion) element(title,'strong',null,tr('压缩记录'));
		else if (data?.uncertain) element(title,'span',null,tr('有待确认的记录'));
		let showTimes;
		if (data && (events.length || data.uncertain || data.ignored || data.markers)) {
			const text=[data.count?tr`已确认 ${fmt(data.count)} 次 · ${when(events.at(-1)?.at)}`:'',
				tr('变化量为后值减前值，可能包含新增输入。缺测显示为 —。'),
				tr`原始标志 ${fmt(data.markers)} 条 · 未确认 ${fmt(data.uncertain)} 条 · 忽略 ${fmt(data.ignored)} 条`].filter(Boolean).join('\n');
			const audit=infoDisclosure(title,pane,tr('采样说明'),text,{open,buttonClass:'pt-compaction-audit',noteClass:'compaction-help'});
			showTimes=times=>audit.setText(text+'\n'+times);
		}
		if (events.length) chart(events,data.count,showTimes);
		else element(pane,'p','hint',!id?tr('尚未识别本地会话。'):!data?tr('等待本会话统计。'):data.uncertain?
			tr('已有压缩标志，证据不足以确认次数。'):tr('当前会话暂无已确认的压缩记录。'));
		if (focus) {
			const keep=focus.dataset.point?
				!focus.ariaCurrent && [...pane.querySelectorAll('[data-point]')].find(b=>b.dataset.point===focus.dataset.point):
				pane.querySelector(focus.closest('.compaction-pin')?'.compaction-pin:not([hidden]) button':'.pt-compaction-audit');
			(keep || pane.querySelector('.compaction-graph [tabindex="0"]'))?.focus({preventScroll:true});
		}
	}
	return {render,clear,cycles,dismiss};
}
