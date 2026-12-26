// Component config shapes of the Milestone 4 component set, ruleset schema gen.rules/1 (plan sections 5.10, 6.1, 9.2).
// The importer's component mappers (packages/importer/src/rules/map/components/) write exactly these shapes and the
// sim reads exactly these; docs/formats/ruleset.md has the per-field table.
//
// Conventions (decision D2 of Milestone 2): engine names, and the INI's own units in the field names (`Ms`,
// `PerSec`, `Deg`, `Percent`). Nothing is converted to ticks here; the sim's content compiler does that
// (section 5.10). Every field is always present: an absent INI key gives the value the game holds after load
// (the module-data constructor), so a reader never needs a default of its own.
// References to other ruleset entries are `zh.<name>` strings. FX lists are not a ruleset kind (presentation), so
// an FX name is a plain `zh.<name>` string that is not checked.
// Pure: no imports.

/** Engine type names of the M4 component set (plan 6.1), the keys of the sim registry. */
export const SIM_COMPONENT_TYPES = [
  'body.active', 'body.structure', 'body.inactive', 'body.immortal', 'body.highlander',
  'physics',
  'death.destroy', 'death.instant',
  'slowDeath.basic', 'slowDeath.helicopter', 'slowDeath.jet',
  'lifetime', 'deletion', 'heightDie',
  'dumbProjectile',
  'ai.missile', 'ai.basic', 'ai.transport', 'ai.jet',
] as const;

export type SimComponentType = (typeof SIM_COMPONENT_TYPES)[number];

export type WeaponSlotName = 'primary' | 'secondary' | 'tertiary';
export type TurretSlotName = 'main' | 'alt';

// ── shared pieces ───────────────────────────────────────────────────────────────────────

/** Configuration of every `body.*` type. Subdual fields are 0 when the body has none (`canBeSubdued` is cap > 0). */
export interface BodyConfig {
  maxHealth: number;
  initialHealth: number;
  subdualDamageCap: number;
  subdualHealRateMs: number;
  subdualHealAmount: number;
}

/**
 * The die-module filter (EA `DieMuxData`): the module runs for a death when the death type is in `deathTypes`, the
 * victim's veterancy is in `veterancyLevels`, none of `exemptStatus` is set and all of `requiredStatus` are set.
 * Defaults (no key): every death type, every level, no statuses. `deathTypes` lists engine names of `ALL`
 * expanded (`normal`, `none`, `crushed`, `burned`, `exploded`, `poisoned`, `toppled`, `flooded`, `suicided`,
 * `lasered`, `detonated`, `splatted`, `poisonedBeta`, `extra2` .. `extra8`, `poisonedGamma`).
 */
export interface DieFilterConfig {
  deathTypes: string[];
  veterancyLevels: ('regular' | 'veteran' | 'elite' | 'heroic')[];
  exemptStatus: string[];
  requiredStatus: string[];
}

/** One slow-death effect phase: FX lists, object creation lists and weapons fired at that moment. */
export interface DeathPhaseConfig {
  fx: string[];
  ocl: string[];
  weapons: string[];
}

export interface TurretConfig {
  /** `Turret` is `main`, `AltTurret` is `alt`. */
  slot: TurretSlotName;
  /** EA default 0.01 rad/frame. */
  turnRateDegPerSec: number;
  pitchRateDegPerSec: number;
  naturalYawDeg: number;
  naturalPitchDeg: number;
  firePitchDeg: number;
  minPhysicalPitchDeg: number;
  groundUnitPitchDeg: number;
  /** Weapon slots this turret aims; empty when the INI names none. */
  controlledSlots: WeaponSlotName[];
  /** `TurretFireAngleSweep`: fire while within this angle of the target, per controlled slot (0 = must be aligned). */
  fireAngleSweepDeg: Record<WeaponSlotName, number>;
  sweepSpeedModifier: Record<WeaponSlotName, number>;
  allowsPitch: boolean;
  recenterMs: number;
  idleScan: { minAngleDeg: number; maxAngleDeg: number; minIntervalMs: number; maxIntervalMs: number };
  initiallyDisabled: boolean;
  firesWhileTurning: boolean;
}

/** What `AIUpdateInterface` and every module derived from it (`ai.basic`, `ai.transport`, `ai.missile`, `ai.jet`) holds. */
export interface AiCommonConfig {
  /** `AutoAcquireEnemiesWhenIdle` bits: `Yes` = whenIdle; `No` or absent = none of them. */
  autoAcquire: { whenIdle: boolean; stealthed: boolean; notWhileAttacking: boolean; attackBuildings: boolean };
  /** EA default 2000 (60 frames). */
  moodCheckRateMs: number;
  forbidPlayerCommands: boolean;
  turretsLinked: boolean;
  /** `main` first, then `alt`; empty for a unit without a turret. */
  turrets: TurretConfig[];
}

export type AiBasicConfig = AiCommonConfig;
export type AiTransportConfig = AiCommonConfig;

export interface GarrisonHitKillConfig {
  count: number;
  fx: string | null;
  requiredKindOf: string[];
  forbiddenKindOf: string[];
}

// ── per-type configs ─────────────────────────────────────────────────────────────────────

export interface PhysicsConfig {
  mass: number;
  shockResistance: number;
  shockMaxYaw: number;
  shockMaxPitch: number;
  shockMaxRoll: number;
  /** Friction in the INI is per second; EA multiplies by 1/30 on load. Defaults 4.5, 4.5, 24, 0 (0.15, 0.15, 0.8, 0 per frame). */
  forwardFrictionPerSec: number;
  lateralFrictionPerSec: number;
  zFrictionPerSec: number;
  aerodynamicFrictionPerSec: number;
  centerOfMassOffset: number;
  allowBouncing: boolean;
  allowCollideForce: boolean;
  killWhenRestingOnGround: boolean;
  /** `MinFallHeightForDamage`, a height (EA converts to a speed); default 40. */
  minFallHeightForDamage: number;
  fallHeightDamageFactor: number;
  pitchRollYawFactor: number;
  vehicleCrashesIntoBuildingWeapon: string | null;
  vehicleCrashesIntoNonBuildingWeapon: string | null;
}

export type DeathDestroyConfig = DieFilterConfig;

export interface DeathInstantConfig extends DieFilterConfig {
  fx: string[];
  ocl: string[];
  weapons: string[];
}

export interface SlowDeathCommon extends DieFilterConfig {
  sinkRatePerSec: number;
  probabilityModifier: number;
  modifierBonusPerOverkillPercent: number;
  sinkDelayMs: number;
  sinkDelayVarianceMs: number;
  destructionDelayMs: number;
  destructionDelayVarianceMs: number;
  destructionAltitude: number;
  flingForce: number;
  flingForceVariance: number;
  flingPitchDeg: number;
  flingPitchVarianceDeg: number;
  phases: { initial: DeathPhaseConfig; midpoint: DeathPhaseConfig; final: DeathPhaseConfig };
}

export type SlowDeathBasicConfig = SlowDeathCommon;

export interface SlowDeathHelicopterConfig extends SlowDeathCommon {
  spiralOrbitTurnRateDegPerSec: number;
  spiralOrbitForwardSpeedPerSec: number;
  spiralOrbitForwardSpeedDamping: number;
  minSelfSpinDegPerSec: number;
  maxSelfSpinDegPerSec: number;
  selfSpinUpdateDelayMs: number;
  selfSpinUpdateAmountDeg: number;
  fallHowFastPercent: number;
  minBladeFlyOffDelayMs: number;
  maxBladeFlyOffDelayMs: number;
  attachParticle: string | null;
  attachParticleBone: string;
  attachParticleLoc: { x: number; y: number; z: number };
  bladeObjectName: string;
  bladeBoneName: string;
  oclEjectPilot: string | null;
  fxBlade: string | null;
  oclBlade: string | null;
  fxHitGround: string | null;
  oclHitGround: string | null;
  fxFinalBlowUp: string | null;
  oclFinalBlowUp: string | null;
  delayFromGroundToFinalDeathMs: number;
  finalRubbleObject: string;
  /** Braking acceleration per second squared (EA default 99999). */
  maxBrakingPerSec2: number;
}

export interface SlowDeathJetConfig extends SlowDeathCommon {
  fxOnGroundDeath: string | null;
  oclOnGroundDeath: string | null;
  fxInitialDeath: string | null;
  oclInitialDeath: string | null;
  delaySecondaryFromInitialDeathMs: number;
  fxSecondary: string | null;
  oclSecondary: string | null;
  fxHitGround: string | null;
  oclHitGround: string | null;
  delayFinalBlowUpFromHitGroundMs: number;
  fxFinalBlowUp: string | null;
  oclFinalBlowUp: string | null;
  /** `RollRate` and `PitchRate` are read as plain reals by EA (a TODO there says they should be angular velocities). */
  rollRate: number;
  rollRateDeltaPercent: number;
  pitchRate: number;
  fallHowFastPercent: number;
}

/** `LifetimeUpdate` and `DeletionUpdate`: a random lifetime in [min, max] ms. */
export interface LifetimeConfig { minLifetimeMs: number; maxLifetimeMs: number; /** false: the expiry is not counted as the owner's loss (FI-7 Hardline walls, a temporary power object). Absent: counted, as before. */ expiryIsLoss?: boolean }
export type DeletionConfig = LifetimeConfig;

export interface HeightDieConfig {
  targetHeight: number;
  targetHeightIncludesStructures: boolean;
  onlyWhenMovingDown: boolean;
  destroyAttachedParticlesAtHeight: number;
  snapToGroundOnDeath: boolean;
  initialDelayMs: number;
}

export interface DumbProjectileConfig {
  maxLifespanMs: number;
  tumbleRandomly: boolean;
  detonateCallsKill: boolean;
  orientToFlightPath: boolean;
  firstHeight: number;
  secondHeight: number;
  firstPercentIndent: number;
  secondPercentIndent: number;
  garrisonHitKill: GarrisonHitKillConfig;
  flightPathAdjustDistPerSec: number;
}

export interface AiMissileConfig extends AiCommonConfig {
  tryToFollowTarget: boolean;
  fuelLifetimeMs: number;
  ignitionDelayMs: number;
  initialVelocityPerSec: number;
  distanceToTravelBeforeTurning: number;
  distanceToTargetBeforeDiving: number;
  distanceToTargetForLock: number;
  ignitionFx: string | null;
  useWeaponSpeed: boolean;
  detonateOnNoFuel: boolean;
  distanceScatterWhenJammed: number;
  garrisonHitKill: GarrisonHitKillConfig;
  detonateCallsKill: boolean;
  killSelfDelayMs: number;
}

export interface AiJetConfig extends AiCommonConfig {
  outOfAmmoDamagePerSecondPercent: number;
  needsRunway: boolean;
  keepsParkingSpaceWhenAirborne: boolean;
  takeoffDistForMaxLiftPercent: number;
  takeoffPauseMs: number;
  minHeight: number;
  parkingOffset: number;
  sneakyOffsetWhenAttacking: number;
  attackLocomotorType: string;
  attackLocomotorPersistMs: number;
  attackersMissPersistMs: number;
  returnForAmmoLocomotorType: string;
  returnToBaseIdleMs: number;
  /** 2050 (FI-6a-9): the aircraft may land anywhere. Absent in every Zero Hour import. */
  fieldLanding?: boolean;
}

export interface SimComponentConfigMap {
  'body.active': BodyConfig;
  'body.structure': BodyConfig;
  'body.inactive': BodyConfig;
  'body.immortal': BodyConfig;
  'body.highlander': BodyConfig;
  'physics': PhysicsConfig;
  'death.destroy': DeathDestroyConfig;
  'death.instant': DeathInstantConfig;
  'slowDeath.basic': SlowDeathBasicConfig;
  'slowDeath.helicopter': SlowDeathHelicopterConfig;
  'slowDeath.jet': SlowDeathJetConfig;
  'lifetime': LifetimeConfig;
  'deletion': DeletionConfig;
  'heightDie': HeightDieConfig;
  'dumbProjectile': DumbProjectileConfig;
  'ai.missile': AiMissileConfig;
  'ai.basic': AiBasicConfig;
  'ai.transport': AiTransportConfig;
  'ai.jet': AiJetConfig;
}

/** One component of a template as the content compiler sees it (ruleset order, `key` = module tag). */
export interface SimComponentSpec {
  type: string;
  key: string;
  config: unknown;
}

export interface ComponentConfigIssue { path: string; message: string }
export interface ComponentConfigValidation { ok: boolean; errors: ComponentConfigIssue[] }

export function isSimComponentType(type: string): type is SimComponentType {
  return (SIM_COMPONENT_TYPES as readonly string[]).includes(type);
}

// ── descriptors: one table feeds the validator and the JSON Schema ────────────────────────

/** A closed type descriptor. Objects are exact: every property required, no extras. */
export type Desc =
  | { k: 'num' }
  | { k: 'bool' }
  | { k: 'str' }
  | { k: 'enum'; values: readonly string[] }
  | { k: 'nullable'; of: Desc }
  | { k: 'arr'; of: Desc }
  /** `optional` names the props that may be absent (WP-C `spawnCountUpgrades`, an M8 hook that stock data never sets); a present one is checked like any other. */
  | { k: 'obj'; props: { readonly [key: string]: Desc }; optional?: readonly string[] };

const num: Desc = { k: 'num' };
const bool: Desc = { k: 'bool' };
const str: Desc = { k: 'str' };
const strs: Desc = { k: 'arr', of: str };
const nstr: Desc = { k: 'nullable', of: str };
const oneOf = (...values: string[]): Desc => ({ k: 'enum', values });
const obj = (props: { readonly [key: string]: Desc }): Desc => ({ k: 'obj', props });
const arr = (of: Desc): Desc => ({ k: 'arr', of });
/** `base` plus more properties (descriptors are plain data, so extension is a spread). */
const extend = (base: Desc, props: { readonly [key: string]: Desc }): Desc => {
  if (base.k !== 'obj') throw new Error('extend: not an object descriptor');
  return obj({ ...base.props, ...props });
};

const SLOTS: readonly string[] = ['primary', 'secondary', 'tertiary'];
const perSlot: Desc = obj({ primary: num, secondary: num, tertiary: num });

const body = obj({ maxHealth: num, initialHealth: num, subdualDamageCap: num, subdualHealRateMs: num, subdualHealAmount: num });
const dieFilter = obj({
  deathTypes: strs,
  veterancyLevels: arr(oneOf('regular', 'veteran', 'elite', 'heroic')),
  exemptStatus: strs,
  requiredStatus: strs,
});
const phase = obj({ fx: strs, ocl: strs, weapons: strs });
const turret = obj({
  slot: oneOf('main', 'alt'),
  turnRateDegPerSec: num, pitchRateDegPerSec: num, naturalYawDeg: num, naturalPitchDeg: num, firePitchDeg: num,
  minPhysicalPitchDeg: num, groundUnitPitchDeg: num,
  controlledSlots: arr(oneOf(...SLOTS)),
  fireAngleSweepDeg: perSlot, sweepSpeedModifier: perSlot,
  allowsPitch: bool, recenterMs: num,
  idleScan: obj({ minAngleDeg: num, maxAngleDeg: num, minIntervalMs: num, maxIntervalMs: num }),
  initiallyDisabled: bool, firesWhileTurning: bool,
});
const aiCommon = obj({
  autoAcquire: obj({ whenIdle: bool, stealthed: bool, notWhileAttacking: bool, attackBuildings: bool }),
  moodCheckRateMs: num, forbidPlayerCommands: bool, turretsLinked: bool, turrets: arr(turret),
});
const garrison = obj({ count: num, fx: nstr, requiredKindOf: strs, forbiddenKindOf: strs });
const slowCommon = extend(dieFilter, {
  sinkRatePerSec: num, probabilityModifier: num, modifierBonusPerOverkillPercent: num, sinkDelayMs: num,
  sinkDelayVarianceMs: num, destructionDelayMs: num, destructionDelayVarianceMs: num, destructionAltitude: num,
  flingForce: num, flingForceVariance: num, flingPitchDeg: num, flingPitchVarianceDeg: num,
  phases: obj({ initial: phase, midpoint: phase, final: phase }),
});
const lifetime: Desc = { k: 'obj', props: { minLifetimeMs: num, maxLifetimeMs: num, expiryIsLoss: bool }, optional: ['expiryIsLoss'] };

/** The descriptor of each M4 component type's config. */
export const COMPONENT_CONFIG_DESCRIPTORS: { readonly [T in SimComponentType]: Desc } = {
  'body.active': body, 'body.structure': body, 'body.inactive': body, 'body.immortal': body, 'body.highlander': body,
  'physics': obj({
    mass: num, shockResistance: num, shockMaxYaw: num, shockMaxPitch: num, shockMaxRoll: num,
    forwardFrictionPerSec: num, lateralFrictionPerSec: num, zFrictionPerSec: num, aerodynamicFrictionPerSec: num,
    centerOfMassOffset: num, allowBouncing: bool, allowCollideForce: bool, killWhenRestingOnGround: bool,
    minFallHeightForDamage: num, fallHeightDamageFactor: num, pitchRollYawFactor: num,
    vehicleCrashesIntoBuildingWeapon: nstr, vehicleCrashesIntoNonBuildingWeapon: nstr,
  }),
  'death.destroy': dieFilter,
  'death.instant': extend(dieFilter, { fx: strs, ocl: strs, weapons: strs }),
  'slowDeath.basic': slowCommon,
  'slowDeath.helicopter': extend(slowCommon, {
    spiralOrbitTurnRateDegPerSec: num, spiralOrbitForwardSpeedPerSec: num, spiralOrbitForwardSpeedDamping: num,
    minSelfSpinDegPerSec: num, maxSelfSpinDegPerSec: num, selfSpinUpdateDelayMs: num, selfSpinUpdateAmountDeg: num,
    fallHowFastPercent: num, minBladeFlyOffDelayMs: num, maxBladeFlyOffDelayMs: num, attachParticle: nstr,
    attachParticleBone: str, attachParticleLoc: obj({ x: num, y: num, z: num }), bladeObjectName: str, bladeBoneName: str,
    oclEjectPilot: nstr, fxBlade: nstr, oclBlade: nstr, fxHitGround: nstr, oclHitGround: nstr, fxFinalBlowUp: nstr,
    oclFinalBlowUp: nstr, delayFromGroundToFinalDeathMs: num, finalRubbleObject: str, maxBrakingPerSec2: num,
  }),
  'slowDeath.jet': extend(slowCommon, {
    fxOnGroundDeath: nstr, oclOnGroundDeath: nstr, fxInitialDeath: nstr, oclInitialDeath: nstr,
    delaySecondaryFromInitialDeathMs: num, fxSecondary: nstr, oclSecondary: nstr, fxHitGround: nstr, oclHitGround: nstr,
    delayFinalBlowUpFromHitGroundMs: num, fxFinalBlowUp: nstr, oclFinalBlowUp: nstr, rollRate: num,
    rollRateDeltaPercent: num, pitchRate: num, fallHowFastPercent: num,
  }),
  'lifetime': lifetime,
  'deletion': lifetime,
  'heightDie': obj({
    targetHeight: num, targetHeightIncludesStructures: bool, onlyWhenMovingDown: bool, destroyAttachedParticlesAtHeight: num,
    snapToGroundOnDeath: bool, initialDelayMs: num,
  }),
  'dumbProjectile': obj({
    maxLifespanMs: num, tumbleRandomly: bool, detonateCallsKill: bool, orientToFlightPath: bool, firstHeight: num,
    secondHeight: num, firstPercentIndent: num, secondPercentIndent: num, garrisonHitKill: garrison,
    flightPathAdjustDistPerSec: num,
  }),
  'ai.missile': extend(aiCommon, {
    tryToFollowTarget: bool, fuelLifetimeMs: num, ignitionDelayMs: num, initialVelocityPerSec: num,
    distanceToTravelBeforeTurning: num, distanceToTargetBeforeDiving: num, distanceToTargetForLock: num, ignitionFx: nstr,
    useWeaponSpeed: bool, detonateOnNoFuel: bool, distanceScatterWhenJammed: num, garrisonHitKill: garrison,
    detonateCallsKill: bool, killSelfDelayMs: num,
  }),
  'ai.basic': aiCommon,
  'ai.transport': aiCommon,
  // `fieldLanding` is 2050's (FI-6a-9) and `roughField` the Flint's (FI-6b-7): the importer never writes them, so they are optional
  'ai.jet': { ...(extend(aiCommon, {
    outOfAmmoDamagePerSecondPercent: num, needsRunway: bool, keepsParkingSpaceWhenAirborne: bool,
    takeoffDistForMaxLiftPercent: num, takeoffPauseMs: num, minHeight: num, parkingOffset: num,
    sneakyOffsetWhenAttacking: num, attackLocomotorType: str, attackLocomotorPersistMs: num, attackersMissPersistMs: num,
    returnForAmmoLocomotorType: str, returnToBaseIdleMs: num, fieldLanding: bool, roughField: bool,
  }) as Extract<Desc, { k: 'obj' }>), optional: ['fieldLanding', 'roughField'] },
};

function check(d: Desc, v: unknown, path: string, errors: ComponentConfigIssue[]): void {
  const err = (message: string): void => void errors.push({ path, message });
  switch (d.k) {
    case 'num':
      if (typeof v !== 'number' || !Number.isFinite(v)) err('expected a finite number');
      return;
    case 'bool':
      if (typeof v !== 'boolean') err('expected a boolean');
      return;
    case 'str':
      if (typeof v !== 'string') err('expected a string');
      return;
    case 'enum':
      if (typeof v !== 'string' || !d.values.includes(v)) err(`expected one of ${d.values.join(', ')}`);
      return;
    case 'nullable':
      if (v !== null) check(d.of, v, path, errors);
      return;
    case 'arr':
      if (!Array.isArray(v)) { err('expected an array'); return; }
      v.forEach((x, i) => check(d.of, x, `${path}[${i}]`, errors));
      return;
    case 'obj': {
      if (typeof v !== 'object' || v === null || Array.isArray(v)) { err('expected an object'); return; }
      const rec = v as Record<string, unknown>;
      for (const key of Object.keys(d.props)) {
        if (!(key in rec)) { if (d.optional?.includes(key) !== true) errors.push({ path: path === '' ? key : `${path}.${key}`, message: 'missing' }); }
        else check(d.props[key] as Desc, rec[key], path === '' ? key : `${path}.${key}`, errors);
      }
      for (const key of Object.keys(rec)) {
        if (!(key in d.props)) errors.push({ path: path === '' ? key : `${path}.${key}`, message: 'unknown field' });
      }
    }
  }
}

/**
 * Validates one component config against its type. Every M4 type is checked exactly (all fields present, right
 * types, no extra fields); a type outside the M4 set is accepted when it carries an object, because the sim reports
 * it as unported and never reads it.
 */
export function validateComponentConfig(type: string, config: unknown): ComponentConfigValidation {
  const errors: ComponentConfigIssue[] = [];
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    return { ok: false, errors: [{ path: '', message: 'expected an object' }] };
  }
  const key = isSimComponentType(type) ? type : type.startsWith('body.') ? 'body.active' : null;
  if (key !== null) check(COMPONENT_CONFIG_DESCRIPTORS[key], config, '', errors);
  return { ok: errors.length === 0, errors };
}

/** Checks `config` against one descriptor (exact: every property required, no extras). Shared with the M5 table in simComponentsV2.ts. */
export function validateWithDescriptor(d: Desc, config: unknown): ComponentConfigValidation {
  const errors: ComponentConfigIssue[] = [];
  check(d, config, '', errors);
  return { ok: errors.length === 0, errors };
}

type Json = { [key: string]: unknown };

/** JSON Schema (draft 2020-12) of one descriptor, shared by `sim-components.schema.json`. */
export function descriptorSchema(d: Desc): Json {
  switch (d.k) {
    case 'num': return { type: 'number' };
    case 'bool': return { type: 'boolean' };
    case 'str': return { type: 'string' };
    case 'enum': return { enum: [...d.values] };
    case 'nullable': return { anyOf: [descriptorSchema(d.of), { type: 'null' }] };
    case 'arr': return { type: 'array', items: descriptorSchema(d.of) };
    case 'obj': {
      const properties: Json = {};
      for (const key of Object.keys(d.props)) properties[key] = descriptorSchema(d.props[key] as Desc);
      return { type: 'object', required: Object.keys(d.props).filter((k) => d.optional?.includes(k) !== true), properties, additionalProperties: false };
    }
  }
}

/** The text of `schemas/sim-components.schema.json`: one `$defs` entry per component type, rendered from the descriptors. */
export function renderSimComponentsSchema(): string {
  const defs: Json = {};
  for (const type of SIM_COMPONENT_TYPES) defs[type] = descriptorSchema(COMPONENT_CONFIG_DESCRIPTORS[type]);
  const doc: Json = {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'gen.rules/1 component configs',
    description: 'The config object of each M4 component type in zh-rules/rules/objects.json (components[].config), keyed by the engine type name.',
    $defs: defs,
  };
  return JSON.stringify(doc, null, 2) + '\n';
}
