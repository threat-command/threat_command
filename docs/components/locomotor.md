# Component: `locomotor` and `locomotion` (`docs/components/locomotor.md`)

**Owner:** WP-B · **Status:** partial (treads, wheels, legs with the wander weave, climber, hover, other, wings (M6, `wings.md`), rubble surface; the thrust function is ported and tested but no stock object flies through it yet; see `docs/plans/locomotor-coverage.md`) · **Phase:** normal (`locomotion`)
**Zero Hour module:** `Locomotor` (`GameLogic/Object/Locomotor.cpp`: treads 1168, wheels 1282, legs 1618, hover 1887, other 2350, Z behaviour 2220, maintain position 2436), `AIInternalMoveToState` and `AIUpdateInterface::doLocomotor` for the bridge (`AIStates.cpp:1584-1944`, `AIUpdate.cpp:2131-2321`) · **Plan:** `docs/plans/milestone-4.md` sections 6.2, 7.5

## What it does

A *locomotor* (`move/locomotor.ts`) turns "go there at this speed" into forces on the physics body; the *locomotion* component (`move/locomotion.ts`) is the bridge the AI uses: `setGoal`, `clearGoal`, `state`, `faceTowards`, `path` (contract `Locomotion`). It requests a path, follows it, and reports `idle`, `waitingForPath`, `moving`, `arrived`, `blocked` or `unreachable`. Needs `physics` on the same object and `services.{terrain, pathfinder}`.

## Configuration

`LocomotorDef` in sim units (ruleset values converted by `convertLocomotor` for the fixtures, by the content compiler and `locomotorFromContent` for real data): `maxSpeed`, `maxSpeedDamaged`, `minSpeed`, `minTurnSpeed` (per tick); `maxTurnRate` (radians per tick); `acceleration`, `braking`, `lift` (per tick^2); `preferredHeight`, `appearance`, `zAxis`, `surfaces`, `closeEnoughDist` (default 1), `stickToGround`, `allowAirborneMotiveForce`, `extra2DFriction`, `turnPivotOffset`. Damaged values apply from `reallyDamaged` on (`MovementPenaltyDamageState`).

## Kinematics (per appearance)

- **Treads.** Turn toward the goal at most `maxTurnRate` per tick. Speed target `(1 - min(1, |heading error| / 45 deg)) * desired`; within 20 units of the goal with an error over 0.05 it is 60% of the current speed. Stopping distance `(speed / 1.5) * (speed / braking)`; inside it the locomotor sets `braking`, the target falls by `braking` (or half of it) per tick, and the object glides exactly onto the goal at no less than 1/3 unit per tick. Force `= mass * (acceleration or -brakingFactor * braking)`, never more than needed to reach the target.
- **Wheels.** Can only turn while moving: turn per tick is `min(1, speed / minTurnSpeed) * maxTurnRate`; the speed target drops to `minTurnSpeed` while the heading error is over 9 degrees; looks half a second ahead before a hard turn; reverse and three-point turns when `canMoveBackward`; donut timer brakes a circling vehicle.
- **Legs.** Turn first (the speed target falls to 0 at 45 degrees), slow to `minSpeed` near the goal.
- **Hover / other.** Turn and run at the desired speed; stop at `minSpeed`; hover sets the `overWater` condition. The force acts along last tick's heading (EA copies it before turning).
- **Z behaviour** (`move/zBehaviour.ts`): `noZMotiveForce`, `seaLevel`, `fixed*` set Z; `surfaceRelativeHeight`, `absoluteHeight` and `relativeToHighestLayer` (over the highest open bridge deck under the object, else the ground; Milestone 3b) steer Z with a lift force: the acceleration that reaches the target with zero velocity in one tick, limited to the net lift going down and gravity going up, plus gravity, clamped to `[0, lift]`. Surface height is the water surface where there is water.

## Locomotion rules

- **R1** `setGoal` in path mode claims the goal footprint (shifting it if taken), requests a path and goes to `waitingForPath`; `direct` mode, and locomotors that only cross air, build a two-node straight path.
- **R2** A ready path starts `moving`; if it passes through idle allies it asks them to step aside (`moveOutOfTheWay`); the goal is claimed exactly at the path's last node.
- **R3** Each tick: the follow point from `Path::computePointOnPath` (the next node when on the path, the projection when far off); the locomotor drives toward it with the along-path distance as its stopping distance.
- **R4** Arrival when that distance is under `arriveWithin` (`closeEnoughDist` for attack moves and when 0) and the unit is within 4 cells of the last node: state `arrived` (`unreachable` when the path led to the closest reachable cell), the unit slides onto the centre of its goal cell at 2/3 unit per tick and keeps the goal claim, so it is a stationary obstacle for others.
- **R5** A stationary unit in the footprint one cell ahead stops the unit (speed target 0), asks an ally to move once per wait, and after 60 ticks the path is requested again with that unit's cells costed +1000; after 7 ticks of waiting the state is `blocked` and `moving` is cleared.
- **R6 (M4 stand-ins for EA's collision handling).** Of two moving ground units closer than 28, the one with more path left holds back to 70% of the other's speed (a total order by remaining distance, then id, so crowds cannot deadlock); two units closer than 16 are moved apart along their centre line, the yielding one only, and never onto terrain it cannot stand on; a unit whose centre has drifted onto terrain it cannot stand on steers back to the nearest valid cell (a simplified `fixInvalidPosition`).
- **R7** A path that stopped early because the search ran out of cells is requested again from where it ended (at most 3 times).
- **R8** `faceTowards(yaw)` turns in place at the turn rate; the component sleeps when nothing is left to do.

## Interactions

Slots: fills `locomotion`; needs `physics`; reads `body` (damage state) and `ai` of others (`goal()`, `moveOutOfTheWay`). Conditions: `moving`, `overWater`. Status: `braking`, `airborneTarget`. No events.

## Vectors

`tests/vectors/kinematics.json`, `tests/move/kinematics.test.ts`, `tests/move/locomotion.test.ts`.

| Vector | Pins | Fails when |
|---|---|---|
| treads from rest: speeds 0.5, 1 ... 3 and distance 0.25 N (N+1) | acceleration, force cap | acceleration or the clamp changes |
| tank facing east, goal north: no motion for 4 ticks, yaw 0.8, then speed 0.055776 | heading-error slowdown (mutation 13) | the speed target ignores the heading error |
| wheels cannot turn at rest | turn factor | the turn factor is dropped |
| hover first tick: vz = lift + gravity = 0.128889; settles at 100 above the surface at any elevation | lift, surface-relative height (mutation 14) | absolute height is used |
| `faceTowards(pi/2)`: yaw 1.4 after 7 ticks, pi/2 after 8 | turn rate | the clamp changes |
| ally in a one-lane corridor: holds ~30 short, `blocked`, asks to move | R5 | the look-ahead or wait changes |

## Not covered

Missiles (`ai.missile` steers kinematically; the `thrust` function exists in `Locomotor` and is tested, `docs/plans/locomotor-coverage.md`), the choosers of the `freefall`, `wander` and `panic` sets (ParachuteContain, the wander and panic AI states, slaved and mob members: unported), `RiderChangeContain` (the bikes' `sluggish` set), EA's flight-distance arrival for ground hover craft, crushing, tilt and wheel presentation.

Since Milestone 7: the **climber** (`moveClimb`: slope-limited speed, backing down), the **weave** of legs (`wanderWidthFactor`), **minimum-speed turning** (`moveTowardsAngle`), the ultra-accurate **slide into place**, the **rubble** surface (`PATH_CELL_RUBBLE`), `CloseEnoughDist3D` arrival, `Locomotion.setUpgraded` and the pack's `speedLimitZ`.

## Locomotor sets (Milestone 5)

`Locomotion.useSet(name)` switches to the template's named set (`normalUpgraded` for upgrades, `taxiing` for the Chinook on the ground); the goal is kept and an unknown name changes nothing. The active set's name is part of the
locomotion's hash. `tests/move/locomotorSets.test.ts`.
