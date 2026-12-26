# Component: `spawn` (`SpawnBehavior`) (`docs/components/spawn.md`)

**Owner:** WP-C · **Status:** ported (budding exit simplified) · **Phase:** normal
**Zero Hour module:** `SpawnBehavior` (`SpawnBehavior.cpp:62-1060`: `update` 200, `createSpawn` 604, `onSpawnDeath` 754, `computeAggregateStates` 863, `onDie` 142) · **Plan:** `docs/plans/milestone-5.md` 6.3 (one-shot), `docs/plans/milestone-6b.md` 5.8 (continuous)

## What it does

Two classes behind one type. `oneShot` (a supply center's free harvester) is the Milestone 5 class, unchanged (`ocl/spawn.ts`): R1-R5 below are the M5 rules. A `spawn` that is not one-shot is the continuous module (`ocl/spawnSlaves.ts`): it keeps `spawnNumber` slaves alive.

## Configuration

`SpawnConfig` as before (`oneShot`, `spawnNumber`, `spawnTemplates`, `spawnedRequireSpawner`, `slavesHaveFreeWill`, `spawnReplaceDelay`, `canReclaimOrphans`, `aggregateHealth`, `exitByBudding`, `initialBurst`), plus the OPTIONAL field of Milestone 6b:

`spawnCountUpgrades: [{ upgrade, add }]` (absent = none; inert on every stock object). `capacity()` = `spawnNumber` plus the `add` of every listed upgrade the object or its player owns, re-read at every spawn tick. When it grows, the module queues the extra slaves; the replacement delay is the "rapid fabrication" knob. The descriptor of `spawn` in `@threat-command/packs` is strict (every field required), so the field is added by the importer's v4 mapper (WP-D) or by M8; the sim reads it when present. Live content: `restart`.

## State (continuous, hashed)

`active`, burst inited, ever spawned, `initialBurstCountdown`, `spawnCount`, `nextTemplate`, `committed`, the slave ids, the replacement ticks.

## Behaviour (continuous)

- C1 *Rate.* Updates every 15 ticks (`SPAWN_UPDATE_RATE`), every tick with `aggregateHealth`; only when the object is finished, not sold and owned by a player.
- C2 *First update.* One replacement entry per `spawnNumber`: with an `initialBurst` and a producer, 1; with a burst and no producer, 0; with none, the index (staggered). A slave is made when the tick is greater than its entry.
- C3 *Make one.* Needs a free exit door (no exit module: the slave is put beside the master). With `canReclaimOrphans` the closest producer-less object of the owner with one of the templates is taken instead. The slave gets `producer` = master and `slots.slaved.onEnslave(master)`; with `exitByBudding` it appears at the existing slave nearest the master.
- C4 *Replacement.* A slave dying (its `Slaved.onDie` tells the module, others are noticed at the next update) queues a replacement `spawnReplaceDelay` ticks after the death. With `aggregateHealth` the last slave dying destroys the master.
- C5 *Aggregate health.* Every tick the master's health is the slaves' summed health over `spawnNumber` x their mean max health.
- C6 *Master death.* Every slave forgets its producer and is told (`onSlaverDie`); with `spawnedRequireSpawner` the living ones are killed.
- C7 *Capacity.* See above; the committed slot count never goes down.

## Vectors

`tests/drones/drones.test.ts` ("spawn (continuous)": two drones at the first update, the replacement 300 ticks after a death, the Operator's death, the M8 hook), `tests/ocl/callers.test.ts` (one-shot), scenario `m6b-c-drone-operator` (kill at tick 30 -> replacement at tick 331; swarm upgrade at 400 -> four drones at 421). The mutation "count hook ignored" fails the M8 test and the scenario at tick 421.

## Not covered

Selection sharing (client), the exit module's own budding animation, `SlavesHaveFreeWill` (the slave's own AI).
