// `body.undead` and `slowDeath.battleBus` (GLA milestone WP-B; docs/components/undead-body.md, battle-bus.md): EA UndeadBody.cpp and BattleBusSlowDeathBehavior.cpp over `fxgb.Bus` (400 HP, second life
// 650, SECOND_LIFE armour 50 %, ThrowForce 100 on a mass-100 body = 1 up per tick, PercentDamageToPassengers 50, DestructionDelay 1,000 ms = 30 ticks, EmptyHulkDestructionDelay 1,000 ms = 30 ticks).
import { describe, expect, it } from 'vitest';
import type { DamageInfo, SimObject } from '../../src';
import { hasStatus } from '../../src/core/status';
import { glaWorld } from '../fixtures/glaWorld';
import type { BattleBusDeath } from '../../src/combat/battleBusDeath';

const hit = (amount: number, damageType = 'armorPiercing'): DamageInfo => ({ source: null, sourcePlayer: null, damageType, deathType: 'normal', amount, weapon: null });
const setup = (template = 'fxgb.Bus', riders = 2) => {
  const g = glaWorld();
  const bus = g.spawn(template, 1, 200, 200);
  const passengers = Array.from({ length: riders }, (_, i) => {
    const r = g.spawn('fxgb.Rebel', 1, 210 + i * 8, 200);
    expect(bus.slots.contain!.add(r), `rider ${i}`).toBe(true);
    return r;
  });
  const body = bus.slots.body!;
  const death = bus.components.find((c) => c.type === 'slowDeath.battleBus') as unknown as BattleBusDeath;
  const secondLife = (): boolean => bus.slots.body!.hasArmorSetCondition!('secondLife');
  return { g, bus, passengers, body, death, secondLife };
};
const hp = (o: SimObject): number => o.slots.body!.health;

describe('body.undead: the first lethal hit leaves 1 HP and starts a second life', () => {
  it('a hit of 500 on 400 HP: cut to 399, taken, then 650 / 650 HP, the SECOND_LIFE armour flag, and the bus is still alive', () => {
    const { bus, body, secondLife } = setup();
    expect(secondLife()).toBe(false);
    body.attemptDamage(hit(500));
    expect(hp(bus)).toBe(650); // mutation 13: dies on the first lethal hit
    expect(body.maxHealth).toBe(650);
    expect(secondLife()).toBe(true);
    expect(hasStatus(bus.status, 'dying')).toBe(false);
  });

  it('the trigger is the RAW amount against the current health: 399 on 400 is an ordinary hit, then 1 on 1 HP starts the second life', () => {
    const { bus, body, secondLife } = setup();
    body.attemptDamage(hit(399));
    expect(hp(bus)).toBe(1);
    expect(secondLife()).toBe(false);
    body.attemptDamage(hit(1));
    expect(hp(bus)).toBe(650);
    expect(secondLife()).toBe(true);
  });

  it('unresistable damage (a kill) and non-health damage (kill pilot, healing) skip it: the first kills for real', () => {
    const a = setup();
    a.body.attemptDamage(hit(1000, 'unresistable'));
    expect(hasStatus(a.bus.status, 'dying')).toBe(true);
    const b = setup();
    b.body.attemptDamage(hit(1000, 'killPilot'));
    b.body.attemptDamage(hit(1000, 'healing'));
    expect(hp(b.bus)).toBe(400);
    expect(b.secondLife()).toBe(false);
  });

  it('the second life takes the SECOND_LIFE armour (50 % here): a second 500 does 250, and the lethal hit after that is an ordinary death', () => {
    const { g, bus, body } = setup();
    body.attemptDamage(hit(500)); // second life
    g.step(40); // landed
    body.attemptDamage(hit(500));
    expect(hp(bus)).toBe(650 - 250);
    body.attemptDamage(hit(2000));
    expect(hasStatus(bus.status, 'dying')).toBe(true);
    expect(hp(bus)).toBe(0);
  });
});

describe('slowDeath.battleBus: the undeath', () => {
  it('stops the bus, throws it up (1 per tick on a mass-100 body, ThrowForce 100) and hurts each passenger by 50 % of its max health', () => {
    const { g, bus, passengers, body, death } = setup();
    body.attemptDamage(hit(500));
    expect(death.phaseName()).toBe('throwing');
    expect(passengers.map(hp)).toEqual([50, 50]);
    expect(bus.slots.physics!.velocity.z).toBe(0); // the force is applied: it moves the bus on the next physics step
    g.step(3);
    expect(bus.pos.z).toBeGreaterThan(0);
    expect(bus.slots.physics!.velocity.z).toBeGreaterThan(0);
  });

  it('lands no sooner than 10 ticks after the throw, then it is DISABLED_HELD for good, the SECOND_LIFE model condition is on, and its passengers still fire from it', () => {
    const { g, bus, passengers, body, death } = setup();
    body.attemptDamage(hit(500));
    const thrown = g.world.tick;
    let landed = -1;
    for (let t = 0; t < 80 && landed < 0; t++) {
      g.step(1);
      if (death.phaseName() === 'hulk') landed = g.world.tick - thrown;
    }
    expect(landed).toBeGreaterThan(10);
    // gravity -64/900 per tick^2 from 1 up per tick: back on the ground about 28 ticks after the throw
    expect(landed).toBeLessThan(40);
    expect(bus.pos.z).toBe(0);
    expect((bus.disabled[0] ?? 0) & (1 << 3)).not.toBe(0); // 'held' is bit 3 of the disabled types
    expect(bus.slots.contain!.passengerMayFire!(passengers[0]!)).toBe(true);
  });

  it('an empty hulk is killed once it has been seen empty for MORE than 30 ticks (1,000 ms), the check running every 15 ticks: 46 to 60 ticks after the last passenger left; a passenger that comes back resets it', () => {
    const { g, bus, passengers, body, death } = setup();
    body.attemptDamage(hit(500));
    g.step(60);
    expect(death.phaseName()).toBe('hulk');
    // the passengers get out, one comes back before the delay is up: the bus lives
    bus.slots.contain!.evacuateInstantly!();
    g.step(20);
    bus.slots.contain!.add(passengers[0]!);
    g.step(100);
    expect(hasStatus(bus.status, 'dying')).toBe(false);
    // everyone out for good: dead within delay + one poll
    bus.slots.contain!.evacuateInstantly!();
    const out = g.world.tick;
    while (!hasStatus(bus.status, 'dying') && g.world.tick < out + 80) g.step(1);
    const died = g.world.tick - out;
    // first poll 1..15 ticks after they left sets the deadline (poll + 30); the kill is the first poll strictly after it (poll + 45)
    expect(died).toBeGreaterThanOrEqual(46);
    expect(died).toBeLessThanOrEqual(60);
  });

  it('the real death: after the second life ends the hulk is gone 30 ticks (DestructionDelay) later', () => {
    const { g, bus, body } = setup();
    body.attemptDamage(hit(500));
    g.step(60);
    body.attemptDamage(hit(5000, 'unresistable'));
    const died = g.world.tick;
    while (!hasStatus(bus.status, 'destroyed') && g.world.tick < died + 100) g.step(1);
    expect(g.world.tick - died).toBeGreaterThanOrEqual(30);
    expect(g.world.tick - died).toBeLessThanOrEqual(32);
  });
});

describe('body.undead: which hits start the second life', () => {
  it.each([[399, false], [400, true], [401, true], [1000, true], [1, false], [0, false]])('a %i hit on 400 HP starts it: %s', (amount, starts) => {
    const { bus, body, secondLife } = setup('fxgb.Bus', 0);
    body.attemptDamage(hit(amount));
    expect(secondLife()).toBe(starts);
    if (starts) expect(hp(bus)).toBe(650);
    else expect(hp(bus)).toBe(400 - amount);
  });

  it.each(['unresistable', 'killPilot', 'killGarrisoned', 'status', 'healing', 'subdualVehicle', 'disarm'])('a %s hit never starts it', (damageType) => {
    const { body, secondLife } = setup('fxgb.Bus', 0);
    body.attemptDamage(hit(5000, damageType));
    expect(secondLife()).toBe(false);
  });

  it('the second life starts once: another hit of 5000 on 650 HP is a death, not a third life', () => {
    const { g, bus, body } = setup('fxgb.Bus', 0);
    body.attemptDamage(hit(5000));
    g.step(40);
    body.attemptDamage(hit(5000));
    expect(hasStatus(bus.status, 'dying')).toBe(true);
  });

  it('two buses with the same hits end in the same state hash', () => {
    const a = setup('fxgb.Bus', 0);
    const b = setup('fxgb.Bus', 0);
    for (const s of [a, b]) {
      s.body.attemptDamage(hit(500));
      s.g.step(50);
    }
    expect(a.g.world.hash()).toBe(b.g.world.hash());
  });

  it('a hit changes the hash: the second life is part of the state', () => {
    const a = setup('fxgb.Bus', 0);
    const h0 = a.g.world.hash();
    a.body.attemptDamage(hit(500));
    expect(a.g.world.hash()).not.toBe(h0);
  });
});
