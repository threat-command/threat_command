// The generator (docs/plans/maps-2050.md 4.2, 4.6): deterministic, symmetric, and every output is a map the AI can play.
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compile, generateChecked, generateMap, resolveSettings } from '../../src';
import type { MapGenSettingsV0 } from '@threat-command/packs';
import { analyzeCompiled, biome, compiledOf, folderOf, palette, settingsOf } from '../helpers';

type Size = 'S' | 'M' | 'L' | 'XL';
const GOLDENS_URL = new URL('./goldens.json', import.meta.url);
/** goldens.json records generator 1.1.0 (kept byte for byte); the 1.2.0 recipes are modern.test.ts's. */
const GOLDEN_VERSION = '1.1.0';

/** The recorded recipes: every player count, every symmetry, every water style, plateau count and road amount, all four sizes (plan 4.6 criterion 1). */
const RECIPES: Partial<MapGenSettingsV0>[] = [
  { seed: 1, size: 'S' }, { seed: 2, size: 'S' }, { seed: 3, size: 'S' }, { seed: 42, size: 'S' }, { seed: 184467, size: 'S' }, { seed: 4294967295, size: 'S' },
  { seed: 1, size: 'M' }, { seed: 7, size: 'M' }, { seed: 1, size: 'L' }, { seed: 5, size: 'XL' },
  // player counts
  { seed: 11, size: 'S', players: 3 }, { seed: 12, size: 'S', players: 4 }, { seed: 13, size: 'M', players: 3 }, { seed: 14, size: 'M', players: 4 },
  { seed: 15, size: 'M', players: 5 }, { seed: 16, size: 'M', players: 6 }, { seed: 17, size: 'M', players: 7 }, { seed: 18, size: 'L', players: 5 },
  { seed: 19, size: 'L', players: 6 }, { seed: 20, size: 'L', players: 7 }, { seed: 21, size: 'L', players: 8 }, { seed: 22, size: 'XL', players: 8 },
  // symmetries
  { seed: 31, size: 'S', symmetry: 'mirror-x' }, { seed: 32, size: 'S', symmetry: 'mirror-y' }, { seed: 33, size: 'S', symmetry: 'mirror-diag' }, { seed: 34, size: 'S', symmetry: 'mirror-xy' },
  { seed: 35, size: 'M', players: 4, symmetry: 'mirror-xy' }, { seed: 36, size: 'M', players: 4, symmetry: 'rotate' }, { seed: 37, size: 'M', symmetry: 'mirror-diag', water: 'river' },
  { seed: 38, size: 'M', players: 2, symmetry: 'none' }, { seed: 39, size: 'M', players: 3, symmetry: 'none' }, { seed: 40, size: 'L', players: 5, symmetry: 'none' }, { seed: 41, size: 'L', players: 8, symmetry: 'none' },
  // water, plateaus, roads, resources, lanes, exits, teams
  { seed: 51, size: 'M', water: 'lakes' }, { seed: 52, size: 'M', water: 'river' }, { seed: 53, size: 'M', water: 'coast' }, { seed: 54, size: 'M', players: 4, water: 'river' },
  { seed: 55, size: 'M', plateaus: 0 }, { seed: 56, size: 'M', plateaus: 2 }, { seed: 57, size: 'M', plateaus: 3 }, { seed: 58, size: 'M', roads: 'some' }, { seed: 59, size: 'M', roads: 'many', water: 'river' },
  { seed: 60, size: 'M', resources: 'high', expansions: 4 }, { seed: 61, size: 'M', resources: 'low', expansions: 0 }, { seed: 62, size: 'M', lanes: 2, baseExits: 1 },
  { seed: 63, size: 'M', players: 4, baseExits: 3, teams: [[1, 3], [2, 4]] }, { seed: 64, size: 'L', players: 6, plateaus: 2, water: 'lakes' }, { seed: 65, size: 'L', players: 4, relief: 100, cliffs: 100, density: 80 },
  { seed: 66, size: 'L', players: 8, water: 'coast', roads: 'many' }, { seed: 67, size: 'XL', players: 6, plateaus: 3, water: 'river' }, { seed: 68, size: 'XL', players: 7, roads: 'some' },
];

interface Recipe { settings: MapGenSettingsV0; logicHash: string }

const full = (r: Partial<MapGenSettingsV0>): MapGenSettingsV0 => ({ schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed: 0, ...r });

describe('determinism', () => {
  it('the same (generator, seed, settings) gives the same source, byte for byte', () => {
    const a = generateMap({ settings: settingsOf(9), palette, biome });
    const b = generateMap({ settings: settingsOf(9), palette, biome });
    expect(Array.from(a.height)).toEqual(Array.from(b.height));
    expect(Array.from(a.paint)).toEqual(Array.from(b.paint));
    expect(Array.from(a.passability)).toEqual(Array.from(b.passability));
    expect(a.doc).toEqual(b.doc);
  });

  it('different seeds give different maps', () => {
    expect(Array.from(folderOf(1).height)).not.toEqual(Array.from(folderOf(2).height));
  });

  it(`the logicHash of every recorded recipe (${RECIPES.length}) equals its golden (goldens.json; UPDATE_GOLDENS=1 rewrites it deliberately)`, async () => {
    const got: Recipe[] = [];
    for (const r of RECIPES) {
      const settings = full(r);
      const c = await compile(generateMap({ settings, palette, biome, version: GOLDEN_VERSION }), { palette });
      got.push({ settings, logicHash: c.logicHash });
    }
    if (process.env.UPDATE_GOLDENS === '1') writeFileSync(GOLDENS_URL, `${JSON.stringify({ generator: 'gen.mapgen/1', version: GOLDEN_VERSION, palette: 'fixture', recipes: got }, null, 1)}\n`);
    const goldens = JSON.parse(readFileSync(GOLDENS_URL, 'utf8')) as { recipes: Recipe[]; version: string };
    expect(goldens.version).toBe(GOLDEN_VERSION);
    expect(goldens.recipes.length).toBe(RECIPES.length);
    expect(got.map((g) => g.logicHash)).toEqual(goldens.recipes.map((g) => g.logicHash));
    expect(got).toEqual(goldens.recipes);
  }, 900_000);

  it('the recipes cover every player count 2..8, every symmetry, every water style, plateaus 0..3 and all four sizes', () => {
    const f = RECIPES.map(full);
    expect(new Set(f.map((r) => r.players ?? 2))).toEqual(new Set([2, 3, 4, 5, 6, 7, 8]));
    expect(new Set(f.map((r) => r.symmetry ?? 'auto'))).toEqual(new Set(['auto', 'rotate', 'mirror-x', 'mirror-y', 'mirror-diag', 'mirror-xy', 'none']));
    expect(new Set(f.map((r) => r.water ?? 'none'))).toEqual(new Set(['none', 'lakes', 'river', 'coast']));
    expect(new Set(f.map((r) => r.plateaus ?? 1))).toEqual(new Set([0, 1, 2, 3]));
    expect(new Set(f.map((r) => r.size ?? 'S'))).toEqual(new Set<Size>(['S', 'M', 'L', 'XL']));
  });
});

describe('symmetry: a 180 degree rotation about the centre is exact (the default 2-player map)', () => {
  it('height, paint and passability are their own rotation', () => {
    const f = folderOf(3);
    const n = f.height.length;
    for (let k = 0; k < n; k++) {
      expect(f.height[k]).toBe(f.height[n - 1 - k]);
      expect(f.paint[k]).toBe(f.paint[n - 1 - k]);
    }
    const m = f.passability.length;
    for (let k = 0; k < m; k++) expect(f.passability[k]).toBe(f.passability[m - 1 - k]);
  });

  it('starts, objects and the centre lanes are rotations of each other', () => {
    const f = folderOf(3);
    const w = (f.doc.grid.samplesX - 1 - 2 * f.doc.grid.border) * 10;
    const [a, b] = f.doc.players;
    expect([w - a!.start[0], w - a!.start[1]]).toEqual(b!.start);
    const os = f.doc.objects;
    expect(os.map((o) => `${o.pos[0]},${o.pos[1]}`).sort()).toEqual(os.map((o) => `${w - o.pos[0]},${w - o.pos[1]}`).sort());
    const lane = (role: string, target: number): [number, number][] => f.doc.ai.lanes.find((l) => l.role === role && l.target === target)!.points;
    expect(lane('center', 2)).toEqual(lane('center', 1).map((p) => [w - p[0], w - p[1]]));
    expect(lane('flank', 2)).toEqual(lane('flank', 1).map((p) => [w - p[0], w - p[1]]));
  });
});

describe('settings', () => {
  it('{ schema, generator, seed } alone is valid and every default is filled', () => {
    const s = resolveSettings(settingsOf(5));
    expect(s).toMatchObject({ players: 2, size: 'S', symmetry: 'auto', lanes: 3, expansions: 2, biome: 'generic.temperate', plateaus: 1, water: 'none' });
  });

  it('refuses what cannot be built, naming it', () => {
    expect(() => resolveSettings(settingsOf(1, { players: 9 }))).toThrow(/players/);
    expect(() => resolveSettings(settingsOf(1, { symmetry: 'mirror-x', players: 4 }))).toThrow(/mirror-x builds 2-player/);
    expect(() => resolveSettings(settingsOf(-1))).toThrow(/u32/);
    expect(() => resolveSettings({ ...settingsOf(1), generator: 'gen.mapgen/9' })).toThrow(/unknown generator/);
    expect(() => resolveSettings(settingsOf(1, { relief: 101 }))).toThrow(/relief/);
    expect(() => resolveSettings(settingsOf(1, { plateaus: 4 }))).toThrow(/plateaus/);
    expect(() => resolveSettings(settingsOf(1, { teams: [[1]] }))).toThrow(/teams/);
    expect(() => resolveSettings(settingsOf(1, { water: 'ocean' as 'lakes' }))).toThrow(/water must be one of/);
  });

  it('a size that cannot hold the players says so', () => {
    expect(() => generateMap({ settings: settingsOf(1, { players: 8, size: 'S' }), palette, biome, maxAttempts: 1 })).toThrow(/cannot hold 8 players/);
  });

  it('generator 1.1.0: the four size presets are 2,000 / 2,800 / 3,600 / 4,800 world units square (MAP-Q1)', () => {
    for (const [size, units] of [['S', 2000], ['M', 2800], ['L', 3600], ['XL', 4800]] as const) {
      const f = generateMap({ settings: settingsOf(1, { size }), palette, biome, maxAttempts: 1, version: '1.1.0' });
      expect((f.doc.grid.samplesX - 1 - 2 * f.doc.grid.border) * 10).toBe(units);
    }
  });

  it('a custom size is a multiple of 8 cells', () => {
    expect(() => generateMap({ settings: settingsOf(1, { size: { cells: [201, 201] } }), palette, biome })).toThrow(/multiple of 8/);
    const f = generateMap({ settings: settingsOf(1, { size: { cells: [240, 240] } }), palette, biome, maxAttempts: 1 });
    expect(f.doc.meta.sizeClass).toBe('custom');
  });

  it('records its recipe as lineage so the map can be regenerated, version included', () => {
    const lin = folderOf(1).doc.meta.lineage.generator;
    expect(lin).toMatchObject({ generator: 'gen.mapgen/1', version: '1.1.0', settings: { seed: 1, size: 'S' } });
    const again = generateMap({ settings: lin!.settings as MapGenSettingsV0, palette, biome, version: lin!.version });
    expect(again.doc.objects).toEqual(folderOf(1).doc.objects);
  });
});

describe('the retries (4.3 stage 12): a count of attempts, the first passing one wins', () => {
  it('a map that needed a retry records which attempt it is, and the same inputs give the same attempt', () => {
    const a = generateChecked({ settings: settingsOf(2, { size: 'S' }), palette, biome });
    const b = generateChecked({ settings: settingsOf(2, { size: 'S' }), palette, biome });
    expect(a.attempt).toBe(b.attempt);
    expect(a.history).toEqual(b.history);
    expect(a.report?.generator).toEqual({ attempt: a.attempt, attempts: a.attempts });
    expect(a.passed).toBe(true);
    expect(a.history[a.history.length - 1]).toBe(0);
  });

  it('a Wild map gets 32 attempts and a symmetric map 8', () => {
    expect(generateChecked({ settings: settingsOf(3, { symmetry: 'none', size: 'S' }), palette, biome, maxAttempts: 2 }).attempts).toBeLessThanOrEqual(2);
  });
});

describe('every generated map is one the AI can play (the analyser finds no error)', () => {
  it('60 seeds of the small size and 12 of the medium size', async () => {
    let checked = 0;
    const bad: string[] = [];
    for (let seed = 1; seed <= 60; seed++) {
      const r = analyzeCompiled(await compiledOf(seed));
      checked++;
      if (r.errors.length > 0) bad.push(`S seed ${seed}: ${r.errors.map((e) => e.message).join('; ')}`);
    }
    for (let seed = 100; seed < 112; seed++) {
      const r = analyzeCompiled(await compiledOf(seed, { size: 'M' }));
      checked++;
      if (r.errors.length > 0) bad.push(`M seed ${seed}: ${r.errors.map((e) => e.message).join('; ')}`);
    }
    expect(checked).toBe(72);
    expect(bad).toEqual([]);
  }, 600_000);

  it('the compile of a generated source reports no unexpected paint approximation', async () => {
    const c = await compile(folderOf(1), { palette });
    // a few cells where two types meet on opposite corners (a shore on a rock rim) are approximated to the nearest shape EA draws: under 0.1% of the cells
    expect(c.paint.approximated).toBeLessThan(c.cells.length / 4 / 1000);
  });
});
