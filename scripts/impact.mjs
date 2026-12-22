// A fast signal only. A successful focused run is never proof of release readiness.
import {execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,rm,readFile,lstat} from 'node:fs/promises';
import {join,dirname,resolve,relative} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {prepareSource} from './publish.mjs';
import {inventory} from './source-check.mjs';

const root=dirname(dirname(fileURLToPath(import.meta.url)));
const docs=/^(?:(?:README(?:\.en|\.zh-CN)?|CONTRIBUTING|CODE_OF_CONDUCT|AGENTS)\.md|docs\/(?:showcase|roadmap)\.(?:en|zh-CN)\.md|docs\/showcase\/[A-Za-z0-9_.\/-]+\.(?:png|webp))$/;
const features=[
  ['quota',/^quota-(?:chart|history|reader|refresh|ui)\./],
  ['context',/^context(?:-ui)?\./],['speed',/^(?:speed|insights|insights-ui)\./],
  ['rail',/^(?:sidebar|rail-entry)\./],['overview',/^overview(?:-cache)?\./],
  ['pricing',/^(?:cost|price-feed)\./],['stats',/^(?:stats-ui|local-stats|export)\./],
  ['compaction',/^compaction-ui\./],['model',/^model-cache\./]
];
// Diff against the last public tag, not just the version-bump commit.
// Installer captions and the bundled Getting Started guide are packaging
// metadata. A functional Program.cs change still needs a native release.
export function releasePlan(files,programChanged=true){
  const nativeChanges=files.filter(path=>
    path==='native/Program.cs'?programChanged:
    path!=='native/START-HERE.txt' && /^(?:native\/|bootstrap\/|src\/(?:version-store\.mjs|shortcuts\.ps1|windows\.ps1|release-source\.mjs)$|scripts\/(?:native-build|build)\.ps1$)/.test(path));
  return {recommended:nativeChanges.length?'full':'adapter',nativeChanges};
}
export function programBody(source){
  return source.replace(/^(?:\[assembly: AssemblyInformationalVersion\("[^"\r\n]+"\)\]| internal static string Revision \{ get \{return T\("[^"\r\n]*","[^"\r\n]*"\);\} \})\r?$/gm,'');
}
export function classify(paths){
  const full={level:'full',modules:[]};
  if(!paths.length)return full;
  const modules=new Set();
  let layout=false;
  for(const file of paths){
    if(file.split('/').some(x=>!x||x==='.'||x==='..'))return full;
    if(docs.test(file))continue;
    if(!/^src\/[a-z0-9-]+\.(?:m?js|css)$/.test(file))return full;
    const feature=features.find(([,pattern])=>pattern.test(file.slice(4)));
    if(!feature)return full;
    modules.add(feature[0]);
    layout ||= file.endsWith('.css')||file.endsWith('.js');
  }
  if(modules.size>1)return full;
  return {level:modules.size?'standard':'docs',modules:[...modules],layout};
}
export function changes(base,head){
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true});
  if(![base,head].every(x=>/^[a-f0-9]{40}$/.test(x)&&!/^0+$/.test(x)))return [];
  try {
    const tracked=git('diff','--name-only','--no-renames','-z',base,head,'--').split('\0');
    return tracked.filter(Boolean);
  } catch{return []}
}
export async function checkDocs(paths){
  for(const file of paths.filter(f=>docs.test(f)&&f.endsWith('.md'))){
    const path=join(root,file);
    const body=await readFile(path,'utf8').catch(e=>{if(e.code!=='ENOENT')throw e});
    if(body===undefined)continue; // Deletions still go through the full hosted check.
    if(!body.trim()||/^<{7} /m.test(body))throw Error('Invalid document '+file);
    for(const [,href] of body.matchAll(/\[[^\]\r\n]*\]\(([^)\s]+)\)/g)){
      if(/^(?:https?:|#|mailto:)/.test(href))continue;
      const target=resolve(dirname(path),decodeURIComponent(href.split(/[?#]/)[0]));
      const local=relative(root,target);
      if(local.startsWith('..')||local.includes(':')||!(await lstat(target)).isFile())
        throw Error('Invalid local link in '+file+': '+href);
    }
  }
}
export async function runImpact(paths,ci=false,delivery=false){
  const selection=classify(paths);
  console.log(JSON.stringify({changed:paths.length,...selection}));
  const names=new Set((await readFile(join(root,'scripts/source-files.txt'),'utf8')).trim().split(/\r?\n/));
  for(const name of paths){
    if(!/^(src|bootstrap|native|scripts|tests)\//.test(name)||names.has(name))continue;
    if(await lstat(join(root,name)).catch(e=>{if(e.code!=='ENOENT')throw e}))
      throw Error('Missing from scripts/source-files.txt: '+name);
  }
  if(ci&&selection.level==='full'){console.log('Full verification runs in the required Windows job.');return;}
  const work=join(root,'work');
  await mkdir(work,{recursive:true});
  const parent=await mkdtemp(join(work,'impact-'));
  const dir=join(parent,'work','src');
  const before=await prepareSource(dir);
  const env={...process.env,CODEX_HOME:dir+'-home',CODEX_THREAD_ID:'',NODE_OPTIONS:'',NODE_PATH:''};
  await mkdir(env.CODEX_HOME);
  const execute=(...args)=>execFileSync(process.execPath,['tests/run.mjs',...args],
    {cwd:dir,env,stdio:'inherit',windowsHide:true});
  await checkDocs(paths);
  if(selection.level==='full'){
    execute('full');
    if(delivery){
      const opts={cwd:dir,env,stdio:'inherit',windowsHide:true};
      const ps=file=>execFileSync('pwsh',['-NoProfile','-File','tests/'+file+'.ps1'],opts);
      ps('native-language');
      ps('native-process');
      const build=join(parent,'work','build');
      execFileSync('pwsh',['-NoProfile','-File','scripts/build.ps1','-NodePath',process.execPath,'-Destination',build],opts);
      execFileSync(process.execPath,['tests/verify-delivery.mjs',build],opts);
    }
  }
  else if(selection.level==='standard'){
    if(selection.layout)execute('light');
    execute('standard',...selection.modules);
  }
  if((await inventory(dir)).sha256!==before.sha256)throw Error('Source changed during checks');
  console.log('PASS inventory',before.files,before.sha256);
  // Only our fresh, unchanged export and synthetic home. Keep both on failure.
  await rm(parent,{recursive:true,maxRetries:4});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [mode,base,head,...other]=process.argv.slice(2);
  if(mode!=='--ci'||other.length)throw Error('Expected --ci BASE HEAD');
  await runImpact(changes(base,head),true);
}
