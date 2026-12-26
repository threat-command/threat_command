import { parseRawMap } from '@threat-command/formats';
import type { CsfTable, Vfs } from '@threat-command/formats';
import { diagError } from '../diagnostics';
import type { Diagnostic } from '../contracts';
import type { ListMapsFn, MapListing } from './contracts';
import { describeMap, mapIdOf } from './convertRaw';
import { isLooseMapFile } from '../source/looseMaps';

/** `maps/<folder>/<name>.map`: the VFS keys of every map file, sorted. Keys are lowercase. */
const MAP_FILE = /^maps\/([^/]+)\/([^/]+)\.map$/;

export function mapFiles(vfs: Vfs): { key: string; folder: string; id: string }[] {
  const out: { key: string; folder: string; id: string }[] = [];
  for (const f of vfs.list('maps/')) {
    const m = MAP_FILE.exec(f.key);
    if (m) out.push({ key: f.key, folder: m[1]!, id: mapIdOf(m[1]!) });
  }
  return out;
}

/**
 * Lists the maps of the install. A map is a skirmish map when `Player_1_Start`, `Player_2_Start`, ... exist consecutively
 * from 1 and there are at least two (EA stops counting at the first gap). A map in an archive is EA's, so `official`; one from the install's loose `Maps/` folder
 * (`source/looseMaps.ts`) is a player's, `official: false`. `scope: 'official'` (the default; the name is older than the custom maps) keeps the skirmish maps, EA's and the player's; `'all'` keeps every map.
 */
export const listMaps: ListMapsFn = async (vfs: Vfs, text: CsfTable | null, opts = { scope: 'official' }) => {
  const diagnostics: Diagnostic[] = [];
  const maps: MapListing[] = [];
  const seen = new Map<string, string>();
  for (const f of mapFiles(vfs)) {
    const earlier = seen.get(f.id);
    if (earlier !== undefined) {
      diagnostics.push(diagError('duplicate-map-id', `${f.key} and ${earlier} both give the map id ${f.id}; the second is skipped`, { file: f.key }));
      continue;
    }
    seen.set(f.id, f.key);
    let info: ReturnType<typeof describeMap>;
    try {
      info = describeMap(await parseRawMap(await vfs.read(f.key)), text);
    } catch (e) {
      diagnostics.push(diagError('map-parse-failed', `${f.key}: ${e instanceof Error ? e.message : String(e)}`, { file: f.key }));
      continue;
    }
    if (opts.scope === 'official' && !info.skirmish) continue;
    maps.push({ id: f.id, vfsPath: f.key, label: info.label, official: !isLooseMapFile(vfs.get(f.key)!), skirmish: info.skirmish, players: info.players, size: info.size });
  }
  maps.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { maps, diagnostics };
};
