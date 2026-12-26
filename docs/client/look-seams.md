# Look seams (phase 0 contracts)

What the four packages (A particles and FX, B motion and shadows, C world look, music and the UI importer, D the original UI) build on. All of it is frozen after phase 0: **no package edits `apps/game/src/app.ts`, `apps/game/src/main.ts`, the worker protocols or `registry.ts`**. A package fills the stub files it owns (`packages/client/src/look/manifest.ts` lists them, each with its owner in its header; `tests/look/manifest.test.ts` checks the list against the disk).

| Seam | Where | Who fills / uses |
|---|---|---|
| `LookHost.frame` once per render frame: `{dt, nowMs, tick, alpha, camera, snapshot, simEvents, viewer}` | `apps/game/src/look/host.ts` | every subsystem gets a `LookFrame` |
| per-frame subsystems: one factory each, listed once | `apps/game/src/look/registry.ts`; ids and owners in `packages/client/src/look/contracts.ts` (`LOOK_SUBSYSTEMS`) | the owner replaces the stub body of its factory (`createXSubsystem`) |
| `?look=-id` switches; ids with no factory are read through `ctx.isOn(id)` | `look/params.ts` | scorch, cameraShake (A); procedural, transitions, muzzle, sway, junctions (B) |
| effect events: the viewer's sim events plus `look.conditionChanged / objectAppeared / objectVanished / sightChanged` derived from the snapshot bits | `look/bus.ts` (`LookBus`, `deriveLookEvents`), `ctx.bus` on the host | A's dispatcher subscribes |
| `weaponDetonated` (`weapon, source, pos, veteran`), output only | sim `combat/detonation.ts`, filtered by `ui/events.ts` | A: `ProjectileDetonationFX` |
| `BoneLocator` (`ctx.bones.locate(id, bone)`) | contracts; the unit layer's `boneLocator` property | B implements over the skin templates; the default is the object origin |
| `TerrainDecals` (`addScorch` from A, `addTrackEdge` from B) | contracts; hosted by `apps/game/src/render/terrainDecals.ts` | C draws; P0 counts the calls |
| audio: `playEvent(id, at)`, `music` channel (`play stop setVolume onEnded`), volumes persisted | `LookAudio` in contracts; `apps/game/src/audio/player.ts` | C wires `music.trackSource` to `skinFile('audio/music/...')` |
| camera view shake (EA's table and spring) | `CameraShaker` in `apps/game/src/input/camera.ts`, `ctx.camera.shake(kind, at)` | A's `viewShake` nugget |
| terrain shader hooks `lookShadow`, `lookCloud`, `lookLightmap` (identity) and the shared uniforms | `packages/client/src/map/terrainShaderChunks.ts`, `look/worldLook.ts` (`WorldLookUniforms.addBinder`) | B the shadow chunk; C the cloud and light-map chunks; B's roads register their material too |
| skin documents: `skinDoc(doc, key?)` and `skinFile(path)` worker requests, `GameDataSource.skinDoc/skinFile` | `packages/client/src/worker/*`, `packages/importer/src/skin/docs.ts` | builders in `skin/{fx,env,ui,audio}/`; resolvers for generated files |
| UI: `UiHost` (`?ui=html|wnd`, `shellEvent`), `UiBridge.actions` and `state()` | `apps/game/src/ui/host.ts` | D mounts its view with `setView` |
| QA: `__game.{probe, capture, look, bench, freezeAt}`; `?bench=look ?res= ?lod= ?freeze= ?cam=` | `apps/game/src/debug/qaLook.ts`, `look/params.ts` | everyone; probes in `look/probes.ts` |
| sim `control freeze` (fast-forward then pause) | `apps/game/src/sim/simHost.ts` | the harness |

## Seam changes after phase 0 (orchestrator-approved, WP-D)

Three changes, each its own commit, each approved before it was made. In `?ui=html` (the fallback; `?ui=wnd` is the default since the integration) none of them changes behaviour.

- **(a) `UiHost.mountStub()` mounts the real `.wnd` UI.** Only the body changed: it is now `this.view = mountWndUi(this)` (`apps/game/src/ui/wnd/renderer.ts`, which lazily imports `wnd/ui.ts`). The stub's empty container and label are gone. Nothing else in `host.ts` changed; the method keeps its name and its doc comment.
- **(b) `UiBridge` ports `data`, `audio` and `look`.** `App.makeUiBridge()` is the only change in `app.ts`. It adds three fields, typed by module augmentation of `UiBridge` in `apps/game/src/ui/wnd/ports.ts` (so `host.ts` keeps its interface):
  - `data`: the `GameDataSource` the app already holds. The `.wnd` UI reads only `skinDoc('uiLayout' | 'uiSchemes' | 'uiFonts' | 'lod', id)` through `WndDataPort`.
  - `audio`: `{ setVolume(kind, volume), getVolume(kind) }`, the options menu's music, sound and voice sliders. It is not the `LookAudio` object.
  - `look`: `{ setLod(lod), getLod() }`, the options menu's detail level. It is not the `LookHost`.
  - Superseded 2026-10-21 (controls fixes): scroll speed, gamma, retaliation, the double click and the resolution are a fourth port, `options` (`WndOptionsPort`: `get`, `apply`, `setResolution`), and the `look` port gained `restoreDetail`. Resolution applies live (render size) with EA's OK / Cancel dialog; scroll speed, gamma, retaliation and the double click apply on Accept, as in `saveOptions`.
- **(c) the HTML shell views post to a shell link.** `StartScreen.show/hide`, `SetupScreen.show/hide/busy` and `EndScreen.show/hide` keep doing what they did, and also post the same data to `apps/game/src/ui/wnd/shellLink.ts` (`start`, `setup`, `busy`, `end`). The link keeps the latest state of each, so a `.wnd` UI that loads late still sees what is showing. In `?ui=html` nothing listens. In `?ui=wnd` the original shell draws from it and `html[data-wnd-shell]` hides the HTML screen underneath. The constructors' handler objects became `private readonly h` so the posts can forward them.

Scripts: `scripts/look-mutations.mjs <P0|A|B|C|D>` (each package fills its list from plan section 10), `scripts/look-compare.mjs` (SSIM and deltaE), `scripts/look-capture.mjs` (the 16 frames of `docs/look/frames.json`). Captures and references are EA-derived and live outside the repo.
