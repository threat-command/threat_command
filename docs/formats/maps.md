# Maps (`zh-maps`, `gen.maps/0`, `gen.map/0`, `gen.map-look/0`)

A maps pack (`kind: "maps"`) holds the maps of a content pack. It depends on `zh-rules` (object and faction ids) and `zh-skin` (terrain textures, water). General pack rules are in [pack.md](pack.md). Schemas: `packages/packs/schemas/{maps,map,map-look,terrain-types,water}.schema.json`, rendered from the tables in `validateMaps.ts`. Validators: `validateMapIndex`, `validateMap`, `validateMapLook`, `validateTerrainTypes`, `validateWaterSettings`. The importer is `packages/importer/src/maps`; no Zero Hour chunk, dict or INI name appears in these files except inside `unmapped` blocks.

```
zh-maps/pack.json  maps.json
        maps/<slug>/map.json     logic
                     look.json   appearance
                     height.png  cells.png  cliffs.png
zh-skin/terrain/types.json  terrain/<key>.png     terrain textures (only those used by an imported map)
        water.json  textures/<key>.png            water settings and the water and macro textures
```

`<slug>` is the map folder lowercased with every run of characters outside `[a-z0-9_-]` replaced by `-` (`Tournament Desert` is `tournament-desert`); the id is `zh.<slug>`. Pack paths inside `map.json`/`look.json` are relative to the pack root (`maps/<slug>/height.png`).

## Coordinates and units

- **World:** x east, y north, z up; 10 world units per cell (`grid.cellSize`), 0.625 units per height step (`grid.heightStep`). Grid index `i` (0 .. samples-1) is world `(i - border) * 10`.
- **Samples and cells:** `grid.samplesX x samplesY` height samples include a border of `grid.border` samples on every side. A *cell* `(x, y)` is the square between samples `(x, y)` and `(x+1, y+1)`, so there are `(samplesX-1) x (samplesY-1)` cells. Corners of a cell: 0 = `(x,y)`, 1 = `(x+1,y)`, 2 = `(x+1,y+1)`, 3 = `(x,y+1)` (SW, SE, NE, NW).
- **Images run north to south:** PNG row 0 is grid row `samplesY - 1` (cells: `samplesY - 2`), so every image reads as a top-down view with north up.
- **Floats** (positions, angles, colours, lights) are the float32 values of the source, written as the shortest decimal that rounds back to the same float32 (`86`, not `86.00000762939453`).
- **Colours** in `look.json` and `water.json` are 0..1 floats, alpha included. `#rrggbb` / `#aarrggbb` strings are used for player and shadow colours.
- `angle` is radians, counter-clockwise about +z from +x, as stored (not normalised). `position.z` of an object is an offset above the ground; the game adds the ground height where it spawns the object.

## maps.json

`{schema, maps[]}` sorted by `id`. Entry: `id`, `label` (display name from the string table, or null), `path` (`maps/<slug>/map.json`), `official`, `skirmish`, `players` (number of consecutive `Player_N_Start` waypoints from 1), `size` (playable world units `[x, y]`: the first boundary times 10, or the grid minus the borders).
A map is a skirmish map when it has at least two consecutive start waypoints (EA stops counting at the first gap). `threat-command import` writes the skirmish maps by default (`--maps official`), every map with `--maps all`, none with `--maps none`.

## map.json (logic)

`gen.map/3` (Milestone 3b) adds `roads` and `bridges` and the pack gains `roads.json`: [maps-v3.md](maps-v3.md).

`grid`, `heights` and `cliffs` (paths), `boundaries` (playable extents in cells, as stored), `weather` (`normal | snowy`), `players` (index 0 is the neutral player in stock maps; `faction` is a ruleset faction id or null; `color` only when the map sets one), `teams` (`{name, player}`), `startPositions`, `waypoints` (`links` are the waypoint ids this one connects to), `objects`, `waterAreas`, `deferred`, `unmapped`.

- **objects:** only objects the ruleset knows (`zh.<name>`), in file order. `team` indexes `teams`. `health` is a percent. `mirror` is the draws-in-water-mirror flag. `snowModels` / `nightModels` are tri-state, because the game treats the map value as an override (`Object.cpp:3603`): `true` forces the snow/night model condition on, `false` forces it off, `null` leaves what the map's weather and time of day give. Other dictionary entries stay verbatim in `unmapped`, sorted by key. Optional `scale` (a prop placement's uniform multiplier, 0.5 to 3, absent: 1): the client draws the prop at it and the sim scales the object's geometry by it (map-src.md, "Object scale").
- **deferred:** counts of what is not imported (`gen.map/3`: road and bridge points that did not pair or name a known template; before it, every road and bridge point): scorch decals, lights, names the ruleset does not have, and the size of the skipped scripts chunk.
- **waterAreas:** `kind` is `standing` or `river`. `height` is the z of point 0 (what the game uses as the surface height); `riverStart` is the index of the first river point.

### Logic data: cliffs.png

`cliffs.png` is 8-bit grey, `samplesX x samplesY` pixels, north-first, one pixel per grid index including the border; 255 marks a cliff cell (impassable to ground units; EA `WorldHeightMap::getCliffState`, used by `TerrainLogic::isCliffCell` and the pathfinder), 0 means not. Pixel `(x, y)` of the grid is `cliffs.png[(samplesY - 1 - y) * samplesX + x]`. The bits are the ones stored in the map's blend data (rows of `(samplesX + 7) >> 3` bytes, bit `x & 7` of byte `x >> 3`). Maps whose blend data predates version 7 store none: the reader derives them with EA's rule (a cell is a cliff when its four corners differ by more than 9.8 world units), and the importer reports `cliffs-derived`. In stock, 3 of the 150 maps need that rule. Only cells (x < samplesX-1, y < samplesY-1) can be set in derived data.

## look.json (appearance)

- **textures:** the terrain texture slots, `{type, tilesAcross}`; the slot is the index (at most 255; `0xff` is "no texture"). `type` is a terrain type id of `zh-skin/terrain/types.json`. A class without a definition keeps its slot (its type id is absent from `types.json`) and its cells use `0xff`.
- **cliffUvs:** `{slot, uv[8]}` entries for cells whose texture is stretched over a cliff. `uv` holds `u0 v0 .. u3 v3` for corners SW, SE, NE, NW in normalised class-image units with v measured down from the top of the class image (`u = u_file * 32 / width`, `v = 1 + v_file * 32 / width`). Only referenced entries are written, renumbered in first-use order (cells in grid order, south row first).
- **timeOfDay**, **lighting** (per time of day: 3 terrain lights and 3 object lights, each `{ambient, diffuse, direction}`; `direction` is EA's light position vector, z-up), **shadowColor**.
- **water:** the map's settings with its `map.ini` `WaterTransparency` applied over the skin's: `minOpacity` and `transparentDepth` are the resolved values; `color`, `texture`, `additive` are null unless the map overrides them. Shore opacity in the game is `clamp(depth / (transparentDepth * minOpacity), 0, minOpacity)` (`BaseHeightMap.cpp` ~1597-1750).
- **playerColors:** `#rrggbb` per `map.players` index: the map's colour, else the faction's preferred colour, else white.
- **macroTexture:** skin path of the light-map texture (`TSNoiseUrb.tga`, EA's default).

## cells.png (16 bits per channel, RGBA, `(samplesX-1) x (samplesY-1)`)

One pixel per cell; `cellCodec.ts` (`encodeCell` / `decodeCell`) is the single definition.

| channel | content |
|---|---|
| R | `base` texture slot (bits 0-7) and `geomFlip` (bit 15) |
| G | blend layer: `slot` (bits 0-7), `corners` (bits 8-11), `flip` (bit 12); 0 = no layer |
| B | three-way layer, same layout |
| A | cliff entry: 0 none, `i` is `cliffUvs[i-1]` |

`corners` bit i means the layer has alpha 255 at corner i and 0 at the others; the alpha is interpolated over the cell's two triangles, split along the diagonal that `flip` selects (`flip` false: corners 0-2, true: 1-3). `geomFlip` is the triangle split of the terrain mesh itself: the blend layer's flip, or, where EA stretches the cell's texture (cliff entry with the flip flag, or the steep-slope adjustment), `|h0 - h2| > |h1 - h3|`. A layer with slot 0, corners 0 and flip false cannot be written (it reads as absent).

### Shape table (blend descriptors)

From `getAlphaUVData` (`blendShapes.ts`). Corner masks are bit i = corner i.

| descriptor | `inverted` bit 0 clear | `inverted` bit 0 set |
|---|---|---|
| horizontal | corners {1,2}; flip = bit 1 | {0,3}; flip = bit 1 |
| vertical | {2,3}; flip = bit 1 | {0,1}; flip = bit 1 |
| right diagonal | {2}, flip; long: {1,2,3} | {1}; long: {0,1,2} |
| left diagonal | {3}; long: {0,2,3} | {0}, flip; long: {0,1,3} |

A custom edge class draws no alpha; stock has none, and the importer reports an error and leaves the layer out.

### Positional tiling

In every cell of the stock skirmish maps the base, blend and three-way tile is the tile world-position tiling picks: tile `((x >> 1) mod W, (y >> 1) mod W)` of the texture class (W tiles across, tile index `firstTile + col + row * W`), quarter `(x & 1) | ((y & 1) << 1)`. So a cell stores a texture slot only. The importer checks every cell and reports a cell that breaks the rule as an error with its coordinates (and renders it with slot `0xff`).

## terrain/types.json, water.json

`types.json`: `{id: "zh.<name>", texture (skin path or null), tilesAcross (TGA width / 64, at most 10), className, blendEdges, restrictConstruction}`, sorted by id. A repeated `Terrain` block overlays the earlier one field by field; a new block starts as a copy of `DefaultTerrain`.
`water.json`: four water sets (`morning | afternoon | evening | night`: sky and water textures, `diffuse`, `transparentDiffuse`, four `vertexColors` in INI order `00 10 01 11`, `scrollPerMs`, `skyTexelsPerUnit`, `repeatCount`) and the default `transparency` (`minOpacity`, `transparentDepth`, `standingColor`, `standingTexture`, `additive`, `radarColor`).

## Not imported

Scripts, build lists, team AI fields, `map.ini` blocks other than `WaterTransparency` (counted in the report), scorch decals and lights (counted in `deferred`). Roads and bridges are imported as of `gen.map/3` ([maps-v3.md](maps-v3.md)). Import-report totals for the maps phase: `maps`, `mapsParseFailed`, `mapsWithErrors`, `terrainTypes`, `mapObjects`, `mapWaterAreas`, `mapDeferred{Roads,Bridges,Scorches,Lights}`, `mapUnresolvedObjects` and `maps.<severity>.<code>` per diagnostic code.

## Verified on the stock install (Milestone 3 integration)

- Tournament Desert, Tournament Island and Tournament Lake render in the viewer's Maps mode from a real import: terrain textures oriented and blended (no mirroring or rotation), cliffs on Lake (120 cliff cells), standing water at its authored height with a soft shore, and placed objects on the ground at plausible size and facing. Roads and bridges are absent by decision S1 (Desert has 176 road points in `deferred.roads`).
- The first `convertMap` in a session costs about 1.3 s in the worker (it reads the map's terrain TGAs for their widths); later maps and repeats take 50 ms to 1 s. No header-only read is needed.
- The Island's water looks brown-grey and the Lake's blue-green: both are the grey water texture times the map's morning light, not a texture fault. Sky reflection and sparkle layers are not drawn (plan D11).
- **Object scale.** EA scales a placed object by the thing template's `Scale` key (`Drawable::m_instanceScale = ThingTemplate::getAssetScale()`, `Drawable.cpp:431`), not by the draw module. The importer maps `Scale` to the skin domain but visual states do not carry it, so no object is scaled in the viewer. Stock objects whose `Scale` is not 1: `Bird` 5.0, `Ox` 1.5, `AmphibiousTransport` 0.7, six `CINE_Cheering*` 0.8, a few projectiles. None is placed on the three gate maps (`Bird` appears on Barren Badlands only), so nothing renders at the wrong size there. A skin-level `scale` on visual states is the place to fix it when it matters.

## `gen.map/1` (Milestone 6)

Decision M6-D3. `gen.map/1` is `gen.map/0` plus `areas`: the map's polygon triggers, `{name, points: [x, y][], water, river}` (stock maps carry `InnerPerimeter<n>` / `OuterPerimeter<n>` per start, `CombatZone`, and the water areas, which also stay in `waterAreas`).
Types `MapV1`, `MapAreaV1` (`packages/packs/src/maps.ts`), validator `validateMap` (accepts both versions; a v1 document also satisfies `MapV0`), schema `schemas/map-v1.schema.json`, reader `mapAreasOf`, converter `upgradeMapV0` (adds `areas: []`; a re-import fills them).
The sim's `MapSource.areas` and the waypoint `labels` / `links` come through the m3 adapter (`docs/components/map-source.md`). The importer writes `gen.map/1` in WP-C (`importer/src/maps/areas.ts`).

**Areas as imported** (`importer/src/maps/areas.ts`, `convertAreas`): every `PolygonTrigger` of the map file in file order, except
- one with no name (dropped, counted `unnamed`),
- one with fewer than 3 points (`fewPoints`),
- a second trigger of a name already taken (the FIRST is kept, as a script's lookup finds it; reported once per name, `area-duplicate`).

`points` are the trigger's x, y in world units rounded to float32; `water` is the trigger's water flag and `river` is set only on a water trigger that is a river. The import report counts `mapAreas`. On the stock install the 64 skirmish maps carry 652 areas.
`threat-command import --maps` writes `gen.map/1` for every map; `maps.json` is unchanged.

## `gen.map/2` (Milestone 6b)

Decision M6b-D2; see [maps-v2.md](maps-v2.md). `gen.map/2` is `gen.map/1` plus `civilianPlayer`, the name of the map player that owns the neutral and civilian objects. `threat-command import --maps` now writes `gen.map/2` for every map (importer `maps/civilian.ts` through `upgradeMapV1`); an older document still validates.
