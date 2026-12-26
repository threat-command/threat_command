# Commands: the M5 handlers (`docs/components/commands.md`)

**Owner:** WP-A · **Status:** ported for the 14 handlers below; special powers, science purchase and the other Milestone 6 actions have none · **Phase:** command step of the tick (`packages/sim/src/commands/handlers.ts`)
**Zero Hour source:** `GameLogicDispatch.cpp` (`MSG_QUEUE_UNIT_CREATE` 1328, `MSG_QUEUE_UPGRADE` 1288, `MSG_CANCEL_*`, `MSG_SELL` 1474, `MSG_EXIT` 1002, `MSG_EVACUATE` 1033, `MSG_TOGGLE_OVERCHARGE` 1486), `BuildAssistant.cpp:1243-1349` · **Plan:** `docs/plans/milestone-5.md` 5.5, 6.2

## What it does

Turns player (or scenario, or AI) commands into calls on the owning slots, and refuses what the object's command set does not allow. The world has already dropped ids that do not exist (`unknownObject`) and objects the player does not own (`notOwner`); a handler
that refuses emits `commandRejected {commandType, objects, reason}`. Registered once by `registerCommands(world)` (called from `parts/a.ts`).

## Rules

Every handler asks the same verdict the control bar draws (`command-availability.md`): it finds the matching button in the object's command set and accepts only when the button is `active`. Reasons: `CommandRejectReason` in `contracts.ts`.

| Command | Accepted when | Calls | Refusals |
|---|---|---|---|
| `train` (`count`) | button for the template; prerequisites, limits, queue room, money | `production.queueUnit` once per count; the first refusal ends the command | `notInCommandSet`, `notBuildable`, `prerequisites`, `maxSimultaneous`, `queueFull`, `cannotAfford`, `busy`, `underpowered`, `invalidTarget` |
| `build` | `dozerConstruct` button, free dozer, prerequisites, money (a computer player is not held to the button, EA `DozerAIUpdate.cpp:1660`) | `dozer.construct(template, pos, yaw)` (site check, money and structure are WP-B's) | the above, plus the slot's own (`illegalLocation`, `full`); `noHandler` without a dozer controller |
| `upgrade` | an upgrade button on each named building, not owned, not queued, affordable, sciences owned | `production.queueUpgrade` | `notInCommandSet`, `alreadyOwned`, `alreadyQueued`, `cannotAfford`, `prerequisites`, `queueFull` |
| `cancel` | the entry exists | `production.cancel` (refund) | `invalidTarget` |
| `sell` | a `sell` button, finished, not being sold | `buildAssistant.sell` | `notInCommandSet`, `busy` |
| `cancelBuild` | structure under construction | `buildAssistant.cancelConstruction` | `invalidTarget` |
| `resumeBuild`, `repair` | target is the player's, unfinished (resume, no builder) or damaged (repair) | `dozer.resume` / `dozer.repair` | `invalidTarget`, `busy` |
| `setRally` | object has an exit and its button is active | `exit.setRally` | `invalidTarget` and the disabled reasons |
| `dock` | WP-B's handler (`ai/dock`), bound after this module: `canDockAt`, then the truck's preferred dock | `ai.dock` (source `player`) | `invalidTarget` |
| `enter` | target has a `contain` slot, or the unit is a collider whose own collision is the entering (a pilot, `crate.veterancy`) | `ai.enter` (source `player`) | `invalidTarget` |
| `evacuate` | the container holds passengers | `contain.evacuate` | `invalidTarget` |
| `exit` | the passenger is the player's and inside that container | `contain.exitOne(passenger)` (WP-C containers: through the door, one per exit delay); `contain.remove(passenger)` on a plain container | `invalidTarget` |
| `toggleOvercharge` | the object has the module | `overcharge.toggle` | `invalidTarget` and the disabled reasons |

One path per command in the merged engine: WP-C's containers register no `enter`, `evacuate` or `exit` handler either (they keep the `enter` and `exit` AI behaviours and the slot calls these handlers make); the verdict is `buttonStatus` for all three. WP-B registers no `build`, `sell`, `cancelBuild`, `resumeBuild` or `repair` handler; its dozer slot, build assistant and controller are what these handlers call, and the slot asks `canPlaceBuild` (the same rules without the busy check) again for callers that skip the queue. `dock` is the one type WP-B owns outright. `tests/commands/unifiedAvailability.test.ts` runs the merged parts.

## Vectors

`tests/commands/handlers.test.ts`: every reason above has a test (the slot-owned `illegalLocation` and `full` are passed through from a stand-in dozer slot). Three tanks queue and the fourth is `cannotAfford` with 3,000 money (scenario `m5-a-factory-rally`).
Mutation 8 (train skips the command-set check) fails the `notInCommandSet` test; the check exists both in the handler and in `canMakeUnit`, so each alone is an equivalent mutant and the mutation removes both. Mutation 7 fails the prerequisite tests.

## Not covered

Special powers, `purchaseScience`, `fireWeapon`, `switchWeapon` and the other Milestone 6 buttons (their buttons are `hidden`; `combatDrop` and `hackInternet` are wired since 2026-11-11), and handler-side `cancel` of a dozer task.

## Milestone 6 commands (phase 0)

| Command | Source | Status |
|---|---|---|
| `ai.giveMoney` `{amount}` | controller only | real: deposits `amount` (a positive integer) to the commanding player, reason `ai` (`moneyChanged`); from a player: `aiOnly` |
| `ai.teleport` `{objects: [id], to}` | controller only | real: moves the object, sets z to the ground for a ground object, releases its pathfinder goal, scrubs physics, clears its locomotion goal, re-buckets it; from a player: `aiOnly` |
| `debug.reveal` `{to}` | QA (`debugCommands`) | real: `vision.revealAll(to, true)` |
| `hunt`, `guardArea`, `attackArea`, `followPath`, `setAttackPriority` | player or controller | stub (WP-A, `aiplayer/commands.ts`, `ai/states/{hunt,guardArea}.ts`): refused `noHandler` |
| `fireWeapon`, `switchWeapon` | player or controller | stub (WP-B, `commands/weapon.ts`): refused `noHandler` |

`aiOnly` is decided in the kernel (`applyCommand`) from the command's source before anything else, so a human can never reach EA's cheats. Controllers issue through
`ControllerCtx.issue` (`docs/components/controllers.md`); every command of every source is logged with its source.
