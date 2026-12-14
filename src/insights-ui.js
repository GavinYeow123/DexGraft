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
let speedGradient=0;
function speedTrend(parent,samples,dynamic,main,previous) {
  // Preserve only display state, scoped to this ledger and the same series.
  const series=JSON.stringify([epoch,dynamic,main.model]);
  const key=JSON.stringify([series,samples,dynamic && main.rate,prefs.usage,prefs.localStats,prefs.currency,value?.pricing?.fx]);
  if(previous?.chartKey===key){parent.append(previous);return;}
  const prior=previous?.series===series?previous:null;
  const card=element(parent,'div','pt-spark-card');
  card.chartKey=key;
  card.series=series;
  const head=element(card,'div','pt-spark-head');
  element(head,'span',null,dynamic?tr('本轮速度'):tr('近期速度'));
  const canExtend=!dynamic && samples.length>12;
  const recent=samples.slice(-12);
  const sparse=recent.filter(p=>p?.rate>0).length<2;
  const range=canExtend && !sparse?element(head,'div','pt-speed-range'):null;
  const body=element(card,'div');
  function draw(n,keep){
    card.limit=n;
    for(const b of range?.children||[])b.setAttribute('aria-pressed',String(+b.value===n));
    body.replaceChildren();
    speedPlot(body,samples.slice(-n),dynamic,main,keep);
  }
  if(range){
    navigateButtons(range,tr('同模型整轮速度'));
    const select=b=>{
      if(!range.contains(b) || +b.value===card.limit)return;
      draw(+b.value);
      scheduleLayout();
    };
    for(const n of [12,24]){
      const label=tr`近 ${fmt(n)} 轮`;
      const b=element(range,'button',null,uiLocale==='en'?String(n):label);
      b.value=n;
      b.dataset.point='range-'+n;
      b.setAttribute('aria-label',label);
      b.title=label;
      b.onclick=e=>{if(e.isTrusted)select(b);};
    }
    range.addEventListener('keydown',e=>{if(e.isTrusted && e.defaultPrevented)select(root.activeElement);});
  }else element(head,'span',null,dynamic?tr`近 ${fmt(samples.length)} 次上报`:tr`近 ${fmt(samples.length)} 轮`);
  draw(canExtend && (sparse || prior?.limit===24)?24:12,prior?.cursor);
}
function speedPlot(card,points,dynamic,main,keep) {
  const plot=element(card,'div','pt-speed-plot');
  const legend=element(card,'div','pt-spark-legend');
  element(legend,'span',null,tr('速度 (tok/s)'));
  const note=element(card,'div','pt-speed-note');
  const summary=element(note,'span');
  const readout=element(note,'span');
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
  if(cache)element(legend,'span',null,tr('缓存命中率 (%)'));
  const sum=k=>good.reduce((a,p)=>a+p[k],0);
  // Each live point includes earlier reports so averaging them would double count.
  const mean=dynamic?main.rate:sum('output')*1000/sum('durationMs');
  // Keep labels outside the stretched SVG; both scales share an 8px inset.
  // Only the scale is capped. Readout, weighted mean and peak use the original values.
  const rates=good.map(p=>p.rate).sort((a,b)=>a-b);
  const quantile=q=>rates[Math.floor((rates.length-1)*q)];
  const high=rates.at(-1),q3=quantile(.75);
  const ceiling=rates.length>=4 && high>2.5*q3?Math.max(q3*1.6,quantile(.5)*2):high;
  const step=10**(Math.floor(Math.log10(ceiling))-1)*5;
  const peak=Number((Math.ceil(ceiling/step)*step).toPrecision(4));
  const axis=(top,bottom)=>{
    const ticks=element(plot,'div','pt-speed-axis');
    ticks.setAttribute('aria-hidden','true');
    element(ticks,'span',null,top);
    element(ticks,'span',null,bottom);
  };
  axis(peak>=100000 || peak<.01?peak.toExponential(1):String(peak),'0');
  const box=element(plot,'div',dynamic?'turn-chart':'pt-sample-chart');
  if(cache)axis('100%','0%');
  const W=280,H=72,X=i=>6+i*(W-12)/(points.length-1);
  const Y=fraction=>H-8-(H-16)*Math.min(1,fraction);
  const add=(parent,tag,attrs)=>{
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [key,v] of Object.entries(attrs)) node.setAttribute(key,v);
    parent.append(node);return node;
  };
  const svg=add(box,'svg',{viewBox:'0 0 '+W+' '+H,preserveAspectRatio:'none','aria-hidden':true});
  const gradient=add(add(svg,'defs',{}),'linearGradient',{id:'pt-speed-fill-'+(++speedGradient),x1:0,x2:0,y1:0,y2:1});
  for(const [offset,a] of [[0,.24],[1,0]]) add(gradient,'stop',{offset,'stop-color':'var(--pt-s)','stop-opacity':a});
  const guide=add(svg,'line',{x1:6,x2:W-6,y1:Y(mean/peak),y2:Y(mean/peak),stroke:'var(--sub)',opacity:.6,'stroke-dasharray':'3 4'});
  const baseline=(dynamic?tr('本轮累计均速 '):tr('图内加权均速 '))+rate(mean)+' tok/s';
  add(guide,'title',{}).textContent=baseline;
  // Share the right gutter with the 0/100% labels so the average never hides a segment.
  const average=element(plot,'span','pt-mean',(mean>peak?'↑ ':'')+tr('均 ')+(mean>=100000?mean.toExponential(1):rate(mean)));
  const y=Y(mean/peak);
  average.style.top=(cache?Math.max(24,Math.min(H-24,y)):y)/H*100+'%';
  average.title=baseline;
  average.setAttribute('aria-hidden','true');
  const strokes=['var(--pt-s)','var(--pt-c)'];
  const coords=points.map((p,i)=>[X(i),ok(p)?Y(p.rate/peak):null,hit(p)==null?null:Y(hit(p))]);
  // HTML markers stay circular when the chart stretches in a narrow popover.
  function locate(dot,x,y){
    dot.style.left=x/W*100+'%';
    dot.style.top=y/H*100+'%';
  }
  function dot(css,color){
    const d=element(box,'i','pt-speed-dot '+css);
    d.style.color=color;
    d.setAttribute('aria-hidden','true');
    return d;
  }
  coords.forEach(([x,y],i)=>{
    if(y==null)locate(dot('missing','var(--sub)'),x,H-8);
    else if(points[i].rate>peak)locate(dot('pt-spike','var(--alert)'),x,y);
  });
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
      if(i===start+1) locate(dot('pt-single',stroke),first[0],first[n]);
      else {
        if(n===1) add(svg,'path',{d:d+' L'+coords[i-1][0]+' '+H+' L'+first[0]+' '+H+' Z',fill:'url(#'+gradient.id+')'});
        add(svg,'path',{d,stroke,'stroke-width':width,'stroke-linecap':'round',fill:'none',class:n===1?'pt-rate-line':'pt-cache-line'});
      }
    }
    markers.push(dot('pt-cursor',stroke));
  }
  const guideX=add(svg,'line',{y1:4,y2:H-3,stroke:'var(--sub)',opacity:.48});
  const timing=p=>tr('输出 ')+fmt(p.output)+' · '+elapsed(p.durationMs)+
    (p.firstTokenMs!=null?tr('  ·  首 Token ')+elapsed(p.firstTokenMs):'');
  const recent=points.length-1,buttons=[];
  let active;
  function show(i){
    if(active===i)return;
    active=i;
    const hover=i!=null,index=i??recent,p=points[index],pt=coords[index];
    card.parentElement.cursor=hover?buttons[index].dataset.point:null;
    guideX.setAttribute('visibility',hover?'visible':'hidden');
    for(const k of ['x1','x2']) guideX.setAttribute(k,pt[0]);
    markers.forEach((g,k)=>{
      const y=pt[k+1];
      g.hidden=y==null;
      if(y!=null)locate(g,pt[0],y);
    });
    summary.textContent=[dynamic?tr`第 ${fmt(p.responses)} 次响应`:stamp(p.at),
      ok(p)?tr('速度 ')+(p.rate>peak?'↑ ':'')+(dynamic?'≈':'')+rate(p.rate):tr('未入选'),
      hit(p)==null?'':tr('缓存 ')+(hit(p)*100).toFixed(1)+'%'].filter(Boolean).join(' · ');
    readout.textContent=!ok(p)?tr('本轮缺少可比数据'):timing(p)+
      (p.firstTokenMs==null && p.toolCalls!=null?tr` · 工具 ${fmt(p.toolCalls)} 次`:'');
    readout.title=p.toolCalls!=null?tr`工具 ${fmt(p.toolCalls)} 次`:'';
    if(detail)detail.textContent=extraFor(p);
  }
  legend.title=baseline+(cache?tr('。绿线以 0–100% 为范围。'):'');
  box.setAttribute('role','group');
  box.setAttribute('aria-label',(dynamic?tr('本轮累计速度'):tr('同模型整轮速度'))+tr('，虚线为')+baseline+(cache?tr('，绿线为缓存命中率'):''));
  const occurrences=new Map();
  for (const [i,p] of points.entries()){
    const b=element(box,'button');
    buttons.push(b);
    const edge=j=>j<=0?0:j>=points.length?100:100*(X(j-1)+X(j))/(2*W);
    b.style.left=edge(i)+'%';b.style.width=(edge(i+1)-edge(i))+'%';
    const key=(dynamic?'live-'+p.responses:'done-'+p.durationMs+'-'+p.output)+'-'+p.at;
    const occurrence=occurrences.get(key)||0;
    b.dataset.point=key+'-'+occurrence;
    occurrences.set(key,occurrence+1);
    if(p.rate>peak)b.title=tr('超出图表上限')+' · '+rate(p.rate)+' tok/s';
    b.setAttribute('aria-label',[(dynamic?tr`本轮第 ${fmt(p.responses)} 次响应`:tr('整轮'))+' · '+stamp(p.at),
      ok(p)?(dynamic?tr('估算 '):'')+rate(p.rate)+' tok/s · '+timing(p):tr('未入选或缺测'),
      hit(p)==null?'':tr('缓存 ')+fmt(p.cached)+' / '+tokenCount(p.input)+tr('，命中 ')+(100*hit(p)).toFixed(1)+'%',
      p.toolCalls==null?'':tr`工具 ${fmt(p.toolCalls)} 次`,extraFor(p),b.title].filter(Boolean).join(tr('，')));
    b.onfocus=b.onpointermove=b.onclick=()=>show(i);
    b.onblur=()=>{if(card.isConnected)show(null);};
    b.onkeydown=e=>{
      const k={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:recent}[e.key];
      if(k!=null){e.preventDefault();buttons[k]?.focus({preventScroll:true});}
    };
  }
  box.onpointerleave=()=>{if(card.isConnected)show(null);};
  const held=buttons.findIndex(b=>b.dataset.point===keep);
  show(held<0?null:held);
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
  element(fold,'p','hint',[speedModelName(h.model),h.crossEffort?tr('跨档位'):h.effort,tr`${basis}加权`,tr`${fmt(h.count)} 个样本`,
    h.excluded?tr`排除 ${fmt(h.excluded)} 个样本`:''].filter(Boolean).join(' · '));
  element(fold,'p','hint',stamp(h.from)+' — '+stamp(h.to));
}
function speedAgents(parent,open) {
  const count=agentAccess() && value?.childCount;
  if(!(count>0))return;
  const fold=speedFold(parent,'agents',tr('子智能体'),tr('仅直接子智能体'));
  const label=fold.querySelector('strong');
  element(label,'i','ctx-bot').setAttribute('aria-hidden','true');
  element(label,'small',null,fmt(count));
  fold.open=open;
  const group=element(fold,'div','pt-children-sum');
  group.setAttribute('aria-live','polite');
  if (prefs.context) {
    const link=element(fold,'button','pt-speed-agents-link',tr('查看直接子智能体窗口 ›'));
    link.onclick=e=>{if(e.isTrusted && fold.open && fold.isConnected) openAgentWindows();};
  }
  function update(){
    group.replaceChildren();
    if(!fold.open)return;
    const data=value?.childTicket===contextTicket && value?.children;
    if(!data||data.pending){
      element(group,'p','hint',tr('正在核对子智能体用量…'));return;
    }
    const rows=data.rows.filter(r=>!r.partial && Number.isSafeInteger(r.total));
    const all=rows.length===count && !data.omitted && data.rows.length===count;
    if(!all)element(group,'p','hint',tr`已核实 ${fmt(rows.length)} / ${fmt(count)} 个，仅列可核实小计。最多读取 12 个，运行中优先。`);
    if(!rows.length)return;
    const sum=k=>rows.every(r=>Number.isSafeInteger(r[k]))?rows.reduce((s,r)=>s+r[k],0):null;
    const input=sum('input'),cached=sum('cached'),total=sum('total'),responses=sum('responses'),tools=sum('toolCalls');
    const main=value.thread?.total,cost=speedPrice();
    const usd=prefs.localStats && rows.every(r=>Number.isFinite(r.usd))?rows.reduce((s,r)=>s+r.usd,0):null;
    speedRow(group,all?tr('子智能体 Token'):tr('已核实 Token'),short(total),fmt(total));
    if(responses!=null) speedRow(group,tools==null?tr('响应次数'):tr('响应 / 工具调用'),fmt(responses)+(tools==null?'':' / '+fmt(tools)));
    if(tools==null){
      const recorded=rows.reduce((n,r)=>n+(r.toolCalls??r.observedToolCalls??0),0);
      if(recorded>0)speedRow(group,tr('工具调用（已记录）'),tr`≥ ${fmt(recorded)} 次`,tr('部分子智能体缺少完整起点。只计已核实的调用，实际次数可能更多。'));
    }
    if(input>0 && cached!=null) speedRow(group,tr('子智能体缓存命中'),(100*cached/input).toFixed(1)+'%',fmt(cached)+' / '+fmt(input));
    const money=usd!=null?priceText(usd,value.pricing):'—';
    if(money!=='—') speedRow(group,tr('子智能体 API 估算'),money);
    if(all && Number.isSafeInteger(main) && Number.isSafeInteger(main+total)){
      speedRow(group,tr('含子智能体总计'),tokenCount(main+total,short),tokenCount(main+total)).classList.add('pt-combined');
      if(money!=='—' && cost && !cost.partial)
        speedRow(group,tr('含子智能体估算'),priceText(cost.usd+usd,value.pricing),cost.tip);
    }
  }
  fold.ontoggle=()=>{
    if(!fold.isConnected || !parent.isConnected || fold.open===speedChildrenOpen)return;
    contextTicket++;
    speedChildrenOpen=fold.open;
    notifyRunner();
    if(value?.childTicket)delete value.children;
    update();scheduleLayout();
  };
  update();
}
function speedHint({main,last,h,historical,live,caption,lines}) {
  if(!main)return lines.join('\n');
  const title=historical?tr('同模型均速'):live?tr('本轮估算'):tr('上轮均速');
  const hint=[title+' '+caption+' · '+(speedModelName(main.model)||tr('模型未知'))];
  const top=live||last;
  if(historical)hint.push(tr`${fmt(h.count)} 个样本 · ${fmt(h.output)} 输出 Token`);
  else if(top)hint.push([tr('输出 ')+fmt(top.output),live?tr`已报 ${fmt(live.responses)} 次响应`:elapsed(top.durationMs),
    top.toolCalls!=null?tr`工具 ${fmt(top.toolCalls)} 次`:''].filter(Boolean).join(' · '));
  const previous=last && (live||historical && h.basis==='turn')?tr('上轮均速')+' '+rate(last.rate)+' tok/s':'';
  const ttft=last?.firstTokenMs!=null?tr('上轮首 Token ')+elapsed(last.firstTokenMs):'';
  const same=h?.model && h.model===main.model && h.count>0;
  const average=same && h.basis==='turn' && !historical && !previous?(h.crossEffort?tr('跨档位'):tr('同模型均速'))+' '+rate(h.rate)+' tok/s':'';
  const more=[previous||average,ttft].filter(Boolean).join(' · ');
  if(more)hint.push(more);
  return hint.join('\n');
}
function speedModes(hero) {
  if(!canEstimate)return;
  const bar=element(hero,'div','pt-speed-modes');
  navigateButtons(bar,tr('速度显示模式'));
  function apply(b){
    if(!bar.contains(b) || b.disabled || options.blocked || prefs.speedMode===b.value)return;
    prefs.speedMode=b.value;
    changed();
  }
  for(const [key,label] of [['dynamic',tr('动态')],['history',tr('同模型历史')],['last',tr('仅上轮')]]){
    if(key==='history' && !extra)continue;
    const b=element(bar,'button',null,label);
    b.value=key;
    b.disabled=!!options.blocked;
    b.dataset.point='mode-'+key;
    b.setAttribute('aria-pressed',String(key===prefs.speedMode));
    b.onclick=e=>{if(e.isTrusted)apply(b);};
  }
  bar.addEventListener('keydown',e=>{if(e.isTrusted && e.defaultPrevented)apply(root.activeElement);});
}
function speedSwitch(hero,changes,delta) {
  if(!changes)return;
  const link=element(hero,'button','pt-speed-switch');
  link.dataset.point='switch';
  element(link,'span',null,tr`模型与档位切换 · ${fmt(changes)} 次`);
  if(Number.isFinite(delta)){
    const change=element(link,'small',null,modelUI.points(delta));
    change.title=tr('最近一次切换前后的缓存命中率变化');
    change.style.color=delta>0?'var(--ok)':delta<=-20?'var(--error)':delta<0?'var(--alert)':'var(--sub)';
  }
  element(link,'span',null,'›').setAttribute('aria-hidden','true');
  link.onclick=e=>{if(e.isTrusted)center.openModelCache();};
}
// A quiet report stream does not establish the cause of a delay.
function showSpeedAge(){
  const live=speedButton.classList.contains('estimating');
  const s=10*Math.floor((Date.now()-Date.parse(value?.speed?.current?.at))/10000);
  const stale=live && s>=90;
  speedButton.classList.toggle('stale',stale);
  const hint=speedPreview+(stale?'\n'+tr('等待新的用量上报，可能仍在思考或执行工具。'):'');
  if(speedButton.dataset.hint!==hint){
    speedButton.dataset.hint=hint;
    if(hovered===speedButton)hover.textContent=hint;
  }
  if(speedDetails.hidden)return;
  const note=speedDetails.querySelector('.pt-speed-age');
  if(!note)return;
  if(stale===note.hidden){note.hidden=!stale;scheduleLayout();}
  if(stale){
    const text=tr('上次用量上报于 ')+(s>=3600?Math.floor(s/3600)+tr(' 小时 '):'')+
      Math.floor(s/60%60)+tr(' 分 ')+s%60+tr(' 秒前');
    if(note.textContent!==text)note.textContent=text;
  }
}
function speedWait(fold,trend) {
  const ms=(trend||[]).slice(-12).filter(p=>p.rate>0 && Number.isSafeInteger(p.firstTokenMs) &&
    p.firstTokenMs>=0 && p.firstTokenMs<=p.durationMs).map(p=>p.firstTokenMs).sort((a,b)=>a-b);
  if(ms.length<3)return;
  const percentile=k=>{
    const i=(ms.length-1)*k,lo=Math.floor(i);
    return elapsed(Math.round(ms[lo]+(ms[Math.ceil(i)]-ms[lo])*(i-lo)));
  };
  const row=speedRow(fold,tr`首 Token（${ms.length} 轮）`,tr('中位 ')+percentile(.5)+(ms.length>=10?' · P90 '+percentile(.9):''),
    tr('同模型最近 12 个轮次位置中的有效计时。P90 为第 90 百分位，至少 10 个样本才显示。'));
  row.classList.add('pt-wait');
}
function runtimeText(ms){
  const seconds=Math.floor(ms/1000);
  return (seconds>=3600?fmt(Math.floor(seconds/3600))+tr(' 小时 '):'')+
    (seconds>=60?Math.floor(seconds/60%60)+tr(' 分 '):'')+seconds%60+tr(' 秒');
}
// Only text nodes tick. Do not resample throughput or rebuild a focused chart.
function speedClock(hero,t){
  if(!t?.turns)return;
  const box=element(hero,'div','pt-clock');
  const running=()=>t.status==='running' && t.startMs>0 && Date.now()>=t.startMs &&
    Date.now()<t.liveUntilMs && Date.now()-lastBeat<=ttl;
  const live=running(),waiting=t.status==='running' && !live;
  const status={interrupted:tr('上轮中断'),failed:tr('上轮失败')};
  const turn=live || t.turnMs!=null?speedRow(box,live?tr('本轮已运行'):status[t.status]||tr('上轮耗时'),''):null;
  const partial=waiting || t.partial || t.valid+Number(live)<t.turns;
  const total=live || (t.closedMs??t.totalMs)!=null?speedRow(box,tr('会话累计运行'),'',
    tr('仅统计主会话各轮运行区间，重叠只计一次，含工具及等待。')):null;
  function tick(){
    if(!alive || document.hidden || panel.hidden || !box.isConnected || speedDetails.hidden)return;
    if(live && !running()){speedKey='';drawSpeed();scheduleLayout();return;}
    const elapsedMs=live?Date.now()-t.startMs:0;
    if(turn)turn.lastChild.textContent=runtimeText(live?elapsedMs:t.turnMs);
    if(total)total.lastChild.textContent=(partial?tr('已记录')+' ':'')+
      runtimeText(live?(t.totalMs??0)+elapsedMs:t.closedMs??t.totalMs);
    if(live)clockTick=setTimeout(tick,1000-elapsedMs%1000);
  }
  if(live)box.classList.add('running');
  const notes=[live?tr('含本轮'):waiting?tr('状态待更新'):'',
    partial?tr`有效 ${fmt(t.valid+Number(live))}/${fmt(t.turns)} 轮`:'',
    t.interrupted?tr`中断 ${fmt(t.interrupted)} 轮`:'',t.failed?tr`失败 ${fmt(t.failed)} 轮`:''].filter(Boolean);
  if(notes.length)element(box,'div','pt-clock-note',notes.join(' · '));
  if(t.toolMs!=null && t.timedTools>0)
    speedRow(box,t.partialTools?tr('累计工具用时 · 部分'):tr('累计工具用时'),runtimeText(t.toolMs),
      tr`已合并重叠区间，已计时 ${fmt(t.timedTools)}/${fmt(t.toolCalls)} 次调用。`);
  if(t.firstTokenMs!=null && !waiting)
    speedRow(box,live?tr('本轮首 Token 延迟'):tr('上轮首 Token 延迟'),elapsed(t.firstTokenMs));
  else if(live && t.previousFirstTokenMs!=null)
    speedRow(box,tr('上轮首 Token 延迟'),elapsed(t.previousFirstTokenMs));
  if(t.firstTokenCount>0 && t.averageFirstTokenMs!=null)
    speedRow(box,tr('平均首 Token 延迟'),elapsed(Math.round(t.averageFirstTokenMs))+' · '+tr`${fmt(t.firstTokenCount)} 轮`);
  tick();
}
function historyCheck(parent,state){
  if(!state)return;
  const label={available:tr('通过本机 CLI 核对本会话历史耗时'),pending:tr('正在核对历史耗时…'),
    verified:tr('已核对历史耗时'),unavailable:tr('历史核对不可用，沿用本机记录')}[state];
  if(state!=='available')return element(parent,'p','hint',label);
  const b=element(parent,'button','pt-speed-switch',label);
  b.onclick=e=>{
    if(!e.isTrusted || !b.isConnected || timingRequest || !visible(b))return;
    timingRequest=++timingTicket;
    b.disabled=true;
    notifyRunner();
  };
}
function renderSpeedView({main,last,h,historical,live,fallback,speed}) {
  const th=prefs.usage?value?.thread:null;
  const data=center && prefs.modelCache && value?.modelCache;
  const changes=data?.changes?.length?data.changeCount:0;
  const delta=data?.changes?.at(-1)?.delta?.hitPct;
  const cost=speedPrice();
  const signature=JSON.stringify([speed,prefs.speedMode,epoch,id,th?.total,th?.input,th?.cached,th?.output,
    prefs.usage,prefs.localStats,prefs.currency,cost,value?.pricing?.fx,changes,delta,
    value?.childCount,value?.childTicket,value?.children]);
  if(signature===speedKey)return;
  stopClock();
  const chart=speedDetails.querySelector('.pt-spark-card');
  const focused=speedDetails.contains(root.activeElement) && root.activeElement?.dataset.point;
  const expanded=speedDetails.querySelector('.pt-speed-history')?.open;
  const explain=speedDetails.querySelector('.pt-speed-help[aria-expanded=true]');
  const scroll=panel.scrollTop;
  speedKey=signature;
  speedDetails.replaceChildren();
  const hero=element(speedDetails,'div','pt-velocity');
  speedModes(hero);
  if(main) speedBody(hero,{main,last,h,historical,live,fallback,speed,chart,expanded,explain,th,cost});
  else {
    speedClock(hero,speed?.timing);
    element(hero,'p','pt-empty',!id?tr('等待识别当前会话'):tr('等待同一轮的有效输出量和完成耗时。'));
    historyCheck(hero,speed?.check);
  }
  speedSwitch(hero,changes,delta);
  if(focused){
    const keep=[...speedDetails.querySelectorAll('[data-point]')].find(b=>b.dataset.point===focused);
    (keep||panel).focus({preventScroll:true});
  }
  panel.scrollTop=scroll;
}
function speedBody(hero,{main,last,h,historical,live,fallback,speed,chart,expanded,explain,th,cost}) {
  const same=h?.model && h.model===main.model && h.count>0;
  hero.dataset.state=live?'live':historical?'history':'done';
  const top=element(hero,'div','pt-speed-top');
  const label=element(top,'span',null,historical?tr('同模型历史'):live?tr('本轮估算'):tr('上一轮均速'));
  const info=element(label,'button','pt-speed-help ctx-estimate','ⓘ');
  info.dataset.point='help';
  info.title=speedNote;
  info.setAttribute('aria-label',tr('查看速度计算方法'));
  const model=element(top,'span',null,speedModelName(main.model) || tr('模型未知'));
  model.title=model.textContent;
  const help=element(hero,'p','hint',speedNote);
  help.id='pt-speed-method';
  help.hidden=!explain;
  info.setAttribute('aria-controls',help.id);
  info.setAttribute('aria-expanded',String(!help.hidden));
  info.onclick=e=>{
    if(!e.isTrusted)return;
    help.hidden=!help.hidden;
    info.setAttribute('aria-expanded',String(!help.hidden));
    scheduleLayout();
  };
  const lead=element(hero,'div','pt-speed-lead');
  const number=element(lead,'strong','pt-speed-value',(live?'≈':'')+rate(main.rate));
  element(number,'small',null,' tok/s');
  const cmp=element(lead,'div','pt-speed-compare');
  if(same && h.basis==='turn')cmp.title=tr('同模型整轮加权，峰值为最快一轮的均速。');
  if(same && h.basis==='turn' && !historical)speedRow(cmp,h.crossEffort?tr('跨档位'):tr('同模型均速'),rate(h.rate));
  else if(last && main!==last && (!historical || h.basis==='turn'))speedRow(cmp,tr('上一轮'),rate(last.rate),speedModelName(last.model));
  speedClock(hero,speed.timing);
  const basis=historical && h.basis==='stream'?tr('同响应流式计时'):historical && h.basis==='whole'?
    tr('请求全程均速 · 缺少可靠的流式计时'):tr('轮级均速 · 未上报同一请求的流式起止时间');
  element(hero,'div','pt-speed-basis',(historical && h.crossEffort?tr('跨档位')+' · ':'')+basis);
  const r=live||last;
  const factors=element(hero,'div','pt-speed-factors');
  if(historical)element(factors,'span',null,tr`${fmt(h.count)} 个样本 · ${fmt(h.output)} 输出 Token`);
  else if(r){
    if(!speed.timing && r.firstTokenMs!=null)element(factors,'span',null,tr('首 Token 延迟')+' '+elapsed(r.firstTokenMs));
    if(!speed.timing?.timedTools && r.toolCalls!=null)element(factors,'span',null,tr`工具 ${fmt(r.toolCalls)} 次`);
    if(r.reasoning!=null && r.output>0)element(factors,'span',null,tr('推理占比 ')+(100*r.reasoning/r.output).toFixed(1)+'%');
  }
  if(live){
    element(hero,'div','pt-speed-age').hidden=true;
    showSpeedAge();
  }
  if(fallback)element(hero,'p','hint',tr`同模型历史样本不足，暂显${live?tr('本轮估算'):tr('上一轮')}。`);
  const points=(live?speed.points:same && h.basis==='turn'?speed.trend:null)||[];
  if(points.filter(p=>p?.rate>0).length>=2)speedTrend(hero,points,!!live,main,chart);
  else if(!historical)element(hero,'div','pt-speed-note',tr('输出 ')+fmt(main.output)+' · '+elapsed(main.durationMs)+
    (live?' · '+tr`${fmt(main.responses)} 次响应`:''));
  const counts=speed.counts;
  const caption=[counts?.turns!=null?tr`${fmt(counts.turns)} 轮`:'',counts?.responses!=null?tr`${fmt(counts.responses)} 次响应`:''].filter(Boolean).join(' · ');
  const fold=speedFold(hero,'history',tr('更多统计'),caption);
  fold.querySelector('summary').title=tr('已完成轮数 · 可核实的响应数含本轮，已排除失败与中止轮次。');
  if(cost)speedRow(fold,cost.partial?tr('主会话累计 API 估算 · 部分'):tr('主会话累计 API 估算'),cost.amount,cost.tip).classList.add('pt-speed-cost');
  if(same && h.peak>0 && (historical || h.basis==='turn'))
    speedRow(fold,h.basis==='turn'?tr('单轮峰值'):tr('峰值'),rate(h.peak)+' tok/s');
  historyCheck(fold,speed.check);
  const k=live?tr('本轮'):tr('上轮');
  if(r){
    if(live && last)speedRow(fold,tr('上一轮均速'),rate(last.rate)+' tok/s',speedModelName(last.model));
    if(!speed.timing)speedRow(fold,tr`${k}耗时`,elapsed(r.durationMs));
    if(!speed.timing && r.firstTokenMs!=null)speedRow(fold,tr('首 Token 延迟'),elapsed(r.firstTokenMs));
    if(r.toolCalls!=null)speedRow(fold,tr`${k}工具调用`,tr`${fmt(r.toolCalls)} 次`);
    if(r.reasoning!=null && r.output>0)speedRow(fold,tr`${k}推理 Token`,tokenCount(r.reasoning)+' · '+(100*r.reasoning/r.output).toFixed(1)+'%');
  }
  if(same && h.basis==='turn')speedWait(fold,speed.trend);
  if(h?.count)speedHistory(fold,h);
  if(th){
    const group=element(fold,'div','pt-speed-usage');
    speedRow(group,tr('主会话累计'),tokenCount(th.total,short),tokenCount(th.total)+tr('，不含子智能体。'));
    if(th.input>0 && th.cached!=null && th.cached<=th.input)
      speedRow(group,tr('会话缓存命中'),(100*th.cached/th.input).toFixed(1)+'%',fmt(th.cached)+' / '+fmt(th.input));
    for(const [name,key] of [[tr('会话输入'),'input'],[tr('其中缓存读取'),'cached'],[tr('会话输出'),'output']])
      if(th[key]!=null)speedRow(group,name,fmt(th[key]));
  }
  fold.open=!!expanded;
  speedAgents(hero,speedChildrenOpen);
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
