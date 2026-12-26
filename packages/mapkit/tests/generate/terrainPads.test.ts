import { describe, expect, it, vi } from 'vitest';
import { createPathProbe, createTerrain, fromMapPack } from '@threat-command/sim';
import type { MapGenSettingsV0, PtV0 } from '@threat-command/packs';
import { compileCore, generateChecked } from '../../src';
import { markDecks } from '../../src/analyze/fields';
import { OBJECTIVE_COVERAGE_BANDS, measureRouteCoverage, objectiveKeyRoutes } from '../../src/analyze/objectiveRoutes';
import { sourceHashOf } from '../../src/compile';
import { frameOf } from '../../src/generate/frame';
import * as terrainStage from '../../src/generate/height';
import { makeGroup } from '../../src/generate/symmetry';
import { applyArmedTerrainPads } from '../../src/generate/terrainPads';
import * as waterStage from '../../src/generate/water';
import type { WaterResult } from '../../src/generate/water';
import { biome2050, palette2050, settingsOf } from '../helpers';

function generate(seed: number, settings: Partial<MapGenSettingsV0>, version = '1.10.0', maxAttempts = 1) {
  return generateChecked({ settings: settingsOf(seed, { players: 2, layout: 'star', biome: biome2050.id, ...settings }), version, maxAttempts, palette: palette2050, biome: biome2050 });
}

const rough = { size: 'M', symmetry: 'mirror-xy', water: 'none', plateaus: 2, relief: 95, cliffs: 85 } as const;

describe('1.10.0 armed terrain pads', () => {
  it('recovers both reserved positions on 2M-mxy dry seed 2 and measures them on the compiled route', () => {
    const { folder } = generate(2, rough);
    const rows = folder.doc.meta.lineage.generator!.objectiveRoutes!;
    expect(rows.map(({ role, status }) => [role, status])).toEqual([['cannon', 'routeSite'], ['droneTower', 'routeSite']]);
    const map = compileCore(folder, { palette: palette2050 });
    const source = fromMapPack(map.mapInput());
    const terrain = createTerrain(source);
    const probe = createPathProbe(source);
    markDecks(probe, source.bridges ?? []);
    const routes = objectiveKeyRoutes(probe, map.map.startPositions, [3200, 3200]);
    expect(routes).toHaveLength(1);
    const expected = { cannon: { pos: [1473, 1605], floor: 600 }, droneTower: { pos: [1715, 1605], floor: 240 } } as const;
    for (const row of rows) {
      if (row.status !== 'routeSite') throw new Error(row.reason);
      const pos = folder.doc.objects.find(({ uid }) => uid === row.uid)!.pos;
      expect(pos).toEqual(expected[row.role].pos);
      expect(row.floor).toBe(expected[row.role].floor);
      expect(row.coverage).toBeCloseTo(measureRouteCoverage(routes[0]!, pos, OBJECTIVE_COVERAGE_BANDS[row.role]).coverage!, 8);
      expect(row.coverage).toBeGreaterThanOrEqual(expected[row.role].floor);
      expect(probe.isClear(...pos)).toBe(true);
      expect(terrain.heightAt(...pos)).toBe(45.625);
      expect(terrain.isUnderWater(...pos)).toBe(false);
    }
  });

  it('replays the same terrain and water streams once and edits only the marked footprints and their dry symmetry images', () => {
    const states: { start: unknown; end: unknown; erosionStart: unknown; erosionEnd: unknown }[] = [];
    const water: { start: unknown; end: unknown; result: WaterResult; ground: terrainStage.Terrain }[] = [];
    const originalTerrain = terrainStage.buildTerrain;
    const originalWater = waterStage.buildWater;
    const tSpy = vi.spyOn(terrainStage, 'buildTerrain').mockImplementation((inp) => {
      const start = inp.rng.getState();
      const erosionStart = inp.erosionRng.getState();
      const t = originalTerrain(inp);
      states.push({ start, end: inp.rng.getState(), erosionStart, erosionEnd: inp.erosionRng.getState() });
      return t;
    });
    const wSpy = vi.spyOn(waterStage, 'buildWater').mockImplementation((inp) => {
      const start = inp.rng.getState();
      const result = originalWater(inp);
      water.push({ start, end: inp.rng.getState(), result, ground: inp.t });
      return result;
    });
    try {
      // Mixed water exercises lake rejection and actual bridge sizing; neither may see the modified massif or wet mask.
      generate(1, { size: 'M', symmetry: 'mirror-x', plateaus: 3 });
    } finally {
      tSpy.mockRestore();
      wSpy.mockRestore();
    }
    expect(states).toHaveLength(2);
    expect(states[0]).toEqual(states[1]);
    expect(states[0]!.erosionStart).not.toEqual(states[0]!.erosionEnd);
    expect(water).toHaveLength(2);
    const [before, after] = water as [typeof water[number], typeof water[number]];
    expect(before.start).toEqual(after.start);
    expect(before.end).toEqual(after.end);
    expect(before.start).not.toEqual(before.end);
    expect(after.result.armedPads).toEqual({ cannon: 'built', droneTower: 'built' });
    expect(before.result.water.length).toBeGreaterThan(0);
    expect(after.result.water).toEqual(before.result.water);
    expect(before.result.bridges).toHaveLength(2);
    expect(after.result.bridges).toEqual(before.result.bridges);
    expect(after.result.wet).toEqual(before.result.wet);
    const sx = 381;
    const border = 30;
    const pads = [{ x: 1605, y: 1713, r: 79.799 }, { x: 1605, y: 1483, r: 92.2491 }, { x: 1595, y: 1713, r: 79.799 }, { x: 1595, y: 1483, r: 92.2491 }];
    let outsideChanges = 0;
    let flatProtectedSamples = 0;
    for (let k = 0; k < after.ground.h.length; k++) {
      const x = (k % sx - border) * 10;
      const y = (Math.floor(k / sx) - border) * 10;
      const inPad = pads.some(({ x: cx, y: cy, r }) => Math.hypot(x - cx, y - cy) <= r);
      if (inPad && after.ground.h[k] === 71.25 && after.ground.protect[k] === 1 && after.ground.massif[k] === 0) flatProtectedSamples++;
      if (!inPad && (before.ground.h[k] !== after.ground.h[k] || before.ground.protect[k] !== after.ground.protect[k] || before.ground.massif[k] !== after.ground.massif[k])) outsideChanges++;
    }
    expect(outsideChanges).toBe(0);
    expect(flatProtectedSamples).toBeGreaterThan(400);
  });

  it('keeps the no-qualifying-pair fallback and does not replay an unmarked prefix', async () => {
    const spy = vi.spyOn(waterStage, 'buildWater');
    let result: ReturnType<typeof generate>;
    try {
      result = generate(1, { size: 'S', symmetry: 'mirror-x', water: 'none', plateaus: 0, relief: 0, cliffs: 0, roads: 'many', density: 0 }, '1.10.0', 2);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally { spy.mockRestore(); }
    const { folder } = result;
    expect(folder.doc.meta.lineage.generator!.objectiveRoutes![0]).toMatchObject({ role: 'cannon', status: 'noRouteSite', reason: 'no-qualifying-pair' });
    expect(await sourceHashOf(folder)).toBe('b7c5d8e753d73e2776b4ccff4994841937d551ae17115c93af7333e70c588643');
  });

  it('keeps a 1.9.0 source byte-identical to the no-pads pin', async () => {
    const { folder } = generate(4, { size: 'L', symmetry: 'mirror-x', layout: 'ring' }, '1.9.0', 2);
    expect(folder.doc.meta.lineage.generator!.objectiveRoutes).toBeUndefined();
    expect(await sourceHashOf(folder)).toBe('bfc02b4dbe3dc9c9bab695179e2a5550c82d8f52f879aae872e3eed517719c39');
  });

  it('dries water entirely inside a pad and clears the massif without touching adjacent samples', () => {
    const f = frameOf({ cells: [80, 80] }, true);
    const g = makeGroup('none', f.w, f.h);
    const n = f.sx * f.sy;
    const h = new Float64Array(n).fill(21);
    const massif = new Float64Array(n).fill(0.75);
    const protect = new Float64Array(n);
    const wet = new Uint8Array(n);
    const t = { h, massif, protect, laneDist: new Float64Array(n), padDist: new Float64Array(n), laneWeight: new Float64Array(n), base: 21, lp: 0, terraces: [] };
    const sample = (x: number, y: number): number => (y / 10 + f.border) * f.sx + x / 10 + f.border;
    const centre = sample(400, 400);
    h[centre] = 10;
    wet[centre] = 1;
    expect(applyArmedTerrainPads(g, f, t, wet, 18.75, { cannon: [{ pos: [400, 400], radius: 92.249, height: 25 }] })).toEqual({ cannon: 'built' });
    const read = (k: number): number[] => [h[k]!, massif[k]!, protect[k]!, wet[k]!];
    expect(read(centre)).toEqual([25, 0, 1, 0]);
    expect(read(sample(490, 400))).toEqual([25, 0, 1, 0]);
    expect(read(sample(500, 400))).toEqual([21, 0.75, 0, 0]);
  });

  it('keeps the shoreline and band cannon when a diagonal pad meets water outside its footprint', async () => {
    const original = waterStage.buildWater;
    const passes: { water: WaterResult; heights: Float64Array }[] = [];
    const spy = vi.spyOn(waterStage, 'buildWater').mockImplementation((inp) => {
      const water = original(inp);
      passes.push({ water, heights: inp.t.h });
      return water;
    });
    let result: ReturnType<typeof generate>;
    try {
      result = generate(2, { size: 'S', symmetry: 'mirror-diag', layout: 'ring' }, '1.10.0', 2);
    } finally { spy.mockRestore(); }
    const { folder } = result;
    expect(passes).toHaveLength(2);
    expect(passes[1]!.water.armedPads).toMatchObject({ cannon: { reason: 'pad-water-conflict' } });
    expect(result.features).toContain('armed pad cannon: pad at (1081,1081) would change shore cell (1060,980) beyond its legal footprint');
    expect(passes[1]!.heights).toEqual(passes[0]!.heights);
    expect(passes[1]!.water.wet).toEqual(passes[0]!.water.wet);
    expect(passes[1]!.water.water).toEqual(passes[0]!.water.water);
    const cannon = folder.doc.meta.lineage.generator!.objectiveRoutes!.find((r) => r.role === 'cannon')!;
    expect(cannon).toMatchObject({ status: 'noRouteSite', reason: 'standing-room' });
    expect(await sourceHashOf(folder)).toBe('e2ecbb819ff1b23f5c1462f99d6a5fac60fb1771ca0434c6a32dc6546a6bec64');
    expect(folder.doc.objects.find(({ uid }) => uid === cannon.uid)?.pos).toEqual([1554, 1554] satisfies PtV0);
  });
});
