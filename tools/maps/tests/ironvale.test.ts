// Ironvale Yards, the eighth hero map (map 08, the second six-player one): the build script's output compiles and passes the analyser on the 2050 ruleset, is six-fold symmetric (`c6`: exact in the
// fields, true to the nearest cell in the rasters, because a 60 degree turn does not land cells on cells) and deterministic, each base sits in a walled yard with three mouths that seal when they are
// shut, the rails are shut ground except at the level crossings, every start walks to every other start, every supply dock and the roundhouse on the ground, and opposite starts (the 1v1 pairs) are as far apart as each other.
// O9c: the twelve capturable structures stand in the bay ends that face the level crossings, three of each type; every start walks the same distance to its nearest of each type (within 5%), a ground
// route between every pair of neighbouring starts stays outside every cannon's reach, and infantry can enter all six roundhouse barns.
import { describe, expect, it } from 'vitest';
import { MAP_DECAL_KIND_IDS, MAX_MAP_DECALS, MAX_MAP_DECOR } from '../../../packages/packs/src';
import { analyze, compile, pocketBarFailures, sourceHashOf } from '../../../packages/mapkit/src';
import { createPathProbe, footprintCells, fromMapPack, PATH_CELL_OBSTACLE, spawnMapObjects } from '../../../packages/sim/src';
import type { Geometry } from '../../../packages/sim/src';
import { distanceField, INF, markDecks, walkable } from '../../../packages/mapkit/src/analyze/fields';
import { footprintGap, objectiveInstances } from '../../../packages/mapkit/src/analyze/objectives';
import type { ObjectiveInstance } from '../../../packages/mapkit/src/analyze/objectives';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { readU2050Rules, u2050Content, u2050Host } from '../../../packages/mapkit/cli/u2050Host';
import { readCoreFolder, readCoreIndex } from '../../../packages/mapkit/cli/coreMaps';
import { roadViolations } from '../hero/kit';
import type { Pt } from '../hero/kit';
import { BAYS, BAY_DEPTH, baySite, CROSSINGS, CROSSINGS_OUT, HOME_DOCKS, LANDMARKS, MOUTHS_PER_BASE, MOUTH_CENTRES, PLACEHOLDERS, PLAZA_DOCK, TRAIN_LEN, ROUNDHOUSE_GATES, SIZE, SPOTS, START_POSITIONS, YARD_DOCK, buildIronvale, isShut, mouthGates, rotK, shutWorld } from '../hero/ironvale';

const m = buildIronvale();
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

/** The map's probe on the 2050 ruleset, with every capturable structure's footprint blocked (the map probe classifies terrain only). */
async function probeWithObjectives(): Promise<{ c: Awaited<ReturnType<typeof compile>>; probe: ReturnType<typeof createPathProbe>; palette: ReturnType<typeof loadPalette> }> {
  const palette = loadPalette('u2050');
  const c = await compile(folder, { palette });
  const source = fromMapPack({ map: c.map, heights: c.heights, cliffs: c.cliffs, ...(c.roads === undefined ? {} : { roads: c.roads }) } as never);
  const probe = createPathProbe(source);
  markDecks(probe, (source as { bridges?: never[] }).bridges ?? []);
  const content = u2050Content();
  for (const o of c.map.objects as { object: string; position: readonly number[]; angle: number }[]) {
    if (!o.object.startsWith('u2050.obj.')) continue;
    const geometry = content.template(o.object)?.geometry;
    if (geometry === undefined) continue;
    for (const cell of footprintCells(probe.grid, geometry, { x: o.position[0] as number, y: o.position[1] as number, z: 0 }, o.angle)) probe.grid.type[cell] = PATH_CELL_OBSTACLE;
  }
  return { c, probe, palette };
}

/** The walk from every start to its nearest structure of `role`, on the ground with the footprints blocked: the nearest walkable cell within a cell (10) of the structure's footprint, where a unit stands at it. */
function walkToRole(probe: ReturnType<typeof createPathProbe>, fields: readonly Float64Array[], structures: readonly ObjectiveInstance[], geometry: Geometry): number[] {
  const reach = Math.ceil((Math.max(geometry.majorRadius, geometry.minorRadius) + 12) / 10);
  return fields.map((field) => {
    let best = INF;
    for (const s of structures) {
      const angle = s.angle ?? 0;
      for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
        const cell = probe.cellOf((s.pos[0] as number) + dx * 10, (s.pos[1] as number) + dy * 10);
        if (!walkable(probe, cell)) continue;
        const p = probe.centerOf(cell);
        if (footprintGap(geometry, s.pos, angle, [p.x, p.y]) > 12) continue;
        best = Math.min(best, field[cell] as number);
      }
    }
    return best;
  });
}

describe('Ironvale source', () => {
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
    expect(CROSSINGS.length).toBe(6);
    expect(CROSSINGS_OUT.length).toBe(6);
    expect(ROUNDHOUSE_GATES.length).toBe(6);
  });

  it('is dressed within the budgets: at most 2000 objects, decals in the catalogue and under the caps, decor under its cap, every one inside the map', () => {
    const decals = folder.doc.decals ?? [];
    expect(folder.doc.objects.length).toBeGreaterThan(300);
    expect(folder.doc.objects.length).toBeLessThanOrEqual(2000);
    expect(decals.length).toBeLessThanOrEqual(MAX_MAP_DECALS);
    for (const d of decals) {
      expect(MAP_DECAL_KIND_IDS.has(d.kind)).toBe(true);
      for (const [x, y] of 'points' in d ? d.points : [d.pos]) { expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(SIZE); expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(SIZE); }
    }
    expect((folder.doc.decor ?? []).length).toBeGreaterThan(2000);
    expect((folder.doc.decor ?? []).length).toBeLessThanOrEqual(MAX_MAP_DECOR);
  });

  it('builds the same bytes twice and reproduces the committed source', async () => {
    const again = buildIronvale().toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
    const hash = await sourceHashOf(folder);
    expect(await sourceHashOf(again)).toBe(hash);
    expect(await sourceHashOf(await readCoreFolder('ironvale'))).toBe(hash);
  });

  it('is six-fold symmetric to the nearest cell: every height sample, forced cell and painted sample matches some sample next to its image under each sixth turn', () => {
    const bad = { height: 0, cell: 0, paint: 0 }; let total = 0; let totalCells = 0;
    for (let j = 0; j < SX; j += 2) for (let i = 0; i < SX; i += 2) {
      const p: Pt = [(i - BORDER) * 10, (j - BORDER) * 10];
      const a = j * SX + i; if (Math.hypot(p[0] - 3000, p[1] - 3000) > 3200) continue; total++;
      for (const k of [1, 3, 5]) {
        const near = nearestIdx(rotK(p, k), SX, BORDER, 2);
        // the rails and walls are steps of 22 and 12 (not slopes): a sample's image may fall a cell off the step, so a height matches when some sample beside it is within 10
        if (!near.some((n) => Math.abs((m.height[n] as number) - (m.height[a] as number)) <= 10)) bad.height++;
        if (!near.some((n) => folder.paint[n] === folder.paint[a])) bad.paint++;
      }
    }
    for (let j = 0; j < CX; j += 2) for (let i = 0; i < CX; i += 2) {
      const p: Pt = [(i - BORDER) * 10 + 5, (j - BORDER) * 10 + 5]; totalCells++;
      for (const k of [1, 3, 5]) { const q = rotK(p, k); if (q[0] < 0 || q[1] < 0 || q[0] > SIZE || q[1] > SIZE) continue; if (!nearestIdx([q[0] - 5, q[1] - 5], CX, BORDER).some((n) => folder.passability[n] === folder.passability[j * CX + i])) bad.cell++; }
    }
    expect(total).toBeGreaterThan(60000); expect(totalCells).toBeGreaterThan(100000);
    expect([bad.height, bad.cell]).toEqual([0, 0]);
    expect(bad.paint, 'painted samples with no matching sample beside their image (the verges and yards are noise of the raw position)').toBeLessThan(total * 3 * 0.0005);
    // and the field itself is exact: the shut field at a point and at its images agree to rounding
    for (const p of [[3100, 1500], [2000, 1200], [3000, 2600], [1500, 3800], [2100, 1400]] as Pt[]) for (let k = 1; k < 6; k++) expect(Math.abs(shutWorld(rotK(p, k)).sd - shutWorld(p).sd)).toBeLessThan(1e-6);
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
    for (const d of folder.doc.decor ?? []) add(d.template, d.pos, d.scale ?? 1);
    let dm = 0;
    for (const d of folder.doc.decor ?? []) for (let k = 1; k < 6; k++) if (!has(d.template, rotK(d.pos as Pt, k), d.scale ?? 1)) dm++;
    expect(dm).toBe(0);
  });

  it('has twelve home docks (two a yard), a shared dock between every pair of neighbours and one on the plaza, and no building or fence footprint on a road', () => {
    const docks = folder.doc.objects.filter((o) => o.template === 'u2050.SupplyDock');
    expect(docks.length).toBe(24);
    expect(HOME_DOCKS.length).toBe(2);
    const near = (c: Pt, r: number): number => docks.filter((d) => Math.hypot(d.pos[0] - c[0], d.pos[1] - c[1]) < r).length;
    for (let k = 0; k < 6; k++) { expect(near(rotK(YARD_DOCK, k), 5)).toBe(1); expect(near(rotK(PLAZA_DOCK, k), 5)).toBe(1); }
    expect(roadViolations(folder.doc)).toEqual([]);
  });

  it('keeps the fixed camera spots on the map and names every landmark placeholder it stands in', () => {
    expect(SPOTS.length).toBeGreaterThanOrEqual(7);
    for (const s of SPOTS) { expect(s.at[0]).toBeGreaterThan(0); expect(s.at[0]).toBeLessThan(SIZE); expect(s.at[1]).toBeGreaterThan(0); expect(s.at[1]).toBeLessThan(SIZE); }
    const names = new Set(folder.doc.objects.map((o) => (o.name ?? '').replace(/\.\d+$/, '')));
    expect(PLACEHOLDERS).toEqual([]); // every landmark model is built (map-props-art.md 4.6 and 4.7)
    expect([...names].filter((n) => n.startsWith('placeholder.'))).toEqual([]);
  });

  it('stands a train on each rail and a factory hall and a smokestack in each yard, as sixth-turn images, in place of the stand-ins (map-08 step 4)', () => {
    for (const l of LANDMARKS) {
      const at = folder.doc.objects.filter((o) => o.template === l.template);
      expect(at.length, l.name).toBe(l.count);
      for (const o of at) expect((o.name ?? '').replace(/\.\d+$/, ''), l.name).toBe(l.name);
      for (const o of at) for (let k = 1; k < 6; k++) { const q = rotK(o.pos as Pt, k); expect(at.some((x) => Math.hypot(x.pos[0] - q[0], x.pos[1] - q[1]) < 0.2), `${l.name} turn ${k}`).toBe(true); }
    }
    // each train runs along its rail's track bed (on the shut bank), the locomotive farthest from the roundhouse with its cab (+Z) leading out, the cars end to end without touching
    const along = (p: readonly number[]): number => Math.hypot(p[0]! - SIZE / 2, p[1]! - SIZE / 2);
    const loco = folder.doc.objects.find((o) => o.name === 'locomotive.1')!;
    const wagons = folder.doc.objects.filter((o) => o.name === 'freight-wagon.1').sort((a, b) => along(a.pos) - along(b.pos)); // `.1`: the first rail's sixth
    expect(wagons.length).toBe(3);
    for (const o of [...wagons, loco]) expect(isShut(o.pos as Pt), o.name ?? '').toBe(true);
    const out = Math.atan2(loco.pos[1] - SIZE / 2, loco.pos[0] - SIZE / 2);
    expect(Math.abs(Math.atan2(Math.sin(loco.angle - out), Math.cos(loco.angle - out)))).toBeLessThan(0.01);
    const lens = [TRAIN_LEN.wagon, TRAIN_LEN.wagon, TRAIN_LEN.wagon, TRAIN_LEN.locomotive];
    const cars = [...wagons, loco].map((o) => along(o.pos));
    for (let i = 0; i + 1 < cars.length; i++) expect(cars[i + 1]! - cars[i]! - (lens[i]! + lens[i + 1]!) / 2).toBeCloseTo(TRAIN_LEN.gap, 0);
    // no stand-in lorry is left on the rails
    expect(folder.doc.objects.filter((o) => o.template === 'u2050.prop.CarTruck' && shutWorld(o.pos as Pt).kind !== 0)).toEqual([]);
  });

  it('stands the twelve capturable structures in the bay ends that face the level crossings, three of each type, and keeps the rails shut except at the crossings (O9c)', () => {
    // a sketch point on rail 0 (bearing 120) `at` along it and `ls` across it, as a world point, and its image on rail k
    const onRail = (at: number, ls: number, k: number): Pt => rotK([3000 + at * Math.cos((120 * Math.PI) / 180) - ls * Math.sin((120 * Math.PI) / 180), 6000 - (3000 + at * Math.sin((120 * Math.PI) / 180) + ls * Math.cos((120 * Math.PI) / 180))], k);
    const roles = { cannon: 'u2050.obj.MisfireCannon', droneTower: 'u2050.obj.DroneTower', factory: 'u2050.obj.WarFactory', solar: 'u2050.obj.SolarTower' } as const;
    type Role = keyof typeof roles;
    const objs = folder.doc.objects.filter((o) => (Object.values(roles) as string[]).includes(o.template));
    expect(objs.length).toBe(12);
    const counts = { cannon: 0, droneTower: 0, factory: 0, solar: 0 };
    for (const o of objs) { const role = (Object.keys(roles) as Role[]).find((r) => roles[r] === o.template)!; counts[role]++; }
    expect(counts).toEqual({ cannon: 3, droneTower: 3, factory: 3, solar: 3 });
    // A and B on every rail: even rails carry the cannon in A and the solar in B, odd rails the drone tower in A and the factory in B
    expect(BAYS.map(({ rw, rd, bw, bd }) => [2 * rw, rd, 2 * bw, bd])).toEqual([[136, 102, 180, 124], [136, 102, 180, 124]]);
    for (let k = 0; k < 6; k++) {
      const want: Record<'A' | 'B', Role> = k % 2 === 0 ? { A: 'cannon', B: 'solar' } : { A: 'droneTower', B: 'factory' };
      for (const bay of BAYS) {
        const role = want[bay.name];
        const pos = baySite(k, bay, BAY_DEPTH[role]);
        expect(objs.some((o) => o.template === roles[role] && Math.hypot(o.pos[0] - pos[0], o.pos[1] - pos[1]) < 2), `${role} on rail ${k} bay ${bay.name}`).toBe(true);
        expect(isShut(pos), `rail ${k} bay ${bay.name}: the recess is open at the structure`).toBe(false);
        expect(isShut(baySite(k, bay, bay.bd + 6)), `rail ${k} bay ${bay.name}: the bastion stands behind it`).toBe(true);
      }
    }
    // the crossing gaps are open for their whole 150, on every rail, and the bay throats open onto them
    for (let k = 0; k < 6; k++) {
      for (const [cross, dir] of [[CROSSINGS[k]!, 1], [CROSSINGS_OUT[k]!, -1]] as const) {
        expect(isShut(cross)).toBe(false);
        expect(isShut(onRail((Math.hypot(cross[0] - 3000, cross[1] - 3000)) + dir * 60, 0, k)), `rail ${k}: the crossing is open`).toBe(false);
      }
      // beyond the crossing and its bay throat the bank is shut (the rails are shut except at the crossings)
      expect(isShut(onRail(800, 0, k))).toBe(true);
      expect(isShut(onRail(1180, 0, k))).toBe(true);
      expect(isShut(onRail(2820, 0, k))).toBe(true);
    }
    // no old pad is left empty: the old bays' centres are on shut bank now
    for (let k = 0; k < 6; k++) for (const at of [800, 1180, 2820]) expect(isShut(onRail(at, 0, k)), `rail ${k} at ${at}`).toBe(true);
    // the track bed stops at the back of each bay and at the crossings: no road point lies inside a bay recess or a crossing gap
    for (const r of folder.doc.roads ?? []) for (const p of r.points as Pt[]) {
      for (const cross of [...CROSSINGS, ...CROSSINGS_OUT]) expect(Math.hypot(p[0] - cross[0], p[1] - cross[1]), `road point ${p[0]}, ${p[1]}`).toBeGreaterThanOrEqual(74);
    }
  });
});

describe('Ironvale on the 2050 ruleset', () => {
  it('compiles and the analyser reports no errors and only its recorded warnings; its recorded pocket bars hold on all six starts', async () => {
    const palette = loadPalette('u2050');
    const c = await compile(folder, { palette });
    const row = readCoreIndex().maps['ironvale'];
    expect(row?.pocket).toBeDefined();
    expect(row?.symmetry).toBe('c6');
    expect(row?.pocket?.bars.mouths).toEqual([3, 3]);
    const r = analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: c.look.textures.length, roads: c.roads, waterLocked: c.waterLocked }, { palette, symmetry: { symmetry: 'rotate', players: 6, group: 'c6' }, host: u2050Host(), pocket: { farRadius: row!.pocket!.farRadius } });
    expect(r.errors).toEqual([]);
    expect(r.warnings.map((w) => w.code).sort()).toEqual([...(row?.warnings ?? [])].sort());
    expect(r.perStart.length).toBe(6);
    expect(r.perStart.map((p) => p.baseArea).every((n) => n >= 10)).toBe(true);
    expect(r.symmetryResidual).toBeLessThan(0.01);
    expect(r.perStart.flatMap((p, i) => pocketBarFailures(p.pocket, row!.pocket!.bars, `start ${i + 1}`))).toEqual([]);
    const lanes = c.map.waypoints.map((w) => w.labels[0]);
    for (let t = 1; t <= 6; t++) for (const label of ['Center', 'Flank', 'Backdoor']) expect(lanes).toContain(`${label}${t}`);
  }, 120_000);

  it('gives every start the same walk to its nearest of each structure, within 5%, on the ground with the footprints blocked (O9c)', async () => {
    const { c, probe, palette } = await probeWithObjectives();
    const starts = c.map.startPositions.map((s) => [s[0], s[1]] as [number, number]);
    const fields = starts.map((s) => distanceField(probe, probe.cellOf(s[0], s[1])));
    const inst = objectiveInstances(c.map.objects as never, palette);
    const content = u2050Content();
    for (const role of ['cannon', 'droneTower', 'factory', 'solar'] as const) {
      const geometry = content.template(palette.objectives![role])?.geometry;
      expect(geometry, role).toBeDefined();
      const walks = walkToRole(probe, fields, inst.filter((i) => i.role === role), geometry!);
      expect(walks.every((w) => w < INF), role).toBe(true);
      const spread = (Math.max(...walks) - Math.min(...walks)) / Math.min(...walks);
      expect(spread, `${role}: ${walks.map((w) => Math.round(w)).join(', ')}`).toBeLessThanOrEqual(0.05);
    }
  }, 180_000);

  it('leaves a ground route between every pair of neighbouring starts outside every cannon\'s reach (O9c)', async () => {
    const { c, probe, palette } = await probeWithObjectives();
    const rules = readU2050Rules() as { objects: { entries: { id: string; weaponSets: { weapons: { ref: string }[] }[] }[] }; weapons: { entries: { id: string; range: number }[] } };
    const cannon = rules.objects.entries.find((e) => e.id === 'u2050.obj.MisfireCannon')!;
    const range = Math.max(...cannon.weaponSets.flatMap((s) => s.weapons.map((w) => rules.weapons.entries.find((x) => x.id === w.ref)!.range)));
    const cannons = objectiveInstances(c.map.objects as never, palette).filter((i) => i.role === 'cannon');
    // a cell within the cannon's reach (plus a cell of margin) is no ground for the route
    const block = new Uint8Array(probe.grid.groundCount);
    for (let cell = 0; cell < block.length; cell++) {
      const p = probe.centerOf(cell);
      if (cannons.some((x) => Math.hypot(p.x - x.pos[0], p.y - x.pos[1]) <= range + 10)) block[cell] = 1;
    }
    const starts = c.map.startPositions.map((s) => [s[0], s[1]] as [number, number]);
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      const field = distanceField(probe, probe.cellOf(starts[i]![0], starts[i]![1]), block);
      expect(field[probe.cellOf(starts[j]![0], starts[j]![1])], `${i + 1}-${j + 1}`).toBeLessThan(INF);
    }
  }, 180_000);

  it('lets the largest ground vehicle drive through every crossing with its structure in the bay (O9c)', async () => {
    const { probe } = await probeWithObjectives();
    // the Pyre is the largest 2050 ground vehicle: a 64 x 20 box, a bounding circle of 67 (a 7-cell path footprint)
    const pyre = u2050Content().template('u2050.Pyre')!;
    const diameter = Math.ceil((2 * Math.sqrt(pyre.geometry.majorRadius ** 2 + pyre.geometry.minorRadius ** 2)) / 10);
    expect(diameter).toBe(7);
    for (const [kind, list] of [['inner', CROSSINGS], ['outer', CROSSINGS_OUT]] as const) {
      for (let k = 0; k < 6; k++) {
        const c = list[k]!;
        const ang = Math.atan2(c[1] - SIZE / 2, c[0] - SIZE / 2);
        const across = { x: -Math.sin(ang), y: Math.cos(ang) };
        const r = probe.search({ x: c[0] + across.x * 220, y: c[1] + across.y * 220 }, { x: c[0] - across.x * 220, y: c[1] - across.y * 220 }, diameter);
        expect(r.status, `${kind} crossing ${k + 1}`).toBe('found');
      }
    }
  }, 180_000);

  it('lets infantry enter all six roundhouse barns from the plaza (O9c: their centres stand on the roundhouse band)', async () => {
    const c = await compile(folder, { palette: loadPalette('u2050') });
    const source = fromMapPack({ map: c.map, heights: c.heights, cliffs: c.cliffs, ...(c.roads === undefined ? {} : { roads: c.roads }) } as never);
    const world = u2050Host().world(source)!;
    spawnMapObjects(world, source);
    const barns = world.objectsOfTemplate('u2050.garrison.Barn');
    expect(barns.length).toBe(6);
    const z = world.services.terrain.heightAt(SIZE / 2, SIZE / 2);
    const levies = barns.map((b, i) => {
      const a = (i * Math.PI) / 3;
      const unit = world.create('u2050.Levy', 1, { x: SIZE / 2 + Math.cos(a) * 150, y: SIZE / 2 + Math.sin(a) * 150, z }, 0);
      world.buildComplete(unit);
      return unit;
    });
    levies.forEach((unit, i) => world.enqueue({ type: 'enter', player: 1, objects: [unit.id], target: barns[i]!.id } as never));
    let entered = 0;
    for (let t = 0; t < 1200 && entered < 6; t++) { world.step(); entered = barns.filter((b) => b.owner === 1).length; }
    expect(entered).toBe(6);
  }, 180_000);

  it('seals every yard when its three mouths are shut, and every start walks to every other start, every supply dock and the roundhouse on the ground', async () => {
    const c = await compile(folder, { palette: loadPalette('u2050') });
    const probe = createPathProbe(fromMapPack({ map: c.map, heights: c.heights, cliffs: c.cliffs, ...(c.roads === undefined ? {} : { roads: c.roads }) }));
    const g = probe.grid; const n = g.cols * g.rows;
    const centres = Array.from({ length: n }, (_, i) => probe.centerOf(i));
    const idx = (x: number, y: number): number => g.index(g.cellX(x), g.cellY(y));
    const gates = mouthGates();
    const mouthAt = (s: number): [number, number][] => gates.map((q) => rotK(q.centre, s) as [number, number]);
    const fill = (start: readonly number[], shutAt: [number, number][], radius = 130): Uint8Array => {
      const seen = new Uint8Array(n); const q = [idx(start[0] as number, start[1] as number)]; seen[q[0]!] = 1;
      for (let h = 0; h < q.length; h++) {
        const cur = q[h]!; const x = cur % g.cols; const y = (cur - x) / g.cols;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = x + dx; const ny = y + dy; if (nx < 0 || ny < 0 || nx >= g.cols || ny >= g.rows) continue;
          const ni = ny * g.cols + nx; const p = centres[ni]!;
          if (seen[ni] === 1 || !probe.isClear(p.x, p.y) || shutAt.some((c2) => Math.hypot(p.x - c2[0], p.y - c2[1]) < radius)) continue;
          seen[ni] = 1; q.push(ni);
        }
      }
      return seen;
    };
    // the yard: with its own three mouths shut, a start reaches nothing beyond its pocket (the pocket is within 900 of the start)
    let leaked = 0; let reached = 0;
    START_POSITIONS.forEach((start, s) => {
      const seen = fill(start, mouthAt(s));
      for (let i = 0; i < n; i++) if (seen[i] === 1) { reached++; const p = centres[i]!; if (Math.hypot(p.x - start[0], p.y - start[1]) > 900) leaked++; }
    });
    expect(leaked).toBe(0);
    expect(reached).toBeGreaterThan(6 * 1500);

    const docks = folder.doc.objects.filter((o) => o.template === 'u2050.SupplyDock');
    START_POSITIONS.forEach((start, s) => {
      const seen = fill(start, []);
      for (const [t, other] of START_POSITIONS.entries()) expect(seen[idx(other[0], other[1])], `start ${s + 1} reaches start ${t + 1}`).toBe(1);
      for (const d of docks) expect(seen[idx(d.pos[0], d.pos[1])], `start ${s + 1} reaches dock ${d.uid}`).toBe(1);
      for (const gate of ROUNDHOUSE_GATES) expect(seen[idx(gate[0], gate[1])], `start ${s + 1} reaches a roundhouse gate`).toBe(1);
    });

    // the rails are shut ground except at the level crossings: with the twelve crossings and the six roundhouse gates shut, a start reaches no other start
    const shutLines: [number, number][] = [...CROSSINGS, ...CROSSINGS_OUT, ...ROUNDHOUSE_GATES].map((q) => q as [number, number]);
    START_POSITIONS.forEach((start, s) => {
      const seen = fill(start, shutLines, 110);
      for (const [t, other] of START_POSITIONS.entries()) if (t !== s) expect(seen[idx(other[0], other[1])], `shut lines: start ${s + 1} reaches start ${t + 1}`).toBe(0);
    });

    // the mouths are open ground about 160 wide: measure across each one on the clear cells
    for (const q of gates) {
      let w = 0;
      for (const sgn of [-1, 1]) for (let d = 1; d < 150; d += 2) { const x = q.centre[0] + q.across[0] * d * sgn; const y = q.centre[1] + q.across[1] * d * sgn; if (!probe.isClear(x, y)) break; w += 2; }
      expect(w, `mouth at ${q.bearing.toFixed(0)} degrees`).toBeGreaterThanOrEqual(70); expect(w).toBeLessThan(190);
    }
    expect(MOUTH_CENTRES.length).toBe(3);
  }, 180_000);

  it('makes opposite starts equally far apart and neighbours equally far apart: the three 1v1 pairs are fair, and the way to a neighbour goes across the rail at its level crossing', async () => {
    const c = await compile(folder, { palette: loadPalette('u2050') });
    const probe = createPathProbe(fromMapPack({ map: c.map, heights: c.heights, cliffs: c.cliffs, ...(c.roads === undefined ? {} : { roads: c.roads }) }));
    const len = (a: Pt, b: Pt): { l: number; pts: { x: number; y: number }[] } => {
      const r = probe.search({ x: a[0], y: a[1] }, { x: b[0], y: b[1] }); expect(r.status).toBe('found');
      let l = 0; const pts = r.points; for (let i = 10; i < pts.length + 9; i += 10) { const j = Math.min(i, pts.length - 1); const o = pts[Math.max(0, j - 10)]!; l += Math.hypot(pts[j]!.x - o.x, pts[j]!.y - o.y); }
      return { l, pts };
    };
    const opp = [0, 1, 2].map((i) => len(START_POSITIONS[i] as Pt, START_POSITIONS[i + 3] as Pt).l);
    for (const l of opp) { expect(l).toBeGreaterThan(4000); expect(l).toBeLessThan(4700); }
    expect((Math.max(...opp) - Math.min(...opp)) / Math.min(...opp)).toBeLessThan(0.03);
    const nb = [0, 1, 2, 3, 4, 5].map((i) => len(START_POSITIONS[i] as Pt, START_POSITIONS[(i + 1) % 6] as Pt));
    for (const r of nb) { expect(r.l).toBeGreaterThan(2000); expect(r.l).toBeLessThan(2700); }
    expect((Math.max(...nb.map((r) => r.l)) - Math.min(...nb.map((r) => r.l))) / Math.min(...nb.map((r) => r.l))).toBeLessThan(0.05);
    // P1 to P2 crosses the rail at its level crossing (either the inner or the outer one; the shortest is the inner)
    expect(Math.min(...nb[0]!.pts.map((p) => Math.hypot(p.x - CROSSINGS[0]![0], p.y - CROSSINGS[0]![1])))).toBeLessThan(120);
    expect(isShut(CROSSINGS[0]!)).toBe(false);
  }, 180_000);

  it('lets ground units drive from a start to the plaza through its roundhouse gate, and a point on a rail bank is shut ground', async () => {
    const c = await compile(folder, { palette: loadPalette('u2050') });
    const probe = createPathProbe(fromMapPack({ map: c.map, heights: c.heights, cliffs: c.cliffs, ...(c.roads === undefined ? {} : { roads: c.roads }) }));
    const r = probe.search({ x: START_POSITIONS[0]![0], y: START_POSITIONS[0]![1] }, { x: 3000, y: 3000 });
    expect(r.status).toBe('found');
    // the middle of a bank (1500 out from the roundhouse on the 120 degree rail, between the yard bays) is shut, and the level crossing on the same rail is open
    const bank: Pt = [2250, 1701];
    expect(isShut(bank)).toBe(true);
    expect(probe.isClear(bank[0], bank[1])).toBe(false);
    expect(probe.isClear(CROSSINGS[0]![0], CROSSINGS[0]![1])).toBe(true);
  }, 120_000);
});
