# Generated maps: an armed structure on every route between neighbouring bases

Dec 20, 2026 · systems-architect-planner · for `track/gen-placer` at `a45f8403a` · PROPOSED

**solar.io's ask (2026-12-14, verbatim).** "the drone tower and cannon need to be right on key paths to be effective."

**Goal.** On a generated 2050 map, every route between neighbouring bases passes an armed structure: a Drone Tower with at least 200 units of the route inside its circle, or a Misfire cannon with at least 450 inside its ring (`uncoveredRoutes`, `packages/mapkit/src/generate/routeObjectives.ts`). The core maps already meet this. Generator 1.10.0 does not.

**Builds on:** generator 1.10.0 (`docs/components/map-generator.md` "1.10.0"), the route fuzz check of `e686c7477`, and the O6 rules in the same doc. This plan does not redo them.

## 1. Where 1.10.0 stands

Fuzz, u2050, seed 7, first 60 cases, `--routes`: 26/60 pass. The per-case reasons come from the generator's own `objectiveRoutes` lineage (`/tmp/yx-lanes/gp/diag*.log`).

| Players | Pass | Why the others miss |
|---|---|---|
| 2 | 11/18 | Ground: `standing-room`, `supply-gap`, `reservation-check`, `terrain`, `start-spread`. On Small maps the cannon can never stand on the route (`pad-reach`), and the tower missed too. |
| 3 | 13/15 | Ground (`standing-room`); one Small map with no tower. |
| 4 | 2/5 | The cannon failed on the ground, and the towers held only their own matching, so half the routes went bare. |
| 5, 7 | 0/16 | `no-qualifying-pair`: neighbours are under `TOWER_PAIR_MIN` 1,300. `chooseSpreadStart` skips 5 and 7 players. Lowering the minimum alone gave `pad-gap`, because route sites use rule level 0 with a 250 pad margin. |
| 6 | 0/5 | Under `c6` every neighbour pair has the same length. On Large that length is at most about 1,500, so the 1,800 cannon window cannot exist. Towers took 3 of the 6 routes, or none. |
| 8 | 0/1 | The cannon and the towers shared one matching (`assignments` fallback), because the other edge family was under 1,300. |

Geometry behind the numbers (pad radius 390 = (200 + 60) × 1.5; sizes 2,400 / 3,200 / 4,000 / 4,800):

- **Tower.** A tower beside the route's midpoint needs half the chord to be at least pad + margin + body. With the 250 margin that gives 1,300 (`TOWER_PAIR_MIN`).
- **Cannon.** It must not reach a pad: distance at least 390 + 530. With its sideways offset that gives about 1,800 (`CANNON_PAIR_MIN`). This is a real rule and stays.
- **Five players, Medium (3,200).** The draw ring gives neighbour chords of about 1,130 to 1,350. The 1,300 window is only just reachable at the frame's edge cap.
- **Seven players, Large (4,000).** Chords are about 1,040 to 1,250 and at most about 1,310 at the cap.
- **Conclusion.** Widening the starts cannot fix 5 and 7 players alone. The tower margin has to move.

## 2. Recommendation

Ship this as one generator minor version in four pieces that land on their own (section 4). Everything is version-gated, so 1.10.0 and earlier stay byte-identical. The design has four levers:

1. **Tower margin from the rules, not the band ladder.**
   - The 250 pad margin was the band placer's taste. A route tower only needs to stay out of reach of the build area.
   - Reach is 180 plus the box circle, about 200. The build area is `buildListRadius × 1.5` = 300, inside a 390 pad.
   - So the margin = reach − (pad − build area) + 40 slack = **150**, derived in code from `palette.objectiveRules`, not typed.
   - `TOWER_PAIR_MIN` becomes a derived value of about 1,100.
   - The cannon rule is unchanged.
2. **A tower window for start spreading.** `chooseSpreadStart` gets a second target. Where no cannon window exists (5 and 7 players, 6 on Large, 2 to 4 on Small), it draws from orbits whose neighbour chords all reach the tower minimum. This lets almost every 5- and 7-player draw qualify and adds headroom on Medium.
3. **One armed site per route, as the table.**
   - The 1.12.0 armed table is "every neighbour route gets one armed site". Cannons take the matching they qualify on (never above today's cannon count). Drone towers take every route without a cannon.
   - Counts this gives: 4 players 2 + 2, 8 players 4 + 4 when the cannons stand. 6 players on Large get 6 towers. 5 and 7 players get n towers (already the table). 2 and 3 players are unchanged.
   - When the cannon search fails on the ground, its routes fall to towers. The order is: alternate cannon and tower, then towers on every route, then towers on what stands.
   - This is the only way above the old table, and only for the drone tower.
4. **Placement misses are found again, not accepted.**
   - (a) **Late route pass.** When `verifyArmedSites` drops a role (`standing-room`, `supply-gap`, `finished-route-coverage`, `reservation-check`), rerun the station search on the finished ground before the band fallback. Clear soft props under the footprint the way the garrison pass already does (trees, bushes, rocks; never a building, car or fence).
   - (b) **Wider station walk.** Walk along the route out to ±35% of its length, not the fixed ±400.
   - (c) **Retry ranking.** The earliest passing attempt that leaves a route uncovered tries the existing `FURTHER_ATTEMPTS` (3). `fullerFairSet` gains "fewest uncovered routes" as its first key for 1.12.0.
   - A structure still never makes a map fail (merge owner, 2026-12-13). Route coverage chooses between passing attempts and is never an error.

**Rejected:** lowering the cannon's pad-reach rule. A cannon that shells a base pad from neutral ground is the failure O6g was written to prevent. Also rejected: making coverage an analyser error. That breaks "if a recipe passes without them, it must pass with them" and would turn uncovered routes into failed maps instead of different maps.

**Ready to implement:** yes, after decision D1 below (the version number). D2 is a confirmation of a rule change solar.io's ask already implies.

## 3. Decisions for solar.io

- **D1. Version collision.** `track/map-art-river` (`fbd44f94c`, not merged) already claims **1.12.0** for the bank-to-bank river. It bumps `frame.ts`, adds the `river` RNG stage, records `goldens-1.10.0.json`, and fixes the same `=== '1.10.0'` gate in `generate.ts` that this work needs. Recommendation: whichever lands first owns 1.12.0, and the second becomes **1.12.0**. Every gate here is `versionAtLeast(v, V_ROUTES)` with one constant, so the renumber is one line plus test strings. The alternative is that both share 1.12.0. That works only if the second lands before any 1.12.0 test save, golden or hash is committed on main, and it couples two unrelated tracks. Rebase this track onto river after it merges, because the river changes 2-player Small ground (river and bridge clearance) and the pass rates must be measured on the combined tree.
- **D2. Drone towers above the old table.** The merge owner ruled on 2026-12-13 that armed roles never go above the table ("8 of them is the same problem as 8 cannons"). solar.io's ask on 12-14 cannot be met on 6-player Large maps without 6 towers, and the plan needs towers to take a failed cannon's routes. Proposed rule: a drone tower count may equal the number of neighbour routes no cannon covers, and no more. Cannons stay at the table.
- **D3. Fuzz gate shape.** Recommendation: `--routes` on by default (`--no-routes` to opt out), but route coverage gets **its own bar**. It is set at the measured 1.12.0 result, rounded down, with a target of 90%. The structural 95% bar stays clean. If solar.io prefers one 95% bar over both, the target in section 5 is not enough and the residual cases need terrain work (the "terrain redesign" the 1.10.0 bar deferred).

## 4. Order of work (each piece lands alone)

**Every piece:** 1.10.0 output stays byte-identical. Proof: `goldens-1.10.0.json` (taken from the river track, or recorded here from `main` before the first change if river has not landed). Plus the existing `goldens.json` / `goldens-1.8.0.json` tests.

### P1. Version, table and tower geometry (towers only)

- **Changes:**
  - Version constant; `versionAtLeast` for `routeObjectivesOn`.
  - Version-aware armed table: `objectiveCounts(players, group, version?)`, with the analyser reading the map's lineage version the way it already does for `startAreaScaleOf`. Generator's `objective-over-table` check, and `mostAllowed` / `aboveTableAllowed` for the tower.
  - Route tower margin and derived tower minimum; new `assignments` (lever 3).
- **Files:** `generate/frame.ts`, `generate/generate.ts`, `generate/armedSites.ts`, `generate/startSpread.ts` (constants become functions of version and palette), `generate/objectives.ts` (`objectiveSiteRules` gets a route-tower level), `analyze/objectives.ts`, `analyze/index.ts`.
- **Done when:** 4- and 8-player maps whose cannon stands have no uncovered route. A 6-player Large map ships 6 towers with no `objective-over-table` finding. 1.10.0 goldens are equal.

### P2. Tower window in start spreading

- **Changes:** `chooseSpreadStart` takes the tower window when no cannon window exists, including 5 and 7 players. It uses the start stream only under 1.12.0.
- **Files:** `generate/startSpread.ts`, `generate/starts.ts`.
- **Done when:** in a sweep of the 5- and 7-player recipes, every map's neighbour chords reach the tower minimum (or the frame cannot hold it, which is reported, not hidden).

### P3. Placement misses

- **Changes:** Late route pass, wider station walk, retry ranking (lever 4). Add an analyser **warning** `objective-route-uncovered` on generated 1.12.0+ maps, and move `uncoveredRoutes` beside `analyze/objectiveRoutes.ts` so the generator and the fuzz share it.
- **Files:** `generate/armedSites.ts`, `generate/generate.ts` (`fullerFairSet`, further attempts), `generate/objectives.ts` (reuse `placeGarrisons`'s prop clearing, do not copy it), `generate/routeObjectives.ts`, `analyze/objectives.ts`.
- **Done when:** the 2- and 3-player misses listed in section 1 are covered or carry a named reason. No recipe that passed under 1.10.0 settings fails. The attempt count rises only on maps that had an uncovered route.

### P4. Gate, tests, regeneration, docs

- **Fuzz default.** In `generate/fuzz.ts` and `cli/map.ts`: `--routes` default, `--no-routes`, a separate route bar (D3).
- **Tests.** In `packages/mapkit/tests/generate/`:
  - **New `generatorRoutes112.test.ts`** (slow list):
    - Covers the 41 Step 0 recipes over seeds 1 to 4.
    - Each map's `uncoveredRoutes` must be `[]`, except a `KNOWN_UNCOVERED` list pinned per recipe and seed. Matching is exact in both directions, the same style as `KNOWN_FAULTS`.
    - Bar: at least 95% of maps fully covered, and every 4- to 8-player row covered on at least 3 of 4 seeds.
    - Each pinned residual names its reason code.
  - **Unit tests with hand-written geometry:**
    - `assignments` on 4, 6 and 8 starts at fixed chords (1,250 / 1,500 / 1,900). They give hardcoded role-per-route maps.
    - Route-tower margin: a site 150 + body outside the pad passes, and one 140 out fails.
    - The tower window for `c5` on Medium.
    - A cannon-fails-on-ground case hands its routes to towers.
  - **`generatorObjectiveRouteMatrix.test.ts` stays at `VERSION = '1.10.0'`.** Its output is frozen, so its pinned faults must still match. Recommended: since `goldens-1.10.0.json` now proves 1.10.0 unchanged more strongly, cut its 8-seed replay to its controls plus 2 seeds to keep the nightly gate from growing by an hour. This is a merge-owner call; keep it as is if they prefer.
  - **Version-string tests:** `backSupply`, `roads15`, `landscape18`, `lanes17`, `features`, `candidates`. These are the same files river edits; take river's versions when rebasing.
- **Save recovery.** `apps/game/src/save/mapSource.ts` tries only `'1.9.0'` as the legacy generator. Make it try the earlier versions newest first (1.10.0, then 1.9.0), or a 1.10.0 save with no embedded map source stops loading after the bump. Test: `apps/game/tests/save/mapSource.test.ts`, `apps/game/tests/theme2050/saveMap.test.ts`, `bundledSaveRecovery.test.ts`.
- **Regenerate (in this order, after P1 to P3 are final):**
  1. `npx vitest run packages/mapkit/tests/generate` on the touched files. Then `npm test` to list every default-version hash pin that moved. Likely: `apps/game/tests/theme2050/saveMap.test.ts` (current hash `47718d3e…` and `'1.10.0'`), `bundledSaveRecovery.test.ts`, `modes/hostModes`, `signature/hostSignature`, `taps/hostTaps`, `save/fixtures2050.ts`, and `packages/mapkit/tests` files with 64-hex pins (`armedSites`, `terrainPads`, `reservedSupplySlide`, `backSupply`, `mapDecals`, `mapDecor`, `objectScale`). Most of these pin explicit `'1.10.0'` and should not move; re-pin only those on the default version. Each commit message names the cause, which is golden data.
  2. `npm run test-saves` (about 400 s), then `npm run test-saves -- --check`. `apps/game/tests/save/testSaves.test.ts` must pass. The saves whose spec pins a `version` stay as they are.
  3. `npm run map -- lookbook --versions 1.10.0,1.12.0` refreshes `docs/qa/lookbook/` for the visual check.
  4. **Not needed:** u2050 sim scenario hashes (no scenario uses a generated map; checked: `packages/sim/scenarios` names no map seed), the rules pack, core maps (their lineage pins their version) and the balance harness (pinned to 1.9.0).
- **Docs:**
  - `docs/components/map-generator.md`: a "1.12.0 (or 1.12.0): an armed structure on every neighbour route" section, and the version line.
  - `docs/decisions.md`: the D1 to D3 outcomes and the tower margin's derivation.
  - `docs/formats/map-src.md`: the `objectiveRoutes` rows for the late pass.
- **Landing:** `scripts/gate-remote.sh HEAD frozen` on kamino, plus the fast suite (`gate-remote.sh HEAD fast` while hoth is loaded).

## 5. Expected outcome (same 60-case sweep, `--routes`)

These are estimates from the geometry and the per-case reasons. The first measured sweep after P2 resets them, and the bars are set from measurements, never from this table.

| Players | 1.10.0 | 1.12.0 target | Main lever |
|---|---|---|---|
| 2 | 11/18 | 16/18 | Late pass, retry ranking, tower margin on Small |
| 3 | 13/15 | 15/15 | Late pass, retry ranking |
| 4 | 2/5 | 5/5 | Towers take a failed cannon's routes |
| 5 | 0/8 | 7/8 | Tower margin and tower window |
| 6 | 0/5 | 4/5 | Six towers on Large (D2) |
| 7 | 0/8 | 7/8 | Tower margin and tower window |
| 8 | 0/1 | 1/1 | Shorter edge family qualifies for towers |
| **All** | **26/60 (43%)** | **55/60 (92%)** | |

**Honest residual (named, expected to stay):**

- Small 2-player maps whose single route runs through a narrow lane or valley with no standing room beside it (cases 35, 44 class).
- Corridor and valley layouts where the route is the lane itself and lane clearance leaves no site.
- A scatter 5-player map with unequal starts (`start-spread`, case 0).

The fuzz route bar ships at the measured rate rounded down to the nearest 5% (expected 90%). The structural 95% bar is unchanged.

**Acceptance a tester can check:**

1. `npm run map -- fuzz --count 60 --seed 7 --palette u2050` exits 0 and prints route coverage at or above the shipped bar, by player count.
2. Every pinned residual in `generatorRoutes112.test.ts` names its reason.
3. 1.10.0 goldens are equal.
4. A 1.10.0 save with no embedded map still loads.
5. All 13 test saves load.
6. In game, `?game=2050&mapseed=<a 6p L seed>&mapsize=L&debug=1` shows a tower on each of the six routes between bases.

## 6. Risks

- **Risky surfaces** (test harder there):
  - Version gating: any 1.12.0 change that leaks into 1.10.0 output breaks saves and goldens.
  - The armed table change, which the analyser, the generator's own check and the retry loop all read.
  - `mapSource.ts` save recovery.
  - Lower-risk: start spreading for 5 and 7 players changes every such map.
- **Cost.** The late pass and the extra attempts add time only on maps with an uncovered route. Measure an XL 8-player recipe before and after; the 1.10.0 note puts one attempt near 50 s under load.
- **Gameplay.**
  - Towers 150 outside a pad stand closer to bases than before. Reach is derived so they never touch the build area, but players will see them sooner.
  - Six towers on a 6-player map is a visible change, which D2 covers.
  - The balance harness stays on 1.9.0, so AI tuning is unaffected. A balance spot check on a 1.12.0 4-player map is worth one run after landing.

## 7. Collision with `track/map-art-river`

`git diff main...track/map-art-river --stat` touches 5 files in `packages/mapkit/src/generate`: `frame.ts`, `generate.ts`, `river.ts`, `rng.ts`, `water.ts`.

- **Our overlaps:** `frame.ts` (version constant and list) and `generate.ts` (the `routeObjectivesOn` gate, which river already turns into `versionAtLeast`, and the water call line, near our retry-ranking edits).
- **Shared test edits:** `backSupply`, `features`, `landscape18`, `lanes17`, `roads15`, `candidates`. Docs: `docs/components/map-generator.md` and `docs/decisions.md`.
- **No overlap:** we do not touch `river.ts`, `rng.ts` or `water.ts`; this plan draws no new random stream.
- **Resolve** by rebasing onto river once it lands (D1) and taking its version-list lines, then renumbering ours.
- **Outcome (2026-12-20):** river landed first as 1.11.0 (main cbb6b68c7). Route coverage is 1.12.0 (`V_ROUTES`); 1.11.0 keeps river's output with no route pass (`goldens-1.11.0.json`, recorded from main 90cb89e79 before the route gates); 1.10.0 is unchanged (`goldens-1.10.0.json`, held by `river111.test.ts`). The game's save fallback tries 1.11.0, 1.10.0, 1.9.0.

## 8. Results (measured)

Same 60-case sweep (`fuzz --count 60 --seed 7 --palette u2050 --routes`), routes with no armed structure counted as uncovered:

| Players | 1.10.0 | after P1+P2 | 1.12.0 |
|---|---|---|---|
| 2 | 11/18 | 12/18 | 17/18 |
| 3 | 13/15 | 12/15 | 13/15 |
| 4 | 2/5 | 2/5 | 3/5 |
| 5 | 0/8 | 0/8 | 2/8 |
| 6 | 0/5 | 1/5 | 2/5 |
| 7 | 0/8 | 3/8 | 4/8 |
| 8 | 0/1 | 0/1 | 0/1 |
| **All** | **26/60 (43%)** | **30/60** | **41/60 (68%)** |

The estimate in section 5 (55/60) was not reached: the 19 residual fuzz cases are ground-limited (`standing-room`, `supply-gap`, `terrain`, scatter or fronts maps with unequal starts, and the all-or-nothing rule for symmetric orbits). `ROUTE_BAR` is 65% (68% rounded down to 5%).

On the 41 Step 0 recipes, seeds 1-4 (164 maps, `generatorRoutes112.test.ts`) 157 are fully covered (95.7%; 2p 80/80, 3p 16/16, 4p 29/32, 5p 10/12, 6p 7/8, 7p 7/8, 8p 8/8). The seven others are pinned by name with a reason. The late pass does not clear props (none exist at that stage) and returns dry sites only.

### Measured again on main 90cb89e79 merged (river 1.11.0 present)

The 60-case fuzz at 1.12.0 gives the same result as above (41/60, 68.3%, same per-player split; structural gate 60/60); `ROUTE_BAR` stays 0.65. The matrix (41 recipes, seeds 1-4, 164 maps) drawn at each version, maps with every neighbouring route covered:

| Players | 1.10.0 | 1.11.0 (river) | 1.12.0 (routes) |
|---|---|---|---|
| 2 | 75/80 | 73/80 | 80/80 |
| 3 | 16/16 | 16/16 | 16/16 |
| 4 | 24/32 | 24/32 | 29/32 |
| 5 | 6/12 | 6/12 | 10/12 |
| 6 | 3/8 | 3/8 | 7/8 |
| 7 | 2/8 | 2/8 | 7/8 |
| 8 | 2/8 | 2/8 | 8/8 |
| **All** | **128/164 (78%)** | **126/164 (77%)** | **157/164 (95.7%)** |

The seven residuals are the same seven as before the merge; `KNOWN_UNCOVERED` is unchanged. The matrix recipes do not ask for a river, so river's effect on them is small (2p loses two maps at 1.11.0).

**Interaction found: river on Small 2-player maps.** Asking for `water: river` on a Small 2-player star, seeds 1-12, the share of maps that get a river (ring or bank-to-bank) is mirror-x 10/12 at 1.11.0 and 4/12 at 1.12.0, mirror-xy 4/12 and 3/12, rotate 12/12 and 12/12; Medium mirror-xy 12/12 both. The cause is the start spread to the tower window moving the starts a few tens of units on a Small map, which leaves the river's 80-unit pad clearance with no room (`river: neither a ring nor a bank-to-bank course fits`). Not fixed here; it needs a decision (skip the tower-window spread when the recipe asks for a river, or loosen the river's clearance on Small maps).
