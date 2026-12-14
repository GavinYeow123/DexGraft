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
    if (drop>this.lastReasoning) {
      this.parts={};
      this.previous=0;
    } else if (drop>0) {
      this.parts.reasoning-=drop;
      if (!this.parts.reasoning) delete this.parts.reasoning;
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

// The only cross-thread references accepted by the reader come from a
// completion event scoped to the active parent. No tool arguments or chat.
export function observeActivity(refs,item,uuid,label) {
  const child=item.agent_thread_id;
  if (typeof child!=='string' || !uuid.test(child)) return;
  const id=child.toLowerCase();
  const last=refs.get(id);
  const path=typeof item.agent_path==='string'?item.agent_path:'';
  const name=/^\/root(?:\/[a-z0-9_]{1,48}){1,8}$/i.test(path)?label(path.split('/').at(-1)):null;
  const state=['started','completed','failed','aborted'].includes(item.kind)?item.kind:last?.state;
  refs.delete(id);
  refs.set(id,{id,name:name||last?.name||null,model:label(item.model)||last?.model||null,
    effort:label(item.reasoning_effort)||last?.effort||null,state:state||null});
}
