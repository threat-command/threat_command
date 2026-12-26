// Follow-up to stacking.test.ts (tester's finding, 2026-12-12): an aircraft sent again to the point it already holds keeps its spot. The first version took "the first free ring spot" for the
// order and so moved a Mantis that was already hanging on a perfectly good one (two Mantis moved 48 units; the base, which stacked them, moved them 18).
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';
import { stackedPairs } from '../fixtures/stacking';

const ARGENT = 1;
const POINT = { x: 1500, y: 1500 };

const at = (us: SimObject[]): number[][] => us.map((u) => [u.pos.x, u.pos.y]);
const moved = (before: number[][], after: number[][]): number =>
  Math.max(...before.map((b, i) => Math.hypot((b[0] as number) - (after[i]![0] as number), (b[1] as number) - (after[i]![1] as number))));
const fleet = (w: U2050World, template: string, n: number): SimObject[] => Array.from({ length: n }, (_, i) => w.make(`u2050.${template}`, ARGENT, 500 + 90 * i, 500));
const order = (w: U2050World, us: SimObject[], to = POINT): void => w.world.enqueue({ type: 'move', player: ARGENT, objects: us.map((u) => u.id), to });

describe('an order given again to the point an aircraft already holds moves nobody', () => {
  it('two Mantis that hang at the point and are sent there again stay where they are', () => {
    const w = u2050World(5);
    const two = fleet(w, 'Mantis', 2);
    order(w, two);
    w.run(900);
    const settled = at(two);
    order(w, two);
    w.run(600);
    expect(moved(settled, at(two))).toBeLessThan(8);
    expect(stackedPairs(two)).toEqual([]);
  });

  it('six Mantis holding spots, the whole group ordered to the same point again, move less than 8 units', () => {
    const w = u2050World(5);
    const six = fleet(w, 'Mantis', 6);
    order(w, six);
    w.run(900);
    const settled = at(six);
    order(w, six);
    w.run(600);
    expect(moved(settled, at(six))).toBeLessThan(8);
    expect(stackedPairs(six)).toEqual([]);
  });

  it('a player who clicks the same point eight times while the group flies ends on the spots one click gives', () => {
    const calm = u2050World(5);
    const calmSix = fleet(calm, 'Mantis', 6);
    order(calm, calmSix);
    calm.run(1500);
    const w = u2050World(5);
    const six = fleet(w, 'Mantis', 6);
    for (let k = 0; k < 8; k++) {
      order(w, six);
      w.run(40);
    }
    w.run(1500 - 8 * 40);
    expect(moved(at(calmSix), at(six))).toBeLessThan(10);
    expect(stackedPairs(six)).toEqual([]);
  });

  it('a unit sent elsewhere leaves its spot, and the one left behind can then take the point itself', () => {
    const w = u2050World(5);
    const [a, b] = fleet(w, 'Mantis', 2) as [SimObject, SimObject];
    order(w, [a, b]);
    w.run(900);
    order(w, [a], { x: 2200, y: 2200 });
    w.run(900);
    order(w, [b]);
    w.run(600);
    expect(Math.hypot(b.pos.x - POINT.x, b.pos.y - POINT.y)).toBeLessThan(25); // a hover stops up to about 17 units short of the spot it was sent to
    expect(stackedPairs([a, b])).toEqual([]);
  });

  for (const template of ['Bison', 'Ferry']) {
    it(`six ${template} ordered to their point again move less than 8 units`, () => {
      const w = u2050World(5);
      const six = fleet(w, template, 6);
      order(w, six);
      w.run(900);
      const settled = at(six);
      order(w, six);
      w.run(600);
      expect(moved(settled, at(six))).toBeLessThan(8);
      expect(stackedPairs(six)).toEqual([]);
    });
  }
});
