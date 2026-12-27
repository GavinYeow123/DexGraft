// Only timestamped observations in the selected window enter time-based views.
function renderQuotaChart(parent,{points,previous,minutes,resetsAt,expired,limited,loading,canCompare,mode,onMode,onDay,expanded,windowTitle,status,help,openHelp=[]}) {
	const day=86400000,now=Date.now(),end=Date.parse(resetsAt);
	const span=Number.isSafeInteger(minutes)&&minutes>0&&Number.isSafeInteger(minutes*60000)?minutes*60000:0;
	const start=end-span,weekly=minutes===10080;
	const shortWindow=span>0&&span<=day;
	const modes={cycle:tr('本周期')};
	if(span>day) {
		modes.day=tr('近 24 小时');
		modes.daily=tr('每日消耗');
	}else if(span>3600000)modes.hour=tr('近 1 小时');
	// The bounded local scan currently collects earlier cycles only for weeks.
	if(canCompare&&weekly) modes.compare=tr('周期对比');
	if(!Object.hasOwn(modes,mode)) mode='cycle';
	const box=element(parent,'section','pt-qc-wrap');
	box.ariaLabel=tr('额度剩余变化');
	if(expired) box.style.setProperty('--pt-qc-ink','var(--sub)');
	const head=element(box,'div','pt-qc-head');
	element(head,'strong',null,(windowTitle?windowTitle+' · ':'')+(expired?tr('剩余变化 · 已过期'):tr('剩余变化')));
	const tabs=element(head,'div','pt-qc-tabs dg-seg');
	navigateButtons(tabs,tr('查看剩余变化'));
	const select=shortWindow?null:element(head,'select','pt-qc-select');
	if(status) head.append(status);
	function explain(heading,key,label,text) {
		const {button}=infoDisclosure(heading,box,label,text,
			{buttonClass:'pt-qc-'+key+'-help',open:openHelp.includes(key),title:label});
		button.dataset.helpKey=key;
	}
	if(status&&help) explain(status,'scope',tr('额度统计说明'),help);
	function switchTo(key,selector) {
		if(key===mode) return;
		const scope=parent.closest('.panel')||parent;
		onMode(key);
		scope.querySelector(selector)?.focus({preventScroll:true});
	}
	for(const [key,name] of Object.entries(modes)) {
		const button=element(tabs,'button','pt-qc-tab',name);
		button.dataset.mode=key;
		button.ariaPressed=String(key===mode);
		button.onclick=e=>{if(e.isTrusted)switchTo(key,'.pt-qc-tab[data-mode="'+key+'"]');};
		if(select) element(select,'option',null,name).value=key;
	}
	if(select) {
		select.ariaLabel=tr('查看剩余变化');
		select.value=mode;
		select.onchange=e=>{if(e.isTrusted)switchTo(select.value,'.pt-qc-select');};
	}

	const pct=quotaPct;
	const pad=n=>String(n).padStart(2,'0');
	const md=t=>{const d=new Date(t);return d.getMonth()+1+'/'+d.getDate();};
	const time=(t,seconds=false)=>{
		const d=new Date(t);
		return pad(d.getHours())+':'+pad(d.getMinutes())+(seconds?':'+pad(d.getSeconds()):'');
	};
	const sameDate=(a,b)=>new Date(a).toDateString()===new Date(b).toDateString();
	const summary=rows=>{
		if(rows.every(p=>p.v===rows[0].v))return tr`观测 ${quotaCoverage(rows.at(-1).t-rows[0].t)} · 读数未变`;
		const delta=Number((rows[0].v-rows.at(-1).v).toFixed(6));
		return delta?(delta>0?tr`减少 ${Math.abs(delta)} 个百分点`:tr`回升 ${Math.abs(delta)} 个百分点`):tr('首尾持平');
	};
	function samples(raw,reset) {
		const result=[];
		for(const row of Array.isArray(raw)?raw:[]) {
			const t=Date.parse(row?.at),v=row?.remainingPct;
			if(!Number.isFinite(t)||!Number.isFinite(v)||v<0||v>100||t>now) continue;
			if(Number.isFinite(reset)&&(t>=reset||span&&t<reset-span)) continue;
			if(t<result.at(-1)?.t) continue;
			if(t===result.at(-1)?.t) result.pop();
			result.push({t,v});
		}
		return result;
	}
	const current=samples(points,end);
	function empty(title,note) {
		const state=element(box,'div','pt-qc-empty');
		element(state,'strong',null,loading?tr('正在读取本机额度记录…'):title);
		if(!loading&&note) element(state,'span',null,note);
	}
	const reading=p=>md(p.t)+' '+time(p.t,true)+tr(' · 剩余 ')+pct(p.v);
	const svg=svgElement;
	function plot(target,rows,left,right,reset) {
		const first=rows[0],last=rows.at(-1),n=rows.length;
		const pace=reset===end&&left>=start&&right<=end;
		const expected=t=>100*(reset-t)/span;
		if(n===1){
			target=element(target,'details','pt-qc-single');
			target.dataset.period='single';
			target.open=!!expanded?.has('single');
		}
		const info=element(target,n===1?'summary':'div','pt-qc-info');
		if(n===1)element(info,'span','pt-qc-pace',tr`${1} 次观测`+' · '+tr('匀速参考')+' '+pct(expected(first.t)));
		else element(info,'span',null,pct(first.v)+' → '+pct(last.v)+' · '+summary(rows));
		const read=element(info,'span','pt-qc-read');
		if(n===1)element(info,'span','pt-qc-expand',tr('图表'));
		const chart=element(target,'div','pt-qc-plot');
		const art=svg(chart,'svg',{width:'100%',height:'100%','aria-hidden':'true'});
		let min=pace?expected(right):100,max=pace?expected(left):0;
		for(const p of rows) {min=Math.min(min,p.v);max=Math.max(max,p.v);}
		const lo=Math.max(0,10*Math.floor((min-4)/10)),hi=Math.min(100,10*Math.ceil((max+4)/10));
		const x=t=>100*(t-left)/(right-left),y=v=>100*(hi-v)/(hi-lo);
		for(const v of [hi,(hi+lo)/2,lo]) {
			const top=y(v)+'%';
			svg(art,'line',{x1:0,x2:'100%',y1:top,y2:top,stroke:'var(--line)'});
			element(chart,'span','pt-qc-axis',pct(v)).style.top=top;
		}
		const ink='var(--pt-qc-ink,var(--blue))';
		if(pace) svg(art,'line',{x1:0,x2:'100%',y1:y(expected(left))+'%',y2:y(expected(right))+'%',
			stroke:'var(--sub)','stroke-width':1.2,'stroke-dasharray':'5 4',opacity:.8});
		const axis=element(target,'div','pt-qc-times');
		const seconds=right-left<120000;
		const label=t=>(sameDate(left,right)?'':md(t)+' ')+time(t,seconds);
		const middle=(left+right)/2;
		element(axis,'span',null,label(left));
		if(middle>left) element(axis,'span','pt-qc-mid',label(middle)).style.left=x(middle)+'%';
		const endLabel=element(axis,'span',null,label(right));
		if(right===reset) endLabel.title=tr('重置时间')+' · '+stamp(reset);
		const legend=element(target,'div','pt-qc-meta');
		element(legend,'span','pt-qc-actual',tr`${fmt(n)} 次观测`);
		if(pace) element(legend,'span','pt-qc-pace',weekly?tr('周匀速参考'):tr('匀速参考'));
		if(mode==='day'||mode==='hour') element(legend,'span',null,tr('仅本周期'));
		// A single report has a position and a pace reference, but no observed slope.
		const marker={r:5,fill:ink,stroke:'var(--bg)','stroke-width':2};
		if(n===1) {
			chart.dataset.single='true';
			read.textContent=reading(first);
			svg(art,'circle',{...marker,cx:x(first.t)+'%',cy:y(first.v)+'%'});
			return;
		}
		const id='pt-qc-fill-'+(renderQuotaChart.uid=(renderQuotaChart.uid||0)+1);
		const fade=svg(svg(art,'defs',{}),'linearGradient',{id,x1:0,y1:0,x2:0,y2:1});
		svg(fade,'stop',{'stop-color':ink,'stop-opacity':.17});
		svg(fade,'stop',{offset:1,'stop-color':ink,'stop-opacity':.015});
		const layer=svg(art,'svg',{width:'100%',height:'100%',viewBox:'0 0 100 100',preserveAspectRatio:'none',overflow:'visible'});
		// Break long gaps before reducing a flat run to its two real endpoints.
		// Retain every available sample for keyboard and pointer inspection.
		const gap=shortWindow?3600000:21600000;
		const runs=[];
		for(const p of rows){
			let run=runs.at(-1);
			if(!run||p.t-run.at(-1).t>gap){run=[];runs.push(run);}
			if(p.v===run.at(-1)?.v&&p.v===run.at(-2)?.v)run.pop();
			run.push(p);
		}
		if(runs.length>1)element(legend,'span',null,shortWindow?tr('间隔超过 1 小时处缺测'):tr('间隔超过 6 小时处缺测'));
		for(const run of runs){
			const a=run[0],b=run.at(-1);
			if(run.length>1){
				const coords=run.map(p=>x(p.t).toFixed(4)+','+y(p.v).toFixed(4)).join(' ');
				svg(layer,'polygon',{points:x(a.t)+',100 '+coords+' '+x(b.t)+',100',fill:'url(#'+id+')'});
				svg(layer,'polyline',{points:coords,fill:'none',stroke:ink,'stroke-width':2,
					'stroke-linejoin':'round','stroke-linecap':'round','vector-effect':'non-scaling-stroke'});
			}
			for(const p of n<=16||a===b?run:[a,b])svg(art,'circle',{cx:x(p.t)+'%',cy:y(p.v)+'%',r:2.5,fill:ink});
		}
		const guide=svg(art,'line',{y1:0,y2:'100%',stroke:ink,opacity:.48,'stroke-dasharray':'3 3'});
		const halo=svg(art,'circle',{r:9,fill:ink,opacity:.15});
		const dot=svg(art,'circle',marker);
		const tip=element(chart,'span','pt-qc-tip');
		tip.ariaHidden='true';
		const control=element(chart,'input','pt-qc-slider');
		control.type='range';control.min='1';control.max=String(n);
		control.ariaLabel=tr('逐次查看剩余额度');
		let active=-1,chosen=n-1;
		function show(i) {
			if(active===i) return;
			active=i;
			const p=rows[i],pos=x(p.t)+'%';
			read.textContent=reading(p);
			control.value=String(i+1);
			control.ariaValueText=read.textContent+(pace?tr('，匀速参考 ')+pct(expected(p.t)):'');
			guide.setAttribute('x1',pos);guide.setAttribute('x2',pos);
			for(const node of [dot,halo]){
				node.setAttribute('cx',pos);node.setAttribute('cy',y(p.v)+'%');
			}
			tip.style.setProperty('--x',pos);
			tip.style.top=y(p.v)+'%';
			tip.toggleAttribute('data-below',y(p.v)<50);
			tip.textContent=pct(p.v);
		}
		// Keep keyboard steps ordinal. Pointer coordinates need a nearest-time lookup.
		// Hover previews a sample. Leaving restores the keyboard or touch choice
		// while the slider has focus, then the latest reading on blur.
		function choose(i,remember=true){
			chosen=i;
			if(remember)control.dataset.choice=String(rows[i].t);
			control.dataset.sample=String(rows[i].t);
			show(i);
		}
		control.oninput=()=>choose(Number(control.value)-1);
		control.restorePoint=v=>{const i=rows.findIndex(r=>r.t>=Number(v));if(i>=0)choose(i);};
		control.onblur=()=>choose(n-1,false);
		function inspect(e) {
			const r=chart.getBoundingClientRect();
			if(!r.width) return;
			const t=left+(e.clientX-r.left)*(right-left)/r.width;
			let a=0,b=n-1;
			while(a<b) {
				const k=(a+b)>>1;
				if(rows[k].t<t) a=k+1;else b=k;
			}
			const i=a>0&&t-rows[a-1].t<rows[a].t-t?a-1:a;
			if(e.type==='pointerdown'||e.buttons===1&&control.matches(':focus'))choose(i);
			else show(i);
		}
		chart.onpointermove=inspect;
		chart.onpointerdown=e=>{
			if(e.button!==0)return;
			// Do not let the chart's follow-up mousedown blur the focus proxy.
			e.preventDefault();
			control.focus({preventScroll:true});
			inspect(e);
		};
		chart.onpointerleave=()=>show(chosen);
		choose(n-1,false);
	}
	function trend() {
		if(!span||!Number.isFinite(end))return empty(tr('无法确认周期范围'),tr('等待包含窗口时长和重置时间的上报。'));
		const duration=mode==='hour'?3600000:mode==='day'?day:0;
		const left=duration?Math.max(start,now-duration):start,right=duration?Math.min(now,end):end;
		const rows=current.filter(p=>p.t>=left&&p.t<=right);
		if(!rows.length||left>=right)return empty(tr('所选范围内暂无观测'),expired?tr('此窗口已过期，等待新周期上报。'):tr('等待新的额度上报。'));
		plot(box,rows,left,right,end);
	}
	// Expand a row to inspect only that interval. Never subtract across midnight
	// or between reset windows, and do not invent 100% or 0% endpoints.
	function interval(label,rows,reset,windowStart,windowEnd) {
		const more=rows.length>=2;
		const daily=mode==='daily'&&onDay;
		const row=daily?element(box,'div','pt-qc-row'):box;
		const button=element(row,more?'button':'div','pt-qc-interval');
		const title=element(button,'span','pt-qc-caption');
		element(title,'strong',null,label);
		element(title,'span',null,rows.length?tr`${fmt(rows.length)} 次观测`:tr('无观测'));
		if(!rows.length) {element(button,'span',null,'—');return;}
		const first=rows[0],last=rows.at(-1);
		const values=element(button,'span','pt-qc-range');
		element(values,'span',null,pct(first.v)+(more?' → '+pct(last.v):''));
		const track=element(values,'span','pt-qc-track');
		const mark=element(track,'span');
		mark.style.left=Math.min(first.v,last.v)+'%';
		mark.style.width=Math.abs(first.v-last.v)+'%';
		if(last.v!==first.v)mark.style.background=last.v>first.v?'var(--ok)':'var(--alert)';
		const change=element(button,'span','pt-qc-change',more?summary(rows):tr('样本不足'));
		// A single timestamp identifies the local day, even without a measurable change.
		if(daily) {
			const d=new Date(first.t);
			const key=[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-');
			const link=element(row,'button','hub-link pt-qc-day',tr('查看当天'));
			link.dataset.day=key;
			link.ariaLabel=tr('去概览查看当天 ›')+' · '+key+' · '+(policy.history?tr('本机'):tr('当前会话'));
			link.onclick=e=>{
				if(e.isTrusted&&!document.hidden&&!link.disabled&&parent.contains(link)&&
					 link.checkVisibility({opacityProperty:true,visibilityProperty:true}))onDay(key);
			};
		}
		if(!more) return;
		button.dataset.period=String(windowStart);
		change.classList.add('pt-qc-expand');
		const detail=element(box,'div','pt-qc-detail');
		detail.id='pt-qc-detail-'+windowStart;
		button.setAttribute('aria-controls',detail.id);
		function expand(open) {
			detail.hidden=!open;
			button.ariaExpanded=String(open);
			if(open&&!detail.firstChild) plot(detail,rows,windowStart,windowEnd,reset);
		}
		expand(!!expanded?.has(button.dataset.period));
		button.onclick=e=>{
			if(e.isTrusted&&!button.disabled&&button.checkVisibility())expand(detail.hidden);
		};
	}
	function compare(cycles,ends){
		const a=current.at(-1),row=element(box,'div','pt-qc-same');
		let b,gap=1800000;
		// Require consecutive, observed boundaries. Never interpolate a reading.
		if(a&&!expired&&ends[0]===start&&ends[1]===start-span)for(const p of cycles.get(start)){
			const offset=Math.abs(p.t+span-a.t);
			if(offset<=gap){gap=offset;b=p;}
		}
		if(!b){row.textContent=tr('上周同期暂无可比读数');return;}
		const delta=Number((a.v-b.v).toFixed(6));
		element(row,'span',null,tr('本周期')+' · '+reading(a));
		element(row,'span',null,tr('上周同期')+' · '+reading(b));
		element(row,'strong',null,tr`较上周同期 ${(delta>0?'+':'')+delta} 个百分点`);
	}
	function breakdown() {
		if(!span||!Number.isFinite(end)) return empty(tr('无法确认周期范围'),tr('等待新的额度上报。'));
		if(mode==='compare') {
			const cycles=new Map();
			for(const old of Array.isArray(previous)?previous:[]) {
				const reset=Date.parse(old?.resetsAt);
				if(!Number.isFinite(reset)||reset>start||reset<end-3*span||cycles.has(reset)) continue;
				const rows=samples(old.points,reset);
				if(rows.length) cycles.set(reset,rows);
			}
			if(!cycles.size) return empty(tr('暂无可对比的历史周期'));
			const note=element(box,'p','pt-qc-note',tr('历史周期'));
			explain(note,'compare',tr('额度统计说明'),tr('历史仅含部分观测，缺少上次重置时按周期推算起点。同期对比仅限起点已确认的相邻两周，取上周此时前后 30 分钟内最近的观测。'));
			const ends=[...cycles.keys()].sort((a,b)=>b-a);
			compare(cycles,ends);
			interval((expired?tr('已过期'):tr('本周期'))+' · '+stamp(resetsAt),current,end,start,end);
			for(const [i,reset] of ends.entries()) {
				const known=ends[i+1]>=reset-span;
				const left=known?ends[i+1]:reset-span;
				const label=stamp(new Date(left))+' – '+stamp(new Date(reset))+(known?'':tr(' · 起点推算'));
				interval(label,cycles.get(reset).filter(p=>p.t>=left),reset,left,reset);
			}
			return;
		}
		if(!current.length) return empty(tr('本周期暂无带时间的上报'));
		const note=element(box,'p','pt-qc-note',tr('仅本周期'));
		explain(note,'daily',tr('每日消耗计算方法'),tr('按本地日期比较当天首末观测。')+' '+tr('不计跨日间隔，缺测不按零消耗计算。'));
		const days=new Map();
		const midnight=t=>new Date(t).setHours(0,0,0,0);
		const next=t=>{const d=new Date(t);return d.setDate(d.getDate()+1);};
		if(span<=31*day) for(let t=midnight(start);t<end&&t<=now;t=next(t)) days.set(t,[]);
		for(const p of current) {
			const key=midnight(p.t);
			if(!days.has(key)) days.set(key,[]);
			days.get(key).push(p);
		}
		for(const [t,rows] of days) interval(md(t),rows,end,Math.max(start,t),Math.min(end,next(t)));
	}
	if(mode==='daily'||mode==='compare') breakdown();else trend();
	if(limited) element(box,'p','pt-qc-note',tr('记录不完整'));
}
