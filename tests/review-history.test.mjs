import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {copyFile,mkdtemp,readFile,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const scripts=new URL('../scripts/',import.meta.url);
const history=JSON.parse(await readFile(new URL('review-history.json',scripts),'utf8'));

test('all original archive and verifier pins match the trusted release matrix',async()=>{
  const laboratory=await readFile(new URL('native-lab.ps1',import.meta.url),'utf8');
  const review=await readFile(new URL('review.ps1',scripts),'utf8');
  const native=history.filter(row=>!row.onlineOnly);
  // Keep exact historical product and archive identities when moving past
  // same-native adapters into the native installer and rollback matrix.
  assert.deepEqual(history.filter(row=>row.onlineOnly),[
    {
      "id": "online1130",
      "parameter": "Online1130Zip",
      "version": "v1.13.0",
      "adapter": "0.28.0",
      "native": "0.15.0.29",
      "archiveSha256": "4d537afd09cad4d600e7c337e4fe13cf9ca207996e864f4085a84236c3ac1552",
      "verifierSha256": "13a1ba44f9077c8bad5851069dd87aec0a3644e9a4e551f220f0c1fdda4f12a9",
      "online": true,
      "onlineOnly": true,
      "baseHash": "5417eb631bde3358459448995b93cf8e8028ab070cbd075267d5ae240995f0c9"
    },
    {
      "id": "online1140",
      "parameter": "Online1140Zip",
      "version": "v1.14.0",
      "adapter": "0.29.0",
      "native": "0.15.0.29",
      "archiveSha256": "adc9cf0824b85137d43eb42dd7704fbe858b80ac0b52efa9379726ca2084227b",
      "verifierSha256": "13a1ba44f9077c8bad5851069dd87aec0a3644e9a4e551f220f0c1fdda4f12a9",
      "online": true,
      "onlineOnly": true,
      "baseHash": "2f2df7b458a238b430c7242376804cf9bcb6901cb34259998beab4ea427bb34a"
    },
    {
      "id": "online1150",
      "parameter": "Online1150Zip",
      "version": "v1.15.0",
      "adapter": "0.30.0",
      "native": "0.15.0.29",
      "archiveSha256": "8ca35347b6b5ef2eaa8b669afdd37d45e68555bcfb28920bcb1f3d86bf516da8",
      "verifierSha256": "13a1ba44f9077c8bad5851069dd87aec0a3644e9a4e551f220f0c1fdda4f12a9",
      "online": true,
      "onlineOnly": true,
      "baseHash": "5ee19f107a58897e832430f94c482a88f1308dfc18077ce929474633d87c6e0f"
    },
    {
      "id": "online1151",
      "parameter": "Online1151Zip",
      "version": "v1.15.1",
      "adapter": "0.30.1",
      "native": "0.15.0.29",
      "archiveSha256": "7aa96333ce2a8e96fde9a955711b61a2a13ab2c27b3b1748269d729c9b41796e",
      "verifierSha256": "13a1ba44f9077c8bad5851069dd87aec0a3644e9a4e551f220f0c1fdda4f12a9",
      "online": true,
      "onlineOnly": true,
      "baseHash": "a5a0e772813dc0600f19634af995e3f715f84c9abbe28e098ffa38c2ed654f54"
    }
  ]);
  assert.deepEqual(native.slice(34),[
    {
      "id": "stable1100",
      "parameter": "Stable1100Zip",
      "version": "v1.10.0",
      "adapter": "0.25.0",
      "native": "0.15.0.28",
      "archiveSha256": "2ebc92258ffabf84a8d645e6c16a5a874cc204f1008aae32a95cc16a20f8d17c",
      "verifierSha256": "85ff0ce06ef34da8c2fe1b337b06deb5b3d8920aea0e01a4a6d22ae30fcb60f7",
      "online": true,
      "baseHash": "286f1abf09e06dbfbab0f7a075c1cf650c11c8b79a749ab9b90cd59f066f9244"
    },
    {
      "id": "stable1110",
      "parameter": "Stable1110Zip",
      "version": "v1.11.0",
      "adapter": "0.26.0",
      "native": "0.15.0.28",
      "archiveSha256": "fe94d1369b401cb526b127a1e4ad9004b141f8dfef7f9f1fc8d0dfbbe728231b",
      "verifierSha256": "85ff0ce06ef34da8c2fe1b337b06deb5b3d8920aea0e01a4a6d22ae30fcb60f7",
      "online": true,
      "baseHash": "d41f28215c8ab75d878607ced20c6989dbefd4574e02b77a451db9955f2c0132"
    },
    {
      "id": "stable1120",
      "parameter": "Stable1120Zip",
      "version": "v1.12.0",
      "adapter": "0.27.0",
      "native": "0.15.0.28",
      "archiveSha256": "709c4daeec4b24285aee00a9a8a091191e1f1d99933f863a9f6b152201e75325",
      "verifierSha256": "85ff0ce06ef34da8c2fe1b337b06deb5b3d8920aea0e01a4a6d22ae30fcb60f7",
      "online": true,
      "baseHash": "fc7b2b0db900d83a056fed64109c44a840b7d4aab3a82acb412758206f5f3f4d"
    },
    {
      "id": "stable1121",
      "parameter": "Stable1121Zip",
      "version": "v1.12.1",
      "adapter": "0.27.1",
      "native": "0.15.0.28",
      "archiveSha256": "9b020185678ed7514e5171facf5639e1b3b63131bf5f2b7a5d79fd6701626b33",
      "verifierSha256": "85ff0ce06ef34da8c2fe1b337b06deb5b3d8920aea0e01a4a6d22ae30fcb60f7",
      "online": true,
      "baseHash": "34a84b68aad5ff1e6cc902d1a437985316b1d5bc56d3f6257a28c643317a0a13"
    }
  ]);
  assert.deepEqual(native.slice(31,34),[
    {
      "id": "stable180",
      "parameter": "Stable180Zip",
      "version": "v1.8.0",
      "adapter": "0.23.0",
      "native": "0.15.0.25",
      "archiveSha256": "c51a68b9f003dec8f2b57de2ff922c83bf70b4083b6cff25fc30c022a4cfefb6",
      "verifierSha256": "04df57d5f0fe209c29b67c9f1a3393a32d1b8ee5abe1e71c51433ec77c221b72",
      "online": true,
      "baseHash": "83bca65eb5f991bb22bde8d177317158f3ddf356f08ca02f2d822d6400e58b2e"
    },
    {
      "id": "stable181",
      "parameter": "Stable181Zip",
      "version": "v1.8.1",
      "adapter": "0.23.1",
      "native": "0.15.0.26",
      "archiveSha256": "5d13c7da12fb039445c8521c6dec8ca2e8e57b5a03afcd508134c2234199f9cb",
      "verifierSha256": "388fd58385dd4e394c9886371b8268179277b7c27acf28f9ffcdb28ad1cfee42",
      "online": true,
      "baseHash": "bc4b820ec362be981ba198f9d6aafb69182c76748a6b1da56bc65167304bbdf4"
    },
    {
      "id": "stable190",
      "parameter": "Stable190Zip",
      "version": "v1.9.0",
      "adapter": "0.24.0",
      "native": "0.15.0.27",
      "archiveSha256": "85cab871826df37a29a2bd1f0edaff39d1de1764da50030246d138094263e238",
      "verifierSha256": "5e5c15e8d52b4b6d3517506934e703d4e67194e6f00aafff9d576a50704b319a",
      "online": true,
      "baseHash": "244e856831e8f868bb386f6487bad2eaa765412bd4b5d04ef7b83858534a5875"
    }
  ]);
  assert.deepEqual(native.slice(24,31),[
    {
      "id": "stable162",
      "parameter": "Stable162Zip",
      "version": "v1.6.2",
      "adapter": "0.21.2",
      "native": "0.15.0.24",
      "archiveSha256": "29eb2a8ce500c52bfd08b2d859ed36bf18d7ed25640ccaf420301a3f4100e5fd",
      "verifierSha256": "4b1a9ba2b5c8dd5fe1823177ebf6a8b253006c9d837b9973ad02ebefc368e3bf",
      "online": true,
      "baseHash": "372a5cdac578bc23bf651a3ddabe491aa7a7182cb895a089c4a9fa0fd38d33f9"
    },
    {
      "id": "stable170",
      "parameter": "Stable170Zip",
      "version": "v1.7.0",
      "adapter": "0.22.0",
      "native": "0.15.0.24",
      "archiveSha256": "e7f5593db18a3d784cdd064b050ac39458f73cc3d627874e3e2f3e2621d994ad",
      "verifierSha256": "4b1a9ba2b5c8dd5fe1823177ebf6a8b253006c9d837b9973ad02ebefc368e3bf",
      "online": true,
      "baseHash": "072a7f467780edabd0a1164775ea3d2b231f732f0124094099f696bf18f1e08d"
    },
    {
      "id": "stable171",
      "parameter": "Stable171Zip",
      "version": "v1.7.1",
      "adapter": "0.22.1",
      "native": "0.15.0.24",
      "archiveSha256": "75aaf45658c52af12bf1e6760c81dfd9214316526204f136392fcfddfad5e8c7",
      "verifierSha256": "4b1a9ba2b5c8dd5fe1823177ebf6a8b253006c9d837b9973ad02ebefc368e3bf",
      "online": true,
      "baseHash": "548168b0a556fba1596ec1eaddaf7cd275dc3acacea6455d4e11712b784e8eac"
    },
    {
      "id": "stable172",
      "parameter": "Stable172Zip",
      "version": "v1.7.2",
      "adapter": "0.22.2",
      "native": "0.15.0.24",
      "archiveSha256": "aa24ef038b69def295d115b5f3fd33ee73d567a74481a992a96f3dd0572a0c3a",
      "verifierSha256": "4b1a9ba2b5c8dd5fe1823177ebf6a8b253006c9d837b9973ad02ebefc368e3bf",
      "online": true,
      "baseHash": "0a788c5dff31f97cace5174f74033cf467caf720f979d61d8962871469e60a78"
    },
    {
      "id": "stable173",
      "parameter": "Stable173Zip",
      "version": "v1.7.3",
      "adapter": "0.22.3",
      "native": "0.15.0.24",
      "archiveSha256": "77e7739d1a35cd89170d89570036685b9c11ab6da61aea6a09974b267024f681",
      "verifierSha256": "4b1a9ba2b5c8dd5fe1823177ebf6a8b253006c9d837b9973ad02ebefc368e3bf",
      "online": true,
      "baseHash": "ce44a94fd955bf0a879be9316146acb3836a02d4b27a67e1279e8e46cc929737"
    },
    {
      "id": "stable174",
      "parameter": "Stable174Zip",
      "version": "v1.7.4",
      "adapter": "0.22.4",
      "native": "0.15.0.24",
      "archiveSha256": "dfffded588dfcb9cad1e3c6285815abac72f17323ab8f1589d9c0283601ffbba",
      "verifierSha256": "4b1a9ba2b5c8dd5fe1823177ebf6a8b253006c9d837b9973ad02ebefc368e3bf",
      "online": true,
      "baseHash": "627b77fc8bf51eff743faf23e2418bca51d9435157b46e9325caef29fec3b666"
    },
    {
      "id": "stable175",
      "parameter": "Stable175Zip",
      "version": "v1.7.5",
      "adapter": "0.22.5",
      "native": "0.15.0.24",
      "archiveSha256": "989704389a2f2b45b820f9048afc66090d4579292a55fc39680703d61f1a290c",
      "verifierSha256": "4b1a9ba2b5c8dd5fe1823177ebf6a8b253006c9d837b9973ad02ebefc368e3bf",
      "online": true,
      "baseHash": "79c186e0b2b6fca2b9105e6eb08d0a92842d5e080ab9321536aa66e112d7981c"
    }
  ]);
  assert.deepEqual(native.slice(19,24),[
    {
      "id": "stable153",
      "parameter": "Stable153Zip",
      "version": "v1.5.3",
      "adapter": "0.20.3",
      "native": "0.15.0.22",
      "archiveSha256": "c922b9a49faeb1e63ac52670164ec41d42e11746c9e0fdcc47c7efad9aa56acf",
      "verifierSha256": "cc84d4575d1440bc4633f1cfbbecaff2f88f53b9ae71c27dc3a0ef8699f2936c",
      "online": true,
      "baseHash": "4e7ae34053b464a370f58d2fadeadc64acaf32bc7a3fc6cc21dc1f2e27bf2e3f"
    },
    {
      "id": "stable154",
      "parameter": "Stable154Zip",
      "version": "v1.5.4",
      "adapter": "0.20.4",
      "native": "0.15.0.22",
      "archiveSha256": "4a995782baef81030e7a3130a10c1b7ac6f348d606bbfb26372806679074ed94",
      "verifierSha256": "cc84d4575d1440bc4633f1cfbbecaff2f88f53b9ae71c27dc3a0ef8699f2936c",
      "online": true,
      "baseHash": "6a3bf28baa5efb45177849ce96f9ba7cac005b9292f80804bf9c33d8a7c23193"
    },
    {
      "id": "stable155",
      "parameter": "Stable155Zip",
      "version": "v1.5.5",
      "adapter": "0.20.5",
      "native": "0.15.0.22",
      "archiveSha256": "6e200a087e3bd04fb812853f893a4a3d79f3a0220edf002f53775dc7eeb35984",
      "verifierSha256": "cc84d4575d1440bc4633f1cfbbecaff2f88f53b9ae71c27dc3a0ef8699f2936c",
      "online": true,
      "baseHash": "8b5b9972d872b550bd9ef45fd129629b7c39f6372a27c709c4d8c7f726b3eefb"
    },
    {
      "id": "stable160",
      "parameter": "Stable160Zip",
      "version": "v1.6.0",
      "adapter": "0.21.0",
      "native": "0.15.0.23",
      "archiveSha256": "a1a3ec2fbd698c8a140af31cf114d69c2f9fc7ab711d433e20ef5f0170c829cf",
      "verifierSha256": "0aed9499e4e5971ae1a7172efa4cd756c89ff0e89cb322a6647bcbc1ded1c1c1",
      "online": true,
      "baseHash": "cefbc9eed999e5317b8e637a43202f8ab45477a3a9e8ff0bf947bb782385dc4b"
    },
    {
      "id": "stable161",
      "parameter": "Stable161Zip",
      "version": "v1.6.1",
      "adapter": "0.21.1",
      "native": "0.15.0.23",
      "archiveSha256": "1b235d4cfa9200b20cd04d00c3c8229392c47edb63e306ba7205d3412cd80ac5",
      "verifierSha256": "0aed9499e4e5971ae1a7172efa4cd756c89ff0e89cb322a6647bcbc1ded1c1c1",
      "online": true,
      "baseHash": "d230a14370c5f80b33346483e2323172c76f4be25306ca9cc77ce5563d5972ac"
    }
  ]);
  const pins=native.map(r=>[r.id,r.version,r.adapter,r.native,r.archiveSha256,r.verifierSha256,r.baseHash]);
  // Check the existing trust anchors independently of adding later versions.
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,10))).digest('hex'),
    '5d762a8a440e3def06fd1499d84b292fb0234e981f525ae1a9304e40e06c6dae');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,11))).digest('hex'),
    'e344a6b1abe40d5562d40827f58f23ccaa9562af78cef994fb4524faddc877aa');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,12))).digest('hex'),
    'b93b6e4b3a3dff214f6039789ea8435ae41135f7250d11bc4bc6a01257d5b249');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,13))).digest('hex'),
    '3e542a3cd23f66fa555bf486cf371328523cfd1efaf29b46905a0f6cd1641ee9');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,14))).digest('hex'),
    '4715b7aa1ffa4771dd070fb3ded61108c51a6a9fb9af204287cd32f0e3eeaf4a');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,15))).digest('hex'),
    '172f020cd840cce8e27ca8939717b0a8875573531984a22e8d572ff629fb5f49');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,16))).digest('hex'),
    '6a4d16f28c2aad544f9636624768971052c4b726743008a5289765d14c872752');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,17))).digest('hex'),
    'f46a1b40aebcb181231c98c331c8e9eec0b8cda25a1a384bbc96dd35cd7c45a9');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,18))).digest('hex'),
    'adeca4061346d542f7de64dec3de65451b576b2daf4d01ac08c4ff23ce363580');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,19))).digest('hex'),
    '00cbcf37a785a86d8aa870e8b7801e09804571ca7bac0c4370b1303b30700862');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,22))).digest('hex'),
    'd3bbbb335e6c9fbb24b8d772d2ffcc67b5c185e8e125e416f85916fa3b523922');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,24))).digest('hex'),
    '056d7f549b7ed7fafce3d6b9f76165923466470e5f850156846e967e433e6848');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,31))).digest('hex'),
    '7609d04103587ded6c5513cddf3900d7dad28ca1c1859b3f73c201e557d222f1');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,32))).digest('hex'),
    'cc0397a694faa408ca70be38152ed2c44b6db375d1152accf70a3e251cec3304');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,33))).digest('hex'),
    'eeb03afa07444140672856d1a4edf69ac62d634054c23ed153f45a4f24474609');
  assert.equal(createHash('sha256').update(JSON.stringify(pins.slice(0,34))).digest('hex'),
    '82aba94dc06df0279750905c088804389d85e408fd77f460aeb55dee58486e9a');
  assert.equal(createHash('sha256').update(JSON.stringify(pins)).digest('hex'),
    '7ac53e228598d4372f3f9b9f1e290ac739d094821c3226ff05b41328d36c3099');
  const online=['beta3','beta5','stable100','stable110','stable120','stable130','stable131','stable140','stable141','stable150','stable151','stable152','stable153','stable154','stable155','stable160','stable161','stable162','stable170','stable171','stable172','stable173','stable174','stable175','stable180','stable181','stable190',
    'stable1100','stable1110','stable1120','stable1121','online1130','online1140','online1150','online1151'];
  assert.deepEqual(history.filter(r=>r.online).map(r=>r.id),online);
  assert.deepEqual(history.filter(r=>r.baseHash).map(r=>r.id),online);
  // Compatible builds may ship byte-identical verifier code. Keep all
  // original uniqueness assertions and separately pin later shared digests.
  assert.equal(new Set(native.slice(0,19).map(r=>r.verifierSha256)).size,19);
  assert.equal(new Set(native.slice(0,22).map(r=>r.verifierSha256)).size,20);
  assert.equal(new Set(native.slice(0,24).map(r=>r.verifierSha256)).size,21);
  assert.equal(new Set(native.slice(0,31).map(r=>r.verifierSha256)).size,22);
  assert.equal(new Set(native.slice(0,32).map(r=>r.verifierSha256)).size,23);
  assert.equal(new Set(native.slice(0,33).map(r=>r.verifierSha256)).size,24);
  assert.equal(new Set(native.slice(0,34).map(r=>r.verifierSha256)).size,25);
  assert.equal(new Set(native.map(r=>r.verifierSha256)).size,26);
  for(const name of ['id','parameter','archiveSha256']){
    assert.equal(new Set(history.map(r=>r[name])).size,history.length);
  }
  for(const row of native){
    assert.ok(laboratory.includes(row.archiveSha256));
    for(const source of [review,laboratory])assert.ok(source.includes('[string]$'+row.parameter));
  }
});

test('history preflight checks overrides, partial coverage, adapter paths and tampering',async t=>{
  const root=await mkdtemp(join(await realpath(tmpdir()),'dg-history-'));
  t.after(()=>rm(root,{recursive:true,maxRetries:5}));
  await copyFile(new URL('review-history.ps1',scripts),join(root,'review-history.ps1'));
  await copyFile(new URL('review-history.json',scripts),join(root,'review-history.json'));
  const result=execFileSync('pwsh',['-NoProfile','-NonInteractive','-Command',String.raw`
    $ErrorActionPreference='Stop'
    . ./review-history.ps1
    function Test-Preflight([string]$Previous9Zip,[string]$Previous12Zip,[string]$Previous13Zip,[string]$Previous14Zip,[string]$Previous15Zip,[string]$Previous16Zip,[string]$Previous17Zip,[string]$Previous18Zip,[string]$Previous19Zip,[string]$Previous20Zip,[string]$Previous21Zip,[string]$Stable153Zip,[string]$Stable154Zip,[string]$Stable155Zip,[string]$Stable160Zip,[string]$Stable161Zip,[string]$Stable162Zip,[string]$Stable170Zip,[string]$Stable171Zip,[string]$Stable172Zip,[string]$Stable173Zip,[string]$Stable174Zip,[string]$Stable175Zip,[string]$Stable180Zip,[string]$Stable181Zip,[string]$Stable190Zip,
      [string]$Stable1100Zip,[string]$Stable1110Zip,[string]$Stable1120Zip,[string]$Stable1121Zip,[switch]$All){
      Resolve-DexGraftHistory -Supplied $PSBoundParameters -Directory . -OutputDirectory . -RequireFull:$All
    }
    function Assert-Blocked($Action,$Reason){
      try {& $Action} catch {if($_.Exception.Message -match $Reason){return};throw}
      throw "Expected rejection: $Reason"
    }
    $list=Get-Content ./review-history.json -Raw | ConvertFrom-Json
    $list=@($list | Where-Object { !$_.onlineOnly })
    $list | ConvertTo-Json | Set-Content ./review-history.json
    if($list[14].adapter -ne '0.19.0'){throw 'Expected v1.4.0 adapter.'}
    if($list[15].adapter -ne '0.19.1'){throw 'Expected v1.4.1 adapter.'}
    if($list[16].adapter -ne '0.20.0'){throw 'Expected v1.5.0 adapter.'}
    if($list[17].adapter -ne '0.20.1'){throw 'Expected v1.5.1 adapter.'}
    if($list[18].adapter -ne '0.20.2'){throw 'Expected v1.5.2 adapter.'}
    if($list[19].adapter -ne '0.20.3'){throw 'Expected v1.5.3 adapter.'}
    if($list[20].adapter -ne '0.20.4'){throw 'Expected v1.5.4 adapter.'}
    if($list[21].adapter -ne '0.20.5'){throw 'Expected v1.5.5 adapter.'}
    if($list[22].adapter -ne '0.21.0'){throw 'Expected v1.6.0 adapter.'}
    if($list[23].adapter -ne '0.21.1'){throw 'Expected v1.6.1 adapter.'}
    if($list[24].adapter -ne '0.21.2'){throw 'Expected v1.6.2 adapter.'}
    if($list[25].adapter -ne '0.22.0'){throw 'Expected v1.7.0 adapter.'}
    if($list[26].adapter -ne '0.22.1'){throw 'Expected v1.7.1 adapter.'}
    if($list[27].adapter -ne '0.22.2'){throw 'Expected v1.7.2 adapter.'}
    if($list[28].adapter -ne '0.22.3'){throw 'Expected v1.7.3 adapter.'}
    if($list[29].adapter -ne '0.22.4'){throw 'Expected v1.7.4 adapter.'}
    if($list[30].adapter -ne '0.22.5'){throw 'Expected v1.7.5 adapter.'}
    if($list[31].adapter -ne '0.23.0'){throw 'Expected v1.8.0 adapter.'}
    if($list[32].adapter -ne '0.23.1'){throw 'Expected v1.8.1 adapter.'}
    if($list[33].adapter -ne '0.24.0'){throw 'Expected v1.9.0 adapter.'}
    if($list[34].adapter -ne '0.25.0'){throw 'Expected v1.10.0 adapter.'}
    if($list[35].adapter -ne '0.26.0'){throw 'Expected v1.11.0 adapter.'}
    if($list[36].adapter -ne '0.27.0'){throw 'Expected v1.12.0 adapter.'}
    if($list[37].adapter -ne '0.27.1'){throw 'Expected v1.12.1 adapter.'}
    $zip=[IO.Compression.ZipFile]::Open('fixture.zip',[IO.Compression.ZipArchiveMode]::Create)
    try {
      foreach($adapter in '0.15.0','0.16.0','0.17.0','0.18.0','0.18.1','0.19.0','0.19.1','0.20.0','0.20.1','0.20.2','0.20.3','0.20.4','0.20.5','0.21.0','0.21.1','0.21.2','0.22.0','0.22.1','0.22.2','0.22.3','0.22.4','0.22.5','0.23.0','0.23.1','0.24.0','0.25.0','0.26.0','0.27.0','0.27.1'){
        $file=$zip.CreateEntry("versions/$adapter/src/update-package.mjs").Open()
        try {$file.Write([Text.Encoding]::ASCII.GetBytes($adapter))} finally {$file.Dispose()}
      }
    } finally {$zip.Dispose()}
    Assert-Blocked {Test-Preflight -All} 'Incomplete history'
    $image=[IO.Compression.ZipFile]::OpenRead('fixture.zip')
    try {Assert-Blocked {Assert-DexGraftProgramPin $image $list[7]} 'Invalid program entry'}
    finally {$image.Dispose()}
    Assert-Blocked {Test-Preflight -Previous9Zip fixture.zip} 'Expected the original v1\.0\.0-beta\.3 '
    Assert-Blocked {Test-Preflight -Previous12Zip fixture.zip} 'Expected the original v1\.0\.0 '
    Assert-Blocked {Test-Preflight -Previous13Zip fixture.zip} 'Expected the original v1\.1\.0 '
    Assert-Blocked {Test-Preflight -Previous14Zip fixture.zip} 'Expected the original v1\.2\.0 '
    Assert-Blocked {Test-Preflight -Previous15Zip fixture.zip} 'Expected the original v1\.3\.0 '
    Assert-Blocked {Test-Preflight -Previous16Zip fixture.zip} 'Expected the original v1\.3\.1 '
    Assert-Blocked {Test-Preflight -Previous17Zip fixture.zip} 'Expected the original v1\.4\.0 '
    Assert-Blocked {Test-Preflight -Previous18Zip fixture.zip} 'Expected the original v1\.4\.1 '
    Assert-Blocked {Test-Preflight -Previous19Zip fixture.zip} 'Expected the original v1\.5\.0 '
    $original=Get-Content ./review-history.json -Raw
    Assert-Blocked {Test-Preflight -Previous20Zip fixture.zip} 'Expected the original v1\.5\.1 '
    Assert-Blocked {Test-Preflight -Previous21Zip fixture.zip} 'Expected the original v1\.5\.2 '
    Assert-Blocked {Test-Preflight -Stable153Zip fixture.zip} 'Expected the original v1\.5\.3 '
    Assert-Blocked {Test-Preflight -Stable154Zip fixture.zip} 'Expected the original v1\.5\.4 '
    Assert-Blocked {Test-Preflight -Stable155Zip fixture.zip} 'Expected the original v1\.5\.5 '
    Assert-Blocked {Test-Preflight -Stable160Zip fixture.zip} 'Expected the original v1\.6\.0 '
    Assert-Blocked {Test-Preflight -Stable161Zip fixture.zip} 'Expected the original v1\.6\.1 '
    Assert-Blocked {Test-Preflight -Stable162Zip fixture.zip} 'Expected the original v1\.6\.2 '
    Assert-Blocked {Test-Preflight -Stable170Zip fixture.zip} 'Expected the original v1\.7\.0 '
    Assert-Blocked {Test-Preflight -Stable171Zip fixture.zip} 'Expected the original v1\.7\.1 '
    Assert-Blocked {Test-Preflight -Stable172Zip fixture.zip} 'Expected the original v1\.7\.2 '
    Assert-Blocked {Test-Preflight -Stable173Zip fixture.zip} 'Expected the original v1\.7\.3 '
    Assert-Blocked {Test-Preflight -Stable174Zip fixture.zip} 'Expected the original v1\.7\.4 '
    Assert-Blocked {Test-Preflight -Stable175Zip fixture.zip} 'Expected the original v1\.7\.5 '
    Assert-Blocked {Test-Preflight -Stable180Zip fixture.zip} 'Expected the original v1\.8\.0 '
    Assert-Blocked {Test-Preflight -Stable181Zip fixture.zip} 'Expected the original v1\.8\.1 '
    Assert-Blocked {Test-Preflight -Stable190Zip fixture.zip} 'Expected the original v1\.9\.0 '
    Assert-Blocked {Test-Preflight -Stable1100Zip fixture.zip} 'Expected the original v1\.10\.0 '
    Assert-Blocked {Test-Preflight -Stable1110Zip fixture.zip} 'Expected the original v1\.11\.0 '
    Assert-Blocked {Test-Preflight -Stable1120Zip fixture.zip} 'Expected the original v1\.12\.0 '
    Assert-Blocked {Test-Preflight -Stable1121Zip fixture.zip} 'Expected the original v1\.12\.1 '
    foreach($slot in 0..30){
      $list=$original | ConvertFrom-Json
      $row=@($list | Where-Object online)[$slot]
      $id,$parameter,$adapter=switch($slot){
        0 {'beta3','Previous9Zip','0.15.0'}
        1 {'beta5','Previous11Zip','0.15.0'}
        2 {'stable100','Previous12Zip','0.15.0'}
        3 {'stable110','Previous13Zip','0.16.0'}
        4 {'stable120','Previous14Zip','0.17.0'}
        5 {'stable130','Previous15Zip','0.18.0'}
        6 {'stable131','Previous16Zip','0.18.1'}
        7 {'stable140','Previous17Zip','0.19.0'}
        8 {'stable141','Previous18Zip','0.19.1'}
        9 {'stable150','Previous19Zip','0.20.0'}
        10 {'stable151','Previous20Zip','0.20.1'}
        11 {'stable152','Previous21Zip','0.20.2'}
        12 {'stable153','Stable153Zip','0.20.3'}
        13 {'stable154','Stable154Zip','0.20.4'}
        14 {'stable155','Stable155Zip','0.20.5'}
        15 {'stable160','Stable160Zip','0.21.0'}
        16 {'stable161','Stable161Zip','0.21.1'}
        17 {'stable162','Stable162Zip','0.21.2'}
        18 {'stable170','Stable170Zip','0.22.0'}
        19 {'stable171','Stable171Zip','0.22.1'}
        20 {'stable172','Stable172Zip','0.22.2'}
        21 {'stable173','Stable173Zip','0.22.3'}
        22 {'stable174','Stable174Zip','0.22.4'}
        23 {'stable175','Stable175Zip','0.22.5'}
        24 {'stable180','Stable180Zip','0.23.0'}
        25 {'stable181','Stable181Zip','0.23.1'}
        26 {'stable190','Stable190Zip','0.24.0'}
        27 {'stable1100','Stable1100Zip','0.25.0'}
        28 {'stable1110','Stable1110Zip','0.26.0'}
        29 {'stable1120','Stable1120Zip','0.27.0'}
        30 {'stable1121','Stable1121Zip','0.27.1'}
      }
      $row.archiveSha256=(Get-FileHash fixture.zip).Hash.ToLowerInvariant()
      $row.verifierSha256=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::ASCII.GetBytes($adapter))).ToLowerInvariant()
      $list | ConvertTo-Json | Set-Content ./review-history.json
      $plan=Test-Preflight
      if($plan.missing.Count -ne 37 -or $plan.present.Count -ne 1 -or $plan.present[0] -ne $id -or
         $plan.native[0] -ne "-$parameter" -or $plan.native[1] -ne (Resolve-Path fixture.zip).Path -or
         $plan.online.Count -ne 31 -or $plan.notices[0] -ne "--$id-verifier"){throw 'Incorrect partial history plan.'}
      foreach($i in 0..30){
        $expected=if($i -eq $slot){$plan.native[1]}else{'-'}
        if($plan.online[$i] -ne $expected){throw 'Wrong predecessor position.'}
      }
      $other=(New-Item -ItemType Directory -Path "mismatch-$id").FullName
      $row.adapter='0.0.1'
      $list | ConvertTo-Json | Set-Content ./review-history.json
      Assert-Blocked {Resolve-DexGraftHistory @{} . $other} 'Unexpected .* verifier'
      $row.adapter=$adapter
      $row.verifierSha256='0'*64
      $list | ConvertTo-Json | Set-Content ./review-history.json
      Assert-Blocked {Resolve-DexGraftHistory @{} . $other} 'verifier digest'
    }
    $list=$original | ConvertFrom-Json
    $extra=$list[18].PSObject.Copy()
    $extra.id='online153'
    $extra.parameter='Online153Zip'
    $extra | Add-Member -NotePropertyName onlineOnly -NotePropertyValue $true
    $extra.archiveSha256=(Get-FileHash fixture.zip).Hash.ToLowerInvariant()
    $extra.verifierSha256=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::ASCII.GetBytes('0.20.2'))).ToLowerInvariant()
    ($list+@($extra)) | ConvertTo-Json | Set-Content ./review-history.json
    $plan=Test-Preflight
    if($plan.native.Count -or $plan.online.Count -ne 32 -or $plan.online[-1] -ne (Resolve-Path fixture.zip).Path -or
        $plan.notices[0] -ne '--online153-verifier' -or $plan.present[0] -ne 'online153'){throw 'Online-only history bypassed verification or changed native migration.'}
    $extra.online=$false
    ($list+@($extra)) | ConvertTo-Json | Set-Content ./review-history.json
    Assert-Blocked {Test-Preflight} 'Invalid online-only predecessor'
    $list[0..15] | ConvertTo-Json | Set-Content ./review-history.json
    Assert-Blocked {Test-Preflight} 'Unexpected historical review matrix'
    $list[1..18] | ConvertTo-Json | Set-Content ./review-history.json
    Assert-Blocked {Test-Preflight} 'Unexpected historical review matrix'
    $list[0..30] | ConvertTo-Json | Set-Content ./review-history.json
    Assert-Blocked {Test-Preflight} 'Unexpected historical review matrix'
    $list[0..31] | ConvertTo-Json | Set-Content ./review-history.json
    Assert-Blocked {Test-Preflight} 'Unexpected historical review matrix'
    $list[0..32] | ConvertTo-Json | Set-Content ./review-history.json
    Assert-Blocked {Test-Preflight} 'Unexpected historical review matrix'
    foreach($last in 33..36){
      $list[0..$last] | ConvertTo-Json | Set-Content ./review-history.json
      Assert-Blocked {Test-Preflight} 'Unexpected historical review matrix'
    }
    foreach($index in 7..37){
      $list[$index].online=$false
      $list | ConvertTo-Json | Set-Content ./review-history.json
      Assert-Blocked {Test-Preflight} 'Unexpected historical review matrix'
      $list[$index].online=$true
    }
    'HISTORY_OK'
  `],{cwd:root,windowsHide:true,timeout:30000,encoding:'utf8'});
  assert.match(result,/HISTORY_OK/);
});
