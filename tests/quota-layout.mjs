import assert from 'node:assert/strict';

// Synthetic fixture only. No runner, real session directory, account or CLI.
export async function checkQuotaLayout({widget,conn,page,click,ok,resize,root,q,ids,app,main}) {
  const saved=widget.config,id=ids[0];
  const settings={...saved.settings,enabled:true,quota:true,quotaIcon:true,quotaHistory:true,
    localStats:true,sidebar:true,paceAlert:false,lowAlert:false,resetAlert:false};
  const original=await page('[innerWidth,innerHeight,devicePixelRatio]');
  const hadRail=await page('!!document.getElementById("pt-test-rail")');
  const text=sel=>page(q(sel)+'.textContent');
  const visible=sel=>page('!!'+q(sel)+'?.checkVisibility()');
  const count=sel=>page(root+'.querySelectorAll('+JSON.stringify(sel)+').length');
  const key=async(key,windowsVirtualKeyCode)=>{
    for(const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode,
      ...(type==='keyDown' && key==='Enter'?{text:'\r'}:{})});
  };
  const seen=Date.now()-120000,hour=3600000,iso=h=>new Date(seen+h*hour).toISOString();
  const w={name:'secondary',minutes:10080,resetsAt:iso(84),usedPct:38,remainingPct:62,history:[20,29,38]};
  const g={id:'codex',plan:'plus',at:iso(0),windows:[w]};
  const points=rows=>rows.map(([h,remainingPct])=>({at:iso(h),remainingPct}));
  const sample={id:g.id,plan:g.plan,name:w.name,minutes:w.minutes,resetsAt:w.resetsAt,
    points:points([[-60,88],[-27,82],[-18,80],[-3,71],[0,62]]),
    previous:[{resetsAt:iso(-84),points:points([[-224,91],[-142,55],[-100,20]])}]};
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
    const send=(r,t=req.ticket,e=epoch)=>widget.quotaReport(t,r,e);
    assert(await visible('.panel[data-hub=quota] .pt-qd-card'));
    assert.equal(await count('.pt-qd-card'),1);
    assert.equal(await text('.pt-qd-number strong'),'62%');
    assert.equal(await page(q('.pt-qd-meter i')+'.style.left'),'50%');
    assert.match(await text('.pt-qd-card'),/17\.7 个百分点/);
    assert.match(await text('.pt-qd-forecast'),/预计可用到重置/);
    assert.match(await text('.pt-qc-meta'),/按上报顺序/);
    assert(!await send(local,req.ticket+1));
    assert(!await send(local,req.ticket,epoch+1));
    assert(await send(local));
    assert.equal(await text('.pt-qd-number strong'),'62%');
    assert.equal(await page(q('.pt-qc-slider')+'.max'),'5');
    assert(await visible('.pt-qc-pace'));
    assert.match(await text('.pt-qc-note'),/部分观测/);
    await page(q('.pt-qc-slider')+'.focus()');
    await key('Home',36);
    assert.match(await text('.pt-qc-read'),/剩余 88%/);
    await key('End',35);
    assert.match(await text('.pt-qc-read'),/剩余 62%/);
    const mode=m=>click('.pt-qc-tab[data-mode='+m+']');
    await page(q('.pt-qc-tab[data-mode=recent]')+'.focus()');
    for(const [name,code,expected] of [['ArrowLeft',37,'compare'],['ArrowRight',39,'recent'],
      ['End',35,'compare'],['Home',36,'recent'],['ArrowRight',39,'day']]){
      await key(name,code);
      assert.equal(await page(root+'.activeElement.dataset.mode'),expected);
      assert.equal(await page(q('.pt-qc-tab[aria-pressed=true]')+'.dataset.mode'),'recent');
    }
    await key('Enter',13);
    assert.equal(await page(root+'.activeElement.dataset.mode'),'day');
    assert.equal(await page(q('.pt-qc-tab[aria-pressed=true]')+'.dataset.mode'),'day');
    ok('quota mode arrows wrap, Home and End move focus, and Enter activates with focus restored');
    assert.equal(await page(q('.pt-qc-slider')+'.max'),'3');
    await mode('cycle');
    assert.equal(await page(q('.pt-qc-slider')+'.max'),'5');
    await mode('daily');
    assert(await count('.pt-qc-interval')>=3);
    await mode('compare');
    assert.equal(await count('.pt-qc-interval'),2);
    await click('button.pt-qc-interval:last-of-type');
    assert.match(await text('.pt-qc-detail:not([hidden]) .pt-qc-read'),/剩余 20%/);
    assert(await send({kind:'local',data:{...local.data,series:[
      {...sample,points:[...sample.points,...points([[.01,18]])]}]}}));
    assert.equal(await text('.pt-qd-number strong'),'62%','another thread must not replace the card');
    assert.match(await text('.pt-qc-detail:not([hidden]) .pt-qc-read'),/剩余 20%/);
    assert(await send(local));
    await mode('recent');
    ok('rail quota weekly pace, legacy series, bounded local observations, keyboard, daily and cycle comparison');

    await click('.pt-qd-bell');
    for(const name of ['lowAlert','resetAlert','paceAlert']) {
      await click('.pt-qd-preferences [data-field='+name+']');
      assert.equal((await widget.pulse()).settings[name],true);
    }
    await click('.pt-qd-bell');
    assert(!await visible('.pt-qd-preferences'));
    await click('.pt-qd-refresh');
    const first=await current();
    assert(first.manual>0&&await page(q('.pt-qd-refresh')+'.disabled'));
    const online=(manual,groups=[account])=>({kind:'online',manual,groups});
    assert(!await send(online(first.manual+1)));
    assert(await send({kind:'online',manual:first.manual,error:'QUOTA_TIMEOUT'}));
    assert.match(await text('.pt-qd-problem'),/超时/);
    assert.equal(await text('.pt-qd-number strong'),'62%');
    await click('.pt-qd-refresh');
    const second=await current();
    assert(second.manual>first.manual);
    assert(!await send(online(first.manual)));
    assert(await send(online(second.manual)));
    assert.equal(await text('.pt-qd-number strong'),'96%');
    assert(!await visible('.pt-qc-wrap'));
    assert(!await visible('.pt-qd-link'));
    assert(!await send(local));
    assert.equal((await current()).local,false);
    await click('.pt-qd-source-tab:first-child');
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
    const fast={...w,usedPct:78,remainingPct:22};
    assert(await update([{...g,windows:[fast]}]));
    assert.match(await text('.pt-qd-forecast'),/预计仅够用/);
    assert.match(await text('.quota-notice'),/预计提前/);
    const expired={...w,resetsAt:iso(-1),history:undefined};
    assert(await update([{...g,at:iso(-2),windows:[expired]}]));
    assert.match(await text('.pt-qd-wait'),/等待新上报/);
    assert(!await visible('.pt-qd-meter'));
    assert(!await visible('.pt-qd-link'));
    ok('rail quota cycle overview, tab change and re-entry reject stale reports, early exhaustion alert and expired snapshot');
  } finally {
    widget.config=saved;
    await widget.remove();
    if(!hadRail) await page(app+'.querySelector("#pt-test-rail")?.remove()');
    await resize(...original);
  }
}
