import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdtemp,mkdir,cp,writeFile,readFile,rm,realpath} from 'node:fs/promises';
import {basename,join} from 'node:path';
import {tmpdir} from 'node:os';
import {VERSION,PRODUCT_VERSION,NATIVE_BASE} from '../src/settings.mjs';
import {initialize} from '../src/version-store.mjs';
import {perform} from '../src/lifecycle.mjs';
import {digest,packageName} from '../src/update-package.mjs';
import {copyDocuments} from '../scripts/distribution-docs.mjs';
import {buildRelease} from '../scripts/sign-release.mjs';
import {plateFile} from '../src/keke-assets.mjs';

// The mock release must be newer and remain in the same product major.
const [major,minor]=PRODUCT_VERSION.split('.').map(Number);
const target=major+'.'+(minor+1)+'.0',adapter='0.99.0';
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
async function fixture(t,{full=false,onAsset,product:targetVersion=target,version:adapterVersion=adapter,legacyArt=false,omitArt=[]}={}){
 const root=await mkdtemp(join(await realpath(tmpdir()),'dg-signed-')),home=join(root,'user'),runtime=join(home,'.runtime');
 t.after(()=>rm(root,{recursive:true,maxRetries:3}));
 await mkdir(runtime,{recursive:true});
 const src=join(home,'versions',VERSION,'src');
 const omitted=new Set(omitArt.map(plateFile));
 await cp(new URL('../src/',import.meta.url),src,{recursive:true,
    filter:name=>!omitted.has(basename(name))&&(!legacyArt||!/[\\/]keke-extra-[a-z0-9]+\.mjs$/.test(name))});
 await initialize(home,VERSION,NATIVE_BASE);
 return signFixture(root,home,runtime,src,full,onAsset,targetVersion,adapterVersion);
}
async function signFixture(root,home,runtime,src,full,onAsset,target,adapter){
 await cp(src,join(root,'src'),{recursive:true});
 await copyDocuments(root);
 const settings=join(root,'src','settings.mjs');
 await writeFile(settings,(await readFile(settings,'utf8')).replace("'"+VERSION+"'","'"+adapter+"'").replace(PRODUCT_VERSION,target));
 const {assets}=await buildRelease({root,version:adapter,privateKey});
 const row=(name,b=Buffer.from('fixture'))=>({name,bytes:b.length,sha256:digest(b)});
 const manifest=Buffer.from(JSON.stringify({schema:1,product:'DexGraft/windows-x64',version:target,adapter,native:full?'9.0.0.0':NATIVE_BASE,
  setup:row('DexGraft-'+target+'-Setup-x64.exe'),portable:row('DexGraft-'+target+'-Portable-x64.zip'),
  incremental:row(packageName(adapter),assets.get(packageName(adapter))),baseHash:'0'.repeat(64)}));
 assets.set('dexgraft-release.json',manifest);assets.set('dexgraft-release.sig',sign(null,manifest,privateKey));
 if(full)assets.set('DexGraft-'+target+'-Portable-x64.zip',Buffer.from('fixture'));
 const r={tag_name:'v'+target,draft:false,prerelease:false,body:'New product',published_at:'2026-12-11T10:00:00Z',
   assets:[...assets].map(([name,data])=>({name,size:data.length,state:'uploaded'}))};
 const calls=[],source={publicKey,product:true,repo:'test/repo',fetcher:async url=>{
   calls.push(url);
   if(url.endsWith('/latest'))return Response.json(r);
   if(url.includes('/releases?'))return Response.json([r]);
   if(onAsset&&/\.(zip|ptgz)$/.test(url))await onAsset(home);
   return new Response(assets.get(url.split('/').pop()));
 }};
 return {home,runtime,calls,r,assets,source,act:(action,value,expected)=>perform({runtime,source,action,value,expected,autoOnCheck:true})};
}

export {fixture,privateKey,publicKey,target,adapter};
