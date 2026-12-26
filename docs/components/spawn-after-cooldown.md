# Component: `spawnAfterCooldown` (`docs/components/spawn-after-cooldown.md`)

**Code:** `packages/sim/src/fire/afterCooldown.ts` · **Zero Hour:** `FireOCLAfterWeaponCooldownUpdate.cpp` (266 LOC) · **Tests:** `tests/fire/afterCooldown.test.ts`, `scenarios/synthetic/gla-b-toxin-truck.json`
**Owner:** WP-B · **Plan:** `docs/plans/milestone-gla.md` 3.2 (Toxin Truck)

The Toxin Truck's puddle. Config (`SpawnAfterCooldownConfig`): the upgrade mux (`triggeredBy`, `conflictsWith`, `requiresAllTriggers`), `weaponSlot` (stock secondary), `ocl`, `minShotsToCreateOcl` (4), `oclLifetimePerSecondMs` (10,000: ms of OCL life per second fired, converted to 300 ticks), `oclLifetimeMaxCapMs` (180,000 = 5,400 ticks). The stock truck has two modules: one `ConflictsWith` Anthrax Beta and Heroic, one `TriggeredBy` them with the upgraded OCL.

## Rules (EA `update`, :102)
Every tick, with "the current weapon" = the weapon the object fired last (the sim keeps no separate selection):
1. Valid this tick when the current weapon is in `weaponSlot` and the mux holds (`UpgradeMux::testUpgradeConditions` against the object's and its player's upgrades: no conflict; no triggers means active; else any or all of the triggers). A failed mux is also "not valid to fire".
2. Valid: the weapon fired on the previous tick -> `consecutiveShots++` (the first sets `startFrame` = this tick); else if the weapon could have fired already (`whenCanFireAgain < now`) and `MinShotsToCreateOCL <= consecutiveShots` -> fire the OCL.
3. Not valid (and the mux was not the reason): if the slot has a weapon and enough shots -> fire the OCL ("we switched weapons").
4. A change of validity resets the counters.
5. **Fire**: lifetime = `trunc(((now - startFrame) / 30) x oclLifetimePerSecondTicks)` ticks, capped at `oclLifetimeMaxCapTicks`; the OCL runs at the object and what it made lives that long (`LifetimeUpdate::setLifetimeRange(n, n)`); the counters reset. A burst of n shots 3 ticks apart spans 3n ticks, so the puddle lives 30 n ticks (cap at 180 shots).

## Vectors
| Vector | Test |
|---|---|
| 20 shots: puddle appears within 12 ticks of the stop and lives 600 ticks | `afterCooldown.test.ts`; `gla-b-toxin-truck` |
| 3 shots: nothing; 4 shots: a puddle of 120 ticks | `afterCooldown.test.ts` |
| 700 ticks of spray: the life is capped at 5,400 | `afterCooldown.test.ts` |
| a conflicting upgrade silences the module | `afterCooldown.test.ts` |
