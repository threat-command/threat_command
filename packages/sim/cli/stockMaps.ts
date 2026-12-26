// Loads a stock map from a `zh-maps` pack on disk for the scenario CLI: `<packs>/zh-maps/maps/<slug>/{map.json, height.png,
// cliffs.png}` through the same `fromMapPack` the browser uses. Node only; the sim itself reads no files.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodePng } from '@threat-command/formats';
import { fromMapPack } from '@threat-command/sim';
import type { MapSource, RoadTypesInput, StockMapDoc } from '@threat-command/sim';

export const slugOfMapId = (id: string): string => id.replace(/^zh\./, '');

/** The map's directory under the pack, or null when the pack does not hold it. */
export function stockMapDir(packs: string, id: string): string | null {
  const dir = join(packs, 'zh-maps', 'maps', slugOfMapId(id));
  return existsSync(join(dir, 'map.json')) ? dir : null;
}

async function grey(path: string): Promise<Uint8Array> {
  const img = await decodePng(new Uint8Array(readFileSync(path)));
  const out = new Uint8Array(img.width * img.height);
  for (let i = 0; i < out.length; i++) out[i] = (img.data as Uint8Array)[i * img.channels] as number;
  return out;
}

export async function loadStockMap(packs: string, id: string): Promise<MapSource | null> {
  const dir = stockMapDir(packs, id);
  if (dir === null) return null;
  const doc = JSON.parse(readFileSync(join(dir, 'map.json'), 'utf8')) as StockMapDoc & { heights: string; cliffs: string };
  // the doc's image paths are pack-relative ('maps/<slug>/height.png')
  const root = join(packs, 'zh-maps');
  const roadsPath = join(root, 'roads.json');
  const roads = existsSync(roadsPath) ? (JSON.parse(readFileSync(roadsPath, 'utf8')) as RoadTypesInput) : undefined;
  return fromMapPack({ map: doc, heights: await grey(join(root, doc.heights)), cliffs: await grey(join(root, doc.cliffs)), ...(roads === undefined ? {} : { roads }) });
}
