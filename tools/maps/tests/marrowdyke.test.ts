// Marrowdyke, the fourth hero map (map 04, the second with four players): the build script's output compiles and passes the analyser on the 2050 ruleset, is symmetric under quarter turns and
// deterministic, each base sits in a pocket of salt pans with four dyke mouths that seals when they are shut, all four bases can reach each other on the ground, and the sea runs to the map edge.
import { describe, expect, it } from 'vitest';
import { MAP_DECAL_KIND_IDS, MAX_MAP_DECALS, MAX_MAP_DECOR } from '../../../packages/packs/src';
import { analyze, compile, pocketBarFailures, sourceHashOf } from '../../../packages/mapkit/src';
import { createPathProbe, createSim, fromMapPack, spawnMapObjects } from '../../../packages/sim/src';
import type { SimObject } from '../../../packages/sim/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { u2050Content, u2050Host, u2050Parts } from '../../../packages/mapkit/cli/u2050Host';
import { readCoreIndex } from '../../../packages/mapkit/cli/coreMaps';
import { roadViolations } from '../hero/kit';
import { ISLE_CAUSEWAY, LANDMARKS, MOUTHS_PER_BASE, PIER_ENDS, SIZE, SPOTS, START_POSITIONS, SWING_BRIDGES, WATER_LEVEL, buildMarrowdyke, mouthGates, rotK } from '../hero/marrowdyke';

const m = buildMarrowdyke();
const folder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
const SX = m.sx;
const CX = SX - 1;
const BORDER = 30;
const key = (t: string, p: readonly number[]): string => `${t}@${(Math.round(p[0] as number * 10) / 10).toFixed(1)},${(Math.round(p[1] as number * 10) / 10).toFixed(1)}`;

describe('Marrowdyke source', () => {
  it('is four starts, one per corner, on a 4800 square with four mouths per base', () => {
    expect(folder.doc.players.length).toBe(4);
    expect(folder.doc.players.map((p) => p.start)).toEqual(START_POSITIONS.map((p) => [Math.round(p[0]), Math.round(p[1])]));
    expect(START_POSITIONS.map((p) => p.map(Math.round).join(',')).sort()).toEqual(['4000,4000', '4000,800', '800,4000', '800,800']);
    expect(SX).toBe(SIZE / 10 + 1 + 2 * BORDER);
    expect(MOUTHS_PER_BASE).toBe(4);
    expect(mouthGates().length).toBe(4);
  });

  it('is dressed within the budgets: at most 2000 objects, decals in the catalogue and under the caps, every one inside the map', () => {
    const decals = folder.doc.decals ?? [];
    expect(folder.doc.objects.length).toBeGreaterThan(500);
    expect(folder.doc.objects.length).toBeLessThanOrEqual(2000);
    expect(decals.length).toBeLessThanOrEqual(MAX_MAP_DECALS);
    for (const d of decals) {
      expect(MAP_DECAL_KIND_IDS.has(d.kind)).toBe(true);
      for (const [x, y] of 'points' in d ? d.points : [d.pos]) { expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(SIZE); expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(SIZE); }
    }
    expect((folder.doc.decor ?? []).length).toBeGreaterThan(1000);
    expect((folder.doc.decor ?? []).length).toBeLessThanOrEqual(MAX_MAP_DECOR);
  });

  it('builds the same bytes twice', async () => {
    const again = buildMarrowdyke().toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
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

  it('is symmetric in its objects and decor: every one has the same template at each of its quarter-turn images (the capturable structures stand as half-turn pairs, objectivesCore4p.test.ts)', () => {
    const objs = new Set(folder.doc.objects.map((o) => key(o.template, o.pos)));
    expect(objs.size).toBe(folder.doc.objects.length);
    let missing = 0;
    for (const o of folder.doc.objects.filter((x) => !x.template.startsWith('u2050.obj.'))) for (const k of [1, 2, 3]) if (!objs.has(key(o.template, rotK(o.pos as [number, number], k)))) missing++;
    expect(missing).toBe(0);
    const decor = new Map((folder.doc.decor ?? []).map((d) => [key(d.template, d.pos), d.scale]));
    let dm = 0;
    for (const d of folder.doc.decor ?? []) for (const k of [1, 2, 3]) if (decor.get(key(d.template, rotK(d.pos as [number, number], k))) !== d.scale) dm++;
    expect(dm).toBe(0);
  });

  it('has four home supply-dock pairs and no building or fence footprint on a road', () => {
    expect(folder.doc.objects.filter((o) => o.template === 'u2050.SupplyDock').length).toBeGreaterThanOrEqual(8);
    expect(roadViolations(folder.doc)).toEqual([]);
  });

  it('keeps the fixed camera spots on the map and stands every landmark it names, as the template it names, in every quarter', () => {
    expect(SPOTS.length).toBeGreaterThanOrEqual(7);
    for (const s of SPOTS) { expect(s.at[0]).toBeGreaterThan(0); expect(s.at[0]).toBeLessThan(SIZE); expect(s.at[1]).toBeGreaterThan(0); expect(s.at[1]).toBeLessThan(SIZE); }
    expect(LANDMARKS.map((l) => l.name).sort()).toEqual(['landmark.drying-shed', 'landmark.fishing-boat', 'landmark.gantry-crane', 'landmark.lighthouse', 'landmark.pumping-mill', 'landmark.warehouse-pier']);
    for (const l of LANDMARKS) {
      const at = folder.doc.objects.filter((o) => (o.name ?? '').replace(/\.\d+$/, '') === l.name);
      expect(at.length, l.name).toBe(l.count);
      for (const o of at) expect([`u2050.prop.${l.template}`, `u2050.garrison.${l.template}`], l.name).toContain(o.template); // a garrison variant (objectives) is the same building
    }
    // the three new models stand only as landmarks
    expect(folder.doc.objects.filter((o) => ['GantryCrane', 'Lighthouse', 'FishingBoat'].some((n) => o.template === `u2050.prop.${n}`)).length).toBe(20);
  });

  it('carries one swing bridge over each channel: eight decks, each a bridge span between two banks', () => {
    expect(SWING_BRIDGES.length).toBe(2);
    expect((folder.doc.bridges ?? []).length).toBe(8);
  });
});

describe('Marrowdyke on the 2050 ruleset', () => {
  it('compiles and the analyser reports no errors and only its recorded warnings; its recorded pocket bars hold', async () => {
    const palette = loadPalette('u2050');
    const c = await compile(folder, { palette });
    const row = readCoreIndex().maps['marrowdyke'];
    expect(row?.pocket).toBeDefined();
    expect(row?.symmetry).toBe('c4');
    expect(row?.pocket?.bars.mouths).toEqual([4, 4]);
    const r = analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: c.look.textures.length, roads: c.roads }, { palette, symmetry: { symmetry: 'rotate', players: 4, group: 'c4' }, host: u2050Host(), pocket: { farRadius: row!.pocket!.farRadius } });
    expect(r.errors).toEqual([]);
    expect(r.warnings.map((w) => w.code).sort()).toEqual([...(row?.warnings ?? [])].sort());
    expect(r.perStart.length).toBe(4);
    expect(r.perStart.map((p) => p.baseArea).every((n) => n >= 10)).toBe(true);
    expect(r.symmetryResidual).toBeLessThan(0.001);
    expect(r.perStart.flatMap((p, i) => pocketBarFailures(p.pocket, row!.pocket!.bars, `start ${i + 1}`))).toEqual([]);
    const lanes = c.map.waypoints.map((w) => w.labels[0]);
    for (const label of ['Center1', 'Flank1']) expect(lanes).toContain(label);
  }, 120_000);

  it('seals every pocket when its four mouths are shut, joins all four bases on the ground, and the sea runs to the map edge', async () => {
    const c = await compile(folder, { palette: loadPalette('u2050') });
    const probe = createPathProbe(fromMapPack({ map: c.map, heights: c.heights, cliffs: c.cliffs, ...(c.roads === undefined ? {} : { roads: c.roads }) }));
    const g = probe.grid; const n = g.cols * g.rows;
    const centres = Array.from({ length: n }, (_, i) => probe.centerOf(i));
    const idx = (x: number, y: number): number => g.index(g.cellX(x), g.cellY(y));
    const gates = mouthGates();
    const mouthAt = (s: number): [number, number][] => gates.map((q) => rotK(q.centre, s) as [number, number]);
    let leaked = 0; let reached = 0;
    START_POSITIONS.forEach((start, s) => {
      const shut = mouthAt(s);
      const seen = new Uint8Array(n); const q = [idx(start[0], start[1])]; seen[q[0]!] = 1;
      for (let h = 0; h < q.length; h++) {
        const cur = q[h]!; const x = cur % g.cols; const y = (cur - x) / g.cols;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = x + dx; const ny = y + dy; if (nx < 0 || ny < 0 || nx >= g.cols || ny >= g.rows) continue;
          const ni = ny * g.cols + nx; const p = centres[ni]!;
          if (seen[ni] === 1 || !probe.isClear(p.x, p.y) || shut.some((c2) => Math.hypot(p.x - c2[0], p.y - c2[1]) < 130)) continue;
          seen[ni] = 1; q.push(ni);
          if (Math.hypot(p.x - start[0], p.y - start[1]) > 1100) leaked++;
        }
      }
      reached += q.length;
    });
    expect(leaked).toBe(0);
    expect(reached).toBeGreaterThan(4 * 2000); // roomy: a real pocket, not a sliver

    // with the mouths open, every start walks to every other start: the dykes and the eight crossings join the four quarters
    START_POSITIONS.forEach((start, s) => {
      const seen = new Uint8Array(n); const q = [idx(start[0], start[1])]; seen[q[0]!] = 1;
      for (let h = 0; h < q.length; h++) {
        const cur = q[h]!; const x = cur % g.cols; const y = (cur - x) / g.cols;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = x + dx; const ny = y + dy; if (nx < 0 || ny < 0 || nx >= g.cols || ny >= g.rows) continue;
          const ni = ny * g.cols + nx; const p = centres[ni]!;
          if (seen[ni] === 1 || !probe.isClear(p.x, p.y)) continue;
          seen[ni] = 1; q.push(ni);
        }
      }
      for (const [t, other] of START_POSITIONS.entries()) expect(seen[idx(other[0], other[1])], `start ${s + 1} reaches start ${t + 1}`).toBe(1);
    });

    // water runs to the edge: the outer ring of height samples is all below the water level, except where a base's own shore meets it
    const lim = Math.round(WATER_LEVEL * (256 / 0.625));
    let dry = 0;
    for (let i = 0; i < SX; i++) for (const [a, b] of [[i, 0], [i, SX - 1], [0, i], [SX - 1, i]] as const) if ((folder.height[b * SX + a] as number) >= lim) dry++;
    expect(dry).toBeLessThan(SX * 4 * 0.5);
    expect(folder.doc.water?.length ?? 0).toBeGreaterThan(0);
  }, 120_000);
});

describe('Marrowdyke war factory island', () => {
  it('holds the factory and a cell beyond it on its pad, with the door to the causeway and the box clear of the causeway road', async () => {
    const c = await compile(folder, { palette: loadPalette('u2050') });
    const probe = createPathProbe(fromMapPack(c.mapInput()));
    const f = folder.doc.objects.filter((o) => /WarFactory/.test(o.template)).find((o) => (o.pos as number[])[1]! < SIZE / 2)!;
    const [fx, fy] = f.pos as [number, number];
    // the box is 54 along the heading and 50 across (the heading is turned a quarter, so it is long along the island), and a cell (10) beyond it: corners and edge middles all on clear ground
    const ang = f.angle ?? 0;
    const ca = Math.cos(ang); const sa = Math.sin(ang);
    const pts: [number, number][] = [];
    for (const [u, v] of [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1], [0, 0]] as const) pts.push([fx + u * 64 * ca - v * 60 * sa, fy + u * 64 * sa + v * 60 * ca]);
    expect(pts.filter(([x, y]) => !probe.isClear(x, y))).toEqual([]);
    // the door faces the causeway: the heading points toward the causeway line, and the front edge stands clear of the causeway's near edge
    const cwY = ISLE_CAUSEWAY[0][1];
    expect(Math.sign(Math.sin(ang))).toBe(Math.sign(cwY - fy));
    expect(Math.abs(cwY - fy) - 54).toBeGreaterThan(52);
  }, 120_000);

  it('the units the captured factory releases leave the island by the causeway or the harbour pier and reach a base', async () => {
    const c = await compile(folder, { palette: loadPalette('u2050') });
    const src = fromMapPack(c.mapInput());
    const probe = createPathProbe(src);
    const content = u2050Content();
    const parts = u2050Parts(src, content);
    const players = [
      { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 0 }, { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 0 },
      { index: 3, faction: 'u2050.FactionFray', color: 3, money: 0 }, { index: 4, faction: 'u2050.FactionNullDirective', color: 4, money: 0 },
    ];
    const world = createSim({ seed: 1, content: parts.content ?? content, map: src, players, factories: parts.factories, services: parts.services, debugCommands: true });
    parts.bind?.(world);
    spawnMapObjects(world, src);
    // the unheld cannon and drone towers shoot at everything in range; this is about the ground
    for (const o of world.objects()) if (/^u2050\.obj\.(MisfireCannon|DroneTower)$/.test(o.template.id)) world.destroy(o.id);
    const released: SimObject[] = [];
    // The island's two authored exits, and how far along each a position stands: the causeway across the channel
    // (its outer thirds are past the island's ground toward either bank) and the harbour pier deck (the span west of
    // its island end). The factory door where the units are released is in neither corridor.
    const routeAt = (p: { x: number; y: number }, [a, b]: readonly [readonly [number, number], readonly [number, number]]): { t: number; d: number } => {
      const vx = b[0] - a[0]; const vy = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((p.x - a[0]) * vx + (p.y - a[1]) * vy) / (vx * vx + vy * vy)));
      return { t, d: Math.hypot(p.x - (a[0] + vx * t), p.y - (a[1] + vy * t)) };
    };
    const exitOf = (p: { x: number; y: number }): 'causeway' | 'pier' | null => {
      const causeway = routeAt(p, ISLE_CAUSEWAY);
      if (causeway.d <= 70 && (causeway.t <= 1 / 3 || causeway.t >= 2 / 3)) return 'causeway';
      const pier = routeAt(p, PIER_ENDS);
      if (pier.d <= 75 && pier.t <= 0.55) return 'pier';
      return null;
    };
    // every unit the factory released that actually crossed one of the two exits, from its own positions, seen every 5 ticks
    const exits = new Map<number, 'causeway' | 'pier'>();
    const step = (n: number): void => { for (let i = 0; i < n; i++) { world.step(); if (i % 5 === 0) for (const o of released) { if (exits.has(o.id)) continue; const exit = exitOf(o.pos); if (exit !== null) exits.set(o.id, exit); } } };
    step(2);
    const factory = world.objects().find((o) => o.template.id === 'u2050.obj.WarFactory' && o.pos.y < SIZE / 2)!;
    const yardAt = [START_POSITIONS[0]![0] + 160, START_POSITIONS[0]![1]] as const;
    const yard = (() => { for (let r = 0; r < 200; r += 10) for (let a = 0; a < 8; a++) { const q = { x: yardAt[0] + r * Math.cos((a * Math.PI) / 4), y: yardAt[1] + r * Math.sin((a * Math.PI) / 4) }; if (probe.isClear(q.x, q.y)) return q; } throw new Error('no clear yard'); })();
    // Argent's Dart, then (a new holder, a new clock) Fray's Razor: each group leaves by the door and is sent to base 1's yard
    for (const [owner, vehicle] of [[1, 'Dart'], [3, 'Razor']] as const) {
      world.changeOwner(factory, owner, 'capture');
      step(1801);
      const made = world.objects().filter((o) => o.producer === factory.id && !released.includes(o));
      expect(made.some((o) => o.template.id === `u2050.${vehicle}`), `${vehicle} released`).toBe(true);
      // each one stands on clear ground on the island side of the door, in neither exit corridor
      for (const o of made) expect(probe.isClear(o.pos.x, o.pos.y), `${o.template.id} released onto clear ground`).toBe(true);
      expect(made.filter((o) => exitOf(o.pos) !== null), `${vehicle} released on an exit, so a crossing sample could be the spawn`).toEqual([]);
      released.push(...made);
      world.enqueue({ type: 'move', player: owner, objects: made.map((o) => o.id), to: yard });
    }
    let arrived = -1;
    for (let t = 0; t < 14000 && arrived < 0; t += 50) {
      step(50);
      if (released.every((o) => Math.hypot(o.pos.x - yard.x, o.pos.y - yard.y) <= 160)) arrived = t + 50;
    }
    expect(arrived, `every released unit reached the base (${released.map((o) => `${o.template.id}@${o.pos.x.toFixed(0)},${o.pos.y.toFixed(0)}`).join(' ')})`).toBeGreaterThan(0);
    expect(exits.size, `every released unit crossed an authored exit (${released.map((o) => `${o.template.id}:${exits.get(o.id) ?? 'none'}`).join(', ')})`).toBe(released.length);
  }, 900_000);
});
