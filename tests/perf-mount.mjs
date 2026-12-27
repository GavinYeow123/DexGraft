// Reuse the offline fixture and the same target and port-owner checks as browser.mjs.
// Only the test object gets a fixture guard. The production URL gate stays intact.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {connect,delay,listPages,socketURL,IsolatedWidget,readAssets} from '../src/bridge.mjs';

export async function withOfflineFixture(dir,run) {
  const bin=['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  assert(bin,'NO_TEST_BROWSER');
  const fixture=new URL('./fixture.html',import.meta.url).href;
  const browser=spawn(bin,['--headless=new','--no-first-run','--no-default-browser-check',
    '--disable-sync','--disable-background-networking','--disable-extensions','--disable-component-update',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost','--disable-gpu',
    '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+dir,
    '--window-size=900,510',fixture],{windowsHide:true,stdio:'ignore'});
  const closed=once(browser,'exit').catch(()=>{});
  let conn,verified=false;
  try {
    let port;
    for(let i=0;i<100;i++) {
      try {port=Number((await readFile(join(dir,'DevToolsActivePort'),'utf8')).split('\n')[0]);if(port) break;} catch {}
      if(browser.exitCode!==null) throw Error('BROWSER_EXIT');
      await delay(100);
    }
    assert(Number.isInteger(port) && port>=1024 && port<=65535 && browser.pid>0);
    const verify='$t=@(Get-NetTCPConnection -State Listen -LocalPort '+port+
      '); if($t.Count -eq 1 -and $t[0].LocalAddress -eq "127.0.0.1" -and $t[0].OwningProcess -eq '+browser.pid+'){ "OK" }';
    assert.equal(execFileSync(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile','-NonInteractive','-Command',verify],{windowsHide:true,encoding:'utf8',timeout:18000}).trim(),'OK');
    let target;
    for(let i=0;i<30;i++) {
      target=(await listPages(port)).find(t=>t.type==='page' && t.url===fixture);
      if(target) break;
      await delay(100);
    }
    assert(target,'No exact local fixture target');
    conn=await connect(socketURL(target,port));
    const page=async expression=>(await conn.send('Runtime.evaluate',{expression,returnByValue:true})).result.value;
    assert.equal(await page('location.href'),fixture);
    verified=true;
    const {product}=await conn.send('Browser.getVersion');
    await run({conn,page,fixture,verifyTarget:async()=>{
      assert.equal(browser.exitCode,null);
      const verifyOwner=()=>assert.equal(execFileSync(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
        ['-NoProfile','-NonInteractive','-Command',verify],{windowsHide:true,encoding:'utf8',timeout:18000}).trim(),'OK');
      verifyOwner();
      const pages=(await listPages(port)).filter(t=>t.type==='page' && t.url===fixture);
      assert.equal(pages.length,1);
      assert.equal(socketURL(pages[0],port),conn.endpoint);
      verifyOwner();
      assert.equal(await page('location.href'),fixture);
    }});
    return {product,fixture:'fixture.html'};
  } finally {
    if(verified && conn?.open && browser.exitCode===null) await conn.send('Browser.close').catch(()=>{});
    conn?.close();
    if(browser.exitCode===null) await Promise.race([closed,delay(1800)]);
    if(browser.exitCode===null) {browser.kill();await closed;}
  }
}

export async function fixtureWidget({conn,page,fixture},reload,Widget=IsolatedWidget) {
  if(reload) {
    const previous=await page('performance.timeOrigin');
    await conn.send('Page.reload');
    let ready=false;
    for(let n=0;n<50 && !ready;n++) {
      await delay(30);
      ready=await page('performance.timeOrigin!=='+previous+' && document.readyState==="complete"').catch(()=>false);
    }
    assert(ready);
  }
  assert.equal(await page('location.href'),fixture);
  const w=new Widget(conn);
  w.mainDocument=async()=>{
    const {frameTree:{frame}}=await conn.send('Page.getFrameTree');
    assert.equal(frame.url,fixture);
    assert(!frame.parentId && frame.id && frame.loaderId);
    return {id:frame.id,loader:frame.loaderId};
  };
  w.document=await w.mainDocument();
  const world=await conn.send('Page.createIsolatedWorld',{frameId:w.document.id,worldName:'perf-fixture-only'});
  w.context=world.executionContextId;
  w.guard='self===top && location.href==='+JSON.stringify(fixture);
  assert.equal(await page('!!document.querySelector("[data-pt-stage-one]")'),false);
  return w;
}

export async function measureMount(dir,measure,runs) {
  return withOfflineFixture(dir,async fixture=>{
    for(let i=0;i<runs*2;i++) {
      const w=await fixtureWidget(fixture,i!==0);
      // Baseline mount() ignores its argument and reloads assets; the current
      // adapter explicitly passes the checked result for the first mount only.
      const preflight=i%2===1;
      await measure(preflight?'preflightAndMount':'firstMount',async()=>{
        const assets=preflight?await readAssets():undefined;
        assert(await w.mount(assets));
        assert((await w.pulse()).mounted);
      });
      assert(await w.remove());
    }
  });
}
