// Owner: projectile collision (Milestone 6b follow-up). What a projectile or missile does when it touches something on its way: EA `WeaponTemplate::shouldProjectileCollideWith`
// (Weapon.cpp:666, the `ProjectileCollidesWith` rules), `DumbProjectileBehavior::projectileHandleCollision` (DumbProjectileBehavior.cpp:467) and `MissileAIUpdate::
// projectileHandleCollision` (MissileAIUpdate.cpp:303), which share one shape: not armed -> ignore; not something this weapon collides with -> ignore; a garrisoned building
// and a `GarrisonHitKill` -> kill occupants instead of exploding; otherwise detonate here and stop colliding. The collide pass (`spatial/partition.ts`, decision M5-D10) finds the
// pairs whose 2D bounding circles overlap; the exact 3D shape test (`PartitionData::collidesWith`, `spatial/collide3d.ts`) is applied here before any rule. Spec: docs/components/collide.md R6.

import type { ObjectId, SimObject, WeaponDef, World } from '../contracts';
import { hasStatus, setStatus } from '../core/status';
import { parkingOf } from '../airfield';
import { jetControlOf } from '../ai/jet/control';
import { geometriesCollide } from '../spatial/collide3d';
import { garrisonOf } from '../contain/garrison';
import { garrisonSurviveOf } from '../contain/garrison/survive';
import { bodyOf } from './slots';

/** EA default `m_collideMask` (Weapon.cpp:297): a weapon that names no `ProjectileCollidesWith` hits structures. */
const DEFAULT_MASK: readonly string[] = ['structures'];

export function collideMaskOf(weapon: WeaponDef): readonly string[] {
  const m = weapon.native.projectileCollidesWith;
  return Array.isArray(m) ? (m as string[]) : DEFAULT_MASK;
}

/**
 * EA `WeaponTemplate::shouldProjectileCollideWith`: should `projectile` (fired by `launcher` with `weapon`, at `intendedVictim` or a position) explode on `other`?
 * Rules in EA's order: the intended victim always; never the launcher, or what the launcher is inside; already-burned things for fire; the airfield a parked
 * target belongs to; a jet that is momentarily "sneaky"; then the mask against the relationship and kinds of `other`.
 */
export function shouldProjectileCollideWith(
  world: World, weapon: WeaponDef, launcher: SimObject | undefined, projectile: SimObject, other: SimObject, intendedVictim: ObjectId | null,
): boolean {
  if (intendedVictim !== null && intendedVictim === other.id) return true;
  if (launcher !== undefined) {
    if (launcher.id === other.id) return false;
    if (launcher.containedBy === other.id) return false;
  }
  if ((weapon.damageType === 'flame' || weapon.damageType === 'particleBeam') && hasStatus(other.status, 'burned')) return false;
  const kinds = other.template.kinds;
  if (kinds.includes('fsAirfield')) {
    const parking = parkingOf(other);
    if (parking !== undefined && intendedVictim !== null && parking.hasReservedSpace(intendedVictim)) return false;
  }
  if (jetControlOf(other)?.sneakyOffset() != null) return false;

  const mask = collideMaskOf(weapon);
  const relation = world.relationship(projectile.owner, other.owner);
  let hit = false;
  const wants = (flag: string): boolean => mask.includes(flag);
  if (relation === 'allies' && wants('allies')) hit = true;
  else if (relation === 'enemies' && wants('enemies')) hit = true;
  if (kinds.includes('structure')) {
    if (other.owner === projectile.owner) hit = hit || wants('controlledStructures');
    else hit = hit || wants('structures');
  }
  if (kinds.includes('shrubbery') && wants('shrubbery')) hit = true;
  if (kinds.includes('projectile') && wants('projectiles')) hit = true;
  if ((other.template.fence?.width ?? 0) > 0 && wants('walls')) hit = true;
  if (kinds.includes('smallMissile') && wants('smallMissiles')) hit = true;
  if (kinds.includes('ballisticMissile') && wants('ballisticMissiles')) hit = true;
  return hit;
}

export interface GarrisonHitKill {
  count: number;
  requiredKindOf: readonly string[];
  forbiddenKindOf: readonly string[];
}

/** What a collision decided for the projectile. */
export type CollisionOutcome = 'ignore' | 'detonate' | 'consumed';

/**
 * The shared body of `projectileHandleCollision` once the projectile is armed. `ignore`: nothing happens (not touching, or not something the weapon collides with);
 * `consumed`: occupants of a garrisoned building were killed and the projectile is to be destroyed without exploding; `detonate`: explode where it is.
 */
export function judgeCollision(
  world: World, weapon: WeaponDef | null, launcherId: ObjectId | null, projectile: SimObject, other: SimObject, victim: ObjectId | null, hitKill: GarrisonHitKill | undefined,
): CollisionOutcome {
  if (weapon === null) return 'ignore';
  if (other.template.kinds.includes('noCollide') || projectile.template.kinds.includes('noCollide')) return 'ignore';
  if (!geometriesCollide(projectile.pos, projectile.geometry, projectile.yaw, other.pos, other.geometry, other.yaw)) return 'ignore';
  const launcher = launcherId === null ? undefined : world.get(launcherId);
  if (!shouldProjectileCollideWith(world, weapon, launcher, projectile, other, victim)) return 'ignore';
  if (hitKill !== undefined && hitKill.count > 0 && killGarrisoned(world, other, launcherId, hitKill) > 0) return 'consumed';
  return 'detonate';
}

/** The `GarrisonHitKill` block: kill up to `count` occupants of a garrisonable building that match the kind filters; returns how many died. */
function killGarrisoned(world: World, building: SimObject, killer: ObjectId | null, hk: GarrisonHitKill): number {
  const garrison = garrisonOf(building);
  if (garrison === undefined || garrison.count() === 0 || garrison.immuneToClearBuildingAttacks) return 0;
  let killed = 0;
  for (const id of garrison.passengers()) {
    if (killed >= hk.count) break;
    const rider = world.get(id);
    if (rider === undefined || hasStatus(rider.status, 'destroyed')) continue;
    const body = bodyOf(rider);
    if (body !== undefined && body.health <= 0) continue;
    const kinds = rider.template.kinds;
    if (!hk.requiredKindOf.every((k) => kinds.includes(k))) continue;
    if (hk.forbiddenKindOf.some((k) => kinds.includes(k))) continue;
    if (garrisonSurviveOf(rider)?.clearImmune() === true) continue; // FI-6c-2 Hard Cover
    if (body === undefined) continue;
    body.kill(killer);
    killed++;
  }
  return killed;
}

/** "Mark ourself as no collisions (since we might still exist in slow death mode)": a projectile that has hit something takes no further part in the pass. */
export function stopColliding(projectile: SimObject): void {
  setStatus(projectile.status, 'noCollisions');
}
