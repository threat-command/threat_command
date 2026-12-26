// Generator 1.11.0 (docs/plans/2050-step6-maps-help-controls.md M2): a river from one bank of the map to the other for the star and ring layouts, beside the closed ring, and a river on Small
// 2-player maps (where the ring has no room). 1.10.0 keeps its output byte for byte (goldens-1.10.0.json, recorded from the generator before 1.11.0 existed). Every lane that meets the river
// crosses it on a bridge: the checks below name the lane and the place.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createTerrain, fromMapPack } from '@threat-command/sim';
import type { MapGenSettingsV0 } from '@threat-command/packs';
import { compile, generateChecked } from '../../src';
import type { MapSrcFolder } from '../../src';
import { generatedMapChecks } from '../../src/generate/checks';
import { GENERATOR_VERSIONS } from '../../src/generate/frame';
import { LANE_HALF } from '../../src/generate/lanes';
import { landJoined } from '../../src/generate/river';
import { biome2050, palette2050, settingsOf } from '../helpers';

// Every map here is drawn at an explicit version, 1.11.0 unless a test names another: 1.12.0 (routes) moves the maps this file measures, and 1.11.0 must keep its river output.
const mk = (seed: number, extra: Partial<MapGenSettingsV0>, version = '1.11.0'): ReturnType<typeof generateChecked> =>
  generateChecked({ settings: settingsOf(seed, { biome: 'u2050.temperate', ...extra }), palette: palette2050, biome: biome2050, version });

const folderHash = (f: MapSrcFolder): string =>
  createHash('sha256').update(JSON.stringify(f.doc)).update(Buffer.from(f.height.buffer, f.height.byteOffset, f.height.byteLength)).update(f.paint).update(f.passability).digest('hex');

type Golden = { layout: string; players: number; size: string; seed: number; roads: string; water?: string; symmetry?: string; logicHash: string; folderHash: string };
const goldens = (): { version: string; recipes: Golden[] } => JSON.parse(readFileSync(new URL('./goldens-1.10.0.json', import.meta.url), 'utf8'));
const settingsOfGolden = (r: Golden): Partial<MapGenSettingsV0> => ({
  layout: r.layout as 'star', players: r.players, size: r.size as 'M', roads: r.roads as 'many',
  ...(r.water === undefined ? {} : { water: r.water as 'river' }), ...(r.symmetry === undefined ? {} : { symmetry: r.symmetry as 'rotate' }),
});

/** Small and Medium 2-player river maps of the star layout: [seed, size, symmetry, courses]. Seeds 9 and 21 have no ring at 1.10.0 (no room), so they had lakes only. */
const BANK: [number, 'S' | 'M', 'mirror-x' | 'mirror-xy' | 'rotate', number][] = [[9, 'S', 'mirror-x', 1], [21, 'S', 'mirror-xy', 2], [3, 'S', 'rotate', 2], [5, 'M', 'mirror-xy', 2], [6, 'M', 'rotate', 2]];
const bankMap = (seed: number, size: 'S' | 'M', symmetry: string): ReturnType<typeof mk> => mk(seed, { layout: 'star', players: 2, size, roads: 'some', water: 'river', symmetry: symmetry as 'rotate' });

describe('1.11.0 is a version, and 1.10.0 keeps its output', () => {
  it('1.11.0 is a listed version after 1.10.0, and a map drawn at it records it', () => {
    expect(GENERATOR_VERSIONS).toContain('1.11.0');
    expect(GENERATOR_VERSIONS[GENERATOR_VERSIONS.indexOf('1.11.0') - 1]).toBe('1.10.0');
    expect(mk(1, { size: 'S', players: 2 }).folder.doc.meta.lineage.generator?.version).toBe('1.11.0');
  });

  it('every recorded 1.10.0 recipe (goldens-1.10.0.json, recorded before 1.11.0 existed, 8 of them river maps) is byte for byte the same map: logicHash and a hash of the whole source folder', async () => {
    const g = goldens();
    expect(g.version).toBe('1.10.0');
    expect(g.recipes.length).toBe(22);
    expect(g.recipes.filter((r) => r.water === 'river').length).toBe(8);
    for (const r of g.recipes) {
      const f = mk(r.seed, settingsOfGolden(r), '1.10.0').folder;
      expect((await compile(f, { palette: palette2050 })).logicHash, `${r.layout} ${r.players}p ${r.size} ${r.seed} ${r.water ?? ''} ${r.symmetry ?? ''}`).toBe(r.logicHash);
      expect(folderHash(f), `${r.layout} ${r.players}p ${r.size} ${r.seed} (source folder)`).toBe(r.folderHash);
    }
  }, 1_800_000);

  it('the goldens can fail: the 1.11.0 map of a recorded river recipe is a different map', async () => {
    const r = goldens().recipes.find((x) => x.water === 'river' && x.seed === 21) as Golden;
    const f = mk(r.seed, settingsOfGolden(r)).folder;
    expect(folderHash(f)).not.toBe(r.folderHash);
    expect((await compile(f, { palette: palette2050 })).logicHash).not.toBe(r.logicHash);
  }, 300_000);

  it('only rivers moved: a map with no river or lakes only is the same map at 1.10.0 and 1.11.0 (same logicHash; the source differs in the version it records)', async () => {
    for (const water of ['none', 'lakes'] as const) {
      const extra = { layout: 'star' as const, players: 2, size: 'S' as const, roads: 'some' as const, water, symmetry: 'mirror-xy' as const };
      const a = await compile(mk(21, extra).folder, { palette: palette2050 });
      const b = await compile(mk(21, extra, '1.10.0').folder, { palette: palette2050 });
      expect(a.logicHash, water).toBe(b.logicHash);
    }
  }, 300_000);
});

describe('a bank-to-bank river', () => {
  it('a Small 2-player map whose ring has no room had lakes only at 1.10.0, and has a river of 1 or 2 courses at 1.11.0 that runs from edge to edge', () => {
    for (const [seed, size, symmetry, courses] of BANK.slice(0, 2)) {
      const extra = { layout: 'star' as const, players: 2, size, roads: 'some' as const, water: 'river' as const, symmetry };
      const old = mk(seed, extra, '1.10.0').folder.doc;
      expect(old.water.some((w) => w.flow !== undefined), `${seed} at 1.10.0`).toBe(false);
      expect(old.bridges.length).toBe(0);
      const now = bankMap(seed, size, symmetry);
      expect(now.passed).toBe(true);
      expect(now.features.some((x) => x.startsWith('river bank-to-bank'))).toBe(true);
      const flows = now.folder.doc.water.filter((w) => w.flow !== undefined);
      expect(flows.length).toBeGreaterThanOrEqual(courses);
      expect(new Set(flows.map((w) => JSON.stringify(w.flow?.centerline))).size).toBe(courses);
    }
  });

  it.each(BANK)('seed %i %s %s: open flow (closed: false), each course from one map edge to another, the courses images of one another under the symmetry group, keeping 80 units clear of every base pad', (seed, size, symmetry, courses) => {
    const { folder, passed } = bankMap(seed, size, symmetry);
    expect(passed).toBe(true);
    const doc = folder.doc;
    const side = (doc.grid.samplesX - 1 - 2 * doc.grid.border) * 10;
    const flows = doc.water.filter((w) => w.flow !== undefined).map((w) => w.flow as NonNullable<typeof w.flow>);
    const lines = [...new Map(flows.map((fl) => [JSON.stringify(fl.centerline), fl])).values()];
    expect(lines.length).toBe(courses);
    const onEdge = (p: readonly number[]): boolean => p[0] === 0 || p[1] === 0 || Math.abs((p[0] as number) - side) < 0.01 || Math.abs((p[1] as number) - side) < 0.01;
    for (const fl of lines) {
      expect(fl.closed).toBe(false);
      expect(onEdge(fl.centerline[0] as number[]), 'first point').toBe(true);
      expect(onEdge(fl.centerline.at(-1) as number[]), 'last point').toBe(true);
      for (const p of fl.centerline) for (const s of doc.players) expect(Math.hypot(p[0] - s.start[0], p[1] - s.start[1])).toBeGreaterThan(390 + fl.width / 2);
    }
    // invariance: the image of every point of a course under the group lies on a course
    const images: ((p: number[]) => number[])[] = symmetry === 'mirror-x' ? [(p) => [side - (p[0] as number), p[1] as number]]
      : symmetry === 'mirror-xy' ? [(p) => [side - (p[0] as number), p[1] as number], (p) => [p[0] as number, side - (p[1] as number)], (p) => [side - (p[0] as number), side - (p[1] as number)]]
        : [(p) => [side - (p[0] as number), side - (p[1] as number)]];
    const nearCourse = (q: number[]): number => {
      let best = Infinity;
      for (const fl of lines) for (let i = 0; i + 1 < fl.centerline.length; i++) {
        const a = fl.centerline[i] as number[]; const b = fl.centerline[i + 1] as number[];
        const vx = (b[0] as number) - (a[0] as number); const vy = (b[1] as number) - (a[1] as number);
        const l2 = vx * vx + vy * vy;
        const t = l2 === 0 ? 0 : Math.min(1, Math.max(0, (((q[0] as number) - (a[0] as number)) * vx + ((q[1] as number) - (a[1] as number)) * vy) / l2));
        best = Math.min(best, Math.hypot((q[0] as number) - ((a[0] as number) + vx * t), (q[1] as number) - ((a[1] as number) + vy * t)));
      }
      return best;
    };
    for (const fl of lines) for (const p of fl.centerline) for (const img of images) expect(nearCourse(img(p as number[])), `image of (${p[0]}, ${p[1]})`).toBeLessThan(3);
  });
});

describe('every lane crosses the bank-to-bank river on a bridge', () => {
  it.each(BANK)('seed %i %s %s: the lane checks of the fuzz gate are clean, and every lane sample under water is within a lane width of a bridge', async (seed, size, symmetry) => {
    const { folder, passed } = bankMap(seed, size, symmetry);
    expect(passed).toBe(true);
    const c = await compile(folder, { palette: palette2050 });
    expect(generatedMapChecks(folder, c, palette2050)).toEqual([]);
    const doc = folder.doc;
    // the river is crossed: at least two bridges, and some lane really is under water where it crosses (so the loop below is not empty)
    expect(doc.bridges.length).toBeGreaterThanOrEqual(2);
    const terrain = createTerrain(fromMapPack(c.mapInput()));
    const distTo = (p: number[], a: number[], b: number[]): number => {
      const vx = (b[0] as number) - (a[0] as number); const vy = (b[1] as number) - (a[1] as number);
      const l2 = vx * vx + vy * vy;
      const t = l2 === 0 ? 0 : Math.min(1, Math.max(0, (((p[0] as number) - (a[0] as number)) * vx + ((p[1] as number) - (a[1] as number)) * vy) / l2));
      return Math.hypot((p[0] as number) - ((a[0] as number) + vx * t), (p[1] as number) - ((a[1] as number) + vy * t));
    };
    let wet = 0;
    for (const l of doc.ai.lanes) for (let k = 0; k + 1 < l.points.length; k++) {
      const a = l.points[k] as number[]; const b = l.points[k + 1] as number[];
      const n = Math.max(1, Math.ceil(Math.hypot((b[0] as number) - (a[0] as number), (b[1] as number) - (a[1] as number)) / 10));
      for (let q = 0; q <= n; q++) {
        const p = [(a[0] as number) + (((b[0] as number) - (a[0] as number)) * q) / n, (a[1] as number) + (((b[1] as number) - (a[1] as number)) * q) / n];
        if (!terrain.isUnderWater(p[0] as number, p[1] as number)) continue;
        wet++;
        expect(doc.bridges.some((br) => distTo(p, br.from, br.to) <= LANE_HALF + 10), `${l.role}${l.target} under water at (${Math.round(p[0] as number)}, ${Math.round(p[1] as number)}) with no bridge`).toBe(true);
      }
    }
    expect(wet, 'lane samples under water').toBeGreaterThan(0);
  }, 300_000);

  it('without its bridges the same map names a lane under water (the check fails when crossing placement is broken)', async () => {
    const { folder } = bankMap(21, 'S', 'mirror-xy');
    const cut = structuredClone(folder) as MapSrcFolder;
    cut.doc.bridges = [];
    const c = await compile(cut, { palette: palette2050 });
    expect(generatedMapChecks(cut, c, palette2050).join(' ')).toMatch(/lane-under-water/);
  }, 120_000);
});

describe('landJoined: a strip of land no bridge reaches is refused', () => {
  const f = { w: 1000, h: 1000 } as Parameters<typeof landJoined>[0];
  // one straight river across the map at y = 700: the land above it is a strip, the rest below
  const dist = (_x: number, y: number): number => Math.abs(y - 700);
  it('with no crossing the two banks are two regions; with one crossing they are joined', () => {
    expect(landJoined(f, dist, 60, [])).toBe(false);
    expect(landJoined(f, dist, 60, [{ at: [500, 700], n: [0, 1], route: 0 }])).toBe(true);
  });
});
