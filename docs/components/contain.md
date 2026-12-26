# Component: Containers (`container.transport`, `container.helix`; the OpenContain core of `container.overlord`) and the enter / exit behaviours (`docs/components/contain.md`)

**Owner:** WP-C · **Status:** ported (the garrison, tunnel, parachute, heal and rail containers are not WP-C types) · **Phase:** final · processes `held`
**Zero Hour module:** `OpenContain` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Contain/OpenContain.cpp`: `addToContain` 287, `onCollide` 782, `onDie` 857, `isValidContainerFor` 880, `exitObjectViaDoor` 939, `scatterToNearbyPosition` 688, `processDamageToContained` 1441), `TransportContain.cpp` (`isValidContainerFor` 160, `onContaining` 283, `onRemoving` 330, `update` 478, `isExitBusy` 634), `HelixContain.cpp`; `AIStates.cpp` (`AIEnterState` 6221, `AIExitState` 6426) · **Plan:** `docs/plans/milestone-5.md` section 6.10
Overlord rules are in `overlord-contain.md`.

## What it does

A container holds units: capacity in transport slots, kinds and relationships allowed, riders that are held, hidden from the world and carried with it, enter / exit / evacuate with an exit delay that spaces the riders, damage to the riders when the container dies, riders that may or may not fire.

## Configuration (`ContainCoreConfig` + `ContainTransportConfig`)

`containMax` (slots), `allowInsideKindOf` (an empty list allows nothing; the importer writes `infantry` when the INI is silent), `forbidInsideKindOf`, `allowAlliesInside` / `allowEnemiesInside` / `allowNeutralInside`, `damagePercentToUnits` (a percent: 100 is all of the rider's max health), `burnedDeathToUnits`, `exitDelayMs` (ticks), `numberOfExitPaths`, `exitPaths[]` (`{start, end}` per path, container-local, from the model's `ExitStart` / `ExitEnd` bones; `null` is the container's own position), `exitBone`, `doorOpenTimeMs` (ticks), `passengersAllowedToFire`, `passengersInTurret` (client), `initialPayload {object, count}`, `armedRidersUpgradeMyWeaponSet`, `healthRegenPercentPerSec` (converted to percent per tick).

## State

Hashed, in this order: the rider ids in entry order (u32 count, ids), `extraSlotsInUse` (i32), `frameExitNotBusy` (f64), `whichExitPath` (u32), `doorCloseCountdown` (u32), `payloadCreated`, `redirectionActive`, the portable structure id (u32), `landRequested`, `allowedToFire` (bools), then the riders that want in or out sorted by id (u32 count, then id u32 and kind u8). Riders carry `containedBy` and the `held` disabled bit in the world hash.

## Behaviour

- R1 *Valid rider.* `canContain(rider)`: the rider is alive, not already inside something, not the container; one of `allowInsideKindOf` is among its kinds and none of `forbidInsideKindOf`; its relationship to the container is allowed; a transport takes only its own player's units (TransportContain.cpp:196); the rider's `transportSlots` is not 0; and `extraSlotsInUse + count + slots <= containMax` (GEN-C-C1 to C3).
- R2 *Add.* Puts the rider in the list; it leaves the partition, takes the container's position, stops (locomotion goal cleared, physics scrubbed), gets `held`, `extraSlotsInUse += slots - 1`, and the container shows `loaded` with its first rider; riders' `onContained(container)` hooks run; `contained` is emitted. `add` returns false when R1 refuses (GEN-C-C4, C5).
- R3 *Follow.* Every tick (phase final) each rider takes the container's position (Helix passengers 8 higher, `redeployOccupants`).
- R4 *Remove.* The rider leaves the list, rejoins the partition at the container's position and layer, loses `held`; `extraSlotsInUse -= slots - 1`; `exitBone` puts it at that bone; the exit busy time becomes `now + exitDelay`; a dead container scatters it (R10); `released` is emitted. `remove(rider, pos)` also puts it at `pos`.
- R5 *Exit delay.* `isExitBusy` is true until `frameExitNotBusy`; a rider leaves only when it is not (GEN-C-C6).
- R6 *Evacuate.* Each rider with AI gets the `exit` behaviour (AIExitState). It waits while the container is not free to exit (R8) or is busy, then exits through the door. All riders poll every tick and update in ascending id order, so riders leave in id order, `exitDelay` apart (GEN-C-C9, C18). Riders without AI stay.
- R7 *Door exit.* `exitObjectViaDoor`: R4, then the door opens (`door1Opening`; `door1Closing` after `doorOpenTime` ticks); the next exit path (cycling 1..n, `whichExitPath % n + 1`) gives the start point, where the rider is put facing the container's yaw, and the end point, where it is sent with `followPath([end, end])` (the second point is EA's guard against stacking). Path points are turned by the container's yaw and added to its position (GEN-C-C10, C11, C17). With 0 paths the rider only stands out.
- R8 *Landing.* An aircraft container that is more than 9 x |gravity| above the ground is "not free to exit" when a `land` AI behaviour is registered: the first rider asks the container's AI to run it once, and riders wait until it is down; with no `land` behaviour they leave at once. Only an `ai.chinook` container asks (other aircraft containers let riders out in the air). WP-B registers the `land` behaviour (`supply/chinook.ts`, `registerSupply`): it starts the landing, stays in force while the container has riders waiting (`hasObjectsWaiting`, polled every tick) and ends when nobody waits, after which the Chinook AI takes off by itself (GEN-C-C12 on a real Chinook; scenario `zh/m5-c-chinook-transport`).
- R9 *Enter.* The `enter` command and `AiSlot.enter` run the `enter` behaviour (AIEnterState): it fails at once when the container is gone, dead, contains the unit already, or `canContain` is false; the unit registers as wanting in, walks a path to the container, and `OpenContain::onCollide` loads it when their bounding circles overlap (it also ejects riders of another player, requires the container to be on the ground, and the rider's enter target to be this container); the walk ends with the "close enough" board of AIEnterState::update, widened by two path cells because the pathfinder stops a unit at a container's footprint edge [the pathfinder here has no `ignoreObstacle`]; a container with riders on the way does not step aside for them (`moveOutOfTheWay` is ignored while anyone wants in or out). A unit with a `crate.veterancy` component may "enter" an object that is no container: its own collision is the entering (pilots) (GEN-C-C16).
- R10 *Container death.* In order: with `damagePercentToUnits > 0` each rider takes that percent of its max health as unresistable damage with the burned (or normal) death type, and is killed outright at 100; every rider is removed; riders with AI are sent to a random point `real(r, 1.5 r)` from the container, `r` its bounding circle radius, at a random angle (`scatterToNearbyPosition`); the others are placed there (GEN-C-C13, C14, C19). EA also kills riders that are "not free to exit" (water for a ground rider) first [not done].
- R11 *Initial payload.* On `onBuildComplete` the container makes `initialPayload.count` objects for its owner and puts them in (GEN-C-C8).
- R12 *Rider healing.* `healthRegenPercentPerSec` heals every hurt rider each tick by `maxHealth x percent / 100` (percent per tick) (GEN-C-C7).
- R13 *Weapon set.* With `armedRidersUpgradeMyWeaponSet` the container's weapon set flag `playerUpgrade` is on while an infantry rider has a weapon.
- R14 *Firing.* A contained unit's `chooseFor` and `fire` answer "no" unless its container's `passengerMayFire(rider)` says yes: the container's `passengersAllowedToFire` flag (which `upgrade.passengersFire` flips through `setPassengersAllowedToFire`) and, for a transport, an infantry rider; a transport carried by an overlord-style container asks that one (GEN-C-C15).
- R15 *Selling.* `onSold` evacuates.
- R16 *Dead riders.* A rider that died or was destroyed inside is dropped from the list on the container's next update.

## Interactions

Slots filled: `contain` (`OpenContainSlot`, `src/contain/types.ts`). Used: `ai` (`run`, `followPath`, `moveTo`, `stateName`), `locomotion`, `physics`, `body`, `experience`, `weapons`, `partition`. Hooks implemented: `onCreate`, `onBuildComplete`, `onCollide`, `onSold`, `onDie`; hooks called on riders: `onContained`. Commands registered: `enter`, `evacuate`, `exit`. AI behaviours registered: `enter`, `exit`. Optional behaviour used: `land`. Status / conditions: `held` (disabled), `loaded`, `door1Opening`, `door1Closing`. Events: `contained`, `released`.

## Vectors

`packages/sim/tests/vectors/contain.json` (`exitPoint`, `evacuation`, `scatterRing`), `tests/contain/*.test.ts` (GEN-C-C1 to C20, V1 to V8) and the scenarios `m5-c-chinook-transport` (synthetic; five riders, releases exactly 3 ticks apart) and `m5-c-transport` (zh Humvee, exactly 8 ticks apart).

| Vector | Pins | Fails when |
|---|---|---|
| GEN-C-C9 | R5, R6 | mutation 21: the exit delay is ignored |
| GEN-C-C17 | R7 path points rotate with the yaw | the rotation is dropped or flipped |
| GEN-C-C1 | R1 slots | a slot count is used as a rider count |
| GEN-C-C15 | R14 | the firing gate is removed |

## Not covered

The `enter`, `evacuate` and `exit` commands are WP-A's handlers (`commands/handlers.ts`, gated by `buttonStatus`); this module only registers the `enter` and `exit` AI behaviours. Garrison, tunnel, parachute, heal, rail and internet-hack containers, rappelling, combat drop, the rope exit and `DestroyRidersWhoAreNotFreeToExit` are Milestone 6. Passengers in the turret and the hiding of riders are the client's (`containedBy` is in the snapshot).
