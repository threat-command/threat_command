# Component: `body.undead` (`docs/components/undead-body.md`)

**Code:** `packages/sim/src/combat/undeadBody.ts` (extends `Body`) · **Zero Hour:** `UndeadBody.cpp` (187 LOC) · **Tests:** `tests/combat/battleBus.test.ts`, `scenarios/synthetic/gla-b-battle-bus.json`
**Owner:** WP-B · **Plan:** `docs/plans/milestone-gla.md` 3.2, 5.11

An active body with one extra life. Config: the body fields plus `secondLifeMaxHealth` (stock 650).

## Rules (EA `attemptDamage`, `startSecondLife`)
1. A hit starts the second life when the body is still on its first life, the damage is not `unresistable`, it is health damage (not kill pilot, kill garrisoned, status, subdual, healing, disarm) and its RAW amount (before armour) is at least the current health. The amount is cut to `health - 1`, so the body is left at 1 HP before armour (with armour it can keep more).
2. The hit is taken (damaged event, damage state), then: max health becomes `SecondLifeMaxHealth` and the body is filled to it; the `secondLife` armour flag is set; the object's `UndeathModule`s that can take the hit (`slowDeath.battleBus`) are weighted by `getProbabilityModifier`, one is chosen with `GameLogicRandomValue(1, total)` and told to begin.
3. The second lethal hit is an ordinary death. `unresistable` damage (a kill, a sale) skips the second life at any time.

## Vectors
| Vector | Test |
|---|---|
| 500 on 400 HP: 650 / 650, flag on, alive (mutation 13) | `battleBus.test.ts`; `gla-b-battle-bus` (damage events 399, 250, 250, 150) |
| 399 on 400 is ordinary, then 1 on 1 HP starts it | `battleBus.test.ts` |
| kill, kill pilot and healing skip it | `battleBus.test.ts` |
| second-life armour 50 %: a 500 does 250 | `battleBus.test.ts`; `gla-b-battle-bus` |
