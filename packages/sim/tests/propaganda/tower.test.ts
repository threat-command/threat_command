// propagandaTower (PropagandaTowerBehavior.cpp); docs/components/propaganda-tower.md. Fixture: radius 100, scan every 1000 ms = 30 ticks, heal 3 percent of
// max health per second (6 with the upgrade), allied non-structure objects of the scoring kinds. A ranger has 120 health, so one tick of healing is
// 3 / 100 / 30 * 120 = 0.12 (0.24 upgraded).
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { hasStatus, weaponsOf } from '../../src';
import { c6World } from '../fixtures/c6World';
import type { C6World } from '../fixtures/c6World';

const conditions = (o: SimObject): readonly string[] => weaponsOf(o)!.bonusConditions();

function setup(): { w: C6World; tower: SimObject; ranger: SimObject } {
  const w = c6World();
  const tower = w.make('fx.zC6.Tower', 1, 400, 400);
  const ranger = w.make('fx.zC6.Squishy', 1, 450, 400);
  w.hit(ranger, 60, 'unresistable');
  return { w, tower, ranger };
}

describe('propagandaTower', () => {
  it('PT1: the first scan is at tick 30; from then on allies in the radius heal 0.12 per tick (3 percent a second of 120)', () => {
    const { w, ranger } = setup();
    w.step(29);
    expect(w.hp(ranger)).toBe(60); // nothing before the first scan
    w.step(1); // tick 30: the scan and the first heal in the same update
    expect(w.hp(ranger)).toBeCloseTo(60.12, 6);
    w.step(10);
    expect(w.hp(ranger)).toBeCloseTo(61.32, 6);
  });

  it('PT2: units with a weapon get the enthusiastic bonus; the upgrade doubles the healing and adds the subliminal bonus', () => {
    const { w, ranger } = setup();
    w.step(31);
    expect(conditions(ranger)).toEqual(['enthusiastic']);
    w.world.services.economy.addPlayerUpgrade(1, 'fx.zC6.UpgradeSubliminal');
    const before = w.hp(ranger);
    w.step(10);
    expect(w.hp(ranger) - before).toBeCloseTo(2.4, 6); // 0.24 a tick
    expect(conditions(ranger)).toEqual(['enthusiastic', 'subliminal']);
  });

  it('PT3: enemies and the tower itself are not affected', () => {
    const { w, tower } = setup();
    const foe = w.make('fx.zC6.Squishy', 2, 450, 420);
    w.hit(foe, 60, 'unresistable');
    w.hit(tower, 100, 'unresistable');
    const t0 = w.hp(tower);
    w.step(60);
    expect(w.hp(foe)).toBeLessThanOrEqual(60); // it may be shot at by the tower's rangers, never healed
    expect(conditions(foe)).toEqual([]);
    expect(w.hp(tower)).toBe(t0);
  });

  it('PT4: an ally outside the radius gets nothing; one that leaves loses its bonus at the next scan', () => {
    const { w, ranger } = setup();
    const out = w.make('fx.zC6.Squishy', 1, 600, 400);
    w.hit(out, 60, 'unresistable');
    w.step(31);
    expect(w.hp(out)).toBe(60);
    expect(conditions(ranger)).toEqual(['enthusiastic']);
    ranger.pos.x = 700;
    w.world.services.partition.update(ranger);
    w.step(30);
    expect(conditions(ranger)).toEqual([]);
  });

  it('PT5: two towers do not stack: the first healer holds the object', () => {
    const { w, ranger } = setup();
    w.make('fx.zC6.Tower', 1, 420, 400);
    w.step(31);
    const before = w.hp(ranger);
    w.step(10);
    expect(w.hp(ranger) - before).toBeCloseTo(1.2, 6); // one tower's 0.12 a tick, not two
  });

  it('PT6: when the tower dies the bonuses go and the healing stops', () => {
    const { w, tower, ranger } = setup();
    w.step(31);
    expect(conditions(ranger)).toEqual(['enthusiastic']);
    w.hit(tower, 99999, 'unresistable');
    expect(hasStatus(tower.status, 'dying') || hasStatus(tower.status, 'destroyed')).toBe(true);
    expect(conditions(ranger)).toEqual([]);
    const before = w.hp(ranger);
    w.step(60);
    expect(w.hp(ranger)).toBe(before);
  });

  it('PT7: a tower that is disabled (not held) drops its influence', () => {
    const { w, tower, ranger } = setup();
    w.step(31);
    expect(conditions(ranger)).toEqual(['enthusiastic']);
    w.world.setDisabled(tower, 'emp', true);
    w.step(2);
    expect(conditions(ranger)).toEqual([]);
    const before = w.hp(ranger);
    w.step(30);
    expect(w.hp(ranger)).toBe(before);
  });
});
