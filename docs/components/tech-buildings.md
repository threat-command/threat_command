# Component: tech buildings (`docs/components/tech-buildings.md`)

**Owner:** WP-B · **Status:** ported · **Phase:** normal
**Zero Hour modules:** `TechBuildingBehavior`, `AutoDepositUpdate` (`:105-216`), `CostModifierUpgrade`, `OCLUpdate` (`:124-250`) · **Plan:** section 5.5

## What it does

The neutral buildings of the stock maps that a player takes by capture: the Oil Derrick pays money, the Oil Refinery makes vehicles cheaper, the Reinforcement Pad sends a vehicle every two minutes, the Supply Drop Zone sends supplies.

## Configuration

`techBuilding` (none); `autoDeposit`: `depositTimingMs`, `depositAmount`, `initialCaptureBonus`, `actualMoney`, `upgradedBoost[{upgrade, boost}]`; `upgrade.costModifier`: mux upgrade, `effectKindOf`, `percentage`; `periodicSpawn`: `minDelayMs`, `maxDelayMs`, `ocl`, `createAtEdge`, `factionTriggered`, per-side OCL list.

## State (hashed)

autoDeposit: next deposit tick, award flag, initialised flag, deposited total. periodicSpawn: next tick, last owner colour, started flag. The player cost-change table is hashed with the player.

## Behaviour

1. R1 `techBuilding`: the `captured` condition follows "owned by a player"; on death it goes back to the neutral player (TB4).
2. R2 `autoDeposit`: a finished building owned by a player deposits `depositAmount` (+ the first matching `upgradedBoost`) every `depositTiming` (TB1, TB3). The capture bonus is paid once, only after the first period has run (TB1, TB2); taking the building restarts the period. A neutral building pays nobody.
3. R3 `upgrade.costModifier`: once executed, the owner's cost for objects of `effectKindOf` changes by `percentage` (800 -> 720 for -10%); it moves with the building on capture, goes on death, and two do not stack (TB5).
4. R4 `periodicSpawn`: every `min..max` delay it runs an OCL (at the nearest map edge with `createAtEdge`); the first period only starts the timer; faction-triggered ones wait for an owner and run the owner's side's OCL (TB6, TB7): the list entry names the owner's faction template id (what the importer writes) or its side, and the list runs with the building's own position as the target so a DeliverPayload list flies to the building (TB6b).

R5 (`cashReceived`). A deposit of `autoDeposit` and a `crate.money` a structure took in each emit `cashReceived {player, source, amount}` (the building, for the client's floating `+$N`; the owner's business, so it is not sent to others). It changes no state.

2050: the Argent Drop Pad (`periodicSpawn` on `u2050.OCL_DropPadDelivery`: every 24 s a cargo drone flies in from the nearest map edge and drops a `u2050.DropPadCrate`, a `crate.money` of 300 that only a `cashGenerator` building takes, over the pad) and, until FI-6c-12, the Fray Bazaar (`autoDeposit`, 100 every 12 s; now the Scrapyard's Sell Scrap toggle, `exchange.md`).
Scenario `u2050/abilities/drop-pad-cash` (the `bazaar-income` scenario went with the passive income).

## Interactions

Player money and cost-change table (`player/economy.ts`), `changeOwner` (`onOwnerChanged`), `onCreate.grantUpgrade` (the refinery grants itself), the OCL runner.

## Vectors

`tests/vectors/tech.json`, `tests/tech/tech.test.ts` (TB1..TB7).

| Vector | Pins | Fails when |
|---|---|---|
| derrick | 12,000 ms period, 200, bonus 1,000, +20 boosted | deposits start before capture (mutation 16, TB1) |
| refinery | -10% vehicles | the cost table is not applied |
| pad | 3,600-tick period | the first-period rule changes |

## Not covered

Floating cash text and pulse FX (presentation); `getCountdownPercent` has no reader yet; Hospital and Repair Bay heal through M5's `autoHeal`.
