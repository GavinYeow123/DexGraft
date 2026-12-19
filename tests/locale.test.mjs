import test from 'node:test';
import assert from 'node:assert/strict';
import {appendFile,copyFile,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';
import {readAssets} from '../src/bridge.mjs';
import {validThinkingCustom} from '../src/settings.mjs';

const source=new URL('../src/',import.meta.url);
const read=name=>readFile(new URL(name,source),'utf8');
const definitions=['locale-core.js','locale-details.js','locale-details-stats.js','locale.js'];
const migrationStubs=['sessions-ui.js','tasks-ui.js'];
const files=await Promise.all(definitions.map(read));
const scope=runInNewContext(files.join('\n')+
  '\n;({translator,compactEnglish,groups:[coreMessages(),detailMessages(),detailMessages2()]})',
  {fmt:n=>String(n)},{timeout:1000});
const catalog=Object.assign(Object.create(null),...scope.groups);
const slot=/\{\d+\}/g;
test('playful thinking has two original 64-phrase decks with no repeats in a cycle or across recent draws',async()=>{
  const {thinkingPool,thinkingDeck}=runInNewContext([await read('thinking-words.js'),await read('thinking.js'),
    '({thinkingPool,thinkingDeck})'].join('\n'),{},{timeout:1000});
  for(const lang of ['zh','en']){
    const pool=thinkingPool({thinkingMode:'replace',thinkingCustom:''},lang);
    assert.equal(pool.length,64);
    assert(pool.every(word=>lang==='zh'?/^正在.{2,10}$/u.test(word):/^[A-Z][a-z]+ing .+/.test(word)));
    const next=thinkingDeck(pool), recent=[];
    for(let n=0;n<5;n++) {
      const cycle=new Set();
      for (let i=0;i<64;i++) {
        const value=next();
        assert(!recent.includes(value));
        recent.push(value);
        if(recent.length>12)recent.shift();
        cycle.add(value);
      }
      assert.equal(cycle.size,64);
    }
    const custom={thinkingCustom:'One\nTwo\nOne',thinkingMode:'replace'};
    assert.deepEqual([...thinkingPool(custom,lang)],['One','Two']);
    assert.equal(thinkingPool({...custom,thinkingMode:'append'},lang).length,66);
  }
});
test('phrase feedback matches the shared validator at the line, character and control limits',async()=>{
  const source=await read('thinking.js');
  for(const [lang,messages] of [
    ['en',['More than 32 lines','More than 600 characters','Line 2 exceeds 48 characters',
      'Line 3 contains a prohibited control character','Line 2 cannot be blank']],
    ['zh-CN',['超过 32 行','超过 600 字符','第 2 行超过 48 字符','第 3 行包含不允许的控制字符','第 2 行不能为空']]
  ]) {
    const inspect=runInNewContext(source+'\nthinkingFeedback',{tr:scope.translator(lang),validThinkingCustom},{timeout:1000});
    const full=('a'.repeat(48)+'\n').repeat(12)+'b'.repeat(12);
    assert.equal(inspect(full).error,'');
    assert.match(inspect(full).summary,/13 \/ 32 .*600 \/ 600/);
    assert.match(inspect('a\n'.repeat(32)).summary,/32 \/ 32/);
    assert.match(inspect('').summary,/0 \/ 32/);
    const bad=['a\n'.repeat(33),full+'b','ok\n'+'a'.repeat(49),'ok\nok\n\u202e','ok\n\nok'];
    assert.deepEqual(bad.map(value=>inspect(value).error),messages);
  }
});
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
test('English usage units, switch direction and heatmap encoding are unambiguous in both themes',()=>{
  const en=scope.translator('en');
  assert.equal(en('关闭后停止读取数据，保留当前设置和侧栏入口。'),
    'When off, pauses data access. Preferences and the sidebar entry are kept.');
  assert.equal(en('Token'),'Tokens');
  assert.match(en`按本地时间分组，每格按${'day'}统计，颜色越鲜明用量越高。`,/^Local time.*day.*intens/i);
});
test('assembled renderer includes each locale once and omits cold-start migration stubs',async()=>{
  const {file}=await readAssets();
  for(const code of files) assert.equal(file.split(code).length,2);
  for(const name of migrationStubs){
    const stub=await read(name);
    assert.match(stub,/^\/\/[^\r\n]+\s*$/);
    assert(!file.includes(stub.trim()));
  }
});
test('CRLF assets can share JS, locale and CSS budgets, but exceeding any by one unit fails',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'pt-assets-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  for(const name of ['bridge.mjs','speed-labels.mjs','composition.mjs','privacy.mjs','settings.mjs'])
    await copyFile(new URL(name,source),join(dir,name));
  const totals={js:0,locale:0,css:0};
  for(const name of await readdir(source)){
    if(!/\.(?:js|css)$/.test(name) || migrationStubs.includes(name))continue;
    const text=(await read(name)).replace(/\r?\n/g,'\r\n');
    await writeFile(join(dir,name),text);
    totals[definitions.includes(name)?'locale':name.split('.').at(-1)]+=text.length;
  }
  const local=await import(pathToFileURL(join(dir,'bridge.mjs')).href);
  await local.readAssets();
  for(const [ext,cap,large,other] of [
    ['js',576*1024,'widget.js','center.js'],['locale',128*1024,'locale-core.js','locale.js'],['css',160*1024,'panel.css','widget.css']
  ]){
    const room=cap-totals[ext],target=join(dir,other);
    assert(room>=0,ext);
    await appendFile(join(dir,large),' '.repeat(room));
    await local.readAssets();
    const original=await readFile(target,'utf8');
    await appendFile(target,' ');
    await assert.rejects(local.readAssets(),{message:'WIDGET_SIZE'});
    await writeFile(target,' \r\n');
    await assert.rejects(local.readAssets(),{message:'WIDGET_ASSETS'});
    await writeFile(target,original);
  }
});
