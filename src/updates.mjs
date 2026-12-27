import {randomUUID} from 'node:crypto';
import {alive,locked,switchReserved,inspectLease,createLease,checkLease,releaseLease,skipMissing} from './version-store.mjs';
import {lstat,readFile,open,rename,unlink,writeFile} from 'node:fs/promises';
import {join,isAbsolute,resolve} from 'node:path';
import {compareVersions,parseVersion,publicKeyOf,plainDir,requireUpdate,UpdateError,
  digest,verifyManifest,stagePackage,manifestName,signatureName,packageName,installable,nativeBase} from './update-package.mjs';
import {downloadBytes} from './update-network.mjs';
export {compareVersions,parseVersion};

import {RELEASE} from './release-source.mjs';
import {describeProduct,downloadProduct} from './product-release.mjs';
import {PRODUCT_VERSION} from './settings.mjs';
const extra=()=>({kind:'',adapterLatest:'',publishedAt:'',manualOnly:false});
const period=12*60*60*1000, backoff=30*60*1000;
const switches=['autoCheck','autoDownload','autoInstall'];
const defaults=(product=false)=>({...extra(),v:2,channel:product&&PRODUCT_VERSION.includes('-')?'beta':'stable',autoCheck:true,autoDownload:false,autoInstall:false,
  ignored:'',later:'',until:0,checked:0,failed:0,latest:'',notes:'',source:''});
const textNotes=text=>typeof text==='string'?text.slice(0,4096)
  .replace(/\r\n?/g,'\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g,'').trim():'';
const safeCode=e=>e instanceof UpdateError&&/^UPDATE_[A-Z0-9_]{1,45}$/.test(e.message)?e.message:'UPDATE_STORAGE';
const channelOK=s=>s==='stable'||s==='beta';
const validVersion=v=>v===''||!!parseVersion(v);
async function load(file,product) {
  let info;
  try {info=await lstat(file);}
  catch(e) {if(e.code==='ENOENT') return defaults(product);throw e;}
  requireUpdate(info.isFile()&&info.nlink===1&&!info.isSymbolicLink()&&info.size<=32768,'STATE');
  const raw=await readFile(file);
  let state;
  try {state=JSON.parse(raw);} catch {}
  const {sha256,...s}=state||{};
  requireUpdate(raw.length<=32768&&digest(JSON.stringify(s))===sha256,'STATE');
  if(s.v===1&&Object.keys(s).length===Object.keys(defaults()).length-4)Object.assign(s,extra(),{v:2});
  requireUpdate(s.v===2&&['','full','adapter'].includes(s.kind)&&validVersion(s.adapterLatest)&&
    typeof s.manualOnly==='boolean'&&typeof s.publishedAt==='string'&&s.publishedAt.length<=32&&
    Object.keys(s).length===Object.keys(defaults()).length&&channelOK(s.channel)&&
    switches.every(name=>typeof s[name]==='boolean')&&
    [s.ignored,s.later,s.latest].every(validVersion)&&s.notes===textNotes(s.notes)&&
    [s.until,s.checked,s.failed].every(t=>Number.isSafeInteger(t)&&t>=0&&t<8640000000000000)&&
    typeof s.source==='string'&&(!s.source||/^[0-9a-f]{64}$/.test(s.source)),'STATE');
  return s;
}
async function save(file,s,lease,lifecycle) {
  const tmp=file+'.'+randomUUID()+'.tmp';
  const data=JSON.stringify({...s,sha256:digest(JSON.stringify(s))});
  await writeFile(tmp,data,{flag:'wx',mode:0o600});
  try {
    try {
      if(lifecycle)checkLease(lifecycle.file,lifecycle);
      checkLease(lease.file,lease,'update');
    } catch {throw new UpdateError('BUSY');}
    await rename(tmp,file);
  }
  catch(e){await unlink(tmp).catch(()=>{});throw e;}
}

// Pre-1.4.1 readers have no current.json hold. Hand a verified full
// rollback back to them with the same version-specific rule they understand.
// They reject extra policy fields. Unreadable preferences already disable
// updates and must never be overwritten to enable recovery.
export async function holdForLegacy(home,version,existing) {
  requireUpdate(installable(version),'VERSION');
  const lease=existing||await createLease(join(home,'updates.lock'),'update');
  try {
    const file=join(home,'updates.json');
    const state=await load(file,true).catch(e=>{
      if(e.message!=='UPDATE_STATE')throw e;
    });
    if(!state?.source || state.ignored===version)return;
    if(!state.ignored||compareVersions(state.ignored,version)<0)state.ignored=version;
    else {
      // Older policies have only one ignore slot. Preserve an explicit
      // skip of a newer version and reserve their other per-version slot.
      state.later=version;
      state.until=Date.UTC(9999,11,31);
    }
    await save(file,state,lease);
  }finally{if(!existing)await releaseLease(lease);}
}

// Serialize stale cleaners on the crash-recoverable lifecycle lease. Keep any
// legacy .reclaim guard until its owner's *and* the update's identity check out.
// Maintenance and offline recovery already hold the lifecycle lease.
export async function recoverUpdateLease(home,expected,expectedGuard) {
  await plainDir(home);
  const file=join(home,'updates.lock'),guardFile=file+'.reclaim';
  const prior=expected===undefined?await inspectLease(file,'update'):expected;
  const guard=expectedGuard===undefined?await inspectLease(guardFile,'update'):expectedGuard;
  checkLease(file,prior,'update');
  checkLease(guardFile,guard,'update');
  if((prior&&alive(prior.pid))||(guard&&alive(guard.pid)))throw new UpdateError('BUSY');
  if(prior)await releaseLease(prior,true);
  if(guard)await releaseLease(guard,true);
}
export async function claimUpdateLease(home,lifecycle) {
  const file=join(home,'updates.lock');
  try {
    const guard=await inspectLease(file+'.reclaim','update');
    if(!guard){
      try {return await createLease(file,'update');}
      catch(e) {if(e.code!=='EEXIST')throw e;}
    }
    const prior=await inspectLease(file,'update');
    if((prior&&alive(prior.pid))||(guard&&alive(guard.pid)))throw new UpdateError('BUSY');
    // A channel change already owns this lease. After an interrupted
    // change both leases may be stale; never wait for our own new holder.
    if(lifecycle){
      checkLease(lifecycle.file,lifecycle);
      await recoverUpdateLease(home,prior,guard);
    }else await locked(home,()=>recoverUpdateLease(home,prior,guard));
    // A concurrent claimant may win here. Never unlink their new token.
    return await createLease(file,'update');
  } catch(e) {
    if(e.code&&e.code!=='EEXIST'&&e.code!=='ENOENT')throw e;
    throw new UpdateError('BUSY');
  }
}
async function latestRelease(source,channel) {
  const stable=channel==='stable';
  const base='https://api.github.com/repos/'+source.repo+'/releases';
  const load=async suffix=>{
    const raw=await downloadBytes(base+suffix,{source,limit:4*1024*1024});
    try {return JSON.parse(raw);} catch {throw new UpdateError('RESPONSE');}
  };
  let data;
  try {data=await load(stable?'/latest':'?per_page=100');}
  catch(e){
    if(e.message==='UPDATE_HTTP_404')return null;
    if(stable||e.message!=='UPDATE_LIMIT')throw e;
    // Rich release listings can outgrow one response. Keep the same newest
    // 100 releases, the per-response bound and the pinned repository. A bad
    // or incomplete page is never a reason to install from a partial result.
    data=[];
    const seen=new Set();
    for(let page=1;page<=5;page++){
      const rows=await load('?per_page=20&page='+page);
      requireUpdate(Array.isArray(rows)&&rows.length<=20,'RESPONSE');
      for(const row of rows){
        requireUpdate(typeof row?.tag_name==='string'&&!seen.has(row.tag_name),'RESPONSE');
        seen.add(row.tag_name);
        data.push(row);
      }
      if(rows.length<20)break;
    }
  }
  requireUpdate(stable?data&&typeof data.tag_name==='string':Array.isArray(data)&&data.length<=100,'RESPONSE');
  let selected=null;
  for (const r of stable?[data]:data) {
    if (!r||r.draft!==false||typeof r.prerelease!=='boolean'||typeof r.tag_name!=='string'||!r.tag_name.startsWith('v')) continue;
    const v=r.tag_name.slice(1),parsed=parseVersion(v);
    if(!installable(v)||!parsed||stable&&(r.prerelease||parsed.ids.length)) continue;
    if(!selected||compareVersions(v,selected.version)>0) selected={version:v,notes:textNotes(r.body),assets:r.assets,publishedAt:typeof r.published_at==='string'&&Number.isFinite(Date.parse(r.published_at))?new Date(r.published_at).toISOString():''};
  }
  if (stable&&!selected) throw new UpdateError('RESPONSE');
  return selected;
}

// Read the installer marker, never an adapter preference, release body or
// renderer field. A missing marker denotes a legacy home.
async function nativeInstall(home) {
  const path=join(home,'powertools.json');
  const st=await lstat(path).catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(!st)return '';
  requireUpdate(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.size<=4096,'NATIVE_REQUIRED');
  const h=await open(path,'r');
  try {
    const now=await h.stat();
    requireUpdate(now.ino===st.ino&&now.dev===st.dev&&now.size===st.size,'NATIVE_REQUIRED');
    let meta;
    try {meta=JSON.parse(await h.readFile('utf8'));} catch {}
    requireUpdate(meta?.product==='CodexPowertools'&&meta.format===1&&installable(meta.base)&&
      (!Object.hasOwn(meta,'native')||meta.native===nativeBase),'NATIVE_REQUIRED');
    return meta.native||'';
  } finally {await h.close();}
}
async function downloadRelease(home,release,source,onProgress) {
  const {version,assets}=release;
  requireUpdate(Array.isArray(assets)&&assets.length<=256,'ASSET');
  const get=(name,limit,total=0)=>{
    const matches=assets.filter(a=>a?.name===name);
    requireUpdate(matches.length===1&&matches[0].state==='uploaded'&&
      Number.isSafeInteger(matches[0].size)&&matches[0].size>0&&matches[0].size<=limit,'ASSET');
    // Reconstruct from the pinned repository. Never follow URLs in the release body or assets.
    const path='https://github.com/'+source.repo+'/releases/download/v'+version+'/'+name;
    return downloadBytes(path,{asset:true,source,limit,total,onProgress});
  };
  const bytes=await get(manifestName,4096), sig=await get(signatureName,64);
  const manifest=verifyManifest(bytes,sig,source.publicKey,version,await nativeInstall(home));
  const body=await get(packageName(version),manifest.bytes,manifest.bytes);
  return stagePackage(home,manifest,body);
}
function reset(s) {
  Object.assign(s,extra(),{ignored:'',later:'',until:0,checked:0,failed:0,latest:'',notes:''});
}
function adjust(s,action,value,now) {
  if(action==='policy') {
    requireUpdate(['manual','check','download','install','resume'].includes(value),'ACTION');
    if(value==='resume')requireUpdate(!s.autoCheck&&s.autoDownload,'CHANGED');
    s.autoCheck=value!=='manual';
    s.autoDownload=value==='download'||value==='install'||value==='resume';
    s.autoInstall=value==='install';
  } else if(action==='autoUpdate'||switches.includes(action)) {
    requireUpdate(typeof value==='boolean','ACTION');
    // One atomic preference change, still readable by older adapters.
    if(action==='autoUpdate') {
      if(value)s.autoCheck=true;
      s.autoDownload=s.autoInstall=value;
    } else {
      // Re-enabling a prerequisite must not silently opt back into installs.
      if(action!=='autoInstall'&&(!value||!s[action]))s.autoInstall=false;
      s[action]=value;
    }
  } else if(action==='channel') {
    requireUpdate(channelOK(value),'ACTION');
    if(s.channel!==value){s.channel=value;reset(s);}
  } else if(action==='ignore'||action==='later') {
    requireUpdate(s.latest&&(!value||value===s.latest),'CHANGED');
    if (action==='ignore') s.ignored=s.latest;
    else {s.later=s.latest;s.until=now+2*period;}
  } else throw new UpdateError('ACTION');
}

// source is an explicit dependency-injection point for isolated tests only.
// Callers must whitelist action/value and must not spread untrusted objects here.
export async function updateAction({home,installed,running,action='status',value,expected:policyBasis,onProgress,source=RELEASE,skipDownloaded='',avoidDownload=false,held='',refreshOnOpen=false,autoOnCheck=false},channelChange) {
  let state=defaults(source.product),enabled=false,lease;
  const now=source.clock?.()??Date.now();
  const view=(status,details={})=>{
    const {channel,autoCheck,autoDownload,autoInstall,checked,ignored,until,later}=state;
    const latest=enabled?state.latest:'',notes=enabled?state.notes:'';
    const available=!!(latest&&parseVersion(installed)&&compareVersions(latest,installed)>0);
    const eligible=available&&!state.failed&&!state.manualOnly&&latest!==held&&latest!==ignored;
    const remindAt=eligible&&latest===later&&until>now?until:0;
    const notify=eligible&&!remindAt;
    const checkedAt=enabled&&checked?new Date(checked).toISOString():'';
    const failedAt=enabled&&state.failed?new Date(state.failed).toISOString():'';
    const retryAt=failedAt&&state.failed<8640000000000000-backoff?new Date(state.failed+backoff).toISOString():'';
    const display=!enabled?'unconfigured':failedAt?'stale':!checked?'idle':!latest?'no-release':available?'available':'current';
    return {kind:state.kind,adapterLatest:state.adapterLatest,publishedAt:state.publishedAt,manualOnly:state.manualOnly,status:status||display,current:running||'',installed:installed||'',latest,notes,
      channel,autoCheck,autoDownload,autoInstall,autoUpdate:autoCheck&&autoDownload&&autoInstall,
      checkedAt,failedAt,retryAt,remindAt,ignored,available,notify,...details};
  };
  try {
    requireUpdate(typeof home==='string'&&isAbsolute(home),'PATH');
    requireUpdate(parseVersion(installed)&&(!running||parseVersion(running)),'VERSION');
    home=resolve(home);
    await plainDir(home);
    if(action!=='status') {
      requireUpdate(!await switchReserved(home),'BUSY');
      lease=await claimUpdateLease(home,channelChange?.lifecycle);
      requireUpdate(!await switchReserved(home),'BUSY');
    }
    const file=join(home,'updates.json');
    state=await load(file,source.product);
    enabled=!!(source.repo&&source.publicKey);
    if(enabled) {
      requireUpdate(/^[\w-]{1,100}\/[\w-][\w.-]{0,99}$/.test(source.repo),'REPOSITORY');
      const key=publicKeyOf(source.publicKey).export({format:'pem',type:'spki'});
      const id=digest(source.repo+'\n'+key);
      if (state.source!==id) {reset(state);state.source=id;}
    }
    if(action==='status') return view();
    if(!['auto','check','download'].includes(action)) {
      // A new opt-in should act on the update already shown. Invalidate this
      // check once, retaining the target, ignore/snooze and failure backoff.
      const prior=view(),next={...state};
      if(action==='policy'&&policyBasis!==undefined)
        requireUpdate(['installed','channel',...switches].every(k=>policyBasis?.[k]===prior[k]),'CHANGED');
      adjust(next,action,value,now);
      if(action==='policy'&&switches.every(k=>prior[k]===next[k]))return prior;
      if(prior.notify&&!avoidDownload&&next.autoCheck&&next.autoDownload) {
        const startDownload=(!prior.autoCheck||!prior.autoDownload)&&prior.latest!==skipDownloaded;
        if(startDownload||next.autoInstall&&!prior.autoUpdate)next.checked=0;
      }
      if(action==='channel'&&channelChange)await channelChange.prepare(prior.channel,next.channel,lease);
      await save(file,next,lease,channelChange?.lifecycle);
      state=next;
      return view();
    }
    if(!enabled) return view();
    const fresh=(at,ttl)=>at>0&&at<=now&&now-at<ttl;
    // Explicit page opens bypass only the successful background check cache.
    if(action==='auto'&&(!state.autoCheck||fresh(state.failed,backoff)||
        (!refreshOnOpen&&!state.failed&&fresh(state.checked,period)))) return view();
    const expected=value||state.latest;
    let release,desc={};
    try {
      release=await latestRelease(source,state.channel);
      if(source.product&&release)desc=await describeProduct(release,source);
    }
    catch(e) {
      if(e.message!=='UPDATE_CANCELLED'){state.failed=now;await save(file,state,lease);}
      throw e;
    }
    Object.assign(state,{kind:desc.kind||'',adapterLatest:desc.adapterLatest||'',manualOnly:!!desc.manualOnly,
      publishedAt:release?.publishedAt||'',checked:now,failed:0,latest:release?.version||'',notes:release?.notes||''});
    await save(file,state,lease);
    if(action==='download'&&expected&&state.latest!==expected) throw new UpdateError('CHANGED');
    const info=view();
    const automatic=info.notify&&avoidDownload!==true&&avoidDownload!==info.latest&&
      info.autoCheck&&info.autoDownload&&(action==='auto'||action==='check'&&(autoOnCheck||info.autoUpdate));
    if(automatic&&skipDownloaded===info.latest)return {...info,reuse:true};
    if(info.available&&(action==='download'||automatic)) {
      const result=source.product?await downloadProduct(home,release,source,desc,onProgress):
        {stage:await downloadRelease(home,release,source,onProgress)};
      return view('downloaded',result);
    }
    return info;
  } catch(e) {
    return view('error',{error:safeCode(e),notify:false});
  } finally {
    if(lease)await releaseLease(lease).catch(()=>{});
  }
}
