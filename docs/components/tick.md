# Component: tick (`docs/components/tick.md`)

**Owner:** WP-A · **Status:** ported · **Phase:** kernel (not a component)
**Zero Hour module:** `GameLogic::update` (`GeneralsMD/Code/GameEngine/Source/GameLogic/System/GameLogic.cpp:3572-3790`) · **Plan:** `docs/plans/milestone-4.md` sections 3.1, 5.3, 5.4, 5.7

## What it does

`world.step()` advances the simulation by one logic frame (30 per second). It runs the controllers (computer players), applies queued commands, runs every due
component update in a fixed order, serves the path queue, re-buckets movers, removes destroyed objects, deals delayed
damage and returns the tick's events (and the state hash on request). It is the only thing that changes the world.

## Configuration

None. `SimConfig` supplies the seed, content, map, players, factories and services; `gameData` supplies the globals.

## State

Tick counter (`u32`, hashed), object table (ascending id, hashed through each object), id counter (never reused),
command queue and log, destroy queue, event list, one `nextCallTick` per component (hashed). Ids start at 1.

## Behaviour

`step()` runs these in order (EA order in `GameLogic.cpp`, minus scripts and terrain; Milestone 6 added steps 0, 4b and 6b):

0. **R0 Controllers.** Each controller (one per computer player, `World.addController`), in ascending player order, runs `update(ctx)`. What it `issue`s is stamped for this
   same tick and logged with source `ai`; it may `emit` `ai*` events and may only command its own player. A controller that throws stops the step (the caller sees the error).
   EA runs the script engine here, before the command list (`GameLogic.cpp:3624`).
1. **R1 Tick and commands.** `tick += 1` (before R0); commands stamped `tick` run, controller (`ai`) commands first, then human ones, each group in arrival order. An `ai.*` command from a player is refused `aiOnly`. A command naming
   objects the player does not own, or that do not exist, drops those objects and emits `commandRejected` (`notOwner`,
   `unknownObject`); the rest of the command still runs. Debug commands need `debugCommands` (else `debugDisabled`); a
   type with no handler is `noHandler`, never silently dropped.
2. **R2 Updates.** Every component with `update` whose `nextCallTick <= tick`, ordered by (phase initial < physics < normal
   < final, object id, module index). The due list is collected first, so an object created during the tick first updates the
   next tick. An object destroyed earlier in the tick does not update. `update` returns the ticks to sleep (integer
   >= 1) or `SLEEP_FOREVER`; any other value throws. `world.wake` makes a component due next tick. (Decision D4: EA's
   heap order is an implementation detail, ours is fully specified.)
3. **R3 Path queue.** `pathfinder.step()` serves requests under the 5,000-cell budget.
4. **R4 Partition.** Movers are re-bucketed, then the collide pass; **R4b** the vision service applies looks and unlooks and updates the ghosts (`vision.step()`).
5. **R5 Destroy list.** Objects marked `destroyed` are removed (ascending id); `objectDestroyed` is emitted once each.
6. **R6 Delayed damage.** `combat.step()` deals damage whose flight time ended; **R6b** the victory service evaluates defeat and victory (`victory.step()`: `playerDefeated`, `gameOver`).
7. **R7 Output.** Events since the previous step (setup events included) are returned; the hash is computed when
   `opts.hash` is set.

Death (R8): `world.kill` sets status and condition `dying`, runs `onDie` on every component in module order, counts the kill and
loss, emits `objectDied`. Idempotent. Removal is the death component's decision (`world.destroy`).

## Interactions

Uses every service through `world.services`; a missing one throws when first used. Presentation reads `StepResult.events`
and the snapshot (`snapshot/encode.ts`).

## Vectors

Behavioural, in `packages/sim/tests/core/world.test.ts`, `stateHash.test.ts`, `determinism.test.ts`:

| Test | Pins | Fails when |
|---|---|---|
| runs due updates by phase, then object id, then module index | R2 order | updates iterate in any other order |
| keeps id order after create and destroy churn (and the 6-object variant) | R2 after churn | removal reorders the table (swap-remove) |
| shared-RNG consumers see the same draws in the same order after churn | R2 through the RNG | iteration order differs from ascending id |
| applies commands on the next tick, in arrival order | R1 | queue order or stamping changes |
| removes a destroyed object at the end of the tick | R5 | removal happens early or twice |

## Not covered

Scripts, terrain logic and victory conditions (M6), per-player visibility (M6).
