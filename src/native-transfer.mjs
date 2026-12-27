// Single writer across two runtimes. The old process owns both update locks
// until the new page, worker and active lease have been checked. No endpoint,
// page identity or nonce is passed via command line, environment or disk.
import {fork,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join,dirname,resolve,basename} from 'node:path';
import {existsSync,constants} from 'node:fs';
import {copyFile,realpath} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {applyFull} from './full-update.mjs';
import {RELEASE} from './release-source.mjs';
import {locked,createLease,releaseLease,inspectLease,checkLease,verified,readState,
  fileDigest,folder,json,fail,alive} from './version-store.mjs';
import {samePrivacy,readPrivacy} from './privacy.mjs';
import {connect,IsolatedWidget,readAssets,appURL} from './bridge.mjs';
import {VERSION,PRODUCT_VERSION,NATIVE_BASE,HANDOFF_PROTOCOL} from './settings.mjs';

const journal='online/switch.json',marker='globalThis.__dexGraftTransfer';
const blocked=home=>['boot.pid','.runtime/SAFE','updates.lock.reclaim','uninstall.pending',
  'backups/links/commit.lock'].some(name=>existsSync(join(home,name)));
function ensure(value){if(!value)fail('HANDOFF_REJECTED');}
const clean=()=>Object.fromEntries(Object.entries(process.env).filter(([key])=>
  !/^(?:NODE_|ELECTRON_|DG_RECOVERY_|NODE_OPTIONS$)/i.test(key)));
const validPeer=(session)=>Number.isSafeInteger(session?.created)&&session.created>0&&
  Number.isSafeInteger(session.owner)&&session.owner>0&&Number.isInteger(session.port)&&
  session.port>=1024&&session.port<=65535;

async function workerImage(home,stage,expected){
  const dir=await folder(join(home,'online'));
  const exe=join(dir,'worker-'+expected+'.exe');
  await copyFile(join(stage,'runtime','node.exe'),exe,constants.COPYFILE_EXCL)
    .catch(e=>{if(e.code!=='EEXIST')throw e;});
  ensure(await fileDigest(exe)===expected);
  const {stdout}=await promisify(execFile)(exe,['--version'],{cwd:home,env:clean(),windowsHide:true,timeout:4500});
  ensure(/^v\d+\.\d+\.\d+$/.test(stdout.trim()));
  return exe;
}
function launch(exe,entry,home){
  const child=fork(entry,['receive-update'],{execPath:exe,execArgv:[],env:clean(),cwd:home,
    windowsHide:true,detached:process.platform==='win32',stdio:['ignore','ignore','ignore','ipc']});
  let exited=false;
  const exit=new Promise(resolve=>{
    const done=()=>{exited=true;resolve();};
    child.once('exit',done);
    child.on('error',()=>{if(!child.pid)done();});
  });
  // Windows owner probes can consume most of the old shared 10s budget.
  // Keep pulsing until ready. Mount and lease transfer stay tightly bounded.
  let deadline=performance.now()+25000;
  async function exchange(message,expected){
    ensure(!exited&&child.connected&&performance.now()<deadline);
    let timer,listener;
    try{
      const got=new Promise(resolve=>{
        listener=resolve;
        child.once('message',listener);
        timer=setTimeout(resolve,deadline-performance.now());
        child.send(message,error=>{if(error)resolve();});
      });
      const reply=await Promise.race([got,exit]);
      if(reply==='TIMEOUT'||reply==='PEER_OWNER'||reply==='PEER_PAGE'||reply==='PEER_STATE')fail(reply);
      if(!reply && performance.now()>=deadline-5)fail('TIMEOUT');
      ensure(reply===expected&&!exited);
      if(expected==='ready')deadline=performance.now()+10000;
    }finally{clearTimeout(timer);child.off('message',listener);}
  }
  return {child,exchange,alive:()=>!exited&&child.connected,
    async stop(){
      if(!exited&&child.connected)child.disconnect();
      if(!exited)await Promise.race([exit,delay(500)]);
      if(!exited)child.kill();
      await Promise.race([exit,delay(2000)]);
      ensure(exited);
    }};
}

export async function applyNative({adapter,widget,candidate,mine,session,verify,stopped,diagnose=()=>{},key=RELEASE.publicKey}){
  const runtime=adapter.runtime,home=dirname(runtime),active=join(runtime,'active.lock');
  const started=performance.now();
  let phase='PREFLIGHT';
  let peer,exe,prepared,mountAttempt=false,released=false,beat,lease,owner;
  const nonce=randomUUID();
  const live={committed:false,async prepare(stage,m,files){
    ensure(m.handoff===1&&m.native!==adapter.native&&m.version===candidate.product&&
      m.version.split('.')[0]===adapter.product.split('.')[0]&&m.adapter===candidate.version);
    prepared=files.get('runtime/node.exe');
    phase='WORKER';
    exe=await workerImage(home,stage,prepared);
  },async transfer(next,m){
    await guard();
    ensure(next.testing==='started'&&next.active===m.adapter&&await fileDigest(exe)===prepared);
    ensure(await fileDigest(join(home,'runtime','node.exe'))===prepared);
    const entry=join(await verified(home,next,next.active),'src','runner.mjs');
    phase='PEER_START';
    peer=launch(exe,entry,home);
    const doc=widget.document;
    await peer.exchange({nonce,session,endpoint:widget.cdp.endpoint,context:widget.context,
      document:{id:doc.id,loader:doc.loader},generation:widget.generation,product:m.version,
      native:m.native,adapter:m.adapter},'ready');
    await guard();
    clearInterval(beat);
    phase='PAGE_BUSY';
    ensure(await widget.evaluate('globalThis.__codexPowertoolsStage1?.canApply?.('+widget.generation+')'));
    phase='MOUNT';
    mountAttempt=true;
    await peer.exchange('mount','mounted');
    await guard();
    phase='CLAIM';
    await releaseLease(mine);
    released=true;
    await peer.exchange('claim','owned');
    const theirs=await inspectLease(active);
    ensure(theirs?.pid===peer.child.pid&&peer.alive());
    await guard();
    checkLease(active,theirs);
    ensure(peer.alive());
  },async abort(){
    if(peer)await peer.stop();
    if(released){
      const stale=await inspectLease(active);
      if(stale){
        ensure(stale.pid===peer.child.pid&&!alive(stale.pid));
        await releaseLease(stale,true);
      }
      Object.assign(mine,await createLease(active));
      released=false;
    }
  }};
  async function guard(){
    ensure(!stopped()&&widget.cdp.open&&!blocked(home)&&
      samePrivacy(widget.config.privacy,await readPrivacy(runtime)));
    checkLease(owner.file,owner);
    checkLease(lease.file,lease,'update');
    if(!released)checkLease(active,mine);
  }
  try{
    ensure(candidate.native&&validPeer(session)&&mine.pid===process.pid&&widget.config.privacy.reviewed);
    ensure(resolve(await realpath(home))===resolve(home)&&
      dirname(process.execPath).toLowerCase()===join(home,'online').toLowerCase()&&
      /^worker-[a-f0-9]{64}\.exe$/i.test(basename(process.execPath)));
    await locked(home,async lifecycle=>{
      owner=lifecycle;
      lease=await createLease(join(home,'updates.lock'),'update');
      try{
        await guard();
        const s=await readState(home);
        ensure(s.active===adapter.version&&s.bundle?.queued&&s.bundle.live===true&&
          s.bundle.version===candidate.product&&!s.trial&&!s.testing&&!s.revert&&!existsSync(join(home,journal)));
        await verified(home,s,s.active);
        ensure(await widget.evaluate('('+marker+'='+JSON.stringify(nonce)+',true)'));
        // Keep the old renderer alive while staging and verifying on slow disks.
        let polling=false;
        beat=setInterval(async()=>{
          if(polling)return;
          polling=true;
          try{await widget.pulse();}catch{}finally{polling=false;}
        },2500);
        phase='PACKAGE';
        const check=async()=>{
          await guard();
          ensure(JSON.stringify(await readState(home))===JSON.stringify(s));
          if(exe){
            const proof=marker+'==='+JSON.stringify(nonce);
            const ready=proof+' && globalThis.__codexPowertoolsStage1?.canApply?.('+widget.generation+')';
            // The user may reopen settings while the package is being staged.
            // Wait only before any file moves. Never dismiss a draft or omit
            // an identity check after the wait.
            for(let pass=0;pass<2;pass++){
              phase='OWNER';
              await verify();
              phase='DOCUMENT';
              const doc=await widget.mainDocument();
              ensure(doc.id===widget.document.id&&doc.loader===widget.document.loader);
              if(await widget.evaluate(ready))break;
              ensure(await widget.evaluate(proof));
              phase='PAGE_BUSY';
              ensure(!pass);
              const until=performance.now()+5000;
              do{
                await delay(250);
                await guard();
                ensure(performance.now()<until);
              }while(!await widget.evaluate(ready));
            }
            await guard();
            phase='SWITCH';
          }
        };
        await applyFull(home,s,check,key,undefined,lease,live);
      }finally{
        clearInterval(beat);
        await releaseLease(lease);
      }
    });
  }catch(e){
    if(!live.committed){
      diagnose(['TIMEOUT','PEER_OWNER','PEER_STATE','PEER_PAGE','TARGET_CHANGED','OWNER_MISMATCH',
        'AMBIGUOUS_PAGE','BIND_MISMATCH','NO_LISTENER','FRAME_CHANGED'].includes(e.message)?e.message:phase,
        {stage:phase,elapsedMs:Math.round(performance.now()-started)});
      if(released||existsSync(join(home,journal)))fail('UPDATE_RECOVERY');
      if(mountAttempt&&!stopped()&&widget.cdp.open&&
          (await widget.pulse().catch(()=>null))?.generation!==widget.generation){
        widget.config=await adapter.config(widget.config);
        await widget.mount();
      }
    }
  }finally{
    if(live.committed){
      // The removed journal is the commit decision, even if this IPC closes.
      try{if(peer.child.connected)peer.child.send('commit',()=>{});}catch{ /* already disconnected */ }
      peer.child.unref();
    }else if(widget.cdp.open)await widget.evaluate('delete '+marker).catch(()=>{});
  }
  return live.committed;
}

// Called exclusively by the child entry point. A lost parent before commit
// must leave no reader or writer running against an uncommitted installation.
export async function receiveNative({adapter,checkOwner,verifyReload,stopped}){
  ensure(HANDOFF_PROTOCOL===1&&process.send&&process.connected);
  const runtime=adapter.runtime,home=dirname(runtime),active=join(runtime,'active.lock');
  // Receiver-local durations include waits for the previous owner. Never copy
  // the IPC request, process identity or absolute clock into diagnostics.
  const handoff={};
  let since=performance.now();
  const lap=name=>{
    const now=performance.now();
    handoff[name]=Math.round(now-since);
    since=now;
  };
  const parent=process.ppid;
  let mine,connection,phase='PEER_STATE';
  const message=()=>new Promise(resolve=>{
    const finish=value=>{
      clearTimeout(timer);
      process.off('message',finish);process.off('disconnect',finish);resolve(value);
    };
    const timer=setTimeout(finish,30000);
    process.once('message',finish);process.once('disconnect',finish);
    if(!process.connected)finish();
  });
  const transaction=async()=>{
    ensure(!stopped()&&!blocked(home)&&existsSync(join(home,journal))&&
      (await inspectLease(join(home,'updates.lock'),'update'))?.pid===parent&&alive(parent));
  };
  try{
    const req=await message();
    await transaction();
    const {session,nonce,context,generation,document:doc,endpoint}=req;
    ensure(typeof endpoint==='string'&&req.adapter===VERSION&&req.product===PRODUCT_VERSION&&req.native===NATIVE_BASE&&
      validPeer(session)&&Number.isSafeInteger(context)&&context>0&&Number.isSafeInteger(generation)&&generation>0&&
      typeof nonce==='string'&&/^[0-9a-f-]{36}$/.test(nonce)&&
      (await inspectLease(active))?.pid===parent);
    const state=await readState(home);
    ensure(state.active===VERSION&&state.testing==='started'&&
      (await json(join(home,journal))).to===PRODUCT_VERSION&&
      (await verified(home,state,VERSION))===dirname(dirname(process.argv[1])));
    lap('stateMs');
    phase='PEER_OWNER';
    await checkOwner(session);
    ensure(new URL(endpoint).port===String(session.port));
    lap('ownerMs');
    phase='PEER_PAGE';
    connection=await connect(endpoint);
    await verifyReload(session,connection);
    const config=await adapter.config({privacy:await readPrivacy(runtime),build:session.version});
    ensure(config.privacy.reviewed&&!config.blocked);
    const widget=new IsolatedWidget(connection,config);
    widget.context=context;widget.generation=generation;
    widget.guard='('+appURL.toString()+')(location.href) && self === top';
    widget.document=await widget.mainDocument();
    ensure(widget.document.id===doc.id&&widget.document.loader===doc.loader);
    const proof=marker+'==='+JSON.stringify(nonce);
    ensure(await widget.evaluate(proof));
    const assets=await readAssets();
    lap('pageMs');
    phase=null;
    process.send('ready');
    ensure(await message()==='mount');
    await transaction();
    ensure(await widget.evaluate(proof)&&samePrivacy(config.privacy,await readPrivacy(runtime)));
    ensure(await widget.mount(assets,null,config.privacy,true));
    const pulse=await widget.pulse();
    ensure(pulse.mounted&&pulse.generation===generation+1);
    lap('mountMs');
    process.send('mounted');
    ensure(await message()==='claim');
    await transaction();
    mine=await createLease(active);
    ensure((await widget.pulse()).mounted);
    lap('claimMs');
    process.send('owned');
    const result=await message();
    ensure(result==='commit'||!process.connected);
    ensure(!existsSync(join(home,journal))&&!stopped()&&!blocked(home));
    const installed=await readState(home);
    ensure(installed.active===VERSION&&installed.testing==='started'&&
      installed.restore?.id===state.restore.id&&samePrivacy(config.privacy,await readPrivacy(runtime)));
    checkLease(active,mine);
    await widget.evaluate('delete '+marker).catch(()=>{});
    if(process.connected)process.disconnect();
    widget.liveTrial=true;
    lap('commitMs');
    return {widget,connection,session,mine,handoff};
  }catch(e){
    if(phase && process.connected)process.send(phase,()=>{});
    connection?.close();
    if(mine)await releaseLease(mine).catch(()=>{});
    if(process.connected)process.disconnect();
    throw e;
  }
}
