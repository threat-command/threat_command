// `productionExit.default`, `.queue` and `.supplyCenter` (WP-A; plan 3.3, 6.4; docs/components/production-exit.md).
// Values by hand from the fixture: create point (35, 0), natural rally point (70, 0), object-local, through the producer's yaw.
import { describe, expect, it } from 'vitest';
import type { Component, ComponentFactory, SimObject, SupplyTruckSlot } from '../../src';
import { aWorld, baseARuleset } from '../fixtures/baseA';
import { exitOf } from '../../src/production';

const at = (a: ReturnType<typeof aWorld>, template: string, x: number, y: number, yaw = 0): SimObject => a.world.create(template, 1, { x, y, z: 0 }, yaw);
const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

describe('where a unit appears', () => {
  it('the create point and the natural rally point turn with the producer\'s yaw', () => {
    const a = aWorld();
    const barracks = at(a, 'fx.Barracks', 300, 300, Math.PI / 2); // facing +y: local +x is world +y
    const exit = exitOf(barracks)!;
    expect(exit.createPoint().x).toBeCloseTo(300, 4);
    expect(exit.createPoint().y).toBeCloseTo(335, 4);
    expect(exit.naturalRally().x).toBeCloseTo(300, 4);
    expect(exit.naturalRally().y).toBeCloseTo(370, 4);
  });

  it('a produced unit takes the producer\'s yaw and is on the ground at the create point', () => {
    const a = aWorld();
    const barracks = at(a, 'fx.Barracks', 300, 300, Math.PI / 2);
    at(a, 'fx.PowerPlant', 600, 600);
    a.world.enqueue({ type: 'train', player: 1, objects: [barracks.id], template: 'fx.Ranger' });
    a.step(150);
    const unit = a.world.get(a.ofType('unitProduced')[0]!.id)!;
    expect(unit.yaw).toBeCloseTo(Math.PI / 2, 6);
    expect(unit.pos.x).toBeCloseTo(300, 4);
    expect(unit.pos.y).toBeCloseTo(335, 4);
    expect(unit.pos.z).toBe(0);
  });
});

describe('the rally point', () => {
  it('setRally stores a point per producer, hashed, and null clears it', () => {
    const a = aWorld();
    const one = at(a, 'fx.Barracks', 300, 300);
    const two = at(a, 'fx.Barracks', 500, 300);
    const before = a.world.hash();
    a.world.enqueue({ type: 'setRally', player: 1, objects: [one.id], to: { x: 321, y: 123 } });
    a.step(1);
    expect(one.slots.exit?.rally()).toEqual({ x: 321, y: 123 });
    expect(two.slots.exit?.rally()).toBeNull();
    expect(a.world.hash()).not.toBe(before);
    a.world.enqueue({ type: 'setRally', player: 1, objects: [one.id], to: null });
    a.step(1);
    expect(one.slots.exit?.rally()).toBeNull();
  });

  it('setRally on an object without an exit is rejected', () => {
    const a = aWorld();
    const plant = at(a, 'fx.PowerPlant', 300, 300);
    a.world.enqueue({ type: 'setRally', player: 1, objects: [plant.id], to: { x: 1, y: 1 } });
    a.step(1);
    expect(a.ofType('commandRejected').map((e) => e.reason)).toEqual(['invalidTarget']);
  });

  it('a produced ground unit walks to the natural rally point, then to the rally point', () => {
    const a = aWorld();
    const barracks = at(a, 'fx.Barracks', 300, 300);
    at(a, 'fx.PowerPlant', 900, 600);
    a.world.enqueue({ type: 'setRally', player: 1, objects: [barracks.id], to: { x: 370, y: 450 } });
    a.world.enqueue({ type: 'train', player: 1, objects: [barracks.id], template: 'fx.Ranger' });
    a.step(150);
    const unit = a.world.get(a.ofType('unitProduced')[0]!.id)!;
    let sawNatural = false;
    for (let i = 0; i < 400; i++) {
      a.step(1);
      if (dist(unit.pos, { x: 370, y: 300 }) < 12) sawNatural = true;
    }
    expect(sawNatural).toBe(true);
    expect(dist(unit.pos, { x: 370, y: 450 })).toBeLessThan(25);
  });

  it('with no rally point a queue-exit unit stops at the natural rally point', () => {
    const a = aWorld();
    const barracks = at(a, 'fx.Barracks', 300, 300);
    at(a, 'fx.PowerPlant', 900, 600);
    a.world.enqueue({ type: 'train', player: 1, objects: [barracks.id], template: 'fx.Ranger' });
    a.step(150 + 200);
    const unit = a.world.get(a.ofType('unitProduced')[0]!.id)!;
    expect(dist(unit.pos, { x: 370, y: 300 })).toBeLessThan(25);
  });
});

describe('queue exit gating', () => {
  it('a door is available while bursting or when the delay has run out, and not in between', () => {
    const a = aWorld();
    const barracks = at(a, 'fx.Barracks', 300, 300); // burst 1, delay 9
    at(a, 'fx.PowerPlant', 900, 600);
    const exit = barracks.slots.exit!;
    const tank = a.world.content.template('fx.Ranger')!;
    expect(exit.reserveDoor(tank)).toBe(0); // the burst unit
    a.world.enqueue({ type: 'train', player: 1, objects: [barracks.id], template: 'fx.Ranger' });
    a.step(150);
    expect(a.ofType('unitProduced')).toHaveLength(1);
    expect(exit.reserveDoor(tank)).toBeNull(); // the delay of 9 ticks started at tick 150
    a.step(8); // tick 158
    expect(exit.reserveDoor(tank)).toBeNull();
    a.step(1); // tick 159
    expect(exit.reserveDoor(tank)).toBe(0);
  });

  it('the default exit always has a door', () => {
    const a = aWorld();
    const factory = at(a, 'fx.TestFactory', 300, 300);
    const t = a.world.content.template('fx.Plain')!;
    expect(factory.slots.exit?.reserveDoor(t)).toBe(0);
    expect(factory.slots.exit?.reserveDoor(t)).toBe(0);
  });
});

describe('supply center exit', () => {
  it('tells what it produced to start gathering', () => {
    const gathered: number[] = [];
    const gatherer: ComponentFactory = {
      type: 'test.gatherer',
      phase: 'normal',
      status: 'ported',
      create(obj): Component {
        const slot: SupplyTruckSlot = {
          boxes: () => 0, maxBoxes: () => 4, gainOneBox: () => true, loseOneBox: () => true, actionDelayFor: () => 1, upgradedBoost: () => 0,
          startGathering: () => void gathered.push(obj.id), preferredDock: null, setBoxes: () => {},
        };
        obj.slots.supplyTruck = slot;
        return { type: 'test.gatherer', key: 'g', writeHash: () => {} };
      },
    };
    const ruleset = baseARuleset();
    const objects = (ruleset.objects ?? []).map((o) => (o.id === 'fx.Truck' ? { ...o, components: [...(o.components ?? []).filter((c) => c.type !== 'ai.supplyTruck'), { key: 'gather', type: 'test.gatherer', config: {} }] } : o));
    const a = aWorld({ ruleset: { ...ruleset, objects }, factories: [gatherer] });
    const factory = at(a, 'fx.TruckFactory', 300, 300);
    at(a, 'fx.PowerPlant', 900, 600);
    a.world.enqueue({ type: 'train', player: 1, objects: [factory.id], template: 'fx.Truck' });
    a.step(300);
    const truck = a.ofType('unitProduced')[0]!;
    expect(truck.tick).toBe(300); // 10 s at 5 / 0 power
    expect(gathered).toEqual([truck.id]);
  });
});

describe('supply center exit: a worker the skirmish AI queued as a dozer', () => {
  /** A truck slot that only tracks the forced-wanting flag the exit sets and the AI's order may take back (EA setForceWantingState). */
  function forcedFlagWorld() {
    const state = { forced: false };
    const gatherer: ComponentFactory = {
      type: 'test.gatherer',
      phase: 'normal',
      status: 'ported',
      create(obj): Component {
        const slot = {
          boxes: () => 0, maxBoxes: () => 4, gainOneBox: () => true, loseOneBox: () => true, actionDelayFor: () => 1, upgradedBoost: () => 0,
          startGathering: () => { state.forced = true; }, setForceWantingState: (v: boolean) => { state.forced = v; },
          isCurrentlyFerryingSupplies: () => false, isForcedIntoWantingState: () => state.forced, preferredDock: null, setBoxes: () => {},
        } as unknown as SupplyTruckSlot;
        obj.slots.supplyTruck = slot;
        return { type: 'test.gatherer', key: 'g', writeHash: () => {} };
      },
    };
    const ruleset = baseARuleset();
    const objects = (ruleset.objects ?? []).map((o) => (o.id === 'fx.Truck' ? { ...o, components: [...(o.components ?? []).filter((c) => c.type !== 'ai.supplyTruck'), { key: 'gather', type: 'test.gatherer', config: {} }] } : o));
    const a = aWorld({ ruleset: { ...ruleset, objects }, factories: [gatherer] });
    const factory = at(a, 'fx.TruckFactory', 300, 300);
    at(a, 'fx.PowerPlant', 900, 600);
    return { a, factory, state };
  }

  it('a plain train starts the unit gathering; a train with gather:false takes the exit\'s force back (AIPlayer.cpp:1097), so the AI keeps it as a free dozer', () => {
    const plain = forcedFlagWorld();
    plain.a.world.enqueue({ type: 'train', player: 1, objects: [plain.factory.id], template: 'fx.Truck' });
    plain.a.step(300);
    expect(plain.a.ofType('unitProduced')).toHaveLength(1);
    expect(plain.state.forced).toBe(true);

    const dozer = forcedFlagWorld();
    dozer.a.world.enqueue({ type: 'train', player: 1, objects: [dozer.factory.id], template: 'fx.Truck', gather: false });
    dozer.a.step(300);
    expect(dozer.a.ofType('unitProduced')).toHaveLength(1);
    expect(dozer.state.forced).toBe(false);
  });
});
