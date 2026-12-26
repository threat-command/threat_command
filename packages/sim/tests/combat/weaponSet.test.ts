// Weapon sets and slot choice (EA WeaponSet.cpp:299, 788). Spec: docs/components/weapon-set.md.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject, WeaponSlot } from '../../src';
import { attackStep, bestMatch, weaponsOf } from '../../src/combat';
import type { ObjectCombatRule, WeaponDef } from '../../src/combat';
import { SPHERE_1, combatData, makeCombatWorld, unit, weaponDef, dummy } from '../fixtures/combat';
import type { CombatWorld } from '../fixtures/combat';

const ws = (o: SimObject): NonNullable<ReturnType<typeof weaponsOf>> => weaponsOf(o) as NonNullable<ReturnType<typeof weaponsOf>>;
const gun = (id: string, p: Partial<WeaponDef> = {}): WeaponDef => weaponDef({ id, primaryDamage: 10, range: 300, delayMinTicks: 30, delayMaxTicks: 30, ...p });

function multi(sets: ObjectCombatRule['weaponSets'], defs: WeaponDef[], armor: string | null = null) {
  const targetArmor = unit({ id: 'fx.Target', hp: 1e6, armor, weapon: null, driver: false });
  const w = makeCombatWorld({ templates: [unit({ id: 'fx.Multi', hp: 1e6, weapon: null, extraSets: sets, driver: true }), targetArmor, dummy('fx.Dummy')], data: combatData(defs) });
  const m = w.spawn('fx.Multi', 1, 100, 100);
  const t = w.spawn('fx.Target', 2, 160, 100);
  return { w, m, t, target: { kind: 'object' as const, id: t.id } };
}
const set = (conditions: string[], weapons: Array<[WeaponSlot, string]>, shareReloadTime = false): ObjectCombatRule['weaponSets'][number] =>
  ({ conditions, weapons: weapons.map(([slot, ref]) => ({ slot, ref })), shareReloadTime });

describe('bestMatch (EA SparseMatchFinder)', () => {
  it('the set with the most conditions in common wins', () => {
    expect(bestMatch([[], ['veteran'], ['veteran', 'playerUpgrade']], new Set(['veteran', 'playerUpgrade']))).toBe(2);
  });
  it('a tie in common conditions goes to the set with fewer conditions the object lacks', () => {
    expect(bestMatch([['veteran', 'playerUpgrade'], ['veteran']], new Set(['veteran']))).toBe(1);
  });
  it('a full tie goes to the earlier set, and the empty set is the default', () => {
    expect(bestMatch([['elite'], ['hero']], new Set(['veteran']))).toBe(0);
    expect(bestMatch([[], ['veteran']], new Set())).toBe(0);
    expect(bestMatch([], new Set())).toBe(-1);
  });
});

describe('weapon set selection', () => {
  const A = gun('fx.A', { primaryDamage: 10 });
  const B = gun('fx.B', { primaryDamage: 25 });

  it('uses the default set until a matching condition is set, then swaps weapons with a full clip', () => {
    const { m } = multi([set([], [['primary', 'fx.A']]), set(['veteran'], [['primary', 'fx.B']])], [A, B]);
    expect(ws(m).def('primary')?.id).toBe('fx.A');
    ws(m).setWeaponSetCondition('veteran', true);
    expect(ws(m).def('primary')?.id).toBe('fx.B');
    ws(m).setWeaponSetCondition('veteran', false);
    expect(ws(m).def('primary')?.id).toBe('fx.A');
  });

  it('a set change makes the new weapon ready at once, even if the old one had just fired', () => {
    const { m, target } = multi([set([], [['primary', 'fx.A']]), set(['veteran'], [['primary', 'fx.B']])], [A, B]);
    expect(ws(m).fire('primary', target)).toBe(true);
    expect(ws(m).ready('primary')).toBe(false);
    ws(m).setWeaponSetCondition('veteran', true);
    expect(ws(m).ready('primary')).toBe(true);
  });

  it('setting a condition no set uses changes nothing', () => {
    const { m, target } = multi([set([], [['primary', 'fx.A']])], [A]);
    ws(m).fire('primary', target);
    ws(m).setWeaponSetCondition('crateUpgradeOne', true);
    expect(ws(m).ready('primary')).toBe(false); // the weapon was not rebuilt
  });

  it('an unknown weapon id in a set is a loud error at creation', () => {
    expect(() => multi([set([], [['primary', 'fx.Missing']])], [])).toThrow(/unknown weapon "fx.Missing"/);
  });
});

describe('chooseFor (PREFER_MOST_DAMAGE)', () => {
  const LOW = gun('fx.Low', { primaryDamage: 10 });
  const HIGH = gun('fx.High', { primaryDamage: 50 });

  it('picks the slot with the most damage against the target', () => {
    const { m, target } = multi([set([], [['primary', 'fx.Low'], ['secondary', 'fx.High']])], [LOW, HIGH]);
    expect(ws(m).chooseFor(target)).toBe('secondary');
  });

  it('a weapon that is ready beats a stronger one that is reloading', () => {
    const { m, target } = multi([set([], [['primary', 'fx.Low'], ['secondary', 'fx.High']])], [LOW, HIGH]);
    expect(ws(m).fire('secondary', target)).toBe(true);
    expect(ws(m).chooseFor(target)).toBe('primary');
  });

  it('when nothing is ready the strongest reloading weapon is chosen', () => {
    const { m, target } = multi([set([], [['primary', 'fx.Low'], ['secondary', 'fx.High']])], [LOW, HIGH]);
    ws(m).fire('secondary', target);
    ws(m).fire('primary', target);
    expect(ws(m).chooseFor(target)).toBe('secondary');
  });

  it('equal damage prefers the primary slot', () => {
    const { m, target } = multi([set([], [['primary', 'fx.Low'], ['secondary', 'fx.Low'], ['tertiary', 'fx.Low']])], [LOW]);
    expect(ws(m).chooseFor(target)).toBe('primary');
  });

  it('a target that takes 0 damage from every weapon cannot be chosen against, except by an unresistable weapon', () => {
    const IMMUNE = unit({ id: 'fx.Immune', hp: 1e6, armor: 'fx.ZeroArmor', weapon: null, driver: false });
    const w = makeCombatWorld({
      templates: [unit({ id: 'fx.Multi', hp: 1e6, weapon: null, extraSets: [set([], [['primary', 'fx.Low'], ['secondary', 'fx.Unres']])] }), IMMUNE],
      data: combatData([LOW, gun('fx.Unres', { primaryDamage: 0, damageType: 'unresistable' })], [{ id: 'fx.ZeroArmor', multiplier: { armorPiercing: 0 } }]),
    });
    const m = w.spawn('fx.Multi', 1, 100, 100);
    const t = w.spawn('fx.Immune', 2, 160, 100);
    expect(ws(m).chooseFor({ kind: 'object', id: t.id })).toBe('secondary');
    expect(ws(m).def('primary')?.id).toBe('fx.Low');
  });

  it('anti-air masks: a ground-only weapon cannot hit an airborne vehicle, an anti-air one can', () => {
    const AA = gun('fx.AA', { targets: ['airborneVehicle'], primaryDamage: 5 });
    const w = makeCombatWorld({
      templates: [unit({ id: 'fx.Multi', hp: 1e6, weapon: null, extraSets: [set([], [['primary', 'fx.Low'], ['secondary', 'fx.AA']])] }),
        { ...dummy('fx.Heli'), layer: 'air', kinds: ['vehicle', 'aircraft'] }, { ...dummy('fx.Walker'), kinds: ['infantry'] }],
      data: combatData([LOW, AA]),
    });
    const m = w.spawn('fx.Multi', 1, 100, 100);
    const heli = w.spawn('fx.Heli', 2, 160, 100);
    heli.layer = 'air';
    const walker = w.spawn('fx.Walker', 2, 160, 120);
    expect(ws(m).chooseFor({ kind: 'object', id: heli.id })).toBe('secondary');
    expect(ws(m).chooseFor({ kind: 'object', id: walker.id })).toBe('primary');
  });

  it('a projectile target needs an anti-projectile weapon; a missing or destroyed target gives null', () => {
    const { w, m } = multi([set([], [['primary', 'fx.Low']])], [LOW]);
    const shell = w.spawn('fx.Shell', 2, 150, 100);
    expect(ws(m).chooseFor({ kind: 'object', id: shell.id })).toBeNull();
    expect(ws(m).chooseFor({ kind: 'object', id: 9999 })).toBeNull();
  });

  it('a ground position is always the primary weapon (if it can hit the ground)', () => {
    const { m } = multi([set([], [['primary', 'fx.Low'], ['secondary', 'fx.High']])], [LOW, HIGH]);
    expect(ws(m).chooseFor({ kind: 'position', pos: { x: 0, y: 0, z: 0 } })).toBe('primary');
  });
});

describe('shared reload time and barrels', () => {
  it('shareReloadTime: firing one slot puts the others on the same delay', () => {
    const { m, target } = multi([set([], [['primary', 'fx.Low'], ['secondary', 'fx.High']], true)], [gun('fx.Low'), gun('fx.High', { primaryDamage: 50 })]);
    expect(ws(m).fire('primary', target)).toBe(true);
    expect(ws(m).ready('secondary')).toBe(false);
    expect(ws(m).status('secondary')).toBe('betweenShots');
  });

  it('without sharing the other slot stays ready', () => {
    const { m, target } = multi([set([], [['primary', 'fx.Low'], ['secondary', 'fx.High']])], [gun('fx.Low'), gun('fx.High')]);
    ws(m).fire('primary', target);
    expect(ws(m).ready('secondary')).toBe(true);
  });

  it('shotsPerBarrel 2 over 2 barrels: the barrel index in weaponFired runs 0,0,1,1,0,0', () => {
    const def = gun('fx.Bar', { native: { shotsPerBarrel: 2 }, delayMinTicks: 1, delayMaxTicks: 1 });
    const t = unit({ id: 'fx.Barrel', hp: 1e6, weapon: 'fx.Bar', driver: false });
    const wc = t.components.find((c) => c.type === 'weapons');
    (wc?.config as { barrels?: Record<string, number> }).barrels = { primary: 2 };
    const w = makeCombatWorld({ templates: [t, dummy()], data: combatData([def]) });
    const s = w.spawn('fx.Barrel', 1, 100, 100);
    const d = w.spawn('fx.Dummy', 2, 150, 100);
    const events: SimEvent[] = [];
    for (let i = 0; i < 6; i++) {
      ws(s).fire('primary', { kind: 'object', id: d.id });
      events.push(...w.world.step().events);
    }
    const barrels = events.filter((e): e is Extract<SimEvent, { type: 'weaponFired' }> => e.type === 'weaponFired').map((e) => e.barrel);
    expect(barrels).toEqual([0, 0, 1, 1, 0, 0]);
  });
});

describe('attackStep (the AI-facing wrapper)', () => {
  const setup = (dist: number): { w: CombatWorld; m: SimObject; t: SimObject; target: { kind: 'object'; id: number } } => {
    const w = makeCombatWorld({ templates: [unit({ id: 'fx.Multi', hp: 1e6, weapon: 'fx.Low', driver: false }), dummy()], data: combatData([gun('fx.Low', { range: 100 })]) });
    const m = w.spawn('fx.Multi', 1, 100, 100);
    const t = w.spawn('fx.Dummy', 2, 100 + dist, 100);
    return { w, m, t, target: { kind: 'object', id: t.id } };
  };

  it('reports noWeapon, outOfRange, notReady and fired in the order an AI needs them', () => {
    const near = setup(100);
    expect(attackStep(near.m, near.target, near.t.pos).result).toBe('fired');
    expect(attackStep(near.m, near.target, near.t.pos).result).toBe('notReady');
    const far = setup(400);
    expect(attackStep(far.m, far.target, far.t.pos)).toEqual({ result: 'outOfRange', slot: 'primary' });
    const none = makeCombatWorld({ templates: [dummy()] });
    const d = none.spawn('fx.Dummy', 1, 0, 0);
    expect(attackStep(d, { kind: 'position', pos: { x: 1, y: 1, z: 0 } }, { x: 1, y: 1 })).toEqual({ result: 'noWeapon', slot: null });
  });

  it('a unit that cannot hit the target (wrong anti-mask) gets noWeapon', () => {
    const w = makeCombatWorld({ templates: [unit({ id: 'fx.Multi', hp: 1e6, weapon: 'fx.Low', driver: false }), { ...dummy(), geometry: SPHERE_1 }], data: combatData([gun('fx.Low')]) });
    const m = w.spawn('fx.Multi', 1, 100, 100);
    const t = w.spawn('fx.Dummy', 2, 150, 100);
    t.layer = 'air';
    expect(attackStep(m, { kind: 'object', id: t.id }, t.pos).result).toBe('noWeapon');
  });
});
