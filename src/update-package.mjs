import {createHash, createPublicKey, verify} from 'node:crypto';
import {lstat, mkdir, mkdtemp, readdir, rm, writeFile} from 'node:fs/promises';
import {basename,dirname,join} from 'node:path';
import {gunzip} from 'node:zlib';
import {promisify} from 'node:util';

export const product='codex-powertools/windows-x64/app-v1';
// R1 checks the exact signed product but ignores new manifest fields. Never
// use its product for an adapter that requires a newer native installer.
export const nativeBase='0.15.0.11';
export const nativeProduct=product+'/native-'+nativeBase;
export function packageProduct(files) {
  const text=files.get('src/settings.mjs')?.toString()||'';
  const marker=text.match(/^export const NATIVE_BASE = '([0-9.]+)';$/m);
  if(!marker && !text.includes('NATIVE_BASE') && !files.has('src/privacy.mjs'))return product;
  requireUpdate(marker?.[1]===nativeBase,'NATIVE_REQUIRED');
  return nativeProduct;
}
export const maxPackage=8*1024*1024;
const maxExpanded=16*1024*1024;
const inflate=promisify(gunzip);
export function requireUpdate(ok,code='FORMAT'){
  if (!ok) throw new UpdateError(code);
}
export class UpdateError extends Error {
  constructor(code){super('UPDATE_'+code);}
}
export const digest=b=>createHash('sha256').update(b).digest('hex');
// The launcher accepts a deliberately smaller set of directory names than
// the general SemVer comparator. Do not advertise a package it cannot boot.
export const installable=v=>typeof v==='string'&&v.length<=64&&
  /^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})(?:-(?:alpha|beta|rc)(?:\.(?:0|[1-9]\d{0,8}))?)?$/.test(v);
export function parseVersion(v) {
  if (typeof v!=='string'||v.length>80) return null;
  const m=/^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(v);
  if (!m) return null;
  const ids=m[4]?.split('.')||[];
  if (ids.some(s=>/^0\d+$/.test(s))) return null;
  return {numbers:m.slice(1,4).map(Number),ids};
}
export function compareVersions(left,right) {
  const a=parseVersion(left),b=parseVersion(right);
  requireUpdate(a&&b,'VERSION');
  for (let i=0;i<3;i++) if (a.numbers[i]!==b.numbers[i]) return Math.sign(a.numbers[i]-b.numbers[i]);
  if (!a.ids.length||!b.ids.length) return Math.sign(b.ids.length-a.ids.length);
  for (let i=0;i<Math.min(a.ids.length,b.ids.length);i++) {
    const x=a.ids[i], y=b.ids[i];
    if (x===y) continue;
    const nx=/^\d+$/.test(x),ny=/^\d+$/.test(y);
    if (nx!==ny) return nx?-1:1;
    if (nx&&x.length!==y.length) return x.length<y.length?-1:1;
    return x<y?-1:1;
  }
  return Math.sign(a.ids.length-b.ids.length);
}
export const manifestName='powertools-manifest.json', signatureName='powertools-manifest.sig';
export const packageName=version=>'powertools-'+version+'-win-x64.ptgz';
export const validName=name=>typeof name==='string'&&
  /^src\/[a-zA-Z0-9_][-a-zA-Z0-9_]{0,90}\.(?:mjs|js|css|cmd|ps1)$/.test(name)&&
  !/^src\/(?:con|prn|aux|nul|com[0-9]|lpt[0-9])\./i.test(name);
export function publicKeyOf(key) {
  let p;
  try { p=key?.type==='public'?key:createPublicKey(key); } catch {}
  requireUpdate(p?.asymmetricKeyType==='ed25519','KEY');
  return p;
}
function parseJSON(data) {
  try {return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));}
  catch {throw new UpdateError('FORMAT');}
}
export function verifyManifest(bytes,signature,publicKey,version,native='') {
  requireUpdate(signature.length===64&&verify(null,bytes,publicKeyOf(publicKey),signature),'SIGNATURE');
  const m=parseJSON(bytes);
  const target=native===nativeBase?nativeProduct:product;
  if(m?.product!==target && (m?.product===product || typeof m?.product==='string' && m.product.startsWith(product+'/native-')))
    throw new UpdateError('NATIVE_REQUIRED');
  requireUpdate(m?.product===target&&m.version===version&&m.name===packageName(version)&&
    Number.isSafeInteger(m.bytes)&&m.bytes>0&&m.bytes<=maxPackage&&
    typeof m.sha256==='string'&&/^[0-9a-f]{64}$/.test(m.sha256),'MANIFEST');
  return m;
}

// Entries can only hold byte strings. There is no link, folder or executable-mode
// metadata, and no absolute, relative, nested or Windows device path grammar.
export function unpackEntries(rows,version) {
  requireUpdate(Array.isArray(rows)&&rows.length>=2&&rows.length<=256,'ARCHIVE');
  const files=new Map(),names=new Set();
  let size=0;
  for (const row of rows) {
    requireUpdate(Array.isArray(row)&&row.length===2,'ARCHIVE');
    const [name,text]=row;
    requireUpdate(validName(name)&&!names.has(name.toLowerCase()),'PATH');
    requireUpdate(typeof text==='string'&&text.length<=3*1024*1024,'ARCHIVE');
    const b=Buffer.from(text,'base64');
    requireUpdate(b.length>0&&b.toString('base64')===text,'ARCHIVE');
    size+=b.length;
    requireUpdate(size<=10*1024*1024,'LIMIT');
    files.set(name,b);
    names.add(name.toLowerCase());
  }
  const declared=/^export\s+const\s+VERSION\s*=\s*(['"])([^'"\r\n]+)\1\s*;/m.exec(files.get('src/settings.mjs')?.toString());
  requireUpdate(files.has('src/runner.mjs')&&declared?.[2]===version,'VERSION');
  return files;
}
export async function plainDir(dir,create=false) {
  if (create) {
    try {await mkdir(dir,{mode:0o700});}
    catch (e) {if(e.code!=='EEXIST') throw e;}
  }
  const stat=await lstat(dir);
  requireUpdate(stat.isDirectory()&&!stat.isSymbolicLink(),'PATH');
}
// Only discard an uncommitted mkdtemp tree returned by stagePackage. Never
// follow a replaced parent, or remove a version already moved into versions/.
export async function discardStage(home,stage) {
  const parent=join(home,'staging');
  requireUpdate(dirname(stage)===parent&&/^update-[a-zA-Z0-9]{6}$/.test(basename(stage)),'PATH');
  await plainDir(home);
  await plainDir(parent);
  await plainDir(stage);
  requireUpdate((await readdir(stage)).every(name=>name==='src'),'PATH');
  await plainDir(join(stage,'src'));
  const entries=await readdir(join(stage,'src'),{withFileTypes:true});
  requireUpdate(entries.every(e=>e.isFile()&&validName('src/'+e.name)),'PATH');
  await rm(stage,{recursive:true,force:true,maxRetries:3});
}
export async function stagePackage(home,manifest,bytes) {
  requireUpdate(bytes.length===manifest.bytes&&digest(bytes)===manifest.sha256,'DIGEST');
  let body;
  try {body=await inflate(bytes,{maxOutputLength:maxExpanded});}
  catch {throw new UpdateError('ARCHIVE');}
  const files=unpackEntries(parseJSON(body),manifest.version);
  requireUpdate(packageProduct(files)===manifest.product,'NATIVE_REQUIRED');
  const parent=join(home,'staging');
  await plainDir(home);
  await plainDir(parent,true);
  const stage=await mkdtemp(join(parent,'update-'));
  try {
    await mkdir(join(stage,'src'),{mode:0o700});
    for (const [name,b] of files) {
      await writeFile(join(stage,name),b,{flag:'wx',mode:0o600});
    }
    return stage;
  } catch(e) {
    // Only the new mkdtemp directory can ever be removed here.
    await rm(stage,{recursive:true,force:true}).catch(()=>{});
    throw e;
  }
}
