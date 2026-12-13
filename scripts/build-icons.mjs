// Standalone asset build. Never changes an existing installation or R1 package.
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const windows=[16,20,24,32,40,48,64,128,256];
// PNG representations for standard and Retina sizes. A slot describes a
// point size and scale, so ic11 (16@2x) and icp5 (32@1x) share pixel data.
const apple={icp4:16,icp5:32,icp6:64,ic07:128,ic08:256,ic09:512,
  ic11:32,ic12:64,ic13:256,ic14:512,ic10:1024};
const sizes=[...new Set([...windows,...Object.values(apple)])];
const master=new URL('../docs/brand/app-icon.svg',import.meta.url);

async function rasterize() {
  const browser=[
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium','/usr/bin/google-chrome'
  ].find(existsSync);
  if (!browser) throw Error('Chrome, Edge or Chromium is required for the offline icon build.');
  const svg=await readFile(master,'base64');
  const temp=await mkdtemp(join(tmpdir(),'dexgraft-icon-'));
  try {
    const html=join(temp,'render.html');
    // Use the SVG as an image, never as executable page markup. Render at
    // each target resolution from the vector, including small taskbar sizes.
    await writeFile(html,[
      '<!doctype html><meta charset="utf-8">',
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; script-src \'unsafe-inline\'">',
      '<body><img alt="" src="data:image/svg+xml;base64,'+svg+'">',
      '<script>window.onload=()=>{',
      'const img=document.images[0], frames={};',
      'if (!img.naturalWidth || img.naturalWidth!==img.naturalHeight) return;',
      'for (const n of '+JSON.stringify(sizes)+') {',
      '  const canvas=document.createElement("canvas");',
      '  canvas.width=canvas.height=n;',
      '  canvas.getContext("2d").drawImage(img,0,0,n,n);',
      '  frames[n]=canvas.toDataURL("image/png").split(",")[1];',
      '}',
      'document.body.textContent=JSON.stringify(frames);',
      '};</script>'
    ].join('\n'));
    const dom=execFileSync(browser,['--headless=new','--no-first-run','--no-default-browser-check',
      '--disable-sync','--disable-extensions','--disable-component-update','--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND','--disable-gpu','--user-data-dir='+join(temp,'profile'),
      '--dump-dom',pathToFileURL(html).href],{windowsHide:true,timeout:45000,encoding:'utf8',
        maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe']});
    const match=dom.match(/<body>(\{[^<]+\})<\/body>/);
    if (!match) throw Error('Could not render the square SVG master.');
    const frames=JSON.parse(match[1]);
    return new Map(sizes.map(n=>{
      const png=Buffer.from(frames[n],'base64');
      if (png.readUInt32BE(0)!==0x89504e47 || png.readUInt32BE(16)!==n ||
          png.readUInt32BE(20)!==n || png[25]!==6) throw Error('Expected RGBA PNG at '+n+' px');
      return [n,png];
    }));
  } finally {
    await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
}

function ico(frames) {
  const directory=Buffer.alloc(6+16*windows.length);
  directory.writeUInt16LE(1,2);
  directory.writeUInt16LE(windows.length,4);
  let offset=directory.length;
  const images=windows.map((n,index)=>{
    const row=6+16*index, png=frames.get(n);
    directory[row]=directory[row+1]=n===256?0:n;
    directory.writeUInt16LE(1,row+4);
    directory.writeUInt16LE(32,row+6);
    directory.writeUInt32LE(png.length,row+8);
    directory.writeUInt32LE(offset,row+12);
    offset+=png.length;
    return png;
  });
  return Buffer.concat([directory,...images]);
}

function chunk(id,data) {
  const header=Buffer.alloc(8);
  header.write(id,0,4,'ascii');
  header.writeUInt32BE(data.length+8,4);
  return Buffer.concat([header,data]);
}

if (process.argv.length!==3) throw Error('Usage: node scripts/build-icons.mjs <new-directory>');
const out=resolve(process.argv[2]);
if (existsSync(out)) throw Error('Choose a new output directory.');
const frames=await rasterize();
const icns=chunk('icns',Buffer.concat(Object.entries(apple).map(([id,n])=>chunk(id,frames.get(n)))));
await mkdir(out);
await writeFile(join(out,'DexGraft.ico'),ico(frames),{flag:'wx'});
await writeFile(join(out,'DexGraft.icns'),icns,{flag:'wx'});
console.log('DexGraft icons built from app-icon.svg. ICO '+windows.length+' entries, ICNS '+Object.keys(apple).length+' entries.');
