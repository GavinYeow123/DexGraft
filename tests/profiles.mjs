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
export const browserGroups = ['quick','light','rail','panel','composer','settings','speed','compaction','stats','model','binding','watch','full'];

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
  'Test.cmd [quick | light | standard [module] | focus [module] | full] [--plan]',
  '  standard  '+Object.keys(standard).join(' | ')+'  (default settings)',
  '  focus     '+Object.keys(focus).join(' | ')+'  (default data)',
  'Test-UI.cmd ['+browserGroups.join(' | ')+'] [--plan]',
  'Default: light. All profiles use isolated fixtures. --plan prints the commands without running them.'
].join('\n');

export function plan(args, files=[]) {
  const preview=args.includes('--plan');
  const [level='light',module,...extra]=args.filter(a=>a!=='--plan');
  let unit=[],group=level;
  if (extra.length || args.filter(a=>a==='--plan').length>1) throw Error('Too many arguments');
  if (level==='standard' || level==='focus') {
    const map=level==='standard'?standard:focus;
    const name=module ?? (level==='standard'?'settings':'data');
    if (!Object.hasOwn(map,name)) throw Error('Unknown '+level+' module '+name);
    unit=map[name];
    group=({overview:'rail',pricing:'rail',export:'stats','local-stats':'stats',data:'binding',context:'panel',quota:'panel'})[name] || name;
  } else if (level==='ui') {
    group=module ?? 'light';
  } else {
    if (module || !['quick','light','full'].includes(level)) throw Error('Unknown test profile or extra argument');
    if (level==='full') {
      const tests=files.filter(name=>name.endsWith('.test.mjs')).sort();
      if (!tests.includes('core.test.mjs')) throw Error('Missing core.test.mjs');
      unit=[...tests,'rail-entry.mjs'];
    }
  }
  if (!browserGroups.includes(group)) throw Error('Unknown browser group '+group);
  const steps=[];
  if (unit.length) steps.push(['--test','--test-reporter=spec',...unit.map(name=>'tests/'+name)]);
  steps.push(['tests/browser.mjs','--fixture-only','--group='+group]);
  return {level,group,preview,steps};
}
