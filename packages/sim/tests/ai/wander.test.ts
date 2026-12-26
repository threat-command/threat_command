// ai.wander (docs/components/wander.md): an idle wanderer walks to its position plus a random 5..50 on each axis, and again when it arrives; it never sleeps.
import { describe, expect, it } from 'vitest';
import { cWorld } from '../fixtures/m6bCWorld';

describe('ai.wander', () => {
  it('moves away from where it stood, always toward the north-east quadrant of its position (+5..50 on each axis), and keeps going', () => {
    const w = cWorld();
    const man = w.spawn('fxc.Wanderer', 1, 400, 400);
    const x0 = man.pos.x;
    const y0 = man.pos.y;
    w.step(3);
    const g = man.slots.ai!.goal();
    expect(g.kind).toBe('move');
    if (g.kind === 'move') {
      expect(g.to.x - x0).toBeGreaterThanOrEqual(5);
      expect(g.to.x - x0).toBeLessThanOrEqual(50);
      expect(g.to.y - y0).toBeGreaterThanOrEqual(5);
      expect(g.to.y - y0).toBeLessThanOrEqual(50);
    }
    w.step(400);
    expect(man.pos.x).toBeGreaterThan(x0 + 100); // a new random leg each time it arrives, always up and to the right
    expect(man.pos.y).toBeGreaterThan(y0 + 100);
  });

  it('a unit with ai.basic stays where it is', () => {
    const w = cWorld();
    const man = w.spawn('fxc.Missileer', 1, 400, 400);
    w.step(100);
    expect(man.pos.x).toBe(400);
  });
});
