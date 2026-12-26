// "Limit Superweapons" (Zero Hour's superweapon restriction; EA `ThingTemplate::getMaxSimultaneousOfType` returns `TheGameLogic->getSuperweaponRestriction()` for a template
// flagged `DeterminedBySuperweaponRestriction`, and `Player::canBuildMoreOfType` counts a template's own type and its link key). The stock superweapons share the link key
// `Superweapon`, so the limit pools across a player's superweapons. With no restriction set (0) a flagged template keeps its own `maxSimultaneousOfType` (unlimited for the stock ones).
import { describe, expect, it } from 'vitest';
import { canBuild, canBuildMoreOfType } from '../../src/commands/availability';
import type { RulesetInput } from '../../src';
import { glaWorld } from '../fixtures/glaWorld';

/** Two stand-in superweapons (a structure and a vehicle) flagged the way the 2050 and Zero Hour superweapons are. */
const superweapons = (r: RulesetInput): RulesetInput => ({
  ...r,
  objects: (r.objects ?? []).map((o) => (o.id === 'fx.Ranger' || o.id === 'fx.Tank' ? { ...o, maxSimultaneousBySuperweaponRule: true, maxSimultaneousLinkKey: 'Superweapon' } : o)),
});

describe('Limit Superweapons', () => {
  it('with the limit at one, a second superweapon of any type is refused for that player, and another player is not counted', () => {
    const g = glaWorld({ ruleset: superweapons, seed: 3, superweaponRestriction: 1 });
    const a = g.world.content.template('fx.Ranger')!;
    const b = g.world.content.template('fx.Tank')!;
    expect(canBuildMoreOfType(g.world, 1, a)).toBe(true);
    g.spawn('fx.Ranger', 1, 100, 100);
    expect(canBuildMoreOfType(g.world, 1, a)).toBe(false);
    expect(canBuildMoreOfType(g.world, 1, b)).toBe(false);
    expect(canBuildMoreOfType(g.world, 2, b)).toBe(true);
  });

  it('with the limit at two, a second superweapon is admitted and a third refused', () => {
    const g = glaWorld({ ruleset: superweapons, seed: 3, superweaponRestriction: 2 });
    const a = g.world.content.template('fx.Ranger')!;
    const b = g.world.content.template('fx.Tank')!;
    g.spawn('fx.Ranger', 1, 100, 100);
    expect(canBuildMoreOfType(g.world, 1, b)).toBe(true);
    g.spawn('fx.Tank', 1, 120, 100);
    expect(canBuildMoreOfType(g.world, 1, a)).toBe(false);
  });

  it('with no restriction set, flagged superweapons are unlimited, as in a game that does not limit them', () => {
    const g = glaWorld({ ruleset: superweapons, seed: 3 });
    const a = g.world.content.template('fx.Ranger')!;
    g.spawn('fx.Ranger', 1, 100, 100);
    g.spawn('fx.Ranger', 1, 120, 100);
    expect(canBuildMoreOfType(g.world, 1, a)).toBe(true);
  });

  it('with no restriction set, a flagged template keeps its own limit and counts only its own type (the Blackout case)', () => {
    const own = (r: RulesetInput): RulesetInput => ({
      ...superweapons(r),
      objects: (superweapons(r).objects ?? []).map((o) => (o.id === 'fx.Tank' ? { ...o, maxSimultaneousOfType: 1 } : o)),
    });
    const g = glaWorld({ ruleset: own, seed: 3 });
    const b = g.world.content.template('fx.Tank')!;
    g.spawn('fx.Ranger', 1, 100, 100);
    expect(canBuildMoreOfType(g.world, 1, b)).toBe(true);
    g.spawn('fx.Tank', 1, 120, 100);
    expect(canBuildMoreOfType(g.world, 1, b)).toBe(false);
  });

  it('an unflagged template is untouched by the restriction', () => {
    const g = glaWorld({ seed: 3, superweaponRestriction: 1 });
    const t = g.world.content.template('fx.Tank')!;
    g.spawn('fx.Tank', 1, 100, 100);
    g.spawn('fx.Tank', 1, 120, 100);
    expect(canBuildMoreOfType(g.world, 1, t)).toBe(true);
  });
});

describe('Superweapons: None', () => {
  const both = [{ index: 1, faction: 'fxg.FactionGla', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' as const }] }, { index: 2, faction: 'fx.FactionUsa', color: 2, money: 5000, type: 'computer' as const }];

  const onlyRanger = (r: RulesetInput): RulesetInput => ({ ...r, objects: (r.objects ?? []).map((o) => (o.id === 'fx.Ranger' ? { ...o, maxSimultaneousBySuperweaponRule: true, maxSimultaneousLinkKey: 'Superweapon' } : o)) });

  it('refuses a superweapon to a human and to a computer player, for any restriction, and leaves an unflagged template alone', () => {
    for (const superweaponRestriction of [undefined, 0, 1, 3]) {
      const g = glaWorld({ ruleset: onlyRanger, seed: 3, players: both, noSuperweapons: true, ...(superweaponRestriction === undefined ? {} : { superweaponRestriction }) });
      const sw = g.world.content.template('fx.Ranger')!;
      expect(g.world.players[1]?.type).toBe('human');
      expect(g.world.players[2]?.type).toBe('computer');
      expect([1, 2].map((p) => canBuildMoreOfType(g.world, p, sw))).toEqual([false, false]);
      expect([1, 2].map((p) => canBuild(g.world, p, sw))).toEqual(['maxSimultaneous', 'maxSimultaneous']);
      expect(canBuildMoreOfType(g.world, 1, g.world.content.template('fx.Tank')!)).toBe(true);
    }
  });

  it('is the world\'s own answer, and a world created without it, or with it false, builds them as before', () => {
    expect(glaWorld({ ruleset: superweapons, seed: 3, players: both, noSuperweapons: true }).world.noSuperweapons).toBe(true);
    for (const noSuperweapons of [undefined, false]) {
      const g = glaWorld({ ruleset: superweapons, seed: 3, players: both, ...(noSuperweapons === undefined ? {} : { noSuperweapons }) });
      const sw = g.world.content.template('fx.Ranger')!;
      expect(g.world.noSuperweapons).toBe(false);
      expect([1, 2].map((p) => canBuildMoreOfType(g.world, p, sw))).toEqual([true, true]);
      expect([1, 2].map((p) => canBuild(g.world, p, sw))).toEqual([null, null]);
    }
  });

  it('does not move the hash of a world without it (absent and false hash alike); only a None world differs', () => {
    const hashOf = (noSuperweapons?: boolean): number => glaWorld({ ruleset: superweapons, seed: 3, players: both, ...(noSuperweapons === undefined ? {} : { noSuperweapons }) }).world.hash();
    expect(hashOf(false)).toBe(hashOf());
    expect(hashOf(true)).not.toBe(hashOf());
  });

  it('rejects a value that is not true or false', () => {
    expect(() => glaWorld({ seed: 3, noSuperweapons: 1 as unknown as boolean })).toThrow(/noSuperweapons/);
  });
});
