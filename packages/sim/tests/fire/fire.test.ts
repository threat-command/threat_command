// flammable (FlammableUpdate.cpp), fireWeapon.periodic (FireWeaponUpdate.cpp) and death.fireWeapon (FireWeaponWhenDeadBehavior.cpp);
// docs/components/flammable.md, fire-field.md, death-fire-weapon.md. Every expected number is derived by hand from the fixture's config (tests/fixtures/skirmishC.ts):
// flammable: limit 20, expiration 2000 ms = 60 ticks, aflame 3000 ms = 90 ticks, 3 damage every 500 ms = 15 ticks, burned after 1000 ms = 30 ticks.
import { describe, expect, it } from 'vitest';
import { hasStatus } from '../../src';
import { c6World } from '../fixtures/c6World';

describe('flammable', () => {
  it('FL1: less than the limit in flame damage does not set the object aflame; the limit does', () => {
    const w = c6World();
    const t = w.make('fx.zC6.Burnable', 1, 400, 400);
    w.step();
    w.hit(t, 19, 'flame');
    expect(hasStatus(t.status, 'aflame')).toBe(false);
    w.hit(t, 1, 'flame');
    expect(hasStatus(t.status, 'aflame')).toBe(true); // 19 + 1 = 20 <= the limit of 20
    expect(w.hp(t)).toBe(380);
  });

  it('FL2: only flame and particle-beam damage counts toward the limit', () => {
    const w = c6World();
    const t = w.make('fx.zC6.Burnable', 1, 400, 400);
    w.step();
    w.hit(t, 30, 'smallArms');
    expect(hasStatus(t.status, 'aflame')).toBe(false);
    w.hit(t, 20, 'particleBeam');
    expect(hasStatus(t.status, 'aflame')).toBe(true);
  });

  it('FL3: aflame objects take 3 flame damage every 15 ticks, are burned after 30 ticks, and burn out after 90 (362 health left)', () => {
    const w = c6World();
    const t = w.make('fx.zC6.Burnable', 1, 400, 400);
    w.step();
    w.hit(t, 20, 'flame');
    expect(w.hp(t)).toBe(380);
    w.step(14);
    expect(w.hp(t)).toBe(380);
    w.step(1);
    expect(w.hp(t)).toBe(377); // +15
    expect(hasStatus(t.status, 'burned')).toBe(false);
    w.step(15);
    expect(w.hp(t)).toBe(374); // +30: the second burn and the burned status
    expect(hasStatus(t.status, 'burned')).toBe(true);
    expect(hasStatus(t.status, 'aflame')).toBe(true);
    w.step(60);
    expect(w.hp(t)).toBe(362); // +90: six burns in all, then the fire goes out
    expect(hasStatus(t.status, 'aflame')).toBe(false);
    w.step(200);
    expect(w.hp(t)).toBe(362);
  });

  it('FL4: a burned object never catches fire again', () => {
    const w = c6World();
    const t = w.make('fx.zC6.Burnable', 1, 400, 400);
    w.step();
    w.hit(t, 20, 'flame');
    w.step(100);
    expect(hasStatus(t.status, 'aflame')).toBe(false);
    w.hit(t, 40, 'flame');
    expect(hasStatus(t.status, 'aflame')).toBe(false);
  });

  it('FL5: an object that never burns (no burned delay) can burn again after the fire is out', () => {
    const w = c6World();
    const t = w.make('fx.zC6.Ember', 1, 400, 400);
    w.step();
    w.hit(t, 20, 'flame');
    w.step(100);
    expect(hasStatus(t.status, 'aflame')).toBe(false);
    expect(hasStatus(t.status, 'burned')).toBe(false);
    w.hit(t, 20, 'flame');
    expect(hasStatus(t.status, 'aflame')).toBe(true);
  });

  it('FL6: the limit resets when the last flame damage is older than 60 ticks (exactly 60 does not reset)', () => {
    const w = c6World();
    const a = w.make('fx.zC6.Burnable', 1, 300, 400);
    const b = w.make('fx.zC6.Burnable', 1, 500, 400);
    w.step();
    w.hit(a, 10, 'flame');
    w.hit(b, 10, 'flame');
    w.step(60);
    w.hit(a, 10, 'flame'); // 60 ticks after the first: still the same window, 10 + 10 reaches the limit
    expect(hasStatus(a.status, 'aflame')).toBe(true);
    w.step(1);
    w.hit(b, 10, 'flame'); // 61 ticks: the window had passed, the limit is back to 20 and 10 is not enough
    expect(hasStatus(b.status, 'aflame')).toBe(false);
  });

  it('FL7: damage that armour or health absorbs counts only as dealt (a limit of 1000 is never reached by 100)', () => {
    const w = c6World();
    const t = w.make('fx.zC6.Hardy', 1, 400, 400);
    w.step();
    w.hit(t, 100, 'flame');
    expect(hasStatus(t.status, 'aflame')).toBe(false);
  });

  it('FL8: the events aflame and extinguished, once each, in that order', () => {
    const w = c6World();
    const seen: string[] = [];
    const t = w.make('fx.zC6.Burnable', 1, 400, 400);
    w.step();
    w.hit(t, 20, 'flame');
    for (let i = 0; i < 100; i++) {
      const r = w.world.step();
      for (const e of r.events) if (e.type === 'aflame' || e.type === 'extinguished') seen.push(e.type);
    }
    expect(seen).toEqual(['aflame', 'extinguished']); // the first step reports what the hit emitted before it
  });
});

describe('fireWeapon.periodic (a fire field)', () => {
  it('FF1: after the 9-tick initial delay the field fires every 15 ticks at its own spot: 4 damage to an enemy in the 30 radius', () => {
    const w = c6World();
    const victim = w.make('fx.zC6.Light', 1, 410, 400);
    const field = w.make('fx.zC6.Field', 2, 400, 400);
    w.step(8);
    expect(w.hp(victim)).toBe(400);
    w.step(1); // creation tick + 9
    expect(w.hp(victim)).toBe(396);
    w.step(14);
    expect(w.hp(victim)).toBe(396);
    w.step(1); // + 24
    expect(w.hp(victim)).toBe(392);
    w.step(15); // + 39
    expect(w.hp(victim)).toBe(388);
    expect(w.hp(field)).toBeGreaterThan(0);
  });

  it('FF2: the field does not hurt itself, hurts allies of its owner (the weapon affects them) and spares what is out of the radius', () => {
    const w = c6World();
    const ally = w.make('fx.zC6.Light', 2, 410, 400);
    const far = w.make('fx.zC6.Light', 1, 480, 400);
    const field = w.make('fx.zC6.Field', 2, 400, 400);
    w.step(10);
    expect(w.hp(ally)).toBe(396);
    expect(w.hp(far)).toBe(400);
    const before = w.hp(field);
    w.step(60);
    expect(w.hp(field)).toBe(before);
  });
});

describe('death.fireWeapon', () => {
  it('DF1: an active module fires its weapon once where the object dies: 50 damage in a 40 radius', () => {
    const w = c6World();
    const near = w.make('fx.zC6.Light', 1, 420, 400);
    const far = w.make('fx.zC6.Light', 1, 460, 400);
    const bomb = w.make('fx.zC6.Exploder', 2, 400, 400);
    w.step();
    w.hit(bomb, 9999, 'unresistable');
    expect(w.hp(near)).toBe(350);
    expect(w.hp(far)).toBe(400);
  });

  it('DF2: a module that waits for an upgrade is silent until the object has it, then fires', () => {
    const w = c6World();
    const near = w.make('fx.zC6.Light', 1, 420, 400);
    const quiet = w.make('fx.zC6.NukeTank', 2, 400, 400);
    w.step();
    w.hit(quiet, 9999, 'unresistable');
    expect(w.hp(near)).toBe(400);
    const loud = w.make('fx.zC6.NukeTank', 2, 400, 400);
    w.world.giveObjectUpgrade(loud, 'fx.zC6.UpgradeNuke');
    w.step();
    w.hit(loud, 9999, 'unresistable');
    expect(w.hp(near)).toBe(350);
  });

  it('DF3: the weapon belongs to the dying object: allies nearby are hurt too, and it fires only once', () => {
    const w = c6World();
    const ally = w.make('fx.zC6.Light', 2, 420, 400);
    const bomb = w.make('fx.zC6.Exploder', 2, 400, 400);
    w.step();
    w.hit(bomb, 9999, 'unresistable');
    expect(w.hp(ally)).toBe(350);
    w.step(100);
    expect(w.hp(ally)).toBe(350);
  });
});
