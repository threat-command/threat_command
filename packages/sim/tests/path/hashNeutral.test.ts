// Tick budget (docs/components/tick-budget.md): the path optimisations must not change an answer. These tests hold the optimised code against
// a verbatim copy of the original on random layouts: the footprint scan against EA's `checkForMovement` as first ported, and whole searches
// (cached scan and line-stop memo) against the same search with both caches turned off, on a grid whose units move between run slices.
import { describe, expect, it } from 'vitest';
import { createRng } from '../../src';
import type { SearchEnv, UnitInfo } from '../../src/path/astar';
import { AStar, MV_ALLY_FIXED, MV_ALLY_GOAL, MV_ALLY_MOVING, MV_ENEMY_FIXED, MV_OK, checkForMovement, scanMovement, validMovement } from '../../src/path/astar';
import { PATH_CELL_CLIFF } from '../../src/contracts';
import { UNITS_GOAL, UNITS_GOAL_OTHER_MOVING, UNITS_NONE, UNITS_PRESENT_FIXED, UNITS_PRESENT_MOVING } from '../../src/path/grid';
import type { PathGrid } from '../../src/path/grid';
import { asciiGrid, searchEnv, searchParams } from '../fixtures/move';

/** The allocating `checkForMovement` exactly as it was before the tick-budget work (docs: EA `Pathfinder::checkForMovement`). */
function reference(env: SearchEnv, self: UnitInfo | null, cx: number, cy: number, radius: number, center: boolean, considerTransient = false, ignoreUnit = 0) {
  const info = { ok: true, allyFixedCount: 0, allyMoving: false, allyGoal: false, enemyFixed: false };
  if (self === null) return info;
  const g = env.grid;
  const above = radius + (center ? 1 : 0);
  const allies: number[] = [];
  for (let i = cx - radius; i < cx + above; i++) {
    for (let j = cy - radius; j < cy + above; j++) {
      if (!g.contains(i, j)) {
        info.ok = false;
        return info;
      }
      const c = g.index(i, j);
      const flags = g.flags(c);
      const posUnit = g.posUnit[c] as number;
      if (flags === UNITS_GOAL || flags === UNITS_GOAL_OTHER_MOVING) info.allyGoal = true;
      if (flags === UNITS_NONE) continue;
      if (posUnit === self.id) continue;
      if (posUnit === ignoreUnit) continue;
      let check = false;
      let unit: UnitInfo | undefined;
      if (flags === UNITS_PRESENT_MOVING || flags === UNITS_GOAL_OTHER_MOVING) {
        unit = env.unit(posUnit);
        if (unit !== undefined && env.relationship(self.owner, unit.owner) === 'allies') info.allyMoving = true;
        if (considerTransient) check = true;
      }
      if (flags === UNITS_PRESENT_FIXED) {
        check = true;
        unit = env.unit(posUnit);
      }
      if (check && unit !== undefined) {
        if (self.infantry && unit.infantry) continue;
        if (env.relationship(self.owner, unit.owner) === 'allies') {
          if (!unit.hasAi) {
            info.ok = false;
            return info;
          }
          if (!allies.includes(unit.id)) {
            info.allyFixedCount++;
            if (allies.length < 5) allies.push(unit.id);
          }
        } else {
          info.enemyFixed = true;
        }
      }
    }
  }
  return info;
}

type Kind = { owner: number; infantry: boolean; vehicle: boolean; hasAi: boolean };

/** A random 24 x 18 world: obstacles, pinched cells, and up to 40 units standing, moving or with a goal on it. */
function randomWorld(seed: number): { grid: PathGrid; units: Map<number, Kind>; env: SearchEnv; scatter(rng: ReturnType<typeof createRng>, count: number): void } {
  const rng = createRng(seed);
  const rows: string[] = [];
  for (let y = 0; y < 18; y++) {
    let row = '';
    for (let x = 0; x < 24; x++) {
      const r = rng.int(0, 99);
      row += r < 12 ? 'X' : r < 18 ? ',' : r < 22 ? '#' : '.';
    }
    rows.push(row);
  }
  const grid = asciiGrid(rows);
  const units = new Map<number, Kind>();
  const scatter = (r: ReturnType<typeof createRng>, count: number): void => {
    grid.posUnit.fill(0);
    grid.goalUnit.fill(0);
    for (let id = 1; id <= count; id++) {
      units.set(id, { owner: r.int(1, 2), infantry: r.int(0, 3) === 0, vehicle: true, hasAi: r.int(0, 4) !== 0 });
      const at = r.int(0, grid.cols * grid.rows - 1);
      if (r.int(0, 1) === 0) grid.posUnit[at] = id;
      else grid.goalUnit[at] = id;
      if (r.int(0, 2) === 0) grid.posUnit[r.int(0, grid.cols * grid.rows - 1)] = id; // moving units appear in both
    }
  };
  scatter(rng, 110);
  return { grid, units, env: searchEnv(grid, units), scatter };
}

describe('scanMovement is checkForMovement without the allocation', () => {
  it('gives the same answer for every cell, footprint, mover and flag of 60 random worlds', () => {
    let compared = 0;
    let withAllies = 0;
    let withFailure = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { grid, env } = randomWorld(seed);
      const rng = createRng(seed * 7);
      for (let k = 0; k < 120; k++) {
        const id = rng.int(1, 3); // a mover that may or may not stand in the grid itself
        const self: UnitInfo = { id, owner: rng.int(1, 2), infantry: rng.int(0, 2) === 0, vehicle: true, hasAi: true };
        const radius = rng.int(0, 2);
        const center = rng.int(0, 1) === 0;
        const cx = rng.int(-1, grid.cols);
        const cy = rng.int(-1, grid.rows);
        const transient = rng.int(0, 1) === 0;
        const ignore = rng.int(0, 4);
        const want = reference(env, self, cx, cy, radius, center, transient, ignore);
        const bits = scanMovement(env, self, cx, cy, radius, center, transient, ignore);
        const got = checkForMovement(env, self, cx, cy, radius, center, transient, ignore);
        expect(got).toEqual(want);
        expect((bits & MV_OK) !== 0).toBe(want.ok);
        expect((bits & MV_ALLY_MOVING) !== 0).toBe(want.allyMoving);
        expect((bits & MV_ALLY_GOAL) !== 0).toBe(want.allyGoal);
        expect((bits & MV_ENEMY_FIXED) !== 0).toBe(want.enemyFixed);
        expect((bits & MV_ALLY_FIXED) !== 0).toBe(want.allyFixedCount > 0);
        compared++;
        if (want.allyFixedCount > 0 || want.enemyFixed) withAllies++;
        if (!want.ok) withFailure++;
      }
    }
    // the layouts exercise every outcome, so equality is not trivially true
    expect(compared).toBe(7200);
    expect(withAllies).toBeGreaterThan(200);
    expect(withFailure).toBeGreaterThan(200);
  });

  it('a mover with no record (null) scans clean', () => {
    const { env } = randomWorld(3);
    expect(scanMovement(env, null, 5, 5, 1, true)).toBe(MV_OK);
  });
});

/** A search whose scan and line-stop caches are switched off: every question is asked of the grid afresh, as the original code did. */
function uncached(search: AStar): AStar {
  const s = search as unknown as {
    env: SearchEnv;
    movementAt(p: ReturnType<typeof searchParams>, x: number, y: number): number;
    lineBlockedAt(p: ReturnType<typeof searchParams>, to: number, x: number, y: number): boolean;
  };
  s.movementAt = (p, x, y) => scanMovement(s.env, p.self, x, y, p.radius, p.center);
  s.lineBlockedAt = (p, to, x, y) => {
    const g = s.env.grid;
    if (!validMovement(s.env, p.surfaces, to, p.ignoreObstacle)) return true;
    if (g.pinched[to] === 1) return true;
    if (p.isHuman && !g.inLogical(x, y)) return true;
    const mv = scanMovement(s.env, p.self, x, y, p.radius, p.center);
    if ((mv & MV_OK) === 0 || (mv & MV_ENEMY_FIXED) !== 0) return true;
    if (g.type[to] === PATH_CELL_CLIFF) return true;
    return (mv & MV_ALLY_FIXED) !== 0;
  };
  return search;
}

describe('a search gives the same path with its caches as without, even when units move between slices', () => {
  it('120 random searches run in slices of 25 cells, the grid reshuffled between slices', () => {
    let found = 0;
    let moved = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const a = randomWorld(seed);
      const b = randomWorld(seed);
      const self: UnitInfo = { id: 1000, owner: 1, infantry: false, vehicle: true, hasAi: true };
      const rng = createRng(seed + 500);
      const start: [number, number] = [rng.int(0, 5), rng.int(0, 5)];
      const goal: [number, number] = [rng.int(18, 23), rng.int(12, 17)];
      for (const w of [a, b]) {
        for (const [x, y] of [start, goal]) {
          const i = w.grid.index(x, y);
          w.grid.type[i] = 0;
          w.grid.pinched[i] = 0;
        }
      }
      const over = { self, radius: seed % 3 === 0 ? 1 : 0, center: seed % 2 === 0 };
      const cached = new AStar(a.env);
      const plain = uncached(new AStar(b.env));
      cached.begin(searchParams(a.grid, start, goal, over));
      plain.begin(searchParams(b.grid, start, goal, over));
      const shuffle = createRng(seed * 31);
      const shuffle2 = createRng(seed * 31);
      for (let slice = 0; slice < 400; slice++) {
        const sa = cached.run(25);
        const sb = plain.run(25);
        expect(sa).toBe(sb);
        if (sa !== 'running') break;
        a.scatter(shuffle, 110); // the units move: whatever a slice learned about a cell is stale for the next
        b.scatter(shuffle2, 110);
        moved++;
      }
      expect(cached.status).toBe(plain.status);
      expect(cached.endCell).toBe(plain.endCell);
      expect(cached.cellsTouched).toBe(plain.cellsTouched);
      expect(cached.cellsClosed).toBe(plain.cellsClosed);
      if (cached.endCell >= 0) {
        expect(cached.chain(cached.endCell)).toEqual(plain.chain(plain.endCell));
        expect(cached.costOf(cached.endCell)).toBe(plain.costOf(plain.endCell));
      }
      if (cached.status === 'found') found++;
    }
    expect(found).toBeGreaterThan(30);
    expect(moved).toBeGreaterThan(200); // the searches really did span slices with the grid changing
  });
});
