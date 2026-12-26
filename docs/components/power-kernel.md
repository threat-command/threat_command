# Special-power and science kernel, `changeOwner`, named objects, `purchaseScience`

**Owner:** orchestrator (Milestone 6b phase 0, decision M6b-D1) · **Status:** ported · **Phase:** step 6c (after the vision step), commands in the command phase
**Zero Hour source:** `SpecialPowerModule.cpp`, `Player.cpp` (`getOrStartSpecialPowerReadyFrame`, `resetOrStartSpecialPowerReadyFrame`, `addScience`, `attemptToPurchaseScience`, `isCapableOfPurchasingScience`, `findMostReadyShortcutSpecialPowerOfType`), `Object.cpp` (`setTeam`, `defect`, `onCapture`), `ScriptEngine.cpp` (`addObjectToCache`) · **Plan:** `docs/plans/milestone-6b.md` section 9
Code: `power/kernel.ts` (service, slots, hash), `power/updateSlot.ts`, `commands/powers.ts` (handlers), `commands/availability.ts` (`powerButton`, `shortcutButton`, `powerTargetVerdict`), `player/science.ts`, `player/economy.ts` (`purchaseScience`, `addScience`), `core/world.ts` (`changeOwner`, `named`, `transferName`)

## What it does
The work packages' `power.*` modules (WP-A) register one `PowerSlot` each with `world.powers.register(object, powerId, hooks, options)`. The kernel owns everything that is not the effect: the timers (a shared-synced power's table per player, a module's own countdown), the pause count, the science that wakes a module, the readiness event, the initiation, `mostReady` for the shortcut, and the hash. A module only implements `initiate(target, source)`.

## Rules
- K1 A module on a finished object starts recharging at creation (`ready = now + reloadTicks`) unless its power is shared-synced. A shared power uses the PLAYER's table: `getOrStart` adds an entry at `now` when none exists (so it is "ready" from the first look, until the first use: an EA quirk the scenarios use through `ready`, not `readyAtTick`), `resetOrStart` adds `now` when none exists and `now + reload` otherwise.
- K2 `onSpecialPowerCreation` (a building finished, a science bought): recharge; a shared power is expressly set ready now; paused again if `StartsPaused`.
- K3 A science grant runs `onSpecialPowerCreation` on every module of the player whose power needs it, then `setReadyTick(now)`: the purchase makes the power ready at once.
- K4 `isReady`: a shared-synced power by the player's table, ignoring pause; any other when not paused and `readyTick < now`. A pause shifts `readyTick` by the ticks spent paused; the percent is f32, 0.99999 when paused at ready.
- K5 `mostReady(player, power)`: the first module ready, else the lowest ready tick; a disabled module counts as `UINT_MAX - 10`; script-only, unfinished, sold and dying modules are skipped.
- K6 `markTriggered` order: emit `specialPowerFired`, make the view object, then recharge (EA's "do BEFORE recharge").
- K7 Step 6c emits `specialPowerReady` once per module when readiness flips to ready.
- K8 The hash adds nothing while no module or table entry exists, so a world without powers hashes as it did.
- K9 Refusals (command phase): `noScience` (the player does not own the power's `requiredScience`; the check lives in the button population, not the module), `notReady`, `sourceDisabled`, `invalidTarget`, `noPurchasePoints`; `purchaseScience` tests in EA's order: already owned, prerequisites, cost 0 (not purchasable), points.
- K10 `upgrade.unpausePower` calls `slot.pause(false)` on the matching modules of the object.

## `World.changeOwner(object, player, reason)`
`setTeam` plus `onCapture`: the old owner loses the object's energy, radar and power contributions (`objectEnergy(obj, false)`; an unfinished object counts for nothing), the owner switches, the new owner gains them, an `underpowered` flag from the old owner's brown-out is cleared, components that hold economy state `reacquireEconomy`, the object's AI idles, every component's `onOwnerChanged(ctx, from, to, reason)` runs, and `ownerChanged` is emitted. `reason: 'defect'` first cancels and refunds all production (to the old owner); a plain capture leaves the queue running for the new owner. A no-op for an unknown player, the same owner or a destroyed object.

## Named objects
`MapPlacement.name` and scenario `objects[].name` become `SimObject.name`. `world.named(name)` is the first LIVE object with that name (EA keeps the first; a later object takes a dead one's name); `transferName(from, to)` moves it (a replaced object keeps its name).

## Vectors
| Vector | Test | Pins |
|---|---|---|
| two centres, one shared power: purchase at 100 makes both ready, a fire at 200 makes both not ready until `200 + 7,200` | `tests/power/kernel.test.ts`, `synthetic.m6b-p0-shared-timer` | K1, K3, K4 |
| a power with its own timer and a science: refused (`noScience`) at 50, ready at the purchase tick 100, ready again 7,200 after the fire | `synthetic.m6b-p0-gated-power` | K3, K9 |
| pause for 300 ticks moves `readyTick` by 300 | `kernel.test.ts` | K4 |
| `changeOwner` moves a 5-power plant and the radar | `tests/power/changeOwner.test.ts` | owner change |

Mutations shown to fail these tests (shared timers made per module, a purchase that does not make the power ready now, a pause that does not shift the ready tick, a purchase that ignores prerequisites, `changeOwner` leaving the old owner its power or not giving it to the new owner) are listed in the commit that re-recorded the missile hashes.

## Not covered
The module effects (WP-A), the buttons' client rendering (WP-D), the view object's vision (WP-A, `power/viewObject.ts` is a stub).
- K10 Timed disables (WP-A, additive): `PowerService.setDisabledUntil(obj, type, until)` sets the disable now and clears it at the end of tick `until - 1`; a disable is never shortened; the table is hashed only while one is pending.
