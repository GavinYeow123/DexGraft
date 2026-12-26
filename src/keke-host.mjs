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
  let player,dead=false,parked=false,paused=false,low=reduced,isDark=false;
  let sizeTier=Object.hasOwn(SIZE_CAPS,size)?size:'standard';
  let turn,epoch=0,seq=0,armed=false,closed=false,last,waiting,mode,heavy=false;
  let holdTimer=0,holdUntil=0,holdMode='type';
  let gazeTimer=0,lastMove=0,lastWake=0,following=false,anchorBox=null,listenersBound=false;
  let pat=null,patCoolUntil=0,lastPatSuccessAt=0,patCount=0;
  let orbit=null,dizzyUntil=0,finish=0,cheerUntil=0;
  function resetPlay() {
    clearPointer();
    patCount=lastPatSuccessAt=patCoolUntil=dizzyUntil=cheerUntil=finish=0;
  }
  let lastActivityAt=Date.now(),isNight=false,pressureTier='normal',agentsTier=0;
  let winStreak=0,failStreak=0,hiddenTurn=null,pendingCatchup=null;
  let curSurface=surface,curEditor=editor,curScope=scope,curVisible=visible,curUnavailable=unavailable;
  const resolveFooter=()=>curEditor.closest('[data-thread-scroll-footer]') || curEditor.closest('[data-codex-composer-root]') || curSurface;
  let footer=resolveFooter();
  const MIN_TYPE_MS=850,GAZE_THROTTLE_MS=32,GAZE_IDLE_MS=2200,WAKE_COOLDOWN_MS=1500;
  const PAT_COOLDOWN_MS=6000,PAT_STROKE_GAP_MS=700,PAT_MAX_MS=2200,PAT_MIN_MS=160,PAT_NUZZLE_WINDOW_MS=28000;
  const CATCHUP_WINDOW_MS=120000;
  const isTyping=m=>['type','edit','run','notes','check'].includes(m);
  const holdLength=m=>m==='check'?2700:m==='notes'?2200:MIN_TYPE_MS;
  const hasTimers=typeof setTimeout==='function' && typeof clearTimeout==='function';
  const rootEl=document.documentElement;
  const win=typeof window!=='undefined'?window:null;
  function detectNight() {
    try { const h=new Date().getHours(); return h>=23 || h<5; } catch { return false; }
  }
  function pushCircadian() {
    isNight=detectNight();
    const idleSec=Math.max(0,(Date.now()-lastActivityAt)/1000);
    player?.circadian?.(isNight,idleSec);
  }
  function detectDark() {
    const theme=rootEl?.dataset?.theme;
    if (theme==='dark') return true;
    if (theme==='light') return false;
    if (rootEl?.classList?.contains('dark') || document.body?.classList?.contains('dark')) return true;
    if (typeof getComputedStyle!=='function') return false;
    const color=getComputedStyle(curSurface)?.color || getComputedStyle(document.body)?.color;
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
    orbit=null;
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
      (closed || !last || last==='select' || last==='daily' || last==='stop' ||
        last==='think' || last==='read' || last==='search' || last==='wait');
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
      const dir=pat.dir || 1;
      const consecutive=lastPatSuccessAt>0 && now-lastPatSuccessAt<=PAT_NUZZLE_WINDOW_MS;
      clearPat();
      const count=consecutive?patCount+1:1;
      if (player.pet({consecutive,dir,...(count>=3?{hide:true}:{})})) {
        patCount=count>=3?0:count;
        patCoolUntil=now+PAT_COOLDOWN_MS;
        lastPatSuccessAt=now;
        lastActivityAt=now;
        pushCircadian();
      }
    }
  }
  // Signed angular travel rejects back-and-forth strokes. No pointer history is retained.
  function circle(x,y,now) {
    const r=Math.hypot(x,y);
    if (now<dizzyUntil || r<.5 || r>1.45 || !player?.dizzy) { orbit=null; return; }
    const angle=Math.atan2(y,x);
    const delta=angle-(orbit?.angle??angle);
    const step=Math.atan2(Math.sin(delta),Math.cos(delta));
    if (!orbit || now-orbit.at>320 || now-orbit.start>5200 || Math.abs(step)>1.45) {
      orbit={angle,start:now,at:now,arc:0};
      return;
    }
    orbit.arc+=step;
    orbit.angle=angle;
    orbit.at=now;
    if (Math.abs(orbit.arc)>=Math.PI*3.85 && now-orbit.start>=680) {
      if (player.dizzy(Math.sign(orbit.arc))) dizzyUntil=now+15000;
      orbit=null;
    }
  }
  function onPointerMove(e) {
    if (e.buttons || e.pointerType==='touch' || e.target?.closest?.('[data-pt-stage-one],[data-dg-agent-status]')) {
      clearPointer(); return;
    }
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
    const near=canPat() && dist<=side*.42;
    if (canPat()) circle(dx/side,dy/side,now);
    else orbit=null;
    following=true;
    player.follow(nx,ny,canPat()?dist/side:null);
    if (gazeTimer && hasTimers) clearTimeout(gazeTimer);
    gazeTimer=hasTimers?setTimeout(clearGaze,near?10500:GAZE_IDLE_MS):0;
  }
  function onComposeActivity() {
    if (dead || paused || document.hidden || low || !player?.wake) return;
    if (waiting || (mode && mode!=='daily' && !closed)) return;
    const now=Date.now();
    lastActivityAt=now;
    pushCircadian();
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
    curEditor.addEventListener?.('focusin',onComposeActivity,{passive:true});
    curEditor.addEventListener?.('input',onComposeActivity,{passive:true});
  }
  function unbindListeners() {
    trackCard(null);
    if (!listenersBound) return;
    listenersBound=false;
    document.removeEventListener?.('pointermove',onPointerMove);
    rootEl?.removeEventListener?.('pointerleave',clearPointer);
    win?.removeEventListener?.('blur',clearPointer);
    curEditor.removeEventListener?.('focusin',onComposeActivity);
    curEditor.removeEventListener?.('input',onComposeActivity);
  }
  function scheduleHold(ms) {
    if (holdTimer && hasTimers) clearTimeout(holdTimer);
    holdTimer=0;
    if (!hasTimers || ms<=0) { holdUntil=0; return; }
    holdTimer=setTimeout(()=>{
      holdTimer=0;
      if (!dead && !parked && !closed && !paused && !document.hidden) sync(low);
    },ms);
  }
  const skip=excluded+',[contenteditable],[data-message-id],pre,code,[data-completed-response-item],'+
    '[data-activity-outgoing],[data-closing=true],[data-subagent],[data-agent-thread-id],[data-subagent-thread-id]';
  const cardSelector='[class~="@container/request-card"],[data-request-input-card]';
  let card=null,cardFrame=0;
  function trackCard(next) {
    if (card===next) return;
    if (cardFrame) win.cancelAnimationFrame(cardFrame);
    card=next;
    cardFrame=0;
    if (!card || !win?.requestAnimationFrame) return;
    // Position can animate without a resize (including side panel width changes).
    // Read only the verified card, never the entire transcript, during this interval.
    let previous;
    function followCard() {
      cardFrame=0;
      if (!card || parked || dead) return;
      if (!card.isConnected || !curVisible(card) || card.closest(skip)) {
        trackCard(null);sync(low);return;
      }
      const r=card.getBoundingClientRect();
      if (!previous || r.top!==previous.top || r.right!==previous.right || r.width!==previous.width) {
        previous=r;place();
      }
      if (card && !parked && !dead) cardFrame=win.requestAnimationFrame(followCard);
    }
    cardFrame=win.requestAnimationFrame(followCard);
  }
  function prompt() {
    // Never infer a request from a permission picker, historical message,
    // auto-resolution label, or a portal shared with another conversation.
    const nodes=curScope.querySelectorAll('[data-codex-approval-surface],[data-request-input-dismiss],.composer-question-open');
    if (!nodes.length) return;
    const current=Array.from(curScope.querySelectorAll('[data-turn-key],[data-turn-transcript]'))
      .reverse().find(el=>!el.closest(skip) && curVisible(el));
    const row=current?.closest('[data-turn-key]') || current;
    let found;
    for (const el of nodes) {
      if (el.closest(skip) || !curVisible(el) || el.matches(':disabled,[aria-disabled=true]')) continue;
      if (el.matches('.composer-question-open')) {
        if (el.contains(curEditor) && !found) found={kind:'question',box:el};
        continue;
      }
      const open=el.closest('.composer-question-open');
      const attached=open?.contains(curEditor);
      if (!footer?.contains(el) && !row?.contains(el) && !attached) continue;
      if (el.hasAttribute('data-codex-approval-surface')) return {kind:'approval',box:attached?open:null};
      // The marker is a small dismiss button. Anchor to the actual request
      // panel or its expanded composer, never to the button or a transcript.
      const panel=el.closest(cardSelector);
      const box=panel && curVisible(panel)&&!panel.closest(skip)?panel:attached?open:null;
      if (!found || box) found={kind:'question',box};
    }
    return found;
  }
  function place() {
    if (parked) return;
    if (!layer.isConnected || !curSurface.isConnected) return curUnavailable();
    const input=curSurface.getBoundingClientRect(), z=layer.currentCSSZoom || 1;
    const q=card?.getBoundingClientRect();
    const raised=q && q.width>=96*z && q.height>0 && q.top<=input.top+1 &&
      q.right>input.left && q.left<input.right;
    const rect=raised?q:input;
    const d=Math.max(1,typeof devicePixelRatio==='number'?devicePixelRatio:1);
    const snap=v=>(Math.round(v*d)/(d*z))+'px';
    const cap=SIZE_CAPS[sizeTier]||104;
    const ratio=sizeTier==='large'?.28:.24;
    const width=rect.width/z, side=Math.max(80,Math.min(cap,Math.round(width*ratio)));
    const scale=raised?Math.min(1,Math.max(0,rect.top-2)/(side*.92*z)):1;
    const hide=width<96 || (raised?scale<.45:rect.top<side*.92*z) || rect.top>innerHeight ||
      rect.right>innerWidth+1 || rect.right<(side+12)*z;
    const transform=scale<1?'scale('+scale+')':'';
    if (anchor.style.transform!==transform) {
      anchor.style.transformOrigin='right bottom';
      anchor.style.transform=transform;
    }
    anchorBox={cx:rect.right-(12+side*.5)*z*scale,cy:rect.top-side*.42*z*scale,side:side*z*scale};
    const style=layer.style;
    const put=(key,value)=>{if (style[key]!==value) style[key]=value;};
    put('left',snap(rect.left));
    put('top',snap(rect.top));
    put('width',Math.round(width)+'px');
    put('visibility',hide?'hidden':'visible');
    put('zIndex',raised?'1000':'11');
    const nextDark=detectDark();
    if (nextDark!==isDark) {
      isDark=nextDark;
      player?.theme?.(isDark);
    }
    pushCircadian();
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
    if (dead || parked) return;
    if (nextSize!==undefined) {
      const resolved=Object.hasOwn(SIZE_CAPS,nextSize)?nextSize:'standard';
      if (resolved!==sizeTier) {
        sizeTier=resolved;
        player?.size?.(sizeTier);
      }
    }
    const activePrompt=prompt();
    player?.blockRest?.(!!activePrompt);
    trackCard(activePrompt?.box??null);
    place();
    if (dead) return;
    if (low!==nextReduced) { low=nextReduced; if (low) { clearPointer(); pendingCatchup=null; } player.reduce(low); }
    if (pendingCatchup && !document.hidden && !paused && !low && !waiting) {
      const c=pendingCatchup;
      pendingCatchup=null;
      if (c.turn===turn && Date.now()-c.at<=CATCHUP_WINDOW_MS) {
        lastActivityAt=Date.now();
        pushCircadian();
        player?.catchup?.(c.kind);
      }
    }
    if (closed || turn==null || !turn) return;
    const request=activePrompt?.kind;
    const terminal=['success','failure','stop'].includes(mode);
    if (request) {
      clearHold();
      if (waiting!==request) send(request);
      waiting=request;
      if (terminal) armed=false;
      return;
    }
    if (terminal) {
      lastActivityAt=Date.now();
      clearHold();
      const liveVisible=armed && !waiting && mode!=='stop' && !document.hidden && !paused;
      if (liveVisible) {
        let boostedHeavy=heavy, comeback=false, grade=finish||2;
        if (mode==='success') {
          if (failStreak>=2) boostedHeavy=true;
          if (failStreak>0) grade=failStreak>=2?4:Math.max(grade,3);
          if (grade>=3) {
            if (Date.now()<cheerUntil) grade=2;
            else { comeback=true; cheerUntil=Date.now()+45000; }
          }
          winStreak++; failStreak=0;
          player?.mood?.(winStreak>=2?'cheer':'neutral',winStreak>=2?14:0);
        } else if (mode==='failure') {
          failStreak++; winStreak=0;
          player?.mood?.(failStreak>=2?'focus':'neutral',0);
        }
        lastActivityAt=Date.now();
        pushCircadian();
        send(mode,{terminal:true,heavy:boostedHeavy,...(comeback?{comeback:true}:{}),
          ...(mode==='success'?{finish:grade}:{})});
      } else {
        if (heavy && (mode==='success' || mode==='failure') && !waiting &&
            hiddenTurn && hiddenTurn.turn===turn && Date.now()-hiddenTurn.at<=CATCHUP_WINDOW_MS) {
          if (mode==='success') { winStreak++; failStreak=0; }
          else { failStreak++; winStreak=0; }
          if (!document.hidden && !paused && !low) {
            lastActivityAt=Date.now();
            pushCircadian();
            send('stop');
            player?.catchup?.(mode);
            hiddenTurn=null;
            closed=true;
            return;
          }
          pendingCatchup={kind:mode,turn,at:Date.now()};
        } else if (mode==='stop') {
          player?.mood?.('neutral',0);
        }
        send('stop');
      }
      hiddenTurn=null;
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
        if (hasTimers) holdUntil=Date.now()+holdLength(mode);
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
    if (reset) {
      resetPlay();
      winStreak=0; failStreak=0; hiddenTurn=null; pendingCatchup=null;
      player?.mood?.('neutral',0);
    }
    if (reset || data.turn!==turn) {
      lastActivityAt=Date.now();
      clearHold();
      turn=data.turn;
      epoch++;
      seq=0;
      const live=!reset && data.turn>0 && !paused && !document.hidden &&
        !['daily','success','failure','stop'].includes(data.mode);
      send('select',live?{live:true}:{});
      waiting=null;
      closed=armed=heavy=false;
      hiddenTurn=null;
      pendingCatchup=null;
    }
    const nextPressure=data.pressure==='warn' || data.pressure==='critical'?data.pressure:'normal';
    if (nextPressure!==pressureTier) { pressureTier=nextPressure; player?.pressure?.(pressureTier); }
    const nextAgents=data.agents===1 || data.agents===2?data.agents:0;
    if (nextAgents!==agentsTier) { agentsTier=nextAgents; player?.agents?.(agentsTier); }
    mode=data.mode;
    finish=mode==='success' && [1,3,4].includes(data.finish)?data.finish:0;
    heavy=data.heavy===true && (mode==='success' || mode==='failure');
    if (mode==='daily') { clearHold(); return; }
    if (!closed && !['success','failure','stop'].includes(mode)) {
      armed=true;
      lastActivityAt=Date.now();
      const burstKind=['edit','run','notes','check'].includes(data.burst) ? data.burst : data.burst===true ? 'type' : null;
      if (!reset && burstKind && (mode==='read' || mode==='think') &&
          !waiting && !paused && !document.hidden && hasTimers) {
        holdMode=burstKind;
        holdUntil=Math.max(holdUntil,Date.now()+holdLength(burstKind));
      }
    }
    sync(low);
    if (!reset && data.compact===true && !closed && !waiting && !paused && !document.hidden && !low &&
        !['daily','success','failure','stop'].includes(mode)) {
      player?.compact?.();
    }
  }
  function park() {
    if (dead || parked) return;
    parked=true;
    clearHold();
    resetPlay();
    unbindListeners();
    anchorBox=null;
    turn=undefined; last=undefined; waiting=null; mode=undefined;
    closed=false; armed=false; heavy=false;
    winStreak=0; failStreak=0; hiddenTurn=null; pendingCatchup=null;
    lastPatSuccessAt=0; pressureTier='normal'; agentsTier=0;
    paused=true;
    player?.pause?.(true);
    player?.reset?.();
    layer.remove();
  }
  function rebind(next) {
    if (dead) return false;
    unbindListeners();
    clearHold();
    resetPlay();
    curSurface=next.surface;
    curEditor=next.editor;
    curScope=next.scope;
    if (next.visible) curVisible=next.visible;
    if (next.unavailable) curUnavailable=next.unavailable;
    footer=resolveFooter();
    turn=undefined; last=undefined; waiting=null; mode=undefined;
    closed=false; armed=false; heavy=false;
    winStreak=0; failStreak=0; hiddenTurn=null; pendingCatchup=null;
    lastPatSuccessAt=0; pressureTier='normal'; agentsTier=0;
    lastActivityAt=Date.now();
    epoch++; seq=0;
    parked=false;
    if (!layer.isConnected) document.body.append(layer);
    if (next.size!==undefined) {
      const resolved=Object.hasOwn(SIZE_CAPS,next.size)?next.size:'standard';
      if (resolved!==sizeTier) { sizeTier=resolved; player?.size?.(sizeTier); }
    }
    if (next.reduced!==undefined && low!==next.reduced) {
      low=next.reduced;
      player?.reduce?.(low);
    }
    paused=false;
    place();
    if (dead) return false;
    bindListeners();
    player?.pause?.(paused);
    return true;
  }
  function destroy() {
    if (dead) return;
    dead=true;
    parked=false;
    clearHold();
    clearPointer();
    unbindListeners();
    layer.remove();
    player?.destroy();
  }
  try {
    place();
    player=kit.mount(anchor,{reduced:low,dark:isDark,night:isNight,size:sizeTier,onUnavailable:()=>curUnavailable()});
    pushCircadian();
    bindListeners();
    if (paused) player.pause();
    player.ready.then(ok=>{if (!dead && !ok) curUnavailable();});
    return {
      sync,report,park,rebind,destroy,
      freeze(){
        if (document.hidden && armed && !closed && !waiting && turn)
          hiddenTurn={turn,at:Date.now()};
        else if (!document.hidden && hiddenTurn && Date.now()-hiddenTurn.at>CATCHUP_WINDOW_MS)
          hiddenTurn=null;
        clearHold();clearPointer();armed=false;
      },
      neededPlate:()=>!dead&&!parked&&!paused&&!waiting?player.neededPlate?.():null,
      status:()=>player.status()
    };
  } catch (error) {
    destroy();
    throw error;
  }
}
