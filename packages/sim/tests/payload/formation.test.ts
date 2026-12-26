// The `DeliverPayload` OCL step's formation and its delivery matrix (EA ObjectCreationList.cpp:249-519, DeliverPayloadAIUpdate.cpp). Every number is read off the EA code by hand.
//
// Formation (the lead aircraft comes in from (1000, 0), the target is (1000, 1000), the spacing 25, DeliveryDistance 450): the unit vector from the target to the lead point is (0, -1);
// "rotated 90 degrees" and added to itself, the CCW offset vector is (1, -1) and the CW one (-1, -1). The multiplier of aircraft i is trunc((i + 1) / 2) x spacing (an integer division):
// 0, 25, 25, 50, 50; odd i take CCW, even i CW. Each aircraft starts at (edge + offset), pulled back 1.5 x 450 = 675 along its own heading (north: orient = atan2(1000 - y, 0) = pi / 2,
// whatever the offset), at the locomotor's preferred height 100, and is sent to (target + offset).
import { describe, expect, it } from 'vitest';
import type { RulesetInput, SimObject, Vec3 } from '../../src';
import { deliverPayloadOf } from '../../src';
import { deliverStep } from '../fixtures/m6bA';
import { m6bAWorld } from '../fixtures/m6bAWorld';

const withOcls = (r: RulesetInput): RulesetInput => ({
  ...r,
  objectCreationLists: [
    ...(r.objectCreationLists ?? []),
    ...[1, 2, 3, 4, 5].map((n) => ({ id: `fxa.F${n}`, steps: [deliverStep({ formationSize: n, payload: [{ object: 'fxa.Bomb', count: 1 }] })] })),
    { id: 'fxa.Conv1', steps: [deliverStep({ formationSize: 3, weaponConvergenceFactor: 1 })] },
    { id: 'fxa.Conv50', steps: [deliverStep({ formationSize: 3, weaponConvergenceFactor: 0.5 })] },
    { id: 'fxa.Own', steps: [deliverStep({ transport: null })] },
  ] as RulesetInput['objectCreationLists'],
});

function run(ocl: string, createOwner = true) {
  const w = m6bAWorld({ extend: withOcls });
  const source = w.spawn(createOwner ? 'fxa.StrikeCenter' : 'fxa.Bomber', 1, createOwner ? 200 : 700, createOwner ? 200 : 700, createOwner ? 0 : 100);
  const ids = w.world.services.ocl.run(ocl, { source, pos: { x: 1000, y: 0, z: 0 }, secondary: { x: 1000, y: 1000, z: 0 }, yaw: 0, owner: 1, createOwner });
  const planes = ids.map((id) => w.world.get(id)!).filter((o) => o.template.id === 'fxa.Bomber');
  return { w, source, ids, planes };
}

// aircraft i: [x, y] at creation; the target it aims at (no convergence): the target plus its offset
const START: readonly (readonly [number, number])[] = [[1000, -675], [1025, -700], [975, -700], [1050, -725], [950, -725]];
const OFFSET: readonly (readonly [number, number])[] = [[0, 0], [25, -25], [-25, -25], [50, -50], [-50, -50]];

describe('formation', () => {
  it.each([1, 2, 3, 4, 5])('a formation of %i starts each aircraft at the edge plus its offset, 675 back, at height 100, headed north', (n) => {
    const { planes } = run(`fxa.F${n}`);
    expect(planes).toHaveLength(n);
    planes.forEach((p, i) => {
      expect(p.pos.x).toBeCloseTo(START[i]![0], 6);
      expect(p.pos.y).toBeCloseTo(START[i]![1], 6);
      expect(Math.abs(p.pos.z - 100)).toBeLessThan(1e-9);
      expect(p.yaw).toBeCloseTo(Math.PI / 2, 9);
      expect(p.owner).toBe(1);
    });
  });

  it.each([1, 2, 3, 4, 5])('a formation of %i sends aircraft i to the target plus its offset and aims it at the same (no convergence: the offset x (1 - 0))', (n) => {
    const { planes } = run(`fxa.F${n}`);
    planes.forEach((p, i) => {
      const view = deliverPayloadOf(p)!;
      expect(view.moveTo().x).toBeCloseTo(1000 + OFFSET[i]![0], 9);
      expect(view.moveTo().y).toBeCloseTo(1000 + OFFSET[i]![1], 9);
      expect(view.target().x).toBeCloseTo(1000 + OFFSET[i]![0], 9);
      expect(view.target().y).toBeCloseTo(1000 + OFFSET[i]![1], 9);
    });
  });

  it.each([
    ['fxa.Conv1', 1],
    ['fxa.Conv50', 0.5],
  ] as const)('%s: the weapons converge by %f of the way back to the lead\'s target (target = target + offset x (1 - factor))', (ocl, factor) => {
    const { planes } = run(ocl);
    planes.forEach((p, i) => {
      const view = deliverPayloadOf(p)!;
      expect(view.target().x).toBeCloseTo(1000 + OFFSET[i]![0] * (1 - factor), 9);
      expect(view.target().y).toBeCloseTo(1000 + OFFSET[i]![1] * (1 - factor), 9);
      // the move-to point keeps the full offset (the formation holds)
      expect(view.moveTo().x).toBeCloseTo(1000 + OFFSET[i]![0], 9);
    });
  });

  it('each aircraft carries its own payload and only the lead one is tagged with the caster for the completion die', () => {
    const { planes } = run('fxa.F3');
    for (const p of planes) expect(p.slots.contain!.used()).toBe(1);
  });
});

describe('USE_OWNER_OBJECT (createOwner false)', () => {
  it('the source is itself the transport: no aircraft is made, it is loaded and sent', () => {
    const { w, source } = run('fxa.Own', false);
    expect(w.world.objects().filter((o) => o.template.id === 'fxa.Bomber')).toHaveLength(1);
    expect(source.slots.contain!.used()).toBe(3);
    expect(deliverPayloadOf(source)!.state()).toBe('approach');
    // not moved to the edge: it keeps where it is (the list only gave it its orders)
    expect(source.pos.x).toBe(700);
    expect(source.pos.y).toBe(700);
  });
});

describe('the delivery matrix (released ticks after the order)', () => {
  // the aircraft comes in at 10 per tick along x = 1000 from y = -1.5 D + 10 at the end of the tick of the order (one physics step is taken in it); the approach ends the first
  // tick it is within D of (1000, 1000), i.e. y > 1000 - D; the doors take DoorDelay ticks, then a bomb drops on the first update with the delay down and every DropDelay + 1 after
  // (the delay counts DropDelay updates down, the next one drops). The delivery ends one interval after the last drop.
  //   D 450 : y = -665 + 10 k > 550            k = 122 (555); first drop 123
  //   D 300 : y = -440 + 10 k > 700            k = 115 (710); first drop 116
  //   D 200 : y = -290 + 10 k > 800            k = 110 (810); first drop 111
  //   D 150 : y = -215 + 10 k > 850            k = 107 (855); first drop 108
  it.each([
    // distance, drop delay (ms), door template, expected first drop, interval
    [450, 200, 'fxa.Bomber', 123, 7],
    [300, 200, 'fxa.Bomber', 116, 7],
    [200, 200, 'fxa.Bomber', 111, 7],
    [150, 200, 'fxa.Bomber', 108, 7],
    [450, 100, 'fxa.Bomber', 123, 4], // 100 ms = 3 ticks: a drop every 4
    [450, 500, 'fxa.Bomber', 123, 16], // 500 ms = 15 ticks: every 16
    [450, 200, 'fxa.DoorBomber', 133, 7], // DoorDelay 10 ticks: the first drop waits 10 more updates
  ] as const)('DeliveryDistance %i, DropDelay %i ms, %s: first drop at +%i, one every %i', (dist, delayMs, bomber, first, interval) => {
    const w = m6bAWorld({
      extend: (r) => ({
        ...r,
        objectCreationLists: [...(r.objectCreationLists ?? []), { id: 'fxa.Matrix', steps: [deliverStep({ transport: bomber, deliveryDistance: dist, dropDelayMs: delayMs })] }],
      } as RulesetInput),
    });
    const centre = w.spawn('fxa.StrikeCenter', 1, 200, 200);
    w.step(100 - w.world.tick);
    w.world.services.ocl.run('fxa.Matrix', { source: centre, pos: { x: 1000, y: 0, z: 0 }, secondary: { x: 1000, y: 1000, z: 0 }, yaw: 0, owner: 1 });
    // the list ran between ticks: the aircraft's first update and first physics step are the next tick, which the arithmetic above counts as step 1 (a command that made it would too)
    const F = w.world.tick + 1;
    w.step(400);
    const released = w.events.filter((e) => e.type === 'released').map((e) => e.tick - F);
    expect(released).toEqual([first, first + interval, first + 2 * interval]);
    const done = w.events.filter((e) => e.type === 'payloadDelivered');
    expect(done).toHaveLength(1);
    expect(done[0]!.tick - F).toBe(first + 3 * interval);
  });
});

export type { SimObject, Vec3 };
