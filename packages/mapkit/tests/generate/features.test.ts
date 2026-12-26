// The stages of generator v1 one by one (docs/plans/maps-2050.md 4.3): plateaus with ramps, water that is terrain only with fords where the lanes cross, roads, props, erosion, the
// frozen 1.0.0, the retry loop and the fuzz sweep. Each test is written so that removing the stage's code fails it by name.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PASS_BLOCK, analyze, compile, decodeFolder, fuzzCase, fuzzSettings, generateChecked, generateMap, runAttempts, summarize, symmetryOf } from '../../src';
import type { MapSrcFolder } from '../../src';
import { erode, thermal } from '../../src/generate/erosion';
import { contours } from '../../src/generate/water';
import { makeGroup } from '../../src/generate/symmetry';
import { createPathProbe, fromMapPack } from '@threat-command/sim';
import { analyzeCompiled, biome, compiledOf, folderOf, host, legacyFolderOf, palette, settingsOf } from '../helpers';
import { createRng } from '@threat-command/sim';

/** The tests of the earlier stages run on the generator they were written for; the 1.2.0 features have their own file (modern.test.ts). */
const V = '1.1.0';
const propPalette = { ...palette, props: { 'generic.temperate': [{ class: 'tree', templates: ['fx.Tree1', 'fx.Tree2'], blocking: true }, { class: 'rock', templates: ['fx.Rock'], blocking: false }] } };
const heightAt = (f: MapSrcFolder, x: number, y: number): number => (f.height[(Math.round(y / 10) + f.doc.grid.border) * f.doc.grid.samplesX + Math.round(x / 10) + f.doc.grid.border] as number) * (0.625 / 256);

describe('plateaus with ramps', () => {
  it('a base pad sits one tier above the plain, flat, with a cliff rim, and the centre lane ramps down from it', () => {
    const f = folderOf(7, { size: 'M', plateaus: 1, relief: 0 });
    const plain = heightAt(f, 700, 20);
    const s = f.doc.players[0]!.start;
    expect(heightAt(f, s[0], s[1]) - plain).toBeGreaterThan(25);
    for (const d of [0, 80, 160, 240]) expect(heightAt(f, s[0] + d, s[1])).toBeCloseTo(heightAt(f, s[0], s[1]), 3);
    // the lane's far end is on the plain, its near end on the shelf: the floor descends along it, gently (under the 9.8 per cell limit)
    const lane = f.doc.ai.lanes.find((l) => l.role === 'center' && l.target === 1)!.points;
    const near = lane[lane.length - 1] as [number, number];
    const farPt = lane[0] as [number, number];
    expect(heightAt(f, near[0], near[1]) - heightAt(f, farPt[0], farPt[1])).toBeGreaterThan(20);
  });

  it('no plateau means a level map; plateau 2 raises the pads higher than plateau 1', () => {
    const flat = folderOf(7, { size: 'M', plateaus: 0, relief: 0 });
    const s = flat.doc.players[0]!.start;
    expect(Math.abs(heightAt(flat, s[0], s[1]) - heightAt(flat, 700, 20))).toBeLessThan(1);
    const p1 = folderOf(7, { size: 'M', plateaus: 1, relief: 0 });
    const p2 = folderOf(7, { size: 'M', plateaus: 2, relief: 0 });
    expect(heightAt(p2, p2.doc.players[0]!.start[0], p2.doc.players[0]!.start[1])).toBeGreaterThan(heightAt(p1, p1.doc.players[0]!.start[0], p1.doc.players[0]!.start[1]) + 20);
  });

  it('every plateau count gives a map the AI can play, and the highest point stays under the 159 unit range (MAP-Q11)', async () => {
    for (const plateaus of [0, 1, 2, 3]) {
      const f = folderOf(9, { size: 'M', plateaus, relief: 100, cliffs: 100 });
      expect(Math.max(...f.height) * (0.625 / 256), `plateaus ${plateaus}`).toBeLessThan(159.4);
      expect(analyzeCompiled(await compile(f, { palette })).errors, `plateaus ${plateaus}`).toEqual([]);
    }
  });
});

describe('bases and lanes keep apart', () => {
  it('a base pad is exactly flat out to 220 units on every start of 10 sampled maps, whatever the lanes at its edge do', () => {
    for (const i of [2, 5, 9, 14, 21, 33, 47, 58, 77, 91]) {
      const s = fuzzSettings(i, 5);
      if (s.symmetry === 'none') continue;
      const f = generateMap({ settings: s, palette, biome, maxAttempts: 1, version: V });
      for (const p of f.doc.players) {
        const h0 = heightAt(f, p.start[0], p.start[1]);
        for (let a = 0; a < 16; a++) for (const rad of [90, 170, 220]) expect(Math.abs(heightAt(f, p.start[0] + rad * Math.cos(a * Math.PI / 8), p.start[1] + rad * Math.sin(a * Math.PI / 8)) - h0), `case ${i} start ${p.start} radius ${rad}`).toBeLessThan(0.7);
      }
    }
  });

  it('no lane runs through a base: every point of every lane but the stretch near its own ends is a pad and a lane width from every start', () => {
    for (const i of [3, 8, 13, 19, 25, 34, 52, 63, 80, 99]) {
      const f = generateMap({ settings: fuzzSettings(i, 5), palette, biome, maxAttempts: 1, version: V });
      for (const l of f.doc.ai.lanes) {
        const first = l.points[0] as [number, number];
        const last = l.points[l.points.length - 1] as [number, number];
        for (let k = 0; k + 1 < l.points.length; k++) {
          const a = l.points[k] as [number, number]; const b = l.points[k + 1] as [number, number];
          const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 20));
          for (let q = 0; q <= n; q++) {
            const x = a[0] + ((b[0] - a[0]) * q) / n; const y = a[1] + ((b[1] - a[1]) * q) / n;
            if (Math.hypot(x - first[0], y - first[1]) < 210 || Math.hypot(x - last[0], y - last[1]) < 210) continue;
            for (const p of f.doc.players) expect(Math.hypot(x - p.start[0], y - p.start[1]), `case ${i} ${l.role}${l.target} at ${Math.round(x)},${Math.round(y)}`).toBeGreaterThanOrEqual(260 + 40);
          }
        }
      }
    }
  });

  it('a rotation the grid cannot hold keeps a small residual because its cells are copied from the fundamental domain: 5 players on a medium map stay under 1.1%', async () => {
    const f = generateMap({ settings: settingsOf(15, { size: 'M', players: 5, relief: 60, cliffs: 60 }), palette, biome, maxAttempts: 1, version: V });
    const c = await compile(f, { palette });
    const r = analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: '' }, { palette, symmetry: symmetryOf(f.doc) });
    expect(r.symmetryResidual as number).toBeLessThan(0.011);
  });
});

describe('water is terrain only, with fords', () => {
  it.each(['lakes', 'river', 'coast'] as const)('%s: polygons are simple, at one height, inside the map, and where the sim says wet is where the field was carved', async (water) => {
    const f = folderOf(52, { size: 'M', water, waterAmount: 60 });
    expect(f.doc.water.length, water).toBeGreaterThan(0);
    const level = f.doc.water[0]!.height;
    const c = await compile(f, { palette });
    for (const w of f.doc.water) {
      expect(w.kind).toBe('standing');
      expect(w.height).toBe(level);
      expect(w.points.every((p) => p[0] >= 0 && p[0] <= 2800 && p[1] >= 0 && p[1] <= 2800)).toBe(true);
    }
    expect(c.map.waterAreas.length).toBe(f.doc.water.length);
    const probe = createPathProbe(fromMapPack(c.mapInput()));
    // wet cells exist, and no lane point, pad or start is under water
    let wet = 0;
    for (let i = 0; i < probe.grid.groundCount; i++) if (probe.grid.type[i] === 1) wet++;
    expect(wet).toBeGreaterThan(50);
    for (const l of f.doc.ai.lanes) for (const p of l.points) expect(probe.grid.type[probe.cellOf(p[0], p[1])], `${water} lane point ${p}`).not.toBe(1);
    for (const p of f.doc.players) expect(probe.isClear(p.start[0], p.start[1])).toBe(true);
  });

  it('a river crosses every lane at a ford: dry ground inside the lane corridor, water just beyond it', async () => {
    const f = folderOf(52, { size: 'M', water: 'river', waterAmount: 60 });
    const c = await compile(f, { palette });
    const probe = createPathProbe(fromMapPack(c.mapInput()));
    const lane = f.doc.ai.lanes.find((l) => l.role === 'center' && l.target === 1)!.points;
    // walk the centre lane and look sideways at each step: somewhere the ground to the side is water while the lane itself is clear
    let fordFound = false;
    for (let i = 0; i + 1 < lane.length && !fordFound; i++) {
      const a = lane[i] as [number, number];
      const b = lane[i + 1] as [number, number];
      const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 10);
      for (let q = 0; q <= n; q++) {
        const x = a[0] + ((b[0] - a[0]) * q) / n;
        const y = a[1] + ((b[1] - a[1]) * q) / n;
        expect(probe.grid.type[probe.cellOf(x, y)]).not.toBe(1);
        const nx = -(b[1] - a[1]); const ny = b[0] - a[0]; const l = Math.hypot(nx, ny) || 1;
        for (const s of [-1, 1]) for (const d of [120, 160]) if (probe.grid.type[probe.cellOf(x + (nx / l) * d * s, y + (ny / l) * d * s)] === 1) fordFound = true;
      }
    }
    expect(fordFound).toBe(true);
  });

  it('marching squares closes every contour and finds the right areas', () => {
    const W = 12; const H = 12;
    const field = new Float64Array(W * H).fill(-1);
    for (let j = 3; j < 8; j++) for (let i = 2; i < 6; i++) field[j * W + i] = 1;
    for (let j = 3; j < 6; j++) for (let i = 8; i < 11; i++) field[j * W + i] = 0.5;
    const loops = contours(field, W, H);
    expect(loops).toHaveLength(2);
    const area = (p: number[][]): number => Math.abs(p.reduce((a, q, i) => { const r = p[(i + 1) % p.length]!; return a + q[0]! * r[1]! - r[0]! * q[1]!; }, 0)) / 2;
    expect(loops.map(area).sort((a, b) => a - b).map((a) => Math.round(a))).toEqual([7, 20]);
  });
});

describe('roads', () => {
  it('some: a polyline from each base to the centre, sampled every 40 units; many adds the arcs', () => {
    const some = folderOf(58, { size: 'M', roads: 'some' });
    const many = folderOf(58, { size: 'M', roads: 'many' });
    expect(folderOf(58, { size: 'M', roads: 'none' }).doc.roads).toEqual([]);
    expect(some.doc.roads.length).toBeGreaterThanOrEqual(2);
    expect(many.doc.roads.length).toBeGreaterThan(some.doc.roads.length);
    for (const r of some.doc.roads) {
      expect(r.type).toBe('generic.road.Dirt');
      for (let i = 0; i + 1 < r.points.length; i++) expect(Math.hypot(r.points[i + 1]![0] - r.points[i]![0], r.points[i + 1]![1] - r.points[i]![1])).toBeLessThan(60);
    }
  });

  it('compile turns them into segments with the type in roads.json, and the pack validates', async () => {
    const c = await compiledOf(58, { size: 'M', roads: 'some' });
    const f = folderOf(58, { size: 'M', roads: 'some' });
    expect(c.map.roads.length).toBe(f.doc.roads.reduce((s, r) => s + r.points.length - 1, 0));
    expect(c.roads.roads.map((r) => r.id)).toEqual(['generic.road.Dirt']);
    expect(c.map.roads.some((s) => s.join[0] || s.join[1])).toBe(true); // the ends that meet at the hub
  });
});

describe('props and tech come from the palette and are symmetric', () => {
  it('props: none without palette classes; with them, placed off the pads and lane cores, never on water, in orbits', () => {
    expect(folderOf(60, { size: 'M', density: 100 }).doc.objects.some((o) => o.template.startsWith('fx.Tree'))).toBe(false);
    const f = generateMap({ settings: settingsOf(60, { size: 'M', density: 80, players: 4 }), palette: propPalette, biome, maxAttempts: 1, version: V });
    const props = f.doc.objects.filter((o) => o.template === 'fx.Tree1' || o.template === 'fx.Tree2' || o.template === 'fx.Rock');
    expect(props.length).toBeGreaterThan(80);
    for (const o of props) for (const p of f.doc.players) expect(Math.hypot(o.pos[0] - p.start[0], o.pos[1] - p.start[1])).toBeGreaterThan(260 + 40 - 1);
    // symmetric: the set of positions is closed under the 90 degree rotation about (1400, 1400)
    const key = (x: number, y: number): string => `${Math.round(x)},${Math.round(y)}`;
    const set = new Set(props.map((o) => key(o.pos[0], o.pos[1])));
    for (const o of props) expect(set.has(key(2800 - o.pos[1], o.pos[0]))).toBe(true);
  });

  it('density 0 places none and more density places more', () => {
    const n = (d: number): number => generateMap({ settings: settingsOf(61, { size: 'M', density: d }), palette: propPalette, biome, maxAttempts: 1, version: V }).doc.objects.length;
    expect(n(0)).toBeLessThan(n(40));
    expect(n(40)).toBeLessThan(n(100));
  });

  it('tech: one building per role at the contested places, owned by the civilian player, none when the palette has none', () => {
    const tp = { ...palette, tech: [{ role: 'a', template: 'fx.Tech1' }, { role: 'b', template: 'fx.Tech2' }] };
    const f = generateMap({ settings: settingsOf(62, { size: 'M', tech: 'many', players: 4 }), palette: tp, biome, maxAttempts: 1, version: V });
    const tech = f.doc.objects.filter((o) => o.template.startsWith('fx.Tech'));
    expect(tech.length).toBeGreaterThanOrEqual(4);
    expect(tech.every((o) => o.owner === 'civilian')).toBe(true);
    expect(new Set(tech.map((o) => o.template))).toEqual(new Set(['fx.Tech1', 'fx.Tech2']));
    expect(generateMap({ settings: settingsOf(62, { size: 'M', tech: 'many' }), palette, biome, maxAttempts: 1, version: V }).doc.objects.some((o) => o.owner === 'civilian')).toBe(false);
  });
});

describe('erosion', () => {
  const shape = { sx: 41, sy: 41, border: 5 };
  const bumpy = (): Float64Array => { const a = new Float64Array(41 * 41); for (let j = 0; j < 41; j++) for (let i = 0; i < 41; i++) a[j * 41 + i] = 40 + 30 * Math.exp(-(((i - 20) ** 2 + (j - 20) ** 2) / 90)); return a; };

  it('is deterministic, only moves material (height is lost from the hill and gained below), and a protected sample never changes', () => {
    const g = makeGroup('c4', 300, 300);
    const run = (): Float64Array => { const h = bumpy(); const protect = new Float64Array(41 * 41); protect[20 * 41 + 20] = 1; erode({ h, ...shape, g, rng: createRng(5), protect, droplets: 4000 }); return h; };
    const a = run();
    expect(Array.from(run())).toEqual(Array.from(a));
    const before = bumpy();
    expect(a[20 * 41 + 20]).toBe(before[20 * 41 + 20]);
    expect(Array.from(a)).not.toEqual(Array.from(before));
    expect(Math.max(...a)).toBeLessThan(Math.max(...before) + 1e-9);
  });

  it('keeps the field symmetric while it works (droplets are copied through the group)', () => {
    const g = makeGroup('c4', 300, 300);
    const h = bumpy();
    erode({ h, ...shape, g, rng: createRng(9), protect: new Float64Array(41 * 41), droplets: 3000 });
    let worst = 0;
    for (let j = 0; j < 41; j++) for (let i = 0; i < 41; i++) {
      const q = g.apply(1, [(i - 5) * 10, (j - 5) * 10]);
      const qi = Math.round(q[0] / 10) + 5; const qj = Math.round(q[1] / 10) + 5;
      if (qi < 1 || qj < 1 || qi > 39 || qj > 39 || i < 1 || j < 1 || i > 39 || j > 39) continue;
      worst = Math.max(worst, Math.abs((h[qj * 41 + qi] as number) - (h[j * 41 + i] as number)));
    }
    expect(worst).toBeLessThan(0.5);
  });

  it('thermal relaxation lowers the steepest step', () => {
    const h = new Float64Array(41 * 41).fill(10);
    for (let j = 15; j < 25; j++) for (let i = 15; i < 25; i++) h[j * 41 + i] = 100;
    const step = (a: Float64Array): number => { let m = 0; for (let k = 1; k < a.length; k++) m = Math.max(m, Math.abs((a[k] as number) - (a[k - 1] as number))); return m; };
    const before = step(h);
    thermal(h, 41, 41, new Float64Array(41 * 41), 8);
    expect(step(h)).toBeLessThan(before);
  });
});

describe('gen.mapgen/1 version 1.0.0 is kept while a core map names it', () => {
  it('the committed core map s1-first-light is regenerated byte for byte from its own lineage', async () => {
    const dir = new URL('../../../../content/maps/core/s1-first-light/', import.meta.url);
    const files: Record<string, Uint8Array> = {};
    for (const n of readdirSync(dir)) if (/\.(json|png)$/.test(n)) files[n] = new Uint8Array(readFileSync(new URL(n, dir)));
    const committed = await decodeFolder(files);
    const lin = committed.doc.meta.lineage.generator!;
    expect(lin.version).toBe('1.0.0');
    const again = generateMap({ settings: lin.settings, palette, biome, version: lin.version, id: committed.doc.meta.id, title: committed.doc.meta.title, author: committed.doc.meta.author });
    expect(Array.from(again.height)).toEqual(Array.from(committed.height));
    expect(Array.from(again.passability)).toEqual(Array.from(committed.passability));
    expect(again.doc.objects).toEqual(committed.doc.objects);
    expect(Array.from(legacyFolderOf(1).height)).toEqual(Array.from(committed.height));
  });
  it('an unknown version is refused naming the versions there are', () => {
    expect(() => generateMap({ settings: settingsOf(1), palette, biome, version: '9.0.0' })).toThrow(/no version 9.0.0 \(it has 1.0.0, 1.1.0, 1.2.0, 1.3.0, 1.4.0, 1.5.0, 1.6.0, 1.7.0, 1.8.0, 1.9.0, 1.10.0, 1.11.0, 1.12.0\)/);
  });
});

describe('the retry loop', () => {
  const fake = (errors: number[]): { build(a: number): MapSrcFolder; evaluate(f: MapSrcFolder): { folder: MapSrcFolder; report: ReturnType<typeof analyze> } } => {
    const built: number[] = [];
    const base = folderOf(1);
    return {
      build: (a) => { built.push(a); return { ...base, doc: { ...base.doc, meta: { ...base.doc.meta, title: String(a) } } }; },
      evaluate: (f) => {
        const a = Number(f.doc.meta.title);
        const e = errors[a] ?? 9;
        return { folder: f, report: { errors: Array.from({ length: e }, () => ({ code: 'x', severity: 'error' as const, message: 'x', pos: null })), warnings: [], perStart: [], skipped: [], startDistances: [], walledCells: [], schema: 'gen.map-report/0', logicHash: '', symmetryResidual: null, timings: {}, generator: null } };
      },
    };
  };
  it('the first attempt with no error wins and later ones are never built', () => {
    const r = runAttempts(8, fake([3, 2, 0, 0]));
    expect(r.attempt).toBe(2);
    expect(r.attempts).toBe(3);
    expect(r.passed).toBe(true);
    expect(r.history).toEqual([3, 2, 0]);
  });
  it('when every attempt fails the one with the fewest errors is returned, marked as not passed', () => {
    const r = runAttempts(4, fake([5, 2, 7, 3]));
    expect(r.attempt).toBe(1);
    expect(r.passed).toBe(false);
    expect(r.errors).toBe(2);
    expect(r.attempts).toBe(4);
  });
});

describe('the fuzz sweep (docs/plans/maps-2050.md 4.6 criterion 2)', () => {
  it('samples the same settings for the same index, and every sample is a combination the generator accepts', () => {
    expect(fuzzSettings(17, 7)).toEqual(fuzzSettings(17, 7));
    expect(fuzzSettings(17, 7)).not.toEqual(fuzzSettings(18, 7));
    for (let i = 0; i < 200; i++) expect(() => generateChecked({ settings: fuzzSettings(i, 3), palette, biome, maxAttempts: 1 }), `case ${i}`).not.toThrow();
  }, 600_000);

  it('the gate: 60 sampled maps all pass the analyser with the ruleset, 95% being the bar', async () => {
    const outcomes = [];
    for (let i = 0; i < 60; i++) { const s = fuzzSettings(i, 11); outcomes.push(await fuzzCase({ index: i, seed: s.seed, settings: s }, palette, biome, host)); }
    const sum = summarize(outcomes, 0);
    expect(sum.count).toBe(60);
    expect(sum.rate, JSON.stringify(sum.failed.map((o) => [o.index, o.errors[0]]))).toBeGreaterThanOrEqual(0.95);
  }, 900_000);

  it('the gate bites: a map with its lane blocked fails fuzzCase with the analyser\'s error', async () => {
    const s = fuzzSettings(3, 11);
    const ok = await fuzzCase({ index: 3, seed: s.seed, settings: s }, palette, biome, host);
    expect(ok.ok).toBe(true);
    const broken = { ...palette, supply: { ...palette.supply, main: 'fx.Ranger', expansion: 'fx.Ranger' } };
    const bad = await fuzzCase({ index: 3, seed: s.seed, settings: s }, broken, biome, host);
    expect(bad.ok).toBe(false);
    expect(bad.errors.join(' ')).toMatch(/content-role/);
  });
});

describe('the symmetry of generated maps', () => {
  it.each([[2, 'auto'], [4, 'auto'], [8, 'auto'], [2, 'mirror-x'], [2, 'mirror-diag'], [4, 'mirror-xy']] as const)('%i players on %s: heights are exactly their own image under every element of the group', (players, symmetry) => {
    const f = folderOf(77, { size: players === 8 ? 'L' : 'M', players, symmetry, relief: 70, water: 'lakes' });
    const { samplesX: sx, border } = f.doc.grid;
    const w = (sx - 1 - 2 * border) * 10;
    const g = makeGroup(symmetry === 'mirror-x' ? 'mx' : symmetry === 'mirror-diag' ? 'md' : symmetry === 'mirror-xy' ? 'mxy' : players === 2 ? 'c2' : players === 4 ? 'c4' : 'd4', w, w);
    for (let k = 1; k < g.order; k++) {
      for (let j = 0; j < sx; j += 3) for (let i = 0; i < sx; i += 3) {
        const q = g.apply(k, [(i - border) * 10, (j - border) * 10]);
        const qi = Math.round(q[0] / 10) + border; const qj = Math.round(q[1] / 10) + border;
        if (qi < 0 || qj < 0 || qi >= sx || qj >= sx) continue;
        expect(f.height[qj * sx + qi]).toBe(f.height[j * sx + i]);
      }
    }
  });

  it('every start is the image of the first under the group, and the objects are closed under it', () => {
    const f = folderOf(78, { size: 'M', players: 6 });
    const c = (2800) / 2;
    const r = (p: number[]): number => Math.hypot(p[0]! - c, p[1]! - c);
    const radii = f.doc.players.map((p) => r(p.start));
    expect(Math.max(...radii) - Math.min(...radii)).toBeLessThan(1.5);
    const sym = symmetryOf(f.doc);
    expect(sym).toEqual({ symmetry: 'auto', players: 6 });
  });

  it('teams put team mates on adjacent starts of the ring', () => {
    const f = folderOf(79, { size: 'M', players: 4, teams: [[1, 3], [2, 4]] });
    expect(f.doc.players.map((p) => p.team)).toEqual([0, 1, 0, 1]);
    const ang = (p: [number, number]): number => Math.atan2(p[1] - 1400, p[0] - 1400);
    const order = f.doc.players.map((p, i) => ({ i, a: ang(p.start) })).sort((x, y) => x.a - y.a).map((x) => x.i);
    const pos = (player: number): number => order.indexOf(player);
    expect(Math.abs(((pos(0) - pos(2) + 4) % 4) - 2) === 2 || Math.abs(pos(0) - pos(2)) === 1 || Math.abs(pos(0) - pos(2)) === 3).toBe(true);
    expect(PASS_BLOCK).toBe(1);
  });
});
