# Component: `production` (`docs/components/production.md`)

**Owner:** WP-A · **Status:** ported (parking places and the special-power construction button are Milestone 6) · **Phase:** normal (never sleeps; processes `held`)
**Zero Hour module:** `ProductionUpdate` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Update/ProductionUpdate.cpp:1-1210`, `ThingTemplate.cpp:1532-1598`) · **Plan:** `docs/plans/milestone-5.md` sections 3.2, 6.4

## What it does

A producer's queue of units and upgrades. Money leaves at queue time and returns on cancel; the front entry advances one frame per update and its percent is recomputed from `Economy.calcTimeToBuild`
(power penalty included) every frame, so a power change mid-build changes the time left; at 100 percent the unit is created, behind a door animation when the building has one, and leaves through the
exit module (`production-exit.md`). Fills `obj.slots.production`.

## Configuration (`gen.rules/2`, `ProductionConfig` in `packages/packs/src/simComponentsV2.ts`)

| Field | Unit | Meaning |
|---|---|---|
| `maxQueueEntries` | count | queue length (stock 9; EA `MaxQueueEntries`). A game's "Build queue size" (`SimConfig.queueLimit`, `World.queueLimit`) replaces it for every producer; the hash carries the limit only in a game that sets one |
| `numDoorAnimations` | count | 0: units appear at once; above 0: the door state machine below |
| `doorOpeningTimeTicks`, `doorWaitOpenTimeTicks`, `doorCloseTimeTicks` | ticks | (`...Ms` in the ruleset) one set for all doors |
| `constructionCompleteDurationTicks` | ticks | how long `constructionComplete` stays set after a unit is made |
| `quantityModifiers` | `{object, quantity}[]` | an entry of `object` yields `quantity` units for one price (China barracks, Red Guard, 2) |

An unconverted config (a v1 pack: `{}`) makes the component inert: no slot, no state. `disabledTypesToProcess` is `['held']` on the factory (EA default).

## State (hashed in this order)

`nextId` (u32); entry count; per entry `id`, kind (0 unit, 1 upgrade), `ref`, `frames`, `percent` (f64 of a float32), `quantityTotal`, `produced`, `exitDoor` (i32), `started`; per door (4) the opened, wait-open and
closed frames (f64); `constructionCompleteFrame`. Entry ids count from 1 per producer, so a command log replays.

## Behaviour

- **R1 (queue time).** `queueUnit` runs `canMakeUnit` (`command-availability.md`), then withdraws `calcCostToBuild` (reason `train`) and appends an entry; `productionQueued` is emitted. `queueUpgrade` checks the upgrade (a
  player upgrade not owned or in production anywhere, an object upgrade not owned, not queued here, and some module of the object would take it), withdraws its price (reason `upgrade`) and, for a player upgrade, marks it
  in production for the player. Sciences a button names are the command layer's check (EA checks them in the UI only).
- **R2 (frames).** Each update with a non-empty queue, outside a sale: `frames++`; `total = calcTimeToBuild(owner, item)`; `percent = f32(f32(frames / total) * 100)`. The first update of an entry emits `productionStarted`. 2050 additions: a factory whose config gives `buildRate` (optional, default 1; the Null Directive's Fabricator 1.25, from `tuning.json` `productionRate`) divides the total: `total = max(1, trunc(f32(total / buildRate)))`, so a 3 s Mite takes 72 ticks, not 90; every other factory has no `buildRate`. A Null Directive Tap in the building (docs/components/tap.md) skips `frames++` on every 4th tick.
  The update never sleeps (EA `UPDATE_SLEEP_NONE`), so a command that arrives in a tick is worked on in that tick: the command tick is frame 1.
- **R3 (completion).** At `percent >= 100` a unit entry tries every unit still owed: reserve a door from the exit (`reserveDoor`; `null` = none yet, the entry keeps "overbuilding" and retries each frame), run the door
  state machine, and create the unit at the exit's create point with `producer` set, call `exit.exitObject`, then `World.buildComplete` (create modules' `onBuildComplete`) and emit `unitProduced`. The entry is removed when
  all `quantityTotal` units are out. An upgrade entry calls `addPlayerUpgrade` (player) or `giveObjectUpgrade` (object) and emits `upgradeCompleted`.
- **R4 (doors).** With `numDoorAnimations > 0` a finished unit opens its door if closed (`doorNOpening` set, opened frame = now), waits in `updateDoors` until `now - opened > doorOpeningTime` (then `doorNWaitingOpen`), and is
  created only once the door is waiting open; the wait-open frame is refreshed while a unit is waiting; after `now - waitOpen > doorWaitOpenTime` the door closes (`doorNClosing`) for `now - closed > doorCloseTime`.
  A door that is closing when a unit wants out pops back to waiting-open. So with opening time T the unit appears on tick (frame it finished) + T + 1.
- **R5 (cancel).** `cancel(entry)` removes it and refunds `calcCostToBuild` (reason `refund`; for an upgrade its price, and a player upgrade's in-production mark clears); `productionCancelled` is emitted. The producer dying
  (`onDie`) or starting to be sold (`onSold`) cancels and refunds everything.
- **R6 (conditions).** `activelyConstructing` is set while the queue is not empty; `constructionComplete` is set when a unit gets a door and clears `constructionCompleteDuration` later.
- **R7 (sold).** Nothing advances while the object has status `sold`. A disabled producer does not update unless `held`.

## Interactions

Reads `slots.exit`; fills `slots.production`; calls `economy.withdraw/deposit/calcTimeToBuild/calcCostToBuild/addPlayerUpgrade`, `world.create/buildComplete/giveObjectUpgrade`. Events: `productionQueued`,
`productionStarted`, `productionCancelled`, `unitProduced`, `upgradeCompleted`, `moneyChanged`. Model conditions: `doorNOpening/WaitingOpen/Closing`, `activelyConstructing`, `constructionComplete`.

## Vectors

Typed by hand from the fixture (`tests/production/production.test.ts`, scenarios `m5-a-factory-rally`, `m5-a-barracks-pairs`, `m5-a-low-power-build`): a 5 s unit with full power leaves on tick 150 (command tick 1); with no plant at all on 300;
at 5 / 7 on 210; losing the plant at frame 50 stretches 150 to 300; a 10 s tank behind a 60-tick door leaves on tick 361, the next on 722; the quantity-2 Red Guards on 150 and 159; a burst of 2 and a 30-tick delay: 60, 60, 90.

| Pins | Fails when |
|---|---|
| money at queue time and the refund | mutation 6: withdrawn at completion |
| two units for one entry | mutation 9: quantity modifier ignored |
| door timing, wait-open refresh | unit created before the door is open |
| refund on cancel, death, sale | cancel does not refund |

## Not covered

Parking places (`shouldReserveDoorWhenQueued`), the special-power construction button, the `allowedToBuild` script hook, hold-door-open.
