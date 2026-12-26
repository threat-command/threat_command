// `fixture:mini`: a small synthetic ruleset for scenarios and tests (plan 10.1). Literal values chosen by hand to
// resemble the plan's scenario units (Crusader, Overlord, Comanche), never read from Zero Hour data. Ids start `fx.`.

import type { RulesetInput } from '../../src';

const ARMOR = 'fx.TankArmor';

const body = (hp: number) => ({ key: 'body', type: 'body.active', config: { maxHealth: hp, initialHealth: hp } });
const ai = (type = 'ai.basic') => ({ key: 'ai', type, config: {} });
const physics = { key: 'physics', type: 'physics', config: {} };
// Death: a dead unit is removed at once (the real body only starts the death sequence).
const die = { key: 'die', type: 'death.destroy', config: {} };

const experience = { value: [100, 100, 200, 400], required: [0, 200, 300, 600], trainable: true };

export function miniRuleset(): RulesetInput {
  return {
    objects: [
      {
        id: 'fx.Crusader',
        kinds: ['selectable', 'canAttack', 'vehicle'],
        geometry: { shape: 'box', majorRadius: 15, minorRadius: 10, height: 10 },
        vision: { range: 150 },
        experience,
        armorSets: [{ key: '', conditions: [], armor: ARMOR }],
        weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.CrusaderGun' }] }],
        locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }],
        components: [body(480), ai(), physics, die],
      },
      {
        id: 'fx.Overlord',
        kinds: ['selectable', 'canAttack', 'vehicle', 'hugeVehicle'],
        geometry: { shape: 'box', majorRadius: 25, minorRadius: 15, height: 20 },
        vision: { range: 200 },
        experience,
        armorSets: [{ key: '', conditions: [], armor: ARMOR }],
        weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.OverlordGun' }] }],
        locomotorSets: [{ set: 'normal', refs: ['fx.HeavyTreadLoco'] }],
        components: [body(1100), ai('ai.transport'), physics, die],
      },
      {
        id: 'fx.Comanche',
        kinds: ['selectable', 'canAttack', 'aircraft'],
        geometry: { shape: 'cylinder', majorRadius: 10, minorRadius: 10, height: 10 },
        vision: { range: 200 },
        experience,
        armorSets: [{ key: '', conditions: [], armor: ARMOR }],
        weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.CrusaderGun' }] }],
        locomotorSets: [{ set: 'normal', refs: ['fx.HoverLoco'] }],
        components: [body(220), ai('ai.jet'), physics, die],
      },
      {
        // Very tough, fast, unarmed: a target that runs away (guard scenario).
        id: 'fx.Runner',
        kinds: ['selectable', 'vehicle'],
        geometry: { shape: 'box', majorRadius: 10, minorRadius: 6, height: 8 },
        vision: { range: 100 },
        armorSets: [{ key: '', conditions: [], armor: ARMOR }],
        locomotorSets: [{ set: 'normal', refs: ['fx.FastLoco'] }],
        components: [body(1_000_000), ai(), physics, die],
      },
      {
        // A stationary, unarmed target.
        id: 'fx.Dummy',
        kinds: ['selectable', 'structure'],
        geometry: { shape: 'box', majorRadius: 20, minorRadius: 20, height: 20 },
        vision: { range: 50 },
        armorSets: [{ key: '', conditions: [], armor: ARMOR }],
        components: [body(500), die],
      },
    ],
    weapons: [
      {
        id: 'fx.CrusaderGun',
        damage: { primary: 60, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' },
        range: 150,
        minRange: 0,
        projectile: null,
        projectileSpeed: 400,
        delayBetweenShotsMs: { min: 2000, max: 2000 },
        clipSize: 0,
        clipReloadMs: 0,
        targets: ['ground'],
        bonuses: [],
      },
      {
        id: 'fx.OverlordGun',
        damage: { primary: 80, primaryRadius: 5, secondary: 20, secondaryRadius: 10, type: 'armorPiercing', deathType: 'normal' },
        range: 175,
        minRange: 0,
        projectile: null,
        projectileSpeed: 300,
        delayBetweenShotsMs: { min: 300, max: 300 },
        clipSize: 2,
        clipReloadMs: 2000,
        targets: ['ground'],
        bonuses: [],
      },
    ],
    armors: [{ id: ARMOR, damagePercent: { armorPiercing: 100, normal: 100, unresistable: 100 } }],
    locomotors: [
      { id: 'fx.TreadLoco', surfaces: ['ground'], speed: 60, acceleration: 600, braking: 900, turnRateDegPerSec: 180, appearance: 'treads', zAxis: 'noZMotiveForce' },
      { id: 'fx.HeavyTreadLoco', surfaces: ['ground'], speed: 45, acceleration: 450, braking: 900, turnRateDegPerSec: 120, appearance: 'treads', zAxis: 'noZMotiveForce' },
      { id: 'fx.FastLoco', surfaces: ['ground'], speed: 90, acceleration: 900, braking: 900, turnRateDegPerSec: 360, appearance: 'fourWheels', zAxis: 'noZMotiveForce' },
      { id: 'fx.HoverLoco', surfaces: ['air'], speed: 120, acceleration: 60, braking: 240, lift: 120, turnRateDegPerSec: 180, preferredHeight: 100, appearance: 'hover', zAxis: 'surfaceRelativeHeight' },
    ],
  };
}

/**
 * The same ruleset for the AI unit tests, which run against the contract stand-ins in aiFakes.ts: units carry the stand-in
 * `fixture.weapons` component instead of the real object-level weapon set, and no death module (the stand-in body
 * destroys itself).
 */
export function miniStubRuleset(): RulesetInput {
  const base = miniRuleset();
  return {
    ...base,
    objects: base.objects.map((o) => ({
      ...o,
      components: (o.components ?? []).filter((c) => c.type !== 'death.destroy').concat(
        o.weaponSets !== undefined && o.weaponSets.length > 0 ? [{ key: 'weapons', type: 'fixture.weapons', config: {} }] : []),
    })),
  };
}
