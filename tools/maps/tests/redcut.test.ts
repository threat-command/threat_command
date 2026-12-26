// Redcut Quarry, the sixth hero map (map 06, the fourth with four players): the build script's output compiles and passes the analyser on the 2050 ruleset, is symmetric under quarter turns and
// deterministic, each base sits on the floor of a terraced pit with three haul-ramp mouths that seals when they are shut, the pit walls stay walls (no start walks onto a rim except by a ramp),
// and all four bases, the shared docks and the works yard can reach each other on the ground.
import { describe, expect, it } from 'vitest';
import { MAP_DECAL_KIND_IDS, MAX_MAP_DECALS, MAX_MAP_DECOR } from '../../../packages/packs/src';
import { analyze, compile, pocketBarFailures, sourceHashOf } from '../../../packages/mapkit/src';
import { createPathProbe, fromMapPack } from '../../../packages/sim/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { u2050Host } from '../../../packages/mapkit/cli/u2050Host';
import { readCoreIndex } from '../../../packages/mapkit/cli/coreMaps';
import { roadViolations } from '../hero/kit';
import { BASE_H, CONVEYOR_LEN, LANDMARKS, MOUTHS_PER_BASE, PLACEHOLDERS, SHARED_DOCK, SIZE, SPOTS, START_POSITIONS, WORKS_YARD, buildRedcut, mouthGates, rotK } from '../hero/redcut';

const m = buildRedcut();
const folder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
const SX = m.sx;
const CX = SX - 1;
const BORDER = 30;
const key = (t: string, p: readonly number[]): string => `${t}@${(Math.round(p[0] as number * 10) / 10).toFixed(1)},${(Math.round(p[1] as number * 10) / 10).toFixed(1)}`;

describe('Redcut source', () => {
  it('is four starts, one per corner, on a 4800 square with three mouths per base', () => {
    expect(folder.doc.players.length).toBe(4);
    expect(folder.doc.players.map((p) => p.start)).toEqual(START_POSITIONS.map((p) => [Math.round(p[0]), Math.round(p[1])]));
    expect(START_POSITIONS.map((p) => p.map(Math.round).join(',')).sort()).toEqual(['4000,4000', '4000,800', '800,4000', '800,800']);
    expect(SX).toBe(SIZE / 10 + 1 + 2 * BORDER);
    expect(MOUTHS_PER_BASE).toBe(3);
    expect(mouthGates().length).toBe(3);
  });

  it('is dressed within the budgets: 400 to 2000 objects, decals in the catalogue and under the caps, every one inside the map', () => {
    const decals = folder.doc.decals ?? [];
    expect(folder.doc.objects.length).toBeGreaterThan(400);
    expect(folder.doc.objects.length).toBeLessThanOrEqual(2000);
    expect(decals.length).toBeLessThanOrEqual(MAX_MAP_DECALS);
    for (const d of decals) {
      expect(MAP_DECAL_KIND_IDS.has(d.kind)).toBe(true);
      for (const [x, y] of 'points' in d ? d.points : [d.pos]) { expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(SIZE); expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(SIZE); }
    }
    expect((folder.doc.decor ?? []).length).toBeGreaterThan(3000);
    expect((folder.doc.decor ?? []).length).toBeLessThanOrEqual(MAX_MAP_DECOR);
  });

  it('builds the same bytes twice', async () => {
    const again = buildRedcut().toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
    expect(await sourceHashOf(again)).toBe(await sourceHashOf(folder));
  });

  it('is symmetric under quarter turns: every height sample, forced cell and painted sample has its image', () => {
    // a quarter turn about the centre sends sample (i, j) to (j, SX - 1 - i)
    let badHeight = 0; let badCell = 0; let badPaint = 0;
    for (let j = 0; j < SX; j++) for (let i = 0; i < SX; i++) {
      const a = j * SX + i; const b = (SX - 1 - i) * SX + j;
      if (folder.height[a] !== folder.height[b]) badHeight++;
      if (folder.paint[a] !== folder.paint[b]) badPaint++;
    }
    for (let j = 0; j < CX; j++) for (let i = 0; i < CX; i++) if (folder.passability[j * CX + i] !== folder.passability[(CX - 1 - i) * CX + j]) badCell++;
    expect([badHeight, badCell, badPaint]).toEqual([0, 0, 0]);
  });

  it('is symmetric in its objects and decor: every one has the same template at each of its quarter-turn images', () => {
    const objs = new Set(folder.doc.objects.map((o) => key(o.template, o.pos)));
    expect(objs.size).toBe(folder.doc.objects.length);
    let missing = 0;
    // the capturable structures are the documented exception: two of each type is a half-turn pair on the bisectors (not four-fold), so only the half-turn image is required of them
    for (const o of folder.doc.objects) for (const k of o.template.startsWith('u2050.obj.') ? [2] : [1, 2, 3]) if (!objs.has(key(o.template, rotK(o.pos as [number, number], k)))) missing++;
    expect(missing).toBe(0);
    const decor = new Map((folder.doc.decor ?? []).map((d) => [key(d.template, d.pos), d.scale]));
    let dm = 0;
    for (const d of folder.doc.decor ?? []) for (const k of [1, 2, 3]) if (decor.get(key(d.template, rotK(d.pos as [number, number], k))) !== d.scale) dm++;
    expect(dm).toBe(0);
  });

  it('has four home supply-dock pairs, a shared dock between each pair of neighbouring pits, and no building or fence footprint on a road', () => {
    const docks = folder.doc.objects.filter((o) => o.template === 'u2050.SupplyDock');
    expect(docks.length).toBe(12);
    expect(docks.filter((d) => Math.hypot(d.pos[0] - SHARED_DOCK[0], d.pos[1] - SHARED_DOCK[1]) < 1).length).toBe(1);
    for (const s of START_POSITIONS) expect(docks.filter((d) => Math.hypot(d.pos[0] - s[0], d.pos[1] - s[1]) < 560).length).toBe(2);
    expect(roadViolations(folder.doc)).toEqual([]);
  });

  it('keeps the fixed camera spots on the map and names every landmark placeholder it stands in', () => {
    expect(SPOTS.length).toBeGreaterThanOrEqual(7);
    for (const s of SPOTS) { expect(s.at[0]).toBeGreaterThan(0); expect(s.at[0]).toBeLessThan(SIZE); expect(s.at[1]).toBeGreaterThan(0); expect(s.at[1]).toBeLessThan(SIZE); }
    const names = new Set(folder.doc.objects.map((o) => (o.name ?? '').replace(/\.\d+$/, '')));
    expect(PLACEHOLDERS).toEqual([]); // the conveyor and the site office are built (map-props-art.md 4.7)
    expect([...names].filter((n) => n.startsWith('placeholder.'))).toEqual([]);
  });

  it('runs a conveyor of three sections out from the works yard and stands the site offices, as quarter-turn images (map-props-art.md 4.7)', () => {
    for (const l of LANDMARKS) {
      const at = folder.doc.objects.filter((o) => o.template === l.template);
      expect(at.length, l.name).toBe(l.count);
      for (const o of at) expect((o.name ?? '').replace(/\.\d+$/, ''), l.name).toBe(l.name);
      for (const o of at) for (let k = 1; k < 4; k++) { const q = rotK(o.pos as Pt, k); expect(at.some((x) => Math.hypot(x.pos[0] - q[0], x.pos[1] - q[1]) < 0.2), `${l.name} turn ${k}`).toBe(true); }
    }
    // the three sections of P1's conveyor stand end to end along one line, a section length apart
    const c1 = folder.doc.objects.find((x) => x.name === 'conveyor.1')!;
    const sections = folder.doc.objects.filter((o) => o.template === 'u2050.prop.Conveyor' && Math.abs(o.pos[0] - c1.pos[0]) < 0.5 && Math.sign(o.pos[1] - SIZE / 2) === Math.sign(c1.pos[1] - SIZE / 2));
    const ys = sections.map((o) => o.pos[1]).sort((a, b) => a - b);
    expect(ys.length).toBe(3);
    for (let i = 0; i + 1 < ys.length; i++) expect(ys[i + 1]! - ys[i]!).toBeCloseTo(CONVEYOR_LEN, 1);
  });

  it('stands a rock crusher on each axis of the works yard and a haul truck in every bay beside a ramp foot and either side of every shared dock', () => {
    const at = (name: string): number[][] => folder.doc.objects.filter((o) => o.template === `u2050.prop.${name}`).map((o) => o.pos as number[]);
    const crushers = at('RockCrusher');
    expect(crushers.length).toBe(4);
    for (const c of crushers) expect(Math.round(Math.hypot((c[0] as number) - SIZE / 2, (c[1] as number) - SIZE / 2))).toBe(230);
    // neighbouring ramps share the bay between them, so a pit has one more bay than ramps, plus the two at its dock
    const trucks = at('HaulTruck');
    expect(trucks.length).toBe(4 * (MOUTHS_PER_BASE + 1 + 2));
    for (const [i, a] of trucks.entries()) for (const b of trucks.slice(i + 1)) expect(Math.hypot((a[0] as number) - (b[0] as number), (a[1] as number) - (b[1] as number))).toBeGreaterThan(40);
    expect(folder.doc.objects.filter((o) => o.template === 'u2050.prop.PowerPlant' || o.template === 'u2050.prop.CarTruck').length).toBe(0);
  });

  it('cuts each pit 30 units below the plateau in terraces: a flat floor, a flat rim, and stepped benches between', () => {
    const s = START_POSITIONS[0] as [number, number];
    expect(m.heightAt(s[0], s[1])).toBeGreaterThan(BASE_H - 3); expect(m.heightAt(s[0], s[1])).toBeLessThan(BASE_H + 3);
    expect(m.heightAt(s[0] + 900, s[1] - 300)).toBeGreaterThan(BASE_H + 25);
    // the wall away from a ramp climbs by steps: along the 165-degree bearing the height rises in at least four distinct benches
    const levels = new Set<number>();
    for (let r = 470; r <= 730; r += 5) levels.add(Math.round(m.heightAt(s[0] + r * Math.cos(2.88), s[1] + r * Math.sin(2.88)) / 3));
    expect(levels.size).toBeGreaterThanOrEqual(5);
  });
});

describe('Redcut on the 2050 ruleset', () => {
  it('compiles and the analyser reports no errors and only its recorded warnings; its recorded pocket bars hold', async () => {
    const palette = loadPalette('u2050');
    const c = await compile(folder, { palette });
    const row = readCoreIndex().maps['redcut'];
    expect(row?.pocket).toBeDefined();
    expect(row?.symmetry).toBe('c4');
    expect(row?.pocket?.bars.mouths).toEqual([3, 3]);
    const r = analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: c.look.textures.length, roads: c.roads }, { palette, symmetry: { symmetry: 'rotate', players: 4, group: 'c4' }, host: u2050Host(), pocket: { farRadius: row!.pocket!.farRadius } });
    expect(r.errors).toEqual([]);
    expect(r.warnings.map((w) => w.code).sort()).toEqual([...(row?.warnings ?? [])].sort());
    expect(r.perStart.length).toBe(4);
    expect(r.perStart.map((p) => p.baseArea).every((n) => n >= 10)).toBe(true);
    expect(r.symmetryResidual).toBeLessThan(0.001);
    expect(r.perStart.flatMap((p, i) => pocketBarFailures(p.pocket, row!.pocket!.bars, `start ${i + 1}`))).toEqual([]);
    const lanes = c.map.waypoints.map((w) => w.labels[0]);
    for (const label of ['Center1', 'Flank1', 'Backdoor1']) expect(lanes).toContain(label);
  }, 120_000);

  it('seals every pit when its three ramps are shut, keeps the rims out of reach, and joins all four bases, the shared docks and the works yard on the ground', async () => {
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
      for (let i = 0; i < n; i++) if (seen[i] === 1) { reached++; const p = centres[i]!; if (Math.hypot(p.x - start[0], p.y - start[1]) > 800) leaked++; }
    });
    expect(leaked).toBe(0);
    expect(reached).toBeGreaterThan(4 * 1200); // roomy: a real pit floor, not a sliver

    // with the ramps open, every start walks to every other start, to each shared dock and to the middle of the works yard
    START_POSITIONS.forEach((start, s) => {
      const seen = fill(start, []);
      for (const [t, other] of START_POSITIONS.entries()) expect(seen[idx(other[0], other[1])], `start ${s + 1} reaches start ${t + 1}`).toBe(1);
      for (let k = 0; k < 4; k++) { const f = rotK(SHARED_DOCK, k); expect(seen[idx(f[0], f[1])], `start ${s + 1} reaches shared dock ${k + 1}`).toBe(1); }
      expect(seen[idx(WORKS_YARD[0], WORKS_YARD[1])], `start ${s + 1} reaches the works yard`).toBe(1);
    });

    // the terraces stay walls: the only cells within 730 of a base that stand above the floor and are reachable lie on a ramp (within 100 of a ramp axis)
    const all = fill(START_POSITIONS[0] as number[], []);
    let offRamp = 0; let onRamp = 0;
    const base = START_POSITIONS[0] as [number, number];
    for (let i = 0; i < n; i++) if (all[i] === 1) {
      const p = centres[i]!; const r = Math.hypot(p.x - base[0], p.y - base[1]);
      if (r > 480 && r < 725) {
        const th = (Math.atan2(p.y - base[1], p.x - base[0]) * 180) / Math.PI;
        const lat = Math.min(...[5, 45, 85].map((d) => { const a = Math.abs((((th - d) % 360) + 540) % 360 - 180); return a < 90 ? r * Math.sin((a * Math.PI) / 180) : Infinity; }));
        if (lat <= 140) onRamp++; else offRamp++;
      }
    }
    expect(offRamp).toBe(0);
    expect(onRamp).toBeGreaterThan(200);
    // the route from one pit to its neighbour runs ramp to ramp along the haul road, 3,200 to 4,000 long, and to the opposite pit through the yard
    const route = (pts: readonly { x: number; y: number }[]): number => { let l = 0; for (let i = 10; i < pts.length + 9; i += 10) { const j = Math.min(i, pts.length - 1); const o = pts[j - (i < pts.length ? 10 : (pts.length - 1) % 10)] as { x: number; y: number }; l += Math.hypot((pts[j] as { x: number }).x - o.x, (pts[j] as { y: number }).y - o.y); } return l; };
    const nb = probe.search({ x: START_POSITIONS[0]![0], y: START_POSITIONS[0]![1] }, { x: START_POSITIONS[1]![0], y: START_POSITIONS[1]![1] });
    expect(nb.status).toBe('found');
    expect(route(nb.points)).toBeGreaterThanOrEqual(3200); expect(route(nb.points)).toBeLessThan(4000);
    const opp = probe.search({ x: START_POSITIONS[0]![0], y: START_POSITIONS[0]![1] }, { x: START_POSITIONS[2]![0], y: START_POSITIONS[2]![1] });
    expect(opp.status).toBe('found');
    expect(route(opp.points)).toBeGreaterThan(4300); expect(route(opp.points)).toBeLessThan(5200);
  }, 120_000);
});
