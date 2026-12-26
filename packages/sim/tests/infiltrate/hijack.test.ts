// Hijack (docs/components/hijack.md, plan 5.7, mutation 19): a Hijacker walks into an enemy vehicle, which changes owner; he rides inside and is put back on the ground when the vehicle is
// gone. The rules are EA ConvertToHijackedVehicleCrateCollide.cpp:68-262 and HijackerUpdate.cpp:68-160.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { hasStatus } from '../../src/core/status';
import { hijackRefusal } from '../../src/infiltrate/hijack';
import { cWorld } from '../fixtures/glaCWorld';

const order = (w: ReturnType<typeof cWorld>, hijacker: SimObject, target: SimObject) =>
  w.world.enqueue({ type: 'enterAndCollide', player: 1, objects: [hijacker.id], target: target.id, kind: 'hijack' });
const rejected = (events: readonly { type: string }[]) => events.filter((e) => e.type === 'commandRejected');

describe('hijack: the take-over', () => {
  it('an enemy vehicle changes to the Hijacker\'s owner (hijacked, status hijacked) and the Hijacker rides inside it, hidden', () => {
    const w = cWorld();
    const jeep = w.spawn('fxgc.Jeep', 2, 200, 100);
    const hij = w.spawn('fxgc.Hijacker', 1, 100, 100);
    order(w, hij, jeep);
    const events = w.until(() => jeep.owner === 1, 300);
    expect(jeep.owner).toBe(1);
    expect(events.filter((e) => e.type === 'hijacked')).toEqual([expect.objectContaining({ vehicle: jeep.id, by: hij.id, from: 2, to: 1 })]);
    expect(hasStatus(jeep.status, 'hijacked')).toBe(true);
    expect(rejected(events)).toHaveLength(0);
    // the Hijacker is still alive but hidden: no collisions, masked, unselectable, out of the world's spatial queries
    expect(hasStatus(hij.status, 'destroyed')).toBe(false);
    for (const s of ['noCollisions', 'masked', 'unselectable']) expect(hasStatus(hij.status, s)).toBe(true);
    expect(w.world.services.partition.inRange(hij.pos, 5, 'center2d', (o) => o.id === hij.id)).toHaveLength(0);
  });

  it('follows the vehicle: a moved jeep carries him along', () => {
    const w = cWorld();
    const jeep = w.spawn('fxgc.Jeep', 2, 200, 100);
    const hij = w.spawn('fxgc.Hijacker', 1, 100, 100);
    order(w, hij, jeep);
    w.until(() => jeep.owner === 1, 300);
    w.world.enqueue({ type: 'move', player: 1, objects: [jeep.id], to: { x: 500, y: 300 } });
    w.step(100);
    expect(jeep.pos.x).toBeGreaterThan(260);
    expect(hij.pos.x).toBeCloseTo(jeep.pos.x, 3);
    expect(hij.pos.y).toBeCloseTo(jeep.pos.y, 3);
  });

  it('when the vehicle dies he is put back on the ground, alive and selectable, where it was (mutation 19 is the relation; this is the eject)', () => {
    const w = cWorld();
    const jeep = w.spawn('fxgc.Jeep', 2, 200, 100);
    const hij = w.spawn('fxgc.Hijacker', 1, 100, 100);
    order(w, hij, jeep);
    w.until(() => jeep.owner === 1, 300);
    w.step(5);
    const where = { x: jeep.pos.x, y: jeep.pos.y };
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [jeep.id] });
    w.step(5);
    expect(hasStatus(hij.status, 'destroyed')).toBe(false);
    for (const s of ['noCollisions', 'masked', 'unselectable']) expect(hasStatus(hij.status, s)).toBe(false);
    expect(hij.pos.x).toBeCloseTo(where.x, 0);
    expect(hij.pos.y).toBeCloseTo(where.y, 0);
    expect(w.world.services.partition.inRange(hij.pos, 5, 'center2d', (o) => o.id === hij.id)).toHaveLength(1);
  });

  it('he can hijack again after getting out', () => {
    const w = cWorld();
    const a = w.spawn('fxgc.Jeep', 2, 200, 100);
    const hij = w.spawn('fxgc.Hijacker', 1, 100, 100);
    order(w, hij, a);
    w.until(() => a.owner === 1, 300);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [a.id] });
    w.step(5);
    const b = w.spawn('fxgc.Jeep', 2, hij.pos.x + 60, hij.pos.y);
    order(w, hij, b);
    w.until(() => b.owner === 1, 300);
    expect(b.owner).toBe(1);
  });

  it('a vehicle that cannot eject a pilot uses the Hijacker up', () => {
    const w = cWorld();
    const tank = w.spawn('fx.Tank', 2, 200, 100); // no death.ejectPilot
    const hij = w.spawn('fxgc.Hijacker', 1, 100, 100);
    order(w, hij, tank);
    w.until(() => tank.owner === 1, 300);
    expect(tank.owner).toBe(1);
    w.step(2);
    expect(hasStatus(hij.status, 'destroyed')).toBe(true);
  });

  it('the better veterancy of the two is kept by both', () => {
    const w = cWorld();
    const jeep = w.spawn('fxgc.Jeep', 2, 200, 100);
    const hij = w.spawn('fxgc.Hijacker', 1, 100, 100);
    hij.slots.experience?.setLevel('elite');
    order(w, hij, jeep);
    w.until(() => jeep.owner === 1, 300);
    expect(jeep.slots.experience?.level).toBe('elite');
    expect(hij.slots.experience?.level).toBe('elite');
  });

  it('the Hijacker\'s name goes to the vehicle (scripts keep control of it)', () => {
    const w = cWorld();
    const jeep = w.spawn('fxgc.Jeep', 2, 200, 100);
    const hij = w.world.create('fxgc.Hijacker', 1, { x: 100, y: 100, z: 0 }, 0, { name: 'jacker' });
    w.world.buildComplete(hij);
    expect(w.world.named('jacker')?.id).toBe(hij.id);
    order(w, hij, jeep);
    w.until(() => jeep.owner === 1, 300);
    expect(w.world.named('jacker')?.id).toBe(jeep.id);
  });
});

describe('hijack: what cannot be hijacked (mutation 19: the relation inverted accepts the wrong side)', () => {
  const trial = (target: (w: ReturnType<typeof cWorld>) => SimObject) => {
    const w = cWorld();
    const t = target(w);
    const hij = w.spawn('fxgc.Hijacker', 1, 100, 100);
    order(w, hij, t);
    const events = w.step(250);
    return { w, t, hij, events };
  };
  it('a vehicle of its own owner, of an ally and of a civilian', () => {
    for (const owner of [1, 4, 5]) {
      const { t, events } = trial((w) => w.spawn('fxgc.Jeep', owner, 160, 100));
      expect(t.owner).toBe(owner);
      expect(rejected(events)).toHaveLength(1);
    }
  });
  it('a vehicle immune to capture, an aircraft, a hijacked vehicle', () => {
    for (const template of ['fxgc.Van', 'fxgc.Heli']) {
      const { t, events } = trial((w) => w.spawn(template, 2, 160, 100));
      expect(t.owner).toBe(2);
      expect(rejected(events)).toHaveLength(1);
    }
    const w = cWorld();
    const jeep = w.spawn('fxgc.Jeep', 2, 160, 100);
    const first = w.spawn('fxgc.Hijacker', 1, 100, 100);
    order(w, first, jeep);
    w.until(() => jeep.owner === 1, 300);
    // it is now ours; a USA hijacker taking it back is refused because it is marked hijacked
    const usaHij = w.spawn('fxgc.Hijacker', 2, 160, 160);
    expect(hijackRefusal(w.world, usaHij, jeep, { forbidOwnerPlayer: false, buildingPickup: true, humanOnly: false, pickupScience: null, requiredKindOf: ['vehicle'], forbiddenKindOf: [] })).toBe('invalidTarget');
  });
  it('a structure, an infantry and an unmanned vehicle (owner 0)', () => {
    for (const template of ['fxgc.Hut', 'fx.Ranger']) {
      const { t, events } = trial((w) => w.spawn(template, 2, 160, 100));
      expect(t.owner).toBe(2);
      expect(rejected(events)).toHaveLength(1);
    }
    const { t } = trial((w) => w.spawn('fxgc.Jeep', 0, 160, 100));
    expect(t.owner).toBe(0);
  });
  it('a transport with passengers, but an empty one is taken', () => {
    const cfg = { forbidOwnerPlayer: false, buildingPickup: true, humanOnly: false, pickupScience: null, requiredKindOf: ['vehicle'], forbiddenKindOf: [] as string[] };
    const w = cWorld();
    const bus = w.spawn('fxgc.Bus', 2, 160, 100);
    const hij = w.spawn('fxgc.Hijacker', 1, 100, 100);
    expect(hijackRefusal(w.world, hij, bus, cfg)).toBeNull();
    (bus.slots as { contain?: unknown }).contain = { used: () => 2 };
    expect(hijackRefusal(w.world, hij, bus, cfg)).toBe('invalidTarget');
  });
});
