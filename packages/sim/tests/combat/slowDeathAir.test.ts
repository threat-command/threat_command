// slowDeath.jet and slowDeath.helicopter: a jet that falls and blows up where it lands, a helicopter that spirals down and leaves a hulk.
// Spec: docs/components/slow-death-air.md (EA JetSlowDeathBehavior.cpp, HelicopterSlowDeathUpdate.cpp)
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { airWorld } from '../jet/airWorld';
import type { AirWorld } from '../jet/airWorld';

const kill = (w: AirWorld, o: SimObject): void => {
  w.world.damage(o.id, { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1e9, weapon: null });
};
const marks = (w: AirWorld, mark: string): SimObject[] => w.world.objects().filter((o) => o.template.id === `fxb.Mark${mark}`);
const alive = (w: AirWorld, o: SimObject): boolean => !w.events.some((e) => e.type === 'objectDestroyed' && e.id === o.id);

/** A jet at cruise height flying east, then killed. Returns the world and the jet. */
function flyingJet(template: string): { w: AirWorld; jet: SimObject } {
  const w = airWorld();
  const jet = w.create(template, 1, 400, 1000, 0);
  jet.pos.z = 120; // it settles to its preferred height (60) on the way
  w.world.enqueue({ type: 'move', player: 1, objects: [jet.id], to: { x: 2400, y: 1000 } });
  w.run(60);
  return { w, jet };
}

describe('slowDeath.jet', () => {
  it('a jet in the air falls: its height never rises, it keeps its heading but cannot turn, and it never leaves the ground behind it', () => {
    const { w, jet } = flyingJet('fxb.DoomedJet');
    const z0 = jet.pos.z;
    expect(z0).toBeGreaterThan(30);
    const yaw0 = jet.yaw;
    kill(w, jet);
    w.run(1);
    expect(marks(w, 'Initial')).toHaveLength(1); // the initial death effect, at once
    let previous = jet.pos.z;
    let fell = 0;
    for (let i = 0; i < 400 && jet.pos.z > 0.5; i++) {
      w.run(1);
      expect(jet.pos.z).toBeLessThanOrEqual(previous + 1e-9);
      if (jet.pos.z < previous - 1e-9) fell++;
      previous = jet.pos.z;
    }
    expect(fell).toBeGreaterThan(10);
    expect(jet.pos.z).toBeLessThan(1);
    expect(Math.abs(jet.yaw - yaw0)).toBeLessThan(0.05); // no turn rate left
    expect(z0).toBeGreaterThan(jet.pos.z);
  });

  it('the effects come in order: initial at once, secondary 21 ticks later, hit-ground when it lands, the final blow-up 30 ticks after that, then it is gone', () => {
    const { w, jet } = flyingJet('fxb.DoomedJet');
    kill(w, jet);
    const t0 = w.world.tick;
    w.run(1);
    expect(marks(w, 'Initial')).toHaveLength(1);
    expect(marks(w, 'Secondary')).toHaveLength(0);
    expect(marks(w, 'HitGround')).toHaveLength(0);
    // the secondary effect, 700 ms (21 ticks) after the first
    w.until(() => marks(w, 'Secondary').length === 1, 60);
    const secondaryAt = w.world.tick - t0;
    expect(secondaryAt).toBeGreaterThanOrEqual(21);
    expect(secondaryAt).toBeLessThanOrEqual(23);
    // it is still in the air at that point, so no ground effect yet
    expect(jet.pos.z).toBeGreaterThan(5);
    expect(marks(w, 'HitGround')).toHaveLength(0);
    w.until(() => marks(w, 'HitGround').length === 1, 400);
    const hit = w.world.tick;
    expect(jet.pos.z).toBeLessThan(1);
    expect(marks(w, 'Final')).toHaveLength(0);
    expect(alive(w, jet)).toBe(true);
    w.run(29);
    expect(marks(w, 'Final')).toHaveLength(0);
    w.run(1);
    expect(marks(w, 'Final')).toHaveLength(1); // DelayFinalBlowUpFromHitGround 1000 ms = 30 ticks
    expect(w.world.tick - hit).toBe(30);
    w.run(2);
    expect(w.events.some((e) => e.type === 'objectDestroyed' && e.id === jet.id)).toBe(true);
    expect(marks(w, 'GroundDeath')).toHaveLength(0);
  });

  it('a jet on the ground just goes up: the ground-death effect, no fall, destroyed at once', () => {
    const w = airWorld();
    const jet = w.create('fxb.DoomedJet', 1, 600, 600, 0);
    kill(w, jet);
    w.run(2);
    expect(marks(w, 'GroundDeath')).toHaveLength(1);
    expect(marks(w, 'Initial')).toHaveLength(0);
    expect(w.events.some((e) => e.type === 'objectDestroyed' && e.id === jet.id)).toBe(true);
  });

  it('the fall speed follows FallHowFast: with 50 % the lift cap is half of gravity and the jet lands when d = 1/2 x (g/2) x t^2 says', () => {
    const fall = (): number => {
      const { w, jet } = flyingJet('fxb.DoomedJet');
      kill(w, jet);
      const t0 = w.world.tick;
      const r = w.until(() => jet.pos.z < 1, 600);
      expect(r.ok).toBe(true);
      return w.world.tick - t0;
    };
    const t = fall();
    // lift cap = -g x (1 - 0.5) = half of gravity: d = 1/2 x (g/2) x t^2 -> t = sqrt(4 d / g) with g = 64/900 per tick^2 = 0.0711, from the jet's cruise height (60)
    const g = 64 / 900;
    const expected = Math.sqrt((4 * 61) / g);
    expect(t).toBeGreaterThan(expected * 0.7);
    expect(t).toBeLessThan(expected * 1.3);
  });
});

describe('slowDeath.helicopter', () => {
  it('a helicopter spirals down: it spins about its axis, falls, drifts on a curve and the blade comes off 30 ticks after the death', () => {
    const w = airWorld();
    const heli = w.create('fxb.DoomedHeli', 1, 800, 800, 0);
    heli.pos.z = 100;
    w.world.enqueue({ type: 'move', player: 1, objects: [heli.id], to: { x: 1500, y: 800 } });
    w.run(40);
    const startZ = heli.pos.z;
    const yaw0 = heli.yaw;
    kill(w, heli);
    const t0 = w.world.tick;
    w.run(10);
    expect(Math.abs(heli.yaw - yaw0)).toBeGreaterThan(0.3); // it spins (90 deg/s is 0.052 rad a tick, more as the spin rate ping-pongs up)
    expect(heli.pos.z).toBeLessThan(startZ);
    expect(marks(w, 'Blade')).toHaveLength(0);
    w.until(() => marks(w, 'Blade').length === 1, 60);
    expect(w.world.tick - t0).toBeGreaterThanOrEqual(29);
    expect(w.world.tick - t0).toBeLessThanOrEqual(32);
  });

  it('it comes down, the hit-ground effect runs, it is held, and 30 ticks later the final effect runs, a hulk is left and the helicopter is destroyed', () => {
    const w = airWorld();
    const heli = w.create('fxb.DoomedHeli', 1, 800, 800, 0);
    heli.pos.z = 100;
    w.world.enqueue({ type: 'move', player: 1, objects: [heli.id], to: { x: 1500, y: 800 } });
    w.run(40);
    kill(w, heli);
    w.until(() => marks(w, 'HitGround').length === 1, 600);
    const hitAt = w.world.tick;
    expect(heli.pos.z).toBeLessThan(2);
    expect(marks(w, 'Final')).toHaveLength(0);
    expect(heli.disabled[0] ?? 0).not.toBe(0); // held where it came down: the hulk stays and nothing flies it any more
    w.run(20);
    w.until(() => marks(w, 'Final').length === 1, 60);
    expect(w.world.tick - hitAt).toBeGreaterThanOrEqual(30);
    expect(w.world.tick - hitAt).toBeLessThanOrEqual(33);
    const where = { x: heli.pos.x, y: heli.pos.y };
    w.run(2);
    expect(w.events.some((e) => e.type === 'objectDestroyed' && e.id === heli.id)).toBe(true);
    const hulks = w.world.objects().filter((o) => o.template.id === 'fxb.Hulk');
    expect(hulks).toHaveLength(1);
    expect(Math.hypot((hulks[0] as SimObject).pos.x - where.x, (hulks[0] as SimObject).pos.y - where.y)).toBeLessThan(2) // the hulk is left where the helicopter was;
  });
});
