# Visual states (`gen.visual-states/0`)

`zh-skin/visual-states/<unit id>.json`: everything the viewer needs to show one unit, with no source-format names. TypeScript types: `VisualStatesV0` in `packages/packs/src/schema.ts`. Validator: `validateVisualStates`.

## Shape

A unit has **parts** (one per draw module). A part has **states** (what to show under a set of engine conditions) and **transitions** (what to show while moving between two states).

| Object | Keys |
|---|---|
| file | `schema`, `id`, `parts[]`, `warnings[]` (importer notes) |
| part | `key` (opaque, unique), `renderer` (`model`, `tree`, `none`, `unsupported`), `note?`, `attachTo` (`{part, bone}` or `null`), `teamColor`, `ignoreConditions[]`, `defaultState` (index), `states[]`, `transitions[]` |
| state | `conditions` (OR of AND-sets of camel-case names, `[[]]` = default), `model` (pack path or `null`), `animations[]`, `animationMode`, `animationFlags[]`, `speedRange` `[min, max]`, `hiddenNodes[]`, `transitionKey`, `finishKey`, `turrets[]` |
| transition | `fromKey`, `toKey` plus the state fields except `conditions`, `transitionKey`, `finishKey` |
| animation ref | `asset` (pack path or `null` if unresolved), `clip` (lowercase `hierarchy.anim`), `idle`, `distanceCovered` |
| turret | `slot` (`main`, `alt`), `yawNode`, `pitchNode`, `artYawDeg`, `artPitchDeg` |

`animationMode` is `manual`, `loop`, `once`, `pingPong`, `loopBackwards` or `onceBackwards`.

## Validator rules beyond the shapes

- `hiddenNodes` is **sorted ascending** (UTF-16 order) with **no duplicates**, in states and transitions.
- `model` and `animations[].asset` are safe pack paths or `null`.
- `defaultState` is an index into `states` (`0` when a part has no states); `model` and `tree` parts have at least one state.
- `attachTo.part` names another part of the same file.
- `conditions` has at least one set; `speedRange` is `0 <= min <= max`; `distanceCovered >= 0`; part `key`s are unique.
- Unknown keys are errors.

## Meaning the viewer relies on

- **`hiddenNodes`** lists the *final* hidden sub-object nodes for the state (default hides, show/hide edits and descendant expansion already applied by the importer). It also includes the unit's muzzle-flash sub-objects (`WeaponMuzzleFlash`, found as `validateWeaponBarrelInfo` does: `<name>01`, `<name>02`, ... up to the first gap, else the unadorned name): the original game hides them on every state change and shows each only briefly when a weapon fires, so a static view shows the unit at rest. An engine shows them at fire time; a dedicated field for that can come with the simulation milestone. Headlight sub-objects (full name containing `HEADLIGHT`) are hidden too, unless every condition set of the state includes `night`, matching `W3DModelDraw::hideAllHeadlights`; an engine running a night map shows them. The viewer disables exactly these nodes, matched by name, and reports any it cannot find.
- **Model glb layout**: a root node named after the model (rotated -90 degrees about X: W3D is Z-up, glTF is Y-up), pivot nodes as a parent/child tree, `<pivot>|meshes` group nodes holding rigid sub-object meshes, and skinned meshes as direct children of the root. A sub-object's node name is what `hiddenNodes` contains.
- **Animation glb layout**: the same root and pivot node names; a clip animates pivots by name. The viewer **retargets by node name** onto the part's nodes and counts targets with no node (`missingTargets`). Visibility tracks are `STEP` scale 0 or 1 channels on `<pivot>|meshes`.
- **`attachTo`**: the part's root is parented to the named bone (case-insensitive) of the target part's current model. Because that bone already lives in Z-up model space, the attached model's own root rotation is dropped on attach.
- **`teamColor`** (the draw module's `OkToChangeModelColor`): the viewer applies the owner's house colour as EA does (`apps/viewer/src/render/houseColor.ts`; spec `W3DAssetManager.cpp` Recolor_Mesh / Remap_Palette, `colorspace.h`), only when the part's flag is set and the colour is not black. Materials marked `extras.gen.teamColor = "mesh"` (HOUSECOLOR meshes) take the colour as their albedo. Materials marked `"texture"` (ZHC* textures) get a recoloured copy of the texture: `ZHCA` (fourth letter A): every pixel with alpha below 255 keeps its value, takes the colour's hue and has its saturation multiplied by the colour's, and every output alpha becomes 255; `ZHCD`: only the 16 palette pixels of the top row are replaced by `houseColorScale[i]/255 * colour`. Maps use the owning player's colour (`look.playerColors`; the neutral player is white, `Player.cpp:111`).
- **Material extras** (`extras.gen`): `blend` (`add`, `multiply`, `screen`), `depthWrite` (`false`), `teamColor` (`mesh`, `texture`), `uvScroll` `[u, v]` per second.
- **Playback**: `once` holds the last frame, `onceBackwards` runs from the end and holds the first, `loopBackwards` runs backwards in a loop, `pingPong` reverses at each end, `manual` is moved only by the scrubber, and a run of `idle` animations cycles. Speed is the middle of `speedRange` times the transport speed. In the game, a 2050 moving loop that drives a foot (`LEG_n`, `L_Foot`, `R_ToeBase`) instead follows the object's ground speed in the world per wall-clock second (a tick's displacement times the sim's applied playback speed; a single paused step is one tick whatever the setting) over the clip's own planted-foot speed times the drawn scale. The cycle is capped at 4 cycles per sim second (2/4/8 per wall-clock second at 0.5x/1x/2x); the fastest rigs retain some foot slip. Zero Hour art keeps its authored rate.
- A missing model file (or one that fails to load) shows a magenta wireframe placeholder and an error in the diagnostics drawer; `model: null` draws nothing.
