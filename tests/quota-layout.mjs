import assert from 'node:assert/strict';

// Synthetic fixture only. No runner, real session directory, account or CLI.
export async function checkQuotaLayout({widget,conn,page,click,move,ok,resize,snap,root,q,ids,app,main}) {
  const saved=widget.config,id=ids[0];
  const settings={...saved.settings,enabled:true,quota:true,quotaHistory:true,
    localStats:true,sidebar:true,paceAlert:false,lowAlert:false,resetAlert:false};
  const original=await page('[innerWidth,innerHeight,devicePixelRatio]');
  const hadRail=await page('!!document.getElementById("pt-test-rail")');
  const text=async sel=>{
    const value=await page(q(sel)+'?.textContent');
    assert.equal(typeof value,'string','missing quota element '+sel);
    return value;
  };
  const visible=sel=>page('!!'+q(sel)+'?.checkVisibility()');
  const count=sel=>page(root+'.querySelectorAll('+JSON.stringify(sel)+').length');
  const balances=()=>page(`[...${root}.querySelectorAll('.pt-qd-card .pt-qd-number strong')].map(c=>parseFloat(c.textContent))`);
  const point=(sel,left=false)=>page(`(()=>{
    const el=${q(sel)};
    el.scrollIntoView({block:'center',behavior:'instant'});
    const r=el.getBoundingClientRect();
    return {x:r.left+${left?'1':'r.width/2'},y:r.top+r.height/2};
  })()`);
  const key=async(key,windowsVirtualKeyCode)=>{
    for(const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',{type,key,code:key===' '?'Space':key,windowsVirtualKeyCode,
      ...(type==='keyDown' && key==='Enter'?{text:'\r'}:{})});
  };
  const seen=Date.now()-120000,hour=3600000,iso=h=>new Date(seen+h*hour).toISOString();
  const w={name:'secondary',minutes:10080,resetsAt:iso(84),usedPct:38,remainingPct:62,history:[26,29,38]};
  const g={id:'codex',plan:'plus',at:iso(0),windows:[w]};
  const points=rows=>rows.map(([h,remainingPct])=>({at:iso(h),remainingPct}));
  const sample={id:g.id,plan:g.plan,name:w.name,minutes:w.minutes,resetsAt:w.resetsAt,
    points:points([[-60,88],[-27,82],[-18,80],[-3,71],[0,62]]),
    previous:[{resetsAt:iso(-84),points:points([[-91,94],[-86,83]])},
      {resetsAt:iso(-92),points:points([[-224,91],[-142,55],[-100,20]])}]};
  const local={kind:'local',data:{files:2,limited:true,series:[
    {...sample,plan:'pro',points:points([[.01,1]])},
    {...sample,resetsAt:iso(85),points:points([[.01,2]])},sample]}};
  const account={...g,plan:'pro',windows:[{...w,usedPct:4,remainingPct:96,history:undefined}]};
  const current=async()=> (await widget.pulse()).quotaRequest;
  try {
    await resize(1180,900);
    widget.config={...saved,settings};
    assert(await widget.mount());
    const initial=await widget.pulse(),epoch=initial.epoch;
    assert.equal(initial.id,id);
    assert.equal(initial.quotaRequest,null);
    const update=windows=>widget.update(id,{...main,windows},settings,epoch);
    assert(await update([g]));
    await click.openHub();
    await click('.hub-quota');
    const req=await current();
    assert(req?.local&&req.manual===0);
    assert(await update([]));
    assert.match(await text('.pt-qd-empty'),/等待会话上报/);
    assert.equal((await current()).manual,0);
    assert(await update([g]));
    const send=(r,t=req.ticket,e=epoch)=>widget.quotaReport(t,r,e);
    assert(await visible('.panel[data-hub=quota] .pt-qd-card'));
    assert.equal(await count('.pt-qd-card'),1);
    assert.equal(await text('.pt-qd-number strong'),'62%');
    assert.equal(await page(q('.pt-qd-meter i')+'.style.left'),'50%');
    assert.equal(await text('.pt-qd-budget'),'日均可用约 17.7 个百分点');
    assert.equal(await text('.pt-qd-reason'),'样本不足 · 仅 1 次观测');
    assert.equal(await text('.pt-qd-link'),'本周期本机 Token 用量 ›');
    assert.equal(await count('.pt-qd-foot .pt-qd-small'),0);
    assert.match(await text('.pt-qd-cli'),/联网.*CLI 默认账号可能与会话不同/);
    assert.equal(await page(q('.pt-qd-refresh')+'.getAttribute("aria-describedby")'),await page(q('.pt-qd-cli')+'.id'));
    assert.equal(await text('.pt-qd-links .pt-qd-small'),'浏览器账号可能不同');
    assert(await visible('.pt-qd-cli')&&await visible('.pt-qd-links .pt-qd-small'));
    const chosen=()=>page(q('.pt-qc-tab[aria-pressed=true]')+'.dataset.mode');
    assert.equal(await chosen(),'cycle');
    assert.doesNotMatch(await text('.pt-qd-forecast'),/预计/);
    assert.equal(await count('.pt-qc-plot circle'),1,'untimed history cannot fabricate a trend');
    assert(!await send(local,req.ticket+1));
    assert(!await send(local,req.ticket,epoch+1));
    assert(await send(local));
    assert.equal(await text('.pt-qd-number strong'),'62%');
    assert.equal(await page(q('.pt-qc-slider')+'.max'),'5');
    assert(await visible('.pt-qc-pace'));
    assert.match(await text('.pt-qc-note'),/部分观测/);
    assert.match(await text('.pt-qc-meta'),/间隔超过 6 小时处缺测/);
    assert.match(await text('.pt-qd-scope'),/本机.*可能含多账号/);
    assert.equal(await text('.pt-qd-reason'),'可比样本不足');
    const help=async(selector,pattern)=>{
      const button=q(selector),id=await page(button+'.getAttribute("aria-controls")');
      assert(id && await count('#'+id)===1 && await page(button+'.getAttribute("aria-label")'));
      assert(!await visible('#'+id));
      await page(button+'.focus()');
      await key('Enter',13);
      assert.equal(await page(button+'.getAttribute("aria-expanded")'),'true');
      assert(await visible('#'+id));
      assert.match(await text('#'+id),pattern);
      await key('Escape',27);
      assert(!await visible('#'+id));
      assert.equal(await page(button+'.getAttribute("aria-expanded")'),'false');
      assert(await page(root+'.activeElement==='+button));
      await key(' ',32);
      assert(await visible('#'+id));
      await key(' ',32);
      assert(!await visible('#'+id));
      assert.equal((await current()).manual,0,'opening help never refreshes the CLI');
    };
    await help('.pt-qd-scope .pt-info',/限制类型、套餐、周期和重置时刻.*关闭本机历史/);
    await move(await point('.pt-qc-plot',true));
    assert.match(await text('.pt-qc-read'),/剩余 88%/);
    await move({x:1,y:1});
    assert.match(await text('.pt-qc-read'),/剩余 62%/);
    await page(q('.pt-qc-slider')+'.focus()');
    await key('Home',36);
    assert.match(await text('.pt-qc-read'),/剩余 88%/);
    await key('End',35);
    assert.match(await text('.pt-qc-read'),/剩余 62%/);
    const mode=m=>click('.pt-qc-tab[data-mode='+m+']');
    await page(q('.pt-qc-tab[data-mode=cycle]')+'.focus()');
    for(const [name,code,expected] of [['ArrowLeft',37,'compare'],['ArrowRight',39,'cycle'],
      ['End',35,'compare'],['Home',36,'cycle'],['ArrowRight',39,'day']]){
      await key(name,code);
      assert.equal(await page(root+'.activeElement.dataset.mode'),expected);
      assert.equal(await chosen(),'cycle');
    }
    await key('Enter',13);
    assert.equal(await page(root+'.activeElement.dataset.mode'),'day');
    assert.equal(await page(q('.pt-qc-tab[aria-pressed=true]')+'.dataset.mode'),'day');
    ok('quota mode arrows wrap, Home and End move focus, and Enter activates with focus restored');
    assert.equal(await page(q('.pt-qc-slider')+'.max'),'3');
    assert.match(await text('.pt-qc-meta'),/仅本周期/);
    await mode('cycle');
    assert.doesNotMatch(await text('.pt-qc-meta'),/仅本周期/);
    assert.equal(await page(q('.pt-qc-slider')+'.max'),'5');
    await mode('daily');
    assert(await count('.pt-qc-interval')>=3);
    assert.match(await text('.pt-qc-note'),/仅本周期.*跨日.*缺测不按零/);
    assert.doesNotMatch(await text('.pt-qc-note'),/首末/);
    await help('.pt-qc-daily-help',/本地日期.*首末观测/);
    await key('Enter',13);
    assert(await send({...local,data:{...local.data,files:3}}));
    assert(await page(root+'.activeElement==='+q('.pt-qc-daily-help[aria-expanded=true]')));
    assert.match(await text('.pt-info-note:not([hidden])'),/首末观测/);
    await mode('compare');
    assert.equal(await count('.pt-qc-daily-help,.pt-qd-chart .pt-info[aria-expanded=true]'),0);
    assert.doesNotMatch(await text('.pt-qc-wrap'),/仅本周期/);
    assert.equal(await count('.pt-qc-interval'),3);
    assert.match(await text('.pt-qc-note'),/历史.*部分观测.*推算/);
    assert.match(await text('.pt-qc-wrap'),/起点推算/);
    await click('button.pt-qc-interval:last-of-type');
    assert.match(await text('.pt-qc-detail:not([hidden]) .pt-qc-read'),/剩余 20%/);
    assert(await send({kind:'local',data:{...local.data,series:[
      {...sample,points:[...sample.points,...points([[.01,18]])]}]}}));
    assert.equal(await text('.pt-qd-number strong'),'62%','another thread must not replace the card');
    assert.match(await text('.pt-qc-detail:not([hidden]) .pt-qc-read'),/剩余 20%/);
    assert(await send(local));
    await mode('cycle');
    const flat=Array.from({length:13},(_,i)=>[(i-12)/4,62]);
    const series=[...Array.from({length:21},(_,i)=>[-84+i*4,99-Math.floor(i*1.8)]),...flat];
    const chartData=values=>send({kind:'local',data:{files:1,limited:false,series:[{...sample,points:points(values)}]}});
    assert(await chartData(flat));
    assert.match(await text('.pt-qc-info'),/3 小时.*读数未变/);
    assert.doesNotMatch(await text('.pt-qc-info'),/零消耗/);
    assert(await chartData(series));
    assert.match(await text('.pt-qc-info'),/减少 37 个百分点/);
    assert((await page(q('.pt-qc-plot polyline')+'.points.length'))<series.length);
    assert.equal(await page(q('.pt-qc-slider')+'.max'),String(series.length));
    await snap('quota-weekly');
    assert(await send(local));
    ok('weekly cycle keeps early drops, flat readings, missing periods, keyboard, daily and irregular cycle comparison');

    const cardOffset=()=>page(q('.pt-qd-card')+'.getBoundingClientRect().top-'+q('.pt-qd-bell')+'.getBoundingClientRect().bottom');
    const offset=await cardOffset();
    const simulateReminder=async()=>{
      await page(q('.pt-qd-preferences [data-field=lowAlert]')+'.click()');
      assert.equal((await widget.pulse()).settings.lowAlert,false,'only a trusted click may change reminders');
    };
    await simulateReminder();
    await click('.pt-qd-bell');
    assert(await visible('.pt-qd-preferences'));
    assert.match(await text('.pt-qd-preferences'),/当前会话.*同周期查询.*本窗口每类每周期一次/);
    await simulateReminder();
    assert.equal(await cardOffset(),offset,'opening the reminder popover must not move the cards');
    await key('Escape',27);
    assert(!await visible('.pt-qd-preferences'));
    assert(await visible('.pt-qd-card'),'Escape must dismiss only the popover');
    await click('.pt-qd-bell');
    await click('.pt-qd-source strong');
    assert(!await visible('.pt-qd-preferences'));
    await click('.pt-qd-bell');
    for(const name of ['lowAlert','resetAlert','paceAlert']) {
      await click('.pt-qd-preferences [data-field='+name+']');
      assert.equal((await widget.pulse()).settings[name],true);
    }
    await click('.pt-qd-bell');
    assert(!await visible('.pt-qd-preferences'));
    await page(q('.pt-qd-refresh')+'.click()');
    assert.equal((await current()).manual,0,'synthetic clicks must not request account data');
    await mode('day');
    assert(await update([g]));
    assert.equal(await chosen(),'day','a new report keeps the selected range');
    await click('.pt-qd-refresh');
    const first=await current();
    assert(first.manual>0&&await page(q('.pt-qd-refresh')+'.disabled'));
    assert.notEqual(await page('getComputedStyle('+q('.pt-qd-refresh svg')+').animationName'),'none');
    const online=(manual,groups=[account])=>({kind:'online',manual,groups});
    assert(!await send(online(first.manual+1)));
    assert(await send({kind:'online',manual:first.manual,error:'QUOTA_TIMEOUT'}));
    assert.match(await text('.pt-qd-problem'),/超时/);
    assert.equal(await chosen(),'day','a manual refresh keeps the selected range');
    assert.equal(await text('.pt-qd-number strong'),'62%');
    await click('.pt-qd-refresh');
    const cli=await current();
    assert(cli.manual>first.manual);
    assert(await send({kind:'online',manual:cli.manual,error:'QUOTA_CLI'}));
    assert.equal(await text('.pt-qd-problem[role=status]'),'无法核实官方 CLI 或默认配置目录，已保留之前的数据。');
    assert.equal(await chosen(),'day','a CLI verification error keeps the selected range');
    assert.equal(await text('.pt-qd-number strong'),'62%');
    await click('.pt-qd-refresh');
    const second=await current();
    assert(second.manual>first.manual);
    assert(!await send(online(first.manual)));
    assert(await send(online(second.manual)));
    assert.equal(await text('.pt-qd-number strong'),'96%');
    assert.equal(await count('#pt-quota,.quota-glyph'),0,'account data stays in the quota panel');
    assert.equal(await count('.pt-qd-source-tab'),2);
    assert.equal(await text('.pt-qd-conflict .pt-qd-small'),'CLI 与会话周期或套餐不同，分开展示');
    assert(!await visible('.pt-qc-wrap'));
    assert(!await visible('.pt-qd-link'));
    assert(!await send(local));
    assert.equal((await current()).local,false);
    await click('.pt-qd-source-tab:first-child');
    assert.equal(await chosen(),'cycle');
    assert.equal(await text('.pt-qd-number strong'),'62%');
    assert.equal(await page(q('.pt-qc-slider')+'.max'),'5');
    ok('rail quota reminder controls, simulated refresh failure and retry, default-account results separate from local reports');

    await click('.pt-qd-refresh');
    const pending=await current();
    await click('.pt-qd-link');
    const jumped=await widget.pulse();
    assert.equal(jumped.quotaRequest,null);
    assert.equal(jumped.overview?.period,'cycle');
    assert.equal(jumped.overview.scope,'device');
    assert(!await send(online(pending.manual)));
    assert(!await send(local));
    await click('.hub-quota');
    const next=await current();
    assert(next.ticket!==req.ticket&&next.manual===0);
    assert(!await send(local));
    assert(await send(local,next.ticket));
    assert.equal(await text('.pt-qd-number strong'),'62%');
    assert.equal(await chosen(),'cycle');
    const fast={...w,usedPct:78,remainingPct:22,history:[71,74,78],observed:[iso(-6),iso(-3),iso(0)]};
    assert(await update([{...g,windows:[fast]}]));
    assert.doesNotMatch(await text('.pt-qd-forecast'),/预计/,'source conflict forbids a forecast');
    assert.doesNotMatch(await text('.quota-notice'),/预计提前/);
    const fresh={...g,at:iso(.001),windows:[fast]};
    assert(await update([{...fresh,blocked:true}]));
    assert.doesNotMatch(await text('.pt-qd-forecast'),/预计/,'blocked quota forbids a forecast');
    assert(await update([fresh]));
    assert.match(await text('.pt-qd-forecast strong[data-fast]'),/^预计仅够用 \d+ 小时/);
    assert.equal(await text('.pt-qd-budget'),'建议日均 ≤ 6.3 个百分点');
    assert.equal(await text('.pt-qd-advice'),'约为当前速率的 22%');
    assert.equal(await text('.pt-qd-recent'),'近 6 小时减少 7 个百分点');
    assert.equal(await count('.pt-qd-forecast > .pt-qd-legend'),2);
    assert.match(await text('.quota-notice'),/预计提前/);
    for(const [history,expected] of [[[87,81,78],'近 6 小时回升 9 个百分点'],[[71,83,78],'近 6 小时读数有波动']]){
      assert(await update([{...fresh,windows:[{...fast,history}]}]));
      assert.equal(await text('.pt-qd-recent'),expected);
      assert.equal(await count('.pt-qd-forecast strong,.pt-qd-advice'),0);
    }
    assert(await update([{...g,at:iso(-1)}]));
    assert.equal(await text('.pt-qd-badge'),'快照较早');
    assert(await visible('.pt-qd-stale')&&!await visible('.pt-qd-forecast'));
    assert.equal((await current()).manual,0);
    await mode('day');
    const expired={...w,resetsAt:iso(-1),history:undefined};
    assert(await update([{...g,at:iso(-2),windows:[expired]}]));
    assert.equal(await chosen(),'cycle','a new reset always starts with the whole cycle');
    assert.match(await text('.pt-qd-wait'),/等待新上报/);
    assert(!await visible('.pt-qd-meter'));
    assert(!await visible('.pt-qd-link'));
    ok('rail quota cycle overview, tab change and re-entry reject stale reports, early exhaustion alert and expired snapshot');

    // Advance only the isolated renderer clock. Renew its lease in the same task,
    // so the two-second watchdog can never mistake a clock step for a disconnect.
    const advance=async(ms,check)=>{
      const clock='globalThis.__quotaClock',pulse='globalThis.__codexPowertoolsStage1.pulse().alive';
      try {
        assert(await widget.evaluate(`(${clock}=Date.now,Date.now=()=>${clock}()+${ms},${pulse})`));
        await check();
      } finally {
        await widget.evaluate(`(Date.now=${clock},delete ${clock},${pulse})`);
      }
    };
    const query=async group=>{
      await click('.pt-qd-refresh');
      const {manual,ticket}=await current();
      assert(manual>0&&await send(online(manual,[group]),ticket));
    };
    const live={...g,at:iso(.025),windows:[{...w,history:undefined,usedPct:46,remainingPct:54,
      resetsAt:new Date(Date.parse(w.resetsAt)+60000).toISOString()}]};
    assert(await update([g]));
    await query({...live,windows:[{...live.windows[0],resetsAt:new Date(Date.parse(w.resetsAt)+60001).toISOString()}]});
    assert.equal(await count('.pt-qd-source-tab'),2,'a reset outside the tolerance must stay separate');
    await click('.pt-qd-source-tab:first-child');
    assert.deepEqual(await balances(),[62]);
    assert(await send(local,next.ticket));
    await query(live);
    assert.equal(await count('.pt-qd-source-tab'),0);
    assert.match(await text('.pt-qd-source'),/实时查询/);
    assert.equal(await text('.pt-qd-number strong'),'54%');
    assert(await visible('.pt-qd-link')&&(await current()).local);
    assert.equal(await page(q('.pt-qc-slider')+'.max'),'6','keep all five local points and append only the live balance');
    assert.match(await text('.pt-qc-read'),/剩余 54%/);
    assert.equal(await page(q('.pt-qd-meter div')+'.style.width'),'54%');
    assert.equal(await count('#pt-quota,.quota-glyph'),0);
    await click('.hub-dismiss');
    await click.openHub();
    await click('.hub-quota');
    assert.equal(await text('.pt-qd-number strong'),'54%');
    assert(await visible('.pt-qd-link'));
    assert(await update([{...g,at:iso(.03)}]));
    assert.equal(await text('.pt-qd-number strong'),'62%');
    assert.deepEqual(await balances(),[62]);
    assert(await update([g]));
    assert.equal(await text('.pt-qd-number strong'),'62%','an older local snapshot cannot resurrect a superseded check');
    await query(live);
    assert.equal(await text('.pt-qd-number strong'),'54%');
    await advance(600001,async()=>{
      assert(await update([g]));
      assert.equal(await text('.pt-qd-number strong'),'62%');
      assert.deepEqual(await balances(),[62]);
    });
    ok('quota refresh at 60s drift preserves history, link and balance across reopen until newer local data or TTL');

    const short={name:'primary',minutes:300,resetsAt:iso(2),usedPct:78,remainingPct:22,
      history:[60,78],observed:[iso(-1),iso(0)]};
    const pair={...g,windows:[short,{...w,history:undefined}]};
    const gap={...short,observed:[iso(-1.1),iso(0)]};
    assert(await update([{...g,windows:[gap]}]));
    assert.match(await text('.pt-qc-meta'),/间隔超过 1 小时处缺测/);
    assert.equal(await count('.pt-qc-plot polyline'),0);
    assert(await update([pair]));
    assert(await send({kind:'local',data:{series:[]}},(await current()).ticket));
    assert.equal(await count('.pt-qd-card'),2);
    assert.equal(await count('.pt-qd-choose'),0);
    const geometry=()=>page(`(()=>{
      const root=${root},grid=root.querySelector('.pt-qd-grid'),origin=grid.getBoundingClientRect();
      const position=el=>{
        const {left,top,width,height}=el.getBoundingClientRect();
        return [left-origin.left,top-origin.top,width,height];
      };
      return [...grid.children].map(card=>({
        border:getComputedStyle(card).borderWidth,card:position(card),
        number:position(card.querySelector('.pt-qd-number')),meter:position(card.querySelector('.pt-qd-meter')),
        overflow:card.scrollWidth-card.clientWidth
      }));
    })()`);
    const well=app+'.querySelector(".well")';
    const zoomBefore=await page(well+'.style.zoom');
    const railBefore=await page(app+'.style.getPropertyValue("--rail")');
    try {
      await page(app+'.style.setProperty("--rail","0px")');
      for(const [width,scale=1,zoom=1] of [[1180],[443,2,1.1],[400,1.5,1.25],[375],[355],[340],[320]]) {
        await page(well+'.style.zoom='+zoom);
        await resize(width,900,scale);
        assert(await visible('.pt-qd-grid[data-pair]'),width+'px: missing quota pair');
        assert(Math.abs(await page(q('.panel')+'.currentCSSZoom')-zoom)<.001,width+'px: panel zoom');
        assert(await page(q('.panel')+'.scrollWidth<='+q('.panel')+'.clientWidth+1'),width+'px: panel overflow');
        const normal=await geometry();
        await click('.pt-qd-card:first-child');
        const pressed=await geometry();
        assert.deepEqual(pressed,normal,width+'px: selection must not move either card or its contents');
        assert(pressed.every(c=>c.overflow<=1 && c.meter[2]>0));
        assert.equal(await page(q('.pt-qd-card[aria-pressed=true]')+'.getAttribute("aria-controls")'),'pt-qd-trend');
        assert.match(await page('getComputedStyle('+q('.pt-qd-card[aria-pressed=true]')+').boxShadow'),/inset/);
        assert.equal(await count('.pt-qd-selected'),0);
        assert.equal(await count('.pt-qd-card[aria-pressed=true]'),1);
        assert.equal(await count('.pt-qd-card[aria-pressed=false]'),1);
        assert(await page(q('.pt-qd-card:first-child strong')+'.getBoundingClientRect().top>='+
          q('.pt-qd-top')+'.getBoundingClientRect().bottom'),width+'px: selected title clears the tools');
        assert.match(await text('#pt-qd-trend .pt-qc-head'),/5 小时额度 · 剩余变化/);
        await click('.pt-qd-card:last-child');
        assert.deepEqual(await geometry(),normal);
      }
    } finally {
      await page(app+'.style.setProperty("--rail",'+JSON.stringify(railBefore)+')');
      await page(well+'.style.zoom='+JSON.stringify(zoomBefore));
      await resize(1180,900);
    }
    await click('.pt-qd-card:first-child');
    assert.match(await text('.pt-qd-card[aria-pressed=true]'),/5 小时/);
    assert.match(await text('.pt-qc-head'),/5 小时额度 · 剩余变化/);
    assert.deepEqual(await page(`[...${root}.querySelectorAll('.pt-qc-tab')].map(b=>b.dataset.mode)`),['cycle','hour']);
    assert.equal(await chosen(),'cycle');
    assert(await page(`getComputedStyle(${q('.pt-qd-meter div')}).backgroundColor===
      getComputedStyle(${q('.pt-qc-plot polyline')}).stroke`),'card and chart must use the same warning color');
    await page(q('.pt-qc-slider')+'.focus()');
    await key('Home',36);
    await page(q('.pt-qc-slider')+'.dataset.testIdentity="kept"');
    const before=await text('.pt-qd-countdown');
    await advance(65000,async()=>{
      assert(await update([pair]));
      assert(await send({kind:'local',data:{series:[]}},(await current()).ticket));
      assert.notEqual(await text('.pt-qd-countdown'),before);
      assert.equal(await page(root+'.activeElement?.dataset.testIdentity'),'kept','a minute tick must preserve the actual focused node');
      assert.match(await text('.pt-qc-read'),/剩余 40%/);
    });
    await mode('hour');
    assert.equal(await chosen(),'hour');
    assert.match(await text('.pt-qc-meta'),/仅本周期/);
    await page(q('.pt-qd-card:last-child')+'.focus()');
    await key('Enter',13);
    assert.match(await text('.pt-qd-card[aria-pressed=true]'),/周额度/);
    assert.equal(await count('.pt-qd-card[aria-pressed=true][aria-controls=pt-qd-trend]'),1);
    assert.equal(await count('.pt-qd-selected'),0);
    assert.doesNotMatch(await text('.pt-qd-grid'),/趋势查看中/);
    assert.match(await text('.pt-qc-head'),/周额度.*剩余变化/);
    assert.equal(await chosen(),'cycle');
    for(const tab of ['day','cycle']) {
      await mode(tab);
      assert(await visible('.pt-qc-pace'));
      assert.equal(await count('.pt-qc-plot circle'),1);
      assert.equal(await count('.pt-qc-plot line[stroke-dasharray]'),1);
      assert.match(await text('.pt-qc-read'),/剩余 62%/);
    }
    const many=Array.from({length:5},(_,i)=>({...short,minutes:300+i*60}));
    assert(await update([{...g,windows:many}]));
    assert.equal(await count('.pt-qd-choose option'),5);
    await page(q('.pt-qd-choose')+'.focus()');
    await key('End',35);
    assert.match(await text('.pt-qc-head'),/9 小时额度/);
    ok('quota cards select by click and keyboard, short tabs, stable countdown, weekly single point and large-set fallback');

    assert(await update([pair]));
    const lowWeek={...live.windows[0],remainingPct:5,usedPct:95};
    await query({...live,windows:[{...short,resetsAt:iso(3),remainingPct:2,usedPct:98},lowWeek]});
    assert.deepEqual(await balances(),[22,5]);
    assert.match(await text('.pt-qd-card:first-child .pt-qd-label'),/当前会话/);
    assert.match(await text('.pt-qd-card:last-child .pt-qd-label'),/实时查询/);
    assert.match(await text('.quota-notice'),/剩余 5%/);
    assert.doesNotMatch(await text('.quota-notice'),/剩余 2%/);
    const soon={...short,resetsAt:new Date(Date.now()+30000).toISOString()};
    const ending={...g,windows:[soon]};
    assert(await update([ending]));
    await query({...live,windows:[{...soon,resetsAt:new Date(Date.parse(soon.resetsAt)+60000).toISOString()}]});
    await advance(45000,async()=>{
      assert(await update([ending]));
      assert(await visible('.pt-qd-wait')&&await visible('.pt-qc-wrap'));
      assert(!await visible('.pt-qd-source-tab'),'a reset cannot silently change the source');
    });
    ok('only aligned windows update the cards and alerts, and expiry retains the session view');

    assert(await update([]));
    assert.match(await text('.pt-qd-source'),/CLI 默认账号/,'the preceding live result can still be shown without a session report');
    await query(live);
    assert.equal(await text('.pt-qd-number strong'),'54%');
    assert.equal(await count('.pt-qd-source-tab'),0);
    assert(!await visible('.pt-qd-link'));
    assert(!await visible('.pt-qc-wrap'));
    assert.match(await text('.limits'),/等待会话上报/);
    ok('a live result without a local cycle shows a single source and no inferred local history');

    assert(await update([g]));
    await query(live);
    assert.deepEqual(await balances(),[54]);
    await click('.hub-dismiss');
    const switchTo=key=>page(app+'.querySelector(".well").dataset.aboveComposerConversationId='+JSON.stringify(key));
    try {
      await switchTo(ids[1]);
      const other=await widget.pulse();
      assert.equal(other.id,ids[1]);
      assert.notEqual(other.epoch,epoch);
      assert(await widget.update(other.id,{...main,windows:[g]},settings,other.epoch));
      await click.openHub();
      await click('.hub-quota');
      assert.deepEqual(await balances(),[62],'a matching cycle in another session cannot inherit a cached live result');
      const daily=await current();
      assert(await send({...local,data:{...local.data,series:[{...sample,points:points(series)}]}},daily.ticket,other.epoch));
      await mode('daily');
      await click('button.pt-qc-interval');
      const start=Number(await page(q('button.pt-qc-interval')+'.dataset.period'));
      const date=new Date(start);
      const day=[date.getFullYear(),date.getMonth()+1,date.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
      await page(q('.pt-qc-day')+'.click()');
      assert.equal((await widget.pulse()).overview,null);
      await click('.pt-qc-day');
      const query=(await widget.pulse()).overview;
      assert.deepEqual([query.period,query.from,query.to,query.scope],['custom',day,day,'device']);
      ok('only a trusted daily quota link opens the matching local day in Overview');
    } finally {
      await switchTo(id);
    }
    ok('a composer epoch change clears the account cache even for identical quota windows');
    await widget.remove();
    widget.config={...saved,settings,privacy:{...saved.privacy,history:false,retention:'memory'}};
    assert(await widget.mount());
    const restricted=await widget.pulse();
    assert(await widget.update(id,{...main,windows:[g]},settings,restricted.epoch));
    await click.openHub();
    await click('.hub-quota');
    assert.equal((await current()).local,false);
    assert.equal((await current()).manual,0);
    assert.match(await text('.pt-qd-scope'),/^当前会话记录/);
    assert.doesNotMatch(await text('.pt-qd-scope'),/多账号/);
    assert.equal(await text('.pt-qd-link'),'本周期当前会话 Token 用量 ›');
    await click('.pt-qd-link');
    const sessionOnly=(await widget.pulse()).overview;
    assert.deepEqual([sessionOnly.period,sessionOnly.scope],['cycle','thread']);
    ok('with history off the cycle link names and opens only this session without a device scan');
  } finally {
    widget.config=saved;
    await widget.remove();
    if(!hadRail) await page(app+'.querySelector("#pt-test-rail")?.remove()');
    await resize(...original);
  }
}
