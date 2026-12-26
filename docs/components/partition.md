# Component: partition (`docs/components/partition.md`)

**Owner:** WP-A · **Status:** ported · **Phase:** step 4 of the tick
**Zero Hour module:** `PartitionManager` (`GameLogic/Object/PartitionManager.cpp:770-956` distance procs) and `GeometryInfo::calcBoundingStuff` (`Common/System/Geometry.cpp:492`) · **Plan:** `docs/plans/milestone-4.md` sections 3.5, 5.6

## What it does

The spatial index every "who is near" question goes through: auto-acquire, guard scans, radius damage, goal claiming. It answers
`inRange(point, radius, measure)` with the objects within range, nearest first, ties by id, so every consumer sees the same order.

## Configuration

`gameData.partitionCellSize` (stock 40 world units).

## State

A uniform grid over the map's full extent; each cell holds object ids sorted ascending; a record of each object's cell; the largest
bounding radius seen. Not hashed: it is derived from object positions, which are.

## Behaviour

- **R1 Geometry.** Bounding circle radius: sphere and cylinder `majorRadius`; box `sqrt(major^2 + minor^2)` (Crusader 15 x 10 gives 18.03). Bounding sphere radius: sphere
  `major`; cylinder `max(height / 2, major)`; box `sqrt(major^2 + minor^2 + (height / 2)^2)`. Centre height above the position: 0 for a sphere, `height / 2` otherwise.
- **R2 Measures.** `center2d`, `center3d`; `boundingCircle2d` = 2D centre distance minus both circle radii; `boundingSphere3d` = 3D distance between geometry centres minus both sphere radii. Boundary distances never go below 0. A missing geometry counts as a point.
- **R3 Range test.** An object is in range when its measured distance is **strictly less** than the radius (EA `distSqr < maxDistSqr`); a radius <= 0 matches nothing. Weapon range tests (WP-C) use their own inclusive comparison.
- **R4 Order.** Results sort by (distance squared, id).
- **R5 Buckets.** Objects bucket on `insert`/`update` (create, teleport) and re-bucket in `step` (tick step 4, ascending id). Queries search the covering cells plus a margin of `radius + largest object radius + one cell`, so an object that has crossed a cell boundary since the last `step` is still found.
- **R6** `visibleTo(player, obj)` is always true in M4 (reserved for M6 shroud).

## Interactions

Created by the world from `gameData.partitionCellSize` unless `SimConfig.services.partition` is given. Consumed by WP-C targeting and radius damage, the guard state, and WP-B goal cells.

## Vectors

`tests/spatial/partition.test.ts`: hand-computed radii (a 15 x 8 box has circle radius exactly 17), distance cases (197 apart minus radii 17 and 30 is 150), a sorted-with-ties query, the strict radius edge, a mover found before and after `step`, removal, and a brute-force equivalence run (300 random objects, four measures, moving objects, stale buckets).

| Vector | Pins | Fails when |
|---|---|---|
| box radius 17, distance 150 | R1, R2 | the radius formulas or the subtraction change |
| sorted ids with a tie at distance 20 | R4 | ties are not broken by id |
| edge object exactly at the radius is excluded | R3 | the comparison becomes <= |
| brute-force equivalence | R5 | an object is missed or misordered |

## Not covered

Shroud, vision and stealth filters (M6); polygon trigger areas.

## The collide pass (Milestone 5)

`Partition.step(collide?)` also runs the collide pass for the objects that moved: see `docs/components/collide.md` (decision M5-D10). The partition detects movers by comparing each tracked
object's position with where it was at the end of the previous step, and finds overlaps with `inRange(..., 'boundingCircle2d')`; the world supplies the eligibility rules and dispatches `Component.onCollide`.
`tests/core/collide.test.ts` covers it.
