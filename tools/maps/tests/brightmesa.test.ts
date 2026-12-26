// Brightmesa, the seventh hero map (map 07, the first with six players): the build script's output compiles and passes the analyser on the 2050 ruleset, is six-fold symmetric (`c6`: exact in the
// fields, true to the nearest cell in the rasters, because a 60 degree turn does not land cells on cells) and deterministic, each base sits in a canyon head with three mouths that seals when they are
// shut, every start walks to every other start and to every supply dock, and opposite starts (the 1v1 pairs) are as far apart as each other.
import { describe, expect, it } from 'vitest';
import { MAP_DECAL_KIND_IDS, MAX_MAP_DECALS, MAX_MAP_DECOR } from '../../../packages/packs/src';
import { analyze, compile, pocketBarFailures, sourceHashOf } from '../../../packages/mapkit/src';
import { createPathProbe, fromMapPack } from '../../../packages/sim/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { u2050Host } from '../../../packages/mapkit/cli/u2050Host';
import { readCoreIndex } from '../../../packages/mapkit/cli/coreMaps';
import { footOf, roadViolations } from '../hero/kit';
import type { Pt } from '../hero/kit';
import { BAY_CENTRE, BAY_DOCK, HOME_DOCKS, LANDMARKS, MOUTHS_PER_BASE, MOUTH_CENTRES, PLACEHOLDERS, SIZE, SPOTS, START_POSITIONS, SUB_DOCK, buildBrightmesa, floorSD, mouthGates, rotK } from '../hero/brightmesa';

const m = buildBrightmesa();
const folder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
const SX = m.sx;
const CX = SX - 1;
const BORDER = 30;
const round1 = (v: number): number => Math.round(v * 10) / 10;

/** Samples (or cells) of the raster in the 3 by 3 around the one nearest to a world point, as indices. */
function nearestIdx(p: Pt, n: number, offset: number, reach = 1): number[] {
  const i0 = Math.round(p[0] / 10 + offset); const j0 = Math.round(p[1] / 10 + offset); const out: number[] = [];
  for (let dj = -reach; dj <= reach; dj++) for (let di = -reach; di <= reach; di++) { const i = i0 + di; const j = j0 + dj; if (i >= 0 && j >= 0 && i < n && j < n) out.push(j * n + i); }
  return out;
}

describe('Brightmesa source', () => {
  it('is six starts on a ring round the centre, P1 at the bottom and P2 to P6 clockwise, on a 6000 square with three mouths per base', () => {
    expect(folder.doc.players.length).toBe(6);
    expect(folder.doc.players.map((p) => p.start)).toEqual(START_POSITIONS.map((p) => [round1(p[0]), round1(p[1])]));
    expect(START_POSITIONS[0]).toEqual([3000, 800]);
    expect(START_POSITIONS.map((p) => Math.round(Math.hypot(p[0] - 3000, p[1] - 3000)))).toEqual([2200, 2200, 2200, 2200, 2200, 2200]);
    // P2 is clockwise of P1 (bottom left), P4 is straight above
    expect(START_POSITIONS[1]![0]).toBeLessThan(1200); expect(START_POSITIONS[1]![1]).toBeLessThan(2000);
    expect(START_POSITIONS[3]![0]).toBeCloseTo(3000, 0); expect(START_POSITIONS[3]![1]).toBeCloseTo(5200, 0);
    expect(SX).toBe(SIZE / 10 + 1 + 2 * BORDER);
    expect(MOUTHS_PER_BASE).toBe(3);
    expect(mouthGates().length).toBe(3);
  });

  it('is dressed within the budgets: at most 2000 objects, decals in the catalogue and under the caps, every one inside the map', () => {
    const decals = folder.doc.decals ?? [];
    expect(folder.doc.objects.length).toBeGreaterThan(450);
    expect(folder.doc.objects.length).toBeLessThanOrEqual(2000);
    expect(decals.length).toBeLessThanOrEqual(MAX_MAP_DECALS);
    for (const d of decals) {
      expect(MAP_DECAL_KIND_IDS.has(d.kind)).toBe(true);
      for (const [x, y] of 'points' in d ? d.points : [d.pos]) { expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(SIZE); expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(SIZE); }
    }
    expect((folder.doc.decor ?? []).length).toBeGreaterThan(3000);
    expect((folder.doc.decor ?? []).length).toBeLessThanOrEqual(MAX_MAP_DECOR);
  });

  it('dresses its scrub as desert: no green bush is placed as an object or decor, and the decor is the dry shrub', () => {
    const green = /BushLow|BushTall/;
    expect(folder.doc.objects.filter((o) => green.test(o.template)).length).toBe(0);
    const decor = folder.doc.decor ?? [];
    expect(decor.filter((d) => green.test(d.template)).length).toBe(0);
    expect(decor.filter((d) => d.template === 'BushDry').length).toBeGreaterThan(3000);
  });

  it('builds the same bytes twice', async () => {
    const again = buildBrightmesa().toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
    expect(await sourceHashOf(again)).toBe(await sourceHashOf(folder));
  });

  it('is six-fold symmetric to the nearest cell: every height sample, forced cell and painted sample matches some sample next to its image under each sixth turn', () => {
    const bad = { height: 0, cell: 0, paint: 0 }; let total = 0; let totalCells = 0;
    for (let j = 0; j < SX; j += 2) for (let i = 0; i < SX; i += 2) {
      const p: Pt = [(i - BORDER) * 10, (j - BORDER) * 10];
      const a = j * SX + i; if (Math.hypot(p[0] - 3000, p[1] - 3000) > 3200) continue; total++;
      for (const k of [1, 3, 5]) {
        const near = nearestIdx(rotK(p, k), SX, BORDER, 2);
        if (Math.abs(m.heightAt(...rotK(p, k)) - m.heightAt(p[0], p[1])) > 10) bad.height++;
        if (!near.some((n) => folder.paint[n] === folder.paint[a])) bad.paint++;
      }
    }
    for (let j = 0; j < CX; j += 2) for (let i = 0; i < CX; i += 2) {
      const p: Pt = [(i - BORDER) * 10 + 5, (j - BORDER) * 10 + 5]; totalCells++;
      for (const k of [1, 3, 5]) { const q = rotK(p, k); if (q[0] < 0 || q[1] < 0 || q[0] > SIZE || q[1] > SIZE) continue; if (!nearestIdx([q[0] - 5, q[1] - 5], CX, BORDER).some((n) => folder.passability[n] === folder.passability[j * CX + i])) bad.cell++; }
    }
    expect(total).toBeGreaterThan(60000); expect(totalCells).toBeGreaterThan(100000);
    expect([bad.height, bad.cell]).toEqual([0, 0]);
    expect(bad.paint, "painted samples with no matching sample beside their image (the worn verges and aprons are noise of the raw position)").toBeLessThan(total * 3 * 0.0005);
    // and the field itself is exact: the floor's signed distance at a point and at its images agree to rounding
    for (const p of [[3100, 1500], [2000, 1200], [3000, 2600], [1500, 3800]] as Pt[]) for (let k = 1; k < 6; k++) expect(Math.abs(floorSD(rotK(p, k)) - floorSD(p))).toBeLessThan(1e-6);
  });

  it('is symmetric in its objects and decor: every one has the same template at each of its sixth-turn images, to the 0.1 the sources round to', () => {
    const grid = new Map<string, number[]>();
    const add = (t: string, p: readonly number[], v: number): void => { const k = `${t}@${Math.round(p[0] as number)},${Math.round(p[1] as number)}`; (grid.get(k) ?? grid.set(k, []).get(k) as number[]).push(v); };
    const has = (t: string, p: readonly number[], v: number): boolean => { for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if ((grid.get(`${t}@${Math.round(p[0] as number) + dx},${Math.round(p[1] as number) + dy}`) ?? []).includes(v)) return true; return false; };
    for (const o of folder.doc.objects) add(o.template, o.pos, 0);
    let missing = 0;
    // the capturable structures stand at every other bisector (three-fold: tools/maps/tests/objectivesCore6.test.ts); everything else has all five images
    for (const o of folder.doc.objects.filter((x) => !x.template.startsWith("u2050.obj."))) for (let k = 1; k < 6; k++) if (!has(o.template, rotK(o.pos as Pt, k), 0)) missing++;
    expect(missing).toBe(0);
    grid.clear();
    for (const d of folder.doc.decor ?? []) add(d.template, d.pos, d.scale);
    let dm = 0;
    for (const d of folder.doc.decor ?? []) for (let k = 1; k < 6; k++) if (!has(d.template, rotK(d.pos as Pt, k), d.scale)) dm++;
    expect(dm).toBe(0);
  });

  it('has twelve home docks (two a pocket), a shared dock in every ring bay and one beside the substation on every line between two starts, and no building or fence footprint on a road', () => {
    const docks = folder.doc.objects.filter((o) => o.template === 'u2050.SupplyDock');
    expect(docks.length).toBe(24);
    expect(HOME_DOCKS.length).toBe(2);
    const near = (c: Pt, r: number): number => docks.filter((d) => Math.hypot(d.pos[0] - c[0], d.pos[1] - c[1]) < r).length;
    for (let k = 0; k < 6; k++) { expect(near(rotK(BAY_DOCK, k), 5)).toBe(1); expect(near(rotK(SUB_DOCK, k), 5)).toBe(1); }
    expect(roadViolations(folder.doc)).toEqual([]);
  });

  it('keeps the fixed camera spots on the map and names every landmark placeholder it stands in', () => {
    expect(SPOTS.length).toBeGreaterThanOrEqual(7);
    for (const s of SPOTS) { expect(s.at[0]).toBeGreaterThan(0); expect(s.at[0]).toBeLessThan(SIZE); expect(s.at[1]).toBeGreaterThan(0); expect(s.at[1]).toBeLessThan(SIZE); }
    const names = new Set(folder.doc.objects.map((o) => (o.name ?? '').replace(/\.\d+$/, '')));
    expect(PLACEHOLDERS).toEqual([]); // the substation and the tank farm are built (map-props-art.md 4.7)
    expect([...names].filter((n) => n.startsWith('placeholder.'))).toEqual([]);
  });

  it('stands the substation in the middle of the dry lake and a tank farm in each sixth where the solar farm meets the cliff (map-props-art.md 4.7)', () => {
    for (const l of LANDMARKS) {
      const at = folder.doc.objects.filter((o) => o.template === l.template);
      expect(at.length, l.name).toBe(l.count);
      for (const o of at) expect((o.name ?? '').replace(/\.\d+$/, ''), l.name).toBe(l.name);
    }
    const sub = folder.doc.objects.find((o) => o.name === 'substation.1')!;
    expect(Math.hypot(sub.pos[0] - SIZE / 2, sub.pos[1] - SIZE / 2)).toBeLessThan(0.5);
    const tanks = folder.doc.objects.filter((o) => o.template === 'u2050.prop.TankFarm');
    for (const o of tanks) for (let k = 1; k < 6; k++) { const q = rotK(o.pos as Pt, k); expect(tanks.some((x) => Math.hypot(x.pos[0] - q[0], x.pos[1] - q[1]) < 0.2), `tank farm turn ${k}`).toBe(true); }
    expect(folder.doc.objects.filter((o) => o.template === 'u2050.prop.PowerPlant' || o.template === 'u2050.prop.WaterTower')).toEqual([]); // the stand-ins are gone
  });

  it('lays the trailer park in every ring bay as two rows of three mobile homes, and the solar farm rows as solar array sections', () => {
    const count = (name: string): number => folder.doc.objects.filter((o) => o.template === `u2050.prop.${name}`).length;
    // 36 homes: every ring bay keeps its six; the war factory's 30 by 30 half-extent site clears their rows
    expect(count('MobileHome')).toBe(6 * 6);
    expect(count('SolarArray') % 6).toBe(0);
    expect(count('SuburbRanch') + count('FenceSegment')).toBeLessThan(200); // the stand-ins are gone: the fence left is the substation's
  });
});

describe('Brightmesa on the 2050 ruleset', () => {
  it('compiles and the analyser reports no errors and only its recorded warnings; its recorded pocket bars hold on all six starts', async () => {
    const palette = loadPalette('u2050');
    const c = await compile(folder, { palette });
    const row = readCoreIndex().maps['brightmesa'];
    expect(row?.pocket).toBeDefined();
    expect(row?.symmetry).toBe('c6');
    expect(row?.pocket?.bars.mouths).toEqual([3, 3]);
    const r = analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: c.look.textures.length, roads: c.roads }, { palette, symmetry: { symmetry: 'rotate', players: 6, group: 'c6' }, host: u2050Host(), pocket: { farRadius: row!.pocket!.farRadius } });
    expect(r.errors).toEqual([]);
    expect(r.warnings.map((w) => w.code).sort()).toEqual([...(row?.warnings ?? [])].sort());
    expect(r.perStart.length).toBe(6);
    expect(r.perStart.map((p) => p.baseArea).every((n) => n >= 10)).toBe(true);
    expect(r.symmetryResidual).toBeLessThan(0.01);
    expect(r.perStart.flatMap((p, i) => pocketBarFailures(p.pocket, row!.pocket!.bars, `start ${i + 1}`))).toEqual([]);
    const lanes = c.map.waypoints.map((w) => w.labels[0]);
    for (let t = 1; t <= 6; t++) for (const label of ['Center', 'Flank', 'Backdoor']) expect(lanes).toContain(`${label}${t}`);
  }, 120_000);

  it('seals every pocket when its three mouths are shut, and every start walks to every other start, every supply dock and the middle on the ground; the canyon mouths are about 150 wide', async () => {
    const c = await compile(folder, { palette: loadPalette('u2050') });
    const probe = createPathProbe(fromMapPack({ map: c.map, heights: c.heights, cliffs: c.cliffs, ...(c.roads === undefined ? {} : { roads: c.roads }) }));
    const g = probe.grid; const n = g.cols * g.rows;
    const centres = Array.from({ length: n }, (_, i) => probe.centerOf(i));
    const idx = (x: number, y: number): number => g.index(g.cellX(x), g.cellY(y));
    const gates = mouthGates();
    const mouthAt = (s: number): [number, number][] => gates.map((q) => rotK(q.centre, s) as [number, number]);
    const fill = (start: readonly number[], shutAt: [number, number][]): Uint8Array => {
      const seen = new Uint8Array(n); const q = [idx(start[0] as number, start[1] as number)]; seen[q[0]!] = 1;
      for (let h = 0; h < q.length; h++) {
        const cur = q[h]!; const x = cur % g.cols; const y = (cur - x) / g.cols;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = x + dx; const ny = y + dy; if (nx < 0 || ny < 0 || nx >= g.cols || ny >= g.rows) continue;
          const ni = ny * g.cols + nx; const p = centres[ni]!;
          if (seen[ni] === 1 || !probe.isClear(p.x, p.y) || shutAt.some((c2) => Math.hypot(p.x - c2[0], p.y - c2[1]) < 130)) continue;
          seen[ni] = 1; q.push(ni);
        }
      }
      return seen;
    };
    let leaked = 0; let reached = 0;
    START_POSITIONS.forEach((start, s) => {
      const seen = fill(start, mouthAt(s));
      for (let i = 0; i < n; i++) if (seen[i] === 1) { reached++; const p = centres[i]!; if (Math.hypot(p.x - start[0], p.y - start[1]) > 900) leaked++; }
    });
    expect(leaked).toBe(0);
    expect(reached).toBeGreaterThan(6 * 2500);

    const docks = folder.doc.objects.filter((o) => o.template === 'u2050.SupplyDock');
    START_POSITIONS.forEach((start, s) => {
      const seen = fill(start, []);
      for (const [t, other] of START_POSITIONS.entries()) expect(seen[idx(other[0], other[1])], `start ${s + 1} reaches start ${t + 1}`).toBe(1);
      for (const d of docks) expect(seen[idx(d.pos[0], d.pos[1])], `start ${s + 1} reaches dock ${d.uid}`).toBe(1);
      expect(seen[idx(SIZE / 2, SIZE / 2 + 400)], `start ${s + 1} reaches the substation yard's gate`).toBe(1);
    });

    // the mouths are canyon floor about 150 wide: measure across each one on the clear cells
    for (const q of gates) {
      let w = 0;
      for (const sgn of [-1, 1]) for (let d = 1; d < 140; d += 2) { const x = q.centre[0] + q.across[0] * d * sgn; const y = q.centre[1] + q.across[1] * d * sgn; if (!probe.isClear(x, y)) break; w += 2; }
      expect(w, `mouth at ${q.bearing.toFixed(0)} degrees`).toBeGreaterThanOrEqual(120); expect(w).toBeLessThan(175);
    }
    expect(MOUTH_CENTRES.length).toBe(3);
  }, 180_000);

  it('makes opposite starts equally far apart and neighbours equally far apart: the three 1v1 pairs are fair, and the way to a neighbour goes by the ring canyon through its bay', async () => {
    const c = await compile(folder, { palette: loadPalette('u2050') });
    const probe = createPathProbe(fromMapPack({ map: c.map, heights: c.heights, cliffs: c.cliffs, ...(c.roads === undefined ? {} : { roads: c.roads }) }));
    const len = (a: Pt, b: Pt): { l: number; pts: { x: number; y: number }[] } => {
      const r = probe.search({ x: a[0], y: a[1] }, { x: b[0], y: b[1] }); expect(r.status).toBe('found');
      let l = 0; const pts = r.points; for (let i = 10; i < pts.length + 9; i += 10) { const j = Math.min(i, pts.length - 1); const o = pts[Math.max(0, j - 10)]!; l += Math.hypot(pts[j]!.x - o.x, pts[j]!.y - o.y); }
      return { l, pts };
    };
    const opp = [0, 1, 2].map((i) => len(START_POSITIONS[i] as Pt, START_POSITIONS[i + 3] as Pt).l);
    for (const l of opp) { expect(l).toBeGreaterThan(4000); expect(l).toBeLessThan(5000); }
    expect((Math.max(...opp) - Math.min(...opp)) / Math.min(...opp)).toBeLessThan(0.03);
    const nb = [0, 1, 2, 3, 4, 5].map((i) => len(START_POSITIONS[i] as Pt, START_POSITIONS[(i + 1) % 6] as Pt));
    for (const r of nb) { expect(r.l).toBeGreaterThan(2200); expect(r.l).toBeLessThan(2900); }
    expect((Math.max(...nb.map((r) => r.l)) - Math.min(...nb.map((r) => r.l))) / Math.min(...nb.map((r) => r.l))).toBeLessThan(0.05);
    // P1 to P2 goes through the bay between them
    const bay = BAY_CENTRE;
    expect(Math.min(...nb[0]!.pts.map((p) => Math.hypot(p.x - bay[0], p.y - bay[1])))).toBeLessThan(400);
  }, 180_000);

  it('lets ground units drive the solar farm: down the spoke aisle to the middle and along the aisle between two wedges, with the panel rows shut', async () => {
    const c = await compile(folder, { palette: loadPalette('u2050') });
    const probe = createPathProbe(fromMapPack({ map: c.map, heights: c.heights, cliffs: c.cliffs, ...(c.roads === undefined ? {} : { roads: c.roads }) }));
    const aisle = { x: 3000, y: 3000 - 700 };
    expect(probe.isClear(aisle.x, aisle.y)).toBe(true);
    const r = probe.search({ x: START_POSITIONS[0]![0], y: START_POSITIONS[0]![1] }, { x: aisle.x, y: aisle.y });
    expect(r.status).toBe('found');
    // the rows are solar array sections, and no corner of one reaches into the spoke aisle below the middle
    const rows = folder.doc.objects.filter((o) => o.template === 'u2050.prop.SolarArray' && Math.hypot(o.pos[0] - 3000, o.pos[1] - 3000) > 540 && Math.hypot(o.pos[0] - 3000, o.pos[1] - 3000) < 870);
    expect(rows.length).toBe(96); // 108 before the cannon and the drone tower took the rows under their yards (12)
    const foot = footOf('u2050.prop.SolarArray') as readonly [number, number];
    const corners = rows.flatMap((o) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => {
      const ca = Math.cos(o.angle); const sa = Math.sin(o.angle);
      return [o.pos[0] + ca * foot[0] * a! - sa * foot[1] * b!, o.pos[1] + sa * foot[0] * a! + ca * foot[1] * b!] as const;
    }));
    const nearAisle = corners.filter((q) => q[1] < 3000 && Math.abs(q[0] - 3000) < 130);
    expect(nearAisle.length).toBeGreaterThan(0);
    expect(nearAisle.every((q) => Math.abs(q[0] - 3000) > 95)).toBe(true);
  }, 120_000);
});
