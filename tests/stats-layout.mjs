import assert from 'node:assert/strict';
import {readFile,mkdir,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {sampleLog} from './insights-layout.mjs';
import {delay} from '../src/bridge.mjs';
import {summarize} from '../src/local-stats.mjs';

export async function checkStats({widget,conn,page,click,ok,resize,snap,q,ids,app,measure,checkRows,dir}) {
  const [a,b]=ids;
  const folder=join(dir,'stats-test');
  await mkdir(folder);
  await conn.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:folder});
  const l=sampleLog(a);
  const get=(selector,field='textContent')=>page(q(selector)+'.'+field);
  const push=async (source=l)=>{
    const p=await widget.pulse();
    assert.equal(p.id,a);
    const s=source.view(p.statsQuery);
    assert(await widget.update(a,s,p.settings,p.epoch));
    await delay(110);
    return s.localStats;
  };
  const key=async(key,code)=>{
    for (const type of ['keyDown','keyUp']) await conn.send('Input.dispatchKeyEvent',{type,key,code:key===' '?'Space':key,windowsVirtualKeyCode:code,
      ...(type==='keyDown' && key==='Enter'?{text:'\r'}:{})});
  };
  const choose=async (name,keyName='ArrowDown')=>{
    await page(q('[data-stat='+name+']')+'.focus()');
    await key(keyName,keyName==='End'?35:40);
    return await push();
  };
  const readout=()=>get('.pt-stats','innerText');
  const preview=()=>get('.pt-preview textarea','value');
  async function expand(cls) {
    if (!await get(cls,'open')) await click(cls+' > summary');
  }
  async function download(format) {
    await expand('.pt-export-menu');
    await click('.pt-'+format);
  }
  const fit=async()=>{
    const p=q('.panel');
    assert(await page(p+'.scrollWidth<='+p+'.clientWidth+1'));
    const r=await measure();
    checkRows(r);assert(r.panelFits);
    assert.equal(await get('.panel','dataset.hub'),'stats');
  };
  await resize(1180,940);
  await push();await click('.entry');
  assert.deepEqual((await measure()).hits,[true,true,true]);
  await click.openHub();await click('.hub-stats');
  const d=await push();
  assert.equal(d.total.count,18);
  assert.equal(d.total.samples,16);
  assert.equal(d.total.compactions,2);
  assert.match(await readout(),/唯一响应/);
  assert.match(await readout(),/命中/);
  assert.doesNotMatch(await readout(),/private-|response_id/);
  assert.equal(await page(q('.pt-trend')+'.childElementCount'),18);
  await conn.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:18,y:16});
  await delay(60);await fit();await snap('statistics-060');
  ok('P1 current session daily chart, full count and split model speeds on real parsed records');
  const choice='.pt-breakdown > button';
  assert.equal(await page(q('.pt-breakdown')+'.querySelectorAll("button").length'),d.groups.length);
  const first=d.groups[0];
  assert.match(await get(choice,'getAttribute("aria-label")'),/响应 .*输出 .*命中率/);
  await page(q(choice)+'.click()');
  assert.equal((await widget.pulse()).statsQuery.model,'');
  await page(q(choice)+'.focus()');
  await key('Enter',13);
  const chosen=await push();
  assert.equal(chosen.query.model,first.model);
  assert.equal(chosen.query.effort,first.effort);
  assert.equal(await get(choice,'getAttribute("aria-pressed")'),'true');
  await page(q(choice)+'.focus()');
  await key(' ',32);
  const cleared=await push();
  assert.equal(cleared.query.model,'');
  assert.equal(cleared.query.effort,'');
  ok('model rows use native keyboard buttons with spoken values and trusted activation');
  for(const [grain,n] of [['week',3],['month',2],['day',18]]){
    await click('.pt-'+grain);
    const data=await push();
    assert.equal(data.periods.length,n);
    assert.equal(data.periods.reduce((sum,g)=>sum+g.output,0),d.total.output);
    assert.equal(await page(q('.pt-trend')+'.childElementCount'),n);
  }
  ok('P1 weekly Monday and natural month totals equal daily totals after repeated UI switches');
  assert(!await get('.pt-filter-menu','open'));
  assert(!await get('.pt-export-menu','open'));
  assert(!await get('.pt-stat-info','open'));
  assert.equal(await get('.hub-home'),'← 返回概览');
  assert(await page(q('.model-cache-tab')+'===null'));
  await expand('.pt-filter-menu');
  let filtered=await choose('model');
  assert.equal(filtered.query.model,'gpt-alpha');assert.equal(filtered.total.count,4);
  assert.equal(filtered.total.compactions,null);assert(filtered.total.rate>0);
  filtered=await choose('effort');assert.equal(filtered.query.effort,'high');
  filtered=await choose('project');assert.equal(filtered.query.project,'current');
  assert.equal(filtered.total.count,2);
  await click('.pt-filter-menu > summary');
  assert(!await get('.pt-filter-menu','open'));
  assert.match(await get('.pt-filter-menu > summary'),/gpt-alpha.*high.*当前目录/);
  assert(await page(q('.pt-clear')+'.checkVisibility()'));
  await expand('.pt-stat-info');
  assert.match(await readout(),/不能归属/);
  assert.match(await readout(),/Token 合计/);
  assert.match(await readout(),/缓存写入/);
  assert.match(await readout(),/可比输入加权/);
  ok('single stats navigation keeps applied filters and clear visible when collapsed, details cover filtered usage and attribution');
  await download('json');
  const frozen=await preview();
  assert.equal(JSON.parse(frozen).统计[0].响应数,2);
  assert.doesNotMatch(frozen,/private-|usage|response_id|thread_id|cwd|windows/);
  assert.match(await readout(),/中文字段/);
  await snap('preview-060');
  const newer=sampleLog(a);
  newer.apply({type:'compacted',timestamp:'2026-12-12T05:00:00Z',payload:{compaction_response_id:'private-response-15'}});
  assert.equal((await push(newer)).total.count,1);
  assert.equal(await preview(),frozen);
  await click('.pt-cancel');
  assert.deepEqual(await readdir(folder),[]);
  await push();
  ok('P1 trusted model, effort and directory filters, frozen JSON preview, late retraction and cancel without a file');
  async function confirmDownload(f,destination) {
    await download(f);
    const text=await preview();
    await page(q('.pt-confirm')+'.click()');
    assert(!(await readdir(destination)).some(name=>name.endsWith('.'+f)));
    await click('.pt-confirm');
    let path;
    for (let n=0;n<60;n++) {
      const name=(await readdir(destination)).find(x=>x.endsWith('.'+f));
      if (name) { path=join(destination,name);break; }
      await delay(50);
    }
    assert(path,'no '+f+' download');
    const actual=await readFile(path,'utf8');
    // A textarea exposes normalized LF. The frozen CSV bytes use CRLF and a BOM.
    assert.equal(actual,f==='csv'?text.replaceAll('\n','\r\n'):text);
    return actual;
  }
  for(const f of ['json','csv']) {
    const actual=await confirmDownload(f,folder);
    if (f==='csv') assert(actual.startsWith('\ufeff') && actual.includes('整轮均速'));
    else assert.deepEqual(JSON.parse(actual),JSON.parse(frozen));
    await click('.pt-cancel');
    ok('P1 '+f.toUpperCase()+' confirmed browser download in disposable profile matches frozen preview bytes');
  }
  await expand('.pt-filter-menu');
  await choose('model','End');
  const empty=await push();
  assert.equal(empty.total.count,0);
  await download('json');
  assert.equal(JSON.parse(await preview()).统计[0].响应数,0);
  await click('.pt-cancel');await click('.pt-clear');
  assert.equal((await push()).total.count,18);
  await expand('.pt-filter-menu');
  await page(q('[data-stat=from]')+'.value="2026-11-26"');
  await page(q('[data-stat=from]')+'.focus()');
  await key('ArrowUp',38);
  await key('Tab',9);
  const p=await widget.pulse();
  assert(p.statsQuery.from);
  const ranged=await push();
  assert.equal(ranged.query.from,p.statsQuery.from);
  await click('.pt-clear');await push();
  ok('P1 empty export and date input, clear restores all response rows');
  await page(app+'.querySelector(".well").style.zoom="1.1"');
  await page(app+'.style.setProperty("--rail","0px")');
  await page(app+'.querySelector("aside").style.visibility="hidden"');
  await resize(443,890,2);await widget.pulse();await fit();
  const agents=agentStatus=>({view(query) {
    const snapshot=l.view(query),extra=l.analysis.responses.slice(0,2).map((r,i)=>({...r,agent:'private-'+i,project:'unknown'}));
    const analysis={...l.analysis,agentStatus,responses:[...l.analysis.responses,...extra]};
    const localStats=summarize(analysis,l.modules,query);
    const cost={count:1,priced:1,usd:.25};
    return {...snapshot,localStats,pricing:{fx:7,detailPrimary:{count:18,priced:18,usd:1},
      detailAgents:[cost,cost],detailDescendants:{count:2,priced:2,usd:.5}}};
  }});
  await push(agents('pending'));
  assert.equal(await page(q('.pt-export-menu')+'===null'),true);
  assert.match(await readout(),/正在核对子智能体/);
  const combined=await push(agents('partial'));
  assert.equal(combined.total.count,20);
  assert.match(await readout(),/记录不完整/);
  await expand('.pt-agent-usage');await fit();
  assert.match(await readout(),/子智能体 2/);
  assert.doesNotMatch(await readout(),/private-/);
  await download('json');
  const split=JSON.parse(await preview());
  assert.equal(split.子智能体数,2);
  assert.equal(split.统计.at(-1)['API 估算（USD）'],.25);
  assert.doesNotMatch(await preview(),/private-/);
  await click('.pt-cancel');await push();
  ok('agent details at 110% zoom hide pending exports and retain anonymous, priced subtotals for partial data');
  await page(app+'.style.removeProperty("--rail")');
  await page(app+'.querySelector("aside").style.removeProperty("visibility")');
  await resize(1160,940);
  await page(app+'.querySelector(".well").style.removeProperty("zoom")');
  await expand('.pt-filter-menu');await choose('model');await download('csv');
  const old=await widget.pulse();
  await page('(()=>{const pin='+app+'.querySelector(".well");for(const v of '+JSON.stringify([b,a])+')pin.dataset.aboveComposerConversationId=v})()');
  await delay(150);
  assert((await widget.pulse()).epoch>old.epoch);
  assert(!await widget.update(a,l.view(old.statsQuery),old.settings,old.epoch));
  assert.equal(await get('.pt-stats'),'');
  await push();await click('.entry');await click.openHub();await click('.hub-stats');
  const again=await push();
  assert.equal(again.total.count,18);assert(!again.query.model);
  assert(!await page(q('.pt-preview')+'!==null'));
  ok('P1 narrow 110% at double density, same-batch A-B-A removes chart, filters and frozen download, rejects old epoch');
  await click('.hub-dismiss');
  assert.deepEqual((await measure()).hits,[true,true,true]);

  // Observe only this disposable isolated world. No real clipboard calls.
  const saved=widget.config,english=join(folder,'en');
  await mkdir(english);
  await conn.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:english});
  try {
    widget.config={...saved,privacy:{...saved.privacy,language:'en'}};
    await widget.mount();
    await push();await click.openHub();await click('.hub-stats');await push();
    assert(await widget.evaluate(`(()=>{
      const start=setTimeout,stop=clearTimeout,create=URL.createObjectURL,revoke=URL.revokeObjectURL;
      const urls=new Set(),timers=new Map();
      const probe=globalThis.exportProbe={
        state:()=>[urls.size,...timers.values()],
        restore:()=>{
          setTimeout=start;clearTimeout=stop;URL.createObjectURL=create;URL.revokeObjectURL=revoke;
          delete navigator.clipboard;delete globalThis.exportProbe;
        }
      };
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
        writeText:()=>probe.copied?new Promise(resolve=>{probe.resolve=resolve;}):Promise.resolve(probe.copied=true)
      }});
      URL.createObjectURL=blob=>{const url=create(blob);urls.add(url);return url;};
      URL.revokeObjectURL=url=>{urls.delete(url);revoke(url);};
      setTimeout=(fn,ms,...args)=>{
        const id=start(fn,ms,...args);
        if(ms===1500||ms===30000)timers.set(id,ms);
        return id;
      };
      clearTimeout=id=>{timers.delete(id);stop(id);};
      return Object.hasOwn(navigator,'clipboard');
    })()`));
    const json=await confirmDownload('json',english);
    assert.equal(JSON.parse(json).Statistics[0].Responses,18);
    assert.match(await readout(),/English fields/);
    await click('.pt-cancel');
    const csv=await confirmDownload('csv',english);
    assert.match(csv,/^\ufeff"Category","Period start"/);
    assert.doesNotMatch(json+csv,/[\u3400-\u9fff]|private-|response_id/);
    await click('.pt-copy-export');await click('.pt-copy-export');
    assert.deepEqual(await widget.evaluate('exportProbe.state()'),[2,30000,30000,1500]);
    assert(await widget.remove());
    await widget.evaluate('exportProbe.resolve()');
    assert.deepEqual(await widget.evaluate('exportProbe.state()'),[0]);
    ok('English confirmed downloads match previews and teardown releases Blob URLs and timers even after late copy completion');
  } finally {
    await widget.evaluate('globalThis.exportProbe?.restore()');
    widget.config=saved;
  }
}
