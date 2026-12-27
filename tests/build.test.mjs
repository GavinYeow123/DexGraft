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
  // Independent digests from the original portable ZIPs, their ordinal file
  // inventories and the identical Launcher.exe / Maintenance.exe pair.
  for(const [version,archiveHash,filesHash,exeHash] of [
    [162,'29eb2a8ce500c52bfd08b2d859ed36bf18d7ed25640ccaf420301a3f4100e5fd',
     'd58dd95d928fc5ed79c5dfdfb299956589ed983a45fe7d616f9eef0f89944bfe',
     '9e83f8c70cc4bff8cbdcbdb038de63e9ef993b9df212b9951882a706744df20a'],
    [170,'e7f5593db18a3d784cdd064b050ac39458f73cc3d627874e3e2f3e2621d994ad',
     '368393e28bf3eebfaba2cf871c76ceca9b3613365f741da58a6ac403acff761b',
     '7db8d67078af64bd461309f4291d78c2648c0f1a4f816bc9373acf2aa30fa87c'],
    [171,'75aaf45658c52af12bf1e6760c81dfd9214316526204f136392fcfddfad5e8c7',
     '3e575dee3ec98bbad43426b074f28c18214ed7ea4583c2f8c917babbabcffa5e',
     '0bc05047ca07e006cd3f3f7b330d824615bd3c1e9c212ece63b5b278a6ec318a'],
    [172,'aa24ef038b69def295d115b5f3fd33ee73d567a74481a992a96f3dd0572a0c3a',
     '34f41864fb25ff7ae1956858c89076b036472abe2264a87e43b4c07e3fcc9738',
     '27a244fda54ae11e15dfb454fb69e9097dfc73c2c4ceff446b860618386c6465'],
    [173,'77e7739d1a35cd89170d89570036685b9c11ab6da61aea6a09974b267024f681',
     '163bacd109174c21e45a87e109e59e96de2033145cf135b70455f67e364588f5',
     '074c658ec3b7a64eb709bf54e4617baeff906106717a922f2f8a1af6a25cdcf7'],
    [174,'dfffded588dfcb9cad1e3c6285815abac72f17323ab8f1589d9c0283601ffbba',
     '5fa60fce30292bff808ce52f223661db75f9ff0cca0800caf708de4f9166bf78',
     'bc704f4d97eb00ca0e5a033391b3bcaeb62dc0156024b899b401a9aafc75d8e5'],
    [175,'989704389a2f2b45b820f9048afc66090d4579292a55fc39680703d61f1a290c',
     '3fbae52ac06721c6cf60af05e2739a98296cc339d568c81623cf4c9b6418eef5',
     '00a621385cece868e85409249829c858a8cef5164a5225f3f2f3c2195c1b4f21'],
    [180,'c51a68b9f003dec8f2b57de2ff922c83bf70b4083b6cff25fc30c022a4cfefb6',
     '7762de7613853916e10e0545ce36d1e0d2f1d5bede22b294f4c1dcc6d1a3bce8',
     '3330cfddfbe7edca909c0795d572228d5712df61e25e0a6fa9d54fd59d7b18e4'],
    [181,'5d13c7da12fb039445c8521c6dec8ca2e8e57b5a03afcd508134c2234199f9cb',
     '60bbdf7438902503a30032a4e3c42e49f498dd30600457b75b28f7ff6cf3fae8',
     'a01d6bb7c649920a18df6cd271bb698901c7b74513ff8a48d40194a4728aac98'],
    [190,'85cab871826df37a29a2bd1f0edaff39d1de1764da50030246d138094263e238',
     '62f9129b1d24ec064f1fd01bf630a1e423f3939d14a1bddaed6e22741267d4e4',
     'e02b98d07aa08baa16faad446699a6698659c93e2d6e213efa05b65ac1c49410'],
    [1100,'2ebc92258ffabf84a8d645e6c16a5a874cc204f1008aae32a95cc16a20f8d17c',
     'd3c49a041f54c3197c652e10be295827137a7078a178a702c9083e5b80972469',
     '9369f6452c3b648ab9fd6b43f3f201b1296e41c6b5d2d7a57f57b449b062308a'],
    [1110,'fe94d1369b401cb526b127a1e4ad9004b141f8dfef7f9f1fc8d0dfbbe728231b',
     'ec4f30901a5ed6b971c4f5235d3832d0ae0b80733180f05fad7fad04f9e023bd',
     '95b92bab29e60127a78d9583d2ba8dbdc440aedfeb9e6a83547fb80b96b7962a'],
    [1120,'709c4daeec4b24285aee00a9a8a091191e1f1d99933f863a9f6b152201e75325',
     '06eb0efb692f1fd37fc8e7bc8ca8cd2c3266f10ab3f3d435f48bbe8beba6ca9a',
     '962b8f40ebc5bc7b9290ae325856312d4e2911910ea1dd3bb33a53b70d8f2b43'],
    [1121,'9b020185678ed7514e5171facf5639e1b3b63131bf5f2b7a5d79fd6701626b33',
     'ff07162a9673ae4c954e0c97c4255cefbc664393fdc9260bf750126a716a1cd4',
     '79d6d43fa6acf9040a2e22a2df5b7344947ad4e7b5e6cd3ef6bea2f41b854203'],
  ]){
    const id='Stable'+version;
    assert(change.includes(id+'Archive="'+archiveHash+'"')&&lab.includes(archiveHash),id+' archive');
    assert(change.includes(id+'Files="'+filesHash+'"')&&change.includes(id+'Exe="'+exeHash+'"'),id+' tree and executable');
    assert(lab.includes('[string]$'+id+'Zip')&&lab.includes('"'+id+'.zip"'),id+' native fixture');
  }
  assert(lab.includes('case 180: files=Stable180Files;archive=Stable180Archive;adapter="0.23.0"'),'v1.8.0 adapter identity');
  assert(lab.includes('case 181: files=Stable181Files;archive=Stable181Archive;adapter="0.23.1"'),'v1.8.1 adapter identity');
  assert(change.includes('new Predecessor("stable181",181,Stable181Archive,Stable181Files,Stable181Exe)'));
  assert(lab.includes('case 190: files=Stable190Files;archive=Stable190Archive;adapter="0.24.0"'),'v1.9.0 adapter identity');
  assert(change.includes('new Predecessor("stable190",190,Stable190Archive,Stable190Files,Stable190Exe)'));
  const switches=lab.match(/foreach\(int n in new\[\]\{([\d,]+)\}\)PublicSwitch\(/)[1].split(',');
  assert.equal(switches.filter(id=>id==='180').length,1,'run the v1.8.0 bidirectional fixture exactly once');
  assert.equal(switches.filter(id=>id==='181').length,1,'run the v1.8.1 bidirectional fixture exactly once');
  assert.equal(switches.filter(id=>id==='190').length,1,'run the v1.9.0 bidirectional fixture exactly once');
  for(const [id,version,adapter] of [
    ['1100','1.10.0','0.25.0'],['1110','1.11.0','0.26.0'],
    ['1120','1.12.0','0.27.0'],['1121','1.12.1','0.27.1']
  ]){
    const stem='Stable'+id;
    assert(lab.includes('case '+id+': files='+stem+'Files;archive='+stem+'Archive;adapter="'+adapter+'"'),'v'+version+' adapter');
    assert(change.includes('new Predecessor("stable'+id+'",'+id+','+stem+'Archive,'+stem+'Files,'+stem+'Exe,"v'+version+'")'));
    assert.equal(switches.filter(code=>code===id).length,1,'run both directions exactly once for v'+version);
  }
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
