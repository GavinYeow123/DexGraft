import test from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {mkdtemp,realpath,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {connect,IsolatedWidget,delay} from '../src/bridge.mjs';
import {defaults} from '../src/settings.mjs';
import {optedIn} from './privacy-fixture.mjs';
import {withOfflineFixture} from './perf-mount.mjs';

const config={settings:defaults,privacy:optedIn};
const fixtureURL=new URL('./fixture.html',import.meta.url).href;
const guard='self===top && location.href==='+JSON.stringify(fixtureURL);
if(process.argv[2]==='fixture-peer' && process.send){
  process.on('disconnect',()=>process.exit(1));
  const [m]=await once(process,'message');
  const conn=await connect(m.endpoint);
  const peer=Object.assign(new IsolatedWidget(conn,config),{context:m.context,guard,generation:m.generation});
  assert.equal(await peer.evaluate('globalThis.fixtureToken'),m.token);
  assert.equal((await peer.pulse()).generation,m.generation);
  process.send('ready');
  const [go]=await once(process,'message');
  assert.equal(go,'go');
  assert(await peer.mount(undefined,null,optedIn,true));
  assert.equal((await peer.pulse()).generation,m.generation+1);
  process.send('mounted');
  const [end]=await once(process,'message');
  if(end==='crash')process.exit(7);
  assert.equal(end,'finish');
  assert(await peer.remove());
  conn.close();
  process.exit(0);
}else test('two Node processes switch the same isolated window, recover after peer loss and preserve streaming and draft',
  {skip:process.platform!=='win32',timeout:60000},async t=>{
    const dir=await mkdtemp(join(await realpath(tmpdir()),'dg-transfer-'));
    t.after(()=>rm(dir,{recursive:true,maxRetries:5}));
    await withOfflineFixture(dir,async({conn,page,fixture,verifyTarget})=>{
      assert.equal(fixture,fixtureURL);
      const {frameTree:{frame}}=await conn.send('Page.getFrameTree');
      const world=await conn.send('Page.createIsolatedWorld',{frameId:frame.id,worldName:'dg-transfer-fixture'});
      const owner=Object.assign(new IsolatedWidget(conn,config),{context:world.executionContextId,guard});
      assert(await owner.mount());
      const token=randomUUID();
      await owner.evaluate('globalThis.fixtureToken='+JSON.stringify(token));
      const draft='document.querySelector("[contenteditable]")';
      const origin=await page('performance.timeOrigin');
      await page(draft+'.textContent="draft";'+draft+'.focus();window.stream=0;setInterval(()=>document.querySelector("main p").textContent=String(++stream),20)');
      for(const end of ['crash','finish']){
        await verifyTarget();
        const child=fork(new URL(import.meta.url),['fixture-peer'],{execArgv:[],windowsHide:true,stdio:['ignore','ignore','inherit','ipc']});
        const exit=once(child,'exit');
        const reply=async(data,expected)=>{
          const got=once(child,'message');
          child.send(data);
          assert.equal((await Promise.race([got,exit]))[0],expected);
        };
        try{
          const count=await page('stream');
          await reply({endpoint:conn.endpoint,context:owner.context,generation:owner.generation,token},'ready');
          assert((await owner.pulse()).mounted);
          await reply('go','mounted');
          await delay(120);
          assert.equal(await page('performance.timeOrigin'),origin);
          assert.equal(await page(draft+'.textContent'),'draft');
          assert(await page('document.activeElement==='+draft));
          assert(await page('stream')>count);
          assert.equal(await page('document.querySelectorAll("[data-pt-stage-one]").length'),1);
          child.send(end);
          assert.equal((await exit)[0],end==='crash'?7:0);
          if(end==='crash'){
            assert(await owner.mount());
            assert((await owner.pulse()).mounted);
          }
        } finally {if(child.exitCode===null)child.kill();await exit;}
      }
      assert.equal(await page('document.querySelectorAll("[data-pt-stage-one]").length'),0);
    });
  });
