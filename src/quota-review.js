(function createReview({box,panel,icon,navigateButtons,tr,element,div,strong,span,btn,svgElement,fmt,short,fullyVisible,
	uiLocale,createExporter,notifyRunner,current,prefs,next,openRequests}) {
	const hour=3600000,exporter=createExporter(),missing='—';
	const causes={auto:tr('恢复自动判断'),unknown:tr('原因未知'),scheduled:tr('按期重置'),
		early:tr('提前重置，原因待定'),cardCandidate:tr('疑似使用重置卡'),plan:tr('套餐变更'),
		tiboMatch:tr('与 Tibo 批次吻合'),officialMatch:tr('与官方批次吻合'),
		tibo:tr('Tibo 提前重置'),official:tr('其他官方重置'),card:tr('使用重置卡'),other:tr('其他')};
	const manual=['auto','scheduled','tibo','official','card','plan','other','unknown'];
	const modes={all:tr('各期累计'),h12:tr('前 12 小时'),h24:tr('前 24 小时'),h48:tr('前 48 小时'),
		p10:tr('用到 10%'),p50:tr('用到 50%'),p80:tr('用到 80%')};
	const dims={projects:tr('项目'),sections:tr('分区'),models:tr('模型'),efforts:tr('思考档位'),threads:tr('高消耗对话')};
	const dayParts={month:'2-digit',day:'2-digit'},timeParts={hour:'2-digit',minute:'2-digit',hourCycle:'h23'};
	const stamp=new Intl.DateTimeFormat(uiLocale,{year:'numeric',...dayParts,...timeParts}).format;
	const day=new Intl.DateTimeFormat(uiLocale,dayParts).format,time=new Intl.DateTimeFormat(uiLocale,timeParts).format;
	const num=(v,n=1)=>Number.isFinite(v)?v.toLocaleString(uiLocale,{maximumFractionDigits:n}):missing;
	const pct=v=>v==null?missing:num(v,2)+'%',spanTime=v=>num(v/hour,2)+' h';
	const title=c=>stamp(c.start)+' · '+(c.plan?.toUpperCase()||missing)+(c.open?' · '+tr('进行中'):'');
	const reason=c=>c.label==='auto'?causes[c.cause]:tr('手动标注')+' · '+causes[c.label];
	const money=(usd,unit=prefs.currency)=>usd==null?missing:unit==='CNY'?
		report.info.fx?'¥'+num(usd*report.info.fx,2):missing:'$'+num(usd,2);
	const usable=()=>!disposed && current() && box.isConnected;
	let command,report,disposed=false,busy=false,dimension='projects',timeout,progressBox;
	const drafts=new Map(),expanded=new Map();
	let view='compare',mode='auto',more=false,showCause=false,showSource=false,selection,changed=false;
	let pendingFocus,previewType;
	const identity=c=>c.first+'|'+c.plan;
	const compact=v=>Number.isSafeInteger(v)?short(v).replace(/\.00(?=[万亿])/,'').replace(/(\.\d)0(?=[万亿])/,'$1'):missing;
	function bigNumber(parent,text){
		const value=strong(parent,'qr-value'),unit=text.match(/(?:[万亿]|[KMB])?(?: Token)?$/)[0];
		value.textContent=text.slice(0,text.length-unit.length);
		if(unit)span(value,null,unit.trim());
		return value;
	}
	const validPlan=(a,b)=>a.plan && a.plan===b.plan;
	const scope=()=>report.info.includeAgents?tr('包含子智能体'):tr('仅主对话');
	function recommend(a,b){
		if(a===b || !validPlan(a,b) || a.sparse || b.sparse)return 'all';
		const common=a.timeMask & b.timeMask;
		return common&4?'h48':common&2?'h24':common&1?'h12':'all';
	}
	function range(a,b){
		return a===b?'all':mode==='auto'?recommend(a,b):mode;
	}
	function pick(left,right){
		const {rows}=report;
		ask({left,right,mode:range(rows[left],rows[right])});
	}
	function rememberFocus(){
		const node=box.getRootNode().activeElement;
		if(!node || !box.contains(node) || node===box)return;
		const key=node.dataset.focus;
		if(key)return {key,top:node.getBoundingClientRect().top};
	}
	function restoreFocus(before){
		if(!before)return;
		const current=box.getRootNode().activeElement;
		if(current && current!==box && !box.contains(current))return;
		const target=Array.from(box.querySelectorAll('[data-focus]')).find(n=>n.dataset.focus===before.key);
		const fallback=target?.closest('.qr-row')||box.querySelector('.qr-tabs [aria-pressed=true]')||box;
		const focus=target && !target.disabled && target.checkVisibility()?target:fallback;
		focus.focus({preventScroll:true});
		if((focus===target||focus.classList.contains('qr-row')) && Number.isFinite(before.top))
			panel.scrollTop+=focus.getBoundingClientRect().top-before.top;
		else focus.scrollIntoView({block:'nearest'});
	}
	function button(parent,name,text,fn){
		const b=btn(parent,'qr-'+name,text);
		b.dataset.focus=name;
		b.onclick=e=>{
			if(!e.isTrusted || !usable() || busy || !box.contains(b) || !b.checkVisibility(fullyVisible) || b.disabled)return;
			fn(b);
		};
		return b;
	}
	function select(parent,name,caption,choices,value,change){
		const field=element(parent,'label','qr-field');
		span(field,'qr-caption',caption);
		const s=element(field,'select','qr-'+name);
		s.dataset.focus=name;
		for(const [key,label] of Object.entries(choices)){
			const o=element(s,'option',null,label);
			o.value=key;o.selected=String(value)===key;
		}
		s.onchange=e=>{
			if(e.isTrusted && usable() && !busy && box.contains(s) && s.checkVisibility(fullyVisible) &&
				Object.hasOwn(choices,s.value))change(s.value);
			else s.value=String(value);
		};
		return s;
	}
	function progress({stage,done,total,reused,seconds}){
		if(!progressBox)return;
		const label=stage==='account'?tr('正在核实 CLI 默认账号'):stage==='discover'?tr('正在查找本机记录'):stage==='group'?tr('正在汇总周期'):tr('正在核对文件');
		const detail=total?' · '+fmt(done)+' / '+fmt(total)+' · '+tr('复用文件')+' '+fmt(reused):'';
		progressBox.querySelector('span').textContent=label+detail+' · '+fmt(seconds)+' s';
		const bar=progressBox.querySelector('progress');
		bar.ariaLabel=label;
		if(total && stage==='scan'){bar.max=total;bar.value=done;}
		else bar.removeAttribute('value');
	}
	function ask(edit={},fresh=false){
		exporter.close();
		if(!pendingFocus)pendingFocus=rememberFocus();
		const state={left:report?.left??0,right:report?.right??1,mode:report?.mode||'all'};
		command=fresh?{scan:next(),seq:1,...state}:
			{scan:command.scan,seq:command.seq+1,...state,...edit};
		busy=true;box.ariaBusy='true';
		if(fresh){
			if(!report || report.error){
				box.replaceChildren();
				strong(box,'qr-title',tr('周额度复盘'));
			}
			progressBox=div(box,'qr-progress');
			box.firstElementChild.after(progressBox);
			span(progressBox,'qr-caption').role='status';
			element(progressBox,'progress');
			note(progressBox,tr('可关闭面板，后台会继续读取。同账号的对话可复用结果。'));
			progress({stage:'discover',seconds:0});
			for(const control of box.querySelectorAll('button,select,input'))control.disabled=true;
		}
		watchReply();
		notifyRunner();
	}
	// Hidden documents cannot receive a report. Give the host a chance to
	// deliver completed work after visibility returns, even after a long sleep.
	function watchReply(){
		clearTimeout(timeout);
		if(!busy || disposed || document.hidden)return;
		timeout=setTimeout(()=>{
			if(disposed || !busy || document.hidden)return;
			busy=false;command=null;report={error:'timeout'};box.ariaBusy='false';
			render();pendingFocus=null;
		},command.seq===1?150000:15000);
	}
	function visibility(){
		watchReply();
		if(busy && !document.hidden)notifyRunner();
	}
	document.addEventListener('visibilitychange',visibility);
	function note(parent,text){return div(parent,'qr-info',text);}
	function disclosure(parent,name,label,open,fn){
		const control=button(parent,name,label,()=>{
			open=!open;
			control.ariaExpanded=String(open);
			fn(open);
		});
		control.ariaExpanded=String(open);
		return control;
	}
	function plot(a,b,first,second){
		const all=report.mode==='all',timed=report.mode.startsWith('h');
		const chart=div(box,'qr-chart'),head=div(chart,'qr-chart-head');
		strong(head,null,tr('重置后周额度已用'));
		const legend=div(head,'qr-plot-legend');
		function track(c,metric,raw,reference){
			const name=reference?tr('参照周期'):tr('选中周期'),ink=reference?'var(--sub)':'var(--blue)';
			const stop=metric?(all?c.end:metric.at):null,used=metric?(all?c.used:metric.used):null;
			const key=span(legend,'qr-plot-key');
			key.toggleAttribute('data-reference',reference);
			span(key,null,a!==b && day(a.start)===day(b.start)?stamp(c.start):day(c.start));
			strong(key,null,pct(used));
			const duration=stop==null?null:stop-c.start;
			if(duration!=null)span(key,null,spanTime(duration));
			key.title=name+' · '+stamp(c.start);
			key.ariaLabel=key.title+' · '+key.textContent;
			const points=[];
			if(stop!=null)for(const [at,v,gap] of raw){
				if(at>stop)break;
				if(at>=c.start)points.push({t:at-c.start,v,gap});
			}
			// A quota threshold has an exact observation even if downsampled away.
			// A time target only gives a nearby value, never a point at the target.
			if(!all&&!timed&&duration!=null&&used!=null&&points.at(-1)?.t!==duration){
				const prev=points.at(-1),gap=!prev||duration-prev.t>hour/2;
				points.push({t:duration,v:used,gap});
			}
			return {name,ink,duration,points,reference,used};
		}
		const tracks=[track(a,first,report.detail.series,false)];
		if(a!==b)tracks.push(track(b,second,report.other,true));
		const times=[...new Set(tracks.flatMap(s=>s.points.map(p=>p.t)))].sort((x,y)=>x-y);
		if(!times.length){div(chart,'qr-plot-empty',tr('所选范围内暂无观测'));return;}
		const length=Math.max(1,...tracks.map(s=>s.duration??0));
		const peak=Math.max(...tracks.flatMap(s=>[s.used??0,...s.points.map(p=>p.v)]));
		const ceiling=Math.min(100,Math.max(20,Math.ceil((peak+3)/10)*10));
		const x=t=>100*t/length,y=v=>100*(1-v/ceiling),svg=svgElement;
		const plotArea=div(chart,'qr-plot'),art=svg(plotArea,'svg',{width:'100%',height:'100%','aria-hidden':'true'});
		for(const v of [0,ceiling/2,ceiling]){
			const top=y(v)+'%';
			span(plotArea,'qr-y',pct(v)).style.top=top;
			svg(art,'line',{x1:0,x2:'100%',y1:top,y2:top,stroke:'var(--edge)','stroke-dasharray':'3 4'});
		}
		const axis=div(chart,'qr-times');
		for(let i=0;i<=4;i++)span(axis,null,spanTime(i*length/4)).style.left=25*i+'%';
		const fade=svg(svg(art,'defs'),'linearGradient',{id:'qr-area',x1:0,y1:0,x2:0,y2:1});
		svg(fade,'stop',{'stop-color':'var(--blue)','stop-opacity':.17});
		svg(fade,'stop',{offset:1,'stop-color':'var(--blue)','stop-opacity':.015});
		const layer=svg(art,'svg',{width:'100%',height:'100%',viewBox:'0 0 100 100',preserveAspectRatio:'none',overflow:'visible'});
		for(const s of tracks.slice().reverse()){
			const {ink,duration,points,reference}=s;
			if(!all&&duration!=null&&(!timed||duration!==tracks[0].duration||!reference)){
				const end=x(duration)+'%';
				svg(art,'line',{class:'qr-cut',x1:end,x2:end,y1:0,y2:'100%',stroke:ink,opacity:.5,'stroke-dasharray':'3 3'});
			}
			const runs=[];
			for(const p of points){
				if(!runs.length||p.gap)runs.push([]);
				runs.at(-1).push(p);
			}
			for(const run of runs){
				const start=run[0],last=run.at(-1);
				if(start!==last){
					const coords=run.map(p=>x(p.t)+','+y(p.v)).join(' ');
					if(!reference)svg(layer,'polygon',{points:x(start.t)+',100 '+coords+' '+x(last.t)+',100',fill:'url(#qr-area)'});
					svg(layer,'polyline',{points:coords,stroke:ink,fill:'none','stroke-width':reference?2:2.5,
						'stroke-dasharray':reference?'5 5':'none','stroke-linejoin':'round','vector-effect':'non-scaling-stroke'});
				}
				for(const p of start===last?[start]:[start,last])
					svg(art,'circle',{cx:x(p.t)+'%',cy:y(p.v)+'%',r:3.5,fill:ink,stroke:'var(--bg)','stroke-width':1.5});
			}
			s.dot=svg(art,'circle',{r:5,fill:ink,stroke:'var(--bg)','stroke-width':2,visibility:'hidden'});
		}
		const read=div(chart,'qr-read');
		const hint=tr('重置后经过时间与周额度已用比例。观测间隔超过 30 分钟时断线。');
		if(timed)div(chart,'qr-info',tr('图例取截止前后 30 分钟内的最近读数，曲线只画截止前及当时的观测。'));
		const guide=svg(art,'line',{y1:0,y2:'100%',stroke:'var(--sub)',opacity:.6,'stroke-dasharray':'3 3'});
		const slider=element(plotArea,'input','qr-slider');
		slider.type='range';slider.min='0';slider.max=String(times.length-1);
		slider.ariaLabel=tr('逐次查看周额度已用比例');
		// Never interpolate or snap across missing stretches. Each side reports its own sample time.
		function nearest(rows,t){
			const i=rows.findIndex(p=>p.t>=t);
			if(i<0)return;
			const p=rows[i];
			if(p.t===t)return p;
			if(!i||p.gap)return;
			return p.t-t<t-rows[i-1].t?p:rows[i-1];
		}
		let chosen=times.length-1;
		function show(t){
			const values=tracks.map(s=>{
				const p=t==null?null:nearest(s.points,t);
				s.dot.setAttribute('visibility',p?'visible':'hidden');
				if(p){
					s.dot.setAttribute('cx',x(p.t)+'%');
					s.dot.setAttribute('cy',y(p.v)+'%');
				}
				return s.name+' '+(p?spanTime(p.t)+' · '+pct(p.v):missing);
			}).join('　');
			read.textContent=t==null?hint:values;
			guide.setAttribute('visibility',t==null?'hidden':'visible');
			if(t!=null){
				guide.setAttribute('x1',x(t)+'%');guide.setAttribute('x2',x(t)+'%');
				if(t===times[chosen])slider.ariaValueText=values;
			}
		}
		function choose(i){
			chosen=i;slider.value=String(i);show(times[i]);
		}
		function restore(){show(slider.matches(':focus')?times[chosen]:null);}
		function inspect(e){
			if(!usable()||!box.contains(chart))return;
			const rect=plotArea.getBoundingClientRect();
			if(!rect.width)return;
			const t=length*Math.min(1,Math.max(0,(e.clientX-rect.left)/rect.width));
			const i=times.reduce((best,v,j)=>Math.abs(t-v)<Math.abs(t-times[best])?j:best,0);
			const snap=Math.abs(times[i]-t)*rect.width<=6*length;
			if(e.type==='pointerdown'||e.buttons===1&&slider.matches(':focus'))choose(i);
			else show(snap?times[i]:t);
		}
		slider.oninput=()=>choose(Number(slider.value));
		slider.onfocus=restore;
		slider.onblur=()=>show(null);
		plotArea.onpointerdown=e=>{
			if(e.button!==0||!e.isTrusted||!usable())return;
			e.preventDefault();slider.focus({preventScroll:true});inspect(e);
		};
		plotArea.onpointermove=inspect;
		plotArea.onpointerleave=restore;
		choose(chosen);show(null);
	}
	function signed(v,unit){
		const n=Number(v.toFixed(2));
		return (n>0?'+':n<0?'−':'')+num(Math.abs(n),2)+unit;
	}
	function cache(v){return v.input&&!v.missing?v.cached*100/v.input:null;}
	function priced(v){return v?.priced>0 && v.priced===v.count && v.usd!=null;}
	function selectors(a,b){
		const controls=div(box,'qr-selectors'),choices=report.rows.map(title);
		select(controls,'left',tr('选中周期'),choices,report.left,k=>pick(+k,+k===report.right?report.left:report.right));
		if(a===b)return;
		const swap=button(controls,'swap','',()=>pick(report.right,report.left));
		icon(swap,'count');
		swap.ariaLabel=swap.title=tr('交换选中周期与参照周期');
		select(controls,'right',tr('参照周期'),choices,report.right,k=>pick(+k===report.left?report.right:report.left,+k));
		const auto=tr('自动')+' · '+modes[recommend(a,b)];
		select(controls,'mode',tr('对比范围'),{auto,...modes},mode,k=>{
			mode=k;
			pick(report.left,report.right);
		});
	}
	function comparison(a,b){
		selectors(a,b);
		const single=a===b,all=report.mode==='all',first=all?a.all:a.match,second=single?null:all?b.all:b.match;
		const points=(c,v)=>all?c.used:v.used;
		const elapsed=(c,v)=>(all?c.end:v.at)-c.start;
		const same=validPlan(a,b),sparse=a.sparse||b.sparse;
		const comparable=!single && same && !sparse && first?.count && second?.count;
		const uneven=all && !single && Math.abs(elapsed(a,first)-elapsed(b,second))>hour/2;
		// Do not imply a drop in consumption when a short, open cycle falls
		// back to lifetime totals. An explicit totals comparison is still available.
		const compareTotals=comparable && !(mode==='auto' && uneven);
		const canConvert=prefs.currency!=='CNY'||report.info.fx>0;
		const perPoint=(c,v,key)=>!c.sparse && same && points(c,v)>0 && v.count?v[key]/points(c,v):null;
		const integer=n=>fmt(Math.round(n)),small=n=>compact(Math.round(n));
		function delta(x,y,kind,allowed){
			if(!allowed || x==null || y==null)return missing;
			if(kind==='coverage')return x.count && y.count?
				signed(100*(x.priced/x.count-y.priced/y.count),' '+tr('百分点')):missing;
			if(kind==='points')return signed(x-y,' '+tr('百分点'));
			return y?signed(100*(x/y-1),'%'):missing;
		}
		function conclusion(){
			if(single)return tr('仅有一个周期，暂无参照。');
			if(!same)return tr('套餐不同或未知，单位额度不宜直接比较。');
			if(sparse)return tr('观测稀疏，缺少可靠的对比依据。');
			if(!comparable)return tr('未达到目标或缺少响应，暂不比较。');
			if(points(a,first)==null||points(b,second)==null)return tr('截止附近缺少额度读数，仅对比本机用量。');
			if(uneven){
				return tr('两期时长不同')+' · '+spanTime(elapsed(a,first))+' / '+spanTime(elapsed(b,second));
			}
			if(report.mode.startsWith('p'))
				return tr('首次达到目标的用时')+' · '+spanTime(elapsed(a,first))+' / '+spanTime(elapsed(b,second));
			const used=Number((points(a,first)-points(b,second)).toFixed(2)),out=first.output-second.output;
			const cost=used<0?tr`少用 ${num(-used,2)} 个百分点`:used>0?tr`多用 ${num(used,2)} 个百分点`:tr('已用额度相同');
			const output=out<0?tr`少输出 ${compact(-out)} Token`:out>0?tr`多输出 ${compact(out)} Token`:tr('输出量相同');
			return cost+' · '+output;
		}
		const hero=div(box,'qr-hero'),lead=div(hero,'qr-lead');
		lead.role='status';
		span(lead,'qr-badge',modes[report.mode]);
		strong(lead,null,conclusion());
		const cards=div(hero,'qr-numbers');
		function summary(label,read,format,kind){
			const x=first?read(a,first):null,y=second?read(b,second):null;
			const card=div(cards,'qr-stat');
			span(card,null,label);
			bigNumber(card,x==null?missing:format(x));
			if(!single){
				const ref=div(card,'qr-baseline');
				span(ref,null,tr('参照周期')+' '+(y==null?missing:format(y)));
				const change=delta(x,y,kind,kind==='perPoint'?comparable:compareTotals);
				if(change!==missing)strong(ref,null,change);
			}
		}
		summary(tr('周额度已用'),points,pct,'points');
		summary(tr('输出 Token'),(_,v)=>v.output,small);
		summary(tr('每点输出 Token'),(c,v)=>perPoint(c,v,'output'),small,'perPoint');
		plot(a,b,first,second);
		const section=div(box,'qr-table');
		function metrics(){
			section.replaceChildren();
			const table=element(section,'table','qr-metrics');
			table.ariaLabel=tr('周期对比')+' · '+modes[report.mode];
			const headings=element(element(table,'thead'),'tr');
			const labels=[tr('本机指标'),tr('选中周期')];
			if(!single)labels.push(tr('参照周期'),tr('变化'));
			for(const label of labels)element(headings,'th',null,label).scope='col';
			const body=element(table,'tbody');
			function add(label,read,format=fmt,kind){
				const row=element(body,'tr','qr-line'),x=first?read(a,first):null,y=second?read(b,second):null;
				element(row,'th',null,label).scope='row';
				element(row,'td',null,x==null?missing:format(x));
				if(single)return;
				element(row,'td',null,y==null?missing:format(y));
				const ok=(kind==='perPoint'?comparable:compareTotals) &&
					(kind!=='priced'||priced(first)&&priced(second)) && (format!==money||canConvert);
				element(row,'td',null,delta(x,y,kind,ok));
			}
			add(tr('总 Token'),(_,v)=>v.total,more?fmt:small);
			add(tr('响应数'),(_,v)=>v.count);
			add(tr('API 等价费用'),(_,v)=>v.usd,money,'priced');
			if(first?.count&&!priced(first)||second?.count&&!priced(second)){
				const coverage=v=>v?fmt(v.priced)+' / '+fmt(v.count):missing;
				note(section,tr('已计价 / 总响应')+' · '+coverage(first)+(single?'':'　'+coverage(second))+' · '+
					tr('未完整计价，暂停费用比较。')).classList.add('qr-warning');
			}
			if(!more)return;
			add(tr('经过时间'),elapsed,spanTime);
			add(tr('周额度已用'),points,pct,'points');
			add(tr('非缓存输入'),(_,v)=>v.missing?null:v.input-v.cached);
			add(tr('输出 Token'),(_,v)=>v.output);
			add(tr('其中推理'),(_,v)=>v.reasoning);
			add(tr('输入缓存率'),(_,v)=>cache(v),pct,'points');
			add(tr('长输入占比'),(_,v)=>priced(v)?100*v.long/v.count:null,pct,'points');
			add(tr('主对话数'),(_,v)=>v.chats);
			if(report.info.includeAgents){
				add(tr('子智能体'),(_,v)=>v.agents);
				add(tr('子智能体占比'),(_,v)=>v.total?100*v.child/v.total:null,pct,'points');
			}
			add(tr('活跃日'),(_,v)=>v.days);
			add(tr('已计价 / 总响应'),(_,v)=>v,v=>fmt(v.priced)+' / '+fmt(v.count),'coverage');
			add(tr('每点总 Token'),(c,v)=>perPoint(c,v,'total'),integer,'perPoint');
			add(tr('每点输出 Token'),(c,v)=>perPoint(c,v,'output'),integer,'perPoint');
			add(tr('每点 API 折算'),(c,v)=>priced(v)?perPoint(c,v,'usd'):null,money,'perPoint');
			if(Number(prefs.subFee)>0){
				const fee=(c,v)=>{
					const upto=all?c.end:v.at;
					let fraction=0;
					for(let t=c.start;t<upto;){
						const d=new Date(t),y=d.getFullYear(),m=d.getMonth(),start=+new Date(y,m,1),end=+new Date(y,m+1,1);
						fraction+=(Math.min(end,upto)-t)/(end-start);t=end;
					}
					return !c.sparse && fraction>0?fraction*Number(prefs.subFee):null;
				};
				add(tr('按时长分摊月费'),fee,v=>(prefs.subFeeCurrency==='CNY'?'¥':'$')+num(v,2));
				add(tr('等价费用 / 分摊月费'),(c,v)=>{
					const cost=fee(c,v),rate=prefs.subFeeCurrency==='CNY'?report.info.fx:1;
					return cost && rate && priced(v) && same?v.usd*rate/cost:null;
				},v=>num(v,2)+'×','priced');
				note(section,tr('按当前设置的月费和当地日历月分摊。套餐变更前的历史月费可能不同。'));
			}
		}
		metrics();
		const footer=div(box,'qr-between');
		const toggle=disclosure(footer,'more',more?tr('收起指标'):tr('全部指标'),more,open=>{
			more=open;toggle.textContent=more?tr('收起指标'):tr('全部指标');
			metrics();
			toggle.scrollIntoView({block:'nearest'});
		});
		if(report.mode.startsWith('p'))note(footer,tr('取首次达到目标的上报，未达目标时留空。'));
		const project=report.detail.projects[0];
		if(project && a.all.total){
			const link=button(box,'project','',()=>{dimension='projects';switchView('usage');});
			span(link,'qr-info',tr('选中周期 · 整期'));
			strong(link,null,project.name||tr('未知'));
			span(link,null,pct(100*project.total/a.all.total)+' · '+compact(project.total)+' Token');
			span(link,'qr-next','›');
		}
		note(box,tr('每点按周额度已用百分点计算。账号可能含其他设备和共享消耗，API 折算仅为可计价文本的参考值。')+' '+(report.info.date||''));
	}
	function breakdown(c){
		const {rows,left,right,detail}=report;
		const controls=div(box,'qr-detail-controls');
		select(controls,'left',tr('选中周期'),rows.map(title),left,k=>pick(+k,+k===right?left:right));
		select(controls,'dimension',tr('本期明细'),dims,dimension,key=>{
			dimension=key;
			draw();
		});
		const body=div(box,'qr-breakdown');
		function draw(){
			body.replaceChildren();
			const items=detail[dimension],total=c.all.total;
			const top=div(body,'qr-hero'),head=div(top,'qr-lead');
			span(head,'qr-badge',c.open?tr('本期截至当前'):tr('选中周期 · 整期'));
			span(head,'qr-info',stamp(c.start)+' – '+stamp(c.end));
			const amount=bigNumber(top,compact(total)+' Token');
			amount.title=fmt(total);
			if(!items.length||!total){
				note(top,tr('暂无本机用量'));
				return;
			}
			const stack=div(top,'qr-stack'),legend=div(top,'qr-legend');
			function mark(parent,name,index,value){
				const color=index==null?'var(--edge)':'var(--cat-'+(index+1)+')';
				const part=span(stack);
				part.style.background=color;
				part.style.flex=String(value)+' 1 0';
				part.title=name+' · '+pct(100*value/total);
				const key=span(parent);
				span(key,'qr-key').style.background=color;
				span(key,null,name);
			}
			const table=div(body,'qr-rank');
			const labels=div(table,'qr-labels');
			for(const text of [dims[dimension],'Token',tr('占比'),tr('API 等价费用')])span(labels,null,text);
			let rest=total;
			items.forEach((r,i)=>{
				const name=r.name||tr('未知');
				const id=identity(c)+'|'+dimension+'|'+i;
				const open=expanded.get(id)===r.name;
				const row=disclosure(table,'break','',open,value=>{
					if(value)expanded.set(id,r.name);else expanded.delete(id);
					extra.hidden=!value;
				});
				row.dataset.focus='break-'+i;
				const title=span(row,'qr-name');
				strong(title,null,name);
				if(dimension==='threads' && r.project)span(title,'qr-info',r.project);
				strong(row,null,compact(r.total)).title=fmt(r.total);
				span(row,null,pct(100*r.total/total));
				span(row,null,money(r.usd)+(r.priced&&r.priced<r.count?' *':''));
				const extra=div(table,'qr-extra');
				extra.hidden=!open;
				if(dimension==='threads' && r.first && r.last)span(extra,null,stamp(r.first)+' – '+stamp(r.last));
				const stat=(label,value)=>strong(span(extra,null,label+' '),null,value);
				stat(tr('响应数'),fmt(r.count));
				stat(tr('输出 Token'),fmt(r.output));
				stat(tr('输入缓存率'),pct(cache(r)));
				stat(tr('已计价 / 总响应'),fmt(r.priced)+' / '+fmt(r.count));
				if(r.count&&!priced(r))span(extra,'qr-warning',tr('未完整计价，暂停费用比较。'));
				// The palette provides six distinguishable series. Keep all ten
				// rows available for inspection even when the bar groups the tail.
				if(i<6){
					mark(legend,name,i,r.total);
					rest-=r.total;
				}
			});
			if(rest>0)mark(legend,tr('其他')+' '+pct(100*rest/total),null,rest);
			note(body,tr('按本期总 Token 取前十。匿名编号仅供本次扫描比较，分区按当前归属。'));
			if(items.some(r=>r.priced>0 && r.priced<r.count))note(body,tr('* 费用仅含已计价响应。'));
		}
		draw();
	}
	function evidence(block,c,i){
		const older=report.rows[i+1],newer=report.rows[i-1];
		note(block,tr('推算区间')+' '+stamp(c.start)+' – '+stamp(c.end)+' · '+fmt(c.samples)+' '+tr('次观测')+
			(c.sparse?' · '+tr('观测稀疏'):''));
		note(block,tr('最后上报')+' '+stamp(c.last)+' · '+pct(c.used)+' · '+tr('原重置时间')+' '+stamp(c.reset));
		strong(block,null,tr('本期开始原因')+' · '+reason(c));
		note(block,tr('自动判断')+' · '+causes[c.cause]);
		if(older){
			note(block,stamp(older.last)+'  '+pct(older.used)+' → '+stamp(c.first)+'  '+pct(c.initial));
			if(c.start<older.reset && c.plan===older.plan && c.plan){
				const recovered=older.used-c.initial;
				if(recovered>0)note(block,tr('较原计划提前')+' '+spanTime(older.reset-c.start)+' · '+
					tr('观测恢复')+' '+num(recovered,2)+' '+tr('个百分点'));
				if(c.label==='card' && newer && newer.start<older.reset && !c.sparse &&
					newer.plan===c.plan && c.initial===0)
					note(block,tr('到下一次提前重置前，超出原余额的已用量估算')+' '+
						num(Math.max(0,c.used-(100-older.used)))+' '+tr('个百分点'));
			}
		}
		if(report.readOnly)return note(block,tr('无法安全读取本机标注，已暂停编辑。'));
		const controls=div(block,'qr-actions');
		const choices=Object.fromEntries(manual.map(v=>[v,causes[v]]));
		const key=identity(c);
		const s=select(controls,'label',tr('重置原因'),choices,drafts.get(key)??c.label,()=>{
			save.disabled=s.value===c.label;
			if(save.disabled)drafts.delete(key);else drafts.set(key,s.value);
		});
		const save=button(controls,'save',tr('保存标注'),()=>{if(manual.includes(s.value))ask({set:s.value});});
		save.disabled=s.value===c.label;
		note(block,tr('仅在本机保存原因。恢复自动判断后保存可移除标注。标注不改变用量或周期边界。'));
		if(report.failed)note(block,tr('未能保存。请重新读取后核对标注。')).role='alert';
	}
	function history(parent){
		const {left,right,rows}=report;
		const top=div(parent,'qr-between qr-history-tools');
		strong(top,null,tr('历史周期')+' · '+fmt(rows.length));
		const choices=div(top,'qr-actions');
		if(rows.length>1){
			const swap=button(choices,'exchange',tr('交换'),()=>pick(right,left));
			icon(swap,'count');
			swap.ariaLabel=tr('交换选中周期与参照周期');
		}
		const back=button(choices,'return',tr('查看对比')+' ›',()=>switchView('compare'));
		if(rows.length>1)back.title=title(rows[left])+' / '+title(rows[right]);
		const section=div(parent,'qr-list');
		for(const [i,c] of rows.entries()){
			const row=div(section,'qr-row');
			row.tabIndex=-1;
			const chosen=i===left,reference=i===right && !chosen;
			row.toggleAttribute('data-selected',chosen);
			row.toggleAttribute('data-reference',reference);
			const name=div(row,'qr-cycle');
			const sameDay=day(c.start)===day(c.end);
			strong(name,null,day(c.start)+' '+time(c.start)+' – '+(sameDay?'':day(c.end)+' ')+time(c.end));
			span(name,'qr-info',c.plan?.toUpperCase()||missing);
			if(c.open)span(name,'qr-badge',tr('进行中'));
			if(c.sparse)span(name,'qr-warning',tr('观测稀疏'));
			note(name,spanTime(c.end-c.start)+' · '+reason(c));
			name.title=stamp(c.start)+' – '+stamp(c.end);
			const meter=div(row,'qr-meter');
			span(span(meter,'qr-track')).style.width=c.used+'%';
			strong(meter,null,pct(c.used));
			meter.title=tr('末报已用')+' · '+stamp(c.last);
			const totals=div(row,'qr-totals');
			strong(totals,null,compact(c.all.total)+' Token').title=fmt(c.all.total);
			note(totals,money(c.all.usd)+(c.all.priced&&c.all.priced<c.all.count?' *':''));
			const actions=div(row,'qr-actions');
			function assign(name,text,pressed,fn){
				const control=button(actions,name,text,fn);
				control.ariaLabel=text+' · '+title(c);
				control.dataset.focus=name+'-'+i;
				control.ariaPressed=String(pressed);
				control.disabled=chosen || reference;
			}
			assign('pick',chosen?tr('已选中'):tr('选中'),chosen,()=>pick(i,right));
			if(rows.length>1)assign('ref',reference?tr('参照中'):tr('设为参照'),reference,()=>pick(left,i));
		}
		if(rows.some(c=>c.all.priced && c.all.priced<c.all.count))note(parent,tr('* 费用仅含已计价响应。'));
		const gains=div(parent,'qr-segment'),groups=new Map();
		strong(gains,null,tr('提前重置汇总'));
		for(const [i,c] of report.rows.entries()){
			const prior=report.rows[i+1];
			if(!prior || !c.plan || prior.plan!==c.plan || c.start>=prior.reset || c.initial>=prior.used)continue;
			const key=c.plan.toUpperCase()+' · '+reason(c);
			const row=groups.get(key)||{count:0,value:0};
			row.count++;
			row.value+=prior.used-c.initial;
			groups.set(key,row);
		}
		for(const [key,v] of groups){
			const row=div(gains,'qr-between');
			span(row,null,key);
			strong(row,null,'× '+fmt(v.count)+' · '+num(v.value,2)+' '+tr('个百分点'));
		}
		note(gains,tr('仅汇总同套餐的提前恢复量。批次匹配只是时间线索，疑似用卡未经兑换记录证实。'));
		exportRows(parent);
	}
	function exportRows(parent){
		const bar=div(parent,'qr-actions'),status=span(parent,'qr-info');
		status.role='status';
		function encode(md){
			const rows=[[tr('推算起点'),tr('结束或截止'),tr('本期开始原因'),tr('套餐'),tr('末报已用'),
				tr('总 Token'),tr('输出 Token'),'USD',tr('已计价 / 总响应'),tr('观测稀疏'),tr('进行中')]];
			for(const c of report.rows)rows.push([new Date(c.start).toISOString(),new Date(c.end).toISOString(),
				reason(c),c.plan||missing,pct(c.used),c.all.total,c.all.output,c.all.usd??'',
				c.all.priced+' / '+c.all.count,Number(c.sparse),Number(c.open)]);
			if(md)rows.splice(1,0,rows[0].map(()=>'---'));
			return rows.map(r=>r.map(v=>md?String(v):'"'+String(v).replaceAll('"','""')+'"').join(md?' | ':',')).join('\r\n');
		}
		button(bar,'csv',tr('导出周期 CSV'),()=>{
			status.textContent=exporter.save('csv','weekly','\uFEFF'+encode(false))?
				tr('已请求下载。也可在预览中复制。'):tr('下载失败，请按 Ctrl+C 复制。');
			previewType='csv';preview.value=encode(false);preview.hidden=false;
		});
		button(bar,'md',tr('Markdown 简报'),()=>{
			previewType='md';preview.hidden=false;preview.value=encode(true);preview.focus();preview.select();
			status.textContent=tr('请按 Ctrl+C 复制');
		});
		const preview=element(parent,'textarea','qr-preview');
		preview.readOnly=true;preview.hidden=true;preview.ariaLabel=tr('汇总导出内容');
		if(previewType){preview.value=encode(previewType==='md');preview.hidden=false;}
		note(parent,tr('导出全部已列周期的汇总，时间使用 UTC，不含项目名和对话标识。'));
	}
	function switchView(key){
		if(view===key)return;
		view=key;
		render({key});
		box.scrollIntoView({block:'start'});
	}
	function render(before){
		before??=rememberFocus();
		box.replaceChildren();
		const header=div(box,'qr-between qr-header');
		progressBox=null;
		strong(header,'qr-title',tr('周额度复盘'));
		const tools=div(header,'qr-tools');
		const reload=button(tools,'reload',tr('重新读取'),()=>ask({},true));
		icon(reload,'refresh');
		if(report?.error==='account')return note(box,tr('无法核实 CLI 默认账号和用户。可刷新额度，或打开已有主对话查看复盘。'));
		if(report?.error==='timeout')return note(box,tr('等待复盘结果超时，请重新读取。'));
		if(!report || report.error)return note(box,report?.error==='scope'?
			tr('当前主对话没有可核实的账号和用户范围，无法合并历史。'):tr('读取失败，请重新读取。'));
		const {rows,info,left,right}=report;
		const a=rows[left],b=rows[right],warning=info.limited||info.conflict||info.unplaced||info.partial||info.skipped||info.omitted;
		const summary=warning?(info.partial?tr('部分会话')+' '+fmt(info.partial):tr('仅覆盖部分历史')):tr('读取详情');
		const source=div(box,'qr-disclosure');
		const details=disclosure(tools,'source',summary,showSource,v=>{showSource=v;source.hidden=!v;});
		details.classList.toggle('qr-warning',!!warning);
		tools.prepend(details);
		tools.prepend(span(tools,'qr-info',tr('同账号本机用量')+' · '+scope()));
		source.hidden=!showSource;
		note(source,stamp(info.now)+' · '+tr('同账号本机用量')+' · '+
			(info.includeAgents?tr('包含子智能体'):tr('仅主对话')));
		if(info.files>0)note(source,tr('已检查文件')+' '+fmt(info.files)+' · '+tr('复用文件')+' '+fmt(info.reused));
		if(warning || info.excluded){
			note(source,[info.limited&&tr('仅覆盖部分历史'),info.conflict&&tr('存在冲突上报'),
				tr('跳过日志')+' '+fmt(info.skipped),tr('部分会话')+' '+fmt(info.partial),
				tr('范围外响应')+' '+fmt(info.excluded),tr('未归期响应')+' '+fmt(info.unplaced),
				tr('省略早期周期数')+' '+fmt(info.omitted)].filter(Boolean).join(' · '));
		}
		if(!rows.length)return note(box,tr('未找到同账号的周额度上报。'));
		if(changed)note(box,tr('所选周期已不在记录中，已调整对比选择。')).role='status';
		const bar=div(box,'qr-nav'),tabs=div(bar,'qr-tabs');
		for(const [key,label,symbol] of [['compare',tr('周期对比'),'home'],['usage',tr('用量去向'),'total'],
			['history',tr('历史周期'),'requests']]){
			const tab=button(tabs,key,label,()=>switchView(key));
			icon(tab,symbol);
			tab.ariaPressed=String(view===key);
		}
		navigateButtons(tabs,tr('周额度复盘'));
		const block=div(box,'qr-disclosure');
		const actions=div(bar,'qr-tools');
		const reasonButton=disclosure(actions,'reason',reason(a),showCause,v=>{showCause=v;block.hidden=!v;});
		reasonButton.title=tr('本期开始原因')+' · '+title(a);
		icon(reasonButton,'refresh');
		if(openRequests && a.all.count)button(actions,'requests',tr('查看整期请求'),()=>{
			const {start,end,initial,used,sparse,first,last}=a;
			openRequests({scan:command.scan,seq:command.seq,left},{start,end,initial,used,sparse,first,last});
		});
		block.hidden=!showCause;
		evidence(block,a,left);
		if(view==='compare')comparison(a,b);
		if(view==='usage')breakdown(a);
		const past=div(box,'qr-past');
		past.hidden=view!=='history';
		history(past);
		restoreFocus(before);
	}
	// A refresh may insert or expire cycles. Match within this mounted view by
	// the first observation, never by a relative index or a conversation ID.
	function settle(data){
		const {rows}=data;
		if(data.error || !rows.length){
			selection=null;
			drafts.clear();expanded.clear();previewType=null;
			return false;
		}
		if(command.set && !data.failed && rows[data.left].label===command.set)drafts.delete(identity(rows[data.left]));
		if(data.failed)showCause=true;
		if(command.seq===1 && !data.cached){
			changed=false;
			const keys=rows.map(identity);
			for(const key of drafts.keys())if(!keys.includes(key))drafts.delete(key);
			// Anonymous chat numbers can be reassigned by the next scan.
			for(const key of expanded.keys())if(key.includes('|threads|'))expanded.delete(key);
			let left=0,right=Math.min(1,rows.length-1);
			if(selection){
				const [l,r]=selection.map(key=>keys.indexOf(key));
				changed=l<0 || r<0;
				left=l>=0?l:r===0?right:0;
				right=r>=0 && r!==left?r:left===0?Math.min(1,rows.length-1):0;
			}
			const desired=range(rows[left],rows[right]);
			if(data.left!==left || data.right!==right || data.mode!==desired){
				// The reader already owns the scan. Request only the selected
				// projection, without ever replaying a pending annotation.
				report=data;
				ask({left,right,mode:desired});
				return true;
			}
		}
		// A cached preview can predate the latest reset. Do not pin the preview
		// pair before the first fresh result.
		if(!data.cached)selection=[identity(rows[data.left]),identity(rows[data.right])];
		return false;
	}
	return {
		start:()=>ask({},true),
		request:()=>usable()?command:null,
		deliver(data){
			if(!usable() || !busy || !command || data.scan!==command.scan || data.seq!==command.seq)return false;
			if(data.progress){progress(data.progress);return true;}
			clearTimeout(timeout);busy=false;
			if(settle(data))return true;
			box.ariaBusy='false';report=data;
			delete command.set;
			render(rememberFocus()||pendingFocus);
			pendingFocus=null;
			if(data.cached)ask({},true);
			return true;
		},
		dispose(){
			disposed=true;clearTimeout(timeout);
			document.removeEventListener('visibilitychange',visibility);
			drafts.clear();expanded.clear();selection=pendingFocus=null;
			report=command=null;exporter.dispose();box.replaceChildren();
		}
	};
})
