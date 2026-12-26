// A production prerequisite on a player upgrade (`{ upgrade }`, 2050; docs/components/production-prerequisites.md): the template waits for the upgrade, a missing one is the refusal
// `needsUpgrade` (a missing science or object stays `prerequisites`), and the upgrade in the middle of being researched does not count.
import { describe, expect, it } from 'vitest';
import type { SimObject, TemplateDef } from '../../src';
import { canBuild, canMakeUnit, missingUpgradePrerequisite, prerequisitesMet } from '../../src/commands/availability';
import { aWorld } from '../fixtures/baseA';

const UP = 'fx.UpgradeSupplyLines';

describe('upgrade prerequisite', () => {
  it('is met only while the player owns the upgrade, and refuses with needsUpgrade until then', () => {
    const a = aWorld({ money: 5000 });
    const f: SimObject = a.world.create('fx.TestFactory', 1, { x: 300, y: 300, z: 0 }, 0);
    // fx.Gated is on the factory's bar (CmdGated); give it the upgrade alone
    const gated: TemplateDef = { ...a.world.content.template('fx.Gated')!, prerequisites: [{ upgrade: UP }] };
    expect(prerequisitesMet(a.world, 1, gated)).toBe(false);
    expect(canBuild(a.world, 1, gated)).toBe('needsUpgrade');
    expect(canMakeUnit(a.world, f, gated)).toBe('needsUpgrade');
    expect(missingUpgradePrerequisite(a.world, 1, gated)).toBe(UP);
    // researching it does not count, only owning it
    a.world.players[1]!.upgradesInProduction.add(UP);
    expect(prerequisitesMet(a.world, 1, gated)).toBe(false);
    a.world.services.economy.addPlayerUpgrade(1, UP);
    expect(prerequisitesMet(a.world, 1, gated)).toBe(true);
    expect(canBuild(a.world, 1, gated)).toBeNull();
    expect(canMakeUnit(a.world, f, gated)).toBeNull();
    expect(missingUpgradePrerequisite(a.world, 1, gated)).toBeNull();
  });

  it("is the player's: another player without it is still refused", () => {
    const a = aWorld({ money: 5000 });
    a.world.services.economy.addPlayerUpgrade(1, UP);
    const gated: TemplateDef = { ...a.world.content.template('fx.Gated')!, prerequisites: [{ upgrade: UP }] };
    expect(canBuild(a.world, 1, gated)).toBeNull();
    expect(canBuild(a.world, 2, gated)).toBe('needsUpgrade');
  });

  it('a missing science or object group alongside it keeps the plain prerequisites refusal, and a template without one is unaffected', () => {
    const a = aWorld({ money: 5000 });
    const base = a.world.content.template('fx.Gated')!; // a science and an object group
    const mixed: TemplateDef = { ...base, prerequisites: [{ upgrade: UP }, { anyOfObjects: ['fx.PowerPlant'] }] };
    expect(canBuild(a.world, 1, mixed)).toBe('prerequisites');
    expect(missingUpgradePrerequisite(a.world, 1, mixed)).toBeNull();
    expect(canBuild(a.world, 1, base)).toBe('prerequisites');
    expect(canBuild(a.world, 1, a.world.content.template('fx.Plain')!)).toBeNull();
    // the object group met, the upgrade not: needsUpgrade again
    a.world.create('fx.PowerPlant', 1, { x: 700, y: 700, z: 0 }, 0);
    expect(canBuild(a.world, 1, mixed)).toBe('needsUpgrade');
  });
});
