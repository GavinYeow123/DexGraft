import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

// The disposable browser fixture owns this DOM. The widget runs in its normal isolated world.
function setup() {
  const composer=document.querySelector('main > section[data-above-composer-conversation-id]');
  const add=(parent,tag,attrs={})=>{
    const node=document.createElement(tag);
    for(const [name,value] of Object.entries(attrs))node.setAttribute(name,value);
    parent.append(node);
    return node;
  };
  const host=document.createElement('div');
  host.dataset.appShellActivePage='true';
  composer.before(host);
  const scope=add(add(host,'div',{'data-request-input-activity-root':''}),'div',{'data-app-action-timeline-scroll':''});
  const turn=add(scope,'div',{'data-turn-key':'demo'});
  const foot=add(scope,'div',{'data-thread-scroll-footer':''});
  const owner=add(foot,'div',{'data-codex-composer-root':''});
  owner.append(composer);
  add(owner,'button',{'aria-label':'停止',type:'button'}).textContent='停止';
  let leaf,glow,base,copy,text,height,retired;
  function row(kind='activity',title='正在思考',caption=false) {
    retired=leaf;
    turn.replaceChildren();
    const parent=kind==='message'?add(turn,'div',{'data-message-id':'text'}):
      kind==='approval'?add(turn,'div',{'data-codex-approval-surface':''}):turn;
    let line;
    if (kind==='opening') {
      line=add(parent,'span',{'data-response-starting':'',role:'status',class:'select-none'});
    } else {
      const transcript=add(parent,'div',{'data-turn-transcript':'live'});
      const surface=kind==='disclosure'?
        add(add(transcript,'div',{'data-turn-section':'open'}),'button',{'data-turn-disclosure-button':'','aria-expanded':'false',type:'button'}):
        add(add(transcript,'div',{'data-turn-response':'label'}),'div',{'data-live-response-surface':''});
      const status=add(surface,'span',{'data-shimmer-visibility-root':'',role:'status',class:'select-none'});
      add(status,'span',{'data-activity-icon-slot':''});
      line=add(status,'span',{'data-activity-text-slot':''});
    }
    const viewport=add(line,'span',caption?{'data-activity-title':''}:{});
    leaf=add(caption?add(viewport,'span'):viewport,'span',caption?{}:{class:'truncate'});
    leaf.style.cssText='position:relative;display:inline-block;vertical-align:top;font:500 14px/22px system-ui;white-space:nowrap';
    leaf.append(base=document.createTextNode(title));
    const mask=add(leaf,'span',{'aria-hidden':'true'});
    mask.style.cssText='position:absolute;inset:0;overflow:hidden';
    glow=add(mask,'span');
    glow.style.display='block';
    glow.append(copy=document.createTextNode(title));
    text=title;
    height=leaf.getBoundingClientRect().height;
    return true;
  }
  window.ptThinking={
    row,
    change(title){base.data=copy.data=text=title;return true;},
    read(){
      const key='data-dg-thinking';
      return {word:leaf.getAttribute(key),highlight:glow.getAttribute(key),count:document.querySelectorAll('['+key+']').length,
        clean:!retired?.hasAttribute(key)&&!retired?.querySelector('['+key+']'),
        intact:leaf.firstChild===base&&glow.firstChild===copy&&base.data===text&&copy.data===text,
        sameHeight:Math.abs(height-leaf.getBoundingClientRect().height)<.5};
    },
    restore(){
      host.replaceWith(composer);
      document.getElementById('pt-test-rail')?.remove();
      delete window.ptThinking;
    }
  };
  return row();
}

export async function checkThinking({widget,conn,page,click,ok,panel,A,full}) {
  const control=s=>panel+'.querySelector('+JSON.stringify(s)+')';
  const toggle='input[name=playfulThinking]',language='select[name=thinkingLanguage]',interval='select[name=thinkingInterval]';
  const open=async()=>{
    await click.settings();
    await click('[data-module=thinking]');
    assert(await page(control(toggle)+'.checkVisibility()'));
  };
  const choose=async(selector,value)=>{
    const index=await page('[...'+control(selector)+'.options].findIndex(o=>o.value==='+JSON.stringify(value)+')');
    assert(index>=0,selector+' missing '+value);
    await click(selector);
    const key=async(key,code)=>{
      for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:code});
    };
    await key('Home',36);
    for(let i=0;i<index;i++)await key('ArrowDown',40);
    await key('Enter',13);
    assert.equal(await page(control(selector)+'.value'),value);
  };
  // No pulse in this wait. The local observer must handle text updates and row replacement itself.
  async function expect(label,lang,previous) {
    let r;
    for(let i=0;i<35;i++) {
      r=await page('ptThinking.read()');
      const matches=lang==='en'?/^[A-Za-z]/.test(r?.word||''):lang==='zh'?/^正在/.test(r?.word||''):r?.word===null;
      if(matches && r?.count===(lang?2:0) && r.word===r.highlight && r.intact && r.clean && r.sameHeight &&
         (!previous || r.word!==previous)) return r.word;
      await delay(20);
    }
    assert.fail(label+' '+JSON.stringify(r));
  }
  const row=async(...args)=>assert(await page('ptThinking.row(...'+JSON.stringify(args)+')'));
  const change=async title=>assert(await page('ptThinking.change('+JSON.stringify(title)+')'));
  try {
    await conn.send('Emulation.setDeviceMetricsOverride',{width:1080,height:850,deviceScaleFactor:1,mobile:false});
    assert(await page('('+setup.toString()+')()'));
    assert(await widget.mount());
    const start=await widget.pulse();
    assert(start.mounted && start.id===A && start.kind==='composer');
    assert.equal(start.settings.playfulThinking,true);
    await expect('Chinese by default','zh');
    await change('Thinking');
    await expect('automatic English','en');
    await change('正在思考');
    await expect('automatic Chinese','zh');
    await open();
    assert.equal(await page(control(toggle)+'.checked'),true);
    assert.equal(await page(control(language)+'.value'),'auto');
    assert.equal(await page(control(interval)+'.value'),'4');
    await click(toggle);
    assert.equal((await widget.pulse()).settings.playfulThinking,false);
    await click('.hub-dismiss');
    await expect('opt-out restores native text');
    await open();
    await click(toggle);
    assert.deepEqual(await page('[...'+control(interval)+'.options].map(o=>o.value)'),Array.from({length:14},(_,i)=>String(i+2)));
    await choose(language,'en');
    await choose(interval,'2');
    await click('.hub-dismiss');
    const enabled=await widget.pulse();
    assert(enabled.settings.playfulThinking && enabled.settings.thinkingLanguage==='en' && enabled.settings.thinkingInterval==='2');
    assert.equal(enabled.epoch,start.epoch,'decorative changes must not reset statistics');
    const first=await expect('English override on Chinese Thinking','en');
    if(full) {
      await delay(2040);
      await expect('2-second rotation without a repeat','en',first);
    }
    ok('Thinking settings default on, trusted toggle, language and interval controls');
    for(const title of ['检查布局','Working','处理中，已用时 3 秒','正在等待你的回答','Thinking about layout']) {
      await change(title);
      await expect('native '+title);
    }
    await change('正在思考');
    await expect('same text nodes resume','en');
    await row('disclosure','Thinking');
    await expect('collapsible activity','en');
    await row('opening','正在思考');
    await expect('opening status without a live surface','en');
    await row('message','正在思考');
    await expect('message is never touched');
    await row('approval','Thinking');
    await expect('approval is never touched');
    ok('Thinking follows native text, disclosure and opening rows without touching messages, timers or approvals');
    await row('activity','正在思考',true);
    await expect('wrapped native activity','en');
    await change('Running a command');
    await expect('wrapped tool activity');
    await change('Thinking');
    await expect('wrapped activity resumes','en');
    const status='document.querySelector("[data-live-response-surface] [data-shimmer-visibility-root]")';
    await page(status+'.classList.remove("select-none")');
    await expect('a tool caption cannot opt in by title alone');
    await page(status+'.classList.add("select-none")');
    await expect('native thinking row restored','en');
    const title='document.querySelector("[data-activity-text-slot] > span")';
    await page(title+'.removeAttribute("data-activity-title")');
    await expect('an unmarked wrapper is not a native title');
    await page(title+'.setAttribute("data-activity-title","")');
    await expect('native marker restored','en');
    await row('disclosure','Thinking',true);
    const caption=title+'.firstElementChild';
    await page(caption+'.insertAdjacentHTML("beforeend",\'<span aria-hidden="true"><svg></svg></span>\')');
    await expect('wrapped disclosure with a swept chevron','en');
    await page(caption+'.lastElementChild.removeAttribute("aria-hidden")');
    await expect('ambiguous caption');
    await page(caption+'.lastElementChild.remove()');
    await expect('unambiguous disclosure','en');
    await page(caption+'.firstElementChild.lastElementChild.remove()');
    const plain=await page('ptThinking.read()');
    assert.match(plain.word,/^[A-Za-z]/);
    assert.equal(plain.count,1);
    assert.equal(plain.highlight,null);
    assert(plain.intact && plain.clean && plain.sameHeight);
    await row('approval','Thinking',true);
    await expect('wrapped approval');
    ok('Thinking supports native captions with or without a sweep and skips tools, approvals and ambiguous labels');
    await row('activity','Thinking');
    const unchanged=await expect('idle re-renders','en');
    await page('(()=>{for(let i=0;i<30;i++)window.dispatchEvent(new Event("resize"))})()');
    assert.equal(await expect('resize keeps phrase','en'),unchanged);
    for (const [selector,attr] of [['[data-turn-key]','data-message-id'],['[data-turn-key]','data-activity-outgoing'],
      ['[data-thread-scroll-footer]','data-request-input-dismiss'],['button[aria-label="停止"]','hidden']]) {
      const target='document.querySelector('+JSON.stringify(selector)+')';
      await page(target+'.setAttribute('+JSON.stringify(attr)+',"")');
      await expect('blocked '+attr);
      await page(target+'.removeAttribute('+JSON.stringify(attr)+')');
      await expect('resumed after '+attr,'en');
    }
    await page('(()=>{const modal=document.createElement("div");modal.id="outside-dialog";modal.role="alertdialog";modal.textContent="Confirm";document.body.append(modal)})()');
    await expect('external modal');
    await page('document.getElementById("outside-dialog").remove()');
    await expect('modal closed','en');
    await page('(()=>{const e=document.querySelector("[data-turn-response]"),s=e.cloneNode(true);s.id="other-row";for(const n of s.querySelectorAll("[data-dg-thinking]"))n.removeAttribute("data-dg-thinking");s.querySelector(".truncate").firstChild.data="Progress";e.before(s)})()');
    await expect('other activity before');
    await page('document.querySelector("[data-turn-transcript]").append(document.getElementById("other-row"))');
    await expect('other activity after');
    await page('document.getElementById("other-row").remove()');
    await expect('single status again','en');
    ok('Thinking visibility tracks modals, native controls, attribute changes, duplicate rows and resize');
    await open();
    await choose(language,'zh');
    await click('.pt-advanced:not([hidden]) summary');
    const field=control('[name=thinkingCustom]'),counter=control('.dg-word-counter');
    assert.equal(await page(field+'.getAttribute("aria-describedby")'),'pt-thinking-help dg-word-count');
    assert.equal(await page(control('#pt-thinking-help')+'.innerText'),'每行最多 48 字符');
    assert.match(await page(counter+'.innerText'),/0 \/ 32 行 · 0 \/ 600 字符/);
    const before=await widget.pulse();
    for (const [text,error] of [[Array(33).fill('行').join('\n'),/超过 32 行/],
      [('字'.repeat(48)+'\n').repeat(12)+'字'.repeat(13),/超过 600 字符/],
      ['第一行\n'+'字'.repeat(49),/第 2 行超过 48 字符/]]) {
      await page(field+'.select()');
      await conn.send('Input.insertText',{text});
      assert.match(await page(counter+'.textContent'),error);
      assert.equal(await page(field+'.getAttribute("aria-invalid")'),'true');
      await click('.dg-thinking-preview button');
      await click('[data-module=display]');
      await click('[data-module=thinking]');
      assert.equal(await page(field+'.value'),text);
      assert.match(await page(counter+'.textContent'),error);
      const after=await widget.pulse();
      assert.equal(after.dirty,before.dirty);
      assert.equal(after.settings.thinkingCustom,before.settings.thinkingCustom);
      assert.equal(await page(control('.dg-word-restore')+'.innerText'),'还原已保存');
      await page(control('.dg-word-restore')+'.click()');
      assert.equal(await page(field+'.value'),text);
    }
    await click('.dg-word-restore');
    assert.equal(await page(field+'.value'),before.settings.thinkingCustom);
    assert.equal(await page(field+'.hasAttribute("aria-invalid")'),false);
    await page(field+'.select()');
    await conn.send('Input.insertText',{text:'字'.repeat(49)});
    await click('.dg-thinking-preview button');
    await page(field+'.select()');
    await conn.send('Input.insertText',{text:'正在收养一个黑洞'});
    assert.equal(await page(field+'.hasAttribute("aria-invalid")'),false);
    assert.match(await page(counter+'.textContent'),/1 \/ 32 行 · 8 \/ 600 字符/);
    assert.match(await page(control('.dg-bank-summary')+'.innerText'),/追加后 65 条.*仅自定义 1 条.*离开编辑框时保存/);
    ok('Thinking retains invalid phrases on blur and sync, rejects synthetic restore and accepts a correction');
    const beforeEscape=await widget.pulse();
    await page(field+'.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,composed:true}))');
    assert((await widget.pulse()).panelOpen);
    assert.equal((await widget.pulse()).dirty,beforeEscape.dirty);
    for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    const closed=await widget.pulse();
    assert(!closed.panelOpen && closed.dirty>beforeEscape.dirty);
    assert.equal(closed.settings.thinkingCustom,'正在收养一个黑洞');
    await open();
    if(!await page(field+'.checkVisibility()'))await click('.pt-advanced:not([hidden]) summary');
    assert.equal(await page(field+'.value'),closed.settings.thinkingCustom);
    ok('trusted Escape saves a valid thinking draft before closing, synthetic Escape cannot commit it');
    await choose('[name=thinkingMode]','replace');
    assert.equal((await widget.pulse()).settings.thinkingCustom,'正在收养一个黑洞');
    await click('.hub-dismiss');
    assert.equal(await expect('custom only','zh'),'正在收养一个黑洞');
    await change('正在检查依赖');
    await expect('custom stops even without a rotation timer');
    await change('正在思考');
    assert.equal(await expect('custom returns','zh'),'正在收养一个黑洞');
    await open();
    await click(toggle);
    assert.equal((await widget.pulse()).settings.playfulThinking,false);
    for(const sel of [language,interval,'.dg-thinking-preview','#dg-thinking-words']){
      assert(!await page(control(sel)+'.checkVisibility()'),sel);
    }
    await click('.pt-search input');
    await conn.send('Input.insertText',{text:'自定义词库'});
    for(const type of ['keyDown','keyUp'])await conn.send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    assert(await page(control(toggle)+'.matches(":focus")'));
    await click('.pt-search-clear');
    await click('.pt-sec-reset');
    assert.equal((await widget.pulse()).settings.thinkingCustom,closed.settings.thinkingCustom);
    assert(await page(control('.dg-cancel-reset')+'.checkVisibility()'));
    await click('.pt-sec-reset');
    const reset=await widget.pulse();
    assert(reset.settings.playfulThinking && reset.settings.thinkingCustom==='' && reset.settings.thinkingLanguage==='auto');
    assert.equal(await page(control(toggle)+'.checked'),true);
    await choose(language,'zh');
    await click('.hub-dismiss');
    await expect('Chinese override on English Thinking','zh');
    assert(await widget.mount());
    const next=await widget.pulse();
    assert(next.generation===start.generation+1 && next.id===A && next.settings.playfulThinking);
    await expect('single pair after hot reload','zh');
    await open();
    await click(toggle);
    await click('.hub-dismiss');
    await expect('native display restored on disable');
    await change('正在思考');
    await expect('disabled remains inactive');
    assert(await widget.remove());
    await expect('no stale decorations after removal');
    ok('Thinking hot reload retains settings, and disable restores both native text layers');
  } finally {
    await widget.remove();
    await page('window.ptThinking?.restore()');
    await conn.send('Emulation.clearDeviceMetricsOverride');
  }
}
