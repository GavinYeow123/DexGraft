import assert from 'node:assert/strict';
import {ReleaseController} from '../src/runner.mjs';
import {PRODUCT_VERSION,VERSION} from '../src/settings.mjs';

// Inject normalized update reports directly into the synthetic fixture. This
// never connects to a repository or runs the install/rollback implementation.
export async function checkReleasePanel({widget,conn,page,panel,selector,clickRail,click,ok}) {
  const root=sel=>panel+'.querySelector('+JSON.stringify(sel)+')';
  const label=()=>page(root('.pt-releases')+'.innerText');
  const request=async()=> (await widget.pulse()).release;
  const send=(data,ack=0,revision)=>widget.releaseReport({
    current:PRODUCT_VERSION,installed:PRODUCT_VERSION,adapterCurrent:VERSION,adapterInstalled:VERSION,
    distribution:'setup',autoCheck:true,channel:'stable',...data
  },widget.generation,ack,revision);
  // A background report must not take over the current page or initiate a scan.
  const nextMinor=version=>{
    const [major,minor]=version.split('.').map(Number);
    return major+'.'+(minor+1)+'.0';
  };
  const latest=nextMinor(PRODUCT_VERSION);
  const advertised={status:'available',available:true,latest,notify:true,kind:'adapter'};
  assert(await send(advertised));
  assert(await page(root('.prefs [name=enabled]')+'.checkVisibility()'));
  assert.equal(await request(),null);
  assert.equal(await page(selector+'.querySelector("[data-pt-release-dot]").textContent'),'有更新');
  await click('.hub-dismiss');
  await page(selector+'.click()');
  assert.equal(await page(selector+'.getAttribute("aria-expanded")'),'false','synthetic rail click rejected');
  await clickRail();
  const direct=async()=>{
    assert(await page(root('.pt-releases')+'.checkVisibility()'));
    assert(await page(panel+'.activeElement==='+root('[data-module=updates]')));
    assert.equal(await page(root('.panel')+'.dataset.hub'),'settings');
    assert.equal(await page(selector+'.getAttribute("aria-expanded")'),'true');
    const p=await widget.pulse();
    assert.equal(p.overview,null);
    assert.equal(p.release.action,'refresh','trusted rail navigation refreshes updates');
    return p.release;
  };
  const opened=await direct();
  assert(await send(advertised,opened.ticket));
  await click('[data-module=common]');
  await page(selector+'.focus()');
  for(const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
    {type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,...(type==='keyDown'?{text:'\r'}:{})});
  const peek=await direct();
  ok('update badge links directly to updates by mouse or keyboard without opening overview');
  assert.equal(peek.action,'refresh');
  assert(await send({status:'unconfigured'},peek.ticket));
  assert.match(await label(),/更新源未配置/);
  assert(await page(root('.pt-release-check')+'.disabled'));
  assert(await page(root('.pt-release-autoUpdate')+'.disabled'));
  assert.equal(await page(root('.pt-release-title strong')+'.textContent'),'DexGraft v'+PRODUCT_VERSION);
  assert.equal(await page(root('.pt-release-distribution')+'.textContent'),'安装版');
  assert.equal(await page(root('.pt-release-technical')+'.open'),false);
  await click('.pt-release-technical summary');
  assert.equal(await page(root('.pt-release-adapterCurrent')+'.textContent'),'v'+VERSION);
  assert.match(await label(),/运行中的适配器/);
  await click('.pt-release-technical summary');
  assert((await page(root('.safety .hint')+'.textContent')).startsWith('DexGraft v'+PRODUCT_VERSION+' · 适配器 v'+VERSION+' · '));
  assert(await send({status:'idle'}));
  assert(!await page(root('.pt-release-check')+'.disabled'));
  await page(root('.pt-release-check')+'.click()');
  assert.equal(await request(),null);
  await click('.pt-release-check');
  const check=await request();
  assert.equal(check.action,'check');
  assert.deepEqual(await request(),check);
  assert(await send({status:'error',error:'NETWORK'},check.ticket));
  assert.match(await label(),/系统代理/);
  await send({status:'error',error:'UPDATE_HTTP_403'});
  assert.match(await label(),/拒绝了访问/);
  await send({status:'error',error:'UPDATE_HTTP_429'});
  assert.match(await label(),/过于频繁/);
  const now=Date.now();
  await send({status:'stale',checkedAt:new Date(now-86400000).toISOString(),failedAt:new Date(now).toISOString(),
    retryAt:new Date(now+1800000).toISOString()});
  assert.match(await label(),/上次检查失败/);
  assert.match(await label(),/自动重试/);
  assert.doesNotMatch(await label(),/已是最新版本/);
  for(const last of ['BOOT_FAILED','UNCONFIRMED_BOOT','BOOT_REVERTED']){
    await send({...advertised,notify:false,last,held:latest});
    assert.match(await label(),/已恢复上一版/);
    assert.match(await label(),/自动安装/);
  }
  assert(await send({status:'error',error:'NETWORK'}));
  await page(root('.pt-release-retry')+'.click()');
  assert.equal(await request(),null);
  await click('.pt-release-retry');
  const current=await request();
  assert.equal(current.action,'check');
  const report={...advertised,
    publishedAt:'2026-12-13T06:10:00Z',adapterLatest:nextMinor(VERSION),notes:'## Test\n- **One**\n• Two\n### Subtitle\n<em>only text</em>\nHello',previous:'1.0.0-beta.1'};
  assert(await send({...report,manualOnly:true,kind:'',previous:''},current.ticket));
  assert.match(await label(),/需手动更新/);
  assert((await page(root('.pt-release-message')+'.textContent')).includes('v'+latest));
  assert(await page(root('.pt-release-download')+'.hidden'));
  assert.equal(await page(selector+'.querySelectorAll("[data-pt-release-dot]").length'),0);
  assert(await send({...report,distribution:'portable',kind:'full'}));
  assert.match(await label(),/便携版/);
  assert.match(await label(),/完整更新包/);
  assert.match(await label(),/发布于/);
  assert(await send(report));
  assert.match(await label(),/适配器增量包/);
  assert.equal(await page(root('.pt-release-latest')+'.textContent'),'v'+report.latest);
  assert.equal(await page(selector+'.querySelectorAll("[data-pt-release-dot]").length'),1);
  await click('.pt-release-notes summary');
  assert.match(await label(),/<em>only text<\/em>/);
  assert.equal(await page(root('.pt-release-notes em')),null);
  assert.equal(await page(root('.pt-release-notes h3')+'.textContent'),'Test');
  assert.equal(await page(root('.pt-release-notes h4')+'.textContent'),'Subtitle');
  assert.deepEqual(await page('[...'+root('.pt-release-notes')+'.querySelectorAll("ul li")].map(n=>n.textContent)'),['One','Two']);
  assert(await send({...report,notes:'## 中文\n- **已修复** [说明](https://example.org/)\n## English\n- Fixed'}));
  assert.match(await label(),/已修复 说明/);
  assert.doesNotMatch(await label(),/https:|\[说明\]|Fixed/);
  assert.equal(await page(root('.pt-release-notes a')),null);
  await click('.pt-release-download');
  const save=await request();
  assert.equal(save.action,'download');
  assert(await send({...report,busy:'download',received:49,total:100}));
  assert.match(await label(),/49%/);
  const ready={...report,status:'downloaded',downloaded:report.latest};
  assert(await send({...report,status:'error',error:'NETWORK'},save.ticket));
  await click('.pt-release-retry');
  const retry=await request();
  assert.equal(retry.action,'download');
  assert(await send(ready,retry.ticket));
  assert.match(await label(),/自动应用，无需重启 Codex/);
  assert.equal(await page(selector+'.querySelector("[data-pt-release-dot]").textContent'),'有更新');
  await click('.pt-release-install');
  assert.match(await label(),/无需重启 Codex/);
  assert.match(await page(root('.pt-release-countdown')+'.textContent'),/剩余 \d+ 秒/);
  for(const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
    {type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  assert(await page(root('.pt-release-confirmation')+'.hidden'));
  assert(await page(panel+'.activeElement==='+root('.pt-release-install')));
  await click('.pt-release-install');
  const clock='globalThis.__releaseClock',pulse='globalThis.__codexPowertoolsStage1.pulse().alive';
  async function expireConfirmation(){
    try {
      assert(await widget.evaluate(`(${clock}=Date.now,Date.now=()=>${clock}()+61000,${pulse})`));
      for (let i=0;i<40 && !(await page(root('.pt-release-confirmation')+'.hidden'));i++)
        await new Promise(resolve=>setTimeout(resolve,50));
      assert(await page(root('.pt-release-confirmation')+'.hidden'));
      assert.match(await label(),/确认已超时/);
      assert.equal(await request(),null);
    } finally {
      await widget.evaluate(`(Date.now=${clock},delete ${clock},${pulse})`);
    }
  }
  await expireConfirmation();
  ok('safe update retry, DOM notes, countdown expiry and Escape restore');
  await click('.pt-release-install');
  assert.equal(await request(),null);
  await click('.pt-release-no');
  assert.equal(await request(),null);
  await click('.pt-release-rollback');
  assert.doesNotMatch(await label(),/趣味思考偏好/);
  assert.equal(await request(),null);
  await click('.pt-release-yes');
  const restore=await request();
  assert.equal(restore.action,'rollback');
  assert(await send({...ready,status:'error',error:'BUSY'},restore.ticket));
  await click('.pt-release-retry');
  assert.equal(await request(),null,'retry must reconfirm rollback');
  assert(!await page(root('.pt-release-confirmation')+'.hidden'));
  await expireConfirmation();
  await click('.pt-release-retry');
  assert.equal(await request(),null,'expired rollback requires fresh confirmation');
  await click('.pt-release-yes');
  const repeated=await request();
  assert.equal(repeated.action,'rollback');
  assert(await send({...ready,pending:report.previous},repeated.ticket));
  assert.match(await label(),/完全退出客户端和托盘/);
  assert(await page(root('.pt-release-cancelInstall')+'.hidden'));
  assert.equal(await page(selector+'.querySelectorAll("[data-pt-release-dot]").length'),0);
  assert(await send(ready));
  await click('.pt-release-install');
  await click('.pt-release-yes');
  const install=await request();
  assert.equal(install.action,'install');
  assert(await send({...ready,pending:report.latest,installed:report.latest,livePending:true},install.ticket));
  assert.match(await label(),/等待应用/);
  assert.equal(await page(selector+'.querySelectorAll("[data-pt-release-dot]").length'),0);
  assert(await send({...ready,pending:report.latest,installed:report.latest,livePending:true,cancellable:true},install.ticket));
  assert(await page(root('.pt-release-cancelInstall')+'.checkVisibility()'));
  await page(root('.pt-release-cancelInstall')+'.click()');
  assert.equal(await request(),null);
  await click('.pt-release-cancelInstall');
  const cancel=await request();
  assert.equal(cancel.action,'cancelInstall');
  assert.equal(cancel.value,undefined);
  assert(await send({...ready,notify:false,last:'INSTALL_CANCELLED',held:report.latest},cancel.ticket));
  assert.match(await label(),/已取消本次安装，下载包已保留/);
  assert(await page(root('.pt-release-install')+'.checkVisibility()'));
  assert(await send({...ready,kind:'full',pending:report.latest,installed:report.latest,cancellable:true}));
  assert(await page(root('.pt-release-cancelInstall')+'.checkVisibility()'));
  assert.match(await label(),/等待重启/);
  assert(await send(report));
  await click('.pt-release-later');
  const later=await request();
  assert.equal(later.action,'later');
  assert(await send({...report,notify:false},later.ticket));
  assert.match(await label(),/已暂停本次版本提醒/);
  assert.equal(await page(selector+'.querySelectorAll("[data-pt-release-dot]").length'),0);
  await click('.pt-release-ignore');
  const ignore=await request();
  assert.equal(ignore.action,'ignore');
  assert(await send({...report,ignored:report.latest,notify:false},ignore.ticket));
  assert.match(await label(),/已忽略/);
  assert(!await page(root('.pt-release-autoUpdate')+'.checked'));
  await page(root('.pt-release-autoUpdate')+'.closest("label").click()');
  await page(root('.pt-release-autoCheck')+'.click()');
  await page(root('.pt-release-autoDownload')+'.closest("label").click()');
  assert.equal(await request(),null);
  await click('.pt-release-autoUpdate');
  const enable=await request();
  assert.equal(enable.action,'autoUpdate');
  assert.equal(enable.value,true);
  assert(await send({...report,autoDownload:true,autoInstall:true},enable.ticket));
  assert(await page(root('.pt-release-autoUpdate')+'.checked'));
  assert(await page(root('.pt-release-autoDownload')+'.checked'));
  await click('.pt-release-autoDownload');
  const auto=await request();
  assert.equal(auto.action,'autoDownload');
  assert.equal(auto.value,false);
  assert(await send({...report,autoDownload:false,autoInstall:true},auto.ticket));
  assert(!await page(root('.pt-release-autoUpdate')+'.checked'));
  await click('.pt-release-autoCheck');
  const toggle=await request();
  assert.equal(toggle.action,'autoCheck');
  assert.equal(toggle.value,false);
  assert.match(await label(),/正在保存/);
  assert(!await page(root('.save-state')+'.checkVisibility()'));
  assert(await send({status:'idle',autoCheck:false},toggle.ticket));
  assert(!await page(root('.pt-release-autoCheck')+'.checked'));
  assert(await page(root('.pt-release-autoDownload')+'.disabled'));
  assert(!await page(root('.pt-release-autoUpdate')+'.disabled'));
  assert.match(await label(),/需先开启自动检查/);
  assert.match(await label(),/更新设置已保存/);
  assert(await page('(()=>{const p='+root('.panel')+';return p.scrollWidth<=p.clientWidth+1})()'));
  await click('[data-module=common]');
  await click('[data-module=updates]');
  const offline=await request();
  assert.equal(offline.action,'status');
  assert(await send({status:'current',autoCheck:false},offline.ticket));
  await click('[data-module=common]');
  assert(await send({status:'idle',busy:'status',autoCheck:false}));
  await click('[data-module=updates]');
  const early=await request();
  assert.equal(early.action,'refresh');
  assert(await send({status:'error',error:'NETWORK'},early.ticket));
  await click('.pt-release-retry');
  const retryOpen=await request();
  assert.equal(retryOpen.action,'check');
  assert(await send({status:'current'},retryOpen.ticket));
  ok('release controls, rail badge, offline, safe notes, progress, restart, confirmations and deferrals');
  // Real renderer <-> controller with a synthetic local service. No file, host
  // or network access. Version choices must originate at the service boundary.
  const calls=[];
  let service={status:'current',latest:PRODUCT_VERSION,channel:'stable',autoCheck:true,
    installed:PRODUCT_VERSION,adapterInstalled:VERSION};
  const controller=new ReleaseController(async({action,value,expected,refreshOnOpen})=>{
    if (action==='auto' && refreshOnOpen) service={...service,...report};
    calls.push({action,value,expected});
    if (action==='channel') service={...service,channel:value};
    if (action==='download') service={...service,downloaded:service.latest};
    if (action==='install') service={...service,pending:service.downloaded,installed:service.downloaded};
    return service;
  },0);
  const pump=async()=>{
    await controller.step(widget,await widget.pulse(),100);
    await controller.job;
    await controller.step(widget,await widget.pulse(),200);
    assert.equal(await request(),null);
  };
  await pump();
  await click('[data-module=common]');
  await page(root('[data-module=updates]')+'.click()');
  assert.equal((await request()).action,'status');
  await pump();
  assert.match(await label(),/已是最新版本/);
  await click('[data-module=common]');
  await click('[data-module=updates]');
  const opening=await request();
  assert.equal(opening.action,'refresh');
  assert.deepEqual(await request(),opening);
  assert.match(await label(),/正在检查/);
  await pump();
  assert.match(await label(),/有新版本/);
  assert.equal(await page(root('.pt-release-latest')+'.textContent'),'v'+latest);
  await click('[data-module=updates]');
  assert.equal(await request(),null);
  ok('opening updates replaces cached current with a new version once, without a manual check');
  await page(root('.pt-release-channel')+'.focus()');
  for (const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
    {type,key:'End',code:'End',windowsVirtualKeyCode:35});
  await pump();
  assert.equal(calls.at(-1).value,'beta');
  assert.equal(await page(root('.pt-release-channel')+'.value'),'beta');
  await click('.pt-release-download');
  await pump();
  assert.equal(calls.at(-1).value,report.latest);
  await click('.pt-release-install');
  await click('.pt-release-yes');
  await pump();
  assert.equal(calls.at(-1).expected,report.latest);
  assert.match(await label(),/等待重启/);
  assert.deepEqual(calls.map(c=>c.action),['status','status','auto','channel','download','install']);
  ok('renderer and controller carry trusted channel changes, pin the displayed release and wait for cold start');
  await click('[data-module=thinking]');
  assert.equal((await widget.pulse()).settings.playfulThinking,true);
  await click('[name=playfulThinking]');
  await click('[data-module=updates]');
  const read=await request();
  assert(await send({status:'idle',previous:'1.0.0'},read.ticket,1000));
  await click('.pt-release-rollback');
  assert.match(await label(),/趣味思考偏好/);
  await click('.pt-release-no');
  assert.equal(await request(),null);
  await click('[data-module=thinking]');
  assert.equal((await widget.pulse()).settings.playfulThinking,false);
  await click('[name=playfulThinking]');
  assert.equal((await widget.pulse()).settings.playfulThinking,true);
  ok('rollback to 1.0.0 warns about the saved thinking opt-out without changing it');
  await click('[data-module=common]');
  await click('[name=agentLive]');
  const disabled=(await widget.pulse()).settings;
  assert(!disabled.agentLive && disabled.includeAgents && disabled.usage);
  await click('[data-module=updates]');
  assert(await send({status:'idle',previous:'1.1.0'},(await request()).ticket,1001));
  await click('.pt-release-rollback');
  assert.match(await label(),/子智能体实时状态/);
  await click('.pt-release-no');
  assert(await send({status:'idle',previous:'1.2.0'},0,1002));
  await click('.pt-release-rollback');
  const prompt=await page(root('.pt-release-confirmation p')+'.textContent');
  assert.match(prompt,/恢复至 1\.2\.0/);
  assert.doesNotMatch(prompt,/子智能体实时状态|趣味思考偏好/);
  await click('.pt-release-no');
  assert.equal(await request(),null);
  assert.equal((await widget.pulse()).settings.agentLive,false);
  await click('[data-module=common]');
  await click('[name=agentLive]');
  assert((await widget.pulse()).settings.agentLive);
  ok('independent status toggle preserves subagent access and warns about older preference readers');
  await click('[data-module=display]');
  await page(root('[name=accentTheme]')+'.focus()');
  for (const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',
    {type,key:'End',code:'End',windowsVirtualKeyCode:35});
  assert.equal((await widget.pulse()).settings.accentTheme,'violet');
  await click('[data-module=updates]');
  for(const [previous,basis,warn] of [['1.4.1',1003,true],['1.4.0',1004,true],['1.4.2',1005,false]]){
    assert(await send({status:'idle',previous},(await request())?.ticket||0,basis));
    await click('.pt-release-rollback');
    assert.equal((await page(root('.pt-release-confirmation p')+'.textContent')).includes('新版偏好文件'),warn);
    await click('.pt-release-no');
    assert.equal(await request(),null);
  }
  ok('custom UX warns on rollback to older maintenance tools');
  const live={...ready,pending:report.latest,installed:report.latest,livePending:true,cancellable:true};
  await send(ready,0,1006);
  await click('.pt-release-install');
  await click('.pt-release-yes');
  const ticket=(await request()).ticket;
  assert(await send(live,ticket,1007));
  const pref=(await widget.pulse()).dirty;
  assert(pref>0);
  assert((await widget.pulse()).panelOpen,'allow cancellation before folding');
  try {
    await widget.evaluate(`(${clock}=Date.now,Date.now=()=>${clock}()+4000,true)`);
    assert((await widget.pulse()).panelOpen,'wait for outstanding settings');
    await widget.settingsSaved(pref,true);
    const draft=root('.dg-limit-actions');
    await page(draft+'.setAttribute("data-dirty","")');
    assert((await widget.pulse()).panelOpen,'keep other settings drafts');
    await page(draft+'.removeAttribute("data-dirty")');
    assert(!(await widget.pulse()).panelOpen,'fold only the update panel');
    assert.equal(await page(selector+'.getAttribute("aria-expanded")'),'false');
    assert(await widget.liveFeedback(false));
    assert(await page('document.body.innerText.includes("下次增强启动时重试")'));
  } finally {
    await widget.evaluate(`(Date.now=${clock},delete ${clock},true)`);
  }
  await send(advertised,0,1008);
  await clickRail();
  const reopened=await direct();
  await send({...ready,pending:report.latest,kind:'full'},reopened.ticket,1009);
  assert((await widget.pulse()).panelOpen);
  await click('[data-module=common]');
  await send(live,0,1010);
  assert((await widget.pulse()).panelOpen);
  try {
    await widget.evaluate(`(${clock}=Date.now,Date.now=()=>${clock}()+4000,true)`);
    assert((await widget.pulse()).panelOpen,'background update must not close another page');
  } finally {
    await widget.evaluate(`(Date.now=${clock},delete ${clock},true)`);
  }
  ok('live install folds after save, protects drafts and keeps full packages on the cold path');
  await click('[data-module=updates]');
  const native={...ready,kind:'full',nativePending:true};
  await send(native,(await request()).ticket,1011);
  await click('.pt-release-install');
  assert.match(await label(),/无需重启 Codex/);
  await click('.pt-release-yes');
  await send({...native,pending:report.latest,livePending:true},(await request()).ticket,1012);
  assert((await widget.pulse()).panelOpen);
  try {
    await widget.evaluate(`(${clock}=Date.now,Date.now=()=>${clock}()+4000,true)`);
    assert(!(await widget.pulse()).panelOpen);
  } finally {
    await widget.evaluate(`(Date.now=${clock},delete ${clock},true)`);
  }
  await send(advertised,0,1013);
  await clickRail();
  await send(advertised,(await direct()).ticket,1014);
  ok('compatible signed native update folds without a desktop restart');
}
