// The sidebar uses a lighter 16px cut of the two links so Codex can size it
// like its other leading icons. Keep the full docs/brand mark in the panel.
function graftMark(parent,mono=false) {
  const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox',mono?'0 0 16 16':'0 0 96 96');
  svg.setAttribute('aria-hidden','true');
  const size=mono?'16':'26';
  svg.setAttribute('width',size);svg.setAttribute('height',size);
  for(const i of [0,1]) {
    const path=document.createElementNS(ns,'path');
    path.setAttribute('d',mono?
      'M3.25 2.25H8L10.25 4.5V7.25H9V5L7.5 3.5H3.75L2.25 5V11L3.75 12.5H4.5V13.75H3.25L1 11.5V4.5Z':
      'M18 12H50L64 26V44H50V32L44 26H24L18 32V64L24 70H26V84H18L4 70V26Z');
    path.setAttribute('fill',mono?'currentColor':i?'var(--dg-ice,#6E7DFF)':'var(--dg-main,#5146B8)');
    if(i)path.setAttribute('transform',mono?'rotate(180 8 8)':'rotate(180 48 48)');
    svg.append(path);
  }
  parent.append(svg);
}

// Consent lives outside normal preferences. Inspectable DOM values never become
// grants by themselves. Only trusted edits affect the draft; save needs a click.
function createPrivacyUI(body,filter) {
  const box=element(body,'section','dg-privacy');
  const tab=categories.querySelector('[data-module=privacy]');
  const reminder=element(panel,'div','dg-draft');
  reminder.id='dg-unsaved';
  panel.prepend(reminder);
  reminder.setAttribute('role','status');
  box.hidden=reminder.hidden=true;
  const dict={
    info:['新装默认开启统计，读取当前会话的本机日志，可能含正文。可在「功能」关闭统计。导入或重置偏好不影响隐私设置。','New installs enable statistics by default. They read the current session log, which may contain message text. Turn off in Features. Importing or resetting preferences keeps privacy settings.'],
    paused:['统计已暂停','Statistics paused'],
    missing:['找不到隐私设置文件。请检查 .runtime/privacy.json，或保存以下设置以恢复统计。','The privacy settings file is missing. Check .runtime/privacy.json or save these settings to resume statistics.'],
    port:['仅在可信设备使用增强模式。开放的调试端口可让本机程序读取或控制页面。暂停统计不保证关闭端口，请完全退出客户端和托盘。','Use enhanced mode only on trusted devices. It opens a local debugging port. Other local programs may read or control the page. Pausing statistics may leave the port open. Quit the app and tray process completely.'],
    content:['分析上下文构成','Analyze context composition'],
    contentInfo:['在内存中分析文本，动态估速统计可见回复的文字增量。','Analyzes text in memory. Dynamic speed counts growth in visible replies.'],
    history:['允许跨会话读取','Allow cross-session access'],
    historyInfo:['本机概览、子智能体、侧栏和额度历史可扫描当前及归档日志，可能混合多个账号。','Overview, subagents, sidebar and quota history may scan active and archived logs across multiple accounts.'],
    retention:['概览缓存','Overview cache'],
    retentionInfo:['新装默认在本机保留 7 天。','New installs keep snapshots locally for 7 days by default.'],
    cache:['清除缓存会保留原会话。','Clearing the cache keeps original sessions.'],
    details:['缓存清理说明','Cache cleanup details'],
    time:['从快照首次保存起算。过期后在运行中或下次启动时清理。重新查看概览可从源日志重建。','Retention starts at first save. Expired snapshots are removed while running or on next start. Reopening Overview can rebuild them from logs.'],
    memory:['仅内存','Memory only'],
    remove:['保存为仅内存会清除磁盘上的概览缓存，保留原会话。','Saving memory-only mode clears the disk cache and keeps original sessions.'],
    price:['允许联网更新单价与汇率','Allow online prices and exchange rates'],
    priceInfo:['概览按需访问 OpenAI 和欧洲央行，不发送会话。关闭后仍可用本地价格。','Overview queries OpenAI and the ECB as needed without sending chat data. Local prices remain available when off.'],
    priceOff:['还需在「显示」中开启联网更新。','Also turn on price updates under Display.'],
    separate:['保存后应用语言。手动刷新额度和软件更新单独联网。','Save to apply the language. Manual quota refresh and software updates use separate network access.'],
    apply:['保存选择','Save choices'],
    dirty:['隐私选择尚未保存，关闭将放弃。','Unsaved privacy changes. Closing the panel discards them.'],
    discard:['还原更改','Discard changes'],
    clear:['清除概览缓存','Clear overview cache'],
    saving:['正在处理…','Working…'],
    saved:['选择已保存。','Choices saved.'],
    cleared:['已清除概览缓存。重新查看时可重建。','Cache cleared. Reopening the overview can rebuild it.'],
    failed:['操作未完成，原选择保留。请检查本地文件权限。','Could not complete this action. Existing choices were kept. Check local file permissions.'],
    'cleanup-failed':['选择已保存，但旧缓存清理未完成，请检查权限后重试。','Choices saved, but cache cleanup failed. Check permissions and try clearing it again.'],
    blocked:['无法安全读取或保存隐私设置。请检查 .runtime/privacy.json 和文件权限，然后重启。','Could not safely read or save privacy settings. Check .runtime/privacy.json and its permissions, then restart.'],
    language:['界面语言','Interface language']
  };
  let lang=policy.language, serial=options.resume?.ticket??0, pending=null, feedback='';
  const t=key=>dict[key][lang==='en'?1:0];
  const texts=[];
  function label(parent,tag,cls,key) {
    const node=element(parent,tag,cls);
    texts.push([node,key]);
    return node;
  }
  const header=element(box,'div','dg-p-head');
  const languageLabel=label(header,'label',null,'language');
  const language=element(header,'select','dg-language');
  languageLabel.htmlFor=language.id='dg-language';
  languageLabel.addEventListener('click',e=>{if(!e.isTrusted)e.preventDefault();},true);
  for(const [id,text] of [['zh-CN','简体中文'],['en','English']])element(language,'option',null,text).value=id;
  const intro=element(box,'p','dg-intro');
  const port=label(box,'p','dg-port','port');
  const entries=new Map();
  const draft={};
  // Preserve the chosen duration in this draft. Only the submitted policy
  // uses memory-only storage while cross-session access is off.
  const selected=name=>name==='retention'&&!draft.history?'memory':draft[name];
  const visible=()=>alive && !panel.hidden && editing && !settings.hidden && category==='privacy' &&
    !box.hidden && !document.hidden && box.checkVisibility();
  const trusted=(e,node)=>e.isTrusted && !pending && !node.disabled && visible() && node.checkVisibility();
  for(const [name,key] of [['content','content'],['history','history'],['retention','retention'],['pricing','price']]) {
    const row=element(box,'label','dg-p-line');
    const labels=element(row,'span');
    label(labels,'strong',null,key);
    const desc=element(labels,'span','dg-p-explain');
    const select=name==='retention';
    const input=element(row,select?'select':'input','dg-p-'+name);
    if(select) {
      for(const v of ['memory','1','7','30']) element(input,'option').value=v;
    } else { input.type='checkbox'; input.setAttribute('role','switch'); }
    // A synthetic click can cause the browser to synthesize a trusted change.
    // Cancel its default action before a label forwards it to the control.
    row.addEventListener('click',e=>{if(!e.isTrusted)e.preventDefault();},true);
    desc.id='dg-privacy-help-'+name;
    input.setAttribute('aria-describedby',desc.id);
    input.onchange=e=>{
      if(trusted(e,input)){
        draft[name]=select?input.value:input.checked;
        feedback='';
      }
      paint();
    };
    entries.set(name,{key,input,desc});
  }
  const separate=label(box,'p','dg-addon','separate');
  // Keep the cache action and its consequences visible even when search filters the retention field.
  const cache=element(box,'div','dg-addon dg-cache-line');
  entries.get('retention').input.parentElement.after(cache);
  const consequence=label(cache,'span',null,'cache');
  consequence.id='dg-clear-effect';
  const help=infoDisclosure(cache,cache,t('details'),t('time'),{buttonClass:'dg-cache-info',noteClass:'dg-cache-note',title:''});
  const footer=element(box,'div','dg-p-actions dg-draft-bar');
  const save=element(footer,'button','dg-p-apply');
  const discard=element(footer,'button','dg-p-discard');
  const clear=element(cache,'button','dg-p-clear');
  clear.setAttribute('aria-describedby',consequence.id);
  const note=element(box,'div','dg-p-result');
  note.setAttribute('role','status');
  const copyPolicy=()=>{
    lang=policy.language;
    for(const name of entries.keys()) draft[name]=policy[name];
  };
  // Index both languages before opening the page, independently of the draft.
  const topics=new Map([[header,[...dict.language,language.textContent]],[intro,dict.info],[port,[...dict.port,'CDP']],
    [separate,dict.separate],[clear,[...dict.clear,...dict.cache,...dict.details]],[save,dict.apply]]);
  for(const [name,{key,input}] of entries) {
    const terms=name==='retention'?[...dict.memory,...dict.time,...dict.remove]:[];
    topics.set(input.parentElement,[...dict[key],...dict[key+'Info'],...terms]);
  }
  function markDraft(changed) {
    reminder.hidden=!changed;
    footer.toggleAttribute('data-dirty',changed);
    tab.classList.toggle('dg-unsaved',changed);
    if(changed) tab.setAttribute('aria-describedby',reminder.id);
    else tab.removeAttribute('aria-describedby');
  }
  function paint() {
    box.lang=lang;
    language.value=lang;language.disabled=!!pending || !!policy.blocked;
    language.setAttribute('aria-label',t('language'));
    intro.textContent=(policy.reviewed?'':t('paused')+' · '+t(policy.blocked?'blocked':'missing')+' ')+t('info');
    help.button.setAttribute('aria-label',t('details'));
    help.setText(t('time'));
    for(const [el,key] of texts)el.textContent=t(key);
    for(const [name,{key,input,desc}] of entries) {
      input.parentElement.toggleAttribute('data-unsaved',selected(name)!==policy[name]);
      input.disabled=!!pending || !!policy.blocked || name==='retention'&&!draft.history;
      input.setAttribute('aria-label',t(key));
      if(name==='retention') {
        for(const opt of input.options) opt.textContent=opt.value==='memory'?t('memory'):
          opt.value+(lang==='en'?(opt.value==='1'?' day':' days'):' 天');
        input.value=selected(name);
        desc.textContent=t(selected(name)==='memory'?'remove':'retentionInfo');
      } else {
        input.checked=draft[name];
        desc.textContent=t(key+'Info')+(name==='pricing' && draft.pricing && !prefs.priceUpdates?' '+t('priceOff'):'');
      }
    }
    const changed=lang!==policy.language || [...entries.keys()].some(name=>selected(name)!==policy[name]);
    reminder.lang=lang;
    reminder.textContent=t('dirty');
    markDraft(changed && pending?.action!=='save');
    save.disabled=!!pending || !!policy.blocked || (!changed && policy.reviewed);
    discard.textContent=t('discard');
    discard.hidden=!changed;
    discard.disabled=!!pending;
    clear.disabled=!!pending;
    save.textContent=t('apply');
    clear.textContent=t('clear');
    note.textContent=pending?t('saving'):feedback?t(feedback):'';
    note.hidden=!note.textContent;
    note.classList.toggle('dg-error',feedback.includes('failed'));
    if (!box.hidden) filter();
  }
  language.onchange=e=>{
    if(trusted(e,language)) { lang=language.value==='en'?'en':'zh-CN'; feedback=''; }
    paint();
  };
  function send(e,action) {
    if(!trusted(e,e.currentTarget)) return;
    pending={action,ticket:++serial};
    if(action==='save') pending.value={language:lang,...draft,retention:selected('retention')};
    // The reader's saved revision is invalidated on a privacy change or cache clear.
    design?.limits?.invalidate();
    paint();
  }
  discard.onclick=e=>{
    if(!trusted(e,discard)) return;
    copyPolicy();
    feedback='';
    paint();
    language.focus({preventScroll:true});
  };
  save.onclick=e=>send(e,'save');
  clear.onclick=e=>send(e,'clear');
  function deliver(next,gen,ticket,result) {
    if(!alive || !pending || gen!==generation || pending.ticket!==ticket)return false;
    const clearing=pending.action==='clear';
    pending=null;
    feedback=result;
    if(result==='failed') { if(!clearing) copyPolicy(); }
    else {
      policy=next;
      if(!clearing) copyPolicy();
      // Reject publications from the old policy and discard old render data.
      epoch++; value=null; contextTicket++; speedChildrenOpen=false;
      design?.requests?.reset();
      design?.requests?.bind();
      clearSide(); clearNotice(); desk?.close(); localUI?.reset?.();
      center?.forget?.();
      syncControls(); draw(); scheduleLayout();
    }
    paint();
    if(policy.language!==uiLocale && (result==='saved'||result==='cleanup-failed'))
      return !visible()?'hidden':center?.fromRail()?'rail':'settings';
    return true;
  }
  function resume({where,result}) {
    if(where==='hidden'||!center)return;
    center.open('settings',where==='rail');
    category='privacy';
    feedback=result;
    syncControls();
    language.focus({preventScroll:true});
    scheduleLayout();
  }
  // Keep the reminder visible across Hub pages, but never move consent buttons
  // outside the active privacy section and its trusted-event checks.
  function placeReminder() {
    if (!box.hidden) {
      if (reminder.parentElement!==footer) footer.prepend(reminder);
    } else if (reminder.parentElement!==panel) panel.insertBefore(reminder,content);
  }
  function section() {
    box.hidden=category!=='privacy';
    placeReminder();
    if(!box.hidden) paint();
  }
  function reset(keepDraft) {
    if(!keepDraft){markDraft(false);if(pending?.action!=='save'){copyPolicy();feedback='';}}
    box.hidden=true;
    placeReminder();
  }
  copyPolicy();
  return {section,reset,deliver,resume,topics,request:()=>pending};
}
