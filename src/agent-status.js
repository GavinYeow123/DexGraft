// Preserve native controls. Never choose a child by list order.
function createAgentStatus(onLost,folds) {
	const skip='[hidden],[inert],[aria-hidden=true],[contenteditable],[data-message-id],[data-turn-key],'+
		'[data-settings-navigation],[data-codex-composer-root],[data-thread-scroll-footer],nav,dialog,[role=dialog],pre,code';
	const heading='section[role=presentation] > header button[aria-expanded=true]';
	const shown=node=>!!node?.isConnected && !node.closest(skip) &&
		node.checkVisibility(fullyVisible);
	const states={waiting:tr('等待中'),aborted:tr('已中断'),failed:tr('失败')};
	const work={command:tr('执行命令'),tool:tr('调用工具'),search:tr('搜索中'),edit:tr('编辑文件')};
	const live=row=>row.state==='started' || row.state==='waiting';
	const status=row=>states[row.state] || (live(row)?work[row.activity]||tr('运行中'):row.state?tr('已完成'):tr('状态未知'));
	const valid=n=>Number.isSafeInteger(n) && n>0;
	const pad=n=>String(n).padStart(2,'0');
	let section,binding,watch,mount,shadow,key,timeout,clocks=[],rows=[],flight,theme;
	let omissions,more,feedback,overflow=0,unverified=0;
	const noAgent=tr('无法唯一匹配子智能体'),noList=tr('无法唯一匹配列表入口');
	const groups=new Map(),badges=new Map();
	let supplement,hasButtons,tip,preview,visit=0,events;
	// Codex 26.1212 bundled pairs require a native avatar and theme match.
	const pairs=[
		['be806a0053d6','fd96d7a57ebf'],
		['fbade9c51600','fbcdeca6d0ad'],
		['be97c010a322','6cc4ce064b83'],
		['9575438397a4','eebbd47bda7b'],
		['cfb2ed7d2387','311c53375160'],
		['1000c8981120','a4c3ce2cb480'],
		['789d8a305e3d','a07835152d28'],
		['9bd23e610bec','3670796a1c69'],
		['ca2878fb16f6','5ffb7eba5ce3'],
		['4ae14032b3d6','165501485a75'],
		['93aecf69dfcd','72aea1af296b'],
		['81c89f374c47','7035bcea2cd6'],
		['aa6b4febb20c','2beff07ab6ca'],
		['ccf81e82dd70','7ec19c96824f'],
		['2cca1967738a','188eecd4c77c'],
		['1b6b32da822e','539013c70ba8'],
		['a394c0c3b021','09938f40f64c'],
		['9e347e9ecef0','5ccbb2046745'],
		['f014accb99fb','bd8bcbfccc38'],
		['3305cca5a1bc','75bb565ee44d'],
		['55a27f7d86e2','4f4cecd5d8cf'],
		['25344decb8e4','cfd4fccb2ac2'],
		['1913394012e2','e00741b67305'],
		['282e0efbd592','99aa4c8c65ae'],
		['8ef4212bd2ac','6d7f59c3da9b'],
		['bc7d9a1136fe','0f4f0db9f414'],
		['bba986bb0d28','f5f6e7a429f1'],
		['6905b9349ca4','e1b3ff323f5f']
	];
	function displayName(row) {
		if (!row.name) return '';
		const name=row.name.replace(/[_-]+/g,' ').trim().toLowerCase();
		return name.charAt(0).toUpperCase()+name.slice(1);
	}
	function icon(img) {
		const src=img?.getAttribute('src');
		return /^\/assets\/[a-f0-9]{12}\.svg$/.test(src)?src.slice(8,-4):null;
	}
	function palette() {
		const img=section.querySelector('[data-slot=thread-summary-panel-item-avatar-group] img,'+
			'[data-slot=thread-summary-panel-item-leading] img[aria-hidden=true]');
		const src=icon(img);
		return pairs.find(pair=>pair.includes(src))?.indexOf(src);
	}
	function ownsSummary(panel) {
		if (panel.closest(excludedSurface+',[data-chatgpt-composer]')) return false;
		const page=panel.closest('[data-app-shell-active-page]');
		const surface=panel.closest('main[data-app-shell-main-surface]');
		if (surface && surface!==editorNode.closest('main[data-app-shell-main-surface]')) return false;
		if (!page || page.contains(editorNode)) return true;
		// Since 26.1215 both active panes must share a surface.
		const pane=editorNode.closest('[data-app-shell-main-pane]');
		const thread=editorNode.closest('[data-app-shell-active-page]');
		const aside=panel.closest('aside[data-app-shell-focus-area="right-panel"]');
		return !!surface && !!pane && !!aside && page.dataset.appShellActivePage==='true' &&
			thread?.dataset.appShellActivePage==='true' && surface.contains(pane) && pane.contains(thread) &&
			surface.contains(page) && page.contains(aside) && !pane.contains(page);
	}
	function target() {
		if (document.hidden || !id || kind!=='composer' || !editorNode?.isConnected) return;
		let found;
		for (const panel of document.querySelectorAll('[data-summary-panel-variant]')) {
			if (!shown(panel) || !ownsSummary(panel)) continue;
			const bounds=panel.getBoundingClientRect();
			if (bounds.width<120 || bounds.height<=0 || bounds.left>=innerWidth || bounds.right<=0 ||
					bounds.top>=innerHeight || bounds.bottom<=0) continue;
			for (const toggle of panel.querySelectorAll(heading)) {
				if (!shown(toggle) || toggle.closest('[data-summary-panel-variant]')!==panel) continue;
				const area=toggle.closest('header').parentElement;
				const title=toggle.querySelector('span')?.textContent??toggle.textContent;
				const named=/^(子智能体|Subagents)$/i.test(title.trim());
				const group=area.querySelector(avatars);
				if (!shown(group)) {
					if (!named) continue;
					const buttons=area.querySelectorAll('button[aria-label],button[data-slot=thread-summary-panel-item-button]');
					if (![...buttons].some(b=>shown(b) && (/^(打开子代理|打开子智能体|Open subagents)$/i.test(b.getAttribute('aria-label')) ||
						b.querySelector('[data-slot=thread-summary-panel-item-leading] img[aria-hidden=true]')))) continue;
				}
				if (found) return;
				found=area;
			}
		}
		return found;
	}

	function cancel(message='') {
		flight?.stop.abort();
		flight=null;
		if (feedback) feedback.textContent=message;
	}
	function nativePanels() {
		return [...document.querySelectorAll('[role=tabpanel][data-app-shell-tab-panel-controller=right][data-tab-id]')]
			.filter(p=>p.dataset.tabId==='subagents:'+id && shown(p));
	}
	function clickable(b) {
		return b?.matches('button[type=button]:enabled:not([aria-disabled=true])') && shown(b);
	}
	function matches(button,row) {
		const name=button.querySelector(':scope > span > span:first-child > span:first-child')?.textContent.trim();
		const src=icon(button.querySelector(':scope > img[aria-hidden=true]'));
		if (!name || !src) return;
		if (name!==displayName(row)) return false;
		if (pairs.some(pair=>pair.includes(src))) return pairs[row.avatar]?.includes(src);
	}
	const nativeGroup='[data-slot=thread-summary-panel-item-group]';
	// A match is unique only after accounting for every group and page.
	function scan(panel,row) {
		const groups=new Set(panel.querySelectorAll(nativeGroup)),unsafe={ambiguous:true};
		let hit,page;
		for (const h of panel.querySelectorAll('section > h2')) {
			if (!shown(h)) continue;
			const total=/^(活跃|已结束|Active|Done)\s*·\s*(\d+)$/i.exec(h.textContent.trim());
			const group=h.nextElementSibling;
			if (!total || !groups.delete(group) || group.tagName!=='DIV' || !shown(group)) return unsafe;
			const candidates=group.querySelectorAll('button'),count=candidates.length;
			for (const b of candidates) {
				const same=matches(b,row);
				if (!clickable(b) || same==null || same && hit) return unsafe;
				if (same) hit=b;
			}
			const more=group.nextElementSibling;
			if (clickable(more) && /^(?:Show \d+ more|显示另外\s*\d+\s*个|再显示\s*\d+\s*个)$/i.test(more.textContent.trim())) {
				if (count>=Number(total[2])) return;
				page??={more,count,key:total[1].toLowerCase()};
			} else if (count!==Number(total[2])) return;
		}
		return groups.size?unsafe:page||{hit};
	}
	const nativeRow='button[data-slot=thread-summary-panel-item-button]';
	const avatars='[data-slot=thread-summary-panel-item-avatar-group]';
	function controls(){
		return [...section.querySelectorAll(nativeRow)].filter(b=>clickable(b) &&
			/^(打开子代理|打开子智能体|Open subagents)$/i.test(b.ariaLabel) && b.querySelector(avatars));
	}
	function unique(row) {
		const name=displayName(row);
		return name && pairs[row.avatar] && rows.filter(r=>
			displayName(r)===name && r.avatar===row.avatar).length===1;
	}
	function describe(button,reason) {
		button.ariaDisabled=reason?'true':null;
		button.ariaDescription=reason||null;
	}
	// Undefined on a list, null on an ambiguous or transitioning detail view.
	function backButton(panel) {
		const buttons=[...panel.querySelectorAll('button[aria-label]')].filter(b=>shown(b) &&
			/^(返回子代理列表|返回子智能体|Back to subagents)$/i.test(b.ariaLabel));
		if (!buttons.length) return;
		if (buttons.length!==1 || !clickable(buttons[0]) || [...panel.querySelectorAll(nativeGroup)].some(shown)) return null;
		return buttons[0];
	}
	function listReason(panels,native) {
		const single=panels.length===1,previous=single && backButton(panels[0]);
		const text=previous?tr('返回列表'):tr('查看全部');
		if (more.textContent!==text) more.textContent=text;
		if (single) return previous?'':previous===null?noList:tr('子智能体标签页已打开');
		return panels.length || native.length!==1?noList:'';
	}
	function updateListControl() {
		if (!key || more.hidden || flight) return;
		const reason=listReason(nativePanels(),controls());
		if ((more.ariaDescription||'')===reason) return;
		if (feedback.textContent===more.ariaDescription) feedback.textContent='';
		describe(more,reason);
	}
	function bound() {
		if (binding!==epoch || !agentAccess() || !prefs.agentLive || options.blocked ||
				document.hidden || !editorNode?.isConnected) return false;
		const here=locate();
		return here.id===id && here.editor===editorNode;
	}
	function open(button,row) {
		dismiss();
		if (!bound() || target()!==section || !button.isConnected || row && !rows.includes(row)) return;
		if (!clickable(button)) return cancel(button.ariaDescription || (row?noAgent:noList));
		cancel();
		const native=controls();
		const panels=nativePanels(),current=panels[0];
		if (!row) {
			const reason=listReason(panels,native);
			describe(more,reason);
			if (reason) return cancel(reason);
		} else if (!unique(row) || panels.length>1) return cancel(noAgent);
		const name=row && displayName(row);
		if (!current && native.length!==1) return cancel(noList);
		const stop=new AbortController();
		const pending=flight={stop,button,row};
		button.ariaBusy='true';
		feedback.textContent=row?tr('正在打开子智能体…'):tr('正在打开列表…');
		let timer,back=false,pages=0;
		const loaded=new Map(),started=performance.now();
		const signal=stop.signal;
		const finish=e=>{
			if(flight?.stop!==stop)return;
			if(e?.key==='Escape' && e.target===mount)e.preventDefault();
			cancel();
			updateListControl();
		};
		signal.addEventListener('abort',()=>{
			clearTimeout(timer);
			pending.button.ariaBusy=null;
		},{once:true});
		for (const event of ['pointerdown','keydown','wheel','visibilitychange'])
			document.addEventListener(event,finish,{capture:true,signal});
		if (!current) native[0].click();
		function step() {
			if (signal.aborted || !bound() || row && !rows.some(r=>
					r.slot===row.slot && r.avatar===row.avatar && displayName(r)===name)) return finish();
			if (performance.now()-started>2200) return cancel(tr('打开超时，请重试'));
			const panels=nativePanels(),panel=panels[0];
			if (panels.length>1) return cancel(noList);
			if (panel) {
				const previous=backButton(panel);
				if (previous===null) return cancel(noList);
				if (previous && !back) {
					back=true;
					previous.click();
				} else if (!previous) {
					if (!row) return finish();
					if (!unique(row)) return cancel(noAgent);
					const found=scan(panel,row);
					if (found?.ambiguous) return cancel(noAgent);
					if (found?.hit) {
						finish();
						const current=nativePanels();
						if (current.length===1 && current[0]===panel && clickable(found.hit) && matches(found.hit,row)) {
							folds.returnTo={name,avatar:row.avatar,group:button.closest('section')?.dataset.group};
							found.hit.click();
						}
						return;
					}
					// React can reuse the same control, or replace it before data arrives.
					if (found?.more && pages<3 && found.count>(loaded.get(found.key)??-1)) {
						pages++;
						loaded.set(found.key,found.count);
						found.more.click();
					}
				}
			}
			timer=setTimeout(step,80);
		}
		if (!signal.aborted) step();
	}
	function group(name,label) {
		const area=element(shadow,'section');
		area.dataset.group=name;
		const toggle=btn(area,'toggle');
		span(toggle,null,label);
		const count=span(toggle,'count');
		const detail=span(toggle,'detail');
		const list=div(area);
		list.id='dg-'+name;
		list.role='list';
		list.ariaLabel=label;
		toggle.setAttribute('aria-controls',list.id);
		toggle.onclick=e=>{
			if (!e.isTrusted || binding!==epoch || target()!==section) return;
			list.hidden=!list.hidden;
			folds[name]=list.hidden;
			toggle.ariaExpanded=String(!list.hidden);
			cancel();
			tick();
		};
		groups.set(name,{area,toggle,count,detail,list});
	}
	function build() {
		mount=document.createElement('div');
		mount.lang=uiLocale;
		mount.setAttribute('data-dg-agent-status','');
		shadow=auxShadow(mount,section,'agents');
		tip=div(shadow,'agent-tip');
		tip.popover='manual';
		tip.role='tooltip';
		tip.id='dg-agent-tip';
		// Esc stays local. Native editors and tabs keep their shortcuts.
		shadow.addEventListener('keydown',e=>{
			if(e.key!=='Escape' || !e.isTrusted || e.defaultPrevented || e.isComposing ||
				e.altKey || e.ctrlKey || e.shiftKey || e.metaKey || !bound() || target()!==section)return;
			const panels=nativePanels(),back=panels.length===1 && backButton(panels[0]);
			if(back){ e.preventDefault();e.stopPropagation();back.click(); }
		});
		supplement=btn(shadow,'supplement');
		supplement.onclick=e=>{
			if (!e.isTrusted || !bound() || target()!==section || supplement.hidden) return;
			cancel();
			folds.extra=!folds.extra;
			render(rows,overflow,unverified);
		};
		group('issues',tr('异常'));
		group('running',tr('进行中'));
		group('unknown',tr('状态未知'));
		group('finished',tr('已完成'));
		supplement.setAttribute('aria-controls',[...groups.values()].map(g=>g.list.id).join(' '));
		const foot=div(shadow,'omissions');
		omissions=span(foot);
		more=btn(foot,null,tr('查看全部'));
		more.onclick=e=>{if (e.isTrusted) open(more);};
		feedback=div(shadow);
		feedback.role='status';
		feedback.ariaAtomic='true';
	}
	function unmark(){
		dismiss();
		events?.abort();
		for(const badge of badges.values()) badge.remove();
		badges.clear();
	}
	function clear() {
		unmark();
		cancel();
		clearTimeout(timeout);
		clocks=[];
		rows=[];
		overflow=unverified=0;
		key=null;
		for(const {list} of groups.values()) list.replaceChildren();
		mount?.remove();
	}
	function reset() {
		watch?.disconnect();
		section=watch=binding=null;
		clear();
	}
	function lost() {
		reset();
		onLost?.();
	}
	function recheck() {
		// Opening a right tab can temporarily move the summary offscreen.
		// The short navigation transaction verifies the composer separately.
		if (section && (binding!==epoch || !flight && target()!==section ||
				section.querySelector(':scope > header button[aria-expanded=false]'))) return lost();
		if(key && !flight) render(rows,overflow,unverified);
		updateListControl();
	}
	function sync() {
		if (flight && binding===epoch && !document.hidden && editorNode?.isConnected) return true;
		const next=target();
		if (section && (next!==section || epoch!==binding)) { reset(); return false; }
		if (!next) return false;
		if (!section) {
			section=next;
			binding=epoch;
			watch=new MutationObserver(recheck);
			watch.observe(section,{subtree:true,childList:true,characterData:true,attributes:true,
				attributeFilter:['aria-expanded','aria-hidden','aria-label','aria-disabled','disabled','hidden','inert','data-slot','src','class','style']});
		}
		if (key && mount.parentElement!==section) section.append(mount);
		if (key) render(rows,overflow,unverified);
		updateListControl();
		return true;
	}
	function format(ms) {
		const seconds=Math.floor(ms/1000);
		return (seconds>=3600?pad(Math.floor(seconds/3600))+':':'')+
			pad(Math.floor(seconds/60)%60)+':'+pad(seconds%60);
	}
	function dismiss(){
		if(!preview)return false;
		const {button,delay,timer,title,slot}=preview;
		preview=null;
		clearTimeout(delay);
		clearInterval(timer);
		if(title)button.title=title;
		if(button.getRootNode()===shadow)button.removeAttribute('aria-describedby');
		if(isOpen(tip))tip.hidePopover();
		tip.replaceChildren();
		if(slot)notifyRunner();
		return !!slot;
	}
	function inspect(button,row){
		if(!valid(row.slot))return;
		const listen=(type,fn)=>button.addEventListener(type,e=>{
			if(e.isTrusted && e.pointerType!=='touch')fn();
		},{signal:events.signal});
		const leave=()=>{if(preview?.button===button)dismiss();};
		const enter=()=>{
			if(preview?.button===button || flight)return;
			dismiss();
			const p=preview={button,row};
			p.delay=setTimeout(()=>{
				if(p!==preview)return;
				if(!bound() || target()!==section || !shown(button) || !rows.includes(row))return dismiss();
				p.slot=row.slot;
				visit++;
				if(button.getRootNode()===shadow){
					p.title=button.title;
					button.removeAttribute('title');
					button.setAttribute('aria-describedby',tip.id);
				}
				tip.textContent=tr('读取中…');
				placeTip(tip,button,true);
				notifyRunner();
			},230);
		};
		listen('pointerenter',enter);
		listen('focus',enter);
		listen('pointerleave',leave);
		listen('blur',leave);
		listen('click',leave);
	}
	function detail(d){
		const p=preview;
		if(!p?.slot || d?.slot!==p.slot || d.visit!==visit)return;
		if(!shown(p.button) || !bound())return dismiss();
		tip.replaceChildren();
		const r=p.row,head=div(tip,'tip-head');
		strong(head,null,displayName(r)||tr`子智能体 ${r.slot}`);
		span(head,null,status(r));
		const line=(name,value)=>{
			const el=div(tip);
			span(el,null,name);
			return strong(el,null,value||'—');
		};
		line(d.assigned?tr('指派模型'):tr('最近响应模型'),d.model);
		line(tr('档位'),d.effort);
		const elapsed=line(tr('本轮用时')),age=line(tr('最近活动'));
		if(prefs.context)line(d.prior?tr('上次窗口'):tr('上下文占用'),d.capacity?
			contextPercent(100*d.tokens/d.capacity)+' · '+short(d.tokens)+' / '+short(d.capacity):null);
		line(tr('累计 Token'),fmt(d.total)+(d.partial?tr(' · 部分'):''));
		const update=()=>{
			const now=Date.now(),end=live(r)?now:r.endedAt;
			if(r.startedAt && end>=r.startedAt && end<=now)
				elapsed.textContent=format(end-r.startedAt)+(r.approximate?' · '+tr('估算'):'');
			if(d.lastAt && now>=d.lastAt)age.textContent=tr`${format(now-d.lastAt)} 前`;
		};
		update();
		clearInterval(p.timer);
		p.timer=setInterval(update,1000);
		placeTip(tip,p.button,true);
	}
	// One clock for expanded active rows only. Finished durations stay fixed.
	function tick() {
		clearTimeout(timeout);
		if (!flight && !section?.isConnected || epoch!==binding || document.hidden) return lost();
		const now=Date.now();
		let running=false;
		for (const {node,row,list} of clocks) {
			if (list.hidden) continue;
			const active=live(row), end=active?now:row.endedAt;
			if (!valid(row.startedAt) || !valid(end) || end<row.startedAt || end>now) {
				if (node.textContent!=='—') node.textContent='—';
				node.removeAttribute('datetime');
				continue;
			}
			const duration=end-row.startedAt;
			if (!active && node.dateTime) continue;
			node.textContent=format(duration);
			node.dateTime='PT'+Math.floor(duration/1000)+'S';
			if (active) running=true;
		}
		if (running) timeout=setTimeout(tick,1000);
	}
	function add(list,row) {
		const line=div(list);
		line.role='listitem';
		line.dataset.state=row.state||'unknown';
		const button=btn(line,'agent');
		const number=valid(row.slot)?row.slot:rows.indexOf(row)+1;
		const name=displayName(row)||tr`子智能体 ${number}`;
		const face=span(button,'face');
		face.ariaHidden='true';
		face.dataset.initial=Array.from(name)[0];
		const asset=pairs[row.avatar]?.[theme];
		if (asset) {
			const img=element(face,'img','avatar');
			img.alt='';
			img.draggable=false;
			img.onerror=()=>{img.hidden=true;face.classList.add('missing');};
			img.src='/assets/'+asset+'.svg';
		}
		const body=span(button,'body');
		const identity=span(body,'identity');
		element(identity,'bdi','name',name);
		if (row.name && rows.some(other=>other!==row && displayName(other)===name))
			span(identity,'index','#'+number);
		const extra=row.state==='started'?work[row.activity]:states[row.state];
		if (extra) span(body,'state',extra);
		clock(button,row,list);
		const state=status(row);
		button.title=name+' · '+state;
		if (valid(row.slot)) button.dataset.slot=String(row.slot);
		const matched=!hasButtons && unique(row);
		if(matched)inspect(button,row);
		const reason=hasButtons?tr('仅供查看，请从原生列表打开详情'):!matched?noAgent:'';
		describe(button,reason);
		if (reason) button.title+=' · '+reason;
		else button.ariaDescription=state+' · '+timeLabel(row);
		button.onclick=e=>{if (e.isTrusted) open(button,row);};
		const pending=flight?.row;
		if (pending && matched && pending.slot===row.slot && pending.avatar===row.avatar && displayName(pending)===name) {
			flight.button=button;
			button.ariaBusy='true';
		}
	}
	const timeLabel=row=>tr('本轮用时')+(row.approximate?' · '+tr('根据主会话通知估算用时'):'');
	function clock(parent,row,list){
		const node=element(parent,'time');
		node.ariaDescription=node.title=timeLabel(row);
		clocks.push({node,row,list});
	}
	// Decorate only unique visible pairs without changing native controls.
	function inline(items,buttons){
		const found=new Map();
		if(overflow || unverified)return found;
		for(const b of buttons){
			const names=b.querySelectorAll('[data-slot=thread-summary-panel-item-label]');
			const imgs=b.querySelectorAll('[data-slot=thread-summary-panel-item-leading] img');
			if(names.length!==1 || imgs.length!==1 || !shown(names[0]) || !imgs[0].checkVisibility())continue;
			const name=names[0].textContent.trim(),src=icon(imgs[0]);
			const row=items.find(r=>displayName(r)===name && pairs[r.avatar]?.includes(src));
			if(row && unique(row))found.set(row,found.has(row)?null:b);
		}
		for(const [r,b] of found)if(!b)found.delete(r);
		return found;
	}
	function mark(b,row){
		const tag=span(b);
		tag.dataset.dgAgentTime='';
		const view=auxShadow(tag,section,'agent-time');
		span(view,row.state,status(row)+' · ');
		clock(view,row,tag);
		badges.set(row,tag);
		inspect(b,row);
	}
	function render(data,capped=0,missing=0) {
		if (!Array.isArray(data) || !data.length && !capped && !missing) return clear();
		if (!section || epoch!==binding) return;
		const buttons=[...section.querySelectorAll(nativeRow+':has([data-slot=thread-summary-panel-item-leading] img)')]
			.filter(b=>shown(b) && !b.querySelector(avatars));
		hasButtons=!!buttons.length;
		const canList=!hasButtons || controls().length===1 || nativePanels().length===1;
		const next=JSON.stringify([data,capped,missing,folds.extra,hasButtons,canList]),mode=palette();
		// Identical pulses must keep the row objects captured by trusted controls.
		if(key!==next){
			rows=data;
			overflow=capped;unverified=missing;
		}
		const direct=inline(rows,buttons);
		if(mount)auxTheme(mount,section);
		if(key===next && theme===mode && direct.size===badges.size &&
			[...direct].every(([row,b])=>badges.get(row)?.parentElement===b))return restore();
		unmark();
		events=new AbortController();
		if (!mount) build();
		const focus=shadow.activeElement;
		key=next;
		theme=mode;
		supplement.hidden=!hasButtons || direct.size===rows.length;
		supplement.ariaExpanded=String(!!folds.extra);
		supplement.textContent=folds.extra?tr('收起状态摘要'):tr('展开状态摘要');
		omissions.parentElement.hidden=!capped && !missing;
		omissions.textContent=[capped?tr`超限 ${fmt(capped)} 个`:'',
			missing?tr`未核实 ${fmt(missing)} 个`:''].filter(Boolean).join(' · ');
		more.hidden=!canList || !capped && !missing;
		if (!flight || !flight.row && more.hidden) cancel();
		updateListControl();
		clocks=[];
		const parts={issues:[],running:[],unknown:[],finished:[]};
		for(const row of rows){
			if(direct.has(row))mark(direct.get(row),row);
			else if(!hasButtons || folds.extra)
				parts[!row.state?'unknown':live(row)?'running':row.state==='completed'?'finished':'issues'].push(row);
		}
		for(const [name,{area,toggle,detail,count,list}] of groups) {
			const items=parts[name];
			area.hidden=!items.length;
			list.hidden=folds[name]??(name==='finished' && items.length>=3 && (rows.length>items.length || !!capped || !!missing));
			toggle.ariaExpanded=String(!list.hidden);
			if(list.hidden && items.length>Number(count.textContent) && count.textContent &&
				matchMedia('(prefers-reduced-motion:no-preference)').matches)
				count.animate([{background:'var(--wash)'},{}],650);
			count.textContent=items.length?String(items.length):'';
			detail.textContent=['failed','aborted','waiting'].flatMap(state=>{
				const n=items.filter(r=>r.state===state).length;
				return n?[states[state]+' '+n]:[];
			}).join(' · ');
			list.replaceChildren();
			for(const row of items) add(list,row);
		}
		if (mount.parentElement!==section) section.append(mount);
		tick();
		restore(focus);
	}
	function restore(focus) {
		const back=folds.returnTo;
		let dest,group;
		if(back && !flight && !nativePanels().length && rows.length){
			delete folds.returnTo;
			if(document.activeElement!==document.body)return;
			const r=rows.find(r=>r.avatar===back.avatar && displayName(r)===back.name);
			if(r && unique(r))dest=badges.get(r)?.parentElement || shadow.querySelector('[data-slot="'+r.slot+'"]');
			group=groups.get(back.group);
		}else{
			if(!focus || focus.checkVisibility())return;
			group=groups.get(focus.closest('section')?.dataset.group);
			if(focus.dataset.slot)dest=shadow.querySelector('[data-slot="'+focus.dataset.slot+'"]');
		}
		if(dest?.closest('[role=list]')?.hidden)dest=dest.closest('section').querySelector('.toggle');
		const all=[...groups.values()],index=all.indexOf(group);
		const fallback=all.slice(index+1).concat(all).find(g=>!g.area.hidden)?.toggle;
		const next=dest || fallback || (!supplement.hidden?supplement:!more.hidden?more:section.querySelector(heading));
		next?.focus(noScroll);
		if(back && next?.matches('.agent'))next.scrollIntoView({block:'nearest',inline:'nearest'});
	}
	return {sync,render,dispose:reset,dismiss,detail,slot:()=>preview?.slot,visit:()=>visit,
		moved:el=>{if(preview && (el===window || el.contains?.(mount) || el.contains?.(preview.button)))dismiss();}};
}
