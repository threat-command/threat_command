// Car bomb (docs/components/car-bomb.md, plan 5.7): a Terrorist walks into a neutral or allied vehicle with a car-bomb weapon set; the vehicle changes to his owner, takes the weapon set and
// the status isCarBomb, and he is used up (carBombMade). A booby trap on the vehicle goes off first. EA ConvertToCarBombCrateCollide.cpp:58-155.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { weaponsOf } from '../../src/combat/slots';
import { hasStatus } from '../../src/core/status';
import { cWorld } from '../fixtures/glaCWorld';

const order = (w: ReturnType<typeof cWorld>, who: SimObject, target: SimObject, player = 1) =>
  w.world.enqueue({ type: 'enterAndCollide', player, objects: [who.id], target: target.id, kind: 'carBomb' });
const rejected = (events: readonly { type: string }[]) => events.filter((e) => e.type === 'commandRejected');

describe('car bomb: the conversion', () => {
  it('a civilian car becomes the Terrorist\'s: owner, car-bomb weapon set (the car-bomb gun), status isCarBomb, the Terrorist is gone', () => {
    const w = cWorld();
    const car = w.spawn('fxgc.Car', 5, 200, 100);
    const terrorist = w.spawn('fxgc.Terrorist', 1, 100, 100);
    expect(weaponsOf(car)?.def('primary')).toBeNull(); // the plain set is unarmed
    order(w, terrorist, car);
    const events = w.until(() => car.owner === 1, 300);
    expect(car.owner).toBe(1);
    expect(events.filter((e) => e.type === 'carBombMade')).toEqual([expect.objectContaining({ vehicle: car.id, by: terrorist.id })]);
    expect(hasStatus(car.status, 'isCarBomb')).toBe(true);
    expect(weaponsOf(car)?.hasWeaponSetCondition?.('carBomb')).toBe(true);
    expect(weaponsOf(car)?.def('primary')?.id).toBe('fxgc.CarBombGun');
    w.step(2);
    expect(hasStatus(terrorist.status, 'destroyed')).toBe(true);
    expect(rejected(events)).toHaveLength(0);
  });

  it('a car of an ally and one of its own owner are accepted too (the button takes neutral and allied targets)', () => {
    for (const owner of [4, 1]) {
      const w = cWorld();
      const car = w.spawn('fxgc.Car', owner, 200, 100);
      const terrorist = w.spawn('fxgc.Terrorist', 1, 100, 100);
      order(w, terrorist, car);
      w.until(() => hasStatus(car.status, 'isCarBomb'), 300);
      expect(car.owner).toBe(1);
      expect(hasStatus(car.status, 'isCarBomb')).toBe(true);
    }
  });

  it('the Terrorist\'s veterancy and name go to the car', () => {
    const w = cWorld();
    const car = w.spawn('fxgc.Car', 5, 200, 100);
    const terrorist = w.world.create('fxgc.Terrorist', 1, { x: 100, y: 100, z: 0 }, 0, { name: 'boomer' });
    w.world.buildComplete(terrorist);
    order(w, terrorist, car);
    w.until(() => car.owner === 1, 300);
    expect(w.world.named('boomer')?.id).toBe(car.id);
  });
});

describe('car bomb: what is refused', () => {
  const refused = (make: (w: ReturnType<typeof cWorld>) => SimObject) => {
    const w = cWorld();
    const target = make(w);
    const terrorist = w.spawn('fxgc.Terrorist', 1, 100, 100);
    order(w, terrorist, target);
    const events = w.step(250);
    return { target, terrorist, events, w };
  };
  it('an enemy car (the button takes neutral and allied targets only)', () => {
    const { target, events, terrorist } = refused((w) => w.spawn('fxgc.Car', 2, 160, 100));
    expect(target.owner).toBe(2);
    expect(rejected(events)).toHaveLength(1);
    expect(hasStatus(terrorist.status, 'destroyed')).toBe(false);
  });
  it('a vehicle without a car-bomb weapon set, an aircraft, an infantry and an unmanned car', () => {
    for (const [template, owner] of [['fxgc.Jeep', 5], ['fxgc.Heli', 5], ['fx.Ranger', 5], ['fxgc.Car', 0]] as const) {
      const { target, events } = refused((w) => w.spawn(template, owner, 160, 100));
      expect(target.owner).toBe(owner);
      expect(hasStatus(target.status, 'isCarBomb')).toBe(false);
      expect(events.filter((e) => e.type === 'carBombMade')).toHaveLength(0);
    }
  });
  it('a car that is a car bomb already', () => {
    const w = cWorld();
    const car = w.spawn('fxgc.Car', 5, 200, 100);
    const first = w.spawn('fxgc.Terrorist', 1, 100, 100);
    order(w, first, car);
    w.until(() => car.owner === 1, 300);
    const second = w.spawn('fxgc.Terrorist', 4, 260, 100);
    order(w, second, car, 4);
    const events = w.step(200);
    expect(events.filter((e) => e.type === 'carBombMade')).toHaveLength(0);
  });
});

describe('car bomb: a booby trap goes off first (EA :121)', () => {
  it('the trapped car blows up in an enemy Terrorist\'s face: the car (100 health, 100 damage) is destroyed, nothing is converted, the Terrorist is hurt (40), the trap is spent', () => {
    const w = cWorld();
    const car = w.spawn('fxgc.Car', 5, 400, 100);
    const rebel = w.spawn('fxgc.Rebel', 1, 340, 100);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [rebel.id], power: 'fxgc.PowerBoobyTrap', target: car.id });
    w.until(() => hasStatus(car.status, 'boobyTrapped'), 300);
    w.world.enqueue({ type: 'move', player: 1, objects: [rebel.id], to: { x: 100, y: 500 } });
    const terrorist = w.spawn('fxgc.Terrorist', 2, 345, 150);
    order(w, terrorist, car, 2);
    const events = w.until(() => hasStatus(car.status, 'destroyed') || hasStatus(car.status, 'isCarBomb'), 300);
    expect(events.filter((e) => e.type === 'boobyTrapDetonated')).toEqual([expect.objectContaining({ target: car.id, victim: terrorist.id })]);
    expect(hasStatus(car.status, 'isCarBomb')).toBe(false);
    expect(car.owner).toBe(5);
    expect(hasStatus(car.status, 'destroyed')).toBe(true);
    expect(hasStatus(car.status, 'boobyTrapped')).toBe(false);
    expect(terrorist.slots.body?.health).toBe(60);
    expect(events.filter((e) => e.type === 'carBombMade')).toHaveLength(0);
  });

  it('the trap\'s own side converts the car without setting it off', () => {
    const w = cWorld();
    const car = w.spawn('fxgc.Car', 5, 400, 100);
    const rebel = w.spawn('fxgc.Rebel', 1, 340, 100);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [rebel.id], power: 'fxgc.PowerBoobyTrap', target: car.id });
    w.until(() => hasStatus(car.status, 'boobyTrapped'), 300);
    const terrorist = w.spawn('fxgc.Terrorist', 1, 345, 150);
    order(w, terrorist, car, 1);
    const events = w.until(() => hasStatus(car.status, 'isCarBomb'), 300);
    expect(events.filter((e) => e.type === 'boobyTrapDetonated')).toHaveLength(0);
    expect(car.owner).toBe(1);
  });
});
