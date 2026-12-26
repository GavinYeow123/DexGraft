import {test} from 'node:test';
import {equal,deepEqual,rejects,throws} from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {assemble,channelFor,publishDraft,verifyAssets,verifySourceZip} from '../scripts/publish.mjs';
import {createSourceArchive} from './source-archive.mjs';
import {PRODUCT_VERSION,VERSION,NATIVE_BASE} from '../src/settings.mjs';
import {signedProduct} from '../src/product-release.mjs';
import {digest,packageName} from '../src/update-package.mjs';

const tag='v'+PRODUCT_VERSION,prefix='DexGraft-'+PRODUCT_VERSION,sha='a'.repeat(40);
test('only supported product tags can select Stable or Beta',()=>{
  equal(channelFor('v1.0.0'),'stable');
  equal(channelFor('v1.3.7'),'stable');
  for(const valid of ['v1.0.0-beta.1','v2.0.0-rc.2','v1.0.0-beta'])equal(channelFor(valid),'beta');
  for(const bad of ['v1.0.0-beta.01','1.0.0','v1.0.0+test','v1.0.0/other','main'])throws(()=>channelFor(bad));
});

test('release signing without the environment secret stops before reading any build inputs',()=>{
  const script=fileURLToPath(new URL('../scripts/publish.mjs',import.meta.url));
  const result=spawnSync(process.execPath,[script,'sign','missing','missing','missing',tag],{
    windowsHide:true,encoding:'utf8',env:{SystemRoot:process.env.SystemRoot}
  });
  equal(result.status,1);
  equal(result.stderr.trim(),'PUBLISH_NO_KEY');
});

test('Source.zip covers every reviewed file exactly once, including dotfiles and raw bytes',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dg-zip-'));
  t.after(()=>rm(dir,{recursive:true,maxRetries:5}));
  const path=join(dir,'Source.zip'),count=await createSourceArchive(path);
  const zip=await readFile(path);
  equal(await verifySourceZip(zip),count);
  const end=zip.length-22,central=zip.readUInt32LE(end+16);
  equal(zip.subarray(30,44).toString(),'.gitattributes');
  const invalid=async edit=>{
    const bytes=Buffer.from(zip);
    edit(bytes);
    await rejects(verifySourceZip(bytes),/PUBLISH_SOURCE_ZIP/);
  };
  for(const bad of [Buffer.alloc(1),zip.subarray(0,-1),Buffer.concat([zip,Buffer.alloc(1)])])
    await rejects(verifySourceZip(bad),/PUBLISH_SOURCE_ZIP/);
  for(const delta of [-1,1])await invalid(b=>{
    b.writeUInt16LE(count+delta,end+8);b.writeUInt16LE(count+delta,end+10);
  });
  await invalid(b=>{b[30]^=1;}); // Local name only
  await invalid(b=>{b[central+46]^=1;}); // Central name only
  for(const name of ['../outside.txt','.GitAttributes','src/bridge.mjs'])await invalid(b=>{
    equal(name.length,14);
    b.write(name,30);b.write(name,central+46);
  });
  await invalid(b=>{b[central+42]^=1;}); // Central offset
  await invalid(b=>{b[central+41]^=1;}); // File attributes
  await invalid(b=>{b[14]^=1;b[central+16]^=1;}); // CRC
  await invalid(b=>{b.writeUInt32LE(0xffffffff,22);b.writeUInt32LE(0xffffffff,central+24);});
  await invalid(b=>{b[44]^=1;}); // Deflate stream with unchanged headers
});

test('both full packages and the adapter are bound to one product manifest and pinned public key',async t=>{
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const build=await mkdtemp(join(tmpdir(),'dg-publish-'));
  t.after(()=>rm(build,{recursive:true,maxRetries:5}));
  const p=join(build,'portable'),sourceZip=join(build,prefix+'-Source.zip');
  await mkdir(join(p,'runtime'),{recursive:true});
  await mkdir(join(p,'versions'));
  const base={'Launcher.exe':'shell','Maintenance.exe':'shell','runtime/node.exe':'node','LICENSE':'license'};
  for (const [name,text] of Object.entries({...base,'powertools.json':JSON.stringify({base:VERSION,native:NATIVE_BASE}),
    'current.json':'state','versions/adapter':'adapter'}))await writeFile(join(p,name),text);
  const {crc32}=await import('node:zlib');
  const header=Buffer.alloc(30),node=Buffer.from('node'),name=Buffer.from('runtime/node.exe');
  header.writeUInt32LE(0x04034b50);header.writeUInt32LE(crc32(node),14);
  header.writeUInt32LE(node.length,18);header.writeUInt32LE(node.length,22);
  header.writeUInt16LE(name.length,26);
  const zip=Buffer.concat([header,name,node,Buffer.from([80,75,1,2])]);
  await writeFile(sourceZip,'source');
  await writeFile(join(build,prefix+'-Portable-x64.zip'),zip);
  const exe=join(build,prefix+'-Setup-x64.exe');
  await writeFile(exe,Buffer.concat([Buffer.from('MZ'),zip]));
  const params={build,sourceZip,privateKey,tag};
  await rejects(assemble(params),/KEY_MISMATCH/);
  await rejects(assemble({...params,tag:'v0.0.1'},publicKey),/VERSION/);
  await rejects(assemble(params,publicKey),/PUBLISH_SOURCE_ZIP/);
  await rm(sourceZip);
  await createSourceArchive(sourceZip);
  const assets=await assemble(params,publicKey);
  equal(assets.size,23);
  const split=assets.get(prefix+'-Code.ptgz');
  equal(split.length<assets.get(packageName(VERSION)).length*.65,true);
  const plates=['success','failure','ext','extra-read','extra-notes','extra-sip','extra-list','extra-yawn','extra-sleep','extra-peek'];
  for(const id of plates)
    equal(assets.get(prefix+'-Keke-'+id+'.webp').toString('ascii',8,16),'WEBPVP8L');
  equal(assets.get(prefix+'-Runtime.bin').equals(node),true);
  equal(assets.get(prefix+'-Native.bin').includes(Buffer.from('nodePK')),false);
  const m=signedProduct(assets.get('dexgraft-release.json'),assets.get('dexgraft-release.sig'),publicKey,PRODUCT_VERSION);
  deepEqual(m.keke.plates.map(p=>p.id),plates);
  for(const row of m.keke.plates){
    const image=assets.get(prefix+'-Keke-'+row.id+'.webp');
    equal(row.bytes,image.length);
    equal(row.sha256,digest(image));
  }
  equal(m.native,NATIVE_BASE);
  equal(m.handoff,1);
  equal(m.components.nodeHash,digest(node));
  equal(m.components.imageHash,digest(zip));
  equal(m.adapter,VERSION);
  equal(m.incremental.name,packageName(VERSION));
  equal(m.baseHash,digest(Object.keys(base).sort().map(k=>k+' '+digest(base[k])+'\n').join('')));
  for(const name of assets.keys()){
    const copy=new Map(assets),changed=Buffer.from(assets.get(name));
    changed[0]^=1;
    copy.set(name,changed);
    await rejects(verifyAssets(copy,tag,publicKey),name);
  }
  // Source.zip is outside the product signature. Recomputing the unsigned
  // checksum list must not permit a replacement source archive.
  const swapped=new Map(assets);
  swapped.set(prefix+'-Source.zip',Buffer.from('other sources'));
  swapped.set('SHA256SUMS.txt',Buffer.from([...swapped.keys()].filter(k=>k!=='SHA256SUMS.txt')
    .sort().map(name=>digest(swapped.get(name))+'  '+name+'\n').join('')));
  await rejects(verifyAssets(swapped,tag,publicKey),/PUBLISH_SOURCE_ZIP/);
  await writeFile(exe,'wrong installer');
  await rejects(assemble(params,publicKey),/BUNDLE/);
});

function assertNotes(text){
  for(const name of ['Setup-x64.exe','Portable-x64.zip','Source.zip','SHA256SUMS.txt'])
    equal(text.includes('https://github.com/GavinYeow123/DexGraft/releases/download/'+tag+'/'+
      (name==='SHA256SUMS.txt'?'':prefix+'-')+name),true,'Missing versioned link to '+name);
  equal(text.includes('[!WARNING]'),false);
  equal(text.length<=4096,true);
}

function fakeGitHub(fault) {
  const assets=new Map([['demo.zip',Buffer.from('demo')],['demo.sig',Buffer.from('sig')]]);
  const calls=[];
  let release,reads=0;
  const request=async(method,path,body)=>{
    calls.push(method+' '+path);
    if(path==='/commits/refs/tags/'+tag)return {sha:fault==='moved'&&++reads===2?'0'.repeat(40):sha};
    if(path==='/releases?per_page=100&page=1')return fault==='exists'?[{tag_name:tag}]:[];
    if(path==='/releases'&&method==='POST'){
      equal(body.draft,true);
      assertNotes(body.body);
      equal(body.generate_release_notes,undefined);
      equal(body.prerelease,channelFor(tag)==='beta');
      return release={...body,id:42,assets:[]};
    }
    if(path.startsWith('/releases/42/assets?name=')&&method==='POST') {
      const name=path.split('=')[1];
      release.assets.push({name,state:'uploaded',size:body.length,digest:'sha256:'+(fault==='changed'?'bad':digest(body))});
      return;
    }
    if(path==='/releases/42'&&method==='GET')return release;
    if(path==='/releases/42'&&method==='PATCH') {
      equal(body.make_latest,channelFor(tag)==='beta'?'false':'true');
      Object.assign(release,body);
      return release;
    }
    throw Error('Unexpected request');
  };
  return {params:{tag,sha,assets,request},calls};
}

test('only a verified new draft can be published and the public release is read back',async()=>{
  const {params,calls}=fakeGitHub();
  await publishDraft(params);
  deepEqual(calls.slice(-4),['GET /releases/42','GET /commits/refs/tags/'+tag,'PATCH /releases/42','GET /releases/42']);
});
test('duplicate releases, moved tags and mismatched GitHub digests stop publication',async()=>{
  for(const [fault,expected] of [['exists',/EXISTS/],['moved',/TAG_MOVED/],['changed',/REMOTE_ASSET/]]){
    const {params,calls}=fakeGitHub(fault);
    await rejects(publishDraft(params),expected);
    equal(calls.includes('PATCH /releases/42'),false);
    if(fault==='exists')equal(calls.some(c=>c.startsWith('POST')),false);
  }
});
