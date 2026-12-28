import {test} from 'node:test';
import fs from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import assert from 'node:assert/strict';
import {mkdtemp, writeFile, readFile, readdir, unlink, rmdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {readSettings, saveSettings, defaults, choices, checkedSettings, extensionFields, validThinkingCustom, hasUxOptions, uxKeys, VERSION} from '../src/settings.mjs';
import {IsolatedWidget} from '../src/bridge.mjs';
import {ChatLimitSettings} from '../src/quota-reader.mjs';
import {PriceFeed} from '../src/price-feed.mjs';

const previousDefaults={...defaults,quota:false,sidebar:false,
  compactAlert:false,lowAlert:false,resetAlert:false,paceAlert:false};

test('chat limits require a fresh user gesture and stay outside preference and renderer payloads',async()=>{
  const controller=new AbortController(), calls=[], replies=[];
  const w=new IsolatedWidget({open:true});
  let visible=true;
  w.generation=1;
  w.evaluate=async expression=>{
    if (expression.includes('chatLimitsActive')) return visible;
    assert.doesNotMatch(expression,/PRIVATE|version/);
    replies.push(JSON.parse('['+expression.split('chatLimitsReport?.(')[1].slice(0,-1)+']'));
    return true;
  };
  const service=new ChatLimitSettings({signal:controller.signal,permit:async()=>true,run:async({permit,change})=>{
    assert(await permit());
    calls.push(change);
    if(change) throw Error('PRIVATE');
    return {version:'PRIVATE',context:300000,agents:8,path:'PRIVATE'};
  }});
  const pulse={generation:1,mounted:true,panelOpen:true,overviewHidden:false};
  const step=(ticket,fields={},p={})=>service.step(w,{...pulse,...p,limits:{ticket,action:'read',...fields}});
  const edit={action:'save',context:null,agents:2};
  await step(1,edit);
  await step(2,{path:'PRIVATE'});
  await step(3,{}, {overviewHidden:true});
  assert.equal(calls.length,0);
  await step(4);
  assert.deepEqual(replies.at(-1),[1,4,{context:300000,agents:8,overridden:false,disabled:false,
    resolvedContext:null,resolvedAgents:null,supportsCompactLimit:false}]);
  await step(5,edit);
  await step(5,edit);
  await step(6,edit);
  assert.deepEqual(calls,[undefined,{version:'PRIVATE',context:null,agents:2}]);
  assert.deepEqual(replies.at(-1),[1,6,null]);
  await step(7);
  w.generation=2;
  await step(8,edit,{generation:2});
  visible=false;
  await step(9,{},{generation:2});
  controller.abort();
  await step(10,{},{generation:2});
  assert.equal(calls.length,3);
});
test('a lost settings receipt retries only its verified projection and never repeats a write',async()=>{
  const controller=new AbortController();
  let writes=0,attempts=0,visible=true;
  const widget=new IsolatedWidget({open:true});
  widget.generation=1;
  widget.evaluate=async expression=>{
    if(expression.includes('chatLimitsActive'))return visible;
    assert.doesNotMatch(expression,/PRIVATE|version/);
    if(expression.includes('chatLimitsReport?.(1,2,')){
      assert.match(expression,/"resolvedContext":120000,"resolvedAgents":null/);
      if(++attempts===1) throw Error('CDP_COMMAND');
    }
    return true;
  };
  const service=new ChatLimitSettings({signal:controller.signal,permit:async()=>true,run:async({change})=>{
    if(change)writes++;
    return {version:'PRIVATE',context:100000,agents:change?.agents??2,resolvedContext:120000,resolvedAgents:'PRIVATE'};
  }});
  const step=limits=>service.step(widget,{generation:1,mounted:true,panelOpen:true,limits});
  await step({action:'read',ticket:1});
  const edit={action:'save',ticket:2,context:100000,agents:8};
  await step(edit);
  for(let i=0;i<12;i++)await step(edit);
  assert.equal(writes,1);
  assert.equal(attempts,2);
  widget.evaluate=async expression=>{
    if(expression.includes('chatLimitsActive'))return visible;
    attempts++;visible=false;throw Error('CDP_COMMAND');
  };
  await step({...edit,ticket:3,agents:7});
  assert.equal(writes,2);
  assert.equal(attempts,3);
  controller.abort();
});
test('compact limit saves require the exact schema and a fresh receipt with no extra fields',async()=>{
  const actor=new AbortController(),calls=[],replies=[];
  const widget=new IsolatedWidget({open:true});
  widget.generation=1;
  widget.evaluate=async js=>{
    if (js.includes('chatLimitsActive')) return true;
    assert.doesNotMatch(js,/PRIVATE|version/);
    replies.push(JSON.parse('['+js.split('chatLimitsReport?.(')[1].slice(0,-1)+']')[2]);
    return true;
  };
  let supported=true;
  const service=new ChatLimitSettings({signal:actor.signal,permit:async()=>true,run:async({change})=>{
    calls.push(change);
    return {version:'PRIVATE',context:272000,agents:6,supportsCompactLimit:supported,
      compactLimit:230000,resolvedCompactLimit:'PRIVATE',path:'PRIVATE'};
  }});
  let ticket=0;
  const step=req=>service.step(widget,{generation:1,mounted:true,panelOpen:true,limits:{ticket:++ticket,...req}});
  const read={action:'read'},base={action:'save',context:272000,agents:6};
  for (const bad of [base,{...base,compactLimit:0},{...base,compactLimit:'230000'},
    {...base,compactLimit:null,version:'PRIVATE'},{...base,path:1}]) {
    await step(read);
    assert.deepEqual(replies.at(-1),{context:272000,agents:6,supportsCompactLimit:true,
      overridden:false,disabled:false,resolvedContext:null,resolvedAgents:null,compactLimit:230000,resolvedCompactLimit:null});
    await step(bad);
    assert.equal(replies.at(-1),null);
  }
  await step(read);
  await step({...base,compactLimit:null});
  assert.deepEqual(calls.filter(Boolean),[{version:'PRIVATE',context:272000,agents:6,compactLimit:null}]);
  supported=false;
  await step(read);
  assert(!Object.hasOwn(replies.at(-1),'compactLimit'));
  assert.equal(replies.at(-1).supportsCompactLimit,false);
  await step({...base,compactLimit:100});
  assert.equal(replies.at(-1),null);
  assert.equal(calls.filter(Boolean).length,1);
  await widget.chatLimitsReport(1,++ticket,{...base,supportsCompactLimit:true,compactLimit:'PRIVATE'});
  assert.equal(replies.at(-1),null);
  actor.abort();
});

const diskNames=['agent-options.json','appearance.json','insights.json','model-cache.json','overview-options.json','pricing-options.json','quota-options.json','settings.json'];
const thinkingFile='thinking-options.json';
const thinkingOptions={playfulThinking:true,thinkingLanguage:'en',thinkingInterval:'15',thinkingMode:'replace',thinkingCustom:'正在光合作用\nTeaching a potato to fly 🥔\n'};

const uxFile='ux-options.json';
const customUx={accentTheme:'violet',hotkeys:true,budgetEnabled:true,budgetPeriod:'week',budgetAmount:'100000.00',
  subFee:'10000',turnDoneAlert:true,turnDoneMinSec:'120',turnDoneSound:false,sidebarContext:false};
test('UX stays optional, preserves the eight standard files and survives earlier renderer saves',async t=>{
  const {dir,file}=await fixture(t),slot=join(dir,uxFile);
  assert.deepEqual(uxKeys,Object.keys(customUx));
  assert.deepEqual(uxKeys.map(k=>defaults[k]),['blue',false,false,'day','','',false,'60',true,true]);
  assert(!hasUxOptions(defaults));
  await saveSettings(dir,defaults);
  const standard=()=>Promise.all(diskNames.map(name=>readText(join(dir,name))));
  const before=await standard();
  for (const [key,value] of Object.entries(customUx)) {
    const settings={...defaults,[key]:value};
    assert(hasUxOptions(settings));
    await saveSettings(dir,settings);
    assert.deepEqual((await readdir(dir)).sort(),[...diskNames,uxFile]);
    assert.deepEqual(await readSettings(dir),{settings});
    assert.deepEqual(await standard(),before);
    await saveSettings(dir,defaults);
    assert.deepEqual((await readdir(dir)).sort(),diskNames);
    assert.deepEqual(await standard(),before);
  }
  const state={...defaults,...customUx};
  await saveSettings(dir,state);
  assert.deepEqual(JSON.parse(await readText(slot)),{version:1,baseSha256:digest(await readText(file)),...customUx});
  const earlier={...defaults,position:'left'};
  for (const key of uxKeys) delete earlier[key];
  await saveSettings(dir,earlier);
  assert.deepEqual(await readSettings(dir),{settings:{...state,position:'left'}});
  await saveSettings(dir,{...state,...thinkingOptions});
  assert.deepEqual((await readdir(dir)).sort(),[...diskNames,thinkingFile,uxFile]);
  await saveSettings(dir,defaults);
  assert.deepEqual((await readdir(dir)).sort(),diskNames);
});

test('amounts inherit the legacy report unit once, preserve separate units and restore a legacy-readable slot',async t=>{
  const {dir,file}=await fixture(t);
  const slot=join(dir,uxFile),opposite=defaults.currency==='CNY'?'USD':'CNY';
  const earlier={...defaults,currency:opposite,budgetAmount:'123.45',subFee:'15',budgetEnabled:true,priceUpdates:false};
  delete earlier.budgetCurrency;
  delete earlier.subFeeCurrency;
  await saveSettings(dir,earlier);
  const other=diskNames.filter(n=>n!=='settings.json');
  const oldSlots=await Promise.all(other.map(n=>readText(join(dir,n))));
  const base=await readText(file),before=await readText(slot);
  assert.deepEqual(Object.keys(JSON.parse(before)),['version','baseSha256',...uxKeys]);
  const legacy={...earlier,budgetCurrency:opposite,subFeeCurrency:opposite};
  assert.deepEqual(await readSettings(dir),{settings:legacy});
  const split={...legacy,currency:defaults.currency,subFeeCurrency:defaults.currency};
  await saveSettings(dir,split);
  assert.deepEqual(await readSettings(dir),{settings:split});
  const after=await readText(slot),next=await readText(file);
  assert.notEqual(base,next);
  assert.equal(JSON.parse(after).budgetCurrency,opposite);
  assert(!Object.hasOwn(JSON.parse(after),'subFeeCurrency'));
  const staged=stage(after,before);
  await writeFile(slot,staged);
  for(const [i,n] of other.entries())await writeFile(join(dir,n),stage(await readText(join(dir,n)),oldSlots[i]));
  for(const [generation,expected] of [[base,legacy],[next,split]]){
    await writeFile(file,generation);
    assert.deepEqual(await readSettings(dir),{settings:expected});
  }
  for(const name of ['budgetCurrency','subFeeCurrency']){
    assert.throws(()=>checkedSettings({[name]:'EUR'}),/SETTINGS_VALUE/);
    const broken=JSON.parse(staged);
    broken.previous[name]=false;
    await writeFile(slot,JSON.stringify(broken));
    assert((await readSettings(dir)).blocked);
  }
  await writeFile(slot,after);
  const omitted={...split,hotkeys:true};
  delete omitted.budgetCurrency;
  delete omitted.subFeeCurrency;
  await saveSettings(dir,omitted);
  assert.deepEqual(await readSettings(dir),{settings:{...split,hotkeys:true}});
  await saveSettings(dir,legacy);
  // Simulate losing power after committing the compatible base but
  // before retiring the previous (split-currency) generation.
  const compatible=await readText(slot);
  await writeFile(slot,stage(compatible,after));
  assert.deepEqual(await readSettings(dir),{settings:legacy});
  await saveSettings(dir,legacy);
  assert.deepEqual(Object.keys(JSON.parse(await readText(slot))),['version','baseSha256',...uxKeys]);
  assert.deepEqual(await readSettings(dir),{settings:legacy});
  await saveSettings(dir,defaults);
  assert.deepEqual((await readdir(dir)).sort(),diskNames);
});

test('lost pricing cannot silently relabel an implicit amount or resume alerts',async t=>{
  const {dir,pricing}=await fixture(t);
  const currency=defaults.currency==='CNY'?'USD':'CNY';
  const saved={...defaults,currency,budgetCurrency:currency,budgetEnabled:true,budgetAmount:'20'};
  await saveSettings(dir,saved);
  const slot=await readText(pricing);
  await unlink(pricing);
  const held=await readSettings(dir);
  assert(held.blocked && !held.settings.enabled && !held.settings.budgetEnabled);
  await assert.rejects(saveSettings(dir,defaults),/SETTINGS_BLOCKED/);
  await writeFile(pricing,JSON.stringify({...JSON.parse(slot),baseSha256:'1'.repeat(64)}));
  assert((await readSettings(dir)).blocked);
  await writeFile(pricing,slot);
  assert.deepEqual(await readSettings(dir),{settings:saved});
  await saveSettings(dir,defaults);
  await unlink(pricing);
  const paused=(await readSettings(dir)).settings;
  assert(!paused.priceUpdates);
  const newAmount={...paused,subFee:'5'};
  await saveSettings(dir,newAmount);
  assert.deepEqual(await readSettings(dir),{settings:newAmount});
});

test('UX validates both digest generations and blocks malformed, oversized or misplaced values',async t=>{
  const {dir,file}=await fixture(t),slot=join(dir,uxFile);
  const prior={...defaults,...customUx},next={...prior,budgetAmount:'0.01',position:'left'};
  await saveSettings(dir,prior);
  const a=await readText(file),previous=await readText(slot);
  // Model both generations of the report currency for legacy amounts.
  // Independently losing a pricing generation is covered above.
  const pricing=join(dir,'pricing-options.json'),firstPrice=await readText(pricing);
  await saveSettings(dir,next);
  const b=await readText(file),current=await readText(slot);
  await writeFile(pricing,stage(await readText(pricing),firstPrice));
  const staged=stage(current,previous);
  assert(Buffer.byteLength(staged)<8192);
  await writeFile(slot,staged);
  for (const [body,expected] of [[a,prior],[b,next]]) {
    await writeFile(file,body);
    const restored=await readSettings(dir);
    assert(!restored.blocked);
    for (const key of [...uxKeys,'budgetCurrency','subFeeCurrency']) assert.equal(restored.settings[key],expected[key]);
  }
  await writeFile(slot,previous);
  assert.equal((await readSettings(dir)).settings.accentTheme,'blue');
  for (const key of ['subFee','budgetAmount']) {
    for (const value of ['', '0.01','9.9','10000.00']) assert.equal(checkedSettings({[key]:value})[key],value);
    for (const value of [null,true,1,'-2','0','0.00','1.000','1e2',' 1','1.','1\n',key==='subFee'?'10000.01':'100000.01'])
      assert.throws(()=>checkedSettings({[key]:value}),/SETTINGS_VALUE/);
  }
  for (const patch of [{unknown:1},{hotkeys:1},{accentTheme:'jade'},{budgetPeriod:'year'},
      {turnDoneMinSec:60},{budgetAmount:'100001'},{subFee:'0'}]) {
    assert.throws(()=>checkedSettings(patch),/SETTINGS_/);
    for (const key of ['previous','current']) {
      const data=JSON.parse(staged);
      Object.assign(key==='previous'?data.previous:data,patch);
      await writeFile(slot,JSON.stringify(data));
      assert((await readSettings(dir)).blocked);
      await assert.rejects(saveSettings(dir,defaults),/SETTINGS_BLOCKED/);
    }
  }
  for (const raw of [current.padEnd(8193),'{"accentTheme":"blue",'+current.slice(1)]) {
    await writeFile(slot,raw);
    assert((await readSettings(dir)).blocked);
  }
  await writeFile(slot,current);
  for (const key of uxKeys) {
    const data=JSON.parse(b);
    data.settings[key]=customUx[key];
    await writeFile(file,JSON.stringify(data));
    assert((await readSettings(dir)).blocked);
  }
});

test('thinking starts on, uses a single optional file and leaves all older preferences intact',async t=>{
  const {dir,file}=await fixture(t),slot=join(dir,thinkingFile);
  assert.deepEqual(Object.keys(thinkingOptions).map(k=>defaults[k]),[true,'auto','4','append','']);
  assert.deepEqual(choices.thinkingInterval,Array.from({length:14},(_,i)=>String(i+2)));
  const original={...defaults,speedMode:'history',quotaHistory:false,includeAgents:false};
  await saveSettings(dir,original);
  assert.deepEqual((await readdir(dir)).sort(),diskNames);
  const prior=()=>Promise.all(diskNames.map(n=>readText(join(dir,n))));
  const before=await prior(),values={...original,...thinkingOptions};
  await saveSettings(dir,values);
  assert.deepEqual(JSON.parse(await readText(slot)),{version:1,baseSha256:digest(await readText(file)),...thinkingOptions});
  assert.deepEqual(await readSettings(dir),{settings:values});
  assert.deepEqual(await prior(),before);
  const unrelated={...original,density:'compact'};
  for (const key of Object.keys(thinkingOptions)) delete unrelated[key];
  await saveSettings(dir,unrelated);
  assert.deepEqual(await readSettings(dir),{settings:{...values,density:'compact'}});
  await saveSettings(dir,{...original,density:'compact'});
  assert.deepEqual((await readdir(dir)).sort(),diskNames);
  assert.deepEqual(await readSettings(dir),{settings:{...original,density:'compact'}});
  await saveSettings(dir,values);
  await saveSettings(dir,defaults);
  assert.deepEqual((await readdir(dir)).sort(),diskNames);
  assert.deepEqual(await readSettings(dir),{settings:defaults});
});

test('explicitly disabling thinking survives an older renderer save until reset',async t=>{
  const {dir}=await fixture(t),slot=join(dir,thinkingFile);
  await saveSettings(dir,defaults);
  assert.equal((await readSettings(dir)).settings.playfulThinking,true);
  const disabled={...defaults,playfulThinking:false};
  await saveSettings(dir,disabled);
  assert.equal(JSON.parse(await readText(slot)).playfulThinking,false);
  assert.deepEqual(await readSettings(dir),{settings:disabled});
  const earlier={...defaults,position:'left'};
  for (const key of Object.keys(thinkingOptions)) delete earlier[key];
  await saveSettings(dir,earlier);
  assert.deepEqual(await readSettings(dir),{settings:{...disabled,position:'left'}});
  const reset={...defaults,position:'left'};
  await saveSettings(dir,reset);
  assert.deepEqual((await readdir(dir)).sort(),diskNames);
  assert.deepEqual(await readSettings(dir),{settings:reset});
});

test('reset removes a legacy enabled-only thinking slot without rewriting the base',async t=>{
  const {dir,file}=await fixture(t),slot=join(dir,thinkingFile);
  await saveSettings(dir,defaults);
  const base=await readText(file);
  const legacy={version:1,baseSha256:digest(base),playfulThinking:true,
    thinkingLanguage:'auto',thinkingInterval:'4',thinkingMode:'append',thinkingCustom:''};
  await writeFile(slot,JSON.stringify(legacy));
  assert.deepEqual(await readSettings(dir),{settings:defaults});
  assert.deepEqual(JSON.parse(await readText(slot)),legacy);
  await saveSettings(dir,defaults);
  assert.equal(await readText(file),base);
  assert.deepEqual((await readdir(dir)).sort(),diskNames);
});

test('thinking input is bounded plain text in the adapter and renderer, including line breaks and emoji',()=>{
  const renderer=Function('return ('+validThinkingCustom.toString()+')')();
  const valid=['','a\n',' 🥔 ', '🙂'.repeat(24),'中'.repeat(48),Array(32).fill('🪐').join('\n')+'\n',
    Array(12).fill('中'.repeat(48)).join('\n')+'\n'+'🧠'.repeat(6),'<b>plain text</b>'];
  const invalid=[undefined,null,true,42,[],{},'\n','  ','a\n\n','a\n   \nb','a\r\nb','a\tb','\0','a\u0085',
    'a\u2028b','a\u2029b','a\u202eb','\u2066b','\ud800','\udfffa','🙂'.repeat(25),'a'.repeat(49),'a\n'.repeat(33),
    ' '.repeat(600)+'a'];
  for (const test of [validThinkingCustom,renderer]) {
    for (const value of valid) assert.equal(test(value),true);
    for (const value of invalid) assert.equal(test(value),false);
  }
  for (const patch of [{playfulThinking:1},{thinkingMode:'invalid'},{thinkingLanguage:'fr'},{thinkingInterval:'1'},
    {thinkingInterval:'16'},{thinkingInterval:4},...invalid.map(thinkingCustom=>({thinkingCustom}))])
    assert.throws(()=>checkedSettings(patch),/SETTINGS_VALUE/);
});

test('thinking slots bind to one base, reject invalid fields and survive a staged multi-file update',async t=>{
  const {dir,file}=await fixture(t),slot=join(dir,thinkingFile);
  const old={...defaults,...thinkingOptions,thinkingCustom:('超'.repeat(47)+'\n').repeat(12)};
  const next={...old,position:'left',thinkingLanguage:'zh',thinkingCustom:('圆'.repeat(47)+'\n').repeat(12)};
  await saveSettings(dir,old);
  const before=await readText(file),prior=await readText(slot);
  const groups=diskNames.filter(n=>n!=='settings.json').map(n=>join(dir,n));
  const saved=await Promise.all(groups.map(readText));
  await saveSettings(dir,next);
  const after=await readText(file),current=await readText(slot);
  assert.notEqual(before,after);
  assert.doesNotMatch(after,/thinking|playful|超|圆/i);
  for(const [i,path] of groups.entries())await writeFile(path,stage(await readText(path),saved[i]));
  await writeFile(slot,stage(current,prior));
  for (const [base,settings] of [[before,old],[after,next]]) {
    await writeFile(file,base);
    assert.deepEqual(await readSettings(dir),{settings});
  }
  await writeFile(slot,prior);
  assert.deepEqual(await readSettings(dir),{settings:{...defaults,position:'left'}});
  for (const patch of [{thinkingCustom:'a\n\nb'},{thinkingMode:true},{thinkingLanguage:'de'},{thinkingInterval:5},{playfulThinking:'enabled'},{other:true}]) {
    await writeFile(slot,JSON.stringify({...JSON.parse(current),...patch}));
    assert((await readSettings(dir)).blocked);
    await assert.rejects(saveSettings(dir,defaults),/SETTINGS_BLOCKED/);
  }
  await writeFile(slot,current);
  for (const [k,v] of Object.entries(thinkingOptions)) {
    const raw=JSON.parse(after);
    raw.settings[k]=v;
    await writeFile(file,JSON.stringify(raw));
    assert((await readSettings(dir)).blocked);
  }
});

test('agent scope defaults on for older installations and changes only the new setting',async t=>{
  const {dir}=await fixture(t), slot=join(dir,'agent-options.json');
  const options={...defaults,priceUpdates:false,overviewPeriod:'month'};
  await saveSettings(dir,options);
  await unlink(slot);
  const others=()=>Promise.all(diskNames.filter(n=>n!=='agent-options.json').map(n=>readText(join(dir,n))));
  const before=await others();
  for (const includeAgents of [false,true,false]) {
    const settings={...options,includeAgents};
    await saveSettings(dir,settings);
    assert.deepEqual(await readSettings(dir),{settings});
    assert.deepEqual(await others(),before);
  }
  await assert.rejects(saveSettings(dir,{...options,includeAgents:'yes'}),/SETTINGS_VALUE/);
  await writeFile(slot,'{}');
  assert((await readSettings(dir)).blocked);
});
test('agent live view preserves legacy scope and explicit opt-outs across older renderer saves',async t=>{
  const {dir,file}=await fixture(t),slot=join(dir,'agent-options.json');
  const scoped={...defaults,includeAgents:false};
  await saveSettings(dir,scoped);
  const legacy={version:1,baseSha256:digest(await readText(file)),includeAgents:false};
  assert.deepEqual(JSON.parse(await readText(slot)),legacy);
  assert.equal(defaults.agentLive,true);
  assert.deepEqual(await readSettings(dir),{settings:scoped});
  const disabled={...scoped,agentLive:false};
  await saveSettings(dir,disabled);
  assert.deepEqual(await readSettings(dir),{settings:disabled});
  assert.deepEqual(JSON.parse(await readText(slot)),{...legacy,agentLive:false});
  await saveSettings(dir,scoped);
  assert.deepEqual(JSON.parse(await readText(slot)),legacy);
  await saveSettings(dir,disabled);
  const earlier={...defaults,position:'left'};
  delete earlier.agentLive;
  await saveSettings(dir,earlier);
  assert.deepEqual(await readSettings(dir),{settings:{...earlier,agentLive:false}});
  assert.doesNotMatch(await readText(file),/agentLive/);
  await saveSettings(dir,defaults);
  assert.deepEqual(await readSettings(dir),{settings:defaults});
  await assert.rejects(saveSettings(dir,{...defaults,agentLive:'no'}),/SETTINGS_VALUE/);
  const current=JSON.parse(await readText(slot));
  const previous={baseSha256:null,includeAgents:true,agentLive:'false'};
  await writeFile(slot,JSON.stringify({...current,previous}));
  assert((await readSettings(dir)).blocked);
  for (const agentLive of [null,1,'false']) {
    await writeFile(slot,JSON.stringify({...current,agentLive}));
    assert((await readSettings(dir)).blocked);
    await assert.rejects(saveSettings(dir,defaults),/SETTINGS_BLOCKED/);
  }
});

test('relative overview presets persist independently; old settings and all other preference files stay intact',async t=>{
  const {dir,file}=await fixture(t);
  const slot=join(dir,'overview-options.json');
  const options={...defaults,quotaHistory:false,priceUpdates:false,currency:'USD',speedMode:'history'};
  await saveSettings(dir,options);
  await unlink(slot); // 0.12.1 has no overview slot
  assert.deepEqual(await readSettings(dir),{settings:options});
  const others=()=>Promise.all(diskNames.filter(n=>n!=='overview-options.json').map(n=>readText(join(dir,n))));
  const before=await others();
  for(const overviewPeriod of choices.overviewPeriod){
    const settings={...options,overviewPeriod};
    await saveSettings(dir,settings);
    assert.deepEqual(await readSettings(dir),{settings});
    assert.deepEqual(await others(),before);
    assert.deepEqual(JSON.parse(await readText(slot)),{version:1,baseSha256:digest(await readText(file)),overviewPeriod});
  }
  const saved=await readText(slot);
  for(const overviewPeriod of ['custom','cycle','all','2026-12-13',true,null,{},[]])
    await assert.rejects(saveSettings(dir,{...options,overviewPeriod}),/SETTINGS_VALUE/);
  assert.equal(await readText(slot),saved);
  await saveSettings(dir,{...options,overviewPeriod:'24h',quotaHistory:true});
  assert.equal((await readSettings(dir)).settings.overviewPeriod,'24h');
  await writeFile(slot,saved); // A different base digest cannot revive a stale selection.
  assert.equal((await readSettings(dir)).settings.overviewPeriod,'7');
  await writeFile(slot,saved.replace('"30"','"custom"'));
  assert((await readSettings(dir)).blocked);
  await assert.rejects(saveSettings(dir,defaults),/SETTINGS_BLOCKED/);
});
test('quota history and pace alert use an isolated preference slot and reject malformed values',async t=>{
  const {dir,file}=await fixture(t),slot=join(dir,'quota-options.json');
  const settings={...defaults,quota:true,quotaHistory:false,paceAlert:true};
  await saveSettings(dir,settings);
  assert.deepEqual(await readSettings(dir),{settings});
  assert.doesNotMatch(await readText(file),/paceAlert|quotaHistory/);
  const raw=JSON.parse(await readText(slot));
  assert.equal(raw.paceAlert,true);assert.equal(raw.quotaHistory,false);
  await writeFile(slot,JSON.stringify({...raw,paceAlert:'yes'}));
  assert((await readSettings(dir)).blocked);
  await assert.rejects(saveSettings(dir,defaults),/SETTINGS_BLOCKED/);
});
async function fixture(t) {
  const dir=await mkdtemp(join(tmpdir(),'pt-settings-'));
  const file=join(dir,'settings.json'), side=join(dir,'model-cache.json'), insights=join(dir,'insights.json');
  t.after(async()=>{
    for (const name of [...diskNames,'tasks.json',thinkingFile,uxFile]) await unlink(join(dir,name)).catch(error=>{if(error.code!=='ENOENT') throw error;});
    await rmdir(dir);
  });
  return {dir,file,side,insights,appearance:join(dir,'appearance.json'),pricing:join(dir,'pricing-options.json')};
}

test('one changed group writes one file, no-op writes nothing and base commits batch conflict checks',async t=>{
  const {dir}=await fixture(t);
  let state={...defaults,speedMode:'last'};
  await saveSettings(dir,state);
  const writes=[],reads=[];
  const {writeFile:write,readFile:read}=fs;
  t.mock.method(fs,'writeFile',(file,...args)=>{writes.push(file);return write(file,...args);});
  t.mock.method(fs,'readFile',(file,...args)=>{reads.push(file);return read(file,...args);});
  syncBuiltinESMExports();
  try {
    for (const [name,patch] of [
      ['model-cache',{modelCache:false}],['insights',{localStats:false,speedMode:'history'}],
      ['insights',{speedMode:'last'}],['appearance',{density:'compact',indicatorTone:'muted'}],
      ['pricing-options',{currency:defaults.currency==='USD'?'CNY':'USD',priceUpdates:false}],
      ['quota-options',{paceAlert:false,quotaHistory:false}],['overview-options',{overviewPeriod:'24h'}],
      ['agent-options',{includeAgents:false}],['agent-options',{agentLive:false}],['',{}]
    ]) {
      const others=diskNames.filter(f=>f!==name+'.json').map(f=>join(dir,f));
      const before=await Promise.all(others.map(file=>read(file)));
      writes.length=reads.length=0;
      state={...state,...patch};
      await saveSettings(dir,state);
      assert.equal(writes.length,name?1:0);
      if(name) assert(writes[0].startsWith(join(dir,name+'.json.')));
      assert.equal(reads.length,name?10:8);
      assert.deepEqual(await Promise.all(others.map(file=>read(file))),before);
      assert.deepEqual(await readSettings(dir),{settings:state});
    }
    writes.length=reads.length=0;
    state={...state,speedMode:'dynamic'};
    await saveSettings(dir,state);
    assert(reads.length<=48);
    assert.equal(writes.length,15);
    assert.deepEqual((await readdir(dir)).sort(),diskNames);
    assert.deepEqual(await readSettings(dir),{settings:state});
  } finally {t.mock.restoreAll();syncBuiltinESMExports();}
});

test('concurrent side or base edits are never overwritten when replacing a single group',async t=>{
  const {dir,file,appearance}=await fixture(t);
  await saveSettings(dir,defaults);
  const write=fs.writeFile;
  for(const path of [file,appearance]) {
    const old=await readText(path);
    const edited=old+' ';
    t.mock.method(fs,'writeFile',async(...args)=>{await write(...args);await write(path,edited);});
    syncBuiltinESMExports();
    try {
      await assert.rejects(saveSettings(dir,{...defaults,density:'compact'}),/SETTINGS_CHANGED/);
      assert.equal(await readText(path),edited);
      assert.deepEqual((await readdir(dir)).sort(),diskNames);
    } finally {t.mock.restoreAll();syncBuiltinESMExports();await write(path,old);}
  }
});

test('a legacy implicit opt-out is preserved when enabling only model cache',async t=>{
  const {dir,file}=await fixture(t);
  await writeFile(file,JSON.stringify({version:1,settings:{context:false,usage:false,quota:false}}));
  const {settings}=await readSettings(dir);
  assert.equal(settings.localStats,false);
  assert.equal(settings.modelCache,false);
  const changed={...settings,modelCache:true};
  await saveSettings(dir,changed);
  assert.deepEqual(await readSettings(dir),{settings:changed});
});

test('a later concurrent edit to an already staged group aborts before the base commit',async t=>{
  const {dir,file,side,insights}=await fixture(t);
  await saveSettings(dir,defaults);
  const base=await readText(file), original=await readText(side);
  const rename=fs.rename;
  t.mock.method(fs,'rename',async(from,to)=>{
    await rename(from,to);
    if(to===insights) await writeFile(side,original+' ');
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(saveSettings(dir,{...defaults,enabled:false}),/SETTINGS_CHANGED/);
    assert.equal(await readText(file),base);
    assert.equal(await readText(side),original+' ');
    assert.deepEqual(await readSettings(dir),{settings:defaults});
    assert.deepEqual((await readdir(dir)).sort(),diskNames);
  } finally {t.mock.restoreAll();syncBuiltinESMExports();}
});

test('no implicit disk writes, defaults and versioned partial settings',async t=>{
  const {dir,file}=await fixture(t);
  const initial=await readSettings(dir);
  assert.deepEqual(initial.settings,defaults);
  for (const [name,value] of Object.entries(defaults)) {
    if (typeof value==='boolean') assert.equal(value,!['sidebarState','hotkeys','budgetEnabled','turnDoneAlert','kekeReduced'].includes(name),name);
  }
  assert.deepEqual(await readdir(dir),[]);
  await writeFile(file,'{"version":1,"settings":{"usage":false,"position":"left"}}');
  assert.deepEqual((await readSettings(dir)).settings,{...previousDefaults,usage:false,position:'left'});
  await saveSettings(dir,{enabled:false,scope:'thread'});
  assert.deepEqual((await readSettings(dir)).settings,{...defaults,enabled:false,scope:'thread'});
  assert.deepEqual((await readdir(dir)).sort(),diskNames);
});

test('all ordinary features can be turned off and remain off after a reload or another change',async t=>{
  const {dir}=await fixture(t);
  const off=Object.fromEntries(Object.entries(defaults).map(([key,value])=>[key,typeof value==='boolean'?false:value]));
  await saveSettings(dir,off);
  const saved=await readSettings(dir);
  assert.deepEqual(saved,{settings:off});
  await saveSettings(dir,{...saved.settings,enabled:true,density:'compact'});
  assert.deepEqual(await readSettings(dir),{settings:{...off,enabled:true,density:'compact'}});
  await saveSettings(dir,defaults);
  assert.deepEqual(await readSettings(dir),{settings:defaults});
});

test('unknown, truncated or invalid settings stay intact and suspend reads',async t=>{
  const {dir,file}=await fixture(t);
  for (const raw of ['{','{"version":4,"settings":{}}','{"version":1,"settings":{"quota":"yes"}}',
    '{"version":1,"settings":{"usage":true,"x":"extra"}}',' '.repeat(8193)]) {
    await writeFile(file,raw);
    const stored=await readSettings(dir);
    assert(stored.blocked && !stored.settings.enabled);
    await assert.rejects(saveSettings(dir,defaults),/SETTINGS_BLOCKED/);
    assert.equal(await readFile(file,'utf8'),raw);
  }
});

test('preference validation rejects arbitrary values, paths and unknown keys',()=>{
  for (const data of [null,[],{enabled:1},{scope:'test'},{style:'path'},{constructor:true},
    JSON.parse('{"__proto__":{"enabled":true}}'),{path:'dummy'},{quota:'yes'}]) {
    assert.throws(()=>checkedSettings(data),/SETTINGS/);
  }
});

test('renderer projection omits disabled modules and private fields',async()=>{
  const w=new IsolatedWidget(null);
  let expression;
  w.evaluate=async js=>{expression=js;return true;};
  const data={context:{percent:50},last:{total:20},windows:[{id:'codex'}],
    recentResponses:[{total:15}],raw:'PRIVATE',project:'PRIVATE'};
  await w.update('test',data,{...defaults,quota:false});
  assert.match(expression,/recentResponses/);
  assert.doesNotMatch(expression,/windows|PRIVATE/);
  await w.update('test',data,{...defaults,context:false,usage:false,quota:true});
  assert.match(expression,/windows/);
  assert.doesNotMatch(expression,/last|context|recentResponses|PRIVATE/);
  await w.updateSidebar([{id:'test',model:'fixture',state:'PRIVATE',context:{percent:12}}],
    {sidebarMeter:true,sidebarModel:true,sidebarState:false});
  assert.match(expression,/fixture/);
  assert.doesNotMatch(expression,/state|percent|context|PRIVATE/);
});

test('old sidebar percentage preference is accepted and dropped, main context stays on',async t=>{
  const {dir,file}=await fixture(t);
  const {modelCache,localStats,indicatorTone,density,currency,priceUpdates,quotaHistory,paceAlert,overviewPeriod,includeAgents,agentLive,...older}=defaults;
  for(const key of [...Object.keys(thinkingOptions),...uxKeys,'budgetCurrency','subFeeCurrency','keke','kekeReduced','kekeSize'])delete older[key];
  await writeFile(file,JSON.stringify({version:1,settings:{...older,sidebar:true,sidebarMeter:true}}));
  const result=await readSettings(dir);
  assert.deepEqual(result.settings,{...defaults,paceAlert:false,sidebar:true});
  await saveSettings(dir,result.settings);
  assert.doesNotMatch(await readFile(file,'utf8'),/sidebarMeter/);
});

test('retired quota icon reads legacy booleans and disappears on subsequent base writes',async t=>{
  const {dir,file}=await fixture(t);
  for (const slot of ['settings','extras']) for (const quotaIcon of [false,true,1,'false']) {
    const legacy={version:1,settings:{quota:true},extras:{}};
    legacy[slot].quotaIcon=quotaIcon;
    await writeFile(file,JSON.stringify(legacy));
    const result=await readSettings(dir);
    if(typeof quotaIcon!=='boolean'){assert(result.blocked);continue;}
    assert(!result.blocked && result.settings.quota && !Object.hasOwn(result.settings,'quotaIcon'));
    await saveSettings(dir,{...result.settings,quotaIcon,ringSize:'18'});
    assert.doesNotMatch(await readFile(file,'utf8'),/quotaIcon/);
    assert.deepEqual((await readSettings(dir)).settings,{...result.settings,ringSize:'18'});
  }
});

test('v1 preference migration keeps base readable, extensions validate on round trip and fail closed',async t=>{
  const {dir,file}=await fixture(t);
  const raw='{"version":1,"settings":{"sidebarMeter":true,"usage":false}}';
  await writeFile(file,raw);
  const {settings}=await readSettings(dir);
  assert(settings.speed && !settings.usage && !Object.hasOwn(settings,'quotaIcon') && !settings.lowAlert && !settings.resetAlert);
  assert.equal(await readFile(file,'utf8'),raw);
  const custom={...settings,ringSize:'20',palette:'blue',speed:false,warn:'60'};
  await saveSettings(dir,custom);
  assert.deepEqual((await readSettings(dir)).settings,custom);
  const saved=JSON.parse(await readFile(file,'utf8'));
  assert(!Object.hasOwn(saved.settings,'speed') && !saved.settings.usage);
  for (const extras of [null,[],{speed:1},{usage:true},{ringSize:'21'},{palette:'url(x)'},{warn:'95'},{unknown:0}]) {
    const data=JSON.stringify({...saved,extras});
    await writeFile(file,data);
    assert((await readSettings(dir)).blocked);
    await assert.rejects(saveSettings(dir,custom),/SETTINGS_BLOCKED/);
    assert.equal(await readFile(file,'utf8'),data);
  }
});

test('only the enabled primary pane receives sanitized turn speed without a second mixed-model history',async()=>{
  const w=new IsolatedWidget(null);
  let text;
  w.evaluate=async js=>{text=js;return true;};
  const sample={output:900,rate:30,reasoning:21,model:'model',durationMs:30000,turn_id:'PRIVATE'};
  const speed={latest:sample,peak:30,average:30,samples:Array(18).fill(sample),private:'PRIVATE'};
  await w.update('fixture',{speed});
  assert.equal(text.match(/"rate":30/g).length,1);
  assert.doesNotMatch(text,/PRIVATE|turn_id|samples|average|peak/);
  await w.update('fixture',{speed},{...defaults,speed:false});
  assert.doesNotMatch(text,/speed|rate/);
  await w.updateSidebar([{id:'fixture',speed}],defaults);
  assert.doesNotMatch(text,/speed|rate/);
});

test('speed mode defaults to dynamic, survives v1 round trip and stays outside the older extras whitelist',async t=>{
  const {file,dir}=await fixture(t);
  const prior={version:1,settings:{usage:false},extras:{speed:true,palette:'blue'}};
  await writeFile(file,JSON.stringify(prior));
  const {settings}=await readSettings(dir);
  assert.equal(settings.speedMode,'dynamic');
  assert.equal(settings.palette,'blue');
  assert(!settings.usage);
  assert.deepEqual(JSON.parse(await readFile(file)),prior);
  await saveSettings(dir,{...settings,speedMode:'last'});
  const saved=JSON.parse(await readFile(file));
  assert.equal(saved.speedOptions.speedMode,'last');
  assert(!('speedMode' in saved.extras || 'speedMode' in saved.settings));
  assert.equal((await readSettings(dir)).settings.speedMode,'last');
  for (const speedOptions of [null,[],{enabled:true},{speedMode:'stream'},{speedMode:true},{speedMode:42},{unknown:1}]) {
    const raw=JSON.stringify({...prior,speedOptions});
    await writeFile(file,raw);
    assert((await readSettings(dir)).blocked);
    await assert.rejects(saveSettings(dir,defaults),/SETTINGS_BLOCKED/);
    assert.equal(await readFile(file,'utf8'),raw);
  }
  for (const invalid of [{...saved,settings:{speedMode:'last'}},{...prior,extras:{speedMode:'dynamic'}}]) {
    await writeFile(file,JSON.stringify(invalid));
    assert((await readSettings(dir)).blocked);
  }
});

test('estimated points are capped and stripped from last-only, disabled and sidebar projections',async()=>{
  const w=new IsolatedWidget(null);
  let text;
  w.evaluate=async js=>{text=js;return true;};
  const current={at:'2026-12-12T02:00:40Z',output:300,reasoning:12,rate:10,durationMs:30000,
    responses:14,response_id:'PRIVATE',thread_id:'PRIVATE',project:'PRIVATE'};
  const speed={current,points:Array(14).fill(current),latest:{rate:11},samples:[],average:11,peak:11};
  await w.update('test',{speed},{...defaults,usage:false,context:false});
  assert.equal(text.match(/"responses":14/g).length,13);
  assert.doesNotMatch(text,/PRIVATE|_id|project/);
  await w.update('test',{speed},{...defaults,speedMode:'last'});
  assert.match(text,/latest/);
  assert.doesNotMatch(text,/current|points|responses/);
  await w.update('test',{speed},{...defaults,speed:false});
  assert.doesNotMatch(text,/speed|current|points|responses/);
  await w.updateSidebar([{id:'test',speed}],defaults);
  assert.doesNotMatch(text,/speed|current|points|responses/);
});

test('compaction stays out of all three older groups, preserving the legacy reminder setting',async t=>{
  const {dir,file}=await fixture(t);
  const old={version:1,settings:{usage:false},extras:{palette:'violet'},speedOptions:{speedMode:'last'}};
  await writeFile(file,JSON.stringify(old));
  const {settings}=await readSettings(dir);
  assert(settings.compaction && !settings.compactAlert && settings.compactAt==='85');
  assert.equal(await readFile(file,'utf8'),JSON.stringify(old));
  const next={...settings,compaction:false,compactAlert:true,compactAt:'75'};
  await saveSettings(dir,next);
  const saved=JSON.parse(await readFile(file));
  assert.deepEqual(saved.compactionOptions,{compaction:false,compactAlert:true,compactAt:'75'});
  assert.deepEqual((await readSettings(dir)).settings,next);
  for (const k of ['settings','extras','speedOptions']) assert.doesNotMatch(JSON.stringify(saved[k]),/compactAt|compactAlert|compaction/);
  await writeFile(file,JSON.stringify({...old,settings:{usage:false,context:false,sidebar:true},extras:{speed:false}}));
  assert.equal((await readSettings(dir)).settings.compaction,false);
  const v2={version:1,settings:{usage:false,context:false,quota:false,sidebar:true,sidebarMeter:false}};
  await writeFile(file,JSON.stringify(v2));
  const migrated=(await readSettings(dir)).settings;
  assert(migrated.sidebar && !migrated.speed && !migrated.compaction);
  assert.deepEqual(JSON.parse(await readFile(file)),v2);
});

test('invalid or mixed compaction groups and future formats cannot be overwritten',async t=>{
  const {dir,file}=await fixture(t);
  const base={version:1,settings:{context:true}};
  for (const extra of [null,[],true,{enabled:true},{compactAlert:1},{compactAt:'0'},{compactAt:85},{compactAt:'86'},
    {compaction:'no'},{compactAt:'manual'},{unknown:true}].map(compactionOptions=>({compactionOptions})).concat([
      {settings:{compactAt:'85'},compactionOptions:{compactAt:'85'}},{extras:{compaction:false}},
      {speedOptions:{compactAlert:true}},{futureOptions:{feature:true}}
    ])) {
    const raw=JSON.stringify({...base,...extra});
    await writeFile(file,raw);
    assert((await readSettings(dir)).blocked);
    await assert.rejects(saveSettings(dir,defaults),/SETTINGS_BLOCKED/);
    assert.equal(await readFile(file,'utf8'),raw);
  }
});

test('bridge caps pairs and removes all internal keys, raw records and disabled alert data',async()=>{
  const w=new IsolatedWidget(null);
  let js;
  w.evaluate=async x=>{js=x;return true;};
  const before={at:'2026-12-12T12:00:00Z',tokens:89,capacity:100,quality:'paired',model:'PRIVATE',response:'PRIVATE'};
  const sample={at:before.at,kind:'unknown',reason:null,before,after:before,delta:0,
    compaction_response_id:'PRIVATE',window_id:'PRIVATE',message:'PRIVATE'};
  const data={context:before,compaction:{count:25,markers:27,uncertain:2,ignored:0,
    events:Array(25).fill(sample),percent:89,thread_id:'PRIVATE',replacement_history:['PRIVATE']}};
  const only={...defaults,context:false,usage:false,speed:false,compactAlert:true};
  await w.update('test',data,only);
  assert.equal(js.match(/"delta":0/g).length,12);
  assert.match(js,/"percent":89/);
  assert.doesNotMatch(js,/PRIVATE|_id|message|replacement|response|context/);
  await w.update('test',data,{...only,compactAlert:false});
  assert.doesNotMatch(js,/"percent":89/);
  for (const off of [{compaction:false},{enabled:false}]) {
    await w.update('test',data,{...only,...off});
    assert.doesNotMatch(js,/compaction|events|tokens|percent|PRIVATE/);
  }
  const overflow={...before,tokens:104,percent:104};
  await w.update('test',{...data,context:overflow,paired:true},{...only,context:true,compaction:false});
  assert.match(js,/"paired":true/);
  assert.match(js,/"tokens":104,"capacity":100,"percent":104/);
  assert.doesNotMatch(js,/compaction|events|PRIVATE/);
  await w.updateSidebar([{id:'test',...data}],defaults);
  assert.doesNotMatch(js,/compaction|events|tokens|percent|PRIVATE/);
});

const noMain={...previousDefaults,context:false,usage:false,quota:false,speed:false,compaction:false,localStats:false};

test('model/cache has its own strict boolean, separate storage and no v1 key leakage',async t=>{
  const {dir,file,side}=await fixture(t);
  assert(defaults.modelCache && !extensionFields.includes('modelCache'));
  for (const modelCache of ['false',null,1,{},[]]) assert.throws(()=>checkedSettings({modelCache}),/SETTINGS_VALUE/);
  for (const modelCache of [true,false,true]) {
    const settings={...noMain,modelCache};
    await saveSettings(dir,settings);
    assert.deepEqual(await readSettings(dir),{settings});
    assert.equal(JSON.parse(await readFile(side)).modelCache,modelCache);
    const base=await readFile(file,'utf8');
    assert.doesNotMatch(base,/modelCache/);
    assert.deepEqual(Object.keys(JSON.parse(base)).sort(),['compactionOptions','extras','settings','speedOptions','version']);
  }
});

test('model/cache rejects misplaced keys, future or damaged side files and never overwrites either',async t=>{
  const {dir,file,side}=await fixture(t);
  await saveSettings(dir,defaults);
  const raw=await readFile(file,'utf8'), data=JSON.parse(raw);
  const extra=await readFile(side,'utf8'), slot=JSON.parse(extra);
  const check=async(base,text)=>{
    await writeFile(file,base);
    await writeFile(side,text);
    const result=await readSettings(dir);
    assert(result.blocked && !result.settings.enabled);
    await assert.rejects(saveSettings(dir,defaults),/SETTINGS_BLOCKED/);
    assert.equal(await readFile(file,'utf8'),base);
    assert.equal(await readFile(side,'utf8'),text);
  };
  for (const name of ['settings','extras','speedOptions','compactionOptions','modelCacheOptions']) {
    await check(JSON.stringify({...data,[name]:{...data[name],modelCache:true}}),extra);
  }
  for (const text of ['{','null','[]',' '.repeat(8193),...[{version:2},{modelCache:3},{future:false},
      {baseSha256:null},{baseSha256:'zzz'},{previous:[]},{previous:{modelCache:1,baseSha256:null}},
      {previous:{modelCache:false,baseSha256:slot.baseSha256}}].map(part=>JSON.stringify({...slot,...part}))]) {
    await check(raw,text);
  }
  await unlink(file);
  assert((await readSettings(dir)).blocked);
  await assert.rejects(saveSettings(dir,defaults),/SETTINGS_BLOCKED/);
});

test('rollback resave cannot revive analysis for sidebar-only or all-off, and preserves disabled analysis',async t=>{
  const {dir,file,side}=await fixture(t);
  for (const sidebar of [false,true]) {
    const settings={...noMain,sidebar,modelCache:true};
    await saveSettings(dir,settings);
    assert.deepEqual((await readSettings(dir)).settings,settings);
    const base=JSON.parse(await readFile(file));
    const legacy=JSON.stringify({version:1,...base},null,2)+'\n';
    const before=await readFile(side,'utf8');
    await writeFile(file,legacy);
    assert.deepEqual((await readSettings(dir)).settings,{...settings,modelCache:false});
    assert.equal(await readFile(side,'utf8'),before);
    assert.equal(await readFile(file,'utf8'),legacy);
    await unlink(side);
    assert.deepEqual((await readSettings(dir)).settings,{...settings,modelCache:false});
  }
  await saveSettings(dir,{...defaults,modelCache:false});
  await writeFile(file,JSON.stringify({version:1,settings:{context:true,usage:true,position:'left'}}));
  assert.deepEqual((await readSettings(dir)).settings,{...previousDefaults,modelCache:false,position:'left'});
});

test('a staged side file with the previous base still selects the last committed switch, retry succeeds',async t=>{
  const {dir,file,side,pricing}=await fixture(t);
  const first={...noMain,modelCache:false}, next={...defaults,modelCache:true};
  await saveSettings(dir,first);
  const firstBase=await readText(file), firstPrice=await readText(pricing);
  await saveSettings(dir,next);
  const staged=JSON.stringify({...JSON.parse(await readFile(side)),previous:{
    baseSha256:(await import('node:crypto')).createHash('sha256').update(firstBase).digest('hex'),
    modelCache:first.modelCache
  }});
  await writeFile(side,staged);
  await writeFile(pricing,firstPrice);
  await writeFile(file,firstBase);
  assert.deepEqual(await readSettings(dir),{settings:first});
  assert.equal(await readFile(side,'utf8'),staged);
  await saveSettings(dir,next);
  assert.deepEqual(await readSettings(dir),{settings:next});
  assert.deepEqual((await readdir(dir)).sort(),diskNames);
});

test('an old writer restoring the original bytes after commit cannot re-enable an explicit opt-out',async t=>{
  const {dir,file,side}=await fixture(t);
  const original=JSON.stringify({version:1,settings:{position:'left',usage:true}});
  await writeFile(file,original);
  assert.equal((await readSettings(dir)).settings.modelCache,true);
  await saveSettings(dir,{...defaults,modelCache:false});
  assert(!Object.hasOwn(JSON.parse(await readFile(side)),'previous'));
  await writeFile(file,original);
  assert.deepEqual((await readSettings(dir)).settings,{...previousDefaults,modelCache:false,position:'left'});
});

const digest=text=>createHash('sha256').update(text).digest('hex');
const readText=file=>readFile(file,'utf8');
const stage=(next,old)=>{
  const {version,...previous}=JSON.parse(old);
  return JSON.stringify({...JSON.parse(next),previous});
};

test('first-run currency follows the system locale, skips FX for USD and never replaces a saved choice',async t=>{
  for (const [locale,currency] of [['zh','CNY'],['zh-Hant-HK','CNY'],['zh-CN','CNY'],['en-US','USD'],['de-DE','USD']]) {
    const {dir,pricing}=await fixture(t);
    // Load a fresh settings module just as a new adapter process would.
    const hook=t.mock.method(Intl.DateTimeFormat.prototype,'resolvedOptions',()=>({locale}));
    let system;
    try {system=await import('../src/settings.mjs?system='+locale);}
    finally {hook.mock.restore();}
    const initial=await system.readSettings(dir);
    assert.equal(initial.settings.currency,currency);
    assert.equal(system.checkedSettings({}).currency,currency);
    const calls=[];
    const feed=new PriceFeed(null,{get:kind=>{calls.push(kind);throw Error('offline');}});
    await feed.refresh({currency:initial.settings.currency});
    assert.deepEqual(calls,currency==='CNY'?['price','fx']:['price']);
    assert.deepEqual(await readdir(dir),[]);
    const chosen=currency==='USD'?'CNY':'USD';
    const saved={...defaults,currency:chosen,priceUpdates:false};
    await saveSettings(dir,saved);
    const before=await readText(pricing);
    // Empty, never-configured amounts follow the new locale. The saved
    // report selection and any populated amount keep their original units.
    const loaded={...saved,budgetCurrency:currency,subFeeCurrency:currency};
    assert.deepEqual(await system.readSettings(dir),{settings:loaded});
    assert.equal(await readText(pricing),before);
    const {currency:omitted,priceUpdates:ignored,...legacy}=saved;
    await system.saveSettings(dir,{...legacy,position:'left'});
    assert.deepEqual(await system.readSettings(dir),{settings:{...saved,position:'left'}});
    const amounts={...saved,budgetAmount:'73',subFee:'0.05'};
    await saveSettings(dir,amounts);
    assert.deepEqual(await system.readSettings(dir),{settings:amounts});
  }
});

test('0.9.1 currency and public updates are independent of legacy slots and remain strict',async t=>{
  const {dir,file,pricing}=await fixture(t);
  assert.equal(VERSION,'0.29.0');
  assert.deepEqual(choices.currency,['CNY','USD']);
  assert(choices.currency.includes(defaults.currency));
  assert.equal(defaults.priceUpdates,true);
  for (const key of ['currency','priceUpdates']) assert(!extensionFields.includes(key));
  const others=diskNames.filter(name=>name!=='pricing-options.json').map(name=>join(dir,name));
  for (const currency of choices.currency) for (const priceUpdates of [true,false]) {
    const settings={...defaults,currency,priceUpdates,density:'compact',localStats:false};
    await saveSettings(dir,settings);
    assert.deepEqual(await readSettings(dir),{settings});
    const slot=JSON.parse(await readText(pricing));
    assert.deepEqual(slot,{version:1,baseSha256:digest(await readText(file)),currency,priceUpdates});
    assert.doesNotMatch((await Promise.all(others.map(readText))).join(''),/currency|priceUpdates/);
  }
  const base=await readText(file), raw=await readText(pricing), slot=JSON.parse(raw);
  const invalid=[{currency:'EUR'},{currency:'usd'},{currency:1},{currency:[]},{priceUpdates:'true'},{priceUpdates:null}];
  for (const patch of invalid) assert.throws(()=>checkedSettings(patch),/SETTINGS_VALUE/);
  for (const text of ['{',raw.replace('{','{"currency":"CNY",'),
    ...[...invalid,{version:2},{currency:undefined},{priceUpdates:undefined},{other:1},{previous:{}}]
      .map(patch=>JSON.stringify({...slot,...patch}))]) {
    await writeFile(pricing,text);
    assert((await readSettings(dir)).blocked);
    await assert.rejects(saveSettings(dir,defaults),/SETTINGS_BLOCKED/);
    assert.deepEqual(await Promise.all([file,pricing].map(readText)),[base,text]);
  }
  await writeFile(pricing,raw);
  for (const patch of [{currency:'CNY'},{priceUpdates:true}]) {
    const data=JSON.parse(base);
    Object.assign(data.settings,patch);
    await writeFile(file,JSON.stringify(data));
    assert((await readSettings(dir)).blocked);
  }
});

test('0.9.0 migration, interrupted pricing save, legacy resave and missing side file protect opt-out',async t=>{
  const {dir,file,pricing}=await fixture(t);
  const first={...previousDefaults,currency:'USD',priceUpdates:false};
  await saveSettings(dir,first);
  const oldBase=await readText(file), oldPrice=await readText(pricing);
  const legacy=JSON.stringify(JSON.parse(oldBase),null,3)+'\n\n\n';
  await writeFile(file,legacy);
  assert.deepEqual(await readSettings(dir),{settings:{...previousDefaults,priceUpdates:false}});
  await unlink(pricing);
  assert.deepEqual(await readSettings(dir),{settings:previousDefaults});
  assert.equal(await readText(file),legacy);
  await writeFile(file,oldBase);
  assert.equal((await readSettings(dir)).settings.priceUpdates,false);
  await writeFile(pricing,oldPrice);
  const next={...previousDefaults,style:'compact'};
  await saveSettings(dir,next); // Force a generation change to test legacy recovery.
  const newBase=await readText(file), {version,...previous}=JSON.parse(oldPrice);
  const staged=JSON.stringify({...JSON.parse(await readText(pricing)),previous});
  await writeFile(pricing,staged);
  for (const [base,settings] of [[oldBase,first],[newBase,next]]) {
    await writeFile(file,base);
    assert.deepEqual(await readSettings(dir),{settings});
    assert.equal(await readText(pricing),staged);
  }
});

test('0.9.0 appearance values round trip independently without changing the old schema',async t=>{
  const {dir,file,appearance}=await fixture(t);
  assert.equal(defaults.indicatorTone,'semantic');
  assert.equal(defaults.density,'standard');
  assert.deepEqual(choices.indicatorTone,['semantic','muted']);
  assert.deepEqual(choices.density,['standard','compact','comfortable']);
  for (const key of ['indicatorTone','density']) {
    assert(!extensionFields.includes(key));
    for (const value of [false,null,'',1,'unknown',{},['standard']])
      assert.throws(()=>checkedSettings({[key]:value}),/SETTINGS_VALUE/);
  }
  const other=diskNames.filter(name=>name!=='appearance.json').map(name=>join(dir,name));
  let previous;
  for (const indicatorTone of choices.indicatorTone) for (const density of choices.density) {
    const settings={...defaults,indicatorTone,density,speedMode:'history',localStats:false,quota:true};
    await saveSettings(dir,settings);
    const base=await readText(file), text=await readText(appearance);
    assert.deepEqual(await readSettings(dir),{settings});
    assert.deepEqual(JSON.parse(text),{version:1,baseSha256:digest(base),indicatorTone,density});
    assert(Buffer.byteLength(text)<=8192);
    assert.doesNotMatch((await Promise.all(other.map(readText))).join(''),/indicatorTone|density/);
    if(previous) assert.equal(previous,digest(base),'appearance must not rotate the base digest');
    previous=digest(base);
  }
  assert.deepEqual((await readdir(dir)).sort(),diskNames);
});

test('damaged or misplaced appearance preferences cannot trigger partial writes',async t=>{
  const {dir,file,appearance}=await fixture(t);
  await saveSettings(dir,defaults);
  const good=await readText(appearance), base=await readText(file);
  const slot=JSON.parse(good), data=JSON.parse(base);
  const snapshot=()=>Promise.all(diskNames.map(name=>readText(join(dir,name))));
  const blocked=async (badBase,badSlot)=>{
    await writeFile(file,badBase);
    await writeFile(appearance,badSlot);
    const before=await snapshot();
    const result=await readSettings(dir);
    assert(result.blocked && !result.settings.enabled);
    await assert.rejects(saveSettings(dir,defaults),/SETTINGS_BLOCKED/);
    assert.deepEqual(await snapshot(),before);
  };
  for (const raw of ['{','null','[]',' '.repeat(8193),good.replace('{','{"\\u0064ensity":"compact",'),
    ...[{version:2},{baseSha256:null},{baseSha256:'abc'},{indicatorTone:false},{density:undefined},
      {density:'narrow'},{extra:0},{previous:{}},{previous:{density:'compact',indicatorTone:'muted',baseSha256:slot.baseSha256}},
      {previous:{density:'standard',indicatorTone:'semantic',baseSha256:null,version:1}}]
      .map(part=>JSON.stringify({...slot,...part}))]) await blocked(base,raw);
  for (const group of ['settings','extras','speedOptions','compactionOptions','appearance']) {
    for (const key of ['indicatorTone','density']) {
      await blocked(JSON.stringify({...data,[group]:{...data[group],[key]:defaults[key]}}),good);
    }
  }
  await seedRetiredSlot(dir);
  for (const name of ['model-cache.json','insights.json','tasks.json']) {
    const path=join(dir,name), raw=await readText(path);
    await writeFile(path,JSON.stringify({...JSON.parse(raw),density:'standard'}));
    await blocked(base,good);
    await writeFile(path,raw);
  }
});

test('appearance selects the committed generation through interruption, rollback, and a missing slot',async t=>{
  const {dir,file,appearance,pricing}=await fixture(t);
  const first={...previousDefaults,indicatorTone:'muted',density:'compact'};
  const next={...previousDefaults,density:'comfortable',style:'compact'};
  await saveSettings(dir,first);
  const oldBase=await readText(file), oldPrice=await readText(pricing), oldStyle=await readText(appearance);
  await saveSettings(dir,next);
  const newBase=await readText(file);
  const staged=stage(await readText(appearance),oldStyle);
  await writeFile(appearance,staged);
  await writeFile(pricing,stage(await readText(pricing),oldPrice));
  for (const [base,settings] of [[oldBase,first],[newBase,next]]) {
    await writeFile(file,base);
    assert.deepEqual(await readSettings(dir),{settings});
    assert.equal(await readText(appearance),staged);
  }
  await saveSettings(dir,first);
  const standalone=await readText(appearance);
  assert(!Object.hasOwn(JSON.parse(standalone),'previous'));
  const data=JSON.parse(await readText(file));
  for (const indent of [3,4]) {
    const legacy=JSON.stringify(data,null,indent)+'\n\n';
    await writeFile(file,legacy);
    assert.notEqual(digest(legacy),JSON.parse(standalone).baseSha256);
    assert.deepEqual(await readSettings(dir),{settings:previousDefaults});
    assert.equal(await readText(appearance),standalone);
  }
  await unlink(appearance);
  assert.deepEqual(await readSettings(dir),{settings:previousDefaults});
  assert(!((await readdir(dir)).includes('appearance.json')));
  await saveSettings(dir,next);
  assert.deepEqual(await readSettings(dir),{settings:next});
});

test('history mode and local statistics use an independent versioned digest, old mode is retained', async t=>{
  const {dir,file,side,insights}=await fixture(t);
  assert.strictEqual(defaults.localStats,true);
  assert(!extensionFields.includes('localStats'));
  for (const localStats of [null,'true',1,{},[]]) assert.throws(()=>checkedSettings({localStats}),/SETTINGS_VALUE/);
  for(const fallback of ['last','dynamic']) {
    await saveSettings(dir,{...defaults,speedMode:fallback});
    for(const speedMode of ['history',fallback]) {
      const settings={...defaults,speedMode,localStats:speedMode==='history'};
      await saveSettings(dir,settings);
      const base=await readText(file), extra=await readText(insights), models=await readText(side);
      assert.deepEqual(await readSettings(dir),{settings});
      assert.deepEqual(JSON.parse(extra),{version:1,baseSha256:digest(base),speedMode:speedMode===fallback?null:speedMode,
        localStats:settings.localStats});
      assert.doesNotMatch(base+models,/localStats|history|request/);
      assert.equal(JSON.parse(base).speedOptions.speedMode,fallback);
      assert.equal(JSON.parse(models).baseSha256,digest(base));
      assert([base,extra,models].every(s=>Buffer.byteLength(s)<=8192));
    }
  }
});

test('old writer resaving even identical shared options clears advanced speed and cannot start a reader',async t=>{
  const {dir,file,side,insights}=await fixture(t);
  for (const sidebar of [true,false]) {
    const settings={...noMain,modelCache:false,localStats:true,speedMode:'history',sidebar};
    await saveSettings(dir,settings);
    assert.deepEqual(await readSettings(dir),{settings});
    const data=JSON.parse(await readText(file));
    const {settings:common,extras,speedOptions,compactionOptions}=data;
    const base=JSON.stringify({settings:common,extras,speedOptions,compactionOptions,version:1},null,2)+'\n';
    const old=await readText(insights);
    assert.notEqual(digest(base),JSON.parse(old).baseSha256);
    await writeFile(file,base);
    await writeFile(side,JSON.stringify({version:1,baseSha256:digest(base),modelCache:false}));
    assert.deepEqual((await readSettings(dir)).settings,{...settings,localStats:false,speedMode:'dynamic'});
    assert.equal(await readText(insights),old);
    assert.equal(await readText(file),base);
  }
});

test('a digest mismatch respects both legacy speed choice and an explicit local analysis opt-out',async t=>{
  const {dir,file,insights}=await fixture(t);
  await saveSettings(dir,{...defaults,speedMode:'request',localStats:false});
  const extra=await readText(insights);
  await writeFile(file,JSON.stringify({version:1,settings:{position:'left'},speedOptions:{speedMode:'last'}}));
  assert.deepEqual((await readSettings(dir)).settings,{...previousDefaults,speedMode:'last',localStats:false,position:'left'});
  assert.equal(await readText(insights),extra);
});

test('missing extension files degrade independently, never override a missing base',async t=>{
  const {dir,file,side,insights}=await fixture(t);
  const settings={...defaults,modelCache:false,localStats:false,speedMode:'history'};
  await saveSettings(dir,settings);
  const extra=await readText(insights);
  await unlink(insights);
  assert.deepEqual((await readSettings(dir)).settings,{...settings,speedMode:'dynamic'});
  await writeFile(insights,extra);
  await unlink(side);
  assert.deepEqual((await readSettings(dir)).settings,settings);
  await unlink(file);
  assert((await readSettings(dir)).blocked);
  await assert.rejects(saveSettings(dir,defaults),/SETTINGS_BLOCKED/);
  assert.equal(await readText(insights),extra);
});

test('damaged, future, duplicate or misplaced extension values block all three writes',async t=>{
  const {dir,file,side,insights}=await fixture(t);
  await saveSettings(dir,defaults);
  const base=await readText(file), extra=await readText(insights), models=await readText(side);
  const slot=JSON.parse(extra), data=JSON.parse(base);
  const check=async (badBase,badExtra)=>{
    await writeFile(file,badBase);
    await writeFile(insights,badExtra);
    const stored=await readSettings(dir);
    assert(stored.blocked && !stored.settings.enabled);
    await assert.rejects(saveSettings(dir,defaults),/SETTINGS_BLOCKED/);
    assert.deepEqual(await Promise.all([file,insights,side].map(readText)),[badBase,badExtra,models]);
  };
  for(const bad of ['{','null','[]',' '.repeat(8193),extra.replace('{','{"\\u0076ersion":2,'),
      ...[{version:2},{future:false},{baseSha256:'bad'},{baseSha256:null},{localStats:1},
        {speedMode:'dynamic'},{speedMode:'stream'},{previous:{}},{previous:{...slot}},
        {previous:{baseSha256:slot.baseSha256,speedMode:null,localStats:true}}]
        .map(patch=>JSON.stringify({...slot,...patch}))]) await check(base,bad);
  for(const group of ['settings','extras','speedOptions','compactionOptions','insights']) {
    await check(JSON.stringify({...data,[group]:{...data[group],localStats:true}}),extra);
  }
  for(const speedMode of ['request','history']) {
    await check(JSON.stringify({...data,speedOptions:{speedMode}}),extra);
    const {speedOptions,...rest}=data;
    await check(JSON.stringify({...rest,settings:{...rest.settings,speedMode}}),extra);
  }
});

test('each interrupted staging boundary selects one committed generation, including extension-only changes',async t=>{
  const {dir,file,side,insights,pricing}=await fixture(t);
  const first={...defaults,modelCache:false,localStats:false,speedMode:'dynamic',paceAlert:false};
  const next={...defaults,speedMode:'history'};
  await saveSettings(dir,first);
  const quota=join(dir,'quota-options.json');
  const [oldBase,oldSide,oldExtra,oldPrice,oldQuota]=await Promise.all([file,side,insights,pricing,quota].map(readText));
  await saveSettings(dir,next);
  const [newBase,newSide,newExtra,newPrice]=await Promise.all([file,side,insights,pricing].map(readText));
  assert.notEqual(digest(newBase),digest(oldBase));
  await writeFile(pricing,stage(newPrice,oldPrice));
  await writeFile(quota,stage(await readText(quota),oldQuota));
  const stagedSide=stage(newSide,oldSide), stagedExtra=stage(newExtra,oldExtra);
  for(const [base,model,stats,expected] of [
    [oldBase,stagedSide,oldExtra,first],[oldBase,oldSide,stagedExtra,first],
    [oldBase,stagedSide,stagedExtra,first],[newBase,stagedSide,stagedExtra,next],
    [newBase,newSide,stagedExtra,next],[newBase,stagedSide,newExtra,next]
  ]) {
    await Promise.all([writeFile(file,base),writeFile(side,model),writeFile(insights,stats)]);
    assert.deepEqual(await readSettings(dir),{settings:expected});
    assert.deepEqual(await Promise.all([file,side,insights].map(readText)),[base,model,stats]);
  }
  await saveSettings(dir,first);
  assert.deepEqual(await readSettings(dir),{settings:first});
  assert.deepEqual((await readdir(dir)).sort(),diskNames);
});

test('interrupted first save falls back to exact unsaved defaults without rewriting the pending files',async t=>{
  const {dir,file,side,insights}=await fixture(t);
  await saveSettings(dir,{...noMain,modelCache:false,speedMode:'history'});
  await seedRetiredSlot(dir);
  await unlink(file);
  for(const [path,previous] of [[side,{modelCache:true}],[insights,{localStats:true,speedMode:null}],
    [join(dir,'tasks.json'),{tasks:false,taskDone:false,taskFailed:false,taskApproval:false}],
    [join(dir,'appearance.json'),{indicatorTone:'semantic',density:'standard'}],
    [join(dir,'pricing-options.json'),{currency:defaults.currency,priceUpdates:true}],
    [join(dir,'quota-options.json'),{paceAlert:true,quotaHistory:true}],
    [join(dir,'overview-options.json'),{overviewPeriod:'7'}],
    [join(dir,'agent-options.json'),{includeAgents:true}]]) {
    const slot=JSON.parse(await readText(path));
    await writeFile(path,JSON.stringify({...slot,previous:{...previous,baseSha256:null}}));
    if(path===side) assert((await readSettings(dir)).blocked);
  }
  assert.deepEqual(await readSettings(dir),{settings:defaults});
  assert.deepEqual((await readdir(dir)).sort(),[...diskNames.filter(name=>name!=='settings.json'),'tasks.json']);
  await saveSettings(dir,{...defaults,speedMode:'request'});
  assert.deepEqual(await readSettings(dir),{settings:defaults});
});

async function seedRetiredSlot(dir) {
  const baseSha256=digest(await readText(join(dir,'settings.json')));
  await writeFile(join(dir,'tasks.json'),JSON.stringify({version:1,baseSha256,
    tasks:false,taskDone:false,taskFailed:false,taskApproval:false}));
}

const oldTasks={tasks:true,taskDone:true,taskFailed:true,taskApproval:true};
test('0.8.2 strips retired switches and rejects invalid values or organiser keys',()=>{
  assert.deepEqual(choices.speedMode,['dynamic','last','history']);
  assert.deepEqual(checkedSettings({...oldTasks,speedMode:'request',sidebarState:true}),defaults);
  for (const key of [...Object.keys(oldTasks),'sidebarState','sidebarMeter']) {
    for (const value of [1,null,'false',{}]) assert.throws(()=>checkedSettings({[key]:value}),/SETTINGS_VALUE/);
  }
  for (const key of Object.keys(oldTasks)) assert(!Object.hasOwn(defaults,key));
  for (const key of ['sessions','starred','group','bucket','taskRemovals','taskReset','expiresAt']) {
    assert.throws(()=>checkedSettings({[key]:true}),/SETTINGS_FIELD/);
  }
});

test('0.8.1 request, followed tasks and event-only hints migrate without writing or granting a reader',async t=>{
  const {dir,file,side,insights}=await fixture(t);
  const taskFile=join(dir,'tasks.json');
  const paths=[file,side,insights,taskFile];
  const preserved={...defaults,quota:true,lowAlert:true,style:'compact',usage:false,
    modelCache:false,localStats:false,sidebar:false,sidebarModel:false,paceAlert:false,palette:'violet'};
  await saveSettings(dir,{...preserved,speedMode:'last'});
  const old=JSON.parse(await readText(file));
  Object.assign(old.settings,{sidebar:true,sidebarState:true,sidebarModel:false});
  const base=JSON.stringify(old,null,3)+'\n\n', baseSha256=digest(base);
  const slot=part=>JSON.stringify({version:1,baseSha256,...part})+'\n';
  const legacy=[base,slot({modelCache:false}),slot({speedMode:'request',localStats:false}),slot(oldTasks)];
  await Promise.all(legacy.map((raw,i)=>writeFile(paths[i],raw)));
  assert.deepEqual(await readSettings(dir),{settings:preserved});
  assert.deepEqual(await Promise.all(paths.map(readText)),legacy);
  const fixed={...preserved,sidebarModel:true,sidebar:true};
  await saveSettings(dir,{...fixed,...oldTasks,speedMode:'request',sidebarState:true});
  assert.deepEqual(await readSettings(dir),{settings:fixed});
  const saved=await readText(file);
  assert.equal(JSON.parse(saved).settings.sidebarState,false);
  assert.equal(JSON.parse(saved).speedOptions.speedMode,'dynamic');
  assert.equal(JSON.parse(await readText(insights)).speedMode,null);
  assert.deepEqual(JSON.parse(await readText(taskFile)),{version:1,baseSha256:digest(saved),
    tasks:false,taskDone:false,taskFailed:false,taskApproval:false});
});

test('legacy side files remain validated, including interrupted generations and stale request overrides',async t=>{
  const {dir,file,side,insights}=await fixture(t);
  const taskFile=join(dir,'tasks.json');
  await saveSettings(dir,{...defaults,speedMode:'last',sidebar:true});
  await seedRetiredSlot(dir);
  const raw=await readText(file), task=JSON.parse(await readText(taskFile));
  const stats=JSON.parse(await readText(insights));
  const stale={...stats,baseSha256:'a'.repeat(64),speedMode:'request'};
  await writeFile(insights,JSON.stringify(stale));
  assert.equal((await readSettings(dir)).settings.speedMode,'last');
  const previous={baseSha256:digest(raw),localStats:false,speedMode:'request'};
  await writeFile(insights,JSON.stringify({...stale,previous}));
  await writeFile(taskFile,JSON.stringify({...task,baseSha256:stale.baseSha256,previous:{baseSha256:digest(raw),...oldTasks}}));
  assert.deepEqual(await readSettings(dir),{settings:{...defaults,sidebar:true,localStats:false}});
  const other=await Promise.all([file,side,insights].map(readText));
  for (const bad of ['{',JSON.stringify({...task,taskDone:1}),JSON.stringify({...task,version:2}),
    JSON.stringify({...task,bucket:'later'}),JSON.stringify(task).replace('{','{"tasks":true,')]) {
    await writeFile(taskFile,bad);
    assert((await readSettings(dir)).blocked);
    await assert.rejects(saveSettings(dir,defaults),/SETTINGS_BLOCKED/);
    assert.deepEqual(await Promise.all([file,side,insights].map(readText)),other);
    assert.equal(await readText(taskFile),bad);
  }
});

test('only one sidebar model hint may cross the bridge, even for stale event or batch settings',async()=>{
  const w=new IsolatedWidget(null);
  let result;
  w.evaluate=async expression=>{result=JSON.parse('['+expression.split('?.sidebar(')[1].slice(0,-1)+']');return true;};
  const row={id:'fixture',model:'unit',effort:'high',modelAt:'2026-12-12T03:00:00Z'};
  const legacy={...row,state:'PRIVATE',stateAt:'PRIVATE'};
  const opts={...defaults,sidebar:true,sidebarState:true};
  await w.updateSidebar([legacy],opts,3);
  assert.deepEqual(result,[[row],3]);
  const context={contextTokens:348,contextCapacity:400,contextPct:87,running:true};
  await w.updateSidebar([{...legacy,...context}],opts,3);
  assert.deepEqual(result,[[{...row,...context}],3]);
  await w.updateSidebar([{...legacy,...context}],{...opts,context:false},3);
  assert.deepEqual(result,[[row],3]);
  await w.updateSidebar([{...legacy,...context}],{...opts,sidebarContext:false},3);
  assert.deepEqual(result,[[row],3]);
  for(const change of [{contextPct:'PRIVATE'},{contextTokens:'PRIVATE'},{contextCapacity:0},{contextPct:90}]) {
    await w.updateSidebar([{...legacy,...context,...change,running:'PRIVATE'}],opts,3);
    assert.deepEqual(result,[[row],3]);
  }
  await w.updateSidebar([legacy,legacy],opts,4);
  assert.deepEqual(result,[[],4]);
  await w.updateSidebar([legacy],{...opts,sidebarModel:false},5);
  assert.deepEqual(result,[[],5]);
  await w.updateSidebar([{id:row.id,model:'private message',effort:'user-secret',modelAt:'/private/path'}],opts,6,9);
  assert.deepEqual(result,[[{id:row.id,model:null,effort:null,modelAt:null}],6,9]);
  await w.updateSidebar([{...legacy,id:'/private/path'}],opts,7);
  assert.deepEqual(result,[[],7]);
});

test('stats projection carries aggregate coverage once, model comparisons omit retired secondary totals',async()=>{
  const w=new IsolatedWidget(null);
  let result;
  w.evaluate=async expression=>{result=JSON.parse('['+expression.split('?.update(')[1].slice(0,-1)+']')[1];return true;};
  const fields={total:22,write:null,missing:1,zero:0,unknownModel:3,unknownEffort:4};
  const sample={...fields,count:4,raw:'PRIVATE'};
  const localStats={models:[],efforts:[],total:sample,periods:[sample],groups:[sample]};
  const modelCache={all:sample,latest:sample,groups:[sample],omitted:12,settings:[],changes:[]};
  await w.update('fixture',{localStats,modelCache});
  for (const [key,value] of Object.entries(fields)) {
    assert.equal(result.localStats.total[key],value);
    for (const row of [...result.localStats.periods,...result.localStats.groups]) assert(!Object.hasOwn(row,key));
  }
  for (const key of ['all','groups','omitted','latest']) assert(!Object.hasOwn(result.modelCache,key));
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
});
