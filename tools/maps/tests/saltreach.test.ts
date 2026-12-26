// Saltreach, the third hero map (map 03, the first with four players): the build script's output compiles and passes the analyser on the 2050 ruleset, is symmetric under quarter turns and
// deterministic, each base sits in a pocket with two causeway mouths that seals when they are shut, and the harbour water runs to the map edge.
import { describe, expect, it } from 'vitest';
import { MAP_DECAL_KIND_IDS, MAX_MAP_DECALS, MAX_MAP_DECOR } from '../../../packages/packs/src';
import { analyze, compile, pocketBarFailures, sourceHashOf } from '../../../packages/mapkit/src';
import { createPathProbe, fromMapPack } from '../../../packages/sim/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { u2050Host } from '../../../packages/mapkit/cli/u2050Host';
import { readCoreIndex } from '../../../packages/mapkit/cli/coreMaps';
import { roadViolations } from '../hero/kit';
import { LANDMARKS, MOUTHS_PER_BASE, ISLAND_DOCKS, PIER_DOCK, SIZE, SPOTS, START_POSITIONS, SWING_BRIDGES, WATER_LEVEL, buildSaltreach, mouthGates, rotK } from '../hero/saltreach';

const m = buildSaltreach();
const folder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
const SX = m.sx;
const CX = SX - 1;
const BORDER = 30;
const key = (t: string, p: readonly number[]): string => `${t}@${(Math.round(p[0] as number * 10) / 10).toFixed(1)},${(Math.round(p[1] as number * 10) / 10).toFixed(1)}`;

describe('Saltreach source', () => {
  it('is four starts, one per corner, on a 4800 square with two mouths per base', () => {
    expect(folder.doc.players.length).toBe(4);
    expect(folder.doc.players.map((p) => p.start)).toEqual(START_POSITIONS.map((p) => [Math.round(p[0]), Math.round(p[1])]));
    expect(START_POSITIONS.map((p) => p.map(Math.round).join(',')).sort()).toEqual(['4000,4000', '4000,800', '800,4000', '800,800']);
    expect(SX).toBe(SIZE / 10 + 1 + 2 * BORDER);
    expect(MOUTHS_PER_BASE).toBe(2);
    expect(mouthGates().length).toBe(2);
  });

  it('is dressed within the budgets: at most 2000 objects, decals in the catalogue and under the caps, every one inside the map', () => {
    const decals = folder.doc.decals ?? [];
    expect(folder.doc.objects.length).toBeGreaterThan(600);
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
    const again = buildSaltreach().toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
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
    // the lighthouse stands alone on the centre: it is its own image
    const lone = folder.doc.objects.filter((o) => Math.hypot(o.pos[0] - SIZE / 2, o.pos[1] - SIZE / 2) < 1);
    let missing = 0;
    // the island dock pair and the capturable structures (two of each type: a half-turn pair on the bisectors) are the documented exceptions: only the half-turn image is required of them
    const islandDock = (o: { template: string; pos: readonly number[] }): boolean => o.template === 'u2050.SupplyDock' && ISLAND_DOCKS.some((d) => Math.abs(d[0] - (o.pos[0] as number)) < 0.2 && Math.abs(d[1] - (o.pos[1] as number)) < 0.2);
    for (const o of folder.doc.objects) for (const k of islandDock(o) || o.template.startsWith('u2050.obj.') ? [2] : [1, 2, 3]) if (!objs.has(key(o.template, rotK(o.pos as [number, number], k)))) missing++;
    expect(missing).toBe(0);
    expect(lone.length).toBeLessThanOrEqual(1);
    const decor = new Map((folder.doc.decor ?? []).map((d) => [key(d.template, d.pos), d.scale]));
    let dm = 0;
    for (const d of folder.doc.decor ?? []) for (const k of [1, 2, 3]) if (decor.get(key(d.template, rotK(d.pos as [number, number], k))) !== d.scale) dm++;
    expect(dm).toBe(0);
  });

  it('has four home supply-dock pairs and no building or fence footprint on a road', () => {
    expect(folder.doc.objects.filter((o) => o.template === 'u2050.SupplyDock').length).toBeGreaterThanOrEqual(8);
    expect(roadViolations(folder.doc)).toEqual([]);
  });

  it('puts a neutral supply dock at the harbour end of each pier, four-fold, on the deck', () => {
    const docks = folder.doc.objects.filter((o) => o.template === 'u2050.SupplyDock');
    const at = (p: readonly number[]) => docks.filter((d) => Math.abs(d.pos[0] - (p[0] as number)) < 0.2 && Math.abs(d.pos[1] - (p[1] as number)) < 0.2);
    for (let k = 0; k < 4; k++) { const hit = at(rotK(PIER_DOCK, k)); expect(hit.length, `pier dock ${k + 1}`).toBe(1); expect(hit[0]?.owner).toBe('neutral'); expect(m.heightAt(...(rotK(PIER_DOCK, k) as [number, number]))).toBeGreaterThan(WATER_LEVEL + 0.5); }
    expect(docks.length).toBe(8 + 8 + 4 + 2); // home pairs, quay pairs, piers, and the island pair
  });

  it('places the two island docks by default, neutral, flagged waterLocked, as a half-turn pair either side of the lighthouse; the analyser then passes the map, and an unflagged copy still fails', async () => {
    expect(ISLAND_DOCKS.map((d) => [Math.round(d[0]), Math.round(d[1])])).toEqual([[2310, 2400], [2490, 2400]]);
    const isIsland = (o: { template: string; pos: readonly number[] }): boolean => o.template === 'u2050.SupplyDock' && ISLAND_DOCKS.some((d) => d[0] === o.pos[0] && d[1] === o.pos[1]);
    const extra = folder.doc.objects.filter(isIsland);
    expect(extra.length).toBe(2);
    expect(extra.every((o) => o.owner === 'neutral' && o.waterLocked === true)).toBe(true);
    expect(folder.doc.objects.filter((o) => o.waterLocked === true).length).toBe(2);
    const without = buildSaltreach({ islandDocks: false });
    expect(without.objects.length).toBe(m.objects.length - 2);
    const objs = new Set(folder.doc.objects.map((o) => key(o.template, o.pos)));
    for (const d of ISLAND_DOCKS) expect(objs.has(key('u2050.SupplyDock', rotK(d, 2)))).toBe(true);
    const run = async (f: typeof folder) => {
      const c = await compile(f, { palette: loadPalette('u2050') });
      return analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: c.look.textures.length, roads: c.roads, waterLocked: c.waterLocked }, { palette: loadPalette('u2050'), symmetry: { symmetry: 'rotate', players: 4, group: 'c4' }, host: u2050Host() });
    };
    expect((await run(folder)).errors.map((e) => e.code)).toEqual([]);
    const unflagged = { ...folder, doc: { ...folder.doc, objects: folder.doc.objects.map((o) => { const { waterLocked: _w, ...rest } = o; return rest; }) } };
    expect((await run(unflagged)).errors.map((e) => e.code)).toEqual(Array(8).fill('supply-unreachable'));
  }, 240_000);

  it('lets a ground harvester walk from every start to every pier dock along the pier, and shows the island docks are out of ground reach', async () => {
    const c = await compile(folder, { palette: loadPalette('u2050') });
    const probe = createPathProbe(fromMapPack({ map: c.map, heights: c.heights, cliffs: c.cliffs, ...(c.roads === undefined ? {} : { roads: c.roads }) }));
    const pos = (p: readonly number[]) => ({ x: p[0] as number, y: p[1] as number });
    START_POSITIONS.forEach((start, i) => {
      for (let k = 0; k < 4; k++) expect(probe.reachable(pos(start), pos(rotK(PIER_DOCK, k))), `start ${i + 1} to pier dock ${k + 1}`).toBe(true);
      for (const d of ISLAND_DOCKS) expect(probe.reachable(pos(start), pos(d)), `start ${i + 1} to an island dock`).toBe(false);
    });
  }, 120_000);

  it('keeps the fixed camera spots on the map and stands every landmark it names, as the template it names, in every quarter', () => {
    expect(SPOTS.length).toBeGreaterThanOrEqual(7);
    for (const s of SPOTS) { expect(s.at[0]).toBeGreaterThan(0); expect(s.at[0]).toBeLessThan(SIZE); expect(s.at[1]).toBeGreaterThan(0); expect(s.at[1]).toBeLessThan(SIZE); }
    expect(LANDMARKS.map((l) => l.name).sort()).toEqual(['landmark.fishing-boat', 'landmark.gantry-crane', 'landmark.lighthouse', 'landmark.warehouse-pier']);
    for (const l of LANDMARKS) {
      const at = folder.doc.objects.filter((o) => (o.name ?? '').replace(/\.\d+$/, '') === l.name);
      expect(at.length, l.name).toBe(l.count);
      for (const o of at) expect([`u2050.prop.${l.template}`, `u2050.garrison.${l.template}`], l.name).toContain(o.template); // a garrison variant (objectives) is the same building
    }
    // the three new models stand only as landmarks
    expect(folder.doc.objects.filter((o) => ['GantryCrane', 'Lighthouse', 'FishingBoat'].some((n) => o.template === `u2050.prop.${n}`)).length).toBe(17);
  });

  it('carries one swing bridge over each arm: eight decks, each a bridge span between two quays', () => {
    expect(SWING_BRIDGES.length).toBe(2);
    expect((folder.doc.bridges ?? []).length).toBe(8);
  });
});

describe('Saltreach on the 2050 ruleset', () => {
  it('compiles and the analyser reports no errors and only its recorded warnings; its recorded pocket bars hold', async () => {
    const palette = loadPalette('u2050');
    const c = await compile(folder, { palette });
    const row = readCoreIndex().maps['saltreach'];
    expect(row?.pocket).toBeDefined();
    expect(row?.symmetry).toBe('c4');
    const r = analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: c.look.textures.length, roads: c.roads, waterLocked: c.waterLocked }, { palette, symmetry: { symmetry: 'rotate', players: 4, group: 'c4' }, host: u2050Host(), pocket: { farRadius: row!.pocket!.farRadius } });
    expect(r.errors).toEqual([]);
    expect(r.warnings.map((w) => w.code).sort()).toEqual([...(row?.warnings ?? [])].sort());
    expect(r.perStart.length).toBe(4);
    expect(r.perStart.map((p) => p.baseArea).every((n) => n >= 10)).toBe(true);
    expect(r.symmetryResidual).toBeLessThan(0.001);
    expect(r.perStart.flatMap((p, i) => pocketBarFailures(p.pocket, row!.pocket!.bars, `start ${i + 1}`))).toEqual([]);
    const lanes = c.map.waypoints.map((w) => w.labels[0]);
    for (const label of ['Center1', 'Flank1']) expect(lanes).toContain(label);
  }, 120_000);

  it('seals every pocket when its two mouths are shut, and the harbour water runs to the map edge', async () => {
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

    // water runs to the edge: the outer ring of height samples is all below the water level, except where a base's own shore meets it
    const lim = Math.round(WATER_LEVEL * (256 / 0.625));
    let dry = 0;
    for (let i = 0; i < SX; i++) for (const [a, b] of [[i, 0], [i, SX - 1], [0, i], [SX - 1, i]] as const) if ((folder.height[b * SX + a] as number) >= lim) dry++;
    expect(dry).toBeLessThan(SX * 4 * 0.5);
    expect(folder.doc.water?.length ?? 0).toBeGreaterThan(0);
  }, 120_000);
});
