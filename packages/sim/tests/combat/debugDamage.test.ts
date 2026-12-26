// `debug.damage` (dev QA): a command that deals unresistable damage through the body's normal path, so damage states and death follow and a command log replays it.
import { describe, expect, it } from 'vitest';
import { bodyOf } from '../../src/combat';
import { crusader, makeCombatWorld } from '../fixtures/combat';

const arena = () => {
  const w = makeCombatWorld({ templates: [crusader()] });
  return { w, tank: w.spawn('fx.Crusader', 1, 100, 100) };
};

describe('debug.damage', () => {
  it('takes exactly the amount off the body, whoever the player naming it is', () => {
    const { w, tank } = arena();
    const before = bodyOf(tank)?.health as number;
    w.world.enqueue({ type: 'debug.damage', player: 2, objects: [tank.id], amount: 100 });
    w.world.step();
    expect(bodyOf(tank)?.health).toBe(before - 100);
  });

  it('an amount of 0 or less changes nothing, and one short of the whole body leaves 1 hit point (the damage state follows the health)', () => {
    const { w, tank } = arena();
    const before = bodyOf(tank)?.health as number;
    w.world.enqueue({ type: 'debug.damage', player: 1, objects: [tank.id], amount: 0 });
    w.world.enqueue({ type: 'debug.damage', player: 1, objects: [tank.id], amount: -50 });
    w.world.step();
    expect(bodyOf(tank)?.health).toBe(before);
    expect(bodyOf(tank)?.damageState()).toBe('pristine');
    w.world.enqueue({ type: 'debug.damage', player: 1, objects: [tank.id], amount: before - 1 });
    w.world.step();
    expect(bodyOf(tank)?.health).toBe(1);
    expect(bodyOf(tank)?.damageState()).not.toBe('pristine');
  });

  it('is deterministic: two worlds given the same command hash alike, and differently from an undamaged one', () => {
    const a = arena();
    const b = arena();
    const c = arena();
    for (const x of [a, b]) x.w.world.enqueue({ type: 'debug.damage', player: 1, objects: [x.tank.id], amount: 50 });
    for (const x of [a, b, c]) x.w.world.step();
    expect(a.w.world.hash()).toBe(b.w.world.hash());
    expect(a.w.world.hash()).not.toBe(c.w.world.hash());
  });

  // a named damage type is a real hit from the commanding player: the victim's armour and the assist factors apply (the 2050 Easiest/Easy bonuses are provable with it)
  describe('with a damageType', () => {
    const lost = (o: { damageType?: string; attacker?: { damage: number }; victim?: { armor: number }; from?: number; target?: 'enemy' | 'friend' }): number => {
      const w = makeCombatWorld({ templates: [crusader()] });
      const full = (f: Partial<{ damage: number; armor: number }>) => ({ income: 1, buildTime: 1, armor: 1, damage: 1, range: 1, sight: 1, ...f });
      if (o.attacker !== undefined) w.world.players[1]!.assist = full(o.attacker);
      if (o.victim !== undefined) w.world.players[2]!.assist = full(o.victim);
      const t = w.spawn('fx.Crusader', o.target === 'friend' ? 1 : 2, 100, 100);
      const before = bodyOf(t)?.health as number;
      w.world.enqueue({ type: 'debug.damage', player: o.from ?? 1, objects: [t.id], amount: 100, ...(o.damageType === undefined ? {} : { damageType: o.damageType }) });
      w.world.step();
      return before - (bodyOf(t)?.health as number);
    };

    it('the default stays unresistable: no armour and no assist, whoever commands', () => {
      expect(lost({ attacker: { damage: 2 }, victim: { armor: 4 } })).toBe(100);
      expect(lost({ damageType: 'unresistable', attacker: { damage: 2 }, victim: { armor: 4 } })).toBe(100);
    });
    it('goes through the victim armour of its type', () => {
      expect(lost({ damageType: 'smallArms' })).toBe(25); // TANK_ARMOR: smallArms 0.25
      expect(lost({ damageType: 'armorPiercing' })).toBe(100);
    });
    it('applies the attacker damage factor and the victim owner armor factor between enemies', () => {
      expect(lost({ damageType: 'armorPiercing', attacker: { damage: 2 } })).toBe(200);
      expect(lost({ damageType: 'armorPiercing', victim: { armor: 4 } })).toBe(25);
      expect(lost({ damageType: 'armorPiercing', attacker: { damage: 1.5 }, victim: { armor: 2 } })).toBe(75);
    });
    it('does not scale a hit on the attacker\'s own friend', () => {
      expect(lost({ damageType: 'armorPiercing', target: 'friend', attacker: { damage: 2 } })).toBe(100);
    });
  });
});
