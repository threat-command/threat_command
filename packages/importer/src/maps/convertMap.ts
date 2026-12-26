import { parseIni, ZERO_HOUR_INI_SYNTAX, decodeIniText, parseRawMap } from '@threat-command/formats';
import type { Vfs } from '@threat-command/formats';
import { stableJson } from '@threat-command/packs';
import type { TerrainTypesV0, WaterSettingsV0 } from '@threat-command/packs';
import type { Diagnostic, GameData } from '../contracts';
import { diagError, diagWarning } from '../diagnostics';
import { convertTexture, textureKey } from '../convert/textures';
import { missingTexturePng } from '../convert/placeholder';
import { fromIniDiagnostic } from '../ini/iniFiles';
import { ConversionSession } from '../pipeline/session';
import { resolveTexture } from '../source/assetPaths';
import type { ConvertMapFn, ConvertedMap } from './contracts';
import { ZERO_HOUR_PACK_LAYOUT } from '../packLayout';
import { convertRawMap, MAPS_PACK_ID } from './convertRaw';
import type { RawMapContext } from './convertRaw';
import { mapFiles } from './listMaps';
import type { ObjectLookup } from './objects';
import { loadFactionTable } from './players';
import type { FactionTable } from './players';
import { buildTerrainTypes, loadTerrainDocs, parseTerrainDocs, terrainVfsKey } from './terrainTypes';
import type { TerrainDef, TerrainTypesBuild } from './terrainTypes';
import { buildWater, loadWaterDoc, parseMapIni, textureRef } from './water';
import { ROADS_FILE, buildRoadTypes, findByName, loadRoadDocs, parseRoadDocs, readModelBytes } from './roads';
import type { RoadDefs, RoadsBuild } from './roads';
import type { WaterBuild } from './water';

export const SKIN_PACK_ID = ZERO_HOUR_PACK_LAYOUT.skin;
/** EA's default macro ("light map") texture, `LightMapTerrainTextureClass` (TerrainTex.cpp:650). */
export const MACRO_TEXTURE_NAME = 'TSNoiseUrb.tga';

const enc = new TextEncoder();

/** What every map needs from the install and that does not depend on the map: loaded once per VFS. */
export interface MapShared {
  terrainDefs: TerrainDef[];
  terrain: TerrainTypesBuild;
  water: WaterBuild;
  /** Roads.ini: the road and bridge templates (`zh-maps/roads.json`) and the INI definitions the map's point names are looked up in */
  roads: RoadsBuild;
  roadDefs: RoadDefs;
  factions: FactionTable;
  /** skin-relative texture paths -> the texture name to convert (water and macro textures) */
  diagnostics: Diagnostic[];
}

const sharedCache = new WeakMap<Vfs, Promise<MapShared>>();

export function loadMapShared(vfs: Vfs, language: string): Promise<MapShared> {
  let p = sharedCache.get(vfs);
  if (!p) {
    p = (async (): Promise<MapShared> => {
      const parsed = parseTerrainDocs(await loadTerrainDocs(vfs));
      const terrain = await buildTerrainTypes(vfs, parsed.defs);
      const water = buildWater(await loadWaterDoc(vfs), vfs, language);
      const factions = await loadFactionTable(vfs);
      const roadDefs = parseRoadDocs(await loadRoadDocs(vfs));
      const roads = await buildRoadTypes(roadDefs, vfs, language, (v, name) => readModelBytes(v, language, name));
      return { terrainDefs: parsed.defs, terrain, water, roads, roadDefs, factions, diagnostics: [...parsed.diagnostics, ...terrain.diagnostics, ...water.diagnostics, ...roads.diagnostics] };
    })();
    sharedCache.set(vfs, p);
  }
  return p;
}

export function objectLookupOf(index: { get(name: string): { name: string } | undefined; things: readonly { name: string }[]; fieldsOf(t: never): ReadonlyMap<string, { values: readonly string[] }> }): ObjectLookup {
  return {
    canonical: (name) => index.get(name)?.name ?? null,
    kindOf: (canonical) => {
      const thing = index.get(canonical);
      return thing ? (index.fieldsOf(thing as never).get('kindof')?.values ?? []).map((k) => k.toUpperCase()) : [];
    },
  };
}

async function readMapIni(vfs: Vfs, folder: string): Promise<{ doc: ReturnType<typeof parseIni> | undefined; diagnostics: Diagnostic[] }> {
  const key = `maps/${folder}/map.ini`;
  if (!vfs.get(key)) return { doc: undefined, diagnostics: [] };
  const doc = parseIni(decodeIniText(await vfs.read(key)), key, ZERO_HOUR_INI_SYNTAX);
  return { doc, diagnostics: doc.diagnostics.map(fromIniDiagnostic) };
}

/** Converts a terrain or water texture to PNG bytes; a texture that will not decode becomes the checker placeholder and an error. */
async function pngOf(vfs: Vfs, name: string, vfsKey: string, deflate: ConvertMapOptionsDeflate, diagnostics: Diagnostic[]): Promise<Uint8Array> {
  try {
    return convertTexture(name, vfsKey, await vfs.read(vfsKey), deflate).png;
  } catch (e) {
    diagnostics.push(diagError('texture-failed', `${vfsKey} could not be decoded: ${e instanceof Error ? e.message : String(e)}; a placeholder is written instead`, { file: vfsKey }));
    return missingTexturePng();
  }
}
type ConvertMapOptionsDeflate = Parameters<typeof convertTexture>[3];

/**
 * Converts one map of the install: its pack files (`zh-maps/maps/<slug>/...`), the terrain textures its slots use, the
 * shared terrain-type and water files and their textures. `opts.skip` lists pack-qualified paths the caller already has.
 */
export const convertMap: ConvertMapFn = async (data: GameData, id: string, opts = {}) => {
  const vfs = data.vfs;
  const entry = mapFiles(vfs).find((f) => f.id === id);
  if (!entry) throw new Error(`no map with id ${id} in the game data`);
  const session = opts.session ?? new ConversionSession(data, opts.deflate ? { deflate: opts.deflate } : {});
  const skip = opts.skip ?? new Set<string>();
  const diagnostics: Diagnostic[] = [];

  const raw = await parseRawMap(await vfs.read(entry.key));
  const catalog = await session.catalog();
  const shared = await loadMapShared(vfs, data.language);
  const mapIniFile = await readMapIni(vfs, entry.folder);
  diagnostics.push(...mapIniFile.diagnostics);
  const mapIni = parseMapIni(mapIniFile.doc);

  const extraTextures = { names: [] as string[], diagnostics: [] as Diagnostic[] };
  const ctx: RawMapContext = {
    folder: entry.folder,
    text: catalog.text,
    terrainDefs: shared.terrainDefs,
    objects: objectLookupOf(catalog.objects as never),
    roads: {
      road: (name) => { const d = findByName(shared.roadDefs.roads, name); return d === undefined ? null : `zh.${d.name}`; },
      bridge: (name) => { const d = findByName(shared.roadDefs.bridges, name); return d === undefined ? null : `zh.${d.name}`; },
    },
    factions: shared.factions,
    waterDefaults: shared.water.file.transparency,
    mapIni,
    waterTexture: (name) => textureRef(vfs, data.language, name, extraTextures, 'map.ini WaterTransparency'),
    macroTexture: `textures/${textureKey(MACRO_TEXTURE_NAME)}.png`,
    ...(opts.deflate ? { deflate: opts.deflate } : {}),
  };
  const conv = convertRawMap(raw, ctx);
  diagnostics.push(...conv.diagnostics, ...extraTextures.diagnostics);

  const files = new Map<string, Uint8Array>();
  const put = (path: string, bytes: () => Uint8Array | Promise<Uint8Array>): Promise<void> | void => {
    if (skip.has(path)) return;
    return Promise.resolve(bytes()).then((b) => void files.set(path, b));
  };
  for (const [path, bytes] of conv.files) if (!skip.has(path)) files.set(path, bytes);

  // Terrain textures this map's slots use.
  for (const def of conv.usedTerrain) {
    const key = terrainVfsKey(def.texture);
    const rel = shared.terrain.file.types.find((t) => t.id === `zh.${def.name}`)?.texture;
    if (rel === null || rel === undefined || !vfs.get(key)) {
      diagnostics.push(diagWarning('missing-terrain-texture', `texture ${def.texture} of ${def.name} is not in the game data; its cells render without a texture`));
      continue;
    }
    await put(`${SKIN_PACK_ID}/${rel}`, () => pngOf(vfs, def.texture, key, opts.deflate, diagnostics));
  }

  // Shared documents, identical for every map (the CLI writes them once).
  await put(`${SKIN_PACK_ID}/terrain/types.json`, () => enc.encode(stableJson(shared.terrain.file)));
  await put(`${SKIN_PACK_ID}/water.json`, () => enc.encode(stableJson(shared.water.file)));
  await put(ROADS_FILE, () => enc.encode(stableJson(shared.roads.file)));

  // Water and macro textures through the unit texture path (textures/<key>.png).
  const skinSkip = new Set([...skip].filter((p) => p.startsWith(`${SKIN_PACK_ID}/`)).map((p) => p.slice(SKIN_PACK_ID.length + 1)));
  const wanted = [...shared.water.textureNames, ...extraTextures.names, MACRO_TEXTURE_NAME, ...shared.roads.textureNames];
  const seen = new Set<string>();
  for (const name of wanted) {
    if (seen.has(textureKey(name))) continue;
    seen.add(textureKey(name));
    if (!resolveTexture(vfs, name, data.language)) {
      if (name === MACRO_TEXTURE_NAME) diagnostics.push(diagWarning('missing-macro-texture', `${name} is not in the game data; terrain is not modulated by the light map`));
      continue;
    }
    const t = await session.texture(name, skinSkip);
    if (t.meta.status === 'failed') diagnostics.push(diagError('texture-failed', `texture ${name} could not be decoded: ${t.meta.message}`));
    if (t.png && t.meta.status !== 'missing') files.set(`${SKIN_PACK_ID}/${t.meta.asset}`, t.png);
  }

  // The bridge models (four damage states) of the templates this map uses: the browser's import worker converts a map on demand and the bridge layer reads these files.
  const wantedBridges = new Set(conv.map.bridges.map((br) => br.template));
  const bridgeTextures: string[] = [];
  for (const tpl of shared.roads.file.bridges) {
    if (!wantedBridges.has(tpl.id)) continue;
    for (const model of Object.values(tpl.models)) {
      if (model === null) continue;
      const stem = model.replace(/^models\//, '').replace(/\.glb$/, '');
      const c = await session.ensureStem(stem, skinSkip);
      if (c === null) continue;
      for (const m of c.models) {
        if (m.glb.length === 0) continue;
        if (!skinSkip.has(m.info.asset)) files.set(`${SKIN_PACK_ID}/${m.info.asset}`, m.glb);
        bridgeTextures.push(...m.textureNames);
      }
    }
  }
  for (const name of new Map(bridgeTextures.map((t) => [t.toLowerCase(), t])).values()) {
    if (seen.has(textureKey(name))) continue;
    seen.add(textureKey(name));
    if (!resolveTexture(vfs, name, data.language)) continue;
    const t = await session.texture(name, skinSkip);
    if (t.meta.status === 'failed') diagnostics.push(diagError('texture-failed', `texture ${name} could not be decoded: ${t.meta.message}`));
    if (t.png && t.meta.status !== 'missing') files.set(`${SKIN_PACK_ID}/${t.meta.asset}`, t.png);
  }

  const out: ConvertedMap = { id: conv.id, files, map: conv.map, look: conv.look, objectIds: conv.objectIds, diagnostics };
  return out;
};

export { MAPS_PACK_ID };
export type { TerrainTypesV0, WaterSettingsV0 };
