import {spawnSync} from 'node:child_process';
import {readdirSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {help,plan} from './profiles.mjs';

const args=process.argv.slice(2);
if ((args.length===1 || args.length===2 && args[0]==='ui') && ['--help','-h','help'].includes(args.at(-1))) {
  console.log(help);
  process.exit(0);
}
const root=fileURLToPath(new URL('../',import.meta.url));
let run;
try {
  run=plan(args,readdirSync(new URL('./',import.meta.url)));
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
for (const step of run.steps) {
  if(hosted&&step[0]==='--test')step.splice(1,0,'--test-concurrency=2');
  console.log('node '+step.join(' '));
  if (run.preview) continue;
  const before=performance.now();
  const child=spawnSync(process.execPath,step,{cwd:root,stdio:'inherit',windowsHide:true,env});
  if (child.error) console.error(child.error.message);
  if (child.status!==0) {
    console.error('FAIL '+run.level+' / '+run.group+' after '+seconds(start));
    process.exit(child.status || 1);
  }
  console.log('PASS in '+seconds(before));
}
if (!run.preview) console.log('Total '+seconds(start));
