// The component mappers of the Milestone 6 types (gen.rules/3, plan sections 4.1 and 7.3 item 2): module block to the typed config of
// `packages/packs/src/simComponentsV3.ts`. Field lists and constructor defaults are the module data classes of EA's source:
// ParkingPlaceBehavior.h, CountermeasuresBehavior.h, AssistedTargetingUpdate.h, FlammableUpdate.cpp, FireWeaponUpdate.cpp,
// FireWeaponWhenDeadBehavior.h, SquishCollide.cpp, HordeUpdate.cpp, PropagandaTowerBehavior.cpp, HealContain.cpp (+ OpenContain.cpp),
// AutoFindHealingUpdate.cpp, VeterancyGainCreate.cpp, LockWeaponCreate.cpp, StealthUpdate.cpp, StealthDetectorUpdate.cpp.
// Every key a mapper reads leaves the component's `unmapped`; presentation keys with no engine meaning (particle systems, ping sounds) stay there.
import type {
  AssistedTargetingConfig, ContainHealConfig, CountermeasuresConfig, AutoFindHealingConfig, DeathFireWeaponConfig, FireWeaponPeriodicConfig,
  FlammableConfig, HordeConfig, OnCreateLockWeaponConfig, OnCreateVeterancyConfig, ParkingPlaceConfig, PropagandaTowerConfig, SquishConfig,
  StealthConfig, StealthDetectorConfig,
} from '@threat-command/packs/sim';
import { KIND_OF, OBJECT_STATUS, VETERANCY_LEVELS, WEAPON_SLOTS, nameTable } from '../names';
import { flagNames } from '../reader';
import { ref } from '../refs';
import { isNone } from '../tokens';
import { parkingGeometry } from '../parkingGeometry';
import { OPEN_CORE, containCore } from './contain';
import type { Scope } from './scope';
import { framesToMs, mux } from './shared';

/** UINT_MAX frames ("never"), in milliseconds, as the Milestone 5 `autoHeal` mapper writes it. */
const NEVER_MS = Math.round((4294967295 * 1000) / 30);

/** `TheStealthLevelNames` (StealthUpdate.h): the conditions `StealthForbiddenConditions` lists, in bit order. */
export const STEALTH_LEVELS = nameTable('Stealth forbidden condition', [
  ['ATTACKING', 'attacking'], ['MOVING', 'moving'], ['USING_ABILITY', 'usingAbility'], ['FIRING_PRIMARY', 'firingPrimary'],
  ['FIRING_SECONDARY', 'firingSecondary'], ['FIRING_TERTIARY', 'firingTertiary'], ['NO_BLACK_MARKET', 'noBlackMarket'],
  ['TAKING_DAMAGE', 'takingDamage'], ['RIDERS_ATTACKING', 'ridersAttacking'],
]);

/** A free-text key (an audio event, an EVA message): the first token, or null for none. */
function word(s: Scope, key: string): string | null {
  const t = s.r.word(key);
  return t === undefined || isNone(t) ? null : t;
}

export function mapParkingPlace(s: Scope): ParkingPlaceConfig {
  const r = s.r;
  const numRows = r.int('NumRows', 0);
  const numCols = r.int('NumCols', 0);
  const hasRunways = r.bool('HasRunways', false);
  const cfg = {
    numRows,
    numCols,
    hasRunways,
    approachHeight: r.real('ApproachHeight', 0),
    landingDeckHeightOffset: r.real('LandingDeckHeightOffset', 0),
    healAmountPerSec: r.real('HealAmountPerSecond', 0),
    parkInHangars: r.bool('ParkInHangars', false),
  };
  return { ...cfg, ...parkingGeometry(s, numRows, numCols, hasRunways) };
}

export function mapCountermeasures(s: Scope): CountermeasuresConfig {
  const m = mux(s);
  const r = s.r;
  return {
    ...m,
    flareTemplateName: ref('object', s.r.word('FlareTemplateName'), s.ctx, s.w, 'flareTemplateName'),
    flareBoneBaseName: r.word('FlareBoneBaseName') ?? '',
    volleySize: r.int('VolleySize', 0),
    volleyArcAngleDeg: r.real('VolleyArcAngle', 0),
    volleyVelocityFactor: r.real('VolleyVelocityFactor', 1),
    delayBetweenVolleysMs: r.uint('DelayBetweenVolleys', 0),
    numberOfVolleys: r.int('NumberOfVolleys', 0),
    reloadTimeMs: r.uint('ReloadTime', 0),
    evasionRatePercent: r.real('EvasionRate', 0),
    reactionLaunchLatencyMs: r.uint('ReactionLaunchLatency', 0),
    missileDecoyDelayMs: r.uint('MissileDecoyDelay', 0),
  };
}

export function mapAssistedTargeting(s: Scope): AssistedTargetingConfig {
  const r = s.r;
  return {
    assistingClipSize: r.int('AssistingClipSize', 1),
    assistingWeaponSlot: r.name('AssistingWeaponSlot', WEAPON_SLOTS, 'primary') as AssistedTargetingConfig['assistingWeaponSlot'],
    laserFromAssisted: word(s, 'LaserFromAssisted'),
    laserToTarget: word(s, 'LaserToTarget'),
  };
}

export function mapFlammable(s: Scope): FlammableConfig {
  const r = s.r;
  return {
    aflameDurationMs: r.uint('AflameDuration', 0),
    aflameDamageAmount: r.int('AflameDamageAmount', 0),
    aflameDamageDelayMs: r.uint('AflameDamageDelay', 0),
    // FlammableUpdateModuleData's constructor: limit 20, expiration 2 seconds; 586 of the 845 stock modules take them
    flameDamageLimit: r.real('FlameDamageLimit', 20),
    flameDamageExpirationDelayMs: r.uint('FlameDamageExpiration', framesToMs(60)),
    burnedDelayMs: r.uint('BurnedDelay', 0),
    burningSoundName: word(s, 'BurningSoundName'),
  };
}

export function mapFireWeaponPeriodic(s: Scope): FireWeaponPeriodicConfig {
  const m = mux(s);
  return {
    ...m,
    weapon: ref('weapon', s.r.word('Weapon'), s.ctx, s.w, 'weapon') ?? '',
    initialDelayMs: s.r.uint('InitialDelay', 0),
    exclusiveWeaponDelayMs: s.r.uint('ExclusiveWeaponDelay', 0),
  };
}

export function mapDeathFireWeapon(s: Scope): DeathFireWeaponConfig {
  const filter = s.dieFilter();
  const m = mux(s);
  return {
    ...m,
    ...filter,
    deathWeapon: ref('weapon', s.r.word('DeathWeapon'), s.ctx, s.w, 'deathWeapon') ?? '',
    startsActive: s.r.bool('StartsActive', false),
  };
}

export const mapSquish = (_s: Scope): SquishConfig => ({});

export function mapHorde(s: Scope): HordeConfig {
  const r = s.r;
  // `Action` has one value in the game's table (`TheHordeActionTypeNames`: HORDE); it names the weapon-bonus condition the member gets
  const action = r.word('Action');
  return {
    updateRateMs: r.uint('UpdateRate', 1000),
    kindOf: flagNames(KIND_OF, s.cur.takeAll('KindOf'), [], s.ctx, s.w, 'KindOf'),
    minCount: r.int('Count', 0),
    radius: r.real('Radius', 0),
    alliesOnly: r.bool('AlliesOnly', true),
    exactMatch: r.bool('ExactMatch', false),
    rubOffRadius: r.real('RubOffRadius', 20),
    bonusCondition: action === undefined || action.toUpperCase() === 'HORDE' ? 'horde' : action.toLowerCase(),
    allowedNationalism: r.bool('AllowedNationalism', true),
  };
}

export function mapPropagandaTower(s: Scope): PropagandaTowerConfig {
  const r = s.r;
  return {
    // PropagandaTowerBehaviorModuleData's constructor: radius 1, scan every 100 frames, heal 1% / 2% per second
    radius: r.real('Radius', 1),
    delayBetweenUpdatesMs: r.uint('DelayBetweenUpdates', framesToMs(100)),
    healPercentEachSecond: r.real('HealPercentEachSecond', 1),
    upgradedHealPercentEachSecond: r.real('UpgradedHealPercentEachSecond', 2),
    upgradeRequired: ref('upgrade', r.word('UpgradeRequired'), s.ctx, s.w, 'upgradeRequired'),
    pulseFx: s.fx('PulseFX'),
    upgradedPulseFx: s.fx('UpgradedPulseFX'),
    affectsSelf: r.bool('AffectsSelf', false),
  };
}

export function mapContainHeal(s: Scope): ContainHealConfig {
  const base = containCore(s, OPEN_CORE);
  return { ...base, timeForFullHealMs: s.r.uint('TimeForFullHeal', 0) };
}

export function mapAutoFindHealing(s: Scope): AutoFindHealingConfig {
  const r = s.r;
  return {
    scanRateMs: r.uint('ScanRate', 0),
    scanRange: r.real('ScanRange', 0),
    neverHeal: r.real('NeverHeal', 0.95),
    alwaysHeal: r.real('AlwaysHeal', 0.25),
  };
}

export function mapOnCreateVeterancy(s: Scope): OnCreateVeterancyConfig {
  return {
    startingLevel: s.r.name('StartingLevel', VETERANCY_LEVELS, 'regular') as OnCreateVeterancyConfig['startingLevel'],
    scienceRequired: ref('science', s.r.word('ScienceRequired'), s.ctx, s.w, 'scienceRequired'),
  };
}

export function mapOnCreateLockWeapon(s: Scope): OnCreateLockWeaponConfig {
  return { slotToLock: s.r.name('SlotToLock', WEAPON_SLOTS, 'primary') as OnCreateLockWeaponConfig['slotToLock'] };
}

export function mapStealth(s: Scope): StealthConfig {
  const m = mux(s);
  const r = s.r;
  const status = (key: string): string[] => flagNames(OBJECT_STATUS, s.cur.takeAll(key), [], s.ctx, s.w, key).filter((n) => n !== 'none');
  return {
    ...m,
    stealthDelayMs: r.uint('StealthDelay', NEVER_MS),
    stealthForbiddenConditions: flagNames(STEALTH_LEVELS, s.cur.takeAll('StealthForbiddenConditions'), [], s.ctx, s.w, 'StealthForbiddenConditions'),
    moveThresholdSpeed: r.real('MoveThresholdSpeed', 0),
    innateStealth: r.bool('InnateStealth', true),
    orderIdleEnemiesToAttackMeUponReveal: r.bool('OrderIdleEnemiesToAttackMeUponReveal', false),
    // percentages (0..100), parsePercentToReal's input: the constructor holds 0.5 and 1.0
    friendlyOpacityMin: r.real('FriendlyOpacityMin', 50),
    friendlyOpacityMax: r.real('FriendlyOpacityMax', 100),
    pulseFrequencyMs: r.uint('PulseFrequency', framesToMs(30)),
    disguiseFx: s.fx('DisguiseFX'),
    disguiseRevealFx: s.fx('DisguiseRevealFX'),
    disguiseTransitionTimeMs: r.uint('DisguiseTransitionTime', 0),
    disguiseRevealTransitionTimeMs: r.uint('DisguiseRevealTransitionTime', 0),
    disguisesAsTeam: r.bool('DisguisesAsTeam', false),
    revealDistanceFromTarget: r.real('RevealDistanceFromTarget', 0),
    grantedBySpecialPower: r.bool('GrantedBySpecialPower', false),
    hintDetectableConditions: status('HintDetectableConditions'),
    useRiderStealth: r.bool('UseRiderStealth', false),
    enemyDetectionEvaEvent: word(s, 'EnemyDetectionEvaEvent'),
    ownDetectionEvaEvent: word(s, 'OwnDetectionEvaEvent'),
  };
}

export function mapStealthDetector(s: Scope): StealthDetectorConfig {
  const m = mux(s);
  const r = s.r;
  return {
    ...m,
    // StealthDetectorUpdateModuleData's constructor: rate 1 frame
    detectionRateMs: r.uint('DetectionRate', framesToMs(1)),
    detectionRange: r.real('DetectionRange', 0),
    canDetectWhileGarrisoned: r.bool('CanDetectWhileGarrisoned', false),
    canDetectWhileContained: r.bool('CanDetectWhileContained', false),
    extraRequiredKindOf: flagNames(KIND_OF, s.cur.takeAll('ExtraRequiredKindOf'), [], s.ctx, s.w, 'ExtraRequiredKindOf'),
    extraForbiddenKindOf: flagNames(KIND_OF, s.cur.takeAll('ExtraForbiddenKindOf'), [], s.ctx, s.w, 'ExtraForbiddenKindOf'),
    initiallyDisabled: r.bool('InitiallyDisabled', false),
  };
}
