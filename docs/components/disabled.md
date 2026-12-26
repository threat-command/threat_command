# Kernel: disabled flags and the scheduler rule (`docs/components/disabled.md`)

**Owner:** orchestrator (phase 0 of Milestone 5) · **Status:** ported · **Phase:** kernel (`core/scheduler.ts`, `core/world.ts`)
**Zero Hour source:** `GameLogic.cpp:3702`, `UpdateModule.h:178`, `DisabledTypes.cpp`, `Object.cpp:3794` (`friend_adjustPowerForPlayer`), `Object.cpp:3814` (`onDisabledEdge`) · **Plan:** `docs/plans/milestone-5.md` sections 3.8, 5.1

## What it does

An object can be disabled by one or more of 13 types (low power, EMP, held, hacked ...). While it is, the scheduler skips the updates of its
modules unless the module is one that keeps running under that disabled type. The player's brown-out uses it: every `powered` object is disabled
`underpowered`, so a Patriot battery with no power holds fire because its AI never runs.

## Types

`DISABLED_NAMES` in `@threat-command/packs/sim`, EA order, one bit each in `SimObject.disabled` (one `u32` word, `DISABLED_WORDS`):
`default hacked emp held paralyzed unmanned underpowered freefall awestruck brainwashed subdued scriptDisabled scriptUnderpowered`.
Append-only, like the model-condition names.

## Rules

- **R1 (scheduler).** A component's `update` is collected for a tick only if the object has no disabled flag, or the flags intersect the component's
  processable set. A skipped component keeps its due tick, so it runs on the first tick after the object is enabled.
- **R2 (processable sets).** The set is `ComponentFactory.disabledTypesToProcess`: absent means none, `'all'` every type, or a list. M4 values (EA headers):
  `ai.basic`, `ai.transport`, `ai.jet` process `held`; `physics`, `slowDeath.*` process all; everything else none. `production` (WP-A) reads its own
  `disabledTypesToProcess` config field, default `held`.
- **R3 (re-check).** The check is repeated just before each update runs, so a module disabled earlier in the same tick does not run.
- **R4 (`World.setDisabled(obj, type, on)`).** Sets or clears one bit. When the overall state changes (first flag set, last flag cleared) every component's
  `onDisabledEdge(ctx, becomingDisabled)` is called in module order, then the economy re-counts the object if it is a producer (R5). No change, no call.
- **R5 (power).** A disabled **producer** (template energy production above 0) does not count towards its owner's energy; a disabled consumer still does
  (EA `Object.cpp:3796`: "disabledness only affects producers"). `Economy.producerDisabledEdge` removes or restores it; `objectEnergy` skips a disabled producer.
- **R6 (hash).** The disabled word is part of the object's hashed state.
- **R7 (special powers).** An edge of any disabled type but `held` pauses every special power of the object (`slot.pause(true)`, counted per type), and clearing the type unpauses it (EA `Object::setDisabled`
  `Object.cpp:2121`, `clearDisabled` `Object.cpp:2279`, `pauseAllSpecialPowers` `Object.cpp:2359`). A superweapon whose building is underpowered, EMPed, hacked or subdued therefore does not count down: it is ready
  after the time it was off. Scenario `u2050/power/low-power-superweapon` (the Orbital Lance is ready at 8200, not 7200, after 1000 ticks off).

## Interactions

- `Economy` sets `underpowered` on every `powered` object of a player on the brown-out edge, and on a `powered` object created or completed during one.
- `Component.onDisabledEdge` is where WP-B's dozer cancels its task (`Object.cpp:3820`) and where radar and power modules adjust their counts.

## Vectors

`tests/core/disabled.test.ts` (unit: processable masks, the scheduler rule, edges, the hash) and the scenarios `synthetic/m5-p0-patriot-unpowered`
(zero shots from a browned-out Patriot) and `m5-p0-patriot-powered` (the same with a power plant: it shoots). Mutation 1 of the plan (the scheduler ignores
`disabledTypesToProcess` and runs disabled objects): fails the scheduler tests and the unpowered scenario (`weaponFired` count 0).
