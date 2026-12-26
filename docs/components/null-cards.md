# Component: `power.nullCard` (Lean Draw, Overclock) (`docs/components/null-cards.md`)

**Owner:** 2050 FI-7 slice N · **Status:** new, not a Zero Hour module · **Plan:** `docs/plans/2050-fi7-powers.md` section 4 (N) and section 7 question 3
**Code:** `packages/sim/src/upkeep/cards.ts` (the component), `packages/sim/src/player/economy.ts` (`startPowerCard`, `effectiveProduction`, `effectiveConsumption`, `applyCards`, the tier-0 rule in `brownOutChanged`), `packages/sim/src/aiplayer/doctrine/nullCards.ts` (the AI pass), `packages/packs/src/simComponents2050.ts` (the config type)
**Tests:** `packages/sim/tests/u2050/fi7-null-cards.test.ts`, `packages/sim/tests/aiplayer/nullCardsAbilities.test.ts`, scenarios `u2050/powers/null-directive/*` with `tools/content/tests/fi7-null-cards.scenario.test.ts`

## What it does

The Null Directive's level-1 and level-2 cards are no-target powers (Reroute was removed 2026-11-25; its effect and tests went with it) pressed on the Core. Each changes how the player's power is *counted* for a while; none changes the objects.

| Card | Level | Effect | Config |
|---|---|---|---|
| Lean Draw | 1 | the draw of the player's **units** is halved (a structure's draw is not) for 60 s | `effect: leanDraw`, `seconds: 60` |
| Overclock | 2 | power output is doubled for 30 s, then the power plants read 0 for 15 s | `effect: overclock`, `seconds: 30`, `offlineSeconds: 15` |

Overclock's offline time is the recommended answer to plan question 3: a boost with a price, so the card is a bet during a fight and not free power.

## Configuration

`power.nullCard` on the Core: `{ specialPower, effect, seconds, offlineSeconds }`. `offlineSeconds` is at least 1 for `overclock` and 0 for the others (the packs validator refuses anything else). The type is last in `SIM_COMPONENT_TYPES_U2050` and the factory is registered only for content that configures it (`parts/u2050.ts`).

## State and hash

`PlayerState.powerCards` exists only while an effect runs: `{ leanUntil, overclockUntil, offlineUntil, rawProduction, rawConsumption, unitDraw }`. The `*Until` fields are absolute ticks (an effect started at tick `t` for `s` seconds holds on ticks `t` .. `t + 30 s - 1`, and its end is read on tick `t + 30 s`); `rawProduction`, `rawConsumption` and `unitDraw` are the plain totals the economy keeps while the cards change what `energyProduction` and `energyConsumption` show. The record is hashed (tag `0x60`) and saved only while it is set, so a world that never presses a card hashes as before; it is deleted on the tick of the last end.

## Behaviour

1. **R1 Lean Draw:** `energyConsumption = rawConsumption - floor(unitDraw / 2)`. A unit that joins during the effect adds to `unitDraw` (and to the raw total), a unit that dies leaves both.
2. **R2 Overclock:** `energyProduction = 2 * rawProduction` until `overclockUntil`, `0` until `offlineUntil`, `rawProduction` after. A plant that finishes during either window joins `rawProduction`, so it counts doubled in the first and from its end in the second.
3. **R3 Refusals:** a press is refused (no effect, no reload) while the last Overclock or its offline time runs. A second Lean Draw keeps the later end and does not stack.
4. **R4 Ends:** the economy re-reads its totals on each end tick (`step()`), so tiers and the penalties of objects (radar, defences) come back on the tick the effect ends.

## AI rule (`nullCards.ts`)

- Lean Draw at brown-out tier 1 or worse that has held for 5 s (150 ticks), not again while it runs.
- Overclock in deficit while engaged and not within 30 s of the side's own Blackout.

The plan buys Lean Draw at rank 2 and Overclock at rank 3 (`tools/content/ai/build-orders/null-directive.json`), so Stalker Firmware (level 1) is the alt-row card of the power gate (`packages/mapkit/tests/aiPowers.test.ts`).

## Vectors

| Test | Pins | Fails when |
|---|---|---|
| `fi7-null-cards.test.ts` Lean Draw | demand 7 to 4, the structure's draw stays, the end tick | the halving, the unit accounting or the end is broken |
| `fi7-null-cards.test.ts` Overclock | 10 to 20 to 0 to 10, the plant that finishes inside each window | the offline branch of `effectiveProduction` is removed or `addProduction` skips the raw total |
| `fi7-null-cards.test.ts` save and load | restored hash equal, then the same end ticks | `powerCards` is left out of the save |
| scenario `lean-draw` / `overclock` | the same on the real rules with a Sentinel and radar, a checkpoint inside each effect | one effect's seconds are changed in the rules |

## Not covered

The cards' icons and panel text (slices I and P); the player-facing countdown of an effect in the HUD.
