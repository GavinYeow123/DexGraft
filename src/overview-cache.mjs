import {createHash,randomUUID} from 'node:crypto';
import {lstat,open,realpath,rename,unlink} from 'node:fs/promises';
import {isAbsolute,join,resolve} from 'node:path';

// Bump this version when ownership, deduplication or projection rules change.
const version=2, maxBytes=64*1024*1024, maxFiles=8192, maxRows=250000;
const hash=x=>typeof x==='string' && /^[0-9a-f]{64}$/.test(x);
const count=x=>Number.isSafeInteger(x) && x>=0;
const label=x=>x===null || typeof x==='string' && /^[a-z][a-z0-9._-]{0,47}$/i.test(x) &&
  !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x) &&
  !/(?:^|[_.-])(?:acct|account|org|user|session|sk|key|token)(?:[_.-]|$)|[a-f0-9]{16}|[0-9]{8}/i.test(x);
function check(ok) { if (!ok) throw Error('OVERVIEW_CACHE'); }

// Rebuild every record from primitives in both directions. Never serialize
// a caller's object, including any future ledger fields or toJSON hooks.
function project({at,model,effort,invalidWrite,usage}) {
  const {input,cached,write,output,reasoning,total}=usage;
  check(typeof at==='string' && at.length===24 && new Date(at).toISOString()===at);
  check(label(model) && label(effort) && (model!==null || effort===null));
  check(count(input) && count(output) && count(total) && total===input+output &&
    (cached===null || count(cached) && cached<=input) &&
    (reasoning===null || count(reasoning) && reasoning<=output) &&
    typeof invalidWrite==='boolean' && (write===null || !invalidWrite && count(write)));
  return Object.freeze({at,model,effort,invalidWrite,usage:Object.freeze({input,cached,write,output,reasoning,total})});
}
function snapshot(pairs,memoryOnly=false,prior,digest) {
  check(pairs.length<=maxFiles);
  let rows=0, edges=0, same=prior?.size===pairs.length;
  const entries=new Map();
  for (const [key,{stamp,child,parent,refs,partial,responses}] of pairs) {
    check(hash(key) && hash(stamp) && !entries.has(key) && typeof child==='boolean' &&
      (parent===undefined || child && hash(parent)) && (partial===undefined || partial===true) &&
      Array.isArray(responses) && responses.length<=(child&&!parent?0:16384));
    // Only reuse arrays previously projected and deep-frozen by this instance.
    // A matching filename, stamp or caller-supplied frozen object is insufficient.
    const hit=prior?.get(key);
    same &&= !!hit && hit.stamp===stamp && hit.child===child && hit.parent===parent &&
      hit.partial===partial && hit.refs===refs && hit.responses===responses;
    let links;
    if (refs!==undefined) {
      check(Array.isArray(refs) && refs.length<=maxFiles);
      if (refs===hit?.refs) links=refs;
      else {
        links=Array.from(refs);
        check(links.length===refs.length && links.every(hash) && new Set(links).size===links.length);
      }
      edges+=links.length;
      check(edges<=maxRows);
    }
    rows+=responses.length;
    check(rows<=maxRows);
    entries.set(key,{stamp,child,...(parent?{parent}:{}),...(links?{refs:Object.freeze(links)}:{}),
      ...(partial?{partial:true}:{}),responses:responses===hit?.responses ? responses :
        Object.freeze(Array.from(responses,project))});
  }
  // No disk format, extra serialized copy or digest is needed in memory.
  if (memoryOnly) return {entries};
  // An unchanged snapshot can reuse its digest. Defer encoding until a changed
  // on-disk destination or an intervening queued publication requires a rewrite.
  return {entries,sha256:same?digest:undefined};
}
// Keep the v2 projection and its canonical full-file digest. Dated writes
// also bind a fixed-width timestamp and its own checksum before any rows.
// This guards against accidental changes, not a writer forging both hashes.
const prefix='{"v":'+version+',', dated=prefix+'"firstWrite":"';
const legacy=prefix+'"entries":';
function header(firstWrite) {
  if(firstWrite===undefined) return legacy;
  check(typeof firstWrite==='string' && firstWrite.length===24 &&
    new Date(firstWrite).toISOString()===firstWrite);
  const digest=createHash('sha256').update(dated+firstWrite).digest('hex');
  return dated+firstWrite+'","firstWriteHash":"'+digest+'","entries":';
}
const headerSize=header(new Date(0).toISOString()).length;
function encode(entries,firstWrite) {
  const ordered=[...entries].sort(([a],[b])=>a<b?-1:a>b?1:0);
  const body=header(firstWrite)+JSON.stringify(ordered)+'}';
  check(Buffer.byteLength(body)+80<=maxBytes);
  const sha256=createHash('sha256').update(body).digest('hex');
  return {entries,sha256,firstWrite,text:body.slice(0,-1)+',"sha256":"'+sha256+'"}'};
}

// Recheck both the runtime directory and destination before publication.
async function inspect(dir,file) {
  check(isAbsolute(dir) && !/^[\\/]{2}/.test(dir));
  const [parent,canonical]=await Promise.all([lstat(dir),realpath(dir)]);
  check(parent.isDirectory() && !parent.isSymbolicLink() && canonical===resolve(dir));
  let stat;
  try {stat=await lstat(file,{bigint:true});}
  catch(error) {if (error.code==='ENOENT') return null;throw error;}
  check(stat.isFile() && !stat.isSymbolicLink() && stat.nlink===1n && await realpath(file)===resolve(file));
  return stat;
}
const identity=s=>s && [s.dev,s.ino,s.size,s.ctimeNs,s.mtimeNs,s.nlink].join('/');
// NTFS may carry over a recently deleted destination's creation time when
// the new file is renamed. Its volume and full-width file ID remain stable.
const sameFile=(a,b)=>a && b && a.dev===b.dev && a.ino===b.ino;
// A startup or expiry check reads no entry bytes, including for legacy v2.
async function readHeader(file,stat,active) {
  if (stat.size<legacy.length) return;
  check(stat.size<=maxBytes);
  const handle=await open(file,'r');
  try {
    const bytes=Buffer.alloc(headerSize);
    let offset=0;
    async function through(end) {
      while(offset<end) {
        check(active());
        const {bytesRead}=await handle.read(bytes,offset,end-offset,offset);
        check(bytesRead>0 && active());
        offset+=bytesRead;
      }
    }
    check(identity(await handle.stat({bigint:true}))===identity(stat));
    await through(legacy.length);
    let firstWrite;
    if (bytes.toString('latin1',0,offset)===dated.slice(0,offset)) {
      await through(headerSize);
      firstWrite=bytes.toString('latin1',dated.length,dated.length+24);
      check(bytes.toString('latin1')===header(firstWrite));
    }
    check(identity(await handle.stat({bigint:true}))===identity(stat));
    return firstWrite;
  } finally {await handle.close();}
}
async function read(file,stat,active) {
  check(stat && stat.size>0n && stat.size<=maxBytes);
  const handle=await open(file,'r');
  try {
    const same=async()=>identity(await handle.stat({bigint:true}))===identity(stat);
    check(await same() && active());
    const bytes=Buffer.alloc(Number(stat.size));
    let offset=0;
    while (offset<bytes.length) {
      const {bytesRead}=await handle.read(bytes,offset,Math.min(1024*1024,bytes.length-offset),offset);
      check(bytesRead>0 && active());
      offset+=bytesRead;
    }
    check(await same() && active());
    const parsed=JSON.parse(bytes.toString('utf8'));
    check(parsed?.v===version && hash(parsed.sha256) && Array.isArray(parsed.entries));
    const data=encode(snapshot(parsed.entries,true).entries,parsed.firstWrite);
    // Canonical equality also rejects extra and duplicate JSON keys.
    check(bytes.equals(Buffer.from(data.text)));
    return {entries:data.entries,sha256:data.sha256,firstWrite:data.firstWrite,id:identity(stat)};
  } finally {await handle.close();}
}

// A dated cache is one v2 snapshot. Preserve both the original mtime and
// first-write timestamp. Old snapshots continue to use their existing mtime.
const day=86400000;
async function removeSnapshot(dir,file,stat) {
  if (!stat) return;
  check(identity(await inspect(dir,file))===identity(stat));
  await unlink(file);
}
async function existingSnapshot(dir,file) {
  try {return await inspect(dir,file);}
  catch(error) {
    if (error.code==='ENOENT' && error.path===dir) return null;
    throw error;
  }
}

export class OverviewCache {
  #entries=new Map();
  #queue=Promise.resolve();
  #saved;
  #metadata;
  #epoch=0;
  #closed=false;
  #clearing=0;
  #memory;
  #ttl;
  #deadline=Infinity;
  #timer;
  #permit;
  constructor(runtime,{retention='forever'}={},permit) {
    this.#permit=permit;
    check(['memory','forever','1','7','30'].includes(retention));
    this.#memory=retention==='memory';
    this.#ttl=this.#memory || retention==='forever'?0:Number(retention)*day;
    Object.defineProperties(this,{
      dir:{value:runtime},file:{value:join(runtime,'overview-cache.json')}
    });
  }
  get epoch() {return this.#epoch;}
  #current(epoch) {return !this.#closed && !this.#clearing && epoch===this.#epoch;}
  async #authorized(epoch) {
    if (!this.#current(epoch)) return false;
    if (!this.#permit) return true;
    try {
      if (await this.#permit()===true) return this.#current(epoch);
    } catch { /* deny an unverifiable grant */ }
    if (this.#current(epoch)) this.#forget();
    return false;
  }
  #run(task) {
    return this.#queue=this.#queue.then(task).catch(()=>false);
  }
  #forget() {
    this.#entries.clear();
    this.#saved=undefined;
    this.#metadata=undefined;
    this.#deadline=Infinity;
    clearTimeout(this.#timer);
    this.#timer=undefined;
    this.#epoch++;
  }
  #arm(deadline,retry=false) {
    if (!this.#ttl || this.#closed || this.#timer && this.#deadline===deadline && !retry) return;
    this.#deadline=deadline;
    clearTimeout(this.#timer);
    // 30 days exceeds the signed 32-bit Node timer limit.
    this.#timer=setTimeout(()=>{
      this.#timer=undefined;
      void this.expireIfNeeded();
    },retry?60000:Math.min(day,Math.max(1,deadline-Date.now())));
    this.#timer.unref();
  }
  async #fresh(stat,epoch,published) {
    if (!this.#current(epoch)) return false;
    if (!this.#ttl || !stat) return true;
    const modified=Number(stat.mtimeMs), id=identity(stat);
    if (published) this.#metadata={id,firstWrite:published.firstWrite};
    if (this.#metadata?.id!==id && modified+this.#ttl>Date.now()) {
      check(await this.#authorized(epoch));
      const firstWrite=await readHeader(this.file,stat,()=>this.#current(epoch));
      check(await this.#authorized(epoch));
      check(identity(await inspect(this.dir,this.file))===id);
      if (!this.#current(epoch)) return false;
      this.#metadata={id,firstWrite};
    }
    const first=this.#metadata?.id===id?this.#metadata.firstWrite:undefined;
    const start=first===undefined?modified:Math.min(modified,Date.parse(first)), now=Date.now();
    // An external touch cannot extend the lifetime of rows already in
    // memory. A genuine new lifetime starts only after forgetting them.
    const deadline=Math.min(this.#deadline,start+this.#ttl);
    if (start<=now+5000 && now<deadline) {
      this.#arm(deadline);
      return true;
    }
    this.#forget();
    const retired=this.#epoch;
    try {await removeSnapshot(this.dir,this.file,stat);}
    catch(error) {
      if (this.#current(retired)) this.#arm(Infinity,true);
      throw error;
    }
    return false;
  }
  // A startup check can enforce the deadline without reading any history.
  expireIfNeeded() {
    const epoch=this.#epoch;
    return this.#run(async()=>{
      if (!this.#current(epoch)) return false;
      if (!this.#ttl) return true;
      try {
        const stat=await existingSnapshot(this.dir,this.file);
        if (!this.#current(epoch)) return false;
        if (stat) await this.#fresh(stat,epoch);
        else if (Date.now()>=this.#deadline) this.#forget();
        else if (Number.isFinite(this.#deadline)) this.#arm(this.#deadline);
        return true;
      } catch {
        if (this.#current(epoch)) {
          if (Date.now()>=this.#deadline) this.#forget();
          // Windows can briefly deny access to an otherwise valid snapshot.
          // A retry still inspects the path and deadline before any removal.
          this.#arm(this.#deadline,true);
        }
        return false;
      }
    });
  }
  clear() {
    if (this.#closed) return Promise.resolve(false);
    this.#forget();
    this.#clearing++;
    // Serialized with all outstanding renames. Explicit clear is the only
    // operation in memory mode that can touch a previous installation's file.
    return this.#run(async()=>{
      try {
        const prior=await existingSnapshot(this.dir,this.file);
        if (!prior) return true;
        await removeSnapshot(this.dir,this.file,prior);
        // A different writer may already have filled the path. Leave the
        // replacement alone and never claim that the file is gone.
        return !await existingSnapshot(this.dir,this.file);
      } finally {this.#clearing--;}
    });
  }
  close() {
    this.#closed=true;
    this.#forget();
    return this.#queue;
  }
  get(key,stamp) {
    if (Date.now()>=this.#deadline) return;
    const hit=this.#entries.get(key);
    if (hit && hit.stamp===stamp) {
      const {stamp:_,...entry}=hit;
      return entry;
    }
  }
  load() {
    const epoch=this.#epoch;
    return this.#run(async()=>{
      if (this.#memory || !await this.#authorized(epoch)) return false;
      try {
        const stat=await inspect(this.dir,this.file);
        if (!await this.#fresh(stat,epoch)) return false;
        const {entries,sha256,firstWrite,id}=await read(this.file,stat,()=>this.#current(epoch) && Date.now()<this.#deadline);
        if (!await this.#authorized(epoch) || Date.now()>=this.#deadline) return false;
        check(identity(await inspect(this.dir,this.file))===id);
        if (!this.#current(epoch) || Date.now()>=this.#deadline) return false;
        this.#entries=entries;
        this.#saved={sha256,id,firstWrite};
        return true;
      } catch {
        this.#entries.clear();
        this.#saved=undefined;
        return false;
      }
    });
  }
  replace(entries,signal,epoch=this.#epoch) {
    // A new scan can start while the previous atomic rename is in flight.
    // Serialize publication and take a private copy before yielding.
    let data;
    try {
      check(this.#current(epoch) && !signal?.aborted && entries instanceof Map && entries.size<=maxFiles);
      data=snapshot([...entries],this.#memory,this.#entries,this.#saved?.sha256);
    } catch {return Promise.resolve(false);}
    const active=()=>this.#current(epoch) && !signal?.aborted && Date.now()<this.#deadline;
    // The watch heartbeat can be waiting on the renderer while a scan ends.
    // Recheck grants before staging a new snapshot and before publishing it.
    const allowed=async()=>active() && await this.#authorized(epoch) && active();
    return this.#run(async()=>{
      if (!active()) return false;
      if (this.#memory) {
        if (!await allowed()) return false;
        this.#entries=data.entries;
        return true;
      }
      let tmp,created;
      try {
        const stat=await inspect(this.dir,this.file);
        if (!await this.#fresh(stat,epoch)) return false;
        const before=identity(stat);
        const firstWrite=this.#ttl?new Date(Number.isFinite(this.#deadline)?
          this.#deadline-this.#ttl:Date.now()).toISOString():undefined;
        // Compare against the loaded encoding first. An unchanged legacy
        // snapshot does not need to be rewritten merely to add the header.
        if (!data.sha256) data=encode(data.entries,before===this.#saved?.id?this.#saved.firstWrite:firstWrite);
        if (!before || before!==this.#saved?.id || data.sha256!==this.#saved?.sha256) {
          if (!await allowed()) return false;
          if (!data.text || data.firstWrite!==firstWrite) data=encode(data.entries,firstWrite);
          const path=this.file+'.'+randomUUID()+'.tmp';
          const handle=await open(path,'wx',0o600);
          tmp=path;
          try {
            created=await handle.stat({bigint:true});
            await handle.writeFile(data.text);
            if (this.#ttl) {
              const start=new Date(firstWrite);
              await handle.utimes(start,start);
            }
            await handle.sync();
          }
          finally {await handle.close();}
          const staged=await inspect(this.dir,path);
          check(sameFile(created,staged));
          check(identity(await inspect(this.dir,this.file))===before);
          if (!await allowed()) return false;
          check(identity(await inspect(this.dir,path))===identity(staged));
          check(identity(await inspect(this.dir,this.file))===before);
          check(active());
          await rename(tmp,this.file);
          tmp=null;
          const published=await inspect(this.dir,this.file);
          check(sameFile(staged,published) && staged.size===published.size && staged.mtimeNs===published.mtimeNs);
          // The grant or binding can change during rename itself. Retract
          // only this exact publication, never a replacement at the path.
          if (!await allowed()) {
            await removeSnapshot(this.dir,this.file,published);
            return false;
          }
          if (!await this.#fresh(published,epoch,data) || !active()) return false;
          this.#saved={sha256:data.sha256,id:identity(published),firstWrite};
        } else if (!await allowed()) return false;
        if (!active()) return false;
        this.#entries=data.entries;
        return true;
      } catch {
        if (await allowed()) {
          if (!Number.isFinite(this.#deadline)) this.#arm(Date.now()+this.#ttl);
          this.#saved=undefined;
          this.#entries=data.entries; // read-only media: memory only
        }
        return false;
      } finally {
        if (tmp && created) {
          try {
            const stat=await inspect(this.dir,tmp);
            if (sameFile(created,stat)) await removeSnapshot(this.dir,tmp,stat);
          } catch { /* never remove an unverified temporary path */ }
        }
      }
    });
  }
}
