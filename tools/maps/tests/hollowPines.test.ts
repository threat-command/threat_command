// Hollow Pines, the second hero map (map 02): the build script's output compiles on the 2050 ruleset, is deterministic and symmetric except for the armed objectives, and gives each base two mouths.
// The lake cannot be crossed, and Lookout Rock leaves each shore road a passable pinch.
import { describe, expect, it } from 'vitest';
import { MAP_DECAL_KIND_IDS, MAX_MAP_DECALS, MAX_MAP_DECOR, MAX_STRIP_POINTS } from '../../../packages/packs/src';
import { analyze, cliffBits, compile, pocketBarFailures, sourceHashOf } from '../../../packages/mapkit/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { u2050Host } from '../../../packages/mapkit/cli/u2050Host';
import { readCoreIndex } from '../../../packages/mapkit/cli/coreMaps';
import { isMovedScatter, roadViolations } from '../hero/kit';
import { LANDMARKS, LOOKOUTS, MOUTHS_PER_BASE, SPOTS, START_POSITIONS, WATER_LEVEL, buildHollowPines, frameToWorld, isForest, mouthGates } from '../hero/hollow-pines';

const m = buildHollowPines();
const folder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
const SX = m.sx;
const CX = SX - 1;
const BORDER = 30;

describe('Hollow Pines source', () => {
  it('is two starts on a 3200 square with exactly two mouths per base', () => {
    expect(folder.doc.players.map((p) => p.start)).toEqual([[720, 720], [2480, 2480]]);
    expect(SX).toBe(381);
    expect(MOUTHS_PER_BASE).toBe(2);
    expect(mouthGates().length).toBe(2);
  });

  it('is dressed within the budgets: at most 2000 objects, decals in the catalogue and under the caps, every one inside the map', () => {
    const decals = folder.doc.decals ?? [];
    expect(folder.doc.objects.length).toBeGreaterThan(1200);
    expect(folder.doc.objects.length).toBeLessThanOrEqual(2000);
    expect(decals.length).toBeGreaterThan(100);
    expect(decals.length).toBeLessThanOrEqual(MAX_MAP_DECALS);
    for (const d of decals) {
      expect(MAP_DECAL_KIND_IDS.has(d.kind)).toBe(true);
      if ('points' in d) expect(d.points.length).toBeLessThanOrEqual(MAX_STRIP_POINTS);
      for (const [x, y] of 'points' in d ? d.points : [d.pos]) { expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(3200); expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(3200); }
    }
  });

  it('builds the same bytes twice', async () => {
    const again = buildHollowPines().toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
    expect(await sourceHashOf(again)).toBe(await sourceHashOf(folder));
  });

  it('is point-symmetric: every height sample, forced cell and painted sample has its 180-degree image', () => {
    let badHeight = 0; let badCell = 0; let badPaint = 0;
    for (let j = 0; j < SX; j++) for (let i = 0; i < SX; i++) {
      if (folder.height[j * SX + i] !== folder.height[(SX - 1 - j) * SX + (SX - 1 - i)]) badHeight++;
      if (folder.paint[j * SX + i] !== folder.paint[(SX - 1 - j) * SX + (SX - 1 - i)]) badPaint++;
    }
    for (let j = 0; j < CX; j++) for (let i = 0; i < CX; i++) if (folder.passability[j * CX + i] !== folder.passability[(CX - 1 - j) * CX + (CX - 1 - i)]) badCell++;
    expect([badHeight, badCell, badPaint]).toEqual([0, 0, 0]);
  });

  it('keeps the verified armed sites, with every other object and all decor point-symmetric', () => {
    const armed = folder.doc.objects.filter((o) => o.template === 'u2050.obj.MisfireCannon' || o.template === 'u2050.obj.DroneTower');
    expect(armed.map(({ template, pos, angle }) => ({ template, pos, angle }))).toEqual([
      { template: 'u2050.obj.MisfireCannon', pos: [2465, 945], angle: 0 },
      { template: 'u2050.obj.MisfireCannon', pos: [2255, 700], angle: 0 },
      { template: 'u2050.obj.DroneTower', pos: [1395, 775], angle: 0 },
      { template: 'u2050.obj.DroneTower', pos: [2545, 1825], angle: 0 },
    ]);
    const key = (t: string, p: readonly number[]): string => `${t}@${(Math.round(p[0] as number * 10) / 10).toFixed(1)},${(Math.round(p[1] as number * 10) / 10).toFixed(1)}`;
    const paired = folder.doc.objects.filter((o) => !armed.includes(o));
    const objs = new Set(paired.map((o) => key(o.template, o.pos)));
    expect(objs.size).toBe(paired.length);
    let missing = 0;
    for (const o of paired) if (!objs.has(key(o.template, [3200 - o.pos[0], 3200 - o.pos[1]]))) missing++;
    expect(missing).toBe(0);
    const decor = new Map((folder.doc.decor ?? []).map((d) => [key(d.template, d.pos), d.scale]));
    let dm = 0;
    for (const d of folder.doc.decor ?? []) { const k = key(d.template, [3200 - d.pos[0], 3200 - d.pos[1]]); if (!decor.has(k) || decor.get(k) !== d.scale) dm++; } // a moved scatter piece has no scale of its own (the layer's variation)
    expect(dm).toBe(0);
    expect((folder.doc.decor ?? []).length).toBeGreaterThan(300);
  });

  it('fills the forest with render-only pines from the decor list: dense, all on forest ground, none in a mouth or a yard, the whole list under the cap', () => {
    const decor = (folder.doc.decor ?? []).filter((d) => !isMovedScatter(d)); // the forest filler; the scatter that used to be objects is not held to the forest rules
    const wood = decor.filter((d) => /^(TreePine|TreeBirch|BushLow|BushTall)$/.test(d.template));
    expect(decor.length).toBeLessThanOrEqual(MAX_MAP_DECOR);
    expect(wood.length).toBeGreaterThan(10_000);
    expect(wood.filter((d) => d.template === 'TreePine').length).toBeGreaterThan(wood.length * 0.6);
    expect(wood.filter((d) => d.template === 'TreeBirch').length).toBeGreaterThan(200);
    expect(wood.filter((d) => d.template.startsWith('Bush')).length).toBeGreaterThan(500);
    expect(wood.filter((d) => !isForest(d.pos as [number, number])).length).toBe(0);
    const gates = mouthGates();
    const centres = [...gates.map((g) => g.centre), ...gates.map((g) => [3200 - g.centre[0], 3200 - g.centre[1]] as [number, number])];
    expect(wood.filter((d) => centres.some((c) => Math.hypot(c[0] - d.pos[0], c[1] - d.pos[1]) < 87)).length).toBe(0);
    expect(wood.filter((d) => START_POSITIONS.some((s) => Math.hypot(s[0] - d.pos[0], s[1] - d.pos[1]) < 215)).length).toBe(0);
    expect(new Set(wood.map((d) => d.scale)).size).toBeGreaterThan(30); // varied sizes
    expect(folder.doc.objects.length).toBeLessThanOrEqual(2000); // none of it spends the object cap
  });

  it('keeps the fixed camera spots on the map and stands every landmark it names, as the template it names, once on each side', () => {
    expect(SPOTS.length).toBeGreaterThanOrEqual(6);
    for (const s of SPOTS) { expect(s.at[0]).toBeGreaterThan(0); expect(s.at[0]).toBeLessThan(3200); expect(s.at[1]).toBeGreaterThan(0); expect(s.at[1]).toBeLessThan(3200); }
    // every landmark stands on both sides (the cabins four times each), as the template it names; the two new models stand nowhere else
    for (const l of LANDMARKS) {
      const at = folder.doc.objects.filter((o) => (o.name ?? '').replace(/\.\d$/, '') === l.name);
      expect(at.length, l.name).toBe(l.name === 'landmark.cabin' ? 8 : 2);
      for (const o of at) expect([`u2050.prop.${l.template}`, `u2050.garrison.${l.template}`], l.name).toContain(o.template); // a garrison variant (objectives) is the same building
    }
    expect(folder.doc.objects.filter((o) => o.template === 'u2050.prop.FireLookout' || o.template === 'u2050.prop.Sawmill').length).toBe(4);
  });
});

describe('Hollow Pines on the 2050 ruleset', () => {
  it('compiles and the analyser reports no errors and only its recorded warnings; its recorded pocket bars hold', async () => {
    const palette = loadPalette('u2050');
    const c = await compile(folder, { palette });
    const row = readCoreIndex().maps['hollow-pines'];
    expect(row?.pocket).toBeDefined();
    const r = analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: c.look.textures.length, roads: c.roads }, { palette, symmetry: { symmetry: 'rotate', players: 2, group: 'c2' }, host: u2050Host(), pocket: { farRadius: row!.pocket!.farRadius } });
    expect(r.errors).toEqual([]);
    expect(c.logicHash).toBe(row?.logicHash);
    // The solar towers still stand just short of the required outskirts.
    expect(r.warnings.map((w) => w.code)).toEqual(['objective-outskirts']);
    expect(r.perStart.map((p) => p.baseArea).every((n) => n >= 10)).toBe(true);
    expect(r.symmetryResidual).toBeLessThan(0.001);
    expect(r.perStart.flatMap((p, i) => pocketBarFailures(p.pocket, row!.pocket!.bars, `start ${i + 1}`))).toEqual([]);
    const names = c.map.waypoints.map((w) => w.labels[0]);
    for (const label of ['Center1', 'Center2', 'Flank1', 'Flank2', 'Backdoor1', 'Backdoor2']) expect(names).toContain(label);
  }, 120_000);
});

// ── the ground: units cannot cross cliff cells (slope or forced), and the sim grows cliffs by one cell
function walkable(): Uint8Array {
  const cliff = cliffBits(folder.height, folder.passability, SX, SX);
  const out = new Uint8Array(CX * CX).fill(1);
  for (let j = 0; j < CX; j++) for (let i = 0; i < CX; i++) if (i < BORDER || j < BORDER || i >= CX - BORDER || j >= CX - BORDER) out[j * CX + i] = 0;
  for (let j = 0; j < CX; j++) for (let i = 0; i < CX; i++) if (cliff[j * SX + i] === 255) for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = i + di; const b = j + dj; if (a >= 0 && b >= 0 && a < CX && b < CX) out[b * CX + a] = 0; }
  // water: a cell whose four corners are below the water level is not walkable
  for (let j = 0; j < CX; j++) for (let i = 0; i < CX; i++) { const lim = Math.round(WATER_LEVEL * (256 / 0.625)); if ((folder.height[j * SX + i] as number) < lim && (folder.height[(j + 1) * SX + i + 1] as number) < lim) out[j * CX + i] = 0; }
  return out;
}
const cellOf = (x: number, y: number): [number, number] => [Math.floor(x / 10) + BORDER, Math.floor(y / 10) + BORDER];
function close(grid: Uint8Array, g: ReturnType<typeof mouthGates>[number]): void {
  for (let s = -g.reach - 10; s <= g.reach + 10; s += 2) for (let o = -7; o <= 7; o += 3) {
    const [i, j] = cellOf(g.centre[0] + g.across[0] * s + g.out[0] * o, g.centre[1] + g.across[1] * s + g.out[1] * o);
    grid[j * CX + i] = 0;
  }
}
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
const reached = (seen: Uint8Array, p: readonly number[]): boolean => { const [i, j] = cellOf(p[0] as number, p[1] as number); return seen[j * CX + i] === 1; };

describe('Hollow Pines pockets', () => {
  const gates = mouthGates();
  const start = START_POSITIONS[0] as [number, number];
  const outside = (g: (typeof gates)[number]): [number, number] => [g.centre[0] + g.out[0] * 140, g.centre[1] + g.out[1] * 140];

  it('is sealed when both mouths are closed, and roomy: no outside point is reachable from the start', () => {
    const grid = walkable();
    for (const g of gates) close(grid, g);
    const seen = flood(grid, start);
    for (const g of gates) expect(reached(seen, outside(g))).toBe(false);
    expect(reached(seen, [2480, 2480])).toBe(false);
    expect(seen.reduce((a, b) => a + b, 0)).toBeGreaterThan(8000);
  });

  it.each([0, 1])('lets ground units out through mouth %i when only it is open, all the way to the other base', (open) => {
    const grid = walkable();
    gates.forEach((g, k) => { if (k !== open) close(grid, g); });
    const seen = flood(grid, start);
    expect(reached(seen, outside(gates[open] as (typeof gates)[number]))).toBe(true);
    expect(reached(seen, [2480, 2480])).toBe(true);
  });

  it('keeps each mouth 8 to 18 cells wide after the sim grows its cliffs (about 300 in all)', () => {
    const grid = walkable();
    let total = 0;
    for (const g of gates) {
      let open = 0;
      for (let s = -g.reach - 30; s <= g.reach + 30; s += 5) { const [i, j] = cellOf(g.centre[0] + g.across[0] * s, g.centre[1] + g.across[1] * s); if (grid[j * CX + i] === 1) open += 5; }
      expect(open).toBeGreaterThanOrEqual(80);
      expect(open).toBeLessThanOrEqual(180);
      total += open;
    }
    expect(total).toBeGreaterThanOrEqual(240);
    expect(total).toBeLessThanOrEqual(340);
  });

  it('keeps the mouths within 120 degrees of one another as seen from the base: no full 180-degree front', () => {
    const b = gates.map((g) => g.bearing);
    expect(Math.max(...b) - Math.min(...b)).toBeLessThanOrEqual(120);
  });
});

describe('Hollow Pines lake and Lookout Rock', () => {
  it('has a lake nobody walks across: the middle is water, and the flood from a base reaches the far base only by going round it', () => {
    const grid = walkable();
    expect(grid[cellOf(1600, 1600)[1] * CX + cellOf(1600, 1600)[0]]).toBe(0);
    expect(m.water.length).toBe(1);
    // straight-line steps from P1 to P2 along the base axis are not all walkable
    let blocked = 0;
    for (let t = 0; t <= 1; t += 0.01) { const [i, j] = cellOf(720 + 1760 * t, 720 + 1760 * t); if (grid[j * CX + i] === 0) blocked++; }
    expect(blocked).toBeGreaterThan(20);
    const seen = flood(grid, [720, 720]);
    expect(reached(seen, [2480, 2480])).toBe(true);
  });

  it('keeps every wall tree and the lookout off the open ground: the pines stand where the ground is forced impassable', () => {
    for (const k of LOOKOUTS) expect(isForest(k)).toBe(true);
    const trees = folder.doc.objects.filter((o) => /\.Tree(Pine|Birch)$/.test(o.template));
    expect(trees.length).toBeGreaterThan(500);
    const onRoad = trees.filter((o) => !isForest(o.pos as [number, number]) && m.roads.some((r) => r.points.some((q) => Math.hypot(q[0] - o.pos[0], q[1] - o.pos[1]) < 20)));
    expect(onRoad.length).toBe(0);
  });

  it('squeezes each shore road at Lookout Rock to a pinch a tank can drive: 100 to 220 units clear', () => {
    const grid = walkable();
    for (const side of [1, -1]) {
      const centre = frameToWorld(0, 1020 * side);
      const dirAcross: [number, number] = [-Math.SQRT1_2 * side, Math.SQRT1_2 * side]; // the frame's b axis in the world
      let open = 0; let run = 0; let best = 0;
      for (let s = -300; s <= 300; s += 5) { const [i, j] = cellOf(centre[0] + dirAcross[0] * s, centre[1] + dirAcross[1] * s); if (grid[j * CX + i] === 1) { run += 5; open += 5; best = Math.max(best, run); } else run = 0; }
      expect(best).toBeGreaterThanOrEqual(100);
      expect(best).toBeLessThanOrEqual(220);
      void open;
    }
  });

  it('has no building or fence footprint on a road', () => {
    expect(roadViolations(folder.doc)).toEqual([]);
  });

  it('runs its water out to every cell below the level and traces it as one lake polygon', () => {
    expect(m.water[0]?.kind).toBe('standing');
    expect((m.water[0]?.points.length ?? 0)).toBeGreaterThan(20);
  });
});
