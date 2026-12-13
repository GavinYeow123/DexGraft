import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {lstat, readFile, rename, unlink, writeFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {configuredProxy,curlEnv,resolverEnv} from './network-env.mjs';

// The updater only knows two public documents. Never pass model IDs, logs,
// account data or renderer-provided URLs to the download process.
const urls={
  price:'https://developers.openai.com/api/docs/pricing.md',
  fx:'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml'
};
const files={price:'price-book.json',fx:'price-fx.json'};
const day=86400000, threshold=272000;
const run=promisify(execFile);
const system32=join(process.env.SystemRoot || 'C:\\Windows','System32');
const manualDelay=5000;
// Windows PowerShell uses the current user's Internet Options, including
// per-host exclusions. Resolve the fixed destination again on each update.
async function windowsProxy(url,exec,signal,env) {
  const script=[
    "$ErrorActionPreference='Stop'",
    "$u=[uri]'"+url+"'",
    '$p=[Net.WebRequest]::GetSystemWebProxy().GetProxy($u)',
    "if($p -eq $u){'DIRECT'}else{$p.AbsoluteUri}"
  ].join(';');
  try {
    const {stdout}=await exec(join(system32,'WindowsPowerShell','v1.0','powershell.exe'),
      ['-NoLogo','-NoProfile','-NonInteractive','-Command',script],
      {windowsHide:true,encoding:'utf8',timeout:5000,maxBuffer:4096,signal,env:resolverEnv(env)});
    if (stdout.trim()==='DIRECT') return '';
    const p=new URL(stdout.trim());
    if (!['http:','https:','socks5:','socks5h:'].includes(p.protocol) || !p.hostname ||
        p.username || p.password || p.search || p.hash || (p.pathname && p.pathname!=='/')) throw Error();
    return p.protocol+'//'+p.host;
  } catch { throw Error('PRICE_PROXY'); }
}
function curlFailure(code,stdout,killed) {
  const [,status,tunnel]=/\n(\d{3}) (\d{3})$/.exec(stdout||'')||[];
  const denied=[status,tunnel].find(v=>/^[3-5]\d\d$/.test(v));
  if (denied) return Error('PRICE_HTTP_'+denied);
  const reason=killed?'TIMEOUT':({5:'PROXY',6:'DNS',7:'CONNECT',28:'TIMEOUT',35:'TLS',
    51:'TLS',60:'TLS',63:'LIMIT',77:'TLS',97:'PROXY',ERR_CHILD_PROCESS_STDIO_MAXBUFFER:'LIMIT'})[code];
  return Error('PRICE_'+(reason||'NETWORK'));
}
export function createDownloader({env=process.env,platform=process.platform,exec=run}={}) {
  return async (kind,signal)=>{
    if (!Object.hasOwn(urls,kind)) throw Error('PRICE_FORMAT');
    const url=urls[kind];
    // curl honors NO_PROXY itself. Never put proxy credentials on the command
    // line, mutate the parent environment or retry a configured proxy directly.
    let proxy=configuredProxy(env);
    if (!proxy && platform==='win32') proxy=await windowsProxy(url,exec,signal,env);
    const child=curlEnv(env,proxy);
    const limit=kind==='price'?512*1024:32*1024;
    let stdout;
    try {
      ({stdout}=await exec(join(system32,'curl.exe'),['-q','--silent','--fail','--proto','=https',
        '--max-redirs','0','--max-time','10','--max-filesize',String(limit),
        '--write-out','\n%{http_code} %{http_connect}',url],
        {windowsHide:true,encoding:'utf8',timeout:12000,maxBuffer:limit+32,signal,env:child}));
    } catch (e) {throw curlFailure(e.code,e.stdout,e.killed);}
    if (!/\n200 \d{3}$/.test(stdout)) throw curlFailure(0,stdout);
    return stdout.slice(0,-8);
  };
}
const download=createDownloader();

// OpenAI Standard, USD per 1M text tokens. The tuple order follows pricing.md:
// input, output, cached read, 30-minute write, then the same four for long context.
const snapshot=[
  ['gpt-6.3-astra',8,40,0.4,10,16,60,0.8,20],
  ['gpt-6.2-sol',2,10,0.1,2.5,4,15,0.2,5],
  ['gpt-6.1-terra',1,5,0.05,1.25,2,7.5,0.1,2.5],
  ['gpt-6-luna',0.1,0.5,0.01,0.125,0.2,0.75,0.02,0.25],
  ['gpt-6.2-astra',8,40,0.4,10,16,60,0.8,20],
  ['gpt-6-astra',10,50,1,12.5,20,75,2,25],
  ['gpt-6.1-sol',2,10,0.1,2.5,4,15,0.2,5],
  ['gpt-6-sol',2,10,0.2,2.5,4,15,0.4,5],
  ['gpt-5.6-sol',5,30,0.5,6.25,10,45,1,12.5],
  ['gpt-5.6-terra',2,12,0.2,2.5,4,18,0.4,5],
  ['gpt-5.6-luna',0.2,1.2,0.02,0.25,0.4,1.8,0.04,0.5],
  ['gpt-5.5',5,30,0.5,null,10,45,1,null],
  ['gpt-5.5-pro',30,180,null,null,60,270,null,null],
  ['gpt-5.4',2.5,15,0.25,null,5,22.5,0.5,null],
  ['gpt-5.4-pro',30,180,null,null,60,270,null,null],
  ['gpt-5.4-mini',0.75,4.5,0.075,null],
  ['gpt-5.4-nano',0.2,1.25,0.02,null],
  ['gpt-5.2',1.75,14,0.175,null],
  ['gpt-5.2-pro',21,168,null,null],
  ['gpt-5.1',1.25,10,0.125,null],
  ['gpt-4.1',2,8,0.5,null],
  ['gpt-4.1-mini',0.4,1.6,0.1,null],
  ['gpt-4o',2.5,10,1.25,null],
  ['gpt-4o-mini',0.15,0.6,0.075,null],
  ['gpt-5.3-codex',1.75,14,0.175,null]
];

function check(ok) {if (!ok) throw Error('PRICE_FORMAT');}
const positive=n=>Number.isFinite(n) && n>0 && n<10000;
function tier(input,output,cached,write) {
  check(positive(input) && positive(output) &&
    (cached===null || positive(cached) && cached<=input) &&
    (write===null || positive(write) && write>=input));
  return Object.freeze({input,cached,write,output});
}
function book(rows) {
  // Reject an empty, truncated or misidentified table instead of replacing
  // yesterday's cache with a few apparently valid cells from another section.
  check(Array.isArray(rows) && rows.length>=snapshot.length*0.75 && rows.length<=256);
  const rates={};
  for (const row of rows) {
    check(Array.isArray(row) && (row.length===5 || row.length===9));
    const [name,...values]=row;
    check(typeof name==='string' && /^(?:gpt-|o(?=\d))[a-z0-9.-]{1,44}$/.test(name) && !Object.hasOwn(rates,name));
    const known=snapshot.find(r=>r[0]===name);
    check(!known || known.length===row.length);
    rates[name]=Object.freeze({short:tier(...values),long:values.length===8?tier(...values.slice(4)):null});
  }
  check(rows.some(r=>r.length===9) && rows.some(r=>r.length===5 && !r[0].includes('-codex')) &&
    rows.some(r=>r.length===5 && /-codex(?:-|$)/.test(r[0])));
  return Object.freeze(rates);
}
export const bundled=Object.freeze({
  rates:book(snapshot),threshold,date:'2026-12-13',source:'builtin',
  fx:7.2284/1.0820,fxDate:'2026-12-11',fxSource:'builtin',priceError:false,fxError:false
});

function dollars(s) {
  if (s==='-') return null;
  check(/^\$\d+(?:\.\d+)?$/.test(s));
  return Number(s.slice(1));
}
const labels=['input','output','cached input','30m write','12h write'];
const contexts=['short','long'].flatMap(context=>labels.map(x=>context+' context '+x));
function priceRows(text) {
  // Delimit each table by its heading and verify every column. Fast, Batch,
  // image, audio and 12-hour rates may contain the same model names.
  const lines=text.toLowerCase().split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const main=lines.indexOf('### standard pricing data');
  const special=lines.indexOf('specialized models');
  const group=lines.indexOf('### grouped pricing table data',special);
  check(main>0 && lines[main-1]==='standard' && lines[main-2]==='prices per 1m tokens.' &&
    special>main && group>special && lines[group-1]==='standard' &&
    lines.includes('short context: ≤272k input tokens. long context: >272k input tokens.'));
  const rows=[];
  const cells=line=>{
    check(line?.startsWith('|') && line.endsWith('|'));
    return line.slice(1,-1).split('|').map(x=>x.trim());
  };
  // Only prose notes may follow the table before the next speed section.
  // A broken leading/trailing pipe must not look like a successful short table.
  function endOfStandard(end,heading) {
    const next=lines.indexOf('fast',end);
    check(next>=end && lines[next+1]===heading &&
      lines.slice(end,next).every(line=>!/[|$]/.test(line) && !line.startsWith('#')));
  }
  function table(start,head,convert) {
    const expected=head.join('|');
    const divider=cells(lines[start+1]);
    check(cells(lines[start]).join('|')===expected && divider.length===head.length &&
      divider.every(x=>/^:?-{3,}:?$/.test(x)));
    let i=start+2;
    while (lines[i]?.startsWith('|') && lines[i].endsWith('|')) {
      const fields=cells(lines[i]);
      if (fields[0]==='model') break;
      check(fields.length===head.length && fields.every(Boolean));
      convert(fields);
      i++;
    }
    check(i>start+2);
    return i;
  }
  const flat=table(main+1,['model',...contexts],([model,...values])=>{
    const v=values.map(dollars);
    rows.push([model.replace(/ \(<272k context length\)$/,''),...v.slice(0,4),...v.slice(5,9)]);
  });
  const end=table(flat,['model',...labels.slice(0,3)],([model,...values])=>rows.push([model,...values.map(dollars),null]));
  endOfStandard(end,'### fast pricing data');
  const count=rows.length;
  const groupedEnd=table(group+1,['category','model',...labels],([category,model,...values])=>{
    if (category!=='codex') return;
    check(/-codex(?:-|$)/.test(model));
    rows.push([model,...values.map(dollars).slice(0,4)]);
  });
  check(rows.length>count);
  endOfStandard(groupedEnd,'### grouped pricing table data');
  return rows;
}

function exchange(text) {
  // ECB quotes both currencies per euro on the same observation date.
  const dates=[...text.matchAll(/<Cube\s+time=['"](\d{4}-\d\d-\d\d)['"]\s*>/g)];
  check(dates.length===1 && text.includes('European Central Bank'));
  const rates={};
  for (const [,code,s] of text.matchAll(/<Cube\s+currency=['"](USD|CNY)['"]\s+rate=['"](\d+(?:\.\d+)?)['"]\s*\/>/g)) {
    check(!Object.hasOwn(rates,code) && positive(+s));
    rates[code]=+s;
  }
  return {fx:rates.CNY/rates.USD,fxDate:dates[0][1]};
}
const localDate=ms=>new Date(ms-new Date(ms).getTimezoneOffset()*60000).toISOString().slice(0,10);
function validated(kind,value,now,live) {
  check(value?.v===1 && Number.isSafeInteger(value.at) && value.at>0 && value.at<=now);
  check(Object.keys(value).length===4);
  const source=live?'live':'cache';
  if (kind==='price') {
    const date=localDate(value.at);
    check(date>=bundled.date && value.threshold===threshold);
    return {rates:book(value.rows),date,source,priceError:false,priceAt:value.at,priceIssue:null};
  }
  const {fx,fxDate}=value;
  check(Number.isFinite(fx) && fx>2 && fx<20 &&
    typeof fxDate==='string' && /^\d{4}-\d\d-\d\d$/.test(fxDate) && fxDate>=bundled.fxDate &&
    fxDate<=localDate(value.at) && new Date(fxDate).toISOString().slice(0,10)===fxDate);
  return {fx,fxDate,fxSource:source,fxError:false,fxAt:value.at,fxIssue:null};
}

// The two local caches contain only normalized values. A checksum detects
// accidental edits (including a deleted row that still leaves valid JSON).
function encode(value) {
  const sha256=createHash('sha256').update(JSON.stringify(value)).digest('hex');
  return JSON.stringify({...value,sha256});
}
async function store(file,value) {
  const tmp=file+'.'+randomUUID()+'.tmp';
  const body=encode(value);
  check(Buffer.byteLength(body)<=65536);
  await writeFile(tmp,body,{flag:'wx',mode:0o600});
  try {await rename(tmp,file);}
  catch (e) {await unlink(tmp).catch(()=>{});throw e;}
}
export class PriceFeed {
  current=bundled;
  jobs=new Map();
  refreshed={};
  attempted={};
  constructor(dir,{get=download,clock=Date.now}={}) {
    this.dir=dir;
    this.get=get;
    this.clock=clock;
  }
  get pending() {return this.jobs.size>0;}
  async load() {
    await Promise.all(Object.keys(files).map(async kind=>{
      try {
        const file=join(this.dir,files[kind]),stat=await lstat(file);
        check(stat.isFile() && !stat.isSymbolicLink() && stat.nlink===1 && stat.size<=65536);
        const raw=await readFile(file);
        check(raw.length<=65536);
        const {sha256,...value}=JSON.parse(raw.toString('utf8'));
        check(typeof sha256==='string' && raw.equals(Buffer.from(encode(value))));
        const fields=validated(kind,value,this.clock(),false);
        if (this.refreshed[kind]>=value.at) return;
        this.current={...this.current,...fields};
        this.refreshed[kind]=value.at;
      } catch { /* A missing or invalid cache cannot block the adapter. */ }
    }));
    return this.current;
  }
  async refresh({force=false,currency='CNY',signal}={}) {
    const jobs=currency==='USD'?['price']:['price','fx'];
    if (!signal?.aborted) await Promise.all(jobs.map(kind=>this.start(kind,force,signal)));
    return this.current;
  }
  retryAt(currency) {
    const last=Math.max(this.attempted.price||0,currency==='USD'?0:this.attempted.fx||0);
    return last?last+manualDelay:0;
  }
  start(kind,force,signal) {
    if (this.jobs.has(kind)) return this.jobs.get(kind);
    const now=this.clock();
    if (!force && now-this.refreshed[kind]<day || now-this.attempted[kind]<(force?manualDelay:300000)) return;
    this.attempted[kind]=now;
    const job=this.update(kind,signal).finally(()=>this.jobs.delete(kind));
    this.jobs.set(kind,job);
    return job;
  }
  async update(kind,signal) {
    try {
      const text=await this.get(kind,signal);
      signal?.throwIfAborted();
      const at=this.clock();
      const value={v:1,at,...(kind==='price'?{threshold,rows:priceRows(text)}:exchange(text))};
      const fields=validated(kind,value,at,true);
      if (kind==='fx') check(fields.fxDate>=this.current.fxDate);
      this.current={...this.current,...fields};
      this.refreshed[kind]=at;
      // An unavailable cache directory does not invalidate a good live quote.
      if (this.dir) await store(join(this.dir,files[kind]),value).catch(()=>{});
    } catch (e) {
      if (signal?.aborted) delete this.attempted[kind];
      else {
        const issue=/^PRICE_(HTTP_[3-5]\d\d|TIMEOUT|DNS|CONNECT|PROXY|TLS|LIMIT|FORMAT|NETWORK)$/.exec(e?.message)?.[1];
        this.current={...this.current,[kind+'Error']:true,[kind+'Issue']:issue||'NETWORK'};
      }
    }
  }
}
