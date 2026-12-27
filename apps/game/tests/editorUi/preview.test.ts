// The map previews of the library and the generate screen (MK-9): the data is sampled north-up over the playable area, and the pixels are lit from the north-west with water over.
import { describe, expect, it } from 'vitest';
import { HEIGHT_UNIT } from '@threat-command/mapkit';
import type { MapSrcFolder } from '@threat-command/mapkit';
import { insidePolygon, previewOf } from '../../src/editor/previewData';
import { averageRgb, previewPixels, shadeAt } from '../../src/editor/ui/previewImage';
import type { MapPreview } from '../../src/editor/api';

/** A 200 x 200 map (20 cells, border 2): ground rises to the east, two textures split north and south, a pond in the north-east, two starts and a supply. */
function folder(): MapSrcFolder {
  const border = 2;
  const sx = 20 + 1 + 2 * border;
  const height = new Uint16Array(sx * sx);
  const paint = new Uint8Array(sx * sx);
  for (let j = 0; j < sx; j++) for (let i = 0; i < sx; i++) { height[j * sx + i] = Math.round((i * 2) / HEIGHT_UNIT); paint[j * sx + i] = j >= sx / 2 ? 1 : 0; }
  const doc = {
    grid: { samplesX: sx, samplesY: sx, border },
    textures: [{ type: 'generic.terrain.Grass', tilesAcross: 2 }, { type: 'generic.terrain.Rock', tilesAcross: 2 }],
    players: [{ start: [20, 20], team: null }, { start: [180, 180], team: null }],
    objects: [{ uid: 'o1', template: 'fx.SupplyDock', pos: [100, 50], z: 0, angle: 0, owner: 'neutral', name: null }, { uid: 'o2', template: 'some.Tree', pos: [60, 60], z: 0, angle: 0, owner: 'neutral', name: null }],
    water: [{ uid: 'w1', kind: 'standing', height: 1000, points: [[150, 150], [200, 150], [200, 200], [150, 200]] }],
  };
  return { doc: doc as never, height, paint, passability: new Uint8Array((sx - 1) * (sx - 1)) };
}

describe('preview data', () => {
  const p = previewOf(folder(), 40, (t) => t === 'fx.SupplyDock');

  it('is the playable area, north up, at the asked size', () => {
    expect([p.width, p.height, p.scale]).toEqual([40, 40, 5]);
    // start 1 is in the south-west: bottom-left of the picture; start 2 top-right
    expect(p.starts[0]).toEqual([4, 36]);
    expect(p.starts[1]).toEqual([36, 4]);
    // the rock half is the north half (south-first rows j >= half are north)
    expect(p.paint[2 * 40 + 20]).toBe(1);
    expect(p.paint[38 * 40 + 20]).toBe(0);
    expect(p.textures).toEqual(['generic.terrain.Grass', 'generic.terrain.Rock']);
  });

  it('heights in world units, water where a pond is above the ground, supplies only', () => {
    expect(p.ground[20 * 40 + 39]).toBeGreaterThan(p.ground[20 * 40 + 0] as number);
    expect(p.water[2 * 40 + 37]).toBe(1);
    expect(p.water[38 * 40 + 2]).toBe(0);
    expect(p.supplies).toEqual([[20, 30]]);
    expect(insidePolygon(5, 5, [[0, 0], [10, 0], [10, 10], [0, 10]])).toBe(true);
    expect(insidePolygon(15, 5, [[0, 0], [10, 0], [10, 10], [0, 10]])).toBe(false);
  });
});

describe('preview pixels', () => {
  const flat = (w: number, f: (x: number, y: number) => number): MapPreview => {
    const ground = new Float32Array(w * w);
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) ground[y * w + x] = f(x, y);
    return { width: w, height: w, scale: 10, ground, paint: new Uint8Array(w * w), textures: ['t'], water: new Uint8Array(w * w), starts: [], supplies: [] };
  };

  it('flat ground keeps its colour; a slope facing the north-west light is brighter than one facing away', () => {
    expect(shadeAt(flat(8, () => 0), 4, 4)).toBeCloseTo(1, 9);
    // ground rising to the east faces west, toward the light; rising to the west it faces east, away; rising to the south it faces north, toward it
    const towards = shadeAt(flat(8, (x) => x * 6), 4, 4);
    const away = shadeAt(flat(8, (x) => -x * 6), 4, 4);
    expect(shadeAt(flat(8, (_x, y) => y * 6), 4, 4)).toBeGreaterThan(1);
    expect(towards).toBeGreaterThan(1);
    expect(away).toBeLessThan(1);
  });

  it('colours each texture, falls back for unpainted ground, and lays water over', () => {
    const p = flat(2, () => 0);
    p.paint[1] = 255;
    p.water[3] = 1;
    const px = previewPixels(p, { textures: { t: [200, 100, 0] }, fallback: [10, 20, 30], water: [0, 0, 250] });
    expect(Array.from(px.slice(0, 4))).toEqual([200, 100, 0, 255]);
    expect(Array.from(px.slice(4, 8))).toEqual([10, 20, 30, 255]);
    expect(Array.from(px.slice(12, 15))).toEqual([60, 30, 175]);
    expect(averageRgb([10, 20, 30, 255, 30, 40, 50, 255, 255, 255, 255, 0])).toEqual([20, 30, 40]);
  });
});

describe('the season of a map in its preview', () => {
  const inSeason = (season?: string): MapPreview => {
    const f = folder();
    if (season !== undefined) (f.doc as { meta: unknown }).meta = { season };
    return previewOf(f, 40, () => false);
  };
  const colors = { textures: { 'generic.terrain.Grass': [96, 122, 58], 'generic.terrain.Rock': [120, 118, 112] }, fallback: [96, 122, 58], water: [60, 120, 180] } as Parameters<typeof previewPixels>[1];
  /** The mean colour of the south half, the grass. */
  const grass = (p: MapPreview): readonly number[] => { const px = previewPixels(p, colors); return averageRgb(px.slice(px.length / 2)); };

  it('is in the data only when the map has one, and colours the picture', () => {
    expect('season' in inSeason()).toBe(false);
    expect([inSeason('winter').season, inSeason('autumn').season]).toEqual(['winter', 'autumn']);
    const [summer, autumn, winter] = [grass(inSeason()), grass(inSeason('autumn')), grass(inSeason('winter'))] as [number[], number[], number[]];
    expect(summer[1]).toBeGreaterThan(summer[0] as number);
    expect(autumn[0]).toBeGreaterThan(autumn[1] as number);
    for (let k = 0; k < 3; k++) expect(winter[k]).toBeGreaterThan((summer[k] as number) + 30);
  });
});
