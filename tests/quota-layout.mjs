import {variantMount} from './browser-driver.mjs';
import assert from 'node:assert/strict';
import {currentOverview} from '../src/overview.mjs';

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
  const localDate=t=>{
    const d=new Date(t);
    return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
  };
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
    let req=(await click.feature(widget,'quota-chart')).quotaRequest;
    assert(req?.local&&req.manual===0);
    assert(await update([]));
    assert.match(await text('.pt-qd-empty'),/等待会话上报/);
    assert.equal((await current()).manual,0);
    assert(await update([g]));
    const send=(r,t=req.ticket,e=epoch)=>widget.quotaReport(t,r,e);
    assert(await visible('.panel[data-hub=quota] .pt-qd-card'));
    assert.equal(await count('.pt-qd-card'),1);
    assert.doesNotMatch(await page('getComputedStyle('+q('.pt-qd-card')+').boxShadow'),/inset/);
    assert.equal(await text('.pt-qd-number strong'),'62%');
    assert.equal(await page(q('.pt-qd-meter i')+'.style.left'),'50%');
    assert.equal(await text('.pt-qd-budget'),'日均可用约 17.7 个百分点');
    assert.equal(await text('.pt-qd-reason'),'样本不足 · 仅 1 次观测');
    assert.equal(await text('.pt-qd-link'),'查看周额度周期用量 · 本机 ›');
    const time=at=>new Date(at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
    const weeklyRange='周额度周期 '+time(iso(-84))+' – '+time(w.resetsAt);
    assert.equal(await text('.pt-qd-label strong'),'周额度');
    assert.match(await page(q('.pt-qd-label strong')+'.title'),/7 天/);
    assert.equal(await text('.pt-qd-number'),'剩余 62%');
    assert.doesNotMatch(await page(q('.pt-qd-card')+'.innerText'),/已用|7 天/);
    assert.equal(await page(q('.pt-qd-meter')+'.title'),'已用 38%');
    assert.equal(await page(q('.pt-qd-meter')+'.getAttribute("aria-description")'),'已用 38%');
    assert.match(await text('.pt-qd-meta'),/后重置 · /);
    assert.equal(await count('.pt-qd-meta > *'),1);
    assert((await text('.pt-qd-countdown')).endsWith(time(w.resetsAt)));
    ok('weekly card keeps a single balance, accessible usage and one localized reset line');
    assert.equal(await text('.pt-qd-cycle'),weeklyRange);
    assert.equal(await page(q('.pt-qd-link')+'.getAttribute("aria-describedby")'),await page(q('.pt-qd-cycle')+'.id'));
    assert.equal(await count('.pt-qd-foot .pt-qd-small'),0);
    assert.match(await text('.pt-qd-cli'),/联网.*CLI 默认账号可能与会话不同/);
    assert.equal(await page(q('.pt-qd-refresh')+'.getAttribute("aria-describedby")'),await page(q('.pt-qd-cli')+'.id'));
    assert.equal(await text('.pt-qd-links .pt-qd-small'),'浏览器账号可能不同');
    assert(await visible('.pt-qd-cli')&&await visible('.pt-qd-links .pt-qd-small'));
    assert.equal(await count('.pt-qd-local'),0);
    assert(await visible('.hub-home'));
    assert.equal(await page(q('.pt-qd-analytics')+'.getAttribute("aria-describedby")'),await page(q('.pt-qd-links .pt-qd-small')+'.id'));
    await page(q('.pt-qd-analytics')+'.click()');
    assert.equal((await current()).analytics,0);
    await page(q('.pt-qd-analytics')+'.focus()');
    await key('Enter',13);
    const {analytics}=await current();
    assert(analytics>0 && !await widget.claimAnalytics(initial.generation,epoch+1,req.ticket,analytics));
    assert(await widget.claimAnalytics(initial.generation,epoch,req.ticket,analytics));
    assert(!await widget.claimAnalytics(initial.generation,epoch,req.ticket,analytics));
    assert.equal((await current()).manual,0);
    ok('one Overview entry, separate cycle action and keyboard-only one-use official analytics claim');
    const chosen=()=>page(q('.pt-qc-tab[aria-pressed=true]')+'.dataset.mode');
    assert.equal(await chosen(),'cycle');
    assert.doesNotMatch(await text('.pt-qd-forecast'),/预计/);
    assert.equal(await count('.pt-qc-plot circle'),1,'untimed history cannot fabricate a trend');
    const only='.pt-qc-single>summary';
    assert(await visible(only)&&!await visible('.pt-qc-plot'));
    assert.match(await text(only),/1 次观测.*匀速参考 50%.*剩余 62%.*图表/);
    await page(q(only)+'.focus()');
    await key('Enter',13);
    assert(await visible('.pt-qc-plot') && await count('.pt-qc-slider')===0);
    assert(await update([{...g,at:iso(.001)}]));
    assert(await visible('.pt-qc-plot') && await page(root+'.activeElement==='+q(only)));
    await key(' ',32);
    assert(!await visible('.pt-qc-plot') && await page(root+'.activeElement==='+q(only)));
    assert(await update([{...g,windows:[{...w,usedPct:99.996,remainingPct:.004}]}]));
    assert.equal(await text('.pt-qd-number strong'),'<0.01%');
    assert.match(await text('.pt-qc-read'),/剩余 <0\.01%/);
    assert(await update([{...g,windows:[{...w,usedPct:99.7,remainingPct:.3,observed:[iso(-6),iso(0)],history:[95,99.7]}]}]));
    assert.equal(await text('.pt-qd-allowance'),'同期预算约 0.021 个百分点');
    assert(await update([g]));
    ok('one real sample starts compact, supports keyboard disclosure and agrees with the card on tiny positive balances');
    await click('.pt-qc-tab[data-mode=compare]');
    assert.match(await text('.pt-qc-empty'),/正在读取本机额度记录/);
    assert(await send({kind:'local',data:{series:[{...sample,previous:[]}]}}));
    assert.match(await text('.pt-qc-empty'),/暂无可对比的历史周期/);
    const prior=(rows,a=-84,b=-252)=>send({kind:'local',data:{series:[{...sample,previous:[
      {resetsAt:iso(a),points:points(rows)},
      ...(b==null?[]:[{resetsAt:iso(b),points:points([[-260,12]])}])
    ]}]}});
    assert(await prior([[-168.25,56],[-168.1,48],[-167.5,36]]));
    assert.match(await text('.pt-qc-same'),/本周期.*剩余 62%.*上周同期.*剩余 48%.*\+14 个百分点/);
    assert(await prior([[-167.5,70]]));
    assert.equal(await text('.pt-qc-same strong'),'较上周同期 -8 个百分点');
    for(const args of [[[[-167.499,70]]],[[[-168,70]],-84,null],[[[-168,70]],-85,-253],[[[-168,70]],-84,-250]]){
      assert(await prior(...args));
      assert.equal(await text('.pt-qc-same'),'上周同期暂无可比读数');
      assert.equal(await count('.pt-qc-same strong'),0);
      assert(await count('.pt-qc-interval')>=2);
    }
    assert.equal((await current()).manual,0);
    ok('only confirmed adjacent weekly cycles compare at the closest actual reading within 30 minutes and keep original intervals');
    assert(await send({kind:'local',error:'QUOTA_HISTORY'}));
    assert.match(await text('.pt-qd-problem'),/历史读取失败/);
    await click('.pt-qc-tab[data-mode=cycle]');
    assert(!await send(local,req.ticket+1));
    assert(!await send(local,req.ticket,epoch+1));
    assert(await send(local));
    assert.equal(await text('.pt-qd-number strong'),'62%');
    assert.equal(await page(q('.pt-qc-slider')+'.max'),'5');
    assert(await visible('.pt-qc-pace'));
    assert.match(await text('.pt-qc-note'),/记录不完整/);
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
    await move(await point('.pt-qc-plot'));
    assert.equal(await text('.pt-qc-tip'),'62%');
    await move({x:1,y:1});
    assert.match(await text('.pt-qc-read'),/剩余 88%/,'a transient pointer preview must restore the keyboard selection');
    assert.equal(await text('.pt-qc-tip'),'88%');
    await key('End',35);
    assert.match(await text('.pt-qc-read'),/剩余 62%/);
    const leftSample=await point('.pt-qc-plot',true);
    for(const type of ['mousePressed','mouseReleased'])await conn.send('Input.dispatchMouseEvent',
      {type,...leftSample,button:'left',clickCount:1});
    await move({x:1,y:1});
    assert(await page(root+'.activeElement==='+q('.pt-qc-slider')));
    assert.equal(await text('.pt-qc-tip'),'88%','a clicked observation survives pointer exit');
    await page(q('.pt-qc-slider')+'.blur()');
    assert.equal(await text('.pt-qc-tip'),'62%','leaving the chart returns to the latest reading');
    const mode=m=>click('.pt-qc-tab[data-mode='+m+']');
    await page(q('.pt-qc-tab[data-mode=cycle]')+'.focus()');
    for(const [name,code,expected] of [['ArrowLeft',37,'compare'],['ArrowRight',39,'cycle'],
      ['End',35,'compare'],['Home',36,'cycle'],['ArrowRight',39,'day']]){
      await key(name,code);
      assert.equal(await page(root+'.activeElement.dataset.mode'),expected);
      assert.equal(await chosen(),'cycle');
    }
    await page('window.dgQuotaCard='+q('.pt-qd-card'));
    await key('Enter',13);
    await widget.pulse();
    assert(await page('window.dgQuotaCard==='+q('.pt-qd-card')),'mode switch keeps the quota cards mounted');
    await page('delete window.dgQuotaCard');
    assert.equal(await page(root+'.activeElement.dataset.mode'),'day');
    assert.equal(await page(q('.pt-qc-tab[aria-pressed=true]')+'.dataset.mode'),'day');
    ok('quota mode arrows wrap, Home and End move focus, and Enter activates with focus restored');
    assert.equal(await page(q('.pt-qc-slider')+'.max'),'3');
    assert.match(await text('.pt-qc-meta'),/仅本周期/);
    await click('.pt-qd-card[aria-pressed=true]');
    assert.equal(await chosen(),'day','reselecting the default window keeps its range');
    await mode('cycle');
    assert.doesNotMatch(await text('.pt-qc-meta'),/仅本周期/);
    assert.equal(await page(q('.pt-qc-slider')+'.max'),'5');
    await mode('daily');
    assert(await count('.pt-qc-interval')>=3);
    assert.match(await text('.pt-qc-note'),/仅本周期/);
    assert.doesNotMatch(await text('.pt-qc-note'),/跨日|缺测不按零/);
    assert.doesNotMatch(await text('.pt-qc-note'),/首末/);
    await help('.pt-qc-daily-help',/本地日期.*首末观测.*跨日.*缺测不按零/);
    await key('Enter',13);
    assert(await send({...local,data:{...local.data,files:3}}));
    assert(await page(root+'.activeElement==='+q('.pt-qc-daily-help[aria-expanded=true]')));
    assert.match(await text('.pt-info-note:not([hidden])'),/首末观测/);
    await mode('compare');
    assert.equal(await count('.pt-qc-daily-help,.pt-qd-chart .pt-info[aria-expanded=true]'),0);
    assert.equal(await count('.pt-qc-day'),0,'whole cycles must not imply a single local date');
    assert.doesNotMatch(await text('.pt-qc-wrap'),/仅本周期/);
    assert.equal(await count('.pt-qc-interval'),3);
    assert.doesNotMatch(await text('.pt-qc-note'),/部分观测/);
    await help('.pt-qc-compare-help',/历史.*部分观测.*推算/);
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
    assert.equal(await count('.pt-qc-plot circle'),4,'dense chart retains only endpoints and the active dot with halo');
    assert(await page(`(()=>{
      const tip=${q('.pt-qc-tip')},plot=tip.parentElement.getBoundingClientRect();
      const text=tip.textContent,x=tip.style.getPropertyValue('--x');
      try{
        tip.textContent='99.99%';
        return [0,50,100].every(p=>{
          tip.style.setProperty('--x',p+'%');
          const b=tip.getBoundingClientRect();
          return b.left>=plot.left-1 && b.right<=plot.right+1;
        });
      }finally{ tip.textContent=text;tip.style.setProperty('--x',x); }
    })()`));
    assert.equal(await page(q('.pt-qc-slider')+'.max'),String(series.length));
    await snap('quota-weekly');
    assert(await send(local));
    ok('weekly cycle keeps early drops, flat readings, missing periods, keyboard, daily and irregular cycle comparison');

    const cardOffset=()=>page(q('.pt-qd-card')+'.getBoundingClientRect().top-'+q('.pt-qd-bell')+'.getBoundingClientRect().bottom');
    const offset=await cardOffset();
    const focused=sel=>page(root+'.activeElement==='+q(sel));
    const low='[name=lowAlert]',threshold='[name=lowAt]';
    assert.equal(await count('.pt-qd-preferences,.pt-qd-tools :is(input,select)'),0);
    assert.match(await page(q('.pt-qd-bell')+'.title'),/当前会话.*同周期查询.*本窗口每类每周期一次/);
    await page(q('.pt-qd-bell')+'.click()');
    assert(await visible('.pt-qd-card'));
    await mode('day');
    await page(q('.pt-qc-slider')+'.focus()');
    await key('Home',36);
    assert.match(await text('.pt-qc-read'),/剩余 80%/);
    await click('.pt-qd-bell');
    assert(await visible('.panel[data-hub=settings] [data-module=alerts][aria-pressed=true]'));
    assert(await focused(low));
    assert.equal(await current(),null);
    assert(!await send(local));
    assert(await page(q(threshold)+'.disabled'));
    await page(q(low)+'.click()');
    assert.equal((await widget.pulse()).settings.lowAlert,false,'only a trusted click may change reminders');
    await key('Escape',27);
    assert(await visible('.pt-qd-card'),'Escape must return to the original quota window');
    assert.equal(await cardOffset(),offset,'returning from reminder settings must not move the cards');
    assert.equal(await chosen(),'day');
    assert(await focused('.pt-qd-bell'));
    assert.match(await text('.pt-qc-read'),/剩余 80%/);
    await key('Enter',13);
    assert(await focused(low));
    for(const name of ['lowAlert','resetAlert','paceAlert']) {
      assert.equal(await count('[name='+name+']'),1);
      await click('[name='+name+']');
      assert.equal((await widget.pulse()).settings[name],true);
    }
    assert(!await page(q(threshold)+'.disabled'));
    await page(q(threshold)+'.focus()');
    await key('End',35);
    const save=await widget.pulse();
    assert.equal(save.settings.lowAt,'20');
    assert(save.dirty);
    await widget.settingsSaved(save.dirty,false);
    assert(await visible('.dg-retry-save'));
    await click('.dg-retry-save');
    const retry=await widget.pulse();
    assert(retry.dirty && retry.dirty!==save.dirty);
    assert.deepEqual(retry.settings,save.settings);
    await widget.settingsSaved(retry.dirty,true);
    assert(!await visible('.dg-retry-save'));
    await click(low);
    assert(await page(q(threshold)+'.disabled'));
    await page(q(threshold)+'.disabled=false;'+q(threshold)+'.focus()');
    await key('Home',36);
    assert(await page(q(threshold)+'.disabled'));
    assert.equal((await widget.pulse()).settings.lowAt,'20');
    await click(low);
    await page(q(threshold)+'.focus()');
    await key('Home',36);
    await key('ArrowDown',40);
    assert.equal((await widget.pulse()).settings.lowAt,'10');
    await click('.hub-return');
    assert(await focused('.pt-qd-bell'));
    assert(await visible('.pt-qd-bell[data-on]'));
    assert.equal(await chosen(),'day');
    assert(!await send(local));
    req=await current();
    assert(req.manual===0 && req.local);
    ok('one quota alert editor, trusted gestures, threshold dependency, save retry and keyboard return with the same sample');
    await page(q('.pt-qd-refresh')+'.click()');
    assert.equal((await current()).manual,0,'synthetic clicks must not request account data');
    await mode('day');
    assert(await update([g]));
    assert.equal(await chosen(),'day','a new report keeps the selected range');
    await page(q('.pt-qd-refresh')+'.focus()');
    await key('Enter',13);
    assert(await focused('.pt-qd-tools'));
    const first=await current();
    await key('Enter',13);
    assert.equal((await current()).manual,first.manual);
    assert(first.manual>0&&await page(q('.pt-qd-refresh')+'.disabled'));
    assert.notEqual(await page('getComputedStyle('+q('.pt-qd-refresh svg')+').animationName'),'none');
    const online=(manual,groups=[account])=>({kind:'online',manual,groups});
    assert(!await send(online(first.manual+1)));
    assert(await send({kind:'online',manual:first.manual,error:'QUOTA_TIMEOUT'}));
    assert.match(await text('.pt-qd-problem'),/超时/);
    assert.equal(await chosen(),'day','a manual refresh keeps the selected range');
    assert.equal(await text('.pt-qd-number strong'),'62%');
    assert(await focused('.pt-qd-refresh'));
    await key('Enter',13);
    const cli=await current();
    await page(q('.pt-qd-bell')+'.focus()');
    assert(cli.manual>first.manual);
    assert(await send({kind:'online',manual:cli.manual,error:'QUOTA_CLI'}));
    assert(await focused('.pt-qd-bell'),'a reply must not steal focus after the user moves away');
    assert.equal(await text('.pt-qd-problem[role=status]'),'无法核实官方 CLI 或默认配置目录，已保留之前的数据。');
    assert.equal(await chosen(),'day','a CLI verification error keeps the selected range');
    assert.equal(await text('.pt-qd-number strong'),'62%');
    await click('.pt-qd-refresh');
    const second=await current();
    assert(second.manual>first.manual);
    assert(!await send(online(first.manual)));
    assert(await send(online(second.manual)));
    assert(await focused('.pt-qd-refresh'));
    ok('keyboard quota refresh prevents repeat queries, restores retry focus and respects a moved focus');
    assert.equal(await text('.pt-qd-number strong'),'96%');
    assert.equal(await count('#pt-quota,.quota-glyph'),0,'account data stays in the quota panel');
    assert.equal(await count('.pt-qd-source-tab'),2);
    assert.equal(await text('.pt-qd-conflict .pt-qd-small'),'CLI 与会话周期或套餐不同，分开展示');
    assert(!await visible('.pt-qc-wrap'));
    assert(!await visible('.pt-qd-link'));
    assert.equal(await count('.pt-qc-day'),0,'a conflicting CLI account has no session day links');
    assert(!await send(local));
    assert.equal((await current()).local,false);
    await click('.pt-qd-source-tab:first-child');
    assert.equal(await chosen(),'cycle');
    assert.equal(await text('.pt-qd-number strong'),'62%');
    assert.equal(await page(q('.pt-qc-slider')+'.max'),'5');
    await mode('daily');
    assert(await visible('.pt-qc-day'));
    assert.equal(await page(q('.pt-qd-source-tab:first-child')+'.getAttribute("aria-pressed")'),'true');
    assert.equal((await current()).manual,0);
    await mode('cycle');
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
    assert.equal(await count('.pt-qd-allowance'),0);
    assert.doesNotMatch(await text('.quota-notice'),/预计提前/);
    const fresh={...g,at:iso(.001),windows:[fast]};
    assert(await update([{...fresh,blocked:true}]));
    assert.doesNotMatch(await text('.pt-qd-forecast'),/预计/,'blocked quota forbids a forecast');
    assert.equal(await count('.pt-qd-allowance'),0);
    const burst={...w,observed:fast.observed,history:[26,32,38]};
    assert(await update([{...fresh,windows:[burst]}]));
    assert.equal(await text('.pt-qd-badge'),'近期消耗偏快');
    assert.equal(await page(q('.pt-qd-badge')+'.dataset.tone'),'warn');
    assert.equal(await text('.pt-qd-reference'),'比匀速参考多 12 个百分点');
    assert.equal(await text('.pt-qd-recent'),'近 6 小时减少 12 个百分点');
    assert.equal(await text('.pt-qd-allowance'),'同期预算约 4.4 个百分点');
    assert.equal(await text('.pt-qd-budget'),'日均可用约 17.7 个百分点');
    assert.doesNotMatch(await text('.pt-qd-forecast'),/预计/);
    assert.doesNotMatch(await text('.quota-notice'),/预计提前/);
    assert(await update([{...fresh,windows:[{...burst,history:[36,37,38]}]}]));
    assert.equal(await text('.pt-qd-badge'),'近期在预算内');
    assert.equal(await text('.pt-qd-reference'),'比匀速参考多 12 个百分点');
    assert.equal(await text('.pt-qd-allowance'),'同期预算约 4.4 个百分点');
    ok('the same weekly balance gets a different recent rate badge, without a premature alert');
    assert(await update([fresh]));
    assert.match(await text('.pt-qd-forecast strong[data-fast]'),/^预计仅够用 \d+ 小时/);
    assert.equal(await text('.pt-qd-budget'),'建议日均 ≤ 6.3 个百分点');
    assert.equal(await text('.pt-qd-advice'),'约为当前速率的 22%');
    assert.equal(await text('.pt-qd-recent'),'近 6 小时减少 7 个百分点');
    assert.equal(await text('.pt-qd-reference'),'比匀速参考少 28 个百分点');
    assert.equal(await text('.pt-qd-allowance'),'同期预算约 1.6 个百分点');
    assert.equal(await count('.pt-qd-forecast > .pt-qd-legend'),2);
    assert.match(await text('.quota-notice'),/预计提前/);
    for(const [history,expected] of [[[87,81,78],'近 6 小时回升 9 个百分点'],[[71,83,78],'近 6 小时读数有波动']]){
      assert(await update([{...fresh,windows:[{...fast,history}]}]));
      assert.equal(await text('.pt-qd-recent'),expected);
      assert.equal(await count('.pt-qd-allowance'),0);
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
    const checkCredits=async (resetCredits,error)=>{
      const details=await count('.pt-qd-expiry')>0;
      await click(details?'.pt-qd-expiry':'.pt-qd-refresh');
      const {ticket,manual,resetDetails}=await current();
      assert.equal(!!resetDetails,details);
      assert(await focused('.pt-qd-tools'));
      assert(await send({kind:'online',manual,groups:[live],resetCredits,error},ticket));
      assert.equal((await current()).manual,0,'expiry status must never trigger another request');
      assert(await focused(details&&await visible('.pt-qd-expiry')?'.pt-qd-expiry':'.pt-qd-refresh'));
    };
    await checkCredits({availableCount:1});
    assert.equal(await text('.pt-qd-expiry'),'查询有效期');
    await checkCredits({availableCount:1,noExpiry:true});
    assert.match(await text('.limits'),/无到期日/);
    assert.equal(await count('.pt-qd-expiry'),0);
    await checkCredits({availableCount:2});
    await checkCredits({availableCount:2});
    assert.match(await text('.limits'),/有效期暂无法确认/);
    assert.match(await text('.pt-qd-expiry'),/重试/);
    await checkCredits(undefined,'QUOTA_TIMEOUT');
    assert.match(await text('.pt-qd-problem'),/超时/);
    assert.match(await text('.pt-qd-expiry'),/重试/);
    await checkCredits({availableCount:2,expiresAt:iso(1)});
    assert.match(await text('.limits'),/最近到期/);
    assert.doesNotMatch(await text('.limits'),/无到期日|有效期暂无法确认/);
    assert.equal(await count('.pt-qd-expiry'),0);
    ok('explicit credit expiry distinguishes unqueried, no expiry, incomplete details, failure and verified retry');
    await query({...live,windows:[{...live.windows[0],resetsAt:new Date(Date.parse(w.resetsAt)+60001).toISOString()}]});
    assert.equal(await count('.pt-qd-source-tab'),2,'a reset outside the tolerance must stay separate');
    await click('.pt-qd-source-tab:first-child');
    assert.deepEqual(await balances(),[62]);
    assert(await send(local,next.ticket));
    await query(live);
    assert.equal(await count('.pt-qd-source-tab'),0);
    assert.match(await text('.pt-qd-source'),/实时查询/);
    assert.equal(await count('.pt-qd-other,.pt-qd-updated[data-partial]'),0);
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
    assert(await update([g,{...g,id:'extra',windows:[{...w,usedPct:50,remainingPct:50}]}]));
    const picked='.pt-qd-card[aria-pressed=true]';
    assert.match(await text('.pt-qc-head strong'),/Codex · PLUS · 周额度/);
    await page(q(picked)+'.focus()');
    await key('ArrowRight',39);
    assert(await focused('.pt-qd-card[aria-pressed=false]'));
    await key('Enter',13);
    assert.equal(await text(picked+' .pt-qd-number strong'),'50%');
    assert.match(await text('.pt-qc-head strong'),/extra · PLUS · 周额度/);
    assert.match(await page('getComputedStyle('+q(picked)+').boxShadow'),/inset/);
    assert.equal(await count('.pt-qd-grid[data-pair] button'),2);
    assert(await update([{...g,windows:[w,{...w,name:'bonus'}]}]));
    await click('.pt-qd-card:last-child');
    assert.match(await text(picked+' .pt-qd-label strong'),/周额度 · bonus/);
    assert.match(await text('.pt-qc-head strong'),/周额度 · bonus/);
    ok('same-duration windows identify their group and slot on the selected card and trend');
    const gap={...short,observed:[iso(-1.1),iso(0)]};
    assert(await update([{...g,windows:[gap]}]));
    assert.match(await text('.pt-qc-meta'),/间隔超过 1 小时处缺测/);
    assert.equal(await count('.pt-qc-plot polyline'),0);
    assert(await update([pair]));
    assert(await send({kind:'local',data:{series:[]}},(await current()).ticket));
    assert.equal(await count('.pt-qd-card'),2);
    assert.equal(await count('.pt-qd-choose'),0);
    await page(q('.pt-qd-card:last-child')+'.focus()');
    await key('ArrowLeft',37);
    assert(await page(root+'.activeElement==='+q('.pt-qd-card:first-child[aria-pressed=false]')));
    await key('End',35);
    assert(await page(root+'.activeElement==='+q('.pt-qd-card:last-child[aria-pressed=true]')));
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
        assert.equal(await visible('.pt-qd-detail'),width<600);
        assert.equal(await visible('.pt-qd-card[aria-pressed=false] .pt-qd-forecast'),width>600);
        assert.equal(await text('.pt-qd-detail'),await text('.pt-qd-card[aria-pressed=true] .pt-qd-forecast'));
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
    assert.equal(await text('.pt-qd-link'),'查看周额度周期用量 · 本机 ›');
    assert.equal(await text('.pt-qd-cycle'),weeklyRange,'shorter card must not relabel the weekly action');
    ok('the five-hour selection keeps an explicit weekly link with the matching reset interval');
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
    await click('.pt-qd-bell');
    assert(await focused(low));
    await click('.hub-quota');
    assert(await focused('.pt-qd-bell'));
    assert.match(await text('.pt-qd-card[aria-pressed=true]'),/5 小时/);
    assert.equal(await chosen(),'hour');
    assert.equal((await current()).manual,0);
    await click('.pt-qd-link');
    const overview=(await widget.pulse()).overview;
    assert.equal(overview.period,'cycle');
    assert(await visible('.hub-return'));
    assert.equal(await page(q('.hub-return')+'.ariaLabel'),'返回账号额度');
    const responses=[{at:iso(-24),model:'fixture',effort:'medium',usage:{input:60,cached:0,output:10,total:70}}];
    assert(await widget.overview(overview.ticket,currentOverview({responses},Date.now(),undefined,overview,[pair]),epoch));
    await page(q('[data-opt="heat-'+localDate(iso(-24))+'"]')+'.focus()');
    for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',
      {type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,modifiers:8});
    assert.equal((await widget.pulse()).overview.period,'custom');
    await key('Escape',27);
    assert.equal((await widget.pulse()).overview.period,'cycle','Escape unwinds the Overview drill before quota');
    await click('.hub-return');
    assert(await focused('.pt-qd-link'));
    assert.equal(await chosen(),'hour');
    assert.match(await text('.pt-qd-card[aria-pressed=true]'),/5 小时/);
    assert.equal((await current()).manual,0);
    ok('weekly overview returns to the selected shorter window, range and invoking link');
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
    await mode('day');
    await click('.pt-qd-card:first-child');
    assert.equal(await chosen(),'hour');
    await click('.pt-qd-card:last-child');
    assert.equal(await chosen(),'day');
    await mode('cycle');
    const many=Array.from({length:5},(_,i)=>({...short,minutes:300+i*60}));
    assert(await update([{...g,windows:many}]));
    assert.equal(await count('.pt-qd-choose option'),5);
    await page(q('.pt-qd-choose')+'.focus()');
    await key('End',35);
    assert.match(await text('.pt-qc-head'),/9 小时额度/);
    ok('quota cards select by click and keyboard, short tabs, stable countdown, weekly single point and large-set fallback');

    const tick=async ready=>{
      const deadline=performance.now()+5000;
      while(!await ready() && performance.now()<deadline)await new Promise(resolve=>setTimeout(resolve,80));
    };
    for(const [range,window,duration] of [['hour',short,60],['day',w,1440]]){
      const now=Date.now(),at=m=>new Date(now-m*60000).toISOString();
      const rolling={...window,observed:[duration-1,30,5,1].map(at),history:[5,12,18,window.usedPct]};
      assert(await update([{...g,at:at(1),windows:[rolling]}]));
      await mode(range);
      await page(q('.pt-qc-slider')+'.focus()');
      await key('Home',36);
      await key('ArrowRight',39);
      assert.match(await text('.pt-qc-read'),/剩余 88%/);
      assert.equal(await page(q('.pt-qc-slider')+'.max'),'4');
      await advance(120000,async()=>{
        await tick(()=>page(q('.pt-qc-slider')+'?.max==="3"'));
        assert.equal(await page(q('.pt-qc-slider')+'.max'),'3');
        assert.equal(await page(q('.pt-qc-slider')+'.value'),'1');
        assert(await focused('.pt-qc-slider'));
        assert.match(await text('.pt-qc-read'),/剩余 88%/);
        assert.equal((await current()).manual,0);
      });
      await advance(duration*60000,async()=>{
        await tick(()=>visible('.pt-qc-empty'));
        assert.match(await text('.pt-qc-empty'),/所选范围内暂无观测/);
        assert(await focused('.pt-qc-tab[aria-pressed=true]'));
        assert.equal((await current()).manual,0);
      });
    }
    const midnight=new Date().setHours(24,0,0,0);
    assert(await update([g]));
    await mode('daily');
    const daysBefore=await count('.pt-qc-interval');
    await advance(midnight-Date.now()+60000,async()=>{
      await tick(async()=>await count('.pt-qc-interval')===daysBefore+1);
      assert.equal(await count('.pt-qc-interval'),daysBefore+1);
      assert.match(await text('.pt-qc-row:last-child .pt-qc-interval'),/无观测/);
      assert.equal((await current()).manual,0);
    });
    ok('hour/day cutoffs and local midnight advance from the lease without a new report or an online refresh');

    assert(await update([pair]));
    const lowWeek={...live.windows[0],remainingPct:5,usedPct:95};
    await query({...live,windows:[{...short,resetsAt:iso(3),remainingPct:2,usedPct:98},lowWeek]});
    assert.deepEqual(await balances(),[22,5]);
    assert.match(await text('.pt-qd-updated[data-partial]'),/已更新 1\/2 个窗口/);
    assert.equal(await count('.pt-qd-updated[data-live]'),0);
    assert(!await visible('.pt-qd-other div'));
    await click('.pt-qd-other summary');
    assert(await visible('.pt-qd-other div'));
    assert.match(await text('.pt-qd-other div'),/5 小时额度.*剩余 2%.*重置时间/);
    assert.equal(await count('.pt-qd-other div'),1);
    assert.deepEqual(await balances(),[22,5]);
    assert.equal((await current()).manual,0);
    assert.match(await text('.pt-qd-card:first-child .pt-qd-label'),/当前会话/);
    assert.match(await text('.pt-qd-card:last-child .pt-qd-label'),/实时查询/);
    assert.match(await text('.quota-notice'),/剩余 5%/);
    assert.doesNotMatch(await text('.quota-notice'),/剩余 2%/);
    await query({...live,windows:[{...short,resetsAt:null,remainingPct:2,usedPct:98},lowWeek]});
    assert.deepEqual(await balances(),[22,5]);
    assert.match(await text('.pt-qd-other div'),/5 小时额度.*剩余 2%.*重置时间未知/);
    assert.equal(await count('.pt-qd-other[open]'),0);
    assert.doesNotMatch(await text('.quota-notice'),/剩余 2%/);
    ok('partial checks count only updated windows and isolate unmatched readings even without a reset time');
    const soon={...short,resetsAt:new Date(Date.now()+30000).toISOString()};
    const ending={...g,windows:[soon]};
    assert(await update([ending]));
    assert.equal(await count('.pt-qd-other'),0);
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
      assert(await visible('button.pt-qc-interval[aria-expanded=false] + .pt-qc-day'));
      await click('button.pt-qc-interval');
      const start=Number(await page(q('button.pt-qc-interval')+'.dataset.period'));
      const day=localDate(start),link='button.pt-qc-interval[aria-expanded=true] + .pt-qc-day';
      assert.equal(await count('.pt-qc-detail .pt-qc-day,.pt-qc-wrap button button'),0);
      assert.equal(await page(q(link)+'.dataset.day'),day);
      await page(q(link)+'.click()');
      assert.equal((await widget.pulse()).overview,null);
      const slider='.pt-qc-detail:not([hidden]) .pt-qc-slider';
      await page(q(slider)+'.focus()');
      await key('Home',36);
      const point=await page(q(slider)+'.dataset.sample');
      await page(q(link)+'.focus()');
      const scroll=await page(q('.panel')+'.scrollTop');
      await key('Enter',13);
      const query=(await widget.pulse()).overview;
      assert.deepEqual([query.period,query.from,query.to,query.scope],['custom',day,day,'device']);
      assert(await visible('.hub-return'));
      await key('Escape',27);
      assert.equal(await chosen(),'daily');
      assert(await focused(link));
      assert.equal(await page(q(link)+'.dataset.day'),day);
      assert.equal(await page(q(slider)+'.dataset.sample'),point);
      assert.equal(await page(q('.panel')+'.scrollTop'),scroll);
      assert.equal((await current()).manual,0);
      assert.notEqual((await current()).ticket,daily.ticket);
      assert(!await send(local,daily.ticket,other.epoch));
      await click(link);
      assert.deepEqual((await widget.pulse()).overview.from,day);
      ok('only a trusted daily quota link opens the matching local day in Overview');
      assert(await widget.update(other.id,{...main,windows:[{...g,windows:[{...w,resetsAt:iso(85)}]}]},settings,other.epoch));
      await click('.hub-return');
      assert.equal(await chosen(),'cycle');
      assert.equal(await count('.pt-qc-day'),0);
      assert(!await focused('.pt-qd-link'));
      await mode('daily');
      await click('.pt-qc-day');
      await click('.hub-settings');
      assert(!await visible('.hub-return'));
      await click('.hub-quota');
      assert.equal(await chosen(),'cycle');
      await mode('daily');
      await click('.pt-qc-day');
      await click('.hub-dismiss');
      await click.openHub();
      await click('.hub-quota');
      assert.equal(await chosen(),'cycle');
      ok('quota return restores the day, sample, focus and scroll only within a matching round trip');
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
    assert.equal((await click.feature(widget,'quota-chart')).quotaRequest.local,false);
    assert.equal(await count('.pt-qd-review,.dg-review'),0);
    assert.equal(await count('.pt-qd-jump'),0);
    assert.equal((await current()).manual,0);
    assert.equal(await count('.pt-qc-tab[data-mode=compare],.pt-qc-select option[value=compare]'),0);
    assert.match(await text('.pt-qd-scope'),/^当前会话记录/);
    assert.doesNotMatch(await text('.pt-qd-scope'),/多账号/);
    assert.equal(await text('.pt-qd-link'),'查看周额度周期用量 · 当前会话 ›');
    await click('.pt-qd-link');
    const sessionOnly=(await widget.pulse()).overview;
    assert.deepEqual([sessionOnly.period,sessionOnly.scope],['cycle','thread']);
    await click('.hub-quota');
    await mode('daily');
    assert.equal(await count('.pt-qc-day'),1);
    assert.equal(await count('button.pt-qc-interval'),0);
    assert.match(await text('.pt-qc-row:has(.pt-qc-day)'),/样本不足/);
    assert.match(await page(q('.pt-qc-day')+'.getAttribute("aria-label")'),/当前会话/);
    assert(!await send(local,(await current()).ticket,restricted.epoch));
    await page(q('.pt-qc-day')+'.focus()');
    await key(' ',32);
    const threadDay=(await widget.pulse()).overview;
    assert.deepEqual([threadDay.period,threadDay.scope,threadDay.from,threadDay.to],['custom','thread',localDate(seen),localDate(seen)]);
    assert.equal((await current()),null);
    await key('Escape',27);
    assert.equal(await chosen(),'daily');
    assert(await focused('.pt-qc-day'));
    assert.equal((await current()).local,false);
    ok('without history, both cycle and one-sample day actions open only this session');

    await widget.remove();
    widget.config={...saved,settings:{...settings,quotaHistory:false}};
    assert(await widget.mount());
    const noHistory=await widget.pulse();
    assert(await widget.update(id,{...main,windows:[g]},noHistory.settings,noHistory.epoch));
    await click.openHub();
    await click('.hub-quota');
    assert.equal((await click.feature(widget,'quota-chart')).quotaRequest.local,false);
    assert.equal(await count('.pt-qc-tab[data-mode=compare],.pt-qc-select option[value=compare]'),0);
    assert(!await send(local,(await current()).ticket,noHistory.epoch));
    assert.equal(await count('.pt-qd-review,.dg-review'),0);
    assert.equal(await count('.pt-qd-jump'),0);
    ok('no comparison in either chart layout without both history permission and the quota history preference');

    // Fix observations on either side of *local* midnight, independent of CI timezone and wall clock.
    const at=(offset,h,m=0)=>{
      const d=new Date(seen);
      d.setDate(d.getDate()+offset);
      d.setHours(h,m,0,0);
      return d.toISOString();
    };
    const resetsAt=at(2,12),week={...g,windows:[{...w,resetsAt}]};
    const readings=[[at(-4,12),95],[at(-3,23,58),92],[at(-3,23,59),88],[at(-2,0),70],[at(-2,0,5),65]];
    const report=values=>({kind:'local',data:{series:[{...sample,resetsAt,
      points:values.map(([at,remainingPct])=>({at,remainingPct}))}]}});
    const linkFor=offset=>'.pt-qc-day[data-day="'+localDate(at(offset,12))+'"]';
    const rowFor=offset=>'.pt-qc-row:has('+linkFor(offset)+')';
    const mountVariant=variantMount(widget);
    const color=await page(well+'.style.color');
    try {
      for(const language of ['zh-CN','en'])for(const dark of [false,true]){
        await widget.remove();
        const en=language==='en',prefs={...settings,accentTheme:dark?'violet':'blue'};
        await page(well+'.style.color="'+(dark?'#ededed':'#23252b')+'"');
        widget.config={...saved,settings:prefs,privacy:{...saved.privacy,language,history:true}};
        assert(await mountVariant());
        const run=await widget.pulse();
        const timed={...w,observed:[-6,-3,0].map(iso),history:[26,32,38]};
        assert(await widget.update(id,{...main,windows:[{...g,windows:[short,timed]}]},prefs,run.epoch));
        await click.openHub();
        await click('.hub-quota');
        const {ticket}=(await click.feature(widget,'quota-chart')).quotaRequest;
        assert(await send({kind:'local',data:{series:[sample]}},ticket,run.epoch));
        for(const [width,height] of [[700,760],[390,780]]){
          await resize(width,height);
          await page(q('.panel')+'.scrollTop=0');
          const layout=await page(`(()=>{
            const root=${root},find=s=>root.querySelector(s),panel=find('.panel'),r=panel.getBoundingClientRect();
            const cards=[...root.querySelectorAll('.pt-qd-card')],plot=find('.pt-qc-plot').getBoundingClientRect();
            return {columns:cards[0].offsetTop===cards[1].offsetTop?2:1,plot:plot.height,below:plot.bottom-r.bottom,
              meters:cards.map(c=>c.querySelector('.pt-qd-meter').getBoundingClientRect().top),
              overflow:[panel,...cards].some(e=>e.scrollWidth>e.clientWidth+1),
              visible:['.pt-qd-cli','.pt-qd-tools','.pt-qd-refresh','.pt-qd-number','.pt-qd-countdown','.pt-qd-meter'].every(s=>
                find(s)&&[...root.querySelectorAll(s)].every(e=>e.checkVisibility()&&e.getBoundingClientRect().bottom<=r.bottom))};
          })()`);
          const detail=language+' '+dark+' '+width+'px '+JSON.stringify(layout);
          assert.equal(layout.columns,width===700?2:1,detail);
          if(layout.columns===2)assert.equal(layout.meters[0],layout.meters[1],detail);
          assert(layout.visible&&!layout.overflow&&layout.plot>0&&layout.below<=1,detail);
        }
        await resize(1180,900);
        assert(await widget.update(id,{...main,windows:[week]},prefs,run.epoch));
        assert(await send(report(readings),ticket,run.epoch));
        await mode('daily');
        assert.equal(await page(q('.panel')+'.classList.contains("dark")'),dark);
        assert.equal(await page(root+'.host.dataset.accent'),prefs.accentTheme);
        assert.equal(await count('.pt-qc-day'),4);
        assert.equal(await count(linkFor(-1)),0);
        assert.equal(await count('.pt-qc-row:not(:has(.pt-qc-day)) button'),0);
        assert.equal(await text(rowFor(-4)+' .pt-qc-change'),en?'Too little data':'样本不足');
        assert.equal(await text(rowFor(-3)+' .pt-qc-change'),en?'Down 4 pp':'减少 4 个百分点');
        assert.equal(await text(rowFor(-2)+' .pt-qc-change'),en?'Down 5 pp':'减少 5 个百分点');
        const ink=offset=>page('getComputedStyle('+q(rowFor(offset)+' .pt-qc-track>span')+').backgroundColor');
        const down=await ink(-2);
        assert(await send(report([...readings,[at(-2,0,15),78]]),ticket,run.epoch));
        assert.notEqual(await ink(-2),down,'remaining quota rising and falling are distinct');
        assert(await send(report(readings),ticket,run.epoch));
        assert.equal(await text(linkFor(-2)),en?'View day':'查看当天');
        assert.equal(await page(q(linkFor(-2))+'.getAttribute("aria-label")'),
          (en?'View day in Overview ›':'去概览查看当天 ›')+' · '+localDate(at(-2,0))+' · '+(en?'Device':'本机'));
        const disclosure=rowFor(-2)+' button.pt-qc-interval';
        await page(q(disclosure)+'.focus()');
        await key('Enter',13);
        assert.equal(await count('.pt-qc-detail:not([hidden]) .pt-qc-slider[max="2"]'),1);
        await key('Tab',9);
        assert(await page(root+'.activeElement==='+q(linkFor(-2))));
        assert(await send(report([[at(-5,18),99],...readings]),ticket,run.epoch));
        assert(await page(root+'.activeElement==='+q(linkFor(-2))),'an earlier sample must not move focus to a different date');
        assert.equal(await page(q(disclosure)+'.getAttribute("aria-expanded")'),'true');
        for(const width of [264,265,266,351,352,520,521]){
          // Size the real chart container directly, independent of OS scrollbar gutters.
          const metrics=await page(`(()=>{
            const root=${root},chart=root.querySelector('.pt-qd-chart'),wrap=chart.querySelector('.pt-qc-wrap');
            chart.style.width='${width}px';
            const link=chart.querySelector('${linkFor(-2)}');
            link.scrollIntoView({block:'center',behavior:'instant'});
            const detail=chart.querySelector('.pt-qc-detail:not([hidden])');
            const plot=detail.querySelector('.pt-qc-plot').getBoundingClientRect();
            const ticks=[...detail.querySelectorAll('.pt-qc-times>span')].filter(n=>n.checkVisibility());
            const vertical=[...detail.querySelectorAll('.pt-qc-axis')];
            const x=ticks.map(n=>n.getBoundingClientRect()),y=vertical.map(n=>n.getBoundingClientRect());
            const r=link.getBoundingClientRect(),cy=r.top+r.height/2;
            return {width:wrap.clientWidth,overflow:[root.querySelector('.panel'),chart,wrap,...ticks,...vertical,
                ...wrap.querySelectorAll('.pt-qc-row,.pt-qc-interval,.pt-qc-day')].map(el=>el.scrollWidth-el.clientWidth),
              hit:[r.left+5,r.left+r.width/2,r.right-5].every(cx=>document.elementFromPoint(cx,cy)===root.host&&root.elementFromPoint(cx,cy)===link),
              aligned:Math.abs(x[0].left-plot.left)<=1 && Math.abs(x.at(-1).right-plot.right)<=1,
              clear:x.length>=2 && x.every((t,i)=>t.width>0 && (!i || t.left>x[i-1].right)) &&
                y.length===3 && y.every((t,i)=>t.right<plot.left && (!i || t.top>y[i-1].bottom)),
              readable:[link,...ticks,...vertical].every(n=>n.checkVisibility()&&parseFloat(getComputedStyle(n).fontSize)>=12)};
          })()`);
          const label=language+' '+prefs.accentTheme+' '+width+'px '+JSON.stringify(metrics);
          assert.equal(metrics?.width,width,label);
          assert(metrics.aligned&&metrics.clear&&metrics.hit&&metrics.readable&&metrics.overflow.every(n=>n<=1),label);
        }
        assert.equal((await current()).manual,0);
        assert.equal((await current()).analytics,0);
        await key('Enter',13);
        const day=(await widget.pulse()).overview;
        assert.deepEqual([day.scope,day.period,day.from,day.to],['device','custom',localDate(at(-2,0)),localDate(at(-2,0))]);
        assert(!await send(report(readings),ticket,run.epoch));
        assert.equal(await page(q('.hub-return')+'.ariaLabel'),en?'Back to quota':'返回账号额度');
        await click('.hub-return');
        assert.equal(await chosen(),'daily');
        assert(await focused(linkFor(-2)));
        assert.equal(await page(q(disclosure)+'.getAttribute("aria-expanded")'),'true');
        assert.equal(await count('.pt-qd-review,.pt-qd-back'),0);
        assert.equal(await count('.dg-review'),1,'review is inline, without another click');
        const demand=await widget.pulse();
        assert.equal(demand.feature.name,'quota-review');
        assert(!demand.quotaRequest.review);
        assert(!await widget.deliverFeature({...demand,settings:{...demand.settings,quotaHistory:false}}));
        if(!dark){
          const original=widget.evaluate;
          widget.evaluate=function(expr,...args){
            if(expr.includes('.acceptFeature?.('))throw Error('CDP_COMMAND');
            return original.call(this,expr,...args);
          };
          try {assert(!await widget.deliverFeature(demand));}
          finally {widget.evaluate=original;}
          await click('.dg-feature-retry');
          assert(!await widget.deliverFeature(demand));
        }
        await click.feature(widget,'quota-review');
        const opened=await widget.pulse(),rq=opened.quotaRequest,cmd=rq.review;
        assert(cmd && rq.local && !rq.manual);
        assert(await visible('.pt-qd-card') && await visible('.qr-progress'));
        const tick={kind:'review',generation:opened.generation,...cmd,progress:{stage:'scan',done:7,total:15,reused:6,seconds:4}};
        assert(await send(tick,rq.ticket,opened.epoch));
        assert.match(await text('.qr-progress'),en?/7 \/ 15.*Files reused 6.*4 s/:/7 \/ 15.*复用文件 6.*4 s/);
        assert.equal(await page(q('.qr-progress progress')+'.value'),7);
        assert(await send(local,rq.ticket,opened.epoch));
        assert.deepEqual((await current()).review,cmd,'chart updates preserve review');
        assert.equal(await count('.dg-review'),1);
        assert(await widget.reviewActive(opened.generation,opened.epoch,rq.ticket,cmd.scan,cmd.seq));
        const metric={total:2345678901,output:100,input:2345678801,count:13,cached:111111,priced:13,usd:272.36,
          reasoning:9,agents:4,chats:7,days:2,child:987654,long:4,missing:0};
        const range=n=>({start:seen+n*hour,end:seen+(n+10)*hour,first:seen+n*hour,last:seen+(n+9)*hour,
          initial:0,used:95,samples:12,reset:seen+(n+168)*hour,plan:'pro',all:metric,label:'auto',cause:'early'});
        const data={kind:'review',generation:opened.generation,...cmd,info:{now:seen,fx:7,includeAgents:true},
          rows:[range(-10),range(-20)],detail:{series:[[seen-10*hour,0],[seen-9*hour,5]],
            projects:[{name:'#1 Alpha',...metric}],threads:[{name:'#23',project:'#1 Alpha',...metric}]},
          other:[[seen-20*hour,0]]};
        const transfer=d=>send(d,rq.ticket,opened.epoch);
        assert(!await transfer({...data,seq:cmd.seq+1}));
        assert(await transfer(data));
        assert(!await transfer(tick),'late progress cannot replace completed review');
        assert.match(await text('.dg-review'),en?/Weekly quota review/:/周额度复盘/);
        assert.match(await text('.dg-review'),/Alpha/);
        assert.equal(await count('.qr-row'),2);
        assert(await visible('.qr-requests'));
        await page(q('.qr-requests')+'.click()');
        assert(!(await widget.pulse()).requests,'synthetic drill cannot start a cycle read');
        assert(await visible('.qr-hero')&&!await visible('.qr-row'));
        assert.match(await page(q('.dg-review')+'.innerText'),/Alpha/,'largest project is visible in the summary');
        await page(q('.panel')+'.scrollTop=0');
        await page(q('.pt-qd-jump')+'.click()');
        assert.equal(await page(q('.panel')+'.scrollTop'),0,'synthetic jump ignored');
        await page(q('.pt-qd-jump')+'.focus()');
        await key('Enter',13);
        assert(await focused('.dg-review'));
        assert(await page(q('.dg-review')+'.getBoundingClientRect().top>='+q('.hub-head')+'.getBoundingClientRect().bottom-1'));
        assert.deepEqual((await current()).review,cmd,'jumping to the inline review never starts a new scan');
        const expanded=sel=>page(q(sel)+'.getAttribute("aria-expanded")');
        assert.equal(await expanded('.qr-more'),'false');
        await click('.qr-more');
        assert.equal(await expanded('.qr-more'),'true');
        assert.match(await page(q('.dg-review')+'.innerText'),en?/Uncached input/:/非缓存输入/);
        assert.match(await text('.qr-metrics'),/13 \/ 13/);
        assert.doesNotMatch(await text('.qr-metrics'),/NaN|Infinity|undefined/);
        await click('.qr-more');
        await resize(390,780);
        assert(await page(q('.dg-review')+'.scrollWidth<='+q('.dg-review')+'.clientWidth+1'));
        assert(!await visible('.qr-label'));
        await click('.qr-reason');
        assert(await visible('.qr-label'));
        await page(q('.qr-label')+'.focus()');
        await key('End',35);
        await click('.qr-reason');
        assert(!await visible('.qr-label'));
        await click('.qr-usage');
        assert.equal(await expanded('.qr-break'),'false');
        await click('.qr-break');
        assert.equal(await expanded('.qr-break'),'true');
        assert(await visible('.qr-extra'));
        assert.match(await text('.qr-extra'),/13/);
        await page(q('.qr-dimension')+'.focus()');
        await key('End',35);
        assert.match(await text('.qr-break'),/#23/);
        assert(await page(q('.dg-review')+'.scrollWidth<='+q('.dg-review')+'.clientWidth+1'));
        await click('.qr-compare');
        await click('.qr-reason');
        assert.equal(await page(q('.qr-label')+'.value'),'unknown','local view and dimension changes keep label drafts');
        assert.deepEqual((await current()).review,cmd,'only a trusted save may submit the draft');
        await click('.qr-save');
        const edit=(await current()).review;
        assert.equal(edit.set,'unknown');
        assert(!await transfer(data));
        assert(await transfer({...data,seq:edit.seq,rows:[{...data.rows[0],label:'unknown'},data.rows[1]]}));
        await click('.qr-history');
        assert(await visible('.qr-row')&&await visible('.qr-csv'));
        assert(await page(q('.dg-review')+'.scrollWidth<='+q('.dg-review')+'.clientWidth+1'));
        await click('.qr-md');
        assert(!/Alpha/.test(await page(q('.qr-preview')+'.value')));
        await page(q('.qr-reload')+'.click()');
        assert.equal((await current()).review.scan,cmd.scan,'synthetic refresh ignored');
        await click('.qr-reload');
        const fresh=(await current()).review;
        assert.notEqual(fresh.scan,cmd.scan);
        assert.equal(await count('.qr-row'),2,'preserve previous report during refresh');
        assert(!await transfer({...data,seq:edit.seq}));
        await click('.hub-dismiss');
        assert(!await transfer({...data,...fresh}));
        await click.openHub();
        await click('.hub-quota');
        assert(!(await widget.pulse()).feature,'reopen uses the verified factory');
        const again=await current();
        assert.notEqual(again.review.scan,fresh.scan);
        assert(!await transfer(data));
        assert(await send({...data,...again.review,cached:true},again.ticket,opened.epoch));
        assert.equal(await count('.qr-row'),2);
        const incremental=await current();
        assert.notEqual(incremental.review.scan,again.review.scan,'warm results start an incremental check');
        const latest={...range(0),end:seen+hour,used:5,open:true};
        assert(await send({...data,...incremental.review,rows:[latest,...data.rows]},again.ticket,opened.epoch));
        assert.deepEqual((await current()).review,incremental.review,'an old preview cannot pin the previous cycle on first load');
        assert.match(await text('.qr-hero'),en?/Different cycle lengths/:/两期时长不同/);
        assert.equal(await count('.qr-hero .qr-baseline strong'),1,'only per-point metrics compare on unequal automatic totals');
        await click('.qr-history');
        await click('.qr-exchange');
        const exchange=(await current()).review;
        assert.deepEqual([exchange.left,exchange.right],[1,0]);
        assert(await send({...data,...exchange,rows:[latest,...data.rows]},again.ticket,opened.epoch));
        assert.equal(await count('.qr-row[data-selected]'),1);
        await click('.hub-dismiss');
        if(!dark){
          // The first two cycles share 12 h and 24 h. The older one also has 48 h.
          // Insert a new cycle on reload so restoring by array position would be wrong.
          await click.openHub();
          await click('.hub-quota');
          const first=await current(),request=async()=> (await current()).review;
          const cycle=(start,end,timeMask,at24,used,plan='pro')=>({
            ...range(start),end:seen+end*hour,last:seen+(end-.5)*hour,timeMask,at24,used,plan
          });
          const rows=[cycle(-50,-14,3,31,62),cycle(-122,-50,7,43,95),cycle(-218,-122,7,47,92,'plus')];
          const samples=c=>[[c.start,0],[c.start+12*hour,18,true],[c.start+24*hour,c.at24,true],
            [c.start+30*hour,c.used>=80?86:55,true],[c.last,c.used,true]].filter(([at])=>at<=c.last);
          const reply=async(r,cycles=rows)=>{
            const left=Math.min(r.left,cycles.length-1),right=Math.min(r.right,cycles.length-1);
            const matched=cycles.map(c=>({...c,match:r.mode==='h24'?{...metric,at:c.start+24*hour,used:c.at24}:
              r.mode==='p80'&&c.used>=80?{...metric,at:c.start+30*hour,used:86}:null}));
            assert(await send({...data,...r,left,right,rows:matched,detail:{...data.detail,series:samples(cycles[left])},
              other:samples(cycles[right])},first.ticket,opened.epoch));
          };
          const checkSelection=(r,left,right,mode)=>assert.deepEqual([r.left,r.right,r.mode],[left,right,mode]);
          await reply(first.review);
          const recommended=await request();
          checkSelection(recommended,0,1,'h24');
          assert.equal(recommended.scan,first.review.scan);
          assert.equal(recommended.seq,first.review.seq+1);
          await reply(recommended);
          assert.match(await text('.qr-hero'),/31%/);
          assert.match(await text('.qr-hero'),/43%/);
          assert.equal(await count('.qr-plot .qr-cut'),1,'common time cutoff');
          assert.equal(await count('.qr-plot polyline'),0,'independent samples must never bridge gaps');
          assert.equal(await page(q('.qr-slider')+'.max'),'2','later samples are not selectable in a matched time window');
          await page(q('.qr-slider')+'.focus()');
          await key('Home',36);
          assert.match(await text('.qr-read'),/0%/);
          await key('End',35);
          assert.match(await text('.qr-read'),/31%.*43%/);
          await move(await point('.qr-plot',true));
          assert.match(await text('.qr-read'),/0%/);
          await move({x:1,y:1});
          assert.match(await text('.qr-read'),/31%.*43%/,'transient pointer readout must restore the keyboard selection');
          await page(q('.qr-mode')+'.focus()');
          await key('End',35);
          const manual=await request();
          checkSelection(manual,0,1,'p80');
          await reply(manual);
          assert.match(await text('.qr-hero'),/—/,'an unreached target cannot be reported as zero');
          assert.match(await text('.qr-hero'),/86%/,'use the observed crossing, never round the actual reading to the target');
          await click('.qr-history');
          await click('.qr-row .qr-ref:not(:disabled)');
          const reference=await request();
          checkSelection(reference,0,2,'p80');
          await reply(reference);
          await click('.qr-row .qr-pick:not(:disabled)');
          const selection=await request();
          checkSelection(selection,1,2,'p80');
          await reply(selection);
          await click('.qr-return');
          assert.match(await text('.qr-hero'),en?/Plans differ/:/套餐不同/);
          await click('.qr-swap');
          const swapped=await request();
          checkSelection(swapped,2,1,'p80');
          await reply(swapped);
          await click('.qr-reload');
          const reload=await request(),shifted=[cycle(-14,0,1,null,18),...rows];
          assert.notEqual(reload.scan,swapped.scan);
          await reply(reload,shifted);
          const restored=await request();
          checkSelection(restored,3,2,'p80');
          assert.equal(restored.scan,reload.scan);
          assert.equal(restored.seq,reload.seq+1);
          await reply(restored,shifted);
          assert.deepEqual(await request(),restored,'reselection must settle without a request loop');
          await click('.hub-dismiss');
        }
        try {
          await page(well+'.dataset.composerPlacement="home"');
          const home=await widget.pulse();
          assert.equal(home.id,null);
          await click.openHub();
          await click('.hub-quota');
          const blank=await current();
          assert(blank.home && blank.review && !blank.manual);
          assert(await send({...data,...blank.review,windows:[g]},blank.ticket,home.epoch));
          assert.deepEqual(await balances(),[62]);
          assert.match(await text('.pt-qd-updated'),en?/Default CLI account/:/CLI 默认账号/);
          assert.equal(await count('.qr-row'),2);
          assert(!await transfer(data));
          await click('.qr-requests');
          const drill=await widget.pulse();
          assert(!drill.quotaRequest && drill.requests?.scope==='device');
          assert.deepEqual(drill.requests.query.cycle,{ticket:blank.ticket,scan:blank.review.scan,seq:blank.review.seq,left:0});
          assert.deepEqual(drill.requestCycle,drill.requests.query.cycle);
          assert.doesNotMatch(JSON.stringify(drill.requests),/Alpha|PRIVATE/);
          if(drill.feature)assert(await widget.deliverFeature(drill));
          const summary={...metric,agentTotal:0,agentCount:0,agentPriced:0,agentUSD:0,uncached:metric.input-metric.cached};
          const report={at:new Date(seen).toISOString(),total:13,rows:[{...summary,chat:1,at:new Date(seen-500).toISOString(),
            first:new Date(seen-hour).toISOString(),model:'verified-demo'}],analysis:{cycle:range(-10),mode:'chat',
              summary,page:0,length:1,projects:[],sections:[]}};
          const reply=data=>widget.requestReport(drill.generation,drill.epoch,drill.requests.ticket,data);
          assert(await reply(report));
          assert.match(await text('.rq-status'),en?/Cycle usage 0% → 95%.*verified account/:/周期已用额度 0% → 95%.*已核实账号/);
          assert.doesNotMatch(await text('.rq-status'),/multiple accounts|多个账号/);
          assert(await page(q('.rq-period')+'.disabled'));
          assert(await page(q('.rq-thread')+'.disabled'));
          assert.match(await text('.dg-requests'),/verified-demo/);
          assert(await reply({cycleExpired:true,rows:[]}));
          assert.doesNotMatch(await text('.dg-requests'),/verified-demo/);
          assert.match(await text('.rq-status'),en?/Review unavailable/:/复盘范围已失效/);
          assert(!await reply(report),'cannot restore the expired scope');
          await click('.hub-return');
          const returned=await current();
          assert(returned);
          assert(await send({...data,...returned.review,windows:[g]},returned.ticket,home.epoch));
          await click('.qr-reload');
          const single=(await current()).review;
          assert(await send({...data,...single,left:0,right:0,windows:[g],
            rows:[{...data.rows[0],sparse:true,all:{...metric,priced:0,usd:null}}],other:[]},
            returned.ticket,home.epoch));
          assert.equal(await count('.qr-row'),1);
          assert(await visible('.qr-hero')&&!await visible('.qr-right')&&!await visible('.qr-swap'));
          assert.doesNotMatch(await text('.dg-review'),/NaN|Infinity|undefined/);
          await click('.hub-dismiss');
          assert(!(await widget.pulse()).requestCycle);
        } finally {await page('delete '+well+'.dataset.composerPlacement');}
        await resize(1180,900);
      }
    } finally {
      await page(well+'.style.color='+JSON.stringify(color));
    }
    ok('quota local midnight, missing days, bilingual focus and exact axis alignment at 264/265/266px in both themes');
    ok('review loads on demand, retries, reuses code and rejects stale edits and reports in both languages');
    ok('review stays in scope through matched time and quota comparisons, draft edits, navigation and cycle insertion');
  } finally {
    widget.config=saved;
    await widget.remove();
    if(!hadRail) await page(app+'.querySelector("#pt-test-rail")?.remove()');
    await resize(...original);
  }
}
