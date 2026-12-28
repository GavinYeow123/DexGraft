import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {mkdtemp,mkdir,rmdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('Windows preflight checks identity, capabilities and CLI provenance independently of version',
  {skip:process.platform!=='win32'},()=>{
    const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const fixture=fileURLToPath(new URL('./preflight.ps1',import.meta.url));
    const raw=execFileSync(shell,[
      '-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned','-File',fixture
    ],{windowsHide:true,timeout:15000,encoding:'utf8'});
    assert.deepEqual(JSON.parse(raw),{
      supported:'READY',
      current:'READY',future:'READY',
      packageUpdate:'READY',
      binaryUpdate:'READY',
      running:'DESKTOP_RUNNING',
      previous:'DESKTOP_RUNNING',
      wrongArchitecture:'UNSUPPORTED_HOST',
      unhealthy:'PACKAGE_UNTRUSTED',
      untrusted:'PACKAGE_UNTRUSTED',
      development:'PACKAGE_UNTRUSTED',
      wrongFamily:'PACKAGE_COUNT',
      wrongEntry:'UNSUPPORTED_HOST',
      wrongExe:'UNKNOWN_EXECUTABLE',
      renamed:'UNSUPPORTED_HOST',
      cli:{build:'0123456789abcdef',size:123,digest:'a'.repeat(64)},
      ambiguous:'QUOTA_CLI',unrelated:'QUOTA_CLI',noMain:'MAIN_COUNT',
      restart:{
        bare:true,valued:true,quoted:true,ordinary:false,similar:false,suffix:false,empty:false,
        embedded:false,positional:false,unknown:false,unsupported:false,multiple:false,none:false,
        childOnly:false,debug:false,malformed:false,overflow:false,address:false,pipe:false,futureFlag:false
      },
      resume:{
        inherited:'CANDIDATE',quoted:true,missing:'ARGUMENTS_MISSING',malformed:'ARGUMENTS_MISSING',moved:'ARGUMENTS_MISSING',
        duplicate:'ARGUMENTS_MISSING',pipe:'ARGUMENTS_MISSING',exposed:'ARGUMENTS_MISSING',multiple:'OWNER_MISMATCH',
        session:'OWNER_MISMATCH',user:'OWNER_MISMATCH',untrusted:'PACKAGE_UNTRUSTED',verified:true,
        reused:'OWNER_MISMATCH',wrongOwner:'BIND_MISMATCH',wrongBind:'BIND_MISMATCH'
      },
      restored:'READY'
    });
  });

test('Silent launcher restricts arguments and propagates the synthetic runner exit status',
  {skip:process.platform!=='win32'},async t=>{
    const {copyFile,readFile,realpath,rm}=await import('node:fs/promises');
    const {spawnSync}=await import('node:child_process');
    const dir=await mkdtemp(join(await realpath(tmpdir()),'powertools launcher '));
    t.after(async()=>{
      for(const file of ['modes','Silent.vbs','src/silent.ps1','src/runner.mjs','nodejs/node.exe']) {
        // An exited Windows image can remain mapped briefly on hosted runners.
        // Retry only transient sharing errors on this fixture's known files.
        for(let attempt=0;;attempt++){
          try{await rm(join(dir,file),{force:true});break}
          catch(e){
            if(attempt===12||!['EBUSY','EPERM','EACCES'].includes(e.code))throw e;
            await new Promise(done=>setTimeout(done,150*(attempt+1)));
          }
        }
      }
      await rmdir(join(dir,'src'));
      await rmdir(join(dir,'nodejs'));
      await rmdir(dir);
    });
    await mkdir(join(dir,'src'));
    await mkdir(join(dir,'nodejs'));
    // setup-node installs into the runner tool cache. Supply exactly the test
    // runtime to Silent.vbs without relying on a machine-wide Node install.
    const node=join(dir,'nodejs','node.exe');
    await copyFile(process.execPath,node);
    const {createHash}=await import('node:crypto');
    const hash=async file=>createHash('sha256').update(await readFile(file)).digest('hex');
    assert.equal(await hash(node),await hash(process.execPath));
    // Smoke-test the exact copy first. A Windows runner may need to scan a new
    // executable on first launch. Do not confuse that with the VBS contract.
    const childEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>!['programfiles','node_options','node_path'].includes(k.toLowerCase())));
    childEnv.DEXGRAFT_FIXTURE_ROOT=dir;
    const probe=spawnSync(node,['--version'],{cwd:dir,windowsHide:true,timeout:45000,encoding:'utf8',env:childEnv});
    assert.ifError(probe.error);
    assert.equal(probe.status,0,probe.stderr);
    assert.equal(probe.stdout.trim(),process.version);
    // Windows can reconstruct ProgramFiles when starting cscript, silently
    // substituting a machine-wide Node. Redirect this one lookup only in the
    // disposable fixture, preserving argument handling and exit propagation.
    const vbs=await readFile(new URL('../Silent.vbs',import.meta.url),'utf8');
    assert.equal(vbs.split('%ProgramFiles%').length,2);
    assert.ok(vbs.includes('shell.ExpandEnvironmentStrings("%ProgramFiles%") & "\\nodejs\\node.exe"'));
    const local=vbs.replace('%ProgramFiles%','%DEXGRAFT_FIXTURE_ROOT%');
    assert.equal(local.replace('%DEXGRAFT_FIXTURE_ROOT%','%ProgramFiles%'),vbs);
    await writeFile(join(dir,'Silent.vbs'),local);
    await copyFile(new URL('../src/silent.ps1',import.meta.url),join(dir,'src','silent.ps1'));
    const source=await readFile(join(dir,'src','silent.ps1'));
    assert.equal(source.subarray(0,3).toString('hex'),'efbbbf');
    await writeFile(join(dir,'src','runner.mjs'),`
      import {appendFileSync,realpathSync} from 'node:fs';
      if (realpathSync(process.execPath)!==realpathSync('nodejs/node.exe')) process.exit(2);
      appendFileSync('modes',process.argv.slice(2).join(' ')+'\\n');
      if(process.env.FIXTURE_FAILURE==='1') process.exitCode=2;
    `);
    const host=join(process.env.SystemRoot,'System32','cscript.exe');
    function run(args,fail=false) {
      const result=spawnSync(host,['//B','//Nologo','//T:40',join(dir,'Silent.vbs'),...args],{
        cwd:dir,windowsHide:true,timeout:45000,env:{...childEnv,FIXTURE_FAILURE:fail?'1':'0'}
      });
      assert.ifError(result.error);
      return result.status;
    }
    assert.equal(run(['invalid']),2);
    assert.equal(run(['alias','verify']),2);
    assert.equal(run([]),0);
    assert.equal(run(['alias']),0);
    assert.equal(run(['verify']),0);
    assert.equal(run(['verify'],true),2);
    assert.equal(run([],true),2);
    assert.equal(await readFile(join(dir,'modes'),'utf8'),'start --silent\nalias --silent\ninspect\ninspect\nstart --silent\n');
  });
