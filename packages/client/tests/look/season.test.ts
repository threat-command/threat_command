// What a season does to the look (look/season.ts, map/seasonShader.ts, map/seasonMask.ts). Two promises are pinned here: a map with no season draws with exactly the shaders, water, cover and
// minimap it had, and each cold season changes every one of them, so none can be dropped without a test failing by name.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { MAP_SEASONS } from '@threat-command/packs';
import type { RgbaImage } from '@threat-command/formats';
import { ATMOSPHERES, parseAtmosphere, SEASON_ATMOSPHERES } from '../../src/look/atmosphere';
import { FLAT_SNOW, foliageCode, groundLevels, SEASON_TAKE, seasonFlat, seasonFromSearch, seasonTake } from '../../src/look/season';
import { COVER_KINDS, planChunk, STRIDE, type CoverKind, type CoverWorld } from '../../src/map/groundCover';
import { bakeMinimap } from '../../src/map/minimapBake';
import { roadFragmentSource } from '../../src/map/roadLayer';
import { seasonMask } from '../../src/map/seasonMask';
import { packSlotInfo } from '../../src/map/terrainData';
import { terrainFragmentSource, terrainVertexSource } from '../../src/map/terrainMaterial';
import { WATER_2050, waterOf } from '../../src/map/water2050';
import { water2050FragmentSource } from '../../src/map/water2050Material';

const T = 'u2050.terrain.';
const COLD = ['autumn', 'winter'] as const;
const GRASS = [96, 122, 58] as const;
const lum = (c: readonly number[]): number => 0.299 * (c[0] as number) + 0.587 * (c[1] as number) + 0.114 * (c[2] as number);

describe('which season a map is drawn in', () => {
  it('is the map\'s own, unless the link asks for another; anything unknown is summer', () => {
    expect(seasonFromSearch('', undefined)).toBe('summer');
    expect(seasonFromSearch('', 'winter')).toBe('winter');
    expect(seasonFromSearch('?season=autumn', 'winter')).toBe('autumn');
    expect(seasonFromSearch('?season=summer', 'winter')).toBe('summer');
    expect(seasonFromSearch('?season=monsoon', 'winter')).toBe('winter');
    expect(seasonFromSearch('', 'monsoon')).toBe('summer');
  });
});

describe('summer is the look every map had', () => {
  const shaders = { ground: terrainFragmentSource, 'ground vertices': terrainVertexSource, roads: roadFragmentSource, water: water2050FragmentSource };
  it('has no season code in any shader, and every cold season has its own', () => {
    for (const [name, source] of Object.entries(shaders)) {
      expect(source('summer'), name).toBe(source());
      expect(source('summer'), name).not.toMatch(/season|vUp|sTake/i);
      const each = MAP_SEASONS.map((s) => source(s));
      // the vertices only hand the slope on, the same in both
      expect(new Set(each).size, name).toBe(name === 'ground vertices' ? 2 : 3);
    }
  });
  it('has the same water, the same light and the same flat colours', () => {
    const { shore, ...water } = waterOf('summer');
    expect(water).toEqual(WATER_2050);
    expect(shore).toEqual([0, 0, 0, 0]);
    expect(parseAtmosphere('', 'u2050.ridge', 'summer')).toBe(parseAtmosphere('', 'u2050.ridge'));
    expect(seasonFlat('summer', `${T}Grass`, GRASS)).toEqual([...GRASS]);
    // the slot table the ground shader reads keeps its fourth number at zero
    expect([...packSlotInfo([{ type: `${T}Grass`, tilesAcross: 4 }] as never, [true])].slice(0, 4)).toEqual([4, 1, 0, 0]);
  });
});

describe('the light', () => {
  it('follows the season, and a link that names a light still wins', () => {
    for (const s of COLD) expect(parseAtmosphere('', 'u2050.ridge', s)).toBe(SEASON_ATMOSPHERES[s]);
    expect(parseAtmosphere('?atmos=haze', 'u2050.ridge', 'winter')).toBe(ATMOSPHERES.haze);
    expect(parseAtmosphere('?atmos=off', 'u2050.ridge', 'winter')).toBeNull();
  });
});

describe('the ground', () => {
  it('every terrain type of the 2050 world has its own number in both seasons', () => {
    const world = readFileSync(new URL('../../../../content/packs/u2050-world/terrain/types.json', import.meta.url), 'utf8');
    const types = [...new Set(world.match(/u2050\.terrain\.\w+/g))].filter((t) => !/Water|Road/.test(t));
    expect(types.length).toBeGreaterThan(10);
    for (const s of COLD) for (const t of types) expect(SEASON_TAKE[s][t.slice(T.length)], `${s} ${t}`).toBeTypeOf('number');
  });
  it('snow lies on what grows and is swept from what people build on, so streets and pads stay dark shapes', () => {
    for (const grown of ['Grass', 'Meadow', 'MossyGrass', 'DesertSand']) {
      for (const built of ['Paving', 'Cobble', 'Gravel']) expect(seasonTake('winter', T + grown) - seasonTake('winter', T + built), `${grown} over ${built}`).toBeGreaterThan(0.3);
    }
  });
  it('leaves lie on the grass of a temperate map; a desert has scrub that turns instead (a take under 0)', () => {
    expect(seasonTake('autumn', `${T}Grass`)).toBeGreaterThan(0.3);
    expect(seasonTake('autumn', `${T}DesertSand`)).toBeLessThan(-0.5);
  });
});

describe('winter tells the levels of a map apart', () => {
  /** A 20 x 20 playable field inside a border of 2: the west half at `a` height steps, the east at `b`; the border is a height nobody plays on. */
  const field = (a: number, b: number): Uint8Array => Uint8Array.from({ length: 24 * 24 }, (_, i) => { const x = i % 24; const y = Math.floor(i / 24); return x < 2 || x > 21 || y < 2 || y > 21 ? 255 : x < 12 ? a : b; });
  const levels = (a: number, b: number) => groundLevels(field(a, b), 24, 24, 2, 0.625);
  it('takes the low and the high ground of the playable area, at full strength over a cliff', () => {
    expect(levels(72, 141)).toEqual([45, 88.125, 1]);
  });
  it('leaves flat and rolling ground with one snow', () => {
    expect(levels(72, 72)[2]).toBe(0);
    expect(levels(72, 90)[2]).toBe(0); // 11.25 units
    expect(levels(72, 106)[2]).toBeGreaterThan(0);
    expect(levels(72, 106)[2]).toBeLessThan(1);
  });
  it('the winter ground reads them and darkens steep faces; autumn and summer do neither', () => {
    const winter = terrainFragmentSource('winter');
    expect(winter).toContain('uniform vec3 seasonLevels;');
    expect(winter).toMatch(/float low = seasonLevels\.z \*/);
    expect(winter).toContain('rock, steep');
    for (const s of ['autumn', 'summer'] as const) {
      expect(terrainFragmentSource(s), s).not.toMatch(/seasonLevels\.[xyz]/);
      expect(terrainFragmentSource(s), s).not.toContain('rock, steep');
    }
  });
});

describe('what grows', () => {
  it('broad leaves turn or fall, needles and hedges stay, and nothing else is touched', () => {
    for (const t of ['u2050.prop.Barrel', 'u2050.prop.TreeDead', 'u2050.building.House']) expect(foliageCode(t, 0.5), t).toBe(1);
    for (const t of ['u2050.prop.TreePine', 'u2050.prop.Hedge']) expect(foliageCode(t, 0.5), t).toBe(1.25);
    for (const roll of [0, 0.5, 1]) {
      for (const t of ['u2050.prop.TreeOak', 'u2050.prop.TreeBirch', 'u2050.prop.BushLow']) {
        expect(foliageCode(t, roll), t).toBeGreaterThanOrEqual(2);
        expect(foliageCode(t, roll), t).toBeLessThan(3);
      }
    }
  });

  const world = (season?: CoverWorld['season']): CoverWorld => ({
    width: 3200, height: 3200, typeAt: (x) => T + (x < 800 ? 'Grass' : 'Loam'), heightAt: () => 60, blocked: () => false, starts: [], seed: 4242, ...(season === undefined ? {} : { season }),
  });
  const kinds = (season?: CoverWorld['season']): Record<string, number> => {
    const out: Record<string, number> = {};
    for (let j = 20; j < 26; j++) {
      for (let i = 21; i < 29; i++) {
        const c = planChunk(world(season), i, j);
        for (const k of COVER_KINDS) out[k] = (out[k] ?? 0) + (c.kinds[k as CoverKind]?.length ?? 0) / STRIDE;
      }
    }
    return out;
  };
  it('summer\'s ground cover is the very same cover, autumn has no flowers', () => {
    expect(planChunk(world('summer'), 21, 21)).toEqual(planChunk(world(), 21, 21));
    const autumn = kinds('autumn');
    expect((autumn.flowerW ?? 0) + (autumn.flowerY ?? 0) + (autumn.flowerV ?? 0)).toBe(0);
    expect(autumn.tuft).toBeGreaterThan(0);
  });
  it('winter leaves no dark tufts or weeds on the snow: from the top of the zoom range they read as infantry', () => {
    const summer = kinds();
    const winter = kinds('winter');
    expect(summer.tuft).toBeGreaterThan(500);
    expect(winter.tuft).toBe(0);
    expect(winter.weed).toBe(0);
    const all = (k: Record<string, number>): number => Object.values(k).reduce((a, b) => a + b, 0);
    expect(all(winter)).toBeLessThan(all(summer) * 0.05);
  });
});

describe('what stands over the ground', () => {
  it('is one soft disc per crown, strongest in its middle, never past full', () => {
    expect(seasonMask(600, 600, [])).toBeNull();
    const m = seasonMask(600, 600, [{ x: 300, y: 300, r: 30, weight: 0.8 }, { x: 310, y: 300, r: 30, weight: 0.8 }]);
    if (m === null) throw new Error('no mask');
    const at = (x: number, y: number): number => m.data[Math.floor((y / 600) * m.height) * m.width + Math.floor((x / 600) * m.width)] as number;
    expect(at(303, 303)).toBeGreaterThan(200);
    expect(at(303, 303)).toBeGreaterThan(at(303, 327));
    expect(at(100, 100)).toBe(0);
    expect(Math.max(...m.data)).toBeLessThanOrEqual(255);
  });
});

describe('the flat pictures of a map', () => {
  it('winter grass is pale but never the white of the markers, and a street stays darker than it', () => {
    const snow = seasonFlat('winter', `${T}Grass`, GRASS);
    expect(lum(snow)).toBeGreaterThan(lum(GRASS) + 40);
    expect(lum(snow)).toBeLessThan(200);
    expect(lum(FLAT_SNOW)).toBeLessThan(200);
    expect(lum(seasonFlat('winter', `${T}Paving`, [110, 108, 104]))).toBeLessThan(lum(snow) - 30);
    expect(lum(seasonFlat('winter', `${T}Cliff`, [70, 60, 50]))).toBeLessThan(lum(snow) - 50);
  });
  it('autumn turns green to orange, and desert sand to rust', () => {
    const [r, g, b] = seasonFlat('autumn', `${T}Grass`, GRASS);
    expect(GRASS[0]).toBeLessThan(GRASS[1]);
    expect(r).toBeGreaterThan(g + 15);
    expect(g).toBeGreaterThan(b);
    const sand = [206, 164, 112] as const;
    const turned = seasonFlat('autumn', `${T}DesertSand`, sand);
    expect(turned[0] / turned[2]).toBeGreaterThan((sand[0] / sand[2]) * 1.15);
  });
  it('the minimap takes the season, and without one is the picture it was', () => {
    const solid = (r: number, g: number, b: number): RgbaImage => ({ width: 1, height: 1, data: Uint8Array.from([r, g, b, 255]) });
    const input = {
      map: { grid: { samplesX: 5, samplesY: 5, cellSize: 10, heightStep: 0.625, border: 0 }, boundaries: [[4, 4]] as [number, number][], waterAreas: [] },
      heights: new Uint8Array(25), cells: new Uint16Array(64), slotImages: [solid(...GRASS)],
    };
    const px = (over: object): number[] => [...bakeMinimap({ ...input, ...over }, 16).data.subarray(0, 3)];
    const plain = px({});
    expect(plain).toEqual([...GRASS]);
    expect(px({ season: { id: 'summer', types: [`${T}Grass`] } })).toEqual(plain);
    for (const s of COLD) {
      const want = seasonFlat(s, `${T}Grass`, GRASS);
      px({ season: { id: s, types: [`${T}Grass`] } }).forEach((v, i) => expect(Math.abs(v - (want[i] as number)), s).toBeLessThanOrEqual(1));
    }
  });
});
