function priceText(usd,info,unit=false) {
  const yuan=prefs.currency!=='USD', rate=yuan?info?.fx:1;
  if(!Number.isFinite(usd)||usd<0||!Number.isFinite(rate)||rate<=0) return '—';
  const n=usd*rate, sign=yuan?'¥':'$';
  if(n>0 && n<.0001) return '<'+sign+'0.0001';
  return sign+n.toLocaleString(uiLocale,{minimumFractionDigits:2,maximumFractionDigits:unit||n>0&&n<.1?4:2});
}
function priceCoverage(c) {
  return tr`已计价 ${fmt(c.priced)} / ${fmt(c.count)} 次`;
}

// The visible overview owns one temporary scan. Never request it from a popover.
function createCenter() {
  const extended=options.overviewRanges===true;
  const startSource=()=>policy.history?'device':'thread';
  const agents=typeof createAgentOverview==='function'?createAgentOverview(load):null;
  let page='', origin='', previous='overview', source=startSource(), serial=0, requested=0, scan=0, report, binding=-1;
  const preferred=()=>extended && options.choices.overviewPeriod?.includes(prefs.overviewPeriod)?prefs.overviewPeriod:'7';
  let model='',effort='',metric='total',period=preferred(),from='',to='',draft=[];
  let priceTimer;
  let pricesOpen=false,reprice=0,force=false,updating=false,lastDevice,wake;
  let modelMetric='total',opener;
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
  const rail=createRailEntry(()=>opened()?close():open('home',true));
  const dock=element(panel,'header','hub-head');
  panel.prepend(dock);
  dock.hidden=true;
  const inner=element(dock,'div','hub-inner');
  const paths={
    brand:'M3 6h5m4 0h9M3 12h12m4 0h2M3 18h7m4 0h7M8 4v4m7 2v4m-5 2v4',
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
  const names={home:tr('概览'),stats:tr('当前会话明细'),quota:tr('账号额度'),settings:tr('设置')};
  const pages=new Map();
  for (const [key,name] of Object.entries(names))
    pages.set(key,btn(tabs,'hub-'+key,name,()=>switchTo(key,true)));
  const detail=pages.get('stats');
  function badge(show) {
    rail.badge?.(show);
    pages.get('settings').classList.toggle('pt-has-release',show);
  }
  detail.textContent=tr('当前会话明细与导出 ›');
  detail.title=tr('查看当前会话的全部统计，单独筛选或导出');
  const refresh=btn(inner,'hub-circle hub-refresh',tr('重新读取概览'),()=>load(false,true,true),'refresh');
  btn(inner,'hub-circle hub-dismiss',tr('关闭 DexGraft (Esc)'),close,'close');
  const home=element(panel,'section','hub-overview');
  home.hidden=true;
  const statsTab=nav.querySelector('.stats-tab');
  if(statsTab) {
    statsTab.lastChild.textContent=tr('用量概览');
    statsTab.onclick=()=>open(prefs.localStats?'home':'stats');
  }
  if(typeof settingHints==='function') settingHints();
  const search=settings.querySelector('.pt-search input');
  function reset() {
    if (!page) return;
    modelMetric='total';
    page=origin='';opener=null;dock.hidden=home.hidden=true;
    report=undefined;requested=0;source=startSource();model=effort=from=to='';draft=[];metric='total';period=preferred();pricesOpen=false;
    wake?.(true);
    home.replaceChildren();panel.removeAttribute('data-hub');panel.removeAttribute('aria-modal');
    rail.button()?.setAttribute('aria-expanded','false');
    if (host.hasAttribute('data-pt-detached')) {host.remove();host.removeAttribute('data-pt-detached');}
  }
  function close() {
    const focus=returnTarget();
    showPanel(false);
    (visible(focus)?focus:triggers.find(visible))?.focus({preventScroll:true});
  }
  function goBack() {
    if (origin==='rail'||kind!=='composer') return close();
    view=previous;
    showPanel(true,false);
    (configure.checkVisibility()?configure:panel).focus({preventScroll:true});
  }
  function escape(e) {
    if (e.composedPath().includes(search) && search.value) return;
    e.stopPropagation();e.preventDefault();close();
  }
  function place() {
    const z=panel.currentCSSZoom||1,w=document.documentElement.clientWidth/z,h=document.documentElement.clientHeight/z;
    const width=Math.min(1160,Math.max(1,w-(w<620?12:48)));
    const height=Math.min(1080,Math.max(1,h-(h<570?12:Math.min(48,h*.055))));
    const round=n=>Math.round(n*100)/100+'px';
    const styles={width:round(width),height:round(height),maxHeight:'none',maxWidth:'none',left:round((w-width)/2),top:round((h-height)/2)};
    for (const [key,v] of Object.entries(styles)) if (panel.style[key]!==v) panel.style[key]=v;
  }
  function open(next,viaRail=false) {
    if(!page) {opener=target;previous=view;origin=viaRail?'rail':'popover';period=preferred();}
    if(!host.isConnected) {
      host.setAttribute('data-pt-detached','');document.body.append(host);
    }
    switchTo(next);
  }
  function switchTo(next,focusTab=false) {
    if(!policy.reviewed) next='settings';
    if (page===next) {panel.scrollTop=0;return;}
    page=next;
    if (page!=='home') {
      requested=0;report=undefined;home.replaceChildren();
      wake?.(true);
    }
    view=next==='stats'||next==='quota'?next:'overview';
    showPanel(true,next==='settings',true);
    panel.scrollTop=0;
    (focusTab&&next!=='stats'?pages.get(next):panel).focus({preventScroll:true});
  }
  function load(clear=true,rescan=true,refresh=false) {
    if(clear) model=effort='';
    requested=++serial;binding=epoch;
    if(rescan) {scan=requested;reprice=0;force=refresh;}
    // A preview must match the same period, scope, local day and binding.
    if(!refresh) report=extended && source==='device' && period==='7' && lastDevice?.epoch===epoch &&
      lastDevice.agents===prefs.includeAgents &&
      Date.now()-lastDevice.at<30000 && dayKey(new Date(lastDevice.data.at))===dayKey(new Date())?lastDevice.data:undefined;
    updating=!!report;
    wake?.(true);
    paint();
  }
  function request() {
    if(page!=='home'||panel.hidden||!active()||!prefs.localStats||!requested||binding!==epoch) return null;
    return {scope:source,ticket:requested,scan,period,force,...(agents?{includeAgents:policy.history&&prefs.includeAgents}:{}),
      ...(period==='custom'?{from,to}:{}),...(reprice?{reprice}:{})};
  }
  function deliver(n,data,t) {
    if (t!==epoch||!request()||n!==requested) return false;
    report=data;updating=false;
    if(source==='device' && extended) lastDevice=period==='7' && data?.grain?{data,epoch,agents:prefs.includeAgents,at:Date.now()}:null;
    paint(true); return true;
  }
  function render() {
    if(!active()||!prefs.localStats||lastDevice?.epoch!==epoch) lastDevice=null;
    renderEstimate();
    host.dataset.tone=prefs.indicatorTone;
    host.dataset.density=prefs.density;
    host.toggleAttribute('data-pt-warn',(value?.context?.percent??-1)>=Number(prefs.warn));
    if (statsTab) {
      const label=prefs.localStats?tr('用量概览'):tr('模型对比');
      if (statsTab.lastChild?.nodeType===3) statsTab.lastChild.textContent=label;
    }
    if(!page) return;
    if (page==='stats' && (!active() || !prefs.localStats && !prefs.modelCache) ||
        page==='quota' && (!active()||!prefs.quota)) return switchTo('home');
    const enabled=active() && kind==='composer';
    detail.hidden=page!=='home' || !enabled || !prefs.localStats;
    if(detail.hidden && detail.parentElement!==tabs) tabs.append(detail);
    pages.get('home').textContent=page==='stats'?tr('← 返回概览'):tr('概览');
    pages.get('quota').hidden=!enabled || !prefs.quota;
    for(const [key,b] of pages) b.setAttribute('aria-pressed',String(page===key || key==='home' && page==='stats'));
    dock.hidden=false; ret.hidden=origin==='rail'||!policy.reviewed;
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
      if (epoch!==binding) {requested=0;report=undefined;source=startSource();model=effort='';}
      if(!active()||!prefs.localStats) { requested=0;report=undefined;paint(); }
      else if(!requested) load(false);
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
  function timeFilter(filters) {
    const items=[['today',tr('今天')],['yesterday',tr('昨天')],['24h',tr('最近 24 小时')],['3',tr('近 3 天')],['7',tr('近 7 天')],
      ['week',tr('本周')],['month',tr('本月')],['30',tr('近 30 天')],['cycle',tr('本轮周限额')],['all',tr('全部时间')],['custom',tr('自定义日期')]];
    pickOne(filters,tr('统计时段'),period,extended?items:items.filter(([k])=>['today','yesterday','3','7','week'].includes(k)),v=>{
      if(v==='custom') {
        if (!from) [from,to]=bounds();
        draft=[from,to];
      }
      period=v;
      if(!options.blocked && extended && options.choices.overviewPeriod?.includes(v) && v!==prefs.overviewPeriod) {
        prefs.overviewPeriod=v;
        changed();
      }
      if(extended) load(false,false);else paint();
    },'days');
  }
  function customDates(parent) {
    const wrap=element(parent,'div','hub-custom'), fields=[];
    const today=dayKey(new Date());
    for(const [i,name] of [tr('起始日期'),tr('结束日期')].entries()){
      if(i) element(wrap,'span',null,tr('至'));
      const el=element(wrap,'input');
      el.type='date';el.min='1000-01-01';el.max=today;el.required=true;
      el.value=draft[i];el.dataset.opt=i?'to':'from';el.setAttribute('aria-label',name);
      el.oninput=()=>{draft[i]=el.value;};
      el.onkeydown=e=>{if(e.key==='Enter'&&e.isTrusted){e.stopPropagation();apply();}};
      fields.push(el);
    }
    function apply(){
      if(!fields.every(el=>el.reportValidity())) return;
      [from,to]=draft=fields.map(el=>el.value).sort();
      load(false,false);
    }
    btn(wrap,'hub-link',tr('应用'),apply).dataset.opt='apply';
  }
  function pickOne(parent,name,activeKey,items,change,key) {
    const select=element(parent,'select','hub-filter');select.dataset.opt=key;
    select.setAttribute('aria-label',name);
    for(const [k,v] of items) element(select,'option',null,v).value=k;
    select.value=activeKey;
    select.onchange=e=>{if(e.isTrusted) change(select.value);};
    return select;
  }
  const compact=n=>uiLocale==='en'?compactEnglish(n):!Number.isFinite(n)?'—':n>=1e8?Number((n/1e8).toFixed(2))+' 亿':n>=1e4?Number((n/1e4).toFixed(1))+' 万':fmt(n);
  const percentage=n=>Number.isFinite(n)?Number(n.toFixed(1))+'%':'—';
  const sum=overviewSum;
  function chart(parent,points,key) {
    const vals=points.map(p=>p?.[key]), peak=key==='rate'?100:Math.max(...vals.filter(Number.isFinite),1e-12);
    const s=svg(parent,'svg',{viewBox:'0 0 250 36',preserveAspectRatio:'none','aria-hidden':'true',class:'hub-spark'});
    const step=250/Math.max(1,vals.length-1);
    let batch=[];
    function flush(){
      if(!batch.length)return;
      if(batch.length===1) {
        svg(s,'circle',{cx:batch[0][0],cy:batch[0][1],r:2,fill:'currentColor'});
      } else {
        const path='M'+batch.map(([x,y])=>x+' '+y).join(' L');
        svg(s,'path',{d:path+' V36 H'+batch[0][0]+' Z',fill:'currentColor',opacity:'.08'});
        svg(s,'path',{d:path,fill:'none',stroke:'currentColor','stroke-width':1.5,'vector-effect':'non-scaling-stroke'});
      }
      batch=[];
    }
    vals.forEach((v,i)=>{if (!Number.isFinite(v)) flush();else batch.push([i*step,34-v/peak*31]);});
    flush();
  }
  function cards(parent,t,buckets,ms) {
    const line=element(parent,'div','hub-cards');
    for (const [key,title,main,sub,more] of [
      ['count',tr('响应次数'),fmt(t.count),(ms.size-Number(ms.has('?')))+tr(' 个已识别模型'),tr('已排除重复上报')],
      ['total',tr('累计 Token'),compact(t.total),compact(t.input)+tr(' 输入 / ')+compact(t.output)+tr(' 输出'),tr('含缓存输入')],
      ['rate',tr('缓存命中率'),percentage(t.rate),t.base?tr`已复用 ${tokenCount(t.cached,compact)}`:tr('暂无可比输入'),t.base?tr('可比输入 ')+compact(t.base):tr('不计作零命中')]
    ]) {
      const card=element(line,'article','hub-card');
      const top=element(card,'div','hub-label',title); icon(element(top,'span','hub-mark'),key);
      const big=element(card,'strong','hub-number',main);
      big.title=key==='rate'?percentage(t.rate):fmt(t[key]);
      element(card,'div','hub-copy',sub);
      element(card,'div','hub-copy',more);
      chart(card,buckets,key);
    }
    if (report.pricing) {
      line.classList.add('hub-with-cost');
      const card=element(line,'article','hub-card hub-price-card');
      const top=element(card,'div','hub-label',tr('API 估算'));
      currency(top);
      const amount=element(card,'strong','hub-number',priceText(t.usd,report.pricing));
      amount.title=priceText(t.usd,report.pricing,true)+tr(' · OpenAI 标准价，不代表实际扣费');
      element(card,'div','hub-copy',t.priced?priceCoverage(t)+(t.priced<t.count?tr(' · 部分'):''):tr('暂无可计价响应'));
      togglePrices(card,report.pricing);
      chart(card,buckets,'usd');
      if (pricesOpen) priceDetails(parent,t,ms);
    }
  }
  function currency(parent) {
    const box=element(parent,'div','hub-tabs hub-currency');
    navigateButtons(box,tr('API 估算币种'));
    for (const [key,label] of [['CNY',tr('人民币')],['USD',tr('美元')]]) {
      const b=btn(box,'',key,()=>{
        if(prefs.currency===key||options.blocked||!options.choices.currency?.includes(key)) return;
        prefs.currency=key;changed();paint();
      });
      b.dataset.opt='currency-'+key;b.disabled=!!options.blocked;
      b.title=label;b.setAttribute('aria-label',label);
      b.setAttribute('aria-pressed',String(key===prefs.currency));
    }
  }
  function togglePrices(parent,p) {
    const fail=p.priceError || prefs.currency==='CNY' && p.fxError;
    const label=pricesOpen?tr('收起单价与明细'):fail?tr('更新失败 · 查看价格'):tr('单价与明细');
    const b=btn(parent,'hub-price-link',label+(pricesOpen?'  ▴':'  ▾'),()=>{pricesOpen=!pricesOpen;paint();});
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
    const time=tr('OpenAI 标准价 · ')+source(p.source)+' '+p.date;
    const fx=!cny?'':Number.isFinite(p.fx)&&p.fx>0?tr('  /  1 美元 ≈ ')+Number(p.fx.toFixed(4))+tr(' 元 · 欧洲央行 ')+p.fxDate+tr('（')+source(p.fxSource)+tr('）'):tr('  /  暂无可用汇率');
    element(box,'div','hub-copy hub-source',time+fx);
    const stamp=at=>dayKey(new Date(at))+' '+clock(at);
    const times=[p.priceAt&&tr('单价 ')+stamp(p.priceAt),cny&&p.fxAt&&tr('汇率 ')+stamp(p.fxAt)].filter(Boolean);
    if(times.length) element(box,'div','hub-copy',tr('上次更新成功 · ')+times.join(' / '));
    function warn(name,code) {
      const reason=({HTTP_403:tr('HTTP 403，访问被拒，请检查代理'),HTTP_407:tr('HTTP 407，代理需要认证'),
        DNS:tr('域名解析失败'),PROXY:tr('代理不可用'),TLS:tr('安全连接失败'),CONNECT:tr('无法连接'),TIMEOUT:tr('连接超时'),
        FORMAT:tr('数据校验失败'),LIMIT:tr('响应过大'),NETWORK:tr('网络请求失败')})[code]||code?.replace('_',' ');
      element(box,'div','hub-price-warning',name+tr('更新失败')+(reason?' · '+reason:'')+tr('。沿用上方数据。'));
    }
    if(p.priceError) warn(tr('单价'),p.priceIssue);
    if(cny&&p.fxError) warn(tr('汇率'),p.fxIssue);
    if(t.priced) {
      const parts=element(box,'div','hub-cost-parts');
      for (const [key,label] of [['inputUSD',tr('普通输入')],['readUSD',tr('缓存读取')],['writeUSD',tr('缓存写入')],['outputUSD',tr('输出（含推理）')]]) {
        const part=element(parts,'div');
        element(part,'span','hub-copy',label);
        element(part,'strong',null,priceText(t[key],p));
      }
      showCacheDelta(box,t,p);
    }
    const coverage=[priceCoverage(t),t.long?tr`其中长上下文 ${fmt(t.long)} 次`:'',
      t.missingRate?tr('缺模型或单价 ')+fmt(t.missingRate)+tr(' 次未计入'):'',
      t.missingUsage?tr('缓存分项缺失或异常 ')+fmt(t.missingUsage)+tr(' 次未计入'):'',
      t.assumed?fmt(t.assumed)+tr(' 次未报告写入量，按 0 估算'):''].filter(Boolean).join(' · ');
    element(box,'div','hub-copy',coverage);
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
    element(box,'div','hub-copy',tr('按每次响应计价。分长短档的模型单次输入超过 ')+fmt(p.threshold)+tr(' Token 时，整次按长档计价。缓存写入按 30 分钟，已从普通输入中扣除。'));
    element(box,'div','hub-copy',tr('按当前标准价折算，仅含文本 Token，未计工具费、加速或折扣，不代表订阅扣款。'));
  }
  function timeline(rows,first,last) {
    const grain=report.grain||'hour', q=grain==='quarter', daily=grain==='day', monthly=grain==='month';
    const pad=n=>String(n).padStart(2,'0');
    const span=1+(Date.parse(last)-Date.parse(first))/864e5;
    const width=monthly?12:daily?(span>42?28:7):24;
    const labels=[],slots=[],ticks=[],series=[];
    const key=(d,h,m)=>monthly?d.slice(0,7):daily?d:d+' '+pad(h)+':'+pad(m||0);
    const map=new Map();
    for(const r of rows){
      const k=key(r.day,r.hour,r.minute);
      if(!map.has(k)) map.set(k,[]);
      map.get(k).push(r);
    }
    const add=(k,index)=>{
      const t=sum(map.get(k)||[]);
      slots[index]={t,k};
      if(t.count||k>=low && k<=high) series.push(t);
    };
    const edge=d=>key(dayKey(d),d.getHours(),q?Math.floor(d.getMinutes()/15)*15:0);
    const low=report.grain?edge(new Date(report.start)):first;
    const high=report.grain?edge(new Date(report.end-1)):edge(new Date(report.at));
    if(monthly){
      // Only years with samples need a row even for a very wide custom range.
      for(const year of [...new Set(rows.map(r=>r.day.slice(0,4)))].sort()){
        labels.push(year);
        for(let i=1;i<=12;i++) add(year+'-'+pad(i),slots.length);
      }
      for(let i=1;i<=12;i++) ticks.push(uiLocale==='en'?pad(i):i+'月');
    } else {
      const skip=daily?(new Date(first).getUTCDay()+6)%7:0;
      const start=Date.parse(first)-skip*864e5;
      for(let i=0;i<span+skip;i++){
        const d=new Date(start+i*864e5).toISOString().slice(0,10);
        const label=d.slice(5).replace('-','/');
        if(daily){
          if(i%width===0)labels.push(label);
          if(i>=skip)add(d,i);
        } else {
          const parts=q?4:1;
          if(q) for(const minute of ['00','15','30','45'])labels.push((minute==='00'?label+' ':'')+minute+(uiLocale==='en'?'m':'分'));
          else labels.push(label);
          for(let h=0;h<24;h++)for(let m=0;m<parts;m++){
            add(key(d,h,m*15),(i*parts+m)*24+h);
          }
        }
      }
      for(let i=0;i<width;i++) ticks.push(daily?width>7&&i%7?'':(uiLocale==='en'?'MTWTFSS':'一二三四五六日')[i%7]:i%4?'':pad(i));
    }
    return {labels,slots,ticks,series,unit:monthly?tr('月'):daily?tr('天'):q?tr('15 分钟'):tr('小时')};
  }
  function matrix(parent,{labels,slots,ticks,unit},cursor) {
    const box=element(parent,'section','hub-block');
    const title=element(box,'div','hub-label');
    const heading=element(title,'strong',null,tr('用量热力图 · 每')+unit);
    const switches=element(title,'div','hub-tabs');
    navigateButtons(switches,heading.textContent);
    const opts={total:tr('Token'),count:tr('响应'),output:tr('输出'),...(report.pricing?{usd:tr('费用')}:{})};
    for(const [k,v] of Object.entries(opts)) {
      const b=btn(switches,'',v,()=>{metric=k;paint();});
      b.setAttribute('aria-pressed',String(metric===k));b.dataset.opt='metric-'+k;
    }
    const grid=element(box,'div','hub-grid');
    box.style.setProperty('--columns',ticks.length);
    if(report.grain==='quarter') grid.classList.add('hub-quarters');
    grid.setAttribute('role','grid');grid.setAttribute('aria-readonly','true');
    grid.setAttribute('aria-label',tr`按本地时间分组，每格按${unit}统计，颜色越鲜明用量越高。`);
    const peak=Math.max(1e-12,...slots.map(s=>s?.t[metric]||0).filter(Number.isFinite));
    const hover=element(box,'div','hub-legend');
    const hint=tr('本地时间 · 灰色表示无样本');
    const tip=element(hover,'span',null,hint);
    const ramp=element(hover,'span','hub-ramp',tr('少'));
    for(const n of [0,1,2,3,4]) element(ramp,'i').dataset.level=n;
    element(ramp,'span',null,tr('多'));
    let selected,firstSample;
    for(const [i,label] of labels.entries()){
      const row=element(grid,'div');
      row.setAttribute('role','row');
      element(row,'span','hub-day',label).setAttribute('role','rowheader');
      for(let h=0;h<ticks.length;h++){
        const slot=slots[i*ticks.length+h];
        if(!slot){element(row,'span').setAttribute('aria-hidden','true');continue;}
        const {t:s,k}=slot,n=s[metric],cell=element(row,'i');
        cell.setAttribute('role','gridcell');
        cell.setAttribute('aria-colindex',String(h+2));
        cell.tabIndex=-1;cell.dataset.opt='heat-'+k;
        if(cell.dataset.opt===cursor) selected=cell;
        if(!firstSample && s.count) firstSample=cell;
        // Equal intervals keep mid-range activity distinct. Reserve zero for missing samples.
        cell.dataset.level=s.count && Number.isFinite(n)?Math.max(1,Math.ceil(4*n/peak)):0;
        const text=metric==='usd'?priceText(n,report.pricing)+' · '+priceCoverage(s):
          metric==='total'?tokenCount(n):fmt(n)+' '+opts[metric];
        cell.title=k+' · '+(s.count?text:tr('无样本'));
        cell.setAttribute('aria-label',cell.title);
      }
    }
    const axis=element(grid,'div');
    axis.setAttribute('aria-hidden','true');
    element(axis,'span');
    for(const text of ticks) element(axis,'span','hub-hour',text);
    // One Tab stop even on the largest range. Retain the date, not the cell
    // index, when a refresh changes the first displayed day.
    selected=selected||firstSample||grid.querySelector('i');
    if(selected) selected.tabIndex=0;
    grid.addEventListener('focusin',({target})=>{
      if(selected) selected.tabIndex=-1;
      selected=target;selected.tabIndex=0;
      tip.textContent=selected.title;
    });
    grid.addEventListener('focusout',()=>{tip.textContent=hint;});
    grid.onpointerover=({target})=>{if(target.matches('i'))tip.textContent=target.title;};
    grid.onpointerleave=()=>{tip.textContent=selected && root.activeElement===selected?selected.title:hint;};
    grid.onkeydown=e=>{
      if(e.altKey||e.metaKey||e.isComposing||!e.target.matches('i')) return;
      const row=e.target.parentElement,col=Number(e.target.getAttribute('aria-colindex'))-1;
      let next;
      if(e.key==='Home'||e.key==='End'){
        const cells=(e.ctrlKey?grid:row).querySelectorAll('i');
        next=cells[e.key==='Home'?0:cells.length-1];
      } else if(e.ctrlKey) return;
      else if(e.key==='ArrowLeft') next=e.target.previousElementSibling;
      else if(e.key==='ArrowRight') next=e.target.nextElementSibling;
      else if(e.key==='ArrowUp') next=row.previousElementSibling?.children[col];
      else if(e.key==='ArrowDown') next=row.nextElementSibling?.children[col];
      else return;
      e.preventDefault();e.stopPropagation();
      if(next?.matches('i')) next.focus();
    };
  }
  function models(parent,rows,ms,t) {
    overviewModels(parent,rows,ms,t,{btn,compact,percentage,pricing:report.pricing,metric:modelMetric,
      onMetric:key=>{modelMetric=key;paint();},
      onModel:name=>{model=model===name?'':name;paint();panel.scrollTop=0;}});
  }
  function paint(delivery=false){
    clearTimeout(priceTimer);
    const at=root.activeElement?.dataset?.opt,pos=panel.scrollTop;
    const cursor=home.querySelector('.hub-grid i[tabindex="0"]')?.dataset.opt;
    // Preserve open native pickers and partially typed dates while a new
    // snapshot or tariff arrives. Change the results and timestamp in place.
    const keep=delivery && home.querySelector('.hub-filters');
    if(keep) {
      for(const node of [...home.children]) if(node!==keep) node.remove();
      for(const node of keep.querySelectorAll('.hub-time,.hub-partial'))node.remove();
    } else home.replaceChildren();
    const status=(title,copy,settingsKey)=>{
      const box=element(home,'div','hub-status');
      element(box,'strong',null,title);
      element(box,'p',null,copy);
      if(settingsKey) btn(box,'hub-link',tr('打开功能设置'),()=>switchTo('settings',true));
    };
    if(!active()||!prefs.localStats) {
      status(tr('用量概览未启用'),tr('在功能设置中开启统计和用量概览。'),true);return;
    }
    const filters=keep||element(home,'div','hub-filters');
    if(!keep){
      pickOne(filters,tr('统计来源'),source,policy.history?[['device',tr('所有对话')],['thread',tr('当前会话')]]:[['thread',tr('当前会话')]],v=>{source=v;load();},'scope');
      timeFilter(filters);
    }
    const [first,last]=bounds();
    const all=(report?.rows||[]).filter(r=>report.grain || r.day>=first&&r.day<=last);
    function filter(key,val,title,change) {
      const unique=new Set(all.map(r=>r[key]||'?'));
      if(val) unique.add(val);
      const prior=keep && filters.querySelector('[data-opt='+key+']');
      if(prior && prior===root.activeElement) return;
      const field=pickOne(filters,title,val,[['',title],...[...unique].sort().map(k=>[k,k==='?'?tr('未知'):k])],v=>{change(v);paint();},key);
      if(prior)prior.replaceWith(field);
    }
    filter('model',model,tr('全部模型'),v=>{model=v;});
    filter('effort',effort,tr('全部档位'),v=>{effort=v;});
    if(!keep){
      if(policy.history) agents?.toggle(filters);
      else btn(filters,'hub-link',tr('跨会话已关闭'),()=>{switchTo('settings');category='privacy';syncControls();});
      if (model||effort) btn(filters,'hub-link',tr('清除筛选'),()=>{model=effort='';paint();});
      detail.hidden=kind!=='composer';
      filters.append(detail);
      if(period==='custom') customDates(filters);
    }
    if(report && !report.unavailable) {
      const exact=period==='cycle'||period==='24h';
      const label=exact?first+' '+clock(report.start)+' — '+last+' '+clock(report.end-1):first===last?first:first+' — '+last;
      const scope=extended && source==='device'?tr('  ·  本机 ')+fmt(report.files)+tr(' 个对话，跨账号汇总'):'';
      element(filters,'span','hub-time',label+'  ·  '+clock(report.at)+(updating?tr(' 快照 · 正在更新…'):tr(' 更新'))+scope);
    }
    if(!extended&&!keep)element(filters,'span','hub-upgrade',tr('当前适配器仅支持近 7 天目录抽样。完全退出 Codex 并从增强入口重启后可查看完整历史。'));
    const rows=all.filter(r=>(!model||(r.model||'?')===model)&&(!effort||(r.effort||'?')===effort));
    if(report===undefined) status(tr('正在汇总本地用量…'),extended?tr('仅在本机缓存用量记录，不保存对话正文。'):tr('正在读取本机会话。'));
    else if(report===null) status(tr('无法读取本地用量'),tr('请检查本地会话目录或稍后刷新。'));
    else if(report.unavailable) {
      if(period==='cycle')status(tr('暂无可确认的周限额周期'),prefs.quota?tr('请切换到有有效周限额记录的会话，或选择其他时段。'):tr('请先开启账号额度，或选择其他时段。'),!prefs.quota);
      else status(tr('日期无效'),tr('请选择有效的起止日期。'));
    } else if(rows.length) {
      const t=sum(rows),ms=new Set(rows.map(r=>r.model||'?')),chart=timeline(rows,first,last);
      cards(home,t,chart.series,ms);
      agents?.split(home,source,report,rows,t,percentage,!model&&!effort);
      matrix(home,chart,cursor);models(home,rows,ms,t);
    } else {
      status(source==='thread'&&!id?tr('尚未选择本地会话'):tr('没有符合条件的响应'),
        model||effort?tr('可以更换模型、档位或清除筛选。'):tr('可以切换统计时段或统计来源。'));
      if (report.pricing) {
        const line=element(home,'div','hub-block hub-label');
        element(line,'strong',null,tr('API 估算'));
        currency(line);togglePrices(line,report.pricing);
        if (pricesOpen) priceDetails(home,sum([]),new Set());
      }
    }
    const note=element(home,'div','hub-note');
    const children=report?.childrenSkipped||0, skipped=(report?.skipped||0)-children;
    note.textContent=agents&&policy.history?agents.note(report,source):source==='device'?
      (extended?tr('按响应时间汇总本机对话，含归档，不含子代理。'):tr('本机近 7 天目录抽样，不含归档和子代理，不区分登录账号。'))+
      (children?tr('已排除 ')+children+tr(' 份子代理日志。'):'')+(skipped?tr('另跳过 ')+skipped+tr(' 份日志。'):''):tr('只统计当前会话中可归属的响应。');
    if(period==='cycle')note.textContent+=tr('周期按当前会话上报的周限额计算。');
    if(report?.stale) element(filters,'span','hub-partial',tr('刷新失败，显示上次结果'));
    if(report?.limited) element(filters,'span','hub-partial',tr('仅部分数据'));
    if(at) {
      let target=[...home.querySelectorAll('[data-opt]')].find(e=>e.dataset.opt===at);
      if(!target && /^(heat|metric|currency)-/.test(at))
        target=home.querySelector('.hub-grid i[tabindex="0"]')||home.querySelector('[data-opt=days]');
      target?.focus({preventScroll:true});
    }
    panel.scrollTop=pos;
  }
  return {cycle(){source=startSource();period='cycle';metric='total';pricesOpen=false;switchTo('home',true);},
    forget(){report=lastDevice=undefined;requested=0;binding=-1;home.replaceChildren();},
    fromRail:()=>origin==='rail',returnTarget,open,opened,place,render,reset,escape,back:goBack,badge,sync:rail.sync,button:rail.button,
    dispose(){clearTimeout(priceTimer);wake?.(false);rail.dispose();},request,deliver,wait};
}

