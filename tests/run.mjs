import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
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
for (const step of run.steps) {
  console.log('node '+step.join(' '));
  if (run.preview) continue;
  const before=performance.now();
  const child=spawnSync(process.execPath,step,{cwd:root,stdio:'inherit',windowsHide:true});
  if (child.error) console.error(child.error.message);
  if (child.status!==0) {
    console.error('FAIL '+run.level+' / '+run.group+' after '+seconds(start));
    process.exit(child.status || 1);
  }
  console.log('PASS in '+seconds(before));
}
if (!run.preview) console.log('Total '+seconds(start));
