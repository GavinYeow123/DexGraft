import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdir,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {releaseDocuments} from '../scripts/distribution-docs.mjs';
import {packageCapacity} from '../scripts/package-capacity.mjs';
import {plateFile,deliveryPlates,originalPlates} from '../src/keke-assets.mjs';
import {unpackEntries} from '../src/update-package.mjs';

test('both signed adapter paths account for all src files, generated notices and optional artwork',async()=>{
  const report=await packageCapacity();
  const src=new URL('../src/',import.meta.url),names=await readdir(src);
  const {comments}=await releaseDocuments(fileURLToPath(new URL('../',import.meta.url)));
  for(const [key,omit] of [['legacy',deliveryPlates.filter(id=>!originalPlates.includes(id))],['code',deliveryPlates]]) {
    const data=report[key],skip=new Set(omit.map(plateFile));
    const sizes=await Promise.all(names.filter(name=>!skip.has(name)).map(async name=>(await stat(new URL(name,src))).size));
    assert.equal(data.noticeBytes,comments.length);
    assert.equal(data.files.used,sizes.length+1);
    assert.equal(data.decodedBytes.used,sizes.reduce((a,b)=>a+b,comments.length));
    assert.equal(data.largestFileBytes.used,Math.max(...sizes,comments.length));
    assert.equal(data.largestBase64.used,4*Math.ceil(Math.max(...sizes,comments.length)/3));
    for(const field of ['gzipBytes','jsonBytes','decodedBytes','files','largestBase64']) {
      const {used,remaining,limit}=data[field];
      assert(used>0&&remaining>=0);
      assert.equal(used+remaining,limit);
    }
    console.log(key,'ptgz bytes',data.gzipBytes.used,'remaining',data.gzipBytes.remaining,
      'decoded remaining',data.decodedBytes.remaining,'file slots',data.files.remaining);
  }
  assert.deepEqual(Object.keys(report.plates.byId),deliveryPlates);
  assert.equal(report.installedFiles.used,names.length+1);
  const sizes=await Promise.all(names.map(async name=>(await stat(new URL(name,src))).size));
  assert.equal(report.largestInstalledBytes.used,Math.max(...sizes,comments.length));
  assert.equal(report.full,null,'no full-bundle measurements without a build');
});

test('installed reader boundaries include the last file, final Base64 quartet and final decoded byte',()=>{
  const version='0.0.1';
  const row=(file,body)=>['src/'+file+'.mjs',Buffer.from(body).toString('base64')];
  const required=[row('runner','1'),row('settings',"export const VERSION = '"+version+"';")];
  const entries=Array.from({length:254},(_,i)=>row('f'+i,'a'));
  const unpack=extra=>unpackEntries([...required,...extra],version);
  assert.equal(unpack(entries).size,256);
  assert.throws(()=>unpack([...entries,row('more','a')]),/UPDATE_ARCHIVE/);
  const max=3*1024*1024/4*3;
  assert.equal(unpack([row('item',Buffer.alloc(max))]).get('src/item.mjs').length,max);
  assert.throws(()=>unpack([row('item',Buffer.alloc(max+1))]),/UPDATE_ARCHIVE/);
  const large=entries.slice(0,4).map(([name])=>[name,Buffer.alloc(max).toString('base64')]);
  const tail=10*1024*1024-4*max-required.reduce((n,[,s])=>n+Buffer.byteLength(s,'base64'),0);
  assert.equal(unpack([...large,row('tail',Buffer.alloc(tail))]).size,7);
  assert.throws(()=>unpack([...large,row('tail',Buffer.alloc(tail+1))]),/UPDATE_LIMIT/);
});
