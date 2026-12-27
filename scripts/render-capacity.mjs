// No network or client. Serialize exactly the production route, fixing the
// envelope identifiers for repeatable comparisons. Measure live IDs in perf-render.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {IsolatedWidget,encodeCommand,readAssets,companionSource,companionPlate} from '../src/bridge.mjs';
import {renderLimits} from '../src/render-assets.mjs';
import {deliveryPlates} from '../src/keke-assets.mjs';
import {defaults} from '../src/settings.mjs';

function totals(rows) {
  return Object.fromEntries(['raw','crlf','bytes'].map(key=>[key,rows.reduce((sum,row)=>sum+row[key],0)]));
}

export async function rendererCapacity(assets,previous) {
  const {inventory,modules}=assets;
  const groups={},warnings=[];
  let envelope;
  const transport={
    async send(method,params,limit) {
      if (method==='Page.getFrameTree') return {frameTree:{frame:{url:'app://-/index.html',id:'fixture',loaderId:'fixed'}}};
      if (method==='Page.createIsolatedWorld') return {executionContextId:1};
      if (method!=='Runtime.evaluate') throw Error('Unexpected renderer command');
      const bytes=Buffer.byteLength(encodeCommand(1,method,params,limit));
      envelope={expressionUnits:params.expression.length,jsonBytes:bytes,limit,remaining:limit-bytes};
      return {result:{value:true}};
    }
  };
  const privacy={reviewed:true,language:'zh-CN',history:false,content:false,pricing:false,retention:'memory'};
  const widget=new IsolatedWidget(transport,{settings:defaults,privacy});
  await widget.attach();
  for (const name of ['core',...modules.keys()]) {
    const core=name==='core',limit=core?renderLimits.core:renderLimits.feature;
    const group=totals(inventory.filter(item=>item.owner===name));
    if (core) await widget.mount(assets);
    else {
      const requires=modules.get(name).requires;
      const settings={...defaults,enabled:true,...Object.fromEntries(requires.map(key=>[key,true]))};
      const ok=await widget.deliverFeature({generation:1,epoch:1,mounted:true,panelOpen:true,
        settings,feature:{name,ticket:1}});
      if (!ok) throw Error('Feature did not serialize: '+name);
    }
    groups[name]={...group,limit,remaining:limit-group.crlf,transfer:envelope};
    if (groups[name].remaining<(core?32:16)*1024) warnings.push(name+' source near limit');
    if (envelope.remaining<envelope.limit/8) warnings.push(name+' transfer near limit');
  }
  const total=totals(inventory);
  total.limit=renderLimits.total;
  total.remaining=total.limit-total.crlf;
  if (total.remaining<renderLimits.feature) warnings.push('Less than one full module left');
  const delta={};
  if (previous) {
    for (const name of new Set([...Object.keys(groups),...Object.keys(previous.groups)])) {
      const a=groups[name],b=previous.groups[name];
      delta[name]={crlf:(a?.crlf??0)-(b?.crlf??0),bytes:(a?.bytes??0)-(b?.bytes??0),
        jsonBytes:(a?.transfer.jsonBytes??0)-(b?.transfer.jsonBytes??0)};
    }
    if (delta.core.jsonBytes>8*1024) warnings.push('Review core transfer growth over 8 KiB');
  }
  return {groups,total,inventory,delta,warnings};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const [previous,...rest]=process.argv.slice(2);
  if (rest.length) throw Error('Usage: node scripts/render-capacity.mjs [previous-report.json]');
  const baseline=previous && JSON.parse(await readFile(previous,'utf8'));
  const report=await rendererCapacity(await readAssets(),baseline);
  const plates={};
  for (const name of deliveryPlates) plates[name]=(await companionPlate(name)).length;
  report.companion={deferredSourceUnits:(await companionSource({deferPlates:true})).length,base64Units:plates};
  const {packageCapacity}=await import('./package-capacity.mjs');
  report.packages=await packageCapacity(undefined,baseline?.packages);
  report.warnings.push(...report.packages.bundle.warnings);
  console.log(JSON.stringify(report,null,2));
}
