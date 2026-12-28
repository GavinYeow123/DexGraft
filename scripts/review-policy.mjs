// Pick predecessors of the candidate, never the candidate itself. Keep the
// immutable pin catalog intact even when a ZIP is not required for this run.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {compareVersions} from '../src/update-package.mjs';
import {NATIVE_BASE} from '../src/settings.mjs';

export const exhaustive=()=>process.env.DEXGRAFT_HISTORY==='all'||process.env.DEXGRAFT_P1==='1'||
  process.env.DEXGRAFT_BASELINE==='1';
const stable=r=>/^v\d+\.\d+\.\d+$/.test(r.version);
const ids=rows=>rows.map(r=>r.id);
const newer=(a,b)=>compareVersions(b.version.slice(1),a.version.slice(1));
const inOrder=(rows,keep)=>rows.filter(r=>keep.has(r.id));

// The working catalog may still end at the previous public release when
// prepare runs. Compare against the public stable tags before handoff and
// again at publish. A beta or draft must never displace a supported release.
export function priorityTags(releases,latest){
  const tags=[...new Set(releases.filter(r=>!r.draft&&!r.prerelease&&stable({version:r.tag_name})).map(r=>r.tag_name))];
  const recent=tags.sort((a,b)=>compareVersions(b.slice(1),a.slice(1))).slice(0,3);
  assert(recent.length===3&&recent[0]===latest,'Check public stable release list and latest tag');
  return recent;
}

// NativeSwitch first walks the modern releases backwards, then the early
// sequence forwards, then the stateful R1 recovery + rejected previews.
// Keep adjacent transitions at the cuts and both mixed-launcher donors.
function partitions(rows,all,width){
  const names=ids(rows);
  if(all)return [names.slice(0,15),[names[4],...names.slice(15,27)],names.slice(26)];
  const special=rows.filter(r=>r.id==='r1'||r.id.startsWith('preview'));
  const early=rows.filter(r=>r.id.startsWith('beta')||stable(r)&&compareVersions(r.version.slice(1),'1.4.1')<0);
  const modern=rows.filter(r=>stable(r)&&compareVersions(r.version.slice(1),'1.4.1')>=0).reverse();
  const chain=[...modern,...early];
  const donors=chain.findIndex(r=>r.id==='stable1100')+1;
  let groups;
  if(width===4){
    // Approximate measured relative switch costs (modern 30s, early 24s).
    // Reserve ~126s for R1 and the rejected previews in the last lane.
    // Balance contiguous spans, charging each repeated boundary twice.
    const weight=chain.map((_,i)=>i<modern.length?5:4);
    const costs=[0];
    for(const n of weight)costs.push(costs.at(-1)+n);
    let best=Infinity,cuts;
    for(let a=Math.max(1,donors-1);a<chain.length-3;a++)
      for(let b=a+1;b<chain.length-2;b++)
        for(let c=b+1;c<chain.length-1;c++){
          const loads=[costs[a+1],costs[b+1]-costs[a],costs[c+1]-costs[b],costs.at(-1)-costs[c]+21];
          const score=Math.max(...loads)*10000+loads.reduce((sum,x)=>sum+x*x,0);
          if(score<best){best=score;cuts=[a,b,c]}
        }
    assert(cuts,'Cannot cover the four native lanes');
    const [a,b,c]=cuts;
    groups=[[...special,...chain.slice(c)],chain.slice(b,c+1),chain.slice(a,b+1),chain.slice(0,a+1)];
  }else{
    const cut=Math.ceil((chain.length+4)/3);
    const a=Math.max(cut,donors);
    const b=Math.min(chain.length-1,Math.ceil((chain.length+a+4)/2));
    groups=[[...special,...chain.slice(b)],chain.slice(a-1,b+1),chain.slice(0,a)];
  }
  const result=groups.map(group=>ids(inOrder(rows,new Set(ids(group)))));
  assert.deepEqual([...new Set(result.flat())].sort(),names.toSorted());
  for(let i=1;i<chain.length;i++)
    assert(result.some(lane=>lane.includes(chain[i-1].id)&&lane.includes(chain[i].id)),'Missing adjacent switch');
  assert(result[0].includes(chain.at(-1).id)&&ids(special).every(id=>result[0].includes(id)));
  assert(result.some(group=>['stable1100','stable1121'].every(id=>group.includes(id))));
  return result;
}

export function historyPlan(rows,all=exhaustive(),width=3){
  assert(width===3||width===4);
  assert.equal(new Set(ids(rows)).size,rows.length,'Duplicate history ID');
  assert.equal(new Set(rows.map(r=>r.version)).size,rows.length,'Duplicate history version');
  const releases=rows.filter(stable).sort(newer);
  assert(releases.length>=3,'Three preceding stable releases are required');
  const recent=ids(releases.slice(0,3));
  const generations=new Map();
  for(const row of releases){
    assert(row.online&&/^\d+\.\d+\.\d+\.\d+$/.test(row.native),'Invalid stable predecessor '+row.id);
    if(!generations.has(row.native))generations.set(row.native,row.id);
  }
  const representatives=[...generations.values()];
  const focus=new Set([...recent,...representatives]);
  // Fixed exceptions exercise old recovery receipts, currency/UX downgrade
  // blocks, the mixed shell and the first signed V2 reader. Beta and preview
  // releases have independent trust and opt-out transitions.
  const nativeExceptions=['stable162','stable170','stable1100','stable1121'];
  const onlineExceptions=['stable1100','stable1121','online1130'];
  for(const id of [...nativeExceptions,...onlineExceptions])assert(rows.some(r=>r.id===id),'Missing boundary '+id);
  const native=rows.filter(r=>!r.onlineOnly&&(all||!stable(r)||focus.has(r.id)||nativeExceptions.includes(r.id)));
  const online=rows.filter(r=>r.online&&(all||!stable(r)||focus.has(r.id)||onlineExceptions.includes(r.id)));
  assert(nativeExceptions.every(id=>ids(native).includes(id))&&onlineExceptions.every(id=>ids(online).includes(id)));
  const required=new Set([...ids(native),...ids(online)]);
  // Select a real source for every distinct verifier, including obsolete
  // implementations that no longer need a full upgrade/rollback exercise.
  const key=r=>JSON.stringify([r.native,r.verifierSha256]);
  const available=new Set(inOrder(rows,required).map(key));
  for(const row of rows){
    if(!available.has(key(row))){required.add(row.id);available.add(key(row))}
  }

  // Without original archives, the CI fixture runs today's code. Cover both
  // ends of every distinct channel, rollback and update-protocol class.
  const classes=new Map(),synthetic=new Set(recent);
  for(const row of rows.filter(r=>r.online).sort(newer)){
    const kind=[stable(row),row.native===NATIVE_BASE,compareVersions(row.version.slice(1),'1.4.1')>=0].join('/');
    if(!classes.has(kind))synthetic.add(row.id);
    classes.set(kind,row.id);
    if(all)synthetic.add(row.id);
  }
  for(const id of classes.values())synthetic.add(id);
  return {mode:all?'all':'focused',recent,representatives,required:ids(inOrder(rows,required)),
    native:ids(native),online:ids(online),synthetic:ids(inOrder(rows,synthetic)),lanes:partitions(native,all,width)};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const history=JSON.parse(await readFile(new URL('./review-history.json',import.meta.url)));
  console.log(JSON.stringify(historyPlan(history,exhaustive(),process.argv.includes('--four-lanes')?4:3)));
}
