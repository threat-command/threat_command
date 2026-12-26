# `deletion`

**Owner:** WP-C · **Status:** ported · **Phase:** normal
**Zero Hour module:** DeletionUpdate (`DeletionUpdate.cpp:50-100`) · **Plan:** 6.2
Code: `combat/deletion.ts`

## What it does
Removes the object after a random time with no death: die modules do not run and no `objectDied` is emitted.

## Configuration
`minLifetimeMs`, `maxLifetimeMs` (same rolling rule as `lifetime`).

## State (hashed)
`dieTick f64`, `done bool`.

## Behaviour
- X1 Roll the delay as in `lifetime` L1.
- X2 At `dieTick`: `world.destroy` (removal at the end of the tick, `objectDestroyed`).

## Vectors
`lifetime.test.ts` (deletion section): 1000 ms removes on tick 30 with no `objectDied` and no OCL events from a death module; 300-600 ms spreads over ticks 9-18.
| Vector | Pins | Fails when |
|---|---|---|
| no death events | X2 | deletion routed through kill |

## Not covered
Nothing beyond the debug "criss-cross" geometry of the original.
