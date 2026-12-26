// `fixture:m6b`: the synthetic Milestone 6b ruleset (plan section 9.6), the powers, sciences and map-world counterpart of `fixture:base`. Literal values chosen by hand, never read
// from Zero Hour data. Ids start `fx.`. It spreads `fixture:base` (never edits it) and ADDS; component configs follow the gen.rules/4 descriptors of
// packages/packs/src/simComponentsV4.ts, and `tests/fixtures/m6b.test.ts` validates every config against its descriptor, so a work package that refines a descriptor sees the fixture
// fail first. Each work package adds the templates its own tests need in tests/fixtures/m6b{A,B,C,D}.ts (spread this ruleset, never edit it).
//
// Contents (the plan's list):
//   two command-centre-like structures sharing one synced power (fx.StrikeCenter, power fx.PowerStrike, 240 s = 7,200 ticks, science fx.SciStrike);
//   a power with its own timer and a public countdown (fx.BeamTower, power fx.PowerBeam, 240 s, science fx.SciBeam, not shared);
//   a power that starts paused until an upgrade (fx.LockedCenter, fx.PowerLocked, upgrade fx.UpgradeUnlock);
//   a garrisonable building with three fire points (fx.Bunker, ContainMax 3); a stealthed infantry (fx.Sneaker) and a detector (fx.Scanner);
//   a drone master whose upgrade spawns two slaves (fx.DroneMaster, upgrade fx.UpgradeDrones, OCL fx.OclDrones, slaves fx.Drone);
//   a mine-generating structure (fx.MineLayer, mines fx.Mine); a tech building paying a capture bonus (fx.Derrick); a strategy centre (fx.StrategyCentre);
//   a payload aircraft OCL (fx.OclAirstrike, transport fx.Bomber, payload fx.Bomb);
//   a fixture AI plan (skirmishAi for fx.FactionUsa): one power, one skill set, one garrison order.
// The kernel's own test module is `fx.power` (tests/fixtures/m6bPower.ts), registered by `fixture:m6b`'s parts: the real `power.*` module types are WP-A's.

import type { RulesetInput } from '../../src';
import { baseRuleset } from './base';

type Obj = NonNullable<RulesetInput['objects']>[number];

const ARMOR = 'fx.BaseArmor';
const p3 = (x: number, y: number, z = 0) => ({ x, y, z });
const body = (hp: number) => ({ key: 'body', type: 'body.structure', config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } });
const infantryBody = (hp: number) => ({ key: 'body', type: 'body.active', config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } });
const die = { key: 'die', type: 'death.destroy', config: {} };
const mux = (triggeredBy: string[] = []) => ({ triggeredBy, conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false });
const turretless = { autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: true }, moodCheckRateMs: 1000, forbidPlayerCommands: false, turretsLinked: false, turrets: [] };
const dieFilter = { deathTypes: [], veterancyLevels: [], exemptStatus: [], requiredStatus: [] };

/** A structure of the fixture: box footprint, base armour, `placedByPlayer`. */
const structure = (id: string, hp: number, extra: Partial<Obj>): Obj => ({
  id,
  geometry: { shape: 'box', majorRadius: 25, minorRadius: 25, height: 30 },
  vision: { range: 200 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  buildCompletion: 'placedByPlayer',
  ...extra,
  kinds: ['selectable', 'structure', 'immobile', ...(extra.kinds ?? [])],
  components: [body(hp), ...(extra.components ?? []), die],
});

const infantry = (id: string, extra: Partial<Obj>): Obj => ({
  id,
  geometry: { shape: 'sphere', majorRadius: 4, minorRadius: 4, height: 8 },
  vision: { range: 150 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  locomotorSets: [{ set: 'normal', refs: ['fx.LegsLoco'] }],
  ...extra,
  kinds: ['selectable', 'infantry', ...(extra.kinds ?? [])],
  components: [infantryBody(100), ...(extra.components ?? []), { key: 'physics', type: 'physics', config: {} }, die],
});

// ── the gen.rules/4 configs, by hand ───────────────────────────────────────────────────────
export const stealthConfig = {
  ...mux(), stealthDelayMs: 1000, stealthForbiddenConditions: ['moving'], moveThresholdSpeed: 0, innateStealth: true, orderIdleEnemiesToAttackMeUponReveal: false,
  friendlyOpacityMin: 0.5, friendlyOpacityMax: 1, pulseFrequencyMs: 1000, disguiseFx: null, disguiseRevealFx: null, disguiseTransitionTimeMs: 0, disguiseRevealTransitionTimeMs: 0,
  disguisesAsTeam: false, revealDistanceFromTarget: 0, grantedBySpecialPower: false, hintDetectableConditions: [], useRiderStealth: false, enemyDetectionEvaEvent: null, ownDetectionEvaEvent: null,
};
export const detectorConfig = { ...mux(), detectionRateMs: 500, detectionRange: 100, canDetectWhileGarrisoned: false, canDetectWhileContained: false, extraRequiredKindOf: [], extraForbiddenKindOf: [], initiallyDisabled: false };
export const containCore = {
  containMax: 3, allowInsideKindOf: ['infantry'], forbidInsideKindOf: [], allowAlliesInside: true, allowEnemiesInside: false, allowNeutralInside: false, damagePercentToUnits: 100,
  burnedDeathToUnits: false, exitDelayMs: 0, numberOfExitPaths: 1, passengersAllowedToFire: true, passengersInTurret: false, doorOpenTimeMs: 0, exitBone: null, exitPaths: [],
};
export const garrisonConfig = {
  ...containCore, immuneToClearBuildingAttacks: false, isEnclosingContainer: false, mobileGarrison: false, initialRoster: null, healObjects: true, timeForFullHealMs: 5000,
  // three fire points per damage state, object-local, as the model's FIREPOINT bones would give them
  firePoints: { pristine: [p3(20, 10, 15), p3(-20, 10, 15), p3(0, -20, 15)], damaged: [p3(20, 10, 10), p3(-20, 10, 10), p3(0, -20, 10)], reallyDamaged: [p3(20, 10, 5), p3(-20, 10, 5), p3(0, -20, 5)] },
  stationPoints: [], // the STATION bones of a non-enclosing garrison (WP-D, additive); the fixture stands its occupants at the fire points
};
export const spawnConfig = {
  slavesHaveFreeWill: false, spawnedRequireSpawner: true, spawnNumber: 2, spawnReplaceDelayMs: 0, spawnTemplates: ['fx.Drone'], oneShot: false, canReclaimOrphans: false, aggregateHealth: false,
  exitByBudding: false, initialBurst: 2,
};
export const slavedConfig = {
  guardMaxRange: 35, guardWanderRange: 35, attackRange: 75, attackWanderRange: 10, scoutRange: 75, scoutWanderRange: 10, distToTargetToGrantRangeBonus: 20, repairRange: 8,
  repairMinAltitude: 18, repairMaxAltitude: 24, repairRatePerSecond: 10, repairWhenBelowHealthPercent: 60, repairMinReadyTimeMs: 300, repairMaxReadyTimeMs: 750,
  repairMinWeldTimeMs: 250, repairMaxWeldTimeMs: 500, stayOnSameLayerAsMaster: true,
};
export const generateMinefieldConfig = {
  ...mux(['fx.UpgradeMines']), mineName: 'fx.Mine', upgradedMineName: null, upgradable: false, upgradedTriggeredBy: [], distanceAroundObject: 40, minesPerSquareFoot: 0.01, randomized: false,
  smartBorder: true, smartBorderSkipInterior: false, alwaysCircular: true, generateOnlyOnDeath: false,
};
export const minefieldConfig = {
  detonationWeapon: 'fx.MineBlast', detonatedBy: ['enemies', 'neutral'], scootFromStartingPointMs: 0, repeatDetonateMoveThresh: 5, numVirtualMines: 4, regenerates: true,
  stopsRegenAfterCreatorDies: true, degenPercentPerSecondAfterCreatorDies: 10,
};
export const autoDepositConfig = { depositTimingMs: 2000, depositAmount: 20, initialCaptureBonus: 1000, actualMoney: true, upgradedBoost: [] };
export const battlePlanConfig = {
  specialPower: 'fx.PowerPlans', startsPaused: false, scriptedSpecialPowerOnly: false, bombardmentPlanAnimationTimeMs: 7000, holdTheLinePlanAnimationTimeMs: 7000,
  searchAndDestroyPlanAnimationTimeMs: 7000, transitionIdleTimeMs: 0, validMemberKindOf: ['infantry', 'canAttack', 'vehicle'], invalidMemberKindOf: ['dozer', 'structure', 'aircraft', 'drone'],
  battlePlanChangeParalyzeTimeMs: 5000, holdTheLinePlanArmorDamageScalar: 0.9, searchAndDestroyPlanSightRangeScalar: 1.2, strategyCenterSearchAndDestroySightRangeScalar: 2,
  strategyCenterSearchAndDestroyDetectsStealth: true, strategyCenterHoldTheLineMaxHealthScalar: 2, strategyCenterHoldTheLineMaxHealthChangeType: 'preserveRatio',
};
export const powerSpawnConfig = { specialPower: 'fx.PowerAirstrike', startsPaused: false, scriptedSpecialPowerOnly: false, ocl: 'fx.OclAirstrike', upgradeOcls: [], createLocation: 'createAtEdgeNearTarget', referenceObject: null, adjustPositionToPassable: false };
const point3 = p3;

/** gen.rules/4 gives `ai.chinook` its combat-drop fields; fixture:base predates them, so its supply Chinook gets the fixture values. */
const dropFields = { numRopes: 4, perRopeDelayMinMs: 100, perRopeDelayMaxMs: 300, ropeFinalHeight: 0, rappelSpeed: 40, minDropHeight: 30 };
function withDropFields(o: Obj): Obj {
  return { ...o, components: o.components?.map((c) => (c.type === 'ai.chinook' ? { ...c, config: { ...(c.config as object), ...dropFields } } : c)) };
}

export function m6bRuleset(): RulesetInput {
  const base = baseRuleset();
  const cmd = (id: string, action: string, extra: Record<string, unknown> = {}) => ({ id, action, object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [], ...extra });
  const objects: Obj[] = [
    // Two of these share the synced power. Each carries the test module for the strike power and the generic ability to build nothing else.
    structure('fx.StrikeCenter', 1000, {
      kinds: ['commandCenter'], commandSet: 'fx.StrikeCenterSet',
      components: [{ key: 'power', type: 'fx.power', config: { power: 'fx.PowerStrike', activateOnBuild: true } }],
    }),
    // Its own countdown, a public timer, no science needed (the Particle Cannon's shape): ready 7,200 ticks after it is finished.
    structure('fx.BeamTower', 800, {
      commandSet: 'fx.BeamTowerSet',
      components: [{ key: 'power', type: 'fx.power', config: { power: 'fx.PowerBeam', activateOnBuild: true } }],
    }),
    // A power that waits for an upgrade (`StartsPaused` + `upgrade.unpausePower`).
    structure('fx.LockedCenter', 900, {
      commandSet: 'fx.LockedCenterSet',
      components: [
        { key: 'power', type: 'fx.power', config: { power: 'fx.PowerLocked', startsPaused: true } },
        { key: 'unlock', type: 'upgrade.unpausePower', config: { ...mux(['fx.UpgradeUnlock']), specialPower: 'fx.PowerLocked' } },
      ],
    }),
    structure('fx.Bunker', 400, { kinds: ['garrisonable'], components: [{ key: 'garrison', type: 'container.garrison', config: garrisonConfig }] }),
    infantry('fx.Sneaker', { components: [{ key: 'stealth', type: 'stealth', config: stealthConfig }] }),
    structure('fx.Scanner', 300, { components: [{ key: 'detector', type: 'stealthDetector', config: detectorConfig }] }),
    infantry('fx.Rifleman', { kinds: ['canAttack'], components: [{ key: 'ai', type: 'ai.basic', config: turretless }] }),
    // The drone master and its slaves (the upgrade spawns two through the OCL, the OCL tells each who its master is).
    infantry('fx.DroneMaster', {
      components: [
        { key: 'drones', type: 'upgrade.spawn', config: { ...mux(['fx.UpgradeDrones']), ocl: 'fx.OclDrones' } },
        { key: 'spawn', type: 'spawn', config: spawnConfig },
      ],
    }),
    infantry('fx.Drone', { kinds: ['drone'], components: [{ key: 'slaved', type: 'slaved', config: slavedConfig }] }),
    structure('fx.MineLayer', 600, { components: [{ key: 'mines', type: 'generateMinefield', config: generateMinefieldConfig }] }),
    structure('fx.Mine', 10, { kinds: ['mine'], components: [{ key: 'field', type: 'minefield', config: minefieldConfig }] }),
    // A tech building: neutral until captured, then pays 20 every 2 s after the 1,000 capture bonus.
    structure('fx.Derrick', 500, { kinds: ['techBuilding'], components: [{ key: 'tech', type: 'techBuilding', config: {} }, { key: 'deposit', type: 'autoDeposit', config: autoDepositConfig }] }),
    structure('fx.StrategyCentre', 800, { commandSet: 'fx.PlansSet', components: [{ key: 'plans', type: 'battlePlan', config: battlePlanConfig }] }),
    // The payload aircraft and what it drops.
    {
      id: 'fx.Bomber', kinds: ['aircraft', 'selectable'], geometry: { shape: 'cylinder', majorRadius: 15, minorRadius: 15, height: 10 }, vision: { range: 200 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }], locomotorSets: [{ set: 'normal', refs: ['fx.HoverLoco'] }],
      components: [infantryBody(200), { key: 'physics', type: 'physics', config: {} }, die],
    },
    { id: 'fx.Bomb', kinds: ['projectile'], geometry: { shape: 'sphere', majorRadius: 3, minorRadius: 3, height: 3 }, components: [infantryBody(10), die] },
  ];
  return {
    ...base,
    objects: [...base.objects.map(withDropFields), ...objects],
    weapons: [
      ...(base.weapons ?? []),
      { id: 'fx.MineBlast', damage: { primary: 50, primaryRadius: 20, secondary: 0, secondaryRadius: 0, type: 'explosion', deathType: 'exploded' }, range: 0, minRange: 0, projectile: null, projectileSpeed: 999, delayBetweenShotsMs: { min: 0, max: 0 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
    ],
    upgrades: [
      ...(base.upgrades ?? []),
      { id: 'fx.UpgradeUnlock', type: 'object', cost: { money: 0, buildTimeSec: 1 } },
      { id: 'fx.UpgradeDrones', type: 'object', cost: { money: 0, buildTimeSec: 1 } },
      { id: 'fx.UpgradeMines', type: 'player', cost: { money: 0, buildTimeSec: 1 } },
    ],
    // Sciences: two buyable at rank 1 and 3, one that needs another; the rank sciences are the base's.
    sciences: [
      ...(base.sciences ?? []),
      { id: 'fx.SCIENCE_Faction', prerequisites: [], purchaseCost: 0, grantable: false },
      { id: 'fx.SciStrike', prerequisites: ['fx.SCIENCE_Rank1'], purchaseCost: 1, grantable: true },
      { id: 'fx.SciBeam', prerequisites: ['fx.SCIENCE_Rank1'], purchaseCost: 1, grantable: true },
      { id: 'fx.SciPlans', prerequisites: ['fx.SCIENCE_Rank3'], purchaseCost: 1, grantable: true },
      { id: 'fx.SciUpgraded', prerequisites: ['fx.SciStrike', 'fx.SCIENCE_Rank3'], purchaseCost: 2, grantable: true },
    ],
    // reload times in ms: 240 s = 7,200 ticks, 120 s = 3,600 ticks, 60 s = 1,800 ticks
    specialPowers: [
      { id: 'fx.PowerStrike', power: 'strike', reloadMs: 240000, requiredScience: 'fx.SciStrike', publicTimer: false, sharedSyncedTimer: true, detectionTimeMs: 0, viewObjectDurationMs: 30000, viewObjectRange: 250, radiusCursorRadius: 100, shortcutPower: true },
      { id: 'fx.PowerBeam', power: 'beam', reloadMs: 240000, requiredScience: 'fx.SciBeam', publicTimer: true, sharedSyncedTimer: false, detectionTimeMs: 0, viewObjectDurationMs: 0, viewObjectRange: 0, radiusCursorRadius: 50, shortcutPower: false },
      { id: 'fx.PowerLocked', power: 'locked', reloadMs: 120000, requiredScience: null, publicTimer: false, sharedSyncedTimer: false, detectionTimeMs: 0, viewObjectDurationMs: 0, viewObjectRange: 0, radiusCursorRadius: 0, shortcutPower: false },
      { id: 'fx.PowerPlans', power: 'plans', reloadMs: 60000, requiredScience: 'fx.SciPlans', publicTimer: false, sharedSyncedTimer: false, detectionTimeMs: 0, viewObjectDurationMs: 0, viewObjectRange: 0, radiusCursorRadius: 0, shortcutPower: false },
      { id: 'fx.PowerAirstrike', power: 'airstrike', reloadMs: 120000, requiredScience: 'fx.SciUpgraded', publicTimer: false, sharedSyncedTimer: true, detectionTimeMs: 0, viewObjectDurationMs: 0, viewObjectRange: 0, radiusCursorRadius: 75, shortcutPower: true },
    ],
    commandSets: [
      ...(base.commandSets ?? []),
      { id: 'fx.StrikeCenterSet', slots: [{ slot: 1, command: 'fx.CmdStrike' }, { slot: 2, command: 'fx.CmdAirstrike' }, { slot: 14, command: 'fx.CmdSell' }] },
      { id: 'fx.BeamTowerSet', slots: [{ slot: 1, command: 'fx.CmdBeam' }] },
      { id: 'fx.LockedCenterSet', slots: [{ slot: 1, command: 'fx.CmdLocked' }] },
      { id: 'fx.PlansSet', slots: [{ slot: 1, command: 'fx.CmdPlans' }] },
      { id: 'fx.PurchaseRank1', slots: [{ slot: 1, command: 'fx.CmdBuyStrike' }, { slot: 2, command: 'fx.CmdBuyBeam' }] },
      { id: 'fx.PurchaseRank3', slots: [{ slot: 1, command: 'fx.CmdBuyPlans' }, { slot: 2, command: 'fx.CmdBuyUpgraded' }] },
      { id: 'fx.Shortcut', slots: [{ slot: 1, command: 'fx.CmdStrikeShortcut' }, { slot: 2, command: 'fx.CmdAirstrikeShortcut' }, { slot: 3, command: 'fx.CmdBeamShortcut' }] },
    ],
    commands: [
      ...(base.commands ?? []),
      cmd('fx.CmdStrike', 'specialPower', { specialPower: 'fx.PowerStrike', sciences: ['fx.SciStrike'], options: ['needTargetPos', 'needSpecialPowerScience'] }),
      cmd('fx.CmdStrikeShortcut', 'specialPowerFromShortcut', { specialPower: 'fx.PowerStrike', sciences: ['fx.SciStrike'], options: ['needTargetPos', 'needSpecialPowerScience'] }),
      cmd('fx.CmdAirstrike', 'specialPower', { specialPower: 'fx.PowerAirstrike', sciences: ['fx.SciUpgraded'], options: ['needTargetEnemyObject', 'needTargetNeutralObject', 'needSpecialPowerScience'] }),
      cmd('fx.CmdAirstrikeShortcut', 'specialPowerFromShortcut', { specialPower: 'fx.PowerAirstrike', sciences: ['fx.SciUpgraded'], options: ['needTargetEnemyObject', 'needTargetNeutralObject', 'needSpecialPowerScience'] }),
      cmd('fx.CmdBeam', 'specialPower', { specialPower: 'fx.PowerBeam', sciences: ['fx.SciBeam'], options: ['needTargetPos', 'needSpecialPowerScience'] }),
      cmd('fx.CmdBeamShortcut', 'specialPowerFromShortcut', { specialPower: 'fx.PowerBeam', sciences: ['fx.SciBeam'], options: ['needTargetPos', 'needSpecialPowerScience'] }),
      cmd('fx.CmdLocked', 'specialPower', { specialPower: 'fx.PowerLocked', options: [] }),
      cmd('fx.CmdPlans', 'specialPower', { specialPower: 'fx.PowerPlans', sciences: ['fx.SciPlans'], options: ['needSpecialPowerScience'] }),
      cmd('fx.CmdBuyStrike', 'purchaseScience', { sciences: ['fx.SciStrike'] }),
      cmd('fx.CmdBuyBeam', 'purchaseScience', { sciences: ['fx.SciBeam'] }),
      cmd('fx.CmdBuyPlans', 'purchaseScience', { sciences: ['fx.SciPlans'] }),
      cmd('fx.CmdBuyUpgraded', 'purchaseScience', { sciences: ['fx.SciUpgraded'] }),
    ],
    objectCreationLists: [
      ...(base.objectCreationLists ?? []),
      // the drone master's upgrade: two drones around the master
      {
        id: 'fx.OclDrones',
        steps: [{
          kind: 'createObject', objects: ['fx.Drone'], count: 2, disposition: ['likeExisting'], dispositionIntensity: 0, offset: point3(0, 0),
          minHealthPercent: 100, maxHealthPercent: 100, minLifetimeMs: 0, maxLifetimeMs: 0, containInsideSourceObject: false, inheritsVeterancy: false,
          skipIfSignificantlyAirborne: false, requiresLivePlayer: false, preserveLayer: true, invulnerableTimeMs: 0, spreadFormation: false,
        }],
      },
      // a payload aircraft: one bomber, three bombs, dropped 450 from the target every 500 ms (15 ticks)
      {
        id: 'fx.OclAirstrike',
        steps: [{
          kind: 'deliverPayload', transport: 'fx.Bomber', startAtPreferredHeight: true, startAtMaxSpeed: false, formationSize: 1, formationSpacing: 25, weaponConvergenceFactor: 0,
          weaponErrorRadius: 0, delayDeliveryMaxMs: 0, payload: [{ object: 'fx.Bomb', count: 3 }], deliveryDistance: 450, preOpenDistance: 0, maxAttempts: 1, dropDelayMs: 500,
          dropOffset: point3(0, 0, -10), dropVariance: point3(0, 0, 0), inheritTransportVelocity: true, exitPitchRateDegPerSec: 0, parachuteDirectly: false,
          visibleItemsDroppedPerInterval: 0, visibleNumBones: 0, visiblePayloadTemplateName: null, visiblePayloadWeaponTemplate: null, selfDestructObject: false, fireWeapon: false,
          diveStartDistance: 0, diveEndDistance: 0, strafingWeaponSlot: null, strafeLength: 0, putInContainer: null,
        }],
      },
    ],
    factions: [
      {
        id: 'fx.FactionUsa', side: 'fx.usa', playable: true, startMoney: 0, startingBuilding: 'fx.CommandCenter', startingUnits: ['fx.Dozer'], intrinsicSciences: ['fx.SCIENCE_Faction'],
        purchaseScienceSets: [{ rank: 1, commandSet: 'fx.PurchaseRank1' }, { rank: 3, commandSet: 'fx.PurchaseRank3' }], powerShortcutSet: 'fx.Shortcut',
      },
      { id: 'fx.FactionChina', side: 'fx.china', playable: true, startMoney: 0, startingBuilding: 'fx.ChinaCommandCenter', startingUnits: ['fx.Dozer'], intrinsicSciences: [], purchaseScienceSets: [], powerShortcutSet: null },
    ],
    // The fixture AI plan: one power, one skill set, one garrison order. Literal and tiny; the vocabulary of the script kinds is WP-D's (the kinds below are the plan's).
    skirmishAi: [{
      id: 'fx.FactionUsa',
      sideInfo: { gatherers: { easy: 1, normal: 1, hard: 1 }, baseDefense: null, skillSets: [['fx.SciStrike', 'fx.SciPlans']] },
      buildList: [],
      teams: [{
        name: 'teamGarrison', units: [{ template: 'fx.Rifleman', min: 1, max: 1 }], priority: 1, successIncrease: 1, failureDecrease: 1, maxInstances: 1, productionCondition: null,
        onCreate: null, genericHooks: [], initialIdleFrames: 0, autoReinforce: false, recruitable: true, executeActionsOnCreate: false, aggressiveness: 0,
        onDestroyed: null, onIdle: null, enemySighted: null, allClear: null, onUnitDestroyed: null, attackCommonTarget: false, destroyedThreshold: 0, singleton: false,
      }],
      scripts: [
        { name: 'Fire the strike', active: true, oneShot: false, difficulties: ['easy', 'normal', 'hard'], subroutine: false, delaySeconds: 5, when: [[{ kind: 'specialPowerReady', args: ['fx.PowerStrike'] }]], then: [{ kind: 'skirmishFireSpecialPowerAtMostCost', args: ['fx.PowerStrike'] }], otherwise: [] },
        { name: 'Garrison orders', active: true, oneShot: true, difficulties: ['easy', 'normal', 'hard'], subroutine: false, delaySeconds: 0, when: [[{ kind: 'namedNotDestroyed', args: ['Player1 Garrison1'] }]], then: [{ kind: 'teamEnterNamed', args: [{ team: 'this' }, 'Player1 Garrison1'] }], otherwise: [] },
      ],
      objectLists: [],
      attackPrioritySets: [],
      unsupported: [],
    }],
  };
}
