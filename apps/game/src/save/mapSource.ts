// A save keeps its map (docs/formats/save.md `start.mapSource`): the map's source folder, packed. A generated map is otherwise made again from its seed when the save loads, and any change
// to the generator changes the map (a different `logicHash`), so the save would be refused. A load plays the saved source when there is one and makes the map again only when there is
// none (a save from before this) or the source cannot be read. Pure apart from the compression streams; browser and Node.
import { readTar, writeTar } from '@threat-command/mapkit';
import { packBytes, unpackBytes } from '@threat-command/client/save/pack';

export const MAP_SOURCE_FILES = ['map.json', 'height.png', 'paint.png', 'passability.png'] as const;

/** What `start.mapSource` holds. `sourceHash` is the map's (informational); `data` is the four source files as a ustar, gzip, base64. */
export interface SavedMapSource { v: 1; sourceHash: string; data: string }

export async function packMapSource(files: Readonly<Record<string, Uint8Array>>, sourceHash: string): Promise<SavedMapSource> {
  const only: Record<string, Uint8Array> = {};
  for (const n of MAP_SOURCE_FILES) {
    const b = files[n];
    if (b === undefined) throw new Error(`map source: ${n} is missing`);
    only[n] = b;
  }
  return { v: 1, sourceHash, data: await packBytes(writeTar(only)) };
}

/** The source files of a saved map; throws when the data is not what `packMapSource` made. */
export async function unpackMapSource(saved: SavedMapSource): Promise<Record<string, Uint8Array>> {
  if (saved.v !== 1 || typeof saved.data !== 'string') throw new Error('map source: not a version this build reads');
  const files = readTar(await unpackBytes(saved.data));
  for (const n of MAP_SOURCE_FILES) if (files[n] === undefined) throw new Error(`map source: ${n} is missing`);
  return files;
}

/** The `start.mapSource` of a save's start descriptor, when it has a well-formed one. */
export function savedMapSourceOf(start: Readonly<Record<string, unknown>>): SavedMapSource | null {
  const m = start.mapSource as Partial<SavedMapSource> | null | undefined;
  return m !== undefined && m !== null && m.v === 1 && typeof m.data === 'string' && typeof m.sourceHash === 'string' ? (m as SavedMapSource) : null;
}

/** The generator versions a save made before it embedded its map may have been drawn with, newest first: 1.12.0 changed 1.11.0's maps (docs/plans/gen-routes-1.12.md), 1.11.0 changed the river maps of 1.10.0, 1.10.0 those of 1.9.0. */
const LEGACY_GENERATORS = ['1.11.0', '1.10.0', '1.9.0'] as const;

/**
 * Prefer the embedded map, then the current pick. For a legacy generated 2050 start, try the earlier generators, newest first (`LEGACY_GENERATORS`), if the current map does not match.
 * If neither matches, return the current map so the caller's final hash check can report the original mismatch.
 */
export async function mapOfSave<R extends { logicHash: string }>(
  start: Readonly<Record<string, unknown>>, logicHash: string | null,
  compileSource: (files: Record<string, Uint8Array>) => Promise<R>, regenerate: (version?: string) => Promise<R>,
): Promise<R> {
  const saved = savedMapSourceOf(start);
  if (saved !== null) {
    try {
      const r = await compileSource(await unpackMapSource(saved));
      if (logicHash === null || r.logicHash === logicHash) return r;
    } catch { /* an unreadable source: the map is made again, and the check after says if it is the same map */ }
  }
  const current = await regenerate();
  const setup = start.setup as { map?: { source?: unknown } } | null | undefined;
  if (typeof logicHash === 'string' && logicHash.length > 0 && current.logicHash !== logicHash && start.kind === '2050.skirmish' && setup?.map?.source === 'generate') {
    for (const version of LEGACY_GENERATORS) {
      try {
        const legacy = await regenerate(version);
        if (legacy.logicHash === logicHash) return legacy;
      } catch { /* Keep the original mismatch if the old generator cannot make the map. */ }
    }
  }
  return current;
}
