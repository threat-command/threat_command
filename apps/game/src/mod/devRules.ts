// `?dev-data=1`: an install game's ruleset from the dev data endpoint (GEN_ZH_DATA on the dev or preview service), built in the game's rules worker
// with the load cache, the same request `GameDataSource` makes. Only the ruleset: the mod app opens no unit converter, no maps and no art.
// Dynamic-imported by `sources.ts`, so the page's graph never reaches it (the worker loads the importer in its own thread).
import type { ContentSet } from '@threat-command/client/content/contentSet';
import { probeDevData } from '@threat-command/client/data/httpDirectory';
import { devDataBase } from '@threat-command/client/data/serverInstall';
import importerBuild from 'virtual:gen-importer-build';
import type { RulesReply, RulesRequest } from '../data/rulesWorker';
import type { RulesLoad } from './sources';

export async function loadDevRules(set: ContentSet): Promise<RulesLoad> {
  const probe = await probeDevData();
  if (probe === null) return { kind: 'no-install', devData: false };
  const origin = location.origin;
  const cache = new URLSearchParams(location.search).get('cache') === 'off' ? undefined : { version: importerBuild };
  const req: RulesRequest = {
    t: 'rules', zh: { kind: 'http', baseUrl: devDataBase(origin, set.id) }, base: probe.base ? { kind: 'http', baseUrl: devDataBase(origin, 'base') } : null, profile: 'stock',
    ...(cache ? { cache } : {}),
  };
  const worker = new Worker(new URL('../data/rulesWorker.ts', import.meta.url), { type: 'module' });
  const files = await new Promise<Record<string, { entries: unknown[] }>>((resolve, reject) => {
    // the worker closes itself once it has written the load cache; it is not terminated here
    worker.addEventListener('message', (ev: MessageEvent<RulesReply>) => { if (ev.data.t === 'rules') resolve(ev.data.files); else reject(new Error(ev.data.message)); });
    worker.addEventListener('error', (ev) => { worker.terminate(); reject(new Error(ev.message || 'the rules worker failed')); });
    worker.postMessage(req);
  });
  return { kind: 'ok', files, source: 'dev-data', label: 'Dev data (GEN_ZH_DATA)' };
}
