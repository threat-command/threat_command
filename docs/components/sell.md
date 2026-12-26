# Component: Sell (`BuildAssistant.sell`, the sell list) (`docs/components/sell.md`)

**Owner:** WP-B · **Status:** ported · **Phase:** scheduler step 5b (`services.buildAssistant.step()`)
**Zero Hour module:** `BuildAssistant::sellObject` and `update` (`GeneralsMD/Code/GameEngine/Source/Common/System/BuildAssistant.cpp:176-290, 1499-1603`) · **Plan:** `docs/plans/milestone-5.md` section 3.4 row 6

## What it does

Selling a structure takes 180 ticks: the building sinks into the ground and, at the end, the owner is paid and the object destroyed.

## Configuration

Template `cost.refund` (0 = none, then `GameData.sellPercentage` x the build cost, truncated), `GameData.sellPercentage` 0.5. Constants: scaffold delay 45 ticks, countdown 90 ticks per 100 percent.

## State

World-level sell list (newest first): object id and the tick the sale began. Per object: `constructionPercent`, status `sold` and `unselectable`, conditions `partiallyConstructed`, `activelyBeingConstructed`, `sold`. The list is part of the state hash (nothing is written when it and the healing claims are empty).

## Behaviour

- **R1** `sell(obj)` (a `sell` command needs a `sell` button in the object's command set; the world already checked the owner): only a complete, living structure not already being sold. The percent is set to `fround(99.9)`, the object is pushed to the front of the list, scaffold conditions and status `sold` / `unselectable` are set, production is cancelled and refunded (`slots.production.cancelAll(true)`), every component's `onSold` runs (containers decide about passengers), the AI is stopped (`:1499-1603`).
- **R2** Each tick for each entry, front to back: a missing or destroyed object leaves the list. Once `tick - sellTick >= 45` the percent falls by `fround(100 / 90)`; crossing 0 clears the scaffold conditions and sets `sold` (`:215-241`).
- **R3** At percent `<= -50`: the owner is paid the template's `refund` if it is not 0, else `trunc(calcCostToBuild x sellPercentage)` (reason `sell`); production is cancelled again; `sold {id, refund}` is emitted; the object is destroyed; the entry leaves (`:250-287`).
- **R4** The sale pays on tick `sellTick + 179` and the object is removed by the next tick's destroy step: 45 + 135 = 180 ticks after the order.
- Deliberately not done at the start of the sale: power. The building keeps counting for its owner's energy until it is destroyed (EA drops it at destruction; plan 6.5 marked this unverified).

## Interactions

Services `economy` (cost, deposit), `buildAssistant`; slots `production` (WP-A), `ai`; hook `Component.onSold`; events `sold`, `moneyChanged`, `objectDestroyed`; the `sell` and `cancelBuild` handlers are WP-A's (`commands/handlers.ts`): `sell` goes through `buttonStatus` (a `sell` button, not disabled for a reason that blocks it) and then calls `buildAssistant.sell`; `cancelBuild` calls `buildAssistant.cancelConstruction`.

## Vectors

`tests/vectors/construction.json` `sell` block (the 45 + 135 arithmetic) read by `tests/construction/sell.test.ts`; scenario `m5-b-sell` (money $300 + $400 on tick 184, the objects destroyed on 185).

| Vector | Pins | Fails when |
|---|---|---|
| barracks 300, center 400 | R3 refund choice | the template refund is ignored (mutation 17: the center would pay 1000) |
| percent 99.9, flat for 45 ticks, then 100/90 | R2 | the delay or the step changes |
| destroyed 180 after the order | R4 | either constant changes |

## Not covered

Mines owned by the structure, parked aircraft (M6), the rebuild-hole of GLA structures.
