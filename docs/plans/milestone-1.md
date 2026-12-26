# Milestone 1 — Asset viewer: implementation plan

Oct 18, 2026 · systems-architect-planner · for repo commit `cadd4ea`

Status of claims: everything marked **[verified]** was checked against EA's GPL source in `.ref/CnC_Generals_Zero_Hour/GeneralsMD` or against solar.io's install with throwaway scripts (scratchpad `probe/`). Anything marked **[unverified]** is an estimate or an assumption the coder must confirm.

---

## 1. Summary

Milestone 1 is a Chrome page: pick the Zero Hour folder, browse every object grouped by faction and general, and watch any unit's model play each condition state and animation. The same code runs headless as `threat-command import`, which converts every stock W3D model to glTF and writes a failure report.

The design has three layers, each in its own package, and one hard boundary:

1. **`@threat-command/formats`** reads raw formats with no engine knowledge: `.big` archives over random-access byte sources, a priority-ordered virtual file system, a lossless INI tree parser, CSF strings, W3D chunks, TGA/DDS decoding, PNG encoding and a generic glTF 2.0 `.glb` builder. Browser-safe.
2. **`@threat-command/importer`** is the only code that knows Zero Hour semantics: archive load order, `ObjectReskin` and `DefaultThingTemplate` rules, `W3DModelDraw` condition states, W3D-to-glTF mapping and texture lookup. It emits packs.
3. **`@threat-command/packs`** (new, small) holds the pack schemas (TypeScript types plus JSON Schema plus validators) and a `PackSource` reader. It is the boundary: the viewer imports only `@threat-command/packs` types and reads only pack files (glb, png, JSON). It never sees an INI key, a W3D chunk or an archive.

The viewer runs the importer in a Web Worker to convert one unit on demand into an in-memory pack, then loads that pack with Babylon exactly as it would load packs written by the CLI.

Main trade-offs: (a) animations are separate glb assets, retargeted by node name at runtime, rather than baked into every model. That matches W3D's own sharing (one infantry skeleton, 40 animations) and keeps the batch converter one-file-in, files-out. (b) The INI parser is a new lossless tree parser, not a port of Forge's `rawParser.ts`, because `rawParser` silently drops every line inside `Draw` blocks [verified, section 4.4]. (c) Hide/show expansion and copy-from-default rules run in the importer, so the viewer stays simple and engine-native.

---

## 2. Context and requirements

### 2.1 Functional goals (user journeys)

- **J1 Open data.** In desktop Chrome solar.io picks his ZH folder. The page finds the Generals base archives (subfolder containing `W3D.big`, or a second picker), builds the VFS from archive headers only, and shows the unit list. Nothing is uploaded.
- **J2 Browse.** Units are grouped faction → general → category (vehicle, infantry, aircraft, structure, other), searchable by label or id. Build-variation parents (Technical) show their variations.
- **J3 Inspect.** Selecting a unit converts it (worker), shows it on a turntable, lists its draw parts and each part's condition states and transition states. Selecting a state swaps the model, applies hidden sub-objects and plays the state's animation(s). Play, pause, scrub, speed.
- **J4 Batch.** `npm run threat-command -- import --data <zh> --out packs/` converts every stock model, animation and referenced texture and writes `import-report.json` with failures by file. Re-running gives byte-identical output.
- **J5 Compare.** solar.io checks 10 reference units against the WebAssembly port side by side (manual gate).

### 2.2 Non-functional requirements

| Area | Requirement |
|---|---|
| Fidelity | 10 reference units look and animate as in the original (solar.io's eye, side by side). Every model-bearing stock W3D converts with status not `failed`. |
| Determinism | Same inputs + same importer version + same Node major → byte-identical pack tree. |
| Browser | `@threat-command/formats` and the browser half of `@threat-command/importer` use only `Uint8Array`/`DataView`; no `fs`, no `Buffer`. Archives are read by byte ranges (`Blob.slice`), never fully loaded (W3D.big is 185 MB, Textures.big 333 MB) [verified sizes]. |
| Performance [unverified targets] | Unit list within 5 s of folder pick on crichton; a vehicle displayed within 2 s of click; Ranger (43 states, 41 anims) within 5 s; full `threat-command import` under 20 min single-threaded. |
| Safety | The install is read-only. No EA data in the repo, in fixtures or in snapshots. |
| Ops | Local only. Viewer dev server on 127.0.0.1:7100 (port block 7100–7149). No secrets, no auth, no LLM, no deployment in M1. |

### 2.3 Constraints and assumptions

- Stack pinned: TypeScript 7.0.2, Vite 8.3.1, Vitest 5.0.3, Babylon 9.28.0, tsx 4.23.15, Node 24. Workspace packages export `./src/index.ts`. `moduleResolution: Bundler`: use **extensionless relative imports**.
- **Infra deviations, justified.** No Supabase auth and no Caddy/Tailscale URL in M1: the viewer is a local, single-user static page with no backend, so there is nothing to authenticate. Port 7100 only. No Infisical secrets. No OpenRouter use.
- Assumption: solar.io's `ZH_Generals/` subfolder stands in for the Generals install path the game reads from the registry.
- Assumption: `PatchZH.big`, `PatchINI.big` and `PatchData.big` are stock (they share the install timestamp of the stock files) [unverified that they are official].

---

## 3. Verified facts the design rests on

### 3.1 Archives and load order [verified]

- `.big` header: `"BIGF"`, archive size **little-endian**, entry count and per-entry offset/size **big-endian**, header end at 0x0C, table from 0x10, NUL-terminated names with `\` separators (`Win32BIGFileSystem::openArchiveFile`; every archive in the install matches: size field LE equals file size). Forge also accepts `BIG4`; keep that.
- Search order (`Win32BIGFileSystem::init`): all `*.big` under the ZH directory **recursively**, then all `*.big` under the Generals `InstallPath`. Each pass is a `std::set` sorted by `compareNoCase` on the path.
- **First archive to supply a path wins** (`loadIntoDirectoryTree(..., overwrite=FALSE)`; only `-mod` uses overwrite). That is why mods are named `!…` or `990_…`: `!` and digits sort before letters.
- Directory keys are lowercased; lookup is case-insensitive.
- Real shadowing, stock profile: `PatchZH.big` overrides `art/w3d/avavnger.w3d` from `W3DZH.big`. `INIZH.big` overrides 87 of 92 base INI files and makes `PatchINI.big`'s only file dead. `W3DZH.big` overrides 96 base models. `TexturesZH.big` overrides 509 base textures. Many reference models (AVLeopard, AVPaladin, AVComanche, NVOvrlrd, NVGattTank, UVTechTrck, AVCONSTDOZ_A, AIRngr_*) come **only from the base `ZH_Generals/W3D.big`**, so the base pass is mandatory.
- solar.io's install, installed profile: `!HotkeysLeikezeZH.big` shadows `data/english/generals.csf`; `!HotkeysLeikezeIndicatorsZH.big` shadows `commandbutton.ini` and 12 UI textures; `990_DecalsZH.big` shadows 23 textures; `310_ExpandedLANLobbyMenu.big` shadows 2 WND files. `INIZH.big` differs from `INIZH.big.stock.bak` (Forge edit).
- Loose files exist in `Data/` (`Data/INI/GameData.ini`, water caustics, scripts). The game's local file system overrides archives. **M1 ignores loose files** (none affect models or Object INI) and records this in the report.

### 3.2 Asset path resolution [verified]

- W3D models (`GameFileClass::Set_Name`): try `Data/<Language>/Art/W3D/<name>.w3d`, then `Art/W3D/<name>.w3d`. Language comes from the registry; default `English`. `W3DEnglishZH.big` really ships 7 localized W3D files.
- Animations (`WW3DAssetManager::Get_HAnim`): an animation named `H.A` loads file `<A>.w3d` (text after the **first** `.`), then looks it up by full name `H.A`. The anim's hierarchy is `H`.
- Hierarchies: an HLOD names its hierarchy (e.g. `UITECH_SKN` uses `UITECH_SKL`), loaded on demand from `<htree>.w3d`.
- Textures (`DDSFileClass` + `TextureLoadTaskClass::Begin_Load`): when compression is allowed (default), **DDS first**: replace the extension with `.dds`; if that is unavailable, load the name as given (normally `.tga`). Each try uses the same two directories: `Data/<Language>/Art/Textures/`, then `Art/Textures/`.
- Measured on all 8,901 W3D files: 5,639 unique texture names, 5,531 resolve to `.dds`, 52 to `.tga`, **56 are missing from the stock data** (placeholder plus warning, not a failure).

### 3.3 INI syntax [verified, `INI::readLine`, `m_seps`]

- Lines split on `\n` only; `;` starts a comment; any byte below 32 becomes a space; tabs are illegal but tolerated.
- Token separators are space, CR, LF, tab **and `=`**, so `=` is optional (`AnimationSpeedFactorRange 0.9 1.1` appears 54 times without it).
- `End` matches case-insensitively (`END` appears 148 times). `//` is not a comment.
- Nesting is schema-driven in the C++. On stock data, this rule reproduces it with **zero imbalance** across `Object/*.ini`, `Default/Object.ini`, `PlayerTemplate.ini`, `Weapon.ini`, `Locomotor.ini`, `Armor.ini` and `Upgrade.ini`. A line opens a nested block when its first token is one of `Draw`, `Behavior`, `Body`, `ClientUpdate`, `ConditionState`, `TransitionState` (with arguments), or when it is a **single token** other than `End`. Every single-token line in those files is a block opener: `DefaultConditionState`, `ArmorSet`, `WeaponSet`, `UnitSpecificSounds`, `Prerequisites`, `Turret`, `AltTurret`, `UnitSpecificFX`, decal templates, `InheritableModule`, `OverrideableByLikeKind`. Other INI files (Campaign, AIData, Credits, GameLOD) need per-type tweaks and are out of M1 scope.
- `AliasConditionState` is a **single-line field** that attaches to the *previous* state, so entry order must be preserved (fields and blocks interleaved). It appears 16,049 times.
- No `#include`, `#define`, lone CRs, tabs or high bytes in stock INI. The files are CRLF.

### 3.4 Objects, reskins, faction and general [verified]

- Load order: `Data/INI/Default/Object.ini`, then `Data/INI/Object/*.ini` sorted case-insensitively, top-level files before subdirectories (`INI::loadDirectory`). Stock: 2,103 objects (1,868 `Object`, 235 `ObjectReskin`) plus `DefaultThingTemplate`; no duplicates; no base-only INI files.
- Every new `Object` starts as a copy of `DefaultThingTemplate` (`ThingFactory::newTemplate`, `setCopiedFromDefault`). For example, the default `Side = Civilian`.
- `ObjectReskin <New> <Old>` copies `<Old>` entirely, then parses only a reskin field table (draw modules, draw module data, geometry). On the first module parsed, `clearCopiedFromDefaultEntries` removes every copied, non-inheritable module of the same interface. So **a reskin that declares any `Draw` replaces all of the parent's draw modules**; one that declares none keeps them. `ObjectReskin` must follow its parent. **There is no `ChildObject` in Zero Hour** (absent from `INI.cpp`'s type table); it is a Forge-only concept.
- Faction and general come straight from data: `Side` → `PlayerTemplate.Side` → `BaseSide` (`USA`/`China`/`GLA`). Every stock `Side` value matches a PlayerTemplate: Civilian, America, China, GLA, the 9 generals, and Boss (`BaseSide = China`). **Forge's file-name `generalMapping.ts` is not needed**; keep it only as an optional cross-check.
- `DisplayName = OBJECT:Crusader` is a CSF label in `data/english/generals.csf` (`EnglishZH.big`). The CSF format (`GameText::parseCSF`): 24-byte LE header `'CSF '`; `'LBL '` count, length, label; `'STR '` or `'STRW'` with UTF-16 bitwise-NOT text (`STRW` adds an ASCII wave name). Only the first string per label is used.

### 3.5 `W3DModelDraw` semantics [verified, `W3DModelDraw.cpp`]

- Draw types in stock objects: `W3DModelDraw` 2,317; `W3DTruckDraw` 118; `W3DTankDraw` 75; `W3DTreeDraw` 128 (fields `ModelName`/`TextureName`, no states); `W3DDefaultDraw` 150 (no model); `W3DDependencyModelDraw` 26; Overlord tank/truck/aircraft 22; `W3DTankTruckDraw` 7; `W3DSupplyDraw` 5; `W3DPoliceCarDraw` 3; `W3DLaserDraw` 25; `W3DProjectileStreamDraw` 7; tracer, rope and debris 1 each. All of the model draws share the `W3DModelDraw` condition-state parser.
- `DefaultConditionState` must be the first state and appears only once. Every later `ConditionState`/`TransitionState` **starts as a copy of the default**, with animations flagged "copied": the first `Animation`/`IdleAnimation` line in the new state clears the copied list. Hide/show entries are also copied, then updated by name or appended. `HideSubObject None` clears the list.
- Without a default, the first `ConditionState` must be `NONE` (Paladin does this). Condition lists use `NONE` for empty; `+X`/`-X` modifiers exist (`BitFlagsIO.h`).
- `AliasConditionState <flags>` adds an alternate condition set to the previous state. `TransitionState <a> <b>` keys transitions by lowercase names. `TransitionKey` and `WaitForStateToFinishIfPossible` are lowercase names.
- `Animation`/`IdleAnimation = <H.A> [distanceCovered] [timesToRepeat]` (the repeat count duplicates entries). `None` means no animation. `AnimationMode` is one of `MANUAL`, `LOOP`, `ONCE`, `LOOP_PINGPONG`, `LOOP_BACKWARDS`, `ONCE_BACKWARDS`; the default is `ONCE`. Idle anims require `ONCE`/`ONCE_BACKWARDS`. `Flags` bits include `RANDOMSTART`, `START_FRAME_FIRST`, `START_FRAME_LAST`, `MAINTAIN_FRAME_ACROSS_STATES`… `Model = NONE` means no model.
- Sub-object hide/show (`doHideShowSubObjs`): find the sub-object by full name, then by the part after `.`, case-insensitive (`RenderObjClass::Get_Sub_Object_By_Name`). Hide or show it **and every sub-object attached to a descendant bone** of its bone (`doHideShowBoneSubObjs`).
- Multiple draw modules per object are real. The Technical has `W3DTruckDraw` (truck) plus `W3DModelDraw` (gunner `UITech_SKN`, skinned) with `AttachToBoneInAnotherModule = Dum_Turret`.
- Team color: meshes whose name (after `.`) starts with `HOUSECOLOR` have their vertex material recolored; textures named `ZHC*` are palette-remapped (`W3DAssetManager::Recolor_Mesh`).

### 3.6 W3D in the stock data [verified by scanning all 8,901 W3D files]

| Chunk family | Present | Notes |
|---|---|---|
| `MESH` 0x000 | 70,571 meshes | sub-chunks used: 0x02 vertices, 0x03 normals, 0x0E influences (171 skins), 0x1F header3 (all v4.2), 0x20 triangles, 0x22 shade indices, 0x28 material info, 0x29 shaders, 0x2A/2B/2C/2D vertex materials, 0x2E/2F mapper args, 0x30–0x33 textures, 0x38 pass, 0x39/0x3A ids, 0x3B DCG vertex colors (423), 0x48 stage, 0x49 texture ids, 0x4A texcoords, 0x90 AABTree (ignore), 0x80 PS2 shaders (ignore) |
| `HIERARCHY` 0x100 | 6,479 (v4.1) | 0x101 header, 0x102 pivots, 0x103 fixups (ignore) |
| `ANIMATION` 0x200 | 4,078 (v4.1, all 30 fps) | 0x201 header, 0x202 channels, 0x203 bit (visibility) channels (1,042) |
| `COMPRESSED_ANIMATION` 0x280 | 21 files, **all timecoded (flavor 0)** | 0x281 header, 0x282 channel; **no adaptive-delta data exists in stock** |
| `HLOD` 0x700 | 6,504, all 1 LOD | 0x701 header, 0x702 LOD array (wrapper), 0x703 array header and 0x704 sub-object (data, not wrappers); no aggregate or proxy arrays |
| `BOX` 0x740 | 681 | collision/pick boxes, often referenced as HLOD sub-objects (`*.PICKBOX`); not rendered |
| `EMITTER` 0x500 | 3 files | out of scope; skipped |
| Not present | — | `AGGREGATE` 0x600, `HMODEL` 0x300, `LODMODEL`, `COLLECTION`, `NULL_OBJECT`, `SHDMESH`, prelit chunks, deform, per-face texcoords. Readers emit an `unsupported-chunk` diagnostic if one ever appears. |

- Passes per mesh: 1 (64,946) or 2 (5,625). Stages per pass: 1 (74,041) or 2 (317). Stage-0 mapping: UV, environment (2,397), linear offset (253), grid (2).
- Shader combinations, top: opaque (`ONE/ZERO`) 39,886; opaque plus alpha test 20,121; additive (`ONE/ONE`, depth write off) 5,342; alpha blend (`SRC_ALPHA/ONE_MINUS_SRC_ALPHA`) 3,626; blend plus alpha test 2,521; untextured 2,594; plus rare multiply and screen modes. Alpha test reference is `0x60` with `GREATEREQUAL` (`shader.cpp`), so glTF `alphaCutoff = 0.376`.
- Skins (`W3dVertInfStruct`) have **one bone per vertex, no weights**. Skin vertices are stored **in bone space**: the deformed position is `boneWorld × v` (`MeshGeometryClass::get_deformed_vertices`).
- Pivot local transform (`HTreeClass::Anim_Update`): `parentWorld × Base × T(animTrans) × R(animQuat)`, where `Base = T(pivot.translation) × R(pivot.rotation)`. Quaternions are stored x, y, z, w. Raw channels outside `[FirstFrame, LastFrame]` give identity (`MotionChannelClass::Get_Vector`). Pivot visibility hides only sub-objects on **that** bone (`hlod.cpp: Set_Animation_Hidden(!Get_Visibility(bone))`), not descendants.
- HLOD top LOD is index `LodCount-1` (`hlod.cpp`). Name length `W3D_NAME_LEN = 16`; HLOD sub-object names are 32 bytes. Some names contain stray tabs (`NVOVRLRD.TREADSR02\t`); keep bytes, trim only NULs.
- **Corrupt stock files:** `uisabotr_idel/jump/left/right/up.w3d` (Saboteur animations) have garbage after their first valid chunks (a chunk length larger than the file). The game cannot read them either; the importer must salvage or fail them without crashing.
- Textures: DDS are DXT1 (3,964), DXT5 (3,138) and DXT3 (9), all with mips, all multiples of 4. Model TGAs are type 2 (uncompressed truecolor) at 24 or 32 bpp, bottom-left origin. Implement RLE and greyscale TGA anyway: they are cheap and appear in other archives [unverified].
- Culling is `D3DCULL_CW`, so front faces are counter-clockwise, the same as glTF. Keep index order. The converter self-checks against the stored triangle normals (section 9).

### 3.7 Babylon 9.28 capabilities [verified in `node_modules`]

`LoadAssetContainerAsync(source, scene, { pluginExtension, rootUrl, pluginOptions })` with glTF `preprocessUrlAsync(url)`; `AnimationGroup.clone(name, targetConverter)`; `AssetContainer.instantiateModelsToScene`; `KHR_materials_unlit`, `KHR_texture_transform`, `KHR_node_visibility` and `KHR_animation_pointer` loader extensions; `Constants.ALPHA_ADD`. The exact `pluginOptions` key for glTF (`gltf`) is **[unverified]**; confirm in `sceneLoader.d.ts`.

---

## 4. Architecture overview

### 4.1 Components and data flow

```
             ┌──────────────────────── @threat-command/formats (pure, browser-safe) ────────────────────────┐
 ByteSource ─┤ big ── vfs ── ini ── csf ── w3d ── image(tga,dds,png) ── gltf(GltfBuilder → glb)   │
             └───────────────────────────────────────────────────────────────────────────────────┘
                     ▲                                   ▲
 ┌───────────────────┴──────── @threat-command/importer (only place that knows Zero Hour) ─────────────────────┐
 │ source/   planLoadOrder → openGameData(DataDirectory…) → GameData{vfs,plan}                      │
 │ ini/      objects (Default copy, ObjectReskin), playerTemplates, drawModules (state semantics)    │
 │ catalog/  units + factions (rules slice)          skin/ visualStates (hide expansion, bindings)   │
 │ convert/  w3dToGltf (model glb, anim glb), materials, textures (tga/dds → png)                    │
 │ pipeline/ importPacks (batch) · convertUnit (one unit, for the viewer)                           │
 │ node/     fs ByteSource, fs DataDirectory, zlib deflate, fs PackWriter      cli.ts → `threat-command import`  │
 └──────────────────────────────────────────┬────────────────────────────────────────────────────┘
                                            │ writes pack files (glb, png, JSON)
                                            ▼
                     @threat-command/packs: schemas (TS + JSON Schema), validators, PackSource
                                            ▲ reads pack files only
 ┌────────────────────────────── apps/viewer (Chrome) ───────────────────────────────────────────┐
 │ main thread: UI (DOM), Babylon scene, UnitView (parts, states, anims, placeholders)          │
 │ worker:      DataDirectory adapters (FSA / webkitdirectory / dev HTTP) → importer.convertUnit  │
 │              returns {path → bytes} → MemoryPackSource on main thread                        │
 └──────────────────────────────────────────────────────────────────────────────────────────────┘
```

Flow for J3: UI click → worker `convertUnit(id)` → importer resolves the draw modules → converts the needed W3D models, anims and textures → builds visual-states JSON → returns pack files → main thread validates the visual states (`@threat-command/packs`) → `UnitView` loads each part's glb through `LoadAssetContainerAsync` (texture URIs mapped to blob URLs through `preprocessUrlAsync`), applies the state, and retargets anim glbs by node name.

### 4.2 Package and file layout (every file has exactly one owner, see section 8)

```
packages/formats/src/
  index.ts                       (P0) barrel: export * from each subfolder index
  binary/  index.ts byteSource.ts reader.ts writer.ts crc32.ts adler32.ts        (A; byteSource.ts by P0)
  big/     index.ts bigReader.ts bigWriter.ts                                     (A)
  vfs/     index.ts vfs.ts path.ts                                                (A)
  ini/     index.ts tokenize.ts parse.ts syntax.ts query.ts                       (A)
  csf/     index.ts csf.ts                                                        (A)
  w3d/     index.ts chunks.ts ids.ts types.ts mesh.ts hierarchy.ts hlod.ts
           animRaw.ts animTimecoded.ts animAdaptiveDelta.ts readW3d.ts            (B)
  image/   index.ts types.ts tga.ts dds.ts dxt.ts png.ts                          (B)
  gltf/    index.ts builder.ts glb.ts math.ts                                     (B)
  testing/ index.ts (P0) bigFixture.ts (A) w3dBuilder.ts imageFixtures.ts (B)
packages/formats/tests/  binary/ big/ vfs/ ini/ csf/ (A)   w3d/ image/ gltf/ (B)

packages/packs/                  (new package @threat-command/packs)
  package.json tsconfig.json     (P0)
  src/index.ts schema.ts         (P0, contract)
  src/validate.ts packSource.ts json.ts                                           (C)
  schemas/*.schema.json                                                           (C)
  tests/                                                                          (C)

packages/importer/src/
  index.ts contracts.ts          (P0) browser barrel + shared contract types
  diagnostics.ts                 (P0)
  source/  loadOrder.ts openGameData.ts assetPaths.ts                             (A)
  ini/     objects.ts playerTemplates.ts drawModules.ts conditions.ts             (A)
  catalog/ buildUnits.ts                                                          (A)
  skin/    visualStates.ts bindings.ts                                            (A)
  convert/ w3dModel.ts w3dAnimation.ts materials.ts skinning.ts textures.ts placeholder.ts (B)
  pipeline/ importPacks.ts convertUnit.ts packWriter.ts                           (A, phase 2)
  node/    index.ts fsByteSource.ts fsDirectory.ts zlibDeflate.ts fsPackWriter.ts (A)
  cli.ts                                                                          (A, phase 2)
packages/importer/tests/ source/ ini/ catalog/ skin/ pipeline/ (A)  convert/ (B)
packages/importer/tests/realdata/ env.ts (P0) vfs.real ini.real import.real (A) models.real (B)

apps/viewer/
  index.html vite.config.ts      (C)
  src/main.ts ui/*.ts styles.css (C)
  src/data/ fsaDirectory.ts fileListDirectory.ts httpDirectory.ts httpByteSource.ts (C)
  src/worker/ protocol.ts importWorker.ts client.ts                               (C)
  src/render/ scene.ts unitView.ts retarget.ts materials.ts placeholder.ts        (C)
  src/dev/ stubPack.ts testHooks.ts devDataPlugin.ts                              (C)
  tests/                                                                          (C)
scripts/assert-test-count.mjs    (P0)
```

`P0` = phase-0 contracts commit. `@threat-command/importer` gets an `exports` map: `"."` → `./src/index.ts` (browser-safe) and `"./node"` → `./src/node/index.ts`. `@threat-command/formats` adds `"./testing"` → `./src/testing/index.ts`.

### 4.3 Cross-package interfaces (phase-0 contract; exact)

```ts
// ── @threat-command/formats/binary/byteSource.ts ───────────────────────────────────────────
export interface ByteSource {
  readonly size: number;
  /** Resolves exactly `length` bytes or rejects (RangeError) if out of bounds. */
  read(offset: number, length: number): Promise<Uint8Array>;
}
export function memorySource(bytes: Uint8Array): ByteSource;
export interface BlobLike { readonly size: number; slice(start: number, end: number): { arrayBuffer(): Promise<ArrayBuffer> } }
export function blobSource(blob: BlobLike): ByteSource;           // File, Blob, FileSystemFileHandle.getFile()

// ── @threat-command/formats/big ─────────────────────────────────────────────────────────────
export interface BigEntry { readonly path: string; /* '/' separators, original case */ readonly key: string; /* normalizeVfsPath(path) */ readonly offset: number; readonly size: number }
export interface BigIndex { readonly signature: 'BIGF' | 'BIG4'; readonly entries: readonly BigEntry[] }
export class BigFormatError extends Error {}
export function readBigIndex(src: ByteSource): Promise<BigIndex>;            // reads header + table only
export function readBigEntry(src: ByteSource, entry: BigEntry): Promise<Uint8Array>;
export function writeBig(files: ReadonlyArray<{ path: string; data: Uint8Array | string }>, opts?: { signature?: 'BIGF' | 'BIG4' }): Uint8Array;

// ── @threat-command/formats/vfs ─────────────────────────────────────────────────────────────
export function normalizeVfsPath(p: string): string;   // lowercase, '\\'→'/', collapse '//', strip leading './' and '/'
export interface VfsArchive { readonly name: string; readonly source: ByteSource }
export interface VfsFile { readonly key: string; readonly path: string; readonly archive: string; readonly size: number }
export interface Vfs {
  readonly archives: readonly string[];                   // priority order, index 0 wins
  get(path: string): VfsFile | undefined;
  read(path: string): Promise<Uint8Array>;                // rejects VfsNotFoundError
  list(prefix: string): readonly VfsFile[];               // keys starting with normalized prefix, sorted by key
  shadowedBy(path: string): readonly string[];            // lower-priority archives that also contain it
}
export class VfsNotFoundError extends Error { readonly path: string }
export function buildVfs(archives: readonly VfsArchive[]): Promise<Vfs>;   // first archive wins per key

// ── @threat-command/formats/ini ─────────────────────────────────────────────────────────────
export interface IniField { readonly kind: 'field'; readonly key: string; readonly values: readonly string[]; readonly line: number }
export interface IniBlock { readonly kind: 'block'; readonly type: string; readonly args: readonly string[]; readonly line: number; readonly endLine: number; readonly entries: readonly IniEntry[] }
export type IniEntry = IniField | IniBlock;
export interface IniDiagnostic { readonly file: string; readonly line: number; readonly severity: 'error' | 'warning'; readonly code: string; readonly message: string }
export interface IniDocument { readonly file: string; readonly blocks: readonly IniBlock[]; readonly diagnostics: readonly IniDiagnostic[] }
export interface IniSyntax { readonly topLevelTypes: ReadonlySet<string>; readonly openersWithArgs: ReadonlySet<string>; readonly singleTokenFields: ReadonlySet<string> } // all lowercase
export const ZERO_HOUR_INI_SYNTAX: IniSyntax;
export function decodeIniText(bytes: Uint8Array): string;            // latin1, lossless
export function tokenizeIniLine(raw: string): string[];
export function parseIni(text: string, file: string, syntax?: IniSyntax): IniDocument;
export function fields(block: IniBlock, key: string): IniField[];    // case-insensitive key match, document order
export function field(block: IniBlock, key: string): IniField | undefined;   // last occurrence wins
export function blocks(block: IniBlock, type: string): IniBlock[];

// ── @threat-command/formats/csf ─────────────────────────────────────────────────────────────
export interface CsfTable { readonly language: number; get(label: string): string | undefined; readonly size: number }
export function parseCsf(bytes: Uint8Array): CsfTable;              // case-insensitive labels

// ── @threat-command/formats/w3d (types.ts) ──────────────────────────────────────────────────
export type Vec3 = readonly [number, number, number];
export type Quat = readonly [number, number, number, number];        // x y z w
export type Rgb8 = readonly [number, number, number];
export interface W3dDiagnostic { readonly severity: 'error' | 'warning' | 'info'; readonly code: string; readonly message: string; readonly offset?: number }
export interface W3dShader { depthCompare: number; depthMask: number; destBlend: number; priGradient: number; secGradient: number; srcBlend: number; texturing: number; detailColorFunc: number; detailAlphaFunc: number; alphaTest: number; postDetailColorFunc: number; postDetailAlphaFunc: number }
export interface W3dVertexMaterial { name: string; attributes: number; ambient: Rgb8; diffuse: Rgb8; specular: Rgb8; emissive: Rgb8; shininess: number; opacity: number; translucency: number; mapperArgs0: string; mapperArgs1: string }
export interface W3dTextureRef { name: string; info?: { attributes: number; animType: number; frameCount: number; frameRate: number } }
export interface W3dStage { textureIds: Uint32Array /* length 1 or triCount */; texcoords?: Float32Array /* 2 per vertex */ }
export interface W3dPass { vertexMaterialIds: Uint32Array /* 1 or vertexCount */; shaderIds: Uint32Array /* 1 or triCount */; dcg?: Uint8Array /* RGBA per vertex */; stages: W3dStage[] }
export interface W3dMesh {
  name: string; container: string; fullName: string;                 // fullName = container ? `${container}.${name}` : name
  attributes: number; geometryType: number; isSkin: boolean; isHidden: boolean; isTwoSided: boolean; sortLevel: number;
  positions: Float32Array; normals: Float32Array;                    // 3 per vertex; bone space for skins
  indices: Uint32Array; triangleNormals: Float32Array;               // 3 per triangle
  vertexBones?: Uint16Array;                                         // skins only
  vertexMaterials: W3dVertexMaterial[]; shaders: W3dShader[]; textures: W3dTextureRef[]; passes: W3dPass[];
  boundsMin: Vec3; boundsMax: Vec3;
}
export interface W3dPivot { name: string; parent: number /* -1 = none */; translation: Vec3; rotation: Quat; eulerAngles: Vec3 }
export interface W3dHierarchy { name: string; pivots: W3dPivot[]; center: Vec3 }
export interface W3dHlodSubObject { boneIndex: number; name: string }
export interface W3dHlod { name: string; hierarchyName: string; lods: { maxScreenSize: number; subObjects: W3dHlodSubObject[] }[] }
export interface W3dBox { name: string; attributes: number; center: Vec3; extent: Vec3 }
/** Dense, decoded at read time with EA semantics; frames 0..numFrames-1. */
export interface W3dTrack { pivot: number; kind: 'translation' | 'rotation'; values: Float32Array /* 3 or 4 per frame */; defined: Uint8Array /* per frame: 1 if any channel covered it */ }
export interface W3dVisibilityTrack { pivot: number; visible: Uint8Array /* per frame */ }
export interface W3dAnimation { name: string; hierarchyName: string; fullName: string; numFrames: number; frameRate: number; encoding: 'raw' | 'timecoded' | 'adaptiveDelta'; tracks: W3dTrack[]; visibility: W3dVisibilityTrack[] }
export interface W3dFile { fileName: string; meshes: W3dMesh[]; hierarchies: W3dHierarchy[]; animations: W3dAnimation[]; hlods: W3dHlod[]; boxes: W3dBox[]; diagnostics: W3dDiagnostic[]; truncatedAt?: number }
export function readW3d(bytes: Uint8Array, fileName: string): W3dFile;   // never throws on bad data; reports diagnostics

// ── @threat-command/formats/image ───────────────────────────────────────────────────────────
export interface RgbaImage { readonly width: number; readonly height: number; readonly data: Uint8Array /* RGBA8, row 0 = top */ }
export function decodeTga(bytes: Uint8Array): RgbaImage;
export function decodeDds(bytes: Uint8Array): RgbaImage;              // mip 0; DXT1/3/5 + uncompressed masks
export type Deflate = (zlibInput: Uint8Array) => Uint8Array;          // must return a zlib stream (RFC 1950)
export function zlibStored(data: Uint8Array): Uint8Array;             // deterministic, no compression
export function encodePng(img: RgbaImage, opts?: { deflate?: Deflate; dropOpaqueAlpha?: boolean /* default true */ }): Uint8Array;

// ── @threat-command/formats/gltf ────────────────────────────────────────────────────────────
export type AccessorType = 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4';
export class GltfBuilder {
  constructor(opts: { generator: string });
  accessor(data: Float32Array | Uint32Array | Uint16Array | Uint8Array, type: AccessorType, opts?: { normalized?: boolean; target?: 'vertex' | 'index'; minMax?: boolean }): number;
  node(n: GltfNode): number;  addChild(parent: number, child: number): void;  scene(roots: number[], name?: string): number;
  mesh(m: GltfMesh): number;  material(m: GltfMaterial): number;  skin(s: { joints: number[]; inverseBindMatrices: number; skeleton?: number; name?: string }): number;
  imageUri(uri: string, mimeType: 'image/png'): number;  imageBytes(bytes: Uint8Array, mimeType: 'image/png'): number;
  sampler(s: { magFilter?: number; minFilter?: number; wrapS?: number; wrapT?: number }): number;  texture(t: { source: number; sampler?: number }): number;
  animation(a: { name: string; channels: GltfAnimChannel[]; samplers: GltfAnimSampler[] }): number;
  useExtension(name: string, required?: boolean): void;
  toGlb(): Uint8Array;                                               // deterministic: fixed key order, 4-byte alignment, float32 rounding
}
// GltfNode/GltfMesh/GltfMaterial etc. are plain glTF 2.0 JSON shapes (subset); `extras` allowed.
```

```ts
// ── @threat-command/importer/contracts.ts (phase 0) ─────────────────────────────────────────
import type { ByteSource, Vfs, W3dFile, W3dHierarchy } from '@threat-command/formats';
export interface Diagnostic { severity: 'error' | 'warning' | 'info'; code: string; message: string; file?: string; line?: number }
export interface DataDirectory {
  readonly name: string;
  list(): Promise<ReadonlyArray<{ name: string; kind: 'file' | 'directory'; size?: number }>>;
  openFile(name: string): Promise<ByteSource>;
  openDirectory(name: string): Promise<DataDirectory>;
}
export type ImportProfile = 'stock' | 'installed';
export interface LoadPlanEntry { file: string; dir: 'zh' | 'base'; sortName: string; substitutedFor?: string }
export interface LoadPlan { archives: LoadPlanEntry[] /* priority order */; excluded: { file: string; dir: 'zh' | 'base'; reason: string }[] }
export interface OpenOptions { profile: ImportProfile; language?: string /* 'English' */; explicitArchives?: string[] /* overrides profile; names in priority order, 'base:' prefix for base dir */ }
export interface GameData { vfs: Vfs; plan: LoadPlan; language: string }
export function planLoadOrder(zhFiles: readonly string[], baseFiles: readonly string[], opts: OpenOptions): LoadPlan;
export function openGameData(zh: DataDirectory, base: DataDirectory | null, opts: OpenOptions): Promise<GameData>;

// produced by convert/ (WP-B), consumed by skin/visualStates (WP-A) and pipeline
export interface ModelSubObject { name: string /* part after '.' */; fullName: string; node: string /* glTF node name */; bone: number; kind: 'mesh' | 'skin' | 'box'; hiddenByDefault: boolean }
export interface ModelInfo { key: string /* lowercase model name */; asset: string /* 'models/<key>.glb' */; hierarchy: string | null; bones: { name: string; node: string; parent: number }[]; subObjects: ModelSubObject[] }
export interface ConvertedModel { info: ModelInfo; glb: Uint8Array; textureNames: string[] /* as referenced in W3D */; diagnostics: Diagnostic[] }
export interface ConvertedAnimation { asset: string /* 'anims/<filestem>.glb' */; clip: string /* lowercase 'h.a' */; hierarchy: string; frames: number; fps: number; glb: Uint8Array; diagnostics: Diagnostic[] }
export interface HierarchyLookup { (name: string): W3dHierarchy | undefined }
export interface ConvertOptions { textureUri: (textureName: string) => string /* e.g. '../textures/avleopard.png' */; generator: string }
export function convertW3dFile(file: W3dFile, hierarchies: HierarchyLookup, opts: ConvertOptions): { models: ConvertedModel[]; animations: ConvertedAnimation[]; diagnostics: Diagnostic[] };
export interface ConvertedTexture { key: string; asset: string /* 'textures/<key>.png' */; png: Uint8Array; width: number; height: number; source: string /* vfs path */ }
export function convertTexture(name: string, vfsPath: string, bytes: Uint8Array, deflate?: Deflate): ConvertedTexture;
export function missingTexturePng(): Uint8Array;                     // 8x8 magenta/black checker, deterministic
```

```ts
// ── @threat-command/packs/schema.ts (phase 0; the boundary) ─────────────────────────────────
export interface PackManifestV0 { schema: 'gen.pack/0'; id: string; kind: 'ruleset' | 'skin' | 'overlay' | 'unit'; version: string; dependencies: { id: string; version: string }[]; generator: { name: string; version: string } }
export interface UnitsFileV0 { schema: 'gen.units/0'; factions: FactionV0[]; units: UnitV0[] }               // zh-rules/units.json
export interface FactionV0 { id: string /* 'zh.FactionAmericaLaserGeneral' */; label: string | null; faction: string /* 'usa' */; isBase: boolean; playable: boolean }
export interface UnitV0 { id: string /* 'zh.AmericaTankCrusader' */; label: string | null; faction: string; general: string /* FactionV0.id */; category: string /* 'vehicle' … */; kinds: string[]; variations: string[] }
export interface SkinBindingsV0 { schema: 'gen.skin-bindings/0'; bindings: Record<string /* ruleset id */, { visualStates: string /* pack path */ }> }
export type AnimationModeV0 = 'manual' | 'loop' | 'once' | 'pingPong' | 'loopBackwards' | 'onceBackwards';
export interface AnimRefV0 { asset: string | null; clip: string; idle: boolean; distanceCovered: number }
export interface TurretV0 { slot: 'main' | 'alt'; yawNode: string | null; pitchNode: string | null; artYawDeg: number; artPitchDeg: number }
export interface VisualStateV0 {
  conditions: string[][];             // OR of AND-sets, engine condition names ('reallyDamaged'); [[]] = default/none
  model: string | null;               // pack path, e.g. 'models/avleopard.glb'; null = no model
  animations: AnimRefV0[]; animationMode: AnimationModeV0; animationFlags: string[]; speedRange: [number, number];
  hiddenNodes: string[];              // final hidden sub-object node names for this state (sorted)
  transitionKey: string | null; finishKey: string | null; turrets: TurretV0[];
}
export interface VisualTransitionV0 extends Omit<VisualStateV0, 'conditions' | 'transitionKey' | 'finishKey'> { fromKey: string; toKey: string }
export interface VisualPartV0 {
  key: string;                        // source module tag, opaque
  renderer: 'model' | 'tree' | 'none' | 'unsupported'; note?: string;
  attachTo: { part: string; bone: string } | null; teamColor: boolean;
  ignoreConditions: string[]; defaultState: number; states: VisualStateV0[]; transitions: VisualTransitionV0[];
}
export interface VisualStatesV0 { schema: 'gen.visual-states/0'; id: string; parts: VisualPartV0[]; warnings: string[] }
export interface ImportReportV0 {
  schema: 'gen.import-report/0'; generator: { name: string; version: string }; profile: string;
  archives: { file: string; dir: string; entries: number }[]; excluded: { file: string; reason: string }[];
  totals: Record<string, number>;     // e.g. modelFiles, modelFailed, animFiles, texturesMissing …
  files: { path: string; archive: string; kind: 'model' | 'animation' | 'hierarchy' | 'texture' | 'emitter' | 'box' | 'other'; status: 'ok' | 'partial' | 'failed' | 'skipped'; outputs: string[]; diagnostics: { severity: string; code: string; message: string }[] }[];
  objects: { id: string; status: 'ok' | 'partial' | 'failed'; diagnostics: { severity: string; code: string; message: string }[] }[];
}
export interface PackSource { read(path: string): Promise<Uint8Array>; has(path: string): Promise<boolean> }
```

Viewer to worker protocol (`apps/viewer/src/worker/protocol.ts`, owned by C):

```ts
type ToWorker =
  | { t: 'open'; reqId: number; zh: DirectoryInput; base: DirectoryInput | null; profile: 'stock' | 'installed' }
  | { t: 'units'; reqId: number }
  | { t: 'convertUnit'; reqId: number; id: string };
type DirectoryInput = { kind: 'fsa'; handle: FileSystemDirectoryHandle } | { kind: 'files'; files: File[]; root: string } | { kind: 'http'; baseUrl: string };
type FromWorker =
  | { t: 'opened'; reqId: number; plan: LoadPlan }
  | { t: 'units'; reqId: number; units: UnitsFileV0; bindings: SkinBindingsV0 }
  | { t: 'unit'; reqId: number; id: string; files: [string, ArrayBuffer][]; diagnostics: Diagnostic[] }   // ArrayBuffers transferred
  | { t: 'progress'; reqId: number; phase: string; done: number; total: number }
  | { t: 'error'; reqId: number; message: string };
```

### 4.4 Why not port Forge's `rawParser.ts` [verified]

`rawParser.ts` treats `Draw` as a generic sub-block (`SUB_BLOCK_STARTERS`), never sets `currentBehavior` for it, and inside nested non-behavior blocks keeps only `Armor`, `Weapon` and `Locomotor` keys. Every `Model`, `Animation`, `HideSubObject` and `AliasConditionState` line is dropped. It also requires `=` (`kvMatch`) and depends on `@cc-zh/core` types. `inheritanceResolver.ts` merges duplicate definitions and `ChildObject` chains, neither of which Zero Hour has. The architecture asks for a **lossless** INI source, so M1 writes a new tree parser (about 250 lines) and implements ZH's real inheritance (`DefaultThingTemplate` and `ObjectReskin`). `bigArchive.ts`/`bigWriter.ts` are ported (rewritten on `ByteSource`/`DataView`), together with Forge's round-trip test. `weaponRegistry`/`locomotorRegistry` are not needed for M1 and move to M2. **Forge is not modified.**

---

## 5. Data and integrations

### 5.1 Load order (`importer/source/loadOrder.ts`)

1. List top-level `*.big` in the ZH dir (case-insensitive extension) and in the base dir.
2. **Profile `stock`:** drop names whose first character is `!` or a digit (reason `mod-prefix`). If `<X>.big.stock.bak` exists, use it **in place of** `<X>.big`, sorting by the name `<X>.big` (`substitutedFor`). Other `*.bak` files are ignored.
3. **Profile `installed`:** every `*.big` as the game would load it.
4. `explicitArchives` replaces steps 2–3: the list as given is the priority order, and unknown names are an error.
5. Sort each pass with an ASCII case-insensitive compare (`compareNoCase`: lowercase both, then byte compare). ZH pass first, base pass second. Index 0 wins.
6. The base dir defaults to a ZH subdirectory containing `W3D.big` (case-insensitive). solar.io's install has `ZH_Generals/`. If none is found, the plan has a warning and the viewer offers a second picker.

Expected stock plan for solar.io's install (order): `AudioEnglishZH, AudioZH, EnglishZH, gensecZH, INIZH(.stock.bak), MapsZH, Music, MusicZH, PatchData, PatchINI, PatchZH, ShadersZH, SpeechEnglishZH, SpeechZH, TerrainZH, TexturesZH, W3DEnglishZH, W3DZH, WindowZH`, then base `Audio, AudioEnglish, English, gensec, INI, maps, Music, Patch, shaders, Speech, SpeechEnglish, Terrain, Textures, W3D, Window` [verified listing]. The importer opens every planned archive's header (cheap), because audio archives are tiny headers too.

### 5.2 INI slice (`importer/ini/*`)

- `objects.ts`: parse `Default/Object.ini` and `Object/*.ini` in INI order. Build `ThingSource { name; isReskin; parent?: string; block: IniBlock; file; line }`. Resolve:
  - `fieldsOf(object)` = the `DefaultThingTemplate` fields overlaid by the object's own fields (last occurrence wins). For a reskin: the parent's resolved fields, then the reskin's own.
  - `drawModules(object)` = own `Draw` blocks in order. For a reskin with zero own `Draw`, the parent's resolved draws; otherwise only its own. `DefaultThingTemplate` draws (none in stock) are cleared on the first own `Draw`, per the same rule.
  - Diagnostics: reskin parent missing or defined later (`reskin-order`), duplicate object (`duplicate-object`).
- `playerTemplates.ts`: `PlayerTemplate` blocks → `{ id: name, side, baseSide, playable, displayNameLabel }`. Map `BaseSide` `USA`→`usa`, `China`→`china`, `GLA`→`gla`; missing BaseSide → lowercase `side` (`civilian`, `observer`).
- `conditions.ts`: `toEngineCondition('WEAPONSET_PLAYER_UPGRADE') = 'weaponsetPlayerUpgrade'` (lower camel of the snake case). Parse a condition list with `NONE`, `+X`, `-X`. Unknown names (not in the `ModelConditionFlags::s_bitNameList` table copied into the importer) → warning, kept.
- `drawModules.ts`: `parseDrawModule(block): DrawModuleData` implements section 3.5 exactly:

```ts
export interface DrawStateData { conditions: string[][]; model: string | null; animations: { name: string; idle: boolean; distanceCovered: number }[];
  mode: AnimationModeV0; flags: string[]; speedRange: [number, number]; hideShow: { name: string; hide: boolean }[];
  transitionKey: string | null; finishKey: string | null; turrets: TurretSource[]; line: number }
export interface DrawModuleData { type: string; tag: string; renderer: 'model' | 'tree' | 'none' | 'unsupported';
  states: DrawStateData[]; transitions: (DrawStateData & { from: string; to: string })[]; defaultIndex: number;
  ignoreConditions: string[]; attachToBoneInAnotherModule: string | null; okToChangeModelColor: boolean;
  treeModel?: string; diagnostics: Diagnostic[] }
```

  Renderer mapping: the `W3DModelDraw` family (ModelDraw, TankDraw, TruckDraw, TankTruckDraw, Overlord×3, PoliceCar, Supply, DependencyModel, ScienceModel) → `model`. `W3DTreeDraw` → `tree` (one state whose model is `ModelName`). `W3DDefaultDraw` → `none`. Laser, rope, tracer, projectile stream and debris → `unsupported`.
- CSF labels: `label = csf.get(displayName)`; `null` if missing (warning).

### 5.3 Rules slice (`catalog/buildUnits.ts`) → `packs/zh-rules/units.json`

- One `UnitV0` per object with at least one draw module (excluding `DefaultThingTemplate`). `id = 'zh.' + name`. `faction`/`general` via `Side` → PlayerTemplate. `category` from `EditorSorting` (`VEHICLE`→`vehicle`, `INFANTRY`→`infantry`, `STRUCTURE`→`structure`, `SYSTEM`→`system`, `SHRUBBERY`→`shrubbery`, `MISC_MAN_MADE`/`MISC_NATURAL`→`misc`, `DEBRIS`→`debris`, `NONE`/unknown→`other`). If `KindOf` contains `AIRCRAFT`, override to `aircraft`. `kinds` = KindOf converted with the same camel rule. `variations` = `BuildVariations` → ids.
- `factions` = all PlayerTemplates. `isBase` = template side equals its BaseSide's base template side (`America`, `China`, `GLA`).
- This is the M2 rules slice; M2 extends the same file and schema.

### 5.4 Visual states (`skin/visualStates.ts`) → `packs/zh-skin/visual-states/<id>.json`

Input: `DrawModuleData[]`, a `ModelInfo` lookup by model key, and an anim-clip index (`clip → asset`). Per part:

- `model`: `models/<lowercase model>.glb` if the model resolves in the VFS, else `null` plus a warning `missing-model:<name>`.
- `animations`: `{ asset: 'anims/<lowercase text after first dot>.glb', clip: lowercase full name }`; `asset: null` plus a warning if unresolved.
- `hiddenNodes`: start from `subObjects.filter(hiddenByDefault)`, then apply the state's `hideShow` entries in order. Each entry matches a sub-object by `fullName`, then by `name` (case-insensitive), then expands to every sub-object whose bone is a descendant of the matched sub-object's bone (EA loop: walk parents until bone 0). Unknown names → warning `missing-subobject`. Box sub-objects are always hidden. Output sorted.
- `attachTo`: `{ part: <tag of the other model part>, bone: <name> }` for `AttachToBoneInAnotherModule`. The importer resolves which part owns that bone (first other part whose default model has the bone).
- `teamColor` = `OkToChangeModelColor`.
- Bindings: `zh-skin/bindings.json` maps every unit id to its visual-states path.

### 5.5 W3D → glTF (`importer/convert/*`)

**Coordinates.** glTF is Y-up; W3D is Z-up right-handed. Every glb has one root node named after the model or clip, with rotation `[-0.70710678, 0, 0, 0.70710678]` (−90° about X). W3D units are kept (1 unit = 1 glTF metre nominally). All data below the root stays in W3D space.

**Model glb** (one per model-bearing W3D file, `models/<lowercase file stem>.glb`):

```
<ROOT name=model key, Z-up→Y-up rotation>
 ├─ <pivot 0 name> ─ <pivot 1> … (hierarchy, TRS = pivot translation/rotation; duplicate names get '#<index>')
 │    └─ "<pivot>|meshes"          (only for pivots with rigid sub-objects; identity; target of visibility anims)
 │         └─ "<CONTAINER.MESH>"   rigid mesh node, vertices as stored (bone space)
 └─ "<CONTAINER.SKIN>"             skinned mesh node (direct child of ROOT), skin = all pivots
```

- Source of truth for the mesh list: the HLOD top LOD (`lods[LodCount-1]`). Sub-objects naming a `BOX` → no node, `kind: 'box'`. Names not found among meshes or boxes → diagnostic `missing-subobject-mesh` (warning). Files without an HLOD: every mesh becomes a root-level rigid node (warning `no-hlod`). The hierarchy comes from the same file or from `HierarchyLookup(hlod.hierarchyName)`. If it is missing → **failed** (`missing-hierarchy`), unless every sub-object uses bone 0, in which case convert rigidly under ROOT with a warning.
- **Primitives.** Split each mesh's triangles by `(pass0 shaderId, pass0 vertexMaterialId of the triangle's first vertex, pass0 stage0 textureId)`, in first-seen order. Shared vertex accessors: POSITION (min/max), NORMAL, TEXCOORD_0 (pass0 stage0, copied **without** a V flip: Direct3D and glTF both put UV (0,0) at the image's first, top-left pixel, and the PNGs are written top-down [unverified against the Westwood exporter; confirm with an asymmetric texture, e.g. Crusader markings, and keep a one-line flag in `materials.ts`]), COLOR_0 (DCG, normalized u8) when present. Indices are u16 if `vertexCount ≤ 65535`, else u32.
- **Second pass.** If pass 1's shader is not opaque and stage-0 mapping is UV or linear offset, emit an extra primitive per group with the pass-1 material (`extras.gen.pass = 1`). Environment or other texgen mappings → skip that pass, info diagnostic `pass-skipped:<mapping>`. Stage 1 (detail texture) → ignored with info diagnostic `stage1-ignored`.
- **Skinning.** `bindWorld[i] = bindWorld[parent] × T(t_i) × R(q_i)`. Skin positions → `bindWorld[bone] × v`, normals → rotation part. `JOINTS_0` = u16 `[bone,0,0,0]`, `WEIGHTS_0` = float `[1,0,0,0]`. `skin.joints` = all pivot nodes in pivot order; `inverseBindMatrices[i] = inverse(bindWorld[i])` (float32 MAT4, column-major); `skeleton` = pivot 0 node.
- **Materials** (`materials.ts`), from shader `s`, vertex material `vm`, texture `t`:

| W3D | glTF |
|---|---|
| `texturing=1` and texture resolves | `pbrMetallicRoughness.baseColorTexture` → texture with sampler (REPEAT unless texture info clamp flags; LINEAR_MIPMAP_LINEAR) |
| `vm.diffuse`, `vm.opacity` | `baseColorFactor = [d/255…, opacity]` |
| `vm.emissive` | `emissiveFactor` |
| always | `metallicFactor 0`, `roughnessFactor 1` |
| `priGradient = 0` (decal) | `KHR_materials_unlit` |
| `src ONE, dst ZERO`, no alpha test | `alphaMode OPAQUE` |
| `alphaTest = 1`, src ONE/ZERO | `MASK`, `alphaCutoff 0.376` |
| `src SRC_ALPHA, dst ONE_MINUS_SRC_ALPHA` (± alpha test) | `BLEND` |
| `src ONE, dst ONE` | `BLEND`, `extras.gen.blend = 'add'` |
| `src ZERO, dst SRC_COLOR` | `BLEND`, `extras.gen.blend = 'multiply'` |
| `src ONE, dst ONE_MINUS_SRC_COLOR` | `BLEND`, `extras.gen.blend = 'screen'` |
| `depthMask = 0` | `extras.gen.depthWrite = false` |
| mesh `TWO_SIDED` | `doubleSided true` |
| mesh name (after `.`) starts `HOUSECOLOR` | `extras.gen.teamColor = 'mesh'` |
| texture name starts `ZHC` | `extras.gen.teamColor = 'texture'` |
| stage-0 mapping linear offset, `UPerSec/VPerSec` in mapper args | `extras.gen.uvScroll = [u, v]` |

  `extras.gen` uses engine names only; raw W3D values go to provenance, not glTF. Materials are deduplicated by their full glTF JSON (stable stringify) in first-seen order.
- **Textures.** The URI is `opts.textureUri(name)` → `../textures/<lowercase stem>.png`. Missing → `../textures/__missing.png` (written once by the pipeline).
- **Node extras.** Mesh nodes carry `extras.gen = { subObject: name, bone, hiddenByDefault }` for debugging and standalone viewing.
- **Self-check.** For rigid and skinned meshes, count triangles whose `cross(v1-v0, v2-v0)` points against the stored triangle normal. Report the fraction (`winding-mismatch` warning if over 5%) [design check; threshold unverified].

**Animation glb** (one per animation chunk, `anims/<lowercase file stem>.glb`; one file with two anims → both clips in the same glb):

```
<ROOT name=clip, Z-up→Y-up> ─ pivot nodes with rest TRS (same names as the model) ─ "<pivot>|meshes" (only pivots with a visibility track)
animations[0].name = lowercase "<hierarchy>.<anim>"
```

- Hierarchy from `HierarchyLookup(anim.hierarchyName)`; missing → failed (`missing-hierarchy`).
- For animated pivot `i` with base `(pt, pr)` and per-frame `(at, aq)`: translation key = `pt + rotate(pr, at)`, rotation key = `normalize(pr ⊗ aq)`. Only tracks present in the W3D are emitted. A track equal to the rest pose at every frame (float32 compare) is dropped.
- Keys at every integer frame, `time = frame / frameRate` (float32), sampler `LINEAR`.
- Visibility track → `scale` channel on `"<pivot>|meshes"`, `STEP`, `[1,1,1]` visible / `[0,0,0]` hidden. This keeps W3D's per-bone, non-hierarchical semantics without extensions.
- Decoding semantics (`formats/w3d/anim*.ts`):
  - **Raw**: per channel `FirstFrame..LastFrame`; frames outside give identity (0 translation, identity quaternion) per `MotionChannelClass::Get_Vector`. Euler channels (`XR`/`YR`/`ZR`) → diagnostic `euler-channel-ignored` (count them on real data).
  - **Timecoded**: entries `(timecode u32, vector)`; MSB = binary-movement flag (step to next key). Evaluate at integer frames by the `TimeCodedMotionChannelClass::Get_Vector` rules in `motchan.cpp` (find surrounding keys, lerp or slerp unless the binary flag is set). Timecoded bit channels: MSB = visible.
  - **Adaptive delta**: implement per `AdaptiveDeltaMotionChannelClass` and the `filtertable` in `motchan.cpp` (the table is generated at runtime by formula there; port the formula, do not hand-copy numbers). **No stock file uses it**, so test vectors are hand-derived from the source (section 7) and the real-data check is "no stock file reaches this path".

### 5.6 Textures (`convert/textures.ts`)

- Resolve with the section 3.2 order, through `assetPaths.resolveTexture(vfs, name, language)` (WP-A) returning `{ vfsPath, kind }`.
- DDS: DXT1 (with 1-bit alpha when `c0 ≤ c1`), DXT3, DXT5; uncompressed 32/24/16-bit with bit masks; mip 0 only. Cube maps or volume textures → error.
- TGA: types 1/2/3/9/10/11, 8/16/24/32 bpp, origin bit 5 honoured, output top-left.
- PNG: RGB when every alpha is 255, else RGBA; filter 0 on every row (deterministic, simple); zlib via the injected `Deflate`. The CLI injects `node:zlib.deflateSync(level 9)`. The browser uses `zlibStored` (no compression: fast, deterministic, transient memory).

### 5.7 Pack layout (CLI output and the viewer's in-memory pack)

```
packs/zh-rules/pack.json   units.json   provenance.json
packs/zh-skin/pack.json    bindings.json   visual-states/<id>.json
              models/<key>.glb   anims/<filestem>.glb   textures/<key>.png  textures/__missing.png
              provenance.json   (asset path → { archive, vfsPath }; visual states → { file, line })
packs/import-report.json
```

All JSON is written by `@threat-command/packs/json.ts` `stableJson(value)`: object keys in schema order (constructed in fixed order); record-like maps sorted by key; arrays in deterministic order; 2-space indent; trailing newline. Numbers use ECMAScript `Number#toString` (fully specified, so engine-independent), from float32-rounded values where they came from float32.

### 5.8 Viewer

- **Data access.**
  - `fsaDirectory.ts`: `window.showDirectoryPicker({ mode: 'read' })` → `DataDirectory` over `FileSystemDirectoryHandle` (`entries()`, `getFile()` → `blobSource`).
  - `fileListDirectory.ts`: `<input type=file webkitdirectory>` → `DataDirectory` over `File[]` using `webkitRelativePath`.
  - `httpDirectory.ts` + `httpByteSource.ts`: dev-only, over the Vite plugin (below), using HTTP Range requests.
  - Directory handles and `File` objects are structured-cloned into the worker; the worker builds the VFS.
- **Dev data plugin** (`src/dev/devDataPlugin.ts`, registered in `vite.config.ts` only for `serve`). When `GEN_ZH_DATA` is set (and optionally `GEN_GENERALS_DATA`), it serves `GET /__gen/data/{zh|base}/<name>` read-only, supports `Range`, returns `GET /__gen/data/{zh|base}/` as a JSON listing, rejects `..` and absolute paths, and only answers on the 127.0.0.1 server already configured. **Purpose: automated browser QA against real data without a native picker.** It is never in `vite build` output.
- **Worker** (`importWorker.ts`): holds `GameData`, the parsed INI catalog and a conversion cache (models, anims and textures already produced). `convertUnit` returns only files not yet sent. Progress messages go out per phase.
- **UnitView** (`render/unitView.ts`):
  - Per part: load the glb for the selected state's model into an `AssetContainer` (cached per asset), with `pluginOptions.gltf.preprocessUrlAsync` mapping `../textures/x.png` to blob URLs from the pack. Instantiate, set `extras.gen` material flags (`blend` → `alphaMode`; `depthWrite` → `disableDepthWrite`), and apply `hiddenNodes` by enabling or disabling the named nodes inside the part's root.
  - Attach parts with `attachTo` by parenting the part root to the named bone TransformNode in the other part (case-insensitive name).
  - Animation: load the anim glb container, take the `AnimationGroup` named `clip`, `clone()` it with a `targetConverter` that maps each target by `name` to the node with the same name under the part root (missing targets dropped and counted), then play it. Mode mapping: loop → `loopAnimation=true`; once → play once and hold the last frame; backwards → negative speed ratio; pingPong → manual ping-pong on `onAnimationGroupEndObservable`; idle anims → cycle through the list.
  - Placeholders: missing model → magenta wireframe box sized to 10 units with a text label; failed glb load → the same box plus an error in the diagnostics panel.
- **Scene.** `ArcRotateCamera` with auto-rotation (turntable on/off), framed to the bounding box. Hemispheric plus directional light, ground grid, axes toggle, wireframe toggle, and a team-color picker that tints `teamColor: 'mesh'` materials (section 11, decision D5).
- **UI** (plain DOM and CSS, no framework): left panel with data buttons (pick ZH folder, pick base folder, dev data), profile toggle, search, and a faction → general → category → unit tree with counts. Right panel: canvas, then part tabs → state list (conditions shown as chips) → animation list → transport (play/pause, frame scrubber, speed 0.25–2×), and a diagnostics drawer (per-unit warnings from the importer).
- **Test hooks** (`dev/testHooks.ts`, only when `import.meta.env.DEV`): `window.__gen = { ready: Promise<void>, units(): UnitV0[], load(id), selectState(partKey, index), selectAnimation(index), snapshot(): { unitId, parts: { key, model, enabledMeshes, hiddenNodes, animation, frame, missingTargets }[], errors: string[] } }`.

### 5.9 CLI (`importer/src/cli.ts`)

```
threat-command import --data <zhDir> [--base <dir>] --out <packsDir> [--profile stock|installed]
           [--archives <a.big,b.big,base:W3D.big,...>] [--language English]
           [--only <comma-separated object names or model:<name>>] [--no-textures] [--quiet]
```

- Phases: plan → VFS → INI catalog → convert every W3D under `art/w3d/` and `data/<lang>/art/w3d/` (model, anim, hierarchy and other kinds by top-level chunks) → textures referenced by converted models → visual states for every unit → write packs → report.
- Hierarchies are parsed lazily and cached by lowercase name. Memory: process one W3D at a time and write outputs immediately.
- Exit code 0 when `modelFailed == 0`; 1 when any model-bearing file failed; 2 for usage or IO errors. Prints totals and the 20 worst files.
- Determinism: iterate VFS keys sorted, never use timestamps, no randomness; outputs keyed by stable names; `generator.version` = importer `package.json` version.
- Collision rule: if two VFS keys produce the same output name (`art/w3d/x.w3d` and `data/english/art/w3d/x.w3d`), the localized one wins (it is what the game loads); record the other as `skipped: shadowed-by-localized`.

---

## 6. Cross-cutting concerns

**Security and privacy.** The data dir is opened read-only (`mode: 'read'`; the CLI never opens for write; output-dir guard: `--out` must not resolve inside `--data` or `--base`, else exit 2). No network calls in the viewer except the dev endpoint on 127.0.0.1. The dev plugin rejects path traversal, is serve-only, and is off unless `GEN_ZH_DATA` is set. No EA bytes in repo fixtures; tests build all binaries in code. `packs/` stays gitignored.

**Observability.** Every stage returns structured `Diagnostic`s (code, severity, file, line or offset) and never logs and continues silently. The import report is the batch dashboard: totals by kind and status, plus per-file diagnostics. The viewer's diagnostics drawer shows the same records per unit, and the browser console logs one line per conversion with timings. CLI `--quiet` prints only totals.

**Resilience.** Readers never throw on malformed content. `readW3d` stops at the first overrunning chunk, keeps what it parsed and sets `truncatedAt`; a file then counts as `partial` if it produced outputs, `failed` if not. `.big` header errors throw `BigFormatError` (fatal for that archive: excluded with reason, import continues). The worker catches per-unit errors and returns them as `error`; the UI stays usable. Missing assets never crash: placeholders.

**Performance.** Archive headers only at open (the W3DZH.big table is about 4,400 entries). Per-unit conversion touches about 2–4 models, 0–41 anims and 3–10 textures. DXT decode is about 1 ms per 512² [unverified]. Browser PNG uses stored zlib (no compression cost). Caches: `AssetContainer` per glb, hierarchy per name. The batch is single process, sequential [unverified ~10–20 min]; a `--jobs` worker pool is a later optimisation and must keep sorted output.

**Configurability.** Profile, explicit archives, language and dev data env vars. No feature flags.

---

## 7. Test strategy

Rules for every work package: synthetic fixtures only, built in code. Each acceptance criterion has at least one named test that the coder has shown to fail by breaking the mechanism (report it). Assert counts and non-emptiness, never only "did not throw". Never phrase an expected value in terms of the constant under test.

### 7.1 WP-A tests (formats: binary, big, vfs, ini, csf; importer: source, ini, catalog, skin, pipeline)

- `big/roundtrip.test.ts`: port of Forge's `bigWriter.test.ts`. Write `manifest.json`, `README.txt` and `Data\INI\changes.ini` with `writeBig`, read back the names (backslash → slash) and bytes. Assert header bytes exactly: `BIGF`, LE total size equal to the byte length, BE count 3, BE first offset equal to the header size. A test that swaps endianness must fail.
- `big/random-access.test.ts`: a `ByteSource` spy proves `readBigIndex` reads only the header and table ranges (no read past `firstFileOffset`), and `readBigEntry` reads exactly `[offset, offset+size)`.
- `big/errors.test.ts`: bad signature, count larger than the table, entry past EOF → `BigFormatError` with message.
- `vfs/priority.test.ts`: archives A (`Art\W3D\X.W3D` = "a"), B (`art/w3d/x.w3d` = "b", `art/w3d/y.w3d`) → `read('ART/W3D/X.w3d')` is "a", `get(...).archive` is A, `shadowedBy` is [B], and `list('art/w3d/')` gives exactly 2 sorted keys.
- `source/loadOrder.test.ts`: names `['W3DZH.big','!Hotkeys.big','990_Decals.big','INIZH.big','INIZH.big.stock.bak','gensecZH.big','WindowZH.big.bak']` plus base `['W3D.big','INI.big']`. Stock: exact expected order with INIZH substituted, `!`/digit excluded with reasons, `.bak` ignored. Installed: exact order starting `!Hotkeys`, `990_Decals`. The case-insensitive sort must put `gensecZH` between `EnglishZH` and `INIZH`; a case-sensitive sort fails this.
- `ini/tokenize.test.ts`: `"  Model   AVLeopard ; comment"` → `['Model','AVLeopard']`; `"A=B=C"` → `['A','B','C']`; a control char becomes a separator; `"End"`/`"END"` handling.
- `ini/parse.test.ts`: a hand-written object with `Draw = W3DTankDraw ModuleTag_01`, `DefaultConditionState`, `ConditionState = REALLYDAMAGED`, `AliasConditionState = RUBBLE` between blocks, a `WeaponSet` block, a bare `Turret` block inside a `Behavior`, and `END` in caps. Assert the exact tree shape, **entry order** (alias field sits between the two state blocks), and `line`/`endLine`. An unterminated block gives an error diagnostic naming its start line.
- `csf/csf.test.ts`: build a CSF in the test (header, 2 labels, one `STRW`), check the NOT-decoding and case-insensitive lookup.
- `ini/objects.test.ts`: `DefaultThingTemplate` with `Side = Civilian`; object A without Side → Civilian; `ObjectReskin B A` without Draw keeps A's draws and Side; `ObjectReskin C A` with its own Draw → only its Draw; a reskin before its parent → diagnostic `reskin-order`.
- `ini/drawModules.test.ts`, one test per section 3.5 rule (each must fail if the rule is removed):
  - a state copies the default's model and hide/show;
  - the first `Animation` in a state clears the copied animations, but a state with no Animation keeps them;
  - `timesToRepeat` 3 → 3 entries;
  - `Model = NONE` → null;
  - an alias adds a second condition set to the previous state;
  - a transition copies the default but clears keys;
  - no default and a first state with conditions → error diagnostic;
  - `HideSubObject None` clears;
  - the mode default is `once`.
- `skin/visualStates.test.ts`: a synthetic `ModelInfo` (bones root→turret→barrel; sub-objects `TURRET` on turret, `BARREL` on barrel, `HIDDENTHING` hiddenByDefault, `PICKBOX` box) and states `HideSubObject = TURRET` → `hiddenNodes` contains TURRET, BARREL (descendant), HIDDENTHING and PICKBOX, sorted. `ShowSubObject = HIDDENTHING` removes it. Match by suffix and case.
- `catalog/buildUnits.test.ts`: PlayerTemplates (America/USA, AmericaLaserGeneral/USA, Civilian) and objects → faction, general and label via CSF, category from EditorSorting with the AIRCRAFT override, variations.
- `pipeline/import.synthetic.test.ts` (phase 2): build a synthetic install in a temp dir (ZH `INIZH.big` with Default/Object.ini, PlayerTemplate.ini, an Object INI with 2 units; `W3DZH.big` with 2 synthetic models + 1 anim from B's `w3dBuilder`; `TexturesZH.big` with 1 DXT1 DDS; base `W3D.big` with a shadowed model; a `!mod.big`). Run `importPacks` twice → **identical sha256 for every file** (tree hash); report totals exact; the stock profile ignores the mod; the shadowed model came from the ZH archive. Also `convertUnit` returns the same bytes as the batch files for that unit.

### 7.2 WP-B tests (formats: w3d, image, gltf; importer: convert)

`formats/src/testing/w3dBuilder.ts` provides `chunk(id, payload)`, `wrapper(id, children)` and struct writers for header3, vertices, triangles, pivots, HLOD, raw/timecoded/adaptive channels and bit channels. It is used by WP-B tests and by WP-A's pipeline test.

- `w3d/chunks.test.ts`: nested wrapper walk; an overrunning chunk gives a diagnostic plus `truncatedAt` and keeps prior chunks (models the corrupt Saboteur files).
- `w3d/mesh.test.ts`: a 1-triangle mesh with 2 passes, 2 stages, DCG, per-tri shader ids; every field round-trips; `isSkin` from the attribute bits; names trimmed at NUL only (a name containing a tab is preserved).
- `w3d/hierarchy.test.ts`, `w3d/hlod.test.ts`: parent indices (0xFFFFFFFF → −1), top LOD selection with 2 LODs (it must pick the last).
- `w3d/animRaw.test.ts`: channel X on pivot 2 frames 3..5 with values 1,2,3 in a 10-frame anim → frames 0–2 and 6–9 are 0 (identity), not clamped. A clamp implementation fails this.
- `w3d/animTimecoded.test.ts`: hand vectors: keys at t=0 (0), t=10 (10) → frame 5 = 5; same with the binary flag on the second key → frame 5 = 0. Quaternion slerp midpoint between identity and 90° about Z = 45° about Z (tolerance 1e-6). Visibility MSB decoding.
- `w3d/animAdaptiveDelta.test.ts`: a vector hand-derived from the `motchan.cpp` decode loop (document the derivation in the test). `filtertable` spot values computed from the source formula; a table off by one index must fail.
- `image/dds.test.ts`: hand-encoded DXT1 block (c0 = red 565, c1 = blue, indices 0,1,2,3 pattern) → exact RGBA; a DXT1 1-bit alpha block; DXT3 explicit alpha; DXT5 interpolated alpha (8-value and 6-value modes); A8R8G8B8 uncompressed.
- `image/tga.test.ts`: 2×2 type 2 at 24 and 32 bpp, bottom-left origin → top-left output; type 10 RLE; type 3 grey.
- `image/png.test.ts`: encode then decode with an in-test minimal inflate for stored blocks (verify CRC32s, IHDR fields, Adler32); color type 2 when opaque, 6 otherwise. A golden byte hash for a fixed 3×2 image with `zlibStored`.
- `gltf/builder.test.ts`: glb header magic, version 2, chunk lengths 4-byte aligned, JSON parses, accessor min/max present for POSITION, byte-identical output on two builds.
- `convert/w3dModel.test.ts`: a synthetic hierarchy (3 pivots), HLOD (rigid mesh on pivot 2, skin on pivot 0 with vertices on bones 1 and 2, box sub-object) →
  - node tree names exactly as section 5.5;
  - `|meshes` group only on pivot 2;
  - skin joints count 3;
  - **world-space check**: evaluate the glb bind pose in-test (multiply node TRS and IBM) and assert skinned vertex positions equal `bindWorld[bone] × v_local` within 1e-5 (fails if IBM or the bone-space transform is wrong);
  - the box is not rendered and reported as `kind: 'box'`;
  - material table rows (opaque, mask 0.376, blend, add) map exactly;
  - a missing hierarchy → failed.
- `convert/w3dAnimation.test.ts`: a pivot with rest `t=(1,0,0)`, `r` = 90° about Z, anim translation `(1,0,0)` → glTF translation key `(1,1,0)` (fails if composed as `pt + at`); rotation composed `pr ⊗ aq` (fails with `aq ⊗ pr` on a non-commuting case); visibility → STEP scale 0/1 on `|meshes`; a constant-at-rest track dropped.
- `convert/gltfValidator.test.ts` (if decision D2 is approved): run `gltf-validator` on every glb produced by the synthetic tests → 0 errors.
- `convert/textures.test.ts`: tga and dds paths through `convertTexture`; deterministic PNG bytes.

### 7.3 WP-C tests (packs, viewer)

- `packs/tests/validate.test.ts`: valid and invalid samples for every schema (missing `schema`, wrong enum, `hiddenNodes` not sorted → error). The validator is hand-written (no ajv) against the TS types, with JSON Schema files kept in sync by a test that loads the JSON Schema and checks the required keys match the validator's.
- `packs/tests/stableJson.test.ts`: record keys sorted, schema-object key order preserved, trailing newline, identical output twice.
- `apps/viewer/tests/stateLogic.test.ts`: pure functions extracted from `unitView` (choose the default state, the attach-target lookup, the mode → playback settings mapping, the retarget name map with missing-target count). Run in Vitest without WebGL.
- `apps/viewer/tests/httpByteSource.test.ts`: Range header construction; short responses rejected.
- `apps/viewer/tests/devDataPlugin.test.ts`: traversal (`..`, `%2e%2e`, absolute) → 403; Range → 206 with the exact bytes, using a temp dir with synthetic files.
- **Browser (Agent Brave, QA tester):** with `GEN_ZH_DATA` set, `npm run dev:viewer`, open a tab on `http://127.0.0.1:7100/?dev-data=1`, wait for `__gen.ready`, and for each reference unit `__gen.load(id)` → `snapshot()`: no errors, every part's `enabledMeshes > 0`, `missingTargets == 0` for anims, and a screenshot. Also check the picker path manually once (solar.io).

### 7.4 Real-data smoke tests (local only)

`packages/importer/tests/realdata/env.ts` (P0): `export const ZH = process.env.GEN_ZH_DATA; export const BASE = process.env.GEN_GENERALS_DATA ?? (ZH && join(ZH, 'ZH_Generals'));` and `export const describeReal = ZH ? describe : describe.skip;`. Every real test file also has a guard test asserting `ZH` is set when `GEN_REAL_REQUIRED=1`, so a mis-set env var cannot pass silently.

- `vfs.real.test.ts` (A): stock plan equals the section 5.1 list. `art/w3d/avleopard.w3d` comes from `ZH_Generals/W3D.big`; `art/w3d/avavnger.w3d` from `PatchZH.big`; `data/english/generals.csf` from `EnglishZH.big` (stock) and from `!HotkeysLeikezeZH.big` (installed).
- `ini.real.test.ts` (A): 0 error diagnostics over Object/Default/PlayerTemplate; 2,103 objects + `DefaultThingTemplate`; 235 reskins; for the 10 reference units: faction, general, non-null label not starting with `OBJECT:`, and draw-module counts (Technical chassis: 2).
- `models.real.test.ts` (B): convert the reference models (`AVLeopard`, `AVLeopard_D`, `AVPaladin`, `AVComanche`, `NVOvrlrd`, `NVGattTank`, `NVHELIX`, `UVTechTrck`, `UITech_SKN`, `UVLiteTank`, `AVCONSTDOZ_A`, `AIRngr_SKN`, `AIRngr_F_SKN`) and anims (`AVComanche`, `AIRngr_STA`, `UITech_MVB`, `NVHELIX`) → 0 error diagnostics, winding mismatch under 5%, and every texture resolves except known-missing ones.
- `import.real.test.ts` (A, phase 2, slow; only when `GEN_REAL_FULL=1`): full stock import to a temp dir → `modelFailed == 0`; model-file count equals the number of W3D files with MESH or HLOD (about 7,676 by the scan); the Saboteur anims are reported `partial` or `failed` with kind `animation`; a second run gives an identical tree hash.

---

## 8. Work packages

### Phase 0 — contracts commit (orchestrator or one coder, before anything else; about 2 h)

**Goal:** fix every cross-package interface so A, B and C never edit each other's files.

**Files (P0-owned, frozen afterwards except by orchestrator):**
- root `package.json` (add workspace `@threat-command/packs`; scripts `test:real`, `qa:viewer`), `tsconfig.json` references (add `packages/packs`), `vitest.config.ts` (unchanged include covers packs).
- `packages/packs/{package.json,tsconfig.json,src/index.ts,src/schema.ts}`, with the schema exactly as in section 4.3.
- `packages/formats/src/index.ts` (barrel: `export * from './binary'`, `'./big'`, `'./vfs'`, `'./ini'`, `'./csf'`, `'./w3d'`, `'./image'`, `'./gltf'`); each subfolder `index.ts` as a **stub** exporting the section 4.3 signatures that throw `new Error('not implemented')`; `binary/byteSource.ts` implemented (memorySource, blobSource; about 40 lines); `src/testing/index.ts` barrel plus stub files; `package.json` exports `"./testing"`.
- `packages/importer/src/{index.ts,contracts.ts,diagnostics.ts}`, `src/node/index.ts` stub, `package.json` exports `"./node"` and dependency `@threat-command/packs`; `tests/realdata/env.ts`.
- `apps/viewer/package.json` dependency `@threat-command/packs`.
- `scripts/assert-test-count.mjs <vitest-json> <min>`: exits 1 if `numPassedTests < min` or `numTotalTests == 0`.
- ADR entries in `docs/decisions.md` for D1–D8 (section 11) once decided.

**Done condition:**
```bash
npm install && npm run typecheck && npx vitest run --passWithNoTests && node -e "import('@threat-command/packs').then(m=>process.exit(typeof m==='object'?0:1))"
```

### WP-A — Archives, INI and rules slice (then pipeline and CLI)

**Goal:** from a folder of `.big` files to a VFS in ZH load order, the parsed object catalog, visual states, and (phase 2) the batch pipeline and CLI.

**Files:** formats `binary/{reader,writer,crc32,adler32}.ts`, `big/*`, `vfs/*`, `ini/*`, `csf/*`, `testing/bigFixture.ts`, tests `formats/tests/{binary,big,vfs,ini,csf}/`. Importer `source/*`, `ini/*`, `catalog/*`, `skin/*`, `node/*`, phase 2 `pipeline/*` and `cli.ts`, tests `importer/tests/{source,ini,catalog,skin,pipeline}/`, `realdata/{vfs,ini,import}.real.test.ts`.

**Provides:** `readBigIndex`, `readBigEntry`, `writeBig`, `buildVfs`, `normalizeVfsPath`, `parseIni` and helpers, `ZERO_HOUR_INI_SYNTAX`, `parseCsf`, `planLoadOrder`, `openGameData`, `assetPaths.resolveModel/resolveAnimationFile/resolveTexture`, `loadObjectCatalog(vfs)`, `buildUnits`, `buildVisualStates`, (phase 2) `importPacks`, `convertUnit`, `threat-command import`.
**Consumes:** `ByteSource` (P0); phase 2: WP-B `readW3d`, `convertW3dFile`, `convertTexture`; `@threat-command/packs` schema; `stableJson`/validate from WP-C (phase 2; until then write JSON with a local helper behind the same signature).

**Acceptance criteria:**
1. `writeBig` → `readBigIndex` round-trips names and bytes for 3+ entries, and the header bytes match section 3.1 exactly (LE size, BE count and offsets).
2. `readBigIndex` performs no read beyond the file table (spy test), and on solar.io's install opening all planned archives reads at most `sum(firstFileOffset)` bytes in total (real test, logged).
3. With the stock profile on solar.io's install, the plan order equals section 5.1 and the three shadowing probes (avleopard, avavnger, generals.csf in both profiles) pass.
4. Stock Object, Default and PlayerTemplate INI parse with 0 error diagnostics and give 2,103 objects + `DefaultThingTemplate`, with all 10 reference units resolved to the faction and general in section 10.
5. Every rule in section 3.5 has a named unit test that fails when the rule is removed (mutation evidence reported per rule).
6. Phase 2: two synthetic imports produce identical tree hashes; `threat-command import` on solar.io's install exits 0 with `modelFailed == 0`; the report lists every model file.

**Done condition:**
```bash
npm run typecheck && npx vitest run packages/formats/tests/{binary,big,vfs,ini,csf} packages/importer/tests/{source,ini,catalog,skin} --reporter=json --outputFile=.scratch/a.json && node scripts/assert-test-count.mjs .scratch/a.json 45 \
 && GEN_ZH_DATA="<your Zero Hour install folder>" GEN_REAL_REQUIRED=1 npx vitest run packages/importer/tests/realdata/vfs.real.test.ts packages/importer/tests/realdata/ini.real.test.ts
# phase 2 adds:
npx vitest run packages/importer/tests/pipeline && npm run threat-command -- import --data "$ZH" --out /tmp/gen-packs --profile stock && node -e "const r=require('/tmp/gen-packs/import-report.json');process.exit(r.totals.modelFailed===0?0:1)"
```

### WP-B — W3D reader, images and glTF

**Goal:** turn W3D bytes into model and animation `.glb` files and TGA/DDS into PNG, faithful to WW3D semantics.

**Files:** formats `w3d/*`, `image/*`, `gltf/*`, `testing/{w3dBuilder,imageFixtures}.ts`, tests `formats/tests/{w3d,image,gltf}/`. Importer `convert/*`, tests `importer/tests/convert/`, `realdata/models.real.test.ts`.

**Provides:** `readW3d`, `decodeTga`, `decodeDds`, `encodePng`, `zlibStored`, `GltfBuilder`, `convertW3dFile`, `convertTexture`, `missingTexturePng`, `w3dBuilder` test helpers.
**Consumes:** P0 types only. For real-data tests it reads W3D bytes through its own minimal VFS shim **inside the test file** until WP-A's VFS lands (then switches; a test-only change).

**Acceptance criteria:**
1. Every section 3.6 chunk listed as present is parsed into the section 4.3 types. An unknown chunk gives an `unsupported-chunk` diagnostic, not a throw. An overrunning chunk gives `truncatedAt` with earlier data kept.
2. The skinned-mesh world-space test and the anim composition tests (section 7.2) pass, and each fails under its documented mutation.
3. Every glb produced in tests passes `gltf-validator` with 0 errors (if D2 approved; otherwise the in-house structural checks: aligned chunks, accessor bounds, index ranges, all references in range).
4. The 13 reference models and 4 reference anims convert with 0 error diagnostics, and winding mismatch is under 5% per model.
5. Over all 8,901 stock W3D files (real test, `GEN_REAL_FULL=1`): 0 throws, 0 `failed` model-bearing files; the 5 Saboteur anims are reported, not crashed.

**Done condition:**
```bash
npm run typecheck && npx vitest run packages/formats/tests/{w3d,image,gltf} packages/importer/tests/convert --reporter=json --outputFile=.scratch/b.json && node scripts/assert-test-count.mjs .scratch/b.json 40 \
 && GEN_ZH_DATA="$ZH" GEN_REAL_REQUIRED=1 npx vitest run packages/importer/tests/realdata/models.real.test.ts
```

### WP-C — Packs package and viewer

**Goal:** the Chrome viewer, consuming packs only, plus the `@threat-command/packs` reader and validators.

**Files:** `packages/packs/src/{validate,packSource,json}.ts`, `packages/packs/schemas/*`, `packages/packs/tests/*`, the whole of `apps/viewer/` except `package.json` (P0), and `docs/formats/visual-states.md`, `docs/formats/pack.md`, `docs/formats/units.md` (one-page specs, per the longevity rules).

**Provides:** `validateVisualStates`, `validateUnits`, `validateBindings`, `validatePackManifest`, `stableJson`, `MemoryPackSource`, `HttpPackSource`; the viewer app; the dev data plugin; test hooks.
**Consumes:** the `@threat-command/packs` schema (P0); phase 2: `@threat-command/importer` `openGameData`, `loadObjectCatalog`/`buildUnits` and `convertUnit` (in the worker).

**Phase 1 (independent):** build the viewer end to end against `src/dev/stubPack.ts`, which generates in code (about 150 lines, own tiny glb packer) a 2-part unit: a box "tank" with pivots `ROOT→TURRET→BARREL`, a skinned "gunner" part attached to `TURRET`, 3 states (default; `reallyDamaged` swaps model; `upgrade` hides `BARREL`), 1 anim clip rotating `TURRET` and toggling `BARREL|meshes` visibility, and one missing model reference. Every viewer feature (state picker, hide/show, attach, retarget, placeholder, transport) is proven on the stub before real data exists.
**Phase 2:** wire the worker to the importer (`open` → units → `convertUnit`), the three data adapters, the dev data plugin, and real-data QA.

**Acceptance criteria:**
1. `npm run build:viewer` succeeds and the bundle contains no `node:` imports (a build failure proves otherwise; plus a check script greps `dist/` for `node:fs`).
2. On the stub pack, browser QA shows: the state switch changes the model; `hiddenNodes` hides exactly the listed nodes; the gunner follows the turret bone; the clip animates the turret with `missingTargets == 0`; the missing model shows the placeholder; no console errors.
3. With the dev data endpoint and solar.io's install, the unit list appears within 5 s and lists every faction and general in section 10; the 10 reference units load with no errors and with `enabledMeshes > 0` for every part; screenshots attached.
4. The picker path (FSA) works in Chrome on solar.io's folder (manual check, solar.io), and the `webkitdirectory` fallback lists units (QA, can use a small synthetic folder).
5. Validators reject each invalid sample in `packs/tests` and accept every file the WP-A synthetic import writes.

**Done condition:**
```bash
npm run typecheck && npm run build:viewer && ! grep -rl "node:fs" apps/viewer/dist \
 && npx vitest run packages/packs/tests apps/viewer/tests --reporter=json --outputFile=.scratch/c.json && node scripts/assert-test-count.mjs .scratch/c.json 20
# plus browser QA (Agent Brave) per section 7.3 with GEN_ZH_DATA set; evidence: snapshot JSON + screenshots of 10 units
```

### Order of operations and dependencies

```
P0 contracts ──┬─> WP-A phase 1 (big, vfs, ini, csf, load order, catalog, visual states) ──┐
               ├─> WP-B (w3d, images, gltf, convert) ──────────────────────────────────────┼─> WP-A phase 2 (pipeline, CLI)
               └─> WP-C phase 1 (packs validators, viewer on stub pack) ──────────────────┴─> WP-C phase 2 (worker + real data)
                                                                                              │
                                    Integration gate: full stock import + 10-unit browser QA ─┴─> solar.io side-by-side (J5)
```

- WP-A phase 2 needs WP-B's `convertW3dFile`/`convertTexture` merged. WP-C phase 2 needs WP-A phase 2's `convertUnit`.
- WP-B is the longest (the "largest single piece"). When WP-A finishes phase 1 early, it takes the integration triage of the real batch report; WP-B fixes converter bugs found there.
- If only 2 coders: merge WP-C into WP-A after its phase 1 (the viewer is larger UI work than A's phase 2), or keep A and B and start C when A's phase 1 merges. The disjoint file ownership holds either way.

### Rollout and rollback

Each work package merges behind its own tests; stubs keep `typecheck` green throughout. Rollback is a git revert of one WP merge (no shared files besides P0). The packs output dir is disposable: delete and re-run.

---

## 9. Risks and trade-offs

| Risk | Likelihood / impact | Mitigation |
|---|---|---|
| Skin bind math or anim composition wrong → limbs explode | Medium / high | World-space and composition unit tests (7.2) designed to fail on the classic mistakes; Ranger in the reference set; viewer `missingTargets` metric |
| UV V-flip or texture orientation wrong | Medium / medium | Asymmetric synthetic texture in the stub pack plus a visual check on the Crusader decals; one-line flag in `textures.ts` |
| Winding inverted | Low / high | Stored triangle normals self-check per model (section 5.5) |
| Retarget-by-name fails for duplicate pivot names | Low / medium | Deterministic `#index` suffix in both model and anim glbs; warning counted in the report |
| Hide/show differs because the game carries visibility across same-model state changes | Medium / low | Documented fidelity gap; per-state lists computed relative to default; Scorpion and Technical in the reference set exercise it |
| Visual-state importer misses an INI rule | Medium / high | Section 3.5 rules each pinned by a unit test with mutation evidence |
| Team color looks grey or wrong (ZHC palette remap not done) | High / low | D5: tint approximation for HOUSECOLOR meshes in M1; ZHC remap deferred and listed |
| Browser memory with large archives | Low / medium | Byte-range reads only; caches bounded per unit |
| PNG determinism across zlib versions | Low / low | Determinism contract scoped to the same Node major (D4); pixels are always identical |
| Corrupt stock files | Certain (5 anims) / low | Salvage plus report; not part of the model gate |
| `pluginOptions.gltf` key or `preprocessUrlAsync` behaves differently | Low / medium | Verify in the d.ts during WP-C phase 1 (stub pack uses external texture URIs on purpose); fallback: GltfBuilder `imageBytes` embedded mode for the viewer |
| Procedural visuals missing (tread UV scroll, tire spin, turret aim, muzzle flashes, particles) | Certain / medium for "looks right" | Out of M1 except `uvScroll` extras (optional in the viewer). solar.io's side-by-side judges static look and skeletal anims; FX are M3/M4 |

**Alternatives considered:**
- **Bake all anims into each model glb vs separate anim glbs.** Baking is simpler to load but duplicates 40 Ranger anims across every Ranger variant and makes the batch per-unit instead of per-file. Chosen: separate glbs with name retargeting (one-time viewer complexity, a natural runtime model for the engine).
- **Visibility via `KHR_node_visibility` + `KHR_animation_pointer` vs scale-0 group nodes.** Babylon 9.28 supports both extensions, but retargeting pointer animations across containers is less proven, and the extension hides descendants (wrong semantics on a bone node). Chosen: scale-0 STEP on `|meshes` groups (core glTF, exact W3D semantics).
- **Port Forge `rawParser` vs a new tree parser.** Rejected because it is lossy for draw modules (section 4.4).
- **Faction from Forge's file-name `generalMapping` vs `Side` + PlayerTemplate.** Chosen: data-driven and exact; no table to maintain.
- **Our own deflate vs platform zlib vs stored.** Chosen: injectable deflate (node zlib in CLI, stored in browser); no new dependency.
- **Embedded vs external textures in glb.** Chosen: external, shared across models (5,639 textures for 7,676 models); the viewer maps URIs with `preprocessUrlAsync`.

---

## 10. Reference units [verified in stock INI and W3D data]

All 182 model and animation references of these units resolve in the stock VFS. Across the whole catalog, 82 model refs and 60 anim refs are missing from stock data (they become warnings and placeholders).

| Unit | INI object (file:line) | Side → faction / general | Draw modules | Models | Animations | Notes |
|---|---|---|---|---|---|---|
| Crusader | `AmericaTankCrusader` (Object/AmericaVehicle.ini:1371) | America → usa / FactionAmerica | W3DTankDraw ModuleTag_01, 3 states | AVLeopard, AVLeopard_D (base W3D.big) | none | Turret bone `Turret`; HOUSECOLOR meshes |
| Paladin | `AmericaTankPaladin` (AmericaVehicle.ini:1812) | usa / FactionAmerica | W3DTankDraw, 3 states, **no DefaultConditionState** (first state `NONE`) | AVPaladin, AVPaladin_D | none | Turret01 |
| Comanche | `AmericaVehicleComanche` (Object/AmericaAir.ini:1683) | usa / FactionAmerica | W3DModelDraw, 6 states, 4 hide/show | AVComanche, AVComanche_d | AVComanche.AVComanche (21 fr, embedded in the model file) | Rocket-pod upgrade sub-objects via `WEAPONSET_PLAYER_UPGRADE` |
| Overlord | `ChinaTankOverlord` (Object/ChinaVehicle.ini:197) | China → china / FactionChina | W3DOverlordTankDraw, 3 states | NVOvrlrd, NVOvrlrd_d | NVOvrlrd.NVOvrlrd (61 fr) | Upgrade turrets are separate objects (out of scope); sub-object names with trailing tabs |
| Gattling Tank | `ChinaTankGattling` (ChinaVehicle.ini:1701) | china / FactionChina | W3DTankDraw, 10 states | NVGattTank, NVGattTank_D | NVGattTank.NVGattTank (30 fr) | Turret `TURRET01`, pitch `TURRETEL01` |
| Helix | `ChinaVehicleHelix` (Object/ChinaAir.ini:2) | china / FactionChina | W3DOverlordAircraftDraw, 7 states, 1 hide/show | NVHELIX, NVHELIX_d (W3DZH.big) | NVHELIX.NVHELIX (16 fr) | Propeller anim |
| Technical | `GLAVehicleTechnical` (Object/GLAVehicle.ini:4407) → `BuildVariations`: `GLAVehicleTechnicalChassisOne` (:4440), `ObjectReskin …ChassisTwo` (:4849), `…ChassisThree` (:5101) | GLA → gla / FactionGLA | ChassisOne: W3DTruckDraw ModuleTag_01 (UVTechTrck/_d) + W3DModelDraw ModuleTag_02 (gunner, `AttachToBoneInAnotherModule = Dum_Turret`) | UVTechTrck(_d); UVTechVan(_d) on ChassisTwo; UITech_SKN (skinned, hierarchy **UITech_SKL** in another file) | UITech_SKL.UITech_STA/IDA/IDB/MVB/TNA/ATA | Exercises reskin draw replacement, multi-part attach, external hierarchy, idle anims, hide/show 20Cal/50Cal/RPG |
| Scorpion | `GLATankScorpion` (Object/GLAVehicle.ini:3) | gla / FactionGLA | W3DTankDraw, 10 states, 3 aliases, 18 hide/show | UVLiteTank, UVLiteTank_d (W3DZH.big) | none | Crate-upgrade weapon sub-objects |
| Dozer | `AmericaVehicleDozer` (AmericaVehicle.ini:1599) | usa / FactionAmerica | W3DTruckDraw, 6 states | AVCONSTDOZ_A, AVCONSTDOZ_AD | AVCONSTDOZ_A.AVCONSTDOZ_A (151 fr, embedded) | Arm/bucket anim |
| Ranger | `AmericaInfantryRanger` (Object/AmericaInfantry.ini:527) | usa / FactionAmerica | W3DModelDraw, 43 states, 19 aliases, TransitionStates | AIRngr_SKN, AIRngr_F_SKN (skinned; hierarchy AIRngr_SKL external) | 41 clips, e.g. AIRngr_SKL.AIRngr_STA (168 fr), _IDA, _ATA … | `ZHCA_AIRanger.tga` team-color texture; MUZZLEFX01 rigid sub-object |

General variants to spot-check grouping (not gate units): `Lazr_AmericaTankCrusader` (Object/LaserGeneral.ini, Side AmericaLaserGeneral), `AirF_AmericaVehicleComanche` (AirforceGeneral.ini), `Infa_ChinaInfantryMiniGunner` (InfantryGeneral.ini).

---

## 11. Open questions and decisions for the orchestrator

| # | Decision | Recommendation |
|---|---|---|
| D1 | Add the new workspace package `@threat-command/packs` as the engine/importer boundary | **Yes.** Without it the viewer imports schema types from the importer, which inverts the dependency the architecture wants |
| D2 | DevDependency `gltf-validator@2.0.0-dev.3.10` (exists on npm, last modified 2024-10-22 [verified]) for glb conformance in tests | **Yes**, dev-only, with an ADR. If no: structural checks only (weaker) |
| D3 | Deviate from the brief: write a new lossless INI parser (do not port `rawParser`/`inheritanceResolver`), and use `Side` + PlayerTemplate instead of `generalMapping` | **Yes**, both are justified by verified data (sections 3.4 and 4.4) |
| D4 | Determinism scope: byte-identical on the same Node major; browser PNGs use stored zlib, so they differ from CLI PNG bytes but not pixels | **Accept**; record an ADR |
| D5 | Team color in M1: tint HOUSECOLOR-mesh materials by a picker color; defer the ZHC texture palette remap (infantry stays grey-ish) | **Accept tint**, defer the remap to M3 with a task |
| D6 | Visibility encoding: scale-0 `|meshes` groups instead of `KHR_node_visibility` | **Accept** (section 9) |
| D7 | Vite dev-only data endpoint serving the install read-only on 127.0.0.1 for automated browser QA | **Yes**; without it real-data browser QA needs solar.io each time |
| D8 | Stock profile rules: exclude `!*` and digit-prefixed archives; `X.big.stock.bak` replaces `X.big`; Patch*.big treated as stock | **Accept**; solar.io to confirm the Patch*.big origin |
| Q1 | Should M1 show a "condition flags" mode (pick flags → best-matching state, per `findBestInfo`) or just a list of declared states? | Plan assumes the **list**; flags mode is a small later add |
| Q2 | Repo docs: the project has no `TASKS.md`/`PROJECT_STATUS.md`/`LAST_CHAT.md`/`ARCHITECTURE.md` (it uses `docs/Architecture.md` and `docs/decisions.md`). Create them, or keep the current two-doc layout? | Orchestrator's call; this plan only needs ADRs in `docs/decisions.md` and format specs in `docs/formats/` |

**Out of scope for M1** (confirm, or solar.io extends): procedural tread/tire/turret motion, particle systems and FX bones, muzzle flashes timing, emitters (3 files), ZHC palette remap, terrain, sounds, loose `Data/` overrides, multi-LOD selection, aggregates, INI files beyond Object/Default/PlayerTemplate.

---

## 12. Architecture verdict

**Safe to start with caveats.** Contracts, semantics and data facts are verified against EA source and solar.io's install, so P0 and all three work packages can start in parallel now. Caveats needing a quick check in flight: the UV V-flip direction, the Babylon `pluginOptions.gltf` key, and decisions D1–D8 (all have a recommended default that does not block coding). The only part without real-data validation is adaptive-delta animation decoding, which no stock file uses.
