// A quota page owns at most one local scan and one explicit refresh. No I/O
// starts in the constructor. The UI can send counters, never a file, a URL or a profile.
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
    const allow=ledger && ledger.id===p.id && !ledger.child && !ledger.parent &&
      ledger.cliVersion==='0.177.4' && p.sessionSource==='composer' && p.sessionState==='identified' &&
      p.active && p.mounted && p.kind==='composer' && !p.overviewHidden && !p.action && !p.privacy && !this.signal.aborted;
    const key=allow && positive(p.timingTicket)?[p.generation,p.epoch,p.timingTicket].join('/'):null;
    if(this.job && (!key || key!==this.job.key || this.job.ledger!==ledger))this.clear();
    if(!allow)return;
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
