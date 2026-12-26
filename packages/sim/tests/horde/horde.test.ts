// horde (HordeUpdate.cpp:160-395) and the morale evaluation (AIUpdate.cpp:4677-4792); docs/components/horde.md. Fixture: infantry with a horde of
// radius 40 (bounding-sphere gap, the infantry have radius 4), `minCount` 3 (so 2 others within reach make a horde), update every 300 ms = 9 ticks.
// The weapon bonus a horde member fires with is read off the weapons slot: horde adds 50 percent rate of fire, nationalism 25 more.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { weaponsOf } from '../../src';
import { hordeViewOf } from '../../src/horde';
import { c6World } from '../fixtures/c6World';

const conditions = (o: SimObject): readonly string[] => weaponsOf(o)!.bonusConditions();
const rate = (o: SimObject): number => weaponsOf(o)!.bonusFor('primary').rateOfFire;

describe('horde', () => {
  it('HO1: three or more allies within the radius are a horde: the horde bonus is set (rate of fire x1.5)', () => {
    const w = c6World();
    const a = w.make('fx.zC6.Horder', 1, 400, 400);
    const b = w.make('fx.zC6.Horder', 1, 420, 400);
    const c = w.make('fx.zC6.Horder', 1, 440, 400);
    w.step(40);
    for (const o of [a, b, c]) {
      expect(conditions(o), `${o.id}`).toContain('horde');
      expect(rate(o)).toBe(1.5);
    }
  });

  it('HO2: two are not enough (each has one other member, the minimum is two)', () => {
    const w = c6World();
    const a = w.make('fx.zC6.Horder', 1, 400, 400);
    const b = w.make('fx.zC6.Horder', 1, 420, 400);
    w.step(40);
    expect(conditions(a)).not.toContain('horde');
    expect(conditions(b)).not.toContain('horde');
    expect(rate(a)).toBe(1);
  });

  it('HO3: enemies are not counted (allies only): two own units and two enemy ones are no horde (mutation 22)', () => {
    const w = c6World();
    const a = w.make('fx.zC6.Horder', 1, 400, 400);
    w.make('fx.zC6.Horder', 1, 420, 400);
    w.make('fx.zC6.Horder', 2, 410, 410);
    w.make('fx.zC6.Horder', 2, 430, 410);
    w.step(40);
    expect(conditions(a)).not.toContain('horde');
  });

  it('HO4: members out of the radius do not count (a gap over 40: centres 60 apart with radius 4 each leave a gap of 52)', () => {
    const w = c6World();
    const a = w.make('fx.zC6.Horder', 1, 400, 400);
    w.make('fx.zC6.Horder', 1, 460, 400);
    w.make('fx.zC6.Horder', 1, 520, 400);
    w.step(40);
    expect(conditions(a)).not.toContain('horde');
  });

  it('HO5: rub-off: a unit next to a true member is in the horde without having enough members around it, and is not a true member itself', () => {
    const w = c6World();
    const a = w.make('fx.zC6.Horder', 1, 400, 400);
    const b = w.make('fx.zC6.Horder', 1, 420, 400);
    const c = w.make('fx.zC6.Horder', 1, 440, 400);
    const d = w.make('fx.zC6.Horder', 1, 480, 400); // within 40 (gap 32) of c only
    w.step(60);
    for (const o of [a, b, c]) expect(conditions(o)).toContain('horde');
    expect(conditions(d)).toContain('horde'); // rubbed off c
    expect(hordeViewOf(c)!.isTrueHordeMember()).toBe(true);
    expect(hordeViewOf(d)!.isTrueHordeMember()).toBe(false); // in the horde, but not one that carries others
  });

  it('HO6: the Nationalism upgrade adds its bonus to horde members (x1.5 + 0.25), the module may forbid it, and fanaticism needs its own upgrade', () => {
    const w = c6World();
    const a = w.make('fx.zC6.Horder', 1, 400, 400);
    const b = w.make('fx.zC6.Horder', 1, 420, 400);
    const lone = w.make('fx.zC6.LoneHorder', 1, 440, 400);
    w.world.services.economy.addPlayerUpgrade(1, 'fx.Upgrade_Nationalism');
    w.step(40);
    expect(conditions(a)).toEqual(['horde', 'nationalism']);
    expect(rate(a)).toBe(1.75);
    expect(conditions(b)).toEqual(['horde', 'nationalism']);
    // the lone horder forbids the bonus: it keeps the horde one only
    expect(conditions(lone)).toEqual(['horde']);
    expect(rate(lone)).toBe(1.5);
  });

  it('HO7: leaving the horde clears the bonus at the next update', () => {
    const w = c6World();
    const a = w.make('fx.zC6.Horder', 1, 400, 400);
    const b = w.make('fx.zC6.Horder', 1, 420, 400);
    const c = w.make('fx.zC6.Horder', 1, 440, 400);
    w.step(30);
    expect(conditions(a)).toContain('horde');
    w.world.destroy(b.id);
    w.world.destroy(c.id);
    w.step(30);
    expect(conditions(a)).not.toContain('horde');
  });
});
