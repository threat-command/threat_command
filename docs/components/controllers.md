# Controllers (`docs/components/controllers.md`)

**Owner:** orchestrator (phase 0 kernel); the AI that uses it is WP-A · **Status:** ported (kernel) · **Phase:** tick step 0
**Zero Hour source:** `GameLogic::update` runs the script engine before the command list (`GameLogic.cpp:3624`), and `TheAI->update` after the objects (`AI::update`); decisions M6-D1 and M6-D2 · **Plan:** `docs/plans/milestone-6.md` sections 5.1, 6.1, 6.2

## What it does

A controller is the computer player of one slot, inside the sim. Each tick it reads a read-only view of the world and issues ordinary commands; the world applies them first in the same tick,
before the human's. Because everything an AI does is a command, a game with AIs replays from its command log with the AIs switched off and gives the same world hashes.

## Contract (`contracts.ts`)

```ts
interface Controller { readonly player: PlayerIndex; update(ctx: ControllerCtx): void; writeHash(h: HashWriter): void }
interface ControllerCtx { tick; world: ReadonlyWorldView; rng: Rng; issue(command: Command): void; emit(event: AiEventInput): void }
type ControllerFactory = (player, config: { difficulty }, world: World) => Controller | null   // EngineParts.controllers
World.addController(controller); World.controllersHash(): number
```

## Rules

- **R1 Registration.** One controller per player, never the neutral player (index 0); registered in any order, run in ascending player order. A second controller for a player, or an unknown player, throws.
- **R2 Step 0.** `update` runs at the start of the tick, after `tick` has advanced and before commands are applied (`docs/components/tick.md`).
- **R3 Issue.** `issue(command)` stamps the command for **this** tick (not the next), source `ai`. It throws when `command.player` is not the controller's player. The command goes through the same handlers, the
  same availability verdicts and the same ownership checks as a human's; `ai.giveMoney` and `ai.teleport` exist only for this path (`aiOnly` from a player).
- **R4 Order.** In step 1 all `ai` commands of the tick run first, then the `player` ones, each group in arrival order, regardless of when they were queued (mutation 1: a human command wins a conflict).
- **R5 Log and replay.** `World.commandLog()` records `{tick, command, source}`. Enqueueing a logged command with `World.enqueue(command, source)` before the tick it was applied on, with no controller registered, reproduces
  the world: same `hash()` every tick. `logToScenarioCommands` writes the log as scenario commands (`docs/formats/scenario.md`).
- **R6 Randomness.** A controller draws only from `ctx.rng`: its own xoshiro stream seeded from the world seed and the player index. It must not use the logic stream: those draws change `hash()`, a replay with the controller
  off would not make them, and the hashes would diverge. (The plan said "the logic RNG"; the replay requirement forces a separate stream, recorded here and in the merge note. The controller's rng state is in `controllersHash`.)
- **R7 Hash.** `controllersHash()` = FNV-1a 32 over the controller count, then per controller: player, its rng state, its `writeHash`; 0 when none. It is **not** folded into `hash()` (mutation 2).
- **R8 Read-only view.** `ctx.world` is a `ReadonlyWorldView`: tick, seed, content, map, game data, players, `get`, `objects`, `relationship`, vision queries (`cell`, `isVisible`, `everSeen`, `sightOf`), victory queries and `queries`
  (partition ranges, terrain height, economy reads, build legality, reachability, the shared availability verdicts, `inRoster`). Everything is read-only at the type level (`DeepReadonly`). With `SimConfig.guardControllers` the whole view
  is behind a proxy that throws on any write, delete or define and on mutating `Set`, `Map`, `Array` and typed-array methods (`guardView`); a method call on an object slot cannot be told from a read, and command-replay equivalence is what catches it.
- **R9 Events.** `emit` accepts only the `ai*` event types (`AI_EVENT_TYPES`), stamped with the current tick.
- **R10 Errors.** An exception in `update` propagates out of `step()`; the host pauses the sim and shows it.

## Vectors

`tests/core/controllers.test.ts` (kernel: R1 to R10), `tests/scenario/runnerV2.test.ts` (scenario runner: factories, `run.controllers`, controller hashes, command-replay equivalence), scenarios `m6-p0-controller` and
`m6-p0-controller-replay`. Mutations shown in the merge note: controller commands after human commands (R4), the controller hash folded into `hash()` (R7), the roster skipped for the AI (`roster-filter.md`).

## The mission director (Campaign)

A world with `SimConfig.mission` may also have a mission director (`World.setDirector`, code in `src/mission/`). It is not a `Controller`: it acts for every player, so it has its own kernel slot, `ws.director`, and runs first in step 0, before the controllers. It keeps the rules above (R1 to R7): the same read-only view (behind the same guard under `guardControllers`), its own rng stream (`createRng(seed ^ DIRECTOR_SALT)`, never a controller's), its commands queued now with source `ai` and applied first in step 1, and its record folded into `controllersHash()` behind a tag only when a director exists. Its commands are `mission.*` (`player: 0`): `applyCommand` refuses them from any source but `ai` (`missionOnly`), and `ControllerCtx.issue` throws on them, so the director is their only producer. Objective states, team members and the ending are commands' effects, so a replay of the log with the director off reaches the same `hash()` every tick (`tests/mission/protection.test.ts`, `tests/mission/scenarios.test.ts`). Spec: `docs/plans/campaign.md` section 3.

## Not covered

The skirmish AI itself (`skirmish-ai.md`, WP-A).
