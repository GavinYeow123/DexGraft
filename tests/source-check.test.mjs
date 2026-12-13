import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,mkdir,link,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {inventory,inspectText} from '../scripts/source-check.mjs';

test('source packaging rejects new unreviewed files, replicas, links and local data',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dg-source-'));
  t.after(()=>rm(dir,{recursive:true,maxRetries:5}));
  const file=join(dir,'LICENSE'),extra=join(dir,'other.md');
  await mkdir(join(dir,'scripts'));
  await writeFile(join(dir,'scripts','source-files.txt'),'LICENSE\nscripts/source-files.txt\n');
  await writeFile(file,'test');
  const first=await inventory(dir);
  assert.equal(first.files,2);
  await writeFile(extra,'do not package');
  await assert.rejects(inventory(dir),/SOURCE_INVENTORY/);
  await unlink(extra);
  await link(file,extra);
  await assert.rejects(inventory(dir),/SOURCE_FILE/);
  await unlink(extra);
  await writeFile(join(dir,'history.jsonl'),'{}');
  await assert.rejects(inventory(dir),/SOURCE_PATH/);
  await unlink(join(dir,'history.jsonl'));
  await writeFile(file,'changed');
  assert.notEqual((await inventory(dir)).sha256,first.sha256);
});
test('source checks reject private source content and active external assets without echoing data',()=>{
  const reject=(path,raw,code)=>assert.throws(()=>inspectText(path,Buffer.from(raw)),{message:'SOURCE_'+code});
  reject('file.md','C:'+String.fromCharCode(92)+'Users'+String.fromCharCode(92)+'sample','USER_PATH');
  reject('file.md','gh'+'p_'+'z'.repeat(36),'SECRET');
  reject('file.md','htt'+'ps://name:password'+'@example.invalid','SECRET');
  reject('file.md','-----BEGIN '+'PRIVATE KEY-----','SECRET');
  reject('file.md','abc\0','BINARY');
  reject('src/updates.mjs','changed','PRODUCTION_BINDING');
  reject('src/test.mjs',"import 'external-lib'",'IMPORT');
  reject('docs/brand/icon.svg','<image href="https://example.invalid/logo.svg"/>','EXTERNAL_ASSET');
});
