// Only the upload subcommand talks to GitHub. Signing uses an environment
// secret and a compiled-in public key. CLI callers cannot override that key.
import {createPrivateKey,createPublicKey,sign} from 'node:crypto';
import {lstat,mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {realpath} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {inspectText,inventory} from './source-check.mjs';
import {buildRelease} from './sign-release.mjs';
import {releaseDocuments} from './distribution-docs.mjs';
import {VERSION,PRODUCT_VERSION,NATIVE_BASE} from '../src/settings.mjs';
import {RELEASE} from '../src/release-source.mjs';
import {maxFull,signedProduct} from '../src/product-release.mjs';
import {extractProgram} from '../src/full-update.mjs';
import {compareVersions,digest,installable,manifestName,maxPackage,packageName,parseVersion,
  plainDir,publicKeyOf,signatureName,unpackEntries,verifyManifest} from '../src/update-package.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const repo='GavinYeow123/DexGraft';
const product='DexGraft/windows-x64', version=PRODUCT_VERSION, adapter=VERSION, native=NATIVE_BASE;
const prefix='DexGraft-'+version;
const setup=prefix+'-Setup-x64.exe',portable=prefix+'-Portable-x64.zip',source=prefix+'-Source.zip';
const increment=packageName(adapter),notice='DexGraft-'+adapter+'-Notices.txt';
const manifest='dexgraft-release.json',signature='dexgraft-release.sig',checksums='SHA256SUMS.txt';
const limits=new Map([[setup,maxFull],[portable,maxFull],[source,maxFull],[manifest,4096],[signature,64],
  [increment,maxPackage],[manifestName,4096],[signatureName,64],[notice,4*1024*1024],[checksums,4096]]);
const requireBuild=(ok,code)=>{if(!ok)throw Error('PUBLISH_'+code);};
const row=(name,bytes)=>({name,bytes:bytes.length,sha256:digest(bytes)});
const sums=assets=>Buffer.from([...assets.keys()].filter(k=>k!==checksums).sort()
  .map(name=>digest(assets.get(name))+'  '+name+'\n').join(''));

async function file(path,max) {
  const st=await lstat(path);
  requireBuild(st.isFile()&&st.nlink===1&&st.size>0&&st.size<=max,'FILE');
  return readFile(path);
}

// No .git, test output, local keys or incidental files from the checkout.
export async function prepareSource(dest) {
  const catalog=(await readFile(join(root,'scripts/source-files.txt'),'utf8')).trimEnd().split(/\r?\n/);
  await mkdir(dirname(dest),{recursive:true});
  await mkdir(dest);
  for(const name of catalog) {
    const parts=name.split('/');
    requireBuild(parts.every(p=>/^[a-zA-Z0-9_.-]+$/.test(p)&&p!=='.'&&p!=='..'),'PATH');
    let dir=root;
    for (const part of parts.slice(0,-1)) {dir=join(dir,part);await plainDir(dir);}
    const data=await file(join(root,name),4*1024*1024);
    inspectText(name,data);
    await mkdir(dirname(join(dest,name)),{recursive:true});
    await writeFile(join(dest,name),data,{flag:'wx'});
  }
  return inventory(dest);
}

export function channelFor(tag) {
  requireBuild(typeof tag==='string'&&tag.startsWith('v')&&installable(tag.slice(1)),'TAG');
  return parseVersion(tag.slice(1)).ids.length?'beta':'stable';
}
async function checkTag(tag) {
  const pkg=JSON.parse(await readFile(join(root,'package.json')));
  requireBuild(tag==='v'+version&&version===pkg.version&&installable(adapter)&&RELEASE.repo===repo,'VERSION');
  return channelFor(tag);
}

// Compute this over the exact portable tree used by both build outputs.
// Delivery tests independently extract both forms and compare their trees.
export async function baseHash(directory) {
  const hashes=new Map();
  async function visit(rel='') {
    await plainDir(join(directory,rel));
    for (const entry of await readdir(join(directory,rel),{withFileTypes:true})) {
      const name=rel+entry.name;
      if (['versions','current.json','powertools.json'].includes(name)) continue;
      requireBuild(/^[a-zA-Z0-9_.-]+$/.test(entry.name)&&!entry.isSymbolicLink(),'PATH');
      if (entry.isDirectory()) await visit(name+'/');
      else hashes.set(name,digest(await file(join(directory,name),maxFull)));
    }
  }
  await visit();
  requireBuild(hashes.has('Launcher.exe')&&hashes.get('Launcher.exe')===hashes.get('Maintenance.exe'),'NATIVE');
  return digest([...hashes.keys()].sort().map(name=>name+' '+hashes.get(name)+'\n').join(''));
}

function descriptor(assets,hash) {
  return {schema:1,product,version,adapter,native,baseHash:hash,
    setup:row(setup,assets.get(setup)),portable:row(portable,assets.get(portable)),
    incremental:row(increment,assets.get(increment))};
}

export async function assemble({build,sourceZip,privateKey,tag},publicKey=RELEASE.publicKey) {
  await checkTag(tag);
  const key=privateKey?.type==='private'?privateKey:createPrivateKey(privateKey);
  requireBuild(createPublicKey(key).equals(publicKeyOf(publicKey)),'KEY_MISMATCH');
  const tree=join(build,'portable');
  await plainDir(build);await plainDir(tree);
  const meta=JSON.parse(await file(join(tree,'powertools.json'),4096));
  requireBuild(meta.base===adapter&&meta.native===native&&basename(sourceZip)===source,'BUILD');
  const {assets}=await buildRelease({root,version:adapter,privateKey:key,repo});
  for(const name of [setup,portable,source]) {
    assets.set(name,await file(name===source?sourceZip:join(build,name),limits.get(name)));
  }
  const bytes=Buffer.from(JSON.stringify(descriptor(assets,await baseHash(tree))));
  assets.set(manifest,bytes);
  assets.set(signature,sign(null,bytes,key));
  assets.set(checksums,sums(assets));
  await verifyAssets(assets,tag,publicKey);
  return assets;
}

export async function verifyAssets(assets,tag,publicKey=RELEASE.publicKey) {
  await checkTag(tag);
  requireBuild(assets.size===limits.size,'ASSETS');
  for(const [name,max] of limits) {
    const b=assets.get(name);
    requireBuild(Buffer.isBuffer(b)&&b.length>0&&b.length<=max,'ASSETS');
  }
  const data=assets.get(manifest),key=publicKeyOf(publicKey);
  const {baseHash:hash}=signedProduct(data,assets.get(signature),key,version);
  requireBuild(data.equals(Buffer.from(JSON.stringify(descriptor(assets,hash)))),'MANIFEST');
  const exe=assets.get(setup),zip=assets.get(portable),offset=exe.indexOf(Buffer.from([80,75,3,4]));
  requireBuild(offset>0&&exe.subarray(offset,offset+zip.length).equals(zip),'BUNDLE');
  const delta=verifyManifest(assets.get(manifestName),assets.get(signatureName),key,adapter,native);
  requireBuild(delta.sha256===digest(assets.get(increment))&&delta.bytes===assets.get(increment).length,'ADAPTER');
  requireBuild(assets.get(notice).equals((await releaseDocuments(root)).notice),'NOTICES');
  requireBuild(assets.get(checksums).equals(sums(assets)),'CHECKSUMS');
}

async function readAssets(dir,tag) {
  await plainDir(dir);
  requireBuild((await readdir(dir)).length===limits.size,'ASSETS');
  const assets=new Map();
  for(const [name,max] of limits)assets.set(name,await file(join(dir,name),max));
  await verifyAssets(assets,tag);
  await verifyDelivery(assets);
  return assets;
}

// Use the client's own extractor and compare all included adapter files.
// Never execute a launcher, installer or script from the supplied archive.
export async function verifyDelivery(assets) {
  const m=JSON.parse(assets.get(manifest));
  const rows=JSON.parse(gunzipSync(assets.get(increment),{maxOutputLength:16*1024*1024}));
  const files=unpackEntries(rows,adapter);
  const notices='src/distribution-notices.mjs';
  requireBuild(files.get(notices)?.equals((await releaseDocuments(root)).comments),'NOTICES');
  files.delete(notices);
  const stage=await mkdtemp(join(await realpath(tmpdir()),'dg-publish-check-'));
  try {
    await extractProgram(stage,{zip:assets.get(portable),m});
    const tree=join(stage,'versions',adapter);
    requireBuild((await readdir(join(tree,'src'))).length===files.size,'TREE');
    for(const [name,data] of files) {
      requireBuild(data.equals(await readFile(join(tree,name)))&&data.equals(await readFile(join(root,name))),'TREE');
    }
  } finally {
    await rm(stage,{recursive:true,maxRetries:5});
  }
}

// The API response cannot redirect the token or select the upload host.
// Only a newly created draft id can be edited, never a pre-existing release.
function github(token) {
  requireBuild(token,'TOKEN');
  return async (method,path,data)=>{
    const binary=Buffer.isBuffer(data);
    const host=binary?'uploads.github.com':'api.github.com';
    const response=await fetch('https://'+host+'/repos/'+repo+path,{
      method,redirect:'error',signal:AbortSignal.timeout(180000),
      headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json',
        'Content-Type':binary?'application/octet-stream':'application/json','User-Agent':'DexGraft-Release'},
      body:binary?data:JSON.stringify(data)
    });
    requireBuild(response.ok,'HTTP_'+response.status);
    return response.json();
  };
}

export async function publishDraft({tag,sha,assets,request}) {
  const beta=(await checkTag(tag))==='beta';
  requireBuild(/^[a-f0-9]{40}$/.test(sha),'COMMIT');
  const verifyTag=async()=>requireBuild((await request('GET','/commits/refs/tags/'+tag)).sha===sha,'TAG_MOVED');
  await verifyTag();
  for(let page=1;;page++) {
    const releases=await request('GET','/releases?per_page=100&page='+page);
    requireBuild(Array.isArray(releases)&&page<=100,'LIST');
    for (const release of releases) {
      requireBuild(release.tag_name!==tag,'EXISTS');
      if (release.draft||(!beta&&release.prerelease)||!release.tag_name?.startsWith('v'))continue;
      const other=release.tag_name.slice(1);
      if(installable(other))requireBuild(compareVersions(version,other)>0,'OLDER');
    }
    if(releases.length<100)break;
  }
  // Show the same reviewed notes on GitHub and in the desktop updater.
  const notes=await readFile(join(root,'docs','release-'+tag+'.md'),'utf8').catch(e=>{
    if(e.code!=='ENOENT')throw e;
    return '';
  });
  requireBuild(notes.length<=4096,'NOTES');
  const draft=await request('POST','/releases',{tag_name:tag,target_commitish:sha,name:'DexGraft '+tag,
    ...(notes?{body:notes}:{generate_release_notes:true}),draft:true,prerelease:beta,make_latest:'false'});
  requireBuild(Number.isSafeInteger(draft.id)&&draft.id>0&&draft.draft&&draft.tag_name===tag,'DRAFT');
  const path='/releases/'+draft.id;
  for(const [name,data] of assets)await request('POST',path+'/assets?name='+encodeURIComponent(name),data);
  function verifyRemote(response,isDraft) {
    requireBuild(response.id===draft.id&&response.tag_name===tag&&response.draft===isDraft&&
      response.prerelease===beta&&response.assets?.length===assets.size,'REMOTE');
    for(const [name,data] of assets) {
      const remote=response.assets.find(asset=>asset.name===name);
      requireBuild(remote?.state==='uploaded'&&remote.size===data.length&&remote.digest==='sha256:'+digest(data),'REMOTE_ASSET');
    }
  }
  verifyRemote(await request('GET',path),true);
  await verifyTag();
  await request('PATCH',path,{draft:false,prerelease:beta,make_latest:beta?'false':'true'});
  verifyRemote(await request('GET',path),false);
}

async function main([cmd,...args]) {
  const tag=args.at(-1);
  if (cmd==='source'&&args.length===1) {
    const result=await prepareSource(resolve(args[0]));
    console.log('Source',result.files,result.sha256);
  } else if (cmd==='sign'&&args.length===4) {
    const privateKey=process.env.DEXGRAFT_SIGNING_KEY;
    delete process.env.DEXGRAFT_SIGNING_KEY;
    requireBuild(privateKey,'NO_KEY');
    const [build,sourceZip,dir]=args.map(p=>resolve(p));
    const assets=await assemble({build,sourceZip,tag,privateKey});
    await verifyDelivery(assets);
    await mkdir(dir);
    for(const [name,data] of assets)await writeFile(join(dir,name),data,{flag:'wx'});
    await readAssets(dir,tag);
    console.log('Signed and verified',assets.size,'assets for',tag);
  } else if ((cmd==='verify'||cmd==='upload')&&args.length===2) {
    const assets=await readAssets(resolve(args[0]),tag);
    if(cmd==='upload') {
      const {GITHUB_ACTIONS,GITHUB_REPOSITORY,GITHUB_REF,GITHUB_SHA,GH_TOKEN}=process.env;
      requireBuild(GITHUB_ACTIONS==='true'&&GITHUB_REPOSITORY===repo&&GITHUB_REF==='refs/tags/'+tag,'REF');
      await publishDraft({tag,sha:GITHUB_SHA,assets,request:github(GH_TOKEN)});
    }
    console.log(cmd==='upload'?'Published and verified':'Verified',assets.size,'assets for',tag);
  } else throw Error('PUBLISH_ARGUMENTS');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {await main(process.argv.slice(2));}
  catch(e) {
    // Never print key input or a raw network failure.
    console.error(/^(PUBLISH|SOURCE|UPDATE)_[A-Z_0-9]+$/.test(e.message)?e.message:'Release preparation failed');
    process.exitCode=1;
  }
}
