// Local engineering check only. Does not upload, log matching data or read outside the source inventory.
import {createHash} from 'node:crypto';
import {lstat,readFile,readdir,realpath} from 'node:fs/promises';
import {resolve,join,dirname,basename} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {isBuiltin} from 'node:module';
import {queue,sequential} from './review-schedule.mjs';

const catalog='scripts/source-files.txt';
const allowed=/^(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/;
const deny=code=>{throw Error('SOURCE_'+code);};
const digest=b=>createHash('sha256').update(b).digest('hex');
export function inspectText(path,bytes) {
  if(!bytes.length || bytes.length>4*1024*1024 || bytes.includes(0))deny('BINARY');
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  const checked=path==='tests/price-feed.test.mjs'||path==='tests/updates.test.mjs'?
    text.replace(/https?:\/\/user:SECRET@localhost:(12345|3128)\b/g,''):text;
  if(/(?:[A-Z]:[\\/]+Users[\\/]+[^%$\\/\s]+|\/(?:Users|home)\/[\w.-]+\/)/i.test(checked))deny('USER_PATH');
  if(/-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----|(?:gh[pors]_|github_pat_|sk-(?:proj-)?)[\w-]{24,}|https?:\/\/[^/\s:@]+:[^/\s@]+@/i.test(checked))deny('SECRET');
  if(path.startsWith('src/')||path.startsWith('bootstrap/')){
    if(/\.(mjs|js)$/.test(path))for(const [,specifier] of text.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|^\s*import\s*)['"]([^'"]+)['"]/gm)){
      if(!isBuiltin(specifier)&&!/^\.\/[a-z0-9_-]+\.mjs$/i.test(specifier))deny('IMPORT');
    }
    if(path==='src/release-source.mjs'&&(!text.includes("repo:'GavinYeow123/DexGraft',product:true")||!text.includes('BEGIN PUBLIC KEY')))deny('PRODUCTION_BINDING');
    if(path==='src/updates.mjs'&&!text.includes("import {RELEASE} from './release-source.mjs';"))deny('PRODUCTION_BINDING');
  }
  if(path.endsWith('.svg')&&/<(?:script|image|foreignObject)\b|\bhref\s*=\s*["'](?!#)|@import\b/i.test(text))deny('EXTERNAL_ASSET');
}
export async function inventory(root) {
  if(await realpath(root)!==root)deny('REDIRECT');
  const files=[],dirs=[];
  async function walk(dir='') {
    for(const name of await readdir(join(root,dir))){
      const rel=dir+name;
      if(!allowed.test(rel)||/^(?:\.git|\.runtime|\.env|node_modules|work|evidence|backups|runtime|staging|versions|dist|build)$|^\.env\./.test(name)||
          /\.(?:log|jsonl|sqlite\w*|pfx|p12|pem|key|exe|zip|sig|ptgz|dll|lnk|bak|tmp|ppk)$/i.test(name))deny('PATH');
      const p=join(root,rel),s=await lstat(p,{bigint:true});
      if(s.isSymbolicLink())deny('LINK');
      if(s.isDirectory()){
        if(dir.split('/').length>3)deny('DEPTH');
        dirs.push(rel);await walk(rel+'/');
      }else{
        if(!s.isFile()||s.nlink!==1n||s.size>4194304n)deny('FILE');
        files.push(rel);
      }
    }
  }
  await walk();
  files.sort();
  if(!files.includes(catalog))deny('CATALOG');
  const approved=(await readFile(join(root,catalog),'utf8')).replaceAll('\r\n','\n');
  if(approved!==files.join('\n')+'\n'||dirs.some(d=>!files.some(f=>f.startsWith(d+'/'))))deny('INVENTORY');
  // File reads can finish out of order. Keep the exact original sorted
  // serialization for local review, each CI job and the tag verifier.
  const entries=new Array(files.length);
  await queue(files,async(name,index)=>{
    const bytes=await readFile(join(root,name));
    inspectText(name,bytes);
    entries[index]=[name,digest(bytes)];
  },sequential()?1:4);
  const hashes=Object.fromEntries(entries);
  return {files:files.length,sha256:digest(JSON.stringify(hashes)),hashes};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
  if(process.cwd()!==root||basename(dirname(root))!=='work')deny('SCOPE');
  console.log(JSON.stringify(await inventory(root)));
}
