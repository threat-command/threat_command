// The eight gen.rules/5 `TransportContain` keys (GLA milestone WP-B; docs/components/transport-keys.md): EA TransportContain.cpp:353-411, 536-592, 637 and Weapon.cpp:1828-1834. Each key is optional and OFF
// when absent, so a gen.rules/4 transport is unchanged (the existing contain suite is that proof). `fxgb.Bus` carries goAggressiveOnExit; `fxgb.BonusBus` also WeaponBonusPassedToPassengers.
import { describe, expect, it } from 'vitest';
import type { RulesetInput } from '../../src';
import { hasStatus } from '../../src/core/status';
import { weaponsOf } from '../../src/combat/slots';
import { glaWorld } from '../fixtures/glaWorld';

/** `fxgb.Bus` with its transport keys overridden, and a rider without AI (`fxgb.NoAi`, it cannot walk out). */
const withKeys = (keys: Record<string, unknown>, over: Record<string, unknown> = {}) => (r: RulesetInput): RulesetInput => ({
  ...r,
  objects: [
    ...(r.objects ?? []).map((o) => (o.id === 'fxgb.Bus'
      ? { ...o, components: (o.components ?? []).map((c) => (c.type === 'container.transport' ? { ...c, config: { ...(c.config as object), ...keys, ...over } } : c)) }
      : o)),
    { ...(r.objects ?? []).find((o) => o.id === 'fxgb.Rebel')!, id: 'fxgb.NoAi', components: (r.objects ?? []).find((o) => o.id === 'fxgb.Rebel')!.components!.filter((c) => !c.type.startsWith('ai.')) },
  ],
});

describe('WeaponBonusPassedToPassengers', () => {
  const bonusOf = (g: ReturnType<typeof glaWorld>, template: string) => {
    const bus = g.spawn(template, 1, 200, 200);
    const gunner = g.spawn('fxgb.Gunner', 1, 210, 200);
    bus.slots.contain!.add(gunner);
    g.world.enqueue({ type: 'debug.setUpgrade', player: 1, objects: [bus.id], upgrade: 'fxgb.UpgradeBusBonus', on: true });
    g.step(2);
    return { bus, gunner, damage: (): number => weaponsOf(gunner)!.bonusFor('primary').damage };
  };

  it('the container\'s bonus set (here the `playerUpgrade` condition: +100 % damage) reaches the rider while it is inside', () => {
    const g = glaWorld();
    const b = bonusOf(g, 'fxgb.BonusBus');
    expect(weaponsOf(b.bus)!.bonusConditions()).toEqual(['playerUpgrade']);
    expect(weaponsOf(b.gunner)!.bonusConditions()).toEqual(['playerUpgrade']);
    expect(b.damage()).toBe(2);
    b.bus.slots.contain!.remove(b.gunner);
    expect(b.damage()).toBe(1); // out of the bus it is a plain rifle
  });

  it('a bus without the key passes nothing', () => {
    const g = glaWorld();
    const b = bonusOf(g, 'fxgb.Bus');
    expect(weaponsOf(b.bus)!.bonusConditions()).toEqual(['playerUpgrade']);
    expect(weaponsOf(b.gunner)!.bonusConditions()).toEqual([]);
    expect(b.damage()).toBe(1);
  });
});

describe('OrientLikeContainerOnExit and KeepContainerVelocityOnExit', () => {
  it('the rider leaves facing the way the container faces', () => {
    const g = glaWorld({ ruleset: withKeys({ orientLikeContainerOnExit: true }) });
    const bus = g.spawn('fxgb.Bus', 1, 200, 200, 1.25);
    const r = g.spawn('fxgb.Rebel', 1, 210, 200, 0);
    bus.slots.contain!.add(r);
    bus.slots.contain!.remove(r);
    expect(r.yaw).toBeCloseTo(1.25, 6);
    const off = glaWorld({ ruleset: withKeys({ orientLikeContainerOnExit: false }) });
    const bus2 = off.spawn('fxgb.Bus', 1, 200, 200, 1.25);
    const r2 = off.spawn('fxgb.Rebel', 1, 210, 200, 0);
    bus2.slots.contain!.add(r2);
    bus2.slots.contain!.remove(r2);
    expect(r2.yaw).toBe(0);
  });

  it('the rider is thrown with the container\'s velocity (force = velocity x mass: its acceleration is the container\'s speed)', () => {
    const g = glaWorld({ ruleset: withKeys({ keepContainerVelocityOnExit: true }) });
    const bus = g.spawn('fxgb.Bus', 1, 200, 200);
    const r = g.spawn('fxgb.Rebel', 1, 210, 200);
    bus.slots.contain!.add(r);
    bus.pos.z = 60; // in the air: a rider on the ground is held still by its own locomotor
    bus.slots.physics!.velocity.x = 2;
    bus.slots.contain!.remove(r);
    g.step(1);
    expect(r.pos.x - 200).toBeGreaterThan(1.5); // it moved with the bus's 2 a tick (its own locomotor then holds it)
    const off = glaWorld({ ruleset: withKeys({ keepContainerVelocityOnExit: false }) });
    const bus2 = off.spawn('fxgb.Bus', 1, 200, 200);
    const r2 = off.spawn('fxgb.Rebel', 1, 210, 200);
    bus2.slots.contain!.add(r2);
    bus2.pos.z = 60;
    bus2.slots.physics!.velocity.x = 2;
    bus2.slots.contain!.remove(r2);
    off.step(1);
    expect(r2.pos.x).toBe(200);
  });
});

describe('DelayExitInAir', () => {
  it('a container above the ground is exit-busy; on the ground (or with the key off) it is not', () => {
    const on = glaWorld({ ruleset: withKeys({ delayExitInAir: true }) });
    const bus = on.spawn('fxgb.Bus', 1, 200, 200);
    expect(bus.slots.contain!.isExitBusy!()).toBe(false);
    bus.pos.z = 40;
    expect(bus.slots.contain!.isExitBusy!()).toBe(true);
    const off = glaWorld({ ruleset: withKeys({ delayExitInAir: false }) });
    const bus2 = off.spawn('fxgb.Bus', 1, 200, 200);
    bus2.pos.z = 40;
    expect(bus2.slots.contain!.isExitBusy!()).toBe(false);
  });
});

describe('DestroyRidersWhoAreNotFreeToExit', () => {
  const dies = (key: boolean) => {
    const g = glaWorld({ ruleset: withKeys({ destroyRidersWhoAreNotFreeToExit: key }, { damagePercentToUnits: 0 }) });
    const bus = g.spawn('fxgb.Bus', 1, 200, 200);
    const stuck = g.spawn('fxgb.NoAi', 1, 210, 200); // no AI: it cannot walk out
    const walker = g.spawn('fxgb.Rebel', 1, 212, 200);
    bus.slots.contain!.add(stuck);
    bus.slots.contain!.add(walker);
    bus.slots.body!.attemptDamage({ source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 5000, weapon: null });
    g.step(1);
    return { stuck: hasStatus(stuck.status, 'destroyed'), walker: hasStatus(walker.status, 'destroyed') || hasStatus(walker.status, 'dying') };
  };

  it('a dying transport destroys the riders that cannot get out, and puts the others out alive', () => {
    expect(dies(true)).toEqual({ stuck: true, walker: false });
  });

  it('with the key off nobody is destroyed', () => {
    expect(dies(false)).toEqual({ stuck: false, walker: false });
  });
});

describe('GoAggressiveOnExit', () => {
  const rider = (key: boolean) => {
    const g = glaWorld({ ruleset: withKeys({ goAggressiveOnExit: key }) });
    const bus = g.spawn('fxgb.Bus', 1, 200, 200);
    const r = g.spawn('fxgb.Rebel', 1, 210, 200);
    bus.slots.contain!.add(r);
    g.spawn('fxgb.Victim', 2, 250, 200); // inside the rifle's range (97.5)
    g.step(2);
    bus.slots.contain!.remove(r); // put out idle, as a dead or sold transport does
    g.step(3);
    return r.slots.ai!.goal().kind;
  };

  it('a rider put out idle goes for the nearest enemy in range at once (the sim has no attitude: this is the part of AGGRESSIVE that shows)', () => {
    expect(rider(true)).toBe('attackObject');
  });

  it('without the key it waits for its next mood check', () => {
    expect(rider(false)).toBe('idle');
  });
});

describe('every key is off when absent', () => {
  const stripped = (key: string) => (r: RulesetInput): RulesetInput => ({
    ...r,
    objects: (r.objects ?? []).map((o) => (o.id === 'fxgb.Bus'
      ? { ...o, components: (o.components ?? []).map((c) => { if (c.type !== 'container.transport') return c; const cfg = { ...(c.config as Record<string, unknown>) }; delete cfg[key]; return { ...c, config: cfg }; }) }
      : o)),
  });
  it.each(['goAggressiveOnExit', 'delayExitInAir', 'weaponBonusPassedToPassengers', 'orientLikeContainerOnExit', 'keepContainerVelocityOnExit', 'destroyRidersWhoAreNotFreeToExit'])('without %s the bus behaves as a plain transport', (key) => {
    const g = glaWorld({ ruleset: stripped(key) });
    const bus = g.spawn('fxgb.Bus', 1, 200, 200, 1.25);
    const r = g.spawn('fxgb.Rebel', 1, 210, 200, 0);
    bus.slots.contain!.add(r);
    bus.pos.z = 40;
    expect(bus.slots.contain!.isExitBusy!()).toBe(false);
    bus.slots.contain!.remove(r);
    expect(r.yaw).toBe(0);
  });
});
