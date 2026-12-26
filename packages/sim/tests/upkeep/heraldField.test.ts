// `heraldField` (docs/components/power-upkeep.md, "The Herald's field"). fx.Ranger draws 2 (powerUpkeep), fx.Herald is fx.RedGuard with draw -3 and a field of range 250 re-read every 15 ticks, USA's brown-out
// tiers are 2 and 4. The power is added up by hand: a PowerPlant makes 5, the Herald 3 more = 8; five Rangers draw 10; the deficit 2 is tier 2.
import { describe, expect, it } from 'vitest';
import type { ObjectInput } from '../../src/content/compile';
import type { SimObject } from '../../src';
import { compileContent } from '../../src';
import { weaponsOf } from '../../src/combat/slots';
import { partsU2050 } from '../../src/parts/u2050';
import { glaRuleset } from '../fixtures/glaEngine';
import { glaWorld } from '../fixtures/glaWorld';

const UPKEEP = { key: 'powerUpkeep', type: 'powerUpkeep', config: { draw: 2 } };
const HERALD_UPKEEP = { key: 'powerUpkeep', type: 'powerUpkeep', config: { draw: -3 } };
const FIELD = { key: 'heraldField', type: 'heraldField', config: { range: 250, scanTicks: 15 } };

function setup(field = true) {
  const g = glaWorld({
    ruleset: (r) => ({
      ...r,
      gameData: { ...r.gameData, weaponBonuses: [{ condition: 'brownout', field: 'rateOfFire', percent: 60 }] },
      objects: [
        ...r.objects.map((o): ObjectInput => (o.id === 'fx.Ranger' ? { ...o, components: [...(o.components ?? []), UPKEEP] } : o)),
        ...r.objects.filter((o) => o.id === 'fx.RedGuard').map((o): ObjectInput => ({ ...o, id: 'fx.Herald', components: [...(o.components ?? []), HERALD_UPKEEP, ...(field ? [FIELD] : [])] })),
      ],
      factions: (r.factions ?? []).map((f) => (f.id === 'fx.FactionUsa' ? { ...f, brownoutTiers: { fireDeficit: 2, offlineDeficit: 4 } } : f)),
    }),
  });
  g.spawn('fx.PowerPlant', 2, 200, 200); // +5
  return g;
}
type G = ReturnType<typeof setup>;
const slowed = (o: SimObject): boolean => weaponsOf(o)!.bonusConditions().includes('brownout');

/** A Herald at (300, 300); a Ranger beside it at (320, 300) and one 400 away at (700, 300); three more Rangers to put the grid at tier 2. */
function field(g: G) {
  const herald = g.spawn('fx.Herald', 2, 300, 300);
  const near = g.spawn('fx.Ranger', 2, 320, 300);
  const far = g.spawn('fx.Ranger', 2, 700, 300);
  for (let i = 0; i < 3; i++) g.spawn('fx.Ranger', 2, 150 + 20 * i, 600);
  g.step(1);
  expect(g.world.players[2]!.brownoutTier).toBe(2);
  return { herald, near, far };
}

describe('heraldField', () => {
  it('in a tier-2 brown-out a Ranger beside a Herald is not slowed and one 400 away is', () => {
    const g = setup();
    const { near, far } = field(g);
    expect([slowed(near), slowed(far)]).toEqual([false, true]);
  });

  it('with no field component (the gate) both are slowed', () => {
    const g = setup(false);
    const { near, far } = field(g);
    expect([slowed(near), slowed(far)]).toEqual([true, true]);
  });

  it('fire counts: beside the Herald the full rate, 400 away 60 percent of it', () => {
    const shots = (withHerald: boolean, atX: number): number => {
      const g = setup();
      if (withHerald) g.spawn('fx.Herald', 2, 300, 300);
      const shooter = g.spawn('fx.Ranger', 2, atX, 300);
      for (let i = 0; i < 4; i++) g.spawn('fx.Ranger', 2, 150 + 20 * i, 600);
      const target = g.spawn('fx.PowerPlant', 1, atX + 40, 300);
      g.world.enqueue({ type: 'attackObject', player: 2, objects: [shooter.id], target: target.id });
      let fired = 0;
      for (let t = 0; t < 300; t++) fired += g.step(1).filter((e) => e.type === 'weaponFired' && e.source === shooter.id).length;
      return fired;
    };
    const full = shots(false, 320); // a Ranger at 320 with no brown-out difference: the baseline below is the same Ranger sheltered
    const sheltered = shots(true, 320);
    const slow = shots(true, 700);
    expect(sheltered).toBe(20); // 300 ticks / 15 ticks between shots
    expect(slow).toBe(12); // the same weapon at 60 percent: a shot every 25 ticks
    expect(full).toBe(12); // without the Herald the same Ranger is slowed too (the control: the Herald is what changed it)
  });

  it('the Herald\'s death ends the field at once; leaving it returns the slowdown within the scan interval', () => {
    const g = setup();
    const { herald, near } = field(g);
    near.pos.x = 900; // walks out of range
    expect(slowed(near)).toBe(false); // not yet read
    g.step(15);
    expect(slowed(near)).toBe(true); // within one scan interval (15 ticks)
    near.pos.x = 320; // and back in
    g.step(15);
    expect(slowed(near)).toBe(false);
    g.world.kill(herald.id, { damage: { deathType: 'normal' } as never, killer: null } as never);
    expect(slowed(near)).toBe(true); // the same tick, no step
  });

  it('a disabled Herald gives no field until it recovers', () => {
    const g = setup();
    const { herald, near } = field(g);
    g.world.setDisabled(herald, 'hacked', true);
    expect(slowed(near)).toBe(true);
    g.world.setDisabled(herald, 'hacked', false);
    expect(slowed(near)).toBe(false);
  });

  it('another owner\'s Herald shelters nobody of mine', () => {
    const g = setup();
    const { near } = field(g);
    g.world.kill(g.world.objects().find((o) => o.template.id === 'fx.Herald')!.id, { damage: { deathType: 'normal' } as never, killer: null } as never);
    g.spawn('fx.Herald', 1, 320, 320); // an enemy's, beside my Ranger
    g.step(20);
    expect(slowed(near)).toBe(true);
  });

  it('the factory exists only for content that configures it', () => {
    const withField = compileContent((() => { const r = glaRuleset(); return { ...r, objects: [...r.objects, ...r.objects.filter((o) => o.id === 'fx.RedGuard').map((o): ObjectInput => ({ ...o, id: 'fx.Herald', components: [...(o.components ?? []), FIELD] }))] }; })());
    expect(partsU2050(withField).factories.map((f) => f.type)).toContain('heraldField');
    expect(partsU2050(compileContent(glaRuleset())).factories.map((f) => f.type)).not.toContain('heraldField');
  });
});
