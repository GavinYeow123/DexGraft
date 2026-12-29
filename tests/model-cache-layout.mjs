import assert from 'node:assert/strict';
import {Ledger} from '../src/telemetry.mjs';

// Fabricated envelopes shared between the isolated layout and the real watch()
// tests. Both sides exercise the shipping parser, model join and bridge.
export function modelExample(id) {
  const line=(seconds,type,payload)=>JSON.stringify({
    timestamp:new Date(Date.UTC(2026,11,12,9,24,seconds)),type,payload
  })+'\n';
  const tokens=(input,cached,output,reasoning,write)=>({
    input_tokens:input,cached_input_tokens:cached,output_tokens:output,total_tokens:input+output,
    reasoning_output_tokens:reasoning,cache_write_input_tokens:write
  });
  const usageA=tokens(1000,900,200,50,0), usageB=tokens(9000,900,300,100,20), both=tokens(10000,1800,500,150,20);
  const record=(n,seconds,model,usage,thread_token_usage)=>line(seconds,'token_usage_record',{
    thread_id:id,turn_id:'private-turn-'+n,response_id:'private-response-'+n,
    model,usage,turn_token_usage:usage,thread_token_usage
  });
  const settings=(n,seconds,model,effort)=>line(seconds,'turn_context',{
    turn_id:'private-turn-'+n,model,effort,instructions:'MUST_NOT_RENDER',
    cwd:n<=2?'private-directory-one':'private-directory-two'
  });
  const count=(seconds,last_token_usage,total_token_usage,model_context_window=50000)=>line(seconds,'event_msg',{type:'token_count',
    info:{model_context_window,last_usage_includes_reasoning:true,last_token_usage,total_token_usage}});
  const finish=(n,seconds)=>line(seconds,'event_msg',{type:'task_complete',turn_id:'private-turn-'+n,duration_ms:5000});
  const thread=(seconds,model,reasoning_effort)=>line(seconds,'event_msg',{
    type:'thread_settings_applied',thread_settings:{model,reasoning_effort}
  });
  const head=line(-5,'session_meta',{id});
  const first=head+thread(0,'gpt-alpha','high')+settings(1,1,'gpt-alpha','high')+
    record(1,6,'gpt-alpha',usageA,usageA)+count(7,usageA,usageA)+finish(1,8);
  const replay=record(2,36,'gpt-beta',usageB,both);
  const second=thread(30,'gpt-beta','max')+settings(2,31,'gpt-beta','max')+replay+count(37,usageB,both)+finish(2,38);
  const noRequest=thread(50,'gpt-pending','low');
  const thirdUsage=tokens(600,0,90,0,0), fourthUsage=tokens(400,undefined,160,10,0);
  const third=line(80000,'compacted',{compaction_response_id:'private-compact'})+
    thread(86400,'gpt-beta','low')+settings(3,86401,'gpt-beta','low')+
    record(3,86406,'gpt-beta',thirdUsage,tokens(10600,1800,590,150,20))+
    count(86407,thirdUsage,tokens(10600,1800,590,150,20),80000);
  const fourth=thread(86415,'gpt-alpha','low')+settings(4,86416,'gpt-alpha','low')+
    record(4,86421,'gpt-alpha',fourthUsage,tokens(11000,undefined,750,160,20));
  return {head,first,second,replay,noRequest,third,fourth};
}

// Legacy settings and pending payloads must not restore a removed destination.
export async function checkModelCache({widget,page,click,ok,resize,q,ids}) {
  const retired=['.hub-stats','.hub-session-tabs','.hub-motion','.pt-stats','.stats-tab',
    '.model-cache-details','.pt-cache-compare','.pt-speed-details-link','.pt-ctx-history',
    '.pt-speed-switch[data-point=switch]','.pt-agent-details','.hub-agent-details','[name=modelCache]'];
  const check=async()=>{
    assert.equal(await page(q(retired.join(','))+'===null'),true);
    const p=await widget.pulse();
    assert(!p.statsQuery && !p.hubSpeed);
  };
  const a=ids[0], {first,second}=modelExample(a);
  const ledger=new Ledger(a,{modelCache:true,localStats:true});
  for(const row of (first+second).trim().split('\n'))ledger.ingest(row);
  const legacy=ledger.view({grain:'day'});
  assert(legacy.modelCache.changes.length && legacy.localStats.total.count===2);
  const config=widget.config;
  try{
    for(const language of ['zh-CN','en']){
      await widget.remove();
      widget.config={...config,privacy:{...config.privacy,language},settings:{...config.settings,modelCache:true}};
      await widget.mount();
      await resize(language==='en'?480:1160,850);
      const p=await widget.pulse();
      assert.equal(p.id,a);
      assert(await widget.update(a,legacy,p.settings,p.epoch));
      await click('.entry');await check();
      await click('.pt-ctx-settings');await check();
      await click('.hub-home');await check();
      assert(await page(q('.hub-overview')+'.checkVisibility()'));
      await click('.hub-dismiss');
      await click('#pt-speed');await check();
      assert(await page(q('.pt-velocity')+'.checkVisibility()'));
    }
  }finally{
    await widget.remove();widget.config=config;await widget.mount();
  }
  ok('neither legacy model settings nor late session data restore analysis routes in either language');
}
