// Pure encoder. Freeze the returned text for confirmation and save that same string.
// Never expand an incoming object into an export, including the filters or group rows.
function makeExport(d,format,pricing,tr=text=>text) {
  if (format!=='json' && format!=='csv') throw Error('EXPORT_FORMAT');
  if (d.agentStatus==='pending') throw Error('EXPORT_PENDING');
  const number=v=>Number.isFinite(v) && v>=0?v:null;
  const flag=v=>typeof v==='boolean'?v:null;
  const label=v=>typeof v==='string' && v.length>0 && v.length<=128?v:null;
  const date=v=>typeof v==='string' && /^\d{4}-\d\d-\d\d$/.test(v)?v:null;
  // Translate only authored keys and captions. Model, effort and time zone
  // values are literal data, even when they happen to be dictionary keys.
  const localize=record=>Object.fromEntries(Object.entries(record).map(([name,value])=>[tr(name),value]));
  const choice=v=>v==='?'?tr('未知'):v==='' || v==null?tr('全部'):label(v);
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
    冲突数:number(d.conflicts),已排除数:number(d.excluded),缺时间数:number(d.unplaced),未归属轮数:number(d.unassigned),
    省略早期周期数:number(d.omitted),省略分布行数:number(d.groupsOmitted),
    归属口径:tr('唯一普通响应按上报日，整轮按完成日，压缩按检查点日。周一起算，自然月。'),
    计算口径:tr('输出含推理。命中率按可比输入加权。整轮均速按同模型耗时加权，峰值为最快一轮均速。'),
    缺口说明:tr('空值表示缺测、未覆盖、开关关闭或无法归属。省略行不影响合计。')
  };
  if (scope) Object.assign(metadata,{
    子智能体口径:scope,子智能体数:split?number(d.agentCount):null,
    省略子智能体数:split && number(d.agentCount)!=null?number(d.agentCount-d.agents.length):null,
    拆分说明:tr('本会话与子智能体合计组成总用量。序号仅用于本次筛选。各行不可重复相加。整轮、压缩和排除项仅指本会话。'),
    计价说明:tr('仅汇总与拆分行按已计价响应估算 API 标准费用，单位为美元。')
  });
  const meta=localize(metadata);
  function row(kind,x={},cost,ordinal=null) {
    const period=kind==='周期';
    const priced=cost && number(x.count)!=null && cost.count===x.count;
    const input=number(x.input),output=number(x.output);
    return localize({
      类别:tr(kind),周期起日:period?date(x.period):null,已覆盖:period?flag(x.covered):null,
      周期未完整:period?flag(x.partial):null,模型:label(x.model),档位:kind==='模型与档位'?label(x.effort):null,
      ...(scope?{子智能体序号:ordinal,'Token 合计':input!=null && output!=null && Number.isSafeInteger(input+output)?input+output:null,
        已计价响应数:priced?number(cost.priced):null,'API 估算（USD）':priced?number(cost.usd):null}:{}),
      响应数:number(x.count),输入:number(x.input),可比响应数:number(x.comparable),可比输入:number(x.base),
      缓存输入:number(x.cached),未缓存输入:number(x.nonCached),'命中率（%）':number(x.hitPct),
      输出:number(x.output),其中推理:number(x.reasoning),已确认压缩:number(x.compactions),
      整轮样本数:number(x.samples),整轮输出:number(x.speedOutput),'整轮耗时（ms）':number(x.ms),
      '整轮均速（tok/s）':number(x.rate),'整轮峰值（tok/s）':number(x.peak)
    });
  }
  const records=[row('合计',d.total,pricing?.detail),...d.periods.map(x=>row('周期',x)),...d.groups.map(x=>row('模型与档位',x))];
  if (split) {
    records.push(row('本会话',d.primary,pricing?.detailPrimary),row('子智能体合计',d.descendants,pricing?.detailDescendants));
    d.agents.forEach((x,i)=>records.push(row('子智能体',x,pricing?.detailAgents?.[i],i+1)));
  }
  const fields=[...Object.keys(records[0]),...Object.keys(meta)];
  const rows=records.length;
  if (format==='json') return {text:JSON.stringify({...meta,[tr('统计')]:records},null,2)+'\n',fields,rows};

  function cell(v) {
    if (v==null) return '';
    if (typeof v!=='string') return String(v);
    // Quoting alone won't neutralize spreadsheet formulas. Include leading tabs,
    // line breaks, Unicode spacing and invisible formatting marks in this check.
    const value=/^[\s\p{Cf}]*[=+\-@\t\r\n＝＋－＠]/u.test(v)?"'"+v:v;
    return '"'+value.replaceAll('"','""')+'"';
  }
  const line=values=>values.map(cell).join(',');
  const suffix=','+line(Object.values(meta));
  const text='\ufeff'+[line(fields),...records.map(r=>line(Object.values(r))+suffix)].join('\r\n')+'\r\n';
  return {text,fields,rows};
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
			Object.keys(data.compactionOptions).some(k=>!groups.compaction.split(' ').includes(k)||Object.hasOwn(data.settings,k)))) throw Error();
	if (Object.keys(data.extras||{}).some(k=>!options.extensionFields.includes(k) || Object.hasOwn(data.settings,k))) throw Error();
	const next=defaultsForReset();
	if (Object.hasOwn(data,'modelCacheOptions') && (!canAnalyze || !object(data.modelCacheOptions) ||
			Object.keys(data.modelCacheOptions).some(k=>k!=='modelCache'||Object.hasOwn(data.settings,k)))) throw Error();
	const fields={...data.settings,...data.extras,...data.speedOptions,...data.compactionOptions,...data.modelCacheOptions};
	if (!Object.keys(fields).length) throw Error();
	for (const [k,v] of Object.entries(fields)) {
		if (retired.includes(k) || k==='sidebarMeter' || k==='sidebarState') {
			if (typeof v!=='boolean') throw Error();
			continue;
		}
		if (k==='speedMode' && v==='request' && extra && Object.hasOwn(data.settings,k)) {
			next.speedMode='dynamic';
			continue;
		}
		if (!Object.hasOwn(next,k) || !(options.choices[k]?options.choices[k].includes(v):typeof v==='boolean')) throw Error();
		next[k]=v;
	}
	if (canAnalyze && ['context','usage','quota'].every(k=>fields[k]===false)) {
		if (!Object.hasOwn(fields,'speed')) next.speed=false;
		if (!next.speed && !Object.hasOwn(fields,'compaction')) next.compaction=false;
		if (!next.speed && !next.compaction && !Object.hasOwn(fields,'modelCache')) next.modelCache=false;
	}
	if (extra && Object.hasOwn(data.speedOptions||{},'speedMode') && !['dynamic','last'].includes(data.speedOptions.speedMode)) throw Error();
	if (extra && !Object.hasOwn(fields,'localStats') && !['context','usage','quota','speed','compaction','modelCache'].some(k=>next[k])) next.localStats=false;
	if (!next.sidebarModel) next.sidebar=false;
	return {next,migrated:data.settings.speedMode==='request'};
}
