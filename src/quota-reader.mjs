import {createHash} from 'node:crypto';
import {supportsThreadMetadata} from './telemetry.mjs';

// A quota page owns at most one local scan and one explicit refresh. No I/O
// starts in the constructor. The UI can send counters, never a file, a URL or a profile.
const currentScope=async args=>(await import('./quota-refresh.mjs')).readQuotaScope(args);
const scanDefault=async args=>(await import('./quota-history.mjs')).scanQuota(args);
const readDefault=async args=>(await import('./quota-refresh.mjs')).readQuota(args);
const positive=v=>Number.isSafeInteger(v)&&v>0;
const known=new Set(['QUOTA_CLI','QUOTA_TIMEOUT','QUOTA_CANCELLED','QUOTA_PROTOCOL','QUOTA_EMPTY','QUOTA_BUSY']);
const cycleKey=groups=>JSON.stringify(groups?.map(g=>[g.id,g.plan,g.windows.map(w=>[w.name,w.minutes,w.resetsAt])]));
export class QuotaReader {
  constructor({directory,signal,scan=scanDefault,read=readDefault,now=Date.now,permit}) {
    Object.assign(this,{directory,signal,scan,read,now,permit});
    this.nextRead=this.nextDetailsRead=0;
    this.lastManual=null;
    signal?.addEventListener('abort',()=>this.clear(),{once:true});
  }
  clear(){
    this.job?.stop.abort();
    this.job=null;
  }
  step(p,settings,binding,windows,widget) {
    const req=p.quotaRequest;
    if(!settings.enabled||!settings.quota||!p.active||!positive(req?.ticket)||!p.mounted||
       p.kind!=='composer'||!Number.isSafeInteger(p.epoch)||this.signal?.aborted) {
      this.clear();
      return;
    }
    const key=binding+'/'+req.ticket;
    if (this.binding===binding && req.ticket<this.ticket) return;
    this.binding=binding;
    this.ticket=req.ticket;
    if(this.job?.key!==key){
      this.clear();
      this.job={key,stop:new AbortController(),nextScan:0};
    }
    const job=this.job,signal=job.stop.signal;
    const send=async (data,scope=signal)=>{
      if (scope.aborted) return;
      try { if (this.permit && await this.permit()!==true) return; }
      catch { return; }
      if(!scope.aborted) await widget.quotaReport(req.ticket,data,p.epoch).catch(()=>false);
    };
    const canScan=settings.localStats&&settings.quotaHistory&&windows?.length&&req.local===true;
    const cycle=canScan?cycleKey(windows):'';
    if(job.cycle!==cycle){
      job.scanStop?.abort();
      job.scanStop=null;job.cycle=cycle;job.nextScan=0;job.local=null;
    }
    if(canScan&&!job.local&&!p.overviewHidden&&this.now()>=job.nextScan){
      const stop=job.scanStop=new AbortController();
      const combined=AbortSignal.any([signal,stop.signal]);
      job.local=Promise.resolve().then(()=>{
        combined.throwIfAborted();
        return this.scan({directory:this.directory,windows,signal:combined});
      }).then(
        data=>send({kind:'local',data},combined),
        ()=>send({kind:'local',error:'QUOTA_HISTORY'},combined)
      ).finally(()=>{
        if(job.scanStop===stop){job.local=null;job.nextScan=this.now()+60000;}
      });
    }
    if(positive(req.manual)&&!job.online&&(this.lastManual?.key!==key || req.manual>this.lastManual.value)){
      this.lastManual={key,value:req.manual};
      const respond=fields=>send({kind:'online',manual:req.manual,...fields});
      // An explicit details click may immediately follow a regular refresh.
      // It shares the job and serial, with its own five-second cooldown.
      const details=req.resetDetails===true;
      const cooldown=details?'nextDetailsRead':'nextRead';
      if(this.now()<this[cooldown] || p.overviewHidden){
        job.online=respond({error:'QUOTA_BUSY'}).finally(()=>{job.online=null;});
      }else{
        this[cooldown]=this.now()+5000;
        job.online=Promise.resolve().then(()=>{
          signal.throwIfAborted();
          return this.read(details?{signal,resetDetails:true}:{signal});
        }).then(
          result=>{
            const {groups,resetCredits}=Array.isArray(result)?{groups:result}:result;
            const fields={groups};
            if (positive(resetCredits?.availableCount)) {
              fields.resetCredits={availableCount:resetCredits.availableCount};
              if (details && typeof resetCredits.expiresAt==='string')
                fields.resetCredits.expiresAt=resetCredits.expiresAt;
              else if (details && resetCredits.noExpiry===true && resetCredits.expiresAt===undefined)
                fields.resetCredits.noExpiry=true;
            }
            return respond(fields);
          },
          err=>respond({error:known.has(err?.message)?err.message:'QUOTA_UNAVAILABLE'})
        ).finally(()=>{job.online=null;});
      }
    }
    if(job.online&&job.local)return Promise.race([job.online,job.local]);
    return job.online||job.local;
  }
}

// Only advertise cutoffs with both local activity and a nearby quota reading.
// The renderer can intersect two masks without requesting every set of metrics.
function timeMask({summary,stats}) {
  if (summary.sparse) return 0;
  const ready=v=>positive(v?.count) && Number.isFinite(v.used);
  return (ready(stats.h12)?1:0) | (ready(stats.h24)?2:0) | (ready(stats.h48)?4:0);
}

// One verified account and user own the memory-only snapshot for this mount.
// A visible view ticket is required to start work, send data or edit a note.
// Losing that ticket detaches the view, never the account or permission checks.
export class ReviewReader {
  constructor({directory,runtime,signal,permit,scan,identify=currentScope,openCache}) {
    Object.assign(this,{directory,runtime,signal,permit,scan,identify,openCache});
    signal?.addEventListener('abort',()=>this.clear(),{once:true});
  }
  clear() {
    this.job?.stop.abort();
    this.job=null;
    this.memo?.clear();
    this.account=null;
    this.storage=null;
    this.binding=null;
  }
  // Authorize only the exact cycle whose report the renderer acknowledged.
  // Never accept account material, dates or arbitrary row indexes from UI.
  validCycle(p,verifiedScope) {
    const {job,account}=this;
    const token=p.requests?.query?.cycle??p.requestCycle;
    const home=p.id===null && p.sessionState==='waiting' && p.activeComposerFound===true;
    if (!token || !job || job.deliveredBinding!==this.binding || !account || !account.scope || !p.panelOpen || p.overviewHidden ||
        !p.active || !p.mounted || !p.composerMounted || p.kind!=='composer' || p.action || p.privacy ||
        job.stop.signal.aborted || this.signal.aborted || job.pending ||
        this.storage && this.storage.epoch!==this.storageEpoch ||
        job.epoch!==p.epoch || p.generation!==account.generation ||
        this.binding!==[p.generation,p.epoch,p.id,account.includeAgents].join('/') ||
        !home && (!p.id || verifiedScope!==account.scope) ||
        job.ticket!==token.ticket || job.scan!==token.scan || job.delivered!==token.seq ||
        !positive(token.seq) || !Number.isSafeInteger(token.left) || job.shown!==token.left ||
        !job.data?.list[token.left]) return false;
    return true;
  }
  async requestScan(p,verifiedScope,signal,settings) {
    const {job,account}=this;
    const valid=()=>!signal.aborted && this.job===job && this.account===account &&
      settings.enabled && settings.quota && settings.quotaHistory && settings.localStats && settings.usage &&
      this.validCycle(p,verifiedScope) && account.includeAgents===(settings.includeAgents===true);
    const permit=async()=>valid() && await this.permit()===true && valid();
    if (!await permit()) throw Error('REVIEW_SCOPE');
    const combined=AbortSignal.any([signal,job.stop.signal]);
    const verify=async()=>{
      if (!await permit()) throw Error('REVIEW_SCOPE');
      if (p.id===null) {
        // On Home, the active editor has no header. Reconfirm the official
        // CLI selection around I/O, never once for each page or pulse.
        const found=await this.identify({signal:combined,permit}).catch(()=>null);
        if (!valid() || found!==account.scope) {
          if (valid()) this.clear();
          throw Error('REVIEW_SCOPE');
        }
      }
    };
    const {scanCycleRequests}=await import('./quota-cycles.mjs');
    await verify();
    const result=await scanCycleRequests({directory:this.directory,id:p.id,signal:combined,scope:account.scope,
      summary:job.data.list[job.shown].summary,now:job.data.info.now,includeAgents:account.includeAgents,
      requestCompaction:settings.compaction===true});
    await verify();
    return result;
  }
  step(p,settings,widget,book,verifiedScope=null) {
    const {ticket,review:r}=p.quotaRequest??{}, {generation,epoch,id}=p;
    const home=id===null && p.sessionState==='waiting' && p.activeComposerFound===true;
    if (!settings.enabled || !settings.quota || !settings.quotaHistory || !settings.localStats ||
        !p.active || p.privacy || p.action || !p.mounted || p.kind!=='composer' || !p.composerMounted ||
        !positive(epoch) || !positive(generation) || generation!==widget.generation ||
        widget.config?.blocked || this.signal.aborted || !home && (typeof id!=='string' || !/^[a-f0-9-]{36}$/i.test(id)))
      return this.clear();
    const includeAgents=settings.includeAgents===true;
    if (this.storage && this.storage.epoch!==this.storageEpoch) this.clear();
    const binding=[generation,epoch,id,includeAgents].join('/');
    // A new editor invalidates all capabilities to send and edit. Reuse only
    // host-verified data for the same user AND workspace within this mount.
    if (this.account && (this.account.generation!==generation || this.account.includeAgents!==includeAgents ||
        verifiedScope && verifiedScope!==this.account.scope)) this.clear();
    if (this.binding && this.binding!==binding) {
      if (!this.account) this.clear();
      else if (!verifiedScope || this.account.scope!==verifiedScope) {
        this.job?.stop.abort();
        this.job=null;
      }
    }
    this.binding=binding;
    if (!p.panelOpen || p.overviewHidden || p.overview || p.requests || !positive(ticket) ||
        home && p.quotaRequest?.home!==true || !positive(r?.scan) || !positive(r.seq)) return;
    this.memo??=new Map();
    const previous=this.job;
    if (previous && epoch===previous.epoch && (ticket<previous.ticket || ticket===previous.ticket && r.scan<previous.scan)) return;
    const reopen=previous && (previous.epoch!==epoch || previous.ticket!==ticket);
    if (home && reopen && previous.pending) return previous.pending;
    if (!previous || (home && reopen) || (!reopen && r.scan!==previous.scan)) {
      previous?.stop.abort();
      this.job={stop:new AbortController(),ticket,epoch,scan:r.scan,seq:0,first:!previous || reopen};
    }
    const job=this.job,signal=job.stop.signal;
    const permitted=async()=>!signal.aborted && this.job===job && widget.generation===generation &&
      !widget.config?.blocked && await this.permit()===true && !signal.aborted;
    const active=async()=>await permitted() &&
      await widget.reviewActive(generation,epoch,ticket,r.scan,r.seq)===true && !signal.aborted;
    const send=async data=>await active() &&
      await widget.quotaReport(ticket,{kind:'review',generation,scan:r.scan,seq:r.seq,...data},epoch)===true;
    if (job.pending) {
      // Coalesce per-file updates to at most one small projection per heartbeat.
      if (job.progress && !job.sending && performance.now()>=job.nextProgress) {
        job.nextProgress=performance.now()+450;
        job.sending=send({progress:{...job.progress,seconds:Math.floor((performance.now()-job.start)/1000)}})
          .catch(()=>{}).finally(()=>{job.sending=null;});
      }
      return job.pending;
    }
    if (ticket!==job.ticket || epoch!==job.epoch) {
      // Bind a completed background result to a new view, never replay edits.
      Object.assign(job,{ticket,epoch,scan:r.scan,seq:0,shown:null,delivered:0,reply:null,retrySeq:0,
        cached:!!(job.data && job.delivered)});
    }
    if (r.seq<=job.seq || (r.seq===job.retrySeq && performance.now()<job.retryAt)) return;
    const run=async()=>{
      const [{scanCycles,labels},{readNotes,saveNote}]=await Promise.all([
        import('./quota-cycles.mjs'),import('./quota-notes.mjs')]);
      if (!await active()) return;
      if (!job.data) {
        let scope=verifiedScope;
        if (home) {
          job.progress={stage:'account',done:0,total:0,reused:0};
          job.start=performance.now();job.nextProgress=0;
          try {
            scope=await this.identify({signal,permit:permitted});
            if (!/^[a-f0-9]{64}$/.test(scope)) throw Error();
          } catch {
            if (!signal.aborted) {this.memo.clear();this.account=null;}
            return {error:'account'};
          } finally {job.progress=null;}
          if (!await permitted()) return;
        }
        if (scope && this.account?.scope!==scope) {
          this.memo.clear();
          this.account={generation,includeAgents,scope};
        }
        if (scope && job.first && this.account?.snapshot) {
          Object.assign(job,this.account.snapshot,{cached:true});
        } else {
          job.start=performance.now();
          job.nextProgress=0;
          job.progress={stage:'discover',done:0,total:0,reused:0};
          try {
            const storage=await this.openCache?.();
            if (!await permitted()) return;
            this.storage=storage;
            this.storageEpoch=storage?.epoch;
            job.data=await (this.scan??scanCycles)({directory:this.directory,id,signal,includeAgents,book,storage,
              verifiedScope:scope,onScope:value=>{scope=value;},
              memo:this.memo,progress:value=>{job.progress=value;}});
            job.files=job.progress.done;
            job.reused=job.progress.reused;
          } catch (error) {
            if (!signal.aborted && error?.message==='REVIEW_SCOPE') {this.memo.clear();this.account=null;}
            throw error;
          } finally {job.progress=null;}
          if (!await permitted()) return;
          if (scope) this.account={scope,generation,includeAgents,
            snapshot:{data:job.data,files:job.files,reused:job.reused}};
        }
        job.notes=await readNotes(this.runtime).catch(()=>null);
        if (!await active()) return;
      }
      const {list,info}=job.data;
      const index=(v,d)=>Number.isInteger(v) && v>=0 && v<list.length?v:d;
      const left=index(r.left,0),right=index(r.right,Math.min(1,list.length-1));
      const mode=['all','h12','h24','h48','p10','p50','p80'].includes(r.mode)?r.mode:'all';
      let failed=false;
      if (r.set!==undefined) {
        if (!job.notes || !labels.includes(r.set) || !list[left] || r.left!==job.shown ||
            job.shown!==left || r.seq!==job.delivered+1) failed=true;
        else try {job.notes=await saveNote(this.runtime,job.notes,list[left].key,r.set,active);}
        catch {failed=true;}
      }
      const rows=list.map(c=>({...c.summary,timeMask:timeMask(c),label:job.notes?.items.get(c.key)??'auto',
        all:c.stats.all,match:mode==='all'?null:c.stats[mode]}));
      const age=Date.now()-info.now;
      const refresh=!!job.cached && !(age>=0 && age<60000);
      return {windows:job.data.windows,info:{...info,files:job.files,reused:job.reused},rows,left,right,
        mode,failed,cached:refresh,readOnly:!job.notes,
        detail:list[left]?.detail,other:list[right]?.detail.series};
    };
    // A dropped bridge reply must not strand the view or repeat a disk write.
    // Acknowledge only after the renderer accepts this exact projection.
    const respond=async()=>{
      if (job.reply?.seq!==r.seq) {
        const data=await run().catch(error=>({error:error?.message==='REVIEW_SCOPE'?'scope':'read'}));
        if (!data || signal.aborted) return;
        job.reply={seq:r.seq,data};
      }
      if (await send(job.reply.data)) {
        job.deliveredBinding=binding;
        job.shown=job.reply.data.left;
        job.seq=job.delivered=r.seq;
        job.reply=null;
        job.cached=false;
      }
    };
    job.pending=respond().catch(()=>{}).finally(()=>{
      job.pending=null;
      if (!signal.aborted && job.seq!==r.seq) {
        job.retrySeq=r.seq;
        job.retryAt=performance.now()+750;
      }
    });
    return job.pending;
  }
}

// Index checks belong to a visible thread overview, never a device scan.
// Only the runner supplies the ledger and transient map of observed IDs.
export class AgentIndexCheck {
  constructor({signal,permit,read=async options=>(await import('./quota-refresh.mjs')).readAgentIndex(options)}) {
    Object.assign(this,{signal,permit,read});
    signal.addEventListener('abort',()=>this.clear(),{once:true});
  }
  clear() {
    this.job?.stop.abort();
    this.job=null;
  }
  step(p,ledger,parents) {
    const {generation:g,epoch:e,agentIndexTicket:n,overview}=p,t=overview?.ticket;
    const scoped=ledger?.bound && ledger.id===p.id && !ledger.child && !ledger.parent && !ledger.inherited &&
      p.sessionSource==='composer' && p.sessionState==='identified' &&
      p.active===true && p.mounted===true && p.kind==='composer' && p.overviewHidden===false &&
      !p.action && !p.privacy && !this.signal.aborted && overview?.scope==='thread' && overview.includeAgents===true &&
      positive(g) && positive(e) && positive(t) && parents?.size>0 && parents.size<=100;
    const allow=scoped && supportsThreadMetadata(ledger.cliVersion);
    const key=allow && positive(n)?createHash('sha256').update(JSON.stringify([g,e,t,n,...parents])).digest('hex'):null;
    if (this.job && (key!==this.job.key || ledger!==this.job.ledger)) this.clear();
    if (!allow) return scoped && ledger.cliVersion && !positive(n)?{state:'unavailable',known:parents.size}:undefined;
    const known=parents.size;
    if (!key) return {state:'available',known};
    if (!this.job) {
      if (this.generation===g && n<=this.last) return {state:'unavailable',known};
      this.generation=g;
      this.last=n;
      const job=this.job={key,ledger,stop:new AbortController(),result:{state:'pending',known}};
      const signal=job.stop.signal;
      const permit=()=>!signal.aborted && this.permit(g,e,t,n);
      job.pending=(async()=>{
        try {
          if (await permit()!==true || signal.aborted) return;
          const counts=await this.read({signal,threadId:ledger.id,cliVersion:ledger.cliVersion,parents,permit});
          if (await permit()===true && !signal.aborted) job.result={state:'verified',...counts};
        } catch { /* Keep local counts and never relax the request scope. */ }
        finally {
          if (job.result.state==='pending') job.result={state:'unavailable',known};
          job.pending=null;
        }
      })();
    }
    return this.job.result;
  }
}

// A speed popover can request metadata for its own verified rollout. The
// renderer supplies a monotone gesture counter, never a path or a thread ID.
export class HistoryCheck {
  constructor({signal,permit,read=async options=>(await import('./quota-refresh.mjs')).readTimingHistory(options)}){
    Object.assign(this,{signal,permit,read});
    signal.addEventListener('abort',()=>this.clear(),{once:true});
  }
  clear(){
    this.job?.stop.abort();
    this.job=null;
  }
  step(p,ledger){
    const scoped=ledger && ledger.id===p.id && !ledger.child && !ledger.parent &&
      p.sessionSource==='composer' && p.sessionState==='identified' &&
      p.active && p.mounted && p.kind==='composer' && !p.overviewHidden && !p.action && !p.privacy && !this.signal.aborted;
    const allow=scoped && supportsThreadMetadata(ledger.cliVersion);
    const key=allow && positive(p.timingTicket)?[p.generation,p.epoch,p.timingTicket].join('/'):null;
    if(this.job && (!key || key!==this.job.key || this.job.ledger!==ledger))this.clear();
    if(!allow)return scoped && ledger.cliVersion && !positive(p.timingTicket)?'unavailable':undefined;
    if(!key)return 'available';
    if(!this.job){
      if(this.generation===p.generation && this.last>=p.timingTicket)return 'unavailable';
      this.last=p.timingTicket;
      this.generation=p.generation;
      const job=this.job={key,ledger,stop:new AbortController(),state:'pending'};
      const signal=job.stop.signal;
      job.pending=(async()=>{
        try {
          if(!await this.permit() || signal.aborted)return;
          const rows=await this.read({signal,threadId:ledger.id});
          if(!signal.aborted && await this.permit() && !signal.aborted &&
              ledger.mergeTimingHistory(ledger.id,rows)) job.state='verified';
        } catch { /* keep the local ledger */ }
        finally {
          if(job.state==='pending')job.state='unavailable';
          job.pending=null;
        }
      })();
    }
    return this.job.state;
  }
}

// A read receipt establishes the only revision the next explicit save may
// target. It stays in this process, never in preferences or renderer data.
export class ChatLimitSettings {
  constructor({signal,permit,run=async args=>(await import('./quota-refresh.mjs')).chatLimits(args)}) {
    Object.assign(this,{signal,permit,run});
    signal.addEventListener('abort',()=>this.clear(),{once:true});
  }
  clear() {
    this.job?.stop.abort();
    this.job=this.base=null;
  }
  step(widget,p) {
    const {generation:g,limits:req}=p;
    if (!positive(g) || g!==widget.generation || !positive(req?.ticket) || widget.config?.blocked ||
        !p.mounted || !p.panelOpen || p.action || p.privacy || this.signal.aborted) {
      this.job?.stop.abort();
      return;
    }
    const {ticket:t,action,context,agents,compactLimit}=req;
    if (this.generation===g && this.last>=t) return;
    const base=this.generation===g?this.base:null;
    this.clear();
    this.generation=g;
    this.last=t;
    const job=this.job={stop:new AbortController()};
    const signal=job.stop.signal;
    const current=()=>!signal.aborted && !widget.config?.blocked && widget.generation===g && widget.cdp.open;
    const permit=async()=>current() && await this.permit()===true && current() &&
      await widget.chatLimitsActive(g,t)===true && current();
    job.pending=(async()=>{
      let data;
      try {
        const compact=base?.supportsCompactLimit===true;
        const keys=compact?['context','agents','compactLimit']:['context','agents'];
        const save=action==='save' && base && keys.every(k=>Object.hasOwn(req,k) && (req[k]===null || positive(req[k])));
        if ((save || action==='read') && Object.keys(req).length===(save?2+keys.length:2) &&
            Object.hasOwn(req,'action') && Object.hasOwn(req,'ticket') && !p.overviewHidden && await permit()) {
          const change=save?{version:base.version,context,agents,...(compact?{compactLimit}:{})}:undefined;
          data=await this.run({signal,permit,change});
        }
      } catch { /* A write may have completed. Do not retry it. */ }
      if (!current() || await this.permit()!==true || !current()) return;
      if (data?.version) this.base=data;
      // Retry the projected receipt once, never the operation. If the first reply
      // reached the panel, its ticket is no longer active.
      if (await widget.chatLimitsReport(g,t,data).catch(()=>false)!==true && await permit())
        await widget.chatLimitsReport(g,t,data);
    })().catch(()=>{}).finally(()=>{if (this.job===job) this.job=null;});
    return job.pending;
  }
}
