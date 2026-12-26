// Which barrel each shot leaves from (2050 report 2026-10-24: "there are two barrels so it should be coming from both"). The sim names barrel 0 for every shot of a 2050 object, so the client
// counts: `BarrelCycle` hands a twin-barrel gun 0, 1, 0, 1 ... per shooter and weapon slot.
import { describe, expect, it } from 'vitest';
import { BarrelCycle } from '../../src/fx/muzzle';

describe('BarrelCycle', () => {
  it('alternates the two barrels of a twin-barrel gun, shot by shot, whatever number the sim gave (0)', () => {
    const c = new BarrelCycle();
    const shots = Array.from({ length: 6 }, () => c.take(7, 'primary', 2, 0));
    expect(shots).toEqual([0, 1, 0, 1, 0, 1]);
  });

  it('goes round all of a gun with three barrels', () => {
    const c = new BarrelCycle();
    expect(Array.from({ length: 7 }, () => c.take(1, 'primary', 3, 0))).toEqual([0, 1, 2, 0, 1, 2, 0]);
  });

  it('keeps one count per shooter and per weapon slot: two tanks, or a tank\'s two weapons, do not step each other', () => {
    const c = new BarrelCycle();
    expect(c.take(1, 'primary', 2, 0)).toBe(0);
    expect(c.take(2, 'primary', 2, 0)).toBe(0); // another tank starts at its own first barrel
    expect(c.take(1, 'secondary', 2, 0)).toBe(0); // the same tank's other weapon too
    expect(c.take(1, 'primary', 2, 0)).toBe(1);
    expect(c.take(2, 'primary', 2, 0)).toBe(1);
    expect(c.take(1, 'secondary', 2, 0)).toBe(1);
  });

  it('a model with one muzzle point (or none known) keeps the number the sim gave', () => {
    const c = new BarrelCycle();
    expect([c.take(1, 'primary', 1, 0), c.take(1, 'primary', 1, 0)]).toEqual([0, 0]);
    expect(c.take(1, 'primary', 0, 2)).toBe(2);
  });

  it('a sim that numbers the barrels itself (a non-zero barrel arrives) is taken as it comes, for that shooter and slot only', () => {
    const c = new BarrelCycle();
    expect(c.take(1, 'primary', 2, 0)).toBe(0);
    expect(c.take(1, 'primary', 2, 1)).toBe(1);
    expect(c.take(1, 'primary', 2, 0)).toBe(0); // the sim's own 0, not the counter's 1
    expect(c.take(1, 'primary', 2, 0)).toBe(0);
    expect(c.take(9, 'primary', 2, 0)).toBe(0); // another shooter is still counted by the client
    expect(c.take(9, 'primary', 2, 0)).toBe(1);
  });

  it('clear starts every count again', () => {
    const c = new BarrelCycle();
    c.take(1, 'primary', 2, 0);
    c.clear();
    expect(c.take(1, 'primary', 2, 0)).toBe(0);
  });
});
