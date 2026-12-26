// `container.riderChange` (GLA milestone WP-B; docs/components/rider-change.md): EA RiderChangeContain.cpp over the fixture bike `fxgb.Bike` (Rebel RIDER2, Kell RIDER3 with his own command set,
// Terrorist RIDER5 on the sluggish locomotor; ScuttleDelay 1,500 ms = 45 ticks).
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { hasStatus } from '../../src/core/status';
import { glaWorld } from '../fixtures/glaWorld';

const setup = () => {
  const g = glaWorld();
  const bike = g.spawn('fxgb.Bike', 1, 200, 200);
  return { g, bike };
};
const riderOf = (g: ReturnType<typeof glaWorld>, bike: SimObject): SimObject | undefined => {
  const id = bike.slots.rider!.rider();
  return id === null ? undefined : g.world.get(id);
};
const weaponFlag = (bike: SimObject, flag: string): boolean => bike.slots.weapons!.hasWeaponSetCondition!(flag);
const locoSet = (bike: SimObject): string => (bike.slots.locomotion as unknown as { set: { name: string } }).set.name;

describe('container.riderChange', () => {
  it('starts with its InitialPayload Rebel: RIDER2, the Rebel weapon set, STATUS_RIDER2, the Rebel command set, the normal locomotor', () => {
    const { g, bike } = setup();
    const rebel = riderOf(g, bike)!;
    expect(rebel.template.id).toBe('fxgb.Rebel');
    expect(rebel.containedBy).toBe(bike.id);
    expect(weaponFlag(bike, 'weaponRider2')).toBe(true);
    expect(hasStatus(bike.status, 'rider2')).toBe(true);
    expect(bike.commandSet).toBe('fxgb.BikeRebelSet');
    expect(locoSet(bike)).toBe('normal');
  });

  it('a new rider kicks the old one out at once: Kell\'s flag and command set replace the Rebel\'s, the Rebel stands beside the bike alive, and the bike is NOT scuttled', () => {
    const { g, bike } = setup();
    const rebel = riderOf(g, bike)!;
    const kell = g.spawn('fxgb.Kell', 1, 210, 200);
    expect(bike.slots.contain!.canContain(kell)).toBe(true);
    expect(bike.slots.contain!.add(kell)).toBe(true);
    expect(riderOf(g, bike)).toBe(kell);
    expect(rebel.containedBy).toBeNull();
    expect(Math.hypot(rebel.pos.x - 200, rebel.pos.y - 200)).toBeLessThan(1);
    expect(weaponFlag(bike, 'weaponRider2')).toBe(false); // mutation 12: the old flag stays
    expect(weaponFlag(bike, 'weaponRider3')).toBe(true);
    expect([hasStatus(bike.status, 'rider2'), hasStatus(bike.status, 'rider3')]).toEqual([false, true]);
    expect(bike.commandSet).toBe('fxgb.BikeKellSet');
    g.step(60); // longer than the scuttle delay: the bike lives
    expect(hasStatus(bike.status, 'unselectable')).toBe(false);
    expect(bike.slots.body!.health).toBe(120);
    expect(g.world.get(rebel.id)).toBeDefined();
  });

  it('the Terrorist rides it on the sluggish locomotor (SET_SLUGGISH); a Rebel swaps it back to normal', () => {
    const { g, bike } = setup();
    const terrorist = g.spawn('fxgb.Terrorist', 1, 210, 200);
    bike.slots.contain!.add(terrorist);
    expect(locoSet(bike)).toBe('sluggish');
    expect(weaponFlag(bike, 'weaponRider5')).toBe(true);
    bike.slots.contain!.add(g.spawn('fxgb.Rebel', 1, 210, 210));
    expect(locoSet(bike)).toBe('normal');
    expect(weaponFlag(bike, 'weaponRider5')).toBe(false);
  });

  it('refuses a unit that is not one of its rows, an enemy\'s unit, and (once scuttled) everyone', () => {
    const { g, bike } = setup();
    expect(bike.slots.contain!.canContain(g.spawn('fx.Ranger', 1, 210, 200))).toBe(false);
    expect(bike.slots.contain!.canContain(g.spawn('fxgb.Rebel', 2, 210, 200))).toBe(false);
    bike.slots.contain!.evacuate();
    g.step(30);
    expect(bike.slots.contain!.canContain(g.spawn('fxgb.Rebel', 1, 220, 200))).toBe(false);
  });

  it('an empty bike scuttles: unselectable, immobile when standing, toppled model condition, and killed 45 ticks (1,500 ms) after the rider left', () => {
    const { g, bike } = setup();
    const rebel = riderOf(g, bike)!;
    const events: SimEvent[] = [];
    const left = g.world.tick;
    bike.slots.contain!.evacuateInstantly!();
    events.push(...g.step(1));
    expect(rebel.containedBy).toBeNull();
    expect(hasStatus(bike.status, 'unselectable')).toBe(true);
    expect(hasStatus(bike.status, 'immobile')).toBe(true);
    expect(events.filter((e) => e.type === 'riderChanged').map((e) => (e as { rider: number | null }).rider)).toEqual([rebel.id, null]); // the payload at build, then the empty bike
    // alive until the delay has passed (the rider left at tick `left`)
    while (g.world.tick < left + 44) g.step(1);
    expect(hasStatus(bike.status, 'dying')).toBe(false);
    g.step(3);
    expect(hasStatus(bike.status, 'dying')).toBe(true);
    expect(bike.slots.body!.health).toBe(0);
    expect(g.world.get(rebel.id)).toBeDefined(); // the rider that got off lives
  });

  it('a bike that dies takes its rider with it: the container\'s DamagePercentToUnits kills it, and it is destroyed as it is put out', () => {
    const { g, bike } = setup();
    const rebel = riderOf(g, bike)!;
    bike.slots.body!.attemptDamage({ source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 500, weapon: null });
    g.step(2);
    expect(hasStatus(rebel.status, 'destroyed')).toBe(true);
    expect(rebel.containedBy).toBeNull();
  });

  it('InitialPayload is made once, at build complete', () => {
    const g = glaWorld();
    const bike = g.world.create('fxgb.Bike', 1, { x: 200, y: 200, z: 0 }, 0);
    expect(bike.slots.rider!.rider()).toBeNull();
    g.world.buildComplete(bike);
    expect(bike.slots.rider!.rider()).not.toBeNull();
    g.world.buildComplete(bike);
    expect(g.world.objects().filter((o) => o.template.id === 'fxgb.Rebel')).toHaveLength(1);
  });
});

describe('container.riderChange: the rows', () => {
  it.each([
    ['fxgb.Rebel', 'weaponRider2', 'rider2', 'normal', 'fxgb.BikeRebelSet'],
    ['fxgb.Kell', 'weaponRider3', 'rider3', 'normal', 'fxgb.BikeKellSet'],
    ['fxgb.Terrorist', 'weaponRider5', 'rider5', 'sluggish', 'fxgb.BikeEmptySet'],
  ])('%s sets %s, STATUS %s, the %s locomotor', (template, flag, status, loco, commandSet) => {
    const { g, bike } = setup();
    const r = g.spawn(template, 1, 210, 200);
    bike.slots.contain!.add(r);
    expect(weaponFlag(bike, flag)).toBe(true);
    expect(hasStatus(bike.status, status)).toBe(true);
    expect(locoSet(bike)).toBe(loco);
    expect(bike.commandSet).toBe(commandSet);
    expect(riderOf(g, bike)).toBe(r);
  });

  it.each(['fx.Ranger', 'fxg.Rebel', 'fx.Tank'])('%s is not one of the rows', (template) => {
    const { g, bike } = setup();
    expect(bike.slots.contain!.canContain(g.spawn(template, 1, 210, 200))).toBe(false);
  });

  it('a swap and a swap back leaves exactly one flag, one status and one rider', () => {
    const { g, bike } = setup();
    bike.slots.contain!.add(g.spawn('fxgb.Kell', 1, 210, 200));
    bike.slots.contain!.add(g.spawn('fxgb.Rebel', 1, 220, 200));
    expect([2, 3, 5].map((i) => weaponFlag(bike, `weaponRider${i}`))).toEqual([true, false, false]);
    expect([2, 3, 5].map((i) => hasStatus(bike.status, `rider${i}`))).toEqual([true, false, false]);
    expect(bike.slots.contain!.used()).toBe(1);
  });

  it('the payload rider leaves unharmed when replaced and can be put back', () => {
    const { g, bike } = setup();
    const first = riderOf(g, bike)!;
    bike.slots.contain!.add(g.spawn('fxgb.Kell', 1, 210, 200));
    expect(first.slots.body!.health).toBe(100);
    expect(bike.slots.contain!.canContain(first)).toBe(true);
    expect(bike.slots.contain!.add(first)).toBe(true);
  });

  it('riderChanged is emitted for every swap with the new rider id', () => {
    const { g, bike } = setup();
    const kell = g.spawn('fxgb.Kell', 1, 210, 200);
    bike.slots.contain!.add(kell);
    const events = g.step(1).filter((e) => e.type === 'riderChanged');
    expect(events.map((e) => (e as { rider: number | null }).rider).at(-1)).toBe(kell.id);
  });

  it('the hash changes with the rider and when the bike is scuttled', () => {
    const { g, bike } = setup();
    const h0 = g.world.hash();
    bike.slots.contain!.add(g.spawn('fxgb.Kell', 1, 210, 200));
    const h1 = g.world.hash();
    bike.slots.contain!.evacuateInstantly!();
    expect(new Set([h0, h1, g.world.hash()]).size).toBe(3);
  });
});
