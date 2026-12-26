// Owner: 2050. A standing wall stops an instant-hit shot (docs/components/wall-block.md).
//
// Most 2050 weapons have no projectile object (`def.projectile === null`): `fireAt` (combat/weaponSet.ts) deals their damage straight to the victim after distance / speed ticks, and the collide
// pass that makes a flying projectile explode on a structure in its way (combat/projectileCollide.ts) never sees them. So a tank shot straight through the Vigil's Projector wall. Here the
// shot is given the same answer a projectile gets: when the straight line from the firer's centre to the aim point crosses the volume of a standing `defensiveWall`, the shot ends on the wall,
// where the line enters it, and the wall takes the hit like any other (armour, friendly fire, the rest of the damage path).
//
// The side rule is the projectile's (`shouldProjectileCollideWith`, same mask): a structure the weapon collides with is stopped by, and an own-side one is passed unless the mask lists
// `controlledStructures`. Height is the projectile's too: the wall is a volume (its base to its height above it), so the line has to be inside that height where it crosses the footprint;
// a shot from or at an aircraft passes over a 20-high wall unless it comes down within it. A wall that carries `hardLight` (the Hardline) keeps its own, narrower rule (combat/hardLight.ts)
// and is skipped here. Unfinished, dead, noCollide walls and a wall the firer stands inside stop nothing; the victim is never its own blocker.
// Only 2050 weapons ask (the id prefix, as `ai/retaliate.ts` does), so Zero Hour and the test-native rules never reach the scan. No state and no random draw: the line is read from the world
// at the moment of the shot.

import type { SimObject, Vec3, WeaponDef, World } from '../contracts';
import { hasStatus } from '../core/status';
import { cos, sin } from '../math/dmath';
import { collideMaskOf } from './projectileCollide';

/** The widest footprint of any wall (a Hardline or Vigil wall is 30 each side of its centre): how far past the line's reach a wall's centre may sit and still cross it. */
const WALL_REACH = 40;

const standing = (o: SimObject): boolean => !hasStatus(o.status, 'destroyed') && !hasStatus(o.status, 'dying') && !hasStatus(o.status, 'underConstruction') && (o.slots.body?.health ?? 0) > 0;

/** Does the wall stop a shot of `weapon` from `shooter` (the projectile's side rule)? */
function collidesWith(weapon: WeaponDef, shooter: SimObject, wall: SimObject): boolean {
  if (wall.template.kinds.includes('noCollide')) return false;
  if (wall.components.some((c) => c.type === 'hardLight')) return false;
  const mask = collideMaskOf(weapon);
  return wall.owner === shooter.owner ? mask.includes('controlledStructures') : mask.includes('structures');
}

/**
 * Where the segment `a` to `b` first enters the volume of `wall`, as a fraction of the way from `a` (0 to 1), or null when it never does or `a` is already inside. The footprint is the
 * wall's box (`majorRadius` along its facing, `minorRadius` across) or, for a cylinder, a circle of its `majorRadius`; the height runs from the wall's base up by its `height`.
 */
export function entryFraction(wall: SimObject, a: Vec3, b: Vec3): number | null {
  const g = wall.template.geometry;
  const c = cos(wall.yaw);
  const s = sin(wall.yaw);
  const ax = a.x - wall.pos.x;
  const ay = a.y - wall.pos.y;
  const bx = b.x - wall.pos.x;
  const by = b.y - wall.pos.y;
  const x0 = ax * c + ay * s;
  const y0 = -ax * s + ay * c;
  const dx = (bx * c + by * s) - x0;
  const dy = (-bx * s + by * c) - y0;
  const z0 = a.z - wall.pos.z;
  const dz = b.z - a.z;
  const top = g.height;
  let lo = 0;
  let hi = 1;
  const clip = (p: number, d: number, min: number, max: number): boolean => {
    if (d === 0) return p >= min && p <= max;
    let t0 = (min - p) / d;
    let t1 = (max - p) / d;
    if (t0 > t1) [t0, t1] = [t1, t0];
    if (t0 > lo) lo = t0;
    if (t1 < hi) hi = t1;
    return lo <= hi;
  };
  if (g.shape === 'box') {
    if (!clip(x0, dx, -g.majorRadius, g.majorRadius) || !clip(y0, dy, -g.minorRadius, g.minorRadius)) return null;
  } else {
    const r = g.majorRadius;
    const qa = dx * dx + dy * dy;
    const qc = x0 * x0 + y0 * y0 - r * r;
    if (qa === 0) {
      if (qc > 0) return null;
    } else {
      const qb = x0 * dx + y0 * dy;
      const disc = qb * qb - qa * qc;
      if (disc < 0) return null;
      const root = Math.sqrt(disc);
      lo = Math.max(lo, (-qb - root) / qa);
      hi = Math.min(hi, (-qb + root) / qa);
      if (lo > hi) return null;
    }
  }
  if (!clip(z0, dz, 0, top)) return null;
  if (lo <= 0) return null; // the line starts inside the wall: its firer stands in it, and a wall the firer is in stops nothing
  return lo;
}

export interface WallHit {
  wall: SimObject;
  /** Where the shot ends: on the wall's surface, where the line enters it. */
  at: Vec3;
}

/**
 * The standing wall that ends an instant shot of `weapon` fired by `shooter` from `from` at `to`, or null: the nearest one along the line, ties to the lower id. `victimId` is never a blocker.
 * Asked only for a 2050 weapon without a projectile object.
 */
export function wallInTheWay(world: World, weapon: WeaponDef, shooter: SimObject, from: Vec3, to: Vec3, victimId: number | null): WallHit | null {
  if (weapon.projectile !== null || !weapon.id.startsWith('u2050.')) return null;
  const mid: Vec3 = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, z: 0 };
  const half = Math.sqrt((to.x - from.x) * (to.x - from.x) + (to.y - from.y) * (to.y - from.y)) / 2;
  const near = world.services.partition.inRange(mid, half + WALL_REACH, 'center2d', (o) => o.template.kinds.includes('defensiveWall'));
  let best: SimObject | null = null;
  let bestAt = 2;
  for (const wall of near) {
    if (wall.id === victimId || wall === shooter || !standing(wall) || !collidesWith(weapon, shooter, wall)) continue;
    const at = entryFraction(wall, from, to);
    if (at === null) continue;
    if (best === null || at < bestAt || (at === bestAt && wall.id < best.id)) { best = wall; bestAt = at; }
  }
  if (best === null) return null;
  return { wall: best, at: { x: from.x + (to.x - from.x) * bestAt, y: from.y + (to.y - from.y) * bestAt, z: from.z + (to.z - from.z) * bestAt } };
}
