import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {readAssets} from '../src/bridge.mjs';

const source=new URL('../src/',import.meta.url);
const read=name=>readFile(new URL(name,source),'utf8');
const definitions=['locale-core.js','locale-details.js','locale-details-stats.js','locale.js'];
const files=await Promise.all(definitions.map(read));
const scope=runInNewContext(files.join('\n')+
  '\n;({translator,compactEnglish,groups:[coreMessages(),detailMessages(),detailMessages2()]})',
  {fmt:n=>String(n)},{timeout:1000});
const catalog=Object.assign(Object.create(null),...scope.groups);
const slot=/\{\d+\}/g;
test('catalogues are unambiguous, complete for static labels and preserve ordered argument identities',async()=>{
  const names=scope.groups.flatMap(obj=>Object.keys(obj));
  assert.equal(new Set(names).size,names.length);
  assert.equal(names.length,files.join('\n').match(/^\s*"[^"\n]+":\s*"/gm).length,'duplicate source key');
  for(const [key,value] of Object.entries(catalog)){
    assert(value.trim(),key);
    assert.deepEqual((key.match(slot)||[]).sort(),(value.match(slot)||[]).sort(),key);
    assert.equal(scope.translator('zh-CN')(key),key);
  }
  for(const file of (await readdir(source)).filter(n=>n.endsWith('.js'))){
    const text=await read(file);
    for(const [,label] of text.matchAll(/\btr\('([^'\n]+)'\)/g))
      assert(Object.hasOwn(catalog,label),file+' · '+label);
    for(const [,parts] of text.matchAll(/\btr`([^`]+)`/g)){
      let i=0;
      const key=parts.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g,()=>'{'+i+++'}');
      assert(Object.hasOwn(catalog,key),file+' · '+key);
    }
  }
});
test('unsupported language and missing entries fall back to the authored source, data remains literal',()=>{
  const en=scope.translator('en'),zh=scope.translator('zh-CN');
  assert.equal(en('账号额度'),'Account quota');
  assert.equal(scope.translator('fr')('账号额度'),'账号额度');
  assert.equal(en('toString'),'toString');
  assert.equal(en('未收录'),'未收录');
  const value='$& {0} 账号额度';
  assert.equal(en`子智能体 · ${value} 个`,'Subagents · '+value);
  assert.equal(zh`子智能体 · ${value} 个`,'子智能体 · '+value+' 个');
  assert.equal(en`未收录 ${value}`,'未收录 '+value);
  assert.deepEqual([null,0,100,12300,1230000,1230000000].map(scope.compactEnglish),
    ['—','0','100','12.3K','1.23M','1.23B']);
});
test('assembled renderer includes each locale once and respects the legacy CRLF budgets',async()=>{
  const {file}=await readAssets();
  for(const code of files){
    assert.equal(file.split(code).length,2);
    assert(code.replace(/\r?\n/g,'\r\n').length<=32000);
  }
  for(const [name,budget] of Object.entries({'widget.js':64000,'panel-ui.js':24000,'center.js':32000,
    'insights-ui.js':24000,'privacy-ui.js':17000,'agent-overview.js':8000,'release-ui.js':16500,
    'context-ui.js':18000,'model-cache-ui.js':28000,'stats-ui.js':28000,'compaction-ui.js':24000,
    'quota-ui.js':24576,'quota-chart.js':24576,'export-ui.js':10000,'rail-entry.js':8000})){
    assert((await read(name)).replace(/\r?\n/g,'\r\n').length<=budget,name);
  }
});
