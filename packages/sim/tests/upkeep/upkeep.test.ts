// Power upkeep (docs/components/power-upkeep.md): `powerUpkeep { draw }` on fixture:gla's Ranger (draw 2) and Patriot-less USA player 2 with a faction whose brown-out has tiers (a deficit of 2
// is tier 2, of 4 tier 3). Literal vectors only: a PowerPlant makes 5; every number below is added up by hand in the comment beside it.
import { describe, expect, it } from 'vitest';
import type { ObjectInput } from '../../src/content/compile';
import { weaponsOf } from '../../src/combat/slots';
import { glaWorld } from '../fixtures/glaWorld';

const UPKEEP = { key: 'powerUpkeep', type: 'powerUpkeep', config: { draw: 2 } };
const HERALD = { key: 'powerUpkeep', type: 'powerUpkeep', config: { draw: -3 } };

/** `gla` gives the second player (GLA) brown-out tiers too: a faction that runs upkeep (FI-6c-3: only such a faction draws). */
function setup(tiers: boolean | { fireDeficit: number; offlineDeficit: number } = true, gla = false) {
  const g = glaWorld({
    ruleset: (r) => ({
      ...r,
      objects: [
        ...r.objects.map((o): ObjectInput => (o.id === 'fx.Ranger' ? { ...o, components: [...(o.components ?? []), UPKEEP] } : o.id === 'fx.RedGuard' ? { ...o, components: [...(o.components ?? []), HERALD] } : o)),
        // a Ranger whose death leaves the corpse standing (no death module): the draw must end at the kill, not when the object is destroyed
        ...r.objects.filter((o) => o.id === 'fx.Ranger').map((o): ObjectInput => ({ ...o, id: 'fx.Corpse', components: [...(o.components ?? []).filter((c) => !/^(death|slowDeath)/.test(c.type)), UPKEEP] })),
      ],
      factions: (r.factions ?? []).map((f) => (f.id === 'fx.FactionUsa' && tiers !== false ? { ...f, brownoutTiers: tiers === true ? { fireDeficit: 2, offlineDeficit: 4 } : tiers } : f.id === 'fxg.FactionGla' && gla ? { ...f, brownoutTiers: { fireDeficit: 2, offlineDeficit: 4 } } : f)),
    }),
  });
  g.spawn('fx.PowerPlant', 2, 200, 200); // +5
  return g;
}
const player = (g: ReturnType<typeof setup>) => g.world.players[2]!;
const slowed = (g: ReturnType<typeof setup>, id: number): boolean => weaponsOf(g.world.get(id)!)!.bonusConditions().includes('brownout');

describe('powerUpkeep', () => {
  it('a unit draws its power once it is complete, not while it is under construction', () => {
    const g = setup();
    const o = g.world.create('fx.Ranger', 2, { x: 300, y: 300, z: 0 }, 0, { underConstruction: true });
    expect(player(g).energyConsumption).toBe(0);
    g.world.completeConstruction(o, null);
    expect(player(g).energyConsumption).toBe(2);
    expect(player(g).energyProduction).toBe(5);
  });

  it('the draw ends at the unit\'s death, not at its removal', () => {
    const g = setup();
    const a = g.spawn('fx.Ranger', 2, 300, 300);
    g.spawn('fx.Ranger', 2, 320, 300);
    expect(player(g).energyConsumption).toBe(4);
    g.world.kill(a.id, { damage: { deathType: 'normal' } as never, killer: null } as never);
    expect(player(g).energyConsumption).toBe(2); // at once: the unit is only dying
    g.step(300);
    expect(player(g).energyConsumption).toBe(2); // and the removal does not take it off a second time
  });

  it('a draw ends when the unit dies even while the corpse stands (no death module destroys it)', () => {
    const g = setup();
    const c = g.spawn('fx.Corpse', 2, 300, 300);
    expect(player(g).energyConsumption).toBe(2);
    g.world.kill(c.id, { damage: { deathType: 'normal' } as never, killer: null } as never);
    g.step(30);
    expect(g.world.get(c.id)).toBeDefined(); // the corpse is still in the world
    expect(player(g).energyConsumption).toBe(0);
  });

  it('a negative draw supplies power (3 more production)', () => {
    const g = setup();
    g.spawn('fx.RedGuard', 2, 300, 300);
    expect(player(g).energyProduction).toBe(8);
    expect(player(g).energyConsumption).toBe(0);
  });

  it('a capture moves the draw to the new owner and nobody pays it twice', () => {
    const g = setup(true, true); // both factions run upkeep
    const a = g.spawn('fx.Ranger', 2, 300, 300);
    expect(player(g).energyConsumption).toBe(2);
    g.world.changeOwner(a, 1, 'capture');
    expect(player(g).energyConsumption).toBe(0);
    expect(g.world.players[1]!.energyConsumption).toBe(2);
    g.world.changeOwner(a, 2, 'capture');
    expect(player(g).energyConsumption).toBe(2);
    expect(g.world.players[1]!.energyConsumption).toBe(0);
  });

  it('a capture by a faction that runs no upkeep stops the draw and starts none (FI-6c-3: upkeep follows the faction)', () => {
    const g = setup(); // GLA has no tiers
    const a = g.spawn('fx.Ranger', 2, 300, 300);
    expect(player(g).energyConsumption).toBe(2);
    g.world.changeOwner(a, 1, 'capture');
    expect(player(g).energyConsumption).toBe(0);
    expect(g.world.players[1]!.energyConsumption).toBe(0);
    g.world.changeOwner(a, 2, 'capture');
    expect(player(g).energyConsumption).toBe(2);
    expect(g.world.players[1]!.energyConsumption).toBe(0);
  });

  it('tiers: any deficit is 1, 2 from a deficit of 2, 3 from 4; recovery is at once; a faction without tiers keeps tier 0', () => {
    const g = setup();
    const tierOf = (): number => player(g).brownoutTier ?? 0;
    const units = [1, 2, 3, 4, 5].map((i) => g.spawn('fx.Ranger', 2, 300 + 20 * i, 300)); // 2 each against 5
    expect(units.map((u, i) => [i, tierOf(), player(g).brownOut])).toEqual([[0, 3, true], [1, 3, true], [2, 3, true], [3, 3, true], [4, 3, true]]); // 10 against 5: deficit 5
    g.world.kill(units[4]!.id, { damage: { deathType: 'normal' } as never, killer: null } as never); // 8 against 5: deficit 3
    expect(tierOf()).toBe(2);
    g.world.kill(units[3]!.id, { damage: { deathType: 'normal' } as never, killer: null } as never); // 6 against 5: deficit 1
    expect(tierOf()).toBe(1);
    g.world.kill(units[2]!.id, { damage: { deathType: 'normal' } as never, killer: null } as never); // 4 against 5
    expect(tierOf()).toBe(0);
    expect(player(g).brownOut).toBe(false);
    // FI-6c-3: a faction without tiers runs no upkeep, so five of its Rangers draw nothing and cause no brown-out
    const plain = setup(false);
    for (let i = 0; i < 5; i++) plain.spawn('fx.Ranger', 2, 300 + 20 * i, 300);
    expect(plain.world.players[2]!.energyConsumption).toBe(0);
    expect(plain.world.players[2]!.brownOut).toBe(false);
    expect(plain.world.players[2]!.brownoutTier).toBeUndefined();
  });

  it('a tier starts AT its deficit, not past it (fireDeficit 3, offlineDeficit 5)', () => {
    const g = setup({ fireDeficit: 3, offlineDeficit: 5 });
    const tierAfter = (n: number): number => { while (g.world.players[2]!.energyConsumption < n) g.spawn('fx.Ranger', 2, 300 + 20 * g.world.objects().length, 300); return player(g).brownoutTier ?? 0; };
    expect(tierAfter(4)).toBe(0); // 4 against 5
    expect(tierAfter(6)).toBe(1); // deficit 1
    expect(tierAfter(8)).toBe(2); // deficit 3: exactly fireDeficit
    expect(tierAfter(10)).toBe(3); // deficit 5: exactly offlineDeficit
  });

  it('tier 2 slows the units that carry the component, and units made or captured during it; recovery clears it', () => {
    const g = setup();
    const a = g.spawn('fx.Ranger', 2, 300, 300);
    const b = g.spawn('fx.Ranger', 2, 320, 300); // 4 against 5
    expect(slowed(g, a.id)).toBe(false);
    const c = g.spawn('fx.Ranger', 2, 340, 300); // 6 against 5: tier 1
    expect(player(g).brownoutTier).toBe(1);
    expect(slowed(g, a.id)).toBe(false);
    const d = g.spawn('fx.Ranger', 2, 360, 300); // 8 against 5: deficit 3, tier 2
    expect(player(g).brownoutTier).toBe(2);
    expect([a, b, c, d].map((u) => slowed(g, u.id))).toEqual([true, true, true, true]);
    const late = g.spawn('fx.Ranger', 2, 380, 300); // made during it
    expect(slowed(g, late.id)).toBe(true);
    g.world.kill(d.id, { damage: { deathType: 'normal' } as never, killer: null } as never);
    g.world.kill(late.id, { damage: { deathType: 'normal' } as never, killer: null } as never); // 6 against 5: tier 1
    expect([a, b, c].map((u) => slowed(g, u.id))).toEqual([false, false, false]);
  });

  it('the tier is part of the state hash only while it is above 0', () => {
    const g = setup();
    const clean = g.world.hash();
    g.spawn('fx.Ranger', 2, 300, 300);
    g.spawn('fx.Ranger', 2, 320, 300);
    g.spawn('fx.Ranger', 2, 340, 300); // tier 1
    const t1 = g.world.hash();
    expect(t1).not.toBe(clean);
    const plain = setup(false);
    for (let i = 0; i < 3; i++) plain.spawn('fx.Ranger', 2, 300 + 20 * i, 300);
    expect(plain.world.hash()).not.toBe(t1); // the same objects, a faction without tiers: the tier byte is what differs
  });
});
