// The load cache for the rules worker (apps/game/src/data/rulesWorker.ts): the ruleset and the skin UI documents it builds are the
// other big piece of a load (the whole object catalogue goes through the importer). Same namespace as the import worker's entries.
import { findBaseDirectory } from '@threat-command/importer';
import type { DataDirectory } from '@threat-command/importer';
import { directoryFromInput } from '../data/directory';
import type { DirectoryInput } from '../data/directory';
import { cacheNamespace } from './fingerprint';
import type { CacheRequest } from './fingerprint';
import type { CacheStore } from './store';

export interface RulesCacheDeps {
  request: CacheRequest | undefined;
  zh: DirectoryInput;
  base: DirectoryInput | null;
  profile: 'stock' | 'installed';
  openStore(): Promise<CacheStore | null>;
  log?: (line: string) => void;
  now?: () => number;
  /** Receives the background write of a miss, so a caller that is about to end its worker can wait for it first. */
  track?: (write: Promise<void>) => void;
}

/** The value `compute` made, or the one stored for this install and importer build. `compute` runs on a miss and its value is stored in the background. */
export async function withRulesCache<T>(deps: RulesCacheDeps, compute: () => Promise<T>): Promise<T> {
  const log = deps.log ?? (() => undefined);
  const now = deps.now ?? (() => Date.now());
  const store = deps.request === undefined ? null : await deps.openStore().catch(() => null);
  if (deps.request === undefined || store === null) return compute();
  const t0 = now();
  const zh: DataDirectory = directoryFromInput(deps.zh);
  const base = deps.base ? directoryFromInput(deps.base) : await findBaseDirectory(zh);
  const key = `${await cacheNamespace(deps.request, zh, base, deps.profile)}e/rules`;
  const [hit] = await store.getMany([key]);
  if (hit !== undefined) {
    log(`[cache] hit rules (${now() - t0} ms)`);
    return (hit as { v: T }).v;
  }
  const value = await compute();
  const write = store.putMany([[key, { v: value }]]).then(
    () => log('[cache] stored rules'),
    (e: unknown) => log(`[cache] could not store rules: ${e instanceof Error ? e.message : String(e)}`),
  );
  deps.track?.(write);
  log(`[cache] miss rules (${now() - t0} ms)`);
  return value;
}
