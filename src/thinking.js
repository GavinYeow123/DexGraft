// Keep the user's words out of CSS source. The only CSS value from the bank is attr() text.
function thinkingPool(p,language) {
  const custom=p.thinkingCustom.trim().split('\n').map(s=>s.trim()).filter(Boolean);
  const builtIn=custom.length && p.thinkingMode==='replace'?[]:thinkingWords[language];
  return [...new Set([...builtIn,...custom])];
}

// Draw without replacement. At the boundary shuffle the next bag without
// bringing back the last few choices from the previous one.
function thinkingDeck(pool) {
  let bag=[],recent=[];
  return ()=>{
    if (!bag.length) bag=pool.slice();
    const available=bag.filter(word=>!recent.includes(word));
    const candidates=available.length?available:bag;
    const word=candidates[Math.floor(Math.random()*candidates.length)];
    bag.splice(bag.indexOf(word),1);
    recent.push(word);
    if (recent.length>Math.min(12,pool.length-1)) recent.shift();
    return word;
  };
}

function thinkingFeedback(text) {
  const count=text?(text.endsWith('\n')?text.slice(0,-1):text).split('\n').length:0;
  const summary=tr`已输入 ${count} / 32 行 · ${text.length} / 600 字符`;
  const issue={};
  if (validThinkingCustom(text,issue)) return {summary,error:''};
  const {reason,line}=issue;
  const error=reason==='size'?tr('超过 600 字符'):
    reason==='count'?tr('超过 32 行'):
    reason==='control'?tr`第 ${line} 行包含不允许的控制字符`:
    reason==='empty'?tr`第 ${line} 行不能为空`:tr`第 ${line} 行超过 48 字符`;
  return {summary,error};
}

function thinkingOptions() {
  option('playfulThinking',tr('替换「正在思考」'));
  option('thinkingLanguage',tr('词库语言'),{auto:tr('跟随客户端'),zh:tr('简体中文'),en:tr('英文')});
  option('thinkingInterval',tr('换词间隔'),Object.fromEntries(options.choices.thinkingInterval.map(s=>[s,s+tr(' 秒')])));
  option('thinkingMode',tr('使用方式'),{append:tr('追加到内置词库'),replace:tr('仅使用自定义词')});
  const row=element(settings,'div','option dg-word-list');
  const label=element(row,'label',null,tr('自定义词库'));
  const field=element(row,'textarea');
  label.htmlFor=field.id='dg-thinking-words';
  field.name='thinkingCustom';field.rows=4;field.spellcheck=false;
  for (const type of ['paste','copy','cut','beforeinput','input','keydown','keyup','keypress'])
    field.addEventListener(type,e=>e.stopPropagation());
  controls.set(field.name,field);
  field.placeholder=tr('每行一句，留空使用内置词库');
  const help=element(row,'small','pt-control-help',tr('每行最多 48 字符'));
  help.id='pt-thinking-help';
  const modes=element(row,'div','dg-bank-summary');
  modes.setAttribute('aria-live','polite');
  const feedback=element(row,'div','dg-word-feedback');
  const counter=element(feedback,'span','dg-word-counter');
  counter.id='dg-word-count';
  counter.setAttribute('role','status');
  const restore=element(feedback,'button','dg-word-restore',tr('还原已保存'));
  field.setAttribute('aria-describedby',help.id+' '+counter.id);
  let draft=false;
  function update() {
    const {summary,error}=thinkingFeedback(field.value);
    if (error) field.setAttribute('aria-invalid','true');
    else field.removeAttribute('aria-invalid');
    counter.textContent=error?summary+' · '+error:summary;
    restore.hidden=!draft || !error;
    modes.textContent=error?tr('修正后，离开编辑框时保存。'):!field.value.trim()?tr('离开编辑框时保存。留空恢复内置词库。'):
      tr`追加后 ${count('append')} 条 · 仅自定义 ${count('replace')} 条。离开编辑框时保存。`;
    function count(thinkingMode){
      return thinkingPool({thinkingMode,thinkingCustom:field.value},thinkingLocale()).length;
    }
    return !error;
  }
  function sync(discard=false) {
    if (discard) draft=false;
    if (!draft && field.value!==prefs.thinkingCustom) field.value=prefs.thinkingCustom;
    update();
  }
  const trusted=e=>e.isTrusted && !options.blocked && !document.hidden && !field.disabled &&
    category==='thinking' && e.currentTarget.checkVisibility();
  field.oninput=e=>{
    if (!trusted(e)) return;
    draft=field.value!==prefs.thinkingCustom;
    update();
  };
  field.onchange=e=>{
    if (!trusted(e) || !draft || !update()) return;
    const value=field.value.split('\n').map(s=>s.trim()).filter(Boolean).join('\n');
    draft=false;
    if (value===prefs.thinkingCustom) sync();
    else { prefs.thinkingCustom=value;changed(); }
  };
  restore.onclick=e=>{
    if (!trusted(e)) return;
    sync(true);
    field.focus();
  };
  return sync;
}

function thinkingLocale(){
  if(prefs.thinkingLanguage!=='auto')return prefs.thinkingLanguage;
  return /^zh/i.test(document.documentElement.lang||uiLocale)?'zh':'en';
}
function thinkingPreview(parent) {
  const preview=element(parent,'div','dg-thinking-preview');
  element(preview,'span',null,tr('效果预览'));
  const text=element(preview,'strong');
  const next=element(preview,'button',null,tr('换一句'));
  const details=element(parent,'details','pt-advanced');
  element(details,'summary',null,tr('自定义词库'));
  let drawNext,timeout;
  function stop() {
    clearTimeout(timeout);
    drawNext=null;
    text.textContent='';
    preview.hidden=details.hidden=true;
  }
  function show() {
    clearTimeout(timeout);
    if (!drawNext) return;
    text.textContent=drawNext();
    timeout=setTimeout(()=>{if (preview.checkVisibility() && !document.hidden) show();},Number(prefs.thinkingInterval)*1000);
  }
  next.onclick=e=>{if (e.isTrusted)show();};
  function section() {
    stop();
    if (category!=='thinking' || !prefs.playfulThinking)return;
    const pool=thinkingPool(prefs,thinkingLocale());
    drawNext=thinkingDeck(pool);
    next.disabled=pool.length<2;
    preview.hidden=details.hidden=false;
    show();
  }
  return {section,stop,details};
}

function createThinking() {
  const status='span[role="status"][data-shimmer-visibility-root]';
  const opening='span[role="status"][data-response-starting].select-none';
  const rows='[data-live-response-surface] '+status+','+
    '[data-turn-section] [data-turn-disclosure-button] '+status+','+opening;
  const blocked='[data-codex-approval-surface],[data-user-input-auto-resolution],[data-request-input-dismiss]';
  const modal='dialog[open],[role=dialog][aria-modal=true],[role=alertdialog]';
  const skip=blocked+',[role=alert],[role=alertdialog],[data-message-id],[contenteditable],aside,nav,dialog,[role=dialog],pre,code,'+
    '[data-turn-finishing=true],[data-closing=true],[data-activity-outgoing],[aria-hidden=true],[hidden],[inert]';
  const attr='data-dg-thinking';
  const decks=new Map();
  let local,scope,foot,observer,config,language,marked=[],style,due,word,until=0;
  const direct=(e,selector)=>{
    const nodes=e?.querySelectorAll(':scope > '+selector);
    return nodes?.length===1?nodes[0]:null;
  };
  const shown=e=>!!e?.isConnected && !e.closest(skip) && e.checkVisibility({visibilityProperty:true});
  function find() {
    if (document.hidden || !shown(foot) || !shown(scope) ||
        !foot.contains(editorNode) || id!==local || !scope.contains(foot) ||
        ![...foot.querySelectorAll('button:is([aria-label="停止"],[aria-label="Stop"]):not(:disabled)')].some(shown) ||
        scope.querySelector(blocked) || [...document.querySelectorAll(modal)].some(visible)) return;
    let found,seen=false;
    for (const row of scope.querySelectorAll(rows)) {
      if (!shown(row) || !row.offsetWidth || !row.offsetHeight) continue;
      const start=row.matches(opening);
      if (!start && !row.closest('[data-turn-key]')) continue;
      if (seen) return;
      seen=true;
      const box=start?row:direct(row,'span[data-activity-text-slot]');
      const viewport=direct(box,'span:not([inert],[aria-hidden=true],[data-activity-outgoing])');
      let label=direct(viewport,start?'span.truncate':'span');
      // Codex 26.1215 wraps the label and optional chevron in a caption.
      // Tool lines share the title wrapper but lack the thinking row marker.
      if (!start && viewport?.hasAttribute('data-activity-title') && label?.firstChild?.nodeType===1) {
        const [text,chevron]=label.childNodes;
        if (!row.matches('.select-none') || viewport.childNodes.length!==1 ||
            label.childNodes.length>2 || !text.matches('span') ||
            chevron && !chevron.matches?.('span[aria-hidden=true]')) continue;
        label=text;
      }
      if (!shown(label) || label.firstChild?.nodeType!==3) continue;
      const text=label.firstChild.data;
      if (text!=='正在思考' && text!=='Thinking') continue;
      const nodes=[label];
      // Native builds can suppress the sweep. Never invent a replacement animation.
      if (label.childNodes.length!==1) {
        const mask=direct(label,'span[aria-hidden=true]'), shine=direct(mask,'span');
        if (label.childNodes.length!==2 || mask?.childNodes.length!==1 ||
            shine?.childNodes.length!==1 || shine.firstChild.nodeType!==3 || shine.firstChild.data!==text) continue;
        nodes.push(shine);
      }
      found={nodes,lang:prefs.thinkingLanguage==='auto'?(text==='Thinking'?'en':'zh'):prefs.thinkingLanguage};
    }
    return found;
  }

  function restore(keepWord=false) {
    clearTimeout(due);due=undefined;
    if (!keepWord) word=null;
    for (const node of marked) node.removeAttribute(attr);
    marked=[];
    if (style) document.adoptedStyleSheets=document.adoptedStyleSheets.filter(s=>s!==style);
    style=null;
  }
  function disconnect() {
    observer?.disconnect();observer=null;
    document.removeEventListener('visibilitychange',refresh);
    window.removeEventListener('resize',resizeThinking);
    restore();scope=foot=local=null;
  }
  function paint() {
    const deck=decks.get(local)[language];
    if (!word || performance.now()>=until) {
      word=deck.next();
      until=performance.now()+Number(prefs.thinkingInterval)*1000;
    }
    for (const node of marked) node.setAttribute(attr,word);
    if (deck.size>1) due=setTimeout(()=>refresh(true),Math.max(1,Math.ceil(until-performance.now())));
  }
  function attach({nodes,lang}) {
    const label=nodes[0],height=label.getBoundingClientRect().height;
    if (height<=0 || nodes.some(n=>n.hasAttribute(attr)||getComputedStyle(n,'::before').content!=='none'))return;
    // Inherit the native font, weight, colour, mask and animation. Only the
    // measured font size and line height are restored on the generated glyphs.
    const {fontSize,lineHeight}=getComputedStyle(label);
    if (!parseFloat(fontSize)) return;
    if (!decks.has(local) && decks.size>=24) decks.delete(decks.keys().next().value);
    const byLanguage=decks.get(local)||{};
    decks.delete(local);decks.set(local,byLanguage);
    if (!byLanguage[lang]) {
      const pool=thinkingPool(prefs,lang);
      byLanguage[lang]={next:thinkingDeck(pool),size:pool.length};
    }
    const selector=':is('+status+','+opening+') span['+attr+']';
    style=new CSSStyleSheet();
    style.replaceSync(selector+'{font-size:0!important;line-height:0!important}'+selector+
      '::before{content:attr('+attr+') / "";font-size:'+fontSize+';line-height:'+lineHeight+';pointer-events:none}');
    document.adoptedStyleSheets=[...document.adoptedStyleSheets,style];
    marked=nodes;language=lang;
    paint();
    if (Math.abs(label.getBoundingClientRect().height-height)>.5 ||
        nodes.some(n=>getComputedStyle(n,'::before').fontSize!==fontSize))restore();
  }
  function refresh(rotate) {
    try {
      const match=scope&&find();
      if (!match) {if (marked.length) restore();return;}
      if (language===match.lang && marked.length===match.nodes.length && marked.every((n,i)=>n===match.nodes[i])) {
        if (rotate===true) paint();
        return;
      }
      restore(language===match.lang);
      attach(match);
    } catch {disconnect();}
  }
  function resizeThinking() {if (scope) refresh();}
  function relevant(m) {
    const e=m.target.nodeType===3?m.target.parentElement:m.target;
    if (!e) return false;
    if (m.attributeName==='aria-modal' || m.attributeName==='open' || m.attributeName==='role')return true;
    if (marked.length && marked.some(n=>!scope.contains(n)))return true;
    if (m.attributeName==='class'||m.attributeName==='style') {
      return e===foot || e===scope || e.matches('[data-response-starting],'+status+',button[aria-label]') ||
        marked.some(n=>e.contains(n));
    }
    if (e.closest(status+','+opening))return true;
    if (m.type==='characterData')return false;
    if (m.type==='attributes')return m.attributeName.startsWith('data-') || foot.contains(e) ||
      e.contains(marked[0]||foot) || e.matches(blocked)||e.querySelector(rows)!==null;
    const important=rows+','+status+','+blocked+',button[aria-label]';
    return [...m.addedNodes,...m.removedNodes].some(n=>n.nodeType===1 &&
      (n.matches(important)||n.querySelector(important)));
  }
  function sync() {
    try {
      const nextFoot=id?editorNode?.closest('[data-thread-scroll-footer]'):null;
      const next=nextFoot?.closest('[data-request-input-activity-root]')||nextFoot?.closest('[data-app-action-timeline-scroll]');
      if (!next) {if (scope)disconnect();return;}
      const settings=[prefs.thinkingLanguage,prefs.thinkingMode,prefs.thinkingCustom,prefs.thinkingInterval];
      const changed=!config || settings.some((s,i)=>s!==config[i]);
      if (!changed && scope===next && foot===nextFoot && local===id)return;
      disconnect();
      if (config && (config[1]!==settings[1] || config[2]!==settings[2])) decks.clear();
      config=settings;local=id;scope=next;foot=nextFoot;
      observer=new MutationObserver(batch=>{
        if (batch.some(relevant)) refresh();
      });
      observer.observe(document.documentElement,{subtree:true,attributes:true,attributeFilter:['open','aria-modal','role']});
      observer.observe(scope,{subtree:true,characterData:true,childList:true,attributes:true,
        attributeFilter:['role','inert','aria-hidden','hidden','disabled','aria-label','data-turn-finishing','class','style',
          'data-turn-key','data-turn-section','data-turn-disclosure-button','data-message-id','data-activity-outgoing','data-request-input-dismiss',
          'data-closing','data-codex-approval-surface','data-user-input-auto-resolution',
          'data-activity-text-slot','data-activity-title','data-response-starting','data-shimmer-visibility-root','data-live-response-surface']});
      document.addEventListener('visibilitychange',refresh);
      window.addEventListener('resize',resizeThinking);
      refresh();
    } catch {disconnect();}
  }
  // React can portal an approval dialog outside the current timeline. Reuse
  // the host's existing observer for these rare changes only.
  function dialogs(records) {
    if (!scope) return;
    if (records.some(m=>m.type==='attributes'?m.target.matches(modal):
      !scope.contains(m.target) && [...m.addedNodes,...m.removedNodes].some(n=>
        n.nodeType===1&&(n.matches(modal)||n.querySelector(modal)))))refresh();
  }
  return {sync,dialogs,dispose(){disconnect();decks.clear();}};
}
