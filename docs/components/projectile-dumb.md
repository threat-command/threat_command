# `dumbProjectile`

**Owner:** WP-C · **Status:** partial (tumbling and scale-weapon-speed are not ported) · **Phase:** normal
**Zero Hour module:** DumbProjectileBehavior (`DumbProjectileBehavior.cpp:407` calcFlightPath, `:581` update, `:533` detonate), BezierSegment.cpp · **Plan:** 6.2
Code: `combat/projectiles/dumb.ts`

## What it does
A shell that flies a cubic Bezier arc from the firer to its aim point and detonates there, doing the weapon's blast. Fills `obj.slots.projectile`.

## Configuration
`maxLifespanMs` (10000), `firstHeight`, `secondHeight`, `firstPercentIndent`, `secondPercentIndent` (percent), `detonateCallsKill`, `flightPathAdjustDistPerSecond`, `garrisonHitKill` (`count`, `requiredKindOf`, `forbiddenKindOf`; the flash-bang).

## Behaviour
- P1 Control points: P0 start, P3 end; P1/P2 lie `percentIndent` of the way along start->end in x,y; z = `max(highest terrain along the line, start.z, end.z) + height`.
- P2 Segments `N = ceil(approxLength / speed)` (`approxLength`: (chord + polygon)/2, splitting at t=0.5 until the two differ by <= 1); path points at t = i/(N-1).
- P3 Each tick sets the position to the next point; after the last point the next tick detonates. Flight = N + 1 ticks.
- P4 Tracking: the aim point moves toward the victim's centre by at most `adjust/30` per tick; the path is recomputed with the same N.
- P5 Lifespan reached: detonates where it is.
- P6 Detonation: radius damage at its position attributed to the launcher, bonus conditions as at launch; the projectile is destroyed (or killed through its body with death type `detonated` when `detonateCallsKill`).
- P7 Collision (EA `DumbProjectileBehavior::projectileHandleCollision` 467, `WeaponTemplate::shouldProjectileCollideWith` Weapon.cpp:666; `combat/projectileCollide.ts`). The collide pass (collide.md R6) hands the shell each object it touches, and the shell asks, in EA's order:
  1. the intended victim (the object the shot was aimed at, none for a scattered or ground shot): always;
  2. never the launcher, never the object the launcher is inside;
  3. a `FLAME` or `PARTICLE_BEAM` weapon skips anything already `burned`;
  4. a parked aircraft's own airfield (`FS_AIRFIELD` that holds the victim's reserved space) is skipped; a jet that is "sneaky" (`getSneakyTargetingOffset`) is skipped;
  5. then the weapon's `ProjectileCollidesWith` mask (default `STRUCTURES`) against what the object is: its relationship to the projectile's owner (`ALLIES`, `ENEMIES`), a structure of the firer's own (`CONTROLLED_STRUCTURES`) or any other (`STRUCTURES`), `SHRUBBERY`, `PROJECTILES` (a `projectile` kind), `WALLS` (a template with a fence width), `SMALL_MISSILES`, `BALLISTIC_MISSILES`: collide when any one required flag is in the mask.
  A shell that does collide first tries `GarrisonHitKill`: a garrisonable building that holds occupants (and does not shrug off clearing) loses up to `count` occupants that match the kind filters and the shell is destroyed without exploding; else it detonates where it is (`detonate`, P6) and is marked `noCollisions`. Ground contact is not a collision here: the shell's path ends in P3.

## Vectors
`projectile.test.ts` (hand computed): control points for 100->300 at z 5 are (200,100,15), (280,100,15); midpoint z 12.5; 180-unit shot at 400/s lands 15 ticks after firing; tracking 100/s hits a unit driving away at 3/tick.
| Vector | Pins | Fails when |
|---|---|---|
| lands 15 ticks after the shot | P2, P3 | segment count or off-by-one |
| tracking test | P4 | tracking removed |
| `projectileCollide.test.ts` (one case per mask flag, the shape and height tests, the rules before the mask, the garrison kill) | P7 | any rule removed (the mutations that fail it are in the test file's header) |

## Not covered
Tumbling, scale-weapon-speed, the bridge-layer detonation.
