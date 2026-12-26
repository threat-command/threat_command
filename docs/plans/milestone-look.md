# Milestone 10 (Look, UI and Music): the final milestone for a "complete" threat_command

Oct 20, 2026 · systems-architect-planner · for repo `main` at `d5a38c8` (GLA WP-A, WP-B, WP-C, WP-D merged)

**How claims are marked.**
- **[verified]**: checked this session in one of these:
  - EA's GPL source under `.ref/CnC_Generals_Zero_Hour/GeneralsMD/Code` (file and line);
  - the fresh import below;
  - the install's archives, read with a scratch reader;
  - the repo's code.
- **[unverified]**: an estimate or an assumption. The named owner confirms it in their first slice.

**Evidence base.**
- **Fresh import.** `npm run threat-command -- import --data "$GEN_ZH_DATA" --out /private/tmp/gen-packs-look-plan --profile stock --maps official`.
  - Run time: 48.0 s.
  - Output: 7,676 models (0 failed), 5,564 textures, 2,114 objects, 1,462 audio events and 64 maps.
  - Tree hash: `86d3d3c2…`.
- **Scratch tools** (in the scratchpad, not the repo; they read the install read-only):
  - `big.mjs`: a minimal `.big` extractor, first archive wins.
  - `count.py`: INI tallies.
  - `music.mts` and `musickinds.mts`: the music scripts of `SkirmishScripts.scb`, read through `@threat-command/formats` `parseScb`.
  - `shellmap.mts`: decompresses the shell map and scans its scripts.
- **INI sources, in stock load order:** `INIZH.big.stock.bak`, `PatchINI.big`, `PatchZH.big`.
- **Window archives, in stock load order:** `PatchWindow.big.bak`, `WindowZH.big.bak`, `ZH_Generals/Window.big`.

**Work in flight, not planned over.**
- The skin-art session: `tools/skin-art/**`, `content/packs/u2050-*`.
- M8: Drone Operator.

Nothing below touches those paths. The studio light that PBR unit packs need (`studioLight.ts`) is kept for non-Zero-Hour skins (see 5.4).

---

## 1. Summary

**This milestone makes the game look, sound and present itself like Zero Hour, not just play like it.**

There are three strands:
1. **The look pass.**
   - EA's particle systems and FX lists, ported as a deterministic client runtime.
   - Shadows, the map's own lighting and time of day, the sky box, water reflections, cloud shadows and snow.
   - Procedural motion: treads, wheels, turret pitch, recoil, model transitions and finish states.
   - Real muzzle-flash sub-objects, debris, tread marks and tree sway.
   - The special draw modules: laser, rope, tracer and projectile stream.
   - EA's road junction geometry.
   - Real effects in place of every M6b and GLA stand-in.
2. **The original UI.**
   - `.wnd` layouts imported into a skin schema and drawn by a DOM renderer.
   - The in-game control bar from `ControlBar.wnd` and `ControlBarScheme.ini`.
   - The shell: main menu, skirmish setup and map select, options, the load screen and the score screen.
3. **Music and audio links.**
   - EA's own skirmish music scripts, run by a client music director, plus the shell, load and score music.
   - Object and weapon sounds read from the skin instead of the naming convention.

**Architecture in short.**

The sim never depends on any of this.
- **Effects come from events.** Everything visual hangs off sim events the client already receives, plus one new hash-neutral event, `weaponDetonated`. Snapshot condition bits are read as well.
- **Particles are a pure TypeScript port.** EA's `ParticleSys.cpp` is ported to `@threat-command/client/fx`, with no Babylon and no DOM. It steps once per logic tick, exactly as EA does (`ParticleSystemManager::update` returns early on the same logic frame, `ParticleSys.cpp:2930` [verified]).
- **Particles are seeded per system instance.** Effects are reproducible frame by frame, and screenshots and pixel probes are stable.
- **Rendering is a thin batch.** Babylon draws particles as thin-instanced billboards, one batch per texture and blend.

**New skin pack kinds** carry everything the importer now reads for the first time:
- `ParticleSystem.ini`, `FXList.ini` and `DamageFX.ini`;
- the per-object FX bindings;
- `.wnd` layouts, the control bar and shell schemes;
- `Music.ini` and the music scripts;
- the object and weapon audio links;
- the environment textures and the LOD presets.

**Primary trade-offs.**
- **Shadows.** Volume shadows are drawn with a shadow map from the map's sun, not EA's 4,099-line stencil-volume port. The look is close, the cost is far lower, and the trade is solar.io's call (L-S2).
- **UI renderer.** The UI renders in the DOM: hit testing, text and the existing UI models carry over, rather than redrawing EA's 2D quads on a canvas.
- **Music.** The music scripts run in the client. "Track has completed" is audio state, and the deterministic sim must never read it.

**Size and seats.**
- Phase 0: ≈ 6.
- Four packages: A ≈ 17, B ≈ 19, C ≈ 18, D ≈ 14.
- Integration: ≈ 4.
- **Total ≈ 78 agent-days.**

That is above the earlier estimate of ≈ 59–68 (GLA plan §14). This plan adds:
- road junctions (≈ 4.5);
- map object lighting and time of day (≈ 2);
- transitions and finish states (≈ 1.5);
- phase 0 and integration (≈ 10), which the earlier rows did not count.

At the measured ≈ 5 agent-days per coder-hour, that is about 6–7 hours of agent wall clock. solar.io's fidelity reviews set the real pace.

---

## 2. Gate and why

**Gate.** Each item below is checked in a browser on crichton's real data.

1. **Approved frames.** solar.io approves a skirmish frame set (section 8.1, 16 frames) as "looks like Zero Hour". Comparisons are against references he supplies or approves.
2. **Pixel probes and baseline regressions.** Every automated probe (section 8.2) passes, and fails under its named mutation. Every baseline regression (8.3) is within tolerance.
3. **Performance.** The `?bench=look` budget (section 7) holds at 1080p and 4K on crichton.
4. **The UI loop.** A full loop runs on the original UI:
   - main menu → skirmish setup and map select → load screen → play on the `ControlBar.wnd` bar (USA, China and GLA schemes) → victory or defeat → score screen → main menu.
   - All three faction schemes and the M6b and GLA panels work on it.
5. **Music.**
   - Shell music plays in the menus, and the load and score music play on their screens.
   - In game, the faction's skirmish music cycle plays as EA's scripts order it.
   - The victory, defeat, building-complete and death sounds are no longer stand-ins.

**Why this gate.**
- Fidelity of the look cannot be hashed (solar.io judges it), but its mechanisms can be made to fail tests.
- The gate splits accordingly:
  - solar.io's eye decides the frames.
  - Probes and mutations prove each mechanism is actually on screen. This guards the "shipped and dead" failure the fleet keeps hitting.
  - The bench proves it stays playable.

---

## 3. Verified facts the design rests on

### 3.1 Stock data the skin does not carry yet [verified, fresh import and the install's INI]

| Source | Count in stock | In the skin pack today |
|---|--:|---|
| `ParticleSystem` templates (`ParticleSystem.ini`) | **1,087** | none (the file is never read; `grep` of `packages/importer/src` finds no reader) |
| · by type | PARTICLE 1,052 · STREAK 30 · VOLUME_PARTICLE 4 · DRAWABLE 1 | |
| · by shader | ADDITIVE 589 · ALPHA 470 · ALPHA_TEST 26 · MULTIPLY 1 · NONE 1 | |
| · by priority | CRITICAL 396 · WEAPON_EXPLOSION 240 · DEATH_EXPLOSION 154 · WEAPON_TRAIL 60 · UNIT_DAMAGE_FX 59 · AREA_EFFECT 52 · CONSTANT 40 · DUST_TRAIL 34 · SEMI_CONSTANT 24 · BUILDUP 18 · ALWAYS_RENDER 5 · DEBRIS_TRAIL 5 | |
| · velocity types | OUTWARD 490 · ORTHO 405 · SPHERICAL 81 · CYLINDRICAL 60 · HEMISPHERICAL 50 · NONE 1 | |
| · volume types | CYLINDER 431 · POINT 264 · SPHERE 205 · LINE 171 · BOX 15 · NONE 1 | |
| · wind motion PingPong / slave system / per-particle attached system | 8 / 60 / 119 | |
| · particle textures (distinct `ParticleName`) | 80 `.tga` (+1 drawable) | **1 of 80** converted (they are not referenced by any model) |
| `FXList` templates (`FXList.ini`) | **431** | none |
| · nuggets | ParticleSystem 873 · Sound 322 · ViewShake 141 · LightPulse 65 · TerrainScorch 47 · Tracer 18 · FXListAtBonePos 5 | |
| `DamageFX` templates (`DamageFX.ini`) | 11 (referenced on 2,151 armour-set lines) | none |
| `ParticleSysBone` in draw condition states | 20,108 + 748 (transition) + 219 (default) | in `unmapped.json` only |
| `TransitionDamageFX` modules / `FXListDie` modules | 710 / 1,146 | in `unmapped.json` only |
| `BoneFXUpdate`, `BoneFXDamage`, `AnimatedParticleSysBoneClientUpdate`, `LaserUpdate`, `SwayClientUpdate` | 10, 10, 32, 24, 10 | in `unmapped.json` only |
| Weapon look keys | FireFX 283 · VeterancyFireFX 58 · ProjectileDetonationFX 150 · ProjectileExhaust 85 (+71 veteran) · FireSound 231 · WeaponRecoil 57 · LaserBoneName 18 | in `unmapped.json` only |
| `CreateDebris` OCL nuggets | 473 | skin by decision M5-D3, still in `unmapped.json` |
| Muzzle and fire bones per state | WeaponFireFXBone 1,238 · WeaponLaunchBone 1,137 · WeaponMuzzleFlash 878 · WeaponRecoilBone 262 | muzzle flashes only as `hiddenNodes` (visual-states.md) |

**Draw modules.** These counts are the resolved `Draw =` lines in object INIs.

| Draw module | Count | Visual-states renderer today | Missing |
|---|--:|---|---|
| W3DModelDraw | 2,317 | `model` | transitions and finish states are not played; no turret pitch; particles at bones |
| W3DDefaultDraw | 149 | `none` | — |
| W3DTreeDraw | 128 | `tree` | sway, topple FX |
| W3DTruckDraw | 118 | `model` | wheel spin (131 tyre-bone sets), Dust 110 / DirtSpray 98 / PowerslideSpray 82 |
| W3DTankDraw | 75 | `model` | tread UV scroll (TreadAnimationRate 70), tread debris |
| W3DDependencyModelDraw | 26 | `model` | — |
| W3DLaserDraw | 25 | **`unsupported`** | the whole draw |
| W3DOverlord{Aircraft,Truck,Tank}Draw | 12 / 5 / 5 | `model` | the procedural parts of tank and truck |
| W3DTankTruckDraw | 7 | `model` | both |
| W3DProjectileStreamDraw | 7 | **`unsupported`** | the whole draw |
| W3DSupplyDraw | 5 | `model` | the supply pile shrinking [unverified detail] |
| W3DPoliceCarDraw | 3 | `model` | light flashing |
| W3DTracerDraw / W3DRopeDraw / W3DDebrisDraw | 1 / 1 / 1 | **`unsupported`** | the whole draw |

Totals:
- 2,885 draw lines in all.
- Visual-states parts: 2,585 `model`, 179 `none`, 128 `tree`, 35 `unsupported`.
- 4,774 transitions and 332 states with a `finishKey` are imported but never played (`apps/game/src/render/skin.ts` has no transition code [verified by grep]).

**Shadows and the rest.**
- **Shadow types** (resolved per object): SHADOW_VOLUME 1,314, SHADOW_DECAL 310 (194 with their own `ShadowTexture`), NONE 490. The default shadow colour is `0x7fa0a0a0` (`W3DShadow.cpp:102`), and each map carries `look.shadowColor` (`#7fa0a0a0` on Defcon 6). Nothing draws shadows today.
- **TrackMarks** (tread marks): 192 draw modules. `MaxTankTrackEdges` is 100 on the High LOD (`GameLOD.ini`).
- **LOD presets** (`GameLOD.ini`):

  | Preset | MaxParticleCount | Volume shadows | Decal shadows | Cloud map | Light map | Tree sway | Soft water edge |
  |---|--:|---|---|---|---|---|---|
  | Low | 500 | no | no | no | no | no | no |
  | Medium | 1,500 | no | yes | yes | yes | yes | yes |
  | High | 3,000 | yes | yes | yes | yes | yes | yes |

  - `GameData.ini` sets `MaxParticleCount = 2500`.
  - The presets also set `MinParticlePriority` and `MinParticleSkipPriority` (for example `WEAPON_EXPLOSION` and `CRITICAL`).
  - The particle cap removes lower-priority particles first (`ParticleSys.cpp:1715`).

### 3.2 World look [verified]

**Time of day.**
- Maps by time of day: afternoon 31, morning 24, night 8, evening 1.
  - Night: Dark Night, Eastern Everglades, Lights Out, Rocky Rampage, Silent River, Tournament City, Tournament Tundra, Wasteland Warlords.
  - Evening: Final Crusade.
- Each `look.json` already carries `lighting[tod].terrain` and `lighting[tod].objects` (3 lights each).
- Terrain uses its lights (`lighting.ts`). **Objects ignore theirs:** the game scene uses the viewer's studio light (`apps/game/src/render/scene.ts:37`).
- `InfantryLight*Scale` is 100/100/200/200 for morning, afternoon, evening and night (`GameData.ini`; `W3DScene.cpp:884`).

**Sky box.**
- `DrawSkyBox = Yes` in `GameData.ini`.
- The `new_skybox` model is centred on the camera at `SkyBoxPositionZ` (`W3DWater.cpp:1095`, `1726–1731`). `zh-skin/models/new_skybox.glb` already converts.
- Water.ini's `SkyboxTexture*` overrides are commented out in stock.

**Water.**
- `WaterType = 0` is `WATER_TYPE_0_TRANSLUCENT` (`W3DWater.cpp:341`).
- `water.json` already has each set's `skyTexture`, `scrollPerMs`, `skyTexelsPerUnit` and `repeatCount`, but only the soft shore is drawn (D11).
- Hard-coded textures, none converted today: `Noise0000.tga`, `TWAlphaEdge.tga`, `WaterSurfaceBubbles.tga`, `TSMoonLarg.tga`, `caust%02d.tga` (`W3DWater.cpp:81, 1064, 1123–1125`).

**Cloud shadows and light map.**
- The cloud map is a hard-coded `cloudmap.tga` (`TerrainTex.cpp:914`), off at night (`HeightMap.cpp:2012`). Roads take the cloud and noise textures too (`W3DRoadBuffer::drawRoads`, `:3287`).
- `UseCloudMap = Yes` and `UseLightMap` are on from Medium up.

**Snow and weather.**
- Snowfall is disabled in `Weather.ini`. Ten `map.ini` files in `MapsZH.big` set `SnowEnabled = yes`, among them Bitter Winter, Lights Out and Winding River.
- Seven skirmish maps have `weather: "snowy"` in `map.json` (the snow model condition): Bitter Winter, Lights Out, Lone Eagle, Tournament Tundra, TournamentB, Whiteout and Winter Wolf.
- The importer already reads `map.ini` (`maps/convertMap.ts:107`).

**Roads.**
- 51 of 64 skirmish maps have roads.
- `roadLayer.ts` draws straight strips only (decision M3b-D6).
- `W3DRoadBuffer.cpp` (3,408 lines) has `insertCurveSegments`, `insertTeeIntersections`, `insertTee`, `insertY`, `insert4Way`, `offsetH`, `insertCrossTypeJoins`, `loadAlphaJoin` and `miter` (`:366–2881`).

### 3.3 UI [verified]

**Window archives.**
- Under the stock load order, the window archives supply **80 `.wnd` files** with 1,667 windows.
  - `PatchWindow.big.bak` supplies `mainmenu.wnd` and `mapselectmenu.wnd`, and they win because P sorts before W.
  - `WindowZH.big.bak` supplies the other 78.
- **The importer's stock profile loads the hotkey-modded `WindowZH.big` today.** `planLoadOrder` only substitutes `X.big.stock.bak` (`source/loadOrder.ts:12, 38`).
  - The modded archive differs from `.bak` in 5 menu files: main menu, map select, skirmish map select, LAN map select, WOL map select.
  - `ControlBar.wnd` is identical in both.
  - `PatchWindow.big` does not exist at all; only its `.bak` does.
- **Sizes.** `ControlBar.wnd` has 98 windows at a creation resolution of 800×600. The shell files:

  | File | Windows |
  |---|--:|
  | `scorescreen.wnd` | 113 |
  | `optionsmenu.wnd` | 91 |
  | `skirmishgameoptionsmenu.wnd` | 73 |
  | `mainmenu.wnd` | 64 |

  `skirmishmapselectmenu.wnd`, `singleplayerloadscreen.wnd`, `multiplayerloadscreen.wnd`, `shellgameloadscreen.wnd`, `quitmenu.wnd`, `messagebox.wnd`, `victorious.wnd`, `defeat.wnd` and `genpowersshortcutbar{us,china,gla}.wnd` are also present.
- **Gadget styles:** MOUSETRACK 1,244, STATICTEXT 539, PUSHBUTTON 424, USER 411, COMBOBOX 115, CHECKBOX 45, SCROLLLISTBOX 39, PROGRESSBAR 34, ENTRYFIELD 32, RADIOBUTTON 19, HORZSLIDER 8, VERTSLIDER 1.
- **Callbacks.** 21 distinct draw callbacks, including W3DCommandBar{Background,Foreground,Grid,Top,GenExp,HelpPopup}Draw, W3DLeftHUDDraw, W3DRightHUDDraw, W3DPowerDraw, W3DDrawMapPreview, W3DMainMenuDraw, W3DShellMenuSchemeDraw and W3DClockDraw. There are also 55 non-default system callbacks.

**Images and schemes.**
- `.wnd` files reference **202 distinct images**. Only 25 are in `ui/images.json` today, because the importer keeps only the images cameos draw. The INI holds 1,365 `MappedImage` definitions.
- **`ControlBarScheme.ini`** has 14 schemes: America, China, GLA, Observer and ten generals, each `…8x6`. Each scheme carries `ImagePart`, `Layer`, `QueueButtonImage`, `RightHUDImage`, `MoneyUL`, toggle, options and min-max button states, and more. `ShellMenuScheme.ini` has 1 scheme.

**Fonts.**
- Use counts: Arial 955, Times New Roman 522, **Generals 159**, Placard MT Condensed 21, Abadi MT Bold 8, Courier New 1, Courier 1. There are 24 (face, size, bold) variants.
- `Language.ini` adds `UnicodeFontName = "Arial Unicode MS"` and `ResolutionFontAdjustment = 0.7`.
- **No font file is in the install directory or `EnglishZH.big`.**
- macOS ships Arial, Arial Narrow, Times New Roman and Courier New in `/System/Library/Fonts/Supplemental`. Generals, Placard MT and Abadi MT are not there.
- Whether Windows installs a "Generals" face with the game is **[unverified]**.

### 3.4 Music and audio [verified]

**Tracks.**
- `Music.ini`: 68 `MusicTrack` entries naming 58 files, 55 of them present.
  - The three missing names (`boom.wav`, `fk-track01.mp3`, `usa05test.mp3`) are dev leftovers.
  - **The tracks live in `MusicZH.big` (8 MP3) and the base `ZH_Generals/Music.big` (50 MP3, 159 MB).** `docs/formats/audio.md` says "56 MP3 tracks of MusicZH.big": the doc is wrong.
  - The ZH directory's `Music.big` holds only `generalsa.sec`.
- `PlayerTemplate.ini` names `LoadScreenMusic` and `ScoreScreenMusic` per side (for example `Load_USA`, `Score_USA`). They are skin keys in the faction leftovers (`domains.ts:124`).

**Skirmish music is script-driven, from the client's point of view.**
- `SkirmishScripts.scb` has seven music groups on `PlyrCivilian`, 80 scripts in all. The group names and script counts:
  - USA Music 23, USA Music Events 4;
  - China Music 21, China Music Events 4;
  - GLA Music 23, GLA Music Events 4;
  - Observer Music 1.
- They use 9 kinds: `COUNTER` 78, `MUSIC_SET_TRACK` 76, `SET_COUNTER` 54, `SET_MILLISECOND_TIMER` 41, `MUSIC_TRACK_HAS_COMPLETED` 38, `TIMER_EXPIRED` 35, `PLAYER_LOST_OBJECT_TYPE` 12, `PLAYER_HAS_OBJECT_COMPARISON` 3, `SKIRMISH_PLAYER_FACTION` 1.
- The shape: track *n* plays, then a `Game_Silent` gap, then a timer starts track *n*+1; the cycle restarts after the last track. Events (a superweapon built, a key structure lost) interrupt with `End_*` tracks.
- `MUSIC_TRACK_HAS_COMPLETED` reads the audio device. A deterministic sim must never read it.

**Shell music** is driven the same way, by the shell map's own scripts (`MUSIC_SET_TRACK`, `MUSIC_SET_VOLUME`, `Game_USA_10/11`, and the shell events `ShellSkirmishOpened`, `ShellOptionsOpened` …) in `maps/shellmapmd/shellmapmd.map`.

**Audio links.**
- Death sounds come mostly through FXLists: 322 `Sound` nuggets, with `DeathFX` on 1,146 `FXListDie` modules. This is why the naming convention in `realCatalog.ts` misses most deaths.
- Building complete is the dozer's `VoiceTaskComplete` (`DozerUSAVoiceBuildComplete`).
- `EvaEvent` has no victory or defeat entry. Where the victory and defeat sounds come from (likely `MultiplayerScripts.scb` actions) is **[unverified]**: WP-C settles it.

### 3.5 Client code today [verified]

- **One file composes everything.** `apps/game/src/app.ts` (1,539 lines) builds the scene, map layer, effect stand-ins, HUD, control bar, power UI, GLA UI, minimap, setup, start and end screens, and drives the render loop (`:213–279`).
- **Sim events.** The sim posts `weaponFired` (source, slot, weapon, barrel, target), `projectileLaunched`, `objectDied` (`deathType`), `oclRequested` (OCL id and position), `specialPowerFired` and `damaged`.
  - There is **no detonation event**. `DumbProjectile.detonate` is in `combat/projectiles/dumb.ts:230`.
- **Hashes.** State hashes are of world state, and events are only counted (`scenario/run.ts`, `expect.ts`). A new event type is hash-neutral as long as no scenario counts "all events" **[verify in P0 by running every scenario]**.
- **Already drawn.** Turret yaw (`skin.ts:162`), UV scrollers, team colour, instancing, a 60 ms billboard muzzle flash on `weaponFired` (`units.ts`), and `EffectStandIns` (a flash, a ring, a beam line).
- **Engine setup.** `new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true })` (`scene.ts:24`):
  - Canvas reads work, so pixel probes are possible.
  - There is no device-ratio scaling, so `?res=` must be added for 4K.
- **No fps baseline** is recorded anywhere in the repo docs.
- **Hardware.** crichton is an Apple M5 Max with a 5120×2880 display.

---

## 4. Coverage inventory (committed in P0)

**Inventory file.**
- Phase 0 adds `threat-command inventory --look`, which writes `docs/plans/look-inventory.{md,json}`: the counts of 3.1–3.4, plus per item the owner package and "carried / not carried".
- It holds names and counts only, as `behaviour-inventory` does (solar.io may veto committing it, L-S8).
- A real-data test pins the totals: 1,087 / 431 / 11 / 17 draw module types / 3 shadow types / 80 `.wnd` / 202 images / 68 tracks. Any importer change that drops an item fails it.

**End state.** By the end of the milestone every row is "carried" or explicitly out:
- VOLUME_PARTICLE renders as stacked billboards (an approximation, 4 systems).
- W3DSmudge heat haze is not built (2 references).

---

## 5. Design by system

### 5.1 Particle and FX runtime (WP-A)

**Formats.** The importer writes:
- `zh-skin/fx/particles.json` (`gen.particles/0`);
- `zh-skin/fx/fxlists.json` (`gen.fx/0`);
- `zh-skin/fx/damage.json` (`gen.damage-fx/0`).

**Particle templates.**
- Fields keep engine names, in camel case of what each field means: `lifetime [min,max]` in ticks, `alphaKeys[≤8]`, `colorKeys[≤8]`, `sizeRate`, `velocity {kind, …}`, `volume {kind, …}`, `priority`, `blend`, `texture` (pack path).
- Random ranges keep EA's `GameClientRandomValue` distributions (uniform, Gaussian [unverified which keys use Gaussian; WP-A reads `ParticleSys.cpp`]).
- Ticks stay ticks, since EA steps once per logic frame.
- Particle textures are converted into `zh-skin/textures/` (80 files).

**FX lists.** An FX list is an ordered list of typed nuggets:
- `particles` (system, offset, orientToObject, radius, height, count, ricochet …);
- `sound` (audio event id);
- `viewShake` (intensity);
- `lightPulse` (colour, radius, increase and decrease ticks);
- `terrainScorch` (type 1–4 or random, radius);
- `tracer`;
- `fxAtBone`.

The importer rejects unknown nugget types, so the inventory test catches any it missed.

**Runtime (`packages/client/src/fx/`, pure TS, no Babylon).**
- **Manager.**
  - `FxManager.step(tick, ctx)` advances every live system exactly once per new logic tick, as EA does (`ParticleSys.cpp:2930`).
  - Rendering interpolates particle positions between the last two steps. This is a deliberate improvement on EA's 30 Hz judder [recommendation L-D3; solar.io may prefer literal].
- **RNG.** `fx/rng.ts` is a client RNG (the sim's PRNG algorithm, separate stream), seeded per system instance with `hash(tick, sourceId, templateIndex, ordinal)`.
  - The same event stream gives the same particles at any frame rate.
  - It never touches the sim RNG.
- **Emission.** Burst count and delay, initial delay, system lifetime, the volume types (point, line, box, sphere, cylinder; hollow or not) and the velocity types (ortho, spherical, hemispherical, cylindrical, outward). Volume, velocity and size are scaled by `ParticleSystem::m_*` the way `ParticleSys.cpp` does.
- **Per particle.**
  - velocity damping, gravity, drift and wind (PingPong 8);
  - angle and angular rate and damping, size and size rate and damping;
  - alpha and colour keyframes (8 each, linear between keys, `MAX_KEYFRAMES = 8`, `ParticleSys.h:71`).
- **Attached systems.** Slave systems (60), per-particle attached systems (119), `isEmitAboveGroundOnly`, `isGroundAligned`, `isParticleUpTowardsEmitter`.
- **Attachment.** A system is attached to an object or bone through the `BoneLocator` seam (P0, implemented by WP-B in `skin.ts`). It follows its anchor, is destroyed with it (or orphaned, as EA's `m_isOrphaned`), and stops when the object leaves sight.
- **Cap.** `maxParticles` comes from the LOD preset (High 3,000). When the cap is passed, EA's rule removes the oldest particles of the lowest priority first, and `minParticlePriority` / `minParticleSkipPriority` are honoured.
- **Types.**
  - STREAK (30) renders as ribbons between consecutive particles.
  - DRAWABLE (1, `glassshard01`) spawns a client-only model instance.
  - VOLUME_PARTICLE (4) renders as stacked billboards.

**Renderer (`apps/game/src/render/fx/`).**
- **Batches.** One thin-instanced unit quad mesh per (texture, blend) bucket, with per-instance buffers: position, size, angle, RGBA, and a UV rect for future atlases. The `ShaderMaterial` billboards in the vertex shader.
- **Blend.** Additive is `ALPHA_ADD` with no depth write, Alpha is `ALPHA_COMBINE` with no depth write, Alpha-test uses discard at 0.5 with depth write, Multiply is `ALPHA_MULTIPLY`.
- **Draw order.** Buckets draw in EA's priority order, and particles within a bucket in emission order, without depth sorting [unverified that EA does not sort; WP-A checks `W3DParticleSys.cpp`].
- **Cost.** About 6–10 buckets are live in a typical fight. At 3,000 particles the per-frame upload is about 3,000 × 44 B, roughly 130 KB.

**FX nugget sides.**
- `sound` calls the P0 audio seam `audio.playEvent(id, at)`.
- `viewShake` calls the camera seam `camera.shake(intensity)`. P0 adds it to `input/camera.ts` with EA's intensity table [unverified values; WP-A reads `View.cpp`].
- `lightPulse` adds a short-lived point light to a small pool (max 8; the oldest is dropped), with the radius as range.
- `terrainScorch` writes a scorch decal into WP-C's terrain decal layer API (P0 seam). The textures are `EXScorch01..04` [unverified names; WP-A reads `FXList.cpp:457`].
- `tracer` draws a short streak, shared with W3DTracerDraw (WP-B owns the tracer draw, WP-A the nugget, and both use `render/fx/streakRenderer.ts`, owned by A).

**Dispatch (`fx/dispatch.ts`).** This maps events and snapshot changes to FX through the object FX bindings `zh-skin/fx/objects.json` (`gen.object-fx/0`), keyed by ruleset id:

| Trigger | Source of truth | FX |
|---|---|---|
| `weaponFired` | weapon id, barrel, veterancy from the snapshot | `FireFX` or `VeterancyFireFX` at the `WeaponFireFXBone` of the current state and barrel |
| `projectileLaunched` | weapon id, projectile id | `ProjectileExhaust` (or veteran) attached to the projectile's object |
| **`weaponDetonated`** (new, P0) | weapon id, position, veteran flag | `ProjectileDetonationFX` (or veteran) at the position; also covers instant weapons [unverified that EA plays the detonation FX for weapons without a projectile; WP-A checks `Weapon.cpp`] |
| `objectDied` | deathType, the victim's last pose, veterancy and statuses | every `FXListDie` whose die-mux matches (DeathTypes, VeterancyLevels, Exempt/RequiredStatus) |
| condition bits `damaged` / `reallyDamaged` / `rubble` change (snapshot) | previous vs current bits | `TransitionDamageFX` FX lists and particle systems at their bones, for the new state |
| condition state entered | the visual-states v1 `particles[]` of that state (WP-B's importer) | `ParticleSysBone` systems, created on enter, stopped on leave |
| `damaged` | damageType and the armour set's `DamageFX` | `DamageFX` by damage type and amount threshold, throttled like EA's `ThrottleTime` |
| `oclRequested` | OCL id | that OCL's `CreateDebris` nuggets → WP-B's debris runtime (5.5) |
| `specialPowerFired`, superweapon objects | power id, object | replaces the M6b and GLA stand-ins where the effect is particles: neutron blast rings, Sneak Attack shockwave, GPS radius, anthrax, particle cannon beam FX (see 5.5 for the object-shaped ones) |
| `BoneFXUpdate`, `BoneFXDamage`, `AnimatedParticleSysBoneClientUpdate`, `LaserUpdate` muzzle/target systems | module configs in object FX | as their EA modules |

**Fog.**
- Events are already filtered per viewer (`eventsForViewer`).
- FX on objects the viewer cannot see are not created.
- A system already running on an object that becomes fogged is hidden, not destroyed, so it reappears consistently.

### 5.2 New sim event (P0) and the sim boundary

**`weaponDetonated`**: `{ type, tick, weapon, source, pos: Vec3, veteran: boolean }`.
- It is emitted in `DumbProjectile.detonate`, the missile's detonation, and the instant-hit path of `combat/weapon.ts`. That is one emit line per site, and nothing else changes.
- It is filtered by the viewer's sight like `damaged`.
- It is hash-neutral (events are not in the state hash). P0 proves this by running every synthetic and zh scenario with its recorded hashes unchanged.

**Nothing else in the sim changes.**
- TransitionDamageFX is read from condition bits.
- Death FX are read from `objectDied` plus the last pose.
- Debris is read from `oclRequested`.
- The stance is the same as M5-D3: the FX names live in the skin, and the sim emits what happened, never which effect to play.

### 5.3 Shadows (WP-B)

**Decal shadows (SHADOW_DECAL, 310 objects).**
- A textured quad of `ShadowSizeX/Y` at `ShadowOffsetX/Y`, projected on the terrain. A small 3×3 grid follows the heightmap (`W3DProjectedShadow`).
- It is coloured by the map's `shadowColor`.
- The default texture is EA's [unverified name; WP-B reads `W3DProjectedShadow.cpp`].
- Decals are batched per texture in one dynamic mesh.

**Volume shadows (SHADOW_VOLUME, 1,314 objects).**
- **Default (L-S2):** one `CascadedShadowGenerator` (2 cascades, 2048, PCF low, no blur).
  - It is lit from the map's object light 0 direction, and darkness comes from `shadowColor`'s alpha.
  - Casters are the model meshes of objects with SHADOW_VOLUME. Receivers are the terrain, roads, bridges and models.
- **Alternative:** a port of EA's stencil volumes (`W3DVolumetricShadow.cpp`, 4,099 lines), about 6–8 more agent-days. Babylon has no shadow-volume support, so silhouette extraction would be per mesh per frame.
- **Risk.** The terrain is a custom `ShaderMaterial`. Making it receive a shadow-map term is the first slice of WP-B: a spike that chooses between `#include<shadowsFragmentFunctions>` with manual uniform binding and a separate shadow-receiver overlay pass.
  - P0 adds the terrain shader's `LOOK_SHADOW` hook (an identity function in `terrainShaderChunks.ts`) so that WP-B and WP-C never edit the same shader file.
- **LOD.** No volume shadows on Low and Medium (decals only on Medium), as `GameLOD.ini`.

### 5.4 Terrain lighting, time of day, sky, water and weather (WP-C)

**Object lighting.**
- The game scene takes the map's `lighting[tod].objects` (3 directional lights; ambient of light 0) for the Zero Hour skin.
- Infantry get the light scale from `GameData` (`InfantryLight*Scale`; ×2 at evening and night).
- The studio environment stays for non-Zero-Hour PBR packs. The pack manifest's skin decides, through a `lighting: 'map' | 'studio'` field in the skin's `environment.json`.

**Night.**
- Night maps light objects with their night lights.
- `night` is already a condition bit for headlights (`hideAllHeadlights`), and the snapshot must set it from the map. The map importer already carries `objectTime` [verified].
- Cloud shadows are off at night (`HeightMap.cpp:2012`).
- Night lights (the street lamp objects) draw as their models do.

**Sky box.**
- `new_skybox.glb` is drawn first, centred on the camera at `SkyBoxPositionZ` and scaled by `SkyBoxScale` (`GameData`).
- Its textures can be overridden from `Water.ini` `SkyboxTexture*` (none in stock).
- The scene's clear colour stays as a fallback.

**Water** (`WATER_TYPE_0_TRANSLUCENT`).
- The sky texture is reflected and scrolled at `scrollPerMs`, tiled by `skyTexelsPerUnit`.
- Water sparkle uses `WaterSurfaceBubbles`, with `Noise0000` for bump.
- River edges are alpha-blended with `TWAlphaEdge`.
- At night the moon draws as `TSMoonLarg` [unverified where EA places it].
- The soft shore stays as it is.
- WP-C converts the hard-coded textures through `environment.json`.

**Cloud shadows and light map.**
- `cloudmap.tga` slides over terrain and roads at EA's rate (`CloudMapTerrainTextureClass`). The noise light map breaks up tiling.
- Both are exposed as `worldLookUniforms` (P0 seam), which terrain (C) and roads (B) bind.

**Snow.**
- `Weather` blocks from `map.ini` (`SnowEnabled`, texture, box dimensions and density, frequency, amplitude, velocity, point size) go into `map.json` look fields (`look.weather`) through the existing `map.ini` reader.
- The camera-local snow box is drawn as point-sprite particles in one draw, a port of `W3DSnow.cpp` (575 lines).

**Not built.**
- W3DSmudge heat haze (2 references) [L-D11].
- Water tracks (`W3DWaterTracks`, shore waves from `.wak` files) unless a stock skirmish map ships one. WP-C counts them [unverified].

### 5.5 Procedural motion and special draws (WP-B)

**Visual states v1 (`gen.visual-states/1`, B's importer; P0 defines the type and converter).** New fields:
- per state: `particles: {bone, system}[]`, `fireBones: {slot, fxBone, launchBone, muzzleFlash, recoilBone}[]`, `waitForFinish: boolean`;
- per part: `procedural`, which is one of:
  - `{kind:'tank', treadRate, treadDriveFraction, treadPivotFraction, treadDebris}`;
  - `{kind:'truck', tires:{bone, kind}[], rotationMultiplier, dust, dirtSpray, powerslide, cab, trailer}`;
  - `{kind:'tankTruck', …}`;
  - the `overlord*` variants;
- per part: `recoil {initialSpeed, maxDistance, settleSpeed}` and `trackMarks {texture, bone…}`;
- per object: `shadow {type, size, offset, texture}`.

`upgradeVisualStatesV0` fills defaults, and a re-import fills the real values.

**Motion.**
- **Tread scroll.** Tread UVs scroll by distance moved × `TreadAnimationRate`; pivoting uses `TreadPivotSpeedFraction`.
- **Wheels.** Wheels spin by distance and `TireRotationMultiplier`; front wheels steer on turn [unverified steering source; WP-B reads `W3DTruckDraw.cpp`].
- **Turrets.** Pitch from the snapshot's `turretPitch` (it already exists in `Pose`), applied to the visual-states `pitchNode`.
- **Recoil.** Barrel recoil on `weaponFired`.
- These are pure functions in `packages/client/src/render/procedural.ts`, with vectors.

**Transitions and finish states.**
- Play the `transitions[]` animation between two keyed states, and hold a `finishKey` state's animation to its end before switching when `waitForFinish` is set. This follows `W3DModelDraw::setModelState` and `handleClientTurretPositioning` [WP-B reads the exact rules].
- This fixes the "doors snap open" class of look bugs on factories and airfields.

**Muzzle flashes.**
- The real `WeaponMuzzleFlash` sub-objects (already hidden at rest) are shown on `weaponFired` for EA's flash time [unverified duration; WP-B reads `W3DModelDraw::updateBonePositions` / `handleWeaponFireFX`].
- They replace the billboard in `units.ts` (kept only for stand-in art).

**Debris (`CreateDebris`).**
- Client-only debris objects with EA's mass, bounce, disposition and lifetime, on a seeded client RNG.
- The models come from the OCL's skin nugget (`fx/objects.json` OCL section, A's importer writes it; B's runtime reads it).
- W3DDebrisDraw (1) is part of this.

**Track marks.** Tread marks (192 draw modules, `W3DTerrainTracks.cpp` 979 lines) are a ring buffer of edges per unit, up to `MaxTankTrackEdges`, fading, drawn on the terrain in one batch per texture.

**Tree sway.** `SwayClientUpdate` (10) plus tree-buffer sway on the `tree` renderer, with EA's sway types and `GameClientRandomValue` sway type per tree, seeded.

**Special draws.**
- W3DLaserDraw (25) is a textured beam between the fire bone and the target on `weaponFired` for weapons whose ruleset has `LaserName`. The sim does not create laser objects [verified: `laserName` is not read in `packages/sim/src`], so the client draws the beam from the event.
- W3DRopeDraw (1).
- W3DTracerDraw (1, on `render/fx/streakRenderer.ts`).
- W3DProjectileStreamDraw (7, the Toxin and flame streams; positions from `projectileStream` objects in the snapshot [unverified that the snapshot carries the stream points; WP-B checks]).
- W3DPoliceCarDraw lights.

**Object-shaped stand-ins.**
- The parachute canopy is the parachute object's own model; it was "not looked at".
- The EMP sphere scales and fades per its update module.
- The Spectre reticle is client UI.
- The neutron missile is an object.
- The particle cannon beam's look is WP-A's FX. Its *position* comes from the uplink object's state, and WP-B checks what the snapshot already carries (`superweapon/particleUplink.ts` has `beamWidth`).

### 5.6 Road junction geometry (WP-B)

**Port.** EA's junction pass is ported as a pure function, `packages/client/src/map/roadJunctions.ts`. It takes the map's road segments and road types, and returns typed pieces: straight, curve, tee, Y, H, 4-way, alpha join, end cap, and cross-type join with stacking. Each piece carries vertex positions (x, y), UVs in the type's 512×512 atlas, and draw order.

**It follows EA's sequence:**
1. `addMapObjects`;
2. `updateCountsAndFlags`;
3. `insertTeeIntersections`, `insertCurveSegments`, `insertCrossTypeJoins`, `miter`;
4. the `load*` functions for the vertex layout.

`roadLayer.ts` then floats the pieces on the terrain as today and binds the cloud and noise uniforms.

**Tests.**
- Synthetic layouts (an L, a T, a Y, a 4-way, a cross-type join, a tight and an angled corner): piece kinds and counts, and UV rects equal vectors derived by hand from EA's code.
- A pixel probe at a real T junction (8.2) catches the old double blend.

### 5.7 The original UI (WP-C importer slice, WP-D views)

**Load order fix (P0, real code).**
- In the stock profile, `X.big.bak` substitutes for `X.big` for an allow-list of the window archives: `WindowZH.big` and `PatchWindow.big`.
- A `.bak` with no live archive (`PatchWindow.big.bak`) is added at its `X.big` sort position.
- A unit test pins both, and a real-data test pins `mainmenu.wnd` coming from `PatchWindow.big.bak`.

**`.wnd` reader** (`packages/formats/src/wnd/`, raw format, browser-safe).
- It parses `FILE_VERSION 2`:
  - the layout block;
  - nested `WINDOW … CHILD … ENDALLCHILDREN … END`;
  - `SCREENRECT`, `NAME`, `STATUS`, `STYLE`, callbacks;
  - `FONT`, `HEADERTEMPLATE`, `TOOLTIPDELAY`, `TEXTCOLOR`;
  - the 9-entry `ENABLEDDRAWDATA`, `DISABLEDDRAWDATA` and `HILITEDRAWDATA`;
  - `TEXT`, `TOOLTIPTEXT`;
  - the gadget data blocks: `LISTBOXDATA`, `COMBOBOXDATA`, `SLIDERDATA`, `RADIOBUTTONDATA`, `TEXTENTRYDATA`, `STATICTEXTDATA`, `TABCONTROL`.
- It follows `GameWindowManagerScript.cpp` (2,893 lines). Unknown tokens are errors, so the 80-file test catches drift.

**Skin layout** (`zh-skin/ui/layouts/<layout>.json`, `gen.ui-layout/0`; C's importer).
- A window tree with:
  - `rect` in creation-resolution pixels and `creationRes`;
  - `gadget` (engine names: `button`, `checkbox`, `radio`, `combo`, `list`, `slider`, `entry`, `text`, `progress`, `user`, `track`);
  - `status` flags;
  - per state (enabled, disabled, hilite) an array of `{image, color, border}` for the draw-data slots;
  - text colours;
  - `font {face, size, bold}`;
  - `label` (a strings key);
  - `role`.
- **Roles.** `role` is the engine name of what the window *is*. An importer table, `WND_ROLE_MAP` (the `MODULE_MAP` pattern), maps EA window names to roles such as:
  - `commandButton[0..13]`, `queueButton[0..8]`;
  - `radar`, `money`, `power`, `generalPoints`, `portrait`, `upgradeCameo[0..4]`;
  - `menu.skirmish`, `menu.options`, `setup.slot[i].side`;
  - and so on.
- **Boundaries.**
  - Engine code binds behaviour to roles only.
  - Windows without a role are decoration.
  - EA callback names are kept only in `provenance.json`.

**Schemes** (`gen.ui-schemes/0`). `ControlBarScheme.ini` (14 schemes) and `ShellMenuScheme.ini` become per-side layered images with positions and the button state images.

**Images and strings.**
- The image keep-set grows from "what cameos draw" to cameos + `.wnd` + schemes (202 + the scheme images).
- Strings grow from the 641 cameo labels to every label the layouts name.

**Fonts** (`gen.ui-fonts/0`). Faces, sizes and boldness, with a CSS stack for each (L-S3).

**Renderer** (`packages/client/src/ui/wnd/` models, `apps/game/src/ui/wnd/` DOM; WP-D).
- **Layout.** `layoutFor(layout, screen, mode)` gives each window an absolute box.
  - In the default mode, `fit` (L-S4), the 800×600 layout is scaled uniformly by min(w/800, h/600). The control bar is anchored bottom-centre and the shell is centred.
  - In `stretch` mode, EA's literal scaling stretches x and y independently.
- **Images.** Images are CSS-cropped atlas pages through the existing `cropAtlas` and `cameoBook`.
- **Text.** Text uses the CSS font stack, with sizes scaled by `ResolutionFontAdjustment`, 0.7 of the resolution growth.
- **Gadgets.** Gadget behaviour lives in pure models: hover, push, check, radio groups, combo, list, slider and entry. Tooltips use the existing hotkey underline rule.
- **Swapping the UI.** The P0 seam `UiHost` lets the game swap `?ui=html` (today's DOM bar) and `?ui=wnd` (the default once D lands) without editing `app.ts` again.

**In-game control bar.**
- Built from `ControlBar.wnd` roles over the side's scheme: America, China, GLA and the general variants.
- Every current behaviour is kept (the parity checklist, WP-D):
  - the command grid with cameos, hotkeys, disabled and progress states, and queue cancel;
  - the portrait and upgrade cameos;
  - money, power (`W3DPowerDraw`) and the radar or minimap (canvas in the `radar` window);
  - the general's points and promotion panel, and the shortcut bar (`genpowersshortcutbar{us,china,gla}.wnd`);
  - superweapon timers;
  - the GLA bar (no power), the tunnel panel and the disguise and enter cursors;
  - the garrison pips (drawn in-world, unchanged);
  - the tuning panel (M7), untouched and still on `T`.
- The **models** (`controlBarModel.ts`, `powerModel.ts`, `glaModel.ts`, `promotionModel.ts`, `shortcutBarModel.ts`) are reused unchanged. Only the views move onto the layout.

**Shell.**
- The screens in scope (L-S7):
  - **main menu:** Skirmish, Options and Exit; Campaign, Network and Replay drawn but disabled;
  - **skirmish setup** with map select (`W3DDrawMapPreview` from the minimap bake);
  - **options:** audio volumes, detail level → LOD preset, scroll speed, resolution and UI mode;
  - **the load screen** (`LoadScreenImage` per side, progress bar);
  - **the score screen** (the `StatsTracker` numbers, `ScoreScreenImage`);
  - **in-game:** quit menu, message box, victorious and defeat.
- The setup models (`SetupModel`, `skirmishChoice`) stay. Only the view changes.
- The shell background is L-S5. The default is a slow camera pan over the shell map's terrain rendered by the existing map layer, with no shell-map scripts.

### 5.8 Music and audio links (WP-C)

**`gen.music/0`** (`zh-skin/audio/music.json`).
- `tracks: {id, file, volume}`. Files are referenced in the install, never copied: the browser plays MP3 as is, through the import worker's `skinFile`, and `threat-command import` writes `audio/music/<file>.mp3` only in a full import.
- `programs`, compiled by the importer from the skirmish music scripts:
  - `skirmish.usa`, `skirmish.china`, `skirmish.gla`, `skirmish.observer`;
  - their events groups;
  - `shell`, from the shell map's scripts.
- Each script keeps its conditions and actions in engine names, for the 9 kinds of 3.4. Anything else is an importer error.

**Director (`packages/client/src/audio/musicDirector.ts`, pure).**
- It evaluates the programs once per logic tick on the client. Its inputs:
  - the game clock;
  - the local player's faction;
  - the local player's objects by kind-of list (from the snapshot, own objects always visible);
  - the local player's losses (`objectDied` of own objects);
  - `trackCompleted` from the player.
- It drives the player's music channel (`play(track, fadeOut, fadeIn)`).
- Timers use EA's script units [unverified seconds vs milliseconds for `SET_MILLISECOND_TIMER`; WP-C reads `ScriptActions.cpp`].
- Load and score music come from the faction's `LoadScreenMusic` / `ScoreScreenMusic`.
- Shell programs react to the shell's own events (`ShellSkirmishOpened` …), which D's shell raises through `UiHost.shellEvent(name)`.

**Audio links** (`gen.audio-links/0`, `zh-skin/audio/links.json`).
- Per object: the `Voice*` keys, `Sound*` keys and `UnitSpecificSounds`.
- Per weapon: `FireSound`, `FireSoundLoopTime`.
- Per upgrade: `ResearchSound`.
- Per special power: `InitiateSound`, `InitiateAtLocationSound`.
- `realCatalog.ts` resolves cues from the links first, and the convention stays as the fallback.
- Death sounds come from FX `sound` nuggets (WP-A). Building complete is the builder's `VoiceTaskComplete`. Victory and defeat come from where WP-C finds EA plays them (3.4).
- **Volumes.** The options menu's music, sound and voice volumes go to three gains in `player.ts`, persisted in `localStorage` with try/catch.

---

## 6. New skin pack kinds (P0 types, validators and JSON Schemas; owners fill them)

| Schema | File | Owner (importer) | Reader |
|---|---|---|---|
| `gen.particles/0` | `zh-skin/fx/particles.json` | A | `@threat-command/client/fx` |
| `gen.fx/0` | `zh-skin/fx/fxlists.json` | A | `fx/fxList.ts` |
| `gen.damage-fx/0` | `zh-skin/fx/damage.json` | A | `fx/dispatch.ts` |
| `gen.object-fx/0` | `zh-skin/fx/objects.json` (weapons, die-mux, transition, bone FX, OCL debris) | A | `fx/dispatch.ts`, B's debris |
| `gen.visual-states/1` | `zh-skin/visual-states/<id>.json` | B | `skin.ts`; `upgradeVisualStatesV0` converter |
| `gen.environment/0` | `zh-skin/environment.json` (sky box, cloud map, light map, water extras, snow defaults, `lighting` mode, infantry light scale) | C | `map/*`, `scene.ts` |
| `gen.lod/0` | `zh-skin/lod.json` (Low / Medium / High from `GameLOD.ini`) | C | options, `fx` cap, shadows |
| `gen.ui-layout/0` | `zh-skin/ui/layouts/<layout>.json` | C | `ui/wnd/*` |
| `gen.ui-schemes/0` | `zh-skin/ui/schemes.json` | C | `ui/wnd/scheme.ts` |
| `gen.ui-fonts/0` | `zh-skin/ui/fonts.json` | C | `ui/wnd/fonts.ts` |
| `gen.music/0` | `zh-skin/audio/music.json` | C | `musicDirector.ts` |
| `gen.audio-links/0` | `zh-skin/audio/links.json` | C | `realCatalog.ts` |

**Map look.**
- `gen.map-look/1` adds `weather` (snow) from `map.ini`, with converter `upgradeMapLookV0`. Its owner is C.
- `ui/images.json` and `strings/en.json` keep their schemas and grow in content only.

**Rules every schema follows** (`pack.md`):
- engine names only;
- unknown keys are errors;
- `stableJson`;
- safe pack paths;
- a page in `docs/formats/`;
- the schema-sync test.

**Moving lines out of `unmapped.json`.** The importer moves each consumed line out of `unmapped.json`, as `ui/cameos` did: `ParticleSysBone`, the fire bones, `Shadow*`, `TrackMarks`, tread and tyre keys, `FireFX`… The property ledger stays at 0 unaccounted.

---

## 7. Performance and the client frame budget

**Bench.**
- `?bench=look` is a fixed, seeded replay on Tournament Desert:
  - two Hard AIs at tick 9,000 (about 5 minutes);
  - a forced nuke, a particle cannon and an artillery barrage at fixed ticks;
  - the camera on the fight.
- It records frame times for 30 s through `requestAnimationFrame` deltas plus Babylon's `SceneInstrumentation`. GPU time comes from `EngineInstrumentation.gpuFrameTimeCounter` where `EXT_disjoint_timer_query_webgl2` exists [unverified in Brave on macOS].
- It reports through `__game.bench()`.
- Runs whose tab was not visible are rejected (`document.visibilityState`).

**Resolution.** `?res=1920x1080` and `?res=3840x2160` set the render target through the engine's hardware scaling, independent of the window. Agent Brave's viewport and device ratio (DPR 2 on crichton's display) give true 4K at a 1920×1080 CSS viewport.

**Budget.** Phase 0 measured the baseline first (below). These are proposals; solar.io confirms them in L-S9.

**Phase-0 baseline (measured, Oct 20, 2026, today's look, no look system live).** crichton, Apple M5 Max, Agent Brave, `?bench=look`: Tournament Desert, USA against one Hard AI (the human slot on the Hard autopilot, so two Hard AIs), fast-forwarded to tick 9,000 with `control freeze`, the camera on the centre of all live objects, then 30 s of play after a 2 s warm-up. 1,799 frames per run, the tab visible throughout. The render size is set by `?res=` through hardware scaling (the device ratio of the emulated viewport was 1).

| Measure | 1080p (`res=1920x1080`) | 4K (`res=3840x2160`) |
|---|--:|--:|
| median fps (rAF) | 59.88 | 59.88 |
| mean fps | 59.93 | 59.93 |
| p95 / p99 / max frame | 18.2 / 18.5 / 34.2 ms | 18.3 / 18.5 / 33.9 ms |
| scene CPU frame (SceneInstrumentation) | 5.77 ms | 5.55 ms |
| of which render | 1.12 ms | 1.11 ms |
| GPU frame (`EXT_disjoint_timer_query_webgl2`, **available** in Agent Brave) | 0.88 ms | 2.56 ms |
| draw calls / active meshes | 244 / 199 | 244 / 199 |
| look systems added (all stubs) | 0.002 ms | 0.003 ms |

Reading it: both sizes sit on the 60 Hz display cap, so the fps figure is a floor, not the headroom. The headroom is the frame cost: about 5.6 ms of CPU and 0.9 ms (1080p) or 2.6 ms (4K) of GPU out of 16.7 ms. The proposed budget (60 fps at 1080p, 30 fps at 4K, +4 ms CPU for all look systems) holds with room today; the 4K GPU figure is the one to watch when shadows and particles land (it grows with pixels: 2.9x from 1080p). Plan 16 question 7 is answered: the GPU timer works in Brave on macOS.

| Measure (crichton, M5 Max, High LOD) | 1080p | 4K |
|---|---|---|
| median fps | ≥ 60 | ≥ 30 |
| p95 frame time | ≤ 25 ms | ≤ 45 ms |
| added CPU per frame over the P0 baseline, all look systems | ≤ 4 ms | ≤ 4 ms |
| particles: step ≤ 1.0 ms per tick at 3,000 live; upload and draw | ≤ 1.0 ms | ≤ 1.5 ms |
| shadows (GPU, where measurable) | ≤ 3 ms | ≤ 6 ms |
| draw calls added | ≤ 60 | ≤ 60 |

**Degradation.**
- **Low LOD.** `?lod=low` must hold 60 fps at 4K. The LOD presets are the user's escape.
- **Automatic step-down.** If the median at High stays under 45 fps for 10 s, the game steps to Medium once and says so in the HUD. EA has a similar dynamic LOD, `DynamicGameLOD` [unverified that it is used in skirmish].

**Profiling hooks.**
- `?look=-shadows,-particles,…` turns any subsystem off.
- The bench prints the per-subsystem split, so a budget breach names its owner.

---

## 8. Verification

Visual fidelity cannot be hash-based. There are three layers, each with a different judge.

**Prerequisite for 8.2 and 8.3:** deterministic frames, made by P0's `?freeze=<tick>`.
- It runs the replay to `<tick>`, pauses the sim, and steps FX to the same tick.
- It fixes the camera from `?cam=` presets (the viewer's "game" preset: pitch 37.5°, height 232 [verified in M3]).
- It captures `canvas.toDataURL()` at the exact render size through `__game.capture()`. This captures no browser chrome, so it is not an Agent Brave screenshot.

### 8.1 Fidelity: solar.io's eye against reference frames

**The frame set** (16 frames; ids are fixed, and the manifest is committed as `docs/look/frames.json`):
1. Tournament Desert at the game camera, afternoon: terrain, decal and volume shadows, roads.
2. A Crusader platoon firing at a Gattling Cannon: muzzle flashes, FireFX, impacts.
3. A burning USA War Factory (`reallyDamaged`): smoke and fire at bones.
4. A tank death: debris, death FX, scorch.
5. A night map (Tournament City): object lighting, headlights, no clouds.
6. A snow map (Bitter Winter): snowfall, snow models.
7. Tournament Lake water: sky reflection, sparkle, shore.
8. A road T junction and a curve (top view).
9. A nuke at its peak.
10. A particle cannon beam.
11. EMP and anthrax.
12. A tank and a truck moving: tread scroll, wheels, dust.
13. The control bar: USA, China and GLA (three captures in one frame id set).
14. The main menu.
15. Skirmish setup.
16. The score screen.

**Reference frames come from solar.io (L-S1).** He either:
- (a) screenshots the same map, camera and moment in his own Zero Hour or in the reference WebAssembly port, or
- (b) looks at our capture and approves it.

**Storage.**
- References and approved captures are EA-derived images, so **never committed**. They live in `~/Library/Application Support/generals-engine/look/{reference,baseline}/<id>.png`.
- The committed manifest records the id, the setup URL, what to look at, who approved, and when.

**Comparison page.** A compare page, `apps/game/?look-compare=<id>`, shows the reference and the capture side by side and as a flicker overlay. It reuses the viewer's compare mode ideas and is reachable on the tailnet front door.

### 8.2 Mechanism: pixel probes that can fail (automated, Agent Brave)

**How probes work.**
- Each probe runs on a frozen frame, reads canvas pixels through `__game.probe(points)`, and asserts a relation that the mechanism causes.
- Each has a named mutation: the toggle `?look=-<subsystem>` or a source edit. The probe must fail under it.

| Probe | Relation | Mutation that must fail it |
|---|---|---|
| P1 volume shadow | the ground pixel on the anti-sun side of a Crusader on flat ground is ≥ 12% darker in luminance than a ground pixel 60 units away | `?look=-shadows`; caster list empty |
| P2 decal shadow | the same for a SHADOW_DECAL infantry | the decal colour forced to white |
| P3 muzzle flash | the muzzle-flash node visible on the fire tick and hidden 10 ticks later (scene query plus a luminance rise at its screen point ≥ 20%) | the show-on-fire line removed |
| P4 FireFX particles | additive pixels at the barrel tip brighter by ≥ 25% at fire tick + 2 than + 0 | `FxManager.step` not called |
| P5 burning building | ≥ 3 of 5 probe points over a `reallyDamaged` War Factory differ from the pristine capture by ΔE ≥ 10 | `ParticleSysBone` dispatch off |
| P6 tread scroll | the tread UV offset changes while moving and is constant while stopped (scene query), and a tread pixel changes between two frames 0.5 s apart | tread rate set to 0 |
| P7 night | mean luminance of the frame on Tournament City ≤ 0.7 × the same frame lit by the afternoon preset; a headlight pixel ≥ 0.8 | the map object lights ignored (studio light) |
| P8 water reflection | the mean hue of water pixels moves with the sky texture offset over 2 s | the sky term zeroed |
| P9 road junction | the road pixel at a T junction's centre within ΔE ≤ 6 of a straight-road pixel of the same type (overlapping strips double-blend and fail this) | the junction pass bypassed |
| P10 sky box | the top-row pixels are not the clear colour | sky box off |
| P11 snow | ≥ N bright moving points in the upper third over 1 s on Bitter Winter | snow off |
| P12 UI layout | DOM rects of 10 control bar roles equal the `.wnd` rects × scale (± 1 px) | the scale function changed |
| P13 UI images | the command button 1 background equals the cropped atlas rect (pixel equal) | the atlas rect off by one |
| P14 fonts | the measured text width of "Skirmish" in its face and size within ± 5% of the expected metric | the font stack falls back to serif |
| P15 music | the director sets `Game_USA_01` at start, `Game_Silent` on its completion, `Game_USA_02` after its timer (fake clock, real player channel) | the timer action ignored |

### 8.3 Regression: our own approved baselines

- After solar.io approves a frame, its capture becomes the baseline.
- `scripts/look-compare.mjs` compares later captures with SSIM at half resolution: ≥ 0.97 is a pass, and the mean ΔE (CIE76) must be ≤ 2.0.
  - It uses no new dependency: PNG decode comes from `@threat-command/formats`, and SSIM is a 60-line function with its own test on synthetic images.
- A failure produces a diff image beside the capture.
- The frames are deterministic because of `?freeze`, seeded FX and a fixed camera. Any drift is a real change.

### 8.4 Unit and real-data tests (headless, Node)

- **Particle vectors.**
  - A synthetic system's particle positions, sizes and alphas after N steps, hand-derived from `ParticleSys.cpp` formulas.
  - The keyframe interpolation.
  - The cap eviction order.
  - Determinism: same seed, same output; a different frame rate gives the same tick states.
- **FX dispatch.** Event to FX list tables on fixtures, including the die-mux and transition rules.
- **Importer real-data tests:**
  - every template parses (1,087 / 431 / 11);
  - every nugget type is known;
  - every texture resolves (80);
  - every `.wnd` parses (80, 1,667 windows);
  - every role in `WND_ROLE_MAP` resolves to a window;
  - every music script kind is known (80 scripts);
  - every `Music.ini` file resolves or is listed (55 + 3).
- **Road junction vectors** (5.6). **`.wnd` parser** on hand-written fixtures. **Layout scale** vectors. **Music director** on a fake clock.

### 8.5 Gate run

The integration runs every probe and baseline in one Agent Brave tab per run, with `&qa=<agent>` and the shared-tab rules. The bench runs at 1080p and 4K. Then the full UI loop is walked (section 2, item 4).

---

## 9. Phase-0 contracts (orchestrator or one coder, ≈ 6)

0. **Confirm the base and measure the baseline.**
   - Confirm `main` ≥ `d5a38c8`.
   - Run all tests and all scenarios with the recorded hashes.
   - Record the test count and the **fps baseline**: the bench with today's look, 1080p and 4K.
1. **Inventory.** `threat-command inventory --look` and `docs/plans/look-inventory.{md,json}`, with the real-data totals test.
2. **Schemas.**
   - Every schema in section 6: types in `packages/packs/src/{fx,uiLayout,music,environment,lod}.ts`, real validators, JSON Schemas, the schema-sync test.
   - `visual-states/1` and `map-look/1` with converters.
   - `docs/formats/{fx,ui-layout,music,environment}.md` skeletons.
3. **Importer stubs.**
   - New files under `packages/importer/src/skin/{fx,env,ui,audio}/` that each return a valid empty document.
   - Wired once into `pipeline/importPacks.ts` and the browser worker. The worker gains a generic `skinDoc` / `skinFile` request in `worker/protocol.ts` and `backend.ts`, so no package edits the protocol.
   - Import-report total keys.
4. **Load order.** The window `.bak` rule (5.7), with tests.
5. **Sim event.** `weaponDetonated` at three sites, plus `eventsForViewer`. Every scenario passes with its hashes unchanged.
6. **Client seams** (`packages/client/src/look/contracts.ts` and `apps/game/src/look/host.ts`):
   - `LookHost` with `register(subsystem)` and per frame `{dt, nowMs, tick, alpha, camera, snapshot, eventsOfTick}`;
   - `BoneLocator` (a stub that returns the object origin);
   - `worldLookUniforms`;
   - `TerrainDecals` (scorch and tracks);
   - the terrain shader hooks `LOOK_SHADOW`, `LOOK_CLOUD` and `LOOK_LIGHTMAP` in `terrainShaderChunks.ts`;
   - the `camera.shake` stub;
   - the audio seam (`playEvent`, a music channel with `play`, `stop`, `onEnded` and volumes);
   - `UiHost` with `?ui=html|wnd` and `shellEvent`.
   - `app.ts` gets its final edits here: one `LookHost` creation, one `UiHost` creation, one call each in `frame()`. **No package edits `app.ts` after P0.**
7. **QA harness.**
   - `?bench=look`, `?res=`, `?lod=`, `?look=`, `?freeze=`, `?cam=`.
   - `__game.{bench, probe, capture, look}`.
   - `scripts/look-compare.mjs` with SSIM and its test.
   - The `docs/look/frames.json` manifest with the 16 frame setups (references pending solar.io).
8. **Stubs and manifest.** Every new file of section 11.1 as a stub with its owner in its header, and `packages/client/src/look/manifest.ts` listing them. `scripts/look-mutations.mjs <A|B|C|D>` is the runner, and each package fills its own list.

**P0 done condition:**
```bash
npm run typecheck && npx vitest run --reporter=json --outputFile=.scratch/look-p0.json \
 && node scripts/assert-test-count.mjs .scratch/look-p0.json <count at P0 start + 40> \
 && npm run scenario -- packages/sim/scenarios/synthetic \
 && GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh --packs "$GEN_PACKS_V5" \
 && npm run threat-command -- inventory --look --data "$GEN_ZH_DATA" --profile stock --out .scratch/look-inv --check docs/plans/look-inventory.json \
 && npx vite build apps/game --logLevel error
```
- The zh run passes with the recorded hashes unchanged: there is no re-record in this milestone.
- In Agent Brave, `?bench=look&res=1920x1080` reports a baseline, and `?ui=wnd` shows the stub UI host without errors.

---

## 10. Mutations that must make named tests or probes fail

| # | Mutation | Must fail |
|---|---|---|
| A-1 | the particle step runs per render frame instead of per logic tick | `fx/determinism.test.ts` "same tick states at 30 and 144 fps" |
| A-2 | the alpha keyframe interpolates from key 0 always | `fx/keyframes.test.ts` vector |
| A-3 | the cap evicts the newest particle | `fx/cap.test.ts` "lowest priority, oldest first" |
| A-4 | the OUTWARD velocity uses the ORTHO formula | `fx/velocity.test.ts` |
| A-5 | the FXListDie die-mux ignores DeathTypes | `fx/dispatch.test.ts` "crushed tank plays the crush FX only" |
| A-6 | VeterancyFireFX never chosen | `fx/dispatch.test.ts` |
| A-7 | `weaponDetonated` not emitted by the dumb projectile | `sim/tests/combat/detonationEvent.test.ts` (P0) and probe P4 |
| A-8 | the client RNG shares the sim stream | `fx/rng.test.ts` "sim hash unchanged with FX on" |
| B-1 | tread rate ignored | P6, `procedural.test.ts` |
| B-2 | the transition animation skipped (snaps to the target state) | `stateLogic.test.ts` "factory door plays its transition" |
| B-3 | the muzzle flash never shown | P3 |
| B-4 | the shadow caster list empty | P1 |
| B-5 | the junction pass bypassed | P9, `roadJunctions.test.ts` T and 4-way vectors |
| B-6 | `upgradeVisualStatesV0` drops `hiddenNodes` | `packs/visualStates.test.ts` |
| C-1 | map object lights ignored | P7 |
| C-2 | the cloud map is on at night | `timeOfDay.test.ts` |
| C-3 | the window `.bak` rule removed | `loadOrder.test.ts`, real `mainmenu.wnd` provenance |
| C-4 | the `.wnd` reader drops `CHILD` windows | `wnd/parse.test.ts` counts (1,667) |
| C-5 | the music timer action ignored | P15, `musicDirector.test.ts` |
| C-6 | audio links ignored (convention only) | `realCatalog.test.ts` "Crusader death plays its FX sound" |
| D-1 | the layout scale uses the width only | P12, `layout.test.ts` |
| D-2 | the atlas crop off by one | P13 |
| D-3 | a hotkey dispatches a disabled button | `controlBarView.test.ts` |
| D-4 | the shell's Skirmish button does not raise `ShellSkirmishOpened` | `shellModel.test.ts` (music half: P15) |

**Equivalent mutants are reported as such, not counted.** For example, B-6 on an object with no hidden nodes.

---

## 11. Work packages

**Four seats after phase 0**, on the files of 11.1: three `coder` (A, B, C) and one `designer` (D). Each package merges a first slice early:
- **C1** (≤ 1.5 days, first): the `.wnd` reader, `ControlBar.wnd` and the main menu as `gen.ui-layout/0`, the image keep-set, the load-order fix landed in P0. This unblocks D's real data. D starts on P0's synthetic layout fixture.
- **B1** (≤ 1 day): visual-states v1 importer fields (`particles`, `fireBones`). This unblocks A's bone FX on real data.
- **A1** (≤ 1.5 days): particles and FX importer plus the runtime for PARTICLE with POINT, SPHERE and CYLINDER, and the renderer with additive and alpha. `FireFX` and `ProjectileDetonationFX` on real data.
- **D1** (≤ 1.5 days): the `.wnd` renderer showing `ControlBar.wnd` with USA images behind `?ui=wnd`.

### 11.1 File layout and owners (P0 creates every new file as a stub)

```
packages/packs/src/{fx,uiLayout,music,environment,lod}.ts, schema.ts (v1 types), validate*.ts, schemas/*      P0
packages/importer/src/pipeline/importPacks.ts, source/loadOrder.ts, cli.ts (inventory --look)                    P0
packages/client/src/worker/{protocol,backend,importWorker}.ts (skinDoc/skinFile)                                  P0
packages/sim/src/combat/projectiles/{dumb,missile}.ts, combat/weapon.ts (one emit line each), contracts.ts       P0
apps/game/src/app.ts, main.ts, look/host.ts, ui/host.ts, input/camera.ts (shake stub), debug/qaLook.ts            P0, then orchestrator
packages/client/src/look/{contracts,manifest,probe}.ts, map/terrainShaderChunks.ts (stubs)                       P0; chunk bodies: shadow → B, cloud/lightmap → C
scripts/{look-compare.mjs, look-mutations.mjs}, docs/look/frames.json                                             P0

packages/importer/src/skin/fx/{particles,fxLists,damageFx,objectFx,debrisOcl,index}.ts                           A
packages/client/src/fx/**                                                                                         A
apps/game/src/render/fx/{particleRenderer,streakRenderer,lightPulses}.ts, apps/game/src/render/effects.ts        A

packages/importer/src/skin/visualStates.ts, skin/draw/{procedural,shadow,trackMarks,special}.ts                   B
packages/client/src/render/{stateLogic,procedural,transitions,muzzle,debris,trackMarks,sway}.ts                  B
packages/client/src/map/{roadLayer,roadJunctions,bridgeLayer}.ts                                                  B
apps/game/src/render/{skin,units,ghost,stateChoice}.ts, render/{shadows,decalShadows,trackLayer,beams,debris}.ts  B
terrainShaderChunks.ts: the LOOK_SHADOW body                                                                       B

packages/importer/src/skin/env/{environment,lod,weather}.ts, maps/{convertMap,mapIni}.ts (weather keys)          C
packages/client/src/map/{terrainMaterial,terrainView,lighting,water,waterGeometry,sky,clouds,snow,timeOfDay}.ts   C
apps/game/src/render/{scene,mapLayer}.ts, render/terrainDecals.ts (scorch and track layer host)                    C
terrainShaderChunks.ts: the LOOK_CLOUD and LOOK_LIGHTMAP bodies                                                    C
packages/formats/src/wnd/**, packages/importer/src/skin/ui/{wnd,wndRoles,schemes,fonts,uiStrings,
  mappedImages,importUi}.ts                                                                                        C (first slice)
packages/importer/src/skin/audio/{music,links}.ts, packages/client/src/audio/{realCatalog,links,musicDirector}.ts,
  apps/game/src/audio/{player,music}.ts                                                                            C

packages/client/src/ui/wnd/**, packages/client/src/ui/{controlBarModel,shellModel}.ts                             D
apps/game/src/ui/** (except tuningPanel.ts), apps/game/src/styles.css                                             D

tests: by directory of the owner; fixtures add-only per package (tests/fixtures/look{A,B,C,D}.ts)
docs/formats/*.md by schema owner; docs/components/ not used (client only); docs/client/{fx,ui,music}.md by owner
```

**No file has two owners.**
- The two terrain shader chunk bodies are separate exported functions in one P0 file. B and C each fill only their own function, in their own commit, and the file's structure is fixed by P0.
- The scorch and track decals render through C's `terrainDecals.ts`. A (scorch) and B (tracks) call its P0 API.
- **Nothing touches** the sim (except P0's three emit lines), `tuningPanel.ts`, the M7 overlay code, `tools/skin-art/**`, `content/packs/u2050-*` or the M8 files.

### WP-A · Particles and FX (`coder`, ≈ 17)

**Scope:** 5.1, the FX half of 5.5's stand-ins, `sound` nuggets through the audio seam, and the debris OCL importer half.

**Acceptance criteria:**
1. **Importer.** All 1,087 particle templates, 431 FX lists and 11 damage FX import with 0 unknown keys. All 80 particle textures resolve. Every consumed line leaves `unmapped.json`, and the ledger stays at 0 unaccounted.
2. **Determinism.** The same seed and event stream give byte-equal particle state at tick N at 30, 60 and 144 render fps (vector test). The sim's state hashes are unchanged with FX on.
3. **Probes.** P4 and P5 pass on real data and fail under A-1 and A-7. The death and transition FX tests pass on real data:
   - a Crusader death plays its `FXListDie` FX list;
   - a War Factory going `reallyDamaged` starts its smoke systems.
4. **Budget.** At 3,000 live particles, `FxManager.step` costs ≤ 1.0 ms per tick (Node benchmark, median of 50). The 1080p bench adds ≤ 2.5 ms per frame over the P0 baseline.
5. **Stand-ins.** Every M6b and GLA stand-in that is particles (neutron rings, Sneak Attack shockwave, GPS radius, anthrax, particle cannon FX) is replaced. `EffectStandIns` keeps only what has no real effect, and none are left in the stock roster [unverified until A's audit].

**Done condition:**
```bash
npm run typecheck && npx vitest run packages/client/tests/fx packages/importer/tests/fx packages/packs \
 && GEN_REAL_REQUIRED=1 npx vitest run packages/importer/tests/realdata/fx.real.test.ts \
 && node scripts/look-mutations.mjs A && node scripts/assert-test-count.mjs <json> <A floor>
```
Then probes P4 and P5 in Agent Brave, and the bench line in `LAST_CHAT.md`.

### WP-B · Models in motion, shadows, special draws and road junctions (`coder`, ≈ 19)

**Scope:** 5.3, 5.5 and 5.6, the `BoneLocator` implementation, and the visual-states v1 importer.

**Acceptance criteria:**
1. **Visual states v1.** The importer writes v1 for all 2,114 objects. `upgradeVisualStatesV0` round-trips every v0 file. The 35 `unsupported` parts drop to 0 (laser, stream, tracer, rope and debris become renderers).
2. **Motion.** Probes P3 and P6 pass, and fail under B-1 and B-3. The factory door transition plays (B-2). The turret pitch of a Tomahawk follows `turretPitch` (scene query).
3. **Shadows.** P1 and P2 pass, and fail under B-4. At 1080p the bench adds ≤ 3 ms GPU or ≤ 2 ms CPU for shadows. On Low LOD no shadow generator exists.
4. **Road junctions.** P9 passes on a real T junction, and the junction vectors (L, T, Y, 4-way, cross-type, tight and angled) pass. B-5 fails both.
5. **Debris, tracks and sway.** Debris from a tank death lands and fades within its lifetime, seeded and repeatable. Tread marks appear behind a moving tank and fade. Trees sway on Medium and High and not on Low.

**Done condition:**
```bash
npm run typecheck && npx vitest run packages/client/tests/{render,map} packages/importer/tests/skin apps/game/tests \
 && GEN_REAL_REQUIRED=1 npx vitest run packages/importer/tests/realdata/visualStates.real.test.ts \
 && node scripts/look-mutations.mjs B
```
Then P1, P2, P3, P6 and P9 in Agent Brave.

### WP-C · World look, the UI importer, music and audio links (`coder`, ≈ 18)

**Scope:**
- **The C1 slice first:** the `.wnd` reader, layouts and roles, schemes, fonts, images and strings.
- Then 5.4, 5.8, `environment.json` and `lod.json`.

**Acceptance criteria:**
1. **UI import.**
   - All 80 `.wnd` files parse with 1,667 windows, and the stock profile reads `mainmenu.wnd` from `PatchWindow.big.bak`.
   - Every role in `WND_ROLE_MAP` resolves. All 202 `.wnd` images and the scheme images resolve to atlas rects.
   - 14 schemes import.
2. **World.**
   - P7, P8, P10 and P11 pass, and fail under their mutations.
   - Cloud shadows show on afternoon maps and not at night (C-2).
   - Infantry are lit ×2 at night (unit test on the light scale).
3. **Music.**
   - All 80 music scripts compile with 0 unknown kinds, and 55 of the 58 `Music.ini` files resolve (the 3 missing are listed).
   - P15 passes.
   - In the browser, the USA cycle starts on game start, and the shell music plays in the menus.
4. **Audio links.**
   - The Crusader, Overlord and Rebel select, move, attack and death sounds resolve from links on real data, not the convention.
   - Building complete plays the dozer's `VoiceTaskComplete`.
   - Victory and defeat are no longer stand-ins, or their real source is shown not to exist and solar.io is told.
5. **Budget.** Water, sky, clouds and snow together add ≤ 1.5 ms per frame at 1080p.

**Done condition:**
```bash
npm run typecheck && npx vitest run packages/formats/tests/wnd packages/importer/tests/{ui,env,audio} packages/client/tests/{map,audio} \
 && GEN_REAL_REQUIRED=1 npx vitest run packages/importer/tests/realdata/{wnd,music,env}.real.test.ts \
 && node scripts/look-mutations.mjs C
```
Then P7, P8, P10, P11 and P15 in Agent Brave.

### WP-D · The original UI and shell (`designer`, ≈ 14)

**Scope:** 5.7's renderer, the control bar on `ControlBar.wnd`, and the shell screens. The work starts on the P0 synthetic layout and switches to real data when C1 lands.

**Parity checklist.** Before code, D enumerates every behaviour of today's `apps/game/src/ui/*` as `TodoWrite` items. Each is checked on the new bar. Dropping one needs solar.io.

**Acceptance criteria:**
1. **Layout and images.** P12, P13 and P14 pass, and fail under D-1 and D-2. The layout matches at 1920×1080, 2560×1440 and 3840×2160 in `fit` and `stretch` modes.
2. **Control bar.** The USA, China and GLA bars, plus one general variant per faction, draw their scheme. Every parity item works:
   - build and train with queue cancel;
   - upgrades, the general's powers and promotion, superweapon timers;
   - the GLA tunnel panel and cursors;
   - the minimap in the radar window, with orders on it.
3. **Shell loop.** Main menu → setup and map select → load → game → victory or defeat → score → main menu. It is walked for USA, China and GLA in Agent Brave. The setup choices reach the sim exactly as today's `requestOf` (unit test on the same `SetupModel`).
4. **Options.** The detail level switches the LOD (particle cap and shadows visibly change, P1 under Low). Volumes persist across reload.
5. **Shell events.** The shell raises `shellEvent` names that C's director consumes (D-4). `?ui=html` still works until solar.io retires it (L-S6).

**Done condition:**
```bash
npm run typecheck && npx vitest run packages/client/tests/ui apps/game/tests \
 && node scripts/look-mutations.mjs D && npx vite build apps/game --logLevel error
```
Then P12–P14 and the shell-loop walkthrough with screenshots in Agent Brave.

### Phase 2 · Integration (orchestrator plus one coder, ≈ 4)

1. Merge in the order C1 → B1 → A → B → C → D, re-running the full suite and every scenario hash at each step.
2. The whole probe set (P1–P15) and the bench at 1080p and 4K.
3. Capture the 16 frames and hand them to solar.io with the compare page.
4. After his approvals, baselines are written and `look-compare` gates later changes.
5. Reconcile `TASKS.md`, `PROJECT_STATUS.md` and `LAST_CHAT.md`, and retire the TASKS "known gaps" that this milestone closed.

### Order, overlap and sizes

| Package | Size [est] | Starts | Depends on |
|---|--:|---|---|
| P0 | ≈ 6 | — | — |
| A | ≈ 17 | after P0 | B1 for bone FX on real data (fixtures before) |
| B | ≈ 19 | after P0 | — |
| C | ≈ 18 | after P0 | — |
| D | ≈ 14 | after P0 | C1 for real layouts (synthetic before) |
| Integration | ≈ 4 | after all | solar.io's approvals for baselines |

B is the long pole. If B overruns, road junctions (≈ 4.5) can move to whichever of A and C finishes first: it is a disjoint file set.

---

## 12. Cross-cutting concerns

**Infrastructure.**
- **Ports.** There are no new services. The game dev server stays on 7110, with front door 7111. QA dev servers use 7120–7139 (block 7100–7149, `AGENTS.md`).
- **Secrets, auth, LLM.** None needed.
  - The app is local, on the tailnet, with a single user. There are no accounts, so Supabase is not applicable.
  - No model calls.
- **Deployment.** No change. The game runs as launchd `com.dev.threat-command-game` through `scripts/deploy-dev.sh` (`--restart-only` to bounce). There is no production deployment for this project.

**Data and licensing.**
- No EA data is committed: not textures, fonts, music, captures or references. Probe tests on real data run locally, and CI-style runs use synthetic fixtures.
- Font files are never committed. A user font folder is read at runtime only (L-S3).
- Music files stay in the install, read through the worker. They are copied only into the local `packs/` by a full `threat-command import`.

**Observability.**
- The bench and the per-subsystem split.
- The `__game.look()` counters: live systems and particles, buckets, draw calls, shadow casters, junction pieces, current track.
- The import report's new totals.
- The FX runtime logs unknown FX or system references once per id to the diagnostics drawer, never per frame.

**Resilience.**
- A missing skin document (an old pack) means that subsystem draws nothing and the HUD notes "look: no fx data". Nothing crashes, by the pack rule "missing binding → placeholder".
- MP3 decode failure: that track is skipped and logged.
- A missing font face falls back to the stack.

**Determinism and the sim.**
- The client never feeds anything back into the sim: FX, music and debris are output only.
- `weaponDetonated` is output only.
- Rule check: P0's scenario run with hashes unchanged, plus A-8.

---

## 13. Risks and trade-offs

| Risk | Likelihood / impact | Response |
|---|---|---|
| Terrain `ShaderMaterial` cannot receive Babylon shadow maps cleanly | medium / high (no terrain shadows) | B's first-day spike; the fallback is a receiver overlay pass; the P0 hook keeps the shader file single-owner |
| Particle port bigger than sized (3,442 lines plus `W3DParticleSys`) | medium / medium | A1 limits the first slice to the 3 most common volumes and 2 blends (the stock long tail is small: STREAK 30, VOLUME 4, DRAWABLE 1) |
| 4K budget not met at High | medium / medium | LOD presets plus automatic step-down; the budget is solar.io's call (L-S9) after the P0 baseline |
| Agent Brave throttles a background tab, giving bad fps numbers | high / low | visibility check rejects runs; solar.io can run the bench once on his display |
| Fidelity judgement churn (solar.io rejects frames repeatedly) | medium / high on schedule | 16 fixed frames, each with "what to look at"; two review rounds per frame, then escalate to solar.io |
| `.wnd` role map misses windows the control bar logic needs | medium / medium | role coverage test plus D's parity checklist; C1 lands early |
| UI faithfulness vs widescreen (EA stretches) | certain / low | `fit` default plus `stretch` toggle (L-S4) |
| Music scripts read state the client lacks | low | 9 kinds verified; `PLAYER_LOST_OBJECT_TYPE` and `PLAYER_HAS_OBJECT_COMPARISON` read the local player's own objects, which the client always sees |
| Merge conflicts in `skin.ts` / `units.ts` (B) with A's attachment | medium / low | A uses `BoneLocator` only and never edits `skin.ts`; `units.ts`'s muzzle billboard is B's |

**Alternatives considered.**
- **Particles.**
  - Babylon `ParticleSystem` with custom update: its own emission and random give lossy EA semantics and no determinism.
  - `GPUParticleSystem`: fast, but no CPU-side keyframes or slaves, and not testable headless.
  - **Chosen:** our own port. It is exact, testable and deterministic, and the renderer is swappable for WebGPU later.
- **Shadows.** Stencil volumes (faithful, 6–8 days more, no Babylon support) vs a shadow map (approximate, cheap). The default is the shadow map, with solar.io's decision.
- **UI renderer.** Canvas 2D quads, as EA does: exact pixels, but hit testing, text and accessibility are rebuilt. **Chosen:** the DOM. Existing models carry over, fonts render natively, probes measure rects.
- **Music.** Port the script engine's music actions into the sim's skirmish AI: this makes the sim read audio state, breaking determinism. A hand-written playlist loses EA's order and events. **Chosen:** the compiled programs in a client director.
- **FX triggers.** The sim emits `fx(list, pos)`: the FX names would leak into the ruleset (principle 4). **Chosen:** semantic events, with the skin mapping events to FX.

---

## 14. Decisions

### For the orchestrator (recommendations)

| # | Question | Recommendation |
|---|---|---|
| L-D1 | The 12 new skin schemas of section 6, `visual-states/1`, `map-look/1` with converters | **Accept** |
| L-D2 | Own particle runtime in `@threat-command/client/fx`; no new dependency | **Accept** |
| L-D3 | Particles step per logic tick (EA), positions interpolated between ticks for drawing | **Accept** (literal 30 Hz stepping is one flag if solar.io prefers it) |
| L-D4 | FX from semantic events plus snapshot bits; one new event `weaponDetonated`; no re-record | **Accept** |
| L-D5 | Stock profile substitutes `WindowZH.big.bak` and `PatchWindow.big.bak` (allow-list) | **Accept** (closes the `TASKS.md` known gap) |
| L-D6 | `.wnd` window names are mapped to engine roles in the importer (`WND_ROLE_MAP`) | **Accept** |
| L-D7 | DOM renderer for `.wnd`; `?ui=html` kept behind a flag until solar.io retires it | **Accept** |
| L-D8 | Music director in the client, interpreting the compiled skirmish and shell music programs | **Accept** |
| L-D9 | MP3 played as is, never transcoded or copied in the browser path | **Accept** |
| L-D10 | EA-derived captures and references never committed; manifest only | **Accept** |
| L-D11 | W3DSmudge heat haze (2 references) and water tracks out unless a stock skirmish map uses them | **Accept** |
| L-D12 | `docs/formats/audio.md` corrected: music is 8 MP3 in `MusicZH.big` plus 50 in the base `Music.big` | **Accept** |

### For solar.io

| # | Question | Default |
|---|---|---|
| **L-S1** | **Who supplies reference frames?** Can you capture the 16 frames (section 8.1) in your own Zero Hour or the WebAssembly port, or should we capture ours and you approve or reject each? | We capture, you approve; your references replace ours whenever you supply them |
| **L-S2** | **Volume shadows:** shadow map from the sun (close, cheap) or a port of EA's stencil volumes (crisper, exact silhouettes, about 6–8 more agent-days)? | Shadow map; revisit after you see frame 1 |
| **L-S3** | **Fonts.** EA's fonts cannot be committed. The `.wnd` files use Arial, Times New Roman (both on your Mac), "Generals" (159 uses, not in the install), Placard MT Condensed and Abadi MT. Do you have a "Generals" font file? | System fonts by name; Generals → Arial Narrow Bold, Placard → Arial Narrow, Abadi → Arial Bold; plus an optional font folder you point at (read at runtime, never committed) |
| **L-S4** | **How faithful must the UI be at 16:9?** EA scales the 800×600 layout and stretches it on widescreen. | `fit`: EA's art and layout, uniform scale, bar anchored bottom-centre; `?ui-scale=stretch` gives EA's literal stretch for comparison |
| **L-S5** | **Main menu background:** the animated 3D shell map (needs camera script actions, about 3–4 agent-days), a slow pan over the shell map terrain, or a still image? | Slow pan |
| **L-S6** | Keep today's HTML control bar behind `?ui=html` for one milestone as a fallback, or delete it when the original UI lands? | Keep for one milestone |
| **L-S7** | **Shell scope:** main menu (Skirmish, Options, Exit), skirmish setup and map select, options, load and score screens. Campaign, LAN, online, replays, challenge and credits drawn disabled. | As listed |
| L-S8 | Veto committing `docs/plans/look-inventory.{md,json}` (names and counts only) | Commit |
| L-S9 | **Performance budget** (section 7): ≥ 60 fps at 1080p and ≥ 30 fps at 4K on crichton at High detail, with automatic step-down to Medium | As listed, confirmed after the phase 0 baseline |
| L-S10 | Particles drawn smoothly between logic ticks (default) or EA's literal 30 Hz steps? | Smooth |

The decisions that only solar.io can take are L-S1 to L-S4, and L-S9: anything about the look itself, fonts and licensing, and how faithful the UI must be. The rest have defaults the work can start on.

---

## 15. Not in this milestone

- Campaign, multiplayer, replays and the online and LAN menus (drawn disabled).
- The animated shell map with scripted cameras (L-S5 alternative).
- EA's stencil shadow volumes (L-S2 alternative).
- W3DSmudge and water tracks (L-D11).
- The asset viewer gaining the new look systems (the game is the gate; the viewer may pick them up later).
- Environment-mapped and second-stage W3D material passes (119 `texgen-ignored`, 1 `stage1-ignored`). This is a look gap that stays in `TASKS.md` unless solar.io's frames show it matters. It is the importer's W3D side, sized ≈ 3 more if wanted.

---

## 16. Open questions (owners settle these in their first slice)

1. The default decal shadow texture name and EA's flash duration for muzzle sub-objects: B.
2. Whether EA plays `ProjectileDetonationFX` for instant weapons: A, `Weapon.cpp`.
3. The units of `SET_MILLISECOND_TIMER` in the music scripts: C, `ScriptActions.cpp`.
4. Where victory and defeat sounds come from in skirmish: C, the multiplayer and skirmish scripts.
5. Whether the snapshot already carries projectile-stream points and the particle uplink's beam position: B. If not, a snapshot field is needed, which is a P0-style contract change routed through the orchestrator.
6. Which loading-screen layout a skirmish uses (single-player, multiplayer or shell): D, `LoadScreen.cpp`.
7. Whether `EXT_disjoint_timer_query_webgl2` is available in Brave on macOS: **yes** (P0 bench: `gpuMs` reported at 1080p and 4K).

---

## 17. Architecture verdict

**Safe to start with caveats.**

**Verified:**
- The coverage counts, from a fresh import and the install's own INI, window and music archives.
- The sim's event surface and its hash boundary.
- EA's once-per-logic-frame particle update.
- The script-driven skirmish and shell music (80 scripts, 9 kinds).
- The window-archive load-order bug.
- The `.wnd` corpus (80 files, 1,667 windows, 202 images, 7 font faces).
- Where shadows, sky, water, clouds and snow come from in EA's code and data.

**The design:**
- Four packages own disjoint files, each with a merge-early slice and named mutations.
- `app.ts` and the worker protocol are frozen after P0, and the shared shader has one owner per function.

**Caveats:**
- B's terrain-shadow spike must land on day one.
- solar.io's L-S1 to L-S4 and L-S9 shape the look and UI. The work starts on the defaults, but the gate needs his approvals.
- The fps budget is a proposal until P0 measures the baseline.
- The open questions of section 16 are named where they are used.
