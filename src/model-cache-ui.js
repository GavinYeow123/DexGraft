// The statistics tab owns navigation. Switch evidence covers the entire
// current thread, independent of the date/model filters in the summary.
function createModelCache() {
  // 0.5.x adapters have model evidence without the separate statistics module.
  const standalone=typeof createStats!=='function' && element(nav,'button','stats-tab',tr('会话统计'));
  if (standalone) {
    nav.insertBefore(standalone,quotaTab);
    standalone.onclick=()=>{view='stats';draw();};
  }
  const pane=element(content,'section','model-cache-details');
  pane.setAttribute('aria-label',tr('模型切换与设置记录'));
  const kinds={model:tr('模型变化'),effort:tr('档位变化'),both:tr('模型与档位变化')};
  const unknown=tr('未知');
  const fields=[
    ['input',tr('输入')],['cached',tr('缓存输入')],['nonCached',tr('未缓存输入')],['write',tr('缓存写入')],
    ['output',tr('输出')],['reasoning',tr('其中推理')],['total',tr('Token 合计')]
  ];
  const signed=(n,format=fmt)=>!Number.isFinite(n)?'—':(n>0?'+':n<0?'−':'')+format(Math.abs(n));
  const percent=n=>!Number.isFinite(n)?'—':n.toFixed(2)+'%';
  const hit=u=>u?.cached!=null && u.input>0?100*u.cached/u.input:null;
  const points=(a,b)=>a==null || b==null?'—':signed(Number((b-a).toFixed(2)),n=>n.toFixed(2)+tr(' 个百分点'));
  const when=x=>x?new Date(x).toLocaleString(uiLocale,{month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}):'—';
  const since=ms=>ms<1000?ms+tr(' 毫秒'):ms<60000?Number((ms/1000).toFixed(2))+tr(' 秒'):
    [Math.floor(ms/3600000)+tr(' 小时'),Math.floor(ms/60000)%60+tr(' 分'),Math.floor(ms/1000)%60+tr(' 秒')]
      .filter(x=>!x.startsWith('0 ')).join(' ');
  const note=(box,text)=>element(box,'p','mc-note',text);
  const label=(s)=>[s.model||tr('模型未知'),s.effort||tr('档位未知')].join(' · ');
  const bar=(box,n)=>{
    const track=element(box,'div','mc-track');
    track.setAttribute('aria-hidden','true');
    if (n==null) track.classList.add('mc-missing');
    else element(track,'i').style.width=Math.min(100,Math.max(0,n))+'%';
  };
  let scope='usage',choice='',binding,previous;
  function redraw() {
    previous=null;
    draw();
  }
  function picker(box,key,title,options,selected,change) {
    const control=element(box,'select');
    control.dataset.mc=key;
    control.setAttribute('aria-label',title);
    control.title=title;
    for (const [v,name] of options) element(control,'option',null,name).value=v;
    control.value=selected;
    control.onchange=()=>{ change(control.value); redraw(); };
    return control;
  }
  function sampleCard(box,s,title) {
    const card=element(box,'div','mc-card');
    const top=element(card,'div','mc-top');
    element(top,'span',null,title);
    element(top,'span',null,when(s.at));
    element(card,'strong','mc-model',label(s));
    const header=element(card,'div','mc-top');
    element(header,'strong','mc-rate',percent(hit(s[scope])));
    element(header,'span',null,tr('缓存命中率'));
    bar(card,hit(s[scope]));
  }
  function details(box,b,a,change) {
    const table=element(box,'table','mc-table');
    table.setAttribute('aria-label',tr('用量与上下文对比'));
    function row(name,first,last,difference,head=false) {
      const line=element(table,'tr');
      element(line,'th',null,name).scope=head?'col':'row';
      for (const text of [first,last,difference]) element(line,head?'th':'td',null,text);
      return line;
    }
    row(tr('用量'),tr('切换前'),tr('切换后'),tr('变化量'),true);
    for (const [k,name] of fields) {
      const x=b?.[scope]?.[k], y=a[scope]?.[k];
      const r=row(name,fmt(x),fmt(y),signed(x==null || y==null?null:y-x));
      if (k==='total' || k==='nonCached') r.className='mc-emphasis';
      if (k==='reasoning') r.className='mc-sub';
    }
    const context=row(tr('上报上下文'),fmt(b?.context?.tokens),fmt(a.context?.tokens),signed(change?.contextDelta));
    context.className='mc-border';
    row(tr('窗口容量'),fmt(b?.context?.capacity),fmt(a.context?.capacity),'—');
    row(tr('上报时间'),clock(b?.context?.at),clock(a.context?.at),'—');
  }
  function compare(pane,data) {
    const changes=data.changes;
    const samples=changes.map((e,i)=>[e.at+'#'+(data.changeCount-changes.length+i+1),
      tr`第 ${data.changeCount-changes.length+i+1} 次 · ${kinds[e.kind]} · ${when(e.at)}`]);
    const index=samples.findIndex(([v])=>v===choice);
    if (index<0) choice='';
    const c=changes[index<0?changes.length-1:index];
    const {after:a,before:b}=c;
    const tools=element(pane,'div','mc-choices');
    picker(tools,'change',tr('按请求时间选择变化'),samples.slice().reverse(),samples[index<0?samples.length-1:index][0],
      v=>{ choice=v===samples.at(-1)[0]?'':v; });
    picker(tools,'scope',tr('用量口径'),[['usage',tr('单次响应')],['turn',tr('当轮累计')],['thread',tr('会话累计')]],scope,v=>{scope=v;});
    const cards=element(pane,'div','mc-cards');
    sampleCard(cards,b,tr('切换前'));
    sampleCard(cards,a,tr('切换后'));
    const line=element(pane,'div','mc-top mc-diff');
    element(line,'strong',null,tr`命中率变化 ${points(hit(b[scope]),hit(a[scope]))}`);
    element(line,'span',null,(c.sameTurn?tr('同轮'):tr('跨轮'))+tr` · 间隔 ${since(c.intervalMs)}`);
    details(pane,b,a,c);
    const list=[b,a], flags=[];
    if (c?.compact) flags.push(tr('跨压缩或窗口标志'));
    if (c?.capacity) flags.push(tr('窗口容量变化'));
    if (c?.basis) flags.push(tr('上下文推理计入口径变化'));
    if (c?.intervalMs>=1800000) flags.push(tr('间隔达到 30 分钟'));
    if (list.some(s=>s.mixed)) flags.push(tr('同轮多模型'));
    if (list.some(s=>s.quality==='conflict')) flags.push(tr('设置与请求证据冲突'));
    if (list.some(s=>s.quality!=='turn')) flags.push(tr('档位证据不足'));
    if (list.some(s=>!s.context?.capacity)) flags.push(tr('上下文或容量缺测'));
    if (list.some(s=>s.context?.quality==='last-only')) flags.push(tr('仅最近响应吻合'));
    if (list.some(s=>s[scope]?.cached==null)) flags.push(tr('缓存或用量缺报'));
    if (list.some(s=>s[scope]?.input===0)) flags.push(tr('输入为零'));
    if (flags.length) element(pane,'p','mc-flags',flags.join(' · '));
    if (scope!=='usage') note(pane,tr('累计取各次响应当时的快照，包含该范围内其他请求。上下文始终取单次配对上报。'));
    const evidence=s=>s.source?(s.source==='turn'?tr('轮次'):tr('会话'))+' '+clock(s.settingAt)+' · '+
      (s.settingModel||unknown)+' / '+(s.settingEffort||unknown):tr('设置未知');
    note(pane,tr`设置依据　${list.map(evidence).join(' → ')}`);
    if (data.changeCount>changes.length) note(pane,tr`可选择最近 ${changes.length} 次切换。`);
    note(pane,tr('档位取同轮设置。推理已含在输出内。前后差异不能单独证明切换的影响。'));
  }
  function settingsPage(pane,data) {
    note(pane,tr`设置变化 ${fmt(data.settingCount)} 次 · 最近 ${fmt(data.settings.length)} 条记录。相同设置连续出现时保留首次时间。`);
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
    note(pane,tr('只匹配本条设置至下次变化之间的请求模型。逐响应记录没有独立的思考档位字段。'));
  }
  function render(enabled) {
    if (standalone) {
      standalone.hidden=!enabled;
      standalone.setAttribute('aria-pressed',String(view==='stats'));
    }
    const data=value?.modelCache;
    const key=generation+'/'+epoch+'/'+id;
    if (!enabled || binding!==key || !data) {
      binding=key;
      choice='';
      scope='usage';
      pane.replaceChildren();
      previous=null;
    }
    pane.hidden=!enabled || view!=='stats' || panel.hidden || editing ||
      !!content.querySelector('.pt-preview');
    // The model module may be created before the stats module on an older mount.
    const stats=content.querySelector('.pt-stats');
    if (stats && stats.nextElementSibling!==pane) stats.after(pane);
    const next=pane.hidden?'':JSON.stringify([key,!!prefs.localStats,data]);
    if (next===previous) return;
    previous=next;
    const focus=pane.contains(root.activeElement) && root.activeElement?.dataset.mc;
    const opened=new Map([...pane.querySelectorAll('details')].map(d=>[d.dataset.panel,d.open]));
    pane.replaceChildren();
    if (pane.hidden) return;
    if (!id || !data) {
      if (!prefs.localStats) note(pane,id?tr('等待本会话的模型记录。'):tr('尚未识别本地会话。'));
      return;
    }
    function section(name,title,build) {
      const box=element(pane,'details','mc-section');
      box.dataset.panel=name;
      const summary=element(box,'summary',null,title);
      summary.dataset.mc=name;
      // Delay tables and history until requested. Preserve expansion across updates.
      const fill=()=>{if (box.open && box.childElementCount===1) build(box,data);};
      box.open=opened.get(name)??(name==='compare' && !prefs.localStats);
      box.ontoggle=()=>{
        if (!box.isConnected) return;
        fill();
        if (kind==='composer' && panel.matches(':popover-open')) placePopup(panel);
      };
      fill();
    }
    if (data.changes.length) {
      section('compare',tr`模型切换对比 · ${fmt(data.changeCount)} 次 · 整个会话`,compare);
    } else if (!prefs.localStats || data.settingCount) {
      note(pane,tr('当前会话暂无可确认的模型或档位切换。'));
    }
    if (data.settings.length) {
      section('settings',tr('设置记录与诊断 · 整个会话'),settingsPage);
    }
    if (!prefs.localStats) {
      const warnings=[data.branch?tr('分支会话，仅计明确归属的请求'):'',data.child?tr('子会话'):'',
        data.excluded?tr`已排除 ${fmt(data.excluded)} 条（含冲突 ${fmt(data.conflicts)} 条）`:'',
        data.unplaced?tr`时间或记录缺失 ${fmt(data.unplaced)} 条`:''].filter(Boolean);
      if (warnings.length) note(pane,warnings.join(' · '));
    }
    if (focus) ([...pane.querySelectorAll('[data-mc]')].find(n=>n.dataset.mc===focus)||
      pane.querySelector('summary')||nav.querySelector('.stats-tab'))?.focus({preventScroll:true});
  }
  return {render};
}
