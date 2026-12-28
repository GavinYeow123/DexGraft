import {lstat, readFile, writeFile, rename, unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash, randomUUID} from 'node:crypto';

export const VERSION = '0.29.0';
// The public bundle version is independent of the adapter's directory,
// update manifest and CLI handshake. Do not use it for those protocols.
export const PRODUCT_VERSION = '1.14.0';
// This adapter belongs to the installer with consent-aware migration. The
// signer reads this literal without importing code from the package tree.
export const NATIVE_BASE = '0.15.0.29';
// Set to zero for releases requiring new desktop launch flags or an
// incompatible transfer protocol. Old clients never infer this capability.
export const HANDOFF_PROTOCOL = 1;
const compactionDefaults={compaction:true,compactAlert:true,compactAt:'85'};
const legacy = {
  enabled:true, context:true, usage:true, quota:true, sidebar:true,
  sidebarModel:true, sidebarState:false, position:'right', style:'full', scope:'all'
};
const shared = {
  ...legacy, speed:true, ringSize:'16', palette:'jade', warn:'70', critical:'90',
  lowAlert:true, resetAlert:true, lowAt:'10', speedMode:'dynamic', ...compactionDefaults
};
// Keep the fourth on-disk slot for rollback. No retired opt-in reaches the renderer.
const retired={tasks:false,taskDone:false,taskFailed:false,taskApproval:false};
const taskKeys=Object.keys(retired);
const appearanceDefaults={indicatorTone:'semantic',density:'standard'};
const quotaDefaults={paceAlert:true,quotaHistory:true};
const thinkingDefaults={playfulThinking:true,thinkingLanguage:'auto',thinkingInterval:'4',thinkingMode:'append',thinkingCustom:''};
const thinkingKeys=Object.keys(thinkingDefaults);
export const hasThinkingOptions=s=>thinkingKeys.some(k=>s[k]!==thinkingDefaults[k]);
const companionDefaults={keke:true,kekeReduced:false,kekeSize:'standard'};
const companionKeys=Object.keys(companionDefaults);
const moneyUnits={budgetCurrency:'budgetAmount',subFeeCurrency:'subFee'};
const unitKeys=Object.keys(moneyUnits);
const uxDefaults={
  accentTheme:'blue',hotkeys:false,budgetEnabled:false,budgetPeriod:'day',budgetAmount:'',subFee:'',
  turnDoneAlert:false,turnDoneMinSec:'60',turnDoneSound:true,sidebarContext:true
};
export const uxKeys=Object.freeze(Object.keys(uxDefaults));
export const hasUxOptions=s=>uxKeys.some(k=>s[k]!==uxDefaults[k]) || companionKeys.some(k=>s[k]!==companionDefaults[k]) || unitKeys.some(k=>s[k]!==undefined && s[k]!==defaults[k]);
// Shared with the isolated import preview. Keep currency amounts as decimal text.
export function validAmount(key,value) {
  return value==='' || typeof value==='string' && /^(?:0|[1-9]\d{0,5})(?:\.\d{1,2})?$/.test(value) &&
    Number(value)>0 && Number(value)<=(key==='subFee'?10000:100000);
}
const systemLocale=Intl.DateTimeFormat().resolvedOptions().locale;
const priceDefaults={currency:/^zh(?:-|$)/i.test(systemLocale)?'CNY':'USD',priceUpdates:true};
export const defaults = Object.freeze({...shared,modelCache:true,localStats:true,...appearanceDefaults,...priceDefaults,...quotaDefaults,overviewPeriod:'7',includeAgents:true,agentLive:true,...thinkingDefaults,...uxDefaults,...companionDefaults,
  budgetCurrency:priceDefaults.currency,subFeeCurrency:priceDefaults.currency});
// Existing partial preference files predate the all-on defaults. Preserve the
// old meaning of omitted keys, including a missing quota-options side file.
const previousDefaults={...defaults,quota:false,sidebar:false,
  compactAlert:false,lowAlert:false,resetAlert:false,paceAlert:false};
// Freeze the 0.4.0 key set. New independent modules must not enter the old extras group.
export const extensionFields=Object.keys(shared).filter(k=>!Object.hasOwn(legacy,k) && k!=='speedMode' && !Object.hasOwn(compactionDefaults,k));
const groups={extras:extensionFields,speedOptions:['speedMode'],compactionOptions:Object.keys(compactionDefaults)};
export const choices = {
  // Only rolling and calendar presets survive closing the overview.
  overviewPeriod:['today','yesterday','24h','3','7','week','month','30'],
  accentTheme:['blue','violet'],budgetPeriod:['day','week','month'],turnDoneMinSec:['30','60','120','300'],
  kekeSize:['small','standard','large'],
  thinkingLanguage:['auto','zh','en'],
  thinkingInterval:Array.from({length:14},(_,i)=>String(i+2)),
  thinkingMode:['append','replace'],
  currency:['CNY','USD'],budgetCurrency:['CNY','USD'],subFeeCurrency:['CNY','USD'],
  indicatorTone:['semantic','muted'],
  density:['standard','compact','comfortable'],
  compactAt:['60','70','75','80','85','90','95','100'],
  speedMode:['dynamic','last','history'],
  position:['left','right'],
  style:['full','compact'],
  scope:['all','last','turn','thread'],
  ringSize:['14','16','18','20'], palette:['jade','blue','violet'],
  warn:['50','60','70','80'], critical:['85','90','95','100'], lowAt:['5','10','15','20']
};

export function checkedSettings(input) {
  return validateSettings(input,defaults);
}

// Shared verbatim with the isolated renderer. LF is the only separator.
// Keep two generations of the worst-case UTF-8 word list within one 8 KiB slot.
export function validThinkingCustom(s,issue={}) {
  if (s==='') return true;
  const fail=(reason,line)=>{issue.reason=reason;issue.line=line;return false;};
  if (typeof s!=='string' || s.length>600) return fail('size');
  const lines=(s.endsWith('\n')?s.slice(0,-1):s).split('\n');
  if (lines.length>32) return fail('count');
  for (const [i,line] of lines.entries()) {
    if (/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(line)) return fail('control',i+1);
    const n=line.trim().length;
    if (!n || n>48) return fail(n?'length':'empty',i+1);
  }
  return true;
}

function validateSettings(input,baseline) {
  if (!input || typeof input!=='object' || Array.isArray(input)) throw Error('SETTINGS_FORMAT');
  const settings={...baseline};
  for (const [key,value] of Object.entries(input)) {
    // Old hosts may still return these keys after a component-only reload.
    if (key==='quotaIcon' || key==='sidebarMeter' || key==='sidebarState' || Object.hasOwn(retired,key)) {
      if (typeof value!=='boolean') throw Error('SETTINGS_VALUE');
      continue;
    }
    if (key==='speedMode' && value==='request') continue;
    if (!Object.hasOwn(defaults,key)) throw Error('SETTINGS_FIELD');
    const valid=key==='budgetAmount' || key==='subFee' ? validAmount(key,value) :
      key==='thinkingCustom' ? validThinkingCustom(value) :
      choices[key] ? choices[key].includes(value) : typeof value==='boolean';
    if (!valid) throw Error('SETTINGS_VALUE');
    settings[key]=value;
  }
  for(const key of unitKeys) if(!Object.hasOwn(input,key) && settings[moneyUnits[key]]) settings[key]=settings.currency;
  // An events-only sidebar never grants permission to start reading models.
  if (!settings.sidebarModel) settings.sidebar=false;
  return settings;
}

const files=['settings.json','model-cache.json','insights.json','tasks.json','appearance.json','pricing-options.json','quota-options.json','overview-options.json','agent-options.json','thinking-options.json','ux-options.json'];
const digest=raw=>raw===null?null:createHash('sha256').update(raw).digest('hex');
const extended=mode=>mode==='request' || mode==='history';
const fail=()=>{throw Error('SETTINGS_SCHEMA');};

async function readOptional(file) {
  let stat;
  try {stat=await lstat(file);} catch (error) {
    if (error.code==='ENOENT') return null;
    throw error;
  }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size>8192) throw Error('SETTINGS_FILE');
  const bytes=await readFile(file), raw=bytes.toString('utf8');
  if (bytes.length>8192 || !bytes.equals(Buffer.from(raw))) throw Error('SETTINGS_FILE');
  return raw;
}

// JSON.parse alone silently takes the last of two identically named members.
// Scan valid JSON tokens, accounting for quoted braces, escaped names and nesting.
function uniqueJSON(raw) {
  const result=JSON.parse(raw), stack=[];
  for (const [token] of raw.matchAll(/[{}]|"(?:\\.|[^"\\])*"\s*:?/g)) {
    if (token==='{') stack.push(new Set());
    else if (token==='}') stack.pop();
    else if (token.endsWith(':')) {
      const key=JSON.parse(token.slice(0,-1)), names=stack.at(-1);
      if (names.has(key)) fail();
      names.add(key);
    }
  }
  return result;
}

function parseBase(raw) {
  if (raw===null) return {...defaults};
  const saved=uniqueJSON(raw);
  if (saved?.version!==1 || Object.keys(saved).some(k=>k!=='version' && k!=='settings' && !Object.hasOwn(groups,k)) ||
      ['modelCache','localStats','overviewPeriod','includeAgents','agentLive',...thinkingKeys,...uxKeys,...companionKeys,...unitKeys,...taskKeys,...Object.keys(appearanceDefaults),...Object.keys(priceDefaults),...Object.keys(quotaDefaults)]
        .some(k=>Object.hasOwn(saved.settings??{},k))) fail();
  if (extended(saved.settings?.speedMode) || extended(saved.speedOptions?.speedMode)) fail();
  let settings=validateSettings(saved.settings,previousDefaults);
  for (const [name,keys] of Object.entries(groups)) {
    if (!Object.hasOwn(saved,name)) continue;
    const data=saved[name];
    if (!data || typeof data!=='object' || Array.isArray(data) ||
        Object.keys(data).some(k=>!(keys.includes(k) || name==='extras' && k==='quotaIcon') ||
          Object.hasOwn(saved.settings,k))) fail();
    settings=checkedSettings({...settings,...data});
  }
  if (['context','usage','quota'].every(k=>saved.settings[k]===false) &&
      !Object.hasOwn(saved.settings,'speed') && !Object.hasOwn(saved.extras??{},'speed')) settings.speed=false;
  if (!settings.context && !settings.usage && !settings.speed && !settings.quota &&
      !Object.hasOwn(saved.settings,'compaction') && !Object.hasOwn(saved.compactionOptions??{},'compaction')) {
    settings.compaction=false;
  }
  settings.modelCache=settings.context || settings.usage || settings.quota || settings.speed || settings.compaction;
  return settings;
}

const boolean=value=>typeof value==='boolean';
const slotSchemas={
  models:{modelCache:boolean},
  stats:{speedMode:value=>value===null || extended(value),localStats:boolean},
  tasks:Object.fromEntries(taskKeys.map(key=>[key,boolean])),
  appearance:{
    indicatorTone:value=>choices.indicatorTone.includes(value),
    density:value=>choices.density.includes(value)
  },
  quota:{paceAlert:boolean,quotaHistory:boolean},
  agents:{includeAgents:boolean},
  ux:Object.fromEntries(uxKeys.map(key=>[key,value=>
    key==='budgetAmount' || key==='subFee'?validAmount(key,value):
    choices[key]?choices[key].includes(value):boolean(value)])),
  thinking:{
    playfulThinking:boolean,thinkingCustom:validThinkingCustom,
    thinkingLanguage:value=>choices.thinkingLanguage.includes(value),
    thinkingInterval:value=>choices.thinkingInterval.includes(value),
    thinkingMode:value=>choices.thinkingMode.includes(value)
  },
  overview:{overviewPeriod:value=>choices.overviewPeriod.includes(value)},
  pricing:{currency:value=>choices.currency.includes(value),priceUpdates:boolean}
};

function parseSlot(raw,kind) {
  if (raw===null) return null;
  const slot=uniqueJSON(raw), schema=slotSchemas[kind];
  // Keep the original agents slot byte-compatible unless the user opts out.
  // Validate both generations before selecting a digest.
  if (kind==='agents') {
    for (const value of [slot,slot?.previous]) {
      if (!value || !Object.hasOwn(value,'agentLive')) continue;
      if (!boolean(value.agentLive)) fail();
    }
  }
  function valid(value,previous) {
    return value && typeof value==='object' && !Array.isArray(value) &&
      Object.entries(schema).every(([key,test])=>Object.hasOwn(value,key) && test(value[key])) &&
      (typeof value.baseSha256==='string' && /^[a-f0-9]{64}$/.test(value.baseSha256) ||
        previous && value.baseSha256===null) &&
      Object.keys(value).every(k=>k==='baseSha256' || Object.hasOwn(schema,k) ||
        kind==='ux' && (companionKeys.includes(k)||unitKeys.includes(k)) && (choices[k]?choices[k].includes(value[k]):boolean(value[k])) || kind==='agents' && k==='agentLive' ||
        !previous && (k==='version' || k==='previous'));
  }
  if (slot?.version!==1 || !valid(slot,false) ||
      Object.hasOwn(slot,'previous') && (!valid(slot.previous,true) || slot.previous.baseSha256===slot.baseSha256)) fail();
  return slot;
}

async function load(dir) {
  const raw=await Promise.all(files.map(name=>readOptional(join(dir,name))));
  const [base,extra,insights,tasks,appearance,pricing,quota,overview,agents,thinking,ux]=raw;
  const settings=parseBase(base), baseSha256=digest(base), fallback=settings.speedMode;
  function match(slot) {
    if (!slot) return null;
    if (slot.baseSha256===baseSha256) return slot;
    if (slot.previous?.baseSha256===baseSha256) return slot.previous;
    if (base===null) throw Error('SETTINGS_MISSING_BASE');
    return null;
  }
  const models=parseSlot(extra,'models'), stats=parseSlot(insights,'stats');
  const pairedModel=match(models), pairedStats=match(stats);
  // A missing side file from our own writer cannot imply consent. The archived
  // writers use two spaces, while each generation here uses three or four.
  const own=base?.startsWith('{\n   "settings":') || base?.startsWith('{\n    "settings":');
  match(parseSlot(tasks,'tasks')); // Preserve corruption and interruption checks only.
  // Old installs have no appearance file. Ignore an intact but stale slot if
  // a rolled-back writer has since committed its own base.
  const style=match(parseSlot(appearance,'appearance'));
  if (style) for (const key of Object.keys(appearanceDefaults)) settings[key]=style[key];
  const priceSlot=parseSlot(pricing,'pricing'), prices=match(priceSlot);
  if (prices) {
    settings.currency=prices.currency;
    settings.priceUpdates=prices.priceUpdates;
  } else if (priceSlot?.priceUpdates===false || priceSlot?.previous?.priceUpdates===false || base?.endsWith('\n\n\n\n')) {
    // A legacy resave or a lost side file must not silently restore networking.
    settings.priceUpdates=false;
  }
  const quotaSlot=parseSlot(quota,'quota'), qt=match(quotaSlot);
  if (qt) for (const key of Object.keys(quotaDefaults)) settings[key]=qt[key];
  else if (quotaSlot?.quotaHistory===false || quotaSlot?.previous?.quotaHistory===false) settings.quotaHistory=false;
  settings.overviewPeriod=match(parseSlot(overview,'overview'))?.overviewPeriod??defaults.overviewPeriod;
  const agentPrefs=match(parseSlot(agents,'agents'));
  settings.includeAgents=agentPrefs?.includeAgents??defaults.includeAgents;
  settings.agentLive=agentPrefs?.agentLive??defaults.agentLive;
  const playful=match(parseSlot(thinking,'thinking'));
  if (playful) for (const key of thinkingKeys) settings[key]=playful[key];
  const custom=match(parseSlot(ux,'ux'));
  if (custom) for (const key of [...uxKeys,...companionKeys]) settings[key]=custom[key]??defaults[key];
  // An omitted unit on a nonempty legacy amount means the pricing slot
  // selected by the same base digest. Resolve it before any report edit.
  for(const key of unitKeys) {
    const amount=settings[moneyUnits[key]];
    // The four-LF writer always committed pricing. If that evidence has
    // disappeared, preserve the files instead of relabelling an amount.
    if(amount && !custom[key] && !prices && base?.endsWith('\n\n\n\n'))fail();
    settings[key]=custom?.[key]??(amount?settings.currency:defaults[key]);
  }
  const primary=settings.modelCache;
  settings.modelCache=pairedModel?.modelCache ?? (primary && (models?.modelCache ?? !own));
  settings.localStats=pairedStats?.localStats ?? ((primary || settings.modelCache) && (stats?.localStats ?? !own));
  if (pairedStats?.speedMode) settings.speedMode=pairedStats.speedMode==='request'?'dynamic':pairedStats.speedMode;
  // Without a matching insights slot, changing the only active reader
  // on a legacy install can also change the implicit localStats value.
  const coupled=!pairedStats && !primary && (stats?.localStats ?? !own);
  return {settings,raw,baseSha256,fallback,coupled,hasPricing:!!prices};
}

export async function readSettings(dir) {
  try {return {settings:(await load(dir)).settings};} catch {
    return {settings:{...defaults,enabled:false},blocked:true};
  }
}

export async function saveSettings(dir,values) {
  const settings=checkedSettings(values);
  const old=await load(dir).catch(()=>{throw Error('SETTINGS_BLOCKED');});
  // Older renderers can omit newer options on an unrelated save.
  for (const key of [...Object.keys(priceDefaults),...thinkingKeys,...uxKeys,...companionKeys,'agentLive']) {
    if (!Object.hasOwn(values,key)) settings[key]=old.settings[key];
  }
  for(const key of unitKeys) {
    const amount=moneyUnits[key];
    if(!Object.hasOwn(values,key)) settings[key]=settings[amount]===old.settings[amount]?
      old.settings[key]:settings[amount]?settings.currency:defaults[key];
  }
  const data={};
  for (const [name,keys] of Object.entries({settings:Object.keys(legacy),...groups})) {
    data[name]=Object.fromEntries(keys.map(k=>[k,settings[k]]));
  }
  if (extended(settings.speedMode)) data.speedOptions.speedMode=old.fallback;
  data.version=1;
  // Rotate indentation for changes that span multiple side files. The fourth LF
  // distinguishes this digest from the 0.9.0 writer that rotates the same way.
  const body=JSON.stringify(data,null,old.raw[0]?.startsWith('{\n    "settings":')?3:4)+'\n\n\n\n';
  const baseSha256=digest(body);
  // Keep the exact pre-currency UX schema when representable. Moving
  // a report away from a stored unit stages both slots before committing.
  const explicitUnits=s=>unitKeys.filter(k=>s[k]!== (s[moneyUnits[k]]?s.currency:defaults[k]));
  const parts=s=>[{modelCache:s.modelCache},{localStats:s.localStats,speedMode:extended(s.speedMode)?s.speedMode:null},
    retired,{indicatorTone:s.indicatorTone,density:s.density},{currency:s.currency,priceUpdates:s.priceUpdates},
    {paceAlert:s.paceAlert,quotaHistory:s.quotaHistory},{overviewPeriod:s.overviewPeriod},{includeAgents:s.includeAgents,...(!s.agentLive?{agentLive:false}:{})},
    Object.fromEntries(thinkingKeys.map(k=>[k,s[k]])),Object.fromEntries([...uxKeys,...companionKeys.filter(k=>s[k]!==defaults[k]),...explicitUnits(s)].map(k=>[k,s[k]]))];
  const prior=parts(old.settings), next=parts(settings);
  const slots=next.map((part,i)=>({version:1,baseSha256,...part,
    previous:{baseSha256:old.baseSha256,...prior[i]}}));
  const paths=files.map(name=>join(dir,name)), temps=paths.map(file=>file+'.'+randomUUID()+'.tmp');
  const expected=old.raw.slice(), created=new Set();
  const unused=new Set();
  if (!hasThinkingOptions(settings)) unused.add(files.indexOf('thinking-options.json'));
  if (!hasUxOptions(settings)) unused.add(files.indexOf('ux-options.json'));
  const serialize=slot=>JSON.stringify(slot,null,2)+'\n';
  const stage=async(i,text)=>{
    if (Buffer.byteLength(text)>8192) throw Error('SETTINGS_FILE');
    await writeFile(temps[i],text,{flag:'wx',mode:0o600});
    created.add(temps[i]);
  };
  // Optimistic conflict detection, not a transaction lock across processes.
  const check=async i=>{
    // Protect the target and its generation on each side rename. Recheck
    // the entire staged set once, right before publishing the base digest.
    const indices=i===0 ? paths.map((_,n)=>n) : [0,i];
    const current=await Promise.all(indices.map(n=>readOptional(paths[n])));
    if (current.some((s,n)=>s!==expected[indices[n]])) throw Error('SETTINGS_CHANGED');
  };
  const replace=async(i,text)=>{
    await check(i);
    await rename(temps[i],paths[i]);
    created.delete(temps[i]);
    expected[i]=text;
  };
  try {
    // A single independent group is atomic on its own. Changes spanning
    // groups still need the base commit: a crash must not mix generations.
    // History overrides the old speed mode without changing that fallback.
    const repairPricing=!old.hasPricing && unitKeys.some(k=>settings[moneyUnits[k]] && settings[k]===settings.currency);
    const sameBase=old.baseSha256 && !repairPricing && Object.keys(shared).every(k=>k==='speedMode'
      ? data.speedOptions.speedMode===old.fallback : settings[k]===old.settings[k]);
    const changed=next.flatMap((part,n)=>Object.keys({...prior[n],...part}).some(k=>part[k]!==prior[n][k])?[n+1]:[]);
    // Also retire stale/default optional files left by an interrupted or legacy save.
    if (sameBase) for (const i of unused) {
      if (old.raw[i]!==null && !changed.includes(i)) changed.push(i);
    }
    // A legacy reader validates both generations, even after the base commit.
    // Retire a split-currency previous slot on a no-op retry as well.
    const ux=files.indexOf('ux-options.json');
    if(sameBase && !changed.includes(ux) && old.raw[ux] && JSON.parse(old.raw[ux]).previous)changed.push(ux);
    if (sameBase && changed.length===0 && old.raw[0].endsWith('\n\n\n\n')) return;
    if (sameBase && changed.length===1 && !(changed[0]===1 && old.coupled)) {
      const i=changed[0];
      // The slot is optional. A deliberate reset restores the file set
      // recognized by earlier maintenance tools.
      if (unused.has(i)) {
        await check(i);
        await unlink(paths[i]);
        return;
      }
      const text=serialize({version:1,baseSha256:old.baseSha256,...next[i-1]});
      await stage(i,text);
      await replace(i,text);
      return;
    }
    const staged=[body,...slots.map(serialize)];
    // Preserve existing slots. Never create the retired slot, or an unused
    // optional slot. Removed slots participate until the new base is committed.
    const sides=slots.map((_,n)=>n+1).filter(i=>old.raw[i]!==null ||
      (files[i]!=='tasks.json' && !unused.has(i)));
    for (const i of [0,...sides]) await stage(i,staged[i]);
    // Readers use the old slots until the final base rename commits the set.
    for (const i of [...sides,0]) await replace(i,staged[i]);
    // Retire prior digests so a legacy resave cannot select stale options.
    for (const i of sides) {
      if (unused.has(i)) {
        await check(i);
        await unlink(paths[i]);
        continue;
      }
      delete slots[i-1].previous;
      const text=serialize(slots[i-1]);
      await stage(i,text);
      await replace(i,text);
    }
  } finally {
    for (const path of created) await unlink(path).catch(error=>{if (error.code!=='ENOENT') throw error;});
  }
}
