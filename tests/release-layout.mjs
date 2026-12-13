import assert from 'node:assert/strict';
import {ReleaseController} from '../src/runner.mjs';

// Inject normalized update reports directly into the synthetic fixture. This
// never connects to a repository or runs the install/rollback implementation.
export async function checkReleasePanel({widget,conn,page,panel,selector,click,ok}) {
  const root=sel=>panel+'.querySelector('+JSON.stringify(sel)+')';
  const label=()=>page(root('.pt-releases')+'.innerText');
  const request=async()=> (await widget.pulse()).release;
  const send=(data,ack=0)=>widget.releaseReport({
    current:'0.15.0',installed:'0.15.0',autoCheck:true,channel:'stable',...data
  },widget.generation,ack);
  await click('[data-module=updates]');
  const peek=await request();
  assert.equal(peek.action,'status');
  assert(await send({status:'unconfigured'},peek.ticket));
  assert.match(await label(),/更新源未配置/);
  assert.equal(await page(root('.pt-release-title strong')+'.textContent'),'DexGraft v1.0.0-beta.1');
  assert.equal(await page(root('.pt-release-current')+'.textContent'),'v0.15.0');
  assert.match(await label(),/运行中的适配器/);
  assert.match(await page(root('.safety .hint')+'.textContent'),/^DexGraft v1\.0\.0-beta\.1 · 适配器 v0\.15\.0 · /);
  await page(root('.pt-release-check')+'.click()');
  assert.equal(await request(),null);
  await click('.pt-release-check');
  const check=await request();
  assert.equal(check.action,'check');
  assert.deepEqual(await request(),check);
  assert(await send({status:'error',error:'NETWORK'},check.ticket));
  assert.match(await label(),/系统代理/);
  await click('.pt-release-check');
  const current=await request();
  const report={status:'available',available:true,latest:'0.16.0',notify:true,
    notes:'<em>only text</em>\nHello',previous:'0.14.0'};
  assert(await send(report,current.ticket));
  assert.equal(await page(selector+'.querySelectorAll("[data-pt-release-dot]").length'),1);
  await click('.pt-release-notes summary');
  assert.match(await label(),/<em>only text<\/em>/);
  assert.equal(await page(root('.pt-release-notes em')),null);
  await click('.pt-release-download');
  const save=await request();
  assert.equal(save.action,'download');
  assert(await send({...report,busy:'download',received:49,total:100}));
  assert.match(await label(),/49%/);
  const ready={...report,status:'downloaded',downloaded:'0.16.0'};
  assert(await send(ready,save.ticket));
  await click('.pt-release-install');
  assert.equal(await request(),null);
  await click('.pt-release-no');
  assert.equal(await request(),null);
  await click('.pt-release-rollback');
  assert.equal(await request(),null);
  await click('.pt-release-yes');
  const restore=await request();
  assert.equal(restore.action,'rollback');
  assert(await send({...ready,pending:'0.14.0'},restore.ticket));
  assert.match(await label(),/完全退出客户端和托盘/);
  assert.equal(await page(selector+'.querySelectorAll("[data-pt-release-dot]").length'),0);
  assert(await send(ready));
  await click('.pt-release-install');
  await click('.pt-release-yes');
  const install=await request();
  assert.equal(install.action,'install');
  assert(await send({...ready,pending:'0.16.0',installed:'0.16.0'},install.ticket));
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
  assert(await send({...report,ignored:'0.16.0',notify:false},ignore.ticket));
  assert.match(await label(),/已忽略/);
  await click('.pt-release-autoCheck');
  const toggle=await request();
  assert.equal(toggle.action,'autoCheck');
  assert.equal(toggle.value,false);
  assert(await send({status:'idle',autoCheck:false},toggle.ticket));
  assert(!await page(root('.pt-release-autoCheck')+'.checked'));
  assert(await page('(()=>{const p='+root('.panel')+';return p.scrollWidth<=p.clientWidth+1})()'));
  ok('release controls, red dot, offline, safe notes, progress, restart, confirmations and deferrals');
  // Real renderer <-> controller with a synthetic local service. No file, host
  // or network access. Version choices must originate at the service boundary.
  const calls=[];
  let service={...report,channel:'stable',autoCheck:true,installed:'0.15.0'};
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
}
