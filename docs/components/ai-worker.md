# Component: `ai.worker` (`docs/components/ai-worker.md`)

**Owner:** WP-A · **Plan:** `docs/plans/milestone-gla.md` 3.2, 5.2
**Zero Hour module:** WorkerAIUpdate (WorkerAIUpdate.cpp)

One object that is both dozer and supply gatherer (`src/ai/worker/index.ts`, class `WorkerBrain`). A master machine (`AS_DOZER` / `AS_SUPPLY_TRUCK`) runs over the unchanged `DozerController` and `SupplyTruck`:

- Dozer to truck when the truck is forced into wanting, or the unit AI is already docking (`wantsToEnterTruck`). Entering cancels the dozer task.
- Truck to dozer when the truck is not wanting and `isBusy()` (it is doing nothing supply related).
- `build`, `resume`, `repair` call `leaveTruckMode` (stop, reset truck, drop the preferred dock). Any other player order cancels the dozer task first (`withTaskCancel`).
- Shoes: `Upgrade_GLAWorkerShoes` adds the supply boost (`shoesUpgradeId` matches the suffix).

`workerStatusOf(obj)` reports `master`, `ferryingSupplies`, `forcedIntoWanting`, `supplyState`, `dozerTask` for tests and the client.

Deviation from EA: a produced unit may walk out of its producer in EA (the obstacle is ignored). Here the pathfinder cannot, so `startGathering` first moves a worker that stands inside its producer's footprint to the nearest free spot (`stepOutOfProducer`) and drops the stale exit path.

Tests: `tests/worker/{worker,stash,registration}.test.ts`; scenarios `gla-a-worker`, `gla-a-worker-gather`, `gla-a-stash-free-worker`. Mutations: `scripts/gla-a-mutations.mjs` (named per behaviour). The boredom behaviour (`BoredTime`, `BoredRange`) is the AI WP-C's to drive.
