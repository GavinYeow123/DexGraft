import test from 'node:test';
import assert from 'node:assert/strict';
import {requireReview} from '../scripts/review-run.mjs';
import {validateRemote} from '../scripts/audit-release.mjs';
import {PRODUCT_VERSION,VERSION} from '../src/settings.mjs';
import {bundleName} from '../src/adapter-bundles.mjs';
import {readFileSync} from 'node:fs';

test('native partitions must include both boundary switches and every original family',()=>{
 const history=JSON.parse(readFileSync(new URL('../scripts/review-history.json',import.meta.url)));
 const ids=history.filter(h=>!h.onlineOnly).map(h=>h.id);
 const steps='preflight full first second delivery online language process worker notices source-zip rebuild rebuild-delivery'
   .split(' ').map(name=>({name,passed:true,durationMs:1,exitCode:0}));
 const lanes=[ids.slice(0,15),[ids[4],...ids.slice(15,27)],ids.slice(26)];
 lanes.forEach((nativeIds,i)=>steps.push({name:i?'native-lab-'+i:'native-lab',nativeIds,passed:true,durationMs:1,exitCode:0}));
 const report={steps,serial:false,passed:true,sourceSha256:'x',history:{missing:[],present:history.map(h=>h.id)}};
 requireReview(report,'x',history);
 for(const edit of [s=>s.pop(),s=>s.at(-1).nativeIds.shift(),s=>s.at(-2).nativeIds.shift(),
   s=>s.at(-3).nativeIds.pop(),s=>s.at(-2).exitCode=1,s=>s.at(-1).nativeIds.push('extra')]){
   const copy=structuredClone(report);
   edit(copy.steps);
   assert.throws(()=>requireReview(copy,'x',history));
 }
});

test('local release evidence rejects a missing step, missing history, drift and failures',()=>{
 const names='preflight full first second delivery online language process worker native-lab notices source-zip rebuild rebuild-delivery'.split(' ');
 const report={passed:true,sourceSha256:'abc',history:{missing:[],present:['a']},
   steps:names.map(name=>({name,passed:true,durationMs:1,exitCode:0}))};
 const check=doc=>requireReview(doc,'abc',[{id:'a'}]);
 check(report);
 for(const edit of [r=>r.passed=false,r=>r.steps.pop(),r=>r.steps[0].passed=false,
   r=>r.steps[1].exitCode=1,r=>r.history.missing.push('b'),r=>r.history.present.pop(),r=>r.sourceSha256='def']){
   const doc=structuredClone(report);
   edit(doc);
   assert.throws(()=>check(doc));
 }
});
for(const components of [false,true])test('public readback enforces signed pack inventory, URLs and digests, components='+components,()=>{
 const prefix='DexGraft-'+PRODUCT_VERSION,tag='v'+PRODUCT_VERSION;
 const names=[...(components?[prefix+'-Native.bin',prefix+'-Runtime.bin']:[]),
   prefix+'-Setup-x64.exe',prefix+'-Portable-x64.zip',prefix+'-Source.zip',
   'dexgraft-release.json','dexgraft-release.sig','powertools-'+VERSION+'-win-x64.ptgz',
   'powertools-manifest.json','powertools-manifest.sig','DexGraft-'+VERSION+'-Notices.txt','SHA256SUMS.txt',
   ...Array.from({length:10},(_,i)=>bundleName(PRODUCT_VERSION,i))];
 const limits=new Map(names.map(name=>[name,100]));
 const metadata={tag_name:tag,prerelease:tag.includes('-'),draft:false,body:'test',assets:names.map(name=>({
   name,state:'uploaded',browser_download_url:'https://github.com/GavinYeow123/DexGraft/releases/download/'+tag+'/'+name,
   size:1,digest:'sha256:'+'e'.repeat(64)}))};
 validateRemote(metadata,'test',limits);
 for(let i=0;i<names.length;i++){
   const missing=structuredClone(metadata);
   missing.assets.splice(i,1);
   assert.throws(()=>validateRemote(missing,'test',limits));
 }
 for(const edit of [m=>m.draft=true,m=>m.body='different',m=>m.assets.push(m.assets[0]),
   m=>m.assets.at(-1).size=101,m=>m.assets[0]=m.assets[1],
   m=>m.assets.push({...m.assets[0],name:'other.bin',browser_download_url:m.assets[0].browser_download_url.replace(names[0],'other.bin')}),
   m=>m.assets[0].browser_download_url+='?x',
   m=>m.assets[0].size=0,m=>m.assets[0].digest='',m=>m.assets[2].state='started']){
   const candidate=structuredClone(metadata);
   edit(candidate);
   assert.throws(()=>validateRemote(candidate,'test',limits));
 }
});
