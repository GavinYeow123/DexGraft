// Inlined into mount() by adapters with compaction support. Uses the existing
// isolated shadow root and popover without adding any native toolbar controls.
function createCompaction() {
  const fold=element(content,'details','pt-fold pt-compression');
  const summary=element(fold,'summary','pt-fold-title');
  element(summary,'strong',null,tr('压缩记录'));
  const caption=element(summary,'span');
  const pane=element(fold,'div','compaction-details');
  const alert=element(notice,'div','compaction-notice');
  // A threshold latch, never a sample history. Missing reports cannot re-arm it.
  const cycles=prior?.compactCycles?.() || new Map();
  function clear() { alert.textContent=''; }
  function remind(percent) {
    if (!prefs.compactAlert || !id || !host.isConnected || !notice.showPopover || document.hidden) return;
    const valid=Number.isFinite(percent) && percent>=0;
    if (!valid || percent<Number(prefs.compactAt)) {
      if (valid) cycles.delete(id);
      if (alert.textContent) {
        clear();
        if (!quotaNotice.textContent) clearNotice();
        else placePopup(notice);
      }
      return;
    }
    if (cycles.get(id)===prefs.compactAt) return;
    cycles.set(id,prefs.compactAt);
    if (cycles.size>96) cycles.delete(cycles.keys().next().value);
    showNotice(alert,tr`上下文占用 ${Number(percent.toFixed(2))}% · 已达到自定义提醒值 ${prefs.compactAt}%`);
  }

  const signed=n=>(n>0?'+':'')+fmt(n);
  const when=at=>at?new Date(at).toLocaleString(uiLocale,{month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}):'—';
  const mode=k=>k==='manual'?tr('手动'):k==='auto'?tr('自动'):tr('方式未知');
  function interval(ms) {
    if (!Number.isSafeInteger(ms) || ms<0) return '—';
    if (ms<60000) return elapsed(ms);
    const seconds=Math.floor(ms/1000), minutes=Math.floor(seconds/60), hours=Math.floor(minutes/60);
    return [hours&&hours+tr(' 小时'),minutes%60&&minutes%60+tr(' 分'),seconds%60&&seconds%60+tr(' 秒')].filter(Boolean).join(' ');
  }
  const reasons={
    waiting:tr('等待压缩后的首次可靠上报'),
    'missing-before':tr('缺少可靠的压缩前上报'),
    'missing-after':tr('缺少可靠的压缩后上报'),
    model:tr('模型变化或无法核实，无法比较'),
    capacity:tr('上下文窗口变化或缺失，无法比较'),
    order:tr('上报顺序异常，无法比较'),
    gap:tr('采样中断，无法比较')
  };

  function describe(box,event,index) {
    box.replaceChildren();
    const title=element(box,'div','heading');
    element(title,'strong',null,tr`第 ${fmt(index)} 次 · ${mode(event.kind)}`);
    element(title,'span',null,when(event.at));
    const samples=element(box,'div','compaction-samples');
    for (const [label,report] of [[tr('压缩前'),event.before],[tr('压缩后'),event.after]]) {
      const col=element(samples,'div');
      element(col,'span',null,label);
      element(col,'strong',null,fmt(report?.tokens));
      const time=element(col,'small',null,clock(report?.at));
      if (report) time.title=when(report.at)+tr` · 窗口 ${tokenCount(report.capacity)}`;
    }
    const diff=element(samples,'div');
    element(diff,'span',null,tr('变化量'));
    element(diff,'strong',null,signed(event.delta));
    element(diff,'small',null,tokenUnit(event.delta));
    const cause=reasons[event.reason];
    const quality=[event.before,event.after].some(r=>r?.quality==='last-only')?tr('仅最近响应相符'):tr('前后上报已配对');
    element(box,'p','compaction-explanation',tr`距上次 ${interval(event.intervalMs)}`+' · '+(cause || quality));
  }

  function chart(events,count) {
    const title=element(pane,'div','heading');
    element(title,'strong',null,tr`最近 ${events.length} 次变化量`);
    element(title,'span','hint',tr('Token · 按时间排列'));
    const plot=element(pane,'div','compaction-graph');
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 300 72');
    svg.setAttribute('preserveAspectRatio','none');
    svg.setAttribute('aria-hidden','true');
    plot.append(svg);
    const values=events.map(e=>e.delta).filter(Number.isSafeInteger);
    const lo=Math.min(0,...values), hi=Math.max(0,...values);
    const y=v=>hi===lo?36:8+56*(hi-v)/(hi-lo);
    const zero=element(plot,'span','compaction-zero','0');
    zero.style.top=y(0)/72*100+'%';
    if (lo<0) {
      const compactMin=Math.abs(lo)>=1000?'-'+Math.round(Math.abs(lo)/1000)+'k':String(lo);
      const minTick=element(plot,'span','pt-compact-min',compactMin);
      minTick.setAttribute('aria-hidden','true');
    }
    const info=element(pane,'div','compaction-info');
    info.setAttribute('aria-live','polite');
    const buttons=[];
    let selected;
    function select(i) {
      if (selected===i) return;
      selected=i;
      for (const [j,b] of buttons.entries()) b.setAttribute('aria-pressed',String(j===i));
      describe(info,events[i],count-events.length+i+1);
    }
    // Each missing observation ends a segment. A measured zero stays on the axis.
    let segment;
    for (const [i,event] of events.entries()) {
      const {at,delta}=event, index=count-events.length+i+1;
      const b=element(plot,'button');
      buttons.push(b);
      b.dataset.point=index+'-'+at;
      const measured=Number.isSafeInteger(delta);
      b.setAttribute('aria-label',tr`第 ${index} 次，${when(at)}，${mode(event.kind)}，`+
        (measured?tr`变化 ${tokenCount(delta,signed)}`:reasons[event.reason] || tr('缺少数据')));
      if (measured) {
        if (!segment) {
          segment=document.createElementNS(svg.namespaceURI,'polyline');
          segment.setAttribute('vector-effect','non-scaling-stroke');
          svg.append(segment);
        }
        const point=svg.createSVGPoint();
        point.x=(i+.5)*300/events.length;
        point.y=y(delta);
        segment.points.appendItem(point);
        element(b,'i').style.top=point.y/72*100+'%';
      } else {
        segment=null;
        b.className='gap';
        element(b,'span',null,'—');
      }
      // Opening a taller tab can place a different point under a stationary
      // pointer. Keep the newest selected until the pointer actually moves.
      b.onpointermove=b.onfocus=b.onclick=()=>select(i);
      b.onpointerleave=b.onblur=()=>{
        const focus=buttons.indexOf(root.activeElement);
        select(focus<0?events.length-1:focus);
      };
    }
    select(events.length-1);
  }
  let previous;
  function render(enabled) {
    const data=value?.compaction;
    if (enabled) remind(data?.percent);
    const events=data?.events || [];
    const only=!prefs.context && !prefs.usage;
    fold.hidden=!enabled || view!=='overview' || (!only && !events.length && !data?.count && !data?.uncertain);
    caption.textContent=data?.count?tr`已确认 ${fmt(data.count)} 次 · ${when(events.at(-1)?.at)}`:
      data?.uncertain?tr('有待确认的记录'):data?tr('暂无记录'):tr('等待上报');
    if (fold.hidden) fold.open=false;
    else if (only && previous==='') fold.open=true;
    const next=fold.hidden?'':JSON.stringify([data?.count,data?.markers,data?.uncertain,data?.ignored,events]);
    if (previous===next) return;
    const focus=pane.contains(root.activeElement) && root.activeElement?.dataset.point;
    previous=next;
    pane.replaceChildren();
    if (fold.hidden) return;
    if (events.length) {
      chart(events,data.count);
      element(pane,'p','hint',tr('变化量为后值减前值，可能包含新增输入。缺测显示为 —。'));
    } else {
      element(pane,'p','hint',!id?tr('尚未识别本地会话。'):!data?tr('等待本会话统计。'):data.uncertain?
        tr('已有压缩标志，证据不足以确认次数。'):tr('当前会话暂无已确认的压缩记录。'));
    }
    if (data && (data.uncertain || data.ignored || data.markers)) {
      const diagnostics=element(pane,'details','pt-compaction-audit');
      element(diagnostics,'summary',null,tr('采样说明'));
      element(diagnostics,'p','hint',tr`原始标志 ${fmt(data.markers)} 条 · 未确认 ${fmt(data.uncertain)} 条 · 忽略 ${fmt(data.ignored)} 条`);
    }
    if (focus) {
      const keep=[...pane.querySelectorAll('[data-point]')].find(b=>b.dataset.point===focus);
      (keep || summary).focus({preventScroll:true});
    }
  }
  return {render,clear,cycles};
}
