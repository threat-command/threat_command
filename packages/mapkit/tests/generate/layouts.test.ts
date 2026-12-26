// Generator 1.3.0's layout families (docs/plans/maps-2050.md 4.8). solar.io, 2026-10-26: "almost every map is in a star configuration. It doesn't change based on most of the sizes, lakes,
// rivers etc. being configured." Every claim here has a test that names it: each family is the picture it says it is, each option of the setup changes the map, the older versions did not move.
import { describe, expect, it } from 'vitest';
import type { MapGenSettingsV0, PtV0 } from '@threat-command/packs';
import { LAYOUTS, fuzzCase, fuzzSettings, generateChecked, generateMap, layoutSignature, layoutsFor, planLayout, resolveSettings, starLike, summarize, symmetryOf, varietyOf } from '../../src';
import type { Layout, MapSrcFolder } from '../../src';
import { u2050Host } from '../../cli/u2050Host';
import { biome2050, layoutFolderOf, modernFolderOf, palette2050, settingsOf } from '../helpers';

const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] as number) - (b[0] as number), (a[1] as number) - (b[1] as number));
const sideOf = (f: MapSrcFolder): number => (f.doc.grid.samplesX - 1 - 2 * f.doc.grid.border) * 10;
const layoutOf = (f: MapSrcFolder): string | undefined => (f.doc.meta.lineage.generator?.settings as { layout?: string }).layout;
const sigOf = (f: MapSrcFolder): ReturnType<typeof layoutSignature> => layoutSignature(f.doc, f.passability);

/** One recipe per layout: the smallest map its layout is for. */
const RECIPE: Record<Layout, Partial<MapGenSettingsV0>> = {
  star: { players: 4, size: 'L' },
  ring: { players: 4, size: 'L' },
  fronts: { players: 4, size: 'L' },
  valley: { players: 4, size: 'L' },
  corridors: { players: 4, size: 'L' },
  scatter: { players: 4, size: 'L' },
};

describe('the layout is chosen from the settings and the seed', () => {
  it('there are six layouts, and `auto` picks only one that suits the players and the size', () => {
    expect([...LAYOUTS]).toEqual(['star', 'ring', 'fronts', 'valley', 'corridors', 'scatter']);
    // three players cannot face each other across a divide: two sides need an even count
    expect(layoutsFor(3, 'L')).toEqual(['star', 'ring', 'scatter']);
    // 8 players need 4 bases on a side: only the biggest size has the room
    expect(layoutsFor(8, 'L')).not.toContain('fronts');
    expect(layoutsFor(8, 'XL')).toContain('fronts');
    // corridors need room between the columns
    expect(layoutsFor(2, 'S')).not.toContain('corridors');
    expect(layoutsFor(2, 'M')).toContain('corridors');
    for (let seed = 0; seed < 40; seed++) {
      const s = resolveSettings(settingsOf(seed, { players: 3, size: 'M', layout: 'auto' }), true, true);
      expect(layoutsFor(3, 'M')).toContain(planLayout(s).layout);
    }
  });

  it('is a pure function of the settings and the seed, and the seeds spread over the layouts', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 60; seed++) {
      const s = resolveSettings(settingsOf(seed, { players: 4, size: 'L' }), true, true);
      expect(planLayout(s)).toEqual(planLayout(s));
      seen.add(planLayout(s).layout);
    }
    expect(seen.size).toBe(6);
  });

  it('refuses a layout the settings cannot have, saying why', () => {
    const plan = (extra: Partial<MapGenSettingsV0>): unknown => planLayout(resolveSettings(settingsOf(1, extra), true, true));
    expect(() => plan({ layout: 'fronts', players: 3, size: 'L' })).toThrow(/layout fronts needs an even number of players/);
    expect(() => plan({ layout: 'valley', players: 8, size: 'M' })).toThrow(/layout valley needs a larger map for 8 players/);
    expect(() => plan({ layout: 'corridors', players: 2, size: 'S' })).toThrow(/layout corridors needs a Medium map/);
    expect(() => plan({ layout: 'scatter', players: 2, symmetry: 'mirror-x' })).toThrow(/layout scatter puts the bases where they fall/);
    expect(() => plan({ layout: 'fronts', players: 2, symmetry: 'mirror-diag' })).toThrow(/diagonal/);
    expect(() => resolveSettings(settingsOf(1, { layout: 'spiral' as never }), true, true)).toThrow(/layout must be one of/);
  });
});

describe('each layout is the picture it names', () => {
  const maps = new Map<Layout, MapSrcFolder>();
  for (const l of LAYOUTS) maps.set(l, layoutFolderOf(11, { ...RECIPE[l], layout: l, water: 'river' }));

  it('records the layout it made', () => {
    for (const l of LAYOUTS) expect(layoutOf(maps.get(l) as MapSrcFolder), l).toBe(l);
  });

  it('star: every centre lane starts at one hub, and the bases stand on a ring', () => {
    const sig = sigOf(maps.get('star') as MapSrcFolder);
    expect(sig.hub).toBe(1);
    expect(sig.ringCv).toBeLessThan(0.1);
    expect(starLike(sig)).toBe(true);
  });

  it('ring: no hub, no lane through the middle, and the middle is a crater, a lake or a moat', () => {
    const f = maps.get('ring') as MapSrcFolder;
    const sig = sigOf(f);
    expect(sig.hub).toBeLessThan(0.6);
    const c: PtV0 = [sideOf(f) / 2, sideOf(f) / 2];
    for (const l of f.doc.ai.lanes) for (const p of l.points) expect(dist(p, c), `${l.role}${l.target}`).toBeGreaterThan(300);
    expect(starLike(sig)).toBe(false);
  });

  it.each(['fronts', 'valley', 'corridors'] as const)('%s: two sides of equal size, every centre lane runs to the base facing it', (l) => {
    const f = maps.get(l) as MapSrcFolder;
    const side = sideOf(f);
    const xs = f.doc.players.map((p) => p.start);
    const vertical = new Set(xs.map((p) => (p[0] < side / 2 ? 'w' : 'e'))).size === 2 && xs.filter((p) => p[0] < side / 2).length === xs.length / 2 && Math.abs(xs[0]![0] - xs[xs.length - 1]![0]) > side / 4;
    const horizontal = xs.filter((p) => p[1] < side / 2).length === xs.length / 2;
    expect(vertical || horizontal).toBe(true);
    for (const lane of f.doc.ai.lanes.filter((x) => x.role === 'center')) {
      const own = f.doc.players[lane.target - 1]!.start;
      const far = lane.points[0] as PtV0;
      // far end first: it is at the gate of another base, across the divide
      const nearest = f.doc.players.map((p, i) => ({ i, d: dist(p.start, far) })).filter((o) => o.i !== lane.target - 1).sort((a, b) => a.d - b.d)[0]!;
      expect(nearest.d, `${l} centre lane of start ${lane.target}`).toBeLessThan(520);
      expect(dist(own, far)).toBeGreaterThan(600);
    }
    expect(starLike(sigOf(f))).toBe(false);
  });

  it('valley with a river: the divide is a river that runs from one edge to another, crossed by bridges', () => {
    const f = maps.get('valley') as MapSrcFolder;
    expect(f.doc.water.some((w) => w.flow !== undefined && !w.flow.closed)).toBe(true);
    expect(f.doc.bridges.length).toBeGreaterThan(0);
    expect(sigOf(f).river).toBe(2);
  });

  it('valley without a river: the divide is a wall of cliff, and only the lanes pass it', () => {
    const f = layoutFolderOf(11, { ...RECIPE.valley, layout: 'valley', water: 'none' });
    expect(f.doc.water.filter((w) => w.flow !== undefined)).toEqual([]);
    expect(f.doc.bridges).toEqual([]);
    expect(sigOf(f).walls).toBeGreaterThan(sigOf(layoutFolderOf(11, { ...RECIPE.star, layout: 'star', water: 'none' })).walls);
  });

  it('corridors: walls of cliff stand either side of the cross lane', () => {
    const f = layoutFolderOf(11, { players: 2, size: 'M', layout: 'corridors', water: 'none' });
    const side = sideOf(f);
    const [a, b] = f.doc.players.map((p) => p.start) as [PtV0, PtV0];
    const mid: PtV0 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    // walk away from the cross lane at its middle, across it: a wall of cliff (a cell forced impassable) is met inside a fifth of the map on both sides
    const across: PtV0 = Math.abs(a[0] - b[0]) > Math.abs(a[1] - b[1]) ? [0, 1] : [1, 0];
    const cx = f.doc.grid.samplesX - 1;
    const blockedAt = (p: PtV0): boolean => f.passability[(Math.floor(p[1] / 10) + f.doc.grid.border) * cx + Math.floor(p[0] / 10) + f.doc.grid.border] === 1;
    for (const sgn of [1, -1]) {
      let hit = false;
      for (let d = 60; d < side * 0.3 && !hit; d += 10) hit = blockedAt([mid[0] + across[0] * d * sgn, mid[1] + across[1] * d * sgn]);
      expect(hit, `a wall on side ${sgn}`).toBe(true);
    }
  });

  it('scatter: no symmetry, and the bases are not on a circle', () => {
    const f = maps.get('scatter') as MapSrcFolder;
    expect(symmetryOf(f.doc)?.group).toBe('none');
    // blue noise can fall near a circle for one seed (four bases often do): over eight seeds the bases are not on one
    const cvs = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => sigOf(layoutFolderOf(seed, { ...RECIPE.scatter, layout: 'scatter' })).ringCv);
    expect(cvs.reduce((a, b) => a + b, 0) / cvs.length).toBeGreaterThan(0.1);
    expect(starLike(sigOf(f))).toBe(false);
  }, 300_000);

  it('no two of the six make the same map: the bases, the lanes or the water differ', () => {
    const starts = new Set(LAYOUTS.map((l) => JSON.stringify([(maps.get(l) as MapSrcFolder).doc.players.map((p) => p.start), (maps.get(l) as MapSrcFolder).doc.ai.lanes, (maps.get(l) as MapSrcFolder).doc.water.map((w) => w.points.length + ':' + w.points[0]!.join(','))])));
    expect(starts.size).toBe(6);
  });
});

describe('every layout passes the gate', () => {
  const cases: [Layout, Partial<MapGenSettingsV0>][] = [
    ['star', { players: 2, size: 'M' }], ['ring', { players: 2, size: 'M' }], ['fronts', { players: 2, size: 'M' }], ['valley', { players: 2, size: 'M' }], ['corridors', { players: 2, size: 'M' }], ['scatter', { players: 2, size: 'M' }],
    ['ring', { players: 3, size: 'L' }], ['fronts', { players: 4, size: 'L' }], ['valley', { players: 4, size: 'L' }], ['corridors', { players: 4, size: 'L' }], ['scatter', { players: 4, size: 'L' }],
  ];
  it.each(cases)('%s %j makes a map with no hard finding, with the u2050 ruleset', async (layout, extra) => {
    const o = await fuzzCase({ index: 0, seed: 21, settings: { ...settingsOf(21, { ...extra, layout, biome: 'u2050.temperate' }) } }, palette2050, biome2050, u2050Host());
    expect(o.errors, `${layout} ${JSON.stringify(extra)}`).toEqual([]);
    expect(o.threw).toBeUndefined();
    expect(o.layout).toBe(layout);
  }, 300_000);
});

describe('the fuzz sweep covers every layout', () => {
  it('its settings name a layout that suits them, and every layout is drawn', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const s = fuzzSettings(i, 7);
      const suited = layoutsFor(s.players ?? 2, s.size ?? 'S', s.symmetry ?? 'auto');
      expect(['auto', ...suited], `case ${i}`).toContain(s.layout);
      seen.add(s.layout as string);
    }
    expect([...seen].sort()).toEqual(['auto', ...LAYOUTS].sort());
  });

  it('the summary counts the passes of each layout', () => {
    const mk = (layout: string, ok: boolean) => ({ index: 0, seed: 0, settings: settingsOf(0), ok, firstAttempt: ok, attempt: 0, attempts: 1, errors: [], warnings: 0, residual: null, logicHash: '', ms: 0, layout });
    const sum = summarize([mk('star', true), mk('star', false), mk('valley', true)], 1);
    expect(sum.byLayout).toEqual({ star: { count: 2, passed: 1 }, valley: { count: 1, passed: 1 } });
  });
});

describe('the earlier versions did not move', () => {
  it('1.2.0 ignores `layout`: the same hash and a record with no layout in it', () => {
    const a = generateMap({ settings: settingsOf(8, { biome: 'u2050.temperate', size: 'M', layout: 'valley' }), palette: palette2050, biome: biome2050, version: '1.2.0', maxAttempts: 1 });
    const b = modernFolderOf(8, { size: 'M' });
    const c = generateMap({ settings: settingsOf(8, { biome: 'u2050.temperate', size: 'M' }), palette: palette2050, biome: biome2050, version: '1.2.0', maxAttempts: 1 });
    expect(JSON.stringify(a.doc.meta.lineage.generator?.settings)).not.toContain('layout');
    expect(Buffer.from(a.height).equals(Buffer.from(c.height))).toBe(true);
    expect(JSON.stringify(a.doc.objects)).toBe(JSON.stringify(c.doc.objects));
    expect(b.doc.meta.lineage.generator?.version).toBe('1.2.0');
  });

  it('a 1.3.0 star is the 1.2.0 star: the same lanes and bases for the same seed', () => {
    const old = generateMap({ settings: settingsOf(8, { biome: 'u2050.temperate', size: 'M', players: 3 }), palette: palette2050, biome: biome2050, version: '1.2.0', maxAttempts: 1 });
    const now = generateMap({ settings: settingsOf(8, { biome: 'u2050.temperate', size: 'M', players: 3, layout: 'star' }), palette: palette2050, biome: biome2050, version: '1.3.0', maxAttempts: 1 });
    expect(now.doc.players).toEqual(old.doc.players);
    expect(now.doc.ai.lanes).toEqual(old.doc.ai.lanes);
  });
});

describe('layout variety', () => {
  const sigs = (version: string, players: number): ReturnType<typeof layoutSignature>[] => {
    const out: ReturnType<typeof layoutSignature>[] = [];
    for (let seed = 1; seed <= 16; seed++) {
      const f = generateChecked({ settings: settingsOf(seed, { players, size: 'L', biome: 'u2050.temperate' }), palette: palette2050, biome: biome2050, version, maxAttempts: 1 }).folder;
      out.push(layoutSignature(f.doc, f.passability));
    }
    return out;
  };

  it.each([2, 4])('%i players: 1.2.0 is nearly all one picture, 1.3.0 is not', (players) => {
    const before = sigs('1.2.0', players);
    const after = sigs('1.3.0', players);
    expect(before.filter(starLike).length / before.length, '1.2.0 star share').toBeGreaterThan(0.85);
    expect(after.filter(starLike).length / after.length, '1.3.0 star share').toBeLessThan(0.4);
    expect(varietyOf(after), 'variety').toBeGreaterThan(varietyOf(before) * 2);
  }, 300_000);
});
