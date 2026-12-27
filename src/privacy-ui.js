// The sidebar uses a lighter 16px cut of the two links so Codex can size it
// like its other leading icons. Keep the full docs/brand mark in the panel.
function graftMark(parent,mono=false) {
	const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg');
	svg.setAttribute('viewBox',mono?'0 0 16 16':'0 0 96 96');
	svg.ariaHidden='true';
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
function createPrivacyUI(body,filter,optionsHead) {
	const box=element(body,'section','dg-privacy');
	const tab=categories.querySelector('[data-module=privacy]');
	const reminder=div(panel,'dg-draft');
	reminder.id='dg-unsaved';
	panel.prepend(reminder);
	reminder.setAttribute('role','status');
	box.hidden=reminder.hidden=true;
	const dict=privacyMessages();
	let lang=policy.language, serial=options.resume?.ticket??0, pending=null, feedback=privacyFailure||'';
	const t=(key,locale=lang)=>dict[key][locale==='en'?1:0];
	const texts=[];
	function label(parent,tag,cls,key) {
		const node=element(parent,tag,cls);
		texts.push([node,key]);
		return node;
	}
	const header=div(box,'dg-p-head');
	const languageLabel=label(header,'label',null,'language');
	const language=element(header,'select','dg-language');
	languageLabel.htmlFor=language.id='dg-language';
	languageLabel.addEventListener('click',e=>{if(!e.isTrusted)e.preventDefault();},true);
	for(const [id,text] of [['zh-CN','简体中文'],['en','English']])element(language,'option',null,text).value=id;
	// The Display shortcut commits only the saved grants. Never submit the privacy draft here.
	const picker=div(optionsHead,'dg-language-link');
	const title=element(picker,'label',null,t('language'));
	const locale=language.cloneNode(true);
	locale.className=title.htmlFor=locale.id='dg-display-language';
	const languageItem=[picker,[...dict.language,language.textContent,'中文'].join(' ').toLowerCase(),dict.language.map(s=>s.toLowerCase())];
	picker.append(locale);
	const receipt=span(picker,'hint');
	receipt.role='status';
	receipt.id='dg-language-status';
	locale.setAttribute('aria-describedby',receipt.id);
	let direct=false;
	const otherDraft=()=>[...amountDrafts].some(([k,v])=>!validAmount(k,v)) || controls.get('thinkingCustom')?.ariaInvalid==='true' ||
		!jsonBox.hidden && jsonBox.value && jsonBox.value!==sharePreferences();
	const editingDraft=()=>lang!==policy.language || [...entries.keys()].some(k=>selected(k)!==policy[k]) ||
		categories.querySelector('.dg-unsaved') || otherDraft();
	function displayLanguage(){
		const blocked=editingDraft();
		locale.disabled=!policy.reviewed || !!pending || !!blocked;
		locale.value=pending?.value?.language||policy.language;
		receipt.textContent=blocked?t('pendingEdits',uiLocale):
			pending?t('saving'):direct && feedback?t(feedback):'';
		receipt.hidden=!receipt.textContent;
	}
	body.addEventListener('input',e=>{
		if(category==='display' && e.target.inputMode==='decimal')displayLanguage();
	});
	locale.onchange=e=>{
		const {reviewed,...saved}=policy;
		if(e.isTrusted && reviewed && !pending && !locale.disabled && !editingDraft() && alive && editing &&
			!document.hidden && !hostModal() && category==='display' && locale.checkVisibility(fullyVisible) &&
			locale.value!==saved.language && ['en','zh-CN'].includes(locale.value)){
			submit('save',{...saved,language:locale.value},true);
		}
		displayLanguage();
	};
	const intro=element(box,'p','dg-intro');
	const port=label(box,'p','dg-port','port');
	const choices=div(box,'dg-p-choices');
	const glyphs={
		content:'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6M9 16h4',
		history:'M3 5v5h5M3.5 10a9 9 0 1 1 2 8M12 7v5l3 2',
		retention:'M4 6a8 3 0 1 0 16 0a8 3 0 1 0-16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0',
		pricing:'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M3 12h18M12 3q-8 9 0 18q8-9 0-18'
	};
	const entries=new Map();
	const draft={};
	// Preserve the chosen duration in this draft. Only the submitted policy
	// uses memory-only storage while cross-session access is off.
	const selected=name=>name==='retention'&&!draft.history?'memory':draft[name];
	const visible=()=>alive && !panel.hidden && editing && !settings.hidden && category==='privacy' &&
		!box.hidden && !document.hidden && box.checkVisibility();
	const trusted=(e,node)=>e.isTrusted && !pending && !node.disabled && visible() && node.checkVisibility();
	for(const [name,key] of [['content','content'],['history','history'],['retention','retention'],['pricing','price']]) {
		const row=element(choices,'label','dg-p-line');
		const ns='http://www.w3.org/2000/svg',icon=document.createElementNS(ns,'svg');
		icon.setAttribute('viewBox','0 0 24 24');
		icon.ariaHidden='true';
		const path=document.createElementNS(ns,'path');
		path.setAttribute('d',glyphs[name]);
		icon.append(path);row.append(icon);
		const labels=span(row);
		label(labels,'strong',null,key);
		const desc=span(labels,'dg-p-explain');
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
	const price=label(box,'button','pt-agent-permission','priceOff');
	price.onclick=e=>{if(trusted(e,price))design.showCategory('display','priceUpdates');};
	const separate=label(box,'p','dg-addon','separate');
	// Keep the cache action and its consequences visible even when search filters the retention field.
	const cache=div(choices,'dg-addon dg-cache-line');
	entries.get('retention').input.parentElement.after(cache);
	const consequence=label(cache,'span',null,'cache');
	consequence.id='dg-clear-effect';
	const help=infoDisclosure(cache,cache,t('details'),t('time'),{buttonClass:'dg-cache-info',noteClass:'dg-cache-note',title:''});
	const footer=div(box,'dg-p-actions dg-draft-bar');
	const save=btn(footer,'dg-p-apply');
	const discard=btn(footer,'dg-p-discard');
	const clear=btn(cache,'dg-p-clear');
	clear.setAttribute('aria-describedby',consequence.id);
	const note=div(box,'dg-p-result');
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
		topics.set(input.parentElement,[...dict[key],...(dict[key+'Info']||[]),...terms]);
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
		header.toggleAttribute('data-unsaved',lang!==policy.language);
		language.value=lang;language.disabled=!!pending || !!policy.blocked;
		language.ariaLabel=t('language');
		intro.textContent=(policy.reviewed?'':t('paused')+' · '+t(policy.blocked?'blocked':'missing')+' ')+t('info');
		help.button.ariaLabel=t('details');
		help.setText(t('time'));
		for(const [el,key] of texts)el.textContent=t(key);
		for(const [name,{key,input,desc}] of entries) {
			input.parentElement.toggleAttribute('data-unsaved',selected(name)!==policy[name]);
			input.disabled=!!pending || !!policy.blocked || name==='retention'&&!draft.history;
			input.ariaLabel=t(key);
			if(name==='retention') {
				for(const opt of input.options) opt.textContent=opt.value==='memory'?t('memory'):
					opt.value+(lang==='en'?(opt.value==='1'?' day':' days'):' 天');
				input.value=selected(name);
				const removing=selected(name)==='memory' && policy.retention!=='memory';
				desc.hidden=!removing;
				desc.textContent=removing?t('remove'):'';
				if(removing)input.setAttribute('aria-describedby',desc.id);
				else input.removeAttribute('aria-describedby');
			} else {
				input.checked=draft[name];
				desc.textContent=t(key+'Info');
				if(name==='pricing')price.hidden=!policy.pricing || !draft.pricing || prefs.priceUpdates!==false;
			}
		}
		reminder.lang=lang;
		const changes=[...(lang!==policy.language?[t('language')]:[])];
		for(const [name,{key}] of entries)if(selected(name)!==policy[name])changes.push(t(key));
		const changed=changes.length>0;
		reminder.textContent=[t('dirty'),...changes].join(' · ');
		markDraft(changed && pending?.action!=='save');
		save.disabled=!!pending || !!policy.blocked || (!changed && policy.reviewed);
		discard.textContent=t('discard');
		discard.hidden=!changed;
		discard.disabled=!!pending;
		clear.disabled=!!pending;
		save.textContent=t('apply');
		clear.textContent=t('clear');
		if(feedback==='chatDraft' && !categories.querySelector('[data-module=chats].dg-unsaved') ||
			feedback==='pendingEdits' && !otherDraft())feedback='';
		note.textContent=pending?t('saving'):feedback?t(feedback):'';
		note.hidden=!note.textContent;
		note.classList.toggle('dg-error',feedback.includes('failed'));
		if (!box.hidden) filter();
	}
	language.onchange=e=>{
		if(trusted(e,language)) { lang=language.value==='en'?'en':'zh-CN'; feedback=''; }
		paint();
	};
	function submit(action,value,display=false) {
		direct=display;
		if(value && value.language!==policy.language)settings.inert=true;
		pending={action,ticket:++serial};
		if(value)pending.value=value;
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
	save.onclick=e=>{
		if(!trusted(e,save))return;
		if(lang!==policy.language){
			if(categories.querySelector('[data-module=chats].dg-unsaved')){feedback='chatDraft';paint();return;}
			if(otherDraft()){feedback='pendingEdits';paint();return;}
		}
		submit('save',{language:lang,...draft,retention:selected('retention')});
	};
	clear.onclick=e=>{if(trusted(e,clear))submit('clear');};
	function deliver(next,gen,ticket,result) {
		if(!alive || !pending || gen!==generation || pending.ticket!==ticket)return false;
		const clearing=pending.action==='clear';
		pending=null;
		settings.inert=false;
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
		if(direct)displayLanguage();
		if(policy.language!==uiLocale && (result==='saved'||result==='cleanup-failed')){
			if(direct && category==='display' && !document.hidden && picker.checkVisibility())
				return center?.fromRail()?'display-rail':'display';
			return !visible()?'hidden':center?.fromRail()?'rail':'settings';
		}
		return true;
	}
	function resume({where,result}) {
		if(where==='hidden'||!center)return;
		center.open('settings',where.endsWith('rail'));
		direct=where.startsWith('display');
		category=direct?'display':'privacy';
		feedback=result;
		syncControls();
		queueMicrotask(()=>(direct?locale:language).focus(noScroll));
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
		if(category==='display')displayLanguage();
		if(!box.hidden) paint();
	}
	const failure=()=>['failed','cleanup-failed'].includes(feedback)?feedback:'';
	function reset(keepDraft) {
		if(!keepDraft){markDraft(false);if(pending?.action!=='save'){copyPolicy();feedback=failure();}}
		box.hidden=true;
		placeReminder();
	}
	copyPolicy();
	return {section,reset,deliver,resume,failure,topics,languageItem,request:()=>pending};
}
