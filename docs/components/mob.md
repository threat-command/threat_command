# Component: `mobMemberSlaved` (`docs/components/mob.md`)

**Code:** `packages/sim/src/mob/index.ts` · **Zero Hour:** `MobMemberSlavedUpdate.cpp` (471 LOC), `SpawnBehavior.cpp` `maySpawnSelfTaskAI` · **Tests:** `tests/mob/mob.test.ts`, `scenarios/synthetic/gla-b-mob*.json`
**Owner:** WP-B · **Plan:** `docs/plans/milestone-gla.md` 3.2, 5.9 · **With:** the continuous `spawn` (`ocl/spawnSlaves.ts`), `productionExit.queue`

The Angry Mob's nexus is a continuous `spawn` (`SpawnNumber 10`, `InitialBurst 5`, `AggregateHealth`, `SpawnedRequireSpawner`) with a queue exit: five members at once, then one per exit delay. Each member is told who its master is (`slots.slaved.onEnslave`, from the spawn) and runs this module.

## Config (`MobMemberSlavedConfig`)
`mustCatchUpRadius` (40), `noNeedToCatchUpRadius` (15, EA's dead `doCatchUpLogic` only), `squirrelliness` (0.05, clamped to 0..1), `catchUpCrisisBailTimeMs` (30: EA's COUNT of member updates, `parseUnsignedInt`; the importer writes the count as that many frames of milliseconds, so after unit conversion the sim reads 30 back as ticks).

## Rules (EA `update`, :134)
A member acts every 16th tick (`m_framesToWait`, started at a random 0..20).
1. The master gone (`stopSlavedEffects` first): the member is killed. A member never enslaved waits instead (deviation: EA has no such member).
2. **Far** (beyond `MustCatchUpRadius`, 3-D, centre to centre): the nexus moving: locomotor set WANDER if the nexus's path distance to its goal is greater than the member's ("getting ahead"), else PANIC; go to the nexus's goal unless the member is already within 5 path cells (10 each) of it; the nexus standing: PANIC and straight to the nexus. Beyond three times the radius: the crisis counter counts; past a third of `CatchUpCrisisBailTime` the member heads for the nexus; past the whole count it is killed.
3. **Near and moving**: the crisis counter clears; at random 1/11 WANDER, 1/11 PANIC, 1/11 NORMAL.
4. **Near and still**: the crisis counter clears; if the nexus is idle ("the player pressed stop") the member stops and forgets its victim; else it may pick its own target (`getNextMoodTarget`: the nearest enemy in weapon range) when `maySpawnSelfTaskAI(squirrelliness)` holds: the nexus's last order came from the AI and fewer than `squirrelliness` of its members are already self tasking (counted over the live members, as `computeAggregateStates` does); with no victim it attacks the nexus's last victim.
5. **Nexus dies** (`onSlaverDie`): the member is freed (selectable, un-held) and is killed on its next update (`SpawnedRequireSpawner` kills it at once).

## Deviations
The member's own attack orders reach the AI as ordinary (`player`) orders (the AI slot has no source argument); its moves are `ai` ones (`followPath`). EA's "my last command was not from the AI" gate on the member's self tasking is therefore dropped; the nexus's gate and the ratio stay. `aiGoProne` on the nexus being hit is a no-op (no stock object has a prone module). The member's personal colour is not drawn.

## Vectors
| Vector | Test |
|---|---|
| 5 members at once, the 6th one exit delay (9 ticks) later, 10 by tick 45 | `mob.test.ts`; `gla-b-mob-spawn` |
| a member 60 away runs to a still nexus and ends within 40 (mutation 15) | `mob.test.ts` |
| a moving nexus takes the mob 300 units; every member ends within 40 of it | `mob.test.ts`; `gla-b-mob` (within 100 of the arrival) |
| a member 400 away that cannot catch up is killed after 30 updates (480 ticks) | `mob.test.ts` |
| the nexus stopped: its members stop | `mob.test.ts` |
| 1 of 3 members self tasks (0 < 0.05, then 1/3 > 0.05) | `mob.test.ts` |
| the nexus dies: members freed and killed | `mob.test.ts` |
