# Component: `physics` (`docs/components/physics.md`)

**Owner:** WP-B · **Status:** partial (forces, friction, gravity, ground contact; no bounce, stun, shock, falling damage, collision force) · **Phase:** physics
**Zero Hour module:** `PhysicsBehavior` (`GameLogic/Object/Update/PhysicsUpdate.cpp`: `update` 627-924, `applyFrictionalForces` 451-501, `applyForce` 322, `applyMotiveForce` 419, `scrubVelocity2D` 1036, `getForwardSpeed2D` 963) · **Plan:** `docs/plans/milestone-4.md` section 6.2

## What it does

Gives an object velocity, mass and friction. Locomotors drive objects by applying forces; physics integrates them once per tick. Fills `obj.slots.physics` (`PhysicsImpl`, a superset of the contract's `PhysicsSlot`).

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `mass` | 1 | divides forces; default 1 |
| `forwardFrictionPerTick` | per tick | default 0.15; the ruleset's `forwardFrictionPerSec` divided by 30 by `compileContent`, which renames the key |
| `lateralFrictionPerTick` | per tick | default 0.15 |
| `zFrictionPerTick` | per tick | default 0.8 (kept, unused: EA's update does not use it) |
| `aerodynamicFrictionPerTick` | per tick | default 0 |

Friction is clamped to [0.01, 0.99] (aerodynamic [0, 0.99]) after adding the locomotor's `extra2DFriction`. Gravity is `world.gameData.gravity`.

## State (hashed in this order)

`velocity` x, y, z; `accel` x, y, z; the tick until which the object counts as driven; extra friction; a flag byte (airborne friction allowed, stick to ground, may fall, ran once); turning (`i32`).

## Behaviour

- **R1 Order.** Physics runs in phase `physics`, before the AI phase: a force applied in tick N moves the object in tick N + 1.
- **R2 Gravity.** `accel.z += gravity`.
- **R3 Friction.** On the ground (or airborne with `Apply2DFrictionWhenAirborne`): lateral friction removes `lateralFriction` of the sideways velocity per tick; forward friction removes `forwardFriction` of the forward velocity only while the object is not driven. In the air: `accel -= velocity * aerodynamicFriction`.
- **R4 Driven.** `applyMotiveForce` accepts the force and marks the object driven for 10 ticks (`MOTIVE_FRAMES = 30 / 3`). While driven, an outside `applyForce` keeps only its sideways part.
- **R5 Integrate.** `velocity += accel`; components under 0.001 become 0; position adds the velocity, except x and y while the `braking` status is set (the locomotor places the object itself).
- **R6 Ground.** Below the terrain: the excess is added to the Z velocity (capped at 0) and the object is put on the ground. `stickToGround` objects above it are put back.
- **R7 Airborne.** Higher than `9 x |gravity|` above the terrain (EA `isSignificantlyAboveTerrain`: it takes more than 3 ticks to land).
- **R8 Sleep.** At rest on the ground and not driven, the component sleeps forever; forces wake it.
- **R9 Forward speed (EA quirk, kept).** `forwardSpeed2D = sign(dot) * sqrt((vx dx)^2 + (vy dy)^2)` with `(dx, dy)` the heading: it multiplies component by component instead of projecting, so at 45 degrees it reads 0.707 of the true speed and locomotors accelerate until it reads their target. Verified in source at `PhysicsUpdate.cpp:963-981`. The effect is that diagonal travel of a driven unit is up to 1.41 times faster than axis-aligned travel. If solar.io wants true speed instead, `forwardSpeed2D` in `move/physics.ts` is the one place.

## Interactions

`obj.slots.physics`; the `braking` status; reads `world.services.terrain`; woken by `world.wake`. No events, no model conditions.

## Vectors

`tests/vectors/kinematics.json` read by `tests/path/vectors.test.ts`; worked in `tests/move/kinematics.test.ts`.

| Vector | Pins | Fails when |
|---|---|---|
| fall from 10: `z_1 = 9.928889`, lands on tick 17 | R2, R5, R6 | gravity or the ground clamp changes |
| speed 3 coasting: 2.55, 4.7175, 13.6531 after 1, 2, 10 ticks | R3 forward friction | the coefficient or its clamp changes |
| sideways 2 loses 15% per tick while driven | R3, R4 | forward friction applied while driven |
| 45 degrees reads 1.4142 of 2 | R9 | the projection is "fixed" |

## Not covered

Bounce, stun, shock waves, yaw/pitch/roll rates, collision forces and overlap, falling damage, `KillWhenRestingOnGround`.
