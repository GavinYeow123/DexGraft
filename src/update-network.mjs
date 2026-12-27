import {setTimeout as delay} from 'node:timers/promises';
import {requireUpdate,UpdateError} from './update-package.mjs';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import {curlReason,resolveRoute,runCurl,streamCurl} from './network-env.mjs';

// Follow per-host Internet Options rules, including bypass lists. A failing
// proxy must never be silently bypassed. No addresses go to client status.
export async function route(url,signal,env=process.env,exec) {
  try {return await resolveRoute(url,signal,{env,exec});}
  catch {throw new UpdateError('PROXY');}
}

function redirectTarget(url) {
  let u;
  try {u=new URL(url);} catch {}
  requireUpdate(u?.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&
    ['release-assets.githubusercontent.com','objects.githubusercontent.com','github-releases.githubusercontent.com'].includes(u.hostname),
    'REDIRECT');
  return u.href;
}
const httpError=code=>new UpdateError('HTTP_'+code);
const marker='\nPT_UPDATE_RESPONSE:';
const trailer=Buffer.from(marker);
const options=['--connect-timeout','10','--user-agent','DexGraft-Updater'];
const writeOut=marker+'%{http_code} %{http_connect} %{redirect_url}';
const proxyDenied=output=>/\nPT_UPDATE_RESPONSE:(?:407 \d{3}|\d{3} 407) [^\n]*$/.test(output?.toString()||'');
function status(output) {
  const pos=output.lastIndexOf(trailer);
  requireUpdate(pos>=0,'NETWORK');
  const info=/^(\d{3}) (\d{3}) (.*)$/.exec(output.subarray(pos+trailer.length).toString('utf8'));
  requireUpdate(info,'NETWORK');
  return {code:Number(info[1]),redirect:info[3],body:output.subarray(0,pos)};
}

// Each hop/attempt starts at the same offset after the signed header.
// Progress can never substitute for a size check or a digest.
async function receive(stream,{signal,limit,destination,activity,progress,total}) {
  const hash=destination?createHash('sha256'):null,chunks=[];
  let size=0;
  for await(const chunk of stream) {
    signal.throwIfAborted();
    requireUpdate(chunk instanceof Uint8Array && chunk.length<=limit-size,'LIMIT');
    if (!chunk.length) continue;
    if (destination) {
      hash.update(chunk);
      try {
        let pos=0;
        while(pos<chunk.length) {
          const {bytesWritten}=await destination.handle.write(chunk,pos,chunk.length-pos,destination.offset+size+pos);
          if (!bytesWritten) throw Error();
          pos+=bytesWritten;
        }
      } catch {throw new UpdateError('STORAGE');}
    } else chunks.push(chunk);
    size+=chunk.length;
    activity();
    if (size<total) progress?.(size);
  }
  signal.throwIfAborted();
  return hash?{length:size,sha256:hash.digest('hex')}:Buffer.concat(chunks,size);
}

// Binary stdout is consumed incrementally. Only curl's bounded control
// record travels over stderr, so a payload cannot forge its response code.
async function curlAsset(url,env,opts) {
  const {limit,signal}=opts;
  const child=streamCurl(url,{env,signal,limit,options,writeOut});
  const done=new Promise(resolve=>{
    child.once('error',resolve);
    child.once('close',code=>resolve({code}));
  });
  let metadata=Buffer.alloc(0),overflow=false;
  child.stderr.on('data',chunk=>{
    if (metadata.length+chunk.length>16384) {overflow=true;child.kill();return;}
    metadata=Buffer.concat([metadata,chunk]);
  });
  try {
    const body=await receive(child.stdout,opts);
    const exit=await done;
    requireUpdate(!overflow,'LIMIT');
    if (proxyDenied(metadata)) throw new UpdateError('PROXY');
    if (exit.code!==0) throw new UpdateError(curlReason(exit,signal));
    return {...status(metadata),body};
  } finally {
    if (child.exitCode===null && child.signalCode===null) child.kill();
    await done;
  }
}

async function curlOne(url,opts) {
  const {limit,total,signal}=opts;
  const env=await route(url,signal);
  // Never follow a redirect inside curl. Re-evaluate the Windows route
  // on each approved hop. Only small metadata uses execFile.
  try {
    if (total) return await curlAsset(url,env,opts);
    const {stdout}=await runCurl(url,{env,signal,limit:Math.max(limit,16384),seconds:15,
      extraBytes:16384,options,writeOut});
    return status(stdout);
  } catch (e) {
    if (proxyDenied(e.stdout)) throw new UpdateError('PROXY');
    throw e instanceof UpdateError?e:new UpdateError(curlReason(e,signal));
  }
}

async function injectedOne(url,opts) {
  const {fetcher,limit,signal}=opts;
  // A test transport may ignore cancellation before a response exists.
  // Never race a file write against a retry on the same descriptor.
  const response=await Promise.race([
    fetcher(url,{signal,redirect:'manual',headers:{'User-Agent':'DexGraft-Updater'}}),
    new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new UpdateError('TIMEOUT')),{once:true}))
  ]);
  signal.throwIfAborted();
  requireUpdate(!response.redirected&&(!response.url||response.url===url),'REDIRECT');
  const code=response.status;
  requireUpdate(Number.isInteger(code)&&code>=100&&code<=599,'NETWORK');
  if(code!==200) {
    await response.body?.cancel?.();
    return {code,redirect:response.headers?.get('location')};
  }
  requireUpdate(!(Number(response.headers?.get('content-length'))>limit),'LIMIT');
  const body=response.body;
  const stream=body?.getReader?Readable.fromWeb(body,{signal}):body||[];
  return {code,body:await receive(stream,opts)};
}

async function request(url,opts) {
  for (let n=0;n<=2;n++) {
    opts.signal.throwIfAborted();
    const response=await (opts.fetcher?injectedOne:curlOne)(url,opts);
    if (response.code===200) {
      requireUpdate(response.body.length<=opts.limit,'LIMIT');
      return response.body;
    }
    if ([301,302,303,307,308].includes(response.code)) {
      requireUpdate(opts.asset&&n<2,'REDIRECT');
      url=redirectTarget(response.redirect);
      continue;
    }
    throw httpError(response.code);
  }
}

// Only the updater constructs the initial URLs. Downloads operate on public
// assets. No GitHub account, token, user data or local settings are sent.
export async function downloadBytes(url,{source,limit,total=0,asset=false,onProgress,destination}) {
  let sent=-1;
  const progress=total&&onProgress?received=>{
    if (received<=sent||received>total) return;
    sent=received;
    try {onProgress({received,total});} catch {}
  }:null;
  progress?.(0);
  for (let attempt=0;attempt<2;attempt++) {
    const controller=new AbortController();
    const signal=source.signal?AbortSignal.any([source.signal,controller.signal]):controller.signal;
    const timer=setTimeout(()=>controller.abort(),source.timeout||(total?45000:23000));
    const activity=()=>{if(total&&!signal.aborted)timer.refresh();};
    try {
      const bytes=await request(url,{fetcher:source.fetcher,limit,total,signal,progress,asset,activity,destination});
      signal.throwIfAborted();
      if (destination) requireUpdate(bytes.length===total&&bytes.sha256===destination.sha256,'DIGEST');
      if (bytes.length===total) progress?.(total);
      signal.throwIfAborted();
      return bytes;
    } catch(e) {
      if (source.signal?.aborted) throw new UpdateError('CANCELLED');
      const error=signal.aborted?new UpdateError('TIMEOUT'):e instanceof UpdateError?e:new UpdateError('NETWORK');
      if (attempt||!/^UPDATE_(NETWORK|CONNECT|DNS|TIMEOUT|HTTP_(408|500|502|503|504))$/.test(error.message)) throw error;
      try { await delay(source.retryMs??600,undefined,{signal:source.signal}); }
      catch { throw new UpdateError('CANCELLED'); }
    } finally {clearTimeout(timer);}
  }
}
