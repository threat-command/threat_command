# Propaganda tower (`docs/components/propaganda-tower.md`)

**Owner:** WP-C (Milestone 6) · **Status:** ported · **Phase:** normal
**Zero Hour module:** `PropagandaTowerBehavior` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Behavior/PropagandaTowerBehavior.cpp:100-470`) · **Plan:** `docs/plans/milestone-6.md` sections 4.1, 7.3

## What it does

The Speaker Tower (and the Overlord / Helix addon) heals allied non-structure objects in a radius and gives the armed ones the `enthusiastic` weapon bonus, plus `subliminal` once the player owns the upgrade.

## Configuration (`gen.rules/3` component config, converted by `convertUnits`)

| Field | Unit | Meaning |
|---|---|---|
| `radius` | world units | centre distance |
| `delayBetweenUpdatesMs` -> `...Ticks` | ticks | scan period; also the sole-benefactor hold |
| `healPercentEachSecond`, `upgradedHealPercentEachSecond` | percent of max health per second | healing rates (INI 1% and 2% are the EA defaults) |
| `upgradeRequired` | player upgrade id | selects the upgraded rate |
| `affectsSelf` | bool | include the tower |
| `pulseFx`, `upgradedPulseFx` | fx ids | presentation |

## State

`inside` (object ids in scan order), `lastScan` (hashed `f64, u32, u32 x n`).

## Behaviour

- **P0** Under construction: nothing. Sold: remove all influence, sleep. Dead: sleep. Disabled by anything but `held`, or riding in something that rides in something: remove all influence.
- **P1 (scan)** When `tick - lastScan >= delay` (the first scan is at tick `delay`): the new list is every allied, alive, non-structure object within `radius` (centre distance), without the tower unless `affectsSelf`. A tower that rides in a vehicle does not scan.
- **P2** Objects that left the list lose `enthusiastic` and `subliminal`.
- **P3 (every tick)** Each listed object that has a scoring kind (`score`, `scoreCreate`, `scoreDestroy`, `mpCountForVictory`) is healed `percent / 100 / 30 * maxHealth` through `healFromSoleBenefactor(amount, tower, delay)` (a second tower cannot add to it), and, when it has a damaging weapon, gets `enthusiastic` (and `subliminal` when the player owns `upgradeRequired`). Objects that are gone or not scoring leave the list.
- **P4** On the tower's death all influence is removed.

## Interactions

Runs under every disabled flag (it handles them itself). Reads `weapons.def`, `body.healFromSoleBenefactor`.

## Vectors

Vector `propaganda` (GEN-C-V5): a ranger at 60 stays 60 until tick 30, is 60.12 at 30 and 61.32 at 40 (0.12 a tick = 3 / 100 / 30 * 120). Tests `tests/propaganda/tower.test.ts` PT1-PT7.

## Not covered

FX pulses and the stealth-aware pulse suppression (presentation).
