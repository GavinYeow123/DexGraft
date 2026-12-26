// Only paired reports from this session (plus its aligned manual check)
// support a prediction. Cross-session data belongs to the chart alone.
function quotaChange(w,at){
  const end=Date.parse(w.resetsAt),seen=Date.parse(at),span=w.minutes*60000;
  if(!Number.isSafeInteger(span)||span<=0||!(seen>=end-span&&seen<end))return null;
  const horizon=span>86400000?86400000:Math.min(span,3600000);
  const times=w.observed||[],usage=w.history||[];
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
// A timer may change freshness, never the balance or observed rate.
function quotaPace(w,at,now=Date.now(),change=quotaChange(w,at)){
  const day=86400000,reset=Date.parse(w.resetsAt),seen=Date.parse(at);
  const p=w.remainingPct,span=w.minutes*60000,left=reset-seen;
  if(w.minutes!==10080||!Number.isFinite(p)||p<0||p>100||!Number.isFinite(seen)||
     !Number.isFinite(reset)||seen>now+60000||reset<=now||left<=0||left>span)return null;
  const days=left/day,elapsed=7-days,expected=100*left/span,delta=p-expected;
  const stale=now-seen>1800000,early=elapsed<.25,final=days<1;
  const rate=!w.historyLimited&&change&&!change.gap&&!change.rebound&&change.ms>=3600000&&change.delta>=2?
    change.delta*day/change.ms:null;
  const projection=!stale&&!early&&!final&&p>0&&rate?p/rate:null;
  const fast=delta<=-5&&projection!==null&&projection<days;
  const forecast=fast||projection>=days&&delta>-5?projection:null;
  return {expected,delta,days,rate,early,stale,final,forecast,fast,
    budget:final||early||stale?null:p/days};
}
// Match overviewRange: one second of reporting drift is still one cycle.
function sameQuotaCycle(resets) {
  return resets.length>0 && Math.max(...resets)-Math.min(...resets)<=1000;
}

// CLI reset timestamps may be rounded independently of session reports. This
// tolerance applies only to a live observation, never to local history keys.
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
  // Prefer a stable slot, and allow a renamed slot only for a unique period.
  const window=choices.find(v=>v.name===w.name)||
    (choices.length===1&&g.windows.filter(same).length===1?choices[0]:null);
  if(window)return {group,window};
}
function matchesLocalCycle(online,local,now=Date.now()){
  return local.some(g=>g.windows.some(w=>quotaMatch(online,g,w,now)));
}
function mergeQuotaGroups(online,local,now){
  // Retain the original reset, slot, history and per-window sample time.
  // A matching week must not replace a different five-hour period.
  return local.map(g=>({...g,windows:g.windows.map(w=>{
    const hit=quotaMatch(online,g,w,now);
    if(!hit||!(Date.parse(hit.group.at)>Date.parse(g.at)))return w;
    const {usedPct,remainingPct}=hit.window;
    return {...w,usedPct,remainingPct,liveAt:hit.group.at,liveBlocked:!!hit.group.blocked,
      reportedAt:g.at,reportedPct:w.remainingPct};
  })}));
}
function createQuotaDesk(){
  let analytics=0,analyticsSerial=0,deadline=0,resetDetails=false;
  let serial=0,ticket=0,binding=-1,manual=0,pending=false,online=null,remote=false,problem='',local=null,failed=false;
  let mode='cycle',selected='',chartKey='',displayPrefs=false,signature='',revision=0,timeout;
  let timers=[],bell,preferences;
  const num=v=>Number(v.toFixed(1)).toString();
  const fmtPct=p=>p>0&&p<.01?'<0.01%':Number(p.toFixed(2))+'%';
  const key=(g,w)=>[g.id,g.plan,w.name,w.minutes,w.resetsAt].join('|');
  const title=w=>w.minutes===10080?tr('周额度'):w.minutes?tr`${period(w.minutes)}额度`:tr('周期未知');
  const tone=p=>p<=Number(prefs.lowAt)?'var(--error)':p<=25?'var(--alert)':'var(--blue)';
  const visible=()=>active()&&prefs.quota&&kind==='composer'&&center?.opened()&&!panel.hidden&&!editing&&view==='quota';
  const source=()=>value?.windows||[];
  const canScan=()=>policy.history&&prefs.quotaHistory&&prefs.localStats;
  const latest=groups=>Math.max(...groups.map(g=>Date.parse(g.at)).filter(Number.isFinite));
  function snapshot(){
    const groups=source(),now=Date.now();
    if(online&&(online.epoch!==epoch||!prefs.quota||!active()||now>=online.until||latest(groups)>online.at))online=null;
    if(!online)return {groups};
    const match=matchesLocalCycle(online.groups,groups,now);
    // After an aligned check, expiry must not change the chosen account.
    if(match)online.showRemote=false;
    const conflict=!match&&groups.some(g=>g.windows.some(w=>validQuotaCycle(w,now)));
    // Preserve an explicit session selection when its last window expires.
    const separate=!match&&(!groups.length||online.showRemote);
    const merged=match?mergeQuotaGroups(online.groups,groups,now):groups;
    const credits=online.credits;
    const expires=Date.parse(credits?.expiresAt);
    // A match by plan alone cannot identify an account. Require a fresh
    // default-profile observation for every current window in the group.
    const supported=match && groups.length===1 && groups[0].windows.every(w=>quotaMatch(online.groups,groups[0],w,now));
    const show=credits && (supported || separate) && !(expires<=now) &&
      online.groups.some(g=>g.windows.some(w=>validQuotaCycle(w,now)));
    return {groups:merged,separate,conflict,until:show && expires?Math.min(expires,online.until):online.until,
      credits:show&&!separate?credits:null,remoteCredits:show&&separate?credits:null};
  }
  const tag=(parent,cls,text,type='span')=>element(parent,type,'pt-qd-'+cls,text);
  const errors={QUOTA_CLI:tr('无法核实官方 CLI 或默认配置目录'),QUOTA_EMPTY:tr('默认账号没有返回额度窗口'),
    QUOTA_TIMEOUT:tr('额度查询超时'),QUOTA_BUSY:tr('请稍等几秒再刷新'),QUOTA_PROTOCOL:tr('无法识别额度数据'),
    QUOTA_CANCELLED:tr('查询已取消'),QUOTA_UNAVAILABLE:tr('查询失败，请检查 Codex 登录状态和网络')};
  function close(){
    if(!ticket)return;
    clearTimeout(timeout);
    analytics=0;resetDetails=false;
    ticket=manual=0;binding=-1;pending=remote=failed=displayPrefs=false;
    local=null;mode='cycle';signature=selected=problem=chartKey='';
    timers=[];bell=preferences=null;
    limits.replaceChildren();
  }
  function request(){
    if(!visible()||!ticket||binding!==epoch)return null;
    return {ticket,manual:pending?manual:0,local:canScan()&&!remote,
      ...(pending&&resetDetails?{resetDetails:true}:{}),analytics:Date.now()<deadline?analytics:0};
  }
  function claimAnalytics(t,n){
    if(!options.usageAnalytics || !n || n!==analytics || ticket!==t || !request() || Date.now()>=deadline)return false;
    analytics=0;
    return true;
  }
  function deliver(id,r,e){
    if(!request()||e!==epoch||ticket!==id)return false;
    if(r?.kind==='online'&&pending&&r.manual===manual){
      clearTimeout(timeout);
      pending=false;
      if(r.groups?.length){
        const at=latest(r.groups),now=Date.now();
        if(Number.isFinite(at)&&at<=now+60000){
          const credits=r.resetCredits && {availableCount:r.resetCredits.availableCount,
            expiresAt:resetDetails?r.resetCredits.expiresAt:undefined};
          online={groups:r.groups,at,epoch,credits,until:Math.min(now,at)+600000,showRemote:true};
          problem='';
        }else problem=errors.QUOTA_PROTOCOL;
      }else problem=errors[r.error]||errors.QUOTA_UNAVAILABLE;
      drawQuotas();
    }else if(r?.kind==='local'&&canScan()&&!remote){
      // The reader repeats the bounded scan every minute, often unchanged.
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
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    const line=document.createElementNS(ns,'path');
    line.setAttribute('d',path);svg.append(line);b.prepend(svg);
  }
  function refresh(details=false){
    if(pending)return;
    resetDetails=details===true;
    pending=true;problem='';manual++;render();notifyRunner();
    // A lost bridge reply must release the button without repeating the query.
    const sequence=manual,open=ticket;
    timeout=setTimeout(()=>{
      if(!pending||manual!==sequence||ticket!==open||!visible())return;
      pending=false;problem=errors.QUOTA_TIMEOUT;render();
    },24000);
  }
  const canEdit=(e,node)=>e.isTrusted&&displayPrefs&&visible()&&!options.blocked&&
    !node.disabled&&preferences?.contains(node)&&node.checkVisibility();
  function optionRow(parent,k,name){
    const label=tag(parent,'option',null,'label');
    const control=element(label,'input');
    control.type='checkbox';control.checked=!!prefs[k];control.disabled=!!options.blocked;
    control.setAttribute('role','switch');control.dataset.field=k;
    element(label,'span',null,name);
    control.onchange=e=>{
      if(!canEdit(e,control)){control.checked=!!prefs[k];return;}
      prefs[k]=control.checked;changed();
    };
    return label;
  }
  function reminders(parent){
    const block=tag(parent,'preferences',null,'div');
    // Cancel synthetic label activation before it produces a trusted change.
    block.addEventListener('click',e=>{if(!e.isTrusted)e.preventDefault();},true);
    const low=tag(block,'low',null,'div');
    optionRow(low,'lowAlert',tr('低额度提醒'));
    const select=element(low,'select');
    select.setAttribute('aria-label',tr('低额度提醒阈值'));
    for(const v of options.choices.lowAt)element(select,'option',null,tr`剩余 ≤ ${v}%`).value=v;
    select.value=prefs.lowAt;select.disabled=!!options.blocked;
    select.onchange=e=>{
      if(!canEdit(e,select)||!options.choices.lowAt.includes(select.value)){select.value=prefs.lowAt;return;}
      prefs.lowAt=select.value;changed();
    };
    optionRow(block,'resetAlert',tr('到达重置时间'));
    optionRow(block,'paceAlert',tr('周额度预计提前耗尽'));
    tag(block,'small',tr('依据当前会话和同周期查询，本窗口每类每周期一次。'),'div');
    block.id='pt-qd-alerts';
    block.setAttribute('role','group');
    block.setAttribute('aria-label',tr('提醒'));
    block.hidden=!displayPrefs;
    return block;
  }
  function toggleReminders(open){
    displayPrefs=open;
    preferences.hidden=!open;
    bell.setAttribute('aria-expanded',String(open));
  }
  function dismiss(e){
    if(!displayPrefs||!e.isTrusted)return false;
    if(e.type==='pointerdown'){
      const path=e.composedPath();
      if(path.includes(bell)||path.includes(preferences))return false;
    }
    toggleReminders(false);
    if(e.key==='Escape')bell.focus({preventScroll:true});
    return true;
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
  // Device history can add chart samples, never replace a card or trigger an alert.
  function observation(g,w){
    const reset=Date.parse(w.resetsAt),start=reset-w.minutes*60000;
    const series=!remote&&canScan()&&local?.series?.find(s=>key(s,s)===key(g,w));
    const byTime=new Map();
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
    const at=w.liveAt||g.at,seen=Date.parse(at),now=Date.now(),rem=w.remainingPct;
    const stale=!Number.isFinite(seen)||now-seen>1800000||seen>now+60000;
    const blocked=!!(w.liveBlocked??g.blocked),expired=Date.parse(w.resetsAt)<=now;
    const valid=!blocked&&!expired&&!stale;
    const change=valid?quotaChange(w,at):null;
    const pace=valid&&!conflict?quotaPace(w,at,now,change):null;
    const [status='',tint='muted']=expired?[tr('已过期')]:blocked?[tr('常规使用受限'),'bad']:
      !rem?[tr('额度用尽'),'bad']:stale?[tr('快照较早')]:
      rem<=Number(prefs.lowAt)?[tr('额度偏低'),'bad']:pace?.early?[tr('周期刚开始')]:
      pace?.final?[tr('最后一天')]:pace?pace.delta<=-5?[tr('消耗偏快'),'warn']:
      pace.delta>=5?[tr('节奏宽裕'),'ok']:[tr('接近匀速参考')]:rem<=25?[tr('余量较少'),'warn']:[];
    let recent='';
    if(change){
      const amount=Math.abs(change.delta);
      const message=change.rebound?change.delta<0?tr`回升 ${amount} 个百分点`:tr('读数有波动'):
        change.delta?tr`减少 ${amount} 个百分点`:tr('读数未变');
      recent=tr`近 ${quotaCoverage(change.ms)}${message}`+(change.gap?tr(' · 有缺测'):'');
    }
    return {recent,status,tint,pace,stale,blocked,expired};
  }
  function card(parent,item,{distinguish,selectable,pressed,mixed,conflict}){
    const {w,g,at,expired}=item,rem=w.remainingPct;
    const reset=Date.parse(w.resetsAt),seen=Date.parse(at);
    const {blocked,pace,recent,status,tint}=summary(g,w,conflict);
    const box=selectable?button(parent,'card',null,()=>{if(!pressed)chooseWindow(item);}):tag(parent,'card',null,'article');
    if(selectable){
      box.setAttribute('aria-pressed',String(pressed));
      box.setAttribute('aria-controls','pt-qd-trend');
    }
    const head=tag(box,'label');
    const label=title(w)+(w.minutes===10080?tr(' · 7 天'):'')+(distinguish?' · '+w.name:'');
    element(head,'strong',null,label);
    if(mixed&&!expired){
      const source=tag(head,'small');
      timedText(source,now=>(w.liveAt?tr('实时查询'):tr('当前会话'))+' · '+age(at,now));
    }
    const badge=tag(head,'badge');
    if(expired){
      badge.textContent=tr('已过期');
      tag(box,'wait',tr('已到重置时间，等待新上报'));
      tag(box,'small',tr`上次剩余 ${fmtPct(rem)}`+' · '+stamp(at));
      tag(box,'meta',tr('原重置时间')+' '+stamp(w.resetsAt));
      return;
    }
    const numRow=tag(box,'number');
    element(numRow,'span',null,tr('剩余 '));
    element(numRow,'strong',null,fmtPct(rem));
    tag(numRow,'used',tr`已用 ${fmtPct(w.usedPct)}`);
    const m=tag(box,'meter');
    m.setAttribute('role','meter');m.setAttribute('aria-label',tr`${title(w)}剩余`);
    m.setAttribute('aria-valuemin','0');m.setAttribute('aria-valuemax','100');m.setAttribute('aria-valuenow',String(rem));
    const bar=element(m,'div');bar.style.width=rem+'%';bar.style.background=tone(rem);
    const meta=tag(box,'meta');
    if(Number.isFinite(reset)){
      timedText(tag(meta,'countdown'),now=>tr('距重置')+' '+duration(reset-now));
      tag(meta,'reset',tr('重置时间')+' '+stamp(w.resetsAt));
    }else tag(meta,'reset',tr('重置时间未知'));
    const note=tag(box,'forecast');
    const numbers=tag(note,'legend');
    if(recent)tag(numbers,'recent',recent);
    if(pace&&!pace.early&&rem>0){
      const tick=element(m,'i');tick.style.left=pace.expected+'%';
      tick.title=tr`按上报时刻计算的匀速参考剩余 ${num(pace.expected)}%`;
      if(pace.budget!=null && !pace.rate)tag(numbers,'reason',
        item.points.length===1?tr('样本不足 · 仅 1 次观测'):tr('可比样本不足'));
      if(pace.forecast!=null){
        const result=element(numbers,'strong',null,pace.fast?tr`预计仅够用 ${duration(pace.forecast*86400000)}`:tr('预计可用到重置'));
        if(pace.fast)result.dataset.fast='true';
      }
      if(pace.budget!=null){
        const budget=tag(note,'legend');
        tag(budget,'budget',pace.fast?tr`建议日均 ≤ ${num(pace.budget)} 个百分点`:tr`日均可用约 ${num(pace.budget)} 个百分点`);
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
  function chooseWindow(item){
    if(item.key===selected)return;
    selected=item.key;mode='cycle';render();
  }
  function render(state=snapshot()){
    if(!visible())return;
    if(binding!==epoch){close();binding=epoch;ticket=++serial;}
    remote=!!state.separate;
    const data=remote?online.groups:state.groups;
    const now=Date.now(),valid=w=>validQuotaCycle(w,now);
    const sig=JSON.stringify([state.credits,state.remoteCredits,ticket,manual,pending,remote,state.conflict,problem,failed,revision,selected,mode,
      prefs.lowAt,prefs.lowAlert,prefs.paceAlert,prefs.resetAlert,canScan(),prefs.localStats,policy.history,
      data,data.flatMap(g=>g.windows.map(w=>Date.parse(w.resetsAt)<=now))]);
    if(sig===signature&&limits.childElementCount)return updateTimers(now);
    signature=sig;
    timers=[];
    const savedScroll=panel.scrollTop,focus=root.activeElement;
    const all=()=>[...limits.querySelectorAll('button,input,select,[tabindex]')];
    const pos=focus&&limits.contains(focus)?all().indexOf(focus):-1;
    const chartBefore=limits.querySelector('.pt-qd-chart');
    const expanded=new Set([...limits.querySelectorAll('.pt-qc-interval[aria-expanded=true]')].map(b=>b.dataset.period));
    const kept=focus?.matches('.pt-qc-slider')?focus.dataset.sample:null;
    limits.replaceChildren();
    const fragment=document.createDocumentFragment();
    const top=tag(fragment,'top',null,'div');
    const origin=tag(top,'source',null,'div');
    const tools=tag(top,'tools',null,'div');
    const entries=data.flatMap(g=>g.windows.map(w=>observation(g,w))).sort((a,b)=>Number(a.expired)-Number(b.expired)||
      (a.w.minutes||Infinity)-(b.w.minutes||Infinity));
    const groups=[...new Set(entries.map(x=>x.g))];
    const desc=g=>[(g.id==='codex'?'Codex':g.id)||tr('账号额度'),g.plan?.toUpperCase()].filter(Boolean).join(' · ');
    element(origin,'strong',null,groups.length===1?desc(groups[0]):tr('账号额度'));
    const live=entries.some(x=>x.w.liveAt);
    const mixed=live&&entries.some(x=>!x.w.liveAt&&!x.expired);
    const asOf=entries.map(x=>x.at).filter(Boolean).sort().at(-1);
    if(asOf){
      const label=remote?tr('CLI 默认账号'):live?tr('实时查询'):tr('当前会话');
      const updated=tag(origin,'updated');
      if(live||remote)updated.dataset.live='true';
      updated.title=label+' · '+stamp(asOf);
      timedText(updated,now=>label+' · '+age(asOf,now));
    }
    const cli=tag(tools,'cli',tr('刷新会联网，CLI 默认账号可能与会话不同'));
    cli.id='pt-qd-cli';
    bell=button(tools,'bell',tr('提醒'),()=>toggleReminders(!displayPrefs));
    bell.setAttribute('aria-expanded',String(displayPrefs));
    bell.setAttribute('aria-controls','pt-qd-alerts');
    if(prefs.lowAlert||prefs.resetAlert||prefs.paceAlert){
      bell.dataset.on='true';
      bell.setAttribute('aria-label',tr('提醒已开'));
    }
    symbol(bell,'M5 16l1-3V9a6 6 0 0 1 12 0v4l2 3H5M10 20a3 3 0 0 0 4 0');
    preferences=reminders(tools);
    const update=button(tools,'refresh',pending?tr('正在查询…'):tr('刷新额度'),refresh);
    update.title=tr('用本机官方 Codex 查询默认账号，不会发送会话内容');
    update.setAttribute('aria-describedby',cli.id);
    update.disabled=pending;
    update.setAttribute('aria-busy',String(pending));
    symbol(update,'M19 11a7.4 7.4 0 1 0-1.5 6.1M19 5v6h-6');
    if(state.conflict){
      const row=tag(fragment,'conflict',null,'div');
      const tabs=tag(row,'switch',null,'div');
      navigateButtons(tabs,tr('额度来源'));
      for(const [on,name] of [[false,tr('当前会话')],[true,tr('CLI 默认账号')]]){
        const b=button(tabs,'source-tab',name,()=>{
          if(!online||remote===on)return;
          online.showRemote=on;selected='';mode='cycle';render();
        });
        b.setAttribute('aria-pressed',String(remote===on));
      }
      tag(row,'small',tr('CLI 与会话周期或套餐不同，分开展示'));
    }
    const credits=remote?state.remoteCredits:state.credits;
    if(credits){
      const row=tag(fragment,'meta',null,'div');
      const count=credits.availableCount,expiry=credits.expiresAt;
      element(row,'strong',null,tr`可用重置 ${fmt(count)} 次`);
      if(expiry)tag(row,'small',count>1?tr`最近到期 ${stamp(expiry)}`:tr`有效期至 ${stamp(expiry)}`);
      else button(row,'expiry',tr('查询有效期'),()=>refresh(true)).disabled=pending;
    }
    if(problem||failed&&!remote){
      tag(fragment,'problem',problem?tr`${problem}，已保留之前的数据。`:tr('本机历史读取失败，已保留现有上报。'),'div').setAttribute('role','status');
    }
    if(!entries.length){
      const empty=tag(fragment,'empty',null,'div');
      element(empty,'strong',null,tr('暂未收到额度窗口数据'));
      element(empty,'span',null,tr('可手动刷新或等待会话上报'));
    }
    const item=entries.find(x=>x.key===selected)||entries.find(x=>!x.expired&&x.w.minutes===10080)||entries[0];
    const scope=JSON.stringify([remote,item?.key,item?.expired]);
    if(scope!==chartKey){chartKey=scope;mode='cycle';}
    const dropdown=!remote&&entries.length>4;
    if(dropdown){
      const choose=tag(fragment,'choose',null,'select');
      choose.setAttribute('aria-label',tr('查看哪个额度窗口'));
      for(const [i,e] of entries.entries()){
        const name=(groups.length>1?desc(e.g)+' · ':'')+title(e.w)+
          (entries.some(x=>x!==e&&x.g===e.g&&x.w.minutes===e.w.minutes)?' · '+e.w.name:'');
        const o=element(choose,'option',null,name);o.value=String(i);o.selected=e===item;
      }
      choose.onchange=e=>{if(e.isTrusted&&visible()&&entries[choose.selectedIndex])chooseWindow(entries[choose.selectedIndex]);};
    }
    for(const g of dropdown?[item.g]:groups){
      const list=dropdown?[item]:entries.filter(x=>x.g===g);
      if(groups.length>1&&!dropdown)tag(fragment,'group',desc(g),'strong');
      const grid=tag(fragment,'grid',null,'div');
      if(list.length>1){
        grid.dataset.pair='true';
        if(!remote)navigateButtons(grid,tr('查看哪个额度窗口'));
      }
      for(const e of list)card(grid,e,{distinguish:list.some(x=>x!==e&&x.w.minutes===e.w.minutes),
        selectable:!remote&&!dropdown,pressed:e===item,mixed,conflict:state.conflict});
    }
    if(remote&&!state.conflict){
      tag(fragment,'small',tr('等待会话上报后显示趋势'),'div');
    }
    if(item&&!remote){
      const eligible=canScan()&&!!item.g.id&&valid(item.w)&&(!local||item.aggregated);
      const summary=!eligible?tr('当前会话记录'):failed?tr('本机记录不完整'):!local?tr('正在汇总本机同周期记录…'):tr('本机记录');
      const status=tag(fragment,'scope',summary+(eligible?tr(' · 可能含多账号'):''));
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
      const sameScope=chartBefore?.dataset.scope===chart.dataset.scope;
      const openHelp=sameScope?[...chartBefore.querySelectorAll('.pt-info[aria-expanded=true]')].map(b=>b.dataset.helpKey):[];
      const historyAccess=policy.history;
      const onDay=prefs.localStats&&options.overviewRanges===true&&center?.openDay?date=>{
        if(request()&&!remote&&mode==='daily'&&limits.contains(chart)&&historyAccess===policy.history&&prefs.localStats)
          center.openDay(date);
      }:null;
      renderQuotaChart(chart,{...item.w,windowTitle:title(item.w),status,help,openHelp,onDay,expanded:sameScope?expanded:null,
        points:item.points,previous:item.previous,expired:item.expired,
        limited:item.w.historyLimited||eligible&&(!!local?.limited||failed),loading:eligible&&!local&&!failed,mode,onMode:next=>{mode=next;render();}});
      if(prefs.localStats){
        const cycles=entries.filter(e=>e.w.minutes===10080&&valid(e.w)).map(e=>Date.parse(e.w.resetsAt));
        const unique=sameQuotaCycle(cycles);
        const foot=tag(fragment,'foot',null,'div');
        if(unique){
          // Overview uses the latest common start, even when the chart shows a shorter limit.
          const reset=Math.max(...cycles);
          const link=button(foot,'link',policy.history?tr('查看周额度周期用量 · 本机 ›'):tr('查看周额度周期用量 · 当前会话 ›'),()=>center.cycle());
          const range=tag(foot,'cycle',tr`周额度周期 ${stamp(reset-10080*60000)} – ${stamp(reset)}`);
          range.id='pt-qd-cycle';
          link.setAttribute('aria-describedby',range.id);
        }
        else tag(foot,'small',cycles.length?tr('存在多个周额度周期，无法确定用量范围。'):tr('暂无有效周额度周期。'));
      }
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
    limits.append(fragment);
    // A refresh can fill in an earlier day. Keep focus on the same action and date.
    const next=pos<0?null:focus.matches('.pt-qc-day')?
      all().find(b=>b.dataset.day===focus.dataset.day):all()[pos];
    if(next?.tagName===focus?.tagName&&next&&next.className===focus.className){
      if(kept&&next.matches('.pt-qc-slider'))next.restorePoint?.(kept);
      next.focus({preventScroll:true});
    }
    panel.scrollTop=savedScroll;
  }
  return {claimAnalytics,request,deliver,snapshot,render,close,tone,summary,alert,dismiss};
}
