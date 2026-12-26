// The Sentinel and the Veto (docs/skins/2050/null-directive.md). Both draw power while they stand: a Sentinel 1, a Veto 2 (`powerUpkeep` in tools/content/assignments.json). Under the Defensive
// general (the Grid; Lattice Protocol) a struck Veto shares its damage with the Sentinels and Vetoes within 200, as a struck Sentinel does. Expected numbers are written out by hand.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { makeDamageInfo } from '../../src/combat/damage';
import { ND, FOE, ndWorld } from '../fixtures/u2050Nd';
import type { NdWorld } from '../fixtures/u2050Nd';

const GRANT = 'u2050.Upgrade_GeneralGrid';
const hp = (o: SimObject): number => o.slots.body?.health ?? 0;
const shoot = (w: NdWorld, victim: SimObject, amount = 100): void => {
  const dart = w.make('u2050.Dart', FOE, 900, 900);
  w.world.damage(victim.id, makeDamageInfo({ source: dart.id, sourcePlayer: FOE, damageType: 'armorPiercing', amount }));
};

describe('the power of the Sentinel and the Veto', () => {
  it('a finished Sentinel draws 1 power and a finished Veto 2; a Veto under construction draws nothing; a destroyed one stops drawing', () => {
    const w = ndWorld(1);
    const p = w.world.players[ND]!;
    const base = p.energyConsumption;
    w.make('u2050.Sentinel', ND, 300, 300);
    expect(p.energyConsumption - base).toBe(1);
    const veto = w.make('u2050.Veto', ND, 360, 300);
    expect(p.energyConsumption - base).toBe(3);
    w.world.destroy(veto.id);
    w.run(1);
    expect(p.energyConsumption - base).toBe(1);
    w.start('u2050.Veto', ND, 420, 300);
    expect(p.energyConsumption - base).toBe(1);
  });
});

describe('the Veto in the Lattice', () => {
  it('Grid general: a shot on a Veto is shared with a Sentinel 60 away, which loses health too', () => {
    const w = ndWorld(1);
    w.world.players[ND]!.upgrades.add(GRANT);
    const veto = w.make('u2050.Veto', ND, 300, 300);
    const sentinel = w.make('u2050.Sentinel', ND, 360, 300);
    const [v0, s0] = [hp(veto), hp(sentinel)];
    shoot(w, veto, 100);
    expect(hp(veto)).toBeLessThan(v0);
    expect(hp(sentinel)).toBeLessThan(s0);
    expect(s0 - hp(sentinel)).toBeGreaterThan(0);
  });

  it('Standard (no Grid grant): a struck Veto takes the whole shot and the Sentinel is untouched', () => {
    const w = ndWorld(1);
    const veto = w.make('u2050.Veto', ND, 300, 300);
    const sentinel = w.make('u2050.Sentinel', ND, 360, 300);
    const s0 = hp(sentinel);
    shoot(w, veto, 100);
    expect(hp(sentinel)).toBe(s0);
  });

  it('a Sentinel 260 away (beyond the 200 range) takes no share', () => {
    const w = ndWorld(1);
    w.world.players[ND]!.upgrades.add(GRANT);
    const veto = w.make('u2050.Veto', ND, 300, 300);
    const far = w.make('u2050.Sentinel', ND, 560, 300);
    const f0 = hp(far);
    shoot(w, veto, 100);
    expect(hp(far)).toBe(f0);
  });
});
