// Predict only from this session and aligned checks. History is chart-only.
function quotaChange(w,at){
	const end=Date.parse(w.resetsAt),seen=Date.parse(at),span=w.minutes*60000;
	if(!Number.isSafeInteger(span)||span<=0||!(seen>=end-span&&seen<end))return null;
	const horizon=span>86400000?86400000:Math.min(span,3600000), times=w.observed||[],usage=w.history||[];
	if(times.length!==usage.length)return null;
	let first,last,gap=false,rebound=false;
	const append=(t,v)=>{
		if(!Number.isFinite(t)||t<end-span||t>seen||!Number.isFinite(v)||v<0||v>100)return false;
		if(t<seen-horizon)return true;
		if(last){
			if(t<last.t||t===last.t&&v!==last.v)return false;
			if(t-last.t>21600000)gap=true;
			if(v>last.v)rebound=true;
		}
		last={t,v};first??=last;
		return true;
	};
	for(let i=0;i<times.length;i++)
		if(!append(Date.parse(times[i]),Number(Math.max(0,100-usage[i]).toFixed(6))))return null;
	if(w.liveAt&&w.reportedAt&&!append(Date.parse(w.reportedAt),w.reportedPct))return null;
	if(!append(seen,w.remainingPct)||first.t===seen)return null;
	return {ms:seen-first.t,delta:Number((first.v-w.remainingPct).toFixed(6)),gap,rebound};
}
function quotaCoverage(ms){
	const seconds=Math.floor(ms/1000),minutes=Math.floor(seconds/60),hours=Math.floor(minutes/60);
	if(hours>=24)return Math.floor(hours/24)+tr(' 天')+(hours%24?' '+hours%24+tr(' 小时'):'');
	if(hours)return hours+tr(' 小时')+(minutes%60?' '+minutes%60+tr(' 分钟'):'');
	if(minutes)return minutes+tr(' 分钟')+(seconds%60?' '+seconds%60+tr(' 秒'):'');
	return seconds?seconds+tr(' 秒'):tr('不到 1 秒');
}
// Timers refresh age only.
function quotaPace(w,at,now=Date.now(),change=quotaChange(w,at)){
	const day=86400000,reset=Date.parse(w.resetsAt),seen=Date.parse(at), p=w.remainingPct,span=w.minutes*60000,left=reset-seen;
	if(w.minutes!==10080||!Number.isFinite(p)||p<0||p>100||!Number.isFinite(seen)||
		 !Number.isFinite(reset)||seen>now+60000||reset<=now||left<=0||left>span)return null;
	const days=left/day,elapsed=7-days,expected=100*left/span,delta=p-expected,
		stale=now-seen>1800000,early=elapsed<.25,final=days<1;
	const rate=!w.historyLimited&&change&&!change.gap&&!change.rebound&&change.ms>=3600000&&change.delta>=2?
		change.delta*day/change.ms:null;
	const projection=!stale&&!early&&!final&&p>0&&rate?p/rate:null, over=projection!==null&&projection<days, fast=delta<=-5&&over,
		forecast=fast||projection>=days&&delta>-5?projection:null;
	return {expected,delta,days,rate,early,stale,final,forecast,fast,over,
		allowance:projection===null?null:p*change.ms/left,
		budget:final||early||stale?null:p/days};
}
// Same 1 s tolerance as overviewRange.
function sameQuotaCycle(resets) {
	return resets.length>0 && Math.max(...resets)-Math.min(...resets)<=1000;
}

// Allow CLI rounding for live data only.
function validQuotaCycle(w,now){
	const left=Date.parse(w.resetsAt)-now;
	return Number.isSafeInteger(w.minutes)&&Number.isSafeInteger(w.minutes*60000)&&left>0&&left<=w.minutes*60000;
}
function quotaMatch(online,g,w,now){
	if(!g.id||!validQuotaCycle(w,now))return;
	const group=online.find(o=>o.id===g.id&&o.plan===g.plan);
	if(!group)return;
	const same=v=>v.minutes===w.minutes&&validQuotaCycle(v,now)&&
		Math.abs(Date.parse(v.resetsAt)-Date.parse(w.resetsAt))<=60000;
	const choices=group.windows.filter(same);
	// Allow renamed slots only for a unique period.
	const window=choices.find(v=>v.name===w.name)||
		(choices.length===1&&g.windows.filter(same).length===1?choices[0]:null);
	if(window)return {group,window};
}
function matchesLocalCycle(online,local,now=Date.now()){
	return local.some(g=>g.windows.some(w=>quotaMatch(online,g,w,now)));
}
function mergeQuotaGroups(online,local,now,used){
	// Retain per-slot timing and history. Match windows independently.
	return local.map(g=>({...g,windows:g.windows.map(w=>{
		const hit=quotaMatch(online,g,w,now);
		if(!hit||!(Date.parse(hit.group.at)>Date.parse(g.at)))return w;
		used?.add(hit.window);
		const {usedPct,remainingPct}=hit.window;
		return {...w,usedPct,remainingPct,liveAt:hit.group.at,liveBlocked:!!hit.group.blocked,
			reportedAt:g.at,reportedPct:w.remainingPct};
	})}));
}
function createQuotaDesk(){
	const chartFeature='quota-chart';
	const reviewFeature='quota-review';
	let reviewBox,reviewView,accountWindows=[];
	const allowReview=()=>!!((id || localHome) && canScan() && !options.blocked && (!remote || localHome) && typeof useFeature==='function');
	function releaseReview(){
		if(reviewBox)releaseFeature(reviewFeature);
		reviewBox?.remove();
		reviewBox=reviewView=null;
	}
	function currentReview(box){
		return box===reviewBox && allowReview() && binding===epoch && visible() &&
			!document.hidden && !command && !design?.privacy?.request() && limits.contains(box);
	}
	function drawReview(){
		const box=reviewBox,current=()=>currentReview(box);
		if(!box || reviewView || !current())return;
		reviewView=useFeature(reviewFeature,box,{box,panel,icon:center.icon,navigateButtons,tr,element,div,strong,span,btn,svgElement,fmt,short,
			fullyVisible,uiLocale,createExporter,notifyRunner,current,next:()=>++serial,
			openRequests:prefs.usage && design.requests && center?.quotaRequests?
				(token,summary)=>{if(current() && prefs.usage)center.quotaRequests({ticket,...token},summary,remember('.qr-requests'));}:null,
			prefs:{currency:prefs.currency,subFee:prefs.subFee,subFeeCurrency:prefs.subFeeCurrency}},
			current,drawReview);
		if(!reviewView)return;
		try {reviewView.start();}
		catch {reviewView=null;failFeature(reviewFeature);}
	}
	function releaseChart(){
		if(typeof releaseFeature==='function')releaseFeature(chartFeature);
	}
	function redrawChart(){
		// Signals like local history or window selection can change in flight.
		// Recompute from the current snapshot even when the data stamp is unchanged.
		signature='';
		render();
	}
	let analytics=0,analyticsSerial=0,deadline=0,resetDetails=false,
		serial=0,ticket=0,binding=-1,manual=0,pending=false,online=null,remote=false,problem='',local=null,failed=false,
		mode='cycle',selected='',chartKey='',signature='',revision=0,timeout, timers=[];
	const num=v=>Number(v>0&&v<.05?v.toPrecision(2):v.toFixed(1)).toString(), key=quotaKey,ranges=new Map(),
		title=w=>w.minutes===10080?tr('周额度'):w.minutes?tr`${period(w.minutes)}额度`:tr('周期未知'),
		tone=p=>p<=Number(prefs.lowAt)?'var(--error)':p<=25?'var(--alert)':'var(--blue)',
		visible=()=>active()&&prefs.quota&&kind==='composer'&&center?.opened()&&!panel.hidden&&!editing&&view==='quota';
	const source=()=>value?.windows||[], canScan=()=>policy.history&&prefs.quotaHistory&&prefs.localStats,
		latest=groups=>Math.max(...groups.map(g=>Date.parse(g.at)).filter(Number.isFinite));
	function snapshot(){
		const groups=source(),now=Date.now();
		if(online&&(online.epoch!==epoch||!prefs.quota||!active()||now>=online.until||latest(groups)>online.at))online=null;
		if(!online)return {groups};
		const match=matchesLocalCycle(online.groups,groups,now);
		// Expiry cannot switch accounts.
		if(match)online.showRemote=false;
		const conflict=!match&&groups.some(g=>g.windows.some(w=>validQuotaCycle(w,now)));
		// Keep explicit selection on expiry.
		const separate=!match&&(!groups.length||online.showRemote), used=new Set(),
			merged=match?mergeQuotaGroups(online.groups,groups,now,used):groups;
		// Unaligned CLI data is read-only.
		const other=match?online.groups.flatMap(g=>g.windows
			.filter(w=>!used.has(w)&&!(Date.parse(w.resetsAt)<=now))
			.map(w=>({id:g.id,plan:g.plan,w}))):[];
		const credits=online.credits, expires=Date.parse(credits?.expiresAt);
		// Require fresh default-profile matches for every window.
		const supported=match && groups.length===1 && groups[0].windows.every(w=>quotaMatch(online.groups,groups[0],w,now));
		const show=credits && (supported || separate) && !(expires<=now) &&
			online.groups.some(g=>g.windows.some(w=>validQuotaCycle(w,now)));
		return {groups:merged,separate,conflict,other,
			until:Math.min(online.until,show&&expires||Infinity,...other.map(({w})=>Date.parse(w.resetsAt)||Infinity)),
			credits:show&&!separate?credits:null,remoteCredits:show&&separate?credits:null};
	}
	const tag=(parent,cls,text,type='span')=>element(parent,type,'pt-qd-'+cls,text);
	const errors={QUOTA_CLI:tr('无法核实官方 CLI 或默认配置目录'),QUOTA_EMPTY:tr('默认账号没有返回额度窗口'),
		QUOTA_TIMEOUT:tr('额度查询超时'),QUOTA_BUSY:tr('请稍等几秒再刷新'),QUOTA_PROTOCOL:tr('无法识别额度数据'),
		QUOTA_CANCELLED:tr('查询已取消'),QUOTA_UNAVAILABLE:tr('查询失败，请检查 Codex 登录状态和网络')};
	function close(){
		if(!ticket)return;
		releaseReview();
		releaseChart();
		clearTimeout(timeout);
		analytics=0;resetDetails=false;
		ticket=manual=0;binding=-1;pending=remote=failed=false;
		accountWindows=[];local=null;mode='cycle';signature=selected=problem=chartKey='';ranges.clear();
		timers=[];
		limits.replaceChildren();
	}
	function request(){
		if(!visible()||!ticket||binding!==epoch)return null;
		const review=allowReview() && reviewView?.request();
		return {ticket,manual:pending?manual:0,local:canScan()&&!remote,...(review?{review,home:!id && localHome}:{}),
			...(pending&&resetDetails?{resetDetails:true}:{}),analytics:Date.now()<deadline?analytics:0};
	}
	function claimAnalytics(t,n){
		if(!options.usageAnalytics || !n || n!==analytics || ticket!==t || !request() || Date.now()>=deadline)return false;
		analytics=0;
		return true;
	}
	function deliver(id,r,e){
		if(!request()||e!==epoch||ticket!==id)return false;
		if(r?.kind==='review'){
			if(r.generation!==generation || !allowReview() || !reviewView?.deliver(r))return false;
			if(!r.progress){
				accountWindows=r.windows||[];
				render();
			}
			return true;
		}
		if(r?.kind==='online'&&pending&&r.manual===manual){
			clearTimeout(timeout);
			pending=false;
			if(r.groups?.length){
				const at=latest(r.groups),now=Date.now();
				if(Number.isFinite(at)&&at<=now+60000){
					const credits=r.resetCredits && {availableCount:r.resetCredits.availableCount,
						checked:resetDetails,noExpiry:resetDetails&&r.resetCredits.noExpiry===true,
						expiresAt:resetDetails?r.resetCredits.expiresAt:undefined};
					online={groups:r.groups,at,epoch,credits,until:Math.min(now,at)+600000,showRemote:true};
					problem='';
				}else problem=errors.QUOTA_PROTOCOL;
			}else problem=errors[r.error]||errors.QUOTA_UNAVAILABLE;
			drawQuotas();
		}else if(r?.kind==='local'&&canScan()&&!remote){
			// The minute scan can repeat data.
			if(!r.error&&r.data&&JSON.stringify(local)!==JSON.stringify(r.data)){
				local=r.data;
				revision++;
			}
			failed=!!r.error;
			render();
		}else return false;
		return true;
	}
	function button(parent,cls,text,callback){
		const b=tag(parent,cls,text,'button');
		b.onclick=e=>{if(e.isTrusted&&visible())callback();};
		return b;
	}
	function symbol(b,path){
		const svg=svgElement(b,'svg',{viewBox:'0 0 24 24','aria-hidden':true});
		svgElement(svg,'path',{d:path});
		b.prepend(svg);
	}
	function refresh(details=false){
		if(pending)return;
		resetDetails=details===true;
		pending=true;problem='';manual++;render();notifyRunner();
		// Unlock on timeout without a retry.
		const sequence=manual,open=ticket;
		timeout=setTimeout(()=>{
			if(!pending||manual!==sequence||ticket!==open||!visible())return;
			pending=false;problem=errors.QUOTA_TIMEOUT;render();
		},24000);
	}
	const expandedRows=()=>new Set([...limits.querySelectorAll('.pt-qc-interval[aria-expanded=true],.pt-qc-single[open]')].map(b=>b.dataset.period));
	function remember(selector){
		const scope=()=>JSON.stringify([policy.history,canScan(),remote,online?.at,
			source().flatMap(g=>g.windows.map(w=>[key(g,w),Date.parse(w.resetsAt)<=Date.now()]))]);
		const saved={selected,mode,chartKey,local,failed,problem,scroll:panel.scrollTop,scope:scope(),ranges:[...ranges]},
			expanded=expandedRows(),
			choices=new Map([...limits.querySelectorAll('.pt-qc-slider')].map(s=>[s.closest('.pt-qc-detail')?.id,s.dataset.choice]));
		return ()=>{
			if(!request()||scope()!==saved.scope)return;
			({selected,mode,chartKey,problem}=saved);
			if(canScan())({local,failed}=saved);
			for(const [id,range] of saved.ranges)ranges.set(id,range);
			signature='';
			render(undefined,expanded);
			if(saved.chartKey===chartKey)for(const s of limits.querySelectorAll('.pt-qc-slider'))
				s.restorePoint(choices.get(s.closest('.pt-qc-detail')?.id));
			panel.scrollTop=saved.scroll;
			limits.querySelector(selector)?.focus(noScroll);
		};
	}
	function alert(g,w,label,messages,state,conflict=false){
		if(!prefs.paceAlert||state.pace||(w.liveBlocked??g.blocked)||w.remainingPct<=Number(prefs.lowAt)&&prefs.lowAlert)return;
		const {pace}=summary(g,w,conflict);
		if(!pace?.fast)return;
		messages.push(tr`${label} 按近期消耗，预计提前 ${duration((pace.days-pace.forecast)*86400000)} 耗尽`);
		state.pace=true;
	}
	function duration(ms){
		const n=Math.max(1,Math.ceil(ms/60000)),m=n%60,h=Math.floor(n/60),d=Math.floor(h/24);
		if(d)return d+tr(' 天')+(h%24?' '+h%24+tr(' 小时'):'');
		if(h)return h+tr(' 小时')+(m?' '+m+tr(' 分钟'):'');
		return n+tr(' 分钟');
	}
	// History affects only chart samples.
	function observation(g,w){
		const reset=Date.parse(w.resetsAt),start=reset-w.minutes*60000,
			series=!remote&&!accountWindows.includes(g)&&canScan()&&local?.series?.find(s=>key(s,s)===key(g,w)), byTime=new Map();
		const add=(at,remainingPct)=>{
			const ms=Date.parse(at);
			if(!Number.isFinite(ms)||ms>Date.now()+1000||!Number.isFinite(remainingPct)||remainingPct<0||remainingPct>100)return;
			if(Number.isFinite(reset)&&(ms>=reset||w.minutes&&ms<start))return;
			byTime.set(ms,{at,remainingPct});
		};
		for(const p of series?.points||[])add(p.at,p.remainingPct);
		if(w.observed?.length&&w.observed.length===w.history?.length)
			w.observed.forEach((t,i)=>add(t,Math.max(0,100-w.history[i])));
		add(g.at,w.reportedPct??w.remainingPct);
		if(w.liveAt)add(w.liveAt,w.remainingPct);
		const points=[...byTime.entries()].sort((a,b)=>a[0]-b[0]).map(pair=>pair[1]);
		return {g,w,points,aggregated:!!series,previous:series?.previous||[],at:w.liveAt||g.at,
			expired:reset<=Date.now(),key:key(g,w)};
	}
	function updateTimers(now){
		for(const update of timers)update(now);
	}
	function timedText(node,format){
		timers.push(now=>{
			const text=format(now);
			if(node.textContent!==text)node.textContent=text;
		});
	}
	function age(at,now){
		const minutes=Math.floor((now-Date.parse(at))/60000);
		if(minutes<0||minutes>=60)return stamp(at);
		return minutes?tr`${minutes} 分钟前`:tr('刚刚');
	}
	function summary(g,w,conflict=false){
		const at=w.liveAt||g.at,seen=Date.parse(at),now=Date.now(),rem=w.remainingPct,
			stale=!Number.isFinite(seen)||now-seen>1800000||seen>now+60000,
			blocked=!!(w.liveBlocked??g.blocked),expired=Date.parse(w.resetsAt)<=now, valid=!blocked&&!expired&&!stale,
			change=valid?quotaChange(w,at):null;
		const pace=valid&&!conflict?quotaPace(w,at,now,change):null;
		const [status='',tint='muted']=expired?[tr('已过期')]:blocked?[tr('常规使用受限'),'bad']:
			!rem?[tr('额度用尽'),'bad']:stale?[tr('快照较早')]:
			rem<=Number(prefs.lowAt)?[tr('额度偏低'),'bad']:pace?.early?[tr('周期刚开始')]:
			pace?.final?[tr('最后一天')]:pace?.over?[tr('近期消耗偏快'),'warn']:
			rem<=25?[tr('余量较少'),'warn']:pace?.allowance!=null?[tr('近期在预算内'),'ok']:[];
		let recent='';
		if(change){
			const amount=Math.abs(change.delta);
			const message=change.rebound?change.delta<0?tr`回升 ${amount} 个百分点`:tr('读数有波动'):
				change.delta?tr`减少 ${amount} 个百分点`:tr('读数未变');
			recent=tr`近 ${quotaCoverage(change.ms)}${message}`+(change.gap?tr(' · 有缺测'):'');
		}
		return {recent,status,tint,pace,stale,blocked,expired};
	}
	function card(parent,item,{caption,selectable,pressed,mixed,conflict}){
		const {w,g,at,expired}=item,rem=w.remainingPct, reset=Date.parse(w.resetsAt),seen=Date.parse(at),
			{blocked,pace,recent,status,tint}=summary(g,w,conflict),
			box=selectable?button(parent,'card',null,()=>{if(!pressed)chooseWindow(item);}):tag(parent,'card',null,'article');
		if(selectable){
			box.ariaPressed=String(pressed);
			box.dataset.window=item.key;
			box.setAttribute('aria-controls','pt-qd-trend');
		}
		const head=tag(box,'label'), label=strong(head,null,caption);
		if(w.minutes===10080)label.title=period(w.minutes);
		if(mixed&&!expired){
			const source=tag(head,'small');
			timedText(source,now=>(w.liveAt?tr('实时查询'):tr('当前会话'))+' · '+age(at,now));
		}
		const badge=tag(head,'badge dg-badge');
		if(expired){
			badge.textContent=tr('已过期');
			tag(box,'wait',tr('已到重置时间，等待新上报'));
			tag(box,'small',tr`上次剩余 ${quotaPct(rem)}`+' · '+stamp(at));
			tag(box,'meta',tr('原重置时间')+' '+stamp(w.resetsAt));
			return;
		}
		const numRow=tag(box,'number');
		span(numRow,null,tr('剩余 '));
		strong(numRow,null,quotaPct(rem));
		const m=tag(box,'meter');
		m.title=tr`已用 ${quotaPct(w.usedPct)}`;
		m.ariaDescription=m.title;
		m.role='meter';m.ariaLabel=tr`${title(w)}剩余`;
		m.ariaValueMin='0';m.ariaValueMax='100';m.ariaValueNow=String(rem);
		const bar=div(m);bar.style.width=rem+'%';bar.style.background=tone(rem);
		const meta=tag(box,'meta');
		if(Number.isFinite(reset)){
			const at=stamp(w.resetsAt);
			timedText(tag(meta,'countdown'),now=>tr`${duration(reset-now)}后重置 · ${at}`);
		}else tag(meta,'reset',tr('重置时间未知'));
		const note=tag(box,'forecast'), numbers=tag(note,'legend');
		if(recent)tag(numbers,'recent',recent);
		if(pace&&!pace.early&&rem>0){
			const tick=element(m,'i');tick.style.left=pace.expected+'%';
			tick.title=tr`按上报时刻计算的匀速参考剩余 ${num(pace.expected)}%`;
			if(pace.allowance!=null)tag(numbers,'allowance',tr`同期预算约 ${num(pace.allowance)} 个百分点`);
			if(pace.budget!=null && !pace.rate)tag(numbers,'reason',
				item.points.length===1?tr('样本不足 · 仅 1 次观测'):tr('可比样本不足'));
			if(pace.forecast!=null){
				const result=strong(numbers,null,pace.fast?tr`预计仅够用 ${duration(pace.forecast*86400000)}`:tr('预计可用到重置'));
				if(pace.fast)result.dataset.fast='true';
			}
			if(pace.budget!=null){
				const budget=tag(note,'legend');
				tag(budget,'budget',pace.fast?tr`建议日均 ≤ ${num(pace.budget)} 个百分点`:tr`日均可用约 ${num(pace.budget)} 个百分点`);
				const gap=num(Math.abs(pace.delta));
				tag(budget,'reference',+gap?pace.delta>0?tr`比匀速参考多 ${gap} 个百分点`:tr`比匀速参考少 ${gap} 个百分点`:tr('接近匀速参考'));
				if(pace.fast && pace.rate>0)
					tag(budget,'advice',tr`约为当前速率的 ${Math.round(pace.budget/pace.rate*100)}%`);
			}
			note.title=tr('日均可用按上报时剩余天数计算。预测仅参考本周期近 24 小时内的实际观测。');
		}
		if(!numbers.childElementCount)tag(numbers,'recent',blocked?tr('服务端报告常规使用受限'):tr('上报时间')+' '+stamp(at));
		const stale=tag(box,'stale',blocked||!rem?tr('快照较早，等待会话上报'):tr('可手动刷新或等待会话上报'));
		let wasOld;
		timers.push(now=>{
			const old=!Number.isFinite(seen)||now-seen>1800000||seen>now+60000;
			if(wasOld===old)return;
			wasOld=old;
			const text=old&&!blocked&&rem>0?tr('快照较早'):status;
			badge.hidden=!text;badge.textContent=text;badge.dataset.tone=old&&!blocked&&rem>0?'muted':tint;
			note.hidden=old;stale.hidden=!old;
			const tick=m.querySelector('i');
			if(tick)tick.hidden=old;
		});
	}
	function reveal(target){
		if(!request()||!source().some(g=>g.windows.some(w=>key(g,w)===target)))return;
		if(online)online.showRemote=false;
		ranges.delete(target);selected=target;mode='cycle';render();
		limits.querySelector('.pt-qd-choose,.pt-qd-card[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
	}
	function chooseWindow(item){
		if(item.key===selected)return;
		selected=item.key;mode='cycle';render();
	}
	function render(state=snapshot(),reopen){
		if(!visible())return;
		if(binding!==epoch){close();binding=epoch;ticket=++serial;}
		remote=!!state.separate;
		const reviewAllowed=allowReview();
		if(!reviewAllowed){releaseReview();accountWindows=[];}
		const now=Date.now(),valid=w=>validQuotaCycle(w,now);
		// Account history is a local, dated reading for this panel only. Never
		// use it for reminders or overwrite a newer session or online check.
		const account=accountWindows.find(g=>g.id==='codex' && g.windows.some(valid) &&
			!state.groups.some(s=>s.id==='codex' && s.windows.some(valid)) &&
			Date.parse(g.at)>latest(state.groups.filter(s=>s.id==='codex')));
		const data=remote?online.groups:account?[account,...state.groups.filter(g=>g.id!=='codex')]:state.groups;
		const stampState=()=>JSON.stringify([state.credits,state.remoteCredits,state.other,ticket,manual,pending,remote,state.conflict,problem,failed,revision,selected,mode,
			prefs.lowAt,prefs.lowAlert,prefs.paceAlert,prefs.resetAlert,canScan(),prefs.localStats,policy.history,reviewAllowed,
			mode==='daily'?new Date(now).toDateString():mode==='hour'||mode==='day'?Math.floor(now/60000):null,
			data,data.flatMap(g=>g.windows.map(w=>Date.parse(w.resetsAt)<=now))]);
		const sig=stampState();
		if(sig===signature&&limits.childElementCount){drawReview();return updateTimers(now);}
		signature=sig;
		timers=[];
		const savedScroll=panel.scrollTop,focus=root.activeElement;
		const peers=()=>[...limits.querySelectorAll('button,input,select,summary,[tabindex]')].filter(b=>
			b.tagName===focus.tagName&&b.className===focus.className&&b.dataset.day===focus.dataset.day&&
			b.dataset.period===focus.dataset.period&&b.dataset.mode===focus.dataset.mode&&b.dataset.window===focus.dataset.window);
		const pos=focus&&limits.contains(focus)?peers().indexOf(focus):-1, chartBefore=limits.querySelector('.pt-qd-chart'),
			expanded=expandedRows(), kept=focus?.matches('.pt-qc-slider')?focus.dataset.sample:null,
			prior=limits.querySelector('.pt-qd-other[open]');
		// Preserve the mounted review (selection, focus, export and scan ticket)
		// across independent chart, reminder and live quota updates.
		for(const node of [...limits.children])if(node!==reviewBox)node.remove();
		const fragment=document.createDocumentFragment(), top=tag(fragment,'top',null,'div'), origin=tag(top,'source',null,'div'),
			tools=tag(top,'tools',null,'div');
		const entries=data.flatMap(g=>g.windows.map(w=>observation(g,w))).sort((a,b)=>Number(a.expired)-Number(b.expired)||
			(a.w.minutes||Infinity)-(b.w.minutes||Infinity));
		const groups=[...new Set(entries.map(x=>x.g))],
			desc=g=>[(g.id==='codex'?'Codex':g.id)||tr('账号额度'),g.plan?.toUpperCase()].filter(Boolean).join(' · ');
		strong(origin,null,groups.length===1?desc(groups[0]):tr('账号额度'));
		const live=entries.filter(x=>x.w.liveAt).length, total=entries.filter(x=>!x.expired).length, mixed=live>0&&live<total,
			asOf=entries.map(x=>x.at).filter(Boolean).sort().at(-1);
		if(asOf){
			const label=remote?tr('CLI 默认账号'):mixed?tr`已更新 ${live}/${total} 个窗口`:
				live?tr('实时查询'):account?localHome?tr('CLI 默认账号 · 本机记录'):tr('同账号本机记录'):tr('当前会话');
			const updated=tag(origin,'updated');
			updated.role='status';
			if(mixed)updated.dataset.partial='true';
			else if(live||remote)updated.dataset.live='true';
			updated.title=label+' · '+stamp(asOf);
			timedText(updated,now=>label+' · '+age(asOf,now));
		}
		const cli=tag(tools,'cli',tr('刷新会联网，CLI 默认账号可能与会话不同'));
		cli.id='pt-qd-cli';
		const bell=button(tools,'bell',tr('提醒'),()=>center.quotaAlerts(remember('.pt-qd-bell')));
		const alerts=[prefs.lowAlert&&tr`低额提醒阈值 ${prefs.lowAt}%`,prefs.resetAlert&&tr('到达重置时间'),
			prefs.paceAlert&&tr('周额度预计提前耗尽')].filter(Boolean);
		if(alerts.length)bell.dataset.on='true';
		bell.title=tr('设置额度提醒')+' · '+(alerts.join(' · ')||tr('已关闭'))+'\n'+tr('依据当前会话和同周期查询，本窗口每类每周期一次。');
		bell.ariaLabel=bell.title;
		symbol(bell,'M5 16l1-3V9a6 6 0 0 1 12 0v4l2 3H5M10 20a3 3 0 0 0 4 0');
		const update=button(tools,'refresh',pending?tr('正在查询…'):tr('刷新额度'),refresh);
		update.title=tr('用本机官方 Codex 查询默认账号，不会发送会话内容');
		update.setAttribute('aria-describedby',cli.id);
		update.disabled=pending;
		update.ariaBusy=String(pending);
		symbol(update,'M19 11a7.4 7.4 0 1 0-1.5 6.1M19 5v6h-6');
		if(state.conflict){
			const row=tag(fragment,'conflict',null,'div'), tabs=tag(row,'switch dg-seg',null,'div');
			navigateButtons(tabs,tr('额度来源'));
			for(const [on,name] of [[false,tr('当前会话')],[true,tr('CLI 默认账号')]]){
				const b=button(tabs,'source-tab',name,()=>{
					if(!online||remote===on)return;
					online.showRemote=on;selected='';mode='cycle';ranges.clear();render();
				});
				b.ariaPressed=String(remote===on);
			}
			tag(row,'small',tr('CLI 与会话周期或套餐不同，分开展示'));
		}
		if(state.other?.length){
			const other=tag(fragment,'other',null,'details');
			other.open=!!prior&&!pending;
			tag(other,'small',tr('CLI 默认账号 · 其他读数（不参与趋势和提醒）'),'summary');
			for(const {id,plan,w} of state.other)
				tag(other,'small',[desc({id,plan}),title(w),tr('剩余 ')+quotaPct(w.remainingPct),
					w.resetsAt?tr('重置时间')+' '+stamp(w.resetsAt):tr('重置时间未知')].join(' · '),'div');
		}
		const credits=remote?state.remoteCredits:state.credits;
		if(credits){
			const row=tag(fragment,'meta',null,'div'), count=credits.availableCount,expiry=credits.expiresAt;
			strong(row,null,tr`可用重置 ${fmt(count)} 次`);
			if(expiry)tag(row,'small',count>1?tr`最近到期 ${stamp(expiry)}`:tr`有效期至 ${stamp(expiry)}`);
			else if(credits.noExpiry)tag(row,'small',tr('无到期日'));
			else {
				const retry=credits.checked||resetDetails&&problem;
				if(retry)tag(row,'small',tr('有效期暂无法确认'));
				button(row,'expiry',pending&&resetDetails?tr('正在查询…'):retry?tr('重试'):tr('查询有效期'),()=>refresh(true)).disabled=pending;
			}
		}
		if(problem||failed&&!remote){
			tag(fragment,'problem',problem?tr`${problem}，已保留之前的数据。`:tr('本机历史读取失败，已保留现有上报。'),'div').role='status';
		}
		if(!entries.length){
			const empty=tag(fragment,'empty',null,'div');
			strong(empty,null,tr('暂未收到额度窗口数据'));
			span(empty,null,localHome?tr('可直接刷新额度，无需先发送消息。'):tr('可手动刷新或等待会话上报'));
		}
		const item=entries.find(x=>x.key===selected)||entries.find(x=>!x.expired&&x.w.minutes===10080)||entries[0],
			scope=JSON.stringify([remote,item?.key,item?.expired]);
		for(const id of ranges.keys())if(remote||!entries.some(e=>e.key===id&&!e.expired))ranges.delete(id);
		if(scope!==chartKey){chartKey=scope;mode=ranges.get(item?.key)||'cycle';}
		if(mode==='compare'&&!canScan())mode='cycle';
		const dropdown=!remote&&entries.length>4;
		const caption=e=>(groups.length>1?desc(e.g)+' · ':'')+title(e.w)+
			(entries.some(x=>x!==e&&x.g===e.g&&x.w.minutes===e.w.minutes)?' · '+e.w.name:'');
		if(dropdown){
			const choose=tag(fragment,'choose',null,'select');
			choose.ariaLabel=tr('查看哪个额度窗口');
			for(const [i,e] of entries.entries()){
				const o=element(choose,'option',null,caption(e));o.value=String(i);o.selected=e===item;
			}
			choose.onchange=e=>{if(e.isTrusted&&visible()&&entries[choose.selectedIndex])chooseWindow(entries[choose.selectedIndex]);};
		}
		if(item){
			const list=dropdown?[item]:entries, grid=tag(fragment,'grid',null,'div');
			if(list.length>1){
				grid.dataset.pair='true';
				if(!remote)navigateButtons(grid,tr('查看哪个额度窗口'));
			}
			for(const e of list)card(grid,e,{caption:caption(e),
				selectable:!remote&&!dropdown,pressed:e===item,mixed,conflict:state.conflict});
			// One shared forecast on narrow layouts.
			const note=list.length>1&&grid.querySelector('[aria-pressed=true] .pt-qd-forecast');
			if(note){
				const copy=note.cloneNode(true);
				copy.classList.add('pt-qd-detail');
				fragment.append(copy);
				timers.push(()=>copy.hidden=note.hidden);
			}
		}
		if(remote&&!state.conflict&&!localHome){
			tag(fragment,'small',tr('等待会话上报后显示趋势'),'div');
		}
		if(!item||remote)releaseChart();
		if(item&&!remote){
			const canCompare=item.g!==account&&canScan()&&!!item.g.id&&valid(item.w), eligible=canCompare&&(!local||item.aggregated),
				summary=item.g===account?tr('同账号本机记录'):!eligible?tr('当前会话记录'):failed?tr('本机记录不完整'):!local?tr('正在汇总本机同周期记录…'):tr('本机记录'),
				scope=summary+(eligible?tr(' · 可能含多账号'):'');
			const help=[
				eligible&&tr('按限制类型、套餐、周期和重置时刻匹配。可在设置 → 功能关闭本机历史。'),
				item.w.minutes===10080&&!item.expired&&tr('日均可用按上报时剩余天数计算。预测仅参考本周期近 24 小时内的实际观测。')
			].filter(Boolean).join(' ');
			const chart=tag(fragment,'chart',null,'div');
			chart.id='pt-qd-trend';
			chart.dataset.scope=JSON.stringify([item.key,mode]);
			chart.style.setProperty('--pt-qc-ink',tone(item.w.remainingPct));
			const history=item.w.history;
			chart.dataset.samples=String(item.points.length>1?item.points.length:history?.length||item.points.length);
			const sameScope=chartBefore?.dataset.scope===chart.dataset.scope,
				openHelp=sameScope?[...chartBefore.querySelectorAll('.pt-info[aria-expanded=true]')].map(b=>b.dataset.helpKey):[],
				historyAccess=policy.history;
			const onDay=prefs.localStats&&options.overviewRanges===true&&center?.openDay?date=>{
				if(request()&&!remote&&mode==='daily'&&limits.contains(chart)&&historyAccess===policy.history&&prefs.localStats)
					center.openDay(date,remember('.pt-qc-day[data-day="'+date+'"]'));
			}:null;
			function drawPlot(reuse){
				if(typeof useFeature!=='function'){
					tag(chart,'small',tr('DexGraft · 请重启完整新版'));
					return;
				}
				const renderQuotaChart=useFeature(chartFeature,chart,{tr,element,div,strong,span,btn,svgElement,
					navigateButtons,infoDisclosure,noScroll,fullyVisible,quotaPct,quotaCoverage,stamp,fmt},
					()=>!!request()&&!remote&&historyAccess===policy.history&&limits.contains(chart),redrawChart);
				if(!renderQuotaChart)return;
				try {
					const status=tag(chart,'scope',scope);
					renderQuotaChart(chart,{...item.w,historyAccess,windowTitle:caption(item),status,help,openHelp:reuse?openHelp:[],onDay,canCompare,
						expanded:reuse?(reopen||(sameScope?expanded:null)):null,points:item.points,previous:item.previous,expired:item.expired,
						limited:item.w.historyLimited||eligible&&(!!local?.limited||failed),loading:eligible&&!local&&!failed,mode,
						onMode:next=>{
							if(!request()||!limits.contains(chart)||historyAccess!==policy.history)return;
							const y=panel.scrollTop;
							mode=next;ranges.set(item.key,next);signature=stampState();
							chart.dataset.scope=JSON.stringify([item.key,mode]);
							chart.replaceChildren();drawPlot(false);
							panel.scrollTop=y;
						}});
				} catch {
					chart.replaceChildren();
					failFeature(chartFeature);
				}
			}
			drawPlot(true);
			if(prefs.localStats && item.g!==account){
				const cycles=entries.filter(e=>e.w.minutes===10080&&valid(e.w)).map(e=>Date.parse(e.w.resetsAt)),
					unique=sameQuotaCycle(cycles), foot=tag(fragment,'foot',null,'div');
				if(unique){
					// Use the latest common start for overview.
					const reset=Math.max(...cycles),
						link=button(foot,'link',policy.history?tr('查看周额度周期用量 · 本机 ›'):tr('查看周额度周期用量 · 当前会话 ›'),()=>center.cycle(remember('.pt-qd-link'))),
						range=tag(foot,'cycle',tr`周额度周期 ${stamp(reset-10080*60000)} – ${stamp(reset)}`);
					range.id='pt-qd-cycle';
					link.setAttribute('aria-describedby',range.id);
				}
				else tag(foot,'small',cycles.length?tr('存在多个周额度周期，无法确定用量范围。'):tr('暂无有效周额度周期。'));
			}
		}
		if(reviewAllowed){
			if(!reviewBox){
				reviewBox=div(limits,'dg-review');
				reviewBox.id='pt-qd-review';
				reviewBox.role='region';
				reviewBox.ariaLabel=tr('周额度复盘');
				reviewBox.tabIndex=-1;
			}
			const box=reviewBox;
			const jump=button(origin,'jump',box.ariaLabel,()=>{
				if(!currentReview(box)||!jump.checkVisibility(fullyVisible))return;
				box.focus(noScroll);
				box.scrollIntoView({block:'start'});
			});
			jump.setAttribute('aria-controls',box.id);
		}
		if(options.usageAnalytics && !options.blocked){
			const links=tag(fragment,'links',null,'div');
			const open=button(links,'analytics',tr('查看官方消耗分析 ↗'),()=>{
				if(!open.isConnected || !open.checkVisibility() || document.hidden || !request())return;
				analytics=++analyticsSerial;
				deadline=Date.now()+5000;
				notifyRunner();
			});
			const browser=tag(links,'small',tr('浏览器账号可能不同'));
			browser.id='pt-qd-browser';
			open.setAttribute('aria-describedby',browser.id);
		}
		updateTimers(now);
		limits.prepend(fragment);
		drawReview();
		// New days can appear. Restore by action and date.
		const next=pos<0?null:peers()[pos];
		if(focus?.matches('.pt-qd-refresh,.pt-qd-expiry,.pt-qd-tools')){
			// Park focus while disabled.
			if(pending){tools.tabIndex=-1;tools.role='group';tools.ariaLabel=update.textContent;}
			const expiry=focus.matches('.pt-qd-expiry')||resetDetails&&focus.matches('.pt-qd-tools'),
				target=pending?tools:(expiry&&limits.querySelector('.pt-qd-expiry')||update);
			target.focus(noScroll);
		}else if(next){
			if(kept&&next.matches('.pt-qc-slider')&&next.closest('.pt-qd-chart').dataset.scope===chartBefore.dataset.scope)
				next.restorePoint?.(kept);
			next.focus(noScroll);
		}
		if(kept&&!limits.querySelector('.pt-qc-slider')){
			const tab=limits.querySelector('.pt-qc-tab[aria-pressed=true]');
			(tab?.checkVisibility()?tab:limits.querySelector('.pt-qc-select'))?.focus(noScroll);
		}
		panel.scrollTop=savedScroll;
	}
	return {claimAnalytics,request,deliver,snapshot,render,close,tone,summary,alert,reveal};
}
