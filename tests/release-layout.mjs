import assert from 'node:assert/strict';
import {ReleaseController} from '../src/runner.mjs';
import {PRODUCT_VERSION,VERSION} from '../src/settings.mjs';

// Inject normalized update reports directly into the synthetic fixture. This
// never connects to a repository or runs the install/rollback implementation.
export async function checkReleasePanel({widget,conn,page,panel,selector,click,ok}) {
  const root=sel=>panel+'.querySelector('+JSON.stringify(sel)+')';
  const label=()=>page(root('.pt-releases')+'.innerText');
  const request=async()=> (await widget.pulse()).release;
  const send=(data,ack=0,revision)=>widget.releaseReport({
    current:PRODUCT_VERSION,installed:PRODUCT_VERSION,adapterCurrent:VERSION,adapterInstalled:VERSION,
    distribution:'setup',autoCheck:true,channel:'stable',...data
  },widget.generation,ack,revision);
  await click('[data-module=updates]');
  const peek=await request();
  assert.equal(peek.action,'status');
  assert(await send({status:'unconfigured'},peek.ticket));
  assert.match(await label(),/更新源未配置/);
  assert(await page(root('.pt-release-check')+'.disabled'));
  assert(await page(root('.pt-release-autoInstall')+'.disabled'));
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
  await page(root('.pt-release-retry')+'.click()');
  assert.equal(await request(),null);
  await click('.pt-release-retry');
  const current=await request();
  assert.equal(current.action,'check');
  const report={status:'available',available:true,latest:'1.2.0',notify:true,kind:'adapter',
    publishedAt:'2026-12-13T06:10:00Z',adapterLatest:'0.16.0',notes:'## Test\n- **One**\n• Two\n### Subtitle\n<em>only text</em>\nHello',previous:'1.0.0-beta.1'};
  assert(await send({...report,manualOnly:true,kind:'',previous:''},current.ticket));
  assert.match(await label(),/需手动更新/);
  assert.match(await page(root('.pt-release-message')+'.textContent'),/v1\.2\.0/);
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
  await click('.pt-release-install');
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
  assert.equal(await page(selector+'.querySelectorAll("[data-pt-release-dot]").length'),0);
  assert(await send(ready));
  await click('.pt-release-install');
  await click('.pt-release-yes');
  const install=await request();
  assert.equal(install.action,'install');
  assert(await send({...ready,pending:report.latest,installed:report.latest},install.ticket));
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
  assert(await page(root('.pt-release-autoInstall')+'.disabled'));
  await page(root('.pt-release-autoCheck')+'.click()');
  await page(root('.pt-release-autoDownload')+'.closest("label").click()');
  assert.equal(await request(),null);
  assert(await send({...report,autoDownload:true,autoInstall:true}));
  assert(!await page(root('.pt-release-autoInstall')+'.disabled'));
  await click('.pt-release-autoDownload');
  const auto=await request();
  assert.equal(auto.action,'autoDownload');
  assert.equal(auto.value,false);
  assert(await send({...report,autoDownload:false,autoInstall:true},auto.ticket));
  assert(await page(root('.pt-release-autoInstall')+'.disabled'));
  await click('.pt-release-autoCheck');
  const toggle=await request();
  assert.equal(toggle.action,'autoCheck');
  assert.equal(toggle.value,false);
  assert.match(await label(),/正在保存/);
  assert(!await page(root('.save-state')+'.checkVisibility()'));
  assert(await send({status:'idle',autoCheck:false},toggle.ticket));
  assert(!await page(root('.pt-release-autoCheck')+'.checked'));
  assert(await page(root('.pt-release-autoDownload')+'.disabled'));
  assert(await page(root('.pt-release-autoInstall')+'.disabled'));
  assert.match(await label(),/需先开启自动检查/);
  assert.match(await label(),/更新设置已保存/);
  assert(await page('(()=>{const p='+root('.panel')+';return p.scrollWidth<=p.clientWidth+1})()'));
  ok('release controls, red dot, offline, safe notes, progress, restart, confirmations and deferrals');
  // Real renderer <-> controller with a synthetic local service. No file, host
  // or network access. Version choices must originate at the service boundary.
  const calls=[];
  let service={...report,channel:'stable',autoCheck:true,installed:PRODUCT_VERSION,adapterInstalled:VERSION};
  const controller=new ReleaseController(async({action,value,expected})=>{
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
  assert.deepEqual(calls.map(c=>c.action),['status','channel','download','install']);
  ok('renderer and controller carry trusted channel changes, pin the displayed release and wait for cold start');
  await click('[data-module=thinking]');
  await click('[name=playfulThinking]');
  await click('[data-module=updates]');
  const read=await request();
  assert(await send({status:'idle',previous:'1.0.0'},read.ticket,1000));
  await click('.pt-release-rollback');
  assert.match(await label(),/趣味思考偏好/);
  await click('.pt-release-no');
  assert.equal(await request(),null);
  await click('[data-module=thinking]');
  await click('[name=playfulThinking]');
  ok('rollback to 1.0.0 warns only for custom thinking preferences without changing them');
}
