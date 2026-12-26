# Synthetic maps (`gen.sim-map/0`)

The map recipes scenarios embed as data (`"map": { "synthetic": { "kind": ... } }`, or a whole file with placements and waypoints as `{ "simMap": ... }`). Types and validator: `packages/packs/src/simMap.ts` (`validateSimMap`, exported from `@threat-command/packs/sim`). Builder: `packages/sim/src/map/fromSimMap.ts` (`fromSimMap(file)` returns a `MapSource`) over the functions in `map/synthetic.ts`. No Zero Hour data is involved; stock maps arrive through `map/m3Adapter.ts` (see [maps.md](maps.md)).

## Units and layout

World units; x east, y north, z up. A *cell* is 10 x 10 units; the height-sample grid is one larger in each axis. The playable extent starts at (0, 0). Sample `(i, j)` is at world `(10 i, 10 j)` (a map with a border, as built from a stock import, offsets this by the border).

## File

```json
{ "schema": "gen.sim-map/0", "id": "fx.wall", "recipe": { "kind": "cliffWall", ... },
  "placements": [ { "template": "zh.X", "pos": [x, y, z], "yawDeg": 90, "owner": "usa" | null } ],
  "waypoints":  [ { "name": "player1Start", "pos": [x, y, z] } ] }
```

`placements`, `waypoints`, `bridges` and `bridgeTemplates` are optional. `yawDeg` becomes radians counter-clockwise from +x.

## Bridges (Milestone 3b)

```json
"bridges": [ { "from": [x, y], "to": [x, y], "width": 60, "template": "synthetic.Bridge", "name": "deck" } ],
"bridgeTemplates": { "fx.BrLandmark": { "towers": { "fromLeft": "fx.Tower", "fromRight": "fx.Tower", "toLeft": "fx.Tower", "toRight": "fx.Tower" },
                                         "scaffold": "fx.Scaffold", "scaffoldSupport": "fx.ScaffoldSupport" } }
```

A `bridges` entry is a deck centred on the line `from` to `to`, `width` wide, floating 0.25 above the terrain at both ends (the stock formula with `minY = -width / 2`, `maxY = width / 2`, `scale` 1). `bridgeTemplates` names the tower and scaffold objects of a template (object ids or null), for a landmark bridge a map places as an object. See [bridges.md](../components/bridges.md) and the scenarios `m3b-bridge-*.json`.

## Recipes

| `kind` | Fields | Result |
|---|---|---|
| `flat` | `cells [x, y]`, `height` | a plane |
| `heightField` | `samples [x, y]`, `heights[]` (row-major, `x * y` long, row 0 is the south edge) | the heights as given |
| `ridge` | `cells`, `base`, `height`, `width`, `from [x, y]`, `to [x, y]` | a plane at `base` with a straight ridge: the height at a sample is `base + height * max(0, 1 - d / (width / 2))` with `d` the distance to the segment (triangular profile) |
| `cliffWall` | `cells`, `height`, `x`, `gapFrom`, `gapTo` | a plane; the sample column nearest world `x` is raised by `height` except where its y is in `[gapFrom, gapTo]` |
| `pool` | `cells`, `base`, `polygon [[x, y]...]` (3 or more), `height` | a plane at `base` with one water area whose surface is at `height` |

A cell is a cliff when its four corner heights differ by more than 9.8 (the stored-bit override is for stock maps). A `cliffWall` with `height` over 9.8 therefore makes the two cell columns beside the raised samples cliffs; a gap of `n * 10` units leaves `n` unclassified cells between the cliff cells before the classification's growth. After growth and the pinched ring a gap of 6 cells has 2 plain rows through the wall (`docs/components/pathfinder.md`).

## Validation

`validateSimMap` returns every problem with its path (`recipe.heights`, `placements[0].pos`, ...): the schema tag, a non-empty `id`, a known `kind` with its fields (sizes are positive integers, `heightField` needs `x * y` finite numbers, a `pool` polygon has 3 or more points, a gap ends no earlier than it starts), and the shape of placements and waypoints.

## Scenarios using these maps

`packages/sim/scenarios/synthetic/chokepoint.json` (`cliffWall`) and `heli-ridge.json` (`ridge`). The runner's default map builder only knows `flat`; pass `fromSimMap` for the rest. Both files name the fixture templates `fx.Crusader` and `fx.Comanche` of the `fixture:mini` ruleset.
