# World look, music and audio links (Look milestone WP-C)

What the world-look subsystems read, where they live, how to switch each off, and what each probe measured. All of it is data from the install: no EA file, font or audio is committed.

## Data flow

The phase-0 factories get a `LookSceneContext` with no data access, so the game's data source registers itself with `packages/client/src/look/lookData.ts` when an install is opened (`apps/game/src/data/gameData.ts`, `setLookDataSource`). A subsystem reads through `lookData.doc(id)`, `lookData.file(path)` and `lookData.mapLook(mapId)` (cached; a missing document answers null and the subsystem draws nothing). Skin documents come from `packages/importer/src/skin/**`; generated files come from the worker's `skinFile` (`textures/<stem>.png`, `models/<stem>.glb` for the sky box, `audio/music/<file>.mp3`).

| Subsystem | File | Switch | Data |
|---|---|---|---|
| `objectLight` | `packages/client/src/map/timeOfDay.ts` | `?look=-objectLight` | `environment.json` `lighting`, the map's `look.lighting[tod].objects`, `infantryLightScale` |
| `sky` | `packages/client/src/map/sky.ts` | `-sky` | `environment.json` `skyBox`, `models/new_skybox.glb` |
| `clouds` | `packages/client/src/map/clouds.ts` | `-clouds` | `environment.json` `clouds`, `lookCloud` terrain chunk |
| `lightMap` | `packages/client/src/map/clouds.ts` | `-lightMap` | the terrain's macro texture (`LOD useLightMap`) |
| `water` | `packages/client/src/map/water.ts` | `-water` | `environment.json` `water.bubbles`, `water.noise` |
| `snow` | `packages/client/src/map/snow.ts` | `-snow` | the map's `look.weather` (`map.ini` `Weather`) |
| `music` | `apps/game/src/audio/music.ts` | `-music` | `gen.music/0`, `gen.audio-links/0` |
| terrain decals | `apps/game/src/render/terrainDecals.ts` | (the `scorch` switch is A's) | `textures/exscorch01.png` |

QA handles (set by the subsystems): `__lookC.setTimeOfDay('afternoon' | null)` lights the objects with another time of day's preset; `__lookC.objectLights()` and `__lookC.music()` report state. The game's own `__game.look()` lists every subsystem with its counters.

## What is built and what is not

- **Object light:** the map's three object lights replace the studio light (the studio environment, tone mapping and lights are put away and restored exactly when the map goes). Infantry meshes are lit by a second rig scaled by `InfantryLight*Scale` (x2 at evening and night); the split is by `layerMask` (infantry meshes carry bit 28, the camera sees it).
- **Cloud shadows:** `TSCloudMed` slides at (-0.02, -0.03) per second over terrain, off at night and on Low. Roads join through the same shared chunk and binder (WP-B's road layer registers its material with the world uniforms).
- **Light map:** EA's third terrain stage is the macro texture, already multiplied by the terrain shader; `useLightMap` (off on Low) switches that term.
- **Sky box:** `new_skybox` (five faces) at the camera, `SkyBoxPositionZ` -100, scaled to fit the far plane.
- **Water:** the sparkle layer (bubbles x noise, noise at world / 16 sliding with the river clock). Not built: the river edge alpha texture (`TWAlphaEdge`), the moon (`TSMoonLarg`), the sky plane (`renderSky`: a plane at z = 30 drawn first, which terrain always covers on a map, so it is seen only past the map edge).
- **Snow and rain:** a port of `W3DSnow.cpp` as one point-sprite draw (`SnowBoxDimensions` 200, density, velocity, amplitude, point size); the vertex shader places every flake. Particle cap and LOD do not gate it.
- **Terrain decals:** scorch marks as terrain-hugging patches from the `EXScorch01` 3 x 3 sheet (a port of `updateScorches`). Tread-mark edges (WP-B) are kept per object (`trackEdges`) and counted; the layer draws no tread geometry, so WP-B's `trackLayer.ts` draws the marks.
- **Map objects that cannot be built:** the game draws nothing for them (EA does the same) and counts them in the object layer's snapshot (`placeholders`, `skipped.failed`, `problems`); the viewer passes `drawStandIns` and still shows the magenta cube.
- **Not done:** the `night` and `snow` condition bits for units the sim spawns (the snapshot's conditions come from the sim, which this work does not touch; map objects get both through `stateForMap`), W3DSmudge heat haze (L-D11) and water tracks (`.wak`: the stock skirmish maps ship none).

## Music and audio links

See `docs/formats/music.md` for the compiled programs, the timer unit and the victory and defeat script. Audio links: `skin/audio/links.ts` (objects 1,346, weapons 221, upgrades 54, powers 23 in stock). The catalogue (`realCatalog.ts`) tries the links first and keeps the naming convention as the fallback; the cue table is below.

| Cue | Source now | Was |
|---|---|---|
| select, move, attack | the object's `VoiceSelect`, `VoiceMove`, `VoiceAttack` | convention `<Unit>Voice<Kind>` |
| unit ready | `UnitSpecificSounds` `VoiceCreate` | convention |
| building complete | the builder's `VoiceTaskComplete` (the dozer's) | stand-in |
| weapon fire | the weapon's `FireSound` (`FireSoundLoopTime` in ticks) | `<Unit>Weapon` only |
| unit death | the Sound nugget of the object's FXListDie / SlowDeath lists (`die`, `die2` ...); WP-A's FX dispatcher plays the same events from the FX list | `<Unit>Die` convention |
| upgrade done | the upgrade's `ResearchSound`, else the EVA line | EVA line |
| special power | `InitiateSound` (`power.initiate`) | none |
| victory | `End_<Side>` now, `Eva<Side>_Victory` at 4 s, `UI_AllCheerSound` at 5 s | stand-in |
| defeat | `End_<Side>_Failure` now, `Eva<Side>_Defeat` at 5 s | stand-in |

When WP-A's FX dispatcher lands, the `death.*` cues in `cues.ts` duplicate its death sounds and should be dropped.
