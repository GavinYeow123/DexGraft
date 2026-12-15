import test from 'node:test';
import assert from 'node:assert/strict';
import {classify,changes} from '../scripts/impact.mjs';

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
