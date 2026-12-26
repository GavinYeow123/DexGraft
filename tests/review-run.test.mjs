import test from 'node:test';
import assert from 'node:assert/strict';
import {requireReview} from '../scripts/review-run.mjs';
import {validateRemote} from '../scripts/audit-release.mjs';
import {PRODUCT_VERSION,VERSION} from '../src/settings.mjs';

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
test('public readback requires exact URLs, metadata, digest format, all legacy and split assets',()=>{
 const prefix='DexGraft-'+PRODUCT_VERSION,tag='v'+PRODUCT_VERSION;
 const names=[prefix+'-Native.bin',prefix+'-Runtime.bin',prefix+'-Setup-x64.exe',prefix+'-Portable-x64.zip',prefix+'-Source.zip',
   'dexgraft-release.json','dexgraft-release.sig','powertools-'+VERSION+'-win-x64.ptgz',
   'powertools-manifest.json','powertools-manifest.sig','DexGraft-'+VERSION+'-Notices.txt','SHA256SUMS.txt',
   prefix+'-Code.ptgz',...['success','failure','ext','extra-read','extra-notes','extra-sip','extra-list',
     'extra-yawn','extra-sleep','extra-peek'].map(id=>prefix+'-Keke-'+id+'.webp')];
 const metadata={tag_name:tag,prerelease:tag.includes('-'),draft:false,body:'test',assets:names.map(name=>({
   name,state:'uploaded',browser_download_url:'https://github.com/GavinYeow123/DexGraft/releases/download/'+tag+'/'+name,
   size:1,digest:'sha256:'+'e'.repeat(64)}))};
 validateRemote(metadata,'test');
 for(const edit of [m=>m.draft=true,m=>m.body='different',m=>m.assets.pop(),m=>m.assets.splice(15,1),m=>m.assets.splice(19,1),
   m=>m.assets[0].browser_download_url+='?x',
   m=>m.assets[0].size=0,m=>m.assets[0].digest='',m=>m.assets[2].state='started']){
   const candidate=structuredClone(metadata);
   edit(candidate);
   assert.throws(()=>validateRemote(candidate,'test'));
 }
});
