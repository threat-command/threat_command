# Component: Construction (`build`, structure footprints) (`docs/components/construction.md`)

**Owner:** WP-B · **Status:** ported (no rebuild holes, no line build, terrain is not flattened) · **Phase:** not a component (`construction/construct.ts`, `progress.ts`, `footprints.ts`; the dozer calls them)
**Zero Hour module:** `BuildAssistant::buildObjectNow` (`BuildAssistant.cpp:333-448, 1243-1494`), `DozerAIUpdate::construct` and the do-action state (`DozerAIUpdate.cpp:534-615, 1632-1745`), `MSG_DOZER_CANCEL_CONSTRUCT` (`GameLogicDispatch.cpp:1438-1471`) · **Plan:** `docs/plans/milestone-5.md` sections 3.4, 6.5

## What it does

A dozer places a structure: the cost is paid, the site exists at once under construction (one hit point, awaiting construction, an obstacle), and each tick the dozer works at its action point the structure gains percent and health until it is complete.

## Configuration

Template: `cost {money, buildTimeSec, refund}`, `buildable`, `prerequisites`, `commandSet`, `maxSimultaneousOfType`, `maxSimultaneousLinkKey`. Economy service: `calcCostToBuild`, `calcTimeToBuild` (float32 frames, power-aware; WP-A owns it).

## State

`SimObject.constructionPercent` (0..100 while building, -1 complete), `builder`, `producer`, status `underConstruction`, conditions `awaitingConstruction` / `partiallyConstructed` / `activelyBeingConstructed`. World-level state in `construction/state.ts` (hashed when non-empty): the sell list, the sole-healing claims; and the set of structures whose footprint is registered (not hashed).

## Behaviour

- **R1** `build` (human player): `canPlaceBuild` (WP-A's `commands/availability.ts`, the control bar's verdict without its busy rule) then `isLegalToBuild(terrain, clearPath, noOverlap, shroud)`; any failure refuses with a reason (`maxSimultaneous`, `notInCommandSet`, `notBuildable`, `prerequisites`, `cannotAfford`, `illegalLocation`) and leaves no trace. A computer player is not checked (`DozerAIUpdate.cpp:1660`). Deviation: EA clears and shoves before checking legality.
- **R2** Removable objects in the footprint are destroyed and the event `clearedForConstruction` goes to the client (trees and props are scenery there); own and neutral units with an AI are told to move to a random point half to one and a half building diameters away (`world.rng`: two draws each); an unmovable one in the way refuses a human player (`BuildAssistant.cpp:1389-1494`). The dozer goes idle (`aiIdle` from the AI: its other tasks stay).
- **R3** The structure is created `underConstruction` owned by the dozer's player at the ground height, its footprint is registered as obstacle cells (paths through it are invalidated, `path/queue.ts addObstacle`), `calcCostToBuild` is withdrawn (reason `build`), `constructionPlaced` is emitted, it starts at 1 hit point with `awaitingConstruction`, and the dozer gets a build task (`DozerAIUpdate.cpp:1696-1743`). No power is counted until it completes.
- **R4** Each working tick (`advanceConstruction`): `frames = calcTimeToBuild(owner, template)` (read every tick, so a brown-out slows a build in progress); `percent = fround(percent + fround(100 / frames))`; health `+= fround(maxHealth / frames)` clamped by the body (`DozerAIUpdate.cpp:538-550`).
- **R5** At `percent >= 100`: status `reconstructing` cleared, `World.completeConstruction` (status and conditions cleared, percent -1, power counted, `onBuildComplete`, upgrade modules, `constructionCompleted`) (`:560-615`).
- **R6** The float32 percent sum can fall just short of 100, so a build of 60, 150, 225, 600 or 1350 frames needs one tick more (vector file).
- **R7** `cancelBuild` on a structure under construction: the full `calcCostToBuild` is refunded (reason `refund`), `constructionCancelled`, the structure is killed (`GameLogicDispatch.cpp:1458`: the plan's "cost x RefundPercent" was marked unverified; the source refunds all of it). Not for a `reconstructing` site (no refund).
- **R8** Footprints: a dozer's site registers at once; any other structure (scenario, map, skirmish, produced) registers in the build assistant's sweep at the end of the tick it appeared in; destroyed structures free their cells (`Pathfinder.removeObject`). Bridges are skipped.

## Interactions

Slots: `obj.slots.dozer` (construct), `body` (`changeHealth`, `kill`). Services: `economy`, `buildAssistant`, `pathfinder`, `partition`. Events: `clearedForConstruction`, `moneyChanged`, `constructionPlaced`, `constructionBegan`, `constructionCompleted`, `constructionCancelled`. One availability path (decision M5-D1): WP-A's `build`, `sell` and `cancelBuild` handlers ask `buttonStatus` first, the dozer slot asks `canPlaceBuild` again for callers that bypass the command queue, and there is no second copy of the rules.

## Vectors

`packages/sim/tests/vectors/construction.json` (float32 progress ticks for 11 frame counts, from an independent loop) read by `tests/construction/construction.test.ts`; scenarios `m5-b-dozer-barracks`, `-nopower`.

| Vector | Pins | Fails when |
|---|---|---|
| progress 30..1350 frames | R4, R6 | the percent step or the rounding changes |
| half time health 351 +- 4 | R4 health per tick | health is set only at completion (mutation 12) |
| site is an obstacle at once; a tank re-routes | R3, R8 | the footprint is added only at completion (mutation 13) |
| refusal reasons | R1 | a check is dropped |

## Not covered

Terrain flattening under the site, rebuild holes (GLA), line build, the shroud check, dozer upgrades that speed building.
