// node scripts/sign-release.mjs <project-root> <version> <new-output-dir> <private-key-pem-file>
// Include the entire asset set with an approved release. Use a protected signing key
// outside the repository. Tests use ephemeral KeyObjects and never write keys.
import {createPrivateKey,sign} from 'node:crypto';
import {lstat,readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';
import {releaseDocuments} from './distribution-docs.mjs';
import {extraPlate} from '../src/keke-assets.mjs';
import {features as renderFeatures} from '../src/render-assets.mjs';
import {NATIVE_BASE,PRODUCT_VERSION} from '../src/settings.mjs';
import {bundleLimits,packAdapter} from '../src/adapter-bundles.mjs';
import {digest,manifestName,signatureName,packageName,parseVersion,plainDir,packageProduct,maxPackage,nativeProduct,
  unpackEntries,validName,requireUpdate,installable} from '../src/update-package.mjs';

function signedAssets({version,tagVersion,product,key,pkg,notice,packs,notes,repo}) {
  const name=packageName(version),tag_name='v'+tagVersion;
  const manifest=Buffer.from(JSON.stringify({product,version,name,bytes:pkg.length,sha256:digest(pkg),
    ...(packs?{format:2}:{})}));
  const assets=new Map([[manifestName,manifest],[signatureName,sign(null,manifest,key)],[name,pkg],
    ['DexGraft-'+version+'-Notices.txt',notice],...(packs??[])]);
  const release={tag_name,draft:false,prerelease:parseVersion(tagVersion).ids.length>0,body:notes,
    assets:[...assets].map(([name,b])=>({name,size:b.length,state:'uploaded',
      browser_download_url:'https://github.com/'+repo+'/releases/download/'+tag_name+'/'+name}))};
  return {release,assets};
}

// The adapter signature binds the actual index, including every file and pack digest.
// The product signature independently authenticates the same index at publication.
export async function buildBundleRelease({root,version,privateKey,productVersion=PRODUCT_VERSION,
  features=renderFeatures,notes='',repo='GavinYeow123/DexGraft'}) {
  requireUpdate(installable(version)&&installable(productVersion),'VERSION');
  const key=privateKey?.type==='private'?privateKey:createPrivateKey(privateKey);
  requireUpdate(key.asymmetricKeyType==='ed25519','KEY');
  // All releases through .28 interpret a same-native update as V1.
  requireUpdate(NATIVE_BASE!=='0.15.0.28','NATIVE_REQUIRED');
  const src=join(root,'src'),files=new Map();
  await plainDir(src);
  const names=(await readdir(src)).sort();
  requireUpdate(names.length+1<=bundleLimits.files,'LIMIT');
  const {notice,comments}=await releaseDocuments(root);
  let total=comments.length;
  for (const file of names) {
    const name='src/'+file,path=join(src,file);
    requireUpdate(validName(name)&&name.toLowerCase()!=='src/distribution-notices.mjs','PATH');
    const stat=await lstat(path);
    requireUpdate(stat.isFile()&&!stat.isSymbolicLink()&&stat.nlink===1,'PATH');
    total+=stat.size;
    requireUpdate(stat.size>0&&stat.size<=bundleLimits.fileBytes&&total<=bundleLimits.totalBytes,'LIMIT');
    const data=await readFile(path);
    requireUpdate(data.length===stat.size,'CHANGED');
    files.set(name,data);
  }
  files.set('src/distribution-notices.mjs',comments);
  const product=packageProduct(files);
  requireUpdate(product===nativeProduct,'NATIVE_REQUIRED');
  const {index,packs}=packAdapter(files,{version:productVersion,adapter:version,native:NATIVE_BASE,features});
  return signedAssets({version,tagVersion:productVersion,product,key,pkg:index,notice,packs,notes,repo});
}

// Kept for pinned V1 fixtures and historical capacity comparisons only.
export async function buildRelease({root,version,privateKey,notes='',repo='GavinYeow123/DexGraft'}) {
  const sem=parseVersion(version);
  requireUpdate(sem&&installable(version),'VERSION');
  const key=privateKey?.type==='private'?privateKey:createPrivateKey(privateKey);
  requireUpdate(key.asymmetricKeyType==='ed25519','KEY');
  const src=join(root,'src');
  await plainDir(src);
  const rows=[];
  let size=0;
  for (const file of (await readdir(src)).sort()) {
    const name='src/'+file,path=join(src,file);
    const st=await lstat(path);
    requireUpdate(validName(name)&&st.isFile()&&st.nlink===1&&!st.isSymbolicLink(),'PATH');
    // Freeze the old reader's five original plates. Later optional artwork
    // travels only via the signed product's resource index and full bundles.
    if(file.startsWith('keke-')&&file.endsWith('.mjs')&&extraPlate(file.slice(5,-4)))continue;
    size+=st.size;
    requireUpdate(size<=10*1024*1024,'LIMIT');
    rows.push([name,(await readFile(path)).toString('base64')]);
  }
  const {notice,comments}=await releaseDocuments(root);
  rows.push(['src/distribution-notices.mjs',comments.toString('base64')]);
  const product=packageProduct(unpackEntries(rows,version));
  const pkg=gzipSync(JSON.stringify(rows),{level:9});
  requireUpdate(pkg.length<=maxPackage,'LIMIT');
  return signedAssets({version,tagVersion:version,product,key,pkg,notice,notes,repo});
}

if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [root,version,out,keyFile]=process.argv.slice(2);
  try {
    requireUpdate(root&&version&&out&&keyFile&&process.argv.length===6,'ARGUMENTS');
    const {release,assets}=await buildBundleRelease({root:resolve(root),version,privateKey:await readFile(keyFile)});
    await mkdir(resolve(out),{mode:0o700});
    for (const [name,data] of assets) await writeFile(join(resolve(out),name),data,{flag:'wx',mode:0o600});
    console.log(release.tag_name,[...assets.keys()].join(' '));
  } catch {
    console.error('Cannot sign release. Check version, source files, Ed25519 key and new output folder.');
    process.exitCode=1;
  }
}
