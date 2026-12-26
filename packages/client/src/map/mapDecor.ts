// Map-placed decor (Calder Ford clutter plan): the reader of a map's `decor.json`. Pure (no Babylon). The game turns the list into prop placements for the PropLayer
// (apps/game/src/render/mapLayer.ts). A shared `.tcmap` is untrusted, so the reader is the clamp: known templates only, at most MAX_MAP_DECOR entries, scales in range.
import type { PackSource } from '@threat-command/packs';
import { parseMapDecor } from '@threat-command/packs';
import type { MapSrcDecorV0 } from '@threat-command/packs';

/** The decor beside a map (`decor.json` next to its heights file); null when the map has none or the file is not a decor file. */
export async function readMapDecor(maps: PackSource, heightsPath: string): Promise<MapSrcDecorV0[] | null> {
  const slash = heightsPath.lastIndexOf('/');
  const path = `${slash < 0 ? '' : heightsPath.slice(0, slash + 1)}decor.json`;
  try {
    if (!(await maps.has(path))) return null;
    return parseMapDecor(JSON.parse(new TextDecoder().decode(await maps.read(path))));
  } catch {
    return null;
  }
}
