// Automatic target acquisition (Targeting.find). Spec: docs/components/targeting.md.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { bodyOf } from '../../src/combat';
import { combatData, dummy, makeCombatWorld, unit, weaponDef } from '../fixtures/combat';

const gun = weaponDef({ id: 'fx.G', primaryDamage: 10, range: 100, delayMinTicks: 30, delayMaxTicks: 30 });

function world() {
  const w = makeCombatWorld({
    templates: [unit({ id: 'fx.Seeker', hp: 1e6, weapon: 'fx.G', driver: false }), dummy('fx.Foe'), { ...dummy('fx.Ghost'), kinds: ['vehicle', 'unattackable'] }, dummy('fx.Mate')],
    data: combatData([gun]),
  });
  const seeker = w.spawn('fx.Seeker', 1, 500, 500);
  const find = (range: number, filter?: (o: SimObject) => boolean): SimObject | null => w.combat.service.targeting.find(seeker, range, filter === undefined ? undefined : { filter });
  return { w, seeker, find };
}

describe('Targeting.find', () => {
  it('returns the closest enemy within the range', () => {
    const { w, find } = world();
    w.spawn('fx.Foe', 2, 600, 500);
    const near = w.spawn('fx.Foe', 2, 540, 500);
    w.spawn('fx.Foe', 2, 580, 500);
    expect(find(200)?.id).toBe(near.id);
  });

  it('measures from the seeker centre and includes a candidate exactly at the range', () => {
    const { w, find } = world();
    const foe = w.spawn('fx.Foe', 2, 640, 500);
    expect(find(139.9)).toBeNull();
    expect(find(140)?.id).toBe(foe.id);
  });

  it('equal distances break toward the lower object id', () => {
    const { w, find } = world();
    const a = w.spawn('fx.Foe', 2, 560, 500);
    w.spawn('fx.Foe', 2, 440, 500);
    expect(find(100)?.id).toBe(a.id);
  });

  it('ignores allies, neutrals and the seeker itself', () => {
    const { w, find } = world();
    w.spawn('fx.Mate', 1, 510, 500);
    w.spawn('fx.Foe', 0, 520, 500);
    expect(find(200)).toBeNull();
  });

  it('ignores a dead or dying candidate but takes the next one', () => {
    const { w, find } = world();
    const dying = w.spawn('fx.Foe', 2, 510, 500);
    const next = w.spawn('fx.Foe', 2, 560, 500);
    bodyOf(dying)?.kill();
    expect(find(200)?.id).toBe(next.id);
  });

  it('ignores unattackable objects and objects none of its weapons can hit', () => {
    const { w, find } = world();
    w.spawn('fx.Ghost', 2, 510, 500);
    const flier = w.spawn('fx.Foe', 2, 520, 500);
    flier.layer = 'air';
    expect(find(200)).toBeNull();
    const walker = w.spawn('fx.Foe', 2, 580, 500);
    expect(find(200)?.id).toBe(walker.id);
  });

  it('a seeker without weapons finds nothing', () => {
    const w = makeCombatWorld({ templates: [dummy('fx.Foe'), dummy('fx.Peace')], data: combatData([gun]) });
    const peace = w.spawn('fx.Peace', 1, 500, 500);
    w.spawn('fx.Foe', 2, 510, 500);
    expect(w.combat.service.targeting.find(peace, 200)).toBeNull();
  });

  it('the query filter is ANDed with the built-in tests', () => {
    const { w, find } = world();
    const first = w.spawn('fx.Foe', 2, 510, 500);
    const second = w.spawn('fx.Foe', 2, 520, 500);
    expect(find(100, (o) => o.id !== first.id)?.id).toBe(second.id);
    expect(find(100, () => false)).toBeNull();
  });

  it('range 0 or an empty map returns null rather than throwing', () => {
    const { find } = world();
    expect(find(0)).toBeNull();
  });
});
