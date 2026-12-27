import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Script} from 'node:vm';
import {cp,readFile,readdir,mkdir,mkdtemp,writeFile,rm,unlink} from 'node:fs/promises';
import {buildRelease} from '../scripts/sign-release.mjs';
import {copyDocuments} from '../scripts/distribution-docs.mjs';
import {initialize,locked,selectBoot,readState,verified} from '../src/version-store.mjs';
import {perform,confirmBoot} from '../src/lifecycle.mjs';
import {VERSION,NATIVE_BASE,defaults,readSettings,saveSettings} from '../src/settings.mjs';
import {packageName} from '../src/update-package.mjs';
import {copyV1Source} from './v1-fixture.mjs';

const key=generateKeyPairSync('ed25519');
const day=86400000;
const [major,minor]=VERSION.split('.').map(Number);
const one=major+'.'+(minor+1)+'.0',two=major+'.'+(minor+1)+'.1';

async function setup(t) {
  const top=await mkdtemp(join(tmpdir(),'powertools-flow-'));
  t.after(async()=>{await rm(top,{recursive:true,force:true,maxRetries:3});});
  const home=join(top,'应用 副本'),runtime=join(home,'.runtime'),versions=join(home,'versions');
  await mkdir(runtime,{recursive:true});
  await copyV1Source(join(versions,VERSION,'src'));
  await initialize(home,VERSION,NATIVE_BASE);
  const preferences=join(runtime,'settings.json');
  const sample='{"test":"isolated preference"}';
  await writeFile(preferences,sample);
  const f={home,runtime,versions,time:Date.now(),requests:[],snapshot:null};
  const source={repo:'test/repo',publicKey:key.publicKey,retryMs:0,clock:()=>f.time,fetcher:async url=>{
    f.requests.push(url);
    const {release,assets}=f.snapshot;
    if(url.endsWith('/releases/latest'))return Response.json(release);
    if(url.endsWith('/releases?per_page=100'))return Response.json([release]);
    const bytes=assets.get(url.split('/').pop());
    return bytes?new Response(bytes):new Response(null,{status:404});
  }};
  f.act=(action,value)=>perform({runtime,action,value,source});
  f.read=()=>readState(home);
  f.cold=async()=>locked(home,async()=>selectBoot(home,await f.read()));
  f.confirm=async expected=>{
    await confirmBoot(runtime,expected);
    const state=await f.read();
    assert.equal(state.trial,'');
    assert.equal(state.active,expected);
    assert.equal(state.last,'BOOT_OK');
    await verified(home,state,expected);
    assert.equal(await readFile(preferences,'utf8'),sample);
    return state;
  };
  f.publish=async version=>{
    const root=join(top,'package-'+version);
    await mkdir(root);
    await cp(join(versions,VERSION,'src'),join(root,'src'),{recursive:true});
    const file=join(root,'src','settings.mjs');
    const previous=await readFile(file,'utf8');
    const current=previous.replace(/export\s+const\s+VERSION\s*=\s*(['"])[^'"]+\1/,"export const VERSION = '"+version+"'");
    assert.notEqual(current,previous);
    await writeFile(file,current);
    await copyDocuments(root);
    f.snapshot=await buildRelease({version,root,privateKey:key.privateKey,notes:'Local fixture '+version});
    return f.snapshot;
  };
  return f;
}

test('full tree, real Ed25519: reject corrupt package, stage while running, switch at cold boot and confirm, manual rollback',async t=>{
  const f=await setup(t),pkg=await f.publish(one);
  const old=await f.read();
  const lock=join(f.runtime,'active.lock');
  await writeFile(lock,String(process.pid));
  const check=await f.act('check');
  assert.equal(check.latest,one);
  assert.equal(check.current,VERSION);
  assert.equal(check.installed,VERSION);
  const bytes=pkg.assets.get(packageName(one));
  bytes[0]^=1;
  const bad=await f.act('download');
  assert.equal(bad.error,'UPDATE_DIGEST');
  assert.deepEqual(await f.read(),old);
  assert.deepEqual(await readdir(f.versions),[VERSION]);
  bytes[0]^=1;
  const downloaded=await f.act('download');
  assert.equal(downloaded.status,'downloaded');
  assert.equal(downloaded.downloaded,one);
  assert.equal(downloaded.installed,VERSION);
  assert.ok(!('stage' in downloaded));
  assert.deepEqual(await readdir(join(f.home,'staging')),[]);
  const queued=await f.act('install');
  assert.equal(queued.current,VERSION);
  assert.equal(queued.installed,one);
  assert.equal(queued.pending,one);
  assert.equal(queued.notify,false);
  assert.equal((await f.read()).active,VERSION);
  assert.equal(await readFile(lock,'utf8'),String(process.pid));
  await unlink(lock);
  const boot=await f.cold();
  assert.equal(boot.trial,one);
  assert.equal(boot.active,one);
  await confirmBoot(f.runtime,VERSION);
  assert.equal((await f.read()).trial,one);
  assert.equal((await f.confirm(one)).previous,VERSION);
  // A legacy adapter carries the five original plates only. Its new player
  // still boots and must not request non-existent files on every poll.
  const legacy=join(f.versions,one,'src');
  const bridge=await import(pathToFileURL(join(legacy,'bridge.mjs')));
  assert(!(await readdir(legacy)).some(name=>name.startsWith('keke-extra-')));
  assert.deepEqual([...(await bridge.readAssets()).modules.keys()],['quota-chart','request-history']);
  const factory=new Script(await bridge.companionSource({deferPlates:true})).runInNewContext({});
  assert.deepEqual([...factory.plates],['success','failure','ext']);
  for(const id of ['extra-yawn','extra-sleep','extra-peek']){
    assert.equal(factory.hydrate(id,'UklGR'),false);
  }
  const undo=await f.act('rollback');
  assert.equal(undo.current,one);
  assert.equal(undo.pending,VERSION);
  assert.equal((await f.cold()).trial,VERSION);
  assert.equal((await f.confirm(VERSION)).previous,one);
});

test('signed adapter switch preserves UX separately and reset restores the legacy file set before rollback',async t=>{
  const f=await setup(t);
  await unlink(join(f.runtime,'settings.json'));
  await saveSettings(f.runtime,defaults);
  const names=(await readdir(f.runtime)).sort();
  assert.equal(names.length,8);
  const originals=()=>Promise.all(names.map(name=>readFile(join(f.runtime,name))));
  const legacy=await originals();
  const custom={...defaults,accentTheme:'violet',budgetAmount:'15',sidebarContext:false};
  await saveSettings(f.runtime,custom);
  const slot=join(f.runtime,'ux-options.json'),bytes=await readFile(slot);
  assert(bytes.length<=8192);
  await f.publish(one);
  assert.equal((await f.act('download')).downloaded,one);
  assert.equal((await f.act('install')).pending,one);
  assert.equal((await f.cold()).trial,one);
  await confirmBoot(f.runtime,one);
  assert.deepEqual(await readFile(slot),bytes);
  assert.deepEqual((await readSettings(f.runtime)).settings,custom);
  assert.deepEqual(await originals(),legacy);
  await saveSettings(f.runtime,defaults);
  await assert.rejects(readFile(slot),{code:'ENOENT'});
  assert.equal((await f.act('rollback')).pending,VERSION);
  assert.equal((await f.cold()).trial,VERSION);
  await confirmBoot(f.runtime,VERSION);
  await verified(f.home,await f.read(),VERSION);
  await assert.rejects(readFile(slot),{code:'ENOENT'});
  assert.deepEqual(await originals(),legacy);
  assert.deepEqual((await readSettings(f.runtime)).settings,defaults);
});

test('two successive signed upgrades: auto-install waits for cold boot, unconfirmed trial returns to last good version',async t=>{
  const f=await setup(t);
  await f.act('autoDownload',true);
  await f.act('autoInstall',true);
  await f.publish(one);
  const auto=await f.act('auto');
  assert.equal(auto.current,VERSION);
  assert.equal(auto.pending,one);
  assert.equal((await f.cold()).active,one);
  await f.confirm(one);
  f.time+=day;
  await f.publish(two);
  const newer=await f.act('auto');
  assert.equal(newer.pending,two);
  assert.equal(newer.current,one);
  assert.equal((await f.cold()).trial,two);
  // Simulate an unclean exit before the renderer could confirm a successful mount.
  const recovery=await f.cold();
  assert.equal(recovery.active,one);
  assert.equal(recovery.last,'UNCONFIRMED_BOOT');
  assert.equal(recovery.trial,'');
  await verified(f.home,recovery,one);
  await verified(f.home,recovery,VERSION);
  assert.equal((await f.act('status')).current,one);
});

test('failed and manual rollbacks stop only that release and never block a newer update',async t=>{
  for(const manual of [true,false]) {
    const f=await setup(t);
    await f.act('autoUpdate',true);
    await f.publish(one);
    assert.equal((await f.act('auto')).pending,one);
    assert.equal((await f.cold()).trial,one);
    if(manual) {
      await f.confirm(one);
      assert.equal((await f.act('rollback')).pending,VERSION);
    }
    assert.equal((await f.cold()).active,VERSION);
    if(manual)await f.confirm(VERSION);
    for(let n=0;n<2;n++) {
      f.time+=day;
      const held=await f.act('auto');
      assert.equal(held.autoUpdate,true);
      assert.equal(held.latest,one);
      assert.equal(held.held,one);
      assert.equal(held.notify,false);
      assert.equal(held.pending,'');
      assert.equal(held.hotCandidate,false);
    }
    await f.publish(two);
    f.time+=day;
    const update=await f.act('auto');
    assert.equal(update.pending,two);
    assert.equal(update.hotCandidate,true);
  }
});

test('corruption after verification prevents the pending build from starting',async t=>{
  const f=await setup(t);
  await f.publish(one);
  await f.act('download');await f.act('install');
  await writeFile(join(f.versions,one,'src','runner.mjs'),'changed');
  const recovered=await f.cold();
  assert.equal(recovered.last,'UPDATE_CORRUPT');
  assert.equal(recovered.active,VERSION);
  assert.equal(recovered.pending,'');
  assert.equal(recovered.downloaded,'');
  await verified(f.home,recovered,VERSION);
});

test('major beta stays staged until user confirmation and repeated automatic checks avoid duplicate assets',async t=>{
  const f=await setup(t);
  const next=(major+1)+'.0.0-beta.1';
  await f.publish(next);
  await f.act('channel','beta');
  await f.act('autoDownload',true);
  await f.act('autoInstall',true);
  const first=await f.act('auto');
  assert.equal(first.downloaded,next);
  assert.equal(first.pending,'');
  assert.equal(first.notify,true);
  assert.equal(first.hotCandidate,false);
  assert.equal(first.current,VERSION);
  f.time+=day;
  const count=f.requests.length;
  const second=await f.act('auto');
  assert.equal(f.requests.length,count+1);
  assert.equal(second.downloaded,next);
  assert.equal(second.pending,'');
  assert.equal(second.notify,true);
  assert.equal(second.hotCandidate,false);
  await assert.rejects(perform({runtime:f.runtime,action:'install',expected:one}),/STATE_CHANGED/);
  assert.equal((await f.read()).pending,'');
  assert.equal((await f.act('channel','stable')).downloaded,'');
  await f.act('channel','beta');
  assert.equal((await f.act('download',next)).downloaded,next);
  assert.deepEqual(await readdir(join(f.home,'staging')),[]);
  assert.equal((await f.act('install')).hotCandidate,false);
  assert.equal((await f.cold()).active,next);
  await f.confirm(next);
});

test('installer-bound release stops on R1 or an unknown native layer before fetching the package',async t=>{
  const f=await setup(t);
  const {assets}=await f.publish(one);
  const file=join(f.home,'powertools.json');
  const mark=JSON.parse(await readFile(file,'utf8'));
  const {manifestName,signatureName,product,verifyManifest,nativeProduct}=await import('../src/update-package.mjs');
  const manifest=assets.get(manifestName),signature=assets.get(signatureName);
  const accepted=verifyManifest(manifest,signature,key.publicKey,one,NATIVE_BASE);
  assert.equal(accepted.product,nativeProduct);
  assert.equal(accepted.product,'codex-powertools/windows-x64/app-v1/native-0.15.0.29');
  for(const patch of [19,20,21,22,23,24,25,26,27,28])
    assert.throws(()=>verifyManifest(manifest,signature,key.publicKey,one,'0.15.0.'+patch),/UPDATE_NATIVE_REQUIRED/);
  assert.throws(()=>verifyManifest(manifest,signature,key.publicKey,one,'0.15.0.18'),/UPDATE_NATIVE_REQUIRED/);
  assert.throws(()=>verifyManifest(manifest,signature,key.publicKey,one,'0.15.0.17'),/UPDATE_NATIVE_REQUIRED/);
  assert.throws(()=>verifyManifest(manifest,signature,key.publicKey,one,'0.15.0.16'),/UPDATE_NATIVE_REQUIRED/);
  assert.throws(()=>verifyManifest(manifest,signature,key.publicKey,one,'0.15.0.15'),/UPDATE_NATIVE_REQUIRED/);
  assert.throws(()=>verifyManifest(manifest,signature,key.publicKey,one,'0.15.0.14'),/UPDATE_NATIVE_REQUIRED/);
  assert.throws(()=>verifyManifest(manifest,signature,key.publicKey,one,'0.15.0.13'),/UPDATE_NATIVE_REQUIRED/);
  assert.throws(()=>verifyManifest(manifest,signature,key.publicKey,one,'0.15.0.12'),/UPDATE_NATIVE_REQUIRED/);
  assert.throws(()=>verifyManifest(manifest,signature,key.publicKey,one,'0.15.0.11'),/UPDATE_NATIVE_REQUIRED/);
  assert.throws(()=>verifyManifest(manifest,signature,key.publicKey,one,'0.15.0.7'),/UPDATE_NATIVE_REQUIRED/);
  assert.throws(()=>verifyManifest(manifest,signature,key.publicKey,one,'0.15.0.6'),/UPDATE_NATIVE_REQUIRED/);
  // The original R1 validator requires an exact product match.
  assert.notEqual(accepted.product,product);
  assert.throws(()=>verifyManifest(manifest,signature,key.publicKey,one),/UPDATE_NATIVE_REQUIRED/);
  const before=await f.read();
  for(const native of [undefined,'0.15.0.1','0.15.0.2','0.15.0.3','0.15.0.4','0.15.0.5','0.15.0.6','0.15.0.7','0.15.0.8','0.15.0.9','0.15.0.10','0.15.0.11','0.15.0.12','0.15.0.13','0.15.0.14','0.15.0.15','0.15.0.16','0.15.0.17','0.15.0.18','0.15.0.19','0.15.0.20','0.15.0.21','0.15.0.22','0.15.0.23','0.15.0.24','0.15.0.25','0.15.0.26','0.15.0.27','0.15.0.28','99.0.0.0',null]){
    await writeFile(file,JSON.stringify({...mark,native}));
    assert.equal((await f.act('download')).error,'UPDATE_NATIVE_REQUIRED');
    assert.deepEqual(await f.read(),before);
    assert.equal(f.requests.filter(u=>u.endsWith('.ptgz')).length,0);
  }
  await writeFile(file,JSON.stringify({...mark,native:undefined}));
  await f.act('autoDownload',true);
  await f.act('autoInstall',true);
  f.time+=day;
  assert.equal((await f.act('auto')).error,'UPDATE_NATIVE_REQUIRED');
  assert.deepEqual(await f.read(),before);
  assert.equal(f.requests.filter(u=>u.endsWith('.ptgz')).length,0);
  assert.deepEqual(await readdir(f.versions),[VERSION]);
});
