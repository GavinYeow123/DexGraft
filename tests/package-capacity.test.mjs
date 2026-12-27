import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdir,mkdtemp,readdir,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync,gunzipSync} from 'node:zlib';
import {copyDocuments,releaseDocuments} from '../scripts/distribution-docs.mjs';
import {legacyProjection,packageCapacity} from '../scripts/package-capacity.mjs';
import {buildRelease} from '../scripts/sign-release.mjs';
import {plateFile,deliveryPlates,originalPlates} from '../src/keke-assets.mjs';
import {unpackEntries,packageName,verifyManifest,manifestName,signatureName,digest,stagePackage,discardStage} from '../src/update-package.mjs';

test('signed bundle includes every source file, generated notices and all artwork exactly once',async()=>{
  const report=await packageCapacity(),{bundle}=report;
  const src=new URL('../src/',import.meta.url),names=await readdir(src);
  const {comments}=await releaseDocuments(fileURLToPath(new URL('../',import.meta.url)));
  const sizes=await Promise.all(names.map(async name=>(await stat(new URL(name,src))).size));
  const rows=bundle.groups.flatMap(group=>group.files);
  const actual=new Map(rows.map(row=>[row.name,row.bytes]));
  assert.equal(actual.size,rows.length);
  assert.equal(actual.size,names.length+1);
  assert.equal(actual.get('src/distribution-notices.mjs'),comments.length);
  names.forEach((name,i)=>assert.equal(actual.get('src/'+name),sizes[i]));
  assert.equal(bundle.schema,2);
  assert.equal(bundle.decodedBytes.used,sizes.reduce((a,b)=>a+b,comments.length));
  assert.equal(bundle.packedBytes,bundle.groups.reduce((n,g)=>n+g.packedBytes.used,0));
  assert.equal(bundle.transferBytes,bundle.packedBytes+bundle.indexBytes.used);
  assert.equal(bundle.groups.length,bundle.packCount.used);
  for(const group of bundle.groups){
    assert.equal(group.decodedBytes.used,group.files.reduce((n,f)=>n+f.bytes,0));
    assert(group.packedBytes.remaining>=0&&group.decodedBytes.remaining>=0);
  }
  for(const kind of ['core','feature','art'])assert(bundle.byKind[kind].files>0);
  assert.equal(Object.values(bundle.byKind).reduce((n,kind)=>n+kind.packedBytes,0),bundle.packedBytes);
  console.log('V2 adapter',bundle.packedBytes,'index',bundle.indexBytes.used,
    'decoded remaining',bundle.decodedBytes.remaining,'group slots',bundle.packCount.remaining);
  for(const warning of bundle.warnings)console.warn('Capacity warning:',warning);

  for(const [key,omit] of [['legacy',deliveryPlates.filter(id=>!originalPlates.includes(id))],['code',deliveryPlates]]) {
    const data=report[key],skip=new Set(omit.map(plateFile));
    const projected=sizes.filter((_,i)=>!skip.has(names[i]));
    assert.equal(data.noticeBytes,comments.length);
    assert.equal(data.files.used,projected.length+1);
    assert.equal(data.decodedBytes.used,projected.reduce((a,b)=>a+b,comments.length));
    assert.equal(data.largestFileBytes.used,Math.max(...projected,comments.length));
    assert.equal(data.largestBase64.used,4*Math.ceil(Math.max(...projected,comments.length)/3));
    assert.equal(data.projection,true);
    assert.equal(data.fits,!data.violations.length);
    for(const field of ['gzipBytes','jsonBytes','decodedBytes','files','largestBase64','largestFileBytes']) {
      const {used,remaining,limit}=data[field];
      assert(used>0);
      assert.equal(data.violations.includes(field),remaining<0);
      assert.equal(used+remaining,limit);
    }
    console.log(key,'V1 projection',data.gzipBytes.used,'remaining',data.gzipBytes.remaining,
      'decoded remaining',data.decodedBytes.remaining,'file slots',data.files.remaining);
  }
  assert.deepEqual(Object.keys(report.plates.byId),deliveryPlates);
  assert.equal(report.installedFiles.used,names.length+1);
  assert.equal(report.largestInstalledBytes.used,Math.max(...sizes,comments.length));
  assert.equal(report.full,null,'no full-bundle measurements without a build');
});

test('V1 projection matches its independent signed writer and shows negative headroom without blocking V2',async t=>{
  const root=await mkdtemp(join(tmpdir(),'dg-v1-budget-'));
  t.after(()=>rm(root,{recursive:true,maxRetries:5}));
  await copyDocuments(root);
  await mkdir(join(root,'src'));
  const version='0.0.1',files=new Map([
    ['src/runner.mjs',Buffer.from('export default 1;')],
    ['src/settings.mjs',Buffer.from("export const VERSION = '"+version+"';")]
  ]);
  for(const [name,data] of files)await writeFile(join(root,name),data);
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const {assets}=await buildRelease({root,version,privateKey});
  const signed=verifyManifest(assets.get(manifestName),assets.get(signatureName),publicKey,version);
  assert.equal(signed.sha256,digest(assets.get(packageName(version))));
  files.set('src/distribution-notices.mjs',(await releaseDocuments(root)).comments);
  const measure=()=>legacyProjection(files,new Set(),version);
  const result=measure();
  assert.equal(result.gzipBytes.used,signed.bytes);
  assert.equal(result.sha256,signed.sha256);
  assert(result.fits);
  for(const key of ['gzipBytes','jsonBytes','decodedBytes','files','largestBase64','largestFileBytes']){
    assert(result[key].remaining>=0);
  }
  const verify=fields=>{
    const raw=Buffer.from(JSON.stringify({...signed,...fields}));
    return verifyManifest(raw,sign(null,raw,privateKey),publicKey,version);
  };
  const MiB=1024*1024;
  assert.equal(verify({bytes:8*MiB}).bytes,8*MiB);
  assert.throws(()=>verify({bytes:8*MiB+1}),/UPDATE_MANIFEST/);
  // JSON whitespace can reach the expansion boundary independently of the
  // decoded-file ceiling. Check the installed staging path with signed data.
  const json=gunzipSync(assets.get(packageName(version)));
  const staged=length=>{
    const body=gzipSync(Buffer.concat([json,Buffer.alloc(length-json.length,32)]));
    return stagePackage(root,verify({bytes:body.length,sha256:digest(body)}),body);
  };
  await discardStage(root,await staged(16*MiB));
  await assert.rejects(staged(16*MiB+1),/UPDATE_ARCHIVE/);
  const tooLarge=Buffer.alloc(3*1024*1024/4*3+1);
  files.set('src/large.mjs',tooLarge);
  await writeFile(join(root,'src','large.mjs'),tooLarge);
  assert.deepEqual(measure().violations,['largestBase64','largestFileBytes']);
  await assert.rejects(buildRelease({root,version,privateKey}),/UPDATE_ARCHIVE/);
  for(let i=0;i<260;i++)files.set('src/f'+i+'.mjs',Buffer.from('x'));
  assert(measure().violations.includes('files'));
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
