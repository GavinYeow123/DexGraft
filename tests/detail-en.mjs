import assert from 'node:assert/strict';
import {afterPaint} from './browser-driver.mjs';
import {Ledger} from '../src/telemetry.mjs';
import {optedIn} from './privacy-fixture.mjs';
import {sampleLog} from './insights-layout.mjs';
import {modelExample} from './model-cache-layout.mjs';

// Reuse the verified, disposable fixture tab. No real account, clipboard,
// downloads, CLI, session files or network responses are needed here.
export async function checkEnglishDetails({w,conn,page,click,panel,ok,A,data}) {
  const saved=w.config;
  const initial=await page('({dark:document.body.classList.contains("dark"),zoom:document.documentElement.style.zoom,rail:!!document.querySelector("#pt-test-rail")})');
  const q=s=>panel+'.querySelector('+JSON.stringify(s)+')';
  const config={...saved,privacy:{...optedIn,language:'en'},settings:{
    ...saved.settings,enabled:true,modelCache:true,quota:true,quotaHistory:true,localStats:true,
    sidebar:true,paceAlert:false,lowAlert:false,resetAlert:false
  }};
  const seen=Date.now()-120000,iso=h=>new Date(seen+h*3600000).toISOString();
  const win={name:'secondary',minutes:10080,resetsAt:iso(84),usedPct:38,remainingPct:62,history:[20,29,38]};
  const group={id:'codex',plan:'plus',at:iso(0),windows:[win]};
  const points=rows=>rows.map(([h,remainingPct])=>({at:iso(h),remainingPct}));
  const sample={id:group.id,plan:group.plan,name:win.name,minutes:win.minutes,resetsAt:win.resetsAt,
    points:points([[-60,88],[-27,82],[-18,80],[-3,71],[0,62]]),
    previous:[{resetsAt:iso(-84),points:points([[-224,91],[-142,55],[-100,20]])}]};
  const detail=sampleLog(A);
  const paint=async (ledger=detail,extra={})=>{
    const p=await w.pulse();
    assert.equal(p.id,A);
    const snapshot={...data,...ledger.view(p.statsQuery),windows:[group],...extra};
    assert(await w.update(A,snapshot,p.settings,p.epoch));
    await afterPaint(conn,110);
  };
  const check=async (name,pattern)=>{
    await w.pulse();
    await afterPaint(conn,100);
    // Textarea values are checked separately from visible labels.
    const {content,labels,fit}=await page(`(()=>{
      const box=${panel}.querySelector('.panel');
      const nodes=[...box.querySelectorAll('*')].filter(e=>e.checkVisibility());
      const attrs=['title','data-help','aria-label','aria-description','placeholder','aria-valuetext'];
      return {content:box.innerText,labels:nodes.flatMap(el=>attrs.map(k=>el.getAttribute(k)||'')).join(' '),
        fit:box.scrollWidth<=box.clientWidth+1};
    })()`);
    assert.doesNotMatch(content+' '+labels,/[\u3400-\u9fff]|private-|MUST_NOT_RENDER/,name);
    assert(fit,name+' horizontal overflow');
    assert.match(content,pattern,name);
    ok('English · '+name);
  };
  const resize=async (width,zoom=1)=>{
    await conn.send('Emulation.setDeviceMetricsOverride',{width,height:840,deviceScaleFactor:1.5,mobile:false});
    await page('document.documentElement.style.zoom="'+zoom+'";document.body.classList.toggle("dark",'+(width<600)+')');
    await w.pulse();
    await afterPaint(conn,160,{width,height:840,scale:1.5});
  };
  try {
    w.config=config;
    await w.mount();
    await resize(1060);
    await paint();
    await click.openHub();
    await click('.hub-stats');
    await paint();
    await check('session stats',/Total tokens[\s\S]*Responses[\s\S]*Valid full turns/);
    assert.equal(await page(q('.pt-summary > :nth-child(2) .hub-number')+'.title'),'Unique responses 18');
    assert.deepEqual(await page('[...'+panel+'.querySelectorAll(".pt-breakdown > div > b")].map(el=>el.textContent).filter(t=>/^(Response|Full turn)/.test(t))'),
      ['Responses','Full turns']);
    await click('.pt-stat-info summary');
    await check('diagnostics',/Missing cache data/);
    await click('.pt-export-menu summary');
    await click('.pt-json');
    await check('frozen JSON export',/English fields/);
    const raw=await page(q('.pt-preview textarea')+'.value');
    assert.equal(JSON.parse(raw).Statistics[0].Responses,18);
    assert.doesNotMatch(raw,/[\u3400-\u9fff]|private-|MUST_NOT_RENDER/);
    await resize(390,1.25);
    await check('narrow export',/English fields/);
    assert.equal(await page(q('.pt-preview textarea')+'.value'),raw);
    await click('.pt-cancel');
    await click('.pt-detail-toggle');
    await check('narrow stats',/Token share[\s\S]*Uncached input[\s\S]*Peak turn/);
    assert(await page(q('.pt-breakdown')+'.scrollWidth<='+q('.pt-breakdown')+'.clientWidth+1'));
    await page(q('.pt-breakdown > button')+'.focus()');
    for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',{
      type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,...(type==='keyDown'?{text:'\r'}:{})
    });
    await paint();
    await check('keyboard model filter',/Clear filters/);
    await click('.pt-clear');
    await paint();
    await resize(1060);
    await click('.pt-export-menu summary');
    await click('.pt-csv');
    await check('frozen CSV export',/English fields/);
    const csv=await page(q('.pt-preview textarea')+'.value');
    assert.match(csv,/^\ufeff"Category","Period start"/);
    assert.doesNotMatch(csv,/[\u3400-\u9fff]|private-|MUST_NOT_RENDER/);
    await click('.pt-cancel');

    const e=modelExample(A),model=new Ledger(A,{localStats:true,modelCache:true});
    for(const row of (e.first+e.second+e.third+e.fourth).trim().split('\n'))model.ingest(row);
    await click('[data-opt=session-model]');
    assert.equal((await w.pulse()).statsQuery,null);
    await paint(model);
    for(const section of ['compare','settings','metrics']){
      const selector='.mc-section[data-panel='+section+']';
      if(!await page(q(selector)+'.open'))await click(selector+' summary');
    }
    await check('model comparison and settings',/Settings evidence/);
    await resize(390,1.25);
    await check('narrow model details',/Settings evidence/);

    await resize(1100);
    await click('.hub-home');
    const session=await w.pulse();
    const overview={at:iso(0),files:5,activeCount:2,rows:[
      {day:iso(-24).slice(0,10),hour:7,model:'alpha',effort:'high',count:2,input:100,base:60,cached:54,output:20,total:120},
      {day:iso(-24).slice(0,10),hour:9,model:'beta',effort:'low',agent:true,count:1,input:50,base:50,cached:25,output:20,total:70}]};
    assert(await w.overview(session.overview.ticket,overview,session.epoch));
    await check('daily usage and coverage',/Input coverage/);
    const dimension=q('select[data-opt=mix-by]');
    await page(dimension+'.focus()');
    for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',{
      type,key:'End',code:'End',windowsVirtualKeyCode:35
    });
    assert.equal(await page(dimension+'.value'),'effort');
    await resize(390,1.25);
    await check('narrow daily breakdown',/Unknown cache status/);
    assert(await page(q('.hub-grid')+'.checkVisibility() && '+q('.hub-mix')+'.checkVisibility()'));
    assert.match(await page(q('.hub-mix')+'.innerText'),/high[\s\S]*low/);
    assert.equal((await w.pulse()).overview.ticket,session.overview.ticket);
    await resize(1100);
    await click('.hub-quota');
    let p=await click.feature(w,'quota-chart');
    const send=report=>w.quotaReport(p.quotaRequest.ticket,report,p.epoch);
    assert(await send({kind:'local',data:{files:1,limited:true,series:[sample]}}));
    await check('quota',/≈ 17\.7 pp per day/);
    assert.match(await page(q('.pt-qd-cli')+'.innerText'),/online.*default CLI account.*session/i);
    assert.match(await page(q('.pt-qd-scope')+'.innerText'),/multiple accounts/i);
    assert.match(await page(q('.pt-qd-links .pt-qd-small')+'.innerText'),/browser account may differ/i);
    assert.equal(await page(q('.pt-qd-link')+'.innerText'),'Weekly quota usage · Device ›');
    await click('.pt-qd-scope .pt-info');
    await check('quota history scope',/limit type, plan, cycle and reset time/);
    await click('.pt-qd-scope .pt-info');
    for(const mode of ['day','cycle','daily','compare']){
      const tab='.pt-qc-tab[data-mode='+mode+']';
      await click(tab);
      assert.equal(await page(q(tab)+'.getAttribute("aria-pressed")'),'true');
      await check('quota '+mode,/Remaining/);
      if(mode==='daily'){
        assert.doesNotMatch(await page(q('.pt-qc-note')+'.innerText'),/Missing usage stays unknown/);
        await click('.pt-qc-daily-help');
        await check('daily quota method',/first and last samples of each local day[\s\S]*Missing usage stays unknown/);
      }
    }
    await click('.pt-qd-bell');
    await check('quota reminders',/Low quota alert[\s\S]*Warn if weekly quota may run out early/);
    assert.equal(await page(q('.hub-return')+'.ariaLabel'),'Back to quota');
    await resize(390,1.25);
    await check('narrow quota reminders',/Low quota alert/);
    await click('.hub-return');
    p=await w.pulse();
    assert.equal(await page(q('.pt-qc-tab[aria-pressed=true]')+'.dataset.mode'),'compare');
    await check('narrow quota and reminders',/≈ 17\.7 pp per day/);
    await click('.pt-qd-refresh');
    const {manual}=(await w.pulse()).quotaRequest;
    assert(await send({kind:'online',manual,error:'QUOTA_TIMEOUT'}));
    await check('quota error',/timed out/);
    await paint(detail,{windows:[{...group,at:iso(-1)}]});
    await check('stale quota',/Old snapshot/);
    const fast={...win,usedPct:78,remainingPct:22,history:[71,74,78],observed:[iso(-6),iso(-3),iso(0)]};
    await paint(detail,{windows:[{...group,windows:[fast]}]});
    await check('fast weekly use',/Aim for ≤ 6\.3 pp per day/);
    assert.equal(await page(q('.pt-qd-recent')+'.innerText'),'Down 7 pp over 6 h');
    assert.equal(await page(q('.pt-qd-advice')+'.innerText'),'About 22% of current pace');
    assert.equal((await w.pulse()).quotaRequest.manual,0);
    await click('.pt-qd-refresh');
    const refresh=(await w.pulse()).quotaRequest.manual;
    assert(refresh>manual&&await send({kind:'online',manual:refresh,groups:[{...group,plan:'pro'}]}));
    await check('quota source conflict',/CLI and session cycles or plans differ/);
    for(const [button,resetCredits,expected] of [
      ['.pt-qd-refresh',{availableCount:1},/Check expiry/],
      ['.pt-qd-expiry',{availableCount:1},/Expiry could not be confirmed[\s\S]*Retry/],
      ['.pt-qd-expiry',{availableCount:1,noExpiry:true},/No expiry date/]
    ]){
      await click(button);
      const {manual,resetDetails}=(await w.pulse()).quotaRequest;
      assert.equal(!!resetDetails,button==='.pt-qd-expiry');
      assert(await send({kind:'online',manual,groups:[{...group,plan:'pro'}],resetCredits}));
      await check('quota credit expiry',expected);
    }
    assert(!await page(q('.pt-qd-chart')+'?.checkVisibility()'));

    await resize(1100);
    await click('.hub-dismiss');
    const active=sampleLog(A,{},Date.now()-17*86400000-6000);
    await paint(active,{speed:{}});
    await click('#pt-speed');
    await check('before first usage',/No usage reported yet/);
    assert.match(await page(q('.speed-label')+'.innerText'),/^\d+s$/);
    await paint(active);
    await check('speed',/estimate/i);
    assert.match(await page(q('.pt-speed-age')+'.innerText'),/Reported \d+ s ago/);
    await click('.pt-speed-history summary');
    await check('speed details',/First token|full turn/i);
    await resize(390,1.25);
    await check('narrow speed',/estimate/i);
    await paint(detail,{speed:{latest:{...detail.view().speed.latest,reasoning:100,output:400,durationMs:6000,rate:400/6,
      firstTokenMs:500,reply:{beforeMs:3000,durationMs:2000,output:100,rate:50}}},
      timing:{turns:1,valid:1,status:'completed',turnMs:6000,firstTokenMs:500,turnToolMs:2000}});
    await check('narrow timing and reasoning',/Last turn breakdown[\s\S]*Reasoning 25\.0%/);
    assert.match(await page(q('.pt-reply-start')+'.innerText'),/Time to final reply\s*3 s/);
    assert.equal(await page(q('.speed-label')+'.textContent'),'66.7 tok/s');
    assert.equal(await page(q('.pt-visible-rate strong')+'.textContent'),'50.0 tok/s');
    const heights=()=>page(`[...${q('.dg-speed-grid')}.querySelectorAll('.pt-kv-row strong')]
      .filter(el=>el.checkVisibility()).map(el=>el.getBoundingClientRect().bottom)`);
    const expanded=await heights();
    assert.equal(expanded.length,2);
    assert(Math.max(...expanded)-Math.min(...expanded)<2,'expanded metrics align beside the reasoning denominator');
    await click('.pt-speed-history summary');
    await check('narrow reply duration',/Final reply average[\s\S]*400 tokens \/ 6 s[\s\S]*100 tokens \/ 2 s/);
    assert(await page(`(()=>{
      const b=${q('.panel')}, old=b.style.width, selector=${q('.dg-speed-select')};
      const link=${q('.pt-speed-details-link')}, copy=${q('.pt-speed-foot .pt-copy-btn')};
      try {
        b.style.width='276px';
        const range=document.createRange();
        range.selectNodeContents(link);
        return b.scrollWidth<=b.clientWidth && selector.parentNode.clientWidth>=selector.offsetWidth &&
          getComputedStyle(selector.parentNode).flexShrink==='0' && range.getClientRects().length===1 &&
          copy.innerText==='Copy session summary' && link.offsetTop===copy.offsetTop;
      } finally { b.style.width=old; }
    })()`),'narrow English speed keeps the mode and both footer actions on one line');
    const baselines=await heights();
    assert.equal(baselines.length,2);
    assert(Math.max(...baselines)-Math.min(...baselines)<2,'speed values align when the first caption wraps');
    await paint(detail,{speed:{latest:{...detail.view().speed.latest,reasoning:100,output:400,durationMs:6000,rate:400/6,
      firstTokenMs:500}},timing:{turns:1,valid:1,status:'completed',turnMs:6000,firstTokenMs:500,turnToolMs:2000}});
    const columns=await heights();
    assert.equal(columns.length,3);
    assert(Math.max(...columns)-Math.min(...columns)<2);
    await click('.pt-speed-history summary');
    assert.equal((await heights()).length,3,'all metrics remain visible after opening reasoning');
    const speedKey=async(key,windowsVirtualKeyCode)=>{
      await page(q('.dg-speed-select')+'.focus()');
      for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode});
    };
    await speedKey('ArrowDown',40);
    await check('narrow same-model history',/Weighted · Full turn[\s\S]*12 samples/);
    assert.doesNotMatch(await page(q('.speed-details')+'.innerText'),/Last turn (?:average|TTFT|breakdown|· Reasoning|tool calls)/);
    assert.match(await page(q('#pt-speed')+'.dataset.hint'),/Weighted · Full turn/);
    await paint(detail,{insights:{...detail.view().insights,history:{count:0,points:[]}}});
    await check('limited speed history',/Limited history · Showing this turn’s estimate/);
    await speedKey('Home',36);

    await resize(1100);
    await click('.entry');
    const {contextTicket}=await w.pulse();
    const direct={childTicket:contextTicket,children:{rows:[{name:'Test agent',state:'completed',
      total:25000,tokens:12000,capacity:48000,input:20000,cached:10000,slot:1,responses:2,
      observedToolCalls:3,partial:false}]}};
    await paint(model,{paired:false,context:null,compaction:null});
    await check('waiting for context',/Waiting for a context report\s+Updates automatically when data arrives\./);
    for (const action of ['.pt-copy-compact','.pt-copy-compact-quiet']) assert(!await page(q(action)+'.checkVisibility()'));
    await paint(model,direct);
    assert.equal(await page(q('.pt-cr-total .pt-cr-lbl')+'.textContent'),'Latest total');
    await click('.ctx-switch [data-scope=turn]');
    assert.equal(await page(q('.pt-copy-compact-quiet')+'.checkVisibility()'),false);
    await paint(model,{...direct,paired:false,context:data.context});
    await check('unpaired snapshot',/Snapshot · Awaiting match/);
    await paint(model,{...direct,paired:true,context:{...data.context,quality:'last-only'}});
    await check('matching response with conflicting totals',/Latest response matches, but totals differ/);
    assert.doesNotMatch(await page(q('.pt-ctx-main')+'.innerText'),/Snapshot|Awaiting match/);
    await paint(model,{...direct,paired:true,context:data.context});
    assert.match(await page(q('.ctx-caption')+'.innerText'),/\d\d:\d\d:\d\d/);
    await click('.ctx-estimate');
    await check('independent reminder threshold',/DexGraft alerts are separate/);
    await click('.ctx-estimate');
    assert.equal(await page(q('.ctx-cache-toggle')+'.ariaExpanded'),'false');
    await click('.ctx-cache-toggle');
    await check('turn scope and compact action',/Turn total[\s\S]*Copy \/compact/);
    assert.equal(await page(q('.pt-copy-compact-quiet')+'.ariaDescription'),'Copies the command without sending it or replacing your draft.');
    const actionRows=()=>page(`(()=>{
      const bar=${q('.pt-ctx-foot')},buttons=[...bar.querySelectorAll('button')];
      const rows=new Map();
      for(const b of buttons){
        const r=b.getBoundingClientRect(),s=getComputedStyle(b);
        if (!b.checkVisibility() || parseFloat(s.fontSize)<12 || b.scrollWidth>b.clientWidth+1 ||
            r.height/parseFloat(s.lineHeight)>2.05) return null;
        const y=Math.round(r.y+r.height/2);
        rows.set(y,(rows.get(y)||0)+1);
      }
      return [...rows.values()];
    })()`);
    assert.deepEqual(await actionRows(),[3],'three single-line actions with the settings control in the header');
    await resize(390,1.25);
    assert.deepEqual(await actionRows(),[3],'all three footer actions fit at high zoom');
    assert(await page(q('.dg-pop-top .pt-ctx-settings')+'.checkVisibility()'));
    assert.equal(await page(q('.pt-ctx-settings')+'.ariaLabel'),'DexGraft settings');
    await resize(1100);
    await paint(model,direct);
    await click('.ctx-switch [data-scope=thread]');
    assert.equal(await page(q('.pt-cr-total .pt-cr-lbl')+'.textContent'),'Session total');
    await click('.pt-ctx-tabs [data-tab=agents]');
    assert.match(await page(q('.pt-cr-total .pt-cr-pct')+'.title'),/^[\d,]+ tokens$/);
    assert.equal(await page(q('.ctx-child-usage > span:last-child')+'.title'),'12,000 / 48,000 tokens');
    await click('.ctx-summary');
    await check('subagent context and lower-bound tool count',/Direct subagents[\s\S]*Tool calls ≥ 3[\s\S]*Subagent details ›/);
    assert(!await page(q('.pt-ctx-history')+'.checkVisibility()'));
    await click('.ctx-agents-head .pt-info');
    await check('subagent scope and verification',/Up to 12[\s\S]*unverified/i);
    await click('.ctx-agents-head .pt-info');
    await paint(model,{childTicket:contextTicket,children:{rows:['waiting','aborted','failed',null].map(state=>({state}))}});
    assert.deepEqual(await page('[...'+q('.ctx-list')+'.querySelectorAll(".ctx-state")].map(el=>el.textContent)'),
      ['Waiting','Interrupted','Failed','Unknown status']);
    await paint(model,direct);
    await click('.pt-compact-pill');
    await check('compaction',/compaction/i);
    await resize(390,1.25);
    await check('narrow compaction',/compaction/i);
    assert(await page(`(()=>{
      const tab=${q('.pt-ctx-tabs [data-tab=parts]')};
      const range=document.createRange();
      range.selectNodeContents(tab);
      return tab.checkVisibility() && range.getClientRects().length===1 && tab.scrollWidth<=tab.clientWidth+1;
    })()`),'Breakdown stays on one line at high zoom');
    await click.settings();
    await click('[data-module=alerts]');
    await check('budget and turn alerts',/Estimated cost budget alert[\s\S]*Preview chime/);
    await click('[data-module=display]');
    await check('subscription fee reference',/Monthly subscription fee/);
    assert.equal(await page(q('.dg-display-language')+'.options[0].textContent'),'Simplified Chinese');
    await click('[data-module=chats]');
    const {generation,limits}=await w.pulse();
    assert.equal(limits.action,'read');
    assert(await w.chatLimitsReport(generation,limits.ticket,{context:272000,agents:6,
      supportsCompactLimit:true,compactLimit:210000,resolvedCompactLimit:210000}));
    await check('narrow chat presets and compaction threshold',/Balanced[\s\S]*Auto-compaction threshold/);
    assert.equal(await page(q('.dg-limit-compactLimit')+'.value'),'210000');
  } finally {
    w.config=saved;
    await w.remove();
    if(!initial.rail)await page('document.querySelector("#pt-test-rail")?.remove()');
    await page('document.body.classList.toggle("dark",'+initial.dark+');document.documentElement.style.zoom='+JSON.stringify(initial.zoom));
    await conn.send('Emulation.clearDeviceMetricsOverride');
  }
}
