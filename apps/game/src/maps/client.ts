// The page side of the map worker: the palette and biome documents of the build, the committed core sources, and a promise per request.
import type { MapBiomeV0, MapGenSettingsV0, MapPaletteV0, RoadTypesV0 } from '@threat-command/packs';
import type { GeneratedMapResult, MapRequest, MapResponse } from './protocol';

// content/maps is outside this app's rootDir: a glob bundles the files the checkout has
const documents = import.meta.glob('../../../../content/maps/{palettes,biomes}/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
// the road types the 2050 world pack draws (`content/packs/u2050-world/roads.json`): a generated map's roads name one of them, and the compiled `roads.json` carries its atlas path
const worldRoads = import.meta.glob('../../../../content/packs/u2050-world/roads.json', { eager: true, import: 'default' }) as Record<string, RoadTypesV0>;
export const WORLD_ROAD_TYPES: RoadTypesV0 | undefined = Object.values(worldRoads)[0];
const coreFiles = import.meta.glob('../../../../content/maps/core/*/*', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>;

export function paletteOf(id: string): MapPaletteV0 {
  const key = Object.keys(documents).find((k) => k.endsWith(`/palettes/${id}.json`));
  if (key === undefined) throw new Error(`this build has no map palette "${id}" (content/maps/palettes/${id}.json)`);
  return documents[key] as MapPaletteV0;
}

export function biomeOf(id: string): MapBiomeV0 {
  for (const [k, v] of Object.entries(documents)) if (k.includes('/biomes/') && (v as { id?: string }).id === id) return v as MapBiomeV0;
  throw new Error(`this build has no map biome "${id}" (content/maps/biomes)`);
}

/** The slugs of the committed core maps (`content/maps/core/<slug>`), for the editor's library. */
export function coreSlugs(): string[] {
  return [...new Set(Object.keys(coreFiles).map((k) => /\/core\/([^/]+)\//.exec(k)?.[1]).filter((s): s is string => s !== undefined))].sort();
}

/** The `meta` and grid of a committed core map, read from its `map.json` alone (the library card needs no rasters). `size` is the playable extent in world units. */
export async function coreSummary(slug: string): Promise<{ id: string; title: string; players: number; sizeClass: string; generated: boolean; logicHash: null; size: [number, number]; biome: string }> {
  const key = Object.keys(coreFiles).find((k) => k.endsWith(`/core/${slug}/map.json`));
  if (key === undefined) throw new Error(`this build has no core map "${slug}"`);
  const res = await fetch(await (coreFiles[key] as () => Promise<string>)());
  const doc = (await res.json()) as { meta: { id: string; title: string; sizeClass: string; biome: string; lineage: { generator: unknown } }; players: unknown[]; grid: { samplesX: number; samplesY: number; border: number } };
  const g = doc.grid;
  return {
    id: doc.meta.id, title: doc.meta.title, players: doc.players.length, sizeClass: doc.meta.sizeClass, generated: doc.meta.lineage.generator !== null, logicHash: null,
    size: [(g.samplesX - 1 - 2 * g.border) * 10, (g.samplesY - 1 - 2 * g.border) * 10], biome: doc.meta.biome,
  };
}

export async function coreMeta(slug: string): Promise<{ id: string; title: string; players: number; sizeClass: string; generated: boolean; logicHash: null; size: [number, number] }> {
  const { biome: _biome, ...meta } = await coreSummary(slug);
  return meta;
}

/** The files of a committed core map source by file name (`map.json`, `height.png`, ...). */
export async function coreSource(slug: string): Promise<Record<string, Uint8Array>> {
  const out: Record<string, Uint8Array> = {};
  for (const [key, url] of Object.entries(coreFiles)) {
    const m = /\/core\/([^/]+)\/([^/]+)$/.exec(key);
    if (m === null || m[1] !== slug) continue;
    const res = await fetch(await url());
    if (!res.ok) throw new Error(`${key}: HTTP ${res.status}`);
    out[m[2] as string] = new Uint8Array(await res.arrayBuffer());
  }
  if (out['map.json'] === undefined) throw new Error(`this build has no core map "${slug}" (content/maps/core/${slug})`);
  return out;
}

// the map library a scenario's `{ ref, logicHash }` names (`npm run scenario --map-refs packages/mapkit/cli/mapRefs.ts` reads the same two folders): the core maps, and the fixture maps kept beside the scenarios that play them
const libraryFiles = import.meta.glob('../../../../content/maps/{core,fixtures}/*/*', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>;

/** The source folder of the library map whose `meta.id` is `ref`, and the palette it asks for (`meta.requires.palette`, else `fixture`); null when the build has no such map. */
export async function librarySourceByRef(ref: string): Promise<{ files: Record<string, Uint8Array>; palette: string } | null> {
  const folders = [...new Set(Object.keys(libraryFiles).map((k) => /\/(?:core|fixtures)\/[^/]+\//.exec(k)?.[0]).filter((f): f is string => f !== undefined))];
  for (const folder of folders) {
    const key = Object.keys(libraryFiles).find((k) => k.endsWith(`${folder}map.json`));
    if (key === undefined) continue;
    const doc = (await (await fetch(await (libraryFiles[key] as () => Promise<string>)())).json()) as { meta?: { id?: string; requires?: { palette?: string } } };
    if (doc.meta?.id !== ref) continue;
    const files: Record<string, Uint8Array> = {};
    for (const [k, url] of Object.entries(libraryFiles)) {
      const m = /\/(?:core|fixtures)\/[^/]+\/([^/]+)$/.exec(k);
      if (m === null || !k.includes(folder) || !/\.(json|png)$/.test(m[1] as string)) continue;
      const res = await fetch(await url());
      if (!res.ok) throw new Error(`${k}: HTTP ${res.status}`);
      files[m[1] as string] = new Uint8Array(await res.arrayBuffer());
    }
    return { files, palette: doc.meta.requires?.palette ?? 'fixture' };
  }
  return null;
}

let nextId = 1;

type Body<T> = T extends unknown ? Omit<T, 'id'> : never;
function run(req: Body<MapRequest>): Promise<GeneratedMapResult> {
  const worker = new Worker(new URL('./generateWorker.ts', import.meta.url), { type: 'module' });
  const id = nextId++;
  return new Promise((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<MapResponse>) => {
      worker.terminate();
      if (e.data.ok) resolve(e.data.result); else reject(new Error(e.data.message));
    };
    worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message || 'the map worker failed')); };
    worker.postMessage({ ...req, id } as MapRequest);
  });
}

/** Generates a map in the worker from a seed and settings (the same code as `npm run map -- generate`), and compiles it. */
export function generateMapInWorker(settings: MapGenSettingsV0, paletteId: string, mapId?: string, version?: string): Promise<GeneratedMapResult> {
  const palette = paletteOf(paletteId);
  const biome = biomeOf(settings.biome ?? palette.biomes[0] ?? '');
  return run({ kind: 'generate', settings: { ...settings, biome: biome.id }, palette, biome, ...(mapId === undefined ? {} : { mapId }), ...(version === undefined ? {} : { version }), ...(WORLD_ROAD_TYPES === undefined ? {} : { roadTypes: WORLD_ROAD_TYPES }) });
}

/** Compiles a committed core source in the worker. */
export async function compileCoreInWorker(slug: string, paletteId: string): Promise<GeneratedMapResult> {
  return compileSourceInWorker(await coreSource(slug), paletteId);
}

/** Compiles a `gen.map-src/0` folder (`map.json`, `height.png`, ...) in the worker: a core map, or one of the player's own (WP-4F, the 2050 skirmish setup). */
export function compileSourceInWorker(files: Record<string, Uint8Array>, paletteId: string): Promise<GeneratedMapResult> {
  return run({ kind: 'source', files, palette: paletteOf(paletteId), ...(WORLD_ROAD_TYPES === undefined ? {} : { roadTypes: WORLD_ROAD_TYPES }) });
}
