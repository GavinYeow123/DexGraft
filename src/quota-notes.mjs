// Explicit user choices, separate from the disposable overview cache. Each
// entry is an opaque per-account, per-episode digest and one fixed enum.
import {lstat,open,realpath,rename,unlink} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {labels} from './quota-cycles.mjs';

const check=v=>{if (!v) throw Error('REVIEW_NOTES');};
const name='quota-labels.json';
const stamp=s=>[s.dev,s.ino,s.size,s.ctimeNs,s.mtimeNs,s.nlink].join('/');
const valid=([k,v])=>/^[0-9a-f]{64}$/.test(k) && labels.includes(v) && v!=='auto';

export async function readNotes(dir) {
  const root=await lstat(dir);
  check(root.isDirectory() && !root.isSymbolicLink() && await realpath(dir)===resolve(dir));
  const file=join(dir,name);
  const st=await lstat(file,{bigint:true}).catch(e=>{if(e.code!=='ENOENT')throw e;});
  if (!st) return {items:new Map(),version:null};
  check(st.isFile() && st.nlink===1n && st.size<=65536n);
  const fd=await open(file,'r');
  try {
    const version=stamp(st),buf=Buffer.alloc(Number(st.size));
    check(stamp(await fd.stat({bigint:true}))===version);
    check((await fd.read(buf,0,buf.length,0)).bytesRead===buf.length &&
      stamp(await lstat(file,{bigint:true}))===version);
    const data=JSON.parse(buf.toString('utf8'));
    check(data?.v===1 && Object.keys(data).length===2 && Array.isArray(data.items) &&
      data.items.length<=512 && data.items.every(a=>Array.isArray(a) && a.length===2 && valid(a)));
    const items=new Map(data.items);
    check(items.size===data.items.length);
    return {items,version};
  } finally {await fd.close();}
}

export async function saveNote(dir,prior,key,reason,active) {
  check(labels.includes(reason) && /^[0-9a-f]{64}$/.test(key) && await active());
  const items=new Map(prior.items);
  if (reason==='auto') items.delete(key);
  else items.set(key,reason);
  check(items.size<=512);
  const dest=join(dir,name),temp=dest+'.'+randomUUID()+'.tmp';
  check((await readNotes(dir)).version===prior.version);
  const fd=await open(temp,'wx',0o600);
  let saved=false;
  try {
    try {
      await fd.writeFile(JSON.stringify({v:1,items:[...items]}));
      await fd.sync();
    } finally {await fd.close();}
    check((await readNotes(dir)).version===prior.version && await active());
    await rename(temp,dest);
    saved=true;
    return await readNotes(dir);
  } finally {
    if (!saved) await unlink(temp).catch(()=>{});
  }
}
