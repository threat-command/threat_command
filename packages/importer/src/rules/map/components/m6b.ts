// SPDX-License-Identifier: GPL-3.0-or-later
// Derived from EA's GeneralsMD module data classes (SpecialPowerModule.cpp, OCLSpecialPower.cpp and others) (Command & Conquer Generals Zero Hour source, Copyright 2025 Electronic Arts Inc., GPL-3.0-or-later with additional terms).
// Modified: ported to TypeScript. See LICENSE and NOTICE.
// The component mappers of the Milestone 6b types (gen.rules/4, plan section 6 item 3): module block to the typed config of
// `packages/packs/src/simComponentsV4.ts`. Field lists and constructor defaults are the module data classes of EA's source
// (`GeneralsMD/Code/GameEngine`): SpecialPowerModule.cpp, OCLSpecialPower.cpp, CashHackSpecialPower.cpp, SpyVisionSpecialPower.cpp,
// CleanupAreaPower.cpp, SpecialPowerCompletionDie.cpp, DeliverPayloadAIUpdate.{h,cpp}, ParachuteContain.cpp, ParticleUplinkCannonUpdate.cpp,
// NeutronMissileUpdate.cpp, NeutronMissileSlowDeathUpdate.cpp, NeutronBlastBehavior.h, MissileLauncherBuildingUpdate.h,
// SpectreGunshipUpdate.cpp, SpectreGunshipDeploymentUpdate.cpp, EMPUpdate.h (EMP and leaflets), WeaponBonusUpdate.cpp,
// SmartBombTargetHomingUpdate.h, BunkerBusterBehavior.cpp, DynamicShroudClearingRangeUpdate.cpp, GarrisonContain.{cpp,h},
// HiveStructureBody.h, StructureCollapseUpdate.cpp, StructureToppleUpdate.cpp, FloatUpdate.cpp, FireWeaponWhenDamagedBehavior.h,
// AutoDepositUpdate.h, CostModifierUpgrade.cpp, OCLUpdate.cpp, BattlePlanUpdate.cpp, SpyVisionUpdate.h, GenerateMinefieldBehavior.cpp,
// MinefieldBehavior.cpp, SpecialAbilityUpdate.h, StickyBombUpdate.h, SlavedUpdate.h, PointDefenseLaserUpdate.cpp, DeployStyleAIUpdate.h,
// AssaultTransportAIUpdate.h, ChinookAIUpdate.cpp, EjectPilotDie.cpp, PilotFindVehicleUpdate.cpp, PoisonedBehavior.cpp,
// CleanupHazardUpdate.cpp, FirestormDynamicGeometryInfoUpdate.cpp, DynamicGeometryInfoUpdate.cpp, HackInternetAIUpdate.h, InternetHackContain.cpp.
// Every key a mapper reads leaves the component's `unmapped`; presentation keys with no engine meaning (FX lists, particle systems,
// sounds, decals, bone names for effects, message labels) stay there, exactly as the earlier schemas leave them.
import type {
  AiAssaultTransportConfig, AiChinookConfigV4, AiDeliverPayloadConfig, AiDeployStyleConfig, AiHackInternetConfig, AiWanderConfig, AutoDepositConfig,
  BattlePlanConfig, BodyHiveConfig, BunkerBusterConfig, CleanupHazardConfig, CommandButtonHuntConfig, ContainGarrisonConfig, ContainInternetHackConfig,
  ContainParachuteConfig, DeathCrushedConfig, DeathEjectPilotConfig, DeathKeepConfig, DeathPowerCompletionConfig, DeliverPayloadDataConfig,
  DynamicShroudClearingRangeConfig, EmpConfig, FireWeaponWhenDamagedConfig, FirestormDynamicGeometryInfoConfig, FloatConfig,
  GenerateMinefieldConfig, LeafletDropConfig, MinefieldConfig, MissileLauncherBuildingConfig, NeutronBlastConfig, NeutronBlastRing, NeutronMissileConfig,
  OclCreateLocation, OnCreatePreorderConfig, OnCreateSpecialPowerConfig, PeriodicSpawnConfig, PilotFindVehicleConfig, PointDefenseLaserConfig,
  PoisonedConfig, PowerAbilityConfig, PowerCashHackConfig, PowerCleanupAreaConfig, PowerSpawnConfig, PowerSpyVisionConfig, ParticleUplinkCannonConfig,
  ProjectileStreamConfig, SlavedConfig, SlowDeathNeutronMissileConfig, SmartBombTargetHomingConfig, SpecialAbilityConfig, SpecialPowerModuleConfig,
  SpectreGunshipConfig, SpectreGunshipDeploymentConfig, SpyVisionConfig, StickyBombConfig, StructureCollapseConfig, StructureToppleConfig, TechBuildingConfig,
  UpgradeCostModifierConfig, UpgradeStealthConfig, WeaponBonusUpdateConfig,
} from '@threat-command/packs/sim';
import { OCL_CREATE_LOCATIONS } from '@threat-command/packs/sim';
import type { BlockCursor, MapContext, Point3 } from '../../contracts';
import { coord3 } from '../coords';
import {
  DAMAGE_TYPES, KIND_OF, MAX_HEALTH_CHANGE_TYPES, OCL_CREATE_LOCS, GUNSHIP_CREATE_LOCS, RELATIONSHIPS, SLOW_DEATH_PHASES, WEAPON_AFFECTS,
  WEAPON_BONUS_CONDITIONS, WEAPON_SLOTS,
} from '../names';
import { Reader, engineName, flagNames, report } from '../reader';
import type { Where } from '../reader';
import { ref, refList, softRef } from '../refs';
import { isNone, scanInt } from '../tokens';
import { aiCommon } from './ai';
import { mapBody } from './body';
import { OPEN_CORE, containCore } from './contain';
import { mapAiChinook } from './economy';
import type { Scope } from './scope';
import { applyAllFlags } from './scope';
import { boneSeriesOf, framesToMs, mux } from './shared';

/** An effectively unbounded time: UINT_MAX frames in milliseconds, as the M5/M6 mappers write "never". */
const NEVER_MS = Math.round((4294967295 * 1000) / 30);
const kinds = (s: Scope, key: string): string[] => flagNames(KIND_OF, s.cur.takeAll(key), [], s.ctx, s.w, key);
/** A free-text name (a bone, an object kept as a plain string): the first token, or null for none. */
const text = (s: Scope, key: string): string | null => { const t = s.r.word(key); return t === undefined || isNone(t) ? null : t; };
const point0: Point3 = { x: 0, y: 0, z: 0 };

// ── WP-A: powers, superweapons, airborne delivery ────────────────────────────────────────────────

/** `SpecialPowerModuleData` (SpecialPowerModule.cpp:96-130): the template and the two flags; `InitiateSound` stays in `unmapped`. */
function powerBase(s: Scope): SpecialPowerModuleConfig {
  return {
    specialPower: ref('specialPower', s.r.word('SpecialPowerTemplate'), s.ctx, s.w, 'specialPower'),
    startsPaused: s.r.bool('StartsPaused', false),
    scriptedSpecialPowerOnly: s.r.bool('ScriptedSpecialPowerOnly', false),
  };
}

/** `TheOCLCreateLocTypeNames` / `TheGunshipCreateLocTypeNames`: the first value of either list is the constructor default. */
function createLocation(s: Scope, table: typeof OCL_CREATE_LOCS, def: OclCreateLocation): OclCreateLocation {
  const f = s.cur.take('CreateLocation');
  if (!f) return def;
  const n = engineName(table, f.values[0], s.ctx, s.w, 'CreateLocation') ?? def;
  if (!(OCL_CREATE_LOCATIONS as readonly string[]).includes(n)) {
    report(s.ctx, s.w, 'error', 'bad-value', `CreateLocation = ${f.values[0] ?? ''}: no engine create location`);
    return def;
  }
  return n as OclCreateLocation;
}

/** `NAME VALUE` pairs of a pair-list key (`UpgradeMoneyAmount SCIENCE_CashHack2 2000`). */
function pairs(s: Scope, key: string): { name: string; value: string }[] {
  const out: { name: string; value: string }[] = [];
  for (const f of s.cur.takeAll(key)) {
    if (f.values.length < 2) { report(s.ctx, s.w, 'error', 'bad-value', `${key} = ${f.values.join(' ')} is not NAME VALUE`); continue; }
    out.push({ name: f.values[0]!, value: f.values[1]! });
  }
  return out;
}

export function mapPowerSpawn(s: Scope): PowerSpawnConfig {
  const base = powerBase(s);
  return {
    ...base,
    ocl: s.oclKey('OCL'),
    // parseOCLUpgradePair: SCIENCE OCL, in file order (the last whose science the owner holds wins)
    upgradeOcls: pairs(s, 'UpgradeOCL').flatMap((p) => {
      const science = ref('science', p.name, s.ctx, s.w, 'upgradeOcls.science');
      const ocl = s.ocl(p.value, 'upgradeOcls.ocl');
      return science !== null && ocl !== null ? [{ science, ocl }] : [];
    }),
    createLocation: createLocation(s, OCL_CREATE_LOCS, 'createAtEdgeNearSource'),
    referenceObject: s.soft('object', s.r.word('ReferenceObject'), 'referenceObject'),
    adjustPositionToPassable: s.r.bool('OCLAdjustPositionToPassable', false),
  };
}

export function mapPowerAbility(s: Scope): PowerAbilityConfig {
  const base = powerBase(s);
  return { ...base, updateModuleStartsAttack: s.r.bool('UpdateModuleStartsAttack', false) };
}

export function mapPowerCashHack(s: Scope): PowerCashHackConfig {
  const base = powerBase(s);
  return {
    ...base,
    moneyAmount: s.r.int('MoneyAmount', 0),
    upgradeMoneyAmounts: pairs(s, 'UpgradeMoneyAmount').flatMap((p) => {
      const science = ref('science', p.name, s.ctx, s.w, 'upgradeMoneyAmounts.science');
      const amount = scanInt(p.value);
      if (amount === undefined) { report(s.ctx, s.w, 'error', 'bad-value', `UpgradeMoneyAmount: "${p.value}" is not an integer`); return []; }
      return science !== null ? [{ science, amount }] : [];
    }),
  };
}

export function mapPowerSpyVision(s: Scope): PowerSpyVisionConfig {
  const base = powerBase(s);
  return {
    ...base,
    baseDurationMs: s.r.uint('BaseDuration', 0),
    bonusDurationPerCapturedMs: s.r.uint('BonusDurationPerCaptured', 0),
    maxDurationMs: s.r.uint('MaxDuration', 0),
  };
}

export function mapPowerCleanupArea(s: Scope): PowerCleanupAreaConfig {
  const base = powerBase(s);
  return { ...base, maxMoveDistanceFromLocation: s.r.real('MaxMoveDistanceFromLocation', 0) };
}

export const mapOnCreateSpecialPower = (_s: Scope): OnCreateSpecialPowerConfig => ({});

export function mapDeathPowerCompletion(s: Scope): DeathPowerCompletionConfig {
  const filter = s.dieFilter();
  return { ...filter, specialPower: ref('specialPower', s.r.word('SpecialPowerTemplate'), s.ctx, s.w, 'specialPower') };
}

/**
 * `DeliverPayloadData` (DeliverPayloadAIUpdate.h:251-300, `getFieldParse` .cpp:60-102): the block the creation-list nugget and the aircraft's own
 * module share. `maxAttempts` defaults to 1 here (the data class); the module's own constructor field is read by `mapAiDeliverPayload`.
 */
export function deliverPayloadData(b: BlockCursor, ctx: MapContext, w: Where, maxAttemptsDefault: number): DeliverPayloadDataConfig {
  const r = new Reader(b, ctx, w);
  const slot = r.word('StrafingWeaponSlot');
  return {
    deliveryDistance: r.real('DeliveryDistance', 0),
    preOpenDistance: r.real('PreOpenDistance', 0),
    maxAttempts: r.int('MaxAttempts', maxAttemptsDefault),
    dropDelayMs: r.uint('DropDelay', 0),
    dropOffset: coord3(b.take('DropOffset'), point0, ctx, w),
    dropVariance: coord3(b.take('DropVariance'), point0, ctx, w),
    inheritTransportVelocity: r.bool('InheritTransportVelocity', false),
    exitPitchRateDegPerSec: r.real('ExitPitchRate', 0),
    parachuteDirectly: r.bool('ParachuteDirectly', false),
    visibleItemsDroppedPerInterval: r.int('VisibleItemsDroppedPerInterval', 0),
    visibleNumBones: r.int('VisibleNumBones', 0),
    visiblePayloadTemplateName: softRef('object', r.word('VisiblePayloadTemplateName'), ctx, w, 'visiblePayloadTemplateName'),
    visiblePayloadWeaponTemplate: softRef('weapon', r.word('VisiblePayloadWeaponTemplate'), ctx, w, 'visiblePayloadWeaponTemplate'),
    selfDestructObject: r.bool('SelfDestructObject', false),
    fireWeapon: r.bool('FireWeapon', false),
    diveStartDistance: r.real('DiveStartDistance', 0),
    diveEndDistance: r.real('DiveEndDistance', 0),
    strafingWeaponSlot: slot === undefined ? null : (engineName(WEAPON_SLOTS, slot, ctx, w, 'StrafingWeaponSlot') as DeliverPayloadDataConfig['strafingWeaponSlot']),
    strafeLength: r.real('StrafeLength', 0),
    putInContainer: softRef('object', r.word('PutInContainer'), ctx, w, 'putInContainer'),
  };
}

export function mapAiDeliverPayload(s: Scope): AiDeliverPayloadConfig {
  const common = aiCommon(s);
  const doorDelayMs = s.r.uint('DoorDelay', 0);
  // the module's constructor leaves the attempts at 0 (DeliverPayloadAIUpdate.h:88); the nugget's data class says 1
  return { ...common, doorDelayMs, ...deliverPayloadData(s.cur, s.ctx, s.w, 0) };
}

export function mapContainParachute(s: Scope): ContainParachuteConfig {
  const base = containCore(s, OPEN_CORE);
  const r = s.r;
  return {
    ...base,
    pitchRateMaxDegPerSec: r.real('PitchRateMax', 0),
    rollRateMaxDegPerSec: r.real('RollRateMax', 0),
    lowAltitudeDamping: r.real('LowAltitudeDamping', 0.2),
    parachuteOpenDist: r.real('ParachuteOpenDist', 0),
  };
}

/** `OuterBeamWidth` of the named laser object, 0 when the object or its laser draw is missing. */
function laserWidth(s: Scope, name: string | undefined): number {
  if (name === undefined || name.toLowerCase() === 'none') return 0;
  return s.ctx.laserOuterWidth?.(name) ?? 0;
}

export function mapParticleUplinkCannon(s: Scope): ParticleUplinkCannonConfig {
  const base = powerBase(s);
  const r = s.r;
  return {
    ...base,
    beginChargeMs: r.uint('BeginChargeTime', 0),
    raiseAntennaMs: r.uint('RaiseAntennaTime', 0),
    readyDelayMs: r.uint('ReadyDelayTime', 0),
    totalFiringMs: r.uint('TotalFiringTime', 0),
    damagePerSecond: r.real('DamagePerSecond', 0),
    totalDamagePulses: r.uint('TotalDamagePulses', 0),
    widthGrowMs: r.uint('WidthGrowTime', 0),
    beamTravelMs: r.uint('BeamTravelTime', 0),
    damageType: r.name('DamageType', DAMAGE_TYPES, 'laser'),
    damageRadiusScalar: r.real('DamageRadiusScalar', 1),
    revealRange: r.real('RevealRange', 0),
    swathOfDeathDistance: r.real('SwathOfDeathDistance', 0),
    swathOfDeathAmplitude: r.real('SwathOfDeathAmplitude', 0),
    manualDrivingSpeed: r.real('ManualDrivingSpeed', 0),
    manualFastDrivingSpeed: r.real('ManualFastDrivingSpeed', 0),
    doubleClickToFastDriveDelayMs: r.uint('DoubleClickToFastDriveDelay', 500),
    damagePulseRemnantObjectName: s.soft('object', r.word('DamagePulseRemnantObjectName'), 'damagePulseRemnantObjectName'),
    // the beam's outer width is the laser object's W3DLaserDraw `OuterBeamWidth` (WP-A: damage radius = width x grow scalar x DamageRadiusScalar)
    beamWidth: laserWidth(s, r.word('ParticleBeamLaserName')),
  };
}

export function mapNeutronMissile(s: Scope): NeutronMissileConfig {
  const r = s.r;
  return {
    distanceToTravelBeforeTurning: r.real('DistanceToTravelBeforeTurning', 0),
    // the constructor holds 999 radians per frame; the field is degrees per second like every other turn rate
    maxTurnRateDegPerSec: r.real('MaxTurnRate', 999 * 30 * (180 / Math.PI)),
    forwardDamping: r.real('ForwardDamping', 0),
    relativeSpeed: r.real('RelativeSpeed', 1),
    targetFromDirectlyAbove: r.real('TargetFromDirectlyAbove', 0),
    specialAccelFactor: r.real('SpecialAccelFactor', 1),
    specialSpeedTimeMs: r.uint('SpecialSpeedTime', 0),
    specialSpeedHeight: r.real('SpecialSpeedHeight', 0),
    specialJitterDistance: r.real('SpecialJitterDistance', 0),
  };
}

/** `NeutronMissileSlowDeathBehavior`: nine blasts (`Blast1Enabled` .. `Blast9PushForce`); `…ScorchDelay` and the FX are presentation. */
export function mapSlowDeathNeutronMissile(s: Scope): SlowDeathNeutronMissileConfig {
  const filter = s.dieFilter();
  const r = s.r;
  const blasts: NeutronBlastRing[] = [];
  for (let n = 1; n <= 9; n++) {
    blasts.push({
      enabled: r.bool(`Blast${n}Enabled`, false),
      delayMs: r.real(`Blast${n}Delay`, 0),
      innerRadius: r.real(`Blast${n}InnerRadius`, 0),
      outerRadius: r.real(`Blast${n}OuterRadius`, 0),
      maxDamage: r.real(`Blast${n}MaxDamage`, 0),
      minDamage: r.real(`Blast${n}MinDamage`, 0),
      toppleSpeed: r.real(`Blast${n}ToppleSpeed`, 0),
      pushForce: r.real(`Blast${n}PushForce`, 0),
    });
  }
  const oclLines = s.cur.takeAll('OCL');
  if (oclLines.length > 1) report(s.ctx, s.w, 'warning', 'extra-ocl', `OCL appears ${oclLines.length} times; only the first is used`);
  let ocl: SlowDeathNeutronMissileConfig['ocl'] = null;
  const first = oclLines[0];
  if (first) {
    const location = engineName(SLOW_DEATH_PHASES, first.values[0], s.ctx, s.w, 'OCL');
    const name = s.ocl(first.values[1], 'OCL');
    if (location !== undefined && name !== null) ocl = { location, ocl: name };
  }
  return { ...filter, destructionDelayMs: r.uint('DestructionDelay', 0), blasts, ocl };
}

export function mapNeutronBlast(s: Scope): NeutronBlastConfig {
  const r = s.r;
  return { blastRadius: r.real('BlastRadius', 10), affectAirborne: r.bool('AffectAirborne', true), affectAllies: r.bool('AffectAllies', true) };
}

export function mapMissileLauncherBuilding(s: Scope): MissileLauncherBuildingConfig {
  const base = powerBase(s);
  const r = s.r;
  return { ...base, doorOpenTimeMs: r.uint('DoorOpenTime', 0), doorWaitOpenTimeMs: r.uint('DoorWaitOpenTime', 0), doorCloseTimeMs: r.uint('DoorCloseTime', 0) };
}

export function mapSpectreGunship(s: Scope): SpectreGunshipConfig {
  const base = powerBase(s);
  const r = s.r;
  return {
    ...base,
    howitzerWeapon: s.weaponRef(r.word('HowitzerWeaponTemplate'), 'howitzerWeapon'),
    // `GattlingTemplateName` names an OBJECT (SpectreGunshipGattlingCannon); the sim's `gattlingWeapon` field holds that object (WP-A)
    gattlingWeapon: s.soft('object', r.word('GattlingTemplateName'), 'gattlingWeapon'),
    randomOffsetForHowitzer: r.real('RandomOffsetForHowitzer', 20),
    targetingReticleRadius: r.real('TargetingReticleRadius', 25),
    orbitInsertionSlope: r.real('OrbitInsertionSlope', 0.7),
    gunshipOrbitRadius: r.real('GunshipOrbitRadius', 250),
    howitzerFiringRateMs: r.uint('HowitzerFiringRate', framesToMs(10)),
    howitzerFollowLagMs: r.uint('HowitzerFollowLag', 0),
    strafingIncrement: r.real('StrafingIncrement', 20),
    attackAreaRadius: r.real('AttackAreaRadius', 200),
    orbitTimeMs: r.uint('OrbitTime', 0),
  };
}

export function mapSpectreGunshipDeployment(s: Scope): SpectreGunshipDeploymentConfig {
  const base = powerBase(s);
  const r = s.r;
  return {
    ...base,
    requiredScience: ref('science', r.word('RequiredScience'), s.ctx, s.w, 'requiredScience'),
    gunshipTemplateName: s.soft('object', r.word('GunshipTemplateName'), 'gunshipTemplateName'),
    attackAreaRadius: r.real('AttackAreaRadius', 200),
    createLocation: createLocation(s, GUNSHIP_CREATE_LOCS, 'createAtEdgeFarthestFromTarget'),
  };
}

export function mapEmp(s: Scope): EmpConfig {
  const r = s.r;
  return {
    disabledDurationMs: r.uint('DisabledDuration', 0),
    lifetimeMs: r.uint('Lifetime', framesToMs(1)),
    startFadeMs: r.uint('StartFadeTime', 0),
    effectRadius: r.real('EffectRadius', 200),
    doesNotAffect: flagNames(WEAPON_AFFECTS, s.cur.takeAll('DoesNotAffect'), [], s.ctx, s.w, 'DoesNotAffect'),
    doesNotAffectMyOwnBuildings: r.bool('DoesNotAffectMyOwnBuildings', false),
  };
}

export function mapLeafletDrop(s: Scope): LeafletDropConfig {
  const r = s.r;
  return { disabledDurationMs: r.uint('DisabledDuration', 0), delayMs: r.uint('Delay', framesToMs(1)), affectRadius: r.real('AffectRadius', 60) };
}

export function mapWeaponBonus(s: Scope): WeaponBonusUpdateConfig {
  const r = s.r;
  return {
    requiredAffectKindOf: kinds(s, 'RequiredAffectKindOf'),
    forbiddenAffectKindOf: kinds(s, 'ForbiddenAffectKindOf'),
    bonusDurationMs: r.uint('BonusDuration', 0),
    bonusDelayMs: r.uint('BonusDelay', 0),
    bonusRange: r.real('BonusRange', 0),
    bonusConditionType: r.name('BonusConditionType', WEAPON_BONUS_CONDITIONS, 'invalid'),
  };
}

export function mapSmartBombTargetHoming(s: Scope): SmartBombTargetHomingConfig {
  return { courseCorrectionScalar: s.r.real('CourseCorrectionScalar', 0.99) };
}

export function mapBunkerBuster(s: Scope): BunkerBusterConfig {
  const r = s.r;
  return {
    upgradeRequired: ref('upgrade', r.word('UpgradeRequired'), s.ctx, s.w, 'upgradeRequired'),
    seismicEffectRadius: r.real('SeismicEffectRadius', 140),
    seismicEffectMagnitude: r.real('SeismicEffectMagnitude', 6),
    shockwaveWeapon: s.weaponRef(r.word('ShockwaveWeaponTemplate'), 'shockwaveWeapon'),
    occupantDamageWeapon: s.weaponRef(r.word('OccupantDamageWeaponTemplate'), 'occupantDamageWeapon'),
  };
}

// ── WP-B: vision, containers, the map world ──────────────────────────────────────────────────────

export function mapDynamicShroudClearingRange(s: Scope): DynamicShroudClearingRangeConfig {
  const r = s.r;
  return {
    finalVision: r.real('FinalVision', 0),
    changeIntervalMs: r.uint('ChangeInterval', 0),
    shrinkDelayMs: r.uint('ShrinkDelay', 0),
    shrinkTimeMs: r.uint('ShrinkTime', 0),
    growDelayMs: r.uint('GrowDelay', 0),
    growTimeMs: r.uint('GrowTime', 0),
    growIntervalMs: r.uint('GrowInterval', 0),
  };
}

export const mapUpgradeStealth = (s: Scope): UpgradeStealthConfig => mux(s);

/** `GarrisonContain` ctor (GarrisonContain.cpp:127-140): only infantry by default, the capacity is `ContainMax`. */
const GARRISON_CORE = { ...OPEN_CORE, allowDefault: ['INFANTRY'] };
/** `GarrisonContain::loadGarrisonPoints` switches the model through garrisoned pristine, damaged and really damaged (GarrisonContain.cpp:1340-1390). */
const FIRE_POINT_STATES = [['garrisoned'], ['garrisoned', 'damaged'], ['garrisoned', 'reallyDamaged']] as const;

export function mapContainGarrison(s: Scope): ContainGarrisonConfig {
  const base = containCore(s, GARRISON_CORE);
  const r = s.r;
  const roster = s.cur.take('InitialRoster');
  let initialRoster: ContainGarrisonConfig['initialRoster'] = null;
  if (roster) {
    // parseInitialRoster: NAME [COUNT], the count defaults to 1; a count of 0 is a roster that creates nobody
    const object = s.soft('object', roster.values[0], 'initialRoster.object');
    if (object !== null) initialRoster = { object, count: roster.values[1] === undefined ? 1 : (scanInt(roster.values[1]) ?? 1) };
  }
  const found = [0, 1, 2].map((i) => boneSeriesOf(s, s.stateModels([...FIRE_POINT_STATES[i]!]), 'FIREPOINT', 40));
  // `loadGarrisonPoints` first sets every one of the 40 points of every state to the structure's own position, then writes the bones it finds over the first `count`: a state with fewer
  // bones than another keeps the object's centre (local 0, 0, 0) in the rest. The lists are padded to the longest state, so an occupant on point i of one state has point i in the others.
  const isEnclosing = r.bool('IsEnclosingContainer', true);
  const longest = Math.max(0, ...found.map((l) => l.length));
  const points = (i: number): Point3[] => [...(found[i] as Point3[]), ...Array.from({ length: isEnclosing ? longest - (found[i] as Point3[]).length : 0 }, (): Point3 => ({ x: 0, y: 0, z: 0 }))];
  return {
    ...base,
    immuneToClearBuildingAttacks: r.bool('ImmuneToClearBuildingAttacks', false),
    isEnclosingContainer: isEnclosing,
    mobileGarrison: r.bool('MobileGarrison', false),
    initialRoster,
    healObjects: r.bool('HealObjects', false),
    timeForFullHealMs: r.real('TimeForFullHeal', framesToMs(1)),
    firePoints: { pristine: points(0), damaged: points(1), reallyDamaged: points(2) },
    stationPoints: boneSeriesOf(s, s.stateModels([...FIRE_POINT_STATES[0]!]), 'STATION', Math.min(base.containMax, 40)),
  };
}

/** `INI::parseDamageTypeFlags`: every line starts from ALL; absent, the constructor's default. */
function damageTypes(s: Scope, key: string, absent: 'all' | 'none'): string[] {
  const f = s.cur.take(key);
  if (!f) return absent === 'all' ? [...DAMAGE_TYPES.engineNames] : [];
  return applyAllFlags(DAMAGE_TYPES, f, s.ctx, s.w);
}

/** The two damage-type lists `HiveStructureBody` adds to the body keys (also read from a gen.rules/3 component's leftovers by `migrate-rules --to 4`). */
export function hiveFields(s: Scope): Pick<BodyHiveConfig, 'propagateDamageTypesToSlavesWhenExisting' | 'swallowDamageTypesIfSlavesNotExisting'> {
  return {
    propagateDamageTypesToSlavesWhenExisting: damageTypes(s, 'PropagateDamageTypesToSlavesWhenExisting', 'none'),
    swallowDamageTypesIfSlavesNotExisting: damageTypes(s, 'SwallowDamageTypesIfSlavesNotExisting', 'none'),
  };
}

export function mapBodyHive(s: Scope): BodyHiveConfig {
  const body = mapBody(s);
  return { ...body, ...hiveFields(s) };
}

export function mapStructureCollapse(s: Scope): StructureCollapseConfig {
  const r = s.r;
  const ocls: StructureCollapseConfig['ocls'] = [];
  for (const f of s.cur.takeAll('OCL')) {
    // parseOCL: INITIAL|DELAY|BURST|FINAL, then the list
    const phase = (f.values[0] ?? '').toLowerCase();
    const ocl = s.ocl(f.values[1], 'OCL');
    if (phase !== 'initial' && phase !== 'delay' && phase !== 'burst' && phase !== 'final') {
      report(s.ctx, s.w, 'error', 'bad-value', `OCL = ${f.values.join(' ')}: "${f.values[0] ?? ''}" is not INITIAL, DELAY, BURST or FINAL`);
      continue;
    }
    if (ocl !== null) ocls.push({ phase, ocl });
  }
  return {
    minCollapseDelayMs: r.uint('MinCollapseDelay', 0),
    maxCollapseDelayMs: r.uint('MaxCollapseDelay', 0),
    collapseDamping: r.real('CollapseDamping', 0),
    maxShudder: r.real('MaxShudder', 0),
    minBurstDelayMs: r.uint('MinBurstDelay', 0),
    maxBurstDelayMs: r.uint('MaxBurstDelay', 0),
    bigBurstFrequency: r.int('BigBurstFrequency', 0),
    ocls,
  };
}

export function mapStructureTopple(s: Scope): StructureToppleConfig {
  const r = s.r;
  return {
    minToppleDelayMs: r.uint('MinToppleDelay', 0),
    maxToppleDelayMs: r.uint('MaxToppleDelay', 0),
    minToppleBurstDelayMs: r.uint('MinToppleBurstDelay', 0),
    maxToppleBurstDelayMs: r.uint('MaxToppleBurstDelay', 0),
    structuralIntegrity: r.real('StructuralIntegrity', 0),
    structuralDecay: r.real('StructuralDecay', 0),
    crushingWeapon: s.weaponRef(r.word('CrushingWeaponName'), 'crushingWeapon'),
  };
}

export const mapDeathKeep = (s: Scope): DeathKeepConfig => s.dieFilter();
export const mapDeathCrushed = (s: Scope): DeathCrushedConfig => s.dieFilter();
export const mapFloat = (s: Scope): FloatConfig => ({ enabled: s.r.bool('Enabled', false) });

export function mapFireWeaponWhenDamaged(s: Scope): FireWeaponWhenDamagedConfig {
  const m = mux(s);
  const r = s.r;
  const weapon = (key: string, field: string): string | null => s.weaponRef(r.word(key), field);
  return {
    ...m,
    startsActive: r.bool('StartsActive', false),
    reactionWeaponPristine: weapon('ReactionWeaponPristine', 'reactionWeaponPristine'),
    reactionWeaponDamaged: weapon('ReactionWeaponDamaged', 'reactionWeaponDamaged'),
    reactionWeaponReallyDamaged: weapon('ReactionWeaponReallyDamaged', 'reactionWeaponReallyDamaged'),
    continuousWeaponPristine: weapon('ContinuousWeaponPristine', 'continuousWeaponPristine'),
    continuousWeaponDamaged: weapon('ContinuousWeaponDamaged', 'continuousWeaponDamaged'),
    continuousWeaponReallyDamaged: weapon('ContinuousWeaponReallyDamaged', 'continuousWeaponReallyDamaged'),
    damageTypes: damageTypes(s, 'DamageTypes', 'all'),
    damageAmount: r.real('DamageAmount', 0),
  };
}

export const mapTechBuilding = (_s: Scope): TechBuildingConfig => ({});

export function mapAutoDeposit(s: Scope): AutoDepositConfig {
  const r = s.r;
  const upgradedBoost: AutoDepositConfig['upgradedBoost'] = [];
  for (const f of s.cur.takeAll('UpgradedBoost')) {
    // parseUpgradePair: UpgradeType:NAME Boost:N
    const get = (prefix: string): string | undefined => f.values.find((v) => v.toLowerCase().startsWith(prefix))?.slice(prefix.length);
    const upgrade = ref('upgrade', get('upgradetype:'), s.ctx, s.w, 'upgradedBoost.upgrade');
    const boost = scanInt(get('boost:'));
    if (upgrade === null || boost === undefined) { report(s.ctx, s.w, 'error', 'bad-value', `UpgradedBoost = ${f.values.join(' ')} is not UpgradeType:NAME Boost:N`); continue; }
    upgradedBoost.push({ upgrade, boost });
  }
  return {
    depositTimingMs: r.uint('DepositTiming', 0),
    depositAmount: r.int('DepositAmount', 0),
    initialCaptureBonus: r.int('InitialCaptureBonus', 0),
    actualMoney: r.bool('ActualMoney', true),
    upgradedBoost,
  };
}

/** `Percentage` is `parsePercentToReal`: the field keeps the INI's percent (-10 for `-10%`) like the other percent fields. */
export function mapUpgradeCostModifier(s: Scope): UpgradeCostModifierConfig {
  const m = mux(s);
  return { ...m, effectKindOf: kinds(s, 'EffectKindOf'), percentage: s.r.real('Percentage', 0) };
}

export function mapPeriodicSpawn(s: Scope): PeriodicSpawnConfig {
  const r = s.r;
  const factionOcls: PeriodicSpawnConfig['factionOcls'] = [];
  for (const f of s.cur.takeAll('FactionOCL')) {
    // parseFactionObjectCreationList: Faction:<side> OCL:<name>
    const get = (prefix: string): string | undefined => f.values.find((v) => v.toLowerCase().startsWith(prefix))?.slice(prefix.length);
    const side = get('faction:');
    const template = side === undefined ? undefined : s.ctx.sideTemplate?.(side);
    const ocl = s.ocl(get('ocl:'), 'factionOcls.ocl');
    if (side === undefined || ocl === null) { report(s.ctx, s.w, 'error', 'bad-value', `FactionOCL = ${f.values.join(' ')} is not Faction:NAME OCL:NAME`); continue; }
    if (template === undefined) { report(s.ctx, s.w, 'warning', 'dead-ref', `factionOcls.faction: no faction with side "${side}"`); continue; }
    factionOcls.push({ faction: template.id, ocl });
  }
  return {
    ocl: s.oclKey('OCL'),
    minDelayMs: r.uint('MinDelay', 0),
    maxDelayMs: r.uint('MaxDelay', 0),
    createAtEdge: r.bool('CreateAtEdge', false),
    factionTriggered: r.bool('FactionTriggered', false),
    factionOcls,
  };
}

export function mapBattlePlan(s: Scope): BattlePlanConfig {
  const base = powerBase(s);
  const r = s.r;
  return {
    ...base,
    bombardmentPlanAnimationTimeMs: r.uint('BombardmentPlanAnimationTime', 0),
    holdTheLinePlanAnimationTimeMs: r.uint('HoldTheLinePlanAnimationTime', 0),
    searchAndDestroyPlanAnimationTimeMs: r.uint('SearchAndDestroyPlanAnimationTime', 0),
    transitionIdleTimeMs: r.uint('TransitionIdleTime', 0),
    validMemberKindOf: kinds(s, 'ValidMemberKindOf'),
    invalidMemberKindOf: kinds(s, 'InvalidMemberKindOf'),
    battlePlanChangeParalyzeTimeMs: r.uint('BattlePlanChangeParalyzeTime', 0),
    holdTheLinePlanArmorDamageScalar: r.real('HoldTheLinePlanArmorDamageScalar', 1),
    searchAndDestroyPlanSightRangeScalar: r.real('SearchAndDestroyPlanSightRangeScalar', 1),
    strategyCenterSearchAndDestroySightRangeScalar: r.real('StrategyCenterSearchAndDestroySightRangeScalar', 1),
    strategyCenterSearchAndDestroyDetectsStealth: r.bool('StrategyCenterSearchAndDestroyDetectsStealth', true),
    strategyCenterHoldTheLineMaxHealthScalar: r.real('StrategyCenterHoldTheLineMaxHealthScalar', 1),
    strategyCenterHoldTheLineMaxHealthChangeType: r.name('StrategyCenterHoldTheLineMaxHealthChangeType', MAX_HEALTH_CHANGE_TYPES, 'preserveRatio') as BattlePlanConfig['strategyCenterHoldTheLineMaxHealthChangeType'],
  };
}

/** `SpyOnKindof`: the constructor flips the mask to every kind, which an empty list says here (no filter). */
export function mapSpyVision(s: Scope): SpyVisionConfig {
  const m = mux(s);
  const r = s.r;
  return {
    ...m,
    needsUpgrade: r.bool('NeedsUpgrade', false),
    selfPowered: r.bool('SelfPowered', false),
    spyOnKindOf: kinds(s, 'SpyOnKindof'),
    selfPoweredDurationMs: r.uint('SelfPoweredDuration', 0),
    selfPoweredIntervalMs: r.uint('SelfPoweredInterval', 0),
  };
}

/** GameData's `StandardMinefieldDistance` / `StandardMinefieldDensity` as the stock `GameData.ini` sets them (the constructor reads TheGlobalData). */
const STANDARD_MINEFIELD_DISTANCE = 40;
const STANDARD_MINEFIELD_DENSITY = 0.004;

export function mapGenerateMinefield(s: Scope): GenerateMinefieldConfig {
  const m = mux(s);
  const r = s.r;
  return {
    ...m,
    mineName: s.soft('object', r.word('MineName'), 'mineName'),
    upgradedMineName: s.soft('object', r.word('UpgradedMineName'), 'upgradedMineName'),
    upgradable: r.bool('Upgradable', false),
    upgradedTriggeredBy: refList('upgrade', s.tokens('UpgradedTriggeredBy'), s.ctx, s.w, 'upgradedTriggeredBy'),
    distanceAroundObject: r.real('DistanceAroundObject', STANDARD_MINEFIELD_DISTANCE),
    minesPerSquareFoot: r.real('MinesPerSquareFoot', STANDARD_MINEFIELD_DENSITY),
    randomized: r.real('RandomJitter', 0) > 0,
    smartBorder: r.bool('SmartBorder', false),
    smartBorderSkipInterior: r.bool('SmartBorderSkipInterior', true),
    alwaysCircular: r.bool('AlwaysCircular', false),
    generateOnlyOnDeath: r.bool('GenerateOnlyOnDeath', false),
  };
}

export function mapMinefield(s: Scope): MinefieldConfig {
  const r = s.r;
  return {
    detonationWeapon: s.weaponRef(r.word('DetonationWeapon'), 'detonationWeapon'),
    detonatedBy: flagNames(RELATIONSHIPS, s.cur.takeAll('DetonatedBy'), ['ENEMIES', 'NEUTRAL'], s.ctx, s.w, 'DetonatedBy'),
    scootFromStartingPointMs: r.uint('ScootFromStartingPointTime', 0),
    repeatDetonateMoveThresh: r.real('RepeatDetonateMoveThresh', 1),
    numVirtualMines: r.uint('NumVirtualMines', 1),
    regenerates: r.bool('Regenerates', false),
    stopsRegenAfterCreatorDies: r.bool('StopsRegenAfterCreatorDies', true),
    degenPercentPerSecondAfterCreatorDies: r.real('DegenPercentPerSecondAfterCreatorDies', 0),
  };
}

// ── WP-C: unit behaviours ────────────────────────────────────────────────────────────────────────

/** SPECIAL_ABILITY_HUGE_DISTANCE (SpecialAbilityUpdate.h:47). */
const HUGE_DISTANCE = 10000000;

export function mapSpecialAbility(s: Scope): SpecialAbilityConfig {
  const base = powerBase(s);
  const r = s.r;
  return {
    ...base,
    startAbilityRange: r.real('StartAbilityRange', HUGE_DISTANCE),
    preparationTimeMs: r.uint('PreparationTime', 0),
    specialObject: s.soft('object', r.word('SpecialObject'), 'specialObject'),
    maxSpecialObjects: r.uint('MaxSpecialObjects', 1),
    specialObjectsPersistWhenOwnerDies: r.bool('SpecialObjectsPersistWhenOwnerDies', false),
    alwaysValidateSpecialObjects: r.bool('AlwaysValidateSpecialObjects', false),
    specialObjectsPersistent: r.bool('SpecialObjectsPersistent', false),
    uniqueSpecialObjectTargets: r.bool('UniqueSpecialObjectTargets', false),
    unpackTimeMs: r.uint('UnpackTime', 0),
    packTimeMs: r.uint('PackTime', 0),
    skipPackingWithNoTarget: r.bool('SkipPackingWithNoTarget', false),
    flipOwnerAfterUnpacking: r.bool('FlipOwnerAfterUnpacking', false),
    fleeRangeAfterCompletion: r.real('FleeRangeAfterCompletion', 0),
    loseStealthOnTrigger: r.bool('LoseStealthOnTrigger', false),
    preTriggerUnstealthTimeMs: r.uint('PreTriggerUnstealthTime', 0),
    abilityAbortRange: r.real('AbilityAbortRange', HUGE_DISTANCE),
    persistentPrepTimeMs: r.uint('PersistentPrepTime', 0),
    specialObjectAttachToBone: text(s, 'SpecialObjectAttachToBone'),
    awardXpForTriggering: r.int('AwardXPForTriggering', 0),
    effectDurationMs: r.uint('EffectDuration', 0),
    effectValue: r.int('EffectValue', 1),
    approachRequiresLos: r.bool('ApproachRequiresLOS', true),
    needToFaceTarget: r.bool('NeedToFaceTarget', true),
    persistenceRequiresRecharge: r.bool('PersistenceRequiresRecharge', false),
  };
}

export function mapStickyBomb(s: Scope): StickyBombConfig {
  return { offsetZ: s.r.real('OffsetZ', 10), geometryBasedDamageWeapon: s.weaponRef(s.r.word('GeometryBasedDamageWeapon'), 'geometryBasedDamageWeapon') };
}

export const mapCommandButtonHunt = (_s: Scope): CommandButtonHuntConfig => ({});

export function mapSlaved(s: Scope): SlavedConfig {
  const r = s.r;
  return {
    guardMaxRange: r.int('GuardMaxRange', 0),
    guardWanderRange: r.int('GuardWanderRange', 0),
    attackRange: r.int('AttackRange', 0),
    attackWanderRange: r.int('AttackWanderRange', 0),
    scoutRange: r.int('ScoutRange', 0),
    scoutWanderRange: r.int('ScoutWanderRange', 0),
    distToTargetToGrantRangeBonus: r.int('DistToTargetToGrantRangeBonus', 0),
    repairRange: r.int('RepairRange', 0),
    repairMinAltitude: r.real('RepairMinAltitude', 0),
    repairMaxAltitude: r.real('RepairMaxAltitude', 0),
    repairRatePerSecond: r.real('RepairRatePerSecond', 0),
    repairWhenBelowHealthPercent: r.int('RepairWhenBelowHealth%', 0),
    repairMinReadyTimeMs: r.uint('RepairMinReadyTime', 0),
    repairMaxReadyTimeMs: r.uint('RepairMaxReadyTime', 0),
    repairMinWeldTimeMs: r.uint('RepairMinWeldTime', 0),
    repairMaxWeldTimeMs: r.uint('RepairMaxWeldTime', 0),
    stayOnSameLayerAsMaster: r.bool('StayOnSameLayerAsMaster', false),
  };
}

export function mapPointDefenseLaser(s: Scope): PointDefenseLaserConfig {
  const r = s.r;
  return {
    weapon: s.weaponRef(r.word('WeaponTemplate'), 'weapon'),
    primaryTargetTypes: kinds(s, 'PrimaryTargetTypes'),
    secondaryTargetTypes: kinds(s, 'SecondaryTargetTypes'),
    scanRateMs: r.uint('ScanRate', 0),
    scanRange: r.real('ScanRange', 0),
    predictTargetVelocityFactor: r.real('PredictTargetVelocityFactor', 0),
  };
}

export function mapAiDeployStyle(s: Scope): AiDeployStyleConfig {
  const common = aiCommon(s);
  const r = s.r;
  return {
    ...common,
    packTimeMs: r.uint('PackTime', 0),
    unpackTimeMs: r.uint('UnpackTime', 0),
    turretsFunctionOnlyWhenDeployed: r.bool('TurretsFunctionOnlyWhenDeployed', false),
    turretsMustCenterBeforePacking: r.bool('TurretsMustCenterBeforePacking', false),
    manualDeployAnimations: r.bool('ManualDeployAnimations', false),
  };
}

export function mapAiAssaultTransport(s: Scope): AiAssaultTransportConfig {
  const common = aiCommon(s);
  return { ...common, membersGetHealedAtLifeRatio: s.r.real('MembersGetHealedAtLifeRatio', 0) };
}

/**
 * `ChinookAIUpdate` (ChinookAIUpdate.cpp:44-85): the supply fields of gen.rules/2 plus the combat drop. The constructor's rope delays are
 * 0x7fffffff frames ("never"); `RappelSpeed` defaults to half the stock gravity (`GameData.ini` `Gravity = -64`), 32 units per second.
 */
export function chinookDropFields(s: Scope): Pick<AiChinookConfigV4, 'numRopes' | 'perRopeDelayMinMs' | 'perRopeDelayMaxMs' | 'ropeFinalHeight' | 'rappelSpeed' | 'minDropHeight'> {
  const r = s.r;
  return {
    numRopes: r.uint('NumRopes', 4),
    perRopeDelayMinMs: r.uint('PerRopeDelayMin', NEVER_MS),
    perRopeDelayMaxMs: r.uint('PerRopeDelayMax', NEVER_MS),
    ropeFinalHeight: r.real('RopeFinalHeight', 0),
    rappelSpeed: r.real('RappelSpeed', 32),
    minDropHeight: r.real('MinDropHeight', 30),
  };
}

export function mapAiChinookV4(s: Scope): AiChinookConfigV4 {
  const supply = mapAiChinook(s);
  return { ...supply, ...chinookDropFields(s) };
}

export function mapDeathEjectPilot(s: Scope): DeathEjectPilotConfig {
  const filter = s.dieFilter();
  return { ...filter, groundOcl: s.oclKey('GroundCreationList'), airOcl: s.oclKey('AirCreationList') };
}

export function mapPilotFindVehicle(s: Scope): PilotFindVehicleConfig {
  const r = s.r;
  return { scanRateMs: r.uint('ScanRate', 0), scanRange: r.real('ScanRange', 0), minHealth: r.real('MinHealth', 0.5) };
}

export function mapPoisoned(s: Scope): PoisonedConfig {
  return { poisonDamageIntervalMs: s.r.uint('PoisonDamageInterval', 0), poisonDurationMs: s.r.uint('PoisonDuration', 0) };
}

export function mapCleanupHazard(s: Scope): CleanupHazardConfig {
  const r = s.r;
  return {
    weaponSlot: r.name('WeaponSlot', WEAPON_SLOTS, 'primary') as CleanupHazardConfig['weaponSlot'],
    scanRateMs: r.uint('ScanRate', 0),
    scanRange: r.real('ScanRange', 0),
  };
}

export const mapProjectileStream = (_s: Scope): ProjectileStreamConfig => ({});

export function mapFirestormDynamicGeometryInfo(s: Scope): FirestormDynamicGeometryInfoConfig {
  const r = s.r;
  return {
    initialDelayMs: r.uint('InitialDelay', 0),
    initialHeight: r.real('InitialHeight', 0),
    initialMajorRadius: r.real('InitialMajorRadius', 0),
    finalHeight: r.real('FinalHeight', 0),
    finalMajorRadius: r.real('FinalMajorRadius', 0),
    // DynamicGeometryInfoUpdateModuleData: a transition takes one frame unless the data says
    transitionTimeMs: r.uint('TransitionTime', framesToMs(1)),
    reverseAtTransitionTime: r.bool('ReverseAtTransitionTime', false),
    delayBetweenDamageFramesMs: r.real('DelayBetweenDamageFrames', 0),
    damageAmount: r.real('DamageAmount', 0),
  };
}

export const mapAiWander = (s: Scope): AiWanderConfig => aiCommon(s);

export function mapAiHackInternet(s: Scope): AiHackInternetConfig {
  const common = aiCommon(s);
  const r = s.r;
  return {
    ...common,
    unpackTimeMs: r.uint('UnpackTime', 0),
    packTimeMs: r.uint('PackTime', 0),
    cashUpdateDelayMs: r.uint('CashUpdateDelay', 0),
    cashUpdateDelayFastMs: r.uint('CashUpdateDelayFast', 0),
    regularCashAmount: r.uint('RegularCashAmount', 0),
    veteranCashAmount: r.uint('VeteranCashAmount', 0),
    eliteCashAmount: r.uint('EliteCashAmount', 0),
    heroicCashAmount: r.uint('HeroicCashAmount', 0),
    xpPerCashUpdate: r.uint('XpPerCashUpdate', 0),
    packUnpackVariationFactor: r.real('PackUnpackVariationFactor', 0),
  };
}

export function mapContainInternetHack(s: Scope): ContainInternetHackConfig {
  const base = containCore(s);
  return { ...base, healthRegenPercentPerSec: s.r.real('HealthRegen%PerSec', 0), goAggressiveOnExit: s.r.bool('GoAggressiveOnExit', false) };
}

export const mapOnCreatePreorder = (_s: Scope): OnCreatePreorderConfig => ({});

/** The mapper of each Milestone 6b component type (`gen.rules/4`), keyed by engine type name: exactly `SIM_COMPONENT_TYPES_V4`. */
export const COMPONENT_MAPPERS_V4 = {
  'power.spawn': mapPowerSpawn,
  'power.ability': mapPowerAbility,
  'power.cashHack': mapPowerCashHack,
  'power.spyVision': mapPowerSpyVision,
  'power.cleanupArea': mapPowerCleanupArea,
  'onCreate.specialPower': mapOnCreateSpecialPower,
  'death.powerCompletion': mapDeathPowerCompletion,
  'ai.deliverPayload': mapAiDeliverPayload,
  'container.parachute': mapContainParachute,
  'particleUplinkCannon': mapParticleUplinkCannon,
  'neutronMissile': mapNeutronMissile,
  'slowDeath.neutronMissile': mapSlowDeathNeutronMissile,
  'neutronBlast': mapNeutronBlast,
  'missileLauncherBuilding': mapMissileLauncherBuilding,
  'spectreGunship': mapSpectreGunship,
  'spectreGunshipDeployment': mapSpectreGunshipDeployment,
  'emp': mapEmp,
  'leafletDrop': mapLeafletDrop,
  'weaponBonus': mapWeaponBonus,
  'smartBombTargetHoming': mapSmartBombTargetHoming,
  'bunkerBuster': mapBunkerBuster,
  'dynamicShroudClearingRange': mapDynamicShroudClearingRange,
  'upgrade.stealth': mapUpgradeStealth,
  'container.garrison': mapContainGarrison,
  'body.hive': mapBodyHive,
  'structureCollapse': mapStructureCollapse,
  'structureTopple': mapStructureTopple,
  'death.keep': mapDeathKeep,
  'death.crushed': mapDeathCrushed,
  'float': mapFloat,
  'fireWeapon.whenDamaged': mapFireWeaponWhenDamaged,
  'techBuilding': mapTechBuilding,
  'autoDeposit': mapAutoDeposit,
  'upgrade.costModifier': mapUpgradeCostModifier,
  'periodicSpawn': mapPeriodicSpawn,
  'battlePlan': mapBattlePlan,
  'spyVision': mapSpyVision,
  'generateMinefield': mapGenerateMinefield,
  'minefield': mapMinefield,
  'specialAbility': mapSpecialAbility,
  'stickyBomb': mapStickyBomb,
  'commandButtonHunt': mapCommandButtonHunt,
  'slaved': mapSlaved,
  'pointDefenseLaser': mapPointDefenseLaser,
  'ai.deployStyle': mapAiDeployStyle,
  'ai.assaultTransport': mapAiAssaultTransport,
  'ai.chinook': mapAiChinookV4,
  'death.ejectPilot': mapDeathEjectPilot,
  'pilotFindVehicle': mapPilotFindVehicle,
  'poisoned': mapPoisoned,
  'cleanupHazard': mapCleanupHazard,
  'projectileStream': mapProjectileStream,
  'firestormDynamicGeometryInfo': mapFirestormDynamicGeometryInfo,
  'ai.wander': mapAiWander,
  'ai.hackInternet': mapAiHackInternet,
  'container.internetHack': mapContainInternetHack,
  'onCreate.preorder': mapOnCreatePreorder,
} as const;

/** The module types this file maps: the manifest's list (`SIM_COMPONENT_TYPES_V4`). */
export const M6B_MAPPED_TYPES: readonly string[] = Object.keys(COMPONENT_MAPPERS_V4);
