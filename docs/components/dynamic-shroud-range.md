# Component: `dynamicShroudClearingRange` (`docs/components/dynamic-shroud-range.md`)

**Owner:** WP-B · **Status:** ported (grid decals are presentation) · **Phase:** normal
**Zero Hour module:** `DynamicShroudClearingRangeUpdate` (`DynamicShroudClearingRangeUpdate.cpp:89-286`) · **Plan:** section 5.2

## What it does

The Spy Satellite ping, Spy Drone and Radar Van ping reveal ground in a circle that grows, holds and shrinks on a fixed timeline. The module publishes the range through `setShroudOverride` (`vision/lookRange.ts`), which the vision pass reads instead of the template's `shroudClearRange`.

## Configuration

`finalVision` (distance), `changeIntervalMs`, `shrinkDelayMs`, `shrinkTimeMs`, `growDelayMs`, `growTimeMs`, `growIntervalMs` (all ms become ticks).

## State (hashed)

phase, `stateCountDown`, `changeIntervalCountdown`, `current` range; `native` (captured at creation) is derived.

## Behaviour

1. R1: `total = shrinkDelay + shrinkTime` is counted down once per tick; deadlines `growStart = total - growDelay`, `sustain = growStart - growTime`, `shrinkStart = total - shrinkDelay`.
2. R2: phases: not started, growing (`+native / growTime` a tick), sustaining (`native`), shrinking (`-(native - finalVision) / shrinkTime` a tick), done (`finalVision`, one last publish, then sleep).
3. R3: the range is published only when the change-interval countdown runs out: every `growInterval` while growing, else every `changeInterval`; the first time on the first update.
4. R4: a failsafe tick `created + total` forces the done state.
5. R5: what the player sees follows the published range; a look outlives its circle by `UnlookPersistDuration`.

## Interactions

`vision/index.ts` reads `shroudRangeOf`; the Spy Drone's spawn belongs to WP-A's power.

## Vectors

`tests/vectors/dynamic-range.json` (the Spy Satellite ping block key for key; samples at hand-computed ticks), `tests/vision/dynamicRange.test.ts` DR1 (timeline) and DR2 (cells).

| Vector | Pins | Fails when |
|---|---|---|
| samples | the range at each listed tick | a deadline or the publish interval changes |

## Not covered

The decals; any reader of the range other than the vision pass.
