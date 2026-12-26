// Where the mod app reads a game's ruleset (plan docs/plans/mod-app.md 3.1). A game whose rules pack is committed (2050) is read from the bundle, through the
// same `PackContentSource` the game uses (`nativeRulesSource`), with the pack's files as raw text modules: no fetch, no install. A game whose rules come from
// the player's install (Zero Hour) is read from the stored install (`StoredGameData`, no importer) or, with `?dev-data=1`, from the dev data endpoint through
// the rules worker and the load cache, as the game does; both are dynamic imports, so the page's own graph never reaches the importer.
import type { ContentSet } from '@threat-command/client/content/contentSet';
import { PackNotFoundError } from '@threat-command/packs';
import type { PackSource } from '@threat-command/packs';
import type { RulesFiles } from '../data/gameData';
import { zhDataChoice } from '../frontDoor/dataSource';

// every committed rules pack's files, as text; a game loads only its own pack's chunks
const BUNDLED = import.meta.glob('../../../../content/packs/*/rules/*.json', { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>;
const PACKS = '../../../../content/packs/';

export type RulesLoad =
  | { kind: 'ok'; files: RulesFiles; source: 'bundle' | 'install' | 'dev-data'; label: string }
  | { kind: 'no-install'; devData: boolean }
  | { kind: 'needs-permission'; folder: string }
  | { kind: 'error'; message: string };

/** True when the build carries the game's rules pack (an engine-native game such as 2050). */
export function hasBundledRules(set: ContentSet): boolean {
  const prefix = `${PACKS}${set.layout.rules}/rules/`;
  return Object.keys(BUNDLED).some((k) => k.startsWith(prefix));
}

/** The bundled pack as a `PackSource` over its raw text modules (`rules/objects.json` -> bytes). */
function bundledPack(rulesPack: string): PackSource {
  const enc = new TextEncoder();
  const keyOf = (path: string): string => `${PACKS}${rulesPack}/${path}`;
  return {
    async read(path: string): Promise<Uint8Array> {
      const load = BUNDLED[keyOf(path)];
      if (load === undefined) throw new PackNotFoundError(path);
      return enc.encode(await load());
    },
    async has(path: string): Promise<boolean> { return BUNDLED[keyOf(path)] !== undefined; },
  } as PackSource;
}

/** Reads the game's ruleset files. `request` asks for folder permission (call it from a click). */
export async function loadRules(set: ContentSet, params: URLSearchParams, o: { request?: boolean } = {}): Promise<RulesLoad> {
  try {
    if (hasBundledRules(set)) {
      const { nativeRulesSource } = await import('../games/native2050');
      const files = await nativeRulesSource(set.label, set.layout, bundledPack(set.layout.rules)).buildRules();
      return { kind: 'ok', files, source: 'bundle', label: set.label };
    }
    if (params.get('dev-data') === '1') {
      const { loadDevRules } = await import('./devRules');
      return await loadDevRules(set);
    }
    // "Play from this server's install" on the front door is remembered per browser: the mod app reads the same source, with no URL parameter. A server that no longer answers falls
    // through to the browser's own install.
    if (zhDataChoice() === 'server' && params.get('data') !== 'store') {
      const { loadDevRules } = await import('./devRules');
      const dev = await loadDevRules(set);
      if (dev.kind !== 'no-install') return dev;
    }
    const { loadStoredRules } = await import('./storedRules');
    return await loadStoredRules(set, o.request === true);
  } catch (e) {
    return { kind: 'error', message: e instanceof Error ? e.message : String(e) };
  }
}
