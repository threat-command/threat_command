// Loads an imported stock map for the real-data tests (skipped when no pack is present). The pack is the persistent stock import
// (~/Library/Caches/generals-engine/zh-packs-stock, see tests/realData.ts for the command); `GEN_MAPS_PACKS` points at another one.
// `GEN_REAL_REQUIRED=1` turns "no pack" into a failure.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MapV0 } from '@threat-command/packs';
import { decodePng } from '@threat-command/formats';
import type { MapSource } from '../../src';
import { fromMapPack } from '../../src/map/m3Adapter';
import type { RoadTypesInput } from '../../src/map/m3Adapter';
import { realPacks } from '../../../../tests/realData';

const real = realPacks({ label: 'stock maps and rules pack (sim fixtures)', need: ['zh-maps/maps', 'zh-rules/rules/objects.json'], env: ['GEN_MAPS_PACKS'] });
export const PACKS_DIR = real.dir;

export function stockMapAvailable(slug: string): boolean {
  return existsSync(join(PACKS_DIR, 'zh-maps', 'maps', slug, 'map.json'));
}

export async function loadStockMap(slug: string): Promise<{ map: MapSource; doc: MapV0 }> {
  const root = join(PACKS_DIR, 'zh-maps');
  const doc = JSON.parse(readFileSync(join(root, 'maps', slug, 'map.json'), 'utf8')) as MapV0;
  const grey = async (rel: string): Promise<Uint8Array> => {
    const img = await decodePng(new Uint8Array(readFileSync(join(root, rel))));
    const out = new Uint8Array(img.width * img.height);
    for (let i = 0; i < out.length; i++) out[i] = (img.data as Uint8Array)[i * img.channels] as number;
    return out;
  };
  const roadsPath = join(root, 'roads.json');
  const roads = existsSync(roadsPath) ? (JSON.parse(readFileSync(roadsPath, 'utf8')) as RoadTypesInput) : undefined;
  return { map: fromMapPack({ map: doc, heights: await grey(doc.heights), cliffs: await grey(doc.cliffs), ...(roads === undefined ? {} : { roads }) }), doc };
}
