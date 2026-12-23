// Isolated Windows transfer with a real Node image, inert launchers, a local
// signed feed and an exact file:// fixture. No installed code or host probe.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,realpath,cp,copyFile,mkdir,readFile,writeFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {generateKeyPairSync,sign} from 'node:crypto';
import {fork,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {withOfflineFixture} from './perf-mount.mjs';
import {optedIn,grantFixture} from './privacy-fixture.mjs';
import {defaults,PRODUCT_VERSION,VERSION,NATIVE_BASE} from '../src/settings.mjs';
import {initialize,createLease,inspectLease,readState,releaseLease,fileDigest,checkLease} from '../src/version-store.mjs';
import {connect,IsolatedWidget,delay} from '../src/bridge.mjs';
import {applyNative} from '../src/native-transfer.mjs';

import {baseHash,splitProgram} from '../scripts/publish.mjs';
import {digest,packageName} from '../src/update-package.mjs';
import {readPayload} from '../src/product-release.mjs';

const fixture=new URL('./fixture.html',import.meta.url).href;
const oldVersion='0.0.3',oldProduct=PRODUCT_VERSION.split('.')[0]+'.0.0-alpha.4',oldNative='0.0.0.2';
const active=home=>join(home,'.runtime','active.lock');
const guard='self===top && location.href==='+JSON.stringify(fixture);
const text=path=>readFile(path,'utf8');
const read=async file=>JSON.parse(await text(file));
const target={product:PRODUCT_VERSION,version:VERSION,native:true};

async function oldReader(){
  const [request]=await once(process,'message');
  const home=process.cwd(),runtime=join(home,'.runtime');
  const {endpoint,key,context,document}=request;
  const conn=await connect(endpoint);
  const config={settings:defaults,privacy:optedIn};
  const widget=Object.assign(new IsolatedWidget(conn,config),{context,guard,document});
  widget.mainDocument=async()=>{
    const {frameTree:{frame}}=await conn.send('Page.getFrameTree');
    assert.equal(frame.url,fixture);
    return {id:frame.id,loader:frame.loaderId};
  };
  const mine=await createLease(active(home));
  const adapter={runtime,version:oldVersion,native:oldNative,product:oldProduct,config:async()=>config};
  const session={owner:123,created:123456,port:Number(new URL(endpoint).port),version:'test'};
  const issues=[];
  const run=()=>applyNative({adapter,widget,session,candidate:target,mine,key,diagnose:s=>issues.push(s),
    stopped:()=>false,verify:async()=>assert.deepEqual(await widget.mainDocument(),document)});
  try{
    assert(await widget.mount());
    // A rejected owner check in the new process must restore the old files,
    // reader, lease and renderer without terminating the fixture.
    session.created++;
    assert.equal(await run(),false);
    checkLease(active(home),mine);
    assert.equal((await readState(home)).active,oldVersion);
    assert.equal((await widget.pulse()).generation,widget.generation);
    assert.equal((await readdir(join(home,'online'))).includes('switch.json'),false);
    assert.equal(issues.pop(),'PEER_OWNER');
    session.created--;
    // A panel reopened during staging must not cause a blind mount.
    const evaluate=widget.evaluate.bind(widget);
    let busy=true;
    widget.evaluate=async expr=>busy && expr.includes('canApply')?false:evaluate(expr);
    assert.equal(await run(),false);
    assert.equal(issues.pop(),'PAGE_BUSY');
    assert.equal((await readState(home)).active,oldVersion);
    checkLease(active(home),mine);
    busy=false;
    // Simulate a lost successor after it takes the lease, before commit.
    await writeFile(join(runtime,'fixture-crash'),'');
    assert.equal(await run(),false);
    checkLease(active(home),mine);
    assert.equal((await readState(home)).active,oldVersion);
    assert.equal((await widget.pulse()).generation,widget.generation);
    assert.equal(await text(join(runtime,'fixture-crash')),'owned');
    await rm(join(runtime,'fixture-crash'));
    assert.equal(issues.pop(),'CLAIM');
    let blocked=2;
    widget.evaluate=async expr=>expr.includes('canApply') && blocked-->0?false:evaluate(expr);
    assert(await run());
    assert(blocked<0);
    assert.deepEqual(issues,[]);
    const peer=await inspectLease(active(home));
    assert.notEqual(peer.pid,process.pid);
    process.send({pid:peer.pid});
  }finally{
    conn.close();
    if((await inspectLease(active(home)))?.pid===process.pid)await releaseLease(mine);
    process.disconnect();
  }
}

if(process.argv[2]==='fixture-owner'&&process.send)await oldReader();
else test('native package reuses or downloads Node, transfers the writer and survives old process exit',
  {skip:process.platform!=='win32',timeout:120000},async t=>{
    const lab=await mkdtemp(join(await realpath(tmpdir()),'dg-native-'));
    const home=join(lab,'home'),runtime=join(home,'.runtime'),store=join(home,'online');
    const next=join(lab,'next'),sessions=join(lab,'empty','sessions'),profile=join(lab,'browser');
    t.after(()=>rm(lab,{recursive:true,maxRetries:6,retryDelay:300}));
    for(const dir of [sessions,profile,runtime,store])await mkdir(dir,{recursive:true});
    const {privateKey,publicKey}=generateKeyPairSync('ed25519');
    const key=publicKey.export({format:'pem',type:'spki'});
    const hash=await fileDigest(process.execPath);
    const image=join(store,'worker-'+hash+'.exe');
    await copyFile(process.execPath,image);
    assert.equal(await fileDigest(image),hash);
    for(const root of [next,home]){
      const current=root===next,version=current?VERSION:oldVersion;
      const src=join(root,'versions',version,'src');
      await cp(new URL('../src/',import.meta.url),src,{recursive:true});
      for(const path of ['bootstrap','licenses','runtime'])await mkdir(join(root,path));
      for(const file of ['Launcher.exe','Maintenance.exe','bootstrap/controller.mjs','bootstrap/version-store.mjs',
        'LICENSE','THIRD_PARTY_NOTICES.md','PRIVACY.md','START-HERE.txt','licenses/Node-LICENSE.txt',
        'licenses/Node-extra.txt','licenses/agy-powertools-LICENSE.txt'])await writeFile(join(root,file),'fixture '+version);
      await copyFile(process.execPath,join(root,'runtime','node.exe'));
      if(!current){
        const path=join(src,'settings.mjs');
        await writeFile(path,(await text(path)).replace("'"+VERSION+"'","'"+version+"'").replace(PRODUCT_VERSION,oldProduct).replace(NATIVE_BASE,oldNative));
      }
      // Home is a synthetic directory. The new reader may only see our
      // fixture URL, dummy identity, empty log root and offline preferences.
      const bridge=join(src,'bridge.mjs');
      await writeFile(bridge,(await text(bridge)).replace(/export function appURL\(value\) \{[\s\S]*?\n\}/,
        'export function appURL(value){return value==='+JSON.stringify(fixture)+';}'));
      await writeFile(join(src,'windows.ps1'),`param($Mode,$OwnerId,$Port)
        if($Mode -ne 'check' -or $OwnerId -ne 123){exit 2}
        '{"verified":true,"created":123456}'`);
      await writeFile(join(src,'release-source.mjs'),'export const RELEASE={};');
      const path=join(src,'native-transfer.mjs');
      await writeFile(path,(await text(path)).replace("process.send('owned');",
        "if(existsSync(join(runtime,'fixture-crash'))){(await import('node:fs')).writeFileSync(join(runtime,'fixture-crash'),'owned');process.exit(9);} process.send('owned');"));
      await initialize(root,version,current?NATIVE_BASE:oldNative);
    }
    await grantFixture(runtime);
    const script=fileURLToPath(new URL('../scripts/native-build.ps1',import.meta.url));
    execFileSync('pwsh',['-NoProfile','-NonInteractive','-Command',
      '. $env:LAB_SCRIPT; New-DexGraftArchive -Directory $env:LAB_TREE -Destination $env:LAB_ZIP'],
      {windowsHide:true,env:{...process.env,LAB_SCRIPT:script,LAB_TREE:next,LAB_ZIP:join(lab,'next.zip')}});
    const zip=await readFile(join(lab,'next.zip'));
    const {parts,runtime:node,components}=splitProgram(zip);
    const row=(name,b)=>({name,bytes:b.length,sha256:digest(b)});
    const prefix='DexGraft-'+PRODUCT_VERSION;
    const m={schema:1,product:'DexGraft/windows-x64',version:PRODUCT_VERSION,adapter:VERSION,native:NATIVE_BASE,
      baseHash:await baseHash(next),handoff:1,components,
      portable:row(prefix+'-Portable-x64.zip',zip),setup:row(prefix+'-Setup-x64.exe',Buffer.from('fixture')),
      incremental:row(packageName(VERSION),Buffer.from('fixture'))};
    const raw=Buffer.from(JSON.stringify(m));
    const assets=new Map([['dexgraft-release.json',raw],['dexgraft-release.sig',sign(null,raw,privateKey)],
      [components.core.name,parts],[components.runtime.name,node]]);
    const calls=[];
    const source={repo:'fixture/only',product:true,publicKey,fetcher:async url=>{
      const name=url.split('/').pop();
      if(name==='latest'||url.includes('per_page=')){
        const release={tag_name:'v'+PRODUCT_VERSION,prerelease:false,draft:false,
          assets:[...assets].map(([name,b])=>({name,state:'uploaded',size:b.length}))};
        return Response.json(name==='latest'?release:[release]);
      }
      calls.push(name);
      assert(assets.has(name));
      return new Response(assets.get(name));
    }};
    const {perform}=await import(pathToFileURL(join(home,'versions',oldVersion,'src','lifecycle.mjs')));
    const act=(action,value,expected)=>perform({runtime,action,value,expected,source});
    await act('channel','stable');
    await act('autoCheck',false);
    const bin=join(home,'runtime','node.exe');
    await writeFile(bin,'different old image');
    node[0]^=1;
    assert.equal((await act('download',PRODUCT_VERSION)).error,'UPDATE_DIGEST');
    node[0]^=1;
    assert.equal((await act('download',PRODUCT_VERSION)).nativePending,true);
    assert.equal(calls.at(-1),components.runtime.name);
    await readPayload(home,(await readState(home)).bundle,key,async({m})=>assert.equal(m.components.nodeHash,hash));
    await copyFile(process.execPath,bin);
    calls.length=0;
    assert.equal((await act('download',PRODUCT_VERSION)).nativePending,true);
    assert.deepEqual(calls.filter(n=>n.endsWith('.bin')),[components.core.name]);
    const result=await act('install',undefined,PRODUCT_VERSION);
    assert(result.nativeCandidate&&!result.hotCandidate);
    assert(!(await act('status')).nativeCandidate);
    const pending=await readState(home);
    await readPayload(home,pending.bundle,key,async({m})=>assert.equal(m.components.nodeHash,hash));
    await withOfflineFixture(profile,async({conn,page,verifyTarget})=>{
      await verifyTarget();
      const {frameTree:{frame}}=await conn.send('Page.getFrameTree');
      const world=await conn.send('Page.createIsolatedWorld',{frameId:frame.id,worldName:'dg-real-transfer'});
      const draft='document.querySelector("[contenteditable]")';
      const before=await page('performance.timeOrigin');
      await page(draft+'.textContent="before";'+draft+'.focus();window.stream=0;setInterval(()=>document.querySelector("main p").textContent=String(++stream),20)');
      const child=fork(new URL(import.meta.url),['fixture-owner'],{cwd:home,execPath:image,execArgv:[],
        windowsHide:true,stdio:['ignore','ignore','inherit','ipc'],
        env:{...process.env,CODEX_HOME:dirname(sessions),NODE_OPTIONS:'',NODE_PATH:'',CODEX_THREAD_ID:''}});
      const exit=once(child,'exit');
      const answer=once(child,'message');
      child.send({key,context:world.executionContextId,endpoint:conn.endpoint,document:{id:frame.id,loader:frame.loaderId}});
      try{
        const [{pid}]=await Promise.race([answer,exit]);
        assert.equal((await exit)[0],0);
        assert(pid);
        const count=await page('stream');
        for(let i=0;i<100&&(await readState(home)).testing;i++)await delay(100);
        const final=await readState(home);
        assert.equal(final.last,'BOOT_OK');
        assert.equal(final.active,VERSION);
        assert.equal(final.restore.version,oldProduct);
        assert.equal((await inspectLease(active(home))).pid,pid);
        await delay(250);
        assert(await page('stream')>count);
        assert.equal(await page('performance.timeOrigin'),before);
        assert.equal(await page(draft+'.textContent'),'before');
        assert.equal(await page('document.activeElement==='+draft),true);
        assert.equal(await page('document.querySelectorAll("[data-pt-stage-one]").length'),1);
        assert.equal((await read(join(runtime,'status.json'))).adapterPid,pid);
        await verifyTarget();
      }finally{
        await writeFile(join(runtime,'SAFE'),'');
        for(let i=0;i<100&&await inspectLease(active(home));i++)await delay(100);
        assert.equal(await inspectLease(active(home)),null);
      }
    });
  });
