# Maps `gen.map/3` and `roads.json` (Milestone 3b)

`gen.map/3` is `gen.map/2` plus two lists, `roads` (the road segments of the map) and `bridges` (the bridges between two points), and a maps pack gains one shared file, `zh-maps/roads.json` (`gen.roads/0`), that names the road types and bridge templates the lists refer to. `validateMap` accepts `gen.map/0` to `/3`; the converter is `upgradeMapV2(map)` in `packages/packs/src/validateMaps.ts` (the same document with empty lists, a re-import fills them). Schemas: `packages/packs/schemas/map-v3.schema.json`, `roads.schema.json`. Decision M3b-D1.

## What the importer reads

EA keeps roads and bridges as flagged *points* in the map's object list (`MapObject` flags `FLAG_ROAD_POINT1` 0x02, `ROAD_POINT2` 0x04, `ROAD_CORNER_ANGLED` 0x08, `BRIDGE_POINT1` 0x10, `BRIDGE_POINT2` 0x20, `ROAD_CORNER_TIGHT` 0x40, `ROAD_JOIN` 0x80); the object's name is the type (`TwoLane`, `EuropeanBridge`). The converter pairs them the way the game does:

- **Road** (`W3DRoadBuffer::addMapObjects`): a first point is paired with the very next object when that is a second point. A zero-length segment gets its second point nudged `+0.25` in x. Anything else is a lone point and is only counted.
- **Bridge** (`W3DBridgeBuffer::loadBridges`): the same pairing; a first point with no second point after it is ignored with the warning `bridge-point-unpaired` (12 on the stock maps, as EA ignores them). The bridge takes the first point's `objectName` and `objectInitialHealth`.
- A name `Roads.ini` does not define is counted in `deferred.unresolved` and not drawn.
- Landmark bridges (`zh.EuropeanLandmarkBridge` and the like) are ordinary placed objects, not entries of `bridges`: the sim builds their deck from the object's box. Wall walkways are skipped (diagnostic `wall-walkways-skipped`).

`deferred.roads` and `deferred.bridges` now count the points that were NOT imported (0 for a map whose points all paired). The stock install gives 63 road types, 27 bridge templates, 13,546 road segments and 53 bridges over the 23 skirmish maps' worth of `--maps official`.

## map.json additions

```
"roads":   [ { "type": "zh.TwoLane", "from": [x, y], "to": [x, y],
               "angled": [bool, bool], "join": [bool, bool], "tight": bool } ],
"bridges": [ { "template": "zh.EuropeanBridge", "from": [x, y], "to": [x, y],
               "name": string | null, "health": number | null } ]
```

World units, float32 shortest decimals. `angled` and `join` are per end point (`from`, `to`): the corner is angled instead of curved, the end joins with an alpha blend instead of a cap. `tight` is the first point's `ROAD_CORNER_TIGHT` (the curve radius 0.5 instead of 1.5). `health` is the first point's `objectInitialHealth` percentage; it is carried to `MapBridge.healthPercent` and nothing reads it yet (a map-placed bridge's body is immortal, see `docs/components/bridges.md`). Rules the validator adds: `type` and `template` are `zh.` ids, a bridge's two points differ.

## roads.json (`gen.roads/0`)

```
{ "schema": "gen.roads/0",
  "roads":   [ { "id": "zh.TwoLane", "texture": "textures/trtwolane.png" | null, "width": 30, "widthInTexture": 0.5 } ],
  "bridges": [ { "id": "zh.EuropeanBridge", "scale": 1, "radarColor": [r, g, b],
                 "models": { "pristine": "models/cbbridgearc.glb" | null, "damaged": ..., "reallyDamaged": ..., "broken": ... },
                 "minY": -37.3 | null, "maxY": 45.9 | null,
                 "towers": { "fromLeft": "zh.EuropeanTowerBridge01" | null, "fromRight": ..., "toLeft": ..., "toRight": ... },
                 "scaffold": id | null, "scaffoldSupport": id | null,
                 "transitionEffectsHeight": 0, "numFxPerType": 0 } ] }
```

From `Roads.ini` (`Road`/`Bridge` blocks with their `DefaultRoad`/`DefaultBridge` bases). Road and model paths are skin-pack paths (`zh-skin/textures/<key>.png`, `zh-skin/models/<key>.glb`). `minY`/`maxY` are the y extent of the pristine model's BRIDGE_LEFT mesh in model units (EA `W3DBridge::load`): the deck is `(maxY - minY) * scale` wide and the bridge's side lines sit at `maxY * scale` and `minY * scale` from the axis. They are read from the `.w3d` (no glb needed) and are null when the model is missing. A pack without `roads.json` simply has no bridges to size (the sim takes none, `bridges` stays as data).

## What reads it

`packages/sim/src/map/m3Adapter.ts` joins each `bridges[]` entry with its template into `MapSource.bridges` (the deck corners, the width, the template's towers and scaffold) and `bridgeTemplates`; `gen.sim-map/0` carries the same two lists for synthetic maps (`docs/formats/sim-map.md`). The game page and the CLI read `roads.json` next to the map (`apps/game/src/data/mapInput.ts`, `packages/sim/cli/stockMaps.ts`). The client draws the roads and bridge models from the same two files (`packages/client/src/map/roadLayer.ts`, `bridgeLayer.ts`; `docs/components/bridges.md`, "Drawing"). The browser import worker writes the bridge models and their textures next to the map (`convertMap.ts`).
