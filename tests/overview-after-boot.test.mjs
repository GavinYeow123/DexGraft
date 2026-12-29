import {savePrivacy,undecided} from '../src/privacy.mjs';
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

test('current overview checks only known subagents on demand, including a nested archive, without changing usage',
  {timeout:12000},async t=>{
    const home=await mkdtemp(join(await realpath(tmpdir()),'pt-index-'));
    t.after(()=>rm(home,{recursive:true,force:true,maxRetries:4}));
    const rt=join(home,'.runtime'),src=join(home,'src'),sessions=join(home,'sessions');
    const day=join(sessions,'2025','01','02'),archive=join(home,'archived_sessions');
    await mkdir(rt);await mkdir(day,{recursive:true});await mkdir(archive);await grantFixture(rt);
    await cp(new URL('../src/',import.meta.url),src,{recursive:true});
    // This isolated runner has no CLI implementation. Record its arguments only.
    const stub=join(src,'quota-refresh.mjs');
    await writeFile(stub,`export const calls=[];
      export async function readAgentIndex({threadId,parents,permit}){
        if(!await permit())throw Error('denied');
        calls.push([threadId,...parents]);
        return {known:2,matched:2,nested:1,archived:1};
      }`);
    const {calls}=await import(pathToFileURL(stub));
    const {watch}=await import(pathToFileURL(join(src,'runner.mjs')));
    const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
    const timestamp=new Date(Date.now()-60000).toISOString();
    const line=(type,payload)=>JSON.stringify({timestamp,type,payload})+'\n';
    for(const [n,parent] of [[1,0],[2,1],[3,2],[4,0],[5,4]]) {
      const scope={thread_id:id(n),turn_id:'t'+n,model:'demo'};
      const source=parent?{subagent:{thread_spawn:{parent_thread_id:id(parent)}}}:'cli';
      const usage={input_tokens:10,cached_input_tokens:4,output_tokens:2,total_tokens:12};
      const refs=n===1?[2,3,4,5,6].map(k=>line('event_msg',{...scope,type:'item_completed',
        item:{type:'SubAgentActivity',agent_thread_id:id(k),kind:'started',agent_path:'/root/same'}})).join(''):'';
      await writeFile(join(n===3?archive:day,'rollout-2025-01-02T00-00-00-'+id(n)+'.jsonl'),
        line('session_meta',{id:id(n),source,cli_version:'0.177.4'})+line('turn_context',scope)+
        line('token_usage_record',{...scope,response_id:'r'+n,usage,thread_token_usage:usage,turn_token_usage:usage})+refs);
    }
    const settings={...defaults,priceUpdates:false,quota:false,includeAgents:true};
    const states=[],totals=[];
    let pulses=0,gesture=0;
    const widget={config:{privacy:optedIn},cdp:{open:true},generation:1,
      async pulse(){
        assert(++pulses<250,'index request did not settle');
        return {generation:1,epoch:2,id:id(1),settings,transitions:0,kind:'composer',mounted:true,active:true,
          sessionSource:'composer',sessionState:'identified',composerMounted:true,overviewHidden:false,
          overview:{scope:'thread',ticket:3,scan:3,period:'7',includeAgents:true},agentIndexTicket:gesture,
          action:states.at(-1)==='verified'?'remove':null};
      },
      async waitForOverview(){await pause(5);},
      async update(){return true;},
      async agentIndexActive(...args){assert.deepEqual(args,[1,2,3,1]);return true;},
      async overview(ticket,data){
        assert.equal(ticket,3);
        states.push(data.agentIndex?.state);
        totals.push(data.rows.reduce((n,row)=>n+row.total,0));
        if (!gesture) {
          assert.equal(calls.length,0);
          assert.deepEqual(data.agentIndex,{state:'available',known:2});
          gesture++;
        }
        return true;
      }};
    await watch(widget,{switches:0,reloads:0},sessions);
    assert.deepEqual(states,['available','pending','verified']);
    assert.deepEqual(totals,[36,36,36]);
    assert.deepEqual(calls,[[id(1),[id(2),id(1)],[id(3),id(2)]]]);
  });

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

test('returning from device requests revalidates only the originating overview ordinals, without extending their lifetime',
  {timeout:20000},async t=>{
    const home=await mkdtemp(join(await realpath(tmpdir()),'pt-request-return-'));
    let db;
    t.after(()=>{db?.close();return rm(home,{recursive:true,force:true,maxRetries:4});});
    const rt=join(home,'.runtime'),src=join(home,'src'),sessions=join(home,'sessions');
    const day=join(sessions,'2026','01','03'),origin=+new Date(2026,0,3,12);
    let clock=origin;
    t.mock.method(Date,'now',()=>clock);
    await mkdir(rt);await mkdir(day,{recursive:true});await grantFixture(rt);
    await cp(new URL('../src/',import.meta.url),src,{recursive:true});
    const prior=process.env.CODEX_HOME;
    process.env.CODEX_HOME=home;
    t.after(()=>{if(prior===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=prior;});
    const {watch}=await import(pathToFileURL(join(src,'runner.mjs')));
    const {DatabaseSync}=await import('node:sqlite');
    db=new DatabaseSync(join(home,'state_5.sqlite'));
    db.exec('CREATE TABLE thread_sections(id TEXT PRIMARY KEY,name TEXT); CREATE TABLE threads(id TEXT PRIMARY KEY,thread_section_id TEXT)');
    const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
    for(const n of [1,2])db.prepare('INSERT INTO thread_sections VALUES(?,?)').run(id(n+10),'Demo');
    async function log(n,drive,section,total) {
      db.prepare('INSERT OR REPLACE INTO threads VALUES(?,?)').run(id(n),id(section+10));
      const line=(type,payload)=>JSON.stringify({timestamp:new Date(origin-100).toISOString(),type,payload})+'\n';
      const scope={thread_id:id(n),turn_id:'t'+n,model:'alpha'};
      const usage={input_tokens:total-1,cached_input_tokens:0,output_tokens:1,total_tokens:total};
      await writeFile(join(day,'rollout-2026-01-03T10-00-00-'+id(n)+'.jsonl'),
        line('session_meta',{id:id(n),cwd:drive+':/PRIVATE/Shared'})+line('turn_context',scope)+
        line('token_usage_record',{...scope,response_id:'r'+n,usage,thread_token_usage:usage,turn_token_usage:usage}));
    }
    const settings={...defaults,priceUpdates:false,quota:false,includeAgents:false};
    for(const mode of ['analysis','resume','expired','rebind','new-scan','hidden','closed','force','replace']){
      await log(1,'C',1,100);await log(2,'D',2,200);
      let stage='first',pulses=0,selection,requests=0,idle=0;
      const widget={config:{privacy:optedIn},cdp:{open:true},generation:1,
        pulse(){
          assert(++pulses<200,'request round trip stalled in '+mode+' / '+stage);
          const p={generation:1,epoch:1,settings,transitions:0,mounted:true,active:true,panelOpen:true};
          if(stage==='done')return {...p,action:'remove'};
          if(stage==='requests' && mode==='analysis')return {...p,pausedOverview:1,requestView:1,
            requests:{scope:'device',ticket:1,turns:[],query:{...selection,mode:'chat',sort:'total',
              desc:true,period:'all',page:0,size:12}}};
          if(stage==='requests')return {...p,pausedOverview:1,requests:{scope:'device',ticket:requests+1,turns:[]}};
          if(stage==='idle'){
            if(++idle===2)stage=mode==='expired' && requests===1?'requests':'return';
            return {...p,pausedOverview:mode==='closed'?0:1,overviewHidden:mode==='hidden'};
          }
          const back=stage==='return';
          if(back && mode==='rebind')p.epoch++;
          return {...p,overview:{scope:'device',period:'7',ticket:back?3:selection?2:1,
            scan:back && mode==='new-scan'?3:1,force:back && mode==='force',...selection}};
        },
        waitForOverview(){return pause(3);},
        async requestReport(g,e,ticket,data){
          assert.deepEqual([g,e,ticket,data.rows.length],[1,1,++requests,mode==='analysis'?1:2]);
          if(mode==='analysis'){
            assert.equal(data.analysis.summary.total,100);
            assert.equal(data.rows[0].project,selection.projectId);
            assert.equal(data.rows[0].section,selection.sectionId);
            assert.doesNotMatch(JSON.stringify(data),/PRIVATE|00000000-0000/i);
          }else assert.doesNotMatch(JSON.stringify(data),/project|section|PRIVATE|Shared|Demo|00000000-0000/i);
          clock+=mode==='expired'?30000:1000;
          if(mode!=='expired'||requests===2) {
            // Both labels are identical. Membership and amounts have changed.
            await log(1,'D',2,1111);await log(2,mode==='replace'?'E':'C',1,2222);
          }
          idle=0;stage='idle';return true;
        },
        overview(ticket,data){
          const total=data.rows.reduce((n,r)=>n+r.total,0);
          if(stage==='first'){
            assert.equal(total,300);
            selection={projectId:data.byProject.find(r=>r.total===100).projectId,projectSnapshot:data.projectSnapshot,
              sectionId:data.bySection.find(r=>r.total===100).sectionId,sectionSnapshot:data.sectionSnapshot};
            stage='chosen';
          }else if(stage==='chosen'){
            assert.equal(total,100);stage='requests';
          }else{
            assert.equal(stage,'return');
            const project=mode==='resume'||mode==='analysis',section=project||mode==='replace';
            for(const [key,keep] of [['project',project],['section',section]]){
              assert.equal(data[key+'Id'],keep?selection[key+'Id']:undefined,mode+' '+key);
              assert.equal(data[key+'Snapshot']===selection[key+'Snapshot'],keep,mode+' '+key);
            }
            assert.equal(total,section?2222:3333,mode);
            stage='done';
          }
          return true;
        }};
      await watch(widget,{switches:0,reloads:0},sessions);
      assert.equal(stage,'done');assert.equal(requests,mode==='expired'?2:1);
      clock+=2000;
    }
  });

test('weekly overview resolves an empty session without replacing its quota or leaking across bindings',
  {timeout:12000},async t=>{
    const home=await mkdtemp(join(await realpath(tmpdir()),'pt-weekly-'));
    t.after(()=>rm(home,{recursive:true,force:true,maxRetries:4}));
    const rt=join(home,'.runtime'),src=join(home,'src'),sessions=join(home,'sessions');
    const day=join(sessions,'2025','01','02');
    await mkdir(rt);await mkdir(day,{recursive:true});await grantFixture(rt);
    await cp(new URL('../src/',import.meta.url),src,{recursive:true});
    const {watch}=await import(pathToFileURL(join(src,'runner.mjs')));
    const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
    const timestamp=new Date(Date.now()-60000).toISOString();
    const line=(type,payload)=>JSON.stringify({timestamp,type,payload})+'\n';
    const reset=Math.floor(Date.now()/1000)+86400;
    for (const n of [1,2,3]) {
      const header=line('session_meta',{id:id(n),model_provider:'openai',account_scoped:true,
        creator_account_id:id(n===3?98:99),creator_user_id:'local-only'});
      const quota=line('event_msg',{type:'token_count',info:null,rate_limits:{limit_id:'codex',
        primary:{window_minutes:10080,resets_at:reset,used_percent:12}}});
      await writeFile(join(day,'rollout-2025-01-02T00-00-00-'+id(n)+'.jsonl'),header+(n===2?quota:''));
    }
    const settings={...defaults,priceUpdates:false,quota:true,includeAgents:false};
    let ticket=1,pulses=0;
    const widget={config:{privacy:optedIn},cdp:{open:true},generation:1,
      async pulse(){
        assert(++pulses<300);
        return {generation:1,epoch:ticket<3?1:2,id:id(ticket<3?1:3),settings,transitions:0,kind:'composer',
          mounted:true,active:true,composerMounted:true,overviewHidden:false,
          overview:{scope:ticket===2?'thread':'device',ticket,scan:ticket,period:'cycle',includeAgents:false},
          action:ticket>3?'remove':null};
      },
      async waitForOverview(){await pause(5);},
      async update(key,data){assert(!data?.windows?.length);return true;},
      async overview(received,data){
        assert.equal(received,ticket);
        if (ticket<3) assert.equal(data.start,reset*1000-604800000);
        else assert(data.unavailable);
        assert(!JSON.stringify(data).includes('local-only'));
        ticket++;
        return true;
      }};
    await watch(widget,{switches:0,reloads:0},sessions);
    assert.equal(ticket,4);
  });

for (const retention of ['memory','7']) test('weekly review reaches the real runner, saves a verified label and isolates another account: '+retention,
  {timeout:15000},async t=>{
    const home=await mkdtemp(join(await realpath(tmpdir()),'dg-review-watch-'));
    t.after(()=>rm(home,{recursive:true,force:true,maxRetries:4}));
    const rt=join(home,'.runtime'),src=join(home,'src'),sessions=join(home,'sessions');
    const day=join(sessions,'2025','01','02');
    const policy={...optedIn,retention};
    await mkdir(rt);await mkdir(day,{recursive:true});await savePrivacy(rt,policy,undecided);
    await cp(new URL('../src/',import.meta.url),src,{recursive:true});
    const {watch}=await import(pathToFileURL(join(src,'runner.mjs')));
    const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
    const timestamp=new Date(Date.now()-60000).toISOString();
    const line=(type,payload)=>JSON.stringify({timestamp,type,payload})+'\n';
    const reset=Math.floor(Date.now()/1000)+86400;
    for (const n of [1,2,3]) {
      const header=line('session_meta',{id:id(n),model_provider:'openai',account_scoped:true,
        creator_account_id:id(n===3?901:900+n),creator_user_id:'local-only'});
      const sample=line('event_msg',{type:'token_count',rate_limits:{limit_id:'codex',plan_type:'pro',
        primary:{window_minutes:10080,resets_at:reset,used_percent:12}}});
      await writeFile(join(day,'rollout-2025-01-02T00-00-00-'+id(n)+'.jsonl'),header+sample);
    }
    const settings={...defaults,priceUpdates:false,quota:true,quotaHistory:true,localStats:true};
    const reports=[];
    let pulses=0;
    const widget={config:{privacy:policy},cdp:{open:true},generation:1,
      async pulse(){
        assert(++pulses<350,'review did not complete');
        const thread=reports.length<2?1:reports.length===2?3:2;
        return {generation:1,epoch:Math.max(1,reports.length),id:id(thread),settings,transitions:0,kind:'composer',
          mounted:true,active:true,composerMounted:true,overviewHidden:false,panelOpen:true,
          quotaRequest:{ticket:1,manual:0,local:false,review:{scan:1,left:0,seq:reports.length+1,
            ...(reports.length===1?{set:'card'}:{})}},action:reports.length>3?'remove':null};
      },
      async waitForOverview(){await pause(5);},
      async update(){return true;},
      async reviewActive(){return true;},
      async quotaReport(ticket,data){
        if (data.progress) {
          assert(data.progress.done<=data.progress.total);
          return true;
        }
        reports.push(data);return true;
      }};
    await watch(widget,{switches:0,reloads:0},sessions);
    assert.deepEqual(reports.map(r=>r.rows[0].label),['auto','card','card','auto']);
    assert.equal(reports[2].info.now,reports[0].info.now,'same account reuses the completed scan');
    assert.equal(reports[2].cached,false,'fresh account data does not require a second scan');
    assert.equal(reports[3].info.reused,0,'another account cannot inherit file entries');
    assert.doesNotMatch(JSON.stringify(reports)+await readFile(join(rt,'quota-labels.json'),'utf8'),/local-only|00000000-/);
    if (retention==='memory') await assert.rejects(readFile(join(rt,'overview-cache.json')), {code:'ENOENT'});
    else {
      const raw=await readFile(join(rt,'overview-cache.json'),'utf8');
      assert.doesNotMatch(raw,/local-only|00000000-|session_meta|creator_|rollout-/);
      assert.equal(JSON.parse(raw).entries.filter(([,v])=>v.weekly).length,3);
      reports.length=0;pulses=0;
      await watch(widget,{switches:0,reloads:0},sessions);
      assert.equal(reports[0].info.reused,2);
      assert.equal(reports[3].info.reused,1);
    }
  });
