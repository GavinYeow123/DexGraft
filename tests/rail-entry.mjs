// node --test tests/rail-entry.mjs — one synthetic page, no debugging endpoint.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile,writeFile,mkdtemp,rm,realpath} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';

function checkFixture() {
  let clicks=0;
  const rail=createRailEntry(()=>clicks++);
  const one=()=>document.querySelectorAll('[data-pt-rail-entry]').length;
  const expect=(valid,name)=>{ if (!valid) throw Error(name); };
  let nav=document.querySelector('nav');
  const more=()=>nav.querySelector('button[data-state]');
  function metrics(button) {
    const rect=button.getBoundingClientRect();
    const icon=button.querySelector('svg').getBoundingClientRect();
    const label=button.querySelector('.text-fade-truncate');
    const text=label.getBoundingClientRect();
    const css=getComputedStyle(label);
    return {width:rect.width,height:rect.height,iconLeft:icon.left,iconTop:icon.top-rect.top,
      iconWidth:icon.width,iconHeight:icon.height,textLeft:text.left,textTop:text.top-rect.top,
      font:css.fontFamily,size:css.fontSize,weight:css.fontWeight,lineHeight:css.lineHeight,color:css.color,
      iconColor:getComputedStyle(button.querySelector('svg')).color};
  }
  function checkLayout(name) {
    const entry=rail.button(), native=more();
    const expected=metrics(native), actual=metrics(entry);
    for (const key of Object.keys(expected)) {
      expect(actual[key]===expected[key],name+' '+key+' expected '+expected[key]+', got '+actual[key]);
    }
    const distance=el=>el.getBoundingClientRect().top-el.previousElementSibling.getBoundingClientRect().top;
    expect(distance(entry)===distance(native),name+' row spacing');
    return actual;
  }
  rail.sync();
  const original=rail.button();
  expect(one()===1 && more().nextElementSibling===original,'next sibling without composer');
  expect(original.querySelector('svg') && original.textContent==='DexGraft','label and icon');
  const normal=checkLayout('native geometry and typography');
  nav.classList.add('compact');
  const compact=checkLayout('live theme and density change');
  expect(['height','iconWidth','textLeft','size','color'].every(key=>normal[key]!==compact[key]),
    'fixture exercises variable styles');
  nav.classList.remove('compact');
  const gap=button=>{
    const [icon,text]=button.firstElementChild.children;
    return text.getBoundingClientRect().left-icon.getBoundingClientRect().right;
  };
  for (const [spacing,expected] of [['0px',8],['5px',5],['normal',8],['12px',12]]) {
    nav.style.setProperty('--spacing-nav-row-content',spacing);
    rail.sync();
    const actual=gap(original);
    expect(actual===expected,spacing+' navigation spacing expected '+expected+', got '+actual);
    expect(gap(more())===(parseFloat(spacing)||0),'keep native gap unchanged');
  }
  nav.style.removeProperty('--spacing-nav-row-content');
  rail.sync();
  checkLayout('native spacing restored');
  expect(!original.matches('[data-state],[data-sidebar-destination],[data-sidebar-cycle-item],[aria-controls]'),'no action reuse');
  expect(original.querySelectorAll('svg path[fill=currentColor]').length===2 &&
    original.title.includes('用量概览'),'brand and title');
  rail.badge(true);
  const tag=original.querySelector('[data-pt-release-dot]');
  expect(original.title.includes('有新版本') && original.getAttribute('aria-label').includes('有新版本'),'update title');
  expect(tag?.textContent==='有更新' && tag.getAttribute('aria-hidden')==='true','update label');
  const badgeFits=()=>{
    const box=tag.getBoundingClientRect(),row=original.getBoundingClientRect();
    const name=original.querySelector('.text-fade-truncate');
    return box.left>=name.getBoundingClientRect().right && box.right<=row.right &&
      box.top>=row.top && box.bottom<=row.bottom && name.scrollWidth<=name.clientWidth;
  };
  expect(badgeFits() && tag.getBoundingClientRect().width>30,'label fits next to product name');
  checkLayout('update badge');
  nav.classList.add('compact');
  checkLayout('update badge, compact theme');
  expect(badgeFits() && getComputedStyle(tag).color===compact.color,'badge follows native text color');
  nav.classList.remove('compact');
  nav.style.width='128px';
  rail.sync();
  expect(badgeFits() && tag.getBoundingClientRect().width===7,'compact indicator on a narrow rail');
  nav.style.width='';
  rail.sync();
  rail.badge(true);
  expect(tag.getBoundingClientRect().width>30 && original.querySelectorAll('[data-pt-release-dot]').length===1,
    'resize restores a single update label');
  rail.badge(false);
  expect(!tag.isConnected && original.getAttribute('aria-label')==='DexGraft','restore normal rail');
  const normalClasses=more().className, rowClasses=more().firstElementChild.className;
  more().classList.add('active','selected','open','bg-token-selected','foo','p-2','hover:bg-blue',
    'text-emphasis','data-[state=open]:bg-secondary-ghost-hover','h-[99px]','px-[50px]');
  more().firstElementChild.classList.add('bg-token-active','text-token-active');
  more().dataset.state='open';
  rail.sync();
  expect(original.className===normalClasses+' p-2' && original.firstElementChild.className===rowClasses,
    'keep native layout, default text, hover and focus without menu state or arbitrary styles');
  original.click();
  expect(!clicks,'untrusted click rejected');
  for(let i=0;i<20;i++) rail.sync();
  expect(one()===1 && rail.button()===original,'stable reconciliation');
  nav.style.width='48px';
  rail.sync();
  expect(!one() && !rail.button(),'collapsed');
  nav.style.width='';
  nav.setAttribute('inert','');
  rail.sync();
  expect(!one(),'inert');
  nav.removeAttribute('inert');
  rail.sync();
  const clone=nav.cloneNode(true);
  nav.replaceWith(clone);
  nav=clone;
  rail.sync();
  expect(one()===1 && more().nextElementSibling===original,'remount after list replacement');
  const dupe=nav.cloneNode(true);
  nav.after(dupe);
  rail.sync();
  expect(!one(),'ambiguous visible rails');
  dupe.hidden=true;
  rail.sync();
  expect(one()===1,'hidden duplicate does not count');
  const label=more().querySelector('.text-fade-truncate');
  label.textContent='その他';
  rail.sync();
  expect(rail.button()===original && more().nextElementSibling===original,'localized aria-controls menu');
  more().removeAttribute('aria-controls');
  label.textContent='其他';
  rail.sync();
  expect(!one(),'unknown button and thread titled more ignored');
  const target=more();
  label.textContent='Weitere';
  target.setAttribute('aria-haspopup','menu');
  target.className='renamed';
  target.style.height='34px';
  label.className='new-label';
  rail.sync();
  expect(rail.button()===original && target.nextElementSibling===original,'unique trailing localized menu');
  const other=target.cloneNode(true);
  target.after(other);
  rail.sync();
  expect(!one(),'two possible navigation menus are ambiguous');
  other.remove();
  target.removeAttribute('aria-haspopup');
  target.setAttribute('data-testid','sidebar-more');
  rail.sync();
  expect(rail.button()===original,'stable identity independent of text or utility classes');
  target.removeAttribute('data-testid');
  target.className='sidebar-item';
  label.className='text-fade-truncate';
  label.textContent='More';
  rail.sync();
  expect(one()===1,'English More');
  more().setAttribute('data-sidebar-destination','thread');
  rail.sync();
  expect(!one(),'destination ignored');
  more().removeAttribute('data-sidebar-destination');
  rail.sync();
  expect(one()===1,'restored');
  const dest=nav.querySelector('[data-sidebar-destination]');
  const second=dest.cloneNode(true);
  second.classList.replace('text-default','text-emphasis');
  second.classList.replace('hover:bg-secondary-ghost-hover','bg-secondary-ghost-hover');
  dest.after(second);
  target.remove();
  rail.sync();
  expect(rail.button()===original && second.nextElementSibling===original,'fallback after last destination');
  expect(original.classList.contains('text-default') && original.classList.contains('hover:bg-secondary-ghost-hover') &&
    !original.matches('.text-emphasis,.bg-secondary-ghost-hover'),'selected destination keeps entry neutral');
  second.hidden=true;
  rail.sync();
  expect(original.previousElementSibling===dest,'hidden destinations ignored');
  dest.after(target);
  rail.sync();
  expect(original.previousElementSibling===target,'native menu regains priority');
  rail.dispose();
  rail.sync();
  expect(!one() && !rail.button() && more().isConnected,'clean disposal');
  document.body.setAttribute('data-result','passed');
}

test('native sidebar mount, safe identity checks, replacement, collapse and cleanup',async()=>{
  const bin=['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  assert(bin,'Chrome or Edge is required');
  // Include the same DOM constructors as the mounted rail. Stop before
  // composer construction so this fixture still has no composer or bridge.
  const widget=await readFile(new URL('../src/widget.js',import.meta.url),'utf8');
  const start=widget.indexOf('function element('),end=widget.indexOf('const isOpen=',start);
  assert(start>=0 && end>start,'shared widget DOM helpers');
  const source='const uiLocale="zh-CN",tr=s=>s;\n'+widget.slice(start,end)+'\n'+
    await readFile(new URL('../src/privacy-ui.js',import.meta.url),'utf8')+'\n'+
    await readFile(new URL('../src/rail-entry.js',import.meta.url),'utf8');
  const base=await realpath(tmpdir());
  const dir=await mkdtemp(join(base,'pt-rail-test-'));
  const page=join(dir,'rail.html');
  try {
    // Codex desktop uses utility classes for the row. sidebar-item alone only rounds the corners.
    const classes='sidebar-item relative flex w-full shrink-0 items-center overflow-hidden text-start text-sm '+
      'h-[var(--nav-item-height,var(--height-token-row))] gap-2 px-[var(--padding-row-cell-x,var(--padding-row-x))] '+
      'py-row-y text-default cursor-interaction hover:bg-secondary-ghost-hover focus-visible:outline-solid '+
      'focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-[-2px]';
    const row='<button class="'+classes+'" data-state="closed" aria-controls="menu">'+
      '<div class="flex min-w-0 items-center gap-nav-row-content text-base flex-1">'+
      '<span class="flex icon-leading-slot min-w-[var(--icon-leading-size)] shrink-0 items-center justify-center">'+
      '<svg viewBox="0 0 16 16"></svg></span><span class="text-fade-truncate">更多</span></div></button>';
    await writeFile(page,'<!doctype html><meta charset="utf-8"><style>'+`
      nav{width:291px;--height-token-row:31px;--padding-row-cell-x:8px;--icon-leading-size:16px;
        --spacing-nav-row-content:8px;--text-base:14px;--color-text:#c8cbcf}
      nav.compact{--nav-item-height:28px;--padding-row-cell-x:6px;--icon-leading-size:15px;
        --icon-leading-artwork-size:13px;--spacing-nav-row-content:5px;--text-base:13px;--color-text:#292a30}
      [data-sidebar-nav-list]{display:flex;flex-direction:column;gap:1px}
      button{font:500 13px/1.5 system-ui;padding:0;border:0;color:white}
      .flex{display:flex}.flex-1{flex:1}.items-center{align-items:center}.justify-center{justify-content:center}
      [class~="h-[var(--nav-item-height,var(--height-token-row))]"]{height:var(--nav-item-height,var(--height-token-row))}
      [class~="px-[var(--padding-row-cell-x,var(--padding-row-x))]"]{padding-inline:var(--padding-row-cell-x,var(--padding-row-x))}
      .py-row-y{padding-block:5px}.gap-nav-row-content{gap:var(--spacing-nav-row-content)}
      [class~="min-w-[var(--icon-leading-size)]"]{min-width:var(--icon-leading-size)}
      .icon-leading-slot svg[viewBox="0 0 16 16"]{width:var(--icon-leading-artwork-size,var(--icon-leading-size));height:var(--icon-leading-artwork-size,var(--icon-leading-size))}
      .text-default{color:var(--color-text)}.text-base{font-size:var(--text-base)}.text-start{text-align:start}
      .text-fade-truncate{width:100%;min-width:0}
      </style>`+
      '<nav role="navigation"><div data-app-action-sidebar-scroll><div><div data-sidebar-nav-list>'+
      '<button class="'+classes+'" data-sidebar-destination data-sidebar-cycle-item>新对话</button>'+row+
      '<div data-app-action-sidebar-thread-id="example">'+row+'</div></div></div></div></nav>'+
      '<aside>'+row+'</aside><script>'+source+'\ntry{('+checkFixture.toString()+')()}catch(e){'+
      'document.body.replaceChildren(String(e))}</script>');
    const {stdout}=await promisify(execFile)(bin,['--headless=new','--no-first-run','--no-default-browser-check',
      '--disable-background-networking','--disable-sync','--disable-extensions','--disable-component-update',
      '--host-resolver-rules=MAP * ~NOTFOUND','--disable-gpu','--user-data-dir='+join(dir,'profile'),
      '--dump-dom',pathToFileURL(page).href],{windowsHide:true,timeout:30000});
    assert.match(stdout,/<body data-result="passed">/);
  } finally {
    if (dirname(await realpath(dir))===base) await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150});
  }
});
