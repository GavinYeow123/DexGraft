// Daily checks are not evidence of release readiness.
import {execFileSync,spawn} from 'node:child_process';
import {mkdtemp,mkdir,rm,readFile,lstat} from 'node:fs/promises';
import {join,dirname,resolve,relative} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {prepareSource} from './publish.mjs';
import {inventory} from './source-check.mjs';
import {runGroups} from './review-schedule.mjs';

const root=dirname(dirname(fileURLToPath(import.meta.url)));
const docs=/^(?:[\w.-]+\.md|docs\/(?!brand\/).+|\.(?:github\/(?:ISSUE_TEMPLATE\/.+|PULL_REQUEST_TEMPLATE\.md)|gitignore)|LICENSE|licenses\/.+|native\/START-HERE\.txt)$/;
// Each match contributes unit files, browser groups and/or native checks.
// UI changes do not need parser tests just because their labels mention a feature.
const benchmark=/^(?:src\/(?:render-assets\.mjs|bridge\.mjs|feature-ui\.js|quota-(?:chart|review)\.|request-history\.)|tests\/perf-(?:render|mount)\.mjs$)/;
const routes=[
  [/^tests\/v1-(?:fixture|render)\.mjs$/,'product-release live-update upgrade-flow native-runtime'],
  [/^src\/(?:adapter-bundles|product-release|update-package|version-store|lifecycle|keke-assets)\.mjs$|^scripts\/(?:sign-release|publish|package-capacity)\.mjs$|^tests\/(?:signed-product|verify-online|verify-release-notices)\.mjs$/,
    'adapter-bundles bundle-capacity bundle-flow package-capacity product-release publish live-update upgrade-flow store-guard review-run'],
  [/^src\/adapter-bundles\.mjs$/,'updates native-transfer native-runtime review-history build'],
  [/^src\/(?:feature-ui\.js|render-assets\.mjs)|^scripts\/render-capacity\.mjs$/,'render-assets package-capacity core locale live-update page-reload privacy-boundaries','quick english panel rail watch'],
  [/^src\/request-(?:analysis|signals)\.mjs$/,'request-analysis request-signals overview privacy-policy privacy-boundaries overview-after-boot','quick settings rail stats watch'],
  [/^src\/request-history\./,'model-cache','quick english settings rail stats watch'],
  [/^scripts\/package-capacity\.mjs$/,'package-capacity publish upgrade-flow'],
  [/^src\/bridge\.mjs$/,'render-assets package-capacity live-update upgrade-flow'],
  [/^src\/keke-.*\.mjs$|^tests\/keke-browser\.mjs$/,'keke','binding settings panel'],
  [/^src\/keke-(?:assets|success|failure|ext|extra-[a-z0-9]+)\.mjs$/,'publish product-release review-run upgrade-flow'],
  [/^docs\/brand\//,'build-icons'],
  [/^src\/(?:tasks-ui|sessions-ui|agent-overview)\./,'','settings'],
  [/^src\/locale.*\.js$|^tests\/detail-en\.mjs$/,'','english'],
  [/^src\/(?:privacy-ui|panel-ui|widget)\.|^tests\/(?:privacy-layout|privacy-fixture)\./,'','quick'],
  [/^src\/(?:widget\.|panel(?:-ui)?\.|thinking|agent-status|model-cache-ui)|^tests\/(?:modules|thinking)\./,'','settings'],
  [/^src\/(?:panel(?:-ui)?\.|context(?:-ui)?\.|quota-(?:ui|chart)|center\.css)|^tests\/(?:quota-layout|panel-design)\./,'','panel'],
  [/^src\/(?:center\.|agent-overview|rail-entry|release-ui)|^tests\/release-layout\./,'','rail'],
  [/^src\/(?:stats-ui|export-ui)|^tests\/stats-layout\./,'','stats'],
  [/^src\/insights-ui|^tests\/insights-layout\./,'','speed'],
  [/^src\/compaction-ui|^tests\/compaction-layout\./,'','compaction'],
  [/^src\/model-cache-ui|^tests\/model-cache-layout\./,'','model'],
  [/^src\/widget\./,'','composer'],
  [/^src\/quota-.*\.mjs$/,'quota-history quota-pace quota-reader quota-refresh','panel'],
  [/^src\/quota-review\./,'quota-review render-assets package-capacity','panel english'],
  [/^src\/(?:quota-(?:history|reader|notes|cycles|ui)|overview|telemetry|bridge|runner)\./,'quota-review','panel'],
  [/^src\/overview.*\.mjs$/,'overview overview-cache overview-after-boot','rail'],
  [/^src\/overview-cache\.mjs$/,'quota-review cache-policy privacy-policy privacy-boundaries','quick watch'],
  [/^src\/(?:price-feed|cost)\.mjs$/,'cost price-feed','rail'],
  [/^src\/(?:speed|insights|timing).*\.mjs$/,'speed.cases insights.cases speed-trend speed-extras','speed'],
  [/^src\/(?:composition|children)\.mjs$/,'children composition projection','panel'],
  [/^src\/(?:telemetry|rollout|compaction)\.mjs$/,'telemetry projection core overview-after-boot','binding compaction'],
  [/^src\/local-stats\.mjs$/,'local-stats.cases export.cases','stats'],
  [/^src\/model-cache\.mjs$/,'model-cache','model'],
  [/^src\/privacy\.mjs$/,'privacy-boundaries privacy-policy cache-policy','quick'],
  [/^src\/settings\.mjs$/,'settings privacy-policy','settings quick'],
  [/^src\/sidebar\.mjs$/,'sidebar rail-entry','rail'],
  [/^src\/(?:rail-entry|privacy-ui|widget)\.js$/,'rail-entry'],
  [/^src\/(?:bridge|runner|lifecycle)\.mjs$/,'core page-reload silent-disconnect release-bridge privacy-boundaries compat-launch','binding watch'],
  [/^src\/(?:updates?|product-release|live-update|full-update|release-source|version-store|native-transfer|network-env).*\.mjs$/,
    'updates product-release live-update upgrade-flow store-guard native-transfer network-env release-bridge'],
  [/^bootstrap\/|^src\/(?:windows|silent|entry|shortcuts)\.|^Silent\.vbs$/,'controller desktop-exit launcher-survival shortcuts compat-launch'],
  [/^native\/(?:Center|Language|Program)\.cs$|^tests\/native-language\./,'','', 'language'],
  [/^native\/(?:Program|Install)\.cs$|^tests\/native-process\./,'','', 'process'],
  [/^native\/(?:Install|Switch|Online|Recovery)\.cs$/,'native-runtime native-transfer upgrade-flow shortcuts build'],
  [/^scripts\/(?:build|native-build)|^native\/desktop\.manifest$|^tests\/verify-(?:icons|delivery)\./,'build build-icons','','delivery'],
  [/^scripts\/(?:review|audit|sign-|publish|distribution|recover)|^Release\.cmd$|^tests\/(?:signed-product|verify-online|verify-release|native-lab|worker-lab)/,
    'review-run review-history publish upgrade-flow'],
  [/^scripts\/impact|^Dev\.cmd$/,'impact ci-evidence'],
  [/^scripts\/(?:engineering|ci-(?:candidate|stage|evidence)|review-run)|^\.github\/workflows\//,'ci-candidate ci-evidence impact'],
  [/^\.github\/workflows\/ci\.yml$|^scripts\/ci-evidence\.mjs$/,'profiles'],
  [/^scripts\/tag-checks|^\.github\/workflows\/release\.yml$/,'tag-checks ci-evidence review-run'],
  [/^scripts\/(?:review\.ps1|review-run\.mjs)$/,'ci-candidate'],
  [/^scripts\/review-schedule\.mjs$/,'impact'],
  [/^scripts\/(?:source-|initialize)|^package\.json$/,'source-check build'],
  [/^\.gitattributes$/,'source-check'],
  [/^tests\/(?:run|profiles)\.|^Test(?:-UI)?\.cmd$/,'profiles impact'],
  [/^tests\/(?:browser|ui-smoke|fixture)\./,'','quick'],
  [/^tests\/browser-driver\.mjs$/,'browser-driver','binding compaction composer english model panel quick rail settings speed stats watch'],
  [/^tests\/browser\.mjs$/,'','watch'],
  [/^tests\/layout[.-]/,'','panel'],
  [/^tests\/binding\./,'','binding watch'],
  [/^tests\/shortcuts-lab\./,'shortcuts'],
  [/^tests\/source-archive\./,'publish source-check'],
  [/^tests\/perf-/,'','watch'],
  [/^tests\/preflight\./,'review-run']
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
  const units=new Set(),ui=new Set(),native=new Set(),unmapped=[];
  const add=(set,list)=>{if(list)for(const item of list.split(' '))set.add(item);};
  for(const file of new Set(paths)){
    if(file.split('/').some(x=>!x||x==='.'||x==='..')||file.includes('\\'))throw Error('Invalid changed path');
    if(docs.test(file))continue;
    const test=/^tests\/([a-z0-9-]+(?:\.(?:test|cases))?\.mjs)$/.exec(file);
    if(test && /(?:\.(?:test|cases)|rail-entry)\.mjs$/.test(file)){units.add(test[1]);continue;}
    const matches=routes.filter(([pattern])=>pattern.test(file));
    if(/^src\/.*\.(?:js|css)$/.test(file)){
      for(const name of ['locale','render-assets','package-capacity'])units.add(name+'.test.mjs');
    }
    if(!matches.length)unmapped.push(file);
    for(const [,files,groups,checks] of matches){
      if(files)for(const name of files.split(' '))
        units.add(name+((name.endsWith('.cases')||name==='rail-entry')?'.mjs':'.test.mjs'));
      add(ui,groups);add(native,checks);
    }
  }
  if(unmapped.length)units.add('source-check.test.mjs');
  if(unmapped.some(file=>/^src\/.*\.(?:js|css)$/.test(file)))ui.add('quick');
  if(units.has('core.test.mjs'))for(const name of units)if(name.endsWith('.cases.mjs'))units.delete(name);
  return {units:[...units].sort(),ui:[...ui].sort(),native:[...native].sort(),unmapped};
}
// Refine each contributor separately. A broad consumer always wins over a
// narrower layout subset. The original classifier remains the P1 benchmark.
export function selectChecks(paths,p1=process.env.DEXGRAFT_P1==='1'){
  const broad=classify(paths);
  if(p1)return broad;
  const ui=new Set(),units=new Set();
  for(const file of new Set(paths)){
    const selection=classify([file]);
    for(const name of selection.units){
      if(name==='core.test.mjs'&&file!=='tests/core.test.mjs'){
        units.add('core-shared.cases.mjs');
        if(file==='src/bridge.mjs'){
          units.add('insights.cases.mjs');
          units.add('local-stats.cases.mjs');
        }
        if(/^src\/(?:telemetry|rollout|compaction)\./.test(file)){
          for(const feature of ['speed','insights','local-stats','export'])units.add(feature+'.cases.mjs');
        }
      }else units.add(name);
    }
    if(/^(?:Silent\.vbs|src\/(?:entry|windows|silent)\.|tests\/preflight\.)/.test(file))units.add('core-windows.cases.mjs');
    for(const group of selection.ui){
      if(group==='panel'&&/^(?:tests\/quota-layout\.|src\/quota-(?:history|reader|refresh|cycles|notes|pace)\.mjs$)/.test(file))ui.add('panel-quota');
      else if(group==='panel'&&/^(?:tests\/panel-design\.|src\/context(?:-ui)?\.)/.test(file))ui.add('panel-body');
      else if(group==='rail'&&/^(?:src\/(?:price-feed|cost|release-ui)\.|tests\/release-layout\.)/.test(file))ui.add('rail-tools');
      else if(group==='watch'&&/^(?:src\/(?:request-history\.|feature-ui\.js|render-assets\.mjs)|tests\/perf-)/.test(file))ui.add('watch-session');
      else ui.add(group);
    }
  }
  if(ui.has('panel-body')&&ui.has('panel-quota'))ui.add('panel');
  for(const [whole,parts] of [['panel',['panel-body','panel-quota']],['rail',['rail-tools']],['watch',['watch-session']]]){
    if(ui.has(whole))for(const name of parts)ui.delete(name);
  }
  if(units.has('core.test.mjs'))for(const name of units)if(name.endsWith('.cases.mjs'))units.delete(name);
  return {...broad,ui:[...ui].sort(),units:[...units].sort()};
}
export function changes(base,head){
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true});
  if(![base,head].every(x=>/^[a-f0-9]{40}$/.test(x)&&!/^0+$/.test(x)))return [];
  const tracked=git('diff','--name-only','--no-renames','-z',base,head,'--').split('\0');
  return tracked.filter(Boolean);
}
export async function checkDocs(paths){
  for(const file of paths.filter(f=>docs.test(f)&&f.endsWith('.md'))){
    const path=join(root,file);
    const body=await readFile(path,'utf8').catch(e=>{if(e.code!=='ENOENT')throw e});
    if(body===undefined)continue; // The inventory check handles removed files.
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
export async function runImpact(paths,{preview=false,save,consume}={}){
  if(!paths.length && !preview)throw Error('No changes to test');
  const selection=selectChecks(paths);
  const renderBenchmark=paths.some(path=>benchmark.test(path));
  console.log(JSON.stringify({changed:paths.length,...selection,renderBenchmark}));
  const names=new Set((await readFile(join(root,'scripts/source-files.txt'),'utf8')).trim().split(/\r?\n/));
  for(const name of paths){
    if(!/^(src|bootstrap|native|scripts|tests)\//.test(name)||names.has(name))continue;
    if(await lstat(join(root,name)).catch(e=>{if(e.code!=='ENOENT')throw e}))
      throw Error('Missing from scripts/source-files.txt: '+name);
  }
  if(preview)return;
  const work=join(root,'work');
  await mkdir(work,{recursive:true});
  const parent=await mkdtemp(join(work,'impact-'));
  const dir=join(parent,'work','src');
  const before=await prepareSource(dir);
  const env={...process.env,CODEX_HOME:dir+'-home',CODEX_THREAD_ID:'',NODE_OPTIONS:'',NODE_PATH:''};
  await mkdir(env.CODEX_HOME);
  const opts={cwd:dir,env,stdio:'inherit',windowsHide:true};
  await checkDocs(paths);
  const plan={source:before.sha256,files:[...new Set(paths)].sort(),selection,renderBenchmark};
  if(consume?.(plan)){
    await rm(parent,{recursive:true,maxRetries:4});
    console.log('PASS reused local daily checks for identical export and plan',before.sha256);
    return before.sha256;
  }
  for(const path of selection.unmapped){
    console.log('Unmapped file, checking source inventory and syntax where applicable:',path);
    if(names.has(path)&&path.endsWith('.mjs'))execFileSync(process.execPath,['--check',path],opts);
  }
  const units=selection.units;
  for(const name of units)if(!names.has('tests/'+name))throw Error('Missing selected test: '+name);
  if(units.length)execFileSync(process.execPath,['tests/run.mjs','unit',...units],opts);
  // Separate fixture homes and browser profiles. Always let siblings clean up before failing.
  const execute=async group=>{
    const home=env.CODEX_HOME+'-'+group;
    await mkdir(home);
    await new Promise((resolve,reject)=>{
      const child=spawn(process.execPath,['tests/run.mjs','ui',group],{...opts,env:{...env,CODEX_HOME:home}});
      child.once('error',reject);
      child.once('close',code=>code===0?resolve():reject(Error('Failed UI group '+group)));
    });
  };
  await runGroups(selection.ui,execute);
  if(renderBenchmark)execFileSync(process.execPath,['tests/perf-render.mjs','--runs=3'],opts);
  for(const check of selection.native){
    if(check==='delivery'){
      const build=join(parent,'work','build');
      execFileSync('pwsh',['-NoProfile','-File','scripts/build.ps1','-NodePath',process.execPath,'-Destination',build],opts);
      execFileSync(process.execPath,['tests/verify-delivery.mjs',build],opts);
    }else execFileSync('pwsh',['-NoProfile','-File','tests/native-'+check+'.ps1'],opts);
  }
  if((await inventory(dir)).sha256!==before.sha256)throw Error('Source changed during checks');
  console.log('PASS inventory',before.files,before.sha256);
  // Only our fresh, unchanged export and synthetic home. Keep both on failure.
  await rm(parent,{recursive:true,maxRetries:4});
  save?.(plan);
  return before.sha256;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [mode,base,head,...other]=process.argv.slice(2);
  if(mode!=='--ci'||other.length)throw Error('Expected --ci BASE HEAD');
  await runImpact(changes(base,head));
}
