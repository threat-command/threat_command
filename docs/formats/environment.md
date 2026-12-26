# World look documents (`gen.environment/0`, `gen.lod/0`, `gen.map-look/1`)

Skin and map documents of the Look milestone (plan 5.4 and 6). Types: `packages/packs/src/{environment,lod,maps}.ts`. Validators and JSON Schemas: `packages/packs/src/validateEnvironment.ts` and `validateMaps.ts`, `packages/packs/schemas/{environment,lod,map-look-v1}.schema.json`. Importer owner: WP-C (`packages/importer/src/skin/env/`, `maps/{convertMap,mapIni}.ts`).

## `zh-skin/environment.json`

| field | meaning |
|---|---|
| `lighting` | `map`: objects are lit by the map's own object lights (the Zero Hour skin). `studio`: the viewer's studio light (PBR unit packs from other sources) |
| `infantryLightScale` | `InfantryLight*Scale` as multipliers (100 is 1, 200 is 2) for morning, afternoon, evening, night |
| `skyBox` | `DrawSkyBox`, the model path, `SkyBoxPositionZ`, `SkyBoxScale`, and the `Water.ini` `SkyboxTexture*` overrides (none in stock) |
| `clouds`, `lightMap` | the cloud shadow map (scroll per second, off at night) and the noise light map textures |
| `water` | the hard-coded water textures of `W3DWater.cpp`: bubbles, noise, alpha edge, moon, caustics frames |
| `snow` | `Weather.ini`'s snow box (the map's `look.weather` overrides it) |

## `zh-skin/lod.json`

`{ schema, presets[3], gameDataMaxParticleCount }`, presets in the order `low`, `medium`, `high` from `GameLOD.ini` (particle cap, shadow volumes and decals, cloud map, light map, soft water edge, tank track edges, scaffolds, tree sway, emissive night materials, texture reduction, sample counts) plus the particle priority floors of the dynamic level of the same name. Stock: caps 500, 1,500, 3,000; volume shadows only on High.

## `gen.map-look/1`

`gen.map-look/0` plus `weather`: the `Weather` block of the map's `map.ini` (same shape as `environment.snow`) or null. `upgradeMapLookV0` adds `weather: null`; a re-import fills it. `validateMapLook` accepts both versions.

## How the stock install fills it (WP-C, measured)

- `lighting` is `map`; `infantryLightScale` is 1, 1, 2, 2 (`InfantryLight*Scale` 100f, 100f, 200f, 200f); the sky box is `new_skybox` (five faces, +-750) at `SkyBoxPositionZ = -100` and `SkyBoxScale = 8.4`.
- The cloud map is `TSCloudMed.tga`, slid at (-0.02, -0.03) per second and mapped by world position over 315 units (`TerrainTex.cpp`, `W3DShaderManager.cpp` `updateNoise1`); it modulates the lit terrain and is off at night. The "light map" of EA's third terrain stage is the map's macro texture (`TSNoiseUrb.tga` by default), which the terrain shader already multiplies; `useLightMap` switches that term.
- Water extras: `WaterSurfaceBubbles` and `Noise0000` are the sparkle layer (the shader adds bubbles x noise to the water colour, noise at world / 16 sliding with the river clock). `TWAlphaEdge` and the moon `TSMoonLarg` are named and imported but not drawn yet.
- Snow and rain: `Weather.ini` is the default; a map's own `Weather` block (`map.ini`) makes its `look.json` a `gen.map-look/1` with `weather`. In the stock skirmish maps Bitter Winter snows (`ExSnowFlake1`), and Eastern Everglades, Flooded Plains, Rocky Rampage and Winding River rain (`ExRainDrop`).
- `lod.json`: Low 500 particles with no volumes, decals, clouds, light map or soft water edge and half-size textures; Medium 1,500; High 3,000 (volumes on); each with its `DynamicGameLOD` priority and skip mask; track fade ticks 150, 900, 1,800.
