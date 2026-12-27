// A live handoff reuses only the process's existing verified socket and
// isolated world. No launch, discovery, host reload or executable replacement.
import {existsSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {locked,readState,writeState,verified,checkLease,createLease,releaseLease,fail,json} from './version-store.mjs';
import {compareVersions} from './update-package.mjs';
import {samePrivacy,readPrivacy} from './privacy.mjs';

export async function applyLive({adapter,widget,candidate,mine,stopped,verify}) {
  const runtime=adapter.runtime,home=dirname(runtime),active=join(runtime,'active.lock');
  const {version,product}=candidate;
  let replacing=false,committed;
  // Owner verification can involve two OS probes, each with its own timeout.
  // Bound the read-only part below the old renderer's 20-second heartbeat.
  const deadline=performance.now()+10000;
  try {
    return await locked(home,async lifecycle=>{
      const lease=await createLease(join(home,'updates.lock'),'update');
      try {
        const guard=()=>{
          checkLease(lifecycle.file,lifecycle);
          checkLease(active,mine);
          checkLease(lease.file,lease,'update');
          if (performance.now()>deadline || mine.pid!==process.pid || stopped() || !widget.cdp.open ||
              ['boot.pid','updates.lock.reclaim','uninstall.pending','online/switch.json',
               'backups/links/commit.lock','.runtime/SAFE'].some(file=>existsSync(join(home,file)))) fail('BUSY');
        };
        guard();
        const state=await readState(home);
        if (state.active!==adapter.version || state.pending!==version || state.downloaded!==version ||
            state.trial || state.testing || state.revert || state.bundle ||
            compareVersions(version,adapter.version)<=0 || compareVersions(product,adapter.product)<=0 ||
            product.split('.')[0]!==adapter.product.split('.')[0] ||
            (await json(join(home,'powertools.json'))).native!==adapter.native) fail('STATE_CHANGED');
        await verified(home,state,state.active);
        const root=await verified(home,state,version);
        let timer;
        try {
          await Promise.race([verify(),new Promise((_,reject)=>{
            timer=setTimeout(()=>reject(Error('TIMEOUT')),Math.max(0,deadline-performance.now()));
          })]);
        } finally {clearTimeout(timer);}
        const frame=await widget.mainDocument();
        if (frame.id!==widget.document.id || frame.loader!==widget.document.loader) fail('FRAME_CHANGED');
        guard();
        const {liveAdapter:next}=await import(pathToFileURL(join(root,'src','runner.mjs')));
        if (next?.protocol!==1 || next.runtime!==runtime || next.native!==adapter.native ||
            next.version!==version || next.product!==product || typeof next.watch!=='function' ||
            typeof next.config!=='function' || typeof next.verifyReload!=='function') fail('INCOMPATIBLE');
        const prepared=await next.prepare(widget,stopped), replacement=prepared.widget;
        if (replacement.cdp!==widget.cdp || replacement.context!==widget.context ||
            !samePrivacy(widget.config.privacy,replacement.config.privacy)) fail('ACCESS_CHANGED');
        await verified(home,state,version);
        await verified(home,state,state.active);
        guard();
        replacing=true;
        if (!await replacement.mount(prepared.assets,null,replacement.config.privacy,true)) return null;
        const pulse=await replacement.pulse();
        if (!pulse.mounted || pulse.generation!==widget.generation+1) fail('MOUNT');
        if (JSON.stringify(await readState(home))!==JSON.stringify(state) ||
            !samePrivacy(widget.config.privacy,await readPrivacy(runtime))) fail('STATE_CHANGED');
        guard();
        // Keep the same trial/confirmation contract as a cold boot. A crash
        // before the next reader's healthy heartbeat rolls back on launch.
        await writeState(home,{...state,previous:state.active,active:version,trial:version,
          pending:'',downloaded:'',last:'VERIFYING_BOOT'});
        committed={adapter:next,widget:replacement};
        return committed;
      } finally {await releaseLease(lease).catch(()=>{});}
    });
  } catch {
    if (committed) return committed; // A lock cleanup error cannot undo an atomic commit.
    // Until the final atomic commit the old adapter remains active on disk.
    // Restore its renderer only if replacement could already have disposed it.
    if (replacing && !stopped() && widget.cdp.open) {
      widget.config=await adapter.config(widget.config);
      await widget.mount();
    }
    return null;
  }
}
