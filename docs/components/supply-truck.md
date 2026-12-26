# Component: Supply truck (`ai.supplyTruck`, `onCreate.supplyCenter`, `onCreate.supplyWarehouse`) (`docs/components/supply-truck.md`)

**Owner:** WP-B · **Status:** ported · **Phase:** normal (disabled types processed: `held`)
**Zero Hour module:** `SupplyTruckAIUpdate` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Update/AIUpdate/SupplyTruckAIUpdate.cpp:60-838`), `SupplyCenterCreate`, `SupplyWarehouseCreate` · **Plan:** `docs/plans/milestone-5.md` sections 3.5, 6.7

## What it does

A harvester: it takes boxes from a supply warehouse, carries them to a supply center and unloads them for money, over and over, on its own after the first dock. The unit AI (M4 machine) carries a second state machine beside it.

## Configuration (`ai.supplyTruck`, `gen.rules/2`)

`maxBoxes` (China truck 4), `supplyCenterActionDelayMs` -> ticks (400 = 12), `supplyWarehouseActionDelayMs` (1000 = 30), `supplyWarehouseScanDistance` (700; twice for a computer player), plus the AI fields. `ai.chinook` adds `upgradedSupplyBoost` (60) and `upgradedSupplyBoostUpgrade`.

## State (hashed)

Boxes carried, the preferred dock, force-wanting and force-busy latches, the machine's state.

## Behaviour (the machine, `SupplyTruckStateMachine`)

States: busy (0), idle, wanting, regrouping, docking. After each state's update the first true condition changes state; otherwise a success or failure follows the table (busy -> busy / busy, idle -> busy / busy, wanting -> busy / regrouping, regrouping -> wanting / busy, docking -> busy / busy).

- **R1** busy: becomes idle when the unit's AI is idle, docking when it is running the dock behaviour. Entering busy switches the force-busy latch off.
- **R2** idle: force-busy -> busy; force-wanting -> wanting; docking -> docking; AI busy with something else -> busy. A truck that was never told to gather stays here (the free truck of a supply center is started by `startGathering`, called by the center's production exit and the one-shot spawn).
- **R3** wanting: with boxes, `bestCenter`, else `bestWarehouse`; found: `ai.dock(target, 'ai')`; none: failure -> regrouping. Entering switches force-wanting off (one try per force).
- **R4** regrouping (`:557-638`): the player's closest cash generator, else command center, else any structure; already within 15 (bounding circle, squared 225): stay; else `findPositionAround(0..100)` there and move (source `ai`). Idle again -> success -> wanting (so it retries every tick or two). A player order (last command source `player`) -> busy.
- **R5** docking: force-busy -> busy; when the unit is idle and available -> wanting (the loop); AI busy with something else -> busy.
- **R6** A player `stop` switches autopilot off (force-busy); a `move` makes the AI busy then idle, which leaves the truck idle for good; a `dock` command sets the preferred dock (one memory for warehouse and center) and starts docking.
- `gainOneBox` fails when full; `loseOneBox` when empty; `upgradedBoost` is 0 for a truck.
- Idle with nothing forced, the component sleeps until an order, a load, `startGathering` or a dock wakes it.

## Interactions

Slots filled: `obj.slots.supplyTruck` (`SupplyTruckSlot` + `SupplyTruckImpl`); wraps `obj.slots.ai`. `resources` service for the searches; `dock` behaviour; `onCreate.supplyCenter` registers the center with its owner on `onBuildComplete`, `onCreate.supplyWarehouse` registers the warehouse on creation (both unregister on death; destroyed objects also drop out of the lists lazily).

## Vectors

`tests/vectors/supply.json`; `tests/supply/supply.test.ts`; scenarios `m5-b-truck-loop` (delivery $300, boxes 30 ticks apart, center unloads 12 ticks after admission, a visit lasts 150 ticks, 3 to 5 deliveries in 3000 ticks; measured at 673, 1400, 2128, 2856) and `m5-b-pile-empties` (3750 exactly; the truck idles near the center).

| Test | Pins | Fails when |
|---|---|---|
| every delivery 300 | boxes capped at `maxBoxes` | the full-truck check is dropped (mutation 15) |
| boxes 30 apart | the warehouse action delay | the delay is ignored (mutation 16) |
| pile: 12 x 300 + 150 | `deleteWhenEmpty`, the last partial trip, regrouping | any of them changes |
| scan distance | R3 | the scan limit is dropped |

## Not covered

The worker (GLA) variant, the supplies-depleted voice, the AI player's `setForceWantingState` calls, a truck's temporary stealth.
