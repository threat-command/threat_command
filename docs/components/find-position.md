# Component: Find position (`findPositionAround`) (`docs/components/find-position.md`)

**Owner:** WP-B · **Status:** ported (the `FPF_*` flags EA has beyond the ones below are not needed by M5 callers) · **Phase:** not a component (a function: `spatial/findPosition.ts`)
**Zero Hour module:** `PartitionManager::findPositionAround` and `tryPosition` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/PartitionManager.cpp:3709-3961`) · **Plan:** `docs/plans/milestone-5.md` sections 3.9, 6.7

## What it does

Finds a free spot around a point: the dozer's work position, a docker's waiting place at a dock, the start units around a start building, a truck's regroup spot. It walks rings 5 units apart, from `minRadius` out to `maxRadius`, and returns the first sample that is free.

## Configuration

`FindPositionOptions` in `contracts.ts`: `minRadius`, `maxRadius`, `startAngle` (radians, or `'random'` for the logic RNG), `pathableFrom` (an object that must be able to path to the spot), `ignore` (an object id the overlap test skips), `surfaces`, `noObjectOverlap` (default on). `findPositionAroundZ` adds EA's `maxZDelta` (default: any); the dozer passes 10.

## State

None. `startAngle: 'random'` draws one `rng.real(0, 2 pi)` from the logic stream.

## Behaviour

- **R1** A center outside the map's full extent is a scripted setup: it is returned as it is (`:3900`).
- **R2** The start angle is the given one or a random one (`:3910`).
- **R3** For `dist = minRadius; dist <= maxRadius; dist += 5` (float32): the angle spacing is `2 pi` on the first ring and `(5 / (dist + 1)) * (2 pi / 6)` on the others; the ring has `ceil((2 pi / spacing) / 2)` samples (`:3917-3938`).
- **R4** Sample `i` is tried at `start + spacing * i`, then (for `i > 0`) at `start - spacing * i`: left, right, left ... (`:3939-3954`).
- **R5** A sample is rejected on: a height difference over `maxZDelta` from the center; a cliff cell or an impassable cell or a point off the grid; water for a ground search (a water search wants water only, an air search ignores both); any object whose footprint overlaps a probe sphere of radius 5 (the `ignore` object, destroyed and contained objects, and the `pathableFrom` object excepted); a spot `pathableFrom` cannot reach (checked last, it is the costly one) (`:3709-3871`).
- **R6** No sample on any ring: null.
- The float32 arithmetic (`Math.fround` on the ring distance, spacing, sample count, angle and position) follows the C++ `Real`.

## Interactions

Reads `world.map.fullExtent`, `services.terrain` (height, water), `services.pathfinder` (cell types, `reachable`), `services.partition.inRange`. Callers: the dozer (`ai/dozer`), docks (`dock/dockCore.ts` approach points), the truck's regroup, `setup/skirmish.ts` (WP-D).

## Vectors

`packages/sim/tests/vectors/findPosition.json`, computed by an independent float32 implementation written from the C++ (not the sim). `tests/findPosition/findPosition.test.ts` reads it and adds the rule tests (random start angle, off-map, ignore, contained objects, water, height jump).

| Vector | Pins | Fails when |
|---|---|---|
| free ground, min radius 20, start angles | R2, R3 first ring | ring zero or the start angle is wrong |
| inside a 40 x 40 box: 25 east / 25 north / start 45 / 200 degrees | R3 spacing, R4 order, R5 overlap with the strict `<` | rings 10 apart (mutation 20), right side before left (mutation 19) |
| second box, circle obstacle | R5 overlap shapes | the probe radius or the overlap test changes |
| nothing within max, max too small, min = max | R6, single ring | the ring loop bounds change |

## Not covered

`FPF_USE_HIGHEST_LAYER` (bridges, M3b), the relationship flags (`FPF_IGNORE_ALLY_OR_NEUTRAL_UNITS` ...), `FPF_CLEAR_CELLS_ONLY`. The overlap test is 2D (EA also compares heights).
