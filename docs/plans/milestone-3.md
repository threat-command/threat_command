# Milestone 3 — Map viewer: implementation plan

Oct 19, 2026 · systems-architect-planner · for repo commit `94e3b72`

Status of claims: **[verified]** means checked against EA's GPL source in `.ref/CnC_Generals_Zero_Hour/GeneralsMD` (canonical checkout) or against solar.io's install (profile `stock`) with throwaway scripts that use `@threat-command/formats` and `@threat-command/importer`. **[derived]** means worked out from EA source but not yet proven on data; the named test must prove it. **[unverified]** marks an estimate or an assumption the coder must confirm. OpenSAGE (`src/OpenSage.Game/Data/Map/*`, `Terrain/Terrain.cs`) was read as prior art for the format and the renderer; EA source is the spec wherever they differ.

**Gate:** a stock skirmish map renders with terrain, water and placed objects. Done means the gate passes on solar.io's stock install, with screenshots of three stock maps (Tournament Desert, Tournament Island, Tournament Lake) for solar.io to compare with the original.

---

## 1. Summary

Milestone 3 imports Zero Hour maps and shows them in the viewer.

1. **Reading maps (`@threat-command/formats`).** A `.map` is an optional compression wrapper (`EAR\0` RefPack, `ZL1`–`ZL9` zlib, or none) around a "chunky" file: a `CkMp` table of chunk names, then nested chunks `{id u32, version u16, size i32}`. All 150 stock maps parse with the eight top-level chunk types they contain; all 64 skirmish maps are RefPack [verified]. `@threat-command/formats` gets a RefPack decoder, a zlib inflate wrapper over the web-standard `DecompressionStream`, the chunk reader, raw parsers for the eight chunk types, and a PNG decoder (plus 16-bit and greyscale PNG encoding).
2. **Importing maps (`@threat-command/importer`).** `convertMap` turns one map into engine-native files in a new **`zh-maps`** pack: `map.json` (logic: size, borders, heights, start positions and waypoints, object placements by ruleset id, water areas, players), `look.json` (terrain texture slots, blend and cliff tables, lighting, water look), `height.png` (8-bit grey, exact) and `cells.png` (16-bit RGBA, one pixel per cell). `Terrain.ini` becomes `zh-skin/terrain/types.json` plus terrain PNGs; `Water.ini` becomes `zh-skin/water.json`. The same function runs in `threat-command import` (all 64 official skirmish maps) and in the viewer's worker (one map on demand), byte for byte as Milestone 1 did for units.
3. **A key fact makes the terrain simple.** In every one of the 12,963,231 cells of the 64 skirmish maps, the base tile, the blend tile and the three-way blend tile are exactly the tile that world-position tiling would pick: tile `((x>>1) mod W, (y>>1) mod W)` of the texture class, quarter `(x&1, y&1)` [verified]. So a cell only needs a texture slot, not a tile index, and the renderer can tile textures by world position, as OpenSAGE does. The importer still checks this per cell and reports any exception.
4. **Rendering (viewer).** Terrain is one shared-vertex heightmap grid (cut into 64×64-cell patches) with a GLSL `ShaderMaterial`: terrain textures in a `RawTexture2DArray`, `cells.png` as an integer data texture, per-cell blend alpha interpolated over the same triangle split EA uses, cliff UV overrides, EA's macro "light map" noise texture, and per-vertex lighting computed with EA's `doTheLight` formula from the map's `GlobalLighting`. Standing water and rivers are meshes from the water polygons with EA's colour rule and depth-based opacity. Placed objects reuse Milestone 1 visual states (default state, models only), baked into static prototypes and drawn with Babylon thin instances.
5. **Team colour, faithful version (replaces decision D5's tint).** EA recolours two things, and only when the draw module has `OkToChangeModelColor` and the colour is not black [verified, `W3DModelDraw::replaceIndicatorColor`, `W3DAssetManager.cpp:739`]: meshes named `HOUSECOLOR*` get their material colour set to the house colour (what the M1 tint already does), and textures named `ZHC*` are remapped. `ZHCA*` textures (all 58 in stock) use their alpha as a mask: every pixel with alpha < 255 gets the house colour's hue and its saturation multiplied by the house colour's saturation, value kept, then the texture is made opaque. `ZHCD*` (palette in the top row) is EA-supported but unused in stock. The viewer implements both as pure functions with EA's exact HSV code.

Main trade-offs: (a) a shader over a data texture instead of EA's four-vertices-per-cell mesh: the largest map has 670×630 vertices, and EA's layout would need 1.7 M vertices and CPU UVs; (b) a texture array needs equal layer sizes, so smaller terrain textures are upscaled to the map's largest (640 px at most) on load; (c) objects are static prototypes, so no animation on the map, which the scope asks for; (d) roads and bridges (51 and 21 of the 64 skirmish maps) are **not** in this plan's gate unless solar.io says so (section 12, S1).

---

## 2. Context and requirements

### 2.1 User journeys

- **J1 Import.** `npm run threat-command -- import --data <zh> --out <dir> --profile stock` also writes `zh-maps/` (64 maps) and the terrain and water files in `zh-skin/`, and exits 0. `--maps all` imports all 150 stock maps; `--maps none` skips the phase.
- **J2 Browse maps.** In the viewer, "Maps" mode lists the 64 official skirmish maps with their display names ("Tournament Desert") and player counts. Picking one converts it in the worker and shows terrain, water and objects within a few seconds, then lets the user orbit, zoom and jump to a start position.
- **J3 Compare.** A preset "game" camera at a start position (EA's pitch 37.5° and height 232 [verified, `GameData.ini`]) and a top-down overview give repeatable screenshots for side-by-side comparison with the original.
- **J4 Team colour.** In unit mode the colour picker now recolours `ZHCA` infantry textures the way the game does (the Ranger turns red rather than getting a red-tinted vest); on maps, objects take their owner's colour.

### 2.2 Non-functional requirements

| Area | Requirement |
|---|---|
| Fidelity | Heights, cell texture slots, blend corner alphas and diagonals, cliff UVs, water heights and polygons, object positions and angles equal what EA's loaders compute (section 3). Every map chunk the importer parses is consumed to its last byte. |
| Separation | No Zero Hour chunk name, dict key or INI field name in `map.json`, `look.json`, `types.json`, `water.json` outside `unmapped` blocks and opaque ids. `apps/` reads only `@threat-command/packs` types. |
| Determinism | Same inputs, importer version and Node major → byte-identical files. Browser-made PNGs may differ in bytes (stored zlib), never in pixels (D4 from M1). Floats from the map are written as the shortest decimal that rounds back to the same float32. |
| Browser safety | Map reader, decompression and PNG codec in `@threat-command/formats` (no `fs`, no `Buffer`). |
| Performance [unverified targets] | Map phase adds under 30 s to `threat-command import` on crichton. In the browser, Tournament Desert loads (worker conversion + objects) in under 15 s cold and under 3 s when cached; overview of the largest skirmish map (Twilight Flame, 630×630) renders at 30 fps or better on crichton. |
| Safety | Install read-only. Synthetic fixtures only (built in tests). No EA bytes committed. |
| Ops | Local only. The launchd viewer on 7100 is never stopped; QA servers use 7102+. No secrets, auth, LLM or new ports (same justified deviation from the fleet's web-service rules as Milestones 1 and 2). |

### 2.3 Constraints and assumptions

- Stack and conventions from Milestones 1–2. Babylon 9.28 is the only renderer dependency; `RawTexture2DArray`, `ShaderMaterial`, integer textures and thin instances are all in 9.28 [verified in `node_modules/@babylonjs/core`]. No new runtime dependencies.
- Load order as D8 and `source/loadOrder.ts`: `MapsZH.big` before `ZH_Generals/maps.big`; `TerrainZH.big` before `Terrain.big`; `INIZH.big.stock.bak` supplies `Terrain.ini` and `Water.ini`.
- `docs/units/` and `docs/skins/` belong to another session; untouched.
- Assumption: the viewer keeps working from the worker (dev data or folder picker), as in Milestone 1; reading CLI-written packs over HTTP is not required for the gate.

---

## 3. Verified facts the design rests on

### 3.1 Map files in the stock install [verified, probe over all 150 maps]

| Item | Value |
|---|---|
| `.map` files | 150: 116 in `MapsZH.big`, 34 only in `base:maps.big` (VFS path `maps/<name>/<name>.map`) |
| Compression | 145 RefPack (`EAR\0` + u32 LE uncompressed size), 4 none (`CkMp`), 1 zlib (`ZL5\0` + size) |
| Top-level chunks (every map) | `HeightMapData` v4, `BlendTileData` v6/7/8, `WorldInfo` v1, `SidesList` v3, `ObjectsList` v3, `PolygonTriggers` v3/4, `GlobalLighting` v3, `WaypointsList` v1 |
| Official skirmish maps | 64 (62 ZH, 2 base): `Player_1_Start`… waypoints ≥ 2, which is EA's `isMultiplayer` rule; matches `maps/mapcache.ini` (150 entries, 64 with `isOfficial = yes` and `isMultiplayer = yes`) |
| Skirmish map sizes | 270–670 × 270–630 height samples, borders 20–75, 1–5 boundaries |
| Terrain classes per map | up to 43; edge-texture classes: **0 in every map**; blend descriptors up to 15,336; cliff UV entries up to 30,384 |
| Positional tiling | 12,963,231 cells: base 0 exceptions, 1,654,617 blend cells 0 exceptions, 25,366 three-way cells 0 exceptions |
| Blend descriptors | each has exactly one of horizontal / vertical / right diagonal / left diagonal; `inverted` bit 0 (inverted) and bit 1 (forced flip) both occur; long diagonals 143k uses |
| Cliff-mapped cells | 25,764 in 9 skirmish maps (Tournament Lake 120, Dark Night 19,958) |
| Time of day | skirmish: morning 24, afternoon 31, evening 1, night 8 |
| Water | 400 standing-water polygons and 126 rivers over all maps; 48 skirmish maps have standing water, 13 have rivers |
| Roads / bridges | road points in 51 skirmish maps, bridge points in 21 |
| Placed objects | 111–3,567 per skirmish map (excluding waypoints, roads, bridges); 172,213 of 173,620 object lines over all maps resolve to an object template; unresolved: 1,349 `Scorch` (terrain decals) and 58 others, all in campaign maps |
| Map names | `WorldInfo.mapName` is a CSF label (`MAP:TourneyArena` → "Tournament Desert", case-insensitive) |
| Per-map `map.ini` | 82 maps; the three gate maps override `WaterTransparency` only |

### 3.2 Container and chunk format [verified, `DataChunk.cpp`, `CompressionManager.cpp`, `refdecode.cpp`]

- `CachedFileInputStream::open` decompresses the whole file when `getCompressionType` recognises the first 4 bytes (`EAR\0`, `ZL1\0`…`ZL9\0`, `NOX\0`, `EAB\0`, `EAH\0`); bytes 4–7 are the uncompressed length (LE). If the decompressed length differs, EA silently uses the raw bytes. Stock needs only RefPack, zlib and none; `NOX`, `EAB`, `EAH` are reported as unsupported.
- RefPack stream: 2-byte big-endian type (`0x8000` → 4-byte sizes, `0x0100` → a compressed-size field to skip), big-endian uncompressed length, then commands: short form (`b0 < 0x80`), int form (`< 0xC0`), very-int form (`< 0xE0`), literal run `((b0&0x1F)<<2)+4` while ≤ 112, else end with `b0&3` literals. Offsets are `d - 1 - offset` (EA source; the probe decoder written from it decoded all 145 RefPack maps to their declared sizes).
- Table of contents: `CkMp`, `i32 count`, then `count × {u8 len, len bytes name, u32 id}`.
- Chunk header: `u32 id, u16 version, i32 dataSize`; nested chunks follow the same rule until the parent's data is used up. Strings: `u16 len` + bytes (ASCII) or `u16 len` + UTF-16LE (Unicode). Dict: `u16 count`, then `count × {i32 (nameId<<8 | type), value}` with types 0 bool (u8), 1 int (i32), 2 real (f32), 3 ASCII string, 4 Unicode string.

### 3.3 Chunk payloads [verified, `WorldHeightMap.cpp`, `PolygonTrigger.cpp`, `SidesList.cpp`, `MapReaderWriterInfo.h`]

| Chunk | Payload (version gates) |
|---|---|
| `HeightMapData` | `width, height`, `borderSize` (v≥3), `numBoundaries` + `{x,y}` i32 pairs (v≥4; else one = size − 2·border), `dataSize = width·height`, `u8` heights; v1 is half-resolution and is resampled |
| `BlendTileData` | `len = dataSize`; `i16 tileNdx[dataSize]`, `i16 blendTileNdx[]`, `i16 extraBlendTileNdx[]` (v≥6), `i16 cliffInfoNdx[]` (v≥5), cliff-state bits (v7: rows of `(width+1)/8` bytes, a historical bug; v≥8: `(width+7)/8`), `numBitmapTiles`, `numBlendedTiles`, `numCliffInfo` (v≥5), `numTextureClasses × {firstTile, numTiles, width, legacy, name}`, (v≥4) `numEdgeTiles`, `numEdgeTextureClasses × {firstTile, numTiles, width, name}`, then for i = 1..numBlendedTiles−1 `{i32 blendNdx, u8 horiz, vert, rightDiagonal, leftDiagonal, inverted, u8 longDiagonal (v≥3), i32 customBlendEdgeClass (v≥4), i32 0x7ADA0000}`, then for i = 1..numCliffInfo−1 `{i32 tileIndex, 8 × f32 u0 v0 … u3 v3, u8 flip, u8 mutant}` |
| `ObjectsList` | nested `Object` chunks: `f32 x, y, z` (z forced 0 for v≤2), `f32 angle` (radians), `i32 flags`, name, dict (v≥2); objects with z outside [−1000, 3187.5] are dropped |
| `PolygonTriggers` | `count × {name, layerName (v≥4), i32 id, u8 isWater (v≥2), u8 isRiver + i32 riverStart (v≥3), numPoints × i32 x, y, z}`; polygons with < 2 points are dropped; v1 adds one water area |
| `GlobalLighting` | `i32 timeOfDay` (1 morning … 4 night), then 4 × {terrain light 0, object light 0, (v≥2) object lights 1–2, (v≥3) terrain lights 1–2}, each light `ambient rgb, diffuse rgb, lightPos xyz` (f32); optional trailing `u32 shadowColor` |
| `WorldInfo` | one dict (`mapName`, `weather`, `compression`) |
| `SidesList` | `count × {dict, buildList}` then (v≥2) `teamCount × dict`, then a nested `PlayerScriptsList` chunk (scripts: out of scope, skipped by size) |

Units: `MAP_XY_FACTOR = 10` world units per cell, `MAP_HEIGHT_SCALE = 10/16 = 0.625` per height step [verified, `MapObject.h:60`]. Grid index `i` is world `x = (i − border) · 10` (`ADJUST_FROM_INDEX_TO_REAL`). World is Z-up, x east, y north.

### 3.4 How EA textures the terrain [verified, `WorldHeightMap.cpp`, `HeightMap.cpp`, `TerrainTex.cpp`, `TileData.h`]

- `Terrain.ini` (`Terrain <name>` blocks: `Texture`, `Class`, `BlendEdges`, `RestrictConstruction`; a repeated name overlays the existing entry; new entries copy `DefaultTerrain`) names the TGA, read from `Art/Terrain/<Texture>` with no DDS fallback. Stock: 291 blocks, 247 distinct names; 235 resolve (220 in `base:Terrain.big`, 15 in `TerrainZH.big`), 12 point at missing files; TGAs are 64–640 px square, 24 or 32 bit. Two classes used by Armored Fury (`RocksType5b`, `CliffLargeType5`) are not defined at all; every other class in the 64 maps resolves and its TGA has the tile count the map expects.
- A texture class is a W×W grid of 64-px tiles (W ≤ 10). A cell's `tileNdx` is `tile << 2 | quarter`: the cell shows one 32×32 quarter (`quarter & 1` = right half, `quarter & 2` = upper half). Tile `firstTile + i + j·W` is column `i` from the left and row `j` from the bottom of the image as displayed; image up is world north. Combined with 3.1's positional fact: **cell (x, y) samples the class image at `((x mod 2W) + s, (y mod 2W) + t) / 2W`, with v measured up from the image bottom** [derived; the WP-C stub-map test and the real screenshots prove orientation].
- A blend draws the blend tile over the base with **per-corner alpha** (0 or 255 at the cell's corners 0 = (x, y), 1 = (x+1, y), 2 = (x+1, y+1), 3 = (x, y+1)), interpolated across the cell's two triangles. `getAlphaUVData` sets the corners and a diagonal flag from the descriptor: horizontal → corners {1,2}, inverted {0,3}; vertical → {2,3}, inverted {0,1}; right diagonal → {2} with flip, inverted {1}; left diagonal → {3}, inverted {0} with flip; long diagonals add the two neighbours; forced flip (`inverted & 2`) on horizontal and vertical. The three-way layer (`extraBlendTileNdx`, `Use3WayTerrainBlends = 1` in stock `GameData.ini`) uses the same rule (`getExtraAlphaUVData`).
- `FLIP_TRIANGLES` is defined: a flagged cell rotates its 4 vertices, moving the split from diagonal 0–2 to 1–3. Cliff-stretched cells instead flip when `|h0 − h2| > |h1 − h3|`.
- Cliff cells (`AdjustCliffTextures = Yes`): when the cell's tile is in the same class as the cliff entry's tile, the 4 corner UVs come from the cliff entry, offset to the class (`getUVForTileIndex`). In class-image units (v down from the top) that is `u = info.u · 32/W`, `v = 1 + info.v · 32/W` [derived from the 2048-px atlas arithmetic; OpenSAGE's `× 64` in cell units agrees].
- Vertex colour = `clamp(ambient₀ + Σᵢ clamp(N·(−lightPosᵢ), 0, 1) · diffuseᵢ, 0, 1)` per channel over the 3 terrain lights of the map's time of day; only light 0 adds ambient (`doTheLight`). Normals from central differences of neighbouring heights (`HeightMap.cpp` ~380).
- `UseLightMap = Yes` [verified, `GameData.ini`]: a macro noise texture (`TSNoiseUrb.tga` by default) is multiplied in with world UV `xy / 315` (`STRETCH_FACTOR = 1/(63·10/2)`, `W3DShaderManager.cpp:1607`). The exact stage op is [unverified]; WP-C confirms modulate versus modulate-2x from the shader setup.

### 3.5 Water [verified, `W3DWater.cpp`, `Water.cpp`, `BaseHeightMap.cpp`]

- Water areas are polygon triggers with `isWater`. Standing water (`!isRiver`) is drawn as trapezoids `(p0, p_k, p_k+1, p_k+2)` for k = 1, 3, 5… at each point's z (in stock every polygon has one z); `getWaterHeight` uses point 0's z. Rivers are strips from `riverStart` with the texture scrolling along the river (`drawRiverWater`).
- Texture `WaterTransparency.StandingWaterTexture` (`TWWater01.tga`, in `base:Textures.big`), UV = world / 150 plus a small wobble. Colour: if `StandingWaterColor` is white, `(terrainAmbient₀ + Σ max(0, −lightPosᵢ.z) · diffuseᵢ) × WaterSet[tod].DiffuseColor`, else `StandingWaterColor`; alpha from `DiffuseColor.A`. `UScrollPerMS`/`VScrollPerMS` scroll it.
- Shore softness: opacity grows with depth below the surface up to `TransparentWaterMinOpacity` at `TransparentWaterDepth` (stock 1.0 and 3.0; the three gate maps' `map.ini` set 0.6 and 8.0). EA does it with a destination-alpha shoreline pass (`BaseHeightMap.cpp` 1600–1780); the exact curve is [derived], WP-C reproduces it from that code.

### 3.6 Placed objects [verified, `GameLogic.cpp` 1780–1900, `MapObject.h`]

- Skipped: objects with no template (waypoints, lights, scorches), road and bridge points (`flags & 0x06`, `& 0x30`), bridge-like templates (placed earlier, by the bridge code). Shrubbery is kept (`UseTrees = Yes`). `KINDOF_OPTIMIZED_TREE` objects become tree-buffer draws; `KINDOF_PROP` objects become props; both are still drawn at the same place.
- Position: `(x, y, z + groundHeight(x, y))`, orientation `normalizeAngle(angle)` about Z.
- Owner: dict `originalOwner` names a team; the team's `teamOwner` names a side (player); colour = side dict `playerColor` if present (campaign maps only), else the faction's `PlayerTemplate.PreferredColor` (civilian: white) [derived for neutral: `Player` colour default is [unverified]].
- Draw modules: of all placed objects, 86,157 resolve to tree draws, 70,292 to one model draw, 4,862 to several, 10,902 to none [verified].

### 3.7 House colour [verified, `W3DAssetManager.cpp` 395–700, 919–1000, 1209–1222; `W3DModelDraw.cpp:3212`; `colorspace.h`]

- Recolouring happens only when the draw module has `OkToChangeModelColor` and `(color & 0xFFFFFF) != 0`.
- Mesh: name after the first `.` (or the whole name) starts with `HOUSECOLOR` (case-insensitive) → every vertex material's ambient and diffuse = the house colour (existing values ignored).
- Texture: name starts with `ZHC`. Fourth letter `D`: only the 16-pixel palette in the top row is replaced by `houseColorScale[i]/255 × colour` with `houseColorScale = {255,239,223,211,195,174,167,151,135,123,107,91,79,63,47,35}`. Fourth letter `A`: for each pixel with `255 − alpha > 0`, `hsv = RGB_To_HSV(pixel)`, `hsv.h = house.h`, `hsv.s *= house.s`, back to RGB with `REAL_TO_INT` (truncation) of `× 255`; then alpha = 255 for every pixel. A grey house colour has hue −1 and saturation 0, so masked pixels become grey.
- Stock: 58 `ZHCA_*.tga` (infantry), 0 `ZHCD_*`.

---

## 4. Architecture overview

### 4.1 Data flow

```
 VFS (M1) ──► formats/map: decompressEa ─► readChunkFile (CkMp, chunk tree) ─► parseRawMap ─► RawMap (EA field names, raw arrays)
                                                                                                │
 data/ini/terrain.ini ─► importer/maps/terrainTypes ─► zh-skin/terrain/types.json + terrain/*.png │
 data/ini/water.ini (+ maps/<m>/map.ini) ─► importer/maps/water ─► zh-skin/water.json             │
                                                                                                ▼
                             importer/maps/convertMap ─► MapV0 (map.json) + MapLookV0 (look.json) + height.png + cells.png
                             importer/maps/listMaps   ─► MapIndexV0 (maps.json)   (official skirmish = start spots ≥ 2)
                                   │                                   │
               pipeline/importPacks (CLI, all maps)        viewer worker (one map on demand, same bytes)
                                   │                                   │
                                   ▼                                   ▼
                              packs on disk               page: MemoryPackSource per pack
                                                                       │
            viewer/map: MapView ─► TerrainView (grid patches + terrain shader + texture array)
                                ├► WaterView (standing water, rivers)
                                └► ObjectLayer (prototypes from visual states default state, thin instances, house colour)
```

### 4.2 File layout and owners (section 9 has the work packages)

```
packages/formats/src/
  compress/  refpack.ts inflate.ts eaCompression.ts index.ts             (A)   RefPack, DecompressionStream zlib, EA wrapper
  map/       chunks.ts dict.ts rawMap.ts parse*.ts index.ts               (A)   chunk reader + raw parsers
  map/types.ts                                                           (P0)  RawMap types (frozen)
  image/pngDecode.ts                                                     (A)   decodePng (8/16-bit, grey/RGB/RGBA, non-interlaced)
  image/png.ts                                                           (A)   adds encodePngRaw (grey8, rgba16); encodePng unchanged
  testing/mapBuilder.ts testing/refpackEncode.ts                         (A)   synthetic .map writer, test-only RefPack encoder
  index.ts                                                               (P0)  exports

packages/packs/src/
  maps.ts                                                                (P0)  MapIndexV0, MapV0, MapLookV0, TerrainTypesV0, WaterSettingsV0, cell codec constants
  validateMaps.ts                                                        (B)   validators (stubs in P0)
  cellCodec.ts                                                           (P0)  encode/decode of one cells.png pixel (shared by importer and viewer; pure)
  schema.ts                                                              (P0)  PackManifestV0.kind gains 'maps'
  index.ts                                                               (P0)
packages/packs/schemas/ maps.schema.json map.schema.json map-look.schema.json terrain-types.schema.json water.schema.json  (B)
packages/packs/tests/ mapsValidate.test.ts cellCodec.test.ts (B); schemaSync.test.ts (B adds the five)

packages/importer/src/maps/
  contracts.ts index.ts                                                  (P0)
  terrainTypes.ts water.ts listMaps.ts convertMap.ts cells.ts blendShapes.ts objects.ts players.ts floats.ts  (B)
packages/importer/src/pipeline/importPacks.ts                            (B)   maps phase
packages/importer/src/pipeline/convertMap.ts                             (B)   browser entry: one map + its terrain/water textures
packages/importer/src/cli.ts                                             (B)   --maps official|all|none
packages/importer/tests/maps/*  tests/realdata/maps.real.test.ts         (B)
docs/formats/maps.md (B, new) · docs/formats/pack.md (B, layout)

apps/viewer/src/map/
  terrainMesh.ts lighting.ts blendAlpha.ts terrainMaterial.ts textureArray.ts water.ts terrainView.ts  (C)
  stubMap.ts                                                             (C)   in-code synthetic map pack (like stubPack)
  mapView.ts objectLayer.ts prototypes.ts placement.ts stateForMap.ts    (D)
apps/viewer/src/render/houseColor.ts                                     (D)   EA recolour (pure) + Babylon texture/material apply
apps/viewer/src/render/materials.ts unitView.ts                          (D)   tint replaced by houseColor
apps/viewer/src/data/mapSource.ts                                        (D)
apps/viewer/src/ui/mapList.ts ui/app.ts ui/dom.ts styles.css             (D)
apps/viewer/src/worker/protocol.ts                                       (P0)  message types (frozen)
apps/viewer/src/worker/backend.ts worker/client.ts worker/importWorker.ts (D)
apps/viewer/src/dev/testHooks.ts                                         (D)   __gen.map hooks
apps/viewer/tests/map/* (C: terrainMesh, lighting, blendAlpha, water) (D: placement, prototypes, houseColor, mapSource, protocol)
docs/formats/visual-states.md (D: team colour section) · docs/decisions.md (P0 after section 12 is decided)
```

### 4.3 Pack layout after Milestone 3

```
packs/zh-maps/pack.json                     kind "maps", depends on zh-rules and zh-skin
              maps.json                     gen.maps/0: index of every imported map
              maps/<slug>/map.json          gen.map/0: logic
                         look.json          gen.map-look/0: appearance
                         height.png         8-bit grey, width × height samples
                         cells.png          16-bit RGBA, (width−1) × (height−1) cells
packs/zh-skin/terrain/types.json            gen.terrain-types/0
              terrain/<key>.png             terrain textures (one per TerrainType texture used by any imported map)
              water.json                    gen.water/0
              textures/twwater01.png, tsnoiseurb.png …  (water and macro textures, through the M1 texture path)
```

Why a separate pack kind: a map, like a unit pack, is something that will be shipped on its own (solar.io's own maps later), and it carries both logic (heights, placements, water areas the sim needs in Milestone 4) and looks. Inside the pack the two stay in separate files (`map.json` vs `look.json` and the PNG layers), so principle 4 holds at file level. Terrain types and water settings are shared looks and live in the skin.

---

## 5. Phase-0 contracts (exact)

### 5.1 `@threat-command/formats/src/map/types.ts` (raw, EA names allowed: this is the raw reader)

```ts
export interface RawChunk { name: string; version: number; offset: number /* first payload byte */; size: number; children?: RawChunk[] }
export type RawDictValue = { type: 'bool'; value: boolean } | { type: 'int'; value: number } | { type: 'real'; value: number /* float32 as read */ }
  | { type: 'ascii'; value: string } | { type: 'unicode'; value: string };
export type RawDict = Array<[key: string, value: RawDictValue]>;                // file order kept
export interface RawLight { ambient: [number, number, number]; diffuse: [number, number, number]; lightPos: [number, number, number] }
export interface RawTextureClass { firstTile: number; numTiles: number; width: number; name: string }
export interface RawBlendTile { blendNdx: number; horiz: number; vert: number; rightDiagonal: number; leftDiagonal: number; inverted: number; longDiagonal: number; customBlendEdgeClass: number }
export interface RawCliffInfo { tileIndex: number; uv: [number, number, number, number, number, number, number, number]; flip: number; mutant: number }
export interface RawMapObject { x: number; y: number; z: number; angle: number; flags: number; name: string; dict: RawDict; chunkVersion: number }
export interface RawPolygon { name: string; layerName: string; id: number; isWater: boolean; isRiver: boolean; riverStart: number; points: [number, number, number][] }
export interface RawSide { dict: RawDict; buildList: Array<{ buildingName: string; templateName: string; x: number; y: number; angle: number; initiallyBuilt: boolean; numRebuilds: number }> }
export interface RawMap {
  compression: 'none' | 'refpack' | 'zlib';
  chunks: RawChunk[];                                   // full tree, for reporting
  heightMap: { version: number; width: number; height: number; border: number; boundaries: [number, number][]; data: Uint8Array };
  blendTiles: { version: number; tileNdx: Int16Array; blendTileNdx: Int16Array; extraBlendTileNdx: Int16Array; cliffInfoNdx: Int16Array;
    cliffState: Uint8Array /* rows of (width+7)>>3 bytes, normalised from v7 */; numBitmapTiles: number; numBlendedTiles: number;
    textureClasses: RawTextureClass[]; edgeTextureClasses: RawTextureClass[]; numEdgeTiles: number;
    blendedTiles: RawBlendTile[] /* index 0 unused (null descriptor) */; cliffInfo: RawCliffInfo[] /* index 0 = default */ };
  worldInfo: RawDict;
  sides: RawSide[]; teams: RawDict[]; scriptsBytes: number /* size of the skipped PlayerScriptsList */;
  objects: RawMapObject[];                              // file order, after EA's z-range drop
  droppedObjects: number;
  polygons: RawPolygon[];                               // after EA's < 2 point drop; v1 auto water area added
  lighting: { version: number; timeOfDay: number; terrain: RawLight[][] /* [4][3] */; objects: RawLight[][] /* [4][3] */; shadowColor: number | null };
  waypointLinks: Array<[number, number]>;               // WaypointsList
  unknownChunks: string[];                              // top-level chunk names with no parser (kept for the report)
}
export class MapFormatError extends Error { constructor(message: string, readonly offset: number) { super(message); } }
export declare function decompressEa(bytes: Uint8Array): Promise<{ data: Uint8Array; compression: RawMap['compression'] }>;
export declare function parseRawMap(bytes: Uint8Array /* as stored, compressed or not */): Promise<RawMap>;
```

`parseRawMap` throws `MapFormatError` on a truncated chunk, a chunk that is not consumed exactly (for parsed types), a missing `CkMp`, or an unsupported compression tag.

### 5.2 `@threat-command/formats` image additions

```ts
export interface RawImage { width: number; height: number; channels: 1 | 2 | 3 | 4; bitDepth: 8 | 16; data: Uint8Array | Uint16Array /* row 0 = top */ }
export declare function encodePngRaw(img: RawImage, opts?: { deflate?: Deflate }): Uint8Array;   // deterministic, filter 0 per row
export declare function decodePng(bytes: Uint8Array): Promise<RawImage>;                           // all filter types, non-interlaced; rejects others
export declare function inflateZlib(bytes: Uint8Array): Promise<Uint8Array>;                       // DecompressionStream('deflate')
```

### 5.3 `@threat-command/packs/src/maps.ts`

```ts
export type TimeOfDayV0 = 'morning' | 'afternoon' | 'evening' | 'night';
export interface RgbV0 { r: number; g: number; b: number }                      // 0..1 floats (lights) — see each field
export interface MapIndexV0 { schema: 'gen.maps/0'; maps: MapIndexEntryV0[] }  // sorted by id
export interface MapIndexEntryV0 { id: string /* 'zh.tournament-desert' */; label: string | null; path: string /* 'maps/tournament-desert/map.json' */;
  official: boolean; skirmish: boolean; players: number; size: [number, number] /* playable world units x, y */ }

export interface MapV0 {
  schema: 'gen.map/0'; id: string; label: string | null;
  grid: { samplesX: number; samplesY: number; cellSize: 10; heightStep: 0.625; border: number /* cells */ };
  heights: string;                                   // pack path of height.png
  boundaries: [number, number][];                    // playable extents in cells from the border corner
  weather: 'normal' | 'snowy';
  players: MapPlayerV0[];                            // file order; index 0 is the neutral player in stock
  teams: { name: string; player: number }[];
  startPositions: [number, number, number][];        // Player_1_Start… in order, world units
  waypoints: { id: number; name: string; position: [number, number, number]; labels: string[]; biDirectional: boolean; links: number[] }[];
  objects: MapObjectV0[];                            // placeable objects, file order
  waterAreas: { name: string; kind: 'standing' | 'river'; height: number; riverStart: number | null; points: [number, number, number][] }[];
  deferred: { roads: number; bridges: number; scorches: number; lights: number; unresolved: { name: string; count: number }[]; scriptsBytes: number };
  unmapped: { key: string; value: unknown }[];       // world dict entries not used natively
}
export interface MapPlayerV0 { name: string; faction: string | null /* ruleset faction id 'zh.FactionAmerica' */; human: boolean; color: string | null /* '#rrggbb' explicit only */ }
export interface MapObjectV0 {
  object: string;                                    // ruleset object id 'zh.TreeDogwood3'
  position: [number, number, number];                // x, y world; z = offset above ground (EA adds ground height at spawn)
  angle: number;                                     // radians, counter-clockwise about +z from +x
  team: number | null;                               // index into teams
  name: string | null; health: number | null /* percent */; snowModels: boolean; nightModels: boolean; mirror: boolean;
  unmapped: { key: string; value: unknown }[];       // remaining dict entries, verbatim (sorted by key)
}

export interface MapLookV0 {
  schema: 'gen.map-look/0'; id: string;
  cells: string;                                     // pack path of cells.png
  textures: { type: string /* terrain type id */; tilesAcross: number }[];   // slot = index (≤ 255)
  cliffUvs: { slot: number; uv: [number, number, number, number, number, number, number, number] }[];  // corners SW SE NE NW, class-image units, v down
  timeOfDay: TimeOfDayV0;
  lighting: Record<TimeOfDayV0, { terrain: LightV0[]; objects: LightV0[] }>;  // 3 each
  shadowColor: string | null;                        // '#aarrggbb'
  water: { minOpacity: number; transparentDepth: number; color: [number, number, number] | null; texture: string | null; additive: boolean | null };  // per-map overrides (null = skin default)
  playerColors: string[];                            // '#rrggbb' per MapV0.players index, resolved (explicit, else faction preferred, else white)
  macroTexture: string;                              // skin pack path
}
export interface LightV0 { ambient: [number, number, number]; diffuse: [number, number, number]; direction: [number, number, number] /* EA lightPos, world z-up */ }

export interface TerrainTypesV0 { schema: 'gen.terrain-types/0'; types: { id: string; texture: string | null /* skin path */; tilesAcross: number; className: string; blendEdges: boolean; restrictConstruction: boolean }[] }
export interface WaterSettingsV0 { schema: 'gen.water/0';
  sets: Record<TimeOfDayV0, { skyTexture: string | null; waterTexture: string | null; diffuse: [number, number, number, number]; transparentDiffuse: [number, number, number, number];
    vertexColors: [number, number, number, number][]; scrollPerMs: [number, number]; skyTexelsPerUnit: number; repeatCount: number }>;
  transparency: { minOpacity: number; transparentDepth: number; standingColor: [number, number, number]; standingTexture: string | null; additive: boolean; radarColor: [number, number, number] } }
```

`@threat-command/packs/src/cellCodec.ts` (pure, shared by importer and viewer):

```ts
export const CELL_NONE = 0xff;                       // texture slot meaning "no texture class"
export interface CellLayer { slot: number; corners: number /* bit i = corner i alpha 255 */; flip: boolean }
export interface Cell { base: number /* slot */; geomFlip: boolean; blend: CellLayer | null; extra: CellLayer | null; cliff: number /* 0 none, i → cliffUvs[i-1] */ }
// R = base | geomFlip << 15; G = blend ? slot | (corners | flip << 4) << 8 : 0; B = extra (same); A = cliff
// 16 bits per channel. A present layer must not be {slot 0, corners 0, flip false} (it would read as absent): encodeCell
// throws RangeError on that and on any out-of-range field (base, slot <= 255; corners <= 15; cliff <= 65535).
export declare function encodeCell(c: Cell): [number, number, number, number];
export declare function decodeCell(r: number, g: number, b: number, a: number): Cell;
```

`cells.png` and `height.png` rows run from north to south: PNG row 0 is grid row `samplesY − 1` (cells: `samplesY − 2`), so the images read as a top-down view with north up.

### 5.4 `@threat-command/importer/src/maps/contracts.ts`

```ts
export interface MapListing { id: string; vfsPath: string; label: string | null; official: boolean; skirmish: boolean; players: number }
export declare function listMaps(vfs: Vfs, text: CsfTable | null, opts?: { scope: 'official' | 'all' }): Promise<{ maps: MapListing[]; diagnostics: Diagnostic[] }>;
export interface ConvertedMap {
  id: string;
  files: Map<string, Uint8Array>;                    // pack-qualified: 'zh-maps/maps/<slug>/map.json', 'zh-skin/terrain/<key>.png', …
  map: MapV0; look: MapLookV0;
  objectIds: string[];                               // distinct ruleset ids placed, sorted (the viewer converts their visual states)
  diagnostics: Diagnostic[];
}
export declare function convertMap(data: GameData, id: string, opts?: { session?: ConversionSession; deflate?: Deflate; skip?: ReadonlySet<string> }): Promise<ConvertedMap>;
```

### 5.5 Viewer worker protocol additions (`apps/viewer/src/worker/protocol.ts`)

```ts
| { t: 'maps'; reqId: number }                                   → { t: 'maps'; reqId; index: MapIndexV0 }
| { t: 'convertMap'; reqId: number; id: string }                 → { t: 'map'; reqId; id; files: [string, ArrayBuffer][] /* pack-qualified */; objectIds: string[]; diagnostics: Diagnostic[] }
| { t: 'convertUnits'; reqId: number; ids: string[] }            → { t: 'unitsConverted'; reqId; files: [string, ArrayBuffer][] /* skin-relative */; diagnostics: Diagnostic[] }
```

---

## 6. Design details

### 6.1 Reading (WP-A)

- `decompressEa` follows `getCompressionType` exactly (8-byte minimum; tag then LE length); a length mismatch after decompression is a `MapFormatError` (EA falls back to raw bytes; the importer reports instead of guessing).
- The chunk reader is a pure function over a `DataView`; parsers are registered by `(name, parent)` like `DataChunkInput::registerParser`. Unknown chunks are skipped by size and named in `unknownChunks`. Every registered parser must end exactly at its chunk end (EA asserts this in debug builds).
- `parseRawMap` resamples v1 height and blend data exactly as EA does (stock never uses v1).
- `mapBuilder` (testing) writes any combination of chunk versions from a `RawMap`-shaped input, and `refpackEncode` emits literal runs plus short, int and very-int copies so every decoder branch has a fixture.

### 6.2 Terrain types, water, textures (WP-B)

- `Terrain.ini` and `Default/Terrain.ini` load in EA order (default first); `Terrain X` finds or creates (copy of `DefaultTerrain`), then parses fields; the last value of a repeated block wins. Id `zh.<name>`; `className` is the lower-camel engine name of `Class` (name table, as in Milestone 2); `tilesAcross = min(10, floor(tgaWidth / 64))` capped as `countTiles` does.
- Terrain textures resolve from `art/terrain/<texture>` only, decode with the M1 TGA decoder, and write `zh-skin/terrain/<lowercase stem>.png`. Only textures used by an imported map are written (CLI writes the union; the browser sends the map's own set).
- `Water.ini` (`WaterSet <TOD>`, `WaterTransparency`) → `water.json`; per-map `maps/<m>/map.ini` `WaterTransparency` → `look.water` overrides. Other `map.ini` blocks are counted in the report, not imported. Texture names resolve through `resolveTexture` (M1), written under `zh-skin/textures/`.

### 6.3 Map conversion (WP-B)

- **Id:** `zh.` + the map folder name lowercased with spaces → `-` (`zh.tournament-desert`); `label` = CSF lookup of `WorldInfo.mapName`.
- **Listing:** skirmish = `Player_1_Start`, `Player_2_Start`, … present consecutively from 1 with count ≥ 2 (EA stops at the first gap); `official` = the map came from an archive. `scope: 'official'` (default) keeps skirmish maps.
- **Heights:** `height.png` = the raw bytes, rows north-first. **Cells:** for each cell (x < samplesX−1, y < samplesY−1): base slot = index of the texture class containing `tileNdx >> 2`; check positional tiling (3.4); blend and extra layers from the descriptor table through `blendShapes.ts` (the getAlphaUVData table, written once, tested with literal vectors per flag combination); `geomFlip` = blend flip, or the cliff height rule when the cell is cliff-mapped and its class matches; cliff index → `cliffUvs` (only entries actually referenced, renumbered in first-use order). A non-positional cell, an edge-class blend (`customBlendEdgeClass ≥ 0`) or an undefined class is an `error`/`warning` diagnostic with the cell coordinates; the cell renders with slot `CELL_NONE` (placeholder colour) rather than failing the map.
- **Objects:** skip as 3.6; `object` = `zh.<name>` when the name is an object in the resolved catalog, else counted in `deferred.unresolved`; native fields from the dict (`objectName`, `originalOwner` → team index, `objectInitialHealth`, `objectUseSnowModels`, `objectUseNightModels`, flag `0x1` mirror); everything else verbatim in `unmapped`. Waypoints from objects with `waypointID`, links from `WaypointsList`.
- **Players and teams:** `playerName`, `playerFaction` (→ `zh.<faction>` when a player template exists), `playerIsHuman`, `playerColor`; teams `teamName`/`teamOwner`. Build lists and the remaining team dict keys are not imported (counted).
- **Lighting:** time-of-day enum to name; `direction` = EA `lightPos` unchanged.
- **Floats:** `floats.ts` writes each float32 as the shortest decimal string that `Math.fround` maps back to the same value (so `86` stays `86`, not `86.0000…`).
- **`listMaps` cost:** listing parses `HeightMapData`, `WorldInfo` and the `ObjectsList` waypoints of every candidate map (decompress all 150, about 15 MB) [unverified: under 2 s in the worker]. If slow, cache per VFS session.

### 6.4 Pipeline and CLI (WP-B)

`importPacks` gains `maps?: { scope: 'official' | 'all' }` (CLI default `official`; `--maps none` omits it). It lists maps, converts each, writes `zh-maps/pack.json`, `maps.json`, the per-map files, the union of terrain textures, `water.json`, `terrain/types.json`, and adds `maps*` totals to `import-report.json` (maps converted, diagnostics by code, deferred counts). Every file is validated before writing (`validateMap`, `validateMapLook`, …). A map with an error diagnostic is still written; `threat-command import` exits 1 only if a map fails to parse (the parser is expected to read all 150).

### 6.5 Terrain rendering (WP-C)

- **Space:** a `mapRoot` node rotated −90° about X holds everything in EA world units (x east, y north, z up); this is the same rotation the M1 glb roots use, so the scene stays right-handed Y-up.
- **Mesh (`terrainMesh.ts`, pure):** shared vertices on the sample grid, positions `((i − border)·10, (j − border)·10, h·0.625)`; per-cell index order uses diagonal 0–2, or 1–3 when `geomFlip`; patches of 64×64 cells (bounding boxes for culling); per-vertex colour from `lighting.ts` (3.4 formula, normals exactly as `HeightMap.cpp`). Output: typed arrays, so node tests check them without Babylon.
- **Material (`terrainMaterial.ts`):** GLSL 300 `ShaderMaterial`. Inputs: `sampler2DArray terrain` (one layer per texture slot, layer size = largest slot texture, others resized with canvas bilinear on load, mipmapped, `REPEAT`), `usampler2D cells` (RGBA16UI, `NEAREST`), `sampler2D cliffs` (RGBA32F, 2 texels per entry), `sampler2D macro`, `vec2 borderCells`. Fragment: cell = floor(gridPos); local (s, t); for each layer, UV = `(cell mod 2W + (s, t)) / 2W` with v flipped to image space (or the cliff UVs interpolated over the cell's triangle when the layer's slot matches); base colour, then `mix` with the blend layer by its corner alpha interpolated over **that layer's** triangle split, then the three-way layer the same way; × vertex colour; × macro (stage op per 3.4). `blendAlpha.ts` is the JS reference of the alpha interpolation that the shader mirrors line for line, so node tests pin it.
- **Texture slots:** `textureArray.ts` loads each slot's PNG from the skin pack (decodePng), resizes, uploads a `RawTexture2DArray`. Missing slot → a magenta/black checker layer.
- **Water (`water.ts`):** standing areas as EA's trapezoid fan at each area's height, rivers as strips from `riverStart`; `ShaderMaterial` with the standing texture (UV world/150, scroll per ms), colour per 3.5, alpha = water-set alpha × depth curve, depth from sampling `height.png` data as a float texture under the fragment. No reflections, caustics or sky (deferred).
- **Stub map (`stubMap.ts`):** an in-code 8×8-cell map pack with two solid-colour textures (red, green), one horizontal blend, one right-diagonal blend with flip, one three-way cell and one cliff cell; the Demo button can load it, and the browser QA reads pixels at known screen points (section 8.3).

### 6.6 Map mode, objects and house colour (WP-D)

- **UI:** a mode switch (Units | Maps) in the header; `MapList` lists `maps.json` entries (label, player count, official/skirmish filter); `MapView` owns terrain, water and objects; camera presets `overview` (fit the playable area from above) and `game` (pitch 37.5°, height 232 above ground at a start position, yaw 0 [verified values]; field of view [unverified, take EA's W3DView default]) plus orbit. URL params `?map=<id>&cam=overview|start1..8` make screenshots repeatable.
- **Objects (`prototypes.ts`, `objectLayer.ts`):** for each distinct object id, convert visual states (batched `convertUnits`), pick each part's state with `stateForMap.ts` (the default state, or the state whose conditions best match `{snow}` / `{night}` when the map's weather or time of day and the object's flags call for them; the matching rule follows `W3DModelDraw`'s best-match search [unverified, read it]), load the glbs through the M1 container cache, apply hidden nodes and `attachTo`, then flatten the visible meshes into one static mesh per material in object space (root rotation dropped, because `mapRoot` already converts Z-up), keyed by `(object id, house colour)`. Each placement becomes a thin instance with matrix `T(x, y, z + ground(x, y)) · Rz(angle)`; `ground` interpolates the height grid over the same triangle split as the mesh (`placement.ts`, pure). Tree, model and multi-model objects share this path; `none` renderers draw nothing; a missing model draws the M1 magenta placeholder once per prototype and is counted.
- **House colour (`houseColor.ts`):** pure `recolorZhcaRgba(rgba, color)`, `recolorZhcdPalette(rgba, color)`, `rgbToHsv`/`hsvToRgb` copied from `colorspace.h`, and `houseColorMaterialColor(color)`. Babylon side: for materials with `extras.gen.teamColor === 'texture'`, read the albedo texture's PNG from the pack, recolour, upload as a `RawTexture` (cached by asset and colour); `'mesh'` materials get albedo = colour (the M1 behaviour, now gated by the part's `teamColor` flag as before); only when the colour is not black. `setTeamTint` is removed; the unit view's colour picker calls the new path. Map objects use `look.playerColors[team.player]`.
- **Test hooks:** `__gen.map = { list(), load(id, cam?), snapshot(), setCamera(preset), pixel(x, y) }`; `snapshot()` returns counts: cells, patches, texture slots, missing slots, water areas drawn, prototypes, instances, placeholders, objects skipped by reason, load timings, errors.

---

## 7. Acceptance criteria (the gate)

1. **Import.** `threat-command import --profile stock` exits 0 and writes `zh-maps/maps.json` with **64** maps (equal to the official multiplayer set in `maps/mapcache.ini`, checked by the real test), each with `map.json`, `look.json`, `height.png`, `cells.png` that pass validation; `zh-skin/terrain/types.json` lists the **247** distinct stock types (291 `Terrain` blocks, repeats overlaid); `--maps all` converts all **150** maps with 0 parse failures.
2. **Terrain data.** For all 64 maps: `height.png` pixels equal the raw height bytes (north-first); 0 non-positional cells; the only class diagnostics are the 2 undefined classes in Armored Fury; every cell's decoded blend and extra layer equal an independent re-derivation from the raw descriptors (oracle test, section 8.2); Tournament Lake has 120 cliff cells.
3. **Viewer.** On crichton with dev data, Maps mode lists 64 maps with their CSF names; Tournament Desert, Tournament Island and Tournament Lake each load with `snapshot()` showing 0 missing texture slots, water areas drawn equal to `map.json` water areas (2, 1, 1), instances equal to placeable objects minus `none`-renderer objects, 0 page errors, and load under 15 s cold.
4. **Screenshots.** For each of the three maps, an `overview` and a `start1` screenshot at 1920×1080, delivered to solar.io with the snapshot JSON; solar.io compares them with the original. Gate passes on solar.io's judgement.
5. **House colour.** Recolour functions match literal vectors computed by hand from EA's code (section 8.1); in unit mode a Ranger with colour `#ff0000` shows hue-shifted (not tinted) masked texels, verified by a pixel read through the test hook.
6. **Determinism.** Two imports give the same tree hash; for Tournament Desert the browser's `convertMap` JSON files are byte-identical and its PNGs pixel-identical to the CLI's.

---

## 8. Test strategy

Rules as in Milestones 1–2: synthetic fixtures built in code; each acceptance criterion has a named test the coder has shown to fail by breaking the mechanism (report the mutation and the failing test); assert counts and non-emptiness; hard-code expected values; run counts checked with `scripts/assert-test-count.mjs`.

### 8.1 Synthetic tests (CI)

- **Compression (A):** RefPack round-trip over inputs that force each command form (short, int, very-int, literal runs of 4–112, end with 0–3 literals, 3- and 4-byte size headers, the skip-ulen bit); a hand-written 20-byte RefPack stream with its literal expected output; `ZL5` via Node `zlib.deflateSync` in the test; length mismatch → error; unknown tag → passthrough as `none`.
- **Chunks (A):** TOC and chunk tree from `mapBuilder`; dict of all five types; unknown chunk skipped and named; a parser that under-reads → error naming the chunk; `BlendTileData` v5, v6, v7 (short cliff rows) and v8 each round-trip; `ObjectsList` v1 (no dict, z = 0), v2 (z = 0), v3; `PolygonTriggers` v1 (auto water area), v3, v4; `GlobalLighting` v1 vs v3 light counts; height v4 with 3 boundaries; z-range object drop.
- **PNG (A):** encode/decode round-trip for grey8, RGBA8, RGBA16; decoder handles all five filter types (fixture written in the test with each filter); 16-bit values above 255 survive.
- **Cell codec (B):** encode/decode round-trip for every shape code and flags; `CELL_NONE`; bit 15 flip.
- **Blend shapes (B):** one test per descriptor kind with literal corner masks and flip from 3.4 (horizontal, inverted, forced flip, vertical, right/left diagonal both polarities, long diagonals, edge class → zero corners + diagnostic).
- **Map conversion (B):** a synthetic 6×6 map through `convertMap`: literal `map.json`/`look.json` excerpts (ids, positions, team index, unmapped keys, deferred counts), height.png rows north-first, cells with a deliberately non-positional cell → diagnostic with coordinates, undefined class → `CELL_NONE` + warning, cliff renumbering, float formatting (`86`, `0.1` as float32 → `0.1`), two runs byte-identical.
- **Terrain types and water (B):** repeated `Terrain` block overlays; default copy; `map.ini` override; texture missing → `texture: null` + warning.
- **Listing (B):** start spots 1, 2 → skirmish; 1, 3 → not (gap); label lookup case-insensitive.
- **Terrain mesh and lighting (C):** 3×3 grid → literal positions with border, index order with and without `geomFlip`, patch split at 64; `doTheLight` vectors (ambient only from light 0, clamps); water colour rule both branches.
- **Blend alpha (C):** `blendAlpha(s, t, corners, flip)` literal values at the 4 corners, the centre and the two triangle interiors, both diagonals.
- **Placement (D):** ground height interpolation on both diagonals; matrix for angle π/2 maps +x to +y; z offset added.
- **House colour (D):** `rgbToHsv`/`hsvToRgb` vectors from `colorspace.h` (grey, pure red, h = 360 wrap); ZHCA: pixel alpha 255 unchanged and stays opaque, alpha 0 and 254 recoloured, output alpha 255, truncation (`0.999 × 255` → 254); ZHCD: palette row only; black colour → no change; `OkToChangeModelColor` false → no change.
- **State for map (D):** default state on a normal map; snow state chosen when weather snowy and the object allows it; night state likewise.
- **Worker protocol (D):** `maps`, `convertMap`, `convertUnits` round-trips with transferable buffers and `sent` de-duplication (as M1's `workerProtocol.test.ts`).

### 8.2 Real-data tests (`GEN_ZH_DATA`, local; `packages/importer/tests/realdata/maps.real.test.ts`, B; integration finishes it)

- All 150 maps parse, each parsed chunk consumed exactly; compression counts 145/4/1.
- 64 official skirmish maps; the id set equals the `isOfficial = yes` and `isMultiplayer = yes` entries of `maps/mapcache.ini` (decoded from its quoted-printable keys by the test itself).
- **Independent cell oracle** (`realdata/oracle/blendOracle.ts`): re-reads the raw arrays with its own `DataView` code (not `parseRawMap`) and its own transcription of `getAlphaUVData`, and compares every cell of the 64 maps with `decodeCell(cells.png)`.
- Hand-typed spot values: Tournament Desert 270×340, border 35, boundary 204×270, 2 start positions, 2 water areas at height 86, time of day morning, label "Tournament Desert"; Tournament Lake 120 cliff cells, water 137; Tournament Island water at 4, 6 bridge points deferred.
- Terrain types: 2 undefined classes (Armored Fury only), 0 missing textures among classes used by the 64 maps.
- CLI vs browser identity for Tournament Desert (criterion 6).

### 8.3 Browser QA (integration, Agent Brave)

1. From the worktree: `GEN_ZH_DATA="<install>" npx vite --config apps/viewer/vite.config.ts --port 7102 --strictPort` (never touch 7100).
2. `browser_tabs {action: "new", url: "http://127.0.0.1:7102/?dev-data=1"}`; `browser_resize` 1920×1080.
3. Stub map: load it, read `__gen.map.pixel` at the 8 planned points (red cell centre, green cell centre, blend midpoints on both diagonals, cliff cell) and compare with expected colours within ±8 per channel. This is the shader's could-fail check.
4. For each gate map: `await __gen.map.load('zh.tournament-desert', 'overview')`, `snapshot()` saved as JSON, screenshot; `setCamera('start1')`, screenshot. Same for Island and Lake. Files go to `<worktree>/.scratch/m3/` (gitignored), named `<map>-<cam>.png`.
5. Unit mode: Ranger with colour `#ff0000`, pixel read on a masked texel, screenshot.
6. `browser_console_messages` must show no errors; close the tab on every exit path; never `browser_close`.

### 8.4 Mutations that must make named tests fail (report each)

| # | Mutation | Must fail |
|---|---|---|
| 1 | RefPack short form: drop the `+1` in the back-reference (`ref = d - offset`) | RefPack round-trip, hand-written stream test; real: all maps parse |
| 2 | Read `extraBlendTileNdx` for v5 | BlendTileData v5 round-trip |
| 3 | v7 cliff rows use `(w+7)/8` | v7 round-trip; real: all maps parse (Tournament maps are v8, others v7) |
| 4 | Swap horizontal inverted corners ({0,3} ↔ {1,2}) | blend-shape horizontal test; real blend oracle |
| 5 | Ignore `inverted & 2` (forced flip) | blend-shape forced-flip test; real oracle |
| 6 | height.png rows south-first | height orientation test; real height pixel test |
| 7 | Positional check always passes | non-positional synthetic cell diagnostic test |
| 8 | Skirmish rule counts start spots past a gap | listing gap test; real 64-map / MapCache comparison |
| 9 | Terrain.ini first-wins on repeated blocks | terrain types overlay test |
| 10 | Ambient summed over all three lights | lighting vector test |
| 11 | Mesh ignores `geomFlip` | terrain-mesh index test; stub-map pixel check on the flipped cell |
| 12 | Blend alpha bilinear instead of per-triangle | blendAlpha interior test; stub-map diagonal pixel check |
| 13 | Placement drops ground height (or negates angle) | placement tests |
| 14 | ZHCA mask polarity inverted (`alpha > 0` recoloured) or alpha blend instead of hue shift | house-colour ZHCA tests; browser Ranger pixel |
| 15 | Water: rivers treated as standing water | water-area classification test; real Tournament City counts |
| 16 | Floats written as raw doubles | float formatting test |

Equivalent mutants to state rather than count: edge-class blends (none in stock; covered synthetically); `NOX`/`EAB`/`EAH` compression (none in stock); height and blend v1 resampling (no v1 in stock).

---

## 9. Work packages

Four coders after phase 0, file ownership disjoint (section 4.2). Agent-hours are one coding agent's working hours [unverified estimates].

### Phase 0 — contracts (orchestrator or coder A, 3–4 agent-hours)

Files: `packages/formats/src/map/types.ts` plus stub exports (`decompressEa`, `parseRawMap`, `encodePngRaw`, `decodePng`, `inflateZlib` throw "not implemented"), `packages/formats/src/index.ts`; `packages/packs/src/maps.ts`, `cellCodec.ts` (implemented: it is small and both sides need it), `schema.ts` (`kind` adds `'maps'`), `validateMaps.ts` stubs, `index.ts`; `packages/importer/src/maps/contracts.ts`, `maps/index.ts` stubs, `packages/importer/src/index.ts` exports; `apps/viewer/src/worker/protocol.ts` additions; ADRs in `docs/decisions.md` once section 12 is decided.

Done condition:
```bash
npm run typecheck && npx vitest run && npx tsx -e "import('@threat-command/packs').then(m=>process.exit(typeof m.decodeCell==='function'?0:1))"
```

### WP-A — Map reader, decompression, PNG codec (`@threat-command/formats`), 7–9 agent-hours

**Goal:** `parseRawMap` that reads every stock map exactly as EA does; PNG decode and 16-bit/grey encode; test builders.
**Provides:** `decompressEa`, `parseRawMap`, `inflateZlib`, `decodePng`, `encodePngRaw`, `testing/mapBuilder`, `testing/refpackEncode`.
**Consumes:** P0 types only.

Acceptance criteria:
1. Every section 8.1 compression, chunk and PNG test passes, and mutations 1–3 each fail a named test (evidence per mutation).
2. A local script (not committed) or the B real test shows all 150 stock maps parse with every parsed chunk consumed exactly, compression 145/4/1.
3. No `fs`/`Buffer` in `packages/formats/src` (existing lint test extended if present, else a grep test).

Done condition:
```bash
npm run typecheck && npx vitest run packages/formats/tests/compress packages/formats/tests/map packages/formats/tests/image --reporter=json --outputFile=.scratch/a.json && node scripts/assert-test-count.mjs .scratch/a.json 35
```

### WP-B — Map import, terrain types, water, pipeline, spec (`@threat-command/importer`, `@threat-command/packs` validators), 12–14 agent-hours

**Goal:** `listMaps`, `convertMap`, terrain types, water, the `zh-maps` pack in `threat-command import`, validators and schemas, `docs/formats/maps.md` (one page: files, coordinate conventions, cell codec, shape table, units) and `pack.md`.
**Provides:** everything under `packages/importer/src/maps/`, `pipeline/convertMap.ts`, maps phase in `importPacks`, CLI flag, `validateMaps.ts`, five JSON Schemas, real-data map tests and the blend oracle.
**Consumes:** P0 contracts; `RawMap` fixtures built directly in tests until A lands (B's synthetic tests never need the binary reader); A merged for the real tests.

Acceptance criteria:
1. Section 8.1 tests for codec, shapes, conversion, terrain types, water and listing pass; mutations 4–9, 15, 16 each fail a named test.
2. On solar.io's install (after A): criteria 1, 2 and 6 of section 7 pass (`maps.real.test.ts`).
3. Two synthetic imports with maps give identical tree hashes; all written map files validate.

Done condition:
```bash
npm run typecheck && npx vitest run packages/packs/tests packages/importer/tests/maps packages/importer/tests/pipeline --reporter=json --outputFile=.scratch/b.json && node scripts/assert-test-count.mjs .scratch/b.json 45 \
 && GEN_ZH_DATA="$ZH" GEN_REAL_REQUIRED=1 npx vitest run packages/importer/tests/realdata/maps.real.test.ts
```

### WP-C — Terrain and water rendering (viewer), 11–13 agent-hours

**Goal:** `TerrainView` and `WaterView` from a `MapV0` + `MapLookV0` + pack, the stub map, and the pure mesh/lighting/alpha/water functions.
**Provides:** `apps/viewer/src/map/{terrainMesh,lighting,blendAlpha,terrainMaterial,textureArray,water,terrainView,stubMap}.ts`, tests, a `TerrainView.snapshot()` (patches, slots, missing slots, water areas).
**Consumes:** P0 pack types and `cellCodec`; `decodePng` (stub until A merges: tests use raw arrays; the stub map builds textures in memory). No dependency on B or D.

Acceptance criteria:
1. Pure-function tests (mesh, lighting, blend alpha, water colour) pass; mutations 10–12 each fail a named test.
2. In the browser (port 7102, demo stub map): the 8 pixel probes of section 8.3 match; a broken flip (mutation 11) visibly fails a probe.
3. Twilight Flame–sized synthetic grid (630×630) builds in under 2 s in the browser and renders at ≥ 30 fps on crichton [unverified target; report the measurement].

Done condition:
```bash
npm run typecheck && npx vitest run apps/viewer/tests/map/terrain apps/viewer/tests/map/lighting apps/viewer/tests/map/blendAlpha apps/viewer/tests/map/water --reporter=json --outputFile=.scratch/c.json && node scripts/assert-test-count.mjs .scratch/c.json 25
# plus the stub-map browser probe (section 8.3 step 3) with evidence JSON
```

### WP-D — Map mode, objects, house colour, worker (viewer), 11–13 agent-hours

**Goal:** Maps mode in the UI, map loading through the worker, object prototypes and thin instances, the EA house-colour remap replacing the tint, test hooks and camera presets.
**Provides:** `apps/viewer/src/map/{mapView,objectLayer,prototypes,placement,stateForMap}.ts`, `render/houseColor.ts`, changes to `render/materials.ts`, `render/unitView.ts`, `data/mapSource.ts`, `ui/*`, `worker/{backend,client,importWorker}.ts`, `dev/testHooks.ts`; `docs/formats/visual-states.md` team-colour section.
**Consumes:** P0 protocol and pack types; C's `TerrainView` and B's `convertMap` at integration (until then `MapView` runs with C's stub map or a placeholder flat grid, and the backend's `convertMap` path is tested with a fake importer).

Acceptance criteria:
1. Placement, house colour, state-for-map and protocol tests pass; mutations 13 and 14 each fail a named test.
2. Unit mode: the colour picker uses the new recolour; the M1 unit QA still passes (`variations`, `stateLogic` suites green; browser check of the 10 reference units loads with 0 errors).
3. A synthetic map with 1,000 placements of 5 object ids renders with 5 prototypes and 1,000 instances (snapshot) at ≥ 30 fps on crichton.

Done condition:
```bash
npm run typecheck && npx vitest run apps/viewer/tests --reporter=json --outputFile=.scratch/d.json && node scripts/assert-test-count.mjs .scratch/d.json 147
# (the viewer suite has 117 tests at 94e3b72; D adds at least 30; C's tests count too if merged first, so raise the floor accordingly)
```

### Integration pass (one coder, 5–7 agent-hours)

Merge order A → B → C → D. Wire `MapView` to B's worker path and C's views; run the real-data suite; browser QA per 8.3 on the three gate maps; save screenshots and snapshot JSON under `.scratch/m3/`; tune only what the screenshots show is wrong (orientation, lighting op, water curve), each fix with a test; update `docs/formats/maps.md` with anything learned.

Done condition:
```bash
npm run typecheck && npm test && GEN_ZH_DATA="$ZH" npm run test:real \
 && npm run threat-command -- import --data "$ZH" --out /tmp/m3a --profile stock && npm run threat-command -- import --data "$ZH" --out /tmp/m3b --profile stock && diff -r /tmp/m3a /tmp/m3b
# plus section 8.3 evidence: 6 map screenshots, 3 snapshot JSONs, stub-map probe JSON, Ranger pixel
```

### Order and parallelism

```
P0 ──┬─> WP-A (formats) ───────────────┐
     ├─> WP-B (importer; raw fixtures) ─┼─> B real tests ─┐
     ├─> WP-C (terrain/water; stub map) ┼─────────────────┼─> integration (wire, real QA, screenshots) ─> solar.io's gate
     └─> WP-D (map mode, objects, colour)┘                ┘
```

Total ≈ 50–60 agent-hours (P0 4, A 8, B 13, C 12, D 12, integration 6). With two coders: A+B in one stream (A first), C+D in the other (C first).

Rollback: each package is one merge; nothing existing changes shape except the team-colour path in `materials.ts`/`unitView.ts` (D), which reverts with D.

---

## 10. Cross-cutting concerns

- **Security and data:** no new network surface; the dev-data plugin is unchanged (it already serves the install read-only on 127.0.0.1). Packs stay outside the repo.
- **Observability:** `import-report.json` gains a `maps` section (per map: diagnostics by code, deferred counts, time); the viewer's diagnostics drawer shows map diagnostics; `__gen.map.snapshot()` is the QA surface.
- **Resilience:** a bad map is reported and skipped by the viewer list, never a crash; missing textures render a checker; missing models the M1 placeholder; unresolved object names are counted, not fatal.
- **Performance:** texture array upload is the largest GPU cost (43 layers × 640² × 4 B × 1.33 ≈ 94 MB worst case [derived]); if a map exceeds a budget, fall back to 512 px layers and report it. Worker transfers use transferables as in M1.

---

## 11. Risks and trade-offs

| Risk | Likelihood / impact | Mitigation |
|---|---|---|
| Texture orientation or quarter order wrong (mirrored terrain) | Medium / high | Stub-map pixel probes with asymmetric textures; real screenshots; one switch in `terrainMaterial.ts` |
| Roads and bridges missing make maps look unfinished | Certain / medium | Explicit decision S1; gate maps chosen so Tournament Lake has neither; counts reported in `deferred` |
| Lighting op (modulate vs 2x) or macro texture look off | Medium / low | Read the exact stage setup in `W3DShaderManager`/`BaseHeightMap` before coding; side-by-side screenshots |
| Water shore curve approximate | Medium / low | Port the formula from `BaseHeightMap.cpp` 1600–1780; screenshot review |
| Large maps slow to build or render | Low / medium | Patches, typed arrays, thin instances; measured in C and D criteria |
| Thousands of trees: prototype baking cost | Medium / medium | One prototype per id and colour; trees are few distinct ids (Dogwood1–8 …) |
| House-colour remap needs texture pixels in the page | Low / low | Pack holds the PNG; `decodePng` in the page; cache per colour |
| Snow/night state matching wrong | Low (gate maps are morning, normal) / low | `stateForMap` tests; flagged for the night and snow maps after the gate |
| PNG 16-bit decode bugs | Low / medium | Round-trip and filter tests; real CLI-vs-browser pixel identity |

**Alternatives considered**

- *Terrain: EA's mesh layout (4 vertices per cell, CPU UVs, 2-pass vertex alpha)* — exact by construction but 1.7 M vertices and ~70 MB of vertex data on the largest map; the data-texture shader is exact too (thanks to the verified positional tiling) at a quarter of the vertices. *A baked per-map diffuse texture* — simplest renderer, but at EA's 32 px per cell the largest map needs a 21k-px texture; halving it loses detail that the 4K requirement cares about. *A per-map 2D atlas like EA's 2048-px texture* — needs gutters and manual wrap in the shader; texture arrays wrap in hardware. Chosen: shared grid + texture array + cell data texture (OpenSAGE's approach, re-derived from EA).
- *Cell storage: JSON arrays, a glTF-style `.bin` + JSON, or 16-bit PNG* — PNG stays an open, viewable image and compresses well; the cost is a small PNG decoder (also useful for tests).
- *Maps in `zh-rules` + `zh-skin` vs a `maps` pack kind* — splitting one map over two packs makes user maps awkward to ship; a map pack mirrors the unit-pack idea.
- *House colour in a shader vs CPU remap* — EA remaps the top mip and filters afterwards; a shader would bleed the mask across filtered texels. CPU remap per (texture, colour) is exact and the textures are small.
- *Inflate: own RFC 1951 code vs `DecompressionStream`* — the web standard exists in browsers and Node ≥ 18, so no code to maintain; async is fine because every caller already is.

---

## 12. Open questions and decisions

**For solar.io**

| # | Question | Recommendation |
|---|---|---|
| S1 | Roads (51 of 64 skirmish maps) and bridges (21) are not in this plan. Include them in the M3 gate, or do them right after it? | **Right after, as Milestone 3b** (with scorch decals and cloud shadows). Roads are `W3DRoadBuffer` (3.4k lines) plus `Roads.ini`; bridges need `W3DBridgeBuffer` and bridge models: about 3–4 agent-days. The gate screenshots will show them missing on Tournament Desert and Tournament Island; Tournament Lake has neither. If you want them in the gate, they become WP-E in parallel with C and D. |
| S2 | Gate maps: Tournament Desert, Tournament Island, Tournament Lake? | **Yes.** Desert is the classic 1v1 (water, some roads); Island is low-lying with water at height 4; Lake has cliffs and high water. A road-free alternative is Armored Fury (base game, 6 players). |
| S3 | New pack kind `maps` (`zh-maps`), which changes the architecture's pack table | **Accept** (section 4.3). |

**Defaults the orchestrator can take**

| # | Decision | Recommendation |
|---|---|---|
| D1 | Terrain renderer: shared grid + texture array + cell data texture + GLSL `ShaderMaterial` | Accept (section 11) |
| D2 | Cell storage as 16-bit RGBA `cells.png` with `cellCodec`; heights as 8-bit grey PNG; both north-first | Accept |
| D3 | `@threat-command/formats` gains RefPack, `DecompressionStream` inflate, and a PNG decoder; no new dependencies | Accept |
| D4 | Team colour: EA-faithful (`HOUSECOLOR` mesh colour + `ZHCA` hue shift + `ZHCD` palette, gated by `OkToChangeModelColor` and non-black colour); replaces M1 decision D5's tint | Accept |
| D5 | Lighting: terrain per-vertex with EA's formula and the map's time of day; objects lit by the three object lights as Babylon directional lights plus ambient | Accept |
| D6 | Objects: static default-state prototypes with thin instances; snow/night state chosen from map weather and time of day; no animation on maps | Accept |
| D7 | `threat-command import` converts the 64 official skirmish maps by default (`--maps all` for 150, `--maps none` to skip) | Accept |
| D8 | Not imported in M3: scripts, build lists, team AI fields, `map.ini` blocks other than `WaterTransparency` (counted in the report); roads, bridges, scorches, lights kept as counts in `deferred` | Accept (scripts are a v1 non-goal; the rest arrive with their features) |
| D9 | Edge-class blends (none in stock) report an error diagnostic instead of being implemented | Accept |
| D10 | Map ids `zh.<folder-slug>`; floats written as shortest float32 decimals | Accept |
| D11 | Out of M3: sky box, water reflections and caustics, cloud shadows, shroud, shadows, particle FX on maps | Accept |

---

## 13. Architecture verdict

**Safe to start with caveats.** The container, chunk layouts, terrain texturing rules, water, placement and house-colour rules are verified against EA source and the stock install, and the positional-tiling fact removes the hardest part of faithful terrain. Caveats to settle in flight: texture orientation (proved by the stub-map probes and screenshots), the exact macro-texture and water-shore blend ops (read from EA before coding), the snow/night state match rule, and solar.io's call on roads and bridges (S1).
