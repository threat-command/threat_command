// The Audit's mark (`auditMark`, combat/audit.ts; docs/skins/2050/null-directive.md): a visible enemy object within 300 is marked for 12 seconds (360 ticks) and the damage the marking
// player deals to it rises 25 percent. Expected numbers are written out by hand: 25 percent is a factor of 1.25, 12 s = 360 ticks, reload 30 s = 900 ticks.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { auditDamageScale, auditsOf } from '../../src/combat/audit';
import { makeDamageInfo } from '../../src/combat/damage';
import { FOE, ND, ndWorld } from '../fixtures/u2050Nd';
import type { NdWorld } from '../fixtures/u2050Nd';

const AUDIT = 'u2050.Ability_AuditMark';
const hp = (o: SimObject): number => o.slots.body?.health ?? 0;
const sturdy = (o: SimObject): void => {
  const b = o.slots.body!;
  b.maxHealth = 100000;
  b.health = 100000;
};
const shoot = (w: NdWorld, victim: SimObject, shooter: SimObject, amount = 100): number => {
  const h = hp(victim);
  w.world.damage(victim.id, makeDamageInfo({ source: shooter.id, sourcePlayer: shooter.owner, damageType: 'armorPiercing', amount }));
  return h - hp(victim);
};
const press = (w: NdWorld, audit: SimObject, target: SimObject): void => {
  w.world.enqueue({ type: 'specialPower', player: ND, objects: [audit.id], power: AUDIT, target: target.id } as never);
};

describe('the Audit mark', () => {
  it('a marked Argent Dart takes 25 percent more from Null Directive fire than an unmarked one', () => {
    const w = ndWorld(1);
    const audit = w.make('u2050.Audit', ND, 500, 500);
    const marked = w.make('u2050.Dart', FOE, 600, 500);
    const plain = w.make('u2050.Dart', FOE, 600, 700);
    sturdy(marked);
    sturdy(plain);
    sturdy(audit);
    w.run(905); // the power's reload (30 s) is over
    press(w, audit, marked);
    const events = w.run(1);
    expect(events.filter((e) => e.type === 'commandRejected')).toEqual([]);
    expect(auditsOf(w.world)?.markOn(marked.id, w.world.tick)).toBeDefined();
    const lossMarked = shoot(w, marked, audit);
    const lossPlain = shoot(w, plain, audit);
    expect(lossPlain).toBeGreaterThan(0);
    expect(lossMarked).toBeCloseTo(1.25 * lossPlain, 6);
  });

  it('the mark lasts 360 ticks: the raise is there at 359 and gone at 361', () => {
    const w = ndWorld(1);
    const audit = w.make('u2050.Audit', ND, 500, 500);
    const marked = w.make('u2050.Dart', FOE, 600, 500);
    sturdy(marked);
    sturdy(audit);
    w.run(905);
    press(w, audit, marked);
    w.run(1);
    const start = w.world.tick;
    w.run(358); // tick start + 359
    expect(auditDamageScale(w.world, marked, ND)).toBe(1.25);
    w.run(2); // tick start + 361
    expect(auditDamageScale(w.world, marked, ND)).toBe(1);
    expect(w.world.tick - start).toBe(360);
  });

  it('the raise is for the marking player only: another player\'s damage and damage with no player are not raised', () => {
    const w = ndWorld(1);
    const audit = w.make('u2050.Audit', ND, 500, 500);
    const marked = w.make('u2050.Dart', FOE, 600, 500);
    sturdy(marked);
    sturdy(audit);
    w.run(905);
    press(w, audit, marked);
    w.run(1);
    expect(auditDamageScale(w.world, marked, FOE)).toBe(1);
    expect(auditDamageScale(w.world, marked, null)).toBe(1);
    expect(auditDamageScale(w.world, audit, ND)).toBe(1);
  });

  it('one mark per object: a second press on a marked object is refused, and the power is not spent again', () => {
    const w = ndWorld(1);
    const audit = w.make('u2050.Audit', ND, 500, 500);
    const marked = w.make('u2050.Dart', FOE, 600, 500);
    sturdy(marked);
    sturdy(audit);
    w.run(905);
    press(w, audit, marked);
    w.run(1);
    press(w, audit, marked);
    const events = w.run(1);
    expect(events.filter((e) => e.type === 'commandRejected').length).toBeGreaterThan(0);
    expect(auditsOf(w.world)?.size).toBe(1);
  });

  it('the target must be within 300 of the Audit: a Dart 400 away is refused', () => {
    const w = ndWorld(1);
    const audit = w.make('u2050.Audit', ND, 500, 500);
    const far = w.make('u2050.Dart', FOE, 900, 500);
    sturdy(far);
    sturdy(audit);
    w.run(905);
    press(w, audit, far);
    const events = w.run(1);
    expect(events.filter((e) => e.type === 'commandRejected').length).toBeGreaterThan(0);
    expect(auditsOf(w.world)?.size).toBe(0);
  });

  it('a mark ends with its target: a marked object that dies takes its mark with it', () => {
    const w = ndWorld(1);
    const audit = w.make('u2050.Audit', ND, 500, 500);
    const marked = w.make('u2050.Dart', FOE, 600, 500);
    sturdy(audit);
    w.run(905);
    press(w, audit, marked);
    w.run(1);
    expect(auditsOf(w.world)?.size).toBe(1);
    shoot(w, marked, audit, 100000);
    w.run(1);
    expect(auditsOf(w.world)?.size).toBe(0);
  });
});
