// Calder Ford, the first hero map (map-01 plan, slice S2): the build script's output compiles and passes the analyser on the 2050 ruleset, is point-symmetric and deterministic, and each base
// sits in a pocket: sealing the three mouths closes it, opening any one of them lets ground units out.
import { describe, expect, it } from 'vitest';
import { MAP_DECAL_KIND_IDS, MAP_DECOR_TEMPLATES, MAX_DECOR_SCALE, MAX_MAP_DECALS, MAX_MAP_DECOR, MAX_STRIP_POINTS, MIN_DECOR_SCALE, validateMapSrc } from '../../../packages/packs/src';
import { analyze, cliffBits, compile, sourceHashOf, symmetryOf } from '../../../packages/mapkit/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { u2050Host } from '../../../packages/mapkit/cli/u2050Host';
import { signalAt, signalOffset } from '../../../apps/game/src/render/liveTown';
import { DECOR_FOOT, ROCK_RISE, isMovedScatter, placedProps, ROCK_SLOPE, boxRoadGap, distBox, distPoly, footOf, isCliffRock, isRock, roadHalf, roadLines, roadViolations } from '../hero/kit';
import { MOUTHS_PER_BASE, ROCK_STEEP, START_POSITIONS, buildCalderFord, mouthGates } from '../hero/calder-ford';

const m = buildCalderFord();
const folder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
const SX = m.sx;
const CX = SX - 1;
const BORDER = 30;

describe('Calder Ford source', () => {
  it('is two starts on a 3200 square with exactly the mouths the parameter asks for', () => {
    expect(folder.doc.players.map((p) => p.start)).toEqual([[720, 720], [2480, 2480]]);
    expect(SX).toBe(381);
    expect(MOUTHS_PER_BASE).toBe(3);
    expect(mouthGates().length).toBe(3);
  });

  it('is dressed within the budgets: at most 2000 objects, decals in the catalogue and under the caps, every one inside the map', () => {
    const decals = folder.doc.decals ?? [];
    expect(folder.doc.objects.length).toBeLessThanOrEqual(2000);
    expect(decals.length).toBeGreaterThan(200);
    expect(decals.length).toBeLessThanOrEqual(MAX_MAP_DECALS);
    for (const d of decals) {
      expect(MAP_DECAL_KIND_IDS.has(d.kind)).toBe(true);
      if ('points' in d) expect(d.points.length).toBeLessThanOrEqual(MAX_STRIP_POINTS);
      for (const [x, y] of 'points' in d ? d.points : [d.pos]) { expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(3200); expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(3200); }
    }
    expect(new Set(decals.map((d) => d.uid)).size).toBe(decals.length);
  });

  it('keeps its scatter out of the object list (well under the 2,000 cap) and gives the hospital its own scale', () => {
    const objs = folder.doc.objects;
    expect(objs.length).toBeLessThan(1500); // 1,895 before the bushes, small rocks and street lights moved to the decor list
    expect(objs.filter((o) => /\.(BushLow|BushTall|RockSmall|StreetLight)$/.test(o.template))).toEqual([]);
    expect((folder.doc.decor ?? []).filter(isMovedScatter).length).toBeGreaterThan(450);
    const hospitals = objs.filter((o) => o.template === 'u2050.prop.Hospital');
    expect(hospitals.map((o) => o.scale)).toEqual([1.6, 1.6]);
    const [fa, fc] = footOf(hospitals[0]!.template, hospitals[0]!.scale) as readonly [number, number];
    expect([fa, fc]).toEqual([expect.closeTo(44.8, 6), expect.closeTo(33.6, 6)]); // the sim scales the footprint with it, so the keep-clear and road rules read the same box
  });

  it('builds the same bytes twice', async () => {
    const again = buildCalderFord().toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
    expect(await sourceHashOf(again)).toBe(await sourceHashOf(folder));
  });

  it('is point-symmetric: every height sample and every forced cell has its 180-degree image', () => {
    let badHeight = 0; let badCell = 0;
    for (let j = 0; j < SX; j++) for (let i = 0; i < SX; i++) if (folder.height[j * SX + i] !== folder.height[(SX - 1 - j) * SX + (SX - 1 - i)]) badHeight++;
    for (let j = 0; j < CX; j++) for (let i = 0; i < CX; i++) if (folder.passability[j * CX + i] !== folder.passability[(CX - 1 - j) * CX + (CX - 1 - i)]) badCell++;
    expect(badHeight).toBe(0);
    expect(badCell).toBe(0);
  });

  it('keeps the map object count inside the plan budget of 2,000', () => {
    expect(folder.doc.objects.length).toBeGreaterThan(1000);
    expect(folder.doc.objects.length).toBeLessThanOrEqual(2000);
  });
});

describe('Calder Ford ground surfaces (ground detail)', () => {
  const texOf = (name: string): number => folder.doc.textures.findIndex((t) => t.type === `u2050.terrain.${name}`);
  const count = (slot: number): number => { let n = 0; for (let k = 0; k < m.paint.length; k++) if (m.paint[k] === slot) n++; return n; };

  it('names the three town and path surfaces and paints each of them in volume', () => {
    for (const [name, least] of [['Cobble', 150], ['Paving', 100], ['Path', 300]] as const) {
      const slot = texOf(name);
      expect(slot, name).toBeGreaterThanOrEqual(9);
      expect(count(slot), name).toBeGreaterThan(least);
    }
  });

  it('lays them point-symmetrically: every painted sample has an image of the same surface', () => {
    let bad = 0;
    for (const name of ['Cobble', 'Paving', 'Path']) {
      const slot = texOf(name);
      for (let k = 0; k < m.paint.length; k++) if (m.paint[k] === slot && m.paint[m.paint.length - 1 - k] !== slot) bad++;
    }
    expect(bad).toBe(0);
  });

  it('keeps paving, cobble and path out of the water', () => {
    const water = [texOf('Cobble'), texOf('Paving'), texOf('Path')];
    let wet = 0;
    for (let k = 0; k < m.paint.length; k++) if (water.includes(m.paint[k] as number) && (m.height[k] as number) < 58) wet++;
    expect(wet).toBe(0);
  });
});

describe('Calder Ford on the 2050 ruleset', () => {
  it('compiles and the analyser reports no errors and no warnings', async () => {
    const palette = loadPalette('u2050');
    const c = await compile(folder, { palette });
    const r = analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: c.look.textures.length, roads: c.roads }, { palette, symmetry: { symmetry: 'rotate', players: 2 }, host: u2050Host() });
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    // the base's build list fits at both starts, and the map is point-symmetric to the cell
    expect(r.perStart.map((p) => p.baseArea).every((n) => n >= 10)).toBe(true);
    expect(r.symmetryResidual).toBeLessThan(0.001);
    // the three roles of AI path exist for both bases
    const names = c.map.waypoints.map((w) => w.labels[0]);
    for (const label of ['Center1', 'Center2', 'Flank1', 'Flank2', 'Backdoor1', 'Backdoor2']) expect(names).toContain(label);
    void symmetryOf;
  }, 60_000);
});

// ── the pocket: ground units cannot cross cliff cells (slope or forced), and the sim grows cliffs by one cell
function walkable(): Uint8Array {
  const cliff = cliffBits(folder.height, folder.passability, SX, SX);
  const out = new Uint8Array(CX * CX).fill(1);
  // the border ring outside the 3200 square is not playable ground: units cannot walk round the map edge
  for (let j = 0; j < CX; j++) for (let i = 0; i < CX; i++) if (i < BORDER || j < BORDER || i >= CX - BORDER || j >= CX - BORDER) out[j * CX + i] = 0;
  for (let j = 0; j < CX; j++) for (let i = 0; i < CX; i++) if (cliff[j * SX + i] === 255) for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = i + di; const b = j + dj; if (a >= 0 && b >= 0 && a < CX && b < CX) out[b * CX + a] = 0; }
  return out;
}
const cellOf = (x: number, y: number): [number, number] => [Math.floor(x / 10) + BORDER, Math.floor(y / 10) + BORDER];

/** Cells within 7 units of a mouth's gate line (the segment across the opening) are closed. */
function close(grid: Uint8Array, g: ReturnType<typeof mouthGates>[number]): void {
  for (let s = -g.reach - 10; s <= g.reach + 10; s += 2) for (let o = -7; o <= 7; o += 3) {
    const [i, j] = cellOf(g.centre[0] + g.across[0] * s + g.out[0] * o, g.centre[1] + g.across[1] * s + g.out[1] * o);
    grid[j * CX + i] = 0;
  }
}
/** 4-connected flood from a point: the set of cells reached. */
function flood(grid: Uint8Array, from: [number, number]): Uint8Array {
  const seen = new Uint8Array(CX * CX); const [si, sj] = cellOf(from[0], from[1]);
  const stack = [sj * CX + si]; seen[sj * CX + si] = 1;
  while (stack.length > 0) {
    const k = stack.pop() as number; const i = k % CX; const j = (k - i) / CX;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const a = i + di; const b = j + dj;
      if (a < 0 || b < 0 || a >= CX || b >= CX) continue;
      const n = b * CX + a;
      if (grid[n] === 1 && seen[n] === 0) { seen[n] = 1; stack.push(n); }
    }
  }
  return seen;
}

describe('Calder Ford pockets', () => {
  const gates = mouthGates();
  const start = START_POSITIONS[0] as [number, number];
  const outside = (g: (typeof gates)[number]): [number, number] => [g.centre[0] + g.out[0] * 140, g.centre[1] + g.out[1] * 140];
  const reached = (seen: Uint8Array, p: [number, number]): boolean => { const [i, j] = cellOf(p[0], p[1]); return seen[j * CX + i] === 1; };

  it('is sealed when every mouth is closed: no outside point is reachable from the start', () => {
    const grid = walkable();
    for (const g of gates) close(grid, g);
    const seen = flood(grid, start);
    for (const g of gates) expect(reached(seen, outside(g))).toBe(false);
    expect(reached(seen, [2480, 2480])).toBe(false);
    // and the pocket is roomy: well over the base pad (a 260 radius is about 2,100 cells)
    expect(seen.reduce((a, b) => a + b, 0)).toBeGreaterThan(8000);
  });

  it.each([0, 1, 2])('lets ground units out through mouth %i when only it is open', (open) => {
    const grid = walkable();
    gates.forEach((g, k) => { if (k !== open) close(grid, g); });
    const seen = flood(grid, start);
    // (the outside is one connected region, so the other mouths' outside points are reached too: the sealed test above is what proves they cannot be reached from inside)
    expect(reached(seen, outside(gates[open] as (typeof gates)[number]))).toBe(true);
    expect(reached(seen, [2480, 2480])).toBe(true);
  });

  it('keeps every mouth 8 to 18 cells wide after the sim grows its cliffs (80 to 180 units: 3 to 5 tanks)', () => {
    const grid = walkable();
    for (const g of gates) {
      let open = 0;
      for (let s = -g.reach - 30; s <= g.reach + 30; s += 5) { const [i, j] = cellOf(g.centre[0] + g.across[0] * s, g.centre[1] + g.across[1] * s); if (grid[j * CX + i] === 1) open += 5; }
      expect(open).toBeGreaterThanOrEqual(80);
      expect(open).toBeLessThanOrEqual(180);
    }
  });

  it('keeps the mouths within 120 degrees of one another as seen from the base: no full 180-degree front', () => {
    const b = gates.map((g) => g.bearing);
    expect(Math.max(...b) - Math.min(...b)).toBeLessThanOrEqual(120);
  });
});

// ── the road rule (solar.io, 2026-12-05): buildings never block roads; a car may sit on one only if units can go round it
describe('Calder Ford landmarks', () => {
  it('stands the church, gas station, water tower and grain elevator once on each side, as 180-degree images', () => {
    for (const name of ['Church', 'GasStation', 'WaterTower', 'GrainElevator']) {
      const at = folder.doc.objects.filter((o) => o.template === `u2050.prop.${name}`).map((o) => o.pos);
      expect(at.length, name).toBe(2);
      const [a, b] = at as [[number, number], [number, number]];
      expect(Math.abs(a[0] + b[0] - 3200) + Math.abs(a[1] + b[1] - 3200), name).toBeLessThan(2);
    }
  });
});

describe('Calder Ford rocks', () => {
  it('stands every rock and boulder on open, level ground, never perched on a raised spot or a slope (solar.io, 2026-12-05)', () => {
    const rocks = placedProps(folder.doc).filter((o) => isRock(o.template)); // the small rocks are decor entries now
    expect(rocks.length).toBeGreaterThan(80);
    const perched = rocks.filter((o) => m.heightAt(o.pos[0], o.pos[1]) > m.spec.base + ROCK_RISE || m.slopeAt(o.pos[0], o.pos[1]) > ROCK_SLOPE).map((o) => o.uid);
    expect(perched).toEqual([]);
  });
});

describe('Calder Ford bluff rocks (rock meshes on the cliffs)', () => {
  const SIZE = 3200;
  const rocks = (folder.doc.decor ?? []).filter((d) => isCliffRock(d.template));
  const at = (d: { pos: readonly number[] }): [number, number] => [d.pos[0] as number, d.pos[1] as number];
  /** Is there a steep cell (a step of ROCK_STEEP units or more across one cell) within `reach` of the point, the point's own cell included. */
  const steepWithin = (p: [number, number], reach: number): boolean => {
    for (let a = 0; a < 8; a++) for (const k of [0.5, 1]) if (m.slopeAt(p[0] + Math.cos(a * 0.785) * reach * k, p[1] + Math.sin(a * 0.785) * reach * k) >= ROCK_STEEP) return true;
    return m.slopeAt(p[0], p[1]) >= ROCK_STEEP;
  };

  it('puts hundreds of rock meshes on the bluffs: blocks, slabs and scree, all three templates', () => {
    expect(rocks.length).toBeGreaterThanOrEqual(300);
    for (const t of ['CliffRock', 'CliffSlab', 'Scree']) expect(rocks.filter((d) => d.template === t).length, t).toBeGreaterThanOrEqual(40);
    expect(new Set(rocks.map((d) => d.uid)).size).toBe(rocks.length);
  });

  it('stands them where rock shows only: on a steep cell or the cliff edge, scree at the foot of one, none on level ground away from a cliff', () => {
    const lost = rocks.filter((d) => !steepWithin(at(d), d.template === 'Scree' ? 46 : 22)).map((d) => `${d.uid} ${d.template}`);
    expect(lost.slice(0, 5)).toEqual([]);
    // the blocks and slabs that stand on a face outnumber the scree at its foot: this is rock on the cliff, not a litter of stones
    const onFace = rocks.filter((d) => d.template !== 'Scree' && m.slopeAt(...at(d)) >= ROCK_STEEP);
    expect(onFace.length).toBeGreaterThanOrEqual(100);
    // scree lies where the slope has run out
    for (const d of rocks.filter((r) => r.template === 'Scree')) expect(m.slopeAt(...at(d)), d.uid).toBeLessThanOrEqual(3);
  });

  it('never perches one on a small rise: raised ground under a rock is the bluff itself (a steep cell beside it, or the crest 30 units up)', () => {
    const perched = rocks.filter((d) => m.heightAt(...at(d)) > m.spec.base + ROCK_RISE && !steepWithin(at(d), 22) && m.heightAt(...at(d)) < m.spec.base + 30).map((d) => d.uid);
    expect(perched.slice(0, 5)).toEqual([]);
    // the few outcrops of the crest are the only rocks on high ground away from an edge, and they are few
    const crest = rocks.filter((d) => m.heightAt(...at(d)) >= m.spec.base + 30 && !steepWithin(at(d), 22));
    expect(crest.length).toBeLessThanOrEqual(40);
  });

  it('keeps every rock off the roads, the lanes, the mouths and the fords, out of the yards, and clear of every building', () => {
    const lines = roadLines(folder.doc.roads, folder.doc.bridges ?? []);
    const onRoad = rocks.filter((d) => { const f = DECOR_FOOT[d.template] as readonly [number, number]; const s = d.scale ?? 1; return boxRoadGap(at(d), d.angle, [f[0] * s, f[1] * s], lines).gap < 0; });
    expect(onRoad.map((d) => d.uid).slice(0, 5)).toEqual([]);
    const gates = [...mouthGates(), ...mouthGates().map((g) => ({ ...g, centre: [SIZE - g.centre[0], SIZE - g.centre[1]] as [number, number] }))];
    const inMouth = rocks.filter((d) => gates.some((g) => Math.hypot(d.pos[0] - g.centre[0], d.pos[1] - g.centre[1]) < g.clear / 2 + 36));
    expect(inMouth.map((d) => d.uid).slice(0, 5)).toEqual([]);
    const onLane = rocks.filter((d) => folder.doc.ai.lanes.some((l) => distPoly(at(d), l.points as [number, number][]) < 12));
    expect(onLane.map((d) => d.uid).slice(0, 5)).toEqual([]);
    const inHouse = rocks.filter((d) => folder.doc.objects.some((o) => { const f = footOf(o.template, o.scale); return f !== undefined && distBox(at(d), o.pos as [number, number], o.angle, f) < 0.4; }));
    expect(inHouse.map((d) => d.uid).slice(0, 5)).toEqual([]);
    const inYard = rocks.filter((d) => START_POSITIONS.some((s) => Math.hypot(d.pos[0] - s[0], d.pos[1] - s[1]) < 215));
    expect(inYard.map((d) => d.uid).slice(0, 5)).toEqual([]);
  });

  it('is point-symmetric: each rock has its image, of the same template and scale, at the 180-degree point, turned half a circle', () => {
    const key = (x: number, y: number): string => `${Math.round(x)},${Math.round(y)}`;
    const by = new Map<string, typeof rocks>();
    for (const d of rocks) { const k = key(d.pos[0], d.pos[1]); (by.get(k) ?? by.set(k, []).get(k)!).push(d); }
    const lonely = rocks.filter((d) => !(by.get(key(SIZE - d.pos[0], SIZE - d.pos[1])) ?? []).some((e) => e.template === d.template && e.scale === d.scale && Math.abs(Math.abs(e.angle - d.angle) - Math.PI) < 0.002)).map((d) => d.uid);
    expect(lonely.slice(0, 5)).toEqual([]);
  });

  it('is render-only: 1,435 objects, the same logicHash with or without the rocks, scales inside the decor range', async () => {
    expect(folder.doc.objects.length).toBe(1435); // the two trees beside the factory stand again: its 30 by 30 half-extent site clears them (O4e's larger box took their ground)
    const without = structuredClone(folder); without.doc.decor = (without.doc.decor ?? []).filter((d) => !isCliffRock(d.template));
    const a = await compile(folder, { palette: await loadPalette('u2050') });
    const b = await compile(without, { palette: await loadPalette('u2050') });
    expect(a.logicHash).toBe(b.logicHash);
    expect(a.lookHash).not.toBe(b.lookHash);
    for (const d of rocks) { expect(d.scale ?? 1).toBeGreaterThanOrEqual(MIN_DECOR_SCALE); expect(d.scale ?? 1).toBeLessThanOrEqual(MAX_DECOR_SCALE); }
  });
});

describe('Calder Ford roads', () => {
  it('has no building or fence footprint on a road or a bridge (road half width plus a margin of 4)', () => {
    expect(roadViolations(folder.doc)).toEqual([]);
  });

  it('keeps every road connected for ground units with the structures and the vehicles standing on it', () => {
    const base = walkable();
    const cars: { p: [number, number]; r: number }[] = [];
    const withObjects = base.slice();
    for (const o of folder.doc.objects) {
      const foot = footOf(o.template, o.scale);
      const isCar = /\.Car(Sedan|Truck|Wreck)$/.test(o.template);
      if (foot === undefined && !isCar) continue;
      const reach = foot !== undefined ? Math.max(foot[0], foot[1]) : 15;
      if (isCar) cars.push({ p: o.pos as [number, number], r: 15 });
      for (let j = Math.floor((o.pos[1] - reach) / 10); j <= Math.ceil((o.pos[1] + reach) / 10); j++) for (let i = Math.floor((o.pos[0] - reach) / 10); i <= Math.ceil((o.pos[0] + reach) / 10); i++) {
        const c: [number, number] = [i * 10 + 5, j * 10 + 5];
        const d = foot !== undefined ? distBox(c, o.pos as [number, number], o.angle, foot) : Math.hypot(c[0] - o.pos[0], c[1] - o.pos[1]) - 15;
        if (d < 2) { const [a, b] = cellOf(c[0], c[1]); withObjects[b * CX + a] = 0; }
      }
    }
    expect(cars.length).toBeGreaterThan(10);
    const corridor = (pts: readonly (readonly number[])[], half: number, grid: Uint8Array): Uint8Array => {
      const g = new Uint8Array(CX * CX);
      for (let s = 0; s + 1 < pts.length; s++) {
        const a = pts[s] as number[]; const b = pts[s + 1] as number[]; const n = Math.max(1, Math.ceil(Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) / 4));
        for (let k = 0; k <= n; k++) { const x = a[0]! + (b[0]! - a[0]!) * k / n; const y = a[1]! + (b[1]! - a[1]!) * k / n; for (let dy = -half - 12; dy <= half + 12; dy += 5) for (let dx = -half - 12; dx <= half + 12; dx += 5) { const [i, j] = cellOf(x + dx, y + dy); if (i >= 0 && j >= 0 && i < CX && j < CX && grid[j * CX + i] === 1) g[j * CX + i] = 1; } }
      }
      return g;
    };
    /** The road's samples (every 8 units) a unit can stand on, and which of them it can walk to from the first one along the road's corridor. */
    const samplesOf = (pts: readonly (readonly number[])[], half: number, grid: Uint8Array): { open: string[]; reached: Set<string> } => {
      const field = corridor(pts, half, grid); const open: string[] = []; const reached = new Set<string>(); let seen: Uint8Array | null = null;
      for (let s = 0; s + 1 < pts.length; s++) {
        const a = pts[s] as number[]; const b = pts[s + 1] as number[]; const n = Math.max(1, Math.ceil(Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) / 8));
        for (let k = 0; k <= n; k++) {
          const x = a[0]! + (b[0]! - a[0]!) * k / n; const y = a[1]! + (b[1]! - a[1]!) * k / n; const [i, j] = cellOf(x, y);
          if (field[j * CX + i] !== 1) continue;
          const key = `${Math.round(x)},${Math.round(y)}`; open.push(key);
          if (seen === null) seen = flood(field, [x, y]);
          if (seen[j * CX + i] === 1) reached.add(key);
        }
      }
      return { open, reached };
    };
    const broken: string[] = [];
    for (const r of folder.doc.roads) {
      const half = roadHalf(r.type);
      // every spot of the road that is free of objects can be walked to from the road's start: a car or wreck leaves a way round it (a building never touches the road)
      const { open, reached } = samplesOf(r.points, half, withObjects);
      const cut = open.filter((k) => !reached.has(k));
      if (cut.length > 0) broken.push(`${r.uid}: ${cut.length} of ${open.length} free spots cut off, first at ${cut[0]}`);
    }
    expect(broken).toEqual([]);
  });
});

// ── civic life (solar.io, 2026-12-05): the supermarket, hospital, stations, plants, park, lights and wind, each a 180-degree pair; the stop lights of a junction run opposite phases
describe('Calder Ford civic life', () => {
  const CIVIC = ['Supermarket', 'Hospital', 'PoliceStation', 'FireStation', 'PowerPlant', 'WaterTreatment', 'ParkGazebo', 'Playground', 'StreetLight', 'TrafficLight', 'WindTurbine', 'FarmWindmill'];
  const objs = (name: string) => placedProps(folder.doc).filter((o) => o.template === `u2050.prop.${name}` || o.template === `u2050.garrison.${name}`); // street lights are decor entries now; a garrison variant (objectives) is the same building
  const turn = (a: number, b: number): number => { const d = Math.abs(a - b) % (2 * Math.PI); return Math.min(d, 2 * Math.PI - d); };

  it('stands every new template, and each one as a pair: its image at the 180-degree point, turned half a circle', () => {
    for (const name of CIVIC) {
      const list = objs(name);
      expect(list.length, name).toBeGreaterThanOrEqual(2);
      expect(list.length % 2, name).toBe(0);
      for (const o of list) {
        const image = list.find((q) => q !== o && Math.abs(q.pos[0] + o.pos[0] - 3200) < 0.3 && Math.abs(q.pos[1] + o.pos[1] - 3200) < 0.3);
        expect(image, `${name} ${o.uid} at ${o.pos}`).toBeDefined();
        expect(turn((image as { angle: number }).angle, o.angle + Math.PI), `${name} ${o.uid} angle`).toBeLessThan(0.01);
      }
    }
  });

  it('puts two traffic lights at each junction, facing opposite ways, always showing opposite phases (never both green or both amber)', () => {
    const lights = objs('TrafficLight');
    expect(lights.length).toBe(4);
    const used = new Set<string>();
    let junctions = 0;
    for (const a of lights) {
      if (used.has(a.uid)) continue;
      const b = lights.find((q) => q !== a && !used.has(q.uid) && Math.hypot(q.pos[0] - a.pos[0], q.pos[1] - a.pos[1]) < 90);
      expect(b, `a partner for ${a.uid}`).toBeDefined();
      const other = b as typeof a;
      used.add(a.uid); used.add(other.uid); junctions++;
      expect(turn(a.angle, other.angle), 'facing opposite ways').toBeGreaterThan(Math.PI - 0.05);
      expect(signalOffset(a.uid)).not.toBe(signalOffset(other.uid));
      for (let t = 0; t < 60; t += 0.25) {
        const pa = signalAt(t, signalOffset(a.uid)); const pb = signalAt(t, signalOffset(other.uid));
        if (pa === 'green' || pa === 'amber') expect(pb, `t=${t}`).toBe('red');
        if (pb === 'green' || pb === 'amber') expect(pa, `t=${t}`).toBe('red');
      }
    }
    expect(junctions).toBe(2);
  });

  it('keeps every street light off the carriageway, off the bridges, and outside every building footprint', () => {
    const lamps = [...objs('StreetLight'), ...objs('TrafficLight')];
    expect(lamps.length).toBeGreaterThan(30);
    const bad: string[] = [];
    for (const l of lamps) {
      for (const r of folder.doc.roads) if (distPoly(l.pos, r.points) < roadHalf(r.type) + 2) bad.push(`${l.uid} on ${r.uid}`);
      for (const b of folder.doc.bridges) if (distBox(l.pos, [(b.from[0] + b.to[0]) / 2, (b.from[1] + b.to[1]) / 2], Math.atan2(b.to[1] - b.from[1], b.to[0] - b.from[0]), [Math.hypot(b.to[0] - b.from[0], b.to[1] - b.from[1]) / 2, 20]) < 2) bad.push(`${l.uid} on bridge ${b.uid}`);
      for (const o of folder.doc.objects) { const f = footOf(o.template, o.scale); if (f !== undefined && distBox(l.pos, o.pos, o.angle, f) < 0.5) bad.push(`${l.uid} in ${o.uid}`); }
    }
    expect(bad).toEqual([]);
  });

  it('gives each supermarket a paved car park with parked cars in it', () => {
    const paving = folder.doc.textures.findIndex((t) => t.type === 'u2050.terrain.Paving');
    for (const store of objs('Supermarket')) {
      const dir: [number, number] = [Math.cos(store.angle), Math.sin(store.angle)];
      // the lot lies in front of the store (the +Z side, 30 to 110 ahead of its centre)
      const lotCentre: [number, number] = [store.pos[0] + dir[0] * 70, store.pos[1] + dir[1] * 70];
      let paved = 0;
      for (let k = 0; k < m.paint.length; k++) { const p = m.at(k % SX, Math.floor(k / SX)); if (m.paint[k] === paving && Math.hypot(p[0] - lotCentre[0], p[1] - lotCentre[1]) < 50) paved++; }
      expect(paved, 'paving samples within 50 of the lot centre').toBeGreaterThan(40);
      const cars = folder.doc.objects.filter((o) => /\.Car(Sedan|Truck)$/.test(o.template) && Math.hypot(o.pos[0] - lotCentre[0], o.pos[1] - lotCentre[1]) < 70);
      expect(cars.length, 'parked cars').toBeGreaterThanOrEqual(5);
    }
  });
});

describe('Calder Ford scenery (decor)', () => {
  const decor = (folder.doc.decor ?? []).filter((d) => !isMovedScatter(d)); // the authored scenery; the scatter that used to be objects is tested with them
  const SIZE = 3200;
  const lines = roadLines(folder.doc.roads, folder.doc.bridges ?? []);

  it('is thousands of pieces, all of the clutter kit, with unique uids, scales in range, inside the map', () => {
    expect(decor.length).toBeGreaterThanOrEqual(1800);
    expect(decor.length).toBeLessThanOrEqual(MAX_MAP_DECOR);
    expect(new Set(decor.map((d) => d.uid)).size).toBe(decor.length);
    expect(new Set(decor.map((d) => d.template)).size).toBeGreaterThanOrEqual(18); // nearly every template of the kit is used
    for (const d of decor) {
      expect(MAP_DECOR_TEMPLATES, d.uid).toContain(d.template);
      expect(d.scale ?? 1, d.uid).toBeGreaterThanOrEqual(MIN_DECOR_SCALE);
      expect(d.scale ?? 1, d.uid).toBeLessThanOrEqual(MAX_DECOR_SCALE);
      expect(d.pos[0] > 0 && d.pos[1] > 0 && d.pos[0] < SIZE && d.pos[1] < SIZE, d.uid).toBe(true);
    }
    expect(validateMapSrc(folder.doc).ok).toBe(true);
  });

  it('is point-symmetric: every piece has its image, of the same template and scale, at the 180-degree point, turned half a circle', () => {
    const key = (x: number, y: number): string => `${Math.round(x)},${Math.round(y)}`;
    const at = new Map<string, typeof decor>();
    for (const d of decor) { const k = key(d.pos[0], d.pos[1]); (at.get(k) ?? at.set(k, []).get(k)!).push(d); }
    const lonely: string[] = [];
    for (const d of decor) {
      const img = at.get(key(SIZE - d.pos[0], SIZE - d.pos[1]))?.find((e) => e.template === d.template && e.scale === d.scale && Math.abs(Math.abs(e.angle - d.angle) - Math.PI) < 0.002 && Math.abs(e.pos[0] - (SIZE - d.pos[0])) < 0.11 && Math.abs(e.pos[1] - (SIZE - d.pos[1])) < 0.11);
      if (img === undefined) lonely.push(d.uid);
    }
    expect(lonely.slice(0, 5)).toEqual([]);
  });

  it('keeps every piece off every road and bridge by the building rule (its box, scaled, clear of the half width plus a margin of 4)', () => {
    const bad: string[] = [];
    for (const d of decor) {
      const f = DECOR_FOOT[d.template] as readonly [number, number]; const s = d.scale ?? 1;
      if (boxRoadGap(d.pos as [number, number], d.angle, [f[0] * s, f[1] * s], lines).gap < 0) bad.push(`${d.uid} ${d.template}`);
    }
    expect(bad.slice(0, 5)).toEqual([]);
  });

  it('keeps every piece out of the base mouths, off the AI lanes, and clear of every building footprint', () => {
    const gates = [...mouthGates(), ...mouthGates().map((g) => ({ ...g, centre: [SIZE - g.centre[0], SIZE - g.centre[1]] as [number, number] }))];
    const inMouth = decor.filter((d) => gates.some((g) => Math.hypot(d.pos[0] - g.centre[0], d.pos[1] - g.centre[1]) < g.clear / 2 + 36));
    expect(inMouth.map((d) => d.uid).slice(0, 5)).toEqual([]);
    const onLane = decor.filter((d) => folder.doc.ai.lanes.some((l) => distPoly(d.pos as [number, number], l.points as [number, number][]) < 12));
    expect(onLane.map((d) => d.uid).slice(0, 5)).toEqual([]);
    const inHouse = decor.filter((d) => folder.doc.objects.some((o) => { const f = footOf(o.template, o.scale); return f !== undefined && distBox(d.pos as [number, number], o.pos as [number, number], o.angle, f) < 0.4; }));
    expect(inHouse.map((d) => `${d.uid} ${d.template}`).slice(0, 5)).toEqual([]);
  });

  it('does not change the sim: the same object count as before and a logicHash the decor cannot move', async () => {
    expect(folder.doc.objects.length).toBe(1435); // the two trees beside the factory stand again: its 30 by 30 half-extent site clears them (O4e's larger box took their ground)
    const withNone = structuredClone(folder); delete withNone.doc.decor;
    const a = await compile(folder, { palette: await loadPalette('u2050') });
    const b = await compile(withNone, { palette: await loadPalette('u2050') });
    expect(a.logicHash).toBe(b.logicHash);
    expect(a.lookHash).not.toBe(b.lookHash);
  });

  it('puts each family where the brief says: yards, streets, farms, industry and the fighting ground', () => {
    const count = (re: RegExp, within?: (p: [number, number]) => boolean): number => decor.filter((d) => re.test(d.template) && (within?.(d.pos as [number, number]) ?? true)).length;
    expect(count(/^(Hedge|PicketFence)$/)).toBeGreaterThanOrEqual(150);
    expect(count(/^Mailbox$/)).toBeGreaterThanOrEqual(4);
    expect(count(/^(Bench|Planter|TrashBin|Hydrant)$/)).toBeGreaterThanOrEqual(110);
    expect(count(/^UtilityPole$/)).toBeGreaterThanOrEqual(40);
    expect(count(/^StoneWall$/)).toBeGreaterThanOrEqual(300);
    expect(count(/^(Pallet|Tyre|Barrel|Crate)$/, (p) => Math.hypot(p[0] - 250, p[1] - 1585) < 120 || Math.hypot(p[0] - (SIZE - 250), p[1] - (SIZE - 1585)) < 120)).toBeGreaterThanOrEqual(10); // the farmsteads
    expect(count(/^(Crate|Pallet|Barrel|PropaneTank)$/, (p) => Math.hypot(p[0] - 1400, p[1] - 2330) < 140 || Math.hypot(p[0] - (SIZE - 1400), p[1] - (SIZE - 2330)) < 140)).toBeGreaterThanOrEqual(8); // the power plant
    expect(count(/^(Sandbags|ConcreteBarrier|RubbleHeap)$/)).toBeGreaterThanOrEqual(200);
  });
});

describe('Calder Ford river ends', () => {
  const xs = folder.doc.water.flatMap((w) => w.points.map((p) => p[0]));

  it('runs its water out over the whole border at both ends, not just to the edge of the playable square', () => {
    expect(Math.min(...xs)).toBe(-BORDER * 10); // the north-west end
    expect(Math.max(...xs)).toBe(3200 + BORDER * 10); // the south-east end
  });

  it('carves the channel to the last sample of the border, so no dry basin is left past the water', () => {
    const lowest = (col: number): number => { let low = Infinity; for (let j = 0; j < SX; j++) low = Math.min(low, m.height[j * SX + col] as number); return low; };
    expect(lowest(0)).toBeLessThan(57.5 - 10);
    expect(lowest(SX - 1)).toBeLessThan(57.5 - 10);
  });
});
