import {execFile} from 'node:child_process';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {requireUpdate,UpdateError} from './update-package.mjs';
import {configuredProxy,curlEnv,resolverEnv} from './network-env.mjs';

const sys=join(process.env.SystemRoot||'C:\\Windows','System32');
const run=promisify(execFile);
const powershell=join(sys,'WindowsPowerShell','v1.0','powershell.exe');
const resolver=[
  "$ErrorActionPreference='Stop'",
  '$u=[uri]$env:PT_UPDATE_DESTINATION',
  '$p=[Net.WebRequest]::GetSystemWebProxy().GetProxy($u)',
  "if($null -eq $p -or $p -eq $u){'DIRECT'}else{$p.AbsoluteUri}"
].join(';');

// Follow per-host Internet Options rules, including bypass lists. A failing
// proxy must never be silently bypassed. No addresses go to client status.
export async function route(url,signal,env=process.env,exec=run) {
  let proxy=configuredProxy(env);
  if (!proxy) {
    try {
      const {stdout}=await exec(powershell,['-NoProfile','-NonInteractive','-NoLogo','-Command',resolver],
        {windowsHide:true,encoding:'utf8',env:{...resolverEnv(env),PT_UPDATE_DESTINATION:url},timeout:5000,maxBuffer:4096,signal});
      if (stdout.trim()==='DIRECT') return curlEnv(env);
      const p=new URL(stdout.trim());
      if (!['http:','https:','socks5:','socks5h:'].includes(p.protocol)||!p.hostname||
          p.username||p.password||p.search||p.hash||(p.pathname&&p.pathname!=='/')) throw Error();
      proxy=p.protocol+'//'+p.host;
    } catch { throw new UpdateError('PROXY'); }
  }
  return curlEnv(env,proxy);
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
async function curlOne(url,{limit,total,signal,progress}) {
  const env=await route(url,signal);
  const ceiling=Math.max(limit,16*1024);
  // CURLOPT_FOLLOWLOCATION is deliberately off. Validate each destination and
  // rerun proxy resolution before each hop, including GitHub release storage.
  const args=['-q','--silent','--globoff','--proto','=https','--max-redirs','0',
    '--connect-timeout','10','--max-time',total?'45':'15','--max-filesize',String(ceiling),
    '--user-agent','Codex-Powertools-Updater','--write-out',marker+'%{http_code} %{http_connect} %{redirect_url}',url];
  let output;
  try {
    const task=run(join(sys,'curl.exe'),args,{windowsHide:true,encoding:'buffer',signal,
      maxBuffer:ceiling+16384,timeout:total?46000:16000,env});
    let seen=0;
    if (progress) task.child.stdout.on('data',chunk=>{
      seen+=chunk.length;
      if (seen<total) progress(seen);
    });
    ({stdout:output}=await task);
  } catch (e) {
    const code=({5:'PROXY',6:'DNS',7:'CONNECT',28:'TIMEOUT',35:'TLS',51:'TLS',60:'TLS',
      63:'LIMIT',77:'TLS',97:'PROXY',ERR_CHILD_PROCESS_STDIO_MAXBUFFER:'LIMIT'})[e.code];
    throw new UpdateError(signal.aborted||e.killed?'TIMEOUT':code||'NETWORK');
  }
  const pos=output.lastIndexOf(trailer);
  requireUpdate(pos>=0,'NETWORK');
  const info=/^(\d{3}) (\d{3}) (.*)$/.exec(output.subarray(pos+trailer.length).toString('utf8'));
  requireUpdate(info,'NETWORK');
  return {code:Number(info[1]),redirect:info[3],body:output.subarray(0,pos)};
}
async function injectedOne(url,{fetcher,limit,signal,progress}) {
  const response=await fetcher(url,{signal,redirect:'manual',headers:{'User-Agent':'Codex-Powertools-Updater'}});
  requireUpdate(!response.redirected&&(!response.url||response.url===url),'REDIRECT');
  const code=response.status;
  requireUpdate(Number.isInteger(code)&&code>=100&&code<=599,'NETWORK');
  if(code!==200) {
    await response.body?.cancel?.();
    return {code,redirect:response.headers?.get('location')};
  }
  requireUpdate(!(Number(response.headers?.get('content-length'))>limit),'LIMIT');
  const chunks=[];
  let size=0;
  for await(const chunk of response.body||[]) {
    signal.throwIfAborted();
    size+=chunk.length;
    requireUpdate(size<=limit,'LIMIT');
    chunks.push(chunk);
    progress?.(size);
  }
  return {code,body:Buffer.concat(chunks)};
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
export async function downloadBytes(url,{source,limit,total=0,asset=false,onProgress}) {
  let sent=-1;
  const progress=total&&onProgress?received=>{
    if (received<=sent||received>total) return;
    sent=received;
    try {onProgress({received,total});} catch {}
  }:null;
  progress?.(0);
  for (let attempt=0;attempt<2;attempt++) {
    const controller=new AbortController();
    const {signal}=controller;
    const timer=setTimeout(()=>controller.abort(),source.timeout||(total?55000:23000));
    try {
      const bytes=await Promise.race([
        request(url,{fetcher:source.fetcher,limit,total,signal,progress,asset}),
        new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new UpdateError('TIMEOUT')),{once:true}))
      ]);
      if (bytes.length===total) progress?.(total);
      return bytes;
    } catch(e) {
      const error=signal.aborted?new UpdateError('TIMEOUT'):e instanceof UpdateError?e:new UpdateError('NETWORK');
      if (attempt||!/^UPDATE_(NETWORK|CONNECT|DNS|TIMEOUT|HTTP_(408|500|502|503|504))$/.test(error.message)) throw error;
      await delay(source.retryMs??600);
    } finally {clearTimeout(timer);}
  }
}
