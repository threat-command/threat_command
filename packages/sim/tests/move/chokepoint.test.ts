// Acceptance criterion 5 (WP-B): the chokepoint scenario, driven directly (the scenario runner picks up
// scenarios/synthetic/chokepoint.json at integration). Plus the helicopter-over-a-ridge scenario.
//
// Chokepoint: 8 tanks west of a cliff wall (column 30 of a 90 x 40 map) with a 6-cell gap, ordered to a point 600
// east. Expectations (plan 10.3), none taken from a run:
//  - every unit ends within 60 of its own claimed goal cell;
//  - every unit passes through the gap (the plain rows are cells 19 and 20 at the wall);
//  - the goal footprints are disjoint (the 3-cell tank footprint, so centres at least 30 apart);
//  - centres stay at least 15 apart from tick 30 on (they start 20 apart);
//  - no unit is still moving at the end ("idle away from its goal").
// Time bound (fixture speed 3 per tick): T = path length / speed * 1.6 + 300. The longest path is from (100,280)
// to the gap (305,200) and on to (700,200): about 220 + 395 = 615 units, so T = 615 / 3 * 1.6 + 300 = 628 ticks, plus 400 for eight units to sort themselves into disjoint goals (an estimate, as plan 10.3 marks it).

import { describe, expect, it } from 'vitest';
import { cliffWall, ridge } from '../../src/map/synthetic';
import { planGroupDestinations } from '../../src/path/groupDest';
import { HELI, TREADS, locoOf, mover, moveWorld, order, spawn } from '../fixtures/move';
import type { SimObject } from '../../src';

const GOAL = { x: 700, y: 200 };
// the group shuffles into spread goals and shoves idle neighbours aside, which free flow does not model: +400 ticks
const T_BOUND = Math.ceil((615 / 3) * 1.6 + 300 + 400);

function chokepoint() {
  const map = cliffWall({ cells: [90, 40], height: 20, x: 300, gapFrom: 170, gapTo: 230 });
  const m = moveWorld({ map, templates: [mover('t.tank', TREADS)] });
  const tanks: SimObject[] = [];
  for (let i = 0; i < 8; i++) tanks.push(spawn(m.world, 't.tank', 1, 100, 140 + i * 20));
  m.world.step();
  const orders = planGroupDestinations(m.pf, tanks, GOAL);
  for (const o of orders) order(o.obj, o.dest.x, o.dest.y);
  return { m, tanks, orders };
}

describe('chokepoint', () => {
  it('claims eight disjoint destinations around the goal, the nearest unit taking the goal itself', () => {
    const { orders } = chokepoint();
    expect(orders).toHaveLength(8);
    // nearest to (700,200) is the unit at y = 200 (index 3: 140 + 3 * 20 = 200)
    expect(orders[0]?.obj.pos.y).toBe(200);
    // its offset from the group centre (itself) is zero, so its destination is the goal cell, nudged at most one cell
    // by EA's tighten step (which walks one cell past a zero-length line)
    expect(Math.hypot((orders[0]?.dest.x ?? 0) - GOAL.x, (orders[0]?.dest.y ?? 0) - GOAL.y)).toBeLessThanOrEqual(16);
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
      const a = orders[i]!.dest;
      const b = orders[j]!.dest;
      expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeGreaterThanOrEqual(30);
    }
  });

  it('gets every unit through the gap to its own goal, spread and never closer than 15', () => {
    const { m, tanks, orders } = chokepoint();
    const gapSeen = new Set<number>();
    let minSep = Infinity;
    const through = tanks.map(() => false);
    const onCliff: number[] = [];
    for (let t = 1; t <= T_BOUND; t++) {
      m.world.step();
      tanks.forEach((u, i) => {
        if (u.pos.x >= 290 && u.pos.x <= 320) {
          through[i] = true;
          // momentum can carry a centre over the edge of the pinched ring for a moment; it is steered straight back
          if (m.pf.grid.type[m.pf.grid.index(Math.floor(u.pos.x / 10), Math.floor(u.pos.y / 10))] !== 0) onCliff[i] = (onCliff[i] ?? 0) + 1;
          expect(u.pos.y).toBeGreaterThan(160);
          expect(u.pos.y).toBeLessThan(240);
        }
      });
      if (t >= 30) {
        for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
          minSep = Math.min(minSep, Math.hypot(tanks[i]!.pos.x - tanks[j]!.pos.x, tanks[i]!.pos.y - tanks[j]!.pos.y));
        }
      }
    }
    void gapSeen;
    expect(through.every(Boolean)).toBe(true);
    expect(Math.max(0, ...onCliff.filter((n) => n !== undefined))).toBeLessThanOrEqual(8);
    expect(minSep).toBeGreaterThanOrEqual(15);
    orders.forEach((o) => {
      expect(Math.hypot(o.obj.pos.x - o.dest.x, o.obj.pos.y - o.dest.y)).toBeLessThan(60);
      expect(locoOf(o.obj).state()).toBe('arrived');
    });
    // final centres at least a footprint apart: the claimed cells were disjoint
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
      expect(Math.max(Math.abs(tanks[i]!.pos.x - tanks[j]!.pos.x), Math.abs(tanks[i]!.pos.y - tanks[j]!.pos.y))).toBeGreaterThanOrEqual(25);
    }
  });

  it('is deterministic: two runs have identical state hashes tick by tick', () => {
    const a = chokepoint();
    const b = chokepoint();
    for (let t = 0; t < 250; t++) {
      expect(a.m.world.step({ hash: true }).hash).toBe(b.m.world.step({ hash: true }).hash);
    }
  });
});

describe('helicopter over a ridge', () => {
  // 2,500 x 600 map, a 120-high ridge across the flight line at x = 1,200 (triangular, 1,200 wide: slope 0.2). The helicopter flies
  // 2,400 units east at speed 4 per tick, acceleration 2/30 ... the fixture's HELI: accelerates 2 per tick^2? No:
  // acceleration is 2, so the ramp is two ticks. Hover height 100 above the surface throughout.
  const map = ridge({ cells: [250, 60], base: 0, height: 120, width: 1200, from: [1200, 0], to: [1200, 600] });

  it('keeps 100 above the ground, including over the ridge crest, and arrives on time', () => {
    const m = moveWorld({ map, templates: [mover('t.heli', HELI, { layer: 'air', geometry: { shape: 'box', majorRadius: 12, minorRadius: 6, height: 8 } })] });
    const h = spawn(m.world, 't.heli', 1, 50, 300);
    m.world.step();
    order(h, 2450, 300);
    let arrived = -1;
    let climbed = false;
    let lowest = Infinity;
    let highest = -Infinity;
    for (let t = 1; t <= 900 && arrived < 0; t++) {
      m.world.step();
      const alt = h.pos.z - m.terrain.heightAt(h.pos.x, h.pos.y);
      if (alt >= 85) climbed = true;
      if (climbed) {
        lowest = Math.min(lowest, alt);
        highest = Math.max(highest, alt);
      }
      if (locoOf(h).state() === 'arrived') arrived = t;
    }
    expect(climbed).toBe(true);
    expect(lowest).toBeGreaterThanOrEqual(85);
    expect(highest).toBeLessThanOrEqual(115);
    // over the crest the helicopter's z is 220, not 100
    expect(arrived).toBeGreaterThan(0);
    expect(Math.hypot(h.pos.x - 2450, h.pos.y - 300)).toBeLessThan(20);
  });
});
