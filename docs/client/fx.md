# Particles and FX (client)

Look milestone WP-A. Source: `packages/client/src/fx/` (deterministic runtime, no Babylon), `apps/game/src/render/fx/` (drawing), `packages/importer/src/skin/fx/` (INI to documents). Document formats: `docs/formats/fx.md`.

The looks of the 2050 army and base powers (Blackout, capstones, hacks, Recall and the rest) are not particle documents: `power-looks.md`.

## Runtime (`@threat-command/client/fx/index`)

- `createFxManager` steps every system once per logic tick (EA: `ParticleSystemManager::update` once per frame, `ParticleSys.cpp:2930`), not per rendered frame. `step(tick)` runs the spawn queue tick by tick; a gap over 90 ticks is skipped rather than replayed.
- Randomness is a client-only xoshiro128** seeded through SplitMix32 (a separate copy of the sim algorithm). A system's seed is `fxSeed(tick, sourceId, templateIndex, ordinal)`, so the same event stream makes the same particles at any frame rate. The sim stream is never touched (mutation A-8).
- `Particle::update` is ported with its order and quirks: alpha and colour move by incremental per-keyframe rates (a particle is updated on the tick it is made), the colour-scale green channel is only clamped above, and the velocity and volume fields share storage as in EA's union (the importer reads the same slots).
- Slave systems draw a fresh particle from the master's distribution merged with the slave's data; `PerParticleAttachedSystem` makes one system per particle. The cap (`MaxParticleCount`) removes the oldest particles of priorities strictly below the new particle's; if it cannot make room the new particle is refused (`cap.ts`).
- Ground-aligned quads are twice the billboard size (EA's `drawGroundAligned`).

## Dispatch (`createFxDispatcher`)

| input | plays |
|---|---|
| `weaponFired` | `fireFx` of the shooter's veterancy at the fire bone; when a `projectileLaunched` of the same source, weapon and tick came first, the list's first tracer with a `look` is drawn at that projectile instead of as a tracer (`munitions.ts`, docs/client/look-generic.md "Flying munitions") |
| `projectileLaunched` | the weapon's `projectileExhaust` system attached to the projectile; a launch no `weaponFired` claims by the end of the frame (an OCL `fireWeapon`) binds the fire list's look to the projectile with no muzzle |
| `weaponDetonated` | `projectileDetonationFx`, only for weapons that fly a projectile |
| `objectDied` | `FXListDie` modules by death type, then the slow-death phases (initial, a midpoint at 35-65 percent of the delay, final on `objectDestroyed`) |
| `look.conditionChanged` | the `TransitionDamageFX` one-shots on a worse state, persistent systems while the state lasts |
| poses | the `ParticleSysBone` systems of the object's draw state (smoke, fire) on their bones |
| damage | `DamageFX` rows in file order with the per-type throttle |

## Drawing (`apps/game/src/render/fx/`)

- `particleRenderer.ts` batches every live particle into thin-instance quads per (texture, blend) bucket, one draw call each; `streakRenderer.ts` builds ribbons for streak systems and tracers; `lightPulses.ts` draws `LightPulse` nuggets.
- Flying munitions are tracer segments from `FxPlayer.tracers(tick, alpha, snapshot)`: the player draws each at its projectile's interpolated pose and leaves its trail in `step(tick, snapshot)`.
- `fieldRenderer.ts` draws the ground fields of `fx/fields.json` (a terrain-hugging patch per field with a shader of its look, premultiplied, alphaIndex 990, and billboard sprites through a second `ParticleBuckets`); `counters()` reports `fields` and `fieldSprites`. A skin without the file draws none.
- A thin-instance mesh needs a matrix buffer even though the shader reads its own attributes; without it `thinInstanceCount` is capped to 0.
- Blends: additive ONE/ONE, alpha SRC_ALPHA, alpha-test discard under 0.375 with depth write, multiply.
- Sim (x, y, z) is Babylon (x, z, -y).
- `?look=-particles` switches the subsystem off; `-scorch` and `-cameraShake` gate the scorch and shake nuggets.

## FI-7 power looks (slice E)

The five FI-7 power fields have rows in `fx/fields.json` with `look` `cloud`, `blind`, `smoke`, `contagion` and `bore`. `tools/world/make-generic-look.ts` reads their sizes from the 2050 rules (`content/packs/u2050-rules/rules/objects.json`): the aura radius of `u2050.DroneCloudSwarm` and `u2050.BlindSight`, the vision-hook band of `u2050.SmokeLineSegment`, the contagion radius and `spread` of `u2050.ContagionSeed`, and the bore reach and `drillTicks` of `u2050.DeepBoreTrail`. Contagion and bore have `lifetimeTicks` 0 (open: they last as long as the object). Only `engine-generic` has the file, so Zero Hour draws nothing new. No texture was added: the `glint` and `mote` sprites are the existing `generic-flash` and `generic-debris`.

The pure logic is `packages/client/src/fx/fieldLook.ts` (`FieldTracker`, the envelopes, the sprite loops); `apps/game/src/render/fx/fieldRenderer.ts` draws it.

| Look | Faction | What the player sees |
|---|---|---|
| `cloud` | Argent | The Nanite Cloud: a swarm of up to 20,000 motes inside a line in the owner's colour at the damage radius ("The Nanite Cloud" below). It moves, so its position is interpolated between snapshots and its ground patch is a fixed grid slid along in place (`fieldPatch(..., snap=false)`), not rebuilt. |
| `blind` | Argent | A hemisphere (`DOME_HEIGHT` 0.42 of the radius) with a fresnel rim and scan bands, a hex lattice with strobing cells and a dimmed ground inside, and a flash when cast. |
| `smoke` | Kiln | Each segment is three layers of grey smoke (up to 1.55 x the band) with a few amber embers, so the line reads as a wall; it thickens as it starts and thins as it clears (`DIE_OF.smoke`). |
| `contagion` | Fray | Drawn by the strike looks: `strike-powers.md`. This tracker only says who is infected and who jumped (`FieldRenderer.outbreaks`). |
| `bore` | Kiln | The whole lane is shown at launch: hazard stripes, chevrons and an end cap. A crater and drill ring show during the drill (`drillTicks`); then a glowing seam follows the head, with dirt, dust and sparks. A building hit by the collapse throws up a dust-and-debris plume. |

How the client knows what the sim does not draw:

- **Infection.** A `damaged` event whose source is a live contagion seed infects the victim. The infection lasts `INFECT_HOLD` (45 ticks) after the last such hit, and ends at once when the soldier dies or is out of view.
- **Bore lane.** `specialPowerFired` carries `to` (the line's far end) as well as `pos`; the Deep Bore's `markTriggered` passes it. The trail whose head lies on a launch segment (within 16) gets that lane (`BoreLine.known`). A trail seen with no launch, such as an enemy's bore, gets a lane from where it was first seen along its yaw, and shows no end cap. `app.ts` skips the generic power tell for a launch with `to`, because the lane already shows where the bore will hit.
- **Collapse.** An unresistable `damaged` event on a victim within reach + 110 of a live bore trail makes one plume per victim per 90 ticks.

Cost: all lists are capped (48 infected, 32 jumps, 16 plumes). Sprites follow the quality governor: `particleRenderer.ts` passes `fieldDensity(lod)` = `lod.maxParticleCount / 3000`, clamped to 0.2 to 1. The Nanite Cloud's motes are not sprites and have their own budget (below). The particle textures stay at 6.

## The Nanite Cloud

Argent's superweapon (`docs/components/drone-cloud.md`). It replaced 96 dark debris sprites, 16 to 23 pixels each in the zoomed-out view, under nine puffs of grey smoke: large black blobs.

**The swarm** (`packages/client/src/fx/swarmLook.ts`, drawn by `apps/game/src/render/fx/swarmRenderer.ts`). A mote is eight fixed random numbers. Where it is at a moment is worked out in the vertex shader from those and the clock (`SWARM_MOTION`), so the page writes a few uniforms a frame and nothing per mote, a paused game holds still, and a cloud is one draw call:

- **Body:** motes circle the centre, and three long waves push them into bright bands that travel through the flock, with two more that lift and drop them. The motes trail behind a moving cloud.
- **Streams:** a third of the motes belong to 24 target slots. A slot is filled by a `damaged` event whose source is the cloud (`SwarmBites`), not by guessing who stands in the ring. Its motes spiral down a funnel, bite, and climb away ember-hot; sparks fly off; one soft ember light flickers at the target. A slot closes 18 ticks after the last hit, or when the target dies.
- **Arrival:** ticks 0 to 30, a three-strand rope out of the sky that opens over the area, with a flash and one ring running out to the edge.
- **End:** the last 50 ticks, the motes flare and go out one by one. At the last tick none is left.
- **Rule:** the last step of `SWARM_MOTION` keeps every mote within 0.985 of the damage radius, whatever the waves, the flight and the targets do.

`SWARM_MOTION` is the part of GLSL that is also JavaScript (scalars and calls only), so `packages/client/tests/fx/swarmLook.test.ts` runs the shader's own text. Keep it so: no vectors, no integers, no loops.

**A mote** is drawn along its path. Zoomed out it is a fleck about a pixel wide and a few long; under about zoom 400 it is a swept wing with a notched tail and one lit eye. It is premultiplied: steel that covers (it shows on salt and snow) with light added (it shows on dark ground). One mote in five is dark. A third of the glints are in the owner's colour.

**The ground** (`cloud` in `fieldRenderer.ts`): the line at the damage radius in the owner's colour with a dark line under it, nanites crawling along the inside of the edge, and a light shade that streams with the flock. Nothing in it covers a unit or a building.

**Budget:** `swarmBudget(density)`: 20,000 motes at full quality, thinned with the governor's particle share, never under 4,000 (below that it stops reading as a swarm). The first cloud's mesh and program are kept and used again by the next. No texture, so a lost context has nothing to reload.

**Cost:** measured on hoth (headless Chromium on Metal, frame cap off, 5120 x 2594 drawn, the zoomed-out view of `argent-1v1-hard-mid`, two runs each, machine under load). Median frame with the cloud over a full base: 15.4 and 16.4 ms, against 16.4 and 16.0 ms for the old look, and 15.8 to 17.7 ms with no cloud: the difference is inside the noise. Six clouds at once (120,000 motes) toggled on and off in one paused frame add 0.6 ms at 5120 x 2594 and 1.1 ms at 2560 x 1297. The page's particle work is 0.72 ms a frame with a cloud, 0.68 without. There is no GPU timer in that browser, so there is no GPU figure of its own.

## Seams and deviations

- **Data seam.** `fxData.ts` holds a module-level data source; `app.ts` calls `setFxDataSource(this.data)` once in its constructor (the one line WP-A adds outside its own files). The subsystems read the four FX documents and the converted textures through it when the install is open; with no data they stay idle (the old-pack rule), and `effects.ts` keeps its stand-ins (`fire()` returns early only when `fxLive(scene)`).
- **Bones.** The host's bone locator is the unit layer's (WP-B): it resolves a bone by the model's own node name, any case, a name without its number as the first of the set, and the `fx|launch|flash|recoil:slot:n` names. The interim scene-graph locator was removed.
- **ParticleSysBone source.** The systems for a draw state's bones are read from `objects.json particleDraws` (WP-A's own document section), not from the visual-states `particles[]`.
- **Light pulses** are an additive ground glow (eight pooled discs), not real point lights; the object-light pass is WP-C's.
- **Bench.** `runBenchGame` places a particle cannon uplink with two power plants and, at fixed ticks after the bench tick, forces the cannon shot, a neutron missile (spawned and killed: its reload is 10,800 ticks) and an artillery barrage (four Inferno Cannons with `attackPosition`).

## Generic FX set (WP-4D)

`content/packs/engine-generic/fx/*` is our own FX set for a game with no skin: muzzle flash and spark and smoke, tracer, impact, explosions of three sizes (flash, fireball, smoke, debris, shock ring, light pulse, scorch, view shake), unit death by kind, a structure's collapse (blast, middle blast, final blast), standing fire and smoke on a damaged structure, a projectile smoke trail. It is written by `tools/world/make-generic-look.ts` (sprites are procedural) and bound by the default rows of `docs/formats/fx.md`. `docs/client/look-generic.md` has the wiring and the checks.

## Not done

`BoneFXUpdate` and `BoneFXDamage` at runtime, `LaserUpdate` muzzle and target systems, `StructureCollapseUpdate` FX, transition-state `ParticleSysBone` lines (748 left in the leftovers), `RandomBone` enumeration, `FXListAtBonePos` numbered bones, `RayEffect`, per-barrel bone naming, `DRAWABLE` and `SMUDGE` particle kinds, exact stacked volume particles (approximated). Muzzle flashes belong to WP-B.

## Big blasts (E10 proof, `?game=2050&blasts=big`)

`apps/game/src/render/fx/blastLook.ts` patches the FX documents at load (`applyBlastLook`) with larger blasts for three effects: a structure's collapse (`gen.fx.CollapseInitial/Middle/Final`), an artillery shell (`gen.fx.Hit.Artillery`) and the Sunfall missile's death (`gen.fx.BigStrike`, bound to `u2050.SunfallMissile`, which had no effect). It adds particle systems only (`gen.Big{S,M,B,H,L}.*`, `gen.BigBurn.*`) from the existing generic textures, so it adds no texture memory. The scorch layer keeps its marks 30 minutes under the flag. Large billboards are lifted (`uPush`, `&blastpush=` to tune) so a sprite's lower half is not cut off by the ground depth test; that cut was the horizontal banding seen in the fireball captures, which were spawned at z=0 on ground 90 high. Flag off, or any game but 2050, runs none of it. Not yet done: a launched Sunfall, the Orbital Lance impact, vehicle deaths, per-structure blast sizes.

## Objective structures (the capturable cannon and drone tower)

Drawing only; the sim, its events and its random stream are untouched.

- **Misfire Cannon.** Its shells fly no projectile object: the sim lands the damage `ceil(distance3d(cannon, victim at the shot) / 9)` ticks after the `weaponFired` (9 a tick is the rules' `projectileSpeed` 270 a second), on the victim wherever it is then, and its `weaponDetonated` names that point (the point the victim stood at the shot when it is gone, or when a player told of the blast cannot see it; `packages/sim/tests/objectives/cannonFlight.test.ts`). The client plays the shot at the `weaponFired`: `gen.fx.Fire.Siege` (two flashes, a bank of smoke `gen.SiegeMuzzleSmoke`, sparks, a wide light, a fat shell `SIEGE_SHELL` on a 0.3 arc with the shell smoke trail) and the barrel's recoil (`BARREL_MESH` along the line to `MUZZLE01`, `render/objectiveLook.ts`). The shell is a timed tracer (`FxPlayAt.flight`, given by `fx/dispatch.ts` for `SIEGE_WEAPONS`, `packages/client/src/fx/siegeShell.ts`): it reaches its end exactly `siegeFlightTicks` after the shot, and its end is the victim as drawn while the viewer sees it, the last point seen while it does not, and once the victim dies it swings back over `SIEGE_RETARGET_TICKS` onto the point it stood at the shot (where the sim then lands it); a ground target is a fixed end. The `weaponDetonated` lands it (`FxPlayer.land`) and plays `gen.fx.Hit.Siege` at the event's point (the large explosion at k 3, two dust plumes, a scorch, a subtle shake, the artillery impact sound). The sim filters both events per viewer: a shot with no blast told (it landed where the viewer cannot see) flies its time and ends with no blast; a blast with no shot seen (the cannon out of sight, a load in between) plays on its own. `SIEGE_SHELL.speed` must stay the rules' speed over 30: `packages/client/tests/fx/siegeShell.test.ts` reads `content/packs/u2050-rules/rules/weapons.json` and fails when they part. The shot's sound is still the artillery kind's.
- **Drone Tower.** `render/objectiveLook.ts` (run by the beams subsystem, off with `?look=-beams`) moves each drone's hull and `MUZZLE0n` off the idle clip onto a flight node. Barrel n of the tower's shots (the host's barrel cycle) is drone n: it flies out to that shot's target, circles it on its own ring and height and strafes it (the shot's tracer leaves its muzzle), follows the tower's next target, and goes home to hover on its slot 2.2 s after its last shot. Drawn 1.7x while out so it reads from the default camera. The hulls keep the tower's team material, so a captured tower's drones wear the holder's colour. Cost: no draw calls added (the same three hull meshes move); a few dozen vector operations per drone per frame. `__game.look()` reports `droneTowers`, `drones`, `dronesOut`, `cannons` and `recoiling` under `beams`.
