// A fixed-wing jet with a top speed of 5 a tick was measured at 7.06 a tick. That is the engine's EA quirk (physics.md R9: `getForwardSpeed2D` multiplies velocity and heading component by
// component, PhysicsUpdate.cpp:963), which the locomotor steers on, so on a diagonal a jet (as every ground unit) accelerates until it reads 5 and truly moves at 5 * sqrt 2. Kept.
import { describe, expect, it } from 'vitest';
import { airborne } from '../fixtures/airfieldRefill';
import { u2050World } from '../fixtures/u2050';

/** The fastest level step of a Shade sent from the middle of the map by (dx, dy), over its straight run. */
function topSpeed(dx: number, dy: number): number {
  const w = u2050World(3, undefined, 600);
  const deck = w.make('u2050.FlightDeck', 1, 800, 800);
  const shade = airborne(w, deck, 0);
  shade.pos.x = 1000;
  shade.pos.y = 1000;
  w.world.enqueue({ type: 'move', player: 1, objects: [shade.id], to: { x: 1000 + dx, y: 1000 + dy } });
  let top = 0;
  let { x, y } = shade.pos;
  for (let i = 0; i < 400; i++) {
    w.run(1);
    top = Math.max(top, Math.hypot(shade.pos.x - x, shade.pos.y - y));
    ({ x, y } = shade.pos);
  }
  return top;
}

describe('jet speed against heading', () => {
  it('is its locomotor\'s 5 a tick along an axis', () => {
    expect(topSpeed(4000, 0)).toBeCloseTo(5, 0);
  });
  it('is 5 * sqrt 2 on a diagonal', () => {
    expect(topSpeed(3000, 3000)).toBeCloseTo(5 * Math.SQRT2, 0);
  });
});
