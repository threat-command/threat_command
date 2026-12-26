# Component: `slowDeath.battleBus` (`docs/components/battle-bus.md`)

**Code:** `packages/sim/src/combat/battleBusDeath.ts` · **Zero Hour:** `BattleBusSlowDeathBehavior.cpp` (326 LOC) · **Tests:** `tests/combat/battleBus.test.ts`, `scenarios/synthetic/gla-b-battle-bus.json`
**Owner:** WP-B · **Plan:** `docs/plans/milestone-gla.md` 3.2, 5.11 · **With:** `body.undead`, `container.transport`

## Config (`SlowDeathBattleBusConfig`)
The die filter, `probabilityModifier` / `modifierBonusPerOverkillPercent`, `destructionDelayMs` (+ variance), `throwForce`, `percentDamageToPassengers` (the INI's percent as written: 50 = 50 %; the name does not end in `Percent`, so unit conversion leaves it), `emptyHulkDestructionDelayMs`, `oclStartUndeath`, `oclHitGround`, `oclFinal`.

## Rules (EA `beginSlowDeath`, `update`, `onDie`)
1. **Undeath** (called by `body.undead`, not by `onDie`): the start OCL; the AI stops; physics: velocity scrubbed and a shock of `ThrowForce` straight up (`applyForce`; the sim has no shock resistance); passengers take `PercentDamageToPassengers` of their max health, unresistable (`OpenContain::processDamageToContained`); the module stays awake.
2. **Landing**: only `GROUND_CHECK_DELAY` = 10 ticks after the throw ("to prevent hitting on the way up"), the first time the bus is not above its surface: the hit-ground OCL, the `SECOND_LIFE` model condition, AI stopped and velocity scrubbed again, `DISABLED_HELD` for good (so it is an immobile bunker; its passengers keep firing: `passengersAllowedToFire`).
3. **Empty hulk** (only with `EmptyHulkDestructionDelay` > 0): every `EMPTY_HULK_CHECK_DELAY` = 15 ticks the bus counts its passengers. Empty: the deadline is now + the delay; seen empty past the deadline (strictly greater) it is killed `unresistable` / `extra4` ("Penalty prevents effects, Extra 4 prevents this die module from recalling"); a passenger back before then clears the deadline. So it dies 46 to 60 ticks after the last passenger left.
4. **Real death** (`onDie`): `m_isRealDeath` is set first (it also ends a throw in progress); if the filter applies and the death is not claimed, after `DestructionDelay` (+ rng variance) the final OCL runs and the hulk is destroyed.

## Not ported
The random spin of the throw (no yaw / pitch / roll rates in the sim), the initial and midpoint effects of the real death (the v5 config carries only the final OCL), the choice among several slow-death modules beyond `body.undead`'s weighted pick.

## Vectors
| Vector | Test |
|---|---|
| thrown up 1 a tick (mass 100), passengers 100 to 50, lands after more than 10 ticks, held, `secondLife` condition | `battleBus.test.ts` |
| empty hulk dead 46-60 ticks after emptied; a returning passenger resets | `battleBus.test.ts` |
| real death: destroyed 30 ticks later | `battleBus.test.ts`; `gla-b-battle-bus` (died to destroyed = 30) |
| four shots of 500: the bus takes 399, 250, 250, 150; dies 90-95 ticks after the first shot | `gla-b-battle-bus` |
