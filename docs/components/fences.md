# Fences (`docs/components/fences.md`)

**Owner:** WP-C (Milestone 6) · **Status:** ported · **Phase:** normal
**Zero Hour module:** `ThingTemplate FenceWidth / FenceXOffset` (`GeneralsMD/Code/GameEngine/Source/GameLogic/AI/AIPathfind.cpp:4007-4138 (`classifyFence`, `classifyObjectFootprint`); GameLogic/System/GameLogic.cpp:1864`) · **Plan:** `docs/plans/milestone-6.md` sections 3.3, 7.3

## What it does

A map object with a fence width (brick walls, wire fences) is created as an immobile object and marks a thin strip of the pathfinding grid as obstacle cells, so units path around it until it is destroyed.

## Configuration (`gen.rules/3` component config, converted by `convertUnits`)

Template fields `fence.width` and `fence.xOffset` (world units). A defensive wall (`defensiveWall` kind) also carries a fence width, but is a structure and uses its footprint.

## State

None; the cells are owned by the object in the pathfinder (not hashed).

## Behaviour

- **FE1** `spawnMapObjects` creates a placement whose template has a fence width and is not a defensive wall (counted `fence`), and registers it.
- **FE2 (cells)** The strip is `width` long and 2 thick (half of a cell / 5 = 1 each side), starts `xOffset` behind the object's position along its heading, and is walked in 5-unit steps; each point marks the cell `floor((x + 0.5) / 10)`. (`fenceCells`)
- **FE3** The registration is the construction sweep's (`registerFootprint`): every object with a fence is registered once, wherever it was created. Destroying the object frees the cells.

## Interactions

Pathfinder: `addFence` (like `addObstacle`), units ordered across it replan.

## Vectors

Vector `fenceCells` (GEN-C-V6). Tests `tests/setup/fences.test.ts` FE1-FE6 (FE2, FE3, FE6 fail without the obstacle: mutation 24). Scenario `m6-c-fences`.

## Not covered

The 31 stock maps' fences run through the real import only (`zh/m6-c-*` scenarios are authored with the integration data).
