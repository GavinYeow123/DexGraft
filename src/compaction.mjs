// A checkpoint carrying the response of a model-backed compaction is durable
// installation evidence. A completed item alone may also mean "not installed".
// Keep keys local to one ledger. Only the last 12 observation pairs leave it.
const key=x=>typeof x==='string' && /^[\w.:-]{1,512}$/.test(x)?x:null;
function windowKey(x) {
  if (typeof x==='string' && /^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(x)) return x.toLowerCase();
  if (x?.salt==='window' && [x.ordinal,x.value].every(n=>Number.isSafeInteger(n) && n>=0)) return x.ordinal+'/'+x.value;
  return null; // An old numeric window sequence is not an identity.
}
const project=s=>s && !s.conflict?{at:s.at,tokens:s.tokens,capacity:s.capacity,quality:s.quality}:null;
const kind=x=>x==='manual'?'manual':x==='auto'?'auto':'unknown';

// Display values are rounded, but threshold checks need the original ratio.
// Neither path clamps over-capacity reports to 100%.
export function usagePercent(amount,total,{rounded=false}={}) {
  if (amount==null || !(total>0)) return null;
  return rounded?Math.round(10000*amount/total)/100:amount*100/total;
}

export class Compactions {
  requests=new Set();
  windows=new Map();
  items=new Set();
  events=[];
  count=0;
  methods={manual:0,auto:0,unknown:0};
  uncertain=0;
  ignored=0;
  constructor(enabled) { this.enabled=enabled; }

  // Called before the old context is cleared. Replayed checkpoints must not
  // invalidate a *newer* sample even when their envelope timestamp changes.
  boundary(checkpoint,p,at,stale) {
    const request=key(p.compaction_response_id), window=windowKey(p.window_id);
    const item=!checkpoint && key(p.item?.id);
    if (request && this.requests.has(request) || window && this.windows.has(window) &&
        (!request || this.windows.get(window)===request) || item && this.items.has(item)) {
      this.ignored++;
      return false;
    }
    if (stale || !at) {
      this.ignored++;
      if (this.enabled && checkpoint) {
        this.missing(at);
        for (const e of this.events) {
          if (at && at>=(e.before?.at??e.at) && at<=(e.after?.at??e.at)) {
            e.reason='order';
            e.delta=null;
          }
        }
        if (!at || this.pending && at>=(this.pending.before?.at??this.pending.at)) this.gap('order');
        else if (this.latest && at>=this.latest.at) this.latest=this.prior=null;
      }
      return !at && checkpoint; // invalid time still breaks continuity
    }
    if (item) this.items.add(item);
    if (checkpoint && request && (!window || !this.windows.has(window))) {
      this.requests.add(request);
      if (window) this.windows.set(window,request);
      if (this.enabled) this.install(at,request,kind(p.trigger));
    } else {
      this.uncertain++;
      if (checkpoint && window && !this.windows.has(window)) this.windows.set(window,null);
      // Legacy and paginated notifications without a common key remain
      // unassigned. They do not, by themselves, establish a second install.
      if (checkpoint || this.latest) this.closePending('gap');
      if (checkpoint || this.tracking?.path.length) this.tracking=null;
    }
    this.latest=this.prior=null;
    return true;
  }

  closePending(reason) {
    if (this.pending) {
      const e=this.pending;
      if (e.reason==='waiting') e.reason=reason;
      this.pending=null;
    }
  }
  install(at,request,source) {
    this.closePending('missing-after');
    const prev=this.events.at(-1);
    // A foreground compaction can write its own spending record first.
    // A later checkpoint can identify a response previously seen only as
    // ordinary usage. Retract any provisional pairing with that response.
    for (const e of this.events) {
      this.withdraw(e,e.path.findIndex(s=>s.response===request));
      if (e.after?.response===request) {
        e.after=null;
        e.delta=null;
        e.reason='missing-after';
      }
    }
    const before=this.response===request?this.prior:this.latest;
    const e={at,kind:source,intervalMs:prev?Date.parse(at)-Date.parse(prev.at):null,
      before,after:null,reason:'waiting',delta:null,path:[],hits:{}};
    this.events.push(e);
    if (this.events.length>12) this.events.shift();
    this.count++;
    this.methods[source]++;
    this.pending=this.tracking=e;
  }
  modelChanged() {
    this.tracking=null;
    if (this.pending) this.pending.reason='model';
    if (this.latest) this.latest.changed=true;
  }
  gap(reason='gap') {
    this.tracking=null;
    this.closePending(reason);
    this.latest=this.prior=null;
  }
  advance(response) {
    if (!this.enabled) return;
    // One slot per distinct response. Never count past a missing exact report
    // or retain unlimited evidence just to answer a later threshold change.
    const e=this.tracking;
    if (e) {
      if (e.awaiting || e.hits.warn80 || e.path.length>=128) this.tracking=null;
      else e.awaiting=true;
    }
    this.response=response;
    this.prior=this.latest;
    this.latest=null;
  }
  // A late charge, duplicate conflict or missing response invalidates the
  // crossing at that position and any later ones, never an earlier crossing.
  withdraw(e,index) {
    if (index<0) return;
    for (const k in e.hits) if (e.hits[k]>index) delete e.hits[k];
    e.path.length=index;
    if (e===this.tracking) this.tracking=null;
  }
  missing(at) {
    if (!this.enabled) return;
    if (!at) { this.tracking=null;return; }
    for (const e of this.events) {
      if (at<e.at) continue;
      this.withdraw(e,e.path.findIndex(s=>s.at>=at));
      if (e===this.tracking) this.tracking=null;
    }
  }
  track(s) {
    const e=this.tracking,b=e?.before;
    if (!e || s.quality!=='paired') return;
    if (e.delta==null || b.quality!=='paired' || b.model!==s.model ||
        b.capacity!==s.capacity || b.basis!==s.basis || s.at<s.record.at) {
      if (e.path.at(-1)?.record===s.record) this.withdraw(e,e.path.length-1);
      this.tracking=null;
      return;
    }
    if (!e.awaiting) return;
    e.awaiting=false;
    e.path.push(s);
    const pct=usagePercent(s.tokens,s.capacity);
    for (const n of [50,60,70,80]) if (pct>=n) e.hits['warn'+n]??=e.path.length;
  }
  // A retracted response may serve as both sides of adjacent events.
  retract(changed) {
    if (!this.enabled) return;
    const invalidate=s=>{
      if (s && changed(s.record)) s.conflict=true;
    };
    invalidate(this.latest);
    invalidate(this.prior);
    for (const e of this.events) {
      this.withdraw(e,e.path.findIndex(s=>changed(s.record)));
      invalidate(e.before);
      invalidate(e.after);
      if (e.before?.conflict || e.after?.conflict) {
        e.reason='conflict';
        e.delta=null;
      }
    }
  }
  observe(ctx,rec,basis) {
    if (!this.enabled) return;
    if (!ctx || !rec || !ctx.at || !rec.precise || this.requests.has(rec.response)) {
      this.latest=null;
      return;
    }
    const sample={...project(ctx),model:rec.model,response:rec.response,record:rec,basis};
    this.latest=sample;
    // A single-only receipt can arrive before its matching cumulative
    // receipt. Upgrade the same response, never a later sample in its place.
    const last=this.events.at(-1);
    const upgrade=last?.after?.record===rec && last.after.quality==='last-only' &&
      ctx.quality==='paired' && last.reason!=='order';
    const e=this.pending || (upgrade && last);
    if (!e) return this.track(sample);
    if (rec.at<e.at || sample.at<rec.at) { this.closePending('order'); return; }
    this.pending=null;
    e.after=sample;
    e.delta=null;
    const b=e.before;
    if (b?.conflict) e.reason='conflict';
    else if (!b) e.reason='missing-before';
    else if (!b.model || b.model!==sample.model || b.changed || e.reason==='model') e.reason='model';
    else if (!b.capacity || b.capacity!==sample.capacity) e.reason='capacity';
    else if (b.basis!==sample.basis) e.reason='basis';
    else {
      e.delta=sample.tokens-b.tokens;
      e.reason=null;
    }
    this.track(sample);
  }
  view(markers,paired) {
    const pct=paired && this.latest?.model && !this.latest.changed && !this.latest.conflict
      ? usagePercent(this.latest.tokens,this.latest.capacity) : null;
    return {markers,count:this.count,...this.methods,uncertain:this.uncertain,ignored:this.ignored,percent:pct,
      events:this.events.map(({at,kind,intervalMs,before,after,delta,reason,hits})=>
        ({at,kind,intervalMs,before:project(before),after:project(after),delta,reason,...(delta!=null && hits)}))};
  }
}
