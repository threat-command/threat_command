# `lifetime`

**Owner:** WP-C · **Status:** ported · **Phase:** normal
**Zero Hour module:** LifetimeUpdate (`LifetimeUpdate.cpp:49-98`) · **Plan:** 6.2
Code: `combat/lifetime.ts`

## What it does
Kills the object (through its body, so die modules run) after a random time.

## Configuration
`minLifetimeMs`, `maxLifetimeMs`.

## State (hashed)
`dieTick f64`, `done bool`.

## Behaviour
- L1 At creation `delay = ceil(ms*3/100)` of min/max; a range draws `rng.int(min, max)`, a single value draws nothing; delay below 1 becomes 1. `dieTick = createTick + delay`.
- L2 At `dieTick` the object is killed: `body.kill()` (unresistable, death type normal, no killer), else `world.kill`.

## Interactions
Calls `body.kill`; emits `objectDied`.

## Vectors
`lifetime.test.ts`: 1000 ms is tick 30; 300 objects at 1000-2000 ms die in [30, 60]; 0 ms lasts one tick.
| Vector | Pins | Fails when |
|---|---|---|
| fixed 1000 ms dies on tick 30 | L1/L2 | off-by-one or conversion |

## Not covered
Hulk lifetime override, `setLifetimeRange` at runtime.
