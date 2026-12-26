# Visual states v1 (`gen.visual-states/1`)

`gen.visual-states/0` ([visual-states.md](visual-states.md)) plus what the Look milestone reads (plan 5.5). Types: `VisualStatesV1` in `packages/packs/src/schema.ts`. Validator, JSON Schema and converter: `packages/packs/src/validateVisualStatesV1.ts`, `packages/packs/schemas/visual-states-v1.schema.json`. Importer owner: WP-B (`packages/importer/src/skin/visualStates.ts`, `skin/draw/`). The importer writes v1 (`convertUnit` validates it with `validateVisualStatesV1`); the client reads v0 (upgraded with the no-effect defaults by `upgradeVisualStatesV0`) or v1 (`parseVisualStates`).

New fields:

- file: `shadow` `{ type, size [x,y], offset [x,y], texture }`, type `none volume decal alphaDecal additiveDecal dynamicDecal projection` (stock: volume 1,314, decal 310, none 490 resolved).
- part: `renderer` also `laser stream tracer rope debris` (`unsupported` stays only in documents upgraded from v0); `procedural`, `recoil`, `trackMarks`.
  - `procedural`: null, or `tank` (`treadRate treadDriveFraction treadPivotFraction treadDebrisLeft treadDebrisRight`), `truck` (`tires[{bone, role}] rotationMultiplier powerslideRotationAddition rotationDamping dust dirtSpray powerslide cab trailer`), `tankTruck` (both), `supply` (`bonePrefix`), `policeCar`. `overlord` marks the `W3DOverlord{Tank,Truck}Draw` variants. Only a `model` part has one.
  - `recoil`: `{ initialSpeed, maxDistance, damping, settleSpeed }`. `trackMarks`: `{ texture, asset }`.
- state: `particles[{bone, system}]` (`ParticleSysBone`; informational: the client draws these systems from WP-A's `fx/objects.json particleDraws`, the one source, and does not read this list), `fireBones[{slot, fxBone, launchBone, muzzleFlash, recoilBone, hideShowBone}]`, `waitForFinish`.
- transition: `particles`, `fireBones`.

Everything else is as in v0, with the same rules (sorted unique `hiddenNodes`, `defaultState` in range, `attachTo` naming a part of the file).

Extras that have no field of their own ride in each part's `note`, a JSON string `{ v: 1, loco, weaponLasers, weaponStreams }` (`packages/client/src/render/partNotes.ts`): the locomotor look (tilt and spring numbers), and per weapon the `LaserLook` (layers, widths, colours, life, arc, tiling, texture) or `StreamLook` the beams draw with. A note that is not v1 JSON is ignored.
