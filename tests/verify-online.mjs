// Exercise the real release files with ephemeral signing keys. No host or network access.
import {generateKeyPairSync} from 'node:crypto';
import {mkdtemp,readFile,writeFile,cp,rm,mkdir,unlink,open} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {realpath} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {createSourceArchive} from './source-archive.mjs';
import {assemble} from '../scripts/publish.mjs';
import {spawnSync} from 'node:child_process';
import {applyFull,recoverInterrupted} from '../src/full-update.mjs';
import {readState,writeState,treeHash,selectBoot,finishBoot,locked,fileDigest} from '../src/version-store.mjs';

import {VERSION,PRODUCT_VERSION} from '../src/settings.mjs';
import {payloadPath} from '../src/product-release.mjs';

const build=resolve(process.argv[2]);
const {execute}=await import(pathToFileURL(join(build,'portable','bootstrap','controller.mjs')));
const dir=await mkdtemp(join(await realpath(tmpdir()),'dg-bundle-'));
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const tag='v'+PRODUCT_VERSION;
const prefix='DexGraft-'+PRODUCT_VERSION;
const old='0.0.1';
try{
 const sourceZip=join(dir,prefix+'-Source.zip');
 await createSourceArchive(sourceZip);
 const assets=await assemble({build,sourceZip,privateKey,tag},publicKey);
 const release={tag_name:tag,draft:false,prerelease:tag.includes('-'),body:'fixture',
   assets:[...assets].map(([name,b])=>({name,size:b.length,state:'uploaded'}))};
 for(const form of ['setup','portable']){
   const home=join(dir,'隔离 '+form),runtime=join(home,'.runtime');
   await cp(join(build,'portable'),home,{recursive:true});
   await mkdir(runtime);
   if(form==='setup')await writeFile(join(home,'installed.flag'),'0.15.0');
   for(const file of ['settings.json','privacy.json','overview-cache.json'])
     await writeFile(join(runtime,file),'fixture only');
   const version=join(home,'versions',VERSION),settings=join(version,'src','settings.mjs');
   await writeFile(settings,(await readFile(settings,'utf8')).replace(PRODUCT_VERSION,old));
   const before=await readState(home);
   before.hashes[VERSION]=await treeHash(version,VERSION);await writeState(home,before);
   const {perform}=await import(pathToFileURL(join(version,'src','lifecycle.mjs')));
   const fetched=[];
   const source={repo:'fixture/only',publicKey,product:true,fetcher:async url=>{
     fetched.push(url);
     if(url.includes('/releases?'))return Response.json([release]);
     if(url.endsWith('/latest'))return release.prerelease?new Response(null,{status:404}):Response.json(release);
     return new Response(assets.get(url.split('/').pop()));
   }};
   const act=(action,value)=>perform({runtime,source,action,value});
   await act('channel','beta');
   const view=await act('check');
   assert.equal(view.current,old);
   assert.equal(view.latest,PRODUCT_VERSION);
   assert.equal(view.kind,'full');
   assert.equal(view.distribution,form);
   const lock=join(runtime,'active.lock');
   await writeFile(lock,String(process.pid));
   const down=await act('download',PRODUCT_VERSION);
   assert.equal(down.downloaded,PRODUCT_VERSION,down.error);
   assert.ok(fetched.at(-1).endsWith(form==='setup'?'Setup-x64.exe':'Portable-x64.zip'));
   const queue=await perform({runtime,source,action:'install',expected:down.downloaded});
   assert.equal(queue.pending,PRODUCT_VERSION);
   const probes={host:async()=>({trusted:true,capable:true,running:true}),handoff:()=>{throw Error('LIVE_HANDOFF')}};
   await execute(home,'start',[],probes);
   assert.equal(await readFile(lock,'utf8'),String(process.pid));
   assert.equal((await readState(home)).active,VERSION);
   await unlink(lock);
   probes.host=async()=>({trusted:true,capable:true,running:false});
   probes.handoff=async()=>({simulated:true});
   assert.equal((await execute(home,'start',[],probes)).simulated,true);
   const apply=(hook)=>locked(home,async()=>applyFull(home,await readState(home),async()=>{},publicKey,hook));
   if(form==='setup'){
     const pkg=payloadPath(home,(await readState(home)).bundle.id);
     const original=await fileDigest(pkg,180*1024*1024+8260);
     async function toggle(){
       const handle=await open(pkg,'r+'),byte=Buffer.alloc(1);
       try{
         const pos=(await handle.stat()).size-1;
         assert.equal((await handle.read(byte,0,1,pos)).bytesRead,1);
         byte[0]^=1;
         assert.equal((await handle.write(byte,0,1,pos)).bytesWritten,1);
       }finally{await handle.close()}
     }
     await toggle();
     await assert.rejects(apply(),/UPDATE_DIGEST/);
     await toggle();
     await assert.rejects(apply(n=>{
       if(n==='versions')throw Object.assign(Error('Temporary file contention'),{code:'EBUSY'});
     }),{code:'EBUSY'});
     assert.equal((await readState(home)).bundle.queued,true);
     assert.equal(await fileDigest(pkg,180*1024*1024+8260),original);
     assert.equal(await treeHash(version,VERSION),before.hashes[VERSION]);
   }
   assert.equal(await apply(),PRODUCT_VERSION);
   const boot=await selectBoot(home,await readState(home));
   assert.equal(boot.testing,'started');
   if(form==='setup'){
     await finishBoot(home,VERSION);
     const current=await import(pathToFileURL(join(version,'src','lifecycle.mjs'))+'?current');
     const rollback=await current.perform({runtime,source,action:'rollback',expected:old});
     assert.equal(rollback.pending,old);
   }
   if(form==='setup'){
     // Simulate power loss during a rollback, after the old versions directory moved.
     const module=new URL('../src/full-update.mjs',import.meta.url);
     const store=new URL('../src/version-store.mjs',import.meta.url);
     const crash=spawnSync(process.execPath,['--input-type=module','-e',
       'import {applyFull} from '+JSON.stringify(module.href)+';import {readState} from '+JSON.stringify(store.href)+
       ';const h=process.argv[1];await applyFull(h,await readState(h),async()=>{},undefined,n=>{if(n==="versions")process.exit(77)})',home],
       {windowsHide:true,timeout:60000});
     assert.equal(crash.status,77,crash.stderr?.toString());
     await assert.rejects(recoverInterrupted(home,async()=>{throw Error('LIVE')}),/LIVE/);
     assert.equal(await recoverInterrupted(home,async()=>{}),PRODUCT_VERSION);
     console.log('PASS interrupted product transaction recovered without running either tree');
   }
   await execute(home,'repair',[],{...probes,links:async()=>({ok:true,changed:0})});
   const repaired=await readState(home);
   assert.equal(repaired.last,'ROLLBACK_PENDING');
   assert.equal(form==='setup'?repaired.revert:repaired.testing,form==='setup'?true:'started');
   assert.equal(await apply(),old);
   assert.equal(await treeHash(version,VERSION),before.hashes[VERSION]);
   for(const file of ['settings.json','privacy.json','overview-cache.json'])
     assert.equal(await readFile(join(runtime,file),'utf8'),'fixture only');
   console.log('PASS',form,'cold full upgrade, data preservation,',form==='setup'?'tamper, interrupted exchange and manual rollback':'unconfirmed boot auto-revert');
 }
}finally{await rm(dir,{recursive:true,force:true,maxRetries:4})}
