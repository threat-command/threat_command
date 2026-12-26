# 2050 post look: bloom, grade, vignette, grain, AO, sharpen, aniso

One post stack that makes the 2050 game read as one world. It lives inside the shroud pass (`render/shroudLayer.ts`, `render/postShaders.ts`); the pure planner is `packages/client/src/look/postLook.ts`.

## Flags

| Flag | Effect |
|---|---|
| (none) | The 2050 default, solar.io's pick on 2026-12-05 ("clarity only"): sharpen and 16x aniso, no colour grade. |
| `?postlook=off` | None of the stack: the frame is pixel-identical to before it existed (checked byte for byte with `scripts/qa/envlook/frozen.mjs ... postlook=off`). |
| `?postlook=proof` | The whole stack: bloom, grade, vignette, grain, AO, sharpen, aniso. |
| `?grade=warm\|steel\|neutral` | Adds that grade (opt-in; `warm` when the value is unknown). |
| `?sharpen=<0..1>` | CAS sharpen strength (default 0.35). |
| `?look=-postBloom` (also `-postGrade -postVignette -postGrain -postAO -postDof -postSharpen -postAniso`) | Per-slice off switch. Join several with `%2C` in a URL. |

## Slices

- **Bloom.** Quarter-res extract, then a 5-tap blur, added back in the composite. No new full-res target. The extract masks each tap by the shroud at that tap's own ground position, so a flash in fogged ground puts no glow into visible pixels (QA debug mode 5 paints the bloom buffer).
- **Grade, vignette, grain.** One filmic curve and gain per grade, in the same composite.
- **AO.** Terrain relief only, read from the half-res terrain depth map. Units and buildings are not in that map, so they get no AO. It is subtle on gentle ground; the visible effect is at cliff feet. The relief is gated by the receiving pixel's visibility (QA debug mode 6). Known limit: a visible pixel's relief reads depth taps up to about 6 px away, which can include fogged neighbours (geometry only, no colour).
- **Sharpen.** CAS in the composite, scaled by the shroud so fogged ground is not revealed by edges.
- **Aniso.** `render/anisoLayer.ts` raises every non-render-target texture to the engine's maximum (16). A sampler setting; no memory cost. No mip LOD bias is set anywhere (Babylon default 0); left alone.
- **DoF.** Not implemented: the game has one play camera and no menu or briefing 3D camera, so there is nothing to apply it to. The slice id exists and does nothing.

## Quality ladder

`post` on each rung of `QUALITY_LADDER`: the top three rungs run bloom, grain and AO; `scale 85%` down to `half particles` run bloom only; `few particles` runs none. Sharpen and aniso are on every rung. The chain swaps at runtime (4 passes to a single pass) and is rebuilt after context loss, with a stand-in bound on every new sampler.

## Anti-aliasing and scale

From `full` down there is no AA (rung 0 is 2x SSAA, rung 1 is MSAA 4x when DPR < 2). FXAA was not added because it softens. At DPR 1, `full` renders at native device pixels (hardware scaling level 1). DPR 2 was not tested.

## Checks

`scripts/qa/postlook/` (run against a dev server through a CDP browser, see `scripts/qa/envlook/cdp-session.mjs`):

- `fog-leak.mjs` with `MODE=bloom DBG=5` and `MODE=ao DBG=6`: the named fog-of-war checks.
- `bloom-proof.mjs`: bloom on injected emissive cubes.
- `loss.mjs`: context loss and restore with the 4-pass, packed-depth and no-bloom chains.
- `swap.mjs`: runtime chain swap through the rungs.
- `perf.mjs`: `__game.bench` rounds, memory estimate.
- `scale.mjs`: render size, hardware scaling, texture aniso histogram.
- `sheet.py`, `diffreg.py`: contact sheets and region diffs.
