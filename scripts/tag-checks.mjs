// The three pre-signing labs read the same build. Their writable homes,
// fixtures, recovery locks and temporary signing keys must be independent.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,readFile,realpath,rm} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {PRODUCT_VERSION} from '../src/settings.mjs';
import {inventory} from './source-check.mjs';

const source=dirname(dirname(fileURLToPath(import.meta.url)));
const work=dirname(source);
const prefix='DexGraft-'+PRODUCT_VERSION;
const zip=prefix+'-Portable-x64.zip';
const setup=prefix+'-Setup-x64.exe';

export function tagLabs(build,proof){
  assert.match(proof,/^--tag-proof=(?:[a-f0-9]{64})?$/);
  return [
    {name:'online',tool:process.execPath,args:['tests/verify-online.mjs',build,proof]},
    {name:'worker',tool:process.execPath,args:['tests/worker-lab.mjs']},
    {name:'native',tool:'pwsh.exe',args:['-NoProfile','-NonInteractive','-File','tests/native-lab.ps1','-Zip',join(build,zip)]}
  ];
}

export function labEnvironment(env,home){
  const local=Object.fromEntries(Object.entries(env).filter(([key])=>
    !/TOKEN|SECRET|PASSWORD|KEY|^GITHUB_|^ACTIONS_|^RUNNER_|^DEXGRAFT_|^CODEX_|^NODE_|^(TEMP|TMP)$/i.test(key)));
  return {...local,CODEX_HOME:join(home,'home'),TEMP:home,TMP:home,NODE_USE_ENV_PROXY:'0',
    ...(env.DEXGRAFT_SERIAL==='1'?{DEXGRAFT_SERIAL:'1'}:{})};
}

// A zero exit from a wrapper that never ran its test is not a pass.
export function checkOutput(name,output){
  if(name==='worker')assert.match(output,/^PASS independent cold-start worker,/m);
  else if(name==='native'){
    const count=/^PASS native install, registration rollback, .*: (\d+) checks\./m.exec(output);
    assert(count&&Number(count[1])>=290,'Missing native assertions');
  }else{
    assert.equal(name,'online');
    for(const form of ['setup','portable']){
      for(const number of [0,1,2]){
        const version=PRODUCT_VERSION.split('.')[0]+'.0.0-alpha.'+number;
        assert(output.includes('PASS '+form+' synthetic '+version+' to '+PRODUCT_VERSION+' '));
      }
      assert(output.includes('PASS '+form+' interrupted recovery resumed by native worker'));
      assert(output.includes('PASS '+form+' cold full upgrade, data preservation'));
    }
  }
}

async function execute({name,tool,args}){
  const dir=await mkdtemp(join(work,'check-'+name+'-'));
  const env=labEnvironment(process.env,dir);
  await mkdir(env.CODEX_HOME);
  const start=performance.now();
  console.log('START pre-signing check',name);
  await new Promise((ok,fail)=>{
    const child=spawn(tool,args,{cwd:source,env,windowsHide:true,stdio:['ignore','pipe','inherit']});
    let output='';
    child.stdout.setEncoding('utf8').on('data',chunk=>{output+=chunk;process.stdout.write(chunk)});
    child.once('error',fail);
    child.once('close',(status,signal)=>status===0?ok(output):fail(Error(name+' failed: '+(signal??status))));
  }).then(output=>checkOutput(name,output));
  await rm(dir,{recursive:true,maxRetries:5});
  console.log('PASS pre-signing check',name,Math.round(performance.now()-start)+'ms');
}

export async function runChecks(labs,launch=execute,serial=false){
  if(serial){
    for(const lab of labs)await launch(lab);
    return;
  }
  // A failure must not race the signing step or the other labs' cleanup.
  const results=await Promise.allSettled(labs.map(async lab=>launch(lab)));
  const errors=results.filter(x=>x.status==='rejected').map(x=>x.reason);
  if(errors.length)throw new AggregateError(errors,'Pre-signing checks failed');
}

async function snapshot(build){
  const hash=async name=>createHash('sha256').update(await readFile(join(build,name))).digest('hex');
  return {source:(await inventory(source)).sha256,setup:await hash(setup),portable:await hash(zip)};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [directory,proof,...other]=process.argv.slice(2);
  assert(!other.length&&!process.env.DEXGRAFT_SIGNING_KEY);
  assert.equal(basename(work),'work');
  const build=resolve(directory);
  assert.equal(dirname(build),work);
  assert.equal(await realpath(build),build);
  const before=await snapshot(build);
  await runChecks(tagLabs(build,proof),execute,process.env.DEXGRAFT_SERIAL==='1');
  assert.deepEqual(await snapshot(build),before,'Source or delivery changed during pre-signing checks');
}
