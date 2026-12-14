// Exercise the release writer offline. The temporary signing key stays in RAM.
// Alternatively verify an existing release with --verify <dir> <public-key.pem>.
import {deepEqual,equal,ok,rejects,throws} from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {buildRelease} from '../scripts/sign-release.mjs';
import {VERSION,NATIVE_BASE} from '../src/settings.mjs';
import {digest,manifestName,signatureName,packageName,verifyManifest,unpackEntries,maxPackage} from '../src/update-package.mjs';

const project=fileURLToPath(new URL('../',import.meta.url));
const args=process.argv.slice(2);
const stable100=args.at(-2)==='--stable100-verifier'?args.splice(-2)[1]:null;
const beta5=args.at(-2)==='--beta5-verifier'?args.splice(-2)[1]:null;
const beta3=args.at(-2)==='--beta3-verifier'?args.splice(-2)[1]:null;
const beta2=args.at(-2)==='--beta2-verifier'?args.splice(-2)[1]:null;
const beta1=args.at(-2)==='--beta1-verifier'?args.splice(-2)[1]:null;
const beta=args.at(-2)==='--beta-verifier'?args.splice(-2)[1]:null;
const preview5=args.at(-2)==='--preview5-verifier'?args.splice(-2)[1]:null;
const preview4=args.at(-2)==='--preview4-verifier'?args.splice(-2)[1]:null;
const preview=args.at(-2)==='--preview-verifier'?args.splice(-2)[1]:null;
const r1=args.length===3 && args[1]==='--r1-verifier'?args.splice(1)[1]:null;
const verifyOnly=args[0]==='--verify';
if (args.length!==(verifyOnly?3:1)) throw Error('Expected <new-test-folder> or --verify <release-folder> <public-key.pem>');
const dir=resolve(args[verifyOnly?1:0]);

const notice='DexGraft-'+VERSION+'-Notices.txt';
let key;
if (verifyOnly) key=await readFile(resolve(args[2]));
else {
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  key=publicKey;
  const {assets}=await buildRelease({root:project,version:VERSION,privateKey});
  deepEqual([...assets.keys()],[manifestName,signatureName,packageName(VERSION),notice]);
  await mkdir(dir,{mode:0o700});
  for(const [name,bytes] of assets) await writeFile(join(dir,name),bytes,{flag:'wx',mode:0o600});
  if(r1){
    // The review harness extracts only this original pure verification module.
    // Pin its exact bytes before evaluating it. No historical launcher runs.
    const code=await readFile(r1);
    equal(digest(code),'eb744c2c4f2d878884d8501c4d84d3c7d8125b518709b1b0db9785cebee3586d');
    const legacy=await import('data:text/javascript;base64,'+code.toString('base64'));
    throws(()=>legacy.verifyManifest(assets.get(manifestName),assets.get(signatureName),key,VERSION),/UPDATE_MANIFEST/);
    console.log('PASS pinned R1 verifier rejects the signed native-dependent package');
  }
  if(preview){
    const code=await readFile(preview);
    equal(digest(code),'fa0406df1c1122f92d3acfe0fdc7e88b5ae7262029b6487cd7fcd1c467d089c7');
    const previous=await import('data:text/javascript;base64,'+code.toString('base64'));
    equal(previous.nativeBase,'0.15.0.3');
    throws(()=>previous.verifyManifest(assets.get(manifestName),assets.get(signatureName),key,VERSION,previous.nativeBase),/UPDATE_NATIVE_REQUIRED/);
    console.log('PASS pinned 0.15.0.3 verifier rejects the signed native-dependent package');
  }
  if(preview4){
    const code=await readFile(preview4);
    equal(digest(code),'ecf2fbf07450a3bb768758d0889664bf5d43a1011dc389d959cd564262fb382a');
    const previous=await import('data:text/javascript;base64,'+code.toString('base64'));
    equal(previous.nativeBase,'0.15.0.4');
    throws(()=>previous.verifyManifest(assets.get(manifestName),assets.get(signatureName),key,VERSION,previous.nativeBase),/UPDATE_NATIVE_REQUIRED/);
    console.log('PASS pinned 0.15.0.4 verifier rejects the signed native-dependent package');
  }
  if(preview5){
    const code=await readFile(preview5);
    equal(digest(code),'2db7d81a80b9aab219f154026c3cfe289c459036f780aa8a95f4510911bf2564');
    const previous=await import('data:text/javascript;base64,'+code.toString('base64'));
    equal(previous.nativeBase,'0.15.0.5');
    throws(()=>previous.verifyManifest(assets.get(manifestName),assets.get(signatureName),key,VERSION,previous.nativeBase),/UPDATE_NATIVE_REQUIRED/);
    console.log('PASS pinned 0.15.0.5 verifier rejects the signed native-dependent package');
  }
  if(beta){
    const code=await readFile(beta);
    equal(digest(code),'ac4247ad93a24e14fcfcf1536a7a1861d88de23a4bcb3ca0666fd686af970dde');
    const previous=await import('data:text/javascript;base64,'+code.toString('base64'));
    equal(previous.nativeBase,'0.15.0.6');
    throws(()=>previous.verifyManifest(assets.get(manifestName),assets.get(signatureName),key,VERSION,previous.nativeBase),/UPDATE_NATIVE_REQUIRED/);
    console.log('PASS pinned v1.0.0-beta verifier rejects the signed native-dependent package');
  }
  if(beta1){
    const code=await readFile(beta1);
    equal(digest(code),'27e19db93e870f4044d5b231d75111e90b9d665ffbac018bb1400bede20636f8');
    const previous=await import('data:text/javascript;base64,'+code.toString('base64'));
    equal(previous.nativeBase,'0.15.0.7');
    throws(()=>previous.verifyManifest(assets.get(manifestName),assets.get(signatureName),key,VERSION,previous.nativeBase),/UPDATE_NATIVE_REQUIRED/);
    console.log('PASS pinned v1.0.0-beta.1 verifier rejects the signed native-dependent package');
  }
  if(beta2){
    const code=await readFile(beta2);
    equal(digest(code),'8005df013267a64fcd87d015a157703b92f8dd4d83bb01071b8ae505b4275dcf');
    const previous=await import('data:text/javascript;base64,'+code.toString('base64'));
    equal(previous.nativeBase,'0.15.0.8');
    throws(()=>previous.verifyManifest(assets.get(manifestName),assets.get(signatureName),key,VERSION,previous.nativeBase),/UPDATE_NATIVE_REQUIRED/);
    console.log('PASS pinned v1.0.0-beta.2 verifier rejects the signed native-dependent package');
  }
  if(beta3){
    const code=await readFile(beta3);
    equal(digest(code),'b92eddba248333aeb44e696f2ef42c1b1fadcb5a83b3354b9fbfaf6eed854604');
    const previous=await import('data:text/javascript;base64,'+code.toString('base64'));
    equal(previous.nativeBase,'0.15.0.9');
    throws(()=>previous.verifyManifest(assets.get(manifestName),assets.get(signatureName),key,VERSION,previous.nativeBase),/UPDATE_NATIVE_REQUIRED/);
    console.log('PASS pinned v1.0.0-beta.3 verifier rejects the signed native-dependent package');
  }
  if(beta5){
    const code=await readFile(beta5);
    equal(digest(code),'2db5b3c24593b515e8d1c91d49ab206268d1ea85fed638eea3a01d54fde32153');
    const previous=await import('data:text/javascript;base64,'+code.toString('base64'));
    equal(previous.nativeBase,'0.15.0.11');
    throws(()=>previous.verifyManifest(assets.get(manifestName),assets.get(signatureName),key,VERSION,previous.nativeBase),/UPDATE_NATIVE_REQUIRED/);
    console.log('PASS pinned v1.0.0-beta.5 verifier rejects the signed native-dependent package');
  }
  if(stable100){
    const code=await readFile(stable100);
    equal(digest(code),'c43a150ab3c22070e72d5386ac754add283012ca21d67f68908e41cc9098d3f5');
    const previous=await import('data:text/javascript;base64,'+code.toString('base64'));
    equal(previous.nativeBase,'0.15.0.12');
    throws(()=>previous.verifyManifest(assets.get(manifestName),assets.get(signatureName),key,VERSION,previous.nativeBase),/UPDATE_NATIVE_REQUIRED/);
    console.log('PASS pinned v1.0.0 verifier rejects the signed native-dependent package');
  }
  console.log('Offline test assets only. No production signing key was used.');
}

async function verify(read) {
  const manifest=verifyManifest(await read(manifestName),await read(signatureName),key,VERSION,NATIVE_BASE);
  const pkg=await read(packageName(VERSION));
  ok(pkg.length<=maxPackage);
  equal(pkg.length,manifest.bytes);
  equal(digest(pkg),manifest.sha256);
  const rows=JSON.parse(gunzipSync(pkg,{maxOutputLength:16*1024*1024}));
  const files=unpackEntries(rows,VERSION);
  const embedded=files.get('src/distribution-notices.mjs');
  ok(embedded,'The signed update lacks its notices');
  const lines=embedded.toString('utf8').split(/\r\n|[\n\r\u2028\u2029]/);
  ok(lines.every(line=>line.startsWith('// ')),'The notice module must contain comments only');
  const decoded=embedded.toString('utf8').replace(/^\/\/ /gm,'');
  const sidecar=await read(notice);
  equal(digest(Buffer.from(decoded)),digest(sidecar),'Standalone notices differ from the signed update');
  const sections=[];
  for (const path of ['LICENSE','THIRD_PARTY_NOTICES.md','PRIVACY.md','licenses/agy-powertools-LICENSE.txt','licenses/Node-LICENSE.txt','licenses/Node-extra.txt']) {
    sections.push('===== '+path+' =====\n'+await readFile(join(project,path),'utf8'));
  }
  equal(digest(sidecar),digest(Buffer.from(sections.join('\n\n'))),'Notices differ from the release sources');
}
const read=name=>readFile(join(dir,name));
await verify(read);
if(!verifyOnly) {
  for(const target of [manifestName,signatureName,packageName(VERSION),notice]){
    await rejects(verify(async name=>{
      const bytes=await read(name);
      if(name===target) bytes[Math.floor(bytes.length/2)]^=1;
      return bytes;
    }),target+' tampering should be detected');
  }
  console.log('PASS all four independent tampering tests (manifest, signature, package, notices)');
}
console.log('PASS signed archive, manifest, standalone notices and six embedded distribution documents');
