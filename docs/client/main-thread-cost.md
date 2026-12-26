# Main thread on a weak laptop: what was measured (2026-12-22)

Follow-up to `frame-cost.md` (on its own branch): is the processor's main thread what limits the frame at 1x, and can its work be cut with no visible change? No code change came out of it.

Laptop: Ryzen 5 PRO 4650U, Vega 6, 1920x1080, Linux, Brave (Chromium 151), vsync off unless noted. Scene `?game=2050&mapseed=7&mapsize=M&autopilot=hard&quality=full`, frozen at tick 1500 (early) and 18000 (late), dev server.

**Read this first:** except where marked "with art", the dev server had no content packs, so units and buildings were the box stand-ins (about 3M indices a frame late, against 11.7M early with art). Those figures describe a much lighter picture than the real game.

## Which side limits (stand-ins)

| Frozen frame | Render scale 1 | 0.7 | 0.4 |
|---|---:|---:|---:|
| Early, frame ms | 19.0, 19.9 | 18.1, 17.7 | 15.2, 15.2 |
| Late, frame ms | 24.4, 24.8 | 21.8, 22.0 | 18.8, 19.6 |
| GPU busy % | 87-99 | 68-79 | 51-56 |

A trace at scale 1: the page's main thread was busy 18.3 of 18.8 ms early and 24.2 of 24.5 ms late; the GPU process 8 and 10 ms; the compositor 7 and 9 ms. So with stand-ins the main thread is the limit, with the GPU close behind: at 0.4 the GPU is half idle and the frame is still 15-19 ms.

**Not settled with art.** One early run with art had a frame of about 22 ms and `render()` processor time of about 16 ms, which alone does not say which side limits. No trace or scale test was run with art.

## Late main thread (stand-ins, CPU profile, 26.7 ms a frame)

Active-mesh selection 8.7 ms (world matrices 3.3 and bounds about 2.8 among it), drawing the sorted meshes 12 ms, the game's per-frame work 3.5 ms (particles 1.2, unit sync 0.8, minimap 0.3).

About 850 of 950 visible meshes recompute their world matrix every frame and about 110 (puffs) actually move. With art: 529 of 663 early, 813 of 952 late.

Upper bounds, late, three alternating samples (frame ms):

| | Samples |
|---|---|
| As is | 26.8, 28.2, 29.0 |
| Unit world matrices frozen | 23.6, 24.9, 24.6 |
| Materials frozen | 25.0, 24.4, 26.0 |
| Active mesh list frozen | 28.3, 29.5, 27.6 |

Freezing is not shippable as tried (units would not move; frozen materials miss changes), it only sizes the work.

## Tried and dropped: skip unchanged transforms

Unit roots and models compared position, rotation, scaling and quaternion with what their last matrix was made from and dropped Babylon's dirty mark when nothing differed; a second version also skipped forced recomputes. **The number of meshes recomputed did not change** (926 of 1064 off and on late with stand-ins; 529 of 663 early and 813/809 late with art), and frame time did not either:

| Frame ms, alternating | Off | On |
|---|---|---|
| First version, early (stand-ins) | 25.7, 20.4, 20.3 | 20.4, 20.7, 20.1 |
| First version, late (stand-ins) | 27.9, 28.0, 27.5 | 27.5, 28.0, 27.9 |
| First version, late running (stand-ins) | 31.9, 29.3, 28.0 | 29.2, 29.7, 27.3 |
| Second version, late (stand-ins) | 23.8, 24.1, 24.0, 24.0 | 23.9, 23.8, 23.9, 24.7 |
| Second version, early (with art) | 22.1, 22.6, 23.3 | 21.6, 22.6, 24.5 |

Why it did not take is not established. In a stand-in check at tick 600 the unit roots held still and the first node recomputing under them was a child mesh (dock apron, box body, construction site), which the change did not cover or which something forces. `render/units.ts` calls `computeWorldMatrix(true)` in many places.

## Left to try

1. Repeat the trace and scale test with art (the worktree needs `packs/`). This decides whether main-thread work is worth it at all.
2. Find what dirties unit meshes each frame (stack trace on one still mesh) before trying any skip again; up to about 3 ms of 28 late on the stand-in figures.
3. Fewer draws (instancing identical units), about 500-700 draws a frame. Needs picture comparisons.
4. The 2x supersampled start (92 ms a frame early in an earlier measurement): not looked at here. Choosing the first rung from frame time measured on the loading screen is still the idea to try.

## With art: the processor limits it (2026-12-23)

Same laptop, content packs present, fully zoomed out, `quality=full`, frozen at tick 18000: a frame was 43 to 45 ms with the main thread 99% busy; render scale 1, 0.7 and 0.4 gave 43, 40 and 36 ms.

Changed: constant animation tracks are not evaluated and template models no longer play their first clip (`render/skin.ts`, `render/stillTracks.ts`); copies of a part in the contact depth and shadow map passes, supply crates and puffs are drawn in one call each (`render/depthBatch.ts`, `render/crateBatch.ts`, `render/puffs.ts`).

| Frozen scene | Before | After |
|---|---|---|
| Late, mean frame ms (two page loads each) | 42.6, 43.4 | 40.8, 40.7 |
| Late, draw calls | 762 | 525 |
| Early, median frame ms | 20.0 | 18.1 |
| Early, draw calls | 446 | 295 |

Before and after pictures differ no more than two loads of the unchanged game do (moving cloud shade, grass and rotors).

Tried and not landed: timing the machine behind the load screen to choose the opening quality rung. It added about 2 s of loading and did not make the first minute faster (mean frame 23.6 and 22.3 ms against 19.9 and 23.5).

Still the largest costs late: drawing each unit part with its own materials, active mesh selection with world matrices (about 9 ms), and the game's own per-frame work (about 6 ms).

## Round 2: preparing the batch proxy, and standing units (2026-12-23)

Same laptop and scene (content packs, fully zoomed out, `quality=full`). A CPU profile of the late scene showed no large time blocked inside WebGL calls, and soldier skeletons at about 1 ms.

Changed:

- The depth batches asked `proxy.isReady(true)` for every batch of every pass of every frame, which prepared a material that is never drawn with and every shadow generator. Only the pass's own shader is asked now (`render/depthBatch.ts`): about 5 ms late in an on/off comparison.
- A unit's body meshes were listed every frame for the low-power look; now only for a dark or tinted unit and the twice-a-second preparation: about 1 ms.
- A standing unit rewrote its transforms and forced its matrices every frame. Per-frame code now writes a transform only when it changes and uses `currentWorld` (`render/still.ts`). Meshes under units recomputed per frame: 1495 before, 259 after. Freezing every unit matrix had sized this at 5 ms with the picture drawn at half size, where only the processor limits.

| Frame ms (two page loads each way, alternating) | Before | After |
|---|---|---|
| Late, frozen, mean | 42.8, 40.3 | 36.7, 37.4 |
| Late, frozen, median | 42.6, 40.0 | 31.8, 31.0 |
| Early, frozen, mean | 23.7, 22.4 | 21.8, 23.0 |
| Late, running 60 s from tick 18000, mean | 44.8, 43.5 | 38.1, 38.0 |

The mean did not reach 35 ms. At this figure the graphics processor also limits (drawing at half size gives about 31 ms), the laptop runs at about 95 C with the graphics clock held down, and late frames alternate short and long.

Before and after pictures differ in moving grass, smoke and rotors, as two loads of the unchanged game do.

Seen in passing, in the unchanged game as well: on some loads a building casts no sun shadow (early scene, a Fusion Furnace and the airfield beside it) and on others it does. Not investigated. A guess to check first: `SkinInstance.meshes()` caches the casters it found while some meshes were still switched off.

Not built:

- One draw for identical units in the colour picture: in this view 198 unit meshes make 197 groups by geometry, material content and picture state, so there is nothing to join (126 geometries among 176 plain meshes if materials are ignored).
- A counter in place of the text key in `SkinInstance.meshes()`: the whole call is 0.1 ms a frame.
