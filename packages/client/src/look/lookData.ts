// Owner: WP-C (World look, UI importer, music and audio links). Where the look subsystems get skin documents, generated files (textures, music) and the look of the map on screen.
// The phase-0 factories receive a `LookSceneContext` with no data access, so the game's data source registers itself here when the install is opened (apps/game/src/data/gameData.ts).
// Every read is cached by key (a missing document or file is cached too, so a subsystem asks once). Nothing here throws: a source that is absent or fails answers null, and the subsystem
// draws nothing (the old-pack rule, plan section 12).
import type { MapLookV0 } from '@threat-command/packs';

export interface LookDataSource {
  skinDoc(doc: string, key?: string): Promise<unknown | null>;
  skinFile(path: string): Promise<Uint8Array | null>;
  /** The `look.json` of a map by its id (`pk.bitter-winter`), or null. */
  mapLook(mapId: string): Promise<MapLookV0 | null>;
}

let source: LookDataSource | null = null;
const docs = new Map<string, Promise<unknown | null>>();
const files = new Map<string, Promise<Uint8Array | null>>();
const looks = new Map<string, Promise<MapLookV0 | null>>();

/** The game's data source; called again when another install is opened (the caches are dropped). */
export function setLookDataSource(s: LookDataSource | null): void {
  source = s;
  docs.clear();
  files.clear();
  looks.clear();
}

const guard = <T>(p: () => Promise<T | null>): Promise<T | null> => p().catch(() => null);

export const lookData = {
  get available(): boolean { return source !== null; },
  doc<T>(doc: string, key?: string): Promise<T | null> {
    if (source === null) return Promise.resolve(null);
    const k = `${doc}:${key ?? ''}`;
    let p = docs.get(k);
    if (p === undefined) { p = guard(() => source!.skinDoc(doc, key)); docs.set(k, p); }
    return p as Promise<T | null>;
  },
  file(path: string): Promise<Uint8Array | null> {
    if (source === null) return Promise.resolve(null);
    let p = files.get(path);
    if (p === undefined) { p = guard(() => source!.skinFile(path)); files.set(path, p); }
    return p;
  },
  mapLook(mapId: string): Promise<MapLookV0 | null> {
    if (source === null) return Promise.resolve(null);
    let p = looks.get(mapId);
    if (p === undefined) { p = guard(() => source!.mapLook(mapId)); looks.set(mapId, p); }
    return p;
  },
};
