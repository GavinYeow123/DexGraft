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
function createQuotaDesk(){
  let serial=0,ticket=0,binding=-1,manual=0,pending=false,online=null,remote=false,problem='',local=null,failed=false;
  let mode='recent',selected='',displayPrefs=false,signature='',revision=0,timeout;
  const num=v=>Number(v.toFixed(1)).toString();
  const fmtPct=p=>p>0&&p<.01?'<0.01%':Number(p.toFixed(2))+'%';
  const key=(g,w)=>[g.id,g.plan,w.name,w.minutes,w.resetsAt].join('|');
  const title=w=>w.minutes===10080?tr('周额度'):w.minutes?tr`${period(w.minutes)}额度`:tr('周期未知');
  const tone=p=>p<=Number(prefs.lowAt)?'#df6556':p<=Math.max(25,Number(prefs.lowAt))?'#c78a23':'#189985';
  const visible=()=>active()&&prefs.quota&&kind==='composer'&&center?.opened()&&!panel.hidden&&!editing&&view==='quota';
  const source=()=>value?.windows||[];
  const canScan=()=>policy.history&&prefs.quotaHistory&&prefs.localStats;
  const validCycle=w=>w.minutes>0 && Date.parse(w.resetsAt)>Date.now() && Date.parse(w.resetsAt)-Date.now()<=w.minutes*60000;
  const tag=(parent,cls,text,type='span')=>element(parent,type,'pt-qd-'+cls,text);
  const errors={QUOTA_CLI:tr('无法核实官方 CLI 或默认配置目录，已保留本地额度'),QUOTA_EMPTY:tr('默认账号没有返回额度窗口'),
    QUOTA_TIMEOUT:tr('额度查询超时'),QUOTA_BUSY:tr('请稍等几秒再刷新'),QUOTA_PROTOCOL:tr('无法识别额度数据'),
    QUOTA_CANCELLED:tr('查询已取消'),QUOTA_UNAVAILABLE:tr('查询失败，请检查 Codex 登录状态和网络')};
  function close(){
    if(!ticket)return;
    clearTimeout(timeout);
    ticket=manual=0;binding=-1;pending=remote=failed=displayPrefs=false;
    online=local=null;mode='recent';signature=selected=problem='';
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
        online=r.groups;remote=true;problem=selected='';mode='recent';
      }else problem=errors[r.error]||errors.QUOTA_UNAVAILABLE;
    } else if(r?.kind==='local'&&canScan()&&!remote){
      if(!r.error&&r.data) local=r.data;
      failed=!!r.error;
    } else return false;
    revision++;
    render();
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
  function optionRow(parent,k,name){
    const label=tag(parent,'option',null,'label');
    const control=element(label,'input');
    control.type='checkbox';control.checked=!!prefs[k];control.disabled=!!options.blocked;
    control.setAttribute('role','switch');control.dataset.field=k;
    element(label,'span',null,name);
    control.onchange=e=>{
      if(!e.isTrusted||options.blocked||!visible()){control.checked=!!prefs[k];return;}
      prefs[k]=control.checked;changed();
    };
    return label;
  }
  function reminders(parent){
    const block=tag(parent,'preferences',null,'div');
    const low=tag(block,'low',null,'div');
    optionRow(low,'lowAlert',tr('低额度提醒'));
    const select=element(low,'select');
    select.setAttribute('aria-label',tr('低额度提醒阈值'));
    for(const v of options.choices.lowAt)element(select,'option',null,tr`剩余 ≤ ${v}%`).value=v;
    select.value=prefs.lowAt;select.disabled=!!options.blocked;
    select.onchange=e=>{
      if(!e.isTrusted||options.blocked||!options.choices.lowAt.includes(select.value)||!visible())return;
      prefs.lowAt=select.value;changed();
    };
    optionRow(block,'resetAlert',tr('到达重置时间'));
    optionRow(block,'paceAlert',tr('周额度预计提前耗尽'));
    tag(block,'small',tr('按本会话上报判断，同一周期每类提醒一次，仅在当前窗口显示。'),'div');
  }
  function alert(g,w,label,messages,state){
    if(!prefs.paceAlert||state.pace||g.blocked||w.remainingPct<=Number(prefs.lowAt)&&prefs.lowAlert)return;
    const pace=quotaPace(w,g.at);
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
  // Only a same-slot, same-plan and same-reset local series is comparable.
  // A separate, explicitly requested default account is never joined to logs.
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
    add(g.at,w.remainingPct);
    const points=[...byTime.entries()].sort((a,b)=>a[0]-b[0]).map(pair=>pair[1]);
    // Cross-session observations cannot prove account identity. Keep them
    // confined to the chart. The card, icon and alerts share a single source.
    return {g,w,points,previous:series?.previous||[],at:g.at,expired:reset<=Date.now(),key:key(g,w)};
  }
  function stat(parent,label,value){
    const block=tag(parent,'stat',null,'div');
    element(block,'span',null,label);element(block,'strong',null,value);
  }
  function card(parent,item,distinguish){
    const {w,g,at,expired}=item,rem=w.remainingPct;
    const reset=Date.parse(w.resetsAt),seen=Date.parse(at);
    const pace=g.blocked?null:quotaPace(w,at);
    const old=!Number.isFinite(seen)||Date.now()-seen>1800000||seen>Date.now()+60000;
    const box=tag(parent,'card',null,'article');
    const left=tag(box,'main',null,'div'),head=tag(left,'label',null,'div');
    const label=title(w)+(w.minutes===10080?tr(' · 7 天'):'')+(distinguish?' · '+w.name:'');
    element(head,'strong',null,label);
    const badge=(text,tone)=>{tag(head,'badge',text).dataset.tone=tone;};
    if(expired){
      badge(tr('已过期'),'muted');
      tag(left,'wait',tr('已到重置时间，等待新上报'),'div');
      tag(left,'small',tr`上次剩余 ${fmtPct(rem)}`+' · '+stamp(at));
      const meta=tag(box,'meta',null,'div');stat(meta,tr('原重置时间'),stamp(w.resetsAt));
      return;
    }
    if(g.blocked)badge(tr('常规使用受限'),'bad');
    else if(old)badge(tr('较早快照'),'muted');
    else if(!rem)badge(tr('额度用尽'),'bad');
    else if(rem<=Number(prefs.lowAt))badge(tr('额度偏低'),'bad');
    else if(pace?.early)badge(tr('周期刚开始'),'muted');
    else if(pace?.final)badge(tr('最后一天'),'muted');
    else if(pace&&rem===100)badge(tr('尚未消耗'),'ok');
    else if(pace)badge(pace.delta<=-5?tr('消耗偏快'):pace.delta>=5?tr('节奏宽裕'):tr('接近匀速'),
      pace.delta<=-5?'warn':pace.delta>=5?'ok':'muted');
    else if(rem<=25)badge(tr('余量较少'),'warn');
    const numRow=tag(left,'number',null,'div');
    element(numRow,'span',null,tr('剩余 '));
    element(numRow,'strong',null,fmtPct(rem));
    tag(numRow,'used',tr`已用 ${fmtPct(w.usedPct)}`);
    const m=tag(left,'meter',null,'div');
    m.setAttribute('role','meter');m.setAttribute('aria-label',tr`${title(w)}剩余`);
    m.setAttribute('aria-valuemin','0');m.setAttribute('aria-valuemax','100');m.setAttribute('aria-valuenow',String(rem));
    const bar=element(m,'div');bar.style.width=rem+'%';bar.style.background=old?'var(--sub)':tone(rem);
    const legend=tag(left,'legend',null,'div');
    if(pace&&!old&&!pace.early&&rem<100){
      const tick=element(m,'i');tick.style.left=pace.expected+'%';
      tick.title=tr`按上报时刻计算的匀速参考剩余 ${num(pace.expected)}%`;
      tag(legend,'target',tr`匀速参考 ${num(pace.expected)}%`);
      const d=Number(pace.delta.toFixed(1));
      element(legend,'span',null,d?(d>0?tr`比参考多 ${Math.abs(d)} 个百分点`:tr`比参考少 ${Math.abs(d)} 个百分点`):tr('与参考持平'));
    }else tag(legend,'small',old?tr('仅供参考，请获取新上报'):g.blocked?tr('服务端报告常规使用受限'):prefs.lowAlert?tr`低额提醒阈值 ${prefs.lowAt}%`:tr('低额度提醒已关闭'));
    const right=tag(box,'meta',null,'div');
    if(Number.isFinite(reset)){
      stat(right,tr('距重置'),duration(reset-Date.now()));
      stat(right,tr('重置时间'),stamp(w.resetsAt));
    }else stat(right,tr('重置时间'),tr('暂未上报'));
    if(pace?.budget!=null&&rem>0)stat(right,tr('余下时间平均每天可用'),num(pace.budget)+tr(' 个百分点'));
    else if(!Number.isFinite(reset)||!pace||old)stat(right,remote?tr('默认账号查询于'):tr('上报时间'),stamp(at));
    if(pace?.forecast!=null){
      const note=tag(box,'forecast',null,'div');
      element(note,'span',null,tr`截至上报，平均每天用掉 ${num(pace.rate)} 个百分点`);
      const result=element(note,'strong',null,pace.fast?tr`按此速度，预计仅够用 ${duration(pace.forecast*86400000)}`:tr('按此速度，预计可用到重置'));
      if(pace.fast)result.dataset.fast='true';
      note.title=tr('按本周期已用比例和已过时间估算。任务强度变化会影响结果。');
    }
  }
  function rebuild(){
    if(!visible())return;
    signature='';
    render();
  }
  function render(){
    if(!visible())return;
    if(binding!==epoch){close();binding=epoch;ticket=++serial;}
    const data=remote?online:source();
    const now=Date.now(), sig=JSON.stringify([ticket,manual,pending,remote,problem,revision,displayPrefs,selected,mode,
      prefs.lowAt,prefs.lowAlert,prefs.paceAlert,prefs.resetAlert,prefs.quotaHistory,prefs.localStats,
      Math.floor(now/60000),data,data.flatMap(g=>g.windows.map(w=>Date.parse(w.resetsAt)<=now))]);
    if(sig===signature&&limits.childElementCount)return;
    signature=sig;
    const savedScroll=panel.scrollTop,focus=root.activeElement;
    const all=()=>[...limits.querySelectorAll('button,input,select')];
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
    const asOf=entries.map(x=>x.at).filter(Boolean).sort().at(-1);
    const label=remote?tr('默认账号查询'):tr('当前会话上报');
    if(asOf)tag(origin,'small',label+' · '+stamp(asOf));
    const bell=button(tools,'bell',prefs.lowAlert||prefs.resetAlert||prefs.paceAlert?tr('提醒已开'):tr('提醒'),()=>{
      displayPrefs=!displayPrefs;render();limits.querySelector('.pt-qd-bell')?.focus({preventScroll:true});
    });
    bell.setAttribute('aria-expanded',String(displayPrefs));
    symbol(bell,'M5 16l1-3V9a6 6 0 0 1 12 0v4l2 3H5M10 20a3 3 0 0 0 4 0');
    const update=button(tools,'refresh',pending?tr('正在查询…'):tr('刷新额度'),refresh);
    update.title=tr('用本机官方 Codex 查询默认账号，不会发送会话内容');
    update.disabled=pending;
    symbol(update,'M19 11a7.4 7.4 0 1 0-1.5 6.1M19 5v6h-6');
    if(displayPrefs)reminders(fragment);
    if(online){
      const tabs=tag(fragment,'switch',null,'div');
      for(const [on,name] of [[false,tr('本地上报')],[true,tr('默认账号查询')]]){
        const b=button(tabs,'source-tab',name,()=>{remote=on;selected='';mode='recent';rebuild();});
        b.setAttribute('aria-pressed',String(remote===on));
      }
      if(remote)tag(fragment,'small',tr('官方 Codex 默认账号可能与当前会话不同。查询结果单独展示，不与本机记录合并。'),'div');
    }
    if(problem||failed&&!remote){
      tag(fragment,'problem',problem?tr`${problem}，已保留之前的数据。`:tr('本机历史读取失败，已保留现有上报。'),'div').setAttribute('role','status');
    }
    if(!entries.length){
      const empty=tag(fragment,'empty',null,'div');
      element(empty,'strong',null,tr('暂未收到额度窗口数据'));
      element(empty,'span',null,tr('可刷新默认账号额度，或等待当前会话下一次上报。'));
    }
    for(const g of groups){
      const list=entries.filter(x=>x.g===g);
      if(groups.length>1)tag(fragment,'group',desc(g)+' · '+stamp(g.at),'strong');
      const grid=tag(fragment,'grid',null,'div');
      if(list.length>1)grid.dataset.pair='true';
      for(const e of list)card(grid,e,list.some(x=>x!==e&&x.w.minutes===e.w.minutes));
    }
    if(entries.length&&!remote){
      const item=entries.find(x=>x.key===selected) || entries[0];
      const eligible=canScan()&&source().some(g=>g.windows.some(validCycle));
      const context=tag(fragment,'context',null,'div');
      if(entries.length>1){
        const choose=tag(context,'choose',null,'select');
        choose.setAttribute('aria-label',tr('查看哪个额度窗口'));
        for(const [i,e] of entries.entries()){
          const name=(groups.length>1?desc(e.g)+' · ':'')+title(e.w)+
            (entries.some(x=>x!==e&&x.g===e.g&&x.w.minutes===e.w.minutes)?' · '+e.w.name:'');
          const o=element(choose,'option',null,name);o.value=String(i);o.selected=e===item;
        }
        choose.onchange=()=>{selected=entries[Number(choose.value)].key;rebuild();};
      }
      const status=!eligible||!validCycle(item.w)?tr('当前会话记录'):failed?tr('本机记录不完整'):!local?tr('正在汇总本机同周期记录…'):
        tr('趋势汇总本机同周期记录 · 未核验账号归属');
      const sub=tag(context,'small',status);
      sub.title=tr('仅按限制类型、套餐、周期和重置时刻匹配。共享电脑上可能包含不同账号，可在设置 → 功能关闭本机历史。');
      const chart=tag(fragment,'chart',null,'div');
      chart.dataset.scope=JSON.stringify([item.key,mode]);
      if(item.w.remainingPct<=Number(prefs.lowAt))chart.style.setProperty('--pt-qc-ink','var(--error)');
      const history=item.w.history;
      chart.dataset.samples=String(item.points.length>1?item.points.length:history?.length||item.points.length);
      renderQuotaChart(chart,{...item.w,at:item.at,points:item.points,previous:item.previous,expired:item.expired,
        limited:!!local?.limited||failed,loading:eligible&&!local&&!failed,mode,onMode:next=>{mode=next;rebuild();}});
      if(chartBefore?.dataset.scope===chart.dataset.scope){
        for(const b of chart.querySelectorAll('button.pt-qc-interval'))
          if(expanded.has(b.dataset.period))b.click();
      }
      if(prefs.localStats){
        const cycles=entries.filter(e=>e.w.minutes===10080&&validCycle(e.w)).map(e=>Date.parse(e.w.resetsAt));
        const unique=sameQuotaCycle(cycles);
        const foot=tag(fragment,'foot',null,'div');
        tag(foot,'small',unique?tr('本机所有对话的 Token 用量仅供对照，无法分摊账号额度。'):
          cycles.length?tr('存在多个周额度周期，无法确定用量范围。'):tr('暂无有效周额度周期。'));
        if(unique)button(foot,'link',tr('查看本轮用量 ›'),()=>center.cycle());
      }
    }
    limits.append(fragment);
    const next=pos>=0?all()[pos]:null;
    if(next?.tagName===focus?.tagName&&next&&next.className===focus.className){
      if(kept&&next.matches('.pt-qc-slider'))next.restorePoint?.(kept);
      next.focus({preventScroll:true});
    }
    panel.scrollTop=savedScroll;
  }
  return {request,deliver,render,close,tone,alert};
}
