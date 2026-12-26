# Kernel: the collide pass (`docs/components/collide.md`)

**Owner:** orchestrator (phase 0 of Milestone 5); R6 projectile collision added after Milestone 6b · **Status:** ported (dispatch, the exact shape test and projectile collision; the physical response is not) · **Phase:** kernel (`spatial/partition.ts`, `core/world.ts`)
**Zero Hour source:** `PartitionManager.cpp:2470-2520, 2721+` (`CollideModule` dispatch), `PartitionData::collidesWith` 1959 and the shape tests 466-766 (R6) · **Plan:** `docs/plans/milestone-5.md` 3.8, 5.1; decision M5-D10

## What it does

After the partition re-buckets objects (scheduler step 4), every object that moved this tick is checked against the 2D bounding circles it overlaps. For each
overlapping pair, `Component.onCollide(ctx, other)` is called on both sides, the mover's first. Crates, auto-collect pickups and the repair pad use it (WP-C, WP-B).
Physical collision response (pushing, crushing, bounce) is not part of it.

## Rules

- **R1 (movers).** An object moved if its position differs from where the partition saw it at the end of the previous step (or at insertion). A mover is dispatched only if it is not
  `immobile`, not `noCollisions`, not contained and not destroyed. The other side may be immobile but not `noCollisions`, contained or destroyed.
- **R2 (overlap).** Two circles overlap when the distance of the centres is strictly less than the sum of the 2D bounding-circle radii (box: `sqrt(major^2 + minor^2)`, else the major radius).
- **R3 (order).** Movers in ascending id; for each, the objects it overlaps in ascending id. A pair in which both moved is dispatched once, from the lower id.
- **R4 (sides).** `onCollide` is called on every component of the mover that has one (module order), then, unless an object was destroyed meanwhile, on the other object's components. A pair is
  dispatched only if one of the two has an `onCollide` component. While no live object has one, the pass is skipped altogether, so M4 scenarios cost nothing.
- **R5 (state).** The pass has no state of its own beyond the last positions, which are derived from the objects (not hashed).
- **R6 (projectiles; `spatial/collide3d.ts`, `combat/projectileCollide.ts`).** Dumb projectiles and missiles carry an `onCollide`, so a flying shell is dispatched like any mover. The circle test only finds candidates: the projectile then asks EA's exact test (`PartitionData::collidesWith`), yes or no. Objects with the `noCollide` kind never collide. The z spans (`position.z - below` .. `position.z + above`; a sphere reaches its radius both ways, a cylinder or box its height up) must overlap, inclusive. Then by shape: sphere/sphere is a 3D distance `<= sum of radii`; a sphere against a cylinder or box tests the footprint in the sphere's z-span, or the slice of the sphere at the other's top or bottom face; two cylinders/boxes test footprints (circle/circle, circle as a square of its radius against a rotated rect, rect/rect by corners), with a preflight that a distance below the smallest of the four radii is a hit. A box is rotated by the object's yaw. The mask and relationship rules (`ProjectileCollidesWith`, EA `shouldProjectileCollideWith`) are in `projectile-dumb.md` P7 and `missile.md` C1. Not ported: the contact point and normal EA also computes (only the physics response, which is not ported, reads them).

## Vectors

`tests/combat/projectileCollide.test.ts` (R6): the shape pairs, a rotated box, the z span and the circle-only miss. `tests/core/collide.test.ts`: apart then overlapping (34 = 17 + 17 exactly is not overlapping, 33 is), both sides with the mover first, one side with a collider, no dispatch without a collide component,
pairs of movers once, ascending id, immobile / noCollisions / contained skipped, stationary objects not dispatched. Mutation 2 of the plan (the second side is skipped): fails the both-sides cases.
