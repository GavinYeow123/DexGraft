// The statistics tab owns navigation. Switch evidence covers the entire
// current thread, independent of date, model and pricing filters in the summary.
function createModelCache() {
  // 0.5.x adapters have model evidence without the separate statistics module.
  const standalone=typeof createStats!=='function' && element(nav,'button','stats-tab',tr('会话统计'));
  if (standalone) {
    nav.insertBefore(standalone,quotaTab);
    standalone.onclick=e=>{if(e.isTrusted){view='stats';draw();}};
  }
  const pane=element(content,'section','model-cache-details');
  pane.setAttribute('aria-label',tr('模型切换与设置记录'));
  const kinds={model:tr('模型变化'),effort:tr('档位变化'),both:tr('模型与档位变化')};
  const unknown=tr('未知');
  const scopes={usage:tr('单次响应'),turn:tr('当轮累计'),thread:tr('会话累计')};
  const signed=(n,format=fmt)=>!Number.isFinite(n)?'—':(n>0?'+':n<0?'−':'')+format(Math.abs(n));
  const decimal=(n,digits)=>n>0 && n<.5*10**-digits?'<'+(10**-digits).toFixed(digits):
    (Math.round(n*10**digits+1e-9)/10**digits).toFixed(digits);
  const percent=(n,digits=1)=>!Number.isFinite(n)?'—':decimal(n,digits)+'%';
  const points=(n,digits=1)=>signed(n,x=>decimal(x,digits)+tr(' 个百分点'));
  const hit=u=>u?.cached!=null && u.input>0?100*u.cached/u.input:null;
  const diff=(x,y)=>Number.isFinite(x) && Number.isFinite(y)?y-x:null;
  const tone=(n,zero=false)=>n>0?'ok':n<0?(zero || n<=-20?'error':'alert'):'neutral';
  const date=new Intl.DateTimeFormat(uiLocale,{month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const when=x=>x && Number.isFinite(Date.parse(x))?date.format(new Date(x)):'—';
  const since=ms=>ms<60000?elapsed(ms):
    [Math.floor(ms/3600000)+tr(' 小时'),Math.floor(ms/60000)%60+tr(' 分'),Math.floor(ms/1000)%60+tr(' 秒')]
      .filter(x=>!x.startsWith('0 ')).join(' ');
  const note=(box,text)=>element(box,'p','mc-note',text);
  const label=s=>[s.model||tr('模型未知'),s.effort||tr('档位未知')].join(' · ');
  const route=s=>(s.model||tr('模型未知'))+(s.effort?' ('+s.effort+')':'');
  const write=(node,text)=>{if(node.textContent!==text) node.textContent=text;};
  const opened=new Map();
  let scope='usage',choice='',binding,comparison,settingsLog;

  function section(parent,name,title) {
    const box=element(parent,'details','mc-section');
    box.dataset.panel=name;
    const summary=element(box,'summary',null,title);
    summary.dataset.mc=name;
    box.open=opened.get(name)??(name==='compare');
    box.ontoggle=()=>{
      if (!box.isConnected) return;
      opened.set(name,box.open);
      if (box.open && name==='settings') paintSettings(value.modelCache);
      if (kind==='composer' && panel.matches(':popover-open')) placePopup(panel);
    };
    return box;
  }

  function sampleCard(box,s,title,color='neutral') {
    const card=element(box,'div','mc-card');
    card.dataset.tone=color;
    const top=element(card,'div','mc-top');
    element(top,'span',null,title);
    element(top,'span',null,when(s.at));
    element(card,'strong','mc-model',label(s));
    const header=element(card,'div','mc-top'), n=hit(s[scope]);
    element(header,'strong','mc-rate',percent(n)).title=percent(n,2);
    element(header,'span',null,tr('缓存命中率'));
    const track=element(card,'div','mc-track');
    track.setAttribute('aria-hidden','true');
    if (n==null) track.classList.add('mc-missing');
    else element(track,'i').style.width=Math.min(100,Math.max(0,n))+'%';
  }

  function table(box,title) {
    const t=element(box,'table','mc-table');
    t.setAttribute('aria-label',title);
    const header=element(element(t,'thead'),'tr');
    for(const text of [tr('用量'),tr('切换前'),tr('切换后'),tr('变化量')])
      element(header,'th',null,text).scope='col';
    const body=element(t,'tbody');
    return (name,left,right,change,color)=>{
      const row=element(body,'tr');
      element(row,'th',null,name).scope='row';
      for(const text of [left,right,change]) element(row,'td',null,text);
      if(color) row.lastChild.dataset.tone=color;
      return row;
    };
  }
  function details(box,c,change,color) {
    const {before:b,after:a}=c;
    const first=b[scope],last=a[scope];
    const row=table(box,tr('用量与上下文对比'));
    const hitRow=row(tr('缓存命中率'),percent(hit(first)),percent(hit(last)),points(change),color);
    hitRow.lastChild.title=points(change,2);
    for(const [key,name] of [['cached',tr('缓存读取')],['nonCached',tr('未缓存输入')],['output',tr('输出 Token')]]) {
      const x=first?.[key],y=last?.[key],d=diff(x,y);
      // Reading more cache and adding uncached input have opposite cost implications.
      const favorable=key==='cached'?d:-d;
      const line=row(name,fmt(x),fmt(y),signed(d),key==='output'||!d?null:favorable>0?'ok':'alert');
      if(key==='nonCached') line.className='mc-emphasis';
    }
    if (prefs.speed) {
      const turn=s=>!c.sameTurn && !s.mixed && s.turnRate>0?s.turnRate:null;
      const before=turn(b),after=turn(a);
      const speed=row(tr('轮级均速 (tok/s)'),rate(before),rate(after),signed(diff(before,after),n=>decimal(n,1)));
      if (before==null || after==null) {
        const reason=s=>c.sameTurn?tr('同轮内切换，无法拆分前后轮级均速。'):
          s.mixed?tr('多模型轮次的均速无法归属到单个模型。'):tr('缺少可核实的整轮输出或完成耗时，均速留空。');
        const help=(index,text)=>infoDisclosure(speed.cells[index],box,tr('轮级均速缺测原因'),text);
        if (before==null) help(1,reason(b));
        if (after==null && (before!=null || reason(b)!==reason(a))) help(2,reason(a));
      }
    }

    const extra=section(box,'metrics',tr('输入与上下文 · 口径说明'));
    const more=table(extra,tr('输入与上下文 · 口径说明'));
    for(const [key,name] of [['input',tr('输入')],['write',tr('缓存写入')],['reasoning',tr('其中推理')],['total',tr('Token 合计')]]) {
      const x=first?.[key],y=last?.[key];
      more(name,fmt(x),fmt(y),signed(diff(x,y)));
    }
    more(tr('上报上下文'),fmt(b.context?.tokens),fmt(a.context?.tokens),signed(c.contextDelta)).className='mc-border';
    more(tr('窗口容量'),fmt(b.context?.capacity),fmt(a.context?.capacity),'—');
    more(tr('上报时间'),clock(b.context?.at),clock(a.context?.at),'—');
    note(extra,[
      scope!=='usage' && tr('累计快照含其他请求，上下文仍取单次配对上报。'),
      tr('档位取自本轮设置，输出含推理。'),
      prefs.speed && tr('整轮均速计入思考、工具和等待时间。')
    ].filter(Boolean).join(' '));
    return extra;
  }

  function diagnose(box,c) {
    const {before:b,after:a}=c;
    const first=b[scope],last=a[scope];
    const x=hit(first),y=hit(last),change=diff(x,y),color=tone(change,y===0);
    const line=element(box,'div','mc-diff');
    const status=change==null?tr('命中率不可比'):change<0 && y===0?tr('命中率降至零'):color==='error'?tr('命中率大幅下降'):
      change>0?tr('命中率上升'):change<0?tr('命中率下降'):tr('命中率持平');
    const badge=element(line,'strong',null,status+(change?' '+points(change):''));
    badge.dataset.tone=color;
    badge.title=tr`命中率变化 ${points(change,2)}`;
    const flags=element(box,'div','mc-flags');
    element(flags,'span',null,(c.sameTurn?tr('同轮'):tr('跨轮'))+tr` · 间隔 ${since(c.intervalMs)}`);
    const flag=text=>element(flags,'span','mc-warning',text);
    const list=[b,a];
    if (c.compact) flag(tr('跨压缩或窗口标志'));
    if (c.capacity) flag(tr('窗口容量变化'));
    if (c.basis) flag(tr('上下文推理计入口径变化'));
    if (c.intervalMs>=1800000) flag(tr('间隔达到 30 分钟'));
    if (list.some(s=>s.mixed)) flag(tr('同轮多模型'));
    if (list.some(s=>s.quality==='conflict')) flag(tr('设置与请求证据冲突'));
    if (list.some(s=>s.quality!=='turn')) flag(tr('档位证据不足'));
    if (list.some(s=>!s.context?.capacity)) flag(tr('上下文或容量缺测'));
    if (list.some(s=>s.context?.quality==='last-only')) flag(tr('仅最近响应吻合'));
    if (list.some(s=>s[scope]?.cached==null)) flag(tr('缓存或用量缺报'));
    if (list.some(s=>s[scope]?.input===0)) flag(tr('输入为零'));
    const limited=flags.childElementCount>1;
    if(limited){
      const caution=element(line,'span','mc-warning',tr('可比性有限'));
      caution.title=tr('不同条件下的命中率变化不能归因于模型切换。');
      line.prepend(caution);
      badge.dataset.tone='neutral';
    }
    const cards=element(box,'div','mc-cards');
    sampleCard(cards,b,tr('切换前'));
    sampleCard(cards,a,tr('切换后'),badge.dataset.tone);
    const metrics=details(box,c,change,badge.dataset.tone);
    const evidence=s=>s.source?(s.source==='turn'?tr('轮次'):tr('会话'))+' '+clock(s.settingAt)+' · '+
      (s.settingModel||unknown)+' / '+(s.settingEffort||unknown):tr('设置未知');
    note(metrics,tr`设置依据 · ${list.map(evidence).join(' → ')}`);
  }
  function createComparison() {
    const box=section(pane,'compare','');
    pane.prepend(box);
    const controls=element(box,'div','mc-choices');
    function picker(key,title) {
      const select=element(controls,'select');
      select.dataset.mc=key;
      select.setAttribute('aria-label',title);
      select.title=title;
      return select;
    }
    const field=picker('change',tr('按请求时间选择变化'));
    const basis=picker('scope',tr('用量口径'));
    for(const [key,label] of Object.entries(scopes)) element(basis,'option',null,label).value=key;
    basis.value=scope;
    const result=element(box,'div','mc-result');
    let entries=[],last,waiting=false,hadSpeed;
    function paint(data,force=false) {
      const changes=data.changes;
      // Only option labels and the selected switch matter here. Ignore the
      // response counter and unrelated changes to the other 31 snapshots.
      const samples=changes.map((e,i)=>{
        const n=data.changeCount-changes.length+i+1;
        const change=diff(hit(e.before[scope]),hit(e.after[scope]));
        return [e.at+'#'+n,when(e.at)+' · '+route(e.before)+' → '+route(e.after)+
          ' · '+(change==null?tr('命中率不可比'):points(change))+' · #'+n];
      }).reverse();
      const changed=entries.length!==samples.length ||
        samples.some(([id,name],i)=>id!==entries[i][0] || name!==entries[i][1]);
      // Replacing native option nodes can close an open menu. Hold the list
      // until this user selection resolves. Revocation and epoch resets bypass it.
      waiting=changed && !force && hadSpeed===prefs.speed && root.activeElement===field;
      if(waiting) return;
      hadSpeed=prefs.speed;
      if(changed) {
        const fragment=document.createDocumentFragment();
        for(const [key,name] of samples) element(fragment,'option',null,name).value=key;
        field.replaceChildren(fragment);
        entries=samples;
      }
      const index=entries.findIndex(([key])=>key===choice);
      if(index<1) choice=''; // Follow the latest only when the chosen switch is still first.
      const pos=Math.max(index,0),selected=entries[pos];
      if(field.value!==selected[0]) field.value=selected[0];
      if(field.title!==selected[1]) field.title=selected[1];
      if(basis.value!==scope) basis.value=scope;
      write(box.firstChild,tr`模型切换对比 · ${fmt(data.changeCount)} 次 · 整个会话`);
      const c=changes[changes.length-1-pos];
      const current=JSON.stringify([c,scope,prefs.speed,data.changeCount>changes.length,changes.length]);
      if(last===current) return;
      last=current;
      const more=result.querySelector('[data-panel=metrics]');
      const focused=more?.firstChild===root.activeElement;
      if(more) opened.set('metrics',more.open);
      result.replaceChildren();
      diagnose(result,c);
      if(data.changeCount>changes.length) note(result,tr`可选择最近 ${changes.length} 次切换。`);
      if(focused) result.querySelector('summary').focus({preventScroll:true});
    }
    field.onblur=()=>{if(waiting && box.isConnected) queueMicrotask(()=>{if(box.isConnected) draw();});};
    field.onchange=e=>{
      if(!box.isConnected) return;
      if(e.isTrusted) choice=field.value;
      paint(value.modelCache,true);
    };
    basis.onchange=e=>{
      if(!box.isConnected) return;
      if(e.isTrusted) scope=basis.value;
      paint(value.modelCache,true);
    };
    return {box,paint};
  }

  function settingsPage(pane,data) {
    const header=element(pane,'div','mc-note',tr`设置变化 ${fmt(data.settingCount)} 次 · 最近 ${fmt(data.settings.length)} 条记录`);
    infoDisclosure(header,pane,tr('设置记录说明'),tr('相同设置连续出现时保留首次时间。只匹配本条设置至下次变化间的请求模型。单次响应没有独立的思考档位。'));
    if (!data.settings.length) note(pane,tr('未读到带时间的设置记录。'));
    for (const r of data.settings.slice().reverse()) {
      const item=element(pane,'div','mc-log');
      const line=element(item,'div','mc-top');
      element(line,'strong',null,label(r));
      element(line,'span',null,kinds[r.kind] || tr('首次或信息补充'));
      const source=(r.source==='turn'?tr('轮次'):tr('会话'))+(r.scoped?'':tr('（归属受限）'));
      element(item,'span',null,tr`${source}设置 ${when(r.at)}`);
      element(item,'span',null,r.observedAt?tr`同模型首次请求 ${when(r.observedAt)}`:tr('未观测到同模型请求'));
    }
  }
  function paintSettings(data) {
    const log=settingsLog;
    if(!log?.box.open) return;
    const key=JSON.stringify([data.settingCount,data.settings]);
    if(log.key===key) return;
    log.key=key;
    log.body.replaceChildren();
    settingsPage(log.body,data);
  }
  function clear() {
    for(const box of pane.querySelectorAll('details')) opened.set(box.dataset.panel,box.open);
    pane.replaceChildren();
    comparison=settingsLog=null;
  }
  function render(enabled) {
    if (standalone) {
      standalone.hidden=!enabled;
      standalone.setAttribute('aria-pressed',String(view==='stats'));
    }
    const data=value?.modelCache;
    const key=generation+'/'+epoch+'/'+id;
    if (!enabled || binding!==key || !id || !data) {
      clear();
      opened.clear();
      binding=key;
      choice='';
      scope='usage';
    }
    pane.hidden=!enabled || view!=='stats' || panel.hidden || editing ||
      (center?.opened() && !center.sessionView('model')) || !!content.querySelector('.pt-preview');
    // The model module may be created before the stats module on an older mount.
    const stats=content.querySelector('.pt-stats');
    if (stats && stats.nextElementSibling!==pane) stats.after(pane);
    if (pane.hidden) {
      if (pane.childElementCount) clear();
      return;
    }
    // The Hub separates usage and model evidence. Keep the same coverage notices
    // here even when the summary reader is enabled on its own tab.
    const separate=!prefs.localStats || center?.opened();
    if (!id || !data) {
      if (separate) element(pane,'p','mc-note mc-empty',id?tr('等待本会话的模型记录。'):tr('尚未识别本地会话。'));
      return;
    }
    if(data.changes.length) {
      pane.querySelector('.mc-empty')?.remove();
      comparison??=createComparison();
      comparison.paint(data);
    } else {
      comparison?.box.remove();
      comparison=null;
      if(separate || data.settingCount) {
        const empty=pane.querySelector('.mc-empty')||element(pane,'p','mc-note mc-empty');
        write(empty,tr('暂无模型或档位切换'));
        if(empty!==pane.firstChild && !empty.previousElementSibling?.matches('.mc-status')) pane.prepend(empty);
      } else pane.querySelector('.mc-empty')?.remove();
    }
    if(data.settings.length) {
      if(!settingsLog) {
        const box=section(pane,'settings',tr('设置记录与诊断 · 整个会话'));
        settingsLog={box,body:element(box,'div')};
      }
      paintSettings(data);
    } else {
      settingsLog?.box.remove();
      settingsLog=null;
    }
    const warnings=separate && [data.branch?tr('分支会话，仅计明确归属的请求'):'',data.child?tr('子会话'):'',
      data.excluded?tr`已排除 ${fmt(data.excluded)} 条（含冲突 ${fmt(data.conflicts)} 条）`:'',
      data.unplaced?tr`时间或记录缺失 ${fmt(data.unplaced)} 条`:''].filter(Boolean).join(' · ');
    const warning=pane.querySelector('.mc-status');
    if(warnings) {
      const status=warning||element(pane,'p','mc-status mc-note');
      write(status,warnings);
      if(status!==pane.firstChild) pane.prepend(status);
    } else warning?.remove();
  }
  function openCompare() {
    if(!comparison || pane.hidden || !value?.modelCache?.changes.length) return;
    choice='';
    scope='usage';
    comparison.paint(value.modelCache,true);
    comparison.box.open=true;
    comparison.box.firstChild.focus({preventScroll:true});
    return comparison.box;
  }
  return {render,openCompare,points};
}

// The visible Request history tab owns a single bounded, in-memory snapshot.
// Never infer a route from a name mismatch or a missing response field.
function createRequestHistory(parent,refresh,copy,allowed) {
  const box=element(parent,'div','dg-requests');
  const toolbar=element(box,'div','rq-toolbar');
  const scopes=element(toolbar,'div','rq-scopes');
  const trusted=e=>e.isTrusted && !document.hidden && box.contains(e.currentTarget) &&
    e.currentTarget.checkVisibility({opacityProperty:true,visibilityProperty:true}) &&
    (scopes.contains(e.currentTarget) || allowed());
  function button(target,cls,text,action) {
    const b=element(target,'button',cls,text);
    b.onclick=e=>{if(trusted(e) && !b.disabled) action(b);};
    return b;
  }
  const thread=button(scopes,'rq-thread',tr('当前会话'),()=>refresh('thread'));
  const device=button(scopes,'rq-device',tr('本机对话'),()=>refresh('device'));
  navigateButtons(scopes,tr('请求记录'));
  const reload=button(toolbar,'rq-refresh',tr('刷新'),()=>{if(state) refresh(state.scope);});
  const status=element(box,'div','rq-status');
  status.setAttribute('role','status');
  const routes=element(box,'div','rq-routes');
  const help=infoDisclosure(toolbar,box,tr('用量记录说明'),tr('请求模型来自用量记录，不代表服务端实际使用的模型。')+
    ' '+tr('仅记录连接期间收到的改道通知。'));
  const filters=element(box,'div','rq-filters');
  const pricing=element(filters,'div','rq-price');
  const units=element(pricing,'div','rq-scopes rq-currency');
  navigateButtons(units,tr('API 估算币种'));
  const hint=element(pricing,'span');
  hint.id='rq-price-hint';
  for(const [key,label] of [['CNY',tr('人民币')],['USD',tr('美元')]]) {
    const b=button(units,'',key,()=>{
      reconcile();
      if(!allowed() || !state?.report || state.busy || b.disabled || !visible(b) ||
          !units.contains(b) || prefs.currency===key || options.blocked ||
          !options.choices.currency?.includes(key)) return;
      prefs.currency=key;
      changed();
      if(state) render(state);
    });
    b.dataset.unit=key;
    b.setAttribute('aria-label',label);
    b.setAttribute('aria-describedby',hint.id);
  }
  const find=element(filters,'div','rq-find');
  const order=element(filters,'div','rq-order');
  const caption=element(order,'span','rq-count');
  caption.setAttribute('aria-live','polite');
  const table=element(box,'div','rq-list');
  const pager=element(box,'div','rq-pager');
  const prev=button(pager,'rq-prev',tr('上一页'),()=>move(-1));
  const pageText=element(pager,'span');
  const next=button(pager,'rq-next',tr('下一页'),()=>move(1));
  const date=new Intl.DateTimeFormat(uiLocale,{month:'2-digit',day:'2-digit'});
  const time=new Intl.DateTimeFormat(uiLocale,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const when=(at,format=time)=>Number.isFinite(Date.parse(at))?format.format(new Date(at)):'—';
  const checks={
    route:r=>!!r.route,
    server:r=>r.server && r.model && r.server!==r.model,
    configured:r=>r.configured && r.model && r.configured!==r.model,
    fingerprint:r=>!!r.fingerprint
  };
  const labels={route:tr('同轮改道通知'),server:tr('返回名不同'),configured:tr('配置名不同'),fingerprint:tr('有后端指纹')};
  const records=new WeakMap();
  let state,page=0,opened,model='',evidence='',currency,query='',agents=false,
    sort='time',desc=true,size=12,refocus=false;
  function firstPage() {
    page=0;
    list();
  }
  function picker(target,cls,name,value,change) {
    const select=element(target,'select',cls);
    select.setAttribute('aria-label',name);
    select.onchange=e=>{
      if(!trusted(e)) {select.value=value();return;}
      change(select.value);
      firstPage();
    };
    return select;
  }
  const search=element(find,'input','rq-search');
  search.type='search';
  search.autocomplete='off';
  search.spellcheck=false;
  search.maxLength=100;
  search.oninput=e=>{
    if(!trusted(e)) {search.value=query;return;}
    query=search.value;
    firstPage();
  };
  const models=picker(find,'rq-model',tr('请求模型'),()=>model,v=>{model=v;});
  const match=picker(find,'rq-evidence',tr('按模型信息筛选'),()=>evidence,v=>{evidence=v;});
  const label=element(find,'label');
  const only=element(label,'input','rq-agents');
  only.type='checkbox';
  element(label,'span',null,tr('仅子智能体'));
  label.addEventListener('click',e=>{if(!trusted(e)) e.preventDefault();},true);
  only.onchange=e=>{
    if(!trusted(e)) {only.checked=agents;return;}
    agents=only.checked;
    firstPage();
  };
  function resetFilters() {
    model=evidence=query=search.value='';
    agents=only.checked=false;
    page=0;
  }
  const clearFilter=button(find,'rq-clear',tr('清空筛选'),()=>{
    resetFilters();
    list();
    search.focus({preventScroll:true});
  });
  const by=picker(order,'rq-sort',tr('排序方式'),()=>sort,v=>{sort=v;});
  for(const [key,name] of [['time',tr('记录时间')],['cost',tr('费用')],['input',tr('输入')],['rate',tr('缓存命中率')]])
    element(by,'option',null,name).value=key;
  const direction=button(order,'rq-direction','',()=>{desc=!desc;firstPage();});
  const limit=picker(order,'rq-size',tr('每页条数'),()=>size,v=>{size=Number(v);});
  for(const n of [12,25,50]) element(limit,'option',null,tr`每页 ${n} 条`).value=n;
  const cost=r=>priceText(r.usd,state.report.pricing);

  // Use all pages for the selected model. Filtering by evidence itself must
  // not remove the user's other choices. Clear a stale filter on refresh.
  function evidenceOptions(rows) {
    const keys=Object.keys(checks).filter(key=>rows.some(checks[key]));
    if(evidence && !keys.includes(evidence)) {evidence='';page=0;}
    match.hidden=!keys.length;
    match.replaceChildren();
    if(!keys.length) return;
    element(match,'option',null,tr('全部记录')).value='';
    for(const key of keys) element(match,'option',null,labels[key]).value=key;
    match.value=evidence;
  }

  function focusRow(row) {
    row.focus({preventScroll:true});
    row.scrollIntoView({block:'nearest',behavior:'instant'});
  }
  box.addEventListener('keydown',e=>{
    if(!e.isTrusted || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing ||
        !allowed() || !state?.report) return;
    const row=e.target.closest('.rq-row');
    if(!row && !(e.target===search && (e.key==='Enter'||e.key==='ArrowDown')))return;
    const rows=[...table.querySelectorAll('.rq-row')];
    const at=rows.indexOf(row);
    const next=!row?rows[0]:({ArrowDown:rows[at+1],ArrowUp:rows[at-1],Home:rows[0],End:rows.at(-1)})[e.key];
    if(!next)return;
    e.preventDefault();e.stopPropagation();
    focusRow(next);
  });
  function dismiss(e) {
    if(!opened || !e.isTrusted || !allowed() || !e.composedPath().some(n=>n===opened || n===opened.nextElementSibling))return false;
    const row=opened;
    toggle(row);
    focusRow(row);
    return true;
  }
  function move(step) {
    page+=step;
    list();
    const first=table.querySelector('.rq-row');
    first?.focus({preventScroll:true});
    table.scrollIntoView({block:'start'});
  }
  function toggle(row,r,open=false) {
    const hide=opened===row;
    if(opened) {
      opened.setAttribute('aria-expanded','false');
      opened.nextElementSibling.remove();
      opened=null;
    }
    if(hide) return;
    opened=row;
    row.setAttribute('aria-expanded','true');
    const detail=element(table,'div','rq-detail');
    row.after(detail);
    const grid=element(detail,'dl');
    function field(name,value) {
      if(value==null || value==='' || value==='—') return;
      const pair=element(grid,'div');
      element(pair,'dt',null,name);
      element(pair,'dd',null,value);
    }
    field(tr('本轮配置模型'),r.configured);
    field(tr('本轮推理档位'),r.effort);
    field(tr('请求模型'),r.model);
    field(tr('返回模型'),r.server);
    field(tr('后端指纹'),r.fingerprint);
    field(labels.route,r.route?r.route.from+' → '+r.route.to:null);
    field(tr('输入'),fmt(r.input));
    field(tr('缓存读取'),fmt(r.cached));
    field(tr('输出'),fmt(r.output));
    field(tr('其中推理'),fmt(r.reasoning));
    field(tr('Token 合计'),fmt(r.total));
    field(tr('API 估算'),cost(r));
    const rules=[];
    if(r.fingerprint) {
      rules.push(tr('system_fingerprint 反映后端配置，不能验证模型身份。'));
    }
    if(checks.server(r) || checks.configured(r)) {
      rules.push(tr('不同名称可能来自模型别名或版本快照，单凭名称无法确认改道。'));
    }
    if(r.route) {
      rules.push(tr('model/rerouted 通知对应整轮，无法定位单个请求。'));
    }
    const share=element(detail,'div','rq-share');
    if(rules.length) infoDisclosure(share,detail,tr('模型证据说明'),rules.join('\n'),{open,title:''});
    const send=button(share,'rq-copy',tr('复制本条 JSON'),b=>{
      if(state && !state.busy && opened===row && row.nextElementSibling===detail) copy(r,b);
    });
    send.disabled=state.busy;
    element(share,'span','rq-copy-status').setAttribute('role','status');
    const warning=element(share,'span',null,tr('单条统计 · UTC · USD · 剪贴板可能留存'));
    warning.id='rq-copy-hint';
    send.setAttribute('aria-describedby',warning.id);
  }
  function record(r,{identity,cache:showCache,cost:showCost}) {
    const b=button(table,'rq-row rq-grid','',row=>toggle(row,r));
    records.set(b,r);
    b.setAttribute('aria-expanded','false');
    const stamp=element(b,'span','rq-time',when(r.at));
    element(stamp,'small',null,when(r.at,date));
    stamp.title=new Date(r.at).toLocaleString(uiLocale);
    if(identity) {
      const info=element(b,'span','rq-identity');
      const name=r.model||tr('模型未知');
      element(info,'strong',null,name).title=name;
      if(r.server && r.server!==r.model) element(info,'small','rq-return','↳ '+r.server).title=r.server;
      const flags=element(info,'span','rq-flags');
      if(r.agent) element(flags,'small',null,tr('子智能体'));
      for(const [key,test] of Object.entries(checks))
        if(test(r)) element(flags,'small','rq-'+key+'-flag',labels[key]);
    }
    function metric(cls,label,text) {
      const cell=element(b,'span',cls,text);
      cell.dataset.label=label;
      cell.setAttribute('aria-label',label+' '+text);
      return cell;
    }
    metric('rq-input',tr('输入'),fmt(r.input));
    const cache=showCache && metric('rq-cache',tr('缓存读取'),fmt(r.cached));
    if(r.cached!=null && r.input>0) {
      const pct=(100*r.cached/r.input).toFixed(1)+'%';
      element(cache,'small',null,pct);
      cache.title=tr('缓存命中率')+' '+pct;
      cache.setAttribute('aria-label',tr('缓存读取')+' '+fmt(r.cached)+' · '+cache.title);
    }
    metric('rq-output',tr('输出'),fmt(r.output));
    if(showCost) metric('rq-cost',tr('API 估算'),cost(r));
    return b;
  }

  // A response has no public ID. Never use an array position or timestamps
  // alone to carry a selection between snapshots, even across page changes.
  function resolve(row,prior,rows) {
    const old=records.get(row);
    if(!old || !prior) return;
    if(prior===rows) return old;
    const same=r=>['at','model','server','agent','configured','effort','fingerprint',
      'input','cached','output','reasoning','total','usd'].every(k=>r[k]===old[k]) &&
      ['at','from','to'].every(k=>r.route?.[k]===old.route?.[k]);
    const found=rows.filter(same);
    if(found.length===1 && prior.filter(same).length===1) return found[0];
  }
  function sortValue(r) {
    if(sort==='time') return Date.parse(r.at);
    if(sort==='cost') return r.usd;
    if(sort==='input') return r.input;
    if(r.input>0 && r.cached!=null) return r.cached/r.input;
  }
  function syncOrder() {
    by.value=sort;
    limit.value=size;
    direction.dataset.direction=desc?'desc':'asc';
    direction.textContent=desc?'↓ '+tr('降序'):'↑ '+tr('升序');
  }
  function list(prior) {
    syncOrder();
    models.value=model;
    const rows=state.report.rows;
    const focus=root.activeElement,inside=table.contains(focus);
    const headerFocus=inside && focus.dataset.sort;
    const keep=resolve(opened,prior,rows);
    const restore=inside && resolve(focus.closest('.rq-row')||opened,prior,rows);
    const info=!!table.querySelector('.pt-info[aria-expanded=true]');
    opened=null;
    table.replaceChildren();
    const selected=model?rows.filter(r=>r.model===model):rows;
    evidenceOptions(selected);
    clearFilter.hidden=!model && !evidence && !query && !agents;
    const term=query.trim().toLowerCase();
    const filtered=selected.filter(r=>(!evidence || checks[evidence](r)) && (!agents || r.agent) &&
      (!term || [r.model,r.server,r.fingerprint].some(s=>s?.toLowerCase().includes(term))));
    // Sort the filtered copy. Keep original order for ties and gaps last both ways.
    filtered.sort((a,b)=>{
      const x=sortValue(a),y=sortValue(b);
      return Number.isFinite(x) && Number.isFinite(y)?(desc?y-x:x-y):Number.isFinite(y)-Number.isFinite(x);
    });
    // A newly logged response can push the selected row onto another page.
    const at=filtered.indexOf(restore||keep);
    if(at>=0) page=Math.floor(at/size);
    const pages=Math.ceil(filtered.length/size);
    page=Math.min(page,Math.max(0,pages-1));
    caption.textContent=tr`匹配 ${fmt(filtered.length)} / ${fmt(rows.length)} 条`;
    pager.hidden=pages<2;
    prev.disabled=page===0;
    next.disabled=page+1>=pages;
    pageText.textContent=pages?(page+1)+' / '+pages:'';
    if(!filtered.length) {
      element(table,'div','pt-empty',tr('无匹配记录'));
      if(inside) search.focus({preventScroll:true});
      return;
    }
    const columns={identity:filtered.some(r=>r.model || r.server || r.agent || r.route || r.fingerprint),
      cache:filtered.some(r=>r.cached!=null),cost:filtered.some(r=>cost(r)!=='—')};
    table.classList.toggle('rq-no-identity',!columns.identity);
    table.style.setProperty('--rq-metrics',String(2+Number(columns.cache)+Number(columns.cost)));
    const header=element(table,'div','rq-head rq-grid');
    // Only expose direct sorting where the visible metric is the sort key.
    // Cache hit rate remains separate from the cached token count.
    for(const [label,key] of [[tr('记录时间'),'time'],[columns.identity && tr('请求模型')],[tr('输入'),'input'],
      [columns.cache && tr('缓存读取')],[tr('输出')],[columns.cost && tr('API 估算'),'cost']]) {
      if(!label)continue;
      const cell=element(header,'span',null,key?null:label);
      if(!key)continue;
      const b=button(cell,'rq-column',label,()=>{
        desc=sort===key?!desc:true;
        sort=key;
        firstPage();
        table.scrollIntoView({block:'start',behavior:'instant'});
      });
      b.dataset.sort=key;
      if(sort===key)b.dataset.direction=direction.dataset.direction;
      b.title=tr('排序方式')+' · '+label;
      b.setAttribute('aria-label',b.title+(sort===key?' · '+(desc?tr('降序'):tr('升序')):''));
    }
    let target;
    for(const r of filtered.slice(page*size,page*size+size)) {
      const b=record(r,columns);
      if(r===keep) toggle(b,r,info);
      if(r===restore) {
        const child=focus.matches('.pt-info')?'.pt-info':focus.matches('.rq-copy')?'.rq-copy':null;
        target=child && r===keep?b.nextElementSibling.querySelector(child):b;
      }
    }
    if(inside) {
      const column=headerFocus && [...header.querySelectorAll('button')].find(b=>b.dataset.sort===headerFocus && b.checkVisibility());
      (column||target||search).focus({preventScroll:true});
    }
  }
  function empty() {
    resetFilters();
    opened=null;
    for(const node of [caption,models,match,table,pageText,hint]) node.replaceChildren();
    table.classList.remove('rq-no-identity');
    table.style.removeProperty('--rq-metrics');
    search.placeholder='';
    search.removeAttribute('aria-label');
    label.hidden=filters.hidden=pager.hidden=true;
  }
  function clear() {
    state=null;
    sort='time';desc=true;size=12;refocus=false;
    syncOrder();
    box.removeAttribute('aria-busy');
    status.replaceChildren();
    routes.replaceChildren();
    help.close();
    help.button.hidden=true;
    empty();
  }
  function render(nextState) {
    const {scope,enabled,canThread,canDevice,busy,report,failed}=nextState;
    const permitted=enabled && (scope==='thread'?canThread:canDevice);
    if(!permitted || state?.scope!==scope || state.canDevice!==canDevice || state.canThread!==canThread) clear();
    const previous=state?.report;
    const keep=previous===report && currency===prefs.currency;
    state={scope,enabled,canThread,canDevice,busy,report:permitted?report:null,failed};
    currency=prefs.currency;
    box.setAttribute('aria-busy',String(busy));
    thread.disabled=!enabled || !canThread;
    device.disabled=!enabled || !canDevice;
    thread.title=canThread?'':tr('请先打开本地对话');
    device.title=canDevice?'':tr('请在「隐私与数据」中允许跨会话读取。');
    thread.setAttribute('aria-pressed',String(!!permitted && scope==='thread'));
    device.setAttribute('aria-pressed',String(!!permitted && scope==='device'));
    if(busy) refocus=root.activeElement===reload;
    reload.disabled=!permitted || busy;
    if(!busy && refocus) {
      refocus=false;
      if(!root.activeElement && allowed()) reload.focus({preventScroll:true});
    }
    const loading=tr('正在读取请求记录…');
    const message=!enabled?tr('请在「功能」中开启「启用统计」「用量概览与明细」和「Token 与缓存」。'):
      !permitted?tr('请打开本地对话，或在「隐私与数据」中允许跨会话读取。'):
      busy?loading:!report?tr('点击刷新读取请求记录。'):failed || report.error?tr('无法读取请求记录，请稍后刷新。'):
      !report.rows?.length?tr('暂无请求记录'):'';
    const visible=permitted && report && !report.error;
    const messages=[message];
    if(visible) {
      const count=report.rows.length;
      if(report.total>count) messages.push(tr`仅展示最近 ${fmt(count)} 条，共 ${fmt(report.total)} 条`);
      if(report.limited || report.skipped) messages.push(tr('记录不完整'));
      if(report.skipped) messages.push(tr`已跳过 ${fmt(report.skipped)} 项`);
      if(report.at) messages.push(tr`更新于 ${when(report.at,date)} ${when(report.at)}`);
      if((busy || failed) && count) messages.push(tr('正在显示上次结果'));
    }
    if(enabled && scope==='device' && canDevice) messages.push(tr('本机统计 · 可能含多个账号'));
    status.textContent=messages.filter(Boolean).join(' · ');
    help.button.hidden=!visible || !report.rows.length;
    if(help.button.hidden) help.close();
    for(const b of units.children) {
      b.disabled=!!options.blocked || busy;
      b.setAttribute('aria-pressed',String(b.dataset.unit===currency));
    }
    if(keep && visible && report.rows.length) {
      const send=table.querySelector('.rq-copy');
      if(send) send.disabled=busy;
      return;
    }
    routes.replaceChildren();
    if(visible && scope==='thread' && report.routes?.length) {
      element(routes,'strong',null,tr('当前会话改道通知'));
      element(routes,'div','rq-note',tr('本次连接 · 按轮记录'));
      for(const r of report.routes)
        element(routes,'div',null,when(r.at,date)+' '+when(r.at)+' · '+r.from+' → '+r.to);
    }
    if(!visible || !report.rows.length) return empty();
    filters.hidden=false;
    const rows=report.rows;
    label.hidden=!canDevice || !prefs.includeAgents || !rows.some(r=>r.agent===true);
    if(label.hidden && agents) {
      agents=only.checked=false;
      page=0;
      if(root.activeElement===only) search.focus({preventScroll:true});
    }
    pricing.hidden=!options.choices.currency;
    if(!pricing.hidden) {
      const priced=rows.filter(r=>Number.isFinite(r.usd) && r.usd>=0).length;
      const fx=report.pricing?.fx;
      hint.textContent=[tr('API 估算'),(prefs.budgetAmount || prefs.subFee) && tr('切换报表不更改预算或月费的金额与币种。'),
        !priced?tr('暂无可计价响应'):priced<rows.length?tr`已计价 ${fmt(priced)}/${fmt(rows.length)}`:'',
        currency==='CNY' && !(Number.isFinite(fx) && fx>0)?tr('暂无可用汇率'):''].filter(Boolean).join(' · ');
    }
    search.placeholder=rows.some(checks.fingerprint)?tr('搜索模型或指纹'):tr('搜索模型');
    search.setAttribute('aria-label',search.placeholder);
    const choices=[...new Set(report.rows.map(r=>r.model).filter(Boolean))].sort();
    models.hidden=!choices.length || choices.length===1 && report.rows.every(r=>r.model===choices[0]);
    if(model && (models.hidden || !choices.includes(model))) {model='';page=0;}
    models.replaceChildren();
    if(!models.hidden) {
      element(models,'option',null,tr('全部模型')).value='';
      for(const name of choices) element(models,'option',null,name).value=name;
    }
    list(previous?.rows);
  }
  return {render,clear,dismiss};
}
