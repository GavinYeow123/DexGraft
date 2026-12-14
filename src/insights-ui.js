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
// One curve uses cumulative reports from the active turn. The other uses
// completed, comparable turns. No positional joins against recentResponses.
function speedTrend(parent,points,dynamic,main) {
  const card=element(parent,'div','pt-spark-card');
  const head=element(card,'div','pt-spark-head');
  const title=element(head,'span'),meta=element(head,'span');
  const plot=element(card,'div','pt-speed-plot');
  const legend=element(card,'div','pt-spark-legend');
  const blue=element(legend,'span');
  const note=element(card,'div','pt-speed-note');
  const readout=element(note,'span');
  element(note,'small',null,dynamic?tr('估算'):tr('整轮'));
  // Keep the last completed turn visible between hover/focus events. This
  // also keeps the cursor on the same chart as the user moves across it.
  const detail=!dynamic && prefs.usage?element(card,'div','pt-turn-usage'):null;
  const extraFor=p=>{
    if(!detail || !ok(p))return '';
    const usd=prefs.localStats && typeof priceText==='function'?priceText(p.usd,value?.pricing):'—';
    return [p.input!=null && p.cached!=null?tr('未缓存 ')+fmt(p.input-p.cached):'',
      p.responses>0?tr`${fmt(p.responses)} 次响应`:'',usd==='—'?'':tr('API 估算 ')+usd].filter(Boolean).join(' · ');
  };
  const ok=p=>p?.rate>0 && Number.isFinite(p.rate);
  const hit=p=>prefs.usage && ok(p) && p.input>0 && p.cached!=null &&
    p.cached>=0 && p.cached<=p.input ? p.cached/p.input : null;
  const good=points.filter(ok);
  const cache=points.filter(p=>hit(p)!=null).length>=2;
  const green=cache?element(legend,'span'):null;
  const sum=k=>good.reduce((a,p)=>a+p[k],0);
  // Each live point includes earlier reports so averaging them would double count.
  const mean=dynamic?main.rate:sum('output')*1000/sum('durationMs');
  // Keep labels outside the stretched SVG; both scales share an 8px inset.
  const peak=Math.max(...good.map(p=>p.rate));
  const axis=(top,bottom)=>{
    const ticks=element(plot,'div','pt-speed-axis');
    ticks.setAttribute('aria-hidden','true');
    element(ticks,'span',null,top);
    element(ticks,'span',null,bottom);
  };
  axis(peak>=100000?peak.toExponential(1):rate(peak),'0');
  const box=element(plot,'div',dynamic?'turn-chart':'pt-sample-chart');
  if(cache)axis('100%','0%');
  const W=280,H=72,X=i=>6+i*(W-12)/(points.length-1);
  const Y=fraction=>H-8-(H-16)*fraction;
  const add=(parent,tag,attrs)=>{
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [key,v] of Object.entries(attrs)) node.setAttribute(key,v);
    parent.append(node);return node;
  };
  const svg=add(box,'svg',{viewBox:'0 0 '+W+' '+H,preserveAspectRatio:'none','aria-hidden':true});
  const gradient=add(add(svg,'defs',{}),'linearGradient',{id:'pt-speed-fill',x1:0,x2:0,y1:0,y2:1});
  for(const [offset,a] of [[0,.24],[1,0]]) add(gradient,'stop',{offset,'stop-color':'var(--pt-s)','stop-opacity':a});
  const guide=add(svg,'line',{x1:6,x2:W-6,y1:Y(mean/peak),y2:Y(mean/peak),stroke:'var(--sub)',opacity:.6,'stroke-dasharray':'3 4'});
  const baseline=(dynamic?tr('本轮累计均速 '):tr('图内加权均速 '))+rate(mean)+' tok/s';
  add(guide,'title',{}).textContent=baseline;
  const strokes=['var(--pt-s)','var(--pt-c)'];
  const coords=points.map((p,i)=>[X(i),ok(p)?Y(p.rate/peak):null,hit(p)==null?null:Y(hit(p))]);
  const markers=[];
  for(let n=1;n<=(cache?2:1);n++){
    const stroke=strokes[n-1],width=n===1?2.1:1.65;
    let i=0;
    while(i<coords.length){
      if(coords[i][n]==null){i++;continue;}
      const start=i,first=coords[i++];
      let d='M'+first[0]+' '+first[n];
      while(i<coords.length && coords[i][n]!=null){
        const a=coords[i-1],b=coords[i++],s=(b[0]-a[0])*.4;
        d+=' C'+(a[0]+s)+' '+a[n]+' '+(b[0]-s)+' '+b[n]+' '+b[0]+' '+b[n];
      }
      if(i===start+1) add(svg,'circle',{cx:first[0],cy:first[n],r:2.4,fill:stroke});
      else {
        if(n===1) add(svg,'path',{d:d+' L'+coords[i-1][0]+' '+H+' L'+first[0]+' '+H+' Z',fill:'url(#pt-speed-fill)'});
        add(svg,'path',{d,stroke,'stroke-width':width,'stroke-linecap':'round',fill:'none',class:n===1?'pt-rate-line':'pt-cache-line'});
      }
    }
    const g=add(svg,'g',{fill:stroke});
    add(g,'circle',{r:n===1?6:5,opacity:.22});add(g,'circle',{r:n===1?3.2:2.6});
    markers.push(g);
  }
  const guideX=add(svg,'line',{y1:4,y2:H-3,stroke:'var(--sub)',opacity:.48});
  const short=p=>tr('输出 ')+fmt(p.output)+(p.firstTokenMs!=null?tr(' · 首 Token 延迟 ')+elapsed(p.firstTokenMs):' · '+elapsed(p.durationMs));
  const recent=points.length-1,buttons=[];
  function show(i){
    const hover=i!=null,index=i??recent,p=points[index],pt=coords[index];
    guideX.setAttribute('visibility',hover?'visible':'hidden');
    for(const k of ['x1','x2']) guideX.setAttribute(k,pt[0]);
    markers.forEach((g,k)=>{
      const y=pt[k+1];
      g.setAttribute('visibility',y==null?'hidden':'visible');
      if(y!=null) g.setAttribute('transform','translate('+pt[0]+','+y+')');
    });
    title.textContent=hover?(dynamic?tr`第 ${fmt(p.responses)} 次响应`:stamp(p.at)):
      (dynamic?tr('本轮速度'):tr('近期速度'))+(cache?tr('与缓存'):'');
    meta.textContent=hover?(ok(p)?elapsed(p.durationMs)+(p.toolCalls!=null?tr` · 工具 ${fmt(p.toolCalls)} 次`:''):tr('未入选')):
      dynamic?tr`近 ${fmt(points.length)} 次上报`:tr`近 ${fmt(points.length)} 轮`;
    blue.textContent=hover?tr('速度 ')+(ok(p)?(dynamic?'≈':'')+rate(p.rate)+' tok/s':'—'):tr('速度 (tok/s)');
    if(green)green.textContent=hover?tr('缓存 ')+(hit(p)==null?'—':(hit(p)*100).toFixed(1)+'%'):tr('缓存命中率 (%)');
    readout.textContent=!ok(p)?tr('本轮缺少可比数据'):dynamic?
      tr('输出 ')+fmt(p.output)+' · '+(hover?tr`第 ${fmt(p.responses)} 次响应`:tr`已报 ${fmt(p.responses)} 次响应`):short(p);
    if(detail)detail.textContent=extraFor(p);
  }
  legend.title=baseline+(cache?tr('。绿线以 0–100% 为范围。'):'');
  box.setAttribute('role','group');
  box.setAttribute('aria-label',(dynamic?tr('本轮累计速度'):tr('同模型整轮速度'))+tr('，虚线为')+baseline+(cache?tr('，绿线为缓存命中率'):''));
  for (const [i,p] of points.entries()){
    const b=element(box,'button');
    buttons.push(b);
    const edge=j=>j<=0?0:j>=points.length?100:100*(X(j-1)+X(j))/(2*W);
    b.style.left=edge(i)+'%';b.style.width=(edge(i+1)-edge(i))+'%';
    b.dataset.point=(dynamic?'live-'+p.responses:'done-'+i)+'-'+p.at;
    b.setAttribute('aria-label',[(dynamic?tr`本轮第 ${fmt(p.responses)} 次响应`:tr('整轮'))+' · '+stamp(p.at),
      ok(p)?(dynamic?tr('估算 '):'')+rate(p.rate)+' tok/s · '+short(p):tr('未入选或缺测'),
      hit(p)==null?'':tr('缓存 ')+fmt(p.cached)+' / '+tokenCount(p.input)+tr('，命中 ')+(100*hit(p)).toFixed(1)+'%',
      p.toolCalls==null?'':tr`工具 ${fmt(p.toolCalls)} 次`,extraFor(p)].filter(Boolean).join(tr('，')));
    b.onfocus=b.onpointerenter=b.onclick=()=>show(i);
    b.onblur=()=>show(null);
    b.onkeydown=e=>{
      const k={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:recent}[e.key];
      if(k!=null){e.preventDefault();buttons[k]?.focus({preventScroll:true});}
    };
  }
  box.onpointerleave=()=>show(null);
  show(null);
}
function speedModelName(name) {
  return name==='多模型'?tr('多模型'):name;
}
function speedAmount(n) {
  return uiLocale==='en'?compactEnglish(n):!Number.isSafeInteger(n)?'—':n>=1e8?(n/1e8).toFixed(2)+' 亿':n>=10000?(n/10000).toFixed(2)+' 万':fmt(n);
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
  element(s,'span',null,hint);
  return fold;
}
function speedHistory(fold,h) {
  const basis={stream:tr('生成'),whole:tr('请求全程'),turn:tr('整轮')}[h.basis] || tr('整轮');
  element(fold,'p','hint',[speedModelName(h.model),tr`${basis}加权`,tr`${fmt(h.count)} 个样本`,
    h.excluded?tr`排除 ${fmt(h.excluded)} 个样本`:''].filter(Boolean).join(' · '));
  const axis=element(fold,'div','pt-spark');
  const description=element(fold,'p','hint');
  const restore=()=>{description.textContent=stamp(h.from)+' — '+stamp(h.to);};
  restore();
  for (const [idx,p] of h.points.entries()) {
    const btn=element(axis,'button');
    const label=stamp(p.at)+' · '+(p.rate?rate(p.rate)+' tok/s':tr('未入选或缺测'));
    btn.dataset.point='pool-'+p.at+'-'+idx;
    btn.setAttribute('aria-label',label);
    const fill=element(btn,'i');
    if(p.rate)fill.style.height=Math.max(4,p.rate/h.peak*100)+'%';
    else fill.className='missing';
    btn.onfocus=btn.onpointerenter=()=>{description.textContent=label;};
    btn.onblur=btn.onpointerleave=restore;
  }
}
function speedAgents(parent,open) {
  const count=prefs.usage && value?.childCount;
  if(!(count>0))return;
  const fold=speedFold(parent,'agents',tr('子智能体'),tr('仅直接子智能体'));
  const label=fold.querySelector('strong');
  element(label,'i','ctx-bot').setAttribute('aria-hidden','true');
  element(label,'small',null,fmt(count));
  fold.open=open;
  const group=element(fold,'div','pt-children-sum');
  group.setAttribute('aria-live','polite');
  function update(){
    group.replaceChildren();
    if(!fold.open)return;
    const data=value?.childTicket===contextTicket && value?.children;
    if(!data||data.pending){
      element(group,'p','hint',tr('正在核对子智能体用量…'));return;
    }
    const rows=data.rows.filter(r=>!r.partial && Number.isSafeInteger(r.total));
    const all=rows.length===count && !data.omitted && data.rows.length===count;
    if(!all)element(group,'p','hint',tr`已核实 ${fmt(rows.length)} / ${fmt(count)} 个，仅列可核实小计。最多读取最近 12 个。`);
    if(!rows.length)return;
    const sum=k=>rows.every(r=>Number.isSafeInteger(r[k]))?rows.reduce((s,r)=>s+r[k],0):null;
    const input=sum('input'),cached=sum('cached'),total=sum('total'),responses=sum('responses'),tools=sum('toolCalls');
    const main=value.thread?.total,cost=speedPrice();
    const usd=prefs.localStats && rows.every(r=>Number.isFinite(r.usd))?rows.reduce((s,r)=>s+r.usd,0):null;
    speedRow(group,all?tr('子智能体 Token'):tr('已核实 Token'),speedAmount(total),fmt(total));
    if(responses!=null) speedRow(group,tools==null?tr('响应次数'):tr('响应 / 工具调用'),fmt(responses)+(tools==null?'':' / '+fmt(tools)));
    if(tools==null){
      const recorded=rows.reduce((n,r)=>n+(r.toolCalls??r.observedToolCalls??0),0);
      if(recorded>0)speedRow(group,tr('工具调用（已记录）'),tr`≥ ${fmt(recorded)} 次`,tr('部分子智能体缺少完整起点。只计已核实的调用，实际次数可能更多。'));
    }
    if(input>0 && cached!=null) speedRow(group,tr('子智能体缓存命中'),(100*cached/input).toFixed(1)+'%',fmt(cached)+' / '+fmt(input));
    const money=usd!=null?priceText(usd,value.pricing):'—';
    if(money!=='—') speedRow(group,tr('子智能体 API 估算'),money);
    if(all && Number.isSafeInteger(main) && Number.isSafeInteger(main+total)){
      speedRow(group,tr('含子智能体总计'),tokenCount(main+total,speedAmount),tokenCount(main+total)).classList.add('pt-combined');
      if(money!=='—' && cost && !cost.partial)
        speedRow(group,tr('含子智能体估算'),priceText(cost.usd+usd,value.pricing),cost.tip);
    }
  }
  fold.ontoggle=()=>{
    if(!fold.isConnected || !parent.isConnected || fold.open===speedChildrenOpen)return;
    contextTicket++;
    speedChildrenOpen=fold.open;
    if(value?.childTicket)delete value.children;
    update();scheduleLayout();
  };
  update();
}
// The existing widget heartbeat also updates this note between reports.
// Age is evidence of the last usage sample, not a connectivity diagnostic.
function showSpeedAge(){
  const note=speedDetails.querySelector('.pt-speed-age');
  if(!note)return;
  const s=Math.floor((Date.now()-Date.parse(value?.speed?.current?.at))/1000);
  const stale=s>=90;
  if(stale===note.hidden){note.hidden=!stale;scheduleLayout();}
  if(stale)note.textContent=tr('上次用量上报于 ')+(s>=3600?Math.floor(s/3600)+tr(' 小时 '):'')+
    Math.floor(s/60%60)+tr(' 分 ')+s%60+tr(' 秒前');
}
function speedWait(fold,trend) {
  const ms=(trend||[]).slice(-12).filter(p=>p.rate>0 && Number.isSafeInteger(p.firstTokenMs) &&
    p.firstTokenMs>=0 && p.firstTokenMs<=p.durationMs).map(p=>p.firstTokenMs).sort((a,b)=>a-b);
  if(ms.length<3)return;
  const percentile=k=>{
    const i=(ms.length-1)*k,lo=Math.floor(i);
    return elapsed(Math.round(ms[lo]+(ms[Math.ceil(i)]-ms[lo])*(i-lo)));
  };
  const label=tr`同模型首 Token · ${ms.length} 轮`;
  speedRow(fold,label,tr('中位 ')+percentile(.5)+(ms.length>=10?' · P90 '+percentile(.9):''),
    tr('同模型最近 12 个轮次位置中的有效计时。P90 为第 90 百分位，至少 10 个样本才显示。'));
}
function renderSpeedView({main,last,h,historical,live,fallback,speed}) {
  const th=prefs.usage?value?.thread:null;
  const signature=JSON.stringify([speed,prefs.speedMode,id,th,prefs.usage,prefs.localStats,prefs.currency,
    value?.pricing,value?.childCount,value?.childTicket,value?.children]);
  if(signature===speedKey)return;
  const focused=speedDetails.contains(root.activeElement) && root.activeElement?.dataset.point;
  const expanded=speedDetails.querySelector('.pt-speed-history')?.open;
  const scroll=panel.scrollTop;
  speedKey=signature;
  speedDetails.replaceChildren();
  if(!main){
    element(speedDetails,'p','pt-empty',!id?tr('等待识别当前会话'):tr('等待输出量与计时数据'));
    return;
  }
  const same=h?.model && h.model===main.model && h.count>0;
  const hero=element(speedDetails,'div','pt-velocity');
  hero.dataset.state=live?'live':historical?'history':'done';
  const top=element(hero,'div','pt-speed-top');
  element(top,'span',null,historical?tr('同模型历史'):live?tr('本轮估算'):tr('上一轮均速')).title=speedNote;
  const model=element(top,'span',null,speedModelName(main.model) || tr('模型未知'));
  model.title=model.textContent;
  const lead=element(hero,'div','pt-speed-lead');
  const number=element(lead,'strong','pt-speed-value',(live?'≈':'')+rate(main.rate));
  element(number,'small',null,' tok/s');
  const cmp=element(lead,'div','pt-speed-compare');
  cmp.title=tr('同模型整轮加权，峰值为最快一轮的均速。')+speedNote;
  if(same && !historical)speedRow(cmp,tr('同模型均速'),rate(h.rate));
  else if(last && main!==last)speedRow(cmp,tr('上一轮'),rate(last.rate),speedModelName(last.model));
  if(same && h.peak>0)speedRow(cmp,h.basis==='turn'?tr('单轮峰值'):tr('峰值'),rate(h.peak));
  if(live){
    element(hero,'div','pt-speed-age').hidden=true;
    showSpeedAge();
  }
  if(fallback)element(hero,'p','hint',tr`同模型历史样本不足，暂显${live?tr('本轮估算'):tr('上一轮')}。`);
  const points=(live?speed.points:same && h.basis==='turn'?speed.trend:null)||[];
  if(points.filter(p=>p?.rate>0).length>=2)speedTrend(hero,points,!!live,main);
  else {
    const text=historical?tr`${fmt(h.count)} 个样本 · ${fmt(h.output)} 输出 Token`:
      tr('输出 ')+fmt(main.output)+' · '+elapsed(main.durationMs)+(live?' · '+tr`${fmt(main.responses)} 次响应`:
        main.firstTokenMs!=null?tr(' · 首 Token 延迟 ')+elapsed(main.firstTokenMs):'');
    element(hero,'div','pt-speed-note',text).title=speedNote;
  }
  if(th){
    const group=element(hero,'div','pt-speed-usage');
    speedRow(group,tr('主会话累计'),tokenCount(th.total,speedAmount),tokenCount(th.total)+tr('，不含子智能体。'));
    if(th.input>0 && th.cached!=null && th.cached<=th.input)
      speedRow(group,tr('会话缓存命中'),(100*th.cached/th.input).toFixed(1)+'%',fmt(th.cached)+' / '+fmt(th.input));
    const c=speedPrice();
    if(c)speedRow(group,c.partial?tr('API 估算 · 部分'):tr('API 估算'),c.amount,c.tip);
  }
  const counts=speed.counts;
  const caption=[counts?.turns!=null?tr`${fmt(counts.turns)} 轮`:'',counts?.responses!=null?tr`${fmt(counts.responses)} 次响应`:''].filter(Boolean).join(' · ');
  const fold=speedFold(hero,'history',tr('更多统计'),caption);
  fold.querySelector('summary').title=tr('已完成轮数 · 可核实的响应数含本轮，已排除失败与中止轮次。');
  const k=live?tr('本轮'):tr('上轮'),r=live||last;
  if(r){
    if(live && last)speedRow(fold,tr('上一轮均速'),rate(last.rate)+' tok/s',speedModelName(last.model));
    speedRow(fold,tr`${k}耗时`,elapsed(r.durationMs),speedNote);
    if(r.firstTokenMs!=null)speedRow(fold,tr('首 Token 延迟'),elapsed(r.firstTokenMs));
    if(r.toolCalls!=null)speedRow(fold,tr`${k}工具调用`,tr`${fmt(r.toolCalls)} 次`);
    if(r.reasoning!=null && r.output>0)speedRow(fold,tr`${k}推理 Token`,fmt(r.reasoning)+' · '+(100*r.reasoning/r.output).toFixed(1)+'%');
  }
  if(same && h.basis==='turn')speedWait(fold,speed.trend);
  if(th)for(const [label,key] of [[tr('会话输入'),'input'],[tr('其中缓存读取'),'cached'],[tr('会话输出'),'output']])
    if(th[key]!=null)speedRow(fold,label,fmt(th[key]));
  element(fold,'p','hint',speedNote);
  if(h?.count)speedHistory(fold,h);
  fold.open=!!expanded;
  speedAgents(hero,speedChildrenOpen);
  if(focused){
    const keep=[...speedDetails.querySelectorAll('[data-point]')].find(b=>b.dataset.point===focused);
    (keep||target).focus({preventScroll:true});
  }
  panel.scrollTop=scroll;
}

// Render interactive multi-segment Context bar + hover-linked rows (real Codex tokens only).
function renderContextSegments(ctxBar,ctxRows,ctx,value,prevSig) {
  const cap=ctx?.capacity || 0, used=ctx?.tokens || 0, free=Math.max(0,cap-used);
  const lastU=value?.last;
  const c=Number.isSafeInteger(lastU?.cached)?lastU.cached:0;
  const nc=Number.isSafeInteger(lastU?.nonCached)?lastU.nonCached:0;
  const o=Number.isSafeInteger(lastU?.output)?lastU.output:0;
  const sum=c+nc+o, segs=[];
  if (cap>0) {
    if (sum>0 && sum<=used && value?.paired) {
      if (c>0) segs.push({k:'cached',lbl:tr('已缓存输入'),tok:c,color:'var(--accent)'});
      if (nc>0) segs.push({k:'new',lbl:tr('新增输入'),tok:nc,color:'var(--seg-new)'});
      if (o>0) segs.push({k:'out',lbl:tr('输出（含推理）'),tok:o,color:'var(--ok)'});
      if (used-sum>0) segs.push({k:'other',lbl:tr('其他已占'),tok:used-sum,color:'var(--seg-other)'});
    } else if (used>0) {
      segs.push({k:'used',lbl:tr('已占上下文'),tok:used,color:ringTone(ctx.percent||0)});
    }
    if (free>0 || !segs.length) segs.push({k:'free',lbl:tr('剩余可用'),tok:free,color:'var(--seg-free)',free:true});
  }
  const sig=JSON.stringify([cap,segs.map(s=>[s.k,s.tok,s.color])]);
  if (sig===prevSig) return sig;
  ctxBar.replaceChildren(); ctxRows.replaceChildren();
  if (!segs.length) return sig;
  ctxBar.setAttribute('aria-label',tr('上下文占用 ')+(ctx.percent ?? 0)+'%');
  for (const s of segs) {
    const pct=cap>0?s.tok/cap*100:0;
    const barSeg=element(ctxBar,'span','pt-ctx-seg');
    barSeg.dataset.seg=s.k;
    if (s.free) barSeg.dataset.free='true';
    barSeg.style.width=Math.max(pct>0?1.2:0,pct).toFixed(2)+'%';
    barSeg.style.background=s.color;
    barSeg.title=s.lbl+tr('：')+tokenCount(s.tok)+' ('+pct.toFixed(1)+'%)';
    const row=element(ctxRows,'div','pt-ctx-row');
    row.dataset.seg=s.k;
    const sw=element(row,'span','pt-ctx-sw');
    sw.style.background=s.color;
    if (s.free) sw.dataset.free='true';
    element(row,'span','pt-ctx-rlbl',s.lbl);
    element(row,'span','pt-ctx-rtok',fmt(s.tok));
    element(row,'span','pt-ctx-rpct',pct.toFixed(1)+'%');
  }
  return sig;
}

// SVG Concentric Dual-Ring Quota Icon + Quota pace marker enhancement.
function renderQuotaRingSvg(quotaGlyph,groups,prevSig) {
  if (!quotaGlyph) return prevSig;
  const ns='http://www.w3.org/2000/svg';
  const wins=[];
  for (const g of groups) for (const w of g.windows || []) {
    wins.push({rem:Number.isFinite(w.remainingPct)?Math.max(0,Math.min(100,w.remainingPct)):0,exp:Date.parse(w.resetsAt)<=Date.now()});
  }
  const sig=prefs.lowAt+JSON.stringify(wins.slice(0,2));
  if (sig===prevSig && quotaGlyph.firstElementChild) return sig;
  const svg=document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 18 18'); svg.setAttribute('aria-hidden','true');
  const tone=p=>desk?.tone(p)||color(100-p);
  const mk=(r,attrs)=>{
    const el=document.createElementNS(ns,'circle');
    el.setAttribute('cx','9'); el.setAttribute('cy','9'); el.setAttribute('r',String(r)); el.setAttribute('fill','none');
    for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,String(v));
    svg.append(el);
  };
  const arc=(r,pct,color,exp)=>{
    const c=2*Math.PI*r;
    mk(r,{stroke:exp?'currentColor':color,'stroke-opacity':exp?'.38':'.22','stroke-width':2,...(exp?{'stroke-dasharray':'2.5 2'}:{})});
    if (!exp && pct>0) mk(r,{stroke:color,'stroke-width':2,'stroke-linecap':'round','stroke-dasharray':c.toFixed(2),'stroke-dashoffset':(c*(1-pct/100)).toFixed(2),transform:'rotate(-90 9 9)'});
  };
  if (wins.length>=2) { arc(7.3,wins[0].rem,tone(wins[0].rem),wins[0].exp); arc(4.1,wins[1].rem,tone(wins[1].rem),wins[1].exp); }
  else if (wins.length===1) arc(6.8,wins[0].rem,tone(wins[0].rem),wins[0].exp);
  else arc(6.8,0,'currentColor',true);
  quotaGlyph.replaceChildren(svg);
  return sig;
}

function enhanceQuotaPopover(limits,groups) {
  if (desk && center?.opened()) return;
  const flat=groups.flatMap(g=>g.windows.map(w=>({...w,at:w.liveAt||g.at})));
  const headStrong=limits.querySelector(':scope > strong');
  if (headStrong && !headStrong.dataset.styled) {
    headStrong.dataset.styled='1'; headStrong.textContent=tr('账号额度'); headStrong.className='pt-pop-title';
  }
  for (const [i,box] of [...limits.querySelectorAll('.limit')].entries()) {
    const w=flat[i], meterEl=box.querySelector('.meter');
    if (!w || box.dataset.paced) continue;
    box.dataset.paced='1';
    const titleRow=box.querySelector('.heading');
    if (titleRow && !titleRow.querySelector('.pt-q-dot')) {
      const dot=document.createElement('span');
      dot.className='pt-q-dot';
      dot.style.background=desk?.tone(w.remainingPct)||color(w.usedPct);
      titleRow.prepend(dot);
    }
    if (!meterEl) continue;
    const now=Date.parse(w.at),resetMs=Date.parse(w.resetsAt), totalMs=w.minutes*60000, leftMs=resetMs-now;
    if (!Number.isFinite(now) || now>Date.now()+60000 || Date.now()-now>1800000) continue;
    if (!Number.isFinite(resetMs) || !(w.minutes>=60) || leftMs<=0 || leftMs>=totalMs) continue;
    const expected=Math.max(0,Math.min(100,leftMs/totalMs*100)), delta=Math.round(w.remainingPct-expected);
    const mark=element(meterEl,'span','pt-pace-mark');
    mark.style.left=expected.toFixed(1)+'%';
    mark.title=tr`按时间匀速参考剩余 ${Math.round(expected)}%`;
    const row=document.createElement('div'); row.className='pt-pace-row';
    const pill=element(row,'span','pt-pace-pill',delta>=5?tr`领先匀速 +${delta}%`:delta<=-8?tr`落后匀速 ${delta}%`:tr('接近匀速'));
    pill.title=tr('差值和日均可用量均以整个窗口额度为基准。');
    pill.dataset.tone=delta>=5?'ok':delta<=-8?'warn':'neutral';
    if (w.minutes>=1440 && leftMs>=86400000) element(row,'span','pt-pace-daily',tr`剩余日均可用 ${(w.remainingPct/(leftMs/86400000)).toFixed(1)}%`);
    meterEl.after(row);
  }
}
