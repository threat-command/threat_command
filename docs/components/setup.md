# Component: Setup: map objects and skirmish start (`docs/components/setup.md`)

**Owner:** WP-D · **Phase:** called by the scenario runner and the game host once, before the first tick (not a world component)
**Zero Hour module:** `GameLogic.cpp:527, 548-610, 1908` · **Plan:** `docs/plans/milestone-5.md` sections 3.9, 6.13 · **Code:** `packages/sim/src/setup/{mapObjects,skirmish}.ts`

## What it does

`spawnMapObjects` creates sim objects for the map placements that take part in the game (structures, supply sources, vehicles, infantry, aircraft, boats); trees, bushes, props and ambient sound markers stay client scenery (decision M5-D6). `startSkirmish` places each player's start building and starting units like EA's `GameLogic::startNewGame`. `skirmishPlayerSetups` builds the `PlayerSetup`s (start money, enemy relations) the world is created with.

## Contract

```ts
spawnMapObjects(world, map, opts?: { owners?: ReadonlyMap<string, PlayerIndex> }): MapObjectsReport  // { created, byKind, skipped }
startSkirmish(world, players: { player, faction, start }[]): { player, building: ObjectId | null, units: ObjectId[] }[]
skirmishPlayerSetups(content, slots: { index, faction, color, type? }[], startingCash?): PlayerSetup[]
startRingOf(geometry): { radius, min, max, anchorDy }
```

The scenario `skirmish` block runs `spawnMapObjects` (when `spawnMapObjects: true`) and then `startSkirmish`, and names the results `<player id>.start` and `<player id>.unit1..N`. The game host (`apps/game/src/sim/simHost.ts`) does the same for a skirmish setup.

## Configuration (`gen.rules/2` native fields)

None of its own. It reads `FactionDef.startingBuilding` / `startingUnits` / `startMoney`, `GameData.defaultStartingCash`, `TemplateDef.kinds` and `.geometry`. The conversion from the INI happens in the importer and the content compiler, never here (`docs/formats/ruleset.md`).

## State

None. Everything it changes is ordinary world state (objects, `PlayerSetup` money).

## Behaviour

- **R1 (spawn kinds).** A placement is spawned when its template has one of `supplySource`, `structure`, `vehicle`, `infantry`, `aircraft`, `boat`, and counted in `byKind` under the first of that list that the template has (a supply dock is both a structure and a supply source; it counts as the supply source). Anything else is scenery and counted in `skipped` under the first kind of its template (`(none)` with no kinds); a template the ruleset lacks is `unknown`. On Tournament Desert 36 of 580 placements spawn (16 supply sources, 20 civilian structures and vehicles) and 544 stay scenery.
- **R2 (order, owner, completeness).** Placements are created in file order, at the placement's position (the map adapter has already added the ground height) and yaw, complete (`World.buildComplete`; EA `placeObjectAtPosition` runs the create modules' `onBuildComplete`, `GameLogic.cpp:527`). The owner is neutral (player 0) unless `opts.owners` maps the placement's owner name to a player: the map's civilian and neutral players are not players of the game.
- **R3 (start building).** At the waypoint `player<n>Start` (the adapter's name for `Player_<n>_Start`), at the ground height under it, yaw 0, complete (`GameLogic.cpp:548-576`). **[unverified]** EA orients it by the template's `PlacementViewAngle`, which is a skin leftover (stock value 0), so yaw is 0 here.
- **R4 (units).** The anchor is the start position moved half the building's bounding-sphere radius toward -y (`GameLogic.cpp:580`), or the waypoint `Player_<n>_Rally` when the map has one (`:582-586`). Each starting unit is placed by `findPositionAround` in the ring 0.7 to 1.3 times that radius around the anchor (`:588-592`); a unit that finds no place is skipped (`:603`). `findPositionAround` is WP-B's; a result outside the ring (the phase 0 stub returns its centre) falls back to a 15-degree scan of the ring's middle radius for the first dry, clear spot, so units never stack. Each created unit is complete.
- **R4b (footprint).** `findPositionAround` probes each sample with a sphere of radius 5 (EA), so a unit can stand with its centre clear of the building and its own box inside it; the pathfinder then sees the unit in blocked cells and never moves it (Tournament Plains, USA start 1: the 24 x 16 dozer 7.5 units into the 60 x 70 command centre). When the first answer overlaps another object's footprint, the search is repeated with the unit's own footprint as the probe (`FindPositionOptions.probe`) from start angle 0, which draws nothing from the logic rng: only a start that needed the retry differs from EA's answer. `tests/setup/setup.test.ts` SK2b (60 seeds, 166 overlaps without the retry).
- **R5 (money and relations).** Not done by `startSkirmish`: `skirmishPlayerSetups` returns each player's money as `GameData.defaultStartingCash` (10,000 in stock; EA takes it from the game setup) plus the faction's own `startMoney` (stock 0), and every player an enemy of every other.
- **R6 (errors).** An unknown faction, a start position the map lacks and a start unit the ruleset lacks throw with the name. A faction with no starting building places nothing (EA returns before the units).

## Interactions

`World.create`, `World.buildComplete`, `World.services.terrain` (ground height, water), `World.services.partition.inRange` (the fallback's clearance), `spatial/findPosition.ts`. Emits only what creating an object emits (`objectCreated`, plus `unportedComponent` for the components not yet ported).

## Vectors

`packages/sim/tests/vectors/setup.json` (ring radii and the kind priority, worked out on paper), read by `tests/setup/vectors.test.ts`; behaviour tests in `tests/setup/setup.test.ts` on `fixture:base` (`tests/fixtures/baseD.ts`); real data in `tests/setup/setup.real.test.ts` and the scenario `scenarios/zh/m5-d-skirmish-start.json`.
