# Tick budget (`docs/components/tick-budget.md`)

**Owner:** WP-B · **Status:** done for `synthetic/stress-200`; the two-army skirmish measure waits on WP-A's `zh/m6-ai-usa-china-normal` · **Phase:** none (performance only; no behaviour changes)
**Plan:** `docs/plans/milestone-6.md` sections 2.2, 7.2, WP-B criterion 5. Mutation 19.

## The rule

A performance change may not change any recorded hash. Every synthetic and zh scenario carries `hashes` every 30 ticks, so `npm run scenario -- packages/sim/scenarios/synthetic` (34 scenarios) and the same on the `zh` directory with `--packs` are the gate; a changed hash is a bug in the optimisation, not a reason to re-record.

## Target and result

Target (plan 2.2): one tick, mean at most 4 ms and p95 at most 12 ms with two AI armies; the proxy that exists today is `synthetic/stress-200` (200 Crusaders attack-moving into each other, 900 ticks). `npm run scenario -- <file> --profile` prints the numbers; they include the runner's own bookkeeping and, in `max`, the one-off cost of building the world on tick 1.

| Step | mean | p95 | max |
|---|---|---|---|
| before (this branch before any path change; plan measured 6.7 / 31.9 / 53.5) | 6.64 ms | 31.5 ms | 54.7 ms |
| `perf(path)`: scan each footprint once per search slice, no allocation | 2.91 ms | 11.3 ms | 36.4 ms |
| `perf(path)`: inline the straight-line walk, memo the cells that stop it | 1.89 ms | 6.3 ms | 33.8 ms |
| `perf(path,spatial)`: allocation-free line passability and partition queries | 1.83 ms | 6.2 ms | 35.3 ms |

Steady state after the last step (own per-tick timer, setup excluded): p50 1.15 ms, p95 6.15 ms, p99 6.9 ms, slowest tick after tick 1 8.8 ms; tick 1 (building 200 objects and the grid) is 32 ms. Numbers move by 10 to 20 percent with machine load; the table rows come from consecutive runs on crichton.

## Where the time was

`--cpu-prof` of `stress-200`: 86 percent of the run was inside the pathfinder. A search expands about 3,300 cells (523 searches, 1.7 million expansions); every expansion first opens the straight 4-connected line from the expanded cell to the goal (EA `examineCellsCallback`), about 50 cells each, 86 million cell visits in all. Each visit scanned the unit footprint (`checkForMovement`: a result object and a list per call, `radius x radius` grid cells) although the same cells are scanned again by the next walk. 58 percent of the run was `checkForMovement` alone.

## What changed (all in `path/**` and `spatial/partition.ts`)

1. `scanMovement` is `checkForMovement` returning `MV_*` bits; no allocation. `checkForMovement` is now a wrapper over it (tests, the one other caller).
2. `AStar.movementAt` keeps the bits per cell for the length of one `run` slice. The unit grid cannot change inside a slice (a search moves nobody), and the footprint, mover and owner are fixed for the whole search; a new slice (next tick) starts empty because units move between ticks. This is what makes it hash-neutral; caching across slices would not be.
3. `AStar.lineBlockedAt` memoises, per cell and slice, the conditions that stop the straight-line walk whatever the costs are (not enterable for the mover, pinched, outside the human extent, held by an enemy or a stationary ally, cliff). `openStraightLine` inlines `iterateCellsAlongLine` and calls `lineCell`; the cost-to-goal uses the walk's own coordinates (no division per cell).
4. `linePassableCells` (used by path smoothing) scans with `scanMovement`.
5. `Partition.inRange` collects hits into two scratch arrays in (distance squared, id) order by insertion; a query made from inside a filter gets its own arrays.

Not done, and why: bounding the pathfinder per tick is already EA's 5,000 cells (`PATHFIND_CELLS_PER_TICK`); caching `inRange` results across a tick would change what mid-tick movers see; pathfinding smoothing and `followPath` are the next 20 percent (`linePassable` re-scans cells every tick for every moving unit) and cannot be cached without changing results.

## Vectors and tests

| Test | Pins | Fails when |
|---|---|---|
| `tests/path/hashNeutral.test.ts` "scanMovement is checkForMovement without the allocation" | 7,200 random scans (footprint radius 0 to 2, centre and corner, movers inside the grid or not, transient and ignored units, more than five allies) give the verbatim original's answer, every bit | the scan's logic differs from the original |
| `tests/path/hashNeutral.test.ts` "a search gives the same path with its caches as without" | 120 random searches in 25-cell slices, the units reshuffled between slices, equal status, end cell, cell counts, chain and cost with the caches on and off | **mutation 19**: a cache that outlives its slice (stale units), or a line-stop condition that is dropped |
| `tests/spatial/queryScratch.test.ts` | 300 random queries equal the plain implementation (with many equal distances), the returned array belongs to the caller, a filter that queries again does not trample the outer result | the tie-break by id, the nesting guard |
| the scenarios | every recorded hash | any optimisation that changes behaviour: dropping the ally-held stop from the line walk fails `attack-move`, `chokepoint`, `crusaders-vs-overlords`, `determinism` and `m5-a-factory-rally` |

## Not covered

Client frame rate.

## After integration (WP-B, WP-C and WP-D joined)

| Run | ticks | mean | p95 | max (tick 1 builds the world) |
|---|---|---|---|---|
| `synthetic/stress-200`, three runs | 900 | 1.86 to 1.89 ms | 6.1 to 6.3 ms | 33 to 36 ms |
| `zh/m6-ai-usa-china-normal`, two Normal AI armies on Tournament Desert | 54,000 | 0.161 ms | 0.43 ms | 41.9 ms |
| the same with two Hard AIs (no verdict, both armies stay up) | 54,000 | 0.33 ms | 0.68 ms | 41.9 ms |
| `zh/m6-ai-hard-vs-easy-swapped` | 36,000 | 0.106 ms | 0.28 ms | 35.5 ms |

The budget (mean 4 ms, p95 12 ms with two AI armies) holds with a wide margin; the two-AI games are two orders of magnitude under it because the armies are tens of units, not the 400 of `stress-200`. The first merged stress-200 runs read 2.1 ms: WP-C's `squishable` flag (`o.components.some(...)` in the pathfinder's unit info, built on every unit lookup of every search step) cost 8 percent; it is now looked up once per template (`path/queue.ts`), hash-neutral, and the number is back to WP-B's 1.83 to 1.89. No C module (fire, crush, horde, propaganda, healing, onCreate, fences) appears in a `--cpu-prof` of `stress-200`: the pathfinder is still 90 percent of it.
