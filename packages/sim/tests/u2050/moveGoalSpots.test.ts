// A person's move order ends early for some units of a big group (solar.io: "Units walk away under fire", and units that stop when ordered). The cause is the goal spot, not the pathfinder's
// search budget: a move order sends every unit to the same point, each unit claims a cell of its own near it (`claimGoal`, the square spiral of path/goalCells.ts), and the spiral gives up
// after 400 cells. A group of big vehicles (a 5 x 5 cell footprint each) fills those 400 cells with about 20 units; the rest keep a claim on the cell someone else holds, their path request
// finds its goal taken and no free cell within the 400 either (`startMove` -> `fallback`, path/queue.ts), the answer is `unreachable`, and `MoveToState` takes that for the end of the order.
// The units go idle where they stand, far from the goal, with nothing in their way. Reproduced with no enemies at all (the first two tests), then in the army fixture of the move-and-fire
// tests, where a death makes the whole crowd ask again (the wreck is a new obstacle) and every unit without a spot of its own is answered `unreachable`.
import { afterEach, describe, expect, it } from 'vitest';
import { buildArmyMove } from '../fixtures/armyMove';
import type { Army } from '../fixtures/armyMove';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;

let restore: (() => void) | null = null;
afterEach(() => { restore?.(); restore = null; });

/** Counts the pathfinder's `unreachable` answers (per unit) while the test runs: the answer is read through `status`, which the locomotion polls until it is ready. */
function watchUnreachable(world: { services: { pathfinder: unknown } }): Map<number, number> {
  const pf = world.services.pathfinder as { request: (...a: never[]) => number; status: (h: number) => string };
  const owner = new Map<number, number>();
  const realRequest = pf.request.bind(pf) as (obj: { id: number }, goal: unknown, opts: unknown) => number;
  const realStatus = pf.status.bind(pf);
  const answers = new Map<number, number>();
  pf.request = ((obj: { id: number }, goal: unknown, opts: unknown) => {
    const h = realRequest(obj, goal, opts);
    owner.set(h, obj.id);
    return h;
  }) as never;
  pf.status = (h: number) => {
    const s = realStatus(h);
    if (s === 'unreachable') answers.set(owner.get(h)!, (answers.get(owner.get(h)!) ?? 0) + 1);
    return s;
  };
  restore = () => { pf.request = realRequest as never; pf.status = realStatus; };
  return answers;
}

const onTheMove = (a: Army, ids?: readonly number[]): number[] => a.units.filter((u) => (ids === undefined || ids.includes(u.id)) && u.slots.ai!.stateName() === 'moveTo').map((u) => u.id);

describe('a move order of a big group: every unit keeps its order and its own goal spot', () => {
  it('24 Anvils asking for one point each get a goal spot of their own: no two footprints overlap', () => {
    const w = u2050World(1);
    const pf = w.world.services.pathfinder;
    const anvils = Array.from({ length: 24 }, (_, i) => w.make('u2050.Anvil', ARGENT, 100 + (i % 8) * 40, 100 + Math.floor(i / 8) * 40));
    const spots = anvils.map((u) => pf.claimGoal(u, { x: 900, y: 900 }));
    // an Anvil's footprint is 5 x 5 cells of 10 units, centred on a cell: two claims clash when they are less than 50 apart on both axes
    const clashes: string[] = [];
    for (let i = 0; i < spots.length; i++) {
      for (let j = i + 1; j < spots.length; j++) {
        if (Math.abs(spots[i]!.x - spots[j]!.x) < 50 && Math.abs(spots[i]!.y - spots[j]!.y) < 50) clashes.push(`${i}+${j}`);
      }
    }
    expect(clashes).toEqual([]);
  });

  it('24 Anvils on one plain move, nothing in the way: all are still on their move 20 ticks later and the pathfinder answers none of them "unreachable"', () => {
    const w = u2050World(1);
    const answers = watchUnreachable(w.world);
    const anvils = Array.from({ length: 24 }, (_, i) => w.make('u2050.Anvil', ARGENT, 250 - (i % 6) * 40, 260 + Math.floor(i / 6) * 40));
    w.world.enqueue({ type: 'move', player: ARGENT, objects: anvils.map((u) => u.id), to: { x: 900, y: 400 } }, 'player');
    w.run(20);
    expect([...answers.keys()]).toEqual([]);
    expect(anvils.filter((u) => u.slots.ai!.stateName() !== 'moveTo').map((u) => u.id)).toEqual([]);
  }, 600_000);
});

describe('the army fixture: 48 turreted vehicles, one plain move down a road between armed enemies', () => {
  it('nothing is told "unreachable" and nobody leaves the move in the first 30 ticks (no deaths)', () => {
    const a = buildArmyMove({ retaliation: false, invulnerable: true });
    const answers = watchUnreachable(a.w.world);
    a.order();
    for (let t = 0; t < 30; t++) a.tick();
    expect([...answers.keys()]).toEqual([]);
    expect(onTheMove(a)).toHaveLength(48);
  }, 600_000);

  it('a second order to the units still moving (tick 90) ends no unit\'s move within 3 ticks (no deaths), at Retaliation on or off', () => {
    for (const retaliation of [false, true]) {
      const a = buildArmyMove({ retaliation, invulnerable: true });
      a.order();
      for (let t = 0; t < 90; t++) a.tick();
      const moving = onTheMove(a);
      const answers = watchUnreachable(a.w.world);
      a.order(a.units.filter((u) => moving.includes(u.id)));
      for (let t = 0; t < 3; t++) a.tick();
      expect([...answers.keys()], `retaliation ${retaliation}`).toEqual([]);
      expect(onTheMove(a, moving), `retaliation ${retaliation}`).toHaveLength(moving.length);
      restore?.();
      restore = null;
    }
  }, 600_000);

  it('a death on the road (a wreck: a new obstacle, so the crowd asks for its paths again) is answered "unreachable" to no unit', () => {
    const a = buildArmyMove({ retaliation: true });
    const answers = watchUnreachable(a.w.world);
    a.order();
    let firstDeath: number | null = null;
    for (let t = 0; t < 300; t++) {
      a.tick();
      if (firstDeath === null && a.units.some((u) => a.w.world.get(u.id) === undefined)) firstDeath = t;
    }
    expect(firstDeath, 'the world is lethal: a vehicle dies on the way').not.toBeNull();
    expect([...answers.keys()]).toEqual([]);
  }, 600_000);
});
