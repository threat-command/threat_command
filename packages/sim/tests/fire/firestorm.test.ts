// firestormDynamicGeometryInfo and projectileStream (docs/components/firestorm.md, projectile-stream.md). The fixture firestorm grows from radius 10 / height 5 to 60 / 30 in 1,000 ms = 30 ticks,
// then runs back (ReverseAtTransitionTime); it burns for 20 flame damage every 500 ms = 15 ticks. Update k (the k-th tick) has been active k - 1 ticks: radius(k) = 10 + 50 (k - 1) / 30.
import { describe, expect, it } from 'vitest';
import { streamOf } from '../../src/combat/projectileStream';
import { bodyOf } from '../../src/combat/slots';
import { cWorld } from '../fixtures/m6bCWorld';

describe('firestormDynamicGeometryInfo', () => {
  it('grows by the ramp: radius 10 at tick 1, 35 at tick 16, 60 at tick 31 (where it turns round) and back to 10 at tick 62', () => {
    const w = cWorld();
    const f = w.spawn('fxc.Firestorm', 1, 400, 400);
    w.step(1);
    expect(f.geometry.majorRadius).toBeCloseTo(10, 9);
    expect(f.geometry.height).toBeCloseTo(5, 9);
    w.step(15);
    expect(f.geometry.majorRadius).toBeCloseTo(35, 9);
    w.step(15);
    expect(f.geometry.majorRadius).toBeCloseTo(60, 9);
    expect(f.geometry.height).toBeCloseTo(30, 9);
    w.step(31);
    expect(f.geometry.majorRadius).toBeCloseTo(10, 9);
  });

  it('burns what the growing circle passes over: a tank 40 away takes 20 at ticks 15, 30 and 45 (the circle has shrunk back out of reach by 60), 60 in all', () => {
    const w = cWorld();
    w.spawn('fxc.Firestorm', 1, 400, 400);
    const tank = w.spawn('fxc.Tank', 2, 440, 400);
    w.step(14);
    expect(bodyOf(tank)!.health).toBe(400);
    w.step(1);
    expect(bodyOf(tank)!.health).toBe(380);
    w.step(15);
    expect(bodyOf(tank)!.health).toBe(360);
    w.step(15);
    expect(bodyOf(tank)!.health).toBe(340);
    w.step(60);
    expect(bodyOf(tank)!.health).toBe(340);
  });

  it('does not burn what is more than 20 above it, and never itself', () => {
    const w = cWorld();
    const f = w.spawn('fxc.Firestorm', 1, 400, 400);
    const high = w.spawn('fxc.Building', 2, 440, 400, 25); // a building keeps the height it is placed at
    w.step(40);
    expect(bodyOf(high)!.health).toBe(600);
    expect(bodyOf(f)!.health).toBe(1000);
  });
});

describe('projectileStream', () => {
  function dragon() {
    const w = cWorld();
    const d = w.spawn('fxc.Dragon', 1, 400, 400);
    const a = w.spawn('fxc.Building', 2, 500, 400);
    const b = w.spawn('fxc.Building', 2, 400, 500);
    const streams = () => w.world.objects().filter((o) => o.template.id === 'fxc.FlameStream');
    return { w, d, a, b, streams };
  }

  it('one stream per firer and slot, holding the ids of the projectiles it fired (at most 19)', () => {
    const { w, d, a, streams } = dragon();
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [d.id], target: a.id });
    w.step(60);
    expect(streams().length).toBe(1);
    const s = streamOf(streams()[0]!)!;
    expect(s.length()).toBeGreaterThan(3);
    expect(s.length()).toBeLessThanOrEqual(19);
    expect(s.points().length).toBe(s.length());
  });

  it('a change of target breaks the stream with a hole; the points of a hole are the origin', () => {
    const { w, d, a, b, streams } = dragon();
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [d.id], target: a.id });
    w.step(20);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [d.id], target: b.id });
    w.step(17); // the gun turns to the new target (90 degrees at 6 a tick) and fires from tick 36; the last bolts at the old one (which now stop at the building's near face, about x 475) are still flying, so the hole is in the middle of the line
    const pts = streamOf(streams()[0]!)!.points();
    expect(pts.some((p) => p.x === 0 && p.y === 0 && p.z === 0)).toBe(true);
  });

  it('dies with its firer once its last projectile is gone', () => {
    const { w, d, a, streams } = dragon();
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [d.id], target: a.id });
    w.step(40);
    expect(streams().length).toBe(1);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [d.id] });
    w.step(120);
    expect(streams().length).toBe(0);
  });
});
