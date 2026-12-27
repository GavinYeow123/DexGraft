import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,readdir,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {PriceFeed,bundled,createDownloader} from '../src/price-feed.mjs';

const day=86400000, clock=()=>+new Date(2026,11,28,16);
const quote=date=>'<gesmes:name>European Central Bank</gesmes:name><Cube time="'+date+'">'+
  "<Cube currency='USD' rate='1.2500'/><Cube currency='CNY' rate='8.7500'/></Cube>";
const fx=quote('2026-12-14');
const table=(header,body)=>['| '+header+' |','| '+header.split('|').map(()=>'---').join(' | ')+' |',body].join('\n');
const headers='Model | Short context input | Short context output | Short context cached input | Short context 30m write | Short context 12h write | Long context input | Long context output | Long context cached input | Long context 30m write | Long context 12h write';
const rows=Array.from({length:18},(_,i)=>
  '| gpt-test-'+i+' | $9 | $42 | $0.20 | $11 | $23 | $15 | $63 | $0.60 | $21 | $43 |').join('\n');
const codex='Category | Model | Input | Output | Cached input | 30m write | 12h write';
const price=[
  'Prices per 1M tokens.','Standard','### Standard pricing data',
  table(headers,rows),
  table('Model | Input | Output | Cached input','| gpt-test-pro | $12 | $20 | - |\n| gpt-4.1-mini | $0.4 | $1.6 | $0.1 |\n| gpt-4o | $2.5 | $10 | $1.25 |'),
  'Fast','### Fast pricing data',table(headers,rows.replace('$9','$90')),
  'Short context: ≤272K input tokens. Long context: >272K input tokens.',
  'Specialized models','Speed','Prices per 1M tokens.','Standard','### Grouped Pricing Table data',
  table(codex,'| Search | gpt-test-0 | $42 | $50 | $1 | - | - |\n| Codex | gpt-test-codex | $2 | $10 | $0.5 | - | - |'),
  'Fast','### Grouped Pricing Table data',table(codex,'| Codex | gpt-test-codex | $4 | $20 | $1 | - | - |')
].join('\n\n');
async function folder(t) {
  const dir=await mkdtemp(join(tmpdir(),'pt-prices-'));
  t.after(async()=>{
    for (const file of await readdir(dir)) await unlink(join(dir,file));
    await rmdir(dir);
  });
  return dir;
}

test('snapshot is available before load and both public feeds are optional',async()=>{
  const feed=new PriceFeed(null,{get:async()=>{throw Error('offline');},clock});
  assert.equal(feed.current,bundled);
  assert.deepEqual(bundled.rates['gpt-6.3-astra'].long,{input:16,output:60,cached:0.8,write:20});
  assert.equal(bundled.rates['gpt-5.3-codex'].short.input,1.75);
  assert.equal(bundled.rates['gpt-5.4-mini'].long,null);
  assert.equal(bundled.fx,7.2284/1.082);
  const value=await feed.refresh();
  assert.deepEqual(value,{...bundled,priceError:true,fxError:true,priceIssue:'NETWORK',fxIssue:'NETWORK'});
  assert.equal(feed.pending,false);
});

test('strict Standard parser handles long rates, missing cells, Codex and ignores other speeds',async t=>{
  const dir=await folder(t), feed=new PriceFeed(dir,{clock,get:k=>({price,fx})[k]});
  const old=await feed.load();
  const value=await feed.refresh();
  assert.notEqual(value,old);
  assert.equal(value.source,'live');
  assert.equal(value.fxSource,'live');
  assert.equal(value.fx,7);
  assert.equal(value.threshold,272000);
  assert.equal(value.date,'2026-12-28');
  assert.equal(value.fxDate,'2026-12-14');
  assert.deepEqual(value.rates['gpt-test-0'],{short:{input:9,output:42,cached:0.2,write:11},
    long:{input:15,output:63,cached:0.6,write:21}});
  assert.deepEqual(value.rates['gpt-test-pro'],{short:{input:12,output:20,cached:null,write:null},long:null});
  assert.equal(value.rates['gpt-test-codex'].short.input,2);
  assert.deepEqual((await readdir(dir)).sort(),['price-book.json','price-fx.json']);
  const reader=new PriceFeed(dir,{clock,get:()=>{throw Error('cache should suffice');}});
  const saved=await reader.load();
  assert.deepEqual(saved,{...value,source:'cache',fxSource:'cache'});
  assert.equal(await reader.refresh(),saved);
});

test('current Standard table supplements omitted models on refresh and cache load without writing fallback prices',async t=>{
  const dir=await folder(t);
  const first='| Cyber — Trusted Access: [Daybreak](https://openai.com/daybreak/) | gpt-6.2-cyber (short context) | $41 | $201 | $2 | $51 | $100 |';
  const second=first.replace('short','long').replace('$41','$82').replace('$51','$102');
  const codex='| Codex | gpt-5.2-codex | $1.8 | $14 | $0.18 | - | - |';
  const body=price.replace('| Codex |',[first,second,codex,'| Codex |'].join('\n'));
  const feed=new PriceFeed(dir,{clock,get:()=>body});
  const live=await feed.refresh({currency:'USD'});
  assert.equal(live.source,'live');
  const cache=await new PriceFeed(dir,{clock}).load();
  assert.equal(cache.source,'cache');
  for (const {rates} of [live,cache]) {
    assert.equal(rates['gpt-6.2-cyber'].long.input,82);
    assert.equal(rates['gpt-6.2-cyber'].short.output,201);
    assert.equal(rates['gpt-5.2-codex'].short.input,1.8);
    assert.equal(rates['gpt-5.2-codex'].builtin,undefined);
    for(const id of ['gpt-5.1-codex-mini','gpt-6.3-astra','gpt-6.1-terra','gpt-6-rosalind'])
      assert.deepEqual(rates[id],{...bundled.rates[id],builtin:bundled.date});
  }
  const file=await readFile(join(dir,'price-book.json'),'utf8');
  assert.doesNotMatch(file,/builtin|gpt-6.3-astra|gpt-6-rosalind/);
  for (const text of [body.replace(second,''),body.replace(first,second),body.replace('$82','$0'),
    body.replace('Cyber — Trusted Access','Search'),body.replace(rows,rows.split('\n').slice(0,13).join('\n'))]) {
    const invalid=await new PriceFeed(null,{clock,get:()=>text}).refresh({currency:'USD'});
    assert.equal(invalid.priceIssue,'FORMAT');
  }
});

test('flagship pricing intro replaces the footnote without changing threshold or service tier',async()=>{
  const intro='For models and service tiers with **Long** rates, use **Short** for requests with up to 272,000 input tokens, including cached input. '+
    'Above 272,000 input tokens, Long rates apply to all input and output tokens in that request.';
  const body=price.replace(/^Short context: .*$/m,'');
  const current=[intro,'Speed',body].join('\r\n\r\n');
  const refresh=text=>new PriceFeed(null,{clock,get:()=>text}).refresh({currency:'USD'});
  for(const text of [current,current.replaceAll('**',''),intro+'\n'+price]) {
    const v=await refresh(text);
    assert.equal(v.source,'live');
    assert.equal(v.rates['gpt-test-0'].short.input,9);
    assert.equal(v.rates['gpt-test-0'].long.input,15);
    assert.equal(v.rates['gpt-test-codex'].short.input,2);
  }
  for(const text of [body,body+'\n'+intro,current.replace('272,000','256,000'),
    current.replace('Above 272,000','Above 273,000'),current.replace('including cached','excluding cached'),
    current.replace('up to','less than'),intro+'\n'+price.replace('≤272K','≤512K')]) {
    assert.equal((await refresh(text)).priceIssue,'FORMAT');
  }
});

test('prices and exchange rates have separate TTLs, USD skips exchange, manual refresh has a short cooldown',async()=>{
  let now=clock();
  const calls=[];
  const feed=new PriceFeed(null,{clock:()=>now,get:kind=>{calls.push(kind);return {price,fx}[kind];}});
  await feed.refresh({currency:'USD'});
  assert.deepEqual(calls,['price']);
  assert.equal(feed.current.fxSource,'builtin');
  now+=day/2;
  await feed.refresh();
  assert.deepEqual(calls,['price','fx']);
  now+=day/2;
  await feed.refresh();
  assert.deepEqual(calls,['price','fx','price']);
  now+=6000;
  await feed.refresh({force:true});
  await feed.refresh({force:true});
  assert.deepEqual(calls,['price','fx','price','price','fx']);
});

test('failed updates preserve last valid numbers and files, retry after five minutes, recover independently',async t=>{
  const dir=await folder(t),data={price,fx};
  let now=clock();
  const calls=[];
  const feed=new PriceFeed(dir,{clock:()=>now,get:kind=>{calls.push(kind);return data[kind];}});
  const old=await feed.refresh();
  now+=day;
  data.price=price.replace('### Standard pricing data','### Fast pricing data');
  data.fx=quote('2026-12-12');
  assert.deepEqual(await feed.refresh(),{...old,priceError:true,fxError:true,priceIssue:'FORMAT',fxIssue:'FORMAT'});
  const reader=new PriceFeed(dir,{clock:()=>now});
  assert.deepEqual(await reader.load(),{...old,source:'cache',fxSource:'cache'});
  data.price=price.replace('$9','$8');
  now+=299999;
  await feed.refresh();
  assert.equal(calls.length,4);
  now++;
  const value=await feed.refresh();
  assert.equal(value.priceError,false);
  assert.equal(value.priceIssue,null);
  assert.equal(value.priceAt,now);
  assert.equal(value.fxAt,old.fxAt);
  assert.equal(value.fxError,true);
  assert.equal(value.rates['gpt-test-0'].short.input,8);
  assert.equal(value.fxDate,old.fxDate);
});

test('reject partial, reordered, malformed, duplicate and unrecognized data',async()=>{
  for(const malformed of [
    price.replace('Short context input','Short context output'),
    price.replace('≤272K','≤512K'),
    price.replace('gpt-test-0','gpt-test-1'),
    price.replace('gpt-test-0','__proto__'),
    price.replace('$9','-'),
    price.replace('$9','$0.01'),
    price.replace('$9','$-10'),
    price.replace('$9','$9 USD'),
    price.slice(0,price.indexOf('Fast')),
    price.replace(rows,rows.split('\n')[0]),
    '<h1>Unauthorized</h1>'
  ]) {
    const feed=new PriceFeed(null,{clock,get:k=>k==='price'?malformed:fx});
    assert.deepEqual(await feed.refresh({currency:'USD'}),{...bundled,priceError:true,priceIssue:'FORMAT'});
  }
  for(const malformed of [fx.replace("rate='1.2500'","rate='0'"),fx.replace('USD','EUR'),fx+fx,
    fx.replace('CNY','USD'),quote('2026-12-29'),quote('2026-12-00')]) {
    const feed=new PriceFeed(null,{clock,get:k=>k==='price'?price:malformed});
    const data=await feed.refresh();
    assert.equal(data.fxError,true);
    assert.equal(data.fxSource,'builtin');
    assert.equal(data.source,'live');
  }
});

test('truncated Standard sections and missing Codex rows leave the previous cache intact',async t=>{
  const dir=await folder(t),file=join(dir,'price-book.json');
  let now=clock(),text=price;
  const feed=new PriceFeed(dir,{clock:()=>now,get:()=>text});
  const usd={currency:'USD'};
  const good=await feed.refresh(usd), saved=await readFile(file);
  assert.equal(good.source,'live');
  for (text of [
    price.slice(0,price.indexOf('\n| Codex |')),
    price.slice(0,price.indexOf('\n\nFast\n\n### Grouped')),
    price.replace(/^\| Codex .*$/m,''),
    price.replace('| Codex |','| Search |'),
    price.replace('| gpt-4.1-mini |','gpt-4.1-mini |'),
    price.replace('$1.25 |','$1.25'),
    price.replace('| --- | --- |','| --- |'),
    price.replace('### Fast pricing data','### Flex pricing data')
  ]) {
    now+=day;
    assert.deepEqual(await feed.refresh(usd),{...good,priceError:true,priceIssue:'FORMAT'});
    assert.deepEqual(await readFile(file),saved);
  }
});

test('reject changed, malformed or oversized local caches before projection',async t=>{
  const dir=await folder(t), feed=new PriceFeed(dir,{clock,get:k=>({price,fx})[k]});
  await feed.refresh();
  const file=join(dir,'price-book.json');
  const {sha256,...raw}=JSON.parse(await readFile(file,'utf8'));
  const sign=value=>({...value,sha256:createHash('sha256').update(JSON.stringify(value)).digest('hex')});
  for(const malformed of [
    raw,
    {...raw,rows:raw.rows.slice(1),sha256},
    sign({...raw,private:'NEVER_PROJECT'}),
    sign({...raw,rows:raw.rows.slice(0,-1)}),
    sign({...raw,rows:[...raw.rows,['gpt-6.3-astra',8,40,0.4,10]]}),
    sign({...raw,rows:[...raw.rows,['gpt-untrusted','bad',40,0.4,10]]})
  ]) {
    await writeFile(file,JSON.stringify(malformed));
    const loaded=await new PriceFeed(dir,{clock}).load();
    assert.doesNotMatch(JSON.stringify(loaded),/NEVER_PROJECT/);
    assert.equal(loaded.source,'builtin');
    assert.equal(loaded.fxSource,'cache');
  }
  await writeFile(join(dir,'price-fx.json'),' '.repeat(65537));
  assert.equal(await new PriceFeed(dir,{clock}).load(),bundled);
});

test('overlapping updates coalesce by source, aborted requests never publish or poison retry',async()=>{
  const calls=[];
  const ctrl=new AbortController();
  const feed=new PriceFeed(null,{clock,get:async kind=>{calls.push(kind);return {price,fx}[kind];}});
  const a=feed.refresh({signal:ctrl.signal,currency:'USD'}), b=feed.refresh({signal:ctrl.signal});
  assert.equal(feed.pending,true);
  ctrl.abort();
  await Promise.all([a,b]);
  assert.equal(feed.current,bundled);
  assert.equal(feed.pending,false);
  await feed.refresh({signal:ctrl.signal});
  assert.deepEqual(calls,['price','fx']);
  await feed.refresh();
  assert.deepEqual(calls,['price','fx','price','fx']);
  assert.equal(feed.current.fxSource,'live');
});

test('Windows route is per destination, refreshes on demand and never enters curl arguments',async()=>{
  const env=Object.freeze({NO_PROXY:'example.invalid',HTTP_PROXY:'http://ignored.invalid:3128'});
  const routes=['http://127.0.0.1:12345/','DIRECT','http://localhost:23456/'];
  const sent=[];
  const get=createDownloader({env,platform:'win32',exec:async(file,args,opt)=>{
    assert.equal(opt.windowsHide,true);
    if (file.endsWith('powershell.exe')) {
      assert(args.includes('-NoProfile') && args.includes('-NonInteractive'));
      assert.match(args.at(-1),/GetSystemWebProxy/);
      assert.equal(new URL(opt.env.PT_UPDATE_DESTINATION).hostname,sent.length===1?'www.ecb.europa.eu':'developers.openai.com');
      return {stdout:routes.shift()+'\r\n'};
    }
    assert(file.endsWith('curl.exe'));
    assert.equal(args[0],'-q');
    assert(!args.includes('--location') && !args.includes('-k'));
    assert.doesNotMatch(args.join(' '),/localhost|127\.0\.0\.1/);
    assert.equal(opt.env.NO_PROXY,env.NO_PROXY);
    sent.push(opt.env.HTTPS_PROXY);
    return {stdout:'body\n200 200'};
  }});
  for (const k of ['price','fx','price']) assert.equal(await get(k),'body');
  assert.deepEqual(sent,['http://127.0.0.1:12345',undefined,'http://localhost:23456']);
  for (const k of ['other','constructor','__proto__']) await assert.rejects(get(k),/PRICE_FORMAT/);
});

test('a null Windows system proxy resolves to DIRECT for pricing and FX',
  {skip:process.platform!=='win32'},async()=>{
    const {execFile}=await import('node:child_process');
    const {promisify}=await import('node:util');
    const run=promisify(execFile);
    let probes=0;
    const get=createDownloader({env:{SystemRoot:process.env.SystemRoot},exec:async(file,args,opt)=>{
      if (file.endsWith('powershell.exe')) {
        // Exercise the actual PowerShell branch without querying Internet Options.
        const code=args.at(-1).replace('[Net.WebRequest]::GetSystemWebProxy().GetProxy($u)','$null');
        assert.doesNotMatch(code,/GetSystemWebProxy/);
        const result=await run(file,[...args.slice(0,-1),code],opt);
        assert.equal(result.stdout.trim(),'DIRECT');
        probes++;
        return result;
      }
      assert(file.endsWith('curl.exe'));
      assert(!Object.hasOwn(opt.env,'HTTPS_PROXY'));
      return {stdout:'ok\n200 000'};
    }});
    for (const kind of ['price','fx']) assert.equal(await get(kind),'ok');
    assert.equal(probes,2);
  });

test('HTTPS and ALL proxies take precedence over Windows lookup without exposing credentials',async()=>{
  for (const key of ['HTTPS_PROXY','https_proxy','ALL_PROXY','all_proxy']) {
    const url='http://user:SECRET@localhost:12345';
    const env=Object.freeze({HTTP_PROXY:'http://fallback.invalid:1234',[key]:url,no_proxy:'localhost'});
    const get=createDownloader({env,platform:'win32',exec:async(file,args,opt)=>{
      assert(file.endsWith('curl.exe'));
      assert(!args.join(' ').includes('SECRET'));
      assert.equal(opt.env.HTTPS_PROXY,url);
      assert.equal(opt.env.no_proxy,'localhost');
      return {stdout:'ok\n200 000'};
    }});
    assert.equal(await get('price'),'ok');
  }
});
test('invalid system routes and resolver failures never silently fall back to a direct connection',async()=>{
  for (const stdout of ['',null,'https://user:SECRET@localhost:3128','file:///private','http://proxy.invalid/path']) {
    let calls=0;
    const get=createDownloader({env:{},platform:'win32',exec:async()=>{
      calls++;
      if(stdout===null) throw Error('SECRET');
      return {stdout};
    }});
    await assert.rejects(get('price'),{message:'PRICE_PROXY'});
    assert.equal(calls,1);
  }
});
test('only safe codes survive curl errors, including CONNECT denial, DNS, TLS and limits',async()=>{
  for (const [code,tail,issue] of [[22,'403 200','HTTP_403'],[56,'000 407','HTTP_407'],[0,'302 000','HTTP_302'],
    [28,'000 000','TIMEOUT'],[6,'000 000','DNS'],[5,'000 000','PROXY'],[7,'000 000','CONNECT'],
    [60,'000 000','TLS'],[63,'000 000','LIMIT'],['ERR_CHILD_PROCESS_STDIO_MAXBUFFER','','LIMIT'],[11,'','NETWORK']]) {
    const get=createDownloader({env:{},platform:'linux',exec:async()=>{
      const stdout='SECRET\n'+tail;
      if (code) throw Object.assign(Error('SECRET'),{code,stdout,stderr:'SECRET'});
      return {stdout};
    }});
    const feed=new PriceFeed(null,{clock,get});
    const v=await feed.refresh({currency:'USD'});
    assert.equal(v.priceIssue,issue);
    assert.equal(v.source,'builtin');
    assert.doesNotMatch(JSON.stringify(v),/SECRET/);
  }
});
test('after 403, preserve prices, report cooldown, then accept a manual retry and clear warning',async t=>{
  let now=clock(),deny=false;
  const dir=await folder(t);
  const feed=new PriceFeed(dir,{clock:()=>now,get:async k=>{
    if(k==='price' && deny) throw Error('PRICE_HTTP_403');
    return k==='price'?price:fx;
  }});
  const original=await feed.refresh();
  const file=join(dir,'price-book.json'),bytes=await readFile(file);
  now+=day;deny=true;
  const failed=await feed.refresh();
  assert.equal(failed.priceAt,original.priceAt);
  assert.equal(failed.fxAt,now);
  assert.equal(failed.priceIssue,'HTTP_403');
  assert.equal(failed.fxIssue,null);
  assert.deepEqual(await readFile(file),bytes);
  assert.equal(feed.retryAt('CNY'),now+5000);
  deny=false;now+=4999;
  assert.equal(await feed.refresh({force:true}),failed);
  now++;
  const ok=await feed.refresh({force:true,currency:'USD'});
  assert.equal(ok.priceIssue,null);
  assert.equal(ok.priceAt,now);
  assert.equal(ok.fxAt,failed.fxAt);
  const reader=new PriceFeed(dir,{clock:()=>now});
  assert.equal((await reader.load()).priceAt,now);
  assert.equal(reader.retryAt('USD'),0);
});
