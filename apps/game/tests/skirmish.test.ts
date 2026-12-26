// The skirmish sandbox's armies: composition, side, facing, and that every unit stands on ground a unit may stand on.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PATH_CELL_CLEAR, createTerrain, flat } from '@threat-command/sim';
import type { MapSource } from '@threat-command/sim';
import { cliffWall } from '../../../packages/sim/src/map/synthetic';
import { createPathfinder } from '../../../packages/sim/src/path/queue';
import { loadStockMap, stockMapAvailable, PACKS_DIR } from '../../../packages/sim/tests/fixtures/stock';
import { CHINA_ARMY, USA_ARMY, skirmishSpawns, slotsAround, standable } from '../src/sim/skirmish';

const withStarts = (m: MapSource, a: [number, number], b: [number, number]): MapSource => ({
  ...m, waypoints: [{ name: 'player1Start', pos: { x: a[0], y: a[1], z: 0 } }, { name: 'player2Start', pos: { x: b[0], y: b[1], z: 0 } }],
});

describe('skirmishSpawns', () => {
  const map = withStarts(flat(200, 200, 0), [300, 300], [1500, 1500]);
  const spawns = skirmishSpawns(map, createTerrain(map));

  it('fields the two armies: USA (owner 1) unguarded, China (owner 2) on guard', () => {
    const count = (owner: number, t: string): number => spawns.filter((s) => s.owner === owner && s.template === t).length;
    for (const e of USA_ARMY) expect(count(1, e.template)).toBe(e.count);
    for (const e of CHINA_ARMY) expect(count(2, e.template)).toBe(e.count);
    expect(spawns.length).toBe(USA_ARMY.reduce((n, e) => n + e.count, 0) + CHINA_ARMY.reduce((n, e) => n + e.count, 0));
    expect(spawns.filter((s) => s.owner === 1).some((s) => s.guard)).toBe(false);
    expect(spawns.filter((s) => s.owner === 2).every((s) => s.guard === true)).toBe(true);
    // the named units of the brief
    for (const t of ['zh.AmericaTankCrusader', 'zh.AmericaVehicleHumvee', 'zh.AmericaInfantryRanger', 'zh.AmericaVehicleComanche']) expect(count(1, t)).toBeGreaterThan(0);
    for (const t of ['zh.ChinaTankOverlord', 'zh.ChinaTankBattleMaster', 'zh.ChinaInfantryRedguard', 'zh.ChinaVehicleHelix']) expect(count(2, t)).toBeGreaterThan(0);
  });

  it('places each army near its own start, facing the other, with no two units on the same spot', () => {
    for (const s of spawns) {
      const home = s.owner === 1 ? { x: 300, y: 300 } : { x: 1500, y: 1500 };
      expect(Math.hypot(s.x - home.x, s.y - home.y)).toBeLessThan(200);
      expect(s.yawDeg).toBeCloseTo(s.owner === 1 ? 45 : -135, 6);
    }
    const keys = new Set(spawns.map((s) => `${s.x},${s.y}`));
    expect(keys.size).toBe(spawns.length);
  });

  it('keeps units off cliffs: a start beside a cliff wall gets slots only on the open side', () => {
    const wall = withStarts(cliffWall({ cells: [100, 100], height: 30, x: 500, gapFrom: 900, gapTo: 990 }), [480, 300], [900, 900]);
    const terrain = createTerrain(wall);
    const slots = slotsAround(wall, terrain, { x: 480, y: 300 }, 12);
    expect(slots).toHaveLength(12);
    for (const s of slots) {
      expect(standable(wall, terrain, s.x, s.y, 0)).toBe(true);
      expect(Math.abs(s.x - 500)).toBeGreaterThan(25); // never on the wall column itself
    }
  });

  it('says so when a start has no room', () => {
    const tiny = withStarts(flat(12, 12, 0), [60, 60], [70, 70]);
    expect(() => skirmishSpawns(tiny, createTerrain(tiny))).toThrow(/standable slots/);
  });

  it('needs two start positions', () => {
    const none = flat(100, 100, 0);
    expect(() => skirmishSpawns(none, createTerrain(none))).toThrow(/start positions/);
  });
});

// On the real maps: every spawn is on ground the pathfinder classifies as clear (skipped without a maps pack).
describe.skipIf(!existsSync(join(PACKS_DIR, 'zh-maps')))('skirmishSpawns on stock maps', () => {
  it.each(['final-crusade', 'tournament-desert'])('%s: every unit stands on clear pathfinder ground', async (slug) => {
    if (!stockMapAvailable(slug)) return;
    const { map } = await loadStockMap(slug);
    const terrain = createTerrain(map);
    const pf = createPathfinder({ map, terrain });
    const spawns = skirmishSpawns(map, terrain);
    expect(spawns.length).toBe(USA_ARMY.reduce((n, e) => n + e.count, 0) + CHINA_ARMY.reduce((n, e) => n + e.count, 0));
    for (const u of spawns) {
      const g = pf.grid;
      expect(g.type[g.index(g.cellX(u.x), g.cellY(u.y))], `${u.template} at (${u.x}, ${u.y})`).toBe(PATH_CELL_CLEAR);
    }
  });
});
