// The locomotion bridge: goal -> path request -> following -> arrival, blocking, stopping, facing.

import { describe, expect, it } from 'vitest';
import { cliffWall, flat } from '../../src/map/synthetic';
import { PATH_CELL_CLEAR } from '../../src';
import { TREADS, corridorMap, dist, locoOf, mover, moveWorld, order, runTicks, runUntil, spawn, stubborn } from '../fixtures/move';
import { GamePath } from '../../src/path/path';
import type { PathfinderImpl } from '../../src/path/queue';

describe('a move order', () => {
  const m = moveWorld({ map: flat(80, 60), templates: [mover('t.tank', TREADS)] });
  const t = spawn(m.world, 't.tank', 1, 105, 105);

  it('goes idle -> waitingForPath -> moving -> arrived', () => {
    expect(locoOf(t).state()).toBe('idle');
    order(t, 500, 105);
    expect(locoOf(t).state()).toBe('waitingForPath');
    const seen = new Set<string>();
    runUntil(m.world, () => { seen.add(locoOf(t).state()); return locoOf(t).state() === 'arrived'; }, 400);
    expect([...seen]).toEqual(['waitingForPath', 'moving', 'arrived']);
  });

  // The path ends on the centre of the goal cell (505,105); the tank slides onto it and holds still.
  it('stops on the centre of the goal cell and stays there', () => {
    runTicks(m.world, 30);
    expect(dist(t, 505, 105)).toBeLessThan(0.5);
    expect(Math.hypot(t.slots.physics!.velocity.x, t.slots.physics!.velocity.y)).toBeLessThan(0.01);
  });

  it('claims the goal so that it is a stationary obstacle for others', () => {
    expect(m.pf.hasGoal(t)).toBe(true);
    const cell = m.pf.grid.index(50, 10);
    expect(m.pf.grid.goalUnit[cell]).toBe(t.id);
    expect(m.pf.grid.posUnit[cell]).toBe(t.id);
  });

  it('sets and clears the moving condition', () => {
    const u = spawn(m.world, 't.tank', 1, 105, 305);
    order(u, 305, 305);
    runTicks(m.world, 10);
    expect((u.conditions[0] ?? 0) !== 0 || u.conditions.some((w) => w !== 0)).toBe(true);
    runUntil(m.world, () => locoOf(u).state() === 'arrived', 300);
    runTicks(m.world, 2);
    expect(u.conditions.every((w) => w === 0)).toBe(true);
  });

  it('is never faster than its top speed', () => {
    const u = spawn(m.world, 't.tank', 1, 605, 505);
    order(u, 105, 505);
    let top = 0;
    runUntil(m.world, () => { top = Math.max(top, Math.hypot(u.slots.physics!.velocity.x, u.slots.physics!.velocity.y)); return locoOf(u).state() === 'arrived'; }, 400);
    expect(top).toBeLessThanOrEqual(3.01); // EA's component-wise speed measure lets the true speed exceed the cap by under 1% while the heading swings
    expect(top).toBeGreaterThan(2.9);
  });
});

describe('an unreachable goal', () => {
  const sealed = cliffWall({ cells: [90, 40], height: 20, x: 300, gapFrom: -20, gapTo: -10 });
  const m = moveWorld({ map: sealed, templates: [mover('t.tank', TREADS)] });
  const t = spawn(m.world, 't.tank', 1, 105, 305);

  it('walks to the closest reachable cell and then reports unreachable', () => {
    order(t, 335, 305);
    runUntil(m.world, () => locoOf(t).state() === 'unreachable', 600);
    expect(locoOf(t).state()).toBe('unreachable');
    expect(t.pos.x).toBeLessThan(290);
    expect(t.pos.x).toBeGreaterThan(200);
    expect(m.pf.grid.type[m.pf.grid.index(Math.floor(t.pos.x / 10), Math.floor(t.pos.y / 10))]).toBe(PATH_CELL_CLEAR);
  });
});

describe('stopping and facing', () => {
  const m = moveWorld({ map: flat(80, 60), templates: [mover('t.tank', TREADS)] });

  it('stops on clearGoal, stands still within the motive window and becomes a stationary obstacle', () => {
    const t = spawn(m.world, 't.tank', 1, 105, 105);
    order(t, 700, 105);
    runTicks(m.world, 40);
    const x = t.pos.x;
    expect(x).toBeGreaterThan(150);
    locoOf(t).clearGoal();
    expect(locoOf(t).state()).toBe('idle');
    runTicks(m.world, 14);
    expect(Math.hypot(t.slots.physics!.velocity.x, t.slots.physics!.velocity.y)).toBe(0);
    expect(t.pos.x - x).toBeLessThan(20);
    const here = m.pf.grid.index(Math.floor(t.pos.x / 10), Math.floor(t.pos.y / 10));
    expect(m.pf.grid.posUnit[here]).toBe(t.id);
    expect(m.pf.grid.goalUnit[here]).toBe(t.id);
  });

  // Turn rate 0.2: yaw is 0.2 k after k ticks until the last step. Seven ticks give 1.4; the remaining 0.1708 is
  // under one step, so the eighth tick lands on pi/2 exactly, and the unit does not move.
  it('turns in place at the locomotor turn rate and stops on the target heading', () => {
    const t = spawn(m.world, 't.tank', 1, 405, 405);
    locoOf(t).faceTowards(Math.PI / 2);
    runTicks(m.world, 7);
    expect(t.yaw).toBeCloseTo(1.4, 9);
    runTicks(m.world, 1);
    expect(t.yaw).toBeCloseTo(Math.PI / 2, 9);
    runTicks(m.world, 5);
    expect(t.yaw).toBeCloseTo(Math.PI / 2, 9);
    expect(dist(t, 405, 405)).toBeLessThan(0.001);
  });

  it('turns the short way round', () => {
    const t = spawn(m.world, 't.tank', 1, 205, 405, 3);
    locoOf(t).faceTowards(-3);
    runTicks(m.world, 6);
    // 3 and -3 are 0.283 apart across the +-pi seam: one step of 0.2, then the rest
    expect(Math.abs(Math.atan2(Math.sin(t.yaw - -3), Math.cos(t.yaw - -3)))).toBeLessThan(1e-9);
  });
});

describe('a stationary unit in the way', () => {
  const templates = [mover('t.tank', TREADS), stubborn('t.stubborn', TREADS)];

  // The corridor leaves one plain row. The ally never moves, so the tank holds short of it: it starts braking when
  // the next cell's footprint touches the ally's (look-ahead of one cell), so it stops about 30 units short, and
  // reports 'blocked' after more than 7 ticks of waiting. It asked the ally to move exactly once per wait.
  it('holds short of it, asks it to move, and reports blocked', () => {
    const m = moveWorld({ map: corridorMap(60), templates });
    const ally = spawn(m.world, 't.stubborn', 1, 255, 105);
    const b = spawn(m.world, 't.tank', 1, 105, 105);
    m.world.step();
    order(b, 505, 105);
    runTicks(m.world, 150);
    const gap = ally.pos.x - b.pos.x;
    expect(gap).toBeGreaterThan(25);
    expect(gap).toBeLessThan(45);
    expect(locoOf(b).state()).toBe('blocked');
    expect(m.aiLog.filter((l) => l === `${ally.id}:moveOutOfTheWay`).length).toBeGreaterThanOrEqual(1);
  });

  it('re-plans after two seconds without finding a way, and keeps holding', () => {
    const m = moveWorld({ map: corridorMap(60), templates });
    const ally = spawn(m.world, 't.stubborn', 1, 255, 105);
    const b = spawn(m.world, 't.tank', 1, 105, 105);
    m.world.step();
    order(b, 505, 105);
    runTicks(m.world, 400);
    expect(ally.pos.x - b.pos.x).toBeGreaterThan(25);
    expect(Math.hypot(b.slots.physics!.velocity.x, b.slots.physics!.velocity.y)).toBeLessThan(0.01);
  });

  it('gets through once the ally steps aside', () => {
    const m = moveWorld({ map: corridorMap(60), templates });
    const ally = spawn(m.world, 't.tank', 1, 255, 105);
    const b = spawn(m.world, 't.tank', 1, 105, 105);
    m.world.step();
    order(b, 405, 105);
    runUntil(m.world, () => locoOf(b).state() === 'arrived', 1500);
    expect(locoOf(b).state()).toBe('arrived');
    expect(m.aiLog).toContain(`${ally.id}:moveOutOfTheWay`);
  });
});

// FI-6: the 2050 pair yields to a cell off the requester's path, Zero Hour keeps the straight step (its recorded state hashes are part of the contract). The same blocked tank, the same
// stubborn ally in the same corridor; only the template ids differ.
describe('asking a blocker to step aside is 2050 only (FI-6)', () => {
  const blockedBy = (prefix: string): { log: string[]; ally: number } => {
    const m = moveWorld({ map: corridorMap(60), templates: [mover(prefix + '.tank', TREADS), stubborn(prefix + '.stubborn', TREADS)] });
    const ally = spawn(m.world, prefix + '.stubborn', 1, 255, 105);
    const b = spawn(m.world, prefix + '.tank', 1, 105, 105);
    m.world.step();
    order(b, 505, 105);
    runTicks(m.world, 150);
    return { log: m.aiLog, ally: ally.id };
  };

  it('a Zero Hour tank asks with the position it stands at and nothing more', () => {
    const { log, ally } = blockedBy('t');
    expect(log.filter((l) => l === `${ally}:moveOutOfTheWay`).length).toBeGreaterThanOrEqual(1);
    expect(log.filter((l) => l.includes(':how:'))).toEqual([]);
  });

  it('a 2050 tank asks the same ally with its route (no cell off it in a one-row corridor: no target) and it is not a guard post', () => {
    const { log, ally } = blockedBy('u2050');
    expect(log).toContain(`${ally}:how:none:idle`);
  });

  it('in the open a 2050 ally is sent to a cell off the route, a Zero Hour one is not sent anywhere', () => {
    for (const [prefix, expected] of [['u2050', true], ['t', false]] as const) {
      const m = moveWorld({ map: flat(80, 60), templates: [mover(prefix + '.tank', TREADS), stubborn(prefix + '.stubborn', TREADS)] });
      const ally = spawn(m.world, prefix + '.stubborn', 1, 255, 105);
      const b = spawn(m.world, prefix + '.tank', 1, 105, 105);
      m.world.step();
      const route = new GamePath();
      route.append(105, 105, 0);
      route.append(405, 105, 0);
      route.setNextOptimized(0, 1);
      expect((m.world.services.pathfinder as PathfinderImpl).askAllyToMove(b, ally, route)).toBe(true);
      const how = m.aiLog.find((l) => l.startsWith(`${ally.id}:how:`));
      if (!expected) { expect(how).toBeUndefined(); continue; }
      const [, , at] = (how as string).split(':');
      const y = Number((at as string).split(',')[1]);
      expect(Math.abs(y - 105)).toBeGreaterThanOrEqual(10); // off the line of the route (the straight step away from the tank stays on it)
    }
  });
});
