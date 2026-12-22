import {test} from 'node:test';
import assert from 'node:assert/strict';
import {copyFile,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {VERSION,PRODUCT_VERSION,NATIVE_BASE} from '../src/settings.mjs';

async function fixture(t,files){
  const dir=await mkdtemp(join(tmpdir(),'dg-build-'));
  t.after(()=>rm(dir,{recursive:true,maxRetries:5}));
  for(const folder of ['src','scripts','tests'])await mkdir(join(dir,folder));
  for(const name of files)await copyFile(new URL('../'+name,import.meta.url),join(dir,name));
  return dir;
}

test('Setup and the migration controller share the same bounded optional UX slot and v1.4.1/v1.5.0 pins',async()=>{
  const source=name=>readFile(new URL('../'+name,import.meta.url),'utf8');
  const [install,controller,change,lab]=await Promise.all([
    'native/Install.cs','bootstrap/controller.mjs','native/Switch.cs','tests/native-lab.ps1'
  ].map(source));
  const native=JSON.parse('['+install.match(/string\[\] Prefs=\{([^}]+)\}/)[1]+']');
  const migrated=controller.match(/export const preferences=\[([^\]]+)\]/)[1].split(',').map(s=>s.slice(1,-1)+'.json');
  assert.deepEqual(native,migrated);
  assert.equal(native.filter(name=>name==='ux-options.json').length,1);
  assert.match(install,/HasUxOptions\(string home\)\{return HasOptionalSlot\(home,"ux-options.json",8192\);/);
  assert.match(controller,/stat\.size>8192n/);
  const archive='2b50daa9a038b554a329a818f234975b7ff6233f57b64aab8ec72ffe521955b1';
  assert(change.includes('Stable141Archive="'+archive+'"')&&lab.includes(archive));
  assert(change.includes('Stable141Files="078a6408d662fa12cce0dd85c10307862e739229fe828e52cd116e1c6dee73d2"'));
  assert(change.includes('Stable141Exe="840fe2cd37d1f568db936967ac9a3228c3b8d74924133d6b927c1e12598b6c24"'));
  const stable152='f88a65de61e67302ac54716cace070e5a28836085d8e50021e3202c3d1634c0d';
  assert(change.includes('Stable152Archive="'+stable152+'"')&&lab.includes(stable152));
  assert(change.includes('Stable152Files="36691c9464c28ec8191bc27be56d998a5c1a8be1a35781bf77ae2b77a57f0338"'));
  assert(change.includes('Stable152Exe="e41cde6f97d14559830a2ca1d639cd329a07312250fca3a9514e44e540a9369f"'));
  const stable151='c95ef18bb07c2a7ed3ea5cbec5ef550d5fdf9e3888f9e569c2124410ccc39c56';
  assert(change.includes('Stable151Archive="'+stable151+'"')&&lab.includes(stable151));
  const stable150='1a2c06272df8db0c01a8ad14de542a32786ff4a336288be9a6decf4d6ba081ce';
  assert(change.includes('Stable150Archive="'+stable150+'"')&&lab.includes(stable150));
  assert(change.includes('Stable150Files="80c903e5cf0bf83ac0abab83cfc114038c3a8bcd6d75f82ff897e3f01f093c30"'));
  assert(change.includes('Stable150Exe="5345aa1d67aa4ab6c5d5881ab4eececc60942cdcd1d72e06f1f7aa87ecc9a3c9"'));
});

test('build names use matching package and runtime versions, with no implicit browser module conversion',async t=>{
  const cwd=await fixture(t,['package.json','scripts/initialize.mjs','src/version-store.mjs',
    'src/update-package.mjs','src/settings.mjs']);
  const pkg=JSON.parse(await readFile(join(cwd,'package.json')));
  assert.equal(pkg.engines.node,'>=22.15.0');
  assert.equal(pkg.type,undefined);
  const versions=()=>spawnSync(process.execPath,['scripts/initialize.mjs','--versions'],{cwd,windowsHide:true,encoding:'utf8'});
  const current=versions();
  assert.equal(current.status,0,current.stderr);
  assert.deepEqual(JSON.parse(current.stdout),{product:PRODUCT_VERSION,adapter:VERSION,native:NATIVE_BASE});
  const setPackage=version=>writeFile(join(cwd,'package.json'),JSON.stringify({...pkg,version}));
  await setPackage('99.1.2');
  assert.match(versions().stderr,/BUILD_VERSION/);
  const settings=join(cwd,'src/settings.mjs'),text=await readFile(settings,'utf8');
  await writeFile(settings,text.replace(PRODUCT_VERSION,'99.1.2'));
  assert.equal(JSON.parse(versions().stdout).product,'99.1.2');
  await setPackage('../not-a-version');
  await writeFile(settings,text.replace(PRODUCT_VERSION,'../not-a-version'));
  assert.match(versions().stderr,/BUILD_VERSION/);
});

test('Windows command wrappers forward arguments once and preserve the child exit code',
  {skip:process.platform!=='win32'},async t=>{
    const cwd=await fixture(t,['Test.cmd','Test-UI.cmd','src/entry.cmd']);
    const stub="console.log(JSON.stringify(process.argv.slice(2)));process.exitCode=17;\n";
    for(const file of ['src/runner.mjs','tests/run.mjs'])await writeFile(join(cwd,file),stub);
    // Only the fixture scripts can run. Exercise a PATH install with no
    // Program Files fallback, then the fallback with an empty PATH.
    const env={SystemRoot:process.env.SystemRoot,PT_NO_PAUSE:'1',ProgramFiles:cwd,
      PATH:join(cwd,'nodejs'),TEMP:cwd,TMP:cwd};
    await mkdir(env.PATH);
    await copyFile(process.execPath,join(env.PATH,'node.exe'));
    const cmd=join(env.SystemRoot,'System32','cmd.exe');
    function check(line,args){
      const result=spawnSync(cmd,['/d','/c',line],{cwd,windowsHide:true,encoding:'utf8',env});
      assert.equal(result.status,17,result.stderr);
      assert.deepEqual(JSON.parse(result.stdout),args);
    }
    env.ProgramFiles=join(cwd,'absent');
    check('Test-UI.cmd panel --plan',['ui','panel','--plan']);
    check('Test-UI.cmd',[]);
    check('src\\entry.cmd start --silent --retry',['start','--silent','--retry']);
    env.PATH='';
    env.ProgramFiles=cwd;
    check('Test.cmd light --plan',['light','--plan']);
  });
