// No system proxy discovery, real processes, network access or user data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createDownloader} from '../src/price-feed.mjs';
import {route} from '../src/update-network.mjs';

const sys={SystemRoot:'windows',WINDIR:'windows'};
const temp={TMP:'tmp',TEMP:'tmp'};
const tls={CURL_CA_BUNDLE:'ca-bundle',SSL_CERT_FILE:'ca-file',SSL_CERT_DIR:'ca-dir'};
const fixture=Object.freeze({...sys,...temp,...tls,NO_PROXY:'bypass.invalid',
  CODEX_HOME:'PRIVATE',OPENAI_API_KEY:'PRIVATE',GH_TOKEN:'PRIVATE',GITHUB_TOKEN:'PRIVATE',
  NODE_OPTIONS:'PRIVATE',SSLKEYLOGFILE:'PRIVATE',PSModulePath:'PRIVATE',USERNAME:'PRIVATE',
  PT_UPDATE_DESTINATION:'PRIVATE',CURL_HOME:'PRIVATE',PATH:'PRIVATE'});
const url='https://example.invalid/updates';

test('price and update proxy probes get isolated environments, curl retains certificates and bypass',async()=>{
  for (const direct of [true,false]) {
    const proxy='http://localhost:12345';
    const resolveProxy=async(exe,args,options)=>{
      assert(exe.endsWith('powershell.exe'));
      assert(!args.join(' ').includes('PRIVATE'));
      assert.deepEqual(options.env,{...sys,...temp,...(args.at(-1).includes('PT_UPDATE_DESTINATION')?
        {PT_UPDATE_DESTINATION:url}:{})});
      return {stdout:direct?'DIRECT':proxy+'/'};
    };
    const expected={...sys,...tls,NO_PROXY:fixture.NO_PROXY,...(direct?{}:{HTTPS_PROXY:proxy})};
    assert.deepEqual(await route(url,undefined,fixture,resolveProxy),expected);
    const get=createDownloader({env:fixture,platform:'win32',exec:async(exe,args,opt)=>{
      if(exe.endsWith('powershell.exe'))return resolveProxy(exe,args,opt);
      assert(exe.endsWith('curl.exe'));
      assert.deepEqual(opt.env,expected);
      assert(!args.join(' ').includes('PRIVATE'));
      return {stdout:'OK\n200 000'};
    }});
    for(const kind of ['price','fx'])assert.equal(await get(kind),'OK');
  }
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
