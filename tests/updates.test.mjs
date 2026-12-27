import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {tmpdir} from 'node:os';
import {mkdtemp,mkdir,readFile,readdir,rename,rm,unlink,utimes,writeFile,symlink} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {inspectLease} from '../src/version-store.mjs';
import {updateAction,compareVersions,parseVersion,recoverUpdateLease,holdForLegacy} from '../src/updates.mjs';
import {manifestName,signatureName,packageName,unpackEntries,digest} from '../src/update-package.mjs';
import {route} from '../src/update-network.mjs';
import {buildRelease} from '../scripts/sign-release.mjs';
import {copyDocuments} from '../scripts/distribution-docs.mjs';

const hours=3600000;
const version='0.16.0', notes='First line\r\nSecond\u0000\u202eline';
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const pem=publicKey.export({type:'spki',format:'pem'});
const sourceFile=v=>"export const VERSION = '"+v+"';\n";
const script="console.log('isolated');\n";
const api='https://api.github.com/repos/test/repo/releases';
async function fixture(t) {
  const root=await mkdtemp(join(tmpdir(),'powertools-update-'));
  t.after(async()=>{await rm(root,{recursive:true,force:true,maxRetries:3});});
  const home=join(root,'中文 空格'),src=join(root,'src');
  await mkdir(home);await mkdir(src);
  await writeFile(join(src,'runner.mjs'),script);
  await writeFile(join(src,'settings.mjs'),sourceFile(version));
  await copyDocuments(root);
  const bundle=await buildRelease({root,privateKey,version,notes});
  assert.equal(bundle.release.assets[0].browser_download_url,
    'https://github.com/GavinYeow123/DexGraft/releases/download/v'+version+'/'+bundle.release.assets[0].name);
  const f={root,home,...bundle,urls:[],time:new Date('2026-12-13T00:00:00Z').getTime()};
  f.source={repo:'test/repo',publicKey:pem,retryMs:0,clock:()=>f.time,fetcher:async(url,opts)=>{
    f.urls.push(url);
    assert.equal(opts.redirect,'manual');
    assert.equal(opts.headers.Authorization,undefined);
    if (f.handler) {const r=await f.handler(url,opts);if(r)return r;}
    if (url===api+'/latest')return Response.json(f.release);
    if (url===api+'?per_page=100')return Response.json(f.beta||[f.release]);
    return new Response(f.assets.get(url.split('/').pop()));
  }};
  f.act=(action='status',value,extra={})=>updateAction({home,installed:'0.15.0',running:'0.14.0',source:f.source,action,value,...extra});
  return f;
}
test('SemVer uses numeric release and pre-release order, no leading zeros, ignores build metadata',()=>{
  const list=['0.9.9','0.10.0','1.0.0-alpha','1.0.0-alpha.1','1.0.0-beta.9','1.0.0-beta.11','1.0.0-rc.1','1.0.0'];
  for (const [i,v] of list.entries()) for(const [j,u] of list.entries()) assert.equal(compareVersions(v,u),Math.sign(i-j));
  assert.equal(compareVersions('1.0.0+abc','1.0.0+def'),0);
  assert.equal(compareVersions('1.0.0-a.12345678901234567890','1.0.0-a.12345678901234567891'),-1);
  for (const v of [null,'1.0.0.0','1.0.0-beta.01','01.2.3','1.0.0/','v1.2.3','1.0.0-']) assert.equal(parseVersion(v),null);
});

test('Unconfigured build is offline, preserves preferences, validates settings',async t=>{
  const f=await fixture(t);
  for(const source of [{}, {...f.source,repo:''},{...f.source,publicKey:''}]) {
    for (const a of ['auto','check','status','download']) {
      const r=await f.act(a,undefined,{source});assert.equal(r.status,'unconfigured');assert.equal(r.latest,'');
    }
  }
  assert.equal((await f.act('autoCheck',false,{source:{}})).autoCheck,false);
  assert.equal((await f.act('status',undefined,{source:{}})).autoCheck,false);
  assert.equal((await f.act('channel','nightly')).error,'UPDATE_ACTION');
  assert.equal((await f.act('autoCheck','true')).error,'UPDATE_ACTION');
  assert.equal((await f.act('repo','unsafe')).error,'UPDATE_ACTION');
  assert.equal((await f.act('auto')).status,'idle');
  assert.deepEqual(f.urls,[]);
  await writeFile(join(f.home,'updates.json'),'{"autoCheck":true,"url":"SECRET"}');
  const failed=await f.act('auto');
  assert.equal(failed.error,'UPDATE_STATE');
  assert.equal(f.urls.length,0);
  assert.doesNotMatch(JSON.stringify(failed),/SECRET/);
});

test('status does not contact GitHub, auto checks every 12 hours, manual bypasses fresh cache',async t=>{
  const f=await fixture(t),idle=await f.act();
  assert.equal(idle.status,'idle');
  assert.equal(idle.autoCheck,true);
  assert.equal(idle.autoDownload,false);
  assert.equal(idle.autoInstall,false);
  assert.equal(idle.channel,'stable');
  assert.equal(idle.current,'0.14.0');
  assert.equal(idle.installed,'0.15.0');
  assert.deepEqual(await readdir(f.home),[]);
  const before=await f.act('auto');
  assert.equal(before.status,'available');
  assert.equal(before.latest,version);
  assert.equal(before.checkedAt,new Date(f.time).toISOString());
  assert.equal(before.notes,'First line\nSecondline');
  assert.equal(before.notify,true);
  f.time+=12*hours-1;
  assert.deepEqual(await f.act(),before);
  assert.deepEqual(await f.act('auto'),before);
  assert.deepEqual(f.urls,[api+'/latest']);
  f.time++;
  await f.act('auto');
  await f.act('check');
  assert.equal(f.urls.length,3);
  const installed=await f.act('status',undefined,{installed:version});
  assert.equal(installed.notify,false);assert.equal(installed.status,'current');
  await f.act('autoCheck',false);
  f.time+=24*hours;
  await f.act('auto');
  assert.equal(f.urls.length,3);
  await f.act('check');
  assert.equal(f.urls.length,4);
});

test('opening updates refreshes a recent current result but respects opt-out and failure backoff',async t=>{
  const f=await fixture(t);
  const open=()=>f.act('auto',undefined,{refreshOnOpen:true});
  f.handler=()=>Response.json({...f.release,tag_name:'v0.15.0'});
  assert.equal((await f.act('auto')).status,'current');
  f.handler=null;
  f.time+=60000;
  assert.equal((await f.act('auto')).status,'current');
  assert.equal(f.urls.length,1);
  assert.equal((await open()).latest,version);
  assert.equal(f.urls.length,2);
  assert.equal((await f.act('auto')).latest,version);
  await f.act('autoCheck',false);
  await open();
  assert.equal(f.urls.length,2);
  await f.act('autoCheck',true);
  f.handler=()=>new Response(null,{status:429});
  assert.equal((await open()).error,'UPDATE_HTTP_429');
  f.handler=null;
  assert.equal((await open()).status,'stale');
  assert.equal(f.urls.length,3);
  assert.equal((await f.act('check')).status,'available');
  assert.equal(f.urls.length,4);
});

test('all eight saved policies read without migration and change atomically to each explicit level',async t=>{
  const f=await fixture(t),file=join(f.home,'updates.json');
  const bits=s=>[s.autoCheck,s.autoDownload,s.autoInstall].map(Number).join('');
  await f.act('channel','beta');
  const {sha256,kind,adapterLatest,publishedAt,manualOnly,...legacy}=JSON.parse(await readFile(file));
  for(const old of ['000','001','010','011','100','101','110','111']){
    const [autoCheck,autoDownload,autoInstall]=[...old].map(bit=>bit==='1');
    const state={...legacy,v:1,autoCheck,autoDownload,autoInstall};
    const raw=JSON.stringify({...state,sha256:digest(JSON.stringify(state))});
    await writeFile(file,raw);
    const prior=await f.act();
    assert.equal(bits(prior),old);
    assert.equal(prior.autoUpdate,old==='111');
    assert.equal(await readFile(file,'utf8'),raw);
    const paused=!autoCheck&&autoDownload;
    const resumed=await f.act('policy','resume');
    if(paused)assert.equal(bits(resumed),'110');
    else {
      assert.equal(resumed.error,'UPDATE_CHANGED');
      assert.equal(await readFile(file,'utf8'),raw);
    }
    for(const [value,want] of Object.entries({manual:'000',check:'100',download:'110',install:'111'})){
      await writeFile(file,raw);
      const next=await f.act('policy',value,{expected:prior});
      assert.equal(next.error,undefined);
      assert.equal(bits(next),want);
      assert.equal(next.autoUpdate,want==='111');
      assert.deepEqual(await f.act(),next);
      assert.equal(next.channel,'beta');
    }
  }
  const before=await readFile(file,'utf8');
  for(const value of [true,null,['install'],'auto','__proto__'])assert.equal((await f.act('policy',value)).error,'UPDATE_ACTION');
  assert.equal(await readFile(file,'utf8'),before);
  assert.deepEqual(f.urls,[]);
});

test('automatic updates are one opt-in with legacy settings and no implicit reactivation',async t=>{
  const f=await fixture(t);
  const policy=({autoCheck,autoDownload,autoInstall,autoUpdate})=>[autoCheck,autoDownload,autoInstall,autoUpdate];
  assert.deepEqual(policy(await f.act()),[true,false,false,false]);
  await f.act('autoCheck',false);
  assert.equal((await f.act('autoUpdate','true')).error,'UPDATE_ACTION');
  assert.deepEqual(policy(await f.act('autoUpdate',false)),[false,false,false,false]);
  for(const prerequisite of ['autoCheck','autoDownload']){
    assert.deepEqual(policy(await f.act('autoUpdate',true)),[true,true,true,true]);
    const saved=JSON.parse(await readFile(join(f.home,'updates.json')));
    assert.equal(saved.v,2);
    assert(!Object.hasOwn(saved,'autoUpdate'));
    assert.deepEqual(policy(await f.act()),[true,true,true,true]);
    assert.equal((await f.act(prerequisite,false)).autoInstall,false);
    assert.deepEqual(policy(await f.act(prerequisite,true)),[true,true,false,false]);
  }
  assert.deepEqual(policy(await f.act('autoInstall',true)),[true,true,true,true]);
  assert.deepEqual(policy(await f.act('autoUpdate',false)),[true,false,false,false]);
  assert.deepEqual(f.urls,[]);
});

test('a new opt-in can act on a recent check once, preserving snooze and network backoff',async t=>{
  const f=await fixture(t);
  await f.act('check');
  await f.act('later');
  await f.act('autoUpdate',true);
  assert.equal((await f.act('auto')).notify,false);
  assert.equal(f.urls.length,1);
  f.time+=25*hours;
  await f.act('autoUpdate',false);
  await f.act('check');
  await f.act('autoUpdate',true);
  f.handler=()=>new Response(null,{status:429});
  assert.equal((await f.act('auto')).error,'UPDATE_HTTP_429');
  await f.act('autoUpdate',false);
  await f.act('autoUpdate',true);
  assert.equal((await f.act('auto')).stage,undefined);
  assert.equal(f.urls.length,3);
  f.time+=31*60*1000;
  f.handler=null;
  assert.equal((await f.act('auto')).status,'downloaded');
  const count=f.urls.length;
  await f.act('autoUpdate',true);
  assert.equal((await f.act('auto')).stage,undefined);
  assert.equal(f.urls.length,count);
});

test('beta sorts published releases, channel resets cached releases, stable never downgrades',async t=>{
  const f=await fixture(t);
  const tagged=(v,draft=false)=>({...f.release,tag_name:'v'+v,prerelease:true,draft});
  f.beta=[tagged('0.17.0-beta.2'),tagged('1.0.0-alpha.1',true),tagged('1.0.0-beta.012'),
    f.release,tagged('0.17.0-beta.11'),tagged('1.0.0-test.2')];
  await f.act('channel','beta');
  const b=await f.act('auto');
  assert.equal(b.latest,'0.17.0-beta.11');assert.deepEqual(f.urls,[api+'?per_page=100']);
  assert.equal((await f.act('channel','stable')).status,'idle');
  const s=await f.act('download',undefined,{installed:b.latest});
  assert.equal(s.status,'current');assert.equal(s.latest,version);assert.equal(s.stage,undefined);
  f.release=tagged('1.0.0-beta.1');
  assert.equal((await f.act('check')).error,'UPDATE_RESPONSE');
  f.handler=()=>new Response(null,{status:404});
  assert.equal((await f.act('check')).status,'no-release');
});

test('later and ignore suppress prompts and auto downloads only for the target version',async t=>{
  const f=await fixture(t);
  await f.act('check');await f.act('autoDownload',true);
  const paused=await f.act('later');
  assert.equal(paused.notify,false);
  assert.equal(paused.remindAt,f.time+24*hours);
  f.time+=13*hours;
  const r=await f.act('auto');assert.equal(r.available,true);assert.equal(r.notify,false);assert.equal(r.stage,undefined);
  f.time+=12*hours;
  assert.equal((await f.act('check')).notify,true);
  assert.equal((await f.act('ignore','0.15.0')).error,'UPDATE_CHANGED');
  assert.equal((await f.act('ignore')).ignored,version);
  f.time+=25*hours;
  assert.equal((await f.act('auto')).notify,false);
  assert.equal((await f.act('check')).available,true);
  f.release.tag_name='v0.16.1';
  assert.equal((await f.act('check')).notify,true);
});

test('full rollback to a legacy reader preserves explicit skips and cannot weaken policy validation',async t=>{
  const f=await fixture(t);
  await f.act('autoUpdate',true);
  const old=version;
  f.release.tag_name='v0.17.0';
  const check=()=>f.act('check',undefined,{avoidDownload:true}); // Metadata only. The fixture signs only the original archive.
  assert.equal((await check()).notify,true);
  assert.equal((await f.act('ignore')).ignored,'0.17.0');
  await holdForLegacy(f.home,old);
  f.release.tag_name='v'+old;
  f.time+=24*hours;
  const info=await f.act('auto');
  assert.equal(info.ignored,'0.17.0');
  assert.equal(info.notify,false);
  assert.equal(info.stage,undefined);
  assert.equal(info.autoUpdate,true);
  f.release.tag_name='v0.18.0';
  assert.equal((await check()).notify,true);
  const file=join(f.home,'updates.json');
  await writeFile(file,'damaged');
  await holdForLegacy(f.home,old);
  assert.equal(await readFile(file,'utf8'),'damaged');
  assert.equal((await f.act('auto')).error,'UPDATE_STATE');
});

test('full signed release exercises the same stage and progress path used by manual and automatic download',async t=>{
  const f=await fixture(t);
  const progress=[];
  await f.act('check');
  f.release.assets.forEach(a=>{a.browser_download_url='https://not-allowed.invalid/'+a.name;});
  const r=await f.act('download',version,{onProgress:v=>progress.push(v)});
  assert.equal(r.status,'downloaded');
  assert.equal(dirname(r.stage),join(f.home,'staging'));
  assert.equal(await readFile(join(r.stage,'src','runner.mjs'),'utf8'),script);
  assert.equal(await readFile(join(r.stage,'src','settings.mjs'),'utf8'),sourceFile(version));
  assert.equal(f.urls.length,5);
  assert.doesNotMatch(f.urls.join(' '),/not-allowed/);
  const total=f.assets.get(packageName(version)).length;
  assert.deepEqual(progress[0],{received:0,total});
  assert.deepEqual(progress.at(-1),{received:total,total});
  await f.act('autoDownload',true);await f.act('autoInstall',true);
  f.time+=13*hours;
  assert.equal((await f.act('auto',undefined,{skipDownloaded:version})).stage,undefined);
  f.time+=13*hours;
  assert.equal((await f.act('auto',undefined,{avoidDownload:true})).stage,undefined);
  f.time+=13*hours;
  const auto=await f.act('auto');
  assert.equal(auto.status,'downloaded');assert.equal(auto.autoInstall,true);
  assert.notEqual(auto.stage,r.stage);
  assert.equal((await f.act('auto')).stage,undefined);
  assert.equal((await f.act('status')).stage,undefined);
});

test('new version between UI check and click aborts before the first asset request',async t=>{
  const f=await fixture(t);
  await f.act('check');
  f.release.tag_name='v0.17.0';
  const r=await f.act('download');
  assert.equal(r.error,'UPDATE_CHANGED');assert.equal(r.latest,'0.17.0');assert.equal(f.urls.length,2);
});

test('release requires complete notices, honors legacy source-only paths and rejects duplicate notice entries',async t=>{
  const f=await fixture(t);
  const signUpdate=()=>buildRelease({root:f.root,privateKey,version});
  for (const name of ['LICENSE','THIRD_PARTY_NOTICES.md','licenses/agy-powertools-LICENSE.txt',
      'licenses/Node-LICENSE.txt','licenses/Node-extra.txt']) {
    const path=join(f.root,name);
    const original=await readFile(path);
    await writeFile(path,'Truncated license');
    await assert.rejects(signUpdate,/UPDATE_NOTICES/);
    await writeFile(path,original);
  }
  await writeFile(join(f.root,'src','distribution-notices.mjs'),'// duplicate');
  await assert.rejects(signUpdate,/UPDATE_PATH/);
  await rm(join(f.root,'LICENSE'));
  await assert.rejects(signUpdate,{code:'ENOENT'});
});

test('malformed, tampered, duplicate and unsigned assets cannot reach staging',async t=>{
  const f=await fixture(t);
  const sig=f.assets.get(signatureName),pkg=f.assets.get(packageName(version)),manifest=f.assets.get(manifestName);
  f.assets.set(signatureName,Buffer.alloc(64));
  assert.equal((await f.act('download')).error,'UPDATE_SIGNATURE');
  f.assets.set(signatureName,sig);
  f.assets.set(manifestName,Buffer.from(manifest.toString().replace('sha256','sha257')));
  assert.equal((await f.act('download')).error,'UPDATE_SIGNATURE');
  f.assets.set(manifestName,manifest);
  f.assets.set(packageName(version),Buffer.alloc(pkg.length));
  assert.equal((await f.act('download')).error,'UPDATE_DIGEST');
  f.assets.set(packageName(version),pkg);
  f.release.assets.push(f.release.assets[0]);
  assert.equal((await f.act('download')).error,'UPDATE_ASSET');
  f.release.assets=[];
  assert.equal((await f.act('download')).error,'UPDATE_ASSET');
  assert.deepEqual(await readdir(f.home),['updates.json']);
});

test('signed malformed payloads cannot escape the stage or change installed data',async t=>{
  const f=await fixture(t);
  const b64=v=>Buffer.from(v).toString('base64');
  const good=[['src/runner.mjs',b64(script)],['src/settings.mjs',b64(sourceFile(version))]];
  for(const name of ['src/../settings.mjs','src\\file.mjs','src/NUL.js','src/CON.ps1','/file','C:stream.js',
    'src/x/.mjs','src/Runner.mjs','src/runner.mjs','src/file.txt','src/abc/def.js','src/readme.md:ads']) {
    assert.throws(()=>unpackEntries([...good,[name,b64('x')]],version),/UPDATE_PATH/);
  }
  assert.throws(()=>unpackEntries(good,'0.15.0'),/UPDATE_VERSION/);
  assert.throws(()=>unpackEntries([...good,['src/file.mjs','!',{link:true}]],version),/UPDATE_ARCHIVE/);
  const m=JSON.parse(f.assets.get(manifestName));
  const body=gzipSync(JSON.stringify([...good,['../current.json',b64('x')]]));
  const manifest=Buffer.from(JSON.stringify({...m,bytes:body.length,sha256:digest(body)}));
  f.assets.set(manifestName,manifest);f.assets.set(signatureName,sign(null,manifest,privateKey));
  f.assets.set(m.name,body);
  f.release.assets.find(a=>a.name===m.name).size=body.length;
  assert.equal((await f.act('download')).error,'UPDATE_PATH');
  assert.deepEqual(await readdir(f.home),['updates.json']);
});
test('reject an existing staging junction',async t=>{
  const f=await fixture(t);
  await symlink(join(f.root,'src'),join(f.home,'staging'),'junction');
  assert.equal((await f.act('download')).error,'UPDATE_PATH');
  assert.deepEqual((await readdir(join(f.root,'src'))).sort(),['runner.mjs','settings.mjs']);
});

test('concurrent actions see cached state, updater refuses to race a live lock and recovers stale ownership',async t=>{
  const f=await fixture(t);
  await f.act('check');
  const started=Promise.withResolvers(),finish=Promise.withResolvers();
  f.handler=async()=>{started.resolve();await finish.promise;};
  const check=f.act('check');
  await started.promise;
  assert.equal((await f.act('status')).latest,version);
  assert.equal((await f.act('auto')).error,'UPDATE_BUSY');
  assert.equal((await f.act('channel','beta')).error,'UPDATE_BUSY');
  assert.equal((await f.act('policy','install')).error,'UPDATE_BUSY');
  assert.equal((await f.act()).autoInstall,false);
  finish.resolve();assert.equal((await check).status,'available');
  await writeFile(join(f.home,'updates.lock'),'2147483647 12345678-0000-0000-0000-0123456789ab');
  assert.equal((await f.act('check')).status,'available');
  assert.deepEqual(await readdir(f.home),['updates.json']);
});

test('proxy is destination aware, process proxy wins, secrets are absent from arguments and output errors',async()=>{
  const env=Object.freeze({HTTPS_PROXY:'http://user:SECRET@localhost:3128',NO_PROXY:'example.invalid'});
  const out=await route(api,undefined,env,()=>{throw Error();});
  assert.equal(out.HTTPS_PROXY,env.HTTPS_PROXY);
  assert.equal(out.NO_PROXY,env.NO_PROXY);
  const p=await route(api,undefined,{},async(exe,args,options)=>{
    assert.ok(exe.endsWith('powershell.exe'));assert.ok(options.windowsHide);
    assert.doesNotMatch(args.join(' '),/test\/repo/);
    assert.equal(options.env.PT_UPDATE_DESTINATION,api);
    return {stdout:'http://127.0.0.1:12345/\r\n'};
  });
  assert.equal(p.HTTPS_PROXY,'http://127.0.0.1:12345');
  await assert.rejects(route(api,undefined,{},async()=>({stdout:'https://SECRET@localhost:3128'})),{message:'UPDATE_PROXY'});
  const direct=await route(api,undefined,{},async()=>({stdout:'DIRECT'}));
  assert.deepEqual(direct,{});
});

test('transient errors retry once, no direct fallback on failure, 30 minute failure backoff, bounded timeouts',async t=>{
  const f=await fixture(t);
  f.handler=()=>{throw Error('do not expose SECRET');};
  const failed=await f.act('auto');
  assert.equal(failed.error,'UPDATE_NETWORK');assert.equal(f.urls.length,2);
  assert.doesNotMatch(JSON.stringify(failed),/SECRET/);
  await f.act('auto');assert.equal(f.urls.length,2);
  f.time+=31*60*1000;
  f.handler=()=>f.urls.length===3?new Response(null,{status:503}):null;
  assert.equal((await f.act('auto')).status,'available');assert.equal(f.urls.length,4);
  f.handler=()=>new Response(null,{status:429});
  assert.equal((await f.act('check')).error,'UPDATE_HTTP_429');assert.equal(f.urls.length,5);
  f.source.timeout=20;f.handler=()=>new Promise(()=>{});
  const r=await f.act('check');
  assert.equal(r.error,'UPDATE_TIMEOUT');assert.equal(f.urls.length,7);
  assert.equal(r.latest,version);
});

test('a failed check keeps the time of the last success but cannot show the cached current badge',async t=>{
  const f=await fixture(t),act=action=>f.act(action,undefined,{installed:version});
  const good=await act('auto');
  assert.equal(good.status,'current');
  f.time+=24*hours;
  f.handler=()=>new Response(null,{status:429});
  assert.equal((await act('auto')).error,'UPDATE_HTTP_429');
  const status=await act('status');
  assert.equal(status.status,'stale');
  assert.equal(status.checkedAt,good.checkedAt);
  assert.equal(status.failedAt,new Date(f.time).toISOString());
  assert.equal(status.retryAt,new Date(f.time+30*60_000).toISOString());
  assert.equal(status.notify,false);
  f.handler=null;
  f.time+=30*60_000-1;
  assert.equal((await act('auto')).status,'stale');
  f.time++;
  const recovered=await act('auto');
  assert.equal(recovered.status,'current');
  assert.equal(recovered.failedAt,'');
  assert.equal(recovered.retryAt,'');
});
test('GitHub asset redirects are allowlisted, bytes and metadata bounded, no redirect from API',async t=>{
  const f=await fixture(t);
  f.handler=()=>Response.redirect('https://release-assets.githubusercontent.com/pkg',302);
  assert.equal((await f.act('check')).error,'UPDATE_REDIRECT');
  f.handler=url=>url.endsWith(manifestName)?Response.redirect('https://release-assets.githubusercontent.com.elsewhere.invalid/file'):null;
  assert.equal((await f.act('download')).error,'UPDATE_REDIRECT');
  f.handler=url=>url.endsWith(manifestName)?Response.redirect('https://release-assets.githubusercontent.com/'+manifestName+'?signature=abc'):url.includes('signature=abc')?new Response(f.assets.get(manifestName)):null;
  assert.equal((await f.act('download')).status,'downloaded');
  f.handler=url=>url.endsWith(manifestName)?new Response(Buffer.alloc(4100)):null;
  assert.equal((await f.act('download')).error,'UPDATE_LIMIT');
  f.handler=()=>new Response(null,{headers:{'content-length':String(5*1024*1024)}});
  assert.equal((await f.act('check')).error,'UPDATE_LIMIT');
});

test('a consent-aware tree cannot be signed under the R1 namespace by dropping the native declaration',async t=>{
  const f=await fixture(t);
  await writeFile(join(f.root,'src','privacy.mjs'),'export const fixture=true;');
  await assert.rejects(buildRelease({root:f.root,privateKey,version}),/UPDATE_NATIVE_REQUIRED/);
  const {nativeBase,verifyManifest}=await import('../src/update-package.mjs');
  assert.throws(()=>verifyManifest(f.assets.get(manifestName),f.assets.get(signatureName),publicKey,
    version,nativeBase),/UPDATE_NATIVE_REQUIRED/);
});

test('old empty, malformed and guarded updater leases are never reclaimed by age alone',async t=>{
  const f=await fixture(t),file=join(f.home,'updates.lock'),guard=file+'.reclaim';
  for(const text of ['', '2147483647 '+'-'.repeat(36),'2147483647','0 12345678-0000-0000-0000-0123456789ab']){
    await writeFile(file,text);
    await utimes(file,1,1);
    assert.equal((await f.act('check')).error,'UPDATE_BUSY');
    await assert.rejects(recoverUpdateLease(f.home),/INVALID_LOCK/);
    assert.equal(await readFile(file,'utf8'),text);
  }
  await unlink(file);await writeFile(guard,'keep');
  assert.equal((await f.act('check')).error,'UPDATE_BUSY');
  assert.deepEqual(await readdir(f.home),['updates.lock.reclaim']);
  assert.equal(await readFile(guard,'utf8'),'keep');
  assert.deepEqual(f.urls,[]);
});
test('dead reclaim guards recover alone or alongside dead requests, live guards block every writer',async t=>{
  const f=await fixture(t),file=join(f.home,'updates.lock'),guard=file+'.reclaim';
  const id=' 12345678-0000-0000-0000-0123456789ab',dead='2147483647'+id;
  await writeFile(guard,dead);
  assert.equal((await f.act('status')).status,'idle');
  assert.equal(await readFile(guard,'utf8'),dead);
  assert.equal((await f.act('check')).status,'available');
  assert.deepEqual(await readdir(f.home),['updates.json']);
  await writeFile(file,dead);await writeFile(guard,process.pid+id);
  await assert.rejects(recoverUpdateLease(f.home),/UPDATE_BUSY/);
  assert.equal((await f.act('check')).error,'UPDATE_BUSY');
  assert.equal(await readFile(file,'utf8'),dead);
  await writeFile(guard,dead);await writeFile(file,process.pid+id);
  assert.equal((await f.act('check')).error,'UPDATE_BUSY');
  assert.equal(await readFile(guard,'utf8'),dead);
  await writeFile(file,dead);
  assert.equal((await f.act('autoCheck',false)).autoCheck,false);
  assert.deepEqual(await readdir(f.home),['updates.json']);
  await writeFile(guard,dead);
  const seen=await inspectLease(guard,'update');
  await rename(guard,join(f.root,'prior'));await writeFile(guard,dead);
  await assert.rejects(recoverUpdateLease(f.home,null,seen),/LOCK_CHANGED/);
  assert.equal(await readFile(guard,'utf8'),dead);
  await recoverUpdateLease(f.home);
  assert.deepEqual(await readdir(f.home),['updates.json']);
});
test('updater preserves a byte-identical replacement during both stale recovery and an active request',async t=>{
  const f=await fixture(t),file=join(f.home,'updates.lock');
  const stale='2147483647 12345678-0000-0000-0000-0123456789ab';
  await writeFile(file,stale);
  const seen=await inspectLease(file,'update');
  await rename(file,join(f.root,'old'));await writeFile(file,stale);
  await assert.rejects(recoverUpdateLease(f.home,seen),/LOCK_CHANGED/);
  assert.equal(await readFile(file,'utf8'),stale);
  await recoverUpdateLease(f.home);
  assert.deepEqual(await readdir(f.home),[]);
  let token;
  f.handler=async()=>{
    token=await readFile(file,'utf8');
    await rename(file,join(f.root,'during'));await writeFile(file,token);
  };
  assert.equal((await f.act('check')).error,'UPDATE_BUSY');
  assert.deepEqual(await readdir(f.home),['updates.lock']);
  assert.equal(await readFile(file,'utf8'),token);
});

test('standalone updater status remains available but installer reservations block requests and preference writes',async t=>{
  const f=await fixture(t),dir=join(f.home,'lifecycle.lock');
  await mkdir(dir);
  await writeFile(join(dir,'switch-12345678-0000-0000-0000-0123456789ab'),'2147483647');
  assert.equal((await f.act('status')).status,'idle');
  for(const action of ['check','auto','download','autoCheck','autoUpdate']){
    assert.equal((await f.act(action,false)).error,'UPDATE_BUSY');
  }
  assert.deepEqual(f.urls,[]);
  assert.deepEqual(await readdir(f.home),['lifecycle.lock']);
});

test('a large beta list uses bounded pinned pages, never a partial, ambiguous or redirected selection',async t=>{
  const f=await fixture(t);
  await f.act('channel','beta');
  const listing=api+'?per_page=100';
  const overflow=()=>new Response(null,{headers:{'content-length':String(4*1024*1024+1)}});
  let mode='ok';
  f.handler=url=>{
    if(url===listing)return overflow();
    const page=Number(url.match(/[?]per_page=20&page=([1-5])$/)?.[1]);
    assert(page);
    const rows=Array.from({length:20},(_,i)=>({...f.release,tag_name:'v0.'+(page*20+i)+'.0'}));
    if(page===2){
      if(mode==='broken')return new Response('not JSON');
      if(mode==='oversized')return overflow();
      if(mode==='duplicate')rows[0].tag_name='v0.20.0';
      if(mode==='redirect')return Response.redirect('https://example.invalid/',302);
      if(mode==='too many')rows.push(f.release);
      if(mode==='highest')rows[9].tag_name='v0.999.0';
    }
    return Response.json(rows);
  };
  assert.equal((await f.act('check')).latest,'0.119.0');
  assert.deepEqual(f.urls,[listing,...[1,2,3,4,5].map(i=>api+'?per_page=20&page='+i)]);
  mode='highest';
  assert.equal((await f.act('check')).latest,'0.999.0');
  for(const [bad,reason] of [['broken','RESPONSE'],['oversized','LIMIT'],['duplicate','RESPONSE'],['too many','RESPONSE'],['redirect','REDIRECT']]){
    mode=bad;
    const info=await f.act('check');
    assert.equal(info.error,'UPDATE_'+reason);
    assert.equal(info.latest,'0.999.0');
    assert(!info.notify);
  }
});
