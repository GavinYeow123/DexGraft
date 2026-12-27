import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdtemp,mkdir,cp,writeFile,readFile,rm,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {VERSION,PRODUCT_VERSION,NATIVE_BASE} from '../src/settings.mjs';
import {initialize} from '../src/version-store.mjs';
import {perform} from '../src/lifecycle.mjs';
import {digest,packageName} from '../src/update-package.mjs';
import {copyDocuments} from '../scripts/distribution-docs.mjs';
import {buildBundleRelease,buildRelease} from '../scripts/sign-release.mjs';
import {copyV1Source} from './v1-fixture.mjs';

// The mock release must be newer and remain in the same product major.
const [major,minor]=PRODUCT_VERSION.split('.').map(Number);
const target=major+'.'+(minor+1)+'.0',adapter='0.99.0';
const future={product:target,version:adapter};
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
async function fixture(t,{legacyArt=false,omitArt=[],...options}={}){
 const root=await mkdtemp(join(await realpath(tmpdir()),'dg-signed-')),home=join(root,'user'),runtime=join(home,'.runtime');
 t.after(()=>rm(root,{recursive:true,maxRetries:3}));
 await mkdir(runtime,{recursive:true});
 const src=join(home,'versions',VERSION,'src');
 if(options.bundled)await cp(new URL('../src/',import.meta.url),src,{recursive:true});
 else await copyV1Source(src,{legacyArt,omitArt});
 await initialize(home,VERSION,NATIVE_BASE);
 // Future offers can share this install and its immutable base. Each gets
 // a private release tree and its own request recorder.
 const offer=async opts=>signFixture(await mkdtemp(join(root,'offer-')),home,runtime,src,opts);
 return {...await offer(options),offer};
}
async function signFixture(root,home,runtime,src,{full=false,onAsset,product:target=future.product,
 version:adapter=future.version,bundled=false,edit}={}){
 await cp(src,join(root,'src'),{recursive:true});
 await copyDocuments(root);
 const settings=join(root,'src','settings.mjs');
 await writeFile(settings,(await readFile(settings,'utf8')).replace("'"+VERSION+"'","'"+adapter+"'").replace(PRODUCT_VERSION,target));
 if(edit)await edit(join(root,'src'));
 const {assets}=await (bundled?buildBundleRelease:buildRelease)({root,version:adapter,privateKey,productVersion:target});
 const row=(name,b=Buffer.from('fixture'))=>({name,bytes:b.length,sha256:digest(b)});
 const manifest=Buffer.from(JSON.stringify({schema:1,product:'DexGraft/windows-x64',version:target,adapter,native:full?'9.0.0.0':NATIVE_BASE,
  setup:row('DexGraft-'+target+'-Setup-x64.exe'),portable:row('DexGraft-'+target+'-Portable-x64.zip'),
  incremental:{...row(packageName(adapter),assets.get(packageName(adapter))),...(bundled?{format:2}:{})},baseHash:'0'.repeat(64)}));
 assets.set('dexgraft-release.json',manifest);assets.set('dexgraft-release.sig',sign(null,manifest,privateKey));
 if(full)assets.set('DexGraft-'+target+'-Portable-x64.zip',Buffer.from('fixture'));
 const r={tag_name:'v'+target,draft:false,prerelease:target.includes('-'),body:'New product',published_at:'2026-12-11T10:00:00Z',
   assets:[...assets].map(([name,data])=>({name,size:data.length,state:'uploaded'}))};
 const calls=[],source={publicKey,product:true,repo:'test/repo',fetcher:async url=>{
   calls.push(url);
   if(url.endsWith('/latest'))return Response.json(r);
   if(url.includes('/releases?'))return Response.json([r]);
   const name=url.split('/').pop();
   if(onAsset&&(bundled||/\.(zip|ptgz)$/.test(url)))await onAsset(home,name);
   return assets.has(name)?new Response(assets.get(name)):new Response(null,{status:404});
 }};
 return {home,runtime,calls,r,assets,source,act:(action,value,expected)=>perform({runtime,source,action,value,expected,autoOnCheck:true})};
}

// V1 is the default so legacy compatibility tests continue to exercise it.
const bundleFixture=(t,options={})=>fixture(t,{...options,bundled:true});
export {fixture,bundleFixture,privateKey,publicKey,target,adapter};
