// WP-C's additions to `fixture:skirmish` (Milestone 6): flammable, fire fields, death weapons, crush, horde, propaganda, healing and create-time templates.
// Ids start `fx.zC6.`; every number is typed by hand (never read from Zero Hour data). The templates are clones of `fx.Ranger`, `fx.Tank` and `fx.Barracks`
// with the module under test added, so they inherit the locomotors, the physics and the AI of the base fixture. Only adds.
// Units: ms in the config become ticks at 30 per second (`msToTicks`: 1000 ms = 30 ticks).

import type { RulesetInput } from '../../src';

type Obj = NonNullable<RulesetInput['objects']>[number];

export const C6_ARMOR = 'fx.zC6.Armor';
const mux = { triggeredBy: [] as string[], conflictsWith: [] as string[], removesUpgrades: [] as string[], requiresAllTriggers: false };
const dieFilter = { deathTypes: ['normal', 'exploded', 'burned', 'crushed'], veterancyLevels: ['regular', 'veteran', 'elite', 'heroic'], exemptStatus: [] as string[], requiredStatus: [] as string[] };
const comp = (key: string, type: string, config: Record<string, unknown>) => ({ key, type, config });
type Components = NonNullable<Obj['components']>;

/** The exit path of the C6 barracks, object-local: out of the door at (30, 0) and on to (60, 0). */
export const C6_EXIT = { start: { x: 30, y: 0, z: 0 }, end: { x: 60, y: 0, z: 0 } };

export function extendWithC(ruleset: RulesetInput): RulesetInput {
  const objects = ruleset.objects ?? [];
  const find = (id: string): Obj => {
    const o = objects.find((x) => x.id === id);
    if (o === undefined) throw new Error(`fixture: ${id} missing`);
    return o;
  };
  const ranger = find('fx.Ranger');
  const tank = find('fx.Tank');
  const barracks = find('fx.Barracks');
  const armorSets = [{ key: '', conditions: [], armor: C6_ARMOR }];
  const withDie = (o: Obj, extra: Components): Components => [...(o.components ?? []).filter((c) => c.type !== 'death.destroy'), ...extra, comp('die', 'death.destroy', {})];

  const infantry = (id: string, extra: Components, more: Partial<Obj> = {}): Obj => ({
    ...ranger, id, armorSets, kinds: [...(ranger.kinds ?? []), 'score'], ...more, components: withDie(ranger, extra),
  });
  const vehicle = (id: string, extra: Components, more: Partial<Obj> = {}): Obj => ({
    ...tank, id, armorSets, kinds: [...(tank.kinds ?? []), 'score'], ...more, components: withDie(tank, extra),
  });

  const flameCfg = { aflameDurationMs: 3000, aflameDamageAmount: 3, aflameDamageDelayMs: 500, flameDamageLimit: 20, flameDamageExpirationDelayMs: 2000, burnedDelayMs: 1000, burningSoundName: null };
  const hordeCfg = { updateRateMs: 300, kindOf: ['infantry'], minCount: 3, radius: 40, alliesOnly: true, exactMatch: false, rubOffRadius: 60, bonusCondition: 'horde', allowedNationalism: true };
  const healBarracks: Obj = {
    ...barracks,
    id: 'fx.zC6.Barracks',
    armorSets,
    kinds: [...(barracks.kinds ?? []), 'healPad'],
    components: [
      ...(barracks.components ?? []).filter((c) => c.type !== 'death.destroy'),
      comp('heal', 'container.heal', {
        containMax: 4, allowInsideKindOf: ['infantry'], forbidInsideKindOf: [], allowAlliesInside: true, allowEnemiesInside: false, allowNeutralInside: false,
        damagePercentToUnits: 0, burnedDeathToUnits: true, exitDelayMs: 0, numberOfExitPaths: 1, passengersAllowedToFire: false, passengersInTurret: false,
        doorOpenTimeMs: 0, exitBone: null, exitPaths: [C6_EXIT], timeForFullHealMs: 2000,
      }),
      comp('die', 'death.destroy', {}),
    ],
  };

  const added: Obj[] = [
    // crush
    infantry('fx.zC6.Squishy', [comp('squish', 'squish', {})]),
    vehicle('fx.zC6.Crusher', [], { crush: { crusherLevel: 2, crushableLevel: 0 } }),
    vehicle('fx.zC6.Light', [], { crush: { crusherLevel: 0, crushableLevel: 0 } }),
    // flammable: a tank that catches fire, and one that cannot burn (control)
    vehicle('fx.zC6.Burnable', [comp('flame', 'flammable', flameCfg)]),
    vehicle('fx.zC6.Ember', [comp('flame', 'flammable', { ...flameCfg, burnedDelayMs: 0 })]),
    vehicle('fx.zC6.Hardy', [comp('flame', 'flammable', { ...flameCfg, burnedDelayMs: 0, flameDamageLimit: 1000 })]),
    // a punching bag: 1000 health, immobile, no weapons
    {
      ...tank, id: 'fx.zC6.Dummy', armorSets, kinds: ['immobile', 'score'], locomotorSets: [], weaponSets: [],
      components: [comp('body', 'body.active', { maxHealth: 1000, initialHealth: 1000, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 }), comp('die', 'death.destroy', {})],
    },
    // a fire field: fires its weapon at its own spot every 500 ms (15 ticks) after an initial delay of 300 ms (9 ticks)
    {
      ...tank, id: 'fx.zC6.Field', armorSets, kinds: ['immobile'], locomotorSets: [], weaponSets: [],
      components: [
        ...(tank.components ?? []).filter((c) => c.type.startsWith('body')),
        comp('field', 'fireWeapon.periodic', { ...mux, weapon: 'fx.zC6.FieldWeapon', initialDelayMs: 300, exclusiveWeaponDelayMs: 0 }),
        comp('die', 'death.destroy', {}),
      ],
    },
    // death weapons: one that always fires, one that waits for an upgrade
    vehicle('fx.zC6.Exploder', [comp('boom', 'death.fireWeapon', { ...mux, ...dieFilter, deathWeapon: 'fx.zC6.DeathBlast', startsActive: true })]),
    vehicle('fx.zC6.NukeTank', [comp('boom', 'death.fireWeapon', { ...mux, ...dieFilter, triggeredBy: ['fx.zC6.UpgradeNuke'], deathWeapon: 'fx.zC6.DeathBlast', startsActive: false })]),
    // horde
    infantry('fx.zC6.Horder', [comp('horde', 'horde', hordeCfg)]),
    infantry('fx.zC6.LoneHorder', [comp('horde', 'horde', { ...hordeCfg, allowedNationalism: false })]),
    // propaganda
    {
      ...tank, id: 'fx.zC6.Tower', armorSets, kinds: ['immobile', 'structure'], locomotorSets: [], weaponSets: [],
      components: [
        ...(tank.components ?? []).filter((c) => c.type.startsWith('body')),
        comp('tower', 'propagandaTower', {
          radius: 100, delayBetweenUpdatesMs: 1000, healPercentEachSecond: 3, upgradedHealPercentEachSecond: 6, upgradeRequired: 'fx.zC6.UpgradeSubliminal',
          pulseFx: null, upgradedPulseFx: null, affectsSelf: false,
        }),
        comp('die', 'death.destroy', {}),
      ],
    },
    // healing
    healBarracks,
    infantry('fx.zC6.Seeker', [comp('seek', 'autoFindHealing', { scanRateMs: 300, scanRange: 400, neverHeal: 0.95, alwaysHeal: 0.25 })]),
    // create-time modules
    infantry('fx.zC6.VetStart', [comp('vet', 'onCreate.veterancy', { startingLevel: 'veteran', scienceRequired: null })], { experience: { value: [10, 10, 20, 40], required: [0, 100, 200, 400], trainable: true } }),
    infantry('fx.zC6.VetScience', [comp('vet', 'onCreate.veterancy', { startingLevel: 'elite', scienceRequired: 'fx.SCIENCE_Rank5' })], { experience: { value: [10, 10, 20, 40], required: [0, 100, 200, 400], trainable: true } }),
    infantry('fx.zC6.VetFixed', [comp('vet', 'onCreate.veterancy', { startingLevel: 'veteran', scienceRequired: null })], { experience: { value: [10, 10, 20, 40], required: [0, 100, 200, 400], trainable: false } }),
    // a tank with two weapons (primary: anti-ground, secondary: also ground and stronger) locked to the primary
    vehicle('fx.zC6.Locked', [comp('lock', 'onCreate.lockWeapon', { slotToLock: 'primary' })], {
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.TankGun' }, { slot: 'secondary', ref: 'fx.zC6.BigGun' }] }],
    }),
    vehicle('fx.zC6.Unlocked', [], {
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.TankGun' }, { slot: 'secondary', ref: 'fx.zC6.BigGun' }] }],
    }),
    // a fence: 60 long, starting at its position (xOffset 0), 2 thick
    {
      ...tank, id: 'fx.zC6.Fence', armorSets, kinds: ['immobile'], locomotorSets: [], weaponSets: [], fence: { width: 60, xOffset: 0 },
      geometry: { shape: 'box', majorRadius: 30, minorRadius: 1, height: 10 },
      components: [...(tank.components ?? []).filter((c) => c.type.startsWith('body')), comp('die', 'death.destroy', {})],
    },
    // a wall of a defensive kind carries a fence width too, but is a structure
    {
      ...tank, id: 'fx.zC6.DefenseWall', armorSets, kinds: ['immobile', 'structure', 'defensiveWall'], locomotorSets: [], weaponSets: [], fence: { width: 60, xOffset: 0 },
      geometry: { shape: 'box', majorRadius: 30, minorRadius: 5, height: 10 },
      components: [...(tank.components ?? []).filter((c) => c.type.startsWith('body')), comp('die', 'death.destroy', {})],
    },
  ];

  const weapon = (id: string, primary: number, radius: number, type: string, delay: number, affects: string[] = ['allies', 'enemies', 'neutrals']) => ({
    id, damage: { primary, primaryRadius: radius, secondary: 0, secondaryRadius: 0, type, deathType: 'normal' }, range: 100, minRange: 0, projectile: null,
    projectileSpeed: 400, delayBetweenShotsMs: { min: delay, max: delay }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [], radiusDamageAffects: affects,
  });
  const upgrades = [
    ...(ruleset.upgrades ?? []),
    { id: 'fx.zC6.UpgradeNuke', type: 'object' as const, cost: { money: 100, buildTimeSec: 1 } },
    { id: 'fx.zC6.UpgradeSubliminal', type: 'player' as const, cost: { money: 100, buildTimeSec: 1 } },
    { id: 'fx.Upgrade_Nationalism', type: 'player' as const, cost: { money: 100, buildTimeSec: 1 } },
  ];
  const gd = ruleset.gameData ?? {};
  return {
    ...ruleset,
    objects: [...objects, ...added],
    weapons: [
      ...(ruleset.weapons ?? []),
      weapon('fx.zC6.FieldWeapon', 4, 30, 'flame', 500),
      weapon('fx.zC6.DeathBlast', 50, 40, 'explosion', 1000),
      weapon('fx.zC6.BigGun', 100, 0, 'armorPiercing', 1000),
    ],
    armors: [
      ...(ruleset.armors ?? []),
      { id: C6_ARMOR, damagePercent: { armorPiercing: 100, smallArms: 100, normal: 100, unresistable: 100, flame: 100, explosion: 100, crush: 100, healing: 100, particleBeam: 100 } },
    ],
    upgrades,
    gameData: {
      ...gd,
      hooks: { ...(gd.hooks ?? {}), nationalismUpgrade: 'fx.Upgrade_Nationalism' },
      weaponBonuses: [
        ...(gd.weaponBonuses ?? []),
        { condition: 'horde', field: 'rateOfFire', percent: 150 },
        { condition: 'nationalism', field: 'rateOfFire', percent: 125 },
        { condition: 'enthusiastic', field: 'rateOfFire', percent: 125 },
        { condition: 'subliminal', field: 'rateOfFire', percent: 125 },
      ],
    },
  };
}
