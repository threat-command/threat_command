// Owner: WP-A (Milestone 6b). The templates, weapons, powers and creation lists WP-A's tests need beyond `fixture:m6b`, ADDED to it (never an edit of `m6b.ts`): this function spreads the
// ruleset it is given and appends. `m6bEngine.ts` applies A, B, C, D in that order. Every id starts `fxa.`; every value is a literal chosen by hand and typed with its arithmetic
// (never read from Zero Hour data or from a sim run). Config shapes follow the gen.rules/4 descriptors of packages/packs/src/simComponentsV4.ts.
//
//   Airborne delivery (fxa.StrikeCenter's power fxa.PowerStrike, 3,600 ticks = 120,000 ms, shared, needs fxa.SciStrike):
//     fxa.PlaneLoco   hover/air locomotor, 300 per s = 10 per tick, preferred height 100, turn 360 deg/s
//     fxa.Bomber      a transport with 3 slots, `ai.deliverPayload`, `death.powerCompletion`; fxa.Bomb falls (heightDie at 0) and blasts 100 in radius 40 where it dies
//     fxa.OclStrike   one bomber, three bombs, DeliveryDistance 450, DropDelay 200 ms = 6 ticks (a drop every 7 ticks: the delay counts down 6 updates, the 7th drops), no pre-open, one attempt
//     fxa.OclTwoPass  the same with MaxAttempts 2 and a bomber that overshoots (see tests)
//   Paradrop: fxa.OclParadrop drops 5 fxa.Ranger, each in an fxa.Chute (`container.parachute`, open after 25), ParachuteDirectly Yes
//   Cash hack: fxa.HackCenter, power fxa.PowerCashHack (1000, 2000 with fxa.SciHack2, 4000 with fxa.SciHack3)

import type { RulesetInput } from '../../src';

type Obj = NonNullable<RulesetInput['objects']>[number];
type Cmd = NonNullable<RulesetInput['commands']>[number];

const ARMOR = 'fx.BaseArmor';
const p3 = (x: number, y: number, z = 0) => ({ x, y, z });
const body = (type: 'body.active' | 'body.structure', hp: number) => ({ key: 'body', type, config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } });
// the die filter the importer writes: every death type and veterancy level listed (an EMPTY list would mean "none" to the combat package's death modules)
const die = { key: 'die', type: 'death.destroy', config: {} };
const dieFilter = {
  deathTypes: ['normal', 'none', 'crushed', 'burned', 'exploded', 'poisoned', 'toppled', 'flooded', 'suicided', 'lasered', 'detonated', 'splatted', 'poisonedBeta', 'poisonedGamma'],
  veterancyLevels: ['regular', 'veteran', 'elite', 'heroic'], exemptStatus: [] as string[], requiredStatus: [] as string[],
};
const aiCommon = { autoAcquire: { whenIdle: false, stealthed: false, notWhileAttacking: false, attackBuildings: false }, moodCheckRateMs: 1000, forbidPlayerCommands: false, turretsLinked: false, turrets: [] };
const containCore = {
  containMax: 6, allowInsideKindOf: ['projectile', 'infantry', 'parachute'], forbidInsideKindOf: [], allowAlliesInside: true, allowEnemiesInside: false, allowNeutralInside: false,
  damagePercentToUnits: 100, burnedDeathToUnits: false, exitDelayMs: 0, numberOfExitPaths: 1, passengersAllowedToFire: false, passengersInTurret: false, doorOpenTimeMs: 0, exitBone: null,
  exitPaths: [],
};
// `container.transport` adds the fields of a gen.rules/2 transport (the importer always writes them)
const transportCore = { ...containCore, initialPayload: null, armedRidersUpgradeMyWeaponSet: false, healthRegenPercentPerSec: 0 };
const deliveryData = {
  deliveryDistance: 450, preOpenDistance: 0, maxAttempts: 1, dropDelayMs: 200, dropOffset: p3(0, 0, 0), dropVariance: p3(0, 0, 0), inheritTransportVelocity: false,
  exitPitchRateDegPerSec: 0, parachuteDirectly: false, visibleItemsDroppedPerInterval: 0, visibleNumBones: 0, visiblePayloadTemplateName: null, visiblePayloadWeaponTemplate: null,
  selfDestructObject: false, fireWeapon: false, diveStartDistance: 0, diveEndDistance: 0, strafingWeaponSlot: null, strafeLength: 0, putInContainer: null,
};
/** A `deliverPayload` step of the fixture's bomber; tests override what they vary. */
export const deliverStep = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  kind: 'deliverPayload', transport: 'fxa.Bomber', startAtPreferredHeight: true, startAtMaxSpeed: true, formationSize: 1, formationSpacing: 25, weaponConvergenceFactor: 0,
  weaponErrorRadius: 0, delayDeliveryMaxMs: 0, payload: [{ object: 'fxa.Bomb', count: 3 }], ...deliveryData, ...over,
});
const step = deliverStep;
const cmd = (id: string, action: string, extra: Record<string, unknown> = {}): Cmd =>
  ({ id, action, object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [], ...extra }) as Cmd;
const power = (id: string, reloadMs: number, science: string | null, extra: Record<string, unknown> = {}) => ({
  id, power: id.replace('fxa.', ''), reloadMs, requiredScience: science, publicTimer: false, sharedSyncedTimer: false, detectionTimeMs: 0, viewObjectDurationMs: 0, viewObjectRange: 0,
  radiusCursorRadius: 75, shortcutPower: false, ...extra,
});
const powerBase = (specialPower: string) => ({ specialPower, startsPaused: false, scriptedSpecialPowerOnly: false });

const cannonData = {
  beginChargeMs: 5000, raiseAntennaMs: 4667, readyDelayMs: 2000, totalFiringMs: 10000, damagePerSecond: 400, totalDamagePulses: 40, widthGrowMs: 2000, beamTravelMs: 2500,
  damageType: 'particleBeam', damageRadiusScalar: 3.4, revealRange: 50, swathOfDeathDistance: 200, swathOfDeathAmplitude: 50, manualDrivingSpeed: 20, manualFastDrivingSpeed: 40,
  doubleClickToFastDriveDelayMs: 500, damagePulseRemnantObjectName: null, beamWidth: 26,
};

// the stock Neutron Missile's nine blasts (EA's data, typed by hand): ring delays in ms, inner and outer radius, maximum and minimum damage; the last three never go off (999,999 ms)
const blast = (delayMs: number, innerRadius: number, outerRadius: number, maxDamage: number, minDamage: number) =>
  ({ enabled: true, delayMs, innerRadius, outerRadius, maxDamage, minDamage, toppleSpeed: 0, pushForce: 0 });
const nukeBlasts = [
  blast(580, 60, 60, 0, 0), blast(660, 90, 90, 0, 0), blast(720, 120, 120, 0, 0), blast(850, 150, 150, 0, 0), blast(1000, 180, 180, 0, 0), blast(1180, 60, 210, 3500, 300),
  blast(999999, 0, 210, 0, 0), blast(999999, 0, 210, 0, 0), blast(999999, 0, 210, 0, 0),
];
const nukeData = {
  distanceToTravelBeforeTurning: 300, maxTurnRateDegPerSec: 7200, forwardDamping: 0.1, relativeSpeed: 2, targetFromDirectlyAbove: 500, specialAccelFactor: 1, specialSpeedTimeMs: 1500,
  specialSpeedHeight: 160, specialJitterDistance: 0.4,
};

const unit = (id: string, hp: number, loco: string, extra: Partial<Obj>): Obj => ({
  id, vision: { range: 150 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }], locomotorSets: [{ set: 'normal', refs: [loco] }], ...extra,
  components: [body('body.active', hp), ...(extra.components ?? [])],
} as Obj);

const structure = (id: string, hp: number, extra: Partial<Obj>): Obj => ({
  id, geometry: { shape: 'box', majorRadius: 25, minorRadius: 25, height: 30 }, vision: { range: 200 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  buildCompletion: 'placedByPlayer', ...extra, kinds: ['selectable', 'structure', 'immobile', ...(extra.kinds ?? [])],
  components: [body('body.structure', hp), ...(extra.components ?? []), die],
} as Obj);

/**
 * `GlobalData.SpecialPowerViewObject` (found by its id): NOT part of `fixture:m6b` (the scenarios of every package fire the phase 0 powers, which have a view object range and duration:
 * the template would give each of them a view object and move their recorded hashes). The view-object test adds it with `m6bAWorld({ extend: withViewObject })`.
 */
export function withViewObject(ruleset: RulesetInput): RulesetInput {
  return {
    ...ruleset,
    objects: [...(ruleset.objects ?? []), { id: 'fxa.SpecialPowerViewObject', kinds: ['immobile', 'unattackable', 'inert'], geometry: { shape: 'sphere', majorRadius: 1, minorRadius: 1, height: 1 }, vision: { range: 0, shroudClearRange: 150 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }], components: [body('body.active', 1), { key: 'del', type: 'deletion', config: { minLifetimeMs: 600000, maxLifetimeMs: 600000 } }, die] } as Obj],
  };
}

export function extendWithA(ruleset: RulesetInput): RulesetInput {
  const objects: Obj[] = [
    // ---- the strike: a center with the power, a bomber that carries three bombs, the bomb ----
    structure('fxa.StrikeCenter', 1000, {
      kinds: ['commandCenter'], commandSet: 'fxa.StrikeSet',
      components: [
        { key: 'strike', type: 'power.spawn', config: { ...powerBase('fxa.PowerStrike'), ocl: 'fxa.OclStrike', upgradeOcls: [{ science: 'fxa.SciStrike2', ocl: 'fxa.OclStrikeBig' }], createLocation: 'createAtEdgeNearTarget', referenceObject: null, adjustPositionToPassable: false } },
        { key: 'create', type: 'onCreate.specialPower', config: {} },
      ],
    }),
    structure('fxa.DropCenter', 1000, {
      kinds: ['commandCenter'], commandSet: 'fxa.DropSet',
      components: [
        { key: 'drop', type: 'power.spawn', config: { ...powerBase('fxa.PowerParadrop'), ocl: 'fxa.OclParadrop', upgradeOcls: [], createLocation: 'createAtEdgeNearTarget', referenceObject: null, adjustPositionToPassable: false } },
        { key: 'carpet', type: 'power.spawn', config: { ...powerBase('fxa.PowerCarpet'), ocl: 'fxa.OclCarpet', upgradeOcls: [], createLocation: 'createAtEdgeNearTarget', referenceObject: null, adjustPositionToPassable: false } },
        { key: 'create', type: 'onCreate.specialPower', config: {} },
      ],
    }),
    unit('fxa.Bomber', 200, 'fxa.PlaneLoco', {
      kinds: ['aircraft', 'selectable'], geometry: { shape: 'cylinder', majorRadius: 15, minorRadius: 15, height: 10 }, transportSlots: 0,
      components: [
        { key: 'physics', type: 'physics', config: {} },
        { key: 'contain', type: 'container.transport', config: { ...transportCore, containMax: 6 } },
        { key: 'ai', type: 'ai.deliverPayload', config: { ...aiCommon, doorDelayMs: 0, ...deliveryData } },
        { key: 'done', type: 'death.powerCompletion', config: { ...dieFilter, specialPower: 'fxa.PowerStrike' } },
        die,
      ],
    }),
    // the same aircraft with a door that takes 333 ms = 10 ticks to open (DoorDelay)
    unit('fxa.DoorBomber', 200, 'fxa.PlaneLoco', {
      kinds: ['aircraft', 'selectable'], geometry: { shape: 'cylinder', majorRadius: 15, minorRadius: 15, height: 10 }, transportSlots: 0,
      components: [
        { key: 'physics', type: 'physics', config: {} },
        { key: 'contain', type: 'container.transport', config: { ...transportCore, containMax: 6 } },
        { key: 'ai', type: 'ai.deliverPayload', config: { ...aiCommon, doorDelayMs: 333, ...deliveryData } },
        die,
      ],
    }),
    // a bomb: falls under gravity, dies 5 above the ground (heightDie, going down) and blasts where it dies
    unit('fxa.Bomb', 10, 'fxa.PlaneLoco', {
      kinds: ['projectile'], geometry: { shape: 'sphere', majorRadius: 3, minorRadius: 3, height: 3 }, transportSlots: 1, locomotorSets: [],
      components: [
        { key: 'physics', type: 'physics', config: {} },
        { key: 'height', type: 'heightDie', config: { targetHeight: 5, targetHeightIncludesStructures: false, onlyWhenMovingDown: true, destroyAttachedParticlesAtHeight: -1, snapToGroundOnDeath: true, initialDelayMs: 0 } },
        { key: 'blast', type: 'death.fireWeapon', config: { triggeredBy: [], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false, ...dieFilter, deathWeapon: 'fxa.BombBlast', startsActive: true } },
        { key: 'done', type: 'death.powerCompletion', config: { ...dieFilter, specialPower: 'fxa.PowerStrike' } },
        die,
      ],
    }),
    unit('fxa.Ranger', 100, 'fx.LegsLoco', {
      kinds: ['infantry', 'selectable', 'canAttack'], geometry: { shape: 'sphere', majorRadius: 4, minorRadius: 4, height: 8 }, transportSlots: 1,
      components: [{ key: 'physics', type: 'physics', config: {} }, { key: 'ai', type: 'ai.basic', config: aiCommon }, die],
    }),
    // a parachute: freefall until it has dropped 25, then the chute locomotor; it holds one rider
    unit('fxa.Chute', 50, 'fxa.ChuteLoco', {
      kinds: ['parachute'], geometry: { shape: 'sphere', majorRadius: 5, minorRadius: 5, height: 8 }, transportSlots: 1,
      locomotorSets: [{ set: 'normal', refs: ['fxa.ChuteLoco'] }, { set: 'freefall', refs: ['fxa.FreeFallLoco'] }],
      components: [
        { key: 'physics', type: 'physics', config: {} },
        { key: 'ai', type: 'ai.basic', config: aiCommon },
        { key: 'contain', type: 'container.parachute', config: { ...containCore, containMax: 1, pitchRateMaxDegPerSec: 0, rollRateMaxDegPerSec: 0, lowAltitudeDamping: 0.2, parachuteOpenDist: 25 } },
        die,
      ],
    }),
    // ---- the cash hack ----
    structure('fxa.HackCenter', 500, {
      commandSet: 'fxa.HackSet',
      components: [{ key: 'hack', type: 'power.cashHack', config: { ...powerBase('fxa.PowerCashHack'), moneyAmount: 1000, upgradeMoneyAmounts: [{ science: 'fxa.SciHack3', amount: 4000 }, { science: 'fxa.SciHack2', amount: 2000 }] } }],
    }),
    structure('fxa.Bank', 700, { kinds: ['commandCenter'] }),
    // ---- the Particle Cannon: stock timings (EA's data for the USA cannon, typed by hand) ----
    structure('fxa.BeamTower', 1000, {
      commandSet: 'fxa.BeamSet',
      components: [
        { key: 'power', type: 'power.ability', config: { ...powerBase('fxa.PowerBeam'), updateModuleStartsAttack: true } },
        { key: 'cannon', type: 'particleUplinkCannon', config: { ...powerBase('fxa.PowerBeam'), ...cannonData } },
        { key: 'create', type: 'onCreate.specialPower', config: {} },
      ],
    }),
    // ---- the small powers: the view object every power makes, the spy satellite hack, the cleanup ----
    structure('fxa.SpyCenter', 800, {
      commandSet: 'fxa.SpySet',
      components: [
        { key: 'spy', type: 'power.spyVision', config: { ...powerBase('fxa.PowerSpy'), baseDurationMs: 30000, bonusDurationPerCapturedMs: 10000, maxDurationMs: 60000 } },
        { key: 'contain', type: 'container.transport', config: { ...transportCore, containMax: 8, allowInsideKindOf: ['infantry'] } },
        { key: 'create', type: 'onCreate.specialPower', config: {} },
      ],
    }),
    unit('fxa.Medic', 100, 'fx.TreadLoco', {
      commandSet: 'fxa.MedicSet',
      kinds: ['vehicle', 'selectable'], geometry: { shape: 'box', majorRadius: 10, minorRadius: 6, height: 8 }, transportSlots: 0,
      components: [
        { key: 'physics', type: 'physics', config: {} },
        { key: 'ai', type: 'ai.basic', config: aiCommon },
        { key: 'clean', type: 'power.cleanupArea', config: { ...powerBase('fxa.PowerCleanup'), maxMoveDistanceFromLocation: 300 } },
        { key: 'create', type: 'onCreate.specialPower', config: {} },
        die,
      ],
    }),
    // ---- the Neutron Missile ----
    structure('fxa.NukeLauncher', 1000, {
      commandSet: 'fxa.NukeSet',
      components: [
        { key: 'launch', type: 'power.spawn', config: { ...powerBase('fxa.PowerNuke'), ocl: 'fxa.OclNuke', upgradeOcls: [], createLocation: 'createAtEdgeNearSource', referenceObject: null, adjustPositionToPassable: false } },
        { key: 'create', type: 'onCreate.specialPower', config: {} },
        { key: 'doors', type: 'missileLauncherBuilding', config: { ...powerBase('fxa.PowerNuke'), doorOpenTimeMs: 8000, doorWaitOpenTimeMs: 2000, doorCloseTimeMs: 8000 } },
      ],
    }),
    {
      id: 'fxa.NukeMissile', kinds: ['unattackable'], geometry: { shape: 'cylinder', majorRadius: 7, minorRadius: 1, height: 60 }, vision: { range: 300 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      components: [
        body('body.active', 99999999),
        { key: 'missile', type: 'neutronMissile', config: nukeData },
        { key: 'height', type: 'heightDie', config: { targetHeight: 100, targetHeightIncludesStructures: false, onlyWhenMovingDown: true, destroyAttachedParticlesAtHeight: -1, snapToGroundOnDeath: true, initialDelayMs: 1000 } },
        { key: 'done', type: 'death.powerCompletion', config: { ...dieFilter, specialPower: 'fxa.PowerNuke' } },
        { key: 'slow', type: 'slowDeath.neutronMissile', config: { ...dieFilter, destructionDelayMs: 3501, blasts: nukeBlasts, ocl: null } },
      ],
    } as Obj,
    // the Nuke Cannon's shell: a blast object (kill it to set it off)
    structure('fxa.Shell', 10, { components: [{ key: 'blast', type: 'neutronBlast', config: { blastRadius: 70, affectAirborne: false, affectAllies: false } }] }),
    unit('fxa.Truck', 200, 'fx.TreadLoco', { kinds: ['vehicle', 'selectable'], geometry: { shape: 'box', majorRadius: 10, minorRadius: 6, height: 8 }, transportSlots: 0, components: [{ key: 'physics', type: 'physics', config: {} }, { key: 'ai', type: 'ai.basic', config: aiCommon }, die] }),
    // ---- EMP, leaflets, Frenzy, the MOAB and the bunker buster ----
    // the pulse: lives 500 ms = 15 ticks, disables at 300 ms = 9 ticks, for 5,000 ms = 150 ticks, 60 around, not allies' vehicles, not its owner's buildings
    { id: 'fxa.EmpPulse', kinds: ['immobile', 'unattackable'], geometry: { shape: 'sphere', majorRadius: 2, minorRadius: 2, height: 2 }, components: [body('body.active', 1), { key: 'emp', type: 'emp', config: { disabledDurationMs: 5000, lifetimeMs: 500, startFadeMs: 300, effectRadius: 60, doesNotAffect: ['allies'], doesNotAffectMyOwnBuildings: true } }, die] } as Obj,
    structure('fxa.Factory', 400, { kinds: ['fsFactory'] }),
    structure('fxa.Lamp', 400, {}),
    // the leaflet: falls, dies 5 above the ground, disables enemy infantry and vehicles within 110 for 20,000 ms = 600 ticks (its Delay of 2,500 ms = 75 ticks never matters: nothing wakes it)
    unit('fxa.Leaflet', 10, 'fxa.PlaneLoco', {
      kinds: ['projectile'], geometry: { shape: 'sphere', majorRadius: 30, minorRadius: 1, height: 1 }, transportSlots: 1, locomotorSets: [],
      components: [
        { key: 'physics', type: 'physics', config: {} },
        { key: 'height', type: 'heightDie', config: { targetHeight: 5, targetHeightIncludesStructures: false, onlyWhenMovingDown: false, destroyAttachedParticlesAtHeight: -1, snapToGroundOnDeath: false, initialDelayMs: 0 } },
        { key: 'leaflet', type: 'leafletDrop', config: { disabledDurationMs: 20000, delayMs: 2500, affectRadius: 110 } },
        die,
      ],
    }),
    // Frenzy: a one-tick marker giving allies that can attack (not structures) within 200 FRENZY_ONE for 10,000 ms = 300 ticks
    { id: 'fxa.FrenzyMarker', kinds: ['immobile', 'unattackable'], geometry: { shape: 'sphere', majorRadius: 2, minorRadius: 2, height: 2 }, components: [body('body.active', 1), { key: 'bonus', type: 'weaponBonus', config: { requiredAffectKindOf: ['canAttack'], forbiddenAffectKindOf: ['structure'], bonusDurationMs: 10000, bonusDelayMs: 100000, bonusRange: 200, bonusConditionType: 'frenzyOne' } }, { key: 'del', type: 'deletion', config: { minLifetimeMs: 1, maxLifetimeMs: 1 } }, die] } as Obj,
    unit('fxa.Gunman', 100, 'fx.LegsLoco', {
      kinds: ['infantry', 'selectable', 'canAttack'], geometry: { shape: 'sphere', majorRadius: 4, minorRadius: 4, height: 8 },
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.RifleGun' }] }],
      components: [{ key: 'physics', type: 'physics', config: {} }, { key: 'ai', type: 'ai.basic', config: aiCommon }, die],
    }),
    // the MOAB: slides 10 % of the way to the target every tick it is high above the ground (CourseCorrectionScalar 0.9), falls, dies 5 above the ground
    unit('fxa.Moab', 10, 'fxa.PlaneLoco', {
      kinds: ['projectile'], geometry: { shape: 'sphere', majorRadius: 3, minorRadius: 3, height: 3 }, transportSlots: 1, locomotorSets: [],
      components: [
        { key: 'physics', type: 'physics', config: {} },
        { key: 'height', type: 'heightDie', config: { targetHeight: 5, targetHeightIncludesStructures: false, onlyWhenMovingDown: true, destroyAttachedParticlesAtHeight: -1, snapToGroundOnDeath: true, initialDelayMs: 0 } },
        { key: 'home', type: 'smartBombTargetHoming', config: { courseCorrectionScalar: 0.9 } },
        die,
      ],
    }),
    // the bunker buster: needs fxa.UpgradeBuster; kills what is in the garrisoned building it was aimed at and fires a shockwave of 50 in radius 80
    unit('fxa.BusterBomb', 10, 'fxa.PlaneLoco', {
      kinds: ['projectile'], geometry: { shape: 'sphere', majorRadius: 3, minorRadius: 3, height: 3 }, transportSlots: 1, locomotorSets: [],
      components: [
        { key: 'physics', type: 'physics', config: {} },
        { key: 'buster', type: 'bunkerBuster', config: { upgradeRequired: 'fxa.UpgradeBuster', seismicEffectRadius: 140, seismicEffectMagnitude: 6, shockwaveWeapon: 'fxa.BusterShock', occupantDamageWeapon: null } },
        die,
      ],
    }),
    // ---- the Spectre Gunship: a centre with the power and one deployment level, a gunship that circles, a gunner aboard ----
    structure('fxa.SpecCenter', 1000, {
      commandSet: 'fxa.SpecSet',
      components: [
        { key: 'power', type: 'power.ability', config: { ...powerBase('fxa.PowerSpectre'), updateModuleStartsAttack: true } },
        { key: 'deploy', type: 'spectreGunshipDeployment', config: { ...powerBase('fxa.PowerSpectre'), requiredScience: null, gunshipTemplateName: 'fxa.Gunship', attackAreaRadius: 200, createLocation: 'createAtEdgeFarthestFromTarget' } },
        { key: 'create', type: 'onCreate.specialPower', config: {} },
      ],
    }),
    unit('fxa.Gunship', 600, 'fxa.GunshipOrbit', {
      kinds: ['aircraft', 'vehicle', 'selectable'], geometry: { shape: 'box', majorRadius: 40, minorRadius: 10, height: 10 }, transportSlots: 0,
      locomotorSets: [{ set: 'normal', refs: ['fxa.GunshipOrbit'] }, { set: 'panic', refs: ['fxa.GunshipTransit'] }],
      components: [
        { key: 'physics', type: 'physics', config: {} },
        { key: 'ai', type: 'ai.basic', config: aiCommon },
        { key: 'power', type: 'power.ability', config: { ...powerBase('fxa.PowerSpectre'), updateModuleStartsAttack: true } },
        { key: 'ship', type: 'spectreGunship', config: { ...powerBase('fxa.PowerSpectre'), howitzerWeapon: 'fxa.SpecHowitzer', gattlingWeapon: 'fxa.Gunner', randomOffsetForHowitzer: 20, targetingReticleRadius: 25, orbitInsertionSlope: 0.7, gunshipOrbitRadius: 250, howitzerFiringRateMs: 300, howitzerFollowLagMs: 400, strafingIncrement: 20, attackAreaRadius: 200, orbitTimeMs: 10000 } },
        { key: 'contain', type: 'container.transport', config: { ...transportCore, containMax: 1, allowInsideKindOf: ['portableStructure', 'infantry'], passengersAllowedToFire: true } },
        die,
      ],
    }),
    unit('fxa.Gunner', 100, 'fx.LegsLoco', {
      locomotorSets: [], // a portable structure has no legs: with no locomotor nothing has to turn it, it counts as aligned
      kinds: ['infantry', 'portableStructure', 'canAttack'], geometry: { shape: 'sphere', majorRadius: 4, minorRadius: 4, height: 8 }, transportSlots: 1,
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxa.SpecGattling' }] }],
      components: [{ key: 'physics', type: 'physics', config: {} }, { key: 'ai', type: 'ai.basic', config: aiCommon }, die],
    }),
    // what the beam burns: 100,000 hp, takes half of the beam's damage type
    structure('fxa.Target', 100000, { armorSets: [{ key: '', conditions: [], armor: 'fxa.BeamArmor' }] }),
  ];
  return {
    ...ruleset,
    objects: [...(ruleset.objects ?? []), ...objects],
    locomotors: [
      ...(ruleset.locomotors ?? []),
      { id: 'fxa.PlaneLoco', surfaces: ['air'], speed: 300, acceleration: 3600, braking: 3600, lift: 300, turnRateDegPerSec: 360, preferredHeight: 100, appearance: 'hover', zAxis: 'surfaceRelativeHeight', apply2DFrictionWhenAirborne: true },
      // the Spectre's two locomotors: orbit 120 per s = 4 per tick, transit 290 = 9.67; both wings, minimum speed 60 (2), turn 50 deg/s, height 130
      { id: 'fxa.GunshipOrbit', surfaces: ['air'], speed: 120, minSpeed: 60, minTurnSpeed: 10, acceleration: 90, braking: 20, lift: 180, turnRateDegPerSec: 50, preferredHeight: 130, appearance: 'wings', zAxis: 'surfaceRelativeHeight', preferredHeightDamping: 1, apply2DFrictionWhenAirborne: true, airborneTargetingHeight: 30 },
      { id: 'fxa.GunshipTransit', surfaces: ['air'], speed: 290, minSpeed: 60, minTurnSpeed: 10, acceleration: 90, braking: 20, lift: 180, turnRateDegPerSec: 50, preferredHeight: 130, appearance: 'wings', zAxis: 'surfaceRelativeHeight', preferredHeightDamping: 1, apply2DFrictionWhenAirborne: true, airborneTargetingHeight: 30 },
      { id: 'fxa.ChuteLoco', surfaces: ['air'], speed: 150, acceleration: 60, braking: 100, lift: 100, turnRateDegPerSec: 120, appearance: 'hover', zAxis: 'surfaceRelativeHeight', preferredHeight: -1, speedLimitZ: 15, allowAirborneMotiveForce: true, apply2DFrictionWhenAirborne: true, closeEnoughDist: 50, closeEnoughDist3D: true },
      { id: 'fxa.FreeFallLoco', surfaces: ['air'], speed: 0, acceleration: 0, braking: 0, lift: 0, turnRateDegPerSec: 0, appearance: 'hover', zAxis: 'surfaceRelativeHeight', preferredHeight: -1, allowAirborneMotiveForce: true },
    ],
    armors: [...(ruleset.armors ?? []), { id: 'fxa.BeamArmor', damagePercent: { particleBeam: 50, explosion: 100, normal: 100, unresistable: 100 } }],
    weapons: [
      ...(ruleset.weapons ?? []),
      // the Spectre's: the gatling gunner (10 per shot, range 500, 10 ticks apart) and the howitzer (200 in radius 30, instant)
      { id: 'fxa.SpecGattling', damage: { primary: 10, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'normal', deathType: 'normal' }, range: 500, minRange: 0, projectile: null, projectileSpeed: 999, delayBetweenShotsMs: { min: 330, max: 330 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
      { id: 'fxa.SpecHowitzer', damage: { primary: 200, primaryRadius: 30, secondary: 0, secondaryRadius: 0, type: 'explosion', deathType: 'exploded' }, range: 0, minRange: 0, projectile: null, projectileSpeed: 999, delayBetweenShotsMs: { min: 0, max: 0 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
      { id: 'fxa.BusterShock', damage: { primary: 50, primaryRadius: 80, secondary: 0, secondaryRadius: 0, type: 'explosion', deathType: 'exploded' }, range: 0, minRange: 0, projectile: null, projectileSpeed: 999, delayBetweenShotsMs: { min: 0, max: 0 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
      // 100 damage in radius 40 around the point it dies, instant (no projectile)
      // the Neutron Missile's weapon: no damage of its own, its projectile is the missile
      { id: 'fxa.NukeWeapon', damage: { primary: 0, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'explosion', deathType: 'normal' }, range: 99999, minRange: 0, projectile: 'fxa.NukeMissile', projectileSpeed: 99999, delayBetweenShotsMs: { min: 0, max: 0 }, clipSize: 1, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
      { id: 'fxa.BombBlast', damage: { primary: 100, primaryRadius: 40, secondary: 0, secondaryRadius: 0, type: 'normal', deathType: 'exploded' }, range: 0, minRange: 0, projectile: null, projectileSpeed: 999, delayBetweenShotsMs: { min: 0, max: 0 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
    ],
    upgrades: [...(ruleset.upgrades ?? []), { id: 'fxa.UpgradeBuster', type: 'player', cost: { money: 0, buildTimeSec: 1 } }],
    sciences: [
      ...(ruleset.sciences ?? []),
      { id: 'fxa.SciStrike', prerequisites: ['fx.SCIENCE_Rank1'], purchaseCost: 1, grantable: true },
      { id: 'fxa.SciStrike2', prerequisites: ['fxa.SciStrike', 'fx.SCIENCE_Rank3'], purchaseCost: 1, grantable: true },
      { id: 'fxa.SciHack2', prerequisites: ['fx.SCIENCE_Rank1'], purchaseCost: 1, grantable: true },
      { id: 'fxa.SciHack3', prerequisites: ['fxa.SciHack2', 'fx.SCIENCE_Rank3'], purchaseCost: 1, grantable: true },
    ],
    // 3,600 ticks = 120,000 ms
    specialPowers: [
      ...(ruleset.specialPowers ?? []),
      power('fxa.PowerStrike', 120000, 'fxa.SciStrike', { sharedSyncedTimer: true, shortcutPower: true, viewObjectDurationMs: 10000, viewObjectRange: 150 }),
      power('fxa.PowerCashHack', 3000, null),
      // 240 s = 7,200 ticks, its own countdown, shown to everyone
      power('fxa.PowerBeam', 240000, null, { publicTimer: true, radiusCursorRadius: 50 }),
      power('fxa.PowerSpy', 3000, null),
      power('fxa.PowerCleanup', 3000, null),
      // 30 s = 900 ticks
      power('fxa.PowerSpectre', 30000, null, { radiusCursorRadius: 200 }),
      // 360 s = 10,800 ticks, shown to everyone
      power('fxa.PowerNuke', 360000, null, { publicTimer: true, radiusCursorRadius: 210 }),
      power('fxa.PowerParadrop', 3000, null),
      power('fxa.PowerCarpet', 3000, null),
    ],
    commandSets: [
      ...(ruleset.commandSets ?? []),
      { id: 'fxa.StrikeSet', slots: [{ slot: 1, command: 'fxa.CmdStrike' }] },
      { id: 'fxa.HackSet', slots: [{ slot: 1, command: 'fxa.CmdHack' }] },
      { id: 'fxa.BeamSet', slots: [{ slot: 1, command: 'fxa.CmdBeam' }] },
      { id: 'fxa.SpySet', slots: [{ slot: 1, command: 'fxa.CmdSpy' }] },
      { id: 'fxa.MedicSet', slots: [{ slot: 1, command: 'fxa.CmdCleanup' }] },
      { id: 'fxa.SpecSet', slots: [{ slot: 1, command: 'fxa.CmdSpectre' }] },
      { id: 'fxa.NukeSet', slots: [{ slot: 1, command: 'fxa.CmdNuke' }] },
      { id: 'fxa.DropSet', slots: [{ slot: 1, command: 'fxa.CmdParadrop' }, { slot: 2, command: 'fxa.CmdCarpet' }] },
    ],
    commands: [
      ...(ruleset.commands ?? []),
      cmd('fxa.CmdStrike', 'specialPower', { specialPower: 'fxa.PowerStrike', sciences: ['fxa.SciStrike'], options: ['needTargetPos', 'needSpecialPowerScience'] }),
      cmd('fxa.CmdParadrop', 'specialPower', { specialPower: 'fxa.PowerParadrop', options: ['needTargetPos'] }),
      cmd('fxa.CmdCarpet', 'specialPower', { specialPower: 'fxa.PowerCarpet', options: ['needTargetPos'] }),
      cmd('fxa.CmdNuke', 'specialPower', { specialPower: 'fxa.PowerNuke', options: ['needTargetPos'] }),
      cmd('fxa.CmdSpectre', 'specialPower', { specialPower: 'fxa.PowerSpectre', options: ['needTargetPos'] }),
      cmd('fxa.CmdSpy', 'specialPower', { specialPower: 'fxa.PowerSpy', options: [] }),
      cmd('fxa.CmdCleanup', 'specialPower', { specialPower: 'fxa.PowerCleanup', options: ['needTargetPos'] }),
      cmd('fxa.CmdBeam', 'specialPower', { specialPower: 'fxa.PowerBeam', options: ['needTargetPos'] }),
      cmd('fxa.CmdHack', 'specialPower', { specialPower: 'fxa.PowerCashHack', options: ['needTargetEnemyObject'] }),
    ],
    objectCreationLists: [
      ...(ruleset.objectCreationLists ?? []),
      { id: 'fxa.OclNuke', steps: [{ kind: 'fireWeapon', weapon: 'fxa.NukeWeapon' }] },
      { id: 'fxa.OclStrike', steps: [step()] },
      { id: 'fxa.OclStrikeBig', steps: [step({ payload: [{ object: 'fxa.Bomb', count: 5 }] })] },
      { id: 'fxa.OclCarpet', steps: [step({ deliveryDistance: 120, payload: [{ object: 'fxa.Bomb', count: 5 }] })] },
      { id: 'fxa.OclTwoPass', steps: [step({ maxAttempts: 2 })] },
      { id: 'fxa.OclParadrop', steps: [step({ deliveryDistance: 100, payload: [{ object: 'fxa.Ranger', count: 5 }], putInContainer: 'fxa.Chute', parachuteDirectly: true, dropDelayMs: 200 })] },
    ],
  } as RulesetInput;
}
