# Component: The dozer (`ai.dozer`) (`docs/components/dozer.md`)

**Owner:** WP-B · **Status:** ported (build and repair, bridge repair under a scaffold (M3b); fortify and mine clearing are not) · **Phase:** normal (the M4 AI machine's phase; disabled types processed: `held`)
**Zero Hour module:** `DozerAIUpdate` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Update/AIUpdate/DozerAIUpdate.cpp`: states `:126-860, 970-1300`, update `:1569`, `construct` `:1632`, tasks `:1750-2340`), `ActionManager::canRepairObject / canResumeConstructionOf` (`ActionManager.cpp:383-522`) · **Plan:** `docs/plans/milestone-5.md` sections 3.4, 6.6

## What it does

The unit AI (M4 machine) with a second machine beside it, as in EA: build and repair tasks, each walking pick position -> move -> do the work, plus the bored behaviour that repairs damaged own structures nearby.

## Configuration (`ai.dozer`, `gen.rules/2`)

`repairHealthPercentPerSecond` (a percent, stock 2), `boredTimeMs` -> `boredTimeTicks` (stock 5000 = 150), `boredRange` (stock 150), plus the AI fields.

## State (hashed, in this order)

Target id and order tick per task (build, repair); the three dock points per task (valid, x, y); the current task (-1 none); the action state (`pick` / `move` / `do`) and build sub-state (`select` / `moving` / `building`); whether `constructionBegan` was emitted; the tick the idle timer started.

## Behaviour

- **R1** `newTask(task, target)` (EA `:1972`): cancels a pending task of that kind; the work position is the target's center moved `majorRadius / 2` toward the dozer, then `findPositionAround(min 0, max 100, pathable from the dozer, maxZDelta 10)` with a random start angle (`:1879`); start and action dock points are that position, the end point 50 units further out along the target-to-position line; a build task makes the dozer the structure's `builder`; the primary machine resets.
- **R2** Primary machine: when the unit's AI is idle and a task is pending the most recently ordered one starts (`:1338`). Fortify never starts.
- **R3** Pick: a missing or dying target cancels the task; else the dozer moves to the start point. Move: the task is dropped if another dozer took over (a repair claimed by another, a structure whose builder is not this dozer); once the bounding circle is within `max(70, radius + 15)` of the point the work starts (a build also sets `partiallyConstructed` / `activelyBeingConstructed` on the site and clears `awaitingConstruction`); if the move ended elsewhere, pick again (`:154-378`).
- **R4** Build (`:500-667`): move to the action point and wait until the unit is idle there, then each tick `advanceConstruction`; `constructionBegan` on the first working tick; at completion the task is forgotten and the dozer moves to the end point. A disabled-unmanned dozer, or one that changed sides, fails.
- **R5** Repair (`:670-746`): health full ends the task; else `maxHealth x repair% / 100 / 30` per tick through the sole-benefactor claim (held for the tick and the next); a refused claim ends the task. The dozer heals while it keeps walking if it is already within 70 (no stopping first).
- **R6** Resume (`canResumeConstructionOf`): ally, structure under construction, not currently being built by another dozer that is working on it. Repair (`canRepairObject`): not an enemy, not dead, not under construction (either side), a structure, not full health, the dozer not contained. A bridge or a bridge tower is neutral and may be repaired too (`GameData.bridgeRepair`, default true; with it false they are refused as in the shipped game; see [bridges.md](bridges.md)).
- **R7** Bored (`:1066-1148`): while the unit is idle with no task, after `boredTime` the closest damaged own structure within `boredRange` is repaired (mine clearing is not ported). The timer restarts whenever the AI is busy or a job ends.
- **R8** A player order that is not a repair or resume cancels the current task (`:2410`); the controller sits behind a wrapper of the AI slot that does this. `cancelBuild` of the site and the destruction of the target end the task.

## Interactions

Slots filled: `obj.slots.dozer` (`construct`, `resume`, `repair`, `cancelTask`, `task`), wraps `obj.slots.ai`. Reads `body`, `locomotion`. Commands: `build` (via `construct`), `resumeBuild` (`busy` / `invalidTarget`), `repair` (`invalidTarget`). Model conditions: `activelyConstructing` on the dozer; the three construction conditions on the site.

## Vectors

`tests/dozer/dozer.test.ts`; scenarios `m5-b-dozer-barracks` (travel 77..82 ticks: 30 ticks of acceleration over 15 units, 18 of braking over 9, the rest at 1 per tick; measured 79 on 24 seeds) and `m5-b-repair` (heals 0.46667 a tick on a 700-point building: 350 points in 750 ticks).

| Test | Pins | Fails when |
|---|---|---|
| repair 750 +- 3 ticks | R5 rate | the rate or the claim changes |
| a second dozer cannot join | R5 claim, R6 | the claim is dropped |
| bored repair after 5 s within 150 | R7 | range or time changes |
| order cancels, another resumes | R3, R6, R8 | the wrapper or `resumeRefusal` changes |

## Not covered

Fortify, mine clearing, the AI player's modified bored range, the idle-worker UI list.
