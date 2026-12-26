// Generator 1.7.0 (docs/plans/2050-step6-maps-help-controls.md M1): lane ramps inside a grade bar and the Wild 7p XL supply fix (rivers, M2, are deferred).
// 1.0 to 1.6 keep their output (goldens-1.6.0.json was recorded from the 1.6.0 generator before any of this existed).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MapGenSettingsV0 } from '@threat-command/packs';
import { analyze, compile, fuzzSettings, generateChecked, symmetryOf } from '../../src';
import { laneGradeBarOf, steepestGrade, resample } from '../../src/analyze/laneGrade';
import { GENERATOR_VERSION } from '../../src/generate/frame';
import { RAMP_GRADE } from '../../src/generate/height';
import { loadBiome, loadPalette } from '../../cli/fixtureHost';
import { biome2050, palette2050, settingsOf } from '../helpers';

const mk = (seed: number, extra: Partial<MapGenSettingsV0> = {}, version?: string): ReturnType<typeof generateChecked> =>
  generateChecked({ settings: settingsOf(seed, { biome: 'u2050.temperate', ...extra }), palette: palette2050, biome: biome2050, ...(version === undefined ? {} : { version }) });

const gradeErrors = async (r: ReturnType<typeof generateChecked>, bar: number): Promise<string[]> => {
  const c = await compile(r.folder, { palette: palette2050 });
  const rep = analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, roads: c.roads }, { palette: palette2050, symmetry: symmetryOf(r.folder.doc), laneGradeMax: bar });
  return rep.errors.filter((e) => e.code === 'lane-grade').map((e) => e.message);
};

describe('1.7.0 is a generator version and 1.6.0 keeps its output', () => {
  it('1.7.0 is a version, the current one is 1.12.0, and a map made at 1.7.0 records it', () => {
    expect(GENERATOR_VERSION).toBe('1.12.0');
    expect(mk(1, { size: 'S', players: 2 }, '1.7.0').folder.doc.meta.lineage.generator?.version).toBe('1.7.0');
  });

  it('the logicHash of every recorded 1.6.0 recipe equals its golden (goldens-1.6.0.json, recorded before 1.7.0 existed)', async () => {
    const g = JSON.parse(readFileSync(new URL('./goldens-1.6.0.json', import.meta.url), 'utf8')) as { version: string; recipes: { layout: string; players: number; size: string; seed: number; roads: string; logicHash: string }[] };
    expect(g.version).toBe('1.6.0');
    expect(g.recipes.length).toBe(16);
    for (const r of g.recipes) {
      const f = mk(r.seed, { layout: r.layout as 'star', players: r.players, size: r.size as 'M', roads: r.roads as 'many' }, '1.6.0').folder;
      expect((await compile(f, { palette: palette2050 })).logicHash, `${r.layout} ${r.players}p ${r.size} ${r.seed}`).toBe(r.logicHash);
    }
  }, 900_000);
});

describe('the lane-grade check', () => {
  it('measures a window of the path: a 10% ramp reads 10% and a step reads its rise over the window', () => {
    const path = [{ x: 0, y: 0 }, { x: 400, y: 0 }];
    expect(steepestGrade(path, (x) => x * 0.1).grade).toBeCloseTo(0.1, 5);
    const s = steepestGrade(path, (x) => (x < 200 ? 0 : 8));
    expect(s.grade).toBeCloseTo(8 / 40, 5);
    expect(s.at!.x).toBeGreaterThanOrEqual(180);
    expect(s.at!.x).toBeLessThanOrEqual(220);
    expect(s.windows).toBeGreaterThan(30);
    expect(resample(path).length).toBe(41);
  });

  it('leaves a window with an end on a bridge deck out', () => {
    const path = [{ x: 0, y: 0 }, { x: 400, y: 0 }];
    expect(steepestGrade(path, (x) => (x < 200 ? 0 : 8), (p) => p.x > 150 && p.x < 250).grade).toBeLessThan(8 / 40);
  });

  it('holds only hand-made maps and maps of 1.7.0 and later to the bar', () => {
    const doc = (version: string | null) => ({ meta: { lineage: { generator: version === null ? null : { version } } } }) as never;
    expect(laneGradeBarOf(doc('1.6.0'), { laneGradeMax: 0.15 })).toBeUndefined();
    expect(laneGradeBarOf(doc('1.7.0'), { laneGradeMax: 0.15 })).toBe(0.15);
    expect(laneGradeBarOf(doc(null), { laneGradeMax: 0.15 })).toBe(0.15);
    expect(laneGradeBarOf(doc('1.7.0'), {})).toBeUndefined();
  });

  it('the design grade is inside the bar of the 2050 biome (10% designed, 15% allowed)', () => {
    expect(RAMP_GRADE).toBe(0.1);
    expect(biome2050.laneGradeMax).toBe(0.15);
    expect(loadBiome('generic').laneGradeMax).toBe(0.15);
  });

  // The proof that the check can fail: these 1.6.0 maps climb past 15%, the same recipes at 1.7.0 do not.
  const STEEP: Partial<MapGenSettingsV0>[] = [
    { size: 'M', players: 2, plateaus: 2 },
    { size: 'M', players: 4, plateaus: 2 },
    { size: 'L', players: 2, plateaus: 1 },
  ];
  it('names a steep lane of a 1.6.0 plateau map, and the same recipes at 1.7.0 are inside the bar', async () => {
    let steep = 0;
    for (const extra of STEEP) {
      for (const seed of [1, 2, 3]) {
        const old = await gradeErrors(mk(seed, extra, '1.6.0'), 0.15);
        const cur = await gradeErrors(mk(seed, extra), 0.15);
        expect(cur, `${JSON.stringify(extra)} seed ${seed} at 1.7.0`).toEqual([]);
        if (old.length > 0) { steep++; expect(old[0]).toMatch(/climbs \d+% near \(\d+, \d+\) \(limit 15%\)/); }
      }
    }
    expect(steep, 'the 1.6.0 maps that climb past the bar').toBeGreaterThanOrEqual(2);
  }, 300_000);

  it('the generator gate fails a map on it: a 1.7.0 map held to a 5% bar is refused by the analyser', async () => {
    const r = mk(2, { size: 'M', players: 2, plateaus: 2 });
    expect((await gradeErrors(r, 0.05)).length).toBeGreaterThan(0);
  }, 120_000);
});

describe('the Wild 7p XL supply-near failure (fuzz case 435)', () => {
  it('analyses clean with the fixture palette, where the same case at 1.6.0 is an analyser error', async () => {
    const palette = loadPalette('fixture');
    const biome = loadBiome(palette.biomes[0] as string);
    const s = { ...fuzzSettings(435, 7), biome: biome.id };
    const errorsOf = async (version?: string): Promise<string[]> => {
      const r = generateChecked({ settings: s, palette, biome, ...(version === undefined ? {} : { version }) });
      const c = await compile(r.folder, { palette });
      const rep = analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: c.look.textures.length, roads: c.roads }, { palette, symmetry: symmetryOf(r.folder.doc), laneGradeMax: laneGradeBarOf(r.folder.doc, biome) });
      return rep.errors.map((e) => e.code);
    };
    expect(await errorsOf()).toEqual([]);
    expect((await errorsOf('1.6.0')).length, 'the 1.6.0 failure of this case').toBeGreaterThan(0);
  }, 300_000);
});
