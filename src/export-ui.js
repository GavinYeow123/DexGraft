// Pure encoder. Freeze the returned text for confirmation and save that same string.
// Never expand an incoming object into an export, including the filters or group rows.
function exportSchema(tr) {
  const number=v=>Number.isFinite(v) && v>=0?v:null;
  const flag=v=>typeof v==='boolean'?v:null;
  // Recheck labels even when a snapshot came from an older adapter. IANA
  // zones may contain slashes, but never start with a drive or path prefix.
  const label=v=>typeof v==='string' && v.length>0 && v.length<=128 &&
    !/^\s*(?:[a-z]:[\\/]|[\\/]|\.{1,2}[\\/])|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}|[a-f\d]{16}/i.test(v)?v:null;
  const date=v=>typeof v==='string' && /^\d{4}-\d\d-\d\d$/.test(v)?v:null;
  // Translate only authored keys and captions. Model, effort and time zone
  // values are literal data, even when they happen to be dictionary keys.
  const localize=record=>Object.fromEntries(Object.entries(record).map(([name,value])=>[tr(name),value]));
  const choice=v=>v==='?'?tr('未知'):v==='' || v==null?tr('全部'):label(v);
  function estimate(x,cost) {
    const priced=number(x.count)!=null && cost?.count===x.count && number(cost.priced)!=null && cost.priced<=x.count;
    return {已计价响应数:priced?cost.priced:null,'API 估算（USD）':priced && cost.priced?number(cost.usd):null};
  }
  function tokens(x) {
    const input=number(x.input),output=number(x.output);
    return input!=null && output!=null && Number.isSafeInteger(input+output)?input+output:number(x.total);
  }
  return {number,flag,label,date,choice,localize,estimate,tokens};
}

const sessionPartial=d=>d.agentStatus==='partial' || !!(d.unplaced || d.conflicts || (d.limited??d.excluded));
function makeExport(d,format,pricing,tr=text=>text) {
  if (d.agentStatus==='pending') throw Error('EXPORT_PENDING');
  const {number,flag,label,date,choice,localize,estimate,tokens}=exportSchema(tr);
  const q=d.query || {};
  const scope=d.agentStatus==='ready'?tr('包含子智能体'):d.agentStatus==='partial'?tr('仅含已核实子智能体，记录不完整'):
    d.agentStatus==='off'?tr('不含子智能体'):null;
  const split=scope && d.agentStatus!=='off' && d.primary && d.descendants && Array.isArray(d.agents);
  const metadata={
    范围:tr('当前本地会话'),时区:label(d.zone),本机日期:date(d.today),范围起日:date(d.from),范围止日:date(d.to),
    粒度:d.grain==='day'?tr('日'):d.grain==='week'?tr('周'):d.grain==='month'?tr('月'):null,
    起日筛选:date(q.from),止日筛选:date(q.to),模型筛选:choice(q.model),档位筛选:choice(q.effort),
    目录筛选:q.project==='current'?tr('当前目录'):q.project==='other'?tr('其他目录'):q.project==='unknown'?tr('未知'):
      q.project==='' || q.project==null?tr('全部'):null,
    子会话:flag(d.child),分支会话:flag(d.branch),
    数据不完整:sessionPartial(d),冲突数:number(d.conflicts),已排除数:number(d.excluded),缺时间数:number(d.unplaced),未归属轮数:number(d.unassigned),
    省略早期周期数:number(d.omitted),省略分布行数:number(d.groupsOmitted)
  };
  if (scope) Object.assign(metadata,{
    子智能体口径:scope,子智能体数:split?number(d.agentCount):null,
    省略子智能体数:split && number(d.agentCount)!=null?number(d.agentCount-d.agents.length):null
  });
  if (format==='json') Object.assign(metadata,{
    归属口径:tr('唯一普通响应按上报日，整轮按完成日，压缩按检查点日。周一起算，自然月。'),
    计算口径:tr('输出含推理。命中率按可比输入加权。整轮均速按同模型耗时加权，峰值为最快一轮均速。'),
    缺口说明:tr('空值表示缺测、未覆盖、开关关闭或无法归属。省略行不影响合计。'),
    计价说明:tr('按已计价响应估算 API 标准费用，单位为美元。'),
    ...(scope?{拆分说明:tr('本会话与子智能体合计组成总用量。序号仅用于本次筛选。各行不可重复相加。整轮、压缩和排除项仅指本会话。')}:{})
  });
  function row(kind,x={},cost,ordinal=null) {
    const period=kind==='周期';
    return localize({
      类别:tr(kind),周期起日:period?date(x.period):null,已覆盖:period?flag(x.covered):null,
      周期未完整:period?flag(x.partial):null,模型:label(x.model),档位:kind==='模型与档位'?label(x.effort):null,
      ...(split?{子智能体序号:ordinal}:{}),
      'Token 合计':tokens(x),
      ...estimate(x,cost),
      响应数:number(x.count),输入:number(x.input),可比响应数:number(x.comparable),可比输入:number(x.base),
      缓存输入:number(x.cached),未缓存输入:number(x.nonCached),'命中率（%）':number(x.hitPct),
      输出:number(x.output),其中推理:number(x.reasoning),已确认压缩:number(x.compactions),
      整轮样本数:number(x.samples),整轮输出:number(x.speedOutput),'整轮耗时（ms）':number(x.ms),
      '整轮均速（tok/s）':number(x.rate),'整轮峰值（tok/s）':number(x.peak)
    });
  }
  const records=[row('合计',d.total,pricing?.detail),
    ...d.periods.map((x,i)=>row('周期',x,pricing?.detailPeriods?.[i])),
    ...d.groups.map((x,i)=>row('模型与档位',x,pricing?.detailGroups?.[i]))];
  if (split) {
    records.push(row('本会话',d.primary,pricing?.detailPrimary),row('子智能体合计',d.descendants,pricing?.detailDescendants));
    d.agents.forEach((x,i)=>records.push(row('子智能体',x,pricing?.detailAgents?.[i],i+1)));
  }
  return encodeExport(format,localize(metadata),records,tr);
}

function projectNumber(id) {
  return typeof id==='string' && /^p(?:[1-9]|[1-5]\d|6[0-4])$/.test(id)?Number(id.slice(1)):null;
}
function selectedProject(d,tr) {
  const n=d.source==='device' && projectNumber(d.report?.projectId);
  return n?tr('项目')+' '+n:null;
}
function gapCounts(r,tr,skipped=0) {
  return [[tr('排除响应数'),r.excluded],[tr('冲突数'),r.conflicts],[tr('缺时间数'),r.unplaced],[tr('跳过日志数'),skipped]]
    .filter(([,n])=>Number.isSafeInteger(n)&&n>0).map(([label,n])=>label+' '+n).join(' · ');
}
function makeOverviewExport(d,format,tr=text=>text) {
  const {number,label,date,choice,localize,estimate}=exportSchema(tr);
  const {report,first,last,source,agents,model,effort,slots,total,groups}=d;
  const iso=v=>Number.isSafeInteger(v) && Math.abs(v)<=8.64e15?new Date(v).toISOString():null;
  const grain=report.grain||'hour',selected=selectedProject(d,tr);
  const meta=localize({
    范围:source==='device'?tr('所有对话'):tr('当前本地会话'),时区:label(d.zone),
    范围起日:date(first),范围止日:date(last),'区间起点（UTC）':iso(report.start),'区间终点（UTC，不含）':iso(report.end),
    粒度:grain==='month'?tr('月'):grain==='day'?tr('日'):grain==='quarter'?tr('15 分钟'):tr('小时'),
    模型筛选:choice(model),档位筛选:choice(effort),包含子智能体:agents===true,
    ...(selected?{项目筛选:selected}:{}),
    ...(report.projectLimited?{项目分布已达上限:true}:{}),
    数据不完整:report.limited===true,显示上次结果:report.stale===true,
    已排除数:number(report.excluded??report.skipped),跳过日志数:number(d.exclusions?.skipped??report.skipped),
    ...(report.excluded!=null?{排除响应数:number(report.excluded),冲突数:number(report.conflicts),缺时间数:number(report.unplaced)}:{}),
    ...(format==='json'?{计价说明:tr('按已计价响应估算 API 标准费用，单位为美元。')}:{})
  });
  // Only anonymous ordinals and numeric totals cross the export boundary.
  const projects=source==='device' && Array.isArray(d.projectGroups)?d.projectGroups.slice(0,65):[];
  function row(kind,x,k=null,name=null,ordinal=null) {
    return localize({
      类别:tr(kind),统计时段起点:k,模型:name==='?'?tr('未知'):label(name),
      ...(projects.length||selected?{项目:kind==='项目分布'?ordinal?tr('项目')+' '+ordinal:tr('其他或未知项目'):selected}:{}),
      活跃主对话:number(kind==='合计'?d.activeCount:ordinal?x.activeCount:null),
      响应数:number(x.count),'Token 合计':number(x.total),输入:number(x.input),输出:number(x.output),
      可比输入:number(x.base),缓存输入:number(x.cached),'命中率（%）':number(x.rate),
      ...estimate(x,report.pricing?x:null)
    });
  }
  const records=[row('合计',total)];
  // A quarter-hour matrix is drawn by minute before hour. Files use time order.
  const periods=slots.filter(s=>s && typeof s.k==='string' && /^\d{4}-\d\d(?:-\d\d(?: \d\d:\d\d)?)?$/.test(s.k));
  periods.sort((a,b)=>a.k.localeCompare(b.k));
  for (const s of periods) records.push(row('周期',s.t,s.k));
  for (const g of groups) records.push(row('模型用量',g,null,g.name));
  projects.forEach(g=>records.push(row('项目分布',g,null,null,projectNumber(g.id))));
  return encodeExport(format,meta,records,tr);
}

// Do not interpolate arbitrary text (including UI labels, project names,
// Markdown links or a time zone) into a brief intended for sharing.
function briefFields(tr,currency,pricing,priced) {
  const {number}=exportSchema(tr);
  const slug=s=>typeof s==='string' && /^[a-z][a-z\d._-]{0,47}$/i.test(s) &&
    !/(?:^|[_.-])(?:acct|account|org|user|session|sk|key|token)(?:[_.-]|$)|[a-f\d]{16}|\d{8}|[a-f\d]{8}-[a-f\d]{4}-/i.test(s)?s:tr('未知');
  const count=n=>Number.isSafeInteger(n)&&n>=0?String(n):'—';
  const pct=n=>number(n)!=null&&n<=100?Number(n.toFixed(1))+'%':'—';
  const cny=currency==='CNY';
  const factor=cny?number(pricing?.fx):1;
  const price=n=>{
    if(!pricing || !factor || !priced || number(n)==null || !Number.isFinite(n*factor))return '—';
    const value=n*factor;
    return (cny?'CNY ':'USD ')+(value>0&&value<.0001?'<0.0001':value.toFixed(4));
  };
  return {slug,count,pct,price};
}

function makeSessionBrief(d,tr,currency,pricing) {
  if(d.agentStatus==='pending')throw Error('EXPORT_PENDING');
  const {date,tokens,estimate}=exportSchema(tr),t=d.total,q=d.query||{};
  const cost=estimate(t,pricing?.detail),priced=cost.已计价响应数;
  const {slug,count,pct,price}=briefFields(tr,currency,pricing,priced);
  const scope=[(d.child?tr('当前子会话'):tr('当前会话'))+(d.branch?tr(' · 排除分支继承'):''),
    q.model?tr('模型')+' '+slug(q.model):tr('全部模型'),q.effort?tr('档位')+' '+slug(q.effort):tr('全部档位'),
    q.project==='current'?tr('当前目录'):q.project==='other'?tr('其他目录'):q.project?tr('未知目录'):tr('全部目录'),
    d.agentStatus==='partial'?tr('仅含已核实子智能体，记录不完整'):d.agentStatus==='ready'?tr('包含子智能体'):tr('不含子智能体')];
  if(sessionPartial(d) && d.agentStatus!=='partial')scope.push(tr('仅部分数据'));
  if(d.excluded || d.unplaced || d.conflicts)scope.push(gapCounts(d,tr));
  return ['### '+tr('DexGraft 用量简报')+' · '+(date(d.from)||'—')+' — '+(date(d.to)||'—'),'',
    scope.join(' · '),'','- '+tr('响应次数')+' '+count(t.count)+' · '+tr('累计 Token')+' '+count(tokens(t)),
    '- '+tr('输入')+' '+count(t.input)+' / '+tr('输出')+' '+count(t.output),
    '- '+tr('缓存命中率')+' '+pct(t.hitPct)+(t.comparable>0 && t.comparable<t.count?tr(' · 部分'):''),
    '- '+tr('API 估算')+' '+price(cost['API 估算（USD）'])+(priced>0 && priced<t.count?tr(' · 部分'):''),''].join('\n');
}

// Use the same half-open millisecond boundaries as the file, including
// different offsets across DST. Never interpolate an unvalidated zone.
function exactRange(d,tr) {
  const label=d.period==='24h'?tr('最近 24 小时'):d.period==='cycle'?tr('本轮周限额'):null;
  if(!label)return;
  const {start,end}=d.report;
  if([start,end].every(Number.isSafeInteger) && start<end)try {
    const fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:d.zone,year:'numeric',month:'2-digit',day:'2-digit',
      hour:'2-digit',minute:'2-digit',second:'2-digit',fractionalSecondDigits:3,timeZoneName:'longOffset'});
    const local=ms=>fmt.format(ms).replace(',','.');
    return label+' · '+local(start)+' — '+local(end)+' ('+tr('不含终点')+') · '+fmt.resolvedOptions().timeZone;
  } catch {}
  return label+' · —';
}
function makeOverviewBrief(d,tr,currency) {
  const {date,number}=exportSchema(tr);
  const t=d.total, {report}=d;
  const {slug,count,pct,price}=briefFields(tr,currency,report.pricing,t.priced);
  const scope=[d.source==='device'?tr('所有对话'):tr('当前会话'),
    d.model?tr('模型')+' '+slug(d.model):tr('全部模型'),d.effort?tr('档位')+' '+slug(d.effort):tr('全部档位'),
    d.agents===true?tr('包含子智能体'):tr('不含子智能体')];
  if(selectedProject(d,tr))scope.push(selectedProject(d,tr));
  if(report.limited)scope.push(tr('仅部分数据'));
  const gaps=gapCounts(report,tr,d.exclusions?.skipped??report.skipped);
  if(gaps)scope.push(gaps);
  if(report.previous?.limited)scope.push(tr('上期数据不完整，暂不比较。'));
  if(report.stale)scope.push(tr('刷新失败，显示上次结果'));
  const coverage=t.priced>0 && t.priced<t.count?tr(' · 部分'):'';
  const range=exactRange(d,tr)||(date(d.first)||'—')+' — '+(date(d.last)||'—');
  const lines=['### '+tr('DexGraft 用量简报')+' · '+range,'',
    scope.join(' · '),'',
    '- '+tr('响应次数')+' '+count(t.count)+' · '+tr('活跃主对话')+' '+count(d.activeCount),
    '- '+tr('累计 Token')+' '+count(t.total)+' · '+tr('输入')+' '+count(t.input)+' / '+tr('输出')+' '+count(t.output),
    '- '+tr('缓存命中率')+' '+pct(t.rate)+(t.cacheCoverage<100 && t.cacheCoverage!=null?tr(' · 部分'):''),
    '- '+tr('API 估算')+' '+price(t.usd)+' · '+tr('缓存估算价差')+' '+price(t.cacheDeltaUSD)+coverage];
  if(d.deltas && report.previous && !report.limited && !report.stale && !report.previous.limited){
    const summary=[];
    for(const [k,name] of [['count',tr('响应次数')],['total','Token'],['rate',tr('缓存命中率')],['usd',tr('API 估算')]]){
      const n=d.deltas[k];
      if(Number.isFinite(n))summary.push(name+' '+(n>0?'+':'')+n+(k==='rate'?'pp':'%'));
    }
    if(summary.length)lines.push('',tr('与上期对比')+' · '+summary.join(' · '));
  }
  lines.push('','| '+tr('模型')+' | Token | '+tr('占比')+' |','| --- | ---: | ---: |');
  const top=d.groups.filter(g=>number(g.total)!=null).sort((a,b)=>b.total-a.total).slice(0,3);
  for(const g of top)lines.push('| '+slug(g.name)+' | '+count(g.total)+' | '+pct(t.total?100*g.total/t.total:null)+' |');
  return lines.join('\n')+'\n';
}

function encodeExport(format,meta,records,tr) {
  const columns=Object.keys(records[0]);
  const rows=records.length;
  if (format==='json') return {text:JSON.stringify({...meta,[tr('统计')]:records},null,2)+'\n',
    fields:[...columns,...Object.keys(meta)],rows};
  if (format!=='csv') throw Error('EXPORT_FORMAT');

  // Formula guards also apply to filters extracted from the metadata cell.
  const safe=v=>typeof v==='string' && /^[\s\p{Cf}]*[=+\-@\t\r\n＝＋－＠]/u.test(v)?"'"+v:v;
  function cell(v) {
    if (v==null) return '';
    if (typeof v!=='string') return String(v);
    // Quoting alone won't neutralize spreadsheet formulas. Include leading tabs,
    // line breaks, Unicode spacing and invisible formatting marks in this check.
    return '"'+safe(v).replaceAll('"','""')+'"';
  }
  const line=values=>values.map(cell).join(',');
  // Retain scope, filters, coverage and omissions once on the total. Every
  // row still has the same width, with no multiline prose or comment prefix.
  const fields=[...columns,tr('元数据')];
  const filters=JSON.stringify(meta,(_,v)=>safe(v));
  const text='\ufeff'+[line(fields),...records.map((r,i)=>line([...Object.values(r),i?null:filters]))].join('\r\n')+'\r\n';
  return {text,fields,rows};
}

function previewButton(parent,cls,title,action) {
  const b=element(parent,'button',cls,title);
  b.type='button';
  b.dataset.focus=b.dataset.opt=cls;
  b.onclick=e=>{
    if(e.isTrusted && !document.hidden && !b.matches(':disabled,[aria-disabled=true]') &&
        !b.closest('[inert],[aria-busy=true]') && panel.contains(b) &&
        b.checkVisibility({opacityProperty:true,visibilityProperty:true}))action(b);
  };
  return b;
}

function exportMenu(parent,open) {
  const menu=element(parent,'details','pt-export-menu');
  const button=element(menu,'summary',null,tr('导出统计'));
  button.dataset.focus=button.dataset.opt='pt-export-menu';
  const options=element(menu,'div','pt-toolbar');
  const run=(format,direct)=>()=>{
    if(!menu.open)return;
    menu.open=false;
    button.focus({preventScroll:true});
    open(format,menu,direct);
  };
  element(options,'div','pt-small pt-export-scope');
  for(const direct of [true,false])for(const format of ['json','csv']){
    const title=(direct?tr('下载 '):tr('预览 '))+format.toUpperCase();
    previewButton(options,(direct?'pt-save-':'pt-')+format,title,run(format,direct));
  }
  element(options,'div','pt-small pt-brief-scope');
  previewButton(options,'pt-markdown',tr('复制 Markdown 简报'),run('markdown'));
  return menu;
}

function exportNotice(menu,scope,brief) {
  for(const [cls,text] of [['pt-export-scope',scope],['pt-brief-scope',brief]]){
    const note=menu.querySelector('.'+cls);
    if(note.textContent!==text)note.textContent=text;
  }
  for(const b of menu.querySelectorAll('button')){
    const text=scope+' '+brief;
    if(b.getAttribute('aria-description')!==text)b.setAttribute('aria-description',text);
  }
}

const previewBack=new WeakMap();
function dismissExport(e) {
  if (!e.isTrusted) return false;
  const menu=panel.querySelector('.pt-export-menu[open]');
  if (menu) {
    menu.open=false;
    menu.firstElementChild.focus({preventScroll:true});
    return true;
  }
  const back=previewBack.get(panel.querySelector('.pt-preview'));
  if (!back) return false;
  back();
  return true;
}

// One owner for both kinds of frozen exports. A preview retains no reference
// to the next delivered report, and the mount owns every pending revocation.
function createExporter() {
  const downloads=new Map();
  let copyTimer,body,notice,ticket=0;
  function release(url) {
    clearTimeout(downloads.get(url));
    downloads.delete(url);
    URL.revokeObjectURL(url);
  }
  function save(format,name,text) {
    const type=format==='csv'?'text/csv':'application/json';
    let url;
    try {
      const link=document.createElement('a');
      url=URL.createObjectURL(new Blob([text],{type:type+';charset=utf-8'}));
      link.href=url;
      link.download='DexGraft-'+name+'.'+format;
      downloads.set(url,setTimeout(()=>release(url),30000));
      link.click();
      return true;
    } catch {
      if(url)release(url);
      return false;
    }
  }
  function clearNotice() {
    notice?.remove();
    notice=null;
  }
  function announce(menu,text) {
    notice=element(menu.parentNode,'span','hub-copy hub-brief',text);
    // Keep the popup anchored at the end of its flex line if reopened.
    menu.before(notice);
    notice.setAttribute('role','status');
    copyTimer=setTimeout(clearNotice,1800);
  }
  function close() {
    ticket++;
    clearTimeout(copyTimer);
    clearNotice();
    body?.remove();
    body=null;
  }
  function dispose() {
    close();
    for(const url of downloads.keys()) release(url);
  }
  async function open(parent,{format,name,scopeLabel,canRead,encode,notes,label,restore,menu,direct,current,prepare}) {
    close();
    const start=epoch,request=ticket;
    const valid=()=>{
      reconcile();
      return start===epoch && request===ticket && alive && !api.closing() && !options.blocked && !design?.privacy?.request() &&
        !document.hidden && !hostModal() && !panel.hidden && parent.isConnected && canRead();
    };
    const ready=()=>valid() && current() && menu.isConnected && menu.checkVisibility();
    if(!ready())return;
    const frozen=encode(tr);
    if(format==='markdown'){
      const button=menu.querySelector('.pt-markdown');
      button.setAttribute('aria-busy','true');
      let copied=false;
      try {await navigator.clipboard.writeText(frozen);copied=true;} catch {}
      button.removeAttribute('aria-busy');
      if(!ready())return;
      if(copied)return announce(menu,tr('已复制 Markdown 简报'));
    } else if(direct && save(format,name,frozen.text)){
      return announce(menu,tr('已请求下载。也可在预览中复制。'));
    }
    const box=body=element(parent,'div','pt-preview');
    prepare?.(box);
    const back=()=>{
      close();
      restore();
    };
    previewBack.set(box,back);
    const allowed=()=>valid() && body===box && box.isConnected && box.checkVisibility();
    const title=element(box,'strong');
    for(const note of notes) element(box,'div','pt-small',note);
    if(format==='markdown'){
      title.textContent=tr('请按 Ctrl+C 复制');
      const field=element(box,'textarea');
      field.readOnly=true;
      field.setAttribute('aria-label',tr('DexGraft 用量简报'));
      field.value=frozen;
      previewButton(box,'pt-cancel',label,back);
      panel.scrollTop=0;
      field.focus();field.select();
      return;
    }
    const scope=element(box,'div','pt-download',tr('仅含统计，不含对话正文'));
    infoDisclosure(scope,box,tr('导出空值说明'),tr('空值表示缺测、未覆盖、开关关闭或无法归属。省略行不影响合计。'));
    const schema=element(box,'div','pt-toolbar');
    const count=element(schema,'span','pt-small');
    const toggle=previewButton(schema,'pt-export-language','',()=>{
      if (allowed()) show(original?(uiLocale==='en'?'zh-CN':'en'):uiLocale);
    });
    const field=element(box,'textarea');
    field.readOnly=true;
    field.setAttribute('aria-label',tr('汇总导出内容'));
    const row=element(box,'div','pt-toolbar pt-export-actions');
    const summary=element(row,'span','pt-small');
    const cancel=previewButton(row,'pt-cancel',label,back);
    const copy=previewButton(row,'pt-copy-export',tr('复制内容'),async b=>{
      if (!allowed()) return;
      const snapshot=data,version=revision;
      b.setAttribute('aria-busy','true');
      field.focus();field.select();
      let result;
      try { await navigator.clipboard.writeText(snapshot.text);result=tr('已复制'); }
      catch { result=tr('请按 Ctrl+C 复制'); }
      b.removeAttribute('aria-busy');
      if(!allowed() || version!==revision || snapshot!==data || !b.isConnected) return;
      clearTimeout(copyTimer);
      b.textContent=result;
      copyTimer=setTimeout(()=>{ if (b.isConnected) b.textContent=tr('复制内容'); },1500);
    });
    previewButton(row,'pt-confirm',tr('确认导出 ')+format.toUpperCase(),()=>{
      if (!allowed()) return;
      const sent=save(format,name,data.text);
      field.focus();field.select();
      status.textContent=sent?tr('已请求下载。若未弹出保存，可按 Ctrl+C 复制选中内容。'):tr('下载失败，请按 Ctrl+C 复制。');
    });
    const status=element(box,'p','pt-download');
    status.setAttribute('role','status');
    let data,original,revision=0;
    function show(lang) {
      revision++;
      original=lang===uiLocale;
      const translate=original?tr:translator(lang);
      data=original?frozen:encode(translate);
      title.textContent=tr`${format.toUpperCase()} 导出预览 · ${fmt(data.rows)} 行（含合计）`;
      summary.textContent=tr`${scopeLabel} · ${fmt(data.rows)} 行`;
      count.textContent=translate('中文字段 · ')+data.fields.length;
      count.title=data.fields.join(tr('、'));
      toggle.textContent=original?tr('切换为英文字段'):tr('恢复界面语言');
      copy.textContent=tr('复制内容');
      status.textContent='';
      field.value=data.text;
    }
    show(uiLocale);
    panel.scrollTop=0;
    if(direct){
      status.textContent=tr('下载失败，请按 Ctrl+C 复制。');
      field.focus();field.select();
    } else cancel.focus({preventScroll:true});
  }
  return {open,opened:()=>!!body,close,dispose,save};
}

function createOverviewExport(home) {
  const exporter=createExporter();
  let current;
  function outside(e) {
    const menu=panel.querySelector('.pt-export-menu[open]');
    if (menu && !menu.contains(e.target)) menu.open=false;
  }
  panel.addEventListener('pointerdown',outside,true);
  panel.addEventListener('focusin',outside,true);
  function fileScope(d) {
    return d.source==='device' && (d.projectGroups?.length || selectedProject(d,tr))?
      tr('JSON 和 CSV 仅含本期。项目使用匿名编号。'):tr('JSON 和 CSV 仅含本期。');
  }
  function open(format,menu,direct) {
    reconcile();
    if (!current || exporter.opened() || document.hidden || panel.hidden || !home.checkVisibility()) return;
    // Capture the latest reporting boundaries once. Subsequent deliveries
    // must not alter the preview, even if the field language is switched.
    const d={...current.data,agents:current.agents,zone:Intl.DateTimeFormat().resolvedOptions().timeZone};
    if (!d.report || d.report.unavailable || current.epoch!==epoch) return;
    const canRead=()=>active() && prefs.localStats && !home.hidden && panel.dataset.hub==='home' &&
      (policy.history || d.source==='thread' && !d.agents) && d.agents===!!(policy.history && prefs.includeAgents);
    if (!canRead()) return;
    const request=current;
    const restore=()=>(home.querySelector('.pt-export-menu > summary')||panel).focus();
    const scope=d.source==='device'?tr('本机 · 可能含多账号'):tr('当前本地会话');
    const notes=[[scope,exactRange(d,tr)||d.first+' — '+d.last+' · '+d.zone,...(selectedProject(d,tr)?[selectedProject(d,tr)]:[]),
      d.model||tr('全部模型'),d.effort||tr('全部档位'),
      d.agents?tr('包含子智能体'):tr('不含子智能体')].map(v=>v==='?'?tr('未知'):v).join(' · ')+tr(' · 快照已固定'),fileScope(d)];
    if (d.exclusions?.children) notes.push(tr('已排除 ')+fmt(d.exclusions.children)+tr(' 份子智能体日志。'));
    const skipped=d.exclusions?.skipped??d.report.skipped;
    if (skipped) notes.push(tr('会话日志')+' · '+tr`已跳过 ${fmt(skipped)} 项`);
    if (d.report.limited) notes.push(tr('仅部分数据'));
    const gaps=gapCounts(d.report,tr);
    if (gaps) notes.push(gaps);
    if (format==='markdown' && d.report.previous?.limited) notes.push(tr('上期数据不完整，暂不比较。'));
    if (d.report.stale) notes.push(tr('刷新失败，显示上次结果'));
    exporter.open(panel,{format,menu,direct,scopeLabel:scope,name:'overview-'+d.first+'-'+d.last,canRead,current:()=>request===current,
      encode:t=>format==='markdown'?makeOverviewBrief(d,t,prefs.currency):makeOverviewExport(d,format,t),notes,label:tr('返回总览'),
      restore});
  }
  function menu(filters,d) {
    const prior=filters.querySelector('.pt-export-menu');
    if (!d) {
      current=null;
      prior?.remove();
      return;
    }
    current={data:d,epoch,agents:!!(policy.history && prefs.includeAgents)};
    const menu=prior||exportMenu(filters,open);
    exportNotice(menu,fileScope(d),tr('仅含统计，不含对话正文')+' · '+tr('Markdown 简报可含上期变化。'));
    if (!prior) {
      filters.insertBefore(menu,filters.querySelector('.hub-custom,.hub-time,.hub-upgrade'));
    }
  }
  function close() {
    current=null;
    exporter.close();
  }
  return {menu,close,dispose(){
    panel.removeEventListener('pointerdown',outside,true);
    panel.removeEventListener('focusin',outside,true);
    current=null;
    exporter.dispose();
  }};
}

// Preference import validation shares the legacy transfer module. It has no access to privacy grants.
function parseImport(text) {
	if (!text || text.length>8192) throw Error();
	const data=extra?parsePreferences(text):JSON.parse(text);
	const object=x=>!!x && typeof x==='object' && !Array.isArray(x);
	if (data?.version!==1 || !object(data.settings) ||
			Object.keys(data).some(k=>!['settings','version','extras','speedOptions','compactionOptions','modelCacheOptions'].includes(k)) ||
			(Object.hasOwn(data,'extras') && !object(data.extras))) throw Error();
	if (Object.hasOwn(data,'speedOptions') && (!canEstimate || !object(data.speedOptions) ||
			Object.keys(data.speedOptions).some(k=>k!=='speedMode'||Object.hasOwn(data.settings,k)))) throw Error();
	if (Object.hasOwn(data,'compactionOptions') && (!canCompact || !object(data.compactionOptions) ||
			Object.keys(data.compactionOptions).some(k=>!['compaction','compactAlert','compactAt'].includes(k)||Object.hasOwn(data.settings,k)))) throw Error();
	if (Object.keys(data.extras||{}).some(k=>k!=='quotaIcon' && !options.extensionFields.includes(k) || Object.hasOwn(data.settings,k))) throw Error();
	const next=defaultsForReset();
	if (Object.hasOwn(data,'modelCacheOptions') && (!canAnalyze || !object(data.modelCacheOptions) ||
			Object.keys(data.modelCacheOptions).some(k=>k!=='modelCache'||Object.hasOwn(data.settings,k)))) throw Error();
	const fields={...data.settings,...data.extras,...data.speedOptions,...data.compactionOptions,...data.modelCacheOptions};
	let applied=0;
	for (const [k,v] of Object.entries(fields)) {
		if (retired.includes(k) || k==='sidebarMeter' || k==='sidebarState') {
			if (typeof v!=='boolean') throw Error();
			continue;
		}
		applied++;
		if (k==='speedMode' && v==='request' && extra && Object.hasOwn(data.settings,k)) {
			next.speedMode='dynamic';
			continue;
		}
		if (!Object.hasOwn(next,k) || !(k==='budgetAmount'||k==='subFee'?validAmount(k,v):
			k==='thinkingCustom'?validThinkingCustom(v):
			options.choices[k]?options.choices[k].includes(v):typeof v==='boolean')) throw Error();
		next[k]=v;
	}
	if (!applied) throw Error();
	for (const [amount,unit] of Object.entries(amountUnits)) {
		if (next[amount] && Object.hasOwn(next,unit) && !Object.hasOwn(fields,unit)) next[unit]=fields[unit]=next.currency;
	}
	if (canAnalyze && ['context','usage','quota'].every(k=>fields[k]===false)) {
		if (!Object.hasOwn(fields,'speed')) next.speed=false;
		if (!next.speed && !Object.hasOwn(fields,'compaction')) next.compaction=false;
		if (!next.speed && !next.compaction && !Object.hasOwn(fields,'modelCache')) next.modelCache=false;
	}
	if (extra && Object.hasOwn(data.speedOptions||{},'speedMode') && !['dynamic','last'].includes(data.speedOptions.speedMode)) throw Error();
	if (extra && !Object.hasOwn(fields,'localStats') && !['context','usage','quota','speed','compaction','modelCache'].some(k=>next[k])) next.localStats=false;
	if (!next.sidebarModel) next.sidebar=false;
	const resetKeys=Object.keys(next).filter(k=>!Object.hasOwn(fields,k) && next[k]!==prefs[k] &&
		!retired.includes(k) && k!=='sidebarMeter' && k!=='sidebarState');
	return {next,resetKeys,resetCount:resetKeys.length,migrated:data.settings.speedMode==='request'};
}
