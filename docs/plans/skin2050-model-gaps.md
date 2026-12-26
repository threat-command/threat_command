# Skin 2050: closing the model gaps for the game

Oct 20, 2026 · systems-architect-planner · repo `main` at `b3e4a7e`. This branch also has uncommitted `bl_unit.py`/`build_units.py` edits (the LOD1 decimation loop and grade `LIFT_GAIN`). Everything below comes after them.

Scope: what the 122 Skin 2050 models and their packs must contain so team colour, wheels, treads, exhausts and twin muzzles work in `apps/game` / `packages/client`. The Look milestone's WP-B owns procedural motion (`render/procedural.ts`), visual-states v1 (`packs/src/schema.ts`, `validateVisualStatesV1.ts`, `upgradeVisualStatesV0`), the importer side, and `stateLogic.ts`, `skin.ts` and `units.ts` (`milestone-look.md` file table). **This plan edits none of those files.** Section 7 lists what we ask of WP-B.

How claims are marked: **[verified]** means checked this session in code, in EA source, or by measuring the built packs. **[unverified]** means an assumption that the first slice confirms.

---

## 0. What the packs hold today [verified]

Measured from `.scratch/work/*/*/out/*-build.json` (122 units) and `.scratch/candidates/u2050-argent/models/sabre*.glb`:

- **Kinds:** 47 structures, 28 vehicles, 19 infantry, 15 aircraft, 13 tanks.
- **Split groups:** 21 `TURRET`, 14 `BARREL`, 12 `ROTOR0n`. There are **no wheel or tread nodes on any unit**.
- **Team colour:** every unit has team faces, a median of 1.6% of faces and a maximum of 10.6%.
- **Team material.** Each part has a `<part>_team` material flagged `teamColor:'mesh'`, with its own image: a desaturated copy of the base atlas. For the Sabre hull at LOD0 that is a 1,609 KB JPEG next to a 1,868 KB base.
  - So 'mesh' is not flat colour. The client sets `albedoColor` to the house colour, and that multiplies the grey copy, so luminance detail survives.
  - What it loses: team paint is assigned per face, by a majority vote of 5 UV samples (`bl_unit.py:390-397`). Thin stripes and panel edges are missed or bleed, and the duplicate atlas costs about 30% of the GLB.
- **Images:** all JPEG, so no image has an alpha channel. The roughness-metal (`mr`) map leaves its R channel at 0.
- **Node frame.** The root and every pivot node have identity rotation: glTF +Y is up, and local Z is the lateral axis.
  - The game aims turrets with `Quaternion.RotationAxis(Z_AXIS, yaw)` on the `yawNode` (`apps/game/src/render/skin.ts:162`). That is correct for Zero Hour imports, whose root carries W3D's −90° about X, so local Z is up.
  - **On our packs it would pitch the turret instead of yawing it.** Nobody has seen this yet because the game cannot load u2050 packs (`unit-pilots.md`, "Not done yet").
  - EA spins tyres about bone-local Y and steers them about local Z (`W3DTruckDraw.cpp:502-553`), so the same problem would hit wheels.
- **Visual states:** the client reads only v0. `unitSource.ts` and `objectLayer.ts` call `validateVisualStates`, and `skin.ts` is typed `VisualPartV0`. `procedural` therefore has no reader yet, whatever a pack writes.

## 1. Decision F: our models use the W3D bone frame (prerequisite for 2, 4, 5)

**Decision.** The root node `<KEY>` carries W3D's −90° about X (quaternion `[-0.7071068, 0, 0, 0.7071068]`), exactly like imported Zero Hour models. Everything under it is in W3D coordinates: +X forward, +Y left, +Z up, metres. Pivot nodes (`TURRET`, `BARREL`, `TIRE_*`, `ROTOR*`) keep identity rotation. So the engine's turret yaw (local Z), tyre spin (local Y), steer (local Z) and recoil (local X) drive our models through the same code paths as Zero Hour's.

**How.**
- `bl_unit.py` already builds in Blender's Z-up, X-forward, Y-left space, which is W3D's.
- Export with `export_yup=False`, and give the root empty a rotation of −90° about X. That applies to every export call: LODs, damaged, wreck and anims.

**Alternatives rejected.**
1. Give each pivot node a −90° X rotation and leave the root alone. The result then depends on how `skin.ts` composes the base quaternion: `RotationAxis(Z).multiply(base)` is right in one multiplication order and wrong in the other. A root-frame rule is order-independent.
2. Ask WP-B to aim around a per-pack axis. That adds a branch in their code for something we can fix in the asset.

**Contract change.** Replace "the root node has no rotation" in `docs/formats/unit-asset-contract.md`.

## 2. Team colour: decision T

### Options

| Route | Cost | Verdict |
|---|---|---|
| A. External `ZHCA_*.png` (RGBA: albedo with the mask in alpha), referenced by URI | Sabre hull LOD0 as RGBA PNG: **7,823 KB, against 1,931 KB as JPEG** [verified, measured]. That is about 4× the download on every base map. The CPU recolour (`recolorZhcaRgba`) also makes one `RawTexture` with mipmaps per (texture, colour): 4096² × 4 B ≈ 64 MB, or about 85 MB with mips, per player colour per part | Rejected: download size and GPU memory |
| B. Client seam that reads embedded image bytes, then ZHCA | JPEG has no alpha, so the mask would need a second image anyway. It has A's GPU-memory cost, and adds a GLB parser in the hot path | Rejected |
| **C. Separate mask image plus a shader-side recolour** | Mask, 8-bit greyscale PNG: **66 KB** for the Sabre hull at 4096 [verified]. It replaces the 1,609 KB `_team` JPEG. No per-colour texture copies | **Chosen** |

### Decision T

- **Base material.** Each part's single base material is flagged `extras.gen = { teamColor: 'texture', teamMask: 'textures/<key>_<part>[_lod1]_team.png' }`.
  - The mask path is a pack path from the pack root, like visual-states paths.
  - The mask is the same size as that part's base map: 4096/2048 at LOD0, and the LOD1 size at LOD1.
  - `_damaged` reuses the LOD1 masks, because it shares LOD1's UVs. `_wreck` has no mask (its part is `teamColor:false`).
- **No WP-B file changes.**
  - `genMaterialFlags` (`stateLogic.ts`) already passes `'texture'`.
  - `skin.ts` already calls `colorizer.apply(mat, 'texture', …)` on both its instanced and cloned paths.
  - The seam is inside `HouseColorizer.apply` (`houseColorApply.ts`, not a WP-B file). When `materialExtras(material).gen.teamMask` is a string, it takes the mask route instead of the ZHC path.
- **Recolour rule.** The rule is EA's ZHCA, weighted by the mask (`houseColor.ts`, new pure `recolorMaskRgb`):
  - `rgb' = mix(rgb, hsv2rgb(hue_house, sat·sat_house, val), mask)`, computed on sRGB values as EA does.
  - At mask = 1 it must equal `recolorZhcaRgba` bit for bit (test).
  - It runs in the fragment shader: a Babylon 9 `MaterialPluginBase` on `PBRMaterial`, in the new file `packages/client/src/render/houseColorMask.ts`. It samples the mask with the albedo UVs and converts linear → sRGB → HSV and back.
  - The house colour is a uniform. A `null` colour sets weight 0, which restores the authored material exactly.
  - The engine is WebGL only (no `WebGPUEngine` in the repo) [verified], so it needs GLSL only.
- **Masks load once per path.** They come through the existing `TextureAccess.read` (game: `unit.pack.read`; viewer: `unitView.ts:446`) and are cached as one `Texture` per path, shared by every colour.

### Building the mask from Tripo's albedo (`bl_unit.py`, replacing the face split at lines 388-413)

1. **Source.** Use the part's base map before the grade: the baked map, or the resized Tripo map under `KEEP_UV`. The grade (`glb_saturate.py`) moves no pixels, so the mask still lines up. It must not rewrite the external mask (check).
2. **Soft score per pixel, in HSV.** `w = ramp(hue) · ramp(sat) · ramp(val)`:
   - hue: 1 between 12° and 42°, falling to 0 at 6° and 50°. The concept orange `#ff8a1f` sits at 28°.
   - sat: 0 at 0.35, 1 at 0.50.
   - val: 0 at 0.18, 1 at 0.30.
   - These are the soft versions of the current `is_orange` limits: `(g−b)/(r−b)` between 0.15 and 0.75 is a hue of about 9–45°, saturation above 0.45, value above 0.25.
   - Anti-aliased stripe edges get partial weights.
3. **Clean.**
   - Drop connected regions under 12 px at 4096 (6 px at 2048). They are rust and specks.
   - Close 1-px holes inside regions of at least 0.5.
   - No dilation into neighbouring paint.
4. **Pad UV islands.** Push the mask into the 8-px bake margin outside the islands (the bake's `margin=8`), so that mips do not fade the team colour at UV seams. Island coverage comes from rasterising the LOD's UV triangles.
5. **Write and record.** Write an 8-bit greyscale PNG. Record `team_px_pct` per part in `<key>-build.json`. Write `review-team.png`: the base map with the mask as a magenta overlay, plus four renders in two house colours.
6. **Drop the `_team` image and material split.**

### How to verify the mask

- **Offline, `tools/skin-art/test_team_mask.py`** (numpy only, synthetic). The mask function lives in a plain module so the test can import it without Blender.
  - A 2-px orange stripe scores ≥ 0.9 on the stripe and 0 three pixels away.
  - Its anti-aliased edge pixel scores between 0.2 and 0.8.
  - Brown or rust (hue 15°, sat 0.30), grey, and the yellow warning hue (55°) score 0.
- **Fleet check.** Every unit's `team_px_pct` per LOD0 is between 0.2% and 25%; anything outside is listed for review. Every `review-team.png` gets looked at before the packs are rebuilt.
- **Client, `packages/client/tests/houseColor.test.ts`.**
  - `recolorMaskRgb` at mask = 1 equals `recolorZhcaRgba` over a 4096-colour sweep.
  - At mask = 0 it is the identity.
- **Live, in the viewer (`?pack=` the rebuilt pilot), with Agent Brave.**
  - Set house colour `#3050ff`. A stripe pixel's hue is 230° ± 6°, and a non-team pixel changes by ≤ 2/255 against no colour.
  - `null` restores the original ±1/255.
  - `colorStats.recolouredTextures` stays 0 after cycling 8 colours, so no texture copies are made.
  - **Mutation:** with the plugin's weight forced to 0, the stripe check must fail.

## 3. Wheels and treads: decision W

### Running gear review

- **Batch field.** Batch units get `"gear": "tracks" | "wheels" | "hover" | "legs" | "none"`, set at the `parts` review. 41 ground units (13 tank and 28 vehicle kinds) need a look; several "vehicles" are drones that hover.
- **Naming moving parts.** `--groups` may now name `TREADSL`, `TREADSR` and `TIRE_*` from the existing segmentation. That is a Blender-only rebuild: 0 credits.
- **When segmentation merges parts.** If segmentation merges all of one side's wheels, `bl_unit.py` splits that part along X: gaps larger than 0.3 × the fitted radius separate axles.

### Wheels

**Node names.** `TIRE_<ROLE>`, which map one-to-one onto WP-B's `TireRoleV1`:

| Node | Role |
|---|---|
| `TIRE_FL`, `TIRE_FR` | `frontLeft`, `frontRight` |
| `TIRE_RL`, `TIRE_RR` | `rearLeft`, `rearRight` |
| `TIRE_MFL`, `TIRE_MFR` | `midFrontLeft`, `midFrontRight` |
| `TIRE_MRL`, `TIRE_MRR` | `midRearLeft`, `midRearRight` |
| `TIRE_MML`, `TIRE_MMR` | `midMidLeft`, `midMidRight` |

**Axle count to roles:**

| Axles | Roles used |
|---|---|
| 2 | F, R |
| 3 | F, MM, R |
| 4 | F, MF, MR, R |
| 5 | all |

More than 5 axles: the extra axles stay on the hull, static, and are logged.

**Rules:**
- Dual wheels on one axle side share a node.
- A wheel node is a child of `HULL`.
- **Pivot `"pivot": "axle"`.** Fit a RANSAC circle to the part's rim faces in the side (XZ) plane; this reuses the duct fit at `bl_unit.py:234-272`. The pivot is on the axle at the part's lateral centre, and the spin axis is local Y.
- Only faces within 1.03 R of the axle stay on the tyre; fenders and hubcaps that segmentation lumped in go back to the hull.
- The tyre node has `extras.gen.wheel = { radius: R }` in metres.
- LOD1 has the same nodes.

### Treads

**Node and mesh names.** `TREADSL` and `TREADSR`, children of `HULL`.
- EA matches sub-objects whose name starts `TREADS` and reads character 7 as `L` or `R` (`W3DTankDraw.cpp:255-283`) [verified].
- The contract's `TREAD_L` would make character 7 an underscore, and EA would treat it as a middle tread.

**Belt faces.**
- Take the faces of the reviewer-named tread part whose normals lie in the side plane (|n_y| < 0.5) and that sit in the outer band: within 12% of the track height from the part's side outline.
- That outline is the convex hull of the part's XZ projection, simplified to about 64 points.
- Road wheels, sprockets and skirts stay on the hull.

**UV scheme.**
- **U = arc length along the outline ÷ tile length.** It runs in the forward-drive direction: along the top run towards +X, down around the front, and back along the bottom run.
- Tile length = loop length ÷ round(loop length ÷ 0.6 m), so the loop is a whole number of tiles and the seam is invisible. One seam per belt, at the rear top.
- V = position across the belt width, 0 to 1.
- **Why this direction.** It matches EA's signs:
  - Driving, every tread's U offset decreases each frame (`W3DTankDraw.cpp:396-404`), and the pattern moves towards +U, which is forward along the top run.
  - Pivoting left, the left tread goes + and the right goes −, so the left belt runs backwards (`:229-233`).
  - Babylon's `uOffset` has the same sign as W3D's `customUVOffset`.

**Material and texture.**
- Own material `<key>_tread[_lod1]`, shared by both belts.
- A tileable 512×128 link texture plus normal map, generated by the new `tools/skin-art/tread_texture.py` and tinted to the median colour of the original belt pixels. Tripo's baked belt pixels are neither tileable nor aligned.
- `extras.gen.tread = { side: 'L' | 'R', metresPerU }`.
- **No `uvScroll`.** That is the constant W3D linear-offset scroll in `applyGenFlags`, and it would scroll while the tank stands still; the contract's line suggesting it is wrong.

### Where the metadata lives

| Fact | Where | Owner | Readable |
|---|---|---|---|
| Names `TREADSL`/`TREADSR`, `TIRE_*` | GLB nodes | us | now (inert) |
| Wheel radius, tread metres per U | GLB `extras.gen.wheel` / `extras.gen.tread` | us | now (inert) |
| `procedural: {kind:'tank'…}` / `{kind:'truck', tires:[{bone:'TIRE_FL', role:'frontLeft'}…]}` | visual states **v1**, written by `write_unit_pack.py` | us (writer); WP-B (schema, reader) | when the client loads v1 |

**What `write_unit_pack.py` writes into v1 `procedural`.**
- It copies the drive and pivot fractions, debris, dust and spray from the **replaced Zero Hour object's** v1 file (the roster's `replaces`), so EA's tuning and FX carry over.
- It replaces only the geometry-dependent numbers:
  - tread rate = locomotor max speed ÷ (metres per U × k);
  - `rotationMultiplier` = 1 ÷ (R × k), which is no-slip;
  - the tyre list.
- k is world units per metre for the game. See open question 1.
- The units of tread rate follow the v1 doc ("UV per second at full speed"). EA's `parseVelocityReal` is per frame, so WP-B confirms.

## 4. Exhausts and second muzzles: decision E

### Muzzles (`bl_unit.py:278-282`, 442-444)

**Today.** `MUZZLE01` is the mean Y/Z of the front 3% of the `BARREL` group. On a twin gun (Magpie: barrels 13 and 19 joined into one `BARREL`), that puts it in the air between the barrels.

**New rule.**
- Cluster the front slab's vertices in the YZ plane. Split when two clusters are farther apart than 3× their radius.
- One muzzle per cluster: `MUZZLE01`, `MUZZLE02`…, ordered +Y (left) first.
- Position: the cluster's tip, at the maximum X along that barrel's own principal axis.
- Direction: along that axis.
- A group with `"muzzle": "<PREFIX>"` gets its own prefix, for a secondary weapon (open question 2).

### Exhausts (`EXHAUST01`…), placed by kind

| Kind | Rule |
|---|---|
| tank, vehicle (ground) | Rear 15% of the hull length, top surface. Drop a ray from above at y = ±25% of the hull width (one on the centre line if the hull is narrower than 2 m), and place the point 5 cm above the hit. It points up, tilted 20° backward. A reviewer-named `EXHAUST` segmentation part overrides this, using its top-rear point. |
| aircraft | Faces with normal · (−X) > 0.7 in the rear 25%, clustered in YZ. Each cluster's centroid points −X. Helicopters (with `ROTOR` groups) use the ground rule on the fuselage. |
| structure, infantry | None by default. A batch-unit `"exhaust": [[x,y,z]…]` adds them; `[]` suppresses them for any unit. |

`review-orient.png` gains markers for every `MUZZLE`, `EXHAUST`, `TIRE` and `TREADS` node.

**In v1** (once read): `particles[]` bones from the replaced object are remapped by `write_unit_pack.py`.
- Names containing `EXHAUST` become ours, in order.
- `SMOKE` and `FIRE` become `SMOKE01` and `FIRE01`.
- Others are dropped with a warning.

`fireBones.launchBone` becomes `MUZZLE`, and `muzzleFlash` is `null`: our models have no flash sub-objects (request R3).

## 5. Structure build-up: confirmed, nothing to build

- **[verified]** `apps/game/src/render/units.ts:400-406` (the `sync` loop) sinks the whole view root by `-h + h·percent/100` while constructing or sold. That is EA's `adjustHeightByConstructionPercent`.
- It moves `v.root`, which parents the skin, so our models rise like Zero Hour's.
- `h` is the **rules geometry height**, `max(geometry.height, 6)` (`units.ts:314, 326`), not the model's bounds.
- **Check (W9):** the model height × k must be ≤ the replaced object's geometry height, or the roof shows at 0%. Units that fail are flagged in the pack writer's report. The fix is a binding scale or a rules change, not the model.

## 6. Ordered work list

Every `bl_unit.py` step is a Blender-only rebuild of all 122 units (0 credits, the loop in `unit-pilots.md`). Batch W1, W2, W4, W5 and W6/W7 into **one** rebuild.

| # | Work | Files | Acceptance (each must be able to fail) | Ships |
|---|---|---|---|---|
| W1 | Frame F | `bl_unit.py` (all exports), `unit-asset-contract.md`, `packages/client/tests/unitContract.test.ts`, rebuild `content/packs/u2050-argent-pilot` | `gltf-validator` 0 errors. The root rotation equals the W3D quaternion. The world-space checks (grounded, faces +X) use the full transform path. **New NullEngine test:** load `sabre.glb` and apply `skin.ts`'s `RotationAxis(Z, 90°)` to `TURRET`; `MUZZLE01`'s world height is unchanged ±1 cm and its horizontal bearing turns 90° ±1°. Run against the old pilot pack, it fails. | now |
| W2 | Team mask build | `bl_unit.py`, new `tools/skin-art/team_mask.py` + `test_team_mask.py`, `write_unit_pack.py` (copy `textures/`), `glb_saturate.py` (leave masks alone) | The section 2 mask tests. No `_team` images remain. Sabre LOD0 GLB is ≥ 1.5 MB smaller. Fleet `team_px_pct` in range or listed. | with W3 |
| W3 | Client mask route | new `packages/client/src/render/houseColorMask.ts`; `houseColorApply.ts` (one branch); `houseColor.ts` (`recolorMaskRgb`); `packages/client/tests/houseColor.test.ts` | The section 2 client and live checks, including the plugin-off mutation. Zero Hour 'mesh' and 'texture' tests unchanged. | now (before W2's packs are swapped in) |
| W4 | Twin muzzles | `bl_unit.py`, `test_build_units.py` | Magpie: `MUZZLE01` and `MUZZLE02` each lie within 5 cm of a barrel tip and ≥ 0.2 m apart. The Sabre's `MUZZLE01` is within 1 cm of its old position (in the new frame). | now (inert until v1 `fireBones`) |
| W5 | Exhausts | `bl_unit.py`, `build_units.py` (`exhaust` override, markers on the orient sheet) | Every `EXHAUST` is within 10 cm of the hull surface. Ground units: in the rear 20%, above 50% height. Aircraft: behind the centre of mass, pointing −X ± 25°. Count per kind reported. | now (inert until v1 `particles`) |
| W6 | Wheels | `bl_unit.py` (`axle` pivot, X split, roles), `build_units.py` (`gear`, groups), tests | Per tyre, rotate the node 37° about local Y: no vertex goes below z = −1 cm, and the set of vertex distances from the axle is unchanged (an off-centre pivot makes the wheel bob, so this fails). The hull keeps no faces within 0.9 R of an axle across the tyre's width. | now (inert until WP-B truck motion + v1) |
| W7 | Treads | `bl_unit.py`, new `tread_texture.py`, tests | U increases in the drive direction on ≥ 98% of belt faces. One seam per belt. Metres per U × U span = loop length ± 1%. Render at U offset 0 and 1.0 is identical (≤ 2/255) and at 0.5 is not. | now (inert until WP-B tank motion + v1) |
| W8 | Pack writer v1 | `write_unit_pack.py` | The pack validates with `validateVisualStatesV1`. `procedural` copies the replaced object's fractions and FX with our bones and numbers. Exhaust and muzzle bones remapped. | **waits** for WP-B (v1 load) + open question 1 |
| W9 | Build-up height check | `write_unit_pack.py` report | Model height × k ≤ geometry height, or flagged | with W8 |

**Order:** W3 → W1+W2+W4+W5 (one rebuild) → W6/W7 review pass over the 41 ground units, then rebuild → W8/W9 once WP-B's client loads v1.

**What changes in the game before WP-B lands:**
- Team colour (W2+W3) and correct turret yaw (W1) are visible as soon as the game can load our packs.
- W4–W7 put the names and metadata in place. They do nothing until v1 is read.

## 7. Requests to WP-B (their files, their call)

- **R1.** Find treads by node or mesh name prefix `TREADS`, with character 7 `L`/`R` as in EA, and scroll that mesh's albedo `uOffset`. Ours have no `uvScroll`.
- **R2.** Spin tyres about bone-local Y and steer about local Z, as `W3DTruckDraw` does. Nothing else is needed for our models once frame F lands.
- **R3.** When `fireBones.muzzleFlash` is null and `launchBone` resolves, keep a billboard flash at the launch bone. Today's plan replaces the billboard for real art.
- **R4.** When the client loads v1 (with `upgradeVisualStatesV0` for v0 packs), tell the skin-art session, so that W8 can switch our writer.
- **R5.** Confirm the time unit of the tread rate.

## 8. Open questions

1. **Game binding and scale (prerequisite, not covered here).** Which Zero Hour object each u2050 unit replaces in a game, and k (world units per metre; Compare measures about 4.3–4.7).
   - Recommendation: `write_unit_pack.py` bakes k into the root node's scale, next to frame F, so the engine stays untouched. It derives k from Compare's same-size ratio against the replaced model.
   - solar.io decides whether units keep life size or match Zero Hour's footprints.
2. **Secondary weapons.** Do point-defence and second guns (Vigil, Thresher) get their own pivot groups and muzzle prefixes now, or later?
3. **Infantry under frame F.** Rigged infantry move to frame F too, for one rule. The first rebuild checks that `retargetGroup` still drives all channels of the Warden; if it does not, infantry stay Y-up as an exception [unverified].
