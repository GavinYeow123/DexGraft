// Only the native navigation group is a valid anchor. Never inspect thread titles,
// duplicate React actions, or depend on the composer / the optional row tooltip.
function createRailEntry(openCenter) {
  const rail='nav[role="navigation"] [data-app-action-sidebar-scroll] [data-sidebar-nav-list]';
  const own='button[data-pt-rail-entry="powertools"]';
  const button=document.createElement('button');
  button.type='button';
  if(typeof uiLocale==='string') button.lang=uiLocale;
  button.dataset.ptRailEntry='powertools';
  button.setAttribute('aria-label','DexGraft');
  button.setAttribute('aria-haspopup','dialog');
  button.setAttribute('aria-expanded','false');
  button.style.setProperty('-webkit-app-region','no-drag');
  const line=document.createElement('div');
  const lead=document.createElement('span');
  const title=document.createElement('span');
  title.textContent='DexGraft';
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  for (const [key,v] of Object.entries({width:18,height:18,viewBox:'0 0 24 24',fill:'none',
    stroke:'currentColor','stroke-width':1.8,'stroke-linecap':'round','aria-hidden':'true'})) svg.setAttribute(key,v);
  const path=document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d','M3 6h5m4 0h9M3 12h12m4 0h2M3 18h7m4 0h7M8 4v4m7 2v4m-5 2v4');
  svg.append(path);
  lead.append(svg);
  line.append(lead,title);
  const dot=document.createElement('span');
  dot.dataset.ptReleaseDot='';
  dot.style.cssText='flex:none;width:7px;height:7px;border-radius:50%;margin-inline-start:6px;background:#e44949;pointer-events:none';
  dot.setAttribute('aria-hidden','true');
  function badge(show) {
    if (show) line.append(dot); else dot.remove();
    button.setAttribute('aria-label',show?tr('DexGraft，有新版本'):'DexGraft');
  }
  button.append(line);
  let disposed=false;

  function locateMore() {
    let found;
    for (const group of document.querySelectorAll(rail)) {
      if (group.closest('[hidden],[inert],[aria-hidden="true"],[data-app-action-sidebar-thread-id],'+
          '[data-message-id],[data-turn-key],[contenteditable],[role="dialog"],[data-settings-navigation]')) continue;
      if (!group.querySelector(':scope > button[data-sidebar-destination][data-sidebar-cycle-item]')) continue;
      const nav=group.closest('nav[role="navigation"]');
      const area=nav.getBoundingClientRect();
      if (area.width<120 || area.right<=0 || area.left>=innerWidth) continue;
      const destination='[data-sidebar-destination],[data-app-action-sidebar-thread-id],[data-pt-rail-entry]';
      const items=[...group.querySelectorAll(':scope > button')].filter(el=>!el.matches(destination) &&
        el.checkVisibility({opacityProperty:true,visibilityProperty:true}));
      for (const anchor of items) {
        const row=anchor.querySelector(':scope > div');
        if (!row || anchor.disabled || anchor.closest('[hidden],[inert],[aria-hidden=true]')) continue;
        const keyed=anchor.matches('[data-testid="sidebar-more"],[data-sidebar-more]');
        const menu=anchor.matches('[aria-haspopup="menu"][data-state]') &&
          items.length===1 && anchor.previousElementSibling?.matches('[data-sidebar-destination][data-sidebar-cycle-item]');
        const slot=row.querySelector(':scope > span.icon-leading-slot') || row.querySelector(':scope > span:first-child');
        const label=row.querySelector(':scope > span.text-fade-truncate') || row.querySelector(':scope > span:last-child');
        if (!slot || !label || slot===label) continue;
        // Accept translated menus only in a proven navigation group. Keep
        // the original signature for hosts with no stable menu attributes.
        if (!keyed && !menu && !(anchor.matches('.sidebar-item[data-state]') &&
            slot.matches('.icon-leading-slot') && label.matches('.text-fade-truncate') &&
            /^(更多|More)$/i.test(label.textContent.trim()))) continue;
        const rect=anchor.getBoundingClientRect();
        if (rect.width<120 || rect.height<20 || rect.height>72 ||
            !anchor.checkVisibility({opacityProperty:true,visibilityProperty:true})) continue;
        if (found) return null; // Do not choose between two visible navigation roots.
        found={anchor,row,slot,label};
      }
    }
    return found;
  }
  function activate(event) {
    event.stopPropagation();
    if (disposed || !event.isTrusted || !button.isConnected ||
        button.previousElementSibling!==locateMore()?.anchor) return;
    openCenter(event);
  }
  button.addEventListener('click',activate);
  function sync() {
    if (disposed) return;
    // A host rerender may clone the whole list, including our inert old markup.
    for (const stale of document.querySelectorAll(rail+' > '+own)) if (stale!==button) stale.remove();
    const match=locateMore();
    if (!match) { button.remove(); return; }
    const {anchor,row,slot,label}=match;
    // Share visual classes only. In particular, never copy destination, cycle,
    // menu state, IDs, URLs, callbacks, native menu icons or keyboard shortcuts.
    for (const [to,from] of [[button,anchor],[line,row],[lead,slot],[title,label]]) {
      if (to.className!==from.className) to.className=from.className;
    }
    if (anchor.nextElementSibling!==button) anchor.after(button);
  }
  function dispose() {
    disposed=true;
    button.removeEventListener('click',activate);
    button.remove();
  }
  return {sync,dispose,badge,button:()=>button.isConnected?button:null};
}
