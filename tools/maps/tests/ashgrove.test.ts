// Ashgrove Interchange, the fifth hero map (map 05, the third with four players): the build script's output compiles and passes the analyser on the 2050 ruleset, is symmetric under quarter turns and
// deterministic, each base sits inside a raised bypass with three underpass mouths that seals when they are shut, the motorway tops are open ground reached by on-ramps (the ring banks stay walls) with their overpass decks above the open ground under them, and all four
// bases (and the four infields under the central overpass) can reach each other on the ground.
import { describe, expect, it } from 'vitest';
import { MAP_DECAL_KIND_IDS, MAX_MAP_DECALS, MAX_MAP_DECOR } from '../../../packages/packs/src';
import { analyze, compile, pocketBarFailures, sourceHashOf } from '../../../packages/mapkit/src';
import { createPathProbe, createSim, fromMapPack, spawnMapObjects } from '../../../packages/sim/src';
import type { SimObject } from '../../../packages/sim/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { u2050Content, u2050Host, u2050Parts } from '../../../packages/mapkit/cli/u2050Host';
import { checkCoreMap, readCoreFolder, readCoreIndex } from '../../../packages/mapkit/cli/coreMaps';
import { markDecks } from '../../../packages/mapkit/src/analyze/fields';
import { cannonReaches, freeGroundRoute, neighbourPairs } from '../../../packages/mapkit/src/analyze/objectives';
import { roadViolations, type Pt } from '../hero/kit';
import { ARM_UNDERPASS, BASE_H, BILLBOARDS, INFIELD, LANDMARKS, LOOP_UNDERPASS, MOUTHS_PER_BASE, PLACEHOLDERS, SIZE, SPOTS, START_POSITIONS, buildAshgrove, mouthGates, rotK } from '../hero/ashgrove';

const m = buildAshgrove();
const folder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
const SX = m.sx;
const CX = SX - 1;
const BORDER = 30;
const key = (t: string, p: readonly number[]): string => `${t}@${(Math.round(p[0] as number * 10) / 10).toFixed(1)},${(Math.round(p[1] as number * 10) / 10).toFixed(1)}`;

describe('Ashgrove source', () => {
  it('is four starts, one per corner, on a 4800 square with three mouths per base', () => {
    expect(folder.doc.players.length).toBe(4);
    expect(folder.doc.players.map((p) => p.start)).toEqual(START_POSITIONS.map((p) => [Math.round(p[0]), Math.round(p[1])]));
    expect(START_POSITIONS.map((p) => p.map(Math.round).join(',')).sort()).toEqual(['4000,4000', '4000,800', '800,4000', '800,800']);
    expect(SX).toBe(SIZE / 10 + 1 + 2 * BORDER);
    expect(MOUTHS_PER_BASE).toBe(3);
    expect(mouthGates().length).toBe(3);
  });

  it('is dressed within the budgets: at most 2000 objects, decals in the catalogue and under the caps, every one inside the map', () => {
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
    const again = buildAshgrove().toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
    const hash = await sourceHashOf(again);
    expect(hash).toBe(await sourceHashOf(folder));
    expect(hash).toBe(await sourceHashOf(await readCoreFolder('ashgrove')));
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

  it('is symmetric in its objects, bridges and decor: every one has the same template at each of its quarter-turn images (the capturable structures stand as half-turn pairs, objectivesCore4p.test.ts)', () => {
    const objs = new Set(folder.doc.objects.map((o) => key(o.template, o.pos)));
    expect(objs.size).toBe(folder.doc.objects.length);
    let missing = 0;
    for (const o of folder.doc.objects.filter((x) => !x.template.startsWith('u2050.obj.'))) for (const k of [1, 2, 3]) if (!objs.has(key(o.template, rotK(o.pos as [number, number], k)))) missing++;
    expect(missing).toBe(0);
    const decor = new Map((folder.doc.decor ?? []).map((d) => [key(d.template, d.pos), d.scale]));
    let dm = 0;
    for (const d of folder.doc.decor ?? []) for (const k of [1, 2, 3]) if (decor.get(key(d.template, rotK(d.pos as [number, number], k))) !== d.scale) dm++;
    expect(dm).toBe(0);
    const decks = new Set((folder.doc.bridges ?? []).map((b) => `${key('b', b.from)}>${key('b', b.to)}`));
    let bm = 0;
    for (const b of folder.doc.bridges ?? []) for (const k of [1, 2, 3]) if (!decks.has(`${key('b', rotK(b.from as [number, number], k))}>${key('b', rotK(b.to as [number, number], k))}`) && !decks.has(`${key('b', rotK(b.to as [number, number], k))}>${key('b', rotK(b.from as [number, number], k))}`)) bm++;
    expect(bm).toBe(0);
  });

  it('has four home supply-dock pairs, a shared dock in each infield, and no building or fence footprint on a road', () => {
    const docks = folder.doc.objects.filter((o) => o.template === 'u2050.SupplyDock');
    expect(docks.length).toBe(12);
    expect(docks.filter((d) => Math.hypot(d.pos[0] - INFIELD[0], d.pos[1] - INFIELD[1]) < 300).length).toBe(1);
    expect(roadViolations(folder.doc)).toEqual([]);
  });

  it('keeps the fixed camera spots on the map and names every landmark placeholder it stands in', () => {
    expect(SPOTS.length).toBeGreaterThanOrEqual(7);
    for (const s of SPOTS) { expect(s.at[0]).toBeGreaterThan(0); expect(s.at[0]).toBeLessThan(SIZE); expect(s.at[1]).toBeGreaterThan(0); expect(s.at[1]).toBeLessThan(SIZE); }
    const names = new Set(folder.doc.objects.map((o) => (o.name ?? '').replace(/\.\d+$/, '')));
    expect(PLACEHOLDERS).toEqual([]); // the billboard is built (map-props-art.md 4.7)
    expect([...names].filter((n) => n.startsWith('placeholder.'))).toEqual([]);
    // the overpass section is the bridge kit's decks, flagged `overpass` for the analyser's deck rule
    const decks = (folder.doc.bridges ?? []).filter((b) => b.overpass === true);
    expect(decks.length).toBeGreaterThanOrEqual(16);
    expect((folder.doc.bridges ?? []).every((b) => b.overpass === true)).toBe(true);
  });

  it('stands a billboard by the motorway in each quarter, its picture (+Z, the object\'s angle) to the road, as quarter-turn images (map-props-art.md 4.7)', () => {
    for (const l of LANDMARKS) {
      const at = folder.doc.objects.filter((o) => o.template === l.template);
      expect(at.length, l.name).toBe(l.count);
      for (const o of at) expect((o.name ?? '').replace(/\.\d+$/, ''), l.name).toBe(l.name);
      for (const o of at) for (let k = 1; k < 4; k++) { const q = rotK(o.pos as Pt, k); expect(at.some((x) => Math.hypot(x.pos[0] - q[0], x.pos[1] - q[1]) < 0.2), `${l.name} turn ${k}`).toBe(true); }
    }
    expect(LANDMARKS.map((l) => l.template)).toEqual(['u2050.prop.Billboard']);
    // P1's first board faces the way its sketch entry says
    const want = Math.atan2(-BILLBOARDS[0]!.face[1], BILLBOARDS[0]!.face[0]);
    const first = folder.doc.objects.find((o) => o.name === 'billboard.1')!;
    expect(Math.abs(Math.atan2(Math.sin(first.angle - want), Math.cos(first.angle - want)))).toBeLessThan(0.01);
  });

  it('stands the motel in each suburb, on the north side of its lot with its front to the lot, and keeps the truck stop (a gas station and a warehouse) in each', () => {
    const motels = folder.doc.objects.filter((o) => o.template === 'u2050.prop.Motel' || o.template === 'u2050.garrison.Motel'); // a garrison variant (objectives) is the same building
    expect(motels.length).toBe(4);
    // P1's motel: its office front (+Z, along its angle) points down the sketch page, at the lot
    const p1 = motels.find((o) => o.pos[0] < SIZE / 2 && o.pos[1] < SIZE / 2) as (typeof motels)[number];
    expect(p1).toBeDefined();
    expect(Math.sin(p1.angle)).toBeLessThan(-0.99);
    for (const t of ['GasStation', 'CivWarehouse']) expect(folder.doc.objects.filter((o) => o.template === `u2050.prop.${t}` || o.template === `u2050.garrison.${t}`).length, t).toBeGreaterThanOrEqual(4);
  });

  it('carries an overpass deck over every opening in a bank: 8 over the arms, 4 over the loops, 12 over the bypass mouths, 4 crossing strips at the centre', () => {
    expect((folder.doc.bridges ?? []).length).toBe(8 + 4 + 12 + 4);
    expect((folder.doc.bridges ?? []).every((b) => b.template === 'u2050.bridge.Span')).toBe(true);
  });
});

describe('Ashgrove on the 2050 ruleset', () => {
  it('compiles and the analyser reports no errors and only its recorded warnings; its recorded pocket bars hold', async () => {
    const palette = loadPalette('u2050');
    const c = await compile(folder, { palette });
    const row = readCoreIndex().maps['ashgrove'];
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

  it('seals every pocket when its three mouths are shut, keeps the rings walls, and joins all four bases and infields on the ground', async () => {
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
    expect(reached).toBeGreaterThan(4 * 2000); // roomy: a real pocket, not a sliver

    // with the mouths open, every start walks to every other start, and to each infield and the middle
    START_POSITIONS.forEach((start, s) => {
      const seen = fill(start, []);
      for (const [t, other] of START_POSITIONS.entries()) expect(seen[idx(other[0], other[1])], `start ${s + 1} reaches start ${t + 1}`).toBe(1);
      for (let k = 0; k < 4; k++) { const f = rotK(INFIELD, k); expect(seen[idx(f[0], f[1])], `start ${s + 1} reaches infield ${k + 1}`).toBe(1); }
      expect(seen[idx(SIZE / 2, SIZE / 2)], `start ${s + 1} reaches the middle`).toBe(1);
    });

    // the bypass rings stay walls: no raised cell a start can walk to lies within 800 of any base (the motorways are far off; their tops are open ground, see the next test)
    const all = fill(START_POSITIONS[0] as number[], []);
    let nearRing = 0; let tops = 0;
    for (let i = 0; i < n; i++) if (all[i] === 1) {
      const p = centres[i]!;
      if (m.heightAt(p.x, p.y) > BASE_H + 6) { tops++; if (START_POSITIONS.some((s) => Math.hypot(p.x - s[0], p.y - s[1]) < 800)) nearRing++; }
    }
    expect(nearRing).toBe(0);
    expect(tops).toBeGreaterThan(8000);
    // the underpasses are open: the ground under each deck is clear, and the route from one start to its neighbour goes through the arm's underpass
    for (const u of [ARM_UNDERPASS, LOOP_UNDERPASS]) expect(probe.isClear(u[0], u[1]), `underpass ${u.join(',')}`).toBe(true);
    const nb = probe.search({ x: START_POSITIONS[0]![0], y: START_POSITIONS[0]![1] }, { x: START_POSITIONS[1]![0], y: START_POSITIONS[1]![1] });
    expect(nb.status).toBe('found');
    // the search returns cell centres (a staircase): measure the route by chords of ten cells
    const route = (pts: readonly { x: number; y: number }[]): number => { let l = 0; for (let i = 10; i < pts.length + 9; i += 10) { const j = Math.min(i, pts.length - 1); const o = pts[j - (i < pts.length ? 10 : (pts.length - 1) % 10)] as { x: number; y: number }; l += Math.hypot((pts[j] as { x: number }).x - o.x, (pts[j] as { y: number }).y - o.y); } return l; };
    expect(route(nb.points)).toBeGreaterThan(3000); expect(route(nb.points)).toBeLessThan(3800);
    const opp = probe.search({ x: START_POSITIONS[0]![0], y: START_POSITIONS[0]![1] }, { x: START_POSITIONS[2]![0], y: START_POSITIONS[2]![1] });
    expect(opp.status).toBe('found');
    expect(route(opp.points)).toBeGreaterThan(4300); expect(route(opp.points)).toBeLessThan(5000);
  }, 120_000);

  it('lets ground units drive onto the motorways: up an on-ramp from a suburb, along the top, over the underpass and the central crossing, and up from the infield onto the loop', async () => {
    const c = await compile(folder, { palette: loadPalette('u2050') });
    const probe = createPathProbe(fromMapPack({ map: c.map, heights: c.heights, cliffs: c.cliffs, ...(c.roads === undefined ? {} : { roads: c.roads }) }));
    const W = (x: number, y: number): { x: number; y: number } => ({ x, y: SIZE - y }); // a sketch point as a world point
    const top = (x: number, y: number): { x: number; y: number } => W(x, y);
    // the top of the south arm just north of the ramp, and a sketch spot in the suburb below the ramp's foot
    const suburb = W(2100, 3830); const onArm = top(2400, 3300);
    expect(probe.isClear(onArm.x, onArm.y), 'the south arm top is open ground').toBe(true);
    expect(m.heightAt(onArm.x, onArm.y)).toBeGreaterThan(BASE_H + 14);
    const up = probe.search(suburb, onArm);
    expect(up.status).toBe('found');
    // the whole climb is by the ramp: the route's first stretch at the arm's height is near the ramp's head, not at the arm's end
    expect(Math.min(...up.points.filter((p) => m.heightAt(p.x, p.y) > BASE_H + 14).map((p) => Math.hypot(p.x - 2330, p.y - (SIZE - 3420))))).toBeLessThan(120);
    // along the top, over the south underpass's deck, to the far reach of the arm, which only the deck joins to the rest
    const far = top(2400, 4500);
    expect(probe.isClear(far.x, far.y)).toBe(true);
    const over = probe.search(onArm, far);
    expect(over.status).toBe('found');
    expect(over.points.every((p) => Math.abs(p.x - 2400) < 130)).toBe(true); // it never leaves the carriageway
    // the central crossing: from the south arm to the north arm in a near straight line, which only the deck over the plaza allows
    const north = top(2400, 1500);
    const cross = probe.search(onArm, north);
    expect(cross.status).toBe('found');
    expect(cross.length).toBeLessThan(1.1 * 10 * (3300 - 1500));
    expect(cross.points.filter((p) => Math.abs(p.y - SIZE / 2) < 250).every((p) => Math.abs(p.x - 2400) < 130)).toBe(true);
    // the west arm too (the mirror ramp), and the loop from the infield
    const westTop = W(1500, 2400);
    expect(probe.search(W(1000, 2570), westTop).status).toBe('found');
    const infield = W(1950, 2960); const loopTop = W(1950 + 350 * Math.cos(Math.PI * 0.25), 2850 + 350 * Math.sin(Math.PI * 0.25));
    expect(probe.isClear(loopTop.x, loopTop.y)).toBe(true);
    expect(probe.search(infield, loopTop).status).toBe('found');
    // and the arm's top is not a way into a pocket: the ring's top is shut, and so is the slope beside a ramp
    for (let k = 0; k < 4; k++) {
      const rt = rotK([800, SIZE - 3350], k); // the ring's crest north of P1 (sketch (800, 3350))
      expect(probe.isClear(rt[0], rt[1]), `ring crest ${k + 1}`).toBe(false);
    }
  }, 120_000);
});

describe('Ashgrove armed objectives', () => {
  const measured = () => checkCoreMap('ashgrove', readCoreIndex().maps['ashgrove']);
  let result: ReturnType<typeof measured> | undefined;
  const map = () => result ??= measured();

  it('covers each neighbouring key route with its tower or cannon without worsening role fairness', async () => {
    const { report } = await map();
    const objectives = report.objectives!;
    expect(objectives.counts).toEqual({ cannon: 2, droneTower: 2, factory: 2, solar: 2 });
    expect(objectives.spread).toEqual({ cannon: 0, droneTower: 0, factory: 0, solar: 0 });
    for (const [role, pos, pair, minimum] of [
      ['droneTower', [928, 2400], [1, 2], 300],
      ['droneTower', [3872, 2400], [3, 4], 300],
      ['cannon', [2400, 943], [1, 4], 600],
      ['cannon', [2400, 3857], [2, 3], 600],
    ] as const) {
      const instance = objectives.instances.find((i) => i.role === role && i.pos[0] === pos[0] && i.pos[1] === pos[1]);
      const coverage = instance?.routeCoverage?.find((r) => r.from === pair[0] && r.to === pair[1])?.coverage;
      expect(coverage ?? 0, `${role} at ${pos}, starts ${pair}`).toBeGreaterThanOrEqual(minimum);
    }
  }, 120_000);

  it('keeps all four corridor widths for each pair and leaves a cannon-free detour', async () => {
    const { compiled, report } = await map();
    const palette = loadPalette('u2050');
    const source = fromMapPack(compiled.mapInput());
    const probe = createPathProbe(source);
    markDecks(probe, source.bridges ?? []);
    const blockers = cannonReaches(report.objectives!, palette.objectiveRules);
    expect(blockers).toHaveLength(2);
    const starts = compiled.map.startPositions;
    const pairs = neighbourPairs(starts);
    expect(pairs).toHaveLength(4);
    for (const [from, to] of pairs) {
      const widths = report.perStart[from]?.routes.find((r) => r.to === to + 1)?.narrowest ?? [];
      expect(widths, `starts ${from + 1}–${to + 1}`).toHaveLength(4);
      for (const [n, baseline] of [55 / 3, 41 / 3, 25 / 3, 19 / 3].entries()) expect(widths[n]).toBeGreaterThanOrEqual(baseline);
      expect(freeGroundRoute(probe, starts[from]!, starts[to]!, blockers), `starts ${from + 1}–${to + 1}`).toBe(true);
    }
  }, 120_000);
});

// The war factory stands on the south and north arms' dead ends (O4e, redrawn at 1.6 times: 54 x 50 half extents). The arm's drivable top is 168 across, 140 of it clear ground to the path grid; the
// footprint leaves the rest to either side of it. Not by the ground alone: in the headless sim, with the map's own objects standing, the largest ground vehicles of the 2050 game go from a
// neighbouring base, past the factory, to the end of the arm and back out, and what a captured factory releases drives out of the arm too.
describe('Ashgrove war factory arm', () => {
  async function arm(): Promise<{ world: import('../../../packages/sim/src').World; factory: SimObject; clear: (x: number, y: number) => boolean; spot: (p: readonly [number, number]) => { x: number; y: number } }> {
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
    // the unheld cannon and drone towers shoot at everything in range (that is their job: the squads below would be shot dead on the arm); this is about the ground, so they stand down
    for (const o of world.objects()) if (/^u2050\.obj\.(MisfireCannon|DroneTower)$/.test(o.template.id)) world.destroy(o.id);
    run(world, 2);
    const factory = world.objects().find((o) => o.template.id === 'u2050.obj.WarFactory' && o.pos.y < SIZE / 2)!;
    // the nearest clear ground to a point (a base's yard, a spot on the arm)
    const spot = (p: readonly [number, number]): { x: number; y: number } => {
      for (let r = 0; r < 200; r += 10) for (let a = 0; a < 8; a++) { const q = { x: (p[0] as number) + r * Math.cos((a * Math.PI) / 4), y: (p[1] as number) + r * Math.sin((a * Math.PI) / 4) }; if (probe.isClear(q.x, q.y)) return q; }
      throw new Error(`no clear ground near ${p.join(', ')}`);
    };
    return { world, factory, clear: (x, y) => probe.isClear(x, y), spot };
  }
  const run = (world: import('../../../packages/sim/src').World, n: number): void => { for (let i = 0; i < n; i++) world.step(); };
  /** Steps until every object is within `reach` of `to` (or `max` ticks); returns the ticks it took, or -1. */
  function until(world: import('../../../packages/sim/src').World, objs: readonly SimObject[], to: { x: number; y: number }, reach: number, max: number): number {
    for (let t = 0; t < max; t += 50) {
      run(world, 50);
      if (objs.every((o) => Math.hypot(o.pos.x - to.x, o.pos.y - to.y) <= reach)) return t + 50;
    }
    return -1;
  }
  const mk = (world: import('../../../packages/sim/src').World, template: string, owner: number, at: { x: number; y: number }): SimObject => { const o = world.create(template, owner, { x: at.x, y: at.y, z: 0 }, 0); world.buildComplete(o); return o; };

  it('leaves clear ground to both sides of the footprint, as wide as the narrowest of the largest ground vehicles', async () => {
    const { factory, clear } = await arm();
    const front = (factory.template.geometry as { majorRadius: number; minorRadius: number }); // along the arm (the heading is along it), across it
    expect(front.minorRadius).toBeLessThanOrEqual(50);
    // walk out from the footprint's side, across the arm, along the factory's line and a short way either side of it: the clear ground until the bank
    const gap = (side: number): number => {
      let worst = Infinity;
      for (const dy of [-front.majorRadius, -30, 0, 30, front.majorRadius]) {
        let d = front.minorRadius;
        while (clear(factory.pos.x + side * (d + 1), factory.pos.y + dy)) d++;
        worst = Math.min(worst, d - front.minorRadius);
      }
      return worst;
    };
    const left = gap(-1); const right = gap(1);
    // measured on the committed map: 20 to the left and 19 to the right (the arm's clear ground is 140 across against the footprint's 100); a Pyre is 20 wide and an Anvil 28, and both pass in the sim
    // below by the pathfinder's centre line, the Anvil's sides overhanging the footprint and the bank by a few units
    expect(left).toBeGreaterThanOrEqual(12);
    expect(right).toBeGreaterThanOrEqual(12);
  }, 300_000);

  it('four of the largest ground vehicles drive from a neighbouring base past the factory to the end of the arm and back out, none stuck', async () => {
    const { world, factory, spot } = await arm();
    const yard = spot([START_POSITIONS[0]![0] + 160, START_POSITIONS[0]![1]]);
    const end = spot([2400, 300]);
    // the Pyre is the longest vehicle (64) and the Anvil the widest (28): two of each
    const squad = ['u2050.Anvil', 'u2050.Pyre', 'u2050.Anvil', 'u2050.Pyre'].map((t, i) => mk(world, t, 1, spot([yard.x + (i % 2) * 40, yard.y + Math.floor(i / 2) * 40])));
    world.enqueue({ type: 'move', player: 1, objects: squad.map((o) => o.id), to: end });
    const there = until(world, squad, end, 110, 9000);
    expect(there, `the squad reached the end of the arm (${squad.map((o) => `${o.template.id}@${o.pos.x.toFixed(0)},${o.pos.y.toFixed(0)}`).join(' ')})`).toBeGreaterThan(0);
    // they went by the factory: it is still there, and the route between the bases and the end of the arm passes it (the arm has no other way)
    expect(factory.owner).toBe(0);
    world.enqueue({ type: 'move', player: 1, objects: squad.map((o) => o.id), to: yard });
    const back = until(world, squad, yard, 110, 9000);
    expect(back, `the squad came back out (${squad.map((o) => `${o.template.id}@${o.pos.x.toFixed(0)},${o.pos.y.toFixed(0)}`).join(' ')})`).toBeGreaterThan(0);
  }, 600_000);

  it('the units released by the captured factory, vehicles among them, leave the arm, none stuck', async () => {
    const { world, factory, spot } = await arm();
    const yard = spot([START_POSITIONS[0]![0] + 160, START_POSITIONS[0]![1]]);
    const released: SimObject[] = [];
    // Argent's Dart, then (a new holder, a new clock) Fray's Razor: each leaves by the factory's door and drives off the arm to the base. The soldiers of each group go too.
    for (const [owner, vehicle] of [[1, 'Dart'], [3, 'Razor']] as const) {
      world.changeOwner(factory, owner, 'capture');
      run(world, 1801);
      const made = world.objects().filter((o) => o.producer === factory.id && !released.includes(o));
      expect(made.some((o) => o.template.id === `u2050.${vehicle}`), `${vehicle} released`).toBe(true);
      released.push(...made);
      world.enqueue({ type: 'move', player: owner, objects: made.map((o) => o.id), to: yard });
    }
    const out = until(world, released, yard, 160, 12000);
    expect(out, `every unit the factory released left the arm (${released.map((o) => `${o.template.id}@${o.pos.x.toFixed(0)},${o.pos.y.toFixed(0)}`).join(' ')})`).toBeGreaterThan(0);
  }, 600_000);
});
