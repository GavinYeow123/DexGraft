import test from 'node:test';
import assert from 'node:assert/strict';
import {sign} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readdirSync,statSync} from 'node:fs';
import fs,{mkdtemp,mkdir,writeFile,readFile,readdir,rm,link,unlink,appendFile} from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {VERSION,PRODUCT_VERSION} from '../src/settings.mjs';
import {readState,writeState,selectBoot,verified,locked,createLease,checkLease,releaseLease} from '../src/version-store.mjs';
import {perform,confirmBoot,desktopAction} from '../src/lifecycle.mjs';
import {digest,UpdateError} from '../src/update-package.mjs';
import {readPayload,payloadPath} from '../src/product-release.mjs';
import {extractProgram} from '../src/full-update.mjs';
import {deflateRawSync} from 'node:zlib';
import {fixture,privateKey,publicKey,target,adapter} from './signed-product.mjs';
import {gunzipSync,gzipSync} from 'node:zlib';
import {attachArt,checkArtIndex,coreName,originalPlates,extraPlate,plateFile,plateName,readPlateModule,checkPlate} from '../src/keke-assets.mjs';
import {finishBoot} from '../src/version-store.mjs';
import {study,daily} from './v1-fixture.mjs';

async function splitFixture(t,form,change=false,{legacyArt=false,omitArt=[],extras=[...study,...daily]}={}){
 const f=await fixture(t,{legacyArt,omitArt});
 if(form==='setup')await writeFile(join(f.home,'installed.flag'),'test');
 const manifest=JSON.parse(f.assets.get('dexgraft-release.json'));
 const rows=JSON.parse(gunzipSync(f.assets.get(manifest.incremental.name)));
 const files=new Map(rows);
 const add=(name,data)=>{
   f.assets.set(name,data);
   return {name,bytes:data.length,sha256:digest(data)};
 };
 const plates=originalPlates.map(id=>{
   const key='src/'+plateFile(id);
   const image=readPlateModule(id,Buffer.from(files.get(key),'base64'));
   files.delete(key);
   return {id,...add(plateName(target,id),image)};
 });
 if(change){
   // Two different reviewed lossless images share the same canvas size.
   const next=f.assets.get(plateName(target,'failure'));
   Object.assign(plates[0],add(plates[0].name,next));
 }
 for(const id of extras){
   assert(!files.has('src/'+plateFile(id)));
   const image=readPlateModule(id,await readFile(new URL('../src/'+plateFile(id),import.meta.url)));
   plates.push({id,...add(plateName(target,id),image)});
 }
 const core=add(coreName(target),gzipSync(JSON.stringify([...files]),{level:9}));
 manifest.keke={schema:1,core,plates};
 const raw=Buffer.from(JSON.stringify(manifest));
 add('dexgraft-release.json',raw);
 add('dexgraft-release.sig',sign(null,raw,privateKey));
 f.r.assets=[...f.assets].map(([name,data])=>({name,state:'uploaded',size:data.length}));
 return {...f,index:manifest.keke};
}

for(const form of ['setup','portable'])for(const change of [false,true])
 test('split '+form+' fetches code and only changed art, then rolls back offline (change='+change+')',async t=>{
   const {home,calls,act,index,assets}=await splitFixture(t,form,change);
   const original=await readState(home);
   const info=await act('download',target);
   assert.equal(info.downloaded,target,info.error);
   assert.equal(info.distribution,form);
   assert.deepEqual(calls.filter(x=>/\.(ptgz|webp|zip|exe)$/.test(x)).map(x=>x.split('/').pop()),
     [index.core.name,...(change?[index.plates[0].name]:[])]);
   const next=await readState(home);
   const tree=await verified(home,next,adapter);
   for(const {id,name} of index.plates){
     const data=await readFile(join(tree,'src',plateFile(id)));
     assert(readPlateModule(id,data).equals(assets.get(name)));
   }
   const fetched=calls.length;
   await act('install',undefined,target);
   assert.equal((await selectBoot(home,await readState(home))).active,adapter);
   await finishBoot(home,adapter);
   await act('rollback',undefined,PRODUCT_VERSION);
   const back=await selectBoot(home,await readState(home));
   assert.equal(back.active,VERSION);
   assert.equal(back.hashes[VERSION],original.hashes[VERSION]);
   await verified(home,back,VERSION);
   assert.equal(calls.length,fetched);
 });

for(const form of ['setup','portable'])for(const {label,installed,options,missing} of [
 // Retain the previous signed five-to-nine-image upgrade as an independent fixture.
 {label:'five to study',installed:[],options:{legacyArt:true,extras:study},missing:study},
 {label:'five to study and daily',installed:[],options:{legacyArt:true},missing:[...study,...daily]},
 {label:'study to daily',installed:study,options:{omitArt:daily},missing:daily}
])test('split '+form+' fetches only missing poses and preserves offline rollback: '+label,async t=>{
 const {home,calls,act,index,assets}=await splitFixture(t,form,false,options);
 const before=await readState(home);
 const previous=join(home,'versions',VERSION,'src');
 const localExtras=async()=>(await readdir(previous)).filter(n=>n.startsWith('keke-extra-')).sort();
 assert.deepEqual(await localExtras(),installed.map(plateFile).sort());
 const extras=index.plates.filter(p=>extraPlate(p.id));
 assert.deepEqual(extras.map(p=>p.id),[...installed,...missing]);
 const result=await act('download',target);
 assert.equal(result.downloaded,target,result.error);
 assert.equal(result.distribution,form);
 assert.deepEqual(calls.filter(u=>/\.(ptgz|webp|zip|exe)$/.test(u)).map(u=>u.split('/').pop()),
   [index.core.name,...missing.map(id=>plateName(target,id))]);
 const tree=await verified(home,await readState(home),adapter);
 for(const {id,name} of index.plates){
   const data=await readFile(join(tree,'src',plateFile(id)));
   assert(readPlateModule(id,data).equals(assets.get(name)));
 }
 const count=calls.length;
 await act('install',undefined,target);
 assert.equal((await selectBoot(home,await readState(home))).active,adapter);
 await finishBoot(home,adapter);
 await act('rollback',undefined,PRODUCT_VERSION);
 const back=await selectBoot(home,await readState(home));
 assert.equal(back.active,VERSION);
 assert.equal(back.hashes[VERSION],before.hashes[VERSION]);
 await verified(home,back,VERSION);
 assert.deepEqual(await localExtras(),installed.map(plateFile).sort());
 assert.equal(calls.length,count);
});

test('corrupt, missing or duplicate split assets leave the active version untouched',async t=>{
 const {home,index,act,assets,r}=await splitFixture(t,'portable',true,{omitArt:['extra-peek']});
 const before=await readState(home);
 for(const key of [index.core.name,index.plates[0].name,plateName(target,'extra-peek')]){
   const image=assets.get(key),copy=Buffer.from(image);
   copy[15]^=1;assets.set(key,copy);
   assert.equal((await act('download',target)).error,'UPDATE_DIGEST');
   assets.set(key,image);
   const row=r.assets.find(a=>a.name===key);
   r.assets.push(row);
   assert.equal((await act('download',target)).error,'UPDATE_ASSET');
   r.assets=r.assets.filter(a=>a.name!==key);
   assert.equal((await act('download',target)).error,'UPDATE_ASSET');
   r.assets.push(row);
   assert.deepEqual(await readState(home),before);
 }
 const indexError=edit=>{
   const x=structuredClone(index);edit(x);
   assert.throws(()=>checkArtIndex(x,target),/UPDATE_MANIFEST/);
 };
 indexError(x=>x.plates.splice(2,1)); // ext is mandatory, extra plates are optional.
 indexError(x=>x.plates.push(x.plates[0]));
 indexError(x=>x.plates[0].id='../settings');
 indexError(x=>x.plates[0].name='untrusted.webp');
 indexError(x=>x.plates[0].bytes=2400000);
 // Exercise the installed reader's fixed slot limit independently of V2 art.
 const edge=structuredClone(index);
 for(let i=edge.plates.length;i<=12;i++){
   const id='extra-slot'+i;
   edge.plates.push({...edge.plates[0],id,name:plateName(target,id),bytes:26});
   if(edge.plates.length===12)assert.doesNotThrow(()=>checkArtIndex(edge,target));
 }
 assert.equal(edge.plates.length,13);
 assert.throws(()=>checkArtIndex(edge,target),/UPDATE_MANIFEST/);
 const data=Buffer.from(assets.get(index.plates[0].name));
 data.writeUInt32LE(0x1fffffff,21);
 assert.throws(()=>checkPlate('success',data),/UPDATE_LIMIT/);
 const src=join(home,'versions',VERSION);
 await assert.rejects(attachArt(src,new Map([['success',assets.get(index.plates[0].name)]])),{code:'EEXIST'});
 await verified(home,before,VERSION);
});

test('full download publishes only a complete payload, short lengths and ZIP tails are typed update errors',async t=>{
 const {act,home}=await fixture(t,{full:true});
 assert.equal((await act('download')).status,'downloaded');
 const {bundle}=await readState(home);
 const path=payloadPath(home,bundle.id);
 assert.deepEqual(await readdir(join(home,'online')),[bundle.id+'.pkg']);
 assert.equal(await readPayload(home,bundle,publicKey,async({zip})=>(await zip.read(zip.length)).toString()),'fixture');
 const original=await readFile(path);
 for(const data of [0,1,2,3,4,68,original.length-1].map(n=>original.subarray(0,n)).concat(Buffer.alloc(80,255))){
   await writeFile(path,data);
   await assert.rejects(readPayload(home,bundle,publicKey,()=>assert.fail('Unverified package')),e=>e instanceof UpdateError);
 }
 for(let n=0;n<4;n++){
   const zip=Buffer.alloc(n);
   await assert.rejects(extractProgram(home,{zip,m:{}}),e=>e instanceof UpdateError&&e.message==='UPDATE_ARCHIVE');
 }
});
test('setup locates a split ZIP signature and verifies the embedded bytes before any consumer',async t=>{
 const {home,assets}=await fixture(t,{full:true});
 const bundle={form:'setup',id:'b'.repeat(36),version:target},path=payloadPath(home,bundle.id);
 await mkdir(join(home,'online'));
 await writeFile(join(home,'installed.flag'),'fixture');
 const m=JSON.parse(assets.get('dexgraft-release.json'));
 const archive=Buffer.concat([Buffer.from([80,75,3,4]),Buffer.alloc(320*1024,37)]);
 const setup=Buffer.concat([Buffer.alloc(128*1024-2,55),archive,Buffer.from('suffix')]);
 Object.assign(m.setup,{bytes:setup.length,sha256:digest(setup)});
 Object.assign(m.portable,{bytes:archive.length,sha256:digest(archive)});
 async function save(){
   const raw=Buffer.from(JSON.stringify(m)),len=Buffer.alloc(4);
   len.writeUInt32LE(raw.length);
   await writeFile(path,Buffer.concat([len,raw,sign(null,raw,privateKey),setup]));
 }
 await save();
 const read=fn=>readPayload(home,bundle,publicKey,fn);
 await read(async({zip})=>{
   assert.equal(zip.length,archive.length);
   await assert.rejects(zip.read(zip.length),/UPDATE_FORMAT/);
   for(let p=0;p<zip.length;p+=65000){
     const part=archive.subarray(p,p+65000);
     assert.deepEqual(await zip.read(part.length),part);
   }
   await assert.rejects(zip.read(1),/UPDATE_ARCHIVE/);
 });
 const other=join(home,'other');
 await link(path,other);
 await assert.rejects(read(()=>assert.fail()),/UNSAFE_FILE/);
 await unlink(other);
 await assert.rejects(read(async()=>appendFile(path,'changed')),/UPDATE_CHANGED/);
 await save();
 await assert.rejects(read(async()=>{
   await appendFile(path,'changed');
   throw new UpdateError('ARCHIVE');
 }),/UPDATE_CHANGED/);
 m.portable.sha256='0'.repeat(64);
 await save();
 await assert.rejects(read(()=>assert.fail()),/UPDATE_DIGEST/);
});
test('ZIP extraction bounds each read and expanded output and preserves local I/O errors',async t=>{
 const root=await mkdtemp(join(tmpdir(),'dg-unpack-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const data=Buffer.alloc(410000,31),name=Buffer.from('runtime/node.exe');
 function make(method,compressed,size=data.length,interrupt=false){
   const local=Buffer.alloc(30);
   local.writeUInt32LE(0x04034b50);
   local.writeUInt16LE(method,8);
   local.writeUInt32LE(compressed.length,18);
   local.writeUInt32LE(size,22);
   local.writeUInt16LE(name.length,26);
   const body=Buffer.concat([local,name,compressed,Buffer.from([80,75,1,2])]);
   let pos=0;
   return {length:body.length,async read(n){
     assert.ok(n<=128*1024);
     if(interrupt&&pos>128*1024)throw Object.assign(Error('Local sharing violation'),{code:'EBUSY'});
     pos+=n;
     return body.subarray(pos-n,pos);
   }};
 }
 const unpack=async(dir,zip)=>{
   await mkdir(join(root,dir));
   return extractProgram(join(root,dir),{zip,m:{adapter}});
 };
 const deflated=deflateRawSync(data,{level:0});
 for(const [method,packed] of [[0,data],[8,deflated]]){
   const dir='test-'+method;
   // One valid entry only. The final complete-program fingerprint must fail.
   await assert.rejects(unpack(dir,make(method,packed)),/UPDATE_DIGEST/);
   assert.deepEqual(await readFile(join(root,dir,'runtime','node.exe')),data);
 }
 await assert.rejects(unpack('excess',make(8,deflateRawSync(data),3)),/UPDATE_ARCHIVE/);
 assert.equal((await readFile(join(root,'excess','runtime','node.exe'))).length,0);
 await assert.rejects(unpack('short',make(8,deflated.subarray(0,-10))),/UPDATE_ARCHIVE/);
 await assert.rejects(unpack('busy',make(8,deflated,data.length,true)),{code:'EBUSY'});
});
for(const full of [false,true])test('a changed install discards only the new '+(full?'payload':'adapter stage'),async t=>{
 const {home,act}=await fixture(t,{full,onAsset:async root=>{
   await writeState(root,{...await readState(root),last:'CONCURRENT'});
 }});
 const dir=join(home,full?'online':'staging');
 await mkdir(dir);await writeFile(join(dir,'keep.txt'),'untouched');
 await assert.rejects(act('download'),/STATE_CHANGED/);
 assert.equal((await readState(home)).last,'CONCURRENT');
 assert.deepEqual(await readdir(dir),['keep.txt']);
});
test('a failed lifecycle lock and an adapter import collision leave no uncommitted artifacts',async t=>{
 const full=await fixture(t,{full:true,onAsset:async root=>{
   const lock=join(root,'lifecycle.lock');
   await mkdir(lock);await writeFile(join(lock,'unknown'),'keep');
 }});
 await assert.rejects(full.act('download'),/INVALID_LOCK/);
 assert.deepEqual(await readdir(join(full.home,'online')),[]);
 const delta=await fixture(t),collision=join(delta.home,'versions',adapter);
 await mkdir(collision);await writeFile(join(collision,'other.txt'),'keep');
 await assert.rejects(delta.act('download'),/VERSION_COLLISION/);
 assert.deepEqual(await readdir(join(delta.home,'staging')),[]);
 assert.equal(await readFile(join(collision,'other.txt'),'utf8'),'keep');
});
test('signed product selects delta, schedules compatible auto-update and rolls back by product label',async t=>{
 const {home,runtime,calls,act}=await fixture(t);
 assert.equal((await act('status')).channel,PRODUCT_VERSION.includes('-')?'beta':'stable');
 await act('autoDownload',true);await act('autoInstall',true);
 const info=await act('auto');
 assert.equal(info.kind,'adapter');
 assert.equal(info.latest,target);
 assert.equal(info.adapterLatest,adapter);
 assert.equal(info.current,PRODUCT_VERSION);
 assert.equal(info.pending,target);
 assert.equal(info.hotCandidate,true);
 assert.equal(info.notify,false);
 assert.equal((await act('status')).hotCandidate,false);
 assert.equal(info.publishedAt,'2026-12-11T10:00:00.000Z');
 assert.ok(calls.at(-1).endsWith('.ptgz'));
 assert.equal((await act('check')).hotCandidate,false);
 assert.equal(calls.filter(url=>url.endsWith('.ptgz')).length,1);
 const state=await selectBoot(home,await readState(home));
 assert.equal(state.active,adapter);
 await verified(home,state,adapter);
 await confirmBoot(runtime,adapter);
 await assert.rejects(act('rollback',undefined,VERSION),/STATE_CHANGED/);
 const undo=await act('rollback',undefined,PRODUCT_VERSION);
 assert.equal(undo.current,target);assert.equal(undo.pending,PRODUCT_VERSION);
 assert.equal(undo.hotCandidate,false);
 assert.equal(undo.cancellable,false);
 await assert.rejects(act('rollback',undefined,PRODUCT_VERSION),/RESTART_REQUIRED/);
 assert.equal((await act('policy','manual')).pending,PRODUCT_VERSION);
 await assert.rejects(act('cancelInstall',undefined,PRODUCT_VERSION),/STATE_CHANGED/);
 assert.equal((await selectBoot(home,await readState(home))).active,VERSION);
});
test('opting in after a check queues the displayed release without waiting for the normal interval',async t=>{
 const {act,calls}=await fixture(t);
 assert.equal((await act('check')).notify,true);
 const policy=await act('autoUpdate',true);
 assert.equal(policy.autoUpdate,true);
 assert.equal(policy.pending,'');
 const updated=await act('auto');
 assert.equal(updated.pending,target);
 assert.equal(updated.hotCandidate,true);
 assert.equal(updated.notify,false);
 const count=calls.length;
 assert.equal((await act('auto')).hotCandidate,false);
 assert.equal(calls.length,count);
});

for(const full of [false,true])test('download-only keeps the reminder and opt-in reuses a verified '+(full?'full package':'adapter'),async t=>{
 const {act,calls}=await fixture(t,{full});
 assert.equal((await act('check')).notify,true);
 await act('autoDownload',true);
 const saved=await act('auto');
 assert.equal(saved.downloaded,target);
 assert.equal(saved.notify,true);
 assert.equal(saved.pending,'');
 assert.equal(saved.hotCandidate,false);
 assert.equal((await act('status')).notify,true);
 await act('autoUpdate',true);
 const updated=await act('auto');
 assert.equal(updated.pending,target);
 assert.equal(updated.notify,false);
 assert.equal(updated.hotCandidate,!full);
 assert.equal(calls.filter(url=>/\.(ptgz|zip)$/.test(url)).length,1);
});

test('desktop manual checks honor download-only without opting into installation or bypassing opt-out',async t=>{
 const {act,calls}=await fixture(t);
 await act('autoDownload',true);
 await act('autoCheck',false);
 assert.equal((await act('check')).downloaded,'');
 await act('autoCheck',true);
 const result=await act('check');
 assert.equal(result.downloaded,target);
 assert.equal(result.pending,'');
 assert.equal(result.hotCandidate,false);
 await act('check');
 assert.equal(calls.filter(url=>url.endsWith('.ptgz')).length,1);
});

test('a manual check can run an enabled policy but cannot bypass ignore, opt-out or invalid signatures',async t=>{
 const {act,assets,calls,home}=await fixture(t);
 const sig=assets.get('dexgraft-release.sig');
 await act('autoUpdate',true);
 sig[0]^=1;
 assert.equal((await act('check')).error,'UPDATE_SIGNATURE');
 assert.equal((await readState(home)).pending,'');
 sig[0]^=1;
 await act('autoUpdate',false);
 assert.equal((await act('check')).notify,true);
 await act('ignore',target);
 await act('autoUpdate',true);
 assert.equal((await act('check')).pending,'');
 assert(!calls.some(url=>url.endsWith('.ptgz')));
 await act('channel','beta');
 const updated=await act('check');
 assert.equal(updated.pending,target);
 assert.equal(updated.hotCandidate,true);
 assert.equal(calls.filter(url=>url.endsWith('.ptgz')).length,1);
});

for(const full of [false,true])test('only a matching queued '+(full?'bundle':'adapter')+' can be canceled, retried and reverified',async t=>{
 const {home,act,calls,source,runtime}=await fixture(t,{full});
 let now=Date.now();
 source.clock=()=>now;
 await act('autoUpdate',true);
 const queued=await act('auto');
 assert.equal(queued.cancellable,true);
 assert.equal(queued.pending,target);
 const before=await readState(home);
 for(const expected of [undefined,'','0.0.0',adapter])await assert.rejects(act('cancelInstall',undefined,expected),/STATE_CHANGED/);
 const cancel=()=>act('cancelInstall',undefined,target);
 for(const file of ['boot.pid','updates.lock','updates.lock.reclaim']) {
   await writeFile(join(home,file),'guard');
   await assert.rejects(cancel(),/MANAGER_BUSY/);
   const failed=await desktopAction({runtime,action:'cancelInstall',expected:target});
   assert.equal(failed.error,'MANAGER_BUSY');
   assert.equal(failed.pending,target);
   assert.equal(failed.cancellable,true);
   assert.equal(failed.livePending,undefined);
   assert.deepEqual(await readState(home),before);
   await unlink(join(home,file));
 }
 if(full){
   const journal=join(home,'online','switch.json');
   await writeFile(journal,'unresolved');
   await assert.rejects(cancel(),/MANAGER_BUSY/);
   await unlink(journal);
 }
 const status=await cancel();
 assert.equal(status.cancellable,false);
 assert.equal(status.last,'INSTALL_CANCELLED');
 assert.equal(status.held,target);
 assert.equal(status.notify,false);
 assert.equal(status.hotCandidate,false);
 assert.equal(status.pending,'');
 assert.equal(status.current,PRODUCT_VERSION);
 assert.equal(status.downloaded,target);
 assert.equal(status.installed,PRODUCT_VERSION);
 const saved=await readState(home);
 if(full) {
   assert.deepEqual(saved.bundle,{...before.bundle,queued:false});
   assert.equal(await readPayload(home,saved.bundle,publicKey,async({m})=>m.version),target);
 }else await verified(home,saved,adapter);
 await assert.rejects(cancel(),/STATE_CHANGED/);
 for(const action of ['auto','check']) {
   now+=13*3600_000;
   const r=await act(action);
   assert.equal(r.notify,false);
   assert.equal(r.pending,'');
   assert.equal(r.downloaded,target);
   assert.equal(r.hotCandidate,false);
 }
 const retried=await act('install',undefined,target);
 assert.equal(retried.pending,target);
 assert.equal(retried.cancellable,true);
 assert.equal(retried.last,'');
 assert.equal((await readState(home)).last,'');
 assert.equal((await act('status')).last,'');
 assert.equal(retried.hotCandidate,!full);
 assert.equal(calls.filter(url=>/\.(ptgz|zip)$/.test(url)).length,1);
 if(!full){
   const trial=await selectBoot(home,await readState(home));
   assert.equal(trial.trial,adapter);
   await assert.rejects(cancel(),/STATE_CHANGED/);
   const reverted=await selectBoot(home,trial);
   assert.equal(reverted.last,'UNCONFIRMED_BOOT');
   now+=13*3600_000;
   assert.equal((await act('auto')).pending,'');
   assert.equal((await act('download',target)).downloaded,target);
   assert.equal((await act('install',undefined,target)).hotCandidate,true);
 }
});
test('manual adapter install signals a live candidate only on the confirming request',async t=>{
 const {act}=await fixture(t);
 assert.equal((await act('download')).notify,true);
 assert.equal((await act('install',undefined,target)).hotCandidate,true);
 assert.equal((await act('status')).hotCandidate,false);
});

test('no automatic install of a previous unsigned GitHub release or a forged manifest',async t=>{
 const {act,r,assets,calls}=await fixture(t);
 const list=r.assets;r.assets=[];
 await act('channel','stable');await act('autoDownload',true);
 const manual=await act('auto');
 assert.equal(manual.manualOnly,true);assert.equal(manual.notify,false);
 assert.equal((await act('download')).error,'UPDATE_SIGNATURE');
 assert.ok(calls.every(url=>url.endsWith('/latest')));
 r.assets=list;assets.get('dexgraft-release.sig')[0]^=1;
 assert.equal((await act('download')).error,'UPDATE_SIGNATURE');
 assert.ok(!calls.some(url=>url.endsWith('.ptgz')));
});
test('switching channels discards staged intent and preserves an explicit Stable choice',async t=>{
 const {act}=await fixture(t);
 await act('channel','beta');
 assert.equal((await act('download')).downloaded,target);
 const reset=await act('channel','stable');
 assert.equal(reset.downloaded,'');assert.equal(reset.latest,'');
 assert.equal((await act('status')).channel,'stable');
 await assert.rejects(act('install',undefined,target),/STATE_CHANGED/);
});

const beta=target+'-beta.1';
async function stagedBeta(t,full){
 const f=await fixture(t,{full,product:beta});
 f.r.prerelease=true;
 assert.equal((await f.act('channel','stable')).channel,'stable');
 const file=join(f.home,'updates.json'),stable=await readFile(file);
 assert.equal((await f.act('channel','beta')).channel,'beta');
 assert.equal((await f.act('download')).downloaded,beta);
 return {...f,file,stable};
}
for(const full of [false,true]){
 const type=full?'bundle':'adapter';
 test('channel change under a live lifecycle lease keeps both prior records: '+type,async t=>{
   const {home,act,file}=await stagedBeta(t,full);
   const before=await readState(home),policy=await readFile(file);
   const lease=await createLease(join(home,'updates.lock'),'update');
   try{
     assert.equal((await act('channel','stable')).error,'UPDATE_BUSY');
     checkLease(lease.file,lease,'update');
     assert.deepEqual(await readFile(file),policy);
     assert.deepEqual(await readState(home),before);
   }finally{await releaseLease(lease);}
   await locked(home,async()=>{
     await assert.rejects(act('channel','stable'),/MANAGER_BUSY/);
     assert.deepEqual(await readFile(file),policy);
     assert.deepEqual(await readState(home),before);
   });
   assert.equal((await act('status')).channel,'beta');
   assert.equal((await act('channel','beta')).downloaded,beta);
   const changed=await act('channel','stable');
   assert.equal(changed.downloaded,'');assert.equal(changed.channel,'stable');
   await assert.rejects(act('install',undefined,beta),/STATE_CHANGED/);
   assert.equal((await act('status')).pending,'');
 });
 test('channel change interrupted at policy publication is safe to retry: '+type,async t=>{
   const {home,act,file,runtime}=await stagedBeta(t,full);
   const policy=await readFile(file);
   // Exit without finally blocks, leaving real abandoned leases for the retry.
   const child=spawnSync(process.execPath,['--input-type=module','-e',`
     import fs from 'node:fs/promises';
     import {syncBuiltinESMExports} from 'node:module';
     import {perform} from ${JSON.stringify(new URL('../src/lifecycle.mjs',import.meta.url).href)};
     const rename=fs.rename;
     fs.rename=(from,to)=>{if(to===process.argv[2])process.exit(42);return rename(from,to)};
     syncBuiltinESMExports();
     await perform({runtime:process.argv[1],action:'channel',value:'stable'});
   `,runtime,file],{windowsHide:true,timeout:20000});
   assert.equal(child.status,42,String(child.stderr));
   assert.deepEqual(await readFile(file),policy);
   const raw=await readState(home);
   assert.equal(raw.downloaded,'');assert.equal(raw.bundle,undefined);
   const retry=await act('channel','stable');
   assert.equal(retry.channel,'stable');assert.equal(retry.error,undefined);
   assert.equal(retry.downloaded,'');assert.equal(retry.pending,'');
   await assert.rejects(act('install',undefined,beta),/STATE_CHANGED/);
   assert.equal((await act('status')).pending,'');
 });
 test('old split Stable policy cannot offer, manually or automatically install a Beta '+type,async t=>{
   const {home,act,file,stable}=await stagedBeta(t,full);
   await writeFile(file,stable); // Pre-fix interrupted switch left current.json unchanged.
   const info=await act('status');
   assert.equal(info.channel,'stable');assert.equal(info.downloaded,'');
   await assert.rejects(act('install',undefined,beta),/STATE_CHANGED/);
   await assert.rejects(act('install'),/STATE_CHANGED/);
   await act('autoUpdate',true);
   for(const action of ['auto','check']){
     const value=await act(action);
     assert.equal(value.error,'UPDATE_RESPONSE');
     assert.equal(value.pending,'');assert.equal(value.downloaded,'');
     assert(!value.hotCandidate&&!value.nativeCandidate);
   }
   const reset=await act('channel','stable');
   assert.equal(reset.channel,'stable');assert.equal(reset.downloaded,'');
   const state=await readState(home);
   assert.equal(state.downloaded,'');assert.equal(state.bundle,undefined);
   assert.equal(state.pending,'');
   if(full)assert.deepEqual(await readdir(join(home,'online')),[]);
   assert.equal((await act('channel','beta')).downloaded,'');
   const automatic=await act('auto');
   assert.equal(automatic.pending,beta);assert.equal(automatic.cancellable,true);
   const canceled=await act('cancelInstall',undefined,beta);
   assert.equal(canceled.last,'INSTALL_CANCELLED');assert.equal(canceled.downloaded,beta);
   const changed=await act('channel','stable');
   assert.equal(changed.last,'');assert.equal(changed.downloaded,'');
   assert.equal((await readState(home)).last,'');
   assert.equal((await act('status')).last,'');
   assert.equal(changed.held,beta,'do not re-enable automatic installation of a canceled target');
   const boot=await selectBoot(home,await readState(home));
   assert.equal(boot.active,VERSION);assert.equal(boot.last,'');
   await act('channel','beta');
   assert.equal((await act('auto')).pending,'');
   assert.equal((await act('download',beta)).downloaded,beta);
   assert.equal((await act('install',undefined,beta)).pending,beta);
 });
 test('ignore a completed '+type+' fetch if policy changed before local staging',async t=>{
   const {home,act,file,stable}=await stagedBeta(t,full);
   await act('channel','stable');
   await act('channel','beta');
   await act('autoUpdate',true);
   const rename=fs.rename;
   let switched=false;
   const hook=t.mock.method(fs,'rename',async(from,to)=>{
     if(to===join(home,'lifecycle.lock')&&!switched){
       switched=true;await writeFile(file,stable);
     }
     return rename(from,to);
   });
   syncBuiltinESMExports();
   try{await assert.rejects(act('auto'),/STATE_CHANGED/);}
   finally{hook.mock.restore();syncBuiltinESMExports();}
   assert(switched);
   const state=await readState(home);
   assert.equal(state.downloaded,'');assert.equal(state.pending,'');assert.equal(state.bundle,undefined);
   assert.deepEqual(await readdir(join(home,full?'online':'staging')),[]);
 });
}

// Force a legal second writer between the fetch lease and publication.
async function interceptRename(t,file,intervene,run){
 const rename=fs.rename;
 let seen=false;
 const hook=t.mock.method(fs,'rename',async(from,to)=>{
   if(to===file&&!seen){seen=true;await intervene();}
   return rename(from,to);
 });
 syncBuiltinESMExports();
 try{await run();assert(seen);}
 finally{hook.mock.restore();syncBuiltinESMExports();}
}
for(const full of [false,true]){
 const type=full?'bundle':'adapter';
 test('auto '+type+' staging honors policy revocation, snooze and ignore at commit time',async t=>{
   const {home,act,source}=await fixture(t,{full});
   const dir=join(home,full?'online':'staging');
   let now=Date.now();
   source.clock=()=>now;
   const attempt=async(action,policy,change,value)=>{
     assert.equal((await act('policy',policy)).autoDownload,true);
     now+=25*3600_000;
     const before=await readState(home);
     await interceptRename(t,join(home,'lifecycle.lock'),async()=>{
       assert.equal((await act(change,value)).error,undefined);
     },()=>assert.rejects(act(action),/STATE_CHANGED/));
     assert.deepEqual(await readState(home),before);
     const status=await act('status');
     assert.equal(status.pending,'');
     assert.equal(status.downloaded,'');
     assert.deepEqual(await readdir(dir),[]);
     return status;
   };
   assert.equal((await attempt('auto','install','policy','manual')).autoCheck,false);
   assert.equal((await attempt('check','install','policy','download')).autoInstall,false);
   assert.equal((await attempt('auto','download','autoDownload',false)).autoDownload,false);
   assert((await attempt('auto','install','later',target)).remindAt>now);
   assert.equal((await attempt('check','install','ignore',target)).ignored,target);
   // A deliberate, version-bound download and installation remain available.
   await act('policy','manual');
   assert.equal((await act('download',target)).downloaded,target);
   assert.equal((await act('install',undefined,target)).pending,target);
 });
 test('auto '+type+' rechecks a reused download and leaves it intact for manual installation',async t=>{
   const {home,act}=await fixture(t,{full});
   assert.equal((await act('download',target)).downloaded,target);
   await act('policy','install');
   const before=await readState(home);
   await interceptRename(t,join(home,'lifecycle.lock'),async()=>{
     assert.equal((await act('policy','manual')).autoUpdate,false);
   },()=>assert.rejects(act('auto'),/STATE_CHANGED/));
   assert.deepEqual(await readState(home),before);
   assert.equal((await act('status')).downloaded,target);
   assert.equal((await act('install',undefined,target)).pending,target);
 });
 test('auto '+type+' discards only its new payload if another updater wins the commit lease',async t=>{
   const {home,act}=await fixture(t,{full});
   await act('policy','install');
   const dir=join(home,full?'online':'staging');
   await mkdir(dir);await writeFile(join(dir,'keep.txt'),'untouched');
   const before=await readState(home);
   let lease;
   try{
     await interceptRename(t,join(home,'lifecycle.lock'),async()=>{
       lease=await createLease(join(home,'updates.lock'),'update');
     },()=>assert.rejects(act('auto'),/UPDATE_BUSY/));
     checkLease(lease.file,lease,'update');
     assert.deepEqual(await readState(home),before);
     assert.deepEqual(await readdir(dir),['keep.txt']);
   }finally{if(lease)await releaseLease(lease);}
 });
 test('auto '+type+' publication keeps the policy lease through staging and recovers dead locks without reentry',async t=>{
   const {home,act}=await fixture(t,{full});
   await act('policy','install');
   const update=join(home,'updates.lock'),guard=update+'.reclaim';
   const dead='2147483647 12345678-0000-0000-0000-0123456789ab';
   await interceptRename(t,join(home,'lifecycle.lock'),async()=>{
     await writeFile(update,dead,{flag:'wx'});await writeFile(guard,dead,{flag:'wx'});
   },()=>interceptRename(t,join(home,'current.json'),async()=>{
     assert.equal((await act('policy','manual')).error,'UPDATE_BUSY');
   },async()=>assert.equal((await act('auto')).pending,target)));
   await assert.rejects(readFile(update),{code:'ENOENT'});
   await assert.rejects(readFile(guard),{code:'ENOENT'});
   assert.equal((await act('status')).autoUpdate,true);
 });
}

test('full rollback replaces canceled state; a queued rollback cannot be canceled or queued twice',async t=>{
 const {home,act}=await fixture(t,{full:true});
 const prior='1.0.0';
 const s=await readState(home);
 s.restore={id:'00000000-0000-0000-0000-000000000000',version:prior,hash:'0'.repeat(64)};
 await writeState(home,{...s,testing:'ready'});
 assert.equal((await act('status')).confirming,true);
 await assert.rejects(act('rollback',undefined,prior),/RESTART_REQUIRED/);
 await writeState(home,s);
 assert.equal((await act('status')).confirming,false);
 await act('download',target);
 await act('install',undefined,target);
 assert.equal((await act('cancelInstall',undefined,target)).last,'INSTALL_CANCELLED');
 const result=await act('rollback',undefined,prior);
 assert.equal(result.pending,prior);assert.equal(result.previous,prior);
 assert.equal(result.downloaded,'');assert.equal(result.cancellable,false);
 assert.equal(result.last,'');assert.equal((await readState(home)).last,'');
 await assert.rejects(act('rollback',undefined,prior),/RESTART_REQUIRED/);
 await assert.rejects(act('cancelInstall',undefined,prior),/STATE_CHANGED/);
});

test('a slow full download streams past the idle deadline, restarts at the header and publishes once',async t=>{
 const {home,runtime,source,assets,r}=await fixture(t,{full:true});
 const meta=JSON.parse(assets.get('dexgraft-release.json'));
 const chunk=Buffer.alloc(128*1024,37),count=10,bytes=count*chunk.length;
 const name=meta.portable.name;
 Object.assign(meta.portable,{bytes,sha256:digest(Buffer.concat(Array(count).fill(chunk)))});
 r.assets.find(row=>row.name===name).size=bytes;
 const raw=Buffer.from(JSON.stringify(meta));
 assets.set('dexgraft-release.json',raw);
 assets.set('dexgraft-release.sig',sign(null,raw,privateKey));
 const get=source.fetcher,progress=[],seen=[],dir=join(home,'online');
 let attempts=0;
 source.retryMs=0;source.timeout=400;
 source.fetcher=async(url,options)=>{
   if(!url.endsWith(name))return get(url,options);
   const attempt=++attempts;
   let n=0;
   return new Response(new ReadableStream({async pull(c){
     if(attempt===1) {
       if(!n++)c.enqueue(Buffer.alloc(chunk.length,8));
       return new Promise(()=>{});
     }
     await delay(70);
     if(++n<=count)c.enqueue(chunk);
     else c.close();
   }}));
 };
 const result=await perform({runtime,source,action:'download',onProgress:({received})=>{
   progress.push(received);
   if(received>0&&received<bytes){
     // Observe this exact write before the next chunk or final rename. The
     // downloader tolerates listener exceptions, so count every sample below.
     const names=readdirSync(dir);
     seen.push([names.length,names[0].endsWith('.pkg.tmp'),statSync(join(dir,names[0])).size]);
   }
 }});
 assert.equal(result.status,'downloaded',result.error);
 assert.equal(attempts,2);
 assert.equal(progress[0],0);assert.equal(progress.at(-1),bytes);
 assert(progress.every((v,i)=>!i||progress[i-1]<v));
 assert(seen.length>=2);
 assert.equal(seen.length,progress.length-2);
 for(const [n,temp,size] of seen)assert(n===1&&temp&&size>raw.length+68&&size<raw.length+68+bytes);
 const {bundle}=await readState(home);
 assert.deepEqual(await readdir(dir),[bundle.id+'.pkg']);
 await readPayload(home,bundle,publicKey,async({zip})=>assert.deepEqual(await zip.read(chunk.length),chunk));
});

test('cancel a streamed full download without retry, lease leaks or partial publication',async t=>{
 const {home,source,runtime,act}=await fixture(t,{full:true});
 const get=source.fetcher,stop=new AbortController();
 let attempts=0;
 source.fetcher=(url,options)=>{
   if(!url.endsWith('.zip'))return get(url,options);
   attempts++;
   return new Response(new ReadableStream({start(c){c.enqueue(Buffer.from('p'));}}));
 };
 const before=await readState(home);
 const result=await perform({runtime,source,action:'download',signal:stop.signal,
   onProgress:({received})=>{if(received===1)stop.abort('PRIVATE');}});
 assert.equal(result.error,'UPDATE_CANCELLED');
 assert.equal(attempts,1);
 assert.deepEqual(await readState(home),before);
 assert.deepEqual(await readdir(join(home,'online')),[]);
 assert(!readdirSync(home).includes('updates.lock'));
 source.fetcher=get;
 assert.equal((await act('download')).downloaded,target);
});

test('cancel during a manifest lookup without treating it as a failed check',async t=>{
 const {home,source,runtime,act}=await fixture(t);
 const stop=new AbortController(),get=source.fetcher;
 source.fetcher=(url,options)=>{
   if(!url.endsWith('.json'))return get(url,options);
   queueMicrotask(()=>stop.abort());
   return new Promise(()=>{});
 };
 const result=await perform({runtime,source,action:'download',signal:stop.signal});
 assert.equal(result.error,'UPDATE_CANCELLED');
 assert.equal((await act('status')).failedAt,'');
 assert(!readdirSync(home).includes('updates.lock'));
});

test('failed full downloads preserve existing files and never publish partial or invalid data',async t=>{
 const {home,source,act}=await fixture(t,{full:true});
 const dir=join(home,'online');
 await mkdir(dir);await writeFile(join(dir,'keep.txt'),'keep');
 const get=source.fetcher;
 source.retryMs=0;
 for(const [error,reply] of [
   ['DIGEST',()=>new Response('changed')],['DIGEST',()=>new Response('short')],
   ['LIMIT',()=>new Response('oversize')],['LIMIT',()=>new Response('fixture',{headers:{'Content-Length':'8'}})],
   ['REDIRECT',()=>Response.redirect('https://unapproved.invalid/file')],
   ['NETWORK',()=>{throw Error('private');}]
 ]){
   source.fetcher=(url,options)=>url.endsWith('.zip')?reply():get(url,options);
   assert.equal((await act('download')).error,'UPDATE_'+error);
   assert.deepEqual(await readdir(dir),['keep.txt']);
 }
 source.fetcher=get;
 for(const step of ['write','sync','rename']){
   const open=fs.open,rename=fs.rename;
   const fail=()=>{throw Object.assign(Error('locked'),{code:'EBUSY'});};
   const hook=step==='rename'?t.mock.method(fs,'rename',(tmp,path)=>tmp.endsWith('.pkg.tmp')?fail():rename(tmp,path)):
     t.mock.method(fs,'open',async(path,...args)=>{
       const handle=await open(path,...args);
       if(path.endsWith('.pkg.tmp'))handle[step]=fail;
       return handle;
     });
   syncBuiltinESMExports();
   try{assert.equal((await act('download')).error,'UPDATE_STORAGE');}
   finally{hook.mock.restore();syncBuiltinESMExports();}
   assert.deepEqual(await readdir(dir),['keep.txt']);
   assert.equal((await readState(home)).bundle,undefined);
 }
});
