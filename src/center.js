function priceText(usd,info,unit=false,currency=prefs.currency) {
  const yuan=currency!=='USD', rate=yuan?info?.fx:1;
  if(!Number.isFinite(usd)||usd<0||!Number.isFinite(rate)||rate<=0) return '—';
  const n=usd*rate, sign=yuan?'¥':'$';
  if(n>0 && n<.0001) return '<'+sign+'0.0001';
  return sign+n.toLocaleString(uiLocale,{minimumFractionDigits:2,maximumFractionDigits:unit||n>0&&n<.1?4:2});
}
function priceCoverage(c) {
  return tr`已计价 ${fmt(c.priced)} / ${fmt(c.count)} 次`;
}

function budgetProgress(t,pricing,period,prefs,limited=false) {
  if(!t.priced || !Number.isFinite(t.usd) || t.usd<0)return;
  const cost=unit=>{
    const rate=(unit||prefs.currency)==='CNY'?pricing?.fx:1;
    return Number.isFinite(rate) && rate>0 && Number.isFinite(t.usd*rate)?t.usd*rate:null;
  };
  const amount=cost(prefs.budgetCurrency),monthly=cost(prefs.subFeeCurrency);
  const cycle=({today:'day',week:'week',7:'week',month:'month',30:'month'})[period];
  const limit=Number(prefs.budgetAmount),fee=Number(prefs.subFee);
  const budget=prefs.budgetEnabled && cycle && cycle===prefs.budgetPeriod && limit>0;
  const subscription=cycle==='month' && fee>0;
  if((budget || subscription) && !(budget && amount!=null || subscription && monthly!=null))return;
  const progress=budget && amount!=null?100*amount/limit:null;
  const multiple=subscription && monthly>0?monthly/fee:null;
  return {progress,multiple,partial:limited || t.priced<t.count,limit,cycle,rolling:period==='7'||period==='30'};
}

function alertPeriod({cycle,rolling},at){
  if(rolling)return null;
  const d=new Date(at);
  if(cycle==='week')d.setDate(d.getDate()-(d.getDay()+6)%7);
  const pad=n=>String(n).padStart(2,'0');
  return d.getFullYear()+'-'+pad(d.getMonth()+1)+(cycle==='month'?'':'-'+pad(d.getDate()));
}

// The visible overview owns one temporary scan. Never request it from a popover.
function createCenter() {
  const extended=options.overviewRanges===true;
  // Initial load has no report yet. Older adapters can lack the pricing controls.
  const hasPricing=Array.isArray(options.choices.currency) && Object.hasOwn(options.defaults,'priceUpdates');
  const startSource=()=>policy.history?'device':'thread';
  const agents=typeof createAgentOverview==='function'?createAgentOverview(load,()=>{
    if (!policy.history || !prefs.includeAgents || !prefs.localStats || !id || kind!=='composer') return;
    switchTo('stats',true);
    localUI.openAgents();
  }):null;
  let page='', origin='', previous='overview', source=startSource(), serial=0, requested=0, scan=0, report, binding=-1;
  const preferred=()=>extended && options.choices.overviewPeriod?.includes(prefs.overviewPeriod)?prefs.overviewPeriod:'7';
  let model='',effort='',metric='total',period=preferred(),from='',to='',draft=[];
  let priceTimer,mixBy='agent',restoreScroll,indexTicket=0,indexSerial=0;
  function indexRequest(){
    const req=request();
    return req?.scope==='thread' && req.includeAgents && id && !document.hidden?indexTicket:0;
  }
  let expandedInfo;
  function explain(heading,body,key,label,text) {
    const {button}=infoDisclosure(heading,body,label,text,{open:expandedInfo.has(key),title:label});
    button.dataset.opt=key;
  }
  function verifyIndex(parent){
    const s=report?.agentIndex;
    if(!s || !policy.history || !prefs.includeAgents || source!=='thread' || !id)return;
    const line=element(parent,'div','hub-copy hub-index');
    if(s.state==='available'){
      const check=btn(line,'hub-link',tr('核对已知子智能体'),()=>{
        if(!check.isConnected || !check.checkVisibility() || !request() || document.hidden)return;
        indexTicket=++indexSerial;
        check.disabled=true;
        notifyRunner();
      });
      check.dataset.opt='verify-tree';
    }else if(s.state==='verified'){
      line.textContent=tr`官方索引匹配 ${fmt(s.matched)}/${fmt(s.known)}`;
      const details=[s.nested?tr`嵌套 ${fmt(s.nested)}`:'',s.archived?tr`归档 ${fmt(s.archived)}`:''].filter(Boolean);
      if(details.length)explain(line,line,'index-info',tr('索引明细'),details.join(' · '));
    }else line.textContent=s.state==='pending'?tr('正在核对索引…'):tr('索引不可用，沿用本机统计');
  }
  // Only the controller can confirm that an anonymous project mapping still applies.
  let project=null,projectReset=false,projectFocus;
  function dropProject(){
    project=null;projectReset=false;projectFocus=null;
  }
  function selectableProjects(){
    return extended && source==='device' && policy.history && Number.isSafeInteger(report?.projectSnapshot) &&
      report.projectSnapshot>0 && report.projects?.length?report.projects:null;
  }
  function chooseProject(next,target){
    const choices=selectableProjects();
    if(!request() || !choices || document.hidden || !target.checkVisibility() || !home.contains(target) ||
        target.disabled || next && !choices.some(p=>p.id===next) || next===(project?.id||''))return;
    project=next?{id:next,snapshot:report.projectSnapshot}:null;
    projectReset=false;
    lastDevice=undefined;
    load(false,false);
    focusFilter('project');
  }
  let pricesOpen=false,reprice=0,force=false,updating=false,lastDevice,wake;
  let compareOrigin;
  let modelMetric='total',opener,compactSource,homeScroll=0,tariffScroll=0,drill,heatKey;
  let comparing=false,filtersOpen=false,distribution='models';
  const comparable=()=>options.comparePeriods && ['today','yesterday','24h','3','7','week','30','custom','month'].includes(period);
  // A single, bounded preview. The renderer never stores raw scans or identifiers.
  const cacheKey=()=>[epoch,source,period,period==='custom'?from:'',period==='custom'?to:'',
    policy.history,!!prefs.includeAgents,project?.snapshot,project?.id].join('|');
  function preview() {
    if (!extended || !lastDevice || lastDevice.key!==cacheKey() || Date.now()-lastDevice.at>=60000 ||
        dayKey(new Date(lastDevice.data.at))!==dayKey(new Date())) return;
    return lastDevice.data;
  }
  // An inactive Hub tab can keep a completed scan briefly, never initiate one.
  const paused=()=>page && page!=='home' && active() && prefs.localStats && binding===epoch &&
    policy.history && scan && preview()?scan:0;
  const returnTarget=()=>origin==='rail'?rail.button():opener||target;
  function wait(ticket,price,ms) {
    wake?.(false);
    const current=request();
    if(ticket!==(current?.ticket||0)||price!==(current?.reprice||0))return true;
    return new Promise(resolve=>{
      const timer=setTimeout(()=>wake(false),ms);
      wake=changed=>{clearTimeout(timer);wake=null;resolve(changed);};
    });
  }
  const cacheRows=content.querySelector('.pt-cache-rows');
  const costLine=options.choices.currency && cacheRows?element(cacheRows,'div','pt-api-cost'):null;
  function renderEstimate() {
    if (!costLine) return;
    const p=value?.pricing, scope=design.contextScope();
    const current=p?.scope===scope;
    const c=current?p.cost:p?.contextCosts?.[scope];
    costLine.hidden=panel.hidden || !active() || !prefs.localStats || !prefs.usage ||
      cacheRows.parentElement.hidden || !value?.[scope] || !c;
    if (costLine.hidden) {costLine.replaceChildren();costLine.title='';return;}
    const partial=(current?p.partial:c.partial) || c.priced<c.count;
    const price=priceText(c.usd,p);
    const label=({thread:tr('会话'),turn:tr('本轮'),last:tr('本次')})[scope]+tr(' API 估算')+(partial && c.priced?tr(' · 部分'):'');
    const title=priceCoverage(c)+tr(' · OpenAI 标准价 · 非实际账单。展开用量概览查看价格与汇率。');
    if(costLine.title===title && costLine.textContent===label+price) return;
    costLine.replaceChildren();
    element(costLine,'span',null,label);
    element(costLine,'strong',null,price);
    costLine.title=title;
  }
  const opened=()=>!!page;
  let hasRelease=false;
  const requestsEnabled=()=>active() && prefs.localStats && prefs.usage && !options.blocked;
  function shortcuts(){
    // Re-read the current surface on activation. A menu may have been
    // opened on a main chat immediately before navigation or revocation.
    reconcile();
    if(opened() || !alive || !rail.button() || document.hidden || api.closing() || hostModal()) return;
    const unavailable=!policy.reviewed?[tr('待确认'),tr('请先检查隐私设置')]:!active()?[tr('未开启'),tr('请先启用统计')]:null;
    const feature=[tr('未开启'),tr('请先在设置中开启此功能')];
    const editor=kind!=='composer'?[tr('仅会话页'),tr('请先打开 Codex 主界面')]:null;
    const chat=unavailable || editor || (!id || !composerHasContent) && [tr('仅会话页'),tr('请先打开有内容的本地主对话')];
    const requestReason=options.blocked && [tr('待确认'),tr('无法识别配置，已停止读取数据。请检查 .runtime 下的偏好文件。')] ||
      unavailable || design.privacy?.request() && [tr('待确认'),tr('请等待隐私操作完成')] ||
      !requestsEnabled() && [tr('未开启'),tr('请在「功能」中开启「启用统计」「用量概览与明细」和「Token 与缓存」。')] ||
      !policy.history && (editor || !id || !host.isConnected) &&
        [tr('仅会话页'),tr('请打开本地对话，或在「隐私与数据」中允许跨会话读取。')];
    return [
      ['home',names.home,unavailable || !prefs.localStats && feature],
      ...(design.requests?[['requests',names.requests,requestReason]]:[]),
      ['stats',sessionTitle(),unavailable || editor ||
        !id && [tr('仅会话页'),tr('请先打开本地对话')] || !firstMode() && feature],
      ['quota',names.quota,unavailable || editor || !prefs.quota && feature],
      ['summary',tr('复制会话摘要'),chat || !value && [tr('待确认'),tr('等待当前会话数据')]],
      ['compact',tr('复制 /compact'),chat],
      ['settings',names.settings]
    ];
  }
  async function copyFromRail(event,key) {
    if(!event.isTrusted || !shortcuts()?.some(([name,,reason])=>name===key && !reason))return;
    const binding=epoch;
    let copied=false;
    try {
      await navigator.clipboard.writeText(key==='compact'?'/compact':sessionBrief());
      copied=true;
    } catch {}
    if(alive && epoch===binding && active() && !document.hidden && host.isConnected && notice.showPopover)
      showNotice(copyNotice,copied?tr('已复制'):tr('无法访问剪贴板'),copied?'info':'warn');
  }
  const rail=createRailEntry((event,shortcut)=>{
    if(shortcut==='summary' || shortcut==='compact')return copyFromRail(event,shortcut);
    if (shortcut) return open(shortcut,true);
    if (!hasRelease || !policy.reviewed || !modules.updates)
      return opened()?close():open('home',true);
    if (page==='settings' && category==='updates' && !search?.value) return close();
    // Only a trusted rail activation navigates here. An incoming update never disrupts an open page.
    if (opened()) origin='rail';
    if (page==='settings') showPanel(true,true,true); // Clear any previous search, retaining privacy drafts.
    else open('settings',true);
    discardImport();
    category='updates';
    syncControls();
    design.updates.opened();
    categories.querySelector('[data-module=updates]').focus({preventScroll:true});
  },shortcuts,()=>epoch);
  const dock=element(panel,'header','hub-head');
  panel.prepend(dock);
  dock.hidden=true;
  const inner=element(dock,'div','hub-inner');
  const paths={
    brand:'M3 6h5m4 0h9M3 12h12m4 0h2M3 18h7m4 0h7M8 4v4m7 2v4m-5 2v4',
    home:'M4 20v-7m8 7V4m8 16V9',
    requests:'M6 4h12q2 0 2 2v12q0 2-2 2H6q-2 0-2-2V6q0-2 2-2ZM8 9h8M8 13h8M8 17h4',
    stats:'M5 18H3V7q0-3 3-3h12q3 0 3 3v8q0 3-3 3h-7l-5 3v-3ZM8 9h8m-8 4h5',
    quota:'M4 18a10 10 0 1 1 16 0ZM12 14l5-6M10.5 15a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0',
    settings:'M3 7h4m5 0h9M3 17h9m5 0h4M7 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M12 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
    close:'M6 6l12 12M6 18 18 6',refresh:'M19 11a7.4 7.4 0 1 0-1.5 6.1M19 5v6h-6',
    count:'M3 15h11l-5 5M21 9H10l5-5',total:'M3 7l9-5 9 5-9 5zM3 12l9 5 9-5M3 17l9 5 9-5',
    rate:'M5 17 19 7M9 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M19 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    back:'M20 12H4m7-7-7 7 7 7'
  };
  const ns='http://www.w3.org/2000/svg';
  function svg(parent,tag,attributes) {
    const node=document.createElementNS(ns,tag);
    for(const [k,v] of Object.entries(attributes)) node.setAttribute(k,String(v));
    parent.append(node);return node;
  }
  function icon(parent,k) {
    const el=svg(parent,'svg',{viewBox:'0 0 24 24',width:18,height:18,'aria-hidden':'true'});
    svg(el,'path',{d:paths[k],fill:'none',stroke:'currentColor','stroke-linecap':'round','stroke-linejoin':'round','stroke-width':1.7});
  }
  function btn(parent,cls,name,action,symbol) {
    const b=element(parent,'button',cls,symbol?null:name);
    if (symbol) {icon(b,symbol);b.title=name;b.setAttribute('aria-label',name);}
    b.onclick=e=>{if(e.isTrusted) action();};return b;
  }
  const ret=btn(inner,'hub-circle hub-return',tr('返回浮窗'),goBack,'back');
  const brand=element(inner,'div','hub-brand');
  const mark=element(brand,'span','hub-mark');
  if(typeof graftMark==='function') graftMark(mark);else icon(mark,'brand');
  element(brand,'strong',null,'DexGraft');
  const tabs=element(inner,'div','hub-tabs');
  navigateButtons(tabs,tr('DexGraft 页面'));
  const names={home:tr('概览'),...(design.requests?{requests:tr('请求记录')}:{}),
    stats:tr('当前会话'),quota:tr('账号额度'),settings:tr('设置')};
  const pages=new Map();
  function labelPage(b,name,shortName) {
    b.firstChild.textContent=name;
    b.querySelector('.hub-abbr').dataset.short=shortName;
    b.setAttribute('aria-label',name);
  }
  const condensed={requests:tr('请求'),stats:tr('会话'),quota:tr('额度')};
  for (const [key,name] of Object.entries(names)) {
    const b=btn(tabs,'hub-'+key,null,()=>switchTo(key,true));
    element(b,'span');
    element(b,'span','hub-abbr').setAttribute('aria-hidden','true');
    labelPage(b,name,condensed[key]||name);
    icon(b,key);
    pages.set(key,b);
  }
  const detail=pages.get('stats');
  function railHints() {
    return !prefs.hotkeys || !active() || options.blocked?'':[
      prefs.localStats?'\n'+names.home+' · Alt+Shift+G':'',
      prefs.quota?'\n'+names.quota+' · Alt+Shift+Q':''
    ].join('');
  }
  let lastHints='';
  function badge(show) {
    hasRelease=!!show;
    lastHints=railHints();
    rail.badge?.(show,lastHints);
    pages.get('settings').classList.toggle('pt-has-release',show);
  }
  const refresh=btn(inner,'hub-circle hub-refresh',tr('重新读取概览'),()=>load(false,true,true),'refresh');
  const dismiss=btn(inner,'hub-circle hub-dismiss',tr('关闭 DexGraft (Esc)'),close,'close');
  // Popover ::backdrop is not a reliable hit target. Keep a real top-layer
  // surface behind the Hub through pointerup, including a drag off the panel.
  const shade=element(root,'div','dg-shade');
  shade.setAttribute('popover','manual');
  shade.setAttribute('aria-hidden','true');
  for(const type of ['pointerdown','pointerup','mousedown','mouseup','click','contextmenu']){
    shade.addEventListener(type,e=>{
      e.preventDefault();
      e.stopPropagation();
      if(type==='click' && e.isTrusted && opened() && !hostModal())close();
    });
  }
  function cover(){
    if(!opened() || shade.matches(':popover-open'))return;
    if(panel.matches(':popover-open'))panel.hidePopover();
    shade.showPopover();
  }
  const leave=element(dock,'div','hub-leave');
  leave.hidden=true;
  leave.setAttribute('role','alert');
  element(leave,'span',null,tr('关闭将放弃尚未保存的设置。'));
  const stay=btn(leave,'hub-stay',tr('继续编辑'),()=>{
    const tab=categories.querySelector('.dg-unsaved');
    clearLeave();
    if(!tab)return;
    switchTo('settings');
    design.showCategory(tab.dataset.module);
  });
  let requestedExit,quotaOrigin;
  btn(leave,'hub-discard',tr('放弃草稿'),()=>{
    if(leave.hidden || !requestedExit || document.hidden || hostModal())return;
    const action=requestedExit;
    clearLeave();
    action();
  });
  function clearLeave(){
    requestedExit=null;
    leave.hidden=true;
  }
  function protectDraft(action){
    if(!categories.querySelector('.dg-unsaved'))return false;
    requestedExit=action;
    leave.hidden=false;
    stay.focus();
    return true;
  }
  const home=element(panel,'section','hub-overview');
  home.hidden=true;
  const exports=createOverviewExport(home);
  const statsTab=nav.querySelector('.stats-tab');
  if(statsTab) {
    statsTab.lastChild.textContent=tr('用量概览');
    statsTab.onclick=()=>open(prefs.localStats?'home':'stats');
  }
  const search=settings.querySelector('.pt-search input');
  let sessionMode='',watchingMotion=false;
  const sessionRow=element(content,'div','hub-session-row');
  const sessionTabs=element(sessionRow,'div','hub-tabs hub-session-tabs');
  const motion=element(content,'section','hub-motion');
  content.querySelector('.pt-top').after(sessionRow,motion);
  const compression=content.querySelector('.pt-compression'),logAfter=compression?.nextSibling;
  const logParent=compression?.parentNode,speedAfter=speedDetails.nextSibling;
  sessionRow.hidden=motion.hidden=true;
  const motionAvailable=()=>!!(id && composerHasContent && kind==='composer' &&
    (prefs.speed || compactUI && prefs.compaction));
  const available=key=>key==='usage'?prefs.localStats:key==='model'?prefs.modelCache:motionAvailable();
  const firstMode=()=>prefs.localStats?'usage':prefs.modelCache?'model':motionAvailable()?'motion':'';
  const sessionTitle=()=>firstMode()==='model'?tr('模型对比'):tr('当前会话');
  const sessionView=key=>page==='stats' && view==='stats' && active() && !editing && !panel.hidden &&
    sessionMode===key && available(key);
  function sessionAction(node){
    reconcile();
    return page==='stats' && active() && kind==='composer' && !!id && !editing && !panel.hidden &&
      !api.closing() && !hostModal() && !document.hidden && !design.privacy?.request() &&
      sessionRow.contains(node) && !node.disabled && visible(node) && node.checkVisibility();
  }
  function chooseMode(key){
    if(sessionMode===key || !available(key))return;
    sessionMode=key;
    panel.scrollTop=0;
    draw();
    notifyRunner();
  }
  navigateButtons(sessionTabs,tr('当前会话'));
  for(const [key,title] of [['usage',tr('用量明细')],['model',tr('模型切换')],['motion',tr('压缩与速度')]]){
    const item=btn(sessionTabs,'',title,()=>{if(sessionAction(item))chooseMode(key);});
    item.dataset.opt='session-'+key;
  }
  const agentOption=element(sessionRow,'label','hub-agents',tr('包含子智能体'));
  element(agentOption,'span','hub-global',tr('全局'));
  const include=element(agentOption,'input');
  include.type='checkbox';
  include.dataset.opt='session-agents';
  include.setAttribute('role','switch');
  agentOption.title=tr('允许跨会话读取后，在上下文、速度、概览、明细和导出中纳入子智能体。');
  include.setAttribute('aria-description',agentOption.title);
  const canInclude=()=>sessionView('usage') && policy.history && !!agents && !options.blocked &&
    !content.querySelector('.pt-preview');
  agentOption.addEventListener('click',e=>{
    if(!e.isTrusted || !canInclude() || !sessionAction(include))e.preventDefault();
  },true);
  include.onchange=e=>{
    if(!e.isTrusted || !canInclude() || !sessionAction(include)){include.checked=prefs.includeAgents;return;}
    prefs.includeAgents=include.checked;
    if(value)delete value.localStats;
    localUI?.invalidateScope();
    changed();
  };
  const scope=element(motion,'div','hub-copy',tr('整轮速度和压缩仅统计本会话'));
  function prepareSession(){
    if(page==='stats' && !available(sessionMode))sessionMode=firstMode();
    const watching=!!sessionView('motion');
    if(watching!==watchingMotion){
      watchingMotion=watching;
      if(watching)document.addEventListener('visibilitychange',visibility);
      else document.removeEventListener('visibilitychange',visibility);
    }
    const show=watching && !document.hidden;
    if(show===motion.hidden){
      motion.hidden=!show;
      if(show){
        motion.append(speedDetails);
        if(compression){
          compression.removeAttribute('role');
          compression.removeAttribute('aria-labelledby');
          motion.append(compression);
        }
      }else{
        content.insertBefore(speedDetails,speedAfter);
        if(compression)logParent.insertBefore(compression,logAfter);
      }
    }
    if(show && compression)compression.hidden=!prefs.compaction;
    scope.hidden=!(prefs.speed && prefs.compaction);
    sessionRow.hidden=page!=='stats';
    if(sessionRow.hidden)return;
    let count=0;
    for(const button of sessionTabs.children){
      const key=button.dataset.opt.slice(8);
      button.hidden=!available(key);
      if(!button.hidden)count++;
      button.setAttribute('aria-pressed',String(sessionMode===key));
    }
    sessionTabs.hidden=count<2;
    agentOption.hidden=!policy.history || !agents || !sessionView('usage') || !!content.querySelector('.pt-preview');
    include.disabled=!canInclude();
    include.checked=!!prefs.includeAgents;
  }
  function focusMotion(log){
    if(!sessionView('motion'))return;
    const part=log?compression:speedDetails;
    if(!part || part.hidden)return;
    part.tabIndex=-1;
    part.focus({preventScroll:true});
    part.scrollIntoView({block:'nearest',behavior:'instant'});
  }
  function motionVisible(){
    return sessionView('motion') && !document.hidden && !options.blocked && !design.privacy?.request() &&
      host.isConnected && motion.checkVisibility() && !motion.hidden && panel.dataset.hub==='stats';
  }
  function visibility(){
    if(!alive || page!=='stats' || sessionMode!=='motion')return;
    contextTicket++;speedChildrenOpen=false;closeTiming();speedKey='';
    if(value?.childTicket)delete value.children;
    speedDetails.replaceChildren();
    draw();notifyRunner();
  }
  function reset() {
    quotaOrigin=null;
    clearLeave();
    if(shade.matches(':popover-open'))shade.hidePopover();
    if (!page) return;
    dropProject();
    modelMetric='total';mixBy='agent';indexTicket=0;comparing=filtersOpen=false;
    clearTimeout(priceTimer);
    exports.close();
    homeScroll=tariffScroll=scan=0;
    heatKey=drill=restoreScroll=undefined;
    if(source!=='device' || lastDevice?.data?.projectId) lastDevice=undefined;
    sessionMode='';
    page=origin='';prepareSession();opener=compactSource=null;compareOrigin=null;dock.hidden=home.hidden=true;
    report=undefined;requested=0;source=startSource();model=effort=from=to='';draft=[];metric='total';period=preferred();pricesOpen=false;
    wake?.(true);
    home.replaceChildren();panel.removeAttribute('data-hub');panel.removeAttribute('aria-modal');
    rail.button()?.setAttribute('aria-expanded','false');
    if (host.hasAttribute('data-pt-detached')) {host.remove();host.removeAttribute('data-pt-detached');}
  }
  const finishClose=()=>closePanel(returnTarget() || triggers.find(visible));
  function close() {
    if(!protectDraft(finishClose))finishClose();
  }
  function goBack() {
    if(quotaOrigin)return switchTo('quota');
    if (origin==='rail'||kind!=='composer') return close();
    if(!protectDraft(restoreCompact))restoreCompact();
  }
  function restoreCompact() {
    view=previous;
    const restore=compareOrigin===epoch;
    const source=compactSource?.epoch===epoch?compactSource.button:null;
    showPanel(true,false);
    const link=restore?panel.querySelector(view==='speed'?'.pt-speed-switch[data-point=switch]':'.pt-cache-compare'):source;
    (link?.checkVisibility?.()?link:configure.checkVisibility()?configure:panel).focus({preventScroll:!restore});
  }
  function escape(e) {
    if(!leave.hidden){clearLeave();dismiss.focus();e.stopPropagation();e.preventDefault();return;}
    if(dismissExport(e)) {e.stopPropagation();e.preventDefault();return;}
    if(e.isTrusted && localUI?.dismissTrend?.(e)){e.stopPropagation();e.preventDefault();return;}
    if(filtersOpen && page==='home' && e.isTrusted) {
      const toggle=home.querySelector('[data-opt=toggle-filters]');
      if(toggle?.checkVisibility() && e.composedPath().some(n=>n===toggle || n.id==='hub-secondary')){
        setFiltersOpen(toggle,false);
        toggle.focus({preventScroll:true});
        e.stopPropagation();e.preventDefault();return;
      }
    }
    if (e.composedPath().includes(search) && search.value) return;
    if (page==='requests' && e.isTrusted) {
      if(e.composedPath().some(n=>n?.matches?.('input.rq-search') && n.value))return;
      if(design.requests?.dismiss(e)){e.stopPropagation();e.preventDefault();return;}
    }
    e.stopPropagation();e.preventDefault();
    if(quotaOrigin && e.isTrusted)return goBack();
    close();
  }
  function place() {
    const z=panel.currentCSSZoom||1,w=document.documentElement.clientWidth/z,h=document.documentElement.clientHeight/z;
    const width=Math.min(1160,Math.max(1,w-(w<620?12:48)));
    const height=Math.min(1080,Math.max(1,h-(h<570?12:Math.min(48,h*.055))));
    const round=n=>Math.round(n*100)/100+'px';
    const styles={width:round(width),height:round(height),maxHeight:'none',maxWidth:'none',left:round((w-width)/2),top:round((h-height)/2)};
    const resized=panel.style.width!==styles.width;
    for (const [key,v] of Object.entries(styles)) if (panel.style[key]!==v) panel.style[key]=v;
    if(resized && !home.hidden)syncPeak();
  }
  function openModelCache() {
    if (!active() || !id || !prefs.modelCache || !modelUI || !value?.modelCache?.changes?.length) return;
    if(page==='stats')chooseMode('model');
    else {
      compareOrigin=epoch;
      open('stats',false,null,'model');
    }
    const box=modelUI.openCompare();
    if (!box) return;
    const top=box.getBoundingClientRect().top-dock.getBoundingClientRect().bottom;
    panel.scrollBy({top:top/(panel.currentCSSZoom||1)-8,
      behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  }
  function open(next,viaRail=false,button=null,mode='') {
    if(!page) {
      compactSource=button?{button,epoch}:null;
      opener=target;previous=view;origin=viaRail?'rail':'popover';period=preferred();
    }
    if(!host.isConnected) {
      host.setAttribute('data-pt-detached','');document.body.append(host);
    }
    switchTo(next,false,mode);
  }
  function switchTo(next,focusTab=false,mode='') {
    if(!policy.reviewed) next='settings';
    // A pending privacy change can reset the reader and its scope.
    if(next==='requests' && design.privacy?.request()) return;
    if (page===next) {
      if(page==='stats' && mode)chooseMode(mode);
      panel.scrollTop=0;return;
    }
    if (page==='home') {
      indexTicket=0;
      homeScroll=panel.scrollTop;
      tariffScroll=home.querySelector('.hub-tariffs')?.scrollTop||0;
      clearTimeout(priceTimer);
      exports.close();
      requested=0;report=undefined;home.replaceChildren();
      wake?.(true);
    }
    clearLeave();
    const resume=next==='quota'&&quotaOrigin?.epoch===epoch?quotaOrigin.restore:null;
    if(next!=='settings')quotaOrigin=null;
    page=next;
    sessionMode=next==='stats'?(mode||firstMode()):'';
    view=next==='stats'||next==='quota'?next:'overview';
    showPanel(true,next==='settings',true);
    if(next==='requests' && page===next) design.requests.open();
    panel.scrollTop=next==='home'?homeScroll:0;
    (focusTab&&!pages.get(next).hidden?pages.get(next):panel).focus({preventScroll:true});
    resume?.();
  }
  function load(clear=true,rescan=true,refresh=false) {
    indexTicket=0;
    if(clear) { dropProject();distribution='models';model=effort='';heatKey=drill=restoreScroll=undefined; }
    requested=++serial;binding=epoch;
    if(rescan) {scan=requested;reprice=0;force=refresh;}
    if(!refresh) report=preview();
    if(!report) lastDevice=undefined;
    updating=!!report;
    wake?.(true);
    paint();
  }
  function request() {
    if(page!=='home'||panel.hidden||!active()||!prefs.localStats||!requested||binding!==epoch) return null;
    return {scope:source,ticket:requested,scan,period,force,...(agents?{includeAgents:policy.history&&prefs.includeAgents}:{}),
      ...(project && policy.history && source==='device'?{projectId:project.id,projectSnapshot:project.snapshot}:{}),
      ...(comparing && comparable()?{compare:true}:{}),
      ...(period==='custom'?{from,to}:{}),...(reprice?{reprice}:{})};
  }
  function deliver(n,data,t) {
    if (t!==epoch||!request()||n!==requested) return false;
    if(project && data?.projectSnapshot===project.snapshot && !data.projectId)return false;
    if(data?.projectId && (data.projectId!==project?.id || data.projectSnapshot!==project.snapshot ||
        !data.projects?.some(p=>p.id===project.id)))return false;
    const reset=!!project && !data?.projectId;
    if(reset){project=null;projectReset=true;}
    const newScan=report?.projectSnapshot!==data?.projectSnapshot;
    const restoreProject=projectFocus && root.activeElement===projectFocus;
    projectFocus=null;
    const unchanged=!reset && report && data && sameOverview(report,data);
    report=data;updating=false;
    lastDevice=extended && data?.grain && period!=='cycle' && !data.stale?
      {data,key:cacheKey(),at:Date.now()}:undefined;
    if(unchanged) {
      updateTime();
      if(prefs.budgetEnabled && report.pricing)notifyBudget(budgetProgress(sum(selectedRows(report.rows)),report.pricing,period,prefs,report.limited));
    }
    else paint(!reset && !newScan,newScan);
    if(restoreProject && selectableProjects())focusFilter('project');
    return true;
  }
  // Ignore the clock alone. Compare all projected aggregates, coverage, price
  // metadata and boundaries that affect visible buckets or expiry.
  function sameOverview(a,b) {
    if(!a.grain || a.grain!==b.grain || a.rows.length!==b.rows.length) return false;
    const edge=ms=>{
      const date=new Date(ms);
      return dayKey(date)+'/'+date.getHours()+'/'+Math.floor(date.getMinutes()/15);
    };
    if(edge(a.start)!==edge(b.start) || edge(a.end-1)!==edge(b.end-1)) return false;
    for(const key of Object.keys({...a,...b})) {
      if(!['rows','at','start','end','pricing','agentIndex','previous','projects','byProject'].includes(key) && a[key]!==b[key]) return false;
    }
    if(JSON.stringify(a.agentIndex)!==JSON.stringify(b.agentIndex))return false;
    if(JSON.stringify(a.pricing)!==JSON.stringify(b.pricing)) return false;
    const equal=(l,r)=>l===r || !!(l && r && Object.keys(l).length===Object.keys(r).length &&
      Object.keys(l).every(k=>k==='cost'?equal(l[k],r[k]):l[k]===r[k]));
    if(JSON.stringify(a.projects)!==JSON.stringify(b.projects) ||
       (a.byProject?.length??0)!==(b.byProject?.length??0) ||
       a.byProject?.some((r,i)=>!equal(r,b.byProject[i])))return false;
    const x=a.previous,y=b.previous;
    if(x||y){
      if(!x||!y||x.limited!==y.limited||x.rows.length!==y.rows.length||
          x.excluded!==y.excluded||x.conflicts!==y.conflicts||x.unplaced!==y.unplaced||
          Math.floor(x.start/60000)!==Math.floor(y.start/60000) ||
          Math.floor((x.end-1)/60000)!==Math.floor((y.end-1)/60000)||
          !x.rows.every((r,i)=>equal(r,y.rows[i])))return false;
    }
    return a.rows.every((row,i)=>equal(row,b.rows[i]));
  }
  function render() {
    if(!active() || !prefs.localStats || lastDevice && !preview()) lastDevice=undefined;
    renderEstimate();
    if (lastHints!==railHints()) badge(hasRelease);
    host.dataset.tone=prefs.indicatorTone;
    host.dataset.density=prefs.density;
    host.dataset.accent=prefs.accentTheme;
    host.toggleAttribute('data-pt-warn',(occupancy(value?.context)??-1)>=Number(prefs.warn));
    if (statsTab) {
      const label=prefs.localStats?tr('用量概览'):tr('模型对比');
      if (statsTab.lastChild?.nodeType===3) statsTab.lastChild.textContent=label;
    }
    if(!page) return;
    if(!leave.hidden && !categories.querySelector('.dg-unsaved'))clearLeave();
    const showRequests=requestsEnabled();
    if (design.requests) pages.get('requests').hidden=!showRequests;
    if (page==='requests' && !showRequests) return switchTo('settings');
    if (page==='stats' && (!active() || !firstMode()) ||
        page==='quota' && (!active()||!prefs.quota)) return switchTo('home');
    const enabled=active() && kind==='composer';
    // The existing model-only view still owns this slot if stats are off.
    detail.hidden=!enabled || !firstMode();
    const name=sessionTitle();
    if(names.stats!==name) {
      names.stats=name;
      labelPage(detail,name,name===tr('当前会话')?condensed.stats:tr('模型'));
    }
    detail.title=prefs.localStats?tr('查看当前会话的全部统计，单独筛选或导出'):name;
    pages.get('quota').hidden=!enabled || !prefs.quota;
    for(const [key,b] of pages) b.setAttribute('aria-pressed',String(page===key));
    if(!enabled || !prefs.quota || quotaOrigin?.epoch!==epoch)quotaOrigin=null;
    dock.hidden=false; ret.hidden=origin==='rail'&&!quotaOrigin||!policy.reviewed;
    ret.title=quotaOrigin?tr('返回账号额度'):tr('返回浮窗');
    ret.setAttribute('aria-label',ret.title);
    tabs.hidden=!policy.reviewed;
    rail.button()?.setAttribute('aria-expanded',String(origin==='rail'));
    panel.dataset.hub=page;
    panel.setAttribute('aria-modal','true');
    if (origin==='rail') for (const b of triggers) b.setAttribute('aria-expanded','false');
    panel.dataset.compact='false';
    panel.setAttribute('aria-label','DexGraft · '+names[page]);
    home.hidden=page!=='home';
    content.hidden=!['stats','quota'].includes(page);
    settings.hidden=page!=='settings';
    refresh.hidden=home.hidden || !active() || !prefs.localStats;
    if (page==='settings') back.hidden=origin==='rail';
    if (!home.hidden) {
      if (epoch!==binding) {
        forget();
        source=startSource();model=effort='';
      }
      if(!active()||!prefs.localStats) {forget();paint();}
      else if(!requested) {
        const resume=scan && preview();
        if(resume) {force=false;reprice=0;}
        load(false,!resume);
      }
    }
  }
  const dayKey=d=>[d.getFullYear(),String(1+d.getMonth()).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  function offset(at,n) {
    const d=new Date(at);
    d.setDate(d.getDate()+n);
    return dayKey(d);
  }
  function bounds() {
    if(report?.grain) return [dayKey(new Date(report.start)),dayKey(new Date(report.end-1))];
    const at=new Date(report?.at||Date.now());
    const n=period==='week'?(at.getDay()+6)%7:period==='yesterday'?1:(Number(period)-1||0);
    return [offset(at,-n),offset(at,period==='yesterday'?-1:0)];
  }
  function filterButtons(filters,key,title,items,current,change) {
    const group=element(filters,'div','hub-tabs hub-'+key+'s');
    navigateButtons(group,title);
    for(const [value,label] of items) {
      const button=btn(group,'',label,()=>{
        if(current!==value && request() && !document.hidden && button.isConnected && button.checkVisibility())change(value);
      });
      button.dataset.opt=key+'-'+value;
      button.setAttribute('aria-pressed',String(value===current));
    }
    return group;
  }
  function timeFilter(filters) {
    const quick=[['today',tr('今天')],['7',tr('7 天')]];
    if(extended)quick.push(['30',tr('30 天')]);
    const others=[['week',tr('本周')],['month',tr('本月')],['yesterday',tr('昨天')],['24h',tr('最近 24 小时')],
      ['3',tr('近 3 天')],['cycle',tr('本轮周限额')],['all',tr('全部时间')],['custom',tr('自定义日期')]];
    const items=extended?others:others.filter(([k])=>['week','yesterday','3'].includes(k));
    const group=filterButtons(filters,'period',tr('统计时段'),quick,period,selectPeriod);
    const activeKey=items.some(([key])=>key===period)?period:'';
    const more=pickOne(group,tr('更多时段'),activeKey,[['',tr('更多')],...items],selectPeriod,'days');
    more.options[0].disabled=true;
    more.classList.toggle('hub-current',!!activeKey);
    function selectPeriod(v) {
      if(!v || v===period || !request() || document.hidden || !group.isConnected || !group.checkVisibility())return;
      if(v==='custom') {
        if (!from) [from,to]=bounds();
        draft=[from,to];
      }
      drill=heatKey=restoreScroll=undefined;period=v;
      if(!options.blocked && extended && options.choices.overviewPeriod?.includes(v) && v!==prefs.overviewPeriod) {
        prefs.overviewPeriod=v;
        changed();
      }
      if(extended) load(false,false);else paint();
    }
  }
  function setFiltersOpen(button,open) {
    filtersOpen=open;
    button.setAttribute('aria-expanded',String(open));
  }
  function focusFilter(key) {
    const field=home.querySelector('[data-opt='+key+']');
    const toggle=home.querySelector('[data-opt=toggle-filters]');
    const fallback=toggle?.checkVisibility()?toggle:home.querySelector('[data-opt=model]');
    const target=field?.checkVisibility()?field:fallback;
    target?.focus({preventScroll:true});
    if(key==='project' && !field)projectFocus=target;
  }
  function toolbar(filters) {
    if(policy.history){
      filterButtons(filters,'scope',tr('统计来源'),[['device',tr('本机')],['thread',tr('当前会话')]],source,v=>{
        if(policy.history){source=v;load();}
      });
    }else element(filters,'span','hub-fixed-scope',tr('当前会话')).dataset.opt='scope';
    timeFilter(filters);
    const toggle=btn(filters,'hub-filter-toggle',tr('筛选'),()=>setFiltersOpen(toggle,!filtersOpen));
    toggle.dataset.opt='toggle-filters';
    const secondary=element(filters,'div','hub-secondary');
    secondary.id='hub-secondary';
    toggle.setAttribute('aria-controls',secondary.id);
    setFiltersOpen(toggle,filtersOpen);
    return secondary;
  }
  function customDates(parent) {
    const wrap=element(parent,'div','hub-custom'), fields=[],steps=[];
    const today=dayKey(new Date());
    for(const [i,name] of [tr('起始日期'),tr('结束日期')].entries()){
      if(i) element(wrap,'span',null,tr('至'));
      const el=element(wrap,'input');
      el.type='date';el.min='1000-01-01';el.max=today;el.required=true;
      el.value=draft[i];el.dataset.opt=i?'to':'from';el.setAttribute('aria-label',name);
      el.oninput=()=>{draft[i]=el.value;syncSteps();};
      el.onkeydown=e=>{if(e.key==='Enter'&&e.isTrusted){e.stopPropagation();apply();}};
      fields.push(el);
    }
    function apply(){
      if(!fields.every(el=>el.reportValidity())) return;
      drill=heatKey=restoreScroll=undefined;
      [from,to]=draft=fields.map(el=>el.value).sort();
      load(false,false);
    }
    const actions=element(wrap,'div','hub-date-actions');
    // Move by one local calendar day. Do not skip gaps, cross the parent
    // range of a drill-down or silently replace edited date fields.
    function syncSteps(){
      for(const [button,date] of steps)button.disabled=!validDay(date)||
        !!drill&&(date<drill.first||date>drill.last)||fields.some(el=>el.value!==from);
    }
    function step(delta,name,key){
      if(!extended||from!==to)return;
      const date=offset(new Date(from+'T12:00:00'),delta);
      const button=btn(actions,'',name,()=>{
        syncSteps();
        if(!button.disabled&&button.checkVisibility()&&home.contains(button))openDay(date);
      });
      button.dataset.opt=key;
      steps.push([button,date]);
    }
    step(-1,tr('前一天'),'prev-day');
    btn(actions,'hub-link',tr('应用'),apply).dataset.opt='apply';
    step(1,tr('后一天'),'next-day');
    syncSteps();
  }
  function pickOne(parent,name,activeKey,items,change,key) {
    const select=element(parent,'select','hub-filter');select.dataset.opt=key;
    select.setAttribute('aria-label',name);
    for(const [k,v] of items) element(select,'option',null,v).value=k;
    select.value=activeKey;
    select.onchange=e=>{if(e.isTrusted) change(select.value);};
    return select;
  }
  const percentage=n=>Number.isFinite(n)?Number(n.toFixed(1))+'%':'—';
  const coveragePercent=n=>n>=99.95?'<100%':percentage(n);
  const sum=overviewSum;
  // A fresh report may arrive while the export preview hides the overview.
  // Observe the two permanent containers, never individual rows or cards.
  // The request table follows header wraps and font/zoom changes.
  const sparks=new WeakMap(),sparkSize=new ResizeObserver(entries=>{
    for(const {target} of entries){
      if(target===home)drawSparks();
      else if(!dock.hidden)panel.style.setProperty('--hub-header',dock.offsetHeight+'px');
    }
  });
  sparkSize.observe(home);
  sparkSize.observe(dock);
  function drawSparks(){
    for(const wrap of home.querySelectorAll('.hub-spark'))sparks.get(wrap)?.(wrap.clientWidth);
  }
  // Every chart in one report has the same time axis. Keep keyboard position
  // independent from a temporary pointer preview, even across adjacent cards.
  function chartCursor() {
    const readers=[];
    let pinned,displayed;
    const show=i=>{
      if(displayed===i)return;
      displayed=i;
      for(const read of readers)read(i);
    };
    return {readers,show,pin(i){pinned=i;show(i);},restore(){show(pinned);}};
  }
  function chart(parent,points,cursor,key,title,rate) {
    const vals=points.map(p=>p.t.count?p.t[key]:null), samples=vals.filter(Number.isFinite);
    if(!samples.length) return;
    const peak=Math.max(...samples);
    let lo=0,hi=peak||1;
    if(key==='rate') {
      const min=Math.min(...samples),span=Math.max(10,(peak-min)*1.2);
      lo=Math.max(0,Math.min(100-span,(peak+min-span)/2));
      hi=Math.min(100,lo+span);
    }
    const wrap=element(parent,'div','hub-spark');
    const value=key==='rate'?percentage:key==='usd'?v=>priceText(v,report.pricing):short;
    wrap.setAttribute('aria-label',title+' · '+tr('峰值')+' '+value(peak));
    wrap.tabIndex=0;
    wrap.dataset.opt='spark-'+key;
    wrap.setAttribute('role','slider');
    wrap.setAttribute('aria-valuemin','1');
    wrap.setAttribute('aria-valuemax',String(vals.length));
    // Only drawing is sampled. Pointer and keyboard use the original slots,
    // including gaps, real zeros and partial prices.
    const card=parent.closest('.hub-card');
    const read=element(card.querySelector('.hub-label'),'span','hub-spark-value');
    read.setAttribute('aria-hidden','true');
    const time=element(read,'span','hub-spark-time');
    const stamp=element(time,'span');
    element(time,'span','hub-spark-sep',' · ');
    const amount=element(read,'span','hub-spark-amount');
    const marker=element(wrap,'span','hub-spark-marker');
    let index,focusedIndex;
    function seek(i){
      if(i==null){read.hidden=marker.hidden=true;return;}
      index=Math.max(0,Math.min(vals.length-1,i));
      const v=vals[index],{t,k}=points[index];
      const label=!t.count?tr('当前筛选下无记录'):!Number.isFinite(v)?'—':
        key==='rate'?percentage(v):key==='usd'?priceText(v,report.pricing,true)+(t.priced<t.count?tr(' · 部分'):''):fmt(v);
      stamp.textContent=k;
      amount.textContent=label;
      amount.toggleAttribute('data-long',label.length>12);
      wrap.setAttribute('aria-valuenow',String(index+1));
      wrap.setAttribute('aria-valuetext',read.textContent);
      marker.style.left=(vals.length===1?50:index*100/(vals.length-1))+'%';
      marker.toggleAttribute('data-point',Number.isFinite(v));
      if(Number.isFinite(v))marker.style.setProperty('--at',y(v)/.36+'%');
      read.hidden=marker.hidden=false;
    }
    cursor.readers.push(seek);
    function inspect(e) {
      const rect=wrap.getBoundingClientRect();
      if(rect.width)cursor.show(Math.round((e.clientX-rect.left)/rect.width*(vals.length-1)));
    }
    wrap.onpointermove=inspect;
    wrap.onpointerdown=e=>{
      if(e.button!==0 || !e.isTrusted)return;
      inspect(e);
      if(wrap.matches(':focus')){focusedIndex=index;cursor.pin(index);}
    };
    wrap.onkeydown=e=>{
      if(!e.isTrusted || e.isComposing || e.ctrlKey || e.altKey || e.metaKey)return;
      const at=focusedIndex??index;
      const next={Home:0,End:vals.length-1,ArrowRight:at+1,ArrowLeft:at-1,ArrowUp:at+1,ArrowDown:at-1}[e.key];
      if(Number.isInteger(next)){e.preventDefault();cursor.pin(next);focusedIndex=index;}
    };
    wrap.onfocus=()=>{focusedIndex=index;cursor.pin(index);};
    wrap.onblur=()=>{focusedIndex=null;cursor.pin();};
    wrap.onpointerleave=wrap.onpointercancel=cursor.restore;
    const y=v=>34-(v-lo)/(hi-lo)*31;
    seek(vals.length-1);
    read.hidden=marker.hidden=true;
    const s=svg(wrap,'svg',{viewBox:'0 0 250 36',preserveAspectRatio:'none','aria-hidden':'true'});
    const gradient=svg(svg(s,'defs',{}),'linearGradient',{id:'hub-fill-'+key,x2:0,y2:1});
    svg(gradient,'stop',{offset:0,'stop-color':'currentColor','stop-opacity':.23});
    svg(gradient,'stop',{offset:1,'stop-color':'currentColor','stop-opacity':.015});
    if(key==='rate' && samples.length>1 && Number.isFinite(rate)) {
      // The card's rate weights each interval by its comparable input.
      const mean=y(rate);
      svg(s,'line',{x1:0,x2:250,y1:mean,y2:mean,stroke:'currentColor','stroke-dasharray':'3 3',opacity:'.45'});
    }
    let batch=[];
    function flush(){
      if(!batch.length)return;
      if(batch.length===1) {
        // A CSS dot stays circular even when the chart's two axes scale independently.
        const dot=element(wrap,'i');
        dot.style.left=batch[0][0]/2.5+'%';
        dot.style.top=batch[0][1]/.36+'%';
      } else {
        let path='M'+batch[0].join(' ');
        for(let i=1;i<batch.length;i++){
          const [x,y]=batch[i-1],[u,v]=batch[i],s=(u-x)*.4;
          path+=' C'+(x+s)+' '+y+' '+(u-s)+' '+v+' '+u+' '+v;
        }
        svg(s,'path',{d:path+' V36 H'+batch[0][0]+' Z',fill:'url(#hub-fill-'+key+')'});
        svg(s,'path',{d:path,fill:'none',stroke:'currentColor','stroke-width':1.5,'vector-effect':'non-scaling-stroke'});
      }
      batch=[];
    }
    let lastStep;
    sparks.set(wrap,width=>{
      if(!width)return;
      // At most four original samples per bucket. Missing intervals break
      // runs even if all of the gap falls between two retained samples.
      const step=vals.length<=width?1:Math.ceil(vals.length/Math.max(1,Math.floor(width/4)));
      if(lastStep===step)return;
      lastStep=step;
      for(const n of wrap.querySelectorAll('path,i'))n.remove();
      let previous=-1;
      for(let start=0;start<vals.length;start+=step){
        const end=Math.min(vals.length,start+step);
        let first=-1,last,min,max;
        for(let i=start;i<end;i++){
          if(!Number.isFinite(vals[i]))continue;
          if(first<0)first=min=max=i;
          if(vals[i]<vals[min])min=i;
          if(vals[i]>vals[max])max=i;
          last=i;
        }
        if(first<0)continue;
        for(const i of new Set([first,min,max,last].sort((a,b)=>a-b))){
          for(let j=previous+1;j<=i;j++){
            if(!Number.isFinite(vals[j]) || points[j].breakBefore){flush();break;}
          }
          batch.push([vals.length===1?125:250*i/(vals.length-1),y(vals[i])]);
          previous=i;
        }
      }
      flush();
    });
  }
  function deltaStyle(node,key,change) {
    node.dataset.tone=key==='rate' && change?change>0?'ok':'warn':'neutral';
    if(change)node.dataset.direction=change>0?'up':'down';
  }
  // Rolling totals are reference values only. Never reserve an alert for them.
  function renderBudget(parent,t) {
    const data=budgetProgress(t,report.pricing,period,prefs,report.limited);
    if(!data || data.progress==null && data.multiple==null)return;
    const strip=element(parent,'div','hub-budget-strip');
    const {progress,multiple,partial,limit}=data;
    const suffix=(data.rolling?tr(' · 滚动参考'):'')+(partial?tr(' · 部分'):'');
    if(multiple!=null) {
      const text=tr`约为月费 ${multiple.toFixed(1)} 倍`+' · '+(prefs.subFeeCurrency||prefs.currency);
      element(strip,'div','hub-copy hub-sub-fee',text+suffix).title=tr('仅按 OpenAI API 标准文本单价折算，不代表实际账单或订阅权益');
    }
    if(progress==null)return;
    const cap=priceText(limit,{fx:1},false,prefs.budgetCurrency);
    const label=tr`预算 ${progress.toFixed(1)}% / ${cap}`+suffix;
    const budget=element(strip,'div','hub-copy hub-budget',label);
    budget.dataset.tone=progress>=100?'bad':progress>=80?'warn':'ok';
    const track=element(budget,'div','hub-budget-track');
    track.setAttribute('aria-hidden','true');
    element(track,'span').style.width=Math.min(progress,100)+'%';
    notifyBudget(data);
  }
  function notifyBudget(data){
    if(!(data?.progress>=100) || updating || report.stale || !host.isConnected || document.hidden || !notice.showPopover)return;
    const {cycle,limit,partial}=data;
    const key=alertPeriod(data,new Date());
    if(!key || !report.at || key!==alertPeriod(data,report.at))return;
    const entry=cycle+':'+(prefs.budgetCurrency||prefs.currency)+':'+limit;
    if(budgetAlerts.get(entry)===key)return;
    budgetAlerts.set(entry,key);
    if(budgetAlerts.size>96)budgetAlerts.delete(budgetAlerts.keys().next().value);
    const cap=priceText(limit,{fx:1},false,prefs.budgetCurrency);
    showNotice(budgetNotice,tr`估算费用已达到预算上限 ${cap}`+(partial?tr(' · 部分'):''));
  }
  function cards(parent,t,buckets,ms,activeCount,changes) {
    // If compact units differ, keep exact counts together rather than mixing scales.
    const priorTotal=changes?.priorTotal;
    let total=short(t.total),priorText=short(priorTotal);
    if(priorTotal!=null && ((total.match(/[KMB万亿]$/)?.[0]!==priorText.match(/[KMB万亿]$/)?.[0]) ||
        total===priorText && priorTotal!==t.total)) {
      total=fmt(t.total);priorText=fmt(priorTotal);
    }
    function headline(card,key,text) {
      const line=element(card,'div','hub-value-row');
      const main=element(line,'strong','hub-number',text);
      const n=changes?.deltas[key],prior=changes?.priorValues[key];
      // Keep the unrounded change for the detailed comparison and the brief.
      if(Number.isFinite(n) && (key!=='usd'||text!==prior)){
        const badge=element(line,'span','hub-delta-badge',(n>0?'+':'')+n+(key==='rate'?'pp':'%'));
        deltaStyle(badge,key,n);
      }
      if(prior)element(card,'div','hub-copy hub-previous',tr('上期')+' '+(key==='total'?priorText:prior)).title=prior;
      return main;
    }
    const models=ms.size-Number(ms.has('?'));
    const activity=Number.isSafeInteger(activeCount)?
      tr`${fmt(activeCount)} 个主对话 · ${fmt(models)} 个模型`:models+tr(' 个已识别模型');
    const line=element(parent,'div','hub-cards'),cursor=chartCursor();
    for (const [key,title,main,sub] of [
      ['count',tr('响应次数'),fmt(t.count),activity],
      ['total',tr('累计 Token'),total,short(t.input)+tr(' 输入 / ')+short(t.output)+tr(' 输出')],
      ['rate',tr('缓存命中率'),percentage(t.rate),t.base?tr`已复用 ${tokenCount(t.cached,short)}`:tr('暂无可比输入')]
    ]) {
      const card=element(line,'article','hub-card');
      const top=element(card,'div','hub-label',title); icon(element(top,'span','hub-mark'),key);
      const big=headline(card,key,main);
      big.title=key==='rate'?percentage(t.rate):fmt(t[key]);
      element(card,'div','hub-copy',sub);
      if(key==='rate' && t.cacheCoverage!=null && t.cacheCoverage<100)
        element(card,'div','hub-copy hub-coverage',tr`输入覆盖 ${coveragePercent(t.cacheCoverage)}`);
      chart(card,buckets,cursor,key,title,t.rate);
    }
    if (report.pricing) {
      line.classList.add('hub-with-cost');
      const card=element(line,'article','hub-card hub-price-card');
      const top=element(card,'div','hub-label',tr('API 估算'));
      currency(top);
      const p=report.pricing,cny=prefs.currency==='CNY';
      const amount=headline(card,'usd',priceText(t.usd,p));
      const hints=[priceText(t.usd,p,true)+tr(' · OpenAI 标准价，不代表实际扣费')];
      if(!t.priced)hints.push(tr('暂无可计价响应'));
      else if(t.priced<t.count)hints.push(priceCoverage(t));
      if(cny && !hasFx(p))hints.push(tr('暂无可用汇率'));
      if(p.priceError || cny && p.fxError)
        hints.push(p.priceError || hasFx(p)?tr('更新失败，沿用上次数据'):tr('汇率更新失败'));
      amount.title=hints.join(' · ');
      const saving=priceText(t.cacheDeltaUSD,p);
      if(t.cacheDeltaUSD>0 && saving!=='—')
        element(card,'div','hub-copy hub-saving',tr`缓存价差 ${saving}`);
      const footer=element(card,'div','hub-price-footer');
      togglePrices(footer);
      chart(footer,buckets,cursor,'usd',tr('API 估算'));
      renderBudget(parent,t);
      if (pricesOpen) priceDetails(parent,t,ms);
    }
    drawSparks();
  }
  function currency(parent) {
    const box=element(parent,'div','hub-tabs hub-currency');
    navigateButtons(box,tr('API 估算币种'));
    const hint=prefs.budgetAmount || prefs.subFee?
      element(parent,'span','hub-copy hub-currency-hint',tr`报表币种 ${prefs.currency}`+' · '+tr('切换报表不更改预算或月费的金额与币种。')):null;
    if(hint)hint.id='hub-currency-'+page;
    for (const [key,label] of [['CNY',tr('人民币')],['USD',tr('美元')]]) {
      const b=btn(box,'',key,()=>{
        if(prefs.currency===key||options.blocked||!options.choices.currency?.includes(key)) return;
        prefs.currency=key;changed();if(page==='home')paint();
      });
      b.dataset.focus=b.dataset.opt='currency-'+key;b.disabled=!!options.blocked;
      b.title=label;b.setAttribute('aria-label',label);
      if(hint)b.setAttribute('aria-describedby',hint.id);
      b.setAttribute('aria-pressed',String(key===prefs.currency));
    }
  }
  const hasFx=p=>Number.isFinite(p.fx) && p.fx>0;
  function togglePrices(parent) {
    const label=pricesOpen?tr('收起单价与明细'):tr('单价与明细');
    const b=btn(parent,'hub-price-link',tr('单价与明细')+(pricesOpen?'  ▴':'  ▾'),()=>{pricesOpen=!pricesOpen;paint();});
    b.setAttribute('aria-label',label);
    b.dataset.opt='prices';b.setAttribute('aria-expanded',String(pricesOpen));
    b.title=tr('按 OpenAI API 标准单价估算，与订阅账单分开。');
  }
  function priceDetails(parent,t,ms) {
    const p=report.pricing, cny=prefs.currency==='CNY';
    const box=element(parent,'section','hub-block hub-prices');
    const title=element(box,'div','hub-label');
    element(title,'strong',null,tr('API 费用明细'));
    const label=cny?tr('更新价格与汇率'):tr('更新价格');
    const sync=btn(title,'hub-link',p.pending?tr('正在更新…'):(!prefs.priceUpdates||!policy.pricing)?tr('联网更新已关闭'):label,()=>{
      reprice++;wake?.(true);
      sync.disabled=true;sync.textContent=tr('正在更新…');
    });
    sync.dataset.opt='update-prices';
    sync.disabled=p.pending || (!prefs.priceUpdates||!policy.pricing);
    if((!prefs.priceUpdates||!policy.pricing)) sync.title=tr('检查「隐私与数据」及「显示」');
    if(!sync.disabled && p.retryAt>Date.now()) {
      const tick=()=>{
        const left=Math.ceil((p.retryAt-Date.now())/1000);
        sync.disabled=left>0;
        sync.textContent=left>0?left+tr(' 秒后可更新'):label;
        if(left>0) priceTimer=setTimeout(()=>{if(sync.isConnected)tick();},250);
      };
      tick();
    }
    const source=k=>({live:tr('在线'),builtin:tr('内置快照'),cache:tr('本地缓存')})[k]||tr('未知');
    const time=[tr('OpenAI 标准价 · ')+source(p.source),p.date?tr('单价 ')+p.date:''].filter(Boolean).join(' · ');
    const fx=cny&&hasFx(p)?[tr`1 美元 ≈ ${Number(p.fx.toFixed(4))} 元`,tr('欧洲央行'),p.fxDate,source(p.fxSource)].filter(Boolean).join(' · '):cny?tr('暂无可用汇率'):'';
    element(box,'div','hub-copy hub-source',[time,fx].filter(Boolean).join(' / '));
    const stamp=at=>dayKey(new Date(at))+' '+clock(at);
    const times=[p.priceAt&&tr('单价 ')+stamp(p.priceAt),cny&&p.fxAt&&tr('汇率 ')+stamp(p.fxAt)].filter(Boolean);
    if(times.length) element(box,'div','hub-copy',tr('上次更新成功 · ')+times.join(' / '));
    function warn(name,code,fallback=true) {
      const reason=({HTTP_403:tr('HTTP 403，访问被拒，请检查代理'),HTTP_407:tr('HTTP 407，代理需要认证'),
        DNS:tr('域名解析失败'),PROXY:tr('代理不可用'),TLS:tr('安全连接失败'),CONNECT:tr('无法连接'),TIMEOUT:tr('连接超时'),
        FORMAT:tr('数据校验失败'),LIMIT:tr('响应过大'),NETWORK:tr('网络请求失败')})[code]||code?.replace('_',' ');
      element(box,'div','hub-price-warning',name+tr('更新失败')+(reason?' · '+reason:'')+(fallback?tr('。沿用上方数据。'):''));
    }
    if(p.priceError) warn(tr('单价'),p.priceIssue);
    if(cny&&p.fxError) warn(tr('汇率'),p.fxIssue,hasFx(p));
    if(t.priced) {
      const parts=element(box,'div','hub-cost-parts');
      for (const [key,label] of [['inputUSD',tr('普通输入')],['readUSD',tr('缓存读取')],['writeUSD',tr('缓存写入')],['outputUSD',tr('输出（含推理）')]]) {
        const part=element(parts,'div');
        element(part,'span','hub-copy',label);
        element(part,'strong',null,priceText(t[key],p));
      }
      showCacheDelta(box,t,p);
    }
    const coverage=[t.priced?priceCoverage(t):tr('暂无可计价响应'),t.tokenCoverage!=null && t.tokenCoverage<100?tr`Token 覆盖 ${coveragePercent(t.tokenCoverage)}`:'',
      t.long?tr`其中长上下文 ${fmt(t.long)} 次`:''].filter(Boolean).join(' · ');
    element(box,'div','hub-copy',coverage);
    const gaps=[t.missingRate?tr('缺模型或单价 ')+fmt(t.missingRate)+tr(' 次未计入'):'',
      t.missingUsage?tr('缓存分项缺失或异常 ')+fmt(t.missingUsage)+tr(' 次未计入'):'',
      t.assumed?fmt(t.assumed)+tr(' 次未报告写入量，按 0 估算'):''].filter(Boolean);
    if(gaps.length)element(box,'div','hub-price-warning',gaps.join(' · '));
    const rates=p.rates.filter(r=>!ms.size||ms.has(r.model));
    if(rates.length) {
      const table=element(box,'div','hub-tariffs');
      const labels=[tr('模型 · 每百万 Token'),tr('输入'),tr('缓存读'),tr('缓存写'),tr('输出')];
      const line=(name,tier)=>{
        const row=element(table,'div');
        const vals=tier?[name,...['input','cached','write','output'].map(k=>priceText(tier[k],p,true))]:labels;
        for(const v of vals) element(row,'span',null,v);
      };
      line();
      for (const r of rates) {
        line(r.model+(r.long?tr(' · 短'):''),r.short);
        if(r.long) line(r.model+tr(' · 长'),r.long);
      }
    }
    const tier=p.threshold>0?tr('按每次响应计价。分长短档的模型单次输入超过 ')+fmt(p.threshold)+
      tr(' Token 时，整次按长档计价。缓存写入按 30 分钟，已从普通输入中扣除。'):'';
    element(box,'div','hub-copy',[tier,tr('按当前标准价折算，仅含文本 Token，未计工具费、加速或折扣，不代表订阅扣款。')].filter(Boolean).join(' '));
  }
  // Keep native buckets for the summary charts and export. Only the interactive
  // plot rolls them up, always from the original filtered rows.
  function timeline(rows,first,last) {
    const grain=report.grain||'hour', quarter=grain==='quarter', month=grain==='month';
    const span=1+(Date.parse(last)-Date.parse(first))/864e5;
    const pad=n=>String(n).padStart(2,'0');
    const key=(d,h,m)=>month?d.slice(0,7):grain==='day'?d:d+' '+pad(h)+':'+pad(m||0);
    const edge=d=>key(dayKey(d),d.getHours(),quarter?Math.floor(d.getMinutes()/15)*15:0);
    const low=report.grain?edge(new Date(report.start)):first;
    const high=edge(new Date(report.grain?report.end-1:report.at));
    const groups=new Map(),slots=[],dates=[];
    function collect(map,k,r) {
      if(!map.has(k))map.set(k,[]);
      map.get(k).push(r);
    }
    for(const r of rows)collect(groups,key(r.day,r.hour,r.minute),r);
    function slot(k,items,inRange=true) {
      return {k,items,t:sum(items),inRange:!!items.length||inRange};
    }
    function add(k){slots.push(slot(k,groups.get(k)||[],k>=low&&k<=high));}
    if(month){
      // Bound very long custom ranges by the years with actual records.
      let previous;
      for(const year of [...new Set(rows.map(r=>r.day.slice(0,4)))].sort()){
        const start=slots.length;
        for(let m=1;m<=12;m++)add(year+'-'+pad(m));
        if(year-previous>1)slots[start].breakBefore=true;
        previous=year;
      }
    }else{
      for(let i=0;i<span;i++){
        const d=new Date(Date.parse(first)+i*864e5).toISOString().slice(0,10);
        dates.push(d);
        if(grain==='day')add(d);
        else for(let h=0;h<24;h++)for(let m=0;m<60;m+=quarter?15:60)add(key(d,h,m));
      }
    }
    const view=month||span>=365?'month':period==='month'&&span>1?'calendar':
      (quarter||grain==='hour')&&(span<=2||period==='24h')?grain:
      span<=8?'daily':span<=42?'calendar':'dense';
    const intraday=view==='quarter'||view==='hour', monthly=view==='month';
    const byDate=new Map();
    for(const r of rows)collect(byDate,monthly?r.day.slice(0,7):r.day,r);
    const buckets=new Map([...byDate].map(([k,items])=>[k,slot(k,items)]));
    let points;
    if(intraday||month)points=slots;
    else if(monthly) {
      const months=[...new Set(dates.map(d=>d.slice(0,7)))];
      points=months.map(k=>buckets.get(k)||slot(k,[]));
    }else points=dates.map(k=>buckets.get(k)||slot(k,[]));
    return {slots,series:slots.filter(s=>s.inRange),buckets,view,points,first,last,intraday,monthly};
  }
  function validDay(date){
    return typeof date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && date>='1000-01-01' &&
      date<=dayKey(new Date()) && dayKey(new Date(date+'T12:00:00'))===date;
  }
  function openDay(date,quota=false) {
    if(!extended || document.hidden || !active() || !prefs.localStats || !validDay(date) ||
        (quota?page!=='quota':!request()))return;
    if(quota){
      forget();
      source=startSource();metric='total';pricesOpen=false;model=effort='';
    }
    period='custom';from=to=date;draft=[from,to];heatKey=undefined;
    if(quota)switchTo('home',true);
    else load(false,false);
  }
  function drillInto(k) {
    if(!extended||!k||!request()||document.hidden)return;
    const month=k.length===7,day=month?k+'-01':k,[first,last]=bounds();
    if(!validDay(day)||day>last||(!month&&day<first))return;
    drill={period,from,to,first,last,draft:[...draft],heatKey:k,metric,mixBy,model,effort,project,scroll:panel.scrollTop,drill};
    if(month){
      period='custom';from=day;
      to=dayKey(new Date(Number(k.slice(0,4)),Number(k.slice(5)),0));
      if(to>dayKey(new Date()))to=dayKey(new Date());
      draft=[from,to];heatKey=undefined;
      load(false,false);
    }else openDay(day);
    panel.scrollTop=0;
    home.querySelector('[data-opt=restore]')?.focus({preventScroll:true});
  }
  function renderMix(view,parts,selected,total,opts){
    const format=(t,k)=>k==='usd'?t.usd==null?tr('未计价'):priceText(t.usd,report.pricing)+(t.priced<t.count?tr(' · 部分'):''):
      k==='count'?fmt(t.count):short(t[k]);
    const items=new Map();
    for(const r of selected){
      const key=mixBy==='agent'?(r.agent?tr('子智能体'):tr('主会话')):r[mixBy]||tr('未知');
      if(!items.has(key))items.set(key,[]);
      items.get(key).push(r);
    }
    const groups=[...items].map(([label,records])=>[label,sum(records)]);
    groups.sort((a,b)=>(b[1][metric]??-1)-(a[1][metric]??-1));
    for(const [label,t] of groups){
      const item=element(view,'div','hub-mix-row');
      const portion=total[metric]>0 && t[metric]!=null?t[metric]/total[metric]*100:null;
      const name=element(item,'span',null,label);
      name.title=label;
      const track=element(item,'span','hub-mix-track');
      if(portion==null)track.dataset.missing='true';
      else element(track,'i').style.width=portion+'%';
      element(item,'strong',null,format(t,metric));
      element(item,'span',null,percentage(portion));
      item.title=Object.keys(opts).map(k=>opts[k]+' '+format(t,k)).join(' · ');
      item.setAttribute('aria-label',label+' · '+item.title+' · '+percentage(portion));
    }
    if(metric!=='total'||total.base>total.input||total.cached>total.base||!total.total)return;
    const bar=element(parts,'div','hub-parts-bar');
    const unknown=total.input>0 && total.cacheCoverage!=null?total.input-total.base:
      selected.every(r=>r.input===0)?0:null;
    const series=[[tr('缓存读取'),total.cached,'var(--data-cached)'],[tr('未缓存输入'),total.base-total.cached,'var(--data-uncached)'],
      [tr('缓存状态未知'),unknown,'var(--data-unknown)'],[tr('输出'),total.output,'var(--data-output)']];
    for(const [label,n,color] of series){
      const item=element(parts,'span',null,label+' '+(n==null?'—':short(n)));
      item.style.setProperty('--part',color);
      if(n==null)continue;
      if(color==='var(--data-unknown)' && !n)item.hidden=true;
      item.title=tokenCount(n);
      item.dataset.value=n;
      const band=element(bar,'i');
      band.style.width=n/total.total*100+'%';
      band.style.background=color;
    }
  }
  function matrix(parent,{view,points,first,last,buckets,intraday,monthly},cursor,rows,total) {
    const days=[...buckets.keys()].sort(),en=uiLocale==='en';
    const bars=view!=='calendar'&&view!=='dense';
    const unit=monthly?tr('月').toLowerCase():view==='quarter'?tr('15 分钟'):intraday?tr('小时'):tr('天');
    const unitLabel=bars?tr`本地时间，每柱按${unit}统计，柱高表示用量。`:tr`按本地时间分组，每格按${unit}统计，颜色越鲜明用量越高。`;
    const box=element(parent,'section','hub-block hub-usage');
    box.dataset.view=view;
    const title=element(box,'div','hub-label');
    const range=element(title,'div','hub-range');
    const label=k=>k.slice(first.slice(0,4)===last.slice(0,4)?5:0).replaceAll('-','/');
    const start=monthly?first.slice(0,7):first,end=monthly?last.slice(0,7):last;
    const heading=k=>monthly?k.replace('-','/'):label(k);
    element(range,'strong',null,start===end?heading(start):heading(start)+' – '+heading(end));
    const span=monthly?(+last.slice(0,4)-first.slice(0,4))*12+(+last.slice(5,7)-first.slice(5,7))+1:points.length;
    if(intraday||days.length!==span)
      element(range,'span','hub-copy',intraday?tr`每 ${unit}`:monthly?tr`${days.length} 个月有记录`:tr`${days.length} 天有记录`);
    const switches=element(title,'div','hub-tabs');
    navigateButtons(switches,tr('用量概览'));
    const opts={total:tr('Token'),count:tr('响应'),output:tr('输出'),...(report.pricing?{usd:tr('费用')}:{})};
    if(!(metric in opts))metric='total';
    for(const [k,v] of Object.entries(opts)) {
      const b=btn(switches,'',v,()=>{metric=k;paint();});
      b.setAttribute('aria-pressed',String(metric===k));b.dataset.opt='metric-'+k;
    }
    const layout=element(box,'div','hub-heat-layout');
    const plot=element(layout,'div','hub-plot');
    const grid=element(plot,'div',bars?'hub-grid hub-bars':'hub-grid');
    grid.setAttribute('role','grid');grid.setAttribute('aria-readonly','true');
    grid.setAttribute('aria-label',unitLabel);
    const positive=points.filter(x=>x.t.count&&x.t[metric]>0).map(x=>x.t[metric]).sort((a,b)=>a-b);
    const peak=positive.at(-1);
    const cuts=[.25,.5,.75].map(q=>positive[Math.ceil(q*positive.length)-1]);
    function intensity(n) {
      if(!Number.isFinite(n)||n<=0) return 0;
      if(n===peak) return 4;
      if(positive.length<8) return 1+Math.round(3*(n-positive[0])/(peak-positive[0]));
      return 1+cuts.filter(c=>n>c).length;
    }
    const price=n=>n==null?tr('未计价'):priceText(n,report.pricing);
    const compact=n=>metric==='usd'?price(n):metric==='count'?fmt(n):short(n);
    const exact=t=>metric==='usd'?price(t.usd)+' · '+priceCoverage(t):
      metric==='total'?tokenCount(t.total):metric==='output'?fmt(t.output)+' '+tr('输出 Token'):tr`${fmt(t.count)} 次响应`;
    const legend=element(plot,'div','hub-legend');
    legend.title=unitLabel;
    if(points.some(x=>x.inRange&&!x.t.count))element(legend,'span','hub-empty-key',tr('无记录'));
    if(!bars&&peak){
      const ramp=element(legend,'span','hub-ramp',compact(positive[0]));
      for(const n of [0,1,2,3,4])element(ramp,'i').dataset.level=n;
      element(ramp,'span',null,compact(peak));
    }else if(peak){
      const high=element(legend,'span','hub-peak',tr('峰值')+' '+compact(peak));
      high.dataset.value=compact(peak);
    }

    const readout=element(layout,'div','hub-heat-detail');
    readout.setAttribute('role','group');
    readout.setAttribute('aria-label',monthly?tr('当月明细'):tr('时段明细'));
    const row=element(readout,'div','hub-label');
    // On a narrow panel a single quarter-hour column can be only a few
    // pixels wide. The native selector also lists every populated interval.
    const choices=days.map(d=>[d,caption(d)]);
    if(intraday)for(const p of points)if(p.t.count)choices.push([p.k,caption(p.k)]);
    const picker=pickOne(row,tr('所选日期'),'',[['',tr('整个时段')],...choices],k=>choose(k),'mix-day');
    const peek=element(row,'span','hub-preview');
    const canDrill=extended&&!intraday&&start!==end;
    const hint=tr('双击或按 Shift+Enter');
    const apply=btn(row,'hub-link',monthly?tr('查看当月'):tr('查看当天'),()=>{
      if(canDrill&&apply.checkVisibility()&&home.contains(apply))drillInto(pinned.k);
    });
    apply.title=hint;
    apply.dataset.opt='drill';
    const reading=element(readout,'div','hub-reading');
    const value=element(reading,'strong','hub-value'),share=element(reading,'span','hub-share');
    const coverage=element(readout,'div','hub-coverage');
    const tools=element(readout,'div','hub-label hub-mix-tools');
    element(tools,'span',null,({total:tr('Token 构成'),output:tr('输出构成'),count:tr('响应构成'),usd:tr('费用构成')})[metric]);
    pickOne(tools,tr('构成维度'),mixBy,[['agent',tr('会话来源')],['model',tr('模型')],['effort',tr('推理档位')]],
      k=>{mixBy=k;inspect(pinned,true);},'mix-by');
    const mix=element(readout,'div','hub-mix'),parts=element(readout,'div','hub-parts');
    const cells=new Map(),keys=new Map();
    const full={k:'',items:rows,t:total};
    let current,focusCell,pinned;
    function caption(k){
      if(monthly)return heading(k);
      const d=k.slice(0,10);
      const day=new Date(d).getUTCDay();
      const weekday=en?['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][day]:'周'+'日一二三四五六'[day];
      return label(d)+' · '+(k.length>10?k.slice(11):weekday);
    }
    function inspect(point,force=false) {
      if(!point||!force&&point.k===current?.k)return;
      const {t,k,items}=point,preview=k!==pinned.k;
      // A short empty preview must not move the plot beneath the pointer.
      if(preview&&current===pinned)readout.style.minHeight=readout.offsetHeight+'px';
      if(!preview)readout.style.removeProperty('min-height');
      current=point;
      peek.hidden=!preview;picker.hidden=preview;
      peek.textContent=preview?tr`预览 · ${caption(k)}`:'';
      apply.hidden=!canDrill||preview||!k;
      apply.dataset.bucket=apply.hidden?'':k;
      const n=t[metric],base=total[metric];
      value.textContent=t.count?compact(n):'—';
      value.title=t.count?exact(t):'';
      if(t.count&&n!=null)element(value,'small',null,' '+(metric==='total'?tokenUnit(n):
        metric==='usd'?tr('API 估算'):metric==='count'?tr('响应次数'):tr('输出 Token')));
      share.textContent=k&&n!=null&&base>0&&t.count?tr`占本期 ${percentage(n/base*100)}`:'';
      coverage.textContent=!t.count?tr('当前筛选下无记录'):metric==='usd'?priceCoverage(t)+
        (total.priced<total.count&&total.priced?' · '+tr('按已计价部分计算占比'):''):'';
      mix.replaceChildren();parts.replaceChildren();
      tools.hidden=mix.hidden=!t.count;
      if(t.count)renderMix(mix,parts,items,t,opts);
      parts.hidden=!parts.childElementCount;
    }
    function setFocus(cell) {
      if(focusCell)focusCell.tabIndex=-1;
      focusCell=cell;
      if(cell)cell.tabIndex=0;
    }
    function choose(k,remember=true){
      const chosen=k?(buckets.get(k)||cells.get(keys.get(k))):full;
      if(!chosen?.t.count)return;
      if(remember)heatKey=k;
      if(pinned)keys.get(pinned.k)?.setAttribute('aria-selected','false');
      pinned=chosen;
      const cell=keys.get(k);
      if(cell){
        cell.setAttribute('aria-selected','true');
        setFocus(cell);
        if(monthly&&grid.scrollHeight>grid.clientHeight){
          // Scroll only the year list. The containing panel keeps its position.
          const y=(cell.getBoundingClientRect().top-grid.getBoundingClientRect().top)/(panel.currentCSSZoom||1);
          if(y<0||y+cell.offsetHeight>grid.clientHeight)grid.scrollTop+=y-30;
        }
      }
      picker.value=k;
      inspect(pinned,true);
    }

    function strip(cls,count){
      const el=element(grid,'div',cls);
      el.style.setProperty('--columns',count);
      if(cls==='hub-axis')el.setAttribute('aria-hidden','true');
      else el.setAttribute('role','row');
      return el;
    }
    function axis(ticks){
      const a=strip('hub-axis',ticks.length);
      if(view==='dense')element(a,'span','hub-day');
      for(const tick of ticks)element(a,'span','hub-hour',tick);
    }
    function line(list,name){
      const r=strip('hub-row',list.length);
      if(bars && peak && (metric!=='usd'||price(peak)!=='—')){
        grid.classList.add('hub-scaled');
        const scale=element(grid,'div','hub-y-axis');
        grid.insertBefore(scale,r);
        scale.setAttribute('aria-hidden','true');
        // Integer ticks must sit at their actual fraction of the peak.
        // A single response has no interior tick. Money can be fractional.
        const money=metric==='usd',mid=money?peak/2:Math.round(peak/2);
        const tick=n=>{
          const label=money?price(n):short(n);
          const value=money&&prefs.currency!=='USD'?n*report.pricing.fx:n;
          return label.length<=7?label:(money?label[0]:'')+
            value.toLocaleString(uiLocale,{notation:'compact',maximumSignificantDigits:3});
        };
        const top=tick(peak),middle=tick(mid);
        element(scale,'span',null,top).title=compact(peak);
        if(mid<peak && middle!==top){
          grid.style.setProperty('--tick',(1-mid/peak)*100+'%');
          element(scale,'span','hub-mid',middle).title=compact(mid);
        }
        element(scale,'span',null,'0');
      }
      if(name)element(r,'span','hub-day',name).setAttribute('role','rowheader');
      for(const [index,slot] of list.entries()){
        if(!slot?.inRange){
          element(r,'span','hub-cell-pad').setAttribute('aria-hidden','true');
          continue;
        }
        const {k,t}=slot,n=t[metric];
        const cell=element(r,'button','hub-cell',view==='calendar'?String(+k.slice(-2)):'');
        cells.set(cell,slot);keys.set(k,cell);
        cell.setAttribute('role','gridcell');
        cell.setAttribute('aria-colindex',String(index+1+(name?1:0)));
        cell.setAttribute('aria-selected','false');
        cell.tabIndex=-1;cell.dataset.opt='heat-'+k;
        cell.dataset.level=t.count?intensity(n):0;
        cell.dataset.sample=!t.count?'missing':n==null?'unpriced':n===0?'zero':
          metric==='usd'&&t.priced<t.count?'partial':'observed';
        cell.title=k+' · '+(t.count?exact(t):tr('当前筛选下无记录'));
        cell.setAttribute('aria-label',cell.title);
        if(bars&&t.count)element(cell,'i').style.height=(n>0?100*n/peak:0)+'%';
        if(!t.count)cell.setAttribute('aria-disabled','true');
        else {
          cell.onclick=e=>{if(e.isTrusted)choose(k);};
          if(canDrill){
            cell.setAttribute('aria-keyshortcuts','Shift+Enter');
            cell.setAttribute('aria-description',hint+' · '+apply.textContent);
            cell.ondblclick=e=>{
              if(e.isTrusted&&e.button===0&&pinned.k===k&&cell.checkVisibility()&&home.contains(cell))drillInto(k);
            };
          }
        }
      }
    }
    const weekdays=en?'MTWTFSS':'一二三四五六日';
    if(!bars){
      const pad=(new Date(first).getUTCDay()+6)%7;
      const dates=Array(pad).fill(null).concat(points);
      while(dates.length%7)dates.push(null);
      if(view==='calendar'){
        axis([...weekdays]);
        for(let i=0;i<dates.length;i+=7)line(dates.slice(i,i+7));
      }else{
        const weeks=dates.length/7,block=Math.ceil(weeks/Math.ceil(weeks/27));
        for(let i=0;i<weeks;i+=block){
          const cols=Array.from({length:Math.min(weeks-i,block)},(_,j)=>(i+j)*7);
          let tick=-4;
          axis(cols.map((c,j)=>{
            const k=dates.slice(c,c+7).find(p=>p?.k.endsWith('-01'))?.k;
            if(!k||j-tick<4||j>=cols.length-1)return '';
            tick=j;
            return k.slice(5,7);
          }));
          for(let j=0;j<7;j++)line(cols.map(c=>dates[c+j]),weekdays[j]);
        }
      }
    }else if(view==='daily'){
      line(points);
      axis(points.map(p=>p.k.slice(5).replace('-','/')));
    }else{
      const size=monthly?12:view==='quarter'?96:24;
      const ticks=Array.from({length:monthly?12:24},(_,h)=>monthly?String(h+1).padStart(2,'0'):h%4?'':String(h).padStart(2,'0'));
      for(let i=0;i<points.length;){
        const year=points[i].k.slice(0,4);
        if(monthly||points.length>size)element(grid,'div','hub-series-label',monthly?year:label(points[i].k.slice(0,10)));
        const list=Array(size).fill(null);
        if(monthly){
          while(i<points.length&&points[i].k.startsWith(year)){
            const item=points[i++];
            list[+item.k.slice(5)-1]=item;
          }
        }else{
          list.splice(0,size,...points.slice(i,i+size));
          i+=size;
        }
        line(list);
        axis(ticks);
      }
    }
    syncPeak();
    if(heatKey&&!buckets.has(heatKey)&&!cells.get(keys.get(heatKey))?.t.count)heatKey=undefined;
    choose(heatKey??(intraday?'':days.at(-1)),false);
    setFocus(keys.get(cursor?.slice(5))||focusCell||keys.get(points.findLast(p=>p.t.count)?.k));
    grid.addEventListener('focusin',({target})=>{
      if(cells.has(target)){setFocus(target);inspect(cells.get(target));}
    });
    grid.addEventListener('focusout',e=>{
      if(!grid.contains(e.relatedTarget))inspect(pinned);
    });
    grid.onpointerover=e=>{
      if(e.pointerType!=='touch')inspect(cells.get(e.target.closest('.hub-cell'))||pinned);
    };
    grid.onpointerleave=()=>inspect(pinned);
    grid.onkeydown=e=>{
      if(e.altKey||e.metaKey||e.isComposing||!cells.has(e.target))return;
      if(e.shiftKey&&e.key==='Enter'&&!e.ctrlKey&&canDrill){
        const slot=cells.get(e.target);
        e.preventDefault();e.stopPropagation();
        if(e.isTrusted&&!e.repeat&&slot.t.count&&e.target.checkVisibility()&&home.contains(e.target))drillInto(slot.k);
        return;
      }
      const r=e.target.parentElement,col=Number(e.target.getAttribute('aria-colindex'))-1;
      let next;
      if(e.key==='Home'||e.key==='End'){
        const buttons=(e.ctrlKey?grid:r).querySelectorAll('.hub-cell');
        next=buttons[e.key==='Home'?0:buttons.length-1];
      }else if(e.ctrlKey)return;
      else if(e.key==='ArrowLeft')next=e.target.previousElementSibling;
      else if(e.key==='ArrowRight')next=e.target.nextElementSibling;
      else if(e.key==='ArrowUp'||e.key==='ArrowDown'){
        const lines=[...grid.querySelectorAll('.hub-row')];
        next=lines[lines.indexOf(r)+(e.key==='ArrowUp'?-1:1)]?.children[col];
      }else return;
      e.preventDefault();e.stopPropagation();
      if(cells.has(next))next.focus();
    };
  }
  function syncPeak() {
    const peak=home.querySelector('.hub-peak');
    if(!peak)return;
    const top=home.querySelector('.hub-y-axis span');
    peak.hidden=!!top?.clientWidth && top.scrollWidth<=top.clientWidth && top.textContent===peak.dataset.value;
  }
  function toggleModel(name) {
    if(!request() || document.hidden || !home.checkVisibility())return;
    model=model===name?'':name;
    paint();
  }
  function models(parent,rows,ms,t) {
    const projectRows=source==='device' && policy.history && report.projects?.length?
      selectedRows(report.byProject||[]):[];
    return overviewModels(parent,rows,ms,t,{btn,compact:short,percentage,activeModel:model,pricing:report.pricing,metric:modelMetric,
      projectRows,projects:report.projects,distribution,expandedInfo,
      onProject:selectableProjects()?chooseProject:null,activeProject:project?.id,
      activeCount:items=>activeRoots(items,items[0]?.activeCount),
      onDistribution:key=>{distribution=key;paint();},
      onMetric:key=>{modelMetric=key;paint();},
      onModel:toggleModel});
  }
  function activeRoots(rows,total=report.activeCount) {
    return rows.length?(model&&effort?rows[0].activePair:model?rows[0].activeModel:
      effort?rows[0].activeEffort:total):total==null?null:0;
  }
  function updateTime(){
    const stamp=home.querySelector('.hub-stamp');
    if(!stamp) return;
    const [first,last]=bounds();
    const exact=period==='cycle'||period==='24h';
    const label=exact?first+' '+clock(report.start)+' — '+last+' '+clock(report.end-1):first===last?first:first+' — '+last;
    const text=label+'  ·  '+clock(report.at)+(updating?tr(' 快照 · 正在更新…'):tr(' 更新'));
    if(stamp.textContent!==text) stamp.textContent=text;
  }
  function exclusions(){
    // Older directory samples count intentionally excluded children in the raw total.
    // Newer tree scans can already count a missing child as an unreadable file.
    const tree=agents && policy.history && extended;
    const children=source==='device' && !tree?report.childrenSkipped||0:0;
    return {tree,children,skipped:Math.max(0,(report.skipped||0)-children)};
  }
  function scopeNote(t){
    if(report.unavailable)return;
    const device=source==='device';
    const {tree,children,skipped}=exclusions();
    const status=[report.coarsened?tr('数据较多，已合并时段'):'',
      report.projectLimited?tr('项目分布已达上限'):'',
      report.projectUnknown||report.byProject?.some(r=>!r.projectId)?tr('含其他或未知项目'):'',
      report.stale?tr('刷新失败，显示上次结果'):'',report.limited?tr('部分数据'):'',gapCounts(report,tr),
      skipped>0?tr('会话日志')+' · '+tr`跳过 ${fmt(skipped)} 项`:''].filter(Boolean);
    const parts=[];
    if(device)parts.push(tr('本机 · 可能含多账号'));
    if(tree)parts.push(agents.note(report,source));
    else {
      parts.push(!device?tr('只统计当前会话中可归属的响应。'):extended?
        tr('按响应时间汇总本机对话，含归档，不含子智能体。'):tr('本机近 7 天目录抽样，不含归档和子智能体，不区分登录账号。'));
      if(device && children)parts.push(tr('已排除 ')+fmt(children)+tr(' 份子智能体日志。'));
    }
    if(device && extended && Number.isSafeInteger(report.files))parts.push(tr`扫描 ${fmt(report.files)} 个主对话`);
    parts.push(tr('本地时间，周一开始自然周。近 7 天包含今天。周额度时段仅作对照，官方按 UTC 日统计。'));
    if(period==='cycle')parts.push(tr('优先使用当前会话的周限额。允许跨会话读取时，可用同一账号的记录补充。'));
    if(t)parts.push([tr('已排除重复上报'),tr('含缓存输入'),t.base?tr('可比输入 ')+short(t.base):tr('不计作零命中')].join(' · '));
    if(status.length)parts.push(status.join(' · '));
    const note=element(home,'div','hub-note',tr('统计口径'));
    explain(note,note,'scope-info',tr('统计口径'),parts.join('\n'));
  }
  function selectedRows(all){
    return all.filter(r=>(!model||(r.model||'?')===model)&&(!effort||(r.effort||'?')===effort));
  }
  function compareToggle(line) {
    const label=period==='7'?tr('与前 7 天对比'):tr('与上期对比');
    const toggle=btn(line,'hub-compare',comparing?tr('收起对比'):label,()=>{
      // A new ticket invalidates late deliveries, while the same scan and
      // pricing revision keep this a local operation.
      comparing=!comparing;
      requested=++serial;
      indexTicket=0;
      updating=true;
      wake?.(true);
      paint();
    });
    toggle.dataset.opt='compare';
    toggle.setAttribute('aria-expanded',String(comparing));
    if(comparing)toggle.setAttribute('aria-controls','hub-comparison');
  }
  function comparePeriods(rows,open){
    const prior=report.previous;
    const box=element(home,'section','hub-block hub-comparison');
    box.id='hub-comparison';
    box.setAttribute('aria-label',tr('与上期对比'));
    if(!prior){
      element(box,'div','hub-copy',updating?tr('正在汇总本地用量…'):tr('暂无可对比的历史周期'));
      return;
    }
    const before=selectedRows(prior.rows),current=sum(rows),previous=sum(before);
    const periods=[current,previous],missing=periods.some(t=>!t.count);
    const partial=report.limited || prior.limited || report.stale;
    const head=element(box,'div','hub-compare-range');
    const time=t=>{
      const d=new Date(t);
      return dayKey(d)+' '+[d.getHours(),d.getMinutes()].map(v=>String(v).padStart(2,'0')).join(':');
    };
    const range=r=>time(r.start)+' – '+time(r.end-1);
    element(head,'span',null,tr('本期')+'  '+range(report));
    element(head,'span',null,tr('上期')+'  '+range(prior));
    explain(head,box,'compare-info',tr('对比说明'),tr('两期沿用当前筛选和同一套价格。'));
    const details=element(box,'details','pt-fold hub-compare-details');
    details.open=open;
    element(details,'summary',null,tr('对比明细')).dataset.opt='compare-details';
    const table=element(details,'table');
    const header=element(element(table,'thead'),'tr');
    for(const name of [tr('指标'),tr('本期'),tr('上期'),tr('变化量')])element(header,'th',null,name).scope='col';
    const body=element(table,'tbody');
    const signed=n=>n>0?'+'+n:String(n);
    const format=n=>Number(n.toFixed(1));
    const deltas={},priorValues={};
    let zero=false,incomplete=false;
    function row(key,label,display,coverage){
      const line=element(body,'tr');
      line.dataset.metric=key;
      element(line,'th',null,label).scope='row';
      let valid=!missing&&!partial;
      for(const t of periods){
        const value=t.count?display(t[key]):'—';
        const cell=element(line,'td',null,value);
        const note=t.count&&coverage?.(t);
        if(note)element(cell,'small',null,note);
        if(!Number.isFinite(t[key]) || value==='—' || note){
          incomplete=true;
          valid=false;
        }
      }
      const a=current[key],b=previous[key];
      let delta='—';
      if(valid){
        priorValues[key]=display(b);
        if((key==='usd'||key==='cacheDeltaUSD') && a!==b && display(a)===priorValues[key])
          element(details,'div','hub-copy hub-compare-raw',label+' · '+tr('未舍入美元金额')+' · '+
            tr('本期')+' $'+a+' · '+tr('上期')+' $'+b);
        if(key==='rate')delta=signed(deltas[key]=format(a-b))+tr(' 个百分点');
        else if(b>0)delta=signed(deltas[key]=format((a-b)*100/b))+'%';
        else zero=true;
      }
      deltaStyle(element(line,'td',null,delta),key,deltas[key]);
    }
    row('count',tr('响应次数'),fmt);
    row('total',tr('累计 Token'),fmt);
    row('output',tr('输出 Token'),fmt);
    row('rate',tr('缓存命中率'),percentage,t=>t.cacheCoverage!=null && t.cacheCoverage<100 &&
      tr`输入覆盖 ${coveragePercent(t.cacheCoverage)}`);
    for(const [key,title] of [['usd',tr('API 估算')],['cacheDeltaUSD',tr('缓存估算价差')]])
      row(key,title,n=>priceText(n,report.pricing),t=>t.priced<t.count && priceCoverage(t));
    if(missing||partial)element(box,'div','hub-copy',prior.limited?
      [tr('上期数据不完整，暂不比较。'),gapCounts(prior,tr)].filter(Boolean).join(' '):
      missing?tr('有一期无匹配记录，暂不比较。'):tr('记录不完整或已过期，暂不计算变化。'));
    else {
      const changes=new Map();
      for(const [items,sign] of [[rows,1],[before,-1]])for(const r of items)
        if(r.model)changes.set(r.model,(changes.get(r.model)||0)+sign*r.total);
      const top=[...changes].filter(([,n])=>n).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])).slice(0,3);
      if(top.length){
        const shifts=element(box,'div','hub-shift',tr('模型 Token 变化'));
        for(const [name,n] of top){
          const sign=n>0?'+':'-';
          const part=btn(shifts,'',name+' '+sign+(Math.abs(n)>=1e6?short(Math.abs(n)):fmt(Math.abs(n))),()=>{
            if(!part.isConnected || !part.checkVisibility())return;
            toggleModel(name);
            // A one-period model has no comparable shift after filtering.
            if(!root.activeElement)home.querySelector('[data-opt=clear-model]')?.focus({preventScroll:true});
          });
          part.dataset.opt='shift-'+name;
          part.setAttribute('aria-pressed',String(model===name));
          part.title=name+' '+sign+fmt(Math.abs(n));
          part.setAttribute('aria-label',tr('筛选')+' · '+tr('模型')+' '+part.title+' Token');
        }
      }
      if(zero)element(box,'div','hub-copy',tr('上期为零时不计算变化百分比。'));
    }
    if(!partial && !missing && incomplete)element(box,'div','hub-copy',tr('覆盖不足的指标不计算变化。'));
    box.append(details);
    if(!partial && !missing)return {deltas,priorValues,priorTotal:previous.total};
  }
  function paint(delivery=false,newScan=false){
    clearTimeout(priceTimer);
    const comparisonOpen=home.querySelector('.hub-compare-details')?.open===true;
    expandedInfo=new Set([...home.querySelectorAll('.pt-info[aria-expanded=true]')].map(n=>n.dataset.opt));
    if(newScan)for(const key of expandedInfo)if(key?.startsWith('group-project-'))expandedInfo.delete(key);
    const at=root.activeElement?.dataset?.opt,pos=panel.scrollTop;
    const cursor=at?.startsWith('heat-')?at:null;
    tariffScroll=home.querySelector('.hub-tariffs')?.scrollTop??tariffScroll;
    // Preserve open native pickers and partially typed dates while a new
    // snapshot or tariff arrives. Change the results and timestamp in place.
    const keep=delivery && home.querySelector('.hub-filters');
    if(keep) {
      for(const node of [...home.children]) if(node!==keep) node.remove();
      keep.querySelector('.hub-time')?.remove();
    } else home.replaceChildren();
    const status=(title,copy,settingsKey)=>{
      const box=element(home,'div','hub-status');
      element(box,'strong',null,title);
      if(copy)element(box,'p',null,copy);
      else box.append(clear);
      if(settingsKey) btn(box,'hub-link',tr('打开功能设置'),()=>switchTo('settings',true));
    };
    if(!active()||!prefs.localStats) {
      status(tr('用量概览未启用'),tr('在功能设置中开启统计和用量概览。'),true);return;
    }
    function clearFilters(){
      model=effort='';
      if(project){dropProject();load(false,false);}
      else paint();
      focusFilter('model');
    }
    const filters=keep||element(home,'div','hub-filters');
    let clear=filters.querySelector('[data-opt=clear-filters]');
    const secondary=keep?filters.querySelector('.hub-secondary'):toolbar(filters);
    const [first,last]=bounds();
    const all=(report?.rows||[]).filter(r=>report.grain || r.day>=first&&r.day<=last);
    function filter(key,val,title,change) {
      const unique=new Set(all.map(r=>r[key]||'?'));
      if(comparing)for(const r of report?.previous?.rows||[])unique.add(r[key]||'?');
      if(val) unique.add(val);
      const prior=keep && filters.querySelector('[data-opt='+key+']');
      if(prior && prior===root.activeElement) return;
      const field=pickOne(secondary,title,val,[['',title],...[...unique].sort().map(k=>[k,k==='?'?tr('未知'):k])],v=>{change(v);paint();},key);
      if(prior)prior.replaceWith(field);
    }
    filter('model',model,tr('全部模型'),v=>{model=v;});
    filter('effort',effort,tr('全部档位'),v=>{effort=v;});
    const choices=selectableProjects();
    const oldProject=secondary.querySelector('[data-opt=project]');
    if(choices){
      const items=[['',tr('全部项目')],...choices.map(p=>[p.id,overviewProjectName(choices,p.id)])];
      if(!oldProject || oldProject!==root.activeElement){
        const field=pickOne(secondary,tr('项目筛选'),project?.id||'',items,v=>chooseProject(v,field),'project');
        if(oldProject)oldProject.replaceWith(field);
      }
    }else oldProject?.remove();
    if(!keep){
      if(policy.history) agents?.toggle(filters);
      else btn(filters,'hub-link',tr('跨会话已关闭'),()=>{switchTo('settings');category='privacy';syncControls();}).dataset.opt='history-off';
      if(drill) btn(filters,'hub-link',tr('返回原时段'),()=>{
        project=drill.project?.snapshot===report?.projectSnapshot?drill.project:null;
        ({period,from,to,draft,heatKey,metric,mixBy,model,effort,scroll:restoreScroll,drill}=drill);
        load(false,false);
        home.querySelector('[data-opt=days]')?.focus({preventScroll:true});
      }).dataset.opt='restore';
      if(period==='custom') customDates(filters);
    }
    if((model||effort||project) && !clear){
      clear=btn(filters,'hub-link',tr('清空筛选'),clearFilters);
      clear.dataset.opt='clear-filters';
    }
    if(report && !report.unavailable) {
      const line=element(filters,'div','hub-time');
      element(line,'span','hub-stamp');
      if(comparable())compareToggle(line);
      updateTime();
    }
    if(!extended&&!keep)element(filters,'span','hub-upgrade',tr('当前适配器仅支持近 7 天目录抽样。完全退出 Codex 并从增强入口重启后可查看完整历史。'));
    if(projectReset)element(home,'div','hub-project-reset hub-partial',tr('项目快照已失效，已清除项目筛选。')).setAttribute('role','status');
    if(model || effort || project){
      const chips=element(home,'div','pt-chips');
      const projectLabel=project && overviewProjectName(choices||[],project.id);
      for(const [key,name,title] of [['model',model,tr('模型')],['effort',effort,tr('档位')],['project',projectLabel,tr('项目')]]){
        if(!name)continue;
        const text=title+' · '+(name==='?'?tr('未知'):name);
        const chip=btn(chips,'pt-chip',text+' ×',()=>{
          if(key==='project'){
            dropProject();load(false,false);focusFilter('project');return;
          }
          if(key==='model')model='';else effort='';
          paint();
          focusFilter(key);
        });
        chip.setAttribute('aria-label',tr`移除「${text}」筛选`);
        chip.dataset.opt='clear-'+key;
      }
    }
    const rows=selectedRows(all);
    verifyIndex(home);
    const comparison=comparing&&comparable()&&report&&!report.unavailable?comparePeriods(rows,comparisonOpen):null;
    const deltas=comparison?.deltas;
    let snapshot=null;
    if(report===undefined){
      const loading=element(home,'div','hub-skeleton');
      loading.setAttribute('role','status');
      element(loading,'span','hub-copy',tr('正在汇总本地用量…'));
      const cards=element(loading,'div',hasPricing?'hub-cards hub-with-cost':'hub-cards');
      for(let i=0;i<(hasPricing?4:3);i++)element(cards,'div','hub-card');
      element(loading,'div','hub-block');
    }
    else if(report===null) status(tr('无法读取本地用量'),tr('请检查本地会话目录或稍后刷新。'));
    else if(report.unavailable) {
      if(period==='cycle' && report.cycleConflict)status(tr('暂无可确认的周限额周期'),tr('存在多个周额度周期，无法确定用量范围。'));
      else if(period==='cycle')status(tr('暂无可确认的周限额周期'),prefs.quota?tr('未找到可核实的有效周限额。请打开已上报额度的会话或选择其他时段。'):tr('请先开启账号额度，或选择其他时段。'),!prefs.quota);
      else status(tr('日期无效'),tr('请选择有效的起止日期。'));
    } else if(rows.length) {
      const t=sum(rows),ms=new Set(rows.map(r=>r.model||'?')),chart=timeline(rows,first,last);
      const activeCount=activeRoots(rows);
      cards(home,t,chart.series,ms,activeCount,comparison);
      agents?.split(home,source,report,rows,t,percentage,!model&&!effort);
      matrix(home,chart,cursor,rows,t);
      const {groups,projectGroups}=models(home,rows,ms,t);
      snapshot={get report(){return report;},exclusions:exclusions(),slots:chart.slots.filter(s=>s?.inRange),total:t,
        groups,projectGroups,source,period,model,effort,first,last,activeCount,deltas};
    } else {
      status(source==='thread'&&!id?tr('尚未选择本地会话'):tr('没有符合条件的响应'),
        model||effort||project?'':tr('可以切换统计时段或统计来源。'));
      if (report.pricing) {
        const line=element(home,'div','hub-block hub-label');
        element(line,'strong',null,tr('API 估算'));
        currency(line);togglePrices(line);
        if (pricesOpen) priceDetails(home,sum([]),new Set());
      }
    }
    exports.menu(filters,snapshot);
    const table=home.querySelector('.hub-tariffs');
    if(table) table.scrollTop=tariffScroll;
    if(report)scopeNote(snapshot?.total);
    if(at) {
      let target=[...home.querySelectorAll('[data-opt]')].find(e=>e.dataset.opt===at);
      if(target?.disabled&&(at==='prev-day'||at==='next-day'))target=home.querySelector('[data-opt=apply]');
      if(newScan && (/^(group-)?project-/.test(at) || distribution==='projects' && at.startsWith('segment-')))
        target=home.querySelector('[data-opt=distribution-projects]')||home.querySelector('[data-opt=scope-device]');
      if(!target && /^(heat|metric|currency)-/.test(at))
        target=home.querySelector('.hub-cell[tabindex="0"]')||home.querySelector('[data-opt=days]');
      target?.focus({preventScroll:true});
    }
    if(restoreScroll!=null&&report){
      panel.scrollTop=restoreScroll;
      restoreScroll=undefined;
      home.querySelector('.hub-cell[aria-selected=true]')?.focus({preventScroll:true});
    }else panel.scrollTop=pos;
  }
  function forget() {
    dropProject();
    clearTimeout(priceTimer);
    comparing=filtersOpen=false;
    report=lastDevice=heatKey=drill=restoreScroll=undefined;
    homeScroll=tariffScroll=requested=scan=0;
    binding=-1;
    exports.close();
    home.replaceChildren();
    wake?.(true);
  }
  return {cycle(){
      dropProject();
      source=startSource();period='cycle';metric='total';pricesOpen=false;
      model=effort='';heatKey=drill=restoreScroll=undefined;homeScroll=tariffScroll=0;
      switchTo('home',true);
    },
    quotaAlerts(restore){
      if(page!=='quota'||!policy.reviewed||document.hidden)return;
      quotaOrigin={epoch,restore};
      switchTo('settings');
      design.showCategory('alerts','lowAlert');
    },
    openDay:date=>openDay(date,true),
    notify:()=>wake?.(true),
    forget,paused,currency,icon,openModelCache,indexRequest,sessionView,prepareSession,motionVisible,focusMotion,
    cover,protectDraft,
    shortcut(next){
      if (page==='home' && next==='home') { close(); return panel.hidden; }
      if (opened()) origin='rail';
      open(next,true);
      return page===next && !panel.hidden;
    },
    fromRail:()=>origin==='rail',returnTarget,open,opened,place,render,reset,escape,back:goBack,badge,sync:rail.sync,button:rail.button,
    menuOpen:rail.menuOpen,closeMenu:rail.closeMenu,
    dispose(){shade.remove();document.removeEventListener('visibilitychange',visibility);sparkSize.disconnect();exports.dispose();clearTimeout(priceTimer);wake?.(false);rail.dispose();},request,deliver,wait};
}

