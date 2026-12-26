# Unit asset contract (v0)

What a model for a **new** unit must contain to work in the engine and look right on a 4K screen. Zero Hour imports keep the layout in [visual-states.md](visual-states.md); this page is for unit packs we author (Skin 2050 and later). The Sabre pilot (`content/packs/u2050-argent-pilot/`, write-up in [docs/skins/2050/sabre-pilot.md](../skins/2050/sabre-pilot.md)) is the reference implementation, and `packages/client/tests/unitContract.test.ts` checks it against this page. The viewer opens a unit pack with `?pack=<url>`.

## Pack layout

A unit pack (`pack.json` kind `unit`) carries rules and skin together, so the viewer opens it like any skin pack:

```
pack.json  units.json  bindings.json  visual-states/<unit id>.json
models/<key>.glb  models/<key>_lod1.glb  models/<key>_damaged.glb  models/<key>_wreck.glb  anims/<key>.glb
textures/<key>_<part>[_lod1]_team.png
```

Base, normal and roughness-metal textures are embedded in each `.glb`. The team-paint masks are the one exception (see Team colour): they are files in the pack, named by pack path in the model. Unit ids use the pack namespace (`u2050.Sabre`).

## Space and scale

- **Frame F: the W3D bone frame, like imported Zero Hour models.** The root node `<KEY>` carries W3D's -90° about X (quaternion `[-0.7071068, 0, 0, 0.7071068]`). Everything under it is in W3D coordinates, metres: **+X forward, +Y left, +Z up.** Pivot nodes (`TURRET`, `BARREL`, `TIRE_*`, `ROTOR*`) keep identity rotation. The engine's turret yaw (local Z), tyre spin (local Y), steer (local Z) and recoil (local X) therefore drive our models through the same code as Zero Hour's. +X forward is the engine's convention (yaw counter-clockwise from +X, milestone-4.md). World-space checks use the whole transform path, root included.
- The origin is on the ground plane, under the centre of the vehicle's footprint (a structure: the centre of its foundation).
- Real-world size: a main battle tank is about 7.5 m long without the barrel; infantry are about 1.8 m tall.

## Named nodes

Upper-case names, so they read like Zero Hour bone names and the same engine code drives both.

| Node | Required for | Meaning |
|---|---|---|
| `<KEY>` | all | Root, named after the model key in upper case (`SABRE`) |
| `HULL` | vehicles | Body mesh |
| `TURRET` | turreted units | Yaw pivot, at the centre of the turret ring; child of `HULL` |
| `TURRET_PARTS` | when needed | Pieces of the turret that the build's segmentation left in the hull mesh (an antenna, an armour block), moved under `TURRET` by `tools/skin-art/glb_turret.py` so they turn with it. Same materials and UVs as the hull |
| `BARREL` | turreted units | Pitch pivot at the trunnions; child of `TURRET` |
| `LASER`, `LASER01` | the Vigil | A second pivot on the turret roof for a weapon that aims by itself (the Vigil's point-defence laser, component `escortLaser`), and the beam's start point at its lens. The dome is fused to the roof mesh, so nothing turns on `LASER` yet; it marks where the laser sits |
| `MUZZLE01`, `MUZZLE02`… | every weapon | Empty at a barrel's tip, its +X along the barrel; muzzle flash and projectile spawn. A twin gun gets one per barrel, ordered +Y (left) first; a secondary weapon may take its own prefix |
| `EXHAUST01`… | vehicles, aircraft | Empty for exhaust smoke, its +X along the exhaust direction. Ground units: on the rear deck, tilted 20° backward. Aircraft: at each rear-facing nozzle, pointing -X. None for structures and infantry unless the batch lists them |
| `SMOKE01`, `FIRE01` | all | Empties for damage smoke and fire |
| `ROTOR01`… | rotor aircraft | Spinning parts |
| `TIRE_FL` `TIRE_FR` `TIRE_RL` `TIRE_RR` `TIRE_MFL` `TIRE_MFR` `TIRE_MRL` `TIRE_MRR` `TIRE_MML` `TIRE_MMR` | wheeled units | One node per wheel (dual wheels on an axle side share one), a child of `HULL`. The pivot is on the axle at the tyre's lateral centre, spin is about local Y, and `extras.gen.wheel = { radius }` (metres) is on the node. 2 axles use F, R; 3 use F, MM, R; 4 use F, MF, MR, R; 5 use all |
| `TREADSL`, `TREADSR` | tracked units | The belts, children of `HULL` (EA reads the 7th character as the side). U runs forward along the top, down the front, back along the bottom, up the rear, one tile every 60 cm or so, with one seam per belt at the rear top; V runs across the belt. The node carries `extras.gen.tread = { side, metresPerU }`. The belt's own material has a tileable link texture. There is **no** `uvScroll`: the engine scrolls the belt's albedo `uOffset` from the unit's speed |

The visual-states file names the turret in `turrets[]` (`yawNode: "TURRET"`, `pitchNode: "BARREL"`), so the engine aims it. A showcase clip in `anims/<key>.glb` may also animate it.

## Budgets (4K target)

Each unit ships two levels of detail. **LOD0** is the close-up model the viewer and a zoomed-in camera use; **LOD1** (`<key>_lod1.glb`) is the game-zoom model, and the damaged and wreck models are built at LOD1. The engine picks by screen size (the renderer's LOD switch comes with Milestone 3; until then the viewer shows LOD0).

| Kind | LOD0 triangles | LOD1 triangles | LOD0 / LOD1 texture |
|---|---|---|---|
| Infantry | up to 30,000 | 4,000–6,000 | 2048 / 2048 |
| Light vehicle, aircraft | up to 40,000 | 5,000–7,000 | 4096 / 2048 |
| Tank | up to 60,000 | 6,000–8,000 | 4096 / 2048 |
| Super-heavy, large aircraft | up to 80,000 | 8,000–12,000 | 4096 / 2048 |
| Structure, superweapon | up to 100,000 | 15,000–20,000 | 4096 / 4096 |

Materials are glTF metallic-roughness PBR: base colour, metallic-roughness, and a normal map where the generator provides one. Each part (hull, turret, barrel) may have its own material, plus its team-colour material; small parts such as a barrel use half the texture size. Textures are embedded as JPEG.

## Team colour

- **Authored units (decision T, docs/plans/skin2050-model-gaps.md):** each part's one base material is flagged `extras.gen = { teamColor: "texture", teamMask: "textures/<key>_<part>[_lod1]_team.png" }`. The mask is an 8-bit greyscale PNG, 0 to 1 per texel, as large as the part's base map, with the paint pushed 8 texels past the UV islands so mips do not fade it at seams. The client recolours in the fragment shader with EA's ZHCA rule (the texel's hue becomes the house colour's, saturation is multiplied by the house colour's, value is kept), weighted by the mask, so a colour change makes no texture copy. `_damaged` reuses the LOD1 masks; `_wreck` has none (its part is `teamColor: false`). The concept art paints team areas orange (`#ff8a1f`), which is how the build finds them.
- **Zero Hour imports** keep the `"mesh"` and ZHC-texture routes.

## States

| State | Asset |
|---|---|
| Default | `models/<key>.glb` |
| Damaged (`reallyDamaged`) | `models/<key>_damaged.glb`: same nodes, scorched textures |
| Destroyed | `models/<key>_wreck.glb`: a separate object. A vehicle: the burnt hull with the turret knocked askew (`bl_unit.py`). A walker (gear `legs`, two or more `LEG_n` groups): the body on its belly, heeled over, the gun or arm hanging, every leg broken and splayed on the ground and one or two of them torn off beside it. An aircraft: a crashed hulk lying half buried, a wing tip or the tail and a rotor broken off beside it, on a burn mark. A structure: the ruin of its footprint (stumps, its own slabs piled on the plan, beams, a burn mark), already low, so the game does not squash it. The last three are made by `bl_wreck.py` from the LOD1 model, with its UVs and maps at 2048 and three materials, nodes `<KEY>` > `HULL` > `SMOKE01`, `FIRE01` |
| Upgrades | Extra meshes under named nodes, shown or hidden through `hiddenNodes` |

## Icons

Build-button and portrait art: a 512 px square master per unit. The pack schema has no icon slot yet, so masters live with the skin docs (`docs/skins/<skin>/<faction>/icon512/`, made by `tools/skin-art/make_icons.py` from the concept renders) until it does.

## Walkers

A walker's clip is `<key>.walk`, one cycle in place. The engine plays it at the unit's ground speed, so what it must get right is the standing foot: on the ground, going straight back at one speed.

- **One-piece legs** (`LEG_n` from hip to foot, no knee): `tools/skin-art/glb_stride.py`, with each unit's settings in `tools/skin-art/whole-leg-walks.json`; `build_units.py walk` runs it. The leg turns about its hip onto the line to where the foot must be and slides along itself by what is missing, so a splayed leg steps as far as an upright one. Only the clip file changes: the model, its maps and its other states stay byte for byte.
- **Jointed legs** (`LEG_n_THIGH`, `_KNEE`, `_SHIN`): a hand-built model's own gait.
- **Cadence.** The engine plays a walk at most 4 cycles a second (`WALK_CYCLES_PER_SECOND_MAX`). A small, fast walker whose stride is too short for that slides, so give it a longer stride: `stride / duty / seconds` in the settings is the speed of the clip in metres a second.
- **Stopping and setting off.** The engine carries the legs from one picture to the next (`legSettle.ts`): a walker that stops puts its feet down in one or two short steps, and one that sets off grows into its walk. A clip needs nothing for this, and no idle clip should drive the legs.

To change clips alone in a built release: `node tools/ship/swap-files.mjs <release dir> <files dir> <version>` (`tools/ship/README.md`).

## Recoil

`packages/client/src/render/barrelKick.ts` says how each gun kicks; nothing in the model file does. A gun reads best with its barrel on a `BARREL` node and `MUZZLE01` at its mouth: the barrel alone runs back. Without one, the gun's head (`TURRET`, `GUN`, `PODS`) slides back on its ring, and a gun that is one piece with its vehicle rocks the vehicle back on its rear wheels. The Blockhouse and the Flak Nest have the gun in the same mesh as the building and stay still until their art gives it a node.

## Hand-built models

A model made by hand in Blender (named nodes, clean UVs, its own maps, already light) does not go through `bl_unit.py`, whose cut and rebake would lose what it was approved for. `tools/skin-art/glb_handbuilt.py <spec.json> <source.glb> <out dir>` carries its geometry, normals and UVs over and makes the rest: frame F, the game's nodes and points, filled gutters, the 2K game-zoom maps, the team masks, the damaged and wreck states and a walker's clip. Everything that belongs to one model (its node names, measurements, finish, mask range, burns, gait, how it lies as a wreck) is in `tools/skin-art/handbuilt/<key>.json`, so a new version of a model is a new source file, its `sha256` in the spec, and the same three commands:

```bash
python3 tools/skin-art/glb_handbuilt.py tools/skin-art/handbuilt/<key>.json <source.glb> <build>/<key>
python3 tools/skin-art/write_unit_pack.py <candidates>/<pack dir> <pack id> tools/skin-art/handbuilt/pack-<...>.json
npm run ship -- build --src <candidates> --base <release> --only <unit ids> --closeup --audio none --version <v> --out <release out>
```

`--only` matters when the pack is an extension that already ships other units: without it the pack's own files replace the shipped ones and those units lose their entries.

## Checks (`apps/viewer/tests/unitContract.test.ts`)

The pack validates and opens through the same code as `?pack=`. Every `.glb` passes `gltf-validator` with no errors. Triangles and texture sizes are within the budget for that file's level of detail. Required nodes exist with the right parents. The root carries the frame-F rotation. The model is grounded (the hull's lowest vertex, through the root's rotation, within 5 cm of 0) and faces +X (the muzzle is ahead of the turret pivot, and both are on the centre line). Every part with team paint has a `teamMask` file in the pack, and no `_team` material or image remains. Yawing `TURRET` about local Z, as the engine does, turns `MUZZLE01` about the vertical and leaves its height alone. The turret nodes named in `turrets[]` exist, and the showcase clip animates exactly `TURRET` and `BARREL`.
