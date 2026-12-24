// Evaluated only in the verified isolated world. The player sees local ordinal
// IDs and enums. No text, tool parameters, raw thread IDs or command channel.
export default function createCompanion(kit,{surface,editor,scope,excluded,visible,unavailable,reduced}) {
  const layer=document.createElement('div');
  layer.setAttribute('data-dg-keke','');
  layer.setAttribute('aria-hidden','true');
  layer.style.cssText='all:initial;position:fixed;pointer-events:none;user-select:none;z-index:11;height:0';
  const anchor=document.createElement('div');
  anchor.style.cssText='position:relative;height:0;pointer-events:none';
  layer.attachShadow({mode:'open'}).append(anchor);
  document.body.append(layer);
  let player,dead=false,paused=false,low=reduced;
  let turn,epoch=0,seq=0,armed=false,closed=false,last,waiting,mode;
  let holdTimer=0,holdUntil=0;
  const MIN_TYPE_MS=850;
  const hasTimers=typeof setTimeout==='function' && typeof clearTimeout==='function';
  function clearHold() {
    if (holdTimer && hasTimers) clearTimeout(holdTimer);
    holdTimer=0;
    holdUntil=0;
  }
  function scheduleHold(ms) {
    if (holdTimer && hasTimers) clearTimeout(holdTimer);
    holdTimer=0;
    if (!hasTimers || ms<=0) { holdUntil=0; return; }
    holdTimer=setTimeout(()=>{
      holdTimer=0;
      if (!dead && !closed && !paused && !document.hidden) sync(low);
    },ms);
  }
  const footer=editor.closest('[data-thread-scroll-footer]') || editor.closest('[data-codex-composer-root]') || surface;
  const skip=excluded+',[contenteditable],[data-message-id],pre,code,[data-completed-response-item],'+
    '[data-activity-outgoing],[data-closing=true],[data-subagent],[data-agent-thread-id],[data-subagent-thread-id]';
  function prompt() {
    // Never infer a request from a permission picker, historical message,
    // auto-resolution label, or a portal shared with another conversation.
    const nodes=scope.querySelectorAll('[data-codex-approval-surface],[data-request-input-dismiss]');
    if (!nodes.length) return;
    const current=Array.from(scope.querySelectorAll('[data-turn-key],[data-turn-transcript]'))
      .reverse().find(el=>!el.closest(skip) && visible(el));
    const row=current?.closest('[data-turn-key]') || current;
    let found;
    for (const el of nodes) {
      if (el.closest(skip) || !visible(el) || el.matches(':disabled,[aria-disabled=true]') ||
          !footer?.contains(el) && !row?.contains(el)) continue;
      if (el.hasAttribute('data-codex-approval-surface')) return 'approval';
      found='question';
    }
    return found;
  }
  function place() {
    if (!layer.isConnected || !surface.isConnected) return unavailable();
    const rect=surface.getBoundingClientRect(), z=layer.currentCSSZoom || 1;
    const width=rect.width/z, side=Math.max(80,Math.min(104,Math.round(width*.24)));
    const hide=width<96 || rect.top<side*.92*z || rect.top>innerHeight ||
      rect.right>innerWidth+1 || rect.right<(side+12)*z;
    const style=layer.style;
    const put=(key,value)=>{if (style[key]!==value) style[key]=value;};
    put('left',Math.round(rect.left/z)+'px');
    put('top',Math.round(rect.top/z)+'px');
    put('width',Math.round(width)+'px');
    put('visibility',hide?'hidden':'visible');
    if (paused!==hide) {
      paused=hide;
      if (hide) clearHold();
      player?.pause(hide);
    }
  }
  function send(kind,extra={}) {
    player.send({session:'main',turn:String(turn),epoch,seq:++seq,kind,...extra});
    last=kind;
  }
  function sync(nextReduced) {
    if (dead) return;
    place();
    if (dead) return;
    if (low!==nextReduced) { low=nextReduced; player.reduce(low); }
    if (closed || turn==null || !turn) return;
    const request=prompt();
    const terminal=['success','failure','stop'].includes(mode);
    if (request) {
      clearHold();
      if (waiting!==request) send(request);
      waiting=request;
      if (terminal) armed=false;
      return;
    }
    if (terminal) {
      clearHold();
      if (armed && !waiting && mode!=='stop' && !document.hidden && !paused)
        send(mode,{terminal:true});
      else send('stop');
      closed=true;
      return;
    }
    if (waiting) {
      clearHold();
      send('resume',{activity:mode==='think'?'read':mode});
      waiting=null;
      last=mode;
      if (mode==='think') send('think');
      return;
    }
    if (mode==='type') {
      if (last!=='type') {
        send('type');
        if (hasTimers) holdUntil=Date.now()+MIN_TYPE_MS;
      }
      if (holdTimer && hasTimers) { clearTimeout(holdTimer); holdTimer=0; }
      return;
    }
    const now=Date.now();
    if ((mode==='read' || mode==='think') && holdUntil>now && !paused && !document.hidden && hasTimers) {
      if (last!=='type') send('type');
      if (!holdTimer) scheduleHold(holdUntil-now);
      return;
    }
    clearHold();
    if (mode!==last) send(mode);
  }
  function report(data,reset) {
    if (dead || !reset && data.turn && data.turn<turn) return;
    if (reset || data.turn!==turn) {
      clearHold();
      turn=data.turn;
      epoch++;
      seq=0;
      send('select');
      waiting=null;
      closed=armed=false;
    }
    mode=data.mode;
    if (mode==='daily') { clearHold(); return; }
    if (!closed && !['success','failure','stop'].includes(mode)) {
      armed=true;
      if (!reset && data.burst===true && (mode==='read' || mode==='think') &&
          !waiting && !paused && !document.hidden && hasTimers)
        holdUntil=Math.max(holdUntil,Date.now()+MIN_TYPE_MS);
    }
    sync(low);
  }
  function destroy() {
    if (dead) return;
    dead=true;
    clearHold();
    layer.remove();
    player?.destroy();
  }
  try {
    place();
    player=kit.mount(anchor,{reduced:low,onUnavailable:unavailable});
    if (paused) player.pause();
    player.ready.then(ok=>{if (!dead && !ok) unavailable();});
    return {sync,report,destroy,freeze(){clearHold();armed=false;},status:()=>player.status()};
  } catch (error) {
    destroy();
    throw error;
  }
}
