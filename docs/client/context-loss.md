# WebGL context loss, GPU memory and frame cost

Two reports from solar.io (2050, Argent, 2274 x 1299 at DPR 2, so a 4548 x 2598 render target):

1. `20261023-061402`: switching macOS desktops. `lost, restored, lost, (warning: render to half float textures is not supported), restored, lost, restored`, then black for good while the sim, audio and HUD went on.
2. `20261023-063415`: plain play at tick 11535, 10 fps now, 22 mean, 2.1 min. One `lost` and no restore.

Code: `apps/game/src/render/{graphicsRecovery,gpuAudit,textureLeaks,adaptiveQuality,frameCost}.ts`, `scene.ts` (`adoptFreshContext`, `setRenderScale`), `shroudLayer.ts`, `shadows.ts`. Checks: `scripts/context-loss-check.mjs`, `apps/game/tests/{graphicsRecovery,adaptiveQuality,textureLeaks,shroudDepth,gpuAudit}.test.ts`.

## What broke, and why

Reproduced with `WEBGL_lose_context` (`loseContext()` / `restoreContext()`), in both games and the editor. Babylon already restores what it owns on `webglcontextrestored` (buffers, effects, textures from the bytes it kept, framebuffers). A plain loss and restore therefore came back fine. Three things did not:

| What | Why | Seen as |
|---|---|---|
| A second loss between the browser's `restored` event and Babylon's own rebuild (`setTimeout(0)` later) | the rebuild ran against a dead context; the shroud post-process stayed broken | **pure black** (0 of 2610 samples), exactly the report's last frame (clear colour would have been blue-grey: the post-process draws black, the scene is fine, detaching it brought the scene back) |
| A restore with fewer capabilities | the shadow map and the shroud depth map are float render targets chosen against the old context; they come back as incomplete framebuffers (`0x8cd6`) | `GL_INVALID_FRAMEBUFFER_OPERATION` every frame, shroud not applied, the ground darkened by a map of zeros |
| A loss that is never restored (report 2) | Babylon waits for an event that does not come | black forever |

Also found while testing, fixed: the same double loss made Babylon re-request every texture into a dead context, and the loads that finished later left **a second copy of each on the GPU** (88 textures, 700 MB after six recoveries).

## Recovery design (and why not a full renderer rebuild)

`GraphicsRecovery` wraps Babylon's restore instead of replacing it. Rebuilding every layer from state was weighed against this and rejected: the layers (map, units with their skin containers, FX, look subsystems, decals, overlays) hold references to one `Scene`, which cannot move to another engine; a rebuild means re-decoding every skin and re-running every constructor with no behaviour a test could pin, for resources Babylon restores correctly. What it does:

1. **Loss**: frames stop, "Restoring graphics..." shows, the sim, camera, selection and DOM UI are untouched.
2. **Restore**: a settle window (350 ms). Any further loss or restore cancels and restarts it, so a loss during a rebuild or between a restore and its rebuild restarts cleanly. Babylon's own rebuild is skipped while the context is lost (that was the texture-copy leak).
3. When the context holds still, each layer that owns capability-dependent GPU objects is rebuilt from its own state against the capabilities now: the shroud (depth pass, post-process, shroud texture re-uploaded from the kept bytes; **packed RGBA8 depth when nothing renders to a float**, decoded in the shader), the shadow map (R32F, half float or packed), the look subsystems (`graphicsRestored`).
4. **Audit at GL level** (`gpuAudit.ts`): every texture, buffer, thin-instance buffer, framebuffer (completeness) and program in use is asked of the context (`isTexture`, `isBuffer`, `checkFramebufferStatus`, `isProgram`). Textures still decoding are waited for (a 4096 ASTC atlas takes seconds); anything wrong is rebuilt one resource at a time and audited again, three passes at most. Only textures something uses are judged.
5. **Never restored** (3 s): the host makes a new canvas (same id, classes, place) and WebGL context; the engine adopts it and Babylon's rebuild runs onto it. Scene, layers, sim and DOM stay; the canvas's pointer and wheel listeners are re-attached. Retried until the browser gives a context.
6. After a recovery, unreferenced copies of textures that also have a referenced twin are freed (`textureLeaks.ts`), every 2 s for 30 s (late loads).

Frames also stop while the page is hidden (`visibilitychange`), the sim keeps running. `?aq=0` is used by the QA scripts so the governor cannot change a render size under them.

## Proof (real browser, Agent Brave, port 7128)

`scripts/context-loss-check.mjs plan|code <zh|2050|editor> [--only ...]`, six sequences and the hidden page, each followed by: recovery done and note gone, at least 70 percent of battlefield samples not black **and** within 0.1 of the share before the loss (a shroud that stopped applying fails it as well as a black frame), picking round trip, a real mouse click selects an own unit, tick advanced, GL audit clean, no orphaned textures, shroud and shadows match the capabilities.

| Sequence | Zero Hour (.wnd) | 2050 | Editor |
|---|---|---|---|
| quick x3 (lose, restore, three times) | pass | pass | pass |
| restore then lose under Babylon's rebuild (the black one) | pass | pass | pass |
| the report's order, last restore with no float render (packed depth, packed shadows) | pass | pass | pass |
| 16-bit float render only | pass | pass | pass |
| loss while the settle window is open, then full capabilities | pass | pass | pass |
| lost, never restored (new canvas and context, click still selects) | pass | pass | pass |
| hidden page: 0 frames drawn, sim ticked, frames resume | pass | pass | pass |

**Two more sequences (2026-10-28).** `audit escalation` (an audit that keeps failing ends on a new canvas and context) and `texture stress` (20 forced losses in five patterns over a wide set of resident KTX2 textures; fails on any growth of the texture cache, compressed textures, scene textures or orphans, on a recovery that is `ok` with a failing audit, and on a picture that differs from before the loss). Both are opt-in by name in `--only`; `texture stress` takes minutes and is run through the VM browser (`run`). Fail then pass against the pilot build `dfb6abad`: see "Texture leak stress and the dark view after recovered" below.

**What the check now verifies beyond that (2026-10-25).** From 2026-10-23 a context loss left the 2050 game with flat green terrain and most models missing (the audit repair recompiled disposed effects with empty shaders, fixed by `effectFault`), and this check passed throughout: a flat green frame is not black, and the recovery's own "audit still reports problems" went unread. Two gates were added (`scripts/context-loss-check.mjs`; `--gates picture|diagnostics` runs one alone):

1. **Picture.** The frame is read in the task that draws it (`renderNow`, then a 128 x 72 reduction, 8 x 6 tiles of mean colour and of edge energy) just before each sequence and just after the recovery, same camera (the click that moves the camera comes after). It fails when the median tile colour distance is over 10 (RGB, 0 to 441), more than 25 percent of tiles changed by over 40, the whole picture's edge energy is outside 0.75 to 1.33 of before, or more than 3 detailed tiles lost most of their detail. The median is gated, not the mean, because units and helicopters move. Measured (this machine, Agent Brave):

| | median tile distance | mean | worst tile | tiles changed over 40 | edge energy after / before | flat tiles |
|---|---|---|---|---|---|---|
| 2050, healthy, 7 sequences | 0.4 to 1.0 | 0.7 to 1.5 | 3 to 6.7 | 0 | 0.998 to 1.005 | 0 |
| Zero Hour, healthy, 6 sequences, 3 runs | 3.4 to 5.2 | 4.4 to 8.8 | 11 to 49 | 0 to 4 percent | 0.95 to 1.05 | 0 |
| editor, healthy (still picture) | 0 | 0 | 0 | 0 | 1.000 | 0 |
| 2050, **broken** (disposed guard removed) | **61** | 72 | 174 | **75 percent** | **0.18** (0.36 in an earlier run) | **28 of 44** |

2. **Diagnostics.** Every healthy sequence recovers in exactly one pass (`recovery.attempts` 1, checked in every sequence run of the three contexts, including the three-loss, report-order and mid-recovery ones, so no sequence is given extra passes), with `recovery.lastAudit.ok` true, no `graphics: audit found ...`, `graphics: audit still ...` or `repainting canvas textures failed` line in the game's diagnostics (`__game.ctx.diagnostics()`), and no shader compile error in the recovery's diagnostics or the console. A sequence that legitimately needs repair passes would pass `expect.passes`; none does today.

The check also now waits for the boot splash to go and the sim to tick before it takes its baseline (a first-call frame taken during the splash had a different picture and clicks landed on the splash), brings its tab forward before the click (a tab another agent opens takes the focus and a hidden tab drops real clicks), and tries up to five own objects and four units each for the click (the first own object can be a structure, or a unit under a `.wnd` widget that takes the click).

**Fail then pass (2050, `quick x3`).** Mutation A: the disposed guard of `effectFault` removed (and the repair's `_isDisposed` check), the original bug. The old check returned `ok: true`; the new one: `picture: the frame differs from the one before the loss (median tile colour distance 61.0, limit 10; mean 71.7; 75% of tiles changed by more than 40)`, `picture: detail (edge energy) is 0.18 of the frame before the loss`, `picture: 28 of 44 detailed tiles lost their detail`, `diagnostics: the recovery needed 2 passes (allowed 1)`, `diagnostics: 1 recovery line(s) reported a problem: graphics: audit found 6 problem(s) after attempt 1: program terrainMaterial: program object is gone; ...`. With only the picture gate it fails on the three picture lines. Restored: pass (`medTile` 0.63, edge 1.005, 1 pass). Mutation B (diagnostics alone): the recovery's audit made to report a shader error for its first two passes while the picture stays healthy (median 1.3, edge 1.005): `diagnostics: the recovery needed 3 passes (allowed 1)`, `diagnostics: shader compile error: graphics: audit found 1 problem(s) after attempt 1: program terrainMaterial: VERTEX SHADER ERROR (mutant B)`, `diagnostics: 2 recovery line(s) reported a problem` with the picture gate off. (Mutation B ran on the revision before the median/click edits; the diagnostics gate code did not change after it.)

Results with the new gates (2050 on one page in two calls; Zero Hour and editor each part on its own fresh page, the calls are capped at 90 s): every sequence passes in all three contexts. Time per sequence in the check, ms: quick x3 3400 (zh 3500 to 6900), restore then lose 2900 (zh 3000 to 3700), report order 3200 (zh 3500 to 5500), half float 2700, mid-recovery 3100, never restored 5600 (editor 4700), hidden page about 2200; about 25 to 35 s a context after the load. Known intermittent, not from these gates: in Zero Hour one run in four ended a sequence with one orphaned texture (`orphans`, waited 30 s for) and, if the first part of a Zero Hour run is followed by the second on the same page, the second's real clicks on units stop selecting (also before these edits); the parts are therefore run on fresh pages.

2050: after six recoveries the GPU memory estimate went 315.6 to 315.8 MB. The real shroud shader with packed depth against the float path, 1000 sampled pixels (`debugMode` 2 paints the reconstructed distance): mean absolute difference 0 in R, 0.03 of 255 in G, worst 1. Resize checks (`scripts/resize-check.mjs`, all four contexts) pass.

Mutations (each broken, a named test or check failed, put back): fourteen on the unit tests (a restore that does not cancel the pending rebuild, no wait for a restore that never comes, textures still loading not waited for, rebuild against fixed capabilities, Babylon's rebuild not skipped on a dead context, no repair pass, a gate that draws while hidden, shadows cut before the render scale, no step back up, a stalled frame not stepping down, masks as 32-bit float, a purge with no live twin, the packed-depth inverse with near and far swapped, ASTC read as RGBA8); the browser ones: no layer rebuild gives 0 of 2610 and `PostProcessRTT-shroud: incomplete`; no shadow rebuild gives `lookShadowSun_shadowMap: incomplete`; no new-context path stays `lost` with the note up; a gate that draws while hidden draws 65 frames.

## GPU memory (estimate from Babylon's texture cache, render targets, buffers)

Mid-battle in 2050 (30 units a side, 14 s in), 4548 x 2598:

| | before | after |
|---|---|---|
| team masks (RGBA8 4096, 85 MB each, one per painted part; the shader reads `.r`) | 480 MB uncompressed | 123 MB (R8; `CreateRTexture` defaults to 32-bit float, which is as big: the type is explicit) |
| canvas colour + depth/stencil | 360 MB (`antialias: true` = 4x multisampled, never drawn into: the shroud post-process draws one quad) | 90 MB (off at pixel ratio 1.5 and up; on below, where there is no post-process in the editor and menus the scene draws into the canvas) |
| canvas preserved copy (`preserveDrawingBuffer`) | 45 MB | 0 (the reporter and QA draw their own frame in the same task they read) |
| render target colour | 154 MB (shadow map RGBA32F 64 MB, depth map full size) | 72 MB (shadow map R32F 16 MB, shroud depth map half size) |
| render target depth | 95 MB | 70 MB |
| compressed (UASTC to ASTC, 1 byte a texel) | 423 MB | 380 MB (same art; which templates were loaded differs by run) |
| **total** | **1558 MB** | **735 MB** (430 MB in a run where fewer templates had appeared) |

Loaded skins are only the templates present in the match (15 of 123); wreck art is 37 MB of 487, mostly shared with the unit; no waste there. The 4096 building atlases are the biggest items and are left (the 4K look is deliberate). Not done: dropping top mip levels of the ASTC textures (it needs a KTX2 loader change and costs sharpness).

## Frame cost (mid-battle, 47 units, 4548 x 2598; `__game.perf`)

The browser's GPU timer query is off in Brave (`gpuMs` is null in the report there); the table is `scene.render()` plus `gl.finish()` back to back, so the display's 60 Hz is out of it. This GPU (Apple, in Brave) draws the whole frame in a few ms, so differences are small; the draw counts are exact.

| | draw calls | sync frame ms |
|---|---|---|
| baseline (shadows, 3000 particle budget, shroud post-process) | 281 | 6.1 |
| shadow map off | 192 (-89: up to 36 casters, 6 meshes each, drawn into a 2048 map every frame) | 4.7 |
| particle budget 300 / 0 | 228 / 227 | 3.8 / 3.5 |
| render scale 0.75 / 0.5 | 225 | 3.4 / 3.5 (not fill bound here) |
| 2.4 M indices active for 47 units (about 43 k a unit), LOD1 models only in the pack | | |

On a GPU that is fill bound the render scale is the cheap cut, which is why it goes first.

## Adaptive quality

`AdaptiveQuality` (on by default; "Adaptive quality" on the 2050 options screen; `?aq=0` off, `?aq=1` forced; the .wnd options menu has no place for a switch and keeps the saved value). Ladder: scale 85, 70 percent (the floor since 2026-11-13, was 55), then no shadows, then half particles, then 20 percent particles. Steps down when frames average over 33 ms for 2 s, or at once for one frame over 250 ms; each step gets 1.5 s to show its effect. Steps back up after 20 s with the 2-second mean at or under `climbMs` (25 ms; it was `fastMs`, 18 ms, which a late game at 17 to 23 ms never held, on any rung) when the rung above is at the screen's own resolution or below; a step up to `full + MSAA 4x` or `supersampled 2x` keeps the `fastMs` bar (18 ms), as before. One level at a time, the wait doubling after a step up that did not hold and halving again for each calm time a step up then holds. The step up is a trial: the governor keeps the mean frame time of the calm period, and after the step and its settle time it measures the next `trialMs` (4 s); the step is kept when that mean is at or under `fastMs` (18 ms, frames at the display's own rate), or at or under `climbMs` AND no more than `upCost` (15%) above the calm mean, and is never kept above `climbMs` (three rungs each 14% dearer would otherwise walk 20 ms to 26 ms); anything else takes the step back, and the wait for the next try doubles (to its ceiling, 160 s), so a machine whose frames are bound by the GPU tries less and less often. A taken-back step says nothing on the HUD (the picture returns to what the player had) and is counted in `trialsTakenBack` of `snapshot()` (and in `steps.down`). A rung the governor climbed back to is held to a tighter slow bar: while the rung in use is better than the deepest one it has been on (by any path), the 2-second mean over `guardMs` (29 ms, at or above `climbMs` x (1 + `upCost`) so a kept trial cannot trip it) steps down instead of `slowMs`; that is an ordinary step down (the player is told, not counted in `trialsTakenBack`). On the deepest rung and below, and on a governor that never stepped down, the bar is `slowMs`. A rung the governor has stepped down off `upTries` (2) times in a match while it was a climbed-back rung (a trial taken back, a guard or memory step down each count; a step down for repeated stalls does not) is not climbed to for `barMs` (5 minutes) after the second failure, 10 after the third, 20 after the fourth (the count is not reset by the wait), so a battle that eases and returns cannot put the "Graphics lowered" line up every few minutes; a bar for the rest of the match left a battle that eased after an early fall on the soft rung for the remaining half hour of calm play, because the climb to `full` passes through it, so the wait grows instead (`barMs: Infinity` bars it for the match); the refusal asks nothing of the memory estimate and is not counted in `memoryBlocked`, `noteLoad` clears the counts and the bars, and a context loss, `resume` and switching the governor off and on do not; `snapshot().rungsBarred` is how many rungs are barred at the last frame. A game started or a save loaded in a page that already ran one calls `noteLoad(now)` (`beginGame`, at its start and again when the match is on screen): the start grace (8 s) runs again, so its loading hitches are not judged; the rung, the floor and the back-off stay. A step up that adds no render-size memory (shadows, particles) is never refused for the whole estimate being over the budget (solar.io's 2026-11-03 and 2026-11-10 reports: bottom rung at 60 fps for the rest of the match). Nor is any step up to `full` or below (`renderScale` 1 or less, one sample: 70% to 85% to `full`); only a step up to `supersampled 2x` or `full + MSAA 4x` is judged against the budget (solar.io, 2026-12-12). The memory budget steps down only from those two rungs, and stops at `full`: it never takes the screen's own resolution.

Each step down puts one line on the HUD's message plate for 5 s: "Graphics lowered to keep the game smooth. You can turn off Adaptive quality in Options." (the second sentence only in the 2050 game, whose Options screen has the switch). A step up, switching the governor off and a reload's `resume` say nothing. Before it, a cut was silent and read as a bug (solar.io 2026-12-11: "meadow flowers vanished", the ground-cover share of a lower rung). `QualityActions.steppedDown`, `qualityDownNotice` in `render/adaptiveQuality.ts`; to see it in a dev build, two stalls through the governor's own path step it down: `const q = __game.app.quality, t = performance.now(); q.frame(300, t); q.frame(300, t + 5)` (after the 8 s start grace).

Proof, heavy 2050 battle (40 a side) at 2274 x 1299, DPR 2, a full-screen shader emulating a slower GPU (`__game.perf.burn`, cost follows the render size like a fill-bound frame): governor off, **35 ms a frame**; governor on, the trace stepped scale 85, 70, 55 percent within 7 s and ran at **19 to 22 ms**, one more step (shadows off) at 24 s, **16.7 to 19 ms** (53 to 60 fps) from 34 s. Each step costs one hitch of about 100 ms (the render targets are reallocated).

## Issue report

`context.json` has a `graphics` block: GPU renderer, vendor, version (unmasked strings when the browser gives them; Brave reports "Brave"), render size and scale, CPU ms in `render()`, GPU ms where a timer query exists, draw calls, active meshes and indices, the memory estimate with its biggest rows, the quality level and steps, and the context's events with timestamps (`lost`, `restored`, `recovered`, `replaced`).

## Reports of 2026-10-23 (evening): black crates, a leak, and what we still do not know

Reports `20261023-220650` ("lost the graphics, it came back") and `20261023-220824` ("after the crash the crates are just black boxes"), tick 8466 and 10717, 2274 x 1299 at DPR 2. The first caught the recovery mid-way: `lost, restored, lost` inside 3.3 s, then a replaced context, `restored` x2, `lost` x2, `restored` x2, `recovered` after 11.4 s (3 passes). Memory estimate 1193 MB at the first report, 1455 MB after the recovery (compressed textures 142 to 152, 694 to 830 MB).

**Black crates: cause found and fixed.** The crates beside supply docks and under the flying gatherers (`gatherRig.ts`) use a `DynamicTexture`, a 2D canvas uploaded to the GPU. Babylon's own restore re-uploads whatever the canvas holds, and Chrome blanks a canvas kept in GPU memory when the GPU process is reset, so the re-upload is transparent black and a `StandardMaterial` multiplies its colour by the texture (emissive included): black boxes. Every canvas-drawn texture had the same exposure (smoke puffs, muzzle flash, pending-build icons, rank chevrons, click markers, the placeholder label, the editor's start badges). `packages/client/src/render/dynamicPixels.ts`: each painter calls `keepPixels(tex)` after its last drawing (a CPU copy of the pixels); the recovery's new `repaint` step (`GraphicsRecovery`, `app.repaintCanvasTextures`) puts the copies back after the layers rebuild **and after every one-by-one audit repair** (a texture's own `_rebuild` re-uploads the blank canvas again), and names any painted texture with no kept copy in the diagnostics. `tests/paintedTextures.test.ts` fails when a file creates a `DynamicTexture` without a `keepPixels`. `__game.ctx.blankCanvases()` does to every painted canvas what the browser does, `paintedSums()` reads them.

Browser proof (QA server 7131, `?game=2050&mapseed=7&mapsize=M&autopilot=hard`): blank the canvases, force a loss and restore. With the repaint switched off (the old behaviour) the crate texture read back from the GPU sums to 0 and the screenshot shows black boxes exactly like the report; with it, the crates are brown again (readback 1,059,030) and the explosion's puff and flash textures draw.

**A real leak, fixed: texture objects cloned per unit were never disposed.** `AssetContainer.instantiateModelsToScene(.., cloneMaterials)` clones each material and its textures (new `Texture` objects in `scene.textures`, sharing the container's GPU texture). `SkinInstance.clear` disposed the materials with `dispose(false, false)`, which leaves their textures registered. After four minutes of a 2050 skirmish (hard AI against hard autopilot, 35 live objects): 4729 `Texture` objects, 373 of them for one GPU texture; after the fix 424 for 34 objects, tracking the live units. This is JS-side (the GPU textures are shared, memory estimate unchanged), but every one of those objects is re-requested by Babylon's rebuild after a loss. `render/instanceTextures.ts` hands the copies to the skin, which disposes them with the instance (`tests/skinTextureLeak.test.ts`: 93 objects left over 30 units before, 3 after, the live unit's own).

**Why the context is lost: not found.** What the soak showed: GPU memory is not a leak but grows with every distinct unit type that appears (each brings its 4K UASTC textures, never evicted): 398 MB at 10 s, 920 MB at 140 s, 1.6 GB at 200 s, with a single 20 s burst of 60 new compressed textures (about 470 MB uploaded at once) when a new tech tier arrived. The resident set reaches solar.io's report's size (142 compressed textures) at about tick 7400. Crichton held 1.6 GB without a loss at a 1159 x 704 canvas, so size alone is not shown to be the trigger on a 4548 x 2598 one. solar.io's two plain-play reports before the fixes both show frames near 1 to 2 fps just before the loss (min 1 and 2.1), and in today's recoveries each `lost` follows a `restored` by about 2 s, which is when Babylon re-uploads everything. The new timeline shows the mechanism on crichton too: each burst of texture uploads is a stalled frame (memory 18 to 396 MB in 4 s with frames of 153 and 539 ms; +86 MB with one frame of 1179 ms), so a texture burst on a 4548 x 2598 canvas on solar.io's machine is the leading suspect for the 1 to 2 fps just before a loss, and the cheapest fix to try next is to stagger or pre-load the textures of the unit types a match can reach. The GPU process's own reason is not visible to the page. Not enough to name a cause, so the report now answers it next time: each `lost` event in `graphics.context.events` carries `facts` (`app.lossFacts`): page uptime, sim tick, memory estimate and its top rows, texture cache size, scene texture/mesh/material counts, render size, the quality step and how long ago the last step was (each step reallocates the render targets), the worst frame of the window, JS heap, visibility and focus, canvas count, how many WebGL contexts the page has made and how long ago (`render/glContexts.ts`), replacements so far, and a `timeline` of the last 40 s sampled every 2 s (memory, texture count, slowest frame, frames drawn; `render/gpuTimeline.ts`). Reading it: memory climbing or a texture burst right before the loss points at residency (then evict or stagger texture loads); a stalled frame points at the GPU watchdog (then cut fill cost); a new context made seconds before points at a context count problem; a quality step just before points at the governor.

## Reports of 2026-10-25 (XL 8-player map, 2K textures): a 3.8 GB JS heap, three losses and a black minimap

Reports `20261025-154343`, `-154545`, `-154742`, `-154825` (Apple M5 Max, Chrome, 2274 x 1299 at DPR 2, seed 605043955). The loss facts showed `jsHeapMb` 3850 -> 4643 and "uncompressed textures 75 / 999.8 MB" (13.3 MB each), which the unit art (all UASTC KTX2) cannot be. Measured on crichton (Agent Brave, QA server from a worktree, `?game=2050&mapseed=605043955&mapsize=XL&mapsettings={"players":8}&autopilot=hard&aq=0`, the same seed, 8 players, AI on every slot) with CDP heap snapshots and a walk of the engine's texture cache.

**The uncompressed textures are the team-paint masks.** Each team-painted part has a 4096 x 4096 mask PNG (`houseColorApply.ts`, stored R8 since 2026-10-23: 22.4 MB with mips), and the game textures are shipped at 2048 (`tools/ship/ship.config.json` `maxSize.game`), so every mask was four times finer than the albedo it paints. 60 masks in a 24-unit-type battle; 75 in solar.io's report. No other uncompressed row is large (the shadow depth map 16 MB, the 540 x 540 float terrain table 4.4 MB, the rest under 2 MB).

**The JS heap was the same masks.** `HouseColorizer.decoded` kept the decoded RGBA of every mask PNG for the life of the unit type (64 MB at 4096), and the R8 copy Babylon keeps to rebuild the texture after a loss is another 16 MB. Snapshot of the XL game at tick 2063 (21 unit types, 13 masks): 17.2 M heap nodes, 1526 MB of `JSArrayBufferData`: **16 x 64 MB = 1024 MB decoded RGBA, 18 x 16 MB = 288 MB R8 copies**, 164 MB of KTX2 source bytes. `performance.memory` said 1606 MB. At solar.io's 75 masks this is the 3.8 GB.

| tick 2063-2171, 21 unit types, 13 masks | before | after |
|---|---|---|
| JS heap (`performance.memory`) | 1606 MB | 639 MB |
| decoded-RGBA cache of masks | 784 MB (of 1024 in the snapshot) | 0 |
| mask copies Babylon keeps | 208 MB (16 MB each) | 52 MB (4 MB each) |
| mask textures on the GPU | 13 x 22.4 = 291 MB (4096 R8 + mips) | 13 x 5.3 = 69 MB (2048 R8 + mips; "uncompressed textures" row 95 MB in all) |
| snapshot total (24 unit types, 4 minutes into a fight) | n/a | 1399 MB: 978 MB native buffers (57 masks x 4 MB = 228, KTX2 source bytes 326 on 137 textures, model geometry), 149 MB heap numbers |

**Changed.** `packages/client/src/render/houseColorApply.ts`: a mask is decoded without being cached (`decodeUncached`), reduced by 2 x 2 means while it is wider than the albedo it paints (`maskStoredSize`, `halveChannel`; `MASK_MAX_SIZE` 2048 when the albedo has not loaded), and stored R8. Zero Hour's recoloured textures keep the cached decode (a few colours of one small picture).

**Not changed, and why.** The KTX2 source bytes (3.5 MB a texture, 326 MB on 137 textures here) are what Babylon rebuilds the texture from after a loss: their URL is `data:pack:...`, which cannot be fetched, so freeing them would need a re-read from the pack before Babylon's rebuild, which is synchronous. About 2.1 M `Vector3` and 6.7 M heap numbers (130 MB) are alive in both snapshots and were not traced to an owner. The masks are now 5.3 MB each, 60 of them 320 MB in the heavy fight; halving them again would soften the paint edges.

### The governor after a loss

solar.io's sequence: a step (to "full + MSAA 4x") 175 ms before the first loss, a burst of +105 MB of textures ten seconds before, then three step-ups back to supersampled 2x (2.5 GB in all), 11 step-downs to 0.55 scale and a third loss. `adaptiveQuality.ts`:

- **Ceiling after a loss.** `noteLoss()` (called by `GraphicsRecovery.onLost`, after the loss facts are read) sets the session's best rung to the one below the rung in use, and never the top: loss at 2x gives "full + MSAA 4x", loss there gives "full". Taken with the first frame after the recovery (the context is gone at the loss). A second loss before that frame does not push it further. Nothing lowers it again. Ignored when the governor is off.
- **Memory budget on steps up and down.** A step up to `supersampled 2x` or `full + MSAA 4x` is refused when the estimate after it would pass the budget (`memoryBudgetMb`, 1900 MB since 2026-11-13, was 1100; docs/decisions.md): the estimate plus the size-bound rows (render targets and the canvas buffers, `sizeBoundMb` in `gpuAudit.ts`) grown by the step's pixel ratio squared and sample ratio. A step up to `full` or any rung below it is never refused for memory, and an estimate over the budget steps down only from `supersampled 2x` or `full + MSAA 4x`, to `full` and no lower (solar.io, 2026-12-12, "Keep full resolution": in a late game the textures alone are 2.3 to 2.7 GB, over the budget on every rung, and the old walk to 70% freed about 140 MB of it, 5%, for a softer picture and then refused every step back; `docs/qa/aeryn-soak.md`). From 2026-11-08 to 2026-12-12 the budget also stepped down through 85% and 70%. 1100 is under the smallest estimate any of solar.io's loss reports carried (1193 MB, `20261023-220650`; 1670 on 2026-10-25). The estimate is asked only when a step up is due, and again 5 s later if refused.
- **Holds.** Frames are not judged for 8 s after a recovery (`recoveryHoldMs`) and for 6 s after a jump of 80 MB or more between two timeline samples (`burstMb`, `burstHoldMs`): a texture burst's one long frame and the rebuild's recompiles are not load.

Tests (each broken, a named test failed, put back): `adaptiveQuality.test.ts` ten mutants: no floor enforcement (3 failures), `noteLoss` doing nothing (3), a floor that compounds on a repeated loss (2), a step up that ignores the floor (the first loss test; it first survived and the test now asserts the log never sets the 2x rung again), no memory budget, memory growth ignored, no hold (2), no burst detection, no recovery hold, the estimate asked every frame. `graphicsRecovery.test.ts`: `onLost` never called, called before the facts, errors escaping. Browser: loss at "supersampled 2x" on a small map with `aq=1` ends at "full + MSAA 4x", render 2108 x 1280, floor 1; with the `onLost` line removed it stays at "supersampled 2x".

### The 7 fps after the recovery: did not reproduce on crichton

XL 8-player map, 24 unit types fighting, render scale 0.55: frames 16.7 ms (p95 17.8, max 24.6), render CPU 4.2 ms before a forced `WEBGL_lose_context` loss and restore, and 16.7 ms (p95 19.3, max 22.9), 4.8 ms after; memory estimate 963.7 MB before and after, 250 textures before and 251 after, no orphaned copy, GL audit clean, recovery 1.8 s in 2 passes. (Right after a spawn burst the same page showed p95 392 to 724 ms and 59 ms of CPU in `render`, with animation evaluation the largest self-time rows in a CPU profile: loading, not a leftover of a recovery.) So the report's 7 fps at 4 ms of CPU, at a heap of 4.6 GB and 2.5 GB of GPU memory on a 6530 x 3828 target, is not shown to be a recovery defect; the leading explanation is memory pressure on that machine, which the mask change and the ceiling remove. **This rests on crichton only.**

### The black minimap after a recovery

The minimap's baked terrain and its fog picture are canvases drawn once (the fog only when the shroud changes). Chrome blanks a canvas it holds in GPU memory when the GPU process is reset, as it does the painted textures above, so the radar drew its dark backdrop and nothing on it. `Minimap.repaintAfterLoss()` (called by `App.repaintCanvasTextures`, so after the layer rebuild and after every one-by-one repair) paints the terrain again from the kept `MinimapImage` and forgets the fog revision. Browser (small map): terrain canvas byte sum 32,429,213, 264 after `__game.ctx.blankCanvases()` (which now blanks the minimap's canvases too), 32,429,213 after a loss and recovery; with the call commented out it stays 264. `tests/minimapRepaint.test.ts` (a fake canvas whose `clearRect` blanks it): two tests, each failed by removing its half of `repaintAfterLoss`.

### Checks run

`scripts/context-loss-check.mjs code 2050` on the QA port, three sequences (quick x3, restore->lose, the report's order with no float render): all pass their functional checks (recovery done, battlefield not black and within 0.1 of before, picking, click selects, tick advances, GL audit clean, shroud/shadow capabilities) ; the third reported 4 orphaned 2048 KTX2 textures at its 30 s mark on a loaded machine and 0 twenty seconds later (a late KTX2 decode landing after the purge's 30 s window; not compared against a build without this change). The other four sequences (half float, mid-recovery, never restored, hidden page) were not re-run: nothing in this change touches them.

## Orphans and the second pass: the real cause (2026-10-26)

`context-loss-check.mjs code 2050` and `code zh` failed intermittently on two gates while the picture passed: **orphaned textures** (model `.ktx2` textures in Babylon's cache that nothing referenced, a few to 66) and **more than one recovery pass**. Measured before any change, 2050, 8 runs of all seven sequences: **7 of 8 runs failed** (orphans in 6, a second pass in 7; 17, 26, 6, 1 to 8 orphans a run). The "1 run in 4" in the earlier notes was a quieter machine.

**What the orphans were.** Not copies left by a late load and not textures held by a disposed instance (the `textureLeaks.ts` purge freed 14 to 61 of them every run and the same number came back). The detail the QA hook now prints (`__game.ctx.orphans().detail`: url, references, sampling, and every twin with whether it is referenced) showed each orphan as a ready, `_references` 1, same-URL, same-size twin of a referenced texture. That is a **proxy of Babylon's rebuild that was put back into the cache after it had left it**:

1. `_rebuildInternalTextures` runs on every `restored` event and calls `_rebuild()` on every entry of the engine's texture cache. For a URL texture T that creates a proxy P (a new internal texture, in the cache, same url) which decodes the KTX2 for seconds; when it ends, `P._swapAndDie(T)` moves the GL object into T and takes P out of the cache.
2. With `quick x3` (and the report, mid-recovery) a second restore comes while P is still decoding. The cache now holds T and P, so P is rebuilt too (a proxy P' of the proxy), and T gets a second proxy P2.
3. When P' ends, `P'._swapAndDie(P)` runs `if (cache.indexOf(target) === -1) cache.push(target)`: **P is back in the cache, ready, with a GL object, and nothing references it.** That is the orphan. (The same line resurrects a texture that was disposed while its load ran, the "held only by a disposed instance" case.)

**What the second pass was.** The same stale requests. P, started in the earlier context, ends first and the load's callback sets `T.isReady = true` while P2 is still loading and P's GL object is from a context that is gone; or P ends after P2 and replaces the good texture with the dead one. The recovery's audit waits for `isReady` false, so it saw "ready" textures that were not textures (`graphics: audit found 6 problem(s) after attempt 1: texture ...`) and rebuilt them one by one: pass 2. Never a legitimate repair, always the loser of a race.

**Fix.** `apps/game/src/render/textureRebuildGuard.ts`, installed once by `GraphicsRecovery`, patches `InternalTexture.prototype`: `_rebuild` numbers a texture's requests and tags the proxies it made, and does nothing on a proxy that is still loading (its texture is rebuilt on its own); `_swapAndDie` of a proxy whose request was replaced, or into a texture whose last reference is gone, frees the proxy and its GL object and changes nothing else, and keeps the texture not-ready until the newest request ends. A proxy someone else also holds is left to Babylon's behaviour. The `textureLeaks.ts` purge stays as a backstop for copies from other causes.

**Not a leak, a measurement race (Zero Hour).** The Zero Hour runs also showed one or two orphans that were a raw RGBA nearest texture of 68, 80, 92 or 144 texels with no url and no twin. They were a skeleton's bone-matrix texture (4 texels a bone): `__game.ctx.orphans()` built its live set, then awaited the skin containers' promises, and the AI spawned a unit meanwhile, so a texture created after the live set was judged against it. The hook now awaits first and builds the set after, in one synchronous stretch.

Results and evidence are below; test: `apps/game/tests/textureRebuildGuard.test.ts`.

### Results of the guard (all on crichton, Agent Brave, Apple GPU; not the VM browser)

`scripts/context-loss-check.mjs`, all seven sequences, a fresh page per run, 1400 x 800.

| | before | after |
|---|---|---|
| 2050, runs failing | 7 of 8 (orphans in 6, a second pass in 7) | 0 of 10 (and 9 of 10 clean in an earlier set of 10, the one failure a picture gate while the machine was loaded) |
| Zero Hour, orphan gate | 1 of 10 runs (the bone texture race below) | 0 in about 30 runs since the hook fix |
| Zero Hour, second pass | 0 of 10 | 0 |

Zero Hour runs still fail now and then on gates unrelated to textures (a real click selecting no unit, "Restoring graphics" note not seen, sim tick not advancing, frames after a hidden page), in the baseline too; they follow machine load and tabs left open by other agents. Mutation: with the guard not installed, 5 of the 7 tests in `textureRebuildGuard.test.ts` fail (second rebuild leaves two cache entries, newest request not winning, older load replacing the newer one's GL object, disposed texture put back); the browser check is the other half (before column). A QA page left open by a killed loop also slows later runs: close tabs on every exit.

## Texture leak stress and the dark view after "recovered" (2026-10-28)

Reports `20261028-173434`, `-174506`, `-174630` (pilot build `dfb6abad`, Apple M5 Max, 2274 x 1299 at DPR 2): 16 losses in 15 minutes, then a dark 3D view with the HUD at 60 fps. `dfb6abad` has `271b9b4d` (disposed-effect audit fix) and not `292b33fd` (`textureRebuildGuard`).

**What the reports say.** The loss facts of the three reports are one timeline. Texture cache: 448, 629, 1353, 4915 entries across four loss/restore pairs inside two minutes while the scene held 1224 textures throughout; "compressed textures" 155, then 310, then 2505 (11.2 GB estimated); the "uncompressed" row went 259, 440, 1009, 4571 at a flat 401 MB (entries with no size yet: the unfinished proxies of Babylon's rebuild). The last event is `recovered, 6 pass(es), 72137 ms, audit still reports problems`, with the recovery state `ok`. Two faults: (1) every restore rebuilt every cache entry including the unfinished proxies of the earlier restore, so the cache multiplied (about 3 times a restore) and each proxy decoded a 4K KTX2 again; (2) after `maxAttempts` the recovery accepted an audit that still failed, reported `ok`, and nothing ever looked at the engine again.

**Reproduced on the pilot build, in the VM browser** (`docs/qa/vm-browser.md`; a 1600 x 1000 page, a 3200 x 2000 canvas; the VM's paravirtual GPU, not the M5 Max). 20 distinct 2050 unit types spawned (109 to 111 compressed textures, 477 to 483 MB, the size of solar.io's first report), the sim paused so no AI adds a unit type, then forced losses in five patterns in turn: a single loss and restore; a loss, a second `webglcontextlost` 1 ms later, a restore, a second `webglcontextrestored` 1 ms later; a loss while the settle window is open; a loss while the rebuild's KTX2 decodes are in flight (66 to 190 loads pending at the second loss); and a storm of six loss/restore pairs 100 to 450 ms apart. After each cycle: recovery completed, texture cache, compressed count and MB, scene textures, orphans, the picture against the frame before the loss, the recovery's own audit.

| | `dfb6abad` (pilot) | main |
|---|---|---|
| cache, cycles 1 to 4 (single, double, in settle, mid-rebuild); start 220 | 220 to 220, 220 to 279, 220 to 248, 220 to 248 (varies run to run) | 219 at every cycle (start 219) |
| orphaned textures, peak in a cycle | 0, 59 to 109, 25 to 82, 0 to 80 (a leak in every run; the `textureLeaks` purge frees them within seconds, which hides it from a reading taken later) | 0 at every cycle |
| storm x6 (cycle 5) | cache 2381 to 3946, compressed 859 to 1049 (3.9 to 4.9 GB), orphans 750 to 940, `audit` false with state `ok` in 3 of 3 runs, picture median tile distance 12.6, 61, 107 (limit 10), detail 0.42 to 1.13 of before | cache 219, compressed 111, orphans 0, audit true, median 0.4 to 1.2, detail 0.98 to 1.01 |
| the next cycles | cycle 6: cache 1473 to 3315, compressed 1054 to 1948 (4.9 to 8.7 GB), recovery 10 to 22 s; cycle 7: compressed 1054 to 3141 (14.6 GB); cycle 8: recovery 40 s with the picture at median 62 and detail 0.57, or not finished in 60 s with 0 of 2610 samples drawn; cycle 9 (last run): cache 30,552, compressed 7231 (33 GB), orphans 5624, picture median 69; then the page stopped answering (in two other runs the tab died) | unchanged: cache 219, compressed 111, 483 MB, 20 cycles |
| peak texture cache inside a cycle | 12,932 to 30,589 entries (59 to 139 times the start) | 332 (single), 667 to 737 (storm), back to 219 when the decodes end |

The pilot's numbers (cache 4915, 2505 compressed textures, 11.2 GB, a 72 s recovery, a dark view with the recovery at `ok`) are what this loop does to the pilot build: compounding proxies, a recovery that waits for them, an `ok` with the audit failing. **Main does not grow**: it passed every run of the gate in its final form (20 cycles with 20 unit types, three runs; 10 cycles with 60 unit types, 255 compressed textures, 1.1 GB, in the rapid mode that does not wait for the loads between cycles, two runs; 8 cycles with 60 unit types), and the texture cache, the compressed count and MB, the scene's textures and the orphan count were identical in every cycle of the runs with the world paused. Three earlier 60-unit rapid runs on main failed only the growth bounds and the picture gate, because the AI built new unit types meanwhile (+19 compressed textures, +259 scene textures, no orphans) and a frame taken the instant a recovery said `ok` still lacked detail: the check now pauses the sim and waits a second for the shaders. So `292b33fd` covers the leak. It does not cover a recovery that ends with a failing audit, below.

**The dark view after "ok": cause.** On the pilot build the storm leaves `audit.ok` false at the end of a recovery that reports `ok` (cycle 5: `audit False`, picture median 61 to 107, detail 0.42 to 0.65). `GraphicsRecovery.finish()` accepted an audit that still reported problems after `maxAttempts` passes and went back to drawing, with nothing to retry: framebuffers of the shroud and shadow passes, effects and textures of a half-rebuilt engine draw a dark view while the HUD runs at 60 fps. Changed (`graphicsRecovery.ts`): when the audit still fails after the passes, the host is asked for **one** fresh canvas and context for that loss (`maxEscalations`, default 1; the path of a context that never comes back), the recovery on it is judged by a clean audit like any other, and the problems are named in the `replaced` and `recovered` events (the report had only "audit still reports problems"). `Scene.adoptFreshContext` now takes the old canvas's listeners off and releases the abandoned context (`WEBGL_lose_context`), so its GPU memory is not held until the canvas is collected and a browser dropping its oldest context cannot reach the engine as a loss of the new one. This is a defence against settling for a broken engine, not against a loss of the GPU.

Tests (each mutant failed a named test): unit, `graphicsRecovery.test.ts`, `maxEscalations` 0 fails the escalation test and the once-per-loss test; the counter not advanced fails the once-per-loss test (the context would be replaced again and again). Browser: the `audit escalation` sequence injects a fault into the first three audits (`__game.ctx.failAudits(3)`); with the escalation it ends on a new canvas and context, one pass, audit clean, picture median 0.6, detail 1.00, a click selects a unit; with the escalation off the same sequence fails with `no new canvas and context was made`, `the recovery needed 3 passes` and `the recovery finished with the audit still reporting problems`.

**The gate: `texture stress`.** `scripts/context-loss-check.mjs ... --only 'texture stress'` (opt-in, it takes minutes), options `--cycles N` (20), `--units N` (80; 20 resembles solar.io's first report), `--rapid` (no wait for the loads between cycles, a second for the shaders to compile). It fails on: a recovery that does not finish in 60 s; a recovery that is `ok` with its audit failing; the picture of a cycle (tiles and edge energy, as above) or under 70 percent of samples drawn; more than 2 orphans at once in any cycle or at the end; the texture cache over 6 times its start while a cycle runs (a rebuild puts one proxy per texture in it per restore: 1.5 times for a single loss, 3.4 for the storm on main, 59 on the pilot build); the texture cache, compressed count and MB, scene textures growing over the cycles past 12, 10, 80 MB, 80 against the reading before the first loss. A page that stops answering is a failure with the cycles so far, not a hang (`scripts/qa/vm-browser/cdp-page.mjs` gives every call 120 s). The VM browser has no Playwright: `run` drives it over the DevTools protocol; `code` prints the function for Agent Brave.

```
node scripts/context-loss-check.mjs run 2050 --base http://127.0.0.1:<qaPort> --only 'texture stress' --cycles 20 --units 20   # CDP_URL from vm-browser.sh up
node scripts/context-loss-check.mjs code 2050 --only 'texture stress' --cycles 12                                              # for browser_run_code_unsafe
```

Fail then pass, 2050, 20 units: `dfb6abad`, final script: `the texture cache reached 30589 entries (139.0x the 220 before the first loss, limit 6x)`, `up to 5624 orphaned textures at once (limit 2), per cycle: 0 84 25 0 940 817 1070 5045 5624`, `compressed textures grew by 7122`, `compressed MB grew by 32847`, `cycle 5 (storm x6): the recovery reports ok but its audit still reports problems`, `cycle 8 (loss in settle): picture: median tile colour distance 62.1`, `page did not answer in 120000 ms (after 9 cycles)`. An earlier version of the loop without the storm, 20 cycles: `up to 109 orphaned textures at once (limit 2), per cycle: 0 109 25 13 0 49 9 4 0 27 14 4 0 30 16 0 0 26 48 0`. Main, same script: pass (cache 219, compressed 111, 483 MB, scene 504, orphans 0 and an audit that is clean in all 20 cycles).

**Not shown.** The VM's GPU is not the M5 Max: a real exhaustion of GPU memory, the GPU process's reasons for the first loss and decode times at the pilot's size are not reproduced; the dark view is reproduced as the state a failed audit leaves, not as the pilot's exact GL errors. The in-flight cost of a storm on main is real and bounded: each restore starts a decode of every texture again, the stale ones are freed when they end (3.4 times the cache for six restores), and the newest request waits behind them in the worker queue. Cancelling stale decodes needs a change in the KTX2 worker pool and was not attempted. A frame drawn the instant a recovery says `ok` shows about half its detail (edge energy 0.59, the next frame 0.98): shaders still compiling; the check waits a second.

### First-loss pressure at solar.io's size (assessment, nothing changed)

Report `20261028-173434`: first loss at `full + MSAA 4x` (level 1), estimate 1123 MB (96 compressed textures 420.5 MB, 72 uncompressed 244.8, render targets 69.5, vertex buffers 54), 203 cache entries, JS heap 1260 MB, `memoryBlocked` 9 (nine step ups to `supersampled 2x` refused), worst frame 108 ms, last step 68 s before, memory flat for 40 s before (no burst). Memory estimate of the game at **2274 x 1299 CSS pixels at DPR 2** (VM page of exactly that size; the same 35 compressed textures, 145 MB, in every row, so only the size-bound rows differ), `__game.ctx.memory()` after setting each rung:

| Rung | canvas | render target colour + depth | canvas colour + depth/stencil | size-bound | total here | total at solar.io's first-loss residency |
|---|---|---|---|---|---|---|
| supersampled 2x | 6615 x 3779 (25.0 MP, the cap) | 135 + 129 MB | 95 + 95 | **455 MB** | 691 | about 1211 |
| full + MSAA 4x | 4548 x 2598 (11.8 MP) | 208 + 70 | 45 + 45 | 367 | 603 | **1123** (the report) |
| full | 4548 x 2598 | 72 + 70 | 45 + 45 | 232 | 467 | about 988 |
| scale 85 percent | 3865 x 2208 | 57 + 55 | 33 + 33 | 177 | 412 | about 932 |
| scale 70 percent | 3183 x 1818 | 44 + 42 | 22 + 22 | 130 | 366 | about 886 |
| scale 55 percent | 2501 x 1428 | 33 + 32 | 14 + 14 | 92 | 328 | about 848 |

The 55 percent row equals the rows of report `-174506` (33, 32.2, 13.6, 13.6), so the estimate at this size is the one the game reports. The last column adds the report's non-size memory (1123 minus the 367 MB size-bound of the rung it was at: 756 MB).

- **The budget did its job on the way up and nothing on the way down.** At that residency a step up to supersampled 2x reaches about 1211 MB, over the 1100 MB budget (`adaptiveQuality.ts`), and was refused nine times. The rung already held, `full + MSAA 4x`, was at 1123 MB, also over the budget: the budget is checked on steps up only, so a rung held while textures grow past it stays until frame times force it down. `full` would have been about 988 MB.
- **Is the top rung a pressure at his size?** It is 455 MB of render targets and canvas, 88 MB over `full + MSAA 4x`, 223 MB over `full`, on 25 MP (2.1 times the screen's own 11.8 MP; the 25 MP cap, not the 2x, limits it at DPR 2). In the first report it was never reached, so it did not cause the first loss. It would be the next rung to push a 1.1 to 1.3 GB estimate over, and at DPR 2 its extra pixels are beyond the screen's density.
- **Recommendation (numbers above; not applied).** (1) At a pixel ratio of 2 or more, make `full + MSAA 4x` the top rung and drop `supersampled 2x` (-88 MB from the top; what it costs the look only solar.io can judge). (2) Count the budget on the way down as well: step down one rung when the estimate stays over 1100 MB for 10 s (here `full + MSAA 4x` to `full`, 1123 to 988 MB), so a held rung cannot sit over the line while textures grow. (3) MSAA 4x at DPR 2 is optional: its 136 MB of extra render target colour buys little on a screen already at 2 pixels per CSS pixel. None of these is shown to prevent a loss. The first loss itself (a GPU reset on a 1.1 GB estimate with 22 canvases on the page and a 108 ms frame) is still unexplained; the next report carries the audit's problems in its events.

## The first loss: what the games have in common, and the soak (2026-10-31)

Fifteen games in the reports. The two with facts for their first loss (`20261025-1543`, `20261028-1734`) both lost the context on `full + MSAA 4x`, at 467 s and 379 s of page time, on Chrome, with an estimate of 1,123 to 1,670 MB. The clean long games were on other rungs: 18 and 11.5 minutes at supersampled 2x on Chrome, 16 minutes in Brave. Aeryn has 128 GB, and frame times were normal up to the loss, so exhausted memory is not the lead. Two losses are not proof, and Chrome against Brave is not separated: one game in Brave. No `.ips` file on aeryn covers the 10-28 loss; the system log held nothing for it by the time it was read, three days later.

Changed: no multisampled rung at a pixel ratio of 2 or more (`ladderFor`; solar.io picked this of the three options). `?quality=<rung name>` pins a page to one rung of the whole ladder. A `lost` event's facts add the browser's status message, GL errors seen by the two-second sample, and the user agent (`render/lossEvidence.ts`). The first loss of a page files its own report 20 s later (tag `graphics`, notes "Automatic report"). Since 2026-12-24 only private builds file it (`docs/formats/report.md`).

A page cannot read the GPU process's reason for a reset, so the reproduction is the soak: `docs/qa/aeryn-soak.md`.

The soak of 2026-10-31 did not reproduce it: two hours on aeryn, Chrome and Brave, pinned to `full + MSAA 4x` and on the governor, real art, 10.5 to 13M indices at the median and 16.6M at peak, an estimate up to 1.8 GB, no loss on any of 12 pages. So load, memory, MSAA alone and the browser do not explain a loss, and removing the MSAA rung is not shown to fix one. What solar.io's games had and the soak did not: a production build served over HTTPS, a person's input, art arriving during play (the soak fetches it first), and his own browser profile. In both first losses the worst frame of each two seconds rose from 18 ms to between 19 and 60 ms over the last 15 s or so; the soak sampled a mean, so it cannot say whether it saw the same. The next instrument is the recorder in solar.io's own game, once it is deployed.

A separate problem in the same reports: after the first loss they cascade, 16 losses by the end of `20261028`, and that game's estimate reads 11.9 GB after a recovery (2,505 compressed textures, against 310 in the report before). Whether that is real or a count that a recovery does not reset has not been looked at.

## A cascade: save, reload, resume (2026-11-02)

Report `20261102-184215` (solar.io: "unplayable", two minutes without graphics, then again): the first loss had no restore, the recovery made a fresh canvas and context 3 s later, and the context was lost again about 2.5 s after each restore, four times in 20 s, `recoveries: 0`. Brave's GPU process never restarted. Forced losses at the same load recovered in 4.3 s each, and a replay of his game on a fresh page did not lose the context, so the trigger is unknown and the in-place rebuild keeps failing while it goes on. A single loss still recovers in place, as above. When the losses keep coming, the page now gets solar.io back to his game another way.

- **Trigger** (`render/lossCascade.ts`, called from `GraphicsRecovery.lost()`): three losses inside 60 s, the first and the last at least 4 s apart. Counted whether or not a recovery finished between them. The 4 s span keeps one desktop switch (several events within a second or two) from counting; the 60 s window is wide because a rebuild between two losses took up to 56 s in the dev server. solar.io's report trips it at the third loss, about 8 s in. `RecoveryOptions.onCascade` gets `{losses, spanMs}`; a host that throws does not stop the recovery in place.
- **Save** (`App.reloadToRecover`, `SaveService.saveForReload`): the sim runs in its worker, so the save is the ordinary capture (checkpoint, camera, selection, groups, speed) written under its own id `<game>-recovery`, titled "Graphics recovery" (kind `autosave`, no thumbnail). The quicksave and the three autosave slots are not touched. A save already being written is waited for (up to four tries a second apart). The note reads "The graphics keep failing. Saving your game and reloading the page…".
- **Reload and resume** (`save/contextResume.ts`, `main.ts`): the page leaves a marker in `sessionStorage` (one tab, survives `location.reload()`) and reloads. When the next page is up (`ready`), it takes the marker (once; ignored when stale after 5 min or another game's) and loads that save through `SaveService.load`, so whichever launcher started the game (2050 shell, Zero Hour) restarts it, the replay or checkpoint restore reaches the save tick, and `loadView` puts the camera back. It then says "The graphics kept failing, so the game was saved and the page reloaded. You are back at m:ss." for 14 s; if the load is refused it says the save is in the list as "Graphics recovery".
- **No loop**: at most 2 cascade reloads in 10 minutes per tab (`MAX_RELOADS`, `RELOAD_WINDOW_MS`, history in `sessionStorage`). Past that, or without session storage, or with no game that can be saved (menu, finished game), or when the save fails, the page logs `graphics: N losses in S s, not reloading: <why>` in the diagnostics and keeps recovering in place.
- **Not done on a single loss**: nothing changes; `onCascade` is not called.

Tests: `apps/game/tests/graphicsRecovery.test.ts` ("a cascade of losses asks the host to save and reload": solar.io's timeline fires once at the third loss; a single loss, a flurry inside 2 s and losses 90 s apart do not), `contextResume.test.ts` (marker taken once, stale and other-game markers ignored, the cap, a refusing store, the resume's words), `save/saveService.test.ts` (`saveForReload` leaves the quicksave alone and loading it restores the view).

Browser run (QA dev server 7131, `?game=2050`, a Small 2-player skirmish started from the shell, losses forced with `__game.ctx.lose()/restore()`, Agent Brave, Apple GPU):
- one loss + restore: recovered in place (`recoveries 1`), same page, no marker, no reload.
- three losses 2.7 s apart: `graphics: 3 context losses in 48.7 s` (the dev server's first rebuild was slow), the note appeared, the page reloaded (`navigation type: reload`), and the game came back loaded from `2050-recovery` by checkpoint, `lastLoad.tick` 2693 (the tick the save was taken at; the sim had run on while the graphics failed), running and unpaused, camera `{x 1626.999, y 559, zoom 612, yaw 0}` identical to the camera set before the losses (the page was moved off the default view first). The marker was consumed; the history held one entry.
- the toast text was read from the DOM by calling `resumeAfterReload` with a marker on the live page: "...You are back at 1:29."
- a further cascade with two reloads in the history: `not reloading: the page already reloaded for this twice in the last ten minutes`, same page, recovery in place carried on to `ok`.
- a cascade on a game that had ended (defeat): `not reloading: there is no game that can be saved`.
Not run in a browser: the Zero Hour (`.wnd`) shell path (the same `SaveService.load`; typecheck only), and a reload that itself keeps losing the context beyond the cap's unit test.


## A game left behind its whole model set (2026-11-02)

solar.io: "the game is unplayable": five minutes of play, then about two minutes for the graphics to recover, then a second loss. The soak (`scripts/qa/aeryn-soak/soak.mjs --replay --games N`) loading one save into one page showed every game keeping 29 textures, a mesh and about 85 MB of the GPU estimate (JS heap 0.8 to 2.7 GB over six games); his page that lost the context had 43 `<canvas>` elements against 22 in a fresh game.

Cause, found by tagging every texture with the stack that made it and listing the ones from game 2 that were still alive after game 3 (a QA dev server on the `argent-1v1-hard-mid` test save, `?mods=off&quality=full&aq=0`, real 2050 art):

- `beginGame` replaced `this.units` with a new `UnitLayer` and cleared `skinTemplates` without disposing either. The old layer's bar, ring, flash, chevron and icon materials (each with a `DynamicTexture` and its own canvas), its puffs, and every `SkinTemplate` (the decoded glb containers with their meshes, materials and textures, the colouriser's recoloured and mask textures, the blob URLs) stayed in the scene. `App.dropUnits()` now disposes both (`UnitLayer.disposeAll`, `SkinTemplate.dispose`); `showBackdrop` (the 2050 menu's backdrop) goes through it too.
- `SkinInstance.setupBelts` and the Zero Hour tread setup called `Material.clone`, which clones the material's textures as well; the albedo copy was replaced and never freed, and the others stayed with `dispose(false, false)`. A tracked unit left three or four textures every time it was built, within a game as well as between games. `ownMaterial` frees the albedo copy and hands the rest to `clonedTextures`.
- `whiteTexture` (the 1x1 stand-in the terrain, road, water, cloud and snow materials bind) made four new textures per map load. It is one per scene now.

Measured (one tab, six consecutive loads of the save, each read 10 s after the load): texture cache 169, 171, 174, 166, 174, 173 (before the fix 153, 201, 242, 283, 327 for five loads); `scene.textures` 353, 351, 354, 346, 354, 353 (219, 304, 353, 387, 423 before); meshes about 495 flat (390, 579, 628, 741, 823 before); canvases 27 every time. Four cycles of exit to menu and the setup screen: 54 cache, 158 meshes, 92 textures, 4 canvases, unchanged each cycle. One material still appears per game (153 to 159 over six); not chased.

Tests: `packages/client/tests/map/whiteTexture.test.ts`, `apps/game/tests/skinBeltLeak.test.ts` (fails on the old code with 45 textures held against 5). Not covered: the aeryn soak itself (the real GPU and the memory estimate there); on hoth's Brave the estimate swings 430 to 780 MB with how many units are alive, so the texture and mesh counts are the evidence.

## The flight recorder: telling the kinds of loss apart (2026-11-06)

Report 20261103-200534 (the last aeryn crash) named neither the loss kind nor what happened in the 15 s before it: 45 canvases, an estimate of 1,037 MB, a JS heap of 1,610 MB, a worst frame of 277 ms, about 40 new textures 30 s before the loss. It could be the GPU process going, Chrome dropping the oldest of more than 16 WebGL contexts (no event reaches the page for that), one context reset, or a tab crash that no report can come out of. The recorder (`apps/game/src/flight/`, installed first thing in `main.ts`, in the production build too) keeps what is needed to say which, and persists it so a tab crash or reload keeps it.

| Question | Answer in the report | Code |
|---|---|---|
| What kind of loss? | `graphics.flight.verdict.kind`: `gpu-process-lost` (every live context lost within 1 s), `evicted` (the oldest of 16 or more), `single-context-lost`, `partial-loss`, `sole-context-lost` (the page had one context: a GPU process loss and one reset look the same), `webgl-blocked` (lost, and the browser then refused a new context), `forced-by-page` (`loseContext()` was called: the QA hooks, the recovery replacing a context), `none` | `lossKind.ts` |
| Which contexts, and when? | `contexts[]`: id, role, canvas size, made at, lost at, restored at, found only by asking (`silent`), status message | `canvasRegistry.ts` wraps `getContext`; polls `isContextLost()` every 500 ms because an eviction may send no event |
| Is the browser still giving WebGL? | `probes[]`: a 1x1 throwaway context asked for at +50 ms, +1 s, +5 s, +20 s after the first loss, then released; skipped when 15 or more are live (making one would evict another) | `flightRecorder.ts` `probe` |
| What are 45 canvases? | `canvases.roles[]`: per role how many were given a context, how many are alive, WebGL or 2D, megapixels; `created` / `alive` / `collected` / `inDom`. Roles are set where a canvas is made (`markCanvas(canvas, 'cameo')`); an unmarked canvas is guessed from its ancestors' id/class and otherwise `untagged` with its creation site | `markCanvas` call sites in `ui/`, `save/`, `editor/`, `report/` |
| What happened in the last seconds? | `atFirstLoss` (frozen at the first loss) and `now`: the last 15 s frame by frame (`tMs, frameMs, cpuMs, draws, indicesK`), the last 60 s of events, a sample every 2 s for 3 min (JS heap, GPU estimate, textures, DOM canvases, live contexts), and the display state | `ring.ts`, `flightRecorder.ts` |

Events: `tex` (every `texImage2D` / `texStorage2D/3D` / `compressedTexImage2D`: asset url or name where the engine knows it, width, height, format, mip levels, bytes; a texture re-uploaded every frame is one line with a count `n`), `rb` (renderbuffers), `shader` (program links with the time of the call), `ctx` (made, lost, restored, `loseContext()` called, creation error), `rt` (render target fitted), `quality` (rung changes), `resize`, `display` (devicePixelRatio, screen size, window moved between displays), `visibility`, `focus`, `fullscreen`, `lifecycle` (`pagehide`, `pageshow`, `freeze`, `resume`), `probe`, `canvas` (main canvas replaced). The GL calls are wrapped once per context (`glHooks.ts`); draw calls and state changes are not.

Cost. Per frame the recorder does five stores into a preallocated `Float64Array` (`FrameRing.push`: about 2 ns measured in Node, no allocation) plus three field reads in `App.frame`. Everything else runs on a 500 ms timer (poll contexts; every 2 s a sample; every 3 s a persist) or on an event. The wrapped GL calls run only as assets arrive. A snapshot (frames export, JSON) is about 0.6 ms for 2,400 frames and is built every 3 s and at a loss, a hide, a report. A full recorder (2,400 frames, 800 events, both windows) is under 1 MB of JSON (`apps/game/tests/flightRecorder.test.ts`).

Persistence. Every 3 s (and at once on a loss, a probe, a hide, `pagehide`, a report sent) the record is written to IndexedDB `gen-flight`, store `sessions`, keyed by session; the newest 3 sessions are kept. A small localStorage key `gen-flight-state` says whether the page said goodbye (`running`, `hidden`, `closed`; `pagehide` with `persisted: false` writes `closed` synchronously). `closed` is final for that page: when a tab closes, the browser fires `visibilitychange` (hidden) and `pagehide` in either order, and a hidden that lands after `pagehide` does not overwrite it. (Before 2026-11-18 it did, so a normal close read as `hidden` and filed as no-clean-close.) A write asked for while another is still in flight is run as soon as that one lands, so the `closed` record is not dropped behind it (the page may be closing, and no timer comes). At the next page load, a previous session that is not `closed` (a tab crash: "Aw, Snap" fires nothing in the page; or a killed browser, a power loss), or one that lost its context and closed before its own report was sent, becomes `previousSession` in the next report's context.json. When the earlier page was last seen `running`, the new page files that report itself 12 s after boot (tags graphics, crash; private builds only); a page last seen `hidden` (which could be a discarded background tab) only rides along with the next report. It is carried once: `delivered` is set when a report that held it was sent or queued. A browser without IndexedDB or localStorage runs the recorder without persistence. Two tabs share the one marker key: with two game tabs open, the later tab's start overwrites the earlier one's marker, and a crash of the earlier is then read from its IndexedDB state (`running`, still correct).

What it cannot see. Chrome's own "Too many active WebGL contexts" warning is browser-side text, not a console call, so eviction is inferred (oldest context, 16 or more live) rather than read. The recorder counts a context live while its canvas has not been garbage collected, so the live count can read high and a real eviction can be classified `partial-loss`; the roles table says which canvases were still around. The GPU process's own reasons are in the OS and browser logs (the aeryn recorder under `scripts/qa/`).

Reading it: `npm run reports -- show <id>` prints, right after the build line, `LOSS <kind>` and its sentence, then (under "flight recorder") the contexts, canvases by role, probes, totals, the frames before the first loss (mean, p99, worst, the five slowest), the biggest allocations with the asset names, the events counted back from the loss, the trend, the display, and the same for the recorder as it stands in the report. `previousSession` follows under "previous page". `npm run reports -- list` shows each report's window size and `Brave` / `not Brave` (from the flight record's user agent; `-` when the report has no flight record). Agent Brave is also Brave, so this separates agent sessions only from a non-Brave browser of solar.io's.

Proof (2026-11-06, production build served on 7125, VM Brave): `loseContext()` on the game canvas gave `FORCED BY THE PAGE` with the 833 ms load stall and the asset-named ASTC uploads before it; creating 17 extra WebGL contexts gave `EVICTED`, `2 of 18 live WebGL contexts lost, the oldest`, with the second casualty found only by asking and the probe skipped; `Page.crash` of a running game, then a new page on the same origin, filed a report 12 s after boot holding the crashed page's contexts, canvases, frames and uploads. Tests: `apps/game/tests/flight*.test.ts`, `tools/reports/tests/flightShow.test.ts`. Not proved: a loss the browser inflicts on its own on aeryn (the thing this is for); the paravirtual VM GPU never loses a context by itself.

## Icon churn, the reload's rung and the report summaries (2026-11-07)

solar.io's crash of 2026-11-06 20:56:57 (report `20261106-205800-lost-graphics-and-then-the-game`; Brave's own GPU log: `Failed to allocate IOSurface of size 256x256` / `SharedImageStub: Unable to create shared image` twice at 20:56:57.22, the game's only WebGL context lost at .9, the GPU process alive, 92% memory free, no driver reset).

- **Cause.** `IconImages.canvas()` (`ui/theme2050/icons.ts`) made a new `<canvas>` on every call, and the 2050 bar (grid, queue, portrait, GLA tunnel) asks for its icons on every refresh: 22,064 canvases in 383 s (about 58 a second), all role `icon`, 400 alive at about 250x250. Brave backs an accelerated 2D canvas with an IOSurface, so the churn used them up and the game's WebGL context went with them.
- **Fix.** A canvas is made once per picture and size and handed out again once it has left the page (seen attached and since detached, or never attached for 5 s; at most 64 per picture). Canvases are created with `willReadFrequently`, so they are software canvases with no IOSurface at all. `crop()` still makes a canvas the caller owns. `CameoImages.canvas` (Zero Hour's `.wnd` bar, the HTML bar, `art.canvas`) had the same shape and now pools the same way (key: atlas, rect, rotation); a reused canvas is handed out with its class and style reset, since the `.wnd` renderer adds its own. Zero Hour game in the VM (`?dev-data=1&bench=look&map=tournament-desert&ui=wnd`, selection changed 5 times a second for 25 s): canvases created before 390 -> 821 -> 1,196 -> 1,626 -> 2,010 -> 2,360 (about 80 a second); after 158 -> 391 -> 463 -> 478 -> 480 -> 482, flat once every selected unit's bar had been drawn once.
- **Measured** (VM Brave, QA server 7126, 2050 skirmish through the shell, build bar showing a build grid, the bar redrawn 58 times a second for 20 s by calling `controlBar.setUi` on a timer): before, canvases created 56 -> 3,878 -> 7,713 -> 11,535 -> 15,357 (at 5 s steps; the recorder's own list was full at 400); after, 56 -> 69 and then flat at 69 across 1,177 refreshes. Selecting a unit and pressing the first three buttons of its grid for 90 s: 43 -> 66 after the first 20 s, then flat (before: 43 -> 145 and still climbing).

### Reports that said "NO LOSS" and "0 contexts"

The recorder's canvas list is capped at 400 and dropped the OLDEST entry past that, which after 22,000 icon canvases was the game's own context: the stored verdict was `none` with `contexts: []` although the events list `ctx what=made id=1 role=main-view` and `ctx what=lost via=event`. `CanvasRegistry` now drops the oldest 2D canvas and never a WebGL context. Reports already written are read by `reports -- show` through `repairFlight` (`tools/reports/flightFormat.ts`): with an empty context list it rebuilds the contexts, their loss and restore times and the loss kind from the `ctx` events (and says so). solar.io's report now reads: previous page `SOLE CONTEXT LOST` (#1 lost at 372.0 s, restored 374.5 s, replacement #20823 made at 380.6 s and lost at 383.1 s). The header names which page each LOSS line is about.

### The aeryn pull

`reports -- gpu` printed the worst pressure and swap of the whole 15-minute window as if it were the loss (pressure 4, swap 77 GB from minutes before the game). It now prints `AT THE LOSS` (the last sample at or before the loss, with how many seconds before it was taken) and, on its own line, the range over the window, labelled `NOT the loss`. The anchor of a report whose page reloaded after its loss is now the previous page's loss (its start plus the page time of `ctx lost`) instead of the report time. solar.io's report: at the loss pressure 1, free 92%, swap 4,429 MB, GPU in-use 3,509 MB (sample 14 s before); window worst 2, lowest free 40%, swap up to 77,362 MB.

### The reload's rung

After the automatic save-and-reload the page started at `supersampled 2x` (render 6615x3779) although the governor had been at `scale 55%`: `AdaptiveQuality` always starts at rung 0 and its floor lived in the old page. Now `noteLoss` and `reloadToRecover` write `{rung, floor}` (by name) to `sessionStorage` (`gen.contextResume.quality.v1`, the tab, valid for an hour) and the next page calls `AdaptiveQuality.resume`: it starts at the lower of the rung and the floor and keeps the floor, so it never climbs back past the rung the GPU could not hold. A name the page's ladder lacks (another pixel ratio) is ignored. The diagnostics say `graphics: resumed at quality "..."`.

Why the top rung is `supersampled 2x` on a first load at DPR 2: it is the ladder's rung 0 by the 2050 look review (solar.io, 2026-10-24); `renderScale 2` is twice the screen's density per side, i.e. 4x the screen's pixels, held only by the 25 MP render target cap (`MAX_RENDER_PIXELS`), which is exactly 6615x3779 on his window (a 1200x700 window at DPR 2 gave 4800x2800). `ladderFor` already removes the MSAA rungs at DPR 2 but not this one. Nothing was changed here: the earlier assessment ("First-loss pressure at solar.io's size") recommended dropping it at DPR 2 and what that costs the look is solar.io's call.

Browser proof (VM Brave, dpr 2, 1200x700, forced losses): start `supersampled 2x` (4800x2800); one loss + restore recovered in place and the governor stepped to `full` (2400x1400) with the floor at `full`; a cascade of three losses took it to `scale 70%`; the reloaded page logged `resumed at quality "scale 70%"` and rendered 1680x980, floor `scale 70%`, not the top rung.

### glGenerateMipmap after a restore

Brave logged `GL_INVALID_OPERATION: glGenerateMipmap: Texture format does not support mipmap generation` right after the restore. Found with a `generateMipmap` hook (error checked after each call) in the VM: one error per restore, from `ThinEngine.createRawCubeTexture` called by `InternalTexture._rebuild`: the studio environment, `HDRCubeTexture` `studio_small_09_1k.hdr` (a float cube, `source` CubeRaw, `generateMipMaps` true). Babylon calls `generateMipmap` in `createRawCubeTexture` only when it has data, which is the rebuild path (the first load creates it empty and fills it). `studioEnvironment` (`packages/client/src/render/studioLight.ts`) now clears `generateMipMaps` on the cube once it has loaded, so its rebuild does not ask for them; the hook then counted 0 errors across a restore (before: 1 each, 2 across the cascade). The screenshot after a restore is unchanged. Not resolved: the same rebuild also logs `texImage2D: type HALF_FLOAT_OES but ArrayBufferView is not NULL and not Uint16Array` six times (the stored float32 data against a half-float type), so the rebuilt cube may be empty; the 1000x600 screenshots before and after a restore look the same, but the image-based light of a restored page was not measured.


A 270 s play with the build bar in use (final code): canvases given a context 43 -> 66 within 20 s, 68 at 270 s; the other roles (main-view 1, minimap 1, minimap-terrain 2, minimap-fog 1, preview 1, map-preview 5, untagged 12) did not move, so no other creator shows the pattern in a 2050 game.

## A new tab after a loss starts below the rung that failed (2026-11-11)

The 2026-11-11 review asked for an automatic fall back to a lower quality rung after a context loss. The governor already stepped down and held a floor, but the floor lived in `sessionStorage`, so when the browser killed the tab (solar.io's aeryn reports, "lost graphics and then the game closed and reopened") the reopened game was a new tab and began at the top rung again. `rememberQuality` now also writes the floor to `localStorage` (`deviceCarry`: the floor as both rung and ceiling) and a page with no carry of its own resumes from it for 24 hours (`QUALITY_DEVICE_MAX_AGE_MS`). Test: `apps/game/tests/qualityResume.test.ts`. Not shown on real hardware: the loss on aeryn does not reproduce on demand.

## A loss the browser never answers (2026-11-13)

On hoth a context was lost at the main menu and the page stayed on "Restoring graphics..." for over a minute: every `adoptFreshContext` attempt (every 3 s) got `null` from `getContext`, nothing counted the attempts, and the reload paths (`onCascade`, `onIncomplete`) need three losses or a finished recovery, and a game to save. `GraphicsRecovery` now calls `onStuck` once when a loss has not ended in a working picture after `stuckMs` (20 s). The game saves and reloads when it can (`reloadToRecover`); otherwise (the menu, the reload limit) the banner becomes "The browser is not giving this page graphics" with a Reload the page button, and a later success still clears it. Reports and the flight log now say " Brave" after the user agent when `navigator.brave` exists (Brave reports Chrome's user agent word for word).

## Memory over a long game: what grows, what does not (2026-11-17)

Reports `20261116-183920` (heap 4.5 GB, GPU 2.9 GB at tick 14915) and `20261117-165424` (a page that ended without a clean close; GPU 258 to 462 MB and textures 68 to 114 in its last 6 minutes, frames 1 to 4.8 s with the CPU idle) were read first. Measured on hoth: dev server on 7125, Agent Brave, `?game=2050&mapseed=7&mapsize=M` (you against a Medium AI), a 5 s sampler in the page over `__game.app.gs.scene` and `__game.ctx.memory()`, tick 7442 to 28516 (about 12 minutes of play, 142 samples). Live non-prop units 41 to 35 over the run, so the population is flat.

| | tick 7442 | tick 28516 |
|---|---|---|
| JS heap (MB, sawtooth) | 2060 | 2238 (range 1.1 to 3.6 GB) |
| GPU estimate (MB) | 865 | 1114 |
| meshes / materials / textures | 618 / 203 / 490 | 674 / 203 / 515 |
| loaded GL textures (engine cache) | 210 | 241 |
| animatables | 2360 | 2361 |

Bounded or ruled out: materials did not move; scene object classes (by name) did not change over 5,760 ticks (tick 17071 to 22831, zero difference); the puff pool is capped at `MAX_PUFFS` (260, the 258 puff meshes are its high-water mark); the colouriser's caches are keyed by path and house colour; the supply-dock beds are freed on death (killing six docks took `sup` meshes from 228 to 120).

Found, not fixed:
- **Team-colour containers duplicate the art.** `SkinTemplate.container` keys by `path|teamHex`, so each team colour loads its own copy of every model's textures. At tick 22831 the engine held 241 GL textures; 22 labels appear twice, and by a 1.33 bytes-per-texel estimate about 357 MB of the 813 MB is the second copy (mason, command-hub and others, 2048 and 1024 pairs). Scales with players (8 on XL). Sharing the non-team textures across variants needs a loader change; not attempted.
- **947 looping animatables target nodes that are no longer in the scene** (not disposed, not in any live `AnimationGroup`). They are 40% of `scene.animatables` and are static while no unit changes state. The only `AnimationGroup.start` is `SkinInstance.startClip`, and `clear` disposes the clip first, so the path that drops them is not yet located. Their memory is small (kept keyframes, not GPU); the leak is real but not the heap.
- The 11/16 heap of 4.5 GB was not reproduced at this size: 2 to 3.6 GB here, with a sawtooth that reclaims most of it.

Harness used: `window.__qaSamples` filled every 5 s from `__game.app.gs.scene` (not committed; it is a few lines over the hooks above).

## Team colours do not duplicate textures in the 2050 game (2026-11-17)

The previous section's "team-colour containers duplicate the art" does not hold for the 2050 game as played. `SkinTemplate.container` keys by `path|teamHex` only when the template is `shared`, which is `?instancing=1`; the 2050 start path never sets it (`app.instancing` read `false` with `&instancing=1` in the URL), so every 2050 unit type decodes each model once, keyed by path, and the team paint is the shader plugin over a mask that the colouriser keeps once per path. The "22 labels twice" were most likely the per-instance `Texture` clones (`instantiateTracked`), which are separate objects over one GPU texture.

Measured on hoth, dev server on 7137, Agent Brave, `?game=2050&mapseed=7&mapsize=L&mapsettings={"players":4}` (you and three AI, four team colours, all four bases in view, `__game.reveal()`, 12 s on each base), scene textures grouped by their GPU texture and by name:

| tick | GL textures | GPU estimate | same name on two GPU textures |
|---|---|---|---|
| 1626 | 125 | 644 MB | 0 |
| 2249 (more units built) | 176 | 730 MB | 0 |
| 1806, final code | 140 | 695 MB | 0 |

The kill-structures run (wrecks) and an `?instancing=1` run showed the same: no texture name on more than one GPU texture. There is no 357 MB second copy to remove here; the GPU figure is the sum of distinct models' 2048 maps, not per-colour copies. Memory still grows with the number of distinct unit types that have appeared.

Done anyway, for the one path that does key by colour: `render/sharedTextures.ts` (`shareTextures`) points a later colour's materials at the first colour's textures and disposes its own copies; `SkinTemplate.container` calls it. Test `apps/game/tests/skinTeamTextures.test.ts` (two colours share, eight asked at once share, models do not share each other, template dispose frees them once) fails with the call disabled and passes with it. It changes nothing in the 2050 game as it runs today.

## Two soaks at solar.io's load, no loss (2026-12-12)

280 minutes on aeryn, Chrome and Brave, pinned and on the governor: a fresh 4-player skirmish (art arriving in play, 1.2 to 1.4 GB) and the late test save with every model fetched and one page kept across games (2.4 to 3.0 GB, 14 to 19M indices at the median, 30.7M at peak). No context loss, no driver recovery, memory pressure normal. Figures and paths: `docs/qa/aeryn-soak.md`. The estimate was over the 1,900 MB budget for the whole of the second soak, so the losses of October (535 to 1,955 MB) do not follow the estimate on this machine; what the budget does there is hold the governor at `scale 70%` through a late game.

## JS heap against unit count (2026-12-22)

A large match ran the page close to the JS heap limit (4,395 MB). The cause was not the models: `instantiateModelsToScene` clones a mesh per unit, and Babylon's clone measures its bounds, which fills one `Vector3` per vertex on the new mesh (`_internalAbstractMeshDataInfo._positions`). In a sampling heap profile that was 499 of 568 MB allocated and still live after 60 spawned units. Nothing reads the list (rays fall back to the geometry's shared one), so `instantiateTracked` drops it.

Built game with the QA hooks switched on for the measurement, headless Chromium on kamino, 2560 x 1297, full detail, units of 87 types spawned with `debug.spawn`, forced GC. JS heap in MB, before then after:

| Spawned | Coldwater (389 objects at start) | Generated XL, 8 players (2,559 at start) |
|---|---|---|
| 0 | 547 / 179 | 1,059 / 231 |
| about 100 | 1,589 / 435 | 2,557 / 519 |
| about 200 | 2,445 / 505 | 3,723 / 623 |
| about 300 | 3,261 / 552 | page stopped answering / 674 |
| about 460 | 4,063 / 614 | not run / not run |

Computer players peaked at about 200 units and 300 owned objects (8-player XL, 45 minutes). After the units are killed the heap falls back to within about 0.3 GB of the start (art that stays loaded); leaving the match returns it to 213 MB. What is left does not grow with unit count: about 2 to 2.7 GB of `ArrayBuffer`s (texture bytes kept for context restore) and 2.5 to 3.2 GB in the GPU process once nearly every unit type has been drawn.

## Texture bytes (2026-12-22)

Babylon kept the source bytes of every texture to rebuild it after a lost context. `render/textureBytes.ts` (packages/client) lets them go once the texture is on the GPU and supplies them again through `InternalTexture.onRebuildCallback`: a KTX2 file is read again from the pack (the content store; no network request when it is there), a team or window mask is kept deflated. Eight textures are brought back at a time. A failed read is retried until it succeeds (every 15 s after the first few): the audit counts a not-ready texture as loading, so one given up on would stay black.

Coldwater, every `u2050` type spawned (147 templates, about 550 objects), window about 1512 x 826, full detail, dev server, headless Chromium on kamino (M5 Max), forced GC:

| | before | after |
|---|---|---|
| ArrayBuffers | 2,606 MB | 654 MB |
| of that, texture bytes | 1,947 MB | 52 MB |
| renderer process footprint | 3,630 MB | 1,570 MB |
| GPU process footprint | 6,040 MB | 6,030 MB |
| one loss to recovered | 8.9 s | 5.3 s |

This change does not touch GPU memory. The engine's own estimate is 3.9 GB: 2.5 GB of ASTC textures (448 of them 2048 square, nearly all `lod1`), 0.6 GB uncompressed (mostly the 1024 masks). No two textures had the same file bytes. What remains of the ArrayBuffers is mostly geometry (420 MB). The next section cuts the GPU part.

## Texture detail by zoom (2026-12-22)

At full zoom-out, KTX2 textures 2048 and larger and one-channel masks 1024 and wider are held without their top mip level. `apps/game/src/render/textureDetail.ts` decides this from camera distance and render-target height, so nearer views and taller screens get full size. The other size is loaded beside the one on screen and swapped in when ready.

Coldwater, every `u2050` type, 2560 x 1297 at DPR 1, full detail, headless Chromium on kamino:

| GPU process footprint | before | after |
|---|---|---|
| full zoom-out | 6,962 MB | 4,737 to 4,794 MB (3 runs) |
| zoomed in | 6,926 MB | 5,223 MB |

Against all-full textures on the same frozen frame at full zoom-out, 0.23% of pixels differed by more than 8/255. About 0.9 GB of the rest is the browser's own per-frame pool.
