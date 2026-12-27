import {execFile,spawn} from 'node:child_process';
import {join} from 'node:path';
import {promisify} from 'node:util';

const sys=join(process.env.SystemRoot||'C:\\Windows','System32');
const run=promisify(execFile);
const powershell=join(sys,'WindowsPowerShell','v1.0','powershell.exe');
const resolver=[
  "$ErrorActionPreference='Stop'",
  '$u=[uri]$env:PT_UPDATE_DESTINATION',
  '$p=[Net.WebRequest]::GetSystemWebProxy().GetProxy($u)',
  "if($null -eq $p -or $p -eq $u){'DIRECT'}else{$p.AbsoluteUri}"
].join(';');

// These two programs run by absolute path. Do not forward the account,
// session directory, developer tokens or language/runtime configuration.
function selected(env,keys) {
  const result={};
  for (const key of keys) {
    const value=env[key];
    if (typeof value==='string' && value) result[key]=value;
  }
  return result;
}

export function resolverEnv(env) {
  return selected(env,['SystemRoot','WINDIR','TEMP','TMP']);
}

export function configuredProxy(env) {
  // The scheme of the destination selects the setting. A proxy chosen
  // explicitly for HTTPS (or by Windows) can itself use an HTTP URL.
  return env.https_proxy || env.HTTPS_PROXY || env.all_proxy || env.ALL_PROXY;
}

export function curlEnv(env,proxy) {
  const child=selected(env,['SystemRoot','WINDIR','CURL_CA_BUNDLE','SSL_CERT_FILE','SSL_CERT_DIR']);
  // curl handles bypass lists itself. Keep the existing lower-case precedence
  // and pass only the winning proxy, not every potential credential.
  if (env.no_proxy) child.no_proxy=env.no_proxy;
  else if (env.NO_PROXY) child.NO_PROXY=env.NO_PROXY;
  // Windows can report a generic SOCKS endpoint. Keep DNS on the proxy.
  if (proxy) child.HTTPS_PROXY=proxy.replace(/^socks:\/\//i,'socks5h://');
  return child;
}

// Resolve every destination separately, including each approved redirect.
// Only a positive DIRECT result can bypass a configured Windows proxy.
export async function resolveRoute(url,signal,{env=process.env,exec=run,platform='win32'}={}) {
  const proxy=configuredProxy(env);
  if (proxy || platform!=='win32') return curlEnv(env,proxy);
  const {stdout}=await exec(powershell,['-NoProfile','-NonInteractive','-NoLogo','-Command',resolver],
    {windowsHide:true,encoding:'utf8',env:{...resolverEnv(env),PT_UPDATE_DESTINATION:url},
     timeout:5000,maxBuffer:4096,signal});
  if (stdout.trim()==='DIRECT') return curlEnv(env);
  const p=new URL(stdout.trim());
  if (!['http:','https:','socks:','socks5:','socks5h:'].includes(p.protocol)||!p.hostname||
      p.username||p.password||p.search||p.hash||(p.pathname&&p.pathname!=='/')) throw Error('PROXY');
  return curlEnv(env,p.protocol+'//'+p.host);
}

const curl=join(sys,'curl.exe');
const standard=['-q','--silent','--globoff','--proto','=https','--max-redirs','0'];

// A pipe gives the updater backpressure and keeps the destination handle
// private. Never let curl reopen or truncate a pathname supplied on disk.
export function streamCurl(url,{env,signal,limit,options,writeOut}) {
  return spawn(curl,[...standard,'--speed-limit','1','--speed-time','30',
    '--max-filesize',String(limit),...options,'--output','-','--write-out','%{stderr}'+writeOut,url],
    {windowsHide:true,stdio:['ignore','pipe','pipe'],signal,env});
}

export function runCurl(url,{env,signal,exec=run,limit,seconds,options,writeOut,extraBytes,
    encoding='buffer',timeout=seconds*1000+1000}) {
  return exec(curl,[...standard,
    '--max-time',String(seconds),'--max-filesize',String(limit),...options,'--write-out',writeOut,url],
    {windowsHide:true,encoding,signal,maxBuffer:limit+extraBytes,timeout,env});
}

export function curlReason({code,killed},signal) {
  if (signal?.aborted || killed) return 'TIMEOUT';
  return ({5:'PROXY',6:'DNS',7:'CONNECT',28:'TIMEOUT',35:'TLS',51:'TLS',60:'TLS',
    63:'LIMIT',67:'PROXY',77:'TLS',97:'PROXY',ERR_CHILD_PROCESS_STDIO_MAXBUFFER:'LIMIT'})[code]||'NETWORK';
}
