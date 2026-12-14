function navigateButtons(bar,name) {
  bar.setAttribute('role','group');
  bar.setAttribute('aria-label',name);
  bar.addEventListener('keydown',e=>{
    if (e.altKey || e.metaKey || e.ctrlKey || e.isComposing) return;
    const items=[...bar.children].filter(b=>b.matches('button:enabled') && b.checkVisibility());
    const i=items.indexOf(e.target), n=items.length;
    if (i<0) return;
    const at={ArrowLeft:(i+n-1)%n,ArrowRight:(i+1)%n,ArrowUp:(i+n-1)%n,ArrowDown:(i+1)%n,Home:0,End:n-1}[e.key];
    if (!Number.isInteger(at)) return;
    e.preventDefault();e.stopPropagation();
    items[at].focus();
  });
}
function describeOption(control,id,description) {
  const title=control.previousElementSibling;
  control.setAttribute('aria-label',title.textContent);
  const help=element(title,'span','pt-control-help',description);
  help.id='pt-help-'+id;
  control.setAttribute('aria-describedby',help.id);
}
function createPanelUI(usageFold) {
  if (!usageFold) return null;
  const ns='http://www.w3.org/2000/svg';
  const icons={
    sliders:'M4 6h7m4 0h5M4 12h2m4 0h10M4 18h10m4 0h2M12 3v6M7 9v6m8 0v6',
    gear:'M9.6 3 10 2h4l.7 2.4 2 .9 2.3-1 2.4 3.6-1.7 2.1v3.8l1.7 2.3-2.4 3.5-2.3-.9-2 .9L14 22h-4l-.7-2.4-2-.9-2.3.9-2.4-3.5 1.7-2.3V10L2.6 7.9 5 4.3l2.3 1 2-.9zM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
    config:'m8 6-6 6 6 6m8-12 6 6-6 6m-3-14-2 16',
    display:'M3 4h18v13H3zM12 17v3M8 20h8',
    alerts:'M5 16l1-3V9a6 6 0 0 1 12 0v4l2 3H5M10 20a3 3 0 0 0 4 0',
    back:'M20 12H4m7-7-7 7 7 7', close:'M6 6l12 12M6 18 18 6',
    refresh:'M20 11a8 8 0 1 0-2 6M20 4v7h-7',
    remove:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
    find:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
    copy:'M9 9h10v10H9zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
    stats:'M5 20v-7m7 7V5m7 15v-11',
    speed:'M3 18a10 10 0 1 1 18 0M12 14l5-6'
  };
  function icon(parent,key,append=false) {
    const svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('class','pt-icon');
    const path=document.createElementNS(ns,'path');
    path.setAttribute('d',icons[key]||icons.sliders);
    svg.append(path);
    if (append) parent.append(svg);
    else parent.prepend(svg);
    return svg;
  }
  function brand(bar,title) {
    const b=element(bar,'div','pt-brand');
    icon(element(b,'span','pt-logo'),'sliders');
    element(b,'strong',null,title);
    bar.prepend(b);
    return b;
  }
  navigateButtons(nav,tr('快捷入口'));
  navigateButtons(categories,tr('设置分类'));

  heading.classList.add('pt-head');
  settingsHeader.classList.add('pt-head');
  const statsBack=element(heading,'button','pt-back-btn',tr('返回'));
  icon(statsBack,'back');
  let lastCompact='overview';
  statsBack.onclick=()=>{
    view=lastCompact;
    draw();
  };
  const headBrand=brand(heading,tr('会话统计与导出'));
  heading.prepend(statsBack);
  const meta=element(heading,'span','pt-meta');
  heading.insertBefore(meta,configure);
  const copyBtn=element(heading,'button','pt-copy-btn',tr('复制摘要'));
  heading.insertBefore(copyBtn,configure);
  copyBtn.title=tr('复制脱敏 Markdown 会话摘要');
  icon(copyBtn,'copy');
  icon(configure,'gear');
  const close=element(heading,'button','pt-close');
  close.setAttribute('aria-label',tr('关闭面板'));
  close.title=tr('关闭面板 (Esc)');
  icon(close,'close');
  close.onclick=()=>{
    const keep=editorFocused();
    showPanel(false);
    if (!keep) target.focus({preventScroll:true});
    hideHover();
  };
  const top=element(content,'div','pt-top');
  content.prepend(top);
  top.append(heading);

  const popFoot=element(content,'div','pt-pop-foot');
  popFoot.append(nav);

  const ctxPop=element(content,'div','pt-ctx-pop');
  top.after(ctxPop);
  const ctxHead=element(ctxPop,'div','pt-pop-head');
  element(ctxHead,'span','pt-pop-title',tr('上下文窗口'));
  const ctxModelTag=element(ctxHead,'span','pt-pop-sub');
  const ctxCompactPill=element(ctxHead,'button','pt-compact-pill');
  ctxCompactPill.hidden=true;
  ctxCompactPill.onclick=()=>{
    const fold=content.querySelector('.pt-compression');
    if (fold) {
      fold.open=!fold.open;
      if (fold.open) fold.scrollIntoView({block:'nearest'});
      if (kind==='composer' && panel.matches(':popover-open')) placePopup(panel);
    }
  };
  const ctxHero=element(ctxPop,'div','pt-ctx-hero');
  const ctxUsedWrap=element(ctxHero,'div','pt-ctx-used');
  element(ctxUsedWrap,'span','pt-ctx-used-lbl',tr('已使用'));
  ctxUsedWrap.append(summary);
  const ctxRight=element(ctxHero,'div','pt-ctx-right');
  const ctxRatio=element(ctxRight,'span','pt-ctx-ratio');
  const ctxDelta=element(ctxRight,'span','pt-ctx-delta');
  ctxDelta.hidden=true;
  const ctxViz=element(ctxPop,'div','pt-ctx-viz');
  const ctxBar=element(ctxViz,'div','pt-ctx-bar');
  ctxBar.setAttribute('role','img');
  const ctxRows=element(ctxViz,'div','pt-ctx-rows');
  ctxViz.append(meter,remaining);
  meter.classList.add('pt-sr-meter');
  remaining.classList.add('pt-ctx-rem');
  ctxViz.addEventListener('pointerover',e=>{
    const hit=e.target.closest?.('[data-seg]');
    if (hit) ctxViz.dataset.hover=hit.dataset.seg;
  });
  ctxViz.addEventListener('pointerleave',()=>{ delete ctxViz.dataset.hover; });

  const cacheBox=element(ctxPop,'div','pt-step-cache');
  const cacheHead=element(cacheBox,'div','pt-cache-head');
  const cacheTitle=element(cacheHead,'span','pt-cache-title',tr('缓存复用'));
  const cacheBadge=element(cacheHead,'span','pt-cache-badge',tr('最近命中骤降'));
  cacheBadge.hidden=true;
  const cacheBar=element(cacheBox,'div','pt-step-cache-bar');
  const cacheSegHit=element(cacheBar,'span','pt-sc-hit');
  const cacheSegNew=element(cacheBar,'span','pt-sc-new');
  const cacheRows=element(cacheBox,'div','pt-cache-rows');
  const mkCacheRow=(dotCls,lbl,valNode)=>{
    const r=element(cacheRows,'div','pt-cache-row');
    element(r,'span','pt-dot '+dotCls);
    const name=element(r,'span','pt-cr-lbl',lbl);
    const tok=element(r,'span','pt-cr-tok');
    const pct=valNode || element(r,'span','pt-cr-pct');
    if (valNode) { valNode.className='pt-cr-pct'; r.append(valNode); }
    return {r,name,tok,pct};
  };
  const crHit=mkCacheRow('hit',tr('缓存复用'),details);
  const crNew=mkCacheRow('new',tr('未缓存输入'));
  const crTot=element(cacheRows,'div','pt-cache-row pt-cr-total');
  const crTotLbl=element(crTot,'span','pt-cr-lbl',tr('会话总计'));
  const crTotOut=element(crTot,'span','pt-cr-tok');
  const crTotVal=element(crTot,'strong','pt-cr-pct');

  const blank=element(content,'div','pt-empty');
  ctxPop.after(blank);
  const noData=element(blank,'strong');
  const why=element(blank,'span');
  const scopes={all:tr('会话'),thread:tr('会话'),turn:tr('本轮'),last:tr('最近响应')};

  function responseTrend() {
    const data=value?.recentResponses;
    const row=trend.firstElementChild;
    if (trend.hidden || !row || !data || data.length<2 || data.length>64 ||
        !data.every(r=>Number.isSafeInteger(r?.total) && r.total>=0)) return;
    const svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 300 26');
    svg.setAttribute('preserveAspectRatio','none');
    svg.setAttribute('role','img');
    svg.setAttribute('aria-label',tr('最近响应的 Token 用量，按时间顺序为 ')+data.map(r=>r.total).join(tr('、')));
    const peak=Math.max(1,...data.map(r=>r.total));
    const points=data.map((r,i)=>[300*i/(data.length-1),23-20*r.total/peak].join(',')).join(' ');
    for (const fill of [true,false]) {
      const shape=document.createElementNS(ns,fill?'polygon':'polyline');
      shape.setAttribute('points',fill?'0,26 '+points+' 300,26':points);
      shape.setAttribute('fill',fill?'currentColor':'none');
      shape.setAttribute('stroke',fill?'none':'currentColor');
      shape.setAttribute('opacity',fill?'.1':'1');
      shape.setAttribute('stroke-width','1.75');
      shape.setAttribute('stroke-linejoin','round');
      shape.setAttribute('vector-effect','non-scaling-stroke');
      svg.append(shape);
    }
    row.lastElementChild.before(svg);
  }

  const rich=typeof createContextUI==='function'?createContextUI(ctxPop):null;
  let lastSegSig='';
  function renderContextPopover(show,ctx,model,title) {
    const usage=show && prefs.usage && !!value;
    const frame=prefs.scope==='all'?'thread':prefs.scope;
    const amounts=usage?value[frame]:null;
    const u=usage?value[rich?.scope()||frame]:null;
    const scope=scopes[prefs.scope];
    ctxPop.hidden=!show || (!ctx && !usage);
    ctxHero.hidden=ctxViz.hidden=!show || !ctx;
    cacheBox.hidden=!usage;
    blank.hidden=!show || !!ctx || !prefs.context && (usage || !prefs.usage && active());
    if (usage) responseTrend();
    const cCount=value?.compaction?.count || 0;
    ctxCompactPill.hidden=!show || !prefs.compaction || !cCount;
    if (!ctxCompactPill.hidden) ctxCompactPill.textContent=tr`已压缩 ${fmt(cCount)} 次`;
    ctxModelTag.textContent=model || (ctx?.at?tr('上报 ')+clock(ctx.at):'');
    ctxModelTag.hidden=!ctxModelTag.textContent || !ctxCompactPill.hidden;
    if (!blank.hidden) {
      noData.textContent=!prefs.enabled?tr('已关闭'):!id?(session.sessionState==='waiting'?tr('等待会话创建'):tr('会话未识别')):
        !prefs.context?tr('等待用量数据'):!value?tr('暂无数据'):tr('上下文不可用');
      why.textContent=!prefs.enabled?tr('在「设置」的「功能」中重新启用统计。'):
        !id?tr('识别到当前本地会话后显示数据。'):tr('等待当前会话的下一次用量上报。');
    }
    if (show && ctx) {
      summary.textContent=Number.isFinite(ctx.percent)?ctx.percent+'%':'—';
      ctxRatio.textContent=fmt(ctx.tokens)+' / '+fmt(ctx.capacity)+(value.paired?'':tr(' · 快照'));
      ctxDelta.hidden=ctx.delta==null || ctx.delta===0;
      if (!ctxDelta.hidden) ctxDelta.textContent=(ctx.delta>0?'+':'')+fmt(ctx.delta);
      if (!rich && typeof renderContextSegments==='function') lastSegSig=renderContextSegments(ctxBar,ctxRows,ctx,value,lastSegSig);
    } else lastSegSig='';
    if (usage) {
      cacheTitle.textContent=scope+tr('缓存与用量');
      const hit=u?.hitPct ?? (u?.input>0 && u.cached!=null?100*u.cached/u.input:null);
      const hitNum=Number.isFinite(hit)?Math.max(0,Math.min(100,hit)):null;
      const hitRound=hitNum!=null?Number(hitNum.toFixed(2)):null;
      const newPct=hitRound!=null?Number(Math.max(0,100-hitRound).toFixed(2)):null;
      cacheBar.hidden=!(u?.input>0 && hitNum!=null);
      if (!cacheBar.hidden) { cacheSegHit.style.width=hitNum.toFixed(2)+'%'; cacheSegNew.style.width=(100-hitNum).toFixed(2)+'%'; }
      crHit.tok.textContent=fmt(u?.cached);
      details.textContent=hitRound!=null?hitRound+'%':'—';
      crNew.tok.textContent=fmt(u?.nonCached);
      crNew.pct.textContent=newPct!=null?newPct+'%':'—';
      crTotLbl.textContent=scope+' '+tokenUnit();
      crTotOut.textContent=tr('输出 ')+fmt(amounts?.output);
      crTotVal.textContent=fmt(amounts?.total);
      const change=value.cacheDrop??value.cacheGrowth;
      cacheBadge.hidden=!change;
      if (change) {
        const {prevCached:a,cached:b,prevHitPct,hitPct,nonCached}=change;
        const known=Number.isSafeInteger(a) && Number.isSafeInteger(b);
        cacheBadge.dataset.neutral=String(!known || b>=a);
        cacheBadge.textContent=!known?tr('最近命中率下降'):b>=a?tr('输入增加，复用量')+(b===a?tr('持平'):tr('上升')):
          b===0?tr('本次未命中缓存'):tr('缓存复用量骤降');
        cacheBadge.title=tr('最近两次响应命中率 ')+prevHitPct+'% → '+hitPct+'%'+
          (known?tr(' · 缓存读取 ')+fmt(a)+' → '+tokenCount(b):'')+tr(' · 未缓存 ')+tokenCount(nonCached);
      }
    }
    rich?.render(show,ctx,usage,blank);
    const onlyCompression=show && !!compactUI && prefs.compaction && active() && !prefs.usage && !prefs.context;
    if (onlyCompression) blank.hidden=true;
    const untouched=show && !onlyCompression && ctxPop.hidden && blank.hidden;
    if (untouched) {
      blank.hidden=false;
      noData.textContent=tr('上下文与用量已关闭');
      why.textContent=prefs.speed?tr('可在设置中重新启用，或点击输入栏速度查看。'):tr('可在设置中启用上下文、用量或其他面板。');
    }
  }

  const quotaGlyph=quotaButton.querySelector('.quota-glyph');
  let lastQuotaSig='';
  const drawQuotaRing=()=>{ if (typeof renderQuotaRingSvg==='function') lastQuotaSig=renderQuotaRingSvg(quotaGlyph,value,lastQuotaSig); };
  const enhanceQuotas=()=>{ if (!panel.hidden && !editing && view==='quota' && typeof enhanceQuotaPopover==='function') enhanceQuotaPopover(limits,value); };

  settingsHeader.querySelector('strong').remove();
  brand(settingsHeader,tr('DexGraft 设置'));
  settingsHeader.insertBefore(preferenceStatus,back);
  const layout=element(settings,'div','pt-preferences');
  const rail=element(layout,'div','pt-rail');
  const search=element(rail,'label','pt-search');
  icon(search,'find');
  const field=element(search,'input');
  field.type='search'; field.placeholder=tr('搜索设置 (/)'); field.autocomplete='off';
  field.spellcheck=false; field.maxLength=64; field.setAttribute('aria-label',tr('搜索设置'));
  const clearBtn=element(search,'button','pt-search-clear','×');
  clearBtn.setAttribute('aria-label',tr('清除搜索')); clearBtn.hidden=true;
  clearBtn.onclick=e=>{ e.preventDefault(); field.value=''; filter(); field.focus(); };
  rail.append(categories);
  const body=element(layout,'div','pt-options');
  const optionsHead=element(body,'div','pt-options-head');
  const moduleTitle=element(optionsHead,'strong','pt-module-title');
  const secReset=element(optionsHead,'button','pt-sec-reset',tr('恢复本组'));
  secReset.hidden=true; icon(secReset,'refresh');
  secReset.onclick=e=>{
    if (!e.isTrusted || options.blocked || category==='config') return;
    const defs=defaultsForReset();
    for (const k of modules[category][1]) if (Object.hasOwn(defs,k)) prefs[k]=defs[k];
    if(category==='common') prefs.sidebarModel=defs.sidebarModel;
    changed();
  };
  body.append(categoryHelp);
  const list=element(body,'div','pt-option-list');
  const advanced=element(body,'details','pt-advanced');
  element(advanced,'summary',null,tr('高级'));
  const itemText=new Map();
  for (const name of Object.values(modules).flatMap(group=>group[1])) {
    const input=controls.get(name);
    if (!input) continue;
    const rowEl=input.parentElement;
    (name==='position'?advanced:list).append(rowEl);
    const extraTerms=name==='speedMode'?tr('本轮动态均速 同模型历史 上轮均速'):
      name==='currency'?tr('人民币 美元 币种 货币 CNY USD RMB 价格 API 费用 成本 估价'):
      name==='priceUpdates'?tr('联网更新 公开价格 汇率 API 费用 离线'):
      name==='position'?tr('高级 备用入口位置'):name==='palette'?tr('圆环 颜色 配色'):
      name==='ringSize'?tr('圆环 大小 直径'):name==='warn'||name==='critical'?tr('圆环 颜色 阈值'):'';
    itemText.set(name,((rowEl.firstElementChild?.textContent||'')+' '+extraTerms).toLowerCase());
  }
  body.append(transfer,restore,safety);
  const privacy=modules.privacy?createPrivacyUI(body):null;
  const updates=modules.updates?createReleaseUI(body):null;
  const empty=element(layout,'div','pt-no-results',tr('没有匹配的设置，请换个关键词。'));
  empty.setAttribute('role','status');
  const index=new Map();
  for (const key of Object.keys(modules)) {
    const button=categories.querySelector('[data-module="'+key+'"]');
    if (!button) continue;
    categories.append(button);
    icon(button,key);
    const [name,fields]=modules[key];
    const topics=(key==='privacy'?privacy:key==='updates'?updates:null)?.topics;
    const items=topics?[...topics].map(([row,terms])=>[row,terms.join(' ').toLowerCase()]):
      fields.filter(k=>controls.has(k)).map(k=>[controls.get(k).parentElement,itemText.get(k)]);
    const badge=element(button,'span','pt-match-count');
    badge.title=tr('匹配的设置');
    badge.hidden=true;
    const terms=[name,
      key==='config'?tr('配置 导出 导入 JSON 恢复 默认 安全模式 诊断 热重载 移除组件'):
      key==='privacy'?tr('隐私 数据 权限 缓存 期限 联网 跨会话 上下文构成 语言 privacy English language'):
      key==='updates'?tr('版本 检查更新 自动下载 自动安装 回滚 渠道 稳定版 测试版 stable beta release'):''].join(' ').toLowerCase();
    index.set(button,{terms,items,badge,topics});
  }
  function applyItemFilter() {
    const query=field.value.trim().toLowerCase();
    clearBtn.hidden=!query;
    // Never hide consent actions, language or update confirmations behind a search.
    for(const {topics,items} of index.values()) if(topics) {
      const matches=query && items.some(([el,s])=>el.matches('label') && s.includes(query));
      for(const [el,s] of items) {
        const hit=query && s.includes(query);
        if(el.matches('label')) el.hidden=!!matches && !hit;
        if(hit) el.dataset.match='true'; else delete el.dataset.match;
      }
    }
    const titleHit=!query || modules[category][0].toLowerCase().includes(query);
    for (const [name,control] of controls) {
      const rowEl=control.parentElement;
      if (!query || titleHit) { delete rowEl.dataset.match; continue; }
      if (rowEl.hidden) { delete rowEl.dataset.match; continue; }
      const hit=(itemText.get(name)||'').includes(query);
      rowEl.hidden=!hit;
      if (hit) rowEl.dataset.match='true'; else delete rowEl.dataset.match;
    }
  }
  function updateSectionReset() {
    if (category==='config' || options.blocked) { secReset.hidden=true; return; }
    const defs=defaultsForReset();
    secReset.hidden=!modules[category][1].some(k=>Object.hasOwn(defs,k) && prefs[k]!==defs[k]);
  }
  const filter=()=>{
    const query=field.value.trim().toLowerCase();
    let best,rank=Infinity;
    for (const [button,{terms,items,badge}] of index) {
      const key=button.dataset.module;
      const title=modules[key][0].toLowerCase();
      const hits=query?items.filter(([,text])=>text.includes(query)).length:0;
      button.hidden=!hits && !terms.includes(query);
      badge.hidden=!query || button.hidden;
      badge.textContent=badge.hidden?'':String(hits||1);
      if (!button.hidden) {
        const score=title===query?0:title.includes(query)?1:key==='common'?3:2;
        if (score<rank) { best=key; rank=score; }
      }
    }
    body.hidden=!best; empty.hidden=!!best;
    if (best && query && category!==best) { category=best; discardImport(); syncControls(); }
    else if (best) syncControls();
    if (best==='display' && query && tr('高级 备用入口位置').includes(query)) advanced.open=true;
    panel.scrollTop=0;
    if (kind==='composer' && panel.matches(':popover-open')) placePopup(panel);
  };
  field.addEventListener('input',filter);
  field.addEventListener('keydown',e=>{
    if (e.key==='Escape' && field.value && !e.isComposing) {
      e.preventDefault(); e.stopPropagation(); field.value=''; filter(); return;
    }
    e.stopPropagation();
  });
  for (const type of ['beforeinput','input','keyup','keypress','paste','copy','cut'])
    field.addEventListener(type,e=>e.stopPropagation());

  let copyTimer=0;
  copyBtn.onclick=e=>{
    if (!e.isTrusted || !value) return;
    const m=[value.model,value.effort].filter(Boolean).join(' / ') || tr('未知模型');
    const ctx=value.context, th=value.thread, sp=value.speed?.current || value.speed?.latest;
    const hit=th?.hitPct ?? (th?.input>0 && th.cached!=null?100*th.cached/th.input:null);
    const parts=[tr('Codex 会话摘要（')+m+tr('）')];
    if (ctx && Number.isFinite(ctx.percent)) parts.push(tr('上下文 ')+ctx.percent+'% ('+fmt(ctx.tokens)+'/'+fmt(ctx.capacity)+')');
    if (th) parts.push(tr('总 Token ')+fmt(th.total)+tr(' · 输出 ')+fmt(th.output));
    if (Number.isFinite(hit)) parts.push(tr('缓存命中 ')+Number(hit.toFixed(1))+'%');
    if (sp?.rate) parts.push((sp===value.speed?.current?tr('本轮估 ≈'):tr('上轮 '))+rate(sp.rate)+' tok/s');
    const done=()=>{
      if (!alive) return;
      clearTimeout(copyTimer); copyBtn.dataset.copied='true'; copyBtn.lastChild.textContent=tr('已复制');
      copyTimer=setTimeout(()=>{ delete copyBtn.dataset.copied; copyBtn.lastChild.textContent=tr('复制摘要'); },1800);
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText('> '+parts.join(' · ')).then(done,()=>{copyBtn.title=tr('无法访问剪贴板');});
    else copyBtn.title=tr('无法访问剪贴板');
  };

  panel.addEventListener('keydown',e=>{
    if (e.altKey || e.metaKey || e.ctrlKey || e.isComposing) return;
    const tag=e.target?.tagName;
    if (tag==='INPUT' || tag==='TEXTAREA' || tag==='SELECT') return;
    if (editing && e.key==='/') { e.preventDefault(); field.focus(); field.select(); }
  });

  function syncMenuButtons(compact) {
    const quotaMenu=compact && view==='quota';
    if (quotaMenu) {
      if (configure.parentElement!==popFoot) popFoot.append(configure);
    } else if (configure.parentElement!==heading) heading.insertBefore(configure,close);
    // Keep access to speed when the toolbar is too narrow, and to standalone model comparison.
    let anyVisible=false;
    for (const b of nav.children) {
      if (!compact) { delete b.dataset.menuHide; continue; }
      const show=b===speedTab ? view!=='speed' && speedButton.hidden :
        b.classList.contains('stats-tab') && (quotaMenu || (!prefs.localStats && prefs.modelCache));
      b.dataset.menuHide=String(!show);
      if (!show || b.hidden) continue;
      if (!b.querySelector('svg')) icon(b,b===speedTab?'speed':'stats');
      anyVisible=true;
    }
    nav.dataset.hasItems=String(anyVisible);
    popFoot.hidden=!quotaMenu && (nav.hidden || !anyVisible);
    top.hidden=compact;
  }

  let previous='', sectionKey='';
  function section() {
    preferenceStatus.hidden=category==='privacy' || category==='updates';
    updates?.section();privacy?.section();
    moduleTitle.textContent=modules[category][0];
    advanced.hidden=category!=='display' || !controls.has('position');
    if (sectionKey!==category) panel.scrollTop=0;
    sectionKey=category;
    queueMicrotask(()=>{ applyItemFilter(); updateSectionReset(); });
  }
  function resetDesign(keepDraft) {
    updates?.reset();privacy?.reset(keepDraft);
    rich?.clear();
    previous=sectionKey='';
    panel.scrollTop=0; field.value=''; clearBtn.hidden=true; advanced.open=false;
    for (const [b,{badge}] of index) { b.hidden=false;badge.hidden=true;badge.textContent=''; }
    applyItemFilter();
    for (const control of controls.values()) delete control.parentElement.dataset.match;
    body.hidden=false; empty.hidden=true;
  }
  const detectTheme=()=>{
    const rgb=getComputedStyle(host).color.match(/\d+/g)?.slice(0,3).map(Number);
    const dark=rgb?.length===3 && rgb[0]+rgb[1]+rgb[2]>400;
    for (const el of [panel,hover,sideTip,notice]) el?.classList.toggle('dark',!!dark);
  };
  icon(refresh,'refresh'); icon(remove,'remove');
  function render(overview,ctx,model,title) {
    detectTheme();
    drawQuotaRing();
    const res=speedLabel.textContent && speedLabel.textContent!=='—'?(speedButton.classList.contains('estimating')?'≈88.8 tok/s':'88.8 tok/s'):'';
    if (res) speedLabel.dataset.reserve=measureText.dataset.reserve=res;
    else { delete speedLabel.dataset.reserve; delete measureText.dataset.reserve; }
    if (panel.hidden) {
      rich?.clear();
      ctxPop.hidden=blank.hidden=usageFold.hidden=popFoot.hidden=true;
      ctxRatio.textContent=ctxModelTag.textContent=crHit.tok.textContent=crNew.tok.textContent=crTotOut.textContent=crTotVal.textContent=meta.textContent='';
      meta.removeAttribute('title');
      return;
    }
    const key=editing?'settings':view;
    const compact=!editing && (view==='overview' || view==='speed' || view==='quota');
    if (compact) lastCompact=view;
    panel.dataset.compact=String(compact);
    panel.dataset.page=key;
    if (previous!==key) { panel.scrollTop=0; previous=key; }
    if (!back.querySelector('svg')) icon(back,kind==='settings'?'close':'back');
    copyBtn.hidden=editing || compact || !active() || !value;
    const compactTabs=[['overview',overviewTab],['speed',speedTab],['quota',quotaTab]].filter(([,b])=>!b.hidden);
    statsBack.hidden=view!=='stats' || !compactTabs.length;
    if (view==='stats' && compactTabs.length && !compactTabs.some(([k])=>k===lastCompact)) lastCompact=compactTabs[0][0];
    headBrand.querySelector('strong').textContent=view==='stats'?tr('会话统计与导出'):'DexGraft';
    meta.textContent=view==='stats'?(model || ''):'';
    meta.title=meta.textContent;
    syncMenuButtons(compact);
    renderContextPopover(overview && !editing,ctx,model,title);

    enhanceQuotas();
    const titles={overview:tr('上下文窗口'),speed:tr('输出速度'),quota:tr('账号额度'),stats:tr('会话统计'),settings:tr('设置')};
    panel.setAttribute('aria-label','DexGraft · '+(titles[key]||tr('上下文窗口')));
  }
  function quotaState() {
    if (panel.hidden || editing || view!=='quota') return;
    const opened=new Set([...limits.querySelectorAll('details[open]')].map(el=>el.dataset.period));
    const focused=limits.contains(root.activeElement)?root.activeElement.closest('details')?.dataset.period:null;
    return (fold,caption,reset)=>{
      const key=JSON.stringify([caption,reset]);
      fold.dataset.period=key;
      fold.open=opened.has(key);
      if (key===focused) fold.querySelector('summary').focus({preventScroll:true});
    };
  }
  return {dispose:()=>clearTimeout(copyTimer),render,section,syncMenuButtons,theme:detectTheme,reset:resetDesign,quotaState,enhanceQuotas,updates,privacy};
}
