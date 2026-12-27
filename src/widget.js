(function mount(generation, options) {
'use strict';
const KEY='__codexPowertoolsStage1';
const prior=globalThis[KEY];
// A forced privacy pause must retire the old generation even with a draft.
if (prior?.closing?.() || options.privacy?.reviewed && !options.resume && prior?.holdReload?.()) return 'closing';
const modern=Object.hasOwn(options.defaults,'speed');
const canEstimate=modern && Object.hasOwn(options.defaults,'speedMode');
/* COMPACTION_UI */
const canCompact=canEstimate && Object.hasOwn(options.defaults,'compaction') &&
	typeof createCompaction==='function';
/* INSIGHTS_UI */
const extra=Object.hasOwn(options.defaults,'localStats') && typeof createStats==='function';
/* TASKS_UI */
/* MODEL_CACHE_UI */
const canAnalyze=canCompact && Object.hasOwn(options.defaults,'modelCache') &&
	typeof createModelCache==='function';
const incoming=prior?.preferences?.() || options.settings;
let prefs={...options.defaults,...incoming};
const amountUnits={budgetAmount:'budgetCurrency',subFee:'subFeeCurrency'};
const amountDrafts=new Map();
for (const [amount,unit] of Object.entries(amountUnits))
	if (prefs[amount] && unit in options.defaults && !incoming?.[unit]) prefs[unit]=prefs.currency;
for (const key of ['tasks','taskDone','taskFailed','taskApproval']) {
	if (Object.hasOwn(options.defaults,key)) prefs[key]=false; else delete prefs[key];
}
if (prefs.speedMode==='request') prefs.speedMode='dynamic';
prefs.sidebarState=false;
if (!prefs.sidebarModel) prefs.sidebar=false;
const exportPrefs=()=>Object.fromEntries(Object.keys(options.defaults).map(name=>[name,prefs[name]]));
if ('sidebarMeter' in prefs) prefs.sidebarMeter=false;
let revision=prior?.revision?.() || 0;
let dirty=prior?.dirty?.() || 0;
let saveFailed=prior?.saveFailed?.() || false;
const privacyFailure=options.privacy?.reviewed && !options.resume?prior?.privacyFailure?.():'';
let policy=options.privacy??{reviewed:false,blocked:true,history:false,pricing:false};
const uiLocale=policy.language==='en'?'en':'zh-CN';
const tr=typeof translator==='function'?translator(uiLocale):(s,...a)=>typeof s==='string'?s:String.raw({raw:s},...a);
const active=()=>policy.reviewed && prefs.enabled;
const agentAccess=()=>active() && policy.history && prefs.includeAgents && prefs.usage;
const showSide=()=>active() && policy.history && prefs.sidebar && prefs.sidebarModel;
const seen=prior?.observations?.() || {last:null,switches:0,settings:false,composer:false};
const cycles=prior?.cycles?.() || new Map();
const budgetAlerts=prior?.budgetAlerts?.() || new Map();
const restoreEntry=prior?.focusEntry?.();
prior?.dispose?.();
const HOST='data-pt-stage-one';
const ID=/^(?:local:)?([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i;
const pick=s=>ID.exec(s||'')?.[1]?.toLowerCase()||null;
const pinKey='data-above-composer-conversation-id', sideKey='data-app-action-sidebar-thread-id';
const pin='['+pinKey+']', composer='[data-codex-composer-root]', footer='[data-thread-scroll-footer]';
const fmt=x=>Number.isSafeInteger(x)?x.toLocaleString(uiLocale):'—';
const short=n=>uiLocale==='en'?compactEnglish(n):!Number.isSafeInteger(n)?'—':
	n>=1e8?(n/1e8).toFixed(2)+'亿':n>=10000?(n/10000).toFixed(2)+'万':fmt(n);
const contextPercent=n=>!Number.isFinite(n)?'—':n>0 && n<.05?'<0.1%':Number(n.toFixed(1))+'%';
const occupancy=ctx=>ctx?.capacity>0 && Number.isSafeInteger(ctx.tokens)?100*ctx.tokens/ctx.capacity:ctx?.percent;
// Choose grammatical number from the raw count before localization or abbreviation.
const tokenUnit=n=>uiLocale==='en'?(Math.abs(n)===1?'token':'tokens'):'Token';
const tokenCount=(n,format=fmt)=>format(n)+' '+tokenUnit(n);
const clock=x=>x?new Date(x).toLocaleTimeString(uiLocale,{hour12:false}):'—';
const visible=el=>!!el && !el.closest('[hidden],[inert],[aria-hidden="true"]') &&
	!!el.getClientRects().length && getComputedStyle(el).visibility!=='hidden';
const unique=(root,selector)=>[...root.querySelectorAll(selector)].filter(visible);
const settingsLabel=':is([aria-label="Settings" i],[aria-label="设置"])';
function settingsRoots() {
	const skip='[data-message-id],[data-turn-key],[contenteditable],[data-codex-composer-root],[data-composer]';
	const select=q=>unique(document,q).filter(el=>!el.closest(skip) && el.checkVisibility?.({opacityProperty:true})!==false);
	const named=select('[data-settings-navigation],:is(nav,[role="navigation"])'+settingsLabel+
		',[role="dialog"]'+settingsLabel+' nav');
	if (named.length>1) return named;
	const rows=select('[data-settings-panel-slug]');
	const keys=rows.map(el=>el.getAttribute('data-settings-panel-slug').trim());
	if (keys.includes('') || new Set(keys).size!==keys.length) return [];
	let host=named[0];
	if (!host) {
		// A rail must own the entire set. Never promote a split list to a page wrapper.
		if (rows.length<2) return [];
		const rails=select('nav,aside,[role="navigation"],[role="tablist"]')
			.filter(el=>rows.some(row=>el.contains(row)));
		if (rails.length) {
			const inner=rails.filter(el=>!rails.some(sub=>el!==sub && el.contains(sub)));
			if (inner.length!==1) return [];
			host=inner[0];
		} else {
			// Unlabelled legacy lists are supported only for direct sibling controls.
			const owners=new Set(rows.map(row=>row.parentElement));
			if (owners.size!==1) return [];
			[host]=owners;
			if (!host?.matches('section,div,ul,ol')) return [];
		}
	}
	if (!visible(host) || rows.some(row=>!host.contains(row)) ||
		host.matches('html,body,main,dialog,[role="dialog"],[role="main"],#root,#app') ||
		host.closest('button,a,input,textarea,select,[role="button"],[role="tab"]') ||
		host.querySelector(skip+',textarea')) return [];
	return [host];
}
function nativePane(anchor) {
	if (!modern || !anchor) return null;
	const container=anchor.closest('[role="dialog"],dialog,[data-settings-root]');
	const scope=container || anchor.parentElement;
	if (!scope || scope.matches('html,body,#app,#root')) return null;
	const candidates=unique(scope,'[data-settings-content],[data-settings-panel-content]'+(container?', [role="tabpanel"]':''))
		.filter(el=>!el.contains(anchor) && !anchor.contains(el) &&
			!el.closest('[data-message-id],[contenteditable],[data-composer]'));
	if (candidates.length!==1) return null;
	const r=candidates[0].getBoundingClientRect(), a=anchor.getBoundingClientRect();
	if (r.width<274 || r.height<260 || r.left<0 || r.top<0 || r.right>innerWidth || r.bottom>innerHeight ||
			(r.left<a.right && r.right>a.left && r.top<a.bottom && r.bottom>a.top)) return null;
	return r;
}
// Codex and ChatGPT share the footer. Side chats also reuse the native
// Codex composer, including its thread placement and conversation pin.
const otherChat='[data-chatgpt-conversation-turn],[data-work-side-chat],[data-floating-chat-surface],'+
	'[data-dot-composer],[data-tab-id^="sidechat"],[data-tab-id^="side-chat:"],[data-app-shell-tab-panel-controller="right"]';
const excludedSurface='nav,dialog,[role="dialog"],[role="search"],[data-app-shell-active-page="false"],'+otherChat;
const excludedPane='aside,'+excludedSurface;
const excludedConversation=excludedPane+',[data-chatgpt-composer]';
const markedComposer=editor=>editor.closest(composer) || editor.matches('[data-codex-composer="true"]');
const conversationScope=editor=>editor.closest('[data-request-input-activity-root]') ||
	editor.closest('[data-app-shell-active-page],[data-app-shell-main-pane],main,[role="main"]') || document.body;
const turnMarkers=['data-turn-key','data-turn-transcript','data-local-conversation-user-anchor','data-local-conversation-final-assistant'];
const turnSelector=turnMarkers.map(name=>'['+name+']').join(',');
function hasConversationContent(editor) {
	// Look only for rendered rows in this timeline. A UUID, a draft or a
	// snapshot from the last reading alone cannot establish a nonempty chat.
	if (!markedComposer(editor)) return false;
	const scope=conversationScope(editor);
	for (const turn of scope.querySelectorAll(turnSelector)) {
		if (turn.matches(':empty') || turn.closest(excludedConversation+','+composer+','+footer+',[contenteditable],[data-composer]') ||
			turn.querySelector('[data-chatgpt-conversation-turn]')) continue;
		if (visible(turn) && turn.getBoundingClientRect().height>0) return true;
	}
	return false;
}
function locate() {
	const settings=settingsRoots();
	if (settings.length===1) return {kind:'settings',anchor:settings[0],id:null};
	if (settings.length>1) return {};
	if (document.querySelector('[role="dialog"][aria-modal="true"]:not([hidden])')) return {};
	const routes=[location.pathname,location.hash.slice(1).split('?')[0]];
	// An explicit ChatGPT route is an intentional pause. A missing editor,
	// an ambiguous page or an arbitrary dialog is still an unknown surface.
	if (routes.some(route=>/^\/(?:chatgpt|(?:g\/[^/]+\/)?c)(?:\/|$)/i.test(route))) return {chatGPT:true};
	const editors=unique(document,'[contenteditable="true"],textarea,[role="textbox"][contenteditable="plaintext-only"]')
		.filter(e=>!e.closest(excludedPane+',[data-message-id],[data-turn-key]') &&
			(e.isContentEditable || e.tagName==='TEXTAREA') && !e.disabled && !e.readOnly);
	// Some desktop views keep the local shell URL on both workspaces. A
	// single explicitly marked main editor is sufficient to pause, never bind.
	if (editors.length===1 && editors[0].closest('[data-chatgpt-composer]')) return {chatGPT:true};
	const boxes=footer+','+composer+',[data-composer],[data-testid="composer"]';
	const candidates=editors.filter(e=>!e.closest('[data-chatgpt-composer]') && e.getBoundingClientRect().width && e.getBoundingClientRect().height &&
		(e.closest(boxes) || e.closest('form') && (e.closest(pin) || e.id==='prompt-textarea')));
	// A request card may supply its own textarea next to the real editor.
	// Only discard the card input when a separate marked main composer exists.
	const requestCard='[class~="@container/request-card"],[data-request-input-card]';
	const main=candidates.filter(e=>!e.closest(requestCard));
	const editor=main.length===1 && markedComposer(main[0]) && candidates.every(e=>{
		if (e===main[0]) return true;
		const card=e.closest(requestCard), foot=main[0].closest(footer);
		const owner=e.closest(composer);
		return card && foot && card.closest(footer)===foot && conversationScope(e)===conversationScope(main[0]) &&
			(!owner || owner===main[0].closest(composer)) && !card.querySelector(pin) &&
			!card.contains(main[0]) && !card.closest('[data-agent-thread-id],[data-subagent],[data-subagent-thread-id]') &&
			visible(card.querySelector('[data-request-input-dismiss]'));
	})?main[0]:candidates.length===1?candidates[0]:null;
	if (!editor) return {};
	const anchor=editor.closest(boxes+',form');
	if (anchor.isContentEditable) return {};
	const owner=editor.closest(composer), foot=editor.closest(footer);
	const local=foot || owner || anchor;
	const pins=new Set([...local.querySelectorAll(pin)].filter(p=>{
		const root=p.closest(composer);
		return (!root || root===owner) && p.closest(footer)===foot &&
			!p.closest('[contenteditable],[data-message-id],[data-turn-key],aside,nav') &&
			(p===owner || visible(p.parentElement));
	}));
	const parent=editor.closest(pin);
	if (parent && !parent.matches('body,html,#root,#app') && visible(parent)) pins.add(parent);
	const active=unique(document,'['+sideKey+']:is([aria-current=page],[aria-current=true],[aria-selected=true])')
		.filter(e=>!e.closest('[contenteditable],[data-message-id],[data-turn-key]'));
	const ids=new Set();
	let source='none', bad=false, provisionalSidebar=false;
	// Keep the sidebar usable on Home, even if the old thread is still selected.
	const home=!!editor.closest('[data-composer-placement="home"]');
	let pending=home;
	function hint(raw,from) {
		const key=pick(raw);
		if (key) {
			if (!ids.size) source=from;
			ids.add(key);
		} else if (/^(?:local:)?client-new-thread:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(raw)) {
			if (from==='sidebar') provisionalSidebar=true;
			else pending=true;
		} else bad=true;
	}
	for (const p of pins) hint(p.getAttribute(pinKey),'composer');
	for (const a of active) hint(a.getAttribute(sideKey),'sidebar');
	for (const r of routes) {
		const hit=/^\/(?:local|thread|conversation)\/(.*)$/i.exec(r);
		if (hit) hint(hit[1].replace(/\/$/,''),'url');
		if (/^\/(?:remote|cloud|ssh)(?:\/|$)/i.test(r)) bad=true;
	}
	const sessionState=ids.size>1?'conflict':bad?'unsupported':
		pending || !ids.size || provisionalSidebar && source!=='composer'?'waiting':'identified';
	const id=sessionState==='identified'?[...ids][0]:null;
	const localHome=home && sessionState==='waiting' && (!!owner || editor.matches('[data-codex-composer="true"]'));
	return {kind:'composer',anchor,editor,id,home:localHome,hasContent:!!id && hasConversationContent(editor),
		session:{activeComposerFound:true,scopedPinCount:pins.size,
			provisionalSidebar,sessionSource:id?source:'none',sessionState,
			sessionReason:id?'local':sessionState==='waiting' && (pending || provisionalSidebar)?'provisional':sessionState}};
}
const host=document.createElement('div');
host.lang=uiLocale;
host.setAttribute(HOST,'');
const root=host.attachShadow({mode:'open'});
const sheet=new CSSStyleSheet();
sheet.replaceSync(options.css);
root.adoptedStyleSheets=[sheet];
// Auxiliary surfaces outlive the composer. Adopt just its palette, never the widget's layout.
let paletteSheet;
function auxTheme(el,anchor) {
	const rgb=getComputedStyle(anchor).color.match(/\d+/g)?.slice(0,3).map(Number);
	el.toggleAttribute('data-pt-dark',!!rgb && rgb[0]+rgb[1]+rgb[2]>400);
	if(el.dataset.accent!==prefs.accentTheme)el.dataset.accent=prefs.accentTheme;
}
function auxShadow(el,anchor,css) {
	if(!paletteSheet){
		paletteSheet=new CSSStyleSheet();
		paletteSheet.replaceSync([...sheet.cssRules].find(r=>r.name==='tokens')?.cssText||'');
	}
	auxTheme(el,anchor);
	const shadow=el.attachShadow({mode:'open'}),skin=new CSSStyleSheet();
	skin.replaceSync(css);
	shadow.adoptedStyleSheets=[paletteSheet,skin];
	return shadow;
}
function svgElement(parent,tag,attrs={}) {
	const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
	for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
	parent.append(node);
	return node;
}
function element(parent,tag,cls,text) {
	const el=document.createElement(tag);
	if (tag==='button') el.type='button';
	if (cls) el.className=cls;
	if (text) el.textContent=text;
	parent.append(el);
	return el;
}
const wrap=element(root,'section');
const entry=element(element(wrap,'div','row'),'button','entry');
const row=entry.parentElement;
const speedButton=element(row,'button','speed-button');
speedButton.id='pt-speed';
const gauge=element(speedButton,'span','gauge');
gauge.setAttribute('aria-hidden','true');
const speedLabel=element(speedButton,'span','speed-label');
const measureText=element(root,'span','measure-text');
measureText.setAttribute('aria-hidden','true');
const triggers=[entry,speedButton];
let target=entry, hovered=null, view='overview';
entry.id='pt-context-ring';
const ring=element(entry,'span','ring');
ring.setAttribute('aria-hidden','true');
const percentLabel=element(entry,'span','context-percent');
const measurePercent=element(root,'span','measure-text');
for (const el of [percentLabel,measurePercent]) {
	el.setAttribute('aria-hidden','true');
	el.dataset.reserve='99.9%';
}
const hover=element(root,'div','ring-hint');
hover.setAttribute('popover','manual');
hover.setAttribute('role','tooltip');
let hoverDelay;
const label=element(entry,'span','label');
element(entry,'span','chevron').setAttribute('aria-hidden','true');
const panel=element(wrap,'div','panel');
// Bubble inside the widget first so search navigation and native editing still work.
for(const type of ['paste','copy','cut','beforeinput','input','keydown','keyup','keypress'])
	root.addEventListener(type,e=>{if(e.target.matches?.('input,select,textarea'))e.stopPropagation();});
panel.id='pt-details';
for (const button of triggers) button.setAttribute('aria-controls',panel.id);
panel.setAttribute('role','dialog');
panel.setAttribute('aria-label','DexGraft');
panel.tabIndex=-1;
const content=element(panel,'div','content');
const summary=element(content,'strong','context-summary');
const heading=element(content,'div','heading');
const details=element(heading,'p');
const configure=element(heading,'button','configure',tr('设置'));
const nav=element(content,'div','detail-nav');
const overviewTab=element(nav,'button','overview-tab',tr('概览'));
const speedTab=element(nav,'button','speed-tab',canEstimate?tr('速度'):tr('上轮均速'));
const quotaTab=element(nav,'button','quota-tab',tr('额度'));
const speedDetails=element(content,'div','speed-details');
const meter=element(content,'div','meter');
const contextFill=element(meter,'div');
const remaining=element(content,'div','context-remaining');
const hint=element(content,'p','hint');
panel.addEventListener('toggle',e=>{
	if (e.target.tagName==='DETAILS' && kind==='composer' && panel.matches(':popover-open')) placePopup(panel);
},true);
const limits=element(content,'div','limits');
const settings=element(panel,'section','prefs');
const settingsHeader=element(settings,'div','heading');
element(settingsHeader,'strong',null,tr('DexGraft 设置'));
const back=element(settingsHeader,'button','configure',tr('返回'));
const controls=new Map();
const preferenceStatus=element(settings,'p','save-state');
const retrySave=element(settingsHeader,'button','dg-retry-save',tr('重试'));
retrySave.hidden=true;
retrySave.onclick=retryPreferences;
let savedTimer;
function preferenceReceipt() {
	const head=settings.querySelector('.pt-options-head');
	if(head){
		if(saveFailed || options.blocked)settingsHeader.insertBefore(preferenceStatus,retrySave);
		else if(preferenceStatus.parentElement!==head)head.firstChild.after(preferenceStatus);
	}
	retrySave.hidden=!saveFailed;
	preferenceStatus.hidden=!saveFailed && ['privacy','updates','chats'].includes(category);
	design?.speedSaveState?.(saveFailed);
}
function requestPreferenceSave() {
	clearTimeout(savedTimer);
	dirty=++revision;
	saveFailed=false;
	preferenceStatus.textContent=tr('正在保存…');
	preferenceReceipt();
}
function retryPreferences(e) {
	if(!e.isTrusted || !alive || !saveFailed || dirty || command || options.blocked || panel.hidden ||
		document.hidden || hostModal() || !panel.contains(e.currentTarget) || e.currentTarget.disabled ||
		!e.currentTarget.checkVisibility({opacityProperty:true,visibilityProperty:true})) return;
	requestPreferenceSave();
	notifyRunner();
}
preferenceStatus.setAttribute('role','status');
const categories=element(settings,'div','categories');
const categoryHelp=element(settings,'p','hint');
categories.hidden=categoryHelp.hidden=!modern;
const safety=element(settings,'div','safety');
const diagnostics=element(safety,'details','pt-diagnostics');
element(diagnostics,'summary',null,tr('版本与诊断'));
const compatibility=element(diagnostics,'p','hint');
const diagnosis=element(diagnostics,'p','hint');
const refresh=element(safety,'button','pt-reload',tr('热重载'));
const remove=element(safety,'button','pt-remove',tr('移除组件'));
const safeButton=element(safety,'button','safe',tr('进入安全模式'));
const safetyHelp=element(safety,'p','hint',tr('移除仅本次生效。退出安全模式请使用维护中心。'));
safetyHelp.hidden=true;
const canThink=typeof createThinking==='function' && Object.hasOwn(options.defaults,'playfulThinking');
const thinkingFields=['playfulThinking','thinkingLanguage','thinkingInterval','thinkingMode','thinkingCustom'];
const optionGroups={
	common:[
		[tr('总开关'),['enabled','hotkeys']],
		[tr('核心监控'),['context','usage','compaction','speed','modelCache']],
		[tr('概览与额度'),['localStats','quota','quotaHistory']],
		[tr('子智能体与侧栏'),['includeAgents','agentLive','sidebar','sidebarContext']]
	],
	display:[
		[tr('外观与密度'),['indicatorTone','density','accentTheme']],
		[tr('上下文圆环'),['ringSize','palette','warn','critical']],
		[tr('速度与费用'),['speedMode','currency','priceUpdates','subFee','subFeeCurrency']],
		[tr('高级'),['scope','position'],true]
	],
	alerts:[
		[tr('上下文与额度'),['compactAlert','compactAt','lowAlert','lowAt','resetAlert','paceAlert']],
		[tr('费用预算'),['budgetEnabled','budgetPeriod','budgetAmount','budgetCurrency']],
		[tr('长轮次'),['turnDoneAlert','turnDoneMinSec','turnDoneSound']]
	]
};
const groupFields=key=>optionGroups[key].flatMap(([,names])=>names);
const modules={
	common:[tr('功能'),groupFields('common'),''],
	display:[tr('显示'),groupFields('display'),''],
	alerts:[tr('提醒'),groupFields('alerts'),''],
	...(options.chatLimits?{chats:[tr('对话'),[],'']}:{}),
	...(canThink || 'keke' in options.defaults?{thinking:[tr('个性化'),['keke','kekeSize','kekeReduced',...thinkingFields],'']}:{}),
	...(options.privacy&&typeof createPrivacyUI==='function'?{privacy:[tr('隐私与数据'),[],'']}:{}),
	config:[tr('维护'),[],tr('导出不含用量和会话正文。自定义词、预算和月费可能留在剪贴板或文件中。')]
};
if(options.releases&&typeof createReleaseUI==='function') modules.updates=[tr('关于与更新'),[],''];
let category='common';
const restore=element(settings,'div','pt-restore');
const reset=element(restore,'button','pt-reset-all',tr('重置 DexGraft 偏好'));
const resetHelp=element(restore,'p','hint',tr('重置保留隐私、更新和 Codex 对话设置。'));
resetHelp.hidden=true;
const transfer=element(settings,'div','transfer');
restore.hidden=transfer.hidden=true;
const exportButton=element(transfer,'button','export',tr('保存 JSON 文件'));
const importToggle=element(transfer,'button','pt-import-toggle',tr('导入偏好'));
const jsonBox=element(transfer,'textarea');
jsonBox.id='pt-import-json';
importToggle.setAttribute('aria-controls',jsonBox.id);
jsonBox.setAttribute('aria-label',tr('DexGraft 设置 JSON'));
jsonBox.placeholder=tr('粘贴偏好 JSON');
jsonBox.spellcheck=false;
jsonBox.maxLength=8192;
const importButton=element(transfer,'button','import',tr('检查导入'));
const preview=element(transfer,'div','hint');
preview.setAttribute('role','status');
let pendingImport=null;
const retired=['quotaIcon','tasks','taskDone','taskFailed','taskApproval'];
function defaultsForReset() {
	const next={...options.defaults};
	for (const k of [...retired,'sidebarMeter','sidebarState']) if (Object.hasOwn(next,k)) next[k]=false;
	return next;
}
function discardImport() {
	pendingImport=null;
	importButton.textContent=tr('检查导入');
	preview.textContent='';
}
function showImport(open) {
	discardImport();
	importToggle.setAttribute('aria-expanded',String(open));
	jsonBox.hidden=importButton.hidden=!open;
	if(open)jsonBox.focus();
}
showImport(false);
jsonBox.oninput=discardImport;
const transferAllowed=button=>alive && modern && !options.blocked && editing && category==='config' &&
	!document.hidden && button.checkVisibility() && !hostModal() && !api.closing();
importToggle.onclick=e=>{
	if(e.isTrusted && transferAllowed(importToggle))showImport(jsonBox.hidden);
};
function manualCopy(text) {
	showImport(true);
	jsonBox.value=text;
	jsonBox.select();
	preview.textContent=tr('已选中当前偏好，可按 Ctrl+C 复制保存。');
}
function sharePreferences(){
	const data={version:1,settings:exportPrefs()};
	for (const k of retired) delete data.settings[k];
	if (canAnalyze) {
		data.modelCacheOptions={modelCache:data.settings.modelCache};
		delete data.settings.modelCache;
	}
	return JSON.stringify(data,null,2);
}
const preferenceFile=typeof createExporter==='function'?createExporter():null;
exportButton.onclick=e=>{
	if (!e.isTrusted || !transferAllowed(exportButton)) return;
	discardImport();
	const text=sharePreferences();
	if(preferenceFile?.save('json','preferences',text))preview.textContent=tr('已请求下载偏好文件。');
	else manualCopy(text);
};
const preferenceLabel=k=>controls.get(k)?.getAttribute('aria-label') || controls.get(k)?.previousElementSibling.firstChild?.textContent || ({style:tr('上报标签'),sidebarModel:tr('侧栏模型'),overviewPeriod:tr('概览时段'),
	hotkeys:tr('页面内快捷键'),budgetEnabled:tr('预算提醒'),budgetPeriod:tr('预算周期'),budgetAmount:tr('预算金额'),
	subFee:tr('月订阅费'),turnDoneAlert:tr('长轮次提醒'),turnDoneMinSec:tr('提醒时长下限（秒）'),
	turnDoneSound:tr('提醒音'),sidebarContext:tr('侧栏上下文摘要')})[k] || k;
function preferenceValue(k,v){
	if(typeof v==='boolean')return v?tr('开'):tr('关');
	if(k==='thinkingCustom')return tr`${v.length} 字符`;
	if(k==='style')return v==='compact'?tr('紧凑'):tr('完整');
	if(k==='overviewPeriod')return ({today:tr('今天'),yesterday:tr('昨天'),week:tr('本周'),month:tr('本月'),
		'3':tr('近 3 天'),'7':tr('近 7 天'),'30':tr('近 30 天'),'24h':tr('最近 24 小时')})[v]||v;
	return Array.from(controls.get(k)?.options||[]).find(o=>o.value===v)?.textContent||v||'—';
}
function preferenceTable(parent,changes,next,resetKeys){
	if(!changes.length)return;
	const table=element(parent,'table','dg-import'),columns=element(table,'tr');
	for(const text of [tr('偏好项'),resetKeys?tr('原值'):tr('当前值'),resetKeys?tr('新值'):tr('默认值')])
		element(columns,'th',null,text).scope='col';
	for(const k of changes){
		const row=element(table,'tr');
		const name=element(row,'th',null,preferenceLabel(k));
		row.dataset.key=k;
		name.scope='row';
		if(resetKeys?.includes(k))element(name,'small',null,tr('未提供，按默认规则重置'));
		if(!resetKeys && prefs[k]===next[k])element(name,'small',null,tr('配对显示'));
		for(const v of [prefs[k],next[k]]){
			const cell=element(row,'td',null,preferenceValue(k,v));
			if(!resetKeys && k==='thinkingCustom' && v){
				const button=element(cell,'button',null,tr('查看词库')),text=element(cell,'div');
				button.ariaExpanded='false';
				button.onclick=e=>{
					if(!e.isTrusted || document.hidden || !button.checkVisibility() || hostModal())return;
					text.textContent=text.textContent?'':v;
					button.ariaExpanded=String(!!text.textContent);
					button.textContent=text.textContent?tr('收起词库'):tr('查看词库');
				};
			}
		}
	}
}
importButton.onclick=e=>{
	if (!e.isTrusted || !transferAllowed(importButton) || typeof parseImport!=='function') return;
	try {
		const {next,migrated,resetCount,resetKeys=[]}=parseImport(jsonBox.value);
		if (pendingImport===JSON.stringify(next)) {
			prefs=next;
			amountDrafts.clear();
			syncWords?.(true);
			changed();
			discardImport();
			preview.textContent=tr('已应用导入的偏好。');
			return;
		}
		pendingImport=JSON.stringify(next);
		const changes=Object.keys(next).filter(k=>next[k]!==prefs[k]);
		preview.textContent=(migrated?tr('最近请求模式将改为动态估速。'):'')+(resetCount?tr`缺少的 ${resetCount} 项将按默认规则重置。`:'')+
			(changes.length?tr`将更改 ${changes.length} 项`:tr('与当前偏好相同。'));
		preferenceTable(preview,changes,next,resetKeys);
		importButton.textContent=tr('确认导入');
	} catch {
		discardImport();
		preview.textContent=tr('格式、版本或字段无效。当前偏好保持不变。');
	}
};
for (const [key,[name]] of Object.entries(modules)) {
	const button=element(categories,'button',null,name);
	button.dataset.module=key;
	button.onclick=e=>{
		const openUpdates=e.isTrusted && key==='updates' && category!==key;
		category=key;
		discardImport();
		syncControls();
		if (openUpdates) design?.updates?.opened();
		if (kind==='composer') placePopup(panel);
	};
}
let alive=true, kind=null, id=null, value=null, command=null, timer=0, observer, lease;
let lastBeat=Date.now(), mounts=0, pending=false, editing=false;
let epoch=prior?.epoch?.() || 0, session={}, editorNode, composerHasContent=false;
let localHome=false,chatGPT=false;
const ttl=20000;
let observedSurface=null, observedControls=[], layoutFrame=0;
const resize=new ResizeObserver(scheduleLayout);
const pickerAttrs=['data-approval-mode','data-permission-mode','aria-label','title','data-testid','aria-haspopup'];
function composerSurface(editor,anchor) {
	const input=editor.getBoundingClientRect();
	let fallback=editor;
	for (let node=editor; node && anchor.contains(node); node=node.parentElement) {
		const bounds=node.getBoundingClientRect();
		if (!bounds.width || bounds.width<input.width-1) continue;
		const style=getComputedStyle(node);
		const frame=parseFloat(style.borderTopLeftRadius)>=6 &&
			(parseFloat(style.borderTopWidth)>0 || style.backgroundColor!=='rgba(0, 0, 0, 0)' || style.boxShadow!=='none');
		if (frame || (node.hasAttribute('data-codex-composer-root') && bounds.width<=input.width+120)) return node;
		if (bounds.width-input.width<=48) fallback=node;
	}
	return fallback;
}
let dock=null;
function approvalSlot(editor,anchor,surface) {
	const scope=anchor;
	const input=editor.getBoundingClientRect();
	const control='[data-approval-mode],[data-permission-mode],button,[role="button"],[role="combobox"],[aria-haspopup],a[href],select,input,[data-testid*="approval" i],[data-testid*="permission" i]';
	const controls=[...scope.querySelectorAll(control)].filter(el=>
		!editor.contains(el) && !el.contains(editor) &&
		!el.closest('[contenteditable],[data-message-id],[data-turn-key],[role="menu"],[role="dialog"]') &&
		visible(el) && el.getBoundingClientRect().top>=input.bottom-10);
	const approval=/请求批准|帮我批准|交给我批准|帮我审批|自动审查|审批模式|默认权限|完全\s*访问(?:权限)?|(?:ask for|request) approval|approve for me|auto[- ]review|approval mode|default permissions|full access/i;
	// A stable action id takes precedence over localized labels. For an unknown
	// language require a single menu at the end of the leading toolbar group.
	const stable=controls.filter(el=>el.matches('[data-testid*="approval" i],[data-testid*="permission" i],[data-approval-mode],[data-permission-mode]'));
	const matches=stable.length?stable:controls.filter(el=>
		approval.test(el.getAttribute('aria-label')||'') || approval.test(el.title) || approval.test(el.textContent));
	if (!matches.length) {
		const menus=controls.filter(el=>el.matches('[aria-haspopup="menu"],[aria-haspopup="listbox"],[role=combobox]') &&
			!el.matches('[type=submit],[disabled],[aria-disabled=true]') && !el.closest('aside,nav'));
		for (const el of menus) {
			const rect=el.getBoundingClientRect();
			// The picker can have its own wrapper. Only compare peers in the same visual row.
			const row=controls.filter(other=>!other.contains(el) && !el.contains(other) &&
				Math.abs(other.getBoundingClientRect().bottom-rect.bottom)<8);
			if (row.length<2 ||
				!row.some(b=>b.getBoundingClientRect().left>=rect.right+32)) continue;
			if (row.some(b=>b.getBoundingClientRect().left>=rect.right && b.getBoundingClientRect().left<rect.right+32)) continue;
			matches.push(el);
		}
	}
	if (!matches.length) {
		for (const el of scope.querySelectorAll('span,div')) {
			if (el.childElementCount || el.closest('[contenteditable],[data-message-id],[data-turn-key],[role="dialog"]')) continue;
			if (el.getBoundingClientRect().top<input.bottom-10 || !visible(el)) continue;
			if (approval.test(el.textContent.trim())) matches.push(el);
		}
	}
	const candidates=matches.filter(el=>!matches.some(parent=>el!==parent && parent.contains(el)));
	if (candidates.length!==1) return null;
	const button=candidates[0];
	const rect=button.getBoundingClientRect();
	const frame=surface.getBoundingClientRect();
	const scale=rect.height/(button.offsetHeight || rect.height);
	const size=28*scale;
	let right=Math.min(innerWidth,frame.right)-3;
	const left=rect.right+4*scale, top=rect.top+(rect.height-size)/2;
	if (!size || left+size>Math.min(innerWidth,frame.right)-3 || top<0 || top+size>innerHeight) return null;
	for (const el of controls) {
		if (el.contains(button) || button.contains(el)) continue;
		const other=el.getBoundingClientRect();
		if (other.left<left+size+2 && other.right>left && other.top<top+size && other.bottom>top) return null;
		if (other.left>=left && other.top<top+size && other.bottom>top) right=Math.min(right,other.left-3*scale);
	}
	let parent=surface!==editor && surface.contains(button)?surface:scope;
	for (let node=button.parentElement;node && node!==parent;node=node.parentElement) {
		if (!node.contains(editor)) continue;
		const style=getComputedStyle(node);
		if (style.position!=='static' && style.zIndex!=='auto') {
			parent=node;
			break;
		}
	}
	return {button,scope:parent,space:(right-left)/scale,controls};
}
function fitButtons(space) {
	const hasSpeed=active() && modern && prefs.speed;
	entry.hidden=hasSpeed && !prefs.context;
	let used=entry.hidden?0:28;
	const readoutWidth=used && percentLabel.textContent?measurePercent.offsetWidth+5:0;
	// Reserve both actions before adding either label. More room must never hide an action.
	const second=used?30:28;
	speedButton.hidden=!hasSpeed || space<used+second;
	percentLabel.hidden=!readoutWidth || used+readoutWidth+(speedButton.hidden?0:second)>space;
	if (!percentLabel.hidden) used+=readoutWidth;
	entry.style.setProperty('--pt-entry-width',used+'px');
	if (!speedButton.hidden) {
		used+=second;
		const extra=measureText.offsetWidth+4;
		speedButton.classList.toggle('compact',used+extra>space);
		if (used+extra<=space) used+=extra;
	}
	host.style.setProperty('--pt-width',used+'px');
	const speedOpen=!panel.hidden && view==='speed' && !editing && !center?.opened();
	if (target.hidden || speedOpen && target!==(speedButton.hidden?entry:speedButton)) {
		target=speedOpen && !speedButton.hidden?speedButton:triggers.find(el=>!el.hidden) || entry;
		for (const b of triggers) b.setAttribute('aria-expanded',String(!panel.hidden && b===target));
	}
	if (hovered?.hidden) hideHover();
}
function moveHost(property,delta,scale) {
	if (Math.abs(delta)<0.1) return;
	const previous=parseFloat(host.style.getPropertyValue(property)) || 0;
	host.style.setProperty(property,previous+delta/scale+'px');
}
function placeComposer(next) {
	const surface=composerSurface(next.editor,next.anchor);
	const slot=approvalSlot(next.editor,next.anchor,surface);
	const parent=slot?slot.scope:next.anchor.parentElement;
	const controls=slot?.controls || [];
	const changed=dock!==slot?.button || observedSurface!==surface || host.parentElement!==parent ||
		controls.length!==observedControls.length || controls.some((el,i)=>el!==observedControls[i]);
	dock=slot?.button;
	host.toggleAttribute('data-pt-inline',!!slot);
	if (changed) {
		host.style.removeProperty('--pt-x');
		host.style.removeProperty('--pt-y');
	}
	if (slot) {
		if (host.parentElement!==parent) { parent.append(host); mounts++; }
	} else if (host.nextElementSibling!==next.anchor) {
		next.anchor.before(host);
		mounts++;
	}
	const wasHidden=speedButton.hidden;
	if(slot)fitButtons(slot.space);
	if (changed) {
		resize.disconnect();
		observedSurface=surface;
		resize.observe(panel);
		resize.observe(measureText);
		resize.observe(surface);
		resize.observe(next.editor);
		resize.observe(next.anchor);
		if (next.anchor.parentElement) resize.observe(next.anchor.parentElement);
		observedControls=controls;
		for (const control of controls) resize.observe(control);
		if (dock) resize.observe(dock);
		else resize.observe(host);
	}
	const base=host.getBoundingClientRect();
	if (slot && base.height) {
		const button=slot.button.getBoundingClientRect();
		const scale=base.height/28;
		moveHost('--pt-x',button.right+4*scale-base.left,scale);
		moveHost('--pt-y',button.top+(button.height-base.height)/2-base.top,base.height/28);
		wrap.style.removeProperty('margin-left');
		wrap.style.removeProperty('width');
	} else if (!slot && base.width) {
		const field=surface.getBoundingClientRect();
		const left=Math.max(0,base.left,field.left);
		const right=Math.min(document.documentElement.clientWidth,base.right,field.right-partnerGap);
		const scale=base.width/(host.offsetWidth || base.width);
		wrap.style.marginLeft=(left-base.left)/scale+'px';
		const space=Math.max(0,(right-left)/scale);
		wrap.style.width=space+'px';
		fitButtons(space);
	}
	if (wasHidden!==speedButton.hidden && !panel.hidden && panel.dataset.compact==='true') design?.syncMenuButtons?.(true);
	if (!panel.hidden) {
		center?.cover();
		if (panel.hasAttribute('popover') && !panel.matches(':popover-open')) panel.showPopover();
		placePopup(panel);
	}
	if (hover.matches(':popover-open')) placePopup(hover);
	if (notice.matches(':popover-open')) placePopup(notice);
}
function resetDock() {
	dock=null;
	observedControls=[];
	observedSurface=null;
	resize.disconnect();
	host.removeAttribute('data-pt-inline');
	host.style.removeProperty('--pt-x');
	host.style.removeProperty('--pt-y');
	wrap.removeAttribute('style');
}
function placePopup(popup) {
	if (popup===panel && center?.opened()) return center.place();
	if (popup===notice && !panel.hidden && !center?.opened()) {
		const z=popup.currentCSSZoom||1,b=panel.getBoundingClientRect();
		const w=document.documentElement.clientWidth,h=document.documentElement.clientHeight;
		popup.style.maxWidth=Math.min(310,(w-16)/z)+'px';
		popup.style.maxHeight=Math.min(190,(h-16)/z)+'px';
		const pw=popup.offsetWidth*z,ph=popup.offsetHeight*z;
		const x=b.left>=pw+16?b.left-pw-8:b.right+pw+16<=w?b.right+8:8;
		const y=b.top>=ph+16?b.top-ph-8:b.bottom+ph+16<=h?b.bottom+8:8;
		popup.style.left=x/z+'px';
		popup.style.top=y/z+'px';
		return;
	}
	if (popup===notice && center?.opened()) {
		const zoom=popup.currentCSSZoom||1;
		popup.style.maxWidth=Math.min(420,(document.documentElement.clientWidth-24)/zoom)+'px';
		popup.style.left=Math.max(0,(document.documentElement.clientWidth/zoom-popup.offsetWidth)/2)+'px';
		popup.style.top='12px';
		return;
	}
	const rect=(popup===hover && hovered?hovered:target).getBoundingClientRect();
	const width=document.documentElement.clientWidth, height=document.documentElement.clientHeight;
	const zoom=popup.currentCSSZoom || 1, above=rect.top-16, below=height-rect.bottom-16;
	const up=above>=Math.min(320,popup.scrollHeight)*zoom || above>=below;
	const compact=popup===panel && panel.dataset.compact==='true';
	const maxW=popup===hover?310:compact?(view==='quota'?296:356):design?656:604;
	popup.style.maxWidth=Math.min(maxW,Math.max(0,width-16)/zoom)+'px';
	const maxH=popup===panel && design?784:popup===panel && !editing && view==='stats'?720:
		popup===panel && !editing && view==='speed'?680:540;
	popup.style.maxHeight=Math.max(0,Math.min(maxH,(up?above:below)/zoom))+'px';
	// CSS entry transforms affect client rects, but not the final layout box.
	const size={width:popup.offsetWidth*zoom,height:popup.offsetHeight*zoom};
	const start=compact?rect.left:(observedSurface?.getBoundingClientRect().left ?? rect.left);
	const left=popup===hover?rect.left+rect.width/2-size.width/2:start;
	popup.style.left=Math.max(8,Math.min(width-size.width-8,left))/zoom+'px';
	popup.style.top=(up?rect.top-size.height-8:rect.bottom+8)/zoom+'px';
}
function hideHover() {
	hovered=null;
	hover.textContent='';
	clearTimeout(hoverDelay);
	if (hover.matches(':popover-open')) hover.hidePopover();
}
function showHover(e) {
	design?.theme();
	hideHover();
	if (kind!=='composer' || !composerHasContent || !panel.hidden) return;
	hovered=e.currentTarget;
	hover.textContent=hovered.dataset.hint;
	hoverDelay=setTimeout(()=>{
		if (!alive || !panel.hidden || !host.isConnected || !hover.showPopover || !hovered || hovered.hidden) return;
		hover.showPopover();
		placePopup(hover);
	},200);
}
let kbd=0;
function outside(e) {
	kbd=0;
	if (e.isTrusted && !panel.hidden && !center?.opened() && !e.composedPath().includes(host) &&
		!e.composedPath().includes(center?.button())) showPanel(false);
}
let restoringFocus=false;
function focusOutside(e) {
	if (center?.opened() && !panel.hidden && !restoringFocus && !e.composedPath().includes(panel)) {
		// The host can reclaim the composer on a delayed click. Never blur an
		// external dialog, or recursively compete with a second focus guard.
		if (editorFocused() && !hostModal()) {
			restoringFocus=true;
			try { panel.focus({preventScroll:true}); } finally { restoringFocus=false; }
		}
		return;
	}
	if (kind==='settings' && !center?.opened() && panel.matches(':popover-open')) outside(e);
}
for (const type of ['pointerdown','mousedown','pointerup','mouseup','click','dblclick'])
	panel.addEventListener(type,e=>e.stopPropagation());
const segmentSync=new Map();
function segmentOption(control,name,title,choices) {
	const values=Object.keys(choices);
	const group=element(control.parentElement,'div','dg-segments');
	group.setAttribute('role','radiogroup');
	group.setAttribute('aria-label',title);
	control.hidden=true;
	const buttons=Array.from(control.options,option=>element(group,'button',null,option.textContent));
	const n=buttons.length;
	buttons.forEach((button,i)=>{
		button.setAttribute('role','radio');
		button.onclick=button.onkeydown=e=>{
			if (!e.isTrusted || !alive || !editing || document.hidden || options.blocked || control.disabled ||
				button.disabled || !button.checkVisibility({opacityProperty:true,visibilityProperty:true})) return;
			let at=i;
			if (e.type==='keydown') {
				if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
				at={ArrowLeft:(i+n-1)%n,ArrowUp:(i+n-1)%n,ArrowRight:(i+1)%n,ArrowDown:(i+1)%n,Home:0,End:n-1}[e.key];
				if (!Number.isInteger(at)) return;
				e.preventDefault();
				e.stopPropagation();
			}
			buttons[at].focus();
			if (prefs[name]===values[at]) return;
			prefs[name]=values[at];
			changed();
		};
	});
	segmentSync.set(control,()=>{
		const help=control.getAttribute('aria-describedby');
		if (help) group.setAttribute('aria-describedby',help);
		buttons.forEach((button,i)=>{
			const checked=i===control.selectedIndex;
			button.disabled=control.disabled;
			button.tabIndex=checked?0:-1;
			button.setAttribute('aria-checked',String(checked));
		});
	});
}
function option(name,title,choices,ux=false) {
	const segmented=['accentTheme','indicatorTone','density','currency'].includes(name) &&
		typeof createPanelUI==='function' && typeof createContextUI==='function' && options.css?.includes('.dg-segments');
	const row=element(settings,segmented?'div':'label','option');
	settings.insertBefore(row,safety);
	element(row,'span',null,title);
	const control=element(row,choices?'select':'input');
	if(!choices || name==='lowAt')
		row.addEventListener('click',e=>{if(!e.isTrusted||control.disabled)e.preventDefault();},true);
	if (choices) {
		for (const [v,text] of Object.entries(choices)) element(control,'option',null,text).value=v;
	} else {
		control.type='checkbox';
		control.setAttribute('role','switch');
	}
	if (ux) control.dataset.ux=name;
	else control.name=name;
	controls.set(name,control);
	if (segmented) segmentOption(control,name,title,choices);
	control.onchange=e=>{
		if (!e.isTrusted || control.disabled || options.blocked || document.hidden || !control.checkVisibility() ||
			name==='lowAt' && !prefs.lowAlert) { syncControls(); return; }
		prefs[name]=choices?control.value:control.checked;
		if (name==='sidebar') prefs.sidebarModel=prefs.sidebar;
		changed();
	};
}
// Optional UX fields share search, import and resets with core preferences.
function amountOption(name,title) {
	const row=element(settings,'label','option dg-amount');
	const label=element(row,'span',null,title);
	const error=element(label,'span','pt-control-help');
	error.setAttribute('role','status');
	const control=element(row,'input');
	control.dataset.ux=name;
	control.inputMode='decimal';
	control.autocomplete='off';
	control.maxLength=128;
	control.placeholder=tr('留空关闭');
	controls.set(name,control);
	const max=name==='subFee'?10000:100000;
	control.oninput=e=>{
		if (!e.isTrusted || document.hidden || control.disabled || options.blocked ||
			!control.checkVisibility({opacityProperty:true,visibilityProperty:true})) return;
		const ok=validAmount(name,control.value);
		control.setAttribute('aria-invalid',String(!ok));
		error.textContent=ok?'':tr`请输入不超过 ${fmt(max)} 的正数，最多两位小数。未保存。`;
		amountDrafts.set(name,control.value);
		const currency=controls.get(unit);
		if(currency)currency.disabled=!ok;
	};
	const commit=e=>{
		if (!e.isTrusted || document.hidden || options.blocked || control.disabled ||
			!amountDrafts.has(name) || amountDrafts.get(name)!==control.value || !validAmount(name,control.value))return;
		amountDrafts.delete(name);
		if (prefs[name]===control.value)return;
		prefs[name]=control.value;
		changed();
	};
	control.onblur=commit;
	control.onkeydown=e=>{if(e.key==='Enter' && !e.isComposing){e.preventDefault();commit(e);}};
	const unit=amountUnits[name];
	if (options.choices[unit])option(unit,name==='subFee'?tr('月费币种'):tr('预算币种'),{CNY:'CNY · ¥',USD:'USD · $'},true);
}
if ('budgetEnabled' in options.defaults) {
	option('budgetEnabled',tr('估算费用预算提醒'),null,true);
	option('budgetPeriod',tr('预算周期'),{day:tr('每日'),week:tr('每周'),month:tr('每月')},true);
	amountOption('budgetAmount',tr('预算金额'));
	amountOption('subFee',tr('月订阅费参考值（可选）'));
	option('turnDoneAlert',tr('长轮次结束提醒'),null,true);
	option('turnDoneMinSec',tr('最短耗时'),Object.fromEntries(options.choices.turnDoneMinSec.map(n=>[n,n+tr(' 秒')])),true);
	option('turnDoneSound',tr('播放轻提示音'),null,true);
	const row=controls.get('turnDoneSound').parentElement;
	const previewSound=element(row,'button','dg-preview-sound',tr('试听提示音'));
	previewSound.type='button';
	previewSound.onclick=e=>{
		e.preventDefault();
		if (e.isTrusted && alive && active() && !options.blocked && !document.hidden &&
			previewSound.checkVisibility({opacityProperty:true,visibilityProperty:true})) playChime(true);
	};
}
option('enabled',tr('启用统计'));
if ('hotkeys' in options.defaults) option('hotkeys',tr('页面内快捷键'));
if ('keke' in options.defaults) {
	option('keke',tr('会话搭档可可'));
	option('kekeReduced',tr('可可减少动画'));
	if (options.choices.kekeSize)
		option('kekeSize',tr('可可尺寸'),{small:tr('小'),standard:tr('标准'),large:tr('大')});
}
const syncWords=canThink?thinkingOptions():null;
if (options.choices.accentTheme)
	option('accentTheme',tr('强调色'),{blue:tr('经典蓝'),violet:tr('DexGraft 靛紫')});
if (options.choices.indicatorTone) {
	option('indicatorTone',tr('指示器配色'),{semantic:tr('状态色'),muted:tr('静谧灰')});
	option('density',tr('信息密度'),{standard:tr('标准'),compact:tr('紧凑'),comfortable:tr('宽松')});
}
if (options.choices.currency && Object.hasOwn(options.defaults,'currency') && Object.hasOwn(options.defaults,'priceUpdates')) {
	option('currency',tr('API 估算币种'),{CNY:tr('人民币 · CNY'),USD:tr('美元 · USD')});
	option('priceUpdates',tr('联网更新价格与汇率'));
}
option('context',tr('输入框上下文圆环'));
if (modern) option('speed',canEstimate?tr('输出速度 · tok/s'):tr('上轮均速 · tok/s'));
if (canEstimate) option('speedMode',tr('速度显示模式'),{dynamic:tr('动态估速'),...(extra?{history:tr('同模型历史')}:{}),last:tr('仅上轮均速')});
if (canCompact) {
	option('compaction',tr('上下文压缩分析'));
	option('compactAlert',tr('上下文占用提醒'));
	option('compactAt',tr('占用达到'),Object.fromEntries(options.choices.compactAt.map(x=>[x,x+'%'])));
}
if (canAnalyze) option('modelCache',tr('模型切换与缓存分析'));
if (extra) option('localStats',tr('用量概览与明细'));
if ('includeAgents' in options.defaults) option('includeAgents',tr('包含子智能体'));
if ('agentLive' in options.defaults) option('agentLive',tr('子智能体实时状态'));
option('usage',tr('Token 与缓存'));
option('quota',tr('额度窗口'));
if ('quotaHistory' in options.defaults) option('quotaHistory',tr('额度页汇总本机同周期记录'));
option('scope',tr('默认用量视角'),{all:tr('自动（优先本次）'),last:tr('本次'),turn:tr('本轮'),thread:tr('会话')});
option('sidebar',tr('侧栏悬停显示模型与档位'));
if ('sidebarContext' in options.defaults) option('sidebarContext',tr('侧栏悬停显示上下文占用'),null,true);
if (modern) {
	const values=(k,suffix)=>Object.fromEntries(options.choices[k].map(x=>[x,x+suffix]));
	option('ringSize',tr('圆环直径'),values('ringSize',' px'));
	option('palette',tr('圆环配色'),{jade:tr('青绿 · 琥珀 · 红'),blue:tr('蓝 · 橙 · 红'),violet:tr('紫 · 金 · 玫红')});
	option('warn',tr('预警颜色起点'),values('warn','%'));
	option('critical',tr('高占用颜色起点'),values('critical','%'));
	option('position',tr('备用入口位置'),{left:tr('靠左'),right:tr('靠右')});
	option('lowAlert',tr('低额度提醒'));
	option('lowAt',tr('剩余量不高于'),values('lowAt','%'));
	option('resetAlert',tr('到达重置时间时提醒'));
    if ('paceAlert' in options.defaults) option('paceAlert',tr('周额度预计提前耗尽时提醒'));
}
settings.insertBefore(transfer,safety);
settings.insertBefore(restore,safety);
if(options.productVersion)compatibility.append('DexGraft v'+options.productVersion+' · ');
const adapterSummary=element(compatibility,'span',null,tr('适配器')+' v'+options.version+' · ');
compatibility.append((options.build?'Codex '+options.build:tr('隔离测试'))+' · r'+generation);
preferenceStatus.textContent=options.blocked?tr('无法识别配置，已停止读取数据。请检查 .runtime 下的偏好文件。'):
	saveFailed?tr('仅在本窗口生效，保存失败'):dirty?tr('正在保存…'):'';
reset.disabled=!!options.blocked;
const ownerOf=k=>['kekeReduced','kekeSize'].includes(k)?'keke':
	thinkingFields.includes(k) && k!=='playfulThinking'?'playfulThinking':null;
function syncControls() {
	const [,fields,help]=modules[category];
	for (const b of categories.children) b.setAttribute('aria-pressed',String(category===b.dataset.module));
	const compact=canCompact && (prefs.context || prefs.compaction);
	const missing=[canCompact && !compact && tr('上下文圆环或压缩分析'),!prefs.quota && tr('额度窗口')].filter(Boolean);
	const sensitive=prefs.thinkingCustom || prefs.budgetAmount || prefs.subFee;
	categoryHelp.textContent=(category==='config' && !sensitive?'':help)+(category==='alerts' && missing.length?
		tr('请在「功能」开启')+missing.join(tr('或'))+tr('。'):'');
	categoryHelp.hidden=!modern || !categoryHelp.textContent;
	design?.section();
	transfer.hidden=!modern || category!=='config';
	restore.hidden=modern && category!=='config';
	importToggle.disabled=importButton.disabled=exportButton.disabled=jsonBox.disabled=!!options.blocked;
	safety.hidden=modern && category!=='config';
	for (const [name,control] of controls) {
		if (control.inputMode==='decimal') {
			control.parentElement.dataset.unit=(prefs[amountUnits[name]]||prefs.currency)==='CNY'?'¥':'$';
			if(!amountDrafts.has(name)){
				control.removeAttribute('aria-invalid');
				control.previousElementSibling.lastChild.textContent='';
			}
		}
		if (control.type==='checkbox') control.checked=prefs[name];
		else if (name==='thinkingCustom') syncWords();
		else if (!amountDrafts.has(name) && control.value!==prefs[name]) control.value=prefs[name];
		const owner=ownerOf(name),inactive=owner && !prefs[owner];
		const denied=(name==='priceUpdates'?!policy.pricing:['sidebar','sidebarContext','quotaHistory','includeAgents','agentLive'].includes(name)&&!policy.history);
		if(denied) control.checked=false;
		control.parentElement.title=denied?tr('如需启用，请先检查「隐私与数据」'):'';
		control.disabled=denied || !!options.blocked || (!prefs.enabled && name!=='enabled' && !thinkingFields.includes(name)) || (name==='scope' && !prefs.usage) ||
			inactive ||
			(name==='agentLive' && (!prefs.includeAgents || !prefs.usage)) ||
			(name==='sidebarContext' && (!prefs.context || !prefs.sidebar)) ||
			(name==='speedMode' && !prefs.speed) ||
			(['turnDoneSound','turnDoneMinSec'].includes(name) && !prefs.turnDoneAlert) ||
			(name==='budgetCurrency' && controls.get('budgetAmount').ariaInvalid==='true') ||
			(name==='subFeeCurrency' && controls.get('subFee').ariaInvalid==='true') ||
			(['budgetAmount','budgetPeriod','budgetCurrency'].includes(name) && !prefs.budgetEnabled) ||
			(name==='compactAt' && !prefs.compactAlert) || (name==='lowAt' && !prefs.lowAlert) ||
			(name==='quotaHistory' && (!prefs.quota||!prefs.localStats));
		segmentSync.get(control)?.();
		control.parentElement.hidden=modern && (!fields.includes(name) || inactive ||
			category==='alerts' && !control.dataset.ux && !(name.startsWith('compact')?compact:prefs.quota));
	}
	diagnosis.textContent=tr('检测到 ')+seen.switches+tr(' 次会话切换 · ')+(seen.settings?tr('已识别设置入口'):tr('等待设置入口'));
}
const readers=[...modules.common[1],'keke','compactAlert','compactAt'].filter(k=>!['includeAgents','agentLive','hotkeys'].includes(k));
const readKey=()=>JSON.stringify(readers.map(k=>prefs[k]));
let previousReadKey=readKey();
let previousAgents=prefs.includeAgents, previousLive=prefs.agentLive;
function changed() {
	discardImport();
	if (!active() || !prefs.keke) clearCompanion();
	if (!prefs.turnDoneAlert && typeof observeTurn==='function') observeTurn(null);
	if (previousAgents!==prefs.includeAgents) {
		previousAgents=prefs.includeAgents;
		center?.forget();
		localUI?.invalidateScope();
		contextTicket++;
		speedChildrenOpen=false;
		if (value) { delete value.children; delete value.childCount; delete value.childTicket; }
		notifyRunner();
	}
	if (previousLive!==prefs.agentLive || !agentAccess()) {
		previousLive=prefs.agentLive;
		clearAgentStatus();
		notifyRunner();
	}
	const key=readKey();
	if (key!==previousReadKey) {
		previousReadKey=key;
		clearAgentStatus();
		forgetShortcut();
		epoch++;
		value=null;
		clearNotice();
		clearSide();
	}
	requestPreferenceSave();
	design?.requests?.bind();
	syncThinking();
	syncControls();
	draw();
	scheduleLayout();
}
let timingTicket=0,timingRequest=0,clockTick;
function stopClock(){
	document.removeEventListener('visibilitychange',clockVisible);
	clearTimeout(clockTick);
	clockTick=undefined;
}
function closeTiming(){
	stopClock();
	if(timingRequest){timingRequest=0;notifyRunner();}
}
let contextTicket=0,speedChildrenOpen=false,wakeRevision=0;
// A revision also covers gestures between the last pulse and wait registration.
function notifyRunner() {
	wakeRevision++;
	center?.notify();
}
function openAgentSettings() {
	if (!center) return;
	center.open('settings');
	category=policy.history?'common':'privacy';
	syncControls();
	const focus=policy.history?controls.get('includeAgents'):categories.querySelector('[data-module=privacy]');
	focus?.focus();
}
function openAgentWindows() {
	if (!agentAccess() || !prefs.context || !id || kind!=='composer' || !design) return;
	target=entry;
	view='overview';
	showPanel(true,false);
	design.openAgents();
}
function showPanel(open,showSettings=kind==='settings',hub=false) {
	if (!open) forgetShortcut();
	if(open && !policy.reviewed) showSettings=true;
	desk?.close();
	contextTicket++;
	// Passive composer rebinds also close the panel. They are not user read requests.
	if (open && !showSettings && !hub && view==='overview' || speedChildrenOpen || value?.childTicket) notifyRunner();
	speedChildrenOpen=false;
	closeTiming();
	if(typeof rememberSpeed==='function')rememberSpeed(open,hub);
	speedKey='';
	speedDetails.replaceChildren();
	if (value?.childTicket) delete value.children;
	const inPlace=hub && open && panel.matches(':popover-open');
	if (!hub) center?.reset();
	hideHover();
	if (!open || !noticeNavigation) clearNotice();
	if (!inPlace && panel.matches(':popover-open')) panel.hidePopover();
	const pane=!hub && kind==='settings' && open && nativePane(host.parentElement);
	if (hub || kind==='composer' || pane) panel.setAttribute('popover','manual');
	else panel.removeAttribute('popover');
	panel.classList.toggle('native-pane',!!pane);
	cancelConfirm();
	panel.hidden=!open;
	if (!open || hub) localUI?.close?.();
	if (!inPlace) panel.removeAttribute('style');
	if (!open || !showSettings) { showImport(false); jsonBox.value=''; }
	category=policy.reviewed || !modules.privacy?'common':'privacy';
	editing=showSettings;
	amountDrafts.clear();
	design?.reset(inPlace);
	content.hidden=editing;
	settings.hidden=!editing;
	back.hidden=kind==='settings' && !pane;
	back.textContent=kind==='settings'?tr('关闭'):tr('返回');
	for (const trigger of triggers) trigger.setAttribute('aria-expanded',String(open && trigger===target));
	if (editing) syncControls();
	if (open) {
		draw();
		if (hub || kind==='composer' || pane) {
			const rgb=getComputedStyle(host).color.match(/\d+/g)?.slice(0,3).map(Number);
			if (!design) panel.classList.toggle('dark',rgb?.length===3 && rgb[0]+rgb[1]+rgb[2]>400);
			if (hub) center.cover();
			if (!panel.matches(':popover-open')) panel.showPopover();
			if (pane) placeNative(pane);
			else placePopup(panel);
		}
	}
}
function placeNative(box) {
	if (!box) { showPanel(false); return; }
	const zoom=panel.currentCSSZoom || 1;
	for (const key of ['left','top','width','height']) panel.style[key]=box[key]/zoom+'px';
	panel.style.maxHeight='none';
	panel.style.maxWidth='none';
}
const editorFocused=()=>document.activeElement?.matches('textarea,[contenteditable="true"],[contenteditable="plaintext-only"]');
for (const [i,button] of triggers.entries()) {
	button.onpointerdown=e=>{if (editorFocused()) e.preventDefault();};
	button.onclick=e=>{
		e.stopPropagation();
		if (shortcutOrigin && !e.isTrusted) return;
		if (!policy.reviewed && center && panel.hidden) {
			target=button;
			return center.open('settings');
		}
		const open=panel.hidden || target!==button || button===entry && view==='speed' && speedButton.hidden && !overviewTab.hidden;
		if (!open && shortcutOrigin) return closePanel(button);
		target=button; view=['overview','speed'][i];
		showPanel(open,kind==='settings' || !prefs.enabled);
		if (open && !editorFocused()) {
			const first=editing?(back.hidden?controls.get('enabled'):back):configure;
			(kbd && first.checkVisibility()?first:panel).focus({preventScroll:true});
		}
	};
}
for (const button of triggers) {
	button.onpointerenter=button.onfocus=showHover;
	button.onpointerleave=button.onblur=hideHover;
}
for (const [tab,name] of [[overviewTab,'overview'],[speedTab,'speed'],[quotaTab,'quota']]) {
	tab.onclick=()=>{
		view=name; draw();
		if(tab.hidden || !tab.checkVisibility())panel.focus({preventScroll:true});
	};
}
configure.onclick=()=>{ if (center) return center.open('settings'); showPanel(true,true); (kbd?back:panel).focus(); };
back.onclick=()=>{
	if (!policy.reviewed) return showPanel(false);
	if (center?.opened()) return center.back();
	if (kind==='settings') { showPanel(false); entry.focus(); }
	else { showPanel(true,false); (configure.checkVisibility()?configure:panel).focus({preventScroll:true}); }
};
function cycleDialogFocus(e) {
	const stops=[...panel.querySelectorAll('button,input,select,textarea,summary,a[href],[tabindex]')]
		.filter(el=>el.tabIndex>=0 && !el.matches(':disabled') && visible(el) && el.checkVisibility());
	if (notice.matches(':popover-open')) stops.push(...unique(notice,'button:enabled'));
	const current=root.activeElement;
	// Preserve native Tab behavior inside the dialog, including date fields.
	if (stops.includes(current) && current!==(e.shiftKey?stops[0]:stops.at(-1))) return;
	e.preventDefault();
	e.stopPropagation();
	(e.shiftKey?stops.at(-1):stops[0])?.focus();
	if (!stops.length) panel.focus({preventScroll:true});
}
const hostModal=()=>document.querySelector('dialog[open],[aria-modal="true"]:not([hidden])');
const inputControl=n=>n?.isContentEditable || n?.matches?.('input,select,textarea,[role="textbox"],[role="combobox"],[role="searchbox"]');
const editableComposer=editor=>markedComposer(editor) &&
	!editor.closest(':disabled,[aria-disabled="true"],[aria-readonly="true"],button,[role="button"],[role="toolbar"],[role="menu"],[role="combobox"],[role="searchbox"]') &&
	editor.checkVisibility({opacityProperty:true,visibilityProperty:true});
let shortcutOrigin;
function forgetShortcut() {
	shortcutOrigin?.changes?.disconnect();
	shortcutOrigin=null;
}
function rememberComposer(editor) {
	forgetShortcut();
	const saved=shortcutOrigin={editor,id,epoch};
	if (editor.tagName==='TEXTAREA') {
		// Programmatic changes to .value need not dispatch input. Compare only
		// in this renderer while open and never assign a draft back to the host.
		saved.value=editor.value;
		saved.selection=[editor.selectionStart,editor.selectionEnd,editor.selectionDirection];
		return;
	}
	// A live Range follows mutations and loses backward selection direction.
	// Keep the actual endpoints and invalidate them on any edit or rerender.
	const s=document.getSelection();
	if (s?.rangeCount===1 && editor.contains(s.anchorNode) && editor.contains(s.focusNode))
		saved.selection=[s.anchorNode,s.anchorOffset,s.focusNode,s.focusOffset];
	saved.changes=new MutationObserver(forgetShortcut);
	saved.changes.observe(editor,{subtree:true,characterData:true,childList:true});
}
function restoreComposer(saved) {
	const {editor,selection}=saved;
	function valid() {
		if (!alive || api.closing() || !active() || document.hidden || hostModal() || !host.isConnected ||
			saved.id!==id || saved.epoch!==epoch || editor!==editorNode || !editableComposer(editor) ||
			(saved.changes?saved.changes.takeRecords().length:editor.value!==saved.value)) return false;
		const here=locate();
		return here.editor===editor && here.id===id;
	}
	if (!valid()) return false;
	editor.focus({preventScroll:true});
	// Native focus handlers can replace an editor or change its draft synchronously.
	if (document.activeElement!==editor || !valid()) return false;
	if (selection) {
		if (saved.changes) document.getSelection().setBaseAndExtent(...selection);
		else editor.setSelectionRange(...selection);
	}
	return true;
}
function closePanel(fallback) {
	const saved=shortcutOrigin;
	shortcutOrigin=null;
	try {
		showPanel(false);
		if (saved && restoreComposer(saved)) return;
	} finally { saved?.changes?.disconnect(); }
	if (fallback && !document.hidden && !hostModal())
		(visible(fallback)?fallback:triggers.find(visible))?.focus({preventScroll:true});
}
function pageShortcut(e) {
	if (!e.isTrusted || !prefs.hotkeys || !active() || !alive || !center || options.blocked ||
		document.hidden || chatGPT || api.closing() || e.defaultPrevented || e.isComposing || e.keyCode===229 || e.repeat ||
		!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || e.getModifierState('AltGraph')) return;
	const key=e.key.toUpperCase();
	const feature={G:'localStats',Q:'quota',C:'context',S:'speed'}[key];
	if (!feature || !prefs[feature] || hostModal()) return;
	const path=e.composedPath();
	const fromEditor=document.activeElement===editorNode && path[0]===editorNode;
	if (!fromEditor && (inputControl(document.activeElement) || inputControl(root.activeElement))) return;
	if (path.some(n=>n.matches?.(otherChat+',[data-chatgpt-composer]') ||
		(!fromEditor || n!==editorNode) && inputControl(n))) return;
	// Navigation and modal changes can land before the next observer pass.
	const here=locate();
	if (here.kind!=='composer' || here.editor!==editorNode || here.id!==id || !host.isConnected ||
		fromEditor && (!id || !editableComposer(editorNode))) return;
	const popup=key==='S' || key==='C';
	// Narrow toolbars expose speed from the context menu instead.
	const anchor=key==='S' && !speedButton.hidden?speedButton:entry;
	if (popup && (!id || !here.hasContent || !composerHasContent || !visible(anchor) ||
		!anchor.checkVisibility({opacityProperty:true}) || anchor.disabled ||
		anchor.getAttribute('aria-disabled')==='true' || key==='S' && speedTab.hidden)) return;
	const binding=epoch;
	if (popup && center.opened() && center.protectDraft(()=>{
		if(binding!==epoch || !prefs[feature] || !active() || !currentPanelAction(panel,binding))return;
		target=key==='S' && !speedButton.hidden?speedButton:entry;
		if(!visible(target))return;
		view=key==='S'?'speed':'overview';
		showPanel(true,false);
		panel.focus({preventScroll:true});
	})) {e.preventDefault();e.stopPropagation();return;}
	if (fromEditor) rememberComposer(editorNode);
	let handled;
	if (!popup) handled=center.shortcut(key==='G'?'home':'quota');
	else {
		const next=key==='S'?'speed':'overview';
		const close=!panel.hidden && !center.opened() && !editing && view===next;
		target=anchor;
		view=next;
		if (close) {
			closePanel(target);
			handled=panel.hidden;
		} else {
			showPanel(true,false);
			panel.focus({preventScroll:true});
			handled=!panel.hidden && !center.opened() && !editing && view===next;
		}
	}
	if (!panel.hidden && (!panel.matches(':popover-open') || !visible(panel))) { closePanel(null); return; }
	if (!handled) return;
	e.preventDefault();
	e.stopPropagation();
}
function escape(e) {
	if (center?.menuOpen?.()) return;
	if (e.altKey && e.shiftKey) return pageShortcut(e);
	if (e.key==='Tab' && center?.opened() && !panel.hidden && !hostModal() && !e.isComposing && !e.ctrlKey && !e.altKey && !e.metaKey)
		return cycleDialogFocus(e);
	if (/^Tab|^Ent|^ |^Arr/.test(e.key)) kbd=1;
	if(e.key!=='Escape' || !e.isTrusted || e.isComposing || e.defaultPrevented || hostModal())return;
	const item=e.composedPath().find(node=>noticeTimers.has(node));
	if (item && e.isTrusted && !e.defaultPrevented && !e.altKey && !e.ctrlKey && !e.metaKey) {
		e.preventDefault();e.stopPropagation();releaseNotice(item,true);return;
	}
	if (panel.hidden) {
		if (!e.isTrusted || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
		if (hovered || sideTarget) { hideHover(); clearSide(); }
		return;
	}
	if (typeof dismissSpeedPoint==='function' && dismissSpeedPoint(e)) { e.preventDefault();e.stopPropagation();return; }
	if (typeof dismissInfo==='function' && dismissInfo(e)) { e.preventDefault(); e.stopPropagation(); return; }
	if (design?.updates?.dismiss(e)) { e.preventDefault(); e.stopPropagation(); return; }
	// Let the trusted change/blur handlers validate the draft while it is still visible.
	const field=root.activeElement;
	if(editing && field===e.composedPath()[0] && (field===controls.get('thinkingCustom') || field.inputMode==='decimal'))field.blur();
	if (center?.opened()) return center.escape(e);
	if (!e.composedPath().includes(host) && !editorFocused()) return;
	e.stopPropagation();
	closePanel(editorFocused()?null:target);
	hideHover();
}
let armed=null;
function cancelConfirm() {
	if (armed) armed.lastChild.textContent=armed.dataset.original;
	resetHelp.hidden=safetyHelp.hidden=true;
	armed=null;
}
function confirmAction(button,label,run) {
	button.dataset.original=button.textContent;
	button.onblur=cancelConfirm;
	button.onclick=e=>{
		if (!e.isTrusted || button.disabled) return;
		if (armed===button) {cancelConfirm();run();return;}
		cancelConfirm();
		discardImport();
		armed=button;
		resetHelp.hidden=button!==reset;
		safetyHelp.hidden=button!==remove && button!==safeButton;
		button.lastChild.textContent=label;
		button.scrollIntoView({block:'nearest'});
	};
}
confirmAction(reset,tr('确认重置 DexGraft 偏好'),()=>{prefs=defaultsForReset();amountDrafts.clear();syncWords?.(true);changed();});
confirmAction(remove,tr('确认移除本次增强'),()=>requestRemoval('remove'));
confirmAction(safeButton,tr('确认移除并启用安全模式'),()=>requestRemoval('safe'));
function holdReload(){
	if(design?.privacy?.request() || design?.limits?.request())return true;
	return !!center?.protectDraft(()=>{
		if(design?.privacy?.request() || design?.limits?.request())return;
		// Only discard what was confirmed. A fresh edit before mount gets its own guard.
		design?.limits?.reset(false);
		design?.privacy?.reset(false);
		syncControls();
		command='reload';
		notifyRunner();
	});
}
refresh.onclick=e=>{
	if(e.isTrusted && alive && !command && !document.hidden && !hostModal() && refresh.checkVisibility() && !holdReload()){
		command='reload';
		notifyRunner();
	}
};
function requestRemoval(action) {
	if (!alive || globalThis[KEY]!==api) return;
	command=action;
	// Stop the mount immediately. Only the final command and any outstanding
	// preference write must survive until the runner's next heartbeat.
	const receipt={alive:true,action,active:false,mounted:false,id:null,generation,epoch,dirty,
		settings:exportPrefs(),transitions:seen.switches,settingsSeen:seen.settings,composerSeen:seen.composer};
	dispose();
	const expires=Date.now()+ttl;
	globalThis[KEY]={
		closing:()=>Date.now()<=expires,
		pulse:()=>receipt,
		saved(number){if (receipt.dirty===number) receipt.dirty=0;},
		dispose(){if(globalThis[KEY]===this) delete globalThis[KEY];}
	};
}
function dispose() {
	preferenceFile?.dispose();
	clearTimeout(savedTimer);
	if (!alive) return;
	alive=false;
	clearCompanion();
	forgetShortcut();
	clearAgentStatus();
	thinking?.dispose();
	desk?.close();
	localUI?.dispose?.();
	design?.dispose?.();
	clearNotice();
	hideHover();
	document.removeEventListener('pointerdown',outside,true);
	document.removeEventListener('focusin',focusOutside,true);
	document.removeEventListener('keydown',escape,true);
	observer?.disconnect();
	resize.disconnect();
	cancelAnimationFrame(layoutFrame);
	window.removeEventListener('resize',scheduleLayout);
	document.removeEventListener('scroll',scheduleLayout,true);
	for (const type of ['pointerover','pointerout','focusin','focusout']) document.removeEventListener(type,sideEvent,true);
	clearTimeout(timer);
	clearInterval(lease);
	visibleSpeed?.stop();
	stopClock();
	clearSide();
	center?.dispose();
	host.remove();
	window.removeEventListener('popstate',reconcile);
	window.removeEventListener('hashchange',reconcile);
	if (globalThis[KEY]?.dispose===dispose) delete globalThis[KEY];
	value=null;
	id=null;
}
const stamp=at=>at?new Date(at).toLocaleString(uiLocale,{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):tr('时间未知');
const color=percent=>percent>=90?'#df6556':percent>=70?'#c78a23':'#189985';
function ringTone(percent) {
	const palette={jade:['#087c6d','#a66504','#c4483e'],blue:['#2469bc','#b45309','#be3030'],
		violet:['#7046c0','#916600','#be185d']}[prefs.palette];
	if (!palette) return color(percent);
	const level=percent>=Number(prefs.critical)?2:percent>=Number(prefs.warn)?1:0;
	return 'var(--ring-'+prefs.palette+'-'+level+','+palette[level]+')';
}
function countdown(at) {
	const diff=Date.parse(at)-Date.now();
	if (!Number.isFinite(diff)) return tr('重置时间未知');
	if (diff<=0) return tr('已过期，等待更新');
	const minutes=Math.ceil(diff/60000);
	if (minutes<60) return minutes+tr(' 分钟后重置');
	if (minutes<1440 && minutes%60===0) return minutes/60+tr(' 小时后重置');
	if (minutes%1440===0) return minutes/1440+tr(' 天后重置');
	if (minutes<1440) return Math.floor(minutes/60)+tr(' 小时 ')+minutes%60+tr(' 分钟后重置');
	return Math.floor(minutes/1440)+tr(' 天 ')+Math.floor(minutes%1440/60)+tr(' 小时后重置');
}
const period=n=>!n?tr('周期未知'):n%1440===0?n/1440+tr(' 天'):n%60===0?n/60+tr(' 小时'):n+tr(' 分钟');
const notice=element(root,'div','pt-notices');
notice.setAttribute('popover','manual');
notice.setAttribute('role','status');
const budgetNotice=element(notice,'div','dg-budget-notice');
const turnNotice=element(notice,'div','dg-turn-notice');
const copyNotice=element(notice,'div','dg-copy-notice');
const updateNotice=element(notice,'div','dg-update-notice');
const quotaNotice=element(notice,'div','quota-notice');
const compactUI=canCompact?createCompaction():null;
const modelUI=canAnalyze?createModelCache():null;
const localUI=extra?createStats():null;
// The right summary has its own lifetime. Never bind a row by avatar, label or order.
let agentStatus=null,liveSequence=0,liveTicket=0;
function clearAgentStatus() {
	if (liveTicket) document.removeEventListener('visibilitychange',agentVisibility);
	liveTicket=0;
	agentStatus?.dispose();
	agentStatus=null;
}
function agentVisibility() {
	if (document.hidden) clearAgentStatus();
	notifyRunner();
}
function syncAgentStatus() {
	if (!alive || api.closing() || !id || kind!=='composer' || !host.isConnected ||
		!agentAccess() || !prefs.agentLive || document.hidden || options.blocked ||
		typeof createAgentStatus!=='function') {
		clearAgentStatus();
		return 0;
	}
	try {
		agentStatus??=createAgentStatus(()=>{clearAgentStatus();notifyRunner();});
		if (agentStatus.sync()) {
			if (!liveTicket) {
				document.addEventListener('visibilitychange',agentVisibility);
				liveTicket=++liveSequence;
			}
			return liveTicket;
		}
	} catch { /* Unsupported summary variants must not disable the composer. */ }
	clearAgentStatus();
	return 0;
}
let thinking=null;
function syncThinking() {
	if (canThink && policy.reviewed && !options.blocked && prefs.playfulThinking) {
		thinking??=createThinking();
		thinking.sync();
	} else if (thinking) {
		thinking.dispose();
		thinking=null;
	}
}
const design=typeof createPanelUI==='function' && typeof createContextUI==='function'?createPanelUI():null;
const center=design && typeof createCenter==='function' && options.choices.indicatorTone?createCenter():null;
const desk=typeof createQuotaDesk==='function'?createQuotaDesk():null;
const noticeTimers=new Map();
let liveNotice,noticeNavigation=false,nextReset=Infinity;
function showLiveFeedback(message,ok) {
	if (host.isConnected && notice.showPopover) return showNotice(updateNotice,message,ok?'info':'warn');
	// This window has only the sidebar, so its regular shadow host is detached.
	const anchor=center?.button();
	if (!anchor || !notice.showPopover) return;
	if (liveNotice) releaseNotice(liveNotice);
	liveNotice=element(document.body,'div');
	liveNotice.setAttribute('role','status');
	liveNotice.setAttribute('popover','manual');
	// Slot the controls so focus restoration and Escape still see the original light DOM.
	auxShadow(liveNotice,anchor,`
		:host{inset:auto 16px 16px auto;margin:0;max-width:80vw;padding:6px 8px 6px 12px;
			border:1px solid var(--edge);border-inline-start:3px solid var(--accent);border-radius:12px;
			background:var(--bg);color:var(--text);font:13px/1.4 "Segoe UI","Microsoft YaHei UI",system-ui;
			pointer-events:none;box-shadow:0 4px 16px #0002}
		:host([data-tone=warn]){border-inline-start-color:var(--alert)}
		:host(:popover-open){display:flex;align-items:center;gap:8px}
		::slotted(*){pointer-events:auto;overflow-wrap:anywhere}
		::slotted(.pt-notice-close){cursor:pointer;background:none;color:inherit;border:0;border-radius:6px;
			padding:0;flex:none;width:28px;height:28px;font:16px system-ui}
		::slotted(button:hover){background:var(--hover)}
		::slotted(button:focus-visible){outline:2px solid var(--accent)}
	`).append(document.createElement('slot'));
	showNotice(liveNotice,message,ok?'info':'warn');
}
function releaseNotice(node,restore=false) {
	const state=noticeTimers.get(node);
	if (!state) return;
	noticeTimers.delete(node);
	clearTimeout(state.timer);
	state.stop.abort();
	const focused=restore && node.matches(':focus-within');
	node.replaceChildren();
	delete node.dataset.tone;
	if (node===liveNotice) { liveNotice.remove();liveNotice=null; }
	else if (notice.matches(':popover-open')) {
		if (!notice.querySelector('[data-tone]')) notice.hidePopover();
		else placePopup(notice);
	}
	if (focused && alive && !document.hidden && !hostModal()) {
		const next=notice.querySelector('.pt-notice-close') || (!panel.hidden?panel:visible(target)?target:center?.button());
		next?.focus({preventScroll:true});
	}
}
function clearNotice() {
	if (notice.matches(':popover-open')) notice.hidePopover();
	for (const node of noticeTimers.keys()) releaseNotice(node);
}
function noticePage(node) {
	if (node===budgetNotice) return 'home';
	if (node===quotaNotice) return 'quota';
	if (node===turnNotice) return 'speed';
	if (node.classList.contains('compaction-notice')) return 'overview';
}
function openNoticePage(node,open) {
	const binding=epoch,thread=id;
	releaseNotice(node);
	const here=locate();
	if (binding!==epoch || here.id!==thread || here.editor!==editorNode || !active() || document.hidden || hostModal()) return false;
	noticeNavigation=true;
	try { open(); } finally { noticeNavigation=false; }
	// A newly opened popover sits above earlier popovers. Keep unrelated
	// messages usable without recreating their buttons or resetting deadlines.
	if (notice.matches(':popover-open') && !panel.hidden) {
		notice.hidePopover();
		notice.showPopover();
		placePopup(notice);
	}
	return true;
}
function visitNotice(node,state) {
	if (!active() || options.blocked || !center || editing || command || hostModal() || center.menuOpen() ||
		design.privacy?.request() || design.limits?.request() || design.updates?.request() ||
		desk?.request()?.manual || panel.querySelector('.dg-draft-bar[data-dirty],.pt-preview:not([hidden])')) return;
	const dest=state.page;
	if (dest==='home') {
		// Budget alerts belong to the visible overview. Do not trigger a rescan.
		if (!prefs.budgetEnabled || !prefs.localStats || panel.dataset.hub!=='home') return;
		releaseNotice(node,true);
		panel.querySelector('.hub-budget')?.scrollIntoView({block:'nearest'});
		return;
	}
	const here=locate();
	if (!id || here.kind!=='composer' || here.id!==id || here.editor!==editorNode || !host.isConnected) return;
	if (dest==='quota') {
		if (!prefs.quota || !(prefs.lowAlert || prefs.resetAlert || prefs.paceAlert)) return;
		if (!openNoticePage(node,()=>center.open('quota'))) return;
		if (panel.dataset.hub==='quota' && !panel.contains(root.activeElement)) panel.focus({preventScroll:true});
		return;
	}
	const speed=dest==='speed';
	if (!here.hasContent || !composerHasContent || !(speed?prefs.speed && prefs.turnDoneAlert:
		prefs.compactAlert && (prefs.context || prefs.compaction))) return;
	// The context ring can be disabled independently of compaction alerts.
	if (!speed && entry.hidden && prefs.compaction && !speedButton.hidden) {
		if (!visible(speedButton) || !speedButton.checkVisibility({opacityProperty:true}) ||
			speedButton.matches(':disabled,[aria-disabled=true],[aria-busy=true]')) return;
		if (openNoticePage(node,()=>{
			if(!center.opened()){target=speedButton;view='speed';}
			center.open('stats',false,null,'motion');
		})) center.focusMotion(true);
		return;
	}
	const button=speed && !speedButton.hidden?speedButton:entry;
	if (!visible(button) || button.matches(':disabled,[aria-disabled=true],[aria-busy=true]') ||
		!button.checkVisibility({opacityProperty:true})) return;
	if (openNoticePage(node,()=>{
		target=button;view=dest;
		showPanel(true,false);
	})) panel.focus({preventScroll:true});
}
function showNotice(node,text,tone='warn') {
	if (document.hidden || !alive || !node.isConnected) return;
	const detached=node===liveNotice;
	if (!detached) design?.theme();
	const prior=noticeTimers.get(node);
	const focused=node.matches(':focus-within');
	const closeFocused=node.querySelector('.pt-notice-close')?.matches(':focus');
	if (prior) {clearTimeout(prior.timer);prior.stop.abort();}
	const state={page:noticePage(node),remaining:6500,hover:!!prior?.hover,focus:false,stop:new AbortController()};
	noticeTimers.set(node,state);
	const binding=epoch,thread=id;
	const listen=(el,event,handler)=>el.addEventListener(event,handler,{signal:state.stop.signal});
	const current=()=>noticeTimers.get(node)===state && node.isConnected;
	function timing(){
		const now=performance.now();
		if (state.timer!=null) {
			clearTimeout(state.timer);
			state.remaining=Math.max(0,state.remaining-(now-state.start));
			state.timer=null;
		}
		if (!current() || state.hover || state.focus) return;
		state.start=now;
		state.timer=setTimeout(()=>{if(current())releaseNotice(node);},state.remaining);
	}
	node.dataset.tone=tone;
	node.replaceChildren();
	const interactive=!!(state.page && center);
	const body=element(node,interactive?'button':'span','pt-notice-body',text);
	const close=element(node,'button','pt-notice-close');
	close.setAttribute('aria-label',tr('关闭此提醒'));
	close.setAttribute('aria-description',text);
	if (interactive) {
		const label={home:tr('概览'),quota:tr('账号额度'),speed:tr('输出速度'),overview:tr('上下文窗口')}[state.page];
		body.setAttribute('aria-description',state.page==='overview' && !prefs.context && prefs.compaction && prefs.speed?
			tr('打开压缩与速度'):tr`打开${label}`);
	}
	if(detached)close.textContent='×';
	for (const type of ['pointerdown','pointerup','mousedown','mouseup','click','dblclick'])
		listen(node,type,e=>e.stopPropagation());
	for (const type of ['pointerenter','pointerleave','focusin','focusout']) listen(node,type,e=>{
		if (type==='focusout' && node.contains(e.relatedTarget)) return;
		if (type.startsWith('pointer')) state.hover=type==='pointerenter';
		else state.focus=type==='focusin';
		timing();
	});
	const allowed=(e,b)=>e.isTrusted && alive && !document.hidden && current() && !api.closing() &&
		b.isConnected && visible(b) && !b.matches(':disabled,[aria-disabled=true],[aria-busy=true]') &&
		b.checkVisibility({opacityProperty:true,visibilityProperty:true});
	listen(close,'click',e=>{
		e.stopPropagation();
		if (allowed(e,close)) releaseNotice(node,true);
	});
	if (interactive) listen(body,'click',e=>{
		e.stopPropagation();
		if (allowed(e,body) && binding===epoch && thread===id) visitNotice(node,state);
	});
	const popup=detached?node:notice;
	if (!popup.matches(':popover-open')) popup.showPopover();
	if (!detached) placePopup(notice);
	if (focused) (interactive&&!closeFocused?body:close).focus({preventScroll:true});
	timing();
}
function quotaReminders(group,window,label,messages,conflict) {
	const reset=Date.parse(window.resetsAt);
	if (!Number.isFinite(reset)) return;
	const key=[group.id,group.plan,window.name,window.minutes,window.resetsAt].join('|');
	const state=cycles.get(key) || {};
	desk?.alert(group,window,label,messages,state,conflict);
	const summary=desk?.summary?.(group,window,conflict);
	if (reset>Date.now()) {
		nextReset=Math.min(nextReset,reset);
		state.armed=!!prefs.resetAlert;
		if (!conflict && !summary?.blocked && !summary?.stale && !state.low && prefs.lowAlert && window.remainingPct<=Number(prefs.lowAt)) {
			messages.push(label+tr(' 剩余 ')+window.remainingPct+'%');
			state.low=true;
		}
	} else if (state.armed && !state.expired && prefs.resetAlert) {
		messages.push(label+tr(' 已到重置时间，等待新上报'));
		state.expired=true;
	}
	cycles.set(key,state);
	if (cycles.size>96) cycles.delete(cycles.keys().next().value);
}
function drawQuotas() {
	const state=desk?.snapshot();
	const groups=state?.groups || value?.windows || [];
	nextReset=state?.until ?? Infinity;
	const wide=desk && center?.opened() && view==='quota' && !editing && !panel.hidden;
	if (!wide) limits.replaceChildren();
	const enabled=prefs.quota && active() && kind==='composer';
	limits.hidden=!enabled || panel.hidden || editing || view!=='quota';
	if (!enabled) return;
	const messages=[];
	if (wide) desk.render(state);
	else if (!limits.hidden) {
		element(limits,'strong','pt-pop-title',tr('账号额度'));
		if(state?.conflict)element(limits,'p','hint',tr('来源不同，默认账号额度请在详情查看。'));
	}
	let count=0;
	for (const group of groups) {
		for (const window of group.windows) {
			count++;
			const name=window.name==='primary'?tr('主窗口'):window.name==='secondary'?tr('次窗口'):window.name || tr('窗口');
			const periodName=window.minutes===10080?tr('周额度'):period(window.minutes);
			const caption=[groups.length>1?group.id:'',periodName,
				group.windows.some(w=>w!==window && w.minutes===window.minutes)?name:''].filter(Boolean).join(' · ');
			if (modern && !document.hidden) quotaReminders(group,window,caption,messages,state?.conflict);
			if (limits.hidden || wide) continue;
			const box=element(limits,'div','limit');
			const source=state?.conflict?tr`当前会话 · ${caption}`:caption;
			if(typeof compactQuotaWindow==='function')compactQuotaWindow(box,group,window,source,state?.conflict);
			else element(box,'strong',null,source+' · '+(Date.parse(window.resetsAt)<=Date.now()?
				tr('快照已过期'):tr('剩余 ')+window.remainingPct+'%')+' · '+countdown(window.resetsAt));
		}
	}
	if (!wide && !limits.hidden && state?.credits)
		element(limits,'div','pt-reset-summary',tr`可用重置 ${fmt(state.credits.availableCount)} 次`);
	if (!wide && !limits.hidden && !count) element(limits,'p','hint',tr('暂未收到额度窗口数据'));
	if (messages.length && host.isConnected && notice.showPopover) {
		showNotice(quotaNotice,messages.join('\n'));
	}
}
const rate=n=>Number.isFinite(n) && n>0 ? (n<.05?'<0.1':n.toFixed(1)) : '—';
const elapsed=ms=>ms==null?'—':ms<1000?fmt(ms)+tr(' 毫秒'):Number((ms/1000).toFixed(ms<10000?2:1))+tr(' 秒');
const speedModelName=name=>name && name===options.multiModel?tr('多模型'):name;
const speedNote=tr('耗时含思考、工具和等待。输出含推理，可能多于可见文本。');
function speedLines(sample) {
	if (!sample) return [tr('上轮均速不可用'),tr('等待同一轮的有效输出量和完成耗时。'),speedNote];
	return [tr('上轮均速  ')+rate(sample.rate)+' tok/s',
		tr('输出 ')+tokenCount(sample.output)+(sample.reasoning==null?'':tr('（其中推理 ')+fmt(sample.reasoning)+tr('）')),
		tr('整轮 ')+elapsed(sample.durationMs)+(sample.firstTokenMs==null?'':tr('  ·  首 Token ')+elapsed(sample.firstTokenMs)),
		(speedModelName(sample.model) || tr('模型未知'))+'  ·  '+stamp(sample.at),speedNote];
}
function currentLines(p) {
	return [tr('本轮动态均速（估）  ')+rate(p.rate)+' tok/s',
		tr('输出 ')+tokenCount(p.output)+(p.reasoning==null?'':tr('（其中推理 ')+fmt(p.reasoning)+tr('）')),
		tr('计时 ')+elapsed(p.durationMs)+tr('  ·  已上报 ')+fmt(p.responses)+tr(' 次响应'),
		(speedModelName(p.model) || tr('模型未知'))+tr('  ·  截至 ')+stamp(p.at)+':'+clock(p.at).slice(-2)];
}
const visibleSpeed=typeof createVisibleSpeed==='function'?createVisibleSpeed():null;
const visibleRateNote=tr('按近 3 秒回复的文字增量估算，不含隐藏推理和工具。优先用原生增量，缺失时用可见文字。');
const replyNote=tr('最终回复的原生内容 Token 数除以该条消息的持续时间，可能包含结尾标记。');
let speedKey,speedPreview='';
function composerShortcut(button,on,key,description) {
	const shortcut=prefs.hotkeys && active() && on && center && !options.blocked && kind==='composer' && composerHasContent && id?
		'Alt+Shift+'+key:'';
	if (shortcut) button.setAttribute('aria-keyshortcuts',shortcut);
	else button.removeAttribute('aria-keyshortcuts');
	button.setAttribute('aria-description',[description,shortcut].filter(Boolean).join(' · '));
	return shortcut?'\n'+shortcut:'';
}
function drawSpeed() {
	const speed=active() && prefs.speed ? value?.speed : null;
	if(!speed && typeof rememberSpeed==='function')rememberSpeed(false);
	const last=speed?.latest;
	const h=extra && speed?.insights?.history;
	const historical=prefs.speedMode==='history' && h?.count>0 && h.rate>0;
	const dynamic=canEstimate && prefs.speedMode==='dynamic',t=speed?.timing;
	const running=dynamic && t?.status==='running';
	const ticking=running && clockRunning(t);
	const live=!historical && canEstimate && prefs.speedMode!=='last' &&
		(!dynamic || !t || ticking) && speed?.current;
	const main=historical?h:live||last;
	const fallback=prefs.speedMode==='history' && !historical;
	const estimate=visibleSpeed?.sync();
	const reply=dynamic && t?.status==='completed' && last?.reply;
	const reading=estimate||reply?.rate;
	// A running clock owns the composer until this turn has its own report.
	const pending=running && !live;
	const stopped=dynamic && t && !running && t.status!=='completed';
	const shown=!pending && !stopped && main?.rate;
	const duration=dynamic && !shown && t?.status==='completed' && t.turnMs;
	const caption=shown?rate(shown)+' tok/s':duration?speedTime(duration):'—';
	const source=reply?tr('回复均速'):visibleSpeed?.source==='native'?tr('原生增量估速 · 近 3 秒'):tr('可见输出估速 · 近 3 秒');
	const lines=historical?[tr('同模型历史')+' '+caption,[h.model,typeof historyWeight==='function' && historyWeight(h),fmt(h.count)+tr(' 个样本')].filter(Boolean).join(' · '),
		fmt(h.output)+tr(' 输出 ')+tokenUnit(h.output)+' / '+elapsed(h.durationMs)]:live?[...currentLines(live),speedNote]:speedLines(last);
	if(fallback)lines.push(tr('同模型历史暂无合格样本。'));
	const reason=visibleSpeed?.limited?tr('回复较长，已暂停文字估速。'):'';
	speedButton.classList.toggle('estimating',!!(ticking||live));
	speedButton.toggleAttribute('data-sampling',!!estimate);
	if(shown>0)gauge.style.setProperty('--pt-needle',(Math.max(-200,Math.min(20,-90+55*Math.log2(shown/50))))+'deg');
	else gauge.style.removeProperty('--pt-needle');
	if(pending||stopped||duration){
		const status=duration?tr('上轮耗时')+' '+caption:ticking?tr('尚无用量上报'):
			t.status==='failed'?tr('本轮失败'):t.status==='interrupted'?tr('本轮已中断'):tr('状态待更新');
		lines.splice(0,lines.length,status);
		if(last && ticking)lines.push(tr('上轮均速')+' '+rate(last.rate)+' tok/s · '+(speedModelName(last.model)||tr('模型未知')));
		speedPreview=lines.join('\n');
	}else speedPreview=typeof speedHint==='function'?speedHint({main,last,h,historical,live,fallback,caption,lines}):lines.join('\n');
	const detail=reading?source+' · '+(estimate?'≈':'')+rate(reading)+' tok/s':reason;
	if(detail){speedPreview+='\n'+detail;lines.push(detail);}
	speedPreview+=composerShortcut(speedButton,prefs.speed,'S',lines.slice(1).join(tr('，')));
	if(!ticking || live){
		speedLabel.textContent=measureText.textContent=caption;
		speedButton.setAttribute('aria-label',lines[0]);
	}
	if(shown||ticking||duration)speedLabel.dataset.reserve=measureText.dataset.reserve='88.8 tok/s';
	else {delete speedLabel.dataset.reserve;delete measureText.dataset.reserve;}
	if(typeof showSpeedAge==='function')showSpeedAge();
	else speedButton.dataset.hint=speedPreview;
	const motion=center?.sessionView('motion') && prefs.speed && !document.hidden;
	speedDetails.hidden=panel.hidden || editing || view!=='speed' && !motion;
	if(speedDetails.hidden){
		closeTiming();
		if(speedChildrenOpen){
			speedChildrenOpen=false;contextTicket++;notifyRunner();
			if(value?.childTicket)delete value.children;
		}
		if(speedKey){speedKey='';speedDetails.replaceChildren();}
		return;
	}
	if(typeof renderSpeedView==='function')renderSpeedView({main,last,h,historical,live,fallback,speed,reply,pending:ticking && !live});
	const sample=speedDetails.querySelector('.pt-visible-rate');
	if(sample){
		sample.hidden=!reading;
		sample.lastChild.classList.toggle('pt-speed-value',!!reading);
		if(reading){
			sample.firstChild.firstChild.data=source;
			sample.lastChild.firstChild.data=(estimate?'≈':'')+rate(reading);
		}
		const note=speedDetails.querySelector('.pt-sample-limit');
		note.hidden=!reason;
		if(note.textContent!==reason)note.textContent=reason;
		const empty=speedDetails.querySelector('.pt-empty');
		if(empty)empty.hidden=!!estimate;
	}

}
function draw() {
	design?.theme();
	const setting=kind==='settings';
	const ready=active() && !setting;
	const showCompaction=!!compactUI && ready && prefs.compaction;
	const showStats=!!localUI && ready && prefs.localStats;
	const showModels=!!modelUI && ready && prefs.modelCache;
	const pages=[];
	if (ready && (prefs.context || prefs.usage || showCompaction)) pages.push('overview');
	if (ready && modern && prefs.speed) pages.push('speed');
	if (showStats || showModels || center?.sessionView('motion')) pages.push('stats');
	if (ready && prefs.quota) pages.push('quota');
	if (!pages.includes(view)) view=pages[0] || 'overview';
	overviewTab.hidden=!pages.includes('overview');
	if (setting) {
		entry.hidden=false;
		speedButton.hidden=true;
		target=entry;
	}
	if (!prefs.speed || !active()) speedButton.hidden=true;
	const overview=view==='overview';
	speedTab.hidden=!pages.includes('speed');
	quotaTab.hidden=!pages.includes('quota');
	nav.hidden=pages.length<2;
	for (const [i,tab] of [overviewTab,speedTab,quotaTab].entries()) {
		tab.setAttribute('aria-pressed',String(view===['overview','speed','quota'][i]));
	}
	center?.prepareSession();
	drawSpeed();
	wrap.className=(setting?'settings ':'')+prefs.position;
	const ctx=prefs.context?value?.context:null;
	const known=Number.isFinite(ctx?.percent);
	ring.hidden=setting;
	if(!design)meter.hidden=setting || !known || !active() || !overview;
	const width=known?Math.max(0,Math.min(100,occupancy(ctx))):0;
	percentLabel.textContent=measurePercent.textContent=!policy.reviewed?tr('设置'):
		ready && known?contextPercent(occupancy(ctx)):'';
	if (!percentLabel.textContent) percentLabel.hidden=true;
	ring.style.setProperty('--fill',width+'%');
	ring.style.setProperty('--tone',ringTone(width));
	ring.style.setProperty('--size',(prefs.ringSize || '16')+'px');
	ring.classList.toggle('empty',!known);
	ring.classList.toggle('off',!active() || !prefs.context);
	if(!design){
		contextFill.style.width=width+'%';
		contextFill.style.background=ringTone(width);
	}
	let title;
	if (!options.privacy) title=tr('DexGraft · 请重启完整新版');
	else if (!policy.reviewed) title=tr('DexGraft · 统计已暂停，请检查隐私设置');
	else if (setting) title='DexGraft';
	else if (!prefs.enabled) title=tr('DexGraft · 已关闭');
	else if (!id) title=session.sessionState==='waiting'?tr('DexGraft · 等待会话创建'):tr('DexGraft · 会话未识别');
	else if (!prefs.context) title=prefs.usage && value?.thread?tr('会话 ')+tokenCount(value.thread.total):'DexGraft';
	else if (!value) title=tr('DexGraft · 暂无数据');
	else if (!ctx) title=tr('上下文不可用');
	else {
		const amount=fmt(ctx.tokens)+' / '+fmt(ctx.capacity);
		title=tr('上报 ')+(known?ctx.percent+'%':'')+(known && prefs.style==='compact'?'':(known?' · ':'')+amount);
		if (!value.paired) title+=tr(' · 快照');
	}
	label.textContent=title;
	summary.hidden=!prefs.context || setting || !overview;
	summary.textContent=ctx?tr('上下文 · ')+(known?ctx.percent+'% · ':'')+fmt(ctx.tokens)+' / '+fmt(ctx.capacity)+(value.paired?'':tr(' · 快照')):title;
	remaining.hidden=!ctx || !overview;
	remaining.textContent=ctx?[
		tr('剩余 ')+(ctx.capacity?tokenCount(Math.max(0,ctx.capacity-ctx.tokens)):'—'),
		ctx.delta==null?'':tr('较上次 ')+(ctx.delta>0?'+':'')+fmt(ctx.delta)
	].filter(Boolean).join('  ·  '):'';
	const model=[value?.model,value?.effort].filter(Boolean).join(' / ');
	const stats=[model];
	if (prefs.usage && value?.thread?.hitPct!=null) stats.push(tr('缓存命中 ')+value.thread.hitPct+'%');
	if (ctx) stats.push(tr('上报 ')+clock(ctx.at));
	details.textContent=stats.filter(Boolean).join('  ·  ') || tr('本地统计');
	if (!overview) details.textContent=view==='speed'?tr('输出速度'):view==='stats'?tr('当前会话'):tr('账号额度');
	const description=[];
	if (ctx) description.push(tr('上下文 ')+fmt(ctx.tokens)+' / '+fmt(ctx.capacity)+' · '+stamp(ctx.at),remaining.textContent);
	if (prefs.usage && value?.thread) description.push(tr('会话 ')+tokenCount(value.thread.total)+tr(' · 未缓存 ')+fmt(value.thread.nonCached));
	const lines=setting?[tr('打开 DexGraft 设置')]:[summary.hidden?title:summary.textContent,model,
		ctx?tr('上报 ')+stamp(ctx.at):'',...description.slice(ctx?1:0)].filter(Boolean);
	entry.setAttribute('aria-label',!policy.reviewed?title:setting?tr('打开 DexGraft 设置'):prefs.context?tr('DexGraft 上下文'):'DexGraft');
	entry.dataset.hint=(ready && ctx && design?design.contextHint(ctx):title)+
		composerShortcut(entry,prefs.context,'C',lines.join(tr('，')));
	if (hovered) hover.textContent=hovered.dataset.hint;
	drawQuotas();
	if (hover.matches(':popover-open')) placePopup(hover);
	compactUI?.render(showCompaction);
	localUI?.render(showStats || showModels);
	modelUI?.render(showModels);
	hint.title=hint.textContent='';
	if (ctx) {
		if (!value.paired) hint.textContent=tr('快照 · 待配对');
		else if (ctx.quality==='last-only') hint.textContent=tr('最近响应相符，累计值有差异。');
		else hint.title=tr('上次上报后的输入尚未计入。');
	}
	if (prefs.usage && value?.asOf && (!ctx || !value.paired)) hint.textContent=[hint.textContent,tr(' 用量更新于 ').trimStart()+clock(value.asOf)].filter(Boolean).join(' · ');
	hint.hidden=!hint.textContent || !overview;
	design?.render(overview,ctx,model,title);
	center?.render();
	if (kind==='composer' && panel.matches(':popover-open')) placePopup(panel);
}
const sideTip=element(root,'div','side-tip');
sideTip.setAttribute('popover','manual');
sideTip.setAttribute('role','tooltip');
let sideTarget=null, sideKeyAtEntry=null, sideTimer=0, sideRow=null;
function clearSide() {
	clearTimeout(sideTimer);
	if (sideTarget && !sideTimer) notifyRunner();
	sideTarget=sideKeyAtEntry=sideRow=null;
	sideTimer=0;
	if (sideTip.matches(':popover-open')) sideTip.hidePopover();
	sideTip.replaceChildren();
}
function visibleSideRows() {
	const rows=new Map();
	if (!sideTarget || sideTimer || !sideTarget.isConnected || !showSide() || kind!=='composer' ||
			!id && !localHome || document.hidden) return rows;
	const duplicates=new Set();
	for (const el of document.querySelectorAll('[data-app-action-sidebar-thread-id]')) {
		const key=pick(el.getAttribute('data-app-action-sidebar-thread-id'));
		if (!key || key!==sideKeyAtEntry || !visible(el) || el.closest('[contenteditable],[data-message-id],[data-turn-key],[role="dialog"]')) continue;
		if (localHome && !el.closest('nav,aside,[role="navigation"],[data-app-action-sidebar-scroll]')) continue;
		const rect=el.getBoundingClientRect();
		if (rect.width<110 || rect.bottom<=0 || rect.right<=0 || rect.left>=innerWidth || rect.top>=innerHeight) continue;
		// Native trailing actions may overlay the row's midpoint in a narrow rail.
		const hit=document.elementFromPoint(rect.left+Math.min(40,rect.width*.25),rect.top+rect.height/2);
		if (!hit || !el.contains(hit)) continue;
		if (rows.has(key)) duplicates.add(key);
		else rows.set(key,el);
	}
	for (const key of duplicates) rows.delete(key);
	if (rows.get(sideKeyAtEntry)!==sideTarget) rows.clear();
	return rows;
}
function renderSideTip() {
	if (!sideTarget) return;
	const key=pick(sideTarget.getAttribute('data-app-action-sidebar-thread-id'));
	if (!key || visibleSideRows().get(key)!==sideTarget) { clearSide(); return; }
	if (!sideTip.showPopover) return;
	if (!sideTip.firstChild) {
		design?.theme();
		if (!sideRow?.model) {
			element(sideTip,'span','side-tip-sub',sideRow?tr('暂无本地模型记录'):tr('正在读取模型信息…'));
		} else {
			const line=element(sideTip,'div','side-tip-head');
			element(line,'strong','side-tip-model',sideRow.model);
			if (sideRow.effort) element(line,'span','side-tip-effort',sideRow.effort);
			if (prefs.context && prefs.sidebarContext!==false) {
				if (sideRow.running) element(line,'span','side-tip-live',tr('运行中'));
				const {contextPct:p,contextTokens:n,contextCapacity:d}=sideRow;
				if (Number.isFinite(p) && p>=0 && Number.isSafeInteger(n) && Number.isSafeInteger(d) && d>0) {
					const row=element(sideTip,'div','side-tip-context');
					const ring=element(row,'span');
					ring.style.setProperty('--fill',Math.min(p,100)+'%');
					ring.style.background='conic-gradient('+ringTone(p)+' var(--fill), var(--edge) 0)';
					element(row,'span',null,tr('上下文 ')+p.toFixed(1)+'% · '+short(n)+' / '+short(d));
					row.title=fmt(n)+' / '+fmt(d);
				}
			}
			element(sideTip,'span','side-tip-sub',tr('最近使用 · ')+stamp(sideRow.modelAt));
		}
	}
	if (!sideTip.matches(':popover-open')) sideTip.showPopover();
	const bounds=sideTarget.getBoundingClientRect(),zoom=sideTip.currentCSSZoom||1;
	const width=document.documentElement.clientWidth,height=document.documentElement.clientHeight;
	sideTip.style.maxWidth=Math.min(310,Math.max(0,width-16)/zoom)+'px';
	const size=sideTip.getBoundingClientRect(), fits=bounds.right+size.width+16<=width;
	const x=fits?bounds.right+8:bounds.left;
	const y=fits?bounds.top:bounds.top>=size.height+16?bounds.top-size.height-8:bounds.bottom+8;
	sideTip.style.left=Math.max(8,Math.min(width-size.width-8,x))/zoom+'px';
	sideTip.style.top=Math.max(8,Math.min(height-size.height-8,y))/zoom+'px';
}
function sideEvent(e) {
	if (!e.isTrusted || !showSide() || kind!=='composer') return;
	const row=e.target.closest?.('[data-app-action-sidebar-thread-id]');
	if (!row || (e.relatedTarget instanceof Node && row.contains(e.relatedTarget))) return;
	clearSide();
	if (e.type==='pointerout' || e.type==='focusout') return;
	sideTarget=row;
	sideKeyAtEntry=pick(row.getAttribute(sideKey));
	sideTimer=setTimeout(()=>{
		sideTimer=0;
		renderSideTip();
		if (sideTarget) notifyRunner();
	},150);
}
function scheduleLayout(e) {
	if (!alive || api.closing()) return;
	if (e?.type==='scroll') {
		if (e.composedPath().includes(host)) return;
		const moves=node=>node && (e.target===document || e.target.contains?.(node));
		if (moves(sideTarget)) clearSide();
		if (!moves(editorNode) && !(kind==='composer' && !panel.hidden && moves(host))) return;
	}
	if (!layoutFrame) layoutFrame=requestAnimationFrame(()=>{
		layoutFrame=0;
		if (!alive || api.closing() || !kind && !center?.opened()) return;
		reconcile();
	});
}
// Match every asynchronous delivery to the still-active editor, content
// and activation. A -> B -> A invalidates the original ticket too.
let companion=null,companionFactory=null,companionPlates={success:false,failure:false,ext:false},partnerParked=false,partnerSurface,partnerEpoch,partnerTicket=0,partnerSeq=0,partnerFailure=false;
let partnerGap=0;
function reservePartner(space,width){
	const hide=space && !dock && composerHasContent && width<space+58*(host.currentCSSZoom||1);
	const gap=hide?0:space;
	if(gap!==partnerGap){partnerGap=gap;scheduleLayout();}
	return hide;
}
function parkCompanion() {
	reservePartner(0);
	document.removeEventListener('visibilitychange',companionVisibility);
	partnerSurface=null;
	partnerFailure=false;
	partnerTicket++;
	if (companion && !partnerParked) {
		partnerParked=true;
		try { companion.park?.(); } catch { clearCompanion(); }
	}
}
function clearCompanion() {
	if (!companion && !companionFactory && !partnerSurface) return;
	reservePartner(0);
	const old=companion;
	document.removeEventListener('visibilitychange',companionVisibility);
	companion=null;
	companionFactory=null;
	companionPlates={success:false,failure:false,ext:false};
	partnerParked=false;
	partnerSurface=null;
	partnerFailure=false;
	partnerTicket++;
	try { old?.destroy(); } catch {}
}
function companionVisibility() {
	if (!partnerSurface) return;
	partnerTicket++;
	companion?.freeze();
	if (!document.hidden) { reconcile(); notifyRunner(); }
}
function partnerUnavailable(ticket) {
	if (ticket!==partnerTicket) return;
	const failed=partnerSurface;
	clearCompanion();
	partnerSurface=failed;
	partnerFailure=true;
}
const primaryEnabled=()=>prefs.context || prefs.usage || prefs.quota || prefs.speed ||
	canCompact && prefs.compaction || canAnalyze && prefs.modelCache || extra && prefs.localStats;
function bindCompanion(next) {
	const enabled=active() && prefs.keke && !options.blocked;
	if (!enabled) {
		clearCompanion();
		partnerEpoch=epoch;
		return;
	}
	const validSession=session.sessionState==='identified' || session.sessionState==='waiting';
	const supported=!chatGPT && kind==='composer' && validSession && !!next.editor && !!next.anchor &&
		markedComposer(next.editor) &&
		!next.editor.closest('[data-subagent],[data-agent-thread-id],[data-subagent-thread-id]');
	const surface=supported?(observedSurface || composerSurface(next.editor,next.anchor)):null;
	if (partnerEpoch!==epoch || partnerSurface!==surface) {
		if (companion) parkCompanion();
		else {
			document.removeEventListener('visibilitychange',companionVisibility);
			partnerSurface=null;
			partnerFailure=false;
			partnerTicket++;
		}
		partnerEpoch=epoch;
		partnerSurface=surface;
		if (surface) notifyRunner();
	}
	if (companion && !partnerParked) {
		try { companion.sync(prefs.kekeReduced?true:null,prefs.kekeSize||'standard'); }
		catch { partnerUnavailable(partnerTicket); }
	}
}
function reconcile() {
	if (!alive || command==='remove' || command==='safe') return;
	try {
		center?.sync();
		const next=locate();
		const contentChanged=composerHasContent!==!!next.hasContent;
		if(contentChanged && !next.hasContent && center?.sessionView('motion'))showPanel(false);
		const pageChanged=localHome!==!!next.home || chatGPT!==!!next.chatGPT;
		localHome=!!next.home;
		chatGPT=!!next.chatGPT;
		composerHasContent=!!next.hasContent;
		row.hidden=next.kind!=='settings' && !composerHasContent;
		host.toggleAttribute('data-pt-empty',row.hidden);
		const last=session.sessionState;
		session=next.session || {sessionState:'inactive'};
		if (pageChanged || id!==next.id || kind!==next.kind || editorNode!==next.editor || last!==session.sessionState) {
			center?.closeMenu?.();
			clearAgentStatus();
			editorNode=next.editor;
			epoch++;
			clearSide();
			id=next.id; kind=next.kind; value=null;
			design?.requests?.bind();
			target=entry;
			view='overview';
			localUI?.reset?.();
			for (const fold of panel.querySelectorAll('details[open]')) fold.open=false;
			if (id && seen.last && id!==seen.last) seen.switches++;
			if (id) seen.last=id;
			showPanel(false);
			draw();
			notifyRunner();
		} else if (contentChanged) draw();
		syncThinking();
		if (!next.anchor) {
			resetDock(); clearSide(); bindCompanion(next);
			if (center?.opened()) { design?.theme(); center.place(); }
			else host.remove();
			return;
		}
		host.removeAttribute('data-pt-detached');
		if (kind==='settings') {
			resetDock();
			if (panel.matches(':popover-open')) placeNative(nativePane(next.anchor));
			if (host.parentNode!==next.anchor) { next.anchor.append(host); mounts++; }
			clearSide();
			bindCompanion(next);
		} else if (!composerHasContent) {
			// Keep the sidebar panel and session binding alive with zero layout footprint.
			resetDock();
			hideHover();
			if (!panel.hidden && !center?.opened()) showPanel(false);
			if (host.parentNode!==next.anchor) { next.anchor.append(host); mounts++; }
			if (center?.opened()) center.place();
			bindCompanion(next);
			if (partnerSurface) resize.observe(partnerSurface);
		} else {
			placeComposer(next);
			bindCompanion(next);
		}
		if (host.isConnected && visible(host)) seen[kind]=true;
		design?.requests?.bind();
		if (kind==='composer' || !panel.hidden || sideTarget && !sideTimer || noticeTimers.size || hovered) design?.theme();
		if (sideTarget && !sideTimer) renderSideTip();
	} catch { dispose(); }
}
function schedule() {
	if (!alive || pending) return;
	pending=true;
	const fast=!editorNode?.isConnected || (partnerSurface && !partnerSurface.isConnected);
	timer=setTimeout(()=>{pending=false;reconcile();},fast?16:60);
}
const api={
	dispose, holdReload, privacyFailure:()=>design?.privacy?.failure(),saveFailed:()=>saveFailed, preferences:exportPrefs, revision:()=>revision, dirty:()=>dirty,epoch:()=>epoch,
	focusEntry(){
		if (document.activeElement===center?.button()) return 'rail';
		if (!root.activeElement) return null;
		if (center?.fromRail()) return 'rail';
		return triggers.indexOf(panel.contains(root.activeElement)?center?.returnTarget()||target:root.activeElement);
	},
	closing:()=>command==='safe' || command==='remove',
	canApply:expected=>alive && generation===expected && panel.hidden && !center?.opened() && !center?.menuOpen?.() &&
		!command && !dirty && !saveFailed && !design?.privacy?.request() && !design?.updates?.request(),
	observations:()=>({...seen}),cycles:()=>cycles,budgetAlerts:()=>budgetAlerts,compactCycles:()=>compactUI?.cycles,
	saved(number,ok) {
		if (dirty!==number) return;
		dirty=0;
		saveFailed=!ok;
		preferenceStatus.textContent=ok?tr('已保存到本机'):tr('仅在本窗口生效，保存失败');
		preferenceReceipt();
		if(ok)savedTimer=setTimeout(()=>{preferenceStatus.textContent='';},2500);
	},
	pulse(){
		lastBeat=Date.now();
		reconcile();
		if (design?.updates?.shouldFold() && !dirty && !saveFailed && !command && !center?.menuOpen?.() &&
			!design.privacy?.request() && !design.limits?.request() && !jsonBox.value &&
			!panel.querySelector('.dg-draft-bar[data-dirty]')) showPanel(false);
		const action=command;
		if (command==='reload') command=null;
		const sideIds=[...visibleSideRows().keys()];
		const mounted=host.isConnected || !!center?.button();
		const standby=chatGPT && !mounted;
		const reading=!standby && active() && primaryEnabled();
		if (!sideIds.length && sideRow) clearSide();
		const visiblePanel=!panel.hidden && !editing && !center?.opened() && !document.hidden;
		const hubSpeed=!!center?.motionVisible() && !!prefs.speed && speedDetails.checkVisibility();
		const speedVisible=visiblePanel && view==='speed' || hubSpeed;
		const speedChildren=speedVisible && agentAccess() && speedChildrenOpen &&
			prefs.speed && prefs.usage && !!speedDetails.querySelector('.pt-speed-agents[open]');
		return {alive,...(extra?{statsQuery:localUI.query()}:{}),...(canAnalyze?session:{}),kind:kind||null,id:reading || sideIds.includes(id)?id||null:null,
			active:reading || sideIds.length>0,hasData:!!value,
			keke:partnerSurface && !partnerFailure && !document.hidden?
				{ticket:partnerTicket,seq:++partnerSeq,load:!companionFactory,mount:!companion || partnerParked,
					plates:companionFactory?companionFactory.plates.filter(k=>!companionPlates[k] &&
						(!k.startsWith('extra-') || k===companion?.neededPlate?.())):[]}:null,
			liveTicket:syncAgentStatus(),
			agentWindows:visiblePanel && view==='overview' && agentAccess() && !!panel.querySelector('.ctx-agents:not([hidden])'),
			agentIndexTicket:center?.indexRequest()||0,
			timingTicket:speedVisible && prefs.speed?timingRequest:0,hubSpeed,
			speedChildren,contextTicket:agentAccess() && (visiblePanel && view==='overview' && prefs.context || speedChildren)?contextTicket:0,
			settings:exportPrefs(),dirty,sideIds,needSide:!sideRow,wakeRevision,
			limits:design?.limits?.request(),requests:design?.requests?.request(),
			mounted,standby,panelOpen:!panel.hidden || !!center?.opened() || !!center?.menuOpen?.(),quotaRequest:desk?.request(),overview:center?.request(),pausedOverview:center?.paused(),overviewHidden:document.hidden,mounts,transitions:seen.switches,settingsSeen:seen.settings,
			composerSeen:seen.composer,generation,epoch,action,sidebarMounted:!!center?.button(),
			composerMounted:kind==='composer'&&host.isConnected,privacy:design?.privacy?.request(),release:design?.updates?.request()};
	},
	companion(g,e,t,n,reset,expected,data,factory) {
		reconcile();
		if (!alive || api.closing() || !partnerSurface || partnerFailure || document.hidden ||
			g!==generation || e!==epoch || t!==partnerTicket || n!==partnerSeq) return false;
		// With no readers the pulse omits the bound UUID. Its editor epoch
		// and ticket still have to match, and only neutral idle is allowed.
		const local=!primaryEnabled();
		if (local && (data?.turn!==0 || data.mode!=='daily' || Object.keys(data).length!==2)) return false;
		if (expected!==(id || null) && !(local && expected===null)) return false;
		partnerSeq++;
		if (!data) {
			if (companion && !partnerParked) { parkCompanion(); reconcile(); }
			return false;
		}
		try {
			if (factory) companionFactory=factory;
			const surface=partnerSurface;
			const onUnavail=()=>{if (companion && !partnerParked && partnerSurface===surface) partnerUnavailable(partnerTicket);};
			if (companion && partnerParked) {
				if (!companion.rebind({surface,editor:editorNode,scope:conversationScope(editorNode),
					visible,reduced:prefs.kekeReduced?true:null,size:prefs.kekeSize||'standard',unavailable:onUnavail})) {
					partnerUnavailable(t);
					return false;
				}
				partnerParked=false;
				document.addEventListener('visibilitychange',companionVisibility);
			} else if (!companion) {
				const ctor=factory || companionFactory;
				if (!ctor) return false;
				document.addEventListener('visibilitychange',companionVisibility);
				companion=ctor({surface,editor:editorNode,scope:conversationScope(editorNode),
					excluded:excludedConversation,visible,reduced:prefs.kekeReduced?true:null,size:prefs.kekeSize||'standard',
					reserve:reservePartner,unavailable:onUnavail});
				partnerParked=false;
			}
			companion.report(data,reset);
			return true;
		} catch { partnerUnavailable(t); return false; }
	},
	companionPlate(g,name,data) {
		if (!alive || api.closing() || g!==generation || !companionFactory ||
			!companionFactory.plates.includes(name) || typeof data!=='string' || !data) return false;
		if (companionPlates[name]) return true;
		try {
			if (companionFactory.hydrate?.(name,data)===true) {
				companionPlates[name]=true;
				return true;
			}
		} catch {}
		return false;
	},
	privacyReport:(...args)=>design?.privacy?.deliver(...args),
	chatLimitsActive:(g,t)=>g===generation && design?.limits?.active(t),
	chatLimitsReport:(g,t,d)=>g===generation && design?.limits?.deliver(t,d),
	requestReport:(g,e,t,d)=>g===generation && e===epoch && design?.requests?.deliver(t,d),
	releaseReport:(...args)=>design?.updates?.deliver(...args),
	liveFeedback(expected,ok){
		if (!alive || document.hidden || expected!==generation || !panel.hidden) return false;
		showLiveFeedback(ok?tr`DexGraft 已更新至 v${options.productVersion}`:
			tr('暂时无法应用更新，将在下次增强启动时重试。'),ok);
		return true;
	},
	agentIndexActive:(g,e,t,n)=>alive && g===generation && e===epoch && !document.hidden &&
		center?.request()?.ticket===t && n>0 && center?.indexRequest()===n,
	claimAnalytics:(g,e,t,n)=>alive && g===generation && e===epoch && !document.hidden && !!desk?.claimAnalytics(t,n),
	quotaReport:(n,r,t)=>desk?.deliver(n,r,t),
	overview:(n,r,t)=>center?.deliver(n,r,t),
	waitOverview:(ticket,price,ms,rev)=>rev!=null && rev!==wakeRevision || center?.wait(ticket,price,ms),
	update(expected,snapshot,expectedEpoch) {
		reconcile();
		if (expectedEpoch!=null && expectedEpoch!==epoch) return false;
		if (!alive || api.closing() || !active() || !expected || expected!==id || kind!=='composer') return false;
		if (snapshot && !agentAccess()) { delete snapshot.childCount; delete snapshot.children; }
		if (snapshot?.childTicket && snapshot.childTicket!==contextTicket) delete snapshot.children;
		if (liveTicket && syncAgentStatus() && (!snapshot || snapshot.liveTicket===liveTicket)) {
			try { agentStatus.render(snapshot?.liveRows??[],snapshot?.liveCapped,snapshot?.liveMissing); } catch { clearAgentStatus(); }
		}
		if (snapshot) { delete snapshot.liveRows; delete snapshot.liveTicket; delete snapshot.liveCapped; delete snapshot.liveMissing; }
		value=snapshot;
		if (typeof observeTurn==='function') observeTurn(value?.speed?.timing);
		draw(); scheduleLayout(); return true;
	},
	sidebar(rows,expected,rev) {
		if (expected!=null && expected!==epoch || rev!=null && rev!==wakeRevision) return false;
		if (!alive || api.closing() || !showSide() || kind!=='composer') return false;
		if (rows.length!==1 || !visibleSideRows().has(rows[0].id)) return false;
		sideRow=rows[0];
		sideTip.replaceChildren();
		renderSideTip();
		return true;
	}
};
function clockVisible(){
	clearTimeout(clockTick);
	if(!document.hidden && alive && !speedDetails.hidden && !panel.hidden){
		speedKey='';drawSpeed();
	}
}
globalThis[KEY]=api;
try {
	observer=new MutationObserver(records=>{
		thinking?.dialogs(records);
		const touched=new Set();
		for (const {target,attributeName:attr} of records) {
			// The thread ID can be stable on each sidebar row while the active
			// selection moves twice. Ignore selection widgets inside chat content.
			if (attr!==pinKey && attr!==sideKey &&
				!((attr==='aria-current' || attr==='aria-selected') && target.hasAttribute(sideKey) &&
					!target.closest('[contenteditable],[data-message-id],[data-turn-key]'))) continue;
			if (touched.has(target)) editorNode=null;
			touched.add(target);
		}
		let later=false;
		for (const e of records) {
			const node=e.target, attr=e.attributeName;
			// Never defer identity changes, even A -> B -> A in one batch.
			if (attr===pinKey || attr===sideKey || editorNode && !editorNode.isConnected) return reconcile();
			if (turnMarkers.includes(attr) || node.matches(turnSelector) &&
				(!composerHasContent || !node.hasChildNodes() || ['hidden','style','class','inert','aria-hidden'].includes(attr))) later=true;
			if (companion && (attr==='data-codex-approval-surface' || attr==='data-request-input-dismiss' ||
				node.matches('[data-codex-approval-surface],[data-request-input-dismiss],[class~="@container/request-card"],[data-request-input-card],.composer-question-open') ||
				!attr && [...e.addedNodes,...e.removedNodes].some(n=>n.nodeType===1 &&
					(n.matches('[data-codex-approval-surface],[data-request-input-dismiss]') ||
					 n.querySelector('[data-codex-approval-surface],[data-request-input-dismiss]'))))) later=true;
			if (node===host || node.closest('[data-message-id],[data-turn-key]') && !node.contains(editorNode)) continue;
			// A picker can move without changing dimensions. Re-measure the new
			// toolbar before paint instead of waiting for the next data pulse.
			if (kind==='composer' && editorNode && !editorNode.contains(node) &&
				(observedSurface?.contains(node) || observedControls.includes(node)) &&
				(attr || [...e.addedNodes,...e.removedNodes].some(n=>n!==host))) scheduleLayout();
			if (pickerAttrs.includes(attr)) continue;
			if (attr==='style' || attr==='class') {
				if (node.contains(editorNode) || node.matches(footer+','+composer+',body,html') ||
					node.closest('[data-sidebar-nav-list],nav[role=navigation]')) later=true;
			} else if (!attr) {
				if ([...e.addedNodes,...e.removedNodes].some(n=>n!==host && n!==center?.button() && !n.matches?.('[data-dg-agent-status]'))) later=true;
			} else return reconcile();
		}
		if (later) schedule();
	});
	observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,
		attributeFilter:[pinKey,sideKey,...pickerAttrs,...turnMarkers,'data-codex-approval-surface','data-request-input-dismiss','data-subagent','data-agent-thread-id','data-subagent-thread-id','data-app-shell-active-page','data-tab-id','data-app-shell-tab-panel-controller',
			'data-work-side-chat','data-floating-chat-surface','data-chatgpt-composer','data-chatgpt-conversation-turn','data-dot-composer',
			'data-composer-placement','data-codex-composer','data-request-input-activity-root',
			'data-codex-composer-root','data-thread-scroll-footer','inert','style','class',
			'aria-current','aria-selected','aria-hidden','hidden','data-settings-navigation',
			'data-settings-panel-slug','contenteditable']});
	window.addEventListener('popstate',reconcile);
	window.addEventListener('hashchange',reconcile);
	window.addEventListener('resize',scheduleLayout);
	document.addEventListener('pointerdown',outside,true);
	document.addEventListener('focusin',focusOutside,true);
	document.addEventListener('keydown',escape,true);
	document.addEventListener('scroll',scheduleLayout,true);
	for (const type of ['pointerover','pointerout','focusin','focusout']) document.addEventListener(type,sideEvent,true);
	let lastMinute=Math.floor(Date.now()/60000);
	lease=setInterval(()=>{
		if (Date.now()-lastBeat>ttl) { dispose(); return; }
		if (!document.hidden && typeof showSpeedAge==='function' && speedButton.classList.contains('estimating') &&
			(!clockTick || panel.hidden || speedDetails.hidden)) showSpeedAge(true);
		const minute=Math.floor(Date.now()/60000);
		if (active() && prefs.quota && (value||desk?.request()) && (minute!==lastMinute || nextReset<=Date.now())) {
			drawQuotas();
			if (panel.matches(':popover-open')) placePopup(panel);
			if (hover.matches(':popover-open')) placePopup(hover);
			lastMinute=minute;
		}
	},1000);
	reconcile();
	if (options.resume) design?.privacy?.resume(options.resume);
	else if (restoreEntry==='rail' || Number.isInteger(restoreEntry) && restoreEntry>=0) {
		const button=restoreEntry==='rail'?center?.button():triggers[restoreEntry];
		(visible(button)?button:triggers.find(visible))?.focus({preventScroll:true});
	}
	return alive;
} catch { dispose(); return false; }
})

