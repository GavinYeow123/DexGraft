// Shared Overview cards and breakdowns.
function summaryCard(parent,key,label,cls='') {
	const box=element(parent,'article','hub-card dg-card'+cls);
	const top=div(box,'hub-label',label);
	if(key)center?.icon(span(top,'hub-mark'),key);
	else center?.currency(top);
	return box;
}
function overviewSum(items) {
	const t={count:0,input:0,total:0,output:0,base:0,cached:0};
	const c={priced:0,usd:0,inputUSD:0,readUSD:0,writeUSD:0,outputUSD:0,long:0,assumed:0,missingUsage:0,missingRate:0};
	const valid=n=>Number.isSafeInteger(n) && n>=0;
	let delta=0,pricedTokens=0,inputsKnown=true;
	for(const row of items) {
		for(const k of ['count','input','total','output']) t[k]+=row[k]??0;
		const cost=row.cost;
		if (!valid(row.input)) inputsKnown=false;
		else if (valid(row.base) && valid(row.cached) && row.cached<=row.base && row.base<=row.input) {
			t.base+=row.base;
			t.cached+=row.cached;
		}
		// Response counts cannot establish token coverage.
		if (!valid(row.total) || !valid(cost?.pricedTokens) || cost.pricedTokens>row.total ||
				cost.pricedTokens>0 && !cost.priced) pricedTokens=null;
		else if (pricedTokens!=null) pricedTokens+=cost.pricedTokens;
		if(!cost)continue;
		for(const k of Object.keys(c)) c[k]+=cost[k]??0;
		if(!cost.priced)continue;
		// Legacy savings can be absent.
		if(!Number.isFinite(cost.cacheDeltaUSD)||cost.cacheDeltaUSD<0)delta=null;
		else if(delta!=null)delta+=cost.cacheDeltaUSD;
	}
	if(!c.priced)c.usd=null;
	const cacheCoverage=inputsKnown && valid(t.input) && t.input>0?100*t.base/t.input:null;
	const tokenCoverage=pricedTokens!=null && valid(t.total) && t.total>0?100*pricedTokens/t.total:null;
	return {...t,...c,pricedTokens,tokenCoverage,cacheCoverage,cacheDeltaUSD:c.priced?delta:null,
		rate:t.base?100*t.cached/t.base:null};
}

function showCacheDelta(box,t,pricing) {
	const amount=priceText(t.cacheDeltaUSD,pricing);
	if(amount==='—')return;
	const line=div(box,'hub-copy hub-cache-delta');
	span(line,null,tr('缓存估算价差'));
	strong(line,null,amount);
	span(line,null,tr('仅对比已计价响应的同档普通输入价，写入费用不变。'));
}

function overviewGroupName(kind,choices,id) {
	const section=kind==='section';
	if(!id)return section?tr('其他或未知分区'):tr('其他或未知项目');
	if(section && id==='s0')return tr('未分区');
	const label=choices.find(p=>p.id===id)?.label;
	if(!label)return section?tr`未命名分区 #${id.slice(1)}`:tr`未命名项目 #${id.slice(1)}`;
	return choices.some(p=>p.id!==id&&p.label===label) || section && label===tr('未分区')?label+' #'+id.slice(1):label;
}

function overviewModels(parent,rows,ms,t,{btn,compact,percentage,pricing,metric,onMetric,onModel,activeModel,
	projects,sections,distribution,onDistribution,activeCount,expandedInfo}) {
	const byModel=new Map([...ms].map(name=>[name,[]]));
	for(const row of rows)byModel.get(row.model||'?').push(row);
	const modelGroups=[...byModel].map(([name,items])=>({name,...overviewSum(items)}));
	function breakdown(rows,key){
		const byId=Map.groupBy(rows,row=>row[key]);
		return [...byId].map(([id,items])=>({id,activeCount:activeCount(items),...overviewSum(items)}));
	}
	const projectGroups=breakdown(projects.rows,'projectId'),sectionGroups=breakdown(sections.rows,'sectionId');
	if(!parent)return {groups:modelGroups,projectGroups,sectionGroups};
	const views=[['models',tr('模型用量'),modelGroups]];
	if(sectionGroups.length)views.push(['sections',tr('分区用量'),sectionGroups,sections,'section']);
	if(projectGroups.length)views.push(['projects',tr('项目分布'),projectGroups,projects,'project']);
	const [current,,items,group,kind]=views.find(([k])=>k===distribution)||views[0];
	const groups=[...items];
	groups.sort((a,b)=>b.total-a.total);
	const colors=new Map(groups.map((g,i)=>[g,'var(--cat-'+(i%6+1)+')']));
	// Never sort export rows in place.
	const cost=pricing && metric==='usd',key=cost?'usd':'total',base=t[key];
	const order=metric==='rate'?'rate':key;
	// Unknown prices sort after zero.
	if(order!=='total')groups.sort((a,b)=>(b[order]??-1)-(a[order]??-1));
	const block=element(parent,'section','hub-block dg-card hub-distribution');
	block.dataset.share=key;
	block.dataset.order=order;
	const hdr=div(block,'hub-label');
	function addTabs(label,choices,action,active,prefix){
		const tabs=div(hdr,'hub-tabs');
		navigateButtons(tabs,label);
		for(const [k,name] of choices){
			const b=btn(tabs,'',name,()=>action(k));
			b.dataset.opt=prefix+k;
			b.ariaPressed=String(active===k);
		}
	}
	if(views.length>1)addTabs(tr('用量分布'),views,onDistribution,current,'distribution-');
	else strong(hdr,null,tr('模型用量'));
	const sort=kind==='section'?tr('分区排序与占比'):group?tr('项目排序与占比'):tr('模型排序与占比');
	const metrics=[['total',tr('Token')]];
	if(pricing)metrics.push(['usd',tr('API 估算')]);
	metrics.push(['rate',tr('命中率')]);
	addTabs(sort,metrics,onMetric,order,'share-');
	const hint=!cost?'':!t.priced?tr('暂无可计价响应'):
		!base?tr('已计价小计为零，暂无占比'):priceCoverage(t)+tr(' · 按已计价小计计算占比');
	const partial=groups.some(g=>g.priced>0 && g.priced<g.count);
	const notes=[hint,order==='rate'&&tr('按命中率排序，占比按 Token 计算。'),pricing && partial && tr('* 仅部分计价')].filter(Boolean);
	if(notes.length) div(block,'hub-copy',notes.join(' · '));
	const stripe=base>0?div(block,'hub-stripe'):null;
	const tooltip=div(block,'hub-tooltip');
	tooltip.hidden=true;
	tooltip.ariaHidden='true';
	const nodes=new Map();
	let highlighted;
	function highlight(target){
		const id=target?.dataset.model;
		tooltip.hidden=!id;
		if(id){
			tooltip.textContent=target.getAttribute('aria-label');
			const r=boundsOf(target),zoom=panel.currentCSSZoom||1;
			const above=r.top-boundsOf(tooltip).height-6*zoom;
			const limit=Math.max(boundsOf(hdr).bottom,boundsOf(panel.querySelector('.hub-head')).bottom);
			const top=above>=limit?above:r.bottom+6*zoom;
			tooltip.style.top=(top-boundsOf(block).top)/zoom-block.clientTop+'px';
		}
		if(id===highlighted)return;
		for(const node of nodes.get(highlighted)||[])node.classList.remove('hub-highlight');
		for(const node of nodes.get(id)||[])node.classList.add('hub-highlight');
		block.classList.toggle('hub-highlighting',!!id);
		highlighted=id;
	}
	function connect(node,id,tip){
		if(!nodes.has(id))nodes.set(id,[]);
		nodes.get(id).push(node);
		node.dataset.model=id;
		node.ariaLabel=tip;
		node.onpointerenter=node.onfocus=()=>highlight(node);
		node.onpointerleave=()=>highlight(root.activeElement);
		node.onblur=()=>highlight(block.querySelector('[data-model]:hover'));
	}
	for(const g of groups) {
		const id=group?g.id||'?':g.name;
		const name=group?overviewGroupName(kind,group.choices,g.id):g.name==='?'?tr('未知模型'):g.name;
		const share=base>0 && g[key]!=null?percentage(100*g[key]/base):'—';
		const portion=tr`${cost?tr('已计价费用'):'Token'}占比 ${share}`;
		const count=tr`${fmt(g.count)} 次响应`;
		const active=group?(Number.isSafeInteger(g.activeCount)?tr`${fmt(g.activeCount)} 个主对话`:tr('活跃主对话')+' —')+' · ':'';
		const rate=tr('命中 ')+percentage(g.rate);
		const coverage=g.cacheCoverage!=null&&g.cacheCoverage<100?
			tr`输入覆盖 ${g.cacheCoverage>=99.95?'<100%':percentage(g.cacheCoverage)}`:'';
		const tip=[name,active+count,tokenCount(g.total),rate,coverage,
			pricing?priceText(g.usd,pricing,true)+(g.priced&&g.priced<g.count?tr(' · 部分'):''):'',portion].filter(Boolean).join(' · ');
		const row=div(block,'hub-group-row');
		const selectable=group?.choose && g.id;
		const apply=target=>group.choose(g.id===group.active?'':g.id,target);
		const b=!group?btn(row,'hub-model','',()=>onModel(g.name)):
			selectable?btn(row,'hub-model hub-project','',()=>apply(b)):div(row,'hub-model hub-project');
		if(group && !selectable){b.tabIndex=0;b.role='group';}
		else b.ariaPressed=String(group?group.active===g.id:activeModel===g.name);
		b.dataset.opt=(kind||'model')+'-'+id;
		connect(b,id,selectable?tr('筛选')+' · '+tip:tip);
		if(stripe && g[key]>0){
			const segment=btn(stripe,'hub-segment','',()=>selectable?apply(segment):group?b.focus():onModel(g.name));
			segment.dataset.opt='segment-'+id;
			segment.dataset.share=share;
			segment.style.flexGrow=String(g[key]/base);
			segment.style.background=colors.get(g);
			connect(segment,id,b.getAttribute('aria-label'));
		}
		element(b,'i').style.background=colors.get(g);
		span(b,'hub-name',name);
		span(b,'hub-sub',active+count);
		span(b,'hub-sub hub-rate',rate+(order==='rate'&&coverage?' · '+coverage:''));
		span(b,'hub-amount',tokenCount(g.total,compact));
		if(pricing) {
			const price=priceText(g.usd,pricing);
			const partial=price!=='—' && g.priced>0 && g.priced<g.count;
			span(b,'hub-model-cost',price+(partial?' *':''));
		}
		strong(b,null,share);
		const detail=[tip,tr('输入 ')+fmt(g.input)+tr(' · 输出 ')+fmt(g.output),
			g.base?tr('缓存输入')+' '+fmt(g.cached)+' / '+tr('可比输入 ')+fmt(g.base):tr('暂无可比输入'),
			pricing && tr('API 估算 · ')+priceCoverage(g)].filter(Boolean).join('\n');
		const opt='group-'+b.dataset.opt;
		const {button}=infoDisclosure(row,row,tr`${name}说明`,detail,{title:'',open:expandedInfo?.has(opt)});
		button.dataset.opt=opt;
	}
	return {groups:modelGroups,projectGroups,sectionGroups};
}
