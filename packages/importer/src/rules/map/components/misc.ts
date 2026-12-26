// lifetime, deletion, heightDie and dumbProjectile (LifetimeUpdate, DeletionUpdate, HeightDieUpdate,
// DumbProjectileBehavior). Defaults are the module-data constructors'.
import type { DumbProjectileConfig, GarrisonHitKillConfig, HeightDieConfig, LifetimeConfig } from '@threat-command/packs/sim';
import { KIND_OF } from '../names';
import { flagNames } from '../reader';
import type { Scope } from './scope';

/** `LifetimeUpdate` and `DeletionUpdate`: a lifetime picked in [MinLifetime, MaxLifetime]; both default to 0. */
export function mapLifetime(s: Scope): LifetimeConfig {
  return { minLifetimeMs: s.r.uint('MinLifetime', 0), maxLifetimeMs: s.r.uint('MaxLifetime', 0) };
}

export function mapHeightDie(s: Scope): HeightDieConfig {
  const r = s.r;
  return {
    targetHeight: r.real('TargetHeight', 0),
    targetHeightIncludesStructures: r.bool('TargetHeightIncludesStructures', false),
    onlyWhenMovingDown: r.bool('OnlyWhenMovingDown', false),
    destroyAttachedParticlesAtHeight: r.real('DestroyAttachedParticlesAtHeight', -1),
    snapToGroundOnDeath: r.bool('SnapToGroundOnDeath', false),
    initialDelayMs: r.uint('InitialDelay', 0),
  };
}

/** The GarrisonHitKill* keys shared by DumbProjectileBehavior and MissileAIUpdate. */
export function garrisonHitKill(s: Scope): GarrisonHitKillConfig {
  const r = s.r;
  return {
    count: r.uint('GarrisonHitKillCount', 0),
    fx: s.fx('GarrisonHitKillFX'),
    requiredKindOf: flagNames(KIND_OF, s.cur.takeAll('GarrisonHitKillRequiredKindOf'), [], s.ctx, s.w, 'GarrisonHitKillRequiredKindOf'),
    forbiddenKindOf: flagNames(KIND_OF, s.cur.takeAll('GarrisonHitKillForbiddenKindOf'), [], s.ctx, s.w, 'GarrisonHitKillForbiddenKindOf'),
  };
}

export function mapDumbProjectile(s: Scope): DumbProjectileConfig {
  const r = s.r;
  return {
    maxLifespanMs: r.uint('MaxLifespan', 10000),
    tumbleRandomly: r.bool('TumbleRandomly', false),
    detonateCallsKill: r.bool('DetonateCallsKill', false),
    orientToFlightPath: r.bool('OrientToFlightPath', true),
    firstHeight: r.real('FirstHeight', 0),
    secondHeight: r.real('SecondHeight', 0),
    firstPercentIndent: r.real('FirstPercentIndent', 0),
    secondPercentIndent: r.real('SecondPercentIndent', 0),
    garrisonHitKill: garrisonHitKill(s),
    flightPathAdjustDistPerSec: r.real('FlightPathAdjustDistPerSecond', 0),
  };
}
