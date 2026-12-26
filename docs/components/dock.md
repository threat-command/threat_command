# Component: Docks (`dock.*`) and the dock behaviour (`docs/components/dock.md`)

**Owner:** WP-B · **Status:** ported (see Not covered) · **Phase:** normal (the dock updates every tick; the behaviour runs in the docker's AI)
**Zero Hour module:** `DockUpdate` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Update/DockUpdate/DockUpdate.cpp:112-533`), `SupplyCenterDockUpdate` (`:88-165`), `SupplyWarehouseDockUpdate` (`:93-146`), `RepairDockUpdate` (`:91-154`), `AIDock.cpp` (`:44-818`) · **Plan:** `docs/plans/milestone-5.md` sections 3.5, 6.7

## What it does

The dock core (a queue of approach positions, one active docker, three positions per dock), the docker's behaviour through it, and the three dock kinds: supply center (unloads every box), warehouse (one box per action), repair (heals over `timeForFullHeal`).

## Configuration (`dock.*`, `gen.rules/2`)

Common: `numberApproachPositions` (-1 = a queue that grows), `allowsPassthrough`, `geometry` (`{start, action, end, waiting[]}` object-local, or null). Center: none used. Warehouse: `startingBoxes`, `deleteWhenEmpty`. Repair: `timeForFullHealMs` -> ticks. `geometry` comes from the model's `DockStart`, `DockAction`, `DockEnd`, `DockWaiting01..N` bones, read by the importer.

## State (hashed)

Per slot: owner id and "reached"; the active docker; docker-inside; crippled. Warehouse: boxes. Repair: last docker and its heal per tick. The behaviour: phase, target, slot index, wait start, next action tick, blocked count, the station-keeping anchor and the move goal, the settle start, the start of the current action interval and the saved cruise height.

## Behaviour (dock)

- **R1** `reserveApproach(docker)`: the docker's own slot, else the first free one, else (dynamic) a new one; none: null. Its position is the bone moved into the world (yaw and position), or for a dock without bones the dock center leaning `majorRadius / 2` toward the docker, snapped by `findPositionAround(0..100, pathable from the docker; a flyer ignores the dock)` (`DockUpdate.cpp:446-487`).
- **R2** `update`: with no active docker and the dock not crippled, the first slot (ascending) whose docker has reached it becomes the active docker (`:415`). `isClearToEnter` = the docker is the active one.
- **R3** `isClearToAdvance(docker, i)`: the docker owns slot `i`, has reached it, `i > 0` and slot `i - 1` is free; `advanceApproach` then moves it up one (`:187-232`).
- **R4** Enter / dock / exit positions: bones moved into the world; with no enter bone the docker's own position (an aircraft's enter position is the dock's). A ground docker whose bone lies on an obstacle cell (inside a footprint) is treated like a dock without bones. Ground locomotion cannot enter obstacle cells; EA lets docks `ignoreObstacle`.
- **R5** Conditions: entering sets `dockingBeginning` and `docking` and clears `dockingEnding`; reaching the dock point sets `dockingActive` and clears `dockingBeginning`; the exit sets `dockingEnding` and clears `dockingActive` and `docking`; on both objects (`:314-378`). Events `docked` (entered) and `undocked` (left or cancelled).
- **R6** Center action: unload every box at `valuePerSupplyBox` (75) plus the truck's upgraded boost, deposit to the dock's owner, `supplyDelivered`; always returns false (one action). Warehouse action: nothing left: false; a ground docker farther than one bounding diameter (bounding-circle distance) twitches by up to 4 and fails (aircraft are exempt: see below); take a box; if the docker can gain it, `boxGained`, and a pile with `deleteWhenEmpty` is destroyed with its last box (false); otherwise put it back (false). Repair action: set the heal per tick from the docker's missing health on the first call, heal until full.

## Behaviour (docker, `ai/dock`)

approach -> wait -> (advance -> wait)* -> enter -> dock -> process -> exit, as `AIDockMachine`: a full dock or a closed one fails at once; waiting longer than 30 s fails; the process state waits the docker's action delay (the truck's per kind) before the first and between actions, until the dock says it is done; a failed enter / dock / process leaves through the exit; the machine is cancelled with the dock told to forget the docker whenever the behaviour ends (an order interrupts it). The `dock` command: a truck may dock where it can transfer supplies, anything damaged at an allied repair dock; a truck remembers the dock as its preferred one.

## Interactions

Slots: `obj.slots.dock` (`DockSlotImpl`), `supplyTruck`, `body`. Services: `partition`, `pathfinder`, `economy`, `resources`. Components: `dock.*` registered by `dockFactories`; behaviour `dock` and handler `dock` by `registerDockBehaviours`. Events: `docked`, `undocked`, `boxGained`, `supplyDelivered`.

## Vectors

`tests/vectors/dock.json` (bone to world positions at yaw 0 and 90 degrees, hand-typed) and `tests/vectors/supply.json` (ms to ticks, amounts), read by `tests/dock/dock.test.ts`, `dockBehaviour.test.ts`, `tests/supply/supply.test.ts`.

| Vector | Pins | Fails when |
|---|---|---|
| nine slots at (90,0), (69,58), (16,89); yaw 90 turns them | R1 | the bone moves into the world wrongly, or are ignored (mutation 18) |
| enter / dock / exit 60 east, center, 60 east | R4 | geometry is ignored (mutation 18) |
| reached / admitted / advance / cancel sequences | R2, R3 | the queue rules change |
| warehouse: four boxes then full | R6 | the box is given to a full truck (mutation 15) |
| boxes 30 / 36 ticks apart; center 12 / 87 ticks | the action delays | the delay is ignored (mutation 16) |

## Not covered

The machine lock that makes a docker deaf to orders inside the dock (here an order interrupts it); the drone helper; the rally leg after the exit (`isRallyPointAfterDockType`, no stock dock uses it); stealth granted by the center; crippled docks killing the docker inside; ground dockers entering a footprint (R4). **Aircraft:** an aircraft is lowered to a hover for the dock's actions and a `settle` phase holds the dock timers until it is down (`docs/components/supply-visuals.md`); the hover locomotor here carries a Chinook past its goal on momentum, so a Chinook being served flies back to the dock point when it drifts over 6 units away, and the warehouse's one-diameter rule is waived for aircraft; with this the Chinook still wanders up to about 70 units around the point while it waits.
