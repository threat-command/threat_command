// Owner: projectile collision (Milestone 6b follow-up). The exact geometry test behind the collide pass: EA `PartitionData::collidesWith` (PartitionManager.cpp:1959) and the
// nine shape pairs it dispatches to (`collideTest_*` 694-766, `z_collideTest_*` 592-690, `xy_collideTest_*` 466-585). The pass itself only finds pairs whose 2D bounding circles overlap
// (decision M5-D10); a projectile asks this before it detonates, because a shell over a tank's roof or under a bridge overlaps in 2D without touching. Only the yes/no is ported:
// EA also fills in a contact point and normal, which only the physics collision response uses (and that is not ported).
// Positions are the bottom centre of a cylinder or box and the centre of a sphere (`zDeltaToCenter`). Spec: docs/components/collide.md R6.

import type { Geometry, Vec3 } from '../contracts';
import { cos, sin } from '../math/dmath';

interface Info {
  x: number;
  y: number;
  z: number;
  sphere: boolean;
  major: number;
  minor: number;
  height: number;
  angle: number;
}

const infoOf = (p: Vec3, g: Geometry, angle: number): Info => ({
  // EA gives a sphere or cylinder a minor radius equal to its major one
  x: p.x, y: p.y, z: p.z, sphere: g.shape === 'sphere', major: g.majorRadius, minor: g.shape === 'box' ? g.minorRadius : g.majorRadius, height: g.height, angle,
});

/** EA `getMaxHeightAbovePosition`: a sphere reaches its radius above its centre, anything else its height above its base. */
const above = (i: Info): number => (i.sphere ? i.major : i.height);
/** EA `getMaxHeightBelowPosition`: only a sphere reaches below its position. */
const below = (i: Info): number => (i.sphere ? i.major : 0);

type XyProc = (a: Info, b: Info) => boolean;

const sqr = (v: number): number => v * v;

/** `rectToFourPoints`: the corners of a's footprint rotated by its angle (z ignored). */
function corners(a: Info): Array<[number, number]> {
  const c = cos(a.angle);
  const s = sin(a.angle);
  const exc = a.major * c;
  const eyc = a.minor * c;
  const exs = a.major * s;
  const eys = a.minor * s;
  return [
    [a.x - exc - eys, a.y + eyc - exs],
    [a.x + exc - eys, a.y + eyc + exs],
    [a.x - exc + eys, a.y - eyc - exs],
    [a.x + exc + eys, a.y - eyc + exs],
  ];
}

/** `testRotatedPointsAgainstRect`: does any of the four points lie inside the rectangle a (a sphere counts as a square of its radius)? */
function anyInside(pts: ReadonlyArray<[number, number]>, a: Info): boolean {
  const major = a.major;
  const minor = a.sphere ? a.major : a.minor;
  const c = cos(-a.angle);
  const s = sin(-a.angle);
  for (const [px, py] of pts) {
    const dx = px - a.x;
    const dy = py - a.y;
    const nx = Math.abs(dx * c - dy * s);
    const ny = Math.abs(dx * s + dy * c);
    if (nx <= major && ny <= minor) return true;
  }
  return false;
}

/** `xy_collideTest_Rect_Rect`: a corner of either lies inside the other. */
const rectRect: XyProc = (a, b) => anyInside(corners(a), b) || anyInside(corners(b), a);

/** `xy_collideTest_Circle_Circle`. */
const circleCircle: XyProc = (a, b) => sqr(b.x - a.x) + sqr(b.y - a.y) <= sqr(a.major + b.major);

/** `xy_collideTest_Rect_Circle`: the circle is tested as a square of its radius, at its own angle (EA's "better than the other one" shortcut). */
const rectCircle: XyProc = (a, b) => rectRect(a, { ...b, minor: b.major });
const circleRect: XyProc = (a, b) => rectCircle(b, a);

/** `z_collideTest_Sphere_Nonsphere`: the sphere's centre inside the other's z-span tests the footprints; above or below it, the slice of the sphere at that face does. */
function zSphereNonsphere(xy: XyProc, a: Info, b: Info): boolean {
  const bTop = b.z + above(b);
  if (a.z >= b.z && a.z <= bTop) return xy(a, b);
  if (a.z < b.z && a.z + a.major >= b.z) {
    return xy({ ...a, z: b.z, major: Math.sqrt(sqr(a.major) - sqr(b.z - a.z)) }, b);
  }
  if (a.z > bTop && a.z - a.major <= bTop) {
    return xy({ ...a, z: bTop, major: Math.sqrt(sqr(a.major) - sqr(a.z - bTop)) }, b);
  }
  return false;
}

/** `z_collideTest_Nonsphere_Nonsphere`: the z overlap was established by the caller; a footprint within the smaller radius is a hit without the shape test. */
function zNonsphereNonsphere(xy: XyProc, a: Info, b: Info): boolean {
  const dSqr = sqr(a.x - b.x) + sqr(a.y - b.y);
  const minRadius = Math.min(a.major, a.minor, b.major, b.minor);
  return sqr(minRadius) > dSqr || xy(a, b);
}

/**
 * EA `PartitionData::collidesWith`, yes or no: the z spans overlap (inclusive), then the pair of shapes decides. `angle` is the object's orientation (its yaw).
 * A sphere against a sphere is a 3D distance test; every other pair takes the footprint test of its shapes.
 */
export function geometriesCollide(posA: Vec3, geomA: Geometry, angleA: number, posB: Vec3, geomB: Geometry, angleB: number): boolean {
  const a = infoOf(posA, geomA, angleA);
  const b = infoOf(posB, geomB, angleB);
  if (!(a.z + above(a) >= b.z - below(b) && a.z - below(a) <= b.z + above(b))) return false;
  if (a.sphere) {
    if (b.sphere) return sqr(b.x - a.x) + sqr(b.y - a.y) + sqr(b.z - a.z) <= sqr(a.major + b.major);
    return zSphereNonsphere(geomB.shape === 'box' ? circleRect : circleCircle, a, b);
  }
  if (b.sphere) return zSphereNonsphere(geomA.shape === 'box' ? circleRect : circleCircle, b, a);
  const xy: XyProc = geomA.shape === 'box' ? (geomB.shape === 'box' ? rectRect : rectCircle) : (geomB.shape === 'box' ? circleRect : circleCircle);
  return zNonsphereNonsphere(xy, a, b);
}
