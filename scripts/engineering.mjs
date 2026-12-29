// Separate developer actions and explicitly authorized release actions.
// No command creates a release locally, accepts a signing key or force pushes.
import assert from 'node:assert/strict';
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,writeFile,rm} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as pause} from 'node:timers/promises';
import {changes,runImpact,programBody,releasePlan} from './impact.mjs';
import {dailyReceipt} from './impact-receipt.mjs';
import {historyPlan,priorityTags} from './review-policy.mjs';
import {startRun,review,cleanup,readProof} from './review-run.mjs';
import {prepareSource} from './publish.mjs';
import {actionsRequest,verifiedRun} from './ci-evidence.mjs';
import {independent,mergeBarrier,publicationChecks,mainStatus,readAction,retireCandidate,stageCandidate,waitCandidate} from './ci-stage.mjs';
import {audit} from './audit-release.mjs';
import {RELEASE} from '../src/release-source.mjs';
import {PRODUCT_VERSION,VERSION,NATIVE_BASE} from '../src/settings.mjs';
import {compareVersions,installable} from '../src/update-package.mjs';

const root=dirname(dirname(fileURLToPath(import.meta.url)));
const [kind,action,...args]=process.argv.slice(2);
const repo=RELEASE.repo,tag='v'+PRODUCT_VERSION;
const command=(tool,...params)=>execFileSync(tool,params,{cwd:root,encoding:'utf8',windowsHide:true,
  timeout:120000,stdio:['ignore','pipe','inherit']}).trimEnd();
const git=(...params)=>command('git',...params);
const api=path=>JSON.parse(command('gh','api','repos/'+repo+path));
// Keep normal CLI authentication. When the caller already supplies a GitHub
// token, reuse fetch's HTTPS connection for Actions GETs, not a response cache.
const exec=promisify(execFile);
const runOptions={cwd:root,encoding:'utf8',windowsHide:true,timeout:120000};
const transport=process.env.GH_TOKEN?actionsRequest:async path=>{
  const result=await exec('gh',['api','repos/'+repo+path],{...runOptions,maxBuffer:4*1024*1024});
  return JSON.parse(result.stdout);
};
const actions=path=>readAction(path,transport);
async function timed(stage,fn){
  const start=performance.now();
  try{return await fn()}
  finally{console.log('[timing] '+stage+' '+Math.round(performance.now()-start)+'ms')}
}
const head=()=>git('rev-parse','HEAD');
const main=()=>git('rev-parse','origin/main');
const clean=()=>assert.equal(git('status','--porcelain','--untracked-files=all'),'','Commit or isolate local changes first');
const identity=/^[0-9]+\+[a-zA-Z0-9-]+@users\.noreply\.github\.com$|^[a-zA-Z0-9-]+@users\.noreply\.github\.com$/i;
const confirmed=sha=>assert.ok(/^[a-f0-9]{40}$/.test(sha)&&sha===head(),'Expected the exact reviewed HEAD');
function origin(){
  for(const options of [[],['--push']]){
    const url=git('remote','get-url',...options,'--all','origin');
    assert.ok(['https://github.com/'+repo+'.git','git@github.com:'+repo+'.git'].includes(url),'Unexpected origin');
  }
}

async function liveMain(){
  origin();
  const {stdout}=await exec('git',['ls-remote','origin','refs/heads/main'],runOptions);
  const sha=main();
  assert.equal(stdout.trimEnd(),sha+'\trefs/heads/main','Local tracking branch differs from live main');
  return sha;
}
async function checkRemote(){
  origin();
  // The two independent reads use the already pinned repository URLs.
  // Drain both, then re-read the live ref before admitting any write.
  const results=await Promise.allSettled([
    exec('gh',['api','repos/'+repo],runOptions),
    exec('git',['fetch','--no-tags','origin','main'],runOptions)
  ]);
  for(const item of results)if(item.status!=='fulfilled')throw item.reason;
  const r=JSON.parse(results[0].value.stdout);
  assert.ok(r.id===1494779399&&r.full_name===repo&&r.default_branch==='main'&&!r.private);
  return liveMain();
}
async function checkRange(sha){
  clean();confirmed(sha);
  const base=await checkRemote();
  return validateRange(sha,base);
}
function validateRange(sha,base){
  assert.equal(main(),base,'Main changed during range check');
  git('merge-base','--is-ancestor',base,sha);
  assert.notEqual(sha,base,'Already on main');
  git('diff','--check',base,sha);
  for(const email of git('log','--format=%ae%n%ce',base+'..'+sha).split(/\r?\n/)){
    assert.ok(identity.test(email),'Review unpublished Git author / committer email privacy');
  }
  return changes(base,sha);
}
function receipt(sha,base){
  const path=git('rev-parse','--path-format=absolute','--git-path','dexgraft-daily.bin');
  return dailyReceipt(path,{root,sha,base});
}
async function pushMain(sha,base,healthy){
  if(base){
    validateRange(sha,base);
    assert(healthy(),'Review failed before push');
  }else await checkRange(sha);
  origin();clean();confirmed(sha);
  git('-c','push.followTags=false','push','--no-follow-tags','origin',sha+':refs/heads/main');
  // Discovery can run while Git independently confirms the exact push.
  // It cannot authorize the tag or stand in for this live ref check.
  const [,first]=await independent(async()=>{
    const {stdout}=await exec('git',['ls-remote','origin','refs/heads/main'],runOptions);
    assert.equal(stdout.trimEnd(),sha+'\trefs/heads/main');
    console.log('Verified main',sha);
  },()=>mainStatus(sha,transport));
  return first;
}
async function follow(sha,signal,first){
  const until=Date.now()+45*60000;
  while(Date.now()<until){
    const item=first??await mainStatus(sha,transport,{signal});
    first=undefined;
    if(item?.head_sha===sha&&item.status==='completed'){
      console.log(item.html_url,item.conclusion);
      assert.equal(item.conclusion,'success');
      return {id:item.id,attempt:item.run_attempt};
    }
    await pause(item?.status==='in_progress'?3000:6000,undefined,{signal});
  }
  throw Error('Timed out waiting for complete Windows CI');
}
function versions(){
  console.log(command(process.execPath,'scripts/initialize.mjs','--versions'));
}
async function checkProof(sha,dir){
  const proof=await readProof(dir);
  assert.equal(proof.sha,sha);
  const temp=await startRun(),src=join(temp,'work','src');
  const {sha256}=await prepareSource(src);
  assert.equal(proof.source,sha256);
  await rm(temp,{recursive:true,maxRetries:4});
  return sha256;
}
function planSince(since){
  assert.match(since,/^[a-f0-9]{40}$/);
  git('merge-base','--is-ancestor',since,head());
  const files=git('diff','--name-only','--no-renames','-z',since,head(),'--').split('\0').filter(Boolean);
  const body=sha=>programBody(git('show',sha+':native/Program.cs'));
  const program=files.includes('native/Program.cs') && body(since)!==body(head());
  return {files,...releasePlan(files,program)};
}
function publicPriority(latest){
  const tags=command('gh','api','repos/'+repo+'/releases?per_page=100','--jq','[.[] | {tag_name,draft,prerelease}]');
  return priorityTags(JSON.parse(tags),latest);
}
async function metadata(path,filter){
  const result=await exec('gh',['api','repos/'+repo+path,'--jq',filter],runOptions);
  return JSON.parse(result.stdout);
}
async function checkPredecessor(){
  const [latest,history]=await independent(
    ()=>metadata('/releases/latest','{tag_name}'),
    async()=>JSON.parse(await readFile(join(root,'scripts/review-history.json'))));
  const prior=latest.tag_name;
  const tags=priorityTags(await metadata('/releases?per_page=100','[.[] | {tag_name,draft,prerelease}]'),prior);
  const matrix=historyPlan(history);
  assert.deepEqual(matrix.recent.map(id=>history.find(row=>row.id===id).version),tags,
    'Pin all three current stable predecessors before review and publication');
  const previous=history.find(h=>h.version===prior&&h.online);
  assert.ok(previous,'Add the latest stable release to the migration matrix');
  const {sha:since}=await metadata('/commits/refs/tags/'+prior,'{sha}');
  assert.match(since,/^[0-9a-f]{40}$/);
  if(previous.native===NATIVE_BASE){
    const plan=planSince(since);
    assert.deepEqual(plan.nativeChanges,[],'Native changes require a new compatible base or a separate release');
    assert.ok(compareVersions(VERSION,previous.adapter)>0,'Advance the adapter for an incremental release');
  }
  assert.ok(compareVersions(PRODUCT_VERSION,prior.slice(1))>0,'Advance the product version');
  return {prior,since,tags};
}
async function prepare(){
  await checkRemote();versions();
  const latest=api('/releases/latest').tag_name;
  assert.ok(latest.startsWith('v')&&installable(latest.slice(1)));
  const since=api('/commits/refs/tags/'+latest).sha;
  assert.match(since,/^[a-f0-9]{40}$/);
  git('merge-base','--is-ancestor',since,head());
  const dir=await startRun();
  const history=JSON.parse(await readFile(join(root,'scripts/review-history.json')));
  const priority=publicPriority(latest);
  const draft={latest,candidate:tag,adapter:VERSION,native:NATIVE_BASE,sha:head(),
    priority,missingPriority:priority.filter(t=>!history.some(h=>h.version===t&&h.online)),
    historyPlan:historyPlan(history),
    versionAdvanced:compareVersions(PRODUCT_VERSION,latest.slice(1))>0,
    previousCovered:history.some(h=>h.version===latest&&h.online),
    ...planSince(since),commits:git('log','--format=%h %s',since+'..HEAD').split(/\r?\n/).filter(Boolean)};
  const summary=draft.commits.map(c=>'- '+c).join('\n');
  await writeFile(join(dir,'prepare.json'),JSON.stringify(draft,null,2)+'\n',{flag:'wx'});
  await writeFile(join(dir,'notes.md'),'# DexGraft '+tag+' · 草稿 / Draft\n\n## 更新内容 / Changes\n\n'+
    summary+'\n\n## 安装与回退 / Installation and rollback\n\n'+latest+' → '+tag+' · Setup / Portable\n',{flag:'wx'});
  console.log('Review version, migration coverage and release notes before publication.',draft);
}
async function verifyRelease(history,option){
  assert.ok(history,'Supply the pinned ZIP directory');
  const sha=head();
  clean();versions();
  let onReady,onStart,precheck,ci,stage,base,previous,observed;
  const controller=new AbortController();
  if(option?.startsWith('--merge-tested=')){
    assert.equal(option,'--merge-tested='+sha);
    origin();
    precheck=()=>timed('candidate prerequisites',async()=>{
      [base,previous]=await independent(async()=>{
        const initial=await checkRemote();
        validateRange(sha,initial);
        return initial;
      },checkPredecessor);
      clean();confirmed(sha);
      assert.equal(main(),base);
    });
    onStart=digest=>timed('candidate dispatch',()=>{
      clean();confirmed(sha);
      stage=stageCandidate({base,sha,digest,git,user:()=>Number(command('gh','api','user','--jq','.id')),
        dispatch:(...args)=>command('gh',...args)});
    });
    onReady=async healthy=>{
      const result=await mergeBarrier({
        base,healthy,live:liveMain,
        proof:()=>timed('candidate wait and proof',()=>waitCandidate(stage,actions)),
        prepare:()=>timed('prepare fast-forward',()=>checkRange(sha))
      });
      console.log(result?'PASS Windows preflight '+result.id:'No trusted preflight. Main checks still required.');
      const first=await timed('main handoff',()=>pushMain(sha,base,healthy));
      ci=timed('main checks',()=>follow(sha,controller.signal,first)).catch(error=>{
        if(!controller.signal.aborted)console.error('Main CI failed. Waiting for independent review tasks to finish safely.');
        return error;
      });
    };
  }else assert.ok(!option||option==='--serial');
  try{
    const result=await review(history,sha,option==='--serial',onReady,onStart,precheck);
    clean();confirmed(sha);
    if(onReady){
      observed=await ci;
      if(observed instanceof Error)throw observed;
      assert.ok(observed?.id&&observed.attempt,'Missing main run');
      try{retireCandidate(stage,git)}catch{console.warn('Retained staging branch for',sha)}
    }
    return {dir:result.dir,previous,observed};
  }finally{controller.abort()}
}
const usage=[
 'Dev.cmd check | plan | test | merge <tested-sha> [review-directory] | cleanup <review-directory>',
 'Release.cmd prepare | verify <history-directory> [--serial | --merge-tested=<exact-sha>]',
 'Release.cmd publish <vVersion> <exact-sha> <review-directory> | audit <history-directory>',
 'Release.cmd publish <vVersion> <exact-sha> --verify-and-merge=<history-directory>'
].join('\n');
const mode=kind+' '+action;
assert.ok(!process.env.DEXGRAFT_SIGNING_KEY,'Local automation never accepts production keys');
if(mode==='dev check'&&!args.length){
  await checkRemote();versions();
  const author=git('var','GIT_AUTHOR_IDENT').split('<').at(-1).split('>')[0];
  console.log('GitHub noreply identity:',identity.test(author),'| Node',process.version);
  console.log(git('status','-sb'),git('worktree','list'));
  const workflows=git('diff','--name-only','origin/main','--','.github/workflows');
  if(workflows){
    const scopes=command('gh','api','-i','user').match(/^x-oauth-scopes:\s*([^\r\n]*)/im)?.[1];
    console.log('Workflow changes. CLI workflow scope:',scopes?scopes.split(/,\s*/).includes('workflow'):'unconfirmed');
  }
}else if(['dev test','dev plan'].includes(mode)&&!args.length){
  const base=main();
  const paths=git('diff','--no-renames','--name-only','-z',base,'--')+'\0'+git('ls-files','--others','--exclude-standard','-z');
  const sha=head(),files=paths.split('\0').filter(Boolean);
  const cache=action==='test'&&sha!==base&&!git('status','--porcelain','--untracked-files=all');
  await runImpact(files,{preview:action==='plan',save:cache?plan=>{
    clean();confirmed(sha);
    if(main()===base)receipt(sha,base).save(plan);
  }:undefined});
}else if(mode==='dev merge'&&[1,2].includes(args.length)){
  const [sha,dir]=args;
  const files=await checkRange(sha);
  if(dir)await checkProof(sha,dir);
  else{
    await runImpact(files,{consume:receipt(sha,main()).consume});
  }
  const first=await pushMain(sha);
  await follow(sha,undefined,first);
}else if(mode==='dev cleanup'&&args.length===1){
  await cleanup(args[0]);
}else if(mode==='release prepare'&&!args.length){
  await prepare();
}else if(mode==='release verify'&&[1,2].includes(args.length)){
  await verifyRelease(...args);
}else if(mode==='release publish'&&args.length===3){
  const [requested,sha,proof]=args;
  clean();confirmed(sha);versions();
  assert.equal(requested,tag);
  // Only the publish verb may opt into chaining. Verify/merge alone can
  // never reach tag creation, including when run with --merge-tested.
  const chain='--verify-and-merge=';
  const {dir,previous,observed}=proof.startsWith(chain)?
    await verifyRelease(proof.slice(chain.length),'--merge-tested='+sha):{dir:proof};
  clean();confirmed(sha);origin();
  const final=await timed('tag prerequisites',()=>publicationChecks({
    local:()=>timed('verify local proof',()=>checkProof(sha,dir)),
    remote:async()=>assert.equal(await checkRemote(),sha),
    history:()=>timed('stable predecessors',checkPredecessor),
    proof:(digest,beforeFinal)=>timed('final CI proof',async()=>{
      const result=await verifiedRun({sha,digest,request:actions,beforeFinal,details:true});
      if(observed&&result)assert.deepEqual({id:result.id,attempt:result.attempt},observed,'Main CI changed after verification');
      return result;
    })
  }));
  if(previous)assert.deepEqual(final,previous,'Stable releases changed during review');
  assert.equal(main(),sha);
  assert.equal(git('tag','--list',tag),'');
  origin();clean();confirmed(sha);
  // Check main and tag absence in the same fresh Git advertisement.
  assert.equal(git('ls-remote','origin','refs/heads/main','refs/tags/'+tag),sha+'\trefs/heads/main');
  await timed('tag creation and push',()=>{
    git('tag',tag,sha);
    git('push','--no-follow-tags','origin','refs/tags/'+tag+':refs/tags/'+tag);
  });
  console.log('Monitor the signed release, then run Release.cmd audit with the pinned archives.');
}else if(mode==='release audit'&&args.length===1){
  clean();await checkRemote();confirmed(api('/commits/refs/tags/'+tag).sha);
  await audit(await startRun(),resolve(args[0]));
}else{
  console.log(usage);
  if(action&&action!=='--help')process.exitCode=2;
}
