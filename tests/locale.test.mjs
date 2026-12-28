import test from 'node:test';
import assert from 'node:assert/strict';
import {appendFile,copyFile,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';
import {readAssets} from '../src/bridge.mjs';
import {renderLimits} from '../src/render-assets.mjs';
import {validThinkingCustom} from '../src/settings.mjs';

const source=new URL('../src/',import.meta.url);
const read=name=>readFile(new URL(name,source),'utf8');
const definitions=['locale-core.js','locale-details.js','locale-details-stats.js','locale.js','thinking-words.js'];
const migrationStubs=['sessions-ui.js','tasks-ui.js'];
const files=await Promise.all(definitions.map(read));
const scope=runInNewContext(files.join('\n')+
  '\n;({translator,compactEnglish,messageTable,groups:[coreMessages(),detailMessages(),detailMessages2()]})',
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
test('static tables keep significant spaces and reject duplicate or malformed rows',()=>{
  const table=scope.messageTable('// Section\n 次 | times \n__proto__|literal');
  assert.equal(Object.getPrototypeOf(table),null);
  assert.equal(table.__proto__,'literal');
  assert.equal(table[' 次 '],' times ');
  for(const text of ['a|b\na|c','a|','|a','a|b|c','a'])
    assert.throws(()=>scope.messageTable(text),/WIDGET_MESSAGES/);
});
test('catalogues are unambiguous, complete for static labels and preserve ordered argument identities',async()=>{
  const names=scope.groups.flatMap(obj=>Object.keys(obj));
  assert.equal(new Set(names).size,names.length);
  const tables=files.slice(0,3).map(file=>file.split('return messageTable(`')[1].split('`);')[0]);
  for(const text of tables)assert.doesNotMatch(text,/\$\{|\\(?!x20$)/m);
  assert.equal(names.length,tables.join('\n').match(/^[^|\r\n]+\|[^|\r\n]+$/gm).length,'duplicate source key');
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
test('rollback advice targets Personalization and preserves supported Keke preferences',()=>{
  const prefs={playfulThinking:false,keke:false,kekeReduced:true,kekeSize:'large'};
  for(const [lang,page,reset,motion] of [['en','Personalization','Reset matches','Reduce Keke motion'],
      ['zh-CN','个性化','恢复匹配','可可减少动画']]){
    const warning=runInNewContext(files.join('\n')+'\nrollbackWarning',{prefs,options:{defaults:{playfulThinking:true}},
      amountUnits:{},thinkingFields:['playfulThinking'],tr:scope.translator(lang)},{timeout:1000});
    assert(warning('1.0.0').includes(reset));
    assert(warning('1.6.2').includes(page)&&warning('1.6.2').includes(motion));
    assert(warning('1.7.0').includes(page)&&!warning('1.7.0').includes(motion));
    assert(!warning('1.7.1').includes(page)&&!warning('1.8.1').includes(page));
  }
});
test('the privacy language preview always has a complete bilingual pair',()=>{
  const entries=runInNewContext(files.join('\n')+'\nprivacyMessages()');
  assert(Object.keys(entries).length>20);
  for(const [k,pair] of Object.entries(entries)){
    assert.equal(pair.length,2,k);
    assert(pair.every(s=>typeof s==='string' && s.trim()),k);
    assert.doesNotMatch(pair[1],/[\u3400-\u9fff]/,k);
  }
});
test('unsupported language and missing entries fall back to the authored source, data remains literal',()=>{
  const en=scope.translator('en'),zh=scope.translator('zh-CN');
  assert.equal(en('账号额度'),'Account quota');
  assert.equal(en`${'1'} 次响应`,'1 response');
  assert.equal(en`${1} 轮`,'1 turn');
  assert.equal(en`${1} 个样本`,'1 sample');
  assert.equal(en`${0} 次响应`,'0 responses');
  assert.equal(en`${12} 个样本`,'12 samples');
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
async function crlfAssets(t) {
  const dir=await mkdtemp(join(tmpdir(),'pt-assets-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  for(const name of ['bridge.mjs','render-assets.mjs','speed-labels.mjs','composition.mjs','privacy.mjs','settings.mjs'])
    await copyFile(new URL(name,source),join(dir,name));
  const lengths=new Map();
  for(const name of await readdir(source)){
    if(!/\.(?:js|css)$/.test(name) || migrationStubs.includes(name))continue;
    const text=(await read(name)).replace(/\r?\n/g,'\r\n');
    await writeFile(join(dir,name),text);
    lengths.set(name,text.length);
  }
  const local=await import(pathToFileURL(join(dir,'bridge.mjs')).href);
  const {inventory}=await local.readAssets();
  const totals={};
  assert.equal(inventory.length,lengths.size);
  for (const {file,owner,crlf} of inventory) {
    assert.equal(crlf,lengths.get(file));
    totals[owner]=(totals[owner]??0)+crlf;
  }
  return {dir,local,totals};
}
test('each missing or duplicated archival slot is rejected before assembly',async t=>{
  const {dir,local}=await crlfAssets(t);
  const target=join(dir,'widget.js'), raw=await readFile(target,'utf8');
  for(const name of ['TASKS','INSIGHTS','COMPACTION','MODEL_CACHE']) {
    const marker='/* '+name+'_UI */';
    for(const n of [0,2]) {
      await writeFile(target,raw.replace(marker,marker.repeat(n)));
      await assert.rejects(local.readAssets(),{message:'WIDGET_ASSETS'},name+' x '+n);
    }
  }
  await writeFile(target,raw);
  await local.readAssets();
});
test('CRLF scripts, translations and CSS share the core, each feature has its own exact boundary',async t=>{
  const {dir,local,totals}=await crlfAssets(t);
  for(const [owner,large,other] of [
    ['core','widget.js','center.js'],['core','locale-core.js','locale.js'],['core','panel.css','widget.css'],
    ['quota-chart','quota-chart.js','quota-chart.css'],['request-history','request-history.css','request-history.js'],
    ['quota-review','quota-review.js','quota-review.css']
  ]){
    const cap=owner==='core'?renderLimits.core:renderLimits.feature;
    const room=cap-totals[owner],target=join(dir,other),first=join(dir,large);
    assert(room>=0,owner);
    const before=await readFile(first),original=await readFile(target);
    await appendFile(first,' '.repeat(room));
    await local.readAssets();
    await appendFile(target,' ');
    await assert.rejects(local.readAssets(),{message:'WIDGET_SIZE'});
    for (const empty of ['',' \r\n']) {
      await writeFile(target,empty);
      await assert.rejects(local.readAssets(),{message:'WIDGET_ASSETS'});
    }
    await writeFile(target,original);
    await writeFile(first,before);
  }
});
test('preflight rejects unknown files, truncated UTF-8, oversized reads and malformed optional factories',async t=>{
  const {dir,local}=await crlfAssets(t);
  const target=join(dir,'quota-chart.js');
  for (const value of [Buffer.from([0xc3]),'x\0','(function invalid(', '42']) {
    await writeFile(target,value);
    await assert.rejects(local.readAssets());
  }
  await writeFile(target,Buffer.alloc(renderLimits.feature*3+1));
  await assert.rejects(local.readAssets(),/WIDGET_SIZE/);
  await writeFile(target,await read('quota-chart.js'));
  await writeFile(join(dir,'orphan.js'),'true');
  await assert.rejects(local.readAssets(),/WIDGET_ASSETS/);
});

// Distribution exports carry the guides but deliberately exclude gallery binaries.
// Keep both guides usable from the same checkout and the theme variants aligned.
test('gallery pairs the same localized views and documents the optional data boundaries',async()=>{
  const doc=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
  const galleries=[];
  for(const [language,tag,readme] of [['zh-CN','zh-CN','README.md'],['en','en-US','README.en.md']]){
    const gallery=await doc('docs/showcase.'+language+'.md');
    const views=[];
    for(const [picture] of gallery.matchAll(/<picture>[\s\S]*?<\/picture>/g)){
      const paths=[...picture.matchAll(/(?:srcset|src)="([^"]+)"/g)].map(m=>m[1]);
      assert.equal(paths.length,2);
      const file=paths[0].split('/').at(-1);
      assert.match(file,/^[a-z-]+\.(?:png|gif|webp)$/);
      assert.deepEqual(paths,['light','dark'].map(theme=>'showcase/preview/'+tag+'/'+theme+'/'+file));
      assert.match(picture,/alt="[^"]+"/);
      views.push(file);
    }
    assert.equal(views.length,new Set(views).size);
    for(const file of ['hero.png','tour.gif','chats.png','menu.png','projects.png','maintenance.png'])
      assert(views.includes(file),file);
    galleries.push(views);
    const home=await doc(readme);
    for(const theme of ['light','dark'])assert(home.includes('docs/showcase/preview/'+tag+'/'+theme+'/hero.png'));
  }
  assert.deepEqual(galleries[0],galleries[1]);
  const notices=(await doc('PRIVACY.md')).split('\n## Privacy and local data\n');
  assert.equal(notices.length,2);
  for(const notice of notices)for(const term of ['ux-options.json','overview-cache.json','SHA-256','model_auto_compact_token_limit','Web Audio','Markdown'])
    assert(notice.includes(term),term);
});
