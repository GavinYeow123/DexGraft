// The bar and rows share one set of amounts and the full model capacity.
// The cache view and each child use their own denominators.
function createContextUI(pop) {
  const q=selector=>pop.querySelector(selector);
  const head=q('.pt-pop-head'), viz=q('.pt-ctx-viz'), bar=q('.pt-ctx-bar'), rows=q('.pt-ctx-rows');
  const pill=q('.pt-compact-pill'), fold=content.querySelector('.pt-compression');
  const cache=q('.pt-step-cache'), cacheTitle=q('.pt-cache-title');
  const mode=element(q('.pt-cache-head'),'button','ctx-switch');
  const agents=element(pop,'section','ctx-agents');
  const badge=element(head,'button','ctx-estimate',tr('分类估算'));
  head.firstChild.after(badge);
  const help=element(pop,'p','ctx-explain',tr('总量来自 Codex。分类按消息、指令和工具内容的长度估算，按上报增量校准。无法分辨的部分归入其他上下文。百分比按整个窗口计算。'));
  head.after(help);
  help.hidden=true;
  help.id='pt-ctx-help';
  badge.setAttribute('aria-controls',help.id);
  badge.setAttribute('aria-expanded','false');
  badge.title=tr('查看分类估算方法');
  badge.onclick=()=>{
    help.hidden=!help.hidden;
    badge.setAttribute('aria-expanded',String(!help.hidden));
    placePopup(panel);
  };
  const pending=element(pop,'p','ctx-pending',tr('压缩已完成，等待新的上下文用量。'));
  help.after(pending);
  if (fold) {
    fold.id='pt-compression-log';
    pill.setAttribute('aria-controls',fold.id);
    pill.title=tr('展开或收起压缩记录');
    fold.addEventListener('toggle',()=>pill.setAttribute('aria-expanded',String(fold.open)));
  }
  let full=false, last='', childSig='';
  const scope=()=>prefs.scope==='all'?(full || !value?.last?'thread':'last'):prefs.scope;
  mode.onclick=()=>{full=!full;draw();};
  const short=n=>uiLocale==='en'?compactEnglish(n):Number.isSafeInteger(n) && n>=10000?(n/10000).toFixed(2)+'万':fmt(n);
  const pct=(n,d)=>Number.isSafeInteger(n) && d>0?n>0 && 100*n/d<.05?'<0.1%':(100*n/d).toFixed(1)+'%':'—';
  function amount(el,n) {
    el.textContent=short(n);
    el.title=fmt(n)+' Token';
  }
  const groups=[
    ['messages',tr('消息'),'#3478ed',[['user',tr('用户消息')],['assistant',tr('模型输出（含调用）')]]],
    ['instructions',tr('系统指令'),'#ea6515',[['system',tr('系统提示')],['developer',tr('开发者指令')],['environment',tr('运行环境')]]],
    ['tools',tr('工具'),'#0c9b91',[['tools',tr('系统工具定义')],['results',tr('工具返回')]]],
    ['agents',tr('子智能体消息'),'#6567ec'],
    ['skills',tr('技能'),'#998479'],
    ['rules',tr('规则'),'#889bb6'],
    ['plugins',tr('插件'),'#9a65e8'],
    ['mcp',tr('MCP 工具定义'),'#c858a3'],
    ['reasoning',tr('推理'),'#cb921b'],
    ['other',tr('其他上下文'),'#93969e']
  ];
  function highlight(k) {
    if (k) viz.dataset.hover=k; else delete viz.dataset.hover;
    for (const n of viz.querySelectorAll('[data-seg]')) n.classList.toggle('ctx-lit',n.dataset.seg===k);
  }
  viz.addEventListener('pointerover',e=>highlight(e.target.closest('[data-seg]')?.dataset.seg));
  viz.addEventListener('pointerleave',()=>highlight(root.activeElement?.closest('[data-seg]')?.dataset.seg));
  viz.addEventListener('focusin',e=>highlight(e.target.closest('[data-seg]')?.dataset.seg));
  viz.addEventListener('focusout',()=>highlight(null));
  function renderParts(ctx) {
    const used=ctx.tokens, cap=ctx.capacity>=used?ctx.capacity:null, parts=value.composition;
    const segments=[];
    if (parts) {
      for (const [key,name,tone,children] of groups) {
        const items=children?.map(([k,label])=>[label,parts[k]]).filter(([,n])=>n>0);
        const n=items?items.reduce((sum,[,v])=>sum+v,0):parts[key];
        if (n>0) segments.push({key,name,tone,n,items});
      }
    }
    const estimated=segments.length>0 && segments.reduce((s,x)=>s+x.n,0)===used;
    badge.hidden=!estimated;
    if (!estimated) {
      segments.length=0;
      const u=prefs.usage && value.paired?value.last:null;
      if (u?.input+u?.output===used && u.input>=0 && u.output>=0) {
        if (u.input) segments.push({key:'input',name:tr('输入'),tone:'#3478ed',n:u.input});
        const reasoning=u.reasoning??0;
        if (u.output>reasoning) segments.push({key:'output',name:u.reasoning==null?tr('输出（含推理）'):tr('输出'),tone:'#0c9b91',n:u.output-reasoning});
        if (reasoning) segments.push({key:'reasoning',name:tr('推理'),tone:'#cb921b',n:reasoning});
      } else segments.push({key:'used',name:tr('已占上下文'),tone:'var(--accent)',n:used});
    }
    if (cap>0) segments.push({key:'free',name:tr('剩余空间'),tone:'var(--seg-free)',n:Math.max(0,cap-used)});
    const signature=JSON.stringify([cap,segments]);
    if (last===signature) return;
    last=signature;
    const opened=new Set([...rows.querySelectorAll('details[open]')].map(el=>el.dataset.group));
    const focus=rows.contains(root.activeElement)?root.activeElement?.dataset.seg:null;
    bar.replaceChildren();
    rows.replaceChildren();
    bar.hidden=!(cap>0);
    bar.setAttribute('aria-label',tr`上下文窗口，已使用 ${pct(used,cap)}`);
    const createRow=(parent,tag,name,n,key,tone)=>{
      const row=element(parent,tag,'pt-ctx-row');
      row.dataset.seg=key;
      const square=element(row,'span','pt-ctx-sw');
      if (tone) square.style.background=tone;
      if (key==='free') square.dataset.free='true';
      const label=element(row,'span','pt-ctx-rlbl',name);
      label.title=name;
      amount(element(row,'span','pt-ctx-rtok'),n);
      element(row,'span','pt-ctx-rpct',pct(n,cap));
      if (key==='agents') row.title=tr('仅计入传回本会话的消息。子智能体的独立用量另列。');
      return row;
    };
    for (const {key,name,tone,n,items} of segments) {
      if (cap>0 && n>0) {
        const seg=element(bar,'span','pt-ctx-seg');
        seg.dataset.seg=key;
        seg.style.width=100*n/Math.max(cap,used)+'%';
        seg.style.background=tone;
        seg.title=name+' · '+fmt(n)+' Token · '+pct(n,cap);
      }
      if (items?.length>1) {
        const more=element(rows,'details','ctx-group');
        more.dataset.group=key;
        more.open=opened.has(key);
        createRow(more,'summary',name,n,key,tone);
        for (const [label,v] of items) createRow(more,'div',label,v,key);
      } else createRow(rows,'div',name,n,key,tone);
    }
    if (focus) rows.querySelector('summary[data-seg="'+focus+'"]')?.focus({preventScroll:true});
    highlight(viz.querySelector('[data-seg]:hover')?.dataset.seg||focus);
  }
  function renderAgents(data) {
    const sig=JSON.stringify([data,prefs.speed,prefs.localStats,prefs.warn,prefs.critical,prefs.currency,value?.pricing?.fx]);
    if (sig===childSig) return;
    childSig=sig;
    const scroll=agents.querySelector('.ctx-list')?.scrollTop||0;
    const opened=new Set([...agents.querySelectorAll('details[open][data-slot]')].map(d=>d.dataset.slot));
    const focused=agents.contains(root.activeElement)?root.activeElement?.closest('[data-slot]')?.dataset.slot:null;
    agents.replaceChildren();
    agents.hidden=!data || !(data.pending || data.rows.length || data.omitted);
    if (agents.hidden) return;
    const header=element(agents,'div','ctx-agents-head');
    const icon=element(header,'span','ctx-bot');
    icon.setAttribute('aria-hidden','true');
    element(header,'span',null,tr('子智能体上下文'));
    if (data.rows.length) element(header,'b',null,String(data.rows.length));
    header.title=tr('各子智能体独立统计，累计用量不并入主窗口。状态为最近一次记录。');
    const list=element(agents,'div','ctx-list');
    const states={started:tr('已启动'),completed:tr('已完成'),aborted:tr('已中止'),failed:tr('失败')};
    const sorted=[...data.rows].sort((a,b)=>Number(b.state==='started')-Number(a.state==='started'));
    sorted.forEach((r,i)=>{
      const expand=Number.isSafeInteger(r.responses) && r.responses>0;
      const item=element(list,expand?'details':'article','ctx-child');
      const top=expand?element(item,'summary','ctx-summary'):item;
      const line=element(top,'span','ctx-line');
      const state=element(line,'span','ctx-state');
      state.dataset.state=r.state||'unknown';
      state.title=states[r.state]||tr('状态未知');
      state.setAttribute('role','img');
      state.setAttribute('aria-label',state.title);
      const name=element(line,'strong','ctx-name',r.name||tr`子智能体 ${i+1}`);
      name.title=name.textContent+' · '+state.title;
      const model=element(line,'span','ctx-model',(r.assigned?tr('指派 '):'')+(r.model||tr('模型未知')));
      model.title=[r.assigned?tr('指派模型，等待响应'):tr('最近响应模型'),r.model,r.effort].filter(Boolean).join(' · ');
      const known=r.tokens!=null && r.capacity>0 && r.tokens<=r.capacity;
      const percent=element(line,'strong','ctx-percent',known?pct(r.tokens,r.capacity):'—');
      const usage=element(top,'span','ctx-child-usage');
      const track=element(usage,'span','ctx-track');
      if (known) {
        const fill=element(track,'span');
        const w=Math.min(100,r.tokens*100/r.capacity);
        fill.style.width=w+'%';
        if (w>=Number(prefs.warn)) percent.style.color=fill.style.background=w>=Number(prefs.critical)?'var(--error)':'var(--alert)';
      }
      const windowText=element(usage,'span',null,r.tokens==null?tr('等待窗口上报'):(r.prior?tr('上次 '):'')+short(r.tokens)+' / '+short(known?r.capacity:null));
      windowText.title=r.tokens==null?tr('未收到配对的窗口数据'):fmt(r.tokens)+' / '+fmt(r.capacity)+' Token';
      const info=element(top,'span','ctx-child-info');
      const total=element(info,'span',null,tr`累计 ${short(r.total)}`);
      total.title=tr`可核对的独立响应合计 ${fmt(r.total)} Token`;
      if (r.input>0 && r.cached!=null && r.cached<=r.input)
        element(info,'span',null,tr`缓存 ${pct(r.cached,r.input)}`).title=fmt(r.cached)+' / '+fmt(r.input)+' Token';
      if (prefs.speed && r.rate>0) element(info,'span',null,(r.state==='started'?'≈':'')+Number(r.rate.toFixed(1))+' tok/s');
      if (prefs.localStats && r.usd!=null && typeof priceText==='function') {
        const estimate=priceText(r.usd,value?.pricing);
        if (estimate!=='—') element(info,'span',null,estimate).title=tr('该子智能体的累计 API 估算，按各响应所用模型计价。');
      }
      if (!expand) return;
      if (Number.isSafeInteger(r.slot) && r.slot>0) {
        item.dataset.slot=String(r.slot);
        item.open=opened.has(item.dataset.slot);
      }
      top.title=prefs.speed?tr('查看响应和工具调用次数'):tr('查看响应次数');
      const counts=element(item,'div','ctx-calls');
      element(counts,'span',null,tr`响应 ${fmt(r.responses)} 次`);
      if (prefs.speed) {
        const exact=Number.isSafeInteger(r.toolCalls) && r.toolCalls>=0;
        const min=!exact && Number.isSafeInteger(r.observedToolCalls) && r.observedToolCalls>0;
        const tools=element(counts,'span',null,exact?tr`工具调用 ${fmt(r.toolCalls)} 次`:
          min?tr`工具调用 至少 ${fmt(r.observedToolCalls)} 次`:tr('工具调用 —'));
        if (!exact) tools.title=min?tr('缺少独立起点，仅统计本线程首次上报后可核实的调用。'):tr('缺少可核实的完整调用记录。');
      }
      item.ontoggle=()=>{if (item.isConnected && !panel.hidden) placePopup(panel);};
      if (focused && focused===item.dataset.slot) top.focus({preventScroll:true});
    });
    list.scrollTop=scroll;
    if (data.pending || data.omitted) element(agents,'p','hint',data.pending?tr('正在读取子智能体用量…'):tr`另有 ${fmt(data.omitted)} 个未显示。仅检查最近 12 个，缺少记录或无法核验时跳过。`);
  }
  function clear() {
    last=childSig='';
    full=false;
    rows.replaceChildren();bar.replaceChildren();agents.replaceChildren();
    help.hidden=agents.hidden=true;
    badge.setAttribute('aria-expanded','false');
    if (fold?.classList.contains('ctx-log')) fold.open=false;
  }
  function render(show,ctx,usage,blank) {
    if (!show) {clear();return;}
    const waiting=prefs.context && !ctx && value?.compaction?.count>0 && value.compaction.events?.at(-1)?.after==null;
    pending.hidden=!waiting;
    if (waiting) {pop.hidden=false; blank.hidden=true;}
    const only=!prefs.usage && !prefs.context;
    if (fold && !only && !pill.hidden) {
      if (fold.previousElementSibling!==head) head.after(fold);
      fold.classList.add('ctx-log');
      pill.setAttribute('aria-expanded',String(fold.open));
    } else if (fold?.classList.contains('ctx-log')) {
      fold.open=false;
      fold.classList.remove('ctx-log');
      usageFold.after(fold);
    }
    badge.hidden=true;
    if (ctx) {
      const ratio=q('.pt-ctx-ratio');
      const cap=ctx.capacity>=ctx.tokens?ctx.capacity:null;
      if (!cap) q('.context-summary').textContent='—';
      ratio.title=fmt(ctx.tokens)+' / '+fmt(cap)+' Token';
      ratio.textContent=short(ctx.tokens)+' / '+short(cap)+(value.paired?'':tr(' · 快照'));
      renderParts(ctx);
    } else {last='';rows.replaceChildren();bar.replaceChildren();}
    if (badge.hidden) {help.hidden=true;badge.setAttribute('aria-expanded','false');}
    const frame=scope();
    if (waiting) q('.pt-cache-badge').hidden=true;
    cacheTitle.textContent=({last:tr('本次输入'),thread:tr('会话输入'),turn:tr('本轮输入')})[frame];
    cacheTitle.title=tr('缓存百分比的分母是所选范围内的输入 Token，输出不参与计算。');
    mode.hidden=prefs.scope!=='all' || waiting || !value?.last || !value?.thread;
    mode.textContent=full?tr('看本次'):tr('看会话');
    mode.title=full?tr('切换到最近一次输入'):tr('切换到会话累计输入');
    for (const el of cache.querySelectorAll('.pt-cache-head,.pt-cache-row:not(.pt-cr-total)')) el.hidden=waiting;
    if (waiting) q('.pt-step-cache-bar').hidden=true;
    if (usage && !waiting) {
      const u=value[frame];
      const tags=cache.querySelectorAll('.pt-cache-row:not(.pt-cr-total) .pt-cr-tok');
      amount(tags[0],u?.cached);
      amount(tags[1],u?.nonCached);
      const sum=value[prefs.scope==='all'?'thread':prefs.scope];
      const sumEl=q('.pt-cr-total .pt-cr-pct');
      sumEl.title=fmt(sum?.total)+' Token';
      if (sum?.total>=10000000) amount(sumEl,sum.total);
    }
    renderAgents(usage && prefs.context?value.children:null);
  }
  return {render,clear,scope};
}
