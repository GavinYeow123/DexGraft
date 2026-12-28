// Only schedule independent fixtures. Reject after active siblings finish cleanup.
export async function queue(items,execute,width=2){
  if(!Number.isInteger(width)||width<1)throw Error('Invalid concurrency');
  let next=0,failed=false;
  async function worker(){
    while(!failed&&next<items.length){
      const i=next++;
      try{await execute(items[i],i)}
      catch(error){failed=true;throw error}
    }
  }
  const done=await Promise.allSettled(Array.from({length:Math.min(width,items.length)},worker));
  const errors=done.filter(r=>r.status==='rejected').map(r=>r.reason);
  if(errors.length===1)throw errors[0];
  if(errors.length)throw new AggregateError(errors,'Independent checks failed');
}

// Historical medians in seconds are ordering hints only. Unknown groups still run.
const seconds={watch:55,panel:51,speed:43,settings:41,rail:37,binding:33,stats:27,
  model:19,quick:17,english:16,composer:15,compaction:14,
  'panel-quota':18,'panel-body':32,'rail-tools':10,'watch-session':16};
export async function runGroups(groups,execute,mode=process.env){
  if(mode.DEXGRAFT_SERIAL==='1')return queue(groups,execute,1);
  if(mode.DEXGRAFT_BASELINE==='1'){
    for(let i=0;i<groups.length;i+=2)await queue(groups.slice(i,i+2),execute);
    return;
  }
  await queue(groups.toSorted((a,b)=>(seconds[b]??30)-(seconds[a]??30)),execute);
}
export const sequential=()=>process.env.DEXGRAFT_SERIAL==='1'||process.env.DEXGRAFT_BASELINE==='1';
