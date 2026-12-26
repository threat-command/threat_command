// `lattice` (docs/components/lattice.md): the Sentinel's Lattice Protocol. fx.Sentinel is fx.Ranger (120 health, smallArms 100%) with the component (range 200, grant u2050.Upgrade_ModeDefensive).
// Hard-coded expected values: every number below is added up by hand beside it.
import { describe, expect, it } from 'vitest';
import type { ObjectInput } from '../../src/content/compile';
import type { SimObject } from '../../src';
import { makeDamageInfo } from '../../src/combat/damage';
import { partsU2050 } from '../../src/parts/u2050';
import { compileContent } from '../../src';
import { glaRuleset } from '../fixtures/glaEngine';
import { glaWorld } from '../fixtures/glaWorld';

const GRANT = 'u2050.Upgrade_ModeDefensive';
const LATTICE = { key: 'lattice', type: 'lattice', config: { range: 200, requiresUpgrade: GRANT } };

function setup(defensive = true) {
  const g = glaWorld({
    ruleset: (r) => ({
      ...r,
      objects: [...r.objects, ...r.objects.filter((o) => o.id === 'fx.Ranger').map((o): ObjectInput => ({ ...o, id: 'fx.Sentinel', components: [...(o.components ?? []), LATTICE] }))],
    }),
  });
  if (defensive) g.world.players[2]!.upgrades.add(GRANT);
  return g;
}
type G = ReturnType<typeof setup>;
const hp = (o: SimObject): number => o.slots.body?.health ?? 0;
const sentinel = (g: G, x: number, y = 300): SimObject => g.spawn('fx.Sentinel', 2, x, y);
const shoot = (g: G, shooter: SimObject, victim: SimObject, amount: number, damageType = 'smallArms'): void => {
  g.world.damage(victim.id, makeDamageInfo({ source: shooter.id, sourcePlayer: shooter.owner, damageType, amount }));
};

describe('lattice', () => {
  it('Defensive: a shot of 90 on one of three Sentinels in range takes 30 from each', () => {
    const g = setup();
    const [a, b, c] = [sentinel(g, 300), sentinel(g, 360), sentinel(g, 420)] as [SimObject, SimObject, SimObject];
    const foe = g.spawn('fx.Ranger', 1, 900, 900);
    shoot(g, foe, a, 90);
    expect([hp(a), hp(b), hp(c)]).toEqual([90, 90, 90]); // 120 - 30 each
  });

  it('Aggressive (no Defensive grant): the struck Sentinel takes the whole 90 and nobody else is touched', () => {
    const g = setup(false);
    const [a, b, c] = [sentinel(g, 300), sentinel(g, 360), sentinel(g, 420)] as [SimObject, SimObject, SimObject];
    const foe = g.spawn('fx.Ranger', 1, 900, 900);
    shoot(g, foe, a, 90);
    expect([hp(a), hp(b), hp(c)]).toEqual([30, 120, 120]);
  });

  it('a Sentinel out of range takes nothing, and only direct neighbours of the struck one share (no chains)', () => {
    const g = setup();
    const a = sentinel(g, 300);
    const b = sentinel(g, 450); // 150 from a
    const c = sentinel(g, 600); // 150 from b, 300 from a: beyond a's reach
    const far = sentinel(g, 300, 900); // 600 from a
    const foe = g.spawn('fx.Ranger', 1, 900, 900);
    shoot(g, foe, a, 90);
    expect([hp(a), hp(b), hp(c), hp(far)]).toEqual([75, 75, 120, 120]); // a and b split 90 into 45
  });

  it('an offline Sentinel neither shares nor takes a share; struck itself it takes the whole shot', () => {
    const g = setup();
    const a = sentinel(g, 300);
    const b = sentinel(g, 360);
    const c = sentinel(g, 420);
    g.world.setDisabled(b, 'underpowered', true);
    const foe = g.spawn('fx.Ranger', 1, 900, 900);
    shoot(g, foe, a, 90);
    expect([hp(a), hp(b), hp(c)]).toEqual([75, 120, 75]); // a and c split 90; b is out of it
    shoot(g, foe, b, 90);
    expect([hp(a), hp(b), hp(c)]).toEqual([75, 30, 75]); // b alone takes 90
  });

  it('a Sentinel of another owner does not share', () => {
    const g = setup();
    g.world.players[1]!.upgrades.add(GRANT);
    const mine = sentinel(g, 300);
    const theirs = g.spawn('fx.Sentinel', 1, 360, 300);
    const foe = g.spawn('fx.Ranger', 1, 900, 900);
    shoot(g, foe, mine, 90);
    expect([hp(mine), hp(theirs)]).toEqual([30, 120]);
  });

  it('subdual, status and healing are not shared', () => {
    const g = setup();
    const a = sentinel(g, 300);
    const b = sentinel(g, 360);
    const foe = g.spawn('fx.Ranger', 1, 900, 900);
    shoot(g, foe, a, 50, 'status');
    shoot(g, foe, a, 50, 'subdualBuilding');
    expect(hp(b)).toBe(120);
    shoot(g, foe, a, 90);
    shoot(g, foe, a, 30, 'healing'); // a heal goes to the one healed only
    expect([hp(a), hp(b)]).toEqual([105, 75]); // 120 - 45 + 30, 120 - 45
  });

  it('a kill by shares is credited to the original shooter', () => {
    const g = setup();
    const a = sentinel(g, 300);
    const b = sentinel(g, 360);
    const foe = g.spawn('fx.Ranger', 1, 900, 900);
    const events = (() => { shoot(g, foe, a, 300); return g.step(2); })(); // 150 each: both die
    const deaths = events.filter((e) => e.type === 'objectDied');
    expect(deaths.map((e) => (e as { victim: number }).victim).sort()).toEqual([a.id, b.id].sort());
    expect(deaths.map((e) => (e as { killer: number | null }).killer)).toEqual([foe.id, foe.id]);
  });

  it('the factory exists only for content that configures it (the gate)', () => {
    const withLattice = compileContent((() => { const r = glaRuleset(); return { ...r, objects: [...r.objects, ...r.objects.filter((o) => o.id === 'fx.Ranger').map((o): ObjectInput => ({ ...o, id: 'fx.Sentinel', components: [...(o.components ?? []), LATTICE] }))] }; })());
    expect(partsU2050(withLattice).factories.map((f) => f.type)).toContain('lattice');
    expect(partsU2050(compileContent(glaRuleset())).factories.map((f) => f.type)).not.toContain('lattice');
  });

  it('a world with no lattice object damages as before (no component, no hook)', () => {
    const plain = glaWorld();
    plain.spawn('fx.Ranger', 2, 300, 300);
    plain.spawn('fx.Ranger', 2, 360, 300);
    const foe = plain.spawn('fx.Ranger', 1, 900, 900);
    plain.world.damage(plain.world.objects().find((o) => o.owner === 2)!.id, makeDamageInfo({ source: foe.id, sourcePlayer: 1, damageType: 'smallArms', amount: 90 }));
    plain.step(5);
    const objs = plain.world.objects().filter((o) => o.owner === 2);
    expect(objs.map(hp)).toEqual([30, 120]); // the whole shot on the one struck
  });
});
