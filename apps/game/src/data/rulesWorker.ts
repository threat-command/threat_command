// Rules worker: opens the game data (dev endpoint, folder picker input) and builds the gen.rules/1 ruleset in the browser
// (about a second, `importPacks` with `only: 'rules'`). The viewer's import worker converts units; this one only does rules.
import { MemoryPackWriter, ZERO_HOUR_PACK_LAYOUT, findBaseDirectory, importPacks, openGameData } from '@threat-command/importer';
import { directoryFromInput } from '@threat-command/client/data/directory';
import type { DirectoryInput } from '@threat-command/client/data/directory';
import type { UiCameosV0, UiImagesV0, UiStringsV0 } from '@threat-command/packs';
import { withRulesCache } from '@threat-command/client/cache/cachedRules';
import type { CacheRequest } from '@threat-command/client/cache/fingerprint';
import { openIdbCacheStore } from '@threat-command/client/cache/store';
import type { CacheStore } from '@threat-command/client/cache/store';

/** `cache` turns the load cache on (packages/client/src/cache): the ruleset is then read from storage when the install and importer build are unchanged. */
export type RulesRequest = { t: 'rules'; zh: DirectoryInput; base: DirectoryInput | null; profile: 'stock' | 'installed'; cache?: CacheRequest };
/** The skin UI documents the importer's UI step wrote (docs/formats/ui.md) and the PNG of each atlas page they use. */
export interface UiDocs { images: UiImagesV0; cameos: UiCameosV0; strings: UiStringsV0; atlases: Record<string, Uint8Array> }

export type RulesReply =
  | { t: 'rules'; files: Record<string, { entries: unknown[] }>; ui: UiDocs | null; propertiesUnaccounted: number; elapsedMs: number }
  | { t: 'error'; message: string };

const dec = new TextDecoder();

/** The install's converted packs are named by the importer; this worker reads the ruleset and the skin UI documents out of its memory writer. */
const RULES_FILE = new RegExp(`^${ZERO_HOUR_PACK_LAYOUT.rules}/rules/([a-zA-Z]+)\\.json$`);
const ATLAS_FILE = new RegExp(`^${ZERO_HOUR_PACK_LAYOUT.skin}/ui/atlas/([a-z0-9_]+)\\.png$`);

/** Writes the cache started for the last build; the worker waits for them before it closes (the page no longer terminates it). */
const writes: Promise<void>[] = [];

export function buildRules(req: RulesRequest): Promise<Extract<RulesReply, { t: 'rules' }>> {
  return buildRulesWith(req, openIdbCacheStore);
}

/** `buildRules` with the store opener named (tests hand it an in-memory store). */
export async function buildRulesWith(req: RulesRequest, openStore: () => Promise<CacheStore | null>): Promise<Extract<RulesReply, { t: 'rules' }>> {
  const t0 = Date.now();
  const built = await withRulesCache<Omit<Extract<RulesReply, { t: 'rules' }>, 't' | 'elapsedMs'>>(
    { request: req.cache, zh: req.zh, base: req.base, profile: req.profile, openStore, log: (line: string) => console.log(line), track: (w: Promise<void>) => { writes.push(w); } },
    () => buildRulesUncached(req),
  );
  return { t: 'rules', ...built, elapsedMs: Date.now() - t0 };
}

async function buildRulesUncached(req: RulesRequest): Promise<Omit<Extract<RulesReply, { t: 'rules' }>, 't' | 'elapsedMs'>> {
  const zh = directoryFromInput(req.zh);
  const base = req.base ? directoryFromInput(req.base) : await findBaseDirectory(zh);
  const data = await openGameData(zh, base, { profile: req.profile });
  const writer = new MemoryPackWriter();
  const result = await importPacks(data, { writer, profile: req.profile, rules: {}, only: 'rules' });
  const files: Record<string, { entries: unknown[] }> = {};
  const atlases: Record<string, Uint8Array> = {};
  for (const [path, bytes] of writer.files) {
    const m = RULES_FILE.exec(path);
    if (m) files[m[1] as string] = JSON.parse(dec.decode(bytes)) as { entries: unknown[] };
    const a = ATLAS_FILE.exec(path);
    if (a) atlases[a[1] as string] = bytes;
  }
  const json = <T>(path: string): T | null => { const b = writer.files.get(path); return b === undefined ? null : (JSON.parse(dec.decode(b)) as T); };
  const images = json<UiImagesV0>(`${ZERO_HOUR_PACK_LAYOUT.skin}/ui/images.json`);
  const cameos = json<UiCameosV0>(`${ZERO_HOUR_PACK_LAYOUT.skin}/ui/cameos.json`);
  const strings = json<UiStringsV0>(`${ZERO_HOUR_PACK_LAYOUT.skin}/strings/en.json`);
  const ui = images && cameos && strings ? { images, cameos, strings, atlases } : null;
  return { files, ui, propertiesUnaccounted: result.rules?.report.totals.propertiesUnaccounted ?? -1 };
}

if (typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined') {
  const scope = globalThis as unknown as { postMessage(m: RulesReply): void; addEventListener(t: 'message', l: (ev: { data: RulesRequest }) => void): void; close(): void };
  scope.addEventListener('message', (ev) => {
    buildRules(ev.data).then(
      (r) => { scope.postMessage(r); void Promise.allSettled(writes.splice(0)).then(() => scope.close()); },
      (e: unknown) => { scope.postMessage({ t: 'error', message: e instanceof Error ? e.message : String(e) }); scope.close(); },
    );
  });
}
