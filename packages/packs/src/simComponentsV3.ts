// Component config shapes of the Milestone 6 component set, ruleset schema gen.rules/3 (plan sections 4.1, 6.4, 7).
// Phase 0 (orchestrator) writes the types and the descriptors for every M6 component type; WP-C refines a field when its
// mapper meets the INI (a refinement is a note in the merge, and the descriptor, type and docs/formats/ruleset.md move
// together). Same conventions as simComponents.ts and simComponentsV2.ts: engine names, the INI's own units in the field
// names (`Ms`, `PerSec`, `Deg`, `Percent`), every field always present, references are `zh.<name>` strings, FX names are
// plain strings that are not checked. Nothing here is converted to ticks; the sim's content compiler does that.
//
// Module data below is written from the shape of the EA module it ports (`.ref/.../GameLogic/Object/**`); WP-C confirms
// each field against the INI when its mapper lands. A field with a unit suffix always holds the INI's number unchanged.
// Pure: type-only imports.

import type { ComponentConfigValidation, Desc, WeaponSlotName } from './simComponents.ts';
import { validateWithDescriptor } from './simComponents.ts';
import type { ContainCoreConfig, DieFilterConfigV2, Point3, UpgradeMuxConfig } from './simComponentsV2.ts';
import { containCore, extend } from './simComponentsV2.ts';

/**
 * Engine type names added by Milestone 6 (plan 4.1), the keys of the sim registry next to `SIM_COMPONENT_TYPES` and
 * `SIM_COMPONENT_TYPES_V2`. `ai.jet`, `slowDeath.jet` and `slowDeath.helicopter` keep their gen.rules/1 configs
 * (WP-B refines them in place with a merge note); the `wings` locomotor, `hunt` / `guardArea`, continuous fire, `fireWeapon`
 * and `switchWeapon` need no component config (locomotor appearance, AI states, weapon natives and command buttons).
 */
export const SIM_COMPONENT_TYPES_V3 = [
  'parkingPlace', 'countermeasures', 'assistedTargeting',
  'flammable', 'fireWeapon.periodic', 'death.fireWeapon', 'squish', 'horde', 'propagandaTower',
  'container.heal', 'autoFindHealing', 'onCreate.veterancy', 'onCreate.lockWeapon',
  'stealth', 'stealthDetector',
] as const;

export type SimComponentTypeV3 = (typeof SIM_COMPONENT_TYPES_V3)[number];

export function isSimComponentTypeV3(type: string): type is SimComponentTypeV3 {
  return (SIM_COMPONENT_TYPES_V3 as readonly string[]).includes(type);
}

// ── air (WP-B) ──────────────────────────────────────────────────────────────────────────

/** One parking slot of an airfield, read from the model's bones by the importer (plan 3.6). Positions are in the object's local frame. */
export interface ParkingSlotConfig {
  /** `Runway<c>Park<r>Han`: where a new aircraft appears. */
  hangar: Point3;
  /** `Runway<c>Parking<r>`: where it rests. */
  parking: Point3;
  /** `Runway<c>Prep<r>`: where it waits to enter the runway. */
  prep: Point3;
  /** Index into `runways` of the runway this slot feeds. */
  runway: number;
}
export interface ParkingRunwayConfig {
  /** `RunwayStart<c>` and `RunwayEnd<c>`. */
  start: Point3;
  end: Point3;
}

/** `ParkingPlaceBehavior` (ParkingPlaceBehavior.cpp:100-140). Geometry arrays are empty when the importer ran without `--data`. */
export interface ParkingPlaceConfig {
  numRows: number;
  numCols: number;
  hasRunways: boolean;
  approachHeight: number;
  landingDeckHeightOffset: number;
  /** `HealAmountPerSecond`: hit points per second for a parked aircraft (stock 10). */
  healAmountPerSec: number;
  /** `ParkInHangars`: new aircraft appear at the slot's hangar bone and taxi out (stock: five of the nine airfield modules say Yes). */
  parkInHangars: boolean;
  /** `HeliPark01`, or null when the model has none. */
  heliPad: Point3 | null;
  runways: ParkingRunwayConfig[];
  slots: ParkingSlotConfig[];
  /** 2050: the airfield is a refill station (pads refill and repair, they are not homes). The importer never writes it. */
  refillStation?: boolean;
  /** 2050: how many aircraft may be assigned to the airfield at once (pads serve `slots.length` of them). The importer never writes it. */
  capacity?: number;
  /** 2050: how high the airfield's deck stands above the airfield's own height; the pads, runways and helipad lie on it (`airfield/deck.ts`). The importer never writes it. */
  deckHeight?: number;
  /** 2050: the landing approach point lies this many runway lengths beyond the runway's end (`airfield/parkingPlace.ts`; absent: the Zero Hour 0.75). */
  approachDist?: number;
  /** 2050: a fixed-wing aircraft on a pad rises straight off it to `clearHeight` above the deck and comes down onto it (`ai/jet/control.ts`, pad flight). Built from `tools/content/airfield-decks.json` (`padFlight`). */
  padFlight?: { clearHeight: number };
}

/** `CountermeasuresBehavior`: volleys of flares that divert missiles targeting the owner. */
export interface CountermeasuresConfig extends UpgradeMuxConfig {
  flareTemplateName: string | null;
  flareBoneBaseName: string;
  /** Flares per volley. */
  volleySize: number;
  volleyArcAngleDeg: number;
  volleyVelocityFactor: number;
  delayBetweenVolleysMs: number;
  numberOfVolleys: number;
  reloadTimeMs: number;
  /** Percent chance (0..100) a missile is diverted once per volley decision. */
  evasionRatePercent: number;
  /** `ReactionLaunchLatency`: delay between a missile being fired at the owner and the first volley. */
  reactionLaunchLatencyMs: number;
  /** Delay before a missile reacts to a launched decoy. */
  missileDecoyDelayMs: number;
}

/** `AssistedTargetingUpdate` (Patriot): allied batteries add their assist weapon to a battery that has a target. */
export interface AssistedTargetingConfig {
  assistingClipSize: number;
  assistingWeaponSlot: WeaponSlotName;
  laserFromAssisted: string | null;
  laserToTarget: string | null;
}

// ── ground modules (WP-C) ───────────────────────────────────────────────────────────────

/** `FlammableUpdate`: aflame after enough `flame` damage, burning for a while, then burned. */
export interface FlammableConfig {
  aflameDurationMs: number;
  aflameDamageAmount: number;
  aflameDamageDelayMs: number;
  /** Flame damage within `flameDamageExpirationDelayMs` that sets the object aflame. */
  flameDamageLimit: number;
  flameDamageExpirationDelayMs: number;
  burnedDelayMs: number;
  /** `BurningSoundName`: the audio event looped while aflame (presentation; null when absent). */
  burningSoundName: string | null;
}

/** `FireWeaponUpdate`: fires `weapon` at its own position on a timer (MiG napalm fields, Black Napalm). */
export interface FireWeaponPeriodicConfig extends UpgradeMuxConfig {
  weapon: string;
  initialDelayMs: number;
  exclusiveWeaponDelayMs: number;
}

/** `FireWeaponWhenDeadBehavior`: fires `deathWeapon` on death while active. */
export interface DeathFireWeaponConfig extends UpgradeMuxConfig, DieFilterConfigV2 {
  deathWeapon: string;
  startsActive: boolean;
}

/** `SquishCollide`: the crush check on the collide pass. Crusher and crushable levels live on the object (`crush`). */
export type SquishConfig = Record<string, never>;

/** `HordeUpdate`: counts allies of the same kind within a radius and sets the horde condition. */
export interface HordeConfig {
  updateRateMs: number;
  kindOf: string[];
  minCount: number;
  radius: number;
  alliesOnly: boolean;
  exactMatch: boolean;
  /** `RubOffRadius`: units within this radius of a horde member inherit the condition. */
  rubOffRadius: number;
  /** The weapon-bonus condition set while in a horde (`Action = HORDE` gives `horde`; an engine name of the weapon-bonus condition table). */
  bonusCondition: string;
  /** `AllowedNationalism` (default Yes): the Nationalism player upgrade adds its bonus to members of this horde. */
  allowedNationalism: boolean;
}

/** `PropagandaTowerBehavior`. */
export interface PropagandaTowerConfig {
  radius: number;
  delayBetweenUpdatesMs: number;
  healPercentEachSecond: number;
  upgradedHealPercentEachSecond: number;
  /** Player upgrade id that switches to the upgraded rate, or null. */
  upgradeRequired: string | null;
  pulseFx: string | null;
  /** `UpgradedPulseFX`: the pulse once `upgradeRequired` is owned. */
  upgradedPulseFx: string | null;
  /** `AffectsSelf` (default No). */
  affectsSelf: boolean;
}

/**
 * `HealContain` (barracks): an OpenContain whose infantry heal over `timeForFullHealMs` and leave at full health. It carries the whole
 * OpenContain core (capacity, allowed kinds, relations, exit paths), so the sim builds it on the same container machinery as a transport.
 */
export interface ContainHealConfig extends ContainCoreConfig {
  /** `TimeForFullHeal`: a rider regains its whole max health over this long (stock 2000). */
  timeForFullHealMs: number;
}

/** `AutoFindHealingUpdate`: idle AI-controlled damaged infantry walk to the nearest healing container. */
export interface AutoFindHealingConfig {
  scanRateMs: number;
  scanRange: number;
  neverHeal: number;
  alwaysHeal: number;
}

/** `VeterancyGainCreate`: grants a level at creation when the owner has the science (inert without sciences). */
export interface OnCreateVeterancyConfig {
  startingLevel: 'regular' | 'veteran' | 'elite' | 'heroic';
  scienceRequired: string | null;
}

/** `LockWeaponCreate`: locks a weapon slot at creation. */
export interface OnCreateLockWeaponConfig {
  slotToLock: WeaponSlotName;
}

// ── stealth (hooks mapped now so M6b needs no schema bump) ──────────────────────────────

/** `StealthUpdate`. `innateStealth` false means the object only stealths through an upgrade or power (every core roster object). */
export interface StealthConfig extends UpgradeMuxConfig {
  stealthDelayMs: number;
  stealthForbiddenConditions: string[];
  moveThresholdSpeed: number;
  innateStealth: boolean;
  orderIdleEnemiesToAttackMeUponReveal: boolean;
  friendlyOpacityMin: number;
  friendlyOpacityMax: number;
  /** `PulseFrequency` in milliseconds (the disguise pulse; EA constructor 30 frames). */
  pulseFrequencyMs: number;
  disguiseFx: string | null;
  disguiseRevealFx: string | null;
  disguiseTransitionTimeMs: number;
  disguiseRevealTransitionTimeMs: number;
  disguisesAsTeam: boolean;
  /** `RevealDistanceFromTarget`. */
  revealDistanceFromTarget: number;
  /** `GrantedBySpecialPower` (stock: Yes on the 997 default modules, which only stealth through a power or upgrade). */
  grantedBySpecialPower: boolean;
  /** `HintDetectableConditions`: object statuses that tell the player the unit is detectable. */
  hintDetectableConditions: string[];
  useRiderStealth: boolean;
  /** `EnemyDetectionEvaEvent` / `OwnDetectionEvaEvent`. */
  enemyDetectionEvaEvent: string | null;
  ownDetectionEvaEvent: string | null;
}

/** `StealthDetectorUpdate`. */
export interface StealthDetectorConfig extends UpgradeMuxConfig {
  detectionRateMs: number;
  detectionRange: number;
  canDetectWhileGarrisoned: boolean;
  canDetectWhileContained: boolean;
  extraRequiredKindOf: string[];
  extraForbiddenKindOf: string[];
  /** `InitiallyDisabled`. */
  initiallyDisabled: boolean;
  /** 2050 (FI-6b-7): only objects that are moving can be found. Absent (every Zero Hour detector): no such filter. */
  movingOnly?: boolean;
}

export interface SimComponentConfigMapV3 {
  'parkingPlace': ParkingPlaceConfig;
  'countermeasures': CountermeasuresConfig;
  'assistedTargeting': AssistedTargetingConfig;
  'flammable': FlammableConfig;
  'fireWeapon.periodic': FireWeaponPeriodicConfig;
  'death.fireWeapon': DeathFireWeaponConfig;
  'squish': SquishConfig;
  'horde': HordeConfig;
  'propagandaTower': PropagandaTowerConfig;
  'container.heal': ContainHealConfig;
  'autoFindHealing': AutoFindHealingConfig;
  'onCreate.veterancy': OnCreateVeterancyConfig;
  'onCreate.lockWeapon': OnCreateLockWeaponConfig;
  'stealth': StealthConfig;
  'stealthDetector': StealthDetectorConfig;
}

// ── descriptors ─────────────────────────────────────────────────────────────────────────

const num: Desc = { k: 'num' };
const bool: Desc = { k: 'bool' };
const str: Desc = { k: 'str' };
const strs: Desc = { k: 'arr', of: str };
const nstr: Desc = { k: 'nullable', of: str };
const obj = (props: { readonly [key: string]: Desc }): Desc => ({ k: 'obj', props });
const arr = (of: Desc): Desc => ({ k: 'arr', of });
const point3 = obj({ x: num, y: num, z: num });
const npoint3: Desc = { k: 'nullable', of: point3 };
const slot: Desc = { k: 'enum', values: ['primary', 'secondary', 'tertiary'] };
const mux = { triggeredBy: strs, conflictsWith: strs, removesUpgrades: strs, requiresAllTriggers: bool } as const;
const dieFilter = {
  deathTypes: strs,
  veterancyLevels: arr({ k: 'enum', values: ['regular', 'veteran', 'elite', 'heroic'] }),
  exemptStatus: strs,
  requiredStatus: strs,
} as const;

export const COMPONENT_CONFIG_DESCRIPTORS_V3: { readonly [T in SimComponentTypeV3]: Desc } = {
  // `refillStation` and `capacity` are 2050's (the airfield as a refill station and its aircraft count, `airfield/parkingPlace.ts`): the importer never writes them, so they are optional
  'parkingPlace': {
    k: 'obj', optional: ['refillStation', 'capacity', 'deckHeight', 'approachDist', 'padFlight'],
    props: {
      numRows: num, numCols: num, hasRunways: bool, approachHeight: num, landingDeckHeightOffset: num, healAmountPerSec: num, parkInHangars: bool,
      heliPad: npoint3,
      runways: arr(obj({ start: point3, end: point3 })),
      slots: arr(obj({ hangar: point3, parking: point3, prep: point3, runway: num })),
      refillStation: bool,
      capacity: num,
      deckHeight: num,
      approachDist: num,
      padFlight: obj({ clearHeight: num }),
    },
  },
  'countermeasures': obj({
    ...mux, flareTemplateName: nstr, flareBoneBaseName: str, volleySize: num, volleyArcAngleDeg: num, volleyVelocityFactor: num,
    delayBetweenVolleysMs: num, numberOfVolleys: num, reloadTimeMs: num, evasionRatePercent: num, reactionLaunchLatencyMs: num, missileDecoyDelayMs: num,
  }),
  'assistedTargeting': obj({ assistingClipSize: num, assistingWeaponSlot: slot, laserFromAssisted: nstr, laserToTarget: nstr }),
  'flammable': obj({
    aflameDurationMs: num, aflameDamageAmount: num, aflameDamageDelayMs: num, flameDamageLimit: num, flameDamageExpirationDelayMs: num, burnedDelayMs: num, burningSoundName: nstr,
  }),
  'fireWeapon.periodic': obj({ ...mux, weapon: str, initialDelayMs: num, exclusiveWeaponDelayMs: num }),
  'death.fireWeapon': obj({ ...mux, ...dieFilter, deathWeapon: str, startsActive: bool }),
  'squish': obj({}),
  'horde': obj({
    updateRateMs: num, kindOf: strs, minCount: num, radius: num, alliesOnly: bool, exactMatch: bool, rubOffRadius: num, bonusCondition: str,
    allowedNationalism: bool,
  }),
  'propagandaTower': obj({
    radius: num, delayBetweenUpdatesMs: num, healPercentEachSecond: num, upgradedHealPercentEachSecond: num, upgradeRequired: nstr, pulseFx: nstr,
    upgradedPulseFx: nstr, affectsSelf: bool,
  }),
  'container.heal': extend(containCore, { timeForFullHealMs: num }),
  'autoFindHealing': obj({ scanRateMs: num, scanRange: num, neverHeal: num, alwaysHeal: num }),
  'onCreate.veterancy': obj({ startingLevel: { k: 'enum', values: ['regular', 'veteran', 'elite', 'heroic'] }, scienceRequired: nstr }),
  'onCreate.lockWeapon': obj({ slotToLock: slot }),
  'stealth': obj({
    ...mux, stealthDelayMs: num, stealthForbiddenConditions: strs, moveThresholdSpeed: num, innateStealth: bool,
    orderIdleEnemiesToAttackMeUponReveal: bool, friendlyOpacityMin: num, friendlyOpacityMax: num, pulseFrequencyMs: num, disguiseFx: nstr,
    disguiseRevealFx: nstr, disguiseTransitionTimeMs: num, disguiseRevealTransitionTimeMs: num, disguisesAsTeam: bool, revealDistanceFromTarget: num,
    grantedBySpecialPower: bool, hintDetectableConditions: strs, useRiderStealth: bool, enemyDetectionEvaEvent: nstr, ownDetectionEvaEvent: nstr,
  }),
  // `movingOnly` is 2050's (FI-6b-7, the Hark's seismic detector): the importer never writes it, so it is optional
  'stealthDetector': {
    k: 'obj', optional: ['movingOnly'],
    props: {
      ...mux, detectionRateMs: num, detectionRange: num, canDetectWhileGarrisoned: bool, canDetectWhileContained: bool,
      extraRequiredKindOf: strs, extraForbiddenKindOf: strs, initiallyDisabled: bool, movingOnly: bool,
    },
  },
};

/** Checks the config of an M6 component type against its descriptor. */
export function validateComponentConfigV3(type: string, config: unknown): ComponentConfigValidation {
  if (!isSimComponentTypeV3(type)) return { ok: false, errors: [{ path: '', message: `not a gen.rules/3 component type: ${type}` }] };
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    return { ok: false, errors: [{ path: '', message: 'expected an object' }] };
  }
  return validateWithDescriptor(COMPONENT_CONFIG_DESCRIPTORS_V3[type], config);
}
