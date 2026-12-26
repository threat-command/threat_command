# Component: `wings` locomotor (`docs/components/wings.md`)

**Owner:** WP-B · **Status:** ported (roll and pitch are presentation: they are computed by `aircraftPose`, the sim object keeps yaw only) · **Phase:** normal (`locomotion`)
**Zero Hour module:** `Locomotor` wings branch (`Locomotor.cpp`: `moveTowardsPositionWings` 1845, `maintainCurrentPositionWings` 2512, `validate` 388-398, per-instance caps `setMaxLift`/`setMaxSpeed`/`setMaxTurnRate`/`setMaxBraking`, ultra-accurate mode and `preciseZ`) · **Plan:** `docs/plans/milestone-6.md` section 7.2

## What it does

A jet never stops: it has a positive minimum speed, it flies at a goal like any air unit, and when it has nothing to fly at it circles the place it was told to hold. The same locomotor carries a jet through take-off and landing by way of per-instance caps and two precision flags that `ai/jet` sets and clears.

## Configuration (`gen.rules/1` native `locomotor` fields)

| Field | Unit | Meaning |
|---|---|---|
| `appearance: 'wings'` | | selects this behaviour |
| `minSpeed`, `minTurnSpeed` | per tick | speed floor; below `minTurnSpeed` the aircraft cannot turn |
| `circlingRadius` | world units | radius of the hold circle; 0 = the minimum turn radius; negative = circle the other way |
| `lift`, `speed`, `acceleration`, `braking`, `turnRate` | as for every air locomotor | |
| `apply2DFrictionWhenAirborne` | bool | the ground friction keeps a banking aircraft on its heading (every Zero Hour air locomotor has it) |

## State

The caps are per instance and only hashed when set (a world that never caps a locomotor hashes as before): `liftOverride`, `speedOverride`, `turnRateOverride`, `brakingOverride` (`null` = no cap, `f64` otherwise); `preciseZ` and `ultraAccurate` flags (existing); the circling goal is recomputed every tick and not stored.

## Behaviour

- **R1 minimum speed repair.** A wings template with `minSpeed <= 0` is repaired to 0.01 per tick on creation (EA `validate`), so the jet never hovers.
- **R2 flying at a goal** is `moveTowardsPositionOther`: turn toward the goal, accelerate to the desired speed, never slower than the minimum speed (the slow-down floor is `minSpeed`, not zero).
- **R3 holding a position is a circle.** `circlingGoal`: the aircraft aims at `held + radius x (cos, sin)(bearing + (pi - pi/8))` where the bearing is from the aircraft to the held spot (its own heading when exactly over it); a negative radius mirrors the aim angle. Radius 0 uses the minimum turn radius.
- **R4 caps.** `setMaxLift/Speed/TurnRate/Braking(value | null)`; each limit is `min(template, cap)`, `null` means no cap. Take-off ramps `setMaxLift` from 0 to the template by the square of the share of the runway covered; a jet that is falling sets lift to `-gravity x (1 - FallHowFast)` and the turn rate to 0.
- **R5 ultra-accurate** adds friction (+0.5), doubles the turn rate and lets lift go negative; **precise Z** follows the goal's z exactly. Both are set for the length of a take-off or landing.
- **R6 pose.** `aircraftPose(turning, speed, minTurnSpeed, vz)`: roll is `-turning x 0.61 x min(1, speed/minTurnSpeed)` (left turn banks left, negative), pitch is `atan2(vz, speed)`.
- **R7 a flight that ends in a hover goal** (a move order given to a jet) circles; a helicopter hovers (R3 applies to wings only).

## Interactions

Reads and writes `obj.slots.locomotion` / `physics`. `ai/jet` drives the caps and flags. `combat/death/slowDeath.ts` caps lift and turn rate.

## Vectors

`packages/sim/tests/vectors/wings.json` (typed from `Locomotor.cpp 2512-2548`, `388-398`), read by `tests/move/wings.test.ts`.

| Vector | Pins | Fails when |
|---|---|---|
| `circlingGoal` (5) | R3: bearing, radius, mirrored sign, radius 0, directly over the spot | the aim angle or the sign is wrong |
| `pose` | R6 | bank sign or proportion changes |
| test "its speed never falls below ..." | R1, R2 | **mutation 18**: the wings branch is removed so a jet hovers |
| test "a flight that ends in a hover goal ..." | R3, R7 | **mutation 18** |

## Not covered

Roll and pitch are not in the snapshot (a client derives them from two frames). Carrier decks. `thrust` appearance (missiles keep their own mover).
