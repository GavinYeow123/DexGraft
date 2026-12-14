import {optedIn,grantFixture} from './privacy-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {cp,mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {setTimeout as pause} from 'node:timers/promises';
import {VERSION,defaults} from '../src/settings.mjs';
import {initialize} from '../src/version-store.mjs';

// Run the actual polling and aggregation loop from a disposable managed tree.
// The synthetic renderer is the only source of user interactions. No desktop
// activation, CDP, personal sessions, network refresh or real settings.
test('after a cold mount the sidebar delivers device totals, keeps pulsing and reopens across a thread switch',
  {timeout:20000},async t=>{
    const home=await mkdtemp(join(await realpath(tmpdir()),'pt-rail-'));
    t.after(()=>rm(home,{recursive:true,force:true,maxRetries:4}));
    const rt=join(home,'.runtime'),src=join(home,'versions',VERSION,'src');
    const sessions=join(home,'sessions'),day=join(sessions,'2025','01','02');
    await mkdir(rt);await mkdir(day,{recursive:true});
    await cp(new URL('../src/',import.meta.url),src,{recursive:true});
    await initialize(home,VERSION);
    await writeFile(join(rt,'active.lock'),String(process.pid));
    const {watch}=await import(pathToFileURL(join(src,'runner.mjs')));
    const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
    const at=new Date(Date.now()-60000).toISOString();
    const line=(type,payload)=>JSON.stringify({timestamp:at,type,payload})+'\n';
    for(const [i,id] of ids.entries()){
      const scope={thread_id:id,turn_id:'turn-'+i,model:'gpt-5.4'};
      const usage={input_tokens:100+i*100,cached_input_tokens:30,output_tokens:20,total_tokens:120+i*100};
      await writeFile(join(day,'rollout-2025-01-02T00-00-00-'+id+'.jsonl'),
        line('session_meta',{id})+line('turn_context',{...scope,effort:'high'})+
        line('token_usage_record',{...scope,response_id:'r-'+i,usage,turn_token_usage:usage,thread_token_usage:usage}));
    }
    const settings={...defaults,priceUpdates:false,quota:false};
    const status=async()=>JSON.parse(await readFile(join(rt,'status.json'),'utf8'));
    const view={adapter:VERSION,adapterPid:process.pid,ownerVerified:true,connected:true,switches:0};
    const delivered=[],times=[],changed=new Set();
    let stage='mount',pulses=0,lastDelivery=0,epoch=1;
    await grantFixture(rt);
    const widget={config:{privacy:optedIn},
      cdp:{open:true},
      async pulse(){
        assert(++pulses<800,'sidebar timed out in '+stage);
        let overview=null,action,pausedOverview;
        if(stage==='mount')stage='first';
        else if(stage==='first'){
          if(pulses===2)assert.equal((await status()).phase,'mounted');
          overview={scope:'device',ticket:1,scan:1,period:'7'};
        }else if(stage==='park'){
          pausedOverview=1;
          if(pulses-lastDelivery>=3)stage='resume';
        }else if(stage==='resume'){
          overview={scope:'device',ticket:2,scan:1,period:'30'};
        }else if(stage==='close'){
          if(pulses-lastDelivery>=3){epoch=2;stage='second';}
        }else if(stage==='second'){
          overview={scope:'thread',ticket:3,scan:3,period:'7'};
        }else if(stage==='reopen'){
          if(pulses-lastDelivery>=2)stage='third';
        }else if(stage==='third'){
          overview={scope:'device',ticket:4,scan:4,period:'7'};
        }else if(stage==='done' && pulses-lastDelivery>=3)action='remove';
        return {generation:1,epoch,id:ids[epoch-1],settings,transitions:epoch-1,kind:'composer',
          mounted:true,active:true,composerMounted:true,sidebarMounted:true,hasData:false,overview,pausedOverview,action};
      },
      async waitForOverview(){await pause(8);},
      async releaseReport(){return true;},
      async update(id){changed.add(id);return true;},
      async overview(ticket,data,e){
        assert.equal(e,epoch);
        assert.equal(ticket,delivered.length+1);
        assert.ok(data?.rows.length,'missing overview rows');
        delivered.push(data.rows.reduce((n,row)=>n+row.total,0));
        lastDelivery=pulses;
        times.push(data.at);
        stage=['park','close','reopen','done'][ticket-1];
        return true;
      }
    };
    await watch(widget,view,sessions);
    assert.deepEqual(delivered,[340,340,220,340]);
    assert.equal(times[1],times[0],'a parked scan reprojects without reading the directory again');
    assert.notEqual(times[3],times[0],'a new binding cannot use the parked scan');
    assert.deepEqual([...changed],ids);
    assert(pulses>=lastDelivery+3);
    const last=await status();
    assert.equal(last.phase,'mounted');
    assert(last.sidebarMounted&&last.composerMounted&&last.connected);
    assert.equal(last.switches,1);
    assert.equal(last.confirmError,undefined);
    assert.equal(await readFile(join(rt,'active.lock'),'utf8'),String(process.pid));
  });
