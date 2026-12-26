// An install game's ruleset from the player's stored install (docs/plans/two-paths.md 5.1): the library the front door and the game read
// (`inspectLibrary`), opened with `StoredGameData`, which never loads the importer (apps/game/tests/playPath.test.ts). Only `buildRules` is called: no units,
// maps or art are opened. Dynamic-imported by `sources.ts`.
import type { ContentSet } from '@threat-command/client/content/contentSet';
import { installLayout, inspectLibrary } from '../intake/library';
import { StoredGameData } from '../data/storeGameData';
import type { RulesLoad } from './sources';

export async function loadStoredRules(set: ContentSet, request: boolean): Promise<RulesLoad> {
  const lib = await inspectLibrary({ request });
  if (lib.kind === 'unavailable') return { kind: 'error', message: lib.reason };
  if (lib.kind === 'none') {
    const { probeDevData } = await import('@threat-command/client/data/httpDirectory');
    return { kind: 'no-install', devData: (await probeDevData()) !== null };
  }
  if (lib.kind === 'needs-permission') return { kind: 'needs-permission', folder: lib.folderName };
  const data = new StoredGameData(lib.store, lib.install.root, set.label, installLayout());
  const files = await data.buildRules();
  return { kind: 'ok', files: files as unknown as Record<string, { entries: unknown[] }>, source: 'install', label: lib.store.label };
}
