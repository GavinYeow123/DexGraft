// Sole owner of renderer source paths. A pulse can name a capability, never a file.
// Keep the four historical insertion points and stylesheet order for older hosts.
import {lstat,open,readdir} from 'node:fs/promises';
import {Script} from 'node:vm';
import {defaults,validThinkingCustom,validAmount} from './settings.mjs';

const Ki=1024;
export const renderLimits=Object.freeze({
  core:864*Ki, feature:256*Ki, total:2048*Ki, // CRLF UTF-16 units
  mountBytes:1280*Ki, featureBytes:512*Ki    // outgoing JSON, including guard and options
});
export const features=[
  {name:'quota-chart',script:'quota-chart.js',style:'quota-chart.css',requires:['quota']},
  {name:'quota-review',script:'quota-review.js',style:'quota-review.css',requires:['quota','quotaHistory','localStats']},
  {name:'request-history',script:'request-history.js',style:'request-history.css',requires:['usage','localStats']}
];
const locale=['locale.js','locale-core.js','locale-details.js','locale-details-stats.js','thinking-words.js'];
const panel=['feature-ui.js','context-ui.js','panel-ui.js','agent-overview.js','agent-status.js','center.js',
  'rail-entry.js','release-ui.js','privacy-ui.js','quota-ui.js'];
const slots={
  COMPACTION:['compaction-ui.js'],
  MODEL_CACHE:['model-cache-ui.js'],
  INSIGHTS:['insights-ui.js','stats-ui.js','export-ui.js'],
  TASKS:[...locale,...panel,'thinking.js']
};
const styles=['widget.css','panel.css','center.css','context.css','quota-ui.css','release-ui.css','privacy-ui.css'];
const core=['widget.js',...Object.values(slots).flat(),...styles];
// Unused by this renderer. The release and tree-hash inventories still include both.
const archival=new Set(['sessions-ui.js','tasks-ui.js']);
const directory=new URL('./',import.meta.url);
function check(ok) {
  if (!ok) throw Error('WIDGET_ASSETS');
}
function budget(n,limit) {
  if (n>limit) throw Error('WIDGET_SIZE');
}
export function rendererInventory(entries,modules=features) {
  const files=new Map(), names=new Set(['core']);
  function register(file,owner,extension) {
    check(typeof file==='string' && /^[a-z][a-z0-9_-]{0,90}\.(js|css)$/.test(file) &&
      !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])\./.test(file) && !archival.has(file) &&
      file.endsWith(extension) && !files.has(file));
    files.set(file,owner);
  }
  for (const file of core) register(file,'core',styles.includes(file)?'.css':'.js');
  for (const {name,script,style,requires} of modules) {
    check(typeof name==='string' && /^[a-z][a-z0-9-]{0,47}$/.test(name) && !names.has(name) &&
      Array.isArray(requires) && requires.length>0 &&
      requires.every(key=>typeof key==='string' && Object.hasOwn(defaults,key) && typeof defaults[key]==='boolean'));
    names.add(name);
    register(script,name,'.js');
    if (style!==undefined) register(style,name,'.css');
  }
  const actual=new Set(entries.filter(file=>/\.(js|css)$/i.test(file) && !archival.has(file)));
  check(actual.size===files.size && [...files.keys()].every(file=>actual.has(file)));
  return files;
}

// Reject implausible UTF-8 lengths before allocating. Read at most the checked
// size even if the file grows between inspection and open.
async function readPart({file,stat,owner}) {
  const handle=await open(new URL(file,directory),'r');
  try {
    const opened=await handle.stat();
    check(opened.dev===stat.dev && opened.ino===stat.ino && opened.size===stat.size &&
      opened.nlink===1 && opened.isFile());
    const bytes=Buffer.allocUnsafe(stat.size+1);
    let used=0;
    while (used<bytes.length) {
      const {bytesRead}=await handle.read(bytes,used,bytes.length-used);
      if (!bytesRead) break;
      used+=bytesRead;
    }
    check(used===stat.size);
    const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes.subarray(0,used));
    check(text.trim() && !text.includes('\0'));
    const crlf=text.length+(text.match(/(?<!\r)\n/g)?.length??0);
    return {text,measure:{file,owner,kind:locale.includes(file)?'locale':file.split('.').pop(),
      raw:text.length,crlf,bytes:used}};
  } finally { await handle.close(); }
}

export function checkBudget(rows,scale=1) {
  const groups=new Map();
  let total=0;
  for (const {owner,size} of rows) {
    const n=(groups.get(owner)??0)+size;
    budget(n,(owner==='core'?renderLimits.core:renderLimits.feature)*scale);
    groups.set(owner,n);
    total+=size;
  }
  budget(total,renderLimits.total*scale);
}

export async function readAssets() {
  const files=rendererInventory(await readdir(directory));
  const stats=await Promise.all([...files].map(async([file,owner])=>{
    const stat=await lstat(new URL(file,directory));
    check(stat.isFile() && stat.nlink===1 && stat.size>0);
    return {file,owner,size:stat.size,stat};
  }));
  checkBudget(stats,3);
  const parts=await Promise.all(stats.map(readPart));
  checkBudget(parts.map(({measure:m})=>({owner:m.owner,size:m.crlf})));
  const sources=new Map();
  for (const {text,measure:{file,owner,kind}} of parts) {
    if (kind!=='css') {
      // Compile all optional factories before replacing a healthy mount. Only
      // these immutable strings may later cross the isolated-world boundary.
      new Script(owner==='core'?text:'"use strict";('+text+'\n)',{filename:file});
      if (owner!=='core') check(/^\s*\(\s*function\s+[a-zA-Z]\w*\s*\(/.test(text));
    }
    sources.set(file,text);
  }
  const source=name=>sources.get(name);
  let file=source('widget.js');
  for (const [key,names] of Object.entries(slots)) {
    const marker='/* '+key+'_UI */';
    check(file.split(marker).length===2);
    const group=names.map(source);
    if (key==='TASKS') group.splice(-1,0,validThinkingCustom.toString(),validAmount.toString());
    file=file.replace(marker,()=>group.join('\n'));
  }
  new Script(file,{filename:'widget.js'});
  const [css,panelCss,...rest]=styles.map(source);
  const modules=new Map(features.map(({name,script,style,requires})=>[name,Object.freeze({
    factory:source(script),css:style?source(style):'',requires:Object.freeze([...requires])
  })]));
  return {file,css,panelCss,centerCss:rest.join('\n'),modules,inventory:parts.map(p=>p.measure)};
}

export async function readWidget() {
  return (await readAssets()).file;
}
