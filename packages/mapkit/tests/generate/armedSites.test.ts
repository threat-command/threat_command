import { describe, expect, it } from 'vitest';
import { createPathProbe, fromMapPack } from '@threat-command/sim';
import { validateMapSrc } from '@threat-command/packs';
import { compile, compileCore, footprintGap, generateChecked } from '../../src';
import { markDecks } from '../../src/analyze/fields';
import { OBJECTIVE_COVERAGE_BANDS, measureRoadCoverage, measureRouteCoverage, objectiveKeyRoutes } from '../../src/analyze/objectiveRoutes';
import { routeStations } from '../../src/generate/armedSites';
import { nearOnLine } from '../../src/generate/netgeom';
import { biome2050, palette2050, settingsOf } from '../helpers';

const dry = (seed: number, version?: string, symmetry: 'mirror-x' | 'rotate' = 'mirror-x', size: 'S' | 'M' = 'M') => generateChecked({
  settings: settingsOf(seed, { biome: biome2050.id, size, symmetry, layout: 'star', water: 'none', relief: 0, cliffs: 0, plateaus: 0, roads: 'many', density: 0 }),
  palette: palette2050, biome: biome2050, maxAttempts: 1, ...(version === undefined ? {} : { version }),
});

describe('1.10.0 objective placements', () => {
  it('samples both arms of a bent route by arc length in midpoint-first order', () => {
    const stations = routeStations([[0, 0], [550, 0], [550, 650]]);
    expect([...stations.keys()]).toEqual([0, -20, 20, -40, 40, -60, 60, -80, 80, -100, 100, -120, 120,
      -140, 140, -160, 160, -180, 180, -200, 200, -220, 220, -240, 240, -260, 260, -280, 280,
      -300, 300, -320, 320, -340, 340, -360, 360, -380, 380, -400, 400]);
    expect(stations.get(0)).toEqual({ pos: [550, 50], nx: -1, ny: 0 });
    expect(stations.get(-400)).toEqual({ pos: [200, 0], nx: 0, ny: 1 });
    expect(stations.get(400)).toEqual({ pos: [550, 450], nx: -1, ny: 0 });
    expect([...routeStations([[0, 0], [100, 0]]).keys()]).toEqual([0, -20, 20, -40, 40]);
  });

  it('records the final route and drawn-road lengths for shipped armed sites', () => {
    const { folder } = dry(1, '1.10.0');
    const lin = folder.doc.meta.lineage.generator!;
    expect(lin.version).toBe('1.10.0');
    expect(validateMapSrc(folder.doc).ok).toBe(true);
    const map = compileCore(folder, { palette: palette2050 });
    const source = fromMapPack(map.mapInput());
    const probe = createPathProbe(source);
    markDecks(probe, source.bridges ?? []);
    const routes = objectiveKeyRoutes(probe, map.map.startPositions, [3200, 3200]);
    const rows = lin.objectiveRoutes!;
    expect(rows.map(({ role, status }) => [role, status])).toEqual([['cannon', 'routeSite'], ['droneTower', 'routeSite']]);
    for (const row of rows) {
      if (row.status !== 'routeSite') throw new Error(row.reason);
      const object = folder.doc.objects.find((o) => o.uid === row.uid)!;
      const route = routes.find((r) => r.from === row.from && r.to === row.to)!;
      expect(object.template).toBe(palette2050.objectives![row.role]);
      const band = OBJECTIVE_COVERAGE_BANDS[row.role];
      const coverage = measureRouteCoverage(route, object.pos, band).coverage!;
      expect(coverage).toBeGreaterThanOrEqual(row.role === 'cannon' ? 600 : 240);
      expect(row.coverage).toBeCloseTo(coverage, 8);
      expect(row.roadCoverage).toBeGreaterThan(0);
      expect(row.roadCoverage).toBe(measureRoadCoverage(map.map.roads, object.pos, band));
    }
  });

  it('places the cannon on the compiled route for the 2S-c2 seed 8 route flip', () => {
    const { folder, passed } = generateChecked({
      settings: settingsOf(8, { players: 2, biome: biome2050.id, size: 'S', symmetry: 'rotate', layout: 'ring', objectives: 'standard' }),
      palette: palette2050, biome: biome2050, version: '1.10.0',
    });
    expect(passed).toBe(true);
    const map = compileCore(folder, { palette: palette2050 });
    expect(folder.doc.players.map((p) => p.start)).toEqual([[560, 1860], [1840, 540]]);
    const source = fromMapPack(map.mapInput());
    const probe = createPathProbe(source);
    markDecks(probe, source.bridges ?? []);
    const routes = objectiveKeyRoutes(probe, map.map.startPositions, [2400, 2400]);
    expect(routes).toHaveLength(1);
    const route = routes[0]!;
    const band = OBJECTIVE_COVERAGE_BANDS.cannon;
    // The original planner's cannon candidate covered the other side of the bend, not this route.
    expect(measureRouteCoverage(route, [1540, 1529], band).coverage).toBe(0);
    const cannons = folder.doc.meta.lineage.generator!.objectiveRoutes!.filter((row) => row.role === 'cannon');
    expect(cannons).toHaveLength(1);
    const cannon = cannons[0]!;
    expect(cannon).toMatchObject({ status: 'routeSite', from: 1, to: 2, floor: 600 });
    if (cannon.status !== 'routeSite') throw new Error(cannon.reason);
    const pos = folder.doc.objects.find((o) => o.uid === cannon.uid)!.pos;
    const coverage = measureRouteCoverage(route, pos, band).coverage;
    expect(coverage).toBeGreaterThanOrEqual(600);
    expect(cannon.coverage).toBeCloseTo(coverage!, 8);
  });

  it('keeps the authored cannon footprint outside pad reach on the 2S-c2 seed 3 route', () => {
    const { folder, passed } = generateChecked({
      settings: settingsOf(3, { players: 2, biome: biome2050.id, size: 'S', symmetry: 'rotate', layout: 'star', objectives: 'standard' }),
      palette: palette2050, biome: biome2050, version: '1.10.0',
    });
    expect(passed).toBe(true);
    const rows = folder.doc.meta.lineage.generator!.objectiveRoutes!.filter(({ role }) => role === 'cannon');
    expect(rows).toEqual([expect.objectContaining({ status: 'routeSite', from: 1, to: 2, floor: 600 })]);
    const { map } = compileCore(folder, { palette: palette2050 });
    const cannons = map.objects.filter((o) => o.object === palette2050.objectives!.cannon);
    expect(cannons).toHaveLength(1);
    const { position: [x, y], angle } = cannons[0]!;
    expect(map.startPositions).toHaveLength(2);
    const gaps = map.startPositions.map((start) => footprintGap(palette2050.objectiveRules!.geometry.cannon, [x, y], angle, start));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(920); // 390-unit pad + 480-unit range + 50-unit margin
  });

  it('ships two non-image towers on the sole finished route of the Large rotating seed 2', () => {
    const { folder, passed } = generateChecked({
      settings: settingsOf(2, { players: 2, biome: biome2050.id, size: 'L', symmetry: 'rotate', layout: 'ring', objectives: 'standard' }),
      palette: palette2050, biome: biome2050, version: '1.10.0',
    });
    expect(passed).toBe(true);
    const map = compileCore(folder, { palette: palette2050 });
    const source = fromMapPack(map.mapInput());
    const probe = createPathProbe(source);
    markDecks(probe, source.bridges ?? []);
    const routes = objectiveKeyRoutes(probe, map.map.startPositions, [4000, 4000]);
    expect(routes).toHaveLength(1);
    const towers = folder.doc.meta.lineage.generator!.objectiveRoutes!.filter((row) => row.role === 'droneTower');
    expect(towers.map((row) => row.status)).toEqual(['routeSite', 'routeSite']);
    const [a, b] = towers.map((row) => {
      if (row.status !== 'routeSite') throw new Error(row.reason);
      expect([row.from, row.to]).toEqual([1, 2]);
      const pos = folder.doc.objects.find((o) => o.uid === row.uid)!.pos;
      const coverage = measureRouteCoverage(routes[0]!, pos, OBJECTIVE_COVERAGE_BANDS.droneTower).coverage;
      expect(coverage).toBeGreaterThanOrEqual(200);
      expect(coverage).toBeCloseTo(row.coverage, 8);
      return pos;
    });
    const dist = ([ax, ay]: readonly number[], [bx, by]: readonly number[]) => Math.hypot(ax! - bx!, ay! - by!);
    expect(dist(a!, b!)).toBeGreaterThanOrEqual(200);
    expect(dist([4000 - a![0], 4000 - a![1]], b!)).toBeGreaterThan(1.5);
    const nearest = map.map.startPositions.map((s) => Math.min(dist(s, a!), dist(s, b!)));
    expect(Math.max(...nearest) / Math.min(...nearest)).toBeLessThanOrEqual(1.05);
  });

  it('fits both towers between the lanes on 4L-c4 seed 7', () => {
    const { folder, passed, attempt } = generateChecked({
      settings: settingsOf(7, { players: 4, biome: biome2050.id, size: 'L', symmetry: 'rotate', layout: 'star', objectives: 'standard' }),
      palette: palette2050, biome: biome2050, version: '1.10.0',
    });
    expect(passed).toBe(true);
    expect(attempt).toBe(1);
    const rows = folder.doc.meta.lineage.generator!.objectiveRoutes!;
    expect(rows.map(({ role, status }) => [role, status])).toEqual([
      ['cannon', 'routeSite'], ['cannon', 'routeSite'], ['droneTower', 'routeSite'], ['droneTower', 'routeSite'],
    ]);
    const map = compileCore(folder, { palette: palette2050 });
    const source = fromMapPack(map.mapInput());
    const probe = createPathProbe(source);
    markDecks(probe, source.bridges ?? []);
    const routes = objectiveKeyRoutes(probe, map.map.startPositions, [4000, 4000]);
    const towers = rows.filter((row) => row.role === 'droneTower').map((row) => {
      if (row.status !== 'routeSite') throw new Error(row.reason);
      const pos = folder.doc.objects.find((o) => o.uid === row.uid)!.pos;
      const route = routes.find((r) => r.from === row.from && r.to === row.to)!;
      const { coverage, distance } = measureRouteCoverage(route, pos, OBJECTIVE_COVERAGE_BANDS.droneTower);
      expect(row.floor).toBe(240);
      expect(coverage).toBeGreaterThanOrEqual(240);
      expect(row.coverage).toBeCloseTo(coverage!, 8);
      expect(distance).toBeCloseTo(40, 0);
      expect(Math.min(...folder.doc.ai.lanes.map((lane) => nearOnLine(pos, lane.points).d))).toBeGreaterThanOrEqual(104);
      return pos;
    });
    const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!);
    expect(dist(towers[0]!, towers[1]!)).toBeGreaterThanOrEqual(200);
    const nearest = map.map.startPositions.map((s) => Math.min(...towers.map((p) => dist(s, p))));
    expect(Math.max(...nearest) / Math.min(...nearest)).toBeLessThanOrEqual(1.05);
  });

  it('reports the set fairness gate instead of the more common lane rejection on 4M-c4 seed 6', () => {
    const { folder, passed, attempt } = generateChecked({
      settings: settingsOf(6, { players: 4, biome: biome2050.id, size: 'M', symmetry: 'rotate', layout: 'ring', objectives: 'standard' }),
      palette: palette2050, biome: biome2050, version: '1.10.0',
    });
    expect(passed).toBe(true);
    expect(attempt).toBe(0);
    const towers = folder.doc.meta.lineage.generator!.objectiveRoutes!.filter((row) => row.role === 'droneTower');
    expect(towers).toHaveLength(2);
    expect(towers).toMatchObject([
      { status: 'noRouteSite', reason: 'start-spread' }, { status: 'noRouteSite', reason: 'start-spread' },
    ]);
  });

  it('keeps the cannon reason when only the towers were reserved on 4S-mxy seed 4', async () => {
    const result = generateChecked({
      settings: settingsOf(4, { players: 4, biome: biome2050.id, size: 'S', symmetry: 'mirror-xy', layout: 'ring', objectives: 'standard' }),
      palette: palette2050, biome: biome2050, version: '1.10.0',
    });
    expect(result).toMatchObject({ passed: true, attempt: 1, attempts: 2, history: [0, 0], reservationRejectionCodes: ['supply-unreachable'] });
    const { logicHash, lookHash } = await compile(result.folder, { palette: palette2050 });
    expect({ logicHash, lookHash }).toEqual({
      logicHash: 'eb6a061f7676802c36a3afb0c97b2d56443894951fb4aa52bdd57ef33f283e8b',
      lookHash: '9245fb63e5cb8261b62d1c7363588bd8c2e643f0766814526cf7dc44957fc117',
    });
    expect(result.folder.doc.meta.lineage.generator?.objectiveRoutes).toEqual([
      { uid: 'o0025', role: 'cannon', status: 'noRouteSite', reason: 'no-qualifying-pair' },
      { uid: 'o0026', role: 'cannon', status: 'noRouteSite', reason: 'no-qualifying-pair' },
      { uid: 'o0027', role: 'droneTower', status: 'noRouteSite', reason: 'reservation-check' },
      { uid: 'o0028', role: 'droneTower', status: 'noRouteSite', reason: 'reservation-check' },
    ]);
  });

  it('leaves a Small axial mirror start unchanged and diagnoses its band cannon', () => {
    const previous = dry(1, '1.9.0', 'mirror-x', 'S').folder.doc;
    const current = dry(1, '1.10.0', 'mirror-x', 'S').folder.doc;
    expect(current.players).toEqual(previous.players);
    expect(previous.meta.lineage.generator!.objectiveRoutes).toBeUndefined();
    const cannons = current.meta.lineage.generator!.objectiveRoutes!.filter((o) => o.role === 'cannon');
    expect(cannons).toHaveLength(1);
    expect(cannons[0]).toMatchObject({ status: 'noRouteSite', reason: 'no-qualifying-pair' });
  });
});
