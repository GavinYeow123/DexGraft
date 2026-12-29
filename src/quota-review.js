(function createReview({box,tr,element,div,strong,span,btn,svgElement,fmt,short,fullyVisible,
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
	const stamp=t=>new Date(t).toLocaleString(uiLocale,{year:'numeric',month:'2-digit',day:'2-digit',
		hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
	const num=(v,n=1)=>Number.isFinite(v)?v.toLocaleString(uiLocale,{maximumFractionDigits:n}):missing;
	const pct=v=>v==null?missing:num(v,2)+'%',spanTime=v=>num(v/hour,2)+' h';
	const title=c=>stamp(c.start)+' · '+(c.plan?.toUpperCase()||missing)+(c.open?' · '+tr('进行中'):'');
	const reason=c=>c.label==='auto'?causes[c.cause]:tr('手动标注')+' · '+causes[c.label];
	const money=(usd,unit=prefs.currency)=>usd==null?missing:unit==='CNY'?
		report.info.fx?'¥'+num(usd*report.info.fx,2):missing:'$'+num(usd,2);
	const usable=()=>!disposed && current() && box.isConnected;
	let command,report,disposed=false,busy=false,dimension='projects',timeout,progressBox;
	function button(parent,name,text,fn){
		const b=btn(parent,'qr-'+name,text);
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
		for(const [key,label] of Object.entries(choices)){
			const o=element(s,'option',null,label);
			o.value=key;o.selected=String(value)===key;
		}
		s.onchange=e=>{
			if(e.isTrusted && usable() && !busy && box.contains(s) && s.checkVisibility(fullyVisible) &&
				Object.hasOwn(choices,s.value))change(s.value);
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
		command=fresh?{scan:next(),seq:1,left:0,right:1,mode:'all'}:
			{scan:command.scan,seq:command.seq+1,left:report.left,right:report.right,mode:report.mode,...edit};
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
			for(const control of box.querySelectorAll('button,select'))control.disabled=true;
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
			render();
		},command.seq===1?150000:15000);
	}
	function visibility(){
		watchReply();
		if(busy && !document.hidden)notifyRunner();
	}
	document.addEventListener('visibilitychange',visibility);
	function line(parent,label,a,b){
		const row=div(parent,'qr-line');
		span(row,null,label);
		strong(row,null,a);
		if(b!=null)strong(row,'qr-second',b);
		return row;
	}
	function note(parent,text){return div(parent,'qr-info',text);}
	function plot(a,b){
		const length=Math.max(a.end-a.start,b.end-b.start,1);
		const desc=tr('重置后经过时间与周额度已用比例。观测间隔超过 30 分钟时断线。');
		const art=svgElement(box,'svg',{class:'qr-plot',role:'img','aria-label':desc});
		for(const v of [0,50,100]){
			const y=(92-v*.84)+'%';
			svgElement(art,'line',{x1:'10%',x2:'98%',y1:y,y2:y,stroke:'var(--edge)'});
			svgElement(art,'text',{x:'0%',y,dy:4,fill:'var(--sub)'}).textContent=v+'%';
		}
		function series(c,points,ink,dashed){
			let previous;
			for(const [t,v,gap] of points){
				const x=(10+88*(t-c.start)/length)+'%',y=(92-v*.84)+'%';
				if(previous && !gap)
					svgElement(art,'line',{x1:previous.x,y1:previous.y,x2:x,y2:y,stroke:ink,'stroke-width':2,
						'stroke-dasharray':dashed?'4 2':'none'});
				svgElement(art,'circle',{cx:x,cy:y,r:2,fill:ink});
				previous={x,y,t};
			}
		}
		series(b,report.other,'var(--alert)',true);
		series(a,report.detail.series,'var(--blue)',false);
		const axis=div(box,'qr-between');
		span(axis,null,'0 h');span(axis,null,spanTime(length));
		note(box,desc);
	}
	function comparison(a,b){
		const all=report.mode==='all',first=all?a.all:a.match,second=a===b?null:all?b.all:b.match;
		const table=div(box,'qr-metrics');
		line(table,modes[report.mode],tr('选中周期'),a===b?missing:tr('参照周期'));
		const add=(title,fn)=>line(table,title,...[[a,first],[b,second]].map(([c,v])=>v?fn(c,v):missing));
		const points=(c,v)=>all?c.used:v.used;
		add(tr('经过时间'),(c,v)=>spanTime((all?c.end:v.at)-c.start));
		add(tr('周额度已用'),(c,v)=>pct(points(c,v)));
		add(tr('总 Token'),(_,v)=>fmt(v.total));
		add(tr('非缓存输入'),(_,v)=>v.missing?missing:fmt(v.input-v.cached));
		add(tr('输出 Token'),(_,v)=>fmt(v.output));
		add(tr('其中推理'),(_,v)=>v.reasoning==null?missing:fmt(v.reasoning));
		add(tr('输入缓存率'),(_,v)=>v.input&&!v.missing?pct(v.cached*100/v.input):missing);
		add(tr('长输入占比'),(_,v)=>v.priced && v.priced===v.count?pct(100*v.long/v.count):missing);
		add(tr('主对话 / 子智能体'),(_,v)=>fmt(v.chats)+' / '+(report.info.includeAgents?fmt(v.agents):missing));
		if(report.info.includeAgents)add(tr('子智能体占比'),(_,v)=>v.total?pct(v.child*100/v.total):missing);
		add(tr('响应数 / 活跃日'),(_,v)=>fmt(v.count)+' / '+fmt(v.days));
		add(tr('已计价 / 总响应'),(_,v)=>fmt(v.priced)+' / '+fmt(v.count));
		add(tr('API 等价费用'),(_,v)=>money(v.usd));
		add(tr('每点总 Token'),(c,v)=>!c.sparse&&points(c,v)&&v.count?fmt(Math.round(v.total/points(c,v))):missing);
		add(tr('每点输出 Token'),(c,v)=>!c.sparse&&points(c,v)&&v.count?fmt(Math.round(v.output/points(c,v))):missing);
		add(tr('每点 API 折算'),(c,v)=>!c.sparse&&points(c,v)&&v.usd!=null&&v.priced===v.count?
			money(v.usd/points(c,v)):missing);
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
			add(tr('按时长分摊月费'),(c,v)=>{
				const cost=fee(c,v);
				return cost==null?missing:(prefs.subFeeCurrency==='CNY'?'¥':'$')+num(cost,2);
			});
			add(tr('等价费用 / 分摊月费'),(c,v)=>{
				const cost=fee(c,v),rate=prefs.subFeeCurrency==='CNY'?report.info.fx:1;
				return cost && rate && v.priced && v.priced===v.count?num(v.usd*rate/cost,2)+'×':missing;
			});
			note(box,tr('按当前设置的月费和当地日历月分摊。套餐变更前的历史月费可能不同。'));
		}
		if(a.plan!==b.plan || !a.plan)note(box,tr('套餐不同或未知，单位额度不宜直接比较。'));
		else if(first && second && second.total && first.count && !a.sparse && !b.sparse){
			const change=(first.total/second.total-1)*100;
			note(box,tr('较参照周期，总 Token 变化')+' '+(change>0?'+':'')+pct(change)+' · '+
				tr('输出 Token 变化')+' '+fmt(first.output-second.output));
		}
		if(!all)note(box,tr('取首次达到目标的上报，固定时长取前后 30 分钟内最近读数。未达目标或缺测显示空值。'));
	}
	function breakdown(c){
		const parent=div(box,'qr-segment');
		select(parent,'dimension',tr('本期明细'),dims,dimension,key=>{dimension=key;render();});
		const rows=report.detail[dimension];
		for(const r of rows){
			const row=div(parent,'qr-break');
			const name=span(row,null,r.name||tr('未知'));
			if(dimension==='threads'){
				if(r.project)span(name,'qr-info',' · '+r.project);
				if(r.first && r.last)div(name,'qr-info',stamp(r.first)+' – '+stamp(r.last));
			}
			span(row,null,short(r.total)+' · '+pct(100*r.total/c.all.total)+' · '+money(r.usd));
			const bar=div(row,'qr-bar');
			bar.style.width=(c.all.total?r.total*100/c.all.total:0)+'%';
		}
		note(parent,tr('按本期总 Token 取前十。匿名编号仅供本次扫描比较，分区按当前归属。'));
	}
	function evidence(c,i){
		const older=report.rows[i+1],newer=report.rows[i-1];
		const block=div(box,'qr-segment');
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
		const s=select(controls,'label',tr('重置原因'),choices,c.label,()=>{save.disabled=s.value===c.label;});
		const save=button(controls,'save',tr('保存标注'),()=>ask({set:s.value}));
		save.disabled=true;
		note(block,tr('仅在本机保存原因。恢复自动判断后保存可移除标注。标注不改变用量或周期边界。'));
		if(report.failed)note(block,tr('未能保存。请重新读取后核对标注。')).role='alert';
	}
	function history(){
		const gains=div(box,'qr-segment'),groups=new Map();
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
		const section=div(box,'qr-segment');
		strong(section,null,tr('历史周期')+' · '+fmt(report.rows.length));
		for(const [i,c] of report.rows.entries()){
			const b=button(section,'row','',()=>ask({left:i,right:i===report.right?report.left:report.right}));
			b.ariaPressed=String(report.left===i);
			strong(b,null,title(c));span(b,null,pct(c.used)+' · '+short(c.all.total)+' · '+money(c.all.usd));
			span(b,'qr-info',reason(c)+' · '+spanTime(c.end-c.start)+(c.sparse?' · '+tr('观测稀疏'):''));
		}
	}
	function exportRows(){
		const bar=div(box,'qr-actions'),status=span(box,'qr-info');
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
			preview.value=encode(false);preview.hidden=false;
		});
		button(bar,'md',tr('Markdown 简报'),()=>{
			preview.hidden=false;preview.value=encode(true);preview.focus();preview.select();
			status.textContent=tr('请按 Ctrl+C 复制');
		});
		const preview=element(box,'textarea','qr-preview');
		preview.readOnly=true;preview.hidden=true;preview.ariaLabel=tr('汇总导出内容');
		note(box,tr('导出全部已列周期的汇总，时间使用 UTC，不含项目名和对话标识。'));
	}
	function render(){
		box.replaceChildren();
		const header=div(box,'qr-between');
		progressBox=null;
		strong(header,'qr-title',tr('周额度复盘'));
		button(header,'reload',tr('重新读取'),()=>ask({},true));
		if(report?.error==='account')return note(box,tr('无法核实 CLI 默认账号和用户。可刷新额度，或打开已有主对话查看复盘。'));
		if(report?.error==='timeout')return note(box,tr('等待复盘结果超时，请重新读取。'));
		if(!report || report.error)return note(box,report?.error==='scope'?
			tr('当前主对话没有可核实的账号和用户范围，无法合并历史。'):tr('读取失败，请重新读取。'));
		const {rows,info,left,right}=report;
		note(box,stamp(info.now)+' · '+tr('同账号本机用量')+' · '+
			(info.includeAgents?tr('包含子智能体'):tr('仅主对话')));
		if(info.files>0)note(box,tr('已检查文件')+' '+fmt(info.files)+' · '+tr('复用文件')+' '+fmt(info.reused));
		if(info.limited || info.unplaced || info.excluded || info.partial){
			note(box,[info.limited&&tr('仅覆盖部分历史'),info.conflict&&tr('存在冲突上报'),
				tr('跳过日志')+' '+fmt(info.skipped),tr('部分会话')+' '+fmt(info.partial),
				tr('范围外响应')+' '+fmt(info.excluded),tr('未归期响应')+' '+fmt(info.unplaced),
				tr('省略早期周期数')+' '+fmt(info.omitted)].filter(Boolean).join(' · '));
		}
		if(!rows.length)return note(box,tr('未找到同账号的周额度上报。'));
		const choices=rows.map(title),a=rows[left],b=rows[right];
		const head=div(box,'qr-selectors');
		select(head,'left',tr('选中周期'),choices,left,k=>ask({left:+k,right:+k===right?left:right}));
		if(rows.length>1)select(head,'right',tr('参照周期'),choices,right,k=>ask({right:+k,left:+k===left?right:left}));
		const interval=div(box,'qr-between');
		note(interval,tr('推算区间')+' '+stamp(a.start)+' – '+stamp(a.end)+' · '+fmt(a.samples)+' '+tr('次观测')+
			(a.sparse?' · '+tr('观测稀疏'):''));
		if(openRequests && a.all.count)button(interval,'requests',tr('查看本周期请求'),()=>{
			const {start,end,initial,used,sparse,first,last}=a;
			openRequests({scan:command.scan,seq:command.seq,left},{start,end,initial,used,sparse,first,last});
		});
		note(box,tr('最后上报')+' '+stamp(a.last)+' · '+pct(a.used)+' · '+tr('原重置时间')+' '+stamp(a.reset));
		evidence(a,left);
		if(rows.length>1){
			plot(a,b);
			select(box,'mode',tr('对比范围'),modes,report.mode,k=>ask({mode:k}));
		}
		comparison(a,b);
		note(box,tr('每点按周额度已用百分点计算。账号可能含其他设备和共享消耗，API 折算仅为可计价文本的参考值。')+' '+(info.date||''));
		breakdown(a);history();exportRows();
	}
	return {
		start:()=>ask({},true),
		request:()=>usable()?command:null,
		deliver(data){
			if(!usable() || !busy || !command || data.scan!==command.scan || data.seq!==command.seq)return false;
			if(data.progress){progress(data.progress);return true;}
			clearTimeout(timeout);busy=false;box.ariaBusy='false';report=data;
			delete command.set;
			render();
			if(data.cached)ask({},true);
			return true;
		},
		dispose(){
			disposed=true;clearTimeout(timeout);
			document.removeEventListener('visibilitychange',visibility);
			report=command=null;exporter.dispose();box.replaceChildren();
		}
	};
})
