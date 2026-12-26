# Look WP-B: models in motion, shadows, special draws, road junctions

What WP-B builds and where. Pure maths is in `packages/client/src/render/` and `packages/client/src/map/roadJunctions.ts` (unit-tested with hand-derived vectors); Babylon glue is in `apps/game/src/render/`.

| Piece | Source | Notes |
|---|---|---|
| Bone locator | `apps/game/src/render/units.ts` `makeLocator` | the host's `BoneLocator`: the model's own node names (any case; `Smoke` is the first of `Smoke01..`) and `fx|launch|flash|recoil:slot:n`. WP-A's FX subsystem uses it directly. |
| Treads, wheels, chassis tilt, recoil, turret pitch | `render/procedural.ts`, `skin.ts` | W3DTankDraw / W3DTruckDraw and `Drawable::calcPhysicsXform*`, stepped in whole 30 Hz logic frames (`FrameClock`). |
| Model states and transitions | `render/transitions.ts` | `W3DModelDraw::setModelState`: a transition plays before the target state; a state that waits for another to finish is held back. |
| Muzzle flash | `render/muzzle.ts`, `skin.ts` | the flash node is shown while the barrel's recoil phase is `start`, from `weaponFired`. The billboard stand-in is used only for a model-less stand-in or with `?look=-muzzle`. |
| Shadows (volume) | `apps/game/src/render/shadows.ts` | sun `ShadowGenerator` (2048 float map, one cascade fitted to the camera footprint, at most 48 meshes: the 6 biggest of each nearest object), sampled by the terrain and road shaders (`lookShadowChunk`, 3x3 PCF). None at Low and Medium. |
| Shadows (decal) | `decalShadows.ts`, `render/decalShadow.ts` | one dynamic mesh per picture, multiplicative by the map shadow colour. |
| Track marks | `trackLayer.ts`, `render/trackMarks.ts` | W3DTerrainTracks ring buffer and fade. Always drawn by this layer (WP-C's decal layer keeps the edges per object and draws none); each new edge is also forwarded to it. Probe: `look/trackProbe.ts` (marks on versus hidden, luminance along the projected edges). Zero Hour only; 2050 units leave their own marks, see [ground-marks.md](ground-marks.md). |
| Lasers and streams | `beams.ts`, `render/beamMath.ts` | additive ribbons (W3D ONE/ONE); laser layers, arc, signed tiling; the stream is a line through the live projectiles. Tracer, rope and police-car lights are carried by the importer and not drawn. |
| Debris | `debris.ts`, `render/debris.ts` | `CreateDebris` + `PhysicsBehavior::update`, from `lookLink.debrisSource` (WP-A's `fx/objects.json` debris). |
| Tree sway | `render/sway.ts`, `lookB.ts` | the breeze table and a per-instance shear folded into the thin-instance matrices. |
| Road junctions | `map/roadJunctions.ts`, `map/roadLayer.ts` | the W3DRoadBuffer layout as a pure function: tees, Y, H, 4-way, curves, mitres, alpha and cross-type joins. `?look=-junctions` draws the first slice's straight strips. |

`?look=` switches: `shadows decalShadows tracks beams debris procedural transitions muzzle sway junctions`.

## Verified in the browser (Agent Brave)

- Shadow A/B on identical pixels (same frame, `shadowOn` forced off): 67 ground pixels in a Crusader's visible shadow are 26 percent darker with the map on. Decal A/B (mesh hidden): 18 percent darker, 28 at the darkest point.
- Treads: offsets 0 while stopped, 0.74 then 0.54 (left) and 0.34 then 0.14 (right) while driving and turning.
- Muzzle: `flashVisible` is 1 right after `fired` for the Crusaders, the Humvee and the Gattlings.
- Laser (Lazr Crusader) and stream (Dragon) draw; `look-b-laser.png`.
- Junctions: Heartland Shield and Final Crusade show them; Winding River has 31 straight segments and no junction at all.

## Known gaps

Pixel probe P9 does not discriminate at the sampled Heartland tee (dirt road, texture noise: delta E 2.2 with junctions, 3.5 without); the layout vectors do (mutations B-5, B-5b). P4 could not be shown cleanly on the merged tree by a sampler at this frame rate.
