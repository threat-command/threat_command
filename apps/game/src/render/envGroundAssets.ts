// The ground relief pictures of the 2050 ground: normal and height maps for every photographed terrain type, made by tools/world/build-envlook-ground.ts from the ambientCG archives (CC0 1.0)
// that `content/world/u2050/sources.json` pins for those types' colours. Bundled with the game and read for the types a map uses, so a Zero Hour page never fetches them. They are on in every 2050
// game (`?look=-envGround` turns them off); shipping them could move them into the world pack beside the colours.
import { decodePng } from '@threat-command/formats';
import { rawToRgba } from '@threat-command/client/map/terrainInput';
import type { EnvGroundInput } from '@threat-command/client/map/envGround';

const FILES = import.meta.glob('./envlook/ground-*.png', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>;

/** The terrain type each picture gives relief to (the world pack's ids). */
export const RELIEF_TYPES: readonly { key: string; type: string }[] = [
  ['grass', 'Grass'], ['meadow', 'Meadow'], ['mossgrass', 'MossyGrass'], ['loam', 'Loam'], ['dirt', 'Dirt'], ['clay', 'Clay'], ['sand', 'Sand'], ['gravel', 'Gravel'], ['rock', 'Rock'], ['cliff', 'Cliff'],
  ['cobble', 'Cobble'], ['cobbleold', 'CobbleOld'], ['paving', 'Paving'], ['path', 'Path'],
  ['desertsand', 'DesertSand'], ['desertrock', 'DesertRock'], ['snow', 'Snow'], ['ice', 'Ice'],
].map(([key, name]) => ({ key: key as string, type: `u2050.terrain.${name}` }));

/** The pictures of the types a map uses (all of them when `used` is absent); null when one cannot be read (the ground is then drawn without relief, never with a broken layer) or the map uses none. */
export async function loadEnvGround(sun: readonly [number, number, number], used?: ReadonlySet<string>): Promise<EnvGroundInput | null> {
  try {
    const want = RELIEF_TYPES.filter((r) => used === undefined || used.has(r.type));
    if (want.length === 0) return null;
    const layers = [];
    for (const r of want) {
      const load = FILES[`./envlook/ground-${r.key}.png`];
      if (load === undefined) return null;
      const res = await fetch(await load());
      if (!res.ok) return null;
      layers.push(rawToRgba(await decodePng(new Uint8Array(await res.arrayBuffer()))));
    }
    return { types: want.map((r) => r.type), layers, sun };
  } catch (e) {
    console.warn('ground relief: the pictures did not load', e);
    return null;
  }
}
