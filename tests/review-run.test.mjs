import test from 'node:test';
import assert from 'node:assert/strict';
import {requireReview} from '../scripts/review-run.mjs';
import {validateRemote} from '../scripts/audit-release.mjs';
import {PRODUCT_VERSION,VERSION} from '../src/settings.mjs';
import {bundleName} from '../src/adapter-bundles.mjs';
import {readFileSync} from 'node:fs';
import {historyPlan,priorityTags} from '../scripts/review-policy.mjs';
const history=JSON.parse(readFileSync(new URL('../scripts/review-history.json',import.meta.url)));
test('public release priority rejects missing stable entries and ignores drafts, duplicates and betas',()=>{
 const rows=['v1.10.0','v1.8.0','v1.9.0','v1.10.0','v1.11.0-beta.1','v1.7.0'].map(tag_name=>({tag_name}));
 rows.push({tag_name:'v1.11.0',draft:true},{tag_name:'v1.12.0',prerelease:true});
 assert.deepEqual(priorityTags(rows,'v1.10.0'),['v1.10.0','v1.9.0','v1.8.0']);
 assert.throws(()=>priorityTags(rows.slice(0,2),'v1.10.0'));
 assert.throws(()=>priorityTags(rows,'v1.9.0'));
});
test('focused migration covers three stable predecessors, each native generation and protected boundaries',()=>{
 const plan=historyPlan(history,false),all=historyPlan(history,true);
 const rows=history.filter(row=>/^v\d+\.\d+\.\d+$/.test(row.version));
 const latest=rows.slice(-3).reverse();
 assert.deepEqual(plan.recent,latest.map(row=>row.id));
 const generations=new Map(rows.map(row=>[row.native,row.id]));
 assert.deepEqual(new Set(plan.representatives),new Set(generations.values()));
 assert.equal(plan.representatives.length,generations.size);
 for(const id of [...plan.recent,...plan.representatives]){
   assert(plan.required.includes(id));
   assert(plan.online.includes(id));
 }
 for(const id of ['r1','preview','preview4','preview5','beta','beta1','beta2','beta3','beta5',
   'stable100','stable110','stable141','stable162','stable170','stable180','stable181','stable1100','stable1121'])
   assert(plan.native.includes(id),id);
 for(const id of ['stable1100','stable1121','online1130'])assert(plan.online.includes(id));
 for(const id of ['beta3','stable100','stable140','stable141',...plan.recent])assert(plan.synthetic.includes(id));
 assert(plan.synthetic.length<plan.online.length);
 assert.deepEqual(all.required,history.map(h=>h.id));
 assert.deepEqual(all.native,history.filter(h=>!h.onlineOnly).map(h=>h.id));
 assert.deepEqual(all.synthetic,all.online);
 assert.deepEqual(all.online,history.filter(h=>h.online).map(h=>h.id));
 assert.deepEqual(new Set(plan.lanes.flat()),new Set(plan.native));
 assert(plan.lanes.some(l=>l.includes('stable1100')&&l.includes('stable1121')));
 for(const row of history)assert(history.some(h=>plan.required.includes(h.id)&&h.native===row.native&&
   h.verifierSha256===row.verifierSha256),'uncovered verifier '+row.id);
 const changed=structuredClone(history);
 const retired=changed.find(h=>!plan.required.includes(h.id));
 retired.verifierSha256='f'.repeat(64);
 assert(historyPlan(changed,false).required.includes(retired.id));
 assert.throws(()=>historyPlan(history.filter(h=>h.id!=='stable1100'),false),/boundary/);
 assert.throws(()=>historyPlan([...history,history.at(-1)],false),/Duplicate/);
});

test('same-generation updates roll forward by semver, without promoting a beta or growing the installer lab',()=>{
 const previous=historyPlan(history,false);
 const extra=['1.99.0','1.100.0','1.98.1','1.98.2','1.101.0-beta.1'].map((v,i)=>({
   ...history.at(-1),id:'fixture'+i,version:'v'+v,onlineOnly:true}));
 const plan=historyPlan([...history,...extra],false);
 assert.deepEqual(plan.recent,['fixture1','fixture0','fixture3']);
 assert.deepEqual(plan.native,previous.native);
 assert.equal(plan.representatives.length,previous.representatives.length);
 assert(plan.representatives.includes('fixture1'));
 assert(!plan.required.includes('fixture2'));
 assert(plan.online.includes('fixture4')&&!plan.recent.includes('fixture4'));
});
function recordCoverage(steps,plan){
 steps.find(s=>s.name==='online').onlineIds=plan.online.slice();
 steps.find(s=>s.name==='notices').verifiers=history.map(r=>r.id);
}

test('four lanes keep every three-lane transition and verifier, including the R1 tail and mixed donors',()=>{
 const standard=historyPlan(history,false),plan=historyPlan(history,false,4);
 assert.deepEqual({...plan,lanes:standard.lanes},standard);
 assert.equal(plan.lanes.length,4);
 assert.deepEqual(historyPlan(history,true,4),historyPlan(history,true));
 const early=/^(?:beta|stable1(?:00|10|20|30|31|40)$)/;
 const order=[...plan.native.filter(id=>id.startsWith('stable')&&!early.test(id)).reverse(),
   ...plan.native.filter(id=>early.test(id)),'r1','preview','preview4','preview5'];
 assert.deepEqual(new Set(order),new Set(plan.native));
 for(const [i,id] of order.entries())if(i)
   assert(plan.lanes.some(lane=>lane.includes(order[i-1])&&lane.includes(id)),id);
 assert(plan.lanes.some(lane=>['stable1100','stable1121'].every(id=>lane.includes(id))));
 assert.equal(plan.lanes.flat().length,plan.native.length+3);
 const steps='preflight full first second delivery online language process worker notices source-zip rebuild rebuild-delivery'
   .split(' ').map(name=>({name,passed:true,durationMs:1,exitCode:0}));
 plan.lanes.forEach((part,i)=>steps.push({name:i?'native-lab-'+i:'native-lab',nativeIds:part.slice(),passed:true,durationMs:1,exitCode:0}));
 recordCoverage(steps,plan);
 const report={steps,serial:false,passed:true,sourceSha256:'x',history:{plan,missing:[],present:plan.required.slice()}};
 requireReview(report,'x',history);
 for(let i=1;i<=4;i++)for(const change of [r=>r.steps.at(-i).nativeIds.shift(),r=>r.steps.splice(-i,1),
   r=>r.steps.at(-i).exitCode=2,r=>r.history.plan.lanes.at(-i).reverse()]){
   const copy=structuredClone(report);
   change(copy);assert.throws(()=>requireReview(copy,'x',history));
 }
});

test('native partitions must include both boundary switches and every original family',()=>{
 const plan=historyPlan(history,true);
 const ids=history.filter(h=>!h.onlineOnly).map(h=>h.id);
 const steps='preflight full first second delivery online language process worker notices source-zip rebuild rebuild-delivery'
   .split(' ').map(name=>({name,passed:true,durationMs:1,exitCode:0}));
 const lanes=[ids.slice(0,15),[ids[4],...ids.slice(15,27)],ids.slice(26)];
 lanes.forEach((nativeIds,i)=>steps.push({name:i?'native-lab-'+i:'native-lab',nativeIds,passed:true,durationMs:1,exitCode:0}));
 recordCoverage(steps,plan);
 const report={steps,serial:false,passed:true,sourceSha256:'x',history:{plan,missing:[],present:history.map(h=>h.id)}};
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
 const plan=historyPlan(history,false);
 const report={passed:true,sourceSha256:'abc',history:{plan,missing:[],present:plan.required.slice()},
   steps:names.map(name=>({name,passed:true,durationMs:1,exitCode:0}))};
 recordCoverage(report.steps,plan);
 report.steps.find(s=>s.name==='native-lab').nativeIds=plan.native.slice();
 const check=doc=>requireReview(doc,'abc',history);
 check(report);
 for(const edit of [r=>r.passed=false,r=>r.steps.pop(),r=>r.steps[0].passed=false,
   r=>r.steps[1].exitCode=1,r=>r.history.missing.push('b'),r=>r.history.present.pop(),r=>r.sourceSha256='def',
   r=>r.history.plan.recent.pop(),r=>r.history.plan.mode='all',r=>r.history.plan.lanes.pop(),
   r=>r.steps.find(s=>s.name==='native-lab').nativeIds.pop(),r=>r.steps.find(s=>s.name==='notices').verifiers.pop(),
   r=>r.steps.find(s=>s.name==='online').onlineIds.pop()]){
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
