// Pure, observation-time calculations. A timer may change the countdown and
// freshness, never the balance or the rate derived from the last sample.
function quotaPace(w,at,now=Date.now()){
  const day=86400000,reset=Date.parse(w.resetsAt),seen=Date.parse(at);
  const p=w.remainingPct,span=w.minutes*60000,left=reset-seen;
  if(w.minutes!==10080||!Number.isFinite(p)||p<0||p>100||!Number.isFinite(seen)||
     !Number.isFinite(reset)||seen>now+60000||reset<=now||left<=0||left>span)return null;
  const days=left/day,elapsed=7-days,expected=100*left/span,delta=p-expected;
  const stale=now-seen>1800000,early=elapsed<.25,final=days<1;
  const rate=elapsed>0?(100-p)/elapsed:null;
  const forecast=!stale&&!early&&!final&&p<=98&&p>0&&rate>0?p/rate:null;
  return {expected,delta,days,rate,early,stale,final,forecast,fast:forecast!==null&&forecast<days-1e-8,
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
      reportedPct:w.remainingPct};
  })}));
}
function createQuotaDesk(){
  let serial=0,ticket=0,binding=-1,manual=0,pending=false,online=null,remote=false,problem='',local=null,failed=false;
  let mode='recent',selected='',displayPrefs=false,signature='',revision=0,timeout;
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
    return {groups:merged,separate,conflict,until:online.until};
  }
  const tag=(parent,cls,text,type='span')=>element(parent,type,'pt-qd-'+cls,text);
  const errors={QUOTA_CLI:tr('无法核实官方 CLI 或默认配置目录，已保留本地额度'),QUOTA_EMPTY:tr('默认账号没有返回额度窗口'),
    QUOTA_TIMEOUT:tr('额度查询超时'),QUOTA_BUSY:tr('请稍等几秒再刷新'),QUOTA_PROTOCOL:tr('无法识别额度数据'),
    QUOTA_CANCELLED:tr('查询已取消'),QUOTA_UNAVAILABLE:tr('查询失败，请检查 Codex 登录状态和网络')};
  function close(){
    if(!ticket)return;
    clearTimeout(timeout);
    ticket=manual=0;binding=-1;pending=remote=failed=displayPrefs=false;
    local=null;mode='recent';signature=selected=problem='';
    timers=[];bell=preferences=null;
    limits.replaceChildren();
  }
  function request(){
    if(!visible()||!ticket||binding!==epoch)return null;
    return {ticket,manual:pending?manual:0,local:canScan()&&!remote};
  }
  function deliver(id,r,e){
    if(!request()||e!==epoch||ticket!==id)return false;
    if(r?.kind==='online'&&pending&&r.manual===manual){
      clearTimeout(timeout);
      pending=false;
      if(r.groups?.length){
        const at=latest(r.groups),now=Date.now();
        if(Number.isFinite(at)&&at<=now+60000){
          online={groups:r.groups,at,epoch,until:Math.min(now,at)+600000,showRemote:true};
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
  function refresh(){
    if(pending)return;
    pending=true;problem='';manual++;render();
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
    tag(block,'small',tr('按当前会话和同周期查询结果判断，每类提醒每周期仅在本窗口显示一次。'),'div');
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
  function alert(g,w,label,messages,state){
    if(!prefs.paceAlert||state.pace||(w.liveBlocked??g.blocked)||w.remainingPct<=Number(prefs.lowAt)&&prefs.lowAlert)return;
    const pace=quotaPace(w,w.liveAt||g.at);
    if(!pace?.fast||pace.delta>-5)return;
    messages.push(tr`${label} 按本轮均速，预计提前 ${duration((pace.days-pace.forecast)*86400000)} 耗尽`);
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
  function shortStatus(w,g){
    const at=Date.parse(w.liveAt||g.at);
    const since=Math.max(at-7200000,Date.parse(w.resetsAt)-w.minutes*60000);
    const seen=w.observed||[],history=w.history||[];
    const i=seen.length===history.length?seen.findIndex(t=>Date.parse(t)>=since&&Date.parse(t)<at):-1;
    const start=i>=0?Date.parse(seen[i]):Date.parse(g.at);
    const before=i>=0?Math.max(0,100-history[i]):w.reportedPct;
    if(start>=since&&at>start&&before>=w.remainingPct)
      return tr`近 ${duration(at-start)} 消耗 ${fmtPct(before-w.remainingPct)}`;
    return (w.liveAt||remote?tr('实时查询'):tr('上报时间'))+' '+stamp(w.liveAt||g.at);
  }
  function card(parent,item,{distinguish,selectable,pressed,mixed}){
    const {w,g,at,expired}=item,rem=w.remainingPct;
    const reset=Date.parse(w.resetsAt),seen=Date.parse(at);
    const blocked=w.liveBlocked??g.blocked;
    const pace=blocked?null:quotaPace(w,at);
    const box=selectable?button(parent,'card',null,()=>chooseWindow(item)):tag(parent,'card',null,'article');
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
    const status=blocked?[tr('常规使用受限'),'bad']:!rem?[tr('额度用尽'),'bad']:
      rem<=Number(prefs.lowAt)?[tr('额度偏低'),'bad']:pace?.early?[tr('周期刚开始')]:
      pace?.final?[tr('最后一天')]:pace&&rem===100?[tr('尚未消耗'),'ok']:
      pace?pace.delta<=-5?[tr('消耗偏快'),'warn']:pace.delta>=5?[tr('节奏宽裕'),'ok']:[tr('接近匀速')]:
      rem<=25?[tr('余量较少'),'warn']:selectable&&pressed?[tr('查看中')]:[];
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
    if(pace&&!pace.early&&rem<100){
      const tick=element(m,'i');tick.style.left=pace.expected+'%';
      tick.title=tr`按上报时刻计算的匀速参考剩余 ${num(pace.expected)}%`;
      const d=Number(pace.delta.toFixed(1));
      const lead=tag(numbers,'target',d>0?tr`领先匀速 +${d}%`:d<0?tr`落后匀速 ${d}%`:tr('与参考持平'));
      lead.title=tick.title;
      if(pace.budget!=null&&rem>0)tag(numbers,'budget',tr`剩余日均可用 ${num(pace.budget)}%`);
      if(pace.forecast!=null){
        tag(numbers,'rate',tr`当前日均消耗 ${num(pace.rate)}%`);
        const result=element(note,'strong',null,pace.fast?tr`按此速度，预计仅够用 ${duration(pace.forecast*86400000)}`:tr('按此速度，预计可用到重置'));
        if(pace.fast)result.dataset.fast='true';
      }
      note.title=tr('均以整周额度为基准。领先或落后表示上报时剩余比例与匀速参考的百分点差。日均消耗按已过时间计算，日均可用按剩余时间计算。');
    }else{
      tag(numbers,'recent',blocked?tr('服务端报告常规使用受限'):shortStatus(w,g));
      if(!remote)tag(numbers,'threshold',prefs.lowAlert?tr`低额提醒阈值 ${prefs.lowAt}%`:tr('低额度提醒已关闭'));
    }
    const stale=tag(box,'stale',tr('仅供参考，请获取新上报'));
    let wasOld;
    timers.push(now=>{
      const old=!Number.isFinite(seen)||now-seen>1800000||seen>now+60000;
      if(wasOld===old)return;
      wasOld=old;
      const [text,tint]=old&&!blocked?[tr('较早快照')]:status;
      badge.hidden=!text;badge.textContent=text||'';badge.dataset.tone=tint||'muted';
      note.hidden=old;stale.hidden=!old;
      const tick=m.querySelector('i');
      if(tick)tick.hidden=old;
    });
  }
  function chooseWindow(item){
    if(item.key===selected)return;
    selected=item.key;mode='recent';render();
  }
  function render(state=snapshot()){
    if(!visible())return;
    if(binding!==epoch){close();binding=epoch;ticket=++serial;}
    remote=!!state.separate;
    const data=remote?online.groups:state.groups;
    const now=Date.now(),valid=w=>validQuotaCycle(w,now);
    const sig=JSON.stringify([ticket,manual,pending,remote,state.conflict,problem,failed,revision,selected,mode,
      prefs.lowAt,prefs.lowAlert,prefs.paceAlert,prefs.resetAlert,canScan(),prefs.localStats,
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
          online.showRemote=on;selected='';mode='recent';render();
        });
        b.setAttribute('aria-pressed',String(remote===on));
      }
      tag(row,'small',tr('CLI 默认账号与当前会话的额度周期或套餐不一致，已分开展示。'));
    }
    if(problem||failed&&!remote){
      tag(fragment,'problem',problem?tr`${problem}，已保留之前的数据。`:tr('本机历史读取失败，已保留现有上报。'),'div').setAttribute('role','status');
    }
    if(!entries.length){
      const empty=tag(fragment,'empty',null,'div');
      element(empty,'strong',null,tr('暂未收到额度窗口数据'));
      element(empty,'span',null,tr('可刷新默认账号额度，或等待当前会话下一次上报。'));
    }
    const item=entries.find(x=>x.key===selected)||entries[0];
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
      if(list.length>1)grid.dataset.pair='true';
      for(const e of list)card(grid,e,{distinguish:list.some(x=>x!==e&&x.w.minutes===e.w.minutes),
        selectable:!remote&&!dropdown,pressed:e===item,mixed});
    }
    if(remote&&!state.conflict){
      tag(fragment,'small',tr('当前会话还没有有效的额度上报，收到上报后将显示趋势。'),'div');
    }
    if(item&&!remote){
      const eligible=canScan()&&!!item.g.id&&valid(item.w)&&(!local||item.aggregated);
      const summary=!eligible?tr('当前会话记录'):failed?tr('本机记录不完整'):!local?tr('正在汇总本机同周期记录…'):
        tr('本机同周期汇总');
      const status=tag(fragment,'scope',summary+(eligible?' ⓘ':''));
      if(eligible){
        status.tabIndex=0;
        const tip=tag(status,'info',tr('仅按限制类型、套餐、周期和重置时刻匹配。共享电脑上可能包含不同账号，可在设置 → 功能关闭本机历史。'));
        tip.id='pt-qd-summary-help';
        tip.setAttribute('role','tooltip');
        status.setAttribute('aria-describedby',tip.id);
      }
      const chart=tag(fragment,'chart',null,'div');
      chart.id='pt-qd-trend';
      chart.dataset.scope=JSON.stringify([item.key,mode]);
      chart.style.setProperty('--pt-qc-ink',tone(item.w.remainingPct));
      const history=item.w.history;
      chart.dataset.samples=String(item.points.length>1?item.points.length:history?.length||item.points.length);
      renderQuotaChart(chart,{...item.w,windowTitle:title(item.w),status,points:item.points,previous:item.previous,expired:item.expired,
        limited:eligible&&(!!local?.limited||failed),loading:eligible&&!local&&!failed,mode,onMode:next=>{mode=next;render();}});
      if(chartBefore?.dataset.scope===chart.dataset.scope){
        for(const b of chart.querySelectorAll('button.pt-qc-interval'))
          if(expanded.has(b.dataset.period))b.click();
      }
      if(prefs.localStats){
        const cycles=entries.filter(e=>e.w.minutes===10080&&valid(e.w)).map(e=>Date.parse(e.w.resetsAt));
        const unique=sameQuotaCycle(cycles);
        const foot=tag(fragment,'foot',null,'div');
        tag(foot,'small',unique?(policy.history?tr('本周期本机 Token 用量对照'):tr('本周期当前会话 Token 用量对照')):
          cycles.length?tr('存在多个周额度周期，无法确定用量范围。'):tr('暂无有效周额度周期。'));
        if(unique)button(foot,'link',tr('查看本轮用量 ›'),()=>center.cycle());
      }
    }
    updateTimers(now);
    limits.append(fragment);
    const next=pos>=0?all()[pos]:null;
    if(next?.tagName===focus?.tagName&&next&&next.className===focus.className){
      if(kept&&next.matches('.pt-qc-slider'))next.restorePoint?.(kept);
      next.focus({preventScroll:true});
    }
    panel.scrollTop=savedScroll;
  }
  return {request,deliver,snapshot,render,close,tone,alert,dismiss};
}
