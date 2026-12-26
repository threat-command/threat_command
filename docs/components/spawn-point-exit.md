# Component: `productionExit.spawnPoint` (`docs/components/spawn-point-exit.md`)

**Owner:** WP-A · **Plan:** `docs/plans/milestone-gla.md` 3.2, 5.14
**Zero Hour module:** SpawnPointProductionExitUpdate (`src/production/spawnPointExit.ts`)

The Stinger Site's exit. Config: `spawnPointBoneName` and `spawnPoints` (the `SpawnPoint01..` bones of the draw model, at most 10; positions come from the importer, WP-D). Each produced object takes the first free point, is created there, and is held (`setDisabled(unit, 'held', true)`) so the soldiers stay at their posts. The exit remembers its occupiers (an array, hashed); a dead occupier frees its point. `reserveDoor` fails when every point is taken. `spawnPointExitOf(obj)` is the test and client view.

Tests: `tests/production/spawnPoint.test.ts`; scenario `gla-a-stinger-site`. Mutations: `scripts/gla-a-mutations.mjs` (named per behaviour).
