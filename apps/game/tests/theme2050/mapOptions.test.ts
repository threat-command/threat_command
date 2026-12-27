// The setup screen's map options reach the generator and change the map, and the preview shows what they made. solar.io, 2026-10-26: "none of them really show up in the map design". The test
// walks the screen's own path (a GenerateForm, `settingsOf`, `generateMap`, `compile`, `previewPixels`) so an option dropped on the way, or ignored by the generator, fails by name.
import { describe, expect, it } from 'vitest';
import { compile, generateMap } from '@threat-command/mapkit';
import type { MapSrcFolder } from '@threat-command/mapkit';
import { loadBiome, loadPalette } from '../../../../packages/mapkit/cli/fixtureHost';
import { defaultForm, settingsOf } from '../../src/editor/ui/generate';
import type { GenerateForm } from '../../src/editor/ui/generate';
import { BRIDGE, CLIFF, ROAD, VILLAGE, previewPixels, suppliesOf } from '../../src/ui/theme2050/mapPreview';
import { mapKey } from '../../src/ui/theme2050/setupModel';

const palette = loadPalette('u2050');
const biome = loadBiome('u2050.temperate');
const base = (over: Partial<GenerateForm> = {}): GenerateForm => ({ ...defaultForm(1234, 'u2050.temperate'), players: 2, size: 'M', layout: 'star', ...over });
const made = async (form: GenerateForm): Promise<{ folder: MapSrcFolder; hash: string; img: Uint8ClampedArray; sites: number }> => {
  const folder = generateMap({ settings: settingsOf(form), palette, biome, maxAttempts: 1 });
  const c = await compile(folder, { palette });
  const img = previewPixels({ map: c.map, heights: c.heights, cliffs: c.cliffs, startRadius: 390 }, 320).data;
  // the supply sites are drawn over the picture as markers (drawPreview), not in its pixels
  return { folder, hash: c.logicHash, img, sites: suppliesOf(c.map, new Set([palette.supply.main, palette.supply.expansion])).length };
};
const roadLength = (f: MapSrcFolder): number => f.doc.roads.reduce((t, r) => t + r.points.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - (r.points[i] as number[])[0]!, p[1] - (r.points[i] as number[])[1]!), 0), 0);
const lakes = (f: MapSrcFolder): number => f.doc.water.filter((w) => w.flow === undefined).length;
const supplies = (f: MapSrcFolder): number => f.doc.objects.filter((o) => /Supply/.test(o.template)).length;
const differ = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs((a[i] as number) - (b[i] as number)) + Math.abs((a[i + 1] as number) - (b[i + 1] as number)) + Math.abs((a[i + 2] as number) - (b[i + 2] as number)) > 24) n++; return n / (a.length / 4); };

describe('every option of the setup screen reaches the generator and changes the map', () => {
  const rows: { option: string; a: Partial<GenerateForm>; b: Partial<GenerateForm>; measure: (f: MapSrcFolder) => number; why: string }[] = [
    { option: 'size', a: { size: 'M' }, b: { size: 'L' }, measure: (f) => f.doc.grid.samplesX, why: 'a larger grid' },
    { option: 'players', a: { players: 2, size: 'L' }, b: { players: 4, size: 'L' }, measure: (f) => f.doc.players.length, why: 'more starts' },
    { option: 'water none to river', a: { water: 'none' }, b: { water: 'river' }, measure: (f) => f.doc.bridges.length + f.doc.water.length, why: 'a river and its bridges' },
    { option: 'water none to lakes', a: { water: 'none' }, b: { water: 'lakes' }, measure: lakes, why: 'lakes' },
    { option: 'roads none to some', a: { roads: 'none' }, b: { roads: 'some' }, measure: roadLength, why: 'road' },
    { option: 'roads some to many', a: { roads: 'some' }, b: { roads: 'many' }, measure: roadLength, why: 'more road' },
    { option: 'supply low to high', a: { resources: 'low' }, b: { resources: 'high' }, measure: supplies, why: 'more supply sites' },
    { option: 'relief', a: { relief: 0 }, b: { relief: 100 }, measure: (f) => { let lo = 65535; let hi = 0; for (const v of f.height) { if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo; }, why: 'a taller range of heights' },
  ];
  it.each(rows)('$option: $why', async ({ a, b, measure }) => {
    const A = await made(base(a));
    const B = await made(base(b));
    expect(A.hash, 'the maps are different maps').not.toBe(B.hash);
    expect(measure(B.folder), 'the measure that option is about').not.toBe(measure(A.folder));
    expect(differ(A.img, B.img) > 0 || A.sites !== B.sites, 'the preview shows it').toBe(true);
  }, 120_000);

  it('layout: every family makes a different map and the preview shows the difference', async () => {
    const seen = new Set<string>();
    const imgs: Uint8ClampedArray[] = [];
    for (const layout of ['star', 'ring', 'fronts', 'valley', 'corridors', 'scatter'] as const) {
      const m = await made(base({ layout, players: 4, size: 'L' }));
      seen.add(m.hash);
      imgs.push(m.img);
    }
    expect(seen.size).toBe(6);
    for (let i = 1; i < imgs.length; i++) expect(differ(imgs[0] as Uint8ClampedArray, imgs[i] as Uint8ClampedArray), `layout ${i}`).toBeGreaterThan(0.03);
  }, 300_000);

  it('the map key names every option, so a changed option is never served a cached picture', () => {
    for (const patch of [{ seed: 5 }, { players: 3 }, { size: 'L' }, { water: 'none' }, { waterAmount: 80 }, { roads: 'many' }, { resources: 'high' }, { relief: 90 }, { layout: 'valley' }, { biome: 'u2050.arid' }, { season: 'autumn' }, { season: 'winter' }] as Partial<GenerateForm>[]) {
      expect(mapKey({ source: 'generate', form: base(patch) }), JSON.stringify(patch)).not.toBe(mapKey({ source: 'generate', form: base() }));
    }
    expect(mapKey({ source: 'generate', form: base() })).toBe(mapKey({ source: 'generate', form: base() }));
  });

  it('settingsOf carries every option of the screen', () => {
    const s = settingsOf(base({ layout: 'valley', water: 'river', roads: 'many', resources: 'high', relief: 77, size: 'XL', players: 6 }));
    expect(s).toMatchObject({ layout: 'valley', water: 'river', roads: 'many', resources: 'high', relief: 77, size: 'XL', players: 6, seed: 1234 });
  });
});

describe('the preview shows roads, bridges, cliffs, villages and the start areas', () => {
  const flat = new Uint8Array(94 * 94).fill(100);
  const map = (extra: Record<string, unknown>) => ({ grid: { samplesX: 94, samplesY: 94, border: 30, heightStep: 0.625 }, boundaries: [[33, 33]], waterAreas: [], startPositions: [], objects: [], ...extra }) as never;
  const pixel = (img: ReturnType<typeof previewPixels>, x: number, y: number): number[] => { const px = Math.floor((x / img.world.width) * img.width); const py = Math.floor(img.height - (y / img.world.height) * img.height); const o = (py * img.width + px) * 4; return [img.data[o] as number, img.data[o + 1] as number, img.data[o + 2] as number]; };

  it('a road, a bridge, a village building, a cliff cell and a start area each change the pixels where they are', () => {
    const empty = previewPixels({ map: map({}), heights: flat }, 330);
    const withAll = previewPixels({
      map: map({
        roads: [{ type: 'r', from: [50, 100], to: [250, 100], angled: [false, false], join: [false, false], tight: false }],
        bridges: [{ template: 'b', from: [50, 250], to: [250, 250], name: null, health: null }],
        objects: [{ object: 'u2050.prop.CivHouse', position: [100, 300], angle: 0, owner: 'neutral' }],
        startPositions: [[165, 165]],
      }),
      heights: flat,
      cliffs: (() => { const c = new Uint8Array(94 * 94); for (let j = 0; j < 94; j++) for (let i = 0; i < 94; i++) if (i >= 40 && i < 46 && j >= 30 && j < 40) c[(93 - j) * 94 + i] = 255; return c; })(),
      startRadius: 60,
    }, 330);
    const near = (c: number[], t: readonly number[]): boolean => Math.abs(c[0]! - t[0]!) + Math.abs(c[1]! - t[1]!) + Math.abs(c[2]! - t[2]!) < 90;
    expect(near(pixel(withAll, 150, 100), ROAD), 'road').toBe(true);
    expect(near(pixel(empty, 150, 100), ROAD), 'road, absent').toBe(false);
    expect(near(pixel(withAll, 150, 250), BRIDGE), 'bridge').toBe(true);
    expect(near(pixel(withAll, 100, 300), VILLAGE), 'village').toBe(true);
    expect(near(pixel(withAll, 130, 50), CLIFF), 'cliff').toBe(true);
    expect(differ(withAll.data, empty.data)).toBeGreaterThan(0.01);
  });
});
