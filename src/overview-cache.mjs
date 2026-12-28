import {quotaPlan} from './telemetry.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {lstat,open,realpath,rename,unlink} from 'node:fs/promises';
import {isAbsolute,join,resolve} from 'node:path';

// Keep the native-compatible v2 envelope and unchanged overview projection.
// Optional weekly evidence has its own version. Older readers miss and rebuild.
const version=2, maxBytes=64*1024*1024, maxFiles=8192, maxRows=250000;
const hash=x=>typeof x==='string' && /^[0-9a-f]{64}$/.test(x);
const count=x=>Number.isSafeInteger(x) && x>=0;
const label=x=>x===null || typeof x==='string' && /^[a-z][a-z0-9._-]{0,47}$/i.test(x) &&
  !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x) &&
  !/(?:^|[_.-])(?:acct|account|org|user|session|sk|key|token)(?:[_.-]|$)|[a-f0-9]{16}|[0-9]{8}/i.test(x);
function check(ok) { if (!ok) throw Error('OVERVIEW_CACHE'); }

// Rebuild every record from primitives in both directions. Never serialize
// a caller's object, including any future ledger fields or toJSON hooks.
function projectResponse({at,model,effort,invalidWrite,usage},intern) {
  const {input,cached,write,output,reasoning,total}=usage;
  check(typeof at==='string' && at.length===24 && new Date(at).toISOString()===at);
  check(label(model) && label(effort) && (model!==null || effort===null));
  check(count(input) && count(output) && count(total) && total===input+output &&
    (cached===null || count(cached) && cached<=input) &&
    (reasoning===null || count(reasoning) && reasoning<=output) &&
    typeof invalidWrite==='boolean' && (write===null || !invalidWrite && count(write)));
  return Object.freeze({at,model:intern(model),effort:intern(effort),invalidWrite,
    usage:Object.freeze({input,cached,write,output,reasoning,total})});
}
// Weekly evidence is optional and bound to this exact log set and verified
// account + user. A tag cannot be used as an account selector across files.
const reviewTag=(scope,key,stamp)=>createHash('sha256').update('weekly-v1/'+scope+'/'+key+'/'+stamp).digest('hex');
const pct=v=>Number.isFinite(v) && v>=0 && v<=100;
const reset=(v,at,minutes)=>Number.isSafeInteger(v) && v>at && v<253402300800000 &&
  v%1000===0 && v-at<=(minutes+1)*60000;
function projectWeekly({v,tag,cost,samples},child) {
  check(v===1 && hash(tag) && count(cost) && cost>0 && cost<=8192*1024*1024 && Array.isArray(samples) &&
    samples.length<=(child?0:16384));
  const clean=Array.from(samples,row=>{
    check(Array.isArray(row) && row.length===6);
    const [at,end,used,plan,short,shortReset]=row;
    check(count(at) && at>0 && reset(end,at,10080) && pct(used) && quotaPlan(plan)===plan &&
      (short===null?shortReset===null:pct(short) && reset(shortReset,at,300)));
    return Object.freeze([at,end,used,plan,short,shortReset]);
  });
  return Object.freeze({v,tag,cost,samples:Object.freeze(clean)});
}
// One budget for the entire snapshot, including when reading one file at a time.
function projection(prior,withWeekly=false) {
  let rows=0, edges=0, observations=0;
  const entries=new Map(), labels=new Map();
  // Repeated slugs dominate strings in long histories. Share only already
  // validated model and effort labels within this one bounded projection.
  function intern(x) {
    if (!x) return x;
    const hit=labels.get(x);
    if (hit) return hit;
    if (labels.size<1024) labels.set(x,x);
    return x;
  }
  function append([key,{stamp,child,parent,refs,partial,responses,project,weekly}]) {
    check(entries.size<maxFiles && hash(key) && hash(stamp) && !entries.has(key) && typeof child==='boolean' &&
      (project===undefined || !child && hash(project)) &&
      (parent===undefined || child && hash(parent)) && (partial===undefined || partial===true) &&
      Array.isArray(responses) && responses.length<=(child&&!parent?0:16384));
    // Only reuse arrays previously projected and deep-frozen by this instance.
    // A matching filename, stamp or caller-supplied frozen object is insufficient.
    const hit=prior?.get(key);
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
    const extra=withWeekly && weekly!==undefined ? projectWeekly(weekly,child) : null;
    observations+=extra?.samples.length??0;
    check(observations<=maxRows);
    const entry={stamp,child,...(project?{project}:{}),...(parent?{parent}:{}),...(links?{refs:Object.freeze(links)}:{}),
      ...(partial?{partial:true}:{}),...(extra?{weekly:extra}:{}),responses:responses===hit?.responses ? responses :
        Object.freeze(Array.from(responses,r=>projectResponse(r,intern)))};
    check(entry.responses.length===responses.length);
    entries.set(key,entry);
    return [key,entry];
  }
  return {entries,append};
}
// Compare only our private projections. A hot scan typically shares the frozen
// arrays. An explicit rescan may supply new arrays with the same contents.
function equal(a,b) {
  if (a===b) return true;
  if (!a || !b || typeof a!=='object' || typeof b!=='object') return false;
  if (Array.isArray(a)) return a.length===b.length && a.every((v,i)=>equal(v,b[i]));
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length && keys.every(k=>equal(a[k],b[k]));
}
function withoutStamp({stamp, ...entry}) {return entry;}
function unchanged(entries,prior) {
  if (entries.size!==prior.size) return false;
  for (const [key,item] of entries) if (!equal(item,prior.get(key))) return false;
  return true;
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
const chunkSize=256*1024, footerLength=',"sha256":"'.length+64+2;
// All strings in a valid v2 projection are ASCII. Stream only private, sorted
// pairs, binding the original closing brace to the hash as in legacy v2.
async function encode(handle,entries,firstWrite,active) {
  const digest=createHash('sha256');
  let text=header(firstWrite)+'[', separator='', written=0;
  for (const key of [...entries.keys()].sort()) {
    const pair=JSON.stringify([key,entries.get(key)]);
    check(pair.length<=8*1024*1024);
    text+=separator+pair;
    separator=',';
    check(written+text.length+1+footerLength<=maxBytes && active());
    if (text.length>=chunkSize) {
      digest.update(text);
      await handle.writeFile(text);
      written+=text.length;
      text='';
    }
  }
  const sha256=digest.update(text).update(']}').digest('hex');
  check(active());
  await handle.writeFile(text+'],"sha256":"'+sha256+'"}');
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
// A matching digest alone does not exclude duplicate/extra keys or noncanonical
// numbers. Match the exact tokens of our validated projection against a single
// pair, without re-serializing the cache. Its strings never require JSON escaping.
function canonical(text,pair) {
  let i=0;
  function token(t) {
    check(text.startsWith(t,i));
    i+=t.length;
  }
  function value(x) {
    if (typeof x==='string') {token('"');token(x);token('"');}
    else if (!x || typeof x!=='object') token(String(x));
    else if (Array.isArray(x)) {
      token('[');
      for (let j=0;j<x.length;j++) {if (j) token(',');value(x[j]);}
      token(']');
    } else {
      token('{');
      let comma=false;
      for (const k in x) {
        if (!Object.hasOwn(x,k)) continue;
        if (comma) token(',');
        token('"');token(k);token('":');value(x[k]);
        comma=true;
      }
      token('}');
    }
  }
  value(pair);
  check(i===text.length);
}
async function read(file,stat,active) {
  check(stat && stat.size>=legacy.length+2+footerLength && stat.size<=maxBytes);
  const handle=await open(file,'r');
  try {
    const same=async()=>identity(await handle.stat({bigint:true}))===identity(stat);
    const bytes=Buffer.alloc(chunkSize), end=Number(stat.size)-footerLength;
    async function chunk(at,limit) {
      const size=Math.min(limit-at,bytes.length);
      let n=0;
      while (n<size) {
        check(active());
        const {bytesRead}=await handle.read(bytes,n,size-n,at+n);
        check(bytesRead>0 && active());
        n+=bytesRead;
      }
      return bytes.subarray(0,n);
    }
    // Authenticate the exact body before parsing, retaining only a bounded
    // scratch buffer. Verify the same handle and deadline across both passes.
    check(await same() && active());
    const digest=createHash('sha256');
    let opening;
    for (let i=0;i<end;i+=chunkSize) {
      const part=await chunk(i,end);
      if (!i) {
        const lead=part.toString('latin1',0,headerSize+1);
        const firstWrite=lead.startsWith(dated)?lead.slice(dated.length,dated.length+24):undefined;
        opening=header(firstWrite)+'[';
        check(lead.startsWith(opening));
      }
      digest.update(part);
      if (i+part.length===end) check(part.at(-1)===93); // final ']'
    }
    const sha256=digest.update('}').digest('hex');
    const tail=await chunk(end,Number(stat.size));
    check(tail.toString('latin1')===',"sha256":"'+sha256+'"}' && await same() && active());
    // The final responses array always ends each v2 pair with "]}]". Neither
    // a model slug nor a date/hash can contain that delimiter. Weekly tuples
    // precede responses. The writer and reader bound each pair to 8 MiB.
    const {entries,append}=projection(null,true);
    const verify=createHash('sha256').update(opening);
    const maxPair=8*1024*1024, scratch=Buffer.alloc(Math.min(end,maxPair+chunkSize));
    let size=0, previous='';
    for (let i=opening.length;i<end-1;i+=chunkSize) {
      const part=await chunk(i,end-1);
      verify.update(part);
      let from=Math.max(0,size-2);
      size+=part.copy(scratch,size);
      const pending=scratch.subarray(0,size);
      let pos=0, stop;
      while ((stop=pending.indexOf(']}]',from))!==-1) {
        if (previous) check(pending[pos++]===44); // comma
        check(stop+3-pos<=maxPair);
        const raw=pending.toString('latin1',pos,stop+3);
        const pair=append(JSON.parse(raw));
        check(pair[0]>previous);
        canonical(raw,pair);
        previous=pair[0];
        from=pos=stop+3;
      }
      if (pos) scratch.copyWithin(0,pos,size);
      size-=pos;
      check(size<=maxPair);
    }
    check(!size && verify.update(']}').digest('hex')===sha256 && await same() && active());
    return {entries,id:identity(stat)};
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
  // Display labels have the same lifetime as the grant, never the disk projection.
  #projectLabels=new Map();
  projectLabels(epoch) {
    if (this.#current(epoch) && Date.now()<this.#deadline) return this.#projectLabels;
  }
  #queue=Promise.resolve();
  #savedId;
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
    this.#projectLabels.clear();
    this.#projectLabels=new Map();
    this.#savedId=undefined;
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
      const {stamp:_,weekly,...entry}=hit;
      return entry;
    }
  }
  // Never infer identity from a snapshot. A caller without a live, verified
  // scope must use the original logs. get() never returns quota data.
  reviewEntry(scope,key,stamp,now,epoch) {
    if (!hash(scope) || !this.#current(epoch) || Date.now()>=this.#deadline) return;
    const hit=this.#entries.get(key),weekly=hit?.weekly;
    if (!weekly || hit.stamp!==stamp || weekly.tag!==reviewTag(scope,key,stamp) ||
        weekly.samples.some(row=>row[0]>now)) return;
    const samples=weekly.samples.map(([at,reset,used,plan,short,shortReset])=>
      ({at,reset,used,plan,short,shortReset}));
    const {stamp:_,weekly:extra,...entry}=hit;
    return {entry,stamp,cost:weekly.cost,now,
      record:{scope,samples,partial:!!hit.partial,future:false}};
  }
  replaceReview(scope,memo,signal,epoch) {
    if (this.#memory || !hash(scope) || !this.#current(epoch) || signal?.aborted ||
        !(memo instanceof Map) || memo.size>maxFiles) return Promise.resolve(false);
    const rows=new Map();
    try {
      for (const [key,{stamp,entry,cost,record}] of memo) {
        check(hash(key) && hash(stamp) && record.scope===scope && !record.future);
        if (record.samples.length>16384) continue;
        const samples=record.samples.map(p=>[p.at,p.reset,p.used,p.plan,p.short,p.shortReset]);
        rows.set(key,{...entry,stamp,weekly:{v:1,tag:reviewTag(scope,key,stamp),cost,samples}});
      }
    } catch {return Promise.resolve(false);}
    return this.#replace(rows,signal,epoch,scope);
  }
  load() {
    const epoch=this.#epoch;
    return this.#run(async()=>{
      if (this.#memory || !await this.#authorized(epoch)) return false;
      try {
        const stat=await inspect(this.dir,this.file);
        if (!await this.#fresh(stat,epoch)) return false;
        const {entries,id}=await read(this.file,stat,()=>this.#current(epoch) && Date.now()<this.#deadline);
        if (!await this.#authorized(epoch) || Date.now()>=this.#deadline) return false;
        check(identity(await inspect(this.dir,this.file))===id);
        if (!this.#current(epoch) || Date.now()>=this.#deadline) return false;
        this.#entries=entries;
        this.#savedId=id;
        return true;
      } catch {
        this.#entries.clear();
        this.#savedId=undefined;
        return false;
      }
    });
  }
  replace(entries,signal,epoch=this.#epoch) {
    return this.#replace(entries,signal,epoch,null);
  }
  #replace(entries,signal,epoch,scope) {
    // A new scan can start while the previous atomic rename is in flight.
    // Serialize publication and take a private copy before yielding.
    let projected;
    try {
      check(this.#current(epoch) && !signal?.aborted && entries instanceof Map && entries.size<=maxFiles);
      const copy=projection(this.#entries,!!scope);
      for (const pair of entries) copy.append(pair);
      projected=copy.entries;
    } catch {return Promise.resolve(false);}
    const active=()=>this.#current(epoch) && !signal?.aborted && Date.now()<this.#deadline;
    // The watch heartbeat can be waiting on the renderer while a scan ends.
    // Recheck grants before staging a new snapshot and before publishing it.
    const allowed=async()=>active() && await this.#authorized(epoch) && active();
    return this.#run(async()=>{
      if (!active()) return false;
      // Merge inside the serialized queue. A simultaneous overview refresh
      // must retain matching evidence. Never carry it onto a changed stamp.
      if (scope) {
        let responses=0,edges=0,observations=0;
        for (const [key,item] of this.#entries) {
          if (projected.has(key)) continue;
          if (item.weekly && item.weekly.tag===reviewTag(scope,key,item.stamp)) continue;
          projected.set(key,item);
        }
        for (const item of projected.values()) {
          responses+=item.responses.length;
          edges+=item.refs?.length??0;
          observations+=item.weekly?.samples.length??0;
        }
        if (projected.size>maxFiles || Math.max(responses,edges,observations)>maxRows) return false;
      } else {
        for (const [key,item] of projected) {
          const prior=this.#entries.get(key);
          if (prior?.weekly && prior.stamp===item.stamp && equal(this.get(key,item.stamp),withoutStamp(item)))
            projected.set(key,prior);
        }
      }
      if (this.#memory) {
        if (!await allowed()) return false;
        this.#entries=projected;
        return true;
      }
      let tmp,created;
      try {
        const stat=await inspect(this.dir,this.file);
        if (!await this.#fresh(stat,epoch)) return false;
        const before=identity(stat);
        // Compare inside the queue: a prior publication may have changed
        // the destination or the snapshot since this scan began. A legacy
        // cache never needs a rewrite just to add a timestamp.
        if (!before || before!==this.#savedId || !unchanged(projected,this.#entries)) {
          if (!await allowed()) return false;
          const firstWrite=this.#ttl?new Date(Number.isFinite(this.#deadline)?
            this.#deadline-this.#ttl:Date.now()).toISOString():undefined;
          const path=this.file+'.'+randomUUID()+'.tmp';
          const handle=await open(path,'wx',0o600);
          tmp=path;
          try {
            created=await handle.stat({bigint:true});
            await encode(handle,projected,firstWrite,active);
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
          if (!await this.#fresh(published,epoch,{firstWrite}) || !active()) return false;
          this.#savedId=identity(published);
        } else if (!await allowed()) return false;
        if (!active()) return false;
        this.#entries=projected;
        return true;
      } catch {
        if (await allowed()) {
          if (!Number.isFinite(this.#deadline)) this.#arm(Date.now()+this.#ttl);
          this.#savedId=undefined;
          this.#entries=projected; // read-only media: memory only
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
