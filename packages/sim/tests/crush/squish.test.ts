// squish (SquishCollide.cpp:67-135; docs/components/squish.md). A tank (crusher level 2) drives east along y = 400 from x = 300; the infantry stands on its line.
// Expected outcomes are derived from the rules: enemy, crusher level above 0, bodies touch, crusher moving toward the victim.
import { describe, expect, it } from 'vitest';
import { hasStatus } from '../../src';
import { bodyTouches } from '../../src/crush';
import { c6World } from '../fixtures/c6World';

const dead = (o: { status: Uint32Array }): boolean => hasStatus(o.status, 'dying') || hasStatus(o.status, 'destroyed');

function drive(w: ReturnType<typeof c6World>, crusher: { id: number }, owner: number, toX = 700): void {
  w.world.enqueue({ type: 'move', player: owner, objects: [crusher.id], to: { x: toX, y: 400 } });
}

describe('squish', () => {
  it('SQ1: an enemy crusher driving into infantry kills it with the crushed death (GEN-C-Q1)', () => {
    const w = c6World();
    const victim = w.make('fx.zC6.Squishy', 1, 360, 400);
    const tank = w.make('fx.zC6.Crusher', 2, 300, 400);
    drive(w, tank, 2);
    let killedBy: string | null = null;
    for (let i = 0; i < 200 && killedBy === null; i++) {
      for (const e of w.world.step().events) if (e.type === 'objectDied' && e.victim === victim.id && e.deathType === 'crushed' && e.killer === tank.id) killedBy = 'died';
    }
    expect(dead(victim)).toBe(true);
    expect(killedBy).toBe('died');
    expect(w.hp(tank)).toBe(400);
  });

  it('SQ2: a crusher level of 0 squishes nothing and is held back by the infantry in its way (mutation 23)', () => {
    const w = c6World();
    const victim = w.make('fx.zC6.Squishy', 1, 360, 400);
    const light = w.make('fx.zC6.Light', 2, 300, 400);
    drive(w, light, 2);
    w.step(200);
    expect(dead(victim)).toBe(false);
    expect(light.pos.x).toBeLessThan(360); // it never got past the infantry: without a crusher level it neither drives through nor kills
  });

  it('SQ3: the crusher\'s allies are not squished', () => {
    const w = c6World();
    const friend = w.make('fx.zC6.Squishy', 2, 360, 400);
    const tank = w.make('fx.zC6.Crusher', 2, 300, 400);
    drive(w, tank, 2);
    w.step(200);
    expect(dead(friend)).toBe(false);
  });

  it('SQ4: a victim behind the crusher is not squished even though their bodies touch', () => {
    const w = c6World();
    const tank = w.make('fx.zC6.Crusher', 2, 300, 400);
    const behind = w.make('fx.zC6.Squishy', 1, 288, 400); // inside the tank\'s 30 x 20 footprint, west of its centre
    expect(bodyTouches(tank, behind)).toBe(true);
    drive(w, tank, 2);
    w.step(5);
    expect(dead(behind)).toBe(false);
  });

  it('SQ5: infantry beside the tank\'s path, out of reach of its body, survives', () => {
    const w = c6World();
    const aside = w.make('fx.zC6.Squishy', 1, 360, 430); // 30 from the line; the tank is 10 wide each side
    const tank = w.make('fx.zC6.Crusher', 2, 300, 400);
    drive(w, tank, 2);
    w.step(200);
    expect(dead(aside)).toBe(false);
  });
});

describe('squish, forced contact (the crusher level is what decides)', () => {
  /** Pushes the object east 2 units a tick with a matching velocity, bypassing the pathfinder, for `ticks` ticks. */
  function shove(w: ReturnType<typeof c6World>, o: { pos: { x: number }; slots: { physics?: { velocity: { x: number } } } }, ticks: number): void {
    for (let i = 0; i < ticks; i++) {
      o.pos.x += 2;
      o.slots.physics!.velocity.x = 2;
      w.step();
    }
  }

  it('SQ7: shoved into an enemy infantryman, a level 2 tank squishes it and a level 0 tank does not (mutation 23)', () => {
    const w = c6World();
    const victimA = w.make('fx.zC6.Squishy', 1, 360, 400);
    const crusher = w.make('fx.zC6.Crusher', 2, 320, 400);
    const victimB = w.make('fx.zC6.Squishy', 1, 360, 700);
    const light = w.make('fx.zC6.Light', 2, 320, 700);
    shove(w, crusher, 25);
    shove(w, light, 25);
    expect(dead(victimA)).toBe(true);
    expect(dead(victimB)).toBe(false);
    expect(light.pos.x).toBeGreaterThan(360); // it really went through the infantryman's spot
  });
});

describe('bodyTouches (the victim counts as a circle of radius 1)', () => {
  it('SQ6: against an oriented box crusher: 1.0 beyond the edge touches, more does not', () => {
    const w = c6World();
    const tank = w.make('fx.zC6.Crusher', 2, 400, 400); // 15 x 10 half sizes
    const at = (x: number, y: number) => w.make('fx.zC6.Squishy', 1, x, y);
    expect(bodyTouches(tank, at(416, 400))).toBe(true); // 1 beyond the east edge
    expect(bodyTouches(tank, at(416.5, 400))).toBe(false);
    expect(bodyTouches(tank, at(400, 411))).toBe(true);
    expect(bodyTouches(tank, at(400, 411.5))).toBe(false);
    expect(bodyTouches(tank, at(416, 411))).toBe(false); // the corner: sqrt(2) away
  });
});
