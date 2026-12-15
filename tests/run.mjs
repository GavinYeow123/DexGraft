import {createInterface} from 'node:readline';
import {spawn} from 'node:child_process';
import {readdirSync,realpathSync} from 'node:fs';
import {availableParallelism,tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {batches,failureFile,help,plan} from './profiles.mjs';

const args=process.argv.slice(2);
if ((args.length===1 || args.length===2 && args[0]==='ui') && ['--help','-h','help'].includes(args.at(-1))) {
  console.log(help);
  process.exit(0);
}
const root=fileURLToPath(new URL('../',import.meta.url));
const files=readdirSync(new URL('./',import.meta.url));
let run;
try {
  run=plan(args,files);
} catch (error) {
  console.error(error.message+'\n'+help);
  process.exit(2);
}
const start=performance.now();
const seconds=since=>((performance.now()-since)/1000).toFixed(2)+'s';
console.log('[Powertools] '+run.level+' / '+run.group+(run.preview?' (plan only)':''));
// Hosted Windows can expose the profile temp directory through an 8.3 alias.
// Pass a canonical, runner-owned path to fixtures. The production identity
// checks must continue rejecting redirected paths, including aliases.
const hosted=process.platform==='win32'&&process.env.GITHUB_ACTIONS==='true';
const temp=hosted?realpathSync.native(process.env.RUNNER_TEMP||tmpdir()):'';
const env=hosted?{...process.env,TEMP:temp,TMP:temp}:process.env;
const serial=process.env.DEXGRAFT_SERIAL==='1';
const schedule=batches(run.steps,{serial,hosted,cores:availableParallelism()});

async function execute(step) {
  console.log('node '+step.join(' '));
  if (run.preview) return 0;
  const before=performance.now();
  const unit=step[0]==='--test';
  const label=unit?'unit':'ui '+step.at(-1).slice(8);
  const failed=new Set();
  const status=await new Promise(resolve=>{
    const child=spawn(process.execPath,step,{cwd:root,stdio:['inherit',unit?'pipe':'inherit','inherit'],windowsHide:true,env});
    child.on('error',error=>console.error(error.message));
    if (unit) {
      const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
      lines.on('line',line=>{
        console.log(line);
        const file=failureFile(line,files);
        if (file) failed.add(file);
      });
    }
    child.once('close',code=>resolve(code??1));
  });
  console.log((status?'FAIL ':'PASS ')+label+' in '+seconds(before));
  if (status && unit) {
    const targets=failed.size?[...failed]:step.filter(a=>a.startsWith('tests/')).map(a=>a.slice(6));
    console.error('Diagnostic only: node tests/run.mjs unit '+targets.join(' '));
  }
  return status;
}

for (const batch of schedule) {
  if (batch.length>1) console.log('[parallel] '+batch.length+' isolated processes');
  // Even on failure, let the other process finish and clean up its own fixture.
  const results=await Promise.all(batch.map(execute));
  const failure=results.find(code=>code!==0);
  if (failure) {
    console.error('FAIL '+run.level+' / '+run.group+' after '+seconds(start));
    process.exitCode=failure;
    break;
  }
}
if (!run.preview && !process.exitCode) console.log('Total '+seconds(start));
