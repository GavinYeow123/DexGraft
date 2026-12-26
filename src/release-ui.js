// Only a trusted gesture on this settings panel can emit one of the fixed intents.
// No links, executable HTML, paths or configuration contents are sent to the host.
function createReleaseUI(body,showDiagnostics) {
  const box=element(body,'div','pt-releases');
  box.hidden=true;
  const overview=element(box,'div','pt-release-overview');
  const header=element(overview,'div','pt-release-head');
  const identity=element(header,'div','pt-release-title');
  element(identity,'strong',null,'DexGraft'+(options.productVersion?' v'+options.productVersion:''));
  const status=element(identity,'span','pt-release-status');
  status.setAttribute('role','status');
  let timer,expired=false,rendered,failed,attemptedVersion;
  const actions=new Map();
  const controls=new Map();
  const policy=[
    ['autoCheck',tr('自动检查更新'),tr('增强启动、打开本页、切换渠道及后台约每 12 小时检查一次。')],
    ['autoUpdate',tr('自动更新'),tr('自动检查、下载并验证，同一主版本内自动安装。')],
    ['autoDownload',tr('自动下载更新'),tr('自动下载并验证，确认后安装。')]
  ];
  const visible=()=>alive && !panel.hidden && editing && !settings.hidden && category==='updates' &&
    !box.hidden && box.checkVisibility() && !document.hidden;
  let foldAfter=0;
  let serial=0, pending=null, ask=null, loaded=false, basis=-1;
  let info={current:options.productVersion,installed:options.productVersion,
    adapterCurrent:options.version,adapterInstalled:options.version,autoCheck:true,channel:'stable'};
  function button(parent,key,title,act) {
    const b=element(parent,'button','pt-release-'+key,title);
    b.onclick=e=>{
      if (!e.isTrusted || b.disabled || b.hidden || !visible() || !b.checkVisibility()) return;
      act();
    };
    actions.set(key,b);
    return b;
  }
  const check=button(header,'check',tr('检查更新'),()=>send('check'));
  function field(parent,key,title) {
    const cell=element(parent,'div');
    element(cell,'span',null,title);
    return element(cell,'strong','pt-release-'+key);
  }
  const versions=element(overview,'div','pt-release-versions');
  const distribution=field(versions,'distribution',tr('本机安装'));
  const latest=field(versions,'latest',tr('最新版本'));
  const kind=field(versions,'kind',tr('更新方式'));
  const queue=element(overview,'div','pt-release-queue');
  const downloaded=field(queue,'downloaded',tr('已下载版本'));
  const queued=field(queue,'queued',tr('待启用版本'));
  const message=element(overview,'div','pt-release-message');
  message.setAttribute('role','status');
  // Never redirect a failed operation to a different version.
  function retryAction() {
    const key=failed?.action;
    if (!failed || key==='check' || key==='refresh') return 'check';
    if (controls.has(key) && !controls.get(key).disabled) return key;
    if (failed.version && target(key)===failed.version && actions.has(key) && !actions.get(key).hidden) return key;
    return 'status';
  }
  const retry=button(overview,'retry',tr('重试'),()=>{
    const key=retryAction();
    if (key==='install' || key==='rollback') return requestConfirm(key);
    send(key,controls.has(key)?failed.value:undefined);
  });
  const progress=element(overview,'progress','pt-release-progress');
  progress.setAttribute('aria-label',tr('更新包下载进度'));
  const stamps=element(overview,'div','pt-release-stamp');
  const bar=element(overview,'div','pt-release-tools');
  const download=button(bar,'download',tr('下载更新'),()=>send('download'));
  const install=button(bar,'install',tr('下次启动安装'),()=>requestConfirm('install'));
  const later=button(bar,'later',tr('24 小时后提醒'),()=>send('later'));
  const ignore=button(bar,'ignore',tr('忽略此版本'),()=>send('ignore'));
  const reapply=button(bar,'retryLive',tr('重新应用'),()=>send('retryLive'));
  const unschedule=button(bar,'cancelInstall',tr('取消本次安装'),()=>send('cancelInstall'));
  const rollback=button(bar,'rollback',tr('恢复上一版'),()=>requestConfirm('rollback'));
  const confirmation=element(overview,'div','pt-release-confirmation');
  const prompt=element(confirmation,'p');
  prompt.id='pt-release-prompt';
  const countdown=element(confirmation,'span','pt-release-countdown');
  const confirm=button(confirmation,'yes',tr('确认'),()=>{
    if (!ask || ask.to!==target(ask.action) || !ask.to) {cancel();paint();return;}
    if (ask.expires<=Date.now()) return tick();
    const {action}=ask;
    cancel();
    send(action);
  });
  const decline=button(confirmation,'no',tr('取消'),dismiss);
  for(const b of [confirm,decline])b.setAttribute('aria-describedby',prompt.id);
  const notes=element(box,'details','pt-release-notes');
  const summary=element(notes,'summary',null,tr('更新日志'));
  const publishedDate=element(notes,'p','hint');
  const description=element(notes,'div');
  const technical=element(box,'details','pt-release-technical');
  element(technical,'summary',null,tr('适配器详情'));
  const adapters=element(technical,'div','pt-release-versions');
  const values=new Map();
  for (const [key,title] of [['adapterCurrent',tr('运行中的适配器')],['adapterInstalled',tr('已安装的适配器')],
                              ['adapterLatest',tr('最新适配器')]]) values.set(key,field(adapters,key,title));
  const topics=new Map([[check,[tr('检查更新')]],[unschedule,[unschedule.textContent]],[technical,[technical.textContent]]]);
  const list=element(box,'div','pt-option-list');
  function row(key,name,caption) {
    const label=element(list,'label','option');
    element(label,'span',null,name);
    const select=key==='channel';
    const control=element(label,select?'select':'input','pt-release-'+key);
    if (!select) {
      control.type='checkbox';
      control.setAttribute('role','switch');
    }
    describeOption(control,'release-'+key,caption).hidden=!select;
    if(!select) control.title=caption;
    // Cancel synthetic label activation before the browser emits a trusted change.
    label.addEventListener('click',e=>{if(!e.isTrusted)e.preventDefault();},true);
    control.onchange=e=>{
      if (!e.isTrusted || !visible() || !control.checkVisibility() || control.disabled) return paint();
      if (select && !['stable','beta'].includes(control.value)) return paint();
      send(key,select?control.value:control.checked);
    };
    topics.set(label,[name,caption]);
    controls.set(key,control);
    return control;
  }
  const channel=row('channel',tr('更新渠道'),tr('切换会清除待安装的下载包，不会自动降级。'));
  element(channel,'option',null,tr('稳定版 Stable')).value='stable';
  element(channel,'option',null,tr('测试版 Beta')).value='beta';
  topics.get(channel.parentElement).push(channel.textContent);
  const legacy=element(list,'div','pt-release-legacy');
  for (const entry of policy) legacy.append(row(...entry).parentElement);
  const choices=[
    ['manual',tr('手动'),tr('点击「检查更新」时连接 GitHub。')],
    ['check',tr('仅检查'),policy[0][2]],
    ['download',tr('自动下载'),policy[2][2]],
    ['install',tr('自动更新'),tr('同一主版本内自动安装，立即或下次启动生效。')]
  ];
  const modes=element(list,'section','pt-policy');
  const heading=tr('更新策略');
  element(modes,'strong',null,heading);
  const strip=element(modes,'div','hub-tabs');
  navigateButtons(strip,heading);
  const mask=data=>[data.autoCheck,data.autoDownload,data.autoInstall].map(b=>b?'1':'0').join('');
  const masks=['000','100','110','111'];
  function selectPolicy(value){
    if(!info.policySupported || !loaded || ask || options.blocked || info.error==='UNMANAGED' ||
       info.status==='unconfigured' || hostModal() || api.closing())return;
    send('policy',value);
  }
  const levels=choices.map(([value,title,help],i)=>{
    const b=button(strip,'policy-'+value,title,()=>{
      if(mask(info)!==masks[i])selectPolicy(value);
    });
    b.title=help;
    b.setAttribute('aria-description',help);
    return b;
  });
  const consequence=element(modes,'p','hint pt-policy-detail');
  const history=element(modes,'p','hint');
  const resume=button(modes,'resume',tr('恢复自动下载'),()=>{if(!info.autoCheck && info.autoDownload)selectPolicy('resume');});
  const diagnosticsLink=button(box,'diagnostics',tr('适配器详情'),()=>showDiagnostics());
  topics.set(modes,[heading,...choices.flat(),'policy updates auto check download install']);
  let receiptTimer;
  const receipt=element(box,'div','pt-release-receipt',tr('更新设置已保存'));
  receipt.hidden=true;
  receipt.setAttribute('role','status');
  const source=tr('GitHub 更新包在安装前验证签名和文件。更新设置仅存本机，不随偏好导出。');
  const about=infoDisclosure(identity,overview,tr('更新说明'),source,{title:'',noteClass:'pt-release-foot'});
  header.after(about.note);
  topics.get(check).push(source);
  const target=action=>action==='rollback'?info.previous:action==='install'?info.downloaded:
    action==='cancelInstall'?info.pending:info.latest;
  function cancel() {
    clearTimeout(timer);
    ask=null;
    confirmation.hidden=true;
  }
  function dismiss(e) {
    if(!ask || (e && (!e.isTrusted || !visible()))) return false;
    const source=actions.get(ask.action);
    cancel();
    paint();
    source.focus({preventScroll:true});
    return true;
  }
  function tick() {
    if (!ask) return;
    const ms=ask.expires-Date.now();
    if (ms<=0) {
      expired=true;
      if (confirmation.contains(root.activeElement)) dismiss();
      else {cancel();paint();}
      return;
    }
    countdown.textContent=tr`剩余 ${Math.ceil(ms/1000)} 秒`;
    timer=setTimeout(tick,Math.min(1000,ms));
  }
  const canReload=()=>(info.kind==='adapter'||info.nativePending) && info.downloaded===info.latest &&
    info.downloaded?.split('.')[0]===info.current?.split('.')[0];
  function requestConfirm(action) {
    const to=target(action);
    if (!to || info.busy || pending || info.pending || ask) return;
    expired=false;
    ask={action,to,expires:Date.now()+60_000};
    tick();
    const restore=action==='rollback';
    prompt.textContent=!restore && canReload()?tr`安装 ${to}？更新页将自动收起并应用新版，无需重启 Codex。`:tr`${restore?tr('恢复至'):tr('安装')} ${to}？完全退出客户端和托盘后，下次通过增强入口启动时生效。`;
    if (restore)prompt.textContent+=' '+tr('回退会保留已写入 Codex 的对话设置。');
    if (restore && /^1\.0\.0(?:-|$)/.test(to) && thinkingFields.some(k=>prefs[k]!==options.defaults[k]))
      prompt.textContent+=' '+tr('旧版不支持趣味思考偏好。建议先导出偏好并重置趣味思考，再恢复旧版。');
    if (restore && /^1\.(?:0\.\d+|1\.0)(?:-|$)/.test(to) && prefs.agentLive===false)
      prompt.textContent+=' '+tr('旧版不识别右栏状态设置。请先重新开启「子智能体实时状态」并等候保存完成。');
    if (restore && /^(?:0\.\d+\.\d+|1\.(?:[0-3]\.\d+|4\.[01]))(?:-|$)/.test(to) &&
        options.uxKeys?.some(k=>prefs[k]!==options.defaults[k]))
      prompt.textContent+=' '+tr('旧版维护工具不识别新版偏好文件。建议先恢复 v1.5 新增的外观、快捷键、预算和提醒等偏好的默认值，等待保存完成后再回退。');
    if (restore && (/^(?:0\.\d+\.\d+|1\.[0-6]\.\d+)(?:-|$)/.test(to) &&
        (prefs.keke===false || prefs.kekeReduced===true || (prefs.kekeSize && prefs.kekeSize!=='standard')) ||
        /^1\.7\.0(?:-|$)/.test(to) && prefs.kekeSize && prefs.kekeSize!=='standard'))
      prompt.textContent+=' '+tr('旧版无法读取可可的自定义偏好。请先在「功能」开启可可、关闭可可减少动画并将可可尺寸恢复标准，等候保存后再恢复旧版。');
    confirm.textContent=restore?tr('确认恢复'):tr('确认安装');
    paint();
    // Repeated Enter on the launcher must never authorize an installation.
    decline.focus({preventScroll:true});
    confirmation.scrollIntoView({block:'nearest'});
  }
  function send(action,value) {
    if (info.busy || pending || !visible()) return;
    cancel();
    receipt.hidden=true;
    expired=false;
    attemptedVersion=target(action);
    pending={action,value,ticket:++serial,basis};
    paint();
  }
  function failure(code) {
    if (code==='UPDATE_NATIVE_REQUIRED') return tr('此版本需要新的安装器，原安装保持不变。');
    if (/STATE_CHANGED|UPDATE_CHANGED|RESTART_REQUIRED/.test(code)) return tr('版本状态已变化，请重新打开本页核对。');
    if (/SIGNATURE|DIGEST|HASH|SHA256|VERIFY|KEY|MANIFEST|INTEGRITY/.test(code)) return tr('更新包未通过验证，已停止安装。');
    if (/HTTP_403/.test(code)) return tr('GitHub 拒绝了访问，请稍后重试或检查网络代理。');
    if (/RATE_LIMIT|HTTP_429/.test(code)) return tr('请求过于频繁，请稍后重试。');
    if (/NETWORK|HTTP|TIMEOUT|CONNECT|TLS|DNS|PROXY/.test(code)) return tr('连接失败，请检查网络和系统代理后重试。');
    if (/LOCK|BUSY/.test(code)) return tr('另一项维护操作正在进行，请稍后重试。');
    if (/NOT_MANAGED|UNMANAGED/.test(code)) return tr('当前从源码启动，请使用安装版或便携版更新。');
    return tr('无法完成操作。请重试，或在维护工具中检查。');
  }
  function renderNotes(raw) {
    if (raw===rendered) return;
    rendered=raw;
    description.replaceChildren();
    let list;
    for (const row of raw.split(/\r?\n/)) {
      const line=row.trim();
      if (!line) {list=null;continue;}
      const heading=/^(#{1,3})\s+/.exec(line);
      const bullet=/^[-*•]\s+/.exec(line);
      const text=line.slice((heading||bullet)?.[0].length||0).replace(/\*\*([^*]+)\*\*/g,'$1').replace(/`([^`]+)`/g,'$1');
      if (bullet) element(list??=element(description,'ul'),'li',null,text);
      else {
        list=null;
        element(description,heading?(heading[1].length===3?'h4':'h3'):'p',null,text);
      }
    }
  }
  function paint() {
    const busy=info.busy || (pending?.action==='refresh'?'auto':pending?.action);
    const error=info.status==='error' || !!info.error;
    const configured=info.status!=='unconfigured' && info.error!=='UNMANAGED';
    const canDownload=info.available && info.latest && !info.pending && configured && !info.manualOnly;
    const ready=info.downloaded && (!info.available || info.downloaded===info.latest);
    const waiting=info.pending || (info.current!==info.installed && info.installed);
    const stillDownloading=busy==='download' || (['auto','check'].includes(busy) && info.total>0);
    let label=tr('尚未检查'), explanation='';
    if (!loaded || busy==='status') label=tr('读取中…');
    else if (busy) {
      label=stillDownloading?tr('正在下载并验证…'):['auto','check'].includes(busy)?tr('正在检查…'):tr('正在保存…');
    } else if (info.error==='UNMANAGED') {
      label=tr('源码运行');
      explanation=tr('请使用安装版或便携版管理更新。');
    } else if (error) {
      label=tr('操作未完成');
      explanation=failure(info.error||'')+(info.error?' ('+info.error+')':'');
    } else if (waiting && info.livePending) {
      label=tr('等待应用');
      explanation=tr`即将自动收起更新页并应用 ${waiting}。如有未保存的设置，请先处理。`;
    } else if (waiting && info.liveIssue) {
      label=tr('更新尚未应用');
      explanation=(info.liveIssue==='PAGE_BUSY'?tr('请先保存设置并关闭其他面板。'):
        info.liveIssue==='TIMEOUT'?tr('后台交接超时。'):tr('更新交接未完成。'))+
        tr('可重新应用，或在下次增强启动时安装。')+' ('+info.liveIssue+')';
    } else if (waiting) {
      label=tr('等待重启');
      explanation=tr`已安排 ${waiting}。完全退出客户端和托盘后，再通过增强入口启动即可生效。`;
    } else if (!configured) {
      label=tr('更新源未配置');
    } else if (ready) {
      label=tr('已下载并验证');
      if (info.ignored===info.downloaded) explanation=tr`已忽略 ${info.downloaded} 的自动提醒，仍可手动更新。`;
      else if (info.notify===false && info.available && info.held!==info.downloaded && !info.failedAt)
        explanation=tr('提醒已暂停，仍可手动安装。');
      else explanation=canReload()?tr('确认安装后将自动应用，无需重启 Codex。'):tr`${info.downloaded} 已就绪。确认安装后，下次通过增强入口启动时生效。`;
    } else if (info.failedAt) {
      label=tr('上次检查失败');
    } else if (info.manualOnly && info.latest && info.status!=='current') {
      label=tr('需手动更新');
      explanation=tr`v${info.latest} 没有可验证的签名清单。请前往 GitHub Releases 手动下载安装包，或等待下一次签名发布。`;
    } else if (canDownload) {
      label=tr('有新版本');
      if (info.ignored===info.latest) explanation=tr`已忽略 ${info.latest} 的自动提醒，仍可手动更新。`;
      else if (info.notify===false) explanation=tr('已暂停本次版本提醒。');
      else if (info.downloaded) explanation=tr`新版本可用，已下载的 ${info.downloaded} 仍可安装。`;
    } else if (info.status==='no-release') label=tr('当前渠道暂无发布');
    else if (info.status==='current') label=info.latest && info.latest!==info.current?tr('当前渠道没有更高版本'):tr('已是最新版本');
    status.textContent=label;
    status.dataset.state=busy?'busy':error || info.failedAt&&!waiting&&!ready?'error':!configured?'muted':
      waiting || ready || info.status==='current'&&info.latest===info.current?'ok':canDownload?'new':'muted';
    if(!busy&&!error&&!waiting&&!info.downloaded&&['BOOT_REVERTED','UNCONFIRMED_BOOT','BOOT_FAILED'].includes(info.last))
      explanation=info.last==='BOOT_FAILED'?tr('更新版本启动失败，已恢复上一版。'):tr('上次更新启动未确认，已恢复上一版。');
    if(!busy&&!error&&!waiting&&info.held&&info.held===(ready?info.downloaded:info.latest)){
      if(info.last==='INSTALL_CANCELLED'&&info.downloaded===info.held)explanation=tr('已取消本次安装，下载包已保留。');
      explanation+=(explanation?' ':'')+tr`已暂停 ${info.held} 的自动安装，仍可手动安装。`;
    }
    if(!busy&&!error&&!waiting&&!info.downloaded&&info.last==='UPDATE_CORRUPT')
      explanation=tr('上次更新验证或切换失败，已保留原版本。');
    if (waiting && !busy) explanation+=' '+tr('更改更新选项不会取消已安排的安装或回退。');
    if(expired && !busy && !waiting) explanation=tr('确认已超时，请重新选择操作。')+(error?' '+explanation:'');
    message.hidden=!explanation;
    message.textContent=explanation;
    message.classList.toggle('error',error);
    distribution.textContent=info.distribution==='setup'?tr('安装版'):info.distribution==='portable'?tr('便携版'):'—';
    latest.textContent=info.latest?'v'+info.latest:'—';
    kind.textContent=info.status==='current'?'—':info.manualOnly?tr('手动'):info.kind==='adapter'?tr('适配器增量包'):
      info.nativePending && info.downloaded===info.latest?tr('后台组件更新'):info.kind==='full'?tr('完整更新包'):'—';
    kind.parentElement.hidden=kind.textContent==='—';
    for(const [field,v] of [[downloaded,info.downloaded],[queued,waiting]]){
      field.textContent=v?'v'+v:'';
      field.parentElement.hidden=!v;
    }
    queue.hidden=!info.downloaded && !waiting;
    adapterDetails();
    const mark=Date.parse(info.checkedAt),failureTime=Date.parse(info.failedAt),retryTime=Date.parse(info.retryAt);
    stamps.textContent=tr`上次检查  ${Number.isFinite(mark)?new Date(mark).toLocaleString(uiLocale,{hour12:false}):tr('暂无记录')}`;
    if(Number.isFinite(failureTime)) {
      const time=t=>new Date(t).toLocaleString(uiLocale,{hour12:false});
      stamps.textContent=tr`${time(failureTime)} 检查失败`;
      if(Number.isFinite(mark))stamps.textContent+=' · '+tr`显示 ${time(mark)} 的结果`;
      if(info.autoCheck&&retryTime>Date.now())stamps.textContent+=' · '+tr`最早 ${time(retryTime)} 自动重试`;
    }
    const published=Date.parse(info.publishedAt);
    publishedDate.hidden=!info.latest || !Number.isFinite(published);
    publishedDate.textContent=publishedDate.hidden?'':tr`发布于 ${new Date(published).toLocaleDateString(uiLocale)}`;
    progress.hidden=!stillDownloading;
    if (stillDownloading && info.total>0) {
      progress.max=info.total;
      progress.value=info.received || 0;
      stamps.textContent=tr('已下载 ')+Math.floor(progress.value/info.total*100)+'% · '+
        (progress.value/1048576).toFixed(1)+' / '+(info.total/1048576).toFixed(1)+' MB';
    } else progress.removeAttribute('value');
    stamps.hidden=![mark,failureTime].some(Number.isFinite) && !(stillDownloading && info.total>0);
    notes.hidden=!info.notes && publishedDate.hidden;
    summary.textContent=(info.latest?'v'+info.latest+' ':'')+(info.notes?tr('更新日志'):tr('发布信息'));
    renderNotes(info.notes||'');
    download.hidden=!canDownload || info.downloaded===info.latest;
    install.hidden=!info.downloaded || !!info.pending;
    install.textContent=canReload()?tr`安装 ${info.downloaded}`:info.downloaded?tr`下次启动安装 ${info.downloaded}`:tr('下次启动安装');
    reapply.hidden=!info.liveIssue || !info.pending || !info.cancellable || !!info.livePending;
    unschedule.hidden=!info.pending||!info.cancellable;
    unschedule.textContent=unschedule.hidden?tr('取消本次安装'):tr`取消安装 ${info.pending}`;
    rollback.hidden=!info.previous || !!info.pending;
    rollback.textContent=info.previous?tr`恢复 ${info.previous}`:tr('恢复上一版');
    ignore.hidden=!canDownload || info.ignored===info.latest || info.held===info.latest;
    later.hidden=!canDownload || !info.notify;
    bar.hidden=!!ask || [...bar.children].every(b=>b.hidden);
    confirmation.hidden=!ask;
    const disabled=!!busy || !loaded;
    for (const [key,b] of actions) b.disabled=disabled || (!!ask && key!=='yes' && key!=='no');
    check.disabled ||= !configured;
    retry.hidden=!configured || !error || !!busy || !!ask;
    const modern=info.policySupported===true;
    legacy.hidden=modern;
    modes.hidden=!modern;
    const level=!info.autoCheck?0:!info.autoDownload?1:info.autoInstall?3:2;
    levels.forEach((b,i)=>{
      b.setAttribute('aria-pressed',String(i===level));
      b.disabled ||= !configured || !!options.blocked;
    });
    history.hidden=masks.includes(mask(info));
    history.textContent=history.hidden?'':!info.autoCheck && info.autoDownload?
      tr('自动下载已暂停。恢复下载不会恢复安装。'):tr('保留了历史安装选项。仅明确选择自动更新才会启用。');
    resume.hidden=!!info.autoCheck || !info.autoDownload;
    resume.disabled ||= !configured || !!options.blocked;
    consequence.textContent=choices[level][2];
    consequence.hidden=!configured || level===0;
    for (const [key,control] of controls) {
      control.disabled=disabled || !!ask || !configured || (key==='channel' && !!info.pending);
      if(key==='autoDownload') {
        control.disabled ||= !info.autoCheck;
        const help=control.previousElementSibling.querySelector('.pt-control-help');
        help.hidden=info.autoCheck && !info.autoUpdate;
        help.textContent=!info.autoCheck?
          (info.autoDownload?tr('已暂停。重新开启自动检查后恢复下载。'):tr('需先开启自动检查。')):
          info.autoUpdate?tr('随自动更新开启。关闭此项也会关闭自动更新。'):topics.get(control.parentElement)[1];
        control.title=help.textContent;
      }
      const v=pending?.action===key?pending.value:info[key];
      if (key==='channel') control.value=v==='beta'?'beta':'stable';
      else control.checked=!!v;
    }
    const repeat=retry.hidden?'':retryAction();
    retry.textContent=repeat==='status'?tr('重新读取状态'):repeat==='check'?tr('重试检查'):tr('重试');
    check.hidden=repeat==='check';
    const primary=[confirm,retry,reapply,download,install,check].find(b=>!b.hidden &&
      !b.disabled && !b.parentElement.hidden);
    for(const b of actions.values())b.toggleAttribute('data-primary',b===primary);
  }
  function adapterDetails(){
    for(const [k,v] of values){
      v.textContent=info[k]?'v'+info[k]:'—';
      v.parentElement.hidden=!info[k] || (k==='adapterInstalled' && info[k]===info.adapterCurrent);
    }
    technical.hidden=![...values.values()].some(v=>!v.parentElement.hidden);
    diagnosticsLink.hidden=!info.policySupported || technical.hidden;
    if(info.policySupported && !diagnostics.contains(technical))diagnostics.append(technical);
    if(!info.policySupported && !box.contains(technical))list.before(technical);
  }
  function section() {
    const wasHidden=box.hidden;
    box.hidden=category!=='updates';
    if (box.hidden) {foldAfter=0;expired=false;return cancel();}
    if (wasHidden && !pending && !info.busy) {
      receipt.hidden=true;
      pending={action:'status',ticket:++serial};
    }
    paint();
  }
  // Only explicit navigation can upgrade the local read. Search and re-renders stay offline.
  function opened() {
    if (!visible() || options.blocked || info.pending) return;
    // A first status read has no policy yet. The controller waits for it before deciding.
    if (info.busy!=='status' && loaded && !info.autoCheck) return;
    if (pending?.action==='status' || (!pending && info.busy==='status')) {
      pending={action:'refresh',ticket:++serial};
      paint();
    }
  }
  function reset() {clearTimeout(receiptTimer);receipt.hidden=true;foldAfter=0;cancel();expired=false;box.hidden=true;}
  function deliver(next,which,ack,revision) {
    if (!alive || which!==generation || revision<basis) return false;
    basis=revision;
    const error=next.status==='error' || !!next.error;
    if (error || next.busy) receipt.hidden=true;
    if(!error) failed=null;
    const autoUpdate=!!(next.autoCheck && next.autoDownload && next.autoInstall);
    if (pending && pending.ticket===ack) {
      const changedChannel=pending.action==='channel' && next.channel!==info.channel &&
        pending.value===next.channel && !error && !next.busy && next.autoCheck && !next.pending && visible();
      if(error) failed={...pending,version:attemptedVersion};
      const expected=pending.value==='resume'?'110':masks[choices.findIndex(([value])=>value===pending.value)];
      const saved=pending.action==='policy'?next.policySupported===true && mask(next)===expected:
        controls.has(pending.action) && (pending.action==='autoUpdate'?autoUpdate:next[pending.action])===pending.value;
      clearTimeout(receiptTimer);
      receipt.hidden=!saved || error || !!next.busy;
      if(!receipt.hidden)receiptTimer=setTimeout(()=>{receipt.hidden=true;},2500);
      pending=changedChannel?{action:'refresh',ticket:++serial}:null;
    }
    if (ask && (next.busy || next.pending || error || next.downloaded!==info.downloaded || next.previous!==info.previous)) cancel();
    // Only the controller that queued this install can report livePending.
    if (!next.livePending || next.pending!==info.pending || error) foldAfter=0;
    info={...next,autoUpdate};
    loaded=true;
    const dot=!!(info.notify && info.available && info.latest && !info.pending && !info.manualOnly && info.latest!==info.ignored);
    categories.querySelector('[data-module="updates"]').classList.toggle('pt-has-release',dot);
    center?.badge?.(dot);
    if (!box.hidden) paint();else adapterDetails();
    return true;
  }
  function shouldFold() {
    // Count only time spent on the visible update page. Other pages and
    // background windows must never lose their place to an automatic install.
    if (!info.livePending || !info.pending || info.error || info.status==='error' ||
        (info.kind!=='adapter'&&!info.nativePending) || pending || ask || info.busy || !visible()) {
      foldAfter=0;
      return false;
    }
    if (!foldAfter) foldAfter=Date.now()+3000;
    return Date.now()>=foldAfter;
  }
  return {request:()=>pending,deliver,section,opened,reset,dismiss,topics,shouldFold};
}
