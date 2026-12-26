// onCreate.veterancy (VeterancyGainCreate.cpp) and onCreate.lockWeapon (LockWeaponCreate.cpp); docs/components/veterancy-create.md.
import { describe, expect, it } from 'vitest';
import { weaponsOf } from '../../src';
import { c6World } from '../fixtures/c6World';

describe('onCreate.veterancy', () => {
  it('VC1: a trainable object starts at the configured level when no science is required', () => {
    const w = c6World();
    const o = w.make('fx.zC6.VetStart', 1, 400, 400);
    expect(o.slots.experience!.level).toBe('veteran');
    // the level's weapon-set / bonus flags follow from the level change
    expect(weaponsOf(o)!.bonusConditions()).toContain('veteran');
  });

  it('VC2: with a required science the level is granted only to a player who has it (inert without sciences)', () => {
    const w = c6World();
    const without = w.make('fx.zC6.VetScience', 1, 400, 400);
    expect(without.slots.experience!.level).toBe('regular');
    w.world.services.economy.addScience(1, 'fx.SCIENCE_Rank5');
    const withScience = w.make('fx.zC6.VetScience', 1, 420, 400);
    expect(withScience.slots.experience!.level).toBe('elite');
    const other = w.make('fx.zC6.VetScience', 2, 440, 400); // the computer player has no science
    expect(other.slots.experience!.level).toBe('regular');
  });

  it('VC3: an object that cannot be trained stays regular', () => {
    const w = c6World();
    const o = w.make('fx.zC6.VetFixed', 1, 400, 400);
    expect(o.slots.experience!.level).toBe('regular');
  });
});

describe('onCreate.lockWeapon', () => {
  const target = (w: ReturnType<typeof c6World>) => ({ kind: 'object' as const, id: w.make('fx.zC6.Light', 2, 450, 400).id });

  it('LW1: without the module the stronger secondary weapon is chosen; with it the locked primary stays (mutation of the lock)', () => {
    const w = c6World();
    const free = w.make('fx.zC6.Unlocked', 1, 400, 400);
    const locked = w.make('fx.zC6.Locked', 1, 400, 440);
    const t = target(w);
    expect(weaponsOf(free)!.chooseFor(t)).toBe('secondary');
    expect(weaponsOf(locked)!.chooseFor(t)).toBe('primary');
  });

  it('LW2: the lock takes hold when the object is complete, not at creation', () => {
    const w = c6World();
    const o = w.world.create('fx.zC6.Locked', 1, { x: 400, y: 400, z: 0 }, 0);
    const t = target(w);
    expect(weaponsOf(o)!.chooseFor(t)).toBe('secondary'); // created, not yet complete
    w.world.buildComplete(o);
    expect(weaponsOf(o)!.chooseFor(t)).toBe('primary');
  });

  it('LW3: a locked slot is the only one that may fire at a position too', () => {
    const w = c6World();
    const locked = w.make('fx.zC6.Locked', 1, 400, 400);
    expect(weaponsOf(locked)!.chooseFor({ kind: 'position', pos: { x: 450, y: 400, z: 0 } })).toBe('primary');
  });
});
