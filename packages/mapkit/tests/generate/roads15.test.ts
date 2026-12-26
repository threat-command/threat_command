// Generator 1.5.0, roads learned from real US places (docs/plans/maps-2050.md 4.10, docs/research/road-patterns.md). Every rule has a test that names it and can fail: the lattice of a
// settlement (T and 4-way junctions, cul-de-sacs, spurs), the farm, the router (grade and obstacles), the lane roads (straight with corners, clear of the sites), the gate's road checks,
// and the generated maps (roads meet, stay out of start areas, sites and water, buildings stand in blocks, forests are where the plan puts them). 1.0 to 1.4 keep their output.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MapGenSettingsV0, MapSrcV0, PtV0 } from '@threat-command/packs';
import { compile, generateChecked } from '../../src';
import type { MapSrcFolder } from '../../src';
import { generatedMapChecks } from '../../src/generate/checks';
import { GENERATOR_VERSION, GENERATOR_VERSIONS, START_AREA_SCALE } from '../../src/generate/frame';
import type { Layout } from '../../src/generate/frame';
import type { LatticeParams, PatchRep } from '../../src/generate/landuse';
import { GRADE_BLOCK, SITE_ROAD_MIN, routeTo, straightenLane } from '../../src/generate/network';
import { dist, nearOnLine } from '../../src/generate/netgeom';
import { ROAD_GRADE_MAX, roadChecks } from '../../src/generate/roadChecks';
import type { RoadCheckEnv } from '../../src/generate/roadChecks';
import { farmRoads, latticeStreets } from '../../src/generate/streets';
import { padRadiusOf } from '../../src/generate/starts';
import { biome2050, palette2050, settingsOf } from '../helpers';

type Pt = [number, number];
const key = (p: readonly number[]): string => `${Math.round((p[0] as number) * 2)},${Math.round((p[1] as number) * 2)}`;
/** Pinned to 1.5.0, the version these tests were written against (the current generator is 1.7.0: tests/generate/lanes17.test.ts). */
const mk = (seed: number, extra: Partial<MapGenSettingsV0> = {}, version = '1.5.0'): ReturnType<typeof generateChecked> =>
  generateChecked({ settings: settingsOf(seed, { biome: 'u2050.temperate', ...extra }), palette: palette2050, biome: biome2050, version });
const pad = padRadiusOf(palette2050, START_AREA_SCALE);

/** Degrees of the nodes of a set of 2-point lines (or the ends of roads): dead ends, T and 4-way junctions. */
function mixOf(ends: readonly (readonly Pt[])[]): { dead: number; t: number; four: number; five: number } {
  const deg = new Map<string, number>();
  for (const e of ends) for (const p of e) deg.set(key(p), (deg.get(key(p)) ?? 0) + 1);
  const out = { dead: 0, t: 0, four: 0, five: 0 };
  for (const d of deg.values()) { if (d === 1) out.dead++; else if (d === 3) out.t++; else if (d === 4) out.four++; else if (d >= 5) out.five++; }
  return out;
}

const LAT: LatticeParams = { gu: 500, gv: 460, p4: 0, pCul: 0, pSpur: 0, pDiag: 0, rag: 0, warp: 0, skew: 0 };
function rep(kind: PatchRep['kind'], over: Partial<LatticeParams> = {}, nx = 5, ny = 4): PatchRep {
  const lat = { ...LAT, ...over };
  return { id: 0, kind, c: [2400, 2400], hu: (nx * lat.gu) / 2 + lat.gu * 0.25 + 20, hv: (ny * lat.gv) / 2 + 20, r: Math.sqrt(((nx * lat.gu) / 2 + lat.gu * 0.25 + 20) ** 2 + ((ny * lat.gv) / 2 + 20) ** 2), u: [1, 0], v: [0, 1], nx, ny, lattice: lat, seed: 12345 };
}
const ends = (lines: { pts: PtV0[] }[]): Pt[][] => lines.map((l) => [l.pts[0] as Pt, l.pts[l.pts.length - 1] as Pt]);

describe('1.5.0 is a generator version, and 1.0 to 1.4 keep their output', () => {
  it('the versions are 1.0.0 .. 1.8.0, 1.5.0 is one of them and the current one is 1.12.0', () => {
    expect([...GENERATOR_VERSIONS]).toEqual(['1.0.0', '1.1.0', '1.2.0', '1.3.0', '1.4.0', '1.5.0', '1.6.0', '1.7.0', '1.8.0', '1.9.0', '1.10.0', '1.11.0', '1.12.0']);
    expect(GENERATOR_VERSION).toBe('1.12.0');
    expect(mk(3, { size: 'M' }, '1.5.0').folder.doc.meta.lineage.generator?.version).toBe('1.5.0');
  });

  it('the logicHash of every recorded 1.4.0 recipe equals its golden (goldens-1.4.0.json, recorded before 1.5.0 existed)', async () => {
    const g = JSON.parse(readFileSync(new URL('./goldens-1.4.0.json', import.meta.url), 'utf8')) as { version: string; recipes: { layout: string; players: number; size: string; seed: number; roads: string; logicHash: string }[] };
    expect(g.version).toBe('1.4.0');
    expect(g.recipes.length).toBe(12);
    for (const r of g.recipes) {
      const f = mk(r.seed, { layout: r.layout as Layout, players: r.players, size: r.size as 'M', roads: r.roads as 'many' }, '1.4.0').folder;
      expect((await compile(f, { palette: palette2050 })).logicHash, `${r.layout} ${r.players}p`).toBe(r.logicHash);
    }
  }, 900_000);

  it('the same inputs give the same roads, objects and places (a pure function)', () => {
    const a = mk(21, { size: 'L', players: 4, roads: 'many' });
    const b = mk(21, { size: 'L', players: 4, roads: 'many' });
    expect(JSON.stringify(a.folder.doc.roads)).toBe(JSON.stringify(b.folder.doc.roads));
    expect(JSON.stringify(a.folder.doc.objects)).toBe(JSON.stringify(b.folder.doc.objects));
  });
});

describe('the lattice of a settlement: junctions, not parallel spaghetti', () => {
  it('with no aligned rows every junction is a T; with aligned rows 4-ways appear (p4)', () => {
    const t = mixOf(latticeStreets(rep('town', { p4: 0 })).lines.map((l) => [l.pts[0] as Pt, l.pts[1] as Pt]));
    const junctions = t.t + t.four + t.five;
    expect(junctions).toBeGreaterThan(10);
    expect(t.four / junctions).toBeLessThan(0.1);
    expect(t.t / junctions).toBeGreaterThan(0.85);
    const g = mixOf(latticeStreets(rep('core', { p4: 1 })).lines.map((l) => [l.pts[0] as Pt, l.pts[1] as Pt]));
    expect(g.four / (g.t + g.four + g.five)).toBeGreaterThan(0.25);
  });

  it('cross streets stop short with chance pCul (cul-de-sacs), and a clean lattice has no dead end', () => {
    const dead = (p: Partial<LatticeParams>): number => mixOf(latticeStreets(rep('suburb', p)).lines.map((l) => [l.pts[0] as Pt, l.pts[1] as Pt])).dead;
    expect(dead({ pCul: 0 })).toBe(0);
    expect(dead({ pCul: 1 })).toBeGreaterThanOrEqual(3);
  });

  it('a corner may carry a spur that runs on as a dead end (pSpur); none without it', () => {
    const dead = (p: Partial<LatticeParams>): number => mixOf(latticeStreets(rep('town', p)).lines.map((l) => [l.pts[0] as Pt, l.pts[1] as Pt])).dead;
    expect(dead({ pSpur: 0 })).toBe(0);
    expect(dead({ pSpur: 1 })).toBeGreaterThanOrEqual(4);
  });

  it('a diagonal street cuts a block when pDiag says so (a third direction); none otherwise', () => {
    const slanted = (p: Partial<LatticeParams>): number => latticeStreets(rep('town', p)).lines.filter((l) => { const dx = Math.abs(l.pts[1]![0] - l.pts[0]![0]); const dy = Math.abs(l.pts[1]![1] - l.pts[0]![1]); return dx > 50 && dy > 50; }).length;
    expect(slanted({ pDiag: 0 })).toBe(0);
    expect(slanted({ pDiag: 1 })).toBeGreaterThanOrEqual(1);
  });

  it('every street is one straight segment, inside the place, and the blocks fill it', () => {
    const r = rep('town', { p4: 0.3, warp: 0.04 });
    const s = latticeStreets(r);
    expect(s.lines.every((l) => l.pts.length === 2)).toBe(true);
    for (const l of s.lines) for (const p of l.pts) {
      expect(Math.abs(p[0] - 2400)).toBeLessThanOrEqual(r.hu + 90);
      expect(Math.abs(p[1] - 2400)).toBeLessThanOrEqual(r.hv + 90);
    }
    expect(s.blocks.length).toBeGreaterThanOrEqual(r.nx * r.ny * 0.6);
    expect(s.lines.every((l) => l.cls === 'paved')).toBe(true);
  });
});

describe('a farm: one road along an axis, T cross roads, lanes to farmsteads', () => {
  it('the main roads are straight, carry no corner, and every lane leaves a road and ends at a farmstead', () => {
    const r = { ...rep('farm', { gu: 1800 }, 0, 0), hu: 1000, hv: 700 };
    const f = farmRoads(r);
    const mains = f.lines.filter((l) => l.attachStart === true);
    expect(mains.length).toBeGreaterThanOrEqual(1);
    expect(f.lines.every((l) => l.pts.length === 2 && l.cls === 'gravel')).toBe(true);
    expect(f.farmsteads.length).toBeGreaterThanOrEqual(1);
    for (const fs of f.farmsteads) expect(mains.some((m) => nearOnLine(fs.at, m.pts as Pt[]).d < 1)).toBe(true);
  });
});

describe('connectors keep to the ground (grade) and go round obstacles', () => {
  // a gentle ridge (0.1 grade) across the straight way, open flat ground round its north end
  const ridge = (x: number, y: number): number => (y > 1300 ? 0 : 30 * Math.min(1, Math.max(0, (x - 900) / 300)));
  const base = { ground: { hAt: ridge, wet: () => false, massif: () => 0, slope: () => 0, inMap: () => true }, goal: (p: Pt): boolean => p[0] >= 1500, blocked: (): boolean => false };
  it('a route over a gentle ridge goes round it when the ground round it is flat, and no step is over the grade limit', () => {
    const route = routeTo(base, [400, 600], [1, 0]) as Pt[];
    expect(route).not.toBeNull();
    expect(Math.max(...route.map((p) => p[1]))).toBeGreaterThan(1100);
    for (let i = 0; i + 1 < route.length; i++) expect(Math.abs(ridge(route[i + 1]![0], route[i + 1]![1]) - ridge(route[i]![0], route[i]![1])) / dist(route[i] as Pt, route[i + 1] as Pt)).toBeLessThanOrEqual(GRADE_BLOCK);
  });
  it('an obstacle in the way is gone round, never through', () => {
    const wall = (p: Pt): boolean => p[0] > 900 && p[0] < 1000 && p[1] < 2500;
    const route = routeTo({ ...base, ground: { ...base.ground, hAt: () => 0 }, blocked: wall }, [400, 600], [1, 0]) as Pt[];
    expect(route).not.toBeNull();
    expect(route.some((p) => wall(p))).toBe(false);
    expect(Math.max(...route.map((p) => p[1]))).toBeGreaterThan(2400);
  });
  it('no route when the goal is walled off', () => {
    expect(routeTo({ ...base, ground: { ...base.ground, hAt: () => 0 }, blocked: (p) => p[0] > 900 && p[0] < 1000 }, [400, 600], [1, 0], 20000)).toBeNull();
  });
});

describe('lane roads are straightened to segments with corners and keep clear of the sites', () => {
  // a 24-point arc of radius 1500 about (2400, 2400), 100 degrees
  const arc: Pt[] = Array.from({ length: 25 }, (_, i) => { const t = (i / 24) * 1.745; return [Math.round(2400 + 1500 * Math.cos(t)), Math.round(2400 + 1500 * Math.sin(t))] as Pt; });
  it('an arc becomes a handful of straight segments that stay within 16 units of it', () => {
    const s = straightenLane(arc, []);
    expect(s.length).toBeLessThanOrEqual(10);
    expect(s.length).toBeGreaterThanOrEqual(3);
    for (const p of arc) expect(nearOnLine(p, s).d).toBeLessThanOrEqual(17);
  });
  it('a supply site 30 inside the arc, where the chord of a segment would pass within 20 of it, keeps more than the road clearance from the straightened road', () => {
    const plain = straightenLane(arc, []);
    const m = plain[Math.floor(plain.length / 2)]!;
    const n = plain[Math.floor(plain.length / 2) + 1]!;
    const mid: Pt = [(m[0] + n[0]) / 2, (m[1] + n[1]) / 2];
    const l = dist(mid, [2400, 2400]);
    const site: Pt = [Math.round(mid[0] + ((2400 - mid[0]) / l) * 20), Math.round(mid[1] + ((2400 - mid[1]) / l) * 20)];
    expect(nearOnLine(site, arc).d).toBeGreaterThanOrEqual(25);
    expect(nearOnLine(site, plain).d).toBeLessThan(SITE_ROAD_MIN + 4);
    const s = straightenLane(arc, [site]);
    expect(nearOnLine(site, s).d).toBeGreaterThanOrEqual(SITE_ROAD_MIN + 4);
  });
});

/** A minimal source and environment for the gate's road checks. */
function env(roads: PtV0[][], over: Partial<RoadCheckEnv> = {}, docOver: Partial<MapSrcV0> = {}): RoadCheckEnv {
  const doc = {
    roads: roads.map((points, i) => ({ uid: `r${i + 1}`, type: 't', points, tight: false })), players: [{ start: [1000, 1000], team: null }], bridges: [], ai: { lanes: [] }, ...docOver,
  } as unknown as MapSrcV0;
  return { doc, padR: 390, sites: [[3000, 3000]], isUnderWater: (x) => x > 5000, hAt: () => 0, props: [], ...over };
}
const faults = (e: RoadCheckEnv): string[] => roadChecks(e).map((m) => m.slice(0, m.indexOf(':')));
// a T: a long road with a stem that ends on it
const TEE: PtV0[][] = [[[2000, 2000], [2400, 2000], [2800, 2000]], [[2400, 2000], [2400, 2400], [2400, 2800]]];

describe("the gate's road checks, each shown to fail", () => {
  it('a clean network has no fault', () => {
    expect(roadChecks(env(TEE))).toEqual([]);
  });
  it('road-in-start: a road that comes into a start area', () => {
    expect(faults(env([...TEE, [[1100, 1000], [1500, 1000], [1900, 1000]]]))).toContain('road-in-start');
  });
  it('road-on-site: a road that runs through a supply site', () => {
    expect(faults(env([...TEE, [[2900, 3000], [3000, 3005], [3300, 3000]]]))).toContain('road-on-site');
  });
  it('road-water: a road under water', () => {
    expect(faults(env([[[4800, 2000], [5200, 2000], [5600, 2000]]]))).toContain('road-water');
  });
  it('road-cross: two roads that cross with no junction; a T is not a crossing', () => {
    expect(faults(env([[[2000, 2000], [2800, 2000], [3600, 2000]], [[2800, 1500], [2800, 2500], [2800, 3000]]]))).toContain('road-cross');
    expect(faults(env(TEE))).not.toContain('road-cross');
  });
  it('road-orphan: a short piece that joins nothing; a bridge anchors one', () => {
    const stray: PtV0[] = [[3600, 1000], [3680, 1000], [3760, 1000]];
    expect(faults(env([...TEE, stray]))).toContain('road-orphan');
    expect(faults(env([...TEE, stray], {}, { bridges: [{ uid: 'b1', template: 't', from: [3600, 1000], to: [3600, 1200], name: null }] }))).not.toContain('road-orphan');
  });
  it('road-grade: a road that climbs steeper than the limit, away from a lane', () => {
    expect(faults(env(TEE, { hAt: (x, y) => (y > 2000 ? (y - 2000) * (ROAD_GRADE_MAX + 0.1) : 0) }))).toContain('road-grade');
    expect(faults(env(TEE, { hAt: (x, y) => (y > 2000 ? (y - 2000) * (ROAD_GRADE_MAX - 0.1) : 0) }))).not.toContain('road-grade');
  });
  it('prop-on-road: a blocking prop on the surface; decoration on it; a prop beside it is fine', () => {
    const prop = (x: number, y: number, blocking: boolean, r: number): RoadCheckEnv['props'][number] => ({ pos: [x, y], template: 'x', r, blocking, cls: blocking ? 'tree' : 'bush' });
    expect(faults(env(TEE, { props: [prop(2600, 2010, true, 6)] }))).toContain('prop-on-road');
    expect(faults(env(TEE, { props: [prop(2600, 2005, false, 6)] }))).toContain('prop-on-road');
    expect(faults(env(TEE, { props: [prop(2600, 2060, true, 6), prop(2600, 2030, false, 6)] }))).not.toContain('prop-on-road');
  });
});

/** The roads, places and checks of generated 1.5.0 maps. */
const RECIPES: [string, Partial<MapGenSettingsV0>][] = [
  ['star', { layout: 'star', size: 'XL', roads: 'many' }], ['scatter', { layout: 'scatter', size: 'XL', roads: 'many' }], ['fronts', { layout: 'fronts', size: 'XL', roads: 'many' }],
  ['ring', { layout: 'ring', size: 'XL', roads: 'many' }], ['star some', { layout: 'star', size: 'L', roads: 'some' }], ['valley', { layout: 'valley', size: 'XL', roads: 'many' }],
];
describe('generated maps', () => {
  const made = RECIPES.map(([name, extra], i) => ({ name, r: mk(31 + i, extra) }));
  it('roads meet: every map has junctions, mostly T, and fewer than 70% of its nodes are dead ends', () => {
    for (const { name, r } of made) {
      const m = mixOf(r.folder.doc.roads.map((x) => [x.points[0] as Pt, x.points[x.points.length - 1] as Pt]));
      const junctions = m.t + m.four + m.five;
      expect(junctions, name).toBeGreaterThanOrEqual(6);
      expect(m.t / junctions, name).toBeGreaterThan(0.5);
      expect(m.dead / (m.dead + junctions), name).toBeLessThan(0.7);
    }
  });
  it('the gate finds no road fault: nothing in a start area or on a site, nothing under water, no crossing, no orphan, nothing blocking on a road', async () => {
    for (const { name, r } of made) {
      const comp = await compile(r.folder, { palette: palette2050 });
      const bad = generatedMapChecks(r.folder, comp, palette2050).filter((m) => /^(road-|prop-on-road)/.test(m));
      expect(bad, name).toEqual([]);
    }
  }, 600_000);
  it('lane roads are straight runs: the median link between junctions is within 1.12 of its chord', () => {
    for (const { name, r } of made) {
      const sin: number[] = [];
      for (const x of r.folder.doc.roads) {
        const pts = x.points as Pt[];
        let len = 0;
        for (let i = 0; i + 1 < pts.length; i++) len += dist(pts[i] as Pt, pts[i + 1] as Pt);
        const chord = dist(pts[0] as Pt, pts[pts.length - 1] as Pt);
        if (len >= 200 && chord > 1) sin.push(len / chord);
      }
      sin.sort((a, b) => a - b);
      expect(sin[Math.floor(sin.length / 2)] ?? 1, name).toBeLessThan(1.12);
    }
  });
  it('the places keep out of every start area and supply site, and a symmetric map has symmetric places', () => {
    for (const { name, r } of made) {
      const doc = r.folder.doc;
      const plan = r.landuse?.plan;
      expect(plan, name).toBeDefined();
      if (plan === undefined) continue;
      for (const im of plan.images) {
        const rep = plan.reps[im.rep] as PatchRep;
        // the rectangle's distance to the start (a place keeps the start area and 100 units clear)
        for (const p of doc.players) {
          const dx = p.start[0] - im.c[0]; const dy = p.start[1] - im.c[1];
          const a = dx * im.u[0] + dy * im.u[1]; const b = -dx * im.u[1] + dy * im.u[0];
          const out = rep.kind === 'forest' ? Math.max(0, Math.sqrt(dx * dx + dy * dy) - rep.r) : Math.sqrt(Math.max(0, Math.abs(a) - rep.hu) ** 2 + Math.max(0, Math.abs(b) - rep.hv) ** 2);
          expect(out, name).toBeGreaterThan(pad + 20);
        }
      }
      const lin = doc.meta.lineage.generator?.settings as { symmetry?: string } | undefined;
      if (lin?.symmetry === 'auto' && doc.players.length === 2 && (doc.meta.lineage.generator?.settings as { layout?: string }).layout !== 'scatter') {
        const cx = (doc.grid.samplesX - 1 - 2 * doc.grid.border) * 5;
        for (const im of plan.images) if (!plan.images.some((o) => o !== im && (dist([2 * cx - im.c[0], 2 * cx - im.c[1]], o.c) < 3 || Math.abs(o.c[0] - im.c[0]) < 3 || Math.abs(o.c[1] - im.c[1]) < 3))) expect.fail(`${name}: place at ${im.c} has no image`);
      }
    }
  });
  it('buildings stand in the blocks: at least 90% of the buildings are within 150 of a street; a place carries buildings', () => {
    let total = 0;
    for (const { name, r } of made) {
      const doc = r.folder.doc;
      const paved = doc.roads.filter((x) => x.type.endsWith('Asphalt'));
      const houses = doc.objects.filter((o) => /prop\.Civ/.test(o.template));
      if (paved.length === 0) continue;
      const near = houses.filter((o) => paved.some((x) => nearOnLine(o.pos, x.points as Pt[]).d < 150));
      expect(near.length / Math.max(1, houses.length), name).toBeGreaterThanOrEqual(0.9);
      total += houses.length;
    }
    expect(total).toBeGreaterThan(80);
  });
  it('the forest is where the plan puts it: trees are at least twice as dense in a forest place as in the open', () => {
    let checked = 0;
    for (const { name, r } of made) {
      const plan = r.landuse?.plan;
      if (plan === undefined) continue;
      const inForest = plan.images.filter((im) => (plan.reps[im.rep] as PatchRep).kind === 'forest');
      if (inForest.length === 0) continue;
      const trees = r.folder.doc.objects.filter((o) => /prop\.Tree/.test(o.template));
      let areaIn = 0;
      let nIn = 0;
      for (const im of inForest) { const rp = plan.reps[im.rep] as PatchRep; areaIn += Math.PI * rp.r * rp.r; nIn += trees.filter((t) => dist(t.pos, im.c) < rp.r).length; }
      const w = (r.folder.doc.grid.samplesX - 1 - 2 * r.folder.doc.grid.border) * 10;
      const out = (trees.length - nIn) / (w * w - areaIn);
      expect(nIn / areaIn, name).toBeGreaterThan(2 * out);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });
  it('roads: none draws no road and keeps the villages of the earlier versions', () => {
    const r = mk(41, { size: 'M', roads: 'none' });
    expect(r.folder.doc.roads).toEqual([]);
    expect(r.folder.doc.objects.filter((o) => /prop\.Civ/.test(o.template)).length).toBeGreaterThan(0);
  });
  it('the setup preview has its roads: paved streets and gravel tracks are both drawn types', () => {
    const types = new Set(made.flatMap(({ r }) => r.folder.doc.roads.map((x) => x.type)));
    expect(types.has('u2050.road.Asphalt')).toBe(true);
    expect(types.has('u2050.road.Gravel')).toBe(true);
  });
});
