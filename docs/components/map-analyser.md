# Map analyser (`@threat-command/mapkit` `analyze`)

Plan: `docs/plans/maps-2050.md` 4.5. Is this map fair, and can the skirmish AI play it? It uses the sim's own pieces and never a replica: `createPathProbe` (the grid classification, zones and A* with `SEARCH_CELL_CAP` that the pathfinder runs), `buildListAngle` and `placeBuildList` (the AI's build-list rotation, shared with `BaseBuilder`), and `isLegalToBuild` over a real world made by the game's parts (`AnalysisHost`, the CLI's `fixtureHost`). It reads the COMPILED map, which is what the AI will see.

| Code | Severity | Fails when |
|---|---|---|
| `starts`, `start-blocked` | error | fewer than 2 starts; a start not on clear ground |
| `unreachable`, `not-pathable` | error | zones say a start pair is disconnected; the real A* does not find it within its cap |
| `path-expensive` | warning | a search needs more than 20,000 of the 30,000 cells |
| `supply-unreachable`, `supply-not-pathable`, `no-supply` | error | a start cannot reach a supply site of the palette; the map has none. A site the source marks `waterLocked` (`AnalyzeInput.waterLocked`) is skipped for `supply-unreachable` only |
| `supply-distance` | error over 15%, warning over 5% | the k-th nearest supply differs between starts (less 30 units of grid discretisation) |
| `supply-near` | error over 15%, warning over 5% | the number of supply sites within 1,200 path units differs between starts |
| `contested-share` | error over 15%, warning over 5% | the sites nearest to each start, shared smoothly with a start almost as near (weight `1 - (d - best) / max(60, 8%)`), differ in count |
| `enemy-distance` | error over 10%, warning over 5% | start-to-nearest-enemy path lengths differ (always equal with two starts) |
| `route-narrow` | error | no corridor 4 cells wide or more joins two neighbouring starts although the zones say they are connected |
| `routes-few` | warning | fewer than 2 corridor-disjoint routes between neighbouring starts on a map of 2,800 units or more |
| `choke-spread` | warning over 10% | the narrowest point of the main route differs between neighbouring pairs (less one cell) |
| `tech-distance` | warning over 10% | the nearest tech building is not equally far for every start |
| `symmetry-residual` | warning over 1% | cells whose passability differs from their image under the symmetry the map was made with |
| `ai-path-missing` | error | a path `<Label><n>` is missing for a start and a palette label. At run time this is silent: the AI skips the order |
| `ai-path-unconnected`, `ai-path-detour`, `ai-path-end` | error | consecutive points have no path, or it is over 1.4 times their distance; a path does not end inside `OuterPerimeter<n>` |
| `ai-area-missing`, `ai-area-start` | error | a perimeter or `CombatZone` is missing; a perimeter does not contain its start |
| `base-fit` | error | an entry of an AI plan's build list, rotated as the AI rotates it, is not legal to build at a start |
| `content-unknown`, `content-role` | error | an object or palette template is not in the ruleset; the palette's supply template is not a supply source |
| `walled-off` | warning | a clear region of over 50 cells is not connected to the starts |
| `budget-objects`, `budget-textures` | error / warning | over 4,000 / 2,000 objects, over 32 / 12 texture slots |

Without a host the `content` and `base-area` checks are named in `skipped`, not passed. Tests (`packages/mapkit/tests/analyze.test.ts`) make a map fail each check and name it; deleting a check's code fails its test.

## Distances

The pathfinder's A* costs 10 per orthogonal and 14 per diagonal step. A path 22° off the axes is 8% longer under that metric, so a rotated map looked unfair against itself by grid bias alone (18–22% for 5 players, measured). So the fairness metrics (start to enemy, supply, tech, contested share, supply within 1,200) come from a **Dijkstra field with 16 steps** (the 8 of the pathfinder and the 8 knight moves, Euclidean lengths, no corner cutting, `analyze/fields.ts`), within 2.8% of true distance in every direction. The real A* (cap 30,000) still decides whether a path exists: start pairs, every AI path segment, and each start's nearest supply.

## Routes and chokepoints

The map is coarsened to 4 x 4 cell blocks (40 units). A block is passable where a corridor 4 cells wide fits (clearance transform of the classified grid). Routes between two neighbouring starts are found one at a time by shortest path; each **claims** the blocks within two blocks of it outside the two pads, so the next route must be a different corridor. The plan names a max-flow here; unit-capacity max-flow counts the parallel lanes of one wide corridor as separate routes, which is what "corridor-disjoint" excludes, so the path-claiming form is used. The width of a route is the least widest-clearance among the blocks beside its blocks (the shortest path cuts corners), in cells; the report keeps count, widths and lengths per neighbour (`perStart[].routes`). A route can never be reported narrower than 4 cells: a narrower one is not a route, and a pair left with none is `route-narrow`.

### Armed objective coverage

For each neighbouring pair in the playable-centre start ring, the analyser reconstructs one shortest path on the full-resolution 10-unit grid (bridge decks included), using the 16-step field restricted to clearance of at least 2.5 cells. It snaps an invalid start cell to the first clear cell in the nearest ring, up to three cells away, and always searches from the lower start index to the higher one. This is independent of the coarsened corridor search above.

Each armed `objectives.instances[]` entry reports `routeCoverage[]`: one-based `from`/`to`, `coverage` (route length inside the Drone Tower's 180-unit disc or the Misfire Cannon's 120–480-unit annulus), and `distance` (shortest distance from the structure centre to the polyline). Both measures are in world units and are `null` when the pair is disconnected; a connected route that misses has zero coverage. This is a geometric measurement, not a finding or a placement rule. `roadCoverage` (armed structures only) is the length of the map's drawn roads (`roads` of the compiled map, one segment each; roads that overlap each count) inside the same disc or ring, in world units: the stretch of road a structure can fire on, as opposed to the shortest route a unit would take.

## Symmetry residual

For a map whose lineage names a symmetry, every walkable class of every cell is compared with its image's under each non-identity element of the group. Exact groups give 0; a rotation the grid cannot hold gives 0.2–2.0% after the generator's cell symmetrisation (`map-generator.md`). A map with no lineage skips the check by name (`skipped: symmetry`).

## Base pocket

solar.io, 2026-12-05: every player needs somewhere defensible, and defending a full 180 degrees facing opponents is too difficult. `analyze/pocket.ts` measures it on the sim's classified grid. Source: the start's pad disc (`padRadius`, default the base-area radius). Sink: every clear cell beyond `farRadius`. The minimum vertex cut between them (unit capacity per cell, the cut nearest the start) is the **front**; its 8-connected runs are the **mouths** (width = cells x 10, bearing from the start). `spread` is the smallest arc, seen from the start, that holds every cut cell. Pass `pocket: { farRadius, padRadius? }` to `analyze` and each `perStart[i].pocket` gets `terrain` (cliffs, water, force-block) and, with a host, `objects` (the map's objects and each AI plan's build list closed too; the worst plan, the pad kept from the terrain pass). `invisibleWalls(folder, sx, sy, propCells?)` lists force-blocked cells with no slope cliff or blocking prop within one cell.

A map opts in to bars in its row of `content/maps/core/index.json` (`pocket: { farRadius, padRadius?, bars }`, checked by `pocketBarFailures` in `packages/mapkit/tests/coreMaps.test.ts`); maps without the row only get the numbers. The row also holds the goldens: `logicHash`, `sourceHash`, the sorted warning codes the map may have and, for a hand-made map, `symmetry` (a group name such as `c2`). `npm run maps:build -- --record` rewrites the hashes and warnings and keeps the rest.

## Report

`gen.map-report/0` (`packages/packs/schemas/map-report.schema.json`): per start `enemyDistance`, `supplyDistances`, `baseArea`, `routes[]`, `techDistance`, `supplyNear`, `contested`; `symmetryResidual`; per-check `timings` (probe, pathing, fields, ai, routes, symmetry, ruleset, total); `generator: { attempt, attempts }` for a generated map. Timings are for the report only: no decision, and no retry, ever depends on them.
