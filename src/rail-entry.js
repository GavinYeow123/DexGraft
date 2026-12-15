// Only the native navigation group is a valid anchor. Never inspect thread titles,
// duplicate React actions, or depend on the composer / the optional row tooltip.
function createRailEntry(openCenter) {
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
      (narrow?'width:7px;height:7px;overflow:hidden;font-size:0;background:#e44949':
        'padding:0 6px;white-space:nowrap;font-size:11px;font-weight:600;line-height:17px;'+
        'background:color-mix(in srgb,currentColor 12%,transparent)');
  }
  function badge(show) {
    if (!show) tag.remove();
    else if (tag.parentElement!==line) line.append(tag);
    button.setAttribute('aria-label',show?tr('DexGraft，有新版本'):'DexGraft');
    button.title=show?tr('DexGraft · 有新版本可用'):tr('DexGraft · 打开用量概览、额度与设置');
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
  function activate(event) {
    event.stopPropagation();
    if (disposed || !event.isTrusted || !button.isConnected || button.parentElement!==mountedGroup ||
        !mountedGroup?.matches(rail) || button.closest(excluded)) return;
    openCenter(event);
  }
  button.addEventListener('click',activate);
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
  }
  function dispose() {
    disposed=true;
    mountedGroup=null;
    button.removeEventListener('click',activate);
    button.remove();
  }
  return {sync,dispose,badge,button:()=>button.isConnected?button:null};
}
