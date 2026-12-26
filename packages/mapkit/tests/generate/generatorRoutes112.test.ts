/// <reference types="vite/client" />
// Acceptance for generator 1.12.0: every route between neighbouring bases passes an armed structure, on the 41 Step 0 recipes, seeds 1-4.
// Run alone: npx vitest run <this file> (in tests/slow-tests.txt). TC_ROUTES_SEEDS=1,2 splits the seeds across processes;
// TC_ROUTES_REPORT=<path> appends one JSON line per map (used to pin KNOWN_UNCOVERED). The bars are set from measurement.
import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MapGenSettingsV0 } from '@threat-command/packs';
import { u2050Host } from '../../cli/u2050Host';
import { analyze, compile, generateChecked, laneGradeBarOf, symmetryOf } from '../../src';
import { uncoveredRoutes } from '../../src/analyze/objectiveRoutes';
import { objectiveCounts } from '../../src/analyze/objectives';
import type { GroupName } from '../../src/generate/symmetry';
import { biome2050, palette2050, settingsOf } from '../helpers';

// TC_ROUTES_VERSION draws the same recipes at an earlier generator for the comparison table (docs/plans/gen-routes-1.12.md section 6); only with TC_ROUTES_REPORT, which pins nothing.
const VERSION = process.env.TC_ROUTES_REPORT ? process.env.TC_ROUTES_VERSION ?? '1.12.0' : '1.12.0';
const SEEDS = (process.env.TC_ROUTES_SEEDS ?? '1,2,3,4').split(',').map(Number);
const SIZES = ['S', 'M', 'L', 'XL'] as const;
const SYMMETRY = {
  c2: 'rotate', c3: 'rotate', c4: 'rotate', c5: 'rotate', c6: 'rotate', c7: 'rotate', d4: 'rotate',
  mx: 'mirror-x', my: 'mirror-y', md: 'mirror-diag', mxy: 'mirror-xy',
} as const satisfies Partial<Record<GroupName, MapGenSettingsV0['symmetry']>>;
type Family = 'far-diagonal' | 'far-axis';
type Recipe = {
  id: string; players: number; size: (typeof SIZES)[number]; group: keyof typeof SYMMETRY;
  mode: 'window' | 'no-window' | 'legacy-cannon'; family?: Family;
};
const recipe = (players: number, size: Recipe['size'], group: Recipe['group'], mode: Recipe['mode'] = 'window', family?: Family): Recipe => ({
  id: `${players}${size}-${group}${family === undefined ? '' : `-${family}`}`, players, size, group, mode, ...(family === undefined ? {} : { family }),
});
const MATRIX: readonly Recipe[] = [
  ...SIZES.flatMap((size) => (['c2', 'mx', 'my', 'md', 'mxy'] as const).map((group) =>
    recipe(2, size, group, size === 'S' && group !== 'c2' && group !== 'md' ? 'no-window' : 'window'))),
  ...SIZES.map((size) => recipe(3, size, 'c3', size === 'S' ? 'no-window' : 'window')),
  ...SIZES.flatMap((size) => (['mxy', 'c4'] as const).map((group) => recipe(4, size, group, size === 'S' ? 'no-window' : 'window'))),
  recipe(5, 'L', 'c5', 'legacy-cannon'), recipe(5, 'XL', 'c5', 'legacy-cannon'),
  recipe(6, 'L', 'c6', 'no-window'), recipe(6, 'XL', 'c6'), recipe(7, 'XL', 'c7', 'legacy-cannon'),
  recipe(8, 'XL', 'd4', 'window', 'far-diagonal'), recipe(8, 'XL', 'd4', 'window', 'far-axis'),
  recipe(5, 'M', 'c5', 'legacy-cannon'), recipe(7, 'L', 'c7', 'legacy-cannon'),
];
const settings = (r: Recipe, seed: number): MapGenSettingsV0 => settingsOf(seed, {
  players: r.players, size: r.size, symmetry: SYMMETRY[r.group], layout: seed % 2 === 1 ? 'star' : 'ring',
  biome: biome2050.id, objectives: 'standard',
});

/** Maps that still leave a route uncovered, pinned by recipe and seed. Matched exactly both ways: a fix or a regression fails the test. */
const KNOWN_UNCOVERED: Record<string, string> = {
  '4S-c4#2': 'no cannon pair on a small map; towers fail standing-room',
  '4S-c4#4': 'no cannon pair on a small map; towers fail standing-room',
  '4S-mxy#3': 'two towers fit, covering two of the four routes',
  '5M-c5#4': 'towers fail supply-gap on every route',
  '5XL-c5#4': 'tower sites found but none holds 200 units of its route',
  '6L-c6#4': 'no cannon pair; towers fail supply-gap',
  '7XL-c7#1': 'tower sites found but none holds 200 units of its route',
};
/** Lowest fraction of the maps that must be fully covered, measured, rounded down to 5%. */
const COVERED_BAR = 0.95;

type Row = { id: string; seed: number; players: number; towers: number; cannons: number; uncovered: string[]; warned: boolean; why: string[] };
const rows: Row[] = [];

describe(`generator ${VERSION} route coverage`, () => {
  for (const r of MATRIX) {
    it.each(SEEDS)(`${r.id} seed %i`, async (seed) => {
      const res = generateChecked({ settings: settings(r, seed), palette: palette2050, biome: biome2050, version: VERSION });
      const comp = await compile(res.folder, { palette: palette2050 });
      const bar = laneGradeBarOf(res.folder.doc, biome2050);
      const rep = analyze(
        { map: comp.map, heights: comp.heights, cliffs: comp.cliffs, logicHash: comp.logicHash, textureCount: comp.look.textures.length, roads: comp.roads },
        { palette: palette2050, symmetry: symmetryOf(res.folder.doc), ...(bar === undefined ? {} : { laneGradeMax: bar }), host: u2050Host() },
      );
      const uncovered = uncoveredRoutes(rep.objectives);
      const warned = rep.warnings.some((w) => w.code === 'objective-route-uncovered');
      const count = (role: string): number => res.folder.doc.objects.filter((o) => o.template === palette2050.objectives![role as 'cannon']).length;
      const row: Row = { id: r.id, seed, players: r.players, towers: count('droneTower'), cannons: count('cannon'), uncovered, warned, why: ((res.folder.doc.meta.lineage.generator as { objectiveRoutes?: { role: string; status: string; reason?: string }[] }).objectiveRoutes ?? []).map((d) => `${d.role[0]}:${d.status === 'routeSite' ? 'ok' : d.reason}`) };
      rows.push(row);
      if (process.env.TC_ROUTES_REPORT) appendFileSync(process.env.TC_ROUTES_REPORT, `${JSON.stringify(row)}\n`);
      // The analyser warns exactly when a route is uncovered.
      if (VERSION === '1.12.0') expect(warned).toBe(uncovered.length > 0);
      // Towers never exceed one per start, and cannons stay at the table (a 2-player mirrored pair is two).
      expect(row.towers).toBeLessThanOrEqual(Math.max(objectiveCounts(r.players, r.group, true).droneTower, r.players));
      expect(row.cannons).toBeLessThanOrEqual(Math.max(objectiveCounts(r.players, r.group, true).cannon, r.players === 2 ? 2 : 0));
      if (process.env.TC_ROUTES_REPORT) return;
      const key = `${r.id}#${seed}`;
      expect(uncovered.length > 0 ? KNOWN_UNCOVERED[key] ?? 'UNPINNED' : 'covered', key).toBe(uncovered.length > 0 ? KNOWN_UNCOVERED[key] : 'covered');
      if (uncovered.length === 0) expect(KNOWN_UNCOVERED[key], `${key} is covered now: remove it from KNOWN_UNCOVERED`).toBeUndefined();
    }, 900_000);
  }
  it('the covered share meets the bar', () => {
    if (process.env.TC_ROUTES_REPORT || SEEDS.length < 4) return;
    const covered = rows.filter((x) => x.uncovered.length === 0).length;
    expect(covered / rows.length).toBeGreaterThanOrEqual(COVERED_BAR);
  });
});
