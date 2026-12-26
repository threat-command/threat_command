import type { Deflate } from '@threat-command/formats';
import { formatIssues, stableJson, validateMapIndex, validateRoadTypes, validateTerrainTypes, validateWaterSettings, validatePackManifest } from '@threat-command/packs';
import type { MapIndexV0, PackManifestV0 } from '@threat-command/packs';
import type { Diagnostic, GameData } from '../contracts';
import { statusOf } from '../diagnostics';
import { ROADS_FILE } from '../maps/roads';
import { convertMap } from '../maps/convertMap';
import type { ConvertedMap } from '../maps/contracts';
import { loadMapShared, SKIN_PACK_ID } from '../maps/convertMap';
import { MAPS_PACK_ID } from '../maps/convertRaw';
import { listMaps } from '../maps/listMaps';
import type { PackWriter } from './packWriter';
import { IMPORTER_NAME, IMPORTER_VERSION, ConversionSession } from './session';

/*
 * The maps phase of `importPacks` (plan section 6.4):
 *   zh-maps/{pack.json,maps.json,maps/<slug>/{map,look}.json,height.png,cells.png,cliffs.png}
 *   zh-skin/{terrain/types.json,terrain/*.png,water.json,textures/<water and macro textures>.png}
 * A map with an error diagnostic is still written; only a map that does not parse counts as a failure.
 */

export interface MapsPhaseResult {
  /** one record per map and per shared source, for the import report */
  records: { path: string; archive: string; status: 'ok' | 'partial' | 'failed'; outputs: string[]; diagnostics: Diagnostic[] }[];
  totals: Record<string, number>;
  /** maps that did not parse (the reader is expected to read all 150) */
  parseFailures: number;
  filesWritten: number;
}

export async function importMaps(
  data: GameData,
  session: ConversionSession,
  opts: { scope: 'official' | 'all'; writer: PackWriter; deflate?: Deflate; alreadyWritten: ReadonlySet<string>; progress?: (phase: string, done: number, total: number) => void },
): Promise<MapsPhaseResult> {
  const { writer } = opts;
  const enc = new TextEncoder();
  const written = new Set<string>(opts.alreadyWritten);
  let filesWritten = 0;
  const write = async (path: string, bytes: Uint8Array): Promise<void> => {
    await writer.write(path, bytes);
    written.add(path);
    filesWritten++;
  };
  const totals: Record<string, number> = {};
  const bump = (k: string, n = 1): void => void (totals[k] = (totals[k] ?? 0) + n);
  const records: MapsPhaseResult['records'] = [];
  const diagCodes = (list: readonly Diagnostic[], prefix: string): void => {
    for (const d of list) bump(`${prefix}.${d.severity}.${d.code}`);
  };

  const catalog = await session.catalog();
  const listing = await listMaps(data.vfs, catalog.text, { scope: opts.scope });
  const parseFailures = listing.diagnostics.filter((d) => d.code === 'map-parse-failed').length;
  for (const d of listing.diagnostics) {
    records.push({ path: d.file ?? 'maps', archive: data.vfs.get(d.file ?? '')?.archive ?? '', status: 'failed', outputs: [], diagnostics: [d] });
  }
  bump('mapsParseFailed', parseFailures);

  const shared = await loadMapShared(data.vfs, data.language);
  for (const [name, r] of [['terrain/types.json', validateTerrainTypes(shared.terrain.file)], ['water.json', validateWaterSettings(shared.water.file)]] as const) {
    if (!r.ok) throw new Error(`${SKIN_PACK_ID}/${name} is invalid:\n${formatIssues(r.errors)}`);
  }
  const roadsChecked = validateRoadTypes(shared.roads.file);
  if (!roadsChecked.ok) throw new Error(`${ROADS_FILE} is invalid:\n${formatIssues(roadsChecked.errors)}`);
  records.push({ path: 'data/ini/terrain.ini', archive: '', status: statusOf(shared.diagnostics) === 'failed' ? 'failed' : 'ok', outputs: [`${SKIN_PACK_ID}/terrain/types.json`, `${SKIN_PACK_ID}/water.json`], diagnostics: shared.diagnostics });
  diagCodes(shared.diagnostics, 'mapsShared');
  bump('terrainTypes', shared.terrain.file.types.length);
  bump('terrainTextures', shared.terrain.textures.size);
  bump('roadTypes', shared.roads.file.roads.length);
  bump('bridgeTemplates', shared.roads.file.bridges.length);

  const index: MapIndexV0 = { schema: 'gen.maps/0', maps: [] };
  let done = 0;
  for (const m of listing.maps) {
    opts.progress?.('maps', done++, listing.maps.length);
    const conv: ConvertedMap = await convertMap(data, m.id, { session, ...(opts.deflate ? { deflate: opts.deflate } : {}), skip: written });
    const outputs: string[] = [];
    for (const [path, bytes] of [...conv.files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      if (written.has(path)) continue;
      await write(path, bytes);
      outputs.push(path);
    }
    const slug = conv.id.slice(3);
    index.maps.push({
      id: conv.id, label: conv.map.label, path: `maps/${slug}/map.json`, official: m.official, skirmish: m.skirmish, players: m.players,
      size: m.size,
    });
    records.push({ path: m.vfsPath, archive: data.vfs.get(m.vfsPath)?.archive ?? '', status: statusOf(conv.diagnostics), outputs, diagnostics: conv.diagnostics });
    bump('maps');
    if (conv.diagnostics.some((d) => d.severity === 'error')) bump('mapsWithErrors');
    bump('mapObjects', conv.map.objects.length);
    bump('mapWaterAreas', conv.map.waterAreas.length);
    bump('mapAreas', conv.map.areas.length);
    bump('mapRoads', conv.map.roads.length);
    bump('mapBridges', conv.map.bridges.length);
    bump('mapDeferredRoads', conv.map.deferred.roads);
    bump('mapDeferredBridges', conv.map.deferred.bridges);
    bump('mapDeferredScorches', conv.map.deferred.scorches);
    bump('mapDeferredLights', conv.map.deferred.lights);
    bump('mapUnresolvedObjects', conv.map.deferred.unresolved.reduce((n, u) => n + u.count, 0));
    diagCodes(conv.diagnostics, 'maps');
  }
  opts.progress?.('maps', listing.maps.length, listing.maps.length);

  // Shared documents are written by the first map; write them here when no map was converted.
  for (const [path, value] of [[`${SKIN_PACK_ID}/terrain/types.json`, shared.terrain.file], [`${SKIN_PACK_ID}/water.json`, shared.water.file], [ROADS_FILE, shared.roads.file]] as const) {
    if (!written.has(path)) await write(path, enc.encode(stableJson(value)));
  }

  const checked = validateMapIndex(index);
  if (!checked.ok) throw new Error(`${MAPS_PACK_ID}/maps.json is invalid:\n${formatIssues(checked.errors)}`);
  const generator = { name: IMPORTER_NAME, version: IMPORTER_VERSION };
  const manifest: PackManifestV0 = {
    schema: 'gen.pack/0', id: MAPS_PACK_ID, kind: 'maps', version: IMPORTER_VERSION,
    dependencies: [{ id: 'zh-rules', version: IMPORTER_VERSION }, { id: SKIN_PACK_ID, version: IMPORTER_VERSION }], generator,
  };
  const mr = validatePackManifest(manifest);
  if (!mr.ok) throw new Error(`${MAPS_PACK_ID}/pack.json is invalid:\n${formatIssues(mr.errors)}`);
  await write(`${MAPS_PACK_ID}/pack.json`, enc.encode(stableJson(manifest)));
  await write(`${MAPS_PACK_ID}/maps.json`, enc.encode(stableJson(index)));
  return { records, totals, parseFailures, filesWritten };
}
