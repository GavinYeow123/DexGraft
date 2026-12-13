// Run only the widget's locator against synthetic, local DOMs. No CDP or user profile.
import assert from 'node:assert/strict';
import test from 'node:test';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {existsSync} from 'node:fs';
import {mkdtemp,readFile,realpath,writeFile,rm} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';

function cases() {
  const item=key=>'<button data-settings-panel-slug="'+key+'">Item</button>';
  const pair=item('general')+item('appearance');
  const editor='<form data-composer><textarea></textarea></form>';
  const direct='<section id="direct">'+pair+'</section>';
  const nested='<div>'+item('general')+'</div><div>'+item('appearance')+'</div>';
  // Each expectation starts with a working composer, except the final two cases.
  const check=(name,html,id='',blocked=false)=>{
    document.body.innerHTML=editor+html;
    const before=document.body.innerHTML;
    const next=locate();
    const expected=blocked?undefined:id?'settings':'composer';
    const target=blocked?undefined:id?document.getElementById(id):document.querySelector('form');
    if (next.kind!==expected || next.anchor!==target || id && next.id!==null ||
        document.body.innerHTML!==before) throw Error(name);
  };
  check('labelled Chinese navigation','<nav id="zh" aria-label="设置"></nav>','zh');
  check('labelled English navigation','<div id="en" role="navigation" aria-label="SETTINGS"></div>','en');
  check('explicit marker','<div id="named" data-settings-navigation></div>','named');
  check('settings dialog','<section role="dialog" aria-label="Settings"><nav id="panel"></nav></section>','panel');
  check('sibling compatibility',direct,'direct');
  check('nested native rows in a rail','<aside id="rail">'+nested+'</aside>','rail');
  check('nested semantic rails','<aside><div id="tabs" role="tablist">'+nested+'</div></aside>','tabs');
  check('hidden duplicate','<div hidden>'+direct+'</div><div id="live">'+pair+'</div>','live');
  check('inert duplicate','<div inert>'+pair+'</div>'+direct,'direct');
  check('transparent duplicate','<div style="opacity:0">'+pair+'</div>'+direct,'direct');
  check('incomplete list','<section>'+item('general')+'</section>');
  check('empty key','<section>'+pair+item(' ')+'</section>');
  check('duplicate key','<nav aria-label="设置">'+pair+item('general ')+'</nav>');
  check('sibling rails','<div><nav>'+item('a')+'</nav><aside>'+item('b')+'</aside></div>');
  check('partial ownership','<aside>'+pair+'</aside>'+item('other'));
  check('split wrappers','<div>'+nested+'</div>');
  check('different lists','<div>'+direct+'<div>'+item('x')+item('y')+'</div></div>');
  check('broad layout root','<main>'+pair+'</main>');
  check('application wrapper','<div id="root">'+pair+'</div>');
  check('interactive parent','<div role="button">'+direct+'</div>');
  check('hidden interactive marker','<div hidden data-settings-navigation></div>');
  check('message navigation label','<article data-message-id><nav aria-label="Settings"></nav></article>');
  check('turn slug list','<article data-turn-key>'+direct+'</article>');
  check('editor content','<div contenteditable="plaintext-only">'+direct+'</div>');
  check('editor descendant','<nav>'+pair+'<textarea readonly></textarea></nav>');
  check('editor region','<div data-codex-composer-root>'+direct+'</div>');
  check('marker conflicts with rows','<div data-settings-navigation></div>'+direct);
  check('two labelled areas','<nav aria-label="Settings"></nav><nav aria-label="设置"></nav>','',true);
  check('unknown modal','<section role="dialog" aria-modal="true"></section>','',true);
}

test('settings ownership and composer fallback, including hidden, conflicting and untrusted roots',async()=>{
  const browser=['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  assert(browser,'An isolated Chrome or Edge is required');
  const raw=await readFile(new URL('../src/widget.js',import.meta.url),'utf8');
  const start=raw.indexOf('const HOST='), end=raw.indexOf('const host=document.createElement(');
  assert(start>0 && end>start,'Cannot isolate widget locator');
  const base=await realpath(tmpdir());
  const dir=await mkdtemp(join(base,'dexgraft-navigation-'));
  try {
    const page=join(dir,'fixture.html');
    await writeFile(page,'<!doctype html><meta charset="utf-8"><body><script>try{'+
      raw.slice(start,end)+'\n('+cases.toString()+')();document.body.textContent="PASS";'+
      '}catch(e){document.body.textContent=e.message}</script>');
    const result=await promisify(execFile)(browser,['--headless=new','--disable-extensions',
      '--no-default-browser-check','--disable-sync','--no-first-run','--disable-component-update',
      '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--disable-gpu',
      '--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(page).href],
      {windowsHide:true,timeout:30000});
    assert.equal(result.stdout.match(/<body>([^<]*)<\/body>/)?.[1],'PASS');
  } finally {
    if (dirname(await realpath(dir))===base) await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150});
  }
});
