import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFile,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inflateSync} from 'node:zlib';

test('offline icon builds reproduce every frame and refuse a changed SVG or existing destination',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dg-icons-'));
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:5}));
  for(const path of ['scripts','docs/brand'])await mkdir(join(dir,path),{recursive:true});
  const master='docs/brand/app-icon.svg',script='scripts/build-icons.mjs';
  for(const path of [master,script])await copyFile(new URL('../'+path,import.meta.url),join(dir,path));
  const build=out=>spawnSync(process.execPath,[script,out],{cwd:dir,windowsHide:true,encoding:'utf8'});
  for(const out of ['first','second']){
    const result=build(out);
    assert.equal(result.status,0,result.stderr);
  }
  assert.match(build('first').stderr,/new output directory/);
  const files={};
  for(const name of ['DexGraft.ico','DexGraft.icns']){
    files[name]=await readFile(join(dir,'first',name));
    assert.deepEqual(await readFile(join(dir,'second',name)),files[name]);
  }

  // Hash the decoded scanlines so a different zlib version can also run this
  // test. The encoder emits a single IDAT between IHDR and IEND, filter 0.
  const hash=createHash('sha256');
  function frame(png){
    assert.equal(png.toString('ascii',37,41),'IDAT');
    hash.update(inflateSync(png.subarray(41,-16)));
  }
  const ico=files['DexGraft.ico'],icns=files['DexGraft.icns'];
  assert.equal(ico.readUInt16LE(4),9);
  for(let i=6;i<6+9*16;i+=16){
    const offset=ico.readUInt32LE(i+12);
    frame(ico.subarray(offset,offset+ico.readUInt32LE(i+8)));
  }
  for(let i=8;i<icns.length;){
    const length=icns.readUInt32BE(i+4);
    assert.ok(length>8&&i+length<=icns.length);
    frame(icns.subarray(i+8,i+length));
    i+=length;
  }
  assert.equal(hash.digest('hex'),'0c6cafb808ad3aa59f14b3818dd33c70a6c5750620f876b00714ee640de35474');
  await writeFile(join(dir,master),'<svg/>');
  assert.match(build('stale').stderr,/Icon master changed/);
});
