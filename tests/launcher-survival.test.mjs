// Exercise the production process boundary. Mocking startAdapter inside the
// test process would miss Windows tearing down the child when its parent exits.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {copyFile,mkdir,mkdtemp,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {fileDigest,initialize,owner} from '../src/version-store.mjs';
import {VERSION} from '../src/settings.mjs';
import {moveRuntime} from '../src/full-update.mjs';

// Both host and adapter are inert fixtures. No official executable, profile,
// shortcuts, remote endpoint or launcher from an installed copy is consulted.
const host=[
  'param([string]$Mode)',
  'if ($Mode -ne "host") {throw "UNEXPECTED_HOST_CALL"}',
  "'{\"trusted\":true,\"running\":false,\"capable\":true}'"
].join('\n');
const stub=`
  import {writeFile,unlink,appendFile,readFile,rename} from 'node:fs/promises';
  import {existsSync} from 'node:fs';
  import {setTimeout as wait} from 'node:timers/promises';
  import {VERSION} from './settings.mjs';
  const dir='.runtime/';
  const marker=dir+'active.lock';
  const log=event=>appendFile(dir+'events',event+'\\n');
  const until=async file=>{
    for (let i=0;i<400;i++) {
      if (existsSync(dir+'cancel')) throw Error('FIXTURE_CANCELLED');
      if (existsSync(dir+file)) return;
      await wait(25);
    }
    throw Error('FIXTURE_TIMEOUT');
  };
  await writeFile(marker,String(process.pid),{flag:'wx'});
  try {
    // A reader polling for a file can observe its name before writeFile closes.
    // Publish complete payloads only, so neither process can read partial data.
    await writeFile(dir+'status.tmp',JSON.stringify({
      phase:'mounted',adapter:VERSION,adapterPid:process.pid,connected:true,ownerVerified:true,image:process.execPath
    }));
    await rename(dir+'status.tmp',dir+'status.json');
    // These files are created by the test only AFTER controller.mjs exits.
    await until('parent-exited');
    await wait(175);await log('heartbeat-1');
    await wait(220);await log('heartbeat-2');
    await until('request');
    if ((await readFile(dir+'request','utf8'))!=='check-updates') throw Error('BAD_REQUEST');
    await log('updates-checked');
  } finally {
    await unlink(marker);
  }
  await log('stopped');
`;

test('runtime exchange retries only busy images and stops if the image or destination changes',async t=>{
  const home=await mkdtemp(join(tmpdir(),'dg-runtime-move-'));
  t.after(()=>rm(home,{recursive:true,maxRetries:4}));
  const dir=join(home,'runtime'),to=join(home,'parked');
  await mkdir(dir);
  const file=join(dir,'node.exe');
  await writeFile(file,'first');
  const busy=()=>{throw Object.assign(Error('busy'),{code:'EPERM'});};
  let count=0;
  await assert.rejects(moveRuntime(dir,to,async()=>{count++;throw Error('IO');}),/IO/);
  assert.equal(count,1);
  await assert.rejects(moveRuntime(dir,to,async()=>{count++;await writeFile(file,'other');busy();}),/UPDATE_CHANGED/);
  assert.equal(count,2);
  await assert.rejects(moveRuntime(dir,to,async()=>{count++;await mkdir(to);busy();}),/UPDATE_PATH/);
  assert.equal(count,3);
  assert.equal(await readFile(file,'utf8'),'other');
  const dest=join(home,'final');
  await moveRuntime(dir,dest,async(a,b)=>{if(++count===4)busy();await rename(a,b);});
  assert.equal(count,5);
  assert.equal(await readFile(join(dest,'node.exe'),'utf8'),'other');
});

test('adapter survives real controller exit, pulses twice and handles a later request before releasing the lock',
  {skip:process.platform!=='win32',timeout:35000},async t=>{
    const home=await mkdtemp(join(tmpdir(),'pt-survival-'));
    const boot=join(home,'bootstrap'),rt=join(home,'.runtime');
    const src=join(home,'versions',VERSION,'src');
    const lock=join(rt,'active.lock');
    t.after(async()=>{
      if (existsSync(rt)) {
        await writeFile(join(rt,'cancel'),'');
        for(let i=0;i<80 && await owner(lock).catch(()=>-1)>0;i++)await delay(25);
      }
      await rm(home,{recursive:true,force:true,maxRetries:6,retryDelay:120});
    });
    await mkdir(src,{recursive:true});
    await mkdir(boot);
    const script=join(boot,'controller.mjs');
    await copyFile(new URL('../bootstrap/controller.mjs',import.meta.url),script);
    await copyFile(new URL('../src/version-store.mjs',import.meta.url),join(boot,'version-store.mjs'));
    for(const [file,text] of Object.entries({
      'settings.mjs':"export const VERSION = '"+VERSION+"';",
      'runner.mjs':stub,'windows.ps1':host,'shortcuts.ps1':"throw 'NO_LINKS'",
      'lifecycle.mjs':'throw Error("NOT_USED")','bridge.mjs':'throw Error("NOT_USED")',
      'version-store.mjs':'throw Error("NOT_USED")'
    }))await writeFile(join(src,file),text);
    await initialize(home,VERSION);
    const bin=join(home,'runtime','node.exe');
    await mkdir(join(home,'runtime'));
    await copyFile(process.execPath,bin);
    const hash=await fileDigest(process.execPath);
    assert.equal(await fileDigest(bin),hash);
    const {stdout}=await promisify(execFile)(bin,[script,'start'],{
      cwd:home,windowsHide:true,timeout:16000,encoding:'utf8',
      env:{...process.env,NODE_OPTIONS:'',NODE_PATH:'',CODEX_HOME:home}
    });
    const result=JSON.parse(stdout);
    assert(result.ok&&result.mounted,stdout);
    assert.equal(existsSync(join(home,'boot.pid')),false);
    const report=JSON.parse(await readFile(join(rt,'status.json'),'utf8'));
    assert.equal(report.image.toLowerCase(),join(home,'online','worker-'+hash+'.exe').toLowerCase());
    assert.equal(await fileDigest(report.image),hash);
    await moveRuntime(join(home,'runtime'),join(home,'parked'));
    assert.equal(existsSync(bin),false);
    assert.equal(await fileDigest(join(home,'parked','node.exe')),hash);
    const events=async()=>readFile(join(rt,'events'),'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e;});
    async function waitFor(label){
      for(let i=0;i<140;i++){
        if((await events()).includes(label+'\n'))return;
        // The fixture unlinks this lock before appending "stopped". Do not
        // race that unlink with the reader's second identity check. Verify
        // removal and the exact event sequence after the final acknowledgement.
        if(label!=='stopped' && (await owner(lock))===-1)
          assert.fail('Mounted adapter died with its controller and left a stale lock');
        await delay(30);
      }
      assert.fail('Missing post-launch event '+label);
    }
    await writeFile(join(rt,'parent-exited'),'');
    await waitFor('heartbeat-2');
    assert.equal(await owner(lock),report.adapterPid);
    await writeFile(join(rt,'request.tmp'),'check-updates');
    await rename(join(rt,'request.tmp'),join(rt,'request'));
    await waitFor('stopped');
    assert.equal(await events(),'heartbeat-1\nheartbeat-2\nupdates-checked\nstopped\n');
    assert.equal(existsSync(lock),false);
  });
