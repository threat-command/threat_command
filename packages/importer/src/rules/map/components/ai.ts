// ai.basic, ai.transport, ai.missile and ai.jet (AIUpdate.cpp, TurretAI.cpp, MissileAIUpdate.cpp, JetAIUpdate.cpp).
// `AIUpdateInterface` and every module derived from it read the same keys plus a nested `Turret` and `AltTurret`.
import type { AiBasicConfig, AiCommonConfig, AiJetConfig, AiMissileConfig, TurretConfig } from '@threat-command/packs/sim';
import type { BlockCursor } from '../../contracts';
import { AUTO_ACQUIRE, LOCOMOTOR_SETS, WEAPON_SLOTS } from '../names';
import { Reader, flagNames, report } from '../reader';
import { scanReal } from '../tokens';
import { garrisonHitKill } from './misc';
import type { Scope } from './scope';

/** TurretAI.h: DEFAULT_TURN_RATE and DEFAULT_PITCH_RATE are 0.01 radians per frame. */
const DEFAULT_TURRET_RATE_DEG_PER_SEC = 0.01 * 30 * (180 / Math.PI);
/** TurretAIData: the idle-scan intervals default to 9999999 frames. */
const NEVER_MS = Math.round((9999999 * 1000) / 30);

function perSlot(b: BlockCursor, s: Scope, key: string, def: number): Record<'primary' | 'secondary' | 'tertiary', number> {
  const out = { primary: def, secondary: def, tertiary: def };
  for (const f of b.takeAll(key)) {
    const idx = f.values[0] === undefined ? -1 : WEAPON_SLOTS.indexOf(f.values[0]);
    const v = scanReal(f.values[1]);
    if (idx < 0 || v === undefined) {
      report(s.ctx, s.w, 'error', 'bad-value', `${key} = ${f.values.join(' ')} is not SLOT VALUE`);
      continue;
    }
    out[WEAPON_SLOTS.engineNames[idx] as 'primary' | 'secondary' | 'tertiary'] = v;
  }
  return out;
}

function turret(slot: 'main' | 'alt', b: BlockCursor, s: Scope): TurretConfig {
  const r = new Reader(b, s.ctx, s.w);
  const controlled = new Set<number>();
  for (const f of b.takeAll('ControlledWeaponSlots')) {
    for (const t of f.values) {
      const idx = WEAPON_SLOTS.indexOf(t);
      if (idx < 0) report(s.ctx, s.w, 'error', 'bad-value', `ControlledWeaponSlots: "${t}" is not a weapon slot`);
      else controlled.add(idx);
    }
  }
  return {
    slot,
    turnRateDegPerSec: r.real('TurretTurnRate', DEFAULT_TURRET_RATE_DEG_PER_SEC),
    pitchRateDegPerSec: r.real('TurretPitchRate', DEFAULT_TURRET_RATE_DEG_PER_SEC),
    naturalYawDeg: r.real('NaturalTurretAngle', 0),
    naturalPitchDeg: r.real('NaturalTurretPitch', 0),
    firePitchDeg: r.real('FirePitch', 0),
    minPhysicalPitchDeg: r.real('MinPhysicalPitch', 0),
    groundUnitPitchDeg: r.real('GroundUnitPitch', 0),
    controlledSlots: [...controlled].sort((a, c) => a - c).map((i) => WEAPON_SLOTS.engineNames[i] as 'primary' | 'secondary' | 'tertiary'),
    fireAngleSweepDeg: perSlot(b, s, 'TurretFireAngleSweep', 0),
    sweepSpeedModifier: perSlot(b, s, 'TurretSweepSpeedModifier', 1),
    allowsPitch: r.bool('AllowsPitch', false),
    recenterMs: r.uint('RecenterTime', 2000),
    idleScan: {
      minAngleDeg: r.real('MinIdleScanAngle', 0),
      maxAngleDeg: r.real('MaxIdleScanAngle', 0),
      minIntervalMs: r.uint('MinIdleScanInterval', NEVER_MS),
      maxIntervalMs: r.uint('MaxIdleScanInterval', NEVER_MS),
    },
    initiallyDisabled: r.bool('InitiallyDisabled', false),
    firesWhileTurning: r.bool('FiresWhileTurning', false),
  };
}

/** The keys of AIUpdateModuleData. `Turret` is the main turret, `AltTurret` the second one. */
export function aiCommon(s: Scope): AiCommonConfig {
  const r = s.r;
  const bits = flagNames(AUTO_ACQUIRE, s.cur.takeAll('AutoAcquireEnemiesWhenIdle'), [], s.ctx, s.w, 'AutoAcquireEnemiesWhenIdle');
  const turrets: TurretConfig[] = [];
  const main = s.block('Turret')[0];
  if (main) turrets.push(turret('main', main, s));
  const alt = s.block('AltTurret')[0];
  if (alt) turrets.push(turret('alt', alt, s));
  return {
    autoAcquire: {
      whenIdle: bits.includes('whenIdle'),
      stealthed: bits.includes('stealthed'),
      notWhileAttacking: bits.includes('notWhileAttacking'),
      attackBuildings: bits.includes('attackBuildings'),
    },
    moodCheckRateMs: r.uint('MoodAttackCheckRate', 2000),
    forbidPlayerCommands: r.bool('ForbidPlayerCommands', false),
    turretsLinked: r.bool('TurretsLinked', false),
    turrets,
  };
}

export const mapAiBasic = (s: Scope): AiBasicConfig => aiCommon(s);

export function mapAiMissile(s: Scope): AiMissileConfig {
  const r = s.r;
  const common = aiCommon(s);
  return {
    ...common,
    tryToFollowTarget: r.bool('TryToFollowTarget', true),
    fuelLifetimeMs: r.uint('FuelLifetime', 0),
    ignitionDelayMs: r.uint('IgnitionDelay', 0),
    initialVelocityPerSec: r.real('InitialVelocity', 0),
    distanceToTravelBeforeTurning: r.real('DistanceToTravelBeforeTurning', 0),
    distanceToTargetBeforeDiving: r.real('DistanceToTargetBeforeDiving', 0),
    distanceToTargetForLock: r.real('DistanceToTargetForLock', 75),
    ignitionFx: s.fx('IgnitionFX'),
    useWeaponSpeed: r.bool('UseWeaponSpeed', false),
    detonateOnNoFuel: r.bool('DetonateOnNoFuel', false),
    distanceScatterWhenJammed: r.real('DistanceScatterWhenJammed', 75),
    garrisonHitKill: garrisonHitKill(s),
    detonateCallsKill: r.bool('DetonateCallsKill', false),
    killSelfDelayMs: r.uint('KillSelfDelay', 100),
  };
}

export function mapAiJet(s: Scope): AiJetConfig {
  const r = s.r;
  const common = aiCommon(s);
  return {
    ...common,
    outOfAmmoDamagePerSecondPercent: r.real('OutOfAmmoDamagePerSecond', 0),
    needsRunway: r.bool('NeedsRunway', true),
    keepsParkingSpaceWhenAirborne: r.bool('KeepsParkingSpaceWhenAirborne', true),
    takeoffDistForMaxLiftPercent: r.real('TakeoffDistForMaxLift', 0),
    takeoffPauseMs: r.uint('TakeoffPause', 0),
    minHeight: r.real('MinHeight', 0),
    parkingOffset: r.real('ParkingOffset', 0),
    sneakyOffsetWhenAttacking: r.real('SneakyOffsetWhenAttacking', 0),
    attackLocomotorType: r.name('AttackLocomotorType', LOCOMOTOR_SETS, 'normal'),
    attackLocomotorPersistMs: r.uint('AttackLocomotorPersistTime', 0),
    attackersMissPersistMs: r.uint('AttackersMissPersistTime', 0),
    returnForAmmoLocomotorType: r.name('ReturnForAmmoLocomotorType', LOCOMOTOR_SETS, 'normal'),
    returnToBaseIdleMs: r.uint('ReturnToBaseIdleTime', 0),
  };
}
