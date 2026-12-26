# Component: Chinook (`ai.chinook`) (`docs/components/chinook.md`)

**Owner:** WP-B · **Status:** partial (flight status and supplying; no airfield healing, no combat drop or rappelling) · **Phase:** normal (disabled types processed: `held`)
**Zero Hour module:** `ChinookAIUpdate` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Update/AIUpdate/ChinookAIUpdate.cpp:979-1348, 1668`) · **Plan:** `docs/plans/milestone-5.md` sections 3.5, 6.7

## What it does

The supply truck AI for a helicopter, plus the flight status that makes orders wait for a take-off or a landing.

## Configuration (`ai.chinook`)

The truck fields (`maxBoxes` 8, `supplyCenterActionDelayMs` 2900 = 87 ticks, `supplyWarehouseActionDelayMs` 1200 = 36) and `upgradedSupplyBoost` 60 / `upgradedSupplyBoostUpgrade` (`zh.Upgrade_AmericaSupplyLines`, EA hard-codes the name at `:1671`). The template needs a `taxiing` locomotor set for landing to settle; without one landing and take-off end by timeout.

## State (hashed)

The truck's state, plus the flight status (`flying`, `landing`, `landed`, `takingOff`), the tick it began, and whether an order is stored.

## Behaviour

- **R1** Supplying needs nothing special: dock legs are direct moves at the unit's cruise height, and at the dock it comes down to a hover and climbs back (`docs/components/supply-visuals.md`); the unit is available for supplying while its container is empty (`used() === 0`, nobody waiting, not an Overlord-style container); without a container component it is empty.
- **R2** A delivery adds `upgradedSupplyBoost` money once, only while the player owns the upgrade (vector: 8 x 75 = 600, then 660).
- **R3** An order that arrives while landing or taking off is stored and replayed when the unit is idle again (`:1265`); `isIdle` is false while one is stored. An order that needs the air (move, attack, guard, dock, enter) while landed stores itself and starts the take-off; `stop` passes through unless a landing or take-off is under way.
- **R4** Landing switches to the `taxiing` locomotor set and holds the position; it is done at 1 unit above the ground or after 120 ticks. Taking off switches back to `normal`; done at 90 percent of the cruise height or after 120 ticks. A landed unit with nobody waiting to enter or leave takes off by itself.
- **R5** Contain (WP-C) lands the unit before an evacuation: `registerSupply` registers the `land` AI behaviour (`landBehaviourFactory`); the container's `isFreeToExit` runs it once, it starts the landing with `landChinook(obj)` and stays in force while `contain.hasObjectsWaiting()` is true, then ends and the idle landed unit takes off by itself. `takeOffChinook(obj)` and `chinookFlight(obj)` are exported for tests. Vectors: `tests/contain/contain.test.ts` GEN-C-C12 (a real Chinook), `tests/supply/supply.test.ts` (the behaviour alone), scenario `zh/m5-c-chinook-transport`.

## Interactions

As the truck. Reads `obj.slots.contain` (`used`, `hasObjectsWaiting`, `isOverlordStyle`), `locomotion.useSet`.

## Vectors

`tests/vectors/supply.json`, `tests/supply/supply.test.ts`; scenario `m5-b-chinook-loop` ($600 a trip, boxes 36 ticks apart, the center 87 ticks after the unit is admitted plus the short flight inside, $660 after the upgrade).

| Test | Pins | Fails when |
|---|---|---|
| 600 a trip, 36 apart, 87 at the center | R1, R2 | amounts or delays change |
| land, stay, take off, stored order runs | R3, R4 | the stored order is lost |
| available only when empty | R1 | the container check changes |

## Not covered

Healing at an airfield, `privateCombatDrop`, rappelling, `MOVE_TO_AND_EVAC` (all M6, the container work of WP-C uses the helpers above). The landing and take-off times are not EA's (its states are not ported): the timeout is a stand-in until the real taxi locomotor can be measured. A hover locomotor here overshoots its goal on momentum, which the dock behaviour compensates for (see dock.md).
