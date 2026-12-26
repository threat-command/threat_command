# Component: pathfinder (`docs/components/pathfinder.md`)

**Owner:** WP-B · **Status:** partial (no hierarchical pre-pass, walls, rubble, crushing, patching; bridges and layers since Milestone 3b) · **Phase:** step 3 of the tick
**Zero Hour module:** `Pathfinder` (`GameLogic/AI/AIPathfind.cpp`): classification 4509-4684, `examineNeighboringCells` 6121, `internalFindPath` 6462, `examineCellsCallback` 6020, `Path::optimize` 474, `computePointOnPath` 756, `adjustDestination` 5355, `processPathfindQueue` 5881 · **Plan:** `docs/plans/milestone-4.md` sections 3.3, 7

## What it does

Turns the map into a grid of 10-unit cells, finds paths over it with EA's A*, smooths them, and keeps track of which unit stands in or is heading for which cell. Files: `path/grid.ts` (cells), `classify.ts`, `zones.ts`, `astar.ts`, `optimize.ts`, `path.ts` (path object and follow-the-path query), `goalCells.ts`, `queue.ts` (the service, `createPathfinder`), `groupDest.ts`, `aircraft.ts`, `obstacle.ts`, `debug.ts`.

## Classification

Per cell: stored or derived cliff bit, then water if any of the four corners is under water (water wins). **Growth:** every clear cell touching (8 neighbours) a cliff or impassable cell becomes a cliff and keeps a `pinched` mark. **Ring:** every clear cell still touching a cliff is marked `pinched`. A 1-cell cliff becomes a 3x3 block inside a 5x5 pinched square; a 6-cell wall gap leaves 2 plain rows. Obstacle cells (object footprints; box sampled every 5 units, circle by radius) take EA's local repair: a clear cell with fewer than 2 orthogonal or 4 total clear neighbours becomes impassable, clear cells beside an obstacle are pinched.

## A* (verified in source)

- **Costs:** orthogonal 10, diagonal 14; turn 4 / 8 / 16 for 45 / 90 / 135 degrees (from the cell before the parent); a pinched cell costs +14 in `costSoFar` and **+10 more** in the neighbour scan (24; the plan's table said 14); a non-pinched cliff cell +98 when the height step is under 10; a stationary ally in the footprint +42 and flags the route; a moving ally within 10 cells of the start +42 (neighbour scan only); an obstacle cell +1000; a `tunneling` start allows invalid cells at +100.
- **Heuristic** `10 max(dx, dy) + 10 min(dx, dy) / 2` (integer division). Attack: `10 sqrt(dx^2 + dy^2) - attackDistance / 2`, floored at 0.
- **Open list:** lowest total first; ties pop first in, first out (mutation 4).
- **Labelling:** a neighbour already on the open or closed list is skipped; cells are never relaxed (EA's later "better cost" branch is unreachable).
- **Diagonals** are examined only if one of the two adjacent orthogonal neighbours was examined and valid in the same expansion (mutation 6); an orthogonal skipped because it was already listed does not count.
- **Straight-line shortcut:** before the neighbour scan the 4-connected Bresenham line from the expanded cell to the goal is opened at **5 per cell** until the first invalid, pinched, cliff or unit-held cell, so a free line costs 5 per cell (a 4-cell line costs 20, not 40). It may re-open closed cells at a better cost.
- **Footprint:** radius and centring from the bounding circle (`footprintOf`: diameter in cells, odd = centred on a cell, at most radius 2); a window leaving the map is invalid; units in the window: stationary ally +42, enemy blocks, infantry passes infantry, an ally without AI blocks. Humans may not leave the playable extent.
- **Budget and cap:** 30,000 cell infos (`SEARCH_CELL_CAP`, verified `CELL_INFOS_TO_ALLOCATE = 30000`); past it the search stops expanding, drains the open list, and a search that did not reach the goal ends `exhausted` with a partial path to the closed cell nearest the goal. Attack searches stop expanding after 2,500 cells.

## Queue and budget

Requests are served first in, first out; 5,000 cells per tick (`PATHFIND_CELLS_PER_TICK`; verified `PATHFIND_CELLS_PER_FRAME = 5000`), queue of 511. EA always finishes the request it started; here the search is resumable: it pauses when the tick's total reaches the budget and continues next tick with the same result. An object asking again replaces its pending request. Results: `ready` (a path, possibly `partial`), `unreachable`, `failed`.

## Path building and smoothing

Goal cell backs off one cell if pinched and the cell before it is not; nodes are cell centres (centred footprint) or `+0.05` (even footprint); the unit's own position starts the path. Smoothing: from each anchor try the farthest node (up to the first node that may not be optimised), step back until the 4-connected line is clear of units, pinched cells and invalid terrain; accept anyway a single diagonal step (|dx| = |dy| = 10) or a run of exactly horizontal, vertical or diagonal raw steps (EA's `mightBePassable`, ported with its reuse of the integer deltas).

## Unreachable goals

Zones (4-connected same-type regions, merged per locomotor surface set: ground+cliff, ground+water, terrain-ignoring-buildings) answer `reachable` in O(1). A goal that is invalid, taken, or in another zone sends the path to the nearest free cell of the unit's own zone found by EA's spiral (`adjustToPossibleDestination`), flagged `unreachable`. EA runs a full `findClosestPath` search instead; this is simpler and deviates when the nearest cell by spiral is not the nearest by distance.

## Goal and position cells

`claimGoal` (EA `adjustDestination` + `updateGoal`): the nearest cell (square spiral: right 1, up 1, left 2, down 2, right 3 ..., at most 400 cells) whose whole footprint is free of other units' goals, not a cliff, reachable and (humans) inside the extent. Second claimant of a point with a 3x3 footprint lands at `(+30, -20)`. Position cells follow each unit. A cell is "stationary" when its goal and position unit are the same.

## Vectors

`tests/vectors/pathfinder.json` (read by `tests/path/vectors.test.ts`), derivations in `tests/path/astar.test.ts`, `classify.test.ts`, `optimize.test.ts`, `pathfinder.test.ts`.

| Vector | Pins | Fails when |
|---|---|---|
| single cliff -> 3x3 block + 5x5 pinched square | growth and ring | the ring is dropped (mutation 5) |
| 3x3 with the middle blocked: cost 36 via the north | FIFO ties | LIFO (mutation 4) |
| `X.` / `.X` corner: no path; `,.` / `.X`: diagonal cost 14 | corner rule | the adjacent-side check is removed (mutation 6) |
| 5x3 block detour: cost 47 | turn penalties, diagonal rule | any cost changes |
| pinched corridor 49, ally 57, moving ally 10, tunnel 1130 | cost terms | a term changes |
| L corridor -> 3 anchors; diagonal corridor -> 2; staircase -> diagonal steps | smoothing | a rule is dropped |
| second claimant at `(+30, -20)` | goal cells and the spiral | claiming is dropped (mutation 12) |

## Bridge layers (Milestone 3b)

A bridge is a layer of the grid: its cells are appended after the ground cells (`PathGrid.layers[]`, `cellOn(layer, cx, cy)` falling back to the ground cell outside the layer's window, `layerOf`, `connect`). `path/layers.ts` classifies them (`PathfindLayer::classifyLayerMapCell`: clear deck, side cells bridge-impassable (type 6), clear end cells, entry cells linked to the ground in both directions, the clearance rule under a ramp, a closed layer all impassable with its links cut); `path/astar.ts` moves between linked cells when a cell is closed (`changeLayers`); path nodes carry a layer and the optimizer looks at most 3 nodes across a change between ground and deck; `path/zones.ts` gives each layer one zone, unioned with the ground zone at connected clear cells; `claimGoal`, `unitAhead`, unit cells and `linePassable` take the object's layer; `updateLayer`, `layerAt`, `invalidateRoutes`, `changeBridgeState` and `findBrokenBridge` are the service's bridge calls. A clear deck cell next to a side cell is pinched (not in EA) so a route keeps off the edge of a diagonal deck. Full account: [bridges.md](bridges.md).

## Not covered (deferred, plan 7.8)

Hierarchical pre-pass (decision D14: measured on stock maps first; Final Crusade's 2,544-unit route took 3 ticks of 5,000 cells), walls, rubble, path patching after obstacle changes, crush logic, `findClosestPath`, safe paths, group ground paths with diameter 6, and aircraft avoiding tall buildings. `m3Adapter` feeds stock maps in; since Milestone 3b the bridges of the stock maps are layers (below), and every 2-player stock map has a start-to-start ground route (`scripts/m3b-connectivity.ts`: Winding River only through its third bridge, Heartland Shield only through its fourth).
