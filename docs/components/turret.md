# Turret (`turrets` component)

**Owner:** WP-C · **Status:** partial (sweep, idle scan, linked turrets, ground-unit pitch not ported) · **Phase:** normal
**Zero Hour source:** `TurretAI.cpp` friend_turnTowardsAngle 392, TurretAIAimTurretState 968, Recenter 1226 · **Plan:** 6.2
Code: `combat/turret.ts`, `combat/trig.ts`

## What it does
Turns a turret (and optionally its barrel pitch) toward a target at a fixed rate, reports when aligned, and returns it to its natural angle when idle. `obj.slots.turrets`.

## Configuration
Per turret: `slot main|alt`, `turnRateDegPerSec`, `pitchRateDegPerSec`, `allowsPitch`, `naturalYawDeg`, `naturalPitchDeg`, `firePitchDeg`, `minPitchDeg`, `controlledSlots[]`, `recenterMs` (2000).

## State (hashed)
Per turret: yaw, pitch, last aim tick.

## Behaviour
- U1 Angle is relative to the body: `rel = normalize(atan2(dy, dx) - yaw)`.
- U2 Per aim call: step at most one turn rate (`deg/s * pi/180/30` per tick); closer than one step: snap (and clear `turretRotate`); otherwise set `turretRotate`. Aligned when `|yaw - desired| <= 0.035`.
- U3 Pitch (when allowed): desired = `firePitch` if > 0, else `asin(vz/len)` with `vz = target.z - obj.z - height/2`, clamped at `minPitch`; same stepping rule.
- U4 No aim call for `recenterTicks`: turns back to the natural angle at half speed (threshold 0).
- U5 `aimFor(slot)` aims only the turret that controls the slot; a slot without a turret reports aligned.

## Firing on the move (2050 only)
A 2050 unit on a plain move whose weapon on an enemy sits on a turret (`controls(slot)`) aims that turret and fires while the hull follows its path (`ai/states/moveFire.ts`, decisions.md "2050 units fight back", rule F). Only `aimFor` is used; the hull is never faced at the target, so a slot the turret does not control is never fired from a move. Pick rate: the unit's mood check rate, through `Targeting.findRanked`. A weapon fused to the hull does nothing new.

## Interactions
Used by `attackStep`. Sets `turretRotate`. Angles come from `combat/trig.ts` (sin/cos/atan2/asin from + - * / sqrt only, stop-gap until `math/dmath`).

## Vectors
`turret.test.ts`: 90 degrees at 180 deg/s aligns on exactly the 15th call; short-way wrap (+20 not -340); recenter after 60 ticks then pi/60 per tick.
| Vector | Pins | Fails when |
|---|---|---|
| aligned on 15th call | U2 rate and snap | rate or threshold changes |
| `Math.sin` in turret.ts | purity | mutation 1 (purity test) |

## Not covered
Sweep fire, idle scan, `FiresWhileTurning`, linked turrets, ground-unit pitch adjustment.
