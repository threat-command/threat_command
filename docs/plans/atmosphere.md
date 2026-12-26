# 2050 atmosphere (track "atmosphere" of the visual overhaul)

solar.io (2026-12-05): "no flat backdrop. The world has a horizon, depth and weather." Behind `?atmos=clear|golden|haze` (2050 game only; `?look=-atmos` switches it off). Without the flag every frame is what it was; Zero Hour never sees it.

The game camera is fixed at 37.5 degrees down with 38.6 degrees of view, so the horizon is never on screen in play. What carries depth is aerial perspective (haze that grows towards the top of the screen, where the ground is about 2.7 times farther), height haze, and the sun's colour and direction. The sky shows only at other pitches (`?cam=`).

| Part | Where |
|---|---|
| Presets, parser, fog maths (the TypeScript mirror of the shader), terrain light override | `packages/client/src/look/atmosphere.ts` (the table to tune) |
| Fog: exponential height fog integrated along the view ray, in the shroud post-process, on the final colour of every branch (lit map, open-map frost, plain, and with the shroud off). Pixels with no terrain depth (sky, void) are left alone | `apps/game/src/render/shroudLayer.ts` (`fogAmount`, `withFog`) |
| Sky: a texture-free gradient dome (horizon colour = fog colour) with a sun glow; `clearColor` is the horizon colour | `packages/client/src/map/atmosSky.ts` |
| Sun and sky light colour and strength; the direction and shadow light come from `applyLight2050(scene, preset elevation)` | `apps/game/src/render/light2050.ts`, `app.ts` `startLight2050` |
| Baked ground light: the map look's terrain light is replaced before terrain, water and roads bake it | `mapLayer.load` via `atmosphereLook` |
| Cloud shadow strength: the proof's `cloudTame` (only when the clouds slice is on) | `cloudTameFor` |

Quality ladder: no rung changes it (fog is arithmetic in a pass that runs on every rung; the dome is one untextured draw). Graphics recovery: it adds no texture and no target; the fog and dome values are plain numbers set again at every bind.

Cost: no new texture or target, so about 0 MB; the fog adds a handful of ALU per pixel to the existing shroud pass.
