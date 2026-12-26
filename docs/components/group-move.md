# Component: group move (`docs/components/group-move.md`)

**Owner:** WP-B · **Status:** partial (individual destinations only) · **Phase:** command time
**Zero Hour module:** `AIGroup::groupMoveToPosition` and `computeIndividualDestination` (`GameLogic/AI/AIGroup.cpp:480-517, 1552-1753`) · **Plan:** `docs/plans/milestone-4.md` section 7.6

## What it does

When several units get one move order, each gets its own destination around the clicked point so they spread instead of stacking. `planGroupDestinations(pathfinder, units, goal)` (`path/groupDest.ts`) assigns and claims the destinations and returns them; the command handler (`ai/group.ts`, WP-A) then gives each unit a `move` to its own destination.

## Rules

- **R1** Members are ordered nearest to the goal first, ties by id; each releases its old goal.
- **R2** The group centre is the position of the first (nearest) member.
- **R3** Each member's offset from the centre is capped at 6 bounding radii (`GROUP_OFFSET_RADII`) and added to the goal.
- **R4** The offset point is adjusted outward in EA's spiral to a cell whose whole footprint is free of other goals, then tightened toward the goal along the line (the last valid cell on it) and rejected if the route to it is much longer than the straight distance (`1.4 * (|dx| + |dy|) < path cost`, a bounded A* of 500 cells); the cell is claimed.
- **R5** The nearest member (offset 0) gets the goal cell, moved at most one cell by EA's tighten step, which walks one cell past a zero-length line (verified: `iterateCellsAlongLine` with equal ends takes one extra y step).

Disjoint claimed footprints are what keep the group from piling onto one cell: with 3x3 tank footprints, centres are at least 30 apart (Chebyshev).

## Vectors

`tests/move/chokepoint.test.ts` (8 tanks, 30 apart, nearest takes the goal), `tests/path/pathfinder.test.ts` (spiral: second claimant `(+30, -20)`). Mutation 12 (goals not claimed) fails both and the chokepoint spread checks.

## Not covered

Formations (keeping relative offsets en route), `tighten`, scatter, waypoint queues, EA's convoy columns for large vehicle groups (`friend_moveVehicleToPos`, `friend_computeGroundPath`), the shared group ground path of diameter 6 (the plan lists the shared path as an optional hint).
