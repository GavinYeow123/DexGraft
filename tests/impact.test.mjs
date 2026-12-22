import test from 'node:test';
import assert from 'node:assert/strict';
import {classify,changes,releasePlan,programBody} from '../scripts/impact.mjs';

test('ordinary updates keep the existing native base and packaging metadata separate',()=>{
  const files=['src/widget.js','src/runner.mjs','native/START-HERE.txt','native/Program.cs','tests/browser.mjs'];
  assert.equal(releasePlan(files,false).recommended,'adapter');
  assert.deepEqual(releasePlan(files,true).nativeChanges,['native/Program.cs']);
  for(const path of ['bootstrap/controller.mjs','native/Install.cs','src/version-store.mjs','src/shortcuts.ps1','scripts/build.ps1'])
    assert.equal(releasePlan([...files,path],false).recommended,'full');
  const metadata='[assembly: AssemblyInformationalVersion("1.5.2+base.0.20.2")]\r\n internal static string Revision { get {return T("v1.5.2","v1.5.2");} }';
  assert.equal(programBody(metadata),programBody(metadata.replaceAll('1.5.2','1.6.0')));
  assert.notEqual(programBody(metadata),programBody(metadata+'\nvoid Install(){}'));
});

test('early feedback routes a narrow set, defaults to full for ambiguous inputs',()=>{
  assert.equal(classify(['README.md','docs/showcase.en.md']).level,'docs');
  assert.deepEqual(classify(['src/quota-ui.js','src/quota-history.mjs','README.md']),
    {level:'standard',modules:['quota'],layout:true});
  for(const files of [[],['src/widget.js'],['src/quota-ui.js','src/speed.mjs'],['src/telemetry.mjs'],
    ['src/settings.mjs'],['src/privacy.mjs'],['src/unknown.css'],['scripts/source-files.txt'],
    ['docs/../README.md'],['.github/workflows/release.yml'],['native/Install.cs'],['tests/profiles.mjs']])
    assert.equal(classify(files).level,'full');
  assert.deepEqual(changes('0'.repeat(40),'a'.repeat(40)),[]);
  assert.deepEqual(changes('--help','HEAD'),[]);
});
