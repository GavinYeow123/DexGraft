// Only decorate a native, expanded summary. A merged avatar strip can stand
// for many threads; neither its icons nor the order of its buttons identifies
// a child. Render our own list and leave the native controls untouched.
function createAgentStatus(onLost) {
  const skip='[hidden],[inert],[aria-hidden=true],[contenteditable],[data-message-id],[data-turn-key],'+
    '[data-settings-navigation],[data-codex-composer-root],[data-thread-scroll-footer],nav,dialog,[role=dialog],pre,code';
  const heading='section[role=presentation] > header button[aria-expanded=true]';
  const shown=node=>node.isConnected && !node.closest(skip) &&
    node.checkVisibility({visibilityProperty:true,opacityProperty:true});
  const states={started:tr('运行中'),waiting:tr('等待中'),completed:tr('已完成'),
    aborted:tr('已中断'),failed:tr('失败')};
  const work={command:tr('执行命令'),tool:tr('调用工具'),search:tr('搜索中'),edit:tr('编辑文件')};
  let section,binding,watch,mount,list,key,timeout,clocks=[];

  function target() {
    if (document.hidden || !id || kind!=='composer' || !editorNode?.isConnected) return;
    let found;
    for (const panel of document.querySelectorAll('[data-summary-panel-variant]')) {
      const page=panel.closest('[data-app-shell-active-page]');
      if (!shown(panel) || page && !page.contains(editorNode)) continue;
      const bounds=panel.getBoundingClientRect();
      if (bounds.width<120 || bounds.height<=0 || bounds.left>=innerWidth || bounds.right<=0 ||
          bounds.top>=innerHeight || bounds.bottom<=0) continue;
      for (const toggle of panel.querySelectorAll(heading)) {
        if (!shown(toggle) || toggle.closest('[data-summary-panel-variant]')!==panel) continue;
        const area=toggle.closest('header').parentElement;
        const title=toggle.querySelector('span')?.textContent??toggle.textContent;
        const named=/^(子智能体|Subagents)$/i.test(title.trim());
        // A grouped row has a dedicated slot. Some versions instead use a
        // localized Open button or one clickable avatar per named thread.
        const group=area.querySelector('[data-slot="thread-summary-panel-item-avatar-group"]');
        if (!(group && shown(group))) {
          if (!named) continue;
          const buttons=area.querySelectorAll('button[aria-label],button[data-slot="thread-summary-panel-item-button"]');
          if (![...buttons].some(b=>shown(b) && (/^(打开子代理|打开子智能体|Open subagents)$/i.test(b.getAttribute('aria-label')) ||
            b.querySelector('[data-slot="thread-summary-panel-item-leading"] img[aria-hidden=true]')))) continue;
        }
        if (found) return; // Animating between two summaries.
        found=area;
      }
    }
    return found;
  }

  function build() {
    mount=document.createElement('div');
    mount.lang=uiLocale;
    mount.setAttribute('data-dg-agent-status','');
    const shadow=mount.attachShadow({mode:'open'});
    const style=new CSSStyleSheet();
    style.replaceSync(`
      :host{display:block;min-width:0;container-type:inline-size;cursor:default}
      [role=list]{margin:2px 18px 3px;color:var(--color-text,inherit);font:inherit;font-size:var(--text-xs,12px)}
      [role=listitem]{display:grid;grid-template-columns:6px minmax(0,1fr) auto max-content;
        align-items:center;column-gap:8px;line-height:1.45;min-height:26px}
      [role=listitem]::before{content:"";border-radius:50%;width:6px;height:6px;
        background:var(--color-text-tertiary,#909398)}
      [data-state=started]::before{background:var(--color-text-info,#3985dc)}
      [data-state=waiting]::before{background:var(--color-text-warning,#ce8927)}
      [data-state=completed]::before{background:var(--color-text-success,#179664)}
      [data-state=failed]::before{background:var(--color-text-danger,#dd5353)}
      .identity{display:flex;align-items:center;min-width:0;font-size:var(--text-sm,13px);gap:4px}
      .name,.state{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .state,.index,time{color:var(--color-text-secondary,inherit)}
      .index,time{font-size:var(--text-xs,12px);font-variant-numeric:tabular-nums;white-space:nowrap}
      time{min-width:5ch;text-align:end;direction:ltr}
      @container(max-width:260px){
        [role=list]{margin-inline:12px}
        [role=listitem]{grid-template-columns:6px minmax(0,1fr) max-content;column-gap:6px;padding-block:3px}
        .state{grid-row:2;grid-column:2 / -1}
        time{grid-row:1;grid-column:3}
      }
      @media(forced-colors:active){[role=listitem]::before{background:CanvasText}}
    `);
    shadow.adoptedStyleSheets=[style];
    list=element(shadow,'div');
    list.setAttribute('role','list');
    list.setAttribute('aria-label',tr('子智能体'));
  }

  function clear() {
    clearTimeout(timeout);
    clocks=[];
    key=null;
    list?.replaceChildren();
    mount?.remove();
  }
  function reset() {
    watch?.disconnect();
    section=watch=binding=null;
    clear();
  }
  function lost() {
    reset();
    onLost?.();
  }
  function recheck() {
    if (!section) return;
    // Leave host repair to the next pulse. Reinsertion here can trigger
    // a mutation loop when the native list is being rebuilt.
    if (binding!==epoch || !section.isConnected || target()!==section) lost();
  }
  function sync() {
    const next=target();
    if (section && (next!==section || epoch!==binding)) { reset(); return false; }
    if (!next) return false;
    if (!section) {
      section=next;
      binding=epoch;
      watch=new MutationObserver(recheck);
      watch.observe(section,{subtree:true,childList:true,attributes:true,
        attributeFilter:['aria-expanded','aria-hidden','aria-label','hidden','inert','data-slot']});
    }
    if (key && mount.parentElement!==section) section.append(mount);
    return true;
  }
  const live=row=>row.state==='started' || row.state==='waiting';
  const valid=n=>Number.isSafeInteger(n) && n>0;
  const pad=n=>String(n).padStart(2,'0');
  function format(ms) {
    const seconds=Math.floor(ms/1000);
    return (seconds>=3600?pad(Math.floor(seconds/3600))+':':'')+
      pad(Math.floor(seconds/60)%60)+':'+pad(seconds%60);
  }
  // One wall clock for all rows. Never extrapolate a finished duration,
  // or count from the first time a row happened to be visible.
  function tick() {
    if (!section?.isConnected || epoch!==binding || document.hidden) return lost();
    const now=Date.now();
    clocks=clocks.filter(({node,row})=>{
      const active=live(row), end=active?now:row.endedAt;
      if (!valid(row.startedAt) || !valid(end) || end<row.startedAt || end>now) {
        node.textContent='—';
        node.removeAttribute('datetime');
        return false;
      }
      const duration=end-row.startedAt;
      node.textContent=(row.approximate?'≈':'')+format(duration);
      node.dateTime='PT'+Math.floor(duration/1000)+'S';
      return active;
    });
    if (clocks.length) timeout=setTimeout(tick,1000);
  }
  function render(rows) {
    if (!Array.isArray(rows) || !rows.length) return clear();
    if (!section || epoch!==binding) return;
    const next=JSON.stringify(rows);
    if (key===next) return;
    if (!mount) build();
    clearTimeout(timeout);
    clocks=[];
    key=next;
    const fragment=document.createDocumentFragment();
    const sorted=rows.slice().sort((a,b)=>Number(live(b))-Number(live(a)));
    for (const [i,row] of sorted.entries()) {
      const line=element(fragment,'div');
      line.setAttribute('role','listitem');
      line.dataset.state=row.state||'unknown';
      const identity=element(line,'div','identity');
      const number=valid(row.slot)?row.slot:i+1;
      const name=row.name||tr`子智能体 ${number}`;
      element(identity,'bdi','name',name).title=name;
      if (row.name && rows.some(other=>other!==row && other.name===row.name))
        element(identity,'span','index','#'+number);
      const label=(row.state==='started' && work[row.activity]) || states[row.state] || tr('状态未知');
      element(line,'span','state',label).title=label;
      clocks.push({node:element(line,'time'),row});
    }
    list.replaceChildren(fragment);
    if (mount.parentElement!==section) section.append(mount);
    tick();
  }
  return {sync,render,dispose:reset};
}
