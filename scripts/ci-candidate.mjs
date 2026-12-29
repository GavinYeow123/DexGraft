// The staging branch only transports one commit. Its workflow is never run.
// Dispatch on the trusted base, check out the exact object in each CI lane,
// then independently bind main's new export and rebuilt release payloads.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {appendFile,mkdtemp,readFile,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {generateKeyPairSync} from 'node:crypto';
import {actionsRequest,onlineDigest,ownerId,preflightRun,PreflightFailed} from './ci-evidence.mjs';

const shaPattern=/^(?!0{40}$)[0-9a-f]{40}$/;
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',windowsHide:true,timeout:30000}).trim();
export function stagingRef(sha){
  assert.match(sha,shaPattern);
  return 'dg-candidate/'+sha;
}
// Changes to the trust boundary must use an ordinary main full run first.
// A new history pin, version and the corresponding test fixtures are data.
const protectedFiles=['.github/workflows','scripts/ci-candidate.mjs','scripts/ci-stage.mjs','scripts/ci-evidence.mjs',
  'scripts/engineering.mjs','scripts/source-check.mjs','scripts/review-policy.mjs',
  'scripts/review-run.mjs','scripts/review.ps1','scripts/tag-checks.mjs','scripts/publish.mjs',
  'scripts/native-build.ps1','scripts/build.ps1','scripts/sign-release.mjs','scripts/review-schedule.mjs',
  'tests/run.mjs','tests/profiles.mjs','tests/browser-driver.mjs'];
export function eligible(base,sha,run=git){
  if(!shaPattern.test(base)||!shaPattern.test(sha)||base===sha)return false;
  return run('rev-list','--parents','-n','1',sha)===sha+' '+base &&
    !run('diff','--name-only','--no-renames',base,sha,'--',...protectedFiles);
}

function requireMain(env){
  assert.equal(env.GITHUB_REPOSITORY,'GavinYeow123/DexGraft');
  assert.equal(env.GITHUB_REPOSITORY_ID,'1494779399');
  assert.equal(env.GITHUB_REF,'refs/heads/main');
  assert.equal(env.GITHUB_ACTOR_ID,String(ownerId));
  assert.match(env.GITHUB_SHA,shaPattern);
}

export function dispatchTarget(env,run=git){
  requireMain(env);
  assert.equal(env.GITHUB_EVENT_NAME,'workflow_dispatch');
  assert.equal(env.GITHUB_RUN_ATTEMPT,'1');
  const {GITHUB_SHA:base,CANDIDATE:sha}=env;
  assert.match(sha,shaPattern);
  assert.equal(run('rev-parse','HEAD'),base);
  assert.equal(run('rev-parse','origin/main'),base);
  // A main-on-main rehearsal runs the complete checks without a candidate
  // or a tag. Its base equals its target and it can never be promoted.
  if(base===sha)return sha;
  assert(eligible(base,sha,run),'Not an immediate child or changed verification code');
  assert.equal(run('rev-parse','refs/remotes/origin/'+stagingRef(sha)),sha);
  return sha;
}

export async function lookup(env,run=git,request=actionsRequest,exportSource){
  try{
    requireMain(env);
    const {GITHUB_SHA:sha,BASE:base}=env;
    if(env.GITHUB_EVENT_NAME!=='push'||!eligible(base,sha,run))return null;
    if(run('rev-parse','HEAD')!==sha||run('rev-parse','origin/main')!==sha)return null;
    const prepare=exportSource??(await import('./publish.mjs')).prepareSource;
    // Export is local. Overlap it with the first read, but never leave a
    // writer running in the checkout when taking the full fallback.
    const [source,metadata]=await Promise.allSettled([
      prepare(resolve('work/preflight')),Promise.resolve().then(()=>request('/actions/workflows/ci.yml'))
    ]);
    if(source.status!=='fulfilled'||metadata.status!=='fulfilled')return null;
    const result=await preflightRun({sha,base,digest:source.value.sha256,request,workflow:metadata.value});
    if(!result||result.pending)return null;
    assert.equal(run('rev-parse','refs/remotes/origin/'+stagingRef(sha)),sha);
    return result;
  }catch(error){
    if(error instanceof PreflightFailed)throw error;
    return null; // Absent or unverifiable evidence runs all main jobs.
  }
}

// Rebuild every deterministic input on main. No artifact or executable is
// imported from the candidate. The tag repeats the same check before reuse.
async function measurePayloads(build){
  const {assemble}=await import('./publish.mjs');
  const {PRODUCT_VERSION}=await import('../src/settings.mjs');
  const {historyPlan}=await import('./review-policy.mjs');
  const {createSourceArchive}=await import('../tests/source-archive.mjs');
  const {synthetic}=historyPlan(JSON.parse(await readFile(new URL('review-history.json',import.meta.url))));
  const root=await mkdtemp(join(await realpath(tmpdir()),'dg-rebuild-'));
  try{
    const sourceZip=join(root,'DexGraft-'+PRODUCT_VERSION+'-Source.zip');
    await createSourceArchive(sourceZip);
    const {privateKey,publicKey}=generateKeyPairSync('ed25519');
    const assets=await assemble({build:resolve(build),sourceZip,privateKey,tag:'v'+PRODUCT_VERSION},publicKey);
    return onlineDigest(assets,synthetic);
  }finally{await rm(root,{recursive:true,maxRetries:4})}
}

export async function rebuiltPayloads(build,expected){
  assert.match(expected,/^[a-f0-9]{64}$/);
  const actual=await measurePayloads(build);
  assert.equal(actual,expected,'Candidate and main payloads disagree');
  return actual;
}

async function cli(){
  const env=process.env;
  const output=(name,value)=>appendFile(env.GITHUB_OUTPUT,name+'='+value+'\n');
  switch(process.argv[2]){
    case 'dispatch':{
      const target=dispatchTarget(env);
      await output('target',target);
      await output('scope','release');
      break;
    }
    case 'lookup':{
      const result=await lookup(env);
      if(result){
        await output('binding',result.base+' '+result.id+' '+result.attempt);
        await output('online',result.online);
        await output('digest',result.digest);
        console.log('Verified independent preflight',result.id,'on base',result.base);
      }else console.log('Running the full main checks');
      break;
    }
    case 'rebuild':
      await output('digest',await rebuiltPayloads(process.argv[3],env.EXPECTED_ONLINE));
      break;
    // An early main build produces only a measurement. The independent
    // windows gate compares it with impact's verified preflight or the
    // full fallback. Never emit an approval or import a candidate artifact.
    case 'measure':
      requireMain(env);
      assert.equal(env.GITHUB_EVENT_NAME,'push');
      await output('digest',await measurePayloads(process.argv[3]));
      break;
    default:throw Error('Unexpected CI mode');
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await cli();
