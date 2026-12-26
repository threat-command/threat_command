# Component: `productionExit.default`, `productionExit.queue`, `productionExit.supplyCenter` (`docs/components/production-exit.md`)

**Owner:** WP-A · **Status:** ported (the rally goal is snapped by the pathfinder's non-claiming `adjustDestination(obj, goal)` (`path/queue.ts`, WP-B's pathfinder); a supply-center exit calls the real truck's `startGathering`; the spawn-point exit of the Helix is Milestone 6) · **Phase:** normal (no update of its own)
**Zero Hour modules:** `DefaultProductionExitUpdate.cpp:62-190`, `QueueProductionExitUpdate.cpp:50-290`, `SupplyCenterProductionExitUpdate.cpp:60-180` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Update/ProductionExitUpdate/`) · **Plan:** `docs/plans/milestone-5.md` 3.3, 6.4

## What it does

Where a produced unit appears, the path it takes, and the producer's rally point. Fills `obj.slots.exit` (`reserveDoor`, `exitObject`, `setRally`, `rally`, `naturalRally`, and `createPoint` for the production module).

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `unitCreatePoint`, `naturalRallyPoint` | object-local x, y, z | turned by the producer's yaw and added to its position |
| `exitDelayTicks` (queue) | ticks | wait after an exit before the next (`ExitDelay`, ms in the ruleset) |
| `initialBurst` (queue) | count | exits allowed with no delay at all |
| `allowAirborneCreation` (queue) | bool | keep a create point above the ground (jets) instead of putting the unit on the terrain |
| `useSpawnRallyPoint`, `grantTemporaryStealthTicks` | | read, no effect in Milestone 5 |

An unconverted config makes the component inert.

## State (hashed)

The rally point (present flag, x, y); for the queue exit also `nextExitTick` (f64) and `burstLeft` (u32).

## Behaviour

- **R1 (create point).** `createPoint` = producer position + create point turned by yaw; z is the ground height there (the queue exit keeps a point above the ground when airborne creation is allowed). The unit is created there with the producer's yaw.
- **R2 (default and supply-center door).** `reserveDoor` always returns door 0. The supply-center exit also calls `supplyTruck.startGathering()` on the new unit (EA `setForceWantingState(true)`).
- **R3 (queue door).** `reserveDoor` returns 0 while `burstLeft > 0` or `tick >= nextExitTick`, else `null`. An exit sets `nextExitTick = tick + exitDelayTicks` and decrements `burstLeft`. EA keeps a countdown decremented by the exit's own update,
  whose order against the production update in a frame is not fixed; the stamp makes two units leave exactly `exitDelayTicks` apart, the plan's oracle (the Red Guard pair, 9 ticks).
- **R4 (path).** The new unit gets `ai.followPath([naturalRally, rally])` as an AI-sourced order. The rally point joins only for ground movers and is passed through the pathfinder's `adjustDestination` when it has one. With no rally point the queue exit repeats the natural rally point (Red Guards do not stack).
- **R5 (airborne).** A queue-exit unit in the air created by an airborne producer with physics gets the producer's velocity as a force (`QueueProductionExitUpdate.cpp:96`).
- **R6 (rally).** `setRally(pos | null)` stores or clears the point; `rally()` returns a copy; `naturalRally()` is the transformed natural point. Both hashed.

## Vectors

`tests/production/exits.test.ts`: a producer facing +y puts the create point (35, 0) at (x, y + 35); a Ranger walks to the natural rally point (x + 70) and then to the rally point; with no rally point it stops at the natural point;
the queue exit refuses a door for exactly 9 ticks after an exit with burst 1; the supply-center exit starts gathering. Fails when: the delay is ignored (mutation E1), the burst is ignored (E10), the gathering call is dropped (E13).

## Not covered

`SpawnPointProductionExit` (Helix and carriers), parking-place exits, stealth grants.
