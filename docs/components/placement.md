# Component: Placement legality (`BuildAssistant.isLegalToBuild`) (`docs/components/placement.md`)

**Owner:** WP-B · **Status:** ported (no shroud; line-build walls are M6) · **Phase:** not a component (the build assistant service: `construction/placement.ts`, `construction/buildAssistant.ts`)
**Zero Hour module:** `BuildAssistant::isLocationLegalToBuild`, `isLocationClearOfObjects`, `iterateFootprint` (`GeneralsMD/Code/GameEngine/Source/Common/System/BuildAssistant.cpp:496-552, 666-1066`) · **Plan:** `docs/plans/milestone-5.md` sections 3.4, 6.5

## What it does

Whether a structure may be placed at a position and yaw, with EA's checks in EA's order, returning a `LegalBuildCode`. The same function answers the placement ghost (`ui/query.ts checkPlacement`, WP-D) and the dozer's own `construct`, so the client never decides.

## Configuration

`GameData.minDistFromEdgeOfMapForBuild` 30, `allowedHeightVariationForBuilding` 10, `supplyBuildBorder` 20. Template fields: `geometry`, `factoryExitWidth`, `factoryExtraBibWidth`, kinds `cannotBuildNearSupplies`, `supplySource`, `shrubbery`, `clearedByBuild`, `mine`, `inert`, `immobile`, `structure`.

## State

None.

## Behaviour (flags select which of R2-R6 run; the order is fixed)

- **R1** A position outside the map's full extent is `restrictedTerrain` whatever the flags.
- **R2** `noOverlap` / `noEnemyOverlap`: every object whose footprint overlaps the new one is looked at (`:666-768`): an ally using an ability blocks; removable objects (shrubbery, cleared-by-build, anything dead) do not; mines and inert effects do not; an immobile object blocks (`objectsInTheWay`; with `noEnemyOverlap` as the only flag, only enemy ones do); a disabled unit blocks; an enemy of the builder blocks. Own and neutral movable units are told to step away later (`construct`). EA compares the whole option word with `NO_ENEMY_OBJECT_OVERLAP`, so "enemies only" holds only when it is the single flag.
- **R3** (not with `noEnemyOverlap` alone) Factory exit lanes and bibs (`:774-899`): for every structure within `2 (major + minor)`, its bounds (geometry grown by `factoryExtraBibWidth`) must not overlap the new bounds; for immobile ones the exit rectangle (half length `exitWidth / 2`, centered `major + exitWidth / 2` out along the yaw) of each side must not overlap the other side's bounds or exit rectangle. EA adds *my* extra width to *his* minor radius (`:851`); ported as it is.
  - 2050: the four barracks reserve the war factories' 30-unit lane (`factoryExitWidth`), for people and the AI alike. A lane only keeps the door clear, so the 2050 AI's base builder also refuses a spot that would cut a barracks or war factory off from open ground (`path/exits.ts` `keepsExitsOpen`: a flood fill from the door to 40 cells out, with the candidate footprint on the grid). It does not apply to people, Zero Hour or objects a map places. Unpacking a barracks (an Ark, a Hive) does not ask for its own lane (`ownDoorMayBeBlocked`): it faces wherever it was driving, and a Ghost Cell Camp's free Snare Post stands in it.
- **R4** `cannotBuildNearSupplies`: the closest `supplySource` within `boundingCircle + 2 x border` (by bounding-circle distance from the point) has its footprint grown by `border`; if that overlaps the new footprint the code is `tooCloseToSupplies` (`:968-994`).
- **R5** `clearPath` with a mobile builder: it must have an AI and a locomotion, and `pathfinder.reachable(builder, site)` must hold, else `noClearPath` (`:996-1014`). This comes before the terrain check, so a site in a lake says `noClearPath`.
- **R6** `terrain`: samples across the footprint at 30 units, then at 10 (`iterateFootprint`, box: a grid in the local frame turned by the yaw, circle: the disc): any sample on a water, cliff or impassable cell, off the grid, or within the margin of the playable edge is `restrictedTerrain`; a spread of ground height over the allowed 10 is `notFlatEnough` (checked after each pass) (`:1016-1063`).
- **R7** `shroud` always passes (no fog of war in M5).

## Interactions

`services.partition.inRange/closest`, `services.pathfinder` (cell types, `reachable`), `services.terrain` (`groundHeight`), `world.relationship`. Used by `construction/construct.ts` and, through `BuildAssistant.isLegalToBuild`, by WP-A's command handlers and WP-D's ghost. `footprint(template, pos, yaw)` returns the pathfinder cells the footprint covers (`path/classify.ts footprintCells`: EA raster, 5-unit steps from the top-left corner).

## Vectors

`packages/sim/tests/vectors/placement.json` (52 cases, derived by hand from footprints and the margins, each with its arithmetic) read by `tests/construction/placement.test.ts`.

| Vector group | Pins | Fails when |
|---|---|---|
| map edge, off the map, rotated 45 degrees | R1, R6 margin, the strict test | the margin or the sampling changes |
| ramp slopes 0.249 / 0.251 / 0.09 / 0.2 | R6 flatness at exactly 10 | the height limit changes |
| lake, cliff | R6 cells; R5 before R6 | the cell test or the order changes |
| overlap, enemy, own, tree, disabled, no builder, enemy-only | R2 | any of its clauses changes |
| supply center beside a dock, west/north/diagonal | R4 | the search range uses the radius once (mutation 14: the diagonal case) |
| war factory lanes | R3 | a lane or bib rule changes |
| across a lake, no builder | R5 | the path check changes |

## Not covered

Stealthed objects (`IGNORE_STEALTHED`), bridges, line-build walls, the skirmish AI's extra margin around its buildings.
