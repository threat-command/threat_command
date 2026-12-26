// guardArea (docs/components/guard-area.md; EA AIGuardMachine over a polygon) and the followPath command (docs/components/skirmish-ai.md; groupFollowWaypointPath).

import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { aiWorld } from '../aiplayer/helpers';
import type { AiWorld } from '../aiplayer/helpers';

const world = (): AiWorld => aiWorld({ controllers: false });
const guardOrder = (w: AiWorld, o: SimObject, area = 'InnerPerimeter2') => w.world.enqueue({ type: 'guardArea', player: 1, objects: [o.id], area }, 'ai');
const dist = (a: SimObject, x: number, y: number): number => Math.hypot(a.pos.x - x, a.pos.y - y);

describe('guardArea over InnerPerimeter2, the square (950,950)-(1150,1150)', () => {
  it('an enemy that comes inside the polygon is engaged and killed', () => {
    const w = world();
    const tank = w.create('fx.Tank', 1, 1000, 1000);
    const intruder = w.create('fx.Dozer', 2, 1120, 1120);
    w.step();
    guardOrder(w, tank);
    w.step(400);
    expect(w.of('objectDied').map((e) => e.victim)).toContain(intruder.id);
  });

  it('an enemy outside the polygon is ignored even when it is within the unit\'s weapon range and vision', () => {
    const w = world();
    const tank = w.create('fx.Tank', 1, 1000, 1000);
    const outsider = w.create('fx.Dozer', 2, 1000, 900); // 100 away, outside the square
    w.step();
    guardOrder(w, tank);
    w.step(400);
    expect(w.of('objectDied')).toHaveLength(0);
    expect(outsider.slots.body?.health).toBeGreaterThan(0);
  });

  it('after the fight the unit walks back to the middle of the polygon and guards again', () => {
    const w = world();
    const tank = w.create('fx.Tank', 1, 1000, 1000);
    w.create('fx.Dozer', 2, 960, 1140);
    w.step();
    guardOrder(w, tank);
    w.step(700);
    expect(w.of('objectDied')).toHaveLength(1);
    // the middle is (1050,1050), where the command centre of the fixture would stand; the tank ends close to it
    expect(dist(tank, 1050, 1050)).toBeLessThan(40);
    expect(tank.slots.ai?.stateName()).toMatch(/guardArea|behaviour/);
  });

  it('a unit outside the polygon starts by walking to the middle (EA passes through the return state first)', () => {
    const w = world();
    const tank = w.create('fx.Tank', 1, 700, 700);
    w.step();
    guardOrder(w, tank);
    w.step(900);
    expect(dist(tank, 1050, 1050)).toBeLessThan(60);
    expect(tank.slots.ai?.stateName()).toMatch(/guardArea|behaviour/);
  });

  it('an unknown area is rejected', () => {
    const w = world();
    const tank = w.create('fx.Tank', 1, 1000, 1000);
    w.step();
    guardOrder(w, tank, 'Nowhere');
    w.step(2);
    expect(w.of('commandRejected', { reason: 'invalidTarget' })).toHaveLength(1);
  });

  it('a new order ends the guard', () => {
    const w = world();
    const tank = w.create('fx.Tank', 1, 1000, 1000);
    w.step();
    guardOrder(w, tank);
    w.step(5);
    w.world.enqueue({ type: 'stop', player: 1, objects: [tank.id] });
    w.step(2);
    expect(tank.slots.ai?.stateName()).toBe('idle');
  });

  it('a unit without a weapon guards without attacking', () => {
    const w = world();
    const dozer = w.create('fx.Dozer', 1, 1000, 1000);
    w.create('fx.Dozer', 2, 1100, 1100);
    w.step();
    guardOrder(w, dozer);
    w.step(300);
    expect(w.of('objectDied')).toHaveLength(0);
  });
});

describe('followPath', () => {
  // Center1 runs (600,600) (400,400) (220,220), the approach to start 1
  const follow = (w: AiWorld, ids: number[], path: string) => w.world.enqueue({ type: 'followPath', player: 1, objects: ids, path, asGroup: false }, 'ai');

  it('the group joins the path at the waypoint nearest its middle and follows the links to the end', () => {
    const w = world();
    const a = w.create('fx.Tank', 1, 650, 650);
    const b = w.create('fx.Tank', 1, 700, 700);
    w.step();
    follow(w, [a.id, b.id], 'Center1');
    w.step(1200);
    expect(dist(a, 220, 220)).toBeLessThan(40);
    expect(dist(b, 220, 220)).toBeLessThan(60);
  });

  it('it starts from the nearest waypoint, not the first: a group that is already past (600,600) does not go back to it', () => {
    const w = world();
    const a = w.create('fx.Tank', 1, 380, 380);
    w.step();
    follow(w, [a.id], 'Center1');
    w.step(5);
    // heading for (400,400) (the nearest) and on to (220,220): never towards (600,600)
    expect(a.pos.x).toBeLessThan(400);
  });

  it('"as a team" the units clump: they move at the slowest member\'s speed, so a fast and a slow unit reach the end together; alone, the fast one is there far ahead (AIStates.cpp:4014-4240)', () => {
    const arrival = (asGroup: boolean): number[] => {
      const w = world();
      const fast = w.create('fx.Tank', 1, 650, 650);
      const slow = w.create('fx.Ranger', 1, 660, 660);
      w.step();
      w.world.enqueue({ type: 'followPath', player: 1, objects: [fast.id, slow.id], path: 'Center1', asGroup }, 'ai');
      const at: number[] = [-1, -1];
      for (let t = 0; t < 3000; t++) {
        w.step();
        if (at[0] === -1 && dist(fast, 220, 220) < 60) at[0] = t;
        if (at[1] === -1 && dist(slow, 220, 220) < 60) at[1] = t;
      }
      return at;
    };
    const alone = arrival(false);
    const team = arrival(true);
    expect(alone[0]).toBeGreaterThan(0);
    expect(alone[1]).toBeGreaterThan(0);
    expect(team[0]).toBeGreaterThan(0);
    expect(team[1]).toBeGreaterThan(0);
    expect(Math.abs(alone[1] - alone[0])).toBeGreaterThan(100); // the fixture units really do differ in speed
    expect(Math.abs(team[1] - team[0])).toBeLessThan(60);
  });

  it('a label that names no path is rejected', () => {
    const w = world();
    const a = w.create('fx.Tank', 1, 650, 650);
    w.step();
    follow(w, [a.id], 'Nowhere9');
    w.step(2);
    expect(w.of('commandRejected', { reason: 'invalidTarget' })).toHaveLength(1);
  });

  it('only the player\'s own live objects take the order', () => {
    const w = world();
    const mine = w.create('fx.Tank', 1, 650, 650);
    const theirs = w.create('fx.Tank', 2, 660, 660);
    w.step();
    follow(w, [mine.id, theirs.id], 'Center1');
    w.step(30);
    expect(w.of('commandRejected', { reason: 'notOwner' }).length).toBeGreaterThan(0);
    expect(dist(theirs, 660, 660)).toBeLessThan(2);
  });
});
