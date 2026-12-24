// Evaluated only in the verified isolated world. The player sees local ordinal
// IDs and enums. No text, tool parameters, raw thread IDs or command channel.
export default function createCompanion(kit,{surface,editor,scope,excluded,visible,unavailable,reduced,size='standard'}) {
  const layer=document.createElement('div');
  layer.setAttribute('data-dg-keke','');
  layer.setAttribute('aria-hidden','true');
  layer.style.cssText='all:initial;position:fixed;pointer-events:none;user-select:none;z-index:11;height:0';
  const anchor=document.createElement('div');
  anchor.style.cssText='position:relative;height:0;pointer-events:none';
  layer.attachShadow({mode:'open'}).append(anchor);
  document.body.append(layer);
  const SIZE_CAPS={small:88,standard:104,large:128};
  let player,dead=false,paused=false,low=reduced,isDark=false;
  let sizeTier=Object.hasOwn(SIZE_CAPS,size)?size:'standard';
  let turn,epoch=0,seq=0,armed=false,closed=false,last,waiting,mode,heavy=false;
  let holdTimer=0,holdUntil=0,holdMode='type';
  let gazeTimer=0,lastMove=0,lastWake=0,following=false,anchorBox=null,listenersBound=false;
  let pat=null,patCoolUntil=0;
  const MIN_TYPE_MS=850,GAZE_THROTTLE_MS=32,GAZE_IDLE_MS=2200,WAKE_COOLDOWN_MS=1500;
  const PAT_COOLDOWN_MS=6000,PAT_STROKE_GAP_MS=700,PAT_MAX_MS=2200,PAT_MIN_MS=160;
  const isTyping=m=>m==='type' || m==='edit' || m==='run';
  const hasTimers=typeof setTimeout==='function' && typeof clearTimeout==='function';
  const rootEl=document.documentElement;
  const win=typeof window!=='undefined'?window:null;
  function detectDark() {
    const theme=rootEl?.dataset?.theme;
    if (theme==='dark') return true;
    if (theme==='light') return false;
    if (rootEl?.classList?.contains('dark') || document.body?.classList?.contains('dark')) return true;
    if (typeof getComputedStyle!=='function') return false;
    const color=getComputedStyle(surface)?.color || getComputedStyle(document.body)?.color;
    const rgb=color?.match(/\d+/g)?.slice(0,3).map(Number);
    return rgb?.length===3 && rgb[0]+rgb[1]+rgb[2]>400;
  }
  function clearHold() {
    if (holdTimer && hasTimers) clearTimeout(holdTimer);
    holdTimer=0;
    holdUntil=0;
  }
  function clearPat() {
    pat=null;
  }
  function clearGaze() {
    if (gazeTimer && hasTimers) clearTimeout(gazeTimer);
    gazeTimer=0;
    if (following) {
      following=false;
      player?.follow?.(null);
    }
  }
  function clearPointer() {
    clearGaze();
    clearPat();
  }
  function canFollow() {
    return !dead && !paused && !document.hidden && !low && !waiting &&
      (!last || last==='select' || last==='daily' || last==='stop' ||
        last==='think' || last==='read' || last==='wait');
  }
  function canPat() {
    return !dead && !paused && !document.hidden && !low && !waiting &&
      (!last || last==='select' || last==='daily' || last==='stop' || closed);
  }
  function trackPat(x,y,now) {
    if (!player?.pet || !anchorBox || !canPat() || now<patCoolUntil) { clearPat(); return; }
    const {cx,cy,side}=anchorBox;
    const dx=x-cx, dy=y-cy;
    // Head crown & ahoge region above the composer edge; canvas stays pointer-events:none.
    if (Math.abs(dx)>side*.44 || dy<-side*.48 || dy>side*.04) { clearPat(); return; }
    const minStep=Math.max(6,side*.075);
    if (!pat || now-pat.t>PAT_STROKE_GAP_MS || now-pat.start>PAT_MAX_MS) {
      pat={ax:x,lx:x,ly:y,t:now,start:now,dir:0,flips:0};
      return;
    }
    const dt=Math.max(1,now-pat.t);
    const stepX=x-pat.lx, stepY=y-pat.ly;
    pat.lx=x; pat.ly=y; pat.t=now;
    if (Math.abs(stepX)/dt>2.6 || Math.abs(stepX)>side*.9) { clearPat(); return; }
    if (Math.abs(stepY)>Math.abs(stepX)*2.2+8) return;
    const delta=x-pat.ax;
    if (Math.abs(delta)<minStep) return;
    const dir=delta>0?1:-1;
    if (pat.dir===0 || dir===pat.dir) {
      pat.dir=dir;
      pat.ax=x;
      return;
    }
    pat.dir=dir;
    pat.ax=x;
    pat.flips++;
    if (pat.flips>=3 && now-pat.start>=PAT_MIN_MS) {
      clearPat();
      if (player.pet()) patCoolUntil=now+PAT_COOLDOWN_MS;
    }
  }
  function onPointerMove(e) {
    if (!anchorBox) { clearPointer(); return; }
    const allowFollow=!!player?.follow && canFollow();
    const allowPat=!!player?.pet && canPat();
    if (!allowFollow && !allowPat) { clearPointer(); return; }
    const now=Date.now();
    if (now-lastMove<GAZE_THROTTLE_MS) return;
    lastMove=now;
    if (allowPat) trackPat(e.clientX,e.clientY,now);
    else clearPat();
    if (!allowFollow) { clearGaze(); return; }
    const {cx,cy,side}=anchorBox;
    const dx=e.clientX-cx, dy=e.clientY-cy;
    const dist=Math.hypot(dx,dy);
    const radius=Math.max(260,side*3.4);
    if (!(dist<=radius)) { clearGaze(); return; }
    const fade=dist<=radius*.7?1:Math.max(0,(radius-dist)/(radius*.3));
    const nx=Math.max(-.82,Math.min(.82,Math.tanh(dx/(side*1.45))))*fade;
    const ny=Math.max(-.68,Math.min(.68,Math.tanh(dy/(side*1.45))))*fade;
    following=true;
    player.follow(nx,ny);
    if (gazeTimer && hasTimers) clearTimeout(gazeTimer);
    gazeTimer=hasTimers?setTimeout(clearGaze,GAZE_IDLE_MS):0;
  }
  function onComposeActivity() {
    if (dead || paused || document.hidden || low || !player?.wake) return;
    if (waiting || (mode && mode!=='daily' && !closed)) return;
    const now=Date.now();
    if (now-lastWake<WAKE_COOLDOWN_MS) return;
    lastWake=now;
    player.wake();
  }
  function bindListeners() {
    if (listenersBound) return;
    listenersBound=true;
    document.addEventListener?.('pointermove',onPointerMove,{passive:true});
    rootEl?.addEventListener?.('pointerleave',clearPointer,{passive:true});
    win?.addEventListener?.('blur',clearPointer,{passive:true});
    editor.addEventListener?.('focusin',onComposeActivity,{passive:true});
    editor.addEventListener?.('input',onComposeActivity,{passive:true});
  }
  function unbindListeners() {
    if (!listenersBound) return;
    listenersBound=false;
    document.removeEventListener?.('pointermove',onPointerMove);
    rootEl?.removeEventListener?.('pointerleave',clearPointer);
    win?.removeEventListener?.('blur',clearPointer);
    editor.removeEventListener?.('focusin',onComposeActivity);
    editor.removeEventListener?.('input',onComposeActivity);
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
    const d=Math.max(1,typeof devicePixelRatio==='number'?devicePixelRatio:1);
    const snap=v=>(Math.round(v*d)/(d*z))+'px';
    const cap=SIZE_CAPS[sizeTier]||104;
    const ratio=sizeTier==='large'?.28:.24;
    const width=rect.width/z, side=Math.max(80,Math.min(cap,Math.round(width*ratio)));
    const hide=width<96 || rect.top<side*.92*z || rect.top>innerHeight ||
      rect.right>innerWidth+1 || rect.right<(side+12)*z;
    anchorBox={cx:rect.right-(12+side*.5)*z,cy:rect.top-side*.42*z,side:side*z};
    const style=layer.style;
    const put=(key,value)=>{if (style[key]!==value) style[key]=value;};
    put('left',snap(rect.left));
    put('top',snap(rect.top));
    put('width',Math.round(width)+'px');
    put('visibility',hide?'hidden':'visible');
    const nextDark=detectDark();
    if (nextDark!==isDark) {
      isDark=nextDark;
      player?.theme?.(isDark);
    }
    if (paused!==hide) {
      paused=hide;
      if (hide) { clearHold(); clearPointer(); }
      player?.pause(hide);
    }
  }
  function send(kind,extra={}) {
    player.send({session:'main',turn:String(turn),epoch,seq:++seq,kind,...extra});
    last=kind;
    if (!canFollow()) clearGaze();
    if (!canPat()) clearPat();
  }
  function sync(nextReduced,nextSize) {
    if (dead) return;
    if (nextSize!==undefined) {
      const resolved=Object.hasOwn(SIZE_CAPS,nextSize)?nextSize:'standard';
      if (resolved!==sizeTier) {
        sizeTier=resolved;
        player?.size?.(sizeTier);
      }
    }
    place();
    if (dead) return;
    if (low!==nextReduced) { low=nextReduced; if (low) clearPointer(); player.reduce(low); }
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
        send(mode,{terminal:true,heavy});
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
    if (isTyping(mode)) {
      holdMode=mode;
      if (last!==mode) {
        send(mode);
        if (hasTimers) holdUntil=Date.now()+MIN_TYPE_MS;
      }
      if (holdTimer && hasTimers) { clearTimeout(holdTimer); holdTimer=0; }
      return;
    }
    const now=Date.now();
    if ((mode==='read' || mode==='think') && holdUntil>now && !paused && !document.hidden && hasTimers) {
      if (last!==holdMode) send(holdMode);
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
      closed=armed=heavy=false;
    }
    mode=data.mode;
    heavy=data.heavy===true && (mode==='success' || mode==='failure');
    if (mode==='daily') { clearHold(); return; }
    if (!closed && !['success','failure','stop'].includes(mode)) {
      armed=true;
      const burstKind=data.burst==='edit' || data.burst==='run' ? data.burst : data.burst===true ? 'type' : null;
      if (!reset && burstKind && (mode==='read' || mode==='think') &&
          !waiting && !paused && !document.hidden && hasTimers) {
        holdMode=burstKind;
        holdUntil=Math.max(holdUntil,Date.now()+MIN_TYPE_MS);
      }
    }
    sync(low);
    if (!reset && data.compact===true && !closed && !waiting && !paused && !document.hidden && !low &&
        !['daily','success','failure','stop'].includes(mode)) {
      player?.compact?.();
    }
  }
  function destroy() {
    if (dead) return;
    dead=true;
    clearHold();
    clearPointer();
    unbindListeners();
    layer.remove();
    player?.destroy();
  }
  try {
    place();
    player=kit.mount(anchor,{reduced:low,dark:isDark,size:sizeTier,onUnavailable:unavailable});
    bindListeners();
    if (paused) player.pause();
    player.ready.then(ok=>{if (!dead && !ok) unavailable();});
    return {sync,report,destroy,freeze(){clearHold();clearPointer();armed=false;},status:()=>player.status()};
  } catch (error) {
    destroy();
    throw error;
  }
}
