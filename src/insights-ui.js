// Reject ambiguous member names, including escaped duplicates.
function parsePreferences(raw) {
	const data=JSON.parse(raw), stack=[];
	for (const [token] of raw.matchAll(/[{}]|"(?:\\.|[^"\\])*"\s*:?/g)) {
		if (token==='{') stack.push(new Set());
		else if (token==='}') stack.pop();
		else if (token.endsWith(':')) {
			const k=JSON.parse(token.slice(0,-1)), keys=stack.at(-1);
			if (keys.has(k)) throw Error();
			keys.add(k);
		}
	}
	return data;
}
// Only sample a growing assistant reply in the bound, running main turn.
// Counts stay in the renderer. Neither text nor estimates enter usage history.
function createVisibleSpeed() {
	let timer,bound,dom,reading=null,source=null,limited=false;
	const eligible=()=>{
		const t=value?.speed?.timing,now=Date.now();
		return alive && active() && policy.content && !design?.privacy?.request() && prefs.speed && prefs.speedMode==='dynamic' &&
			id && kind==='composer' && composerHasContent && editorNode?.isConnected &&
			t?.status==='running' && t.startMs>0 && t.startMs<=now && now<t.liveUntilMs && now-lastBeat<=ttl && t.startMs;
	};
	function units(text){
		let n=0;
		for(let i=0;i<text.length;i++){
			const c=text.charCodeAt(i);
			n+=c<128?1:c<0x2e80?2:4;
		}
		return n/4;
	}
	const key=s=>typeof s==='string' && /^[\w.:-]{1,512}$/.test(s);
	const current=()=>bound && bound.epoch===epoch && bound.id===id && bound.start===eligible() &&
		bound.hash===value.speed.timing.turnHash;
	// Late verification cannot revive a hidden or unbound stream.
	async function verify(b,stream){
		try{
			const bytes=new TextEncoder().encode(b.id+'\n'+stream.turn);
			const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
			if(bound!==b || b.stream!==stream)return;
			if(Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('')===b.hash){
				stream.ready=true;
				return;
			}
		}catch{}
		if(b.stream===stream)b.stream=null;
	}
	function notice(event){
		if(event.source!==window || event.origin!==location.origin || document.hidden || !current())return;
		try{
			const m=event.data;
			if(m?.type!=='mcp-notification' || m.hostId!=='local')return;
			const delta=m.method==='item/agentMessage/delta',end=m.method==='item/completed',p=m.params;
			if(!delta && !end && m.method!=='item/started' || p?.threadId!==id || !key(p.turnId))return;
			const k=delta?p.itemId:p.item?.id;
			if(!key(k) || !delta && p.item.type!=='agentMessage')return;
			if(delta && (typeof p.delta!=='string' || !p.delta || p.delta.length>65536))return;
			if(!bound.stream)verify(bound,bound.stream={turn:p.turnId,closed:new Set()});
			const s=bound.stream;
			if(!s || s.turn!==p.turnId || s.closed.has(k) || s.closed.size>=512)return;
			if(end){
				s.closed.add(k);
				if(s.item?.key===k)s.item=null;
				return;
			}
			if(s.item?.key!==k){
				if(s.item){
					if(delta)return;
					s.closed.add(s.item.key);
				}
				s.item={key:k,count:0};
			}
			if(!delta || !s.ready)return;
			s.item.count+=units(p.delta);
			s.item.at=performance.now();
		}catch{} // Ignore inaccessible data from other worlds.
	}
	function reply(){
		const scope=conversationScope(editorNode);
		const turns=scope.querySelectorAll('[data-turn-key],[data-turn-transcript]');
		let turn;
		for(let i=turns.length-1;i>=0;i--){
			if(!turns[i].closest(excludedConversation) && visible(turns[i])){
				turn=turns[i].closest('[data-turn-key]')||turns[i];break;
			}
		}
		if(!turn)return;
		const candidates=turn.querySelectorAll('[data-markdown-text-style="assistant-message"]');
		for(let i=candidates.length-1;i>=0;i--){
			const el=candidates[i];
			if(!el.closest(excludedConversation+',button,[contenteditable],[data-completed-response-item],[data-user-message-bubble],[data-chatgpt-assistant-response]') &&
				el.closest('[data-turn-transcript="live"],[data-local-conversation-final-assistant],[data-turn-response]') && visible(el)){
				// Follow a detached markdown node only with stable turn and message IDs.
				const box=el.closest('[data-message-id]'),id=box?.dataset.messageId,tag=turn.dataset?.turnKey;
				const message=key(id) && turn.contains(box) && id,item=bound.stream?.ready && bound.stream.item?.key;
				if(dom?.turn!==turn || dom.tag!==tag || dom.message!==message || dom.item!==item ||
					dom.el!==el && (!message || !key(tag) || dom.el.isConnected))dom={turn,tag,message,item};
				dom.el=el;
				return el;
			}
		}
	}
	// Bound work and ignore hidden copies and client controls.
	function weight(el){
		const walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
		const seen=new Map();
		const shown=parent=>{
			if(parent.closest('button,svg,script,style,[hidden],[inert],[aria-hidden=true],details:not([open]),[contenteditable]'))return false;
			while(parent && getComputedStyle(parent).display==='contents'){
				if(getComputedStyle(parent).visibility!=='visible')return false;
				parent=parent.parentElement;
			}
			return parent?.checkVisibility({visibilityProperty:true,opacityProperty:true,contentVisibilityAuto:true});
		};
		let total=0,n=0,chars=0;
		for(let text;text=walk.nextNode();){
			if(++n>2048)return;
			const parent=text.parentElement;
			if(!seen.has(parent))seen.set(parent,shown(parent));
			if(!seen.get(parent))continue;
			if((chars+=text.length)>65536)return;
			total+=units(text.data);
		}
		return total;
	}
	function reset(){
		dom=reading=source=null;
		limited=false;
	}
	function sample(series,count,now){
		const last=series.points?.at(-1),gap=last?now-last.at:0;
		// Hold briefly between batches. A timer tick never supplies a sample.
		if(last?.count===count)return gap<series.hold?series.rate:null;
		if(!last || gap>=(series.rate?series.hold:1400) || count<last.count){
			series.points=[];
			series.rate=null;
		}
		series.hold=Math.min(1400,Math.max(800,gap+250));
		const points=series.points;
		points.push({at:now,count});
		while(points[0].at<now-3000)points.shift();
		const ms=now-points[0].at,diff=count-points[0].count;
		const next=points.length>=3 && ms>=590 && diff>=4 ? diff*1000/ms : null;
		return series.rate=series.rate && next ? (series.rate+next)/2 : next;
	}
	function tick(){
		const previous=reading,wasLimited=limited,from=source;
		if(!current())stop();
		else if(document.hidden){bound.stream=null;reset();}
		else{
			const item=bound.stream?.item,now=performance.now();
			reading=item?.count && now-item.at<1400 ? sample(item,item.count,now) : null;
			if(reading){source='native';limited=false;dom=null;}
			else{
				const el=reply(),count=el && weight(el);
				limited=!!el && count===undefined;
				if(!count)dom=null;
				reading=dom?sample(dom,count,now):null;
				source=reading?'dom':null;
			}
		}
		if(rate(previous)!==rate(reading) || from!==source || wasLimited!==limited)drawSpeed();
	}
	function stop(){
		clearInterval(timer);
		window.removeEventListener('visibilitychange',tick,true);
		window.removeEventListener('message',notice);
		timer=bound=null;
		reset();
	}
	function sync(){
		if(bound && !current())stop();
		const start=eligible();
		if(!bound && start){
			const hash=value.speed.timing.turnHash;
			bound={epoch,id,start,hash};
			timer=setInterval(tick,200);
			window.addEventListener('visibilitychange',tick,true);
			if(typeof hash==='string' && /^[a-f0-9]{64}$/.test(hash) && globalThis.crypto?.subtle)
				window.addEventListener('message',notice);
		}
		return reading;
	}
	return {sync,stop,get limited(){return limited;},get source(){return source;},get sampling(){return !!bound;}};
}
// One curve uses cumulative reports from the active turn. The other uses
// completed, comparable turns. No positional joins against recentResponses.
let speedGradient=0;
function dismissSpeedPoint(e){
	const plot=speedDetails.querySelector('.pt-spark-card');
	const scope=view==='speed'?panel:plot;
	if(!plot?.pin || speedDetails.hidden || !scope.contains(root.activeElement) || !e.isTrusted ||
			!e.composedPath().includes(scope) || panel.querySelector(':is(.pt-info[aria-expanded=true],select:open)') ||
			e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey || e.isComposing || e.key!=='Escape')return false;
	plot.resetPin();
	return true;
}
function speedTrend(parent,samples,dynamic,main,previous) {
	// Preserve only display state, scoped to this ledger and the same series.
	const compact=view==='speed';
	const series=JSON.stringify([epoch,compact,dynamic,main.model,dynamic?value?.speed?.timing?.startMs:value?.speed?.insights?.history?.effort]);
	const key=JSON.stringify([series,samples,dynamic && main.rate,prefs.usage,prefs.localStats,prefs.currency,value?.pricing?.fx]);
	if(previous?.chartKey===key){parent.append(previous);return;}
	const prior=previous?.series===series?previous:null;
	const card=element(parent,'div','pt-spark-card');
	card.chartKey=key;
	card.series=series;
	const head=element(card,'div','pt-spark-head');
	const title=element(head,'span',null,dynamic?tr('本轮速度'):tr('近期速度'));
	card.pin=prior?.pin;
	card.metric=prior?.metric||'rate';
	card.more=prior?.more;
	const canExtend=!dynamic && samples.length>12;
	const recent=samples.slice(-12);
	const eligible=(points,what)=>points.filter(p=>what==='cache'?speedHit(p)!=null:
		what==='reply'?p?.reply?.rate>0:p?.rate>0).length>=2;
	const sparse=!eligible(recent,'rate');
	const range=canExtend && !sparse?element(head,'div','pt-speed-range dg-seg'):null;
	const body=element(card,'div');
	const metrics=compact?element(head,'div','pt-grain dg-seg dg-trend-metric'):null;
	function draw(n,keep){
		// A sparse metric can still have a comparable pair in the wider window.
		const wide=canExtend && !eligible(recent,card.metric);
		if(wide)n=24;
		if(range)range.firstChild.disabled=wide;
		card.limit=n;
		for(const b of head.querySelectorAll('button'))
			b.setAttribute('aria-pressed',String(b.value===card.metric||+b.value===n));
		body.replaceChildren();
		speedPlot(body,samples.slice(-n),dynamic,main,keep,metrics);
	}
	function choices(bar,label,items){
		const metric=bar===metrics;
		navigateButtons(bar,label);
		const select=b=>{
			if(!bar.contains(b) || b.disabled || b.ariaPressed==='true')return;
			if(metric)card.metric=b.value;
			draw(metric?card.limit:+b.value,card.pin);
			scheduleLayout();
		};
		for(const [key,text] of items){
			const b=element(bar,'button',null,!metric && uiLocale==='en'?String(key):text);
			b.value=key;b.dataset.point=(metric?'metric-':'range-')+key;
			if(!metric)b.ariaLabel=b.title=text;
			b.onclick=e=>{if(e.isTrusted)select(b);};
		}
		bar.addEventListener('keydown',e=>{if(e.isTrusted && e.defaultPrevented)select(root.activeElement);});
	}
	if(metrics){
		head.prepend(metrics);
		const reply=!dynamic && eligible(samples,'reply');
		const items=[['rate',reply?tr('整轮'):tr('速度')]];
		if(reply)items.push(['reply',tr('最终回复')]);
		if(eligible(samples,'cache'))items.push(['cache',tr('缓存命中')]);
		if(!items.some(([k])=>k===card.metric))card.metric='rate';
		metrics.hidden=items.length<2;
		title.hidden=!metrics.hidden;
		if(!metrics.hidden)choices(metrics,tr('图表指标'),items);
	}
	if(range)choices(range,tr('图表范围'),[12,24].map(n=>[n,tr`近 ${fmt(n)} 轮`]));
	else element(head,'span',null,dynamic?tr`近 ${fmt(samples.length)} 次上报`:tr`近 ${fmt(samples.length)} 轮`);
	draw(canExtend && (sparse || prior?.limit===24)?24:12,prior?.cursor);
}
// One run, increasing x. Harmonic tangents flatten at extrema and plateaus.
function curve(coords,n=1) {
	if(!coords.length)return '';
	let a=coords[0],d='M'+a[0]+' '+a[n],last;
	const slope=(p,q)=>(q[n]-p[n])/(q[0]-p[0]);
	for(let i=1;i<coords.length;i++){
		const b=coords[i],c=coords[i+1],dx=(b[0]-a[0])/3;
		const m=slope(a,b),r=c?slope(b,c):m,t=m*r>0?2*m*r/(m+r):0;
		d+=' C'+(a[0]+dx)+' '+(a[n]+dx*(last??m))+' '+(b[0]-dx)+' '+(b[n]-dx*t)+' '+b[0]+' '+b[n];
		a=b;last=t;
	}
	return d;
}
function speedHit(p){
	return prefs.usage && p?.rate>0 && p.input>0 && p.cached!=null && p.cached>=0 && p.cached<=p.input ? p.cached/p.input : null;
}
function speedPlot(card,turns,dynamic,main,keep,metrics) {
	const graph=card.parentElement;
	const reply=graph.metric==='reply',cacheOnly=graph.metric==='cache';
	// Keep the original identity for pins. A missing reply breaks the line,
	// and turn charges and tool counts must never look like reply measurements.
	const points=reply?turns.map(p=>({at:p.at,...p.reply})):turns;
	const legend=element(card,'div','pt-spark-legend');
	const plot=element(card,'div','pt-speed-plot');
	if(metrics)plot.title=tr('方向键查看，回车或单击固定，再按一次或按 Esc 取消固定。');
	const note=element(card,'div','pt-speed-note');
	const summary=element(note,'span');
	const readout=element(note,'span');
	// Keep the last completed turn visible between hover/focus events. This
	// also keeps the cursor on the same chart as the user moves across it.
	const detail=!dynamic && prefs.usage && !reply?element(card,'div','pt-turn-usage'):null;
	const extraFor=p=>{
		if(!detail || !ok(p))return '';
		const usd=prefs.localStats && typeof priceText==='function'?priceText(p.usd,value?.pricing):'—';
		return [p.input!=null && p.cached!=null?tr('未缓存 ')+fmt(p.input-p.cached):'',
			p.responses>0?tr`${fmt(p.responses)} 次响应`:'',usd==='—'?'':tr('API 估算 ')+usd].filter(Boolean).join(' · ');
	};
	const ok=p=>p?.rate>0 && Number.isFinite(p.rate);
	const hit=speedHit;
	const good=points.filter(ok);
	const valid=points.filter(p=>hit(p)!=null);
	const cache=valid.length>=2;
	if(!cacheOnly)element(legend,'span',null,!metrics?tr('速度 (tok/s)'):
		(dynamic?tr('本轮累计速度'):reply?tr('最终回复')+' '+good.length+'/'+points.length:tr('已完成轮次'))+' · tok/s');
	if(cache && (!metrics || cacheOnly))element(legend,'span',null,tr('缓存命中率 (%)'));
	const sum=k=>good.reduce((a,p)=>a+p[k],0);
	// Each live point includes earlier reports so averaging them would double count.
	const mean=dynamic?main.rate:sum('output')*1000/sum('durationMs');
	// Keep labels outside the stretched SVG; both scales share an 8px inset.
	// Only the scale is capped. Readout, weighted mean and peak use the original values.
	const rates=good.map(p=>p.rate).sort((a,b)=>a-b);
	const quantile=q=>rates[Math.floor((rates.length-1)*q)];
	const high=rates.at(-1),q3=quantile(.75);
	const ceiling=rates.length>=4 && high>2.5*q3?Math.max(q3*1.6,quantile(.5)*2):high;
	const step=10**(Math.floor(Math.log10(ceiling))-1)*5;
	const peak=Number((Math.ceil(ceiling/step)*step).toPrecision(4));
	const axis=(top,bottom)=>{
		const ticks=element(plot,'div','pt-speed-axis');
		ticks.setAttribute('aria-hidden','true');
		element(ticks,'span',null,top);
		element(ticks,'span',null,bottom);
	};
	if(cacheOnly)axis('100%','0%');
	else axis(peak>=100000 || peak<.01?peak.toExponential(1):String(peak),'0');
	const box=element(plot,'div',dynamic?'turn-chart':'pt-sample-chart');
	if(cache&&!metrics)axis('100%','0%');
	const W=280,H=72,X=i=>6+i*(W-12)/(points.length-1);
	const Y=fraction=>H-8-(H-16)*Math.min(1,fraction);
	const add=svgElement;
	const svg=add(box,'svg',{viewBox:'0 0 '+W+' '+H,preserveAspectRatio:'none','aria-hidden':true});
	const gradient=add(add(svg,'defs',{}),'linearGradient',{id:'pt-speed-fill-'+(++speedGradient),x1:0,x2:0,y1:0,y2:1});
	for(const [offset,a] of [[0,.24],[1,0]]) add(gradient,'stop',{offset,'stop-color':cacheOnly?'var(--pt-c)':'var(--pt-s)','stop-opacity':a});
	const baseline=(dynamic?tr('本轮累计均速 '):tr('图内加权均速 '))+rate(mean)+' tok/s';
	if(metrics){
		for(const y of [8,36,64])add(svg,'path',{d:'M6 '+y+'H274',stroke:'var(--line)','stroke-dasharray':'3 4'});
		const sumCache=k=>valid.reduce((n,p)=>n+p[k],0);
		const ratio=cacheOnly?(dynamic?hit(points.at(-1)):sumCache('cached')/sumCache('input')):null;
		const text=cacheOnly?(ratio==null?'—':contextPercent(100*ratio)):rate(mean);
		element(legend,'span','pt-mean',(dynamic?tr('累计 '):tr`近 ${fmt(points.length)} 轮均值 `)+text).title=cacheOnly?tr('缓存命中率'):baseline;
	}else{
		const y=Y(mean/peak);
		const guide=add(svg,'line',{x1:6,x2:W-6,y1:y,y2:y,stroke:'var(--sub)',opacity:.6,'stroke-dasharray':'3 4'});
		add(guide,'title',{}).textContent=baseline;
		element(legend,'span','pt-mean',(mean>peak?'↑ ':'')+tr('均 ')+(mean>=100000?mean.toExponential(1):rate(mean))).title=baseline;
	}
	const strokes=['var(--pt-s)','var(--pt-c)'];
	const coords=points.map((p,i)=>[X(i),ok(p)?Y(p.rate/peak):null,hit(p)==null?null:Y(hit(p))]);
	// HTML markers stay circular when the chart stretches in a narrow popover.
	function locate(dot,x,y){
		dot.style.left=x/W*100+'%';
		dot.style.top=y/H*100+'%';
	}
	function dot(css,color){
		const d=element(box,'i','pt-speed-dot '+css);
		d.style.color=color;
		d.setAttribute('aria-hidden','true');
		return d;
	}
	coords.forEach(([x,s,c],i)=>{
		const y=cacheOnly?c:s;
		if(y==null)locate(dot('missing','var(--sub)'),x,H-8);
		else if(!cacheOnly && points[i].rate>peak)locate(dot('pt-spike','var(--alert)'),x,y);
	});
	const markers=[];
	const lines=cacheOnly?[2]:cache&&!metrics?[1,2]:[1];
	for(const n of lines){
		const stroke=strokes[n-1],width=n===1?2.1:1.65;
		let i=0;
		while(i<coords.length){
			if(coords[i][n]==null){i++;continue;}
			const start=i,first=coords[i++];
			while(i<coords.length && coords[i][n]!=null)i++;
			if(i===start+1) locate(dot('pt-single',stroke),first[0],first[n]);
			else {
				const d=curve(coords.slice(start,i),n);
				if(n===1 || cacheOnly) add(svg,'path',{d:d+' L'+coords[i-1][0]+' '+Y(0)+' L'+first[0]+' '+Y(0)+' Z',fill:'url(#'+gradient.id+')'});
				add(svg,'path',{d,stroke,'stroke-width':width,'stroke-linecap':'round',fill:'none',class:n===1?'pt-rate-line':'pt-cache-line'});
			}
		}
		markers[n]=dot('pt-cursor',stroke);
	}
	const guideX=add(svg,'line',{y1:4,y2:H-3,stroke:'var(--sub)',opacity:.48});
	const timing=p=>tr('输出 ')+fmt(p.output)+' · '+elapsed(p.durationMs)+
		(p.firstTokenMs!=null?tr('  ·  首 Token ')+elapsed(p.firstTokenMs):'');
	const recent=points.length-1,buttons=[];
	const time=metrics && element(summary,detail?'button':'span');
	const primary=metrics && element(summary,'strong');
	const secondary=metrics && element(summary,'span');
	const unpin=metrics && element(note,'button','pt-unpin',tr('取消固定'));
	if(unpin){
		unpin.dataset.point='unpin';
		unpin.onclick=e=>{if(e.isTrusted)graph.resetPin();};
		if(detail){
			note.insertBefore(detail,unpin);
			time.dataset.point='turn-detail';
			time.title=tr('查看单轮详情');
			time.onclick=e=>{
				if(!e.isTrusted)return;
				graph.more=detail.hidden;
				describe();
			};
		}
	}
	function describe(){
		if(!metrics || !detail)return;
		time.disabled=!detail.textContent;
		detail.hidden=time.disabled || !graph.more;
		readout.hidden=!detail.hidden;
		time.setAttribute('aria-expanded',String(!detail.hidden));
	}
	let active,focused;
	function tab(index){
		for(const [i,b] of buttons.entries())b.tabIndex=i===index?0:-1;
	}
	function lock(index){
		graph.pin=index==null?null:buttons[index].dataset.point;
		for(const [i,b] of buttons.entries())b.setAttribute('aria-pressed',String(i===index));
		graph.toggleAttribute('data-pinned',index!=null);
		if(unpin)unpin.hidden=index==null;
		tab(index??focused??recent);
		show(index??focused??null);
	}
	graph.resetPin=()=>{
		const refocus=box.contains(root.activeElement) || root.activeElement===unpin;
		lock(null);
		if(refocus)buttons[recent].focus({preventScroll:true});
	};
	function show(i){
		if(active===i)return;
		active=i;
		const hover=i!=null,index=i??recent,p=points[index],pt=coords[index];
		graph.cursor=hover?buttons[index].dataset.point:null;
		guideX.setAttribute('visibility',hover||metrics?'visible':'hidden');
		for(const k of ['x1','x2']) guideX.setAttribute(k,pt[0]);
		markers.forEach((g,k)=>{
			const y=pt[k];
			g.hidden=y==null;
			if(y!=null)locate(g,pt[0],y);
		});
		const when=dynamic?tr`第 ${fmt(p.responses)} 次响应`:stamp(p.at);
		const speed=ok(p)?(!cacheOnly && p.rate>peak?'↑ ':'')+(dynamic?'≈':'')+rate(p.rate):reply?tr('回复缺测'):tr('未入选');
		const cached=hit(p)==null?'':tr('缓存 ')+(hit(p)*100).toFixed(1)+'%';
		if(metrics){
			const label=speed+(ok(p)?' tok/s':'');
			time.textContent=when;
			if(detail)time.ariaLabel=when+' · '+time.title;
			primary.textContent=cacheOnly?(hit(p)==null?tr('未上报'):(hit(p)*100).toFixed(1)+'%'):label;
			secondary.textContent=cacheOnly?label:cached;
		}else summary.textContent=[when,ok(p)?tr('速度 ')+speed:speed,cached].filter(Boolean).join(' · ');
		const cacheText=cacheOnly && hit(p)!=null?tr('缓存 ')+fmt(p.cached)+' / '+tokenCount(p.input):'';
		const usage=!ok(p)?tr('本轮缺少可比数据'):timing(p);
		const tools=p.toolCalls!=null?tr`工具 ${fmt(p.toolCalls)} 次`:'';
		readout.textContent=cacheText||usage+(p.firstTokenMs==null && tools?' · '+tools:'');
		readout.title=[cacheText,usage,tools].filter(Boolean).join(' · ');
		if(detail)detail.title=detail.textContent=extraFor(p);
		describe();
	}
	const topic=dynamic?tr('本轮累计速度'):tr('同模型整轮速度');
	legend.title=cacheOnly?tr('缓存命中率'):baseline+(cache&&!metrics?tr('。绿线以 0–100% 为范围。'):'');
	box.setAttribute('role','group');
	box.setAttribute('aria-label',metrics?(reply?tr('最终回复')+' · ':'')+legend.title:topic+tr('，虚线为')+baseline+(cache?tr('，绿线为缓存命中率'):''));
	const occurrences=new Map();
	for (const [i,p] of points.entries()){
		const b=element(box,'button');
		buttons.push(b);
		const edge=j=>j<=0?0:j>=points.length?100:100*(X(j-1)+X(j))/(2*W);
		b.style.left=edge(i)+'%';b.style.width=(edge(i+1)-edge(i))+'%';
		const t=turns[i];
		const key=(dynamic?'live-'+t.responses:'done-'+t.durationMs+'-'+t.output)+'-'+t.at;
		const occurrence=occurrences.get(key)||0;
		b.dataset.point=key+'-'+occurrence;
		occurrences.set(key,occurrence+1);
		if(!cacheOnly && p.rate>peak)b.title=tr('超出图表上限')+' · '+rate(p.rate)+' tok/s';
		const cacheLabel=hit(p)==null?'':tr('缓存 ')+fmt(p.cached)+' / '+tokenCount(p.input)+tr('，命中 ')+(100*hit(p)).toFixed(1)+'%';
		b.setAttribute('aria-label',[(dynamic?tr`本轮第 ${fmt(p.responses)} 次响应`:reply?tr('最终回复'):tr('整轮'))+' · '+stamp(p.at),
			cacheOnly?cacheLabel||tr('未上报'):'',
			ok(p)?(dynamic?tr('估算 '):'')+rate(p.rate)+' tok/s · '+timing(p):tr('未入选或缺测'),
			cacheOnly?'':cacheLabel,p.toolCalls==null?'':tr`工具 ${fmt(p.toolCalls)} 次`,extraFor(p),b.title].filter(Boolean).join(tr('，')));
		b.onfocus=()=>{focused=i;tab(i);if(!graph.pin)show(i);};
		b.onpointermove=()=>{if(!graph.pin)show(i);};
		b.onclick=e=>{if(e.isTrusted)lock(graph.pin===b.dataset.point?null:i);};
		b.onblur=()=>{
			focused=null;
			if(card.isConnected && !graph.pin)show(null);
		};
		b.onkeydown=e=>{
			if(e.altKey || e.ctrlKey || e.metaKey || e.isComposing)return;
			const k={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:recent}[e.key];
			if(k!=null){
				e.preventDefault();
				if(graph.pin && buttons[k])lock(k);
				buttons[k]?.focus({preventScroll:true});
			}
		};
	}
	box.onpointerleave=()=>{if(card.isConnected && !graph.pin)show(focused??null);};
	const held=buttons.findIndex(b=>b.dataset.point===keep);
	const pinned=buttons.findIndex(b=>b.dataset.point===graph.pin);
	lock(pinned<0?null:pinned);
	if(pinned<0 && held>=0)show(held);
}
function speedRow(el,label,text,tip) {
	const r=element(el,'div','pt-kv-row');
	element(r,'span',null,label);element(r,'strong',null,text);
	if(tip)r.title=tip;
	return r;
}
function speedPrice() {
	if(!prefs.usage || !prefs.localStats || typeof priceText!=='function')return null;
	const p=value?.pricing,c=p?.threadCost??(p?.scope==='thread'?p.cost:null);
	if(!c?.priced || !Number.isFinite(c.usd))return null;
	const partial=(p.threadCost?p.threadPartial:p.partial) || c.priced!==c.count;
	const amount=priceText(c.usd,p);
	return amount==='—'?null:{amount,partial,usd:c.usd,tip:priceCoverage(c)+tr(' · 主会话标准文本价格估算，不代表实际扣款。')};
}
function speedFold(parent,key,label,hint) {
	const fold=element(parent,'details','pt-fold pt-speed-'+key);
	const s=element(fold,'summary','pt-fold-title');
	s.dataset.point=key;
	element(s,'strong',null,label);
	if(hint)element(s,'span',null,hint);
	return fold;
}
function historyWeight(h) {
	const basis={stream:tr('流式生成'),whole:tr('请求全程'),turn:tr('整轮')}[h.basis] || tr('整轮');
	return tr`${basis}加权`;
}
function speedHistory(fold,h,historical,compact) {
	const stats=historical?(compact?[]:[tokenCount(h.output),elapsed(h.durationMs)]):[historyWeight(h),tr`${fmt(h.count)} 个样本`];
	element(fold,'p','hint',[speedModelName(h.model),h.crossEffort?tr('跨档位'):h.effort,...stats,
		h.excluded?tr`排除 ${fmt(h.excluded)} 个样本`:''].filter(Boolean).join(' · '));
	element(fold,'p','hint',stamp(h.from)+' — '+stamp(h.to));
}
function speedAgents(parent,open,showRules) {
	const count=agentAccess() && value?.childCount;
	if(!(count>0))return;
	const fold=speedFold(parent,'agents',tr('直接子智能体'));
	const label=fold.querySelector('strong');
	element(label,'i','ctx-bot').setAttribute('aria-hidden','true');
	element(label,'small',null,fmt(count));
	fold.open=open;
	const group=element(fold,'div','pt-children-sum');
	group.setAttribute('aria-live','polite');
	if (prefs.context) {
		const link=element(fold,'button','pt-speed-agents-link',tr('查看窗口 ›'));
		link.onclick=e=>{if(e.isTrusted && fold.open && fold.isConnected) openAgentWindows();};
	}
	function update(){
		group.replaceChildren();
		if(!fold.open)return;
		const data=value?.childTicket===contextTicket && value?.children;
		if(!data||data.pending){
			element(group,'p','hint',tr('正在核对子智能体用量…'));return;
		}
		const rows=data.rows.filter(r=>!r.partial && Number.isSafeInteger(r.total));
		const all=rows.length===count && !data.omitted && data.rows.length===count;
		if(!all){
			const status=element(group,'div','hint',tr`已核实 ${fmt(rows.length)}/${fmt(count)}`);
			const info=infoDisclosure(status,group,tr('子智能体核实规则'),tr('仅计已核实的小计。最多检查 12 个，运行中优先。'),{open:showRules});
			info.button.dataset.point='verified';
		}
		if(!rows.length)return;
		const sum=k=>rows.every(r=>Number.isSafeInteger(r[k]))?rows.reduce((s,r)=>s+r[k],0):null;
		const input=sum('input'),cached=sum('cached'),total=sum('total'),responses=sum('responses'),tools=sum('toolCalls');
		const main=value.thread?.total,cost=speedPrice();
		const usd=prefs.localStats && rows.every(r=>Number.isFinite(r.usd))?rows.reduce((s,r)=>s+r.usd,0):null;
		speedRow(group,all?tr('Token'):tr('已核实 Token'),short(total),fmt(total));
		if(responses!=null) speedRow(group,tools==null?tr('响应次数'):tr('响应 / 工具调用'),fmt(responses)+(tools==null?'':' / '+fmt(tools)));
		if(tools==null){
			const recorded=rows.reduce((n,r)=>n+(r.toolCalls??r.observedToolCalls??0),0);
			if(recorded>0)speedRow(group,tr('工具调用（已记录）'),tr`≥ ${fmt(recorded)} 次`,tr('部分子智能体缺少完整起点。只计已核实的调用，实际次数可能更多。'));
		}
		if(input>0 && cached!=null) speedRow(group,tr('缓存命中率'),(100*cached/input).toFixed(1)+'%',fmt(cached)+' / '+fmt(input));
		const money=usd!=null?priceText(usd,value.pricing):'—';
		if(money!=='—') speedRow(group,tr('API 估算'),money);
		if(all && Number.isSafeInteger(main) && Number.isSafeInteger(main+total)){
			speedRow(group,tr('含子智能体总计'),tokenCount(main+total,short),tokenCount(main+total)).classList.add('pt-combined');
			if(money!=='—' && cost && !cost.partial)
				speedRow(group,tr('含子智能体估算'),priceText(cost.usd+usd,value.pricing),cost.tip);
		}
	}
	// A DOM-only change to <details open> must not request child records.
	let activated=false;
	fold.querySelector('summary').onclick=e=>{
		activated=e.isTrusted && !document.hidden && agentAccess() && prefs.speed &&
			!hostModal() && visible(e.currentTarget) && (!center?.opened() || center.motionVisible());
		if(!activated)e.preventDefault();
	};
	fold.ontoggle=()=>{
		const trusted=activated;
		activated=false;
		if(!fold.isConnected || !parent.isConnected || fold.open===speedChildrenOpen)return;
		if(fold.open && (!trusted || !agentAccess() || document.hidden || center?.opened() && !center.motionVisible())){
			fold.open=false;return;
		}
		contextTicket++;
		speedChildrenOpen=fold.open;
		showRules=false;
		notifyRunner();
		if(value?.childTicket)delete value.children;
		update();scheduleLayout();
	};
	update();
}
function historyFallback(live) {
	return live?tr('历史不足 · 显示本轮估算'):tr('历史不足 · 显示上轮均速');
}
function speedHint({main,last,h,historical,live,fallback,caption,lines}) {
	if(!main)return lines.filter(line=>line!==speedNote).join('\n');
	const title=historical?tr('同模型均速'):live?tr('本轮估算'):tr('上轮均速');
	const hint=[title+' '+caption+' · '+(speedModelName(main.model)||tr('模型未知'))];
	const top=live||last;
	if(historical)return [...hint,historyWeight(h),tr`${fmt(h.count)} 个样本 · ${fmt(h.output)} 输出 Token`].join('\n');
	if(top)hint.push([tr('输出 ')+fmt(top.output),live?tr`已报 ${fmt(live.responses)} 次响应`:elapsed(top.durationMs),
		top.toolCalls!=null?tr`工具 ${fmt(top.toolCalls)} 次`:''].filter(Boolean).join(' · '));
	const sameLast=last && last.model===main.model;
	const previous=sameLast && live?tr('上轮均速')+' '+rate(last.rate)+' tok/s':'';
	const ttft=sameLast && last.firstTokenMs!=null?tr('上轮首 Token ')+elapsed(last.firstTokenMs):'';
	const same=h?.model && h.model===main.model && h.count>0;
	const average=same && h.basis==='turn' && !previous?(h.crossEffort?tr('跨档位'):tr('同模型均速'))+' '+rate(h.rate)+' tok/s':'';
	const more=[previous||average,ttft].filter(Boolean).join(' · ');
	if(more)hint.push(more);
	if(fallback)hint.push(historyFallback(live));
	return hint.join('\n');
}
function speedModes(hero,compact) {
	if(!canEstimate)return;
	const choices=[['dynamic',tr('动态')],['history',compact?tr('历史'):tr('同模型历史')],['last',tr('仅上轮')]];
	if(compact){
		const slot=panel.querySelector('.dg-pop-speed-mode')||hero;
		const menu=slot.querySelector('.dg-speed-select')||element(slot,'select','dg-speed-select');
		if(!menu.options.length){
			menu.dataset.point='mode';
			menu.title=tr('速度显示模式 · 同步到输入框');
			menu.setAttribute('aria-label',menu.title);
			for(const [key,label] of choices)if(key!=='history'||extra)element(menu,'option',null,label).value=key;
			menu.onchange=e=>{
				if(!e.isTrusted || view!=='speed' || !currentPanelAction(menu) ||
						!choices.some(([k])=>k===menu.value && (k!=='history'||extra))){menu.value=prefs.speedMode;return;}
				if(prefs.speedMode!==menu.value){prefs.speedMode=menu.value;changed();}
			};
		}
		menu.disabled=!!options.blocked;
		menu.value=prefs.speedMode;
		return;
	}
	const bar=element(hero,'div','pt-speed-modes dg-seg');
	navigateButtons(bar,tr('速度显示模式'));
	function apply(b){
		if(!bar.contains(b) || b.disabled || options.blocked || prefs.speedMode===b.value)return;
		prefs.speedMode=b.value;
		changed();
	}
	for(const [key,label] of choices){
		if(key==='history' && !extra)continue;
		const b=element(bar,'button',null,label);
		b.value=key;
		b.disabled=!!options.blocked;
		b.dataset.point='mode-'+key;
		b.setAttribute('aria-pressed',String(key===prefs.speedMode));
		b.onclick=e=>{if(e.isTrusted)apply(b);};
	}
	bar.addEventListener('keydown',e=>{if(e.isTrusted && e.defaultPrevented)apply(root.activeElement);});
}
function speedSwitch(hero,changes,delta) {
	if(!changes)return;
	const link=element(hero,'button','pt-speed-switch');
	link.dataset.point='switch';
	element(link,'span',null,tr`模型与档位切换 · ${fmt(changes)} 次`);
	if(Number.isFinite(delta)){
		const change=element(link,'small',null,modelUI.points(delta));
		change.title=tr('最近一次切换前后的缓存命中率变化');
		change.style.color=delta>0?'var(--ok)':delta<=-20?'var(--error)':delta<0?'var(--alert)':'var(--sub)';
	}
	element(link,'span',null,'›').setAttribute('aria-hidden','true');
	link.onclick=e=>{if(e.isTrusted)center.openModelCache();};
}
function speedTime(ms){
	const s=Math.floor(ms/1000),pad=n=>String(n).padStart(2,'0');
	return s<60?s+'s':(s>=3600?Math.floor(s/3600)+':'+pad(Math.floor(s/60%60)):Math.floor(s/60))+':'+pad(s%60);
}
// Only the clock and report age advance between usage snapshots.
function showSpeedAge(tick=false,now=Date.now()){
	const live=speedButton.classList.contains('estimating');
	const t=value?.speed?.timing,p=live && value?.speed?.current;
	const running=live && prefs.speedMode==='dynamic' && t?.status==='running';
	if(tick && running && !clockRunning(t,now))return drawSpeed();
	const s=Math.floor((now-Date.parse(p?.at))/1000);
	const stale=s>=90;
	speedButton.classList.toggle('stale',stale);
	let hint=speedPreview;
	const age=stale?tr('等待更新')+' · '+tr`上次用量上报于 ${runtimeText(s*1000)}前`:
		s>=0?tr`${s} 秒前上报`:'';
	if(age)hint+='\n'+age;
	if(stale)hint+='\n'+tr('等待新的用量上报，可能仍在思考或执行工具。');
	if(running && !p){
		const ms=now-t.startMs;
		const label=tr('本轮已运行')+' '+runtimeText(ms);
		hint=label+'\n'+hint;
		speedButton.setAttribute('aria-label',label);
		const time=speedTime(ms);
		if(speedLabel.textContent!==time)speedLabel.textContent=measureText.textContent=time;
		const timer=!speedDetails.hidden && speedDetails.querySelector('.dg-pending-time');
		if(timer && timer.textContent!==time)timer.textContent=time;
	}
	const tool=running && t.activeToolStartMs;
	const status=tool && now>=tool?tr('工具已运行')+' '+runtimeText(now-tool):'';
	if(status)hint+='\n'+status;
	if(speedButton.dataset.hint!==hint){
		speedButton.dataset.hint=hint;
		if(hovered===speedButton)hover.textContent=hint;
	}
	if(speedDetails.hidden)return;
	const note=speedDetails.querySelector('.pt-speed-age');
	if(note){
		note.hidden=!age;
		note.classList.toggle('stale',stale);
		if(note.textContent!==age)note.textContent=age;
	}
	const item=speedDetails.querySelector('.pt-tool-time');
	if(item && item.textContent!==status)item.textContent=status;
}
function speedWait(fold,trend) {
	const ms=(trend||[]).slice(-12).filter(p=>p.rate>0 && Number.isSafeInteger(p.firstTokenMs) &&
		p.firstTokenMs>=0 && p.firstTokenMs<=p.durationMs).map(p=>p.firstTokenMs).sort((a,b)=>a-b);
	if(ms.length<3)return;
	const percentile=k=>{
		const i=(ms.length-1)*k,lo=Math.floor(i);
		return elapsed(Math.round(ms[lo]+(ms[Math.ceil(i)]-ms[lo])*(i-lo)));
	};
	const row=speedRow(fold,tr`首 Token · 近 ${Math.min(12,trend.length)} 轮有效 ${ms.length}`,tr('中位 ')+percentile(.5)+(ms.length>=10?' · P90 '+percentile(.9):''),
		tr('同模型最近 12 个轮次位置中的有效计时。P90 为第 90 百分位，至少 10 个样本才显示。'));
	row.classList.add('pt-wait');
}
// Audio is synthesized locally. A blocked or suspended device must not
// delay a notice or retain an audio context.
function playChime(completed) {
	let ctx,timer;
	function close(){
		clearTimeout(timer);
		const audio=ctx;
		ctx=null;
		try {audio?.close().catch(()=>{});} catch {}
	}
	try {
		ctx=new AudioContext();
		const start=ctx.currentTime;
		const notes=[523.25,659.25];
		if(!completed)notes.reverse();
		for(const [index,hz] of notes.entries()){
			const osc=ctx.createOscillator(),gain=ctx.createGain(),at=start+index*.16;
			osc.type='sine';
			osc.frequency.value=hz;
			gain.gain.setValueAtTime(0,at);
			gain.gain.linearRampToValueAtTime(.08,at+.015);
			gain.gain.exponentialRampToValueAtTime(.0001,at+.14);
			osc.connect(gain);
			gain.connect(ctx.destination);
			if(index===1)osc.onended=close;
			osc.start(at);
			osc.stop(at+.15);
		}
		timer=setTimeout(close,500);
		if(ctx.state==='suspended')ctx.resume().catch(close);
	} catch {close();}
}
let watchedTurn,notifiedStart=0,watchedEpoch;
function observeTurn(t){
	if(epoch!==watchedEpoch){
		watchedEpoch=epoch;
		watchedTurn=null;
		notifiedStart=0;
	}
	const previous=watchedTurn;
	watchedTurn=null;
	if(!prefs.turnDoneAlert || !prefs.speed || !Number.isSafeInteger(t?.startMs) || t.startMs<=notifiedStart)return;
	if(t.status==='running'){
		if(t.startMs<=Date.now() && t.liveUntilMs>Date.now()) watchedTurn=t.startMs;
		return;
	}
	if(previous!==t.startMs || !['completed','failed','interrupted'].includes(t.status) ||
			!Number.isSafeInteger(t.turnMs) || t.turnMs<Number(prefs.turnDoneMinSec)*1000)return;
	notifiedStart=t.startMs;
	const done=t.status==='completed';
	if(!document.hidden && host.isConnected && notice.showPopover){
		const title=done?tr('本轮已完成'):t.status==='failed'?tr('本轮失败'):tr('本轮已中断');
		showNotice(turnNotice,title+tr(' · 耗时 ')+runtimeText(t.turnMs),done?'info':'warn');
	}
	if(prefs.turnDoneSound)playChime(done);
}
function runtimeText(ms){
	const seconds=Math.floor(ms/1000);
	return (seconds>=3600?fmt(Math.floor(seconds/3600))+tr(' 小时 '):'')+
		(seconds>=60?Math.floor(seconds/60%60)+tr(' 分 '):'')+seconds%60+tr(' 秒');
}
function timeBreakdown(box,t,reply) {
	const {turnMs:total,firstTokenMs:first,turnToolMs:tools}=t;
	const duration=t.replyOverlap!=null?reply?.durationMs:null;
	if (t.status!=='completed' || !(total>0) || first==null && tools==null && duration==null) return;
	const known=(first??0)+(tools??0)+(duration??0);
	if (known>total || t.turnOverlap || duration && t.replyOverlap) {
		if (tools!=null) speedRow(box,tr('上轮工具执行'),elapsed(tools),fmt(tools)+tr(' 毫秒'));
		if (duration) speedRow(box,tr('最终回复'),elapsed(duration));
		element(box,'div','pt-clock-note pt-time-overlap',tr('含并行重叠'));
		return;
	}
	const section=element(box,'div','pt-time-parts');
	element(section,'strong',null,tr('上轮耗时构成'));
	const bar=element(section,'div','pt-time-breakdown');
	bar.setAttribute('aria-hidden','true');
	const legend=element(section,'div','pt-time-legend');
	const rest=tr('扣除已知时段后的剩余时间，可能包含模型生成、思考、等待及未计时的活动。');
	for (const [name,ms,tone,note] of [
		[tr('首 Token'),first,3],[tr('工具'),tools,2],
		[tr('最终回复'),duration,4,duration && tr('最终回复前')+' '+elapsed(reply.beforeMs)],
		[tr('其余'),Math.max(0,total-known),1,rest]
	]) {
		if (ms==null) continue;
		const percent=100*ms/total;
		const title=name+' · '+fmt(ms)+tr(' 毫秒')+' · '+contextPercent(percent)+(note?'\n'+note:'');
		const segment=element(bar,'span');
		segment.style.width=percent+'%';
		segment.style.background='var(--cat-'+tone+')';
		const item=element(legend,'span',null,name+' '+elapsed(ms));
		item.style.setProperty('--dot',segment.style.background);
		item.title=segment.title=title;
	}
}
function reasoningShare(hero,r,live) {
	if (r?.reasoning==null || !(r.output>0) || r.reasoning>r.output) return;
	const percent=100*r.reasoning/r.output;
	const section=element(hero,'div','pt-reasoning-share');
	const label=live?tr('本轮推理'):tr('上轮推理');
	const line=element(section,'div','pt-reasoning-label');
	element(line,'strong',null,label+' '+percent.toFixed(1)+'%');
	element(line,'span',null,fmt(r.reasoning)+' / '+tokenCount(r.output));
	section.title=label+' · '+fmt(r.reasoning)+' / '+tokenCount(r.output);
	const bar=element(section,'div','pt-reasoning-bar');
	bar.setAttribute('aria-hidden','true');
	element(bar,'span').style.width=percent+'%';
}
function clockRunning(t,now=Date.now()){
	return t?.status==='running' && t.startMs>0 && now>=t.startMs &&
		now<t.liveUntilMs && now-lastBeat<=ttl;
}
// Only text nodes tick. Do not resample throughput or rebuild a focused chart.
function speedClock(hero,t,{current,historical,brief,measured}={}){
	if(!t?.turns)return;
	const box=element(hero,'div','pt-clock');
	const live=clockRunning(t),waiting=t.status==='running' && !live;
	const status={interrupted:tr('上轮中断'),failed:tr('上轮失败')};
	const same=measured && t.status==='completed' && t.turnMs===measured.durationMs;
	const turn=!historical && !same && (live || t.turnMs!=null)?speedRow(box,live?tr('本轮已运行'):status[t.status]||tr('上轮耗时'),''):null;
	const timer=brief && !historical && (live || waiting || status[t.status])?
		element(brief,'div','dg-turn-time'):null;
	const partial=waiting || t.partial || t.valid+Number(live)<t.turns;
	const total=live || (t.closedMs??t.totalMs)!=null?speedRow(box,tr('会话累计运行'),'',
		(live?tr('含本轮')+' · ':'')+tr('仅统计主会话各轮运行区间，重叠只计一次，含工具及等待。')):null;
	if(total)total.setAttribute('aria-description',total.title);
	function tick(){
		if(!alive || panel.hidden || !box.isConnected || speedDetails.hidden)return;
		const now=Date.now();
		if(live && !clockRunning(t,now)){speedKey='';drawSpeed();scheduleLayout();return;}
		// A history fallback also owns a live report until the next snapshot.
		if(live && (current || prefs.speedMode==='dynamic'))showSpeedAge(false,now);
		const elapsedMs=live?now-t.startMs:0;
		if(turn)turn.lastChild.textContent=runtimeText(live?elapsedMs:t.turnMs);
		if(timer)timer.textContent=waiting?tr('状态待更新'):[live?tr('本轮已运行'):status[t.status],turn?.lastChild.textContent].filter(Boolean).join(' ');
		if(total)total.lastChild.textContent=(partial?tr('已记录')+' ':'')+
			runtimeText(live?(t.totalMs??0)+elapsedMs:t.closedMs??t.totalMs);
		if(live && !document.hidden)clockTick=setTimeout(tick,Math.min(1000-elapsedMs%1000,t.liveUntilMs-now));
	}
	if(live){
		box.classList.add('running');
		box.renew=next=>{
			const earlier=next.liveUntilMs<t.liveUntilMs;
			t=next;
			if(earlier && !document.hidden){clearTimeout(clockTick);tick();}
		};
		document.addEventListener('visibilitychange',clockVisible);
	}
	const notes=[waiting?tr('状态待更新'):'',
		partial?tr`有效 ${fmt(t.valid+Number(live))}/${fmt(t.turns)} 轮`:'',
		t.interrupted?tr`中断 ${fmt(t.interrupted)} 轮`:'',t.failed?tr`失败 ${fmt(t.failed)} 轮`:''].filter(Boolean);
	if(notes.length)element(box,'div','pt-clock-note',notes.join(' · '));
	if(t.toolMs!=null && t.timedTools>0)
		speedRow(box,t.partialTools?tr('累计工具用时 · 部分'):tr('累计工具用时'),runtimeText(t.toolMs),
			tr`已合并重叠区间，已计时 ${fmt(t.timedTools)}/${fmt(t.toolCalls)} 次调用。`);
	if(!historical && t.firstTokenMs!=null && !waiting && !(same && (measured.firstTokenMs??t.firstTokenMs)===t.firstTokenMs))
		speedRow(box,live?tr('本轮首 Token 延迟'):tr('上轮首 Token 延迟'),elapsed(t.firstTokenMs));
	else if(!historical && live && t.previousFirstTokenMs!=null && t.previousFirstTokenMs!==measured?.firstTokenMs)
		speedRow(box,tr('上轮首 Token 延迟'),elapsed(t.previousFirstTokenMs));
	if(t.firstTokenCount>0 && t.averageFirstTokenMs!=null)
		speedRow(box,tr('平均首 Token 延迟'),elapsed(Math.round(t.averageFirstTokenMs))+' · '+tr`${fmt(t.firstTokenCount)} 轮`);
	if (!historical && !current && !live) timeBreakdown(box,t,same && prefs.speedMode==='dynamic'?measured.reply:null);
	tick();
}
function historyCheck(parent,state){
	if(!state)return;
	const label={available:tr('用 CLI 核对耗时'),pending:tr('正在核对历史耗时…'),
		verified:tr('已核对历史耗时'),unavailable:tr('历史核对不可用，沿用本机记录')}[state];
	if(state!=='available')return element(parent,'p','hint',label);
	const b=element(parent,'button','pt-speed-switch',label);
	b.disabled=!!timingRequest;
	b.setAttribute('aria-description',tr('通过本机 CLI 核对本会话历史耗时'));
	b.onclick=e=>{
		if(!e.isTrusted || timingRequest || document.hidden || !prefs.speed || hostModal())return;
		reconcile();
		if(!b.isConnected || !visible(b) || !speedDetails.contains(b) || b.disabled ||
				(center?.opened() && !center.motionVisible()))return;
		timingRequest=++timingTicket;
		b.disabled=true;
		notifyRunner();
	};
}
// Never retain chart nodes, child reads or clock leases across a Hub visit.
let speedResume;
function rememberSpeed(open,hub){
	if(!open || !prefs.speed || !id || !hub && (view!=='speed' || !center?.opened()))speedResume=null;
	else if(hub && !panel.hidden && panel.dataset.compact==='true' && panel.dataset.page==='speed'){
		const {series,limit,metric,pin,more}=speedDetails.querySelector('.pt-spark-card')||{};
		speedResume={epoch,mode:prefs.speedMode,series,limit,metric,pin,more,scroll:panel.scrollTop,
			expanded:speedDetails.querySelector('.pt-speed-history')?.open};
	}
}
function renderSpeedView({main,last,h,historical,live,fallback,speed,reply,pending}) {
	const compact=view==='speed';
	const header=compact && panel.querySelector('.dg-pop-speed-model');
	if(header){
		const model=speedModelName(pending?value?.model:main?.model||value?.model)||tr('模型未知');
		if(model!==header.textContent)header.title=header.textContent=model;
	}
	const th=prefs.usage?value?.thread:null;
	const data=center && prefs.modelCache && value?.modelCache;
	const changes=data?.changes?.length?data.changeCount:0;
	const delta=data?.changes?.at(-1)?.delta?.hitPct;
	const cost=speedPrice();
	// The lease can change without a new measurement. Check live/waiting
	// against the mounted clock so a deadline crossed during rendering counts.
	const t=speed?.timing,leased=t?.status==='running' && t.turns>0;
	const measured=leased?{...speed,timing:{...t,liveUntilMs:undefined}}:speed;
	const signature=JSON.stringify([measured,compact,pending,prefs.speedMode,epoch,id,value?.model,th?.total,th?.input,th?.cached,th?.output,
		prefs.usage,prefs.localStats,prefs.currency,cost,value?.pricing?.fx,changes,delta,
		value?.childCount,value?.childTicket,value?.children]);
	if(signature===speedKey){
		if(!leased)return;
		const clock=speedDetails.querySelector('.pt-clock.running');
		if(!!clock===clockRunning(t)){
			clock?.renew(t);
			return;
		}
	}
	stopClock();
	const back=compact && speedResume?.epoch===epoch && speedResume.mode===prefs.speedMode?speedResume:null;
	if(compact)speedResume=null;
	const chart=back||speedDetails.querySelector('.pt-spark-card');
	const focused=speedDetails.contains(root.activeElement) && root.activeElement?.dataset.point;
	const expanded=back?.expanded??speedDetails.querySelector('.pt-speed-history')?.open;
	const explain=speedDetails.querySelector('.pt-speed-help[aria-expanded=true]');
	const showRules=speedChildrenOpen && !!speedDetails.querySelector('.pt-speed-agents[open] [data-point=verified][aria-expanded=true]');
	const scroll=panel.scrollTop;
	speedKey=signature;
	speedDetails.replaceChildren();
	const hero=element(speedDetails,'div','pt-velocity');
	speedModes(hero,compact);
	const block=compact && (main || pending)?element(hero,'div','dg-rate-block'):hero;
	if(pending)element(hero,'div','pt-first-report',tr('尚无用量上报'));
	if((pending || live) && t?.activeToolStartMs)element(block,'div','pt-tool-time');
	let timerLabel;
	if(compact && pending && !main){
		hero.dataset.state='live';
		timerLabel=element(element(block,'div','pt-speed-top'),'span',null,tr('本轮已运行'));
		element(block,'strong','pt-speed-value dg-pending-time',speedLabel.textContent);
	}
	const visibleRate=element(block,'div','pt-visible-rate');
	visibleRate.title=reply?replyNote:visibleRateNote;
	const sampleLabel=element(visibleRate,'span',null,tr('可见输出估速 · 近 3 秒'));
	if(!main && canEstimate && prefs.speedMode==='dynamic' && policy.content){
		const info=infoDisclosure(timerLabel||sampleLabel,timerLabel?hero:visibleRate,tr('查看速度计算方法'),visibleRateNote,{open:!!explain,buttonClass:'pt-speed-help'});
		info.button.dataset.point='help';
	}
	const visibleValue=element(visibleRate,'strong');
	visibleValue.append(document.createTextNode(''));
	element(visibleValue,'small',null,' tok/s');
	visibleRate.hidden=true;
	element(hero,'p','hint pt-sample-limit').hidden=true;
	if(main) speedBody(hero,{main,last,h,historical,live,fallback,speed,chart,expanded,explain,th,cost,showRules,block,compact,header,reply,pending});
	else {
		speedClock(hero,speed?.timing);
		if(!pending)element(hero,'p','pt-empty',!id?tr('等待识别当前会话'):fallback?tr('同模型历史暂无合格样本。'):tr('等待速度数据'));
		historyCheck(hero,speed?.check);
	}
	if(live)showSpeedAge();
	const history=compact && Math.abs(delta??0)<20 && hero.querySelector('.pt-speed-history');
	speedSwitch(history||hero,changes,delta);
	if(focused){
		const keep=[...speedDetails.querySelectorAll('[data-point]')].find(b=>b.dataset.point===focused);
		(keep||panel).focus({preventScroll:true});
	}
	panel.scrollTop=scroll;
	if(back)queueMicrotask(()=>{if(hero.isConnected && !panel.hidden && epoch===back.epoch)panel.scrollTop=back.scroll;});
}
function speedMetrics(hero,r,t,live,historical,reply,waiting){
	const grid=element(hero,'div','dg-speed-grid');
	const first=r.firstTokenMs??(t?.status==='completed' && t.turnMs===r.durationMs?t.firstTokenMs:null);
	function metric(name,text){
		const [n,...units]=text.split(' ');
		const row=speedRow(grid,name,n);
		if(units.length)element(row.lastChild,'small',null,' '+units.join(' '));
		return row;
	}
	if(historical){
		metric(tr('累计输出'),tokenCount(r.output,short)).title=tokenCount(r.output);
		metric(tr('累计耗时'),elapsed(r.durationMs));
		metric(r.basis==='turn'?tr('单轮峰值'):tr('峰值'),rate(r.peak)+' tok/s');
	}else if(live){
		metric(tr('上报响应'),fmt(r.responses));
		metric(tr('上报输出'),tokenCount(r.output,short)).title=tokenCount(r.output);
		metric(tr('上报时耗时'),elapsed(r.durationMs));
	}else if(reply){
		metric(tr('首 Token 延迟'),elapsed(first));
		if(reply.beforeMs!=null)metric(tr('最终回复前'),elapsed(reply.beforeMs)).classList.add('pt-reply-start');
	}else{
		metric(waiting?tr('上轮首 Token 延迟'):tr('首 Token 延迟'),elapsed(first));
		metric(tr('上轮耗时'),elapsed(r.durationMs));
		metric(tr('上轮输出'),tokenCount(r.output,short)).title=tokenCount(r.output);
	}
}
function speedBody(hero,{main,last,h,historical,live,fallback,speed,chart,expanded,explain,th,cost,showRules,block,compact,header,reply,pending}) {
	const same=h?.model && h.model===main.model && h.count>0;
	const waiting=compact && pending;
	hero.dataset.state=live || waiting?'live':historical?'history':'done';
	const top=element(block,'div','pt-speed-top');
	const label=element(top,'span',null,waiting?tr('本轮已运行'):historical?tr('同模型历史'):
		live?(compact?tr('本轮累计估速'):tr('本轮估算')):compact && reply?tr('整轮均速'):tr('上一轮均速'));
	const basis=historical && h.basis==='stream'?tr('同响应流式计时'):historical && h.basis==='whole'?
		tr('请求全程均速 · 缺少可靠的流式计时'):tr('轮级均速 · 未上报同一请求的流式起止时间');
	const outputNote=historical && h.basis!=='turn'?tr('输出含推理，可能多于可见文本。'):speedNote;
	const method=[reply && replyNote,basis,outputNote,canEstimate && prefs.speedMode==='dynamic' && policy.content?visibleRateNote:''].filter(Boolean).join('\n');
	const info=infoDisclosure(label,hero,tr('查看速度计算方法'),method,{open:!!explain,buttonClass:'pt-speed-help ctx-estimate'});
	info.button.dataset.point='help';
	if(!header){
		const model=element(top,'span',null,speedModelName(main.model) || tr('模型未知'));
		model.title=model.textContent;
	}
	const lead=element(block,'div','pt-speed-lead');
	if(waiting)element(lead,'strong','pt-speed-value dg-pending-time',speedLabel.textContent);
	else element(element(lead,'strong','pt-speed-value',rate(main.rate)),'small',null,' tok/s');
	const cmp=element(lead,'div','pt-speed-compare');
	if(same && h.basis==='turn')cmp.title=tr('同模型整轮加权，峰值为最快一轮的均速。');
	if(historical){
		speedRow(cmp,historyWeight(h),compact?tr`全部 ${fmt(h.count)} 个样本`:tr`${fmt(h.count)} 个样本`);
		if(compact && h.median)speedRow(cmp,tr('整轮中位数'),rate(h.median)+' tok/s');
	}
	else if(same && h.basis==='turn' && !h.prior)
		speedRow(cmp,h.crossEffort?tr('跨档位'):tr('同模型均速'),rate(h.rate));
	else if(last && main!==last)speedRow(cmp,tr('上一轮'),rate(last.rate),speedModelName(last.model));
	const r=historical?null:live||last;
	const share=r?.reasoning!=null && r.output>0 && r.reasoning<=r.output;
	const fold=speedFold(hero,'history',waiting?tr('上一轮均速'):compact?tr('耗时与推理'):tr('更多统计'),
		waiting?rate(main.rate)+' tok/s':null);
	if(waiting){
		const model=element(fold.querySelector('strong'),'span','dg-last-model',speedModelName(main.model)||tr('模型未知'));
		model.title=model.textContent;
	}
	const details=compact?fold:hero;
	if(reply){
		const quantity=p=>tokenCount(p.output)+' / '+elapsed(p.durationMs);
		if(compact){
			element(block,'span','pt-turn-duration',quantity(main));
			element(block,'span','pt-reply-duration',quantity(reply));
		}else{
			if(reply.beforeMs!=null)speedRow(hero,tr('最终回复前'),elapsed(reply.beforeMs));
			speedRow(details,tr('回复输出与耗时'),quantity(reply));
		}
	}
	const timing=compact && !waiting?element(hero,'div','dg-turn-status'):null;
	speedClock(details,speed.timing,{current:!!live,historical,brief:timing,measured:compact && !live && r});
	reasoningShare(details,r,live);
	if(compact)speedMetrics(waiting?fold:hero,main,speed.timing,live,historical,reply,waiting);
	if(historical && h.crossEffort)element(top,'small',null,tr('跨档位'));
	if(!speed.timing && (!compact || live) && r?.firstTokenMs!=null)
		speedRow(details,live?tr('本轮首 Token 延迟'):tr('上轮首 Token 延迟'),elapsed(r.firstTokenMs));
	if(fallback)element(hero,'p','hint',historyFallback(live));
	if(compact && same && !live && !pending && !historical && h.prior){
		const p=h.prior,n=fmt(p.count),diff=main.rate-p.rate;
		const basis=tr('同模型、同档位，不含上轮。均速按耗时加权。');
		const row=speedRow(hero,tr`同档前 ${n} 轮均速`+' '+rate(p.rate),
			Math.abs(diff)<.05?'≈ '+rate(main.rate)+' tok/s':(diff>0?tr('快 '):tr('慢 '))+rate(Math.abs(diff))+' tok/s',basis);
		row.classList.add('dg-speed-prior');
		if(Math.abs(diff)>=.05)row.lastChild.className=diff>0?'dg-faster':'dg-slower';
		speedRow(fold,tr`同档前 ${n} 轮中位数`,rate(p.median)+' tok/s',basis);
	}
	const enough=rows=>rows?.filter(p=>p?.rate>0).length>=2;
	if(live && enough(speed.points))speedTrend(hero,speed.points,true,main,chart);
	else if((!live || compact) && same && h.basis==='turn' && enough(speed.trend))
		speedTrend(hero,speed.trend,false,main,chart);
	const counts=speed.counts;
	const caption=[counts?.turns!=null?tr`${fmt(counts.turns)} 轮`:'',counts?.responses!=null?tr`${fmt(counts.responses)} 次响应`:''].filter(Boolean).join(' · ');
	hero.append(fold);
	const summary=fold.querySelector('summary');
	if(compact && share && !waiting)element(summary,'span','dg-share',tr('推理占输出 ')+(100*r.reasoning/r.output).toFixed(1)+'%');
	if(caption)element(compact && (share || waiting)?fold:summary,'span',compact && (share || waiting)?'hint':null,caption);
	summary.title=tr('已完成轮数 · 可核实的响应数含本轮，已排除失败与中止轮次。');
	if(cost)speedRow(fold,cost.partial?tr('主会话累计 API 估算 · 部分'):tr('主会话累计 API 估算'),cost.amount,cost.tip).classList.add('pt-speed-cost');
	if(same && h.peak>0 && (historical?!compact:h.basis==='turn'))
		speedRow(fold,h.basis==='turn'?tr('单轮峰值'):tr('峰值'),rate(h.peak)+' tok/s');
	if(live)element(timing||hero,'div','pt-speed-age');
	if(!compact && !historical && !share)speedRow(fold,tr('输出'),tokenCount(main.output)+(live?' · '+tr`${fmt(main.responses)} 次响应`:''));
	historyCheck(fold,speed.check);
	const k=live?tr('本轮'):tr('上轮');
	if(r){
		if(live && last)speedRow(fold,tr('上一轮均速'),rate(last.rate)+' tok/s',speedModelName(last.model));
		if(!speed.timing && !compact)speedRow(fold,tr`${k}耗时`,elapsed(r.durationMs));
		if(r.toolCalls!=null)speedRow(fold,tr`${k}工具调用`,tr`${fmt(r.toolCalls)} 次`);
	}
	if(same && h.basis==='turn')speedWait(fold,speed.trend);
	if(h?.count)speedHistory(fold,h,historical,compact);
	if(th){
		const group=element(fold,'div','pt-speed-usage');
		speedRow(group,tr('主会话累计'),tokenCount(th.total,short),tokenCount(th.total)+tr('，不含子智能体。'));
		if(th.input>0 && th.cached!=null && th.cached<=th.input)
			speedRow(group,tr('会话缓存命中'),(100*th.cached/th.input).toFixed(1)+'%',fmt(th.cached)+' / '+fmt(th.input));
		for(const [name,key] of [[tr('会话输入'),'input'],[tr('其中缓存读取'),'cached'],[tr('会话输出'),'output']])
			if(th[key]!=null)speedRow(group,name,fmt(th[key]));
	}
	fold.open=!!expanded;
	speedAgents(hero,speedChildrenOpen,showRules);
}

function compactQuotaWindow(box,g,w,caption,conflict){
	const summary=desk?.summary?.(g,w,conflict);
	const expired=Date.parse(w.resetsAt)<=Date.now(), left=w.remainingPct;
	const title=element(box,'div','heading');
	const tone=desk?.tone(left)||color(w.usedPct);
	const dot=element(title,'span','pt-q-dot');
	dot.style.background=expired?'var(--sub)':tone;
	element(title,'span',null,caption);
	element(title,'strong',null,expired?tr('快照已过期'):tr('剩余 ')+quotaPct(left));
	if(!expired){
		const meter=element(box,'div','meter');
		const bar=element(meter,'div');
		bar.style.width=Math.max(0,Math.min(left,100))+'%';
		bar.style.background=tone;
		const expected=summary?.pace?.expected;
		if(Number.isFinite(expected) && !summary.stale && !summary.blocked && !conflict){
			const mark=element(meter,'span','pt-pace-mark');
			mark.style.left=expected.toFixed(1)+'%';
			mark.title=tr`按时间匀速参考剩余 ${Math.round(expected)}%`;
		}
	}
	const when=[w.liveAt?tr('实时查询'):'',!expired&&w.resetsAt?stamp(w.resetsAt):'',countdown(w.resetsAt)].filter(Boolean);
	element(box,'p','hint',when.join(' · ')).title=stamp(w.liveAt||g.at);
	if(summary?.recent && !expired)element(box,'p','hint',summary.recent);
	if(summary?.status && !expired){
		const row=element(box,'div','pt-pace-row');
		const label=element(row,'span','pt-pace-pill',summary.status);
		label.dataset.tone=summary.tint==='bad' || summary.tint==='warn'?'warn':summary.tint==='ok'?'ok':'neutral';
	}
}
