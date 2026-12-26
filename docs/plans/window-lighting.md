# Lit windows that read as rooms (architect plan, 2026-12-06)

solar.io: "It's looking pretty good, but we need to work on the interior lighting." Earlier: some buildings all off (nobody home), some all on, some mixed.

## Findings
- Each building is one Tripo mesh, one primitive (BODY): POSITION, NORMAL, TEXCOORD_0, COLOR_0; one shared material per atlas page (prop:village, prop:village#1..#5). No separate glass part.
- Baked UVs are hundreds of tiny islands (.scratch/props/build/civhouse/sheet_color.png); a window spans many islands. So find windows in 3D on walls, write back into texture space.
- Pattern to copy: extras.gen.teamMask -> lossless PNG next to model; ship copies byte for byte (tools/ship/release.ts ~236, checked in contentIndex.ts ~129); material plugin samples it (packages/client/src/render/houseColorMask.ts). tools/skin-art/team_mask.py has island_coverage and pad_into_margin.

## Problem
propTint.ts guesses glass per pixel (dark, grey texel on a wall) and lights a made-up 5.5 x 6.5 grid. Cracks, grime, dormer sides, roof edges, AC units glow; real windows light in pieces.

## Decision
Bake windows once, offline, in 3D, into a window mask per village atlas page. Shader only reads the mask. Nothing glows unless the mask says window.

## Window mask (RGBA8 PNG, linear, same UVs as the page)
- R: glass coverage 0..1, softened ~1 texel.
- G: window rank, random per real window, constant over its pixels, dilated a few px into margins.
- B: height in window (0 sill, 1 top).
- A: position across the window (0..1).
Half page size (1024 for 2048). Pages with windowed templates: village 0,1,3,4,5. Page 2 (landmarks): no mask.

## Bake: tools/skin-art/window_mask.py (numpy, like team_mask.py) + `build_props.py windows <batch>`
After atlas, before pack, on final glbs. Only templates in WINDOWED (apps/game/src/render/liveTown.ts).
1. Rasterize near-vertical triangles (|normal.up| < 0.3) into page UV space at mask size; each pixel gets model-space position + normal; colour from full-size page.
2. Glass candidates: today's dark/grey colour test as a start.
3. Group by wall plane (axis-aligned normals + offset); lay each wall out as a flat 2D grid ~0.25 model units/cell.
4. Per wall: close (join panes split by bars), open (drop specks), connected components. Keep a blob if ~2-20 units wide, 3-20 tall, fills >=~55% of bbox. Tune on review sheets.
5. Each kept window: rank = hash(template, variant, window index), windows ordered by (wall, height, along). Write R/G/B/A to every pixel mapping onto it; spread into bake margin (pad_into_margin).
6. Far versions (*_far.glb, villagefar sheet, take over from 400 units): same pass, each far window copies the rank of the nearest near-version window (within ~3 units). Fallback if too coarse: no windows on far versions.
7. Write textures/prop/<page>_windows.png; add extras.gen.windowMask = "<path>" to the page's materials in each final glb (extras-only JSON change). pack copies the PNGs.
8. Review output (like `orient`): per template, flat view of each wall, kept windows boxed green, rejected red, counts. Optional per-prop windows.drop/add rectangles in batch JSON.

## Ship (tools/ship)
- release.ts: copy extras.gen.windowMask byte for byte in the teamMask loop.
- contentIndex.ts: need() the windowMask path like teamMask.

## Client
- propArt.ts: when material has extras.gen.windowMask, load PNG from pack, linear (not sRGB), mipmaps, invertY false (copy houseColorApply's team mask load). Pass to tint plugin.
- propTint.ts: define GEN_PROP_WINDOWS on only with a mask; propWinSampler (getSamplers/bindForSubMesh like houseColorMask.ts). Delete WINDOW_CELL, GLASS_LUM, GLASS_SAT, propHash, vPropLocal/vPropNrm varyings, colour guess. New emissive block sampled at vAlbedoUV:
  - skip if vPropWin < 3.5 or mask.r ~ 0
  - lit = fract(mask.g + fract(seed * 0.618034)) < share (0 none, 1 all, else each window fully on/off)
  - room look from h = fract(mask.g * 97.3): colour ~70% warm lamp, 20% neutral white, 10% cool blue TV; brightness x0.75-1.25; ceiling falloff mix(0.55,1.0,mask.b); light frame shadow (darker within 10% of edges); curtains on ~half the lit windows (sides to 45% via mask.a)
  - strength starts at WINDOW_GLOW peak (0.42,0.24,0.08), added after lighting; tune on screenshot
  - export TS twin windowGlow(maskTexel, code) next to wallWeight as test reference
- liveTown.ts: keep windowLook, windowCode, WINDOW_SHARES; replace paneHash/paneLit with windowLit(rank, look). propLayer.ts unchanged.
- Docs: rewrite map-props-art.md 6.1; docs/decisions.md entry "Windows come from a baked mask; the shader never guesses glass". Commit this plan as docs/plans/window-lighting.md.

## Done when
- Calder Ford, 2050 theme, camera like /tmp/ab_shot.png (daytime overhead): nothing glows on roofs, dormer sides, cracks, grime, AC units, frames; every lit window uniformly lit with top-to-bottom gradient, some with darker sides; across town some buildings all dark, some all lit, some mixed; same at closest and farthest zoom; crossing 400 units doesn't change which windows are lit.
- Same uid same pattern after reload.
- Frame cost no worse (measure __game.perf / qaPerf.ts before/after on Calder Ford).

## Tests
- tools/skin-art/test_window_mask.py: synthetic wall quad as two UV islands with a dark window split across both + 1px dark crack + dark grey box on roof. Both halves same G; crack and roof box R=0; window R=1 and B rises sill->top; margin pixels carry its G.
- apps/game/tests/liveTown.test.ts (hardcoded): dark lights 0/N, lit N/N, mixed within ±10% of target, one result per rank. Replace old pane-grid tests.
- windowGlow: dark grey pixel with mask R=0 -> exactly 0 (today's rule glows there); covered lit pixel > 0.
- Ship e2e test that checks teamMask: missing windowMask fails, present copied byte for byte.

## Risks
- Bake detection quality (review sheets + overrides).
- Mip blending ranks across islands at far zoom: if speckle, clamp mask sample to mip <= 1.
- Mask orientation/linear colour wrong -> whole house or nothing lights; first screenshot shows it.
