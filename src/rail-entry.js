// Only the native navigation group is a valid anchor. Never inspect thread titles,
// duplicate React actions, or depend on the composer / the optional row tooltip.
function createRailEntry(openCenter,shortcuts,currentEpoch) {
  const icons={
    home:'M4 20V10m8 10V4m8 16v-7',
    requests:'M8 5h13M8 12h13M8 19h13M3 5h1M3 12h1M3 19h1',
    stats:'M4 4h16v13H9l-5 4z M8 9h8m-8 4h5',
    quota:'M3 18a10 10 0 1 1 18 0M12 14l5-6',
    summary:'M9 7h11v14H9zM5 17H3V3h11v1m-2 8h5m-5 4h5',
    compact:'M4 4l6 6m-6 0h6V4m10 16-6-6m6 0h-6v6',
    settings:'M10 2h4l1 3 2 1 3-1 2 4-2 2v2l2 2-2 4-3-1-2 1-1 3h-4l-1-3-2-1-3 1-2-4 2-2v-2L2 9l2-4 3 1 2-1z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0'
  };
  const rail='nav[role="navigation"] [data-app-action-sidebar-scroll] [data-sidebar-nav-list]';
  const own='button[data-pt-rail-entry="powertools"]';
  const excluded='[hidden],[inert],[aria-hidden="true"],[data-app-action-sidebar-thread-id],'+
    '[data-message-id],[data-turn-key],[contenteditable],[role="dialog"],[data-settings-navigation]';
  const destination='[data-sidebar-destination][data-sidebar-cycle-item]';
  const button=document.createElement('button');
  button.type='button';
  button.lang=uiLocale;
  button.dataset.ptRailEntry='powertools';
  button.setAttribute('aria-haspopup','dialog');
  button.setAttribute('aria-expanded','false');
  if (shortcuts) button.setAttribute('aria-keyshortcuts','Shift+F10');
  button.style.setProperty('-webkit-app-region','no-drag');
  const line=document.createElement('div');
  const lead=document.createElement('span');
  const title=document.createElement('span');
  title.textContent='DexGraft';
  graftMark(lead,true);
  line.append(lead,title);
  const tag=document.createElement('span');
  tag.dataset.ptReleaseDot='';
  tag.textContent=tr('有更新');
  tag.setAttribute('aria-hidden','true');
  let compact;
  function fitBadge(narrow) {
    if (narrow===compact) return;
    compact=narrow;
    // Preserve the native label in cramped navigation. The accessible name always includes the update.
    tag.style.cssText='flex:none;margin-inline-start:auto;pointer-events:none;border-radius:999px;'+
      (narrow?'width:7px;height:7px;overflow:hidden;font-size:0;background:var(--color-text-danger,Crimson)':
        'padding:0 6px;white-space:nowrap;font-size:12px;font-weight:600;line-height:17px;'+
        'background:color-mix(in srgb,currentColor 12%,transparent)');
  }
  function badge(show,hints='') {
    if (!show) tag.remove();
    else if (tag.parentElement!==line) line.append(tag);
    button.setAttribute('aria-label',show?tr('DexGraft，有新版本'):'DexGraft');
    button.title=(show?tr('DexGraft · 有新版本可用'):tr('DexGraft · 打开用量概览、额度与设置'))+
      (shortcuts?'\n'+tr('右键或 Shift+F10 打开快捷菜单'):'')+hints;
  }
  badge(false);
  button.append(line);
  let disposed=false,mountedGroup;

  function locateMore() {
    let found;
    for (const group of document.querySelectorAll(rail)) {
      if (group.closest(excluded)) continue;
      const nav=group.closest('nav[role="navigation"]');
      const area=nav.getBoundingClientRect();
      if (area.width<120 || area.right<=0 || area.left>=innerWidth) continue;
      const items=[...group.querySelectorAll(':scope > button:not([data-pt-rail-entry])')].filter(el=>
        !el.closest(excluded) && el.checkVisibility({opacityProperty:true,visibilityProperty:true}));
      const destinations=items.filter(el=>el.matches(destination));
      if (!destinations.length) continue;
      const others=items.filter(el=>!el.matches(destination));
      const menus=others.filter(el=>{
        if (el.hasAttribute('data-sidebar-destination')) return false;
        if (el.matches('[data-testid="sidebar-more"],[data-sidebar-more]')) return true;
        if (!el.hasAttribute('data-state')) return false;
        if (el.matches('[aria-haspopup]:not([aria-haspopup=false]),[aria-controls]') &&
            (el.matches('.sidebar-item') || others.length===1 && el.previousElementSibling?.matches(destination))) return true;
        const label=el.querySelector(':scope > div > span.text-fade-truncate');
        return el.matches('.sidebar-item') && el.querySelector(':scope > div > span.icon-leading-slot') &&
          /^(更多|More)$/i.test(label?.textContent.trim());
      });
      // Never guess between visible roots, duplicate menus or unrecognized controls.
      if (found || menus.length>1 || !menus.length && others.length) return null;
      const anchor=menus[0] || destinations.at(-1);
      const rect=anchor.getBoundingClientRect();
      if (anchor.disabled || rect.width<120 || rect.height<20 || rect.height>72) return null;
      const row=anchor.querySelector(':scope > div');
      found={group,anchor,row,slot:row?.querySelector(':scope > span.icon-leading-slot'),
        label:row?.querySelector(':scope > span.text-fade-truncate')};
    }
    return found;
  }
  const valid=event=>!disposed && event.isTrusted && !document.hidden && button.isConnected && button.parentElement===mountedGroup &&
    mountedGroup?.matches(rail) && !button.closest(excluded) && button.checkVisibility({visibilityProperty:true,opacityProperty:true});
  function activate(event) {
    event.stopPropagation();
    if (!valid(event)) return;
    closeMenu();
    openCenter(event);
  }
  button.addEventListener('click',activate);
  // Keep the menu in its own shadow tree. The composer can be detached, and
  // adding a second row inside the native list would change its identity.
  let menu;
  function closeMenu(restore=false) {
    if (!menu) return;
    const old=menu;
    menu=null;
    old.stop.abort();
    button.setAttribute('aria-haspopup','dialog');
    button.setAttribute('aria-expanded','false');
    old.host.remove();
    if (restore && button.isConnected) button.focus({preventScroll:true});
  }
  function quick(event) {
    const keyboard=event.type==='keydown';
    if (keyboard && (event.isComposing || event.altKey || event.ctrlKey || event.metaKey ||
        !(event.key==='ContextMenu'||event.shiftKey && event.key==='F10'))) return;
    if (!shortcuts || !valid(event) || !button.showPopover || locateMore()?.group!==mountedGroup) return;
    const items=shortcuts();
    if (!items) return;
    const binding=currentEpoch?.();
    event.preventDefault();
    event.stopPropagation();
    closeMenu();
    const host=document.createElement('div');
    host.dataset.dgRailMenu='';
    host.lang=uiLocale;
    host.popover='manual';
    host.style.cssText='position:fixed;inset:auto;margin:0;padding:0;border:0;background:none;overflow:visible;'+
      'width:auto;height:auto;max-width:none;max-height:none;-webkit-app-region:no-drag';
    const rgb=getComputedStyle(button).color.match(/\d+/g)?.slice(0,3).map(Number);
    host.style.colorScheme=rgb?.length===3 && rgb[0]+rgb[1]+rgb[2]>400?'dark':'light';
    const shadow=host.attachShadow({mode:'open'});
    const skin=new CSSStyleSheet();
    skin.replaceSync(`
      [role=menu]{--bg:#fff;--text:#14171f;--sub:#5f6776;--edge:#d5dbe6;--hover:#eef4ff;--focus:#1d5bd6;
        box-sizing:border-box;padding:5px;border-radius:12px;color:var(--text);background:var(--bg);
        border:1px solid var(--edge);box-shadow:0 10px 30px #0f172a20,0 2px 6px #0f172a0d;
        font:13px/1.45 "Segoe UI Variable Text","Segoe UI","Microsoft YaHei UI",system-ui,sans-serif;overflow:auto;overscroll-behavior:contain}
      [role=menu][data-dark]{--bg:#22252c;--text:#f3f4f6;--sub:#9ea6b4;--edge:#3d4352;--hover:#1d2d47;--focus:#7ab0ff;
        box-shadow:0 10px 30px #0007,0 2px 6px #0003}
      button{display:flex;gap:9px;align-items:flex-start;text-align:start;padding:7px 10px;color:inherit;background:none;
        border:0;width:100%;border-radius:8px;cursor:pointer;font:inherit;overflow-wrap:anywhere}
      svg{flex:none;margin-top:1px;width:16px;height:16px;color:var(--sub)}
      button[aria-disabled=true]{color:var(--sub);cursor:default}
      button[aria-disabled=false]:hover,button:focus-visible{background:var(--hover)}
      button[aria-disabled=false]:is(:hover,:focus-visible) svg{color:var(--focus)}
      button:focus-visible{outline:1.5px solid var(--focus);outline-offset:-2px}
      small{display:block;font-size:12px;margin-top:2px}
      [role=separator]{margin:4px 10px;border-top:1px solid var(--edge)}
      @media(prefers-reduced-motion:no-preference){button{transition:background-color .12s ease}}
    `);
    shadow.adoptedStyleSheets=[skin];
    const list=document.createElement('div');
    list.setAttribute('role','menu');
    list.toggleAttribute('data-dark',host.style.colorScheme==='dark');
    list.setAttribute('aria-label','DexGraft');
    shadow.append(list);
    const entries=items.map(([page,label,reason])=>{
      const el=document.createElement('button');
      el.type='button';
      el.tabIndex=-1;
      el.dataset.page=page;
      if(page==='summary' || page==='settings') {
        const divider=document.createElement('div');
        divider.setAttribute('role','separator');
        list.append(divider);
      }
      const ns='http://www.w3.org/2000/svg';
      const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
      svg.setAttribute('viewBox','0 0 24 24');
      svg.setAttribute('width','14');svg.setAttribute('height','14');
      svg.setAttribute('aria-hidden','true');
      path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');
      path.setAttribute('stroke-width','1.8');path.setAttribute('stroke-linejoin','round');path.setAttribute('stroke-linecap','round');
      path.setAttribute('d',icons[page]);svg.append(path);
      const text=document.createElement('span');
      text.textContent=label;
      el.append(svg,text);
      el.setAttribute('role','menuitem');
      el.setAttribute('aria-disabled',String(!!reason));
      if (reason) {
        const [status,details]=Array.isArray(reason)?reason:[reason,reason];
        text.append(Object.assign(document.createElement('small'),{textContent:status}));
        el.setAttribute('aria-description',details);
        el.title=details;
      } else if (page==='compact') el.setAttribute('aria-description',tr('只复制命令，不会发送或替换草稿。'));
      el.onclick=e=>{
        if (!valid(e) || reason || menu?.host!==host || !host.matches(':popover-open') || !list.contains(el) ||
            el.matches(':disabled,[aria-disabled=true]') || !el.checkVisibility({opacityProperty:true,visibilityProperty:true}) ||
            locateMore()?.group!==mountedGroup) return;
        closeMenu(true);
        // Restoring focus can synchronously switch sessions. Reconcile afterwards
        // so a stale selection cannot silently fall back to a different scope.
        const item=shortcuts()?.find(([key])=>key===page);
        if (item && !item[2] && !menu && binding===currentEpoch?.() && valid(e)) openCenter(e,page);
      };
      list.append(el);
      return el;
    });
    list.onkeydown=e=>{
      if (!e.isTrusted || e.isComposing) return;
      if (e.key==='Tab') return closeMenu(true);
      const n=entries.length,i=entries.indexOf(e.target);
      const next={ArrowDown:(i+1)%n,ArrowUp:(i+n-1)%n,Home:0,End:n-1}[e.key];
      if (e.key!=='Escape' && !Number.isInteger(next)) return;
      e.preventDefault();
      if (e.key==='Escape') closeMenu(true);
      else entries[next].focus();
    };
    for(const key of ['keydown','keyup','pointerdown','mousedown','click','contextmenu'])
      list.addEventListener(key,e=>e.stopPropagation());
    document.body.append(host);
    try { host.showPopover(); } catch { host.remove();return; }
    const stop=new AbortController();
    menu={host,stop};
    const zoom=host.currentCSSZoom||1;
    const w=document.documentElement.clientWidth,h=document.documentElement.clientHeight;
    list.style.width=Math.max(1,Math.min(226,(w-12)/zoom))+'px';
    list.style.maxHeight=Math.max(1,(h-12)/zoom)+'px';
    const anchor=button.getBoundingClientRect(),box=host.getBoundingClientRect();
    const pointer=!keyboard && (event.clientX || event.clientY);
    const x=pointer?event.clientX:anchor.left, y=pointer?event.clientY:anchor.bottom;
    host.style.left=Math.max(6,Math.min(w-box.width-6,x))/zoom+'px';
    host.style.top=Math.max(6,Math.min(h-box.height-6,y+box.height>h-6?anchor.top-box.height:y))/zoom+'px';
    button.setAttribute('aria-haspopup','menu');
    button.setAttribute('aria-expanded','true');
    for(const type of ['focusin','pointerdown','scroll','resize','visibilitychange','blur']){
      window.addEventListener(type,e=>{
        if (e.type==='blur' && e.target!==window || e.composedPath().includes(host)) return;
        // Resize and scroll are queued until rendering. A notification may
        // predate this menu even though we receive it after showPopover().
        // The conversation can also keep scrolling while the menu is open.
        if (e.type==='resize' || e.type==='scroll') {
          if (e.type==='scroll' && e.target!==document && e.target!==window && !e.target.contains?.(button)) return;
          const root=document.documentElement,now=button.getBoundingClientRect();
          if(button.isConnected && root.clientWidth===w && root.clientHeight===h &&
             (host.currentCSSZoom||1)===zoom && now.left===anchor.left && now.top===anchor.top &&
             now.width===anchor.width && now.height===anchor.height)return;
        }
        closeMenu();
      },{capture:true,signal:stop.signal});
    }
    entries.find(b=>b.getAttribute('aria-disabled')==='false')?.focus({preventScroll:true});
  }
  button.addEventListener('keydown',quick);
  button.addEventListener('contextmenu',quick);
  // sidebar-item only provides the corner radius. Keep the host's theme and
  // density tokens, but never mirror menu state, actions or arbitrary values.
  const navigation=new Set([
    'relative','overflow-hidden','cursor-interaction','text-default',
    'h-[var(--nav-item-height,var(--height-token-row))]',
    'px-[var(--padding-row-cell-x,var(--padding-row-x))]','py-row-y','in-data-[sidebar-flat]:pe-2',
    'gap-nav-row-content','min-w-[var(--icon-leading-size)]',
    'hover:bg-secondary-ghost-hover','focus-visible:outline-solid','focus-visible:outline-2',
    'focus-visible:outline-ring','focus-visible:outline-offset-[-2px]'
  ]);
  const base=/^(?:sidebar-item|icon-leading-slot|text-fade-truncate|(?:inline-)?flex|flex-(?:1|auto|none|row)|(?:grow|shrink)(?:-0)?|items-center|justify-(?:center|start|between)|truncate|w-full|min-w-0|text-(?:left|start|sm|xs|base)|font-(?:normal|medium)|rounded(?:-sm|-md|-lg|-xl|-2xl|-full)?|(?:gap(?:-x)?|p[xytrblse]?|h|w)-\d+(?:\.5)?)$/;
  function sync() {
    if (disposed) return;
    // A host rerender may clone the whole list, including our inert old markup.
    for (const stale of document.querySelectorAll(rail+' > '+own)) if (stale!==button) stale.remove();
    const match=locateMore();
    if (menu && (!match || match.group!==mountedGroup || button.parentElement!==mountedGroup ||
        !menu.host.matches(':popover-open'))) closeMenu();
    mountedGroup=match?.group;
    if (!match) { button.remove(); return; }
    const {anchor,row,slot,label}=match;
    fitBadge(anchor.offsetWidth<160);
    for (const [to,from,fallback] of [[button,anchor,'sidebar-item'],[line,row,'flex items-center gap-2'],
      [lead,slot,'icon-leading-slot'],[title,label,'text-fade-truncate']]) {
      const tokens=[...(from?.classList||[])].filter(name=>base.test(name) || navigation.has(name));
      // Without More, the last destination can be the currently selected page.
      if (to===button && anchor.classList.contains('text-emphasis')) {
        for (const name of ['text-default','hover:bg-secondary-ghost-hover']) {
          if (!tokens.includes(name)) tokens.push(name);
        }
      }
      const classes=tokens.join(' ') || fallback;
      if (to.className!==classes) to.className=classes;
    }
    if (anchor.nextElementSibling!==button) anchor.after(button);
    // The host's spacing utility may be absent or resolve to zero. Keep the
    // fallback off the row itself so a live density change is still observable.
    const spacing=parseFloat(getComputedStyle(line).columnGap)>0?'':'8px';
    if (lead.style.marginInlineEnd!==spacing) lead.style.marginInlineEnd=spacing;
  }
  function dispose() {
    disposed=true;
    mountedGroup=null;
    closeMenu();
    button.removeEventListener('keydown',quick);
    button.removeEventListener('contextmenu',quick);
    button.removeEventListener('click',activate);
    button.remove();
  }
  return {sync,dispose,badge,closeMenu,menuOpen:()=>!!menu,button:()=>button.isConnected?button:null};
}
