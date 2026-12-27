// The signed product and adapter manifests pin the same gzip index. Only that
// index selects files. Pack names are derived, and no network or disk path is
// ever read from a preference, the UI, a release note or the pack body.
import {createHash} from 'node:crypto';
import {lstat,open,mkdir,mkdtemp,writeFile,rmdir} from 'node:fs/promises';
import {join} from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {digest,discardStage,installable,plainDir,requireUpdate,validName} from './update-package.mjs';
import {fileDigest,readState,treeHash} from './version-store.mjs';
import {extraPlate,originalPlates,readImageModule} from './keke-assets.mjs';

const MiB=1024*1024;
export const bundleLimits=Object.freeze({
  indexBytes:256*1024,packBytes:8*MiB,groups:24,files:300,fileBytes:4*MiB,
  totalBytes:64*MiB,groupBytes:7*MiB,maxWire:65*MiB
});
const limits=bundleLimits;
const required=['runner.mjs','settings.mjs','lifecycle.mjs','windows.ps1','bridge.mjs',
  'shortcuts.ps1','version-store.mjs','adapter-bundles.mjs','distribution-notices.mjs'];
const artIds=['art','skin',...originalPlates];
const positive=(value,max)=>Number.isSafeInteger(value)&&value>0&&value<=max;
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const exact=(obj,keys)=>obj!==null&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).join(' ')===keys&&keys.split(' ').every(key=>Object.hasOwn(obj,key));
const gzip=buf=>gzipSync(buf,{level:9});
export const bundleName=(version,i)=>'DexGraft-'+version+'-Pack-'+i+'.bin';

function expand(data,max){
  let raw;
  try {raw=gunzipSync(data,{maxOutputLength:max,info:true});}
  catch {requireUpdate(false,'ARCHIVE');}
  requireUpdate(raw.engine.bytesWritten===data.length,'ARCHIVE');
  return raw.buffer;
}

function artId(name){
  const id=/^src\/keke-([a-z0-9-]+)\.mjs$/.exec(name)?.[1];
  if(id&&(artIds.includes(id)||extraPlate(id)))return id;
  requireUpdate(!/^src\/keke-(?:extra-|art\.|skin\.|success\.|failure\.|ext\.)/i.test(name),'PATH');
}

function checkFile(file,data,meta){
  requireUpdate(data.length===file.bytes&&digest(data)===file.sha256,'DIGEST');
  const id=artId(file.name);
  if(id)readImageModule(id,data);
  if(file.name==='src/settings.mjs'){
    const text=data.toString('utf8');
    for(const [key,value] of [['VERSION',meta.adapter],['NATIVE_BASE',meta.native],['PRODUCT_VERSION',meta.version]]){
      const pattern=new RegExp("^export const "+key+" = '([^'\\r\\n]+)';$",'gm');
      const found=[...text.matchAll(pattern)];
      requireUpdate(found.length===1&&found[0][1]===value,'VERSION');
    }
  }
}

// Same ordinal spelling, lengths and bytes as version-store.treeHash.
function treeDigest(files){
  const h=createHash('sha256');
  for(const name of [...files.keys()].sort()){
    const data=files.get(name);
    h.update(name.slice(4)+'\0'+data.length+'\0').update(data);
  }
  return h.digest('hex');
}

function checkIndex(index,expected){
  requireUpdate(exact(index,'schema version adapter native tree groups')&&index.schema===2&&
    installable(index.version)&&index.version===expected.version&&
    installable(index.adapter)&&index.adapter===expected.adapter&&
    typeof index.native==='string'&&/^\d{1,8}(\.\d{1,8}){3}$/.test(index.native)&&
    index.native===expected.native&&hash(index.tree)&&Array.isArray(index.groups)&&
    positive(index.groups.length,limits.groups),'MANIFEST');
  const seen=new Set();
  let total=0,wire=0;
  for(const [i,group] of index.groups.entries()){
    requireUpdate(exact(group,'name bytes sha256 kind files')&&group.name===bundleName(index.version,i)&&
      positive(group.bytes,limits.packBytes)&&hash(group.sha256)&&
      ['core','feature','art'].includes(group.kind)&&Array.isArray(group.files)&&group.files.length>0,'MANIFEST');
    wire+=group.bytes;
    let size=0;
    for(const file of group.files){
      requireUpdate(exact(file,'name bytes sha256')&&validName(file.name)&&
        !seen.has(file.name.toLowerCase()),'PATH');
      seen.add(file.name.toLowerCase());
      requireUpdate(positive(file.bytes,limits.fileBytes)&&hash(file.sha256)&&
        (group.kind==='art')===!!artId(file.name),'ARCHIVE');
      size+=file.bytes;
    }
    total+=size;
    requireUpdate(size<=limits.groupBytes&&total<=limits.totalBytes&&seen.size<=limits.files&&
      wire<=limits.maxWire,'LIMIT');
  }
  const names=new Set(index.groups.flatMap(g=>g.files.map(f=>f.name)));
  for(const name of [...required,...artIds.map(id=>'keke-'+id+'.mjs')])
    requireUpdate(names.has('src/'+name),'ARCHIVE');
  return index;
}

export function parseIndex(data,expected){
  requireUpdate(Buffer.isBuffer(data)&&positive(data.length,limits.indexBytes),'LIMIT');
  const raw=expand(data,limits.indexBytes);
  let index;
  try {index=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}
  catch {requireUpdate(false,'FORMAT');}
  // Canonical JSON rejects duplicate fields, ambiguous escaping and BOMs.
  checkIndex(index,expected);
  requireUpdate(Buffer.from(JSON.stringify(index)).equals(raw),'FORMAT');
  return index;
}

function partition(files,features){
  const owners=new Map();
  for(const {name,script,style} of features){
    for(const file of [script,style].filter(Boolean)){
      const key='src/'+file;
      requireUpdate(files.has(key)&&!owners.has(key)&&!artId(key),'PATH');
      owners.set(key,'feature/'+name);
    }
  }
  // Keep version stamps and notices out of otherwise stable code. Separate
  // features and plates while space permits, then coalesce within a kind only.
  const bins=[];
  for(const name of [...files.keys()].sort()){
    const art=artId(name);
    const owner=art?'art/'+art:owners.get(name)??(
      ['src/settings.mjs','src/render-assets.mjs','src/distribution-notices.mjs'].includes(name)?'core/version':'core/program');
    const kind=owner.split('/')[0],data=files.get(name);
    let bin=bins.find(b=>b.owner===owner&&b.size+data.length<=limits.groupBytes);
    if(!bin){bin={owner,kind,size:0,files:[]};bins.push(bin);}
    bin.files.push({name,bytes:data.length,sha256:digest(data)});
    bin.size+=data.length;
  }
  while(bins.length>limits.groups){
    const sorted=bins.toSorted((a,b)=>a.size-b.size);
    const left=sorted.find(a=>sorted.some(b=>a!==b&&a.kind===b.kind&&a.size+b.size<=limits.groupBytes));
    requireUpdate(!!left,'LIMIT');
    const right=sorted.find(b=>left!==b&&left.kind===b.kind&&left.size+b.size<=limits.groupBytes);
    right.files.push(...left.files);
    right.size+=left.size;
    bins.splice(bins.indexOf(left),1);
  }
  return bins;
}

// Publisher and independent capacity diagnostics share the exact wire format.
// The pack body is just gzip of concatenated file bytes with no path grammar.
export function packAdapter(files,{version,adapter,native,features=[]}){
  requireUpdate(files instanceof Map&&positive(files.size,limits.files),'LIMIT');
  let total=0;
  for(const [name,data] of files){
    requireUpdate(validName(name),'PATH');
    requireUpdate(Buffer.isBuffer(data)&&positive(data.length,limits.fileBytes)&&
      (total+=data.length)<=limits.totalBytes,'LIMIT');
  }
  const meta={version,adapter,native};
  const packs=new Map();
  const groups=partition(files,features).map(({kind,files:rows},i)=>{
    const values=rows.map(row=>{
      const data=files.get(row.name);
      checkFile(row,data,meta);
      return data;
    });
    const name=bundleName(version,i),body=gzip(Buffer.concat(values));
    packs.set(name,body);
    return {name,bytes:body.length,sha256:digest(body),kind,files:rows};
  });
  const index=checkIndex({schema:2,...meta,tree:treeDigest(files),groups},meta);
  const raw=Buffer.from(JSON.stringify(index));
  requireUpdate(raw.length<=limits.indexBytes,'LIMIT');
  const data=gzip(raw);
  requireUpdate(data.length<=limits.indexBytes,'LIMIT');
  return {index:data,packs};
}

function unpackGroup(group,body,meta){
  requireUpdate(Buffer.isBuffer(body)&&body.length===group.bytes&&digest(body)===group.sha256,'DIGEST');
  const length=group.files.reduce((sum,f)=>sum+f.bytes,0);
  const raw=expand(body,length);
  requireUpdate(raw.length===length,'ARCHIVE');
  let pos=0;
  return group.files.map(file=>{
    const data=raw.subarray(pos,pos+file.bytes);
    checkFile(file,data,meta);
    pos+=file.bytes;
    return [file.name,data];
  });
}

export function unpackAdapter(index,packs,expected){
  const meta=parseIndex(index,expected),files=new Map();
  requireUpdate(packs instanceof Map&&packs.size===meta.groups.length,'ASSET');
  for(const group of meta.groups){
    for(const [name,data] of unpackGroup(group,packs.get(group.name),meta))files.set(name,data);
  }
  requireUpdate(treeDigest(files)===meta.tree,'DIGEST');
  return files;
}

// Hash through a bounded descriptor before counting a cache hit. Never trust a
// stored version hash as proof that the actual bytes still match the new index.
async function reusableGroups(home,meta,signal){
  const hits=new Map();
  let src;
  try {
    const {active}=await readState(home);
    const root=join(home,'versions',active);
    await plainDir(root);
    src=join(root,'src');
    await plainDir(src);
  } catch {return hits;}
  for(const group of meta.groups){
    if(signal?.aborted)requireUpdate(false,'CANCELLED');
    try {
      let matches=true;
      for(const file of group.files){
        if(await fileDigest(join(src,file.name.slice(4)),file.bytes)!==file.sha256){
          matches=false;
          break;
        }
      }
      if(matches)hits.set(group,src);
    } catch { /* Missing or unsafe files cannot be reused. */ }
  }
  return hits;
}

// Copy bytes into a private version. Even an approved local source can change
// after the first pass. Refuse that attempt instead of silently changing totals.
async function copyBytes(src,file,meta){
  await plainDir(src);
  const path=join(src,file.name.slice(4));
  const before=await lstat(path,{bigint:true});
  const same=s=>s.isFile()&&s.nlink===1n&&s.size===BigInt(file.bytes)&&
    s.dev===before.dev&&s.ino===before.ino&&s.ctimeNs===before.ctimeNs&&s.mtimeNs===before.mtimeNs;
  requireUpdate(same(before),'CHANGED');
  const fd=await open(path,'r');
  try {
    requireUpdate(same(await fd.stat({bigint:true})),'CHANGED');
    const data=Buffer.allocUnsafe(file.bytes);
    for(let pos=0;pos<data.length;){
      const {bytesRead}=await fd.read(data,pos,data.length-pos,pos);
      requireUpdate(bytesRead>0,'CHANGED');
      pos+=bytesRead;
    }
    requireUpdate(same(await fd.stat({bigint:true}))&&same(await lstat(path,{bigint:true})),'CHANGED');
    checkFile(file,data,meta);
    return data;
  } finally {await fd.close();}
}

// Only called with an index whose digest is pinned by a verified signature.
// Stage one bounded group at a time; never hard-link the rollback tree.
export async function stageAdapter(home,index,expected,get,onProgress,signal){
  const meta=parseIndex(index,expected);
  const check=()=>requireUpdate(!signal?.aborted,'CANCELLED');
  check();
  await plainDir(home);
  const reused=await reusableGroups(home,meta,signal);
  const total=meta.groups.reduce((n,g)=>n+(reused.has(g)?0:g.bytes),index.length);
  let offset=index.length;
  onProgress?.({received:offset,total});
  check();
  const parent=join(home,'staging');
  await plainDir(parent,true);
  const stage=await mkdtemp(join(parent,'update-'));
  const src=join(stage,'src');
  try{await mkdir(src);}
  catch(e){await rmdir(stage).catch(()=>{});throw e;}
  try {
    for(const group of meta.groups){
      check();
      const cached=reused.get(group);
      let files;
      if(!cached){
        const body=await get(group,p=>onProgress?.({received:offset+p.received,total}));
        check();
        files=new Map(unpackGroup(group,body,meta));
        offset+=group.bytes;
      }
      await plainDir(parent);
      await plainDir(stage);
      await plainDir(src);
      for(const file of group.files){
        check();
        const data=cached?await copyBytes(cached,file,meta):files.get(file.name);
        await writeFile(join(src,file.name.slice(4)),data,{flag:'wx',mode:0o600});
      }
    }
    check();
    requireUpdate(await treeHash(stage,meta.adapter)===meta.tree,'DIGEST');
    check();
    return stage;
  } catch(e) {
    await discardStage(home,stage).catch(()=>{});
    throw e;
  }
}
