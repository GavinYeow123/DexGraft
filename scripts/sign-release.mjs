// node scripts/sign-release.mjs <project-root> <version> <new-output-dir> <private-key-pem-file>
// Include all four files with an approved release. Use a protected signing key
// outside the repository. Tests use ephemeral KeyObjects and never write keys.
import {createPrivateKey,sign} from 'node:crypto';
import {lstat,readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';
import {releaseDocuments} from './distribution-docs.mjs';
import {extraPlate} from '../src/keke-assets.mjs';
import {digest,manifestName,signatureName,packageName,parseVersion,plainDir,packageProduct,maxPackage,
  unpackEntries,validName,requireUpdate,installable} from '../src/update-package.mjs';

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
  const name=packageName(version),tag_name='v'+version;
  const manifest=Buffer.from(JSON.stringify({product,version,name,bytes:pkg.length,sha256:digest(pkg)}));
  const assets=new Map([[manifestName,manifest],[signatureName,sign(null,manifest,key)],[name,pkg],
    ['DexGraft-'+version+'-Notices.txt',notice]]);
  const release={tag_name,draft:false,prerelease:sem.ids.length>0,body:notes,
    assets:[...assets].map(([name,b])=>({name,size:b.length,state:'uploaded',
      browser_download_url:'https://github.com/'+repo+'/releases/download/'+tag_name+'/'+name}))};
  return {release,assets};
}

if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [root,version,out,keyFile]=process.argv.slice(2);
  try {
    requireUpdate(root&&version&&out&&keyFile&&process.argv.length===6,'ARGUMENTS');
    const {release,assets}=await buildRelease({root:resolve(root),version,privateKey:await readFile(keyFile)});
    await mkdir(resolve(out),{mode:0o700});
    for (const [name,data] of assets) await writeFile(join(resolve(out),name),data,{flag:'wx',mode:0o600});
    console.log(release.tag_name,[...assets.keys()].join(' '));
  } catch {
    console.error('Cannot sign release. Check version, source files, Ed25519 key and new output folder.');
    process.exitCode=1;
  }
}
