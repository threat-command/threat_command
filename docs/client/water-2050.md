# The 2050 look for lakes and rivers

The 2050 game draws its lakes and rivers as realistic water to sit with the Tripo units and props: depth colour, a moving surface that runs down each river and drifts on lakes, the sky and the 2050 sun reflected in it, a wet bed and lapping foam at the shore. The Zero Hour game keeps EA's WaterView look exactly as it was. Built 2026-10-26.

## Where

| Piece | File |
|---|---|
| Mesh, flow field, surface texture (pure, unit-tested) | `packages/client/src/map/water2050.ts` |
| The shader and its per-frame values | `packages/client/src/map/water2050Material.ts` |
| The switch (EA's look or the 2050 one) | `WaterView.load` (`water.ts`): `style: '2050'` builds the 2050 water, anything else EA's |
| `rivers.json` reader | `terrainInput.ts` `readRivers` (beside the map's `height.png`) |
| Plumbing | `TerrainView(scene, root, worldLook, waterStyle)`, `TerrainContext.waterStyle`, `MapLayer.waterStyle` (asked at each load) |
| The choice per game | `apps/game/src/render/water2050.ts` `waterStyleFor`, set by `App` beside the 2050 unit looks: the 2050 game (the release's skins are open) gets `'2050'`, Zero Hour `'zh'` |

`?water=zh` in the 2050 game draws EA's look instead (the before of a look or cost comparison). The viewer and the map editor build their `TerrainView` without a style and keep EA's look.

## What it draws

- **Surface.** One mesh of whole terrain cells: every cell inside one of the map's water polygons (grown by two cells, because the generator's polygons are the shoreline simplified by up to 5 units) that has ground below the water at any corner. Corners are shared, so nothing is drawn twice; EA's fan over a concave river polygon draws some places twice, and its straight polygon edges ended the water short of the real shore. Water levels each get their own vertices. One draw call for all the map's water, as before (seed 7 M: 5370 cells, 10,740 triangles).
- **Depth.** Per pixel, the water height minus the terrain under it (the terrain's own triangles, as EA's shore does). The bed is seen through `exp(-depth / 2.6)` of water (`1.8` in a river, which carries silt), coloured from shallow green-brown (0.25, 0.29, 0.15) over the bank to deep blue-green (0.06, 0.18, 0.17) by 7 units, olive teal (0.10, 0.18, 0.13) in running water.
- **Flow.** Each vertex carries a flow vector. Rivers follow the centre line of `rivers.json` in its order (the tangent turns smoothly at its joints, a closed course has no seam), at `900 / width` units a second mid-stream (clamped 4 to 12), slower toward the banks (0.35 of mid-stream at the nominal bank), fading into the drift over 40 units past it. Lakes and open water drift with the wind (0.8, 0.6) at 1.1 units a second. Two ripple layers (96 and 31 units a tile, the second turned 20 degrees and 1.3 times as fast) are advected along it with two phases 1.5 s apart, cross-faded (a flow map), so a river runs without its ripples stretching.
- **Light.** Schlick Fresnel (F0 0.05, power 4) between the sky and the body. The sky is the engine-generic sky box's gradient (zenith, 30 percent, horizon haze) worked out per pixel from the reflected ray, lifted 1.35 times. The glint is Blinn-Phong along the scene's `sun` light (light2050 sets it), a sharp sparkle (exponent 1400) and a broad sheen (80). The terrain's own shadow-map and cloud chunks darken the body; a shadow puts out the glint, a cloud dims it.
- **Shore.** The bed under the first 0.3 units of water is 22 percent darker than the dry bank (the wet line), the ripples calm over the last 1.2 units, and foam lace laps in a band up to 0.7 deep. The waterline fades over 0.05 units so it does not alias.
- **Output.** Premultiplied (`ALPHA_PREMULTIPLIED`): rgb is what the water adds, alpha how much of the bed it hides. Depth test on, no depth write, after the opaque pass like EA's water.

The surface texture is ours (`docs/licensing.md`): 512 x 512 RGBA8 with mips (1.4 MB), made at load in about 80 ms by an inverse FFT of a seeded random spectrum (two narrow rings of wave numbers: wavelets of one size running every way interfere into the cells of a wind-ruffled surface). R and G are the slopes, B a foam pattern, A the height. No reflection or depth render target and no new pass: the sky is analytic and the shadow map is the one the terrain already samples.

## Seasons

A map with a season (`meta.season`, docs/formats/map-src.md) keeps this shader and gets its own numbers (`waterOf(season)` in `water2050.ts`) and one block of its own (`SEASON_WATER` in `water2050Material.ts`): in winter dark cold water with a band of broken ice along the banks, in autumn browner water with leaves drifting in clusters. In summer the block is empty, so the shader source is the one described above.

## Switches and QA hooks

- `?water=zh` (2050 game): EA's look.
- `__game.app.mapLayer.setWaterTime(seconds | null)`: pins the water's clock (both looks) for repeatable pictures.
- `__game.app.mapLayer.terrain.snapshot().water`: `style`, `cells`, `courses`, `triangles`.

## Cost (Agent Brave on crichton, seed 7 M)

- **Draw calls:** unchanged. Bridge view 173, lake 73, lake close 67, before and after (one water draw in each look).
- **GPU time of the water draw**, measured by drawing it 11 times instead of once and timing `render()` plus a 1-pixel `readPixels` (Brave has no timer query; `gl.finish` alone did not wait for the GPU here): at 4548 x 2598 (2274 x 1299 supersampled 2x), water over most of the screen, about 0.9 to 1.0 ms a draw for the 2050 look against 0.11 ms for EA's. Several other agents' games were sharing the GPU, so whole-frame times (5 to 14 ms) moved by more than the water's share; the per-draw figure is the difference within one run. The foam samples were moved behind a branch after this measurement (only the shore band pays for them).
- **Memory:** one 1.4 MB texture, the mesh (seed 7 M: 5885 vertices with a flow vector each).

## Proof

- Unit tests: `packages/client/tests/map/water2050.test.ts` (flow direction from the course order, speed by width, bank profile, wind drift, the ring river, the smooth joint, one course per river; the mesh: basin cells, shared corners, the pit beside a lake, the two-cell growth, flow on every vertex; the texture: slopes match the height, tiles, deterministic; `rivers.json` parse and location), `water2050View.test.ts` (EA's look by default, the 2050 mesh and material with `style: '2050'`, registered with the look uniforms and unregistered on dispose, the sun and the clock each frame, `TerrainView` passing its style), `apps/game/tests/water2050.test.ts` (2050 game: 2050 look unless `?water=zh`; Zero Hour: always EA's; a map layer nobody told: EA's).
- Mutations, each caught by a named test, then put back: the course order ignored (2 tests), speed ignoring width, no two-cell growth (4), no ground-below-water test (5), the texture's slope sign flipped, `WaterView` ignoring the style (3), `TerrainView` not passing it, the game ignored by `waterStyleFor`, `rivers.json` read from the pack root, the sun not followed each frame (survived first: the test's sun pointed where the material starts; the test now uses another), no wind drift, the material not registered with the look uniforms.
- Browser (QA server from the branch on 7136; main on 7135 for the befores): the river at (1700, 1600) moves downstream: frames 0.05 s and 0.1 s apart (pinned clock) match best shifted 8 and 14 px east and slightly north (normalised cross-correlation 0.92 and 0.70, against 0.54 and 0.33 unshifted and 0.35 and 0.19 shifted the other way); the ring layout flows counter-clockwise. `scripts/context-loss-check.mjs code 2050`: all seven sequences pass (median tile distance 0.5 to 0.7, edge 0.998 to 1.005, one pass, audit clean, no shader error); a loss with the camera on a lake and the clock pinned: 24 water tiles before and after, median tile distance 0.67, the surface texture a live GL texture again. Every rung of the adaptive ladder draws the water (supersampled 2x to scale 55 percent, MSAA 4x, no shadows, fewer particles). Zero Hour (Winding River): the water's vertex and fragment shaders hash the same on main and on the branch, same blend mode, same 5066 triangles and colour.
- Contact sheets (not in the repo): `~/Library/Application Support/generals-engine/qa/water-2050/` (`water-2050-before-after-1054.jpg`, `-2274.jpg`, `zero-hour-unchanged-1054.jpg`, `water-2050-quality-rungs.jpg`).

## Not done

- Bridges have no piers in the kit yet (`map-props-art.md` 3 lists them as optional); the abutments meet the bank and the deck's shadow falls on the water. A pier would meet the water with no foam ring (the shore terms read the terrain, not the models).
- No reflection of the banks, trees or units (no planar reflection pass, by design); no caustics; no wet band on the bank above the waterline (it would need the terrain shader).
- The map editor still shows EA's look on 2050 maps.
