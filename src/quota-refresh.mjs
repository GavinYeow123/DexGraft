import childProcess,{spawn} from 'node:child_process';
import {quotaPlan,uuid,supportsThreadMetadata,verifiedMetadataVersion} from './telemetry.mjs';
import {owner} from './quota-history.mjs';
import {VERSION} from './settings.mjs';
import {createHash} from 'node:crypto';
import {lstat,mkdtemp,open,readFile,realpath,rm} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {dirname,join,resolve,win32} from 'node:path';
import {fileURLToPath} from 'node:url';

const samePath=(a,b)=>typeof a==='string' && typeof b==='string' &&
  win32.toNamespacedPath(a).toLowerCase()===win32.toNamespacedPath(b).toLowerCase();
const check=signal=>{if (signal?.aborted) throw Error('QUOTA_CANCELLED');};
const object=v=>v!==null && typeof v==='object' && !Array.isArray(v);

// Only the installed package supplies the expected digest. The desktop's
// direct child supplies the build ID. Never take a command or path from JSON.
async function quotaReference(signal) {
  const root=process.env.SystemRoot;
  if (!/^[a-z]:\\/i.test(root||'')) throw Error();
  const shell=join(root,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const script=fileURLToPath(new URL('./windows.ps1',import.meta.url));
  const env={};
  for (const key of ['SystemRoot','WINDIR','USERPROFILE','LOCALAPPDATA','APPDATA','TEMP','TMP',
    'HOMEDRIVE','HOMEPATH','USERNAME','ProgramData','ProgramFiles','PATH','PATHEXT']) {
    if (process.env[key]) env[key]=process.env[key];
  }
  const raw=await new Promise((done,fail)=>{
    childProcess.execFile(shell,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass',
      '-File',script,'-Mode','quotaCli'],{env,cwd:dirname(script),windowsHide:true,shell:false,
      encoding:'utf8',signal,timeout:18000,maxBuffer:4096},(err,stdout)=>err?fail(err):done(stdout));
  });
  check(signal);
  const ref=JSON.parse(raw);
  if (!object(ref) || Object.keys(ref).length!==3 ||
      typeof ref.build!=='string' || !/^[a-f0-9]{16}$/.test(ref.build) ||
      typeof ref.digest!=='string' || !/^[a-f0-9]{64}$/.test(ref.digest) ||
      !Number.isSafeInteger(ref.size) || ref.size<=0) throw Error();
  return ref;
}

const sameFile=(a,b)=>b.isFile() && ['dev','ino','size','mtimeNs','ctimeNs'].every(key=>a[key]===b[key]);
// Verify on every explicit refresh, before starting any CLI process.
export async function findQuotaCli({signal,onVerified}={}) {
  check(signal);
  const base=process.env.LOCALAPPDATA;
  if (process.platform!=='win32'|| !/^[a-z]:\\/i.test(base||'')) throw Error('QUOTA_CLI');
  try {
    const {build,digest,size}=await quotaReference(signal);
    const file=join(base,'OpenAI','Codex','bin',build,'codex.exe');
    const meta=await lstat(file,{bigint:true});
    if (!meta.isFile() || meta.size!==BigInt(size) || !samePath(await realpath(file),file)) throw Error();
    const fd=await open(file,'r');
    try {
      if (!sameFile(meta,await fd.stat({bigint:true}))) throw Error();
      const hash=createHash('sha256'), buffer=Buffer.allocUnsafe(1024*1024);
      let pos=0;
      while(pos<size) {
        check(signal);
        const {bytesRead}=await fd.read(buffer,0,Math.min(buffer.length,size-pos),pos);
        if (!bytesRead) throw Error();
        hash.update(buffer.subarray(0,bytesRead));
        pos+=bytesRead;
      }
      if (hash.digest('hex')!==digest || !sameFile(meta,await fd.stat({bigint:true}))) throw Error();
    } finally { await fd.close(); }
    if (!samePath(await realpath(file),file) || !sameFile(meta,await lstat(file,{bigint:true}))) throw Error();
    check(signal);
    onVerified?.(digest);
    return file;
  } catch {check(signal);throw Error('QUOTA_CLI');}
}

const product=s=>typeof s==='string' && /^[a-z][a-z0-9._-]{0,47}$/i.test(s) &&
  !/(?:^|[_.-])(?:acct|account|org|user|session|sk|key|token)(?:[_.-]|$)|[a-f0-9]{16}|[0-9]{8}|^[a-f0-9]{8}-[a-f0-9]{4}-/i.test(s);
const positive=n=>Number.isSafeInteger(n)&&n>0;
function groups(result) {
  // Only the fields needed to draw the limits leave this function. In
  // particular, discard account IDs, names, monetary data and reset credits.
  const byId=new Map(), at=new Date().toISOString();
  function add(row,key) {
    if (!object(row)) return;
    const id=row.limitId??key;
    if ((id!==null && !product(id)) || (key!==null && key!==id)) return;
    const windows=[];
    for(const name of ['primary','secondary']) {
      const value=row[name];
      if (!object(value)) continue;
      const {usedPercent:usedPct,resetsAt:seconds,windowDurationMins:duration}=value;
      if (!Number.isSafeInteger(usedPct)||usedPct<0||usedPct>2147483647) continue;
      const minutes=positive(duration)&&duration<=5256000?duration:null;
      const resetsAt=positive(seconds)&&seconds<253402300800?new Date(seconds*1000).toISOString():null;
      windows.push({name,minutes,usedPct,remainingPct:Math.max(0,100-usedPct),resetsAt});
    }
    if (!windows.length) return;
    const group={id,plan:quotaPlan(row.planType),at,windows};
    if (result.ordinaryUsageAllowed===false || row.spendControlReached===true) group.blocked=true;
    byId.set(id,group);
  }
  if (object(result.rateLimitsByLimitId)) {
    for (const [key,row] of Object.entries(result.rateLimitsByLimitId)) {
      if (!product(key)) continue;
      add(row,key);
      if (byId.size>32) throw Error('QUOTA_PROTOCOL');
    }
  }
  // The legacy single bucket mirrors the default entry of a complete map.
  const single=result.rateLimits;
  if (object(single) && (!byId.size || (single.limitId && !byId.has(single.limitId)))) add(single,null);
  if (!byId.size) throw Error('QUOTA_EMPTY');
  if (byId.size>32) throw Error('QUOTA_PROTOCOL');
  return [...byId.values()];
}

// The reset count belongs to this one account response, never a model or a
// local rollout. A capped list cannot establish the earliest expiry.
function accountLimits(result,details) {
  const output={groups:groups(result)};
  const {availableCount,credits}=result.rateLimitResetCredits??{};
  if (!positive(availableCount)) return output;
  output.resetCredits={availableCount};
  if (!details || !Array.isArray(credits) || credits.length!==availableCount) return output;
  const now=Math.floor(Date.now()/1000), seen=new Set();
  let first=Infinity;
  for (const item of credits) {
    if (!object(item) || item.status!=='available' || item.resetType!=='codexRateLimits' ||
        typeof item.id!=='string' || !item.id || seen.has(item.id) ||
        !positive(item.grantedAt) || item.grantedAt>now+60) return output;
    seen.add(item.id);
    // The v2 protocol defines Unix seconds, with null for no expiry.
    if (item.expiresAt===null) continue;
    if (!positive(item.expiresAt) || item.expiresAt<=Math.max(now,item.grantedAt) || item.expiresAt>=253402300800) return output;
    first=Math.min(first,item.expiresAt);
  }
  if (Number.isFinite(first)) output.resetCredits.expiresAt=new Date(first*1000).toISOString();
  else output.resetCredits.noExpiry=true; // All verified, every expiry explicitly null.
  return output;
}

// Use the default local Codex profile and its configured transport. Do not
// pass the active thread, a workspace, an arbitrary URL or API key overrides.
function options(file,home) {
  const env={CODEX_HOME:home};
  for (const key of ['SystemRoot','WINDIR','USERPROFILE','LOCALAPPDATA','APPDATA','TEMP','TMP',
    'HOMEDRIVE','HOMEPATH','USERNAME','ProgramData','ProgramFiles','PATH','PATHEXT',
    'HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','NO_PROXY','SSL_CERT_FILE','SSL_CERT_DIR','CODEX_CA_CERTIFICATE']) {
    if (process.env[key]) env[key]=process.env[key];
  }
  return {env,cwd:dirname(file),windowsHide:true,shell:false,stdio:['pipe','pipe','ignore']};
}
// A separate, explicit request can read turn times from a verified local
// installation. Do not load items or retain errors, text, or CLI identifiers.
function turnPages(threadId){
  const rows=[],seen=new Set(),cursors=new Set();
  let cursor=null;
  return {
    request:()=>({method:'thread/turns/list',params:{threadId,itemsView:'notLoaded',cursor,limit:100}}),
    accept(result){
      if(result.threadId!=null && result.threadId!==threadId || !Array.isArray(result.data) ||
          result.data.length>100 || rows.length+result.data.length>5000)throw Error();
      for(const row of result.data){
        if(!object(row) || typeof row.id!=='string' || !row.id || row.id.length>128 ||
            seen.has(row.id) || row.threadId!=null && row.threadId!==threadId ||
            !Array.isArray(row.items) || row.items.length ||
            row.itemsView!=null && row.itemsView!=='notLoaded')throw Error();
        seen.add(row.id);
        const time=n=>Number.isSafeInteger(n) && n>=0?n:null;
        rows.push({id:row.id,status:row.status==='completed'?'completed':'unknown',
          startedAt:time(row.startedAt),completedAt:time(row.completedAt),durationMs:time(row.durationMs)});
      }
      cursor=result.nextCursor;
      if(cursor==null)return rows;
      if(typeof cursor!=='string'||!cursor||cursor.length>4096||cursors.size>=50||cursors.has(cursor))throw Error();
      cursors.add(cursor);
      return null;
    }
  };
}
// Probe just the active root before sending any related IDs. The ordinary
// index API can return titles and previews even with no turns. Project
// edges immediately and never retain or forward any of those fields.
function indexPages(threadId,parents,permit,rolloutVersion) {
  const valid=id=>typeof id==='string' && uuid.test(id);
  if (!valid(threadId) || !(parents instanceof Map) || !parents.size || parents.size>100 ||
      parents.has(threadId) || typeof permit!=='function') throw Error('INVALID_THREAD');
  for (const [id,parent] of parents) if (!valid(id) || parent===id ||
    parent!==threadId && !parents.has(parent)) throw Error('INVALID_THREAD');
  const ids=[...parents.keys()],edges=new Map(),seen=new Set(),cursors=new Set();
  let phase=0,cursor=null,session;
  function summary() {
    const out={known:ids.length,matched:0,nested:0,archived:0};
    // No traversal beyond the original whitelist. A missing or contradictory
    // intermediate parent leaves its whole descendant chain unmatched.
    for (const [id,edge] of edges) {
      const path=new Set();
      let key=id;
      while (edges.has(key) && !path.has(key)) {
        path.add(key);
        key=edges.get(key).parent;
      }
      if (key!==threadId) continue;
      let expected=path.size;
      if ([...path].some(ancestor=>edges.get(ancestor).depth!==expected--)) continue;
      out.matched++;
      if (path.size>1) out.nested++;
      if (edge.archived) out.archived++;
    }
    return out;
  }
  return {
    permit,
    request:()=>({method:'thread/list',params:{currentAccountOnly:true,useStateDbOnly:true,
      includedThreadIds:phase?ids:[threadId],archived:phase===2,limit:100,cursor,
      sourceKinds:phase?['subAgentThreadSpawn']:['cli','vscode','exec','appServer']}}),
    accept(result) {
      if (!Array.isArray(result.data) || result.data.length>100) throw Error();
      for (const row of result.data) {
        if (!object(row) || seen.has(row.id) || row.ephemeral!==false ||
            !Array.isArray(row.turns) || row.turns.length) throw Error();
        seen.add(row.id);
        if (!phase) {
          if (row.id!==threadId || row.parentThreadId!=null || row.forkedFromId!=null ||
              !['cli','vscode','exec','appServer'].includes(row.source) ||
              !verifiedMetadataVersion(row.cliVersion) &&
                (!supportsThreadMetadata(rolloutVersion) || row.cliVersion!==rolloutVersion) ||
              typeof row.sessionId!=='string' || !row.sessionId || row.sessionId.length>128) throw Error();
          session=row.sessionId;
          continue;
        }
        if (!parents.has(row.id) || row.sessionId!==session) throw Error();
        const parent=row.parentThreadId,spawn=row.source?.subAgent?.thread_spawn;
        if (!valid(parent) || spawn?.parent_thread_id!==parent || !positive(spawn.depth) ||
            row.forkedFromId!=null && row.forkedFromId!==parent ||
            parents.get(row.id)!==parent) continue;
        edges.set(row.id,{parent,depth:spawn.depth,archived:phase===2});
      }
      cursor=result.nextCursor??null;
      if (cursor!==null) {
        if (typeof cursor!=='string' || !cursor || cursor.length>4096 ||
            cursors.size>=100 || cursors.has(cursor)) throw Error();
        cursors.add(cursor);
        return null;
      }
      if (!session) throw Error();
      cursors.clear();
      return ++phase===3?summary():null;
    }
  };
}
// Keep both config versions and key paths inside the adapter. The app server
// interprets TOML, checks the version at commit time and removes null values.
function limitPages({permit,change},home) {
  const file=join(home,'config.toml');
  const version=v=>typeof v==='string' && /^sha256:[a-f0-9]{64}$/.test(v);
  const valid=n=>n===null || positive(n);
  const key='max_concurrent_threads_per_session',compactKey='model_auto_compact_token_limit';
  const editsCompact=change!==undefined && object(change) && Object.hasOwn(change,'compactLimit');
  if (typeof permit!=='function' || change!==undefined && (!object(change) ||
    !version(change.version) || !valid(change.context) || !valid(change.agents) ||
    editsCompact && !valid(change.compactLimit) ||
    Object.keys(change).some(k=>!['version','context','agents','compactLimit'].includes(k)))) throw Error('INVALID_LIMITS');
  let edits, written, writeOverridden=false;
  return {
    config:true,
    async permit() {
      if (/^[\\/]{2}/.test(home) || !samePath(await realpath(home),home)) return false;
      const st=await lstat(file).catch(e=>{if(e.code!=='ENOENT') throw e;});
      if (st && (!st.isFile() || st.isSymbolicLink() || st.nlink!==1 || !samePath(await realpath(file),file))) return false;
      return permit();
    },
    request:()=>edits && !written?
      {method:'config/batchWrite',params:{edits,expectedVersion:change.version}}:
      {method:'config/read',params:{includeLayers:true}},
    accept(result) {
      if (edits && !written) {
        if (!['ok','okOverridden'].includes(result.status) || !version(result.version) ||
            !samePath(result.filePath,file)) throw Error();
        written=result.version;
        writeOverridden=result.status==='okOverridden';
        return null;
      }
      const users=result.layers.filter(l=>l?.name?.type==='user' && l.name.profile==null);
      const layer=users[0], config=layer?.config;
      if (users.length!==1 || !samePath(layer.name.file,file) || !version(layer.version) ||
          !object(config) || !object(result.config) || !Object.hasOwn(result.config,'model_context_window') ||
          !Object.hasOwn(result.config,'agents')) throw Error();
      const group=config.agents??{};
      if (!object(group) || Object.hasOwn(group,key) && Object.hasOwn(group,'max_threads')) throw Error();
      // Preserve the existing spelling. Never write both an alias and its canonical key.
      const effective=result.config.agents;
      const legacy=effective && Object.hasOwn(effective,'max_threads') && !Object.hasOwn(effective,key);
      const field=Object.hasOwn(group,'max_threads') || legacy && !Object.hasOwn(group,key)?'max_threads':key;
      const context=config.model_context_window??null,agents=group[field]??null;
      const supportsCompactLimit=Object.hasOwn(result.config,compactKey);
      const compactLimit=supportsCompactLimit?config[compactKey]??null:null;
      if (!valid(context) || !valid(agents) || !valid(compactLimit)) throw Error();
      if (change && !written) {
        // Re-read if a different CLI schema is now active. Never infer a reset
        // from a missing input, or silently drop a requested compact limit.
        if (layer.version!==change.version || supportsCompactLimit!==editsCompact) return {stale:true};
        edits=[];
        if (change.context!==context) edits.push({keyPath:'model_context_window',value:change.context,mergeStrategy:'replace'});
        if (change.agents!==agents) edits.push({keyPath:'agents.'+field,value:change.agents,mergeStrategy:'replace'});
        if (supportsCompactLimit && change.compactLimit!==compactLimit)
          edits.push({keyPath:compactKey,value:change.compactLimit,mergeStrategy:'replace'});
        if (edits.length) return null;
      }
      if (written && (written!==layer.version || context!==change.context || agents!==change.agents ||
          supportsCompactLimit!==editsCompact || editsCompact && compactLimit!==change.compactLimit)) throw Error();
      // These are the resolved settings of the helper, not necessarily the active chat.
      const currentContext=result.config.model_context_window;
      const currentAgents=effective?.[key]??effective?.max_threads;
      const currentCompact=result.config[compactKey];
      const disabled=effective?.enabled===false;
      const overridden=writeOverridden || disabled || context!==null && currentContext!==context ||
        agents!==null && currentAgents!==agents || compactLimit!==null && currentCompact!==compactLimit;
      return {version:layer.version,context,agents,overridden,disabled,supportsCompactLimit,
        ...(supportsCompactLimit?{compactLimit,resolvedCompactLimit:positive(currentCompact)?currentCompact:null}:{}),
        resolvedContext:positive(currentContext)?currentContext:null,
        resolvedAgents:positive(currentAgents)?currentAgents:null};
    }
  };
}
// Generate the CLI's own public protocol schemas without the user's profile.
// Never probe an unknown dialect by sending a real ID or a broad list query.
async function inspectMetadata(file,signal,exec) {
  const dir=await mkdtemp(join(await realpath(tmpdir()),'dg-schema-'));
  try {
    const env={SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,
      CODEX_HOME:dir,HOME:dir,USERPROFILE:dir,TEMP:dir,TMP:dir,LOCALAPPDATA:dir,APPDATA:dir};
    await new Promise((done,fail)=>exec(file,['app-server','generate-json-schema','--out',dir],
      {env,cwd:dir,windowsHide:true,shell:false,signal,timeout:6000,maxBuffer:16384},err=>err?fail(err):done()));
    const schema=async name=>{
      const path=join(dir,'v2',name+'.json'),st=await lstat(path);
      if(!st.isFile() || st.size>65536 || !samePath(await realpath(path),path)) throw Error();
      const s=JSON.parse(await readFile(path,{encoding:'utf8',signal}));
      if(s.title!==name || s.type!=='object') throw Error();
      return s;
    };
    const list=(await schema('ThreadListParams')).properties,turns=await schema('ThreadTurnsListParams');
    return list.currentAccountOnly?.type==='boolean' && list.useStateDbOnly?.type==='boolean' &&
      [list.includedThreadIds.type].flat().includes('array') && list.includedThreadIds.items?.type==='string' &&
      turns.properties.threadId?.type==='string' &&
      turns.properties.itemsView?.anyOf?.some(v=>v.$ref==='#/definitions/TurnItemsView') &&
      turns.definitions.TurnItemsView.oneOf.some(v=>v.type==='string' && Array.isArray(v.enum) && v.enum.includes('notLoaded'));
  } finally {await rm(dir,{recursive:true,force:true,maxRetries:3});}
}
function query(child,home,signal,pages,resetDetails,inspect) {
  return new Promise((resolve,reject)=>{
    let stage=1,bytes=0,lines=0,text='',complete=false;
    function finish(code,data) {
      if (complete) return;
      complete=true;
      signal.removeEventListener('abort',cancel);
      child.stdout.off('data',receive);
      text='';
      // EOF lets the private stdio server shut down normally. On cancellation
      // or a stalled shutdown, stop only the newly spawned process by handle.
      child.stdin.end();
      child.stdout.resume();
      const stop=()=>{
        if (child.pid&&child.exitCode==null&&child.signalCode==null&&!child.killed) {
          try {child.kill();} catch { /* already exited */ }
        }
      };
      if (code) {stop();reject(Error(code));return;}
      const guard=setTimeout(stop,750);
      guard.unref();
      child.once('exit',()=>clearTimeout(guard));
      resolve(data);
    }
    const cancel=()=>finish('QUOTA_CANCELLED');
    const fail=()=>finish('QUOTA_UNAVAILABLE');
    const write=data=>child.stdin.write(JSON.stringify(data)+'\n');
    let authorizing=false;
    function initialized() {
      stage=2;
      write({method:'initialized'});
      if (pages) sendPage();
      else write({id:2,method:'account/rateLimits/read',params:{excludeResetCreditDetails:!resetDetails}});
    }
    function sendPage() {
      if (!pages.permit) return write({id:stage,...pages.request()});
      authorizing=true;
      Promise.resolve().then(pages.permit).then(ok=>{
        if (complete) return;
        if (ok!==true || signal.aborted) return cancel();
        authorizing=false;
        write({id:stage,...pages.request()});
      }).catch(cancel);
    }
    function receive(chunk) {
      if (complete) return;
      bytes+=Buffer.byteLength(chunk);
      // A save includes two independent layered config reads. Bound each response
      // and the whole exchange, retaining the original cap on all other protocols.
      const cap=1024*1024;
      if (bytes>(pages?.config?3:1)*cap) return finish('QUOTA_PROTOCOL');
      text+=chunk;
      try {
        let idx;
        while (!complete && (idx=text.indexOf('\n'))!==-1) {
          if (++lines>256 || pages?.config && Buffer.byteLength(text.slice(0,idx))>cap) return finish('QUOTA_PROTOCOL');
          const line=text.slice(0,idx).trim();
          text=text.slice(idx+1);
          if (!line) continue;
          const response=JSON.parse(line);
          if (!object(response)) return finish('QUOTA_PROTOCOL');
          if (!Object.hasOwn(response,'id')) continue; // ignore notifications
          if (authorizing || response.method!=null || response.id!==stage) return finish('QUOTA_PROTOCOL');
          if (response.error!=null) return fail();
          if (!object(response.result)) return finish('QUOTA_PROTOCOL');
          if (stage===1) {
            if (!samePath(response.result.codexHome,home)) return finish('QUOTA_CLI');
            if (pages && !pages.config && !pages.identity) {
              const agent=response.result.userAgent;
              const cli=typeof agent==='string' && /^[\w.-]+\/([^\s]+)(?:\s|$)/.exec(agent)?.[1];
              if (!supportsThreadMetadata(cli)) return finish('QUOTA_CLI');
              if (!verifiedMetadataVersion(cli)) {
                authorizing=true;
                inspect().then(ok=>{
                  if (complete) return;
                  if (ok!==true || signal.aborted) return finish('QUOTA_CLI');
                  authorizing=false;
                  initialized();
                }).catch(()=>finish('QUOTA_CLI'));
                continue;
              }
            }
            initialized();
          } else if(pages){
            const done=pages.accept(response.result);
            if(done)return finish(null,done);
            stage++;
            sendPage();
          } else return finish(null,accountLimits(response.result,resetDetails));
        }
        if (pages?.config && Buffer.byteLength(text)>cap) return finish('QUOTA_PROTOCOL');
      } catch (err) {finish(err.message==='QUOTA_EMPTY'?'QUOTA_EMPTY':'QUOTA_PROTOCOL');}
    }
    child.on('error',fail);
    child.on('close',fail);
    child.stdout.on('error',fail);
    child.stdin.on('error',fail);
    child.stdout.setEncoding('utf8').on('data',receive);
    signal.addEventListener('abort',cancel,{once:true});
    if (signal.aborted) return cancel();
    write({id:1,method:'initialize',params:{clientInfo:{name:'codex_powertools',version:VERSION},
      ...(pages?.identity?{capabilities:{experimentalApi:true}}:{})}});
  });
}

// Reuse only a successful probe for an identical reverified executable.
// Only the digest stays in memory after removing the temporary schemas.
let metadataDigest;
// Hooks for isolated tests stay in Node, never in the widget or a page DTO.
function createReader({locate=findQuotaCli,start=spawn,exec=childProcess.execFile,timeout=18000}={},pagesFor=null) {
  let busy=false;
  return async (optionsIn={})=>{
    const {signal,resetDetails}=optionsIn;
    const home=resolve(process.env.CODEX_HOME||join(homedir(),'.codex'));
    const pages=pagesFor?.(optionsIn,home);
    check(signal);
    if (busy) throw Error('QUOTA_BUSY');
    busy=true;
    const stop=new AbortController(),timer=setTimeout(()=>stop.abort(),timeout);
    const request=signal?AbortSignal.any([signal,stop.signal]):stop.signal;
    try {
      if ((pages?.config || pages?.identity) && !await pages.permit()) throw Error('QUOTA_CANCELLED');
      check(request);
      let digest;
      const file=await locate({signal:request,onVerified:value=>{digest=value;}});
      check(request);
      if ((pages?.config || pages?.identity) && !await pages.permit()) throw Error('QUOTA_CANCELLED');
      check(request);
      const child=start(file,['app-server','--stdio','-c','analytics.enabled=false',
        '-c','check_for_update_on_startup=false'],options(file,home));
      return await query(child,home,request,pages,resetDetails===true,async()=>{
        if (digest && digest===metadataDigest) return true;
        let current;
        if (file!==await locate({signal:request,onVerified:value=>{current=value;}}) || current!==digest) return false;
        check(request);
        const supported=await inspectMetadata(file,request,exec);
        if(supported && digest)metadataDigest=digest;
        return supported;
      });
    } catch (err) {
      check(signal);
      if (stop.signal.aborted) throw Error('QUOTA_TIMEOUT');
      if (pages?.identity && err?.message==='QUOTA_CANCELLED') throw Error('QUOTA_CANCELLED');
      if (['QUOTA_CLI','QUOTA_PROTOCOL','QUOTA_EMPTY'].includes(err?.message)) throw Error(err.message);
      throw Error('QUOTA_UNAVAILABLE');
    } finally { clearTimeout(timer);busy=false; }
  };
}
export const createQuotaReader=hooks=>createReader(hooks);
export const createChatLimitReader=hooks=>createReader(hooks,limitPages);
export const chatLimits=createChatLimitReader();
export const createAgentIndexReader=hooks=>createReader(hooks,({threadId,parents,permit,cliVersion})=>
  indexPages(threadId,parents,permit,cliVersion));
export const readAgentIndex=createAgentIndexReader();
export const createHistoryReader=hooks=>createReader(hooks,({threadId:id})=>{
  if(typeof id!=='string'||!uuid.test(id))throw Error('INVALID_THREAD');
  return turnPages(id);
});
export const readTimingHistory=createHistoryReader();
export const readQuota=createQuotaReader();

// Home has no verified thread. Ask only for the selected local CLI identity.
// No saved-login enumeration, credential reads, proactive refresh or quota request.
export const createScopeReader=hooks=>createReader(hooks,({permit})=>({
  identity:true,permit,
  request:()=>({method:'account/read',params:{refreshToken:false}}),
  accept(result) {
    const scope=result.account?.type==='chatgpt' && owner({account_scoped:true,model_provider:'openai',
      creator_account_id:result.workspaceRouting?.chatgptAccountId,creator_user_id:result.userId});
    if (!scope) throw Error('QUOTA_PROTOCOL');
    return scope;
  }
}));
export const readQuotaScope=createScopeReader();
