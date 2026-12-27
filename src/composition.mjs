// Only keep a fixed histogram. Input estimates are fitted to the observed
// increase since the preceding request, never the cumulative spend.
const incoming=['user','developer','system','environment','skills','rules','plugins','tools','mcp','results','agents'];
export const partKeys=[...incoming,'assistant','reasoning','other'];
function add(target,key,n) {
  if (n>0) target[key]=(target[key]||0)+n;
}
function fit(target,weights,room) {
  const total=Object.values(weights).reduce((a,b)=>a+b,0);
  // Keep the unobserved portion explicit (images, inherited history, summaries,
  // omitted definitions, etc). Never stretch a short message to fill a window.
  if (total<=room) {
    for (const [k,v] of Object.entries(weights)) add(target,k,v);
    add(target,'other',room-total);
    return;
  }
  const parts=Object.entries(weights).map(([key,v])=>{
    const scaled=room*v/total;
    return {key,count:Math.floor(scaled),rest:scaled%1};
  }).sort((a,b)=>b.rest-a.rest);
  let left=room-parts.reduce((sum,row)=>sum+row.count,0);
  for (const row of parts) {
    add(target,row.key,row.count+(left>0?1:0));
    left--;
  }
}
export class Composition {
  constructor() { this.reset(); }
  reset() {
    this.parts={};
    this.previous=0;
    this.lastReasoning=0;
    this.uncertain=false;
    this.pending={};
  }
  observe(weights) {
    for (const key of incoming) {
      const n=weights?.[key];
      if (Number.isSafeInteger(n) && n>0 && n<=1048576) add(this.pending,key,n);
    }
  }
  commit(single) {
    const {input,output,reasoning,total}=single;
    // Only the last response's reasoning can explain a smaller next input.
    // A larger drop implies lost history. Keep pending items for the new base.
    const drop=this.previous-input;
    this.uncertain=drop>this.lastReasoning || (drop>=0 && Object.keys(this.pending).length>0);
    if (drop>this.lastReasoning) {
      this.parts={};
      this.previous=0;
    } else if (this.lastReasoning && (drop>0 || this.uncertain)) {
      // With no net room for observed additions, we cannot tell how much of
      // the last reasoning survived. Keep only the ambiguous remainder in
      // "other", without guessing the retained size of a tool result.
      const unknown=this.uncertain?this.lastReasoning-drop:0;
      this.parts.reasoning-=drop+unknown;
      if (!this.parts.reasoning) delete this.parts.reasoning;
      add(this.parts,'other',unknown);
      this.previous=input;
    }
    fit(this.parts,this.pending,input-this.previous);
    this.pending={};
    this.lastReasoning=reasoning??0;
    add(this.parts,'assistant',output-this.lastReasoning);
    add(this.parts,'reasoning',this.lastReasoning);
    this.previous=total;
  }
  view(tokens) {
    if (!tokens || tokens!==this.previous) return null;
    return {...this.parts};
  }
}

// One display whitelist for activity paths, child ledgers and bridge DTOs.
export function agentLabel(s) {
  return typeof s==='string' && /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,47}$/u.test(s) &&
    !/(?:[a-f0-9]{8}-[a-f0-9]{4}-|[a-f0-9]{16}|[0-9]{8}|(?:^|[._-])(?:acct|account|org|user|session|sk|key|token)(?:[._-]|$))/i.test(s)?s:null;
}

export const agentState=s=>['started','waiting','completed','failed','aborted'].includes(s)?s:null;

// The only cross-thread references accepted by the reader come from a
// completion event scoped to the active parent. No tool arguments or chat.
export function observeActivity(refs,item,uuid,label,at) {
  const child=item.agent_thread_id;
  if (typeof child!=='string' || !uuid.test(child)) return;
  const id=child.toLowerCase();
  const last=refs.get(id);
  const path=typeof item.agent_path==='string'?item.agent_path:'';
  const parts=path.length<=800 && path.startsWith('/root/')?path.slice(6).split('/'):[];
  const name=parts.length && parts.length<=8 && parts.every(agentLabel)?parts.at(-1):null;
  const state=agentState(item.kind==='interrupted'?'aborted':item.kind);
  if (last?.stateAt && (!at || at<last.stateAt)) return;
  // Some parents acknowledge delivery after reporting the actual failure.
  // Neither a late wait nor that acknowledgement establishes a new run.
  const stopped=last?.state==='failed' || last?.state==='aborted';
  const update=state && !(stopped && (state==='waiting' || state==='completed'));
  // A terminal notification replaces stateAt. Keep the start of this run
  // only, so a later follow-up cannot inherit the previous run's clock.
  const active=last?.state==='started' || last?.state==='waiting';
  const startedAt=state==='started' && !active?at:
    active || !update || state===last?.state?last?.startedAt:null;
  // Repeated starts don't reset a running clock. Keep the latest signal
  // too, in case only the child observed the previous run's terminal.
  const lastStartAt=state==='started'?at:startedAt && last?.lastStartAt;
  refs.delete(id);
  refs.set(id,{id,name:name||last?.name||null,model:label(item.model)||last?.model||null,
    effort:label(item.reasoning_effort)||last?.effort||null,state:update?state:last?.state||null,
    stateAt:update?at:last?.stateAt,startedAt:startedAt??null,lastStartAt:lastStartAt??null});
}
