// Exercise the release writer offline. The temporary signing key stays in RAM.
// Alternatively verify an existing release with --verify <dir> <public-key.pem>.
import {deepEqual,equal,ok,rejects,throws} from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildBundleRelease} from '../scripts/sign-release.mjs';
import {VERSION,NATIVE_BASE,PRODUCT_VERSION} from '../src/settings.mjs';
import {digest,manifestName,signatureName,packageName,verifyManifest,plainDir} from '../src/update-package.mjs';
import {bytes} from '../src/version-store.mjs';
import {bundleLimits,parseIndex,unpackAdapter} from '../src/adapter-bundles.mjs';

const project=fileURLToPath(new URL('../',import.meta.url));
const args=process.argv.slice(2);
// Keep the CLI order fixed and reject unrecognized, duplicate or out-of-order flags.
const history=JSON.parse(await readFile(join(project,'scripts/review-history.json'),'utf8'));
const verifiers=[];
for(const row of history){
  if(args[1]==='--'+row.id+'-verifier'&&args[2]&&!args[2].startsWith('--')){
    verifiers.push([row,args.splice(1,2)[1]]);
  }
}
const verifyOnly=args[0]==='--verify';
if (args.length!==(verifyOnly?3:1)||(verifyOnly&&verifiers.length)) throw Error('Expected <new-test-folder> or --verify <release-folder> <public-key.pem>');
const dir=resolve(args[verifyOnly?1:0]);

const notice='DexGraft-'+VERSION+'-Notices.txt';
const expected={version:PRODUCT_VERSION,adapter:VERSION,native:NATIVE_BASE};
const indexName=packageName(VERSION);
const fixed=[manifestName,signatureName,indexName,notice];
let key;
if (verifyOnly) key=await readFile(resolve(args[2]));
else {
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  key=publicKey;
  const {assets}=await buildBundleRelease({root:project,version:VERSION,privateKey});
  const groups=parseIndex(assets.get(indexName),expected).groups;
  deepEqual([...assets.keys()],[...fixed,...groups.map(group=>group.name)]);
  await mkdir(dir,{mode:0o700});
  for(const [name,bytes] of assets) await writeFile(join(dir,name),bytes,{flag:'wx',mode:0o600});
  for(const [row,path] of verifiers){
    // Check the module again at the point of use, independently of ZIP preflight.
    const code=await readFile(path);
    equal(digest(code),row.verifierSha256);
    const previous=await import('data:text/javascript;base64,'+code.toString('base64'));
    const signed=[assets.get(manifestName),assets.get(signatureName),key,VERSION];
    if(row.id==='r1'){
      throws(()=>previous.verifyManifest(...signed),/UPDATE_MANIFEST/);
    }else{
      equal(previous.nativeBase,row.native);
      if(row.native===NATIVE_BASE){
        const accepted=previous.verifyManifest(...signed,previous.nativeBase);
        equal(accepted.version,VERSION);
        equal(accepted.sha256,digest(assets.get(packageName(VERSION))));
        console.log('PASS pinned',row.version,'verifier accepts the compatible signed adapter');
        continue;
      }
      throws(()=>previous.verifyManifest(...signed,previous.nativeBase),/UPDATE_NATIVE_REQUIRED/);
    }
    console.log('PASS pinned',row.version,'verifier rejects the signed native-dependent package');
  }
  console.log('Offline test assets only. No production signing key was used.');
}

async function verify(read) {
  const manifest=verifyManifest(await read(manifestName),await read(signatureName),key,VERSION,NATIVE_BASE);
  equal(manifest.format,2);
  const pkg=await read(indexName);
  ok(pkg.length<=bundleLimits.indexBytes);
  equal(pkg.length,manifest.bytes);
  equal(digest(pkg),manifest.sha256);
  const {groups}=parseIndex(pkg,expected),packs=new Map();
  for(const group of groups){
    const data=await read(group.name);
    equal(data.length,group.bytes);
    equal(digest(data),group.sha256);
    packs.set(group.name,data);
  }
  const files=unpackAdapter(pkg,packs,expected);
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
  return [...packs.keys()];
}
await plainDir(dir);
const limits=new Map([[manifestName,4096],[signatureName,64],[indexName,bundleLimits.indexBytes],[notice,4*1024*1024]]);
const read=name=>bytes(join(dir,name),limits.get(name)??bundleLimits.packBytes);
const packs=await verify(read);
const names=await readdir(dir);
deepEqual(names.filter(name=>name.includes('-Pack-')).sort(),packs.toSorted());
if(!verifyOnly) {
  deepEqual(names.toSorted(),[...fixed,...packs].sort());
  for(const target of [...fixed,...packs]){
    await rejects(verify(async name=>{
      const bytes=await read(name);
      if(name===target) bytes[Math.floor(bytes.length/2)]^=1;
      return bytes;
    }),target+' tampering should be detected');
  }
  console.log('PASS independent tampering tests for the manifest, signature, index, notices and',packs.length,'packs');
}
console.log('PASS signed index, packs, manifest, standalone notices and six embedded distribution documents');
