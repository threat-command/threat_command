// A skin document read from a pack that is plain files (the engine-generic pack), by the play path's own copy of where each document lives (`SKIN_DOC_PATHS`, pinned to the importer registry
// by `apps/game/tests/skinDocPaths.test.ts`).
import type { PackSource } from '@threat-command/packs';
import { SKIN_DOC_PATHS } from '@threat-command/client/store/storeData';

/** A skin document of a pack as JSON; null when the pack has no such document (the look subsystems then draw nothing: the old-pack rule). */
export async function readSkinDoc(pack: PackSource, doc: string, key?: string): Promise<unknown | null> {
  const path = SKIN_DOC_PATHS[doc]?.(key);
  if (path === undefined || !(await pack.has(path))) return null;
  try { return JSON.parse(new TextDecoder().decode(await pack.read(path))) as unknown; } catch { return null; }
}
