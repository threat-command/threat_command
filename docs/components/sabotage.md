# Component: `infiltrate.powerPlant`, `.supplyCenter`, `.militaryFactory`, `.commandCenter`, `.superweapon`, `.internetCenter`, `.fakeBuilding` (`docs/components/sabotage.md`)

**Owner:** WP-C · **Status:** ported · **Code:** `infiltrate/sabotage.ts`, `infiltrate/crate.ts`
**Zero Hour:** `Sabotage*CrateCollide` (188-231 LOC each) · **Plan:** `docs/plans/milestone-gla.md` 3.2, 5.7 · **Tests:** `tests/infiltrate/sabotage.test.ts`, `synthetic/gla-c-sabotage-*` (7), `zh/gla-c-sabotage-*`

Seven `InfiltrateModule`s of kind `sabotage`; `attachInfiltrate` merges the Saboteur's seven into one slot (the first that accepts the target runs). Every module: the base crate rules, not dead, the building type, an enemy. On success `sabotaged {target, by, building, until}` is emitted and the Saboteur is destroyed.

| Module | Target kind | Effect |
|---|---|---|
| powerPlant | `fsPower` | `economy.sabotagePower(owner, tick + SabotagePowerDuration)`: supply ratio 0, brown-out |
| supplyCenter | `fsSupplyCenter` | min(`StealCashAmount`, the owner's money) moves to the Saboteur's owner (reason `steal`) |
| militaryFactory | `fsBarracks`, `fsWarFactory`, `fsAirfield`, not `aircraftCarrier` | disabled type `sabotaged` for `SabotageDuration` (production sleeps) |
| commandCenter | `commandCenter` | every power slot of the building `startRecharge()` |
| superweapon | `fsSuperweapon`, `fsStrategyCenter` | the same reset |
| internetCenter | `fsInternetCenter` | `sabotaged` for `SabotageDuration` (its spy vision goes off with the disabled edge); hackers inside `hacked` for the same time |
| fakeBuilding | `fsFake` | max health in unresistable damage, death type `detonated` |

## Deviations
EA disables with `DISABLED_HACKED`; the sim keeps a type of its own (`sabotaged`) so a Hacker's disable and a sabotage do not overwrite each other. EA also disables the spy vision of every Internet Center of the owner; stock rules allow one. `SabotageSupplyDropzone` has no gen.rules/5 type (no stock object carries it).
