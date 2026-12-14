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
