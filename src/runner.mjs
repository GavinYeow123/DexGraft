import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { basename, dirname, join } from 'node:path';
import { existsSync } from 'node:fs';
import {randomUUID} from 'node:crypto';
import { mkdir, open, writeFile, readFile, unlink, rename, lstat } from 'node:fs/promises';
import {summarize} from './local-stats.mjs';
import {scanOverview,currentOverview,parkProjectIndex,renewProjectIndex,descendants,knownAgentParents,requestRows} from './overview.mjs';
import {readPrivacy,initializePrivacy,checkedPrivacy,effectiveSettings,privacyRequest,savePrivacy,privacyPulse,samePrivacy} from './privacy.mjs';
import {OverviewCache} from './overview-cache.mjs';
import {PriceFeed} from './price-feed.mjs';
import {resolverEnv} from './network-env.mjs';
import {priceOverview,priceSnapshot,quote} from './cost.mjs';
import { Tail, uuid, sessionRoot } from './telemetry.mjs';
import { connect, listPages, selectPage, initialPage, IsolatedWidget, delay, readAssets } from './bridge.mjs';
import { checkedSettings, readSettings, saveSettings, VERSION, PRODUCT_VERSION, NATIVE_BASE } from './settings.mjs';
import { SidebarReader } from './sidebar.mjs';
import { ReviewReader, QuotaReader, HistoryCheck, AgentIndexCheck, ChatLimitSettings } from './quota-reader.mjs';
import {clearQuotaHistoryCache,WeeklyFallback,owner} from './quota-history.mjs';
import { ChildReader, liveIdleMs } from './children.mjs';

const root=dirname(dirname(fileURLToPath(import.meta.url)));
export function runtimeFor(directory) {
  const parent=dirname(directory), home=dirname(parent);
  const managed=basename(parent)==='versions' &&
    /^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})(?:-(?:alpha|beta|rc)(?:\.(?:0|[1-9]\d{0,8}))?)?$/.test(basename(directory)) &&
    existsSync(join(home,'powertools.json'));
  return join(managed?home:directory,'.runtime');
}
const runtime=runtimeFor(root);
const safe=join(runtime,'SAFE'), reload=join(runtime,'RELOAD');
const state=join(runtime,'status.json'), lock=join(runtime,'active.lock');
const run=promisify(execFile);
const reason=e=>/^[A-Z0-9_]{2,64}$/.test(e?.message)?e.message:'LOCAL_ERROR';
const out=x=>console.log(JSON.stringify(x,null,2));
// Only human guidance is localized. Status JSON, error codes and flags stay stable.
let cliLanguage='zh-CN';
const say=(zh,en)=>cliLanguage==='en'?en:zh;
const note=()=>say('调试接口在客户端手动完全退出前可能继续开放。请用原入口重新打开客户端。',
  'The debugging port may stay open until you quit the app and its tray process. Reopen from the original shortcut.');
const shell=join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');

async function windows(mode,args=[]) {
  if (process.platform!=='win32') throw Error('WINDOWS_ONLY');
  let raw;
  try {
    raw=(await run(shell,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',
      join(root,'src','windows.ps1'),'-Mode',mode,...args.map(String)],
      {windowsHide:true,encoding:'utf8',timeout:mode==='activate'?45000:20000,maxBuffer:256*1024})).stdout;
  } catch (e) { raw=e.stdout; }
  let result;
  try {result=JSON.parse(raw);} catch {throw Error('WINDOWS_'+mode.toUpperCase());}
  if (result.error) throw Error(result.error);
  return result;
}
async function initRuntime() {
  await mkdir(runtime,{recursive:true});
  const s=await lstat(runtime);
  if (!s.isDirectory() || s.isSymbolicLink()) throw Error('RUNTIME_DIR');
}
async function consume(path) {
  try { await unlink(path); return true; } catch (e) { if (e.code!=='ENOENT') throw e; return false; }
}
// Windows readers can briefly hold status.json without delete sharing. Retry
// only that rename, with a new private temp and the original reader lease.
// A busy diagnostic heartbeat stays dirty. Startup and final writes still fail.
async function save(fields,reader,heartbeat=false) {
  const waits=[15,30,60,120,240];
  let guard;
  for(let i=0;;i++) {
    const tmp=state+'.'+randomUUID()+'.tmp';
    try {
      guard?.();
      await publishStatus(fields,tmp,guard);
      return true;
    } catch(e) {
      if(process.platform!=='win32' || e.syscall!=='rename' || e.path!==tmp || e.dest!==state ||
         !['EPERM','EACCES','EBUSY'].includes(e.code)) throw e;
      if(i===waits.length) {
        if(heartbeat)return false;
        throw e;
      }
      if(reader && !guard) {
        const {checkLease}=await import('./version-store.mjs');
        guard=()=>checkLease(lock,reader);
      }
      await delay(waits[i]);
    }
  }
}
async function publishStatus(fields,tmp,guard) {
  const file=await open(tmp,'wx',0o600);
  try {
    try {
      await file.writeFile(JSON.stringify({...fields,at:new Date().toISOString()},null,2));
      await file.sync();
    } finally {await file.close();}
    guard?.();
    await rename(tmp,state);
  } catch (error) {
    await unlink(tmp).catch(()=>{});
    throw error;
  }
}
async function status() {
  try { return JSON.parse(await readFile(state,'utf8')); } catch { return {}; }
}
// Keep only bounded, allow-listed diagnostics across cold starts. Never copy
// command text, endpoint, frame/session IDs or raw error messages into history.
export function timeoutHistory(rows) {
  if (!Array.isArray(rows)) return [];
  const history=[];
  for (const row of rows.slice(-24)) {
    if (!row || typeof row!=='object') continue;
    const {at,adapter,command,attempts,outcome}=row;
    if (typeof at!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(at) ||
        typeof adapter!=='string' || !/^\d{1,9}\.\d{1,9}\.\d{1,9}(?:-(?:alpha|beta|rc)(?:\.\d{1,9})?)?$/.test(adapter) ||
        !['pulse','evaluate','unknown'].includes(command) ||
        !Number.isInteger(attempts) || attempts<0 || attempts>4 ||
        !['recovered','failed','stopped'].includes(outcome)) continue;
    history.push({at,adapter,command,attempts,outcome});
  }
  return history;
}
async function priorTimeouts() {
  try {
    const file=await lstat(state);
    if (!file.isFile() || file.isSymbolicLink() || file.size>65536) return [];
    const previous=await status();
    if (previous?.timeouts===undefined && previous?.error==='COMMAND_TIMEOUT' && previous.failedAt==='mounted')
      return timeoutHistory([{at:previous.at,adapter:previous.adapter,command:'unknown',attempts:0,outcome:'failed'}]);
    return timeoutHistory(previous?.timeouts);
  } catch {return [];}
}
let stopping=false;
let hostStopped=()=>false;
const stopRequested=()=>stopping||hostStopped()||existsSync(safe);

async function inspect() {
  const info=await windows('inspect');
  out(info);
  for (const name of ['com','ui']) {
    try {out(await windows(name));} catch (e) {out({check:name,unavailable:reason(e)});}
  }
  console.log(say('已完成只读检测。不会启动或结束桌面端。','Read-only checks complete. The desktop app was left as it was.'));
}

async function telemetry(id) {
  if (!id) {
    console.log(say('未指定会话。可运行 node src/runner.mjs data <线程 UUID>。不会猜测最近会话。',
      'Specify a chat with node src/runner.mjs data <thread UUID>. The most recent chat is never selected automatically.'));
    return;
  }
  if (!uuid.test(id)) throw Error('INVALID_THREAD');
  // A UUID supplied at the command line is not bound to the visible chat.
  async function authorized() {
    const policy=await readPrivacy(runtime);
    if (!policy.reviewed || !policy.history || !(await readSettings(runtime)).settings.enabled ||
        stopRequested()) throw Error('PRIVACY_REQUIRED');
  }
  await authorized();
  const tail=await Tail.open(id);
  let view;
  // Revalidate after lookup, between bounded chunks and before publishing.
  do {
    await authorized();
    view=await tail.refresh(undefined,null,null,authorized);
    if (tail.expectHeader && !tail.readBytes) throw Error('NO_METADATA');
  } while(!tail.caughtUp);
  await authorized();
  if (!view) throw Error('NO_METADATA');
  const t=tail.ledger;
  out({observedAt:new Date().toISOString(),threadMatched:t.bound,cli:t.cli,
    hasProject:!!t.project,subagent:t.child,usage:view,audit:t.audit});
}

async function checkOwner(start) {
  const ok=await windows('check',['-OwnerId',start.owner,'-Port',start.port,
    ...(start.startedAt?['-StartedAt',start.startedAt]:[])]);
  if (ok.verified!==true) throw Error('UNVERIFIED');
  if (start.created && start.created!==ok.created) throw Error('OWNER_MISMATCH');
  if (Number.isSafeInteger(ok.created)) start.created=ok.created;
}
async function attach(start,report) {
  if (!Number.isInteger(start.owner) || !Number.isInteger(start.port)) throw Error('BAD_ACTIVATION');
  const until=Date.now()+45000;
  let last='WAITING';
  while (Date.now()<until && !stopRequested()) {
    try {
      await checkOwner(start);
      report.ownerVerified=true;
      const url=await initialPage(await listPages(start.port),start.port,connect,async()=>{
        await checkOwner(start);
        if (stopRequested()) throw Error('STOPPED');
      });
      await checkOwner(start);
      if (stopRequested()) throw Error('STOPPED');
      return await connect(url);
    } catch (e) {
      last=reason(e);
      if (start.startedAt && last==='OWNER_MISMATCH') throw e;
      if (!['OWNER_MISMATCH','NO_LISTENER','HTTP','NO_APP_PAGE','AMBIGUOUS_PAGE','CONNECT'].includes(last)) throw e;
      await delay(850);
    }
  }
  throw Error(stopRequested()?'STOPPED':last);
}
// No new launch or target selection on navigation. The same listener,
// owner and exact page must still be present. Never retain its identity
// in status output, and never adopt a new permission from a page reload.
export async function verifyReload(session,connection,probe=checkOwner,pages=listPages) {
  if(!connection.open || !connection.endpoint)throw Error('DISCONNECTED');
  await probe(session);
  selectPage(await pages(session.port),session.port,connection.endpoint);
  await probe(session);
  if(!connection.open)throw Error('DISCONNECTED');
}
export function reloadedPrivacy(prior,current) {
  if(current.reviewed && !samePrivacy(prior,current))return checkedPrivacy({blocked:true});
  return checkedPrivacy(current);
}
async function enableSafety() {
  await writeFile(safe,'',{flag:'a'});
  await consume(reload);
}

// One updater per adapter. Network activity never holds the renderer heartbeat.
// Page requests are one-shot intents, with no endpoints, paths or package names.
export class ReleaseController {
  constructor(call=async args=>(await import('./lifecycle.mjs')).desktopAction(args),now=Date.now()) {
    this.call=call;
    this.next=now+15_000;
    this.state={policySupported:true,current:PRODUCT_VERSION,installed:PRODUCT_VERSION,adapterCurrent:VERSION,adapterInstalled:VERSION,status:'idle'};
    this.revision=0;
    this.sent=-1;
    this.generation=0;
    this.ticket=0;
    this.ack=0;
  }
  // Resume the same renderer with monotonic revisions and one-shot tickets.
  take() {
    this.attempt=this.candidate;
    this.candidate=null;
    return this.attempt;
  }
  resume(issue) {
    if (!this.attempt) return;
    this.retry=this.attempt;
    this.attempt=null;
    this.issue=issue||'APPLY';
    this.run('status');
  }
  matches(data) {
    const saved=this.retry;
    return saved && !data.error && data.cancellable && saved.product===data.pending &&
      data.downloaded===data.pending && (saved.native ?
        data.nativePending && data.kind==='full' && data.latest===saved.product && data.adapterLatest===saved.version :
        data.kind==='adapter' && data.adapterInstalled===saved.version);
  }
  run(action,value,ticket,expected) {
    const retrying=action==='retryLive';
    if (retrying) action='status';
    const refreshOnOpen=action==='refresh';
    if (refreshOnOpen) action='auto';
    const generation=this.generation,id=++this.revision;
    const stop=this.stop=new AbortController(),downloading=['download','check','auto'].includes(action);
    const progress=({received,total})=>{
      if (stop!==this.stop || stop.signal.aborted || !Number.isSafeInteger(received) ||
          !Number.isSafeInteger(total) || total<=0 || received<0 || received>total) return;
      this.state={...this.state,received,total,transfer:downloading && received<total?id:0};
      this.revision++;
    };
    this.state={...this.state,busy:action,received:0,total:0,transfer:action==='download'?id:0};
    this.job=Promise.resolve().then(()=>this.call({runtime,action,value,expected,onProgress:progress,
      signal:downloading?stop.signal:undefined,autoOnCheck:true,refreshOnOpen})).then(data=>{
      // Only an install committed by this controller can arm a live handoff.
      // A status read, saved pending version or renderer message cannot arm it.
      if ((data.hotCandidate || data.nativeCandidate) && ['install','auto','check'].includes(action) && !data.error)
        this.candidate={product:data.pending,version:data.nativeCandidate?data.adapterLatest:data.adapterInstalled,
          ...(data.nativeCandidate?{native:true}:{}),automatic:action!=='install'};
      if (this.candidate && (this.candidate.product!==data.pending ||
          this.candidate.version!==(this.candidate.native?data.adapterLatest:data.adapterInstalled) ||
          this.candidate.native && !data.nativePending || data.error ||
          this.candidate.automatic && data.autoUpdate===false)) this.candidate=null;
      if (!this.matches(data) && !data.error) this.retry=null;
      if (retrying && this.matches(data) && expected===data.pending && generation===this.generation) {
        this.candidate={...this.retry,automatic:false};
        this.retry=null;
      }
      this.state={...data,liveIssue:this.matches(data)?this.issue:'',policySupported:true,current:PRODUCT_VERSION,adapterCurrent:VERSION,livePending:!!this.candidate};
      if (data.error==='UPDATE_CANCELLED') this.state={...this.state,error:'',status:'cancelled'};
      this.remindAt=data.remindAt;
      const retryAt=Date.parse(data.retryAt);
      if (Number.isFinite(retryAt) && retryAt>this.clock)this.next=Math.min(this.next,retryAt);
      if (!data.error && (action==='policy'?data.autoCheck && !data.pending:
          value===true && ['autoUpdate','autoCheck','autoDownload'].includes(action)))
        this.next=0;
    }).catch(e=>{
      this.state={...this.state,status:'error',error:reason(e)};
    }).finally(()=>{
      if (ticket && generation===this.generation) this.ack=Math.max(this.ack,ticket);
      this.state.busy='';
      this.stop=null;
      this.state.received=this.state.total=this.state.transfer=0;
      this.revision++;
      this.job=null;
    });
  }
  ready(p) {
    return this.candidate && !this.job && this.sent===this.revision && p.generation===this.generation &&
      p.mounted && p.panelOpen===false && !p.privacy && !p.release && !p.dirty && !p.action;
  }
  async step(widget,p,now=Date.now()) {
    this.clock=now;
    if (!widget.releaseReport || !p.mounted || !Number.isSafeInteger(p.generation) || p.generation<1) return;
    if (this.generation!==p.generation) {
      this.generation=p.generation;
      this.sent=-1;
      this.ticket=this.ack=0;
      if (!this.job) this.run('status');
    }
    // During an auto-check the page keeps a newer explicit request until acknowledged.
    const request=p.release;
    const fresh=request && Number.isSafeInteger(request.ticket) && request.ticket>this.ticket;
    if (fresh && request.action==='cancelDownload') {
      // A newer progress sample may arrive between click and pulse. Bind to
      // the stable transfer, never abort a replacement or a queued install.
      const id=this.state.transfer;
      if (this.stop && id && request.value===id && Number.isSafeInteger(request.basis) &&
          request.basis>=id && request.basis<=this.sent && p.panelOpen && !p.overviewHidden) {
        this.state.transfer=0;
        this.stop.abort();
      }
      this.ack=this.ticket=request.ticket;
      this.revision++;
    } else if (!this.job && fresh) {
      const {action,value,ticket}=request;
      const policy=action==='policy';
      const valid=['status','refresh','check','download','install','ignore','later','rollback','cancelInstall','retryLive'].includes(action)
        ? value===undefined || value===null
        : policy?['manual','check','download','install','resume'].includes(value)
        : action==='channel'?['stable','beta'].includes(value)
        : ['autoCheck','autoDownload','autoInstall','autoUpdate'].includes(action) && typeof value==='boolean';
      this.ticket=ticket;
      // Use only versions returned by the local lifecycle service. Never allow
      // a renderer string to choose a target, even after a maintenance race.
      const latest=['download','ignore','later'].includes(action);
      const cancelling=action==='cancelInstall',retrying=action==='retryLive';
      // A concurrent check may have changed the revision. Never apply a
      // previously armed handoff on panel close while cancellation is uncertain.
      if(cancelling&&valid){this.retry=null;this.candidate=null;this.state.livePending=false;}
      const intent=cancelling||retrying||['install','rollback'].includes(action);
      const expected=policy?this.state:intent?this.state[cancelling||retrying?'pending':action==='install'?'downloaded':'previous']:undefined;
      const currentView=request.basis===this.sent && this.sent===this.revision;
      if (valid && action==='refresh') {
        const refresh=p.panelOpen && !p.overviewHidden && !widget.config?.blocked &&
          this.state.autoCheck===true && !this.state.pending && this.state.status!=='unconfigured';
        this.run(refresh?'refresh':'status',undefined,ticket);
      } else if (valid && (!(latest || intent || policy) || currentView) &&
          (!latest || (this.state.available && this.state.latest && !this.state.manualOnly && !this.state.pending)) &&
          (!intent || expected && (retrying?p.panelOpen && !widget.config?.blocked && this.matches(this.state):cancelling?this.state.cancellable===true:!this.state.pending)))
        this.run(action,latest?this.state.latest:value,ticket,expected);
      else {
        this.ack=ticket;
        this.state={...this.state,status:'error',error:valid?'STATE_CHANGED':'BAD_ACTION'};
        this.revision++;
      }
    }
    // Report the policy receipt before a follow-up auto check sets busy again.
    const policyReceipt=request?.action==='policy' && request.ticket===this.ack && this.sent!==this.revision;
    // An explicit download policy works even when usage statistics are paused.
    if (!this.job && !policyReceipt && now>=this.next && !widget.config?.blocked &&
        (p.settings?.enabled || this.state.autoDownload) && this.state.autoCheck!==false) {
      this.next=now+6*60*60*1000;
      this.run('auto');
    }
    // Expiring a snooze only needs a local read, including with auto-checks off.
    if (!this.job && !policyReceipt && this.remindAt && now>=this.remindAt) {
      this.remindAt=0;
      this.run('status');
    }
    if (this.sent===this.revision) return;
    const rev=this.revision;
    if (await widget.releaseReport(this.state,this.generation,this.ack,rev)) this.sent=rev;
    return true; // A renderer round trip took place, even if not acknowledged.
  }
}

// The isolated page can ask for this single destination by gesture number.
// Neither the command nor its environment is assembled from page content.
export class AnalyticsLink {
  constructor({signal,permit,exec=run}) {
    Object.assign(this,{signal,permit,exec,generation:0,last:0});
  }
  async step(widget,p,settings) {
    const {generation,epoch}=p;
    const {ticket,analytics}=p.quotaRequest??{};
    if (![generation,epoch,ticket,analytics].every(n=>Number.isSafeInteger(n) && n>0) ||
        generation!==widget.generation || generation<this.generation ||
        generation===this.generation && analytics<=this.last) return;
    // Consume before any await, including rejected and ambiguous attempts.
    this.generation=generation;
    this.last=analytics;
    const current=()=>widget.generation===generation && widget.cdp?.open===true &&
      !this.signal.aborted && !widget.config?.blocked && settings.enabled===true && settings.quota===true;
    if (!current() || p.active!==true || p.mounted!==true || p.kind!=='composer' ||
        p.overviewHidden!==false || p.action || p.privacy || !widget.claimAnalytics) return;
    // Recheck the live view instead of opening a stale request after I/O.
    if (await widget.claimAnalytics(generation,epoch,ticket,analytics)===true &&
        await this.permit()===true && current()) {
      const open="[void][System.Diagnostics.Process]::Start('https://chatgpt.com/settings/usage?tab=analytics')";
      try {
        void this.exec(shell,['-NoProfile','-NonInteractive','-NoLogo','-Command',open],
          {windowsHide:true,env:resolverEnv(process.env),timeout:5000,maxBuffer:4096,signal:this.signal})
          .catch(()=>{}); // A new click, never an automatic retry, can try again.
      } catch { /* A local dispatch failure must not stop the adapter. */ }
    }
    return true; // A renderer round trip took place. Read a fresh pulse.
  }
}

export async function watch(widget,report,sessionDirectory,reader) {
  const sidebar=new SidebarReader({root:sessionDirectory});
  try {
    const stop=new AbortController();
    try {return await watchPage(widget,report,sidebar,sessionDirectory,stop.signal,reader);} finally {stop.abort();}
  } finally {
    sidebar.clear();
  }
}

// The renderer is never a source of free-form status text or identities.
function sessionStatus(p) {
  const pick=(value,allowed,fallback)=>allowed.includes(value)?value:fallback;
  return {
    activeComposerFound:p.activeComposerFound===true,provisionalSidebar:p.provisionalSidebar===true,
    scopedPinCount:Number.isSafeInteger(p.scopedPinCount) && p.scopedPinCount>=0?Math.min(99,p.scopedPinCount):0,
    sessionSource:pick(p.sessionSource,['composer','sidebar','url'],'none'),
    sessionState:pick(p.sessionState,['identified','waiting','conflict','unsupported'],'inactive'),
    sessionReason:pick(p.sessionReason,['local','waiting','conflict','unsupported','provisional'],'inactive'),
    rolloutMatched:false,statsLoaded:false
  };
}
// Keep the device scan transient. A turn reference can match only the bound
// thread. Device rows carry neither a turn key nor a live event association.
export function recentRequests(req,source,book,includeAgents) {
  const device=req.scope==='device',now=Date.now();
  if (!source) return null;
  const events=!device && Array.isArray(req.turns)?req.turns.slice(0,12):[];
  const all=device?source.responses:requestRows(source);
  const selected=all.filter(r=>(includeAgents || !r.agent) && Date.parse(r.at)<=now);
  // Millisecond UTC stamps are normalized by the ledger. Retain event order
  // for ties, and price only the bounded window from the existing local book.
  if (device) selected.sort((a,b)=>a.at<b.at?-1:a.at>b.at?1:0);
  const rows=selected.slice(-200).reverse().map(r=>{
    const i=events.indexOf(r.turn);
    // Multiple destinations for a turn cannot be disambiguated by response.
    const routeIndex=i>=0 && events.lastIndexOf(r.turn)===i?i:null;
    const {input,cached,output,reasoning,total}=r.usage;
    const {usd,inputUSD,readUSD,writeUSD,outputUSD,missingUsage,missingRate}=quote([r],book);
    const cost=missingUsage?{missingUsage:true}:missingRate?{missingRate:true}:{inputUSD,readUSD,writeUSD,outputUSD};
    return {at:r.at,model:r.model,configured:r.configured,effort:r.effort,usageEffort:r.usageEffort,server:r.server,
      fingerprint:r.fingerprint,agent:!!r.agent,routeIndex,input,cached,output,reasoning,total,usd,cost};
  });
  const facts=source.facts;
  const limited=device?source.limited:!!(facts?.bad || facts?.conflicts || facts?.unplaced ||
    facts?.timeline?.requests.length!==all.length);
  return {at:new Date(now).toISOString(),rows,limited,skipped:source.skipped??0,
    ...(device && includeAgents && source.legacyCount?{legacyCount:source.legacyCount}:{}),
    total:selected.length,pricing:{fx:book.fx}};
}

// Each widget belongs to one adapter. A same-frame document reload restarts
// watchPage but must not erase its remaining retries or backoff.
function bootMonitor(widget,report) {
  if (dirname(runtime)===root) return;
  const boot=widget.bootConfirmation??={started:performance.now(),after:0,
    trace:{state:'waiting',attempts:[],retries:0}};
  report.boot=boot.trace;
  return boot;
}

function bootIssue(error) {
  const issue=['MANAGER_BUSY','LOCK_CHANGED','INVALID_LOCK','INVALID_STATE','MISSING_STATE',
    'UNKNOWN_INSTALL','STATE_CHANGED','UNSAFE_FILE','UNSAFE_DIRECTORY','INVALID_PID'].includes(error?.message)
    ?error.message:['EACCES','EBUSY','EEXIST','ENOENT','ENOSPC','EIO','EPERM','EROFS','EMFILE','ENFILE',
      'ENOTEMPTY','ENOTDIR','ERR_MODULE_NOT_FOUND'].includes(error?.code)?error.code:'LOCAL_ERROR';
  const detail={issue};
  if (Number.isSafeInteger(error?.replaceRetries) && error.replaceRetries>0 && error.replaceRetries<=5)
    detail.replaceRetries=error.replaceRetries;
  // Only fixed operation names. Even an uppercase exception message can
  // contain a user value, and filesystem errors include full paths.
  if (['open','read','write','fsync','lstat','stat','mkdir','rename','rmdir','unlink','scandir'].includes(error?.syscall))
    detail.operation=error.syscall;
  return detail;
}

async function confirmMounted(widget,report,boot,reader) {
  const now=performance.now(),{trace}=boot;
  const attempt={atMs:Math.round(now-boot.started)};
  trace.retries=trace.attempts.length;
  trace.attempts.push(attempt);
  trace.state='confirming';
  delete trace.retryMs;
  delete report.confirmError;
  // Surface the in-flight phase even if a live handoff stalls inside the
  // lifecycle lock. Status persistence has no say in the update decision.
  if (widget.liveTrial) await save(report,reader).catch(()=>{});
  try {
    const result=await (await import('./lifecycle.mjs')).confirmBoot(runtime,VERSION,reader);
    if (result?.status!=='BOOT_OK' && (widget.liveTrial || result?.status!=='ACTIVE')) throw Error('STATE_CHANGED');
    if (result.replaceRetries) {
      attempt.replaceRetries=result.replaceRetries;
      attempt.replaceIssue=result.replaceIssue;
    }
    trace.state='confirmed';
  } catch (error) {
    Object.assign(attempt,bootIssue(error));
    report.confirmError=attempt.issue;
    trace.state='failed';
    if (trace.attempts.length<3) {
      trace.state='retry';
      trace.retryMs=15_000;
      boot.after=performance.now()+trace.retryMs;
    }
  }
  const done=performance.now();
  attempt.durationMs=Math.round(done-now);
  trace.elapsedMs=Math.round(done-boot.started);
  if (widget.liveTrial && trace.state==='confirmed') {
    widget.liveTrial=false;
    await widget.liveFeedback(true).catch(()=>{});
  }
}

async function watchPage(widget,report,sidebar,sessionDirectory,signal,reader) {
  const releases=widget.releaseController??=new ReleaseController();
  releases.resume(report.handoffIssue);
  const boot=bootMonitor(widget,report);
  const weekly=new WeeklyFallback();
  let job=null, lastOverview='', lastAnalysis, parkedIndex;
  let children;
  const clearChildren=()=>{children?.stop.abort();children=null;};
  let privacy=checkedPrivacy(widget.config?.privacy);
  const grants=privacyPulse(runtime);
  let revoked, retiredGeneration, access=0;
  let primary=new AbortController();
  let primarySignal=AbortSignal.any([signal,primary.signal]);
  function stopBackground() {
    parkedIndex=undefined;
    releaseAnalysis();
    job?.stop.abort();
    children?.stop.abort();
    network?.abort();
    weekly.clear(); quotas.clear(); reviews.clear(); historyCheck.clear(); agentCheck.clear(); limits.clear();
    sidebar.clear();
  }
  // A background task can be the first to see a revocation. Retire its
  // whole generation immediately, even if the old file later reappears.
  async function permits(policy,foreground=false) {
    if (!policy.reviewed || privacy!==policy || revoked || stopRequested()) return false;
    const stamp=access;
    const current=await (foreground?grants.read():readPrivacy(runtime));
    if (stamp!==access || privacy!==policy || revoked || stopRequested()) return false;
    if (samePrivacy(current,policy)) return true;
    revoked=current;
    clearQuotaHistoryCache();
    primary.abort();
    stopBackground();
    return false;
  }
  const makeCache=policy=>new OverviewCache(runtime,policy,()=>policy.history && permits(policy));
  let cache=makeCache(privacy);
  let loaded, privacyGeneration=-1, privacyTicket=0, privacyIntent, privacyResult;
  let overviewGeneration=-1, seenOverview=0, retiredOverview=0, retiredDetails;
  let seenRequests=0,retiredRequests=0,analysisView;
  function releaseAnalysis() {
    analysisView?.stop.abort();
    analysisView=undefined;
  }
  function retireRequests(p) {
    retiredOverview=seenOverview;
    retiredRequests=seenRequests;
    retiredDetails=p.epoch;
  }
  const clearReads=async(closeGrant=true)=>{
    access++;
    releaseAnalysis();
    parkedIndex=undefined;
    const old=job;
    old?.stop.abort();
    job=null;
    clearChildren();
    network?.abort(); network=null; refreshKey='';
    weekly.clear(); quotas.clear(); reviews.clear(); historyCheck.clear(); agentCheck.clear(); limits.clear();
    clearQuotaHistoryCache();
    sidebar.clear();
    tail=selected=binding=null;
    lastRows=lastDTO=lastOverview='';
    lastAnalysis=lastLedger=undefined;
    partnerRetry=false;
    lastIdlePartner='';
    loaded=undefined;
    await Promise.all([old?.pending,closeGrant && grants.close()]);
  };
  async function validateGrants() {
    if(!privacy.reviewed) return true;
    // A changed file cannot extend live grants. Mount a fresh, paused page
    // when the local choice is missing, corrupt or replaced out of band.
    if(await permits(privacy,true))return true;
    if(stopRequested())return false;
    const current=revoked;
    await Promise.all([clearReads(),cache.close()]);
    primary=new AbortController();
    primarySignal=AbortSignal.any([signal,primary.signal]);
    privacy=checkedPrivacy(current?.reviewed?{blocked:true}:current);
    revoked=null;
    widget.config.privacy=privacy;
    cache=makeCache(privacy);
    retiredGeneration=widget.generation;
    if(widget.mount && await widget.mount())report.reloads++;
    return false;
  }
  async function permission(p,next) {
    if (!p.privacy) return false;
    // A retried receipt can arrive with a later filter ticket, still tied
    // to the same pre-clear scan. Discard both, including on stale retries.
    if (retiredDetails!==undefined) retireRequests(p);
    // Invalid and stale intents must never fall through to the normal scan
    // path. They may be delivered alongside an old device or detail request.
    if (!p.mounted || !widget.privacyReport || p.generation===retiredGeneration ||
        !Number.isSafeInteger(p.generation) || p.generation<1 || p.generation!==widget.generation) {
      await delay(100);
      return true;
    }
    if (privacyGeneration!==p.generation) {privacyTicket=0;privacyGeneration=p.generation;}
    const {ticket}=p.privacy;
    if (!Number.isSafeInteger(ticket) || ticket<1 || ticket<privacyTicket) {
      await delay(100);
      return true;
    }
    const intent=JSON.stringify(next);
    if (ticket===privacyTicket) {
      // Only a retry of the exact normalized request can reuse its receipt.
      const result=intent===privacyIntent?privacyResult:'failed';
      if(!await widget.privacyReport(privacy,p.generation,ticket,result)) await delay(100);
      return true; // Discard even the overview request accompanying a retried clear.
    }
    privacyTicket=ticket;
    privacyIntent=intent;
    let outcome='failed';
    try {
      if(next===undefined) throw Error('PRIVACY_INVALID');
      if (next) {
        await clearReads();
        const drop=(!privacy.reviewed || privacy.retention!=='memory') && next.retention==='memory';
        privacy=await savePrivacy(runtime,next,privacy);
        retireRequests(p);
        widget.config.privacy=privacy;
        // Saving a restrictive policy takes precedence over a failed cleanup.
        const cleared=!drop || await cache.clear().catch(()=>false);
        await cache.close();
        cache=makeCache(privacy);
        const expired=await cache.expireIfNeeded();
        outcome=cleared && expired?'saved':'cleanup-failed';
      } else {
        // center.forget() drops the active request but keeps its increasing
        // serial. Only a newly opened overview may rebuild a cleared cache.
        retireRequests(p);
        // Invalidate the cache epoch immediately and drain the cancelled
        // scan in parallel. Keep this pulse's descriptor for the final
        // fresh byte check. Nothing here can modify the policy file.
        const [,cleared]=await Promise.all([clearReads(false),cache.clear()]);
        if(cleared) outcome='cleared';
      }
    } catch { /* With an intact file the original choices survive a rejected write. */ }
    if(!await validateGrants())return true;
    privacyResult=outcome;
    await widget.privacyReport(privacy,p.generation,ticket,outcome);
    return true;
  }
  function rescan(target,force=false,resume) {
    const signal=target.stop.signal;
    const session=!force && !target.requests && target.scope==='device' && target.session;
    const ready=target.requests?Promise.resolve():(loaded??=cache.load());
    target.pending=ready.then(()=>scanOverview({
      directory:sessionDirectory??sessionRoot(),signal,cache:target.requests?undefined:cache,
      force,requests:target.requests,sections:target.sections,analysis:target.requests && target.sections
    })).then(data=>{
      if (session && target===job && !signal.aborted && session===target.session)
        renewProjectIndex(target.data,data);
      if (resume && target===job && !signal.aborted && resume.session===target.session &&
          resume.epoch===cache.epoch && Date.now()<resume.until)
        renewProjectIndex(resume.handle,data);
      target.data=data;
      target.stale=false;
    },()=>{
      // Only this binding can reuse its previous scan. A new request, clear
      // or revocation retires the entire job along with this snapshot.
      target.stale=!!target.data;
    }).finally(()=>{
      target.next=Date.now()+15000;
      target.revision++;
      target.pending=null;
    });
  }
  sidebar.permit=()=>privacy.history && permits(privacy);
  const historyCheck=new HistoryCheck({signal,permit:()=>permits(privacy)});
  const agentCheck=new AgentIndexCheck({signal,permit:async(g,e,t,n)=>
    privacy.history && await permits(privacy) && widget.generation===g && widget.cdp.open &&
    await widget.agentIndexActive(g,e,t,n)===true});
  const analytics=new AnalyticsLink({signal,permit:()=>permits(privacy,true)});
  const limits=new ChatLimitSettings({signal,permit:()=>permits(privacy)});
  const quotas=new QuotaReader({directory:sessionDirectory??sessionRoot(),signal,permit:()=>permits(privacy)});
  const reviews=new ReviewReader({directory:sessionDirectory??sessionRoot(),runtime,signal,
    openCache:async()=>{
      if (!privacy.history || privacy.retention==='memory') return;
      const current=cache;
      await (loaded??=current.load());
      if (current===cache) return current;
    },
    permit:()=>privacy.history && permits(privacy)});
  const feed=new PriceFeed(runtime);
  await feed.load();
  let book=feed.current, priceRevision=0, refreshKey='', network;
  signal.addEventListener('abort',()=>job?.stop.abort(),{once:true});
  let tail=null, selected=null, lastDTO='', retryAt=0, lastReport='', lastPaired=null;
  let lastRows='', binding, lastError, misses=0, lastLedger, partnerRetry=false, lastIdlePartner='';
  const plateRetry=new Map();
  report.pairedSwitches=0;
  // A verified same-frame document reload reuses this session report.
  let noAnchorAt=Date.now(),hadAnchor=report.composerSeen===true || report.sidebarMounted===true || report.settingsSeen===true;
  try {
  // A dated header check can discover a revocation during startup.
  // Initialize every cancellable reader before the first permission check.
  if(privacy.history) await cache.expireIfNeeded();
  while (!stopRequested() && widget.cdp.open) {
    await grants.close(); // also covers early returns to the pulse loop
    const p=await widget.pulse();
    if (Number.isSafeInteger(widget.generation) && p.generation!==widget.generation) {
      await clearReads();
      await delay(100);
      continue;
    }
    const dirty=Number.isSafeInteger(p.dirty) && p.dirty>0 && Number.isSafeInteger(p.generation) &&
      p.generation>0 && p.generation===widget.generation;
    let settings;
    try { settings=effectiveSettings(checkedSettings(p.settings),privacy); }
    catch {
      // Reject the whole pulse. Never fall back to defaults that would
      // enable a reader, keep an old job alive or save corrupt preferences.
      await clearReads();
      report.settings='save-error';
      if (dirty && p.generation===widget.generation) await widget.settingsSaved(p.dirty,false);
      if (p.action==='safe') await enableSafety();
      if (p.action==='remove' || p.action==='safe') return;
      await delay(100);
      continue;
    }
    const current=p.generation+'/'+p.epoch;
    const allowChildren=privacy.history && settings.enabled && settings.includeAgents && settings.usage && p.active;
    if(!settings.enabled || !settings.speed || p.privacy || p.action || p.overviewHidden ||
        p.id!==selected || current!==binding || !p.timingTicket) historyCheck.clear();
    const indexScope=allowChildren && settings.localStats && !widget.config?.blocked &&
      p.composerMounted && p.overview?.scope==='thread' && p.overview.includeAgents===true &&
      p.generation===widget.generation && typeof widget.agentIndexActive==='function';
    if (!indexScope || p.privacy || p.action || p.overviewHidden || p.id!==selected ||
        current!==binding || !p.agentIndexTicket) agentCheck.clear();
    const summary=p.speedChildren===true;
    // A Hub speed view is separate from both the compact popover and
    // session usage. It cannot ask for a tree, raw windows or a device scan.
    const hubSpeed=p.hubSpeed===true;
    const speedGrant=!hubSpeed || (settings.speed && settings.enabled && p.active &&
      !widget.config?.blocked && p.panelOpen && p.composerMounted && p.kind==='composer' &&
      p.generation===widget.generation && uuid.test(p.id) && !p.overview && !p.statsQuery &&
      !p.requests && !p.agentWindows && !p.action && !p.privacy && !p.overviewHidden);
    const ticket=speedGrant && (!hubSpeed || summary) && allowChildren && p.mounted && !p.overviewHidden && !p.action && !p.privacy &&
      (summary?settings.speed:settings.context) && Number.isSafeInteger(p.contextTicket) && p.contextTicket>0?p.contextTicket:0;
    const liveTicket=allowChildren && settings.agentLive && !widget.config?.blocked && p.mounted &&
      p.composerMounted && p.kind==='composer' && !p.overviewHidden && !p.action && !p.privacy &&
      p.generation===widget.generation && Number.isSafeInteger(p.liveTicket) && p.liveTicket>0?p.liveTicket:0;
    if (children && ((!ticket && !liveTicket) || children.ticket!==ticket ||
        children.liveTicket!==liveTicket || children.summary!==summary ||
        binding!==current || p.id!==selected)) clearChildren();
    const sideEnabled=settings.enabled && privacy.history && settings.sidebar && settings.sidebarModel &&
      p.mounted && p.kind==='composer' &&
      !p.overviewHidden && !p.action && !p.privacy;
    const readSide=sideEnabled && p.active && Array.isArray(p.sideIds) && p.sideIds.length===1 &&
      typeof p.sideIds[0]==='string' && uuid.test(p.sideIds[0]);
    if (!sideEnabled || binding!==current) sidebar.clear();
    else if (!readSide) sidebar.idle();
    // Stop the old scan before waiting on permission I/O or a settings
    // receipt. A malformed or replayed ticket must not strand a live job.
    let nextChoice;
    if (p.privacy) {
      try {nextChoice=privacyRequest(p.privacy);} catch { /* send a failed receipt */ }
    }
    if (nextChoice!==undefined && p.mounted && widget.privacyReport && p.generation===widget.generation &&
        Number.isSafeInteger(p.generation) && p.generation>0 && p.generation!==retiredGeneration &&
        (p.generation!==privacyGeneration || p.privacy.ticket>privacyTicket) &&
        (p.generation!==overviewGeneration || retiredDetails===undefined || p.epoch>=retiredDetails)) {
      stopBackground();
    }
    // Revoke the old operation before acknowledging a saved setting or remounting.
    if(!settings.enabled || !p.active || !settings.localStats || !settings.priceUpdates ||
        p.action || p.privacy || p.overviewHidden) {
      network?.abort(); network=null; refreshKey='';
    }
    if (p.action!=='remove' && p.action!=='safe' && !await validateGrants()) continue;
    report.switches=Math.max(report.switches,p.transitions);
    report.settingsSeen=!!(report.settingsSeen || p.settingsSeen);
    report.composerSeen=!!(report.composerSeen || p.composerSeen);
    if (p.action==='safe') await enableSafety();
    if (dirty) {
      try {
        await saveSettings(runtime,p.settings);
        report.settings='saved';
      } catch {
        report.settings='save-error';
      }
      if(p.generation===widget.generation)await widget.settingsSaved(p.dirty,report.settings==='saved');
      lastDTO='';
      lastRows='';
    }
    if (p.action==='remove' || p.action==='safe' || stopRequested()) return;
    if (p.mounted) hadAnchor=true;
    // Keep the verified connection idle only after a successful mount.
    // A cold start or an unrecognized surface still has the normal deadline.
    const standby=hadAnchor && !p.mounted && p.standby===true && p.active===false && !p.kind && !p.id;
    if (p.mounted || standby) noAnchorAt=Date.now();
    else if (Date.now()-noAnchorAt>90000) throw Error('NO_KNOWN_ANCHOR');
    if (overviewGeneration!==p.generation) {
      overviewGeneration=p.generation;
      seenOverview=retiredOverview=0;
      seenRequests=retiredRequests=0;
      retiredDetails=undefined;
    }
    if (retiredDetails!==undefined && (!Number.isSafeInteger(p.epoch) || p.epoch<retiredDetails)) {
      await delay(100);
      continue;
    }
    if (Number.isSafeInteger(p.overview?.ticket)) seenOverview=Math.max(seenOverview,p.overview.ticket);
    if (Number.isSafeInteger(p.requests?.ticket)) seenRequests=Math.max(seenRequests,p.requests.ticket);
    // A same-pulse hot reload must never discard a pending clear or a
    // restrictive save. A language change may already have remounted.
    const handled=await permission(p,nextChoice);
    if (handled && p.generation!==widget.generation) continue;
    if (await consume(reload) || p.action==='reload') {
      await clearReads();
      if (!await validateGrants()) continue;
      if (await widget.mount()) report.reloads++;
      continue;
    }
    if (handled) continue;
    // Reuse the validated heartbeat. A feature request grants no data access.
    if (p.feature && privacy.reviewed && settings.enabled && !stopRequested()) {
      if (!await widget.deliverFeature(p,settings)) {
        // A closing view may also have invalidated its data ticket in flight.
        await delay(100);
        continue;
      }
      if (!await validateGrants() || stopRequested()) continue;
    }
    limits.step(widget,p);
    if (p.quotaRequest?.analytics && await analytics.step(widget,p,settings)) continue;
    const sentRelease=privacy.reviewed && await releases.step(widget,p);
    if ((dirty || sentRelease) && !await validateGrants()) continue;
    // Leave the old reader loop before starting the next one. Never interrupt
    // an open panel, a settings write, a privacy request or an unconfirmed boot.
    if (boot?.trace.state==='confirmed' && releases.ready(p) && !widget.config.blocked && await validateGrants()) {
      await clearReads();
      return releases.take();
    }
    const active=settings.enabled && p.active;
    const scan=Number.isSafeInteger(p.overview?.scan) && p.overview.scan>0?p.overview.scan:p.overview?.ticket;
    const req=active && !p.overviewHidden && settings.localStats &&
      (p.overview?.scope==='thread' || privacy.history && p.overview?.scope==='device') &&
      Number.isSafeInteger(p.overview?.ticket) && p.overview.ticket>retiredOverview && scan>retiredOverview?p.overview:null;
    const session=req?current+'/'+req.scope+'/'+scan:'';
    const token=req?session+'/'+req.ticket:'';
    // Only the visible overview can initiate a request. The page has no say
    // in either URL or the contents of an HTTP request. Never await the web
    // in the heartbeat loop. Reprice the same rows when a new tariff arrives.
    const needsFx=settings.currency==='CNY' ||
      (settings.budgetEnabled && settings.budgetAmount && settings.budgetCurrency==='CNY') ||
      (settings.subFee && settings.subFeeCurrency==='CNY');
    const feedCurrency=needsFx?'CNY':'USD';
    if (settings.priceUpdates && req) {
      const manual=Number.isSafeInteger(req.reprice) && req.reprice>0?req.reprice:0;
      const key=session+'/'+manual;
      const action=key+'/'+feedCurrency;
      if (refreshKey!==action) {
        network??=new AbortController();
        const force=manual>0 && !refreshKey.startsWith(key+'/');
        refreshKey=action;
        void feed.refresh({currency:feedCurrency,force,signal:AbortSignal.any([signal,network.signal])});
      }
    } else {
      network?.abort(); network=null; refreshKey='';
    }
    if (book!==feed.current) { book=feed.current; priceRevision++; }
    // Only public source labels and normalized failure codes belong in Status.
    report.pricing={price:book.source,fx:book.fxSource,priceIssue:book.priceIssue??null,fxIssue:book.fxIssue??null};
    const pendingPrice=feed.pending,priceRetry=feed.retryAt(feedCurrency);
    const valuation=feedCurrency+'/'+priceRevision+'/'+Number(pendingPrice)+'/'+(Number.isSafeInteger(req?.reprice)?req.reprice:0);
    const showPrimary=settings.context || settings.usage || settings.quota || settings.speed || settings.compaction || settings.modelCache || settings.localStats;
    // A mounted local companion needs no reader. Keep the pulse inactive so
    // it cannot authorize a tail, history lookup, quota scan or pricing request.
    const idleOnly=!showPrimary && p.active===false && p.mounted && p.id===null;
    const partner=settings.enabled && (active || idleOnly) && settings.keke && p.keke && p.composerMounted && p.kind==='composer' &&
      !widget.config?.blocked && !p.overviewHidden && !p.action && !p.privacy && typeof widget.companion==='function';
    const id=active && showPrimary && uuid.test(p.id)?p.id:null;
    const requestDetails=settings.localStats && settings.usage;
    const requests=active && requestDetails && !p.privacy && !p.overview && !p.statsQuery && p.mounted && p.panelOpen &&
      !p.overviewHidden && !p.action && !widget.config.blocked && widget.requestReport &&
      (!p.requests?.query || Number.isSafeInteger(p.requestView) && p.requestView>0) &&
      Number.isSafeInteger(p.requests?.ticket) && p.requests.ticket>retiredRequests &&
      p.requests.ticket===seenRequests && Number.isSafeInteger(p.epoch) && p.generation===widget.generation &&
      (p.requests.scope==='thread' && id && p.kind==='composer' || p.requests.scope==='device' && privacy.history)
      ?p.requests:null;
    const analyzing=!!requests?.query;
    const visibleView=active && requestDetails && p.mounted && p.panelOpen && !p.overviewHidden &&
      !p.action && !p.privacy && !p.overview && !p.statsQuery && !widget.config.blocked && p.generation===widget.generation;
    const viewKey=visibleView && current+'/'+id+'/'+p.requestView+'/'+settings.includeAgents;
    if (analysisView && (analysisView.key!==viewKey || analysisView.device && !privacy.history ||
        requests && (analysisView.device!==(requests.scope==='device') || !analyzing))) releaseAnalysis();
    const deviceRequest=requests?.scope==='device';
    const requestScan=deviceRequest && (!analysisView?.snapshot || requests.refresh && analysisView.ticket!==requests.ticket);
    const scanSections=req?.scope==='device' || !!(requestScan && analyzing);
    // The overview and its detail tab share one scan while visible. A filter
    // change only reprojects. Never initiate a history scan for a popover.
    const detail=id && !p.overviewHidden && settings.localStats && p.statsQuery && !p.overview &&
      (retiredDetails===undefined || p.epoch!==retiredDetails);
    const includeAgents=settings.includeAgents && req?.includeAgents!==false;
    const needTree=includeAgents && id && (detail || req?.scope==='thread');
    const needsScan=requestScan || req?.scope==='device' || needTree;
    // A tab switch can park the matching *completed* scan. No timer or
    // history read runs for a parked job. Close, expiry or revocation drops it.
    const pausing=!req && active && privacy.history && settings.localStats && !p.overviewHidden &&
      Number.isSafeInteger(p.pausedOverview) && p.pausedOverview>retiredOverview;
    const paused=pausing && job?.data && !job.pending && Date.now()<job.next+45000 &&
      job.session===current+'/'+job.scope+'/'+p.pausedOverview;
    // A device request reads its own uncached history. Only its originating
    // overview can reclaim the anonymous ordinals, within the original preview
    // lifetime. Repeated request tickets and idle pulses cannot extend it.
    const returnSession=active && privacy.history && requestDetails && p.mounted && p.panelOpen &&
      !p.action && !p.privacy && !p.overviewHidden && !widget.config?.blocked && !p.statsQuery &&
      current===binding && id===selected && p.generation===widget.generation && (!p.requests || deviceRequest) &&
      (pausing?current+'/device/'+p.pausedOverview:req?.scope==='device' && !req.force && session);
    if (parkedIndex && (returnSession!==parkedIndex.session || cache.epoch!==parkedIndex.epoch ||
        Date.now()>=parkedIndex.until)) parkedIndex=undefined;
    if (requestScan && returnSession && job?.session===returnSession && job.data && !job.stale &&
        !job.stop.signal.aborted && Date.now()<job.next+45000) {
      const handle=parkProjectIndex(job.data);
      if (handle) parkedIndex={session:returnSession,epoch:cache.epoch,until:job.next+45000,handle};
    }
    if (job && (job.requests!==requestScan || requestScan && job.ticket!==requests.ticket ||
        needsScan && job.sections!==scanSections ||
        !needsScan && !paused || job.current!==current || job.id!==id ||
        req && (req.force===true || job.scope===req.scope) && job.session!==session)) {
      job.stop.abort();job=null;
    }
    if (needsScan) {
      if (!job) {
        job={current,id,stop:new AbortController(),revision:0,sections:scanSections,requests:requestScan,ticket:requests?.ticket};
      } else if (!requestScan && job.revision && !job.pending && Date.now()>=job.next && !p.overviewHidden) rescan(job);
      if (req) { job.session=session; job.scope=req.scope; }
    }
    const scopedQuota=privacy.history && settings.quota && settings.localStats && settings.quotaHistory;
    const details=privacy.content && settings.context && settings.usage;
    const childRefs=allowChildren && (settings.context || settings.speed || indexScope || !!liveTicket);
    // A → B → A or a replaced editor may be observed entirely between two polls.
    // Never carry a previous tail, cooldown or pending UI commit into that binding.
    if (id!==selected || binding!==current || tail && (tail.options.companion!==settings.keke || tail.options.requests!==requestDetails ||
        !!tail.options.scopeHeader!==scopedQuota || tail.options.contextHistory!==settings.context || tail.options.details!==details || tail.options.childRefs!==childRefs ||
        tail.options.compaction!==settings.compaction || tail.options.modelCache!==settings.modelCache ||
        tail.options.localStats!==settings.localStats || tail.options.speed!==settings.speed)) {
      clearChildren();
      tail=null; lastLedger=null; lastDTO=lastRows=''; retryAt=misses=0; selected=id; binding=current; partnerRetry=false; lastIdlePartner='';
      sidebar.clear();
    }
    Object.assign(report,sessionStatus(p));
    report.anchor=p.kind;
    report.phase=p.mounted?'mounted':standby?'standby':'looking';
    report.sidebarMounted=p.sidebarMounted===true;
    report.composerMounted=p.composerMounted===true;
    if (boot && p.mounted && report.connected && report.ownerVerified &&
        boot.trace.state!=='confirmed' && boot.trace.attempts.length<3 && performance.now()>=boot.after) {
      await confirmMounted(widget,report,boot,reader);
      if(!await validateGrants()) continue;
    }
    report.data=active?'no-id':'paused';
    let snapshot=null, firstChildren, sentPrimary=false;
    if (id) {
      try {
        if (tail && await tail.follow(sessionDirectory,primarySignal) && !await validateGrants()) continue;
        if (!tail && Date.now()>=retryAt) {
          // The account digest stays on the Node side. Require every header
          // of the selected main thread to agree before reusing a snapshot.
          let scope;
          const scopeHeader=scopedQuota?header=>{
            const next=header.parent_thread_id==null && !header.source?.subagent && owner(header);
            scope=next && (scope===undefined || scope===next)?next:null;
          }:undefined;
          const next=await Tail.open(id,{companion:settings.keke,details,childRefs,contextHistory:settings.context,
            scopeHeader,quotaScope:()=>scope,
            requests:requestDetails,compaction:settings.compaction,
            modelCache:settings.modelCache,localStats:settings.localStats,speed:settings.speed},sessionDirectory,primarySignal);
          // Walking a large session tree can outlive a grant. Recheck before
          // opening the selected file, including after a composer rebind.
          if (!await validateGrants()) continue;
          tail=next;
        }
        if (tail) {
          snapshot=await tail.refresh(undefined,null,primarySignal,validateGrants);
          misses=0;
        }
        report.data=snapshot?(snapshot.paired?'paired':'snapshot'):tail?'loading':lastError;
      } catch (e) {
        // A renderer failure while revoking a grant is not a recoverable
        // rollout error. Never continue this pulse with the old snapshot.
        if (!privacy.reviewed) throw e;
        report.data=lastError=reason(e);
        tail=null; lastLedger=null;
        // Wait briefly for the first flush, then back off on a persistently absent log.
        retryAt=Date.now()+(lastError==='NO_LOG'?Math.min(10000,800*2**Math.min(misses++,4)):10000);
      }
      // An unchanged tail may still be re-sent after a renderer reset, a
      // price change or completion of a background scan.
      if (!await validateGrants()) continue;
      // The page can signal visibility, never which files to read. A background
      // pass is scoped to this opening and this ledger, including log rotation.
      if (children && children.ledger!==tail?.ledger) clearChildren();
      const timingCheck=historyCheck.step(p,speedGrant && settings.speed && snapshot?tail.ledger:null);
      if(timingCheck)snapshot.timingCheck=timingCheck;
      // A history result can land while awaiting a grant check after refresh().
      if(timingCheck==='verified' && snapshot.timing!==tail.ledger.timing.view(tail.ledger.speeds.active?.id))
        Object.assign(snapshot,tail.ledger.speedView());
      if (childRefs && snapshot && settings.speed && tail.ledger.childRefs?.size)
        snapshot.childCount=tail.ledger.childRefs.size-(tail.ledger.indirectRefs?.size??0);
      if (ticket && snapshot && !summary && !tail.ledger.childRefs?.size && (snapshot.composition?.agents || p.agentWindows)) {
        snapshot.children={rows:[],omitted:0};
        snapshot.childTicket=ticket;
      }
      if (liveTicket && snapshot) {
        snapshot.liveTicket=liveTicket;
        snapshot.liveRows=[];
      }
      if ((ticket || liveTicket) && snapshot && tail.ledger.childRefs?.size) {
        // The reader owns the per-child offsets and projections. A status
        // change or repricing must not invalidate unrelated child ledgers.
        const refs=[...tail.ledger.childRefs.values()];
        if (!children) {
          const stop=new AbortController();
          // Closing a fold must not resurrect a known indirect child. Keep
          // only exclusions on this ledger; a rebind or opt-out retires it.
          const excluded=tail.ledger.indirectRefs??=new Set();
          const reader=new ChildReader({parentId:id,directory:sessionDirectory,speed:settings.speed,summary,excluded,
            live:!!liveTicket,liveOnly:!ticket,
            signal:AbortSignal.any([stop.signal,signal]),permit:()=>privacy.history && permits(privacy)});
          children={reader,stop,ticket,liveTicket,summary,ledger:tail.ledger,busy:null,result:null};
        }
        const state=children;
        // Only a slot published by this live subscription can be requested.
        const slot=liveTicket && Number.isSafeInteger(p.liveSlot) && p.liveSlot>0 &&
          Number.isSafeInteger(p.liveVisit) && p.liveVisit>0 &&
          state.result?.liveRows?.some(r=>r.slot===p.liveSlot)?p.liveSlot:0;
        if (state.preview && (state.preview.slot!==slot || state.preview.visit!==p.liveVisit)) {
          state.preview.stop.abort();
          state.preview=null;
        }
        const preview=slot?(state.preview??={slot,visit:p.liveVisit,stop:new AbortController()}):null;
        // Once both sides agree that all visible work has ended, a new
        // parent notification (including a follow-up) reopens the reader.
        const settled=!ticket && performance.now()<state.recheck && state.finished?.length===refs.length &&
          refs.every((ref,i)=>ref===state.finished[i]);
        if (!state.busy && (!settled || preview && !preview.data)) {
          const revision=priceRevision;
          // Keep reads serial. A settled summary can serve one preview
          // without opening any sibling's log.
          state.busy=(async()=>{
            if (!settled) {
              const result=await state.reader.refresh(refs,ticket && settings.localStats?book:null);
              if (children!==state || state.stop.signal.aborted) return;
              state.result=result;
              state.revision=revision;
              const wait=ticket?0:liveIdleMs(state.reader.directRefs(refs),result);
              state.finished=wait?refs:null;
              state.recheck=performance.now()+wait;
            }
            if (!preview || preview.stop.signal.aborted || !state.result.liveRows?.some(r=>r.slot===slot) ||
                preview.data && performance.now()<preview.next) return;
            preview.next=performance.now()+2000;
            const d=await state.reader.detail(slot,preview.stop.signal).catch(()=>null);
            if (children===state && preview===state.preview && !state.stop.signal.aborted)
              preview.data={...(d?.slot===slot?d:{}),slot,visit:preview.visit};
          })().catch(()=>{
            state.result={rows:[],omitted:refs.length};
            state.finished=null;
          }).finally(()=>{state.busy=null;});
        }
        if (!state.result || preview && !preview.data) firstChildren=state.busy;
        if (liveTicket) {
          snapshot.liveRows=state.result?.liveRows??[];
          snapshot.liveDetail=preview?.data;
          snapshot.liveCapped=state.result?.capped??0;
          snapshot.liveMissing=(state.result?.omitted??0)-snapshot.liveCapped;
        }
        if (ticket) {
          if (summary) snapshot.speedChildren=true;
          const {rows,omitted,pending}=state.result || {rows:[],omitted:0,pending:true};
          snapshot.children={rows,omitted,pending};
          if (state.result && state.revision!==priceRevision)
            snapshot.children.rows=rows.map(r=>({...r,usd:null}));
          snapshot.childTicket=ticket;
        }
      }
      // The live ledger owns the selected thread, even if it is itself a
      // child. Attach only strict descendants and never alter its own facts.
      if (needTree && job.revision && job.treeRevision!==job.revision) {
        job.tree=descendants(job.data,id,tail);
        job.treeRevision=job.revision;
      }
      const tree=needTree?job.tree:null;
      const agentStatus=!includeAgents?'off':!tree?'pending':tree.limited || job.stale?'partial':'ready';
      // A steady heartbeat needs no serialization of hundreds of unchanged buckets.
      const window=snapshot?.context;
      const ctxPct=settings.context && snapshot?.paired && window?.capacity>0 && Number.isSafeInteger(window.tokens)
        ?100*window.tokens/window.capacity:null;
      const partnerPressure=ctxPct!=null?(ctxPct>=settings.critical?'critical':ctxPct>=settings.warn?'warn':null):null;
      const activeAgents=settings.includeAgents && privacy.history && settings.usage && settings.agentLive &&
        Array.isArray(snapshot?.liveRows)?snapshot.liveRows.filter(r=>r && (r.state==='started' || r.state==='waiting')).length:0;
      const partnerAgents=activeAgents>=2?2:activeAgents===1?1:0;
      const needPartner=!!(p.keke?.load || p.keke?.mount);
      const earlyPartner=!!(!snapshot && tail && !tail.caughtUp && !tail.readingPrior && tail.ledger.bound && !tail.ledger.child && !tail.ledger.inherited);
      const partnerPending=partner && ((snapshot && needPartner && !!tail.ledger.companionView()) ||
        (earlyPartner && needPartner) || (!snapshot && !tail && lastError==='NO_LOG' && needPartner) || partnerRetry);
      const key=snapshot?JSON.stringify([tail.index,tail.offset,timingCheck,p.statsQuery,detail && new Date().toDateString(),
        detail && p.statsQuery.grain==='day' && Math.floor(Date.now()/900000),
        detail && agentStatus,detail && job?.revision,settings.speedMode,
        settings.scope,priceRevision,ticket,liveTicket,snapshot.liveRows,snapshot.liveCapped,snapshot.liveMissing,snapshot.liveDetail,
        snapshot.childCount,snapshot.speedChildren,snapshot.children,partner?p.keke.ticket:0,partnerPressure,partnerAgents]):'empty';
      if (stopRequested()) return;
      if (key!==lastDTO || lastLedger!==tail?.ledger || (snapshot && !p.hasData) || partnerPending) {
        let detailAnalysis;
        if (snapshot && detail && tail.ledger.analysis) {
          const a=tail.ledger.analysis;
          detailAnalysis={...a,memo:null,agentStatus,responses:tree?a.responses.concat(tree.responses):a.responses};
          snapshot.localStats=summarize(detailAnalysis,tail.ledger.modules,p.statsQuery);
        }
        if (!await widget.update(id,priceSnapshot(snapshot,tail?.ledger,settings,book,detailAnalysis),settings,p.epoch)) {
          binding=null;
          await delay(100);
          continue;
        }
        if (partner) {
          // A lost log, child header or incomplete tail revokes the mount.
          // Before a new conversation writes its first rollout file (NO_LOG),
          // or while catching up on a verified main rollout, keep idle Keke mounted.
          const reset=lastLedger!==tail?.ledger;
          const baseState=snapshot?tail.ledger.companionDelivery(reset):
            ((earlyPartner || (!tail && lastError==='NO_LOG'))?{turn:0,mode:'daily'}:null);
          const state=baseState?{...baseState,...(partnerPressure?{pressure:partnerPressure}:{}),
            ...(partnerAgents?{agents:partnerAgents}:{})}:null;
          const ok=await widget.companion(p,state,reset).catch(()=>false);
          if (ok) {
            if (snapshot) tail?.ledger.ackCompanion();
            partnerRetry=false;
          } else partnerRetry=!!state;
        } else partnerRetry=false;
        sentPrimary=true;
        lastDTO=key;
        lastLedger=tail?.ledger;
        if (snapshot?.localStats) report.localStatsSeen=true;
        if (settings.modelCache && snapshot?.modelCache) {
          report.modelCacheSeen=true;
          if (snapshot.modelCache.changeCount>0) report.modelChangeSeen=true;
        }
        if (settings.compaction && snapshot?.compaction) {
          report.compactionSeen=true;
          if (snapshot.compaction.count>0) report.compactionEventSeen=true;
        }
        if (settings.speed && snapshot?.insights?.request) report.requestOutputSeen=true;
        if (settings.speed && snapshot?.insights?.history.count) report.modelSpeedSeen=true;
        if (settings.speed && snapshot?.speed?.latest) report.speedSeen=true;
        if (settings.speed && settings.speedMode==='dynamic' && snapshot?.speed?.current) report.dynamicSpeedSeen=true;
        if (settings.context && snapshot?.context) report.contextSeen=true;
        if (settings.context && snapshot?.context && snapshot.paired) {
          if (lastPaired && lastPaired!==id) report.pairedSwitches++;
          lastPaired=id;
        }
      }
      report.rolloutMatched=!!tail?.ledger.bound && !tail.readingPrior;
      report.statsLoaded=!!(snapshot && (snapshot.context || snapshot.last || snapshot.thread || snapshot.speed?.latest ||
        snapshot.speed?.current || snapshot.localStats?.total.count || snapshot.compaction?.markers || snapshot.modelCache?.responses ||
        snapshot.modelCache?.settings.length || snapshot.windows?.length));
    } else if (partner) {
      // Blank/new main composer or every primary reader switched off.
      const idleKey=current+'/'+p.keke.ticket;
      if (p.keke.load || p.keke.mount || partnerRetry || lastIdlePartner!==idleKey) {
        const ok=await widget.companion(p,{turn:0,mode:'daily'},true).catch(()=>false);
        if (ok) { lastIdlePartner=idleKey; partnerRetry=false; }
        else partnerRetry=true;
      }
    } else {
      lastIdlePartner='';
      partnerRetry=false;
    }
    if (partner && !stopRequested() && Array.isArray(p.keke?.plates) && p.keke.plates.length>0) {
      // One unavailable optional plate must not block every later pose.
      const {deliveryPlates}=await import('./keke-assets.mjs');
      const name=p.keke.plates.find(key=>deliveryPlates.includes(key)&&(plateRetry.get(key)||0)<=Date.now());
      if (name) {
        if (await widget.companionPlate(p,name).catch(()=>false)) plateRetry.delete(name);
        else plateRetry.set(name,Date.now()+5000);
      }
    }
    if (stopRequested()) return;
    // A renderer round trip can outlive the primary read's grant.
    if ((!id || sentPrimary) && (req || readSide || p.quotaRequest) && !await validateGrants()) continue;
    if (!req) {lastOverview='';lastAnalysis=undefined;}
    const windows=settings.quota?snapshot?.windows:undefined;
    const quotaJob=quotas.step(p,settings,current,windows,widget);
    const scope=scopedQuota && tail?.caughtUp && !tail.historyPartial && !tail.ledger.child &&
      tail.ledger.bound && !tail.ledger.inherited && tail.options.quotaScope?.();
    const reviewJob=reviews.step(p,settings,widget,book,scope||null);
    const parents=indexScope && req && job?.data && !job.stale && tail?.caughtUp &&
      knownAgentParents(job.data,id,tail.ledger.childRefs);
    const agentIndex=agentCheck.step(p,parents?tail.ledger:null,parents);
    const weeklyKey=req?.period==='cycle' && settings.quota && privacy.history && token;
    const rangeWindows=weekly.step(weeklyKey,id,windows,sessionDirectory??sessionRoot());
    const cycle=req?.period==='cycle'?JSON.stringify(rangeWindows?.flatMap(g=>g.windows.map(w=>[w.minutes,w.resetsAt]))):'';
    const reportKey=token+'/'+valuation+'/'+cycle+'/'+includeAgents;
    const query=req && {...req,includeAgents};
    let sentOverview=false,analysisTask;
    // The view token is a lifetime, not permission. Each page still needs
    // a fresh ticket and all the same grants as the initial request.
    if (analyzing && visibleView && (requestScan?job.revision:deviceRequest || !tail || tail.caughtUp)) {
      const view=analysisView??={key:viewKey,device:deviceRequest,stop:new AbortController()};
      if (view.ticket!==requests.ticket) {
        view.queryStop?.abort();
        view.queryStop=new AbortController();
        const signal=AbortSignal.any([view.stop.signal,view.queryStop.signal]);
        const source=deviceRequest?job?.data:tail?.ledger;
        const previous=view.snapshot?.handle??parkedIndex?.handle;
        view.ticket=requests.ticket;
        view.result=null;
        analysisTask=view.pending=(async()=>{
          // Keep launch and historical adapter readers independent of analysis.
          const {requestSnapshot,analyzeRequests}=await import('./request-analysis.mjs');
          signal.throwIfAborted();
          // A refresh creates new ordinals. Never reinterpret a drill from
          // the previous snapshot after the window was hidden or rebound.
          if (!view.snapshot && (requests.query.chat || requests.query.turn)) throw Error('EXPIRED');
          if (!view.snapshot || requests.refresh) {
            const snapshot=await requestSnapshot(requests,source,book,includeAgents,previous,signal);
            signal.throwIfAborted();
            view.snapshot=snapshot;
          }
          return analyzeRequests(view.snapshot,requests.query,signal);
        })().catch(()=>null).then(result=>{
          if (!signal.aborted) {view.result=result;view.pending=null;}
        });
      } else if (!view.pending) {
        if (!await validateGrants()) continue;
        if (await widget.requestReport(p.generation,p.epoch,requests.ticket,view.result)) retiredRequests=requests.ticket;
        sentOverview=true;
      }
    } else if (requests && !analyzing && (requestScan?job.revision:!tail || tail.caughtUp)) {
      const data=recentRequests(requests,requestScan?job.data:tail?.ledger,book,includeAgents);
      if (!await validateGrants()) continue;
      if (await widget.requestReport(p.generation,p.epoch,requests.ticket,data)) retiredRequests=requests.ticket;
      sentOverview=true;
    } else if (req?.scope==='device') {
      const key=reportKey+'/'+job.revision;
      if (!weekly.job?.pending && job.revision && lastOverview!==key) {
        const data=job.data?currentOverview(job.data,Date.parse(job.data.at),book.threshold,query,rangeWindows):null;
        if (data && job.stale) data.stale=true;
        await widget.overview(req.ticket,priceOverview(data,book,pendingPrice,priceRetry),p.epoch);
        sentOverview=true;
        lastOverview=key;
      }
    } else if (req?.scope==='thread' && !weekly.job?.pending && (!needTree || job.revision)) {
      const now=Date.now();
      const tick=req.compare===true || ['24h','cycle'].includes(req.period)?Math.floor(now/15000):new Date(now).toDateString();
      const key=reportKey+'/'+(tail?.offset??'empty')+'/'+tick+'/'+(job?.revision??0)+'/'+JSON.stringify(agentIndex);
      if ((lastOverview!==key || lastAnalysis!==tail?.ledger.analysis) && (!tail || tail.caughtUp)) {
        const main=tail?.ledger?.analysis;
        const tree=needTree && main ? (job.treeRevision===job.revision?job.tree:descendants(job.data,id,tail)) : null;
        const selected=tree?{...tree,files:1,insights:main.insights,excludedAt:main.excludedAt,
          responses:main.responses.concat(tree.responses)}:main;
        const data=currentOverview(selected,now,book.threshold,query,rangeWindows);
        if (tree && job.stale) {data.stale=true;data.at=job.data.at;}
        if (agentIndex) data.agentIndex=agentIndex;
        await widget.overview(req.ticket,priceOverview(data,book,pendingPrice,priceRetry),p.epoch);
        sentOverview=true;
        lastOverview=key;lastAnalysis=tail?.ledger.analysis;
      }
    }
    let pendingScan=job?.pending;
    // Only the requested row can cross the bridge. A missing model on a
    // completed read is distinct from an outstanding read or partial chunk.
    let pendingSide;
    if (readSide) {
      if (sentOverview && !await validateGrants()) continue;
      const key=p.sideIds[0].toLowerCase();
      const rows=sidebar.poll([key],id,snapshot,settings.context!==false && settings.sidebarContext!==false);
      pendingSide=sidebar.pending(key);
      if (!rows.length && !pendingSide && !(key===id && tail && !tail.caughtUp))
        rows.push({id:key,model:null,effort:null,modelAt:null});
      const nextRows=JSON.stringify(rows);
      if (rows.length && (lastRows!==nextRows || p.needSide) &&
          await widget.updateSidebar(rows,settings,p.epoch,p.wakeRevision)) lastRows=nextRows;
    } else lastRows='';
    const next=JSON.stringify(report);
    if (lastReport!==next && await save(report,reader,true)) lastReport=next;
    // Let the selected conversation and sidebar go first. A rapid rebind
    // can then retire this batch before it competes with the next editor.
    // Preserve the wakeup if an existing scan finished during sidebar I/O.
    if (needsScan && !job.revision && !pendingScan) {
      if (stopRequested() || !await validateGrants()) continue;
      rescan(job,req?.force===true,req && parkedIndex);
      pendingScan=job.pending;
      if (req) parkedIndex=undefined;
    }
    await grants.close();
    // Yield between large chunks without waiting a full idle poll each time.
    const activePartner=partner && tail?.caughtUp && tail.ledger.companionActive();
    const timeout=tail && !tail.caughtUp ? 100 : activePartner ? 300 : 900;
    const idle=widget.waitForOverview?.(p.overview??null,timeout,p.wakeRevision)??delay(timeout);
    await Promise.race([idle,analysisTask||analysisView?.pending,weekly.job?.pending,pendingScan,firstChildren,quotaJob,reviewJob,pendingSide,historyCheck.job?.pending,agentCheck.job?.pending].filter(Boolean));
  }
  if (!stopRequested()) throw Error('DISCONNECTED');
  } finally {
    releaseAnalysis();
    job?.stop.abort(); clearChildren(); network?.abort(); weekly.clear(); quotas.clear(); reviews.clear(); historyCheck.clear(); agentCheck.clear();
    clearQuotaHistoryCache();
    await Promise.all([cache.close(),grants.close()]);
  }
}
// The renderer socket can close several seconds before the desktop process.
export async function desktopExited(error,report,owner,probe=windows,wait=delay) {
  if (!report.connected || !report.ownerVerified || !Number.isInteger(owner) || owner<1 ||
      !['DISCONNECTED','CDP_COMMAND','COMMAND_TIMEOUT'].includes(reason(error))) return false;
  try {
    for (const ms of [300,1000,2000]) {
      await wait(ms);
      const result=await probe('alive',['-OwnerId',owner]);
      if (result.running===false) return true;
      if (result.running!==true) return false;
    }
  } catch { /* Keep the original warning when ownership cannot be checked. */ }
  return false;
}
// A version number is diagnostic only. An ordinary launch is safe only if
// preflight rejected the host before any activation request was dispatched.
export async function launchDesktop(report,silent,probe=windows,persist=save,cancelled=stopRequested) {
  let host;
  try {
    host=await probe('preflight');
  } catch (error) {
    if (!silent || report.method!=='activate' || reason(error)!=='UNSUPPORTED_HOST' || cancelled()) throw error;
    try {
      const result=await probe('plain');
      report.fallback=result.plain===true?'ordinary':'failed';
    } catch (failure) {
      report.fallback='failed';
      report.fallbackError=reason(failure);
    }
    throw error;
  }
  if (host.ready!==true || !host.capabilities?.activate) throw Error('PREFLIGHT_FAILED');
  report.build=host.version;
  report.fileVersion=host.fileVersion;
  if (report.method==='alias' && !host.capabilities.alias) throw Error('ALIAS_NOT_VERIFIED');
  if (cancelled()) throw Error('STOPPED');
  report.phase='activating';
  await persist(report);
  if (cancelled()) throw Error('STOPPED');
  report.debugMayRemain=true;
  const session=await probe(report.method);
  report.build=session.version;
  report.fileVersion=session.fileVersion;
  return session;
}
// The updater can relaunch with the original flags or let Windows restart
// without them. Never launch or discover a port. Give package registration
// two short retries on an ordinary exit, then wait only for a newer build.
function desktopVersion(value) {
  if (typeof value!=='string' || !/^\d{1,5}(?:\.\d{1,5}){3}$/.test(value)) return;
  const parts=value.split('.').map(Number);
  if (parts.every(n=>n<=65535)) return parts.reduce((v,n)=>65536n*v+BigInt(n),0n);
}
export async function followUpdateRestart({report,session,disconnectedAt},probe,notify,cancelled,wait=delay) {
  const prior=desktopVersion(report.build);
  if (report.stopReason!=='DESKTOP_EXITED' || report.ownerVerified!==true || prior===undefined ||
      !Number.isInteger(session?.owner) || session.owner<=0 || !Number.isInteger(session.port) ||
      session.port<1024 || session.port>65535 || !Number.isSafeInteger(disconnectedAt)) return;
  const expired=()=>cancelled() || Date.now()-disconnectedAt>30000;
  for (const ms of [0,850,1800,2500,3500,4500,5500]) {
    if (expired()) return;
    if (ms) {
      await wait(ms);
      if (expired()) return;
    }
    let next;
    try {next=await probe('host');}
    catch (e) {
      if (ms<=1800 && ['PACKAGE_COUNT','DESKTOP_RUNNING'].includes(reason(e))) continue;
      return;
    }
    const version=desktopVersion(next?.version);
    if (expired() || next?.trusted!==true || next.capable!==true || version===undefined || version<prior) return;
    // Windows can leave helper processes alive between the two main
    // processes. No helper is ever a resume candidate.
    if (typeof next.running==='boolean' && next.mainCount===0 && (version>prior || ms<1800)) continue;
    if (version===prior || next.running!==true || next.mainCount!==1) return;
    try {
      if (next.updateRestart===true) {await notify();return;}
      if (next.updateRestart!==false) return;
      const candidate=await probe('resume',['-Port',session.port]);
      if (!expired() && candidate.version===next.version && Number.isInteger(candidate.owner) &&
          candidate.owner>0 && candidate.owner!==session.owner && Number.isSafeInteger(candidate.startedAt) &&
          candidate.startedAt>=disconnectedAt-5000 && candidate.startedAt<=Date.now()+1000) {
        return {owner:candidate.owner,startedAt:candidate.startedAt,port:session.port,
          version:next.version,fileVersion:candidate.fileVersion};
      }
    } catch { /* No launch fallback for missing flags or an unverifiable owner. */ }
    return;
  }
}
// The outer process retains its original socket, signal handlers and active
// lease. Each version owns its own reader, renderer and document reload code.
export const liveAdapter={
  protocol:1,native:NATIVE_BASE,version:VERSION,product:PRODUCT_VERSION,runtime,watch,verifyReload,
  async prepare(prior,stopped) {
    hostStopped=stopped;
    const config=await this.config(prior.config);
    if (config.blocked || !config.privacy.reviewed) throw Error('ACCESS_CHANGED');
    const widget=new IsolatedWidget(prior.cdp,config);
    widget.liveTrial=true;
    for (const key of ['document','context','guard','generation']) widget[key]=prior[key];
    return {widget,assets:await readAssets()};
  },
  async config(prior) {
    return {...await readSettings(runtime),privacy:reloadedPrivacy(prior.privacy,await readPrivacy(runtime)),build:prior.build};
  }
};
const busyRestart=()=>stopRequested() || existsSync(lock) ||
  ['boot.pid','uninstall.pending','online/switch.json','backups/links/commit.lock']
    .some(file=>existsSync(join(dirname(runtime),file)));

async function start(method,silent,retry,received) {
  let resumed;
  for (;;) {
    const ended=await runDesktop(method,silent,retry,resumed,received);
    received=null;
    if (!ended || !silent || dirname(runtime)===root) return;
    const cancelled=()=>busyRestart() || existsSync(join(dirname(runtime),'lifecycle.lock'));
    const session=await followUpdateRestart(ended,windows,()=>run(shell,[
      '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',join(root,'src','silent.ps1'),
      '-Reason','DESKTOP_UPDATED'
    ],{windowsHide:true,timeout:25000}),cancelled);
    if (!session || cancelled() || ended.report.adapter!==VERSION) return;
    resumed={session,privacy:ended.privacy};
  }
}

async function runDesktop(method,silent,retry,resumed,received) {
  if (!received) {
    if (resumed) {
      if (busyRestart()) return;
    } else await initRuntime();
    if (stopRequested()) throw Error('SAFE_MODE');
  }
  const report={phase:'preflight',adapter:VERSION,adapterPid:process.pid,overviewRanges:true,method,ownerVerified:false,connected:false,composerSeen:false,
    requestOutputSeen:false,modelSpeedSeen:false,localStatsSeen:false,
    settingsSeen:false,contextSeen:false,speedSeen:false,dynamicSpeedSeen:false,
    compactionSeen:false,compactionEventSeen:false,modelCacheSeen:false,modelChangeSeen:false,
    switches:0,reloads:0,removed:false};
  const {createLease,releaseLease}=await import('./version-store.mjs');
  let mine,transferred=false;
  if (received) mine=received.mine;
  else if (resumed) {
    // The old lease was released before waiting. A cold start, maintenance
    // or adapter switch wins. Do not reclaim a stale lock on this path.
    const home=dirname(runtime);
    const {locked,readState,verified,checkLease}=await import('./version-store.mjs');
    try {
      await locked(home,async lifecycle=>{
        if (busyRestart()) return;
        const state=await readState(home);
        if (state.active!==VERSION || state.trial || state.testing || await verified(home,state,VERSION)!==root) return;
        checkLease(lifecycle.file,lifecycle);
        if (!busyRestart()) mine=await createLease(lock);
      });
    } catch {
      if (mine) await releaseLease(mine);
      return;
    }
    if (!mine) return;
  } else {
    try {mine=await createLease(lock);}
    catch {throw Error('ALREADY_ACTIVE_OR_STALE_LOCK');}
  }
  let connection,widget,session;
  const recordTimeout=(command,attempts,outcome)=>{
    report.timeouts=timeoutHistory([...(report.timeouts??[]),{
      at:new Date().toISOString(),adapter:report.adapter,command,attempts,outcome
    }]);
  };
  try {
    const history=await priorTimeouts();
    if (history.length) report.timeouts=history;
    if(received){
      ({connection,widget,session}=received);
      report.handoff=received.handoff;
      Object.assign(report,{build:session.version,fileVersion:session.fileVersion,
        connected:true,ownerVerified:true,debugMayRemain:true,phase:'mounting'});
    }else{
      await consume(reload);
      await save(report,mine);
      // Validate before launching. Keep the exact validated snapshot for the
      // first mount only. Reloads and language changes reread the current files.
      let initialAssets=await readAssets();
      const config=await readSettings(runtime);
      if (config.blocked) report.settings='blocked';
      // Explicit recovery never falls back to an ordinary launch if the
      // package changes between the controller check and adapter preflight.
      if (resumed) {
        session=resumed.session;
        Object.assign(report,{build:session.version,fileVersion:session.fileVersion,
          debugMayRemain:true,updateReconnect:true});
      } else session=await launchDesktop(report,silent&&!retry);
      report.phase='waiting'; await save(report,mine);
      connection=await attach(session,report);
      report.phase='attaching';
      widget=new IsolatedWidget(connection,{...config,build:session.version});
      await widget.attach();
      report.connected=true;
      report.phase='mounting';
      if (!stopRequested()) {
        // Do not change settings on failed activation, an unverified frame or
        // a reload. Only a verified desktop can enter the first-run path.
        widget.config.privacy=resumed ? reloadedPrivacy(resumed.privacy,await readPrivacy(runtime)) :
          config.blocked ? await readPrivacy(runtime) : await initializePrivacy(runtime);
        if (stopRequested()) return;
        await widget.mount(initialAssets);
        initialAssets=null;
      }
    }
    if(!stopRequested()){
      let adapter=liveAdapter;
      while (!stopRequested() && connection.open) {
        const candidate=await widget.watchDocuments(
          ()=>adapter.watch(widget,report,undefined,mine),
          ()=>adapter.verifyReload(session,connection),
          async prior=>{report.reloads++;return adapter.config(prior);},stopRequested,recordTimeout);
        if (!candidate || stopRequested()) return;
        delete report.handoffIssue;
        if(candidate.native){
          const {applyNative}=await import('./native-transfer.mjs');
          transferred=await applyNative({adapter,widget,candidate,mine,session,stopped:stopRequested,
            diagnose:(issue,timing)=>{report.handoffIssue=issue;report.handoff=timing;},
            verify:()=>adapter.verifyReload(session,connection)});
          if(transferred)return;
          report.deferred=true;
          await widget.liveFeedback(false).catch(()=>{});
          continue;
        }
        const {applyLive}=await import('./live-update.mjs');
        const next=await applyLive({adapter,widget,candidate,mine,stopped:stopRequested,
          verify:()=>adapter.verifyReload(session,connection)});
        if (next) {
          ({adapter,widget}=next);
          report.adapter=adapter.version;
          report.reloads++;
          delete report.deferred;
        } else {
          report.deferred=true;
          await widget.liveFeedback?.(false).catch(()=>{});
        }
      }
      if (!stopRequested() && !connection.open) throw Error('DISCONNECTED');
    }
  } catch (e) {
    const disconnectedAt=Date.now();
    // A registration change can invalidate a reload check at the same time
    // the socket closes. Still require the original process to have exited.
    const lost=connection?.open===false &&
      ['DESKTOP_RUNNING','OWNER_MISMATCH','NO_LISTENER','WIDGET_GONE'].includes(reason(e));
    if (await desktopExited(lost?Error('DISCONNECTED'):e,report,session?.owner)) {
      report.connected=false;
      report.debugMayRemain=false;
      report.stopReason='DESKTOP_EXITED';
      return {report,session,disconnectedAt,privacy:widget.config.privacy};
    }
    report.failedAt=report.phase;
    report.error=reason(e);
    throw e;
  } finally {
    // After a successful handoff the successor owns the page, status and
    // lease. Closing the old socket must not dispose the new generation.
    if(transferred) connection.close();
    else {
      if (widget?.context && connection?.open) {
        try { report.removed=await widget.remove(); } catch { /* renderer lease */ }
      }
      connection?.close();
      report.connected=false;
      report.phase=report.error?'stopped-with-error':'stopped';
      try { await save(report,mine); } finally { await releaseLease(mine); }
      out(report);
    }
  }
}
async function control(mode) {
  await initRuntime();
  if (mode==='status') {
    const config=await readSettings(runtime);
    // Diagnostics may be shared. Custom thinking text stays out of the report.
    const {thinkingCustom,...diagnostics}=config.settings;
    out({version:VERSION,safeMode:existsSync(safe),lockPresent:existsSync(lock),
      settings:config.blocked?'blocked':diagnostics,last:await status()});
    return;
  }
  if (mode==='reload') {
    if (!existsSync(lock) || existsSync(safe)) throw Error('NOT_ACTIVE');
    await writeFile(reload,'',{flag:'a'}); console.log(say('已请求重载本地组件。','Local component reload requested.')); return;
  }
  if (mode==='recover' || mode==='uninstall') {
    await enableSafety();
    for(let n=0;n<40 && existsSync(lock);n++) await delay(250);
    out(await status());
    console.log(existsSync(lock)?say('安全模式已开启，尚未收到移除确认。','Safe mode is on. Waiting for confirmation of removal.'):
      say('安全模式已开启，适配器未在运行。','Safe mode is on. The adapter is stopped.'));
    console.log(note());
    if (mode==='uninstall') out(await windows('unlink'));
    return;
  }
  if (mode==='enable') {
    await windows('preflight'); // clear stale lock only after a clean desktop shutdown
    const {inspectLease,releaseLease}=await import('./version-store.mjs');
    const prior=await inspectLease(lock);
    if (prior) {
      const active=await windows('alive',['-OwnerId',prior.pid]);
      if (active.running!==false) throw Error('ADAPTER_RUNNING');
      await releaseLease(prior,true);
    }
    await consume(safe); await consume(reload);
    console.log(say('已解除安全模式。未启动客户端。','Safe mode is off. The app has not been started.'));return;
  }
  throw Error('BAD_MODE');
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) try {
  for (const s of ['SIGINT','SIGTERM','SIGBREAK']) process.on(s,()=>{stopping=true;});
  const mode=process.argv[2]||'inspect';
  cliLanguage=(await readPrivacy(runtime)).language;
  const [major,minor]=process.versions.node.split('.').map(Number);
  if (major<22 || (major===22 && minor<15)) throw Error('NEED_NODE_22');
  if (mode==='receive-update') {
    const {receiveNative}=await import('./native-transfer.mjs');
    const received=await receiveNative({adapter:liveAdapter,checkOwner,verifyReload,stopped:stopRequested});
    await start('activate',true,false,received);
  }
  else if (mode==='inspect') await inspect();
  else if (mode==='data') await telemetry(process.argv[3]);
  else if (mode==='link') out(await windows('link'));
  else if (mode==='start' || mode==='alias') { console.log(note()); await start(mode==='start'?'activate':'alias',process.argv[3]==='--silent',process.argv[4]==='--retry'); }
  else await control(mode);
} catch(e) {
  console.error('DexGraft · '+reason(e));
  if (reason(e)==='DESKTOP_RUNNING') console.error(say('检测到客户端仍在运行，已跳过启动。','The desktop app is already running. Launch skipped.'));
  if (reason(e)==='SAFE_MODE') console.error(say('安全模式已开启。请完全退出客户端和托盘，再从维护中心解除。源码版可运行 node src/runner.mjs enable。',
    'Quit the app and tray process, then exit safe mode in Maintenance. For a source checkout, run node src/runner.mjs enable.'));
  process.exitCode=2;
  // Only local setup issues need a dialog. Host updates, attachment failures
  // and disconnections stay in status.json, including future error codes.
  if (process.argv[3]==='--silent' && ['start','alias'].includes(process.argv[2]) &&
      ['NEED_NODE_22','SAFE_MODE','ALREADY_ACTIVE_OR_STALE_LOCK','USE_STANDARD_USER'].includes(reason(e))) {
    try {
      await run(shell,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',
        join(root,'src','silent.ps1'),'-Reason',reason(e)],{windowsHide:true});
    } catch {
      process.exitCode=1; // Ask the VBS wrapper to show the fallback message.
    }
  }
}

