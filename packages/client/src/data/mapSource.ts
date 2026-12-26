// Where maps come from. The viewer only ever sees `LoadedMap`: a map's logic and look documents, the pack holding its images, and the shared
// skin pack holding terrain textures and object models. The import worker and the in-code synthetic maps both produce that.
import type { Diagnostic } from '@threat-command/importer';
// a leaf module (one constant): the play path may import it, which `@threat-command/importer` itself it may not
import { ZERO_HOUR_PACK_LAYOUT } from '@threat-command/importer/layout';
import type { PackLayout } from '../content/contentSet';
import { MemoryPackSource, validateMap, validateMapIndex, validateMapLook, type MapIndexV0, type MapLookV0, type MapV0, type PackSource, type ValidationResult } from '@threat-command/packs';
import type { WorkerClient } from '../worker/client';

export interface LoadedMap {
  id: string;
  map: MapV0;
  look: MapLookV0;
  /** The game's maps pack: `map.heights`, `look.cells` and any other file the map documents name, by pack-relative path. */
  mapPack: PackSource;
  /** The shared skin pack: terrain textures, water files, object models and visual states. */
  skinPack: PackSource;
  diagnostics: Diagnostic[];
}

/**
 * Sorts the files a map conversion returns (paths qualified by pack directory) into the maps pack and the skin pack, each by its pack-relative path, and finds the directory of the map's
 * own `map.json` (`maps/<slug>/`), or null when there is none.
 */
export function routeMapFiles<B extends Uint8Array | ArrayBuffer>(files: readonly (readonly [string, B])[], layout: PackLayout): { maps: [string, B][]; skin: [string, B][]; mapDir: string | null } {
  const mapsPrefix = `${layout.maps}/`;
  const skinPrefix = `${layout.skin}/`;
  const maps: [string, B][] = [];
  const skin: [string, B][] = [];
  for (const [path, buf] of files) {
    if (path.startsWith(mapsPrefix)) maps.push([path.slice(mapsPrefix.length), buf]);
    else if (path.startsWith(skinPrefix)) skin.push([path.slice(skinPrefix.length), buf]);
  }
  const mapPath = maps.map(([p]) => p).find((p) => p.startsWith('maps/') && p.endsWith('/map.json'));
  return { maps, skin, mapDir: mapPath === undefined ? null : mapPath.slice(0, -'map.json'.length) };
}

export interface MapSource {
  readonly label: string;
  maps(onProgress?: (text: string) => void): Promise<MapIndexV0>;
  load(id: string, onProgress?: (text: string) => void): Promise<LoadedMap>;
}

const OBJECT_BATCH = 24;
const dec = new TextDecoder();

function describeErrors(r: ValidationResult<unknown>): string {
  return r.errors.slice(0, 5).map((e) => `${e.path}: ${e.message}`).join('; ');
}

function parseJson<T>(bytes: Uint8Array, what: string, validate: (v: unknown) => ValidationResult<T>): T {
  const r = validate(JSON.parse(dec.decode(bytes)));
  if (!r.ok || r.value === undefined) throw new Error(`${what} is invalid: ${describeErrors(r)}`);
  return r.value;
}

/** Checks a maps.json the worker sent against the real validator. */
export function checkMapIndex(v: unknown): MapIndexV0 {
  const r = validateMapIndex(v);
  if (!r.ok || r.value === undefined) throw new Error(`the worker returned an invalid map index: ${describeErrors(r)}`);
  return r.value;
}

/** Maps converted on demand by the import worker. Files accumulate in memory packs; the skin pack is shared with the unit view. */
export class WorkerMapSource implements MapSource {
  private readonly mapPack = new MemoryPackSource();
  /** `layout` names the packs the worker's files are qualified by; the importer's own names unless the source is another game's. */
  constructor(readonly label: string, private readonly client: WorkerClient, readonly skinPack: MemoryPackSource, private readonly layout: PackLayout = ZERO_HOUR_PACK_LAYOUT) {}

  async maps(onProgress?: (text: string) => void): Promise<MapIndexV0> {
    return checkMapIndex(await this.client.maps((p) => onProgress?.(`${p.phase}...`)));
  }

  /** Converts the objects (visual states, models, textures) into the skin pack; ids whose files are already there still come back as visual states. */
  async prepareObjects(ids: readonly string[], onProgress?: (text: string) => void): Promise<Diagnostic[]> {
    const diagnostics: Diagnostic[] = [];
    for (let i = 0; i < ids.length; i += OBJECT_BATCH) {
      const batch = ids.slice(i, i + OBJECT_BATCH);
      onProgress?.(`Converting objects ${Math.min(i + batch.length, ids.length)}/${ids.length}`);
      const r = await this.client.convertUnits([...batch]);
      for (const [path, buf] of r.files) this.skinPack.set(path, buf);
      diagnostics.push(...r.diagnostics);
    }
    return diagnostics;
  }

  async load(id: string, onProgress?: (text: string) => void): Promise<LoadedMap> {
    onProgress?.('Converting the map...');
    const r = await this.client.convertMap(id, (p) => onProgress?.(`${p.phase} ${p.done}/${p.total}`));
    const routed = routeMapFiles(r.files, this.layout);
    for (const [path, buf] of routed.maps) this.mapPack.set(path, buf);
    for (const [path, buf] of routed.skin) this.skinPack.set(path, buf);
    if (routed.mapDir === null) throw new Error(`the importer returned no map.json for ${id}`);
    const dir = routed.mapDir;
    const map = parseJson<MapV0>(await this.mapPack.read(`${dir}map.json`), `${dir}map.json`, validateMap);
    const look = parseJson<MapLookV0>(await this.mapPack.read(`${dir}look.json`), `${dir}look.json`, validateMapLook);
    const diagnostics = [...r.diagnostics, ...(await this.prepareObjects(r.objectIds, onProgress))];
    return { id, map, look, mapPack: this.mapPack, skinPack: this.skinPack, diagnostics };
  }
}

/** Maps built in code (no game data): the synthetic maps of `dev/syntheticMap.ts`. */
export class MemoryMapSource implements MapSource {
  constructor(readonly label: string, private readonly index: MapIndexV0, private readonly build: (id: string) => Promise<LoadedMap>) {}
  async maps(): Promise<MapIndexV0> { return this.index; }
  async load(id: string): Promise<LoadedMap> {
    if (!this.index.maps.some((m) => m.id === id)) throw new Error(`unknown map ${id}`);
    return this.build(id);
  }
}
