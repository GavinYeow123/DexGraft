// Decorate only the expanded local summary. Keep native rows, tabs and
// navigation in the host. Never choose a child by list order.
function createAgentStatus(onLost) {
	const skip='[hidden],[inert],[aria-hidden=true],[contenteditable],[data-message-id],[data-turn-key],'+
		'[data-settings-navigation],[data-codex-composer-root],[data-thread-scroll-footer],nav,dialog,[role=dialog],pre,code';
	const heading='section[role=presentation] > header button[aria-expanded=true]';
	const shown=node=>!!node?.isConnected && !node.closest(skip) &&
		node.checkVisibility({visibilityProperty:true,opacityProperty:true});
	const states={waiting:tr('等待中'),aborted:tr('已中断'),failed:tr('失败')};
	const work={command:tr('执行命令'),tool:tr('调用工具'),search:tr('搜索中'),edit:tr('编辑文件')};
	const live=row=>row.state==='started' || row.state==='waiting';
	const valid=n=>Number.isSafeInteger(n) && n>0;
	const pad=n=>String(n).padStart(2,'0');
	let section,binding,watch,mount,shadow,key,timeout,clocks=[],rows=[],flight,theme;
	let omissions,more,feedback,overflow=0,unverified=0;
	const noAgent=tr('无法唯一匹配子智能体'),noList=tr('无法唯一匹配列表入口');
	const groups=new Map(),badges=new Map();
	let attention,only=false,hasButtons;
	// Dark/light assets in Codex 26.1212. Resolve only already bundled files;
	// require an actual native avatar to confirm the table and color mode.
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
		// Codex 26.1215 puts the summary in its own active page beside the main
		// pane. Require both branches of the same surface, not just two active flags.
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
		const label=button.querySelector(':scope > span > span:first-child > span:first-child');
		const img=button.querySelector(':scope > img[aria-hidden=true]');
		return label?.textContent.trim()===displayName(row) && pairs[row.avatar]?.includes(icon(img));
	}
	// Never use the task preview. Count every loaded native row before
	// resolving a name/avatar pair, including hidden pages of completed work.
	function scan(panel,row) {
		const hits=[];
		let count=0;
		for (const h of panel.querySelectorAll('section > h2')) {
			if (!shown(h)) continue;
			const total=/^(?:活跃|已结束|Active|Done)\s*·\s*(\d+)$/i.exec(h.textContent.trim());
			if (!total) continue;
			const group=h.nextElementSibling;
			if (!group?.matches('div[data-slot=thread-summary-panel-item-group]')) return;
			const candidates=[...group.querySelectorAll('button[type=button]')].filter(clickable);
			if (candidates.length!==Number(total[1])) {
				const more=group.nextElementSibling;
				if (candidates.length<Number(total[1]) && clickable(more) &&
					/^(?:Show \d+ more|显示另外\s*\d+\s*个|再显示\s*\d+\s*个)$/i.test(more.textContent.trim())) return {more};
				return;
			}
			count+=candidates.length;
			hits.push(...candidates.filter(b=>matches(b,row)));
		}
		if (hits.length>1) return {ambiguous:true};
		if (count && hits.length===1) return {hit:hits[0]};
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
	function listReason(panels,native) {
		if (panels.length===1) return tr('子智能体标签页已打开');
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
		let timer,back=false;
		const viewed=new Set(),started=performance.now();
		const signal=stop.signal;
		const finish=()=>{if (flight?.stop===stop) cancel();};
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
				if (!row) return finish();
				const previous=[...panel.querySelectorAll('button[aria-label]')].filter(b=>clickable(b) &&
					/^(返回子代理列表|返回子智能体|Back to subagents)$/i.test(b.ariaLabel));
				if (previous.length===1 && !back) {
					back=true;
					previous[0].click();
				} else if (!previous.length) {
					if (!unique(row)) return cancel(noAgent);
					const found=scan(panel,row);
					if (found?.ambiguous) return cancel(noAgent);
					if (found?.hit) {
						finish();
						const current=nativePanels();
						if (current.length===1 && current[0]===panel && clickable(found.hit) && matches(found.hit,row)) found.hit.click();
						return;
					}
					if (found?.more && !viewed.has(found.more) && viewed.size<3) {
						viewed.add(found.more);
						found.more.click();
					}
				}
			}
			timer=setTimeout(step,80);
		}
		if (!signal.aborted) step();
	}
	function group(name) {
		const area=element(shadow,'section');
		area.dataset.group=name;
		const toggle=element(area,'button','toggle');
		toggle.setAttribute('aria-expanded','true');
		const title=element(toggle,'span');
		const count=element(toggle,'span','count');
		const list=element(area,'div');
		list.id='dg-'+name;
		list.setAttribute('role','list');
		toggle.setAttribute('aria-controls',list.id);
		toggle.onclick=e=>{
			if (!e.isTrusted || binding!==epoch || target()!==section) return;
			list.hidden=!list.hidden;
			toggle.setAttribute('aria-expanded',String(!list.hidden));
			cancel();
			tick();
		};
		groups.set(name,{area,toggle,title,count,list});
	}
	function build() {
		mount=document.createElement('div');
		mount.lang=uiLocale;
		mount.setAttribute('data-dg-agent-status','');
		shadow=mount.attachShadow({mode:'open'});
		const style=new CSSStyleSheet();
		style.replaceSync(`
      :host{display:block;min-width:0;container-type:inline-size;cursor:default}
      [hidden]{display:none!important}
      section{margin:4px 12px 6px;font-size:max(12px,var(--text-xs,12px));line-height:1.45}
      button{display:flex;align-items:center;width:100%;gap:8px;min-height:30px;padding:3px 7px;
        box-sizing:border-box;text-align:start;background:none;color:inherit;border:0;
        border-radius:8px;font:inherit;user-select:none;cursor:pointer}
      button:not([aria-disabled=true]):hover{background:var(--color-surface-secondary,color-mix(in srgb,currentColor 7%,transparent))}
      button:focus-visible{outline:2px solid var(--color-ring,#438bea);outline-offset:-1px}
      .attention{width:calc(100% - 16px);margin:4px 8px;min-height:24px;font-size:max(12px,var(--text-xs,12px));overflow-wrap:anywhere}
      .attention[aria-pressed=true]{background:color-mix(in srgb,currentColor 9%,transparent)}
      @container(min-width:280px){
        .attention[aria-pressed=false]{width:auto;float:right;margin:4px 12px 0}
        .toggle{width:auto}
      }
      .attention::before{content:'☐'}
      .attention[aria-pressed=true]::before{content:'☑'}
      .toggle{min-height:26px;gap:6px;color:var(--color-text-secondary,inherit);font-weight:550}
      .toggle::before{content:"";width:5px;height:5px;flex:none;margin:0 3px 0 2px;border:solid currentColor;
        border-width:0 1.3px 1.3px 0;transform:rotate(-45deg)}
      .toggle[aria-expanded=true]::before{transform:translateY(-1px) rotate(45deg)}
      .omissions,[role=status]{font-size:max(12px,var(--text-xs,12px));color:var(--color-text-secondary,inherit);margin:4px 12px;overflow-wrap:anywhere}
      [role=status]:empty{margin:0}
      button[aria-disabled=true]{cursor:not-allowed}
      button[aria-busy=true]{cursor:progress}
      .omissions button{display:inline-block;min-height:23px;padding:1px 5px;width:auto;text-decoration:underline}
      .count,time,.index{font-variant-numeric:tabular-nums;white-space:nowrap}
      .count{min-width:1.4em;line-height:1.4;text-align:center;border-radius:6px;padding-inline:3px;
        box-sizing:border-box;background:color-mix(in srgb,currentColor 7%,transparent)}
      [data-group=running] .count{background:color-mix(in srgb,#10b981 14%,transparent)}
      .face,.avatar{width:18px;height:18px;flex:none;border-radius:50%}
      .face{position:relative}
      :where([data-state]:not([data-state=unknown])) .face::after{
        content:"";position:absolute;right:-1px;bottom:0;width:6px;height:6px;box-sizing:border-box;
        background:#94a3b8;border-radius:50%;box-shadow:0 0 0 1px var(--color-background-primary,Canvas)}
      [data-state=started] .face::after{background:#10b981}
      [data-state=failed] .face::after{background:#ef4444}
      [data-state=waiting] .face::after{background:#f59e0b}
      [data-state=aborted] .face::after{background:transparent;border:1.5px solid #f59e0b}
      @keyframes breathe{50%{opacity:.54}}
      @media(prefers-reduced-motion:no-preference){
        [data-state=started] .face::after{animation:breathe 2s infinite ease-in-out}
        .toggle::before{transition:transform 140ms ease}
        button{transition:background-color 120ms ease}
      }
      .face{display:grid;place-items:center;background:color-mix(in srgb,currentColor 8%,transparent)}
      .face:empty::before,.face.missing::before{content:attr(data-initial);font-weight:550}
      .identity{display:flex;align-items:center;min-width:0;flex:1;gap:4px}
      .name{font-size:var(--text-sm,13px)}
      .name,.state{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .state,.index,time{color:var(--color-text-secondary,color-mix(in srgb,currentColor 74%,Canvas))}
      .state{max-width:40%}
      [data-state=failed] .state{color:var(--color-text-danger,light-dark(#be123c,#fb7185))}
      [data-state=started] time{font-weight:550;color:inherit}
      time{min-width:5ch;text-align:end;direction:ltr;white-space:nowrap}
      time[data-estimated]::before{content:'≈';margin-inline-end:1px}
      @container(max-width:260px){
        section{margin-inline:6px}
        .agent{display:grid;grid-template-columns:18px minmax(0,1fr) max-content;gap:0 6px}
        .state{grid-row:2;grid-column:2/-1;max-width:100%}
        time{grid-row:1;grid-column:3}
      }
    `);
		shadow.adoptedStyleSheets=[style];
		attention=element(shadow,'button','attention');
		attention.onclick=e=>{
			if (!e.isTrusted || !bound() || target()!==section || !attention.isConnected) return;
			cancel();
			only=!only;
			render(rows,overflow,unverified);
		};
		group('running');
		group('finished');
		group('unknown');
		const foot=element(shadow,'div','omissions');
		omissions=element(foot,'span');
		more=element(foot,'button',null,tr('查看全部'));
		more.onclick=e=>{if (e.isTrusted) open(more);};
		feedback=element(shadow,'div');
		feedback.setAttribute('role','status');
		feedback.setAttribute('aria-atomic','true');
	}
	function unmark(){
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
		section=watch=binding=null;only=false;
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
	// One clock for expanded active rows only. Finished durations stay fixed.
	function tick() {
		clearTimeout(timeout);
		if (!flight && !section?.isConnected || epoch!==binding || document.hidden) return lost();
		const now=Date.now();
		let running=false;
		for (const {node,row,list} of clocks) {
			if (list.hidden) continue;
			const active=live(row), end=active?now:row.endedAt;
			node.toggleAttribute('data-estimated',!!row.approximate && valid(row.startedAt) && valid(end) && end>=row.startedAt && end<=now);
			if (!valid(row.startedAt) || !valid(end) || end<row.startedAt || end>now) {
				if (node.textContent!=='—') node.textContent='—';
				node.removeAttribute('datetime');
				continue;
			}
			const duration=end-row.startedAt;
			if (!active && node.dateTime) continue;
			node.textContent=(row.approximate && badges.has(row)?'≈':'')+format(duration);
			node.dateTime='PT'+Math.floor(duration/1000)+'S';
			if (active) running=true;
		}
		if (running) timeout=setTimeout(tick,1000);
	}
	function add(list,row) {
		const line=element(list,'div');
		line.setAttribute('role','listitem');
		line.dataset.state=row.state||'unknown';
		const button=element(line,'button','agent');
		const number=valid(row.slot)?row.slot:rows.indexOf(row)+1;
		const name=displayName(row)||tr`子智能体 ${number}`;
		const face=element(button,'span','face');
		face.setAttribute('aria-hidden','true');
		face.dataset.initial=Array.from(name)[0];
		const asset=pairs[row.avatar]?.[theme];
		if (asset) {
			const img=element(face,'img','avatar');
			img.alt='';
			img.draggable=false;
			img.onerror=()=>{img.hidden=true;face.classList.add('missing');};
			img.src='/assets/'+asset+'.svg';
		}
		const identity=element(button,'span','identity');
		element(identity,'bdi','name',name);
		if (row.name && rows.some(other=>other!==row && displayName(other)===name))
			element(identity,'span','index','#'+number);
		const extra=row.state==='started'?work[row.activity]:states[row.state];
		if (extra) element(button,'span','state',extra).title=extra;
		clock(button,row,list);
		button.title=name;
		if (valid(row.slot)) button.dataset.slot=String(row.slot);
		const matched=!hasButtons && unique(row);
		describe(button,matched?'':noAgent);
		if (!matched) button.title+=' · '+noAgent;
		button.onclick=e=>{if (e.isTrusted) open(button,row);};
		const pending=flight?.row;
		if (pending && matched && pending.slot===row.slot && pending.avatar===row.avatar && displayName(pending)===name) {
			flight.button=button;
			button.ariaBusy='true';
		}
	}
	function clock(parent,row,list){
		const node=element(parent,'time');
		if(row.approximate) node.title=tr('根据主会话通知估算用时');
		clocks.push({node,row,list});
	}
	// Only decorate a one-to-one visible label/avatar pair. Keep host labels,
	// controls, click handlers and ordering intact, including under filtering.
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
		const tag=element(b,'span');
		tag.dataset.dgAgentTime='';
		tag.style.cssText='pointer-events:none;margin-inline-start:auto;max-width:100%;font-size:12px;overflow-wrap:anywhere';
		const view=tag.attachShadow({mode:'open'});
		const state=live(row)?work[row.activity]||tr('运行中'):row.state?tr('已完成'):tr('状态未知');
		view.append((states[row.state]||state)+' · ');
		clock(view,row,tag);
		badges.set(row,tag);
	}
	function render(data,capped=0,missing=0) {
		if (!Array.isArray(data) || !data.length && !capped && !missing) return clear();
		if (!section || epoch!==binding) return;
		const buttons=[...section.querySelectorAll(nativeRow+':has([data-slot=thread-summary-panel-item-leading] img)')]
			.filter(b=>shown(b) && !b.querySelector(avatars));
		hasButtons=!!buttons.length;
		const next=JSON.stringify([data,capped,missing,only,hasButtons]),mode=palette();
		// Identical pulses must keep the row objects captured by trusted controls.
		if(key!==next){
			rows=data;
			overflow=capped;unverified=missing;
		}
		const items=only?rows.filter(r=>r.state!=='completed'):rows,direct=inline(items,buttons);
		if(key===next && theme===mode && direct.size===badges.size &&
			[...direct].every(([row,b])=>badges.get(row)?.parentElement===b))return;
		unmark();
		if (!mount) build();
		const focus=shadow.activeElement?.dataset.slot;
		key=next;
		theme=mode;
		attention.hidden=!rows.length;
		attention.ariaPressed=String(only);
		attention.textContent=tr('只看需要关注')+(only?' · '+tr`已折叠 ${fmt(rows.length-items.length)} 个成功项`:'');
		omissions.parentElement.hidden=!capped && !missing;
		omissions.textContent=[capped?tr`超限 ${fmt(capped)} 个`:'',
			missing?tr`未核实 ${fmt(missing)} 个`:''].filter(Boolean).join(' · ');
		more.hidden=!capped && !missing;
		if (!flight || !flight.row && more.hidden) cancel();
		updateListControl();
		clocks=[];
		const parts={running:[],finished:[],unknown:[]};
		for(const row of items){
			if(direct.has(row))mark(direct.get(row),row);
			else parts[!row.state?'unknown':live(row)?'running':'finished'].push(row);
		}
		const labels={running:tr('运行中'),finished:parts.finished.some(r=>r.state!=='completed')?
			tr('已结束'):tr('已完成'),unknown:tr('状态未知')};
		for(const [name,{area,title,count,list}] of groups) {
			const items=parts[name];
			area.hidden=!items.length;
			title.textContent=items.length?labels[name]:'';
			count.textContent=items.length?String(items.length):'';
			list.setAttribute('aria-label',labels[name]);
			list.replaceChildren();
			for(const row of items) add(list,row);
		}
		if (mount.parentElement!==section) section.append(mount);
		if (focus) {
			const replacement=[...shadow.querySelectorAll('.agent')].find(b=>b.dataset.slot===focus);
			if(!replacement)attention.focus({preventScroll:true});
			else (replacement.closest('[role=list]').hidden?
				replacement.closest('section').querySelector('.toggle'):replacement).focus({preventScroll:true});
		}
		tick();
	}
	return {sync,render,dispose:reset};
}
