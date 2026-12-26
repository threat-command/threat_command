# Component: Supply visuals (`docs/components/supply-visuals.md`)

**Owner:** supply visuals · **Status:** ported (sim half: CARRYING, dock descent, gather cycle, snapshot v6; client half: winch rig, bed crates, numbered boxes, stock pile) · **Phase:** normal
**Zero Hour code:** `W3DModelDraw::updateDrawModuleSupplyStatus` (`GameEngineDevice/Source/W3DDevice/GameClient/Drawable/Draw/W3DModelDraw.cpp:3932-3941`), `W3DSupplyDraw` (`.../Draw/W3DSupplyDraw.cpp:68-109`), callers `SupplyTruckAIUpdate.cpp:149, 189` and `SupplyWarehouseDockUpdate`, the Chinook's `m_newPreferredHeight` (`ChinookAIUpdate.cpp:723-766`)

## What it does

Makes a gatherer's work visible: a loaded truck shows crates and an empty one does not, a flying gatherer comes down to a hover, lowers a line with a claw, hoists a crate and flies off with a bundle slung under it, lowers the bundle at the depot, sets it down and climbs; a drained supply source shows less stock.

## Sim (`packages/sim`)

- **CARRYING** (`supply/truck.ts`): the model condition is on while the unit holds at least one box (EA calls `updateDrawableSupplyStatus(max, boxes)` on every gain, loss and set). Zero Hour's own art keys off it (the Chinook's net and box, a truck's `CARGO01`).
- **Descent** (`ai/dock/index.ts`): an aircraft docking sets its locomotor's preferred height to `max(0.3 x cruise, dock height + 10)`, never above cruise (`DOCK_HOVER_FRACTION`, `DOCK_ROOF_CLEARANCE`), when it is admitted (`toEntry`). At the dock point a new phase `settle` waits until it is within 3 of that height (or 150 ticks) before the dock's `onDockReached` (`dockingActive`) and the action timers start, so the delays the dock enforces (36 ticks a box, 87 at a center) are unchanged and counted from a low hover. It climbs back (`raiseFromDock`) when the exit begins or the behaviour ends. Ground dockers are untouched. The Chinook's combat drop does the same thing with the building's height (EA `m_newPreferredHeight`).
- **Gather cycle** (`supply/gather.ts`): the behaviour records the interval of the dock action it is in (`start`, `end` = the tick the box is gained or the load is taken): `gather` at a warehouse while there is stock and room, `deliver` at a center while the unit carries something. `gatherByte(obj, tick)` packs mode (bits 6-7) and progress (bits 0-5). Derived from the behaviour's hashed `actionStart` / `nextAction`; not state of its own.
- **Snapshot v6** (`GSN6`): `supply` u16[n] (boxes carried, or left in a warehouse; `supplyCount`) and `gather` u8[n]. `TemplateInfo.supply` (`apps/game/src/sim/supplyFacts.ts`) tells the client a template's role (`carrier` / `stock` / `center`) and its full count.
- Hashed additions: the dock behaviour's `settleSince`, `actionStart` and saved cruise height; the `carrying` condition on carriers. These moved the recorded hashes of every scenario in which something docks (see the commit that re-recorded them); no expectation changed except `m5-b-chinook-loop`'s docked-to-delivered window (87..127 became 87..190: the 57-tick descent now falls inside it).

## Client (`packages/client`, `apps/game`)

- `gatherMath.ts` (pure): `rigPose` turns mode and progress into every part's position.
  - gather, per box: line down 0-0.35, claw closes 0.35-0.45, line up with the crate 0.45-0.9, the crate swings into the bundle 0.9-1; the box is gained at 1.
  - deliver: bundle lowered 0-0.45, set down and the hook opens 0.45-0.6, the empty line climbs 0.6-1, the bundle shrinks away 0.85-1; the center takes the load at 1.
  - `crateSlots` / `pileSlots` (layouts), `pileCrates`, `boxesToShow` (EA's `ceil(total * current / max)`).
- `render/gatherRig.ts`: `FlierRig` (cable, claw with four prongs, held crate, sling with hook, bundle of crates; all procedural meshes, a shared crate texture), `BedCrates` (crates on a truck's bed or a worker's back), `StockPile` (a pile beside a supply source). The bundle is released into the world at the moment it is set down and hangs again when the cycle ends.
- `render/units.ts` `syncSupply`: a carrier whose art states `CARRYING` or `DOCKING` (Zero Hour's) draws its own and gets nothing here; otherwise a flier gets the rig, anything else a crate stack. The rig measures the picture's bounding box once (belly, length) and sizes itself from it; a flier working a supply building lowers its line to the building's top (`surfaceUnder`), not the ground inside it. A supply source whose art numbers its boxes (`W3DSupplyDraw`, `SkinInstance.stepSupply`) hides them as it drains; one with art that paints its crates on gets a `StockPile` beside it; one with no art draws its stock as crates on the stand-in dock (`standIns.ts setDockStock`).

## Tests

| Test | Pins | Fails when |
|---|---|---|
| `packages/sim/tests/supply/gatherVisuals.test.ts` | CARRYING per tick; hover height before `dockingActive`; climb back; roof clearance (60-high dock); gather cycle intervals (36 / 87 ticks, last tick before delivery); ground trucks unlowered | mutations M1-M7 of `scripts/supply-mutations.mjs` |
| `packages/sim/tests/snapshot/snapshotV6.test.ts` | the two arrays | M8, M9 |
| `packages/client/tests/render/gatherMath.test.ts` | every phase boundary, crate layouts, pile and box counts | M10-M12 |
| `apps/game/tests/supplyVisuals.test.ts` | pose mapping and blending, facts, rig over the intervals, release and re-hang, native art skipped, roof, bed crates, stand-in stock, stock pile, numbered boxes | M13-M21 |
| `apps/game/tests/supplyZh.real.test.ts` | Zero Hour's Chinook / truck / pile art picks the states the sim now sets (real data, skipped without the skin pack) | |

`node scripts/supply-mutations.mjs` runs all of them (each mutation breaks the source, runs the guarding file, restores it; a run that tests nothing is reported as `RUNNER BROKEN`). `node scripts/audit-supply.mjs` is the browser check (see `docs/qa-audit-2050.md`).

## Not covered / content gaps

- **Art can name its own winch (the 2050 Ferry does, 2026-10-26).** A flier whose model has the nodes `WINCH` (where the claw's line comes down) and `SLING` (the top of its slung load), and optionally `CARGO` (the load itself), keeps the engine's line and claw even though its states handle `carrying` (without those nodes a model with `carrying` states draws everything itself, as before). `units.ts` `readRigArt` reads `WINCH` and `SLING` once the model has loaded (the `CARGO` node is looked up again every frame: the skin makes its nodes anew when its picture changes, which `carrying` does, and a node held from the frame before is gone; found in the browser, pinned by a test); `FlierRig.useArt` hands the load to the art: the `CARGO` node lowers on the sling in a delivery by the rig's own `slingExtra`, is shrunk away as the center takes it, and rises again, instead of a bundle of procedural crates; the claw's crate rises into the hull and the art's load (shown by `partsWhen: {CARGO: ['carrying']}`) takes its place. Build side: a group with `"hang": {"winchAhead": 0.3}` in `tools/skin-art/bl_unit.py` adds `SLING` and `WINCH`. The Warferry and the Cargo Drone are not changed.
- **No 2050 model has a loaded state or numbered boxes.** The Ferry's hull has two cargo pods painted in, the Hauler's bed has crates painted in, the Supply Dock's pile is painted in: an empty and a loaded Hauler look the same under the engine's crates. For the content agent: a bare bed and a `CARGO01`-style node (or a `carrying` visual state), and a numbered `SUPPLYBONE01..N` set on the dock, are all the engine needs (`W3DSupplyDraw` and the `carrying` condition are supported).
- **The supply dock has art now (`supply-dock_lod1.glb`, one `HULL` mesh)** with no stock nodes, so the engine draws a pile of crates beside it (`StockPile`) instead; the procedural stand-in dock (with its own pile) shows only when a template has no art.
- Zero Hour's trucks and Chinook were checked through their visual-states and a real-data match (a probe over `gla-ai-usa-vs-gla` with the real packs: 526,630 Chinook ticks, CARRYING equal to "holds a box" on every one, hover 39.8 above the ground while docked), not in the browser: the in-browser Zero Hour load (importing the install) did not finish in a reasonable time on this run.
