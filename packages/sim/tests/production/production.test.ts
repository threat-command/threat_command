// `production` (Milestone 5 WP-A; plan 3.2, 6.4; docs/components/production.md). Every number is typed by hand from the fixture's
// templates and EA's formulas (ProductionUpdate.cpp, ThingTemplate.cpp:1543): never read back from a sim run.
// Fixture values: Ranger 225 / 5 s, RedGuard 300 / 5 s (x2 from the China barracks), Tank 800 / 10 s, queue exit delay 300 ms = 9 ticks,
// war factory door 2000 / 1000 / 1000 ms = 60 / 30 / 30 ticks.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { hasCondition } from '../../src';
import { aWorld } from '../fixtures/baseA';

const at = (a: ReturnType<typeof aWorld>, template: string, x = 300, y = 300, owner = 1): SimObject => a.world.create(template, owner, { x, y, z: 0 }, 0);
const train = (a: ReturnType<typeof aWorld>, producer: SimObject, template: string, count?: number): void =>
  a.world.enqueue({ type: 'train', player: producer.owner, objects: [producer.id], template, ...(count === undefined ? {} : { count }) });
const produced = (a: ReturnType<typeof aWorld>): { tick: number; template: string }[] => a.ofType('unitProduced').map((e) => ({ tick: e.tick, template: e.template }));
const rejected = (a: ReturnType<typeof aWorld>) => a.ofType('commandRejected').map((e) => e.reason);

describe('queue, money and timing', () => {
  it('withdraws the cost when the unit is queued and produces it after the build time at the exit point, owned and tagged with its producer', () => {
    const a = aWorld();
    const barracks = at(a, 'fx.Barracks');
    at(a, 'fx.PowerPlant', 500, 500); // ratio 5 / 0: full power, 5 s = 150 frames
    train(a, barracks, 'fx.Ranger');
    a.step(1);
    expect(a.world.players[1]?.money).toBe(10000 - 225);
    expect(a.ofType('productionQueued').map((e) => [e.tick, e.entry, e.ref])).toEqual([[1, 1, 'fx.Ranger']]);
    expect(a.ofType('productionStarted').map((e) => e.tick)).toEqual([1]);
    a.step(148); // tick 149
    expect(produced(a)).toEqual([]);
    a.step(1); // tick 150: the 150th frame
    expect(produced(a)).toEqual([{ tick: 150, template: 'fx.Ranger' }]);
    const unit = a.world.get(a.ofType('unitProduced')[0]!.id)!;
    expect(unit.owner).toBe(1);
    expect(unit.producer).toBe(barracks.id);
    expect(unit.pos.x).toBeCloseTo(335, 6); // the create point (35, 0) through the barracks at (300, 300), yaw 0
    expect(unit.pos.y).toBeCloseTo(300, 6);
    expect(barracks.slots.production?.entries()).toEqual([]);
  });

  it('takes twice as long with no power plant and no consumers (EA 0 / 0 reads as ratio 0, decision S1)', () => {
    const a = aWorld();
    const barracks = at(a, 'fx.Barracks');
    train(a, barracks, 'fx.Ranger');
    a.step(299);
    expect(produced(a)).toEqual([]);
    a.step(1);
    expect(produced(a)).toEqual([{ tick: 300, template: 'fx.Ranger' }]);
  });

  it('recomputes the percent from the current power every frame: losing the plant at frame 50 stretches the build to 300 frames', () => {
    const a = aWorld();
    const barracks = at(a, 'fx.Barracks');
    const plant = at(a, 'fx.PowerPlant', 500, 500);
    train(a, barracks, 'fx.Ranger');
    a.step(50);
    expect(barracks.slots.production?.entries()[0]?.percent).toBeCloseTo(Math.fround(Math.fround(50 / 150) * 100), 4);
    a.world.destroy(plant.id); // 0 / 0 again: 300 frames in all, 50 already done
    a.step(249); // tick 299
    expect(produced(a)).toEqual([]);
    a.step(1);
    expect(produced(a)).toEqual([{ tick: 300, template: 'fx.Ranger' }]);
  });

  it('a power shortage of 5 / 7 slows a 5 s unit to 210 frames (float32: ratio 0.71428573, rate 0.71428573)', () => {
    const a = aWorld();
    const barracks = at(a, 'fx.Barracks');
    at(a, 'fx.PowerPlant', 500, 500);
    for (const t of ['fx.WarFactory', 'fx.SupplyCenter', 'fx.ChinaSupplyCenter', 'fx.WarFactory']) at(a, t, 700, 500); // -4 power
    at(a, 'fx.Patriot', 800, 500); // -3
    expect([a.world.players[1]?.energyProduction, a.world.players[1]?.energyConsumption]).toEqual([5, 7]);
    train(a, barracks, 'fx.Ranger');
    a.step(209);
    expect(produced(a)).toEqual([]);
    a.step(1);
    expect(produced(a)).toEqual([{ tick: 210, template: 'fx.Ranger' }]);
  });

  it('a second queued unit starts when the first has left and takes its own full build time', () => {
    const a = aWorld();
    const barracks = at(a, 'fx.Barracks');
    at(a, 'fx.PowerPlant', 500, 500);
    train(a, barracks, 'fx.Ranger', 2);
    a.step(1);
    expect(a.world.players[1]?.money).toBe(10000 - 450);
    expect(a.ofType('productionStarted').map((e) => [e.tick, e.entry])).toEqual([[1, 1]]);
    a.step(150);
    expect(a.ofType('productionStarted').map((e) => [e.tick, e.entry])).toEqual([[1, 1], [151, 2]]);
    a.step(150);
    expect(produced(a).map((p) => p.tick)).toEqual([150, 300]);
  });

  it('works on the frame the command arrives: the first frame of a queued unit is the command tick', () => {
    const a = aWorld();
    const barracks = at(a, 'fx.Barracks');
    train(a, barracks, 'fx.Ranger');
    a.step(1);
    expect(barracks.slots.production?.entries()[0]?.percent).toBeCloseTo(Math.fround(Math.fround(1 / 300) * 100), 5);
  });
});

describe('quantity modifier', () => {
  it('one entry of a modified type yields several units for one price (China barracks: two Red Guards)', () => {
    const a = aWorld();
    const barracks = at(a, 'fx.ChinaBarracks');
    at(a, 'fx.ChinaPowerPlant', 500, 500);
    train(a, barracks, 'fx.RedGuard');
    a.step(1);
    expect(a.world.players[1]?.money).toBe(10000 - 300);
    expect(barracks.slots.production?.entries()).toHaveLength(1);
    expect(barracks.slots.production?.entries()[0]).toMatchObject({ quantity: 2, remaining: 2 });
    a.step(149);
    expect(produced(a).map((p) => p.template)).toEqual(['fx.RedGuard']); // tick 150: one leaves, the exit delay holds the other
    expect(barracks.slots.production?.entries()[0]?.remaining).toBe(1);
    a.step(9);
    expect(produced(a).map((p) => p.tick)).toEqual([150, 159]);
    expect(barracks.slots.production?.entries()).toEqual([]);
  });

  it('a producer with the default exit lets all of a quantity leave in the frame the build completes, for one payment', () => {
    const a = aWorld();
    const factory = at(a, 'fx.TestFactory');
    at(a, 'fx.PowerPlant', 500, 500);
    train(a, factory, 'fx.Pair');
    a.step(60); // 2 s = 60 frames
    expect(produced(a).map((p) => p.tick)).toEqual([60, 60]);
    expect(a.world.players[1]?.money).toBe(10000 - 100);
  });
});

describe('queue exit: burst and exit delay', () => {
  it('a burst of 2 lets two units out together, the third waits the exit delay (1000 ms = 30 ticks)', () => {
    const a = aWorld();
    const factory = at(a, 'fx.BurstFactory');
    at(a, 'fx.PowerPlant', 500, 500);
    train(a, factory, 'fx.Triple');
    a.step(90);
    expect(produced(a).map((p) => p.tick)).toEqual([60, 60, 90]);
  });

  it('the delay is counted from each exit: a second entry waits for it too', () => {
    const a = aWorld();
    const barracks = at(a, 'fx.Barracks');
    at(a, 'fx.PowerPlant', 500, 500);
    train(a, barracks, 'fx.Ranger', 2);
    a.step(300);
    // entry 2 completes at tick 300 (150 frames after the first left at 150); the delay of 9 from tick 150 is long over
    expect(produced(a).map((p) => p.tick)).toEqual([150, 300]);
  });
});

describe('doors', () => {
  const warFactory = () => {
    const a = aWorld();
    const factory = at(a, 'fx.WarFactory');
    at(a, 'fx.ChinaSupplyCenter', 600, 300);
    at(a, 'fx.ChinaPowerPlant', 500, 500);
    return { a, factory };
  };

  it('opens the door when the tank is done and creates it only once the door is open: 60 ticks of opening, so tick 361', () => {
    const { a, factory } = warFactory();
    train(a, factory, 'fx.Tank');
    a.step(300); // frame 300: 10 s at full power, the door starts to open
    expect(hasCondition(factory.conditions, 'door1Opening')).toBe(true);
    expect(produced(a)).toEqual([]);
    a.step(60); // tick 360: 360 - 300 = 60 is not yet more than the opening time
    expect(produced(a)).toEqual([]);
    a.step(1);
    expect(produced(a)).toEqual([{ tick: 361, template: 'fx.Tank' }]);
    expect(hasCondition(factory.conditions, 'door1Opening')).toBe(false);
    expect(hasCondition(factory.conditions, 'door1WaitingOpen')).toBe(true);
    expect(hasCondition(factory.conditions, 'constructionComplete')).toBe(true);
  });

  it('the open door waits 30 ticks, closes for 30 ticks and is shut again before the next tank is done', () => {
    const { a, factory } = warFactory();
    train(a, factory, 'fx.Tank', 2);
    a.step(361);
    a.step(31); // tick 392: waited more than 30 ticks since 361
    expect(hasCondition(factory.conditions, 'door1WaitingOpen')).toBe(false);
    expect(hasCondition(factory.conditions, 'door1Closing')).toBe(true);
    a.step(31); // tick 423
    expect(hasCondition(factory.conditions, 'door1Closing')).toBe(false);
    a.step(299); // tick 722 = 361 + 300 frames + 61 door ticks
    expect(produced(a).map((p) => p.tick)).toEqual([361, 722]);
  });

  it('the production building shows actively constructing while the queue is not empty', () => {
    const { a, factory } = warFactory();
    expect(hasCondition(factory.conditions, 'activelyConstructing')).toBe(false);
    train(a, factory, 'fx.Tank');
    a.step(1);
    expect(hasCondition(factory.conditions, 'activelyConstructing')).toBe(true);
    a.step(359); // tick 360
    expect(hasCondition(factory.conditions, 'activelyConstructing')).toBe(true);
    a.step(1); // the queue entry went with the tank at tick 361
    expect(hasCondition(factory.conditions, 'activelyConstructing')).toBe(false);
  });
});

describe('cancel and refund', () => {
  it('cancel removes the entry, refunds its cost and keeps the other entries\' ids', () => {
    const a = aWorld();
    const factory = at(a, 'fx.TestFactory');
    train(a, factory, 'fx.Plain', 3);
    a.step(1);
    expect(a.world.players[1]?.money).toBe(10000 - 300);
    a.world.enqueue({ type: 'cancel', player: 1, objects: [factory.id], entry: 2 });
    a.step(1);
    expect(a.world.players[1]?.money).toBe(10000 - 200);
    expect(factory.slots.production?.entries().map((e) => e.id)).toEqual([1, 3]);
    expect(a.ofType('productionCancelled').map((e) => [e.entry, e.ref])).toEqual([[2, 'fx.Plain']]);
    expect(a.ofType('moneyChanged').filter((e) => e.reason === 'refund').map((e) => e.delta)).toEqual([100]);
  });

  it('cancelling the front entry refunds it in full even after progress, and the next entry starts from zero', () => {
    const a = aWorld();
    const factory = at(a, 'fx.TestFactory');
    train(a, factory, 'fx.Plain', 2);
    a.step(20);
    a.world.enqueue({ type: 'cancel', player: 1, objects: [factory.id], entry: 1 });
    a.step(1);
    expect(a.world.players[1]?.money).toBe(10000 - 100);
    // entry 2 is the front now and worked its first frame this tick: 1 of 120 frames (no power plant), not the 21 entry 1 had
    expect(factory.slots.production?.entries()[0]).toMatchObject({ id: 2 });
    expect(factory.slots.production?.entries()[0]?.percent).toBeCloseTo(Math.fround(Math.fround(1 / 120) * 100), 4);
  });

  it('cancel of an unknown entry is rejected', () => {
    const a = aWorld();
    const factory = at(a, 'fx.TestFactory');
    a.world.enqueue({ type: 'cancel', player: 1, objects: [factory.id], entry: 7 });
    a.step(1);
    expect(rejected(a)).toEqual(['invalidTarget']);
  });

  it('a producer that dies refunds everything in its queue (ProductionUpdate::onDie)', () => {
    const a = aWorld();
    const factory = at(a, 'fx.TestFactory');
    train(a, factory, 'fx.Plain', 3);
    a.step(5);
    expect(a.world.players[1]?.money).toBe(10000 - 300);
    a.world.enqueue({ type: 'debug.kill', player: 1, objects: [factory.id] });
    a.step(1);
    expect(a.world.players[1]?.money).toBe(10000);
  });

  it('a producer that starts being sold refunds its queue and stops producing', () => {
    const a = aWorld();
    const factory = at(a, 'fx.TestFactory');
    train(a, factory, 'fx.Plain', 2);
    a.step(5);
    for (const c of factory.components) c.onSold?.({ tick: a.world.tick, world: a.world, self: factory });
    expect(a.world.players[1]?.money).toBe(10000);
    expect(factory.slots.production?.entries()).toEqual([]);
  });
});

describe('disabled producers', () => {
  it('only a held producer keeps working: any other disabled flag freezes the queue (EA default processes DISABLED_HELD)', () => {
    const a = aWorld();
    const factory = at(a, 'fx.TestFactory');
    at(a, 'fx.PowerPlant', 500, 500);
    train(a, factory, 'fx.Plain'); // 2 s = 60 frames
    a.step(10);
    a.world.setDisabled(factory, 'emp', true);
    a.step(100);
    expect(produced(a)).toEqual([]);
    expect(factory.slots.production?.entries()[0]?.percent).toBeCloseTo(Math.fround(Math.fround(10 / 60) * 100), 4);
    a.world.setDisabled(factory, 'emp', false);
    a.world.setDisabled(factory, 'held', true);
    a.step(60);
    expect(produced(a)).toHaveLength(1);
  });
});

describe('upgrades as queue entries', () => {
  it('an object upgrade costs its price at queue time, takes its own time with no power penalty and lands on the building', () => {
    const a = aWorld();
    const cc = at(a, 'fx.ChinaCommandCenter');
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [cc.id], upgrade: 'fx.UpgradeRadar' });
    a.step(1);
    expect(a.world.players[1]?.money).toBe(10000 - 500);
    a.step(598); // tick 599
    expect(a.ofType('upgradeCompleted')).toEqual([]);
    a.step(1); // 20 s = 600 ticks, whatever the power
    expect(a.ofType('upgradeCompleted').map((e) => [e.tick, e.upgrade, e.target])).toEqual([[600, 'fx.UpgradeRadar', cc.id]]);
    expect(cc.upgrades.has('fx.UpgradeRadar')).toBe(true);
    expect(a.world.players[1]?.upgrades.has('fx.UpgradeRadar')).toBe(false);
  });

  it('a player upgrade is in production for the player until it completes, then owned by the player', () => {
    const a = aWorld();
    const cc = at(a, 'fx.CommandCenter');
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [cc.id], upgrade: 'fx.UpgradeSupplyLines' });
    a.step(1);
    expect([...a.world.players[1]!.upgradesInProduction]).toEqual(['fx.UpgradeSupplyLines']);
    a.step(899);
    expect(a.ofType('upgradeCompleted').map((e) => [e.tick, e.target])).toEqual([[900, null]]);
    expect([...a.world.players[1]!.upgradesInProduction]).toEqual([]);
    expect(a.world.players[1]?.upgrades.has('fx.UpgradeSupplyLines')).toBe(true);
  });

  it('cancelling a player upgrade refunds it and clears its in-production mark', () => {
    const a = aWorld();
    const cc = at(a, 'fx.CommandCenter');
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [cc.id], upgrade: 'fx.UpgradeSupplyLines' });
    a.step(10);
    a.world.enqueue({ type: 'cancel', player: 1, objects: [cc.id], entry: 1 });
    a.step(1);
    expect(a.world.players[1]?.money).toBe(10000);
    expect([...a.world.players[1]!.upgradesInProduction]).toEqual([]);
  });

  it('a unit queued behind an upgrade waits for it: one front entry at a time', () => {
    const a = aWorld();
    const cc = at(a, 'fx.ChinaCommandCenter');
    at(a, 'fx.ChinaPowerPlant', 500, 500);
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [cc.id], upgrade: 'fx.UpgradeRadar' });
    train(a, cc, 'fx.Dozer');
    a.step(600);
    expect(a.ofType('upgradeCompleted')).toHaveLength(1);
    expect(produced(a)).toEqual([]);
    a.step(150); // the dozer's 5 s at full power
    expect(produced(a)).toEqual([{ tick: 750, template: 'fx.Dozer' }]);
  });
});

describe('state hash', () => {
  it('the queue, the doors and the exit delay are part of the hash', () => {
    const base = () => {
      const a = aWorld();
      const factory = at(a, 'fx.TestFactory');
      return { a, factory };
    };
    const one = base();
    const two = base();
    expect(one.a.world.hash()).toBe(two.a.world.hash());
    train(one.a, one.factory, 'fx.Plain');
    one.a.step(1);
    two.a.step(1);
    expect(one.a.world.hash()).not.toBe(two.a.world.hash());
  });
});
