import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
import {Script} from 'node:vm';
import {checkBudget,features,rendererInventory,renderLimits} from '../src/render-assets.mjs';
import {IsolatedWidget,readAssets,encodeCommand} from '../src/bridge.mjs';
import {rendererCapacity} from '../scripts/render-capacity.mjs';
import {defaults} from '../src/settings.mjs';
import {optedIn} from './privacy-fixture.mjs';

const dir=new URL('../src/',import.meta.url);
const entries=await readdir(dir);
const assets=await readAssets();

test('manifest covers every source once, including files only used on demand',async()=>{
  const inventory=rendererInventory(entries);
  const omit=file=>entries.filter(name=>name!==file);
  for (const file of inventory.keys()) assert.throws(()=>rendererInventory(omit(file)),/WIDGET_ASSETS/);
  const one=features[0];
  for (const spec of [one,{...one,name:'other'}])
    assert.throws(()=>rendererInventory(entries,[...features,spec]),/WIDGET_ASSETS/);
  for (const change of [{script:'panel-ui.js'},{style:'widget.css'},{requires:[]},
    {requires:['toString']},{name:'../bad'},{name:features[1].name}]) {
    assert.throws(()=>rendererInventory(entries,[{...one,...change},...features.slice(1)]),/WIDGET_ASSETS/);
  }
  for (const file of ['../evil.js','C:/x.js','https://example.org/s.js','con.js','u.cmd','a.js?x','a%2Fb.js','Aux.js']) {
    assert.throws(()=>rendererInventory([...omit(one.script),file],[{...one,script:file},...features.slice(1)]));
  }
  for (const row of assets.inventory) {
    const bytes=await readFile(new URL(row.file,dir)), text=bytes.toString();
    assert.equal(inventory.get(row.file),row.owner);
    assert.equal(row.raw,text.length);
    assert.equal(row.crlf,text.replace(/\r?\n/g,'\r\n').length);
    assert.equal(row.bytes,bytes.length);
    const {file,css,panelCss,centerCss}=assets;
    const core=[file,css,panelCss,centerCss].join('\n');
    if (row.file==='widget.js') {
      for (const part of text.split(/\/\* [A-Z_]+_UI \*\//)) if (part.trim()) assert(file.includes(part));
    } else assert.equal(core.split(text).length,row.owner==='core'?2:1,row.file);
    if (row.owner!=='core') {
      const module=assets.modules.get(row.owner);
      assert.equal(row.kind==='css'?module.css:module.factory,text);
      assert.doesNotMatch(text,/innerHTML|electronBridge|localStorage|sessionStorage|\.cookie|XMLHttpRequest|WebSocket|fetch\s*\(|\.pushState\s*=|\.replaceState\s*=|\beval\s*\(|\bnew Function\b|import\s*\(|@import|url\((?!#)/i);
      if (row.kind==='js') for (const end of ['\n','\r\n']) new Script(text.replace(/\r?\n/g,end));
    }
  }
});

test('whole-renderer budget rejects exactly one extra unit independently of core and feature caps',()=>{
  const {core,feature,total}=renderLimits;
  const rows=[{owner:'core',size:core}];
  for (let remaining=total-core;remaining>0;remaining-=feature)
    rows.push({owner:'feature-'+rows.length,size:Math.min(remaining,feature)});
  checkBudget(rows);
  assert.throws(()=>checkBudget([...rows,{owner:'another',size:1}]),/WIDGET_SIZE/);
});

test('outgoing command budget counts UTF-8, escaping, guard and request metadata, independent of receive size',()=>{
  for (const limit of [renderLimits.mountBytes,renderLimits.featureBytes]) {
    const encode=expression=>encodeCommand(105,'Runtime.evaluate',{expression,contextId:37},limit);
    const sample='模板\n\\😀"';
    const exact=sample+'a'.repeat(limit-Buffer.byteLength(encode(sample)));
    assert.equal(Buffer.byteLength(encode(exact)),limit);
    assert.throws(()=>encode(exact+'a'),/WIDGET_TRANSFER/);
  }
});

test('production envelopes and all measured owners fit their separate budgets',async()=>{
  const report=await rendererCapacity(assets);
  assert.deepEqual(Object.keys(report.groups),['core',...assets.modules.keys()]);
  assert.equal(report.total.crlf,assets.inventory.reduce((sum,row)=>sum+row.crlf,0));
  for (const [name,group] of Object.entries(report.groups)) {
    assert.equal(group.crlf+group.remaining,group.limit);
    assert.equal(group.transfer.jsonBytes+group.transfer.remaining,
      name==='core'?renderLimits.mountBytes:renderLimits.featureBytes);
    console.log(name,'CRLF',group.crlf,'remaining',group.remaining,'CDP UTF-8 (fixed IDs)',group.transfer.jsonBytes);
  }
  console.log('All renderer sources',report.total);
  for (const warning of report.warnings) console.warn('Renderer capacity warning:',warning);
  const repeated=await rendererCapacity(assets,report);
  for (const row of Object.values(repeated.delta)) assert.deepEqual(row,{crlf:0,bytes:0,jsonBytes:0});
});

test('a hot handoff on a two-argument legacy socket still enforces wire and document boundaries',async()=>{
  const outgoing=[];
  const widget=new IsolatedWidget({async send(method,params){
    outgoing.push(params.expression);
    return {result:{value:true}};
  }},{settings:defaults,privacy:optedIn});
  widget.context=17;
  widget.guard='self===top';
  const frame={id:'top',loader:'first'};
  widget.document=frame;
  widget.mainDocument=async()=>frame;
  assert(await widget.mount(assets));
  const p={generation:1,epoch:2,mounted:true,panelOpen:true,settings:defaults,feature:{name:'quota-chart',ticket:1}};
  await assert.rejects(widget.mount({...assets,css:'界'.repeat(500000)}),/WIDGET_TRANSFER/);
  assert.equal(widget.generation,1);
  for (const invalid of [{action:'reload'},{mounted:false},{privacy:{}},{panelOpen:false},{overviewHidden:true},
    {generation:0},{epoch:0},{feature:{name:'constructor',ticket:3}},{feature:{...p.feature,ticket:'1'}}])
    assert(!await widget.deliverFeature({...p,...invalid}));
  widget.mainDocument=async()=>({...frame,loader:'other'});
  assert(!await widget.deliverFeature(p));
  widget.mainDocument=async()=>{widget.context++;return frame;};
  assert(!await widget.deliverFeature(p));
  assert.equal(outgoing.length,1);
  widget.context=17;
  widget.mainDocument=async()=>frame;
  assert(await widget.deliverFeature({...p,feature:{...p.feature,source:'PRIVATE',path:'../PRIVATE'}}));
  assert(!outgoing[1].includes('PRIVATE'));
  const modules=new Map(assets.modules);
  modules.set(p.feature.name,{...modules.get(p.feature.name),css:'界'.repeat(200000)});
  assert(await widget.mount({...assets,modules}));
  assert(!await widget.deliverFeature({...p,generation:2}));
  assert.equal(outgoing.length,4,'no oversized payload crosses the old socket');
  assert.match(outgoing.at(-1),/rejectFeature/);
});
