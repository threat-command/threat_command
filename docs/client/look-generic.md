# The generic 2050 look and the world pack (WP-4D, MK-5)

A 2050 game (`?game=2050`) reads no Zero Hour art. Two committed packs give it a complete look:

| Pack | What | How made |
|---|---|---|
| `content/packs/engine-generic` | look documents (`environment.json`, `water.json`, `fx/{particles,fxlists,damage,objects}.json`), the sky model, particle sprites, cloud, light and water textures, the scorch sheet (`textures/exscorch01.png`, the path the terrain decals read), `terrain/macro.png`, the four generic terrain tiles | `npx tsx tools/world/make-generic-look.ts` (procedural, deterministic) and `tools/maps/make-terrain-textures.ts` |
| `content/packs/u2050-world` | 20 terrain tiles (CropRows and Stubble are farm fields drawn from pinned CC0 textures; rows run along x, one row per cell at `tilesAcross` 8), 2 road atlases, `roads.json`, `licenses.json` (7.1 MiB) | `npx tsx tools/world/build-world.ts` from 12 pinned ambientCG CC0 archives (`--pin` prints hashes) |

`apps/game/src/games/placeholder2050.ts` joins them: `genericSkinFiles()` serves both (the world pack's `terrain/types.json` is kept beside the generic one and `GenericSkinSource` answers a read of `terrain/types.json` with both lists), and `installGenericLook()` registers the look documents and files with `setLookDataSource` and the FX documents with `setFxDataSource`, for the default fixture map and for generated ones (`mapLook` answers a generated map's look). A source the opened content already registered is left alone.

## Empty skin

Every subsystem of `LOOK_FACTORIES` starts, takes a map, runs frames and disposes with a skin that has no document at all (`apps/game/tests/emptySkinLook.test.ts`, which also fails on a rejected promise and on any `diag` line). Before this work that was the 2050 game's only look: black sky, no particles.

## Sky

A box of four faces (no lid) with one gradient image inside the glb. The sky subsystem had a bug that made every textured face white (Babylon adds the emissive texture to the emissive colour; the colour was white): `skyEmissiveColor` fixes it. The lid is left out because a camera above the box (the `?cam=top` and overview QA presets) would see it as a solid white lid; the game's camera never looks above the sides' top edge.

## 2050 terrain

The biome `u2050.temperate` (`content/maps/biomes/u2050.temperate.json`, listed by the `fixture` palette) paints slots Grass, Meadow, Dirt (worn: lane floors and pads), Cliff (steep ground and rims), then Sand (the shore of water) and MossyGrass (rare patches). `shore` and a third `ground` are optional biome fields (`gen.map-biome/0`); a biome without them keeps four slots and its maps hash as before. Its road is `u2050.road.Gravel`; the map client (`apps/game/src/maps/client.ts`) sends the world pack's `roads.json` with each request so the compiled map's `roads.json` names the atlas (`textures/gravel-road.png`). The 2050 preview asks for `roads: 'some'` by default; `&mapsettings={...}` overrides anything, including `biome`.

A tile is 512 px and spans 8 cells (80 units) at `tilesAcross` 4. The road atlas follows the engine's layout (`packages/client/src/map/roadJunctions.ts`): the straight strip is the 128 px band centred on row 85, tileable along u; the junction and curve pieces are drawn from the same surface round the anchor each `load*` function samples (the joint, not the picture's corner); a curve is 30 degrees of a ring turning to the road's left. `tests/engine/u2050World.test.ts` draws every joint through the geometry and fails on a hole or a spur.

## Weapon looks

Every 2050 weapon has a kind (`content/packs/engine-generic/weapon-kinds.json`: rifle, machinegun, cannon, rocket, missile, artillery, laser, flak, sniper, flame, bomb, pulse, rail). `make-generic-look.ts` turns the kind into a fire list `gen.fx.Fire.<Kind>` and an impact list `gen.fx.Hit.<Kind>` and one row per weapon in `fx/objects.json`; the `*` row stays for a weapon with no row. For a weapon that flies no projectile object the shot is the `tracer` nugget: speed, length, width and colour are the look of the kind, `arc` (a fraction of the distance) lobs an artillery shell, and `trail` leaves a one-shot smoke system at the head every tick (rockets, missiles, shells). Flak bursts at the target; muzzle flashes and impacts come in sizes.

A tracer also has a `look` and an optional `curve`, which are what make the classes read (`packages/client/src/fx/weaponLook.ts`, drawn by `apps/game/src/render/fx/streakRenderer.ts` from small procedural textures):

| look | draws | kinds |
|---|---|---|
| `bolt` | a thin streak, brightest at the head, with a hot core | rifle, machinegun, sniper, flak; rail (100 units a tick, 70 long, no arc, with a fading `beam` line along its path) |
| `shell` | a fat round inside a glow (artillery lobs on `arc` and leaves a thick smoke trail, `gen.TrailShell`, then lands in a blast and a rising `gen.ShellPlume`) | cannon, artillery, bomb |
| `missile` | an alpha body, a glowing nose, an exhaust flare behind the tail, a smoke trail, and a flight that bends sideways (`curve`, the side picked per shot) | rocket, missile |
| `beam` | a wide glow over a bright core across the whole range, a hot spot at the muzzle and at the target; full strength for the first 40% of its life (`BEAM_HOLD`), then falling away; impact flash and sparks | laser (held 7 to 8 ticks, so a pulse every 0.3 s reads as one steady beam); the afterglow line of a rail shot |
| `flame` | a stream joined to the nozzle that widens and cools from white-yellow through orange to red, over the burst at the muzzle | flame |
| `pulse` | expanding bands of distortion that thin as they spread, a ring on the ground at the target | `reserved` kind `pulse`: microwave and EMP, no 2050 weapon yet |

The weapon -> class table is in `docs/qa/2050-audit-2026-10-22.md` ("Weapons and ground effects: what was fixed") and is asserted by `tests/engine/weaponLooks.test.ts`.

The 2050 models name each barrel's muzzle `MUZZLE01`, `MUZZLE02`, ... under the turret, so the generic object rows carry `fireBones` (`MUZZLE` for all three slots) and the dispatcher fires from that node (the numbered one for barrel n; the first when the model has fewer). A model with none gets a muzzle worked out from its own geometry (`packages/client/src/fx/muzzle.ts`, asked of the bone locator with the bearing to the target as `aim`; `BonePoint.derived` says it was): the far end of a mesh named like a barrel, else of the turret, else the body's forward-most point at turret height (wheels, treads, rotors and exhausts never count). Only a locator that cannot (no art loaded) leaves the dispatcher's old step of 5 ahead and 6 up. A model that needs this is a content gap: it should get a `MUZZLE` bone per barrel. The locator says whether a node was found (`BonePoint.found`).

## Flying munitions

A weapon that launches a projectile object (the munitions of `tools/content/archetypes/munitions.json`: missiles, rockets, shells; docs/plans/2050-projectiles.md decision 3.6) is drawn with the same tracer look, at the object, for as long as the object is in the snapshot (`packages/client/src/fx/munitions.ts`). The sim emits `projectileLaunched` just before `weaponFired` in the same tick; the dispatcher pairs the two (same source, weapon and tick) and passes the projectile to the fire list, and the first tracer nugget with a `look` binds to it instead of flying a tracer of its own. One shot, one picture: a second look tracer in the same list is not drawn either. The muzzle flash and sound play as before. The position is interpolated between the two latest snapshots, so a shell that misses lands where the sim lands it and a missile follows its target; the sim launches from the shooter's centre, so the first `MUZZLE_EASE_TICKS` (5) ease from the muzzle the client found onto the object's path. The heading turns smoothly along the arc, the body never reaches back past the muzzle, and the tracer's `trail` leaves one puff per tick behind the body. A launch with no fire event (an OCL `fireWeapon`, such as the Sunfall) binds the weapon's fire-list look with no muzzle. The tracer is dropped at run time, per shot, rather than in the generated lists, so the same weapon kind serves a weapon with a projectile and one without (and the Magpie's swap to the Corrosive Shells weapon needs nothing). Only a nugget that names a `look` is ever drawn this way: the Zero Hour import's tracers name none, so its projectiles keep their models and tracers.

## Ground fields

The fields of the munitions (burning ground, a heat zone, a corrosive pool, a fire wall segment) are `noModel` helper objects. `fx/fields.json` (`gen.field-looks/0`, written by `make-generic-look.ts` from `munitions.json` and `weapons.json`) gives each its look, the radius its weapon burns and its lifetime in ticks; `packages/client/src/fx/fieldLook.ts` decides what is drawn and `apps/game/src/render/fx/fieldRenderer.ts` draws it, from the `particles` subsystem. A field is drawn on every frame its object is in the snapshot and is not a ghost, masked or contained, and on no other: under the shroud the snapshot omits it, and when its lifetime runs out its object goes and so does every part of it (no particle outlives it).

| look | ground patch | sprites |
|---|---|---|
| `fire` | a ragged charred disc, darker at the middle, with ember cells that drift and flicker and a bright line where the fire eats outward | flame tongues (white-yellow to dark red), embers, grey smoke |
| `wall` | as `fire` | taller flame tongues, more embers, a higher smoke column |
| `heat` | cracked ground glowing from within, brightest at the middle, with heat rings running outward and a slow pulse; no char | dim warm haze that rises and sways, a few embers |
| `corrosive` | a lobed acid pool, yellow-green and darker where deep, with a crusted olive rim, a drifting sheen and bubbles that swell and pop | low pale-green vapour |

Through its life a field ignites (fire catches over 6 ticks, a pool splashes out from a third of its radius over 14), holds, and dies down over its last 30 ticks or quarter of its life, whichever is shorter; it is still drawn, at 15%, at its last tick. A field first seen part way through its life is drawn at full strength. The patch follows the terrain on a 5-unit grid and blends premultiplied: its alpha darkens the ground and its colour adds light, in one pass, over the scorch marks and under the particles (alphaIndex 990). Each field also has its own object row in `fx/objects.json` with no death effect: a field killed by its lifetime played the `*` row's unit-death explosion where the fire went out. A skin without `fx/fields.json` (the Zero Hour import) draws no fields.

## Scorch marks

`content/packs/engine-generic/scorch.json` (`gen.scorch/0`) tells the decal layer how to draw this pack's marks: `blend: multiply` (the soft grey-brown sheet darkens the ground, which keeps its own colour and the sun's shading; the old near-black sheet at 85% alpha was a hole), `holdSeconds` 40 then `fadeSeconds` 60, `maxMarks` 60. Laser and small-arms hits leave none. A skin without the file (Zero Hour) keeps EA's marks: alpha blended, never fading, 500 (`packages/client/src/map/scorchGeometry.ts`, `apps/game/src/render/terrainDecals.ts`).

## Range circles

The F2 overlay (`apps/game/src/debug/overlays.ts`) lifts each of 96 points of a circle 1.5 above the ground height under it (`rangeCirclePoints`), so it follows hills.

Sound: `apps/game/src/audio/weaponSounds.ts` synthesises a stand-in shot per kind (seeded noise and sine sweeps, three takes each). It plays only when the audio catalogue has no sound for the weapon or its unit, so the per-unit `<Unit>Weapon` sounds win when the pack has them.

## Checks

`tests/engine/weaponKinds.test.ts` (kinds, look per kind, muzzle origin, trail and arc), `tests/engine/weaponLooks.test.ts` and `tests/engine/scorchLook.test.ts`, `packages/client/tests/fx/{weaponLook,tracerLooks,muzzle}.test.ts`, `packages/client/tests/map/scorchStyle.test.ts`, `apps/game/tests/{streakLooks,scorchMaterial,overlays}.test.ts`, `apps/game/tests/weaponSounds.test.ts`, `tests/engine/genericLook.test.ts` (documents valid, every name resolves, the committed files equal the generator's output, events of a battle make drawn particles with pack textures, a field row per munition field and no death effect for any), `packages/client/tests/fx/{munitions,fieldLook}.test.ts` (a munition drawn at its object from the muzzle, no second tracer, the Zero Hour tracer unchanged; a field drawn for exactly its lifetime, the shroud respected), `tests/engine/u2050World.test.ts` (tiles decode and repeat without a seam, atlases are opaque where the strip is sampled, sources and licences are recorded, size), `packages/mapkit/tests/generate/biome2050.test.ts`, `packages/client/tests/fx/dispatchDefaults.test.ts`, `apps/game/tests/{genericSkin,mapWorkerRoads,emptySkinLook}.test.ts`. The mutations are the `W` list of `scripts/look-mutations.mjs`. The console check is `node scripts/look-console-check.mjs <Agent Brave console log>` (0 GL warnings on a 2050 load).
