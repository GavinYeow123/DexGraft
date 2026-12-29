import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {join,resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile,readdir,realpath,lstat,mkdir,mkdtemp,copyFile,writeFile,rm,unlink,open} from 'node:fs/promises';
import {prepareSource} from './publish.mjs';
import {digest} from '../src/update-package.mjs';
import {PRODUCT_VERSION} from '../src/settings.mjs';
import {historyPlan} from './review-policy.mjs';

const root=dirname(dirname(fileURLToPath(import.meta.url)));
const expected=['preflight','full','first','second','delivery','online','language','process','worker',
  'native-lab','notices','source-zip','rebuild','rebuild-delivery'];
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const save=(path,value)=>writeFile(path,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const prefix='DexGraft-'+PRODUCT_VERSION;
const artifacts=[prefix+'-Portable-x64.zip',prefix+'-Setup-x64.exe',prefix+'-Source.zip'];
const home=resolve(process.env.DEXGRAFT_WORK||join(root,'work'));
export function requireReview(report,source,history){
  assert.equal(report.passed,true);
  assert.equal(report.sourceSha256,source);
  assert.deepEqual(report.history.missing,[]);
  const four=report.steps.some(s=>s.name==='native-lab-3');
  const matrix=historyPlan(history,report.history.plan?.mode==='all',four?4:3);
  assert.deepEqual(report.history.plan,matrix);
  assert.deepEqual(report.history.present,matrix.required);
  const names=report.steps.map(s=>s.name);
  assert.deepEqual(report.steps.find(s=>s.name==='online')?.onlineIds,matrix.online);
  assert.deepEqual(report.steps.find(s=>s.name==='notices')?.verifiers,history.map(h=>h.id));
  const split=names.includes('native-lab-1');
  const more=split?matrix.lanes.slice(1).map((_,i)=>'native-lab-'+(i+1)):[];
  assert.deepEqual(names.sort(),[...expected,...more].toSorted());
  if(split){
    assert.equal(report.serial,false);
    for(const [i,part] of matrix.lanes.entries()){
      const name=i?'native-lab-'+i:'native-lab';
      assert.deepEqual(report.steps.find(s=>s.name===name).nativeIds,part);
    }
  }else assert.deepEqual(report.steps.find(s=>s.name==='native-lab').nativeIds,matrix.native);
  for(const s of report.steps){
    assert.equal(s.passed,true);
    assert.ok(Number.isFinite(s.durationMs)&&s.durationMs>=0);
    if(s.name!=='preflight')assert.equal(s.exitCode,0);
  }
}
export async function startRun(){
  await mkdir(home,{recursive:true});
  assert.equal(await realpath(home),home,'Use a direct work directory');
  const dir=await mkdtemp(join(home,'dg-'));
  await mkdir(join(dir,'work'));
  console.log('Run directory:',dir);
  return dir;
}
async function hashes(dir){
  const result={};
  for(const name of artifacts){
    const path=join(dir,name);
    assert.ok((await lstat(path)).isFile());
    result[name]=digest(await readFile(path));
  }
  return result;
}
export async function review(history,sha,serial=false,onReady,onStart,precheck){
  assert.ok(history,'Supply the pinned ZIP directory');
  const dir=await startRun(),work=join(dir,'work'),src=join(work,'src');
  // Only the private export may start before all entry conditions pass.
  // Never execute its code or send the candidate on a failed precheck.
  const inputs=await Promise.allSettled([prepareSource(src),Promise.resolve().then(()=>precheck?.())]);
  for(const item of inputs)if(item.status!=='fulfilled')throw item.reason;
  const source=inputs[0].value;
  const file=join(dir,'timings.json');
  const log=await open(join(dir,'review.log'),'wx');
  try {
    const ready=join(work,'ready.json');
    const child=spawn('pwsh',['-NoProfile','-File','scripts/review.ps1','-HistoryDirectory',resolve(history),
      '-RequireFullHistory','-TimingPath',file,...(serial?['-Serial']:[]),...(onReady?['-ReadyPath',ready]:[])],
      {windowsHide:true,cwd:src,stdio:['ignore',log.fd,log.fd]});
    const done=new Promise((ok,fail)=>{
      child.once('error',fail);
      child.once('close',status=>status===0?ok():fail(Error('Review failed. See '+dir)));
    });
    if(onReady){
      // Wait for all local merge gates. The final receipt still requires the
      // entire release review, including slow historical migration scenarios.
      const {setTimeout:delay}=await import('node:timers/promises');
      let failure,observed=false;
      done.catch(()=>{});
      // The local full review is already running. A staging error must not
      // strand its child processes or let the ready marker authorize a push.
      try{await onStart?.(source.sha256)}catch(e){failure=e}
      while(child.exitCode===null&&child.signalCode===null){
        await Promise.race([done,delay(1000)]);
        if(failure)break;
        const mark=await json(ready).catch(()=>null);
        if(!mark)continue;
        try{
          assert.equal(mark.sourceSha256,source.sha256);
          await onReady(()=>child.signalCode===null&&(child.exitCode===null||child.exitCode===0));
          observed=true;
        }catch(e){failure=e}
        break;
      }
      await done;
      if(failure)throw failure;
      assert.ok(observed,'No verified merge handoff was observed');
    }else await done;
  }finally{await log.close()}
  const timing=await json(file);
  requireReview(timing,source.sha256,await json(join(src,'scripts','review-history.json')));
  assert.equal(timing.serial,serial);
  const builds=(await readdir(work)).filter(s=>/^review-[a-f0-9]{10}$/.test(s));
  assert.equal(builds.length,1);
  const from=join(work,builds[0],'artifacts'),to=join(dir,'artifacts');
  await mkdir(to);
  for(const name of [...artifacts,'SHA256SUMS.txt'])await copyFile(join(from,name),join(to,name));
  const files=await hashes(to);
  assert.deepEqual(files,await hashes(from));
  const proof={sha,source:source.sha256,version:PRODUCT_VERSION,files,serial,durationMs:timing.durationMs};
  await save(join(dir,'verified.json'),proof);
  console.log('PASS all review gates',JSON.stringify(proof));
  return {dir,proof};
}
export async function readProof(path){
  const dir=resolve(path);
  assert.equal(dirname(dir),home);
  assert.match(basename(dir),/^dg-[0-9A-Za-z]{6}$/);
  assert.equal(await realpath(dir),dir);
  const proof=await json(join(dir,'verified.json'));
  requireReview(await json(join(dir,'timings.json')),proof.source,await json(join(root,'scripts','review-history.json')));
  assert.equal(proof.version,PRODUCT_VERSION);
  assert.deepEqual(proof.files,await hashes(join(dir,'artifacts')));
  return proof;
}
// Only a successful run's disposable child is eligible. Refuse unknown
// links, changed inventories and missing independent archives.
export async function cleanup(path){
  const proof=await readProof(path);
  const work=join(resolve(path),'work');
  assert.equal(await realpath(work),work);
  const {inventory}=await import('./source-check.mjs');
  assert.equal((await inventory(join(work,'src'))).sha256,proof.source);
  const links=[];
  let count=0,bytes=0;
  async function scan(dir){
    for(const name of await readdir(dir)){
      const child=join(dir,name),stat=await lstat(child);
      if(stat.isSymbolicLink()){
        assert.ok(dirname(dir)===work&&/^NativeLab-[a-f0-9]{12}$/.test(basename(dir))&&name==='Redirect');
        assert.equal(await realpath(child),join(dir,'Temp'));
        links.push(child);
      }else if(stat.isDirectory()){
        assert.equal(await realpath(child),child);
        await scan(child);
      }else{
        assert.ok(stat.isFile()&&stat.nlink===1);
        count++;bytes+=stat.size;
      }
    }
  }
  await scan(work);
  for(const link of links)await unlink(link);
  await rm(work,{recursive:true,maxRetries:5});
  await assert.rejects(lstat(work),{code:'ENOENT'});
  const summary={files:count,bytes,links:links.length};
  await save(join(resolve(path),'cleanup.json'),summary);
  console.log('PASS cleanup',summary);
}
