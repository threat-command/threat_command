// Owner: WP-B. The templates WP-B's tests need beyond `fixture:m6b`, ADDED to it (never an edit of `m6b.ts`): spread the ruleset you are given and append.
// `m6bEngine.ts` applies A, B, C, D in that order. Ids start `fx.B.`. Literal values chosen by hand, never read from Zero Hour data.
//
//   stealth: fx.B.Pathfinder (innate, delay 0, `moving` forbidden, moveThreshold 3 per second, armed), fx.B.Fighter (innate, delay 1,500 ms = 45 ticks, `firingPrimary` forbidden, armed),
//            fx.B.GrantedDozer (stealth only through a grant, delay 2,000 ms), fx.B.Upgradable (stealth through `upgrade.stealth` fx.B.UpgradeStealth), fx.B.Hider (reveals itself within 40 of its victim)
//   detectors: fx.B.Scanner (rate 500 ms = 15 ticks, range 100), fx.B.MineDozer (rate 500 ms, requires `mine`), fx.B.Radar (initially disabled, range 0 = its vision 200)
//   garrisons: fx.B.Hut (a civilian building: neutral allowed, 4 occupants, enclosing, 3 fire points per state, heals), fx.B.FireBase (4 occupants, immune to clearing, not enclosing,
//              garrisonable until destroyed, hive body for `sniper`), fx.B.Microwave (a tank whose weapon is `killGarrisoned`), fx.B.Enemy (a target that shoots back)
//   rangers: fx.Ranger from fixture:base (rifle, range 100)
import type { RulesetInput } from '../../src';

type Obj = NonNullable<RulesetInput['objects']>[number];

const ARMOR = 'fx.BaseArmor';
const p3 = (x: number, y: number, z = 0) => ({ x, y, z });
const mux = (triggeredBy: string[] = []) => ({ triggeredBy, conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false });
const die = { key: 'die', type: 'death.destroy', config: {} };
const body = (type: 'body.active' | 'body.structure', hp: number) => ({ key: 'body', type, config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } });
const physics = { key: 'physics', type: 'physics', config: {} };
const turretless = { autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: true }, moodCheckRateMs: 500, forbidPlayerCommands: false, turretsLinked: false, turrets: [] };
const ai = { key: 'ai', type: 'ai.basic', config: turretless };

export const stealthBase = {
  ...mux(), stealthDelayMs: 0, stealthForbiddenConditions: [] as string[], moveThresholdSpeed: 0, innateStealth: true, orderIdleEnemiesToAttackMeUponReveal: false,
  friendlyOpacityMin: 0.5, friendlyOpacityMax: 1, pulseFrequencyMs: 1000, disguiseFx: null, disguiseRevealFx: null, disguiseTransitionTimeMs: 0, disguiseRevealTransitionTimeMs: 0,
  disguisesAsTeam: false, revealDistanceFromTarget: 0, grantedBySpecialPower: false, hintDetectableConditions: [] as string[], useRiderStealth: false, enemyDetectionEvaEvent: null, ownDetectionEvaEvent: null,
};
export const detectorBase = { ...mux(), detectionRateMs: 500, detectionRange: 100, canDetectWhileGarrisoned: false, canDetectWhileContained: false, extraRequiredKindOf: [] as string[], extraForbiddenKindOf: [] as string[], initiallyDisabled: false };
export const containBase = {
  containMax: 4, allowInsideKindOf: ['infantry'], forbidInsideKindOf: [] as string[], allowAlliesInside: true, allowEnemiesInside: false, allowNeutralInside: true, damagePercentToUnits: 0,
  burnedDeathToUnits: false, exitDelayMs: 0, numberOfExitPaths: 1, passengersAllowedToFire: true, passengersInTurret: false, doorOpenTimeMs: 0, exitBone: null, exitPaths: [],
};
const points = (z: number) => [p3(20, 10, z), p3(-20, 10, z), p3(0, -20, z)];
export const hutConfig = {
  ...containBase, immuneToClearBuildingAttacks: false, isEnclosingContainer: true, mobileGarrison: false, initialRoster: null, healObjects: true, timeForFullHealMs: 5000,
  firePoints: { pristine: points(15), damaged: points(10), reallyDamaged: points(5) },
};
export const bankCollapse = {
  minCollapseDelayMs: 500, maxCollapseDelayMs: 1000, collapseDamping: 0, maxShudder: 0.6, minBurstDelayMs: 250, maxBurstDelayMs: 800, bigBurstFrequency: 4,
  ocls: [{ phase: 'initial', ocl: 'fx.B.OclInitial' }, { phase: 'delay', ocl: 'fx.B.OclDelay' }, { phase: 'final', ocl: 'fx.B.OclFinal' }],
};
export const towerTopple = {
  minToppleDelayMs: 250, maxToppleDelayMs: 500, minToppleBurstDelayMs: 1500, maxToppleBurstDelayMs: 2500, structuralIntegrity: 0.75, structuralDecay: 1, crushingWeapon: 'fx.B.Toppled',
};
export const fireBaseConfig = {
  ...hutConfig, containMax: 4, immuneToClearBuildingAttacks: true, isEnclosingContainer: false, damagePercentToUnits: 100, healObjects: false,
};

const structure = (id: string, hp: number, extra: Partial<Obj>): Obj => ({
  id,
  geometry: { shape: 'box', majorRadius: 25, minorRadius: 25, height: 30 },
  vision: { range: 200 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  buildCompletion: 'placedByPlayer',
  ...extra,
  kinds: ['selectable', 'structure', 'immobile', ...(extra.kinds ?? [])],
  components: [body('body.structure', hp), ...(extra.components ?? []), die],
});

const infantry = (id: string, extra: Partial<Obj>, hp = 100): Obj => ({
  id,
  geometry: { shape: 'sphere', majorRadius: 4, minorRadius: 4, height: 8 },
  vision: { range: 150 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  locomotorSets: [{ set: 'normal', refs: ['fx.LegsLoco'] }],
  ...extra,
  kinds: ['selectable', 'infantry', 'canAttack', ...(extra.kinds ?? [])],
  components: [body('body.active', hp), ai, ...(extra.components ?? []), physics, die],
});

const gun = (id: string, range = 100, damage = 5, type = 'smallArms') => ({
  id, damage: { primary: damage, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type, deathType: 'normal' }, range, minRange: 0, projectile: null, projectileSpeed: 400,
  delayBetweenShotsMs: { min: 500, max: 500 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] as { condition: string; field: string; percent: number }[],
});
const armed = (weapon: string) => ({ weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary' as const, ref: weapon }] }] });

/** A civilian building has no destroy module: when it dies it stays on the map as its ruin (AsianBank, StanTallTower). */
const ruin = (o: Obj): Obj => ({ ...o, components: (o.components ?? []).filter((c) => c.type !== 'death.destroy') });

/** The Fire Base's body: `HiveStructureBody` with `PropagateDamageTypesToSlavesWhenExisting NONE +SNIPER`. */
function hive(o: Obj, swallow: string[]): Obj {
  const comps = [...(o.components ?? [])];
  comps[0] = { key: 'body', type: 'body.hive', config: { maxHealth: 1000, initialHealth: 1000, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0, propagateDamageTypesToSlavesWhenExisting: ['sniper'], swallowDamageTypesIfSlavesNotExisting: swallow } };
  return { ...o, components: comps };
}

export const extendWithB = (ruleset: RulesetInput): RulesetInput => ({
  ...ruleset,
  objects: [
    ...(ruleset.objects ?? []),
    infantry('fx.B.Pathfinder', { ...armed('fx.B.Rifle'), components: [{ key: 'stealth', type: 'stealth', config: { ...stealthBase, stealthForbiddenConditions: ['moving'], moveThresholdSpeed: 3 } }] }),
    infantry('fx.B.Fighter', {
      ...armed('fx.B.Rifle'), components: [{ key: 'stealth', type: 'stealth', config: { ...stealthBase, stealthDelayMs: 1500, stealthForbiddenConditions: ['firingPrimary'] } }],
    }),
    infantry('fx.B.GrantedDozer', { components: [{ key: 'stealth', type: 'stealth', config: { ...stealthBase, stealthDelayMs: 2000, innateStealth: false, grantedBySpecialPower: true, stealthForbiddenConditions: ['firingPrimary'] } }] }),
    infantry('fx.B.Upgradable', {
      components: [
        { key: 'stealth', type: 'stealth', config: { ...stealthBase, stealthDelayMs: 1000, innateStealth: false } },
        { key: 'upgradeStealth', type: 'upgrade.stealth', config: mux(['fx.B.UpgradeStealth']) },
      ],
    }),
    structure('fx.B.StealthMine', 10, { kinds: ['mine'], components: [{ key: 'stealth', type: 'stealth', config: stealthBase }] }),
    infantry('fx.B.Hider', { ...armed('fx.B.Rifle'), components: [{ key: 'stealth', type: 'stealth', config: { ...stealthBase, stealthDelayMs: 1000, revealDistanceFromTarget: 40 } }] }),
    // the Spy Satellite ping's block, key for key (SpySatellitePing in the stock INI: FinalVision 0, ShrinkDelay 10000, ShrinkTime 5000, GrowDelay 0, GrowTime 1000, GrowInterval 10, ChangeInterval 80)
    structure('fx.B.Ping', 50, {
      vision: { range: 300, shroudClearRange: 300 },
      components: [{ key: 'range', type: 'dynamicShroudClearingRange', config: { finalVision: 0, changeIntervalMs: 80, shrinkDelayMs: 10000, shrinkTimeMs: 5000, growDelayMs: 0, growTimeMs: 1000, growIntervalMs: 10 } }],
    }),
    structure('fx.B.Scanner', 300, { components: [{ key: 'detector', type: 'stealthDetector', config: detectorBase }] }),
    infantry('fx.B.MineDozer', { components: [{ key: 'detector', type: 'stealthDetector', config: { ...detectorBase, detectionRange: 0, extraRequiredKindOf: ['mine'] } }] }),
    structure('fx.B.Radar', 300, { components: [{ key: 'detector', type: 'stealthDetector', config: { ...detectorBase, detectionRange: 0, initiallyDisabled: true } }] }),
    infantry('fx.B.Enemy', { ...armed('fx.B.Rifle') }, 300),
    infantry('fx.B.Target', {}, 400),
    structure('fx.B.Hut', 400, { kinds: ['garrisonable'], commandSet: null, components: [{ key: 'garrison', type: 'container.garrison', config: hutConfig }] }),
    hive(structure('fx.B.FireBase', 1000, {
      kinds: ['garrisonable', 'garrisonableUntilDestroyed', 'canAttack'],
      components: [{ key: 'garrison', type: 'container.garrison', config: fireBaseConfig }],
    }), []),
    hive(structure('fx.B.FireBaseSwallow', 1000, {
      kinds: ['garrisonable', 'garrisonableUntilDestroyed', 'canAttack'],
      components: [{ key: 'garrison', type: 'container.garrison', config: fireBaseConfig }],
    }), ['sniper']),
    // mines, with the stock blocks of ChinaStandardMine (8 virtual mines, regenerates, 3.33 percent a second once the creator is gone, auto-heal 2 hp / 5 s after 15 s) and a Barracks that makes them
    {
      id: 'fx.B.RealMine', kinds: ['immobile', 'mine', 'stickToTerrainSlope', 'structure'], geometry: { shape: 'cylinder', majorRadius: 30, minorRadius: 1, height: 1 }, vision: { range: 0 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      components: [
        body('body.active', 100),
        { key: 'stealth', type: 'stealth', config: stealthBase },
        { key: 'field', type: 'minefield', config: { detonationWeapon: 'fx.B.MineWeapon', detonatedBy: ['enemies', 'neutral'], scootFromStartingPointMs: 0, repeatDetonateMoveThresh: 5, numVirtualMines: 8, regenerates: true, stopsRegenAfterCreatorDies: true, degenPercentPerSecondAfterCreatorDies: 3.33 } },
        { key: 'heal', type: 'autoHeal', config: { ...mux(), singleBurst: false, healingAmount: 2, healingDelayMs: 5000, startHealingDelayMs: 15000, radius: 0, affectsWholePlayer: false, skipSelfForHealing: false, requiredKindOf: [], forbiddenKindOf: [], initiallyActive: true } },
      ],
    },
    {
      id: 'fx.B.ScootMine', kinds: ['immobile', 'mine', 'structure'], geometry: { shape: 'cylinder', majorRadius: 30, minorRadius: 1, height: 1 }, vision: { range: 0 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      components: [
        body('body.active', 100),
        { key: 'field', type: 'minefield', config: { detonationWeapon: 'fx.B.MineWeapon', detonatedBy: ['enemies', 'neutral'], scootFromStartingPointMs: 1000, repeatDetonateMoveThresh: 5, numVirtualMines: 8, regenerates: true, stopsRegenAfterCreatorDies: true, degenPercentPerSecondAfterCreatorDies: 3.33 } },
      ],
    },
    // the CIA Intelligence power's building: the power (WP-A) calls `activate(duration)`; the test does it directly
    structure('fx.B.SpyCentre', 300, { components: [{ key: 'spy', type: 'spyVision', config: { ...mux(), needsUpgrade: false, selfPowered: false, spyOnKindOf: [] as string[], selfPoweredDurationMs: 0, selfPoweredIntervalMs: 0 } }] }),
    structure('fx.B.MineBarracks', 700, {
      geometry: { shape: 'box', majorRadius: 36, minorRadius: 44, height: 30 },
      components: [{
        key: 'mines', type: 'generateMinefield',
        config: { ...mux(['fx.UpgradeMines']), mineName: 'fx.B.RealMine', upgradedMineName: null, upgradable: false, upgradedTriggeredBy: [], distanceAroundObject: 40, minesPerSquareFoot: 0.004, randomized: false, smartBorder: true, smartBorderSkipInterior: true, alwaysCircular: true, generateOnlyOnDeath: false },
      }],
    }),
    {
      id: 'fx.B.ClearDozer', kinds: ['selectable', 'vehicle', 'dozer', 'canAttack'], geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 }, vision: { range: 150 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }], locomotorSets: [{ set: 'normal', refs: ['fx.LegsLoco'] }], commandSet: 'fx.B.ClearSet',
      weaponSets: [{ key: '', conditions: [], weapons: [] }, { key: 'mineClearingDetail', conditions: ['mineClearingDetail'], weapons: [{ slot: 'primary' as const, ref: 'fx.B.Disarm' }] }],
      components: [body('body.active', 200), ai, { key: 'detector', type: 'stealthDetector', config: { ...detectorBase, detectionRange: 0, extraRequiredKindOf: ['mine'] } }, physics, die],
    },
    // tech buildings, with the stock blocks of TechOilDerrick (AutoDepositUpdate: 12000 ms, 200, bonus 1000, +20 with Supply Lines), TechOilRefinery (-10% for vehicles) and TechReinforcementPad / the Supply Drop Zone (OCLUpdate: 120000 ms)
    structure('fx.B.OilDerrick', 2000, {
      kinds: ['techBuilding', 'capturable'],
      components: [
        { key: 'tech', type: 'techBuilding', config: {} },
        { key: 'deposit', type: 'autoDeposit', config: { depositTimingMs: 12000, depositAmount: 200, initialCaptureBonus: 1000, actualMoney: true, upgradedBoost: [{ upgrade: 'fx.B.UpgradeSupplyLines', boost: 20 }] } },
      ],
    }),
    structure('fx.B.Refinery', 1000, {
      kinds: ['techBuilding', 'capturable'],
      components: [
        { key: 'grant', type: 'onCreate.grantUpgrade', config: { upgradeToGrant: 'fx.B.UpgradeCostReduction', exemptStatus: [] } },
        { key: 'cost', type: 'upgrade.costModifier', config: { ...mux(['fx.B.UpgradeCostReduction']), effectKindOf: ['vehicle'], percentage: -10 } },
        { key: 'tech', type: 'techBuilding', config: {} },
      ],
    }),
    structure('fx.B.Pad', 500, {
      kinds: ['techBuilding', 'capturable'],
      components: [
        { key: 'tech', type: 'techBuilding', config: {} },
        { key: 'spawn', type: 'periodicSpawn', config: { ocl: null, minDelayMs: 120000, maxDelayMs: 120000, createAtEdge: true, factionTriggered: true, factionOcls: [{ faction: 'fx.FactionUsa', ocl: 'fx.B.OclPadUsa' }, { faction: 'fx.FactionChina', ocl: 'fx.B.OclPadChina' }] } },
      ],
    }),
    structure('fx.B.DropZone', 500, {
      components: [{ key: 'spawn', type: 'periodicSpawn', config: { ocl: 'fx.B.OclDrop', minDelayMs: 120000, maxDelayMs: 120000, createAtEdge: true, factionTriggered: false, factionOcls: [] } }],
    }),
    // civilian map objects, with the stock blocks of AsianBank (collapse), StanTallTower (topple), a crushable car, a fishing boat and the Chemical Bunker
    ruin(structure('fx.B.Bank', 200, {
      geometry: { shape: 'box', majorRadius: 50, minorRadius: 35, height: 100 }, kinds: ['garrisonable'],
      components: [
        { key: 'garrison', type: 'container.garrison', config: hutConfig },
        { key: 'collapse', type: 'structureCollapse', config: bankCollapse },
      ],
    })),
    ruin(structure('fx.B.Tower', 150, {
      geometry: { shape: 'box', majorRadius: 7, minorRadius: 7, height: 80 }, kinds: ['garrisonable'],
      components: [
        { key: 'garrison', type: 'container.garrison', config: hutConfig },
        { key: 'topple', type: 'structureTopple', config: towerTopple },
      ],
    })),
    {
      id: 'fx.B.Car', kinds: ['selectable', 'vehicle'], geometry: { shape: 'box', majorRadius: 12, minorRadius: 6, height: 6 }, vision: { range: 50 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }], locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }],
      components: [body('body.active', 100), { key: 'crushed', type: 'death.crushed', config: { deathTypes: ['crushed', 'splatted'], veterancyLevels: ['regular', 'veteran', 'elite', 'heroic'], exemptStatus: [], requiredStatus: [] } }, physics],
    },
    {
      id: 'fx.B.Monument', kinds: ['selectable', 'structure', 'immobile'], geometry: { shape: 'box', majorRadius: 20, minorRadius: 20, height: 20 }, vision: { range: 50 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      components: [body('body.active', 100), { key: 'keep', type: 'death.keep', config: { deathTypes: ['normal', 'exploded'], veterancyLevels: ['regular', 'veteran', 'elite', 'heroic'], exemptStatus: [], requiredStatus: [] } }],
    },
    {
      id: 'fx.B.Boat', kinds: ['selectable', 'vehicle', 'boat'], geometry: { shape: 'box', majorRadius: 30, minorRadius: 12, height: 12 }, vision: { range: 50 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      components: [body('body.active', 100), { key: 'float', type: 'float', config: { enabled: true } }, die],
    },
    structure('fx.B.ChemBunker', 400, {
      components: [{
        key: 'leak', type: 'fireWeapon.whenDamaged',
        config: {
          ...mux(), startsActive: true, reactionWeaponPristine: null, reactionWeaponDamaged: 'fx.B.Spill', reactionWeaponReallyDamaged: null, continuousWeaponPristine: null,
          continuousWeaponDamaged: null, continuousWeaponReallyDamaged: 'fx.B.Spill', damageTypes: ['smallArms', 'armorPiercing'], damageAmount: 1,
        },
      }],
    }),
    {
      id: 'fx.B.Microwave', kinds: ['selectable', 'vehicle', 'canAttack'], geometry: { shape: 'box', majorRadius: 15, minorRadius: 10, height: 10 }, vision: { range: 200 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }], locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }], ...armed('fx.B.MicrowaveBeam'),
      components: [body('body.active', 300), ai, physics, die],
    },
  ],
  weapons: [
    ...(ruleset.weapons ?? []),
    gun('fx.B.Rifle'),
    gun('fx.B.MicrowaveBeam', 120, 1, 'killGarrisoned'),
    // StructureMineWeapon: 100 landMine damage, radius 3 (secondary 100 radius 5), hits enemies and neutrals
    { ...gun('fx.B.MineWeapon', 0, 100, 'landMine'), damage: { primary: 100, primaryRadius: 5, secondary: 0, secondaryRadius: 0, type: 'landMine', deathType: 'exploded' }, radiusDamageAffects: ['enemies', 'neutrals'], delayBetweenShotsMs: { min: 0, max: 0 } },
    // DozerMineDisarmingWeapon: disarm, range 5, a clip of one reloaded in 4,000 ms, pre-attack 1,200 ms once per attack
    { ...gun('fx.B.Disarm', 5, 1, 'disarm'), targets: ['mine'], clipSize: 1, clipReloadMs: 4000, preAttackDelayMs: 1200, preAttackType: 'perAttack', radiusDamageAffects: ['allies', 'enemies', 'neutrals'], delayBetweenShotsMs: { min: 0, max: 0 } },
    // ToppledStructureWeapon: 9999 explosion, radius 20, hits everyone
    { ...gun('fx.B.Toppled', 100, 9999, 'explosion'), damage: { primary: 9999, primaryRadius: 20, secondary: 0, secondaryRadius: 0, type: 'explosion', deathType: 'exploded' }, delayBetweenShotsMs: { min: 0, max: 0 }, radiusDamageAffects: ['allies', 'enemies', 'neutrals'] },
    { ...gun('fx.B.Spill', 15, 2.5, 'poison'), damage: { primary: 2.5, primaryRadius: 40, secondary: 0, secondaryRadius: 0, type: 'poison', deathType: 'poisonedBeta' }, radiusDamageAffects: ['allies', 'enemies', 'neutrals'] },
  ],
  armors: (ruleset.armors ?? []).map((a) => (a.id === ARMOR ? { ...a, damagePercent: { ...a.damagePercent, explosion: 100, sniper: 100 } } : a)),
  commandSets: [...(ruleset.commandSets ?? []), { id: 'fx.B.ClearSet', slots: [{ slot: 1, command: 'fx.B.CmdDisarm' }] }],
  commands: [
    ...(ruleset.commands ?? []),
    { id: 'fx.B.CmdDisarm', action: 'fireWeapon', object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: 'primary', options: ['needTargetPos', 'okForMultiSelect', 'usesMineClearingWeaponSet'] },
  ],
  upgrades: [
    ...(ruleset.upgrades ?? []),
    { id: 'fx.B.UpgradeStealth', type: 'object', cost: { money: 0, buildTimeSec: 1 } },
    { id: 'fx.B.UpgradeCostReduction', type: 'object', cost: { money: 0, buildTimeSec: 1 } },
    { id: 'fx.B.UpgradeSupplyLines', type: 'player', cost: { money: 0, buildTimeSec: 1 } },
  ],
});
