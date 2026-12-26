# Shroud grid (`docs/components/shroud.md`)

**Owner:** WP-D · **Status:** ported · **Plan:** `docs/plans/milestone-6.md` sections 3.5, 6.5 · **Service:** `vision.md` · **Layout:** `packages/sim/src/snapshot/layout.ts`, `state-hash.md` "Snapshot"

The shroud of one viewer as the client gets it: `ShroudGrid { cellsX, cellsY, cellSize, cells }`, one byte per partition cell in row-major order from the south-west corner of the playable extent (`cell = floor((pos - extent.lo) / cellSize)`), 0 clear, 1 fogged, 2 shrouded (`SHROUD_CLEAR`, `SHROUD_FOGGED`, `SHROUD_SHROUDED`). `VisionService.grid(player)` returns a fresh array each call.

## In the snapshot

The encoder sends the grid in the first snapshot to a viewer and again only when some byte differs from the last one it sent that viewer (a stateful encoder; `encodeSnapshot` is self-contained). Run-length coding: `runCount` words `(state << 24) | length`, lengths add up to `cellsX * cellsY`; on Tournament Desert (about 50 x 50 cells) a fresh game is a handful of runs and a mid-game grid is a few hundred bytes. The stateless decoder returns the grid only when the buffer carried one (`shroud`); the stateful decoder also keeps the latest in `shroudGrid`.

## How the client draws it

One R8 texel per cell (`clear` 255, `fogged` fogAlpha-derived 127, `shrouded` 0 in the shader's multiplier), linear filtering so the edge of the circle is smooth; the terrain, water and object shaders multiply their colour by it (`apps/game/src/render/shroudLayer.ts`, model in `packages/client/src/render/shroudTexture.ts`). Fog darkens and desaturates; the shroud is black. Ghosts are drawn desaturated.

## Vectors

`packages/sim/tests/snapshot/snapshotV3.test.ts` (run-length round trip) and `tests/vision/snapshot.test.ts` (grid equals the service's, sent once, resent on change); client model: `packages/client/tests/render/shroudTexture.test.ts`.
