# Component: `baseRegenerate` (`docs/components/base-regenerate.md`)

**Owner:** WP-C · **Status:** ported · **Phase:** normal · processes `underpowered`
**Zero Hour module:** `BaseRegenerateUpdate` (EA spells the file `BaseRenerateUpdate.cpp`, lines 62 `onDamage`, 86 `update`) · **Plan:** `docs/plans/milestone-5.md` section 3.8

## What it does

Buildings mend themselves: `BaseRegenDelay` after the last damage they heal `3 x maxHealth x rate / 30` every 3 ticks until whole.

## Configuration

None on the module; the rate and the delay are `gameData`: `baseRegenFractionPerSecond` (stock 0.003) and `baseRegenDelayTicks` (stock 90).

## State

None hashed (the schedule is the component's next-call tick, which the world hashes).

## Behaviour

- R1 *Amount.* `fround(fround(3 x fround(maxHealth x fround(rate))) / 30)`, in float32 steps as EA's `Real` (1000 HP at 0.003 is 0.3).
- R2 *onDamage.* A hit that is not healing sets the next update to `now + BaseRegenDelay` (an absolute set: a later hit pushes it out again); with a rate of 0 the module sleeps for good. Healing never reaches `onDamage` (the body reports only health lost).
- R3 *update.* A rate of 0: asleep. Under construction: try again next tick. Being sold: asleep for good. Body missing, inactive, or at full health: asleep until damaged. Otherwise heal R1 (type `healing`, so the armour's coefficient applies) and sleep 3 ticks.
- R4 *Disabled.* The module updates while `underpowered` (a building off the grid still mends) and not under any other disabled type.

## Interactions

Slots: `body`. Hooks: `onDamage`. Status: `underConstruction`, `sold`.

## Vectors

`tests/vectors/heal.json` (`baseRegenAmount`, `baseRegenTimeline`), `tests/heal/heal.test.ts` (GEN-C-H1 to H6), scenarios `m5-c-heal` (synthetic and zh: a 1000 HP barracks at 940 until 90 ticks after the hit).

| Vector | Pins | Fails when |
|---|---|---|
| GEN-C-H2 | R2: 900 at +89, 900.3 at +90, 903 at +119, 930.3 at +390 | the delay is not applied (mutation 20: a hit wakes the module at once) |
| GEN-C-H3 | R2 absolute set | the delay is shortened by a second hit |
| GEN-C-H5 | R3 construction and sale | the module heals a building under construction |
| GEN-C-H6 | R4 | `underpowered` stops it |

## Not covered

Nothing.
