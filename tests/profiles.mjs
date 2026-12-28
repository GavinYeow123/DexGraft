// Keep the release run exhaustive. A *.cases.mjs file is already imported by core.test.mjs.
const standard = {
  context: ['composition.test.mjs','children.test.mjs','projection.test.mjs'],
  settings: ['settings.test.mjs'],
  panel: ['settings.test.mjs'],
  quota: ['quota-pace.test.mjs','quota-history.test.mjs','quota-reader.test.mjs','quota-refresh.test.mjs','settings.test.mjs'],
  composer: ['speed.cases.mjs'],
  speed: ['speed.cases.mjs','insights.cases.mjs','speed-trend.test.mjs','speed-extras.test.mjs'],
  compaction: ['telemetry.test.mjs'],
  stats: ['local-stats.cases.mjs','export.cases.mjs'],
  export: ['export.cases.mjs'],
  'local-stats': ['local-stats.cases.mjs'],
  model: ['model-cache.test.mjs'],
  rail: ['sidebar.test.mjs','rail-entry.mjs'],
  overview: ['overview.test.mjs','overview-cache.test.mjs'],
  pricing: ['cost.test.mjs','price-feed.test.mjs']
};
const focus = {
  data: ['telemetry.test.mjs','overview.test.mjs','overview-cache.test.mjs','model-cache.test.mjs','local-stats.cases.mjs','insights.cases.mjs','speed.cases.mjs'],
  binding: ['telemetry.test.mjs','sidebar.test.mjs'],
  watch: ['telemetry.test.mjs','settings.test.mjs']
};
export const browserGroups = ['quick','light','english','rail','rail-tools','panel','panel-quota','panel-body','composer','settings','speed','compaction','stats','model','binding','watch','watch-session','full'];

export function browserGroup(args) {
  let group;
  for (const arg of args) {
    if (arg==='--fixture-only' || /^--capture(?:-(?:layout|[0-9]{3}))?$/.test(arg)) continue;
    if (group) throw Error('Only one browser group is allowed');
    if (arg==='--rail-only') group='rail';
    else if (arg.startsWith('--group=')) group=arg.slice(8);
    if (!browserGroups.includes(group)) throw Error('Unknown browser option '+arg);
  }
  return group || 'full'; // Preserve the original direct browser.mjs invocation.
}

export const help = [
  'Test.cmd [quick | light | standard [module ...] | focus [module] | full] [--plan]',
  '  standard  '+Object.keys(standard).join(' | ')+'  (default settings, deduplicates files and UI groups)',
  '  focus     '+Object.keys(focus).join(' | ')+'  (default data)',
  'Test.cmd unit <test filename> [...]  (diagnostics only, no UI)',
  'node tests/run.mjs full-unit  (the exact unit portion of full)',
  'Test-UI.cmd ['+browserGroups.join(' | ')+'] [--plan]',
  'Default: light. All profiles use isolated fixtures. --plan prints the commands without running them.',
  'DEXGRAFT_SERIAL=1 restores sequential execution. Focused reruns do not replace a full pass.'
].join('\n');

const groupFor={overview:'rail',pricing:'rail',export:'stats','local-stats':'stats',data:'binding',context:'panel',quota:'panel'};
const unitFile=name=>/^(?:[a-z0-9-]+\.(?:test|cases)|rail-entry)\.mjs$/.test(name);

export function plan(args, files=[]) {
  const preview=args.includes('--plan');
  const [level='light',...modules]=args.filter(a=>a!=='--plan');
  if (args.filter(a=>a==='--plan').length>1 ||
      modules.length>1 && !['standard','unit'].includes(level)) throw Error('Too many arguments');
  const unit=new Set(),groups=new Set();
  if (level==='standard' || level==='focus') {
    const map=level==='standard'?standard:focus;
    if (!modules.length) modules.push(level==='standard'?'settings':'data');
    for (const name of modules) {
      if (!Object.hasOwn(map,name)) throw Error('Unknown '+level+' module '+name);
      for (const file of map[name]) unit.add(file);
      groups.add(groupFor[name] || name);
    }
  } else if (level==='unit') {
    if (!modules.length) throw Error('Missing unit test filename');
    for (const name of modules) {
      if (!unitFile(name) || !files.includes(name)) throw Error('Unknown test file '+name);
      unit.add(name);
    }
    // core already imports every .cases.mjs suite.
    if (unit.has('core.test.mjs')) for (const name of unit) if (name.endsWith('.cases.mjs')) unit.delete(name);
  } else if (level==='ui') {
    groups.add(modules[0] ?? 'light');
  } else {
    if (modules.length || !['quick','light','full','full-unit'].includes(level)) throw Error('Unknown test profile or extra argument');
    if (level==='full'||level==='full-unit') {
      const tests=files.filter(name=>name.endsWith('.test.mjs')).sort();
      if (!tests.includes('core.test.mjs')) throw Error('Missing core.test.mjs');
      for (const name of [...tests,'rail-entry.mjs']) unit.add(name);
    }
    if(level!=='full-unit')groups.add(level);
  }
  const steps=[];
  if (unit.size) steps.push(['--test','--test-reporter=spec',...[...unit].map(name=>'tests/'+name)]);
  for (const group of groups) {
    if (!browserGroups.includes(group)) throw Error('Unknown browser group '+group);
    steps.push(['tests/browser.mjs','--fixture-only','--group='+group]);
  }
  return {level,group:[...groups].join('+')||'unit',preview,steps};
}

// Preserve the full browser's single CDP session and ordered state transitions.
// Only independent processes overlap. In serial mode retain Node's old defaults.
export function batches(steps,{serial,hosted,cores}) {
  const width=serial?1:2;
  const limit=hosted?2:serial?0:Math.max(1,Math.min(4,cores-1));
  const result=[];
  for (const [i,step] of steps.entries()) {
    if (i%width===0) result.push([]);
    result.at(-1).push(step[0]==='--test' && limit?
      [step[0],'--test-concurrency='+limit,...step.slice(1)]:step);
  }
  return result;
}

// A failure in a case imported by core is also independently reproducible.
// This hint never controls pass/fail, which comes from the child exit status.
export function failureFile(line,files) {
  const name=/\btest at (?:.*[\\/])?([\w.-]+\.mjs):\d+:\d+/.exec(line)?.[1];
  return name && unitFile(name) && files.includes(name) ? name : null;
}
