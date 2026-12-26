# Component: `jetPack` (`docs/components/jet-pack.md`)

**Owner:** Nomad jet pack, piece A · **Status:** ported (2050 engine extension, no Zero Hour module) · **Phase:** normal (runs under every disabled flag)
**Zero Hour module:** none · **Plan:** `docs/plans/NOMAD_JETPACK_2026-11-08.md`

## What it does

The Nomad's rocket pack. A special power with a target point, served by an update module (`addSpecialPowerUpdate`) behind a `power.ability` with `updateModuleStartsAttack`. The unit lifts straight up, flies a straight line to the point at a cruise height above the ground, descends and lands on a free standing spot near the point. The sim registers the factory only for content that configures `jetPack` (`parts/u2050.ts`), so every Zero Hour world keeps its hash.

## Configuration (`@threat-command/packs/sim` `JetPackConfig`)

| Field | Unit | Meaning |
|---|---|---|
| `specialPower` | special power id | the power this module serves (null: serves none) |
| `liftSeconds` | seconds | the straight climb at the launch point |
| `cruiseHeight` | world units | height above the ground below the unit, in the lift and the cruise |
| `cruiseSpeed` | units a second | the cruise's ground speed |
| `climbRate` | units a second | the most the cruise climbs or sinks to follow the ground |
| `descentStart` | world units (2D) | the descent starts this far from the landing spot |
| `descentSeconds` | seconds | from the start of the descent to touchdown |
| `landingSearchRadius` | world units | the landing search runs out to this radius around the target |
| `maxRange` | world units | optional (FI-6b-4): the farthest a target point may be from the unit, 2D. A point beyond it is `invalidTarget` in the power's verdict (`targetVerdict`, which the control bar, the sim and the AI share) and `initiate` refuses it too. Absent: anywhere on the map, as for the Nomad |

Seconds become ticks at 30 a second in the component. The content values are 1, 80, 240, 120, 120, 1, 150, with a reload of 90 s on the power. The Kiln Vesper's Grapple (FI-6b-4) is the same component with 0.4, 50, 600, 300, 40, 0.4, 60, a `maxRange` of 500 and a reload of 20 s (`abilities.json` `grapple`); proof `vesper-grapple.json`. The Fray Skitter's Hop (FI-6c-6) is the same component on a vehicle, with 0.3, 40, 400, 300, 30, 0.4, 60, a `maxRange` of 250 and a reload of 20 s (`abilities.json` `hop`); it lands on a free spot for its own geometry, the locomotor drives it on afterwards, and the "infantry" in R1, R5 and R6 reads "the unit" (anti-air that lists `airborneVehicle` hits it in flight); proof `u2050/units/fray/skitter-hop.json` (`tools/content/tests/skitterHop.scenario.test.ts`). A landing sets `canStealth` again, which does nothing for a unit with no stealth module.

## State

All hashed, in this order: `phase` (`u8`: 0 idle, 1 lift, 2 cruise, 3 descent); when not idle: `t` (`u32`, ticks into the phase), launch x, y, z, the lift's target z, the landing spot x, y (`f64`); in the descent also the descent start x, y, z (`f64`).

## Behaviour

- **R1 launch.** `initiate(power, { pos })` is refused (false, so the kernel neither triggers the power nor starts its recharge) when a flight is under way, the unit is inside a container or dying, the point is off the map (`world.map.fullExtent`), or `findPositionAround` (infantry geometry, ground surface, rings from 0 to `landingSearchRadius`, start angle 0, ignoring the unit itself) finds no free standing spot. Otherwise the module marks the power triggered (`specialPowerFired`, recharge from this tick), parks the AI, releases the unit's pathfinder cell, sets `yaw` toward the spot and starts the flight.
- **R2 lift.** `liftSeconds` ticks, linear from the launch z to ground-at-launch + `cruiseHeight`; x and y do not change. Model condition `jetAfterburner`.
- **R3 cruise.** Each tick the unit moves `cruiseSpeed / 30` along the straight line to the spot (the last step stops `descentStart` short) and its z moves toward ground-below + `cruiseHeight` by at most `climbRate / 30`. Model condition `jetExhaust`. When the 2D distance is `descentStart` or less (within 1e-6) the descent starts on the same tick.
- **R4 descent.** `descentSeconds` ticks, x, y and z linear from the descent start to the spot at ground height. Condition `jetAfterburner`. On the last tick the search of R1 runs again around the spot (a unit may have stopped there) and the unit lands on its result, or on the spot if there is none.
- **R5 in the air.** `layer = 'air'`; statuses `airborneTarget`, `noCollisions`, `noAttack` (no weapon is chosen), `inFlight` (the world refuses every order to the unit with `busy`, `core/world.ts` `applyCommand`), `canStealth` and `stealthed` off; disabled `held` (locomotion and the rest sleep). The module runs under every disabled flag, so an EMP or a jam does not stop the flight. Weapons that list `airborneInfantry` can hit him (`combat/weaponSet.ts` `victimAntiMasks`), ground-only weapons cannot.
- **R6 landing.** Layer `ground`, the statuses and `held` cleared, `canStealth` set again (the stealth module hides him once he has stood still), the AI stopped and the locomotion's goal cleared (a fresh cell claim), conditions `jetAfterburner` and `jetExhaust` cleared.
- **R7 death in flight.** `onDie` ends the flight the way R6 does, at the unit's x and y on the ground, so the body lies where he was.
- **R8 timing.** On flat ground a jump of D units takes `liftSeconds` + (D - `descentStart`) / `cruiseSpeed` + `descentSeconds`: 1,200 units = 30 + 135 + 30 = 195 ticks after the tick the order is processed.

## Interactions

- Slots: reads `obj.slots.ai`, `physics`, `locomotion`, `specialPowerUpdate`; `world.powers.slotsOf(obj)` for the slot it triggers.
- Status bit `inFlight` (append-only, `packages/packs/src/simConditions.ts`).
- Events: `specialPowerFired` (the kernel's), `commandRejected` with `busy` for an order sent in flight.
- Content: `tools/content/archetypes/abilities.json` `jetPack` (power token `jetPack`, reload 90 s, button `needTargetPos`), assigned to the Nomad in `assignments.json`.

## Launched by another unit (6c-9)

- `initiate` is the launch of the unit's own power, but a Razor throws its Tick through the same flight: the Tick's jet pack is buttonless (its `specialPower` is the Razor's `u2050.Ability_RazorLaunch`, which the Tick has no slot for, so nothing dispatches to it), and `launchPassenger` calls its `initiate` after taking the Tick out of the Razor.
- `canLaunch(target)` is every check of `initiate` except the containment (on the map, within `maxRange`, a free spot near the point, not dying). The Razor's verdict uses it, so a refused launch takes nothing out of the Razor.
- A Tick's `maxRange` is 250, the Razor's reach. Its `landingSearchRadius` is 60, so it lands where the point is free.
- The Tick's `latch` is armed at the launch (`armLanding`) and settles at touchdown (`docs/components/latch.md`, Landing).

## AI: the Skitter's Hop (FI-6c-AI R6)

`packages/sim/src/aiplayer/doctrine/hop.ts` is a doctrine pass (`docs/components/ai-doctrine-passes.md`). Once per scan interval a Skitter with its Hop ready, on the ground and not inside anything, whose goal (its team's move or attack-move point, an attack order's object, or the victim it is engaged with) is not `queries.reachable` on the ground, looks for a landing point: five directions (0, 30 and 60 degrees either side of the line to the goal) at 250, 200, 150 and 100. It keeps the points nearer the goal than the unit is that the power's own verdict accepts and from which the goal is reachable, takes the nearest to the goal, and presses Hop there. With none, it does nothing. A victim already inside gun range is not crossed to. While it is in the air the Skitter takes no team order (`holds`, 90 ticks), then its goal is given to it again. Test: `packages/sim/tests/aiplayer/hopAbilities.test.ts`.

## Vectors

Tests, not vectors: `packages/sim/tests/jetPack/jetPack.test.ts` (timings, statuses, refusals, anti-air, recharge), the scenarios `u2050/abilities/nomad-jet-pack*.json` and `nomad-carbine-air.json` (run, with mutations, by `tools/content/tests/abilities.scenario.test.ts`), and `npm run scenario -- <file> --checkpoint 4` on a copy of `nomad-jet-pack.json` run to tick 3,067 (a checkpoint at tick 2,760, mid-cruise, restores to the same hashes).

## Not covered

Firing in flight (off; a later config flag), a landing impact (none), the exhaust and pose (client, piece B), the AI's use of the Nomad's and Vesper's powers (piece C; the Skitter's Hop is in the AI section above). The Razor's throw has its own proof in `razor-launch` (`docs/components/launch-passenger.md`).
