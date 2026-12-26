# `heightDie`

**Owner:** WP-C · **Status:** ported (attached particles are presentation) · **Phase:** normal
**Zero Hour module:** HeightDieUpdate (`HeightDieUpdate.cpp:107-215`) · **Plan:** 6.2
Code: `combat/heightDie.ts`

## What it does
Kills an object (a falling shell casing, a crashing helicopter) when it drops to a height above the terrain.

## Configuration
`targetHeight`, `targetHeightIncludesStructures`, `onlyWhenMovingDown`, `snapToGroundOnDeath`, `initialDelayMs`.

## State (hashed)
`hasDied`, last position (3 x `f64`), `earliestDeath`.

## Behaviour
- H1 First update fixes `earliestDeath = tick + delay`; nothing happens before it.
- H2 Target = terrain height + `targetHeight`; with `includesStructures`, if the tallest structure within the bounding circle exceeds `targetHeight`, target = that height + terrain.
- H3 If `z < target` and (not `onlyWhenMovingDown` or z fell since the last update): snap to the terrain when `snapToGroundOnDeath` or below the terrain, then kill through the body.
- H4 Updates every tick until it has died.

## Vectors
`lifetime.test.ts` (heightDie section): from z 50 falling 2 per tick with target 5 dies on tick 23 (z = 4); a tower of height 30 under the object makes it die at z < 30 (tick 11); a rising object with `onlyWhenMovingDown` never dies.
| Vector | Pins | Fails when |
|---|---|---|
| tick 23 | H3 strict `<` | comparison or order changes |
| structure case | H2 | structures ignored |

## Not covered
Attached particle systems, bridge layers, contained objects.
