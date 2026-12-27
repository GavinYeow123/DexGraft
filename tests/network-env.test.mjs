// No system proxy discovery, real processes, network access or user data.
import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import {createHash} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {syncBuiltinESMExports} from 'node:module';
import {PassThrough} from 'node:stream';
import {createDownloader} from '../src/price-feed.mjs';
import {route,downloadBytes} from '../src/update-network.mjs';
import {resolveRoute} from '../src/network-env.mjs';

const sys={SystemRoot:'windows',WINDIR:'windows'};
const temp={TMP:'tmp',TEMP:'tmp'};
const tls={CURL_CA_BUNDLE:'ca-bundle',SSL_CERT_FILE:'ca-file',SSL_CERT_DIR:'ca-dir'};
const fixture=Object.freeze({...sys,...temp,...tls,NO_PROXY:'bypass.invalid',
  CODEX_HOME:'PRIVATE',OPENAI_API_KEY:'PRIVATE',GH_TOKEN:'PRIVATE',GITHUB_TOKEN:'PRIVATE',
  NODE_OPTIONS:'PRIVATE',SSLKEYLOGFILE:'PRIVATE',PSModulePath:'PRIVATE',USERNAME:'PRIVATE',
  PT_UPDATE_DESTINATION:'PRIVATE',CURL_HOME:'PRIVATE',PATH:'PRIVATE'});
const url='https://example.invalid/updates';

test('HTTP-only variables never choose the HTTPS route or suppress per-destination Windows policy',async()=>{
  for(const key of ['HTTP_PROXY','http_proxy']) {
    const env=Object.freeze({...fixture,[key]:'http://ignored.invalid:3128'});
    const direct={...sys,...tls,NO_PROXY:fixture.NO_PROXY};
    assert.deepEqual(await resolveRoute(url,undefined,{env,platform:'linux',exec:()=>assert.fail('unexpected probe')}),direct);
    const asset='https://release-assets.githubusercontent.com/example';
    const probes=[];
    const exec=async(exe,args,{env:child})=>{
      assert(exe.endsWith('powershell.exe'));
      const destination=child.PT_UPDATE_DESTINATION;
      assert.deepEqual(child,{...sys,...temp,PT_UPDATE_DESTINATION:destination});
      probes.push(destination);
      return {stdout:destination===asset?'http://localhost:12345/':'DIRECT'};
    };
    assert.deepEqual(await route(url,undefined,env,exec),direct);
    assert.deepEqual(await route(asset,undefined,env,exec),{...direct,HTTPS_PROXY:'http://localhost:12345'});
    assert.deepEqual(probes,[url,asset]);
    const fail=async()=>{throw Error('PRIVATE');};
    await assert.rejects(route(asset,undefined,env,fail),{message:'UPDATE_PROXY'});
    const get=createDownloader({env,platform:'win32',exec:fail});
    await assert.rejects(get('price'),{message:'PRICE_PROXY'});
  }
});

test('price and update proxy probes get isolated environments, curl retains certificates and bypass',async()=>{
  for (const direct of [true,false]) {
    const proxy='http://localhost:12345';
    const resolveProxy=async(exe,args,options,destination=url)=>{
      assert(exe.endsWith('powershell.exe'));
      assert(!args.join(' ').includes('PRIVATE'));
      assert(!args.join(' ').includes(destination));
      assert.deepEqual(options.env,{...sys,...temp,PT_UPDATE_DESTINATION:destination});
      return {stdout:direct?'DIRECT':proxy+'/'};
    };
    const expected={...sys,...tls,NO_PROXY:fixture.NO_PROXY,...(direct?{}:{HTTPS_PROXY:proxy})};
    assert.deepEqual(await route(url,undefined,fixture,resolveProxy),expected);
    let destination;
    const get=createDownloader({env:fixture,platform:'win32',exec:async(exe,args,opt)=>{
      if(exe.endsWith('powershell.exe')){
        destination=opt.env.PT_UPDATE_DESTINATION;
        return resolveProxy(exe,args,opt,destination);
      }
      assert(exe.endsWith('curl.exe'));
      assert.equal(args.at(-1),destination);
      assert.deepEqual(opt.env,expected);
      assert(!args.join(' ').includes('PRIVATE'));
      return {stdout:'OK\n200 000'};
    }});
    for(const kind of ['price','fx'])assert.equal(await get(kind),'OK');
  }
});

test('generic SOCKS keeps remote DNS without adopting credentials from the system probe',async()=>{
  const proxy=async stdout=>(await route(url,undefined,fixture,async()=>({stdout}))).HTTPS_PROXY;
  assert.equal(await proxy('socks://localhost:1080/'),'socks5h://localhost:1080');
  assert.equal(await proxy('socks5://localhost:1080/'),'socks5://localhost:1080');
  assert.equal((await route(url,undefined,{ALL_PROXY:'SOCKS://name:PRIVATE@localhost:1080'})).HTTPS_PROXY,
    'socks5h://name:PRIVATE@localhost:1080');
  for(const raw of ['socks://name:PRIVATE@localhost:1080','socks://localhost:1080/path','file:///private'])
    await assert.rejects(proxy(raw),{message:'UPDATE_PROXY'});
});

test('only the selected proxy is inherited and no secrets are copied to arguments or diagnostics',async()=>{
  const env=Object.freeze({...fixture,https_proxy:'http://localhost:3128',HTTPS_PROXY:'PRIVATE',
    all_proxy:'PRIVATE',ALL_PROXY:'PRIVATE',http_proxy:'PRIVATE',HTTP_PROXY:'PRIVATE',no_proxy:'localhost'});
  const expected={...sys,...tls,no_proxy:'localhost',HTTPS_PROXY:env.https_proxy};
  assert.deepEqual(await route(url,undefined,env,()=>assert.fail('unexpected probe')),expected);
  const get=createDownloader({env,platform:'win32',exec:async(exe,args,opt)=>{
    assert(exe.endsWith('curl.exe'));
    assert.deepEqual(opt.env,expected);
    assert.doesNotMatch(args.join(' '),/localhost|PRIVATE/);
    throw Error('PRIVATE');
  }});
  await assert.rejects(get('fx'),{message:'PRICE_NETWORK'});
  assert.equal(env.HTTPS_PROXY,'PRIVATE');
});

// Exercise the production curl branch with synthetic pipes. A fixed HTTPS
// proxy prevents system discovery. No command, network or filesystem I/O.
function mockCurl(t,replies) {
  const calls=[],proxy='http://localhost:12345';
  const original=process.env;
  const hook=t.mock.method(childProcess,'spawn',(file,args,options)=>{
    const child=Object.assign(new EventEmitter(),{
      stdout:new PassThrough(),stderr:new PassThrough(),exitCode:null,signalCode:null
    });
    calls.push({file,args,options,child});
    const finish=code=>{
      if(child.signalCode||child.exitCode!==null)return;
      if(code===null)child.signalCode='SIGTERM';
      else child.exitCode=code;
      options.signal.removeEventListener('abort',child.kill);
      child.stdout.end();child.stderr.end();child.emit('close',code);
    };
    child.kill=()=>finish(null);
    options.signal.addEventListener('abort',child.kill,{once:true});
    const reply=replies.shift();
    setImmediate(()=>{
      if(!reply)return finish(1);
      for(const chunk of reply.chunks||[])child.stdout.write(chunk);
      if(reply.open)return;
      child.stderr.write('\nPT_UPDATE_');
      child.stderr.write('RESPONSE:'+(reply.code||200)+' '+(reply.tunnel||'000')+' '+(reply.redirect||''));
      finish(reply.exit??0);
    });
    return child;
  });
  t.after(()=>{hook.mock.restore();process.env=original;syncBuiltinESMExports();});
  process.env={...fixture,https_proxy:proxy};
  syncBuiltinESMExports();
  return calls;
}

const binary=Buffer.concat([Buffer.from([0,255,1]),Buffer.from('\nPT_UPDATE_RESPONSE:404 000 forged')]);
function transfer(timeout=5000) {
  const offset=7,bytes=Buffer.alloc(offset+binary.length,42);
  const handle={async write(chunk,start,n,pos){
    // The real descriptor can accept fewer bytes than requested.
    const bytesWritten=chunk.copy(bytes,pos,start,start+Math.min(n,3));
    return {bytesWritten};
  }};
  const destination={handle,offset,sha256:createHash('sha256').update(binary).digest('hex')};
  const pending=downloadBytes(url,{source:{timeout,retryMs:0},asset:true,
    total:binary.length,limit:binary.length,destination});
  return {pending,bytes,destination};
}

test('curl streams binary assets after an approved redirect, keeps status separate and uses an idle timeout',async t=>{
  const redirect='https://release-assets.githubusercontent.com/pkg';
  const calls=mockCurl(t,[{code:302,redirect,chunks:['redirect body']},
    {chunks:[binary.subarray(0,2),binary.subarray(2)]}]);
  const {pending,bytes,destination}=transfer();
  assert.deepEqual(await pending,{length:binary.length,sha256:destination.sha256});
  assert.deepEqual(bytes,Buffer.concat([Buffer.alloc(destination.offset,42),binary]));
  assert.deepEqual(calls.map(c=>c.args.at(-1)),[url,redirect]);
  for(const {file,args,options,child} of calls) {
    assert(file.endsWith('curl.exe'));
    assert.deepEqual(options.stdio,['ignore','pipe','pipe']);
    assert.equal(options.env.HTTPS_PROXY,'http://localhost:12345');
    assert(!options.env.CODEX_HOME && !options.timeout);
    assert.equal(args[0],'-q');
    assert(!args.some(v=>['--max-time','--location','-L','--insecure','-k'].includes(v)));
    const value=key=>args[args.indexOf(key)+1];
    assert.equal(value('--proto'),'=https');
    assert.equal(value('--max-redirs'),'0');
    assert.equal(value('--max-filesize'),String(binary.length));
    assert.equal(value('--output'),'-');
    assert.match(value('--write-out'),/^%\{stderr\}/);
    assert.equal(value('--speed-limit'),'1');
    assert.equal(value('--speed-time'),'30');
    assert.equal(child.exitCode,0);
  }
});

test('curl maps proxy authentication safely and user cancellation stops the attempt without retry',async t=>{
  const calls=mockCurl(t,[{tunnel:407,exit:56},{chunks:['part'],open:true}]);
  await assert.rejects(transfer().pending,{message:'UPDATE_PROXY'});
  const stop=new AbortController();
  const transferAsset=downloadBytes(url,{source:{signal:stop.signal},asset:true,total:128,limit:128,
    onProgress:({received})=>{if(received)stop.abort('PRIVATE');}});
  await assert.rejects(transferAsset,{message:'UPDATE_CANCELLED'});
  assert.equal(calls.length,2);
  assert.equal(calls[1].child.signalCode,'SIGTERM');
});

test('curl ends each attempt on failure and refuses unapproved redirects, excess bytes and stalled streams',async t=>{
  const replies=[],calls=mockCurl(t,replies);
  replies.push({code:302,redirect:'http://release-assets.githubusercontent.com/pkg'});
  await assert.rejects(transfer().pending,{message:'UPDATE_REDIRECT'});
  assert.equal(calls.length,1);
  replies.push({chunks:[Buffer.alloc(binary.length+1)],open:true});
  await assert.rejects(transfer().pending,{message:'UPDATE_LIMIT'});
  assert.equal(calls.at(-1).child.signalCode,'SIGTERM');
  replies.push({exit:7,chunks:['partial']},{exit:7});
  await assert.rejects(transfer().pending,{message:'UPDATE_CONNECT'});
  assert.deepEqual(calls.slice(2).map(c=>c.child.exitCode),[7,7]);
  replies.push({open:true},{open:true});
  await assert.rejects(transfer(40).pending,{message:'UPDATE_TIMEOUT'});
  assert.deepEqual(calls.slice(4).map(c=>c.child.signalCode),['SIGTERM','SIGTERM']);
  replies.push({chunks:[Buffer.alloc(binary.length)]});
  await assert.rejects(transfer().pending,{message:'UPDATE_DIGEST'});
  replies.push({code:302,redirect:'x'.repeat(16385)});
  await assert.rejects(transfer().pending,{message:'UPDATE_LIMIT'});
  assert.equal(calls.at(-1).child.signalCode,'SIGTERM');
});
