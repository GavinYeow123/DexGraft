// V1 transport regression only. Keep the real controller, reader and UI with
// the v1.12.1 file list. New feature modules and artwork belong to the full
// V2 tests and must not silently enlarge these historical reader inputs.
import assert from 'node:assert/strict';
import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

export const study=['extra-read','extra-notes','extra-sip','extra-list'];
export const daily=['extra-yawn','extra-sleep','extra-peek'];
const files=[
  'agent-overview.js','agent-status.js','bridge.mjs','center.css','center.js',
  'children.mjs','compaction-ui.js','compaction.mjs','composition.mjs','context-ui.js',
  'context.css','cost.mjs','entry.cmd','export-ui.js','feature-ui.js',
  'full-update.mjs','insights-ui.js','insights.mjs','keke-art.mjs','keke-assets.mjs',
  'keke-ext.mjs','keke-failure.mjs','keke-host.mjs','keke-player.mjs','keke-skin.mjs',
  'keke-success.mjs','lifecycle.mjs','live-update.mjs','local-stats.mjs','locale-core.js',
  'locale-details-stats.js','locale-details.js','locale.js','model-cache-ui.js','model-cache.mjs',
  'native-transfer.mjs','network-env.mjs','overview-cache.mjs','overview.mjs','panel-ui.js',
  'panel.css','price-feed.mjs','privacy-ui.css','privacy-ui.js','privacy.mjs',
  'product-release.mjs','quota-chart.css','quota-chart.js','quota-history.mjs','quota-reader.mjs',
  'quota-refresh.mjs','quota-ui.css','quota-ui.js','rail-entry.js','release-source.mjs',
  'release-ui.css','release-ui.js','request-history.css','request-history.js','rollout.mjs',
  'runner.mjs','sessions-ui.js','settings.mjs','shortcuts.ps1','sidebar.mjs',
  'silent.ps1','speed-labels.mjs','speed.mjs','stats-ui.js','tasks-ui.js',
  'telemetry.mjs','thinking-words.js','thinking.js','timing.mjs','update-network.mjs',
  'update-package.mjs','updates.mjs','version-store.mjs','widget.css','widget.js',
  'windows.ps1'
];
// The v1.12.1 renderer registry was copied verbatim from 71c6658. Its relative
// imports resolve only in the install fixture, where the real adapter runs.
const renderer=await readFile(new URL('./v1-render.mjs',import.meta.url));
assert.equal(createHash('sha256').update(renderer).digest('hex'),
  'b959d0bf2a748cd33a65d51efd63f5b435bbe81f5cc91dde13b7c6f303cce0a7');
export async function copyV1Source(destination,{legacyArt=false,omitArt=[]}={}){
  await mkdir(destination,{recursive:true});
  const extras=legacyArt?[]:[...study,...daily].filter(id=>!omitArt.includes(id));
  for(const name of [...files,...extras.map(id=>'keke-'+id+'.mjs')]){
    await copyFile(new URL('../src/'+name,import.meta.url),join(destination,name));
  }
  await writeFile(join(destination,'render-assets.mjs'),renderer,{flag:'wx'});
}
