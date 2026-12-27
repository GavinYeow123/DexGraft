// Mount-local code only. The view owns its data and refresh callback. Closing a
// view drops the instance, references, styles and ticket, but not reviewed code.
const featureCode=new Map(), featureViews=new Map();
let featureSerial=0;
function clearFeature(view) {
	const {instance,sheet,status}=view;
	view.instance=view.sheet=view.status=null;
	status?.remove();
	try { instance?.dispose?.(); } catch { /* keep teardown independent */ }
	if (sheet) root.adoptedStyleSheets=root.adoptedStyleSheets.filter(s=>s!==sheet);
}
function releaseFeature(name) {
	const view=featureViews.get(name);
	if (!view) return;
	featureViews.delete(name);
	clearFeature(view);
}
function resetFeatures() {
	for (const name of featureViews.keys()) releaseFeature(name);
}
function currentFeature(view) {
	if (!alive || command || !active() || options.blocked || document.hidden || panel.hidden ||
		design?.privacy?.request() || view.binding!==epoch || featureViews.get(view.name)!==view ||
		!view.slot.isConnected) return false;
	try { return view.valid(); }
	catch { return failFeature(view.name); }
}
function featureStatus(view) {
	view.status?.remove();
	const {name,slot}=view;
	if (view.failed) {
		const retry=btn(slot,'dg-feature-retry',tr('加载失败，重试'));
		retry.onclick=event=>{
			if (!event.isTrusted || !currentFeature(view) || !retry.checkVisibility(fullyVisible)) return;
			releaseFeature(name);
			try { view.redraw(); }
			catch { failFeature(name); }
		};
		view.status=retry;
	} else {
		view.status=span(slot,'dg-feature-loading',tr('正在加载…'));
		view.status.role='status';
	}
	view.status.dataset.feature=name;
}
function failFeature(name) {
	const view=featureViews.get(name);
	if (!view) return false;
	clearFeature(view);
	featureCode.delete(name);
	view.failed=true;
	featureStatus(view);
	return false;
}
function useFeature(name,slot,dependencies,valid,redraw) {
	let view=featureViews.get(name);
	if (view && view.binding!==epoch) {
		releaseFeature(name);
		view=null;
	}
	if (!view) {
		view={name,binding:epoch,ticket:++featureSerial};
		featureViews.set(name,view);
	}
	// A chart can be rebuilt inside a detached fragment while code is in flight.
	Object.assign(view,{slot,valid,redraw});
	if (view.instance) return view.instance;
	const code=featureCode.get(name);
	if (!code || view.failed) {
		if (view.status?.parentNode!==slot) featureStatus(view);
		if (!view.failed && !view.requested) {
			view.requested=true;
			notifyRunner();
		}
		return null;
	}
	view.status?.remove();
	view.status=null;
	const prior=new Set(slot.childNodes);
	try {
		if (code.sheet) {
			view.sheet=code.sheet;
			root.adoptedStyleSheets=[...root.adoptedStyleSheets,code.sheet];
		}
		view.instance=code.factory(dependencies);
		if (!view.instance) throw Error('FEATURE_FACTORY');
		return view.instance;
	} catch {
		for (const node of [...slot.childNodes]) if (!prior.has(node)) node.remove();
		failFeature(name);
		return null;
	}
}
function featureFailed(name) {
	return featureViews.get(name)?.failed===true;
}
function featureRequest() {
	for (const view of featureViews.values()) {
		if (!view.failed && !view.instance && currentFeature(view)) return {name:view.name,ticket:view.ticket};
	}
}
function acceptFeature(version,g,e,name,ticket,factory,css) {
	if (version!==options.version || g!==generation || !alive) return false;
	reconcile();
	const view=featureViews.get(name);
	if (!view || view.ticket!==ticket || view.instance || view.failed || e!==epoch || !currentFeature(view)) return false;
	if (typeof factory!=='function') return failFeature(name);
	try {
		const sheet=css?new CSSStyleSheet():null;
		sheet?.replaceSync(css);
		featureCode.set(name,{factory,sheet});
		view.redraw();
		if (!view.instance) return failFeature(name);
		scheduleLayout();
		return true;
	} catch { return failFeature(name); }
}
