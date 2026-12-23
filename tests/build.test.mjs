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
  assert(change.includes('Stable153Archive="c922b9a49faeb1e63ac52670164ec41d42e11746c9e0fdcc47c7efad9aa56acf"')&&lab.includes('c922b9a49faeb1e63ac52670164ec41d42e11746c9e0fdcc47c7efad9aa56acf'));
  assert(change.includes('Stable153Files="6da76b73bfa7638e2b520b0009813a9cfe5d27e68233594f08159639ef971bb0"')&&change.includes('Stable153Exe="18aa10e104e658be526af8b4ea6a7d82dd1d27b095573e1e9961857672b16e77"'));
  assert(change.includes('Stable154Archive="4a995782baef81030e7a3130a10c1b7ac6f348d606bbfb26372806679074ed94"')&&lab.includes('4a995782baef81030e7a3130a10c1b7ac6f348d606bbfb26372806679074ed94'));
  assert(change.includes('Stable154Files="6996a6bcda03d0b38483c4121d7bb6d301eb80bb28dac7b623e3e163ade7cbd3"')&&change.includes('Stable154Exe="3c3ff6e0cf36d5084c4de895a260de60eb98b9e1ca5f571ce163520ed5dcfa3b"'));
  assert(change.includes('Stable155Archive="6e200a087e3bd04fb812853f893a4a3d79f3a0220edf002f53775dc7eeb35984"')&&lab.includes('6e200a087e3bd04fb812853f893a4a3d79f3a0220edf002f53775dc7eeb35984'));
  assert(change.includes('Stable155Files="033be4faf4aaf71437f8c9490486655575d44e548b054db3d22ee93504bb6ebc"')&&change.includes('Stable155Exe="a9fc26cffaee64a0956b7bda2a3435c1ca681d99586bde5c01e287e85907e2af"'));
  assert(change.includes('Stable160Archive="a1a3ec2fbd698c8a140af31cf114d69c2f9fc7ab711d433e20ef5f0170c829cf"')&&lab.includes('a1a3ec2fbd698c8a140af31cf114d69c2f9fc7ab711d433e20ef5f0170c829cf'));
  assert(change.includes('Stable160Files="9307a7e073590d33175ff4eac1d82492c90ce1df3958034080954926e2e422cc"')&&change.includes('Stable160Exe="d1f2d87f1dba22f4800781d0ba9b6a5caf1f44df0a4b3a081b4b9eee6c262e1d"'));
  assert(change.includes('Stable161Archive="1b235d4cfa9200b20cd04d00c3c8229392c47edb63e306ba7205d3412cd80ac5"')&&lab.includes('1b235d4cfa9200b20cd04d00c3c8229392c47edb63e306ba7205d3412cd80ac5'));
  assert(change.includes('Stable161Files="06a6c79917b9f2a6c6d7fbe6c68ecec2c513a7f5ab811765995b2daadcdf5d0c"')&&change.includes('Stable161Exe="697d4ccbfe5d9fa5fd575c383c79e4d8e89387a9cea6baaeea00eca06c5699ee"'));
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
